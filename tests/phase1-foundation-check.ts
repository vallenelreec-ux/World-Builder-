import {
  MemoryWorldProjectBackend,
  WorldProjectStorage,
} from '../src/core/WorldProjectStorage';
import { createStableId, createStableIdSequence } from '../src/core/SeededRandom';
import {
  migrateV7LayoutToWorldProject,
  migrateV7SavedIslandEntryToWorldProject,
} from '../src/core/migrateV7ToV8';
import { WORLD_PROJECT_FORMAT } from '../src/types/world';
import { WORLD_LAYER_IDS, isLayerLocked, isLayerVisible } from '../src/world/WorldLayers';
import { WorldStore, createEmptyWorldProject } from '../src/world/WorldStore';
import { V7_BASELINE_SAMPLE } from './fixtures/v7-baseline-sample';

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`Phase 1 assertion failed: ${msg}`);
}

async function runPhase1Checks(): Promise<void> {
  const startAll = performance.now();

  // 1. Deterministic Stable ID check (no Date.now dependency)
  const idA1 = createStableId('isl', 1, 4812);
  const idA2 = createStableId('isl', 1, 4812);
  const idB1 = createStableId('isl', 2, 4812);
  assert(idA1 === idA2, 'createStableId must be strictly deterministic');
  assert(idA1 !== idB1, 'createStableId counter must produce unique IDs');
  const seq = createStableIdSequence(9901, 1);
  assert(seq.next('pl') !== seq.next('pl'), 'StableIdSequence must advance deterministically');

  // 2. Large (> 5 MB) WorldProject Binary Chunk Storage & Reopen Parity
  const backend = new MemoryWorldProjectBackend();
  const storage = new WorldProjectStorage(backend);
  const store = new WorldStore({
    initialProject: createEmptyWorldProject({
      name: 'Large World >5MB Test',
      width: 1000,
      length: 200,
      seaLevel: 0,
      seed: 7741,
      terrainResolution: 'balanced',
      chunkSize: 64,
    }),
    storage,
    autosaveEnabled: false,
  });

  // 16 chunks * 100,000 float32 values * 4 bytes = 6,400,000 bytes (> 5 MB localStorage limit)
  const chunkCount = 16;
  const floatsPerChunk = 100_000;
  let totalBinaryBytes = 0;
  for (let i = 0; i < chunkCount; i++) {
    const arr = new Float32Array(floatsPerChunk);
    for (let k = 0; k < floatsPerChunk; k += 250) {
      arr[k] = Number((Math.sin(i + k * 0.01) * 12.5).toFixed(4));
    }
    arr[floatsPerChunk - 1] = i + 0.75;
    store.setChunkFloat32(`chunk_${i}_0`, arr, {
      cx: i,
      cz: 0,
      cols: 250,
      rows: 400,
    });
    totalBinaryBytes += arr.byteLength;
  }
  assert(
    totalBinaryBytes > 5 * 1024 * 1024,
    `Expected > 5MB payload, got ${totalBinaryBytes} bytes`,
  );

  const projectId = store.getProject().metadata.id;
  const tSave0 = performance.now();
  await store.saveProjectNow();
  const tSave1 = performance.now();

  const reopenStore = new WorldStore({ storage, autosaveEnabled: false });
  const tLoad0 = performance.now();
  const loadedOk = await reopenStore.loadProject(projectId);
  const tLoad1 = performance.now();
  assert(loadedOk, 'Failed to reload >5MB project from storage');

  const reloadedProject = reopenStore.getProject();
  assert(reloadedProject.format === WORLD_PROJECT_FORMAT, 'Unexpected WorldProject format');
  assert(reloadedProject.settings.width === 1000 && reloadedProject.settings.length === 200, 'World dimensions mismatch');
  assert(reloadedProject.terrain.chunks.length === chunkCount, 'Terrain chunk metadata count mismatch');

  let verifiedBytes = 0;
  for (let i = 0; i < chunkCount; i++) {
    const reloadedArr = reopenStore.getChunkFloat32(`chunk_${i}_0`);
    assert(reloadedArr !== null && reloadedArr.length === floatsPerChunk, `Missing chunk_${i}_0 after reload`);
    if (reloadedArr) {
      verifiedBytes += reloadedArr.byteLength;
      assert(reloadedArr[floatsPerChunk - 1] === i + 0.75, `Binary tail mismatch on chunk_${i}_0`);
      const expectedFirst = Number((Math.sin(i) * 12.5).toFixed(4));
      assert(Math.abs(reloadedArr[0] - expectedFirst) < 1e-4, `Binary sample mismatch on chunk_${i}_0`);
    }
  }
  assert(verifiedBytes === totalBinaryBytes, 'Reloaded total binary bytes mismatch');

  // 3. Fault-Injection Atomic Rollback & Autosave Recovery Isolation
  reopenStore.setLayerState(WORLD_LAYER_IDS.MOUNTAINS_SCULPT, { name: 'Should Not Commit' });
  let injectedErrorCaught = false;
  try {
    await reopenStore.saveProjectNow({
      beforeCommitPut: () => {
        throw new Error('Injected fault before commit');
      },
    });
  } catch {
    injectedErrorCaught = true;
  }
  assert(injectedErrorCaught, 'Fault hook should reject saveProjectNow');
  assert(reopenStore.getSaveStatus().state === 'error', 'SaveStatus must reflect error state');

  const recoveryCheckStore = new WorldStore({ storage, autosaveEnabled: false });
  const recoveredCommitted = await recoveryCheckStore.loadProject(projectId);
  assert(recoveredCommitted, 'Last valid committed snapshot must survive injected commit failure');
  const survivingLayer = recoveryCheckStore
    .getProject()
    .layers.find((l) => l.id === WORLD_LAYER_IDS.MOUNTAINS_SCULPT);
  assert(
    survivingLayer?.name === 'Mountains & Sculpt',
    `Faulty write corrupted committed layer name: ${survivingLayer?.name}`,
  );

  // Recovery draft slot test (saved to recovery without touching committed project)
  recoveryCheckStore.setLayerState(WORLD_LAYER_IDS.ROADS, { locked: true });
  await storage.saveRecovery(recoveryCheckStore.toBinaryPayload());
  const listWithRec = await storage.listProjects();
  assert(listWithRec.some((s) => s.id === projectId && s.hasRecovery), 'Summary must advertise pending recovery');
  const cleanStore = new WorldStore({ storage, autosaveEnabled: false });
  await cleanStore.loadProject(projectId);
  assert(
    !isLayerLocked(cleanStore.getProject().layers, WORLD_LAYER_IDS.ROADS),
    'Recovery draft must NOT overwrite committed project',
  );
  const restored = await cleanStore.restoreRecovery(projectId);
  assert(restored && isLayerLocked(cleanStore.getProject().layers, WORLD_LAYER_IDS.ROADS), 'Restore recovery failed');

  // 4. CommandHistory & WorldLayers (13 layers + Undo/Redo)
  assert(cleanStore.getProject().layers.length === 13, 'Must initialize all 13 canonical world layers (00..12)');
  cleanStore.setLayerState(WORLD_LAYER_IDS.TERRAIN, { visible: false, locked: true });
  assert(!isLayerVisible(cleanStore.getProject().layers, WORLD_LAYER_IDS.TERRAIN), 'Layer hide failed');
  assert(isLayerLocked(cleanStore.getProject().layers, WORLD_LAYER_IDS.TERRAIN), 'Layer lock failed');
  cleanStore.undo();
  assert(isLayerVisible(cleanStore.getProject().layers, WORLD_LAYER_IDS.TERRAIN), 'CommandHistory undo failed');
  assert(!isLayerLocked(cleanStore.getProject().layers, WORLD_LAYER_IDS.TERRAIN), 'CommandHistory undo lock failed');
  cleanStore.redo();
  assert(!isLayerVisible(cleanStore.getProject().layers, WORLD_LAYER_IDS.TERRAIN), 'CommandHistory redo failed');

  // 5. Non-destructive V7 -> V8 Migration on V7_BASELINE_SAMPLE (100% Parity)
  const beforeV7Json = JSON.stringify(V7_BASELINE_SAMPLE);
  const tMig0 = performance.now();
  const mig = migrateV7LayoutToWorldProject(V7_BASELINE_SAMPLE);
  const tMig1 = performance.now();
  const afterV7Json = JSON.stringify(V7_BASELINE_SAMPLE);
  assert(beforeV7Json === afterV7Json, 'Migration MUST NOT mutate source V7 layout');

  const mp = mig.project;
  assert(mp.settings.seed === V7_BASELINE_SAMPLE.config.seed, 'Migrated world seed mismatch');
  assert(mp.placements.length === V7_BASELINE_SAMPLE.placements.length, 'Migrated placements count mismatch');
  assert(mp.roads.length === (V7_BASELINE_SAMPLE.roads?.length ?? 0), 'Migrated roads count mismatch');
  assert(mp.barriers.length === (V7_BASELINE_SAMPLE.barriers?.length ?? 0), 'Migrated barriers count mismatch');
  assert(mp.layers.length === 13, 'Migrated project must include all 13 layers');

  for (let i = 0; i < V7_BASELINE_SAMPLE.placements.length; i++) {
    const src = V7_BASELINE_SAMPLE.placements[i];
    const dst = mp.placements[i];
    assert(dst.id === src.id, `Migrated placement id mismatch at ${i}`);
    assert(
      dst.position.x === src.x && dst.position.y === src.y && dst.position.z === src.z,
      `Migrated placement coordinates mismatch at ${i}`,
    );
    assert(dst.rotation.y === src.rotationY, `Migrated placement rotationY mismatch at ${i}`);
    assert(dst.scale.x === src.scale, `Migrated placement scale mismatch at ${i}`);
    assert(dst.variantSeed === src.preset.seed, `Migrated placement seed mismatch at ${i}`);
  }

  for (let i = 0; i < (V7_BASELINE_SAMPLE.roads?.length ?? 0); i++) {
    const src = V7_BASELINE_SAMPLE.roads![i];
    const dst = mp.roads[i];
    assert(JSON.stringify(dst) === JSON.stringify(src), `Migrated road mismatch at ${i}`);
  }

  for (let i = 0; i < (V7_BASELINE_SAMPLE.barriers?.length ?? 0); i++) {
    const src = V7_BASELINE_SAMPLE.barriers![i];
    const dst = mp.barriers[i];
    assert(JSON.stringify(dst) === JSON.stringify(src), `Migrated barrier mismatch at ${i}`);
  }

  // Test Archipelago multi-island conversion & unsupported-field warning collection
  const archWithExtra = {
    ...V7_BASELINE_SAMPLE,
    config: { ...V7_BASELINE_SAMPLE.config, shape: 'archipelago' as const },
    unknownLegacyField: true,
  };
  const archMig = migrateV7LayoutToWorldProject(archWithExtra);
  assert(archMig.project.islands.length === 4, 'Archipelago migration should create 1 main + 3 islets');
  assert(
    archMig.warnings.some((w) => w.includes('unknownLegacyField')),
    'Migration should warn on unsupported top-level fields',
  );

  // SavedIslandEntry migration test
  const savedEntryMig = migrateV7SavedIslandEntryToWorldProject({
    id: 'isl-saved-v7-1',
    name: 'Saved Entry V7',
    createdAt: '2026-12-12T00:00:00.000Z',
    updatedAt: '2026-12-12T00:00:00.000Z',
    config: V7_BASELINE_SAMPLE.config,
    optimization: V7_BASELINE_SAMPLE.optimization,
    placements: V7_BASELINE_SAMPLE.placements,
    roads: V7_BASELINE_SAMPLE.roads,
    barriers: V7_BASELINE_SAMPLE.barriers,
  });
  assert(savedEntryMig.project.metadata.name === 'Saved Entry V7', 'SavedIslandEntry name mismatch');

  const totalMs = performance.now() - startAll;

  console.log('=== PHASE 1 FOUNDATION CHECK REPORT ===');
  console.log(
    JSON.stringify(
      {
        largeBinaryBytesVerified: verifiedBytes,
        largeChunkCount: chunkCount,
        saveLargeProjectMs: Number((tSave1 - tSave0).toFixed(2)),
        loadLargeProjectMs: Number((tLoad1 - tLoad0).toFixed(2)),
        faultInjectionRollbackPassed: injectedErrorCaught && survivingLayer?.name === 'Mountains & Sculpt',
        recoveryIsolationPassed: true,
        layersCount: cleanStore.getProject().layers.length,
        v7MigrationMs: Number((tMig1 - tMig0).toFixed(2)),
        v7MigratedPlacements: mp.placements.length,
        v7MigratedRoads: mp.roads.length,
        v7MigratedBarriers: mp.barriers.length,
        v7MigrationWarnings: mig.warnings.length,
        archipelagoIslandsGenerated: archMig.project.islands.length,
        totalMs: Number(totalMs.toFixed(2)),
      },
      null,
      2,
    ),
  );
}

runPhase1Checks().catch((err) => {
  console.error(err);
  throw err;
});
