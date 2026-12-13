import { createRng } from '../core/SeededRandom';
import type { IslandPathPoint } from '../types/lab';
import type { IslandBoundaryShapeType, IslandDefinition, WorldSettings } from '../types/world';
import {
  computePolygonBounds,
  transformIslandBoundaryToWorld,
} from '../world/IslandBoundaryValidator';

export interface PreparedIslandMaskEntry {
  island: IslandDefinition;
  worldPoints: IslandPathPoint[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  maxCoastInfluence: number;
}

export interface IslandMaskSample {
  /** Signed distance in world units: < 0 inside island, > 0 outside in water, 0 on shoreline. */
  signedDistance: number;
  /** 0 = deep ocean, 1 = full interior land */
  landFactor: number;
  /** 0..1 beach/shore transition strength */
  beachFactor: number;
  /** Nearest island id if within coastal influence, else null */
  islandId: string | null;
}

export interface IslandMaskGrid {
  cols: number;
  rows: number;
  minX: number;
  minZ: number;
  cellSize: number;
  signedDistances: Float32Array;
  landFactors: Float32Array;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (Math.abs(edge1 - edge0) < 1e-6) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Computes exact signed distance from point (px, pz) to closed polygon:
 * negative inside polygon, positive outside.
 */
export function pointToPolygonSignedDistance(
  px: number,
  pz: number,
  poly: readonly IslandPathPoint[],
): number {
  const n = poly.length;
  if (n < 3) return 10_000;

  let minDistSq = Infinity;
  let inside = false;

  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i].x;
    const zi = poly[i].z;
    const xj = poly[j].x;
    const zj = poly[j].z;

    // Even-odd point-in-polygon crossing test
    const intersect = zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;

    // Closest point on edge (xj, zj) -> (xi, zi)
    const ex = xi - xj;
    const ez = zi - zj;
    const wx = px - xj;
    const wz = pz - zj;
    const lenSq = ex * ex + ez * ez;
    const t = lenSq > 1e-12 ? clamp01((wx * ex + wz * ez) / lenSq) : 0;
    const cx = xj + t * ex;
    const cz = zj + t * ez;
    const dx = px - cx;
    const dz = pz - cz;
    const dSq = dx * dx + dz * dz;
    if (dSq < minDistSq) minDistSq = dSq;
  }

  const dist = Math.sqrt(minDistSq);
  return inside ? -dist : dist;
}

export function prepareIslandMaskEntries(
  islands: readonly IslandDefinition[],
): PreparedIslandMaskEntry[] {
  const entries: PreparedIslandMaskEntry[] = [];
  for (const island of islands) {
    if (!island.enabled || island.boundary.points.length < 3) continue;
    const worldPoints = transformIslandBoundaryToWorld(island);
    const bounds = computePolygonBounds(worldPoints);
    const maxCoastInfluence = Math.max(6, island.coast.shoreWidth + island.coast.beachWidth + 8);
    entries.push({
      island,
      worldPoints,
      bounds,
      maxCoastInfluence,
    });
  }
  return entries;
}

export function samplePreparedIslandMaskAt(
  wx: number,
  wz: number,
  entries: readonly PreparedIslandMaskEntry[],
): IslandMaskSample {
  if (!entries.length) {
    return {
      signedDistance: 1000,
      landFactor: 0,
      beachFactor: 0,
      islandId: null,
    };
  }

  let bestDist = Infinity;
  let bestEntry: PreparedIslandMaskEntry | null = null;

  for (const entry of entries) {
    const b = entry.bounds;
    // Lower-bound AABB distance check for quick culling when multiple islands exist
    const dxBox = wx < b.minX ? b.minX - wx : wx > b.maxX ? wx - b.maxX : 0;
    const dzBox = wz < b.minZ ? b.minZ - wz : wz > b.maxZ ? wz - b.maxZ : 0;
    const lowerBoundDist = Math.hypot(dxBox, dzBox);
    if (lowerBoundDist > bestDist && bestEntry !== null) continue;

    const sd = pointToPolygonSignedDistance(wx, wz, entry.worldPoints);
    if (sd < bestDist) {
      bestDist = sd;
      bestEntry = entry;
    }
  }

  if (!bestEntry) {
    return {
      signedDistance: 1000,
      landFactor: 0,
      beachFactor: 0,
      islandId: null,
    };
  }

  const { shoreWidth, beachWidth, coastSlope } = bestEntry.island.coast;
  const effectiveShore = Math.max(2, shoreWidth * (1.25 - clamp01(coastSlope) * 0.5));
  // Land rises from 0 at +effectiveShore/2 in water to 1 at -effectiveShore inside island
  const landFactor = 1 - smoothstep(-effectiveShore, effectiveShore * 0.65, bestDist);

  const beachStart = -Math.max(1.5, beachWidth);
  const beachEnd = effectiveShore * 0.55;
  const beachFactor =
    bestDist >= beachStart && bestDist <= beachEnd
      ? 1 - Math.abs((bestDist - (beachStart + beachEnd) * 0.5) / ((beachEnd - beachStart) * 0.5 + 1e-4))
      : 0;

  return {
    signedDistance: Number(bestDist.toFixed(4)),
    landFactor: Number(landFactor.toFixed(4)),
    beachFactor: Number(clamp01(beachFactor).toFixed(4)),
    islandId: bestDist <= bestEntry.maxCoastInfluence ? bestEntry.island.id : null,
  };
}

export function sampleIslandMaskAt(
  wx: number,
  wz: number,
  islands: readonly IslandDefinition[],
): IslandMaskSample {
  const entries = prepareIslandMaskEntries(islands);
  return samplePreparedIslandMaskAt(wx, wz, entries);
}

export function buildIslandMaskGrid(
  islands: readonly IslandDefinition[],
  settings: Pick<WorldSettings, 'width' | 'length'>,
  cellSize = 2.0,
): IslandMaskGrid {
  const step = Math.max(0.5, cellSize);
  const cols = Math.max(2, Math.floor(settings.width / step) + 1);
  const rows = Math.max(2, Math.floor(settings.length / step) + 1);
  const minX = -settings.width * 0.5;
  const minZ = -settings.length * 0.5;

  const entries = prepareIslandMaskEntries(islands);
  const signedDistances = new Float32Array(cols * rows);
  const landFactors = new Float32Array(cols * rows);

  for (let r = 0; r < rows; r++) {
    const wz = minZ + r * step;
    for (let c = 0; c < cols; c++) {
      const wx = minX + c * step;
      const sample = samplePreparedIslandMaskAt(wx, wz, entries);
      const idx = r * cols + c;
      signedDistances[idx] = sample.signedDistance;
      landFactors[idx] = sample.landFactor;
    }
  }

  return {
    cols,
    rows,
    minX,
    minZ,
    cellSize: step,
    signedDistances,
    landFactors,
  };
}

export function generateRandomIslandBoundary(
  seed: number,
  rx: number,
  rz: number,
  shapeType: Exclude<IslandBoundaryShapeType, 'freehand'> = 'polygon',
): IslandPathPoint[] {
  const rng = createRng(seed);
  const segments = shapeType === 'circle' ? 22 : 18;
  const irregularity = shapeType === 'circle' ? 0.04 : shapeType === 'ellipse' ? 0.1 : 0.24;
  const p1 = rng() * Math.PI * 2;
  const p2 = rng() * Math.PI * 2;
  const p3 = rng() * Math.PI * 2;

  const pts: IslandPathPoint[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const mod =
      1 +
      irregularity *
        (0.5 * Math.sin(a * 2 + p1) +
          0.32 * Math.cos(a * 3 + p2) +
          0.18 * Math.sin(a * 5 + p3));
    const clamped = Math.max(0.58, Math.min(1.28, mod));
    const useR = shapeType === 'circle' ? Math.min(rx, rz) : 0;
    const curRx = shapeType === 'circle' ? useR : rx;
    const curRz = shapeType === 'circle' ? useR : rz;
    pts.push({
      x: Number((Math.cos(a) * curRx * clamped).toFixed(3)),
      z: Number((Math.sin(a) * curRz * clamped).toFixed(3)),
    });
  }
  return pts;
}
