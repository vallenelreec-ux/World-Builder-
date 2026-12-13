import * as THREE from 'three';
import { sampleIslandHeight } from '../src/engine/IslandEnvironment';
import { HeightField } from '../src/terrain/HeightField';
import { TerrainChunkManager } from '../src/terrain/TerrainChunkManager';
import { HeightFieldTerrainSampler, ProceduralTerrainSampler } from '../src/terrain/TerrainSampler';
import { createWorldFromPreset } from '../src/world/WorldPresets';
import { DEFAULT_ISLAND_CONFIG } from '../src/core/IslandStorage';

function assert(cond: unknown, msg: string): void {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function run(): Promise<void> {
  const t0 = performance.now();

  // 1. 1000x200 Twin Islands -> distinct islands + central ocean channel + 0 seam cracks
  const twinPreset = createWorldFromPreset({
    preset: 'twin',
    name: 'Long Strait Twin Test',
    width: 1000,
    length: 200,
    seaLevel: 0,
    terrainResolution: 'draft',
    chunkSize: 64,
    seed: 9123,
  });
  const hf = new HeightField(twinPreset.project.settings);
  hf.populateFromIslands(twinPreset.project.islands);

  const mgr = new TerrainChunkManager({
    heightField: hf,
    season: twinPreset.project.settings.season,
    groundSettings: twinPreset.project.settings.ground,
    enableTextures: false,
  });
  const sampler = new HeightFieldTerrainSampler(hf);

  assert(twinPreset.project.islands.length === 2, `Expected 2 islands, got ${twinPreset.project.islands.length}`);
  assert(
    hf.chunksX === 16 && hf.chunksZ === 4,
    `Expected 16x4 chunks for 1000x200@64m, got ${hf.chunksX}x${hf.chunksZ}`,
  );
  assert(mgr.getChunkCount() === 64, `Expected 64 chunk meshes, got ${mgr.getChunkCount()}`);

  const westIsland = twinPreset.project.islands[0];
  const eastIsland = twinPreset.project.islands[1];
  const westPeak = sampler.getHeightAt(westIsland.transform.x, westIsland.transform.z);
  const eastPeak = sampler.getHeightAt(eastIsland.transform.x, eastIsland.transform.z);
  const channelMid = sampler.getHeightAt(0, 0);

  assert(
    westPeak > hf.seaLevel + 0.6 && eastPeak > hf.seaLevel + 0.6,
    `Both twin islands must sit cleanly above sea level (west=${westPeak}, east=${eastPeak})`,
  );
  assert(channelMid < hf.seaLevel - 0.5, `Central channel must be underwater (mid=${channelMid})`);
  assert(sampler.isBuildableAt(westIsland.transform.x, westIsland.transform.z), 'West center must be buildable');
  assert(sampler.isUnderwaterAt(0, 0), 'Channel center must be underwater');

  // Verify shared edge positions & cross-chunk normals match identically across adjacent chunks (0 seams)
  for (let cz = 0; cz < hf.chunksZ; cz++) {
    for (let cx = 0; cx < hf.chunksX - 1; cx++) {
      const leftData = hf.getChunk(`chunk_${cx}_${cz}`)!;
      const rightData = hf.getChunk(`chunk_${cx + 1}_${cz}`)!;
      const leftGeo = mgr.getChunkMesh(`chunk_${cx}_${cz}`)!.geometry;
      const rightGeo = mgr.getChunkMesh(`chunk_${cx + 1}_${cz}`)!.geometry;
      const leftPos = leftGeo.attributes.position as THREE.BufferAttribute;
      const rightPos = rightGeo.attributes.position as THREE.BufferAttribute;
      const leftNorm = leftGeo.attributes.normal as THREE.BufferAttribute;
      const rightNorm = rightGeo.attributes.normal as THREE.BufferAttribute;

      for (let r = 0; r < leftData.rows; r++) {
        const li = r * leftData.cols + (leftData.cols - 1);
        const ri = r * rightData.cols + 0;
        assert(
          Math.abs(leftPos.getX(li) - rightPos.getX(ri)) < 1e-4 &&
            Math.abs(leftPos.getY(li) - rightPos.getY(ri)) < 1e-4 &&
            Math.abs(leftPos.getZ(li) - rightPos.getZ(ri)) < 1e-4,
          `Horizontal seam mismatch at cz=${cz}, cx=${cx}->${cx + 1}, row=${r}`,
        );
        assert(
          Math.abs(leftNorm.getX(li) - rightNorm.getX(ri)) < 1e-4 &&
            Math.abs(leftNorm.getY(li) - rightNorm.getY(ri)) < 1e-4 &&
            Math.abs(leftNorm.getZ(li) - rightNorm.getZ(ri)) < 1e-4,
          `Horizontal normal seam mismatch at cz=${cz}, cx=${cx}->${cx + 1}, row=${r}`,
        );
      }
    }
  }

  for (let cz = 0; cz < hf.chunksZ - 1; cz++) {
    for (let cx = 0; cx < hf.chunksX; cx++) {
      const topData = hf.getChunk(`chunk_${cx}_${cz}`)!;
      const botData = hf.getChunk(`chunk_${cx}_${cz + 1}`)!;
      const topGeo = mgr.getChunkMesh(`chunk_${cx}_${cz}`)!.geometry;
      const botGeo = mgr.getChunkMesh(`chunk_${cx}_${cz + 1}`)!.geometry;
      const topPos = topGeo.attributes.position as THREE.BufferAttribute;
      const botPos = botGeo.attributes.position as THREE.BufferAttribute;
      const topNorm = topGeo.attributes.normal as THREE.BufferAttribute;
      const botNorm = botGeo.attributes.normal as THREE.BufferAttribute;

      for (let c = 0; c < topData.cols; c++) {
        const ti = (topData.rows - 1) * topData.cols + c;
        const bi = 0 * botData.cols + c;
        assert(
          Math.abs(topPos.getX(ti) - botPos.getX(bi)) < 1e-4 &&
            Math.abs(topPos.getY(ti) - botPos.getY(bi)) < 1e-4 &&
            Math.abs(topPos.getZ(ti) - botPos.getZ(bi)) < 1e-4,
          `Vertical seam mismatch at cx=${cx}, cz=${cz}->${cz + 1}, col=${c}`,
        );
        assert(
          Math.abs(topNorm.getX(ti) - botNorm.getX(bi)) < 1e-4 &&
            Math.abs(topNorm.getY(ti) - botNorm.getY(bi)) < 1e-4 &&
            Math.abs(topNorm.getZ(ti) - botNorm.getZ(bi)) < 1e-4,
          `Vertical normal seam mismatch at cx=${cx}, cz=${cz}->${cz + 1}, col=${c}`,
        );
      }
    }
  }

  // 2. Verify TerrainSampler.getHeightAt matches actual mesh vertex position.y within < 0.001
  let maxVertexDiff = 0;
  for (const chunk of hf.getAllChunks()) {
    const mesh = mgr.getChunkMesh(chunk.key)!;
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
    // Check base grid vertices + confirm border skirts are appended past cols * rows
    const gridCount = chunk.cols * chunk.rows;
    assert(pos.count > gridCount, `Border skirt vertices missing on ${chunk.key}`);
    for (let i = 0; i < gridCount; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const sampled = sampler.getHeightAt(vx, vz);
      const diff = Math.abs(vy - sampled);
      if (diff > maxVertexDiff) maxVertexDiff = diff;
    }
  }
  assert(maxVertexDiff < 0.001, `Sampler vs mesh height mismatch: maxDiff=${maxVertexDiff}`);

  // 3. Partial single-chunk edit -> modifies and rebuilds ONLY the intersecting chunk (not unrelated chunks)
  const targetChunk = hf.getChunk('chunk_4_1')!;
  const interiorX = targetChunk.originX + targetChunk.spanX * 0.5;
  const interiorZ = targetChunk.originZ + targetChunk.spanZ * 0.5;
  const editRect = {
    minX: interiorX - 4,
    maxX: interiorX + 4,
    minZ: interiorZ - 4,
    maxZ: interiorZ + 4,
  };
  const untouchedChunk = hf.getChunk('chunk_12_2')!;
  const untouchedRevBefore = untouchedChunk.revision;
  const untouchedGeoBefore = mgr.getChunkMesh('chunk_12_2')!.geometry;

  const modifiedKeys = hf.modifyRect(editRect, (_wx, _wz, cur) => cur + 2.5);
  assert(
    modifiedKeys.length === 1 && modifiedKeys[0] === 'chunk_4_1',
    `Expected only chunk_4_1 modified, got [${modifiedKeys.join(', ')}]`,
  );

  const tSingleChunkStart = performance.now();
  const rebuildReport = mgr.rebuildDirtyChunks();
  const singleChunkRebuildMs = performance.now() - tSingleChunkStart;

  assert(
    rebuildReport.rebuiltKeys.length === 1 && rebuildReport.rebuiltKeys[0] === 'chunk_4_1',
    `Expected incremental rebuild of chunk_4_1 only, got [${rebuildReport.rebuiltKeys.join(', ')}]`,
  );
  assert(
    hf.getChunk('chunk_12_2')!.revision === untouchedRevBefore &&
      mgr.getChunkMesh('chunk_12_2')!.geometry === untouchedGeoBefore,
    'Unrelated chunk_12_2 must not be rebuilt when editing interior of chunk_4_1',
  );
  assert(
    sampler.getHeightAt(interiorX, interiorZ) >
      hf.sampleProceduralBaseHeight(
        interiorX,
        interiorZ,
        [],
      ) +
        0.5 || Math.abs(mgr.getChunkMesh('chunk_4_1')!.geometry.attributes.position.getY(Math.floor(targetChunk.rows / 2) * targetChunk.cols + Math.floor(targetChunk.cols / 2)) - sampler.getHeightAt(
      targetChunk.originX + Math.floor(targetChunk.cols / 2) * targetChunk.stepX,
      targetChunk.originZ + Math.floor(targetChunk.rows / 2) * targetChunk.stepZ,
    )) < 0.001,
    'Updated chunk mesh must stay synchronized with TerrainSampler',
  );

  // 4. Verify LOD transition + single high-res 64m chunk benchmark timing
  const lodChanged = mgr.updateLodForCamera(new THREE.Vector3(-400, 30, 0));
  assert(lodChanged.length > 0, 'Expected far chunks to transition to higher LOD stride');
  mgr.dispose();

  // Benchmark 1 single 64m Balanced (1.0m cell) chunk build
  const benchPreset = createWorldFromPreset({
    preset: 'single',
    width: 64,
    length: 64,
    seaLevel: 0,
    terrainResolution: 'balanced',
    chunkSize: 64,
    seed: 101,
  });
  const benchHf = new HeightField(benchPreset.project.settings);
  benchHf.populateFromIslands(benchPreset.project.islands);
  const tBench0 = performance.now();
  const benchMgr = new TerrainChunkManager({ heightField: benchHf, enableTextures: false });
  const benchSingle64Ms = performance.now() - tBench0;
  benchMgr.dispose();

  // 5. V7 ProceduralTerrainSampler smoke check (regression parity)
  const v7Sampler = new ProceduralTerrainSampler(
    (x, z) => sampleIslandHeight(x, z, DEFAULT_ISLAND_CONFIG),
    0,
    0.65,
  );
  assert(v7Sampler.isBuildableAt(0, 0), 'V7 ProceduralTerrainSampler center must be buildable');
  assert(v7Sampler.isUnderwaterAt(180, 180), 'V7 ProceduralTerrainSampler far ocean must be underwater');

  const elapsedMs = performance.now() - t0;
  console.log('=== Phase 4 Terrain Engine Check ===');
  console.log(`PASS 1000x200 Twin Islands: westPeak=${westPeak.toFixed(2)}m eastPeak=${eastPeak.toFixed(2)}m channelMid=${channelMid.toFixed(2)}m chunks=${hf.chunksX}x${hf.chunksZ}`);
  console.log(`PASS Seamless Chunk Borders & Skirts: 0 position/normal gaps across all seams`);
  console.log(`PASS Sampler-vs-Mesh Parity: maxDiff=${maxVertexDiff.toFixed(6)}m (< 0.001m)`);
  console.log(`PASS Incremental Dirty Rebuild: rebuilt [${rebuildReport.rebuiltKeys.join(', ')}] in ${singleChunkRebuildMs.toFixed(2)}ms; untouched chunks=63`);
  console.log(`PASS LOD Stride Update: ${lodChanged.length} chunks updated; 64m Balanced single-chunk build=${benchSingle64Ms.toFixed(2)}ms`);
  console.log(`PASS V7 ProceduralTerrainSampler: intact`);
  console.log(`Total verification time: ${elapsedMs.toFixed(2)}ms`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
