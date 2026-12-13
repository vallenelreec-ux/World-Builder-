import * as THREE from 'three';
import {
  createBiomeDefinition,
  createCircularBiomeBoundary,
  evaluateBiomesAt,
  evaluateSingleBiomeWeight,
  getBiomeIntersectingChunks,
  getChangedBiomeChunkKeys,
  prepareBiomesForEvaluation,
  stampBiomeBrushBoundary,
} from '../src/biomes/BiomeEngine';
import { BIOME_PRESET_LIST, BIOME_PRESETS } from '../src/biomes/BiomePresets';
import {
  MemoryWorldProjectBackend,
  WorldProjectStorage,
} from '../src/core/WorldProjectStorage';
import { HeightField } from '../src/terrain/HeightField';
import { TerrainChunkManager } from '../src/terrain/TerrainChunkManager';
import { createWorldFromPreset } from '../src/world/WorldPresets';
import { WORLD_LAYER_IDS } from '../src/world/WorldLayers';
import { WorldStore } from '../src/world/WorldStore';

function assert(cond: unknown, msg: string): void {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function runPhase8Checks(): Promise<void> {
  const t0 = performance.now();

  assert(BIOME_PRESET_LIST.length === 6, 'Expected all 6 biome presets registered');

  // Setup 256x256 world with 64m chunks (4x4 = 16 chunks)
  const backend = new MemoryWorldProjectBackend();
  const storage = new WorldProjectStorage(backend);
  const { project } = createWorldFromPreset({
    preset: 'single',
    name: 'Phase 8 Biomes Check',
    width: 256,
    length: 256,
    seaLevel: 0,
    terrainResolution: 'balanced',
    chunkSize: 64,
    seed: 5150,
  });

  const store = new WorldStore({
    initialProject: project,
    storage,
    autosaveEnabled: false,
  });

  const hf = new HeightField(store.getProject().settings);
  hf.populateFromIslands(store.getProject().islands);
  assert(hf.getChunkKeys().length === 16, `Expected 16 chunks in 256x256 @ 64m grid, got ${hf.getChunkKeys().length}`);

  const chunkManager = new TerrainChunkManager({
    heightField: hf,
    season: 'summer',
    enableTextures: false,
  });

  // 1. Place two biomes (Forest on west half, Volcanic on east half) over the same island
  const forestBiome = createBiomeDefinition({
    id: store.allocateStableId('biome'),
    name: 'Emerald Forest',
    preset: 'forest',
    islandId: project.islands[0]?.id,
    seed: 101,
    blendWidth: 16,
    transitionNoise: 0.35,
    boundary: [
      { x: -48, z: -48 },
      { x: 2, z: -48 },
      { x: 2, z: 48 },
      { x: -48, z: 48 },
    ],
  });

  const volcanicBiome = createBiomeDefinition({
    id: store.allocateStableId('biome'),
    name: 'Obsidian Caldera',
    preset: 'volcanic',
    islandId: project.islands[0]?.id,
    seed: 202,
    blendWidth: 16,
    transitionNoise: 0.35,
    boundary: [
      { x: -2, z: -48 },
      { x: 48, z: -48 },
      { x: 48, z: 48 },
      { x: -2, z: 48 },
    ],
  });

  const preparedPair = prepareBiomesForEvaluation([forestBiome, volcanicBiome], true);
  assert(preparedPair.length === 2, 'Expected 2 prepared biome entries');

  // Verify pure interior samples
  const pureForest = evaluateBiomesAt(preparedPair, -28, 0, 2.0, 0.05);
  assert(pureForest.dominantBiomeId === forestBiome.id, 'West side should be dominated by Forest');
  assert(pureForest.weights[0].weight === 1, `Expected pure Forest weight 1, got ${pureForest.weights[0].weight}`);
  assert(pureForest.lowRgb[1] > pureForest.lowRgb[0], 'Forest biome must retain green dominance');

  const pureVolcanic = evaluateBiomesAt(preparedPair, 28, 0, 2.0, 0.05);
  assert(pureVolcanic.dominantBiomeId === volcanicBiome.id, 'East side should be dominated by Volcanic');
  assert(
    pureVolcanic.weights[0].weight === 1,
    `Expected pure Volcanic weight 1, got ${pureVolcanic.weights[0].weight}`,
  );
  assert(
    pureVolcanic.lowRgb[1] < pureForest.lowRgb[1] - 0.1,
    'Volcanic ground luminance should be distinctly darker than Forest',
  );

  // Verify smooth transition across the x = 0 seam (no abrupt jump, deterministic across calls)
  const seamXs = [-12, -6, 0, 6, 12];
  const forestShares = seamXs.map((sx) => {
    const ev = evaluateBiomesAt(preparedPair, sx, 0, 2.0, 0.05);
    const evRepeat = evaluateBiomesAt(preparedPair, sx, 0, 2.0, 0.05);
    assert(
      Math.abs(ev.lowRgb[1] - evRepeat.lowRgb[1]) < 1e-6,
      'Biome blend evaluation must be strictly deterministic',
    );
    return ev.weights.find((w) => w.biomeId === forestBiome.id)?.weight ?? 0;
  });

  assert(
    forestShares[0] > 0.85 && forestShares[4] < 0.15,
    `Expected smooth Forest->Volcanic falloff across seam, got ${forestShares.join(', ')}`,
  );
  for (let i = 0; i < forestShares.length - 1; i++) {
    assert(
      forestShares[i] >= forestShares[i + 1],
      `Expected monotonic blend across seam at z=0: ${forestShares.join(' -> ')}`,
    );
  }
  const midEv = evaluateBiomesAt(preparedPair, 0, 0, 2.0, 0.05);
  assert(midEv.weights.length === 2, 'Expected both overlapping biomes to contribute at seam midpoint');

  // Verify seeded transitionNoise modulates edge cleanly across different Z slices
  const zOffsets = [-18, -9, 0, 9, 18];
  const boundaryNoises = zOffsets.map((z) => evaluateSingleBiomeWeight(preparedPair[0], 2, z));
  const minW = Math.min(...boundaryNoises);
  const maxW = Math.max(...boundaryNoises);
  assert(maxW - minW > 0.05, 'Seeded transitionNoise should produce organic variation along the boundary');

  // 2. Chunk-isolated selective rebuild check!
  // First sync empty biomes baseline
  store.replaceBiomes([], 'Clear biomes');
  chunkManager.setBiomes([], true, { forceRebuildAll: true });

  // Add localized Beach biome strictly inside top-left corner chunk (-128..-64, -128..-64)
  const cornerBeach = createBiomeDefinition({
    id: store.allocateStableId('biome'),
    name: 'NW Cove Beach',
    preset: 'beach',
    seed: 303,
    blendWidth: 4,
    transitionNoise: 0.25,
    boundary: [
      { x: -110, z: -110 },
      { x: -82, z: -110 },
      { x: -82, z: -82 },
      { x: -110, z: -82 },
    ],
  });

  const expectedCornerChunks = getBiomeIntersectingChunks([cornerBeach], hf);
  assert(
    expectedCornerChunks.length >= 1 && expectedCornerChunks.length <= 2,
    `Expected 1-2 intersecting chunks for NW corner biome, got ${expectedCornerChunks.join(', ')}`,
  );

  const cornerAddReport = chunkManager.setBiomes([cornerBeach], true);
  assert(cornerAddReport !== null, 'setBiomes must return a TerrainRebuildReport');
  assert(
    cornerAddReport!.rebuiltKeys.length === expectedCornerChunks.length,
    `Expected strictly ${expectedCornerChunks.length} chunk(s) rebuilt, got ${cornerAddReport!.rebuiltKeys.length} (${cornerAddReport!.rebuiltKeys.join(', ')})`,
  );
  assert(
    !cornerAddReport!.rebuiltKeys.includes('0_0') && !cornerAddReport!.rebuiltKeys.includes('1_1'),
    'Untouched chunks must NEVER be rebuilt when editing a localized biome',
  );

  // Edit localized biome blendWidth and verify again ONLY intersecting chunks rebuild
  const cornerEdited = { ...cornerBeach, blendWidth: 6 };
  const changedKeys = getChangedBiomeChunkKeys([cornerBeach], [cornerEdited], hf);
  assert(changedKeys.length <= 2, `Expected isolated diff chunk list, got ${changedKeys.length}`);
  const cornerEditReport = chunkManager.setBiomes([cornerEdited], true);
  assert(
    cornerEditReport !== null && cornerEditReport.rebuiltKeys.length <= 2,
    `Expected isolated edit rebuild <= 2 chunks, got ${cornerEditReport?.rebuiltKeys.length}`,
  );

  // Verify vertex colors in TerrainChunkManager actually update on seam chunks
  const seamReport = chunkManager.setBiomes([forestBiome, volcanicBiome], true);
  assert(seamReport && seamReport.rebuiltKeys.length > 0, 'Expected seam chunk rebuild');
  const firstSeamChunkKey = seamReport!.rebuiltKeys[0];
  const chunkMesh = chunkManager.getChunkMesh(firstSeamChunkKey);
  assert(chunkMesh !== null, `Expected mesh for chunk ${firstSeamChunkKey}`);
  const colAttr = chunkMesh!.geometry.getAttribute('color') as THREE.BufferAttribute;
  assert(colAttr && colAttr.count > 0, 'Expected vertex color attribute on chunk mesh');

  // 3. Hide/Show, Lock, Brush Stamp, Duplicate, Split, Merge, Save/Load & Undo/Redo
  store.replaceBiomes([forestBiome, volcanicBiome], 'Add twin biomes');
  assert(store.getProject().biomes.length === 2, 'Expected 2 biomes in store');

  // Duplicate
  const dup = store.duplicateBiomeById(forestBiome.id, { x: 14, z: 14 });
  assert(dup !== null && store.getProject().biomes.length === 3, 'Duplicate should add 3rd biome');
  assert(dup!.id !== forestBiome.id && dup!.locked === false, 'Duplicate must allocate new unlocked ID');

  // Split
  const splitRes = store.splitBiomeById(dup!.id, 'x');
  assert(splitRes !== null && store.getProject().biomes.length === 4, 'Split should yield 4 total biomes');
  assert(
    splitRes![0].boundary.length >= 3 && splitRes![1].boundary.length >= 3,
    'Split biomes must have valid closed polygons',
  );

  // Merge split halves back together
  const merged = store.mergeBiomesById(splitRes![0].id, splitRes![1].id);
  assert(merged !== null && store.getProject().biomes.length === 3, 'Merge should combine split parts cleanly');
  assert(merged!.boundary.length >= 3, 'Merged biome must have valid polygon contour');

  // Hide / Show
  store.updateBiome(forestBiome.id, (prev) => ({ ...prev, enabled: false }), 'Hide forest');
  const hiddenPrepared = prepareBiomesForEvaluation(store.getProject().biomes, true);
  assert(
    hiddenPrepared.every((p) => p.biome.id !== forestBiome.id),
    'Hidden biome (enabled=false) must be excluded from evaluation',
  );
  store.updateBiome(forestBiome.id, (prev) => ({ ...prev, enabled: true }), 'Show forest');

  // Lock enforcement
  store.updateBiome(forestBiome.id, (prev) => ({ ...prev, locked: true }), 'Lock forest');
  const countBeforeLockedDelete = store.getProject().biomes.length;
  store.deleteBiome(forestBiome.id);
  assert(
    store.getProject().biomes.length === countBeforeLockedDelete,
    'Locked biome must reject deleteBiome',
  );
  assert(
    store.splitBiomeById(forestBiome.id) === null,
    'Locked biome must reject splitBiomeById',
  );

  // Layer visibility check for WORLD_LAYER_IDS.BIOMES
  const biomesLayer = store.getProject().layers.find((l) => l.id === WORLD_LAYER_IDS.BIOMES);
  assert(Boolean(biomesLayer), 'WorldProject must contain WORLD_LAYER_IDS.BIOMES');
  const hiddenByLayer = prepareBiomesForEvaluation(store.getProject().biomes, false);
  assert(hiddenByLayer.length === 0, 'When Biomes layer is hidden, prepared biomes must be empty');

  // Brush contour expansion
  const circleBoundary = createCircularBiomeBoundary(0, 0, 12, 20, 77);
  const stampedBoundary = stampBiomeBrushBoundary(circleBoundary, 14, 0, 10, 77);
  assert(stampedBoundary.length >= 6, 'Brush stamp should produce clean expanded contour');
  const brushPrep = prepareBiomesForEvaluation(
    [{ ...forestBiome, enabled: true, boundary: stampedBoundary }],
    true,
  );
  assert(
    evaluateSingleBiomeWeight(brushPrep[0], 18, 0) > 0.7,
    'Expanded brush region must cover newly brushed point (18, 0)',
  );

  // Save + Reload persistence parity via WorldProjectStorage
  const exportedChunks = hf.exportChunkBuffers();
  store.syncTerrainChunkBuffers(exportedChunks.buffers, exportedChunks.docs, false);
  const savedSignature = JSON.stringify(store.getProject().biomes);
  await store.saveProjectNow();

  const reloadedStore = new WorldStore({ storage, autosaveEnabled: false });
  const loadedOk = await reloadedStore.loadProject(store.getProject().metadata.id);
  assert(loadedOk, 'Reloading saved project must succeed');
  assert(
    JSON.stringify(reloadedStore.getProject().biomes) === savedSignature,
    'Saved & reloaded biomes must match identically',
  );

  // Undo / Redo parity check
  const countBeforeUndo = store.getProject().biomes.length;
  store.undo(); // Undo lock
  store.undo(); // Undo show
  store.undo(); // Undo hide
  store.undo(); // Undo merge -> back to 4 biomes
  assert(
    store.getProject().biomes.length === 4,
    `Expected 4 biomes after undoing merge (was ${countBeforeUndo}), got ${store.getProject().biomes.length}`,
  );
  store.redo(); // Redo merge -> back to 3 biomes
  assert(store.getProject().biomes.length === 3, 'Redo merge must restore 3 biomes');

  // Verify preset color metadata sanity
  assert(
    BIOME_PRESETS.forest.palette.groundSurfaceHint === 'grass' &&
      BIOME_PRESETS.volcanic.palette.groundSurfaceHint === 'ash' &&
      BIOME_PRESETS.beach.palette.groundSurfaceHint === 'sand',
    'Preset ground surface hints mismatch',
  );

  chunkManager.dispose();

  const elapsedMs = (performance.now() - t0).toFixed(2);
  console.log(
    `PHASE 8 BIOMES VERIFICATION PASSED (${elapsedMs}ms) — 6 presets, smooth blendWidth=${forestBiome.blendWidth}m + transitionNoise verified, NW corner add rebuilt strictly ${cornerAddReport!.rebuiltKeys.length}/16 chunks, Hide/Lock/Duplicate/Split/Merge/Brush/Save+Load/Undo+Redo verified.`,
  );
}

runPhase8Checks().catch((err) => {
  console.error(err);
  process.exit(1);
});
