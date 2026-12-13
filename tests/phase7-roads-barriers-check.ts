import * as THREE from 'three';
import { computeTriCount } from '../src/core/GeometryUtils';
import { sampleIslandHeight } from '../src/engine/IslandEnvironment';
import { IslandInfrastructure } from '../src/engine/IslandInfrastructure';
import { RoadBarrierAdapter } from '../src/engine/RoadBarrierAdapter';
import { HeightField } from '../src/terrain/HeightField';
import {
  DEFAULT_SCULPT_BRUSH,
  SculptEngine,
} from '../src/terrain/SculptEngine';
import { DEFAULT_SCULPT_PROTECTION_OPTIONS } from '../src/terrain/SculptProtectionGuard';
import {
  HeightFieldTerrainSampler,
  ProceduralTerrainSampler,
} from '../src/terrain/TerrainSampler';
import type { IslandBarrier, IslandRoad } from '../src/types/lab';
import type { LakeDefinition, RiverDefinition, WorldPlacement } from '../src/types/world';
import { carveWaterFeaturesIntoHeightField } from '../src/water/RiverCarver';
import { ExclusionMask } from '../src/world/ExclusionMask';
import { WORLD_LAYER_IDS } from '../src/world/WorldLayers';
import { createWorldFromPreset } from '../src/world/WorldPresets';
import { WorldStore, createEmptyWorldProject } from '../src/world/WorldStore';
import { V7_BASELINE_SAMPLE } from './fixtures/v7-baseline-sample';

function ensureHeadlessCanvasShim(): void {
  const g = globalThis as unknown as {
    document?: { createElement: (tag: string) => unknown };
  };
  if (typeof g.document !== 'undefined') return;

  const makeMockCtx = (width: number, height: number) => {
    const noop = () => undefined;
    const gradient = { addColorStop: noop };
    const base: Record<string, unknown> = {
      fillStyle: '#000000',
      strokeStyle: '#000000',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      globalAlpha: 1,
      createLinearGradient: () => gradient,
      createRadialGradient: () => gradient,
      createPattern: () => ({}),
      createImageData: (w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(Math.max(1, w * h * 4)),
      }),
      getImageData: (_x: number, _y: number, w: number, h: number) => ({
        width: w || width,
        height: h || height,
        data: new Uint8ClampedArray(Math.max(1, (w || width) * (h || height) * 4)),
      }),
    };
    return new Proxy(base, {
      get(target, prop: string | symbol) {
        if (prop in target) return target[prop as string];
        return noop;
      },
    });
  };

  g.document = {
    createElement: (tag: string) => {
      if (tag !== 'canvas') return {};
      const canvasObj = {
        width: 256,
        height: 256,
        getContext: () => makeMockCtx(canvasObj.width, canvasObj.height),
      };
      return canvasObj;
    },
  };
}

function geometryMetrics(root: THREE.Object3D): {
  meshes: number;
  vertices: number;
  triangles: number;
  checksum: number;
} {
  let meshes = 0;
  let vertices = 0;
  let checksum = 0;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshes++;
    const pos = mesh.geometry?.attributes?.position;
    if (!pos) return;
    vertices += pos.count;
    const arr = pos.array as Float32Array;
    const step = Math.max(1, Math.floor(arr.length / 64));
    for (let i = 0; i < arr.length; i += step) {
      checksum += Math.round(arr[i] * 1000);
    }
  });
  return {
    meshes,
    vertices,
    triangles: computeTriCount([root]),
    checksum,
  };
}

function assert(cond: unknown, msg: string): void {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function run(): void {
  ensureHeadlessCanvasShim();
  const tStart = performance.now();

  // 1. 100% V7 Geometry Parity across all 5 road styles and all 6 barrier styles
  {
    const v7Infra = new IslandInfrastructure();
    const heightFn = (x: number, z: number) => sampleIslandHeight(x, z, V7_BASELINE_SAMPLE.config);
    const v7Roads = V7_BASELINE_SAMPLE.roads ?? [];
    const v7Barriers = V7_BASELINE_SAMPLE.barriers ?? [];
    assert(v7Roads.length === 5 && v7Barriers.length === 6, 'Fixture must have 5 roads & 6 barriers');
    v7Infra.sync(v7Roads, v7Barriers, heightFn, 'v7-parity-test');

    const v7RoadStats = geometryMetrics(v7Infra.roadsGroup);
    const v7BarStats = geometryMetrics(v7Infra.barriersGroup);

    const adapter = new RoadBarrierAdapter();
    const world = createEmptyWorldProject({ name: 'V7 Parity', width: 256, length: 256, seaLevel: 0 });
    world.roads = v7Roads.map((r) => ({ ...r, points: r.points.map((p) => ({ ...p })) }));
    world.barriers = v7Barriers.map((b) => ({ ...b, points: b.points.map((p) => ({ ...p })) }));

    const procSampler = new ProceduralTerrainSampler(heightFn, 0, 0.7);
    const report = adapter.syncWorld(world, {
      heightField: null,
      terrainSampler: procSampler,
      waterMask: null,
      bridgeOverWater: false,
      forceRebuildAll: true,
    });

    const v8RoadStats = geometryMetrics(adapter.roadsGroup);
    const v8BarStats = geometryMetrics(adapter.barriersGroup);

    assert(
      v7RoadStats.meshes === v8RoadStats.meshes &&
        v7RoadStats.vertices === v8RoadStats.vertices &&
        v7RoadStats.triangles === v8RoadStats.triangles &&
        v7RoadStats.checksum === v8RoadStats.checksum,
      `V8 RoadBarrierAdapter roads parity mismatch vs V7: ${JSON.stringify(v7RoadStats)} vs ${JSON.stringify(v8RoadStats)}`,
    );
    assert(
      v7BarStats.meshes === v8BarStats.meshes &&
        v7BarStats.vertices === v8BarStats.vertices &&
        v7BarStats.triangles === v8BarStats.triangles &&
        v7BarStats.checksum === v8BarStats.checksum,
      `V8 RoadBarrierAdapter barriers parity mismatch vs V7: ${JSON.stringify(v7BarStats)} vs ${JSON.stringify(v8BarStats)}`,
    );
    assert(report.diagnostics.length === 11, 'Expected 11 diagnostics for 5 roads + 6 barriers');

    v7Infra.dispose();
    adapter.dispose();
  }

  // 2. Chunk-Isolated Selective Rebuilds (editing 1 chunk leaves untouched chunks idle)
  {
    const preset = createWorldFromPreset({
      preset: 'archipelago',
      name: 'Chunk Isolation Test',
      width: 192,
      length: 192,
      seaLevel: 0,
      terrainResolution: 'balanced',
      chunkSize: 64,
      seed: 9001,
    });
    const proj = preset.project;
    const hf = new HeightField(proj.settings);
    hf.populateFromIslands(proj.islands);
    const sampler = new HeightFieldTerrainSampler(hf);

    const roadA: IslandRoad = {
      id: 'road-chunk-0-0',
      name: 'Northwest Trail',
      style: 'dirt',
      width: 2.6,
      curbs: false,
      points: [
        { x: -72, z: -72 },
        { x: -58, z: -64 },
        { x: -46, z: -54 },
      ],
    };
    const roadB: IslandRoad = {
      id: 'road-chunk-2-2',
      name: 'Southeast Boulevard',
      style: 'cobble',
      width: 3.2,
      curbs: true,
      points: [
        { x: 46, z: 46 },
        { x: 60, z: 58 },
        { x: 74, z: 70 },
      ],
    };
    const barrierB: IslandBarrier = {
      id: 'bar-chunk-2-2',
      name: 'Southeast Fence',
      style: 'wood_fence',
      height: 1.2,
      spacing: 2.2,
      closed: false,
      points: [
        { x: 48, z: 42 },
        { x: 66, z: 42 },
      ],
    };
    proj.roads = [roadA, roadB];
    proj.barriers = [barrierB];

    const adapter = new RoadBarrierAdapter();
    const initialRep = adapter.syncWorld(proj, {
      heightField: hf,
      terrainSampler: sampler,
      waterMask: null,
      bridgeOverWater: true,
    });
    assert(initialRep.buildCalls === 3, `Expected 3 initial buckets built, got ${initialRep.buildCalls}`);

    // Second sync with zero changes must build 0 buckets
    const noopRep = adapter.syncWorld(proj, {
      heightField: hf,
      terrainSampler: sampler,
      waterMask: null,
      bridgeOverWater: true,
    });
    assert(noopRep.buildCalls === 0 && noopRep.skippedBuckets.length === 3, 'No-op sync must skip all 3 buckets');

    // Modify ONLY chunk_0_0 terrain where roadA sits
    const dirtyKeys = hf.modifyRect(
      { minX: -76, maxX: -48, minZ: -76, maxZ: -50 },
      (_x, _z, curY) => curY + 0.65,
    );
    assert(dirtyKeys.includes('chunk_0_0') && !dirtyKeys.includes('chunk_2_2'), 'Expected only chunk_0_0 modified');

    const isolatedRep = adapter.syncWorld(proj, {
      heightField: hf,
      terrainSampler: sampler,
      waterMask: null,
      dirtyChunkKeys: dirtyKeys,
      bridgeOverWater: true,
    });
    assert(
      isolatedRep.buildCalls === 1,
      `Expected exactly 1 bucket rebuilt on chunk_0_0 edit, got ${isolatedRep.buildCalls}`,
    );
    assert(
      isolatedRep.rebuiltRoadIds.length === 1 && isolatedRep.rebuiltRoadIds[0] === roadA.id,
      `Expected only ${roadA.id} rebuilt, got ${JSON.stringify(isolatedRep.rebuiltRoadIds)}`,
    );
    assert(
      isolatedRep.rebuiltBarrierIds.length === 0,
      'Barrier in untouched chunk_2_2 must not rebuild',
    );
    assert(
      isolatedRep.skippedBuckets.includes('road:chunk_2_2') &&
        isolatedRep.skippedBuckets.includes('barrier:chunk_2_2'),
      'Untouched road & barrier buckets in chunk_2_2 must be skipped',
    );

    adapter.dispose();
  }

  // 3. Water-Crossing Bridge Elevation & Steep Slope (> 35°) Diagnostics
  {
    const preset = createWorldFromPreset({
      preset: 'single',
      name: 'Bridge & Slope Test',
      width: 192,
      length: 192,
      seaLevel: 0,
      terrainResolution: 'balanced',
      chunkSize: 64,
      seed: 4812,
    });
    const proj = preset.project;
    const river: RiverDefinition = {
      id: 'river-cross-test',
      name: 'Central Canal',
      layerId: WORLD_LAYER_IDS.WATER,
      points: [
        { x: 0, z: -26 },
        { x: 0, z: 0 },
        { x: 0, z: 26 },
      ],
      width: 4.5,
      depth: 1.5,
      bankWidth: 2.5,
      carveTerrain: true,
      waterLevelOffset: -0.1,
      flowSpeed: 1.0,
      seed: 222,
    };
    proj.water.rivers = [river];

    const hf = new HeightField(proj.settings);
    hf.populateFromIslands(proj.islands);

    // Sculpt a steep spire around (24, 18) with radius 10 and high strength -> > 35 deg slope
    const sculpt = new SculptEngine();
    const peakBrush = { ...DEFAULT_SCULPT_BRUSH, tool: 'mountain-stamp' as const, radius: 10, strength: 1.0 };
    sculpt.beginStroke(proj, hf, 24, 18, peakBrush, {
      ...DEFAULT_SCULPT_PROTECTION_OPTIONS,
      protectInfrastructure: false,
      protectWaterCorridors: false,
    });
    for (let i = 0; i < 6; i++) {
      sculpt.applyDab(proj, hf, 24, 18, 1.0);
    }
    let counter = 1;
    sculpt.commitStroke(hf, {
      allocateId: (prefix) => `${prefix}-${counter++}`,
      getProject: () => proj,
      setProject: (next) => {
        proj.terrain = next.terrain;
      },
    });

    const carved = carveWaterFeaturesIntoHeightField(hf, proj.water.rivers, proj.water.lakes);
    const sampler = new HeightFieldTerrainSampler(hf);

    const bridgeRoad: IslandRoad = {
      id: 'road-bridge-1',
      name: 'Stone River Bridge',
      style: 'stone',
      width: 3.2,
      curbs: true,
      points: [
        { x: -16, z: 0 },
        { x: 0, z: 0 },
        { x: 16, z: 0 },
      ],
    };
    const cliffRoad: IslandRoad = {
      id: 'road-cliff-1',
      name: 'Steep Ridge Trail',
      style: 'gravel',
      width: 2.4,
      curbs: false,
      points: [
        { x: 14, z: 18 },
        { x: 24, z: 18 },
      ],
    };
    proj.roads = [bridgeRoad, cliffRoad];

    const adapter = new RoadBarrierAdapter();
    const rep = adapter.syncWorld(proj, {
      heightField: hf,
      terrainSampler: sampler,
      waterMask: carved.waterMask,
      bridgeOverWater: true,
      slopeWarningDeg: 35,
    });

    const riverSample = carved.waterMask.sampleAt(0, 0);
    assert(riverSample.insideWater && riverSample.waterSurfaceY !== null, 'Expected river mask hit at (0,0)');
    const bridgeDeckY = adapter.sampleAdaptedHeight(0, 0, sampler, carved.waterMask, true, 0.38);
    assert(
      bridgeDeckY >= (riverSample.waterSurfaceY ?? 0) + 0.37,
      `Bridge deck (${bridgeDeckY}) should clear waterSurfaceY (${riverSample.waterSurfaceY}) + 0.38`,
    );

    const bridgeDiag = rep.diagnostics.find((d) => d.entityId === bridgeRoad.id);
    assert(
      bridgeDiag &&
        bridgeDiag.waterCrossings >= 1 &&
        bridgeDiag.bridgeElevated &&
        bridgeDiag.warnings.some((w) => w.code === 'water-crossing'),
      `Expected bridge water-crossing diagnostic, got ${JSON.stringify(bridgeDiag)}`,
    );

    const cliffDiag = rep.diagnostics.find((d) => d.entityId === cliffRoad.id);
    assert(
      cliffDiag &&
        cliffDiag.maxSlopeDeg > 35 &&
        cliffDiag.warnings.some((w) => w.code === 'steep-slope'),
      `Expected cliff steep-slope (>35°) diagnostic, got ${JSON.stringify(cliffDiag)}`,
    );

    // Grade terrain along cliffRoad and confirm slope reduces cleanly
    const revBeforeUntouched = hf.getChunk('chunk_0_0')?.revision ?? 0;
    const gradedChunks = adapter.gradeTerrainAlongRoad(hf, cliffRoad, { strength: 0.95 });
    assert(gradedChunks.length >= 1, 'Expected roadbed grading to modify overlapping chunks');
    assert(
      (hf.getChunk('chunk_0_0')?.revision ?? 0) === revBeforeUntouched,
      'Grading cliff road in chunk_1_1/chunk_2_1 must not alter untouched chunk_0_0',
    );
    const postGradeDiag = adapter.analyzePathEntity(
      {
        id: cliffRoad.id,
        name: cliffRoad.name,
        kind: 'road',
        style: cliffRoad.style,
        points: cliffRoad.points,
        closed: false,
        halfPad: cliffRoad.width * 0.5,
      },
      sampler,
      carved.waterMask,
      hf,
    );
    assert(
      postGradeDiag.maxSlopeDeg < cliffDiag!.maxSlopeDeg,
      `Grading should lower max slope (${postGradeDiag.maxSlopeDeg}° < ${cliffDiag!.maxSlopeDeg}°)`,
    );

    adapter.dispose();
  }

  // 4. ExclusionMask Comprehensive Spatial Queries & Presets
  {
    const preset = createWorldFromPreset({
      preset: 'single',
      name: 'ExclusionMask Test',
      width: 192,
      length: 192,
      seaLevel: 0,
      terrainResolution: 'balanced',
      chunkSize: 64,
      seed: 4812,
    });
    const proj = preset.project;

    const road: IslandRoad = {
      id: 'road-excl-1',
      name: 'Main Cobble Road',
      style: 'cobble',
      width: 3.0,
      curbs: true,
      points: [
        { x: -12, z: -2 },
        { x: 8, z: -2 },
      ],
    };
    const closedFence: IslandBarrier = {
      id: 'bar-excl-enclosure',
      name: 'Courtyard Wall',
      style: 'stone_wall',
      height: 1.8,
      spacing: 2.2,
      closed: true,
      points: [
        { x: -20, z: 10 },
        { x: -8, z: 10 },
        { x: -8, z: 22 },
        { x: -20, z: 22 },
      ],
    };
    const river: RiverDefinition = {
      id: 'river-excl-1',
      name: 'South Brook',
      layerId: WORLD_LAYER_IDS.WATER,
      points: [
        { x: 14, z: -16 },
        { x: 14, z: 16 },
      ],
      width: 3.5,
      depth: 1.4,
      bankWidth: 2.0,
      carveTerrain: true,
      waterLevelOffset: -0.1,
      flowSpeed: 1.0,
      seed: 333,
    };
    const lake: LakeDefinition = {
      id: 'lake-excl-1',
      name: 'Round Pond',
      layerId: WORLD_LAYER_IDS.WATER,
      boundary: Array.from({ length: 10 }, (_, i) => {
        const a = (i / 10) * Math.PI * 2;
        return { x: -22 + Math.cos(a) * 5, z: -18 + Math.sin(a) * 5 };
      }),
      waterLevel: 1.4,
      depth: 1.3,
      bankWidth: 2.0,
      kind: 'mountain',
      carveTerrain: true,
      seed: 444,
    };
    const house: WorldPlacement = {
      id: 'bldg-1',
      assetId: 'house-a',
      presetId: 'house-a',
      presetName: 'Timber Cabin',
      kind: 'building',
      layerId: WORLD_LAYER_IDS.BUILDINGS,
      position: { x: 24, y: 1.2, z: -12 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      footprintRadius: 3.0,
      locked: false,
      variantSeed: 12,
    };

    proj.roads = [road];
    proj.barriers = [closedFence];
    proj.water.rivers = [river];
    proj.water.lakes = [lake];
    proj.placements = [house];

    const hf = new HeightField(proj.settings);
    hf.populateFromIslands(proj.islands);
    const carved = carveWaterFeaturesIntoHeightField(hf, proj.water.rivers, proj.water.lakes);
    const sampler = new HeightFieldTerrainSampler(hf);

    const mask = new ExclusionMask(proj, {
      waterMask: carved.waterMask,
      terrainSampler: sampler,
    });

    assert(mask.getBlockReason(-2, -2, 'default') === 'road', 'Road centerline must be blocked (road)');
    assert(mask.getBlockReason(-14, 10, 'default') === 'barrier', 'Fence perimeter must be blocked (barrier)');
    assert(
      mask.getBlockReason(-14, 16, 'default') === 'closed-barrier',
      'Closed enclosure interior must be blocked under default rule',
    );
    assert(
      mask.isBlocked(-14, 16, 'foliage-edge-allowed') === false,
      'Closed garden enclosure interior should allow small foliage under foliage-edge-allowed',
    );
    assert(mask.getBlockReason(14, 0, 'default') === 'water', 'River center must be blocked (water)');
    assert(mask.getBlockReason(-22, -18, 'default') === 'water', 'Lake interior must be blocked (water)');
    assert(mask.getBlockReason(24, -12, 'default') === 'building', 'Building footprint must be blocked (building)');
    assert(mask.getBlockReason(-82, -82, 'default') === 'sea-floor', 'Deep ocean floor must be blocked (sea-floor)');
    assert(mask.isBlocked(2, 16, 'default') === false, 'Clear open meadow at (2, 16) must not be blocked');
  }

  // 5. WorldStore Infrastructure CRUD & Undo/Redo Parity
  {
    const world = createEmptyWorldProject({ name: 'Infra Undo World', width: 128, length: 128 });
    const store = new WorldStore({ initialProject: world, autosaveEnabled: false });
    const rId = store.allocateStableId('road');
    const bId = store.allocateStableId('barrier');

    store.addRoad({
      id: rId,
      name: 'Stone Road',
      style: 'stone',
      width: 3.0,
      curbs: true,
      points: [
        { x: -10, z: 0 },
        { x: 10, z: 0 },
      ],
    });
    store.updateRoad(rId, (prev) => ({ ...prev, style: 'boardwalk', width: 4.0 }));
    store.addBarrier({
      id: bId,
      name: 'Palisade',
      style: 'palisade',
      height: 1.8,
      spacing: 2.0,
      closed: false,
      points: [
        { x: -8, z: 6 },
        { x: 8, z: 6 },
      ],
    });
    assert(store.getProject().roads.length === 1 && store.getProject().roads[0].style === 'boardwalk', 'Road updated');
    assert(store.getProject().barriers.length === 1, 'Barrier added');

    store.undo(); // undo addBarrier
    assert(store.getProject().barriers.length === 0, 'Undo removed barrier');
    store.undo(); // undo updateRoad
    assert(store.getProject().roads[0].style === 'stone' && store.getProject().roads[0].width === 3.0, 'Undo restored road style');
    store.redo();
    assert(store.getProject().roads[0].style === 'boardwalk', 'Redo restored boardwalk style');
    store.deleteRoad(rId);
    assert(store.getProject().roads.length === 0, 'deleteRoad removed road');
    store.undo();
    assert(store.getProject().roads.length === 1, 'Undo restored deleted road');
  }

  const ms = (performance.now() - tStart).toFixed(2);
  console.log(`PHASE 7 ROADS & BARRIERS CHECK PASSED (${ms}ms)`);
}

run();
