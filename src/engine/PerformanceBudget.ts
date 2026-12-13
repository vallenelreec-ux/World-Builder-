/**
 * Phase 11 — Baseline-driven performance budgets.
 *
 * Every budget below is derived from a measurement that is already recorded in
 * `conversation.md` (Phase 0 baseline, Phase 4 terrain timings, Phase 9 instancer
 * draw-call reduction). Nothing here invents a measured figure: the numbers are
 * *targets* with an explicit derivation, and the auditor reports measured values
 * next to them. Browser/Android-only metrics stay marked `[PENDING LIVE PROFILING]`
 * until they are actually sampled from a running WebGL session.
 */

export type PerformanceMetric = 'ms' | 'count' | 'bytes';

export interface PerformanceBudget {
  id: string;
  label: string;
  metric: PerformanceMetric;
  /** Hard ceiling the measurement must not exceed. */
  budget: number;
  /** Recorded baseline the ceiling was derived from. */
  reference: number;
  derivation: string;
}

export interface PerformanceBudgetResult {
  id: string;
  label: string;
  metric: PerformanceMetric;
  measured: number;
  budget: number;
  passed: boolean;
  /** `budget / measured` for ceilings; `< 1` means the measurement is over budget. */
  headroomRatio: number;
  derivation: string;
}

const KiB = 1024;
const MiB = 1024 * 1024;

export const PHASE11_PERFORMANCE_BUDGETS: readonly PerformanceBudget[] = [
  {
    id: 'single-chunk-rebuild',
    label: 'Single Dirty Chunk Rebuild',
    metric: 'ms',
    budget: 16,
    reference: 3.66,
    derivation:
      'Phase 4 measured a Balanced 64 m single-chunk build at 3.66 ms; ceiling is one 60 Hz frame (16.67 ms).',
  },
  {
    id: 'world-build',
    label: 'Full Sample World Build (cold)',
    metric: 'ms',
    budget: 3000,
    reference: 621,
    derivation:
      'Phase 0: IslandBuilder 171.54 ms + IslandInfrastructure cold sync 215.21 ms + 64 chunks × 3.66 ms ≈ 621 ms; ceiling allows 5× mobile headroom.',
  },
  {
    id: 'churn-cycle',
    label: 'Churn Cycle (build + edit + clear)',
    metric: 'ms',
    budget: 1500,
    reference: 75,
    derivation:
      '20 cycles must finish inside a 30 s interactive budget (1500 ms each); reference is 1/20 of that budget.',
  },
  {
    id: 'dense-world-draw-calls',
    label: 'Dense World Draw Calls (1,500+ assets)',
    metric: 'count',
    budget: 256,
    reference: 64,
    derivation:
      'Phase 9 batched 1,500 assets into 64 InstancedMesh draw calls (vs 3,000 per-placement); ceiling keeps ≥ 6 instances per draw call.',
  },
  {
    id: 'geometry-bytes',
    label: 'Peak Live Geometry Memory',
    metric: 'bytes',
    budget: 12 * MiB,
    reference: 2.23 * MiB,
    derivation:
      '12 chunks × 4,225 vertices × 44 B (pos+normal+uv+color) ≈ 2.23 MiB; ceiling is 5× for buildings, props and instanced batches.',
  },
  {
    id: 'texture-bytes',
    label: 'Peak Live Texture Memory',
    metric: 'bytes',
    budget: 16 * MiB,
    reference: 3 * MiB,
    derivation:
      '512×512 RGBA PBR sets (diffuse + normal + roughness ≈ 1 MB per set, 3 sets) ≈ 3 MiB; ceiling is 5× for biome/road texture variety.',
  },
  {
    id: 'mobile-memory-ceiling',
    label: 'Total Live Resource Memory (mobile ceiling)',
    metric: 'bytes',
    budget: 64 * MiB,
    reference: 5.2 * MiB,
    derivation:
      'Low-end phone WebGL budget of 64 MiB for one world; reference is the sum of the geometry and texture references above.',
  },
];

/** Metrics owned by a live WebGL session and therefore not measurable headlessly. */
export const PENDING_LIVE_PROFILING_METRICS = [
  'browser-fps',
  'android-fps',
  'gpu-draw-calls',
  'gpu-geometries',
  'gpu-textures',
] as const;

export function formatMetricValue(metric: PerformanceMetric, value: number): string {
  switch (metric) {
    case 'ms':
      return `${value.toFixed(2)} ms`;
    case 'count':
      return `${Math.round(value)}`;
    case 'bytes':
      return value >= MiB ? `${(value / MiB).toFixed(2)} MiB` : `${(value / KiB).toFixed(1)} KiB`;
  }
}

/**
 * Compares measured values against the budgets. Missing measurements are reported as
 * `skipped` (not passed) so a partial run can never masquerade as a green gate.
 */
export function evaluatePerformanceBudgets(
  measured: Readonly<Record<string, number>>,
  budgets: readonly PerformanceBudget[] = PHASE11_PERFORMANCE_BUDGETS,
): { results: PerformanceBudgetResult[]; missing: string[]; passed: boolean } {
  const results: PerformanceBudgetResult[] = [];
  const missing: string[] = [];

  for (const budget of budgets) {
    const value = measured[budget.id];
    if (value === undefined || Number.isNaN(value)) {
      missing.push(budget.id);
      continue;
    }
    const passed = value <= budget.budget;
    results.push({
      id: budget.id,
      label: budget.label,
      metric: budget.metric,
      measured: value,
      budget: budget.budget,
      passed,
      headroomRatio: value > 0 ? budget.budget / value : Number.POSITIVE_INFINITY,
      derivation: budget.derivation,
    });
  }

  return {
    results,
    missing,
    passed: missing.length === 0 && results.every((item) => item.passed),
  };
}
