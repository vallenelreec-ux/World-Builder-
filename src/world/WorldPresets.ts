import { createRng, createStableIdSequence } from '../core/SeededRandom';
import { migrateV7SavedIslandEntryToWorldProject } from '../core/migrateV7ToV8';
import { DEFAULT_ISLAND_CONFIG, DEFAULT_ISLAND_OPTIMIZATION } from '../core/IslandStorage';
import type { IslandPathPoint, SavedIslandEntry, SeasonId } from '../types/lab';
import {
  TERRAIN_RESOLUTION_CELL_SIZE,
  type IslandBoundaryShapeType,
  type IslandDefinition,
  type TerrainResolution,
  type WorldProject,
  type WorldSettings,
} from '../types/world';
import { WORLD_LAYER_IDS } from './WorldLayers';
import { createEmptyWorldProject } from './WorldStore';

export type WorldPresetId =
  | 'empty'
  | 'single'
  | 'twin'
  | 'archipelago'
  | 'circular'
  | 'long'
  | 'v7-preset';

export interface WorldPresetMeta {
  id: WorldPresetId;
  label: string;
  description: string;
  defaultWidth: number;
  defaultLength: number;
  defaultSeaLevel: number;
  defaultResolution: TerrainResolution;
}

export const WORLD_PRESET_CATALOG: readonly WorldPresetMeta[] = [
  {
    id: 'single',
    label: 'Single Island',
    description: 'Balanced solo landmass framed by open sea.',
    defaultWidth: 256,
    defaultLength: 256,
    defaultSeaLevel: 0,
    defaultResolution: 'balanced',
  },
  {
    id: 'twin',
    label: 'Twin Islands',
    description: 'Two independent islands split by a central channel.',
    defaultWidth: 384,
    defaultLength: 256,
    defaultSeaLevel: 0,
    defaultResolution: 'balanced',
  },
  {
    id: 'archipelago',
    label: 'Archipelago',
    description: 'Main hub island plus three surrounding islets.',
    defaultWidth: 512,
    defaultLength: 512,
    defaultSeaLevel: 0,
    defaultResolution: 'balanced',
  },
  {
    id: 'circular',
    label: 'Circular Island',
    description: 'Symmetric sanctuary ring island with clean beaches.',
    defaultWidth: 256,
    defaultLength: 256,
    defaultSeaLevel: 0,
    defaultResolution: 'balanced',
  },
  {
    id: 'long',
    label: 'Long Strait',
    description: 'Elongated coastal spine tuned for 1000×200 corridors.',
    defaultWidth: 1000,
    defaultLength: 200,
    defaultSeaLevel: 0,
    defaultResolution: 'draft',
  },
  {
    id: 'empty',
    label: 'Empty Ocean',
    description: 'Blank sea canvas for freehand 2D island drawing.',
    defaultWidth: 256,
    defaultLength: 256,
    defaultSeaLevel: 0,
    defaultResolution: 'balanced',
  },
  {
    id: 'v7-preset',
    label: 'V7 Preset Island',
    description: 'Imports your active V7 island layout non-destructively.',
    defaultWidth: 200,
    defaultLength: 200,
    defaultSeaLevel: 0,
    defaultResolution: 'balanced',
  },
] as const;

export const WORLD_DIMENSION_QUICK_PICKS: ReadonlyArray<{
  label: string;
  width: number;
  length: number;
}> = [
  { label: '200×200', width: 200, length: 200 },
  { label: '256×256', width: 256, length: 256 },
  { label: '512×512', width: 512, length: 512 },
  { label: '1000×200', width: 1000, length: 200 },
];

export const CHUNK_SIZE_OPTIONS = [32, 64, 128] as const;

export interface WorldMemoryEstimateInput {
  width: number;
  length: number;
  terrainResolution: TerrainResolution;
  chunkSize: number;
}

export type MemoryRiskLevel = 'low' | 'moderate' | 'high' | 'critical';

export interface WorldMemoryEstimate {
  width: number;
  length: number;
  terrainResolution: TerrainResolution;
  cellSize: number;
  chunkSize: number;
  chunksX: number;
  chunksZ: number;
  totalChunks: number;
  worldGridCols: number;
  worldGridRows: number;
  totalChunkSamples: number;
  heightFieldBytes: number;
  estimatedGpuMeshBytes: number;
  estimatedTotalBytes: number;
  estimatedTotalMb: number;
  riskLevel: MemoryRiskLevel;
  warnings: string[];
}

export function clampWorldDimension(value: number, fallback = 256): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(4096, Math.max(64, Math.round(value)));
}

export function clampChunkSize(value: number, fallback = 64): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(256, Math.max(16, Math.round(value)));
}

export function estimateWorldMemory(input: WorldMemoryEstimateInput): WorldMemoryEstimate {
  const width = clampWorldDimension(input.width);
  const length = clampWorldDimension(input.length);
  const chunkSize = clampChunkSize(input.chunkSize);
  const cellSize = TERRAIN_RESOLUTION_CELL_SIZE[input.terrainResolution];

  const chunksX = Math.max(1, Math.ceil(width / chunkSize));
  const chunksZ = Math.max(1, Math.ceil(length / chunkSize));
  const totalChunks = chunksX * chunksZ;

  const worldGridCols = Math.ceil(width / cellSize) + 1;
  const worldGridRows = Math.ceil(length / cellSize) + 1;

  // Sum exact per-chunk vertex counts including 1-sample shared edge borders.
  let totalChunkSamples = 0;
  for (let cz = 0; cz < chunksZ; cz++) {
    const zSpan = Math.min(chunkSize, Math.max(cellSize, length - cz * chunkSize));
    const rows = Math.max(2, Math.ceil(zSpan / cellSize) + 1);
    for (let cx = 0; cx < chunksX; cx++) {
      const xSpan = Math.min(chunkSize, Math.max(cellSize, width - cx * chunkSize));
      const cols = Math.max(2, Math.ceil(xSpan / cellSize) + 1);
      totalChunkSamples += cols * rows;
    }
  }

  // Float32 height + mask working arrays (~4 bytes/sample height) + Three.js mesh buffers (~68 bytes/vertex)
  const heightFieldBytes = totalChunkSamples * 4;
  const estimatedGpuMeshBytes = totalChunkSamples * 68;
  const estimatedTotalBytes = heightFieldBytes + estimatedGpuMeshBytes;
  const estimatedTotalMb = Number((estimatedTotalBytes / (1024 * 1024)).toFixed(2));

  const warnings: string[] = [];
  let riskLevel: MemoryRiskLevel = 'low';

  if (estimatedTotalMb >= 250 || totalChunkSamples >= 3_600_000) {
    riskLevel = 'critical';
    warnings.push(
      `Estimated ${estimatedTotalMb} MB terrain footprint may exhaust mobile/Android WebGL memory. Lower resolution to Draft or Balanced.`,
    );
  } else if (estimatedTotalMb >= 90 || totalChunks > 80) {
    riskLevel = 'high';
    warnings.push(
      `Heavy mobile budget (${estimatedTotalMb} MB across ${totalChunks} chunks). Android browsers may drop FPS at this resolution.`,
    );
  } else if (estimatedTotalMb >= 35 || totalChunks > 36) {
    riskLevel = 'moderate';
    warnings.push(
      `Moderate memory budget (${estimatedTotalMb} MB). Keep Chunk Size at 64m for smooth local sculpting.`,
    );
  }

  return {
    width,
    length,
    terrainResolution: input.terrainResolution,
    cellSize,
    chunkSize,
    chunksX,
    chunksZ,
    totalChunks,
    worldGridCols,
    worldGridRows,
    totalChunkSamples,
    heightFieldBytes,
    estimatedGpuMeshBytes,
    estimatedTotalBytes,
    estimatedTotalMb,
    riskLevel,
    warnings,
  };
}

export function applyResolutionPreservingDimensions(
  settings: WorldSettings,
  nextResolution: TerrainResolution,
  nextChunkSize?: number,
): WorldSettings {
  return {
    ...settings,
    terrainResolution: nextResolution,
    cellSize: TERRAIN_RESOLUTION_CELL_SIZE[nextResolution],
    chunkSize: nextChunkSize !== undefined ? clampChunkSize(nextChunkSize, settings.chunkSize) : settings.chunkSize,
  };
}

function createPolygonPoints(
  rx: number,
  rz: number,
  seed: number,
  segments: number,
  irregularity: number,
): IslandPathPoint[] {
  const rng = createRng(seed);
  const phaseA = rng() * Math.PI * 2;
  const phaseB = rng() * Math.PI * 2;
  const pts: IslandPathPoint[] = [];

  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const harmonic =
      1 +
      irregularity *
        (0.58 * Math.sin(a * 2 + phaseA) +
          0.28 * Math.cos(a * 3 + phaseB) +
          0.14 * (rng() * 2 - 1));
    const scale = Math.max(0.65, Math.min(1.25, harmonic));
    pts.push({
      x: Number((Math.cos(a) * rx * scale).toFixed(3)),
      z: Number((Math.sin(a) * rz * scale).toFixed(3)),
    });
  }
  return pts;
}

function buildIslandDefinition(params: {
  id: string;
  name: string;
  type: IslandBoundaryShapeType;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  seed: number;
  irregularity: number;
  coastStyle: IslandDefinition['coast']['coastStyle'];
}): IslandDefinition {
  const segments = params.type === 'circle' ? 20 : 18;
  return {
    id: params.id,
    name: params.name,
    layerId: WORLD_LAYER_IDS.ISLAND_BOUNDARIES,
    boundary: {
      type: params.type,
      points: createPolygonPoints(params.rx, params.rz, params.seed, segments, params.irregularity),
    },
    transform: {
      x: Number(params.cx.toFixed(3)),
      z: Number(params.cz.toFixed(3)),
      rotation: 0,
      scaleX: 1,
      scaleZ: 1,
    },
    seed: params.seed,
    coast: {
      beachWidth: 4.5,
      shoreWidth: 7.5,
      coastSlope: 0.42,
      coastStyle: params.coastStyle,
    },
    enabled: true,
  };
}

export interface CreateWorldFromPresetOptions {
  preset: WorldPresetId;
  name?: string;
  width: number;
  length: number;
  seaLevel: number;
  terrainResolution: TerrainResolution;
  chunkSize: number;
  seed: number;
  season?: SeasonId;
  v7SourceEntry?: SavedIslandEntry | null;
}

export function createWorldFromPreset(options: CreateWorldFromPresetOptions): {
  project: WorldProject;
  warnings: string[];
} {
  const width = clampWorldDimension(options.width);
  const length = clampWorldDimension(options.length);
  const chunkSize = clampChunkSize(options.chunkSize);
  const seaLevel = Number.isFinite(options.seaLevel) ? Number(options.seaLevel) : 0;
  const seed = Math.trunc(options.seed || 4812);

  if (options.preset === 'v7-preset') {
    const sourceEntry: SavedIslandEntry = options.v7SourceEntry
      ? options.v7SourceEntry
      : {
          id: `v7-starter-${seed}`,
          name: options.name?.trim() || 'V7 Starter Island',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          config: { ...DEFAULT_ISLAND_CONFIG, seed, season: options.season ?? 'summer' },
          optimization: { ...DEFAULT_ISLAND_OPTIMIZATION },
          placements: [],
          roads: [],
          barriers: [],
        };

    const migrated = migrateV7SavedIslandEntryToWorldProject(sourceEntry, {
      cellSize: TERRAIN_RESOLUTION_CELL_SIZE[options.terrainResolution],
      chunkSize,
    });
    const project = migrated.project;
    project.metadata.name = options.name?.trim() || sourceEntry.name;
    project.settings.width = Math.max(project.settings.width, width);
    project.settings.length = Math.max(project.settings.length, length);
    project.settings.seaLevel = seaLevel;
    project.settings.terrainResolution = options.terrainResolution;
    project.settings.cellSize = TERRAIN_RESOLUTION_CELL_SIZE[options.terrainResolution];
    project.terrain.resolution = options.terrainResolution;
    project.terrain.cellSize = TERRAIN_RESOLUTION_CELL_SIZE[options.terrainResolution];
    project.water.seaLevel = seaLevel;
    if (options.season) project.settings.season = options.season;
    return { project, warnings: migrated.warnings };
  }

  const presetMeta = WORLD_PRESET_CATALOG.find((p) => p.id === options.preset);
  const project = createEmptyWorldProject({
    name: options.name?.trim() || `${presetMeta?.label || 'Custom'} World`,
    width,
    length,
    seaLevel,
    seed,
    terrainResolution: options.terrainResolution,
    chunkSize,
  });
  if (options.season) {
    project.settings.season = options.season;
  }

  const seq = createStableIdSequence(seed, project.metadata.nextEntityCounter);
  const halfW = width * 0.5;
  const halfL = length * 0.5;
  const minSpan = Math.min(width, length);
  const margin = Math.max(14, minSpan * 0.12);
  const safeHalfW = Math.max(16, halfW - margin);
  const safeHalfL = Math.max(16, halfL - margin);

  const islands: IslandDefinition[] = [];

  if (options.preset === 'single') {
    const r = Math.max(14, Math.min(safeHalfW * 0.68, safeHalfL * 0.68));
    islands.push(
      buildIslandDefinition({
        id: seq.next('isl'),
        name: 'Main Island',
        type: 'polygon',
        cx: 0,
        cz: 0,
        rx: r,
        rz: r * 0.9,
        seed,
        irregularity: 0.16,
        coastStyle: 'sand',
      }),
    );
  } else if (options.preset === 'circular') {
    const r = Math.max(14, Math.min(safeHalfW * 0.72, safeHalfL * 0.72));
    islands.push(
      buildIslandDefinition({
        id: seq.next('isl'),
        name: 'Sanctuary Ring',
        type: 'circle',
        cx: 0,
        cz: 0,
        rx: r,
        rz: r,
        seed,
        irregularity: 0.03,
        coastStyle: 'sand',
      }),
    );
  } else if (options.preset === 'twin') {
    const horizontalSplit = width >= length;
    if (horizontalSplit) {
      const offset = safeHalfW * 0.48;
      const rx = Math.max(12, Math.min(safeHalfW * 0.36, safeHalfL * 0.72));
      const rz = Math.max(12, safeHalfL * 0.66);
      islands.push(
        buildIslandDefinition({
          id: seq.next('isl'),
          name: 'West Island',
          type: 'polygon',
          cx: -offset,
          cz: 0,
          rx,
          rz,
          seed: seed + 17,
          irregularity: 0.16,
          coastStyle: 'sand',
        }),
        buildIslandDefinition({
          id: seq.next('isl'),
          name: 'East Island',
          type: 'polygon',
          cx: offset,
          cz: 0,
          rx: rx * 0.92,
          rz: rz * 0.88,
          seed: seed + 53,
          irregularity: 0.18,
          coastStyle: 'mixed',
        }),
      );
    } else {
      const offset = safeHalfL * 0.48;
      const rx = Math.max(12, safeHalfW * 0.66);
      const rz = Math.max(12, Math.min(safeHalfL * 0.36, safeHalfW * 0.72));
      islands.push(
        buildIslandDefinition({
          id: seq.next('isl'),
          name: 'North Island',
          type: 'polygon',
          cx: 0,
          cz: -offset,
          rx,
          rz,
          seed: seed + 17,
          irregularity: 0.16,
          coastStyle: 'sand',
        }),
        buildIslandDefinition({
          id: seq.next('isl'),
          name: 'South Island',
          type: 'polygon',
          cx: 0,
          cz: offset,
          rx: rx * 0.92,
          rz: rz * 0.88,
          seed: seed + 53,
          irregularity: 0.18,
          coastStyle: 'mixed',
        }),
      );
    }
  } else if (options.preset === 'archipelago') {
    const mainR = Math.max(14, Math.min(safeHalfW * 0.38, safeHalfL * 0.38));
    islands.push(
      buildIslandDefinition({
        id: seq.next('isl'),
        name: 'Archipelago Hub',
        type: 'polygon',
        cx: 0,
        cz: 0,
        rx: mainR,
        rz: mainR * 0.92,
        seed,
        irregularity: 0.17,
        coastStyle: 'sand',
      }),
    );

    const orbitRx = Math.max(mainR + 18, safeHalfW * 0.62);
    const orbitRz = Math.max(mainR + 18, safeHalfL * 0.62);
    const isletR = Math.max(8, mainR * 0.42);
    const angles = [0.42, 2.55, 4.55];
    angles.forEach((ang, idx) => {
      islands.push(
        buildIslandDefinition({
          id: seq.next('isl'),
          name: `Islet #${idx + 1}`,
          type: 'polygon',
          cx: Math.cos(ang) * orbitRx,
          cz: Math.sin(ang) * orbitRz,
          rx: isletR,
          rz: isletR * 0.88,
          seed: seed + 101 + idx * 37,
          irregularity: 0.2,
          coastStyle: idx % 2 === 0 ? 'mixed' : 'rock',
        }),
      );
    });
  } else if (options.preset === 'long') {
    const horizontal = width >= length;
    const rx = horizontal ? Math.max(24, safeHalfW * 0.82) : Math.max(12, safeHalfW * 0.62);
    const rz = horizontal ? Math.max(12, safeHalfL * 0.62) : Math.max(24, safeHalfL * 0.82);
    islands.push(
      buildIslandDefinition({
        id: seq.next('isl'),
        name: 'Long Ridge Island',
        type: 'ellipse',
        cx: 0,
        cz: 0,
        rx,
        rz,
        seed,
        irregularity: 0.14,
        coastStyle: 'mixed',
      }),
    );
  }

  project.islands = islands;
  project.metadata.nextEntityCounter = seq.currentCount();
  return { project, warnings: [] };
}
