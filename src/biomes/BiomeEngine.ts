import { createRng } from '../core/SeededRandom';
import { pointToPolygonSignedDistance } from '../terrain/IslandMaskBuilder';
import type { HeightField } from '../terrain/HeightField';
import type { IslandPathPoint } from '../types/lab';
import type { BiomeDefinition, BiomePresetId, SurfaceRule } from '../types/world';
import { computePolygonBounds } from '../world/IslandBoundaryValidator';
import { WORLD_LAYER_IDS } from '../world/WorldLayers';
import {
  BIOME_PRESETS,
  SURFACE_RULE_COLOR_MAP,
  clonePresetScatterRules,
  clonePresetSurfaceRules,
  getBiomePresetSpec,
  type BiomePresetSpec,
  type RgbTuple,
} from './BiomePresets';

export interface PreparedBiomeEntry {
  biome: BiomeDefinition;
  spec: BiomePresetSpec;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  influenceBounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  halfBlend: number;
  noiseAmp: number;
}

export interface BiomeWeightSample {
  biomeId: string;
  preset: BiomePresetId;
  weight: number;
}

export interface BiomeEvaluationResult {
  weights: BiomeWeightSample[];
  totalCoverage: number;
  dominantBiomeId: string | null;
  dominantPreset: BiomePresetId | null;
  lowRgb: RgbTuple;
  midRgb: RgbTuple;
  highRgb: RgbTuple;
  rockRgb: RgbTuple;
  shoreRgb: RgbTuple;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (Math.abs(edge1 - edge0) < 1e-6) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function hash2D(ix: number, iz: number, seed: number): number {
  let h = (ix * 374761393 + iz * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  h = h ^ (h >>> 16);
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

function valueNoise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2D(ix, iz, seed);
  const b = hash2D(ix + 1, iz, seed);
  const c = hash2D(ix, iz + 1, seed);
  const d = hash2D(ix + 1, iz + 1, seed);

  const ab = a + (b - a) * ux;
  const cd = c + (d - c) * ux;
  return ab + (cd - ab) * uz;
}

/**
 * Deterministic multi-octave 2D noise in [-1, 1] for biome boundary breakup.
 */
export function sampleDeterministicNoise2D(wx: number, wz: number, seed: number): number {
  const n1 = valueNoise2D(wx * 0.09, wz * 0.09, seed);
  const n2 = valueNoise2D(wx * 0.21 + 17.3, wz * 0.21 - 9.1, seed ^ 0x9e37);
  return Math.max(-1, Math.min(1, n1 * 0.72 + n2 * 0.28));
}

export function createBiomeDefinition(options: {
  id: string;
  name?: string;
  preset: BiomePresetId;
  boundary: IslandPathPoint[];
  islandId?: string;
  seed?: number;
  blendWidth?: number;
  transitionNoise?: number;
  layerId?: string;
}): BiomeDefinition {
  const spec = getBiomePresetSpec(options.preset);
  return {
    id: options.id,
    name: options.name?.trim() || `${spec.label} Biome`,
    preset: options.preset,
    layerId: options.layerId || WORLD_LAYER_IDS.BIOMES,
    ...(options.islandId ? { islandId: options.islandId } : {}),
    boundary: options.boundary.map((p) => ({ x: Number(p.x.toFixed(3)), z: Number(p.z.toFixed(3)) })),
    seed: typeof options.seed === 'number' && Number.isFinite(options.seed) ? Math.floor(options.seed) : 1307,
    blendWidth: Math.max(0.5, Math.min(48, options.blendWidth ?? spec.defaultBlendWidth)),
    transitionNoise: clamp01(options.transitionNoise ?? spec.defaultTransitionNoise),
    enabled: true,
    locked: false,
    surfaceRules: clonePresetSurfaceRules(options.preset),
    scatterRules: clonePresetScatterRules(options.preset),
  };
}

export function createCircularBiomeBoundary(
  centerX: number,
  centerZ: number,
  radius: number,
  segments = 20,
  seed = 409,
): IslandPathPoint[] {
  const r = Math.max(2, radius);
  const count = Math.max(8, Math.min(48, Math.round(segments)));
  const rng = createRng(seed);
  const phaseA = rng() * Math.PI * 2;
  const phaseB = rng() * Math.PI * 2;
  const pts: IslandPathPoint[] = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const mod = 1 + 0.08 * Math.sin(angle * 3 + phaseA) + 0.05 * Math.cos(angle * 5 + phaseB);
    const rr = r * mod;
    pts.push({
      x: Number((centerX + Math.cos(angle) * rr).toFixed(3)),
      z: Number((centerZ + Math.sin(angle) * rr).toFixed(3)),
    });
  }
  return pts;
}

export function getBiomeBounds(
  biome: Pick<BiomeDefinition, 'boundary' | 'blendWidth' | 'transitionNoise'>,
  includeBlendMargin = true,
): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const base = computePolygonBounds(biome.boundary);
  if (!includeBlendMargin) return base;
  const margin = Math.max(0.5, biome.blendWidth * 0.5) * (1 + clamp01(biome.transitionNoise) * 1.2) + 1.0;
  return {
    minX: base.minX - margin,
    maxX: base.maxX + margin,
    minZ: base.minZ - margin,
    maxZ: base.maxZ + margin,
  };
}

export function prepareBiomesForEvaluation(
  biomes: readonly BiomeDefinition[],
  layerVisible = true,
): PreparedBiomeEntry[] {
  if (!layerVisible || !biomes.length) return [];
  const prepared: PreparedBiomeEntry[] = [];
  for (const biome of biomes) {
    if (!biome.enabled || biome.boundary.length < 3) continue;
    const bounds = computePolygonBounds(biome.boundary);
    const halfBlend = Math.max(0.5, biome.blendWidth * 0.5);
    const noiseAmp = clamp01(biome.transitionNoise) * halfBlend * 1.1;
    const pad = halfBlend + noiseAmp + 0.5;
    prepared.push({
      biome,
      spec: getBiomePresetSpec(biome.preset),
      bounds,
      influenceBounds: {
        minX: bounds.minX - pad,
        maxX: bounds.maxX + pad,
        minZ: bounds.minZ - pad,
        maxZ: bounds.maxZ + pad,
      },
      halfBlend,
      noiseAmp,
    });
  }
  return prepared;
}

export function evaluateSingleBiomeWeight(entry: PreparedBiomeEntry, wx: number, wz: number): number {
  const b = entry.influenceBounds;
  if (wx < b.minX || wx > b.maxX || wz < b.minZ || wz > b.maxZ) {
    return 0;
  }
  const sd = pointToPolygonSignedDistance(wx, wz, entry.biome.boundary);
  const noiseOffset =
    entry.noiseAmp > 1e-4 ? sampleDeterministicNoise2D(wx, wz, entry.biome.seed) * entry.noiseAmp : 0;
  const effectiveSd = sd + noiseOffset;
  if (effectiveSd <= -entry.halfBlend) return 1;
  if (effectiveSd >= entry.halfBlend) return 0;
  return 1 - smoothstep(-entry.halfBlend, entry.halfBlend, effectiveSd);
}

function applySurfaceRulesToPalette(
  base: RgbTuple,
  rules: readonly SurfaceRule[],
  relY: number,
  slope: number,
): RgbTuple {
  if (!rules.length) return base;
  let rAcc = 0;
  let gAcc = 0;
  let bAcc = 0;
  let wAcc = 0;

  for (const rule of rules) {
    if (rule.surface === 'auto' || rule.weight <= 0) continue;
    const ruleRgb = SURFACE_RULE_COLOR_MAP[rule.surface];
    if (!ruleRgb) continue;
    if (slope < rule.minSlope || slope > rule.maxSlope) continue;
    if (relY < rule.minHeight || relY > rule.maxHeight) continue;
    rAcc += ruleRgb[0] * rule.weight;
    gAcc += ruleRgb[1] * rule.weight;
    bAcc += ruleRgb[2] * rule.weight;
    wAcc += rule.weight;
  }

  if (wAcc <= 1e-4) return base;
  const invW = 1 / wAcc;
  const ruleBlend = Math.min(0.45, wAcc * 0.28);
  return [
    base[0] * (1 - ruleBlend) + rAcc * invW * ruleBlend,
    base[1] * (1 - ruleBlend) + gAcc * invW * ruleBlend,
    base[2] * (1 - ruleBlend) + bAcc * invW * ruleBlend,
  ];
}

export function evaluateBiomesAt(
  prepared: readonly PreparedBiomeEntry[],
  wx: number,
  wz: number,
  relY = 1.0,
  slope = 0.1,
): BiomeEvaluationResult {
  const weights: BiomeWeightSample[] = [];
  let sumWeight = 0;
  let lowR = 0, lowG = 0, lowB = 0;
  let midR = 0, midG = 0, midB = 0;
  let highR = 0, highG = 0, highB = 0;
  let rockR = 0, rockG = 0, rockB = 0;
  let shoreR = 0, shoreG = 0, shoreB = 0;
  let dominantBiomeId: string | null = null;
  let dominantPreset: BiomePresetId | null = null;
  let maxW = 0;

  for (const entry of prepared) {
    const rawW = evaluateSingleBiomeWeight(entry, wx, wz);
    if (rawW <= 1e-4) continue;

    sumWeight += rawW;
    if (rawW > maxW) {
      maxW = rawW;
      dominantBiomeId = entry.biome.id;
      dominantPreset = entry.biome.preset;
    }

    const pal = entry.spec.palette;
    const ruleLow = applySurfaceRulesToPalette(pal.lowRgb, entry.biome.surfaceRules, relY, slope);
    const ruleHigh = applySurfaceRulesToPalette(pal.highRgb, entry.biome.surfaceRules, relY, slope);

    lowR += ruleLow[0] * rawW;
    lowG += ruleLow[1] * rawW;
    lowB += ruleLow[2] * rawW;
    midR += pal.midRgb[0] * rawW;
    midG += pal.midRgb[1] * rawW;
    midB += pal.midRgb[2] * rawW;
    highR += ruleHigh[0] * rawW;
    highG += ruleHigh[1] * rawW;
    highB += ruleHigh[2] * rawW;
    rockR += pal.rockRgb[0] * rawW;
    rockG += pal.rockRgb[1] * rawW;
    rockB += pal.rockRgb[2] * rawW;
    shoreR += pal.shoreRgb[0] * rawW;
    shoreG += pal.shoreRgb[1] * rawW;
    shoreB += pal.shoreRgb[2] * rawW;

    weights.push({
      biomeId: entry.biome.id,
      preset: entry.biome.preset,
      weight: rawW,
    });
  }

  if (sumWeight <= 1e-4) {
    const fb = BIOME_PRESETS.plains.palette;
    return {
      weights: [],
      totalCoverage: 0,
      dominantBiomeId: null,
      dominantPreset: null,
      lowRgb: fb.lowRgb,
      midRgb: fb.midRgb,
      highRgb: fb.highRgb,
      rockRgb: fb.rockRgb,
      shoreRgb: fb.shoreRgb,
    };
  }

  const invSum = 1 / sumWeight;
  for (const w of weights) {
    w.weight = Number((w.weight * invSum).toFixed(4));
  }

  return {
    weights,
    totalCoverage: clamp01(sumWeight),
    dominantBiomeId,
    dominantPreset,
    lowRgb: [lowR * invSum, lowG * invSum, lowB * invSum],
    midRgb: [midR * invSum, midG * invSum, midB * invSum],
    highRgb: [highR * invSum, highG * invSum, highB * invSum],
    rockRgb: [rockR * invSum, rockG * invSum, rockB * invSum],
    shoreRgb: [shoreR * invSum, shoreG * invSum, shoreB * invSum],
  };
}

function boundsIntersect(
  a: { minX: number; maxX: number; minZ: number; maxZ: number },
  b: { minX: number; maxX: number; minZ: number; maxZ: number },
): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minZ <= b.maxZ && a.maxZ >= b.minZ;
}

export function getBiomeIntersectingChunks(
  biomes: readonly BiomeDefinition[],
  heightField: HeightField,
): string[] {
  if (!biomes.length) return [];
  const boundsList = biomes
    .filter((b) => b.boundary.length >= 3)
    .map((b) => getBiomeBounds(b, true));
  if (!boundsList.length) return [];

  const keys: string[] = [];
  for (const key of heightField.getChunkKeys()) {
    const chunk = heightField.getChunk(key);
    if (!chunk) continue;
    const chunkBounds = {
      minX: chunk.originX - 0.5,
      maxX: chunk.originX + chunk.spanX + 0.5,
      minZ: chunk.originZ - 0.5,
      maxZ: chunk.originZ + chunk.spanZ + 0.5,
    };
    if (boundsList.some((b) => boundsIntersect(chunkBounds, b))) {
      keys.push(key);
    }
  }
  return keys;
}

function biomeSerializedSignature(b: BiomeDefinition): string {
  return JSON.stringify({
    preset: b.preset,
    boundary: b.boundary,
    seed: b.seed,
    blendWidth: b.blendWidth,
    transitionNoise: b.transitionNoise,
    enabled: b.enabled,
    surfaceRules: b.surfaceRules,
  });
}

export function getChangedBiomeChunkKeys(
  prevBiomes: readonly BiomeDefinition[],
  nextBiomes: readonly BiomeDefinition[],
  heightField: HeightField,
): string[] {
  const prevMap = new Map(prevBiomes.map((b) => [b.id, b]));
  const nextMap = new Map(nextBiomes.map((b) => [b.id, b]));
  const changed: BiomeDefinition[] = [];

  for (const prev of prevBiomes) {
    const next = nextMap.get(prev.id);
    if (!next) {
      changed.push(prev);
    } else if (biomeSerializedSignature(prev) !== biomeSerializedSignature(next)) {
      changed.push(prev, next);
    }
  }
  for (const next of nextBiomes) {
    if (!prevMap.has(next.id)) {
      changed.push(next);
    }
  }
  return getBiomeIntersectingChunks(changed, heightField);
}

export function duplicateBiome(
  source: BiomeDefinition,
  newId: string,
  offset: { x: number; z: number } = { x: 8, z: 8 },
): BiomeDefinition {
  return {
    ...source,
    id: newId,
    name: `${source.name} Copy`,
    locked: false,
    boundary: source.boundary.map((p) => ({
      x: Number((p.x + offset.x).toFixed(3)),
      z: Number((p.z + offset.z).toFixed(3)),
    })),
    surfaceRules: source.surfaceRules.map((r) => ({ ...r })),
    scatterRules: source.scatterRules.map((r) => ({ ...r })),
  };
}

/**
 * Marching-squares single-contour extractor over a 2D scalar field (<= 0 is inside).
 * Produces clean, non-self-intersecting closed polygons for brush stamps & merges.
 */
function extractContourFromSdf(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  gridRes: number,
  sampleSdf: (wx: number, wz: number) => number,
): IslandPathPoint[] {
  const N = Math.max(24, Math.min(72, Math.round(gridRes)));
  const dx = (maxX - minX) / N;
  const dz = (maxZ - minZ) / N;
  const field = new Float32Array((N + 1) * (N + 1));

  for (let r = 0; r <= N; r++) {
    const wz = minZ + r * dz;
    for (let c = 0; c <= N; c++) {
      const wx = minX + c * dx;
      field[r * (N + 1) + c] = sampleSdf(wx, wz);
    }
  }

  interface Seg {
    ax: number;
    az: number;
    bx: number;
    bz: number;
  }
  const segs: Seg[] = [];

  const interp = (v0: number, v1: number, p0: number, p1: number): number => {
    const denom = v1 - v0;
    if (Math.abs(denom) < 1e-6) return (p0 + p1) * 0.5;
    const t = Math.max(0, Math.min(1, -v0 / denom));
    return p0 + t * (p1 - p0);
  };

  for (let r = 0; r < N; r++) {
    const z0 = minZ + r * dz;
    const z1 = z0 + dz;
    for (let c = 0; c < N; c++) {
      const x0 = minX + c * dx;
      const x1 = x0 + dx;
      const tl = field[r * (N + 1) + c];
      const tr = field[r * (N + 1) + c + 1];
      const br = field[(r + 1) * (N + 1) + c + 1];
      const bl = field[(r + 1) * (N + 1) + c];

      const mask =
        (tl <= 0 ? 8 : 0) |
        (tr <= 0 ? 4 : 0) |
        (br <= 0 ? 2 : 0) |
        (bl <= 0 ? 1 : 0);
      if (mask === 0 || mask === 15) continue;

      const top = (): [number, number] => [interp(tl, tr, x0, x1), z0];
      const right = (): [number, number] => [x1, interp(tr, br, z0, z1)];
      const bottom = (): [number, number] => [interp(bl, br, x0, x1), z1];
      const left = (): [number, number] => [x0, interp(tl, bl, z0, z1)];

      const pushSeg = (pA: [number, number], pB: [number, number]) => {
        if (Math.hypot(pA[0] - pB[0], pA[1] - pB[1]) > 1e-4) {
          segs.push({ ax: pA[0], az: pA[1], bx: pB[0], bz: pB[1] });
        }
      };

      switch (mask) {
        case 1:
        case 14:
          pushSeg(left(), bottom());
          break;
        case 2:
        case 13:
          pushSeg(bottom(), right());
          break;
        case 3:
        case 12:
          pushSeg(left(), right());
          break;
        case 4:
        case 11:
          pushSeg(top(), right());
          break;
        case 5:
          pushSeg(left(), top());
          pushSeg(bottom(), right());
          break;
        case 6:
        case 9:
          pushSeg(top(), bottom());
          break;
        case 7:
        case 8:
          pushSeg(left(), top());
          break;
        case 10:
          pushSeg(top(), right());
          pushSeg(left(), bottom());
          break;
      }
    }
  }

  if (segs.length < 3) return [];

  // Chain segments into loops and return the longest loop
  const used = new Uint8Array(segs.length);
  let bestLoop: IslandPathPoint[] = [];

  const qKey = (x: number, z: number) => `${Math.round(x * 200)}_${Math.round(z * 200)}`;
  const adj = new Map<string, number[]>();
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const kA = qKey(s.ax, s.az);
    const kB = qKey(s.bx, s.bz);
    if (!adj.has(kA)) adj.set(kA, []);
    if (!adj.has(kB)) adj.set(kB, []);
    adj.get(kA)!.push(i);
    adj.get(kB)!.push(i);
  }

  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const loop: IslandPathPoint[] = [
      { x: segs[i].ax, z: segs[i].az },
      { x: segs[i].bx, z: segs[i].bz },
    ];
    let curX = segs[i].bx;
    let curZ = segs[i].bz;

    for (let step = 0; step < segs.length; step++) {
      const key = qKey(curX, curZ);
      const candidates = adj.get(key) || [];
      let nextIdx = -1;
      for (const c of candidates) {
        if (!used[c]) {
          nextIdx = c;
          break;
        }
      }
      if (nextIdx < 0) break;
      used[nextIdx] = 1;
      const seg = segs[nextIdx];
      const dA = Math.hypot(seg.ax - curX, seg.az - curZ);
      const dB = Math.hypot(seg.bx - curX, seg.bz - curZ);
      if (dA <= dB) {
        curX = seg.bx;
        curZ = seg.bz;
      } else {
        curX = seg.ax;
        curZ = seg.az;
      }
      loop.push({ x: curX, z: curZ });
    }

    if (loop.length > bestLoop.length) {
      bestLoop = loop;
    }
  }

  if (bestLoop.length < 3) return [];

  // Downsample colinear/dense grid points via simple distance spacing
  const minDist = Math.max(0.8, Math.hypot(maxX - minX, maxZ - minZ) / 40);
  const simplified: IslandPathPoint[] = [bestLoop[0]];
  for (let i = 1; i < bestLoop.length; i++) {
    const prev = simplified[simplified.length - 1];
    if (Math.hypot(bestLoop[i].x - prev.x, bestLoop[i].z - prev.z) >= minDist) {
      simplified.push({
        x: Number(bestLoop[i].x.toFixed(3)),
        z: Number(bestLoop[i].z.toFixed(3)),
      });
    }
  }
  if (simplified.length > 3) {
    const first = simplified[0];
    const last = simplified[simplified.length - 1];
    if (Math.hypot(first.x - last.x, first.z - last.z) < minDist * 0.5) {
      simplified.pop();
    }
  }
  return simplified.length >= 3 ? simplified : bestLoop.slice(0, Math.min(24, bestLoop.length));
}

export function stampBiomeBrushBoundary(
  existingBoundary: readonly IslandPathPoint[],
  centerX: number,
  centerZ: number,
  radius: number,
  seed = 101,
): IslandPathPoint[] {
  const r = Math.max(2, radius);
  if (existingBoundary.length < 3) {
    return createCircularBiomeBoundary(centerX, centerZ, r, 20, seed);
  }
  const prevBounds = computePolygonBounds(existingBoundary);
  const minX = Math.min(prevBounds.minX, centerX - r) - r * 0.35;
  const maxX = Math.max(prevBounds.maxX, centerX + r) + r * 0.35;
  const minZ = Math.min(prevBounds.minZ, centerZ - r) - r * 0.35;
  const maxZ = Math.max(prevBounds.maxZ, centerZ + r) + r * 0.35;

  const contour = extractContourFromSdf(minX, maxX, minZ, maxZ, 44, (wx, wz) => {
    const dPoly = pointToPolygonSignedDistance(wx, wz, existingBoundary);
    const dCircle = Math.hypot(wx - centerX, wz - centerZ) - r;
    return Math.min(dPoly, dCircle);
  });

  return contour.length >= 3
    ? contour
    : [...existingBoundary.map((p) => ({ ...p }))];
}

export function mergeBiomes(
  primary: BiomeDefinition,
  secondary: BiomeDefinition,
  newId?: string,
): BiomeDefinition {
  const b1 = computePolygonBounds(primary.boundary);
  const b2 = computePolygonBounds(secondary.boundary);
  const pad = Math.max(8, Math.max(primary.blendWidth, secondary.blendWidth));
  const minX = Math.min(b1.minX, b2.minX) - pad;
  const maxX = Math.max(b1.maxX, b2.maxX) + pad;
  const minZ = Math.min(b1.minZ, b2.minZ) - pad;
  const maxZ = Math.max(b1.maxZ, b2.maxZ) + pad;

  const mergedContour = extractContourFromSdf(minX, maxX, minZ, maxZ, 48, (wx, wz) => {
    const d1 = pointToPolygonSignedDistance(wx, wz, primary.boundary);
    const d2 = pointToPolygonSignedDistance(wx, wz, secondary.boundary);
    return Math.min(d1, d2);
  });

  const boundary =
    mergedContour.length >= 3
      ? mergedContour
      : primary.boundary.map((p) => ({ ...p }));

  return {
    ...primary,
    id: newId || primary.id,
    name: primary.name.includes('Merged') ? primary.name : `${primary.name} (Merged)`,
    locked: false,
    boundary,
    blendWidth: Number(((primary.blendWidth + secondary.blendWidth) * 0.5).toFixed(2)),
    transitionNoise: Number(((primary.transitionNoise + secondary.transitionNoise) * 0.5).toFixed(2)),
    surfaceRules: primary.surfaceRules.map((r) => ({ ...r })),
    scatterRules: primary.scatterRules.map((r) => ({ ...r })),
  };
}

function clipPolygonHalfPlane(
  poly: readonly IslandPathPoint[],
  signedFn: (p: IslandPathPoint) => number,
): IslandPathPoint[] {
  if (poly.length < 3) return [];
  const out: IslandPathPoint[] = [];
  for (let i = 0; i < poly.length; i++) {
    const curr = poly[i];
    const prev = poly[(i - 1 + poly.length) % poly.length];
    const dCurr = signedFn(curr);
    const dPrev = signedFn(prev);
    const currIn = dCurr <= 1e-6;
    const prevIn = dPrev <= 1e-6;

    if (currIn !== prevIn) {
      const denom = dPrev - dCurr;
      const t = Math.abs(denom) > 1e-9 ? dPrev / denom : 0.5;
      out.push({
        x: Number((prev.x + t * (curr.x - prev.x)).toFixed(3)),
        z: Number((prev.z + t * (curr.z - prev.z)).toFixed(3)),
      });
    }
    if (currIn) {
      out.push({ x: Number(curr.x.toFixed(3)), z: Number(curr.z.toFixed(3)) });
    }
  }

  // Deduplicate near-identical consecutive vertices
  const dedup: IslandPathPoint[] = [];
  for (const pt of out) {
    const last = dedup[dedup.length - 1];
    if (!last || Math.hypot(pt.x - last.x, pt.z - last.z) > 1e-3) {
      dedup.push(pt);
    }
  }
  if (dedup.length > 2) {
    const first = dedup[0];
    const last = dedup[dedup.length - 1];
    if (Math.hypot(first.x - last.x, first.z - last.z) <= 1e-3) {
      dedup.pop();
    }
  }
  return dedup.length >= 3 ? dedup : [];
}

export function splitBiome(
  biome: BiomeDefinition,
  newSecondId: string,
  axis: 'x' | 'z' | 'auto' = 'auto',
): [BiomeDefinition, BiomeDefinition] | null {
  if (biome.boundary.length < 3) return null;
  const bounds = computePolygonBounds(biome.boundary);
  const spanX = bounds.maxX - bounds.minX;
  const spanZ = bounds.maxZ - bounds.minZ;
  const useAxis: 'x' | 'z' = axis === 'auto' ? (spanX >= spanZ ? 'x' : 'z') : axis;
  const midX = (bounds.minX + bounds.maxX) * 0.5;
  const midZ = (bounds.minZ + bounds.maxZ) * 0.5;

  let leftBoundary = clipPolygonHalfPlane(biome.boundary, (p) =>
    useAxis === 'x' ? p.x - midX : p.z - midZ,
  );
  let rightBoundary = clipPolygonHalfPlane(biome.boundary, (p) =>
    useAxis === 'x' ? midX - p.x : midZ - p.z,
  );

  // Fallback to SDF contour split if concave shape fragmented during Sutherland-Hodgman
  if (leftBoundary.length < 3 || rightBoundary.length < 3) {
    const pad = 4;
    leftBoundary = extractContourFromSdf(
      bounds.minX - pad,
      bounds.maxX + pad,
      bounds.minZ - pad,
      bounds.maxZ + pad,
      44,
      (wx, wz) =>
        Math.max(
          pointToPolygonSignedDistance(wx, wz, biome.boundary),
          useAxis === 'x' ? wx - midX : wz - midZ,
        ),
    );
    rightBoundary = extractContourFromSdf(
      bounds.minX - pad,
      bounds.maxX + pad,
      bounds.minZ - pad,
      bounds.maxZ + pad,
      44,
      (wx, wz) =>
        Math.max(
          pointToPolygonSignedDistance(wx, wz, biome.boundary),
          useAxis === 'x' ? midX - wx : midZ - wz,
        ),
    );
  }

  if (leftBoundary.length < 3 || rightBoundary.length < 3) return null;

  const partA: BiomeDefinition = {
    ...biome,
    name: `${biome.name} A`,
    locked: false,
    boundary: leftBoundary,
    surfaceRules: biome.surfaceRules.map((r) => ({ ...r })),
    scatterRules: biome.scatterRules.map((r) => ({ ...r })),
  };

  const partB: BiomeDefinition = {
    ...biome,
    id: newSecondId,
    name: `${biome.name} B`,
    locked: false,
    boundary: rightBoundary,
    seed: biome.seed + 97,
    surfaceRules: biome.surfaceRules.map((r) => ({ ...r })),
    scatterRules: biome.scatterRules.map((r) => ({ ...r })),
  };

  return [partA, partB];
}
