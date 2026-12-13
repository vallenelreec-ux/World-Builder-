import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { computeTriCount } from '../core/GeometryUtils';
import { MaterialManager } from '../core/MaterialManager';
import { ResourceManager } from '../core/ResourceManager';
import { createRng } from '../core/SeededRandom';
import { exportGroupToGlbBuffer } from '../exporters/exportPipeline';
import {
  exportNativeProjectArchive,
  importNativeProjectArchive,
} from '../exporters/NativeProjectExporter';
import {
  RUNTIME_PACKAGE_FORMAT,
  exportGenericRuntimePackage,
  readRuntimePackageZip,
} from '../exporters/RuntimePackageExporter';
import { GENERATOR_REGISTRY } from '../studios/plantGenerator';
import type { BuildOptions, VerificationItem, VerificationReport } from '../types/lab';
import type { WorldProject } from '../types/world';
import {
  evaluatePerformanceBudgets,
  formatMetricValue,
  type PerformanceBudgetResult,
} from './PerformanceBudget';
import {
  runMemoryLifecycle,
  type MemoryLifecycleProgress,
  type MemoryLifecycleReport,
} from './MemoryLifecycleAuditor';
import type { WorldLifecycleHarness } from './WorldLifecycleHarness';

function geometryFingerprint(group: THREE.Group): { vertices: number; triangles: number; checksum: number } {
  let vertices = 0;
  let checksum = 0;
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.attributes.position;
    if (!pos) return;
    vertices += pos.count;
    const arr = pos.array as Float32Array;
    const step = Math.max(1, Math.floor(arr.length / 64));
    for (let i = 0; i < arr.length; i += step) {
      checksum += Math.round(arr[i] * 1000);
    }
    if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
      const inst = mesh as THREE.InstancedMesh;
      const matArr = inst.instanceMatrix.array as Float32Array;
      const mStep = Math.max(1, Math.floor(matArr.length / 64));
      for (let i = 0; i < matArr.length; i += mStep) {
        checksum += Math.round(matArr[i] * 1000);
      }
    }
  });
  return { vertices, triangles: computeTriCount(group.children), checksum };
}

export async function runVerificationSuite(params: {
  options: BuildOptions;
  seed: number;
  materials: MaterialManager;
  resources: ResourceManager;
  renderer: THREE.WebGLRenderer;
  activeRoot: THREE.Group;
  selectedVariant: number;
  variantCount: number;
}): Promise<VerificationReport> {
  const { options, seed, materials, resources, renderer, activeRoot, selectedVariant, variantCount } = params;
  const items: VerificationItem[] = [];

  // 1. Seed Determinism Parity
  const gA = new THREE.Group();
  const gB = new THREE.Group();
  try {
    const gen = GENERATOR_REGISTRY[options.type];
    const statsA = gen(createRng(seed), options, materials, gA);
    const statsB = gen(createRng(seed), options, materials, gB);
    const fpA = geometryFingerprint(gA);
    const fpB = geometryFingerprint(gB);
    const passed =
      statsA.instances === statsB.instances &&
      statsA.objects === statsB.objects &&
      fpA.vertices === fpB.vertices &&
      fpA.triangles === fpB.triangles &&
      fpA.checksum === fpB.checksum;
    items.push({
      id: 'determinism',
      label: 'Seed Determinism Parity',
      passed,
      summary: passed
        ? `Exact match (${fpA.triangles.toLocaleString()} tris · ${statsA.instances} instances)`
        : `Mismatch detected between builds for seed ${seed}`,
    });
  } finally {
    resources.disposeObjectTree(gA);
    resources.disposeObjectTree(gB);
  }

  // 2. Repeated Build & Dispose Memory Stability
  const beforeGeos = renderer.info.memory.geometries;
  const beforeTex = renderer.info.memory.textures;
  const scratch = new THREE.Group();
  const gen = GENERATOR_REGISTRY[options.type];
  for (let i = 0; i < 12; i++) {
    gen(createRng(seed + i * 31), options, materials, scratch);
    resources.clearGroup(scratch);
  }
  const afterGeos = renderer.info.memory.geometries;
  const afterTex = renderer.info.memory.textures;
  const dGeo = afterGeos - beforeGeos;
  const dTex = afterTex - beforeTex;
  const memPassed = dGeo === 0 && dTex === 0;
  items.push({
    id: 'memory',
    label: 'Resource Disposal (12 cycles)',
    passed: memPassed,
    summary: memPassed
      ? `Zero GPU leaks (Δgeos: 0, Δtextures: 0)`
      : `Memory delta after 12 cycles: Δgeos ${dGeo}, Δtextures ${dTex}`,
  });

  // 3. GLB Export & Re-Import Round-Trip Check
  let glbPassed = false;
  let glbSummary = '';
  try {
    const buffer = await exportGroupToGlbBuffer(
      activeRoot,
      `${options.type}-${seed}`,
      selectedVariant,
      variantCount,
    );
    const loader = new GLTFLoader();
    const gltf = await loader.parseAsync(buffer, '');
    let meshCount = 0;
    gltf.scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshCount++;
    });
    const reimportedTris = computeTriCount(gltf.scene.children);
    const box = new THREE.Box3().setFromObject(gltf.scene);
    const validBounds = !box.isEmpty();
    glbPassed = meshCount > 0 && reimportedTris > 0 && validBounds;
    glbSummary = glbPassed
      ? `${(buffer.byteLength / 1024).toFixed(1)} KB · ${meshCount} meshes · ${reimportedTris.toLocaleString()} tris`
      : 'Exported GLB parsed with empty geometry or invalid bounds';
    resources.disposeObjectTree(gltf.scene);
  } catch (err) {
    glbPassed = false;
    glbSummary = err instanceof Error ? err.message : 'GLB round-trip failed';
  }
  items.push({
    id: 'glb',
    label: 'GLB Export & Re-Import',
    passed: glbPassed,
    summary: glbSummary,
  });

  return {
    ranAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    allPassed: items.every((i) => i.passed),
    items,
  };
}

export interface CacheAwareMemoryVerificationResult {
  report: VerificationReport;
  lifecycle: MemoryLifecycleReport;
  budgets: {
    results: PerformanceBudgetResult[];
    missing: string[];
    /** Budgets intentionally not applicable to the current project content. */
    skipped: string[];
    passed: boolean;
  };
  measurements: Record<string, number>;
}

/**
 * Phase 11 gate: runs the 3-stage cache-aware memory lifecycle over a sample world harness
 * and scores the measured timings / draw calls / live memory against the Phase 0-derived
 * budgets. Supports `AbortSignal` cancellation and per-cycle progress callbacks.
 */
export async function runCacheAwareMemoryVerification(params: {
  harness: WorldLifecycleHarness;
  cycles?: number;
  signal?: AbortSignal;
  onProgress?: (progress: MemoryLifecycleProgress) => void;
}): Promise<CacheAwareMemoryVerificationResult> {
  const { harness, cycles = 20, signal, onProgress } = params;
  const items: VerificationItem[] = [];

  let coldBuildMs = 0;
  const lifecycle = await runMemoryLifecycle({
    probe: harness.getProbe(),
    warmup: () => {
      harness.build();
      if (coldBuildMs === 0) coldBuildMs = harness.getMeasurements().worldBuildMs;
    },
    churn: (cycle) => harness.churn(cycle),
    clear: () => harness.clear(),
    teardown: () => harness.teardown(),
    cycles,
    signal,
    onProgress,
  });

  for (const stage of lifecycle.stages) {
    items.push({
      id: `memory-${stage.id}`,
      label: stage.label,
      passed: stage.passed,
      summary: `${stage.summary} (${stage.durationMs} ms)`,
    });
  }

  const harnessMeasurements = harness.getMeasurements();
  const cycleMax = lifecycle.cycleDurationsMs.length
    ? Math.max(...lifecycle.cycleDurationsMs)
    : 0;

  const measurements: Record<string, number> = {
    'single-chunk-rebuild': harnessMeasurements.singleChunkRebuildMs,
    'world-build': coldBuildMs,
    'churn-cycle': cycleMax,
    'dense-world-draw-calls': harnessMeasurements.batchedDrawCalls,
    'geometry-bytes': lifecycle.peak.geometryBytes,
    'texture-bytes': lifecycle.peak.textureBytes,
    'mobile-memory-ceiling': lifecycle.peak.geometryBytes + lifecycle.peak.textureBytes,
  };

  // An empty project has no placements to batch: the draw-call budget is not applicable
  // rather than failed, and it must not be reported as an unmeasured regression.
  const skippedBudgets: string[] = [];
  if (harnessMeasurements.placements === 0) {
    skippedBudgets.push('dense-world-draw-calls');
    delete measurements['dense-world-draw-calls'];
  }

  const budgets = evaluatePerformanceBudgets(measurements);

  const hasPlacements = harnessMeasurements.placements > 0;
  items.push({
    id: 'instancer-invariants',
    label: 'ChunkInstancer Invariant Sweep (20 cycles)',
    passed:
      harnessMeasurements.invariantViolations === 0 &&
      (!hasPlacements || harnessMeasurements.batchedDrawCalls < harnessMeasurements.estimatedSingleDrawCalls),
    summary: hasPlacements
      ? `${harnessMeasurements.batchedDrawCalls} batched draw calls vs ${harnessMeasurements.estimatedSingleDrawCalls} per-placement · ${harnessMeasurements.invariantViolations} invariant violations`
      : `No placements in the active project · ${harnessMeasurements.invariantViolations} invariant violations`,
  });

  for (const budget of budgets.results) {
    const headroom = budget.headroomRatio >= 1 ? `${budget.headroomRatio.toFixed(2)}× headroom` : 'over budget';
    items.push({
      id: `budget-${budget.id}`,
      label: `Budget · ${budget.label}`,
      passed: budget.passed,
      summary: `${formatMetricValue(budget.metric, budget.measured)} / ${formatMetricValue(
        budget.metric,
        budget.budget,
      )} · ${headroom}`,
    });
  }

  for (const id of skippedBudgets) {
    items.push({
      id: `budget-${id}`,
      label: `Budget · ${id}`,
      passed: true,
      summary: 'Skipped: no placements in the active project',
    });
  }

  const unexplainedMissing = budgets.missing.filter((id) => !skippedBudgets.includes(id));
  if (unexplainedMissing.length > 0) {
    items.push({
      id: 'budget-coverage',
      label: 'Performance Budget Coverage',
      passed: false,
      summary: `Not measured: ${unexplainedMissing.join(', ')}${lifecycle.aborted ? ' (run cancelled)' : ''}`,
    });
  }

  return {
    report: {
      ranAt: lifecycle.ranAt,
      allPassed: !lifecycle.aborted && items.every((item) => item.passed),
      items,
    },
    lifecycle,
    budgets: {
      ...budgets,
      missing: unexplainedMissing,
      skipped: skippedBudgets,
      passed: unexplainedMissing.length === 0 && budgets.results.every((item) => item.passed),
    },
    measurements,
  };
}

export async function runWorldExportVerificationSuite(params: {
  project: WorldProject;
  chunkBuffers: Readonly<Record<string, ArrayBuffer>>;
  resolveCustomGlbBytes?: (customGlbId: string) => Promise<Uint8Array | ArrayBuffer | null>;
}): Promise<VerificationReport> {
  const { project, chunkBuffers, resolveCustomGlbBytes } = params;
  const items: VerificationItem[] = [];

  // 1. Native Export -> Re-Import Parity
  let nativePassed = false;
  let nativeSummary = '';
  try {
    const exported = exportNativeProjectArchive(project, chunkBuffers);
    const reimported = importNativeProjectArchive(exported.zipBytes);
    const origChunks = Object.keys(chunkBuffers);
    let bitExact = true;
    for (const key of origChunks) {
      const a = new Float32Array(chunkBuffers[key]);
      const bBuf = reimported.chunkBuffers[key];
      if (!bBuf || bBuf.byteLength !== a.byteLength) {
        bitExact = false;
        break;
      }
      const b = new Float32Array(bBuf);
      for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) {
          bitExact = false;
          break;
        }
      }
      if (!bitExact) break;
    }
    const metaMatch =
      reimported.project.metadata.id === project.metadata.id &&
      reimported.project.settings.seed === project.settings.seed &&
      reimported.project.placements.length === project.placements.length &&
      reimported.project.roads.length === project.roads.length &&
      reimported.project.barriers.length === project.barriers.length;
    nativePassed = bitExact && metaMatch;
    nativeSummary = nativePassed
      ? `${(exported.zipBytes.byteLength / 1024).toFixed(1)} KB · ${origChunks.length} chunks · exact ID/seed parity`
      : 'Native archive round-trip parity mismatch';
  } catch (err) {
    nativePassed = false;
    nativeSummary = err instanceof Error ? err.message : 'Native archive check failed';
  }
  items.push({
    id: 'native-roundtrip',
    label: 'Native Export -> Re-Import',
    passed: nativePassed,
    summary: nativeSummary,
  });

  // 2. Generic Runtime Package + Neutral Reference Reader
  let runtimePassed = false;
  let runtimeSummary = '';
  try {
    const pkg = await exportGenericRuntimePackage(project, chunkBuffers, {
      resolveCustomGlbBytes,
    });
    const parsed = readRuntimePackageZip(pkg.zipBytes);
    runtimePassed =
      parsed.manifest.format === RUNTIME_PACKAGE_FORMAT &&
      parsed.validation.passed &&
      parsed.validation.resolvedPlacements === parsed.validation.totalPlacements &&
      parsed.chunks.size === pkg.manifest.stats.chunkCount;
    runtimeSummary = runtimePassed
      ? `${(pkg.zipBytes.byteLength / 1024).toFixed(1)} KB · ${parsed.chunks.size} chunks · ${parsed.validation.resolvedPlacements}/${parsed.validation.totalPlacements} assets resolved`
      : `Errors: ${parsed.validation.errors.join('; ') || 'chunk/manifest mismatch'}`;
  } catch (err) {
    runtimePassed = false;
    runtimeSummary = err instanceof Error ? err.message : 'Runtime package verification failed';
  }
  items.push({
    id: 'runtime-package',
    label: 'Generic Runtime Package + Neutral Reader',
    passed: runtimePassed,
    summary: runtimeSummary,
  });

  return {
    ranAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    allPassed: items.every((i) => i.passed),
    items,
  };
}
