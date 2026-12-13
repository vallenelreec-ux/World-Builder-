import type { AssetType } from '../types/lab';
import type { WorldLayer, WorldLayerIndex } from '../types/world';

export const WORLD_LAYER_IDS = {
  WORLD_SETTINGS: 'layer-00-world-settings',
  ISLAND_BOUNDARIES: 'layer-01-island-boundaries',
  TERRAIN: 'layer-02-terrain',
  MOUNTAINS_SCULPT: 'layer-03-mountains-sculpt',
  WATER: 'layer-04-water',
  ROADS: 'layer-05-roads',
  BARRIERS: 'layer-06-barriers',
  BIOMES: 'layer-07-biomes',
  TREES_VEGETATION: 'layer-08-trees-vegetation',
  ROCKS: 'layer-09-rocks',
  BUILDINGS: 'layer-10-buildings',
  DECORATIONS: 'layer-11-decorations',
  GAMEPLAY_MARKERS: 'layer-12-gameplay-markers',
} as const;

const CANONICAL_LAYER_DEFS: ReadonlyArray<{
  index: WorldLayerIndex;
  id: string;
  name: string;
}> = [
  { index: 0, id: WORLD_LAYER_IDS.WORLD_SETTINGS, name: 'World Settings' },
  { index: 1, id: WORLD_LAYER_IDS.ISLAND_BOUNDARIES, name: 'Island Boundaries' },
  { index: 2, id: WORLD_LAYER_IDS.TERRAIN, name: 'Terrain' },
  { index: 3, id: WORLD_LAYER_IDS.MOUNTAINS_SCULPT, name: 'Mountains & Sculpt' },
  { index: 4, id: WORLD_LAYER_IDS.WATER, name: 'Water' },
  { index: 5, id: WORLD_LAYER_IDS.ROADS, name: 'Roads' },
  { index: 6, id: WORLD_LAYER_IDS.BARRIERS, name: 'Barriers' },
  { index: 7, id: WORLD_LAYER_IDS.BIOMES, name: 'Biomes' },
  { index: 8, id: WORLD_LAYER_IDS.TREES_VEGETATION, name: 'Trees & Vegetation' },
  { index: 9, id: WORLD_LAYER_IDS.ROCKS, name: 'Rocks' },
  { index: 10, id: WORLD_LAYER_IDS.BUILDINGS, name: 'Buildings' },
  { index: 11, id: WORLD_LAYER_IDS.DECORATIONS, name: 'Decorations' },
  { index: 12, id: WORLD_LAYER_IDS.GAMEPLAY_MARKERS, name: 'Gameplay Markers' },
];

export function createDefaultWorldLayers(): WorldLayer[] {
  return CANONICAL_LAYER_DEFS.map((def) => ({
    id: def.id,
    index: def.index,
    name: def.name,
    visible: true,
    locked: false,
    opacity: 1,
    exportable: true,
  }));
}

export function ensureWorldLayers(existing?: WorldLayer[]): WorldLayer[] {
  const byId = new Map<string, WorldLayer>();
  if (Array.isArray(existing)) {
    for (const l of existing) {
      if (l && typeof l.id === 'string') {
        byId.set(l.id, l);
      }
    }
  }

  return CANONICAL_LAYER_DEFS.map((def) => {
    const prev = byId.get(def.id);
    if (!prev) {
      return {
        id: def.id,
        index: def.index,
        name: def.name,
        visible: true,
        locked: false,
        opacity: 1,
        exportable: true,
      };
    }
    return {
      id: def.id,
      index: def.index,
      name: typeof prev.name === 'string' && prev.name.trim() ? prev.name.trim() : def.name,
      visible: typeof prev.visible === 'boolean' ? prev.visible : true,
      locked: typeof prev.locked === 'boolean' ? prev.locked : false,
      opacity:
        typeof prev.opacity === 'number' && Number.isFinite(prev.opacity)
          ? Math.min(1, Math.max(0.05, prev.opacity))
          : 1,
      exportable: typeof prev.exportable === 'boolean' ? prev.exportable : true,
    };
  });
}

export function getLayerIdForPlacement(assetType: AssetType, kind?: 'nature' | 'building' | 'prop'): string {
  if (kind === 'building' || assetType === 'glb') return WORLD_LAYER_IDS.BUILDINGS;
  if (kind === 'prop') return WORLD_LAYER_IDS.DECORATIONS;
  if (assetType === 'rock') return WORLD_LAYER_IDS.ROCKS;
  return WORLD_LAYER_IDS.TREES_VEGETATION;
}

export function isLayerLocked(layers: WorldLayer[], layerId: string): boolean {
  const found = layers.find((l) => l.id === layerId);
  return found ? found.locked : false;
}

export function isLayerVisible(layers: WorldLayer[], layerId: string): boolean {
  const found = layers.find((l) => l.id === layerId);
  return found ? found.visible : true;
}

export function updateWorldLayer(
  layers: WorldLayer[],
  layerId: string,
  patch: Partial<Pick<WorldLayer, 'name' | 'visible' | 'locked' | 'opacity' | 'exportable'>>,
): WorldLayer[] {
  return layers.map((layer) => {
    if (layer.id !== layerId) return layer;
    return {
      ...layer,
      ...(typeof patch.name === 'string' && patch.name.trim() ? { name: patch.name.trim().slice(0, 48) } : {}),
      ...(typeof patch.visible === 'boolean' ? { visible: patch.visible } : {}),
      ...(typeof patch.locked === 'boolean' ? { locked: patch.locked } : {}),
      ...(typeof patch.exportable === 'boolean' ? { exportable: patch.exportable } : {}),
      ...(typeof patch.opacity === 'number' && Number.isFinite(patch.opacity)
        ? { opacity: Math.min(1, Math.max(0.05, Number(patch.opacity.toFixed(2)))) }
        : {}),
    };
  });
}
