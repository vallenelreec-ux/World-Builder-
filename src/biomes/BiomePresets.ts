import type { GroundTextureId } from '../types/lab';
import type { BiomePresetId, ScatterRule, SurfaceRule } from '../types/world';

export type RgbTuple = readonly [number, number, number];

export interface BiomeSurfacePalette {
  lowColor: string;
  midColor: string;
  highColor: string;
  rockColor: string;
  shoreColor: string;
  foliageTint: string;
  lowRgb: RgbTuple;
  midRgb: RgbTuple;
  highRgb: RgbTuple;
  rockRgb: RgbTuple;
  shoreRgb: RgbTuple;
  /** Default ground surface hint for compatibility / fallback */
  groundSurfaceHint: Exclude<GroundTextureId, 'auto'>;
}

export interface BiomePresetSpec {
  id: BiomePresetId;
  label: string;
  description: string;
  swatch: string;
  defaultBlendWidth: number;
  defaultTransitionNoise: number;
  palette: BiomeSurfacePalette;
  defaultSurfaceRules: SurfaceRule[];
  defaultScatterRules: ScatterRule[];
}

export function hexToRgbTuple(hex: string): RgbTuple {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) / 255;
    const g = parseInt(clean[1] + clean[1], 16) / 255;
    const b = parseInt(clean[2] + clean[2], 16) / 255;
    return [r, g, b];
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b];
    }
  }
  return [0.45, 0.58, 0.36];
}

export const SURFACE_RULE_COLOR_MAP: Record<Exclude<GroundTextureId, 'auto'>, RgbTuple> = {
  grass: hexToRgbTuple('#5f8c47'),
  soil: hexToRgbTuple('#6f543b'),
  sand: hexToRgbTuple('#dcc58f'),
  rock: hexToRgbTuple('#737578'),
  cobble: hexToRgbTuple('#8b8a82'),
  snow: hexToRgbTuple('#e6eef4'),
  ash: hexToRgbTuple('#3e3b3e'),
  lava: hexToRgbTuple('#e85d22'),
  obsidian: hexToRgbTuple('#2b2833'),
  ice: hexToRgbTuple('#9fd6ee'),
  moss: hexToRgbTuple('#4f7c42'),
};

function makePalette(cfg: {
  lowColor: string;
  midColor: string;
  highColor: string;
  rockColor: string;
  shoreColor: string;
  foliageTint: string;
  groundSurfaceHint: Exclude<GroundTextureId, 'auto'>;
}): BiomeSurfacePalette {
  return {
    ...cfg,
    lowRgb: hexToRgbTuple(cfg.lowColor),
    midRgb: hexToRgbTuple(cfg.midColor),
    highRgb: hexToRgbTuple(cfg.highColor),
    rockRgb: hexToRgbTuple(cfg.rockColor),
    shoreRgb: hexToRgbTuple(cfg.shoreColor),
  };
}

export const BIOME_PRESETS: Record<BiomePresetId, BiomePresetSpec> = {
  forest: {
    id: 'forest',
    label: 'Forest',
    description: 'Deep fern moss, damp woodland humus, and mossy granite outcrops.',
    swatch: '#46743b',
    defaultBlendWidth: 10,
    defaultTransitionNoise: 0.38,
    palette: makePalette({
      lowColor: '#568042',
      midColor: '#416935',
      highColor: '#315229',
      rockColor: '#666b62',
      shoreColor: '#a69364',
      foliageTint: '#46743b',
      groundSurfaceHint: 'grass',
    }),
    defaultSurfaceRules: [
      { surface: 'grass', minSlope: 0, maxSlope: 0.36, minHeight: 0.2, maxHeight: 16, weight: 0.85 },
      { surface: 'soil', minSlope: 0.1, maxSlope: 0.45, minHeight: 0.4, maxHeight: 22, weight: 0.45 },
      { surface: 'rock', minSlope: 0.38, maxSlope: 1.0, minHeight: 0.5, maxHeight: 60, weight: 0.9 },
    ],
    defaultScatterRules: [
      { presetId: 'starter-oak', weight: 0.45, minSpacing: 4.5, minSlope: 0, maxSlope: 0.34, minHeight: 0.6, maxHeight: 18, minWaterDistance: 2.0 },
      { presetId: 'starter-pine', weight: 0.35, minSpacing: 3.8, minSlope: 0.05, maxSlope: 0.42, minHeight: 1.2, maxHeight: 28, minWaterDistance: 2.0 },
      { presetId: 'starter-fern', weight: 0.6, minSpacing: 1.4, minSlope: 0, maxSlope: 0.38, minHeight: 0.4, maxHeight: 12, minWaterDistance: 1.0 },
    ],
  },
  plains: {
    id: 'plains',
    label: 'Plains',
    description: 'Sunlit meadow grass, clover clearings, and gentle rolling slopes.',
    swatch: '#7ea850',
    defaultBlendWidth: 12,
    defaultTransitionNoise: 0.32,
    palette: makePalette({
      lowColor: '#81aa53',
      midColor: '#709948',
      highColor: '#8daf59',
      rockColor: '#7b786d',
      shoreColor: '#d3c090',
      foliageTint: '#7ea850',
      groundSurfaceHint: 'grass',
    }),
    defaultSurfaceRules: [
      { surface: 'grass', minSlope: 0, maxSlope: 0.4, minHeight: 0.3, maxHeight: 20, weight: 0.92 },
      { surface: 'rock', minSlope: 0.4, maxSlope: 1.0, minHeight: 0.5, maxHeight: 60, weight: 0.8 },
    ],
    defaultScatterRules: [
      { presetId: 'starter-meadow-grass', weight: 0.75, minSpacing: 1.2, minSlope: 0, maxSlope: 0.35, minHeight: 0.4, maxHeight: 14, minWaterDistance: 1.5 },
      { presetId: 'starter-daisy', weight: 0.5, minSpacing: 1.5, minSlope: 0, maxSlope: 0.3, minHeight: 0.4, maxHeight: 10, minWaterDistance: 1.5 },
      { presetId: 'starter-oak', weight: 0.16, minSpacing: 9.0, minSlope: 0, maxSlope: 0.25, minHeight: 0.8, maxHeight: 12, minWaterDistance: 3.0 },
    ],
  },
  volcanic: {
    id: 'volcanic',
    label: 'Volcanic',
    description: 'Scorched basalt ash, obsidian crags, and warm ochre mineral veins.',
    swatch: '#5a3b34',
    defaultBlendWidth: 11,
    defaultTransitionNoise: 0.46,
    palette: makePalette({
      lowColor: '#484140',
      midColor: '#363134',
      highColor: '#272428',
      rockColor: '#5c4239',
      shoreColor: '#564d47',
      foliageTint: '#6e4c3f',
      groundSurfaceHint: 'ash',
    }),
    defaultSurfaceRules: [
      { surface: 'ash', minSlope: 0, maxSlope: 0.45, minHeight: -2, maxHeight: 30, weight: 0.92 },
      { surface: 'rock', minSlope: 0.34, maxSlope: 1.0, minHeight: 0.2, maxHeight: 64, weight: 0.95 },
      { surface: 'lava', minSlope: 0, maxSlope: 0.25, minHeight: -1, maxHeight: 2.5, weight: 0.65 },
    ],
    defaultScatterRules: [
      { presetId: 'starter-boulder', weight: 0.72, minSpacing: 3.0, minSlope: 0, maxSlope: 0.65, minHeight: 0.2, maxHeight: 36, minWaterDistance: 1.0 },
      { presetId: 'starter-cliff-rock', weight: 0.45, minSpacing: 4.5, minSlope: 0.25, maxSlope: 0.85, minHeight: 1.5, maxHeight: 45, minWaterDistance: 1.0 },
    ],
  },
  alpine: {
    id: 'alpine',
    label: 'Alpine Snow',
    description: 'Snow-capped mountain ridges, glacial ice, and hardy pine slopes.',
    swatch: '#dbeaf4',
    defaultBlendWidth: 14,
    defaultTransitionNoise: 0.38,
    palette: makePalette({
      lowColor: '#6f856e',
      midColor: '#9fb4bd',
      highColor: '#eef5fb',
      rockColor: '#6d757d',
      shoreColor: '#98a6ad',
      foliageTint: '#4f7a5a',
      groundSurfaceHint: 'snow',
    }),
    defaultSurfaceRules: [
      { surface: 'snow', minSlope: 0, maxSlope: 0.5, minHeight: 2.5, maxHeight: 64, weight: 0.95 },
      { surface: 'rock', minSlope: 0.42, maxSlope: 1.0, minHeight: 0.5, maxHeight: 64, weight: 0.9 },
    ],
    defaultScatterRules: [
      { presetId: 'starter-pine', weight: 0.5, minSpacing: 6.5, minSlope: 0, maxSlope: 0.38, minHeight: 1.2, maxHeight: 18, minWaterDistance: 2.5 },
      { presetId: 'starter-boulder', weight: 0.55, minSpacing: 3.5, minSlope: 0.1, maxSlope: 0.65, minHeight: 1.0, maxHeight: 40, minWaterDistance: 1.5 },
    ],
  },
  farm: {
    id: 'farm',
    label: 'Farm',
    description: 'Rich tilled loam soil bordered by warm golden crop pastures.',
    swatch: '#9c7e47',
    defaultBlendWidth: 8,
    defaultTransitionNoise: 0.24,
    palette: makePalette({
      lowColor: '#7c5d3d',
      midColor: '#8e7346',
      highColor: '#a38d4b',
      rockColor: '#7a7265',
      shoreColor: '#bfa979',
      foliageTint: '#9c7e47',
      groundSurfaceHint: 'soil',
    }),
    defaultSurfaceRules: [
      { surface: 'soil', minSlope: 0, maxSlope: 0.25, minHeight: 0.3, maxHeight: 12, weight: 0.9 },
      { surface: 'grass', minSlope: 0.15, maxSlope: 0.45, minHeight: 0.3, maxHeight: 20, weight: 0.45 },
    ],
    defaultScatterRules: [
      { presetId: 'starter-meadow-grass', weight: 0.55, minSpacing: 1.6, minSlope: 0, maxSlope: 0.28, minHeight: 0.5, maxHeight: 10, minWaterDistance: 1.5 },
      { presetId: 'starter-bush', weight: 0.25, minSpacing: 4.0, minSlope: 0, maxSlope: 0.3, minHeight: 0.6, maxHeight: 12, minWaterDistance: 2.0 },
    ],
  },
  beach: {
    id: 'beach',
    label: 'Beach',
    description: 'Sun-warmed coastal dunes, pale shell sand, and salt-bleached rock.',
    swatch: '#dcc791',
    defaultBlendWidth: 10,
    defaultTransitionNoise: 0.3,
    palette: makePalette({
      lowColor: '#e0cc97',
      midColor: '#d7c28d',
      highColor: '#c8b482',
      rockColor: '#8b8374',
      shoreColor: '#ead9aa',
      foliageTint: '#c8be7c',
      groundSurfaceHint: 'sand',
    }),
    defaultSurfaceRules: [
      { surface: 'sand', minSlope: 0, maxSlope: 0.45, minHeight: -3, maxHeight: 14, weight: 0.95 },
      { surface: 'rock', minSlope: 0.42, maxSlope: 1.0, minHeight: 0.2, maxHeight: 40, weight: 0.78 },
    ],
    defaultScatterRules: [
      { presetId: 'starter-palm', weight: 0.48, minSpacing: 4.5, minSlope: 0, maxSlope: 0.26, minHeight: 0.35, maxHeight: 7, minWaterDistance: 1.5 },
      { presetId: 'starter-boulder', weight: 0.24, minSpacing: 4.0, minSlope: 0.1, maxSlope: 0.5, minHeight: -0.2, maxHeight: 10, minWaterDistance: 0.5 },
    ],
  },
  custom: {
    id: 'custom',
    label: 'Custom',
    description: 'Balanced sage-mineral surface ready for custom rules and blends.',
    swatch: '#658864',
    defaultBlendWidth: 10,
    defaultTransitionNoise: 0.35,
    palette: makePalette({
      lowColor: '#678a5d',
      midColor: '#587851',
      highColor: '#4c6848',
      rockColor: '#73767a',
      shoreColor: '#c3b58b',
      foliageTint: '#658864',
      groundSurfaceHint: 'grass',
    }),
    defaultSurfaceRules: [
      { surface: 'grass', minSlope: 0, maxSlope: 0.4, minHeight: 0.2, maxHeight: 20, weight: 0.75 },
      { surface: 'rock', minSlope: 0.38, maxSlope: 1.0, minHeight: 0.4, maxHeight: 60, weight: 0.8 },
    ],
    defaultScatterRules: [],
  },
};

export const BIOME_PRESET_LIST: BiomePresetSpec[] = [
  BIOME_PRESETS.forest,
  BIOME_PRESETS.plains,
  BIOME_PRESETS.volcanic,
  BIOME_PRESETS.farm,
  BIOME_PRESETS.beach,
  BIOME_PRESETS.custom,
];

export function getBiomePresetSpec(preset: BiomePresetId): BiomePresetSpec {
  return BIOME_PRESETS[preset] ?? BIOME_PRESETS.custom;
}

export function clonePresetSurfaceRules(preset: BiomePresetId): SurfaceRule[] {
  return getBiomePresetSpec(preset).defaultSurfaceRules.map((r) => ({ ...r }));
}

export function clonePresetScatterRules(preset: BiomePresetId): ScatterRule[] {
  return getBiomePresetSpec(preset).defaultScatterRules.map((r) => ({ ...r }));
}
