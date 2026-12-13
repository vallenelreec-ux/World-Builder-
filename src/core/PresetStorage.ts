import {
  GENERATOR_VERSION,
  type AssetPreset,
  type AssetType,
  type BushSpecies,
  type FlowerSpecies,
  type GrassSpecies,
  type PaletteId,
  type RockSpecies,
  type SavedPresetEntry,
  type SeasonId,
  type TreeSpecies,
  type VariantLocks,
} from '../types/lab';
import {
  DEFAULT_OAK_STUDIO_CONFIG,
  type CanopyShape,
  type LeafShape,
  type TreeStudioConfig,
} from '../types/treeStudio';

const STORAGE_KEY = 'env-asset-lab-v7-presets';

const ASSET_TYPES = new Set<AssetType>(['tree', 'bush', 'flower', 'grass', 'rock', 'glb']);
const TREE_SPECIES = new Set<TreeSpecies>(['generic', 'oak', 'pine', 'birch', 'palm', 'willow', 'dead']);
const BUSH_SPECIES = new Set<BushSpecies>(['dense', 'flowering', 'dry', 'fern', 'dead']);
const FLOWER_SPECIES = new Set<FlowerSpecies>(['daisy', 'lavender', 'bellflower', 'sunburst', 'dead']);
const GRASS_SPECIES = new Set<GrassSpecies>(['meadow', 'reed', 'sedge', 'savannah', 'dead']);
const ROCK_SPECIES = new Set<RockSpecies>(['boulder', 'cliff', 'cluster', 'monolith']);
const PALETTES = new Set<PaletteId>(['forest', 'spring', 'autumn', 'dry', 'fantasy', 'undead']);
const SEASONS = new Set<SeasonId>(['summer', 'spring', 'autumn', 'winter', 'undead']);
const CANOPY_SHAPES = new Set<CanopyShape>([
  'rounded',
  'wide',
  'tall',
  'irregular',
  'dense',
  'sparse',
  'drooping',
]);
const LEAF_SHAPES = new Set<LeafShape>(['oak_lobed', 'broad', 'cluster']);

function numClamp(v: unknown, fallback: number, min: number, max: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function boolVal(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

export function sanitizeTreeStudioConfig(raw: unknown): TreeStudioConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  const d = DEFAULT_OAK_STUDIO_CONFIG;
  const trunk = (o.trunk && typeof o.trunk === 'object' ? o.trunk : {}) as Record<string, unknown>;
  const roots = (o.roots && typeof o.roots === 'object' ? o.roots : {}) as Record<string, unknown>;
  const branches = (o.branches && typeof o.branches === 'object' ? o.branches : {}) as Record<string, unknown>;
  const canopy = (o.canopy && typeof o.canopy === 'object' ? o.canopy : {}) as Record<string, unknown>;
  const leaves = (o.leaves && typeof o.leaves === 'object' ? o.leaves : {}) as Record<string, unknown>;
  const bark = (o.bark && typeof o.bark === 'object' ? o.bark : {}) as Record<string, unknown>;
  const details = (o.details && typeof o.details === 'object' ? o.details : {}) as Record<string, unknown>;
  const lighting = (o.lighting && typeof o.lighting === 'object' ? o.lighting : {}) as Record<string, unknown>;

  const barkColor =
    typeof bark.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(bark.color) ? bark.color : d.bark.color;

  return {
    trunk: {
      height: numClamp(trunk.height, d.trunk.height, 2.5, 8.5),
      radius: numClamp(trunk.radius, d.trunk.radius, 0.18, 0.75),
      taper: numClamp(trunk.taper, d.trunk.taper, 0.35, 0.9),
      baseFlare: numClamp(trunk.baseFlare, d.trunk.baseFlare, 0, 2),
      bend: numClamp(trunk.bend, d.trunk.bend, 0, 0.6),
      twist: numClamp(trunk.twist, d.trunk.twist, 0, 2.5),
      irregularity: numClamp(trunk.irregularity, d.trunk.irregularity, 0, 1),
      knots: Math.round(numClamp(trunk.knots, d.trunk.knots, 0, 8)),
      damage: numClamp(trunk.damage, d.trunk.damage, 0, 1),
    },
    roots: {
      enabled: boolVal(roots.enabled, d.roots.enabled),
      primaryCount: Math.round(numClamp(roots.primaryCount, d.roots.primaryCount, 3, 10)),
      secondaryCount: Math.round(numClamp(roots.secondaryCount, d.roots.secondaryCount, 0, 3)),
      spread: numClamp(roots.spread, d.roots.spread, 0.8, 3.2),
      length: numClamp(roots.length, d.roots.length, 0.6, 2.4),
      thickness: numClamp(roots.thickness, d.roots.thickness, 0.08, 0.38),
      surfaceExposure: numClamp(roots.surfaceExposure, d.roots.surfaceExposure, 0.1, 1),
    },
    branches: {
      levels: Math.round(numClamp(branches.levels, d.branches.levels, 2, 5)),
      primaryCount: Math.round(numClamp(branches.primaryCount, d.branches.primaryCount, 3, 10)),
      branchDensity: numClamp(branches.branchDensity, d.branches.branchDensity, 0.5, 1.6),
      lengthScale: numClamp(branches.lengthScale, d.branches.lengthScale, 0.5, 1.5),
      thicknessRatio: numClamp(branches.thicknessRatio, d.branches.thicknessRatio, 0.4, 0.75),
      spreadAngle: numClamp(branches.spreadAngle, d.branches.spreadAngle, 0.3, 1.3),
      droop: numClamp(branches.droop, d.branches.droop, -0.2, 0.5),
      irregularity: numClamp(branches.irregularity, d.branches.irregularity, 0, 1),
      crownStart: numClamp(branches.crownStart, d.branches.crownStart, 0.25, 0.72),
      brokenChance: numClamp(branches.brokenChance, d.branches.brokenChance, 0, 0.35),
    },
    canopy: {
      shape: CANOPY_SHAPES.has(canopy.shape as CanopyShape) ? (canopy.shape as CanopyShape) : d.canopy.shape,
      width: numClamp(canopy.width, d.canopy.width, 0.6, 1.6),
      height: numClamp(canopy.height, d.canopy.height, 0.6, 1.6),
      density: numClamp(canopy.density, d.canopy.density, 0.4, 1.6),
      irregularity: numClamp(canopy.irregularity, d.canopy.irregularity, 0, 1),
      gaps: numClamp(canopy.gaps, d.canopy.gaps, 0, 0.6),
    },
    leaves: {
      shape: LEAF_SHAPES.has(leaves.shape as LeafShape) ? (leaves.shape as LeafShape) : d.leaves.shape,
      size: numClamp(leaves.size, d.leaves.size, 0.6, 1.6),
      density: numClamp(leaves.density, d.leaves.density, 0.4, 1.8),
      clusterSpread: numClamp(leaves.clusterSpread, d.leaves.clusterSpread, 0.2, 1.4),
      colorVariation: numClamp(leaves.colorVariation, d.leaves.colorVariation, 0, 1),
      innerShadow: numClamp(leaves.innerShadow, d.leaves.innerShadow, 0, 0.85),
    },
    bark: {
      color: barkColor,
      roughness: numClamp(bark.roughness, d.bark.roughness, 0.55, 1),
      fissureDepth: numClamp(bark.fissureDepth, d.bark.fissureDepth, 0.3, 2.2),
      irregularity: numClamp(bark.irregularity, d.bark.irregularity, 0, 1),
      woodDamage: numClamp(bark.woodDamage, d.bark.woodDamage, 0, 1),
      moss: numClamp(bark.moss, d.bark.moss, 0, 1),
      baseGradient: numClamp(bark.baseGradient, d.bark.baseGradient, 0, 1),
    },
    details: {
      mushrooms: boolVal(details.mushrooms, d.details.mushrooms),
      groundPlants: boolVal(details.groundPlants, d.details.groundPlants),
      extraRoots: boolVal(details.extraRoots, d.details.extraRoots),
      fallenBranches: boolVal(details.fallenBranches, d.details.fallenBranches),
      fallenLeaves: boolVal(details.fallenLeaves, d.details.fallenLeaves),
      smallRocks: boolVal(details.smallRocks, d.details.smallRocks),
    },
    lighting: {
      sunAzimuth: numClamp(lighting.sunAzimuth, d.lighting.sunAzimuth, 0, 360),
      sunElevation: numClamp(lighting.sunElevation, d.lighting.sunElevation, 12, 80),
      sunIntensity: numClamp(lighting.sunIntensity, d.lighting.sunIntensity, 1, 4.5),
      ambientIntensity: numClamp(lighting.ambientIntensity, d.lighting.ambientIntensity, 0.5, 2.2),
      exposure: numClamp(lighting.exposure, d.lighting.exposure, 0.75, 1.5),
    },
  };
}

export function createPresetPayload(input: {
  type: AssetType;
  species: TreeSpecies;
  bushSpecies?: BushSpecies;
  flowerSpecies?: FlowerSpecies;
  grassSpecies?: GrassSpecies;
  rockSpecies?: RockSpecies;
  customGlbId?: string;
  customGlbName?: string;
  customGlbScale?: number;
  seed: number;
  variantSeeds: number[];
  size: number;
  density: number;
  detail: 1 | 2 | 3;
  hueJitter: number;
  palette: PaletteId;
  season: SeasonId;
  locks: VariantLocks;
  treeStudio?: TreeStudioConfig;
}): AssetPreset {
  return {
    format: 'environment-asset-recipe-v7',
    generatorVersion: GENERATOR_VERSION,
    renderStrategy: input.type === 'glb' ? 'external-glb-asset' : 'merged-branch-geometry + instanced-foliage',
    type: input.type,
    species: input.species,
    ...(input.bushSpecies ? { bushSpecies: input.bushSpecies } : {}),
    ...(input.flowerSpecies ? { flowerSpecies: input.flowerSpecies } : {}),
    ...(input.grassSpecies ? { grassSpecies: input.grassSpecies } : {}),
    ...(input.rockSpecies ? { rockSpecies: input.rockSpecies } : {}),
    ...(input.customGlbId ? { customGlbId: input.customGlbId } : {}),
    ...(input.customGlbName ? { customGlbName: input.customGlbName } : {}),
    ...(typeof input.customGlbScale === 'number' ? { customGlbScale: input.customGlbScale } : {}),
    seed: Math.trunc(input.seed),
    variantSeeds: input.variantSeeds.map((s) => Math.trunc(s)),
    size: Number(input.size.toFixed(2)),
    density: Math.round(input.density),
    detail: input.detail,
    hueJitter: input.hueJitter,
    palette: input.palette,
    season: input.season,
    locks: { ...input.locks },
    ...(input.treeStudio ? { treeStudio: input.treeStudio } : {}),
    createdAt: new Date().toISOString(),
  };
}

export function validatePresetJson(raw: unknown): { ok: true; preset: AssetPreset } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid JSON structure: expected a preset object.' };
  }

  const obj = raw as Record<string, unknown>;
  const type = obj.type;
  if (typeof type !== 'string' || !ASSET_TYPES.has(type as AssetType)) {
    return { ok: false, error: 'Missing or unsupported asset "type".' };
  }

  const seed = Number(obj.seed);
  if (!Number.isFinite(seed)) {
    return { ok: false, error: 'Missing or invalid numeric "seed".' };
  }

  const size = Number(obj.size ?? 1);
  if (!Number.isFinite(size) || size < 0.25 || size > 4) {
    return { ok: false, error: 'Invalid "size" value (expected 0.5–2.0).' };
  }

  const density = Number(obj.density ?? 55);
  if (!Number.isFinite(density) || density < 10 || density > 150) {
    return { ok: false, error: 'Invalid "density" value (expected 15–100).' };
  }

  const rawDetail = Number(obj.detail ?? 2);
  const detail = (rawDetail === 1 || rawDetail === 2 || rawDetail === 3 ? rawDetail : 2) as 1 | 2 | 3;

  const species: TreeSpecies =
    typeof obj.species === 'string' && TREE_SPECIES.has(obj.species as TreeSpecies)
      ? (obj.species as TreeSpecies)
      : 'oak';

  const bushSpecies: BushSpecies =
    typeof obj.bushSpecies === 'string' && BUSH_SPECIES.has(obj.bushSpecies as BushSpecies)
      ? (obj.bushSpecies as BushSpecies)
      : 'dense';

  const flowerSpecies: FlowerSpecies =
    typeof obj.flowerSpecies === 'string' && FLOWER_SPECIES.has(obj.flowerSpecies as FlowerSpecies)
      ? (obj.flowerSpecies as FlowerSpecies)
      : 'daisy';

  const grassSpecies: GrassSpecies =
    typeof obj.grassSpecies === 'string' && GRASS_SPECIES.has(obj.grassSpecies as GrassSpecies)
      ? (obj.grassSpecies as GrassSpecies)
      : 'meadow';

  const rockSpecies: RockSpecies =
    typeof obj.rockSpecies === 'string' && ROCK_SPECIES.has(obj.rockSpecies as RockSpecies)
      ? (obj.rockSpecies as RockSpecies)
      : 'boulder';

  const palette: PaletteId =
    typeof obj.palette === 'string' && PALETTES.has(obj.palette as PaletteId)
      ? (obj.palette as PaletteId)
      : 'forest';

  const season: SeasonId =
    typeof obj.season === 'string' && SEASONS.has(obj.season as SeasonId)
      ? (obj.season as SeasonId)
      : 'summer';

  const hueJitter = Number.isFinite(Number(obj.hueJitter ?? obj.hj)) ? Number(obj.hueJitter ?? obj.hj) : 0;

  const variantSeeds = Array.isArray(obj.variantSeeds)
    ? obj.variantSeeds.map((n) => Math.trunc(Number(n))).filter((n) => Number.isFinite(n))
    : [Math.trunc(seed)];

  const locksObj = (obj.locks && typeof obj.locks === 'object' ? obj.locks : {}) as Record<string, unknown>;
  const locks: VariantLocks = {
    size: typeof locksObj.size === 'boolean' ? locksObj.size : true,
    density: typeof locksObj.density === 'boolean' ? locksObj.density : false,
    color: typeof locksObj.color === 'boolean' ? locksObj.color : false,
  };

  const treeStudio = sanitizeTreeStudioConfig(obj.treeStudio);
  const customGlbId = typeof obj.customGlbId === 'string' && obj.customGlbId ? obj.customGlbId : undefined;
  const customGlbName = typeof obj.customGlbName === 'string' && obj.customGlbName ? obj.customGlbName : undefined;
  const customGlbScale =
    typeof obj.customGlbScale === 'number' && Number.isFinite(obj.customGlbScale) && obj.customGlbScale > 0
      ? Number(obj.customGlbScale.toFixed(4))
      : undefined;

  return {
    ok: true,
    preset: {
      format: 'environment-asset-recipe-v7',
      generatorVersion: typeof obj.generatorVersion === 'string' ? obj.generatorVersion : GENERATOR_VERSION,
      renderStrategy: type === 'glb' ? 'external-glb-asset' : 'merged-branch-geometry + instanced-foliage',
      type: type as AssetType,
      species,
      bushSpecies,
      flowerSpecies,
      grassSpecies,
      rockSpecies,
      ...(customGlbId ? { customGlbId } : {}),
      ...(customGlbName ? { customGlbName } : {}),
      ...(customGlbScale ? { customGlbScale } : {}),
      seed: Math.trunc(seed),
      variantSeeds: variantSeeds.length ? variantSeeds : [Math.trunc(seed)],
      size: Math.min(2, Math.max(0.5, Number(size.toFixed(2)))),
      density: Math.min(100, Math.max(15, Math.round(density))),
      detail,
      hueJitter,
      palette,
      season,
      locks,
      ...(treeStudio ? { treeStudio } : {}),
      createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : undefined,
    },
  };
}

export function loadSavedPresets(): SavedPresetEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is SavedPresetEntry =>
        Boolean(entry && typeof entry.id === 'string' && typeof entry.name === 'string' && entry.preset),
    );
  } catch {
    return [];
  }
}

export function saveLocalPreset(name: string, preset: AssetPreset): SavedPresetEntry[] {
  const list = loadSavedPresets();
  const entry: SavedPresetEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: name.trim() || `${preset.type}-${preset.seed}`,
    savedAt: new Date().toISOString(),
    preset,
  };
  const next = [entry, ...list].slice(0, 40);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function deleteLocalPreset(id: string): SavedPresetEntry[] {
  const next = loadSavedPresets().filter((item) => item.id !== id);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function addStarterLibraryPresets(): SavedPresetEntry[] {
  const existing = loadSavedPresets();
  const starters: Array<{ name: string; preset: AssetPreset }> = [
    {
      name: 'Oak Hero #2407',
      preset: createPresetPayload({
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
    },
    {
      name: 'Coastal Palm #5109',
      preset: createPresetPayload({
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
    },
    {
      name: 'Flowering Bush #3318',
      preset: createPresetPayload({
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
    },
    {
      name: 'Lavender Spire #6184',
      preset: createPresetPayload({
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
    },
    {
      name: 'Tall Reed Grass #7741',
      preset: createPresetPayload({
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
    },
    {
      name: 'Dead Gnarled Tree #6601',
      preset: createPresetPayload({
        type: 'tree',
        species: 'dead',
        seed: 6601,
        variantSeeds: [6601],
        size: 1.0,
        density: 55,
        detail: 2,
        hueJitter: 0,
        palette: 'undead',
        season: 'undead',
        locks: { size: true, density: false, color: false },
      }),
    },
    {
      name: 'Mossy Boulder #8412',
      preset: createPresetPayload({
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
    },
  ];

  const created: SavedPresetEntry[] = starters.map((s, idx) => ({
    id: `starter-${Date.now()}-${idx}`,
    name: s.name,
    savedAt: new Date().toISOString(),
    preset: s.preset,
  }));

  const next = [...created, ...existing].slice(0, 40);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}
