import * as THREE from 'three';
import { computeTriCount } from '../src/core/GeometryUtils';
import { validateIslandLayoutJson } from '../src/core/IslandStorage';
import { MaterialManager } from '../src/core/MaterialManager';
import { ResourceManager } from '../src/core/ResourceManager';
import { createRng } from '../src/core/SeededRandom';
import { IslandBuilder } from '../src/engine/IslandBuilder';
import { sampleIslandHeight } from '../src/engine/IslandEnvironment';
import { IslandInfrastructure } from '../src/engine/IslandInfrastructure';
import { generateIslandBiomeScatter } from '../src/engine/IslandScatter';
import { GENERATOR_REGISTRY } from '../src/studios/plantGenerator';
import {
  GENERATOR_VERSION,
  type AssetType,
  type BuildOptions,
  type IslandLayoutData,
  type IslandShape,
  type SavedPresetEntry,
} from '../src/types/lab';
import { DEFAULT_OAK_STUDIO_CONFIG } from '../src/types/treeStudio';
import { V7_BASELINE_SAMPLE } from './fixtures/v7-baseline-sample';

/**
 * Lightweight headless 2D Canvas shim used ONLY when running Node regression
 * checks outside a browser so CanvasTexture-backed V7 generators execute identically.
 */
function ensureHeadlessCanvasShim(): void {
  const g = globalThis as unknown as {
    document?: { createElement: (tag: string) => unknown };
  };
  if (typeof g.document !== 'undefined') return;

  const makeMockCtx = (width: number, height: number) => {
    const noop = () => undefined;
    const gradient = { addColorStop: noop };
    const base: Record<string, unknown> = {
      fillStyle: '#000000',
      strokeStyle: '#000000',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      globalAlpha: 1,
      createLinearGradient: () => gradient,
      createRadialGradient: () => gradient,
      createPattern: () => ({}),
      createImageData: (w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(Math.max(1, w * h * 4)),
      }),
      getImageData: (_x: number, _y: number, w: number, h: number) => ({
        width: w || width,
        height: h || height,
        data: new Uint8ClampedArray(Math.max(1, (w || width) * (h || height) * 4)),
      }),
    };
    return new Proxy(base, {
      get(target, prop: string | symbol) {
        if (prop in target) return target[prop as string];
        return noop;
      },
    });
  };

  g.document = {
    createElement: (tag: string) => {
      if (tag !== 'canvas') return {};
      const canvasObj = {
        width: 256,
        height: 256,
        getContext: () => makeMockCtx(canvasObj.width, canvasObj.height),
      };
      return canvasObj;
    },
  };
}

function geometryMetrics(root: THREE.Object3D): {
  meshes: number;
  vertices: number;
  triangles: number;
  checksum: number;
} {
  let meshes = 0;
  let vertices = 0;
  let checksum = 0;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshes++;
    const pos = mesh.geometry?.attributes?.position;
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
  return {
    meshes,
    vertices,
    triangles: computeTriCount([root]),
    checksum,
  };
}

export { V7_BASELINE_SAMPLE };

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`Baseline assertion failed: ${msg}`);
}

function assertLayoutRoundTripParity(original: IslandLayoutData, validated: IslandLayoutData): {
  placementsChecked: number;
  roadsChecked: number;
  barriersChecked: number;
  idempotentPass2: boolean;
} {
  assert(validated.format === original.format, 'format mismatch');
  assert(validated.savedAt === original.savedAt, 'savedAt mismatch');
  assert(validated.name === original.name, 'name mismatch');

  // Config & GroundTextureSettings
  assert(validated.config.seed === original.config.seed, 'config.seed mismatch');
  assert(validated.config.shape === original.config.shape, 'config.shape mismatch');
  assert(validated.config.radius === original.config.radius, 'config.radius mismatch');
  assert(validated.config.season === original.config.season, 'config.season mismatch');
  assert(
    JSON.stringify(validated.config.ground) === JSON.stringify(original.config.ground),
    'config.ground mismatch',
  );

  // Optimization
  assert(
    JSON.stringify(validated.optimization) === JSON.stringify(original.optimization),
    'optimization mismatch',
  );

  // Placements deep comparison
  assert(validated.placements.length === original.placements.length, 'placements.length mismatch');
  for (let i = 0; i < original.placements.length; i++) {
    const a = original.placements[i];
    const b = validated.placements[i];
    assert(b.id === a.id, `placement[${i}].id mismatch`);
    assert(b.presetId === a.presetId, `placement[${i}].presetId mismatch`);
    assert(b.presetName === a.presetName, `placement[${i}].presetName mismatch`);
    assert(b.x === a.x && b.y === a.y && b.z === a.z, `placement[${i}] position mismatch`);
    assert(b.rotationY === a.rotationY && b.scale === a.scale, `placement[${i}] transform mismatch`);
    assert(b.preset.format === a.preset.format, `placement[${i}].preset.format mismatch`);
    assert(b.preset.generatorVersion === a.preset.generatorVersion, `placement[${i}].generatorVersion mismatch`);
    assert(b.preset.renderStrategy === a.preset.renderStrategy, `placement[${i}].renderStrategy mismatch`);
    assert(b.preset.type === a.preset.type && b.preset.species === a.preset.species, `placement[${i}].type/species mismatch`);
    if (a.preset.bushSpecies) assert(b.preset.bushSpecies === a.preset.bushSpecies, `placement[${i}].bushSpecies mismatch`);
    if (a.preset.flowerSpecies) assert(b.preset.flowerSpecies === a.preset.flowerSpecies, `placement[${i}].flowerSpecies mismatch`);
    if (a.preset.grassSpecies) assert(b.preset.grassSpecies === a.preset.grassSpecies, `placement[${i}].grassSpecies mismatch`);
    if (a.preset.rockSpecies) assert(b.preset.rockSpecies === a.preset.rockSpecies, `placement[${i}].rockSpecies mismatch`);
    if (a.preset.customGlbId) assert(b.preset.customGlbId === a.preset.customGlbId, `placement[${i}].customGlbId mismatch`);
    if (a.preset.customGlbName) assert(b.preset.customGlbName === a.preset.customGlbName, `placement[${i}].customGlbName mismatch`);
    if (a.preset.customGlbScale !== undefined) {
      assert(b.preset.customGlbScale === a.preset.customGlbScale, `placement[${i}].customGlbScale mismatch`);
    }
    assert(b.preset.seed === a.preset.seed, `placement[${i}].preset.seed mismatch`);
    assert(
      JSON.stringify(b.preset.variantSeeds) === JSON.stringify(a.preset.variantSeeds),
      `placement[${i}].preset.variantSeeds mismatch`,
    );
    assert(
      b.preset.size === a.preset.size &&
        b.preset.density === a.preset.density &&
        b.preset.detail === a.preset.detail &&
        b.preset.hueJitter === a.preset.hueJitter &&
        b.preset.palette === a.preset.palette &&
        b.preset.season === a.preset.season,
      `placement[${i}].preset attributes mismatch`,
    );
    assert(JSON.stringify(b.preset.locks) === JSON.stringify(a.preset.locks), `placement[${i}].preset.locks mismatch`);
    if (a.preset.treeStudio) {
      assert(
        JSON.stringify(b.preset.treeStudio) === JSON.stringify(a.preset.treeStudio),
        `placement[${i}].preset.treeStudio mismatch`,
      );
    }
  }

  // Roads deep comparison
  const origRoads = original.roads ?? [];
  const valRoads = validated.roads ?? [];
  assert(valRoads.length === origRoads.length, 'roads.length mismatch');
  for (let i = 0; i < origRoads.length; i++) {
    assert(JSON.stringify(valRoads[i]) === JSON.stringify(origRoads[i]), `road[${i}] mismatch`);
  }

  // Barriers deep comparison
  const origBarriers = original.barriers ?? [];
  const valBarriers = validated.barriers ?? [];
  assert(valBarriers.length === origBarriers.length, 'barriers.length mismatch');
  for (let i = 0; i < origBarriers.length; i++) {
    assert(JSON.stringify(valBarriers[i]) === JSON.stringify(origBarriers[i]), `barrier[${i}] mismatch`);
  }

  // Second pass: Serialize validated -> Deserialize -> validateIslandLayoutJson (strict idempotence)
  const serializedPass2 = JSON.stringify(validated);
  const revalidation = validateIslandLayoutJson(JSON.parse(serializedPass2));
  assert(revalidation.ok, '2nd-pass validateIslandLayoutJson failed');
  const idempotentPass2 = revalidation.ok && JSON.stringify(revalidation.layout) === serializedPass2;
  assert(idempotentPass2, '2nd-pass Serialize -> Deserialize -> validateIslandLayoutJson idempotence mismatch');

  return {
    placementsChecked: validated.placements.length,
    roadsChecked: valRoads.length,
    barriersChecked: valBarriers.length,
    idempotentPass2,
  };
}

function runBaselineChecks(): void {
  ensureHeadlessCanvasShim();

  const startAll = performance.now();
  const rawJson = JSON.stringify(V7_BASELINE_SAMPLE);
  const parsed = JSON.parse(rawJson);

  // 1. V7 Layout Validation & Full Serialize -> Deserialize -> validateIslandLayoutJson Round-trip Parity
  const tVal0 = performance.now();
  const validation = validateIslandLayoutJson(parsed);
  const tVal1 = performance.now();
  assert(validation.ok, 'validateIslandLayoutJson(V7_BASELINE_SAMPLE) failed');
  if (!validation.ok) return;

  const layout = validation.layout;
  assert(layout.placements.length === 8, `Expected 8 placements, got ${layout.placements.length}`);
  assert((layout.roads?.length ?? 0) === 5, `Expected 5 roads, got ${layout.roads?.length}`);
  assert((layout.barriers?.length ?? 0) === 6, `Expected 6 barriers, got ${layout.barriers?.length}`);
  const roundTripParity = assertLayoutRoundTripParity(V7_BASELINE_SAMPLE, layout);

  // 2. Terrain Sampler Baseline across all 5 V7 Island Shapes
  const shapes: IslandShape[] = ['meadow', 'cove', 'plateau', 'archipelago', 'volcanic'];
  const shapeResults: Array<{ shape: IslandShape; centerH: number; coastH: number; timeMs: number }> = [];
  for (const shape of shapes) {
    const cfg = { ...layout.config, shape };
    const t0 = performance.now();
    let acc = 0;
    for (let i = -30; i <= 30; i += 5) {
      for (let j = -30; j <= 30; j += 5) {
        acc += sampleIslandHeight(i, j, cfg);
      }
    }
    const t1 = performance.now();
    const hA = sampleIslandHeight(0, 0, cfg);
    const hB = sampleIslandHeight(0, 0, cfg);
    assert(hA === hB && Number.isFinite(acc), `Height sampling non-deterministic for shape=${shape}`);
    shapeResults.push({
      shape,
      centerH: Number(hA.toFixed(3)),
      coastH: Number(sampleIslandHeight(cfg.radius, 0, cfg).toFixed(3)),
      timeMs: Number((t1 - t0).toFixed(2)),
    });
  }

  // 3. Procedural Generator Determinism across all 5 procedural asset types + Oak Studio + Dead Tree
  const resources = new ResourceManager();
  const materials = new MaterialManager(resources);

  const cases: Array<{ label: string; seed: number; opts: BuildOptions }> = [
    {
      label: 'tree/oak(studio)',
      seed: 1101,
      opts: {
        type: 'tree',
        species: 'oak',
        size: 1.0,
        density: 60,
        detail: 2,
        palette: 'forest',
        season: 'summer',
        hueJitter: 0.15,
        treeStudio: DEFAULT_OAK_STUDIO_CONFIG,
      },
    },
    {
      label: 'tree/pine',
      seed: 1409,
      opts: {
        type: 'tree',
        species: 'pine',
        size: 1.1,
        density: 58,
        detail: 2,
        palette: 'forest',
        season: 'summer',
        hueJitter: 0.12,
      },
    },
    {
      label: 'tree/dead',
      seed: 1777,
      opts: {
        type: 'tree',
        species: 'dead',
        size: 0.95,
        density: 48,
        detail: 2,
        palette: 'undead',
        season: 'autumn',
        hueJitter: 0.08,
      },
    },
    {
      label: 'bush/flowering',
      seed: 2105,
      opts: {
        type: 'bush',
        species: 'generic',
        bushSpecies: 'flowering',
        size: 1.0,
        density: 62,
        detail: 2,
        palette: 'spring',
        season: 'summer',
        hueJitter: 0.14,
      },
    },
    {
      label: 'flower/daisy',
      seed: 3109,
      opts: {
        type: 'flower',
        species: 'generic',
        flowerSpecies: 'daisy',
        size: 1.0,
        density: 65,
        detail: 2,
        palette: 'forest',
        season: 'summer',
        hueJitter: 0.1,
      },
    },
    {
      label: 'grass/meadow',
      seed: 4111,
      opts: {
        type: 'grass',
        species: 'generic',
        grassSpecies: 'meadow',
        size: 1.0,
        density: 70,
        detail: 2,
        palette: 'forest',
        season: 'summer',
        hueJitter: 0.12,
      },
    },
    {
      label: 'rock/boulder',
      seed: 5119,
      opts: {
        type: 'rock',
        species: 'generic',
        rockSpecies: 'boulder',
        size: 1.0,
        density: 55,
        detail: 2,
        palette: 'dry',
        season: 'summer',
        hueJitter: 0.08,
      },
    },
  ];

  const genReports: Array<{
    label: string;
    instances: number;
    meshes: number;
    triangles: number;
    checksum: number;
    buildMs: number;
  }> = [];

  for (const c of cases) {
    const gen = GENERATOR_REGISTRY[c.opts.type as AssetType];
    const gA = new THREE.Group();
    const gB = new THREE.Group();
    const t0 = performance.now();
    const sA = gen(createRng(c.seed), c.opts, materials, gA);
    const t1 = performance.now();
    const sB = gen(createRng(c.seed), c.opts, materials, gB);
    const mA = geometryMetrics(gA);
    const mB = geometryMetrics(gB);
    assert(
      sA.instances === sB.instances &&
        sA.objects === sB.objects &&
        mA.vertices === mB.vertices &&
        mA.triangles === mB.triangles &&
        mA.checksum === mB.checksum,
      `Determinism mismatch on ${c.label}`,
    );
    genReports.push({
      label: c.label,
      instances: sA.instances,
      meshes: mA.meshes,
      triangles: mA.triangles,
      checksum: mA.checksum,
      buildMs: Number((t1 - t0).toFixed(2)),
    });
    resources.disposeObjectTree(gA);
    resources.disposeObjectTree(gB);
  }

  // 4. IslandBuilder Baseline (balanced, LOD + distance culling + missing GLB fallback)
  const builder = new IslandBuilder(materials, resources, layout.optimization);
  const tb0 = performance.now();
  builder.syncPlacements(layout.placements, layout.optimization);
  const tb1 = performance.now();
  const builderStats = builder.getStats();
  assert(builderStats.totalPlacements === 8, `Expected 8 built placements, got ${builderStats.totalPlacements}`);
  const cullNear = builder.stepDistanceCulling(new THREE.Vector3(0, 8, 12));
  const cullFar = builder.stepDistanceCulling(new THREE.Vector3(500, 8, 500));
  assert(cullNear.visibleObjects === 8, `Expected 8 visible near, got ${cullNear.visibleObjects}`);
  assert(cullFar.visibleObjects === 0, `Expected 0 visible far, got ${cullFar.visibleObjects}`);

  // 5. IslandInfrastructure Baseline (all 5 road styles + all 6 barrier styles + cache hit check)
  const infra = new IslandInfrastructure();
  const heightFn = (x: number, z: number) => sampleIslandHeight(x, z, layout.config);
  const terrainKey = `${layout.config.seed}-${layout.config.shape}-${layout.config.radius}`;
  const ti0 = performance.now();
  infra.sync(layout.roads || [], layout.barriers || [], heightFn, terrainKey);
  const ti1 = performance.now();

  const tiHit0 = performance.now();
  infra.sync(layout.roads || [], layout.barriers || [], heightFn, terrainKey);
  const tiHit1 = performance.now();

  const infraStats = infra.getStats();
  assert(infraStats.roadCount === 5, `Expected 5 cached roads, got ${infraStats.roadCount}`);
  assert(infraStats.barrierCount === 6, `Expected 6 cached barriers, got ${infraStats.barrierCount}`);
  assert(infra.draftGroup.userData.excludeFromExport === true, 'draftGroup must keep excludeFromExport=true');

  const roadMetrics = geometryMetrics(infra.roadsGroup);
  const barrierMetrics = geometryMetrics(infra.barriersGroup);
  assert(roadMetrics.meshes >= 5 && roadMetrics.triangles > 0, 'Roads geometry must be non-empty');
  assert(barrierMetrics.meshes >= 6 && barrierMetrics.triangles > 0, 'Barriers geometry must be non-empty');

  // Repeat with fresh IslandInfrastructure to verify deterministic geometry checksums
  const infraCheck = new IslandInfrastructure();
  infraCheck.sync(layout.roads || [], layout.barriers || [], heightFn, terrainKey);
  const roadMetrics2 = geometryMetrics(infraCheck.roadsGroup);
  const barrierMetrics2 = geometryMetrics(infraCheck.barriersGroup);
  assert(
    roadMetrics.meshes === roadMetrics2.meshes &&
      roadMetrics.triangles === roadMetrics2.triangles &&
      roadMetrics.checksum === roadMetrics2.checksum,
    'IslandInfrastructure road geometry determinism mismatch',
  );
  assert(
    barrierMetrics.meshes === barrierMetrics2.meshes &&
      barrierMetrics.triangles === barrierMetrics2.triangles &&
      barrierMetrics.checksum === barrierMetrics2.checksum,
    'IslandInfrastructure barrier geometry determinism mismatch',
  );

  // 6. IslandScatter Determinism Baseline
  const scatterPool: SavedPresetEntry[] = layout.placements
    .filter((p) => p.preset.type !== 'glb')
    .map((p) => ({
      id: p.presetId,
      name: p.presetName,
      savedAt: layout.savedAt,
      preset: p.preset,
    }));
  const slopeAt = (x: number, z: number) => {
    const e = 0.6;
    const dx = (heightFn(x + e, z) - heightFn(x - e, z)) / (2 * e);
    const dz = (heightFn(x, z + e) - heightFn(x, z - e)) / (2 * e);
    return Math.hypot(dx, dz);
  };
  const ts0 = performance.now();
  const scA = generateIslandBiomeScatter({
    config: layout.config,
    presets: scatterPool,
    density: 'medium',
    scatterSeed: 9021,
    existingPlacements: layout.placements,
    getHeightAt: heightFn,
    getSlopeAt: slopeAt,
  });
  const ts1 = performance.now();
  const scB = generateIslandBiomeScatter({
    config: layout.config,
    presets: scatterPool,
    density: 'medium',
    scatterSeed: 9021,
    existingPlacements: layout.placements,
    getHeightAt: heightFn,
    getSlopeAt: slopeAt,
  });
  assert(scA.length === scB.length && scA.length > 0, 'Scatter must produce deterministic non-empty count');
  for (let i = 0; i < scA.length; i++) {
    assert(
      scA[i].x === scB[i].x &&
        scA[i].y === scB[i].y &&
        scA[i].z === scB[i].z &&
        scA[i].rotationY === scB[i].rotationY &&
        scA[i].scale === scB[i].scale,
      `Scatter deterministic transform mismatch at index ${i}`,
    );
  }

  // Cleanup
  builder.dispose();
  infra.dispose();
  infraCheck.dispose();
  resources.disposeAll();

  const totalMs = performance.now() - startAll;

  console.log('=== V7 BASELINE REGRESSION REPORT ===');
  console.log(
    JSON.stringify(
      {
        generatorVersion: GENERATOR_VERSION,
        fixtureByteLength: rawJson.length,
        validateMs: Number((tVal1 - tVal0).toFixed(2)),
        serializeRoundTripParity: roundTripParity,
        islandShapes: shapeResults,
        generators: genReports,
        islandBuilder: {
          buildMs: Number((tb1 - tb0).toFixed(2)),
          ...builderStats,
          cullNear,
          cullFar,
        },
        islandInfrastructure: {
          coldSyncMs: Number((ti1 - ti0).toFixed(2)),
          warmCacheHitMs: Number((tiHit1 - tiHit0).toFixed(2)),
          stats: infraStats,
          roads: roadMetrics,
          barriers: barrierMetrics,
        },
        biomeScatterMedium: {
          timeMs: Number((ts1 - ts0).toFixed(2)),
          generatedCount: scA.length,
        },
        totalMs: Number(totalMs.toFixed(2)),
      },
      null,
      2,
    ),
  );
}

runBaselineChecks();
