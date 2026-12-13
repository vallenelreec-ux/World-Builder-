import {
  MemoryWorldProjectBackend,
  WorldProjectStorage,
} from '../src/core/WorldProjectStorage';
import type { SavedIslandEntry } from '../src/types/lab';
import { TERRAIN_RESOLUTION_CELL_SIZE, type TerrainResolution } from '../src/types/world';
import {
  createWorldFromPreset,
  estimateWorldMemory,
  type WorldPresetId,
} from '../src/world/WorldPresets';
import { WorldStore } from '../src/world/WorldStore';
import { V7_BASELINE_SAMPLE } from './fixtures/v7-baseline-sample';

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`Phase 2 assertion failed: ${msg}`);
}

async function runPhase2Checks(): Promise<void> {
  const startMs = performance.now();
  const storage = new WorldProjectStorage(new MemoryWorldProjectBackend());

  // 1. Test independent dimensions (200x200 and 1000x200) save & reopen parity
  const specs: Array<{ preset: WorldPresetId; width: number; length: number; res: TerrainResolution; chunkSize: number }> = [
    { preset: 'single', width: 200, length: 200, res: 'balanced', chunkSize: 64 },
    { preset: 'long', width: 1000, length: 200, res: 'draft', chunkSize: 64 },
  ];

  const savedIds: string[] = [];
  for (const s of specs) {
    const built = createWorldFromPreset({
      preset: s.preset,
      name: `${s.preset} ${s.width}x${s.length}`,
      width: s.width,
      length: s.length,
      seaLevel: 0.5,
      terrainResolution: s.res,
      chunkSize: s.chunkSize,
      seed: 4812,
    });
    const store = new WorldStore({ initialProject: built.project, storage, autosaveEnabled: false });
    await store.saveProjectNow();
    savedIds.push(built.project.metadata.id);

    const reopen = new WorldStore({ storage, autosaveEnabled: false });
    const loaded = await reopen.loadProject(built.project.metadata.id);
    assert(loaded, `Failed to reload ${s.width}x${s.length} world`);
    const rp = reopen.getProject();
    assert(rp.settings.width === s.width, `Width mismatch after reload: ${rp.settings.width}`);
    assert(rp.settings.length === s.length, `Length mismatch after reload: ${rp.settings.length}`);
    assert(
      rp.settings.cellSize === TERRAIN_RESOLUTION_CELL_SIZE[s.res],
      `cellSize mismatch after reload: ${rp.settings.cellSize}`,
    );
    assert(rp.settings.chunkSize === s.chunkSize, `chunkSize mismatch after reload: ${rp.settings.chunkSize}`);
    assert(rp.settings.seaLevel === 0.5, `seaLevel mismatch after reload: ${rp.settings.seaLevel}`);
  }

  // 2. Changing terrain resolution preserves world dimensions exactly
  const resStore = new WorldStore({
    initialProject: createWorldFromPreset({
      preset: 'twin',
      width: 1000,
      length: 200,
      seaLevel: 0,
      terrainResolution: 'draft',
      chunkSize: 64,
      seed: 9012,
    }).project,
    storage,
    autosaveEnabled: false,
  });

  const resolutions: TerrainResolution[] = ['balanced', 'high', 'ultra', 'draft'];
  for (const res of resolutions) {
    resStore.updateTerrainResolution(res);
    const p = resStore.getProject();
    assert(p.settings.width === 1000 && p.settings.length === 200, `Resolution change altered dimensions on ${res}`);
    assert(p.settings.terrainResolution === res, `Resolution not updated to ${res}`);
    assert(
      p.settings.cellSize === TERRAIN_RESOLUTION_CELL_SIZE[res],
      `cellSize mismatch on ${res}: ${p.settings.cellSize}`,
    );
  }
  resStore.undo();
  assert(
    resStore.getProject().settings.terrainResolution === 'ultra' &&
      resStore.getProject().settings.width === 1000 &&
      resStore.getProject().settings.length === 200,
    'Undo resolution change must restore ultra without changing dimensions',
  );

  // 3. Memory & chunk forecast check + Android high/critical warnings
  const safeEst = estimateWorldMemory({
    width: 200,
    length: 200,
    terrainResolution: 'balanced',
    chunkSize: 64,
  });
  assert(safeEst.chunksX === 4 && safeEst.chunksZ === 4 && safeEst.totalChunks === 16, 'Unexpected chunk count for 200x200');
  assert(safeEst.riskLevel === 'low', `200x200 balanced should be low risk, got ${safeEst.riskLevel}`);

  const heavyEst = estimateWorldMemory({
    width: 1000,
    length: 200,
    terrainResolution: 'ultra',
    chunkSize: 64,
  });
  assert(heavyEst.chunksX === 16 && heavyEst.chunksZ === 4 && heavyEst.totalChunks === 64, 'Unexpected chunk count for 1000x200');
  assert(heavyEst.warnings.length > 0 && (heavyEst.riskLevel === 'high' || heavyEst.riskLevel === 'critical'), '1000x200 ultra must surface Android memory warning');

  // 4. All 7 presets generate bounded islands + deterministic seeds + V7 Quick Start parity
  const v7Entry: SavedIslandEntry = {
    id: 'v7-entry-test',
    name: V7_BASELINE_SAMPLE.name || 'Baseline Isle',
    createdAt: V7_BASELINE_SAMPLE.savedAt,
    updatedAt: V7_BASELINE_SAMPLE.savedAt,
    config: V7_BASELINE_SAMPLE.config,
    optimization: V7_BASELINE_SAMPLE.optimization,
    placements: V7_BASELINE_SAMPLE.placements,
    roads: V7_BASELINE_SAMPLE.roads,
    barriers: V7_BASELINE_SAMPLE.barriers,
  };

  const presetIds: WorldPresetId[] = [
    'empty',
    'single',
    'twin',
    'archipelago',
    'circular',
    'long',
    'v7-preset',
  ];
  const presetSummary: Record<string, number> = {};
  for (const pid of presetIds) {
    const a = createWorldFromPreset({
      preset: pid,
      width: pid === 'long' ? 1000 : 256,
      length: pid === 'long' ? 200 : 256,
      seaLevel: 0,
      terrainResolution: 'balanced',
      chunkSize: 64,
      seed: 4812,
      v7SourceEntry: v7Entry,
    });
    const b = createWorldFromPreset({
      preset: pid,
      width: pid === 'long' ? 1000 : 256,
      length: pid === 'long' ? 200 : 256,
      seaLevel: 0,
      terrainResolution: 'balanced',
      chunkSize: 64,
      seed: 4812,
      v7SourceEntry: v7Entry,
    });
    assert(
      JSON.stringify(a.project.islands) === JSON.stringify(b.project.islands),
      `Preset ${pid} must be strictly deterministic`,
    );

    presetSummary[pid] = a.project.islands.length;
    if (pid === 'empty') assert(a.project.islands.length === 0, 'Empty preset must have 0 islands');
    if (pid === 'twin') assert(a.project.islands.length === 2, 'Twin preset must have 2 islands');
    if (pid === 'archipelago') assert(a.project.islands.length === 4, 'Archipelago preset must have 4 islands');
    if (pid === 'v7-preset') {
      assert(a.project.placements.length === V7_BASELINE_SAMPLE.placements.length, 'V7 preset lost placements');
      assert(a.project.roads.length === (V7_BASELINE_SAMPLE.roads?.length ?? 0), 'V7 preset lost roads');
      assert(a.project.barriers.length === (V7_BASELINE_SAMPLE.barriers?.length ?? 0), 'V7 preset lost barriers');
      assert(Boolean(a.project.v7Bridge), 'V7 preset missing v7Bridge');
    }

    const halfW = a.project.settings.width * 0.5;
    const halfL = a.project.settings.length * 0.5;
    for (const isl of a.project.islands) {
      for (const pt of isl.boundary.points) {
        const wx = isl.transform.x + pt.x;
        const wz = isl.transform.z + pt.z;
        assert(
          Math.abs(wx) <= halfW && Math.abs(wz) <= halfL,
          `Preset ${pid} island ${isl.name} point (${wx}, ${wz}) escaped bounds ${halfW}x${halfL}`,
        );
      }
    }
  }

  const totalMs = Number((performance.now() - startMs).toFixed(2));
  console.log('=== PHASE 2 WIZARD CHECK REPORT ===');
  console.log(
    JSON.stringify(
      {
        reopenedWorldsVerified: savedIds.length,
        dimensionInvarianceVerified: true,
        safeMemoryEstimateMb: safeEst.estimatedTotalMb,
        heavyMemoryEstimateMb: heavyEst.estimatedTotalMb,
        heavyWarningsCount: heavyEst.warnings.length,
        presetIslandCounts: presetSummary,
        totalMs,
      },
      null,
      2,
    ),
  );
}

runPhase2Checks().catch((err) => {
  console.error(err);
  throw err;
});
