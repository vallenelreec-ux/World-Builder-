import { createRng, hashSeed } from '../core/SeededRandom';
import type {
  AssetType,
  BuildOptions,
  PerformanceTier,
  VariantConfig,
  VariantLocks,
  VariantStatus,
  VariationSettings,
} from '../types/lab';
import {
  DEFAULT_OAK_STUDIO_CONFIG,
  cloneTreeStudioConfig,
  type CanopyShape,
  type TreeStudioConfig,
} from '../types/treeStudio';

export const DEFAULT_VARIATION_SETTINGS: VariationSettings = {
  count: 10,
  strength: 'balanced',
  varyTrunk: true,
  varyRoots: true,
  varyBranches: true,
  varyCanopy: true,
  varyLeaves: true,
  varyDetails: false,
};

const CANOPY_PROFILES: CanopyShape[] = [
  'rounded',
  'wide',
  'tall',
  'irregular',
  'dense',
  'sparse',
  'drooping',
];

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function jitter(r: () => number, base: number, span: number, min: number, max: number, decimals = 2): number {
  const val = clamp(base + (r() * 2 - 1) * span, min, max);
  return Number(val.toFixed(decimals));
}

export function classifyPerformanceTier(
  assetType: AssetType,
  triangles: number,
  instances: number,
): PerformanceTier {
  if (assetType === 'tree') {
    if (triangles <= 12000 && instances <= 650) return 'Light';
    if (triangles <= 28000 && instances <= 1400) return 'Balanced';
    return 'Heavy';
  }
  if (triangles <= 2500 && instances <= 220) return 'Light';
  if (triangles <= 7500 && instances <= 650) return 'Balanced';
  return 'Heavy';
}

export function generateVariantConfig(params: {
  index: number;
  baseSeed: number;
  baseOptions: BuildOptions;
  locks: VariantLocks;
  settings: VariationSettings;
  totalVariants: number;
  existingStatus?: VariantStatus;
}): VariantConfig {
  const { index, baseSeed, baseOptions, locks, settings, totalVariants, existingStatus } = params;
  const r = createRng(hashSeed(baseSeed, 12345));
  const amp = settings.strength === 'subtle' ? 0.45 : settings.strength === 'expressive' ? 1.35 : 0.88;

  let size = baseOptions.size;
  let density = baseOptions.density;
  let hueJitter = baseOptions.hueJitter;
  let detail = baseOptions.detail;

  if (!locks.size) {
    size = Number(clamp(size * (1 + (r() - 0.5) * 0.38 * amp), 0.5, 2.0).toFixed(2));
  }
  if (!locks.density) {
    density = Math.round(clamp(density * (1 + (r() - 0.5) * 0.48 * amp), 15, 100));
  }
  if (!locks.color) {
    hueJitter = Number(((r() - 0.5) * 0.065 * amp).toFixed(3));
  }
  if (totalVariants > 24) {
    detail = Math.min(detail, 2) as 1 | 2 | 3;
  }

  let treeStudio: TreeStudioConfig | undefined;
  if (baseOptions.type === 'tree' && baseOptions.species === 'oak') {
    const baseCfg = baseOptions.treeStudio || DEFAULT_OAK_STUDIO_CONFIG;
    const cfg = cloneTreeStudioConfig(baseCfg);

    if (settings.varyTrunk) {
      cfg.trunk.height = jitter(r, cfg.trunk.height, 1.15 * amp, 2.5, 8.5, 1);
      cfg.trunk.radius = jitter(r, cfg.trunk.radius, 0.1 * amp, 0.18, 0.75, 2);
      cfg.trunk.taper = jitter(r, cfg.trunk.taper, 0.12 * amp, 0.35, 0.9, 2);
      cfg.trunk.baseFlare = jitter(r, cfg.trunk.baseFlare, 0.45 * amp, 0, 2, 2);
      cfg.trunk.bend = jitter(r, cfg.trunk.bend, 0.16 * amp, 0, 0.6, 2);
      cfg.trunk.twist = jitter(r, cfg.trunk.twist, 0.55 * amp, 0, 2.5, 2);
      cfg.trunk.irregularity = jitter(r, cfg.trunk.irregularity, 0.25 * amp, 0, 1, 2);
      cfg.trunk.knots = Math.round(jitter(r, cfg.trunk.knots, 2.2 * amp, 0, 8, 0));
    }

    if (settings.varyRoots && cfg.roots.enabled) {
      cfg.roots.primaryCount = Math.round(jitter(r, cfg.roots.primaryCount, 2.2 * amp, 3, 10, 0));
      cfg.roots.secondaryCount = Math.round(jitter(r, cfg.roots.secondaryCount, 1.2 * amp, 0, 3, 0));
      cfg.roots.spread = jitter(r, cfg.roots.spread, 0.52 * amp, 0.8, 3.2, 2);
      cfg.roots.length = jitter(r, cfg.roots.length, 0.42 * amp, 0.6, 2.4, 2);
      cfg.roots.thickness = jitter(r, cfg.roots.thickness, 0.06 * amp, 0.08, 0.38, 2);
      cfg.roots.surfaceExposure = jitter(r, cfg.roots.surfaceExposure, 0.22 * amp, 0.1, 1, 2);
    }

    if (settings.varyBranches) {
      cfg.branches.primaryCount = Math.round(jitter(r, cfg.branches.primaryCount, 2 * amp, 3, 10, 0));
      cfg.branches.branchDensity = jitter(r, cfg.branches.branchDensity, 0.25 * amp, 0.5, 1.6, 2);
      cfg.branches.lengthScale = jitter(r, cfg.branches.lengthScale, 0.22 * amp, 0.5, 1.5, 2);
      cfg.branches.spreadAngle = jitter(r, cfg.branches.spreadAngle, 0.22 * amp, 0.3, 1.3, 2);
      cfg.branches.droop = jitter(r, cfg.branches.droop, 0.14 * amp, -0.2, 0.5, 2);
      cfg.branches.irregularity = jitter(r, cfg.branches.irregularity, 0.24 * amp, 0, 1, 2);
      cfg.branches.crownStart = jitter(r, cfg.branches.crownStart, 0.1 * amp, 0.25, 0.72, 2);
      cfg.branches.brokenChance = jitter(r, cfg.branches.brokenChance, 0.08 * amp, 0, 0.35, 2);
    }

    if (settings.varyCanopy) {
      if (settings.strength !== 'subtle' && r() < 0.45 * amp) {
        cfg.canopy.shape = CANOPY_PROFILES[Math.floor(r() * CANOPY_PROFILES.length)];
      }
      cfg.canopy.width = jitter(r, cfg.canopy.width, 0.24 * amp, 0.6, 1.6, 2);
      cfg.canopy.height = jitter(r, cfg.canopy.height, 0.24 * amp, 0.6, 1.6, 2);
      cfg.canopy.density = jitter(r, cfg.canopy.density, 0.28 * amp, 0.4, 1.6, 2);
      cfg.canopy.gaps = jitter(r, cfg.canopy.gaps, 0.14 * amp, 0, 0.6, 2);
    }

    if (settings.varyLeaves) {
      cfg.leaves.size = jitter(r, cfg.leaves.size, 0.2 * amp, 0.6, 1.6, 2);
      cfg.leaves.density = jitter(r, cfg.leaves.density, 0.32 * amp, 0.4, 1.8, 2);
      cfg.leaves.clusterSpread = jitter(r, cfg.leaves.clusterSpread, 0.24 * amp, 0.2, 1.4, 2);
      cfg.leaves.colorVariation = jitter(r, cfg.leaves.colorVariation, 0.22 * amp, 0, 1, 2);
    }

    if (settings.varyDetails) {
      cfg.details = {
        mushrooms: r() < 0.38,
        groundPlants: r() < 0.42,
        extraRoots: r() < 0.45,
        fallenBranches: r() < 0.45,
        fallenLeaves: r() < 0.6,
        smallRocks: r() < 0.38,
      };
    }

    treeStudio = cfg;
  }

  return {
    index,
    seed: baseSeed,
    size,
    density,
    detail,
    hueJitter,
    status: existingStatus ?? 'draft',
    ...(treeStudio ? { treeStudio } : {}),
  };
}
