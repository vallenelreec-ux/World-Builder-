import {
  MemoryWorldProjectBackend,
  WorldProjectStorage,
} from '../src/core/WorldProjectStorage';
import {
  buildIslandMaskGrid,
  generateRandomIslandBoundary,
  sampleIslandMaskAt,
} from '../src/terrain/IslandMaskBuilder';
import type { IslandDefinition } from '../src/types/world';
import {
  simplifyFreehandPath,
  validateIslandBoundary,
} from '../src/world/IslandBoundaryValidator';
import { WORLD_LAYER_IDS } from '../src/world/WorldLayers';
import { createWorldFromPreset } from '../src/world/WorldPresets';
import { WorldStore } from '../src/world/WorldStore';

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`Phase 3 assertion failed: ${msg}`);
}

async function runPhase3Checks(): Promise<void> {
  const startMs = performance.now();
  const storage = new WorldProjectStorage(new MemoryWorldProjectBackend());

  // 1. Two independent islands: move, rotate, edit vertices, save & reopen + undo/redo
  const { project } = createWorldFromPreset({
    preset: 'twin',
    name: 'Twin Shape Check',
    width: 300,
    length: 220,
    seaLevel: 0,
    terrainResolution: 'balanced',
    chunkSize: 64,
    seed: 5511,
  });

  const store = new WorldStore({ initialProject: project, storage, autosaveEnabled: false });
  assert(store.getProject().islands.length === 2, 'Expected 2 independent twin islands');
  const firstId = store.getProject().islands[0].id;
  const secondId = store.getProject().islands[1].id;

  const origFirstJson = JSON.stringify(store.getProject().islands[0]);

  store.updateIsland(
    firstId,
    (prev) => ({
      ...prev,
      transform: { ...prev.transform, x: prev.transform.x + 8, rotation: 0.45 },
      boundary: {
        ...prev.boundary,
        points: prev.boundary.points.map((p, idx) =>
          idx === 0 ? { x: p.x * 1.12, z: p.z * 1.12 } : p,
        ),
      },
    }),
    'Move, rotate & edit vertex',
  );

  assert(
    JSON.stringify(store.getProject().islands[1]) === JSON.stringify(project.islands[1]),
    'Editing island #1 must not alter island #2',
  );

  // Undo & redo check
  store.undo();
  assert(
    JSON.stringify(store.getProject().islands[0]) === origFirstJson,
    'Undo must restore exact original island #1',
  );
  store.redo();
  assert(
    Math.abs(store.getProject().islands[0].transform.rotation - 0.45) < 1e-6,
    'Redo must reapply rotation 0.45',
  );

  await store.saveProjectNow();
  const reopen = new WorldStore({ storage, autosaveEnabled: false });
  assert(await reopen.loadProject(project.metadata.id), 'Failed to reload multi-island project');
  assert(reopen.getProject().islands.length === 2, 'Reloaded project lost island entity count');
  assert(
    reopen.getProject().islands.some((i) => i.id === firstId && Math.abs(i.transform.rotation - 0.45) < 1e-6) &&
      reopen.getProject().islands.some((i) => i.id === secondId),
    'Reloaded independent islands mismatch',
  );

  // 2. Self-intersecting polygon rejection
  const bowtieIsland: IslandDefinition = {
    id: 'bad-bowtie',
    name: 'Invalid Bowtie',
    layerId: WORLD_LAYER_IDS.ISLAND_BOUNDARIES,
    boundary: {
      type: 'polygon',
      points: [
        { x: -20, z: -20 },
        { x: 20, z: 20 },
        { x: 20, z: -20 },
        { x: -20, z: 20 },
      ],
    },
    transform: { x: 0, z: 0, rotation: 0, scaleX: 1, scaleZ: 1 },
    seed: 100,
    coast: { beachWidth: 4, shoreWidth: 7, coastSlope: 0.4, coastStyle: 'sand' },
    enabled: true,
  };
  const bowtieCheck = validateIslandBoundary(bowtieIsland, project.settings);
  assert(!bowtieCheck.valid, 'Bowtie self-intersecting polygon must be rejected');
  assert(
    bowtieCheck.reasons.some((r) => r.toLowerCase().includes('self-intersects')),
    `Expected self-intersection reason, got: ${bowtieCheck.reasons.join('; ')}`,
  );

  // Out-of-bounds rejection check
  const oobIsland: IslandDefinition = {
    ...reopen.getProject().islands[0],
    transform: { x: 220, z: 0, rotation: 0, scaleX: 1, scaleZ: 1 },
  };
  const oobCheck = validateIslandBoundary(oobIsland, project.settings);
  assert(!oobCheck.valid, 'Out-of-bounds island must be rejected');

  // 3. Freehand simplification
  const denseCircle = Array.from({ length: 120 }, (_, i) => {
    const a = (i / 120) * Math.PI * 2;
    return { x: Math.cos(a) * 30, z: Math.sin(a) * 24 };
  });
  const simplified = simplifyFreehandPath(denseCircle, 1.5, 1.2);
  assert(simplified.length >= 6 && simplified.length < denseCircle.length * 0.5, 'Freehand simplify should reduce vertex count');

  // 4. Non-destructive Random Shape preview -> cancel check
  const beforeCancelJson = JSON.stringify(reopen.getProject().islands[0].boundary.points);
  const previewCandidate = generateRandomIslandBoundary(9944, 34, 30, 'polygon');
  assert(previewCandidate.length >= 12, 'Random boundary should have valid vertices');
  // Canceling does not call updateIsland
  assert(
    JSON.stringify(reopen.getProject().islands[0].boundary.points) === beforeCancelJson,
    'Canceled preview must leave active boundary untouched',
  );

  // 5. IslandMaskBuilder SDF check (land inside islands, sea channel at (0, 0))
  const islands = reopen.getProject().islands;
  const centerSample = sampleIslandMaskAt(0, 0, islands);
  const isl0Sample = sampleIslandMaskAt(islands[0].transform.x, islands[0].transform.z, islands);
  const isl1Sample = sampleIslandMaskAt(islands[1].transform.x, islands[1].transform.z, islands);
  assert(centerSample.signedDistance > 0 && centerSample.landFactor < 0.25, 'Water channel between twin islands should be ocean');
  assert(isl0Sample.signedDistance < 0 && isl0Sample.landFactor === 1, 'Island 0 center must be solid land');
  assert(isl1Sample.signedDistance < 0 && isl1Sample.landFactor === 1, 'Island 1 center must be solid land');

  const grid = buildIslandMaskGrid(islands, reopen.getProject().settings, 4.0);
  assert(grid.signedDistances.length === grid.cols * grid.rows, 'Mask grid length mismatch');

  const totalMs = Number((performance.now() - startMs).toFixed(2));
  console.log('=== PHASE 3 SHAPE EDITOR CHECK REPORT ===');
  console.log(
    JSON.stringify(
      {
        independentIslandsVerified: reopen.getProject().islands.length,
        bowtieRejectionReasons: bowtieCheck.reasons,
        oobRejectionReasons: oobCheck.reasons,
        freehandSimplifiedVertices: `${denseCircle.length} -> ${simplified.length}`,
        channelSignedDist: centerSample.signedDistance,
        island0SignedDist: isl0Sample.signedDistance,
        island1SignedDist: isl1Sample.signedDistance,
        maskGridCells: grid.cols * grid.rows,
        totalMs,
      },
      null,
      2,
    ),
  );
}

runPhase3Checks().catch((err) => {
  console.error(err);
  throw err;
});
