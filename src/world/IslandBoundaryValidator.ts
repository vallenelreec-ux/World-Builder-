import type { IslandPathPoint } from '../types/lab';
import type { IslandDefinition, WorldSettings } from '../types/world';

export interface IslandBoundaryValidationResult {
  valid: boolean;
  reasons: string[];
  warnings: string[];
  area: number;
  worldPoints: IslandPathPoint[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export function transformPointToWorld(
  pt: IslandPathPoint,
  transform: IslandDefinition['transform'],
): IslandPathPoint {
  const sx = pt.x * transform.scaleX;
  const sz = pt.z * transform.scaleZ;
  const c = Math.cos(transform.rotation);
  const s = Math.sin(transform.rotation);
  return {
    x: Number((transform.x + sx * c - sz * s).toFixed(4)),
    z: Number((transform.z + sx * s + sz * c).toFixed(4)),
  };
}

export function worldToIslandLocal(
  wx: number,
  wz: number,
  transform: IslandDefinition['transform'],
): IslandPathPoint {
  const dx = wx - transform.x;
  const dz = wz - transform.z;
  const c = Math.cos(-transform.rotation);
  const s = Math.sin(-transform.rotation);
  const rx = dx * c - dz * s;
  const rz = dx * s + dz * c;
  const safeScaleX = Math.abs(transform.scaleX) < 1e-4 ? 1 : transform.scaleX;
  const safeScaleZ = Math.abs(transform.scaleZ) < 1e-4 ? 1 : transform.scaleZ;
  return {
    x: Number((rx / safeScaleX).toFixed(4)),
    z: Number((rz / safeScaleZ).toFixed(4)),
  };
}

export function transformIslandBoundaryToWorld(island: IslandDefinition): IslandPathPoint[] {
  return island.boundary.points.map((pt) => transformPointToWorld(pt, island.transform));
}

export function computePolygonSignedArea(points: readonly IslandPathPoint[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.z - b.x * a.z;
  }
  return sum * 0.5;
}

export function computePolygonArea(points: readonly IslandPathPoint[]): number {
  return Math.abs(computePolygonSignedArea(points));
}

export function computePolygonBounds(points: readonly IslandPathPoint[]): {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
} {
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
  return { minX, maxX, minZ, maxZ };
}

function orientation(p: IslandPathPoint, q: IslandPathPoint, r: IslandPathPoint): number {
  const val = (q.z - p.z) * (r.x - q.x) - (q.x - p.x) * (r.z - q.z);
  if (Math.abs(val) < 1e-9) return 0;
  return val > 0 ? 1 : 2;
}

function onSegment(p: IslandPathPoint, q: IslandPathPoint, r: IslandPathPoint): boolean {
  return (
    q.x <= Math.max(p.x, r.x) + 1e-9 &&
    q.x >= Math.min(p.x, r.x) - 1e-9 &&
    q.z <= Math.max(p.z, r.z) + 1e-9 &&
    q.z >= Math.min(p.z, r.z) - 1e-9
  );
}

export function segmentsIntersect(
  p1: IslandPathPoint,
  q1: IslandPathPoint,
  p2: IslandPathPoint,
  q2: IslandPathPoint,
): boolean {
  const o1 = orientation(p1, q1, p2);
  const o2 = orientation(p1, q1, q2);
  const o3 = orientation(p2, q2, p1);
  const o4 = orientation(p2, q2, q1);

  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(p1, p2, q1)) return true;
  if (o2 === 0 && onSegment(p1, q2, q1)) return true;
  if (o3 === 0 && onSegment(p2, p1, q2)) return true;
  if (o4 === 0 && onSegment(p2, q1, q2)) return true;
  return false;
}

export function detectPolygonSelfIntersection(points: readonly IslandPathPoint[]): {
  intersects: boolean;
  edgeA?: number;
  edgeB?: number;
} {
  const n = points.length;
  if (n < 4) return { intersects: false };

  for (let i = 0; i < n; i++) {
    const a1 = points[i];
    const a2 = points[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      // Skip closing adjacency between edge (0) and edge (n - 1)
      if (i === 0 && j === n - 1) continue;
      const b1 = points[j];
      const b2 = points[(j + 1) % n];
      if (segmentsIntersect(a1, a2, b1, b2)) {
        return { intersects: true, edgeA: i, edgeB: j };
      }
    }
  }
  return { intersects: false };
}

function perpendicularDistance(
  pt: IslandPathPoint,
  lineStart: IslandPathPoint,
  lineEnd: IslandPathPoint,
): number {
  const dx = lineEnd.x - lineStart.x;
  const dz = lineEnd.z - lineStart.z;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-9) {
    return Math.hypot(pt.x - lineStart.x, pt.z - lineStart.z);
  }
  const t = Math.max(0, Math.min(1, ((pt.x - lineStart.x) * dx + (pt.z - lineStart.z) * dz) / lenSq));
  const projX = lineStart.x + t * dx;
  const projZ = lineStart.z + t * dz;
  return Math.hypot(pt.x - projX, pt.z - projZ);
}

function rdpOpen(points: readonly IslandPathPoint[], epsilon: number): IslandPathPoint[] {
  if (points.length <= 2) return [...points];
  let maxDist = 0;
  let splitIdx = 0;
  const start = points[0];
  const end = points[points.length - 1];

  for (let i = 1; i < points.length - 1; i++) {
    const d = perpendicularDistance(points[i], start, end);
    if (d > maxDist) {
      maxDist = d;
      splitIdx = i;
    }
  }

  if (maxDist > epsilon) {
    const left = rdpOpen(points.slice(0, splitIdx + 1), epsilon);
    const right = rdpOpen(points.slice(splitIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [start, end];
}

export function simplifyFreehandPath(
  rawPoints: readonly IslandPathPoint[],
  tolerance = 1.6,
  minSpacing = 1.25,
): IslandPathPoint[] {
  if (rawPoints.length <= 3) return [...rawPoints];

  // Radial de-cluttering first
  const filtered: IslandPathPoint[] = [rawPoints[0]];
  for (let i = 1; i < rawPoints.length; i++) {
    const prev = filtered[filtered.length - 1];
    const cur = rawPoints[i];
    if (Math.hypot(cur.x - prev.x, cur.z - prev.z) >= minSpacing) {
      filtered.push(cur);
    }
  }
  if (filtered.length < 3) return [...rawPoints.slice(0, 3)];

  // Run open RDP from point 0 to farthest point and back to preserve closed loop symmetry
  let farthestIdx = 1;
  let maxD = -1;
  for (let i = 1; i < filtered.length; i++) {
    const d = Math.hypot(filtered[i].x - filtered[0].x, filtered[i].z - filtered[0].z);
    if (d > maxD) {
      maxD = d;
      farthestIdx = i;
    }
  }

  const firstHalf = rdpOpen(filtered.slice(0, farthestIdx + 1), tolerance);
  const secondHalf = rdpOpen([...filtered.slice(farthestIdx), filtered[0]], tolerance);
  const combined = [...firstHalf.slice(0, -1), ...secondHalf.slice(0, -1)];

  return combined.map((p) => ({
    x: Number(p.x.toFixed(3)),
    z: Number(p.z.toFixed(3)),
  }));
}

export function validateIslandBoundary(
  island: IslandDefinition,
  settings: Pick<WorldSettings, 'width' | 'length'>,
  options?: {
    minArea?: number;
    margin?: number;
    otherIslands?: readonly IslandDefinition[];
  },
): IslandBoundaryValidationResult {
  const minArea = options?.minArea ?? 36;
  const margin = options?.margin ?? 0;
  const reasons: string[] = [];
  const warnings: string[] = [];

  if (!island.boundary.points || island.boundary.points.length < 3) {
    return {
      valid: false,
      reasons: ['Island boundary must contain at least 3 vertices.'],
      warnings: [],
      area: 0,
      worldPoints: [],
      bounds: { minX: 0, maxX: 0, minZ: 0, maxZ: 0 },
    };
  }

  for (const pt of island.boundary.points) {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.z)) {
      return {
        valid: false,
        reasons: ['Island boundary contains non-finite coordinates.'],
        warnings: [],
        area: 0,
        worldPoints: [],
        bounds: { minX: 0, maxX: 0, minZ: 0, maxZ: 0 },
      };
    }
  }

  const worldPoints = transformIslandBoundaryToWorld(island);
  const bounds = computePolygonBounds(worldPoints);
  const area = computePolygonArea(worldPoints);

  if (area < minArea) {
    reasons.push(`Island area (${area.toFixed(1)} m²) is below minimum ${minArea} m².`);
  }

  const selfHit = detectPolygonSelfIntersection(worldPoints);
  if (selfHit.intersects) {
    reasons.push(
      `Polygon self-intersects between edge #${(selfHit.edgeA ?? 0) + 1} and edge #${(selfHit.edgeB ?? 0) + 1}.`,
    );
  }

  const halfW = settings.width * 0.5 - margin;
  const halfL = settings.length * 0.5 - margin;
  if (
    bounds.minX < -halfW ||
    bounds.maxX > halfW ||
    bounds.minZ < -halfL ||
    bounds.maxZ > halfL
  ) {
    reasons.push(
      `Island exceeds world bounds (${settings.width}×${settings.length}m).`,
    );
  }

  if (options?.otherIslands?.length) {
    for (const other of options.otherIslands) {
      if (other.id === island.id || !other.enabled) continue;
      const ob = computePolygonBounds(transformIslandBoundaryToWorld(other));
      const overlaps =
        bounds.minX <= ob.maxX &&
        bounds.maxX >= ob.minX &&
        bounds.minZ <= ob.maxZ &&
        bounds.maxZ >= ob.minZ;
      if (overlaps) {
        warnings.push(`Bounding area is close to or overlaps "${other.name}".`);
      }
    }
  }

  return {
    valid: reasons.length === 0,
    reasons,
    warnings,
    area: Number(area.toFixed(2)),
    worldPoints,
    bounds,
  };
}
