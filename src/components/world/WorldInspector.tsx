import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlignHorizontalJustifyCenter,
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  CircleDot,
  Equal,
  Layers,
  Minus,
  Mountain,
  Spline,
  TrendingUp,
  Waves,
} from 'lucide-react';
import { BIOME_PRESET_LIST, getBiomePresetSpec } from '../../biomes/BiomePresets';
import {
  SCULPT_TOOL_CATALOG,
  type SculptBrushSettings,
  type SculptFalloffId,
  type SculptToolId,
} from '../../terrain/SculptEngine';
import {
  BARRIER_STYLE_OPTIONS,
  ROAD_STYLE_OPTIONS,
} from '../../engine/IslandInfrastructure';
import type { RoadBarrierSyncReport } from '../../engine/RoadBarrierAdapter';
import type { SculptProtectionOptions } from '../../terrain/SculptProtectionGuard';
import {
  NaturePainter,
  type NatureBrushSettings,
  type NatureOperationReport,
} from '../../nature/NaturePainter';
import { BUILTIN_OBJECT_TEMPLATES } from '../../engine/ProceduralObjectTemplates';
import type { ChunkInstancerStats } from '../../engine/ChunkInstancer';
import type { ObjectTransformSettings } from '../../scene/ObjectTransformController';
import type { ScatterDensityPreset } from '../../engine/IslandScatter';
import type { ExclusionRulePreset } from '../../world/ExclusionMask';
import type {
  BarrierStyleId,
  CustomGlbAssetInfo,
  GroundTextureId,
  GroundTextureSettings,
  IslandBarrier,
  IslandOptimizationSettings,
  IslandPathPoint,
  IslandQualityProfile,
  IslandRoad,
  RoadStyleId,
  SavedPresetEntry,
} from '../../types/lab';
import type {
  BiomeDefinition,
  BiomePresetId,
  CoastStyleId,
  LakeDefinition,
  RiverDefinition,
  TerrainResolution,
  WorldLayer,
  WorldProject,
  WorldProjectSummary,
  WorldSaveStatus,
} from '../../types/world';
import { estimateWorldMemory } from '../../world/WorldPresets';
import type { WorldCameraPreset, WorldInteractionMode } from './WorldToolbar';

export type WorldInspectorSectionId =
  | 'sculpt'
  | 'water'
  | 'roads'
  | 'biomes'
  | 'nature'
  | 'objects'
  | 'guards'
  | 'dims'
  | 'layers'
  | 'v7';

interface WorldInspectorProps {
  embeddedInShell?: boolean;
  activeSection?: WorldInspectorSectionId;
  onChangeSection?: (section: WorldInspectorSectionId) => void;
  project: WorldProject;
  saveStatus: WorldSaveStatus;
  isDirty: boolean;
  savedWorldProjects: WorldProjectSummary[];
  activeV7IslandName: string;
  interactionMode: WorldInteractionMode;
  cameraPreset: WorldCameraPreset;
  brush: SculptBrushSettings;
  protection: SculptProtectionOptions;
  modifiedDeltaVertices: number;
  canUndo: boolean;
  canRedo: boolean;
  waterDrawMode: 'river' | 'lake' | null;
  waterDraftPoints: IslandPathPoint[];
  onChangeInteractionMode: (mode: WorldInteractionMode) => void;
  onSelectCameraPreset: (preset: WorldCameraPreset) => void;
  onChangeBrush: (next: SculptBrushSettings) => void;
  onChangeProtection: (next: SculptProtectionOptions) => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenNewWorldWizard: () => void;
  onOpenIslandShapeEditor2D: () => void;
  onOpenExportDialog: () => void;
  onChangeWorldResolution: (res: TerrainResolution) => void;
  onChangeGroundSettings?: (next: GroundTextureSettings) => void;
  onSaveWorldNow: () => void;
  onMigrateActiveV7ToWorld: () => void;
  onToggleLayerVisible: (layerId: string, visible: boolean) => void;
  onToggleLayerLocked: (layerId: string, locked: boolean) => void;
  onSetWaterDrawMode: (mode: 'river' | 'lake' | null) => void;
  onUndoWaterDraftPoint: () => void;
  onClearWaterDraft: () => void;
  onCommitWaterDraft: () => void;
  onAddQuickSampleRiver: () => void;
  onAddQuickSampleLake: (kind: 'mountain' | 'coastal') => void;
  onUpdateRiver: (riverId: string, patch: Partial<RiverDefinition>) => void;
  onDeleteRiver: (riverId: string) => void;
  onUpdateLake: (lakeId: string, patch: Partial<LakeDefinition>) => void;
  onDeleteLake: (lakeId: string) => void;
  onChangeSeaLevel: (seaLevel: number) => void;
  onUpdatePrimaryIslandCoast: (patch: {
    coastStyle?: CoastStyleId;
    beachWidth?: number;
    shoreWidth?: number;
    coastSlope?: number;
  }) => void;
  infraDrawMode: 'road' | 'barrier' | null;
  infraDraftPoints: IslandPathPoint[];
  roadStyle: RoadStyleId;
  roadWidth: number;
  roadCurbs: boolean;
  barrierStyle: BarrierStyleId;
  barrierHeight: number;
  barrierSpacing: number;
  barrierClosed: boolean;
  bridgeOverWater: boolean;
  infraReport: RoadBarrierSyncReport | null;
  onSetInfraDrawMode: (mode: 'road' | 'barrier' | null) => void;
  onChangeRoadStyle: (style: RoadStyleId) => void;
  onChangeRoadWidth: (width: number) => void;
  onToggleRoadCurbs: () => void;
  onChangeBarrierStyle: (style: BarrierStyleId) => void;
  onChangeBarrierHeight: (height: number) => void;
  onChangeBarrierSpacing: (spacing: number) => void;
  onToggleBarrierClosed: () => void;
  onUndoInfraDraftPoint: () => void;
  onClearInfraDraft: () => void;
  onCommitInfraDraft: () => void;
  onToggleBridgeOverWater: (enabled: boolean) => void;
  onAddQuickSampleRoad: () => void;
  onAddQuickSampleBarrier: () => void;
  onUpdateRoad: (roadId: string, patch: Partial<IslandRoad>) => void;
  onDeleteRoad: (roadId: string) => void;
  onGradeTerrainAlongRoad: (roadId: string) => void;
  onUpdateBarrier: (barrierId: string, patch: Partial<IslandBarrier>) => void;
  onDeleteBarrier: (barrierId: string) => void;
  biomeDrawMode: 'polygon' | 'brush' | null;
  biomeDraftPoints: IslandPathPoint[];
  biomeActivePreset: BiomePresetId;
  biomeBrushRadius: number;
  selectedBiomeId: string | null;
  showBiomeOutlines: boolean;
  onSelectBiome: (biomeId: string | null) => void;
  onChangeBiomePreset: (preset: BiomePresetId) => void;
  onSetBiomeDrawMode: (mode: 'polygon' | 'brush' | null) => void;
  onChangeBiomeBrushRadius: (radius: number) => void;
  onUndoBiomeDraftPoint: () => void;
  onClearBiomeDraft: () => void;
  onCommitBiomeDraft: () => void;
  onToggleShowBiomeOutlines: (show: boolean) => void;
  onAddSampleBiomes: () => void;
  onUpdateBiome: (biomeId: string, patch: Partial<BiomeDefinition>) => void;
  onDuplicateBiome: (biomeId: string) => void;
  onSplitBiome: (biomeId: string) => void;
  onMergeBiomes: (primaryId: string, secondaryId: string) => void;
  onDeleteBiome: (biomeId: string) => void;
  savedPresets: SavedPresetEntry[];
  customGlbs: CustomGlbAssetInfo[];
  natureMode: 'paint' | 'erase' | 'replace' | null;
  natureBrush: NatureBrushSettings;
  natureScatterDensity: ScatterDensityPreset;
  natureLastReport: NatureOperationReport | null;
  onSetNatureMode: (mode: 'paint' | 'erase' | 'replace' | null) => void;
  onChangeNatureBrush: (next: NatureBrushSettings) => void;
  onChangeNatureScatterDensity: (density: ScatterDensityPreset) => void;
  onScatterWorldNature: () => void;
  onClearWorldNature: () => void;
  objectMode: 'place' | 'select' | 'move' | null;
  objectActiveTemplateId: string;
  objectKind: 'building' | 'prop';
  objectTransformSettings: ObjectTransformSettings;
  selectedPlacementIds: string[];
  worldOptimization: IslandOptimizationSettings;
  instancerStats: ChunkInstancerStats | null;
  onSetObjectMode: (mode: 'place' | 'select' | 'move' | null) => void;
  onChangeObjectTemplate: (templateId: string, inferredKind?: 'building' | 'prop') => void;
  onChangeObjectKind: (kind: 'building' | 'prop') => void;
  onChangeObjectTransformSettings: (next: ObjectTransformSettings) => void;
  onChangeWorldOptimization: (next: IslandOptimizationSettings) => void;
  onSelectPlacementIds: (ids: string[]) => void;
  onTransformSelectedPlacements: (params: {
    deltaYawDeg?: number;
    scale?: number;
    footprintRadius?: number;
    kind?: 'building' | 'prop';
    locked?: boolean;
  }) => void;
  onAlignSelectedToGround: () => void;
  onDuplicateSelectedPlacements: () => void;
  onDeleteSelectedPlacements: () => void;
  onClearWorldObjects: () => void;
}

const inputBase =
  'w-full rounded-[8px] border border-[#34443a] bg-[#18231d] px-2.5 py-2 text-[13px] text-[#edf4e9] focus-visible:outline-2 focus-visible:outline-[#a8d47b]';
const btnBase =
  'rounded-[8px] border border-[#34443a] bg-[#202d25] px-3 py-2 text-[12.5px] font-medium text-[#edf4e9] hover:border-[#a8d47b] cursor-pointer disabled:opacity-45';
const btnPrimary =
  'rounded-[8px] border border-[#56744c] bg-[#2b4227] px-3 py-2 text-[12.5px] font-semibold text-[#e8ffd4] hover:border-[#a8d47b] cursor-pointer disabled:opacity-45';

const SCULPT_TOOL_ICONS: Record<SculptToolId, React.ReactNode> = {
  raise: <ArrowUp className="h-3.5 w-3.5 shrink-0" />,
  lower: <ArrowDown className="h-3.5 w-3.5 shrink-0" />,
  smooth: <Waves className="h-3.5 w-3.5 shrink-0" />,
  flatten: <Equal className="h-3.5 w-3.5 shrink-0" />,
  level: <Minus className="h-3.5 w-3.5 shrink-0" />,
  'set-height': <ArrowUpToLine className="h-3.5 w-3.5 shrink-0" />,
  noise: <Activity className="h-3.5 w-3.5 shrink-0" />,
  terrace: <Layers className="h-3.5 w-3.5 shrink-0" />,
  cliff: <TrendingUp className="h-3.5 w-3.5 shrink-0" />,
  plateau: <AlignHorizontalJustifyCenter className="h-3.5 w-3.5 shrink-0" />,
  ridge: <Spline className="h-3.5 w-3.5 shrink-0" />,
  crater: <CircleDot className="h-3.5 w-3.5 shrink-0" />,
  'mountain-stamp': <Mountain className="h-3.5 w-3.5 shrink-0" />,
};

export const WorldInspector: React.FC<WorldInspectorProps> = ({
  project,
  saveStatus,
  isDirty,
  savedWorldProjects,
  activeV7IslandName,
  interactionMode,
  cameraPreset,
  brush,
  protection,
  modifiedDeltaVertices,
  canUndo,
  canRedo,
  waterDrawMode,
  waterDraftPoints,
  onChangeInteractionMode,
  onSelectCameraPreset,
  onChangeBrush,
  onChangeProtection,
  onUndo,
  onRedo,
  onOpenNewWorldWizard,
  onOpenIslandShapeEditor2D,
  onOpenExportDialog,
  onChangeWorldResolution,
  onChangeGroundSettings,
  onSaveWorldNow,
  onMigrateActiveV7ToWorld,
  onToggleLayerVisible,
  onToggleLayerLocked,
  onSetWaterDrawMode,
  onUndoWaterDraftPoint,
  onClearWaterDraft,
  onCommitWaterDraft,
  onAddQuickSampleRiver,
  onAddQuickSampleLake,
  onUpdateRiver,
  onDeleteRiver,
  onUpdateLake,
  onDeleteLake,
  onChangeSeaLevel,
  onUpdatePrimaryIslandCoast,
  infraDrawMode,
  infraDraftPoints,
  roadStyle,
  roadWidth,
  roadCurbs,
  barrierStyle,
  barrierHeight,
  barrierSpacing,
  barrierClosed,
  bridgeOverWater,
  infraReport,
  onSetInfraDrawMode,
  onChangeRoadStyle,
  onChangeRoadWidth,
  onToggleRoadCurbs,
  onChangeBarrierStyle,
  onChangeBarrierHeight,
  onChangeBarrierSpacing,
  onToggleBarrierClosed,
  onUndoInfraDraftPoint,
  onClearInfraDraft,
  onCommitInfraDraft,
  onToggleBridgeOverWater,
  onAddQuickSampleRoad,
  onAddQuickSampleBarrier,
  onUpdateRoad,
  onDeleteRoad,
  onGradeTerrainAlongRoad,
  onUpdateBarrier,
  onDeleteBarrier,
  biomeDrawMode,
  biomeDraftPoints,
  biomeActivePreset,
  biomeBrushRadius,
  selectedBiomeId,
  showBiomeOutlines,
  onSelectBiome,
  onChangeBiomePreset,
  onSetBiomeDrawMode,
  onChangeBiomeBrushRadius,
  onUndoBiomeDraftPoint,
  onClearBiomeDraft,
  onCommitBiomeDraft,
  onToggleShowBiomeOutlines,
  onAddSampleBiomes,
  onUpdateBiome,
  onDuplicateBiome,
  onSplitBiome,
  onMergeBiomes,
  onDeleteBiome,
  savedPresets,
  customGlbs,
  natureMode,
  natureBrush,
  natureScatterDensity,
  natureLastReport,
  onSetNatureMode,
  onChangeNatureBrush,
  onChangeNatureScatterDensity,
  onScatterWorldNature,
  onClearWorldNature,
  objectMode,
  objectActiveTemplateId,
  objectKind,
  objectTransformSettings,
  selectedPlacementIds,
  worldOptimization,
  instancerStats,
  onSetObjectMode,
  onChangeObjectTemplate,
  onChangeObjectKind,
  onChangeObjectTransformSettings,
  onChangeWorldOptimization,
  onSelectPlacementIds,
  onTransformSelectedPlacements,
  onAlignSelectedToGround,
  onDuplicateSelectedPlacements,
  onDeleteSelectedPlacements,
  onClearWorldObjects,
  embeddedInShell = false,
  activeSection,
  onChangeSection,
}) => {
  const [internalSection, setInternalSection] = useState<WorldInspectorSectionId>('sculpt');
  const openSection = activeSection ?? internalSection;
  const setOpenSection = (next: WorldInspectorSectionId) => {
    setInternalSection(next);
    onChangeSection?.(next);
  };
  const [selectedRiverId, setSelectedRiverId] = useState<string | null>(null);
  const [selectedLakeId, setSelectedLakeId] = useState<string | null>(null);
  const [selectedRoadId, setSelectedRoadId] = useState<string | null>(null);
  const [selectedBarrierId, setSelectedBarrierId] = useState<string | null>(null);
  const [mergeTargetBiomeId, setMergeTargetBiomeId] = useState<string>('');

  const natureCatalog = useMemo(() => NaturePainter.getCatalog(savedPresets), [savedPresets]);
  const natureCount = useMemo(
    () => project.placements.filter((p) => p.kind === 'nature').length,
    [project.placements],
  );
  const worldObjectsList = useMemo(
    () => project.placements.filter((p) => p.kind === 'building' || p.kind === 'prop'),
    [project.placements],
  );
  const selectedPlacements = useMemo(
    () => project.placements.filter((p) => selectedPlacementIds.includes(p.id)),
    [project.placements, selectedPlacementIds],
  );
  const primarySelectedPlacement = selectedPlacements[0] ?? null;

  const activeRiver =
    project.water.rivers.find((r) => r.id === selectedRiverId) ?? project.water.rivers[0] ?? null;
  const activeLake =
    project.water.lakes.find((l) => l.id === selectedLakeId) ?? project.water.lakes[0] ?? null;
  const activeRoad =
    project.roads.find((r) => r.id === selectedRoadId) ?? project.roads[0] ?? null;
  const activeBarrier =
    project.barriers.find((b) => b.id === selectedBarrierId) ?? project.barriers[0] ?? null;
  const activeBiome =
    project.biomes.find((b) => b.id === selectedBiomeId) ?? project.biomes[0] ?? null;
  const mergeCandidates = activeBiome
    ? project.biomes.filter((b) => b.id !== activeBiome.id && !b.locked)
    : [];
  const effectiveMergeTargetId = mergeCandidates.some((b) => b.id === mergeTargetBiomeId)
    ? mergeTargetBiomeId
    : (mergeCandidates[0]?.id ?? '');
  const primaryIsland = project.islands[0] ?? null;

  const memEst = estimateWorldMemory({
    width: project.settings.width,
    length: project.settings.length,
    terrainResolution: project.settings.terrainResolution,
    chunkSize: project.settings.chunkSize,
  });

  const anyProtectionOff = !protection.protectInfrastructure || !protection.protectPlacedAssets;

  return (
    <div className="space-y-3">
      {/* World Header Card */}
      {!embeddedInShell && (
        <div className="rounded-[10px] border border-[#34443a] bg-[#101913] p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-[14px] font-bold text-[#edf4e9]">
              {project.metadata.name}
            </div>
            <div className="mt-0.5 font-mono-nums text-[11.5px] text-[#a7b7a7]">
              {project.settings.width}×{project.settings.length}m · Seed #{project.settings.seed}
            </div>
          </div>
          <span className="shrink-0 font-mono-nums text-[11px] font-semibold text-[#a8d47b]">
            {saveStatus.state === 'saving' ? 'Saving' : isDirty ? 'Modified' : 'Saved'}
          </span>
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onOpenNewWorldWizard}
            className={`${btnPrimary} min-h-[42px]`}
          >
            New / Open
          </button>
          <button
            type="button"
            onClick={onSaveWorldNow}
            className={`${btnBase} min-h-[42px]`}
          >
            Save World
          </button>
          <button
            type="button"
            onClick={onOpenIslandShapeEditor2D}
            className={`${btnBase} min-h-[42px]`}
          >
            2D Islands ({project.islands.length})
          </button>
          <button
            type="button"
            onClick={onOpenExportDialog}
            className={`${btnBase} min-h-[42px] text-[#9de6ef]`}
          >
            Export / Import
          </button>
        </div>

        <div className="mt-2.5 flex gap-2">
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            className={`${btnBase} flex-1 min-h-[40px]`}
          >
            Undo
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            className={`${btnBase} flex-1 min-h-[40px]`}
          >
            Redo
          </button>
        </div>
        </div>
      )}

      {/* Collapsible Section Tabs */}
      <div className="grid grid-cols-5 gap-1 rounded-[9px] border border-[#34443a] bg-[#101913] p-1">
        {(embeddedInShell
          ? ([
              ['biomes', 'Biomes'],
              ['guards', 'Guards'],
              ['dims', 'Grid'],
              ['layers', 'Layers'],
              ['v7', 'V7'],
            ] as const)
          : ([
              ['sculpt', 'Sculpt'],
              ['water', 'Water'],
              ['roads', 'Roads'],
              ['biomes', 'Biomes'],
              ['nature', 'Nature'],
              ['objects', 'Objects'],
              ['guards', 'Guards'],
              ['dims', 'Grid'],
              ['layers', 'Layers'],
              ['v7', 'V7'],
            ] as const)
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setOpenSection(id)}
            className={`min-h-[34px] rounded-[6px] text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              openSection === id
                ? 'bg-[#263827] text-[#e8ffd4] border border-[#56744c]'
                : 'text-[#a7b7a7] hover:text-[#edf4e9]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Section: Sculpt Brushes */}
      {openSection === 'sculpt' && (
        <div className="space-y-3 rounded-[10px] border border-[#34443a] bg-[#101913] p-3">
          {!embeddedInShell && (
            <div className="flex items-center justify-between">
              <h2 className="text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
                Pointer Interaction
              </h2>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => onChangeInteractionMode('camera')}
                  className={`min-h-[36px] rounded-[6px] px-2.5 text-[11.5px] font-semibold cursor-pointer ${
                    interactionMode === 'camera'
                      ? 'border border-[#a8d47b] bg-[#213325] text-[#e8ffd4]'
                      : 'border border-[#34443a] bg-[#18231d] text-[#a7b7a7]'
                  }`}
                >
                  Camera
                </button>
                <button
                  type="button"
                  onClick={() => onChangeInteractionMode('sculpt')}
                  className={`min-h-[36px] rounded-[6px] px-2.5 text-[11.5px] font-semibold cursor-pointer ${
                    interactionMode === 'sculpt'
                      ? 'border border-[#a8d47b] bg-[#364d2b] text-[#e8ffd4]'
                      : 'border border-[#34443a] bg-[#18231d] text-[#a7b7a7]'
                  }`}
                >
                  Sculpt
                </button>
              </div>
            </div>
          )}

          <div>
            <div className="mb-1.5 text-[12px] font-semibold text-[#a7b7a7]">Sculpt Brushes (13)</div>
            <div className="grid grid-cols-3 gap-1.5">
              {SCULPT_TOOL_CATALOG.map((tool) => {
                const active = brush.tool === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => {
                      onChangeBrush({ ...brush, tool: tool.id as SculptToolId });
                      if (interactionMode !== 'sculpt') onChangeInteractionMode('sculpt');
                    }}
                    className={`inline-flex min-h-[38px] items-center justify-center gap-1 rounded-[7px] border px-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                      active
                        ? 'border-[#a8d47b] bg-[#2b4227] text-[#e8ffd4]'
                        : 'border-[#34443a] bg-[#18231d] text-[#d0ded0] hover:border-[#6f9456]'
                    }`}
                  >
                    {SCULPT_TOOL_ICONS[tool.id as SculptToolId]}
                    <span className="truncate">{tool.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5 border-t border-[#243229] pt-2.5">
            <div>
              <label className="mb-1 flex justify-between text-[12px] text-[#d9e5d5]">
                <span>Brush Radius</span>
                <span className="font-mono-nums text-[#a8d47b]">{brush.radius}m</span>
              </label>
              <input
                type="range"
                min={2}
                max={40}
                step={1}
                value={brush.radius}
                onChange={(e) => onChangeBrush({ ...brush, radius: Number(e.target.value) })}
                className="w-full accent-[#a8d47b] cursor-pointer"
              />
            </div>

            <div>
              <label className="mb-1 flex justify-between text-[12px] text-[#d9e5d5]">
                <span>Brush Strength</span>
                <span className="font-mono-nums text-[#a8d47b]">{Math.round(brush.strength * 100)}%</span>
              </label>
              <input
                type="range"
                min={0.05}
                max={1}
                step={0.05}
                value={brush.strength}
                onChange={(e) => onChangeBrush({ ...brush, strength: Number(e.target.value) })}
                className="w-full accent-[#a8d47b] cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11.5px] text-[#a7b7a7]">Falloff</label>
                <select
                  value={brush.falloff}
                  onChange={(e) => onChangeBrush({ ...brush, falloff: e.target.value as SculptFalloffId })}
                  className={inputBase}
                >
                  <option value="smooth">Smooth</option>
                  <option value="linear">Linear</option>
                  <option value="flat">Flat</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11.5px] text-[#a7b7a7]">Target Height (m)</label>
                <input
                  type="number"
                  step={0.5}
                  min={-10}
                  max={40}
                  value={brush.targetHeight}
                  onChange={(e) => onChangeBrush({ ...brush, targetHeight: Number(e.target.value) })}
                  className={`${inputBase} font-mono-nums`}
                />
              </div>
            </div>

            {brush.tool === 'terrace' && (
              <div>
                <label className="mb-1 flex justify-between text-[12px] text-[#d9e5d5]">
                  <span>Terrace Steps</span>
                  <span className="font-mono-nums text-[#a8d47b]">{brush.terraceSteps}</span>
                </label>
                <input
                  type="range"
                  min={2}
                  max={10}
                  step={1}
                  value={brush.terraceSteps}
                  onChange={(e) => onChangeBrush({ ...brush, terraceSteps: Number(e.target.value) })}
                  className="w-full accent-[#a8d47b] cursor-pointer"
                />
              </div>
            )}
          </div>

          {!embeddedInShell && (
            <div className="border-t border-[#243229] pt-2.5">
              <div className="mb-1.5 text-[12px] font-semibold text-[#a7b7a7]">Camera Presets</div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ['perspective', '3D Perspective'],
                    ['top-3d', 'Top 3D'],
                    ['top-2d', 'Top 2D'],
                    ['game', 'Game Camera'],
                  ] as const
                ).map(([presetId, label]) => (
                  <button
                    key={presetId}
                    type="button"
                    onClick={() => onSelectCameraPreset(presetId)}
                    className={`min-h-[38px] rounded-[7px] border text-[11.5px] font-medium cursor-pointer ${
                      cameraPreset === presetId
                        ? 'border-[#a8d47b] bg-[#213325] text-[#e8ffd4]'
                        : 'border-[#34443a] bg-[#18231d] text-[#d0ded0]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="border-t border-[#243229] pt-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold text-[#a7b7a7]">Mountain Snow &amp; Volcano</span>
              <button
                type="button"
                aria-pressed={Boolean(project.settings.ground.mountainSnow)}
                onClick={() =>
                  onChangeGroundSettings?.({
                    ...project.settings.ground,
                    mountainSnow: !project.settings.ground.mountainSnow,
                  })
                }
                className={`rounded-[6px] border px-2 py-0.5 text-[10.5px] font-semibold cursor-pointer ${
                  project.settings.ground.mountainSnow
                    ? 'border-[#9fd6ee] bg-[#16303b] text-[#e6f7ff]'
                    : 'border-[#34443a] bg-[#18231d] text-[#a7b7a7]'
                }`}
              >
                Snow: {project.settings.ground.mountainSnow ? 'ON' : 'OFF'}
              </button>
            </div>

            {project.settings.ground.mountainSnow && (
              <div>
                <label className="mb-0.5 flex justify-between text-[11px] text-[#d9e5d5]">
                  <span>Snow Line Height</span>
                  <span className="font-mono-nums text-[#9fd6ee]">
                    {(project.settings.ground.mountainSnowHeight ?? 4.2).toFixed(1)}m
                  </span>
                </label>
                <input
                  type="range"
                  min={1.5}
                  max={14}
                  step={0.5}
                  value={project.settings.ground.mountainSnowHeight ?? 4.2}
                  onChange={(e) =>
                    onChangeGroundSettings?.({
                      ...project.settings.ground,
                      mountainSnowHeight: Number(e.target.value),
                    })
                  }
                  className="w-full accent-[#9fd6ee] cursor-pointer"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onChangeGroundSettings?.({
                    ...project.settings.ground,
                    surface: 'lava',
                    mountainSnow: false,
                  })
                }
                className={`rounded-[7px] border py-1.5 text-[11px] font-medium cursor-pointer ${
                  project.settings.ground.surface === 'lava'
                    ? 'border-[#e85d22] bg-[#361c12] text-[#ffd7c2]'
                    : 'border-[#34443a] bg-[#18231d] text-[#d0ded0]'
                }`}
              >
                Lava Surface
              </button>
              <button
                type="button"
                onClick={() =>
                  onChangeGroundSettings?.({
                    ...project.settings.ground,
                    surface: 'ash',
                  })
                }
                className={`rounded-[7px] border py-1.5 text-[11px] font-medium cursor-pointer ${
                  project.settings.ground.surface === 'ash'
                    ? 'border-[#a8d47b] bg-[#26262a] text-[#edf4e9]'
                    : 'border-[#34443a] bg-[#18231d] text-[#d0ded0]'
                }`}
              >
                Volcanic Ash
              </button>
              <button
                type="button"
                onClick={() => {
                  onChangeBrush({ ...brush, tool: 'mountain-stamp' });
                  if (interactionMode !== 'sculpt') onChangeInteractionMode('sculpt');
                }}
                className="rounded-[7px] border border-[#34443a] bg-[#18231d] py-1.5 text-[11px] font-medium text-[#d0ded0] hover:border-[#a8d47b] cursor-pointer"
              >
                Mountain Stamp
              </button>
              <button
                type="button"
                onClick={() => {
                  onChangeBrush({ ...brush, tool: 'crater' });
                  if (interactionMode !== 'sculpt') onChangeInteractionMode('sculpt');
                }}
                className="rounded-[7px] border border-[#34443a] bg-[#18231d] py-1.5 text-[11px] font-medium text-[#d0ded0] hover:border-[#e85d22] cursor-pointer"
              >
                Volcano Crater
              </button>
            </div>
          </div>

          <div className="flex justify-between border-t border-[#243229] pt-2 text-[11.5px] text-[#a7b7a7]">
            <span>Non-destructive deltas</span>
            <span className="font-mono-nums text-[#a8d47b]">
              {modifiedDeltaVertices.toLocaleString()} verts · {project.terrain.sculptOperations.length} ops
            </span>
          </div>
        </div>
      )}

      {/* Section: Water Editor (Rivers, Lakes & Coast) */}
      {openSection === 'water' && (
        <div className="space-y-3 rounded-[10px] border border-[#34443a] bg-[#101913] p-3 text-[12px]">
          <div className="flex items-center justify-between">
            <h2 className="text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
              Rivers, Lakes &amp; Coast
            </h2>
            <span className="font-mono-nums text-[11px] text-[#6fd0c8]">
              {project.water.rivers.length}R · {project.water.lakes.length}L
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                if (waterDrawMode === 'river') {
                  onSetWaterDrawMode(null);
                } else {
                  if (interactionMode !== 'camera') onChangeInteractionMode('camera');
                  onSetWaterDrawMode('river');
                }
              }}
              className={`min-h-[42px] rounded-[8px] border px-2 text-[12px] font-semibold cursor-pointer ${
                waterDrawMode === 'river'
                  ? 'border-[#45d1e6] bg-[#163640] text-[#d9fbff]'
                  : 'border-[#34443a] bg-[#18231d] text-[#edf4e9]'
              }`}
            >
              {waterDrawMode === 'river' ? 'Stop Drawing River' : 'Draw River Path'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (waterDrawMode === 'lake') {
                  onSetWaterDrawMode(null);
                } else {
                  if (interactionMode !== 'camera') onChangeInteractionMode('camera');
                  onSetWaterDrawMode('lake');
                }
              }}
              className={`min-h-[42px] rounded-[8px] border px-2 text-[12px] font-semibold cursor-pointer ${
                waterDrawMode === 'lake'
                  ? 'border-[#45d1e6] bg-[#163640] text-[#d9fbff]'
                  : 'border-[#34443a] bg-[#18231d] text-[#edf4e9]'
              }`}
            >
              {waterDrawMode === 'lake' ? 'Stop Drawing Lake' : 'Draw Lake Polygon'}
            </button>
          </div>

          {waterDrawMode && (
            <div className="space-y-2 rounded-[8px] border border-[#45d1e6]/45 bg-[#11252c] p-2.5">
              <div className="flex items-center justify-between text-[11.5px] text-[#c4f3fa]">
                <span>
                  Click terrain to add {waterDrawMode === 'river' ? 'upstream -> downstream' : 'lake boundary'} points
                </span>
                <span className="font-mono-nums font-bold">{waterDraftPoints.length} pts</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  disabled={waterDraftPoints.length === 0}
                  onClick={onUndoWaterDraftPoint}
                  className={`${btnBase} min-h-[38px] text-[11.5px]`}
                >
                  Undo Pt
                </button>
                <button
                  type="button"
                  disabled={waterDraftPoints.length === 0}
                  onClick={onClearWaterDraft}
                  className={`${btnBase} min-h-[38px] text-[11.5px]`}
                >
                  Clear
                </button>
                <button
                  type="button"
                  disabled={waterDraftPoints.length < (waterDrawMode === 'river' ? 2 : 3)}
                  onClick={onCommitWaterDraft}
                  className={`${btnPrimary} min-h-[38px] text-[11.5px]`}
                >
                  Build {waterDrawMode === 'river' ? 'River' : 'Lake'}
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 gap-1.5">
            <button type="button" onClick={onAddQuickSampleRiver} className={`${btnBase} min-h-[38px] px-1.5 text-[11px]`}>
              + Sample River
            </button>
            <button
              type="button"
              onClick={() => onAddQuickSampleLake('mountain')}
              className={`${btnBase} min-h-[38px] px-1.5 text-[11px]`}
            >
              + Mtn Lake
            </button>
            <button
              type="button"
              onClick={() => onAddQuickSampleLake('coastal')}
              className={`${btnBase} min-h-[38px] px-1.5 text-[11px]`}
            >
              + Coast Lake
            </button>
          </div>

          {/* Rivers List & Selected River Controls */}
          <div className="space-y-2 border-t border-[#243229] pt-2.5">
            <div className="text-[11.5px] font-semibold text-[#a7b7a7]">Rivers ({project.water.rivers.length})</div>
            {project.water.rivers.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {project.water.rivers.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setSelectedRiverId(r.id)}
                    className={`rounded-[6px] border px-2 py-1 text-[11px] cursor-pointer ${
                      activeRiver?.id === r.id
                        ? 'border-[#45d1e6] bg-[#163640] text-[#e6fcff]'
                        : 'border-[#34443a] bg-[#18231d] text-[#b8c8b8]'
                    }`}
                  >
                    {r.name}
                  </button>
                ))}
              </div>
            )}

            {activeRiver && (
              <div className="space-y-2 rounded-[8px] border border-[#28362c] bg-[#152019] p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-[#edf4e9]">{activeRiver.name}</span>
                  <button
                    type="button"
                    onClick={() => onDeleteRiver(activeRiver.id)}
                    className="rounded border border-[#6e3541] bg-[#361a21] px-2 py-0.5 text-[10.5px] text-[#f4b0bf] cursor-pointer"
                  >
                    Delete
                  </button>
                </div>

                <label className="flex items-center justify-between gap-2 rounded border border-[#243229] bg-[#101913] px-2 py-1.5 cursor-pointer">
                  <span className="text-[11.5px] text-[#d9e5d5]">Carve Terrain Channel</span>
                  <input
                    type="checkbox"
                    checked={activeRiver.carveTerrain}
                    onChange={(e) => onUpdateRiver(activeRiver.id, { carveTerrain: e.target.checked })}
                    className="h-4 w-4 accent-[#45d1e6]"
                  />
                </label>

                <div>
                  <label className="mb-0.5 flex justify-between text-[11.5px] text-[#d9e5d5]">
                    <span>Width</span>
                    <span className="font-mono-nums text-[#6fd0c8]">{activeRiver.width.toFixed(1)}m</span>
                  </label>
                  <input
                    type="range"
                    min={1.2}
                    max={14}
                    step={0.2}
                    value={activeRiver.width}
                    onChange={(e) => onUpdateRiver(activeRiver.id, { width: Number(e.target.value) })}
                    className="w-full accent-[#45d1e6] cursor-pointer"
                  />
                </div>

                <div>
                  <label className="mb-0.5 flex justify-between text-[11.5px] text-[#d9e5d5]">
                    <span>Channel Depth</span>
                    <span className="font-mono-nums text-[#6fd0c8]">{activeRiver.depth.toFixed(2)}m</span>
                  </label>
                  <input
                    type="range"
                    min={0.4}
                    max={4.5}
                    step={0.1}
                    value={activeRiver.depth}
                    onChange={(e) => onUpdateRiver(activeRiver.id, { depth: Number(e.target.value) })}
                    className="w-full accent-[#45d1e6] cursor-pointer"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-0.5 flex justify-between text-[11px] text-[#c7d6c7]">
                      <span>Bank Blend</span>
                      <span className="font-mono-nums text-[#6fd0c8]">{activeRiver.bankWidth.toFixed(1)}m</span>
                    </label>
                    <input
                      type="range"
                      min={1}
                      max={10}
                      step={0.5}
                      value={activeRiver.bankWidth}
                      onChange={(e) => onUpdateRiver(activeRiver.id, { bankWidth: Number(e.target.value) })}
                      className="w-full accent-[#45d1e6] cursor-pointer"
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 flex justify-between text-[11px] text-[#c7d6c7]">
                      <span>Flow Speed</span>
                      <span className="font-mono-nums text-[#6fd0c8]">{activeRiver.flowSpeed.toFixed(1)}×</span>
                    </label>
                    <input
                      type="range"
                      min={0.2}
                      max={3}
                      step={0.1}
                      value={activeRiver.flowSpeed}
                      onChange={(e) => onUpdateRiver(activeRiver.id, { flowSpeed: Number(e.target.value) })}
                      className="w-full accent-[#45d1e6] cursor-pointer"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-0.5 flex justify-between text-[11px] text-[#c7d6c7]">
                    <span>Water Level (Pull Water)</span>
                    <span className="font-mono-nums text-[#6fd0c8]">
                      {activeRiver.waterLevelOffset >= 0 ? '+' : ''}
                      {activeRiver.waterLevelOffset.toFixed(2)}m
                    </span>
                  </label>
                  <input
                    type="range"
                    min={-1.2}
                    max={1.2}
                    step={0.05}
                    value={activeRiver.waterLevelOffset}
                    onChange={(e) =>
                      onUpdateRiver(activeRiver.id, { waterLevelOffset: Number(e.target.value) })
                    }
                    className="w-full accent-[#45d1e6] cursor-pointer"
                  />
                  <div className="mt-1 grid grid-cols-3 gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateRiver(activeRiver.id, {
                          waterLevelOffset: Math.max(-1.2, +(activeRiver.waterLevelOffset - 0.2).toFixed(2)),
                        })
                      }
                      className="rounded border border-[#34443a] bg-[#18231d] py-1 text-[10.5px] text-[#c7d6c7] hover:border-[#45d1e6] cursor-pointer"
                    >
                      Lower -0.2m
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateRiver(activeRiver.id, {
                          carveTerrain: true,
                          waterLevelOffset: 0.05,
                        })
                      }
                      className="rounded border border-[#45d1e6]/50 bg-[#163640] py-1 text-[10.5px] font-medium text-[#d9fbff] cursor-pointer"
                    >
                      Fill Water
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateRiver(activeRiver.id, {
                          waterLevelOffset: Math.min(1.2, +(activeRiver.waterLevelOffset + 0.2).toFixed(2)),
                        })
                      }
                      className="rounded border border-[#34443a] bg-[#18231d] py-1 text-[10.5px] text-[#c7d6c7] hover:border-[#45d1e6] cursor-pointer"
                    >
                      Pull +0.2m
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Lakes List & Selected Lake Controls */}
          <div className="space-y-2 border-t border-[#243229] pt-2.5">
            <div className="text-[11.5px] font-semibold text-[#a7b7a7]">Lakes ({project.water.lakes.length})</div>
            {project.water.lakes.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {project.water.lakes.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => setSelectedLakeId(l.id)}
                    className={`rounded-[6px] border px-2 py-1 text-[11px] cursor-pointer ${
                      activeLake?.id === l.id
                        ? 'border-[#45d1e6] bg-[#163640] text-[#e6fcff]'
                        : 'border-[#34443a] bg-[#18231d] text-[#b8c8b8]'
                    }`}
                  >
                    {l.name}
                  </button>
                ))}
              </div>
            )}

            {activeLake && (
              <div className="space-y-2 rounded-[8px] border border-[#28362c] bg-[#152019] p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-[#edf4e9]">{activeLake.name}</span>
                  <button
                    type="button"
                    onClick={() => onDeleteLake(activeLake.id)}
                    className="rounded border border-[#6e3541] bg-[#361a21] px-2 py-0.5 text-[10.5px] text-[#f4b0bf] cursor-pointer"
                  >
                    Delete
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-[#a7b7a7]">Lake Type</label>
                    <select
                      value={activeLake.kind}
                      onChange={(e) =>
                        onUpdateLake(activeLake.id, { kind: e.target.value as 'mountain' | 'coastal' })
                      }
                      className={inputBase}
                    >
                      <option value="mountain">Mountain</option>
                      <option value="coastal">Coastal</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[#a7b7a7]">Water Level (m)</label>
                    <input
                      type="number"
                      step={0.2}
                      min={-6}
                      max={20}
                      value={activeLake.waterLevel}
                      onChange={(e) => onUpdateLake(activeLake.id, { waterLevel: Number(e.target.value) })}
                      className={`${inputBase} font-mono-nums`}
                    />
                  </div>
                </div>

                <label className="flex items-center justify-between gap-2 rounded border border-[#243229] bg-[#101913] px-2 py-1.5 cursor-pointer">
                  <span className="text-[11.5px] text-[#d9e5d5]">Carve Lake Basin</span>
                  <input
                    type="checkbox"
                    checked={activeLake.carveTerrain}
                    onChange={(e) => onUpdateLake(activeLake.id, { carveTerrain: e.target.checked })}
                    className="h-4 w-4 accent-[#45d1e6]"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-0.5 flex justify-between text-[11px] text-[#c7d6c7]">
                      <span>Depth</span>
                      <span className="font-mono-nums text-[#6fd0c8]">{activeLake.depth.toFixed(1)}m</span>
                    </label>
                    <input
                      type="range"
                      min={0.5}
                      max={6}
                      step={0.1}
                      value={activeLake.depth}
                      onChange={(e) => onUpdateLake(activeLake.id, { depth: Number(e.target.value) })}
                      className="w-full accent-[#45d1e6] cursor-pointer"
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 flex justify-between text-[11px] text-[#c7d6c7]">
                      <span>Bank Blend</span>
                      <span className="font-mono-nums text-[#6fd0c8]">{activeLake.bankWidth.toFixed(1)}m</span>
                    </label>
                    <input
                      type="range"
                      min={1}
                      max={10}
                      step={0.5}
                      value={activeLake.bankWidth}
                      onChange={(e) => onUpdateLake(activeLake.id, { bankWidth: Number(e.target.value) })}
                      className="w-full accent-[#45d1e6] cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Ocean Sea Level & Coast Style */}
          <div className="space-y-2 border-t border-[#243229] pt-2.5">
            <div>
              <label className="mb-0.5 flex justify-between text-[11.5px] text-[#d9e5d5]">
                <span>Global Sea Level</span>
                <span className="font-mono-nums text-[#6fd0c8]">{project.settings.seaLevel.toFixed(2)}m</span>
              </label>
              <input
                type="range"
                min={-3}
                max={4}
                step={0.1}
                value={project.settings.seaLevel}
                onChange={(e) => onChangeSeaLevel(Number(e.target.value))}
                className="w-full accent-[#45d1e6] cursor-pointer"
              />
            </div>

            {primaryIsland && (
              <div className="space-y-2 rounded-[8px] border border-[#28362c] bg-[#152019] p-2.5">
                <div className="text-[11px] font-semibold text-[#a7b7a7]">
                  Coast Shaping ({primaryIsland.name})
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-[#a7b7a7]">Coast Style</label>
                    <select
                      value={primaryIsland.coast.coastStyle}
                      onChange={(e) =>
                        onUpdatePrimaryIslandCoast({ coastStyle: e.target.value as CoastStyleId })
                      }
                      className={inputBase}
                    >
                      <option value="sand">Sandy Beach</option>
                      <option value="mixed">Mixed Shore</option>
                      <option value="rock">Rocky Cove</option>
                      <option value="cliff">Sea Cliff</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-0.5 flex justify-between text-[11px] text-[#c7d6c7]">
                      <span>Beach Width</span>
                      <span className="font-mono-nums text-[#a8d47b]">{primaryIsland.coast.beachWidth}m</span>
                    </label>
                    <input
                      type="range"
                      min={1}
                      max={18}
                      step={1}
                      value={primaryIsland.coast.beachWidth}
                      onChange={(e) =>
                        onUpdatePrimaryIslandCoast({ beachWidth: Number(e.target.value) })
                      }
                      className="w-full accent-[#a8d47b] cursor-pointer"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-0.5 flex justify-between text-[11px] text-[#c7d6c7]">
                    <span>Coast Slope</span>
                    <span className="font-mono-nums text-[#a8d47b]">
                      {primaryIsland.coast.coastSlope.toFixed(2)}
                    </span>
                  </label>
                  <input
                    type="range"
                    min={0.15}
                    max={0.95}
                    step={0.05}
                    value={primaryIsland.coast.coastSlope}
                    onChange={(e) =>
                      onUpdatePrimaryIslandCoast({ coastSlope: Number(e.target.value) })
                    }
                    className="w-full accent-[#a8d47b] cursor-pointer"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Section: Roads & Barriers Adapter */}
      {openSection === 'roads' && (
        <div className="space-y-3 rounded-[10px] border border-[#34443a] bg-[#101913] p-3 text-[12px]">
          <div className="flex items-center justify-between">
            <h2 className="text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
              Roads, Bridges &amp; Fences
            </h2>
            <span className="font-mono-nums text-[11px] text-[#f4d35e]">
              {project.roads.length}R · {project.barriers.length}B
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                if (infraDrawMode === 'road') {
                  onSetInfraDrawMode(null);
                } else {
                  if (interactionMode !== 'camera') onChangeInteractionMode('camera');
                  onSetInfraDrawMode('road');
                }
              }}
              className={`min-h-[42px] rounded-[8px] border px-2 text-[12px] font-semibold cursor-pointer ${
                infraDrawMode === 'road'
                  ? 'border-[#f4d35e] bg-[#362f18] text-[#fff4c4]'
                  : 'border-[#34443a] bg-[#18231d] text-[#edf4e9]'
              }`}
            >
              {infraDrawMode === 'road' ? 'Stop Drawing Road' : 'Draw Road Path'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (infraDrawMode === 'barrier') {
                  onSetInfraDrawMode(null);
                } else {
                  if (interactionMode !== 'camera') onChangeInteractionMode('camera');
                  onSetInfraDrawMode('barrier');
                }
              }}
              className={`min-h-[42px] rounded-[8px] border px-2 text-[12px] font-semibold cursor-pointer ${
                infraDrawMode === 'barrier'
                  ? 'border-[#6fd0c8] bg-[#163640] text-[#d9fbff]'
                  : 'border-[#34443a] bg-[#18231d] text-[#edf4e9]'
              }`}
            >
              {infraDrawMode === 'barrier' ? 'Stop Drawing Fence' : 'Draw Fence / Wall'}
            </button>
          </div>

          {infraDrawMode && (
            <div className="space-y-2 rounded-[8px] border border-[#f4d35e]/45 bg-[#1b1f16] p-2.5">
              <div className="flex items-center justify-between text-[11.5px] text-[#e8eed4]">
                <span>Click terrain points to trace {infraDrawMode}</span>
                <span className="font-mono-nums font-bold">{infraDraftPoints.length} pts</span>
              </div>

              {infraDrawMode === 'road' ? (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-1">
                    {ROAD_STYLE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeRoadStyle(opt.id)}
                        className={`flex items-center gap-1.5 rounded-[6px] border px-2 py-1 text-[11px] cursor-pointer ${
                          roadStyle === opt.id
                            ? 'border-[#a8d47b] bg-[#243425] text-[#e8ffd4]'
                            : 'border-[#34443a] bg-[#141d17] text-[#a7b7a7]'
                        }`}
                      >
                        <span
                          className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: opt.swatch }}
                        />
                        <span className="truncate">{opt.label}</span>
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2 items-center">
                    <div>
                      <label className="mb-0.5 flex justify-between text-[11px] text-[#d9e5d5]">
                        <span>Width</span>
                        <span className="font-mono-nums text-[#a8d47b]">{roadWidth.toFixed(1)}m</span>
                      </label>
                      <input
                        type="range"
                        min={1.4}
                        max={6.5}
                        step={0.2}
                        value={roadWidth}
                        onChange={(e) => onChangeRoadWidth(Number(e.target.value))}
                        className="w-full accent-[#a8d47b] cursor-pointer"
                      />
                    </div>
                    <label className="flex items-center justify-between gap-2 rounded border border-[#243229] bg-[#101913] px-2 py-1.5 cursor-pointer">
                      <span className="text-[11px] text-[#d9e5d5]">Stone Curbs</span>
                      <input
                        type="checkbox"
                        checked={roadCurbs}
                        onChange={onToggleRoadCurbs}
                        className="h-4 w-4 accent-[#a8d47b]"
                      />
                    </label>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-1">
                    {BARRIER_STYLE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeBarrierStyle(opt.id)}
                        className={`flex items-center gap-1.5 rounded-[6px] border px-2 py-1 text-[11px] cursor-pointer ${
                          barrierStyle === opt.id
                            ? 'border-[#6fd0c8] bg-[#163640] text-[#d9fbff]'
                            : 'border-[#34443a] bg-[#141d17] text-[#a7b7a7]'
                        }`}
                      >
                        <span
                          className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: opt.swatch }}
                        />
                        <span className="truncate">{opt.label}</span>
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-0.5 flex justify-between text-[11px] text-[#d9e5d5]">
                        <span>Height</span>
                        <span className="font-mono-nums text-[#6fd0c8]">{barrierHeight.toFixed(2)}m</span>
                      </label>
                      <input
                        type="range"
                        min={0.7}
                        max={2.6}
                        step={0.05}
                        value={barrierHeight}
                        onChange={(e) => onChangeBarrierHeight(Number(e.target.value))}
                        className="w-full accent-[#6fd0c8] cursor-pointer"
                      />
                    </div>
                    <div>
                      <label className="mb-0.5 flex justify-between text-[11px] text-[#d9e5d5]">
                        <span>Spacing</span>
                        <span className="font-mono-nums text-[#6fd0c8]">{barrierSpacing.toFixed(1)}m</span>
                      </label>
                      <input
                        type="range"
                        min={1.2}
                        max={4.5}
                        step={0.2}
                        value={barrierSpacing}
                        onChange={(e) => onChangeBarrierSpacing(Number(e.target.value))}
                        className="w-full accent-[#6fd0c8] cursor-pointer"
                      />
                    </div>
                  </div>
                  <label className="flex items-center justify-between gap-2 rounded border border-[#243229] bg-[#101913] px-2 py-1.5 cursor-pointer">
                    <span className="text-[11px] text-[#d9e5d5]">Closed Enclosure Loop</span>
                    <input
                      type="checkbox"
                      checked={barrierClosed}
                      onChange={onToggleBarrierClosed}
                      className="h-4 w-4 accent-[#6fd0c8]"
                    />
                  </label>
                </div>
              )}

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  disabled={infraDraftPoints.length === 0}
                  onClick={onUndoInfraDraftPoint}
                  className={`${btnBase} min-h-[38px] text-[11.5px]`}
                >
                  Undo Pt
                </button>
                <button
                  type="button"
                  disabled={infraDraftPoints.length === 0}
                  onClick={onClearInfraDraft}
                  className={`${btnBase} min-h-[38px] text-[11.5px]`}
                >
                  Clear
                </button>
                <button
                  type="button"
                  disabled={infraDraftPoints.length < 2}
                  onClick={onCommitInfraDraft}
                  className={`${btnPrimary} min-h-[38px] text-[11.5px]`}
                >
                  Build {infraDrawMode === 'road' ? 'Road' : 'Fence'}
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" onClick={onAddQuickSampleRoad} className={`${btnBase} min-h-[38px] text-[11.5px]`}>
              + Sample Road
            </button>
            <button type="button" onClick={onAddQuickSampleBarrier} className={`${btnBase} min-h-[38px] text-[11.5px]`}>
              + Sample Enclosure
            </button>
          </div>

          <label className="flex items-center justify-between gap-2 rounded-[8px] border border-[#28362c] bg-[#152019] px-2.5 py-2 cursor-pointer">
            <div>
              <div className="font-medium text-[#edf4e9]">Bridge Over Rivers &amp; Shore</div>
              <div className="text-[10.5px] text-[#9eb09e]">
                Smoothly elevates road decks across water crossings
              </div>
            </div>
            <input
              type="checkbox"
              checked={bridgeOverWater}
              onChange={(e) => onToggleBridgeOverWater(e.target.checked)}
              className="h-4 w-4 accent-[#a8d47b]"
            />
          </label>

          {/* Roads List & Editor */}
          <div className="space-y-2 border-t border-[#243229] pt-2.5">
            <div className="text-[11.5px] font-semibold text-[#a7b7a7]">Roads ({project.roads.length})</div>
            {project.roads.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {project.roads.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setSelectedRoadId(r.id)}
                    className={`rounded-[6px] border px-2 py-1 text-[11px] cursor-pointer ${
                      activeRoad?.id === r.id
                        ? 'border-[#f4d35e] bg-[#362f18] text-[#fff4c4]'
                        : 'border-[#34443a] bg-[#18231d] text-[#b8c8b8]'
                    }`}
                  >
                    {r.name}
                  </button>
                ))}
              </div>
            )}

            {activeRoad && (() => {
              const diag = infraReport?.diagnostics.find((d) => d.entityId === activeRoad.id);
              return (
                <div className="space-y-2 rounded-[8px] border border-[#28362c] bg-[#152019] p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-[#edf4e9]">{activeRoad.name}</span>
                    <button
                      type="button"
                      onClick={() => onDeleteRoad(activeRoad.id)}
                      className="rounded border border-[#6e3541] bg-[#361a21] px-2 py-0.5 text-[10.5px] text-[#f4b0bf] cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block text-[11px] text-[#a7b7a7]">Road Style</label>
                      <select
                        value={activeRoad.style}
                        onChange={(e) => onUpdateRoad(activeRoad.id, { style: e.target.value as RoadStyleId })}
                        className={inputBase}
                      >
                        {ROAD_STYLE_OPTIONS.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-0.5 flex justify-between text-[11px] text-[#c7d6c7]">
                        <span>Width</span>
                        <span className="font-mono-nums text-[#a8d47b]">{activeRoad.width.toFixed(1)}m</span>
                      </label>
                      <input
                        type="range"
                        min={1.4}
                        max={6.5}
                        step={0.2}
                        value={activeRoad.width}
                        onChange={(e) => onUpdateRoad(activeRoad.id, { width: Number(e.target.value) })}
                        className="w-full accent-[#a8d47b] cursor-pointer"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <label className="flex flex-1 items-center justify-between gap-2 rounded border border-[#243229] bg-[#101913] px-2 py-1.5 cursor-pointer">
                      <span className="text-[11px] text-[#d9e5d5]">Curbs</span>
                      <input
                        type="checkbox"
                        checked={activeRoad.curbs}
                        onChange={(e) => onUpdateRoad(activeRoad.id, { curbs: e.target.checked })}
                        className="h-4 w-4 accent-[#a8d47b]"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => onGradeTerrainAlongRoad(activeRoad.id)}
                      className={`${btnBase} px-2 py-1.5 text-[11px]`}
                    >
                      Grade Ground
                    </button>
                  </div>

                  {diag && (
                    <div className="space-y-1 rounded border border-[#243229] bg-[#101913] p-2 text-[11px]">
                      <div className="flex justify-between font-mono-nums text-[#a7b7a7]">
                        <span>{diag.lengthMeters}m · {diag.intersectingChunks.length} chunk(s)</span>
                        <span className={diag.maxSlopeDeg > 35 ? 'text-[#f28fad] font-semibold' : 'text-[#a8d47b]'}>
                          Max slope {diag.maxSlopeDeg}°
                        </span>
                      </div>
                      {diag.warnings.map((w, idx) => (
                        <div
                          key={`${w.code}-${idx}`}
                          className={`rounded px-1.5 py-1 text-[10.5px] ${
                            w.code === 'steep-slope'
                              ? 'bg-[#361a21] text-[#f4b0bf]'
                              : 'bg-[#173038] text-[#9de6f5]'
                          }`}
                        >
                          {w.message}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Barriers List & Editor */}
          <div className="space-y-2 border-t border-[#243229] pt-2.5">
            <div className="text-[11.5px] font-semibold text-[#a7b7a7]">Barriers &amp; Walls ({project.barriers.length})</div>
            {project.barriers.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {project.barriers.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setSelectedBarrierId(b.id)}
                    className={`rounded-[6px] border px-2 py-1 text-[11px] cursor-pointer ${
                      activeBarrier?.id === b.id
                        ? 'border-[#6fd0c8] bg-[#163640] text-[#d9fbff]'
                        : 'border-[#34443a] bg-[#18231d] text-[#b8c8b8]'
                    }`}
                  >
                    {b.name}
                  </button>
                ))}
              </div>
            )}

            {activeBarrier && (() => {
              const diag = infraReport?.diagnostics.find((d) => d.entityId === activeBarrier.id);
              return (
                <div className="space-y-2 rounded-[8px] border border-[#28362c] bg-[#152019] p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-[#edf4e9]">{activeBarrier.name}</span>
                    <button
                      type="button"
                      onClick={() => onDeleteBarrier(activeBarrier.id)}
                      className="rounded border border-[#6e3541] bg-[#361a21] px-2 py-0.5 text-[10.5px] text-[#f4b0bf] cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block text-[11px] text-[#a7b7a7]">Barrier Style</label>
                      <select
                        value={activeBarrier.style}
                        onChange={(e) =>
                          onUpdateBarrier(activeBarrier.id, { style: e.target.value as BarrierStyleId })
                        }
                        className={inputBase}
                      >
                        {BARRIER_STYLE_OPTIONS.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-0.5 flex justify-between text-[11px] text-[#c7d6c7]">
                        <span>Height</span>
                        <span className="font-mono-nums text-[#6fd0c8]">{activeBarrier.height.toFixed(2)}m</span>
                      </label>
                      <input
                        type="range"
                        min={0.7}
                        max={2.6}
                        step={0.05}
                        value={activeBarrier.height}
                        onChange={(e) => onUpdateBarrier(activeBarrier.id, { height: Number(e.target.value) })}
                        className="w-full accent-[#6fd0c8] cursor-pointer"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 items-center">
                    <div>
                      <label className="mb-0.5 flex justify-between text-[11px] text-[#c7d6c7]">
                        <span>Spacing</span>
                        <span className="font-mono-nums text-[#6fd0c8]">{activeBarrier.spacing.toFixed(1)}m</span>
                      </label>
                      <input
                        type="range"
                        min={1.2}
                        max={4.5}
                        step={0.2}
                        value={activeBarrier.spacing}
                        onChange={(e) => onUpdateBarrier(activeBarrier.id, { spacing: Number(e.target.value) })}
                        className="w-full accent-[#6fd0c8] cursor-pointer"
                      />
                    </div>
                    <label className="flex items-center justify-between gap-2 rounded border border-[#243229] bg-[#101913] px-2 py-1.5 cursor-pointer">
                      <span className="text-[11px] text-[#d9e5d5]">Closed Loop</span>
                      <input
                        type="checkbox"
                        checked={activeBarrier.closed}
                        onChange={(e) => onUpdateBarrier(activeBarrier.id, { closed: e.target.checked })}
                        className="h-4 w-4 accent-[#6fd0c8]"
                      />
                    </label>
                  </div>

                  {diag && (
                    <div className="space-y-1 rounded border border-[#243229] bg-[#101913] p-2 text-[11px]">
                      <div className="flex justify-between font-mono-nums text-[#a7b7a7]">
                        <span>{diag.lengthMeters}m · {diag.intersectingChunks.length} chunk(s)</span>
                        <span className={diag.maxSlopeDeg > 35 ? 'text-[#f28fad] font-semibold' : 'text-[#6fd0c8]'}>
                          Max slope {diag.maxSlopeDeg}°
                        </span>
                      </div>
                      {diag.warnings.map((w, idx) => (
                        <div
                          key={`${w.code}-${idx}`}
                          className={`rounded px-1.5 py-1 text-[10.5px] ${
                            w.code === 'steep-slope'
                              ? 'bg-[#361a21] text-[#f4b0bf]'
                              : 'bg-[#173038] text-[#9de6f5]'
                          }`}
                        >
                          {w.message}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {infraReport && (
            <div className="flex justify-between border-t border-[#243229] pt-2 font-mono-nums text-[10.5px] text-[#9eb09e]">
              <span>Adapter: {infraReport.rebuiltBuckets.length} rebuilt · {infraReport.skippedBuckets.length} cached</span>
              <span>{infraReport.syncMs}ms</span>
            </div>
          )}
        </div>
      )}

      {/* Section: Biomes & Multi-Surface Blending */}
      {openSection === 'biomes' && (
        <div className="space-y-3 rounded-[10px] border border-[#34443a] bg-[#101913] p-3 text-[12px]">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
              Biome Regions ({project.biomes.length})
            </h2>
            <label className="flex items-center gap-1.5 text-[11px] text-[#c7d6c7] cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={showBiomeOutlines}
                onChange={(e) => onToggleShowBiomeOutlines(e.target.checked)}
                className="h-4 w-4 accent-[#a8d47b]"
              />
              <span>Outlines</span>
            </label>
          </div>

          <div>
            <div className="mb-1.5 text-[11.5px] font-medium text-[#c7d6c7]">Active Biome Preset</div>
            <div className="grid grid-cols-3 gap-1.5">
              {BIOME_PRESET_LIST.map((spec) => {
                const selected = biomeActivePreset === spec.id;
                return (
                  <button
                    key={spec.id}
                    type="button"
                    onClick={() => onChangeBiomePreset(spec.id)}
                    className={`flex min-h-[40px] items-center gap-1.5 rounded-[8px] border px-2 text-[11.5px] font-medium cursor-pointer whitespace-nowrap ${
                      selected
                        ? 'border-[#a8d47b] bg-[#263b27] text-[#e8ffd4]'
                        : 'border-[#34443a] bg-[#18231d] text-[#d9e5d5] hover:border-[#56744c]'
                    }`}
                  >
                    <span
                      className="h-3 w-3 shrink-0 rounded-[3px] border border-white/25"
                      style={{ backgroundColor: spec.swatch }}
                    />
                    <span className="truncate">{spec.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onSetBiomeDrawMode(biomeDrawMode === 'polygon' ? null : 'polygon')}
              className={`min-h-[40px] rounded-[8px] border px-2 text-[12px] font-semibold cursor-pointer whitespace-nowrap ${
                biomeDrawMode === 'polygon'
                  ? 'border-[#8ee67e] bg-[#1b3622] text-[#d9ffd0]'
                  : 'border-[#34443a] bg-[#18231d] text-[#d9e5d5] hover:border-[#8ee67e]'
              }`}
            >
              {biomeDrawMode === 'polygon' ? 'Stop Polygon' : 'Draw Polygon'}
            </button>
            <button
              type="button"
              onClick={() => onSetBiomeDrawMode(biomeDrawMode === 'brush' ? null : 'brush')}
              className={`min-h-[40px] rounded-[8px] border px-2 text-[12px] font-semibold cursor-pointer whitespace-nowrap ${
                biomeDrawMode === 'brush'
                  ? 'border-[#8ee67e] bg-[#1b3622] text-[#d9ffd0]'
                  : 'border-[#34443a] bg-[#18231d] text-[#d9e5d5] hover:border-[#8ee67e]'
              }`}
            >
              {biomeDrawMode === 'brush' ? 'Stop Brush' : 'Paint Brush'}
            </button>
          </div>

          {biomeDrawMode === 'brush' && (
            <div className="space-y-1.5 rounded-[8px] border border-[#2f5737] bg-[#142518] p-2.5">
              <label className="flex justify-between text-[11.5px] text-[#d9ffd0]">
                <span>Biome Brush Radius</span>
                <span className="font-mono-nums text-[#8ee67e]">{biomeBrushRadius}m</span>
              </label>
              <input
                type="range"
                min={4}
                max={36}
                step={1}
                value={biomeBrushRadius}
                onChange={(e) => onChangeBiomeBrushRadius(Number(e.target.value))}
                className="w-full accent-[#8ee67e] cursor-pointer"
              />
              <div className="text-[11px] text-[#a7cca3]">
                Drag over terrain to paint a {getBiomePresetSpec(biomeActivePreset).label} region or expand the selected unlocked biome.
              </div>
            </div>
          )}

          {biomeDrawMode === 'polygon' && (
            <div className="space-y-2 rounded-[8px] border border-[#2f5737] bg-[#142518] p-2.5">
              <div className="flex items-center justify-between text-[11px] text-[#d9ffd0]">
                <span>Click terrain for {getBiomePresetSpec(biomeActivePreset).label} polygon</span>
                <span className="font-mono-nums font-semibold">{biomeDraftPoints.length} pts</span>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={biomeDraftPoints.length < 3}
                  onClick={onCommitBiomeDraft}
                  className={`${btnPrimary} min-h-[40px] flex-1 whitespace-nowrap`}
                >
                  Create Biome
                </button>
                <button
                  type="button"
                  disabled={biomeDraftPoints.length === 0}
                  onClick={onUndoBiomeDraftPoint}
                  className={`${btnBase} min-h-[40px] whitespace-nowrap`}
                >
                  Undo Pt
                </button>
                <button
                  type="button"
                  onClick={onClearBiomeDraft}
                  className={`${btnBase} min-h-[40px] whitespace-nowrap`}
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={onAddSampleBiomes}
            className={`${btnBase} min-h-[40px] w-full whitespace-nowrap`}
          >
            + Add Sample Forest &amp; Volcanic Biomes
          </button>

          {project.biomes.length > 0 ? (
            <div className="space-y-1.5 border-t border-[#243229] pt-2.5">
              <div className="max-h-36 space-y-1 overflow-y-auto pr-0.5">
                {project.biomes.map((b) => {
                  const spec = getBiomePresetSpec(b.preset);
                  const isSel = activeBiome?.id === b.id;
                  return (
                    <div
                      key={b.id}
                      className={`flex min-h-[40px] items-center justify-between gap-1.5 rounded-[8px] border px-2 py-1 ${
                        isSel
                          ? 'border-[#a8d47b] bg-[#213325]'
                          : 'border-[#26342a] bg-[#152019] hover:border-[#466149]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectBiome(b.id)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                      >
                        <span
                          className="h-3 w-3 shrink-0 rounded-[3px] border border-white/25"
                          style={{ backgroundColor: spec.swatch }}
                        />
                        <span className="truncate text-[12px] font-medium text-[#edf4e9]">
                          {b.name}
                        </span>
                      </button>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onUpdateBiome(b.id, { enabled: !b.enabled })}
                          className={`min-h-[30px] rounded px-1.5 text-[10.5px] cursor-pointer whitespace-nowrap ${
                            b.enabled
                              ? 'bg-[#253b27] text-[#cbe9a7]'
                              : 'bg-[#1f2622] text-[#7f8f80]'
                          }`}
                        >
                          {b.enabled ? 'Shown' : 'Hidden'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateBiome(b.id, { locked: !b.locked })}
                          className={`min-h-[30px] rounded px-1.5 text-[10.5px] cursor-pointer whitespace-nowrap ${
                            b.locked
                              ? 'bg-[#3b2025] text-[#f28fad]'
                              : 'bg-[#1f2622] text-[#a7b7a7]'
                          }`}
                        >
                          {b.locked ? 'Locked' : 'Free'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {activeBiome && (
                <div className="space-y-2.5 rounded-[8px] border border-[#28362c] bg-[#152019] p-2.5">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                    <input
                      type="text"
                      value={activeBiome.name}
                      disabled={activeBiome.locked}
                      onChange={(e) => onUpdateBiome(activeBiome.id, { name: e.target.value })}
                      className={inputBase}
                    />
                    <select
                      value={activeBiome.preset}
                      disabled={activeBiome.locked}
                      onChange={(e) =>
                        onUpdateBiome(activeBiome.id, { preset: e.target.value as BiomePresetId })
                      }
                      className={`${inputBase} w-auto`}
                    >
                      {BIOME_PRESET_LIST.map((spec) => (
                        <option key={spec.id} value={spec.id}>
                          {spec.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 flex justify-between text-[11.5px] text-[#c7d6c7]">
                      <span>Blend Width</span>
                      <span className="font-mono-nums text-[#a8d47b]">
                        {activeBiome.blendWidth.toFixed(1)}m
                      </span>
                    </label>
                    <input
                      type="range"
                      min={1}
                      max={32}
                      step={0.5}
                      disabled={activeBiome.locked}
                      value={activeBiome.blendWidth}
                      onChange={(e) =>
                        onUpdateBiome(activeBiome.id, { blendWidth: Number(e.target.value) })
                      }
                      className="w-full accent-[#a8d47b] cursor-pointer"
                    />
                  </div>

                  <div>
                    <label className="mb-1 flex justify-between text-[11.5px] text-[#c7d6c7]">
                      <span>Transition Noise</span>
                      <span className="font-mono-nums text-[#a8d47b]">
                        {Math.round(activeBiome.transitionNoise * 100)}%
                      </span>
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      disabled={activeBiome.locked}
                      value={activeBiome.transitionNoise}
                      onChange={(e) =>
                        onUpdateBiome(activeBiome.id, { transitionNoise: Number(e.target.value) })
                      }
                      className="w-full accent-[#a8d47b] cursor-pointer"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block text-[11px] text-[#a7b7a7]">Primary Surface Rule</label>
                      <select
                        value={activeBiome.surfaceRules[0]?.surface ?? 'grass'}
                        disabled={activeBiome.locked}
                        onChange={(e) => {
                          const nextSurface = e.target.value as GroundTextureId;
                          const nextRules = activeBiome.surfaceRules.length
                            ? activeBiome.surfaceRules.map((r, i) =>
                                i === 0 ? { ...r, surface: nextSurface } : r,
                              )
                            : [
                                {
                                  surface: nextSurface,
                                  minSlope: 0,
                                  maxSlope: 0.45,
                                  minHeight: -2,
                                  maxHeight: 30,
                                  weight: 0.85,
                                },
                              ];
                          onUpdateBiome(activeBiome.id, { surfaceRules: nextRules });
                        }}
                        className={inputBase}
                      >
                        <option value="grass">Grass</option>
                        <option value="soil">Soil</option>
                        <option value="sand">Sand</option>
                        <option value="rock">Rock</option>
                        <option value="cobble">Cobble</option>
                        <option value="snow">Snow</option>
                        <option value="ash">Ash</option>
                      </select>
                    </div>
                    <div className="flex flex-col justify-end">
                      <div className="rounded border border-[#243229] bg-[#101913] px-2 py-2 font-mono-nums text-[11px] text-[#a7b7a7]">
                        {activeBiome.boundary.length} pts · Seed #{activeBiome.seed}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => onDuplicateBiome(activeBiome.id)}
                      className={`${btnBase} min-h-[40px] px-2 text-[11.5px] whitespace-nowrap`}
                    >
                      Duplicate
                    </button>
                    <button
                      type="button"
                      disabled={activeBiome.locked}
                      onClick={() => onSplitBiome(activeBiome.id)}
                      className={`${btnBase} min-h-[40px] px-2 text-[11.5px] whitespace-nowrap`}
                    >
                      Split
                    </button>
                    <button
                      type="button"
                      disabled={activeBiome.locked}
                      onClick={() => onDeleteBiome(activeBiome.id)}
                      className="min-h-[40px] rounded-[8px] border border-[#6e3541] bg-[#361a21] px-2 text-[11.5px] font-medium text-[#f4b0bf] cursor-pointer disabled:opacity-45 whitespace-nowrap"
                    >
                      Delete
                    </button>
                  </div>

                  {mergeCandidates.length > 0 && (
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-1.5 border-t border-[#243229] pt-2">
                      <select
                        value={effectiveMergeTargetId}
                        disabled={activeBiome.locked}
                        onChange={(e) => setMergeTargetBiomeId(e.target.value)}
                        className={inputBase}
                      >
                        {mergeCandidates.map((c) => (
                          <option key={c.id} value={c.id}>
                            Merge with: {c.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={activeBiome.locked || !effectiveMergeTargetId}
                        onClick={() => {
                          if (effectiveMergeTargetId) {
                            onMergeBiomes(activeBiome.id, effectiveMergeTargetId);
                          }
                        }}
                        className={`${btnPrimary} min-h-[40px] whitespace-nowrap`}
                      >
                        Merge
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-[8px] border border-[#26342a] bg-[#152019] p-2.5 text-[11.5px] text-[#a7b7a7]">
              No biome regions yet. Draw a polygon, paint with the brush, or add the sample Forest + Volcanic biomes.
            </div>
          )}
        </div>
      )}

      {/* Section: Nature Painter & Biome Scatter */}
      {openSection === 'nature' && (
        <div className="space-y-3 rounded-[10px] border border-[#34443a] bg-[#101913] p-3 text-[12px]">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
              Nature Painter ({natureCount.toLocaleString()})
            </h2>
            <span className="font-mono-nums text-[11px] text-[#7be39b]">
              {instancerStats
                ? `${instancerStats.batchCount} batches · ${instancerStats.batchedDrawCalls} DC`
                : 'Exclusion Ready'}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {(
              [
                [null, 'Cam'],
                ['paint', 'Paint'],
                ['erase', 'Erase'],
                ['replace', 'Replace'],
              ] as const
            ).map(([modeVal, label]) => {
              const active = natureMode === modeVal;
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => onSetNatureMode(modeVal)}
                  className={`min-h-[40px] rounded-[8px] border px-1.5 text-[11.5px] font-semibold cursor-pointer whitespace-nowrap ${
                    active
                      ? modeVal === 'erase'
                        ? 'border-[#f28fad] bg-[#361a21] text-[#ffdce5]'
                        : modeVal === 'replace'
                          ? 'border-[#f4d35e] bg-[#362f18] text-[#fff4c4]'
                          : modeVal === 'paint'
                            ? 'border-[#7be39b] bg-[#183823] text-[#dcffe7]'
                            : 'border-[#a8d47b] bg-[#213325] text-[#e8ffd4]'
                      : 'border-[#34443a] bg-[#18231d] text-[#d9e5d5] hover:border-[#6f9456]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div>
            <label className="mb-1 block text-[11.5px] text-[#c7d6c7]">Vegetation / Rock Preset</label>
            <select
              value={natureBrush.presetId}
              onChange={(e) => onChangeNatureBrush({ ...natureBrush, presetId: e.target.value })}
              className={inputBase}
            >
              {natureCatalog.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.category}{item.source === 'library' ? ' · Lib' : ''})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2 border-t border-[#243229] pt-2.5">
            <div>
              <label className="mb-0.5 flex justify-between text-[11.5px] text-[#d9e5d5]">
                <span>Brush Radius</span>
                <span className="font-mono-nums text-[#7be39b]">{natureBrush.radius}m</span>
              </label>
              <input
                type="range"
                min={2}
                max={32}
                step={1}
                value={natureBrush.radius}
                onChange={(e) =>
                  onChangeNatureBrush({ ...natureBrush, radius: Number(e.target.value) })
                }
                className="w-full accent-[#7be39b] cursor-pointer"
              />
            </div>

            <div>
              <label className="mb-0.5 flex justify-between text-[11.5px] text-[#d9e5d5]">
                <span>Stroke Density</span>
                <span className="font-mono-nums text-[#7be39b]">{natureBrush.density}%</span>
              </label>
              <input
                type="range"
                min={10}
                max={100}
                step={5}
                value={natureBrush.density}
                onChange={(e) =>
                  onChangeNatureBrush({ ...natureBrush, density: Number(e.target.value) })
                }
                className="w-full accent-[#7be39b] cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-0.5 flex justify-between text-[11px] text-[#c7d6c7]">
                  <span>Scale</span>
                  <span className="font-mono-nums text-[#7be39b]">
                    {natureBrush.scale.toFixed(2)}×
                  </span>
                </label>
                <input
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  value={natureBrush.scale}
                  onChange={(e) =>
                    onChangeNatureBrush({ ...natureBrush, scale: Number(e.target.value) })
                  }
                  className="w-full accent-[#7be39b] cursor-pointer"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[#a7b7a7]">Exclusion Rule</label>
                <select
                  value={natureBrush.exclusionRule}
                  onChange={(e) =>
                    onChangeNatureBrush({
                      ...natureBrush,
                      exclusionRule: e.target.value as ExclusionRulePreset,
                    })
                  }
                  className={inputBase}
                >
                  <option value="default">Default (Strict Roads/Water)</option>
                  <option value="strict">Strict Wide Margin</option>
                  <option value="foliage-edge-allowed">Foliage Edge Allowed</option>
                  <option value="small-prop">Small Prop</option>
                </select>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 border-t border-[#243229] pt-2.5 text-[11px]">
            <label className="flex min-h-[38px] items-center justify-between gap-2 rounded border border-[#243229] bg-[#152019] px-2 cursor-pointer">
              <span className="text-[#d9e5d5]">Mix Biome Assets</span>
              <input
                type="checkbox"
                checked={natureBrush.mixBiomeAssets}
                onChange={(e) =>
                  onChangeNatureBrush({ ...natureBrush, mixBiomeAssets: e.target.checked })
                }
                className="h-4 w-4 accent-[#7be39b]"
              />
            </label>
            <label className="flex min-h-[38px] items-center justify-between gap-2 rounded border border-[#243229] bg-[#152019] px-2 cursor-pointer">
              <span className="text-[#d9e5d5]">Respect Biomes</span>
              <input
                type="checkbox"
                checked={natureBrush.respectBiomes}
                onChange={(e) =>
                  onChangeNatureBrush({ ...natureBrush, respectBiomes: e.target.checked })
                }
                className="h-4 w-4 accent-[#7be39b]"
              />
            </label>
            <label className="flex min-h-[38px] items-center justify-between gap-2 rounded border border-[#243229] bg-[#152019] px-2 cursor-pointer">
              <span className="text-[#d9e5d5]">Understory Clusters</span>
              <input
                type="checkbox"
                checked={natureBrush.clusterUnderstory}
                onChange={(e) =>
                  onChangeNatureBrush({ ...natureBrush, clusterUnderstory: e.target.checked })
                }
                className="h-4 w-4 accent-[#7be39b]"
              />
            </label>
            <label className="flex min-h-[38px] items-center justify-between gap-2 rounded border border-[#243229] bg-[#152019] px-2 cursor-pointer">
              <span className="text-[#d9e5d5]">Random Yaw/Scale</span>
              <input
                type="checkbox"
                checked={natureBrush.randomYaw}
                onChange={(e) =>
                  onChangeNatureBrush({
                    ...natureBrush,
                    randomYaw: e.target.checked,
                    randomScaleJitter: e.target.checked,
                  })
                }
                className="h-4 w-4 accent-[#7be39b]"
              />
            </label>
          </div>

          <div className="space-y-2 border-t border-[#243229] pt-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-semibold text-[#a7b7a7]">World Biome Scatter</span>
              <select
                value={natureScatterDensity}
                onChange={(e) => onChangeNatureScatterDensity(e.target.value as ScatterDensityPreset)}
                className={`${inputBase} w-auto py-1.5 text-[11.5px]`}
              >
                <option value="light">Light</option>
                <option value="medium">Medium</option>
                <option value="lush">Lush</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onScatterWorldNature}
                className={`${btnPrimary} min-h-[40px] whitespace-nowrap`}
              >
                Scatter Biomes
              </button>
              <button
                type="button"
                disabled={natureCount === 0}
                onClick={onClearWorldNature}
                className="min-h-[40px] rounded-[8px] border border-[#6e3541] bg-[#361a21] px-2 text-[12px] font-medium text-[#f4b0bf] cursor-pointer disabled:opacity-45 whitespace-nowrap"
              >
                Clear Nature
              </button>
            </div>
          </div>

          {natureLastReport && (
            <div className="rounded-[8px] border border-[#243229] bg-[#152019] px-2.5 py-2 font-mono-nums text-[11px] text-[#a7b7a7]">
              Last op: +{natureLastReport.added.length} added · -{natureLastReport.removedIds.length} erased ·{' '}
              {natureLastReport.replacedCount} replaced · {natureLastReport.skippedByExclusion} blocked by ExclusionMask
            </div>
          )}
        </div>
      )}

      {/* Section: Buildings, Props & Chunk Instancer */}
      {openSection === 'objects' && (
        <div className="space-y-3 rounded-[10px] border border-[#34443a] bg-[#101913] p-3 text-[12px]">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
              Buildings &amp; Objects ({worldObjectsList.length})
            </h2>
            <span className="font-mono-nums text-[11px] text-[#6fd0c8]">
              {selectedPlacementIds.length} sel
            </span>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {(
              [
                [null, 'Cam'],
                ['select', 'Select'],
                ['place', 'Place'],
                ['move', 'Move'],
              ] as const
            ).map(([modeVal, label]) => {
              const active = objectMode === modeVal;
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => onSetObjectMode(modeVal)}
                  className={`min-h-[40px] rounded-[8px] border px-1.5 text-[11.5px] font-semibold cursor-pointer whitespace-nowrap ${
                    active
                      ? modeVal === 'select'
                        ? 'border-[#f4d35e] bg-[#362f18] text-[#fff4c4]'
                        : modeVal === 'place' || modeVal === 'move'
                          ? 'border-[#6fd0c8] bg-[#163640] text-[#d9fbff]'
                          : 'border-[#a8d47b] bg-[#213325] text-[#e8ffd4]'
                      : 'border-[#34443a] bg-[#18231d] text-[#d9e5d5] hover:border-[#6fd0c8]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            <div>
              <label className="mb-1 block text-[11.5px] text-[#c7d6c7]">Template / Custom GLB</label>
              <select
                value={objectActiveTemplateId}
                onChange={(e) => {
                  const id = e.target.value;
                  const tpl = BUILTIN_OBJECT_TEMPLATES.find((t) => t.id === id);
                  onChangeObjectTemplate(id, tpl?.kind);
                }}
                className={inputBase}
              >
                <optgroup label="Built-in Buildings & Props">
                  {BUILTIN_OBJECT_TEMPLATES.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name} ({tpl.kind})
                    </option>
                  ))}
                </optgroup>
                {customGlbs.length > 0 && (
                  <optgroup label="Imported Custom GLBs">
                    {customGlbs.map((g) => (
                      <option key={g.id} value={`glb:${g.id}`}>
                        GLB · {g.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11.5px] text-[#c7d6c7]">Kind</label>
              <select
                value={objectKind}
                onChange={(e) => onChangeObjectKind(e.target.value as 'building' | 'prop')}
                className={`${inputBase} w-auto`}
              >
                <option value="building">Building</option>
                <option value="prop">Prop</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5 border-t border-[#243229] pt-2 text-[11px]">
            <label className="flex min-h-[38px] items-center justify-between gap-1.5 rounded border border-[#243229] bg-[#152019] px-2 cursor-pointer">
              <span className="text-[#d9e5d5]">Grid Snap</span>
              <input
                type="checkbox"
                checked={objectTransformSettings.snapGrid}
                onChange={(e) =>
                  onChangeObjectTransformSettings({
                    ...objectTransformSettings,
                    snapGrid: e.target.checked,
                  })
                }
                className="h-4 w-4 accent-[#6fd0c8]"
              />
            </label>
            <label className="flex min-h-[38px] items-center justify-between gap-1.5 rounded border border-[#243229] bg-[#152019] px-2 cursor-pointer">
              <span className="text-[#d9e5d5]">Angle Snap</span>
              <input
                type="checkbox"
                checked={objectTransformSettings.snapAngle}
                onChange={(e) =>
                  onChangeObjectTransformSettings({
                    ...objectTransformSettings,
                    snapAngle: e.target.checked,
                  })
                }
                className="h-4 w-4 accent-[#6fd0c8]"
              />
            </label>
            <label className="flex min-h-[38px] items-center justify-between gap-1.5 rounded border border-[#243229] bg-[#152019] px-2 cursor-pointer">
              <span className="text-[#d9e5d5]">Ground Y</span>
              <input
                type="checkbox"
                checked={objectTransformSettings.alignToGround}
                onChange={(e) =>
                  onChangeObjectTransformSettings({
                    ...objectTransformSettings,
                    alignToGround: e.target.checked,
                  })
                }
                className="h-4 w-4 accent-[#6fd0c8]"
              />
            </label>
          </div>

          {selectedPlacements.length > 0 && primarySelectedPlacement && (
            <div className="space-y-2 rounded-[8px] border border-[#4a634b] bg-[#152019] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-semibold text-[#e8ffd4]">
                  {selectedPlacements.length > 1
                    ? `Group (${selectedPlacements.length} selected)`
                    : primarySelectedPlacement.presetName}
                </span>
                <button
                  type="button"
                  onClick={() => onSelectPlacementIds([])}
                  className="rounded border border-[#34443a] bg-[#202d25] px-2 py-0.5 text-[10.5px] text-[#a7b7a7] cursor-pointer"
                >
                  Clear Sel
                </button>
              </div>

              <div className="font-mono-nums text-[10.5px] text-[#a7b7a7]">
                X {primarySelectedPlacement.position.x.toFixed(1)} · Y{' '}
                {primarySelectedPlacement.position.y.toFixed(2)} · Z{' '}
                {primarySelectedPlacement.position.z.toFixed(1)} · Yaw{' '}
                {Math.round((primarySelectedPlacement.rotation.y * 180) / Math.PI)}°
              </div>

              <div className="grid grid-cols-4 gap-1">
                {[-45, -15, 15, 45].map((deg) => (
                  <button
                    key={deg}
                    type="button"
                    onClick={() => onTransformSelectedPlacements({ deltaYawDeg: deg })}
                    className={`${btnBase} min-h-[36px] px-1 text-[11px] font-mono-nums`}
                  >
                    {deg > 0 ? `+${deg}°` : `${deg}°`}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-0.5 flex justify-between text-[11px] text-[#c7d6c7]">
                    <span>Scale</span>
                    <span className="font-mono-nums text-[#6fd0c8]">
                      {primarySelectedPlacement.scale.x.toFixed(2)}×
                    </span>
                  </label>
                  <input
                    type="range"
                    min={0.4}
                    max={3.0}
                    step={0.05}
                    value={primarySelectedPlacement.scale.x}
                    onChange={(e) =>
                      onTransformSelectedPlacements({ scale: Number(e.target.value) })
                    }
                    className="w-full accent-[#6fd0c8] cursor-pointer"
                  />
                </div>
                <div>
                  <label className="mb-0.5 flex justify-between text-[11px] text-[#c7d6c7]">
                    <span>Exclusion Radius</span>
                    <span className="font-mono-nums text-[#6fd0c8]">
                      {(primarySelectedPlacement.footprintRadius ?? 0).toFixed(1)}m
                    </span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={12}
                    step={0.2}
                    value={primarySelectedPlacement.footprintRadius ?? 0}
                    onChange={(e) =>
                      onTransformSelectedPlacements({ footprintRadius: Number(e.target.value) })
                    }
                    className="w-full accent-[#6fd0c8] cursor-pointer"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={onAlignSelectedToGround}
                  className={`${btnBase} min-h-[38px] px-1.5 text-[11px] whitespace-nowrap`}
                >
                  Snap Ground
                </button>
                <button
                  type="button"
                  onClick={onDuplicateSelectedPlacements}
                  className={`${btnBase} min-h-[38px] px-1.5 text-[11px] whitespace-nowrap`}
                >
                  Duplicate
                </button>
                <button
                  type="button"
                  onClick={onDeleteSelectedPlacements}
                  className="min-h-[38px] rounded-[8px] border border-[#6e3541] bg-[#361a21] px-1.5 text-[11px] font-medium text-[#f4b0bf] cursor-pointer whitespace-nowrap"
                >
                  Delete
                </button>
              </div>
            </div>
          )}

          {worldObjectsList.length > 0 && (
            <div className="max-h-28 space-y-1 overflow-y-auto border-t border-[#243229] pt-2 pr-0.5">
              {worldObjectsList.slice(0, 40).map((item) => {
                const isSel = selectedPlacementIds.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectPlacementIds([item.id])}
                    className={`flex w-full items-center justify-between gap-2 rounded-[6px] border px-2 py-1 text-left text-[11px] cursor-pointer ${
                      isSel
                        ? 'border-[#f4d35e] bg-[#2a2717] text-[#fff4c4]'
                        : 'border-[#26342a] bg-[#152019] text-[#d0ded0]'
                    }`}
                  >
                    <span className="truncate font-medium">{item.presetName}</span>
                    <span className="shrink-0 font-mono-nums text-[10px] text-[#9eb09e]">
                      {item.kind} · r={(item.footprintRadius ?? 0).toFixed(1)}m
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Chunk Instancer Performance Settings */}
          <div className="space-y-2 border-t border-[#243229] pt-2.5">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] text-[#a7b7a7]">Instancer Quality</label>
                <select
                  value={worldOptimization.qualityProfile}
                  onChange={(e) =>
                    onChangeWorldOptimization({
                      ...worldOptimization,
                      qualityProfile: e.target.value as IslandQualityProfile,
                    })
                  }
                  className={inputBase}
                >
                  <option value="balanced">Balanced (LOD0/1/2)</option>
                  <option value="high">High Detail</option>
                  <option value="low-draw">Low Draw (LOD2)</option>
                </select>
              </div>
              <div>
                <label className="mb-0.5 flex justify-between text-[11px] text-[#c7d6c7]">
                  <span>Cull Distance</span>
                  <span className="font-mono-nums text-[#6fd0c8]">
                    {worldOptimization.cullDistance}m
                  </span>
                </label>
                <input
                  type="range"
                  min={90}
                  max={420}
                  step={10}
                  value={worldOptimization.cullDistance}
                  onChange={(e) =>
                    onChangeWorldOptimization({
                      ...worldOptimization,
                      cullDistance: Number(e.target.value),
                    })
                  }
                  className="w-full accent-[#6fd0c8] cursor-pointer"
                />
              </div>
            </div>

            {instancerStats && (
              <div className="rounded border border-[#243229] bg-[#152019] px-2 py-1.5 font-mono-nums text-[10.5px] text-[#a7b7a7]">
                Instancer: {instancerStats.totalPlacements} total ({instancerStats.batchedPlacements}{' '}
                batched · {instancerStats.individualPlacements} indiv) →{' '}
                <span className="text-[#a8d47b]">
                  {instancerStats.batchedDrawCalls} vs {instancerStats.estimatedSingleDrawCalls} single DC
                </span>
              </div>
            )}

            {worldObjectsList.length > 0 && (
              <button
                type="button"
                onClick={onClearWorldObjects}
                className="min-h-[38px] w-full rounded-[8px] border border-[#6e3541] bg-[#361a21] px-2 text-[11.5px] font-medium text-[#f4b0bf] cursor-pointer"
              >
                Clear World Buildings &amp; Props
              </button>
            )}
          </div>
        </div>
      )}

      {/* Section: Protection Guards */}
      {openSection === 'guards' && (
        <div className="space-y-3 rounded-[10px] border border-[#34443a] bg-[#101913] p-3 text-[12px]">
          <h2 className="text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
            Sculpt Protection Guards
          </h2>

          <label className="flex min-h-[42px] items-center justify-between gap-2 rounded-[8px] border border-[#28362c] bg-[#152019] px-2.5 py-2 cursor-pointer">
            <div>
              <div className="font-medium text-[#edf4e9]">Protect Infrastructure</div>
              <div className="text-[11px] text-[#9eb09e]">
                Locks roads (+1.2m) &amp; barriers (+1.0m) from accidental sculpting
              </div>
            </div>
            <input
              type="checkbox"
              checked={protection.protectInfrastructure}
              onChange={(e) =>
                onChangeProtection({ ...protection, protectInfrastructure: e.target.checked })
              }
              className="h-4 w-4 accent-[#a8d47b]"
            />
          </label>

          <label className="flex min-h-[42px] items-center justify-between gap-2 rounded-[8px] border border-[#28362c] bg-[#152019] px-2.5 py-2 cursor-pointer">
            <div>
              <div className="font-medium text-[#edf4e9]">Protect Placed Assets</div>
              <div className="text-[11px] text-[#9eb09e]">
                When OFF, trees &amp; props auto-snap Y and restore cleanly on Undo
              </div>
            </div>
            <input
              type="checkbox"
              checked={protection.protectPlacedAssets}
              onChange={(e) =>
                onChangeProtection({ ...protection, protectPlacedAssets: e.target.checked })
              }
              className="h-4 w-4 accent-[#a8d47b]"
            />
          </label>

          <label className="flex min-h-[42px] items-center justify-between gap-2 rounded-[8px] border border-[#28362c] bg-[#152019] px-2.5 py-2 cursor-pointer">
            <div>
              <div className="font-medium text-[#edf4e9]">Edit Sea Floor</div>
              <div className="text-[11px] text-[#9eb09e]">
                Locked OFF by default so sculpting does not raise deep ocean floor
              </div>
            </div>
            <input
              type="checkbox"
              checked={protection.editSeaFloor}
              onChange={(e) => onChangeProtection({ ...protection, editSeaFloor: e.target.checked })}
              className="h-4 w-4 accent-[#a8d47b]"
            />
          </label>

          <label className="flex min-h-[42px] items-center justify-between gap-2 rounded-[8px] border border-[#28362c] bg-[#152019] px-2.5 py-2 cursor-pointer">
            <div>
              <div className="font-medium text-[#edf4e9]">Protect River / Lake Corridors</div>
              <div className="text-[11px] text-[#9eb09e]">
                Pre-wired corridor guard for carved water channels
              </div>
            </div>
            <input
              type="checkbox"
              checked={protection.protectWaterCorridors}
              onChange={(e) =>
                onChangeProtection({ ...protection, protectWaterCorridors: e.target.checked })
              }
              className="h-4 w-4 accent-[#a8d47b]"
            />
          </label>

          {anyProtectionOff && (
            <div className="rounded-[8px] border border-[#f28fad]/50 bg-[#29151c] p-2.5 text-[11.5px] leading-relaxed text-[#f7b7c8]">
              Protection override active: sculpted terrain under unlocked roads, barriers, or assets
              updates heights in the same Undo command.
            </div>
          )}
        </div>
      )}

      {/* Section: Grid & Dimensions */}
      {openSection === 'dims' && (
        <div className="rounded-[10px] border border-[#34443a] bg-[#101913] p-3 text-[12px]">
          <h2 className="mb-2 text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
            World Dimensions &amp; Grid
          </h2>
          <div className="space-y-1.5">
            <div className="flex justify-between">
              <span className="text-[#a7b7a7]">Dimensions (locked to world)</span>
              <span className="font-mono-nums text-[#edf4e9]">
                {project.settings.width} × {project.settings.length}m
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#a7b7a7]">Chunk / Sea Level</span>
              <span className="font-mono-nums text-[#edf4e9]">
                {project.settings.chunkSize}m · {project.settings.seaLevel}m
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#a7b7a7]">Assets / Roads / Barriers</span>
              <span className="font-mono-nums text-[#edf4e9]">
                {project.placements.length} · {project.roads.length} · {project.barriers.length}
              </span>
            </div>
          </div>

          <div className="mt-3">
            <label className="mb-1 flex justify-between text-[12px] text-[#d9e5d5]">
              <span>Terrain Resolution (preserves width/length)</span>
              <span className="font-mono-nums text-[#a8d47b]">{project.settings.cellSize}m</span>
            </label>
            <select
              value={project.settings.terrainResolution}
              onChange={(e) => onChangeWorldResolution(e.target.value as TerrainResolution)}
              className={inputBase}
            >
              <option value="draft">Draft (2.0m cell)</option>
              <option value="balanced">Balanced (1.0m cell)</option>
              <option value="high">High (0.5m cell)</option>
              <option value="ultra">Ultra (0.25m cell)</option>
            </select>
          </div>

          <div className="mt-2.5 flex justify-between border-t border-[#243229] pt-2 text-[11.5px]">
            <span className="text-[#a7b7a7]">
              {memEst.chunksX}×{memEst.chunksZ} chunks
            </span>
            <span className="font-mono-nums font-semibold text-[#a8d47b]">
              {memEst.estimatedTotalMb.toFixed(2)} MB est.
            </span>
          </div>
        </div>
      )}

      {/* Section: World Layers */}
      {openSection === 'layers' && (
        <div className="rounded-[10px] border border-[#34443a] bg-[#101913] p-3 text-[12px]">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
              World Layers (13)
            </h2>
            <span className="font-mono-nums text-[11px] text-[#a7b7a7]">Vis / Lock</span>
          </div>
          <div className="max-h-64 space-y-1 overflow-y-auto pr-1">
            {project.layers.map((layer: WorldLayer) => (
              <div
                key={layer.id}
                className="flex items-center justify-between gap-2 rounded-[7px] border border-[#26342a] bg-[#151f18] px-2.5 py-1.5"
              >
                <div className="min-w-0 truncate text-[11.5px] text-[#edf4e9]">
                  <span className="mr-1.5 font-mono-nums text-[#7ea176]">
                    {String(layer.index).padStart(2, '0')}
                  </span>
                  {layer.name}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onToggleLayerVisible(layer.id, !layer.visible)}
                    className={`rounded px-1.5 py-0.5 text-[10.5px] cursor-pointer ${
                      layer.visible
                        ? 'bg-[#253b27] text-[#cbe9a7]'
                        : 'bg-[#1f2622] text-[#7f8f80]'
                    }`}
                  >
                    {layer.visible ? 'Shown' : 'Hidden'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleLayerLocked(layer.id, !layer.locked)}
                    className={`rounded px-1.5 py-0.5 text-[10.5px] cursor-pointer ${
                      layer.locked
                        ? 'bg-[#3b2025] text-[#f28fad]'
                        : 'bg-[#1f2622] text-[#a7b7a7]'
                    }`}
                  >
                    {layer.locked ? 'Locked' : 'Free'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Section: V7 Quick Start Bridge */}
      {openSection === 'v7' && (
        <div className="rounded-[10px] border border-[#34443a] bg-[#101913] p-3">
          <h2 className="mb-1.5 text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
            V7 Quick Start Bridge
          </h2>
          <p className="mb-2.5 text-[11.5px] leading-relaxed text-[#a7b7a7]">
            Import active V7 island &ldquo;{activeV7IslandName}&rdquo; non-destructively into V8, or keep editing in classic V7 Island mode.
          </p>
          <div className="grid grid-cols-1 gap-2">
            <button type="button" onClick={onMigrateActiveV7ToWorld} className={btnBase}>
              Migrate Active V7 Island to World
            </button>
          </div>
          {savedWorldProjects.length > 0 && (
            <div className="mt-2.5 font-mono-nums text-[11px] text-[#a7b7a7]">
              {savedWorldProjects.length} V8 project(s) stored in IndexedDB
            </div>
          )}
        </div>
      )}
    </div>
  );
};
