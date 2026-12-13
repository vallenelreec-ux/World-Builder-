import type { IslandPathPoint } from '../types/lab';
import type { LakeDefinition, RiverDefinition } from '../types/world';
import type { HeightField, WorldRect } from '../terrain/HeightField';

export interface AdaptiveRiverDimensions {
  effectiveWidth: number;
  effectiveHalfWidth: number;
  bankBlend: number;
}

export interface RiverSamplePoint {
  x: number;
  z: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  distanceAlong: number;
  waterSurfaceY: number;
  bedBottomY: number;
  bankHeight: number;
}

export interface RiverCarveProfile {
  riverId: string;
  name: string;
  carveTerrain: boolean;
  dimensions: AdaptiveRiverDimensions;
  depth: number;
  flowSpeed: number;
  samples: RiverSamplePoint[];
  bounds: WorldRect;
  minWaterY: number;
  maxWaterY: number;
  hasSlopeWarning: boolean;
}

export interface WaterMaskSample {
  insideWater: boolean;
  submergedDepth: number;
  bankWetness: number;
  waterSurfaceY: number | null;
  kind: 'none' | 'river' | 'lake';
  sourceId: string | null;
}

export interface WaterCarveReport {
  carvedChunks: string[];
  carvedVertexCount: number;
  riverProfiles: RiverCarveProfile[];
  waterMask: WaterMaskSampler;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (Math.abs(edge1 - edge0) < 1e-6) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function getAdaptiveRiverDimensions(
  river: Pick<RiverDefinition, 'width' | 'bankWidth'>,
  cellSize: number,
): AdaptiveRiverDimensions {
  const safeCell = Math.max(0.25, cellSize);
  const effectiveWidth = Math.max(Math.max(0.5, river.width), safeCell * 2.2);
  const bankBlend = Math.max(Math.max(0.5, river.bankWidth), safeCell * 1.5);
  return {
    effectiveWidth,
    effectiveHalfWidth: effectiveWidth * 0.5,
    bankBlend,
  };
}

export function getAdaptiveLakeBankBlend(
  lake: Pick<LakeDefinition, 'bankWidth'>,
  cellSize: number,
): number {
  return Math.max(Math.max(0.5, lake.bankWidth), Math.max(0.25, cellSize) * 1.5);
}

function pointToSegmentDistSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): { distSq: number; t: number } {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq <= 1e-8) {
    const dx = px - ax;
    const dz = pz - az;
    return { distSq: dx * dx + dz * dz, t: 0 };
  }
  const t = clamp01(((px - ax) * vx + (pz - az) * vz) / lenSq);
  const projX = ax + t * vx;
  const projZ = az + t * vz;
  const dx = px - projX;
  const dz = pz - projZ;
  return { distSq: dx * dx + dz * dz, t };
}

function isPointInPolygon(px: number, pz: number, poly: readonly IslandPathPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const zi = poly[i].z;
    const xj = poly[j].x;
    const zj = poly[j].z;
    const intersect = zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function signedDistanceToPolygon(px: number, pz: number, poly: readonly IslandPathPoint[]): number {
  if (poly.length < 3) return Infinity;
  let minSq = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const { distSq } = pointToSegmentDistSq(px, pz, a.x, a.z, b.x, b.z);
    if (distSq < minSq) minSq = distSq;
  }
  const d = Math.sqrt(minSq);
  return isPointInPolygon(px, pz, poly) ? -d : d;
}

function computePolygonBounds(points: readonly IslandPathPoint[], pad: number): WorldRect {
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
  if (!points.length) return { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  return {
    minX: minX - pad,
    maxX: maxX + pad,
    minZ: minZ - pad,
    maxZ: maxZ + pad,
  };
}

function resampleCatmullPolyline(
  controlPoints: readonly IslandPathPoint[],
  stepMeters: number,
): IslandPathPoint[] {
  if (controlPoints.length < 2) return controlPoints.map((p) => ({ ...p }));
  const out: IslandPathPoint[] = [];
  const step = Math.max(0.45, stepMeters);
  const n = controlPoints.length;

  for (let i = 0; i < n - 1; i++) {
    const p0 = controlPoints[Math.max(0, i - 1)];
    const p1 = controlPoints[i];
    const p2 = controlPoints[i + 1];
    const p3 = controlPoints[Math.min(n - 1, i + 2)];
    const segLen = Math.hypot(p2.x - p1.x, p2.z - p1.z);
    const subSteps = Math.max(1, Math.ceil(segLen / step));

    for (let s = 0; s < subSteps; s++) {
      const t = s / subSteps;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const z =
        0.5 *
        (2 * p1.z +
          (-p0.z + p2.z) * t +
          (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 +
          (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3);
      out.push({ x, z });
    }
  }
  const last = controlPoints[n - 1];
  out.push({ x: last.x, z: last.z });
  return out;
}

export function buildRiverCarveProfile(
  river: RiverDefinition,
  sampleHeightAt: (wx: number, wz: number) => number,
  cellSize: number,
  options?: { probeOuterBanksOnly?: boolean },
): RiverCarveProfile {
  const dimensions = getAdaptiveRiverDimensions(river, cellSize);
  const stepMeters = Math.max(0.5, Math.min(1.35, cellSize * 0.68));
  const rawPts = resampleCatmullPolyline(river.points, stepMeters);
  const safeDepth = Math.max(0.25, river.depth);

  const probeOuter = Boolean(options?.probeOuterBanksOnly);
  const bankProbeDist = dimensions.effectiveHalfWidth + dimensions.bankBlend * (probeOuter ? 0.72 : 0.35);
  const samples: RiverSamplePoint[] = [];
  let accumDist = 0;
  let runningWaterY = Infinity;
  let minWaterY = Infinity;
  let maxWaterY = -Infinity;
  let hasSlopeWarning = false;

  for (let i = 0; i < rawPts.length; i++) {
    const cur = rawPts[i];
    const prev = rawPts[Math.max(0, i - 1)];
    const next = rawPts[Math.min(rawPts.length - 1, i + 1)];
    if (i > 0) {
      accumDist += Math.hypot(cur.x - rawPts[i - 1].x, cur.z - rawPts[i - 1].z);
    }

    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const tLen = Math.hypot(tx, tz) || 1;
    tx /= tLen;
    tz /= tLen;
    const nx = -tz;
    const nz = tx;

    const hLeft = sampleHeightAt(cur.x - nx * bankProbeDist, cur.z - nz * bankProbeDist);
    const hRight = sampleHeightAt(cur.x + nx * bankProbeDist, cur.z + nz * bankProbeDist);
    const hCenter = probeOuter ? Math.min(hLeft, hRight) : sampleHeightAt(cur.x, cur.z);
    // Minimum across local banks guarantees water strip never floats in open air on hillsides
    const localBankMin = Math.min(hCenter, hLeft, hRight);
    const targetRawWaterY = localBankMin + river.waterLevelOffset;

    if (i === 0) {
      runningWaterY = targetRawWaterY;
    } else {
      if (targetRawWaterY - runningWaterY > 0.35) {
        hasSlopeWarning = true;
      }
      // Monotonic non-increasing water elevation from upstream source to downstream mouth
      runningWaterY = Math.min(runningWaterY, targetRawWaterY);
    }

    const bedBottomY = runningWaterY - safeDepth;
    if (runningWaterY < minWaterY) minWaterY = runningWaterY;
    if (runningWaterY > maxWaterY) maxWaterY = runningWaterY;

    samples.push({
      x: cur.x,
      z: cur.z,
      tx,
      tz,
      nx,
      nz,
      distanceAlong: accumDist,
      waterSurfaceY: runningWaterY,
      bedBottomY,
      bankHeight: Math.min(hLeft, hRight),
    });
  }

  return {
    riverId: river.id,
    name: river.name,
    carveTerrain: river.carveTerrain,
    dimensions,
    depth: safeDepth,
    flowSpeed: river.flowSpeed,
    samples,
    bounds: computePolygonBounds(rawPts, dimensions.effectiveHalfWidth + dimensions.bankBlend + 1),
    minWaterY: Number.isFinite(minWaterY) ? minWaterY : 0,
    maxWaterY: Number.isFinite(maxWaterY) ? maxWaterY : 0,
    hasSlopeWarning,
  };
}

export function buildWaterMaskFromExistingHeightField(
  heightField: HeightField,
  rivers: readonly RiverDefinition[],
  lakes: readonly LakeDefinition[],
): { riverProfiles: RiverCarveProfile[]; waterMask: WaterMaskSampler } {
  const validRivers = rivers.filter((r) => r.points.length >= 2);
  const validLakes = lakes.filter((l) => l.boundary.length >= 3);
  const riverProfiles = validRivers.map((river) =>
    buildRiverCarveProfile(river, (wx, wz) => heightField.getHeightAt(wx, wz), heightField.cellSize, {
      probeOuterBanksOnly: river.carveTerrain,
    }),
  );
  const preparedLakes: PreparedLakeEntry[] = validLakes.map((lake) => {
    const bankBlend = getAdaptiveLakeBankBlend(lake, heightField.cellSize);
    return {
      lake,
      bankBlend,
      bounds: computePolygonBounds(lake.boundary, bankBlend + 1),
    };
  });
  return {
    riverProfiles,
    waterMask: new WaterMaskSampler(riverProfiles, preparedLakes),
  };
}

interface PreparedLakeEntry {
  lake: LakeDefinition;
  bankBlend: number;
  bounds: WorldRect;
}

export class WaterMaskSampler {
  private riverProfiles: readonly RiverCarveProfile[];
  private lakes: readonly PreparedLakeEntry[];

  constructor(riverProfiles: readonly RiverCarveProfile[] = [], lakes: readonly PreparedLakeEntry[] = []) {
    this.riverProfiles = riverProfiles;
    this.lakes = lakes;
  }

  isEmpty(): boolean {
    return this.riverProfiles.length === 0 && this.lakes.length === 0;
  }

  sampleAt(wx: number, wz: number): WaterMaskSample {
    let bestWetness = 0;
    let insideWater = false;
    let submergedDepth = 0;
    let waterSurfaceY: number | null = null;
    let kind: 'none' | 'river' | 'lake' = 'none';
    let sourceId: string | null = null;

    for (const rp of this.riverProfiles) {
      if (
        wx < rp.bounds.minX ||
        wx > rp.bounds.maxX ||
        wz < rp.bounds.minZ ||
        wz > rp.bounds.maxZ ||
        rp.samples.length < 2
      ) {
        continue;
      }

      let bestDistSq = Infinity;
      let bestWaterY = rp.samples[0].waterSurfaceY;
      for (let i = 0; i < rp.samples.length - 1; i++) {
        const a = rp.samples[i];
        const b = rp.samples[i + 1];
        const seg = pointToSegmentDistSq(wx, wz, a.x, a.z, b.x, b.z);
        if (seg.distSq < bestDistSq) {
          bestDistSq = seg.distSq;
          bestWaterY = a.waterSurfaceY + (b.waterSurfaceY - a.waterSurfaceY) * seg.t;
        }
      }

      const dist = Math.sqrt(bestDistSq);
      const outer = rp.dimensions.effectiveHalfWidth + rp.dimensions.bankBlend;
      if (dist <= outer) {
        if (dist <= rp.dimensions.effectiveHalfWidth) {
          const centerNorm = dist / Math.max(0.01, rp.dimensions.effectiveHalfWidth);
          const depth = rp.depth * (1 - centerNorm * centerNorm * 0.45);
          if (!insideWater || depth > submergedDepth) {
            insideWater = true;
            submergedDepth = depth;
            waterSurfaceY = bestWaterY;
            kind = 'river';
            sourceId = rp.riverId;
          }
          bestWetness = 1;
        } else {
          const bankT =
            1 -
            smoothstep(
              rp.dimensions.effectiveHalfWidth,
              rp.dimensions.effectiveHalfWidth + rp.dimensions.bankBlend,
              dist,
            );
          if (bankT > bestWetness) {
            bestWetness = bankT;
            if (!insideWater) {
              waterSurfaceY = bestWaterY;
              kind = 'river';
              sourceId = rp.riverId;
            }
          }
        }
      }
    }

    for (const entry of this.lakes) {
      const { lake, bankBlend, bounds } = entry;
      if (wx < bounds.minX || wx > bounds.maxX || wz < bounds.minZ || wz > bounds.maxZ) {
        continue;
      }
      const sd = signedDistanceToPolygon(wx, wz, lake.boundary);
      if (sd <= bankBlend) {
        if (sd <= 0) {
          const innerT = clamp01(-sd / Math.max(1.0, bankBlend));
          const depth = Math.max(0.2, lake.depth * (0.35 + 0.65 * innerT));
          if (!insideWater || depth > submergedDepth) {
            insideWater = true;
            submergedDepth = depth;
            waterSurfaceY = lake.waterLevel;
            kind = 'lake';
            sourceId = lake.id;
          }
          bestWetness = 1;
        } else {
          const bankT = 1 - smoothstep(0, bankBlend, sd);
          if (bankT > bestWetness) {
            bestWetness = bankT;
            if (!insideWater) {
              waterSurfaceY = lake.waterLevel;
              kind = 'lake';
              sourceId = lake.id;
            }
          }
        }
      }
    }

    return {
      insideWater,
      submergedDepth,
      bankWetness: bestWetness,
      waterSurfaceY,
      kind,
      sourceId,
    };
  }
}

export function carveWaterFeaturesIntoHeightField(
  heightField: HeightField,
  rivers: readonly RiverDefinition[],
  lakes: readonly LakeDefinition[],
): WaterCarveReport {
  const validRivers = rivers.filter((r) => r.points.length >= 2);
  const validLakes = lakes.filter((l) => l.boundary.length >= 3);

  // Sample bank elevations BEFORE carving so slopes reflect natural ground height
  const riverProfiles = validRivers.map((river) =>
    buildRiverCarveProfile(river, (wx, wz) => heightField.getHeightAt(wx, wz), heightField.cellSize),
  );

  const preparedLakes: PreparedLakeEntry[] = validLakes.map((lake) => {
    const bankBlend = getAdaptiveLakeBankBlend(lake, heightField.cellSize);
    return {
      lake,
      bankBlend,
      bounds: computePolygonBounds(lake.boundary, bankBlend + 1),
    };
  });

  const touchedChunkSet = new Set<string>();
  let carvedVertexCount = 0;

  // 1. Carve terrain for all rivers with carveTerrain = true
  for (const profile of riverProfiles) {
    if (!profile.carveTerrain || profile.samples.length < 2) continue;
    const chunks = heightField.getChunksInRect(profile.bounds);
    const hw = profile.dimensions.effectiveHalfWidth;
    const outer = hw + profile.dimensions.bankBlend;

    for (const chunk of chunks) {
      let chunkModified = false;
      for (let r = 0; r < chunk.rows; r++) {
        const wz = chunk.originZ + r * chunk.stepZ;
        if (wz < profile.bounds.minZ || wz > profile.bounds.maxZ) continue;
        for (let c = 0; c < chunk.cols; c++) {
          const wx = chunk.originX + c * chunk.stepX;
          if (wx < profile.bounds.minX || wx > profile.bounds.maxX) continue;

          let minDistSq = Infinity;
          let interpBedY = profile.samples[0].bedBottomY;
          let interpWaterY = profile.samples[0].waterSurfaceY;
          for (let i = 0; i < profile.samples.length - 1; i++) {
            const a = profile.samples[i];
            const b = profile.samples[i + 1];
            const seg = pointToSegmentDistSq(wx, wz, a.x, a.z, b.x, b.z);
            if (seg.distSq < minDistSq) {
              minDistSq = seg.distSq;
              interpBedY = a.bedBottomY + (b.bedBottomY - a.bedBottomY) * seg.t;
              interpWaterY = a.waterSurfaceY + (b.waterSurfaceY - a.waterSurfaceY) * seg.t;
            }
          }

          const dist = Math.sqrt(minDistSq);
          if (dist > outer) continue;

          const idx = r * chunk.cols + c;
          const curH = chunk.heights[idx];

          // Smooth U-shaped channel profile inside effectiveHalfWidth, outer blend toward bank
          let carvedH = curH;
          if (dist <= hw) {
            const wallProfile = Math.pow(dist / Math.max(0.01, hw), 1.85);
            const targetChannelH = interpBedY + wallProfile * (interpWaterY - interpBedY);
            carvedH = Math.min(curH, targetChannelH);
          } else {
            const bankT = smoothstep(hw, outer, dist);
            const lipTarget = Math.min(curH, interpWaterY + 0.16);
            const blended = lipTarget + (curH - lipTarget) * bankT;
            carvedH = Math.min(curH, blended);
          }

          if (carvedH < curH - 1e-5) {
            chunk.heights[idx] = carvedH;
            chunkModified = true;
            carvedVertexCount += 1;
          }
        }
      }

      if (chunkModified) {
        chunk.revision += 1;
        heightField.markChunkDirty(chunk.key);
        touchedChunkSet.add(chunk.key);
      }
    }
  }

  // 2. Carve terrain for all lakes with carveTerrain = true
  for (const entry of preparedLakes) {
    const { lake, bankBlend, bounds } = entry;
    if (!lake.carveTerrain) continue;
    const chunks = heightField.getChunksInRect(bounds);
    const floorY = lake.waterLevel - Math.max(0.3, lake.depth);
    const lipY = lake.waterLevel + 0.14;

    for (const chunk of chunks) {
      let chunkModified = false;
      for (let r = 0; r < chunk.rows; r++) {
        const wz = chunk.originZ + r * chunk.stepZ;
        if (wz < bounds.minZ || wz > bounds.maxZ) continue;
        for (let c = 0; c < chunk.cols; c++) {
          const wx = chunk.originX + c * chunk.stepX;
          if (wx < bounds.minX || wx > bounds.maxX) continue;

          const sd = signedDistanceToPolygon(wx, wz, lake.boundary);
          if (sd > bankBlend) continue;

          const idx = r * chunk.cols + c;
          const curH = chunk.heights[idx];
          let targetH = curH;

          if (sd <= 0) {
            const depthT = smoothstep(0, Math.max(1.2, bankBlend * 1.35), -sd);
            const basinY = lipY + (floorY - lipY) * depthT;
            targetH = Math.min(curH, basinY);
          } else {
            const outerT = smoothstep(0, bankBlend, sd);
            const rimY = Math.min(curH, lipY + 0.2);
            targetH = Math.min(curH, rimY + (curH - rimY) * outerT);
          }

          if (targetH < curH - 1e-5) {
            chunk.heights[idx] = targetH;
            chunkModified = true;
            carvedVertexCount += 1;
          }
        }
      }

      if (chunkModified) {
        chunk.revision += 1;
        heightField.markChunkDirty(chunk.key);
        touchedChunkSet.add(chunk.key);
      }
    }
  }

  return {
    carvedChunks: Array.from(touchedChunkSet),
    carvedVertexCount,
    riverProfiles,
    waterMask: new WaterMaskSampler(riverProfiles, preparedLakes),
  };
}
