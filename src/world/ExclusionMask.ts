import type { IslandBarrier, IslandPathPoint, IslandRoad } from '../types/lab';
import type {
  LakeDefinition,
  RiverDefinition,
  WorldPlacement,
  WorldProject,
} from '../types/world';
import type { TerrainSampler } from '../terrain/TerrainSampler';
import { getAdaptiveLakeBankBlend, getAdaptiveRiverDimensions, type WaterMaskSampler } from '../water/RiverCarver';

export type ExclusionRulePreset =
  | 'default'
  | 'strict'
  | 'foliage-edge-allowed'
  | 'building'
  | 'small-prop';

export type ExclusionBlockReason =
  | 'road'
  | 'barrier'
  | 'closed-barrier'
  | 'water'
  | 'sea-floor'
  | 'building'
  | 'steep-slope';

export interface ExclusionQueryOptions {
  rule?: ExclusionRulePreset;
  radius?: number;
  roadMargin?: number;
  barrierMargin?: number;
  waterMargin?: number;
  allowClosedBarrierInterior?: boolean;
  allowSeaFloor?: boolean;
  minShoreClearance?: number;
  maxSlope?: number;
}

export interface ExclusionQueryResult {
  blocked: boolean;
  reason: ExclusionBlockReason | null;
  sourceId: string | null;
  sourceName: string | null;
  distanceToEdge: number;
}

interface Bounds2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface IndexedRoad {
  road: IslandRoad;
  halfWidth: number;
  bounds: Bounds2D;
}

interface IndexedBarrier {
  barrier: IslandBarrier;
  halfThickness: number;
  bounds: Bounds2D;
}

interface IndexedRiver {
  river: RiverDefinition;
  halfWidth: number;
  bankBlend: number;
  bounds: Bounds2D;
}

interface IndexedLake {
  lake: LakeDefinition;
  bankBlend: number;
  bounds: Bounds2D;
}

interface IndexedBuilding {
  id: string;
  name: string;
  x: number;
  z: number;
  radius: number;
}

function pointToSegmentDistance(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq <= 1e-8) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / lenSq));
  return Math.hypot(px - (ax + t * vx), pz - (az + t * vz));
}

function distanceToPolyline(
  px: number,
  pz: number,
  points: readonly IslandPathPoint[],
  closed: boolean,
): number {
  if (points.length === 0) return Infinity;
  if (points.length === 1) return Math.hypot(px - points[0].x, pz - points[0].z);
  let minD = Infinity;
  const segCount = closed ? points.length : points.length - 1;
  for (let i = 0; i < segCount; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const d = pointToSegmentDistance(px, pz, a.x, a.z, b.x, b.z);
    if (d < minD) minD = d;
  }
  return minD;
}

function isPointInPolygon(px: number, pz: number, poly: readonly IslandPathPoint[]): boolean {
  if (poly.length < 3) return false;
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

function computePointsBounds(points: readonly IslandPathPoint[], pad: number): Bounds2D {
  if (points.length === 0) {
    return { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  }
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

function inBounds(wx: number, wz: number, b: Bounds2D, extra: number): boolean {
  return (
    wx >= b.minX - extra &&
    wx <= b.maxX + extra &&
    wz >= b.minZ - extra &&
    wz <= b.maxZ + extra
  );
}

/**
 * Pure-data spatial exclusion mask covering roads, barriers, closed barrier enclosures,
 * rivers, lakes, ocean floor, buildings, and steep terrain cliffs.
 * Contains zero Three.js dependencies.
 */
export class ExclusionMask {
  private roads: IndexedRoad[] = [];
  private barriers: IndexedBarrier[] = [];
  private rivers: IndexedRiver[] = [];
  private lakes: IndexedLake[] = [];
  private buildings: IndexedBuilding[] = [];
  private waterMask: WaterMaskSampler | null = null;
  private terrainSampler: TerrainSampler | null = null;
  private seaLevel = 0;
  private cellSize = 1;

  constructor(
    project?: WorldProject,
    options?: { waterMask?: WaterMaskSampler | null; terrainSampler?: TerrainSampler | null },
  ) {
    if (project) {
      this.syncFromProject(project, options);
    }
  }

  syncFromProject(
    project: WorldProject,
    options?: { waterMask?: WaterMaskSampler | null; terrainSampler?: TerrainSampler | null },
  ): void {
    this.updateSources({
      roads: project.roads,
      barriers: project.barriers,
      rivers: project.water.rivers,
      lakes: project.water.lakes,
      placements: project.placements,
      seaLevel: project.settings.seaLevel,
      cellSize: project.settings.cellSize,
      waterMask: options?.waterMask ?? null,
      terrainSampler: options?.terrainSampler ?? null,
    });
  }

  updateSources(sources: {
    roads?: readonly IslandRoad[];
    barriers?: readonly IslandBarrier[];
    rivers?: readonly RiverDefinition[];
    lakes?: readonly LakeDefinition[];
    placements?: readonly WorldPlacement[];
    seaLevel?: number;
    cellSize?: number;
    waterMask?: WaterMaskSampler | null;
    terrainSampler?: TerrainSampler | null;
  }): void {
    this.seaLevel = Number.isFinite(sources.seaLevel) ? Number(sources.seaLevel) : 0;
    this.cellSize = Math.max(0.25, sources.cellSize ?? 1);
    this.waterMask = sources.waterMask ?? null;
    this.terrainSampler = sources.terrainSampler ?? null;

    this.roads = (sources.roads ?? [])
      .filter((r) => r.points.length >= 2)
      .map((r) => {
        const halfWidth = Math.max(0.4, r.width * 0.5);
        return {
          road: r,
          halfWidth,
          bounds: computePointsBounds(r.points, halfWidth + 4),
        };
      });

    this.barriers = (sources.barriers ?? [])
      .filter((b) => b.points.length >= 2)
      .map((b) => {
        const halfThickness = b.style === 'stone_wall' || b.style === 'hedge' ? 0.42 : 0.25;
        return {
          barrier: b,
          halfThickness,
          bounds: computePointsBounds(b.points, 3),
        };
      });

    this.rivers = (sources.rivers ?? [])
      .filter((r) => r.points.length >= 2)
      .map((r) => {
        const dims = getAdaptiveRiverDimensions(r, this.cellSize);
        return {
          river: r,
          halfWidth: dims.effectiveHalfWidth,
          bankBlend: dims.bankBlend,
          bounds: computePointsBounds(r.points, dims.effectiveHalfWidth + dims.bankBlend + 2),
        };
      });

    this.lakes = (sources.lakes ?? [])
      .filter((l) => l.boundary.length >= 3)
      .map((l) => {
        const bankBlend = getAdaptiveLakeBankBlend(l, this.cellSize);
        return {
          lake: l,
          bankBlend,
          bounds: computePointsBounds(l.boundary, bankBlend + 2),
        };
      });

    this.buildings = (sources.placements ?? [])
      .filter((p) => p.kind === 'building' || (p.footprintRadius ?? 0) >= 0.8)
      .map((p) => ({
        id: p.id,
        name: p.presetName,
        x: p.position.x,
        z: p.position.z,
        radius: Math.max(0.6, p.footprintRadius ?? 1.4),
      }));
  }

  getStats(): {
    roadCount: number;
    barrierCount: number;
    riverCount: number;
    lakeCount: number;
    buildingCount: number;
  } {
    return {
      roadCount: this.roads.length,
      barrierCount: this.barriers.length,
      riverCount: this.rivers.length,
      lakeCount: this.lakes.length,
      buildingCount: this.buildings.length,
    };
  }

  private resolveRule(options?: ExclusionQueryOptions | ExclusionRulePreset): {
    radius: number;
    roadMargin: number;
    barrierMargin: number;
    waterMargin: number;
    allowClosedBarrierInterior: boolean;
    allowSeaFloor: boolean;
    minShoreClearance: number;
    maxSlope: number | null;
  } {
    const opts: ExclusionQueryOptions =
      typeof options === 'string' ? { rule: options } : options ?? {};
    const rule = opts.rule ?? 'default';

    let roadMargin = 1.0;
    let barrierMargin = 0.85;
    let waterMargin = 0.75;
    let allowClosedBarrierInterior = false;
    let minShoreClearance = 0.08;
    let maxSlope: number | null = null;

    if (rule === 'strict') {
      roadMargin = 1.4;
      barrierMargin = 1.1;
      waterMargin = 1.25;
      minShoreClearance = 0.16;
      maxSlope = 0.7;
    } else if (rule === 'foliage-edge-allowed' || rule === 'small-prop') {
      // Allows small tufts/pebbles right near road curbs/fences and inside garden enclosures
      roadMargin = 0.08;
      barrierMargin = 0.18;
      waterMargin = 0.2;
      allowClosedBarrierInterior = true;
    } else if (rule === 'building') {
      roadMargin = 1.6;
      barrierMargin = 1.25;
      waterMargin = 1.6;
      minShoreClearance = 0.3;
      maxSlope = 0.45;
    }

    return {
      radius: Math.max(0, opts.radius ?? 0),
      roadMargin: opts.roadMargin ?? roadMargin,
      barrierMargin: opts.barrierMargin ?? barrierMargin,
      waterMargin: opts.waterMargin ?? waterMargin,
      allowClosedBarrierInterior: opts.allowClosedBarrierInterior ?? allowClosedBarrierInterior,
      allowSeaFloor: opts.allowSeaFloor ?? false,
      minShoreClearance: opts.minShoreClearance ?? minShoreClearance,
      maxSlope: opts.maxSlope ?? maxSlope,
    };
  }

  evaluateAt(
    wx: number,
    wz: number,
    options?: ExclusionQueryOptions | ExclusionRulePreset,
  ): ExclusionQueryResult {
    const cfg = this.resolveRule(options);
    let minClearance = Infinity;

    // 1. Roads: deck width + curb + safety margin
    for (const entry of this.roads) {
      const limit = entry.halfWidth + cfg.roadMargin + cfg.radius;
      if (!inBounds(wx, wz, entry.bounds, cfg.roadMargin + cfg.radius)) continue;
      const dist = distanceToPolyline(wx, wz, entry.road.points, false);
      const edgeDist = dist - limit;
      if (edgeDist <= 0) {
        return {
          blocked: true,
          reason: 'road',
          sourceId: entry.road.id,
          sourceName: entry.road.name,
          distanceToEdge: edgeDist,
        };
      }
      if (edgeDist < minClearance) minClearance = edgeDist;
    }

    // 2. Barriers & Closed Barrier Enclosures
    for (const entry of this.barriers) {
      const limit = entry.halfThickness + cfg.barrierMargin + cfg.radius;
      if (!inBounds(wx, wz, entry.bounds, cfg.barrierMargin + cfg.radius)) continue;
      const dist = distanceToPolyline(wx, wz, entry.barrier.points, entry.barrier.closed);
      const edgeDist = dist - limit;
      if (edgeDist <= 0) {
        return {
          blocked: true,
          reason: 'barrier',
          sourceId: entry.barrier.id,
          sourceName: entry.barrier.name,
          distanceToEdge: edgeDist,
        };
      }
      if (
        entry.barrier.closed &&
        !cfg.allowClosedBarrierInterior &&
        entry.barrier.points.length >= 3 &&
        isPointInPolygon(wx, wz, entry.barrier.points)
      ) {
        return {
          blocked: true,
          reason: 'closed-barrier',
          sourceId: entry.barrier.id,
          sourceName: entry.barrier.name,
          distanceToEdge: -dist,
        };
      }
      if (edgeDist < minClearance) minClearance = edgeDist;
    }

    // 3. Water Features (fast WaterMaskSampler + fallback raw river/lake polylines)
    if (this.waterMask && !this.waterMask.isEmpty()) {
      const sample = this.waterMask.sampleAt(wx, wz);
      if (sample.insideWater) {
        return {
          blocked: true,
          reason: 'water',
          sourceId: sample.sourceId,
          sourceName: sample.kind === 'river' ? 'River' : 'Lake',
          distanceToEdge: -Math.max(0.1, sample.submergedDepth),
        };
      }
      if (cfg.waterMargin + cfg.radius > 0 && sample.bankWetness > 0.72) {
        return {
          blocked: true,
          reason: 'water',
          sourceId: sample.sourceId,
          sourceName: sample.kind === 'river' ? 'River Bank' : 'Lake Shore',
          distanceToEdge: 0,
        };
      }
    }

    for (const entry of this.rivers) {
      const limit = entry.halfWidth + cfg.waterMargin + cfg.radius;
      if (!inBounds(wx, wz, entry.bounds, cfg.waterMargin + cfg.radius)) continue;
      const dist = distanceToPolyline(wx, wz, entry.river.points, false);
      const edgeDist = dist - limit;
      if (edgeDist <= 0) {
        return {
          blocked: true,
          reason: 'water',
          sourceId: entry.river.id,
          sourceName: entry.river.name,
          distanceToEdge: edgeDist,
        };
      }
      if (edgeDist < minClearance) minClearance = edgeDist;
    }

    for (const entry of this.lakes) {
      if (!inBounds(wx, wz, entry.bounds, cfg.waterMargin + cfg.radius)) continue;
      const inside = isPointInPolygon(wx, wz, entry.lake.boundary);
      const edge = distanceToPolyline(wx, wz, entry.lake.boundary, true);
      if (inside || edge <= cfg.waterMargin + cfg.radius) {
        return {
          blocked: true,
          reason: 'water',
          sourceId: entry.lake.id,
          sourceName: entry.lake.name,
          distanceToEdge: inside ? -edge : edge - (cfg.waterMargin + cfg.radius),
        };
      }
    }

    // 4. Existing buildings / large footprints
    for (const b of this.buildings) {
      const d = Math.hypot(wx - b.x, wz - b.z);
      const limit = b.radius + cfg.radius;
      if (d <= limit) {
        return {
          blocked: true,
          reason: 'building',
          sourceId: b.id,
          sourceName: b.name,
          distanceToEdge: d - limit,
        };
      }
      if (d - limit < minClearance) minClearance = d - limit;
    }

    // 5. Terrain elevation & slope checks (if TerrainSampler attached)
    if (this.terrainSampler) {
      const h = this.terrainSampler.getHeightAt(wx, wz);
      if (!cfg.allowSeaFloor && h < this.seaLevel + cfg.minShoreClearance) {
        return {
          blocked: true,
          reason: 'sea-floor',
          sourceId: 'ocean',
          sourceName: 'Sea Floor',
          distanceToEdge: h - (this.seaLevel + cfg.minShoreClearance),
        };
      }
      if (cfg.maxSlope !== null) {
        const slope = this.terrainSampler.getSlopeAt(wx, wz);
        if (slope > cfg.maxSlope) {
          return {
            blocked: true,
            reason: 'steep-slope',
            sourceId: 'terrain',
            sourceName: 'Steep Cliff',
            distanceToEdge: cfg.maxSlope - slope,
          };
        }
      }
    }

    return {
      blocked: false,
      reason: null,
      sourceId: null,
      sourceName: null,
      distanceToEdge: minClearance,
    };
  }

  isBlocked(
    wx: number,
    wz: number,
    options?: ExclusionQueryOptions | ExclusionRulePreset,
  ): boolean {
    return this.evaluateAt(wx, wz, options).blocked;
  }

  getBlockReason(
    wx: number,
    wz: number,
    options?: ExclusionQueryOptions | ExclusionRulePreset,
  ): ExclusionBlockReason | null {
    return this.evaluateAt(wx, wz, options).reason;
  }
}
