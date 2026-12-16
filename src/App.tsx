/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { Sidebar, type SidebarTabId } from './components/Sidebar';
import { ViewportOverlay } from './components/ViewportOverlay';
import { BottomDock, type BottomDockTab } from './editor/shell/BottomDock';
import { EditorMenuBar, type EditorMenuGroup } from './editor/shell/EditorMenuBar';
import { EditorShell } from './editor/shell/EditorShell';
import {
  EDITOR_LAYOUT_PRESETS,
  getEditorLayoutPreset,
  loadEditorLayout,
  saveEditorLayout,
  type EditorLayoutPresetId,
  type EditorLayoutState,
} from './editor/shell/editorLayout';
import { AssetBrowser } from './editor/shell/AssetBrowser';
import { CommandPalette } from './editor/shell/CommandPalette';
import type { EditorCommand } from './editor/shell/commandRegistry';
import {
  installGlobalDiagnosticsCapture,
  pushDiagnosticLog,
} from './editor/shell/editorDiagnosticsLog';
import { InspectorDock } from './editor/shell/InspectorDock';
import { SceneHierarchy } from './editor/shell/SceneHierarchy';
import type { SceneSelection } from './editor/shell/selectionModel';
import { StatusBar } from './editor/shell/StatusBar';
import { TopToolbar } from './editor/shell/TopToolbar';
import { WorkspaceBar, type WorldTaskWorkspaceId } from './editor/shell/WorkspaceBar';
import type { WorldInspectorSectionId } from './components/world/WorldInspector';
import { NewWorldWizard } from './components/world/NewWorldWizard';
import { IslandShapeEditor2D } from './components/world/IslandShapeEditor2D';
import { WorldExportDialog } from './components/world/WorldExportDialog';
import {
  WorldToolbar,
  type WorldCameraPreset,
  type WorldInteractionMode,
} from './components/world/WorldToolbar';
import { migrateV7SavedIslandEntryToWorldProject } from './core/migrateV7ToV8';
import { createWorldFromPreset } from './world/WorldPresets';
import { WorldStore } from './world/WorldStore';
import {
  DEFAULT_SCULPT_BRUSH,
  SculptEngine,
  type SculptBrushSettings,
} from './terrain/SculptEngine';
import {
  DEFAULT_SCULPT_PROTECTION_OPTIONS,
  type ProtectionLockReason,
  type SculptProtectionOptions,
} from './terrain/SculptProtectionGuard';
import {
  createBiomeDefinition,
  createCircularBiomeBoundary,
  stampBiomeBrushBoundary,
} from './biomes/BiomeEngine';
import { getBiomePresetSpec } from './biomes/BiomePresets';
import type {
  BiomeDefinition,
  BiomePresetId,
  CoastStyleId,
  LakeDefinition,
  RiverDefinition,
  TerrainResolution,
  WorldPlacement,
  WorldProject,
  WorldProjectSummary,
} from './types/world';
import { WORLD_LAYER_IDS, isLayerLocked } from './world/WorldLayers';
import {
  deleteCustomGlb,
  getCachedCustomGlb,
  getCustomGlbBinaryBuffer,
  hydrateCustomGlbs,
  importGlbFile,
  listCachedCustomGlbs,
  updateCustomGlbMeta,
} from './core/CustomGlbStorage';
import { hydrateAnimationStock } from './characters/animationStockStorage';
import {
  DEFAULT_GROUND_TEXTURE_SETTINGS,
  DEFAULT_ISLAND_OPTIMIZATION,
  createRandomIslandEntry,
  loadIslandWorkspace,
  saveIslandWorkspace,
  validateIslandLayoutJson,
} from './core/IslandStorage';
import {
  addStarterLibraryPresets,
  createPresetPayload,
  deleteLocalPreset,
  loadSavedPresets,
  saveLocalPreset,
  validatePresetJson,
} from './core/PresetStorage';
import { createRng } from './core/SeededRandom';
import { generateIslandBiomeScatter, type ScatterDensityPreset } from './engine/IslandScatter';
import { LabViewportController } from './engine/LabViewportController';
import type { RoadBarrierSyncReport } from './engine/RoadBarrierAdapter';
import type { ChunkInstancerStats } from './engine/ChunkInstancer';
import { BUILTIN_OBJECT_TEMPLATES } from './engine/ProceduralObjectTemplates';
import {
  DEFAULT_NATURE_BRUSH,
  NaturePainter,
  type NatureBrushSettings,
  type NatureOperationReport,
} from './nature/NaturePainter';
import {
  DEFAULT_OBJECT_TRANSFORM_SETTINGS,
  type ObjectTransformSettings,
} from './scene/ObjectTransformController';
import { downloadJson, saveBlob } from './exporters/exportPipeline';
import {
  exportNativeProjectArchive,
  exportNativeProjectJsonBundle,
  importNativeProjectFromBytesOrText,
} from './exporters/NativeProjectExporter';
import { exportGenericRuntimePackage } from './exporters/RuntimePackageExporter';
import { runCacheAwareMemoryVerification, runWorldExportVerificationSuite } from './engine/VerificationSuite';
import { createWorldLifecycleHarness } from './engine/WorldLifecycleHarness';
import type { MemoryLifecycleProgress } from './engine/MemoryLifecycleAuditor';
import type { CacheAwareMemoryVerificationResult } from './engine/VerificationSuite';
import type {
  AssetType,
  BarrierStyleId,
  BuildMetrics,
  BuildOptions,
  BushSpecies,
  CustomGlbAssetInfo,
  FlowerSpecies,
  GrassSpecies,
  GroundTextureId,
  GroundTextureSettings,
  IslandBarrier,
  IslandConfig,
  IslandOptimizationSettings,
  IslandPathPoint,
  IslandPlacement,
  IslandRoad,
  IslandTool,
  IslandWorkspaceState,
  PaletteId,
  RoadStyleId,
  RockSpecies,
  SavedIslandEntry,
  SavedPresetEntry,
  SeasonId,
  TreeSpecies,
  VariantConfig,
  VariantLocks,
  VerificationReport,
} from './types/lab';
import {
  DEFAULT_OAK_STUDIO_CONFIG,
  DEFAULT_SECTION_LOCKS,
  cloneTreeStudioConfig,
  randomizeOakSection,
  randomizeUnlockedOakSections,
  type TreeSectionLocks,
  type TreeStudioConfig,
  type TreeStudioSection,
} from './types/treeStudio';
import { DEFAULT_VARIATION_SETTINGS } from './variation/VariationEngine';
import type { VariantStatus, VariationSettings } from './types/lab';

const INITIAL_METRICS: BuildMetrics = {
  visibleInstances: 0,
  geometryObjects: 0,
  visibleTriangles: 0,
  fps: 60,
  drawCalls: 0,
  gpuGeometries: 0,
  gpuTextures: 0,
  modeLabel: 'Single asset',
  statusLabel: 'Ready',
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const controllerRef = useRef<LabViewportController | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [assetType, setAssetType] = useState<AssetType>('tree');
  const [species, setSpecies] = useState<TreeSpecies>('oak');
  const [bushSpecies, setBushSpecies] = useState<BushSpecies>('dense');
  const [flowerSpecies, setFlowerSpecies] = useState<FlowerSpecies>('daisy');
  const [grassSpecies, setGrassSpecies] = useState<GrassSpecies>('meadow');
  const [rockSpecies, setRockSpecies] = useState<RockSpecies>('boulder');
  const [size, setSize] = useState(1);
  const [density, setDensity] = useState(55);
  const [detail, setDetail] = useState<1 | 2 | 3>(2);
  const [seed, setSeed] = useState(2407);
  const [hueJitter, setHueJitter] = useState(0);
  const [palette, setPalette] = useState<PaletteId>('forest');
  const [season, setSeason] = useState<SeasonId>('summer');
  const [variantCount, setVariantCount] = useState<5 | 20 | 50>(20);
  const [forestCount, setForestCount] = useState<25 | 100 | 300>(100);
  const [locks, setLocks] = useState<VariantLocks>({ size: true, density: false, color: false });

  const [wind, setWind] = useState(true);
  const [showGround, setShowGround] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [contextLost, setContextLost] = useState(false);

  const [selectedVariantIdx, setSelectedVariantIdx] = useState(-1);
  const [selectedVariantSeed, setSelectedVariantSeed] = useState<number | null>(null);
  const [selectedVariantConfig, setSelectedVariantConfig] = useState<VariantConfig | null>(null);

  const [metrics, setMetrics] = useState<BuildMetrics>(INITIAL_METRICS);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [savedPresets, setSavedPresets] = useState<SavedPresetEntry[]>(() => loadSavedPresets());
  const [verificationReport, setVerificationReport] = useState<VerificationReport | null>(null);

  const [oakStudio, setOakStudio] = useState<TreeStudioConfig>(() =>
    cloneTreeStudioConfig(DEFAULT_OAK_STUDIO_CONFIG),
  );
  const [oakSectionLocks, setOakSectionLocks] = useState<TreeSectionLocks>(() => ({
    ...DEFAULT_SECTION_LOCKS,
  }));
  const [oakUndoStack, setOakUndoStack] = useState<TreeStudioConfig[]>([]);
  const [oakRedoStack, setOakRedoStack] = useState<TreeStudioConfig[]>([]);
  const lastHistoryRef = useRef<{ time: number; lightingOnly: boolean }>({
    time: 0,
    lightingOnly: false,
  });

  const [pinnedBaseline, setPinnedBaseline] = useState<{
    options: BuildOptions;
    seed: number;
    summary: string;
  } | null>(null);

  const [variationSettings, setVariationSettings] = useState<VariationSettings>(() => ({
    ...DEFAULT_VARIATION_SETTINGS,
  }));
  const [variantsList, setVariantsList] = useState<VariantConfig[]>([]);
  const [variantStatusFilter, setVariantStatusFilter] = useState<VariantStatus | 'all'>('all');
  const [turntableSpin, setTurntableSpin] = useState(false);

  const [activeTab, setActiveTab] = useState<SidebarTabId>('world');
  const [islandWorkspace, setIslandWorkspace] = useState<IslandWorkspaceState>(() => loadIslandWorkspace());
  const activeIsland =
    islandWorkspace.islands.find((isl) => isl.id === islandWorkspace.activeIslandId) ||
    islandWorkspace.islands[0];
  const islandConfig = activeIsland.config;
  const islandOptimization = activeIsland.optimization;
  const islandPlacements = activeIsland.placements;
  const islandRoads = activeIsland.roads || [];
  const islandBarriers = activeIsland.barriers || [];
  const [islandHistory, setIslandHistory] = useState<IslandPlacement[][]>([]);
  const [islandActivePresetId, setIslandActivePresetId] = useState<string | null>(
    () => savedPresets[0]?.id ?? null,
  );
  const [islandTool, setIslandTool] = useState<IslandTool>('place');
  const [islandBrushRadius, setIslandBrushRadius] = useState(5);
  const [islandBrushDensity, setIslandBrushDensity] = useState(5);
  const [islandBrushMixAll, setIslandBrushMixAll] = useState(false);
  const [islandScatterDensity, setIslandScatterDensity] = useState<ScatterDensityPreset>('medium');
  const [islandPlaceScale, setIslandPlaceScale] = useState(1);
  const [islandRandomYaw, setIslandRandomYaw] = useState(true);
  const [islandRandomScaleJitter, setIslandRandomScaleJitter] = useState(true);
  const [selectedPlacementId, setSelectedPlacementId] = useState<string | null>(null);

  const [islandDraftPoints, setIslandDraftPoints] = useState<IslandPathPoint[]>([]);
  const [islandRoadStyle, setIslandRoadStyle] = useState<RoadStyleId>('cobble');
  const [islandRoadWidth, setIslandRoadWidth] = useState(2.6);
  const [islandRoadCurbs, setIslandRoadCurbs] = useState(true);
  const [islandBarrierStyle, setIslandBarrierStyle] = useState<BarrierStyleId>('wood_fence');
  const [islandBarrierHeight, setIslandBarrierHeight] = useState(1.25);
  const [islandBarrierSpacing, setIslandBarrierSpacing] = useState(2.2);
  const [islandBarrierClosed, setIslandBarrierClosed] = useState(false);

  const [customGlbs, setCustomGlbs] = useState<CustomGlbAssetInfo[]>([]);
  const [activeGlbId, setActiveGlbId] = useState<string | null>(null);
  const [glbScale, setGlbScale] = useState(1);
  const [glbClipIndex, setGlbClipIndex] = useState(0);
  const [glbAnimPlaying, setGlbAnimPlaying] = useState(true);
  const [glbWireframe, setGlbWireframe] = useState(false);
  const [glbShowBounds, setGlbShowBounds] = useState(false);
  const [glbShowSkeleton, setGlbShowSkeleton] = useState(false);
  const [glbPlaybackSpeed, setGlbPlaybackSpeed] = useState(1.0);
  const [glbLoopMode, setGlbLoopMode] = useState<'repeat' | 'once'>('repeat');
  const [glbCrossfadeSec, setGlbCrossfadeSec] = useState(0.2);
  const [isDraggingGlb, setIsDraggingGlb] = useState(false);
  const [studioGroundSettings, setStudioGroundSettings] = useState<GroundTextureSettings>(() => ({
    ...DEFAULT_GROUND_TEXTURE_SETTINGS,
  }));

  const worldStoreRef = useRef<WorldStore | null>(null);
  if (!worldStoreRef.current) {
    worldStoreRef.current = new WorldStore({
      initialProject: createWorldFromPreset({
        preset: 'twin',
        name: 'Starter Twin Islands',
        width: 256,
        length: 256,
        seaLevel: 0,
        terrainResolution: 'balanced',
        chunkSize: 64,
        seed: 4812,
      }).project,
    });
  }
  const [worldVersion, setWorldVersion] = useState(0);
  const [isNewWorldWizardOpen, setIsNewWorldWizardOpen] = useState(false);
  const [isShapeEditor2DOpen, setIsShapeEditor2DOpen] = useState(false);
  const [isWorldExportOpen, setIsWorldExportOpen] = useState(false);
  const [editorLayout, setEditorLayout] = useState<EditorLayoutState>(() => loadEditorLayout());

  const updateEditorLayout = useCallback((patch: Partial<EditorLayoutState>) => {
    setEditorLayout((prev) => ({ ...prev, ...patch, preset: patch.preset ?? 'custom' }));
  }, []);

  const applyEditorLayoutPreset = useCallback((presetId: EditorLayoutPresetId) => {
    setEditorLayout(getEditorLayoutPreset(presetId));
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => saveEditorLayout(editorLayout), 250);
    return () => window.clearTimeout(timer);
  }, [editorLayout]);
  const [savedWorldProjects, setSavedWorldProjects] = useState<WorldProjectSummary[]>([]);
  const sculptEngineRef = useRef<SculptEngine | null>(null);
  if (!sculptEngineRef.current) {
    sculptEngineRef.current = new SculptEngine();
  }
  const [worldInteractionMode, setWorldInteractionMode] = useState<WorldInteractionMode>('camera');
  const [worldCameraPreset, setWorldCameraPreset] = useState<WorldCameraPreset>('perspective');
  const [worldBrush, setWorldBrush] = useState<SculptBrushSettings>(() => ({ ...DEFAULT_SCULPT_BRUSH }));
  const [worldProtection, setWorldProtection] = useState<SculptProtectionOptions>(() => ({
    ...DEFAULT_SCULPT_PROTECTION_OPTIONS,
  }));
  const [worldLockWarning, setWorldLockWarning] = useState<ProtectionLockReason | null>(null);
  const [worldWaterDrawMode, setWorldWaterDrawMode] = useState<'river' | 'lake' | null>(null);
  const [worldWaterDraftPoints, setWorldWaterDraftPoints] = useState<IslandPathPoint[]>([]);
  const [worldInfraDrawMode, setWorldInfraDrawMode] = useState<'road' | 'barrier' | null>(null);
  const [worldInfraDraftPoints, setWorldInfraDraftPoints] = useState<IslandPathPoint[]>([]);
  const [worldRoadStyle, setWorldRoadStyle] = useState<RoadStyleId>('cobble');
  const [worldRoadWidth, setWorldRoadWidth] = useState(3.0);
  const [worldRoadCurbs, setWorldRoadCurbs] = useState(true);
  const [worldBarrierStyle, setWorldBarrierStyle] = useState<BarrierStyleId>('wood_fence');
  const [worldBarrierHeight, setWorldBarrierHeight] = useState(1.25);
  const [worldBarrierSpacing, setWorldBarrierSpacing] = useState(2.2);
  const [worldBarrierClosed, setWorldBarrierClosed] = useState(false);
  const [worldBridgeOverWater, setWorldBridgeOverWater] = useState(true);
  const [worldInfraReport, setWorldInfraReport] = useState<RoadBarrierSyncReport | null>(null);
  const [worldBiomeDrawMode, setWorldBiomeDrawMode] = useState<'polygon' | 'brush' | null>(null);
  const [worldBiomeDraftPoints, setWorldBiomeDraftPoints] = useState<IslandPathPoint[]>([]);
  const [worldBiomeActivePreset, setWorldBiomeActivePreset] = useState<BiomePresetId>('forest');
  const [worldBiomeBrushRadius, setWorldBiomeBrushRadius] = useState(14);
  const [worldSelectedBiomeId, setWorldSelectedBiomeId] = useState<string | null>(null);
  const [worldShowBiomeOutlines, setWorldShowBiomeOutlines] = useState(true);
  const [worldInspectorSection, setWorldInspectorSection] = useState<WorldInspectorSectionId>('sculpt');
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [sceneSelection, setSceneSelection] = useState<SceneSelection | null>(null);

  const worldBiomeStrokeBeforeRef = useRef<BiomeDefinition[] | null>(null);
  const worldBiomeStrokeTargetIdRef = useRef<string | null>(null);

  const [worldNatureMode, setWorldNatureMode] = useState<'paint' | 'erase' | 'replace' | null>(null);
  const [worldNatureBrush, setWorldNatureBrush] = useState<NatureBrushSettings>(() => ({
    ...DEFAULT_NATURE_BRUSH,
  }));
  const [worldNatureScatterDensity, setWorldNatureScatterDensity] =
    useState<ScatterDensityPreset>('medium');
  const [worldNatureLastReport, setWorldNatureLastReport] = useState<NatureOperationReport | null>(null);
  const [worldObjectMode, setWorldObjectMode] = useState<'place' | 'select' | 'move' | null>(null);
  const [worldObjectActiveTemplateId, setWorldObjectActiveTemplateId] = useState<string>(
    BUILTIN_OBJECT_TEMPLATES[0]?.id ?? 'builtin-cabin',
  );
  const [worldObjectKind, setWorldObjectKind] = useState<'building' | 'prop'>('building');
  const [worldObjectTransformSettings, setWorldObjectTransformSettings] =
    useState<ObjectTransformSettings>(() => ({ ...DEFAULT_OBJECT_TRANSFORM_SETTINGS }));
  const [worldSelectedPlacementIds, setWorldSelectedPlacementIds] = useState<string[]>([]);
  const [worldOptimization, setWorldOptimization] = useState<IslandOptimizationSettings>(() => ({
    ...DEFAULT_ISLAND_OPTIMIZATION,
  }));
  const [worldInstancerStats, setWorldInstancerStats] = useState<ChunkInstancerStats | null>(null);

  const worldNatureStrokeBeforeRef = useRef<WorldPlacement[] | null>(null);
  const worldNatureStrokeCounterRef = useRef<number>(1);
  const worldNatureStrokeReportRef = useRef<NatureOperationReport | null>(null);

  const islandTerrainClickRef = useRef<(hit: { x: number; y: number; z: number; validLand: boolean }) => void>(() => {});
  const islandPlacementClickRef = useRef<(placementId: string | null) => void>(() => {});
  const islandInfraEraseRef = useRef<(hit: { roadId?: string; barrierId?: string }) => void>(() => {});
  const worldSculptBeginRef = useRef<(hit: { x: number; y: number; z: number }) => void>(() => {});
  const worldSculptDabRef = useRef<(hit: { x: number; y: number; z: number }) => void>(() => {});
  const worldSculptEndRef = useRef<() => void>(() => {});
  const worldInspectBrushRef = useRef<(hit: { x: number; y: number; z: number }) => ProtectionLockReason | null>(() => null);
  const worldWaterClickRef = useRef<(hit: { x: number; y: number; z: number }) => void>(() => {});
  const worldInfraClickRef = useRef<(hit: { x: number; y: number; z: number }) => void>(() => {});
  const worldBiomeClickRef = useRef<(hit: { x: number; y: number; z: number }) => void>(() => {});
  const worldBiomeBrushStartRef = useRef<(hit: { x: number; y: number; z: number }) => void>(() => {});
  const worldBiomeBrushDabRef = useRef<(hit: { x: number; y: number; z: number }) => void>(() => {});
  const worldBiomeBrushEndRef = useRef<() => void>(() => {});
  const worldNatureStrokeStartRef = useRef<(hit: { x: number; y: number; z: number }) => void>(() => {});
  const worldNatureStrokeDabRef = useRef<(hit: { x: number; y: number; z: number }) => void>(() => {});
  const worldNatureStrokeEndRef = useRef<() => void>(() => {});
  const worldNatureClickRef = useRef<(hit: { x: number; y: number; z: number }) => void>(() => {});
  const worldObjectPlaceClickRef = useRef<(hit: { x: number; y: number; z: number }) => void>(() => {});
  const worldPlacementSelectRef = useRef<(hit: { placementId: string | null; additive: boolean }) => void>(() => {});
  const worldPlacementDragEndRef = useRef<(hit: { placementId: string; x: number; y: number; z: number }) => void>(() => {});

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    pushDiagnosticLog('info', 'editor', msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 1800);
  }, []);

  useEffect(() => installGlobalDiagnosticsCapture(), []);

  const currentOptions = useCallback(
    (overrides?: Partial<BuildOptions>): BuildOptions => {
      const targetType = overrides?.type ?? assetType;
      const targetSpecies = overrides?.species ?? species;
      return {
        type: targetType,
        species: targetSpecies,
        bushSpecies: overrides?.bushSpecies ?? bushSpecies,
        flowerSpecies: overrides?.flowerSpecies ?? flowerSpecies,
        grassSpecies: overrides?.grassSpecies ?? grassSpecies,
        rockSpecies: overrides?.rockSpecies ?? rockSpecies,
        size,
        density,
        detail,
        palette,
        season,
        hueJitter,
        treeStudio:
          overrides?.treeStudio ?? (targetType === 'tree' && targetSpecies === 'oak' ? oakStudio : undefined),
        ...overrides,
      };
    },
    [
      assetType,
      species,
      bushSpecies,
      flowerSpecies,
      grassSpecies,
      rockSpecies,
      size,
      density,
      detail,
      palette,
      season,
      hueJitter,
      oakStudio,
    ],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const controller = new LabViewportController(canvas, {
      onMetrics: (m) => setMetrics(m),
      onToast: showToast,
      onSelectVariant: (idx, vSeed, cfg) => {
        setSelectedVariantIdx(idx);
        setSelectedVariantSeed(vSeed);
        setSelectedVariantConfig(cfg);
      },
      onVariantsUpdated: (configs) => setVariantsList(configs),
      onContextStateChange: (lost) => setContextLost(lost),
      onIslandTerrainClick: (hit) => islandTerrainClickRef.current(hit),
      onIslandPlacementClick: (pid) => islandPlacementClickRef.current(pid),
      onIslandInfraErase: (hit) => islandInfraEraseRef.current(hit),
      onWorldSculptBegin: (hit) => worldSculptBeginRef.current(hit),
      onWorldSculptDab: (hit) => worldSculptDabRef.current(hit),
      onWorldSculptEnd: () => worldSculptEndRef.current(),
      onWorldInspectBrush: (hit) => worldInspectBrushRef.current(hit),
      onWorldWaterClick: (hit) => worldWaterClickRef.current(hit),
      onWorldInfraClick: (hit) => worldInfraClickRef.current(hit),
      onWorldBiomeClick: (hit) => worldBiomeClickRef.current(hit),
      onWorldBiomeBrushStart: (hit) => worldBiomeBrushStartRef.current(hit),
      onWorldBiomeBrushDab: (hit) => worldBiomeBrushDabRef.current(hit),
      onWorldBiomeBrushEnd: () => worldBiomeBrushEndRef.current(),
      onWorldNatureStrokeStart: (hit) => worldNatureStrokeStartRef.current(hit),
      onWorldNatureStrokeDab: (hit) => worldNatureStrokeDabRef.current(hit),
      onWorldNatureStrokeEnd: () => worldNatureStrokeEndRef.current(),
      onWorldNatureClick: (hit) => worldNatureClickRef.current(hit),
      onWorldObjectPlaceClick: (hit) => worldObjectPlaceClickRef.current(hit),
      onWorldPlacementSelect: (hit) => worldPlacementSelectRef.current(hit),
      onWorldPlacementDragEnd: (hit) => worldPlacementDragEndRef.current(hit),
    });
    controllerRef.current = controller;
    if (worldStoreRef.current) {
      const store = worldStoreRef.current;
      controller.enterWorldMode(store.getProject(), store.getChunkBuffers(), {
        resetCamera: true,
        nonDestructiveLayer: sculptEngineRef.current?.getNonDestructiveLayer(),
      });
      const hf = controller.getWorldHeightField();
      if (hf) {
        const exported = hf.exportChunkBuffers();
        store.syncTerrainChunkBuffers(exported.buffers, exported.docs, false);
      }
      const rep = controller.getWorldInfraSyncReport();
      if (rep) setWorldInfraReport(rep);
      setWorldInstancerStats(controller.getWorldChunkInstancer().getStats());
    }

    let cancelled = false;
    void hydrateAnimationStock();
    hydrateCustomGlbs().then((list) => {
      if (cancelled) return;
      setCustomGlbs(list);
      if (list.length > 0) {
        setActiveGlbId((prev) => prev || list[0].id);
        setGlbScale((prev) => (prev === 1 ? list[0].defaultScale : prev));
      }
      if (controller.getCurrentMode() === 'island') {
        const ws = loadIslandWorkspace();
        const cur = ws.islands.find((i) => i.id === ws.activeIslandId) || ws.islands[0];
        controller.syncIslandPlacements(cur.placements, cur.optimization);
      } else if (controller.getCurrentMode() === 'world' && worldStoreRef.current) {
        controller.syncWorldPlacements(worldStoreRef.current.getProject());
        setWorldInstancerStats(controller.getWorldChunkInstancer().getStats());
      }
    });

    return () => {
      cancelled = true;
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      controller.dispose();
      controllerRef.current = null;
    };
  }, [showToast]);

  const handleAssetType = (nextType: AssetType) => {
    setAssetType(nextType);
    setHueJitter(0);
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    ctrl.generateSingle(currentOptions({ type: nextType, hueJitter: 0 }), seed, true);
    ctrl.resetCamera(nextType);
  };

  const handleSpecies = (nextSpecies: TreeSpecies) => {
    setSpecies(nextSpecies);
    controllerRef.current?.generateSingle(currentOptions({ species: nextSpecies }), seed, true);
  };

  const handleBushSpecies = (nextBush: BushSpecies) => {
    setBushSpecies(nextBush);
    controllerRef.current?.generateSingle(currentOptions({ bushSpecies: nextBush }), seed, true);
  };

  const handleFlowerSpecies = (nextFlower: FlowerSpecies) => {
    setFlowerSpecies(nextFlower);
    controllerRef.current?.generateSingle(currentOptions({ flowerSpecies: nextFlower }), seed, true);
  };

  const handleGrassSpecies = (nextGrass: GrassSpecies) => {
    setGrassSpecies(nextGrass);
    controllerRef.current?.generateSingle(currentOptions({ grassSpecies: nextGrass }), seed, true);
  };

  const handleRockSpecies = (nextRock: RockSpecies) => {
    setRockSpecies(nextRock);
    controllerRef.current?.generateSingle(currentOptions({ rockSpecies: nextRock }), seed, true);
  };

  const handlePalette = (nextPalette: PaletteId) => {
    setPalette(nextPalette);
    controllerRef.current?.generateSingle(currentOptions({ palette: nextPalette }), seed, true);
  };

  const handleSeason = (nextSeason: SeasonId) => {
    const seasonPaletteMap: Partial<Record<SeasonId, PaletteId>> = {
      spring: 'spring',
      summer: 'forest',
      autumn: 'autumn',
      undead: 'undead',
    };
    const nextPalette = seasonPaletteMap[nextSeason] || palette;
    setSeason(nextSeason);
    setPalette(nextPalette);
    controllerRef.current?.generateSingle(
      currentOptions({ season: nextSeason, palette: nextPalette }),
      seed,
      true,
    );
  };

  const handleRandomSeed = () => {
    const nextSeed = Math.floor(Math.random() * 999999);
    setSeed(nextSeed);
    setHueJitter(0);
    controllerRef.current?.generateSingle(currentOptions({ hueJitter: 0 }), nextSeed, true);
  };

  const handleSurpriseMe = () => {
    const allTypes: AssetType[] = ['tree', 'bush', 'flower', 'grass', 'rock'];
    const allTrees: TreeSpecies[] = ['oak', 'pine', 'birch', 'palm', 'willow', 'dead'];
    const allBushes: BushSpecies[] = ['dense', 'flowering', 'dry', 'fern', 'dead'];
    const allFlowers: FlowerSpecies[] = ['daisy', 'lavender', 'bellflower', 'sunburst', 'dead'];
    const allGrass: GrassSpecies[] = ['meadow', 'reed', 'sedge', 'savannah', 'dead'];
    const allRocks: RockSpecies[] = ['boulder', 'cliff', 'cluster', 'monolith'];
    const allPalettes: PaletteId[] = ['forest', 'spring', 'autumn', 'dry', 'fantasy', 'undead'];
    const allSeasons: SeasonId[] = ['summer', 'spring', 'autumn', 'winter', 'undead'];

    const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
    const nextType = pick(allTypes);
    const nextSpecies = pick(allTrees);
    const nextBush = pick(allBushes);
    const nextFlower = pick(allFlowers);
    const nextGrass = pick(allGrass);
    const nextRock = pick(allRocks);
    const nextSeason = pick(allSeasons);
    const nextPalette = nextSeason === 'undead' ? 'undead' : pick(allPalettes);
    const nextSeed = 1000 + Math.floor(Math.random() * 989999);

    setAssetType(nextType);
    setSpecies(nextSpecies);
    setBushSpecies(nextBush);
    setFlowerSpecies(nextFlower);
    setGrassSpecies(nextGrass);
    setRockSpecies(nextRock);
    setSeason(nextSeason);
    setPalette(nextPalette);
    setSeed(nextSeed);
    setHueJitter(0);

    const ctrl = controllerRef.current;
    if (ctrl) {
      ctrl.generateSingle(
        currentOptions({
          type: nextType,
          species: nextSpecies,
          bushSpecies: nextBush,
          flowerSpecies: nextFlower,
          grassSpecies: nextGrass,
          rockSpecies: nextRock,
          season: nextSeason,
          palette: nextPalette,
          hueJitter: 0,
          treeStudio: nextType === 'tree' && nextSpecies === 'oak' ? oakStudio : undefined,
        }),
        nextSeed,
        true,
      );
      ctrl.resetCamera(nextType);
    }
    showToast(`Surprise: ${nextType} #${nextSeed}`);
  };

  const handleGenerateSingle = () => {
    controllerRef.current?.generateSingle(currentOptions(), seed, false);
  };

  const handleGenerateVariants = () => {
    const count = variationSettings.count;
    setHueJitter(0);
    setVariantStatusFilter('all');
    setMetrics((m) => ({ ...m, statusLabel: `Building ${count} geometric variants...` }));
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        controllerRef.current?.generateVariants(
          currentOptions({ hueJitter: 0 }),
          seed,
          count,
          locks,
          variationSettings,
        );
      }, 20);
    });
  };

  const handleOpenSelected = () => {
    if (selectedVariantIdx < 0 || !selectedVariantConfig) {
      showToast('Tap a variant first');
      return;
    }
    const cfg = selectedVariantConfig;
    setSeed(cfg.seed);
    setSize(cfg.size);
    setDensity(cfg.density);
    setDetail(cfg.detail);
    setHueJitter(cfg.hueJitter);
    if (cfg.treeStudio) {
      setOakStudio(cloneTreeStudioConfig(cfg.treeStudio));
    }
    controllerRef.current?.generateSingle(
      currentOptions({
        size: cfg.size,
        density: cfg.density,
        detail: cfg.detail,
        hueJitter: cfg.hueJitter,
        treeStudio: cfg.treeStudio ?? (assetType === 'tree' && species === 'oak' ? oakStudio : undefined),
      }),
      cfg.seed,
      false,
    );
  };

  const handleRandomizeSelected = () => {
    controllerRef.current?.randomizeSelectedVariant(locks);
  };

  const handleLodPreview = () => {
    controllerRef.current?.generateLodPreview(currentOptions(), seed);
  };

  const handleForestTest = () => {
    controllerRef.current?.generateForestTest(currentOptions(), seed, forestCount);
  };

  const handleToggleWind = () => {
    const next = !wind;
    setWind(next);
    controllerRef.current?.setWind(next);
    showToast(`Wind preview ${next ? 'enabled' : 'disabled'}`);
  };

  const handleToggleGround = () => {
    const next = !showGround;
    setShowGround(next);
    controllerRef.current?.setGround(next);
  };

  const syncWorldPlacementsAndStats = useCallback(
    (optimizationOverride?: IslandOptimizationSettings) => {
      const store = worldStoreRef.current;
      const ctrl = controllerRef.current;
      if (!store || !ctrl) return;
      ctrl.syncWorldPlacements(store.getProject(), optimizationOverride ?? worldOptimization);
      setWorldInstancerStats(ctrl.getWorldChunkInstancer().getStats());
    },
    [worldOptimization],
  );

  const syncViewportWithWorldStore = useCallback(
    (options?: { resetCamera?: boolean; forceRepopulate?: boolean; markDirty?: boolean }) => {
      const store = worldStoreRef.current;
      const ctrl = controllerRef.current;
      if (!store || !ctrl) return;
      ctrl.enterWorldMode(store.getProject(), store.getChunkBuffers(), {
        resetCamera: options?.resetCamera,
        forceRepopulate: options?.forceRepopulate,
        nonDestructiveLayer: sculptEngineRef.current?.getNonDestructiveLayer(),
      });
      const hf = ctrl.getWorldHeightField();
      if (hf) {
        const exported = hf.exportChunkBuffers();
        store.syncTerrainChunkBuffers(exported.buffers, exported.docs, Boolean(options?.markDirty));
      }
      const rep = ctrl.getWorldInfraSyncReport();
      if (rep) setWorldInfraReport(rep);
      setWorldInstancerStats(ctrl.getWorldChunkInstancer().getStats());
    },
    [],
  );

  const handleChangeViewportGroundSurface = (surface: GroundTextureId) => {
    if (activeTab === 'world' || controllerRef.current?.getCurrentMode() === 'world') {
      const store = worldStoreRef.current;
      if (!store) return;
      const curGround = store.getProject().settings.ground;
      store.updateGroundSettings({ ...curGround, surface });
      syncViewportWithWorldStore({ resetCamera: false });
      return;
    }
    if (activeTab === 'island' || metrics.modeLabel.startsWith('Island')) {
      const nextGround = { ...(islandConfig.ground || DEFAULT_GROUND_TEXTURE_SETTINGS), surface };
      handleChangeIslandConfig({ ...islandConfig, ground: nextGround });
      return;
    }
    const nextGround = { ...studioGroundSettings, surface };
    setStudioGroundSettings(nextGround);
    controllerRef.current?.setStudioGroundSettings(nextGround);
  };

  const handleToggleGrid = () => {
    const next = !showGrid;
    setShowGrid(next);
    controllerRef.current?.setGrid(next);
  };

  const handleResetView = () => {
    controllerRef.current?.resetCamera(assetType);
  };

  const handleExportGlb = async () => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    setIsExporting(true);
    showToast('Building GLB...');
    try {
      await ctrl.exportCurrentGlb();
      showToast('GLB exported');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportLodZip = async () => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    setIsExporting(true);
    showToast('Building 3 LOD files...');
    try {
      await ctrl.exportLodZip(currentOptions(), seed);
      showToast('LOD0 / LOD1 / LOD2 exported');
    } catch {
      showToast('LOD export failed');
    } finally {
      setIsExporting(false);
    }
  };

  const buildCurrentPreset = () => {
    const ctrl = controllerRef.current;
    return createPresetPayload({
      type: assetType,
      species,
      bushSpecies,
      flowerSpecies,
      grassSpecies,
      rockSpecies,
      seed,
      variantSeeds: ctrl?.getVariantSeeds() || [seed],
      size,
      density,
      detail,
      hueJitter,
      palette,
      season,
      locks,
      treeStudio: assetType === 'tree' && species === 'oak' ? oakStudio : undefined,
    });
  };

  const handleExportPresetJson = () => {
    const tag =
      assetType === 'tree'
        ? `tree-${species}`
        : assetType === 'bush'
          ? `bush-${bushSpecies}`
          : assetType === 'flower'
            ? `flower-${flowerSpecies}`
            : assetType === 'rock'
              ? `rock-${rockSpecies}`
              : `grass-${grassSpecies}`;
    downloadJson(`${tag}-${seed}-preset.json`, buildCurrentPreset());
    showToast('Preset JSON exported');
  };

  const handleExportSeedsJson = () => {
    const ctrl = controllerRef.current;
    const seeds = ctrl?.getVariantSeeds() || [seed];
    const cfgs = ctrl?.getVariantConfigs() || [];
    const curated = cfgs.filter((c) => c.status === 'favorite' || c.status === 'approved');
    downloadJson(`${assetType}-variant-seeds.json`, {
      type: assetType,
      species,
      bushSpecies,
      flowerSpecies,
      grassSpecies,
      rockSpecies,
      baseSeed: seed,
      variationSettings,
      seeds,
      curatedCount: curated.length,
      variants: seeds.map((s, i) => ({
        ...(cfgs[i] || { size, density, detail, hueJitter }),
        seed: s,
      })),
      settings: { size, density, detail, hueJitter },
      palette,
      season,
    });
    showToast(curated.length ? `Exported ${seeds.length} variants (${curated.length} curated)` : 'Variant seeds exported');
  };

  const handleSaveLocalPreset = (name: string) => {
    const next = saveLocalPreset(name, buildCurrentPreset());
    setSavedPresets(next);
    showToast('Preset saved locally');
  };

  const applyImportedOrSavedPreset = (preset: ReturnType<typeof buildCurrentPreset>) => {
    if (preset.type === 'glb') {
      const cached = getCachedCustomGlb(preset.customGlbId);
      if (!cached || !preset.customGlbId) {
        showToast(`Import "${preset.customGlbName || 'GLB file'}" in the GLB tab first`);
        setActiveTab('glb');
        return;
      }
      const scale = preset.customGlbScale ?? cached.info.defaultScale;
      setActiveGlbId(preset.customGlbId);
      setGlbScale(scale);
      setGlbClipIndex(0);
      setActiveTab('glb');
      controllerRef.current?.enterGlbViewerMode(preset.customGlbId, {
        scale,
        clipIndex: 0,
        playing: glbAnimPlaying,
        wireframe: glbWireframe,
        showBounds: glbShowBounds,
        resetCamera: true,
      });
      return;
    }

    const nextBush = preset.bushSpecies || 'dense';
    const nextFlower = preset.flowerSpecies || 'daisy';
    const nextGrass = preset.grassSpecies || 'meadow';
    const nextRock = preset.rockSpecies || 'boulder';
    setAssetType(preset.type);
    setSpecies(preset.species);
    setBushSpecies(nextBush);
    setFlowerSpecies(nextFlower);
    setGrassSpecies(nextGrass);
    setRockSpecies(nextRock);
    setSeed(preset.seed);
    setSize(preset.size);
    setDensity(preset.density);
    setDetail(preset.detail);
    setHueJitter(preset.hueJitter);
    setPalette(preset.palette);
    setSeason(preset.season);
    setLocks(preset.locks);
    const nextStudio = preset.treeStudio
      ? cloneTreeStudioConfig(preset.treeStudio)
      : cloneTreeStudioConfig(DEFAULT_OAK_STUDIO_CONFIG);
    if (preset.type === 'tree' && preset.species === 'oak') {
      setOakStudio(nextStudio);
      setOakUndoStack([]);
      setOakRedoStack([]);
    }
    controllerRef.current?.generateSingle(
      {
        type: preset.type,
        species: preset.species,
        bushSpecies: nextBush,
        flowerSpecies: nextFlower,
        grassSpecies: nextGrass,
        rockSpecies: nextRock,
        size: preset.size,
        density: preset.density,
        detail: preset.detail,
        palette: preset.palette,
        season: preset.season,
        hueJitter: preset.hueJitter,
        treeStudio: preset.type === 'tree' && preset.species === 'oak' ? nextStudio : undefined,
      },
      preset.seed,
      false,
    );
    controllerRef.current?.resetCamera(preset.type);
  };

  const handleLoadLocalPreset = (entry: SavedPresetEntry) => {
    applyImportedOrSavedPreset(entry.preset);
    if (entry.preset.type !== 'glb') {
      showToast(`Loaded "${entry.name}"`);
    }
  };

  const handleDeleteLocalPreset = (id: string) => {
    setSavedPresets(deleteLocalPreset(id));
    showToast('Preset removed');
  };

  const handleImportPresetFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = validatePresetJson(parsed);
      if (!res.ok) {
        showToast(res.error);
        return;
      }
      applyImportedOrSavedPreset(res.preset);
      showToast(`Imported ${res.preset.type} · seed ${res.preset.seed}`);
    } catch {
      showToast('Failed to read JSON preset file');
    }
  };

  const handleRunVerification = async () => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    setIsVerifying(true);
    try {
      const report = await ctrl.runVerification();
      setVerificationReport(report);
      showToast(report.allPassed ? 'All foundation checks passed' : 'Verification flagged an issue');
    } finally {
      setIsVerifying(false);
    }
  };

  const isForestMode = metrics.modeLabel.startsWith('Forest test');
  const isCompareMode = metrics.modeLabel.startsWith('Compare');

  const applyOakConfig = useCallback(
    (next: TreeStudioConfig, lightingOnly = false, recordHistory = true) => {
      if (recordHistory) {
        const now = Date.now();
        const shouldCoalesce =
          now - lastHistoryRef.current.time < 450 &&
          lastHistoryRef.current.lightingOnly === lightingOnly;
        if (!shouldCoalesce) {
          setOakUndoStack((prev) => [...prev.slice(-29), cloneTreeStudioConfig(oakStudio)]);
          setOakRedoStack([]);
        }
        lastHistoryRef.current = { time: now, lightingOnly };
      }

      setOakStudio(next);
      const ctrl = controllerRef.current;
      if (!ctrl) return;

      if (lightingOnly) {
        ctrl.applyLighting(next.lighting);
        return;
      }

      const nextOpts = currentOptions({ treeStudio: next });
      if (isCompareMode && pinnedBaseline) {
        ctrl.generateCompare(pinnedBaseline.options, pinnedBaseline.seed, nextOpts, seed);
      } else {
        ctrl.generateSingle(nextOpts, seed, true);
      }
    },
    [oakStudio, currentOptions, isCompareMode, pinnedBaseline, seed],
  );

  const handleToggleOakLock = (section: TreeStudioSection) => {
    setOakSectionLocks((prev) => ({ ...prev, [section]: !prev[section] }));
  };

  const handleResetOakSection = (section: TreeStudioSection) => {
    const next = cloneTreeStudioConfig(oakStudio);
    next[section] = { ...DEFAULT_OAK_STUDIO_CONFIG[section] } as never;
    applyOakConfig(next, section === 'lighting', true);
    showToast(`Reset ${section}`);
  };

  const handleRandomizeOakSection = (section: TreeStudioSection) => {
    const rng = createRng(Math.floor(Math.random() * 999999));
    const next = randomizeOakSection(oakStudio, section, rng);
    applyOakConfig(next, section === 'lighting', true);
  };

  const handleRandomizeUnlockedOak = () => {
    const rng = createRng(Math.floor(Math.random() * 999999));
    const next = randomizeUnlockedOakSections(oakStudio, oakSectionLocks, rng);
    applyOakConfig(next, false, true);
    showToast('Randomized unlocked sections');
  };

  const handleResetOakAll = () => {
    applyOakConfig(cloneTreeStudioConfig(DEFAULT_OAK_STUDIO_CONFIG), false, true);
    showToast('Oak Studio reset to defaults');
  };

  const handleUndoOak = () => {
    if (!oakUndoStack.length) return;
    const prev = oakUndoStack[oakUndoStack.length - 1];
    setOakUndoStack((s) => s.slice(0, -1));
    setOakRedoStack((s) => [...s, cloneTreeStudioConfig(oakStudio)]);
    applyOakConfig(prev, false, false);
    showToast('Undid Oak edit');
  };

  const handleRedoOak = () => {
    if (!oakRedoStack.length) return;
    const next = oakRedoStack[oakRedoStack.length - 1];
    setOakRedoStack((s) => s.slice(0, -1));
    setOakUndoStack((s) => [...s, cloneTreeStudioConfig(oakStudio)]);
    applyOakConfig(next, false, false);
    showToast('Redid Oak edit');
  };

  const handlePinBaseline = () => {
    const snapshotOpts = currentOptions({ treeStudio: cloneTreeStudioConfig(oakStudio) });
    setPinnedBaseline({
      options: snapshotOpts,
      seed,
      summary: `${oakStudio.canopy.shape} · ${oakStudio.leaves.shape} · ${metrics.visibleTriangles.toLocaleString()} tris`,
    });
    showToast(`Pinned Baseline A (#${seed})`);
  };

  const handleToggleCompare = () => {
    const ctrl = controllerRef.current;
    if (!ctrl || !pinnedBaseline) return;
    if (isCompareMode) {
      ctrl.generateSingle(currentOptions(), seed, false);
      ctrl.resetCamera(assetType);
    } else {
      const res = ctrl.generateCompare(pinnedBaseline.options, pinnedBaseline.seed, currentOptions(), seed);
      showToast(`Compare: ${res.trisA.toLocaleString()} vs ${res.trisB.toLocaleString()} tris`);
    }
  };

  const handleClearBaseline = () => {
    setPinnedBaseline(null);
    if (isCompareMode) {
      controllerRef.current?.generateSingle(currentOptions(), seed, false);
      controllerRef.current?.resetCamera(assetType);
    }
    showToast('Baseline cleared');
  };

  const handleChangeVariantCount = (n: 5 | 20 | 50) => {
    setVariantCount(n);
    setVariationSettings((prev) => ({ ...prev, count: n }));
  };

  const handleSelectAndFocusVariant = (idx: number) => {
    controllerRef.current?.focusVariant(idx);
  };

  const handleSetVariantStatus = (idx: number, status: VariantStatus) => {
    controllerRef.current?.setVariantStatus(idx, status);
  };

  const handleFilterVariantStatus = (filter: VariantStatus | 'all') => {
    setVariantStatusFilter(filter);
    controllerRef.current?.filterVariantsByStatus(filter);
  };

  const handleToggleTurntableSpin = () => {
    const next = !turntableSpin;
    setTurntableSpin(next);
    controllerRef.current?.setTurntableSpin(next);
    showToast(`Turntable spin ${next ? 'enabled' : 'disabled'}`);
  };

  const handleCompareVariantLineup = (indices: number[]) => {
    const items = indices.map((i) => variantsList[i]).filter((v): v is VariantConfig => Boolean(v));
    if (!items.length) {
      showToast('Generate variants first');
      return;
    }
    controllerRef.current?.generateVariantLineupCompare(currentOptions(), items);
    showToast(`Comparing ${items.length} variants`);
  };

  const handleBackToVariantGrid = () => {
    if (variantsList.length >= 2) {
      controllerRef.current?.restoreVariantsGrid(locks);
    } else {
      handleGenerateVariants();
    }
  };

  const activeSubtypeTag = () => {
    if (assetType === 'tree') return species;
    if (assetType === 'bush') return `${bushSpecies}-bush`;
    if (assetType === 'flower') return `${flowerSpecies}-flower`;
    if (assetType === 'rock') return `${rockSpecies}-rock`;
    return `${grassSpecies}-grass`;
  };

  const handleSaveVariantToPresets = (cfg: VariantConfig) => {
    const payload = createPresetPayload({
      type: assetType,
      species,
      bushSpecies,
      flowerSpecies,
      grassSpecies,
      rockSpecies,
      seed: cfg.seed,
      variantSeeds: [cfg.seed],
      size: cfg.size,
      density: cfg.density,
      detail: cfg.detail,
      hueJitter: cfg.hueJitter,
      palette,
      season,
      locks,
      treeStudio: cfg.treeStudio ?? (assetType === 'tree' && species === 'oak' ? oakStudio : undefined),
    });
    const label = `${activeSubtypeTag()}-${cfg.status || 'var'}-${cfg.seed}`;
    setSavedPresets(saveLocalPreset(label, payload));
    showToast(`Saved "${label}" to Presets`);
  };

  const handleSaveApprovedToPresets = () => {
    const curated = variantsList.filter((v) => v.status === 'approved' || v.status === 'favorite');
    if (!curated.length) {
      showToast('Approve or favorite variants first');
      return;
    }
    let nextList = savedPresets;
    const tag = activeSubtypeTag();
    curated.forEach((cfg) => {
      const payload = createPresetPayload({
        type: assetType,
        species,
        bushSpecies,
        flowerSpecies,
        grassSpecies,
        rockSpecies,
        seed: cfg.seed,
        variantSeeds: [cfg.seed],
        size: cfg.size,
        density: cfg.density,
        detail: cfg.detail,
        hueJitter: cfg.hueJitter,
        palette,
        season,
        locks,
        treeStudio: cfg.treeStudio ?? (assetType === 'tree' && species === 'oak' ? oakStudio : undefined),
      });
      const label = `${tag}-${cfg.status}-${cfg.seed}`;
      nextList = saveLocalPreset(label, payload);
    });
    setSavedPresets(nextList);
    showToast(`Saved ${curated.length} curated variants to Presets`);
  };

  useEffect(() => {
    saveIslandWorkspace(islandWorkspace);
  }, [islandWorkspace]);

  useEffect(() => {
    if (!savedPresets.length) {
      setIslandActivePresetId(null);
      return;
    }
    if (!islandActivePresetId || !savedPresets.some((p) => p.id === islandActivePresetId)) {
      setIslandActivePresetId(savedPresets[0].id);
    }
  }, [savedPresets, islandActivePresetId]);

  const selectedIslandPlacement =
    islandPlacements.find((p) => p.id === selectedPlacementId) ?? null;

  useEffect(() => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    ctrl.setIslandToolState(
      islandTool,
      islandBrushRadius,
      selectedIslandPlacement
        ? { x: selectedIslandPlacement.x, y: selectedIslandPlacement.y, z: selectedIslandPlacement.z }
        : null,
    );
  }, [islandTool, islandBrushRadius, selectedIslandPlacement]);

  useEffect(() => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    const draftMode =
      activeTab === 'island' && (islandTool === 'road' || islandTool === 'barrier')
        ? islandTool
        : null;
    ctrl.setIslandDraftPreview({
      mode: draftMode,
      points: islandDraftPoints,
      roadStyle: islandRoadStyle,
      roadWidth: islandRoadWidth,
      roadCurbs: islandRoadCurbs,
      barrierStyle: islandBarrierStyle,
      barrierHeight: islandBarrierHeight,
      barrierSpacing: islandBarrierSpacing,
      barrierClosed: islandBarrierClosed,
    });
  }, [
    activeTab,
    islandTool,
    islandDraftPoints,
    islandRoadStyle,
    islandRoadWidth,
    islandRoadCurbs,
    islandBarrierStyle,
    islandBarrierHeight,
    islandBarrierSpacing,
    islandBarrierClosed,
    islandConfig.seed,
    islandConfig.shape,
    islandConfig.radius,
  ]);

  const updateActiveIsland = useCallback(
    (updater: (entry: SavedIslandEntry) => SavedIslandEntry) => {
      setIslandWorkspace((ws) => ({
        ...ws,
        islands: ws.islands.map((isl) =>
          isl.id === ws.activeIslandId
            ? { ...updater(isl), updatedAt: new Date().toISOString() }
            : isl,
        ),
      }));
    },
    [],
  );

  const commitIslandPlacements = useCallback(
    (updater: (prev: IslandPlacement[]) => IslandPlacement[], recordHistory = true) => {
      setIslandWorkspace((ws) => {
        const target = ws.islands.find((i) => i.id === ws.activeIslandId) || ws.islands[0];
        const prev = target.placements;
        const next = updater(prev);
        if (recordHistory) {
          setIslandHistory((h) => [...h.slice(-24), prev]);
        }
        controllerRef.current?.syncIslandPlacements(next, target.optimization);
        return {
          ...ws,
          islands: ws.islands.map((isl) =>
            isl.id === target.id
              ? { ...isl, placements: next, updatedAt: new Date().toISOString() }
              : isl,
          ),
        };
      });
    },
    [],
  );

  islandTerrainClickRef.current = (hit) => {
    if (islandTool === 'erase') {
      const rSq = islandBrushRadius * islandBrushRadius;
      commitIslandPlacements((prev) => {
        const next = prev.filter((p) => {
          const dx = p.x - hit.x;
          const dz = p.z - hit.z;
          return dx * dx + dz * dz > rSq;
        });
        if (next.length !== prev.length) {
          showToast(`Removed ${prev.length - next.length} asset(s)`);
        }
        return next;
      });
      return;
    }

    if (islandTool === 'move') {
      if (!selectedPlacementId) {
        showToast('Click an existing asset first to move it');
        return;
      }
      if (!hit.validLand) {
        showToast('Drop target must be on island land above shoreline');
        return;
      }
      commitIslandPlacements((prev) =>
        prev.map((p) =>
          p.id === selectedPlacementId
            ? {
                ...p,
                x: Number(hit.x.toFixed(3)),
                y: Number(hit.y.toFixed(3)),
                z: Number(hit.z.toFixed(3)),
              }
            : p,
        ),
      );
      showToast('Moved component');
      return;
    }

    if (islandTool === 'road' || islandTool === 'barrier') {
      const allowShallow =
        (islandTool === 'road' && islandRoadStyle === 'boardwalk') ||
        (islandTool === 'barrier' && islandBarrierStyle === 'rope_post');
      if (!hit.validLand && !(allowShallow && hit.y >= -0.75)) {
        showToast(allowShallow ? 'Click on land or shallow cove' : 'Click on island land above shoreline');
        return;
      }
      setIslandDraftPoints((prev) => {
        const last = prev[prev.length - 1];
        if (last && Math.hypot(last.x - hit.x, last.z - hit.z) < 0.35) {
          return prev;
        }
        return [...prev, { x: Number(hit.x.toFixed(3)), z: Number(hit.z.toFixed(3)) }];
      });
      return;
    }

    if (islandTool !== 'place' && islandTool !== 'brush') return;

    if (!hit.validLand) {
      showToast('Click above shoreline on island land to build');
      return;
    }

    const activeEntry = savedPresets.find((e) => e.id === islandActivePresetId) || savedPresets[0];
    if (!activeEntry) {
      showToast('Save a component to Library first (or add Starter Kit)');
      return;
    }

    const ctrl = controllerRef.current;
    const makePlacement = (
      entry: SavedPresetEntry,
      px: number,
      pz: number,
      py: number,
      idx: number,
    ): IslandPlacement => {
      const rotY = islandRandomYaw ? Math.random() * Math.PI * 2 : 0;
      const jitter = islandRandomScaleJitter ? 0.8 + Math.random() * 0.4 : 1;
      const sc = Number(Math.min(2.3, Math.max(0.4, islandPlaceScale * jitter)).toFixed(3));
      return {
        id: `pl-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        presetId: entry.id,
        presetName: entry.name,
        preset: entry.preset,
        x: Number(px.toFixed(3)),
        y: Number(py.toFixed(3)),
        z: Number(pz.toFixed(3)),
        rotationY: Number(rotY.toFixed(4)),
        scale: sc,
      };
    };

    if (islandTool === 'place') {
      const item = makePlacement(activeEntry, hit.x, hit.z, hit.y, 0);
      commitIslandPlacements((prev) => [...prev, item]);
      setSelectedPlacementId(item.id);
      return;
    }

    const added: IslandPlacement[] = [];
    for (let i = 0; i < islandBrushDensity * 3 && added.length < islandBrushDensity; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = Math.sqrt(Math.random()) * islandBrushRadius;
      const px = hit.x + Math.cos(ang) * rad;
      const pz = hit.z + Math.sin(ang) * rad;
      const py = ctrl ? ctrl.getIslandHeightAt(px, pz) : hit.y;
      if (py < 0.08) continue;
      const chosenEntry =
        islandBrushMixAll && savedPresets.length > 1
          ? savedPresets[Math.floor(Math.random() * savedPresets.length)]
          : activeEntry;
      added.push(makePlacement(chosenEntry, px, pz, py, i));
    }

    if (!added.length) {
      showToast('Brush area had no land above water');
      return;
    }
    commitIslandPlacements((prev) => [...prev, ...added]);
    showToast(
      islandBrushMixAll && savedPresets.length > 1
        ? `Scattered ${added.length} mixed assets`
        : `Placed ${added.length} × ${activeEntry.name}`,
    );
  };

  islandPlacementClickRef.current = (placementId) => {
    if (islandTool === 'select' || islandTool === 'move') {
      setSelectedPlacementId(placementId);
      if (placementId) {
        const found = islandPlacements.find((p) => p.id === placementId);
        if (found) {
          showToast(
            islandTool === 'move'
              ? `Picked "${found.presetName}" — click land to place`
              : `Selected "${found.presetName}"`,
          );
        }
      }
      return;
    }
    if (islandTool === 'erase' && placementId) {
      commitIslandPlacements((prev) => prev.filter((p) => p.id !== placementId));
      if (selectedPlacementId === placementId) setSelectedPlacementId(null);
      showToast('Asset removed');
    }
  };

  const refreshSavedWorldsList = useCallback(async () => {
    const store = worldStoreRef.current;
    if (!store) return;
    try {
      const list = await store.listSavedProjects();
      setSavedWorldProjects(list);
    } catch {
      // IndexedDB unavailable in restricted mode
    }
  }, []);

  useEffect(() => {
    const store = worldStoreRef.current;
    if (!store) return;
    const unsub = store.subscribe(() => setWorldVersion((v) => v + 1));
    void refreshSavedWorldsList();
    return unsub;
  }, [refreshSavedWorldsList]);

  useEffect(() => {
    controllerRef.current?.setWorldSculptState(worldInteractionMode, worldBrush.radius);
  }, [worldInteractionMode, worldBrush.radius]);

  useEffect(() => {
    const store = worldStoreRef.current;
    if (!store) return;
    sculptEngineRef.current?.getGuard().syncWorld(store.getProject());
  }, [worldVersion]);

  const syncWorldChunksAfterMutation = useCallback((chunkKeys: string[]) => {
    const ctrl = controllerRef.current;
    const store = worldStoreRef.current;
    if (!ctrl || !store) return;
    if (chunkKeys.length > 0) {
      ctrl.rebuildWorldChunks(chunkKeys);
    } else {
      ctrl.rebuildWorldChunks();
    }
    const hf = ctrl.getWorldHeightField();
    if (hf) {
      const exported = hf.exportChunkBuffers();
      store.syncTerrainChunkBuffers(exported.buffers, exported.docs, false);
    }
  }, []);

  worldInspectBrushRef.current = (hit) => {
    const store = worldStoreRef.current;
    const engine = sculptEngineRef.current;
    if (!store || !engine) return null;
    const reason = engine
      .getGuard()
      .inspectBrushFootprint(
        store.getProject(),
        hit.x,
        hit.z,
        worldBrush.radius,
        hit.y,
        worldProtection,
      );
    setWorldLockWarning((prev) => (prev === reason ? prev : reason));
    return reason;
  };

  worldSculptBeginRef.current = (hit) => {
    const store = worldStoreRef.current;
    const engine = sculptEngineRef.current;
    const hf = controllerRef.current?.getWorldHeightField();
    if (!store || !engine || !hf) return;
    const proj = store.getProject();
    engine.beginStroke(proj, hf, hit.x, hit.z, worldBrush, worldProtection);
    const res = engine.applyDab(proj, hf, hit.x, hit.z, 1);
    const firstLock = (Object.keys(res.protection.reasons)[0] as ProtectionLockReason | undefined) ?? null;
    if (firstLock) setWorldLockWarning(firstLock);
  };

  worldSculptDabRef.current = (hit) => {
    const store = worldStoreRef.current;
    const engine = sculptEngineRef.current;
    const hf = controllerRef.current?.getWorldHeightField();
    if (!store || !engine || !hf) return;
    const res = engine.applyDab(store.getProject(), hf, hit.x, hit.z, 0.85);
    const firstLock = (Object.keys(res.protection.reasons)[0] as ProtectionLockReason | undefined) ?? null;
    if (firstLock) setWorldLockWarning(firstLock);
  };

  worldSculptEndRef.current = () => {
    const store = worldStoreRef.current;
    const engine = sculptEngineRef.current;
    const hf = controllerRef.current?.getWorldHeightField();
    if (!store || !engine || !hf) return;
    const committed = engine.commitStroke(hf, {
      allocateId: (prefix) => store.allocateStableId(prefix),
      getProject: () => store.getProject(),
      setProject: (next) => store.replaceProjectFromCommand(next),
      onAfterChunksUpdated: (keys) => syncWorldChunksAfterMutation(keys),
    });
    if (committed) {
      store.executeCommand(committed.command);
      syncWorldPlacementsAndStats();
      if (committed.deltas.length === 0 && committed.protection.lockedVertexCount > 0) {
        const firstLock = (Object.keys(committed.protection.reasons)[0] as ProtectionLockReason | undefined) ?? null;
        if (firstLock) setWorldLockWarning(firstLock);
      }
    }
  };

  useEffect(() => {
    controllerRef.current?.setWorldWaterDrawMode(worldWaterDrawMode);
  }, [worldWaterDrawMode]);

  useEffect(() => {
    controllerRef.current?.setWorldWaterDraftPoints(
      worldWaterDraftPoints,
      worldWaterDrawMode === 'lake',
    );
  }, [worldWaterDraftPoints, worldWaterDrawMode, worldVersion]);

  useEffect(() => {
    controllerRef.current?.setWorldInfraDrawMode(worldInfraDrawMode);
  }, [worldInfraDrawMode]);

  useEffect(() => {
    controllerRef.current?.setWorldInfraDraftPreview({
      mode: activeTab === 'world' ? worldInfraDrawMode : null,
      points: worldInfraDraftPoints,
      roadStyle: worldRoadStyle,
      roadWidth: worldRoadWidth,
      roadCurbs: worldRoadCurbs,
      barrierStyle: worldBarrierStyle,
      barrierHeight: worldBarrierHeight,
      barrierSpacing: worldBarrierSpacing,
      barrierClosed: worldBarrierClosed,
    });
  }, [
    activeTab,
    worldInfraDrawMode,
    worldInfraDraftPoints,
    worldRoadStyle,
    worldRoadWidth,
    worldRoadCurbs,
    worldBarrierStyle,
    worldBarrierHeight,
    worldBarrierSpacing,
    worldBarrierClosed,
    worldBridgeOverWater,
    worldVersion,
  ]);

  worldWaterClickRef.current = (hit) => {
    if (!worldWaterDrawMode) return;
    setWorldWaterDraftPoints((prev) => {
      const last = prev[prev.length - 1];
      if (last && Math.hypot(last.x - hit.x, last.z - hit.z) < 0.75) {
        return prev;
      }
      return [...prev, { x: Number(hit.x.toFixed(2)), z: Number(hit.z.toFixed(2)) }];
    });
  };

  worldInfraClickRef.current = (hit) => {
    if (!worldInfraDrawMode) return;
    setWorldInfraDraftPoints((prev) => {
      const last = prev[prev.length - 1];
      if (last && Math.hypot(last.x - hit.x, last.z - hit.z) < 0.65) {
        return prev;
      }
      return [...prev, { x: Number(hit.x.toFixed(2)), z: Number(hit.z.toFixed(2)) }];
    });
  };

  const handleSetWorldWaterDrawMode = (mode: 'river' | 'lake' | null) => {
    setWorldWaterDrawMode(mode);
    setWorldWaterDraftPoints([]);
    if (mode) {
      setWorldInfraDrawMode(null);
      setWorldInfraDraftPoints([]);
      setWorldBiomeDrawMode(null);
      setWorldBiomeDraftPoints([]);
      setWorldNatureMode(null);
      setWorldObjectMode(null);
    }
    if (mode && worldInteractionMode !== 'camera') {
      setWorldInteractionMode('camera');
      controllerRef.current?.setWorldSculptState('camera', worldBrush.radius);
    }
  };

  const handleSetWorldInfraDrawMode = (mode: 'road' | 'barrier' | null) => {
    setWorldInfraDrawMode(mode);
    setWorldInfraDraftPoints([]);
    if (mode) {
      setWorldWaterDrawMode(null);
      setWorldWaterDraftPoints([]);
      setWorldBiomeDrawMode(null);
      setWorldBiomeDraftPoints([]);
      setWorldNatureMode(null);
      setWorldObjectMode(null);
    }
    if (mode && worldInteractionMode !== 'camera') {
      setWorldInteractionMode('camera');
      controllerRef.current?.setWorldSculptState('camera', worldBrush.radius);
    }
  };

  useEffect(() => {
    controllerRef.current?.setWorldBiomeDrawMode(worldBiomeDrawMode, worldBiomeBrushRadius);
  }, [worldBiomeDrawMode, worldBiomeBrushRadius]);

  useEffect(() => {
    const spec = getBiomePresetSpec(worldBiomeActivePreset);
    controllerRef.current?.setWorldBiomeDraftPoints(worldBiomeDraftPoints, spec.swatch);
  }, [worldBiomeDraftPoints, worldBiomeActivePreset, worldVersion]);

  useEffect(() => {
    const store = worldStoreRef.current;
    const ctrl = controllerRef.current;
    if (!store || !ctrl) return;
    const proj = store.getProject();
    ctrl.setWorldBiomeOutlines(
      proj.biomes,
      worldSelectedBiomeId,
      activeTab === 'world' && worldShowBiomeOutlines,
    );
  }, [activeTab, worldSelectedBiomeId, worldShowBiomeOutlines, worldVersion]);

  const syncWorldBiomesAfterEdit = useCallback(() => {
    const store = worldStoreRef.current;
    const ctrl = controllerRef.current;
    if (!store || !ctrl) return;
    ctrl.syncWorldBiomes(store.getProject());
  }, []);

  worldBiomeClickRef.current = (hit) => {
    if (worldBiomeDrawMode !== 'polygon') return;
    const store = worldStoreRef.current;
    if (store && isLayerLocked(store.getProject().layers, WORLD_LAYER_IDS.BIOMES)) {
      showToast('Biomes layer is locked');
      return;
    }
    setWorldBiomeDraftPoints((prev) => {
      const last = prev[prev.length - 1];
      if (last && Math.hypot(last.x - hit.x, last.z - hit.z) < 0.85) {
        return prev;
      }
      return [...prev, { x: Number(hit.x.toFixed(2)), z: Number(hit.z.toFixed(2)) }];
    });
  };

  worldBiomeBrushStartRef.current = (hit) => {
    const store = worldStoreRef.current;
    if (!store) return;
    const proj = store.getProject();
    if (isLayerLocked(proj.layers, WORLD_LAYER_IDS.BIOMES)) {
      showToast('Biomes layer is locked');
      worldBiomeStrokeBeforeRef.current = null;
      worldBiomeStrokeTargetIdRef.current = null;
      return;
    }
    worldBiomeStrokeBeforeRef.current = JSON.parse(JSON.stringify(proj.biomes)) as BiomeDefinition[];
    const selected = proj.biomes.find((b) => b.id === worldSelectedBiomeId);
    let nextBiomes: BiomeDefinition[];
    if (selected && !selected.locked && selected.preset === worldBiomeActivePreset) {
      worldBiomeStrokeTargetIdRef.current = selected.id;
      const expandedBoundary = stampBiomeBrushBoundary(
        selected.boundary,
        hit.x,
        hit.z,
        worldBiomeBrushRadius,
        selected.seed,
      );
      nextBiomes = proj.biomes.map((b) =>
        b.id === selected.id ? { ...b, boundary: expandedBoundary } : b,
      );
    } else {
      const id = store.allocateStableId('biome');
      const spec = getBiomePresetSpec(worldBiomeActivePreset);
      const count = proj.biomes.length + 1;
      const newBiome = createBiomeDefinition({
        id,
        name: `${spec.label} #${count}`,
        preset: worldBiomeActivePreset,
        islandId: proj.islands[0]?.id,
        seed: proj.settings.seed + count * 61,
        boundary: createCircularBiomeBoundary(
          hit.x,
          hit.z,
          worldBiomeBrushRadius,
          20,
          proj.settings.seed + count * 61,
        ),
      });
      worldBiomeStrokeTargetIdRef.current = id;
      setWorldSelectedBiomeId(id);
      nextBiomes = [...proj.biomes, newBiome];
    }
    store.replaceProjectFromCommand({ ...proj, biomes: nextBiomes });
    controllerRef.current?.syncWorldBiomes(store.getProject());
    setWorldVersion((v) => v + 1);
  };

  worldBiomeBrushDabRef.current = (hit) => {
    const store = worldStoreRef.current;
    const targetId = worldBiomeStrokeTargetIdRef.current;
    if (!store || !targetId) return;
    const proj = store.getProject();
    const target = proj.biomes.find((b) => b.id === targetId);
    if (!target || target.locked) return;
    const expandedBoundary = stampBiomeBrushBoundary(
      target.boundary,
      hit.x,
      hit.z,
      worldBiomeBrushRadius,
      target.seed,
    );
    const nextBiomes = proj.biomes.map((b) =>
      b.id === targetId ? { ...b, boundary: expandedBoundary } : b,
    );
    store.replaceProjectFromCommand({ ...proj, biomes: nextBiomes });
    controllerRef.current?.syncWorldBiomes(store.getProject());
    setWorldVersion((v) => v + 1);
  };

  worldBiomeBrushEndRef.current = () => {
    const store = worldStoreRef.current;
    const before = worldBiomeStrokeBeforeRef.current;
    worldBiomeStrokeBeforeRef.current = null;
    worldBiomeStrokeTargetIdRef.current = null;
    if (!store || !before) return;
    const after = JSON.parse(JSON.stringify(store.getProject().biomes)) as BiomeDefinition[];
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    store.pushExecutedCommand({
      type: 'biome-replace',
      label: `Paint ${getBiomePresetSpec(worldBiomeActivePreset).label} brush`,
      execute: () => {
        store.replaceProjectFromCommand({
          ...store.getProject(),
          biomes: JSON.parse(JSON.stringify(after)) as BiomeDefinition[],
        });
      },
      undo: () => {
        store.replaceProjectFromCommand({
          ...store.getProject(),
          biomes: JSON.parse(JSON.stringify(before)) as BiomeDefinition[],
        });
      },
      redo: () => {
        store.replaceProjectFromCommand({
          ...store.getProject(),
          biomes: JSON.parse(JSON.stringify(after)) as BiomeDefinition[],
        });
      },
    });
  };

  const handleSetWorldBiomeDrawMode = (mode: 'polygon' | 'brush' | null) => {
    setWorldBiomeDrawMode(mode);
    setWorldBiomeDraftPoints([]);
    if (mode) {
      setWorldWaterDrawMode(null);
      setWorldWaterDraftPoints([]);
      setWorldInfraDrawMode(null);
      setWorldInfraDraftPoints([]);
      setWorldNatureMode(null);
      setWorldObjectMode(null);
    }
    if (mode && worldInteractionMode !== 'camera') {
      setWorldInteractionMode('camera');
      controllerRef.current?.setWorldSculptState('camera', worldBrush.radius);
    }
  };

  const handleCommitWorldBiomeDraft = useCallback(() => {
    const store = worldStoreRef.current;
    if (!store || worldBiomeDrawMode !== 'polygon') return;
    const proj = store.getProject();
    if (isLayerLocked(proj.layers, WORLD_LAYER_IDS.BIOMES)) {
      showToast('Biomes layer is locked');
      return;
    }
    if (worldBiomeDraftPoints.length < 3) {
      showToast('Click at least 3 points on terrain for a biome region');
      return;
    }
    const spec = getBiomePresetSpec(worldBiomeActivePreset);
    const id = store.allocateStableId('biome');
    const count = proj.biomes.length + 1;
    const biome = createBiomeDefinition({
      id,
      name: `${spec.label} #${count}`,
      preset: worldBiomeActivePreset,
      islandId: proj.islands[0]?.id,
      seed: proj.settings.seed + count * 67,
      boundary: worldBiomeDraftPoints,
    });
    store.addBiome(biome);
    setWorldSelectedBiomeId(biome.id);
    setWorldBiomeDrawMode(null);
    setWorldBiomeDraftPoints([]);
    syncWorldBiomesAfterEdit();
    showToast(`Created "${biome.name}"`);
  }, [worldBiomeDrawMode, worldBiomeDraftPoints, worldBiomeActivePreset, showToast, syncWorldBiomesAfterEdit]);

  const handleAddWorldSampleBiomes = () => {
    const store = worldStoreRef.current;
    if (!store) return;
    const proj = store.getProject();
    if (isLayerLocked(proj.layers, WORLD_LAYER_IDS.BIOMES)) {
      showToast('Biomes layer is locked');
      return;
    }
    const isl = proj.islands[0];
    const cx = isl?.transform.x ?? 0;
    const cz = isl?.transform.z ?? 0;
    const span = Math.max(26, (isl?.transform.scaleX ?? 44) * 0.85);
    const baseSeed = proj.settings.seed;

    const forest = createBiomeDefinition({
      id: store.allocateStableId('biome'),
      name: 'Emerald Forest',
      preset: 'forest',
      islandId: isl?.id,
      seed: baseSeed + 101,
      blendWidth: 12,
      transitionNoise: 0.4,
      boundary: [
        { x: cx - span * 1.1, z: cz - span * 0.95 },
        { x: cx + 2, z: cz - span * 0.95 },
        { x: cx + 2, z: cz + span * 0.95 },
        { x: cx - span * 1.1, z: cz + span * 0.95 },
      ],
    });
    const volcanic = createBiomeDefinition({
      id: store.allocateStableId('biome'),
      name: 'Obsidian Caldera',
      preset: 'volcanic',
      islandId: isl?.id,
      seed: baseSeed + 202,
      blendWidth: 12,
      transitionNoise: 0.45,
      boundary: [
        { x: cx - 2, z: cz - span * 0.95 },
        { x: cx + span * 1.1, z: cz - span * 0.95 },
        { x: cx + span * 1.1, z: cz + span * 0.95 },
        { x: cx - 2, z: cz + span * 0.95 },
      ],
    });
    store.replaceBiomes([...proj.biomes, forest, volcanic], 'Add Forest & Volcanic sample biomes');
    setWorldSelectedBiomeId(forest.id);
    syncWorldBiomesAfterEdit();
    showToast('Added Forest & Volcanic biomes with smooth blend seam');
  };

  const handleUpdateWorldBiome = (biomeId: string, patch: Partial<BiomeDefinition>) => {
    const store = worldStoreRef.current;
    if (!store) return;
    const proj = store.getProject();
    if (isLayerLocked(proj.layers, WORLD_LAYER_IDS.BIOMES)) {
      showToast('Biomes layer is locked');
      return;
    }
    store.updateBiome(
      biomeId,
      (prev) => {
        if (prev.locked && patch.locked === undefined) return prev;
        return { ...prev, ...patch };
      },
      'Edit biome settings',
    );
    syncWorldBiomesAfterEdit();
  };

  const handleDuplicateWorldBiome = (biomeId: string) => {
    const store = worldStoreRef.current;
    if (!store) return;
    if (isLayerLocked(store.getProject().layers, WORLD_LAYER_IDS.BIOMES)) {
      showToast('Biomes layer is locked');
      return;
    }
    const copy = store.duplicateBiomeById(biomeId, { x: 10, z: 10 });
    if (copy) {
      setWorldSelectedBiomeId(copy.id);
      syncWorldBiomesAfterEdit();
      showToast(`Duplicated "${copy.name}"`);
    }
  };

  const handleSplitWorldBiome = (biomeId: string) => {
    const store = worldStoreRef.current;
    if (!store) return;
    if (isLayerLocked(store.getProject().layers, WORLD_LAYER_IDS.BIOMES)) {
      showToast('Biomes layer is locked');
      return;
    }
    const res = store.splitBiomeById(biomeId, 'auto');
    if (res) {
      setWorldSelectedBiomeId(res[0].id);
      syncWorldBiomesAfterEdit();
      showToast(`Split into "${res[0].name}" & "${res[1].name}"`);
    } else {
      showToast('Unable to split locked or degenerate biome polygon');
    }
  };

  const handleMergeWorldBiomes = (primaryId: string, secondaryId: string) => {
    const store = worldStoreRef.current;
    if (!store) return;
    if (isLayerLocked(store.getProject().layers, WORLD_LAYER_IDS.BIOMES)) {
      showToast('Biomes layer is locked');
      return;
    }
    const merged = store.mergeBiomesById(primaryId, secondaryId);
    if (merged) {
      setWorldSelectedBiomeId(merged.id);
      syncWorldBiomesAfterEdit();
      showToast(`Merged into "${merged.name}"`);
    } else {
      showToast('Unlock both biomes before merging');
    }
  };

  const handleDeleteWorldBiome = (biomeId: string) => {
    const store = worldStoreRef.current;
    if (!store) return;
    if (isLayerLocked(store.getProject().layers, WORLD_LAYER_IDS.BIOMES)) {
      showToast('Biomes layer is locked');
      return;
    }
    const target = store.getProject().biomes.find((b) => b.id === biomeId);
    if (target?.locked) {
      showToast('Unlock biome before deleting');
      return;
    }
    store.deleteBiome(biomeId);
    if (worldSelectedBiomeId === biomeId) {
      setWorldSelectedBiomeId(store.getProject().biomes[0]?.id ?? null);
    }
    syncWorldBiomesAfterEdit();
    showToast('Removed biome');
  };

  const handleCommitWorldWaterDraft = useCallback(() => {
    const store = worldStoreRef.current;
    if (!store || !worldWaterDrawMode) return;
    if (worldWaterDrawMode === 'river') {
      if (worldWaterDraftPoints.length < 2) {
        showToast('Click at least 2 points on terrain to draw a river');
        return;
      }
      const id = store.allocateStableId('river');
      const count = store.getProject().water.rivers.length + 1;
      const river: RiverDefinition = {
        id,
        name: `River #${count}`,
        layerId: WORLD_LAYER_IDS.WATER,
        islandId: store.getProject().islands[0]?.id,
        points: worldWaterDraftPoints.map((p) => ({ ...p })),
        width: 3.4,
        depth: 1.15,
        bankWidth: 2.5,
        carveTerrain: true,
        waterLevelOffset: 0.0,
        flowSpeed: 1.0,
        seed: store.getProject().settings.seed + count * 31,
      };
      store.addRiver(river);
      setWorldWaterDrawMode(null);
      setWorldWaterDraftPoints([]);
      syncViewportWithWorldStore({ resetCamera: false, markDirty: true });
      showToast(`Built "${river.name}"`);
      return;
    }

    if (worldWaterDraftPoints.length < 3) {
      showToast('Click at least 3 points on terrain for a lake polygon');
      return;
    }
    const id = store.allocateStableId('lake');
    const count = store.getProject().water.lakes.length + 1;
    const hf = controllerRef.current?.getWorldHeightField();
    let avgH = store.getProject().settings.seaLevel + 0.8;
    if (hf) {
      avgH =
        worldWaterDraftPoints.reduce((acc, pt) => acc + hf.getHeightAt(pt.x, pt.z), 0) /
        worldWaterDraftPoints.length;
    }
    const sea = store.getProject().settings.seaLevel;
    const kind: 'mountain' | 'coastal' = avgH > sea + 0.7 ? 'mountain' : 'coastal';
    const lake: LakeDefinition = {
      id,
      name: `${kind === 'mountain' ? 'Alpine' : 'Lagoon'} Lake #${count}`,
      layerId: WORLD_LAYER_IDS.WATER,
      islandId: store.getProject().islands[0]?.id,
      boundary: worldWaterDraftPoints.map((p) => ({ ...p })),
      waterLevel: Number(Math.max(sea + 0.08, avgH - 0.15).toFixed(2)),
      depth: 1.4,
      bankWidth: 2.5,
      kind,
      carveTerrain: true,
      seed: store.getProject().settings.seed + count * 47,
    };
    store.addLake(lake);
    setWorldWaterDrawMode(null);
    setWorldWaterDraftPoints([]);
    syncViewportWithWorldStore({ resetCamera: false, markDirty: true });
    showToast(`Built "${lake.name}"`);
  }, [worldWaterDrawMode, worldWaterDraftPoints, showToast, syncViewportWithWorldStore]);

  const handleAddQuickSampleRiver = () => {
    const store = worldStoreRef.current;
    if (!store) return;
    const proj = store.getProject();
    const isl = proj.islands[0];
    const cx = isl?.transform.x ?? 0;
    const cz = isl?.transform.z ?? 0;
    const rScale = Math.max(22, (isl?.transform.scaleX ?? 45) * 0.78);
    const id = store.allocateStableId('river');
    const count = proj.water.rivers.length + 1;
    const angle = ((count - 1) * Math.PI) / 3;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const pts: IslandPathPoint[] = [-0.25, 0.1, 0.5, 0.95].map((t, idx) => {
      const d = t * rScale;
      const meander = Math.sin(idx * 1.6) * 5;
      return {
        x: Number((cx + cos * d - sin * meander).toFixed(2)),
        z: Number((cz + sin * d + cos * meander).toFixed(2)),
      };
    });
    const river: RiverDefinition = {
      id,
      name: `River #${count}`,
      layerId: WORLD_LAYER_IDS.WATER,
      islandId: isl?.id,
      points: pts,
      width: 3.6,
      depth: 1.25,
      bankWidth: 2.6,
      carveTerrain: true,
      waterLevelOffset: -0.15,
      flowSpeed: 1.1,
      seed: proj.settings.seed + count * 37,
    };
    store.addRiver(river);
    syncViewportWithWorldStore({ resetCamera: false, markDirty: true });
    showToast(`Added "${river.name}"`);
  };

  const handleAddQuickSampleLake = (kind: 'mountain' | 'coastal') => {
    const store = worldStoreRef.current;
    if (!store) return;
    const proj = store.getProject();
    const isl = proj.islands[0];
    const baseCx = isl?.transform.x ?? 0;
    const baseCz = isl?.transform.z ?? 0;
    const span = isl?.transform.scaleX ?? 44;
    const offsetDist = kind === 'mountain' ? span * 0.18 : span * 0.65;
    const cx = baseCx + (kind === 'mountain' ? -offsetDist * 0.5 : offsetDist);
    const cz = baseCz + (kind === 'mountain' ? offsetDist * 0.4 : 0);
    const rad = kind === 'mountain' ? 8.5 : 11.5;
    const boundary: IslandPathPoint[] = Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2;
      const wobble = 1 + 0.16 * Math.sin(a * 3 + i);
      return {
        x: Number((cx + Math.cos(a) * rad * wobble).toFixed(2)),
        z: Number((cz + Math.sin(a) * rad * wobble).toFixed(2)),
      };
    });
    const hf = controllerRef.current?.getWorldHeightField();
    const groundY = hf ? hf.getHeightAt(cx, cz) : proj.settings.seaLevel + 1.2;
    const count = proj.water.lakes.length + 1;
    const lake: LakeDefinition = {
      id: store.allocateStableId('lake'),
      name: `${kind === 'mountain' ? 'Mountain' : 'Coastal'} Lake #${count}`,
      layerId: WORLD_LAYER_IDS.WATER,
      islandId: isl?.id,
      boundary,
      waterLevel:
        kind === 'mountain'
          ? Number(Math.max(proj.settings.seaLevel + 0.9, groundY - 0.2).toFixed(2))
          : Number((proj.settings.seaLevel + 0.12).toFixed(2)),
      depth: kind === 'mountain' ? 1.5 : 1.3,
      bankWidth: 2.6,
      kind,
      carveTerrain: true,
      seed: proj.settings.seed + count * 53,
    };
    store.addLake(lake);
    syncViewportWithWorldStore({ resetCamera: false, markDirty: true });
    showToast(`Added "${lake.name}"`);
  };

  const handleUpdateWorldRiver = (riverId: string, patch: Partial<RiverDefinition>) => {
    const store = worldStoreRef.current;
    if (!store) return;
    store.updateRiver(riverId, (prev) => ({ ...prev, ...patch }), 'Edit river settings');
    syncViewportWithWorldStore({ resetCamera: false, markDirty: true });
  };

  const handleDeleteWorldRiver = (riverId: string) => {
    const store = worldStoreRef.current;
    if (!store) return;
    store.deleteRiver(riverId);
    syncViewportWithWorldStore({ resetCamera: false, markDirty: true });
    showToast('Removed river');
  };

  const handleUpdateWorldLake = (lakeId: string, patch: Partial<LakeDefinition>) => {
    const store = worldStoreRef.current;
    if (!store) return;
    store.updateLake(lakeId, (prev) => ({ ...prev, ...patch }), 'Edit lake settings');
    syncViewportWithWorldStore({ resetCamera: false, markDirty: true });
  };

  const handleDeleteWorldLake = (lakeId: string) => {
    const store = worldStoreRef.current;
    if (!store) return;
    store.deleteLake(lakeId);
    syncViewportWithWorldStore({ resetCamera: false, markDirty: true });
    showToast('Removed lake');
  };

  const handleChangeWorldSeaLevel = (seaLevel: number) => {
    const store = worldStoreRef.current;
    if (!store) return;
    store.updateSeaLevel(seaLevel);
    syncViewportWithWorldStore({ resetCamera: false, forceRepopulate: false, markDirty: false });
  };

  const handleUpdatePrimaryWorldIslandCoast = (patch: {
    coastStyle?: CoastStyleId;
    beachWidth?: number;
    shoreWidth?: number;
    coastSlope?: number;
  }) => {
    const store = worldStoreRef.current;
    const primary = store?.getProject().islands[0];
    if (!store || !primary) return;
    store.updateIsland(
      primary.id,
      (prev) => ({
        ...prev,
        coast: { ...prev.coast, ...patch },
      }),
      'Shape island coast',
    );
    syncViewportWithWorldStore({ resetCamera: false, forceRepopulate: true, markDirty: true });
  };

  const syncWorldInfraAfterEdit = useCallback(
    (dirtyChunkKeys?: readonly string[]) => {
      const store = worldStoreRef.current;
      const ctrl = controllerRef.current;
      if (!store || !ctrl) return;
      const rep = ctrl.syncWorldInfrastructure(store.getProject(), {
        dirtyChunkKeys,
        bridgeOverWater: worldBridgeOverWater,
      });
      setWorldInfraReport(rep);
      syncWorldPlacementsAndStats();
    },
    [worldBridgeOverWater, syncWorldPlacementsAndStats],
  );

  const handleCommitWorldInfraDraft = useCallback(() => {
    const store = worldStoreRef.current;
    if (!store || !worldInfraDrawMode) return;
    if (worldInfraDraftPoints.length < 2) {
      showToast('Click at least 2 points on terrain first');
      return;
    }
    if (worldInfraDrawMode === 'road') {
      const styleLabel = worldRoadStyle.charAt(0).toUpperCase() + worldRoadStyle.slice(1);
      const road: IslandRoad = {
        id: store.allocateStableId('road'),
        name: `${styleLabel} Road #${store.getProject().roads.length + 1}`,
        style: worldRoadStyle,
        width: worldRoadWidth,
        curbs: worldRoadCurbs,
        points: worldInfraDraftPoints.map((p) => ({ ...p })),
      };
      store.addRoad(road);
      setWorldInfraDrawMode(null);
      setWorldInfraDraftPoints([]);
      syncWorldInfraAfterEdit();
      showToast(`Built "${road.name}"`);
      return;
    }

    const labelMap: Record<BarrierStyleId, string> = {
      wood_fence: 'Fence',
      stone_wall: 'Stone Wall',
      palisade: 'Palisade',
      rope_post: 'Rope Rail',
      hedge: 'Hedge',
      iron_rail: 'Iron Rail',
    };
    const barrier: IslandBarrier = {
      id: store.allocateStableId('barrier'),
      name: `${labelMap[worldBarrierStyle]} #${store.getProject().barriers.length + 1}`,
      style: worldBarrierStyle,
      height: worldBarrierHeight,
      spacing: worldBarrierSpacing,
      closed: worldBarrierClosed,
      points: worldInfraDraftPoints.map((p) => ({ ...p })),
    };
    store.addBarrier(barrier);
    setWorldInfraDrawMode(null);
    setWorldInfraDraftPoints([]);
    syncWorldInfraAfterEdit();
    showToast(`Built "${barrier.name}"`);
  }, [
    worldInfraDrawMode,
    worldInfraDraftPoints,
    worldRoadStyle,
    worldRoadWidth,
    worldRoadCurbs,
    worldBarrierStyle,
    worldBarrierHeight,
    worldBarrierSpacing,
    worldBarrierClosed,
    syncWorldInfraAfterEdit,
    showToast,
  ]);

  const handleAddQuickSampleWorldRoad = () => {
    const store = worldStoreRef.current;
    if (!store) return;
    const proj = store.getProject();
    const isl = proj.islands[0];
    const cx = isl?.transform.x ?? 0;
    const cz = isl?.transform.z ?? 0;
    const span = Math.max(18, (isl?.transform.scaleX ?? 42) * 0.65);
    const count = proj.roads.length + 1;
    const angle = ((count - 1) * Math.PI) / 4;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const points: IslandPathPoint[] = [-0.85, -0.35, 0.15, 0.75].map((t, idx) => {
      const d = t * span;
      const sway = Math.sin(idx * 1.4) * 3.5;
      return {
        x: Number((cx + cos * d - sin * sway).toFixed(2)),
        z: Number((cz + sin * d + cos * sway).toFixed(2)),
      };
    });
    const road: IslandRoad = {
      id: store.allocateStableId('road'),
      name: `Road #${count}`,
      style: worldRoadStyle,
      width: worldRoadWidth,
      curbs: worldRoadCurbs,
      points,
    };
    store.addRoad(road);
    syncWorldInfraAfterEdit();
    showToast(`Added "${road.name}"`);
  };

  const handleAddQuickSampleWorldBarrier = () => {
    const store = worldStoreRef.current;
    if (!store) return;
    const proj = store.getProject();
    const isl = proj.islands[0];
    const cx = (isl?.transform.x ?? 0) + (proj.barriers.length % 2 === 0 ? 8 : -8);
    const cz = (isl?.transform.z ?? 0) + 6;
    const r = 7.5;
    const points: IslandPathPoint[] = [0, 1, 2, 3].map((i) => {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      return {
        x: Number((cx + Math.cos(a) * r).toFixed(2)),
        z: Number((cz + Math.sin(a) * r).toFixed(2)),
      };
    });
    const count = proj.barriers.length + 1;
    const barrier: IslandBarrier = {
      id: store.allocateStableId('barrier'),
      name: `Enclosure #${count}`,
      style: worldBarrierStyle,
      height: worldBarrierHeight,
      spacing: worldBarrierSpacing,
      closed: true,
      points,
    };
    store.addBarrier(barrier);
    syncWorldInfraAfterEdit();
    showToast(`Added "${barrier.name}"`);
  };

  const handleUpdateWorldRoad = (roadId: string, patch: Partial<IslandRoad>) => {
    const store = worldStoreRef.current;
    if (!store) return;
    store.updateRoad(roadId, (prev) => ({ ...prev, ...patch }), 'Edit road settings');
    syncWorldInfraAfterEdit();
  };

  const handleDeleteWorldRoad = (roadId: string) => {
    const store = worldStoreRef.current;
    if (!store) return;
    store.deleteRoad(roadId);
    syncWorldInfraAfterEdit();
    showToast('Removed road');
  };

  const handleUpdateWorldBarrier = (barrierId: string, patch: Partial<IslandBarrier>) => {
    const store = worldStoreRef.current;
    if (!store) return;
    store.updateBarrier(barrierId, (prev) => ({ ...prev, ...patch }), 'Edit barrier settings');
    syncWorldInfraAfterEdit();
  };

  const handleDeleteWorldBarrier = (barrierId: string) => {
    const store = worldStoreRef.current;
    if (!store) return;
    store.deleteBarrier(barrierId);
    syncWorldInfraAfterEdit();
    showToast('Removed barrier');
  };

  const handleToggleWorldBridgeOverWater = (enabled: boolean) => {
    setWorldBridgeOverWater(enabled);
    const rep = controllerRef.current?.setWorldBridgeOverWater(enabled);
    if (rep) setWorldInfraReport(rep);
  };

  const handleGradeTerrainAlongWorldRoad = (roadId: string) => {
    const store = worldStoreRef.current;
    const ctrl = controllerRef.current;
    if (!store || !ctrl) return;
    const hf = ctrl.getWorldHeightField();
    const adapter = ctrl.getWorldInfraAdapter();
    const road = store.getProject().roads.find((r) => r.id === roadId);
    if (!hf || !adapter || !road) return;

    const beforeSnapshots = new Map<string, Float32Array>();
    for (const ck of hf.getChunkKeys()) {
      const ch = hf.getChunk(ck);
      if (ch) beforeSnapshots.set(ck, new Float32Array(ch.heights));
    }

    const dirtyKeys = adapter.gradeTerrainAlongRoad(hf, road);
    if (!dirtyKeys.length) {
      showToast('No terrain changes needed under road');
      return;
    }

    const beforeDirty = new Map<string, Float32Array>();
    const afterDirty = new Map<string, Float32Array>();
    for (const ck of dirtyKeys) {
      const prev = beforeSnapshots.get(ck);
      const ch = hf.getChunk(ck);
      if (prev && ch) {
        beforeDirty.set(ck, prev);
        afterDirty.set(ck, new Float32Array(ch.heights));
      }
    }

    const applyChunkSnapshots = (snaps: Map<string, Float32Array>) => {
      const activeHf = controllerRef.current?.getWorldHeightField();
      if (!activeHf) return;
      const changedKeys: string[] = [];
      for (const [ck, heights] of snaps.entries()) {
        const ch = activeHf.getChunk(ck);
        if (ch && ch.heights.length === heights.length) {
          ch.heights.set(heights);
          ch.revision += 1;
          activeHf.markChunkDirty(ck);
          changedKeys.push(ck);
        }
      }
      if (changedKeys.length) {
        syncWorldChunksAfterMutation(changedKeys);
        const rep = controllerRef.current?.getWorldInfraSyncReport();
        if (rep) setWorldInfraReport(rep);
      }
    };

    syncWorldChunksAfterMutation(dirtyKeys);
    const rep = ctrl.getWorldInfraSyncReport();
    if (rep) setWorldInfraReport(rep);

    store.pushExecutedCommand({
      type: 'infra-grade',
      label: `Grade terrain under ${road.name}`,
      execute: () => applyChunkSnapshots(afterDirty),
      undo: () => applyChunkSnapshots(beforeDirty),
      redo: () => applyChunkSnapshots(afterDirty),
    });
    showToast(`Graded terrain under "${road.name}" (${dirtyKeys.length} chunk(s))`);
  };

  const handleChangeWorldInteractionMode = (mode: WorldInteractionMode) => {
    setWorldInteractionMode(mode);
    if (mode === 'camera') setWorldLockWarning(null);
    if (mode === 'sculpt') {
      setWorldWaterDrawMode(null);
      setWorldInfraDrawMode(null);
      setWorldBiomeDrawMode(null);
      setWorldNatureMode(null);
      setWorldObjectMode(null);
    }
    controllerRef.current?.setWorldSculptState(mode, worldBrush.radius);
  };

  useEffect(() => {
    controllerRef.current?.setWorldNatureTool(worldNatureMode, worldNatureBrush.radius);
  }, [worldNatureMode, worldNatureBrush.radius]);

  useEffect(() => {
    const store = worldStoreRef.current;
    controllerRef.current?.setWorldObjectTool(
      worldObjectMode,
      worldSelectedPlacementIds,
      store?.getProject().placements,
    );
  }, [worldObjectMode, worldSelectedPlacementIds, worldVersion]);

  useEffect(() => {
    controllerRef.current?.getWorldObjectTransformController().setSettings(worldObjectTransformSettings);
  }, [worldObjectTransformSettings]);

  const handleSetWorldNatureMode = (mode: 'paint' | 'erase' | 'replace' | null) => {
    setWorldNatureMode(mode);
    if (mode) {
      setWorldWaterDrawMode(null);
      setWorldWaterDraftPoints([]);
      setWorldInfraDrawMode(null);
      setWorldInfraDraftPoints([]);
      setWorldBiomeDrawMode(null);
      setWorldBiomeDraftPoints([]);
      setWorldObjectMode(null);
      setWorldNatureBrush((prev) => ({
        ...prev,
        mode: mode === 'paint' ? 'paint' : mode === 'erase' ? 'erase' : 'replace',
      }));
    }
    if (mode && worldInteractionMode !== 'camera') {
      setWorldInteractionMode('camera');
      controllerRef.current?.setWorldSculptState('camera', worldBrush.radius);
    }
  };

  const handleSetWorldObjectMode = (mode: 'place' | 'select' | 'move' | null) => {
    setWorldObjectMode(mode);
    if (mode) {
      setWorldWaterDrawMode(null);
      setWorldWaterDraftPoints([]);
      setWorldInfraDrawMode(null);
      setWorldInfraDraftPoints([]);
      setWorldBiomeDrawMode(null);
      setWorldBiomeDraftPoints([]);
      setWorldNatureMode(null);
      setWorldObjectTransformSettings((prev) => ({
        ...prev,
        tool: mode,
      }));
    }
    if (mode && worldInteractionMode !== 'camera') {
      setWorldInteractionMode('camera');
      controllerRef.current?.setWorldSculptState('camera', worldBrush.radius);
    }
  };

  const applyNatureDab = useCallback(
    (hit: { x: number; y: number; z: number }, strokeCount: number) => {
      const store = worldStoreRef.current;
      const ctrl = controllerRef.current;
      if (!store || !ctrl) return;
      const proj = store.getProject();
      const sampler = ctrl.getTerrainSampler();
      const mask = ctrl.getWorldExclusionMask();

      if (worldNatureMode === 'erase') {
        const res = NaturePainter.eraseInRadius({
          project: proj,
          centerX: hit.x,
          centerZ: hit.z,
          radius: worldNatureBrush.radius,
        });
        const prevReport = worldNatureStrokeReportRef.current;
        worldNatureStrokeReportRef.current = {
          ...res.report,
          removedIds: [...(prevReport?.removedIds ?? []), ...res.report.removedIds],
          skippedByLockedLayer:
            (prevReport?.skippedByLockedLayer ?? 0) + res.report.skippedByLockedLayer,
        };
        if (res.report.removedIds.length > 0) {
          store.replaceProjectFromCommand({
            ...proj,
            placements: res.nextPlacements,
          });
          syncWorldPlacementsAndStats();
          setWorldVersion((v) => v + 1);
        }
        return;
      }

      const rep = NaturePainter.paintStroke({
        project: proj,
        centerX: hit.x,
        centerZ: hit.z,
        brush: worldNatureBrush,
        savedPresets,
        sampler,
        exclusionMask: mask,
        allocateId: (prefix) => store.allocateStableId(prefix),
        strokeCounter: strokeCount,
      });
      const prevReport = worldNatureStrokeReportRef.current;
      worldNatureStrokeReportRef.current = {
        added: [...(prevReport?.added ?? []), ...rep.added],
        removedIds: [],
        replacedCount: 0,
        skippedByExclusion: (prevReport?.skippedByExclusion ?? 0) + rep.skippedByExclusion,
        skippedBySlope: (prevReport?.skippedBySlope ?? 0) + rep.skippedBySlope,
        skippedBySpacing: (prevReport?.skippedBySpacing ?? 0) + rep.skippedBySpacing,
        skippedByLockedLayer: (prevReport?.skippedByLockedLayer ?? 0) + rep.skippedByLockedLayer,
      };
      if (rep.added.length > 0) {
        store.replaceProjectFromCommand({
          ...proj,
          placements: [...proj.placements, ...rep.added],
        });
        syncWorldPlacementsAndStats();
        setWorldVersion((v) => v + 1);
      }
    },
    [worldNatureMode, worldNatureBrush, savedPresets, syncWorldPlacementsAndStats],
  );

  worldNatureStrokeStartRef.current = (hit) => {
    const store = worldStoreRef.current;
    if (!store || (worldNatureMode !== 'paint' && worldNatureMode !== 'erase')) return;
    worldNatureStrokeBeforeRef.current = JSON.parse(
      JSON.stringify(store.getProject().placements),
    ) as WorldPlacement[];
    worldNatureStrokeReportRef.current = null;
    worldNatureStrokeCounterRef.current += 1;
    applyNatureDab(hit, worldNatureStrokeCounterRef.current);
  };

  worldNatureStrokeDabRef.current = (hit) => {
    if (worldNatureMode !== 'paint' && worldNatureMode !== 'erase') return;
    worldNatureStrokeCounterRef.current += 1;
    applyNatureDab(hit, worldNatureStrokeCounterRef.current);
  };

  worldNatureStrokeEndRef.current = () => {
    const store = worldStoreRef.current;
    const before = worldNatureStrokeBeforeRef.current;
    const summaryRep = worldNatureStrokeReportRef.current;
    worldNatureStrokeBeforeRef.current = null;
    worldNatureStrokeReportRef.current = null;
    if (summaryRep) setWorldNatureLastReport(summaryRep);
    if (!store || !before) return;
    const after = JSON.parse(JSON.stringify(store.getProject().placements)) as WorldPlacement[];
    if (before.length === after.length && JSON.stringify(before) === JSON.stringify(after)) {
      if (summaryRep && summaryRep.skippedByLockedLayer > 0 && summaryRep.added.length === 0 && summaryRep.removedIds.length === 0) {
        showToast('Nature layer or placement is locked');
      }
      return;
    }
    const label =
      worldNatureMode === 'erase'
        ? `Erase nature (-${Math.max(0, before.length - after.length)})`
        : `Paint nature (+${Math.max(0, after.length - before.length)})`;
    store.pushExecutedCommand({
      type: 'placements-replace',
      label,
      execute: () => {
        store.replaceProjectFromCommand({
          ...store.getProject(),
          placements: JSON.parse(JSON.stringify(after)) as WorldPlacement[],
        });
      },
      undo: () => {
        store.replaceProjectFromCommand({
          ...store.getProject(),
          placements: JSON.parse(JSON.stringify(before)) as WorldPlacement[],
        });
      },
      redo: () => {
        store.replaceProjectFromCommand({
          ...store.getProject(),
          placements: JSON.parse(JSON.stringify(after)) as WorldPlacement[],
        });
      },
    });
    const validIds = new Set(after.map((p) => p.id));
    setWorldSelectedPlacementIds((prev) => prev.filter((id) => validIds.has(id)));
  };

  worldNatureClickRef.current = (hit) => {
    const store = worldStoreRef.current;
    const ctrl = controllerRef.current;
    if (!store || !ctrl || worldNatureMode !== 'replace') return;
    const res = NaturePainter.replaceInRadius({
      project: store.getProject(),
      centerX: hit.x,
      centerZ: hit.z,
      brush: worldNatureBrush,
      savedPresets,
      sampler: ctrl.getTerrainSampler(),
      exclusionMask: ctrl.getWorldExclusionMask(),
    });
    setWorldNatureLastReport(res.report);
    if (res.report.replacedCount > 0) {
      store.replacePlacements(res.nextPlacements, `Replace ${res.report.replacedCount} nature`);
      syncWorldPlacementsAndStats();
      showToast(`Replaced ${res.report.replacedCount} nature asset(s)`);
    } else if (res.report.skippedByLockedLayer > 0) {
      showToast('Target nature layer or placement is locked');
    } else {
      showToast('No editable nature inside brush radius');
    }
  };

  const handleScatterWorldNature = () => {
    const store = worldStoreRef.current;
    const ctrl = controllerRef.current;
    if (!store || !ctrl) return;
    const proj = store.getProject();
    const rep = NaturePainter.scatterWorldArea({
      project: proj,
      savedPresets,
      sampler: ctrl.getTerrainSampler(),
      exclusionMask: ctrl.getWorldExclusionMask(),
      allocateId: (prefix) => store.allocateStableId(prefix),
      seed: worldNatureBrush.seed + proj.placements.length * 13,
      density: worldNatureScatterDensity,
      exclusionRule: worldNatureBrush.exclusionRule,
      respectBiomes: worldNatureBrush.respectBiomes,
    });
    setWorldNatureLastReport(rep);
    if (rep.added.length > 0) {
      store.addPlacements(rep.added, `Auto-scatter ${rep.added.length} biome nature`);
      syncWorldPlacementsAndStats();
      showToast(`Scattered ${rep.added.length} nature assets (${rep.skippedByExclusion} excluded)`);
    } else {
      showToast('No suitable unexcluded spots found for auto-scatter');
    }
  };

  const handleClearWorldNature = () => {
    const store = worldStoreRef.current;
    if (!store) return;
    const proj = store.getProject();
    const kept = proj.placements.filter((p) => {
      if (p.kind !== 'nature') return true;
      return Boolean(p.locked) || isLayerLocked(proj.layers, p.layerId);
    });
    const removedCount = proj.placements.length - kept.length;
    if (removedCount === 0) {
      showToast('No unlocked nature assets to clear');
      return;
    }
    store.replacePlacements(kept, `Clear ${removedCount} nature`);
    const keptIds = new Set(kept.map((p) => p.id));
    setWorldSelectedPlacementIds((prev) => prev.filter((id) => keptIds.has(id)));
    syncWorldPlacementsAndStats();
    showToast(`Cleared ${removedCount} nature assets`);
  };

  worldObjectPlaceClickRef.current = (hit) => {
    const store = worldStoreRef.current;
    const ctrl = controllerRef.current;
    if (!store || !ctrl) return;
    const proj = store.getProject();
    const tCtrl = ctrl.getWorldObjectTransformController();
    const sampler = ctrl.getTerrainSampler();
    const builtinSpec = BUILTIN_OBJECT_TEMPLATES.find((t) => t.id === worldObjectActiveTemplateId);

    let placement: WorldPlacement | null = null;
    if (builtinSpec) {
      const effectiveSpec =
        builtinSpec.kind === worldObjectKind
          ? builtinSpec
          : { ...builtinSpec, kind: worldObjectKind };
      placement = tCtrl.createPlacementFromTemplate({
        spec: effectiveSpec,
        x: hit.x,
        z: hit.z,
        sampler,
        project: proj,
        allocateId: (prefix) => store.allocateStableId(prefix),
      });
    } else {
      const cachedGlb = getCachedCustomGlb(worldObjectActiveTemplateId);
      if (cachedGlb) {
        placement = tCtrl.createPlacementFromCustomGlb({
          glb: cachedGlb,
          kind: worldObjectKind,
          x: hit.x,
          z: hit.z,
          sampler,
          project: proj,
          allocateId: (prefix) => store.allocateStableId(prefix),
        });
      }
    }

    if (!placement) {
      showToast('Select a building template or imported GLB first');
      return;
    }
    if (isLayerLocked(proj.layers, placement.layerId)) {
      showToast('Target Buildings / Props layer is locked');
      return;
    }
    store.addPlacements([placement], `Place ${placement.presetName || placement.kind}`);
    setWorldSelectedPlacementIds([placement.id]);
    syncWorldPlacementsAndStats();
    showToast(`Placed "${placement.presetName || placement.kind}"`);
  };

  worldPlacementSelectRef.current = (hit) => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    const nextIds = ctrl
      .getWorldObjectTransformController()
      .toggleSelection(hit.placementId ?? '', hit.additive);
    setWorldSelectedPlacementIds(nextIds);
  };

  worldPlacementDragEndRef.current = (hit) => {
    const store = worldStoreRef.current;
    const ctrl = controllerRef.current;
    if (!store || !ctrl) return;
    const proj = store.getProject();
    const targetIds = worldSelectedPlacementIds.includes(hit.placementId)
      ? worldSelectedPlacementIds
      : [hit.placementId];
    const tCtrl = ctrl.getWorldObjectTransformController();
    const res = tCtrl.movePlacementsTo({
      project: proj,
      targetIds,
      targetX: hit.x,
      targetZ: hit.z,
      sampler: ctrl.getTerrainSampler(),
      alignGround: worldObjectTransformSettings.alignToGround,
    });
    if (res.movedCount > 0) {
      store.replacePlacements(res.nextPlacements, `Move ${res.movedCount} placement(s)`);
      syncWorldPlacementsAndStats();
    } else {
      showToast('Placement or layer is locked');
      syncWorldPlacementsAndStats();
    }
  };

  const handleChangeWorldObjectTemplate = (templateId: string, inferredKind?: 'building' | 'prop') => {
    setWorldObjectActiveTemplateId(templateId);
    if (inferredKind) {
      setWorldObjectKind(inferredKind);
    }
  };

  const handleChangeWorldOptimization = (next: IslandOptimizationSettings) => {
    setWorldOptimization(next);
    syncWorldPlacementsAndStats(next);
  };

  const handleTransformSelectedWorldPlacements = (params: {
    deltaYawDeg?: number;
    scale?: number;
    footprintRadius?: number;
    kind?: 'building' | 'prop';
    locked?: boolean;
  }) => {
    const store = worldStoreRef.current;
    const ctrl = controllerRef.current;
    if (!store || !ctrl || worldSelectedPlacementIds.length === 0) return;
    const tCtrl = ctrl.getWorldObjectTransformController();
    const nextPlacements = tCtrl.transformPlacements({
      project: store.getProject(),
      targetIds: worldSelectedPlacementIds,
      sampler: ctrl.getTerrainSampler(),
      delta: params.deltaYawDeg
        ? { yawRad: (params.deltaYawDeg * Math.PI) / 180 }
        : undefined,
      absolute: {
        scale: params.scale,
        footprintRadius: params.footprintRadius,
        kind: params.kind,
        locked: params.locked,
      },
    });
    store.replacePlacements(nextPlacements, 'Transform selected placements');
    syncWorldPlacementsAndStats();
  };

  const handleAlignSelectedWorldPlacementsToGround = () => {
    const store = worldStoreRef.current;
    const ctrl = controllerRef.current;
    if (!store || !ctrl || worldSelectedPlacementIds.length === 0) return;
    const nextPlacements = ctrl
      .getWorldObjectTransformController()
      .alignPlacementsToGround(
        store.getProject(),
        worldSelectedPlacementIds,
        ctrl.getTerrainSampler(),
      );
    store.replacePlacements(nextPlacements, 'Align selected to ground');
    syncWorldPlacementsAndStats();
    showToast('Aligned selected placement(s) to terrain');
  };

  const handleDuplicateSelectedWorldPlacements = () => {
    const store = worldStoreRef.current;
    const ctrl = controllerRef.current;
    if (!store || !ctrl || worldSelectedPlacementIds.length === 0) return;
    const res = ctrl.getWorldObjectTransformController().duplicateSelected({
      project: store.getProject(),
      targetIds: worldSelectedPlacementIds,
      sampler: ctrl.getTerrainSampler(),
      allocateId: (prefix) => store.allocateStableId(prefix),
    });
    if (res.createdIds.length === 0) {
      showToast('Target layer is locked');
      return;
    }
    store.replacePlacements(res.nextPlacements, `Duplicate ${res.createdIds.length} placement(s)`);
    setWorldSelectedPlacementIds(res.createdIds);
    syncWorldPlacementsAndStats();
    showToast(`Duplicated ${res.createdIds.length} placement(s)`);
  };

  const handleDeleteSelectedWorldPlacements = useCallback(() => {
    const store = worldStoreRef.current;
    const ctrl = controllerRef.current;
    if (!store || !ctrl || worldSelectedPlacementIds.length === 0) return;
    const res = ctrl
      .getWorldObjectTransformController()
      .deleteSelected(store.getProject(), worldSelectedPlacementIds);
    if (res.deletedCount === 0) {
      showToast('Selected placement(s) or layer locked');
      return;
    }
    store.replacePlacements(res.nextPlacements, `Delete ${res.deletedCount} placement(s)`);
    setWorldSelectedPlacementIds([]);
    syncWorldPlacementsAndStats();
    showToast(`Deleted ${res.deletedCount} placement(s)`);
  }, [worldSelectedPlacementIds, showToast, syncWorldPlacementsAndStats]);

  const handleClearWorldObjects = () => {
    const store = worldStoreRef.current;
    if (!store) return;
    const proj = store.getProject();
    const kept = proj.placements.filter((p) => {
      if (p.kind === 'nature') return true;
      return Boolean(p.locked) || isLayerLocked(proj.layers, p.layerId);
    });
    const removed = proj.placements.length - kept.length;
    if (removed === 0) {
      showToast('No unlocked buildings or props to clear');
      return;
    }
    store.replacePlacements(kept, `Clear ${removed} building(s)/prop(s)`);
    const keptIds = new Set(kept.map((p) => p.id));
    setWorldSelectedPlacementIds((prev) => prev.filter((id) => keptIds.has(id)));
    syncWorldPlacementsAndStats();
    showToast(`Cleared ${removed} building(s)/prop(s)`);
  };

  const handleSelectWorldCameraPreset = (preset: WorldCameraPreset) => {
    setWorldCameraPreset(preset);
    controllerRef.current?.setWorldCameraPreset(preset);
  };

  const handleUndoWorld = useCallback(() => {
    const store = worldStoreRef.current;
    if (!store) return;
    const cmd = store.undo();
    if (!cmd) return;
    const validIds = new Set(store.getProject().placements.map((p) => p.id));
    setWorldSelectedPlacementIds((prev) => prev.filter((id) => validIds.has(id)));
    if (cmd.type === 'placements-replace' || cmd.type === 'sculpt-stroke') {
      if (activeTab === 'world' || controllerRef.current?.getCurrentMode() === 'world') {
        syncWorldPlacementsAndStats();
      }
    } else if (cmd.type === 'biome-replace') {
      if (activeTab === 'world' || controllerRef.current?.getCurrentMode() === 'world') {
        syncWorldBiomesAfterEdit();
      }
    } else if (cmd.type === 'infra-replace') {
      if (activeTab === 'world' || controllerRef.current?.getCurrentMode() === 'world') {
        syncWorldInfraAfterEdit();
      }
    } else if (
      cmd.type === 'islands-replace' ||
      cmd.type === 'world-resolution-update' ||
      cmd.type === 'water-replace' ||
      cmd.type === 'world-sea-level'
    ) {
      if (activeTab === 'world' || controllerRef.current?.getCurrentMode() === 'world') {
        syncViewportWithWorldStore({
          resetCamera: false,
          forceRepopulate: cmd.type === 'islands-replace' || cmd.type === 'water-replace',
          markDirty: true,
        });
      }
    }
    showToast(`Undid: ${cmd.label}`);
  }, [
    activeTab,
    showToast,
    syncViewportWithWorldStore,
    syncWorldInfraAfterEdit,
    syncWorldBiomesAfterEdit,
    syncWorldPlacementsAndStats,
  ]);

  const handleRedoWorld = useCallback(() => {
    const store = worldStoreRef.current;
    if (!store) return;
    const cmd = store.redo();
    if (!cmd) return;
    const validIds = new Set(store.getProject().placements.map((p) => p.id));
    setWorldSelectedPlacementIds((prev) => prev.filter((id) => validIds.has(id)));
    if (cmd.type === 'placements-replace' || cmd.type === 'sculpt-stroke') {
      if (activeTab === 'world' || controllerRef.current?.getCurrentMode() === 'world') {
        syncWorldPlacementsAndStats();
      }
    } else if (cmd.type === 'biome-replace') {
      if (activeTab === 'world' || controllerRef.current?.getCurrentMode() === 'world') {
        syncWorldBiomesAfterEdit();
      }
    } else if (cmd.type === 'infra-replace') {
      if (activeTab === 'world' || controllerRef.current?.getCurrentMode() === 'world') {
        syncWorldInfraAfterEdit();
      }
    } else if (
      cmd.type === 'islands-replace' ||
      cmd.type === 'world-resolution-update' ||
      cmd.type === 'water-replace' ||
      cmd.type === 'world-sea-level'
    ) {
      if (activeTab === 'world' || controllerRef.current?.getCurrentMode() === 'world') {
        syncViewportWithWorldStore({
          resetCamera: false,
          forceRepopulate: cmd.type === 'islands-replace' || cmd.type === 'water-replace',
          markDirty: true,
        });
      }
    }
    showToast(`Redid: ${cmd.label}`);
  }, [
    activeTab,
    showToast,
    syncViewportWithWorldStore,
    syncWorldInfraAfterEdit,
    syncWorldBiomesAfterEdit,
    syncWorldPlacementsAndStats,
  ]);

  const handleToggleWorldLayerVisible = (layerId: string, visible: boolean) => {
    worldStoreRef.current?.setLayerState(layerId, { visible });
    if (activeTab === 'world' || controllerRef.current?.getCurrentMode() === 'world') {
      syncViewportWithWorldStore({ resetCamera: false });
    }
  };

  const handleToggleWorldLayerLocked = (layerId: string, locked: boolean) => {
    worldStoreRef.current?.setLayerState(layerId, { locked });
  };

  const handleCreateWorldFromWizard = async (project: WorldProject, warnings: string[]) => {
    const store = worldStoreRef.current;
    if (!store) return;
    sculptEngineRef.current?.getNonDestructiveLayer().clear();
    setWorldLockWarning(null);
    setWorldSelectedPlacementIds([]);
    setWorldNatureLastReport(null);
    setWorldNatureMode(null);
    setWorldObjectMode(null);
    store.setActiveProject(project, {});
    setIsNewWorldWizardOpen(false);
    setActiveTab('world');
    syncViewportWithWorldStore({ resetCamera: true, forceRepopulate: true });
    try {
      await store.saveProjectNow();
      await refreshSavedWorldsList();
      showToast(
        warnings.length
          ? `Created "${project.metadata.name}" (${warnings.length} migration note)`
          : `Created "${project.metadata.name}" (${project.settings.width}×${project.settings.length}m)`,
      );
    } catch {
      showToast(`Created "${project.metadata.name}" (local memory active)`);
    }
  };

  const handleOpenSavedWorld = async (id: string) => {
    const store = worldStoreRef.current;
    if (!store) return;
    const ok = await store.loadProject(id);
    if (!ok) {
      showToast('World project not found in IndexedDB');
      return;
    }
    sculptEngineRef.current?.getNonDestructiveLayer().clear();
    setWorldLockWarning(null);
    setWorldSelectedPlacementIds([]);
    setWorldNatureLastReport(null);
    setWorldNatureMode(null);
    setWorldObjectMode(null);
    setIsNewWorldWizardOpen(false);
    setActiveTab('world');
    syncViewportWithWorldStore({ resetCamera: true });
    showToast(`Opened "${store.getProject().metadata.name}"`);
  };

  const handleRestoreWorldRecovery = async (id: string) => {
    const store = worldStoreRef.current;
    if (!store) return;
    const ok = await store.restoreRecovery(id);
    if (!ok) {
      showToast('No recovery draft available');
      return;
    }
    sculptEngineRef.current?.getNonDestructiveLayer().clear();
    setWorldLockWarning(null);
    setIsNewWorldWizardOpen(false);
    setActiveTab('world');
    syncViewportWithWorldStore({ resetCamera: true });
    showToast(`Restored autosave recovery for "${store.getProject().metadata.name}"`);
  };

  const handleDeleteSavedWorld = async (id: string) => {
    const store = worldStoreRef.current;
    if (!store) return;
    await store.deleteSavedProject(id);
    await refreshSavedWorldsList();
    showToast('Deleted saved world project');
  };

  const syncWorldChunksSnapshot = () => {
    const store = worldStoreRef.current;
    if (!store) return null;
    const hf = controllerRef.current?.getWorldHeightField();
    if (hf && controllerRef.current?.getCurrentMode() === 'world') {
      const exported = hf.exportChunkBuffers();
      store.syncTerrainChunkBuffers(exported.buffers, exported.docs, false);
    }
    return store;
  };

  const handleSaveWorldNow = async () => {
    const store = syncWorldChunksSnapshot();
    if (!store) return;
    try {
      await store.saveProjectNow();
      await refreshSavedWorldsList();
      showToast(`Saved "${store.getProject().metadata.name}"`);
    } catch {
      showToast('Failed to save world project');
    }
  };

  const handleExportNativeArchive = () => {
    const store = syncWorldChunksSnapshot();
    if (!store) return;
    const res = exportNativeProjectArchive(store.getProject(), store.getChunkBuffers());
    saveBlob(new Blob([res.zipBytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), res.filename);
    showToast(`Exported Native Archive: ${res.filename}`);
  };

  const handleExportNativeJson = () => {
    const store = syncWorldChunksSnapshot();
    if (!store) return;
    const res = exportNativeProjectJsonBundle(store.getProject(), store.getChunkBuffers());
    saveBlob(new Blob([res.json], { type: 'application/json' }), res.filename);
    showToast(`Exported Native JSON: ${res.filename}`);
  };

  const handleImportNativeFile = async (file: File) => {
    const store = worldStoreRef.current;
    if (!store) return;
    const rawBuffer = await file.arrayBuffer();
    const imported = importNativeProjectFromBytesOrText(rawBuffer);
    sculptEngineRef.current?.getNonDestructiveLayer().clear();
    setWorldLockWarning(null);
    setWorldSelectedPlacementIds([]);
    setWorldNatureLastReport(null);
    setWorldNatureMode(null);
    setWorldObjectMode(null);
    store.setActiveProject(imported.project, imported.chunkBuffers);
    setIsWorldExportOpen(false);
    setActiveTab('world');
    const hasChunks = Object.keys(imported.chunkBuffers).length > 0;
    syncViewportWithWorldStore({ resetCamera: true, forceRepopulate: !hasChunks, markDirty: true });
    try {
      await store.saveProjectNow();
      await refreshSavedWorldsList();
    } catch {
      // Ignore IndexedDB quota restrictions
    }
    showToast(`Imported Native Project "${imported.project.metadata.name}"`);
  };

  const handleExportRuntimePackage = async (opts: {
    respectLayerExportFlags: boolean;
    includeEmbeddedGlbs: boolean;
  }) => {
    const store = syncWorldChunksSnapshot();
    if (!store) return;
    const pkg = await exportGenericRuntimePackage(store.getProject(), store.getChunkBuffers(), {
      respectLayerExportFlags: opts.respectLayerExportFlags,
      includeEmbeddedGlbs: opts.includeEmbeddedGlbs,
      resolveCustomGlbBytes: opts.includeEmbeddedGlbs ? getCustomGlbBinaryBuffer : undefined,
    });
    saveBlob(new Blob([pkg.zipBytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), pkg.filename);
    showToast(`Exported Runtime Package: ${pkg.filename}`);
  };

  const handleExportWorldGlbPreview = async () => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    if (ctrl.getCurrentMode() !== 'world') {
      syncViewportWithWorldStore({ resetCamera: false });
    }
    await ctrl.exportCurrentGlb();
    showToast('World preview GLB exported');
  };

  const handleVerifyWorldExports = async () => {
    const store = syncWorldChunksSnapshot();
    if (!store) {
      throw new Error('WorldStore is unavailable.');
    }
    return runWorldExportVerificationSuite({
      project: store.getProject(),
      chunkBuffers: store.getChunkBuffers(),
      resolveCustomGlbBytes: getCustomGlbBinaryBuffer,
    });
  };

  const handleRunWorldMemoryDiagnostics = async (options?: {
    onProgress?: (progress: MemoryLifecycleProgress) => void;
    signal?: AbortSignal;
  }): Promise<CacheAwareMemoryVerificationResult> => {
    const store = syncWorldChunksSnapshot();
    if (!store) {
      throw new Error('WorldStore is unavailable.');
    }
    const harness = createWorldLifecycleHarness({
      project: store.getProject(),
      enableTextures: true,
    });
    try {
      return await runCacheAwareMemoryVerification({
        harness,
        cycles: 20,
        signal: options?.signal,
        onProgress: options?.onProgress,
      });
    } finally {
      harness.teardown();
    }
  };

  const handleChangeWorldResolution = (res: TerrainResolution) => {
    const store = worldStoreRef.current;
    if (!store) return;
    store.updateTerrainResolution(res);
    if (activeTab === 'world' || controllerRef.current?.getCurrentMode() === 'world') {
      syncViewportWithWorldStore({ resetCamera: false, markDirty: true });
    }
    showToast(`Terrain resolution set to ${res} (${store.getProject().settings.cellSize}m cell)`);
  };

  const handleMigrateActiveV7ToWorld = async () => {
    const store = worldStoreRef.current;
    if (!store) return;
    sculptEngineRef.current?.getNonDestructiveLayer().clear();
    setWorldLockWarning(null);
    setWorldSelectedPlacementIds([]);
    setWorldNatureLastReport(null);
    setWorldNatureMode(null);
    setWorldObjectMode(null);
    const res = migrateV7SavedIslandEntryToWorldProject(activeIsland);
    store.setActiveProject(res.project, {});
    setActiveTab('world');
    syncViewportWithWorldStore({ resetCamera: true, forceRepopulate: true });
    try {
      await store.saveProjectNow();
      await refreshSavedWorldsList();
    } catch {
      // Ignore IndexedDB quota errors in restricted environments
    }
    showToast(`Migrated "${activeIsland.name}" to V8 World`);
  };

  const handleChangeTab = (nextTab: SidebarTabId) => {
    setActiveTab(nextTab);
    const ctrl = controllerRef.current;
    if (nextTab === 'world') {
      void refreshSavedWorldsList();
      if (ctrl) {
        syncViewportWithWorldStore({ resetCamera: ctrl.getCurrentMode() !== 'world' });
      }
      return;
    }
    if (!ctrl) return;

    if (nextTab === 'island') {
      ctrl.enterIslandMode(
        islandConfig,
        islandPlacements,
        islandOptimization,
        ctrl.getCurrentMode() !== 'island',
        islandRoads,
        islandBarriers,
      );
      return;
    }

    if (nextTab === 'glb' || nextTab === 'characters') {
      const targetId = activeGlbId || customGlbs[0]?.id || null;
      const targetInfo = customGlbs.find((g) => g.id === targetId);
      const scale = targetId === activeGlbId ? glbScale : (targetInfo?.defaultScale ?? 1);
      if (targetId && targetId !== activeGlbId) {
        setActiveGlbId(targetId);
        setGlbScale(scale);
        setGlbClipIndex(0);
      }
      ctrl.enterGlbViewerMode(targetId, {
        scale,
        clipIndex: targetId === activeGlbId ? glbClipIndex : 0,
        playing: glbAnimPlaying,
        wireframe: glbWireframe,
        showBounds: glbShowBounds,
        resetCamera: ctrl.getCurrentMode() !== 'glb',
      });
      return;
    }

    const mode = ctrl.getCurrentMode();
    if (nextTab !== 'foundation' && (mode === 'island' || mode === 'glb' || mode === 'world')) {
      if (nextTab === 'variants' && variantsList.length >= 2) {
        ctrl.restoreVariantsGrid(locks);
      } else {
        ctrl.generateSingle(currentOptions(), seed, false);
        ctrl.resetCamera(assetType);
      }
    }
  };

  const handleImportGlbFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files).filter((f) => /\.(glb|gltf)$/i.test(f.name));
    if (!arr.length) {
      showToast('Select a .glb or .gltf file');
      return;
    }

    let lastLoadedId: string | null = null;
    let lastScale = 1;
    let lastName = '';

    for (const file of arr) {
      try {
        const loaded = await importGlbFile(file);
        lastLoadedId = loaded.info.id;
        lastScale = loaded.info.defaultScale;
        lastName = loaded.info.name;
      } catch (err) {
        showToast(err instanceof Error ? `GLB error: ${err.message}` : `Failed to load ${file.name}`);
      }
    }

    if (!lastLoadedId) return;
    const nextList = listCachedCustomGlbs();
    setCustomGlbs(nextList);
    setActiveGlbId(lastLoadedId);
    setGlbScale(lastScale);
    setGlbClipIndex(0);
    setActiveTab('glb');
    controllerRef.current?.enterGlbViewerMode(lastLoadedId, {
      scale: lastScale,
      clipIndex: 0,
      playing: glbAnimPlaying,
      wireframe: glbWireframe,
      showBounds: glbShowBounds,
      resetCamera: true,
    });
    showToast(`Imported "${lastName}"`);
  };

  const handleSelectGlb = (id: string) => {
    const found = customGlbs.find((g) => g.id === id);
    if (!found) return;
    setActiveGlbId(id);
    setGlbScale(found.defaultScale);
    setGlbClipIndex(0);
    setActiveTab((prev) => (prev === 'characters' ? 'characters' : 'glb'));
    controllerRef.current?.enterGlbViewerMode(id, {
      scale: found.defaultScale,
      clipIndex: 0,
      playing: glbAnimPlaying,
      wireframe: glbWireframe,
      showBounds: glbShowBounds,
      resetCamera: true,
    });
  };

  const handleDeleteGlb = async (id: string) => {
    await deleteCustomGlb(id);
    const nextList = listCachedCustomGlbs();
    setCustomGlbs(nextList);
    const remainingPresets = savedPresets.filter((p) => p.preset.customGlbId !== id);
    if (remainingPresets.length !== savedPresets.length) {
      let curPresets = savedPresets;
      for (const p of savedPresets) {
        if (p.preset.customGlbId === id) {
          curPresets = deleteLocalPreset(p.id);
        }
      }
      setSavedPresets(curPresets);
    }

    if (activeGlbId === id) {
      const fallback = nextList[0] || null;
      setActiveGlbId(fallback ? fallback.id : null);
      setGlbScale(fallback ? fallback.defaultScale : 1);
      setGlbClipIndex(0);
      if (activeTab === 'glb') {
        controllerRef.current?.enterGlbViewerMode(fallback ? fallback.id : null, {
          scale: fallback ? fallback.defaultScale : 1,
          clipIndex: 0,
          playing: glbAnimPlaying,
          wireframe: glbWireframe,
          showBounds: glbShowBounds,
          resetCamera: true,
        });
      }
    }
    if (controllerRef.current?.getCurrentMode() === 'island') {
      controllerRef.current.syncIslandPlacements(islandPlacements, islandOptimization);
    }
    showToast('Removed custom GLB');
  };

  const handleRenameGlb = (id: string, name: string) => {
    setCustomGlbs((prev) => prev.map((g) => (g.id === id ? { ...g, name } : g)));
    void updateCustomGlbMeta(id, { name });
  };

  const handleChangeGlbScale = (nextScale: number) => {
    const clamped = Math.min(100, Math.max(0.001, nextScale));
    setGlbScale(clamped);
    if (activeGlbId) {
      setCustomGlbs((prev) => prev.map((g) => (g.id === activeGlbId ? { ...g, defaultScale: clamped } : g)));
      void updateCustomGlbMeta(activeGlbId, { defaultScale: clamped });
    }
    controllerRef.current?.updateGlbViewerTransform(clamped, glbShowBounds);
  };

  const handleChangeGlbClipIndex = (idx: number) => {
    setGlbClipIndex(idx);
    controllerRef.current?.setGlbViewerPlayback(idx, glbAnimPlaying);
  };

  const handleToggleGlbPlay = () => {
    const next = !glbAnimPlaying;
    setGlbAnimPlaying(next);
    controllerRef.current?.setGlbViewerPlayback(glbClipIndex, next);
  };

  const handleToggleGlbWireframe = () => {
    const next = !glbWireframe;
    setGlbWireframe(next);
    controllerRef.current?.setGlbViewerWireframe(next);
  };

  const handleToggleGlbBounds = () => {
    const next = !glbShowBounds;
    setGlbShowBounds(next);
    controllerRef.current?.setGlbViewerBounds(next);
  };

  const handleSaveGlbToLibrary = (placeOnIsland: boolean, glbIdOverride?: string) => {
    const targetId = glbIdOverride ?? activeGlbId;
    const glb = customGlbs.find((g) => g.id === targetId);
    if (!glb) {
      showToast('Import a .GLB file first');
      return;
    }
    const payload = createPresetPayload({
      type: 'glb',
      species: 'generic',
      customGlbId: glb.id,
      customGlbName: glb.name,
      customGlbScale: glbScale,
      seed: 1,
      variantSeeds: [1],
      size: 1,
      density: 55,
      detail: 2,
      hueJitter: 0,
      palette: 'forest',
      season: 'summer',
      locks,
    });
    const next = saveLocalPreset(glb.name, payload);
    setSavedPresets(next);
    if (next[0]) setIslandActivePresetId(next[0].id);

    if (placeOnIsland) {
      setIslandTool('place');
      setActiveTab('island');
      controllerRef.current?.enterIslandMode(
        islandConfig,
        islandPlacements,
        islandOptimization,
        controllerRef.current?.getCurrentMode() !== 'island',
        islandRoads,
        islandBarriers,
      );
      showToast(`"${glb.name}" ready — click island land to place`);
    } else {
      showToast(`Saved "${glb.name}" to Library`);
    }
  };

  const handleMainDragOver = (e: DragEvent<HTMLElement>) => {
    if (e.dataTransfer?.types?.includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (!isDraggingGlb) setIsDraggingGlb(true);
    }
  };

  const handleMainDragLeave = (e: DragEvent<HTMLElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsDraggingGlb(false);
    }
  };

  const handleMainDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setIsDraggingGlb(false);
    const files = e.dataTransfer?.files;
    if (files?.length) {
      void handleImportGlbFiles(files);
    }
  };

  const handleSaveCurrentToLibrary = () => {
    const rawTag =
      assetType === 'tree'
        ? species
        : assetType === 'bush'
          ? `${bushSpecies} bush`
          : assetType === 'flower'
            ? `${flowerSpecies} flower`
            : assetType === 'rock'
              ? `${rockSpecies} rock`
              : `${grassSpecies} grass`;
    const label = `${rawTag[0].toUpperCase()}${rawTag.slice(1)} #${seed}`;
    const next = saveLocalPreset(label, buildCurrentPreset());
    setSavedPresets(next);
    if (next[0]) setIslandActivePresetId(next[0].id);
    showToast(`Saved "${label}" to Library`);
  };

  const handleAddStarterAssets = () => {
    const next = addStarterLibraryPresets();
    setSavedPresets(next);
    if (next[0]) setIslandActivePresetId(next[0].id);
    showToast('Added 7 starter assets to Library');
  };

  const handleCreateRandomIsland = () => {
    const entry = createRandomIslandEntry(islandWorkspace.islands.length + 1);
    setIslandWorkspace((ws) => ({
      activeIslandId: entry.id,
      islands: [entry, ...ws.islands],
    }));
    setIslandHistory([]);
    setSelectedPlacementId(null);
    setIslandDraftPoints([]);
    if (activeTab === 'island' || controllerRef.current?.getCurrentMode() === 'island') {
      controllerRef.current?.enterIslandMode(
        entry.config,
        entry.placements,
        entry.optimization,
        true,
        entry.roads || [],
        entry.barriers || [],
      );
    }
    showToast(`Created ${entry.name} (${entry.config.shape})`);
  };

  const handleSelectIsland = (id: string) => {
    const target = islandWorkspace.islands.find((isl) => isl.id === id);
    if (!target) return;
    setIslandWorkspace((ws) => ({ ...ws, activeIslandId: target.id }));
    setIslandHistory([]);
    setSelectedPlacementId(null);
    setIslandDraftPoints([]);
    if (activeTab === 'island' || controllerRef.current?.getCurrentMode() === 'island') {
      controllerRef.current?.enterIslandMode(
        target.config,
        target.placements,
        target.optimization,
        true,
        target.roads || [],
        target.barriers || [],
      );
    }
    showToast(`Switched to "${target.name}"`);
  };

  const handleDuplicateIsland = () => {
    const now = new Date().toISOString();
    const cloned: SavedIslandEntry = {
      id: `isl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `${activeIsland.name} Copy`,
      createdAt: now,
      updatedAt: now,
      config: { ...activeIsland.config },
      optimization: { ...activeIsland.optimization },
      placements: activeIsland.placements.map((p, idx) => ({
        ...p,
        id: `pl-cp-${Date.now()}-${idx}`,
      })),
      roads: (activeIsland.roads || []).map((r, idx) => ({
        ...r,
        id: `road-cp-${Date.now()}-${idx}`,
      })),
      barriers: (activeIsland.barriers || []).map((b, idx) => ({
        ...b,
        id: `bar-cp-${Date.now()}-${idx}`,
      })),
    };
    setIslandWorkspace((ws) => ({
      activeIslandId: cloned.id,
      islands: [cloned, ...ws.islands],
    }));
    setIslandHistory([]);
    setSelectedPlacementId(null);
    setIslandDraftPoints([]);
    if (activeTab === 'island' || controllerRef.current?.getCurrentMode() === 'island') {
      controllerRef.current?.enterIslandMode(
        cloned.config,
        cloned.placements,
        cloned.optimization,
        true,
        cloned.roads || [],
        cloned.barriers || [],
      );
    }
    showToast(`Cloned "${activeIsland.name}"`);
  };

  const handleDeleteIsland = (id: string) => {
    const remaining = islandWorkspace.islands.filter((isl) => isl.id !== id);
    let nextList = remaining;
    if (nextList.length === 0) {
      nextList = [createRandomIslandEntry(1)];
    }
    const nextActive =
      islandWorkspace.activeIslandId === id
        ? nextList[0]
        : nextList.find((i) => i.id === islandWorkspace.activeIslandId) || nextList[0];

    setIslandWorkspace({
      activeIslandId: nextActive.id,
      islands: nextList,
    });
    setIslandHistory([]);
    setSelectedPlacementId(null);
    setIslandDraftPoints([]);
    if (activeTab === 'island' || controllerRef.current?.getCurrentMode() === 'island') {
      controllerRef.current?.enterIslandMode(
        nextActive.config,
        nextActive.placements,
        nextActive.optimization,
        true,
        nextActive.roads || [],
        nextActive.barriers || [],
      );
    }
    showToast(remaining.length === 0 ? 'Created fresh random island' : 'Island deleted');
  };

  const handleRenameIsland = (name: string) => {
    updateActiveIsland((isl) => ({ ...isl, name }));
  };

  const handleChangeIslandConfig = (nextCfg: IslandConfig) => {
    const ctrl = controllerRef.current;
    if (!ctrl) {
      updateActiveIsland((isl) => ({ ...isl, config: nextCfg }));
      return;
    }
    const shapeChanged =
      islandConfig.seed !== nextCfg.seed ||
      islandConfig.shape !== nextCfg.shape ||
      islandConfig.radius !== nextCfg.radius;
    ctrl.updateIslandConfig(nextCfg);
    if (!shapeChanged) {
      updateActiveIsland((isl) => ({ ...isl, config: nextCfg }));
      return;
    }
    const resnapped = islandPlacements.map((p) => ({
      ...p,
      y: Number(ctrl.getIslandHeightAt(p.x, p.z).toFixed(3)),
    }));
    updateActiveIsland((isl) => ({ ...isl, config: nextCfg, placements: resnapped }));
    if (resnapped.length) {
      ctrl.syncIslandPlacements(resnapped, islandOptimization);
    }
  };

  const handleRandomizeIslandSeed = () => {
    const nextSeed = Math.floor(Math.random() * 99999);
    handleChangeIslandConfig({ ...islandConfig, seed: nextSeed });
    showToast(`Generated island shape #${nextSeed}`);
  };

  const handleChangeIslandOptimization = (nextOpt: IslandOptimizationSettings) => {
    updateActiveIsland((isl) => ({ ...isl, optimization: nextOpt }));
    controllerRef.current?.syncIslandPlacements(islandPlacements, nextOpt);
  };

  const handleUpdateSelectedIslandPlacement = (patch: { rotationY?: number; scale?: number }) => {
    if (!selectedPlacementId) return;
    commitIslandPlacements(
      (prev) =>
        prev.map((p) =>
          p.id === selectedPlacementId
            ? {
                ...p,
                rotationY: patch.rotationY ?? p.rotationY,
                scale: patch.scale ?? p.scale,
              }
            : p,
        ),
      false,
    );
  };

  const handleDuplicateSelectedIslandPlacement = () => {
    const src = islandPlacements.find((p) => p.id === selectedPlacementId);
    if (!src) return;
    const ctrl = controllerRef.current;
    const ang = Math.random() * Math.PI * 2;
    const nx = src.x + Math.cos(ang) * 1.8;
    const nz = src.z + Math.sin(ang) * 1.8;
    const ny = ctrl ? ctrl.getIslandHeightAt(nx, nz) : src.y;
    const clone: IslandPlacement = {
      ...src,
      id: `pl-dup-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      x: Number(nx.toFixed(3)),
      y: Number((ny >= 0.08 ? ny : src.y).toFixed(3)),
      z: Number(nz.toFixed(3)),
      rotationY: Number((Math.random() * Math.PI * 2).toFixed(4)),
    };
    commitIslandPlacements((prev) => [...prev, clone]);
    setSelectedPlacementId(clone.id);
    showToast(`Duplicated "${src.presetName}"`);
  };

  const handleAutoPopulateIsland = () => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    let pool = savedPresets;
    if (!pool.length) {
      pool = addStarterLibraryPresets();
      setSavedPresets(pool);
      if (pool[0]) setIslandActivePresetId(pool[0].id);
    }
    const scatterSeed = Math.floor(Math.random() * 999999);
    const added = generateIslandBiomeScatter({
      config: islandConfig,
      presets: pool,
      density: islandScatterDensity,
      scatterSeed,
      existingPlacements: islandPlacements,
      getHeightAt: (x, z) => ctrl.getIslandHeightAt(x, z),
      getSlopeAt: (x, z) => ctrl.getIslandSlopeAt(x, z),
    });
    if (!added.length) {
      showToast('No open buildable space left on this island');
      return;
    }
    commitIslandPlacements((prev) => [...prev, ...added]);
    showToast(`Populated ${added.length} biome assets across ${activeIsland.name}`);
  };

  const handleDeleteSelectedIslandPlacement = () => {
    if (!selectedPlacementId) return;
    commitIslandPlacements((prev) => prev.filter((p) => p.id !== selectedPlacementId));
    setSelectedPlacementId(null);
    showToast('Deleted selected asset');
  };

  const handleUndoIslandPlacement = () => {
    if (!islandHistory.length) return;
    const prevList = islandHistory[islandHistory.length - 1];
    setIslandHistory((h) => h.slice(0, -1));
    updateActiveIsland((isl) => ({ ...isl, placements: prevList }));
    setSelectedPlacementId(null);
    controllerRef.current?.syncIslandPlacements(prevList, islandOptimization);
    showToast('Undid last island edit');
  };

  const handleDeleteRoad = useCallback(
    (id: string) => {
      const nextRoads = islandRoads.filter((r) => r.id !== id);
      updateActiveIsland((isl) => ({ ...isl, roads: nextRoads }));
      controllerRef.current?.syncIslandInfrastructure(nextRoads, islandBarriers);
      showToast('Road removed');
    },
    [islandRoads, islandBarriers, updateActiveIsland, showToast],
  );

  const handleDeleteBarrier = useCallback(
    (id: string) => {
      const nextBarriers = islandBarriers.filter((b) => b.id !== id);
      updateActiveIsland((isl) => ({ ...isl, barriers: nextBarriers }));
      controllerRef.current?.syncIslandInfrastructure(islandRoads, nextBarriers);
      showToast('Barrier removed');
    },
    [islandRoads, islandBarriers, updateActiveIsland, showToast],
  );

  islandInfraEraseRef.current = (hit) => {
    if (hit.roadId) handleDeleteRoad(hit.roadId);
    else if (hit.barrierId) handleDeleteBarrier(hit.barrierId);
  };

  const handleChangeIslandTool = (nextTool: IslandTool) => {
    if ((islandTool === 'road' || islandTool === 'barrier') && nextTool !== islandTool) {
      setIslandDraftPoints([]);
    }
    setIslandTool(nextTool);
  };

  const handleCommitIslandDraft = useCallback(() => {
    if (islandDraftPoints.length < 2) {
      showToast('Click at least 2 points on the island first');
      return;
    }
    if (islandTool === 'road') {
      const styleLabel =
        islandRoadStyle.charAt(0).toUpperCase() + islandRoadStyle.slice(1);
      const road: IslandRoad = {
        id: `road-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: `${styleLabel} #${islandRoads.length + 1}`,
        style: islandRoadStyle,
        width: islandRoadWidth,
        curbs: islandRoadCurbs,
        points: islandDraftPoints,
      };
      const nextRoads = [...islandRoads, road];
      updateActiveIsland((isl) => ({ ...isl, roads: nextRoads }));
      controllerRef.current?.syncIslandInfrastructure(nextRoads, islandBarriers);
      setIslandDraftPoints([]);
      showToast(`Built "${road.name}"`);
      return;
    }
    if (islandTool === 'barrier') {
      const labelMap: Record<BarrierStyleId, string> = {
        wood_fence: 'Fence',
        stone_wall: 'Stone Wall',
        palisade: 'Palisade',
        rope_post: 'Rope Rail',
        hedge: 'Hedge',
        iron_rail: 'Iron Rail',
      };
      const barrier: IslandBarrier = {
        id: `bar-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: `${labelMap[islandBarrierStyle]} #${islandBarriers.length + 1}`,
        style: islandBarrierStyle,
        height: islandBarrierHeight,
        spacing: islandBarrierSpacing,
        closed: islandBarrierClosed,
        points: islandDraftPoints,
      };
      const nextBarriers = [...islandBarriers, barrier];
      updateActiveIsland((isl) => ({ ...isl, barriers: nextBarriers }));
      controllerRef.current?.syncIslandInfrastructure(islandRoads, nextBarriers);
      setIslandDraftPoints([]);
      showToast(`Built "${barrier.name}"`);
    }
  }, [
    islandDraftPoints,
    islandTool,
    islandRoadStyle,
    islandRoadWidth,
    islandRoadCurbs,
    islandRoads,
    islandBarriers,
    islandBarrierStyle,
    islandBarrierHeight,
    islandBarrierSpacing,
    islandBarrierClosed,
    updateActiveIsland,
    showToast,
  ]);

  const handleClearIsland = () => {
    if (!islandPlacements.length && !islandRoads.length && !islandBarriers.length) return;
    setIslandHistory((h) => [...h.slice(-24), islandPlacements]);
    updateActiveIsland((isl) => ({ ...isl, placements: [], roads: [], barriers: [] }));
    setSelectedPlacementId(null);
    setIslandDraftPoints([]);
    controllerRef.current?.syncIslandPlacements([], islandOptimization);
    controllerRef.current?.syncIslandInfrastructure([], []);
    showToast('Island cleared');
  };

  const handleExportIslandJson = () => {
    downloadJson(`island-${islandConfig.shape}-${islandConfig.seed}.json`, {
      format: 'environment-island-layout-v7',
      savedAt: new Date().toISOString(),
      name: activeIsland.name,
      config: islandConfig,
      optimization: islandOptimization,
      placements: islandPlacements,
      roads: islandRoads,
      barriers: islandBarriers,
    });
    showToast('Island layout JSON exported');
  };

  const handleImportIslandJson = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text());
      const res = validateIslandLayoutJson(parsed);
      if (!res.ok) {
        showToast(res.error);
        return;
      }
      const now = new Date().toISOString();
      const importedEntry: SavedIslandEntry = {
        id: `isl-imp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: res.layout.name || `Imported ${res.layout.config.shape} #${res.layout.config.seed}`,
        createdAt: now,
        updatedAt: now,
        config: res.layout.config,
        optimization: res.layout.optimization,
        placements: res.layout.placements,
        roads: res.layout.roads || [],
        barriers: res.layout.barriers || [],
      };
      setIslandWorkspace((ws) => ({
        activeIslandId: importedEntry.id,
        islands: [importedEntry, ...ws.islands],
      }));
      setIslandHistory([]);
      setSelectedPlacementId(null);
      setIslandDraftPoints([]);
      if (activeTab === 'island' || controllerRef.current?.getCurrentMode() === 'island') {
        controllerRef.current?.enterIslandMode(
          importedEntry.config,
          importedEntry.placements,
          importedEntry.optimization,
          true,
          importedEntry.roads || [],
          importedEntry.barriers || [],
        );
      }
      showToast(`Imported "${importedEntry.name}" (${importedEntry.placements.length} assets)`);
    } catch {
      showToast('Failed to read island layout JSON');
    }
  };

  const handleCaptureScreenshot = async () => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    try {
      await ctrl.captureScreenshotPng();
      showToast('Snapshot PNG saved');
    } catch {
      showToast('Failed to capture PNG');
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSaveWorldNow();
        return;
      }
      if (activeTab === 'world') {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          if (e.shiftKey) {
            handleRedoWorld();
          } else {
            handleUndoWorld();
          }
          return;
        }
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
          e.preventDefault();
          handleRedoWorld();
          return;
        }
        if (worldWaterDrawMode && e.key === 'Enter') {
          e.preventDefault();
          handleCommitWorldWaterDraft();
          return;
        }
        if (worldWaterDrawMode && e.key === 'Escape') {
          e.preventDefault();
          setWorldWaterDrawMode(null);
          setWorldWaterDraftPoints([]);
          return;
        }
        if (worldWaterDrawMode && e.key === 'Backspace' && worldWaterDraftPoints.length > 0) {
          e.preventDefault();
          setWorldWaterDraftPoints((prev) => prev.slice(0, -1));
          return;
        }
        if (worldInfraDrawMode && e.key === 'Enter') {
          e.preventDefault();
          handleCommitWorldInfraDraft();
          return;
        }
        if (worldInfraDrawMode && e.key === 'Escape') {
          e.preventDefault();
          setWorldInfraDrawMode(null);
          setWorldInfraDraftPoints([]);
          return;
        }
        if (worldInfraDrawMode && e.key === 'Backspace' && worldInfraDraftPoints.length > 0) {
          e.preventDefault();
          setWorldInfraDraftPoints((prev) => prev.slice(0, -1));
          return;
        }
        if (worldBiomeDrawMode === 'polygon' && e.key === 'Enter') {
          e.preventDefault();
          handleCommitWorldBiomeDraft();
          return;
        }
        if (worldBiomeDrawMode && e.key === 'Escape') {
          e.preventDefault();
          setWorldBiomeDrawMode(null);
          setWorldBiomeDraftPoints([]);
          return;
        }
        if (worldBiomeDrawMode === 'polygon' && e.key === 'Backspace' && worldBiomeDraftPoints.length > 0) {
          e.preventDefault();
          setWorldBiomeDraftPoints((prev) => prev.slice(0, -1));
          return;
        }
        if (e.key === 'Escape') {
          if (worldNatureMode) {
            e.preventDefault();
            setWorldNatureMode(null);
            return;
          }
          if (worldObjectMode) {
            e.preventDefault();
            setWorldObjectMode(null);
            return;
          }
          if (worldSelectedPlacementIds.length > 0) {
            e.preventDefault();
            setWorldSelectedPlacementIds([]);
            return;
          }
        }
        if (
          (e.key === 'Delete' || e.key === 'Backspace') &&
          !worldWaterDrawMode &&
          !worldInfraDrawMode &&
          worldBiomeDrawMode !== 'polygon' &&
          worldSelectedPlacementIds.length > 0
        ) {
          e.preventDefault();
          handleDeleteSelectedWorldPlacements();
          return;
        }
        return;
      }
      if (activeTab !== 'island') return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (islandHistory.length > 0) {
          const prevList = islandHistory[islandHistory.length - 1];
          setIslandHistory((h) => h.slice(0, -1));
          updateActiveIsland((isl) => ({ ...isl, placements: prevList }));
          setSelectedPlacementId(null);
          controllerRef.current?.syncIslandPlacements(prevList, islandOptimization);
          showToast('Undid last island edit');
        }
        return;
      }

      if (e.key === 'Enter' && (islandTool === 'road' || islandTool === 'barrier')) {
        e.preventDefault();
        handleCommitIslandDraft();
        return;
      }

      if (e.key === 'Escape' && islandDraftPoints.length > 0) {
        e.preventDefault();
        setIslandDraftPoints([]);
        showToast('Draft path cleared');
        return;
      }

      if (e.key === 'Backspace' && (islandTool === 'road' || islandTool === 'barrier') && islandDraftPoints.length > 0) {
        e.preventDefault();
        setIslandDraftPoints((prev) => prev.slice(0, -1));
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedPlacementId) {
        e.preventDefault();
        commitIslandPlacements((prev) => prev.filter((p) => p.id !== selectedPlacementId));
        setSelectedPlacementId(null);
        showToast('Deleted selected asset');
        return;
      }

      const toolKeys: Record<string, IslandTool> = {
        '1': 'place',
        '2': 'brush',
        '3': 'move',
        '4': 'select',
        '5': 'erase',
        '6': 'road',
        '7': 'barrier',
      };
      const nextTool = toolKeys[e.key];
      if (nextTool) {
        handleChangeIslandTool(nextTool);
        showToast(`Tool: ${nextTool}`);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeTab,
    islandHistory,
    islandOptimization,
    selectedPlacementId,
    islandTool,
    islandDraftPoints.length,
    commitIslandPlacements,
    updateActiveIsland,
    handleCommitIslandDraft,
    handleUndoWorld,
    handleRedoWorld,
    worldWaterDrawMode,
    worldWaterDraftPoints.length,
    handleCommitWorldWaterDraft,
    worldInfraDrawMode,
    worldInfraDraftPoints.length,
    handleCommitWorldInfraDraft,
    worldBiomeDrawMode,
    worldBiomeDraftPoints.length,
    handleCommitWorldBiomeDraft,
    worldNatureMode,
    worldObjectMode,
    worldSelectedPlacementIds.length,
    handleDeleteSelectedWorldPlacements,
    showToast,
  ]);

  const editorProject = (void worldVersion, worldStoreRef.current!.getProject());
  const editorHistory = worldStoreRef.current!.getHistorySnapshot();
  const editorSaveStatus = worldStoreRef.current!.getSaveStatus();
  const editorIsDirty = worldStoreRef.current!.isDirty();
  const editorSaveLabel =
    editorSaveStatus.state === 'saving' ? 'Saving' : editorIsDirty ? 'Modified' : 'Saved';
  const editorWorkspaceLabel =
    activeTab === 'oak'
      ? 'Oak Studio'
      : activeTab === 'studio'
        ? 'Studio'
        : activeTab === 'variants'
          ? 'Variants'
          : activeTab === 'glb'
            ? 'GLB'
            : activeTab === 'foundation'
              ? 'Library'
              : activeTab === 'island'
                ? 'Island'
                : 'World';
  const editorSelectionLabel =
    worldSelectedPlacementIds.length > 0
      ? `${worldSelectedPlacementIds.length} world placement${worldSelectedPlacementIds.length === 1 ? '' : 's'}`
      : selectedIslandPlacement
        ? `Island: ${selectedIslandPlacement.presetName}`
        : 'No selection';

  // UI-3: keep viewport selection (placements / island object / biome) and the
  // unified scene selection in sync without overriding hierarchy-only picks
  // (rivers, lakes, roads, barriers, layers, islands).
  const prevViewportSelectionRef = useRef<{
    world: string;
    island: string | null;
    biome: string | null;
  }>({
    world: worldSelectedPlacementIds.join(','),
    island: selectedPlacementId,
    biome: worldSelectedBiomeId,
  });

  useEffect(() => {
    const prev = prevViewportSelectionRef.current;
    const nextWorld = worldSelectedPlacementIds.join(',');
    if (prev.world !== nextWorld) {
      if (worldSelectedPlacementIds.length > 0) {
        const firstId = worldSelectedPlacementIds[0];
        setSceneSelection({ kind: 'world-placement', id: firstId });
      } else {
        setSceneSelection((current) =>
          current?.kind === 'world-placement' ? null : current,
        );
      }
    }
    if (prev.island !== selectedPlacementId) {
      if (selectedPlacementId) {
        setSceneSelection({ kind: 'island-placement', id: selectedPlacementId });
      } else {
        setSceneSelection((current) =>
          current?.kind === 'island-placement' ? null : current,
        );
      }
    }
    if (prev.biome !== worldSelectedBiomeId) {
      if (worldSelectedBiomeId) {
        setSceneSelection({ kind: 'biome', id: worldSelectedBiomeId });
      } else {
        setSceneSelection((current) => (current?.kind === 'biome' ? null : current));
      }
    }
    prevViewportSelectionRef.current = {
      world: nextWorld,
      island: selectedPlacementId,
      biome: worldSelectedBiomeId,
    };
  }, [selectedPlacementId, worldSelectedBiomeId, worldSelectedPlacementIds]);

  const editorActiveToolLabel = (() => {
    if (activeTab === 'world') {
      if (worldObjectMode) return `World objects · ${worldObjectMode}`;
      if (worldNatureMode) return `Nature · ${worldNatureMode}`;
      if (worldWaterDrawMode) return `Water · draw ${worldWaterDrawMode}`;
      if (worldInfraDrawMode) return `Infrastructure · draw ${worldInfraDrawMode}`;
      if (worldBiomeDrawMode) return `Biomes · ${worldBiomeDrawMode}`;
      if (worldInteractionMode === 'sculpt') return `Sculpt · ${worldBrush.tool}`;
      if (worldInteractionMode === 'pan') return 'Hand (Pan)';
      return 'Camera';
    }
    if (activeTab === 'island') return `Island · ${islandTool}`;
    if (activeTab === 'glb') return 'GLB viewer';
    if (activeTab === 'oak') return 'Oak Studio';
    if (activeTab === 'variants') return 'Variants';
    if (activeTab === 'foundation') return 'Asset Library';
    return 'Studio';
  })();

  const handleSceneSelect = (selection: SceneSelection) => {
    setSceneSelection(selection);
    updateEditorLayout({ leftDockOpen: true, rightDockOpen: true, rightDockTab: 'inspector' });
    switch (selection.kind) {
      case 'world-placement':
        setWorldSelectedPlacementIds([selection.id]);
        if (activeTab !== 'world') handleChangeTab('world');
        break;
      case 'biome':
        setWorldSelectedBiomeId(selection.id);
        if (activeTab !== 'world') handleChangeTab('world');
        break;
      case 'world-island':
      case 'river':
      case 'lake':
      case 'world-road':
      case 'world-barrier':
      case 'world-layer':
        if (activeTab !== 'world') handleChangeTab('world');
        break;
      case 'island':
        handleSelectIsland(selection.id);
        break;
      case 'island-placement':
        setSelectedPlacementId(selection.id);
        break;
      case 'island-road':
      case 'island-barrier':
        break;
    }
  };

  const openSceneHierarchy = () =>
    updateEditorLayout({ leftDockOpen: true, leftDockView: 'scene' });
  const openEditorTools = () =>
    updateEditorLayout({ leftDockOpen: true, leftDockView: 'tools' });

  const openEditorBottomDock = (tab: BottomDockTab) => {
    updateEditorLayout({ bottomDockTab: tab, bottomDockOpen: true });
  };

  const editorMenus: EditorMenuGroup[] = [
    {
      id: 'file',
      label: 'File',
      items: [
        {
          id: 'new-world',
          label: 'New / Open World…',
          onSelect: () => {
            void refreshSavedWorldsList();
            setIsNewWorldWizardOpen(true);
          },
        },
        {
          id: 'save-world',
          label: 'Save World',
          disabled: editorSaveStatus.state === 'saving',
          onSelect: () => {
            void handleSaveWorldNow();
          },
        },
        {
          id: 'island-2d',
          label: '2D Island Editor…',
          separatorBefore: true,
          onSelect: () => setIsShapeEditor2DOpen(true),
        },
        {
          id: 'export-import',
          label: 'Export / Import…',
          onSelect: () => setIsWorldExportOpen(true),
        },
        {
          id: 'snapshot',
          label: 'Snapshot PNG',
          separatorBefore: true,
          onSelect: () => {
            void handleCaptureScreenshot();
          },
        },
      ],
    },
    {
      id: 'edit',
      label: 'Edit',
      items: [
        {
          id: 'undo-world',
          label: 'Undo World Edit',
          shortcut: 'Ctrl/Cmd+Z',
          disabled: !editorHistory.canUndo,
          onSelect: handleUndoWorld,
        },
        {
          id: 'redo-world',
          label: 'Redo World Edit',
          shortcut: 'Ctrl/Cmd+Shift+Z',
          disabled: !editorHistory.canRedo,
          onSelect: handleRedoWorld,
        },
      ],
    },
    {
      id: 'view',
      label: 'View',
      items: [
        {
          id: 'toggle-left',
          label: 'Toggle Left Dock',
          onSelect: () => updateEditorLayout({ leftDockOpen: !editorLayout.leftDockOpen }),
        },
        {
          id: 'toggle-right',
          label: 'Toggle Right Dock',
          onSelect: () => updateEditorLayout({ rightDockOpen: !editorLayout.rightDockOpen }),
        },
        {
          id: 'toggle-bottom',
          label: 'Toggle Bottom Dock',
          onSelect: () => updateEditorLayout({ bottomDockOpen: !editorLayout.bottomDockOpen }),
        },
        {
          id: 'toggle-ground',
          label: 'Toggle Ground',
          separatorBefore: true,
          onSelect: handleToggleGround,
        },
        {
          id: 'toggle-grid',
          label: 'Toggle Grid',
          onSelect: handleToggleGrid,
        },
        {
          id: 'center-camera',
          label: 'Center Camera',
          onSelect: handleResetView,
        },
        {
          id: 'camera-perspective',
          label: 'Camera: 3D Perspective',
          separatorBefore: true,
          onSelect: () => handleSelectWorldCameraPreset('perspective'),
        },
        {
          id: 'camera-top-3d',
          label: 'Camera: Top 3D',
          onSelect: () => handleSelectWorldCameraPreset('top-3d'),
        },
        {
          id: 'camera-top-2d',
          label: 'Camera: Top 2D',
          onSelect: () => handleSelectWorldCameraPreset('top-2d'),
        },
        {
          id: 'camera-game',
          label: 'Camera: Game Camera',
          onSelect: () => handleSelectWorldCameraPreset('game'),
        },
      ],
    },
    {
      id: 'world',
      label: 'World',
      items: [
        {
          id: 'world-new',
          label: 'New / Open World…',
          onSelect: () => {
            void refreshSavedWorldsList();
            setIsNewWorldWizardOpen(true);
          },
        },
        {
          id: 'world-save',
          label: 'Save World',
          disabled: editorSaveStatus.state === 'saving',
          onSelect: () => {
            void handleSaveWorldNow();
          },
        },
        {
          id: 'world-2d',
          label: '2D Island Editor…',
          onSelect: () => setIsShapeEditor2DOpen(true),
        },
        {
          id: 'world-export',
          label: 'Export / Import…',
          onSelect: () => setIsWorldExportOpen(true),
        },
        {
          id: 'world-migrate',
          label: 'Migrate Active V7 Island',
          separatorBefore: true,
          onSelect: () => {
            void handleMigrateActiveV7ToWorld();
          },
        },
      ],
    },
    {
      id: 'tools',
      label: 'Tools',
      items: [
        {
          id: 'tool-command-palette',
          label: 'Command Palette…',
          shortcut: 'Ctrl+K',
          onSelect: () => setIsCommandPaletteOpen(true),
        },
        ...(
          (['world', 'studio', 'oak', 'variants', 'glb'] as SidebarTabId[]).filter(
            (tab) => tab !== 'oak' || (assetType === 'tree' && species === 'oak'),
          )
        ).map((tab, idx) => ({
          id: `tool-${tab}`,
          label:
            tab === 'oak'
              ? 'Asset Lab: Oak Studio'
              : tab === 'studio'
                ? 'Asset Lab: Generator'
                : tab === 'variants'
                  ? 'Asset Lab: Variants'
                  : tab === 'glb'
                    ? 'Asset Lab: GLB'
                    : 'World Studio',
          separatorBefore: idx === 0,
          onSelect: () => handleChangeTab(tab),
        })),
        {
          id: 'tool-foundation-checks',
          label: 'Run Foundation Checks',
          separatorBefore: true,
          disabled: isVerifying,
          onSelect: handleRunVerification,
        },
      ],
    },
    {
      id: 'window',
      label: 'Window',
      items: [
        {
          id: 'window-left',
          label: 'Left Dock',
          onSelect: () => updateEditorLayout({ leftDockOpen: !editorLayout.leftDockOpen }),
        },
        {
          id: 'window-right',
          label: 'Right Dock',
          onSelect: () => updateEditorLayout({ rightDockOpen: !editorLayout.rightDockOpen }),
        },
        {
          id: 'window-bottom',
          label: 'Bottom Dock',
          onSelect: () => updateEditorLayout({ bottomDockOpen: !editorLayout.bottomDockOpen }),
        },
        ...EDITOR_LAYOUT_PRESETS.map((preset, index) => ({
          id: `layout-${preset.id}`,
          label: `Layout: ${preset.label}`,
          checked: editorLayout.preset === preset.id,
          separatorBefore: index === 0,
          onSelect: () => applyEditorLayoutPreset(preset.id),
        })),
        {
          id: 'window-reset',
          label: 'Reset Layout',
          separatorBefore: true,
          onSelect: () => applyEditorLayoutPreset('default'),
        },
      ],
    },
    {
      id: 'help',
      label: 'Help',
      items: [
        {
          id: 'help-shortcuts',
          label: 'Keyboard Shortcuts…',
          onSelect: () => openEditorBottomDock('shortcuts'),
        },
        {
          id: 'help-metrics',
          label: 'Measured baseline: 59.3 FPS · p95 16.8 ms',
          disabled: true,
          separatorBefore: true,
        },
      ],
    },
  ];

  return (
    <>
      <EditorShell
        leftDockOpen={editorLayout.leftDockOpen}
        rightDockOpen={editorLayout.rightDockOpen}
        bottomDockOpen={editorLayout.bottomDockOpen}
        leftDockWidth={editorLayout.leftDockWidth}
        rightDockWidth={editorLayout.rightDockWidth}
        bottomDockHeight={editorLayout.bottomDockHeight}
        onResizeLeftDock={(width) => updateEditorLayout({ leftDockWidth: width })}
        onResizeRightDock={(width) => updateEditorLayout({ rightDockWidth: width })}
        onResizeBottomDock={(height) => updateEditorLayout({ bottomDockHeight: height })}
        onViewportDragOver={handleMainDragOver}
        onViewportDragLeave={handleMainDragLeave}
        onViewportDrop={handleMainDrop}
        menuBar={
          <EditorMenuBar
            menus={editorMenus}
            projectName={editorProject.metadata.name}
            saveLabel={editorSaveLabel}
            isDirty={editorIsDirty}
          />
        }
        topToolbar={
          <TopToolbar
            canUndo={editorHistory.canUndo}
            canRedo={editorHistory.canRedo}
            onUndo={handleUndoWorld}
            onRedo={handleRedoWorld}
            onSave={() => {
              void handleSaveWorldNow();
            }}
            saveDisabled={editorSaveStatus.state === 'saving'}
            onNewWorld={() => {
              void refreshSavedWorldsList();
              setIsNewWorldWizardOpen(true);
            }}
            onOpenWorld={() => {
              void refreshSavedWorldsList();
              setIsNewWorldWizardOpen(true);
            }}
            onOpen2DIslands={() => setIsShapeEditor2DOpen(true)}
            onOpenExport={() => setIsWorldExportOpen(true)}
            onSnapshot={() => {
              void handleCaptureScreenshot();
            }}
            showGround={showGround}
            groundLabel={
              activeTab === 'island' ||
              activeTab === 'world' ||
              metrics.modeLabel.startsWith('Island') ||
              metrics.modeLabel.startsWith('World')
                ? 'Water'
                : 'Ground'
            }
            groundSurface={
              activeTab === 'world' || metrics.modeLabel.startsWith('World')
                ? ((void worldVersion, worldStoreRef.current!.getProject().settings.ground.surface) ?? 'auto')
                : activeTab === 'island' || metrics.modeLabel.startsWith('Island')
                  ? (islandConfig.ground?.surface ?? 'auto')
                  : studioGroundSettings.surface
            }
            onChangeGroundSurface={handleChangeViewportGroundSurface}
            showGrid={showGrid}
            onToggleGround={handleToggleGround}
            onToggleGrid={handleToggleGrid}
            onCenterCamera={handleResetView}
          />
        }
        workspaceBar={
          <WorkspaceBar
            activeTab={activeTab}
            worldInspectorSection={worldInspectorSection}
            onOpenAssetLab={() => {
              if (
                activeTab !== 'studio' &&
                activeTab !== 'oak' &&
                activeTab !== 'variants' &&
                activeTab !== 'glb'
              ) {
                handleChangeTab('studio');
              }
              updateEditorLayout({ leftDockOpen: true, leftDockView: 'tools' });
            }}
            onOpenCharacters={() => {
              handleChangeTab('characters');
              updateEditorLayout({ leftDockOpen: true, leftDockView: 'tools' });
            }}
            onSelectWorldWorkspace={(workspace: WorldTaskWorkspaceId) => {
              if (workspace === 'export') {
                setIsWorldExportOpen(true);
                return;
              }
              if (activeTab !== 'world') handleChangeTab('world');
              switch (workspace) {
                case 'world':
                  setWorldInspectorSection('dims');
                  break;
                case 'terrain':
                  setWorldInspectorSection('sculpt');
                  updateEditorLayout({ leftDockOpen: true, leftDockView: 'tools' });
                  break;
                case 'water':
                  setWorldInspectorSection('water');
                  updateEditorLayout({ leftDockOpen: true, leftDockView: 'tools' });
                  break;
                case 'infrastructure':
                  setWorldInspectorSection('roads');
                  updateEditorLayout({ leftDockOpen: true, leftDockView: 'tools' });
                  break;
                case 'nature':
                  setWorldInspectorSection('nature');
                  updateEditorLayout({ leftDockOpen: true, leftDockView: 'tools' });
                  break;
                case 'objects':
                  setWorldInspectorSection('objects');
                  updateEditorLayout({ leftDockOpen: true, leftDockView: 'tools' });
                  break;
              }
            }}
            leftDockOpen={editorLayout.leftDockOpen}
            rightDockOpen={editorLayout.rightDockOpen}
            bottomDockOpen={editorLayout.bottomDockOpen}
            onToggleLeftDock={() => updateEditorLayout({ leftDockOpen: !editorLayout.leftDockOpen })}
            onToggleRightDock={() => updateEditorLayout({ rightDockOpen: !editorLayout.rightDockOpen })}
            onToggleBottomDock={() => updateEditorLayout({ bottomDockOpen: !editorLayout.bottomDockOpen })}
          />
        }
        rightDock={
          <InspectorDock
            project={editorProject}
            island={activeIsland}
            selection={sceneSelection}
            selectedWorldPlacementIds={worldSelectedPlacementIds}
            selectedIslandPlacementId={selectedPlacementId}
            activeToolLabel={editorActiveToolLabel}
            workspaceLabel={editorWorkspaceLabel}
            rightDockTab={editorLayout.rightDockTab}
            onChangeRightDockTab={(tab) => updateEditorLayout({ rightDockTab: tab })}
            onOpenScene={openSceneHierarchy}
            onOpenTools={openEditorTools}
            metrics={metrics}
            saveLabel={editorSaveLabel}
            isDirty={editorIsDirty}
            onAlignSelectedWorldPlacements={handleAlignSelectedWorldPlacementsToGround}
            onDuplicateSelectedWorldPlacements={handleDuplicateSelectedWorldPlacements}
            onDeleteSelectedWorldPlacements={handleDeleteSelectedWorldPlacements}
            onDuplicateSelectedIslandPlacement={handleDuplicateSelectedIslandPlacement}
            onDeleteSelectedIslandPlacement={handleDeleteSelectedIslandPlacement}
            onDeleteWorldBiome={handleDeleteWorldBiome}
            onUpdateWorldBiome={handleUpdateWorldBiome}
            onDeleteWorldRiver={handleDeleteWorldRiver}
            onDeleteWorldLake={handleDeleteWorldLake}
            onDeleteWorldRoad={handleDeleteWorldRoad}
            onDeleteWorldBarrier={handleDeleteWorldBarrier}
            onUpdateWorldRiver={handleUpdateWorldRiver}
            onUpdateWorldLake={handleUpdateWorldLake}
            onUpdateWorldRoad={handleUpdateWorldRoad}
            onUpdateWorldBarrier={handleUpdateWorldBarrier}
            onToggleWorldLayerVisible={handleToggleWorldLayerVisible}
            onToggleWorldLayerLocked={handleToggleWorldLayerLocked}
            onDeleteIslandRoad={handleDeleteRoad}
            onDeleteIslandBarrier={handleDeleteBarrier}
            onFocusWorld={() => controllerRef.current?.focusWorldCenter()}
            onFocusIsland={() => controllerRef.current?.focusIslandCenter()}
            onOpenWorldWorkspace={() => handleChangeTab('world')}
            onOpenIslandWorkspace={() => handleChangeTab('island')}
          />
        }
        bottomDock={
          <BottomDock
            metrics={metrics}
            project={editorProject}
            saveLabel={editorSaveLabel}
            isDirty={editorIsDirty}
            historySnapshot={editorHistory}
            islandUndoCount={islandHistory.length}
            oakUndoCount={oakUndoStack.length}
            oakRedoCount={oakRedoStack.length}
            isExporting={isExporting}
            isVerifying={isVerifying}
            saveState={editorSaveStatus.state}
            savedPresets={savedPresets}
            customGlbs={customGlbs}
            activeGlbId={activeGlbId}
            onUndoWorld={handleUndoWorld}
            onRedoWorld={handleRedoWorld}
            onOpenAssetBrowser={() => updateEditorLayout({ leftDockOpen: true, leftDockView: 'assets' })}
            onOpenExport={() => setIsWorldExportOpen(true)}
            onRunVerification={handleRunVerification}
            activeTab={editorLayout.bottomDockTab}
            onChangeTab={(tab) => updateEditorLayout({ bottomDockTab: tab })}
            onCollapse={() => updateEditorLayout({ bottomDockOpen: false })}
          />
        }
        statusBar={
          <StatusBar
            workspaceLabel={editorWorkspaceLabel}
            saveLabel={editorSaveLabel}
            isDirty={editorIsDirty}
            modeLabel={metrics.modeLabel}
            selectionLabel={editorSelectionLabel}
            fps={metrics.fps}
            drawCalls={metrics.drawCalls}
            visibleTriangles={metrics.visibleTriangles}
            contextLost={contextLost}
          />
        }
        leftDock={
          <div className="flex h-full min-h-0 flex-col">
            <div
              className="flex h-9 shrink-0 items-center gap-1 border-b border-[#34443a] px-2"
              role="tablist"
              aria-label="Left dock panels"
            >
              {([
                { id: 'scene', label: 'Scene' },
                { id: 'assets', label: 'Assets' },
                { id: 'tools', label: 'Tools' },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={editorLayout.leftDockView === tab.id}
                  onClick={() =>
                    updateEditorLayout({
                      leftDockView: tab.id,
                    })
                  }
                  className={`rounded-[5px] px-2 py-1 text-[10.5px] font-semibold transition-colors ${
                    editorLayout.leftDockView === tab.id
                      ? 'bg-[#2c3c2c] text-[#e8ffd4]'
                      : 'text-[#9bada0] hover:bg-[#1d2a22] hover:text-[#edf4e9]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="min-h-0 flex-1">
              {editorLayout.leftDockView === 'scene' ? (
                <SceneHierarchy
                  project={editorProject}
                  island={activeIsland}
                  activeTab={activeTab}
                  activeToolLabel={editorActiveToolLabel}
                  selection={sceneSelection}
                  selectedWorldPlacementIds={worldSelectedPlacementIds}
                  selectedIslandPlacementId={selectedPlacementId}
                  selectedBiomeId={worldSelectedBiomeId}
                  onSelect={handleSceneSelect}
                />
              ) : editorLayout.leftDockView === 'assets' ? (
                <AssetBrowser
                  savedPresets={savedPresets}
                  customGlbs={customGlbs}
                  activeGlbId={activeGlbId}
                  activeIslandPresetId={islandActivePresetId}
                  onLoadPreset={(id) => {
                    const entry = savedPresets.find((p) => p.id === id);
                    if (entry) handleLoadLocalPreset(entry);
                  }}
                  onPaintPresetInWorld={(id) => {
                    setWorldNatureBrush((prev) => ({ ...prev, presetId: id }));
                    handleSetWorldNatureMode('paint');
                    setWorldInspectorSection('nature');
                    if (activeTab !== 'world') handleChangeTab('world');
                  }}
                  onDeletePreset={handleDeleteLocalPreset}
                  onImportPresetFile={(file) => {
                    void handleImportPresetFile(file);
                  }}
                  onAddStarterAssets={handleAddStarterAssets}
                  onImportGlbFiles={(files) => {
                    void handleImportGlbFiles(files);
                  }}
                  onSelectGlb={(id) => {
                    handleSelectGlb(id);
                    if (activeTab !== 'glb') handleChangeTab('glb');
                  }}
                  onSaveGlbToLibrary={(id) => handleSaveGlbToLibrary(false, id)}
                  onDeleteGlb={handleDeleteGlb}
                  onPlaceWorldObjectTemplate={(templateId) => {
                    setWorldObjectActiveTemplateId(templateId);
                    handleSetWorldObjectMode('place');
                    setWorldInspectorSection('objects');
                    if (activeTab !== 'world') handleChangeTab('world');
                  }}
                  onPaintWorldNatureItem={(presetId) => {
                    setWorldNatureBrush((prev) => ({ ...prev, presetId }));
                    handleSetWorldNatureMode('paint');
                    setWorldInspectorSection('nature');
                    if (activeTab !== 'world') handleChangeTab('world');
                  }}
                />
              ) : (
          <Sidebar
            embedded
            hideTabStrip
            assetType={assetType}
        species={species}
        bushSpecies={bushSpecies}
        flowerSpecies={flowerSpecies}
        grassSpecies={grassSpecies}
        rockSpecies={rockSpecies}
        size={size}
        density={density}
        detail={detail}
        seed={seed}
        palette={palette}
        season={season}
        variantCount={variantCount}
        forestCount={forestCount}
        locks={locks}
        wind={wind}
        hasSelectedVariant={selectedVariantIdx >= 0}
        selectedVariantSeed={selectedVariantSeed}
        isForestMode={isForestMode}
        isCompareMode={isCompareMode}
        isExporting={isExporting}
        isVerifying={isVerifying}
        metrics={metrics}
        savedPresets={savedPresets}
        verificationReport={verificationReport}
        oakStudio={oakStudio}
        oakSectionLocks={oakSectionLocks}
        canUndoOak={oakUndoStack.length > 0}
        canRedoOak={oakRedoStack.length > 0}
        pinnedBaseline={
          pinnedBaseline ? { seed: pinnedBaseline.seed, summary: pinnedBaseline.summary } : null
        }
        variationSettings={variationSettings}
        variantsList={variantsList}
        selectedVariantIdx={selectedVariantIdx}
        variantStatusFilter={variantStatusFilter}
        turntableSpin={turntableSpin}
        onChangeAssetType={handleAssetType}
        onChangeSpecies={handleSpecies}
        onChangeBushSpecies={handleBushSpecies}
        onChangeFlowerSpecies={handleFlowerSpecies}
        onChangeGrassSpecies={handleGrassSpecies}
        onChangeRockSpecies={handleRockSpecies}
        onChangeSize={setSize}
        onChangeDensity={setDensity}
        onChangeDetail={setDetail}
        onChangeSeed={setSeed}
        onRandomSeed={handleRandomSeed}
        onSurpriseMe={handleSurpriseMe}
        onChangePalette={handlePalette}
        onChangeSeason={handleSeason}
        onChangeVariantCount={handleChangeVariantCount}
        onChangeForestCount={setForestCount}
        onChangeLocks={setLocks}
        onGenerateSingle={handleGenerateSingle}
        onGenerateVariants={handleGenerateVariants}
        onOpenSelected={handleOpenSelected}
        onRandomizeSelected={handleRandomizeSelected}
        onLodPreview={handleLodPreview}
        onForestTest={handleForestTest}
        onToggleWind={handleToggleWind}
        onResetView={handleResetView}
        onExportGlb={handleExportGlb}
        onExportLodZip={handleExportLodZip}
        onExportPresetJson={handleExportPresetJson}
        onExportSeedsJson={handleExportSeedsJson}
        onSaveLocalPreset={handleSaveLocalPreset}
        onLoadLocalPreset={handleLoadLocalPreset}
        onDeleteLocalPreset={handleDeleteLocalPreset}
        onImportPresetFile={handleImportPresetFile}
        onRunVerification={handleRunVerification}
        onUpdateOakStudio={(next, lightingOnly) => applyOakConfig(next, lightingOnly, true)}
        onToggleOakLock={handleToggleOakLock}
        onResetOakSection={handleResetOakSection}
        onRandomizeOakSection={handleRandomizeOakSection}
        onRandomizeUnlockedOak={handleRandomizeUnlockedOak}
        onResetOakAll={handleResetOakAll}
        onUndoOak={handleUndoOak}
        onRedoOak={handleRedoOak}
        onPinBaseline={handlePinBaseline}
        onToggleCompare={handleToggleCompare}
        onClearBaseline={handleClearBaseline}
        onChangeVariationSettings={setVariationSettings}
        onSelectAndFocusVariant={handleSelectAndFocusVariant}
        onSetVariantStatus={handleSetVariantStatus}
        onFilterVariantStatus={handleFilterVariantStatus}
        onToggleTurntableSpin={handleToggleTurntableSpin}
        onCompareVariantLineup={handleCompareVariantLineup}
        onBackToVariantGrid={handleBackToVariantGrid}
        onSaveVariantToPresets={handleSaveVariantToPresets}
        onSaveApprovedToPresets={handleSaveApprovedToPresets}
        activeTab={activeTab}
        onChangeTab={handleChangeTab}
        islands={islandWorkspace.islands}
        activeIslandId={activeIsland.id}
        activeIslandName={activeIsland.name}
        islandActivePresetId={islandActivePresetId}
        islandConfig={islandConfig}
        islandOptimization={islandOptimization}
        islandPlacements={islandPlacements}
        selectedIslandPlacement={selectedIslandPlacement}
        islandTool={islandTool}
        islandBrushRadius={islandBrushRadius}
        islandBrushDensity={islandBrushDensity}
        islandBrushMixAll={islandBrushMixAll}
        islandScatterDensity={islandScatterDensity}
        islandPlaceScale={islandPlaceScale}
        islandRandomYaw={islandRandomYaw}
        islandRandomScaleJitter={islandRandomScaleJitter}
        canUndoIsland={islandHistory.length > 0}
        onSelectIsland={handleSelectIsland}
        onCreateRandomIsland={handleCreateRandomIsland}
        onDuplicateIsland={handleDuplicateIsland}
        onDeleteIsland={handleDeleteIsland}
        onRenameIsland={handleRenameIsland}
        onSelectIslandPreset={setIslandActivePresetId}
        onSaveCurrentToLibrary={handleSaveCurrentToLibrary}
        onAddStarterAssets={handleAddStarterAssets}
        onChangeIslandTool={handleChangeIslandTool}
        onChangeIslandBrushRadius={setIslandBrushRadius}
        onChangeIslandBrushDensity={setIslandBrushDensity}
        onToggleIslandBrushMixAll={() => setIslandBrushMixAll((v) => !v)}
        onChangeIslandScatterDensity={setIslandScatterDensity}
        onAutoPopulateIsland={handleAutoPopulateIsland}
        onChangeIslandPlaceScale={setIslandPlaceScale}
        onToggleIslandRandomYaw={() => setIslandRandomYaw((v) => !v)}
        onToggleIslandRandomScaleJitter={() => setIslandRandomScaleJitter((v) => !v)}
        onChangeIslandConfig={handleChangeIslandConfig}
        onRandomizeIslandSeed={handleRandomizeIslandSeed}
        onChangeIslandOptimization={handleChangeIslandOptimization}
        onUpdateSelectedIslandPlacement={handleUpdateSelectedIslandPlacement}
        onDuplicateSelectedIslandPlacement={handleDuplicateSelectedIslandPlacement}
        onDeleteSelectedIslandPlacement={handleDeleteSelectedIslandPlacement}
        onUndoIslandPlacement={handleUndoIslandPlacement}
        onClearIsland={handleClearIsland}
        onExportIslandJson={handleExportIslandJson}
        onImportIslandJson={handleImportIslandJson}
        customGlbs={customGlbs}
        activeGlbId={activeGlbId}
        glbScale={glbScale}
        glbClipIndex={glbClipIndex}
        glbAnimPlaying={glbAnimPlaying}
        glbWireframe={glbWireframe}
        glbShowBounds={glbShowBounds}
        glbShowSkeleton={glbShowSkeleton}
        glbPlaybackSpeed={glbPlaybackSpeed}
        glbLoopMode={glbLoopMode}
        glbCrossfadeSec={glbCrossfadeSec}
        getGlbAnimationProgress={() =>
          controllerRef.current?.getGlbAnimationProgress() ?? { time: 0, duration: 0 }
        }
        onImportGlbFiles={handleImportGlbFiles}
        onSelectGlb={handleSelectGlb}
        onDeleteGlb={handleDeleteGlb}
        onRenameGlb={handleRenameGlb}
        onChangeGlbScale={handleChangeGlbScale}
        onChangeGlbClipIndex={handleChangeGlbClipIndex}
        onToggleGlbPlay={handleToggleGlbPlay}
        onToggleGlbWireframe={handleToggleGlbWireframe}
        onToggleGlbBounds={handleToggleGlbBounds}
        onToggleGlbSkeleton={() => {
          const next = !glbShowSkeleton;
          setGlbShowSkeleton(next);
          controllerRef.current?.setGlbSkeletonVisible(next);
        }}
        onChangeGlbSpeed={(speed) => {
          setGlbPlaybackSpeed(speed);
          controllerRef.current?.setGlbPlaybackSpeed(speed);
        }}
        onChangeGlbLoopMode={(mode) => {
          setGlbLoopMode(mode);
          controllerRef.current?.setGlbLoopMode(mode);
        }}
        onChangeGlbCrossfade={(sec) => {
          setGlbCrossfadeSec(sec);
          controllerRef.current?.setGlbCrossfadeSec(sec);
        }}
        onSeekGlbTime={(timeSec) => controllerRef.current?.seekGlbAnimation(timeSec)}
        onPlayGlbExternalClip={(clip) => {
          setGlbAnimPlaying(true);
          controllerRef.current?.playGlbExternalClip(clip, true);
        }}
        onUpdateGlbColliderPreview={(visible, radius, height) =>
          controllerRef.current?.setGlbColliderPreview(visible, radius, height)
        }
        onPlaceCharacterInWorld={(glbId) => {
          setWorldObjectActiveTemplateId(glbId);
          handleSetWorldObjectMode('place');
          setWorldInspectorSection('objects');
          handleChangeTab('world');
          updateEditorLayout({ leftDockOpen: true, leftDockView: 'tools' });
          showToast('Click terrain to place character');
        }}
        onSaveGlbToLibrary={handleSaveGlbToLibrary}
        islandRoads={islandRoads}
        islandBarriers={islandBarriers}
        islandDraftPoints={islandDraftPoints}
        islandRoadStyle={islandRoadStyle}
        islandRoadWidth={islandRoadWidth}
        islandRoadCurbs={islandRoadCurbs}
        islandBarrierStyle={islandBarrierStyle}
        islandBarrierHeight={islandBarrierHeight}
        islandBarrierSpacing={islandBarrierSpacing}
        islandBarrierClosed={islandBarrierClosed}
        onChangeIslandRoadStyle={setIslandRoadStyle}
        onChangeIslandRoadWidth={setIslandRoadWidth}
        onToggleIslandRoadCurbs={() => setIslandRoadCurbs((v) => !v)}
        onChangeIslandBarrierStyle={setIslandBarrierStyle}
        onChangeIslandBarrierHeight={setIslandBarrierHeight}
        onChangeIslandBarrierSpacing={setIslandBarrierSpacing}
        onToggleIslandBarrierClosed={() => setIslandBarrierClosed((v) => !v)}
        onUndoIslandDraftPoint={() => setIslandDraftPoints((prev) => prev.slice(0, -1))}
        onClearIslandDraft={() => setIslandDraftPoints([])}
        onCommitIslandDraft={handleCommitIslandDraft}
        onDeleteIslandRoad={handleDeleteRoad}
        onDeleteIslandBarrier={handleDeleteBarrier}
        worldProject={(void worldVersion, worldStoreRef.current!.getProject())}
        worldSaveStatus={worldStoreRef.current!.getSaveStatus()}
        worldIsDirty={worldStoreRef.current!.isDirty()}
        savedWorldProjects={savedWorldProjects}
        worldInteractionMode={worldInteractionMode}
        worldCameraPreset={worldCameraPreset}
        worldBrush={worldBrush}
        worldProtection={worldProtection}
        worldModifiedDeltaVertices={sculptEngineRef.current!.getNonDestructiveLayer().getModifiedVertexCount()}
        canUndoWorld={worldStoreRef.current!.getHistorySnapshot().canUndo}
        canRedoWorld={worldStoreRef.current!.getHistorySnapshot().canRedo}
        worldWaterDrawMode={worldWaterDrawMode}
        worldWaterDraftPoints={worldWaterDraftPoints}
        onChangeWorldInteractionMode={handleChangeWorldInteractionMode}
        onSelectWorldCameraPreset={handleSelectWorldCameraPreset}
        onChangeWorldBrush={setWorldBrush}
        onChangeWorldProtection={setWorldProtection}
        onUndoWorld={handleUndoWorld}
        onRedoWorld={handleRedoWorld}
        onOpenNewWorldWizard={() => {
          void refreshSavedWorldsList();
          setIsNewWorldWizardOpen(true);
        }}
        onOpenIslandShapeEditor2D={() => setIsShapeEditor2DOpen(true)}
        onOpenWorldExportDialog={() => setIsWorldExportOpen(true)}
        onChangeWorldResolution={handleChangeWorldResolution}
        onChangeWorldGroundSettings={(nextGround) => {
          const store = worldStoreRef.current;
          if (!store) return;
          store.updateGroundSettings(nextGround);
          syncViewportWithWorldStore({ resetCamera: false });
        }}
        onSaveWorldNow={() => {
          void handleSaveWorldNow();
        }}
        onMigrateActiveV7ToWorld={() => {
          void handleMigrateActiveV7ToWorld();
        }}
        onToggleWorldLayerVisible={handleToggleWorldLayerVisible}
        onToggleWorldLayerLocked={handleToggleWorldLayerLocked}
        onSetWorldWaterDrawMode={handleSetWorldWaterDrawMode}
        onUndoWorldWaterDraftPoint={() => setWorldWaterDraftPoints((prev) => prev.slice(0, -1))}
        onClearWorldWaterDraft={() => setWorldWaterDraftPoints([])}
        onCommitWorldWaterDraft={handleCommitWorldWaterDraft}
        onAddQuickSampleRiver={handleAddQuickSampleRiver}
        onAddQuickSampleLake={handleAddQuickSampleLake}
        onUpdateWorldRiver={handleUpdateWorldRiver}
        onDeleteWorldRiver={handleDeleteWorldRiver}
        onUpdateWorldLake={handleUpdateWorldLake}
        onDeleteWorldLake={handleDeleteWorldLake}
        onChangeWorldSeaLevel={handleChangeWorldSeaLevel}
        onUpdatePrimaryWorldIslandCoast={handleUpdatePrimaryWorldIslandCoast}
        worldInfraDrawMode={worldInfraDrawMode}
        worldInfraDraftPoints={worldInfraDraftPoints}
        worldRoadStyle={worldRoadStyle}
        worldRoadWidth={worldRoadWidth}
        worldRoadCurbs={worldRoadCurbs}
        worldBarrierStyle={worldBarrierStyle}
        worldBarrierHeight={worldBarrierHeight}
        worldBarrierSpacing={worldBarrierSpacing}
        worldBarrierClosed={worldBarrierClosed}
        worldBridgeOverWater={worldBridgeOverWater}
        worldInfraReport={worldInfraReport}
        worldInspectorSection={worldInspectorSection}
        onChangeWorldInspectorSection={setWorldInspectorSection}
        onSetWorldInfraDrawMode={handleSetWorldInfraDrawMode}
        onChangeWorldRoadStyle={setWorldRoadStyle}
        onChangeWorldRoadWidth={setWorldRoadWidth}
        onToggleWorldRoadCurbs={() => setWorldRoadCurbs((v) => !v)}
        onChangeWorldBarrierStyle={setWorldBarrierStyle}
        onChangeWorldBarrierHeight={setWorldBarrierHeight}
        onChangeWorldBarrierSpacing={setWorldBarrierSpacing}
        onToggleWorldBarrierClosed={() => setWorldBarrierClosed((v) => !v)}
        onUndoWorldInfraDraftPoint={() => setWorldInfraDraftPoints((prev) => prev.slice(0, -1))}
        onClearWorldInfraDraft={() => setWorldInfraDraftPoints([])}
        onCommitWorldInfraDraft={handleCommitWorldInfraDraft}
        onToggleWorldBridgeOverWater={handleToggleWorldBridgeOverWater}
        onAddQuickSampleWorldRoad={handleAddQuickSampleWorldRoad}
        onAddQuickSampleWorldBarrier={handleAddQuickSampleWorldBarrier}
        onUpdateWorldRoad={handleUpdateWorldRoad}
        onDeleteWorldRoad={handleDeleteWorldRoad}
        onGradeTerrainAlongWorldRoad={handleGradeTerrainAlongWorldRoad}
        onUpdateWorldBarrier={handleUpdateWorldBarrier}
        onDeleteWorldBarrier={handleDeleteWorldBarrier}
        worldBiomeDrawMode={worldBiomeDrawMode}
        worldBiomeDraftPoints={worldBiomeDraftPoints}
        worldBiomeActivePreset={worldBiomeActivePreset}
        worldBiomeBrushRadius={worldBiomeBrushRadius}
        worldSelectedBiomeId={worldSelectedBiomeId}
        worldShowBiomeOutlines={worldShowBiomeOutlines}
        onSelectWorldBiome={setWorldSelectedBiomeId}
        onChangeWorldBiomePreset={setWorldBiomeActivePreset}
        onSetWorldBiomeDrawMode={handleSetWorldBiomeDrawMode}
        onChangeWorldBiomeBrushRadius={setWorldBiomeBrushRadius}
        onUndoWorldBiomeDraftPoint={() => setWorldBiomeDraftPoints((prev) => prev.slice(0, -1))}
        onClearWorldBiomeDraft={() => setWorldBiomeDraftPoints([])}
        onCommitWorldBiomeDraft={handleCommitWorldBiomeDraft}
        onToggleWorldShowBiomeOutlines={setWorldShowBiomeOutlines}
        onAddWorldSampleBiomes={handleAddWorldSampleBiomes}
        onUpdateWorldBiome={handleUpdateWorldBiome}
        onDuplicateWorldBiome={handleDuplicateWorldBiome}
        onSplitWorldBiome={handleSplitWorldBiome}
        onMergeWorldBiomes={handleMergeWorldBiomes}
        onDeleteWorldBiome={handleDeleteWorldBiome}
        worldNatureMode={worldNatureMode}
        worldNatureBrush={worldNatureBrush}
        worldNatureScatterDensity={worldNatureScatterDensity}
        worldNatureLastReport={worldNatureLastReport}
        onSetWorldNatureMode={handleSetWorldNatureMode}
        onChangeWorldNatureBrush={setWorldNatureBrush}
        onChangeWorldNatureScatterDensity={setWorldNatureScatterDensity}
        onScatterWorldNature={handleScatterWorldNature}
        onClearWorldNature={handleClearWorldNature}
        worldObjectMode={worldObjectMode}
        worldObjectActiveTemplateId={worldObjectActiveTemplateId}
        worldObjectKind={worldObjectKind}
        worldObjectTransformSettings={worldObjectTransformSettings}
        worldSelectedPlacementIds={worldSelectedPlacementIds}
        worldOptimization={worldOptimization}
        worldInstancerStats={worldInstancerStats}
        onSetWorldObjectMode={handleSetWorldObjectMode}
        onChangeWorldObjectTemplate={handleChangeWorldObjectTemplate}
        onChangeWorldObjectKind={setWorldObjectKind}
        onChangeWorldObjectTransformSettings={setWorldObjectTransformSettings}
        onChangeWorldOptimization={handleChangeWorldOptimization}
        onSelectWorldPlacementIds={setWorldSelectedPlacementIds}
        onTransformSelectedWorldPlacements={handleTransformSelectedWorldPlacements}
        onAlignSelectedWorldPlacementsToGround={handleAlignSelectedWorldPlacementsToGround}
        onDuplicateSelectedWorldPlacements={handleDuplicateSelectedWorldPlacements}
        onDeleteSelectedWorldPlacements={handleDeleteSelectedWorldPlacements}
        onClearWorldObjects={handleClearWorldObjects}
          />
              )}
            </div>
          </div>
        }
        viewport={
          <>
            <canvas ref={canvasRef} className="absolute inset-0 block h-full w-full touch-none" />
        <WorldToolbar
          visible={activeTab === 'world' || metrics.modeLabel.startsWith('World')}
          interactionMode={worldInteractionMode}
          cameraPreset={worldCameraPreset}
          brush={worldBrush}
          protection={worldProtection}
          activeLockWarning={worldLockWarning}
          onChangeInteractionMode={handleChangeWorldInteractionMode}
          onSelectCameraPreset={handleSelectWorldCameraPreset}
          onZoomIn={() => controllerRef.current?.zoomCamera('in')}
          onZoomOut={() => controllerRef.current?.zoomCamera('out')}
          onChangeBrush={setWorldBrush}
        />
        <ViewportOverlay
          isDraggingGlb={isDraggingGlb}
          toastMessage={toastMessage}
          contextLost={contextLost}
        />
          </>
        }
      />

      <NewWorldWizard
        isOpen={isNewWorldWizardOpen}
        onClose={() => setIsNewWorldWizardOpen(false)}
        v7Islands={islandWorkspace.islands}
        activeV7IslandId={activeIsland.id}
        savedWorldProjects={savedWorldProjects}
        activeWorldProjectId={worldStoreRef.current!.getProject().metadata.id}
        onCreateWorld={(proj, warnings) => {
          void handleCreateWorldFromWizard(proj, warnings);
        }}
        onOpenSavedWorld={(id) => {
          void handleOpenSavedWorld(id);
        }}
        onRestoreRecovery={(id) => {
          void handleRestoreWorldRecovery(id);
        }}
        onDeleteSavedWorld={(id) => {
          void handleDeleteSavedWorld(id);
        }}
        onOpenV7QuickStart={() => {
          setIsNewWorldWizardOpen(false);
          handleChangeTab('island');
        }}
      />

      <IslandShapeEditor2D
        isOpen={isShapeEditor2DOpen}
        onClose={() => setIsShapeEditor2DOpen(false)}
        settings={(void worldVersion, worldStoreRef.current!.getProject().settings)}
        islands={worldStoreRef.current!.getProject().islands}
        canUndo={worldStoreRef.current!.getHistorySnapshot().canUndo}
        canRedo={worldStoreRef.current!.getHistorySnapshot().canRedo}
        onUndo={() => {
          worldStoreRef.current?.undo();
          if (activeTab === 'world' || controllerRef.current?.getCurrentMode() === 'world') {
            syncViewportWithWorldStore({ resetCamera: false, forceRepopulate: true, markDirty: true });
          }
        }}
        onRedo={() => {
          worldStoreRef.current?.redo();
          if (activeTab === 'world' || controllerRef.current?.getCurrentMode() === 'world') {
            syncViewportWithWorldStore({ resetCamera: false, forceRepopulate: true, markDirty: true });
          }
        }}
        onAllocateId={(prefix) => worldStoreRef.current!.allocateStableId(prefix)}
        onAddIsland={(isl) => {
          worldStoreRef.current?.addIsland(isl);
          if (activeTab === 'world' || controllerRef.current?.getCurrentMode() === 'world') {
            syncViewportWithWorldStore({ resetCamera: false, forceRepopulate: true, markDirty: true });
          }
        }}
        onUpdateIsland={(id, next, label) => {
          worldStoreRef.current?.updateIsland(id, () => next, label);
          if (activeTab === 'world' || controllerRef.current?.getCurrentMode() === 'world') {
            syncViewportWithWorldStore({ resetCamera: false, forceRepopulate: true, markDirty: true });
          }
        }}
        onDeleteIsland={(id) => {
          worldStoreRef.current?.deleteIsland(id);
          if (activeTab === 'world' || controllerRef.current?.getCurrentMode() === 'world') {
            syncViewportWithWorldStore({ resetCamera: false, forceRepopulate: true, markDirty: true });
          }
        }}
      />

      <WorldExportDialog
        isOpen={isWorldExportOpen}
        onClose={() => setIsWorldExportOpen(false)}
        project={(void worldVersion, worldStoreRef.current!.getProject())}
        onExportNativeArchive={handleExportNativeArchive}
        onExportNativeJson={handleExportNativeJson}
        onImportNativeFile={handleImportNativeFile}
        onExportRuntimePackage={handleExportRuntimePackage}
        onExportGlbPreview={handleExportWorldGlbPreview}
        onVerifyExports={handleVerifyWorldExports}
        onRunMemoryDiagnostics={handleRunWorldMemoryDiagnostics}
      />

      <CommandPalette
        open={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        commands={[
          {
            id: 'cmd-save-world',
            label: 'Save World',
            category: 'File',
            shortcut: 'Ctrl+S',
            disabled: editorSaveStatus.state === 'saving',
            run: () => {
              void handleSaveWorldNow();
            },
          },
          {
            id: 'cmd-new-open-world',
            label: 'New / Open World…',
            category: 'File',
            run: () => {
              void refreshSavedWorldsList();
              setIsNewWorldWizardOpen(true);
            },
          },
          {
            id: 'cmd-export-import',
            label: 'Export / Import World…',
            category: 'File',
            run: () => setIsWorldExportOpen(true),
          },
          {
            id: 'cmd-2d-islands',
            label: 'Open 2D Island Editor…',
            category: 'World',
            run: () => setIsShapeEditor2DOpen(true),
          },
          {
            id: 'cmd-undo-world',
            label: 'Undo World Edit',
            category: 'Edit',
            shortcut: 'Ctrl+Z',
            disabled: !editorHistory.canUndo,
            run: handleUndoWorld,
          },
          {
            id: 'cmd-redo-world',
            label: 'Redo World Edit',
            category: 'Edit',
            shortcut: 'Ctrl+Shift+Z',
            disabled: !editorHistory.canRedo,
            run: handleRedoWorld,
          },
          {
            id: 'cmd-toggle-ground',
            label: showGround ? 'Hide Water / Ground' : 'Show Water / Ground',
            category: 'View',
            run: handleToggleGround,
          },
          {
            id: 'cmd-toggle-grid',
            label: showGrid ? 'Hide Grid' : 'Show Grid',
            category: 'View',
            run: handleToggleGrid,
          },
          {
            id: 'cmd-tool-hand',
            label: 'World Tool: Hand (Pan)',
            category: 'Camera',
            run: () => {
              if (activeTab !== 'world') handleChangeTab('world');
              handleChangeWorldInteractionMode('pan');
            },
          },
          {
            id: 'cmd-tool-orbit',
            label: 'World Tool: Camera (Orbit)',
            category: 'Camera',
            run: () => {
              if (activeTab !== 'world') handleChangeTab('world');
              handleChangeWorldInteractionMode('camera');
            },
          },
          {
            id: 'cmd-center-camera',
            label: 'Center / Frame Camera',
            category: 'Camera',
            run: handleResetView,
          },
          {
            id: 'cmd-zoom-in',
            label: 'Zoom In',
            category: 'Camera',
            run: () => controllerRef.current?.zoomCamera('in'),
          },
          {
            id: 'cmd-zoom-out',
            label: 'Zoom Out',
            category: 'Camera',
            run: () => controllerRef.current?.zoomCamera('out'),
          },
          {
            id: 'cmd-snapshot-png',
            label: 'Capture Snapshot PNG',
            category: 'View',
            run: () => {
              void handleCaptureScreenshot();
            },
          },
          {
            id: 'cmd-cam-perspective',
            label: 'Camera: 3D Perspective',
            category: 'Camera',
            run: () => handleSelectWorldCameraPreset('perspective'),
          },
          {
            id: 'cmd-cam-top-3d',
            label: 'Camera: Top 3D',
            category: 'Camera',
            run: () => handleSelectWorldCameraPreset('top-3d'),
          },
          {
            id: 'cmd-cam-top-2d',
            label: 'Camera: Top 2D',
            category: 'Camera',
            run: () => handleSelectWorldCameraPreset('top-2d'),
          },
          {
            id: 'cmd-cam-game',
            label: 'Camera: Game Camera',
            category: 'Camera',
            run: () => handleSelectWorldCameraPreset('game'),
          },
          {
            id: 'cmd-ws-world',
            label: 'Workspace: World',
            category: 'Workspace',
            run: () => {
              if (activeTab !== 'world') handleChangeTab('world');
              setWorldInspectorSection('dims');
            },
          },
          {
            id: 'cmd-ws-terrain',
            label: 'Workspace: Terrain (Sculpt)',
            category: 'Workspace',
            run: () => {
              if (activeTab !== 'world') handleChangeTab('world');
              setWorldInspectorSection('sculpt');
              updateEditorLayout({ leftDockOpen: true, leftDockView: 'tools' });
            },
          },
          {
            id: 'cmd-ws-water',
            label: 'Workspace: Water',
            category: 'Workspace',
            run: () => {
              if (activeTab !== 'world') handleChangeTab('world');
              setWorldInspectorSection('water');
              updateEditorLayout({ leftDockOpen: true, leftDockView: 'tools' });
            },
          },
          {
            id: 'cmd-ws-infra',
            label: 'Workspace: Infrastructure',
            category: 'Workspace',
            run: () => {
              if (activeTab !== 'world') handleChangeTab('world');
              setWorldInspectorSection('roads');
              updateEditorLayout({ leftDockOpen: true, leftDockView: 'tools' });
            },
          },
          {
            id: 'cmd-ws-nature',
            label: 'Workspace: Nature',
            category: 'Workspace',
            run: () => {
              if (activeTab !== 'world') handleChangeTab('world');
              setWorldInspectorSection('nature');
              updateEditorLayout({ leftDockOpen: true, leftDockView: 'tools' });
            },
          },
          {
            id: 'cmd-ws-objects',
            label: 'Workspace: Objects',
            category: 'Workspace',
            run: () => {
              if (activeTab !== 'world') handleChangeTab('world');
              setWorldInspectorSection('objects');
              updateEditorLayout({ leftDockOpen: true, leftDockView: 'tools' });
            },
          },
          {
            id: 'cmd-ws-asset-lab',
            label: 'Workspace: Asset Lab',
            category: 'Workspace',
            run: () => {
              handleChangeTab('studio');
              updateEditorLayout({ leftDockOpen: true, leftDockView: 'tools' });
            },
          },
          {
            id: 'cmd-ws-characters',
            label: 'Workspace: Characters Studio',
            category: 'Workspace',
            run: () => {
              handleChangeTab('characters');
              updateEditorLayout({ leftDockOpen: true, leftDockView: 'tools' });
            },
          },
          {
            id: 'cmd-run-foundation-checks',
            label: 'Run Foundation Checks',
            category: 'World',
            disabled: isVerifying,
            run: handleRunVerification,
          },
          {
            id: 'cmd-dock-scene',
            label: 'Left Dock: Scene Hierarchy',
            category: 'Dock',
            run: () => updateEditorLayout({ leftDockOpen: true, leftDockView: 'scene' }),
          },
          {
            id: 'cmd-dock-assets',
            label: 'Left Dock: Asset Browser',
            category: 'Dock',
            run: () => updateEditorLayout({ leftDockOpen: true, leftDockView: 'assets' }),
          },
          {
            id: 'cmd-dock-tools',
            label: 'Left Dock: Tools',
            category: 'Dock',
            run: () => updateEditorLayout({ leftDockOpen: true, leftDockView: 'tools' }),
          },
          {
            id: 'cmd-dock-bottom',
            label: editorLayout.bottomDockOpen ? 'Hide Bottom Dock' : 'Show Bottom Dock',
            category: 'Dock',
            run: () => updateEditorLayout({ bottomDockOpen: !editorLayout.bottomDockOpen }),
          },
          {
            id: 'cmd-layout-reset',
            label: 'Reset Editor Layout',
            category: 'Dock',
            run: () => applyEditorLayoutPreset('default'),
          },
        ] satisfies EditorCommand[]}
      />
    </>
  );
}
