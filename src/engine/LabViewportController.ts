import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { getBiomePresetSpec } from '../biomes/BiomePresets';
import { getCachedCustomGlb } from '../core/CustomGlbStorage';
import { computeBoundsDimensions, computeTriCount, formatCount } from '../core/GeometryUtils';
import { GroundMaterialTextures, resolveGroundSurface } from '../core/GroundTextures';
import { MaterialManager } from '../core/MaterialManager';
import { ResourceManager } from '../core/ResourceManager';
import { createRng } from '../core/SeededRandom';
import { exportGroupToGlbBuffer, saveBlob, zipStore } from '../exporters/exportPipeline';
import { GENERATOR_REGISTRY } from '../studios/plantGenerator';
import {
  DEFAULT_VARIATION_SETTINGS,
  classifyPerformanceTier,
  generateVariantConfig,
} from '../variation/VariationEngine';
import {
  DEFAULT_GROUND_TEXTURE_SETTINGS,
  DEFAULT_ISLAND_CONFIG,
  DEFAULT_ISLAND_OPTIMIZATION,
} from '../core/IslandStorage';
import type {
  AssetType,
  BarrierStyleId,
  BuildMetrics,
  BuildOptions,
  GroundTextureSettings,
  IslandBarrier,
  IslandConfig,
  IslandOptimizationSettings,
  IslandPathPoint,
  IslandPlacement,
  IslandRoad,
  IslandTool,
  RoadStyleId,
  VariantConfig,
  VariantLocks,
  VariantStatus,
  VariationSettings,
  VerificationReport,
  ViewMode,
} from '../types/lab';
import type { LightingPreviewConfig } from '../types/treeStudio';
import type { BiomeDefinition, WorldPlacement, WorldProject } from '../types/world';
import type { HeightField } from '../terrain/HeightField';
import type { NonDestructiveLayer } from '../terrain/NonDestructiveLayer';
import type { ProtectionLockReason } from '../terrain/SculptProtectionGuard';
import type { TerrainRebuildReport } from '../terrain/TerrainChunkManager';
import type { TerrainSampler } from '../terrain/TerrainSampler';
import type { WorldCameraPreset, WorldInteractionMode } from '../components/world/WorldToolbar';
import type { ExclusionMask } from '../world/ExclusionMask';
import { ObjectTransformController } from '../scene/ObjectTransformController';
import { ChunkInstancer } from './ChunkInstancer';
import { IslandBuilder } from './IslandBuilder';
import { IslandEnvironment } from './IslandEnvironment';
import { IslandInfrastructure } from './IslandInfrastructure';
import type { RoadBarrierAdapter, RoadBarrierSyncReport, RoadDraftState } from './RoadBarrierAdapter';
import { SeasonEffects } from './SeasonEffects';
import { runVerificationSuite } from './VerificationSuite';

const VIEW_PRESETS: Record<AssetType, { pos: [number, number, number]; target: [number, number, number] }> = {
  tree: { pos: [10, 7.5, 13], target: [0, 3.2, 0] },
  bush: { pos: [3.6, 2.6, 4.4], target: [0, 0.7, 0] },
  flower: { pos: [2.2, 1.6, 2.8], target: [0, 0.5, 0] },
  grass: { pos: [2, 1.4, 2.6], target: [0, 0.4, 0] },
  rock: { pos: [4.2, 2.8, 4.8], target: [0, 0.85, 0] },
  glb: { pos: [4.5, 2.8, 5.2], target: [0, 1.1, 0] },
};

const VARIANT_GAPS: Record<AssetType, number> = {
  tree: 8,
  bush: 3,
  flower: 2.2,
  grass: 2,
  rock: 3.6,
  glb: 5,
};

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export interface ControllerCallbacks {
  onMetrics: (metrics: BuildMetrics) => void;
  onToast: (message: string) => void;
  onSelectVariant: (index: number, seed: number | null, config: VariantConfig | null) => void;
  onVariantsUpdated?: (configs: VariantConfig[]) => void;
  onContextStateChange: (lost: boolean) => void;
  onIslandTerrainClick?: (hit: { x: number; y: number; z: number; validLand: boolean }) => void;
  onIslandPlacementClick?: (placementId: string | null) => void;
  onIslandInfraErase?: (hit: { roadId?: string; barrierId?: string }) => void;
  onWorldSculptBegin?: (hit: { x: number; y: number; z: number }) => void;
  onWorldSculptDab?: (hit: { x: number; y: number; z: number }) => void;
  onWorldSculptEnd?: () => void;
  onWorldInspectBrush?: (hit: { x: number; y: number; z: number }) => ProtectionLockReason | null;
  onWorldWaterClick?: (hit: { x: number; y: number; z: number }) => void;
  onWorldInfraClick?: (hit: { x: number; y: number; z: number }) => void;
  onWorldBiomeClick?: (hit: { x: number; y: number; z: number }) => void;
  onWorldBiomeBrushStart?: (hit: { x: number; y: number; z: number }) => void;
  onWorldBiomeBrushDab?: (hit: { x: number; y: number; z: number }) => void;
  onWorldBiomeBrushEnd?: () => void;
  onWorldNatureStrokeStart?: (hit: { x: number; y: number; z: number }) => void;
  onWorldNatureStrokeDab?: (hit: { x: number; y: number; z: number }) => void;
  onWorldNatureStrokeEnd?: () => void;
  onWorldNatureClick?: (hit: { x: number; y: number; z: number }) => void;
  onWorldObjectPlaceClick?: (hit: { x: number; y: number; z: number }) => void;
  onWorldPlacementSelect?: (hit: { placementId: string | null; additive: boolean }) => void;
  onWorldPlacementDragEnd?: (hit: { placementId: string; x: number; y: number; z: number }) => void;
}

export class LabViewportController {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private hemiLight: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  private ground: THREE.Mesh;
  private grid: THREE.GridHelper;
  private root: THREE.Group;
  private selRing: THREE.Mesh;
  private islandRoot: THREE.Group;
  private islandEnv: IslandEnvironment;
  private islandBuilder: IslandBuilder;
  private islandInfra: IslandInfrastructure;
  private lastIslandRoads: IslandRoad[] = [];
  private lastIslandBarriers: IslandBarrier[] = [];
  private islandCursorRing: THREE.Mesh;
  private islandSelectedRing: THREE.Mesh;
  private islandTool: IslandTool = 'place';
  private islandBrushRadius = 5;
  private islandShowGrid = true;
  private islandShowGround = true;
  private resources = new ResourceManager();
  private materials: MaterialManager;
  private studioGroundTextures: GroundMaterialTextures;
  private studioGroundSettings: GroundTextureSettings = { ...DEFAULT_GROUND_TEXTURE_SETTINGS };
  private currentGroundScale = 1;
  private seasonFX: SeasonEffects;
  private callbacks: ControllerCallbacks;
  private envMap: THREE.Texture | null = null;
  private isSoftwareGl: boolean;

  private clock = new THREE.Clock();
  private lastClockElapsed = 0;
  private rafId = 0;
  private resizeObserver: ResizeObserver;
  private raycaster = new THREE.Raycaster();
  private pointerVec2 = new THREE.Vector2();
  private lastHoverRaycastMs = 0;
  private pointerDownPos: [number, number] | null = null;

  private glbRoot: THREE.Group;
  private glbPreviewModel: THREE.Object3D | null = null;
  private glbBoxHelper: THREE.BoxHelper | null = null;
  private glbSkeletonHelper: THREE.SkeletonHelper | null = null;
  private glbColliderHelper: THREE.Mesh | null = null;
  private glbMixer: THREE.AnimationMixer | null = null;
  private glbActiveAction: THREE.AnimationAction | null = null;
  private glbPreviewClonedMats: THREE.Material[] = [];
  private glbAnimPlaying = true;
  private glbPlaybackSpeed = 1.0;
  private glbLoopMode: 'repeat' | 'once' = 'repeat';
  private glbCrossfadeSec = 0.2;
  private glbActiveName = 'custom-glb';
  private glbActiveId: string | null = null;

  private currentMode: ViewMode = 'single';
  private variantSeeds: number[] = [2407];
  private variantConfigs: VariantConfig[] = [];
  private variantCenters: Array<{ x: number; z: number }> = [];
  private selectedVariant = -1;
  private variationSettings: VariationSettings = DEFAULT_VARIATION_SETTINGS;
  private statusFilter: VariantStatus | 'all' = 'all';
  private viewExtent = 0;
  private windEnabled = true;

  private activeOptions: BuildOptions = {
    type: 'tree',
    species: 'oak',
    size: 1,
    density: 55,
    detail: 2,
    palette: 'forest',
    season: 'summer',
    hueJitter: 0,
  };
  private activeSeed = 2407;
  private visibleInstances = 0;
  private geometryObjects = 0;
  private modeLabel = 'Single asset';
  private statusLabel = 'Tree · seed 2407';

  private fpsFrames = 0;
  private fpsElapsed = 0;
  private currentFps = 60;
  private worldSpanX = 256;
  private worldSpanZ = 256;
  private worldProjectName = 'World';
  private lastWorldLodMs = 0;
  private worldInteractionMode: WorldInteractionMode = 'camera';
  private worldBrushRadius = 8;
  private isWorldSculptDragging = false;
  private lastWorldDabPoint: { x: number; z: number } | null = null;
  private worldCameraPreset: WorldCameraPreset = 'perspective';
  private worldWaterDrawMode: 'river' | 'lake' | null = null;
  private worldInfraDrawMode: 'road' | 'barrier' | null = null;
  private worldBiomeDrawMode: 'polygon' | 'brush' | null = null;
  private worldBiomeBrushRadius = 14;
  private isWorldBiomeDragging = false;
  private lastWorldBiomeDabPoint: { x: number; z: number } | null = null;
  private worldWaterDraftLine: THREE.Line;
  private worldWaterDraftLineMat: THREE.LineBasicMaterial;
  private worldBiomeDraftLine: THREE.Line;
  private worldBiomeDraftLineMat: THREE.LineBasicMaterial;
  private worldBiomeOutlinesGroup: THREE.Group;
  private worldChunkInstancer: ChunkInstancer;
  private worldTransformCtrl: ObjectTransformController;
  private worldNatureMode: 'paint' | 'erase' | 'replace' | null = null;
  private worldNatureBrushRadius = 10;
  private isWorldNatureDragging = false;
  private lastWorldNatureDabPoint: { x: number; z: number } | null = null;
  private worldObjectMode: 'place' | 'select' | 'move' | null = null;
  private draggingWorldPlacementId: string | null = null;
  private worldOptimization: IslandOptimizationSettings = { ...DEFAULT_ISLAND_OPTIMIZATION };

  constructor(canvas: HTMLCanvasElement, callbacks: ControllerCallbacks) {
    this.canvas = canvas;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !this.isSoftwareGl,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.6));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.materials = new MaterialManager(this.resources, this.renderer.capabilities.getMaxAnisotropy());

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#b8d4c0');
    this.scene.fog = new THREE.Fog('#b8d4c0', 18, 42);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envMap;
    this.scene.environmentIntensity = 0.25;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 120);
    this.camera.position.set(10, 7.5, 13);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, 3.2, 0);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.zoomToCursor = true;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.minDistance = 0.6;
    this.controls.maxDistance = 25;

    this.hemiLight = new THREE.HemisphereLight(0xe4f3ff, 0x5c6048, 1.3);
    this.scene.add(this.hemiLight);
    this.sun = new THREE.DirectionalLight(0xffedcf, 2.8);
    this.sun.position.set(6, 10, 5);
    this.sun.castShadow = !this.isSoftwareGl;
    this.sun.shadow.mapSize.setScalar(window.matchMedia('(pointer:coarse)').matches ? 1024 : 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    Object.assign(this.sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10 });
    this.scene.add(this.sun);

    this.studioGroundTextures = new GroundMaterialTextures(
      this.renderer.capabilities.getMaxAnisotropy(),
    );

    this.ground = new THREE.Mesh(
      new THREE.CircleGeometry(30, 64).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9 }),
    );
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);
    this.applyStudioGroundTexture('summer');

    this.grid = new THREE.GridHelper(30, 30, '#8ba18a', '#8ba18a');
    this.grid.position.y = 0.012;
    this.scene.add(this.grid);

    this.root = new THREE.Group();
    this.scene.add(this.root);

    this.selRing = new THREE.Mesh(
      new THREE.RingGeometry(1, 1.1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#a8d47b', side: THREE.DoubleSide }),
    );
    this.selRing.visible = false;
    this.selRing.position.y = 0.04;
    this.scene.add(this.selRing);

    this.islandRoot = new THREE.Group();
    this.islandRoot.visible = false;
    this.islandEnv = new IslandEnvironment(
      DEFAULT_ISLAND_CONFIG,
      this.materials.windUniforms,
      this.renderer.capabilities.getMaxAnisotropy(),
    );
    this.islandEnv.waterGridHelper.userData.excludeFromExport = true;
    this.islandBuilder = new IslandBuilder(this.materials, this.resources, DEFAULT_ISLAND_OPTIMIZATION);
    this.islandInfra = new IslandInfrastructure();
    this.islandRoot.add(this.islandEnv.group);
    this.islandRoot.add(this.islandBuilder.group);
    this.islandRoot.add(this.islandInfra.group);

    this.islandCursorRing = new THREE.Mesh(
      new THREE.RingGeometry(0.86, 1.0, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#a8d47b', side: THREE.DoubleSide, transparent: true, opacity: 0.9 }),
    );
    this.islandCursorRing.visible = false;
    this.islandCursorRing.userData.excludeFromExport = true;
    this.islandRoot.add(this.islandCursorRing);

    this.islandSelectedRing = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.15, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#f4d35e', side: THREE.DoubleSide, transparent: true, opacity: 0.92 }),
    );
    this.islandSelectedRing.visible = false;
    this.islandSelectedRing.userData.excludeFromExport = true;
    this.islandRoot.add(this.islandSelectedRing);

    this.worldWaterDraftLineMat = new THREE.LineBasicMaterial({ color: '#45d1e6' });
    this.worldWaterDraftLine = new THREE.Line(new THREE.BufferGeometry(), this.worldWaterDraftLineMat);
    this.worldWaterDraftLine.visible = false;
    this.worldWaterDraftLine.userData.excludeFromExport = true;
    this.islandRoot.add(this.worldWaterDraftLine);

    this.worldBiomeDraftLineMat = new THREE.LineBasicMaterial({ color: '#8ee67e' });
    this.worldBiomeDraftLine = new THREE.Line(new THREE.BufferGeometry(), this.worldBiomeDraftLineMat);
    this.worldBiomeDraftLine.visible = false;
    this.worldBiomeDraftLine.userData.excludeFromExport = true;
    this.islandRoot.add(this.worldBiomeDraftLine);

    this.worldBiomeOutlinesGroup = new THREE.Group();
    this.worldBiomeOutlinesGroup.name = 'WorldBiomeOutlines';
    this.worldBiomeOutlinesGroup.visible = false;
    this.worldBiomeOutlinesGroup.userData.excludeFromExport = true;
    this.islandRoot.add(this.worldBiomeOutlinesGroup);

    this.worldChunkInstancer = new ChunkInstancer({
      materials: this.materials,
      resources: this.resources,
      optimization: DEFAULT_ISLAND_OPTIMIZATION,
      chunkSize: 64,
    });
    this.worldChunkInstancer.group.visible = false;
    this.islandRoot.add(this.worldChunkInstancer.group);

    this.worldTransformCtrl = new ObjectTransformController();
    this.islandRoot.add(this.worldTransformCtrl.gizmoGroup);

    this.scene.add(this.islandRoot);

    this.glbRoot = new THREE.Group();
    this.glbRoot.visible = false;
    this.scene.add(this.glbRoot);

    this.seasonFX = new SeasonEffects(this.scene, this.materials);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(canvas);
    this.handleResize();

    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerCancel);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored);

    this.startLoop();
  }

  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.callbacks.onContextStateChange(true);
  };

  private onContextRestored = () => {
    this.callbacks.onContextStateChange(false);
    if (this.currentMode !== 'island' && this.currentMode !== 'world') {
      this.regenerateCurrent();
    }
  };

  private onPointerDown = (e: PointerEvent) => {
    this.pointerDownPos = [e.clientX, e.clientY];
    if (
      this.currentMode === 'world' &&
      this.worldInteractionMode === 'sculpt' &&
      e.isPrimary &&
      (e.button === 0 || e.pointerType === 'touch')
    ) {
      this.updatePointerNdc(e);
      this.raycaster.setFromCamera(this.pointerVec2, this.camera);
      const hits = this.raycaster.intersectObjects(this.islandEnv.getRaycastTargets(), false);
      if (hits.length) {
        const pt = hits[0].point;
        this.isWorldSculptDragging = true;
        this.controls.enabled = false;
        this.lastWorldDabPoint = { x: pt.x, z: pt.z };
        try {
          this.canvas.setPointerCapture(e.pointerId);
        } catch {
          // Pointer capture unsupported in synthetic events
        }
        this.callbacks.onWorldSculptBegin?.({ x: pt.x, y: pt.y, z: pt.z });
        this.islandEnv.rebuildDirtyWorldTerrain();
        this.updateWorldCursorRing(pt);
      }
      return;
    }

    if (
      this.currentMode === 'world' &&
      this.worldInteractionMode === 'camera' &&
      this.worldBiomeDrawMode === 'brush' &&
      e.isPrimary &&
      (e.button === 0 || e.pointerType === 'touch')
    ) {
      this.updatePointerNdc(e);
      this.raycaster.setFromCamera(this.pointerVec2, this.camera);
      const hits = this.raycaster.intersectObjects(this.islandEnv.getRaycastTargets(), false);
      if (hits.length) {
        const pt = hits[0].point;
        this.isWorldBiomeDragging = true;
        this.controls.enabled = false;
        this.lastWorldBiomeDabPoint = { x: pt.x, z: pt.z };
        try {
          this.canvas.setPointerCapture(e.pointerId);
        } catch {
          // Pointer capture unsupported in synthetic events
        }
        this.callbacks.onWorldBiomeBrushStart?.({ x: pt.x, y: pt.y, z: pt.z });
      }
      return;
    }

    if (
      this.currentMode === 'world' &&
      this.worldInteractionMode === 'camera' &&
      !this.worldWaterDrawMode &&
      !this.worldInfraDrawMode &&
      !this.worldBiomeDrawMode &&
      e.isPrimary &&
      (e.button === 0 || e.pointerType === 'touch')
    ) {
      if (this.worldObjectMode === 'move') {
        this.updatePointerNdc(e);
        this.raycaster.setFromCamera(this.pointerVec2, this.camera);
        const hits = this.raycaster.intersectObjects(this.worldChunkInstancer.getRaycastTargets(), true);
        for (const h of hits) {
          const pid = this.worldChunkInstancer.resolvePlacementFromIntersection(h);
          if (pid) {
            this.worldChunkInstancer.detachPlacement(pid);
            this.draggingWorldPlacementId = pid;
            this.controls.enabled = false;
            this.callbacks.onWorldPlacementSelect?.({ placementId: pid, additive: false });
            try {
              this.canvas.setPointerCapture(e.pointerId);
            } catch {
              // Ignore
            }
            return;
          }
        }
      }

      if (this.worldNatureMode === 'paint' || this.worldNatureMode === 'erase') {
        this.updatePointerNdc(e);
        this.raycaster.setFromCamera(this.pointerVec2, this.camera);
        const hits = this.raycaster.intersectObjects(this.islandEnv.getRaycastTargets(), false);
        if (hits.length) {
          const pt = hits[0].point;
          this.isWorldNatureDragging = true;
          this.controls.enabled = false;
          this.lastWorldNatureDabPoint = { x: pt.x, z: pt.z };
          try {
            this.canvas.setPointerCapture(e.pointerId);
          } catch {
            // Ignore
          }
          this.callbacks.onWorldNatureStrokeStart?.({ x: pt.x, y: pt.y, z: pt.z });
        }
      }
    }
  };

  private onPointerLeave = () => {
    this.islandCursorRing.visible = false;
  };

  private onPointerCancel = (e?: PointerEvent) => {
    this.pointerDownPos = null;
    this.islandCursorRing.visible = false;
    if (this.isWorldSculptDragging) {
      this.isWorldSculptDragging = false;
      this.lastWorldDabPoint = null;
      this.controls.enabled = true;
      if (e) {
        try {
          this.canvas.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      }
      this.callbacks.onWorldSculptEnd?.();
    }
    if (this.isWorldBiomeDragging) {
      this.isWorldBiomeDragging = false;
      this.lastWorldBiomeDabPoint = null;
      this.controls.enabled = true;
      if (e) {
        try {
          this.canvas.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      }
      this.callbacks.onWorldBiomeBrushEnd?.();
    }
    if (this.isWorldNatureDragging) {
      this.isWorldNatureDragging = false;
      this.lastWorldNatureDabPoint = null;
      this.controls.enabled = true;
      if (e) {
        try {
          this.canvas.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      }
      this.callbacks.onWorldNatureStrokeEnd?.();
    }
    if (this.draggingWorldPlacementId) {
      const pid = this.draggingWorldPlacementId;
      this.draggingWorldPlacementId = null;
      this.controls.enabled = true;
      if (e) {
        try {
          this.canvas.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      }
      this.worldChunkInstancer.reattachPlacement(pid);
    }
  };

  private updatePointerNdc(e: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerVec2.set(
      ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
    );
  }

  private updateWorldCursorRing(pt: THREE.Vector3): void {
    const lockReason = this.callbacks.onWorldInspectBrush?.({ x: pt.x, y: pt.y, z: pt.z }) ?? null;
    const seaLevel = this.islandEnv.getSampler().seaLevel;
    this.islandCursorRing.position.set(pt.x, Math.max(seaLevel + 0.08, pt.y + 0.11), pt.z);
    this.islandCursorRing.scale.setScalar(this.worldBrushRadius);
    const mat = this.islandCursorRing.material as THREE.MeshBasicMaterial;
    if (lockReason === 'infrastructure' || lockReason === 'asset' || lockReason === 'water-corridor') {
      mat.color.set('#f4d35e');
    } else if (lockReason === 'sea-floor' || lockReason === 'locked-layer') {
      mat.color.set('#f28fad');
    } else {
      mat.color.set('#a8d47b');
    }
    this.islandCursorRing.visible = this.worldInteractionMode === 'sculpt';
  }

  private onPointerMove = (e: PointerEvent) => {
    if (this.currentMode === 'world') {
      if (this.draggingWorldPlacementId) {
        this.updatePointerNdc(e);
        this.raycaster.setFromCamera(this.pointerVec2, this.camera);
        const hits = this.raycaster.intersectObjects(this.islandEnv.getRaycastTargets(), false);
        if (hits.length) {
          const pt = hits[0].point;
          const snapped = this.worldTransformCtrl.snapXZ(pt.x, pt.z);
          const sampler = this.islandEnv.getSampler();
          const ny = this.worldTransformCtrl.getSettings().alignToGround
            ? sampler.getHeightAt(snapped.x, snapped.z)
            : pt.y;
          this.worldChunkInstancer.updateDetachedPreviewTransform(this.draggingWorldPlacementId, {
            position: { x: snapped.x, y: ny, z: snapped.z },
          });
          this.islandCursorRing.position.set(snapped.x, ny + 0.14, snapped.z);
          this.islandCursorRing.scale.setScalar(1.3);
          (this.islandCursorRing.material as THREE.MeshBasicMaterial).color.set('#6fd0c8');
          this.islandCursorRing.visible = true;
        }
        return;
      }

      const canShowWaterCursor = this.worldInteractionMode === 'camera' && this.worldWaterDrawMode !== null;
      const canShowInfraCursor = this.worldInteractionMode === 'camera' && this.worldInfraDrawMode !== null;
      const canShowBiomeCursor = this.worldInteractionMode === 'camera' && this.worldBiomeDrawMode !== null;
      const canShowNatureCursor =
        this.worldInteractionMode === 'camera' &&
        !canShowWaterCursor &&
        !canShowInfraCursor &&
        !canShowBiomeCursor &&
        this.worldNatureMode !== null;
      const canShowObjectCursor =
        this.worldInteractionMode === 'camera' &&
        !canShowWaterCursor &&
        !canShowInfraCursor &&
        !canShowBiomeCursor &&
        !canShowNatureCursor &&
        this.worldObjectMode !== null;

      if (
        this.worldInteractionMode !== 'sculpt' &&
        !canShowWaterCursor &&
        !canShowInfraCursor &&
        !canShowBiomeCursor &&
        !canShowNatureCursor &&
        !canShowObjectCursor
      ) {
        this.islandCursorRing.visible = false;
        return;
      }
      const now = performance.now();
      if (
        !this.isWorldSculptDragging &&
        !this.isWorldBiomeDragging &&
        !this.isWorldNatureDragging &&
        now - this.lastHoverRaycastMs < 32
      ) {
        return;
      }
      this.lastHoverRaycastMs = now;

      this.updatePointerNdc(e);
      this.raycaster.setFromCamera(this.pointerVec2, this.camera);
      const hits = this.raycaster.intersectObjects(this.islandEnv.getRaycastTargets(), false);
      if (!hits.length) {
        this.islandCursorRing.visible = false;
        return;
      }
      const pt = hits[0].point;
      if (canShowBiomeCursor) {
        const seaLevel = this.islandEnv.getSampler().seaLevel;
        this.islandCursorRing.position.set(pt.x, Math.max(seaLevel + 0.08, pt.y + 0.14), pt.z);
        this.islandCursorRing.scale.setScalar(
          this.worldBiomeDrawMode === 'brush' ? this.worldBiomeBrushRadius : 1.25,
        );
        (this.islandCursorRing.material as THREE.MeshBasicMaterial).color.set('#8ee67e');
        this.islandCursorRing.visible = true;
        if (this.isWorldBiomeDragging && this.worldBiomeDrawMode === 'brush') {
          const minSpacing = Math.max(1.2, this.worldBiomeBrushRadius * 0.28);
          const last = this.lastWorldBiomeDabPoint;
          if (!last || Math.hypot(pt.x - last.x, pt.z - last.z) >= minSpacing) {
            this.lastWorldBiomeDabPoint = { x: pt.x, z: pt.z };
            this.callbacks.onWorldBiomeBrushDab?.({ x: pt.x, y: pt.y, z: pt.z });
          }
        }
        return;
      }
      if (canShowNatureCursor) {
        const seaLevel = this.islandEnv.getSampler().seaLevel;
        this.islandCursorRing.position.set(pt.x, Math.max(seaLevel + 0.08, pt.y + 0.14), pt.z);
        this.islandCursorRing.scale.setScalar(this.worldNatureBrushRadius);
        const col =
          this.worldNatureMode === 'erase'
            ? '#f28fad'
            : this.worldNatureMode === 'replace'
              ? '#f4d35e'
              : '#7be39b';
        (this.islandCursorRing.material as THREE.MeshBasicMaterial).color.set(col);
        this.islandCursorRing.visible = true;
        if (this.isWorldNatureDragging) {
          const minSpacing = Math.max(1.1, this.worldNatureBrushRadius * 0.35);
          const last = this.lastWorldNatureDabPoint;
          if (!last || Math.hypot(pt.x - last.x, pt.z - last.z) >= minSpacing) {
            this.lastWorldNatureDabPoint = { x: pt.x, z: pt.z };
            this.callbacks.onWorldNatureStrokeDab?.({ x: pt.x, y: pt.y, z: pt.z });
          }
        }
        return;
      }
      if (canShowObjectCursor) {
        const seaLevel = this.islandEnv.getSampler().seaLevel;
        this.islandCursorRing.position.set(pt.x, Math.max(seaLevel + 0.08, pt.y + 0.14), pt.z);
        this.islandCursorRing.scale.setScalar(this.worldObjectMode === 'place' ? 1.8 : 1.0);
        (this.islandCursorRing.material as THREE.MeshBasicMaterial).color.set(
          this.worldObjectMode === 'select' ? '#f4d35e' : '#6fd0c8',
        );
        this.islandCursorRing.visible = true;
        return;
      }
      if (canShowWaterCursor) {
        const seaLevel = this.islandEnv.getSampler().seaLevel;
        this.islandCursorRing.position.set(pt.x, Math.max(seaLevel + 0.08, pt.y + 0.14), pt.z);
        this.islandCursorRing.scale.setScalar(1.5);
        (this.islandCursorRing.material as THREE.MeshBasicMaterial).color.set('#45d1e6');
        this.islandCursorRing.visible = true;
        return;
      }
      if (canShowInfraCursor) {
        const seaLevel = this.islandEnv.getSampler().seaLevel;
        this.islandCursorRing.position.set(pt.x, Math.max(seaLevel + 0.08, pt.y + 0.14), pt.z);
        this.islandCursorRing.scale.setScalar(1.1);
        (this.islandCursorRing.material as THREE.MeshBasicMaterial).color.set(
          this.worldInfraDrawMode === 'road' ? '#f4d35e' : '#6fd0c8',
        );
        this.islandCursorRing.visible = true;
        return;
      }
      if (this.isWorldSculptDragging) {
        const minSpacing = Math.max(0.45, this.worldBrushRadius * 0.22);
        const last = this.lastWorldDabPoint;
        if (!last || Math.hypot(pt.x - last.x, pt.z - last.z) >= minSpacing) {
          this.lastWorldDabPoint = { x: pt.x, z: pt.z };
          this.callbacks.onWorldSculptDab?.({ x: pt.x, y: pt.y, z: pt.z });
          this.islandEnv.rebuildDirtyWorldTerrain();
        }
      }
      this.updateWorldCursorRing(pt);
      return;
    }

    if (this.currentMode !== 'island') return;
    const now = performance.now();
    if (now - this.lastHoverRaycastMs < 32) return;
    this.lastHoverRaycastMs = now;

    this.updatePointerNdc(e);
    this.raycaster.setFromCamera(this.pointerVec2, this.camera);
    const hits = this.raycaster.intersectObjects(this.islandEnv.getRaycastTargets(), false);
    if (!hits.length) {
      this.islandCursorRing.visible = false;
      return;
    }

    const pt = hits[0].point;
    const valid = pt.y >= 0.08;
    const radius =
      this.islandTool === 'brush' || this.islandTool === 'erase'
        ? this.islandBrushRadius
        : this.islandTool === 'road' || this.islandTool === 'barrier'
          ? 0.85
          : 1.15;
    this.islandCursorRing.position.set(pt.x, Math.max(0.08, pt.y + 0.09), pt.z);
    this.islandCursorRing.scale.setScalar(radius);
    const mat = this.islandCursorRing.material as THREE.MeshBasicMaterial;
    if (this.islandTool === 'erase') {
      mat.color.set('#f28fad');
    } else if (this.islandTool === 'select') {
      mat.color.set('#f4d35e');
    } else if (this.islandTool === 'move') {
      mat.color.set(valid ? '#6fd0c8' : '#f28fad');
    } else if (this.islandTool === 'barrier') {
      mat.color.set(valid ? '#6fd0c8' : '#f28fad');
    } else if (this.islandTool === 'road') {
      mat.color.set(valid ? '#f4d35e' : '#a8d47b');
    } else {
      mat.color.set(valid ? '#a8d47b' : '#f28fad');
    }
    this.islandCursorRing.visible = true;
  };

  private extractPlacementId(obj: THREE.Object3D | null): string | null {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (typeof cur.userData.placementId === 'string') {
        return cur.userData.placementId;
      }
      cur = cur.parent;
    }
    return null;
  }

  private onPointerUp = (e: PointerEvent) => {
    if (this.isWorldSculptDragging) {
      this.isWorldSculptDragging = false;
      this.lastWorldDabPoint = null;
      this.pointerDownPos = null;
      this.controls.enabled = true;
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      this.callbacks.onWorldSculptEnd?.();
      this.emitMetrics();
      return;
    }

    if (this.isWorldBiomeDragging) {
      this.isWorldBiomeDragging = false;
      this.lastWorldBiomeDabPoint = null;
      this.pointerDownPos = null;
      this.controls.enabled = true;
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      this.callbacks.onWorldBiomeBrushEnd?.();
      this.emitMetrics();
      return;
    }

    if (this.draggingWorldPlacementId) {
      const pid = this.draggingWorldPlacementId;
      this.draggingWorldPlacementId = null;
      this.pointerDownPos = null;
      this.controls.enabled = true;
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      this.updatePointerNdc(e);
      this.raycaster.setFromCamera(this.pointerVec2, this.camera);
      const terrainHits = this.raycaster.intersectObjects(this.islandEnv.getRaycastTargets(), false);
      if (terrainHits.length) {
        const pt = terrainHits[0].point;
        const snapped = this.worldTransformCtrl.snapXZ(pt.x, pt.z);
        const sampler = this.islandEnv.getSampler();
        const ny = this.worldTransformCtrl.getSettings().alignToGround
          ? sampler.getHeightAt(snapped.x, snapped.z)
          : pt.y;
        this.worldChunkInstancer.reattachPlacement(pid);
        this.callbacks.onWorldPlacementDragEnd?.({ placementId: pid, x: snapped.x, y: ny, z: snapped.z });
      } else {
        this.worldChunkInstancer.reattachPlacement(pid);
      }
      this.emitMetrics();
      return;
    }

    if (this.isWorldNatureDragging) {
      this.isWorldNatureDragging = false;
      this.lastWorldNatureDabPoint = null;
      this.pointerDownPos = null;
      this.controls.enabled = true;
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      this.callbacks.onWorldNatureStrokeEnd?.();
      this.emitMetrics();
      return;
    }

    const start = this.pointerDownPos;
    this.pointerDownPos = null;
    if (!start) return;
    if (Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 5) return;

    if (this.currentMode === 'island' || this.currentMode === 'world') {
      if (e.button !== 0) return;
      this.updatePointerNdc(e);
      this.raycaster.setFromCamera(this.pointerVec2, this.camera);

      if (this.currentMode === 'island') {
        if (this.islandTool === 'select' || this.islandTool === 'erase') {
          const assetHits = this.raycaster.intersectObjects(this.islandBuilder.group.children, true);
          for (const hit of assetHits) {
            const pid = this.extractPlacementId(hit.object);
            if (pid) {
              this.callbacks.onIslandPlacementClick?.(pid);
              return;
            }
          }
          if (this.islandTool === 'erase') {
            const infraHits = this.raycaster.intersectObjects(
              [...this.islandInfra.roadsGroup.children, ...this.islandInfra.barriersGroup.children],
              true,
            );
            for (const hit of infraHits) {
              const roadId = hit.object.userData.roadId as string | undefined;
              const barrierId = hit.object.userData.barrierId as string | undefined;
              if (roadId || barrierId) {
                this.callbacks.onIslandInfraErase?.({ roadId, barrierId });
                return;
              }
            }
          }
          if (this.islandTool === 'select') {
            this.callbacks.onIslandPlacementClick?.(null);
            return;
          }
        }

        if (this.islandTool === 'move') {
          const assetHits = this.raycaster.intersectObjects(this.islandBuilder.group.children, true);
          for (const hit of assetHits) {
            const pid = this.extractPlacementId(hit.object);
            if (pid) {
              this.callbacks.onIslandPlacementClick?.(pid);
              return;
            }
          }
        }
      }

      if (
        this.currentMode === 'world' &&
        this.worldInteractionMode === 'camera' &&
        !this.worldWaterDrawMode &&
        !this.worldInfraDrawMode &&
        !this.worldBiomeDrawMode &&
        (this.worldObjectMode === 'select' || this.worldObjectMode === 'move')
      ) {
        const assetHits = this.raycaster.intersectObjects(this.worldChunkInstancer.getRaycastTargets(), true);
        for (const hit of assetHits) {
          const pid = this.worldChunkInstancer.resolvePlacementFromIntersection(hit);
          if (pid) {
            this.callbacks.onWorldPlacementSelect?.({ placementId: pid, additive: e.shiftKey });
            return;
          }
        }
        this.callbacks.onWorldPlacementSelect?.({ placementId: null, additive: e.shiftKey });
        return;
      }

      const terrainHits = this.raycaster.intersectObjects(this.islandEnv.getRaycastTargets(), false);
      if (terrainHits.length) {
        const pt = terrainHits[0].point;
        if (this.currentMode === 'world') {
          if (this.worldInteractionMode !== 'sculpt') {
            if (this.worldBiomeDrawMode === 'polygon') {
              this.callbacks.onWorldBiomeClick?.({ x: pt.x, y: pt.y, z: pt.z });
            } else if (this.worldInfraDrawMode !== null) {
              this.callbacks.onWorldInfraClick?.({ x: pt.x, y: pt.y, z: pt.z });
            } else if (this.worldWaterDrawMode !== null) {
              this.callbacks.onWorldWaterClick?.({ x: pt.x, y: pt.y, z: pt.z });
            } else if (this.worldNatureMode === 'replace') {
              this.callbacks.onWorldNatureClick?.({ x: pt.x, y: pt.y, z: pt.z });
            } else if (this.worldObjectMode === 'place') {
              this.callbacks.onWorldObjectPlaceClick?.({ x: pt.x, y: pt.y, z: pt.z });
            }
          }
          return;
        }
        const seaLevel = this.islandEnv.getSampler().seaLevel;
        this.callbacks.onIslandTerrainClick?.({
          x: pt.x,
          y: pt.y,
          z: pt.z,
          validLand: pt.y >= seaLevel + 0.08,
        });
      }
      return;
    }

    if (this.currentMode !== 'variants' || this.variantSeeds.length < 2) return;

    this.updatePointerNdc(e);
    this.raycaster.setFromCamera(this.pointerVec2, this.camera);

    const hits = this.raycaster.intersectObjects(this.root.children, false);
    for (const hit of hits) {
      if (typeof hit.object.userData.v === 'number') {
        this.selectVariant(hit.object.userData.v);
        return;
      }
    }

    const gap = VARIANT_GAPS[this.activeOptions.type];
    const approxH =
      ({ tree: 7, bush: 1.5, flower: 1.1, grass: 0.9, rock: 1.8, glb: 2.8 }[this.activeOptions.type] || 2) *
      this.activeOptions.size;
    const rad = Math.min(gap * 0.48, Math.max(0.6, approxH * 0.45));
    const sphere = new THREE.Sphere();
    const hitPt = new THREE.Vector3();
    let best = -1;
    let bestDist = Infinity;

    this.variantCenters.forEach((c, idx) => {
      sphere.set(new THREE.Vector3(c.x, approxH * 0.5, c.z), rad);
      const p = this.raycaster.ray.intersectSphere(sphere, hitPt);
      if (p) {
        const d = p.distanceTo(this.camera.position);
        if (d < bestDist) {
          bestDist = d;
          best = idx;
        }
      }
    });
    this.selectVariant(best);
  };

  private handleResize(): void {
    const w = Math.max(1, this.canvas.clientWidth);
    const h = Math.max(1, this.canvas.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private applyBounds(extent: number): void {
    this.viewExtent = extent;
    if (extent <= 0) {
      this.currentGroundScale = 1;
      this.ground.scale.set(1, 1, 1);
      this.applyStudioGroundTexture(this.activeOptions.season);
      if (this.scene.fog instanceof THREE.Fog) {
        this.scene.fog.near = 18;
        this.scene.fog.far = 42;
      }
      this.controls.maxDistance = 25;
      Object.assign(this.sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10 });
      this.sun.shadow.camera.updateProjectionMatrix();
      return;
    }

    const gScale = Math.max(1, extent / 22);
    const sBound = Math.min(extent * 1.1 + 6, 45);
    this.currentGroundScale = gScale;
    this.ground.scale.set(gScale, 1, gScale);
    this.applyStudioGroundTexture(this.activeOptions.season);
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.near = 20 + extent * 0.3;
      this.scene.fog.far = 60 + extent * 2.2;
    }
    this.controls.maxDistance = 40 + extent * 3;
    Object.assign(this.sun.shadow.camera, { left: -sBound, right: sBound, top: sBound, bottom: -sBound });
    this.sun.shadow.camera.updateProjectionMatrix();
  }

  private applyStudioGroundTexture(season: IslandConfig['season']): void {
    const resolved = resolveGroundSurface(this.studioGroundSettings.surface, season);
    const diameterMeters = 60 * Math.max(1, this.currentGroundScale);
    const repeatCount = Math.max(2, diameterMeters / Math.max(2, this.studioGroundSettings.tileSize));
    const groundMat = this.ground.material as THREE.MeshStandardMaterial;
    this.studioGroundTextures.applyToMaterial(groundMat, {
      surface: resolved,
      useDetailMap: false,
      repeatCount,
      settings: this.studioGroundSettings,
    });
    if (this.studioGroundSettings.surface === 'auto') {
      if (season === 'spring') groundMat.color.set('#f4ffe8');
      else if (season === 'autumn') groundMat.color.set('#f2dfc4');
      else groundMat.color.set('#ffffff');
    } else {
      groundMat.color.set('#ffffff');
    }
  }

  setStudioGroundSettings(next: GroundTextureSettings): void {
    this.studioGroundSettings = { ...next };
    this.applyStudioGroundTexture(this.currentMode === 'glb' ? 'summer' : this.activeOptions.season);
  }

  private applyWinterFoliageVisibility(): void {
    const hideFoliage = this.activeOptions.type === 'tree' && this.activeOptions.season === 'winter';
    this.root.traverse((obj) => {
      if ((obj as THREE.InstancedMesh).isInstancedMesh && !obj.userData.keepInWinter) {
        obj.visible = !hideFoliage;
      }
    });
  }

  applyLighting(lighting?: LightingPreviewConfig): void {
    if (!lighting) return;
    const az = THREE.MathUtils.degToRad(lighting.sunAzimuth);
    const el = THREE.MathUtils.degToRad(lighting.sunElevation);
    const dist = 13;
    this.sun.position.set(
      Math.cos(el) * Math.sin(az) * dist,
      Math.sin(el) * dist,
      Math.cos(el) * Math.cos(az) * dist,
    );
    this.sun.intensity = lighting.sunIntensity;
    this.hemiLight.intensity = lighting.ambientIntensity;
    this.renderer.toneMappingExposure = lighting.exposure;
  }

  private applySeasonFX(): void {
    this.applyStudioGroundTexture(this.activeOptions.season);
    const spreadScale =
      this.currentMode === 'variants' || this.currentMode === 'lod'
        ? 3
        : Math.max(1, this.viewExtent / (this.activeOptions.type === 'tree' ? 6 : 2));
    this.seasonFX.configure({
      season: this.activeOptions.season,
      type: this.activeOptions.type,
      size: this.activeOptions.size,
      spreadScale,
      scene: this.scene,
      groundMat: this.ground.material as THREE.MeshStandardMaterial,
    });
  }

  private emitMetrics(): void {
    const triTarget =
      this.currentMode === 'island' || this.currentMode === 'world'
        ? this.islandRoot.children
        : this.currentMode === 'glb'
          ? this.glbRoot.children
          : this.root.children;
    this.callbacks.onMetrics({
      visibleInstances: this.visibleInstances,
      geometryObjects: this.geometryObjects,
      visibleTriangles: computeTriCount(triTarget),
      fps: this.currentFps,
      drawCalls: this.renderer.info.render.calls,
      gpuGeometries: this.renderer.info.memory.geometries,
      gpuTextures: this.renderer.info.memory.textures,
      modeLabel: this.modeLabel,
      statusLabel: this.statusLabel,
    });
  }

  private getStatusRingColor(status?: VariantStatus): string {
    if (status === 'favorite') return '#f4d35e';
    if (status === 'approved') return '#a8d47b';
    if (status === 'rejected') return '#f28fad';
    return '#8ec5b6';
  }

  private applyVariantStatusFilter(): void {
    if (this.currentMode !== 'variants') return;
    const isWinterTree = this.activeOptions.type === 'tree' && this.activeOptions.season === 'winter';
    this.root.children.forEach((obj) => {
      const idx = obj.userData.v;
      if (typeof idx !== 'number') return;
      const cfg = this.variantConfigs[idx];
      const match = this.statusFilter === 'all' || cfg?.status === this.statusFilter;
      if ((obj as THREE.InstancedMesh).isInstancedMesh && isWinterTree && !obj.userData.keepInWinter) {
        obj.visible = false;
      } else {
        obj.visible = match;
      }
    });
  }

  private selectVariant(idx: number): void {
    this.selectedVariant = idx;
    this.selRing.visible = idx >= 0;
    if (idx < 0) {
      this.callbacks.onSelectVariant(-1, null, null);
      return;
    }
    const center = this.variantCenters[idx];
    const cfg = this.variantConfigs[idx] || null;
    if (center) {
      this.selRing.position.set(center.x, 0.04, center.z);
      this.selRing.scale.setScalar(VARIANT_GAPS[this.activeOptions.type] * 0.42);
    }
    (this.selRing.material as THREE.MeshBasicMaterial).color.set(this.getStatusRingColor(cfg?.status));
    const vSeed = this.variantSeeds[idx];
    this.statusLabel = `${this.activeOptions.type} · variant ${idx + 1} (${cfg?.status || 'draft'}) · seed ${vSeed}`;
    this.callbacks.onSelectVariant(idx, vSeed, cfg);
    this.callbacks.onToast(`Variant ${idx + 1} · seed ${vSeed}`);
    this.emitMetrics();
  }

  private placeVariant(
    i: number,
    locks: VariantLocks,
    preservedStatus?: VariantStatus,
  ): { instances: number; objects: number } {
    const n = this.variantSeeds.length;
    const cols = Math.ceil(Math.sqrt(n));
    const gap = VARIANT_GAPS[this.activeOptions.type];
    const s = this.variantSeeds[i];
    const cfg = generateVariantConfig({
      index: i,
      baseSeed: s,
      baseOptions: this.activeOptions,
      locks,
      settings: this.variationSettings,
      totalVariants: n,
      existingStatus: preservedStatus,
    });
    const b0 = this.root.children.length;

    const gen = GENERATOR_REGISTRY[this.activeOptions.type];
    const stats = gen(
      createRng(s),
      {
        ...this.activeOptions,
        size: cfg.size,
        density: cfg.density,
        detail: cfg.detail,
        hueJitter: cfg.hueJitter,
        treeStudio: cfg.treeStudio ?? this.activeOptions.treeStudio,
      },
      this.materials,
      this.root,
    );

    const slice = this.root.children.slice(b0);
    const tris = computeTriCount(slice);
    const dims = computeBoundsDimensions(slice);
    cfg.metrics = {
      triangles: tris,
      instances: stats.instances,
      width: dims.width,
      height: dims.height,
      depth: dims.depth,
      perfTier: classifyPerformanceTier(this.activeOptions.type, tris, stats.instances),
    };
    this.variantConfigs[i] = cfg;

    const x = ((i % cols) - (cols - 1) / 2) * gap;
    const z = (Math.floor(i / cols) - (Math.ceil(n / cols) - 1) / 2) * gap;
    this.variantCenters[i] = { x, z };
    slice.forEach((m) => {
      m.position.x += x;
      m.position.z += z;
      m.userData.v = i;
    });
    return stats;
  }

  private clearGlbPreview(): void {
    if (this.glbMixer) {
      this.glbMixer.stopAllAction();
      if (this.glbPreviewModel) this.glbMixer.uncacheRoot(this.glbPreviewModel);
      this.glbMixer = null;
    }
    this.glbActiveAction = null;
    if (this.glbSkeletonHelper) {
      this.glbSkeletonHelper.dispose();
      this.glbRoot.remove(this.glbSkeletonHelper);
      this.glbSkeletonHelper = null;
    }
    if (this.glbColliderHelper) {
      this.glbColliderHelper.geometry.dispose();
      (this.glbColliderHelper.material as THREE.Material).dispose();
      this.glbRoot.remove(this.glbColliderHelper);
      this.glbColliderHelper = null;
    }
    if (this.glbBoxHelper) {
      this.glbBoxHelper.dispose();
      this.glbRoot.remove(this.glbBoxHelper);
      this.glbBoxHelper = null;
    }
    this.glbPreviewClonedMats.forEach((m) => m.dispose());
    this.glbPreviewClonedMats = [];
    while (this.glbRoot.children.length > 0) {
      this.glbRoot.remove(this.glbRoot.children[this.glbRoot.children.length - 1]);
    }
    this.glbPreviewModel = null;
  }

  private exitGlbMode(): void {
    if (this.currentMode !== 'glb' && !this.glbRoot.visible) return;
    this.clearGlbPreview();
    this.glbRoot.visible = false;
    this.root.visible = true;
    this.controls.minDistance = 0.6;
  }

  private frameGlbObject(obj: THREE.Object3D): void {
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    const size = new THREE.Vector3(1, 1, 1);
    const center = new THREE.Vector3(0, 0.5, 0);
    if (Number.isFinite(box.min.x) && !box.isEmpty()) {
      box.getSize(size);
      box.getCenter(center);
    }
    const radius = Math.max(0.5, size.length() * 0.5);
    this.applyBounds(Math.max(4, radius * 2.2));
    this.controls.minDistance = Math.max(0.25, radius * 0.25);
    this.controls.maxDistance = Math.max(25, radius * 8);
    this.controls.target.copy(center);
    this.camera.position.set(center.x + radius * 1.45, center.y + radius * 0.78, center.z + radius * 1.72);
    this.controls.update();
  }

  enterGlbViewerMode(
    glbId: string | null,
    options: {
      scale: number;
      clipIndex: number;
      playing: boolean;
      wireframe: boolean;
      showBounds: boolean;
      resetCamera?: boolean;
    },
  ): void {
    this.exitIslandMode();
    this.currentMode = 'glb';
    this.selectedVariant = -1;
    this.selRing.visible = false;
    this.resources.clearGroup(this.root);
    this.root.visible = false;
    this.ground.visible = this.islandShowGround;
    this.grid.visible = this.islandShowGrid;
    this.glbRoot.visible = true;
    this.clearGlbPreview();
    this.applyStudioGroundTexture('summer');

    this.glbActiveId = glbId;
    const loaded = glbId ? getCachedCustomGlb(glbId) : undefined;
    if (!loaded) {
      this.glbActiveName = 'glb-empty';
      this.visibleInstances = 0;
      this.geometryObjects = 0;
      this.modeLabel = 'GLB Viewer';
      this.statusLabel = 'Drop or import a .GLB file';
      this.applyBounds(0);
      this.seasonFX.configure({
        season: 'summer',
        type: 'glb',
        size: 1,
        spreadScale: 2,
        scene: this.scene,
        groundMat: this.ground.material as THREE.MeshStandardMaterial,
      });
      if (options.resetCamera !== false) {
        this.camera.position.set(...VIEW_PRESETS.glb.pos);
        this.controls.target.set(...VIEW_PRESETS.glb.target);
        this.controls.update();
      }
      this.emitMetrics();
      return;
    }

    this.glbActiveName = loaded.info.name;
    const cloned = skeletonClone(loaded.scene);
    cloned.scale.setScalar(options.scale);
    cloned.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if (mesh.material) {
          if (Array.isArray(mesh.material)) {
            mesh.material = mesh.material.map((m) => {
              const c = m.clone();
              if ('wireframe' in c) (c as THREE.MeshStandardMaterial).wireframe = options.wireframe;
              this.glbPreviewClonedMats.push(c);
              return c;
            });
          } else {
            const c = mesh.material.clone();
            if ('wireframe' in c) (c as THREE.MeshStandardMaterial).wireframe = options.wireframe;
            this.glbPreviewClonedMats.push(c);
            mesh.material = c;
          }
        }
      }
    });

    this.glbPreviewModel = cloned;
    this.glbRoot.add(cloned);

    this.glbBoxHelper = new THREE.BoxHelper(cloned, '#a8d47b');
    this.glbBoxHelper.userData.excludeFromExport = true;
    this.glbBoxHelper.visible = options.showBounds;
    this.glbRoot.add(this.glbBoxHelper);

    this.glbSkeletonHelper = new THREE.SkeletonHelper(cloned);
    this.glbSkeletonHelper.userData.excludeFromExport = true;
    this.glbSkeletonHelper.visible = false;
    this.glbRoot.add(this.glbSkeletonHelper);

    this.glbAnimPlaying = options.playing;
    if (loaded.animations.length > 0) {
      this.glbMixer = new THREE.AnimationMixer(cloned);
      const clip = loaded.animations[Math.min(Math.max(0, options.clipIndex), loaded.animations.length - 1)];
      if (clip) {
        const action = this.glbMixer.clipAction(clip);
        action.setLoop(this.glbLoopMode === 'once' ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
        action.clampWhenFinished = this.glbLoopMode === 'once';
        action.timeScale = this.glbPlaybackSpeed;
        action.play();
        this.glbActiveAction = action;
      }
    }

    this.seasonFX.configure({
      season: 'summer',
      type: 'glb',
      size: 1,
      spreadScale: 2,
      scene: this.scene,
      groundMat: this.ground.material as THREE.MeshStandardMaterial,
    });
    if (options.resetCamera !== false) {
      this.frameGlbObject(cloned);
    } else if (this.glbBoxHelper) {
      this.glbBoxHelper.update();
    }

    this.visibleInstances = loaded.info.meshes;
    this.geometryObjects = loaded.info.meshes;
    this.modeLabel = 'GLB Viewer';
    this.statusLabel = `${loaded.info.name} · ${formatCount(loaded.info.triangles)} tris`;
    this.emitMetrics();
  }

  updateGlbViewerTransform(scale: number, showBounds: boolean): void {
    if (this.currentMode !== 'glb' || !this.glbPreviewModel) return;
    this.glbPreviewModel.scale.setScalar(scale);
    this.glbPreviewModel.updateMatrixWorld(true);
    if (this.glbBoxHelper) {
      this.glbBoxHelper.update();
      this.glbBoxHelper.visible = showBounds;
    }
  }

  setGlbViewerWireframe(wireframe: boolean): void {
    for (const mat of this.glbPreviewClonedMats) {
      if ('wireframe' in mat) {
        (mat as THREE.MeshStandardMaterial).wireframe = wireframe;
      }
    }
  }

  setGlbViewerBounds(showBounds: boolean): void {
    if (this.glbBoxHelper) {
      this.glbBoxHelper.update();
      this.glbBoxHelper.visible = showBounds;
    }
  }

  setGlbSkeletonVisible(visible: boolean): void {
    if (this.glbSkeletonHelper) {
      this.glbSkeletonHelper.visible = visible;
    }
  }

  setGlbColliderPreview(visible: boolean, radius: number, height: number): void {
    if (!visible) {
      if (this.glbColliderHelper) this.glbColliderHelper.visible = false;
      return;
    }
    const r = Math.max(0.15, Math.min(4, radius));
    const h = Math.max(r * 2 + 0.1, Math.min(10, height));
    const cylH = Math.max(0.1, h - r * 2);
    if (!this.glbColliderHelper) {
      const geo = new THREE.CapsuleGeometry(r, cylH, 6, 16);
      const mat = new THREE.MeshBasicMaterial({
        color: '#6fd0c8',
        wireframe: true,
        transparent: true,
        opacity: 0.55,
      });
      this.glbColliderHelper = new THREE.Mesh(geo, mat);
      this.glbColliderHelper.userData.excludeFromExport = true;
      this.glbRoot.add(this.glbColliderHelper);
    } else {
      this.glbColliderHelper.geometry.dispose();
      this.glbColliderHelper.geometry = new THREE.CapsuleGeometry(r, cylH, 6, 16);
    }
    this.glbColliderHelper.position.set(0, h * 0.5, 0);
    this.glbColliderHelper.visible = true;
  }

  setGlbPlaybackSpeed(speed: number): void {
    this.glbPlaybackSpeed = Math.max(0.1, Math.min(3.0, speed));
    if (this.glbActiveAction) {
      this.glbActiveAction.timeScale = this.glbPlaybackSpeed;
    }
  }

  setGlbLoopMode(mode: 'repeat' | 'once'): void {
    this.glbLoopMode = mode;
    if (this.glbActiveAction) {
      this.glbActiveAction.setLoop(mode === 'once' ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
      this.glbActiveAction.clampWhenFinished = mode === 'once';
    }
  }

  setGlbCrossfadeSec(sec: number): void {
    this.glbCrossfadeSec = Math.max(0, Math.min(1.0, sec));
  }

  seekGlbAnimation(timeSec: number): void {
    if (!this.glbMixer || !this.glbActiveAction) return;
    const duration = Math.max(0.001, this.glbActiveAction.getClip().duration);
    this.glbActiveAction.time = Math.max(0, Math.min(duration, timeSec));
    this.glbMixer.update(0);
  }

  getGlbAnimationProgress(): { time: number; duration: number } {
    if (!this.glbActiveAction) return { time: 0, duration: 0 };
    return {
      time: this.glbActiveAction.time,
      duration: this.glbActiveAction.getClip().duration,
    };
  }

  private playClipOnGlbMixer(clip: THREE.AnimationClip, playing: boolean): void {
    if (!this.glbMixer) return;
    const nextAction = this.glbMixer.clipAction(clip);
    const prevAction = this.glbActiveAction;
    nextAction.setLoop(this.glbLoopMode === 'once' ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    nextAction.clampWhenFinished = this.glbLoopMode === 'once';
    nextAction.timeScale = this.glbPlaybackSpeed;

    if (prevAction && prevAction !== nextAction && this.glbCrossfadeSec > 0.01 && playing) {
      nextAction.reset().play();
      nextAction.crossFadeFrom(prevAction, this.glbCrossfadeSec, true);
    } else {
      this.glbMixer.stopAllAction();
      nextAction.reset().play();
    }
    this.glbActiveAction = nextAction;
    if (!playing) {
      this.glbMixer.update(0);
    }
  }

  playGlbExternalClip(clip: THREE.AnimationClip, playing: boolean): void {
    this.glbAnimPlaying = playing;
    if (!this.glbMixer && this.glbPreviewModel) {
      this.glbMixer = new THREE.AnimationMixer(this.glbPreviewModel);
    }
    this.playClipOnGlbMixer(clip, playing);
  }

  setGlbViewerPlayback(clipIndex: number, playing: boolean): void {
    this.glbAnimPlaying = playing;
    if (!this.glbMixer || !this.glbActiveId) return;
    const loaded = getCachedCustomGlb(this.glbActiveId);
    if (!loaded || !loaded.animations.length) return;
    const clip = loaded.animations[Math.min(Math.max(0, clipIndex), loaded.animations.length - 1)];
    if (!clip) return;
    this.playClipOnGlbMixer(clip, playing);
  }

  private exitIslandMode(): void {
    if (this.currentMode !== 'island' && this.currentMode !== 'world' && !this.islandRoot.visible) return;
    this.islandRoot.visible = false;
    this.islandEnv.group.visible = false;
    this.islandCursorRing.visible = false;
    this.islandSelectedRing.visible = false;
    this.worldWaterDraftLine.visible = false;
    this.worldBiomeDraftLine.visible = false;
    this.worldBiomeOutlinesGroup.visible = false;
    this.worldChunkInstancer.group.visible = false;
    this.worldTransformCtrl.gizmoGroup.visible = false;
    this.draggingWorldPlacementId = null;
    this.isWorldNatureDragging = false;
    this.root.visible = true;
    this.ground.visible = this.islandShowGround;
    this.grid.visible = this.islandShowGrid;
    this.camera.far = 120;
    this.camera.updateProjectionMatrix();
  }

  enterIslandMode(
    config: IslandConfig,
    placements: IslandPlacement[],
    optimization: IslandOptimizationSettings,
    resetCam = true,
    roads: IslandRoad[] = [],
    barriers: IslandBarrier[] = [],
  ): void {
    this.exitGlbMode();
    this.currentMode = 'island';
    this.selectedVariant = -1;
    this.selRing.visible = false;
    this.resources.clearGroup(this.root);
    this.root.visible = false;
    this.ground.visible = false;
    this.grid.visible = false;

    this.islandRoot.visible = true;
    this.islandEnv.group.visible = true;
    this.worldWaterDraftLine.visible = false;
    this.worldBiomeDraftLine.visible = false;
    this.worldBiomeOutlinesGroup.visible = false;
    this.worldChunkInstancer.group.visible = false;
    this.worldTransformCtrl.gizmoGroup.visible = false;
    this.draggingWorldPlacementId = null;
    this.isWorldNatureDragging = false;
    this.islandEnv.setGridVisible(this.islandShowGrid);

    const prevCfg = this.islandEnv.getConfig();
    if (
      prevCfg.seed !== config.seed ||
      prevCfg.shape !== config.shape ||
      prevCfg.radius !== config.radius ||
      prevCfg.season !== config.season
    ) {
      this.islandEnv.rebuildTerrain(config);
    } else {
      this.islandEnv.applyGroundSettings(config.ground);
    }

    this.islandBuilder.syncPlacements(placements, optimization);
    this.syncIslandInfrastructure(roads, barriers);

    this.camera.far = 360;
    this.camera.updateProjectionMatrix();
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.near = 55;
      this.scene.fog.far = 210;
    }
    this.controls.maxDistance = 135;
    Object.assign(this.sun.shadow.camera, { left: -48, right: 48, top: 48, bottom: -48 });
    this.sun.shadow.camera.updateProjectionMatrix();

    this.seasonFX.configure({
      season: config.season,
      type: 'tree',
      size: 1.2,
      spreadScale: 6,
      scene: this.scene,
      groundMat: this.ground.material as THREE.MeshStandardMaterial,
    });

    if (resetCam) {
      this.focusIslandCenter();
    }

    const stats = this.islandBuilder.getStats();
    this.visibleInstances = stats.totalInstances;
    this.geometryObjects = stats.totalPlacements;
    this.modeLabel = `Island · ${stats.totalPlacements} assets`;
    this.statusLabel = `Island (${config.shape}) · ${stats.totalPlacements} placed · ${optimization.qualityProfile}`;
    this.emitMetrics();
  }

  updateIslandConfig(config: IslandConfig): void {
    const prevCfg = this.islandEnv.getConfig();
    const geomChanged =
      prevCfg.seed !== config.seed ||
      prevCfg.shape !== config.shape ||
      prevCfg.radius !== config.radius;
    if (geomChanged || prevCfg.season !== config.season) {
      this.islandEnv.rebuildTerrain(config);
    } else {
      this.islandEnv.applyGroundSettings(config.ground);
    }
    if (geomChanged) {
      this.syncIslandInfrastructure(this.lastIslandRoads, this.lastIslandBarriers);
    }
    if (this.currentMode === 'island') {
      this.seasonFX.configure({
        season: config.season,
        type: 'tree',
        size: 1.2,
        spreadScale: 6,
        scene: this.scene,
        groundMat: this.ground.material as THREE.MeshStandardMaterial,
      });
      this.statusLabel = `Island (${config.shape}) · seed ${config.seed}`;
      this.emitMetrics();
    }
  }

  getIslandHeightAt(x: number, z: number): number {
    return this.islandEnv.getHeightAt(x, z);
  }

  getIslandSlopeAt(x: number, z: number): number {
    return this.islandEnv.getSlopeAt(x, z);
  }

  syncIslandInfrastructure(roads: IslandRoad[], barriers: IslandBarrier[]): void {
    this.lastIslandRoads = roads;
    this.lastIslandBarriers = barriers;
    const cfg = this.islandEnv.getConfig();
    const tKey = `${cfg.seed}-${cfg.shape}-${cfg.radius}`;
    this.islandInfra.sync(roads, barriers, (x, z) => this.islandEnv.getHeightAt(x, z), tKey);
  }

  setIslandDraftPreview(draft: {
    mode: 'road' | 'barrier' | null;
    points: IslandPathPoint[];
    roadStyle: RoadStyleId;
    roadWidth: number;
    roadCurbs: boolean;
    barrierStyle: BarrierStyleId;
    barrierHeight: number;
    barrierSpacing: number;
    barrierClosed: boolean;
  }): void {
    this.islandInfra.updateDraftPreview(draft, (x, z) => this.islandEnv.getHeightAt(x, z));
  }

  syncIslandPlacements(placements: IslandPlacement[], optimization: IslandOptimizationSettings): void {
    this.islandBuilder.syncPlacements(placements, optimization);
    if (this.currentMode === 'island') {
      const stats = this.islandBuilder.getStats();
      this.visibleInstances = stats.totalInstances;
      this.geometryObjects = stats.totalPlacements;
      this.modeLabel = `Island · ${stats.totalPlacements} assets`;
      this.statusLabel = `Island · ${stats.totalPlacements} placed · ${optimization.qualityProfile}`;
      this.emitMetrics();
    }
  }

  setIslandToolState(
    tool: IslandTool,
    brushRadius: number,
    selectedPlacementPos?: { x: number; y: number; z: number } | null,
  ): void {
    this.islandTool = tool;
    this.islandBrushRadius = brushRadius;
    if (selectedPlacementPos) {
      this.islandSelectedRing.position.set(selectedPlacementPos.x, selectedPlacementPos.y + 0.1, selectedPlacementPos.z);
      this.islandSelectedRing.scale.setScalar(1.4);
      this.islandSelectedRing.visible = this.currentMode === 'island';
    } else {
      this.islandSelectedRing.visible = false;
    }
  }

  focusIslandCenter(): void {
    const r = this.islandEnv.getConfig().radius;
    this.camera.position.set(r * 1.05, r * 0.68, r * 1.25);
    this.controls.target.set(0, 1.5, 0);
    this.controls.update();
  }

  setWorldSculptState(mode: WorldInteractionMode, brushRadius: number): void {
    this.worldInteractionMode = mode;
    this.worldBrushRadius = brushRadius;
    if (mode === 'camera' || mode === 'pan') {
      this.isWorldSculptDragging = false;
      this.controls.enabled = true;
      this.controls.mouseButtons.LEFT = mode === 'pan' ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
      this.controls.mouseButtons.RIGHT = THREE.MOUSE.PAN;
      this.controls.touches.ONE = mode === 'pan' ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
      this.renderer.domElement.style.cursor = mode === 'pan' ? 'grab' : '';
      if (this.currentMode === 'world') {
        this.islandCursorRing.visible = false;
      }
    } else {
      this.controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
      this.controls.mouseButtons.RIGHT = THREE.MOUSE.PAN;
      this.controls.touches.ONE = THREE.TOUCH.ROTATE;
      this.renderer.domElement.style.cursor = 'crosshair';
    }
  }

  setWorldCameraPreset(preset: WorldCameraPreset): void {
    this.worldCameraPreset = preset;
    if (this.currentMode === 'world') {
      this.focusWorldCenter();
    }
  }

  setWorldWaterDrawMode(mode: 'river' | 'lake' | null): void {
    this.worldWaterDrawMode = mode;
    if (!mode) {
      this.worldWaterDraftLine.visible = false;
      if (this.currentMode === 'world' && this.worldInteractionMode === 'camera') {
        this.islandCursorRing.visible = false;
      }
    }
  }

  setWorldWaterDraftPoints(points: readonly IslandPathPoint[], closed: boolean): void {
    if (points.length < 2) {
      this.worldWaterDraftLine.visible = false;
      return;
    }
    const seaLevel = this.islandEnv.getSampler().seaLevel;
    const pts: THREE.Vector3[] = points.map((p) => {
      const y = Math.max(seaLevel + 0.12, this.islandEnv.getHeightAt(p.x, p.z) + 0.28);
      return new THREE.Vector3(p.x, y, p.z);
    });
    if (closed && pts.length >= 3) {
      pts.push(pts[0].clone());
    }
    this.worldWaterDraftLine.geometry.dispose();
    this.worldWaterDraftLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    this.worldWaterDraftLine.visible = this.currentMode === 'world';
  }

  setWorldInfraDrawMode(mode: 'road' | 'barrier' | null): void {
    this.worldInfraDrawMode = mode;
    if (
      !mode &&
      this.currentMode === 'world' &&
      this.worldInteractionMode === 'camera' &&
      !this.worldWaterDrawMode &&
      !this.worldBiomeDrawMode
    ) {
      this.islandCursorRing.visible = false;
    }
  }

  setWorldBiomeDrawMode(mode: 'polygon' | 'brush' | null, brushRadius?: number): void {
    this.worldBiomeDrawMode = mode;
    if (typeof brushRadius === 'number' && Number.isFinite(brushRadius)) {
      this.worldBiomeBrushRadius = Math.max(3, Math.min(48, brushRadius));
    }
    if (!mode) {
      this.isWorldBiomeDragging = false;
      this.lastWorldBiomeDabPoint = null;
      this.worldBiomeDraftLine.visible = false;
      if (
        this.currentMode === 'world' &&
        this.worldInteractionMode === 'camera' &&
        !this.worldWaterDrawMode &&
        !this.worldInfraDrawMode
      ) {
        this.islandCursorRing.visible = false;
      }
    }
  }

  setWorldBiomeDraftPoints(points: readonly IslandPathPoint[], colorHex = '#8ee67e'): void {
    this.worldBiomeDraftLineMat.color.set(colorHex);
    if (points.length < 2) {
      this.worldBiomeDraftLine.visible = false;
      return;
    }
    const seaLevel = this.islandEnv.getSampler().seaLevel;
    const pts: THREE.Vector3[] = points.map((p) => {
      const y = Math.max(seaLevel + 0.14, this.islandEnv.getHeightAt(p.x, p.z) + 0.34);
      return new THREE.Vector3(p.x, y, p.z);
    });
    if (pts.length >= 3) {
      pts.push(pts[0].clone());
    }
    this.worldBiomeDraftLine.geometry.dispose();
    this.worldBiomeDraftLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    this.worldBiomeDraftLine.visible = this.currentMode === 'world';
  }

  setWorldBiomeOutlines(
    biomes: readonly BiomeDefinition[],
    activeBiomeId: string | null = null,
    show = true,
  ): void {
    while (this.worldBiomeOutlinesGroup.children.length > 0) {
      const child = this.worldBiomeOutlinesGroup.children.pop()!;
      if (child instanceof THREE.Line) {
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
      }
    }
    this.worldBiomeOutlinesGroup.visible = show && this.currentMode === 'world' && biomes.length > 0;
    if (!this.worldBiomeOutlinesGroup.visible) return;

    const seaLevel = this.islandEnv.getSampler().seaLevel;
    for (const biome of biomes) {
      if (biome.boundary.length < 3) continue;
      const spec = getBiomePresetSpec(biome.preset);
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < biome.boundary.length; i++) {
        const p = biome.boundary[i];
        const y = Math.max(seaLevel + 0.14, this.islandEnv.getHeightAt(p.x, p.z) + 0.32);
        pts.push(new THREE.Vector3(p.x, y, p.z));
      }
      pts.push(pts[0].clone());
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const isActive = biome.id === activeBiomeId;
      const mat = new THREE.LineBasicMaterial({
        color: isActive ? '#f4d35e' : spec.swatch,
        transparent: true,
        opacity: biome.enabled ? (isActive ? 0.96 : 0.65) : 0.28,
      });
      const line = new THREE.Line(geo, mat);
      line.userData.excludeFromExport = true;
      this.worldBiomeOutlinesGroup.add(line);
    }
  }

  syncWorldBiomes(project: WorldProject): TerrainRebuildReport | null {
    const rep = this.islandEnv.syncWorldBiomes(project);
    if (this.currentMode === 'world') {
      this.emitMetrics();
    }
    return rep;
  }

  setWorldInfraDraftPreview(draft: RoadDraftState): void {
    const adapter = this.islandEnv.getRoadBarrierAdapter();
    if (!adapter) return;
    adapter.updateDraftPreview(
      draft,
      this.islandEnv.getSampler(),
      this.islandEnv.getWorldWaterMask(),
      this.islandEnv.getWorldBridgeOverWater(),
    );
  }

  syncWorldInfrastructure(
    project: WorldProject,
    options?: { dirtyChunkKeys?: readonly string[]; bridgeOverWater?: boolean; forceRebuildAll?: boolean },
  ): RoadBarrierSyncReport {
    const rep = this.islandEnv.syncWorldInfrastructure(project, options);
    if (this.currentMode === 'world') {
      this.emitMetrics();
    }
    return rep;
  }

  getWorldInfraAdapter(): RoadBarrierAdapter | null {
    return this.islandEnv.getRoadBarrierAdapter();
  }

  getWorldInfraSyncReport(): RoadBarrierSyncReport | null {
    return this.islandEnv.getRoadBarrierAdapter()?.getLastSyncReport() ?? null;
  }

  getWorldExclusionMask(): ExclusionMask {
    return this.islandEnv.getWorldExclusionMask();
  }

  setWorldNatureTool(mode: 'paint' | 'erase' | 'replace' | null, brushRadius?: number): void {
    this.worldNatureMode = mode;
    if (typeof brushRadius === 'number' && Number.isFinite(brushRadius)) {
      this.worldNatureBrushRadius = Math.max(2, Math.min(36, brushRadius));
    }
    if (!mode) {
      this.isWorldNatureDragging = false;
      this.lastWorldNatureDabPoint = null;
      if (
        this.currentMode === 'world' &&
        this.worldInteractionMode === 'camera' &&
        !this.worldWaterDrawMode &&
        !this.worldInfraDrawMode &&
        !this.worldBiomeDrawMode &&
        !this.worldObjectMode
      ) {
        this.islandCursorRing.visible = false;
      }
    }
  }

  setWorldObjectTool(
    mode: 'place' | 'select' | 'move' | null,
    selectedIds?: readonly string[],
    placements?: readonly WorldPlacement[],
  ): void {
    this.worldObjectMode = mode;
    if (selectedIds) {
      this.worldTransformCtrl.setSelectedIds(selectedIds);
    }
    if (placements) {
      this.worldTransformCtrl.syncGizmo(placements, this.currentMode === 'world');
    }
    if (!mode) {
      if (this.draggingWorldPlacementId) {
        this.worldChunkInstancer.reattachPlacement(this.draggingWorldPlacementId);
        this.draggingWorldPlacementId = null;
        this.controls.enabled = true;
      }
      if (
        this.currentMode === 'world' &&
        this.worldInteractionMode === 'camera' &&
        !this.worldWaterDrawMode &&
        !this.worldInfraDrawMode &&
        !this.worldBiomeDrawMode &&
        !this.worldNatureMode
      ) {
        this.islandCursorRing.visible = false;
      }
    }
  }

  syncWorldPlacements(project: WorldProject, optimization?: IslandOptimizationSettings): void {
    if (optimization) {
      this.worldOptimization = { ...optimization };
    }
    this.worldChunkInstancer.setChunkSize(project.settings.chunkSize);
    this.worldChunkInstancer.syncPlacements(project.placements, {
      optimization: this.worldOptimization,
      layers: project.layers,
    });
    this.islandEnv.getWorldExclusionMask().syncFromProject(project, {
      waterMask: this.islandEnv.getWorldWaterMask(),
      terrainSampler: this.islandEnv.getSampler(),
    });
    this.worldTransformCtrl.syncGizmo(project.placements, this.currentMode === 'world');

    if (this.currentMode === 'world') {
      const stats = this.worldChunkInstancer.getStats();
      const chunkCount = this.islandEnv.getTerrainChunkManager()?.getChunkCount() ?? 0;
      this.visibleInstances = stats.totalSubInstances + chunkCount;
      this.geometryObjects = stats.totalPlacements + chunkCount;
      this.modeLabel = `World · ${chunkCount}c · ${stats.totalPlacements} obj`;
      this.emitMetrics();
    }
  }

  getWorldChunkInstancer(): ChunkInstancer {
    return this.worldChunkInstancer;
  }

  getWorldObjectTransformController(): ObjectTransformController {
    return this.worldTransformCtrl;
  }

  setWorldBridgeOverWater(enabled: boolean): RoadBarrierSyncReport | null {
    const rep = this.islandEnv.setWorldBridgeOverWater(enabled);
    if (this.currentMode === 'world') {
      this.emitMetrics();
    }
    return rep;
  }

  focusWorldCenter(width = this.worldSpanX, length = this.worldSpanZ): void {
    const maxSpan = Math.max(width, length, 120);
    const dist = Math.min(maxSpan * 0.72, Math.max(95, maxSpan * 0.55));
    const groundY = this.islandEnv.getHeightAt(0, 0);
    if (this.worldCameraPreset === 'top-2d') {
      this.controls.maxPolarAngle = Math.PI * 0.49;
      this.camera.position.set(0, Math.max(120, dist * 1.45), 0.05);
      this.controls.target.set(0, 0, 0);
    } else if (this.worldCameraPreset === 'top-3d') {
      this.controls.maxPolarAngle = Math.PI * 0.49;
      this.camera.position.set(0, Math.max(95, dist * 1.05), dist * 0.35);
      this.controls.target.set(0, 1.0, 0);
    } else if (this.worldCameraPreset === 'game') {
      this.controls.maxPolarAngle = Math.PI * 0.495;
      const baseH = Math.max(this.islandEnv.getSampler().seaLevel + 0.5, groundY);
      this.camera.position.set(0, baseH + 3.2, 16);
      this.controls.target.set(0, baseH + 1.7, 0);
    } else {
      this.controls.maxPolarAngle = Math.PI * 0.49;
      this.camera.position.set(dist * 0.65, dist * 0.52, dist * 0.85);
      this.controls.target.set(0, 1.5, 0);
    }
    this.controls.update();
  }

  enterWorldMode(
    project: WorldProject,
    chunkBuffers: Readonly<Record<string, ArrayBuffer>>,
    options?: {
      resetCamera?: boolean;
      forceRepopulate?: boolean;
      nonDestructiveLayer?: NonDestructiveLayer;
    },
  ): TerrainRebuildReport | null {
    this.exitGlbMode();
    this.currentMode = 'world';
    this.selectedVariant = -1;
    this.selRing.visible = false;
    this.resources.clearGroup(this.root);
    this.root.visible = false;
    this.ground.visible = false;
    this.grid.visible = false;

    this.islandRoot.visible = true;
    this.islandEnv.group.visible = true;
    this.islandEnv.setGridVisible(this.islandShowGrid);
    this.islandBuilder.syncPlacements([], DEFAULT_ISLAND_OPTIMIZATION);
    this.islandInfra.sync([], [], (x, z) => this.islandEnv.getHeightAt(x, z), 'v8-world-empty-infra');

    const report = this.islandEnv.syncWorldTerrain(project, chunkBuffers, {
      forceRepopulate: options?.forceRepopulate,
      nonDestructiveLayer: options?.nonDestructiveLayer,
    });
    this.islandEnv.setWaterVisible(this.islandShowGround);

    this.worldChunkInstancer.group.visible = true;
    this.worldChunkInstancer.setChunkSize(project.settings.chunkSize);
    this.worldChunkInstancer.syncPlacements(project.placements, {
      optimization: this.worldOptimization,
      layers: project.layers,
    });
    this.islandEnv.getWorldExclusionMask().syncFromProject(project, {
      waterMask: this.islandEnv.getWorldWaterMask(),
      terrainSampler: this.islandEnv.getSampler(),
    });
    this.worldTransformCtrl.syncGizmo(project.placements, true);

    this.worldSpanX = project.settings.width;
    this.worldSpanZ = project.settings.length;
    this.worldProjectName = project.metadata.name;
    const maxSpan = Math.max(project.settings.width, project.settings.length, 160);

    this.camera.far = Math.max(800, maxSpan * 3.5);
    this.camera.updateProjectionMatrix();
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.near = Math.max(80, maxSpan * 0.45);
      this.scene.fog.far = Math.max(420, maxSpan * 2.2);
    }
    this.controls.minDistance = 1.5;
    this.controls.maxDistance = Math.max(260, maxSpan * 2.4);
    this.controls.zoomSpeed = 1.35;
    this.controls.screenSpacePanning = false;
    this.controls.zoomToCursor = true;
    Object.assign(this.sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90 });
    this.sun.shadow.camera.updateProjectionMatrix();

    this.seasonFX.configure({
      season: project.settings.season,
      type: 'tree',
      size: 1.2,
      spreadScale: 8,
      scene: this.scene,
      groundMat: this.ground.material as THREE.MeshStandardMaterial,
    });

    if (options?.resetCamera !== false) {
      this.focusWorldCenter(project.settings.width, project.settings.length);
    }

    const chunkCount = this.islandEnv.getTerrainChunkManager()?.getChunkCount() ?? 0;
    const buildMs = this.islandEnv.getTerrainChunkManager()?.getLastBuildMs() ?? 0;
    const instStats = this.worldChunkInstancer.getStats();
    this.visibleInstances = instStats.totalSubInstances + chunkCount;
    this.geometryObjects = instStats.totalPlacements + chunkCount;
    this.modeLabel = `World · ${chunkCount}c · ${instStats.totalPlacements} obj`;
    this.statusLabel = `${project.metadata.name} · ${project.settings.width}×${project.settings.length}m · ${instStats.totalPlacements} placements (${buildMs}ms)`;
    this.emitMetrics();
    return report;
  }

  rebuildWorldChunks(chunkKeys?: readonly string[]): TerrainRebuildReport | null {
    const rep = chunkKeys?.length
      ? this.islandEnv.rebuildSpecificWorldChunks(chunkKeys)
      : this.islandEnv.rebuildDirtyWorldTerrain();
    if (this.currentMode === 'world') {
      this.emitMetrics();
    }
    return rep;
  }

  getWorldHeightField(): HeightField | null {
    return this.islandEnv.getHeightField();
  }

  getTerrainSampler(): TerrainSampler {
    return this.islandEnv.getSampler();
  }

  generateSingle(options: BuildOptions, seed: number, keepCamera = false): void {
    const wasMulti = this.currentMode !== 'single';
    this.exitIslandMode();
    this.exitGlbMode();
    this.currentMode = 'single';
    this.activeOptions = { ...options };
    this.activeSeed = seed;
    this.selectedVariant = -1;
    this.selRing.visible = false;
    this.variantSeeds = [seed];
    this.variantConfigs = [];
    this.variantCenters = [];
    this.callbacks.onSelectVariant(-1, null, null);
    this.callbacks.onVariantsUpdated?.([]);

    this.resources.clearGroup(this.root);
    const gen = GENERATOR_REGISTRY[options.type];
    const stats = gen(createRng(seed), options, this.materials, this.root);

    this.applyLighting(options.treeStudio?.lighting);
    this.applyWinterFoliageVisibility();
    const isWinterTree = options.type === 'tree' && options.season === 'winter';
    this.visibleInstances = isWinterTree ? 0 : stats.instances;
    this.geometryObjects = stats.objects;
    this.modeLabel = 'Single asset';
    this.statusLabel = `${options.type[0].toUpperCase()}${options.type.slice(1)} · seed ${seed}`;

    this.applyBounds(0);
    if (wasMulti && !keepCamera) this.resetCamera(options.type);
    this.applySeasonFX();
    this.emitMetrics();
  }

  generateCompare(
    optionsA: BuildOptions,
    seedA: number,
    optionsB: BuildOptions,
    seedB: number,
    labelA = 'Baseline A',
    labelB = 'Current B',
  ): { trisA: number; trisB: number; instA: number; instB: number } {
    this.exitIslandMode();
    this.exitGlbMode();
    this.currentMode = 'compare';
    this.activeOptions = { ...optionsB };
    this.activeSeed = seedB;
    this.selectedVariant = -1;
    this.selRing.visible = false;
    this.variantSeeds = [seedB];
    this.variantCenters = [];
    this.callbacks.onSelectVariant(-1, null, null);

    this.resources.clearGroup(this.root);
    const gap = optionsB.type === 'tree' ? 4.2 : 1.7;

    const b0A = this.root.children.length;
    const genA = GENERATOR_REGISTRY[optionsA.type];
    const statsA = genA(createRng(seedA), optionsA, this.materials, this.root);
    const sliceA = this.root.children.slice(b0A);
    sliceA.forEach((obj) => {
      obj.position.x -= gap;
    });
    const trisA = computeTriCount(sliceA);

    const b0B = this.root.children.length;
    const genB = GENERATOR_REGISTRY[optionsB.type];
    const statsB = genB(createRng(seedB), optionsB, this.materials, this.root);
    const sliceB = this.root.children.slice(b0B);
    sliceB.forEach((obj) => {
      obj.position.x += gap;
    });
    const trisB = computeTriCount(sliceB);

    this.applyLighting(optionsB.treeStudio?.lighting);
    this.applyWinterFoliageVisibility();
    const isWinterTree = optionsB.type === 'tree' && optionsB.season === 'winter';
    this.visibleInstances = isWinterTree ? 0 : statsA.instances + statsB.instances;
    this.geometryObjects = statsA.objects + statsB.objects;
    this.modeLabel = `Compare · ${formatCount(trisA)} vs ${formatCount(trisB)} tris`;
    this.statusLabel = `${labelA} (#${seedA}) vs ${labelB} (#${seedB})`;

    this.applyBounds(optionsB.type === 'tree' ? 11 : 4.5);
    if (optionsB.type === 'tree') {
      this.camera.position.set(0, 5.8, 17.5);
      this.controls.target.set(0, 3.2, 0);
    } else {
      this.camera.position.set(0, 2.2, 6);
      this.controls.target.set(0, 0.7, 0);
    }
    this.controls.update();
    this.applySeasonFX();
    this.emitMetrics();

    return { trisA, trisB, instA: statsA.instances, instB: statsB.instances };
  }

  generateVariantLineupCompare(baseOptions: BuildOptions, items: VariantConfig[]): void {
    if (!items.length) return;
    const clamped = items.slice(0, 6);
    this.exitIslandMode();
    this.exitGlbMode();
    this.currentMode = 'compare';
    this.activeOptions = { ...baseOptions };
    this.selectedVariant = -1;
    this.selRing.visible = false;
    this.callbacks.onSelectVariant(-1, null, null);

    this.resources.clearGroup(this.root);
    const gap = baseOptions.type === 'tree' ? 6.6 : 2.3;
    const gen = GENERATOR_REGISTRY[baseOptions.type];
    let totalInst = 0;
    let totalObjs = 0;
    const triParts: string[] = [];

    clamped.forEach((cfg, idx) => {
      const b0 = this.root.children.length;
      const stats = gen(
        createRng(cfg.seed),
        {
          ...baseOptions,
          size: cfg.size,
          density: cfg.density,
          detail: cfg.detail,
          hueJitter: cfg.hueJitter,
          treeStudio: cfg.treeStudio ?? baseOptions.treeStudio,
        },
        this.materials,
        this.root,
      );
      const x = (idx - (clamped.length - 1) / 2) * gap;
      const slice = this.root.children.slice(b0);
      slice.forEach((obj) => {
        obj.position.x += x;
      });
      totalInst += stats.instances;
      totalObjs += stats.objects;
      triParts.push(formatCount(computeTriCount(slice)));
    });

    this.applyLighting(baseOptions.treeStudio?.lighting);
    this.applyWinterFoliageVisibility();
    const isWinterTree = baseOptions.type === 'tree' && baseOptions.season === 'winter';
    this.visibleInstances = isWinterTree ? 0 : totalInst;
    this.geometryObjects = totalObjs;
    this.modeLabel = `Compare ${clamped.length} variants · ${triParts.join(' / ')}`;
    this.statusLabel = `Comparing ${clamped.map((c) => `#${c.seed}`).join(', ')}`;

    const span = Math.max(8, clamped.length * gap * 0.65);
    this.applyBounds(span);
    if (baseOptions.type === 'tree') {
      this.camera.position.set(0, 7.2, span * 1.42);
      this.controls.target.set(0, 3.2, 0);
    } else {
      this.camera.position.set(0, 2.4, span * 1.35);
      this.controls.target.set(0, 0.7, 0);
    }
    this.controls.update();
    this.applySeasonFX();
    this.emitMetrics();
  }

  restoreVariantsGrid(locks: VariantLocks): void {
    if (this.variantSeeds.length < 2) return;
    this.exitIslandMode();
    this.exitGlbMode();
    this.currentMode = 'variants';
    this.selectedVariant = -1;
    this.selRing.visible = false;
    this.callbacks.onSelectVariant(-1, null, null);

    const prevStatuses = this.variantConfigs.map((c) => c?.status);
    this.resources.clearGroup(this.root);

    let totalInst = 0;
    let totalObjs = 0;
    for (let i = 0; i < this.variantSeeds.length; i++) {
      const stats = this.placeVariant(i, locks, prevStatuses[i]);
      totalInst += stats.instances;
      totalObjs += stats.objects;
    }

    this.applyLighting(this.activeOptions.treeStudio?.lighting);
    this.applyWinterFoliageVisibility();
    this.applyVariantStatusFilter();
    const isWinterTree = this.activeOptions.type === 'tree' && this.activeOptions.season === 'winter';
    this.visibleInstances = isWinterTree ? 0 : totalInst;
    this.geometryObjects = totalObjs;
    this.modeLabel = `${this.variantSeeds.length} variants · tap one to select`;
    this.statusLabel = `${this.activeOptions.type[0].toUpperCase()}${this.activeOptions.type.slice(1)} · ${this.variantSeeds.length} variants`;

    const radius = Math.ceil(Math.sqrt(this.variantSeeds.length)) * VARIANT_GAPS[this.activeOptions.type] * 0.5;
    this.applyBounds(radius);
    this.camera.position.set(radius * 0.9, radius * 0.6 + 5, radius * 1.15);
    this.controls.target.set(0, 2, 0);
    this.controls.update();
    this.applySeasonFX();
    this.callbacks.onVariantsUpdated?.([...this.variantConfigs]);
    this.emitMetrics();
  }

  generateVariants(
    options: BuildOptions,
    seed: number,
    count: number,
    locks: VariantLocks,
    settings?: VariationSettings,
  ): void {
    this.exitIslandMode();
    this.exitGlbMode();
    this.currentMode = 'variants';
    this.activeOptions = { ...options, hueJitter: 0 };
    this.activeSeed = seed;
    if (settings) this.variationSettings = { ...settings };
    this.statusFilter = 'all';
    this.selectedVariant = -1;
    this.selRing.visible = false;
    this.variantConfigs = [];
    this.variantCenters = [];
    this.callbacks.onSelectVariant(-1, null, null);

    this.resources.clearGroup(this.root);
    this.variantSeeds = Array.from({ length: count }, (_, i) => seed + i * 7919);

    let totalInst = 0;
    let totalObjs = 0;
    for (let i = 0; i < this.variantSeeds.length; i++) {
      const stats = this.placeVariant(i, locks);
      totalInst += stats.instances;
      totalObjs += stats.objects;
    }

    this.applyLighting(options.treeStudio?.lighting);
    this.applyWinterFoliageVisibility();
    const isWinterTree = options.type === 'tree' && options.season === 'winter';
    this.visibleInstances = isWinterTree ? 0 : totalInst;
    this.geometryObjects = totalObjs;
    this.modeLabel = `${count} variants · tap one to select`;
    this.statusLabel = `${options.type[0].toUpperCase()}${options.type.slice(1)} · ${count} variants`;

    const radius = Math.ceil(Math.sqrt(count)) * VARIANT_GAPS[options.type] * 0.5;
    this.applyBounds(radius);
    this.camera.position.set(radius * 0.9, radius * 0.6 + 5, radius * 1.15);
    this.controls.target.set(0, 2, 0);
    this.controls.update();
    this.applySeasonFX();
    this.callbacks.onVariantsUpdated?.([...this.variantConfigs]);
    this.emitMetrics();
  }

  setVariantStatus(idx: number, status: VariantStatus): void {
    const cfg = this.variantConfigs[idx];
    if (!cfg) return;
    cfg.status = status;
    if (this.selectedVariant === idx) {
      (this.selRing.material as THREE.MeshBasicMaterial).color.set(this.getStatusRingColor(status));
      this.statusLabel = `${this.activeOptions.type} · variant ${idx + 1} (${status}) · seed ${cfg.seed}`;
      this.callbacks.onSelectVariant(idx, cfg.seed, { ...cfg });
    }
    this.applyVariantStatusFilter();
    this.callbacks.onVariantsUpdated?.([...this.variantConfigs]);
    this.emitMetrics();
  }

  focusVariant(idx: number): void {
    if (this.currentMode !== 'variants') return;
    const center = this.variantCenters[idx];
    if (!center) return;
    this.selectVariant(idx);
    const dist = this.activeOptions.type === 'tree' ? 9.5 : 3.4;
    const targetY = this.activeOptions.type === 'tree' ? 3.2 : 0.7;
    this.controls.target.set(center.x, targetY, center.z);
    this.camera.position.set(center.x + dist * 0.68, targetY + dist * 0.45, center.z + dist);
    this.controls.update();
  }

  filterVariantsByStatus(filter: VariantStatus | 'all'): void {
    this.statusFilter = filter;
    this.applyVariantStatusFilter();
    this.emitMetrics();
  }

  setTurntableSpin(enabled: boolean): void {
    this.controls.autoRotate = enabled;
    this.controls.autoRotateSpeed = 1.65;
  }

  randomizeSelectedVariant(locks: VariantLocks): void {
    if (this.selectedVariant < 0 || this.currentMode !== 'variants') {
      this.callbacks.onToast('Tap a variant first');
      return;
    }
    const idx = this.selectedVariant;
    const preservedStatus = this.variantConfigs[idx]?.status;
    this.variantSeeds[idx] = Math.floor(Math.random() * 999999);
    const toRemove = this.root.children.filter((o) => o.userData.v === idx);
    for (const obj of toRemove) {
      this.root.remove(obj);
      this.resources.disposeObjectTree(obj);
    }
    this.placeVariant(idx, locks, preservedStatus);
    this.applyWinterFoliageVisibility();
    this.applyVariantStatusFilter();
    this.callbacks.onVariantsUpdated?.([...this.variantConfigs]);
    this.selectVariant(idx);
  }

  generateLodPreview(options: BuildOptions, seed: number): void {
    this.exitIslandMode();
    this.exitGlbMode();
    this.currentMode = 'lod';
    this.activeOptions = { ...options };
    this.activeSeed = seed;
    this.selectedVariant = -1;
    this.selRing.visible = false;
    this.variantSeeds = [seed];
    this.variantConfigs = [];
    this.variantCenters = [];
    this.callbacks.onSelectVariant(-1, null, null);
    this.callbacks.onVariantsUpdated?.([]);

    this.resources.clearGroup(this.root);
    const gap = options.type === 'tree' ? 6 : 2.4;
    const tris: string[] = [];
    let totalInst = 0;
    let totalObjs = 0;
    const gen = GENERATOR_REGISTRY[options.type];

    ([3, 2, 1] as const).forEach((detail, idx) => {
      const b0 = this.root.children.length;
      const stats = gen(createRng(seed), { ...options, detail }, this.materials, this.root);
      const slice = this.root.children.slice(b0);
      slice.forEach((obj) => {
        obj.position.x += (idx - 1) * gap;
      });
      totalInst += stats.instances;
      totalObjs += stats.objects;
      tris.push(formatCount(computeTriCount(slice)));
    });

    this.applyLighting(options.treeStudio?.lighting);
    this.applyWinterFoliageVisibility();
    const isWinterTree = options.type === 'tree' && options.season === 'winter';
    this.visibleInstances = isWinterTree ? 0 : totalInst;
    this.geometryObjects = totalObjs;
    this.modeLabel = `LOD0/1/2 · ${tris.join(' / ')} tris`;
    this.statusLabel = `${options.type[0].toUpperCase()}${options.type.slice(1)} · LOD preview`;

    this.applyBounds(options.type === 'tree' ? 12 : 5);
    this.resetCamera(options.type);
    this.applySeasonFX();
    this.emitMetrics();
  }

  generateForestTest(options: BuildOptions, seed: number, count: number): void {
    this.exitIslandMode();
    this.exitGlbMode();
    this.currentMode = 'forest';
    this.activeOptions = { ...options };
    this.activeSeed = seed;
    this.selectedVariant = -1;
    this.selRing.visible = false;
    this.variantSeeds = [seed];
    this.variantConfigs = [];
    this.variantCenters = [];
    this.callbacks.onSelectVariant(-1, null, null);
    this.callbacks.onVariantsUpdated?.([]);

    this.resources.clearGroup(this.root);
    const isWinterTree = options.type === 'tree' && options.season === 'winter';
    const detailLevels = [...new Set<1 | 2 | 3>([options.detail, Math.max(1, options.detail - 1) as 1 | 2 | 3, 1])];
    const gen = GENERATOR_REGISTRY[options.type];

    interface TemplateLevel {
      meshes: THREE.Object3D[];
      instances: number;
    }

    const templates: TemplateLevel[][] = [];
    for (let i = 0; i < 6; i++) {
      const levels: TemplateLevel[] = [];
      for (const detail of detailLevels) {
        const b0 = this.root.children.length;
        const stats = gen(createRng(seed + i * 7919), { ...options, detail }, this.materials, this.root);
        const created = this.root.children.splice(b0);
        const kept: THREE.Object3D[] = [];
        for (const obj of created) {
          if (isWinterTree && (obj as THREE.InstancedMesh).isInstancedMesh && !obj.userData.keepInWinter) {
            this.resources.disposeObjectTree(obj);
          } else {
            if ((obj as THREE.InstancedMesh).isInstancedMesh) {
              (obj as THREE.InstancedMesh).computeBoundingSphere();
            }
            kept.push(obj);
          }
        }
        levels.push({ meshes: kept, instances: isWinterTree ? 0 : stats.instances });
      }
      templates.push(levels);
    }

    const spacing = { tree: 5.6, bush: 2.4, flower: 1.5, grass: 1.3, rock: 3.2, glb: 4.5 }[options.type] * options.size;
    const cols = Math.ceil(Math.sqrt(count));
    const rg = createRng(seed + 99);
    const unit = Math.max(0.45, spacing / 4.6);
    let totalInstances = 0;

    const cloneTemplateGroup = (meshes: THREE.Object3D[]) => {
      const g = new THREE.Group();
      for (const m of meshes) {
        if ((m as THREE.InstancedMesh).isInstancedMesh) {
          const src = m as THREE.InstancedMesh;
          const copy = new THREE.InstancedMesh(src.geometry, src.material, 0);
          copy.count = src.count;
          copy.instanceMatrix = src.instanceMatrix;
          copy.instanceColor = src.instanceColor;
          copy.boundingSphere = src.boundingSphere ? src.boundingSphere.clone() : null;
          copy.castShadow = src.castShadow;
          copy.receiveShadow = src.receiveShadow;
          g.add(copy);
        } else {
          g.add(m.clone());
        }
      }
      return g;
    };

    for (let i = 0; i < count; i++) {
      const tpl = templates[Math.floor(rg() * templates.length)];
      const x = ((i % cols) - cols / 2) * spacing + (rg() - 0.5) * spacing * 0.6;
      const z = (Math.floor(i / cols) - cols / 2) * spacing + (rg() - 0.5) * spacing * 0.6;
      const ry = rg() * Math.PI * 2;
      const sc = 0.8 + rg() * 0.45;
      const lod = new THREE.LOD();
      totalInstances += tpl[0].instances;

      tpl.forEach((lv, k) => {
        lod.addLevel(cloneTemplateGroup(lv.meshes), [0, 11, 25][k] * unit, 0.08);
      });

      lod.position.set(x, 0, z);
      lod.rotation.y = ry;
      lod.scale.setScalar(sc);
      lod.userData.sway = true;
      this.root.add(lod);
    }

    const radius = cols * spacing * 0.5;
    this.applyBounds(radius);
    this.camera.position.set(radius * 0.9, radius * 0.6 + 4, radius * 1.1);
    this.controls.target.set(0, 2, 0);
    this.controls.update();
    this.applyLighting(options.treeStudio?.lighting);
    this.applySeasonFX();

    this.visibleInstances = totalInstances;
    this.geometryObjects = this.root.children.length;
    this.modeLabel = `Forest test · ${count}`;
    this.statusLabel = `Forest · ${count} × ${options.type}`;
    this.emitMetrics();
  }

  private regenerateCurrent(): void {
    this.generateSingle(this.activeOptions, this.activeSeed, true);
  }

  setWind(enabled: boolean): void {
    this.windEnabled = enabled;
  }

  setGround(visible: boolean): void {
    this.islandShowGround = visible;
    if (this.currentMode !== 'island' && this.currentMode !== 'world') {
      this.ground.visible = visible;
    } else {
      this.islandEnv.setWaterVisible(visible);
    }
  }

  setGrid(visible: boolean): void {
    this.islandShowGrid = visible;
    if (this.currentMode !== 'island' && this.currentMode !== 'world') {
      this.grid.visible = visible;
    } else {
      this.islandEnv.setGridVisible(visible);
    }
  }

  zoomCamera(direction: 'in' | 'out', stepFactor = 0.78): void {
    const factor = direction === 'in' ? stepFactor : 1 / stepFactor;
    const offset = this.camera.position.clone().sub(this.controls.target);
    const currentDist = Math.max(0.001, offset.length());
    const minD = Math.max(0.25, this.controls.minDistance || 0.6);
    const maxD = Math.max(minD + 1, this.controls.maxDistance || 400);
    const nextDist = Math.min(maxD, Math.max(minD, currentDist * factor));
    offset.setLength(nextDist);
    this.camera.position.copy(this.controls.target).add(offset);
    this.controls.update();
  }

  resetCamera(type?: AssetType): void {
    if (this.currentMode === 'world') {
      this.focusWorldCenter();
      return;
    }
    if (this.currentMode === 'island') {
      this.focusIslandCenter();
      return;
    }
    if (this.currentMode === 'glb') {
      if (this.glbPreviewModel) {
        this.frameGlbObject(this.glbPreviewModel);
      } else {
        this.camera.position.set(...VIEW_PRESETS.glb.pos);
        this.controls.target.set(...VIEW_PRESETS.glb.target);
        this.controls.update();
      }
      return;
    }
    const preset = VIEW_PRESETS[type || this.activeOptions.type];
    this.camera.position.set(...preset.pos);
    this.controls.target.set(...preset.target);
    this.controls.update();
  }

  getVariantSeeds(): number[] {
    return [...this.variantSeeds];
  }

  getVariantConfigs(): VariantConfig[] {
    return [...this.variantConfigs];
  }

  getCurrentMode(): ViewMode {
    return this.currentMode;
  }

  private formatOptionsTag(opts: BuildOptions): string {
    if (opts.type === 'tree') return `tree-${opts.species}`;
    if (opts.type === 'bush') return `bush-${opts.bushSpecies || 'dense'}`;
    if (opts.type === 'flower') return `flower-${opts.flowerSpecies || 'daisy'}`;
    if (opts.type === 'rock') return `rock-${opts.rockSpecies || 'boulder'}`;
    if (opts.type === 'glb') return 'custom-glb';
    return `grass-${opts.grassSpecies || 'meadow'}`;
  }

  captureScreenshotPng(): Promise<void> {
    this.renderer.render(this.scene, this.camera);
    const filename =
      this.currentMode === 'world'
        ? `${this.worldProjectName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'world'}-preview.png`
        : this.currentMode === 'island'
          ? `island-${this.islandEnv.getConfig().shape}-${this.islandEnv.getConfig().seed}.png`
          : this.currentMode === 'glb'
            ? `${this.glbActiveName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`
            : `${this.formatOptionsTag(this.activeOptions)}-${this.activeSeed}.png`;
    return new Promise((resolve, reject) => {
      this.canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('Failed to capture canvas image'));
            return;
          }
          saveBlob(blob, filename);
          resolve();
        },
        'image/png',
        1,
      );
    });
  }

  async exportCurrentGlb(): Promise<void> {
    if (this.currentMode === 'forest' || this.currentMode === 'compare') {
      throw new Error('Export is disabled in forest/compare mode: switch to a single asset or variant first.');
    }
    if (this.currentMode === 'glb') {
      const slug = this.glbActiveName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'custom-glb';
      const buffer = await exportGroupToGlbBuffer(this.glbRoot, slug);
      saveBlob(new Blob([buffer], { type: 'model/gltf-binary' }), `${slug}-normalized.glb`);
      return;
    }
    if (this.currentMode === 'world') {
      const slug = this.worldProjectName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'world';
      const buffer = await exportGroupToGlbBuffer(this.islandRoot, `${slug}-preview`);
      saveBlob(new Blob([buffer], { type: 'model/gltf-binary' }), `${slug}-preview.glb`);
      return;
    }
    if (this.currentMode === 'island') {
      const cfg = this.islandEnv.getConfig();
      const buffer = await exportGroupToGlbBuffer(this.islandRoot, `island-${cfg.shape}-${cfg.seed}`);
      saveBlob(new Blob([buffer], { type: 'model/gltf-binary' }), `island-${cfg.shape}-${cfg.seed}.glb`);
      return;
    }
    const suffix =
      this.selectedVariant >= 0 && this.variantSeeds.length > 1
        ? this.variantSeeds[this.selectedVariant]
        : this.activeSeed;
    const tag = this.formatOptionsTag(this.activeOptions);
    const filename = `${tag}-${suffix}.glb`;

    const buffer = await exportGroupToGlbBuffer(
      this.root,
      `${tag}-${suffix}`,
      this.selectedVariant,
      this.variantSeeds.length,
    );
    saveBlob(new Blob([buffer], { type: 'model/gltf-binary' }), filename);
  }

  async exportLodZip(options: BuildOptions, seed: number): Promise<void> {
    const files: Array<{ name: string; data: Uint8Array }> = [];
    const gen = GENERATOR_REGISTRY[options.type];
    const isWinterTree = options.type === 'tree' && options.season === 'winter';
    const tag = this.formatOptionsTag(options);

    try {
      for (let i = 0; i < 3; i++) {
        this.resources.clearGroup(this.root);
        const detail = (3 - i) as 1 | 2 | 3;
        gen(createRng(seed), { ...options, detail }, this.materials, this.root);
        if (isWinterTree) {
          this.root.traverse((o) => {
            if ((o as THREE.InstancedMesh).isInstancedMesh && !o.userData.keepInWinter) o.visible = false;
          });
        }
        const buffer = await exportGroupToGlbBuffer(this.root, `${tag}-${seed}-LOD${i}`);
        files.push({
          name: `${tag}-${seed}_LOD${i}.glb`,
          data: new Uint8Array(buffer),
        });
      }
      saveBlob(zipStore(files), `${tag}-${seed}_LODs.zip`);
    } finally {
      this.generateSingle(options, seed, true);
    }
  }

  async runVerification(): Promise<VerificationReport> {
    if (this.currentMode === 'forest' || this.currentMode === 'compare') {
      this.generateSingle(this.activeOptions, this.activeSeed, true);
    }
    const report = await runVerificationSuite({
      options: this.activeOptions,
      seed: this.activeSeed,
      materials: this.materials,
      resources: this.resources,
      renderer: this.renderer,
      activeRoot: this.root,
      selectedVariant: this.selectedVariant,
      variantCount: this.variantSeeds.length,
    });
    this.emitMetrics();
    return report;
  }

  private startLoop(): void {
    const animate = () => {
      this.rafId = window.requestAnimationFrame(animate);
      const t = this.clock.getElapsedTime();
      const dt = Math.min(0.05, Math.max(0, t - this.lastClockElapsed));
      this.lastClockElapsed = t;
      this.materials.windUniforms.t.value = t;
      this.materials.windUniforms.on.value += ((this.windEnabled ? 1 : 0) - this.materials.windUniforms.on.value) * 0.06;
      this.controls.update();
      if (this.currentMode === 'island') {
        const culled = this.islandBuilder.stepDistanceCulling(this.camera.position);
        this.visibleInstances = culled.visibleInstances;
        this.geometryObjects = culled.visibleObjects;
        this.islandBuilder.stepAnimations(dt);
      } else if (this.currentMode === 'world') {
        this.worldChunkInstancer.stepAnimations(dt);
        const nowMs = performance.now();
        if (nowMs - this.lastWorldLodMs > 180) {
          this.lastWorldLodMs = nowMs;
          this.islandEnv.stepWorldLod(this.camera.position);
          this.worldChunkInstancer.updateLodForCamera(this.camera.position);
          const culled = this.worldChunkInstancer.stepDistanceCulling(this.camera.position);
          const chunkCount = this.islandEnv.getTerrainChunkManager()?.getChunkCount() ?? 0;
          this.visibleInstances = culled.visibleInstances + chunkCount;
          this.geometryObjects = culled.visibleObjects + chunkCount;
        }
      } else if (this.currentMode === 'glb' && this.glbMixer && this.glbAnimPlaying) {
        this.glbMixer.update(dt);
        if (this.glbBoxHelper && this.glbBoxHelper.visible) {
          this.glbBoxHelper.update();
        }
      }
      this.seasonFX.step(t, this.windEnabled);
      this.renderer.render(this.scene, this.camera);

      this.fpsFrames++;
      if (t - this.fpsElapsed >= 0.5) {
        this.currentFps = Math.round(this.fpsFrames / (t - this.fpsElapsed));
        this.fpsFrames = 0;
        this.fpsElapsed = t;
        this.emitMetrics();
      }
    };
    this.rafId = window.requestAnimationFrame(animate);
  }

  dispose(): void {
    window.cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();

    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerCancel);
    this.canvas.removeEventListener('pointerleave', this.onPointerLeave);
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);

    this.controls.dispose();
    this.clearGlbPreview();
    this.resources.clearGroup(this.root);
    this.islandInfra.dispose();
    this.islandBuilder.dispose();
    this.worldChunkInstancer.dispose();
    this.worldTransformCtrl.dispose();
    this.islandEnv.dispose();
    this.islandCursorRing.geometry.dispose();
    (this.islandCursorRing.material as THREE.Material).dispose();
    this.islandSelectedRing.geometry.dispose();
    (this.islandSelectedRing.material as THREE.Material).dispose();
    this.worldWaterDraftLine.geometry.dispose();
    this.worldWaterDraftLineMat.dispose();
    this.worldBiomeDraftLine.geometry.dispose();
    this.worldBiomeDraftLineMat.dispose();
    this.setWorldBiomeOutlines([], null, false);
    this.studioGroundTextures.dispose();
    this.ground.geometry.dispose();
    (this.ground.material as THREE.Material).dispose();
    this.grid.geometry.dispose();
    (this.grid.material as THREE.Material).dispose();
    this.selRing.geometry.dispose();
    (this.selRing.material as THREE.Material).dispose();
    this.seasonFX.dispose();
    this.envMap?.dispose();
    this.resources.disposeAll();
    this.renderer.dispose();
  }
}
