import * as THREE from 'three';

/**
 * Phase 11 — Cache-Aware Memory Lifecycle Auditor.
 *
 * Three stages, per `V8.2-IMPLEMENTATION-ROADMAP.md`:
 *  1. `warmup`   — build a full sample world once, then clear it, so shared caches
 *                  (`MaterialManager`, ground textures, road textures, template caches)
 *                  reach a stable reference point (`baseline`).
 *  2. `churn`    — `20` cycles of build + local edits + clear. Both the peak (live world)
 *                  and settled (after clear) snapshots must not drift beyond tolerance.
 *  3. `teardown` — dispose every manager and the shared pools; live resources must reach `0`.
 *
 * The auditor is renderer-agnostic: it reads a `ResourceProbe`. Two probes ship here:
 *  - `createSceneResourceProbe(...)` counts unique geometries/materials/textures reachable
 *    from live scene roots (works headless in Node and in the browser).
 *  - `createRendererResourceProbe(...)` reads `renderer.info.memory` (GPU-side truth once
 *    resources have been uploaded by an actual render pass).
 * No global prototype patching, no `Math.random()`, no wall-clock IDs.
 */

export interface ResourceSnapshot {
  geometries: number;
  materials: number;
  textures: number;
  /** Sum of attribute + index byte lengths of unique live geometries. */
  geometryBytes: number;
  /** Approximate decoded RGBA byte size of unique live textures. */
  textureBytes: number;
  meshes: number;
  instances: number;
}

export interface ResourceProbe {
  sample(): ResourceSnapshot;
}

export interface ResourceDelta {
  geometries: number;
  materials: number;
  textures: number;
  geometryBytes: number;
  textureBytes: number;
}

export type MemoryLifecyclePhase = 'warmup' | 'churn' | 'teardown';

export interface MemoryLifecycleProgress {
  phase: MemoryLifecyclePhase;
  cycle: number;
  cycles: number;
  elapsedMs: number;
  message: string;
}

export interface MemoryLifecycleStageResult {
  id: MemoryLifecyclePhase;
  label: string;
  passed: boolean;
  durationMs: number;
  summary: string;
}

export interface MemoryLifecycleReport {
  ranAt: string;
  passed: boolean;
  aborted: boolean;
  cycles: number;
  baseline: ResourceSnapshot;
  settled: ResourceSnapshot;
  teardownFinal: ResourceSnapshot;
  /** Largest positive drift of the post-clear snapshot versus the warm-up baseline. */
  maxSettledDelta: ResourceDelta;
  /** Largest positive drift of the peak (live world) snapshot versus cycle `1` peak. */
  maxPeakDelta: ResourceDelta;
  peak: ResourceSnapshot;
  cycleDurationsMs: number[];
  stages: MemoryLifecycleStageResult[];
}

const EMPTY_SNAPSHOT: ResourceSnapshot = {
  geometries: 0,
  materials: 0,
  textures: 0,
  geometryBytes: 0,
  textureBytes: 0,
  meshes: 0,
  instances: 0,
};

const ZERO_DELTA: ResourceDelta = {
  geometries: 0,
  materials: 0,
  textures: 0,
  geometryBytes: 0,
  textureBytes: 0,
};

/** Material slots that can hold a `THREE.Texture`. */
const TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'alphaMap',
  'aoMap',
  'bumpMap',
  'displacementMap',
  'lightMap',
  'envMap',
  'specularMap',
  'clearcoatMap',
  'clearcoatNormalMap',
  'clearcoatRoughnessMap',
  'sheenColorMap',
  'sheenRoughnessMap',
  'transmissionMap',
  'thicknessMap',
  'iridescenceMap',
  'iridescenceThicknessMap',
] as const;

function asTexture(value: unknown): THREE.Texture | null {
  const tex = value as THREE.Texture | null;
  return tex && (tex as THREE.Texture).isTexture ? (tex as THREE.Texture) : null;
}

function imageBytes(tex: THREE.Texture): number {
  const image = tex.image as { width?: number; height?: number } | undefined;
  const width = image?.width ?? 0;
  const height = image?.height ?? 0;
  if (width > 0 && height > 0) return width * height * 4;
  return 0;
}

function arrayBytes(arr: ArrayLike<number> | undefined): number {
  if (!arr) return 0;
  const byteLength = (arr as { byteLength?: number }).byteLength;
  return typeof byteLength === 'number' ? byteLength : arr.length * 4;
}

function geometryBytes(geo: THREE.BufferGeometry): number {
  let total = 0;
  for (const attr of Object.values(geo.attributes)) {
    total += arrayBytes((attr as THREE.BufferAttribute).array as ArrayLike<number> | undefined);
  }
  const index = geo.index;
  if (index) {
    total += arrayBytes(index.array as ArrayLike<number> | undefined);
  }
  return total;
}

/**
 * Counts unique resources reachable from the supplied scene roots. A resource that is
 * created and dropped without `dispose()` stays invisible here but is caught by the
 * renderer probe inside the app; a resource kept alive by a manager after `clear()` is
 * counted as a drift, which is exactly the regression this stage must detect.
 */
export function createSceneResourceProbe(roots: readonly THREE.Object3D[]): ResourceProbe {
  return {
    sample(): ResourceSnapshot {
      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      const textures = new Set<THREE.Texture>();
      let meshes = 0;
      let instances = 0;

      for (const root of roots) {
        root.traverse((node) => {
          const mesh = node as THREE.Mesh & { isInstancedMesh?: boolean; count?: number };
          if (mesh.isMesh && mesh.geometry) {
            meshes += 1;
            geometries.add(mesh.geometry);
            if (mesh.isInstancedMesh && typeof mesh.count === 'number') {
              instances += mesh.count;
            }
          }
          const mat = (node as THREE.Mesh).material;
          if (!mat) return;
          const list = Array.isArray(mat) ? mat : [mat];
          for (const m of list) {
            if (!m) continue;
            materials.add(m);
            for (const slot of TEXTURE_SLOTS) {
              const tex = asTexture((m as unknown as Record<string, unknown>)[slot]);
              if (tex) textures.add(tex);
            }
          }
        });
      }

      let gBytes = 0;
      geometries.forEach((g) => {
        gBytes += geometryBytes(g);
      });
      let tBytes = 0;
      textures.forEach((t) => {
        tBytes += imageBytes(t);
      });

      return {
        geometries: geometries.size,
        materials: materials.size,
        textures: textures.size,
        geometryBytes: gBytes,
        textureBytes: tBytes,
        meshes,
        instances,
      };
    },
  };
}

/**
 * Reads authoritative GPU counters from `renderer.info.memory`. Values only move once the
 * renderer has uploaded/deleted a resource, so this probe must be sampled after a render.
 */
export function createRendererResourceProbe(renderer: {
  info: { memory: { geometries: number; textures: number } };
}): ResourceProbe {
  return {
    sample(): ResourceSnapshot {
      const memory = renderer.info.memory;
      return {
        ...EMPTY_SNAPSHOT,
        geometries: memory.geometries,
        textures: memory.textures,
      };
    },
  };
}

export function diffResourceSnapshots(before: ResourceSnapshot, after: ResourceSnapshot): ResourceDelta {
  return {
    geometries: after.geometries - before.geometries,
    materials: after.materials - before.materials,
    textures: after.textures - before.textures,
    geometryBytes: after.geometryBytes - before.geometryBytes,
    textureBytes: after.textureBytes - before.textureBytes,
  };
}

export function maxResourceDelta(a: ResourceDelta, b: ResourceDelta): ResourceDelta {
  return {
    geometries: Math.max(a.geometries, b.geometries),
    materials: Math.max(a.materials, b.materials),
    textures: Math.max(a.textures, b.textures),
    geometryBytes: Math.max(a.geometryBytes, b.geometryBytes),
    textureBytes: Math.max(a.textureBytes, b.textureBytes),
  };
}

export interface MemoryLifecycleHooks {
  probe: ResourceProbe;
  /** Stage 1: build the sample world once (assets, terrain, water, roads, barriers, placements). */
  warmup: () => void | Promise<void>;
  /** Stage 2 iteration: mutate the live world (sculpt, instancer churn, road/asset edits). */
  churn: (cycle: number) => void | Promise<void>;
  /** Removes/disposes the per-cycle world while keeping shared caches alive. */
  clear: () => void | Promise<void>;
  /** Stage 3: full teardown of every manager and shared pool. */
  teardown: () => void | Promise<void>;
  cycles?: number;
  signal?: AbortSignal;
  onProgress?: (progress: MemoryLifecycleProgress) => void;
  /** Allowed settled drift per cycle (defaults to `0` for every counter). */
  tolerance?: Partial<ResourceDelta>;
}

function positive(delta: ResourceDelta, tolerance: ResourceDelta): boolean {
  return (
    Math.max(0, delta.geometries) <= tolerance.geometries &&
    Math.max(0, delta.materials) <= tolerance.materials &&
    Math.max(0, delta.textures) <= tolerance.textures &&
    Math.max(0, delta.geometryBytes) <= tolerance.geometryBytes &&
    Math.max(0, delta.textureBytes) <= tolerance.textureBytes
  );
}

function formatDelta(delta: ResourceDelta): string {
  const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;
  return `Δgeos ${delta.geometries}, Δmats ${delta.materials}, Δtex ${delta.textures}, ΔgeoMem ${kb(
    delta.geometryBytes,
  )}, ΔtexMem ${kb(delta.textureBytes)}`;
}

/**
 * Executes the three-stage lifecycle test. Never throws on a failed assertion — the caller
 * inspects `report.passed`. An aborted run returns the completed portion with `aborted: true`.
 */
export async function runMemoryLifecycle(hooks: MemoryLifecycleHooks): Promise<MemoryLifecycleReport> {
  const cycles = Math.max(1, Math.round(hooks.cycles ?? 20));
  const tolerance: ResourceDelta = { ...ZERO_DELTA, ...(hooks.tolerance ?? {}) };
  const stages: MemoryLifecycleStageResult[] = [];
  const cycleDurationsMs: number[] = [];
  const startedAt = performance.now();
  const elapsed = () => Math.round(performance.now() - startedAt);

  let aborted = false;
  let baseline: ResourceSnapshot = EMPTY_SNAPSHOT;
  let settled: ResourceSnapshot = EMPTY_SNAPSHOT;
  let peak: ResourceSnapshot = EMPTY_SNAPSHOT;
  let teardownFinal: ResourceSnapshot = EMPTY_SNAPSHOT;
  let maxSettledDelta: ResourceDelta = { ...ZERO_DELTA };
  let maxPeakDelta: ResourceDelta = { ...ZERO_DELTA };

  const isAborted = (): boolean => hooks.signal?.aborted === true;

  // Stage 1 — warm-up + reference point after shared caches stabilized.
  const warmupStart = performance.now();
  hooks.onProgress?.({ phase: 'warmup', cycle: 0, cycles, elapsedMs: elapsed(), message: 'Building sample world' });
  await hooks.warmup();
  peak = hooks.probe.sample();
  await hooks.clear();
  baseline = hooks.probe.sample();
  const warmupMs = Math.round(performance.now() - warmupStart);
  stages.push({
    id: 'warmup',
    label: 'Stage 1 — Warm-up & Cache Baseline',
    passed: true,
    durationMs: warmupMs,
    summary: `Baseline settled at ${baseline.geometries} geos / ${baseline.materials} mats / ${baseline.textures} tex (${(
      (baseline.geometryBytes + baseline.textureBytes) /
      (1024 * 1024)
    ).toFixed(2)} MB)`,
  });

  // Stage 2 — 20 churn cycles.
  const churnStart = performance.now();
  let churnPassed = true;
  for (let cycle = 1; cycle <= cycles; cycle++) {
    if (isAborted()) {
      aborted = true;
      break;
    }
    hooks.onProgress?.({
      phase: 'churn',
      cycle,
      cycles,
      elapsedMs: elapsed(),
      message: `Churn cycle ${cycle}/${cycles}: build + edit + clear`,
    });

    const cycleStart = performance.now();
    await hooks.warmup();
    if (isAborted()) {
      aborted = true;
      break;
    }
    await hooks.churn(cycle);
    if (isAborted()) {
      aborted = true;
      break;
    }

    const peakSample = hooks.probe.sample();
    maxPeakDelta = maxResourceDelta(maxPeakDelta, diffResourceSnapshots(peak, peakSample));

    await hooks.clear();
    const settledSample = hooks.probe.sample();
    const delta = diffResourceSnapshots(baseline, settledSample);
    maxSettledDelta = maxResourceDelta(maxSettledDelta, delta);
    settled = settledSample;
    cycleDurationsMs.push(Math.round(performance.now() - cycleStart));

    if (!positive(delta, tolerance)) {
      churnPassed = false;
      stages.push({
        id: 'churn',
        label: `Stage 2 — Churn Cycles (1–${cycles})`,
        passed: false,
        durationMs: Math.round(performance.now() - churnStart),
        summary: `Resource drift after cycle ${cycle} vs post-warm-up baseline — ${formatDelta(delta)}`,
      });
      break;
    }
  }

  if (!aborted && churnPassed) {
    const churnMs = Math.round(performance.now() - churnStart);
    const avg = cycleDurationsMs.length
      ? (cycleDurationsMs.reduce((sum, v) => sum + v, 0) / cycleDurationsMs.length).toFixed(1)
      : '0.0';
    stages.push({
      id: 'churn',
      label: `Stage 2 — Churn Cycles (1–${cycles})`,
      passed: maxPeakDelta.geometries <= tolerance.geometries && maxPeakDelta.textures <= tolerance.textures,
      durationMs: churnMs,
      summary: `${cycleDurationsMs.length} cycles · avg ${avg} ms · settled ${formatDelta(
        maxSettledDelta,
      )} · peak ${formatDelta(maxPeakDelta)}`,
    });
  }

  // Stage 3 — full teardown back to zero owned GPU resources.
  const teardownStart = performance.now();
  if (!aborted) {
    hooks.onProgress?.({ phase: 'teardown', cycle: cycles, cycles, elapsedMs: elapsed(), message: 'Disposing managers and shared pools' });
    await hooks.teardown();
    teardownFinal = hooks.probe.sample();
  }
  const teardownMs = Math.round(performance.now() - teardownStart);
  const teardownZero =
    teardownFinal.geometries === 0 && teardownFinal.textures === 0 && teardownFinal.materials === 0;
  stages.push({
    id: 'teardown',
    label: 'Stage 3 — Full Teardown',
    passed: aborted ? false : teardownZero,
    durationMs: teardownMs,
    summary: aborted
      ? 'Cancelled before teardown'
      : teardownZero
        ? 'All manager-owned geometry / material / texture references released (0/0/0)'
        : `Residual after disposeAll(): ${teardownFinal.geometries} geos / ${teardownFinal.materials} mats / ${teardownFinal.textures} tex`,
  });

  const passed = !aborted && stages.every((stage) => stage.passed);

  return {
    ranAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    passed,
    aborted,
    cycles: cycleDurationsMs.length,
    baseline,
    settled,
    teardownFinal,
    maxSettledDelta,
    maxPeakDelta,
    peak,
    cycleDurationsMs,
    stages,
  };
}
