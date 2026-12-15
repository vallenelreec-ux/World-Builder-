import type {
  AssetPreset,
  GroundTextureId,
  GroundTextureSettings,
  IslandBarrier,
  IslandConfig,
  IslandOptimizationSettings,
  IslandPathPoint,
  IslandRoad,
  SeasonId,
} from './lab';

export const WORLD_PROJECT_FORMAT = 'island-world-project-v8' as const;
export const WORLD_FORMAT_VERSION = 8 as const;
export const WORLD_EDITOR_VERSION = '8.0.0-alpha.1';

export type TerrainResolution = 'draft' | 'balanced' | 'high' | 'ultra';

export const TERRAIN_RESOLUTION_CELL_SIZE: Record<TerrainResolution, number> = {
  draft: 2.0,
  balanced: 1.0,
  high: 0.5,
  ultra: 0.25,
};

export interface WorldSettings {
  width: number;
  length: number;
  seaLevel: number;
  seed: number;
  units: 'world-units';
  terrainResolution: TerrainResolution;
  cellSize: number;
  chunkSize: number;
  season: SeasonId;
  ground: GroundTextureSettings;
}

export type IslandBoundaryShapeType = 'circle' | 'ellipse' | 'polygon' | 'freehand';
export type CoastStyleId = 'sand' | 'rock' | 'mixed' | 'cliff';

export interface IslandDefinition {
  id: string;
  name: string;
  layerId: string;
  boundary: {
    type: IslandBoundaryShapeType;
    points: IslandPathPoint[];
  };
  transform: {
    x: number;
    z: number;
    rotation: number;
    scaleX: number;
    scaleZ: number;
  };
  seed: number;
  coast: {
    beachWidth: number;
    shoreWidth: number;
    coastSlope: number;
    coastStyle: CoastStyleId;
  };
  enabled: boolean;
}

export interface TerrainChunkDocument {
  key: string;
  cx: number;
  cz: number;
  gridCols: number;
  gridRows: number;
  byteLength: number;
  revision: number;
}

export interface TerrainOperation {
  id: string;
  tool:
    | 'raise'
    | 'lower'
    | 'smooth'
    | 'flatten'
    | 'level'
    | 'set-height'
    | 'noise'
    | 'terrace'
    | 'cliff'
    | 'plateau'
    | 'ridge'
    | 'crater'
    | 'mountain-stamp';
  centerX: number;
  centerZ: number;
  radius: number;
  strength: number;
  targetHeight?: number;
  seed?: number;
  createdAtRev: number;
}

export interface SurfaceLayerDocument {
  id: string;
  name: string;
  surface: GroundTextureId;
  enabled: boolean;
  locked: boolean;
}

export interface TerrainDocument {
  resolution: TerrainResolution;
  cellSize: number;
  chunkSize: number;
  chunks: TerrainChunkDocument[];
  sculptOperations: TerrainOperation[];
  surfaceLayers: SurfaceLayerDocument[];
}

export interface RiverDefinition {
  id: string;
  name: string;
  layerId: string;
  islandId?: string;
  points: IslandPathPoint[];
  width: number;
  depth: number;
  bankWidth: number;
  carveTerrain: boolean;
  waterLevelOffset: number;
  flowSpeed: number;
  seed: number;
}

export interface LakeDefinition {
  id: string;
  name: string;
  layerId: string;
  islandId?: string;
  boundary: IslandPathPoint[];
  waterLevel: number;
  depth: number;
  bankWidth: number;
  kind: 'mountain' | 'coastal';
  carveTerrain: boolean;
  seed: number;
}

export interface WaterDocument {
  rivers: RiverDefinition[];
  lakes: LakeDefinition[];
  seaLevel: number;
}

export type BiomePresetId = 'forest' | 'plains' | 'volcanic' | 'alpine' | 'farm' | 'beach' | 'custom';

export interface SurfaceRule {
  surface: GroundTextureId;
  minSlope: number;
  maxSlope: number;
  minHeight: number;
  maxHeight: number;
  weight: number;
}

export interface ScatterRule {
  presetId: string;
  weight: number;
  minSpacing: number;
  minSlope: number;
  maxSlope: number;
  minHeight: number;
  maxHeight: number;
  minWaterDistance: number;
}

export interface BiomeDefinition {
  id: string;
  name: string;
  preset: BiomePresetId;
  layerId: string;
  islandId?: string;
  boundary: IslandPathPoint[];
  seed: number;
  blendWidth: number;
  transitionNoise: number;
  enabled: boolean;
  locked: boolean;
  surfaceRules: SurfaceRule[];
  scatterRules: ScatterRule[];
}

export interface WorldPlacement {
  id: string;
  assetId: string;
  presetId: string;
  presetName: string;
  preset?: AssetPreset;
  islandId?: string;
  biomeId?: string;
  layerId: string;
  kind: 'nature' | 'building' | 'prop';
  position: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number };
  scale: { x: number; y: number; z: number };
  variantSeed?: number;
  footprintRadius?: number;
  locked?: boolean;
}

export type WorldLayerIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

export interface WorldLayer {
  id: string;
  index: WorldLayerIndex;
  name: string;
  visible: boolean;
  locked: boolean;
  opacity: number;
  exportable: boolean;
}

export type WorldMarkerKind = 'player-spawn' | 'quest-zone' | 'build-zone' | 'landmark' | 'custom';

export interface WorldMarker {
  id: string;
  name: string;
  kind: WorldMarkerKind;
  layerId: string;
  islandId?: string;
  position: { x: number; y: number; z: number };
  radius: number;
  metadata?: Record<string, string | number | boolean>;
}

export interface V7MigrationBridge {
  sourceFormat: 'environment-island-layout-v7';
  migratedAt: string;
  legacyConfig: IslandConfig;
  optimization: IslandOptimizationSettings;
  warnings: string[];
}

export interface WorldProjectMetadata {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  nextEntityCounter: number;
}

export interface WorldProject {
  format: typeof WORLD_PROJECT_FORMAT;
  formatVersion: typeof WORLD_FORMAT_VERSION;
  editorVersion: string;
  generatorVersion: string;
  metadata: WorldProjectMetadata;
  settings: WorldSettings;
  islands: IslandDefinition[];
  terrain: TerrainDocument;
  water: WaterDocument;
  roads: IslandRoad[];
  barriers: IslandBarrier[];
  biomes: BiomeDefinition[];
  placements: WorldPlacement[];
  layers: WorldLayer[];
  markers: WorldMarker[];
  v7Bridge?: V7MigrationBridge;
}

export interface WorldProjectSummary {
  id: string;
  name: string;
  width: number;
  length: number;
  islandCount: number;
  placementCount: number;
  updatedAt: string;
  hasRecovery: boolean;
}

export type WorldSaveState = 'idle' | 'saving' | 'saved' | 'error';

export interface WorldSaveStatus {
  state: WorldSaveState;
  lastSavedAt: string | null;
  lastAutosaveAt: string | null;
  errorMessage: string | null;
}

export interface WorldProjectBinaryPayload {
  project: WorldProject;
  chunkBuffers: Record<string, ArrayBuffer>;
}
