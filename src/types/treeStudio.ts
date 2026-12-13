export type CanopyShape =
  | 'rounded'
  | 'wide'
  | 'tall'
  | 'irregular'
  | 'dense'
  | 'sparse'
  | 'drooping';

export type LeafShape = 'oak_lobed' | 'broad' | 'cluster';

export type TreeStudioSection =
  | 'trunk'
  | 'roots'
  | 'branches'
  | 'canopy'
  | 'leaves'
  | 'bark'
  | 'details'
  | 'lighting';

export interface TrunkConfig {
  height: number;        // 2.5 - 8.5
  radius: number;        // 0.18 - 0.75
  taper: number;         // 0.35 - 0.90
  baseFlare: number;     // 0.0 - 2.0
  bend: number;          // 0.0 - 0.6
  twist: number;         // 0.0 - 2.5
  irregularity: number;  // 0.0 - 1.0
  knots: number;         // 0 - 8
  damage: number;        // 0.0 - 1.0
}

export interface RootsConfig {
  enabled: boolean;
  primaryCount: number;    // 3 - 10
  secondaryCount: number;  // 0 - 3 per primary
  spread: number;          // 0.8 - 3.2
  length: number;          // 0.6 - 2.4
  thickness: number;       // 0.08 - 0.38
  surfaceExposure: number; // 0.1 - 1.0
}

export interface BranchesConfig {
  levels: number;          // 2 - 5
  primaryCount: number;    // 3 - 10
  branchDensity: number;   // 0.5 - 1.6
  lengthScale: number;     // 0.5 - 1.5
  thicknessRatio: number;  // 0.4 - 0.75
  spreadAngle: number;     // 0.3 - 1.3
  droop: number;           // -0.2 - 0.5
  irregularity: number;    // 0.0 - 1.0
  crownStart: number;      // 0.25 - 0.72
  brokenChance: number;    // 0.0 - 0.35
}

export interface CanopyConfig {
  shape: CanopyShape;
  width: number;         // 0.6 - 1.6
  height: number;        // 0.6 - 1.6
  density: number;       // 0.4 - 1.6
  irregularity: number;  // 0.0 - 1.0
  gaps: number;          // 0.0 - 0.6
}

export interface LeavesConfig {
  shape: LeafShape;
  size: number;            // 0.6 - 1.6
  density: number;         // 0.4 - 1.8
  clusterSpread: number;   // 0.2 - 1.4
  colorVariation: number;  // 0.0 - 1.0
  innerShadow: number;     // 0.0 - 0.85
}

export interface BarkConfig {
  color: string;
  roughness: number;       // 0.55 - 1.0
  fissureDepth: number;    // 0.3 - 2.2
  irregularity: number;    // 0.0 - 1.0
  woodDamage: number;      // 0.0 - 1.0
  moss: number;            // 0.0 - 1.0
  baseGradient: number;    // 0.0 - 1.0
}

export interface EnvironmentalDetailsConfig {
  mushrooms: boolean;
  groundPlants: boolean;
  extraRoots: boolean;
  fallenBranches: boolean;
  fallenLeaves: boolean;
  smallRocks: boolean;
}

export interface LightingPreviewConfig {
  sunAzimuth: number;     // 0 - 360 deg
  sunElevation: number;   // 12 - 80 deg
  sunIntensity: number;   // 1.0 - 4.5
  ambientIntensity: number; // 0.5 - 2.2
  exposure: number;       // 0.75 - 1.5
}

export interface TreeStudioConfig {
  trunk: TrunkConfig;
  roots: RootsConfig;
  branches: BranchesConfig;
  canopy: CanopyConfig;
  leaves: LeavesConfig;
  bark: BarkConfig;
  details: EnvironmentalDetailsConfig;
  lighting: LightingPreviewConfig;
}

export type TreeSectionLocks = Record<TreeStudioSection, boolean>;

export const DEFAULT_OAK_STUDIO_CONFIG: TreeStudioConfig = {
  trunk: {
    height: 5.2,
    radius: 0.42,
    taper: 0.7,
    baseFlare: 1.15,
    bend: 0.16,
    twist: 0.45,
    irregularity: 0.35,
    knots: 3,
    damage: 0.15,
  },
  roots: {
    enabled: true,
    primaryCount: 6,
    secondaryCount: 2,
    spread: 1.85,
    length: 1.4,
    thickness: 0.23,
    surfaceExposure: 0.52,
  },
  branches: {
    levels: 4,
    primaryCount: 6,
    branchDensity: 1.0,
    lengthScale: 1.0,
    thicknessRatio: 0.58,
    spreadAngle: 0.82,
    droop: 0.04,
    irregularity: 0.38,
    crownStart: 0.46,
    brokenChance: 0.08,
  },
  canopy: {
    shape: 'rounded',
    width: 1.05,
    height: 1.0,
    density: 1.0,
    irregularity: 0.32,
    gaps: 0.14,
  },
  leaves: {
    shape: 'oak_lobed',
    size: 1.05,
    density: 1.0,
    clusterSpread: 0.72,
    colorVariation: 0.42,
    innerShadow: 0.52,
  },
  bark: {
    color: '#6b533b',
    roughness: 0.94,
    fissureDepth: 1.35,
    irregularity: 0.4,
    woodDamage: 0.18,
    moss: 0.28,
    baseGradient: 0.45,
  },
  details: {
    mushrooms: false,
    groundPlants: false,
    extraRoots: false,
    fallenBranches: false,
    fallenLeaves: false,
    smallRocks: false,
  },
  lighting: {
    sunAzimuth: 40,
    sunElevation: 52,
    sunIntensity: 2.8,
    ambientIntensity: 1.3,
    exposure: 1.12,
  },
};

export const DEFAULT_SECTION_LOCKS: TreeSectionLocks = {
  trunk: false,
  roots: false,
  branches: false,
  canopy: false,
  leaves: false,
  bark: false,
  details: false,
  lighting: true,
};

export function cloneTreeStudioConfig(cfg: TreeStudioConfig): TreeStudioConfig {
  return {
    trunk: { ...cfg.trunk },
    roots: { ...cfg.roots },
    branches: { ...cfg.branches },
    canopy: { ...cfg.canopy },
    leaves: { ...cfg.leaves },
    bark: { ...cfg.bark },
    details: { ...cfg.details },
    lighting: { ...cfg.lighting },
  };
}

const CANOPY_SHAPE_LIST: CanopyShape[] = [
  'rounded',
  'wide',
  'tall',
  'irregular',
  'dense',
  'sparse',
  'drooping',
];

const LEAF_SHAPE_LIST: LeafShape[] = ['oak_lobed', 'broad', 'cluster'];

const BARK_PALETTE = ['#6b533b', '#56422f', '#786149', '#4c3e32', '#7e6a56', '#5e4b38'];

function randRange(r: () => number, min: number, max: number, step: number): number {
  const raw = min + r() * (max - min);
  return Number((Math.round(raw / step) * step).toFixed(2));
}

export function randomizeOakSection(
  cfg: TreeStudioConfig,
  section: TreeStudioSection,
  r: () => number,
): TreeStudioConfig {
  const next = cloneTreeStudioConfig(cfg);
  switch (section) {
    case 'trunk':
      next.trunk = {
        height: randRange(r, 3.6, 7.2, 0.1),
        radius: randRange(r, 0.28, 0.62, 0.01),
        taper: randRange(r, 0.5, 0.84, 0.02),
        baseFlare: randRange(r, 0.45, 1.75, 0.05),
        bend: randRange(r, 0.04, 0.42, 0.02),
        twist: randRange(r, 0.1, 1.65, 0.05),
        irregularity: randRange(r, 0.15, 0.78, 0.02),
        knots: Math.round(randRange(r, 0, 6, 1)),
        damage: randRange(r, 0, 0.55, 0.05),
      };
      break;
    case 'roots':
      next.roots = {
        enabled: true,
        primaryCount: Math.round(randRange(r, 4, 9, 1)),
        secondaryCount: Math.round(randRange(r, 0, 3, 1)),
        spread: randRange(r, 1.2, 2.7, 0.05),
        length: randRange(r, 0.9, 2.0, 0.05),
        thickness: randRange(r, 0.14, 0.32, 0.01),
        surfaceExposure: randRange(r, 0.25, 0.88, 0.02),
      };
      break;
    case 'branches':
      next.branches = {
        levels: Math.round(randRange(r, 3, 5, 1)),
        primaryCount: Math.round(randRange(r, 4, 8, 1)),
        branchDensity: randRange(r, 0.7, 1.35, 0.05),
        lengthScale: randRange(r, 0.75, 1.3, 0.05),
        thicknessRatio: randRange(r, 0.48, 0.68, 0.02),
        spreadAngle: randRange(r, 0.55, 1.12, 0.02),
        droop: randRange(r, -0.08, 0.28, 0.02),
        irregularity: randRange(r, 0.18, 0.72, 0.02),
        crownStart: randRange(r, 0.34, 0.6, 0.02),
        brokenChance: randRange(r, 0, 0.22, 0.01),
      };
      break;
    case 'canopy':
      next.canopy = {
        shape: CANOPY_SHAPE_LIST[Math.floor(r() * CANOPY_SHAPE_LIST.length)],
        width: randRange(r, 0.8, 1.4, 0.05),
        height: randRange(r, 0.8, 1.35, 0.05),
        density: randRange(r, 0.65, 1.35, 0.05),
        irregularity: randRange(r, 0.14, 0.72, 0.02),
        gaps: randRange(r, 0.04, 0.38, 0.02),
      };
      break;
    case 'leaves':
      next.leaves = {
        shape: LEAF_SHAPE_LIST[Math.floor(r() * LEAF_SHAPE_LIST.length)],
        size: randRange(r, 0.8, 1.35, 0.05),
        density: randRange(r, 0.65, 1.45, 0.05),
        clusterSpread: randRange(r, 0.4, 1.12, 0.04),
        colorVariation: randRange(r, 0.2, 0.75, 0.02),
        innerShadow: randRange(r, 0.25, 0.72, 0.02),
      };
      break;
    case 'bark':
      next.bark = {
        color: BARK_PALETTE[Math.floor(r() * BARK_PALETTE.length)],
        roughness: randRange(r, 0.75, 0.98, 0.01),
        fissureDepth: randRange(r, 0.75, 1.9, 0.05),
        irregularity: randRange(r, 0.2, 0.75, 0.02),
        woodDamage: randRange(r, 0.05, 0.55, 0.02),
        moss: randRange(r, 0.05, 0.72, 0.02),
        baseGradient: randRange(r, 0.2, 0.75, 0.02),
      };
      break;
    case 'details':
      next.details = {
        mushrooms: r() < 0.45,
        groundPlants: r() < 0.5,
        extraRoots: r() < 0.55,
        fallenBranches: r() < 0.5,
        fallenLeaves: r() < 0.65,
        smallRocks: r() < 0.45,
      };
      break;
    case 'lighting':
      next.lighting = {
        sunAzimuth: Math.round(randRange(r, 0, 358, 2)),
        sunElevation: Math.round(randRange(r, 22, 72, 1)),
        sunIntensity: randRange(r, 1.8, 3.8, 0.05),
        ambientIntensity: randRange(r, 0.85, 1.75, 0.05),
        exposure: randRange(r, 0.95, 1.3, 0.02),
      };
      break;
  }
  return next;
}

export function randomizeUnlockedOakSections(
  cfg: TreeStudioConfig,
  locks: TreeSectionLocks,
  r: () => number,
): TreeStudioConfig {
  let next = cloneTreeStudioConfig(cfg);
  const sections: TreeStudioSection[] = [
    'trunk',
    'roots',
    'branches',
    'canopy',
    'leaves',
    'bark',
    'details',
    'lighting',
  ];
  for (const sec of sections) {
    if (!locks[sec]) {
      next = randomizeOakSection(next, sec, r);
    }
  }
  return next;
}
