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
