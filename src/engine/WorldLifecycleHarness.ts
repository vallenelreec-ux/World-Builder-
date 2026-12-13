import * as THREE from 'three';
import { DEFAULT_ISLAND_OPTIMIZATION } from '../core/IslandStorage';
import { ResourceManager } from '../core/ResourceManager';
import { ChunkInstancer, type ChunkInstancerStats } from './ChunkInstancer';
import { IslandInfrastructure } from './IslandInfrastructure';
import { HeightField } from '../terrain/HeightField';
import { TerrainChunkManager } from '../terrain/TerrainChunkManager';
import { HeightFieldTerrainSampler, type TerrainSampler } from '../terrain/TerrainSampler';
import { carveWaterFeaturesIntoHeightField } from '../water/RiverCarver';
import type { IslandOptimizationSettings } from '../types/lab';
import type { WorldPlacement, WorldProject } from '../types/world';
import type { ResourceProbe } from './MemoryLifecycleAuditor';
import { createSceneResourceProbe } from './MemoryLifecycleAuditor';

/**
 * Phase 11 — deterministic, renderer-free sample world used by the cache-aware
 * memory lifecycle test.
 *
 * The harness owns exactly one isolated `root` group and creates/destroys the real
 * production managers per cycle:
 *  - `HeightField` + river/lake carving
 *  - `TerrainChunkManager` (terrain + water + ground textures)
 *  - `IslandInfrastructure` (V7 roads & barriers, untouched file)
 *  - `ChunkInstancer` (chunk-batched nature / building placements)
 *
 * `clear()` disposes every manager so the next cycle starts from the same point;
 * `teardown()` additionally releases the shared `ResourceManager` pools and must
 * leave the scene resource probe at `0`.
 */

export interface WorldLifecycleHarnessOptions {
  project: WorldProject;
  optimization?: IslandOptimizationSettings;
  /** Browser runs enable real canvas-backed PBR textures; headless runs do not. */
  enableTextures?: boolean;
}

export interface WorldLifecycleMeasurements {
  /** Cold build duration of the most recent `build()` call. */
  worldBuildMs: number;
  /** Slowest single dirty-chunk rebuild during churn (60 Hz budget target). */
  singleChunkRebuildMs: number;  /** Slowest full churn cycle; filled by the auditor's surrounding timer as well. */
  churnOpMs: number;
  batchedDrawCalls: number;
  estimatedSingleDrawCalls: number;
  terrainChunkCount: number;
  placements: number;
  invariantViolations: number;
}

const EMPTY_MEASUREMENTS: WorldLifecycleMeasurements = {
  worldBuildMs: 0,
  singleChunkRebuildMs: 0,
  churnOpMs: 0,
  batchedDrawCalls: 0,
  estimatedSingleDrawCalls: 0,
  terrainChunkCount: 0,
  placements: 0,
  invariantViolations: 0,
};

export class WorldLifecycleHarness {
  public readonly root = new THREE.Group();
  public readonly resources = new ResourceManager();

  private readonly project: WorldProject;
  private readonly optimization: IslandOptimizationSettings;
  private readonly enableTextures: boolean;
  private readonly probe: ResourceProbe;

  private heightField: HeightField | null = null;
  private sampler: TerrainSampler | null = null;
  private terrain: TerrainChunkManager | null = null;
  private infra: IslandInfrastructure | null = null;
  private instancer: ChunkInstancer | null = null;

  private buildCount = 0;
  private cycleSourcePlacements: WorldPlacement[] = [];
  private measurements: WorldLifecycleMeasurements = { ...EMPTY_MEASUREMENTS };

  constructor(options: WorldLifecycleHarnessOptions) {
    this.project = options.project;
    this.optimization = { ...(options.optimization ?? DEFAULT_ISLAND_OPTIMIZATION) };
    this.enableTextures = options.enableTextures ?? typeof document !== 'undefined';
    this.root.name = 'Phase11LifecycleWorld';
    this.probe = createSceneResourceProbe([this.root]);
  }

  getProbe(): ResourceProbe {
    return this.probe;
  }

  getMeasurements(): WorldLifecycleMeasurements {
    return { ...this.measurements };
  }

  getStats(): ChunkInstancerStats | null {
    return this.instancer ? this.instancer.getStats() : null;
  }

  isBuilt(): boolean {
    return this.terrain !== null;
  }

  /** Stage 1 / cycle start: build the full sample world from scratch. */
  build(): void {
    if (this.isBuilt()) this.clear();
    const started = performance.now();

    const project = this.project;
    const heightField = new HeightField(project.settings);
    heightField.populateFromIslands(project.islands);
    const carve = carveWaterFeaturesIntoHeightField(
      heightField,
      project.water.rivers,
      project.water.lakes,
    );
    const sampler = new HeightFieldTerrainSampler(heightField);

    const terrain = new TerrainChunkManager({
      heightField,
      season: project.settings.season,
      groundSettings: project.settings.ground,
      waterMask: carve.waterMask,
      biomes: project.biomes,
      enableTextures: this.enableTextures,
    });

    const infra = new IslandInfrastructure();
    infra.sync(
      project.roads,
      project.barriers,
      (x, z) => sampler.getHeightAt(x, z),
      `phase11|build${++this.buildCount}`,
    );

    const instancer = new ChunkInstancer({
      materials: null,
      resources: this.resources,
      optimization: this.optimization,
      chunkSize: project.settings.chunkSize,
    });
    this.cycleSourcePlacements = project.placements.map((p) => ({ ...p }));
    instancer.syncPlacements(this.cycleSourcePlacements, {
      optimization: this.optimization,
      layers: project.layers,
    });

    this.heightField = heightField;
    this.sampler = sampler;
    this.terrain = terrain;
    this.infra = infra;
    this.instancer = instancer;
    this.root.add(terrain.group, infra.group, instancer.group);

    const stats = instancer.getStats();
    this.measurements = {
      ...this.measurements,
      worldBuildMs: Math.round(performance.now() - started),
      batchedDrawCalls: stats.batchedDrawCalls,
      estimatedSingleDrawCalls: stats.estimatedSingleDrawCalls,
      terrainChunkCount: terrain.getChunkCount(),
      placements: stats.totalPlacements,
    };
  }

  /** Stage 2: deterministic local edits that exercise sculpt, instancer churn and infra re-sync. */
  churn(cycle: number): void {
    const heightField = this.heightField;
    const terrain = this.terrain;
    const instancer = this.instancer;
    const infra = this.infra;
    const sampler = this.sampler;
    if (!heightField || !terrain || !instancer || !infra || !sampler) {
      throw new Error('WorldLifecycleHarness.churn() called before build()');
    }

    const started = performance.now();
    let invariantViolations = 0;

    // 1. Sculpt a small deterministic bump and rebuild only the dirty chunks.
    const island = this.project.islands[0];
    const cx = island ? island.transform.x : 0;
    const cz = island ? island.transform.z : 0;
    const radius = 24 + (cycle % 5) * 4;
    const amplitude = 0.15 + (cycle % 4) * 0.05;
    const dirtyKeys = heightField.modifyRect(
      { minX: cx - radius, maxX: cx + radius, minZ: cz - radius, maxZ: cz + radius },
      (wx, wz, current) => current + Math.sin(wx * 0.15 + cycle) * Math.cos(wz * 0.12 - cycle) * amplitude,
    );
    const rebuildStart = performance.now();
    if (dirtyKeys.length > 0) {
      terrain.rebuildSpecificChunks(dirtyKeys);
      heightField.clearDirtyChunks(dirtyKeys);
    }
    const rebuildMs = dirtyKeys.length > 0 ? (performance.now() - rebuildStart) / dirtyKeys.length : 0;

    // 2. Instancer churn: detach/reattach live edits, then swap-remove + undo re-add.
    const ids = this.cycleSourcePlacements.map((p) => p.id);
    const take = Math.min(6, ids.length);
    for (let i = 0; i < take; i++) {
      const id = ids[(cycle * 7 + i) % ids.length];
      const detached = instancer.detachPlacement(id);
      if (detached) instancer.reattachPlacement(id);
    }
    for (let i = 0; i < take; i++) {
      const index = (cycle * 11 + i) % this.cycleSourcePlacements.length;
      const placement = this.cycleSourcePlacements[index];
      if (!instancer.removePlacement(placement.id)) continue;
      instancer.upsertPlacement(placement); // undo re-add
    }

    // 3. Road churn: add a draft road, sync (cold), remove it, sync again (cache invalidation).
    const heightFn = (x: number, z: number) => sampler.getHeightAt(x, z);
    const tempRoad = {
      id: `phase11-road-${cycle}`,
      name: `Phase 11 Road ${cycle}`,
      style: 'gravel' as const,
      width: 3.2,
      curbs: false,
      points: [
        { x: cx - 30, z: cz + 6 },
        { x: cx, z: cz + 10 },
        { x: cx + 30, z: cz + 6 },
      ],
    };
    infra.sync(
      [...this.project.roads, tempRoad],
      this.project.barriers,
      heightFn,
      `phase11|cycle${cycle}|add`,
    );
    infra.sync(this.project.roads, this.project.barriers, heightFn, `phase11|cycle${cycle}|remove`);

    invariantViolations += instancer.verifyInvariants().length;

    this.measurements = {
      ...this.measurements,
      singleChunkRebuildMs: Math.max(this.measurements.singleChunkRebuildMs, rebuildMs),
      churnOpMs: Math.round(performance.now() - started),
      invariantViolations: this.measurements.invariantViolations + invariantViolations,
    };
  }

  /** Disposes the per-cycle world while keeping shared pools alive. */
  clear(): void {
    this.terrain?.dispose();
    this.infra?.dispose();
    this.instancer?.dispose();

    if (this.terrain) this.root.remove(this.terrain.group);
    if (this.infra) this.root.remove(this.infra.group);
    if (this.instancer) this.root.remove(this.instancer.group);

    this.terrain = null;
    this.infra = null;
    this.instancer = null;
    this.heightField = null;
    this.sampler = null;
  }

  /** Stage 3: full teardown of the sample world and the shared resource pools. */
  teardown(): void {
    this.clear();
    this.resources.disposeAll();
    this.root.clear();
  }
}

export function createWorldLifecycleHarness(options: WorldLifecycleHarnessOptions): WorldLifecycleHarness {
  return new WorldLifecycleHarness(options);
}
