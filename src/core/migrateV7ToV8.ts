import { validateIslandLayoutJson } from './IslandStorage';
import { createRng, createStableIdSequence } from './SeededRandom';
import {
  GENERATOR_VERSION,
  type GroundTextureSettings,
  type IslandBarrier,
  type IslandConfig,
  type IslandLayoutData,
  type IslandPathPoint,
  type IslandPlacement,
  type IslandRoad,
  type SavedIslandEntry,
} from '../types/lab';
import {
  WORLD_EDITOR_VERSION,
  WORLD_FORMAT_VERSION,
  WORLD_PROJECT_FORMAT,
  type BiomeDefinition,
  type BiomePresetId,
  type CoastStyleId,
  type IslandDefinition,
  type WorldPlacement,
  type WorldProject,
} from '../types/world';
import {
  WORLD_LAYER_IDS,
  createDefaultWorldLayers,
  getLayerIdForPlacement,
} from '../world/WorldLayers';

export interface V7MigrationOptions {
  projectId?: string;
  name?: string;
  cellSize?: number;
  chunkSize?: number;
}

export interface V7MigrationResult {
  project: WorldProject;
  warnings: string[];
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function makeCoastStyle(config: IslandConfig): CoastStyleId {
  if (config.shape === 'volcanic') return 'rock';
  if (config.shape === 'plateau') return 'cliff';
  if (config.ground?.surface === 'rock' || config.ground?.surface === 'ash') return 'rock';
  if (config.ground?.surface === 'sand') return 'sand';
  return 'mixed';
}

function makeBiomePreset(config: IslandConfig): BiomePresetId {
  if (config.shape === 'volcanic' || config.season === 'undead') return 'volcanic';
  if (config.shape === 'meadow' && config.ground?.surface === 'grass') return 'plains';
  if (config.ground?.surface === 'sand') return 'beach';
  return 'forest';
}

function buildPolygonBoundary(
  radius: number,
  seed: number,
  shape: IslandConfig['shape'],
  segments = 32,
): IslandPathPoint[] {
  const r = createRng(seed);
  const p1 = r() * Math.PI * 2;
  const p2 = r() * Math.PI * 2;
  const p3 = r() * Math.PI * 2;
  const coveAngle = r() * Math.PI * 2;

  const pts: IslandPathPoint[] = [];
  for (let i = 0; i < segments; i++) {
    const ang = (i / segments) * Math.PI * 2;
    let warp =
      1 +
      0.13 * Math.sin(ang * 2 + p1) +
      0.08 * Math.cos(ang * 3 + p2) +
      0.05 * Math.sin(ang * 5 + p3);
    if (shape === 'cove') {
      const diff = Math.atan2(Math.sin(ang - coveAngle), Math.cos(ang - coveAngle));
      const coveMask = Math.exp(-diff * diff * 2.2);
      warp *= Math.max(0.56, 1 - coveMask * 0.38);
    }
    const rad = radius * warp;
    pts.push({
      x: Number((Math.cos(ang) * rad).toFixed(3)),
      z: Number((Math.sin(ang) * rad).toFixed(3)),
    });
  }
  return pts;
}

function buildIslandsFromV7Config(
  config: IslandConfig,
  idSeq: ReturnType<typeof createStableIdSequence>,
): IslandDefinition[] {
  const coastStyle = makeCoastStyle(config);
  const r = createRng(config.seed);
  void r();
  const p2 = r() * Math.PI * 2;
  const p3 = r() * Math.PI * 2;
  void r();
  const coveAngle = r() * Math.PI * 2;

  if (config.shape === 'archipelago') {
    const islands: IslandDefinition[] = [];
    const mainR = config.radius * 0.62;
    const mainX = Number((Math.cos(coveAngle) * config.radius * 0.18).toFixed(3));
    const mainZ = Number((Math.sin(coveAngle) * config.radius * 0.18).toFixed(3));
    islands.push({
      id: idSeq.next('isl'),
      name: 'Archipelago Main Isle',
      layerId: WORLD_LAYER_IDS.ISLAND_BOUNDARIES,
      boundary: {
        type: 'polygon',
        points: buildPolygonBoundary(mainR, config.seed, 'meadow', 28),
      },
      transform: { x: mainX, z: mainZ, rotation: 0, scaleX: 1, scaleZ: 1 },
      seed: config.seed,
      coast: { beachWidth: 4.5, shoreWidth: 7.0, coastSlope: 0.45, coastStyle },
      enabled: true,
    });

    for (let i = 0; i < 3; i++) {
      const iAng = coveAngle + ((i + 1) * Math.PI * 2) / 3.35 + Math.sin(p2 + i) * 0.28;
      const distRing = config.radius * (0.64 + 0.18 * ((i % 2 === 0 ? 1 : -1) * Math.cos(p3 + i)));
      const ix = Number((Math.cos(iAng) * distRing).toFixed(3));
      const iz = Number((Math.sin(iAng) * distRing).toFixed(3));
      const ir = config.radius * (0.32 + (i % 2) * 0.06);
      islands.push({
        id: idSeq.next('isl'),
        name: `Archipelago Islet #${i + 1}`,
        layerId: WORLD_LAYER_IDS.ISLAND_BOUNDARIES,
        boundary: {
          type: 'polygon',
          points: buildPolygonBoundary(ir, config.seed + (i + 1) * 97, 'meadow', 20),
        },
        transform: { x: ix, z: iz, rotation: 0, scaleX: 1, scaleZ: 1 },
        seed: config.seed + (i + 1) * 97,
        coast: { beachWidth: 3.5, shoreWidth: 5.5, coastSlope: 0.45, coastStyle },
        enabled: true,
      });
    }
    return islands;
  }

  return [
    {
      id: idSeq.next('isl'),
      name: `V7 ${config.shape[0].toUpperCase()}${config.shape.slice(1)} Island`,
      layerId: WORLD_LAYER_IDS.ISLAND_BOUNDARIES,
      boundary: {
        type: 'polygon',
        points: buildPolygonBoundary(config.radius, config.seed, config.shape, 32),
      },
      transform: { x: 0, z: 0, rotation: 0, scaleX: 1, scaleZ: 1 },
      seed: config.seed,
      coast: { beachWidth: 5.0, shoreWidth: 8.0, coastSlope: 0.5, coastStyle },
      enabled: true,
    },
  ];
}

function mapPlacementToV8(p: IslandPlacement, primaryIslandId: string, biomeId: string): WorldPlacement {
  const clonedPreset = cloneJson(p.preset);
  const kind: WorldPlacement['kind'] = p.preset.type === 'glb' ? 'building' : 'nature';
  return {
    id: p.id,
    assetId: clonedPreset.type === 'glb' ? clonedPreset.customGlbId || p.presetId : p.presetId,
    presetId: p.presetId,
    presetName: p.presetName,
    preset: clonedPreset,
    islandId: primaryIslandId,
    biomeId,
    layerId: getLayerIdForPlacement(clonedPreset.type, kind),
    kind,
    position: { x: p.x, y: p.y, z: p.z },
    rotation: { x: 0, y: p.rotationY, z: 0 },
    scale: { x: p.scale, y: p.scale, z: p.scale },
    variantSeed: clonedPreset.seed,
    ...(kind === 'building' ? { footprintRadius: 3.5 } : {}),
  };
}

/**
 * Safely and non-destructively migrates a V7 IslandLayoutData object into a V8 WorldProject.
 * Never mutates or deletes the source V7 object.
 */
export function migrateV7LayoutToWorldProject(
  sourceLayout: IslandLayoutData,
  options?: V7MigrationOptions,
): V7MigrationResult {
  const warnings: string[] = [];

  // Re-validate defensively on a deep clone to guarantee input immutability & schema safety
  const rawClone = cloneJson(sourceLayout) as unknown as Record<string, unknown>;
  const knownTopKeys = new Set([
    'format',
    'savedAt',
    'name',
    'config',
    'optimization',
    'placements',
    'roads',
    'barriers',
    'id',
    'createdAt',
    'updatedAt',
  ]);
  for (const k of Object.keys(rawClone)) {
    if (!knownTopKeys.has(k)) {
      warnings.push(`Unsupported top-level field "${k}" in V7 payload was skipped during migration.`);
    }
  }

  const check = validateIslandLayoutJson(rawClone);
  const layout: IslandLayoutData = check.ok ? check.layout : cloneJson(sourceLayout);
  if (!check.ok) {
    warnings.push(`V7 validation fallback used: ${check.error}`);
  }

  const seed = layout.config.seed;
  const idSeq = createStableIdSequence(seed, 1);
  const islands = buildIslandsFromV7Config(layout.config, idSeq);
  const primaryIsland = islands[0];
  const biomeId = idSeq.next('bio');
  const projectId = options?.projectId || idSeq.next('world');
  const migratedAt = new Date().toISOString();

  const ground: GroundTextureSettings = layout.config.ground
    ? cloneJson(layout.config.ground)
    : { surface: 'auto', tileSize: 5.5, normalStrength: 1.15, roughness: 0.9 };

  const worldSpan = Math.max(120, Math.round(layout.config.radius * 3.2));
  const evenSpan = worldSpan % 2 === 0 ? worldSpan : worldSpan + 1;
  const cellSize = options?.cellSize ?? 1.0;
  const chunkSize = options?.chunkSize ?? 64;

  const glbMissingCount = layout.placements.filter(
    (p) => p.preset.type === 'glb' && !p.preset.customGlbId,
  ).length;
  if (glbMissingCount > 0) {
    warnings.push(`${glbMissingCount} GLB placement(s) are missing customGlbId and will render as fallback bounds.`);
  }

  const placements: WorldPlacement[] = layout.placements.map((p) =>
    mapPlacementToV8(p, primaryIsland.id, biomeId),
  );
  const roads: IslandRoad[] = cloneJson(layout.roads || []);
  const barriers: IslandBarrier[] = cloneJson(layout.barriers || []);

  const biomePreset = makeBiomePreset(layout.config);
  const defaultBiome: BiomeDefinition = {
    id: biomeId,
    name: `V7 ${biomePreset[0].toUpperCase()}${biomePreset.slice(1)} Zone`,
    preset: biomePreset,
    layerId: WORLD_LAYER_IDS.BIOMES,
    islandId: primaryIsland.id,
    boundary: cloneJson(primaryIsland.boundary.points),
    seed,
    blendWidth: 6.0,
    transitionNoise: 0.35,
    enabled: true,
    locked: false,
    surfaceRules: [
      {
        surface: ground.surface,
        minSlope: 0,
        maxSlope: 1.5,
        minHeight: -10,
        maxHeight: 50,
        weight: 1,
      },
    ],
    scatterRules: [],
  };

  if (layout.placements.length > 0 || roads.length > 0 || barriers.length > 0) {
    warnings.push(
      'V7 radial terrain profile preserved under v7Bridge.legacyConfig so existing placements, roads, and barriers stay aligned.',
    );
  }

  const project: WorldProject = {
    format: WORLD_PROJECT_FORMAT,
    formatVersion: WORLD_FORMAT_VERSION,
    editorVersion: WORLD_EDITOR_VERSION,
    generatorVersion: GENERATOR_VERSION,
    metadata: {
      id: projectId,
      name: options?.name?.trim() || layout.name?.trim() || `Migrated ${layout.config.shape} World`,
      createdAt: layout.savedAt || migratedAt,
      updatedAt: migratedAt,
      nextEntityCounter: idSeq.currentCount(),
    },
    settings: {
      width: evenSpan,
      length: evenSpan,
      seaLevel: 0,
      seed,
      units: 'world-units',
      terrainResolution: 'balanced',
      cellSize,
      chunkSize,
      season: layout.config.season,
      ground,
    },
    islands,
    terrain: {
      resolution: 'balanced',
      cellSize,
      chunkSize,
      chunks: [],
      sculptOperations: [],
      surfaceLayers: [
        {
          id: 'surface-v7-base',
          name: 'V7 Base Ground',
          surface: ground.surface,
          enabled: true,
          locked: false,
        },
      ],
    },
    water: {
      rivers: [],
      lakes: [],
      seaLevel: 0,
    },
    roads,
    barriers,
    biomes: [defaultBiome],
    placements,
    layers: createDefaultWorldLayers(),
    markers: [],
    v7Bridge: {
      sourceFormat: 'environment-island-layout-v7',
      migratedAt,
      legacyConfig: cloneJson(layout.config),
      optimization: cloneJson(layout.optimization),
      warnings: [...warnings],
    },
  };

  return { project, warnings };
}

export function migrateV7SavedIslandEntryToWorldProject(
  entry: SavedIslandEntry,
  options?: V7MigrationOptions,
): V7MigrationResult {
  const layout: IslandLayoutData = {
    format: 'environment-island-layout-v7',
    savedAt: entry.updatedAt || entry.createdAt,
    name: entry.name,
    config: entry.config,
    optimization: entry.optimization,
    placements: entry.placements,
    roads: entry.roads || [],
    barriers: entry.barriers || [],
  };
  return migrateV7LayoutToWorldProject(layout, {
    name: options?.name || entry.name,
    projectId: options?.projectId,
    cellSize: options?.cellSize,
    chunkSize: options?.chunkSize,
  });
}
