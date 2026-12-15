import * as THREE from 'three';
import {
  evaluateBiomesAt,
  getBiomeIntersectingChunks,
  getChangedBiomeChunkKeys,
  prepareBiomesForEvaluation,
  type PreparedBiomeEntry,
} from '../biomes/BiomeEngine';
import { GroundMaterialTextures, getWaterBankColors, resolveGroundSurface } from '../core/GroundTextures';
import { DEFAULT_GROUND_TEXTURE_SETTINGS } from '../core/IslandStorage';
import type { GroundTextureSettings, SeasonId } from '../types/lab';
import type { BiomeDefinition } from '../types/world';
import type { WaterMaskSampler } from '../water/RiverCarver';
import type { HeightField, TerrainChunkData } from './HeightField';

interface ChunkRenderEntry {
  key: string;
  mesh: THREE.Mesh;
  lodStride: number;
  revision: number;
  centerX: number;
  centerZ: number;
}

const SEASON_TERRAIN_PALETTES: Record<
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

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function sampleIndicesForLod(count: number, stride: number): number[] {
  if (count <= 2 || stride <= 1) {
    return Array.from({ length: count }, (_, i) => i);
  }
  const indices: number[] = [];
  for (let i = 0; i < count - 1; i += stride) {
    indices.push(i);
  }
  if (indices[indices.length - 1] !== count - 1) {
    indices.push(count - 1);
  }
  return indices;
}

export interface TerrainRebuildReport {
  rebuiltKeys: string[];
  totalChunks: number;
  buildMs: number;
}

export class TerrainChunkManager {
  public readonly group = new THREE.Group();
  public readonly chunksGroup = new THREE.Group();
  public readonly waterMesh: THREE.Mesh;

  private heightField: HeightField;
  private season: SeasonId;
  private groundSettings: GroundTextureSettings;
  private terrainMaterial: THREE.MeshStandardMaterial;
  private groundTextures: GroundMaterialTextures | null;
  private waterMask: WaterMaskSampler | null = null;
  private biomes: BiomeDefinition[] = [];
  private biomesVisible = true;
  private preparedBiomes: PreparedBiomeEntry[] = [];
  private chunkEntries = new Map<string, ChunkRenderEntry>();
  private lastBuildMs = 0;

  constructor(options: {
    heightField: HeightField;
    season?: SeasonId;
    groundSettings?: GroundTextureSettings;
    waterMask?: WaterMaskSampler | null;
    biomes?: readonly BiomeDefinition[];
    biomesVisible?: boolean;
    maxAnisotropy?: number;
    enableTextures?: boolean;
  }) {
    this.heightField = options.heightField;
    this.season = options.season ?? 'summer';
    this.waterMask = options.waterMask ?? null;
    this.biomes = options.biomes ? (JSON.parse(JSON.stringify(options.biomes)) as BiomeDefinition[]) : [];
    this.biomesVisible = options.biomesVisible ?? true;
    this.preparedBiomes = prepareBiomesForEvaluation(this.biomes, this.biomesVisible);
    this.groundSettings = options.groundSettings
      ? { ...options.groundSettings }
      : { ...DEFAULT_GROUND_TEXTURE_SETTINGS };

    this.group.name = 'V8WorldTerrain';
    this.chunksGroup.name = 'TerrainChunks';
    this.group.add(this.chunksGroup);

    const useTextures = options.enableTextures ?? typeof document !== 'undefined';
    this.groundTextures = useTextures ? new GroundMaterialTextures(options.maxAnisotropy ?? 8) : null;
    this.terrainMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: this.groundSettings.roughness,
      metalness: 0.0,
    });

    const oceanExtent = Math.max(260, Math.max(this.heightField.width, this.heightField.length) * 1.45);
    const waterGeo = new THREE.PlaneGeometry(oceanExtent, oceanExtent, 1, 1);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshStandardMaterial({
      color: SEASON_TERRAIN_PALETTES[this.season].water,
      roughness: 0.16,
      metalness: 0.08,
      transparent: true,
      opacity: 0.86,
    });
    this.waterMesh = new THREE.Mesh(waterGeo, waterMat);
    this.waterMesh.name = 'WorldOcean';
    this.waterMesh.position.y = this.heightField.seaLevel;
    this.waterMesh.receiveShadow = true;
    this.group.add(this.waterMesh);

    this.applyGroundSettings(this.groundSettings);
    this.rebuildDirtyChunks();
  }

  getHeightField(): HeightField {
    return this.heightField;
  }

  getChunkCount(): number {
    return this.chunkEntries.size;
  }

  getChunkMesh(key: string): THREE.Mesh | null {
    return this.chunkEntries.get(key)?.mesh ?? null;
  }

  getChunkMeshes(): THREE.Mesh[] {
    return Array.from(this.chunkEntries.values(), (e) => e.mesh);
  }

  getLastBuildMs(): number {
    return this.lastBuildMs;
  }

  setSeason(season: SeasonId): void {
    if (this.season === season) return;
    this.season = season;
    (this.waterMesh.material as THREE.MeshStandardMaterial).color.set(
      SEASON_TERRAIN_PALETTES[this.season].water,
    );
    this.applyGroundSettings(this.groundSettings);
    this.rebuildSpecificChunks(this.heightField.getChunkKeys());
  }

  setWaterVisible(visible: boolean): void {
    this.waterMesh.visible = visible;
  }

  setWaterMask(waterMask: WaterMaskSampler | null): void {
    this.waterMask = waterMask;
  }

  setBiomes(
    nextBiomes: readonly BiomeDefinition[],
    visible = true,
    options?: { skipRebuild?: boolean; forceRebuildAll?: boolean },
  ): TerrainRebuildReport | null {
    const prevBiomes = this.biomes;
    const prevVisible = this.biomesVisible;
    this.biomes = JSON.parse(JSON.stringify(nextBiomes)) as BiomeDefinition[];
    this.biomesVisible = visible;
    this.preparedBiomes = prepareBiomesForEvaluation(this.biomes, this.biomesVisible);

    if (options?.skipRebuild || this.chunkEntries.size === 0) {
      return null;
    }

    if (options?.forceRebuildAll) {
      return this.rebuildSpecificChunks(this.heightField.getChunkKeys());
    }

    const dirtyKeys = new Set<string>(
      getChangedBiomeChunkKeys(prevBiomes, this.biomes, this.heightField),
    );
    if (prevVisible !== this.biomesVisible) {
      for (const k of getBiomeIntersectingChunks([...prevBiomes, ...this.biomes], this.heightField)) {
        dirtyKeys.add(k);
      }
    }
    if (dirtyKeys.size === 0) return null;
    return this.rebuildSpecificChunks(Array.from(dirtyKeys));
  }

  setSeaLevel(seaLevel: number): void {
    this.waterMesh.position.y = seaLevel;
  }

  applyGroundSettings(settings: GroundTextureSettings): void {
    const prevCustom = this.groundSettings.surface !== 'auto';
    const prevSnow = Boolean(this.groundSettings.mountainSnow);
    const prevSnowH = this.groundSettings.mountainSnowHeight ?? 4.2;
    this.groundSettings = { ...settings };
    const nextCustom = this.groundSettings.surface !== 'auto';
    const nextSnow = Boolean(this.groundSettings.mountainSnow);
    const nextSnowH = this.groundSettings.mountainSnowHeight ?? 4.2;
    const resolved = resolveGroundSurface(this.groundSettings.surface, this.season);
    const repeatCount = Math.max(
      1,
      Math.round(this.heightField.chunkSize / Math.max(2, this.groundSettings.tileSize)),
    );

    if (this.groundTextures) {
      this.groundTextures.applyToMaterial(this.terrainMaterial, {
        surface: resolved,
        useDetailMap: !nextCustom,
        repeatCount,
        settings: this.groundSettings,
      });
    } else {
      this.terrainMaterial.roughness = this.groundSettings.roughness;
    }

    if (
      (prevCustom !== nextCustom || prevSnow !== nextSnow || Math.abs(prevSnowH - nextSnowH) > 0.05) &&
      this.chunkEntries.size > 0
    ) {
      this.rebuildSpecificChunks(this.heightField.getChunkKeys());
    }
  }

  setHeightField(nextHeightField: HeightField, season?: SeasonId, groundSettings?: GroundTextureSettings): void {
    this.disposeChunkMeshes();
    this.heightField = nextHeightField;
    if (season) this.season = season;
    if (groundSettings) this.groundSettings = { ...groundSettings };

    const oceanExtent = Math.max(260, Math.max(this.heightField.width, this.heightField.length) * 1.45);
    this.waterMesh.geometry.dispose();
    const waterGeo = new THREE.PlaneGeometry(oceanExtent, oceanExtent, 1, 1);
    waterGeo.rotateX(-Math.PI / 2);
    this.waterMesh.geometry = waterGeo;
    this.waterMesh.position.y = this.heightField.seaLevel;
    (this.waterMesh.material as THREE.MeshStandardMaterial).color.set(
      SEASON_TERRAIN_PALETTES[this.season].water,
    );
    this.applyGroundSettings(this.groundSettings);
    this.rebuildDirtyChunks();
  }

  private buildChunkGeometry(chunk: TerrainChunkData, lodStride: number): THREE.BufferGeometry {
    const colIndices = sampleIndicesForLod(chunk.cols, lodStride);
    const rowIndices = sampleIndicesForLod(chunk.rows, lodStride);
    const gridW = colIndices.length;
    const gridH = rowIndices.length;
    const gridVertCount = gridW * gridH;

    // Border skirts around all 4 edges prevent cracks between adjacent chunks at different LODs
    const perimeterCount = gridW * 2 + gridH * 2;
    const totalVerts = gridVertCount + perimeterCount;

    const positions = new Float32Array(totalVerts * 3);
    const normals = new Float32Array(totalVerts * 3);
    const uvs = new Float32Array(totalVerts * 2);
    const colors = new Float32Array(totalVerts * 3);

    const palette = SEASON_TERRAIN_PALETTES[this.season];
    const cSeabed = new THREE.Color(palette.seabed);
    const cWetSand = new THREE.Color(palette.wetSand);
    const cSand = new THREE.Color(palette.sand);
    const cGrassLow = new THREE.Color(palette.grassLow);
    const cGrassHigh = new THREE.Color(palette.grassHigh);
    const cRock = new THREE.Color(palette.rock);
    const cNeutralLand = new THREE.Color('#f4f4f0');
    const cNeutralShore = new THREE.Color('#c8c5b8');
    const bankPalette = getWaterBankColors(this.season);
    const cWetMud = new THREE.Color(bankPalette.wetMud);
    const cRiverStone = new THREE.Color(bankPalette.riverbedStone);
    const cDampBank = new THREE.Color(bankPalette.dampBank);
    const cTmp = new THREE.Color();
    const cBiomeCol = new THREE.Color();
    const cBiomeShore = new THREE.Color();
    const cBiomeLow = new THREE.Color();
    const cBiomeMid = new THREE.Color();
    const cBiomeHigh = new THREE.Color();
    const cBiomeRock = new THREE.Color();

    const customSurfaceMode = this.groundSettings.surface !== 'auto';
    const hasActiveBiomes = !customSurfaceMode && this.preparedBiomes.length > 0;
    const seaLevel = this.heightField.seaLevel;
    const eps = Math.max(0.25, this.heightField.cellSize);

    for (let gr = 0; gr < gridH; gr++) {
      const r = rowIndices[gr];
      const wz = chunk.originZ + r * chunk.stepZ;
      for (let gc = 0; gc < gridW; gc++) {
        const c = colIndices[gc];
        const wx = chunk.originX + c * chunk.stepX;
        const wy = chunk.heights[r * chunk.cols + c];
        const vIdx = gr * gridW + gc;

        positions[vIdx * 3] = wx;
        positions[vIdx * 3 + 1] = wy;
        positions[vIdx * 3 + 2] = wz;

        // Cross-chunk continuous normal calculation directly from HeightField world samples
        const hL = this.heightField.getHeightAt(wx - eps, wz);
        const hR = this.heightField.getHeightAt(wx + eps, wz);
        const hD = this.heightField.getHeightAt(wx, wz - eps);
        const hU = this.heightField.getHeightAt(wx, wz + eps);
        const nx = hL - hR;
        const ny = 2 * eps;
        const nz = hD - hU;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        const normalY = ny / nLen;

        normals[vIdx * 3] = nx / nLen;
        normals[vIdx * 3 + 1] = normalY;
        normals[vIdx * 3 + 2] = nz / nLen;

        // World-space aligned UVs scaled to chunk size so textures repeat continuously across chunks
        uvs[vIdx * 2] = (wx - chunk.originX) / this.heightField.chunkSize;
        uvs[vIdx * 2 + 1] = (wz - chunk.originZ) / this.heightField.chunkSize;

        const relY = wy - seaLevel;
        const detailNoise = 0.025 * Math.sin(wx * 0.35 + wz * 0.29);
        if (customSurfaceMode) {
          if (relY < -0.35) {
            const t = smoothstep(-3.2, -0.35, relY);
            cTmp.copy(cSeabed).lerp(cNeutralShore, t);
          } else if (relY < 0.45) {
            const t = smoothstep(-0.35, 0.45, relY);
            cTmp.copy(cNeutralShore).lerp(cNeutralLand, t);
          } else {
            const slopeShade = smoothstep(0.84, 0.52, normalY);
            cTmp.copy(cNeutralLand).multiplyScalar(1 - slopeShade * 0.16);
          }
        } else {
          if (relY < -0.35) {
            const t = smoothstep(-3.2, -0.35, relY);
            cTmp.copy(cSeabed).lerp(cWetSand, t);
          } else if (relY < 0.35) {
            const t = smoothstep(-0.35, 0.35, relY);
            cTmp.copy(cWetSand).lerp(cSand, t);
          } else if (relY < 1.15) {
            const t = smoothstep(0.35, 1.15, relY);
            cTmp.copy(cSand).lerp(cGrassLow, t);
          } else {
            const t = smoothstep(1.15, 4.4, relY);
            cTmp.copy(cGrassLow).lerp(cGrassHigh, t);
          }
          const slopeRock = smoothstep(0.86, 0.62, normalY);
          if (slopeRock > 0 && relY > 0.2) {
            cTmp.lerp(cRock, slopeRock * 0.85);
          }

          if (hasActiveBiomes && relY > -0.35) {
            const slope = Math.max(0, 1 - normalY);
            const biomeEval = evaluateBiomesAt(this.preparedBiomes, wx, wz, relY, slope);
            if (biomeEval.totalCoverage > 0.001) {
              cBiomeShore.setRGB(biomeEval.shoreRgb[0], biomeEval.shoreRgb[1], biomeEval.shoreRgb[2]);
              cBiomeLow.setRGB(biomeEval.lowRgb[0], biomeEval.lowRgb[1], biomeEval.lowRgb[2]);
              cBiomeMid.setRGB(biomeEval.midRgb[0], biomeEval.midRgb[1], biomeEval.midRgb[2]);
              cBiomeHigh.setRGB(biomeEval.highRgb[0], biomeEval.highRgb[1], biomeEval.highRgb[2]);
              cBiomeRock.setRGB(biomeEval.rockRgb[0], biomeEval.rockRgb[1], biomeEval.rockRgb[2]);

              if (relY < 0.35) {
                const t = smoothstep(-0.35, 0.35, relY);
                cBiomeCol.copy(cWetSand).lerp(cBiomeShore, t);
              } else if (relY < 1.15) {
                const t = smoothstep(0.35, 1.15, relY);
                cBiomeCol.copy(cBiomeShore).lerp(cBiomeLow, t);
              } else if (relY < 3.0) {
                const t = smoothstep(1.15, 3.0, relY);
                cBiomeCol.copy(cBiomeLow).lerp(cBiomeMid, t);
              } else {
                const t = smoothstep(3.0, 6.2, relY);
                cBiomeCol.copy(cBiomeMid).lerp(cBiomeHigh, t);
              }

              if (slopeRock > 0 && relY > 0.2) {
                cBiomeCol.lerp(cBiomeRock, slopeRock * 0.88);
              }
              cTmp.lerp(cBiomeCol, biomeEval.totalCoverage);
            }
          }
        }

        if (this.groundSettings.mountainSnow) {
          const snowStart = this.groundSettings.mountainSnowHeight ?? 4.2;
          if (relY > snowStart && normalY > 0.58) {
            const snowAmt =
              smoothstep(snowStart, snowStart + 2.4, relY) * smoothstep(0.58, 0.82, normalY);
            cTmp.lerp(new THREE.Color('#eef5fb'), snowAmt * 0.94);
          }
        }

        if (this.waterMask && !this.waterMask.isEmpty()) {
          const wm = this.waterMask.sampleAt(wx, wz);
          if (wm.insideWater) {
            const bedCol = wm.submergedDepth > 0.55 ? cRiverStone : cWetMud;
            cTmp.lerp(bedCol, 0.85);
          } else if (wm.bankWetness > 0.01) {
            const dampTarget = wm.bankWetness > 0.55 ? cWetMud : cDampBank;
            cTmp.lerp(dampTarget, Math.min(0.82, wm.bankWetness * 0.85));
          }
        }

        colors[vIdx * 3] = THREE.MathUtils.clamp(cTmp.r + detailNoise, 0, 1);
        colors[vIdx * 3 + 1] = THREE.MathUtils.clamp(cTmp.g + detailNoise, 0, 1);
        colors[vIdx * 3 + 2] = THREE.MathUtils.clamp(cTmp.b + detailNoise * 0.8, 0, 1);
      }
    }

    const quadCount = (gridW - 1) * (gridH - 1);
    const skirtQuads = (gridW - 1) * 2 + (gridH - 1) * 2;
    const totalIndices = (quadCount + skirtQuads) * 6;
    const IndexArray = totalVerts > 65535 ? Uint32Array : Uint16Array;
    const indices = new IndexArray(totalIndices);

    let ptr = 0;
    for (let gr = 0; gr < gridH - 1; gr++) {
      for (let gc = 0; gc < gridW - 1; gc++) {
        const a = gr * gridW + gc;
        const b = a + 1;
        const c = (gr + 1) * gridW + gc;
        const d = c + 1;
        // Counter-clockwise top-facing triangles (+Y normal)
        indices[ptr++] = a;
        indices[ptr++] = c;
        indices[ptr++] = b;

        indices[ptr++] = b;
        indices[ptr++] = c;
        indices[ptr++] = d;
      }
    }

    // Build border skirt vertices and quads (drop edges -1.4m to hide LOD seam gaps)
    const skirtDrop = 1.4;
    let skirtPtr = gridVertCount;
    const copySkirtVert = (srcIdx: number): number => {
      const dst = skirtPtr++;
      positions[dst * 3] = positions[srcIdx * 3];
      positions[dst * 3 + 1] = positions[srcIdx * 3 + 1] - skirtDrop;
      positions[dst * 3 + 2] = positions[srcIdx * 3 + 2];
      normals[dst * 3] = normals[srcIdx * 3];
      normals[dst * 3 + 1] = normals[srcIdx * 3 + 1];
      normals[dst * 3 + 2] = normals[srcIdx * 3 + 2];
      uvs[dst * 2] = uvs[srcIdx * 2];
      uvs[dst * 2 + 1] = uvs[srcIdx * 2 + 1];
      colors[dst * 3] = colors[srcIdx * 3];
      colors[dst * 3 + 1] = colors[srcIdx * 3 + 1];
      colors[dst * 3 + 2] = colors[srcIdx * 3 + 2];
      return dst;
    };

    const addSkirtStrip = (edgeIndices: number[], reverseWinding: boolean) => {
      const bottomVerts = edgeIndices.map(copySkirtVert);
      for (let i = 0; i < edgeIndices.length - 1; i++) {
        const t0 = edgeIndices[i];
        const t1 = edgeIndices[i + 1];
        const b0 = bottomVerts[i];
        const b1 = bottomVerts[i + 1];
        if (reverseWinding) {
          indices[ptr++] = t0;
          indices[ptr++] = t1;
          indices[ptr++] = b0;
          indices[ptr++] = t1;
          indices[ptr++] = b1;
          indices[ptr++] = b0;
        } else {
          indices[ptr++] = t0;
          indices[ptr++] = b0;
          indices[ptr++] = t1;
          indices[ptr++] = t1;
          indices[ptr++] = b0;
          indices[ptr++] = b1;
        }
      }
    };

    // North edge (r = 0)
    addSkirtStrip(Array.from({ length: gridW }, (_, c) => c), false);
    // South edge (r = gridH - 1)
    addSkirtStrip(Array.from({ length: gridW }, (_, c) => (gridH - 1) * gridW + c), true);
    // West edge (c = 0)
    addSkirtStrip(Array.from({ length: gridH }, (_, r) => r * gridW), true);
    // East edge (c = gridW - 1)
    addSkirtStrip(Array.from({ length: gridH }, (_, r) => r * gridW + (gridW - 1)), false);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
  }

  private buildOrUpdateChunk(chunk: TerrainChunkData, lodStride: number): void {
    const geo = this.buildChunkGeometry(chunk, lodStride);
    const existing = this.chunkEntries.get(chunk.key);
    if (existing) {
      existing.mesh.geometry.dispose();
      existing.mesh.geometry = geo;
      existing.lodStride = lodStride;
      existing.revision = chunk.revision;
      return;
    }

    const mesh = new THREE.Mesh(geo, this.terrainMaterial);
    mesh.name = `TerrainChunk_${chunk.key}`;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    this.chunksGroup.add(mesh);

    this.chunkEntries.set(chunk.key, {
      key: chunk.key,
      mesh,
      lodStride,
      revision: chunk.revision,
      centerX: chunk.originX + chunk.spanX * 0.5,
      centerZ: chunk.originZ + chunk.spanZ * 0.5,
    });
  }

  rebuildSpecificChunks(keys: readonly string[], lodStrideOverride?: number): TerrainRebuildReport {
    const t0 = performance.now();
    const rebuilt: string[] = [];

    for (const key of keys) {
      const chunk = this.heightField.getChunk(key);
      if (!chunk) continue;
      const existing = this.chunkEntries.get(key);
      const stride = lodStrideOverride ?? existing?.lodStride ?? 1;
      this.buildOrUpdateChunk(chunk, stride);
      rebuilt.push(key);
    }

    this.heightField.clearDirtyChunks(rebuilt);
    const buildMs = Number((performance.now() - t0).toFixed(2));
    this.lastBuildMs = buildMs;
    return {
      rebuiltKeys: rebuilt,
      totalChunks: this.chunkEntries.size,
      buildMs,
    };
  }

  rebuildDirtyChunks(): TerrainRebuildReport {
    const dirty = this.heightField.getDirtyChunkKeys();
    return this.rebuildSpecificChunks(dirty);
  }

  updateLodForCamera(cameraPosition: THREE.Vector3): string[] {
    const changed: string[] = [];
    for (const [key, entry] of this.chunkEntries) {
      const dist = Math.hypot(cameraPosition.x - entry.centerX, cameraPosition.z - entry.centerZ);
      const targetStride = dist > 260 ? 4 : dist > 130 ? 2 : 1;
      if (targetStride !== entry.lodStride) {
        const chunk = this.heightField.getChunk(key);
        if (chunk) {
          this.buildOrUpdateChunk(chunk, targetStride);
          changed.push(key);
        }
      }
    }
    return changed;
  }

  private disposeChunkMeshes(): void {
    for (const entry of this.chunkEntries.values()) {
      this.chunksGroup.remove(entry.mesh);
      entry.mesh.geometry.dispose();
    }
    this.chunkEntries.clear();
  }

  dispose(): void {
    this.disposeChunkMeshes();
    this.terrainMaterial.dispose();
    this.groundTextures?.dispose();
    this.waterMesh.geometry.dispose();
    (this.waterMesh.material as THREE.Material).dispose();
  }
}
