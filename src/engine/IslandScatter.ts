import { createRng } from '../core/SeededRandom';
import type { IslandConfig, IslandPlacement, SavedPresetEntry } from '../types/lab';
import type { ExclusionMask, ExclusionRulePreset } from '../world/ExclusionMask';

export type ScatterDensityPreset = 'light' | 'medium' | 'lush';

interface ScatterParams {
  config: IslandConfig;
  presets: SavedPresetEntry[];
  density: ScatterDensityPreset;
  scatterSeed: number;
  existingPlacements: IslandPlacement[];
  getHeightAt: (x: number, z: number) => number;
  getSlopeAt: (x: number, z: number) => number;
  exclusionMask?: ExclusionMask | null;
  exclusionRule?: ExclusionRulePreset;
  allocateId?: (prefix: string) => string;
}

function isSuitableSite(
  entry: SavedPresetEntry,
  y: number,
  slope: number,
): boolean {
  if (y < 0.14) return false;
  const p = entry.preset;

  if (p.type === 'tree') {
    if (p.species === 'palm') return y >= 0.22 && y <= 2.4 && slope < 0.55;
    if (p.species === 'willow') return y >= 0.25 && y <= 2.7 && slope < 0.52;
    if (p.species === 'pine') return y >= 0.65 && slope < 0.75;
    if (p.species === 'dead') return y >= 0.35 && slope < 0.72;
    return y >= 0.5 && slope < 0.6;
  }

  if (p.type === 'bush') {
    if (p.bushSpecies === 'dry' || p.bushSpecies === 'dead') return y >= 0.26 && slope < 0.8;
    return y >= 0.3 && slope < 0.65;
  }

  if (p.type === 'flower') {
    return y >= 0.32 && slope < 0.52;
  }

  if (p.type === 'rock') {
    if (p.rockSpecies === 'cluster') return y >= 0.08 && y <= 2.2 && slope < 0.65;
    if (p.rockSpecies === 'cliff') return y >= 0.55 && slope < 1.1;
    if (p.rockSpecies === 'monolith') return y >= 0.4 && slope < 0.45;
    return y >= 0.16 && slope < 0.9;
  }

  if (p.type === 'glb') {
    return y >= 0.45 && slope < 0.35;
  }

  // Grass
  if (p.grassSpecies === 'reed') {
    return y >= 0.14 && y <= 1.65 && slope < 0.45;
  }
  if (p.grassSpecies === 'dead') {
    return y >= 0.18 && slope < 0.7;
  }
  return y >= 0.24 && slope < 0.65;
}

function minSpacingFor(entry: SavedPresetEntry): number {
  const p = entry.preset;
  if (p.type === 'glb') return 8.5;
  if (p.type === 'tree') return p.species === 'palm' || p.species === 'birch' || p.species === 'dead' ? 4.2 : 5.2;
  if (p.type === 'bush') return 1.85;
  if (p.type === 'rock') return p.rockSpecies === 'cliff' ? 3.8 : 2.6;
  if (p.type === 'flower') return 0.95;
  return 0.85;
}

export function generateIslandBiomeScatter(params: ScatterParams): IslandPlacement[] {
  const {
    config,
    presets,
    density,
    scatterSeed,
    existingPlacements,
    getHeightAt,
    getSlopeAt,
    exclusionMask,
    exclusionRule = 'default',
    allocateId,
  } = params;
  if (!presets.length) return [];

  const r = createRng(scatterSeed);
  const scaleArea = (config.radius / 38) * (config.radius / 38);
  const baseCounts: Record<
    ScatterDensityPreset,
    { trees: number; bushes: number; rocks: number; flowers: number; grass: number; glbs: number }
  > = {
    light: { trees: 10, bushes: 12, rocks: 6, flowers: 14, grass: 18, glbs: 1 },
    medium: { trees: 22, bushes: 26, rocks: 12, flowers: 32, grass: 44, glbs: 2 },
    lush: { trees: 36, bushes: 44, rocks: 18, flowers: 58, grass: 82, glbs: 3 },
  };
  const targets = baseCounts[density];

  const trees = presets.filter((e) => e.preset.type === 'tree');
  const bushes = presets.filter((e) => e.preset.type === 'bush');
  const rocks = presets.filter((e) => e.preset.type === 'rock');
  const flowers = presets.filter((e) => e.preset.type === 'flower');
  const grasses = presets.filter((e) => e.preset.type === 'grass');
  const glbs = presets.filter((e) => e.preset.type === 'glb');

  const placed: IslandPlacement[] = [];
  const allOccupied: Array<{ x: number; z: number; type: string }> = existingPlacements.map((p) => ({
    x: p.x,
    z: p.z,
    type: p.preset.type,
  }));

  const maxRadius = config.radius * 1.15;

  const tryPlaceGroup = (pool: SavedPresetEntry[], desiredCount: number, clusterAnchor = false, isGlbGroup = false) => {
    if (!pool.length) return;
    const count = isGlbGroup
      ? Math.max(1, desiredCount)
      : Math.max(1, Math.round(desiredCount * Math.min(1.5, Math.max(0.55, scaleArea))));
    let attempts = 0;
    const maxAttempts = count * 18;
    let added = 0;

    while (added < count && attempts < maxAttempts) {
      attempts++;
      const entry = pool[Math.floor(r() * pool.length)];
      let x = 0;
      let z = 0;

      // Bias small flora slightly near existing trees/bushes when available
      if (clusterAnchor && allOccupied.length > 0 && r() < 0.45) {
        const anchor = allOccupied[Math.floor(r() * allOccupied.length)];
        const ang = r() * Math.PI * 2;
        const dist = 1.4 + r() * 4.2;
        x = anchor.x + Math.cos(ang) * dist;
        z = anchor.z + Math.sin(ang) * dist;
      } else {
        const ang = r() * Math.PI * 2;
        const rad = Math.sqrt(r()) * maxRadius;
        x = Math.cos(ang) * rad;
        z = Math.sin(ang) * rad;
      }

      const y = getHeightAt(x, z);
      const slope = getSlopeAt(x, z);
      if (!isSuitableSite(entry, y, slope)) continue;

      if (exclusionMask) {
        const exRule: ExclusionRulePreset = isGlbGroup ? 'building' : exclusionRule;
        const ex = exclusionMask.evaluateAt(x, z, {
          rule: exRule,
          radius: entry.preset.type === 'tree' ? 0.85 : isGlbGroup ? 2.8 : 0.4,
        });
        if (ex.blocked) continue;
      }

      const minDist = minSpacingFor(entry);
      let tooClose = false;
      for (let i = 0; i < allOccupied.length; i++) {
        const occ = allOccupied[i];
        const reqDist =
          entry.preset.type === 'glb' || occ.type === 'glb'
            ? minDist
            : entry.preset.type === 'tree' && occ.type === 'tree'
              ? minDist
              : entry.preset.type === occ.type
                ? minDist * 0.85
                : Math.min(1.25, minDist * 0.45);
        const dx = occ.x - x;
        const dz = occ.z - z;
        if (dx * dx + dz * dz < reqDist * reqDist) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const rotY = r() * Math.PI * 2;
      const scaleJitter = isGlbGroup ? 0.94 + r() * 0.14 : 0.78 + r() * 0.44;
      const itemId = allocateId
        ? allocateId('sc')
        : `sc-${scatterSeed}-${placed.length}-${Math.floor(r() * 99999)}`;
      const item: IslandPlacement = {
        id: itemId,
        presetId: entry.id,
        presetName: entry.name,
        preset: entry.preset,
        x: Number(x.toFixed(3)),
        y: Number(y.toFixed(3)),
        z: Number(z.toFixed(3)),
        rotationY: Number(rotY.toFixed(4)),
        scale: Number(scaleJitter.toFixed(3)),
      };
      placed.push(item);
      allOccupied.push({ x: item.x, z: item.z, type: entry.preset.type });
      added++;
    }
  };

  tryPlaceGroup(glbs, targets.glbs, false, true);
  tryPlaceGroup(trees, targets.trees, false);
  tryPlaceGroup(rocks, targets.rocks, false);
  tryPlaceGroup(bushes, targets.bushes, true);
  tryPlaceGroup(flowers, targets.flowers, true);
  tryPlaceGroup(grasses, targets.grass, true);

  return placed;
}
