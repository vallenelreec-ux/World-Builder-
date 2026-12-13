import * as THREE from 'three';
import type {
  BarrierStyleId,
  IslandBarrier,
  IslandPathPoint,
  IslandRoad,
  RoadStyleId,
} from '../types/lab';
import type { WorldProject } from '../types/world';
import type { HeightField, WorldRect } from '../terrain/HeightField';
import type { TerrainSampler } from '../terrain/TerrainSampler';
import type { WaterMaskSampler } from '../water/RiverCarver';
import { WORLD_LAYER_IDS, isLayerVisible } from '../world/WorldLayers';
import { IslandInfrastructure } from './IslandInfrastructure';

export type InfrastructureWarningCode = 'water-crossing' | 'steep-slope' | 'short-path';

export interface InfrastructureWarning {
  code: InfrastructureWarningCode;
  message: string;
  maxSlopeDeg?: number;
  waterCrossings?: number;
}

export interface InfrastructureDiagnostic {
  entityId: string;
  kind: 'road' | 'barrier';
  name: string;
  style: string;
  lengthMeters: number;
  minHeight: number;
  maxHeight: number;
  maxSlopeDeg: number;
  waterCrossings: number;
  submergedSamples: number;
  bridgeElevated: boolean;
  warnings: InfrastructureWarning[];
  intersectingChunks: string[];
}

export interface RoadBarrierSyncOptions {
  heightField?: HeightField | null;
  terrainSampler: TerrainSampler;
  waterMask?: WaterMaskSampler | null;
  dirtyChunkKeys?: readonly string[];
  dirtyRect?: WorldRect;
  bridgeOverWater?: boolean;
  bridgeClearance?: number;
  slopeWarningDeg?: number;
  forceRebuildAll?: boolean;
}

export interface RoadBarrierSyncReport {
  rebuiltBuckets: string[];
  rebuiltRoadIds: string[];
  rebuiltBarrierIds: string[];
  skippedBuckets: string[];
  totalBuckets: number;
  buildCalls: number;
  syncMs: number;
  diagnostics: InfrastructureDiagnostic[];
}

export interface RoadDraftState {
  mode: 'road' | 'barrier' | null;
  points: IslandPathPoint[];
  roadStyle: RoadStyleId;
  roadWidth: number;
  roadCurbs: boolean;
  barrierStyle: BarrierStyleId;
  barrierHeight: number;
  barrierSpacing: number;
  barrierClosed: boolean;
}

interface ChunkInfraBucket {
  bucketKey: string;
  infra: IslandInfrastructure;
  roads: IslandRoad[];
  barriers: IslandBarrier[];
  intersectingChunkKeys: Set<string>;
  crossesWater: boolean;
  lastContentSig: string;
  lastTerrainRevisionSig: string;
  lastWaterSig: string;
  lastTerrainToken: string;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

function computePathBounds(points: readonly IslandPathPoint[], pad: number): WorldRect {
  if (!points.length) return { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return {
    minX: minX - pad,
    maxX: maxX + pad,
    minZ: minZ - pad,
    maxZ: maxZ + pad,
  };
}

function getIntersectingChunksForBounds(
  bounds: WorldRect,
  heightField: HeightField | null | undefined,
): string[] {
  if (!heightField) return ['chunk_global'];
  const list = heightField.getChunksInRect(bounds);
  if (!list.length) return ['chunk_0_0'];
  return list.map((c) => c.key);
}

function getAnchorChunkKey(
  points: readonly IslandPathPoint[],
  heightField: HeightField | null | undefined,
): string {
  if (!heightField || !points.length) return 'chunk_global';
  let sumX = 0;
  let sumZ = 0;
  for (const p of points) {
    sumX += p.x;
    sumZ += p.z;
  }
  const cxWorld = sumX / points.length;
  const czWorld = sumZ / points.length;
  const cx = Math.min(
    heightField.chunksX - 1,
    Math.max(0, Math.floor((cxWorld - heightField.minWorldX) / heightField.chunkSize)),
  );
  const cz = Math.min(
    heightField.chunksZ - 1,
    Math.max(0, Math.floor((czWorld - heightField.minWorldZ) / heightField.chunkSize)),
  );
  return `chunk_${cx}_${cz}`;
}

/**
 * External V8 adapter wrapping locked V7 `IslandInfrastructure` without modifying
 * `src/engine/IslandInfrastructure.ts`.
 * Provides chunk-isolated selective rebuilds, bridge/causeway elevation over rivers/lakes,
 * slope & water crossing diagnostics, and optional smooth terrain roadbed grading.
 */
export class RoadBarrierAdapter {
  public readonly group = new THREE.Group();
  public readonly roadsGroup = new THREE.Group();
  public readonly barriersGroup = new THREE.Group();
  public readonly draftGroup = new THREE.Group();

  private buckets = new Map<string, ChunkInfraBucket>();
  private draftInfra = new IslandInfrastructure();
  private lastSyncReport: RoadBarrierSyncReport = {
    rebuiltBuckets: [],
    rebuiltRoadIds: [],
    rebuiltBarrierIds: [],
    skippedBuckets: [],
    totalBuckets: 0,
    buildCalls: 0,
    syncMs: 0,
    diagnostics: [],
  };

  constructor() {
    this.group.name = 'RoadBarrierAdapter';
    this.roadsGroup.name = 'WorldRoads';
    this.barriersGroup.name = 'WorldBarriers';
    this.draftGroup.name = 'WorldInfraDraftPreview';
    this.draftGroup.userData.excludeFromExport = true;
    this.draftGroup.add(this.draftInfra.draftGroup);
    this.group.add(this.roadsGroup, this.barriersGroup, this.draftGroup);
  }

  getLastSyncReport(): RoadBarrierSyncReport {
    return this.lastSyncReport;
  }

  getStats(): { roadCount: number; barrierCount: number; bucketCount: number } {
    let roadCount = 0;
    let barrierCount = 0;
    for (const bucket of this.buckets.values()) {
      const s = bucket.infra.getStats();
      roadCount += s.roadCount;
      barrierCount += s.barrierCount;
    }
    return {
      roadCount,
      barrierCount,
      bucketCount: this.buckets.size,
    };
  }

  sampleAdaptedHeight(
    wx: number,
    wz: number,
    terrainSampler: TerrainSampler,
    waterMask: WaterMaskSampler | null,
    bridgeOverWater: boolean,
    bridgeClearance: number,
  ): number {
    const groundY = terrainSampler.getHeightAt(wx, wz);
    if (!bridgeOverWater) return groundY;

    if (waterMask && !waterMask.isEmpty()) {
      const wm = waterMask.sampleAt(wx, wz);
      if (wm.insideWater && wm.waterSurfaceY !== null) {
        return Math.max(groundY, wm.waterSurfaceY + bridgeClearance);
      }
      if (wm.bankWetness > 0.05 && wm.waterSurfaceY !== null) {
        const deckTarget = wm.waterSurfaceY + bridgeClearance;
        if (deckTarget > groundY) {
          const ramp = smoothstep01((wm.bankWetness - 0.05) / 0.95);
          return groundY + (deckTarget - groundY) * ramp;
        }
      }
    }

    const seaLevel = terrainSampler.seaLevel;
    if (groundY < seaLevel + 0.05) {
      const seaDeck = seaLevel + bridgeClearance * 0.95;
      const depthBelow = Math.max(0, seaLevel + 0.05 - groundY);
      const ramp = smoothstep01(depthBelow / 0.45);
      return groundY + (seaDeck - groundY) * ramp;
    }

    return groundY;
  }

  analyzePathEntity(
    entity: { id: string; name: string; kind: 'road' | 'barrier'; style: string; points: readonly IslandPathPoint[]; closed: boolean; halfPad: number },
    terrainSampler: TerrainSampler,
    waterMask: WaterMaskSampler | null,
    heightField: HeightField | null | undefined,
    options?: { slopeWarningDeg?: number; bridgeOverWater?: boolean },
  ): InfrastructureDiagnostic {
    const slopeWarningDeg = options?.slopeWarningDeg ?? 35;
    const bridgeOverWater = options?.bridgeOverWater ?? true;
    const intersectingChunks = getIntersectingChunksForBounds(
      computePathBounds(entity.points, entity.halfPad + 1.5),
      heightField,
    );

    if (entity.points.length < 2) {
      return {
        entityId: entity.id,
        kind: entity.kind,
        name: entity.name,
        style: entity.style,
        lengthMeters: 0,
        minHeight: 0,
        maxHeight: 0,
        maxSlopeDeg: 0,
        waterCrossings: 0,
        submergedSamples: 0,
        bridgeElevated: false,
        warnings: [{ code: 'short-path', message: `${entity.name} needs at least 2 points.` }],
        intersectingChunks,
      };
    }

    let lengthMeters = 0;
    let minHeight = Infinity;
    let maxHeight = -Infinity;
    let maxSlopeDeg = 0;
    let waterCrossings = 0;
    let submergedSamples = 0;
    let prevInWater = false;

    const segCount = entity.closed ? entity.points.length : entity.points.length - 1;
    for (let i = 0; i < segCount; i++) {
      const a = entity.points[i];
      const b = entity.points[(i + 1) % entity.points.length];
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      lengthMeters += segLen;
      const steps = Math.max(2, Math.ceil(segLen / 1.0));
      for (let s = 0; s <= steps; s++) {
        if (i > 0 && s === 0) continue;
        const t = s / steps;
        const wx = a.x + (b.x - a.x) * t;
        const wz = a.z + (b.z - a.z) * t;
        const h = terrainSampler.getHeightAt(wx, wz);
        const slope = terrainSampler.getSlopeAt(wx, wz);
        const deg = (Math.atan(slope) * 180) / Math.PI;
        if (h < minHeight) minHeight = h;
        if (h > maxHeight) maxHeight = h;
        if (deg > maxSlopeDeg) maxSlopeDeg = deg;

        const wm = waterMask && !waterMask.isEmpty() ? waterMask.sampleAt(wx, wz) : null;
        const inWater = Boolean(wm?.insideWater) || h < terrainSampler.seaLevel - 0.05;
        if (inWater) {
          submergedSamples += 1;
          if (!prevInWater) waterCrossings += 1;
        }
        prevInWater = inWater;
      }
    }

    const warnings: InfrastructureWarning[] = [];
    if (waterCrossings > 0 || submergedSamples > 0) {
      warnings.push({
        code: 'water-crossing',
        waterCrossings: Math.max(1, waterCrossings),
        message:
          entity.kind === 'road' && bridgeOverWater
            ? `Crosses water (${Math.max(1, waterCrossings)}×) — elevated bridge deck active`
            : `Crosses water or submerged shore (${submergedSamples} samples)`,
      });
    }
    if (maxSlopeDeg > slopeWarningDeg) {
      warnings.push({
        code: 'steep-slope',
        maxSlopeDeg: Number(maxSlopeDeg.toFixed(1)),
        message: `Steep terrain gradient (${maxSlopeDeg.toFixed(1)}° > ${slopeWarningDeg}°)`,
      });
    }

    return {
      entityId: entity.id,
      kind: entity.kind,
      name: entity.name,
      style: entity.style,
      lengthMeters: Number(lengthMeters.toFixed(1)),
      minHeight: Number((Number.isFinite(minHeight) ? minHeight : 0).toFixed(2)),
      maxHeight: Number((Number.isFinite(maxHeight) ? maxHeight : 0).toFixed(2)),
      maxSlopeDeg: Number(maxSlopeDeg.toFixed(1)),
      waterCrossings,
      submergedSamples,
      bridgeElevated: entity.kind === 'road' && bridgeOverWater && (waterCrossings > 0 || submergedSamples > 0),
      warnings,
      intersectingChunks,
    };
  }

  analyzeProject(
    project: WorldProject,
    options: Pick<RoadBarrierSyncOptions, 'heightField' | 'terrainSampler' | 'waterMask' | 'bridgeOverWater' | 'slopeWarningDeg'>,
  ): InfrastructureDiagnostic[] {
    const out: InfrastructureDiagnostic[] = [];
    for (const road of project.roads) {
      out.push(
        this.analyzePathEntity(
          {
            id: road.id,
            name: road.name,
            kind: 'road',
            style: road.style,
            points: road.points,
            closed: false,
            halfPad: Math.max(0.5, road.width * 0.5),
          },
          options.terrainSampler,
          options.waterMask ?? null,
          options.heightField,
          { slopeWarningDeg: options.slopeWarningDeg, bridgeOverWater: options.bridgeOverWater },
        ),
      );
    }
    for (const bar of project.barriers) {
      out.push(
        this.analyzePathEntity(
          {
            id: bar.id,
            name: bar.name,
            kind: 'barrier',
            style: bar.style,
            points: bar.points,
            closed: bar.closed,
            halfPad: 1.0,
          },
          options.terrainSampler,
          options.waterMask ?? null,
          options.heightField,
          { slopeWarningDeg: options.slopeWarningDeg, bridgeOverWater: false },
        ),
      );
    }
    return out;
  }

  /**
   * Synchronizes World roads & barriers via chunk-isolated `IslandInfrastructure` buckets.
   * Editing a road or sculpting terrain in one chunk leaves untouched buckets completely idle (0 build calls).
   */
  syncWorld(project: WorldProject, options: RoadBarrierSyncOptions): RoadBarrierSyncReport {
    const t0 = performance.now();
    const bridgeOverWater = options.bridgeOverWater ?? true;
    const bridgeClearance = options.bridgeClearance ?? 0.38;
    const heightField = options.heightField ?? null;
    const waterMask = options.waterMask ?? null;

    this.roadsGroup.visible = isLayerVisible(project.layers, WORLD_LAYER_IDS.ROADS);
    this.barriersGroup.visible = isLayerVisible(project.layers, WORLD_LAYER_IDS.BARRIERS);

    const dirtyChunkSet = new Set<string>(options.dirtyChunkKeys ?? []);
    if (options.dirtyRect && heightField) {
      for (const chunk of heightField.getChunksInRect(options.dirtyRect)) {
        dirtyChunkSet.add(chunk.key);
      }
    }

    // Group roads and barriers by spatial anchor chunk bucket
    const desiredBuckets = new Map<
      string,
      { roads: IslandRoad[]; barriers: IslandBarrier[]; intersecting: Set<string> }
    >();

    const ensureDesired = (bucketKey: string) => {
      let entry = desiredBuckets.get(bucketKey);
      if (!entry) {
        entry = { roads: [], barriers: [], intersecting: new Set<string>() };
        desiredBuckets.set(bucketKey, entry);
      }
      return entry;
    };

    for (const road of project.roads) {
      const bucketKey = `road:${getAnchorChunkKey(road.points, heightField)}`;
      const entry = ensureDesired(bucketKey);
      entry.roads.push(road);
      const chunks = getIntersectingChunksForBounds(
        computePathBounds(road.points, road.width * 0.5 + 1.5),
        heightField,
      );
      for (const ck of chunks) entry.intersecting.add(ck);
    }

    for (const barrier of project.barriers) {
      const bucketKey = `barrier:${getAnchorChunkKey(barrier.points, heightField)}`;
      const entry = ensureDesired(bucketKey);
      entry.barriers.push(barrier);
      const chunks = getIntersectingChunksForBounds(
        computePathBounds(barrier.points, 1.5),
        heightField,
      );
      for (const ck of chunks) entry.intersecting.add(ck);
    }

    // Remove buckets that no longer own any roads or barriers
    for (const [key, bucket] of Array.from(this.buckets.entries())) {
      if (!desiredBuckets.has(key)) {
        this.roadsGroup.remove(bucket.infra.roadsGroup);
        this.barriersGroup.remove(bucket.infra.barriersGroup);
        bucket.infra.dispose();
        this.buckets.delete(key);
      }
    }

    const diagnostics = this.analyzeProject(project, {
      heightField,
      terrainSampler: options.terrainSampler,
      waterMask,
      bridgeOverWater,
      slopeWarningDeg: options.slopeWarningDeg,
    });
    const diagById = new Map(diagnostics.map((d) => [d.entityId, d]));

    const waterSig = JSON.stringify({
      seaLevel: project.settings.seaLevel,
      rivers: project.water.rivers.map((r) => ({ id: r.id, width: r.width, pts: r.points })),
      lakes: project.water.lakes.map((l) => ({ id: l.id, level: l.waterLevel, b: l.boundary })),
      bridgeOverWater,
      bridgeClearance,
    });

    const rebuiltBuckets: string[] = [];
    const skippedBuckets: string[] = [];
    const rebuiltRoadIds: string[] = [];
    const rebuiltBarrierIds: string[] = [];
    let buildCalls = 0;

    const roadHeightFn = (x: number, z: number) =>
      this.sampleAdaptedHeight(
        x,
        z,
        options.terrainSampler,
        waterMask,
        bridgeOverWater,
        bridgeClearance,
      );
    const barrierHeightFn = (x: number, z: number) => options.terrainSampler.getHeightAt(x, z);

    for (const [bucketKey, desired] of desiredBuckets.entries()) {
      let bucket = this.buckets.get(bucketKey);
      const isNew = !bucket;
      if (!bucket) {
        const infra = new IslandInfrastructure();
        bucket = {
          bucketKey,
          infra,
          roads: [],
          barriers: [],
          intersectingChunkKeys: new Set(),
          crossesWater: false,
          lastContentSig: '',
          lastTerrainRevisionSig: '',
          lastWaterSig: '',
          lastTerrainToken: '',
        };
        this.buckets.set(bucketKey, bucket);
        this.roadsGroup.add(infra.roadsGroup);
        this.barriersGroup.add(infra.barriersGroup);
      }

      const sortedChunks = Array.from(desired.intersecting).sort();
      const chunkRevSig = heightField
        ? sortedChunks
            .map((ck) => `${ck}:${heightField.getChunk(ck)?.revision ?? 0}`)
            .join('|')
        : `${project.settings.seed}:${project.settings.terrainResolution}`;

      const contentSig = JSON.stringify({
        roads: desired.roads,
        barriers: desired.barriers,
      });

      const crossesWater =
        desired.roads.some((r) => (diagById.get(r.id)?.waterCrossings ?? 0) > 0 || (diagById.get(r.id)?.submergedSamples ?? 0) > 0) ||
        desired.barriers.some((b) => (diagById.get(b.id)?.waterCrossings ?? 0) > 0);

      const dirtyHit =
        dirtyChunkSet.size > 0 && sortedChunks.some((ck) => dirtyChunkSet.has(ck));

      const terrainChanged = chunkRevSig !== bucket.lastTerrainRevisionSig;
      const contentChanged = contentSig !== bucket.lastContentSig;
      const waterChangedForCrossers =
        bucket.lastWaterSig !== waterSig && (crossesWater || bucket.crossesWater);

      const shouldSync =
        Boolean(options.forceRebuildAll) ||
        isNew ||
        dirtyHit ||
        terrainChanged ||
        contentChanged ||
        waterChangedForCrossers;

      if (!shouldSync) {
        skippedBuckets.push(bucketKey);
        continue;
      }

      // Compute exact entities inside this bucket that actually changed vs remain cached in IslandInfrastructure
      const prevRoadSig = new Map(bucket.roads.map((r) => [r.id, JSON.stringify(r)]));
      const prevBarSig = new Map(bucket.barriers.map((b) => [b.id, JSON.stringify(b)]));

      const effectiveWaterSig = crossesWater || bucket.crossesWater ? waterSig : bucket.lastWaterSig;
      const bucketKeyToken = `${chunkRevSig}|${bridgeOverWater ? 1 : 0}|${effectiveWaterSig}`;
      const terrainTokenChanged =
        isNew || Boolean(options.forceRebuildAll) || dirtyHit || terrainChanged || waterChangedForCrossers || bucket.lastTerrainToken !== bucketKeyToken;

      for (const r of desired.roads) {
        if (terrainTokenChanged || prevRoadSig.get(r.id) !== JSON.stringify(r)) {
          rebuiltRoadIds.push(r.id);
        }
      }
      for (const b of desired.barriers) {
        if (terrainTokenChanged || prevBarSig.get(b.id) !== JSON.stringify(b)) {
          rebuiltBarrierIds.push(b.id);
        }
      }

      // Road buckets always get bridge-adapted height sampling when bridgeOverWater is enabled;
      // barrier buckets always follow ground terrain contours cleanly.
      const bucketHeightFn = desired.roads.length > 0 ? roadHeightFn : barrierHeightFn;

      bucket.infra.sync(desired.roads, desired.barriers, bucketHeightFn, bucketKeyToken);
      bucket.roads = desired.roads.map((r) => ({ ...r, points: r.points.map((p) => ({ ...p })) }));
      bucket.barriers = desired.barriers.map((b) => ({ ...b, points: b.points.map((p) => ({ ...p })) }));
      bucket.intersectingChunkKeys = desired.intersecting;
      bucket.crossesWater = crossesWater;
      bucket.lastContentSig = contentSig;
      bucket.lastTerrainRevisionSig = chunkRevSig;
      bucket.lastWaterSig = effectiveWaterSig;
      bucket.lastTerrainToken = bucketKeyToken;

      rebuiltBuckets.push(bucketKey);
      buildCalls += 1;
    }

    const report: RoadBarrierSyncReport = {
      rebuiltBuckets,
      rebuiltRoadIds,
      rebuiltBarrierIds,
      skippedBuckets,
      totalBuckets: this.buckets.size,
      buildCalls,
      syncMs: Number((performance.now() - t0).toFixed(2)),
      diagnostics,
    };
    this.lastSyncReport = report;
    return report;
  }

  updateDraftPreview(
    draft: RoadDraftState,
    terrainSampler: TerrainSampler,
    waterMask: WaterMaskSampler | null,
    bridgeOverWater = true,
  ): void {
    this.draftInfra.updateDraftPreview(draft, (x, z) =>
      draft.mode === 'road'
        ? this.sampleAdaptedHeight(x, z, terrainSampler, waterMask, bridgeOverWater, 0.38)
        : terrainSampler.getHeightAt(x, z),
    );
  }

  /**
   * Non-destructively smooths/grades terrain under a road centerline across intersecting chunks,
   * returning modified chunk keys so only affected chunks rebuild.
   */
  gradeTerrainAlongRoad(
    heightField: HeightField,
    road: IslandRoad,
    options?: { shoulderBlend?: number; strength?: number },
  ): string[] {
    if (road.points.length < 2) return [];
    const shoulder = Math.max(0.8, options?.shoulderBlend ?? 2.2);
    const strength = Math.max(0.1, Math.min(1, options?.strength ?? 0.8));
    const halfW = Math.max(0.5, road.width * 0.5);
    const outer = halfW + shoulder;
    const bounds = computePathBounds(road.points, outer + 1);

    // Pre-sample centerline smoothed profile along the road polyline
    const samples: Array<{ x: number; z: number; targetY: number }> = [];
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.max(2, Math.ceil(len / Math.max(0.5, heightField.cellSize * 0.75)));
      for (let s = 0; s <= steps; s++) {
        if (i > 0 && s === 0) continue;
        const t = s / steps;
        const x = a.x + (b.x - a.x) * t;
        const z = a.z + (b.z - a.z) * t;
        samples.push({ x, z, targetY: heightField.getHeightAt(x, z) });
      }
    }

    // 1-pass moving average smoothing along centerline to soften bumps
    const smoothedY = samples.map((_, idx) => {
      let sum = 0;
      let count = 0;
      for (let k = -2; k <= 2; k++) {
        const j = Math.max(0, Math.min(samples.length - 1, idx + k));
        sum += samples[j].targetY;
        count += 1;
      }
      return sum / count;
    });
    for (let i = 0; i < samples.length; i++) {
      samples[i].targetY = smoothedY[i];
    }

    return heightField.modifyRect(bounds, (wx, wz, curH) => {
      let bestDistSq = Infinity;
      let bestTargetY = curH;
      for (let i = 0; i < samples.length - 1; i++) {
        const a = samples[i];
        const b = samples[i + 1];
        const vx = b.x - a.x;
        const vz = b.z - a.z;
        const lenSq = vx * vx + vz * vz;
        const t =
          lenSq <= 1e-8 ? 0 : Math.max(0, Math.min(1, ((wx - a.x) * vx + (wz - a.z) * vz) / lenSq));
        const px = a.x + t * vx;
        const pz = a.z + t * vz;
        const dSq = (wx - px) * (wx - px) + (wz - pz) * (wz - pz);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestTargetY = a.targetY + (b.targetY - a.targetY) * t;
        }
      }
      const dist = Math.sqrt(bestDistSq);
      if (dist > outer) return curH;
      const blendT = dist <= halfW ? 1 : 1 - smoothstep01((dist - halfW) / shoulder);
      const w = blendT * strength;
      return curH + (bestTargetY - curH) * w;
    });
  }

  dispose(): void {
    for (const bucket of this.buckets.values()) {
      this.roadsGroup.remove(bucket.infra.roadsGroup);
      this.barriersGroup.remove(bucket.infra.barriersGroup);
      bucket.infra.dispose();
    }
    this.buckets.clear();
    this.draftInfra.dispose();
  }
}
