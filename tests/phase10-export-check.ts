import fs from 'node:fs';
import path from 'node:path';
import { MemoryWorldProjectBackend, WorldProjectStorage } from '../src/core/WorldProjectStorage';
import { createWorldFromPreset } from '../src/world/WorldPresets';
import { WorldStore } from '../src/world/WorldStore';
import { WORLD_LAYER_IDS } from '../src/world/WorldLayers';
import { HeightField } from '../src/terrain/HeightField';
import { HeightFieldTerrainSampler } from '../src/terrain/TerrainSampler';
import { carveWaterFeaturesIntoHeightField } from '../src/water/RiverCarver';
import { createBiomeDefinition, createCircularBiomeBoundary } from '../src/biomes/BiomeEngine';
import { STARTER_NATURE_CATALOG } from '../src/nature/VegetationCluster';
import { DEFAULT_NATURE_BRUSH, NaturePainter } from '../src/nature/NaturePainter';
import { ExclusionMask } from '../src/world/ExclusionMask';
import { readZipEntries } from '../src/core/ZipArchive';
import {
  exportNativeProjectArchive,
  exportNativeProjectJsonBundle,
  importNativeProjectArchive,
  importNativeProjectFromBytesOrText,
} from '../src/exporters/NativeProjectExporter';
import {
  RUNTIME_PACKAGE_FORMAT,
  exportGenericRuntimePackage,
  readRuntimePackageZip,
} from '../src/exporters/RuntimePackageExporter';
import { runWorldExportVerificationSuite } from '../src/engine/VerificationSuite';
import type { WorldPlacement } from '../src/types/world';

function assert(cond: unknown, message: string): void {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

function buildTestGlbBytes(): Uint8Array {
  // Valid minimal GLB binary container header + JSON chunk for CRC/archive tests
  const jsonText = JSON.stringify({ asset: { version: '2.0', generator: 'phase10-test' } });
  const padLen = Math.ceil(jsonText.length / 4) * 4;
  const totalLen = 12 + 8 + padLen;
  const bytes = new Uint8Array(totalLen);
  const dv = new DataView(bytes.buffer);
  dv.setUint32(0, 0x46546c67, true); // 'glTF'
  dv.setUint32(4, 2, true);
  dv.setUint32(8, totalLen, true);
  dv.setUint32(12, padLen, true);
  dv.setUint32(16, 0x4e4f534a, true); // 'JSON'
  const enc = new TextEncoder().encode(jsonText);
  bytes.set(enc, 20);
  for (let i = enc.length; i < padLen; i++) bytes[20 + i] = 0x20;
  return bytes;
}

async function runPhase10Checks(): Promise<void> {
  const t0 = performance.now();

  const storage = new WorldProjectStorage(new MemoryWorldProjectBackend());
  const { project: baseProj } = createWorldFromPreset({
    preset: 'twin',
    name: 'Phase 10 Export Harbor',
    width: 256,
    length: 192,
    seaLevel: 0,
    terrainResolution: 'balanced',
    chunkSize: 64,
    seed: 9021,
  });

  const store = new WorldStore({
    initialProject: baseProj,
    storage,
    autosaveEnabled: false,
  });

  // Add river, lake, road, barrier, biomes, nature, builtin building, custom GLB & marker
  store.addRiver({
    id: store.allocateStableId('river'),
    name: 'Harbor Brook',
    layerId: WORLD_LAYER_IDS.WATER,
    points: [
      { x: -72, z: -26 },
      { x: -45, z: 0 },
      { x: -30, z: 24 },
    ],
    width: 4.5,
    depth: 1.4,
    bankWidth: 3.0,
    carveTerrain: true,
    waterLevelOffset: -0.25,
    flowSpeed: 1.1,
    seed: 101,
  });

  store.addRoad({
    id: store.allocateStableId('road'),
    name: 'Trade Cobble',
    style: 'cobble',
    width: 4.2,
    curbs: true,
    points: [
      { x: 25, z: -22 },
      { x: 52, z: -8 },
      { x: 75, z: 14 },
    ],
  });

  store.addBarrier({
    id: store.allocateStableId('barrier'),
    name: 'Harbor Fence',
    style: 'wood_fence',
    closed: false,
    height: 1.3,
    spacing: 2.2,
    points: [
      { x: 30, z: 22 },
      { x: 58, z: 24 },
    ],
  });

  const forestBiome = createBiomeDefinition({
    id: store.allocateStableId('biome'),
    name: 'West Pine Grove',
    preset: 'forest',
    boundary: createCircularBiomeBoundary(-55, 0, 42, 16),
    seed: 551,
  });
  store.addBiome(forestBiome);

  const projBeforeChunks = store.getProject();
  const hf = new HeightField(projBeforeChunks.settings);
  hf.populateFromIslands(projBeforeChunks.islands);
  const carved = carveWaterFeaturesIntoHeightField(
    hf,
    projBeforeChunks.water.rivers,
    projBeforeChunks.water.lakes,
  );
  const exportedHf = hf.exportChunkBuffers();
  store.syncTerrainChunkBuffers(exportedHf.buffers, exportedHf.docs, false);

  const sampler = new HeightFieldTerrainSampler(hf);
  const mask = new ExclusionMask();
  mask.syncFromProject(store.getProject(), { waterMask: carved.waterMask, terrainSampler: sampler });

  // Paint nature cluster + place building + custom GLB + marker
  const painted = NaturePainter.paintStroke({
    project: store.getProject(),
    centerX: -58,
    centerZ: -12,
    brush: {
      ...DEFAULT_NATURE_BRUSH,
      presetId: STARTER_NATURE_CATALOG[0].id,
      radius: 16,
      density: 60,
      seed: 77,
    },
    savedPresets: [],
    sampler,
    exclusionMask: mask,
    allocateId: (p) => store.allocateStableId(p),
    strokeCounter: 1,
  });
  store.addPlacements(painted.added, 'Seed Phase 10 Nature');

  const buildingPlacement: WorldPlacement = {
    id: store.allocateStableId('obj'),
    assetId: 'builtin-cabin',
    presetId: 'builtin-cabin',
    presetName: 'Timber Cabin',
    layerId: WORLD_LAYER_IDS.BUILDINGS,
    kind: 'building',
    position: { x: 54, y: sampler.getHeightAt(54, 4), z: 4 },
    rotation: { x: 0, y: 0.45, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    variantSeed: 202,
    footprintRadius: 3.4,
  };

  const customGlbId = 'glb-custom-phase10-shrine';
  const customGlbBytes = buildTestGlbBytes();
  const customGlbPlacement: WorldPlacement = {
    id: store.allocateStableId('obj'),
    assetId: customGlbId,
    presetId: customGlbId,
    presetName: 'Phase 10 Shrine GLB',
    preset: {
      format: 'environment-asset-recipe-v7',
      generatorVersion: '7.3.0',
      renderStrategy: 'instanced-glb',
      type: 'glb',
      species: 'generic',
      seed: 88,
      variantSeeds: [88],
      size: 1,
      density: 60,
      detail: 2,
      palette: 'forest',
      season: 'summer',
      hueJitter: 0.05,
      locks: { size: false, density: false, color: false },
      customGlbId,
      customGlbName: 'Phase 10 Shrine GLB',
      customGlbScale: 1,
    },
    layerId: WORLD_LAYER_IDS.BUILDINGS,
    kind: 'building',
    position: { x: 42, y: sampler.getHeightAt(42, -16), z: -16 },
    rotation: { x: 0, y: 1.2, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    variantSeed: 303,
    footprintRadius: 2.2,
  };

  store.addPlacements([buildingPlacement, customGlbPlacement], 'Place test structures');
  const originalProject = store.getProject();
  const originalBuffers = store.getChunkBuffers();

  // 1. Native Project Export -> Re-Import Parity (ZIP Archive + JSON Bundle)
  const nativeZip = exportNativeProjectArchive(originalProject, originalBuffers);
  const nativeReimport = importNativeProjectArchive(nativeZip.zipBytes);
  assert(
    nativeReimport.project.metadata.id === originalProject.metadata.id,
    'Native ZIP re-import preserved project metadata ID',
  );
  assert(
    nativeReimport.project.metadata.nextEntityCounter === originalProject.metadata.nextEntityCounter,
    'Native ZIP re-import preserved nextEntityCounter',
  );
  assert(
    nativeReimport.project.settings.seed === originalProject.settings.seed &&
      nativeReimport.project.settings.width === originalProject.settings.width &&
      nativeReimport.project.settings.length === originalProject.settings.length,
    'Native ZIP re-import preserved seed and world dimensions',
  );
  assert(
    nativeReimport.project.placements.length === originalProject.placements.length &&
      nativeReimport.project.roads.length === originalProject.roads.length &&
      nativeReimport.project.barriers.length === originalProject.barriers.length &&
      nativeReimport.project.biomes.length === originalProject.biomes.length &&
      nativeReimport.project.water.rivers.length === originalProject.water.rivers.length,
    'Native ZIP re-import preserved exact counts of placements, roads, barriers, biomes, and rivers',
  );

  const origChunkKeys = Object.keys(originalBuffers);
  assert(origChunkKeys.length === 12, `Expected 4x3 = 12 chunks, got ${origChunkKeys.length}`);
  for (const key of origChunkKeys) {
    const a = new Float32Array(originalBuffers[key]);
    const b = new Float32Array(nativeReimport.chunkBuffers[key]);
    assert(a.length === b.length, `Native chunk length mismatch on ${key}`);
    for (let i = 0; i < a.length; i++) {
      assert(a[i] === b[i], `Native chunk Float32 mismatch on ${key}[${i}]`);
    }
  }

  // Test JSON Bundle & unified auto-detector import
  const nativeJson = exportNativeProjectJsonBundle(originalProject, originalBuffers);
  const reimportedFromJson = importNativeProjectFromBytesOrText(nativeJson.json);
  assert(
    reimportedFromJson.project.metadata.id === originalProject.metadata.id &&
      Object.keys(reimportedFromJson.chunkBuffers).length === origChunkKeys.length,
    'Native JSON bundle export/re-import preserved ID and chunk count',
  );

  // 2. Generic Runtime Package (`island-world-runtime-v1`) + Neutral Reader
  const runtimePkg = await exportGenericRuntimePackage(originalProject, originalBuffers, {
    includeEmbeddedGlbs: true,
    resolveCustomGlbBytes: async (id) => (id === customGlbId ? customGlbBytes : null),
  });
  const zipEntries = readZipEntries(runtimePkg.zipBytes);
  assert(zipEntries.has('manifest.json'), 'Runtime ZIP has manifest.json');
  assert(zipEntries.has('assets/asset-manifest.json'), 'Runtime ZIP has assets/asset-manifest.json');
  assert(
    zipEntries.has(`assets/models/${customGlbId}.glb`),
    'Runtime ZIP embedded custom GLB binary',
  );

  const parsedRuntime = readRuntimePackageZip(runtimePkg.zipBytes);
  assert(
    parsedRuntime.manifest.format === RUNTIME_PACKAGE_FORMAT && parsedRuntime.manifest.formatVersion === 1,
    'Manifest matches island-world-runtime-v1',
  );
  assert(parsedRuntime.validation.passed, `Runtime validation errors: ${parsedRuntime.validation.errors.join(', ')}`);
  assert(
    parsedRuntime.validation.resolvedPlacements === originalProject.placements.length &&
      parsedRuntime.validation.resolvedPlacements === parsedRuntime.validation.totalPlacements,
    `All placements resolved against asset manifest (${parsedRuntime.validation.resolvedPlacements}/${parsedRuntime.validation.totalPlacements})`,
  );
  assert(
    parsedRuntime.chunks.size === 12 && parsedRuntime.validation.verifiedChunkCount === 12,
    'All 12 binary terrain chunks validated via Neutral Reference Reader',
  );

  const embeddedParsedGlb = parsedRuntime.embeddedGlbs.get(`assets/models/${customGlbId}.glb`);
  assert(
    embeddedParsedGlb && embeddedParsedGlb.byteLength === customGlbBytes.byteLength,
    'Embedded custom GLB length preserved cleanly',
  );

  // Verify exportable layer flag filtering in RuntimePackageExporter
  store.setLayerState(WORLD_LAYER_IDS.BUILDINGS, { exportable: false });
  const filteredPkg = await exportGenericRuntimePackage(store.getProject(), store.getChunkBuffers(), {
    respectLayerExportFlags: true,
  });
  const filteredParsed = readRuntimePackageZip(filteredPkg.zipBytes);
  assert(filteredParsed.validation.passed, 'Filtered runtime package still passes Neutral Reader checks');
  assert(
    filteredParsed.placements.every((p) => p.layerId !== WORLD_LAYER_IDS.BUILDINGS),
    'Runtime export respected exportable=false on Buildings layer',
  );
  store.undo();

  // 3. VerificationSuite world export check
  const suiteReport = await runWorldExportVerificationSuite({
    project: originalProject,
    chunkBuffers: originalBuffers,
    resolveCustomGlbBytes: async (id) => (id === customGlbId ? customGlbBytes : null),
  });
  assert(suiteReport.allPassed, `VerificationSuite failed: ${JSON.stringify(suiteReport.items)}`);

  // 4. Standalone & Pure-Data Audits
  const pureFiles = [
    'src/core/ZipArchive.ts',
    'src/exporters/NativeProjectExporter.ts',
    'src/exporters/RuntimePackageExporter.ts',
  ];
  for (const rel of pureFiles) {
    const src = fs.readFileSync(path.resolve(rel), 'utf8');
    assert(!/from ['"]three['"]/.test(src), `${rel} must not import three`);
    assert(!/from ['"]react['"]/.test(src), `${rel} must not import react`);
    assert(!/shattered/i.test(src), `${rel} must have zero Shattered World coupling`);
  }

  assert(
    fs.existsSync(path.resolve('SHATTERED-WORLD-IMPORT-CONTRACT.md')),
    'SHATTERED-WORLD-IMPORT-CONTRACT.md must exist at repository root',
  );
  const contractDoc = fs.readFileSync(path.resolve('SHATTERED-WORLD-IMPORT-CONTRACT.md'), 'utf8');
  assert(
    contractDoc.includes('[PENDING VERIFICATION]'),
    'Contract doc must explicitly mark Shattered World engine assumptions as [PENDING VERIFICATION]',
  );

  const elapsedMs = (performance.now() - t0).toFixed(2);
  console.log(
    JSON.stringify(
      {
        status: 'PASS',
        elapsedMs,
        nativeZipBytes: nativeZip.zipBytes.byteLength,
        nativeChunks: origChunkKeys.length,
        runtimeZipBytes: runtimePkg.zipBytes.byteLength,
        runtimeChunks: parsedRuntime.chunks.size,
        resolvedAssets: `${parsedRuntime.validation.resolvedPlacements}/${parsedRuntime.validation.totalPlacements}`,
        embeddedGlbs: parsedRuntime.embeddedGlbs.size,
        filteredPlacementsOmittedBuildings:
          originalProject.placements.length - filteredParsed.placements.length,
        verificationSuiteAllPassed: suiteReport.allPassed,
      },
      null,
      2,
    ),
  );
}

runPhase10Checks().catch((err) => {
  console.error(err);
  process.exit(1);
});
