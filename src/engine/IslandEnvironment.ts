import * as THREE from 'three';
import { GroundMaterialTextures, resolveGroundSurface } from '../core/GroundTextures';
import { DEFAULT_GROUND_TEXTURE_SETTINGS } from '../core/IslandStorage';
import type { WindUniforms } from '../core/MaterialManager';
import { createRng } from '../core/SeededRandom';
import { HeightField } from '../terrain/HeightField';
import {
  TerrainChunkManager,
  type TerrainRebuildReport,
} from '../terrain/TerrainChunkManager';
import {
  HeightFieldTerrainSampler,
  ProceduralTerrainSampler,
  type TerrainSampler,
} from '../terrain/TerrainSampler';
import type { GroundTextureSettings, IslandConfig, SeasonId } from '../types/lab';
import type { WorldProject } from '../types/world';
import type { NonDestructiveLayer } from '../terrain/NonDestructiveLayer';
import {
  buildWaterMaskFromExistingHeightField,
  carveWaterFeaturesIntoHeightField,
  type RiverCarveProfile,
  type WaterMaskSampler,
} from '../water/RiverCarver';
import { RiverMeshBuilder } from '../water/RiverMeshBuilder';
import { LakeBuilder } from '../water/LakeBuilder';
import { ExclusionMask } from '../world/ExclusionMask';
import { WORLD_LAYER_IDS, isLayerVisible } from '../world/WorldLayers';
import {
  RoadBarrierAdapter,
  type RoadBarrierSyncReport,
} from './RoadBarrierAdapter';

interface IslandNoiseParams {
  p1: number;
  p2: number;
  p3: number;
  p4: number;
  coveAngle: number;
}

function makeNoiseParams(seed: number): IslandNoiseParams {
  const r = createRng(seed);
  return {
    p1: r() * Math.PI * 2,
    p2: r() * Math.PI * 2,
    p3: r() * Math.PI * 2,
    p4: r() * Math.PI * 2,
    coveAngle: r() * Math.PI * 2,
  };
}

export function sampleIslandHeight(x: number, z: number, config: IslandConfig, np?: IslandNoiseParams): number {
  const p = np || makeNoiseParams(config.seed);
  const R = config.radius;
  const dist = Math.hypot(x, z);
  const ang = Math.atan2(z, x);

  const coastWarp =
    1 +
    0.13 * Math.sin(ang * 2 + p.p1) +
    0.08 * Math.cos(ang * 3 + p.p2) +
    0.05 * Math.sin(ang * 5 + p.p3);

  // Rolling elevation octaves
  const fbm =
    0.58 * Math.sin(x * 0.065 + p.p1) * Math.cos(z * 0.062 + p.p2) +
    0.34 * Math.sin((x + z) * 0.11 + p.p3) +
    0.22 * Math.cos((x - z) * 0.16 + p.p4) +
    0.12 * Math.sin(x * 0.27 + z * 0.23 + p.p2);

  if (config.shape === 'archipelago') {
    const mainX = Math.cos(p.coveAngle) * R * 0.18;
    const mainZ = Math.sin(p.coveAngle) * R * 0.18;
    const dMain = Math.hypot(x - mainX, z - mainZ) / (R * 0.62 * (0.92 + 0.12 * Math.sin(ang * 3 + p.p1)));

    let minEffR = dMain;
    const isletCount = 3;
    for (let i = 0; i < isletCount; i++) {
      const iAng = p.coveAngle + ((i + 1) * Math.PI * 2) / (isletCount + 0.35) + Math.sin(p.p2 + i) * 0.28;
      const distRing = R * (0.64 + 0.18 * ((i % 2 === 0 ? 1 : -1) * Math.cos(p.p3 + i)));
      const ix = Math.cos(iAng) * distRing;
      const iz = Math.sin(iAng) * distRing;
      const ir = R * (0.32 + (i % 2) * 0.06);
      const dIslet = Math.hypot(x - ix, z - iz) / (ir * (0.94 + 0.1 * Math.cos(x * 0.15 + z * 0.15 + p.p4)));
      if (dIslet < minEffR) minEffR = dIslet;
    }

    const islandMask = 1 - smoothstep(0.62, 1.04, minEffR);
    const shelfMask = 1 - smoothstep(0.85, 1.48, minEffR);
    const centralDome = (1 - smoothstep(0.0, 0.8, minEffR)) * 1.95;
    const landHeight = Math.max(0.24, 0.85 + centralDome + fbm * 0.92);
    const seaFloor = -3.4 + shelfMask * 2.55 + fbm * 0.22;
    return THREE.MathUtils.lerp(seaFloor, landHeight, islandMask);
  }

  let effectiveR = dist / Math.max(8, R * coastWarp);

  if (config.shape === 'cove') {
    const coveAngleDiff = Math.atan2(Math.sin(ang - p.coveAngle), Math.cos(ang - p.coveAngle));
    const coveMask = Math.exp(-coveAngleDiff * coveAngleDiff * 2.2);
    const coveIndent = coveMask * smoothstep(0.18, 0.85, effectiveR) * 0.42;
    effectiveR += coveIndent;
  }

  // Smooth island falloff from land (0..1) into surrounding ocean (>1)
  const islandMask = 1 - smoothstep(0.58, 1.06, effectiveR);
  const shelfMask = 1 - smoothstep(0.85, 1.38, effectiveR);

  let landHeight = 0;
  if (config.shape === 'volcanic') {
    const rimDist = Math.abs(effectiveR - 0.24);
    const craterRim = Math.exp(-rimDist * rimDist * 26) * 5.2;
    const craterBowl = (1 - smoothstep(0.0, 0.2, effectiveR)) * 2.45;
    const flankSlope = (1 - smoothstep(0.22, 0.92, effectiveR)) * 2.6;
    const ridgeFluting = Math.sin(ang * 7 + p.p1) * 0.28 * smoothstep(0.18, 0.72, effectiveR);
    landHeight = 0.75 + flankSlope + craterRim - craterBowl + ridgeFluting + fbm * 0.9;
  } else if (config.shape === 'plateau') {
    const flatCore = 1 - smoothstep(0.32, 0.56, effectiveR);
    const terrace = flatCore * 3.1 + (1 - flatCore) * (1.25 + fbm * 1.1);
    landHeight = Math.max(0.2, terrace + fbm * 0.28 * flatCore);
  } else if (config.shape === 'cove') {
    const ridgeDir = Math.cos(ang - p.coveAngle - Math.PI);
    const ridgeBoost = Math.max(0, ridgeDir) * 2.2 * smoothstep(0.15, 0.72, effectiveR);
    landHeight = 1.15 + ridgeBoost + fbm * 1.35;
  } else {
    // Meadow
    const centralRise = (1 - smoothstep(0.0, 0.75, effectiveR)) * 1.85;
    landHeight = 1.0 + centralRise + fbm * 1.15;
  }

  if (config.shape !== 'volcanic') {
    // Keep central clearing relatively gentle for easy building
    const centerFlatten = 1 - smoothstep(0, 8, dist);
    landHeight = THREE.MathUtils.lerp(landHeight, 1.45, centerFlatten * 0.35);
  }

  const seaFloor = -3.8 + shelfMask * 2.45 + fbm * 0.25;
  const h = THREE.MathUtils.lerp(seaFloor, Math.max(0.25, landHeight), islandMask);
  return h;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

const SEASON_BIOME_COLORS: Record<
  SeasonId,
  { seabed: string; wetSand: string; sand: string; grassLow: string; grassHigh: string; rock: string; water: string }
> = {
  summer: {
    seabed: '#2b595e',
    wetSand: '#a38d62',
    sand: '#dbca9a',
    grassLow: '#6f9456',
    grassHigh: '#547840',
    rock: '#78756c',
    water: '#2a7f8e',
  },
  spring: {
    seabed: '#2d6266',
    wetSand: '#a9956b',
    sand: '#e2d4a7',
    grassLow: '#83ad5b',
    grassHigh: '#659049',
    rock: '#7e7d75',
    water: '#338d98',
  },
  autumn: {
    seabed: '#31545c',
    wetSand: '#98815b',
    sand: '#cfba8b',
    grassLow: '#93844b',
    grassHigh: '#7a6239',
    rock: '#726b63',
    water: '#2b6b7a',
  },
  winter: {
    seabed: '#314c5a',
    wetSand: '#898882',
    sand: '#b9bab4',
    grassLow: '#c9d4d6',
    grassHigh: '#eef3f7',
    rock: '#6f7780',
    water: '#336278',
  },
  undead: {
    seabed: '#1d272c',
    wetSand: '#474642',
    sand: '#5e5b54',
    grassLow: '#444b3e',
    grassHigh: '#2f342d',
    rock: '#4d4a50',
    water: '#263e42',
  },
};

export class IslandEnvironment {
  public readonly group = new THREE.Group();
  public readonly terrainMesh: THREE.Mesh;
  public readonly waterMesh: THREE.Mesh;
  public readonly waterGridHelper: THREE.GridHelper;

  private config: IslandConfig;
  private noiseParams: IslandNoiseParams;
  private terrainSpan = 120;
  private groundTextures: GroundMaterialTextures;
  private terrainUsesCustomSurface = false;
  private maxAnisotropy: number;

  private activeMode: 'v7' | 'v8' = 'v7';
  private v7Sampler: ProceduralTerrainSampler;
  private windUniforms: WindUniforms;
  private worldHeightField: HeightField | null = null;
  private worldTerrainManager: TerrainChunkManager | null = null;
  private worldSampler: HeightFieldTerrainSampler | null = null;
  private riverBuilder: RiverMeshBuilder | null = null;
  private lakeBuilder: LakeBuilder | null = null;
  private worldWaterMask: WaterMaskSampler | null = null;
  private worldInfraAdapter: RoadBarrierAdapter | null = null;
  private worldExclusionMask = new ExclusionMask();
  private lastWorldProject: WorldProject | null = null;
  private worldBridgeOverWater = true;
  private lastWorldRiverProfiles: RiverCarveProfile[] = [];
  private worldTerrainGridSignature = '';
  private worldGroundSignature = '';
  private worldWaterSignature = '';
  private worldBiomeSignature = '';
  private worldBiomesVisible = true;
  private worldSeason: SeasonId = 'summer';
  private viewportWaterVisible = true;
  private worldWaterLayerVisible = true;

  constructor(initialConfig: IslandConfig, windUniforms: WindUniforms, maxAnisotropy = 8) {
    this.config = { ...initialConfig, ground: initialConfig.ground || { ...DEFAULT_GROUND_TEXTURE_SETTINGS } };
    this.windUniforms = windUniforms;
    this.noiseParams = makeNoiseParams(initialConfig.seed);
    this.maxAnisotropy = maxAnisotropy;
    this.groundTextures = new GroundMaterialTextures(maxAnisotropy);
    this.v7Sampler = new ProceduralTerrainSampler(
      (x, z) => sampleIslandHeight(x, z, this.config, this.noiseParams),
      0,
      0.65,
    );
    this.group.name = 'IslandEnvironment';
    this.group.visible = false;

    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.0,
    });
    this.terrainMesh = new THREE.Mesh(new THREE.BufferGeometry(), terrainMat);
    this.terrainMesh.receiveShadow = true;
    this.terrainMesh.castShadow = false;
    this.terrainMesh.name = 'IslandTerrain';
    this.group.add(this.terrainMesh);

    const waterGeo = new THREE.CircleGeometry(210, 72);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshStandardMaterial({
      color: SEASON_BIOME_COLORS[initialConfig.season].water,
      roughness: 0.16,
      metalness: 0.08,
      transparent: true,
      opacity: 0.86,
    });
    waterMat.customProgramCacheKey = () => 'island-water-v1';
    waterMat.onBeforeCompile = (shader) => {
      shader.uniforms.uT = windUniforms.t;
      shader.uniforms.uOn = windUniforms.on;
      shader.vertexShader =
        'uniform float uT;\nuniform float uOn;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
{
  float wAmp = mix(0.02, 0.06, uOn);
  transformed.y += sin(transformed.x * 0.22 + uT * 1.15) * wAmp
                 + cos(transformed.z * 0.19 + uT * 0.92) * wAmp;
}`,
        );
    };

    this.waterMesh = new THREE.Mesh(waterGeo, waterMat);
    this.waterMesh.position.y = 0;
    this.waterMesh.receiveShadow = true;
    this.waterMesh.name = 'IslandOcean';
    this.group.add(this.waterMesh);

    this.waterGridHelper = new THREE.GridHelper(110, 44, '#7fb0a2', '#5b8278');
    this.waterGridHelper.position.y = 0.04;
    const gridMat = this.waterGridHelper.material as THREE.Material;
    gridMat.transparent = true;
    gridMat.opacity = 0.22;
    this.group.add(this.waterGridHelper);

    this.rebuildTerrain(this.config);
  }

  getMode(): 'v7' | 'v8' {
    return this.activeMode;
  }

  getConfig(): IslandConfig {
    return { ...this.config };
  }

  getSampler(): TerrainSampler {
    if (this.activeMode === 'v8' && this.worldSampler) {
      return this.worldSampler;
    }
    return this.v7Sampler;
  }

  getHeightField(): HeightField | null {
    return this.worldHeightField;
  }

  getTerrainChunkManager(): TerrainChunkManager | null {
    return this.worldTerrainManager;
  }

  getWorldRiverProfiles(): RiverCarveProfile[] {
    return this.lastWorldRiverProfiles;
  }

  getWorldWaterMask(): WaterMaskSampler | null {
    return this.worldWaterMask;
  }

  getRiverMeshBuilder(): RiverMeshBuilder | null {
    return this.riverBuilder;
  }

  getLakeBuilder(): LakeBuilder | null {
    return this.lakeBuilder;
  }

  getRoadBarrierAdapter(): RoadBarrierAdapter | null {
    return this.worldInfraAdapter;
  }

  getWorldExclusionMask(): ExclusionMask {
    return this.worldExclusionMask;
  }

  getWorldBridgeOverWater(): boolean {
    return this.worldBridgeOverWater;
  }

  setWorldBridgeOverWater(enabled: boolean): RoadBarrierSyncReport | null {
    this.worldBridgeOverWater = enabled;
    if (this.activeMode === 'v8' && this.lastWorldProject) {
      return this.syncWorldInfrastructure(this.lastWorldProject, { forceRebuildAll: true });
    }
    return null;
  }

  private ensureWorldInfraAdapter(): RoadBarrierAdapter {
    if (!this.worldInfraAdapter) {
      this.worldInfraAdapter = new RoadBarrierAdapter();
      this.group.add(this.worldInfraAdapter.group);
    }
    return this.worldInfraAdapter;
  }

  private ensureWorldWaterBuilders(season: SeasonId): void {
    if (!this.riverBuilder) {
      this.riverBuilder = new RiverMeshBuilder(season, this.windUniforms);
      this.group.add(this.riverBuilder.group);
    } else {
      this.riverBuilder.setSeason(season);
    }
    if (!this.lakeBuilder) {
      this.lakeBuilder = new LakeBuilder(season, this.windUniforms);
      this.group.add(this.lakeBuilder.group);
    } else {
      this.lakeBuilder.setSeason(season);
    }
  }

  getRaycastTargets(): THREE.Object3D[] {
    if (this.activeMode === 'v8' && this.worldTerrainManager) {
      return this.worldTerrainManager.getChunkMeshes();
    }
    return [this.terrainMesh];
  }

  getHeightAt(x: number, z: number): number {
    return this.getSampler().getHeightAt(x, z);
  }

  getSlopeAt(x: number, z: number): number {
    return this.getSampler().getSlopeAt(x, z);
  }

  isBuildableAt(x: number, z: number): boolean {
    return this.getSampler().isBuildableAt(x, z);
  }

  private paintTerrainVertexColors(geo: THREE.BufferGeometry, customSurfaceMode: boolean): void {
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const norm = geo.attributes.normal as THREE.BufferAttribute;
    const palette = SEASON_BIOME_COLORS[this.config.season];
    const cSeabed = new THREE.Color(palette.seabed);
    const cWetSand = new THREE.Color(palette.wetSand);
    const cSand = new THREE.Color(palette.sand);
    const cGrassLow = new THREE.Color(palette.grassLow);
    const cGrassHigh = new THREE.Color(palette.grassHigh);
    const cRock = new THREE.Color(palette.rock);
    const cNeutralLand = new THREE.Color('#f4f4f0');
    const cNeutralShore = new THREE.Color('#c8c5b8');
    const cTmp = new THREE.Color();

    let colorAttr = geo.attributes.color as THREE.BufferAttribute | undefined;
    if (!colorAttr || colorAttr.count !== pos.count) {
      colorAttr = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
      geo.setAttribute('color', colorAttr);
    }
    const colors = colorAttr.array as Float32Array;

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const ny = norm.getY(i);
      const detailNoise = 0.03 * Math.sin(x * 0.35 + z * 0.29);

      if (customSurfaceMode) {
        if (y < -0.35) {
          const t = smoothstep(-3.2, -0.35, y);
          cTmp.copy(cSeabed).lerp(cNeutralShore, t);
        } else if (y < 0.45) {
          const t = smoothstep(-0.35, 0.45, y);
          cTmp.copy(cNeutralShore).lerp(cNeutralLand, t);
        } else {
          const slopeShade = smoothstep(0.84, 0.52, ny);
          cTmp.copy(cNeutralLand).multiplyScalar(1 - slopeShade * 0.16);
        }
      } else {
        if (y < -0.35) {
          const t = smoothstep(-3.2, -0.35, y);
          cTmp.copy(cSeabed).lerp(cWetSand, t);
        } else if (y < 0.35) {
          const t = smoothstep(-0.35, 0.35, y);
          cTmp.copy(cWetSand).lerp(cSand, t);
        } else if (y < 1.05) {
          const t = smoothstep(0.35, 1.05, y);
          cTmp.copy(cSand).lerp(cGrassLow, t);
        } else {
          const t = smoothstep(1.05, 4.2, y);
          cTmp.copy(cGrassLow).lerp(cGrassHigh, t);
        }

        const slopeRock = smoothstep(0.86, 0.62, ny);
        if (slopeRock > 0 && y > 0.2) {
          cTmp.lerp(cRock, slopeRock * 0.85);
        }
      }

      colors[i * 3] = THREE.MathUtils.clamp(cTmp.r + detailNoise, 0, 1);
      colors[i * 3 + 1] = THREE.MathUtils.clamp(cTmp.g + detailNoise, 0, 1);
      colors[i * 3 + 2] = THREE.MathUtils.clamp(cTmp.b + detailNoise * 0.8, 0, 1);
    }

    colorAttr.needsUpdate = true;
    this.terrainUsesCustomSurface = customSurfaceMode;
  }

  applyGroundSettings(ground?: GroundTextureSettings): void {
    const cfg = ground || this.config.ground || DEFAULT_GROUND_TEXTURE_SETTINGS;
    if (this.activeMode === 'v8' && this.worldTerrainManager) {
      this.worldTerrainManager.applyGroundSettings(cfg);
      return;
    }
    this.config.ground = { ...cfg };
    const customSurfaceMode = cfg.surface !== 'auto';
    if (this.terrainMesh.geometry.attributes.position && customSurfaceMode !== this.terrainUsesCustomSurface) {
      this.paintTerrainVertexColors(this.terrainMesh.geometry, customSurfaceMode);
    }
    const resolved = resolveGroundSurface(cfg.surface, this.config.season);
    const repeatCount = Math.max(4, this.terrainSpan / Math.max(2, cfg.tileSize));
    this.groundTextures.applyToMaterial(this.terrainMesh.material as THREE.MeshStandardMaterial, {
      surface: resolved,
      useDetailMap: !customSurfaceMode,
      repeatCount,
      settings: cfg,
    });
  }

  setV7ModeVisible(): void {
    this.activeMode = 'v7';
    this.terrainMesh.visible = true;
    this.waterMesh.visible = true;
    this.waterGridHelper.scale.set(1, 1, 1);
    this.waterGridHelper.position.y = 0.04;
    if (this.worldTerrainManager) {
      this.worldTerrainManager.group.visible = false;
    }
    if (this.riverBuilder) {
      this.riverBuilder.group.visible = false;
    }
    if (this.lakeBuilder) {
      this.lakeBuilder.group.visible = false;
    }
    if (this.worldInfraAdapter) {
      this.worldInfraAdapter.group.visible = false;
    }
  }

  rebuildTerrain(nextConfig: IslandConfig): void {
    this.setV7ModeVisible();
    const ground = nextConfig.ground || this.config.ground || { ...DEFAULT_GROUND_TEXTURE_SETTINGS };
    this.config = { ...nextConfig, ground: { ...ground } };
    this.noiseParams = makeNoiseParams(nextConfig.seed);

    const span = Math.max(120, Math.round(nextConfig.radius * 3.0));
    this.terrainSpan = span;
    const segs = 104;
    const geo = new THREE.PlaneGeometry(span, span, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, sampleIslandHeight(x, z, this.config, this.noiseParams));
    }

    geo.computeVertexNormals();
    const customSurfaceMode = ground.surface !== 'auto';
    this.paintTerrainVertexColors(geo, customSurfaceMode);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();

    this.terrainMesh.geometry.dispose();
    this.terrainMesh.geometry = geo;
    const palette = SEASON_BIOME_COLORS[this.config.season];
    (this.waterMesh.material as THREE.MeshStandardMaterial).color.set(palette.water);
    this.applyGroundSettings(ground);
  }

  syncWorldTerrain(
    project: WorldProject,
    chunkBuffers: Readonly<Record<string, ArrayBuffer>>,
    options?: { forceRepopulate?: boolean; nonDestructiveLayer?: NonDestructiveLayer },
  ): TerrainRebuildReport | null {
    this.activeMode = 'v8';
    this.terrainMesh.visible = false;
    this.waterMesh.visible = false;

    const s = project.settings;
    const gridSig = `${project.metadata.id}:${s.width}:${s.length}:${s.cellSize}:${s.chunkSize}:${s.seaLevel}:${s.seed}`;
    const groundSig = JSON.stringify(s.ground);
    const waterSig = JSON.stringify({
      rivers: project.water.rivers,
      lakes: project.water.lakes,
      seaLevel: s.seaLevel,
    });
    const biomeSig = JSON.stringify(project.biomes);
    const gridChanged = gridSig !== this.worldTerrainGridSignature || !this.worldHeightField;
    const waterChanged = waterSig !== this.worldWaterSignature;
    const terrainVisible = isLayerVisible(project.layers, WORLD_LAYER_IDS.TERRAIN);
    const biomesVisible = isLayerVisible(project.layers, WORLD_LAYER_IDS.BIOMES);
    this.worldWaterLayerVisible = isLayerVisible(project.layers, WORLD_LAYER_IDS.WATER);

    this.ensureWorldWaterBuilders(s.season);

    if (gridChanged) {
      const prevHeightField = this.worldHeightField;
      const sameWorldIdentity =
        prevHeightField &&
        this.worldTerrainGridSignature.startsWith(`${project.metadata.id}:`) &&
        prevHeightField.width === s.width &&
        prevHeightField.length === s.length;

      const hf = new HeightField(s);
      const loaded = !options?.forceRepopulate
        ? hf.loadFromChunkBuffers(chunkBuffers, project.terrain.chunks)
        : false;

      if (!loaded) {
        if (sameWorldIdentity && !options?.forceRepopulate && project.terrain.sculptOperations.length > 0) {
          for (const chunk of hf.getAllChunks()) {
            for (let r = 0; r < chunk.rows; r++) {
              const wz = chunk.originZ + r * chunk.stepZ;
              for (let c = 0; c < chunk.cols; c++) {
                const wx = chunk.originX + c * chunk.stepX;
                chunk.heights[r * chunk.cols + c] = prevHeightField.getHeightAt(wx, wz);
              }
            }
            chunk.revision += 1;
            hf.markChunkDirty(chunk.key);
          }
          const carved = carveWaterFeaturesIntoHeightField(hf, project.water.rivers, project.water.lakes);
          this.worldWaterMask = carved.waterMask;
          this.lastWorldRiverProfiles = carved.riverProfiles;
        } else {
          if (options?.nonDestructiveLayer) {
            options.nonDestructiveLayer.repopulateBasePreservingManualEdits(hf, project.islands, true);
          } else {
            hf.populateFromIslands(project.islands);
          }
          const carved = carveWaterFeaturesIntoHeightField(hf, project.water.rivers, project.water.lakes);
          this.worldWaterMask = carved.waterMask;
          this.lastWorldRiverProfiles = carved.riverProfiles;
        }
      } else {
        const built = buildWaterMaskFromExistingHeightField(hf, project.water.rivers, project.water.lakes);
        this.worldWaterMask = built.waterMask;
        this.lastWorldRiverProfiles = built.riverProfiles;
      }

      this.worldHeightField = hf;
      this.worldSampler = new HeightFieldTerrainSampler(hf);
      this.worldTerrainGridSignature = gridSig;
      this.worldSeason = s.season;
      this.worldGroundSignature = groundSig;
      this.worldWaterSignature = waterSig;
      this.worldBiomeSignature = biomeSig;
      this.worldBiomesVisible = biomesVisible;

      if (!this.worldTerrainManager) {
        this.worldTerrainManager = new TerrainChunkManager({
          heightField: hf,
          season: s.season,
          groundSettings: s.ground,
          waterMask: this.worldWaterMask,
          biomes: project.biomes,
          biomesVisible,
          maxAnisotropy: this.maxAnisotropy,
        });
        this.group.add(this.worldTerrainManager.group);
      } else {
        this.worldTerrainManager.setBiomes(project.biomes, biomesVisible, { skipRebuild: true });
        this.worldTerrainManager.setWaterMask(this.worldWaterMask);
        this.worldTerrainManager.setHeightField(hf, s.season, s.ground);
      }
      this.worldTerrainManager.group.visible = true;
      this.worldTerrainManager.chunksGroup.visible = terrainVisible;
      this.riverBuilder?.sync(this.lastWorldRiverProfiles);
      this.lakeBuilder?.sync(project.water.lakes);
      this.applyWorldWaterVisibility();
      this.syncWorldInfrastructure(project);
      this.configureWorldGridHelper(s.width, s.length, s.seaLevel);
      return {
        rebuiltKeys: hf.getChunkKeys(),
        totalChunks: this.worldTerrainManager.getChunkCount(),
        buildMs: this.worldTerrainManager.getLastBuildMs(),
      };
    }

    if (this.worldHeightField && this.worldTerrainManager) {
      this.worldTerrainManager.group.visible = true;
      this.worldTerrainManager.chunksGroup.visible = terrainVisible;
      let report: TerrainRebuildReport | null = null;
      const mustRepopulate = Boolean(options?.forceRepopulate) || waterChanged;
      const biomesChanged = biomeSig !== this.worldBiomeSignature || biomesVisible !== this.worldBiomesVisible;
      if (mustRepopulate) {
        if (options?.nonDestructiveLayer) {
          options.nonDestructiveLayer.repopulateBasePreservingManualEdits(
            this.worldHeightField,
            project.islands,
            true,
          );
        } else {
          this.worldHeightField.populateFromIslands(project.islands);
        }
        const carved = carveWaterFeaturesIntoHeightField(
          this.worldHeightField,
          project.water.rivers,
          project.water.lakes,
        );
        this.worldWaterMask = carved.waterMask;
        this.lastWorldRiverProfiles = carved.riverProfiles;
        this.worldWaterSignature = waterSig;
        this.worldTerrainManager.setBiomes(project.biomes, biomesVisible, { skipRebuild: true });
        this.worldBiomeSignature = biomeSig;
        this.worldBiomesVisible = biomesVisible;
        this.worldTerrainManager.setWaterMask(this.worldWaterMask);
        report = this.worldTerrainManager.rebuildDirtyChunks();
      } else if (biomesChanged) {
        this.worldBiomeSignature = biomeSig;
        this.worldBiomesVisible = biomesVisible;
        report = this.worldTerrainManager.setBiomes(project.biomes, biomesVisible);
      }
      if (this.worldSeason !== s.season) {
        this.worldSeason = s.season;
        this.worldTerrainManager.setSeason(s.season);
      }
      if (this.worldGroundSignature !== groundSig) {
        this.worldGroundSignature = groundSig;
        this.worldTerrainManager.applyGroundSettings(s.ground);
      }
      this.riverBuilder?.sync(this.lastWorldRiverProfiles);
      this.lakeBuilder?.sync(project.water.lakes);
      this.applyWorldWaterVisibility();
      this.syncWorldInfrastructure(
        project,
        report?.rebuiltKeys.length ? { dirtyChunkKeys: report.rebuiltKeys } : undefined,
      );
      this.configureWorldGridHelper(s.width, s.length, s.seaLevel);
      return report;
    }
    return null;
  }

  syncWorldBiomes(project: WorldProject): TerrainRebuildReport | null {
    if (this.activeMode !== 'v8' || !this.worldTerrainManager) return null;
    const biomeSig = JSON.stringify(project.biomes);
    const biomesVisible = isLayerVisible(project.layers, WORLD_LAYER_IDS.BIOMES);
    if (biomeSig === this.worldBiomeSignature && biomesVisible === this.worldBiomesVisible) {
      return null;
    }
    this.worldBiomeSignature = biomeSig;
    this.worldBiomesVisible = biomesVisible;
    return this.worldTerrainManager.setBiomes(project.biomes, biomesVisible);
  }

  syncWorldInfrastructure(
    project: WorldProject,
    options?: {
      dirtyChunkKeys?: readonly string[];
      bridgeOverWater?: boolean;
      forceRebuildAll?: boolean;
    },
  ): RoadBarrierSyncReport {
    this.lastWorldProject = project;
    if (typeof options?.bridgeOverWater === 'boolean') {
      this.worldBridgeOverWater = options.bridgeOverWater;
    }
    const adapter = this.ensureWorldInfraAdapter();
    adapter.group.visible = this.activeMode === 'v8';
    const sampler = this.getSampler();
    const report = adapter.syncWorld(project, {
      heightField: this.worldHeightField,
      terrainSampler: sampler,
      waterMask: this.worldWaterMask,
      dirtyChunkKeys: options?.dirtyChunkKeys,
      bridgeOverWater: this.worldBridgeOverWater,
      forceRebuildAll: options?.forceRebuildAll,
    });
    this.worldExclusionMask.syncFromProject(project, {
      waterMask: this.worldWaterMask,
      terrainSampler: sampler,
    });
    return report;
  }

  private applyWorldWaterVisibility(): void {
    const show = this.viewportWaterVisible && this.worldWaterLayerVisible;
    if (this.worldTerrainManager) {
      this.worldTerrainManager.setWaterVisible(show);
    }
    if (this.riverBuilder) {
      this.riverBuilder.group.visible = this.activeMode === 'v8' && show;
    }
    if (this.lakeBuilder) {
      this.lakeBuilder.group.visible = this.activeMode === 'v8' && show;
    }
  }

  private configureWorldGridHelper(width: number, length: number, seaLevel: number): void {
    const extent = Math.max(width, length);
    const scaleFactor = extent / 110;
    this.waterGridHelper.scale.set(scaleFactor, 1, scaleFactor);
    this.waterGridHelper.position.y = seaLevel + 0.04;
  }

  rebuildDirtyWorldTerrain(): TerrainRebuildReport | null {
    if (this.activeMode !== 'v8' || !this.worldTerrainManager) return null;
    const report = this.worldTerrainManager.rebuildDirtyChunks();
    if (report.rebuiltKeys.length > 0 && this.lastWorldProject) {
      this.syncWorldInfrastructure(this.lastWorldProject, { dirtyChunkKeys: report.rebuiltKeys });
    }
    return report;
  }

  rebuildSpecificWorldChunks(keys: readonly string[]): TerrainRebuildReport | null {
    if (this.activeMode !== 'v8' || !this.worldTerrainManager) return null;
    const report = this.worldTerrainManager.rebuildSpecificChunks(keys);
    if (report.rebuiltKeys.length > 0 && this.lastWorldProject) {
      this.syncWorldInfrastructure(this.lastWorldProject, { dirtyChunkKeys: report.rebuiltKeys });
    }
    return report;
  }

  stepWorldLod(cameraPosition: THREE.Vector3): string[] {
    if (this.activeMode !== 'v8' || !this.worldTerrainManager) return [];
    return this.worldTerrainManager.updateLodForCamera(cameraPosition);
  }

  setWaterVisible(visible: boolean): void {
    this.viewportWaterVisible = visible;
    if (this.activeMode === 'v8' && this.worldTerrainManager) {
      this.applyWorldWaterVisibility();
    } else {
      this.waterMesh.visible = visible;
    }
  }

  setGridVisible(visible: boolean): void {
    this.waterGridHelper.visible = visible;
  }

  dispose(): void {
    this.groundTextures.dispose();
    this.terrainMesh.geometry.dispose();
    (this.terrainMesh.material as THREE.Material).dispose();
    this.waterMesh.geometry.dispose();
    (this.waterMesh.material as THREE.Material).dispose();
    this.waterGridHelper.geometry.dispose();
    (this.waterGridHelper.material as THREE.Material).dispose();
    if (this.riverBuilder) {
      this.riverBuilder.dispose();
      this.riverBuilder = null;
    }
    if (this.lakeBuilder) {
      this.lakeBuilder.dispose();
      this.lakeBuilder = null;
    }
    if (this.worldTerrainManager) {
      this.worldTerrainManager.dispose();
      this.worldTerrainManager = null;
    }
    if (this.worldInfraAdapter) {
      this.worldInfraAdapter.dispose();
      this.worldInfraAdapter = null;
    }
    this.lastWorldProject = null;
    this.worldHeightField = null;
    this.worldSampler = null;
    this.worldWaterMask = null;
  }
}
