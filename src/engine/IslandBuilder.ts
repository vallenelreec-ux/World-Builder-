import * as THREE from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { getCachedCustomGlb } from '../core/CustomGlbStorage';
import { MaterialManager } from '../core/MaterialManager';
import { ResourceManager } from '../core/ResourceManager';
import { createRng } from '../core/SeededRandom';
import { GENERATOR_REGISTRY } from '../studios/plantGenerator';
import type {
  AssetPreset,
  AssetType,
  BuildOptions,
  IslandOptimizationSettings,
  IslandPlacement,
  IslandQualityProfile,
} from '../types/lab';

interface TemplateLevel {
  meshes: THREE.Object3D[];
  instances: number;
}

interface CachedTemplate {
  key: string;
  type: AssetType;
  levels: TemplateLevel[];
}

interface PlacementNodeEntry {
  node: THREE.Object3D;
  key: string;
  instances: number;
  mixer?: THREE.AnimationMixer;
  animRoot?: THREE.Object3D;
}

const LOD_DISTANCES: Record<AssetType, [number, number, number]> = {
  tree: [0, 18, 38],
  bush: [0, 11, 24],
  flower: [0, 8, 18],
  grass: [0, 8, 18],
  rock: [0, 16, 36],
  glb: [0, 28, 60],
};

function templateCacheKey(preset: AssetPreset, profile: IslandQualityProfile): string {
  if (preset.type === 'glb') {
    const cached = getCachedCustomGlb(preset.customGlbId);
    const scale = preset.customGlbScale ?? cached?.info.defaultScale ?? 1;
    return [
      'glb',
      preset.customGlbId || 'missing',
      scale.toFixed(4),
      cached ? 'loaded' : 'missing',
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

function presetToBuildOptions(preset: AssetPreset, detailOverride?: 1 | 2 | 3): BuildOptions {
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

export class IslandBuilder {
  public readonly group = new THREE.Group();

  private materials: MaterialManager;
  private resources: ResourceManager;
  private templates = new Map<string, CachedTemplate>();
  private scratchContainer = new THREE.Group();
  private placementNodes = new Map<string, PlacementNodeEntry>();
  private optimization: IslandOptimizationSettings;

  constructor(
    materials: MaterialManager,
    resources: ResourceManager,
    optimization: IslandOptimizationSettings,
  ) {
    this.materials = materials;
    this.resources = resources;
    this.optimization = { ...optimization };
    this.group.name = 'IslandPlacements';
  }

  private getOrBuildTemplate(preset: AssetPreset): CachedTemplate {
    const key = templateCacheKey(preset, this.optimization.qualityProfile);
    const existing = this.templates.get(key);
    if (existing) return existing;

    const gen = GENERATOR_REGISTRY[preset.type];
    const isWinterTree = preset.type === 'tree' && preset.season === 'winter';

    let detailList: Array<1 | 2 | 3>;
    if (this.optimization.qualityProfile === 'high') {
      detailList = [Math.max(2, preset.detail) as 1 | 2 | 3];
    } else if (this.optimization.qualityProfile === 'low-draw') {
      detailList = [1];
    } else {
      detailList = [...new Set<1 | 2 | 3>([preset.detail, Math.max(1, preset.detail - 1) as 1 | 2 | 3, 1])];
    }

    const levels: TemplateLevel[] = [];
    for (const det of detailList) {
      const stats = gen(createRng(preset.seed), presetToBuildOptions(preset, det), this.materials, this.scratchContainer);
      const created = this.scratchContainer.children.splice(0);
      const kept: THREE.Object3D[] = [];

      for (const obj of created) {
        const isInst = (obj as THREE.InstancedMesh).isInstancedMesh;
        if (isWinterTree && isInst && !obj.userData.keepInWinter) {
          this.resources.disposeObjectTree(obj);
          continue;
        }
        if (isInst) {
          (obj as THREE.InstancedMesh).computeBoundingSphere();
          obj.userData.isFoliage = !obj.userData.keepInWinter;
        } else {
          obj.userData.isFoliage = preset.type === 'grass' || preset.type === 'flower';
        }
        kept.push(obj);
      }

      levels.push({
        meshes: kept,
        instances: isWinterTree ? 0 : stats.instances,
      });
    }

    const tpl: CachedTemplate = { key, type: preset.type, levels };
    this.templates.set(key, tpl);
    return tpl;
  }

  private instantiateLevelGroup(meshes: THREE.Object3D[], placementId: string): THREE.Group {
    const g = new THREE.Group();
    g.userData.placementId = placementId;
    for (const m of meshes) {
      if ((m as THREE.InstancedMesh).isInstancedMesh) {
        const src = m as THREE.InstancedMesh;
        const copy = new THREE.InstancedMesh(src.geometry, src.material, 0);
        copy.count = src.count;
        copy.instanceMatrix = src.instanceMatrix;
        copy.instanceColor = src.instanceColor;
        copy.boundingSphere = src.boundingSphere ? src.boundingSphere.clone() : null;
        copy.castShadow = src.userData.isFoliage ? this.optimization.foliageShadows : src.castShadow;
        copy.receiveShadow = src.receiveShadow;
        copy.userData.isFoliage = Boolean(src.userData.isFoliage);
        copy.userData.placementId = placementId;
        g.add(copy);
      } else {
        const clone = m.clone();
        clone.castShadow = m.userData.isFoliage ? this.optimization.foliageShadows : m.castShadow;
        clone.userData.isFoliage = Boolean(m.userData.isFoliage);
        clone.userData.placementId = placementId;
        g.add(clone);
      }
    }
    return g;
  }

  private createGlbPlacementNode(placement: IslandPlacement): PlacementNodeEntry {
    const key = templateCacheKey(placement.preset, this.optimization.qualityProfile);
    const cached = getCachedCustomGlb(placement.preset.customGlbId);
    const holder = new THREE.Group();
    holder.position.set(placement.x, placement.y, placement.z);
    holder.rotation.y = placement.rotationY;
    holder.scale.setScalar(placement.scale);
    holder.userData.placementId = placement.id;
    holder.userData.presetId = placement.presetId;

    if (!cached) {
      const boxGeo = new THREE.BoxGeometry(1.1, 1.8, 1.1);
      boxGeo.translate(0, 0.9, 0);
      const boxMat = new THREE.MeshBasicMaterial({ color: '#f4d35e', wireframe: true });
      const placeholder = new THREE.Mesh(boxGeo, boxMat);
      placeholder.userData.placementId = placement.id;
      placeholder.userData.isPlaceholder = true;
      holder.add(placeholder);
      return { node: holder, key, instances: 1 };
    }

    const cloned = skeletonClone(cached.scene);
    const baseScale = placement.preset.customGlbScale ?? cached.info.defaultScale ?? 1;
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
    if (cached.animations.length > 0) {
      mixer = new THREE.AnimationMixer(cloned);
      const action = mixer.clipAction(cached.animations[0]);
      action.play();
    }

    return {
      node: holder,
      key,
      instances: Math.max(1, cached.info.meshes),
      mixer,
      animRoot: cloned,
    };
  }

  private createPlacementNode(placement: IslandPlacement): PlacementNodeEntry {
    if (placement.preset.type === 'glb') {
      return this.createGlbPlacementNode(placement);
    }

    const tpl = this.getOrBuildTemplate(placement.preset);
    const dists = LOD_DISTANCES[tpl.type];
    let node: THREE.Object3D;

    if (tpl.levels.length > 1) {
      const lod = new THREE.LOD();
      tpl.levels.forEach((lv, k) => {
        lod.addLevel(this.instantiateLevelGroup(lv.meshes, placement.id), dists[k] ?? k * 16, 0.08);
      });
      node = lod;
    } else {
      node = this.instantiateLevelGroup(tpl.levels[0].meshes, placement.id);
    }

    node.position.set(placement.x, placement.y, placement.z);
    node.rotation.y = placement.rotationY;
    node.scale.setScalar(placement.scale);
    node.userData.placementId = placement.id;
    node.userData.presetId = placement.presetId;

    return {
      node,
      key: tpl.key,
      instances: tpl.levels[0]?.instances ?? 0,
    };
  }

  private cleanupPlacementEntry(entry: PlacementNodeEntry): void {
    if (entry.mixer) {
      entry.mixer.stopAllAction();
      if (entry.animRoot) entry.mixer.uncacheRoot(entry.animRoot);
    }
    entry.node.traverse((obj) => {
      if (obj.userData.isPlaceholder && (obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
    });
  }

  syncPlacements(placements: IslandPlacement[], nextOpt?: IslandOptimizationSettings): void {
    const prevProfile = this.optimization.qualityProfile;
    const prevFoliageShadows = this.optimization.foliageShadows;
    if (nextOpt) {
      this.optimization = { ...nextOpt };
    }

    const profileChanged = prevProfile !== this.optimization.qualityProfile;
    if (profileChanged) {
      this.clearInstancesOnly();
      this.clearTemplateCache();
    }

    const nextIds = new Set(placements.map((p) => p.id));

    for (const [id, entry] of this.placementNodes.entries()) {
      if (!nextIds.has(id)) {
        this.group.remove(entry.node);
        this.cleanupPlacementEntry(entry);
        this.placementNodes.delete(id);
      }
    }

    for (const p of placements) {
      const desiredKey = templateCacheKey(p.preset, this.optimization.qualityProfile);
      const existing = this.placementNodes.get(p.id);
      if (existing && existing.key === desiredKey) {
        existing.node.position.set(p.x, p.y, p.z);
        existing.node.rotation.y = p.rotationY;
        existing.node.scale.setScalar(p.scale);
      } else {
        if (existing) {
          this.group.remove(existing.node);
          this.cleanupPlacementEntry(existing);
          this.placementNodes.delete(p.id);
        }
        const created = this.createPlacementNode(p);
        this.placementNodes.set(p.id, created);
        this.group.add(created.node);
      }
    }

    if (prevFoliageShadows !== this.optimization.foliageShadows || profileChanged) {
      this.applyShadowPolicy();
    }
  }

  applyShadowPolicy(): void {
    const foliageShadows = this.optimization.foliageShadows;
    this.group.traverse((obj) => {
      if (obj.userData.isFoliage) {
        obj.castShadow = foliageShadows;
      }
    });
  }

  stepAnimations(dt: number): void {
    if (dt <= 0) return;
    for (const entry of this.placementNodes.values()) {
      if (entry.mixer && entry.node.visible) {
        entry.mixer.update(dt);
      }
    }
  }

  stepDistanceCulling(cameraPos: THREE.Vector3): { visibleObjects: number; visibleInstances: number } {
    const maxDist = this.optimization.cullDistance;
    const maxDistSq = maxDist * maxDist;
    let visibleObjects = 0;
    let visibleInstances = 0;

    for (const entry of this.placementNodes.values()) {
      const pos = entry.node.position;
      const dx = pos.x - cameraPos.x;
      const dy = pos.y - cameraPos.y;
      const dz = pos.z - cameraPos.z;
      const visible = dx * dx + dy * dy + dz * dz <= maxDistSq;
      entry.node.visible = visible;
      if (visible) {
        visibleObjects++;
        visibleInstances += entry.instances;
      }
    }

    return { visibleObjects, visibleInstances };
  }

  getStats(): { totalPlacements: number; cachedTemplates: number; totalInstances: number } {
    let totalInstances = 0;
    for (const entry of this.placementNodes.values()) {
      totalInstances += entry.instances;
    }
    return {
      totalPlacements: this.placementNodes.size,
      cachedTemplates: this.templates.size,
      totalInstances,
    };
  }

  private clearInstancesOnly(): void {
    for (const entry of this.placementNodes.values()) {
      this.cleanupPlacementEntry(entry);
    }
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[this.group.children.length - 1]);
    }
    this.placementNodes.clear();
  }

  private clearTemplateCache(): void {
    for (const tpl of this.templates.values()) {
      for (const lv of tpl.levels) {
        for (const m of lv.meshes) {
          this.resources.disposeObjectTree(m);
        }
      }
    }
    this.templates.clear();
  }

  dispose(): void {
    this.clearInstancesOnly();
    this.clearTemplateCache();
  }
}
