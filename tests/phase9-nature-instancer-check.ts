import * as THREE from 'three';
import {
  MemoryWorldProjectBackend,
  WorldProjectStorage,
} from '../src/core/WorldProjectStorage';
import { ResourceManager } from '../src/core/ResourceManager';
import { DEFAULT_ISLAND_OPTIMIZATION } from '../src/core/IslandStorage';
import { ChunkInstancer } from '../src/engine/ChunkInstancer';
import { generateIslandBiomeScatter } from '../src/engine/IslandScatter';
import { BUILTIN_OBJECT_TEMPLATES } from '../src/engine/ProceduralObjectTemplates';
import { createBiomeDefinition } from '../src/biomes/BiomeEngine';
import { DEFAULT_NATURE_BRUSH, NaturePainter } from '../src/nature/NaturePainter';
import { STARTER_NATURE_CATALOG } from '../src/nature/VegetationCluster';
import { ObjectTransformController } from '../src/scene/ObjectTransformController';
import { HeightField } from '../src/terrain/HeightField';
import { HeightFieldTerrainSampler } from '../src/terrain/TerrainSampler';
import { carveWaterFeaturesIntoHeightField } from '../src/water/RiverCarver';
import { ExclusionMask } from '../src/world/ExclusionMask';
import { createWorldFromPreset } from '../src/world/WorldPresets';
import { WORLD_LAYER_IDS } from '../src/world/WorldLayers';
import { WorldStore } from '../src/world/WorldStore';
import type { WorldPlacement } from '../src/types/world';

function assert(cond: unknown, msg: string): void {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function runPhase9Checks(): Promise<void> {
  const t0 = performance.now();

  const backend = new MemoryWorldProjectBackend();
  const storage = new WorldProjectStorage(backend);
  const { project } = createWorldFromPreset({
    preset: 'single',
    name: 'Phase 9 Nature & Instancer Check',
    width: 256,
    length: 256,
    seaLevel: 0,
    terrainResolution: 'balanced',
    chunkSize: 64,
    seed: 9090,
  });

  const store = new WorldStore({
    initialProject: project,
    storage,
    autosaveEnabled: false,
  });

  // Add biomes + river + lake + road + closed barrier + building footprint for comprehensive checks
  const forestBiome = createBiomeDefinition({
    id: store.allocateStableId('biome'),
    name: 'West Forest',
    preset: 'forest',
    islandId: project.islands[0]?.id,
    seed: 111,
    boundary: [
      { x: -60, z: -60 },
      { x: 0, z: -60 },
      { x: 0, z: 60 },
      { x: -60, z: 60 },
    ],
  });
  const volcanicBiome = createBiomeDefinition({
    id: store.allocateStableId('biome'),
    name: 'East Volcanic',
    preset: 'volcanic',
    islandId: project.islands[0]?.id,
    seed: 222,
    boundary: [
      { x: 0, z: -60 },
      { x: 60, z: -60 },
      { x: 60, z: 60 },
      { x: 0, z: 60 },
    ],
  });
  store.replaceBiomes([forestBiome, volcanicBiome], 'Add biomes');

  store.addRiver({
    id: store.allocateStableId('river'),
    name: 'Central Creek',
    layerId: WORLD_LAYER_IDS.WATER,
    points: [
      { x: -32, z: -24 },
      { x: -8, z: -12 },
      { x: 18, z: -6 },
    ],
    width: 4.5,
    depth: 1.4,
    bankWidth: 2.5,
    carveTerrain: true,
    waterLevelOffset: -0.15,
    flowSpeed: 1.0,
    seed: 303,
  });

  store.addLake({
    id: store.allocateStableId('lake'),
    name: 'North Pond',
    layerId: WORLD_LAYER_IDS.WATER,
    boundary: [
      { x: 10, z: 12 },
      { x: 24, z: 12 },
      { x: 24, z: 26 },
      { x: 10, z: 26 },
    ],
    waterLevel: 0.4,
    depth: 1.5,
    bankWidth: 2.5,
    kind: 'mountain',
    carveTerrain: true,
    seed: 404,
  });

  store.replaceInfrastructure(
    [
      {
        id: store.allocateStableId('road'),
        name: 'King Road',
        style: 'cobble',
        width: 4.0,
        curbs: true,
        points: [
          { x: -35, z: 0 },
          { x: 0, z: 0 },
          { x: 35, z: 0 },
        ],
      },
    ],
    [
      {
        id: store.allocateStableId('barrier'),
        name: 'Keep Enclosure',
        style: 'stone_wall',
        height: 1.6,
        spacing: 2.2,
        closed: true,
        points: [
          { x: -24, z: 14 },
          { x: -10, z: 14 },
          { x: -10, z: 28 },
          { x: -24, z: 28 },
        ],
      },
    ],
    'Add road and closed barrier',
  );

  // Build heightfield + water carve + exclusion mask
  const curProj = store.getProject();
  const hf = new HeightField(curProj.settings);
  hf.populateFromIslands(curProj.islands);
  const waterRes = carveWaterFeaturesIntoHeightField(hf, curProj.water.rivers, curProj.water.lakes);
  const waterMask = waterRes.waterMask;
  const sampler = new HeightFieldTerrainSampler(hf);

  // ------------------------------------------------------------------
  // CHECK 1: ObjectTransformController & Built-in Buildings/Props
  // ------------------------------------------------------------------
  const objCtrl = new ObjectTransformController();
  const cabinSpec = BUILTIN_OBJECT_TEMPLATES.find((t) => t.id === 'builtin-cabin')!;
  const crateSpec = BUILTIN_OBJECT_TEMPLATES.find((t) => t.id === 'builtin-crate')!;

  const cabin = objCtrl.createPlacementFromTemplate({
    spec: cabinSpec,
    x: -16,
    z: -10,
    sampler,
    project: store.getProject(),
    allocateId: (p) => store.allocateStableId(p),
  });
  assert(cabin.kind === 'building' && (cabin.footprintRadius ?? 0) >= 3.0, 'Cabin should have building footprint');

  const crate = objCtrl.createPlacementFromTemplate({
    spec: crateSpec,
    x: -11,
    z: -10,
    sampler,
    project: store.getProject(),
    allocateId: (p) => store.allocateStableId(p),
  });
  assert(crate.kind === 'prop', 'Crate should be static prop kind');

  // Test Group snap / align / duplicate / rotate
  objCtrl.setSettings({ snapGrid: true, gridStep: 2.0, snapAngle: true, angleStepDeg: 45 });
  const snapped = objCtrl.snapXZ(3.1, -4.9);
  assert(snapped.x === 4 && snapped.z === -4, `Expected snapXZ(3.1, -4.9) -> (4, -4), got (${snapped.x}, ${snapped.z})`);

  store.addPlacements([cabin, crate], 'Add cabin and crate');
  const dupRes = objCtrl.duplicateSelected({
    project: store.getProject(),
    targetIds: [crate.id],
    sampler,
    allocateId: (p) => store.allocateStableId(p),
  });
  assert(dupRes.createdIds.length === 1, 'Expected 1 duplicated prop');
  const rotatedPlacements = objCtrl.transformPlacements({
    project: { ...store.getProject(), placements: dupRes.nextPlacements },
    targetIds: [cabin.id, dupRes.createdIds[0]],
    sampler,
    delta: { yawRad: Math.PI / 4 },
  });
  store.replacePlacements(rotatedPlacements, 'Add duplicate & group rotate');

  // ------------------------------------------------------------------
  // CHECK 2: Pure-Data NaturePainter + ExclusionMask + IslandScatter
  // ------------------------------------------------------------------
  const exclusionMask = new ExclusionMask(store.getProject(), {
    waterMask,
    terrainSampler: sampler,
  });

  // Scatter nature across the world
  const scatterReport = NaturePainter.scatterWorldArea({
    project: store.getProject(),
    savedPresets: [],
    sampler,
    exclusionMask,
    allocateId: (p) => store.allocateStableId(p),
    seed: 7771,
    density: 'lush',
    exclusionRule: 'default',
    respectBiomes: true,
    maxAdditions: 320,
  });
  assert(scatterReport.added.length >= 20, `Expected scattered nature additions, got ${scatterReport.added.length}`);

  // Paint directly on top of road, closed barrier interior, lake, river, sea floor, and cabin footprint
  const hazardCenters = [
    { x: 0, z: 0, label: 'road center' },
    { x: -17, z: 21, label: 'closed barrier interior' },
    { x: 17, z: 19, label: 'lake interior' },
    { x: -8, z: -12, label: 'river channel' },
    { x: -16, z: -10, label: 'cabin footprint' },
    { x: -115, z: -115, label: 'deep sea floor' },
  ];
  for (let i = 0; i < hazardCenters.length; i++) {
    const hc = hazardCenters[i];
    const strokeRep = NaturePainter.paintStroke({
      project: store.getProject(),
      centerX: hc.x,
      centerZ: hc.z,
      brush: { ...DEFAULT_NATURE_BRUSH, radius: 3.5, density: 95, clusterUnderstory: true },
      savedPresets: [],
      sampler,
      exclusionMask,
      allocateId: (p) => store.allocateStableId(p),
      strokeCounter: i + 1,
    });
    for (const item of strokeRep.added) {
      const check = exclusionMask.evaluateAt(item.position.x, item.position.z, { rule: 'default', radius: 0.32 });
      assert(!check.blocked, `Painted nature slipped into ${hc.label}: ${check.reason} at (${item.position.x}, ${item.position.z})`);
    }
  }

  for (const item of scatterReport.added) {
    const ex = exclusionMask.evaluateAt(item.position.x, item.position.z, { rule: 'default', radius: 0.32 });
    assert(!ex.blocked, `Scattered nature violated exclusion mask (${ex.reason}) at (${item.position.x}, ${item.position.z})`);
  }

  // Test locked layer protection on erase & replace
  store.addPlacements(scatterReport.added, 'Add scattered nature');
  store.setLayerState(WORLD_LAYER_IDS.TREES_VEGETATION, { locked: true });
  const lockedErase = NaturePainter.eraseInRadius({
    project: store.getProject(),
    centerX: scatterReport.added[0].position.x,
    centerZ: scatterReport.added[0].position.z,
    radius: 40,
  });
  assert(
    lockedErase.report.skippedByLockedLayer > 0,
    'Locked Trees/Vegetation layer must prevent eraseInRadius from deleting trees/vegetation',
  );
  store.setLayerState(WORLD_LAYER_IDS.TREES_VEGETATION, { locked: false });

  // Test replaceInRadius on first scattered item
  const sampleNature = scatterReport.added[0];
  const replaceTarget = STARTER_NATURE_CATALOG.find((c) => c.id !== sampleNature.presetId)!;
  const replaceRes = NaturePainter.replaceInRadius({
    project: store.getProject(),
    centerX: sampleNature.position.x,
    centerZ: sampleNature.position.z,
    brush: { ...DEFAULT_NATURE_BRUSH, radius: 6, presetId: replaceTarget.id },
    savedPresets: [],
    sampler,
    exclusionMask,
  });
  assert(replaceRes.report.replacedCount >= 1, 'Expected replaceInRadius to replace nearby nature');

  // Test upgraded V7 IslandScatter with exclusionMask
  const v7Scatter = generateIslandBiomeScatter({
    config: {
      shape: 'meadow',
      seed: 100,
      radius: 42,
      season: 'summer',
    },
    presets: STARTER_NATURE_CATALOG.slice(0, 4).map((c) => ({
      id: c.id,
      name: c.name,
      savedAt: '2026-01-01T00:00:00.000Z',
      preset: c.preset,
    })),
    density: 'medium',
    scatterSeed: 1234,
    existingPlacements: [],
    getHeightAt: (x, z) => sampler.getHeightAt(x, z),
    getSlopeAt: (x, z) => sampler.getSlopeAt(x, z),
    exclusionMask,
    exclusionRule: 'default',
    allocateId: (p) => store.allocateStableId(p),
  });
  for (const pl of v7Scatter) {
    const check = exclusionMask.evaluateAt(pl.x, pl.z, { rule: 'default', radius: 0.35 });
    assert(!check.blocked, `Upgraded IslandScatter placed item inside exclusion zone: ${check.reason}`);
  }

  // ------------------------------------------------------------------
  // CHECK 3: 1,500-Asset ChunkInstancer Batching, LOD & Capacity
  // ------------------------------------------------------------------
  const rm = new ResourceManager();
  const instancer = new ChunkInstancer({
    materials: null,
    resources: rm,
    optimization: DEFAULT_ISLAND_OPTIMIZATION,
    chunkSize: 64,
  });

  const starterPresets = STARTER_NATURE_CATALOG.slice(0, 4);
  const benchPlacements: WorldPlacement[] = [];
  for (let i = 0; i < 1500; i++) {
    const cat = starterPresets[i % starterPresets.length];
    const gx = ((i % 40) - 20) * 5.2;
    const gz = (Math.floor(i / 40) - 18.5) * 5.2;
    benchPlacements.push({
      id: store.allocateStableId('bench'),
      assetId: cat.id,
      presetId: cat.id,
      presetName: cat.name,
      preset: JSON.parse(JSON.stringify(cat.preset)),
      layerId: WORLD_LAYER_IDS.TREES_VEGETATION,
      kind: 'nature',
      position: { x: gx, y: 1.5, z: gz },
      rotation: { x: 0, y: (i % 8) * 0.4, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      variantSeed: cat.preset.seed,
    });
  }

  instancer.syncPlacements(benchPlacements);
  const stats1500 = instancer.getStats();
  assert(stats1500.totalPlacements === 1500, `Expected 1500 placements, got ${stats1500.totalPlacements}`);
  assert(stats1500.batchedPlacements === 1500, `Expected all 1500 batched, got ${stats1500.batchedPlacements}`);
  assert(
    stats1500.batchedDrawCalls < stats1500.estimatedSingleDrawCalls * 0.2,
    `Expected massive draw-call reduction (${stats1500.batchedDrawCalls} vs ${stats1500.estimatedSingleDrawCalls})`,
  );
  assert(instancer.verifyInvariants().length === 0, 'Invariant violations after 1500-asset batch build');

  for (const batch of instancer.getBatches()) {
    assert(batch.capacity >= batch.mesh.count, 'Batch capacity must >= mesh.count');
    assert(batch.slotToPlacement.length === batch.mesh.count, 'slotToPlacement length mismatch');
  }

  // Test dynamic LOD + distance culling
  const lodShifts = instancer.updateLodForCamera(new THREE.Vector3(0, 20, 0));
  const cullRes = instancer.stepDistanceCulling(new THREE.Vector3(0, 20, 0));
  assert(cullRes.visibleObjects > 0, 'Distance culling should keep nearby chunk objects visible');
  assert(lodShifts >= 0 && instancer.verifyInvariants().length === 0, 'Invariant violations after camera LOD switch');

  // ------------------------------------------------------------------
  // CHECK 4: Swap-Remove + Detach-on-Edit + Undo/Redo Stress Test
  // ------------------------------------------------------------------
  store.replacePlacements(benchPlacements.slice(0, 200), 'Set 200 baseline nature');
  instancer.syncPlacements(store.getProject().placements, {
    layers: store.getProject().layers,
  });
  assert(instancer.verifyInvariants().length === 0, 'Invariants violated after slicing to 200');

  // Step A: 200 incremental additions (grows batch capacity >= 1.5x dynamically)
  const extra200: WorldPlacement[] = [];
  for (let i = 0; i < 200; i++) {
    const cat = starterPresets[i % starterPresets.length];
    extra200.push({
      id: store.allocateStableId('add'),
      assetId: cat.id,
      presetId: cat.id,
      presetName: cat.name,
      preset: JSON.parse(JSON.stringify(cat.preset)),
      layerId: WORLD_LAYER_IDS.TREES_VEGETATION,
      kind: 'nature',
      position: { x: 10 + (i % 10) * 1.8, y: 1.5, z: 10 + Math.floor(i / 10) * 1.8 },
      rotation: { x: 0, y: 0.2, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      variantSeed: cat.preset.seed,
    });
  }
  store.addPlacements(extra200, 'Add 200 incremental placements');
  for (const p of extra200) {
    instancer.upsertPlacement(p);
  }
  assert(instancer.getStats().totalPlacements === 400, 'Expected 400 placements after +200 additions');
  assert(instancer.verifyInvariants().length === 0, 'Invariants violated after 200 additions');

  // Step B: 30 Detach -> Move across chunk boundary -> Reattach cycles
  const currentList = store.getProject().placements;
  const detachTargets = currentList.slice(0, 30);
  const detachedMoved: WorldPlacement[] = [];
  for (let i = 0; i < detachTargets.length; i++) {
    const target = detachTargets[i];
    const node = instancer.detachPlacement(target.id);
    assert(node !== null && instancer.isDetached(target.id), `Failed to detach ${target.id}`);
    assert(instancer.verifyInvariants().length === 0, 'Invariants violated while detached');

    const moved: WorldPlacement = {
      ...target,
      position: {
        x: target.position.x + 70, // shift into a different 64m chunk
        y: target.position.y + 0.5,
        z: target.position.z - 68,
      },
    };
    instancer.updateDetachedPreviewTransform(target.id, { position: moved.position });
    const reattached = instancer.reattachPlacement(target.id, moved);
    assert(reattached && !instancer.isDetached(target.id), `Failed to reattach ${target.id}`);
    detachedMoved.push(moved);
  }
  const movedMap = new Map(detachedMoved.map((p) => [p.id, p]));
  store.replacePlacements(
    store.getProject().placements.map((p) => movedMap.get(p.id) ?? p),
    'Move 30 detached placements across chunks',
  );
  assert(instancer.verifyInvariants().length === 0, 'Invariants violated after 30 detach/move/reattach cycles');

  // Step C: 50 Swap-Remove deletions
  const deleteIds = store.getProject().placements.slice(40, 90).map((p) => p.id);
  for (const id of deleteIds) {
    assert(instancer.removePlacement(id), `Failed to swap-remove ${id}`);
  }
  store.deletePlacementsById(deleteIds, 'Delete 50 batched placements');
  assert(instancer.getStats().totalPlacements === 350, `Expected 350 placements after 50 deletes, got ${instancer.getStats().totalPlacements}`);
  assert(instancer.verifyInvariants().length === 0, 'Invariants violated after 50 Swap-Remove deletions');

  // Step D: Undo/Redo logical sync + ensure zero instanceIndex/Object3D in CommandHistory
  store.undo(); // revert 50 deletes -> 400
  instancer.syncPlacements(store.getProject().placements, { layers: store.getProject().layers });
  assert(instancer.getStats().totalPlacements === 400, 'Expected 400 placements after undo delete');
  assert(instancer.verifyInvariants().length === 0, 'Invariants violated after undo delete');

  store.undo(); // revert 30 moves
  instancer.syncPlacements(store.getProject().placements, { layers: store.getProject().layers });
  assert(instancer.verifyInvariants().length === 0, 'Invariants violated after undo move');

  store.redo(); // reapply 30 moves
  store.redo(); // reapply 50 deletes -> 350
  instancer.syncPlacements(store.getProject().placements, { layers: store.getProject().layers });
  assert(instancer.getStats().totalPlacements === 350, 'Expected 350 placements after redo');
  assert(instancer.verifyInvariants().length === 0, 'Invariants violated after redo');

  const histJson = JSON.stringify(store.getHistorySnapshot());
  assert(!histJson.includes('instanceIndex'), 'CommandHistory must never store fragile instanceIndex');
  const projJson = JSON.stringify(store.getProject());
  assert(!projJson.includes('isObject3D') && !projJson.includes('BufferGeometry'), 'WorldProject must never contain Three.js scene objects');

  // ------------------------------------------------------------------
  // CHECK 5: Routing Buildings vs Static Props + Save/Load Rebuild
  // ------------------------------------------------------------------
  store.addPlacements([cabin, crate], 'Add building and static prop to persisted world');
  await store.saveProjectNow();

  const reloaded = await storage.loadProject(store.getProject().metadata.id);
  assert(reloaded !== null, 'Expected WorldProjectStorage save -> load round-trip');
  const rebuiltInstancer = new ChunkInstancer({
    materials: null,
    resources: rm,
    optimization: DEFAULT_ISLAND_OPTIMIZATION,
    chunkSize: reloaded!.project.settings.chunkSize,
  });
  rebuiltInstancer.syncPlacements(reloaded!.project.placements, {
    layers: reloaded!.project.layers,
  });
  const rebuiltStats = rebuiltInstancer.getStats();
  assert(
    rebuiltStats.individualPlacements >= 1 && rebuiltStats.batchedPlacements >= 351,
    `Expected cabin routed to individual (${rebuiltStats.individualPlacements}) & static crate + nature batched (${rebuiltStats.batchedPlacements})`,
  );
  assert(rebuiltInstancer.verifyInvariants().length === 0, 'Invariants violated after storage reload rebuild');

  instancer.dispose();
  rebuiltInstancer.dispose();
  rm.disposeAll();

  const elapsedMs = Math.round(performance.now() - t0);
  console.log(
    `PASS: Phase 9 Nature Painter, ChunkInstancer & World Objects verified (${elapsedMs}ms) — 1500-asset draw calls: ${stats1500.batchedDrawCalls} vs ${stats1500.estimatedSingleDrawCalls} single (${stats1500.chunkCount} chunks, ${stats1500.batchCount} batches), stress final count: ${rebuiltStats.totalPlacements}, invariant violations: 0`,
  );
}

void runPhase9Checks().catch((err) => {
  console.error(err);
  process.exit(1);
});
