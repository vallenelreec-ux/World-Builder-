import { buildZipBytes, crc32Bytes, readZipEntries, type ZipInputFile } from '../core/ZipArchive';
import { HeightField } from '../terrain/HeightField';
import { carveWaterFeaturesIntoHeightField } from '../water/RiverCarver';
import type {
  CharacterClipRole,
  CharacterRole,
} from '../characters/characterProfiles';
import {
  getCharacterProfile,
  sanitizeProfileForRig,
  type CharacterProfile,
} from '../characters/characterProfiles';
import { getCachedCustomGlb, listCachedCustomGlbs } from '../core/CustomGlbStorage';
import { getAllStockAnimationClips } from '../characters/animationStockStorage';
import { classifyRig, type CharacterRigKind } from '../characters/rigClassification';
import {
  classifyClipSkeleton,
  collectSkeletonNodeNames,
  isClipCompatibleWithSkeleton,
  type ClipTrackSource,
} from '../characters/sharedAnimations';
import type { AssetPreset, GroundTextureSettings, IslandBarrier, IslandRoad, SeasonId } from '../types/lab';
import type {
  BiomeDefinition,
  IslandDefinition,
  LakeDefinition,
  RiverDefinition,
  TerrainResolution,
  WorldLayer,
  WorldMarker,
  WorldPlacement,
  WorldProject,
} from '../types/world';
import { WORLD_LAYER_IDS, ensureWorldLayers } from '../world/WorldLayers';
import { sanitizeExportSlug } from './NativeProjectExporter';

export const RUNTIME_PACKAGE_FORMAT = 'island-world-runtime-v1' as const;
export const RUNTIME_PACKAGE_VERSION = 1 as const;
export const RUNTIME_COORDINATE_SYSTEM = 'right-handed-y-up' as const;

export interface RuntimeChunkManifestEntry {
  key: string;
  file: string;
  cx: number;
  cz: number;
  originX: number;
  originZ: number;
  spanX: number;
  spanZ: number;
  gridCols: number;
  gridRows: number;
  stepX: number;
  stepZ: number;
  byteLength: number;
  minHeight: number;
  maxHeight: number;
  revision: number;
  crc32: number;
}

export type RuntimeAssetSourceKind = 'procedural-preset' | 'builtin-template' | 'custom-glb';

export interface RuntimeAssetReference {
  assetKey: string;
  assetId: string;
  presetId: string;
  name: string;
  kind: WorldPlacement['kind'];
  source: RuntimeAssetSourceKind;
  assetType: AssetPreset['type'] | 'glb';
  usageCount: number;
  customGlbId?: string;
  glbFile?: string;
  glbByteLength?: number;
  glbCrc32?: number;
  preset?: AssetPreset;
  characterProfile?: {
    role: CharacterRole;
    colliderRadius: number;
    colliderHeight: number;
    defaultClipName?: string;
    clipMap: Partial<Record<CharacterClipRole, string>>;
  };
}

export interface RuntimePackageManifest {
  format: typeof RUNTIME_PACKAGE_FORMAT;
  formatVersion: typeof RUNTIME_PACKAGE_VERSION;
  coordinateSystem: typeof RUNTIME_COORDINATE_SYSTEM;
  unitScale: number;
  projectId: string;
  projectName: string;
  editorVersion: string;
  generatorVersion: string;
  exportedAt: string;
  seed: number;
  season: SeasonId;
  dimensions: {
    width: number;
    length: number;
  };
  bounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  };
  seaLevel: number;
  chunkLayout: {
    chunkSize: number;
    cellSize: number;
    terrainResolution: TerrainResolution;
    chunksX: number;
    chunksZ: number;
    chunkOrder: 'row-major';
    heightFormat: 'float32-le';
    chunks: RuntimeChunkManifestEntry[];
  };
  layers: WorldLayer[];
  files: {
    metadata: string;
    islands: string;
    water: string;
    biomes: string;
    roads: string;
    barriers: string;
    placements: string;
    markers: string;
    assetManifest: string;
  };
  assetReferences: RuntimeAssetReference[];
  stats: {
    islandCount: number;
    chunkCount: number;
    riverCount: number;
    lakeCount: number;
    biomeCount: number;
    roadCount: number;
    barrierCount: number;
    placementCount: number;
    markerCount: number;
    assetReferenceCount: number;
    embeddedGlbCount: number;
    totalChunkBytes: number;
  };
}

export interface RuntimeMetadataDocument {
  format: typeof RUNTIME_PACKAGE_FORMAT;
  formatVersion: typeof RUNTIME_PACKAGE_VERSION;
  projectId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  exportedAt: string;
  seed: number;
  season: SeasonId;
  seaLevel: number;
  dimensions: { width: number; length: number };
  ground: GroundTextureSettings;
  layers: WorldLayer[];
}

export interface RuntimePlacementRecord extends WorldPlacement {
  assetKey: string;
}

export interface RuntimePackageExportOptions {
  exportedAt?: string;
  respectLayerExportFlags?: boolean;
  includeEmbeddedGlbs?: boolean;
  resolveCustomGlbBytes?: (customGlbId: string) => Promise<Uint8Array | ArrayBuffer | null> | Uint8Array | ArrayBuffer | null;
}

export interface RuntimePackageExportResult {
  filename: string;
  manifest: RuntimePackageManifest;
  files: ZipInputFile[];
  zipBytes: Uint8Array;
}

export interface ParsedRuntimeChunk {
  meta: RuntimeChunkManifestEntry;
  heights: Float32Array;
}

export interface ParsedRuntimeWorld {
  manifest: RuntimePackageManifest;
  metadata: RuntimeMetadataDocument;
  islands: IslandDefinition[];
  water: {
    seaLevel: number;
    rivers: RiverDefinition[];
    lakes: LakeDefinition[];
  };
  biomes: BiomeDefinition[];
  roads: IslandRoad[];
  barriers: IslandBarrier[];
  placements: RuntimePlacementRecord[];
  markers: WorldMarker[];
  assetManifest: RuntimeAssetReference[];
  chunks: Map<string, ParsedRuntimeChunk>;
  embeddedGlbs: Map<string, Uint8Array>;
  validation: {
    passed: boolean;
    errors: string[];
    warnings: string[];
    resolvedPlacements: number;
    totalPlacements: number;
    verifiedChunkCount: number;
  };
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function computeAssetKey(p: WorldPlacement): string {
  if (p.preset?.type === 'glb' || p.preset?.customGlbId || p.assetId.startsWith('builtin-')) {
    const glbId = p.preset?.customGlbId || p.presetId || p.assetId;
    return `glb:${glbId}`;
  }
  if (p.preset) {
    const pr = p.preset;
    return [
      'proc',
      pr.type,
      pr.species,
      pr.bushSpecies || '',
      pr.flowerSpecies || '',
      pr.grassSpecies || '',
      pr.rockSpecies || '',
      pr.seed,
      pr.size.toFixed(2),
      pr.density,
      pr.detail,
      pr.palette,
      pr.season,
      pr.hueJitter.toFixed(2),
    ].join(':');
  }
  return `preset:${p.assetId}:${p.presetId}`;
}

function classifyAssetSource(p: WorldPlacement): RuntimeAssetSourceKind {
  const customId = p.preset?.customGlbId || p.presetId || p.assetId;
  if (customId.startsWith('builtin-') || p.assetId.startsWith('builtin-')) {
    return 'builtin-template';
  }
  if (p.preset?.type === 'glb' || p.preset?.customGlbId) {
    return 'custom-glb';
  }
  return 'procedural-preset';
}

function encodeFloat32LittleEndian(values: Float32Array): Uint8Array {
  const out = new Uint8Array(values.length * 4);
  const dv = new DataView(out.buffer);
  for (let i = 0; i < values.length; i++) {
    dv.setFloat32(i * 4, values[i], true);
  }
  return out;
}

function decodeFloat32LittleEndian(bytes: Uint8Array): Float32Array {
  const count = Math.floor(bytes.byteLength / 4);
  const out = new Float32Array(count);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < count; i++) {
    out[i] = dv.getFloat32(i * 4, true);
  }
  return out;
}

function buildResolvedHeightField(
  project: WorldProject,
  chunkBuffers: Readonly<Record<string, ArrayBuffer>>,
): HeightField {
  const hf = new HeightField(project.settings);
  const hasStored = Object.keys(chunkBuffers).length > 0 && project.terrain.chunks.length > 0;
  const loaded = hasStored ? hf.loadFromChunkBuffers(chunkBuffers, project.terrain.chunks) : false;
  if (!loaded) {
    hf.populateFromIslands(project.islands);
    carveWaterFeaturesIntoHeightField(hf, project.water.rivers, project.water.lakes);
  }
  return hf;
}

function layerAllowsExport(layers: readonly WorldLayer[], layerId: string, respectFlags: boolean): boolean {
  if (!respectFlags) return true;
  const found = layers.find((l) => l.id === layerId);
  return found ? found.exportable : true;
}

/**
 * Exports a self-describing Generic Runtime Package (`island-world-runtime-v1`) ZIP archive
 * decoupled from React, editor state, Three.js scene objects, and any specific external game engine.
 */
export async function exportGenericRuntimePackage(
  project: WorldProject,
  chunkBuffers: Readonly<Record<string, ArrayBuffer>>,
  options?: RuntimePackageExportOptions,
): Promise<RuntimePackageExportResult> {
  const exportedAt = options?.exportedAt ?? new Date().toISOString();
  const respectFlags = options?.respectLayerExportFlags ?? true;
  const includeEmbeddedGlbs = options?.includeEmbeddedGlbs ?? true;
  const layers = ensureWorldLayers(project.layers);

  const hf = buildResolvedHeightField(project, chunkBuffers);
  const terrainExportable = layerAllowsExport(layers, WORLD_LAYER_IDS.TERRAIN, respectFlags);
  const islandsExportable = layerAllowsExport(layers, WORLD_LAYER_IDS.ISLAND_BOUNDARIES, respectFlags);
  const waterExportable = layerAllowsExport(layers, WORLD_LAYER_IDS.WATER, respectFlags);
  const biomesExportable = layerAllowsExport(layers, WORLD_LAYER_IDS.BIOMES, respectFlags);
  const roadsExportable = layerAllowsExport(layers, WORLD_LAYER_IDS.ROADS, respectFlags);
  const barriersExportable = layerAllowsExport(layers, WORLD_LAYER_IDS.BARRIERS, respectFlags);
  const markersExportable = layerAllowsExport(layers, WORLD_LAYER_IDS.GAMEPLAY_MARKERS, respectFlags);

  const islands = islandsExportable ? JSON.parse(JSON.stringify(project.islands)) as IslandDefinition[] : [];
  const rivers = waterExportable ? JSON.parse(JSON.stringify(project.water.rivers)) as RiverDefinition[] : [];
  const lakes = waterExportable ? JSON.parse(JSON.stringify(project.water.lakes)) as LakeDefinition[] : [];
  const biomes = biomesExportable ? JSON.parse(JSON.stringify(project.biomes)) as BiomeDefinition[] : [];
  const roads = roadsExportable ? JSON.parse(JSON.stringify(project.roads)) as IslandRoad[] : [];
  const barriers = barriersExportable ? JSON.parse(JSON.stringify(project.barriers)) as IslandBarrier[] : [];
  const markers = markersExportable ? JSON.parse(JSON.stringify(project.markers)) as WorldMarker[] : [];

  const filteredPlacements = project.placements.filter((p) =>
    layerAllowsExport(layers, p.layerId, respectFlags),
  );

  // Rig-aware profile gate: exported clip bindings can never pair humanoid clips
  // with animal/prop rigs (or creature clips with humanoids), even from legacy profiles.
  const sharedClipByKey = new Map<string, ClipTrackSource>();
  for (const { entry, clip } of getAllStockAnimationClips()) {
    const key = entry.name.trim().toLowerCase();
    if (!sharedClipByKey.has(key)) sharedClipByKey.set(key, clip);
  }
  for (const info of listCachedCustomGlbs()) {
    const loaded = getCachedCustomGlb(info.id);
    if (!loaded) continue;
    for (const clip of loaded.animations) {
      const key = clip.name.trim().toLowerCase();
      if (key && !sharedClipByKey.has(key)) sharedClipByKey.set(key, clip);
    }
  }
  const profileGateCache = new Map<
    string,
    { rigKind: CharacterRigKind; isAllowed: (clipName: string) => boolean }
  >();
  const getProfileGate = (
    glbId: string,
    fallbackRigKind?: CharacterRigKind,
  ): { rigKind: CharacterRigKind; isAllowed: (clipName: string) => boolean } => {
    const cachedGate = profileGateCache.get(glbId);
    if (cachedGate) return cachedGate;
    const loaded = getCachedCustomGlb(glbId);
    const rigKind: CharacterRigKind = loaded
      ? classifyRig(loaded.scene).kind
      : (fallbackRigKind ?? 'humanoid');
    const ownByKey = new Map<string, ClipTrackSource>();
    if (loaded) {
      for (const clip of loaded.animations) {
        const key = clip.name.trim().toLowerCase();
        if (key) ownByKey.set(key, clip);
      }
    }
    const targetNodes = loaded ? collectSkeletonNodeNames(loaded.scene) : new Set<string>();
    const isAllowed = (clipName: string): boolean => {
      const key = clipName.trim().toLowerCase();
      const clip = ownByKey.get(key) ?? sharedClipByKey.get(key);
      if (!clip) return rigKind === 'humanoid'; // built-in library names are humanoid-only
      if (!loaded) return classifyClipSkeleton(clip) !== 'humanoid';
      return isClipCompatibleWithSkeleton(targetNodes, clip, rigKind);
    };
    const gate = { rigKind, isAllowed };
    profileGateCache.set(glbId, gate);
    return gate;
  };
  const sanitizedProfileCache = new Map<string, CharacterProfile | null>();
  const getExportProfile = (glbId: string): CharacterProfile | null => {
    if (sanitizedProfileCache.has(glbId)) return sanitizedProfileCache.get(glbId) ?? null;
    const raw = getCharacterProfile(glbId);
    if (!raw) {
      sanitizedProfileCache.set(glbId, null);
      return null;
    }
    const gate = getProfileGate(glbId, raw.rigKind);
    const clean = sanitizeProfileForRig(raw, gate.rigKind, gate.isAllowed);
    sanitizedProfileCache.set(glbId, clean);
    return clean;
  };

  const assetMap = new Map<string, RuntimeAssetReference>();
  const exportedPlacements: RuntimePlacementRecord[] = filteredPlacements.map((p) => {
    const assetKey = computeAssetKey(p);
    const source = classifyAssetSource(p);
    const existing = assetMap.get(assetKey);
    if (existing) {
      existing.usageCount += 1;
    } else {
      assetMap.set(assetKey, {
        assetKey,
        assetId: p.assetId,
        presetId: p.presetId,
        name: p.presetName || p.assetId,
        kind: p.kind,
        source,
        assetType: p.preset?.type ?? (source === 'builtin-template' || source === 'custom-glb' ? 'glb' : 'tree'),
        usageCount: 1,
        ...(p.preset?.customGlbId ? { customGlbId: p.preset.customGlbId } : {}),
        ...(p.preset?.customGlbId
          ? (() => {
              const prof = getExportProfile(p.preset.customGlbId);
              return prof
                ? {
                    characterProfile: {
                      role: prof.role,
                      colliderRadius: prof.colliderRadius,
                      colliderHeight: prof.colliderHeight,
                      ...(prof.defaultClipName ? { defaultClipName: prof.defaultClipName } : {}),
                      clipMap: { ...prof.clipMap },
                    },
                  }
                : {};
            })()
          : {}),
        ...(p.preset ? { preset: JSON.parse(JSON.stringify(p.preset)) as AssetPreset } : {}),
      });
    }
    return {
      ...(JSON.parse(JSON.stringify(p)) as WorldPlacement),
      assetKey,
    };
  });

  const files: ZipInputFile[] = [];
  const chunkEntries: RuntimeChunkManifestEntry[] = [];
  let totalChunkBytes = 0;

  if (terrainExportable) {
    const allChunks = hf.getAllChunks().sort((a, b) => (a.cz !== b.cz ? a.cz - b.cz : a.cx - b.cx));
    for (const chunk of allChunks) {
      const binBytes = encodeFloat32LittleEndian(chunk.heights);
      const crc32 = crc32Bytes(binBytes);
      let minH = Infinity;
      let maxH = -Infinity;
      for (let i = 0; i < chunk.heights.length; i++) {
        const h = chunk.heights[i];
        if (h < minH) minH = h;
        if (h > maxH) maxH = h;
      }
      if (!Number.isFinite(minH)) minH = 0;
      if (!Number.isFinite(maxH)) maxH = 0;

      const filePath = `terrain/chunks/${chunk.key}.bin`;
      chunkEntries.push({
        key: chunk.key,
        file: filePath,
        cx: chunk.cx,
        cz: chunk.cz,
        originX: Number(chunk.originX.toFixed(6)),
        originZ: Number(chunk.originZ.toFixed(6)),
        spanX: Number(chunk.spanX.toFixed(6)),
        spanZ: Number(chunk.spanZ.toFixed(6)),
        gridCols: chunk.cols,
        gridRows: chunk.rows,
        stepX: Number(chunk.stepX.toFixed(6)),
        stepZ: Number(chunk.stepZ.toFixed(6)),
        byteLength: binBytes.byteLength,
        minHeight: Number(minH.toFixed(4)),
        maxHeight: Number(maxH.toFixed(4)),
        revision: chunk.revision,
        crc32,
      });
      totalChunkBytes += binBytes.byteLength;
      files.push({
        name: filePath,
        data: binBytes,
      });
    }
  }

  let embeddedGlbCount = 0;
  const assetReferences = Array.from(assetMap.values()).sort((a, b) => a.assetKey.localeCompare(b.assetKey));
  if (includeEmbeddedGlbs && options?.resolveCustomGlbBytes) {
    for (const ref of assetReferences) {
      if (ref.source === 'custom-glb' && ref.customGlbId) {
        const raw = await options.resolveCustomGlbBytes(ref.customGlbId);
        if (raw) {
          const bytes = raw instanceof Uint8Array ? raw.slice() : new Uint8Array(raw.slice(0));
          const glbFile = `assets/models/${sanitizeExportSlug(ref.customGlbId)}.glb`;
          ref.glbFile = glbFile;
          ref.glbByteLength = bytes.byteLength;
          ref.glbCrc32 = crc32Bytes(bytes);
          embeddedGlbCount += 1;
          files.push({
            name: glbFile,
            data: bytes,
          });
        }
      }
    }
  }

  const metadataDoc: RuntimeMetadataDocument = {
    format: RUNTIME_PACKAGE_FORMAT,
    formatVersion: RUNTIME_PACKAGE_VERSION,
    projectId: project.metadata.id,
    name: project.metadata.name,
    createdAt: project.metadata.createdAt,
    updatedAt: project.metadata.updatedAt,
    exportedAt,
    seed: project.settings.seed,
    season: project.settings.season,
    seaLevel: project.settings.seaLevel,
    dimensions: {
      width: project.settings.width,
      length: project.settings.length,
    },
    ground: { ...project.settings.ground },
    layers,
  };

  const manifestFiles = {
    metadata: 'world/metadata.json',
    islands: 'world/islands.json',
    water: 'world/water.json',
    biomes: 'world/biomes.json',
    roads: 'world/roads.json',
    barriers: 'world/barriers.json',
    placements: 'world/placements.json',
    markers: 'world/markers.json',
    assetManifest: 'assets/asset-manifest.json',
  };

  const manifest: RuntimePackageManifest = {
    format: RUNTIME_PACKAGE_FORMAT,
    formatVersion: RUNTIME_PACKAGE_VERSION,
    coordinateSystem: RUNTIME_COORDINATE_SYSTEM,
    unitScale: 1,
    projectId: project.metadata.id,
    projectName: project.metadata.name,
    editorVersion: project.editorVersion,
    generatorVersion: project.generatorVersion,
    exportedAt,
    seed: project.settings.seed,
    season: project.settings.season,
    dimensions: {
      width: project.settings.width,
      length: project.settings.length,
    },
    bounds: {
      minX: -project.settings.width * 0.5,
      maxX: project.settings.width * 0.5,
      minZ: -project.settings.length * 0.5,
      maxZ: project.settings.length * 0.5,
    },
    seaLevel: project.settings.seaLevel,
    chunkLayout: {
      chunkSize: project.settings.chunkSize,
      cellSize: project.settings.cellSize,
      terrainResolution: project.settings.terrainResolution,
      chunksX: hf.chunksX,
      chunksZ: hf.chunksZ,
      chunkOrder: 'row-major',
      heightFormat: 'float32-le',
      chunks: chunkEntries,
    },
    layers,
    files: manifestFiles,
    assetReferences,
    stats: {
      islandCount: islands.length,
      chunkCount: chunkEntries.length,
      riverCount: rivers.length,
      lakeCount: lakes.length,
      biomeCount: biomes.length,
      roadCount: roads.length,
      barrierCount: barriers.length,
      placementCount: exportedPlacements.length,
      markerCount: markers.length,
      assetReferenceCount: assetReferences.length,
      embeddedGlbCount,
      totalChunkBytes,
    },
  };

  const jsonDocs: Array<[string, unknown]> = [
    ['manifest.json', manifest],
    [manifestFiles.metadata, metadataDoc],
    [manifestFiles.islands, { islands }],
    [manifestFiles.water, { seaLevel: project.settings.seaLevel, rivers, lakes }],
    [manifestFiles.biomes, { biomes }],
    [manifestFiles.roads, { roads }],
    [manifestFiles.barriers, { barriers }],
    [manifestFiles.placements, { placements: exportedPlacements }],
    [manifestFiles.markers, { markers }],
    [manifestFiles.assetManifest, { format: RUNTIME_PACKAGE_FORMAT, assets: assetReferences }],
  ];

  // Put manifest + JSON descriptors ahead of binary chunk files for tidy archive browsing
  const prefixedFiles: ZipInputFile[] = jsonDocs.map(([name, obj]) => ({
    name,
    data: encoder.encode(JSON.stringify(obj, null, 2)),
  }));

  const allFiles = [...prefixedFiles, ...files];
  const zipBytes = buildZipBytes(allFiles);
  const slug = sanitizeExportSlug(project.metadata.name);

  return {
    filename: `${slug}.runtime.zip`,
    manifest,
    files: allFiles,
    zipBytes,
  };
}

/**
 * Neutral Standalone Reference Reader:
 * Reads a `island-world-runtime-v1` ZIP archive without importing any editor modules,
 * React components, Three.js objects, or external game code, validating every byte invariant.
 */
export function readRuntimePackageZip(input: Uint8Array | ArrayBuffer): ParsedRuntimeWorld {
  const entries = readZipEntries(input);
  const errors: string[] = [];
  const warnings: string[] = [];

  const manifestBytes = entries.get('manifest.json');
  if (!manifestBytes) {
    throw new Error('Runtime package missing manifest.json.');
  }
  const manifest = JSON.parse(decoder.decode(manifestBytes)) as RuntimePackageManifest;
  if (
    manifest.format !== RUNTIME_PACKAGE_FORMAT ||
    manifest.formatVersion !== RUNTIME_PACKAGE_VERSION
  ) {
    throw new Error(
      `Unsupported runtime package format "${String(manifest.format)}" v${String(manifest.formatVersion)}.`,
    );
  }

  const readJsonEntry = <T>(path: string, label: string): T => {
    const raw = entries.get(path);
    if (!raw) {
      throw new Error(`Runtime package missing ${label} file "${path}".`);
    }
    return JSON.parse(decoder.decode(raw)) as T;
  };

  const metadata = readJsonEntry<RuntimeMetadataDocument>(manifest.files.metadata, 'metadata');
  const islandsDoc = readJsonEntry<{ islands: IslandDefinition[] }>(manifest.files.islands, 'islands');
  const waterDoc = readJsonEntry<{ seaLevel: number; rivers: RiverDefinition[]; lakes: LakeDefinition[] }>(
    manifest.files.water,
    'water',
  );
  const biomesDoc = readJsonEntry<{ biomes: BiomeDefinition[] }>(manifest.files.biomes, 'biomes');
  const roadsDoc = readJsonEntry<{ roads: IslandRoad[] }>(manifest.files.roads, 'roads');
  const barriersDoc = readJsonEntry<{ barriers: IslandBarrier[] }>(manifest.files.barriers, 'barriers');
  const placementsDoc = readJsonEntry<{ placements: RuntimePlacementRecord[] }>(
    manifest.files.placements,
    'placements',
  );
  const markersDoc = readJsonEntry<{ markers: WorldMarker[] }>(manifest.files.markers, 'markers');
  const assetManifestDoc = readJsonEntry<{ assets: RuntimeAssetReference[] }>(
    manifest.files.assetManifest,
    'assetManifest',
  );

  // Validate asset references 100%
  const assetByKey = new Map<string, RuntimeAssetReference>();
  for (const ref of assetManifestDoc.assets || []) {
    assetByKey.set(ref.assetKey, ref);
  }

  const embeddedGlbs = new Map<string, Uint8Array>();
  for (const ref of manifest.assetReferences || []) {
    if (!assetByKey.has(ref.assetKey)) {
      errors.push(`Asset manifest missing referenced asset "${ref.assetKey}".`);
    }
    if (ref.glbFile) {
      const glbBytes = entries.get(ref.glbFile);
      if (!glbBytes) {
        errors.push(`Missing embedded GLB "${ref.glbFile}" for asset "${ref.assetKey}".`);
      } else {
        if (typeof ref.glbByteLength === 'number' && glbBytes.byteLength !== ref.glbByteLength) {
          errors.push(`GLB byte length mismatch on "${ref.glbFile}".`);
        }
        if (typeof ref.glbCrc32 === 'number' && crc32Bytes(glbBytes) !== ref.glbCrc32) {
          errors.push(`GLB checksum mismatch on "${ref.glbFile}".`);
        }
        embeddedGlbs.set(ref.glbFile, glbBytes);
      }
    }
  }

  let resolvedPlacements = 0;
  const placements = placementsDoc.placements || [];
  for (const p of placements) {
    if (assetByKey.has(p.assetKey)) {
      resolvedPlacements += 1;
    } else {
      errors.push(`Unresolved placement "${p.id}" assetKey "${p.assetKey}".`);
    }
  }

  // Validate terrain chunk binaries against manifest dimensions/byte lengths/CRC32
  const chunks = new Map<string, ParsedRuntimeChunk>();
  let verifiedChunkCount = 0;
  for (const meta of manifest.chunkLayout.chunks || []) {
    const expectedBytes = meta.gridCols * meta.gridRows * 4;
    if (meta.byteLength !== expectedBytes) {
      errors.push(
        `Chunk "${meta.key}" manifest byteLength ${meta.byteLength} !== gridCols*gridRows*4 (${expectedBytes}).`,
      );
      continue;
    }
    const bin = entries.get(meta.file);
    if (!bin) {
      errors.push(`Missing terrain chunk binary "${meta.file}".`);
      continue;
    }
    if (bin.byteLength !== expectedBytes) {
      errors.push(
        `Chunk "${meta.key}" binary byteLength ${bin.byteLength} !== expected ${expectedBytes}.`,
      );
      continue;
    }
    const actualCrc = crc32Bytes(bin);
    if (actualCrc !== meta.crc32) {
      errors.push(`Chunk "${meta.key}" binary CRC32 mismatch.`);
      continue;
    }
    const heights = decodeFloat32LittleEndian(bin);
    for (let i = 0; i < heights.length; i++) {
      if (!Number.isFinite(heights[i])) {
        errors.push(`Chunk "${meta.key}" contains non-finite height at index ${i}.`);
        break;
      }
    }
    chunks.set(meta.key, { meta, heights });
    verifiedChunkCount += 1;
  }

  if (manifest.stats.chunkCount !== chunks.size) {
    warnings.push(`Declared chunkCount ${manifest.stats.chunkCount}, parsed ${chunks.size}.`);
  }

  return {
    manifest,
    metadata,
    islands: islandsDoc.islands || [],
    water: {
      seaLevel: waterDoc.seaLevel,
      rivers: waterDoc.rivers || [],
      lakes: waterDoc.lakes || [],
    },
    biomes: biomesDoc.biomes || [],
    roads: roadsDoc.roads || [],
    barriers: barriersDoc.barriers || [],
    placements,
    markers: markersDoc.markers || [],
    assetManifest: assetManifestDoc.assets || [],
    chunks,
    embeddedGlbs,
    validation: {
      passed: errors.length === 0,
      errors,
      warnings,
      resolvedPlacements,
      totalPlacements: placements.length,
      verifiedChunkCount,
    },
  };
}
