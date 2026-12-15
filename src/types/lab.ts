import type { TreeStudioConfig } from './treeStudio';

export type AssetType = 'tree' | 'bush' | 'flower' | 'grass' | 'rock' | 'glb';
export type TreeSpecies = 'generic' | 'oak' | 'pine' | 'birch' | 'palm' | 'willow' | 'dead';
export type BushSpecies = 'dense' | 'flowering' | 'dry' | 'fern' | 'dead';
export type FlowerSpecies = 'daisy' | 'lavender' | 'bellflower' | 'sunburst' | 'dead';
export type GrassSpecies = 'meadow' | 'reed' | 'sedge' | 'savannah' | 'dead';
export type RockSpecies = 'boulder' | 'cliff' | 'cluster' | 'monolith';
export type PaletteId = 'forest' | 'spring' | 'autumn' | 'dry' | 'fantasy' | 'undead';
export type SeasonId = 'summer' | 'spring' | 'autumn' | 'winter' | 'undead';
export type ViewMode = 'single' | 'variants' | 'lod' | 'forest' | 'compare' | 'island' | 'glb' | 'world';

export const GENERATOR_VERSION = '7.3.0';

export type VariantStatus = 'draft' | 'favorite' | 'approved' | 'rejected';
export type PerformanceTier = 'Light' | 'Balanced' | 'Heavy';
export type VariationStrength = 'subtle' | 'balanced' | 'expressive';

export type IslandShape = 'meadow' | 'cove' | 'plateau' | 'archipelago' | 'volcanic';
export type IslandTool = 'place' | 'brush' | 'select' | 'move' | 'erase' | 'road' | 'barrier';
export type IslandQualityProfile = 'high' | 'balanced' | 'low-draw';
export type GroundTextureId =
  | 'auto'
  | 'grass'
  | 'soil'
  | 'sand'
  | 'rock'
  | 'cobble'
  | 'snow'
  | 'ash'
  | 'lava'
  | 'obsidian'
  | 'ice'
  | 'moss';
export type RoadStyleId = 'dirt' | 'cobble' | 'stone' | 'gravel' | 'boardwalk';
export type BarrierStyleId = 'wood_fence' | 'stone_wall' | 'palisade' | 'rope_post' | 'hedge' | 'iron_rail';

export interface IslandPathPoint {
  x: number;
  z: number;
}

export interface IslandRoad {
  id: string;
  name: string;
  style: RoadStyleId;
  width: number;
  curbs: boolean;
  points: IslandPathPoint[];
}

export interface IslandBarrier {
  id: string;
  name: string;
  style: BarrierStyleId;
  height: number;
  spacing: number;
  closed: boolean;
  points: IslandPathPoint[];
}

export interface GroundTextureSettings {
  surface: GroundTextureId;
  tileSize: number;
  normalStrength: number;
  roughness: number;
  mountainSnow?: boolean;
  mountainSnowHeight?: number;
}

export interface IslandPlacement {
  id: string;
  presetId: string;
  presetName: string;
  preset: AssetPreset;
  x: number;
  y: number;
  z: number;
  rotationY: number;
  scale: number;
}

export interface IslandOptimizationSettings {
  qualityProfile: IslandQualityProfile;
  foliageShadows: boolean;
  cullDistance: number;
}

export interface IslandConfig {
  seed: number;
  shape: IslandShape;
  radius: number;
  season: SeasonId;
  ground?: GroundTextureSettings;
}

export interface SavedIslandEntry {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  config: IslandConfig;
  optimization: IslandOptimizationSettings;
  placements: IslandPlacement[];
  roads?: IslandRoad[];
  barriers?: IslandBarrier[];
}

export interface IslandWorkspaceState {
  activeIslandId: string;
  islands: SavedIslandEntry[];
}

export interface IslandLayoutData {
  format: 'environment-island-layout-v7';
  savedAt: string;
  name?: string;
  config: IslandConfig;
  optimization: IslandOptimizationSettings;
  placements: IslandPlacement[];
  roads?: IslandRoad[];
  barriers?: IslandBarrier[];
}

export interface VariantLocks {
  size: boolean;
  density: boolean;
  color: boolean;
}

export interface VariationSettings {
  count: number;
  strength: VariationStrength;
  varyTrunk: boolean;
  varyRoots: boolean;
  varyBranches: boolean;
  varyCanopy: boolean;
  varyLeaves: boolean;
  varyDetails: boolean;
}

export interface BuildOptions {
  type: AssetType;
  species: TreeSpecies;
  bushSpecies?: BushSpecies;
  flowerSpecies?: FlowerSpecies;
  grassSpecies?: GrassSpecies;
  rockSpecies?: RockSpecies;
  size: number;
  density: number;
  detail: 1 | 2 | 3;
  palette: PaletteId;
  season: SeasonId;
  hueJitter: number;
  treeStudio?: TreeStudioConfig;
}

export interface VariantMetrics {
  triangles: number;
  instances: number;
  width: number;
  height: number;
  depth: number;
  perfTier: PerformanceTier;
}

export interface VariantConfig {
  index?: number;
  seed: number;
  size: number;
  density: number;
  detail: 1 | 2 | 3;
  hueJitter: number;
  status?: VariantStatus;
  treeStudio?: TreeStudioConfig;
  metrics?: VariantMetrics;
}

export interface CustomGlbAssetInfo {
  id: string;
  name: string;
  fileName: string;
  byteLength: number;
  triangles: number;
  meshes: number;
  materials: number;
  textures: number;
  animations: string[];
  width: number;
  height: number;
  depth: number;
  defaultScale: number;
  savedAt: string;
}

export interface AssetPreset {
  format: 'environment-asset-recipe-v7';
  generatorVersion: string;
  renderStrategy: string;
  type: AssetType;
  species: TreeSpecies;
  bushSpecies?: BushSpecies;
  flowerSpecies?: FlowerSpecies;
  grassSpecies?: GrassSpecies;
  rockSpecies?: RockSpecies;
  customGlbId?: string;
  customGlbName?: string;
  customGlbScale?: number;
  seed: number;
  variantSeeds: number[];
  size: number;
  density: number;
  detail: 1 | 2 | 3;
  hueJitter: number;
  palette: PaletteId;
  season: SeasonId;
  locks: VariantLocks;
  treeStudio?: TreeStudioConfig;
  createdAt?: string;
}

export interface SavedPresetEntry {
  id: string;
  name: string;
  savedAt: string;
  preset: AssetPreset;
}

export interface BuildMetrics {
  visibleInstances: number;
  geometryObjects: number;
  visibleTriangles: number;
  fps: number;
  drawCalls: number;
  gpuGeometries: number;
  gpuTextures: number;
  modeLabel: string;
  statusLabel: string;
}

export interface VerificationItem {
  id: string;
  label: string;
  passed: boolean;
  summary: string;
}

export interface VerificationReport {
  ranAt: string;
  allPassed: boolean;
  items: VerificationItem[];
}
