import { evaluateBiomesAt, type BiomeEvaluationResult, type PreparedBiomeEntry } from '../biomes/BiomeEngine';
import { getBiomePresetSpec } from '../biomes/BiomePresets';
import { createPresetPayload } from '../core/PresetStorage';
import { createRng } from '../core/SeededRandom';
import type { TerrainSampler } from '../terrain/TerrainSampler';
import { DEFAULT_OAK_STUDIO_CONFIG } from '../types/treeStudio';
import type { AssetPreset, AssetType, SavedPresetEntry } from '../types/lab';
import type { WorldPlacement } from '../types/world';
import type { ExclusionMask, ExclusionRulePreset } from '../world/ExclusionMask';
import { getLayerIdForPlacement } from '../world/WorldLayers';

export interface NaturePresetCatalogItem {
  id: string;
  name: string;
  preset: AssetPreset;
  category: 'tree' | 'bush' | 'flower' | 'grass' | 'rock';
  source: 'library' | 'starter';
}

function makeStarter(
  id: string,
  name: string,
  input: Parameters<typeof createPresetPayload>[0],
): NaturePresetCatalogItem {
  const preset = createPresetPayload(input);
  return {
    id,
    name,
    preset,
    category: preset.type === 'glb' ? 'rock' : preset.type,
    source: 'starter',
  };
}

/**
 * Built-in deterministic nature starter catalog aligned with BiomePresets scatter rule IDs
 * so V8 Worlds can immediately paint/scatter even before local library presets are added.
 */
export const STARTER_NATURE_CATALOG: readonly NaturePresetCatalogItem[] = [
  makeStarter('starter-oak', 'Oak Hero', {
    type: 'tree',
    species: 'oak',
    seed: 2407,
    variantSeeds: [2407],
    size: 1.0,
    density: 60,
    detail: 2,
    hueJitter: 0.08,
    palette: 'forest',
    season: 'summer',
    locks: { size: true, density: false, color: false },
    treeStudio: DEFAULT_OAK_STUDIO_CONFIG,
  }),
  makeStarter('starter-pine', 'Alpine Pine', {
    type: 'tree',
    species: 'pine',
    seed: 4123,
    variantSeeds: [4123],
    size: 1.05,
    density: 60,
    detail: 2,
    hueJitter: 0.05,
    palette: 'forest',
    season: 'summer',
    locks: { size: true, density: false, color: false },
  }),
  makeStarter('starter-birch', 'Silver Birch', {
    type: 'tree',
    species: 'birch',
    seed: 3182,
    variantSeeds: [3182],
    size: 0.98,
    density: 55,
    detail: 2,
    hueJitter: 0.07,
    palette: 'spring',
    season: 'summer',
    locks: { size: true, density: false, color: false },
  }),
  makeStarter('starter-palm', 'Coastal Palm', {
    type: 'tree',
    species: 'palm',
    seed: 5109,
    variantSeeds: [5109],
    size: 1.05,
    density: 55,
    detail: 2,
    hueJitter: 0.06,
    palette: 'forest',
    season: 'summer',
    locks: { size: true, density: false, color: false },
  }),
  makeStarter('starter-willow', 'River Willow', {
    type: 'tree',
    species: 'willow',
    seed: 4891,
    variantSeeds: [4891],
    size: 1.0,
    density: 62,
    detail: 2,
    hueJitter: 0.06,
    palette: 'forest',
    season: 'summer',
    locks: { size: true, density: false, color: false },
  }),
  makeStarter('starter-dead', 'Gnarled Deadwood', {
    type: 'tree',
    species: 'dead',
    seed: 6601,
    variantSeeds: [6601],
    size: 1.0,
    density: 55,
    detail: 2,
    hueJitter: 0.0,
    palette: 'undead',
    season: 'undead',
    locks: { size: true, density: false, color: false },
  }),
  makeStarter('starter-fern', 'Woodland Fern', {
    type: 'bush',
    species: 'generic',
    bushSpecies: 'fern',
    seed: 3201,
    variantSeeds: [3201],
    size: 1.0,
    density: 65,
    detail: 2,
    hueJitter: 0.08,
    palette: 'forest',
    season: 'summer',
    locks: { size: false, density: false, color: false },
  }),
  makeStarter('starter-bush', 'Flowering Bush', {
    type: 'bush',
    species: 'generic',
    bushSpecies: 'flowering',
    seed: 3318,
    variantSeeds: [3318],
    size: 1.05,
    density: 65,
    detail: 2,
    hueJitter: 0.1,
    palette: 'spring',
    season: 'summer',
    locks: { size: false, density: false, color: false },
  }),
  makeStarter('starter-daisy', 'Meadow Daisy', {
    type: 'flower',
    species: 'generic',
    flowerSpecies: 'daisy',
    seed: 5510,
    variantSeeds: [5510],
    size: 1.0,
    density: 65,
    detail: 2,
    hueJitter: 0.08,
    palette: 'spring',
    season: 'spring',
    locks: { size: false, density: false, color: false },
  }),
  makeStarter('starter-lavender', 'Lavender Spire', {
    type: 'flower',
    species: 'generic',
    flowerSpecies: 'lavender',
    seed: 6184,
    variantSeeds: [6184],
    size: 1.0,
    density: 65,
    detail: 2,
    hueJitter: 0.08,
    palette: 'fantasy',
    season: 'spring',
    locks: { size: false, density: false, color: false },
  }),
  makeStarter('starter-meadow-grass', 'Meadow Grass', {
    type: 'grass',
    species: 'generic',
    grassSpecies: 'meadow',
    seed: 7112,
    variantSeeds: [7112],
    size: 1.0,
    density: 70,
    detail: 2,
    hueJitter: 0.1,
    palette: 'forest',
    season: 'summer',
    locks: { size: false, density: false, color: false },
  }),
  makeStarter('starter-reed', 'Tall Reed Grass', {
    type: 'grass',
    species: 'generic',
    grassSpecies: 'reed',
    seed: 7741,
    variantSeeds: [7741],
    size: 1.05,
    density: 70,
    detail: 2,
    hueJitter: 0.12,
    palette: 'forest',
    season: 'summer',
    locks: { size: false, density: false, color: false },
  }),
  makeStarter('starter-boulder', 'Mossy Boulder', {
    type: 'rock',
    species: 'generic',
    rockSpecies: 'boulder',
    seed: 8412,
    variantSeeds: [8412],
    size: 1.05,
    density: 60,
    detail: 2,
    hueJitter: 0.04,
    palette: 'forest',
    season: 'summer',
    locks: { size: false, density: false, color: false },
  }),
  makeStarter('starter-cliff-rock', 'Crag Outcrop', {
    type: 'rock',
    species: 'generic',
    rockSpecies: 'cliff',
    seed: 8825,
    variantSeeds: [8825],
    size: 1.1,
    density: 60,
    detail: 2,
    hueJitter: 0.04,
    palette: 'dry',
    season: 'summer',
    locks: { size: false, density: false, color: false },
  }),
];

export function buildMergedNatureCatalog(
  savedPresets: readonly SavedPresetEntry[] = [],
): NaturePresetCatalogItem[] {
  const out: NaturePresetCatalogItem[] = [];
  const seenIds = new Set<string>();

  for (const entry of savedPresets) {
    if (entry.preset.type === 'glb') continue;
    seenIds.add(entry.id);
    out.push({
      id: entry.id,
      name: entry.name,
      preset: entry.preset,
      category: entry.preset.type,
      source: 'library',
    });
  }

  for (const starter of STARTER_NATURE_CATALOG) {
    if (!seenIds.has(starter.id)) {
      out.push(starter);
    }
  }
  return out;
}

export function defaultMinSpacingForPreset(preset: AssetPreset): number {
  if (preset.type === 'tree') {
    if (preset.species === 'palm' || preset.species === 'birch' || preset.species === 'dead') {
      return 4.0 * preset.size;
    }
    return 5.0 * preset.size;
  }
  if (preset.type === 'rock') {
    return (preset.rockSpecies === 'cliff' ? 3.6 : 2.4) * preset.size;
  }
  if (preset.type === 'bush') return 1.65 * preset.size;
  if (preset.type === 'flower') return 0.9 * preset.size;
  if (preset.type === 'grass') return 0.8 * preset.size;
  return 3.5 * preset.size;
}

export function isNatureSiteSuitable(
  preset: AssetPreset,
  relHeight: number,
  slope: number,
): boolean {
  if (relHeight < 0.14) return false;
  if (preset.type === 'tree') {
    if (preset.species === 'palm') return relHeight >= 0.2 && relHeight <= 4.0 && slope <= 0.52;
    if (preset.species === 'willow') return relHeight >= 0.25 && relHeight <= 5.5 && slope <= 0.5;
    if (preset.species === 'pine') return relHeight >= 0.55 && slope <= 0.72;
    if (preset.species === 'dead') return relHeight >= 0.3 && slope <= 0.7;
    return relHeight >= 0.4 && slope <= 0.58;
  }
  if (preset.type === 'bush') {
    return relHeight >= 0.25 && slope <= 0.72;
  }
  if (preset.type === 'flower') {
    return relHeight >= 0.28 && slope <= 0.52;
  }
  if (preset.type === 'rock') {
    if (preset.rockSpecies === 'cliff') return relHeight >= 0.35 && slope <= 1.15;
    return relHeight >= 0.08 && slope <= 0.95;
  }
  if (preset.type === 'grass') {
    if (preset.grassSpecies === 'reed') return relHeight >= 0.12 && relHeight <= 2.4 && slope <= 0.45;
    return relHeight >= 0.2 && slope <= 0.65;
  }
  return relHeight >= 0.3 && slope <= 0.45;
}

export function pickWeightedNatureItem(
  rng: () => number,
  catalog: readonly NaturePresetCatalogItem[],
  biomeEval: BiomeEvaluationResult,
  biomes: readonly PreparedBiomeEntry[],
  relHeight: number,
  slope: number,
): NaturePresetCatalogItem | null {
  if (!catalog.length) return null;

  // Map scatter rules from active overlapping biomes at this coordinate
  const ruleWeights = new Map<string, number>();
  if (biomeEval.weights.length > 0 && biomes.length > 0) {
    for (const wSample of biomeEval.weights) {
      const bEntry = biomes.find((b) => b.biome.id === wSample.biomeId);
      const spec = getBiomePresetSpec(wSample.preset);
      const rules =
        bEntry && bEntry.biome.scatterRules.length > 0
          ? bEntry.biome.scatterRules
          : spec.defaultScatterRules;
      for (const rule of rules) {
        if (relHeight < rule.minHeight || relHeight > rule.maxHeight) continue;
        if (slope < rule.minSlope || slope > rule.maxSlope) continue;
        const add = Math.max(0.01, rule.weight) * wSample.weight;
        ruleWeights.set(rule.presetId, (ruleWeights.get(rule.presetId) ?? 0) + add);
      }
    }
  }

  const weighted: Array<{ item: NaturePresetCatalogItem; weight: number }> = [];
  let sum = 0;

  for (const item of catalog) {
    if (!isNatureSiteSuitable(item.preset, relHeight, slope)) continue;
    let w = ruleWeights.get(item.id) ?? 0;

    // Fallback or boost matching asset category when ruleIds don't overlap custom library IDs
    if (w <= 0) {
      if (ruleWeights.size === 0) {
        w = item.category === 'tree' ? 0.35 : item.category === 'bush' ? 0.45 : item.category === 'rock' ? 0.22 : 0.6;
      } else {
        // Check biome theme affinity for user custom presets
        const dom = biomeEval.dominantPreset;
        if (dom === 'volcanic') {
          w = item.category === 'rock' || item.preset.species === 'dead' ? 0.28 : 0.02;
        } else if (dom === 'beach') {
          w = item.preset.species === 'palm' || item.category === 'rock' ? 0.32 : 0.04;
        } else if (dom === 'plains') {
          w = item.category === 'grass' || item.category === 'flower' ? 0.35 : item.category === 'tree' ? 0.08 : 0.15;
        } else {
          w = 0.14;
        }
      }
    }

    if (w > 0) {
      weighted.push({ item, weight: w });
      sum += w;
    }
  }

  if (!weighted.length || sum <= 0) return null;
  let roll = rng() * sum;
  for (const entry of weighted) {
    roll -= entry.weight;
    if (roll <= 0) return entry.item;
  }
  return weighted[weighted.length - 1].item;
}

export interface VegetationClusterParams {
  centerX: number;
  centerZ: number;
  radius: number;
  seed: number;
  primaryItem: NaturePresetCatalogItem;
  catalog: readonly NaturePresetCatalogItem[];
  sampler: TerrainSampler;
  exclusionMask: ExclusionMask;
  exclusionRule?: ExclusionRulePreset;
  biomes?: readonly PreparedBiomeEntry[];
  existingPoints?: ReadonlyArray<{ x: number; z: number; type: AssetType }>;
  allocateId: (prefix: string) => string;
  randomYaw?: boolean;
  scaleRange?: [number, number];
  maxSatellites?: number;
  islandId?: string;
}

/**
 * Generates an organic multi-tier vegetation cluster around a parent anchor
 * (1 parent tree/boulder + understory shrubs/grass/flowers/stones) strictly respecting
 * ExclusionMask, terrain slope, water height, and Biome rules. Zero Three.js dependencies.
 */
export function generateVegetationCluster(params: VegetationClusterParams): WorldPlacement[] {
  const {
    centerX,
    centerZ,
    radius,
    seed,
    primaryItem,
    catalog,
    sampler,
    exclusionMask,
    exclusionRule = 'default',
    biomes = [],
    existingPoints = [],
    allocateId,
    randomYaw = true,
    scaleRange = [0.84, 1.22],
    maxSatellites = 5,
    islandId,
  } = params;

  const rng = createRng(seed);
  const out: WorldPlacement[] = [];
  const occupied: Array<{ x: number; z: number; type: AssetType }> = existingPoints.map((p) => ({
    x: p.x,
    z: p.z,
    type: p.type,
  }));

  const tryPlace = (
    item: NaturePresetCatalogItem,
    wx: number,
    wz: number,
    minDistMultiplier: number,
  ): WorldPlacement | null => {
    const y = sampler.getHeightAt(wx, wz);
    const relY = y - sampler.seaLevel;
    const slope = sampler.getSlopeAt(wx, wz);
    if (!isNatureSiteSuitable(item.preset, relY, slope)) return null;

    const ex = exclusionMask.evaluateAt(wx, wz, {
      rule: exclusionRule,
      radius: item.preset.type === 'tree' ? 0.85 : item.preset.type === 'rock' ? 0.65 : 0.35,
    });
    if (ex.blocked) return null;

    const baseSpacing = defaultMinSpacingForPreset(item.preset) * minDistMultiplier;
    for (let i = 0; i < occupied.length; i++) {
      const occ = occupied[i];
      const req =
        item.preset.type === 'tree' && occ.type === 'tree'
          ? baseSpacing
          : item.preset.type === occ.type
            ? baseSpacing * 0.72
            : Math.min(1.15, baseSpacing * 0.36);
      const dx = occ.x - wx;
      const dz = occ.z - wz;
      if (dx * dx + dz * dz < req * req) return null;
    }

    const biomeEval = biomes.length
      ? evaluateBiomesAt(biomes, wx, wz, relY, slope)
      : {
          weights: [],
          totalCoverage: 0,
          dominantBiomeId: null,
          dominantPreset: null,
          lowRgb: [0, 0, 0] as const,
          midRgb: [0, 0, 0] as const,
          highRgb: [0, 0, 0] as const,
          rockRgb: [0, 0, 0] as const,
          shoreRgb: [0, 0, 0] as const,
        };

    const sMin = Math.min(scaleRange[0], scaleRange[1]);
    const sMax = Math.max(scaleRange[0], scaleRange[1]);
    const uniformScale = Number((sMin + rng() * (sMax - sMin)).toFixed(3));
    const yaw = randomYaw ? Number((rng() * Math.PI * 2).toFixed(4)) : 0;

    const placement: WorldPlacement = {
      id: allocateId('pl'),
      assetId: item.id,
      presetId: item.id,
      presetName: item.name,
      preset: JSON.parse(JSON.stringify(item.preset)) as AssetPreset,
      ...(islandId ? { islandId } : {}),
      ...(biomeEval.dominantBiomeId ? { biomeId: biomeEval.dominantBiomeId } : {}),
      layerId: getLayerIdForPlacement(item.preset.type, 'nature'),
      kind: 'nature',
      position: {
        x: Number(wx.toFixed(3)),
        y: Number(y.toFixed(3)),
        z: Number(wz.toFixed(3)),
      },
      rotation: { x: 0, y: yaw, z: 0 },
      scale: { x: uniformScale, y: uniformScale, z: uniformScale },
      variantSeed: item.preset.seed,
    };
    occupied.push({ x: placement.position.x, z: placement.position.z, type: item.preset.type });
    out.push(placement);
    return placement;
  };

  const parentPlaced = tryPlace(primaryItem, centerX, centerZ, 0.9);
  if (!parentPlaced) return out;

  const understoryPool = catalog.filter(
    (c) => c.category === 'bush' || c.category === 'flower' || c.category === 'grass',
  );
  if (!understoryPool.length || maxSatellites <= 0) return out;

  const ringRadius = Math.max(1.4, Math.min(radius, 5.2));
  for (let i = 0; i < maxSatellites; i++) {
    const angle = rng() * Math.PI * 2;
    const dist = 0.9 + Math.sqrt(rng()) * ringRadius;
    const sx = centerX + Math.cos(angle) * dist;
    const sz = centerZ + Math.sin(angle) * dist;
    const sy = sampler.getHeightAt(sx, sz) - sampler.seaLevel;
    const sSlope = sampler.getSlopeAt(sx, sz);
    const biomeEval = biomes.length
      ? evaluateBiomesAt(biomes, sx, sz, sy, sSlope)
      : {
          weights: [],
          totalCoverage: 0,
          dominantBiomeId: null,
          dominantPreset: null,
          lowRgb: [0, 0, 0] as const,
          midRgb: [0, 0, 0] as const,
          highRgb: [0, 0, 0] as const,
          rockRgb: [0, 0, 0] as const,
          shoreRgb: [0, 0, 0] as const,
        };
    const chosen =
      pickWeightedNatureItem(rng, understoryPool, biomeEval, biomes, sy, sSlope) ??
      understoryPool[Math.floor(rng() * understoryPool.length)];
    tryPlace(chosen, sx, sz, 0.72);
  }

  return out;
}
