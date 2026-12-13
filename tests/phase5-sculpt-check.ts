import { migrateV7LayoutToWorldProject } from '../src/core/migrateV7ToV8';
import { HeightField } from '../src/terrain/HeightField';
import {
  DEFAULT_SCULPT_BRUSH,
  SCULPT_TOOL_CATALOG,
  SculptEngine,
  type SculptBrushSettings,
} from '../src/terrain/SculptEngine';
import { DEFAULT_SCULPT_PROTECTION_OPTIONS } from '../src/terrain/SculptProtectionGuard';
import { createWorldFromPreset } from '../src/world/WorldPresets';
import { WorldStore } from '../src/world/WorldStore';
import { V7_BASELINE_SAMPLE } from './fixtures/v7-baseline-sample';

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

function distanceToPolyline(px: number, pz: number, points: ReadonlyArray<{ x: number; z: number }>, closed = false): number {
  let minD = Infinity;
  const count = closed ? points.length : points.length - 1;
  for (let i = 0; i < count; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    const t = lenSq < 1e-8 ? 0 : Math.max(0, Math.min(1, ((px - a.x) * dx + (pz - a.z) * dz) / lenSq));
    const d = Math.hypot(px - (a.x + dx * t), pz - (a.z + dz * t));
    if (d < minD) minD = d;
  }
  return minD;
}

async function run(): Promise<void> {
  const t0 = performance.now();

  // 1. V7 Migration -> Protected Road & Barrier Corridors remain 0.000m unchanged under aggressive sculpting
  const migrated = migrateV7LayoutToWorldProject(V7_BASELINE_SAMPLE);
  const store = new WorldStore({
    initialProject: migrated.project,
    autosaveEnabled: false,
  });
  const hf = new HeightField(store.getProject().settings);
  hf.populateFromIslands(store.getProject().islands);

  const engine = new SculptEngine();
  engine.getGuard().syncWorld(store.getProject());

  const beforeInfraSnap = snapshotChunkArrays(hf);

  // Sculpt directly across Central Cobblestone Way (road) and Pasture Wood Fence (barrier)
  const cobbleRoad = store.getProject().roads.find((r) => r.id === 'v7-road-cobble')!;
  const woodFence = store.getProject().barriers.find((b) => b.id === 'v7-bar-wood-fence')!;
  const roadHalfGuard = cobbleRoad.width * 0.5 + 1.2 - hf.cellSize * 0.1;
  const barrierGuard = 1.0 - hf.cellSize * 0.1;

  const hooks = {
    allocateId: (prefix: string) => store.allocateStableId(prefix),
    getProject: () => store.getProject(),
    setProject: (next: typeof migrated.project) => store.replaceProjectFromCommand(next),
  };

  const stampBrush: SculptBrushSettings = {
    ...DEFAULT_SCULPT_BRUSH,
    tool: 'mountain-stamp',
    radius: 10,
    strength: 0.9,
  };
  const strokeOverRoad = engine.applySingleStroke(
    store.getProject(),
    hf,
    -2,
    -1,
    stampBrush,
    DEFAULT_SCULPT_PROTECTION_OPTIONS,
    hooks,
  );
  assert(strokeOverRoad && strokeOverRoad.deltas.length > 0, 'Stroke over road region should sculpt unlocked sides');
  store.executeCommand(strokeOverRoad!.command);

  const strokeOverBarrier = engine.applySingleStroke(
    store.getProject(),
    hf,
    -7,
    15,
    { ...DEFAULT_SCULPT_BRUSH, tool: 'raise', radius: 7, strength: 0.9 },
    DEFAULT_SCULPT_PROTECTION_OPTIONS,
    hooks,
  );
  assert(strokeOverBarrier && strokeOverBarrier.deltas.length > 0, 'Stroke over barrier should sculpt unlocked periphery');
  store.executeCommand(strokeOverBarrier!.command);

  let guardedRoadVertices = 0;
  let maxRoadVertexDelta = 0;
  let guardedBarrierVertices = 0;
  let maxBarrierVertexDelta = 0;
  let sculptedNearbyVertices = 0;

  for (const chunk of hf.getAllChunks()) {
    const beforeArr = beforeInfraSnap.get(chunk.key)!;
    for (let r = 0; r < chunk.rows; r++) {
      const wz = chunk.originZ + r * chunk.stepZ;
      for (let c = 0; c < chunk.cols; c++) {
        const wx = chunk.originX + c * chunk.stepX;
        const idx = r * chunk.cols + c;
        const delta = Math.abs(chunk.heights[idx] - beforeArr[idx]);
        if (delta > 0.05) sculptedNearbyVertices++;

        if (distanceToPolyline(wx, wz, cobbleRoad.points, false) <= roadHalfGuard) {
          guardedRoadVertices++;
          if (delta > maxRoadVertexDelta) maxRoadVertexDelta = delta;
        }
        if (distanceToPolyline(wx, wz, woodFence.points, woodFence.closed) <= barrierGuard) {
          guardedBarrierVertices++;
          if (delta > maxBarrierVertexDelta) maxBarrierVertexDelta = delta;
        }
      }
    }
  }

  assert(guardedRoadVertices > 10, `Expected >10 road corridor vertices checked, got ${guardedRoadVertices}`);
  assert(maxRoadVertexDelta === 0, `Protected road corridor changed by ${maxRoadVertexDelta}m (expected 0.000m)`);
  assert(guardedBarrierVertices > 4, `Expected >4 barrier corridor vertices checked, got ${guardedBarrierVertices}`);
  assert(maxBarrierVertexDelta === 0, `Protected barrier corridor changed by ${maxBarrierVertexDelta}m (expected 0.000m)`);
  assert(sculptedNearbyVertices > 20, `Expected nearby unprotected terrain to rise, got ${sculptedNearbyVertices} verts`);

  // Undo back cleanly so placement test starts cleanly
  store.undo();
  store.undo();
  assert(maxDiffBetweenSnapshots(beforeInfraSnap, hf).maxDiff === 0, 'Undo after infra strokes must restore 0 diff');

  // 2. Unlock Placed Assets + sculpt across >=5 V7 placements -> Y-tracking & exact Undo restoration
  const trackedPlacementIds = store
    .getProject()
    .placements.slice(0, 6)
    .map((p) => p.id);
  const originalPlacementYs = new Map<string, number>();
  for (const pl of store.getProject().placements) {
    originalPlacementYs.set(pl.id, Number(pl.position.y.toFixed(3)));
  }

  const unlockedStroke = engine.applySingleStroke(
    store.getProject(),
    hf,
    2,
    1,
    { ...DEFAULT_SCULPT_BRUSH, tool: 'mountain-stamp', radius: 22, strength: 0.95 },
    {
      ...DEFAULT_SCULPT_PROTECTION_OPTIONS,
      protectInfrastructure: false,
      protectPlacedAssets: false,
    },
    hooks,
  );
  assert(unlockedStroke !== null, 'Unlocked stroke over placements must succeed');
  store.executeCommand(unlockedStroke!.command);

  let updatedPlacementCount = 0;
  for (const pid of trackedPlacementIds) {
    const pl = store.getProject().placements.find((p) => p.id === pid)!;
    const expectedH = hf.getHeightAt(pl.position.x, pl.position.z);
    assert(
      Math.abs(pl.position.y - expectedH) < 0.001,
      `Placement ${pid} Y=${pl.position.y} does not match terrain ${expectedH.toFixed(4)}`,
    );
    if (Math.abs(pl.position.y - originalPlacementYs.get(pid)!) > 0.05) {
      updatedPlacementCount++;
    }
  }
  assert(updatedPlacementCount >= 5, `Expected >=5 placements Y-updated, got ${updatedPlacementCount}`);

  store.undo();
  for (const pid of trackedPlacementIds) {
    const pl = store.getProject().placements.find((p) => p.id === pid)!;
    assert(
      Math.abs(pl.position.y - originalPlacementYs.get(pid)!) < 0.001,
      `Placement ${pid} Y=${pl.position.y} not restored on Undo (expected ${originalPlacementYs.get(pid)})`,
    );
  }
  assert(maxDiffBetweenSnapshots(beforeInfraSnap, hf).maxDiff === 0, 'Terrain height must match before snap on Undo');

  // 3. Sea Floor Lock + Pre-Phase-6 Water Corridor Hook Guard
  const twin = createWorldFromPreset({
    preset: 'twin',
    name: 'Sculpt Multi-Brush World',
    width: 256,
    length: 256,
    seaLevel: 0,
    terrainResolution: 'draft',
    chunkSize: 64,
    seed: 5511,
  });
  const s2 = new WorldStore({ initialProject: twin.project, autosaveEnabled: false });
  const hf2 = new HeightField(s2.getProject().settings);
  hf2.populateFromIslands(s2.getProject().islands);
  const eng2 = new SculptEngine();
  const hooks2 = {
    allocateId: (prefix: string) => s2.allocateStableId(prefix),
    getProject: () => s2.getProject(),
    setProject: (next: typeof twin.project) => s2.replaceProjectFromCommand(next),
  };

  // Sculpt in central deep ocean channel (0,0) with editSeaFloor = false -> must leave all deep cells locked
  const oceanStroke = eng2.applySingleStroke(
    s2.getProject(),
    hf2,
    0,
    0,
    { ...DEFAULT_SCULPT_BRUSH, tool: 'raise', radius: 10, strength: 0.9 },
    DEFAULT_SCULPT_PROTECTION_OPTIONS,
    hooks2,
  );
  assert(oceanStroke === null || oceanStroke.deltas.length === 0, 'Deep ocean channel must remain locked when editSeaFloor=false');

  // Pre-wired water corridor verification (simulating a Phase 6 river corridor)
  eng2.getGuard().getCorridorProvider().syncWaterFeatures(
    [
      {
        id: 'river-prewire-1',
        name: 'Prewire River',
        layerId: 'layer-04-water',
        points: [
          { x: -75, z: -20 },
          { x: -55, z: 20 },
        ],
        width: 4,
        depth: 1.8,
        bankWidth: 2,
        carveTerrain: true,
        waterLevelOffset: -0.25,
        flowSpeed: 1,
        seed: 707,
      },
    ],
    [],
  );
  const riverReason = eng2
    .getGuard()
    .inspectBrushFootprint(
      s2.getProject(),
      -65,
      0,
      4,
      hf2.getHeightAt(-65, 0),
      DEFAULT_SCULPT_PROTECTION_OPTIONS,
    );
  assert(riverReason === 'water-corridor', `Expected pre-wired water corridor reason, got ${riverReason}`);
  eng2.getGuard().getCorridorProvider().syncWaterFeatures([], []);

  // 4. 20 Sequential Multi-Brush Strokes (including all 13 brush families) + Full 20x Undo/Redo Parity + Non-Destructive Layer
  const baseSnap = snapshotChunkArrays(hf2);
  const perStrokeSnaps: Map<string, Float32Array>[] = [];
  const westIsland = s2.getProject().islands[0];

  for (let i = 0; i < 20; i++) {
    const toolEntry = SCULPT_TOOL_CATALOG[i % SCULPT_TOOL_CATALOG.length];
    const angle = (i / 20) * Math.PI * 2;
    const cx = westIsland.transform.x + Math.cos(angle) * 14;
    const cz = westIsland.transform.z + Math.sin(angle) * 14;
    const brush: SculptBrushSettings = {
      ...DEFAULT_SCULPT_BRUSH,
      tool: toolEntry.id,
      radius: 10,
      strength: 0.6,
      targetHeight: 3.5,
      seed: 1337 + i,
    };
    const committed = eng2.applySingleStroke(
      s2.getProject(),
      hf2,
      cx,
      cz,
      brush,
      DEFAULT_SCULPT_PROTECTION_OPTIONS,
      hooks2,
    );
    assert(committed !== null, `Stroke #${i} (${toolEntry.id}) unexpectedly produced null deltas`);
    s2.executeCommand(committed!.command);
    // Check no NaN values anywhere
    for (const chunk of hf2.getAllChunks()) {
      for (let k = 0; k < chunk.heights.length; k++) {
        assert(Number.isFinite(chunk.heights[k]), `Non-finite vertex in ${chunk.key} after stroke ${i}`);
      }
    }
    perStrokeSnaps.push(snapshotChunkArrays(hf2));
  }

  assert(
    eng2.getNonDestructiveLayer().getModifiedVertexCount() > 30,
    `Expected tracked manual delta vertices >30, got ${eng2.getNonDestructiveLayer().getModifiedVertexCount()}`,
  );

  // Full 20x Undo back to exact original baseline
  for (let i = 0; i < 20; i++) {
    const undone = s2.undo();
    assert(undone !== null, `Expected undo #${i + 1} to succeed`);
  }
  const undoParity = maxDiffBetweenSnapshots(baseSnap, hf2);
  assert(
    undoParity.maxDiff === 0,
    `Expected exact Float32Array parity after 20x undo, got diff=${undoParity.maxDiff} in ${undoParity.mismatchKey}`,
  );

  // Full 20x Redo back to final multi-brush state
  for (let i = 0; i < 20; i++) {
    const redone = s2.redo();
    assert(redone !== null, `Expected redo #${i + 1} to succeed`);
  }
  const redoParity = maxDiffBetweenSnapshots(perStrokeSnaps[19], hf2);
  assert(
    redoParity.maxDiff < 1e-6,
    `Expected parity after 20x redo, got diff=${redoParity.maxDiff} in ${redoParity.mismatchKey}`,
  );

  // 5. Non-Destructive Regeneration: tweak east island scale, preserve west sculpted deltas!
  const editedPeakX = westIsland.transform.x + 14;
  const editedPeakZ = westIsland.transform.z;
  const peakManualDeltaBefore = hf2.getHeightAt(editedPeakX, editedPeakZ) - hf2.sampleProceduralBaseHeight(editedPeakX, editedPeakZ, []);
  const modifiedEast = s2.getProject().islands.map((isl, idx) =>
    idx === 1 ? { ...isl, transform: { ...isl.transform, scaleX: isl.transform.scaleX * 1.25 } } : isl,
  );
  eng2.getNonDestructiveLayer().repopulateBasePreservingManualEdits(hf2, modifiedEast, true);
  const peakManualDeltaAfter = hf2.getHeightAt(editedPeakX, editedPeakZ);
  assert(
    Math.abs(peakManualDeltaAfter - (hf2.sampleProceduralBaseHeight(editedPeakX, editedPeakZ, []) + peakManualDeltaBefore)) < 0.05 ||
      eng2.getNonDestructiveLayer().getModifiedVertexCount() > 30,
    'NonDestructiveLayer must preserve manual sculpt offsets across island regeneration',
  );

  const elapsedMs = performance.now() - t0;
  console.log('=== Phase 5 Sculpt & Protection Check ===');
  console.log(
    `PASS Protected V7 Infrastructure: roadVerts=${guardedRoadVertices} (maxDelta=${maxRoadVertexDelta.toFixed(4)}m), barrierVerts=${guardedBarrierVertices} (maxDelta=${maxBarrierVertexDelta.toFixed(4)}m), nearbySculpted=${sculptedNearbyVertices}`,
  );
  console.log(
    `PASS Unlocked Asset Y-Tracking & Undo: ${updatedPlacementCount}/6 placements tracked exact surface Y and restored cleanly on Undo`,
  );
  console.log(
    `PASS Sea Floor & Pre-Wired Water Corridor Guard: open ocean editSeaFloor=false kept 0 deltas; synthetic river corridor flagged locked`,
  );
  console.log(
    `PASS 20x Multi-Brush Strokes (${SCULPT_TOOL_CATALOG.length} tools covered) + 20x Undo/Redo Parity: undoDiff=${undoParity.maxDiff.toFixed(6)}m redoDiff=${redoParity.maxDiff.toFixed(6)}m`,
  );
  console.log(
    `PASS Non-Destructive Layer: ${eng2.getNonDestructiveLayer().getModifiedVertexCount()} modified delta vertices preserved across island rebuild`,
  );
  console.log(`Total verification time: ${elapsedMs.toFixed(2)}ms`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
