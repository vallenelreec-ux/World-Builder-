import type { IslandBarrier, IslandPathPoint, IslandRoad } from '../types/lab';
import type { LakeDefinition, RiverDefinition, WorldProject } from '../types/world';

export type ProtectedCorridorKind = 'road' | 'barrier' | 'river' | 'lake';

export interface ProtectedCorridorBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface ProtectedCorridor {
  id: string;
  name: string;
  kind: ProtectedCorridorKind;
  points: IslandPathPoint[];
  closed: boolean;
  isAreaPolygon: boolean;
  halfWidth: number;
  padding: number;
  bounds: ProtectedCorridorBounds;
}

export interface CorridorQueryResult {
  corridor: ProtectedCorridor;
  distanceToCenter: number;
  penetration: number;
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
  const projX = ax + t * vx;
  const projZ = az + t * vz;
  return Math.hypot(px - projX, pz - projZ);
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

function computePointsBounds(
  points: readonly IslandPathPoint[],
  inflate: number,
): ProtectedCorridorBounds {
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
  if (!points.length) {
    return { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  }
  return {
    minX: minX - inflate,
    maxX: maxX + inflate,
    minZ: minZ - inflate,
    maxZ: maxZ + inflate,
  };
}

function boundsIntersect(a: ProtectedCorridorBounds, b: ProtectedCorridorBounds): boolean {
  return !(a.maxX < b.minX || a.minX > b.maxX || a.maxZ < b.minZ || a.minZ > b.maxZ);
}

export class ProtectedCorridorProvider {
  private roadCorridors: ProtectedCorridor[] = [];
  private barrierCorridors: ProtectedCorridor[] = [];
  private waterCorridors: ProtectedCorridor[] = [];

  constructor(project?: WorldProject) {
    if (project) {
      this.syncFromWorldProject(project);
    }
  }

  syncFromWorldProject(project: WorldProject): void {
    this.syncInfrastructure(project.roads, project.barriers);
    this.syncWaterFeatures(project.water.rivers, project.water.lakes, project.settings.cellSize);
  }

  syncInfrastructure(roads: readonly IslandRoad[], barriers: readonly IslandBarrier[]): void {
    this.roadCorridors = roads
      .filter((r) => r.points.length >= 2)
      .map((r) => {
        const halfWidth = Math.max(0.4, r.width * 0.5);
        const padding = 1.2;
        return {
          id: r.id,
          name: r.name,
          kind: 'road' as const,
          points: r.points,
          closed: false,
          isAreaPolygon: false,
          halfWidth,
          padding,
          bounds: computePointsBounds(r.points, halfWidth + padding),
        };
      });

    this.barrierCorridors = barriers
      .filter((b) => b.points.length >= 2)
      .map((b) => {
        const halfWidth = 0.25;
        const padding = 1.0;
        return {
          id: b.id,
          name: b.name,
          kind: 'barrier' as const,
          points: b.points,
          closed: b.closed,
          isAreaPolygon: false,
          halfWidth,
          padding,
          bounds: computePointsBounds(b.points, halfWidth + padding),
        };
      });
  }

  /**
   * Water corridor registry shared by SculptProtectionGuard and ExclusionMask.
   * Uses adaptive half-width scaled with terrain cellSize so Draft & Balanced rivers
   * remain locked under sculpting.
   */
  syncWaterFeatures(
    rivers: readonly RiverDefinition[] = [],
    lakes: readonly LakeDefinition[] = [],
    cellSize = 1,
  ): void {
    const safeCell = Math.max(0.25, cellSize);
    const out: ProtectedCorridor[] = [];
    for (const river of rivers) {
      if (river.points.length < 2) continue;
      const effectiveWidth = Math.max(Math.max(0.5, river.width), safeCell * 2.2);
      const halfWidth = Math.max(0.75, effectiveWidth * 0.5);
      const padding = Math.max(0.8, Math.max(river.bankWidth, safeCell * 1.5) * 0.5);
      out.push({
        id: river.id,
        name: river.name,
        kind: 'river',
        points: river.points,
        closed: false,
        isAreaPolygon: false,
        halfWidth,
        padding,
        bounds: computePointsBounds(river.points, halfWidth + padding),
      });
    }
    for (const lake of lakes) {
      if (lake.boundary.length < 3) continue;
      const padding = Math.max(0.8, Math.max(lake.bankWidth, safeCell * 1.5) * 0.5);
      out.push({
        id: lake.id,
        name: lake.name,
        kind: 'lake',
        points: lake.boundary,
        closed: true,
        isAreaPolygon: true,
        halfWidth: 0,
        padding,
        bounds: computePointsBounds(lake.boundary, padding),
      });
    }
    this.waterCorridors = out;
  }

  getAllCorridors(): ProtectedCorridor[] {
    return [...this.roadCorridors, ...this.barrierCorridors, ...this.waterCorridors];
  }

  getProtectedCorridors(
    bounds?: ProtectedCorridorBounds,
    kinds?: readonly ProtectedCorridorKind[],
  ): ProtectedCorridor[] {
    const allow = kinds ? new Set(kinds) : null;
    const all = this.getAllCorridors();
    return all.filter((c) => {
      if (allow && !allow.has(c.kind)) return false;
      if (bounds && !boundsIntersect(c.bounds, bounds)) return false;
      return true;
    });
  }

  private distanceToCorridor(wx: number, wz: number, corridor: ProtectedCorridor): number {
    const pts = corridor.points;
    if (pts.length === 0) return Infinity;
    if (corridor.isAreaPolygon && pts.length >= 3 && isPointInPolygon(wx, wz, pts)) {
      return 0;
    }
    let minD = Infinity;
    const count = corridor.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < count; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const d = pointToSegmentDistance(wx, wz, a.x, a.z, b.x, b.z);
      if (d < minD) minD = d;
    }
    return minD;
  }

  findInfrastructureMatch(
    wx: number,
    wz: number,
    candidates?: readonly ProtectedCorridor[],
  ): CorridorQueryResult | null {
    const list = candidates ?? [...this.roadCorridors, ...this.barrierCorridors];
    let best: CorridorQueryResult | null = null;

    for (const corridor of list) {
      if (corridor.kind !== 'road' && corridor.kind !== 'barrier') continue;
      if (
        wx < corridor.bounds.minX ||
        wx > corridor.bounds.maxX ||
        wz < corridor.bounds.minZ ||
        wz > corridor.bounds.maxZ
      ) {
        continue;
      }
      const dist = this.distanceToCorridor(wx, wz, corridor);
      const radius = corridor.halfWidth + corridor.padding;
      if (dist <= radius) {
        const penetration = radius - dist;
        if (!best || penetration > best.penetration) {
          best = { corridor, distanceToCenter: dist, penetration };
        }
      }
    }
    return best;
  }

  isWaterLockedAt(
    wx: number,
    wz: number,
    candidates?: readonly ProtectedCorridor[],
  ): boolean {
    const list = candidates ?? this.waterCorridors;
    for (const corridor of list) {
      if (corridor.kind !== 'river' && corridor.kind !== 'lake') continue;
      if (
        wx < corridor.bounds.minX ||
        wx > corridor.bounds.maxX ||
        wz < corridor.bounds.minZ ||
        wz > corridor.bounds.maxZ
      ) {
        continue;
      }
      const dist = this.distanceToCorridor(wx, wz, corridor);
      if (dist <= corridor.halfWidth + corridor.padding) {
        return true;
      }
    }
    return false;
  }
}
