import type {
  BarrierStyleId,
  GroundTextureId,
  GroundTextureSettings,
  IslandBarrier,
  IslandConfig,
  IslandLayoutData,
  IslandOptimizationSettings,
  IslandPathPoint,
  IslandPlacement,
  IslandQualityProfile,
  IslandRoad,
  IslandShape,
  IslandWorkspaceState,
  RoadStyleId,
  SavedIslandEntry,
  SeasonId,
} from '../types/lab';
import { validatePresetJson } from './PresetStorage';

const LEGACY_ISLAND_STORAGE_KEY = 'env-asset-lab-v7-island-v1';
const WORKSPACE_STORAGE_KEY = 'env-asset-lab-v7-islands-workspace-v1';

const ALL_SHAPES: IslandShape[] = ['meadow', 'cove', 'plateau', 'archipelago', 'volcanic'];
const ALL_SEASONS: SeasonId[] = ['spring', 'summer', 'autumn', 'winter', 'undead'];
const SHAPES = new Set<IslandShape>(ALL_SHAPES);
const PROFILES = new Set<IslandQualityProfile>(['high', 'balanced', 'low-draw']);
const SEASONS = new Set<SeasonId>(ALL_SEASONS);
const ROAD_STYLES = new Set<RoadStyleId>(['dirt', 'cobble', 'stone', 'gravel', 'boardwalk']);
const BARRIER_STYLES = new Set<BarrierStyleId>([
  'wood_fence',
  'stone_wall',
  'palisade',
  'rope_post',
  'hedge',
  'iron_rail',
]);
const GROUND_SURFACES = new Set<GroundTextureId>([
  'auto',
  'grass',
  'soil',
  'sand',
  'rock',
  'cobble',
  'snow',
  'ash',
  'lava',
  'obsidian',
  'ice',
  'moss',
]);

export const DEFAULT_GROUND_TEXTURE_SETTINGS: GroundTextureSettings = {
  surface: 'auto',
  tileSize: 5.5,
  normalStrength: 1.15,
  roughness: 0.9,
};

export function sanitizeGroundSettings(raw: unknown): GroundTextureSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_GROUND_TEXTURE_SETTINGS };
  const obj = raw as Record<string, unknown>;
  const surface = GROUND_SURFACES.has(obj.surface as GroundTextureId)
    ? (obj.surface as GroundTextureId)
    : DEFAULT_GROUND_TEXTURE_SETTINGS.surface;
  const tileRaw = Number(obj.tileSize ?? DEFAULT_GROUND_TEXTURE_SETTINGS.tileSize);
  const normalRaw = Number(obj.normalStrength ?? DEFAULT_GROUND_TEXTURE_SETTINGS.normalStrength);
  const roughRaw = Number(obj.roughness ?? DEFAULT_GROUND_TEXTURE_SETTINGS.roughness);
  return {
    surface,
    tileSize: Number.isFinite(tileRaw) ? Math.min(16, Math.max(2, Number(tileRaw.toFixed(2)))) : 5.5,
    normalStrength: Number.isFinite(normalRaw) ? Math.min(2.2, Math.max(0, Number(normalRaw.toFixed(2)))) : 1.15,
    roughness: Number.isFinite(roughRaw) ? Math.min(1, Math.max(0.35, Number(roughRaw.toFixed(2)))) : 0.9,
  };
}

export const DEFAULT_ISLAND_CONFIG: IslandConfig = {
  seed: 4812,
  shape: 'meadow',
  radius: 38,
  season: 'summer',
  ground: { ...DEFAULT_GROUND_TEXTURE_SETTINGS },
};

export const DEFAULT_ISLAND_OPTIMIZATION: IslandOptimizationSettings = {
  qualityProfile: 'balanced',
  foliageShadows: false,
  cullDistance: 95,
};

const SHAPE_LABEL: Record<IslandShape, string> = {
  meadow: 'Meadow',
  cove: 'Cove',
  plateau: 'Plateau',
  archipelago: 'Archipelago',
  volcanic: 'Volcanic',
};

export function createRandomIslandEntry(indexHint = 1): SavedIslandEntry {
  const seed = 1000 + Math.floor(Math.random() * 89999);
  const shape = ALL_SHAPES[Math.floor(Math.random() * ALL_SHAPES.length)];
  const season = ALL_SEASONS[Math.floor(Math.random() * ALL_SEASONS.length)];
  const radius = Math.round((28 + Math.random() * 20) / 2) * 2;
  const now = new Date().toISOString();
  return {
    id: `isl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: `${SHAPE_LABEL[shape]} Isle #${indexHint}`,
    createdAt: now,
    updatedAt: now,
    config: { seed, shape, radius, season, ground: { ...DEFAULT_GROUND_TEXTURE_SETTINGS } },
    optimization: { ...DEFAULT_ISLAND_OPTIMIZATION },
    placements: [],
    roads: [],
    barriers: [],
  };
}

function sanitizePathPoints(raw: unknown): IslandPathPoint[] {
  if (!Array.isArray(raw)) return [];
  const pts: IslandPathPoint[] = [];
  for (const pt of raw) {
    if (!pt || typeof pt !== 'object') continue;
    const obj = pt as Record<string, unknown>;
    const x = Number(obj.x);
    const z = Number(obj.z);
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    pts.push({ x: Number(x.toFixed(3)), z: Number(z.toFixed(3)) });
  }
  return pts;
}

function sanitizeRoads(raw: unknown): IslandRoad[] {
  if (!Array.isArray(raw)) return [];
  const out: IslandRoad[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const points = sanitizePathPoints(r.points);
    if (points.length < 2) continue;
    const style = ROAD_STYLES.has(r.style as RoadStyleId) ? (r.style as RoadStyleId) : 'cobble';
    const wRaw = Number(r.width ?? 2.6);
    out.push({
      id: typeof r.id === 'string' && r.id ? r.id : `road-${Date.now()}-${i}`,
      name: typeof r.name === 'string' && r.name.trim() ? r.name.trim() : `Road #${i + 1}`,
      style,
      width: Number.isFinite(wRaw) ? Math.min(6.5, Math.max(1.0, Number(wRaw.toFixed(2)))) : 2.6,
      curbs: typeof r.curbs === 'boolean' ? r.curbs : true,
      points,
    });
  }
  return out;
}

function sanitizeBarriers(raw: unknown): IslandBarrier[] {
  if (!Array.isArray(raw)) return [];
  const out: IslandBarrier[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const b = item as Record<string, unknown>;
    const points = sanitizePathPoints(b.points);
    if (points.length < 2) continue;
    const style = BARRIER_STYLES.has(b.style as BarrierStyleId) ? (b.style as BarrierStyleId) : 'wood_fence';
    const hRaw = Number(b.height ?? 1.25);
    const sRaw = Number(b.spacing ?? 2.2);
    out.push({
      id: typeof b.id === 'string' && b.id ? b.id : `bar-${Date.now()}-${i}`,
      name: typeof b.name === 'string' && b.name.trim() ? b.name.trim() : `Barrier #${i + 1}`,
      style,
      height: Number.isFinite(hRaw) ? Math.min(3.5, Math.max(0.5, Number(hRaw.toFixed(2)))) : 1.25,
      spacing: Number.isFinite(sRaw) ? Math.min(5.0, Math.max(1.0, Number(sRaw.toFixed(2)))) : 2.2,
      closed: Boolean(b.closed),
      points,
    });
  }
  return out;
}

export function loadIslandWorkspace(): IslandWorkspaceState {
  try {
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<IslandWorkspaceState>;
      if (parsed && Array.isArray(parsed.islands) && parsed.islands.length > 0) {
        const validIslands = parsed.islands
          .map((entry, idx) => sanitizeIslandEntry(entry, idx + 1))
          .filter((x): x is SavedIslandEntry => Boolean(x));
        if (validIslands.length > 0) {
          const activeId = validIslands.some((i) => i.id === parsed.activeIslandId)
            ? (parsed.activeIslandId as string)
            : validIslands[0].id;
          return { activeIslandId: activeId, islands: validIslands };
        }
      }
    }

    // Migrate legacy single-island layout if present
    const legacyRaw = localStorage.getItem(LEGACY_ISLAND_STORAGE_KEY);
    if (legacyRaw) {
      const res = validateIslandLayoutJson(JSON.parse(legacyRaw));
      if (res.ok) {
        const now = new Date().toISOString();
        const migrated: SavedIslandEntry = {
          id: `isl-migrated-${res.layout.config.seed}`,
          name: `${SHAPE_LABEL[res.layout.config.shape]} Isle #1`,
          createdAt: now,
          updatedAt: now,
          config: res.layout.config,
          optimization: res.layout.optimization,
          placements: res.layout.placements,
        };
        return { activeIslandId: migrated.id, islands: [migrated] };
      }
    }
  } catch {
    // Fallback to fresh random island
  }

  const first = createRandomIslandEntry(1);
  return { activeIslandId: first.id, islands: [first] };
}

export function saveIslandWorkspace(state: IslandWorkspaceState): void {
  try {
    localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

function sanitizeIslandEntry(raw: unknown, fallbackNum: number): SavedIslandEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const validated = validateIslandLayoutJson(obj);
  if (!validated.ok) return null;
  const now = new Date().toISOString();
  return {
    id: typeof obj.id === 'string' && obj.id ? obj.id : `isl-${Date.now()}-${fallbackNum}`,
    name:
      typeof obj.name === 'string' && obj.name.trim()
        ? obj.name.trim()
        : `${SHAPE_LABEL[validated.layout.config.shape]} Isle #${fallbackNum}`,
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : now,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : now,
    config: validated.layout.config,
    optimization: validated.layout.optimization,
    placements: validated.layout.placements,
    roads: validated.layout.roads || [],
    barriers: validated.layout.barriers || [],
  };
}

export function validateIslandLayoutJson(
  raw: unknown,
): { ok: true; layout: IslandLayoutData } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid island layout JSON.' };
  }
  const obj = raw as Record<string, unknown>;
  const cfgRaw = (obj.config && typeof obj.config === 'object' ? obj.config : {}) as Record<string, unknown>;
  const optRaw = (obj.optimization && typeof obj.optimization === 'object' ? obj.optimization : {}) as Record<
    string,
    unknown
  >;

  const seed = Number.isFinite(Number(cfgRaw.seed)) ? Math.trunc(Number(cfgRaw.seed)) : DEFAULT_ISLAND_CONFIG.seed;
  const shape = SHAPES.has(cfgRaw.shape as IslandShape) ? (cfgRaw.shape as IslandShape) : DEFAULT_ISLAND_CONFIG.shape;
  const radiusRaw = Number(cfgRaw.radius ?? DEFAULT_ISLAND_CONFIG.radius);
  const radius = Number.isFinite(radiusRaw) ? Math.min(58, Math.max(22, radiusRaw)) : DEFAULT_ISLAND_CONFIG.radius;
  const season = SEASONS.has(cfgRaw.season as SeasonId) ? (cfgRaw.season as SeasonId) : DEFAULT_ISLAND_CONFIG.season;
  const ground = sanitizeGroundSettings(cfgRaw.ground);

  const qualityProfile = PROFILES.has(optRaw.qualityProfile as IslandQualityProfile)
    ? (optRaw.qualityProfile as IslandQualityProfile)
    : DEFAULT_ISLAND_OPTIMIZATION.qualityProfile;
  const foliageShadows =
    typeof optRaw.foliageShadows === 'boolean' ? optRaw.foliageShadows : DEFAULT_ISLAND_OPTIMIZATION.foliageShadows;
  const cullRaw = Number(optRaw.cullDistance ?? DEFAULT_ISLAND_OPTIMIZATION.cullDistance);
  const cullDistance = Number.isFinite(cullRaw) ? Math.min(180, Math.max(35, cullRaw)) : 95;

  const rawPlacements = Array.isArray(obj.placements) ? obj.placements : [];
  const placements: IslandPlacement[] = [];

  for (let i = 0; i < rawPlacements.length; i++) {
    const item = rawPlacements[i];
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    const presetCheck = validatePresetJson(p.preset);
    if (!presetCheck.ok) continue;

    const x = Number(p.x);
    const y = Number(p.y ?? 0);
    const z = Number(p.z);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;

    const rotationY = Number.isFinite(Number(p.rotationY)) ? Number(p.rotationY) : 0;
    const scaleRaw = Number(p.scale ?? 1);
    const scale = Number.isFinite(scaleRaw) ? Math.min(2.4, Math.max(0.35, scaleRaw)) : 1;

    placements.push({
      id: typeof p.id === 'string' && p.id ? p.id : `pl-${i}-${Math.trunc(x * 10)}`,
      presetId: typeof p.presetId === 'string' && p.presetId ? p.presetId : `imported-${i}`,
      presetName:
        typeof p.presetName === 'string' && p.presetName
          ? p.presetName
          : `${presetCheck.preset.type}-${presetCheck.preset.seed}`,
      preset: presetCheck.preset,
      x: Number(x.toFixed(3)),
      y: Number(y.toFixed(3)),
      z: Number(z.toFixed(3)),
      rotationY: Number(rotationY.toFixed(4)),
      scale: Number(scale.toFixed(3)),
    });
  }

  return {
    ok: true,
    layout: {
      format: 'environment-island-layout-v7',
      savedAt: typeof obj.savedAt === 'string' ? obj.savedAt : new Date().toISOString(),
      name: typeof obj.name === 'string' ? obj.name : undefined,
      config: { seed, shape, radius, season, ground },
      optimization: { qualityProfile, foliageShadows, cullDistance },
      placements,
      roads: sanitizeRoads(obj.roads),
      barriers: sanitizeBarriers(obj.barriers),
    },
  };
}
