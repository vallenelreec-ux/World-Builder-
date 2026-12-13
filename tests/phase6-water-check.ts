import { HeightField } from '../src/terrain/HeightField';
import {
  DEFAULT_SCULPT_BRUSH,
  SculptEngine,
} from '../src/terrain/SculptEngine';
import { DEFAULT_SCULPT_PROTECTION_OPTIONS } from '../src/terrain/SculptProtectionGuard';
import { TerrainChunkManager } from '../src/terrain/TerrainChunkManager';
import type { LakeDefinition, RiverDefinition } from '../src/types/world';
import { LakeBuilder } from '../src/water/LakeBuilder';
import {
  buildWaterMaskFromExistingHeightField,
  carveWaterFeaturesIntoHeightField,
  getAdaptiveRiverDimensions,
} from '../src/water/RiverCarver';
import { RiverMeshBuilder } from '../src/water/RiverMeshBuilder';
import { WORLD_LAYER_IDS } from '../src/world/WorldLayers';
import { createWorldFromPreset } from '../src/world/WorldPresets';
import { WorldStore } from '../src/world/WorldStore';

function assert(cond: unknown, msg: string): void {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function snapshotChunkArrays(hf: HeightField): Map<string, Float32Array> {
  const snap = new Map<string, Float32Array>();
  for (const chunk of hf.getAllChunks()) {
    snap.set(chunk.key, new Float32Array(chunk.heights));
  }
  return snap;
}

function maxDiffBetweenSnapshots(
  a: Map<string, Float32Array>,
  hf: HeightField,
): { maxDiff: number; mismatchKey: string | null } {
  let maxDiff = 0;
  let mismatchKey: string | null = null;
  for (const chunk of hf.getAllChunks()) {
    const arr = a.get(chunk.key);
    assert(arr && arr.length === chunk.heights.length, `Snapshot missing/mismatched for ${chunk.key}`);
    for (let i = 0; i < chunk.heights.length; i++) {
      const diff = Math.abs(arr![i] - chunk.heights[i]);
      if (diff > maxDiff) {
        maxDiff = diff;
        mismatchKey = chunk.key;
      }
    }
  }
  return { maxDiff, mismatchKey };
}

function makeTestRiver(overrides?: Partial<RiverDefinition>): RiverDefinition {
  return {
    id: 'river-test-1',
    name: 'Test Narrow Creek',
    layerId: WORLD_LAYER_IDS.WATER,
    points: [
      { x: -16, z: -8 },
      { x: -4, z: -2 },
      { x: 10, z: 4 },
      { x: 28, z: 12 },
    ],
    width: 1.8,
    depth: 1.25,
    bankWidth: 2.0,
    carveTerrain: true,
    waterLevelOffset: -0.1,
    flowSpeed: 1.1,
    seed: 101,
    ...overrides,
  };
}

function makeCirclePolygon(cx: number, cz: number, radius: number, segments = 12) {
  return Array.from({ length: segments }, (_, i) => {
    const a = (i / segments) * Math.PI * 2;
    return {
      x: Number((cx + Math.cos(a) * radius).toFixed(2)),
      z: Number((cz + Math.sin(a) * radius).toFixed(2)),
    };
  });
}

function run(): void {
  const tStart = performance.now();

  // 1. Resolution-adaptive river carving at BOTH Draft (2.0m) and Balanced (1.0m) resolutions
  for (const resolution of ['draft', 'balanced'] as const) {
    const preset = createWorldFromPreset({
      preset: 'single',
      name: `Water ${resolution}`,
      width: 192,
      length: 192,
      seaLevel: 0,
      terrainResolution: resolution,
      chunkSize: 64,
      seed: 4812,
    });
    const hf = new HeightField(preset.project.settings);
    hf.populateFromIslands(preset.project.islands);

    const river = makeTestRiver();
    const expectedDims = getAdaptiveRiverDimensions(river, hf.cellSize);
    assert(
      expectedDims.effectiveWidth >= hf.cellSize * 2.2 - 1e-6,
      `${resolution}: adaptive width ${expectedDims.effectiveWidth} < 2.2 * ${hf.cellSize}`,
    );

    const beforeCenterY = hf.getHeightAt(-4, -2);
    const report = carveWaterFeaturesIntoHeightField(hf, [river], []);
    assert(report.carvedVertexCount > 0, `${resolution}: expected carved vertices > 0`);
    assert(report.riverProfiles.length === 1, `${resolution}: expected 1 river profile`);

    const profile = report.riverProfiles[0];
    assert(profile.samples.length >= 10, `${resolution}: expected dense river samples`);

    // Monotonic non-increasing water surface downstream (zero upward water spikes)
    for (let i = 1; i < profile.samples.length; i++) {
      assert(
        profile.samples[i].waterSurfaceY <= profile.samples[i - 1].waterSurfaceY + 1e-6,
        `${resolution}: upward water jump at sample ${i}: ${profile.samples[i].waterSurfaceY} > ${profile.samples[i - 1].waterSurfaceY}`,
      );
    }

    const afterCenterY = hf.getHeightAt(-4, -2);
    assert(
      afterCenterY < beforeCenterY - 0.5,
      `${resolution}: river bed at (-4,-2) should carve deeper than ${beforeCenterY - 0.5}, got ${afterCenterY}`,
    );

    // WaterMaskSampler check: center is submerged, outer bank has wetness
    const centerSample = report.waterMask.sampleAt(-4, -2);
    assert(centerSample.insideWater && centerSample.kind === 'river', 'Center must be inside river mask');
    assert(centerSample.bankWetness === 1, 'River center bankWetness must be 1');

    const firstSample = profile.samples[1];
    const bankDist = profile.dimensions.effectiveHalfWidth + profile.dimensions.bankBlend * 0.45;
    const bankSample = report.waterMask.sampleAt(
      firstSample.x + firstSample.nx * bankDist,
      firstSample.z + firstSample.nz * bankDist,
    );
    assert(
      !bankSample.insideWater && bankSample.bankWetness > 0.05 && bankSample.bankWetness < 1,
      `Expected smooth bank wetness (0..1), got ${bankSample.bankWetness}`,
    );

    // RiverMeshBuilder strip check + TerrainChunkManager vertex coloring with waterMask
    const riverMeshes = new RiverMeshBuilder('summer');
    riverMeshes.sync(report.riverProfiles);
    assert(riverMeshes.getRiverMeshCount() === 1, `${resolution}: RiverMeshBuilder should generate 1 strip`);
    const mesh = riverMeshes.getRiverMesh(river.id);
    assert(mesh && mesh.geometry.attributes.position.count >= profile.samples.length * 2, 'River geometry populated');

    const chunkMgr = new TerrainChunkManager({
      heightField: hf,
      season: 'summer',
      waterMask: report.waterMask,
      enableTextures: false,
    });
    assert(chunkMgr.getChunkCount() === 9, 'Expected 3x3=9 chunks on 192x192 / 64 world');

    chunkMgr.dispose();
    riverMeshes.dispose();
  }

  // 2. Surface-only river mode (carveTerrain = false): zero terrain edits, mesh still renders
  {
    const preset = createWorldFromPreset({
      preset: 'single',
      name: 'Surface Only River',
      width: 128,
      length: 128,
      seaLevel: 0,
      terrainResolution: 'balanced',
      chunkSize: 64,
      seed: 4812,
    });
    const hf = new HeightField(preset.project.settings);
    hf.populateFromIslands(preset.project.islands);
    const snapBefore = snapshotChunkArrays(hf);

    const surfaceRiver = makeTestRiver({ id: 'river-surface-only', carveTerrain: false });
    const report = carveWaterFeaturesIntoHeightField(hf, [surfaceRiver], []);
    assert(report.carvedVertexCount === 0, `Surface-only river should carve 0 vertices, got ${report.carvedVertexCount}`);
    const diff = maxDiffBetweenSnapshots(snapBefore, hf);
    assert(diff.maxDiff === 0, `Surface-only river modified terrain: ${diff.maxDiff}`);

    const riverMeshes = new RiverMeshBuilder('spring');
    riverMeshes.sync(report.riverProfiles);
    assert(riverMeshes.getRiverMeshCount() === 1, 'Surface-only river must still emit RiverMesh');
    riverMeshes.dispose();
  }

  // 3. Mountain + Coastal Lakes + Binary Payload Save/Reload Round-Trip
  {
    const preset = createWorldFromPreset({
      preset: 'single',
      name: 'Lakes Persistence World',
      width: 192,
      length: 192,
      seaLevel: 0,
      terrainResolution: 'balanced',
      chunkSize: 64,
      seed: 4812,
    });
    const store = new WorldStore({ initialProject: preset.project, autosaveEnabled: false });

    const mountainLake: LakeDefinition = {
      id: 'lake-mountain-1',
      name: 'Alpine Caldera',
      layerId: WORLD_LAYER_IDS.WATER,
      boundary: makeCirclePolygon(-8, -6, 8),
      waterLevel: 2.2,
      depth: 1.6,
      bankWidth: 2.5,
      kind: 'mountain',
      carveTerrain: true,
      seed: 301,
    };
    const coastalLake: LakeDefinition = {
      id: 'lake-coastal-1',
      name: 'Eastern Lagoon',
      layerId: WORLD_LAYER_IDS.WATER,
      boundary: makeCirclePolygon(28, 8, 10),
      waterLevel: 0.1,
      depth: 1.4,
      bankWidth: 2.5,
      kind: 'coastal',
      carveTerrain: true,
      seed: 302,
    };

    const river = makeTestRiver();
    store.addRiver(river);
    store.addLake(mountainLake);
    store.addLake(coastalLake);

    const hf = new HeightField(store.getProject().settings);
    hf.populateFromIslands(store.getProject().islands);
    const carveReport = carveWaterFeaturesIntoHeightField(
      hf,
      store.getProject().water.rivers,
      store.getProject().water.lakes,
    );
    assert(carveReport.carvedVertexCount > 0, 'Lakes & river should carve terrain');

    const mountainCenterH = hf.getHeightAt(-8, -6);
    assert(
      mountainCenterH <= mountainLake.waterLevel - mountainLake.depth + 0.2,
      `Mountain lake basin floor should sit near ${mountainLake.waterLevel - mountainLake.depth}, got ${mountainCenterH}`,
    );

    const exported = hf.exportChunkBuffers();
    store.syncTerrainChunkBuffers(exported.buffers, exported.docs, false);
    const payload = store.toBinaryPayload();

    // Reconstruct in fresh store & fresh HeightField as on project reload
    const reloadedStore = new WorldStore({ autosaveEnabled: false });
    reloadedStore.setActiveProject(payload.project, payload.chunkBuffers);
    const reloadedProj = reloadedStore.getProject();
    assert(reloadedProj.water.lakes.length === 2, 'Reloaded project must retain 2 lakes');
    assert(reloadedProj.water.lakes[0].kind === 'mountain' && reloadedProj.water.lakes[0].waterLevel === 2.2, 'Mountain lake metadata preserved');
    assert(reloadedProj.water.lakes[1].kind === 'coastal' && reloadedProj.water.lakes[1].waterLevel === 0.1, 'Coastal lake metadata preserved');

    const reloadedHf = new HeightField(reloadedProj.settings);
    const loadedOk = reloadedHf.loadFromChunkBuffers(reloadedStore.getChunkBuffers(), reloadedProj.terrain.chunks);
    assert(loadedOk, 'Chunk buffers should load into reloaded HeightField');
    assert(
      Math.abs(reloadedHf.getHeightAt(-8, -6) - mountainCenterH) < 1e-5,
      'Carved lake elevation must match exact saved binary payload',
    );

    const reconstructed = buildWaterMaskFromExistingHeightField(
      reloadedHf,
      reloadedProj.water.rivers,
      reloadedProj.water.lakes,
    );
    assert(reconstructed.waterMask.sampleAt(-8, -6).kind === 'lake', 'Reloaded WaterMask recognizes mountain lake');
    assert(reconstructed.waterMask.sampleAt(10, 4).kind === 'river', 'Reloaded WaterMask recognizes river');

    const lakeBuilder = new LakeBuilder('summer');
    lakeBuilder.sync(reloadedProj.water.lakes);
    assert(lakeBuilder.getLakeMeshCount() === 2, 'LakeBuilder should generate 2 lake meshes');
    const mtnMesh = lakeBuilder.getLakeMesh('lake-mountain-1');
    const cstMesh = lakeBuilder.getLakeMesh('lake-coastal-1');
    assert(
      mtnMesh && mtnMesh.position.y === 0 && Math.abs(mtnMesh.geometry.attributes.position.getY(0) - 2.2) < 1e-4,
      'Mountain lake water level at 2.2m',
    );
    assert(cstMesh && Math.abs(cstMesh.geometry.attributes.position.getY(0) - 0.1) < 1e-4, 'Coastal lake water level at 0.1m');
    lakeBuilder.dispose();
  }

  // 4. Mutual protection with Phase 5 SculptEngine (protectWaterCorridors: true vs false) + Undo/Redo
  {
    const preset = createWorldFromPreset({
      preset: 'single',
      name: 'Sculpt Water Guard Test',
      width: 192,
      length: 192,
      seaLevel: 0,
      terrainResolution: 'balanced',
      chunkSize: 64,
      seed: 4812,
    });
    const store = new WorldStore({ initialProject: preset.project, autosaveEnabled: false });
    const river = makeTestRiver({ width: 3.2 });
    const lake: LakeDefinition = {
      id: 'lake-guard-1',
      name: 'Protected Pond',
      layerId: WORLD_LAYER_IDS.WATER,
      boundary: makeCirclePolygon(-12, 10, 6.5),
      waterLevel: 1.5,
      depth: 1.2,
      bankWidth: 2.0,
      kind: 'mountain',
      carveTerrain: true,
      seed: 404,
    };

    const hf = new HeightField(store.getProject().settings);
    hf.populateFromIslands(store.getProject().islands);
    const beforeWaterSnap = snapshotChunkArrays(hf);

    store.addRiver(river);
    store.addLake(lake);
    carveWaterFeaturesIntoHeightField(hf, store.getProject().water.rivers, store.getProject().water.lakes);

    const lockedPoints: Array<{ x: number; z: number; h: number }> = [
      { x: -4, z: -2, h: hf.getHeightAt(-4, -2) },
      { x: 10, z: 4, h: hf.getHeightAt(10, 4) },
      { x: -12, z: 10, h: hf.getHeightAt(-12, 10) },
    ];

    const engine = new SculptEngine();
    engine.getGuard().syncWorld(store.getProject());

    const mountainBrush = { ...DEFAULT_SCULPT_BRUSH, tool: 'mountain-stamp' as const, radius: 14, strength: 0.9 };
    engine.beginStroke(store.getProject(), hf, -4, -2, mountainBrush, DEFAULT_SCULPT_PROTECTION_OPTIONS);
    engine.applyDab(store.getProject(), hf, -4, -2, 1);
    engine.applyDab(store.getProject(), hf, -12, 10, 1);
    const strokeRes = engine.commitStroke(hf, {
      allocateId: (p) => store.allocateStableId(p),
      getProject: () => store.getProject(),
      setProject: (next) => store.replaceProjectFromCommand(next),
    });
    assert(strokeRes && strokeRes.protection.reasons['water-corridor']! > 0, 'Water corridor lock must block vertices');

    for (const lp of lockedPoints) {
      assert(
        Math.abs(hf.getHeightAt(lp.x, lp.z) - lp.h) < 1e-5,
        `Water point (${lp.x}, ${lp.z}) should remain 0.000m untouched while protected`,
      );
    }

    // Unlock water corridors -> sculpt should now alter the river center
    engine.beginStroke(store.getProject(), hf, -4, -2, mountainBrush, {
      ...DEFAULT_SCULPT_PROTECTION_OPTIONS,
      protectWaterCorridors: false,
    });
    engine.applyDab(store.getProject(), hf, -4, -2, 1);
    const unlockedCommit = engine.commitStroke(hf, {
      allocateId: (p) => store.allocateStableId(p),
      getProject: () => store.getProject(),
      setProject: (next) => store.replaceProjectFromCommand(next),
    });
    assert(unlockedCommit, 'Unlocked sculpt should succeed');
    store.executeCommand(unlockedCommit!.command);
    assert(
      hf.getHeightAt(-4, -2) > lockedPoints[0].h + 0.5,
      'Disabling protectWaterCorridors must allow sculpting river bed',
    );

    // Undo sculpt + lake + river cleanly restores baseline
    store.undo(); // undo sculpt
    assert(Math.abs(hf.getHeightAt(-4, -2) - lockedPoints[0].h) < 1e-5, 'Undo sculpt restores carved river bed');
    store.undo(); // undo addLake
    store.undo(); // undo addRiver
    assert(store.getProject().water.rivers.length === 0 && store.getProject().water.lakes.length === 0, 'Undo removes river & lake');
    engine.getNonDestructiveLayer().repopulateBasePreservingManualEdits(hf, store.getProject().islands, true);
    const restoredDiff = maxDiffBetweenSnapshots(beforeWaterSnap, hf);
    assert(restoredDiff.maxDiff < 1e-5, `Undoing all water features should restore baseline, got ${restoredDiff.maxDiff}`);
  }

  const ms = (performance.now() - tStart).toFixed(2);
  console.log(`PHASE 6 WATER CHECK PASSED (${ms}ms)`);
}

run();
