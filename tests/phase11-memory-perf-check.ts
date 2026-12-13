import { STARTER_NATURE_CATALOG } from '../src/nature/VegetationCluster';
import { WORLD_LAYER_IDS } from '../src/world/WorldLayers';
import { createWorldFromPreset } from '../src/world/WorldPresets';
import { DEFAULT_ISLAND_OPTIMIZATION } from '../src/core/IslandStorage';
import { createWorldLifecycleHarness } from '../src/engine/WorldLifecycleHarness';
import { runCacheAwareMemoryVerification } from '../src/engine/VerificationSuite';
import { runMemoryLifecycle } from '../src/engine/MemoryLifecycleAuditor';
import { PHASE11_PERFORMANCE_BUDGETS, formatMetricValue } from '../src/engine/PerformanceBudget';
import type { IslandOptimizationSettings } from '../src/types/lab';
import type { IslandBarrier, IslandRoad } from '../src/types/lab';
import type { WorldPlacement, WorldProject } from '../src/types/world';
import { ensureHeadlessCanvasShim } from './support/headlessCanvas';

function assert(cond: unknown, msg: string): void {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function buildDenseProject(): { project: WorldProject; optimization: IslandOptimizationSettings } {
  const { project } = createWorldFromPreset({
    preset: 'single',
    name: 'Phase 11 Memory & Performance World',
    width: 320,
    length: 320,
    seaLevel: 0,
    terrainResolution: 'balanced',
    chunkSize: 64,
    seed: 1111,
  });

  const roads: IslandRoad[] = [
    {
      id: 'phase11-main-road',
      name: 'Phase 11 Main Road',
      style: 'cobble',
      width: 4,
      curbs: true,
      points: [
        { x: -90, z: 0 },
        { x: 0, z: 8 },
        { x: 90, z: 0 },
      ],
    },
  ];
  const barriers: IslandBarrier[] = [
    {
      id: 'phase11-keep',
      name: 'Phase 11 Keep',
      style: 'stone_wall',
      height: 1.6,
      spacing: 2.2,
      closed: true,
      points: [
        { x: -40, z: 24 },
        { x: -24, z: 24 },
        { x: -24, z: 40 },
        { x: -40, z: 40 },
      ],
    },
  ];

  // 1,500 deterministic nature placements, mirroring the Phase 9 dense-world benchmark grid.
  const presets = STARTER_NATURE_CATALOG.slice(0, 4);
  const placements: WorldPlacement[] = [];
  for (let i = 0; i < 1500; i++) {
    const cat = presets[i % presets.length];
    placements.push({
      id: `phase11-placement-${i}`,
      assetId: cat.id,
      presetId: cat.id,
      presetName: cat.name,
      preset: JSON.parse(JSON.stringify(cat.preset)),
      layerId: WORLD_LAYER_IDS.TREES_VEGETATION,
      kind: 'nature',
      position: {
        x: ((i % 40) - 20) * 5.2,
        y: 1.5,
        z: (Math.floor(i / 40) - 18.5) * 5.2,
      },
      rotation: { x: 0, y: (i % 8) * 0.4, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      variantSeed: cat.preset.seed,
    });
  }

  return {
    project: { ...project, roads, barriers, placements },
    optimization: DEFAULT_ISLAND_OPTIMIZATION,
  };
}

async function runPhase11Checks(): Promise<void> {
  ensureHeadlessCanvasShim();
  const t0 = performance.now();
  const { project, optimization } = buildDenseProject();

  // ------------------------------------------------------------------
  // CHECK 1: 3-stage cache-aware memory lifecycle (warm-up / 20 churn / teardown)
  // ------------------------------------------------------------------
  const harness = createWorldLifecycleHarness({ project, optimization, enableTextures: false });
  const progressLog: string[] = [];
  const result = await runCacheAwareMemoryVerification({
    harness,
    cycles: 20,
    onProgress: (p) => {
      progressLog.push(`${p.phase}:${p.cycle}/${p.cycles}`);
    },
  });

  const lifecycle = result.lifecycle;
  assert(progressLog.length > 20, `Expected progress callbacks for every cycle, got ${progressLog.length}`);
  assert(!lifecycle.aborted, 'Lifecycle run must not be aborted');
  assert(lifecycle.cycles === 20, `Expected 20 churn cycles, got ${lifecycle.cycles}`);
  assert(lifecycle.passed, `Memory lifecycle failed: ${lifecycle.stages.map((s) => `${s.id}=${s.summary}`).join(' | ')}`);
  assert(
    result.report.allPassed,
    `Verification report must pass every item: ${JSON.stringify(result.report.items.filter((i) => !i.passed))}`,
  );
  assert(
    lifecycle.teardownFinal.geometries === 0 &&
      lifecycle.teardownFinal.textures === 0 &&
      lifecycle.teardownFinal.materials === 0,
    `Teardown must return owned resources to 0, got ${JSON.stringify(lifecycle.teardownFinal)}`,
  );
  assert(
    lifecycle.maxSettledDelta.geometries === 0 && lifecycle.maxSettledDelta.textures === 0,
    `Settled resource drift after churn: ${JSON.stringify(lifecycle.maxSettledDelta)}`,
  );
  assert(
    lifecycle.maxPeakDelta.geometries === 0 && lifecycle.maxPeakDelta.textures === 0,
    `Peak resource growth across cycles: ${JSON.stringify(lifecycle.maxPeakDelta)}`,
  );
  assert(lifecycle.peak.geometries > 0 && lifecycle.peak.instances >= 1500, 'Peak snapshot must contain the dense world');

  // ------------------------------------------------------------------
  // CHECK 2: Baseline-derived performance budgets
  // ------------------------------------------------------------------
  assert(result.budgets.missing.length === 0, `Missing budget measurements: ${result.budgets.missing.join(', ')}`);
  assert(result.budgets.passed, `Performance budgets failed: ${JSON.stringify(result.budgets.results.filter((r) => !r.passed))}`);
  const measurements = harness.getMeasurements();
  assert(measurements.invariantViolations === 0, `Instancer invariant violations: ${measurements.invariantViolations}`);
  assert(
    measurements.batchedDrawCalls < measurements.estimatedSingleDrawCalls,
    `Expected draw-call reduction, got ${measurements.batchedDrawCalls} vs ${measurements.estimatedSingleDrawCalls}`,
  );

  // ------------------------------------------------------------------
  // CHECK 3: AbortSignal cancellation returns a partial, non-throwing report
  // ------------------------------------------------------------------
  const abortHarness = createWorldLifecycleHarness({ project, optimization, enableTextures: false });
  const controller = new AbortController();
  let abortedProgress = 0;
  const aborted = await runMemoryLifecycle({
    probe: abortHarness.getProbe(),
    warmup: () => abortHarness.build(),
    churn: (cycle) => abortHarness.churn(cycle),
    clear: () => abortHarness.clear(),
    teardown: () => abortHarness.teardown(),
    cycles: 20,
    signal: controller.signal,
    onProgress: (p) => {
      abortedProgress += 1;
      if (p.phase === 'churn' && p.cycle === 2) controller.abort();
    },
  });
  abortHarness.teardown();

  assert(aborted.aborted, 'Aborted run must report `aborted: true`');
  assert(!aborted.passed, 'Aborted run must not pass');
  assert(aborted.cycles < 20, `Aborted run should stop early, ran ${aborted.cycles} cycles`);
  assert(abortedProgress > 0, 'Progress must be emitted before abort');

  // ------------------------------------------------------------------
  // CHECK 4: Budget table integrity (Phase 0-derived, no fabricated metrics)
  // ------------------------------------------------------------------
  for (const budget of PHASE11_PERFORMANCE_BUDGETS) {
    assert(budget.budget > 0, `Budget ${budget.id} must be positive`);
    assert(budget.reference > 0, `Budget ${budget.id} must cite a recorded reference`);
    assert(budget.derivation.length > 20, `Budget ${budget.id} must document its derivation`);
  }

  const report = {
    lifecycle: {
      passed: lifecycle.passed,
      cycles: lifecycle.cycles,
      warmupMs: lifecycle.stages[0]?.durationMs,
      churnMs: lifecycle.stages[1]?.durationMs,
      teardownMs: lifecycle.stages[2]?.durationMs,
      baseline: lifecycle.baseline,
      peak: lifecycle.peak,
      teardownFinal: lifecycle.teardownFinal,
      maxSettledDelta: lifecycle.maxSettledDelta,
      maxPeakDelta: lifecycle.maxPeakDelta,
      avgCycleMs: +(lifecycle.cycleDurationsMs.reduce((a, b) => a + b, 0) / lifecycle.cycleDurationsMs.length).toFixed(1),
    },
    measurements,
    budgets: result.budgets.results.map((b) => ({
      id: b.id,
      measured: formatMetricValue(b.metric, b.measured),
      budget: formatMetricValue(b.metric, b.budget),
      passed: b.passed,
      headroom: +b.headroomRatio.toFixed(2),
    })),
    abort: { aborted: aborted.aborted, cycles: aborted.cycles },
    totalMs: Math.round(performance.now() - t0),
  };

  console.log('PHASE 11 MEMORY & PERFORMANCE CHECK PASSED');
  console.log(JSON.stringify(report, null, 2));
}

runPhase11Checks().catch((err) => {
  console.error(err instanceof Error ? err.stack ?? err.message : err);
  process.exit(1);
});
