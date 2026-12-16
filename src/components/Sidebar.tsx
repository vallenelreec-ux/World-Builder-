import React, { useRef, useState } from 'react';
import { formatCount } from '../core/GeometryUtils';
import { GENERATOR_VERSION } from '../types/lab';
import type {
  AssetPreset,
  AssetType,
  BarrierStyleId,
  BuildMetrics,
  BushSpecies,
  CustomGlbAssetInfo,
  FlowerSpecies,
  GrassSpecies,
  IslandBarrier,
  IslandConfig,
  IslandOptimizationSettings,
  IslandPathPoint,
  IslandPlacement,
  IslandRoad,
  IslandTool,
  PaletteId,
  RoadStyleId,
  RockSpecies,
  SavedIslandEntry,
  SavedPresetEntry,
  SeasonId,
  TreeSpecies,
  VariantConfig,
  VariantLocks,
  VariantStatus,
  VariationSettings,
  VerificationReport,
} from '../types/lab';
import type {
  TreeSectionLocks,
  TreeStudioConfig,
  TreeStudioSection,
} from '../types/treeStudio';
import type { ScatterDensityPreset } from '../engine/IslandScatter';
import type {
  BiomeDefinition,
  BiomePresetId,
  CoastStyleId,
  LakeDefinition,
  RiverDefinition,
  TerrainResolution,
  WorldProject,
  WorldProjectSummary,
  WorldSaveStatus,
} from '../types/world';
import type { SculptBrushSettings } from '../terrain/SculptEngine';
import type { SculptProtectionOptions } from '../terrain/SculptProtectionGuard';
import type { RoadBarrierSyncReport } from '../engine/RoadBarrierAdapter';
import type { NatureBrushSettings, NatureOperationReport } from '../nature/NaturePainter';
import type { ChunkInstancerStats } from '../engine/ChunkInstancer';
import type { ObjectTransformSettings } from '../scene/ObjectTransformController';
import { GlbViewerPanel } from './GlbViewerPanel';
import { IslandBuilderPanel } from './IslandBuilderPanel';
import { TreeStudioPanel, type CompareSnapshotInfo } from './TreeStudioPanel';
import { CharactersStudioPanel } from './CharactersStudioPanel';
import { VariationStudioPanel } from './VariationStudioPanel';
import { WorldInspector, type WorldInspectorSectionId } from './world/WorldInspector';
import type { WorldCameraPreset, WorldInteractionMode } from './world/WorldToolbar';

export type SidebarTabId =
  | 'studio'
  | 'oak'
  | 'variants'
  | 'glb'
  | 'characters'
  | 'foundation'
  | 'island'
  | 'world';

interface SidebarProps {
  assetType: AssetType;
  species: TreeSpecies;
  bushSpecies: BushSpecies;
  flowerSpecies: FlowerSpecies;
  grassSpecies: GrassSpecies;
  rockSpecies: RockSpecies;
  size: number;
  density: number;
  detail: 1 | 2 | 3;
  seed: number;
  palette: PaletteId;
  season: SeasonId;
  variantCount: 5 | 20 | 50;
  forestCount: 25 | 100 | 300;
  locks: VariantLocks;
  wind: boolean;
  hasSelectedVariant: boolean;
  selectedVariantSeed: number | null;
  isForestMode: boolean;
  isCompareMode: boolean;
  isExporting: boolean;
  isVerifying: boolean;
  metrics: BuildMetrics;
  savedPresets: SavedPresetEntry[];
  verificationReport: VerificationReport | null;
  oakStudio: TreeStudioConfig;
  oakSectionLocks: TreeSectionLocks;
  canUndoOak: boolean;
  canRedoOak: boolean;
  pinnedBaseline: CompareSnapshotInfo | null;
  variationSettings: VariationSettings;
  variantsList: VariantConfig[];
  selectedVariantIdx: number;
  variantStatusFilter: VariantStatus | 'all';
  turntableSpin: boolean;
  onChangeAssetType: (t: AssetType) => void;
  onChangeSpecies: (s: TreeSpecies) => void;
  onChangeBushSpecies: (s: BushSpecies) => void;
  onChangeFlowerSpecies: (s: FlowerSpecies) => void;
  onChangeGrassSpecies: (s: GrassSpecies) => void;
  onChangeRockSpecies: (s: RockSpecies) => void;
  onChangeSize: (v: number) => void;
  onChangeDensity: (v: number) => void;
  onChangeDetail: (v: 1 | 2 | 3) => void;
  onChangeSeed: (v: number) => void;
  onRandomSeed: () => void;
  onSurpriseMe: () => void;
  onChangePalette: (p: PaletteId) => void;
  onChangeSeason: (s: SeasonId) => void;
  onChangeVariantCount: (n: 5 | 20 | 50) => void;
  onChangeForestCount: (n: 25 | 100 | 300) => void;
  onChangeLocks: (locks: VariantLocks) => void;
  onGenerateSingle: () => void;
  onGenerateVariants: () => void;
  onOpenSelected: () => void;
  onRandomizeSelected: () => void;
  onLodPreview: () => void;
  onForestTest: () => void;
  onToggleWind: () => void;
  onResetView: () => void;
  onExportGlb: () => void;
  onExportLodZip: () => void;
  onExportPresetJson: () => void;
  onExportSeedsJson: () => void;
  onSaveLocalPreset: (name: string) => void;
  onLoadLocalPreset: (entry: SavedPresetEntry) => void;
  onDeleteLocalPreset: (id: string) => void;
  onImportPresetFile: (file: File) => void;
  onRunVerification: () => void;
  onUpdateOakStudio: (next: TreeStudioConfig, lightingOnly?: boolean) => void;
  onToggleOakLock: (section: TreeStudioSection) => void;
  onResetOakSection: (section: TreeStudioSection) => void;
  onRandomizeOakSection: (section: TreeStudioSection) => void;
  onRandomizeUnlockedOak: () => void;
  onResetOakAll: () => void;
  onUndoOak: () => void;
  onRedoOak: () => void;
  onPinBaseline: () => void;
  onToggleCompare: () => void;
  onClearBaseline: () => void;
  onChangeVariationSettings: (next: VariationSettings) => void;
  onSelectAndFocusVariant: (idx: number) => void;
  onSetVariantStatus: (idx: number, status: VariantStatus) => void;
  onFilterVariantStatus: (filter: VariantStatus | 'all') => void;
  onToggleTurntableSpin: () => void;
  onCompareVariantLineup: (indices: number[]) => void;
  onBackToVariantGrid: () => void;
  onSaveVariantToPresets: (cfg: VariantConfig) => void;
  onSaveApprovedToPresets: () => void;
  activeTab: SidebarTabId;
  onChangeTab: (tab: SidebarTabId) => void;
  islands: SavedIslandEntry[];
  activeIslandId: string;
  activeIslandName: string;
  islandActivePresetId: string | null;
  islandConfig: IslandConfig;
  islandOptimization: IslandOptimizationSettings;
  islandPlacements: IslandPlacement[];
  selectedIslandPlacement: IslandPlacement | null;
  islandTool: IslandTool;
  islandBrushRadius: number;
  islandBrushDensity: number;
  islandBrushMixAll: boolean;
  islandScatterDensity: ScatterDensityPreset;
  islandPlaceScale: number;
  islandRandomYaw: boolean;
  islandRandomScaleJitter: boolean;
  canUndoIsland: boolean;
  onSelectIsland: (id: string) => void;
  onCreateRandomIsland: () => void;
  onDuplicateIsland: () => void;
  onDeleteIsland: (id: string) => void;
  onRenameIsland: (name: string) => void;
  onSelectIslandPreset: (id: string) => void;
  onSaveCurrentToLibrary: () => void;
  onAddStarterAssets: () => void;
  onChangeIslandTool: (tool: IslandTool) => void;
  onChangeIslandBrushRadius: (v: number) => void;
  onChangeIslandBrushDensity: (v: number) => void;
  onToggleIslandBrushMixAll: () => void;
  onChangeIslandScatterDensity: (d: ScatterDensityPreset) => void;
  onAutoPopulateIsland: () => void;
  onChangeIslandPlaceScale: (v: number) => void;
  onToggleIslandRandomYaw: () => void;
  onToggleIslandRandomScaleJitter: () => void;
  onChangeIslandConfig: (next: IslandConfig) => void;
  onRandomizeIslandSeed: () => void;
  onChangeIslandOptimization: (next: IslandOptimizationSettings) => void;
  onUpdateSelectedIslandPlacement: (patch: { rotationY?: number; scale?: number }) => void;
  onDuplicateSelectedIslandPlacement: () => void;
  onDeleteSelectedIslandPlacement: () => void;
  onUndoIslandPlacement: () => void;
  onClearIsland: () => void;
  onExportIslandJson: () => void;
  onImportIslandJson: (file: File) => void;
  customGlbs: CustomGlbAssetInfo[];
  activeGlbId: string | null;
  glbScale: number;
  glbClipIndex: number;
  glbAnimPlaying: boolean;
  glbWireframe: boolean;
  glbShowBounds: boolean;
  glbShowSkeleton?: boolean;
  glbPlaybackSpeed?: number;
  glbLoopMode?: 'repeat' | 'once';
  glbCrossfadeSec?: number;
  getGlbAnimationProgress?: () => { time: number; duration: number };
  onImportGlbFiles: (files: FileList | File[]) => void;
  onSelectGlb: (id: string) => void;
  onDeleteGlb: (id: string) => void;
  onRenameGlb: (id: string, name: string) => void;
  onChangeGlbScale: (scale: number) => void;
  onChangeGlbClipIndex: (idx: number) => void;
  onToggleGlbPlay: () => void;
  onToggleGlbWireframe: () => void;
  onToggleGlbBounds: () => void;
  onToggleGlbSkeleton?: () => void;
  onChangeGlbSpeed?: (speed: number) => void;
  onChangeGlbLoopMode?: (mode: 'repeat' | 'once') => void;
  onChangeGlbCrossfade?: (sec: number) => void;
  onSeekGlbTime?: (timeSec: number) => void;
  onPlayGlbExternalClip?: (clip: import('three').AnimationClip) => void;
  onUpdateGlbColliderPreview?: (visible: boolean, radius: number, height: number) => void;
  onPlaceCharacterInWorld?: (glbId: string) => void;
  onSaveGlbToLibrary: (placeOnIsland: boolean) => void;
  islandRoads: IslandRoad[];
  islandBarriers: IslandBarrier[];
  islandDraftPoints: IslandPathPoint[];
  islandRoadStyle: RoadStyleId;
  islandRoadWidth: number;
  islandRoadCurbs: boolean;
  islandBarrierStyle: BarrierStyleId;
  islandBarrierHeight: number;
  islandBarrierSpacing: number;
  islandBarrierClosed: boolean;
  onChangeIslandRoadStyle: (style: RoadStyleId) => void;
  onChangeIslandRoadWidth: (w: number) => void;
  onToggleIslandRoadCurbs: () => void;
  onChangeIslandBarrierStyle: (style: BarrierStyleId) => void;
  onChangeIslandBarrierHeight: (h: number) => void;
  onChangeIslandBarrierSpacing: (s: number) => void;
  onToggleIslandBarrierClosed: () => void;
  onUndoIslandDraftPoint: () => void;
  onClearIslandDraft: () => void;
  onCommitIslandDraft: () => void;
  onDeleteIslandRoad: (id: string) => void;
  onDeleteIslandBarrier: (id: string) => void;
  worldProject: WorldProject;
  worldSaveStatus: WorldSaveStatus;
  worldIsDirty: boolean;
  savedWorldProjects: WorldProjectSummary[];
  worldInteractionMode: WorldInteractionMode;
  worldCameraPreset: WorldCameraPreset;
  worldBrush: SculptBrushSettings;
  worldProtection: SculptProtectionOptions;
  worldModifiedDeltaVertices: number;
  canUndoWorld: boolean;
  canRedoWorld: boolean;
  worldWaterDrawMode: 'river' | 'lake' | null;
  worldWaterDraftPoints: IslandPathPoint[];
  onChangeWorldInteractionMode: (mode: WorldInteractionMode) => void;
  onSelectWorldCameraPreset: (preset: WorldCameraPreset) => void;
  onChangeWorldBrush: (next: SculptBrushSettings) => void;
  onChangeWorldProtection: (next: SculptProtectionOptions) => void;
  onUndoWorld: () => void;
  onRedoWorld: () => void;
  onOpenNewWorldWizard: () => void;
  onOpenIslandShapeEditor2D: () => void;
  onOpenWorldExportDialog: () => void;
  onChangeWorldResolution: (res: TerrainResolution) => void;
  onChangeWorldGroundSettings?: (next: import('../types/lab').GroundTextureSettings) => void;
  onSaveWorldNow: () => void;
  onMigrateActiveV7ToWorld: () => void;
  onToggleWorldLayerVisible: (layerId: string, visible: boolean) => void;
  onToggleWorldLayerLocked: (layerId: string, locked: boolean) => void;
  onSetWorldWaterDrawMode: (mode: 'river' | 'lake' | null) => void;
  onUndoWorldWaterDraftPoint: () => void;
  onClearWorldWaterDraft: () => void;
  onCommitWorldWaterDraft: () => void;
  onAddQuickSampleRiver: () => void;
  onAddQuickSampleLake: (kind: 'mountain' | 'coastal') => void;
  onUpdateWorldRiver: (riverId: string, patch: Partial<RiverDefinition>) => void;
  onDeleteWorldRiver: (riverId: string) => void;
  onUpdateWorldLake: (lakeId: string, patch: Partial<LakeDefinition>) => void;
  onDeleteWorldLake: (lakeId: string) => void;
  onChangeWorldSeaLevel: (seaLevel: number) => void;
  onUpdatePrimaryWorldIslandCoast: (patch: {
    coastStyle?: CoastStyleId;
    beachWidth?: number;
    shoreWidth?: number;
    coastSlope?: number;
  }) => void;
  worldInfraDrawMode: 'road' | 'barrier' | null;
  worldInfraDraftPoints: IslandPathPoint[];
  worldRoadStyle: RoadStyleId;
  worldRoadWidth: number;
  worldRoadCurbs: boolean;
  worldBarrierStyle: BarrierStyleId;
  worldBarrierHeight: number;
  worldBarrierSpacing: number;
  worldBarrierClosed: boolean;
  worldBridgeOverWater: boolean;
  worldInfraReport: RoadBarrierSyncReport | null;
  worldInspectorSection?: WorldInspectorSectionId;
  onChangeWorldInspectorSection?: (section: WorldInspectorSectionId) => void;
  onSetWorldInfraDrawMode: (mode: 'road' | 'barrier' | null) => void;
  onChangeWorldRoadStyle: (style: RoadStyleId) => void;
  onChangeWorldRoadWidth: (width: number) => void;
  onToggleWorldRoadCurbs: () => void;
  onChangeWorldBarrierStyle: (style: BarrierStyleId) => void;
  onChangeWorldBarrierHeight: (height: number) => void;
  onChangeWorldBarrierSpacing: (spacing: number) => void;
  onToggleWorldBarrierClosed: () => void;
  onUndoWorldInfraDraftPoint: () => void;
  onClearWorldInfraDraft: () => void;
  onCommitWorldInfraDraft: () => void;
  onToggleWorldBridgeOverWater: (enabled: boolean) => void;
  onAddQuickSampleWorldRoad: () => void;
  onAddQuickSampleWorldBarrier: () => void;
  onUpdateWorldRoad: (roadId: string, patch: Partial<IslandRoad>) => void;
  onDeleteWorldRoad: (roadId: string) => void;
  onGradeTerrainAlongWorldRoad: (roadId: string) => void;
  onUpdateWorldBarrier: (barrierId: string, patch: Partial<IslandBarrier>) => void;
  onDeleteWorldBarrier: (barrierId: string) => void;
  worldBiomeDrawMode: 'polygon' | 'brush' | null;
  worldBiomeDraftPoints: IslandPathPoint[];
  worldBiomeActivePreset: BiomePresetId;
  worldBiomeBrushRadius: number;
  worldSelectedBiomeId: string | null;
  worldShowBiomeOutlines: boolean;
  onSelectWorldBiome: (biomeId: string | null) => void;
  onChangeWorldBiomePreset: (preset: BiomePresetId) => void;
  onSetWorldBiomeDrawMode: (mode: 'polygon' | 'brush' | null) => void;
  onChangeWorldBiomeBrushRadius: (radius: number) => void;
  onUndoWorldBiomeDraftPoint: () => void;
  onClearWorldBiomeDraft: () => void;
  onCommitWorldBiomeDraft: () => void;
  onToggleWorldShowBiomeOutlines: (show: boolean) => void;
  onAddWorldSampleBiomes: () => void;
  onUpdateWorldBiome: (biomeId: string, patch: Partial<BiomeDefinition>) => void;
  onDuplicateWorldBiome: (biomeId: string) => void;
  onSplitWorldBiome: (biomeId: string) => void;
  onMergeWorldBiomes: (primaryId: string, secondaryId: string) => void;
  onDeleteWorldBiome: (biomeId: string) => void;
  worldNatureMode: 'paint' | 'erase' | 'replace' | null;
  worldNatureBrush: NatureBrushSettings;
  worldNatureScatterDensity: ScatterDensityPreset;
  worldNatureLastReport: NatureOperationReport | null;
  onSetWorldNatureMode: (mode: 'paint' | 'erase' | 'replace' | null) => void;
  onChangeWorldNatureBrush: (next: NatureBrushSettings) => void;
  onChangeWorldNatureScatterDensity: (density: ScatterDensityPreset) => void;
  onScatterWorldNature: () => void;
  onClearWorldNature: () => void;
  worldObjectMode: 'place' | 'select' | 'move' | null;
  worldObjectActiveTemplateId: string;
  worldObjectKind: 'building' | 'prop';
  worldObjectTransformSettings: ObjectTransformSettings;
  worldSelectedPlacementIds: string[];
  worldOptimization: IslandOptimizationSettings;
  worldInstancerStats: ChunkInstancerStats | null;
  onSetWorldObjectMode: (mode: 'place' | 'select' | 'move' | null) => void;
  onChangeWorldObjectTemplate: (templateId: string, inferredKind?: 'building' | 'prop') => void;
  onChangeWorldObjectKind: (kind: 'building' | 'prop') => void;
  onChangeWorldObjectTransformSettings: (next: ObjectTransformSettings) => void;
  onChangeWorldOptimization: (next: IslandOptimizationSettings) => void;
  onSelectWorldPlacementIds: (ids: string[]) => void;
  onTransformSelectedWorldPlacements: (params: {
    deltaYawDeg?: number;
    scale?: number;
    footprintRadius?: number;
    kind?: 'building' | 'prop';
    locked?: boolean;
  }) => void;
  onAlignSelectedWorldPlacementsToGround: () => void;
  onDuplicateSelectedWorldPlacements: () => void;
  onDeleteSelectedWorldPlacements: () => void;
  onClearWorldObjects: () => void;
  /** V9 shell: hide the internal tab strip (the shell Workspace Bar owns switching). */
  hideTabStrip?: boolean;
  /** V9 shell: render as a dock-embedded panel without the legacy page-level layout classes. */
  embedded?: boolean;
}

const PALETTE_SWATCHES: Array<{ id: PaletteId; label: string; hex: string }> = [
  { id: 'forest', label: 'Forest', hex: '#568c42' },
  { id: 'spring', label: 'Spring', hex: '#91bd55' },
  { id: 'autumn', label: 'Autumn', hex: '#c87532' },
  { id: 'dry', label: 'Dry', hex: '#a99a56' },
  { id: 'fantasy', label: 'Fantasy', hex: '#6f9db5' },
  { id: 'undead', label: 'Undead', hex: '#5f5b6b' },
];

const ASSET_BUTTONS: Array<{ id: AssetType; label: string }> = [
  { id: 'tree', label: 'Tree' },
  { id: 'bush', label: 'Bush' },
  { id: 'flower', label: 'Flower' },
  { id: 'grass', label: 'Grass clump' },
  { id: 'rock', label: 'Rock / Prop' },
];

function formatPresetTypeLabel(p: AssetPreset): string {
  if (p.type === 'glb') return `GLB · ${(p.customGlbScale ?? 1).toFixed(2)}×`;
  if (p.type === 'tree') return `${p.species} tree`;
  if (p.type === 'bush') return `${p.bushSpecies || 'dense'} bush`;
  if (p.type === 'flower') return `${p.flowerSpecies || 'daisy'} flower`;
  if (p.type === 'rock') return `${p.rockSpecies || 'boulder'} rock`;
  return `${p.grassSpecies || 'meadow'} grass`;
}

export const Sidebar: React.FC<SidebarProps> = (props) => {
  const [presetName, setPresetName] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isOakSelected = props.assetType === 'tree' && props.species === 'oak';
  const effectiveTab: SidebarTabId = props.activeTab === 'oak' && !isOakSelected ? 'studio' : props.activeTab;

  const btnBase =
    'rounded-[9px] border border-[#34443a] bg-[#202d25] px-2.5 py-2 text-[13px] font-medium text-[#edf4e9] transition-colors hover:border-[#4e6656] focus-visible:outline-2 focus-visible:outline-[#a8d47b] disabled:opacity-45 disabled:cursor-wait cursor-pointer whitespace-nowrap';
  const btnPrimary =
    'rounded-[9px] border border-[#a8d47b] bg-[#a8d47b] px-2.5 py-2 text-[13px] font-bold text-[#142012] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-45 disabled:cursor-wait cursor-pointer whitespace-nowrap';
  const inputBase =
    'w-full rounded-[8px] border border-[#34443a] bg-[#101913] px-2.5 py-2 text-[13px] text-[#edf4e9] focus-visible:outline-2 focus-visible:outline-[#a8d47b]';

  return (
    <aside
      className={
        props.embedded
          ? 'flex h-full min-h-0 w-full flex-col overflow-y-auto bg-[#18231d] p-3.5'
          : 'flex flex-col overflow-y-auto border-r border-[#34443a] bg-[#18231d] p-4 max-md:order-2 max-md:row-start-2 max-md:max-h-[48dvh] max-md:border-r-0 max-md:border-t max-md:p-3.5'
      }
    >
      {!props.hideTabStrip && (
        <>
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h1 className="m-0 text-[18px] font-bold tracking-tight text-[#edf4e9]">
              Environment Asset Lab <span className="text-[#a8d47b]">V7</span>
            </h1>
            <span className="font-mono-nums text-[11px] text-[#a7b7a7]">v{GENERATOR_VERSION}</span>
          </div>
          <p className="mb-3 text-[12px] text-[#a7b7a7]">
            Procedural nature assets · deterministic studio
          </p>
        </>
      )}

      {!props.hideTabStrip && (
        <div
          className={`mb-4 grid gap-1 rounded-[10px] border border-[#34443a] bg-[#101913] p-1 ${
            isOakSelected ? 'grid-cols-7' : 'grid-cols-6'
          }`}
        >
        <button
          type="button"
          onClick={() => props.onChangeTab('studio')}
          className={`rounded-[7px] py-1.5 text-[10.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            effectiveTab === 'studio'
              ? 'bg-[#2c3c2c] text-[#e8ffd4]'
              : 'text-[#a7b7a7] hover:text-[#edf4e9]'
          }`}
        >
          Studio
        </button>
        {isOakSelected && (
          <button
            type="button"
            onClick={() => props.onChangeTab('oak')}
            className={`rounded-[7px] py-1.5 text-[10.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              effectiveTab === 'oak'
                ? 'bg-[#2c3c2c] text-[#e8ffd4]'
                : 'text-[#a7b7a7] hover:text-[#edf4e9]'
            }`}
          >
            Oak
          </button>
        )}
        <button
          type="button"
          onClick={() => props.onChangeTab('variants')}
          className={`rounded-[7px] py-1.5 text-[10.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            effectiveTab === 'variants'
              ? 'bg-[#2c3c2c] text-[#e8ffd4]'
              : 'text-[#a7b7a7] hover:text-[#edf4e9]'
          }`}
        >
          Vars
        </button>
        <button
          type="button"
          onClick={() => props.onChangeTab('glb')}
          className={`rounded-[7px] py-1.5 text-[10.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            effectiveTab === 'glb'
              ? 'bg-[#2c3c2c] text-[#e8ffd4]'
              : 'text-[#a7b7a7] hover:text-[#edf4e9]'
          }`}
        >
          GLB
        </button>
        <button
          type="button"
          onClick={() => props.onChangeTab('foundation')}
          className={`rounded-[7px] py-1.5 text-[10.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            effectiveTab === 'foundation'
              ? 'bg-[#2c3c2c] text-[#e8ffd4]'
              : 'text-[#a7b7a7] hover:text-[#edf4e9]'
          }`}
        >
          Lib
        </button>
        <button
          type="button"
          onClick={() => props.onChangeTab('island')}
          className={`rounded-[7px] py-1.5 text-[10.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            effectiveTab === 'island'
              ? 'bg-[#2c3c2c] text-[#e8ffd4]'
              : 'text-[#a7b7a7] hover:text-[#edf4e9]'
          }`}
        >
          Island
        </button>
        <button
          type="button"
          onClick={() => props.onChangeTab('world')}
          className={`rounded-[7px] py-1.5 text-[10.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            effectiveTab === 'world'
              ? 'bg-[#2c3c2c] text-[#e8ffd4]'
              : 'text-[#a7b7a7] hover:text-[#edf4e9]'
          }`}
        >
          World
        </button>
        </div>
      )}

      {props.hideTabStrip &&
        (effectiveTab === 'studio' ||
          effectiveTab === 'oak' ||
          effectiveTab === 'variants' ||
          effectiveTab === 'glb' ||
          effectiveTab === 'characters') && (
          <div
            className={`mb-3 grid gap-1 rounded-[8px] border border-[#2c3b31] bg-[#101913] p-1 ${
              isOakSelected ? 'grid-cols-5' : 'grid-cols-4'
            }`}
            role="tablist"
            aria-label="Asset Lab tools"
          >
            {(
              [
                ['studio', 'Gen'],
                ...(isOakSelected ? ([['oak', 'Oak']] as const) : []),
                ['variants', 'Vars'],
                ['glb', 'GLB'],
                ['characters', 'Chars'],
              ] as const
            ).map(([tabId, label]) => (
              <button
                key={tabId}
                type="button"
                role="tab"
                aria-selected={effectiveTab === tabId}
                onClick={() => props.onChangeTab(tabId)}
                className={`rounded-[6px] py-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  effectiveTab === tabId
                    ? 'bg-[#2c3c2c] text-[#e8ffd4]'
                    : 'text-[#9fb2a3] hover:text-[#edf4e9]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

      {effectiveTab === 'studio' ? (
        <div>
          <div className="mb-2 mt-1 flex items-center justify-between gap-2">
            <h2 className="text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
              Asset type
            </h2>
            <button
              type="button"
              onClick={props.onSurpriseMe}
              className="rounded-[7px] border border-[#4a634b] bg-[#213022] px-2 py-0.5 text-[11px] font-semibold text-[#cbe9a7] hover:border-[#a8d47b] cursor-pointer whitespace-nowrap"
            >
              Surprise Me
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {ASSET_BUTTONS.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => props.onChangeAssetType(b.id)}
                className={`min-h-[40px] rounded-[9px] border px-2.5 py-2 text-[13px] font-medium transition-colors cursor-pointer ${
                  b.id === 'rock' ? 'col-span-2' : ''
                } ${
                  props.assetType === b.id
                    ? 'border-[#a8d47b] bg-[#2c3c2c] text-[#e8ffd4]'
                    : 'border-[#34443a] bg-[#202d25] text-[#edf4e9] hover:border-[#4e6656]'
                }`}
              >
                {b.label}
              </button>
            ))}
          </div>

          <h2 className="mb-2 mt-5 text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
            Shape controls
          </h2>

          {props.assetType === 'tree' && (
            <div className="my-2.5">
              <label className="mb-1 flex justify-between text-[12px] text-[#d9e5d5]">
                <span>Tree species</span>
              </label>
              <select
                value={props.species}
                onChange={(e) => props.onChangeSpecies(e.target.value as TreeSpecies)}
                className={inputBase}
              >
                <option value="generic">Generic</option>
                <option value="oak">Oak (Studio Ready)</option>
                <option value="pine">Pine</option>
                <option value="birch">Birch</option>
                <option value="palm">Palm</option>
                <option value="willow">Willow</option>
                <option value="dead">Dead / Undead Tree</option>
              </select>
              {isOakSelected && (
                <button
                  type="button"
                  onClick={() => props.onChangeTab('oak')}
                  className="mt-1.5 w-full rounded-[8px] border border-[#4a634b] bg-[#213022] px-2.5 py-1.5 text-[11.5px] font-semibold text-[#cbe9a7] transition-colors hover:border-[#a8d47b] cursor-pointer"
                >
                  Customize in 8-Section Oak Studio →
                </button>
              )}
            </div>
          )}

          {props.assetType === 'bush' && (
            <div className="my-2.5">
              <label className="mb-1 flex justify-between text-[12px] text-[#d9e5d5]">
                <span>Bush type (5 species)</span>
              </label>
              <select
                value={props.bushSpecies}
                onChange={(e) => props.onChangeBushSpecies(e.target.value as BushSpecies)}
                className={inputBase}
              >
                <option value="dense">Dense Shrub</option>
                <option value="flowering">Flowering Bush</option>
                <option value="dry">Dry Briar</option>
                <option value="fern">Wild Fern Bush</option>
                <option value="dead">Dead Thorn Bramble</option>
              </select>
            </div>
          )}

          {props.assetType === 'flower' && (
            <div className="my-2.5">
              <label className="mb-1 flex justify-between text-[12px] text-[#d9e5d5]">
                <span>Flower type (5 species)</span>
              </label>
              <select
                value={props.flowerSpecies}
                onChange={(e) => props.onChangeFlowerSpecies(e.target.value as FlowerSpecies)}
                className={inputBase}
              >
                <option value="daisy">Meadow Daisy</option>
                <option value="lavender">Lavender Spire</option>
                <option value="bellflower">Bellflower Cup</option>
                <option value="sunburst">Sunburst Poppy</option>
                <option value="dead">Withered Bone Bloom</option>
              </select>
            </div>
          )}

          {props.assetType === 'grass' && (
            <div className="my-2.5">
              <label className="mb-1 flex justify-between text-[12px] text-[#d9e5d5]">
                <span>Grass type (5 species)</span>
              </label>
              <select
                value={props.grassSpecies}
                onChange={(e) => props.onChangeGrassSpecies(e.target.value as GrassSpecies)}
                className={inputBase}
              >
                <option value="meadow">Meadow Clump</option>
                <option value="reed">Tall Reed / Wheat</option>
                <option value="sedge">Broad Sedge</option>
                <option value="savannah">Dry Savannah Tuft</option>
                <option value="dead">Dead Withered Stalks</option>
              </select>
            </div>
          )}

          {props.assetType === 'rock' && (
            <div className="my-2.5">
              <label className="mb-1 flex justify-between text-[12px] text-[#d9e5d5]">
                <span>Rock / prop type (4 species)</span>
              </label>
              <select
                value={props.rockSpecies}
                onChange={(e) => props.onChangeRockSpecies(e.target.value as RockSpecies)}
                className={inputBase}
              >
                <option value="boulder">Mossy Boulder</option>
                <option value="cliff">Jagged Cliff Crag</option>
                <option value="cluster">River Stone Cluster</option>
                <option value="monolith">Ancient Monolith / Gravestone</option>
              </select>
            </div>
          )}

          <div className="my-2.5">
            <label className="mb-1 flex justify-between text-[12px] text-[#d9e5d5]">
              <span>Overall size</span>
              <span className="font-mono-nums font-semibold text-[#a8d47b]">
                {props.size.toFixed(2)}
              </span>
            </label>
            <input
              type="range"
              min={0.5}
              max={2}
              step={0.05}
              value={props.size}
              onChange={(e) => props.onChangeSize(Number(e.target.value))}
              className="w-full"
            />
          </div>

          <div className="my-2.5">
            <label className="mb-1 flex justify-between text-[12px] text-[#d9e5d5]">
              <span>Branch / leaf density</span>
              <span className="font-mono-nums font-semibold text-[#a8d47b]">{props.density}</span>
            </label>
            <input
              type="range"
              min={15}
              max={100}
              step={1}
              value={props.density}
              onChange={(e) => props.onChangeDensity(Number(e.target.value))}
              className="w-full"
            />
          </div>

          <div className="my-2.5">
            <label className="mb-1 flex justify-between text-[12px] text-[#d9e5d5]">
              <span>Geometry detail</span>
              <span className="font-mono-nums font-semibold text-[#a8d47b]">{props.detail}</span>
            </label>
            <input
              type="range"
              min={1}
              max={3}
              step={1}
              value={props.detail}
              onChange={(e) => props.onChangeDetail(Number(e.target.value) as 1 | 2 | 3)}
              className="w-full"
            />
          </div>

          <div className="my-2.5">
            <label className="mb-1 block text-[12px] text-[#d9e5d5]">Seed</label>
            <div className="flex gap-2">
              <input
                type="number"
                step={1}
                value={props.seed}
                onChange={(e) => props.onChangeSeed(parseInt(e.target.value, 10) || 0)}
                className={`${inputBase} flex-1 font-mono-nums`}
              />
              <button type="button" onClick={props.onRandomSeed} className={`${btnBase} shrink-0`}>
                Random seed
              </button>
            </div>
          </div>

          <h2 className="mb-2 mt-5 text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
            Appearance
          </h2>

          <div className="my-2.5">
            <label className="mb-1.5 block text-[12px] text-[#d9e5d5]">Leaf palette</label>
            <div className="flex flex-wrap gap-2">
              {PALETTE_SWATCHES.map((sw) => (
                <button
                  key={sw.id}
                  type="button"
                  title={sw.label}
                  aria-label={sw.label}
                  onClick={() => props.onChangePalette(sw.id)}
                  style={{ backgroundColor: sw.hex }}
                  className={`h-[27px] w-[27px] rounded-full border-2 border-[#657565] p-0 cursor-pointer ${
                    props.palette === sw.id ? 'outline-2 outline-offset-2 outline-[#a8d47b]' : ''
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="my-2.5">
            <label className="mb-1 block text-[12px] text-[#d9e5d5]">Seasonal look</label>
            <select
              value={props.season}
              onChange={(e) => props.onChangeSeason(e.target.value as SeasonId)}
              className={inputBase}
            >
              <option value="summer">Summer</option>
              <option value="spring">Spring</option>
              <option value="autumn">Autumn</option>
              <option value="winter">Winter (tree silhouette)</option>
              <option value="undead">Undead / Blighted</option>
            </select>
          </div>

          <div className="mt-3.5 grid grid-cols-2 gap-2">
            <button type="button" onClick={props.onGenerateSingle} className={btnPrimary}>
              Generate asset
            </button>
            <button type="button" onClick={props.onGenerateVariants} className={btnBase}>
              Generate variants
            </button>
          </div>

          <div className="my-2.5">
            <label className="mb-1 block text-[12px] text-[#d9e5d5]">Variants count</label>
            <select
              value={props.variantCount}
              onChange={(e) => props.onChangeVariantCount(Number(e.target.value) as 5 | 20 | 50)}
              className={inputBase}
            >
              <option value={5}>5</option>
              <option value={20}>20</option>
              <option value={50}>50</option>
            </select>
          </div>

          <div className="my-2.5">
            <label className="mb-1 block text-[12px] text-[#d9e5d5]">
              Lock (keep fixed across variants)
            </label>
            <div className="flex gap-3 text-[12px] text-[#d9e5d5]">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={props.locks.size}
                  onChange={(e) => props.onChangeLocks({ ...props.locks, size: e.target.checked })}
                />
                Size
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={props.locks.density}
                  onChange={(e) => props.onChangeLocks({ ...props.locks, density: e.target.checked })}
                />
                Density
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={props.locks.color}
                  onChange={(e) => props.onChangeLocks({ ...props.locks, color: e.target.checked })}
                />
                Color
              </label>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={props.onOpenSelected} className={btnBase}>
              Open selected
            </button>
            <button type="button" onClick={props.onRandomizeSelected} className={btnBase}>
              Randomize selected
            </button>
          </div>

          <div className="mt-2 grid grid-cols-2 gap-2">
            <button type="button" onClick={props.onLodPreview} className={btnBase}>
              LOD preview (3)
            </button>
            <button type="button" onClick={props.onForestTest} className={btnBase}>
              Forest test
            </button>
          </div>

          <div className="my-2.5">
            <label className="mb-1 block text-[12px] text-[#d9e5d5]">
              Forest test size (assets)
            </label>
            <select
              value={props.forestCount}
              onChange={(e) => props.onChangeForestCount(Number(e.target.value) as 25 | 100 | 300)}
              className={inputBase}
            >
              <option value={25}>25</option>
              <option value={100}>100</option>
              <option value={300}>300</option>
            </select>
          </div>

          <div className="mt-2 grid grid-cols-2 gap-2">
            <button type="button" onClick={props.onToggleWind} className={btnBase}>
              Wind: {props.wind ? 'ON' : 'OFF'}
            </button>
            <button type="button" onClick={props.onResetView} className={btnBase}>
              Reset view
            </button>
          </div>

          <h2 className="mb-2 mt-5 text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
            Build information
          </h2>
          <div className="text-[12px]">
            <div className="flex justify-between border-t border-[#34443a] py-1.5">
              <span>Visible instances</span>
              <span className="font-mono-nums font-semibold text-[#a8d47b]">
                {props.metrics.visibleInstances.toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between border-t border-[#34443a] py-1.5">
              <span>Geometry objects</span>
              <span className="font-mono-nums font-semibold text-[#a8d47b]">
                {props.metrics.geometryObjects.toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between border-t border-[#34443a] py-1.5">
              <span>Triangles (visible)</span>
              <span className="font-mono-nums font-semibold text-[#a8d47b]">
                {formatCount(props.metrics.visibleTriangles)}
              </span>
            </div>
            <div className="flex justify-between border-t border-[#34443a] py-1.5">
              <span>FPS</span>
              <span className="font-mono-nums font-semibold text-[#a8d47b]">
                {props.metrics.fps}
              </span>
            </div>
            <div className="flex justify-between border-t border-[#34443a] py-1.5">
              <span>Draw calls (incl. shadow)</span>
              <span className="font-mono-nums font-semibold text-[#a8d47b]">
                {props.metrics.drawCalls}
              </span>
            </div>
            <div className="flex justify-between border-t border-[#34443a] py-1.5">
              <span>GPU geos / textures</span>
              <span className="font-mono-nums font-semibold text-[#a8d47b]">
                {props.metrics.gpuGeometries} / {props.metrics.gpuTextures}
              </span>
            </div>
            <div className="flex justify-between border-t border-[#34443a] py-1.5">
              <span>Current mode</span>
              <span className="font-semibold text-[#a8d47b] text-right">
                {props.metrics.modeLabel}
              </span>
            </div>
          </div>

          <p className="mt-2 text-[11px] leading-relaxed text-[#a7b7a7]">
            Foliage is instanced, branch geometry is merged, and all textures use seeded deterministic PRNGs.
          </p>

          <div className="mt-3 grid grid-cols-1 gap-2">
            <button
              type="button"
              disabled={props.isExporting || props.isForestMode || props.isCompareMode}
              onClick={props.onExportGlb}
              className={btnPrimary}
            >
              {props.hasSelectedVariant
                ? `Export selected variant #${props.selectedVariantSeed} (GLB)`
                : 'Export 3D model (GLB)'}
            </button>
            <button
              type="button"
              disabled={props.isExporting}
              onClick={props.onExportLodZip}
              className={btnBase}
            >
              Export LOD set (ZIP · 3 GLB)
            </button>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button type="button" onClick={props.onSaveCurrentToLibrary} className={btnBase}>
              Save to Library
            </button>
            <button type="button" onClick={props.onExportPresetJson} className={btnBase}>
              Export preset JSON
            </button>
          </div>
          <div className="mt-2 grid grid-cols-1 gap-2">
            <button type="button" onClick={props.onExportSeedsJson} className={btnBase}>
              Export variant seeds
            </button>
          </div>
        </div>
      ) : effectiveTab === 'oak' ? (
        <div className="space-y-4">
          <TreeStudioPanel
            config={props.oakStudio}
            locks={props.oakSectionLocks}
            canUndo={props.canUndoOak}
            canRedo={props.canRedoOak}
            pinnedBaseline={props.pinnedBaseline}
            isComparing={props.isCompareMode}
            onUpdateConfig={props.onUpdateOakStudio}
            onToggleLock={props.onToggleOakLock}
            onResetSection={props.onResetOakSection}
            onRandomizeSection={props.onRandomizeOakSection}
            onRandomizeUnlocked={props.onRandomizeUnlockedOak}
            onResetAll={props.onResetOakAll}
            onUndo={props.onUndoOak}
            onRedo={props.onRedoOak}
            onPinBaseline={props.onPinBaseline}
            onToggleCompare={props.onToggleCompare}
            onClearBaseline={props.onClearBaseline}
          />

          <div className="rounded-[9px] border border-[#34443a] bg-[#101913] p-2.5 text-[11.5px]">
            <div className="mb-1.5 flex justify-between">
              <span className="text-[#a7b7a7]">Triangles (visible)</span>
              <span className="font-mono-nums font-semibold text-[#a8d47b]">
                {formatCount(props.metrics.visibleTriangles)}
              </span>
            </div>
            <div className="mb-2 flex justify-between">
              <span className="text-[#a7b7a7]">Instances / FPS</span>
              <span className="font-mono-nums font-semibold text-[#a8d47b]">
                {props.metrics.visibleInstances.toLocaleString()} · {props.metrics.fps} fps
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={props.isExporting || props.isForestMode || props.isCompareMode}
                onClick={props.onExportGlb}
                className={btnPrimary}
              >
                Export GLB
              </button>
              <button
                type="button"
                disabled={props.isExporting}
                onClick={props.onExportLodZip}
                className={btnBase}
              >
                Export LOD ZIP
              </button>
            </div>
          </div>
        </div>
      ) : effectiveTab === 'variants' ? (
        <div className="space-y-4">
          <VariationStudioPanel
            assetType={props.assetType}
            species={props.species}
            settings={props.variationSettings}
            locks={props.locks}
            variants={props.variantsList}
            selectedIndex={props.selectedVariantIdx}
            statusFilter={props.variantStatusFilter}
            turntableSpin={props.turntableSpin}
            isCompareMode={props.isCompareMode}
            onChangeSettings={props.onChangeVariationSettings}
            onChangeLocks={props.onChangeLocks}
            onGenerateVariants={props.onGenerateVariants}
            onSelectAndFocusVariant={props.onSelectAndFocusVariant}
            onSetVariantStatus={props.onSetVariantStatus}
            onRandomizeSelected={props.onRandomizeSelected}
            onOpenSelected={props.onOpenSelected}
            onFilterStatus={props.onFilterVariantStatus}
            onToggleTurntable={props.onToggleTurntableSpin}
            onCompareLineup={props.onCompareVariantLineup}
            onBackToGrid={props.onBackToVariantGrid}
            onSaveVariantToPresets={props.onSaveVariantToPresets}
            onSaveApprovedToPresets={props.onSaveApprovedToPresets}
            onExportCuratedJson={props.onExportSeedsJson}
          />
          {props.hasSelectedVariant && (
            <div className="rounded-[9px] border border-[#34443a] bg-[#101913] p-2.5">
              <button
                type="button"
                disabled={props.isExporting || props.isForestMode || props.isCompareMode}
                onClick={props.onExportGlb}
                className={`${btnPrimary} w-full`}
              >
                Export selected #{props.selectedVariantSeed} (GLB)
              </button>
            </div>
          )}
        </div>
      ) : effectiveTab === 'characters' ? (
        <CharactersStudioPanel
          customGlbs={props.customGlbs}
          activeGlbId={props.activeGlbId}
          glbScale={props.glbScale}
          clipIndex={props.glbClipIndex}
          animPlaying={props.glbAnimPlaying}
          wireframe={props.glbWireframe}
          showBounds={props.glbShowBounds}
          showSkeleton={Boolean(props.glbShowSkeleton)}
          playbackSpeed={props.glbPlaybackSpeed ?? 1}
          loopMode={props.glbLoopMode ?? 'repeat'}
          crossfadeSec={props.glbCrossfadeSec ?? 0.2}
          getAnimationProgress={props.getGlbAnimationProgress ?? (() => ({ time: 0, duration: 0 }))}
          onImportGlbFiles={props.onImportGlbFiles}
          onSelectGlb={props.onSelectGlb}
          onChangeScale={props.onChangeGlbScale}
          onChangeClipIndex={props.onChangeGlbClipIndex}
          onTogglePlay={props.onToggleGlbPlay}
          onToggleWireframe={props.onToggleGlbWireframe}
          onToggleBounds={props.onToggleGlbBounds}
          onToggleSkeleton={props.onToggleGlbSkeleton ?? (() => {})}
          onChangeSpeed={props.onChangeGlbSpeed ?? (() => {})}
          onChangeLoopMode={props.onChangeGlbLoopMode ?? (() => {})}
          onChangeCrossfade={props.onChangeGlbCrossfade ?? (() => {})}
          onSeekTime={props.onSeekGlbTime ?? (() => {})}
          onPlayExternalClip={props.onPlayGlbExternalClip ?? (() => {})}
          onUpdateColliderPreview={props.onUpdateGlbColliderPreview ?? (() => {})}
          onPlaceInWorld={props.onPlaceCharacterInWorld ?? (() => {})}
          onSaveToLibrary={() => props.onSaveGlbToLibrary(false)}
        />
      ) : effectiveTab === 'glb' ? (
        <GlbViewerPanel
          glbs={props.customGlbs}
          activeGlbId={props.activeGlbId}
          scale={props.glbScale}
          clipIndex={props.glbClipIndex}
          animPlaying={props.glbAnimPlaying}
          wireframe={props.glbWireframe}
          showBounds={props.glbShowBounds}
          turntableSpin={props.turntableSpin}
          isExporting={props.isExporting}
          onImportGlbFiles={props.onImportGlbFiles}
          onSelectGlb={props.onSelectGlb}
          onDeleteGlb={props.onDeleteGlb}
          onRenameGlb={props.onRenameGlb}
          onChangeScale={props.onChangeGlbScale}
          onChangeClipIndex={props.onChangeGlbClipIndex}
          onTogglePlay={props.onToggleGlbPlay}
          onToggleWireframe={props.onToggleGlbWireframe}
          onToggleBounds={props.onToggleGlbBounds}
          onToggleTurntable={props.onToggleTurntableSpin}
          onResetView={props.onResetView}
          onSaveGlbToLibrary={props.onSaveGlbToLibrary}
          onExportNormalizedGlb={props.onExportGlb}
        />
      ) : effectiveTab === 'island' ? (
        <IslandBuilderPanel
          islands={props.islands}
          activeIslandId={props.activeIslandId}
          activeIslandName={props.activeIslandName}
          savedPresets={props.savedPresets}
          activePresetId={props.islandActivePresetId}
          islandConfig={props.islandConfig}
          optimization={props.islandOptimization}
          placements={props.islandPlacements}
          selectedPlacement={props.selectedIslandPlacement}
          tool={props.islandTool}
          brushRadius={props.islandBrushRadius}
          brushDensity={props.islandBrushDensity}
          brushMixAll={props.islandBrushMixAll}
          scatterDensity={props.islandScatterDensity}
          placeScale={props.islandPlaceScale}
          randomYaw={props.islandRandomYaw}
          randomScaleJitter={props.islandRandomScaleJitter}
          canUndo={props.canUndoIsland}
          isExporting={props.isExporting}
          metrics={props.metrics}
          onSelectIsland={props.onSelectIsland}
          onCreateRandomIsland={props.onCreateRandomIsland}
          onDuplicateIsland={props.onDuplicateIsland}
          onDeleteIsland={props.onDeleteIsland}
          onRenameIsland={props.onRenameIsland}
          onSelectPreset={props.onSelectIslandPreset}
          onSaveCurrentToLibrary={props.onSaveCurrentToLibrary}
          onOpenGlbViewer={() => props.onChangeTab('glb')}
          onAddStarterAssets={props.onAddStarterAssets}
          onChangeTool={props.onChangeIslandTool}
          onChangeBrushRadius={props.onChangeIslandBrushRadius}
          onChangeBrushDensity={props.onChangeIslandBrushDensity}
          onToggleBrushMixAll={props.onToggleIslandBrushMixAll}
          onChangeScatterDensity={props.onChangeIslandScatterDensity}
          onAutoPopulateIsland={props.onAutoPopulateIsland}
          onChangePlaceScale={props.onChangeIslandPlaceScale}
          onToggleRandomYaw={props.onToggleIslandRandomYaw}
          onToggleRandomScaleJitter={props.onToggleIslandRandomScaleJitter}
          onChangeIslandConfig={props.onChangeIslandConfig}
          onRandomizeIslandSeed={props.onRandomizeIslandSeed}
          onChangeOptimization={props.onChangeIslandOptimization}
          onUpdateSelectedPlacement={props.onUpdateSelectedIslandPlacement}
          onDuplicateSelectedPlacement={props.onDuplicateSelectedIslandPlacement}
          onDeleteSelectedPlacement={props.onDeleteSelectedIslandPlacement}
          onUndoPlacement={props.onUndoIslandPlacement}
          onClearIsland={props.onClearIsland}
          onExportIslandGlb={props.onExportGlb}
          onExportIslandJson={props.onExportIslandJson}
          onImportIslandJson={props.onImportIslandJson}
          roads={props.islandRoads}
          barriers={props.islandBarriers}
          draftPoints={props.islandDraftPoints}
          roadStyle={props.islandRoadStyle}
          roadWidth={props.islandRoadWidth}
          roadCurbs={props.islandRoadCurbs}
          barrierStyle={props.islandBarrierStyle}
          barrierHeight={props.islandBarrierHeight}
          barrierSpacing={props.islandBarrierSpacing}
          barrierClosed={props.islandBarrierClosed}
          onChangeRoadStyle={props.onChangeIslandRoadStyle}
          onChangeRoadWidth={props.onChangeIslandRoadWidth}
          onToggleRoadCurbs={props.onToggleIslandRoadCurbs}
          onChangeBarrierStyle={props.onChangeIslandBarrierStyle}
          onChangeBarrierHeight={props.onChangeIslandBarrierHeight}
          onChangeBarrierSpacing={props.onChangeIslandBarrierSpacing}
          onToggleBarrierClosed={props.onToggleIslandBarrierClosed}
          onUndoDraftPoint={props.onUndoIslandDraftPoint}
          onClearDraft={props.onClearIslandDraft}
          onCommitDraft={props.onCommitIslandDraft}
          onDeleteRoad={props.onDeleteIslandRoad}
          onDeleteBarrier={props.onDeleteIslandBarrier}
        />
      ) : effectiveTab === 'world' ? (
        <WorldInspector
          embeddedInShell={props.hideTabStrip}
          activeSection={props.worldInspectorSection}
          onChangeSection={props.onChangeWorldInspectorSection}
          project={props.worldProject}
          saveStatus={props.worldSaveStatus}
          isDirty={props.worldIsDirty}
          savedWorldProjects={props.savedWorldProjects}
          activeV7IslandName={props.activeIslandName}
          interactionMode={props.worldInteractionMode}
          cameraPreset={props.worldCameraPreset}
          brush={props.worldBrush}
          protection={props.worldProtection}
          modifiedDeltaVertices={props.worldModifiedDeltaVertices}
          canUndo={props.canUndoWorld}
          canRedo={props.canRedoWorld}
          waterDrawMode={props.worldWaterDrawMode}
          waterDraftPoints={props.worldWaterDraftPoints}
          onChangeInteractionMode={props.onChangeWorldInteractionMode}
          onSelectCameraPreset={props.onSelectWorldCameraPreset}
          onChangeBrush={props.onChangeWorldBrush}
          onChangeProtection={props.onChangeWorldProtection}
          onUndo={props.onUndoWorld}
          onRedo={props.onRedoWorld}
          onOpenNewWorldWizard={props.onOpenNewWorldWizard}
          onOpenIslandShapeEditor2D={props.onOpenIslandShapeEditor2D}
          onOpenExportDialog={props.onOpenWorldExportDialog}
          onChangeWorldResolution={props.onChangeWorldResolution}
          onChangeGroundSettings={props.onChangeWorldGroundSettings}
          onSaveWorldNow={props.onSaveWorldNow}
          onMigrateActiveV7ToWorld={props.onMigrateActiveV7ToWorld}
          onToggleLayerVisible={props.onToggleWorldLayerVisible}
          onToggleLayerLocked={props.onToggleWorldLayerLocked}
          onSetWaterDrawMode={props.onSetWorldWaterDrawMode}
          onUndoWaterDraftPoint={props.onUndoWorldWaterDraftPoint}
          onClearWaterDraft={props.onClearWorldWaterDraft}
          onCommitWaterDraft={props.onCommitWorldWaterDraft}
          onAddQuickSampleRiver={props.onAddQuickSampleRiver}
          onAddQuickSampleLake={props.onAddQuickSampleLake}
          onUpdateRiver={props.onUpdateWorldRiver}
          onDeleteRiver={props.onDeleteWorldRiver}
          onUpdateLake={props.onUpdateWorldLake}
          onDeleteLake={props.onDeleteWorldLake}
          onChangeSeaLevel={props.onChangeWorldSeaLevel}
          onUpdatePrimaryIslandCoast={props.onUpdatePrimaryWorldIslandCoast}
          infraDrawMode={props.worldInfraDrawMode}
          infraDraftPoints={props.worldInfraDraftPoints}
          roadStyle={props.worldRoadStyle}
          roadWidth={props.worldRoadWidth}
          roadCurbs={props.worldRoadCurbs}
          barrierStyle={props.worldBarrierStyle}
          barrierHeight={props.worldBarrierHeight}
          barrierSpacing={props.worldBarrierSpacing}
          barrierClosed={props.worldBarrierClosed}
          bridgeOverWater={props.worldBridgeOverWater}
          infraReport={props.worldInfraReport}
          onSetInfraDrawMode={props.onSetWorldInfraDrawMode}
          onChangeRoadStyle={props.onChangeWorldRoadStyle}
          onChangeRoadWidth={props.onChangeWorldRoadWidth}
          onToggleRoadCurbs={props.onToggleWorldRoadCurbs}
          onChangeBarrierStyle={props.onChangeWorldBarrierStyle}
          onChangeBarrierHeight={props.onChangeWorldBarrierHeight}
          onChangeBarrierSpacing={props.onChangeWorldBarrierSpacing}
          onToggleBarrierClosed={props.onToggleWorldBarrierClosed}
          onUndoInfraDraftPoint={props.onUndoWorldInfraDraftPoint}
          onClearInfraDraft={props.onClearWorldInfraDraft}
          onCommitInfraDraft={props.onCommitWorldInfraDraft}
          onToggleBridgeOverWater={props.onToggleWorldBridgeOverWater}
          onAddQuickSampleRoad={props.onAddQuickSampleWorldRoad}
          onAddQuickSampleBarrier={props.onAddQuickSampleWorldBarrier}
          onUpdateRoad={props.onUpdateWorldRoad}
          onDeleteRoad={props.onDeleteWorldRoad}
          onGradeTerrainAlongRoad={props.onGradeTerrainAlongWorldRoad}
          onUpdateBarrier={props.onUpdateWorldBarrier}
          onDeleteBarrier={props.onDeleteWorldBarrier}
          biomeDrawMode={props.worldBiomeDrawMode}
          biomeDraftPoints={props.worldBiomeDraftPoints}
          biomeActivePreset={props.worldBiomeActivePreset}
          biomeBrushRadius={props.worldBiomeBrushRadius}
          selectedBiomeId={props.worldSelectedBiomeId}
          showBiomeOutlines={props.worldShowBiomeOutlines}
          onSelectBiome={props.onSelectWorldBiome}
          onChangeBiomePreset={props.onChangeWorldBiomePreset}
          onSetBiomeDrawMode={props.onSetWorldBiomeDrawMode}
          onChangeBiomeBrushRadius={props.onChangeWorldBiomeBrushRadius}
          onUndoBiomeDraftPoint={props.onUndoWorldBiomeDraftPoint}
          onClearBiomeDraft={props.onClearWorldBiomeDraft}
          onCommitBiomeDraft={props.onCommitWorldBiomeDraft}
          onToggleShowBiomeOutlines={props.onToggleWorldShowBiomeOutlines}
          onAddSampleBiomes={props.onAddWorldSampleBiomes}
          onUpdateBiome={props.onUpdateWorldBiome}
          onDuplicateBiome={props.onDuplicateWorldBiome}
          onSplitBiome={props.onSplitWorldBiome}
          onMergeBiomes={props.onMergeWorldBiomes}
          onDeleteBiome={props.onDeleteWorldBiome}
          savedPresets={props.savedPresets}
          customGlbs={props.customGlbs}
          natureMode={props.worldNatureMode}
          natureBrush={props.worldNatureBrush}
          natureScatterDensity={props.worldNatureScatterDensity}
          natureLastReport={props.worldNatureLastReport}
          onSetNatureMode={props.onSetWorldNatureMode}
          onChangeNatureBrush={props.onChangeWorldNatureBrush}
          onChangeNatureScatterDensity={props.onChangeWorldNatureScatterDensity}
          onScatterWorldNature={props.onScatterWorldNature}
          onClearWorldNature={props.onClearWorldNature}
          objectMode={props.worldObjectMode}
          objectActiveTemplateId={props.worldObjectActiveTemplateId}
          objectKind={props.worldObjectKind}
          objectTransformSettings={props.worldObjectTransformSettings}
          selectedPlacementIds={props.worldSelectedPlacementIds}
          worldOptimization={props.worldOptimization}
          instancerStats={props.worldInstancerStats}
          onSetObjectMode={props.onSetWorldObjectMode}
          onChangeObjectTemplate={props.onChangeWorldObjectTemplate}
          onChangeObjectKind={props.onChangeWorldObjectKind}
          onChangeObjectTransformSettings={props.onChangeWorldObjectTransformSettings}
          onChangeWorldOptimization={props.onChangeWorldOptimization}
          onSelectPlacementIds={props.onSelectWorldPlacementIds}
          onTransformSelectedPlacements={props.onTransformSelectedWorldPlacements}
          onAlignSelectedToGround={props.onAlignSelectedWorldPlacementsToGround}
          onDuplicateSelectedPlacements={props.onDuplicateSelectedWorldPlacements}
          onDeleteSelectedPlacements={props.onDeleteSelectedWorldPlacements}
          onClearWorldObjects={props.onClearWorldObjects}
        />
      ) : (
        <div className="space-y-4">
          <div>
            <h2 className="mb-2 mt-1 text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
              Asset Library Storage
            </h2>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder={`${props.assetType}-${props.seed}`}
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                className={`${inputBase} flex-1`}
              />
              <button
                type="button"
                onClick={() => {
                  props.onSaveLocalPreset(presetName);
                  setPresetName('');
                }}
                className={`${btnPrimary} shrink-0`}
              >
                Save
              </button>
            </div>
            <div className="mt-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) props.onImportPresetFile(f);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={`${btnBase} w-full`}
              >
                Import &amp; Validate Preset JSON
              </button>
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
                Saved Library Components
              </h2>
              <span className="font-mono-nums text-[11px] text-[#a7b7a7]">
                {props.savedPresets.length}
              </span>
            </div>

            {props.savedPresets.length === 0 ? (
              <div className="rounded-[9px] border border-[#34443a] bg-[#101913] p-3 text-[12px] text-[#a7b7a7]">
                No components saved yet. Save the current asset recipe or import a JSON preset.
              </div>
            ) : (
              <div className="space-y-1.5">
                {props.savedPresets.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-2 rounded-[9px] border border-[#34443a] bg-[#101913] px-2.5 py-2"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[12px] font-semibold text-[#edf4e9]">
                        {entry.name}
                      </div>
                      <div className="font-mono-nums text-[11px] text-[#a7b7a7]">
                        {entry.preset.type === 'glb'
                          ? formatPresetTypeLabel(entry.preset)
                          : `${formatPresetTypeLabel(entry.preset)} · ${entry.preset.seed} · v${entry.preset.generatorVersion}`}
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          props.onSelectIslandPreset(entry.id);
                          props.onChangeTab('island');
                        }}
                        className="rounded-[6px] border border-[#4a634b] bg-[#213022] px-2 py-1 text-[11px] text-[#cbe9a7] hover:border-[#a8d47b] cursor-pointer"
                      >
                        Place
                      </button>
                      <button
                        type="button"
                        onClick={() => props.onLoadLocalPreset(entry)}
                        className="rounded-[6px] border border-[#34443a] bg-[#202d25] px-2 py-1 text-[11px] text-[#e8ffd4] hover:border-[#a8d47b] cursor-pointer"
                      >
                        Load
                      </button>
                      <button
                        type="button"
                        onClick={() => props.onDeleteLocalPreset(entry.id)}
                        className="rounded-[6px] border border-[#34443a] bg-[#202d25] px-2 py-1 text-[11px] text-[#a7b7a7] hover:text-[#f28fad] cursor-pointer"
                      >
                        Del
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <h2 className="mb-2 text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
              Foundation Verification Suite
            </h2>
            <p className="mb-2.5 text-[11px] leading-relaxed text-[#a7b7a7]">
              Validates seed parity, 12-cycle GPU disposal stability, and binary GLB export &amp; GLTFLoader re-import.
            </p>
            <button
              type="button"
              disabled={props.isVerifying}
              onClick={props.onRunVerification}
              className={`${btnPrimary} w-full`}
            >
              {props.isVerifying ? 'Running verification...' : 'Run Foundation Checks'}
            </button>

            {props.verificationReport && (
              <div className="mt-3 space-y-2 rounded-[9px] border border-[#34443a] bg-[#101913] p-3">
                <div className="flex items-center justify-between border-b border-[#34443a] pb-2 text-[12px]">
                  <span
                    className={`font-semibold ${
                      props.verificationReport.allPassed ? 'text-[#a8d47b]' : 'text-[#f0a030]'
                    }`}
                  >
                    {props.verificationReport.allPassed ? 'PASS · All checks green' : 'FAIL · Review checks'}
                  </span>
                  <span className="font-mono-nums text-[11px] text-[#a7b7a7]">
                    {props.verificationReport.ranAt}
                  </span>
                </div>
                {props.verificationReport.items.map((item) => (
                  <div key={item.id} className="text-[12px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#edf4e9]">{item.label}</span>
                      <span
                        className={`font-mono-nums text-[11px] font-semibold ${
                          item.passed ? 'text-[#a8d47b]' : 'text-[#f28fad]'
                        }`}
                      >
                        {item.passed ? 'PASS' : 'FAIL'}
                      </span>
                    </div>
                    <div className="font-mono-nums text-[11px] text-[#a7b7a7]">{item.summary}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
