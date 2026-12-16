import * as THREE from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { getCachedCustomGlb, listCachedCustomGlbs } from '../core/CustomGlbStorage';
import { getAllStockAnimationClips } from '../characters/animationStockStorage';
import { getCharacterProfile } from '../characters/characterProfiles';
import { collectSkeletonNodeNames, isClipCompatibleWithSkeleton } from '../characters/sharedAnimations';
import { classifyRig } from '../characters/rigClassification';
import { MaterialManager } from '../core/MaterialManager';
import { ResourceManager } from '../core/ResourceManager';
import { createRng } from '../core/SeededRandom';
import { GENERATOR_REGISTRY } from '../studios/plantGenerator';
import type {
  AssetPreset,
  AssetType,
  BuildOptions,
  IslandOptimizationSettings,
  IslandQualityProfile,
} from '../types/lab';
import type { WorldLayer, WorldPlacement } from '../types/world';
import { isLayerVisible } from '../world/WorldLayers';
import { buildBuiltinObjectGroup, isBuiltinObjectGlbId } from './ProceduralObjectTemplates';

export interface BakedTemplatePart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  isFoliage: boolean;
  isSway: boolean;
  instanceSubCount: number;
}

export interface BakedTemplateLevel {
  parts: BakedTemplatePart[];
  rawObjects: THREE.Object3D[];
  totalSubInstances: number;
}

export interface ChunkCachedTemplate {
  key: string;
  type: AssetType;
  levels: BakedTemplateLevel[];
}

export interface InstancedBatch {
  batchKey: string;
  chunkKey: string;
  cx: number;
  cz: number;
  templateKey: string;
  lodLevel: 0 | 1 | 2;
  partIndex: number;
  mesh: THREE.InstancedMesh;
  capacity: number;
  /** Bijective index -> placementId (length === mesh.count) */
  slotToPlacement: string[];
  /** Bijective placementId -> slot index */
  placementToSlot: Map<string, number>;
}

export interface DetachedNodeEntry {
  placementId: string;
  placement: WorldPlacement;
  templateKey: string;
  node: THREE.Group;
  chunkKey: string;
}

export interface IndividualNodeEntry {
  placementId: string;
  placement: WorldPlacement;
  templateKey: string;
  node: THREE.Group;
  mixer?: THREE.AnimationMixer;
  animRoot?: THREE.Object3D;
  ownsCustomMaterials: THREE.Material[];
  ownsCustomGeometries: THREE.BufferGeometry[];
}

export interface ChunkInstancerStats {
  totalPlacements: number;
  batchedPlacements: number;
  detachedPlacements: number;
  individualPlacements: number;
  batchCount: number;
  chunkCount: number;
  cachedTemplates: number;
  estimatedSingleDrawCalls: number;
  batchedDrawCalls: number;
  totalSubInstances: number;
}

export interface InvariantViolation {
  batchKey: string;
  message: string;
}

export interface CustomTemplatePartsFactory {
  (preset: AssetPreset, detail: 1 | 2 | 3): BakedTemplateLevel;
}

const WORLD_LOD_DISTANCES: Record<AssetType, [number, number, number]> = {
  tree: [0, 32, 72],
  bush: [0, 22, 48],
  flower: [0, 16, 36],
  grass: [0, 16, 36],
  rock: [0, 28, 66],
  glb: [0, 42, 95],
};

const _mat4 = new THREE.Matrix4();
const _swapMat = new THREE.Matrix4();
const _swapColor = new THREE.Color();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _white = new THREE.Color('#ffffff');
const _tmpV = new THREE.Vector3();
const _tmpN = new THREE.Vector3();
const _nMat = new THREE.Matrix3();
const _canopyCenter = new THREE.Vector3();

function templateKeyForPlacement(preset: AssetPreset, profile: IslandQualityProfile): string {
  if (preset.type === 'glb') {
    const cached = getCachedCustomGlb(preset.customGlbId);
    const scale = preset.customGlbScale ?? cached?.info.defaultScale ?? 1;
    const isBuiltin = isBuiltinObjectGlbId(preset.customGlbId);
    return [
      'glb',
      preset.customGlbId || 'missing',
      scale.toFixed(4),
      isBuiltin ? 'builtin' : cached ? 'loaded' : 'missing',
    ].join('|');
  }
  const studioPart = preset.treeStudio ? JSON.stringify(preset.treeStudio) : '';
  return [
    profile,
    preset.type,
    preset.species,
    preset.bushSpecies || '',
    preset.flowerSpecies || '',
    preset.grassSpecies || '',
    preset.rockSpecies || '',
    preset.seed,
    preset.size.toFixed(2),
    preset.density,
    preset.detail,
    preset.palette,
    preset.season,
    preset.hueJitter.toFixed(2),
    studioPart,
  ].join('|');
}

function buildOptionsForPreset(preset: AssetPreset, detailOverride?: 1 | 2 | 3): BuildOptions {
  return {
    type: preset.type,
    species: preset.species,
    bushSpecies: preset.bushSpecies,
    flowerSpecies: preset.flowerSpecies,
    grassSpecies: preset.grassSpecies,
    rockSpecies: preset.rockSpecies,
    size: preset.size,
    density: preset.density,
    detail: detailOverride ?? preset.detail,
    palette: preset.palette,
    season: preset.season,
    hueJitter: preset.hueJitter,
    treeStudio: preset.treeStudio,
  };
}

function composePlacementMatrix(p: WorldPlacement, out: THREE.Matrix4): THREE.Matrix4 {
  _pos.set(p.position.x, p.position.y, p.position.z);
  _euler.set(p.rotation.x, p.rotation.y, p.rotation.z, 'YXZ');
  _quat.setFromEuler(_euler);
  _scale.set(p.scale.x, p.scale.y, p.scale.z);
  return out.compose(_pos, _quat, _scale);
}

/**
 * Expands a per-asset local InstancedMesh (e.g., 1,600 leaf cards or flower petals)
 * into a single merged static BufferGeometry so thousands of placements can share ONE
 * world-level THREE.InstancedMesh batch per chunk without nested instancing overhead.
 */
function bakeLocalInstancedMesh(
  src: THREE.InstancedMesh,
  applyRadialCanopyAO = false,
): THREE.BufferGeometry {
  const srcGeo = src.geometry;
  const srcPos = srcGeo.attributes.position as THREE.BufferAttribute;
  const srcNorm = srcGeo.attributes.normal as THREE.BufferAttribute | undefined;
  const srcUv = srcGeo.attributes.uv as THREE.BufferAttribute | undefined;
  const srcColor = srcGeo.attributes.color as THREE.BufferAttribute | undefined;
  const srcIndex = srcGeo.index;

  const instanceCount = src.count;
  const vPerInst = srcPos.count;
  const iPerInst = srcIndex ? srcIndex.count : 0;

  // Compute canopy center + max radius in tree-local space so we can bake canopy shading safely
  _canopyCenter.set(0, 0, 0);
  let canopyRadius = 1;
  if (applyRadialCanopyAO && instanceCount > 0) {
    for (let k = 0; k < instanceCount; k++) {
      src.getMatrixAt(k, _mat4);
      _canopyCenter.x += _mat4.elements[12];
      _canopyCenter.y += _mat4.elements[13];
      _canopyCenter.z += _mat4.elements[14];
    }
    _canopyCenter.divideScalar(instanceCount);
    let maxD = 0.01;
    for (let k = 0; k < instanceCount; k++) {
      src.getMatrixAt(k, _mat4);
      const dx = _mat4.elements[12] - _canopyCenter.x;
      const dy = _mat4.elements[13] - _canopyCenter.y;
      const dz = _mat4.elements[14] - _canopyCenter.z;
      maxD = Math.max(maxD, Math.hypot(dx, dy, dz));
    }
    canopyRadius = maxD;
  }

  const totalVerts = instanceCount * vPerInst;
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const indices = srcIndex ? new Uint32Array(instanceCount * iPerInst) : null;

  const instCol = new THREE.Color(1, 1, 1);

  for (let inst = 0; inst < instanceCount; inst++) {
    src.getMatrixAt(inst, _mat4);
    _nMat.getNormalMatrix(_mat4);

    if (src.instanceColor) {
      src.getColorAt(inst, instCol);
    } else {
      instCol.setRGB(1, 1, 1);
    }

    let radialTint = 1;
    const outDir = new THREE.Vector3();
    if (applyRadialCanopyAO) {
      outDir.set(
        _mat4.elements[12] - _canopyCenter.x,
        _mat4.elements[13] - _canopyCenter.y,
        _mat4.elements[14] - _canopyCenter.z,
      );
      const dist = outDir.length();
      if (dist > 1e-4) outDir.divideScalar(dist);
      else outDir.set(0, 1, 0);
      const t = Math.max(0, Math.min(1, dist / canopyRadius));
      const smooth = t <= 0.15 ? 0 : t >= 1 ? 1 : ((t - 0.15) / 0.85) ** 2 * (3 - 2 * ((t - 0.15) / 0.85));
      radialTint = 0.56 + smooth * 0.44;
    }

    const vBase = inst * vPerInst;
    for (let v = 0; v < vPerInst; v++) {
      _tmpV.fromBufferAttribute(srcPos, v).applyMatrix4(_mat4);
      const pOff = (vBase + v) * 3;
      positions[pOff] = _tmpV.x;
      positions[pOff + 1] = _tmpV.y;
      positions[pOff + 2] = _tmpV.z;

      if (srcNorm) {
        _tmpN.fromBufferAttribute(srcNorm, v).applyMatrix3(_nMat).normalize();
        if (applyRadialCanopyAO) {
          _tmpN.lerp(outDir, 0.72).normalize();
        }
      } else {
        _tmpN.set(0, 1, 0);
      }
      normals[pOff] = _tmpN.x;
      normals[pOff + 1] = _tmpN.y;
      normals[pOff + 2] = _tmpN.z;

      const uOff = (vBase + v) * 2;
      if (srcUv) {
        uvs[uOff] = srcUv.getX(v);
        uvs[uOff + 1] = srcUv.getY(v);
      }

      const vr = srcColor ? srcColor.getX(v) : 1;
      const vg = srcColor ? srcColor.getY(v) : 1;
      const vb = srcColor ? srcColor.getZ(v) : 1;
      colors[pOff] = Math.min(1, vr * instCol.r * radialTint);
      colors[pOff + 1] = Math.min(1, vg * instCol.g * radialTint);
      colors[pOff + 2] = Math.min(1, vb * instCol.b * radialTint);
    }

    if (indices && srcIndex) {
      const iBase = inst * iPerInst;
      for (let i = 0; i < iPerInst; i++) {
        indices[iBase + i] = srcIndex.getX(i) + vBase;
      }
    }
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (indices) {
    out.setIndex(new THREE.BufferAttribute(indices, 1));
  }
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

/**
 * Clones a material into a world-chunk-instancing-safe StandardMaterial:
 * - Supports baked vertex colors cleanly (`vertexColors: true` when baked)
 * - Uses object-local height `transformed.y` for wind amplitude so trees at y=35m on mountains
 *   sway gently just like trees at y=1m, while using world XZ for coherent wind waves.
 */
function createWorldBatchMaterial(
  src: THREE.Material,
  assetType: AssetType,
  forceVertexColors: boolean,
  materials: MaterialManager | null,
  enableWind: boolean,
): THREE.Material {
  const std = src as THREE.MeshStandardMaterial;
  const mat = new THREE.MeshStandardMaterial({
    color: std.color ? std.color.clone() : new THREE.Color('#ffffff'),
    map: std.map ?? null,
    normalMap: std.normalMap ?? null,
    roughness: std.roughness ?? 0.85,
    metalness: std.metalness ?? 0,
    alphaTest: std.alphaTest ?? 0,
    transparent: Boolean(std.transparent),
    opacity: std.opacity ?? 1,
    side: std.side ?? THREE.FrontSide,
    vertexColors: forceVertexColors || Boolean(std.vertexColors),
  });
  if (std.normalScale) {
    mat.normalScale.copy(std.normalScale);
  }
  if (enableWind && materials) {
    const amp = assetType === 'tree' ? 0.0032 : 0.016;
    mat.customProgramCacheKey = () => `world-batch-wind-${amp}`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uT = materials.windUniforms.t;
      shader.uniforms.uOn = materials.windUniforms.on;
      shader.vertexShader =
        'uniform float uT;\nuniform float uOn;\n' +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          `vec4 mvPosition = vec4(transformed, 1.0);
float localH = max(transformed.y, 0.0);
#ifdef USE_INSTANCING
mvPosition = instanceMatrix * mvPosition;
#endif
{
  float w = localH * localH * ${amp.toFixed(4)} * uOn;
  mvPosition.x += sin(uT * 1.3 + mvPosition.x * 0.7 + mvPosition.z * 0.5) * w + sin(uT * 3.1 + localH * 2.0) * w * 0.15;
  mvPosition.z += cos(uT * 1.1 + mvPosition.z * 0.6 + mvPosition.x * 0.4) * w;
}
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;`,
        );
    };
  }
  return mat;
}

/**
 * Editable World/Chunk Instancer for V8 Worlds.
 *
 * - Batches repeated static assets (`nature` and static `prop`) per `(chunkKey, templateKey, lodLevel)`.
 * - Maintains bijective `slotToPlacement[]` and `placementToSlot` maps per batch.
 * - Uses O(1) Swap-Remove to avoid dead holes or full-world rebuilds on edits.
 * - Supports Detach-on-Edit into individual THREE.Group scene nodes for Move / Rotate / Scale,
 *   then Reattach back into chunk batches cleanly.
 * - Routes buildings (`kind === 'building'`) and animated GLBs to individual nodes.
 */
export class ChunkInstancer {
  public readonly group = new THREE.Group();
  public readonly batchedGroup = new THREE.Group();
  public readonly detachedGroup = new THREE.Group();
  public readonly individualGroup = new THREE.Group();

  private materials: MaterialManager | null;
  private resources: ResourceManager;
  private optimization: IslandOptimizationSettings;
  private chunkSize: number;
  private customTemplateFactory?: CustomTemplatePartsFactory;

  private templates = new Map<string, ChunkCachedTemplate>();
  private batches = new Map<string, InstancedBatch>();
  private placementState = new Map<
    string,
    {
      placement: WorldPlacement;
      mode: 'batched' | 'detached' | 'individual';
      chunkKey: string;
      templateKey: string;
      lodLevel: 0 | 1 | 2;
      batchKeys: string[];
    }
  >();
  private detachedNodes = new Map<string, DetachedNodeEntry>();
  private individualNodes = new Map<string, IndividualNodeEntry>();
  private chunkLodMap = new Map<string, 0 | 1 | 2>();
  private chunkCameraPos = new THREE.Vector3(0, 12, 48);
  private hiddenLayerIds = new Set<string>();
  private scratchContainer = new THREE.Group();

  constructor(options: {
    materials: MaterialManager | null;
    resources: ResourceManager;
    optimization: IslandOptimizationSettings;
    chunkSize?: number;
    customTemplateFactory?: CustomTemplatePartsFactory;
  }) {
    this.materials = options.materials;
    this.resources = options.resources;
    this.optimization = { ...options.optimization };
    this.chunkSize = Math.max(16, options.chunkSize ?? 64);
    this.customTemplateFactory = options.customTemplateFactory;

    this.group.name = 'WorldChunkInstancer';
    this.batchedGroup.name = 'WorldBatchedChunks';
    this.detachedGroup.name = 'WorldDetachedEdits';
    this.individualGroup.name = 'WorldIndividualObjects';
    this.group.add(this.batchedGroup, this.detachedGroup, this.individualGroup);
  }

  setChunkSize(chunkSize: number): void {
    const next = Math.max(16, Math.round(chunkSize));
    if (next === this.chunkSize) return;
    const prevPlacements = this.getAllPlacements();
    this.chunkSize = next;
    this.clearPlacementsOnly();
    this.syncPlacements(prevPlacements);
  }

  getChunkCoordsForPosition(x: number, z: number): { cx: number; cz: number; chunkKey: string } {
    const cx = Math.floor(x / this.chunkSize);
    const cz = Math.floor(z / this.chunkSize);
    return { cx, cz, chunkKey: `${cx},${cz}` };
  }

  private getAllPlacements(): WorldPlacement[] {
    return Array.from(this.placementState.values()).map((s) => s.placement);
  }

  private isIndividualPlacement(placement: WorldPlacement): boolean {
    if (placement.kind === 'building') return true;
    const preset = placement.preset;
    if (!preset) return true;
    if (preset.type === 'glb') {
      if (isBuiltinObjectGlbId(preset.customGlbId)) {
        return placement.kind !== 'prop';
      }
      const cached = getCachedCustomGlb(preset.customGlbId);
      // Animated GLBs or unresolved custom GLBs stay individual nodes; static GLB props could also be individual if multi-material
      if (!cached || cached.animations.length > 0) return true;
      return true;
    }
    return false;
  }

  private resolveDetailListForProfile(preset: AssetPreset): Array<1 | 2 | 3> {
    if (this.optimization.qualityProfile === 'high') {
      return [Math.max(2, preset.detail) as 1 | 2 | 3];
    }
    if (this.optimization.qualityProfile === 'low-draw') {
      return [1];
    }
    return [...new Set<1 | 2 | 3>([preset.detail, Math.max(1, preset.detail - 1) as 1 | 2 | 3, 1])];
  }

  private resolveDesiredLodLevel(
    preset: AssetPreset,
    cx: number,
    cz: number,
    cameraPos: THREE.Vector3,
  ): 0 | 1 | 2 {
    if (this.optimization.qualityProfile !== 'balanced') return 0;
    const centerX = (cx + 0.5) * this.chunkSize;
    const centerZ = (cz + 0.5) * this.chunkSize;
    const dist = Math.hypot(centerX - cameraPos.x, centerZ - cameraPos.z);
    const thresholds = WORLD_LOD_DISTANCES[preset.type] ?? WORLD_LOD_DISTANCES.tree;
    if (dist >= thresholds[2]) return 2;
    if (dist >= thresholds[1]) return 1;
    return 0;
  }

  private getOrBuildTemplate(preset: AssetPreset): ChunkCachedTemplate {
    const key = templateKeyForPlacement(preset, this.optimization.qualityProfile);
    const existing = this.templates.get(key);
    if (existing) return existing;

    const detailList = this.resolveDetailListForProfile(preset);
    const levels: BakedTemplateLevel[] = [];

    if (this.customTemplateFactory) {
      for (const det of detailList) {
        levels.push(this.customTemplateFactory(preset, det));
      }
      const tpl: ChunkCachedTemplate = { key, type: preset.type, levels };
      this.templates.set(key, tpl);
      return tpl;
    }

    const gen = GENERATOR_REGISTRY[preset.type];
    const isWinterTree = preset.type === 'tree' && preset.season === 'winter';

    for (const det of detailList) {
      if (preset.type === 'glb' && isBuiltinObjectGlbId(preset.customGlbId)) {
        const builtinGroup = buildBuiltinObjectGroup(preset.customGlbId!);
        const baseScale = preset.customGlbScale ?? 1;
        builtinGroup.scale.setScalar(baseScale);
        builtinGroup.updateMatrixWorld(true);
        const parts: BakedTemplatePart[] = [];
        const rawObjects: THREE.Object3D[] = [builtinGroup];

        builtinGroup.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            const clonedGeo = mesh.geometry.clone();
            clonedGeo.applyMatrix4(mesh.matrixWorld);
            const rawMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
            const mat = createWorldBatchMaterial(
              rawMat,
              'glb',
              Boolean(clonedGeo.attributes.color),
              this.materials,
              false,
            );
            parts.push({
              geometry: clonedGeo,
              material: mat,
              isFoliage: false,
              isSway: false,
              instanceSubCount: 1,
            });
          }
        });

        levels.push({
          parts,
          rawObjects,
          totalSubInstances: Math.max(1, parts.length),
        });
        continue;
      }

      if (!this.materials) {
        const boxGeo = new THREE.BoxGeometry(0.9, preset.type === 'tree' ? 4.2 : 1.1, 0.9);
        boxGeo.translate(0, preset.type === 'tree' ? 2.1 : 0.55, 0);
        const boxMat = new THREE.MeshStandardMaterial({ color: '#4d7c41', roughness: 0.85 });
        const boxMesh = new THREE.Mesh(boxGeo, boxMat);
        levels.push({
          parts: [
            {
              geometry: boxGeo,
              material: boxMat,
              isFoliage: false,
              isSway: false,
              instanceSubCount: 1,
            },
          ],
          rawObjects: [boxMesh],
          totalSubInstances: 1,
        });
        continue;
      }

      const stats = gen(
        createRng(preset.seed),
        buildOptionsForPreset(preset, det),
        this.materials,
        this.scratchContainer,
      );
      const created = this.scratchContainer.children.splice(0);
      const parts: BakedTemplatePart[] = [];
      const rawObjects: THREE.Object3D[] = [];

      for (const obj of created) {
        const isInst = (obj as THREE.InstancedMesh).isInstancedMesh;
        if (isWinterTree && isInst && !obj.userData.keepInWinter) {
          this.resources.disposeObjectTree(obj);
          continue;
        }
        rawObjects.push(obj);

        if (isInst) {
          const src = obj as THREE.InstancedMesh;
          src.computeBoundingSphere();
          const isFoliage = !src.userData.keepInWinter;
          const isTreeLeaves = preset.type === 'tree' && Boolean(src.userData.sway);
          const bakedGeo = bakeLocalInstancedMesh(src, isTreeLeaves);
          const mat = createWorldBatchMaterial(
            src.material as THREE.Material,
            preset.type,
            true,
            this.materials,
            Boolean(src.userData.sway) || isFoliage,
          );
          parts.push({
            geometry: bakedGeo,
            material: mat,
            isFoliage,
            isSway: Boolean(src.userData.sway),
            instanceSubCount: src.count,
          });
        } else if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          const isFoliage = preset.type === 'grass' || preset.type === 'flower';
          mesh.userData.isFoliage = isFoliage;
          const clonedGeo = mesh.geometry.clone();
          const hasVertCols = Boolean(clonedGeo.attributes.color);
          const mat = createWorldBatchMaterial(
            mesh.material as THREE.Material,
            preset.type,
            hasVertCols,
            this.materials,
            isFoliage || preset.type === 'tree' || preset.type === 'bush',
          );
          parts.push({
            geometry: clonedGeo,
            material: mat,
            isFoliage,
            isSway: isFoliage,
            instanceSubCount: 1,
          });
        }
      }

      levels.push({
        parts,
        rawObjects,
        totalSubInstances: isWinterTree ? 0 : Math.max(1, stats.instances),
      });
    }

    const tpl: ChunkCachedTemplate = { key, type: preset.type, levels };
    this.templates.set(key, tpl);
    return tpl;
  }

  private makeBatchKey(
    chunkKey: string,
    templateKey: string,
    lodLevel: 0 | 1 | 2,
    partIndex: number,
  ): string {
    return `${chunkKey}|${templateKey}|L${lodLevel}|P${partIndex}`;
  }

  private getOrCreateBatch(
    chunkKey: string,
    cx: number,
    cz: number,
    templateKey: string,
    lodLevel: 0 | 1 | 2,
    partIndex: number,
    part: BakedTemplatePart,
    initialExpectedCount = 8,
  ): InstancedBatch {
    const batchKey = this.makeBatchKey(chunkKey, templateKey, lodLevel, partIndex);
    const existing = this.batches.get(batchKey);
    if (existing) {
      if (existing.mesh.count >= existing.capacity) {
        this.growBatchCapacity(existing);
      }
      return existing;
    }

    const initialCap = Math.max(16, Math.ceil(initialExpectedCount * 1.5));
    const mesh = new THREE.InstancedMesh(part.geometry, part.material, initialCap);
    mesh.count = 0;
    mesh.castShadow = part.isFoliage ? this.optimization.foliageShadows : true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false; // managed by chunk distance culling + accurate bounding sphere updates
    mesh.userData.batchKey = batchKey;
    mesh.userData.isFoliage = part.isFoliage;
    mesh.userData.chunkKey = chunkKey;
    this.batchedGroup.add(mesh);

    const batch: InstancedBatch = {
      batchKey,
      chunkKey,
      cx,
      cz,
      templateKey,
      lodLevel,
      partIndex,
      mesh,
      capacity: initialCap,
      slotToPlacement: [],
      placementToSlot: new Map(),
    };
    this.batches.set(batchKey, batch);
    return batch;
  }

  private growBatchCapacity(batch: InstancedBatch): void {
    const newCap = Math.max(batch.capacity * 2, Math.ceil((batch.mesh.count + 1) * 1.5));
    const prevMesh = batch.mesh;
    const nextMesh = new THREE.InstancedMesh(prevMesh.geometry, prevMesh.material, newCap);
    nextMesh.count = prevMesh.count;
    nextMesh.castShadow = prevMesh.castShadow;
    nextMesh.receiveShadow = prevMesh.receiveShadow;
    nextMesh.frustumCulled = prevMesh.frustumCulled;
    nextMesh.visible = prevMesh.visible;
    nextMesh.userData = { ...prevMesh.userData };

    for (let i = 0; i < prevMesh.count; i++) {
      prevMesh.getMatrixAt(i, _mat4);
      nextMesh.setMatrixAt(i, _mat4);
      if (prevMesh.instanceColor) {
        prevMesh.getColorAt(i, _swapColor);
        nextMesh.setColorAt(i, _swapColor);
      }
    }
    nextMesh.instanceMatrix.needsUpdate = true;
    if (nextMesh.instanceColor) nextMesh.instanceColor.needsUpdate = true;
    nextMesh.computeBoundingSphere();

    this.batchedGroup.remove(prevMesh);
    prevMesh.dispose();
    this.batchedGroup.add(nextMesh);

    batch.mesh = nextMesh;
    batch.capacity = newCap;
  }

  /**
   * O(1) Swap-Remove inside a single InstancedBatch.
   * Swaps slot `n - 1` into the removed slot `idx`, updates both bijective maps,
   * and decrements `mesh.count` so zero dead holes or ghost instances remain.
   */
  private swapRemoveFromBatch(batch: InstancedBatch, placementId: string): boolean {
    const idx = batch.placementToSlot.get(placementId);
    if (idx === undefined) return false;
    const lastIdx = batch.mesh.count - 1;
    if (idx < 0 || idx > lastIdx) {
      batch.placementToSlot.delete(placementId);
      return false;
    }

    if (idx !== lastIdx) {
      const movedPlacementId = batch.slotToPlacement[lastIdx];
      batch.mesh.getMatrixAt(lastIdx, _swapMat);
      batch.mesh.setMatrixAt(idx, _swapMat);
      if (batch.mesh.instanceColor) {
        batch.mesh.getColorAt(lastIdx, _swapColor);
        batch.mesh.setColorAt(idx, _swapColor);
      }
      batch.slotToPlacement[idx] = movedPlacementId;
      batch.placementToSlot.set(movedPlacementId, idx);
    }

    batch.slotToPlacement.pop();
    batch.placementToSlot.delete(placementId);
    batch.mesh.count = lastIdx;
    batch.mesh.instanceMatrix.needsUpdate = true;
    if (batch.mesh.instanceColor) batch.mesh.instanceColor.needsUpdate = true;
    if (lastIdx > 0) {
      batch.mesh.computeBoundingSphere();
    }

    if (lastIdx === 0) {
      this.batchedGroup.remove(batch.mesh);
      batch.mesh.dispose();
      this.batches.delete(batch.batchKey);
    }
    return true;
  }

  private insertIntoBatches(
    placement: WorldPlacement,
    lodLevel: 0 | 1 | 2,
    expectedHint = 16,
  ): { chunkKey: string; templateKey: string; lodLevel: 0 | 1 | 2; batchKeys: string[] } {
    const preset = placement.preset!;
    const tpl = this.getOrBuildTemplate(preset);
    const clampedLod = Math.min(lodLevel, tpl.levels.length - 1) as 0 | 1 | 2;
    const level = tpl.levels[clampedLod];
    const { cx, cz, chunkKey } = this.getChunkCoordsForPosition(
      placement.position.x,
      placement.position.z,
    );

    composePlacementMatrix(placement, _mat4);
    const batchKeys: string[] = [];

    for (let partIdx = 0; partIdx < level.parts.length; partIdx++) {
      const part = level.parts[partIdx];
      const batch = this.getOrCreateBatch(
        chunkKey,
        cx,
        cz,
        tpl.key,
        clampedLod,
        partIdx,
        part,
        expectedHint,
      );
      const slotIdx = batch.mesh.count;
      batch.mesh.setMatrixAt(slotIdx, _mat4);
      if (batch.mesh.instanceColor) {
        batch.mesh.setColorAt(slotIdx, _white);
      }
      batch.slotToPlacement.push(placement.id);
      batch.placementToSlot.set(placement.id, slotIdx);
      batch.mesh.count = slotIdx + 1;
      batch.mesh.instanceMatrix.needsUpdate = true;
      if (batch.mesh.instanceColor) batch.mesh.instanceColor.needsUpdate = true;
      batch.mesh.computeBoundingSphere();
      batchKeys.push(batch.batchKey);
    }

    return { chunkKey, templateKey: tpl.key, lodLevel: clampedLod, batchKeys };
  }

  private removeBatchedRecord(placementId: string): void {
    const state = this.placementState.get(placementId);
    if (!state || state.mode !== 'batched') return;
    for (const batchKey of state.batchKeys) {
      const batch = this.batches.get(batchKey);
      if (batch) {
        this.swapRemoveFromBatch(batch, placementId);
      }
    }
    this.placementState.delete(placementId);
  }

  private createIndividualOrDetachedGroup(
    placement: WorldPlacement,
  ): {
    node: THREE.Group;
    templateKey: string;
    mixer?: THREE.AnimationMixer;
    animRoot?: THREE.Object3D;
    ownsMats: THREE.Material[];
    ownsGeos: THREE.BufferGeometry[];
  } {
    const preset = placement.preset!;
    const templateKey = templateKeyForPlacement(preset, this.optimization.qualityProfile);
    const holder = new THREE.Group();
    holder.position.set(placement.position.x, placement.position.y, placement.position.z);
    holder.rotation.set(placement.rotation.x, placement.rotation.y, placement.rotation.z, 'YXZ');
    holder.scale.set(placement.scale.x, placement.scale.y, placement.scale.z);
    holder.userData.placementId = placement.id;
    holder.userData.presetId = placement.presetId;

    const ownsMats: THREE.Material[] = [];
    const ownsGeos: THREE.BufferGeometry[] = [];

    if (preset.type === 'glb') {
      if (isBuiltinObjectGlbId(preset.customGlbId)) {
        const builtin = buildBuiltinObjectGroup(preset.customGlbId!);
        const baseScale = preset.customGlbScale ?? 1;
        builtin.scale.setScalar(baseScale);
        builtin.traverse((obj) => {
          obj.userData.placementId = placement.id;
          if ((obj as THREE.Mesh).isMesh) {
            const m = obj as THREE.Mesh;
            ownsGeos.push(m.geometry);
            if (Array.isArray(m.material)) ownsMats.push(...m.material);
            else if (m.material) ownsMats.push(m.material);
          }
        });
        holder.add(builtin);
        return { node: holder, templateKey, ownsMats, ownsGeos };
      }

      const cached = getCachedCustomGlb(preset.customGlbId);
      if (!cached) {
        const boxGeo = new THREE.BoxGeometry(1.1, 1.8, 1.1);
        boxGeo.translate(0, 0.9, 0);
        const boxMat = new THREE.MeshBasicMaterial({ color: '#f4d35e', wireframe: true });
        const ph = new THREE.Mesh(boxGeo, boxMat);
        ph.userData.placementId = placement.id;
        ownsGeos.push(boxGeo);
        ownsMats.push(boxMat);
        holder.add(ph);
        return { node: holder, templateKey, ownsMats, ownsGeos };
      }

      const cloned = skeletonClone(cached.scene);
      const baseScale = preset.customGlbScale ?? cached.info.defaultScale ?? 1;
      cloned.scale.setScalar(baseScale);
      cloned.traverse((obj) => {
        obj.userData.placementId = placement.id;
        if ((obj as THREE.Mesh).isMesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
      });
      holder.add(cloned);

      let mixer: THREE.AnimationMixer | undefined;
      const profile = preset.customGlbId ? getCharacterProfile(preset.customGlbId) : null;
      const preferredName = profile?.defaultClipName ?? profile?.clipMap.idle;
      let targetClip: THREE.AnimationClip | undefined = preferredName
        ? cached.animations.find((c) => c.name === preferredName)
        : undefined;
      if (!targetClip && preferredName) {
        const targetNodes = collectSkeletonNodeNames(cached.scene);
        const rigKind = classifyRig(cached.scene).kind;
        for (const { entry, clip } of getAllStockAnimationClips()) {
          if (entry.name === preferredName && isClipCompatibleWithSkeleton(targetNodes, clip, rigKind)) {
            targetClip = clip;
            break;
          }
        }
        if (!targetClip) {
          for (const info of listCachedCustomGlbs()) {
            const other = getCachedCustomGlb(info.id);
            if (!other) continue;
            const match = other.animations.find(
              (c) =>
                c.name === preferredName &&
                isClipCompatibleWithSkeleton(targetNodes, c, rigKind),
            );
            if (match) {
              targetClip = match;
              break;
            }
          }
        }
      }
      if (!targetClip && cached.animations.length > 0) {
        targetClip = cached.animations[0];
      }
      if (targetClip) {
        mixer = new THREE.AnimationMixer(cloned);
        mixer.clipAction(targetClip).play();
      }
      return { node: holder, templateKey, mixer, animRoot: cloned, ownsMats, ownsGeos };
    }

    const tpl = this.getOrBuildTemplate(preset);
    const level0 = tpl.levels[0];
    if (level0) {
      for (const obj of level0.rawObjects) {
        if ((obj as THREE.InstancedMesh).isInstancedMesh) {
          const src = obj as THREE.InstancedMesh;
          const copy = new THREE.InstancedMesh(src.geometry, src.material, 0);
          copy.count = src.count;
          copy.instanceMatrix = src.instanceMatrix;
          copy.instanceColor = src.instanceColor;
          copy.boundingSphere = src.boundingSphere ? src.boundingSphere.clone() : null;
          copy.castShadow = src.userData.isFoliage ? this.optimization.foliageShadows : src.castShadow;
          copy.receiveShadow = src.receiveShadow;
          copy.userData.isFoliage = Boolean(src.userData.isFoliage);
          copy.userData.placementId = placement.id;
          holder.add(copy);
        } else {
          const clone = obj.clone();
          clone.castShadow = obj.userData.isFoliage ? this.optimization.foliageShadows : obj.castShadow;
          clone.userData.isFoliage = Boolean(obj.userData.isFoliage);
          clone.userData.placementId = placement.id;
          holder.add(clone);
        }
      }
    }

    return { node: holder, templateKey, ownsMats, ownsGeos };
  }

  private removeIndividualNode(placementId: string): void {
    const entry = this.individualNodes.get(placementId);
    if (!entry) return;
    if (entry.mixer) {
      entry.mixer.stopAllAction();
      if (entry.animRoot) entry.mixer.uncacheRoot(entry.animRoot);
    }
    this.individualGroup.remove(entry.node);
    for (const g of entry.ownsCustomGeometries) g.dispose();
    for (const m of entry.ownsCustomMaterials) m.dispose();
    this.individualNodes.delete(placementId);
    this.placementState.delete(placementId);
  }

  private removeDetachedNode(placementId: string): void {
    const entry = this.detachedNodes.get(placementId);
    if (!entry) return;
    this.detachedGroup.remove(entry.node);
    this.detachedNodes.delete(placementId);
    this.placementState.delete(placementId);
  }

  /**
   * Detach-on-Edit: pulls a batched asset out of its Chunk InstancedBatch via O(1) Swap-Remove
   * and mounts it as an independent editable THREE.Group in detachedGroup.
   */
  detachPlacement(placementId: string): THREE.Object3D | null {
    const detachedExisting = this.detachedNodes.get(placementId);
    if (detachedExisting) return detachedExisting.node;

    const indExisting = this.individualNodes.get(placementId);
    if (indExisting) return indExisting.node;

    const state = this.placementState.get(placementId);
    if (!state || state.mode !== 'batched') return null;

    const placement = state.placement;
    this.removeBatchedRecord(placementId);

    const built = this.createIndividualOrDetachedGroup(placement);
    this.detachedGroup.add(built.node);
    const { chunkKey } = this.getChunkCoordsForPosition(placement.position.x, placement.position.z);
    this.detachedNodes.set(placementId, {
      placementId,
      placement,
      templateKey: built.templateKey,
      node: built.node,
      chunkKey,
    });
    this.placementState.set(placementId, {
      placement,
      mode: 'detached',
      chunkKey,
      templateKey: built.templateKey,
      lodLevel: 0,
      batchKeys: [],
    });
    return built.node;
  }

  /**
   * Reattaches a previously detached placement back into its (possibly new) Chunk InstancedBatch.
   */
  reattachPlacement(placementId: string, updatedPlacement?: WorldPlacement): boolean {
    const detached = this.detachedNodes.get(placementId);
    if (!detached) return false;
    const p = updatedPlacement ? JSON.parse(JSON.stringify(updatedPlacement)) as WorldPlacement : detached.placement;
    this.removeDetachedNode(placementId);

    const { cx, cz, chunkKey } = this.getChunkCoordsForPosition(p.position.x, p.position.z);
    const lodLevel = this.chunkLodMap.get(chunkKey) ?? this.resolveDesiredLodLevel(p.preset!, cx, cz, this.chunkCameraPos);
    const inserted = this.insertIntoBatches(p, lodLevel);
    this.placementState.set(p.id, {
      placement: p,
      mode: 'batched',
      chunkKey: inserted.chunkKey,
      templateKey: inserted.templateKey,
      lodLevel: inserted.lodLevel,
      batchKeys: inserted.batchKeys,
    });
    this.applyVisibilityFilterForPlacement(p.id);
    return true;
  }

  updateDetachedPreviewTransform(
    placementId: string,
    transform: {
      position?: { x: number; y: number; z: number };
      rotation?: { x: number; y: number; z: number };
      scale?: { x: number; y: number; z: number };
    },
  ): void {
    const node = this.detachedNodes.get(placementId)?.node ?? this.individualNodes.get(placementId)?.node;
    if (!node) return;
    if (transform.position) {
      node.position.set(transform.position.x, transform.position.y, transform.position.z);
    }
    if (transform.rotation) {
      node.rotation.set(transform.rotation.x, transform.rotation.y, transform.rotation.z, 'YXZ');
    }
    if (transform.scale) {
      node.scale.set(transform.scale.x, transform.scale.y, transform.scale.z);
    }
  }

  /**
   * Upserts a single placement incrementally (no full-world rebuild).
   */
  upsertPlacement(placement: WorldPlacement): void {
    const copy = JSON.parse(JSON.stringify(placement)) as WorldPlacement;
    if (!copy.preset) return;

    const existing = this.placementState.get(copy.id);
    const isIndiv = this.isIndividualPlacement(copy);
    const desiredTemplateKey = templateKeyForPlacement(copy.preset, this.optimization.qualityProfile);
    const { cx, cz, chunkKey } = this.getChunkCoordsForPosition(copy.position.x, copy.position.z);
    const desiredLod = this.chunkLodMap.get(chunkKey) ?? this.resolveDesiredLodLevel(copy.preset, cx, cz, this.chunkCameraPos);

    if (existing) {
      if (existing.mode === 'individual' && isIndiv && existing.templateKey === desiredTemplateKey) {
        const ind = this.individualNodes.get(copy.id);
        if (ind) {
          ind.placement = copy;
          ind.node.position.set(copy.position.x, copy.position.y, copy.position.z);
          ind.node.rotation.set(copy.rotation.x, copy.rotation.y, copy.rotation.z, 'YXZ');
          ind.node.scale.set(copy.scale.x, copy.scale.y, copy.scale.z);
          ind.node.visible = !this.hiddenLayerIds.has(copy.layerId);
          existing.placement = copy;
          existing.chunkKey = chunkKey;
          return;
        }
      }

      if (existing.mode === 'detached') {
        const det = this.detachedNodes.get(copy.id);
        if (det && !isIndiv && det.templateKey === desiredTemplateKey) {
          det.placement = copy;
          det.chunkKey = chunkKey;
          det.node.position.set(copy.position.x, copy.position.y, copy.position.z);
          det.node.rotation.set(copy.rotation.x, copy.rotation.y, copy.rotation.z, 'YXZ');
          det.node.scale.set(copy.scale.x, copy.scale.y, copy.scale.z);
          det.node.visible = !this.hiddenLayerIds.has(copy.layerId);
          existing.placement = copy;
          existing.chunkKey = chunkKey;
          return;
        }
        this.removeDetachedNode(copy.id);
      }

      if (
        existing.mode === 'batched' &&
        !isIndiv &&
        existing.chunkKey === chunkKey &&
        existing.templateKey === desiredTemplateKey &&
        existing.lodLevel === desiredLod
      ) {
        // Check if actual transform or layer visibility changed
        composePlacementMatrix(copy, _mat4);
        for (const batchKey of existing.batchKeys) {
          const batch = this.batches.get(batchKey);
          if (!batch) continue;
          const idx = batch.placementToSlot.get(copy.id);
          if (idx !== undefined) {
            batch.mesh.setMatrixAt(idx, _mat4);
            batch.mesh.instanceMatrix.needsUpdate = true;
            batch.mesh.computeBoundingSphere();
          }
        }
        existing.placement = copy;
        return;
      }

      // Remove old representation cleanly before re-inserting
      if (existing.mode === 'batched') this.removeBatchedRecord(copy.id);
      else if (existing.mode === 'individual') this.removeIndividualNode(copy.id);
      else this.removeDetachedNode(copy.id);
    }

    if (isIndiv) {
      const built = this.createIndividualOrDetachedGroup(copy);
      built.node.visible = !this.hiddenLayerIds.has(copy.layerId);
      this.individualGroup.add(built.node);
      this.individualNodes.set(copy.id, {
        placementId: copy.id,
        placement: copy,
        templateKey: built.templateKey,
        node: built.node,
        mixer: built.mixer,
        animRoot: built.animRoot,
        ownsCustomMaterials: built.ownsMats,
        ownsCustomGeometries: built.ownsGeos,
      });
      this.placementState.set(copy.id, {
        placement: copy,
        mode: 'individual',
        chunkKey,
        templateKey: built.templateKey,
        lodLevel: 0,
        batchKeys: [],
      });
      return;
    }

    const inserted = this.insertIntoBatches(copy, desiredLod);
    this.placementState.set(copy.id, {
      placement: copy,
      mode: 'batched',
      chunkKey: inserted.chunkKey,
      templateKey: inserted.templateKey,
      lodLevel: inserted.lodLevel,
      batchKeys: inserted.batchKeys,
    });
  }

  removePlacement(placementId: string): boolean {
    const state = this.placementState.get(placementId);
    if (!state) return false;
    if (state.mode === 'batched') {
      this.removeBatchedRecord(placementId);
      return true;
    }
    if (state.mode === 'detached') {
      this.removeDetachedNode(placementId);
      return true;
    }
    this.removeIndividualNode(placementId);
    return true;
  }

  /**
   * Synchronizes WorldProject placements, layers, and optimization settings incrementally.
   * Only touched/changed/added/removed placements are updated via Swap-Remove or slot upsert.
   */
  syncPlacements(
    placements: readonly WorldPlacement[],
    options?: {
      optimization?: IslandOptimizationSettings;
      layers?: readonly WorldLayer[];
    },
  ): void {
    const prevProfile = this.optimization.qualityProfile;
    const prevFoliageShadows = this.optimization.foliageShadows;
    if (options?.optimization) {
      this.optimization = { ...options.optimization };
    }

    if (options?.layers) {
      this.hiddenLayerIds.clear();
      for (const layer of options.layers) {
        if (!layer.visible) this.hiddenLayerIds.add(layer.id);
      }
    }

    const profileChanged = prevProfile !== this.optimization.qualityProfile;
    if (profileChanged) {
      this.clearPlacementsOnly();
      this.clearTemplateCache();
    }

    const incomingVisible = placements.filter((p) => !this.hiddenLayerIds.has(p.layerId));
    const nextIds = new Set(incomingVisible.map((p) => p.id));

    for (const existingId of Array.from(this.placementState.keys())) {
      if (!nextIds.has(existingId)) {
        this.removePlacement(existingId);
      }
    }

    for (const p of incomingVisible) {
      const prev = this.placementState.get(p.id);
      if (
        prev &&
        prev.mode !== 'detached' &&
        prev.placement.presetId === p.presetId &&
        prev.placement.kind === p.kind &&
        prev.placement.layerId === p.layerId &&
        prev.placement.position.x === p.position.x &&
        prev.placement.position.y === p.position.y &&
        prev.placement.position.z === p.position.z &&
        prev.placement.rotation.x === p.rotation.x &&
        prev.placement.rotation.y === p.rotation.y &&
        prev.placement.rotation.z === p.rotation.z &&
        prev.placement.scale.x === p.scale.x &&
        prev.placement.scale.y === p.scale.y &&
        prev.placement.scale.z === p.scale.z
      ) {
        continue;
      }
      this.upsertPlacement(p);
    }

    if (prevFoliageShadows !== this.optimization.foliageShadows || profileChanged) {
      this.applyShadowPolicy();
    }
  }

  applyVisibilityFromLayers(layers: readonly WorldLayer[], placements: readonly WorldPlacement[]): void {
    const changed =
      layers.some((l) => !l.visible !== this.hiddenLayerIds.has(l.id)) ||
      Array.from(this.hiddenLayerIds).some((id) => isLayerVisible([...layers], id));
    if (changed) {
      this.syncPlacements(placements, { layers });
    }
  }

  private applyVisibilityFilterForPlacement(placementId: string): void {
    const state = this.placementState.get(placementId);
    if (!state) return;
    const vis = !this.hiddenLayerIds.has(state.placement.layerId);
    if (state.mode === 'individual') {
      const ind = this.individualNodes.get(placementId);
      if (ind) ind.node.visible = vis;
    } else if (state.mode === 'detached') {
      const det = this.detachedNodes.get(placementId);
      if (det) det.node.visible = vis;
    }
  }

  applyShadowPolicy(): void {
    const foliageShadows = this.optimization.foliageShadows;
    for (const batch of this.batches.values()) {
      if (batch.mesh.userData.isFoliage) {
        batch.mesh.castShadow = foliageShadows;
      }
    }
    this.individualGroup.traverse((obj) => {
      if (obj.userData.isFoliage) obj.castShadow = foliageShadows;
    });
    this.detachedGroup.traverse((obj) => {
      if (obj.userData.isFoliage) obj.castShadow = foliageShadows;
    });
  }

  stepAnimations(dt: number): void {
    if (dt <= 0) return;
    for (const entry of this.individualNodes.values()) {
      if (entry.mixer && entry.node.visible) {
        entry.mixer.update(dt);
      }
    }
  }

  stepDistanceCulling(cameraPos: THREE.Vector3): { visibleObjects: number; visibleInstances: number } {
    this.chunkCameraPos.copy(cameraPos);
    const maxDist = Math.max(85, this.optimization.cullDistance);
    const maxDistSq = maxDist * maxDist;
    const chunkHalfDiag = this.chunkSize * 0.72;
    let visibleObjects = 0;
    let visibleInstances = 0;

    for (const batch of this.batches.values()) {
      const centerX = (batch.cx + 0.5) * this.chunkSize;
      const centerZ = (batch.cz + 0.5) * this.chunkSize;
      const dx = centerX - cameraPos.x;
      const dz = centerZ - cameraPos.z;
      const effectiveDist = Math.max(0, Math.hypot(dx, dz) - chunkHalfDiag);
      const vis = effectiveDist * effectiveDist <= maxDistSq;
      batch.mesh.visible = vis;
      if (vis && batch.partIndex === 0) {
        visibleObjects += batch.mesh.count;
      }
      if (vis) {
        visibleInstances += batch.mesh.count;
      }
    }

    for (const entry of this.detachedNodes.values()) {
      const pos = entry.node.position;
      const dx = pos.x - cameraPos.x;
      const dy = pos.y - cameraPos.y;
      const dz = pos.z - cameraPos.z;
      const vis = dx * dx + dy * dy + dz * dz <= maxDistSq;
      entry.node.visible = vis;
      if (vis) visibleObjects++;
    }

    for (const entry of this.individualNodes.values()) {
      const pos = entry.node.position;
      const dx = pos.x - cameraPos.x;
      const dy = pos.y - cameraPos.y;
      const dz = pos.z - cameraPos.z;
      const vis = dx * dx + dy * dy + dz * dz <= maxDistSq * 1.4;
      entry.node.visible = vis;
      if (vis) visibleObjects++;
    }

    return { visibleObjects, visibleInstances };
  }

  updateLodForCamera(cameraPos: THREE.Vector3): number {
    this.chunkCameraPos.copy(cameraPos);
    if (this.optimization.qualityProfile !== 'balanced') return 0;

    // Group currently batched placements by chunkKey to avoid per-asset churn unless chunk band shifts
    const chunkMoves: Array<{ placement: WorldPlacement; desiredLod: 0 | 1 | 2 }> = [];
    for (const state of this.placementState.values()) {
      if (state.mode !== 'batched' || !state.placement.preset) continue;
      const { cx, cz } = this.getChunkCoordsForPosition(
        state.placement.position.x,
        state.placement.position.z,
      );
      const desiredLod = this.resolveDesiredLodLevel(state.placement.preset, cx, cz, cameraPos);
      this.chunkLodMap.set(state.chunkKey, desiredLod);
      if (desiredLod !== state.lodLevel) {
        chunkMoves.push({ placement: state.placement, desiredLod });
      }
    }

    for (const mv of chunkMoves) {
      this.removeBatchedRecord(mv.placement.id);
      const inserted = this.insertIntoBatches(mv.placement, mv.desiredLod);
      this.placementState.set(mv.placement.id, {
        placement: mv.placement,
        mode: 'batched',
        chunkKey: inserted.chunkKey,
        templateKey: inserted.templateKey,
        lodLevel: inserted.lodLevel,
        batchKeys: inserted.batchKeys,
      });
    }
    return chunkMoves.length;
  }

  /**
   * Resolves a Three.js raycast hit back to its logical placementId whether it hit
   * an InstancedBatch (`hit.instanceId`) or an individual/detached Object3D hierarchy.
   */
  resolvePlacementFromIntersection(hit: THREE.Intersection): string | null {
    const batchKey = hit.object?.userData?.batchKey;
    if (typeof batchKey === 'string' && typeof hit.instanceId === 'number') {
      const batch = this.batches.get(batchKey);
      if (batch && hit.instanceId >= 0 && hit.instanceId < batch.slotToPlacement.length) {
        return batch.slotToPlacement[hit.instanceId];
      }
    }

    let cur: THREE.Object3D | null = hit.object;
    while (cur) {
      if (typeof cur.userData.placementId === 'string') {
        return cur.userData.placementId;
      }
      cur = cur.parent;
    }
    return null;
  }

  getRaycastTargets(): THREE.Object3D[] {
    const targets: THREE.Object3D[] = [];
    for (const batch of this.batches.values()) {
      if (batch.mesh.visible && batch.mesh.count > 0) {
        targets.push(batch.mesh);
      }
    }
    for (const entry of this.detachedNodes.values()) {
      if (entry.node.visible) targets.push(entry.node);
    }
    for (const entry of this.individualNodes.values()) {
      if (entry.node.visible) targets.push(entry.node);
    }
    return targets;
  }

  isDetached(placementId: string): boolean {
    return this.detachedNodes.has(placementId);
  }

  getBatches(): InstancedBatch[] {
    return Array.from(this.batches.values());
  }

  verifyInvariants(): InvariantViolation[] {
    const violations: InvariantViolation[] = [];

    for (const batch of this.batches.values()) {
      if (batch.slotToPlacement.length !== batch.mesh.count) {
        violations.push({
          batchKey: batch.batchKey,
          message: `slotToPlacement.length (${batch.slotToPlacement.length}) !== mesh.count (${batch.mesh.count})`,
        });
      }
      if (batch.placementToSlot.size !== batch.mesh.count) {
        violations.push({
          batchKey: batch.batchKey,
          message: `placementToSlot.size (${batch.placementToSlot.size}) !== mesh.count (${batch.mesh.count})`,
        });
      }
      if (batch.mesh.count > batch.capacity) {
        violations.push({
          batchKey: batch.batchKey,
          message: `mesh.count (${batch.mesh.count}) exceeds capacity (${batch.capacity})`,
        });
      }
      for (let i = 0; i < batch.slotToPlacement.length; i++) {
        const pid = batch.slotToPlacement[i];
        const rev = batch.placementToSlot.get(pid);
        if (rev !== i) {
          violations.push({
            batchKey: batch.batchKey,
            message: `Reverse slot mismatch at ${i} (${pid} -> ${rev})`,
          });
        }
        if (this.detachedNodes.has(pid) || this.individualNodes.has(pid)) {
          violations.push({
            batchKey: batch.batchKey,
            message: `Placement ${pid} exists simultaneously in batch and detached/individual nodes`,
          });
        }
      }
    }

    return violations;
  }

  getStats(): ChunkInstancerStats {
    const chunks = new Set<string>();
    let batchedPlacements = 0;
    let totalSubInstances = 0;
    const seenPrimary = new Set<string>();

    for (const batch of this.batches.values()) {
      chunks.add(batch.chunkKey);
      for (const pid of batch.slotToPlacement) {
        seenPrimary.add(pid);
      }
      totalSubInstances += batch.mesh.count;
    }
    batchedPlacements = seenPrimary.size;

    const detachedPlacements = this.detachedNodes.size;
    const individualPlacements = this.individualNodes.size;
    const totalPlacements = batchedPlacements + detachedPlacements + individualPlacements;
    const batchedDrawCalls =
      this.batches.size +
      detachedPlacements * 2 +
      individualPlacements * 3;
    const estimatedSingleDrawCalls = Math.max(totalPlacements, totalPlacements * 2);

    return {
      totalPlacements,
      batchedPlacements,
      detachedPlacements,
      individualPlacements,
      batchCount: this.batches.size,
      chunkCount: chunks.size,
      cachedTemplates: this.templates.size,
      estimatedSingleDrawCalls,
      batchedDrawCalls,
      totalSubInstances,
    };
  }

  private clearPlacementsOnly(): void {
    for (const batch of this.batches.values()) {
      this.batchedGroup.remove(batch.mesh);
      batch.mesh.dispose();
    }
    this.batches.clear();

    for (const entry of Array.from(this.individualNodes.values())) {
      this.removeIndividualNode(entry.placementId);
    }
    for (const entry of Array.from(this.detachedNodes.values())) {
      this.removeDetachedNode(entry.placementId);
    }
    this.placementState.clear();
  }

  private clearTemplateCache(): void {
    for (const tpl of this.templates.values()) {
      for (const lv of tpl.levels) {
        for (const part of lv.parts) {
          part.geometry.dispose();
          part.material.dispose();
        }
        for (const raw of lv.rawObjects) {
          this.resources.disposeObjectTree(raw);
        }
      }
    }
    this.templates.clear();
  }

  dispose(): void {
    this.clearPlacementsOnly();
    this.clearTemplateCache();
  }
}
