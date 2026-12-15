import { getBiomePresetSpec } from '../../biomes/BiomePresets';
import type { SavedIslandEntry } from '../../types/lab';
import type { WorldProject } from '../../types/world';

export type SceneSelectionKind =
  | 'world-island'
  | 'biome'
  | 'river'
  | 'lake'
  | 'world-road'
  | 'world-barrier'
  | 'world-layer'
  | 'world-placement'
  | 'island'
  | 'island-placement'
  | 'island-road'
  | 'island-barrier';

export interface SceneSelection {
  kind: SceneSelectionKind;
  id: string;
}

export interface SceneRow {
  label: string;
  value: string;
}

export interface ResolvedSceneSelection {
  kind: SceneSelectionKind;
  id: string;
  typeLabel: string;
  title: string;
  rows: SceneRow[];
}

const TYPE_LABELS: Record<SceneSelectionKind, string> = {
  'world-island': 'World island',
  biome: 'Biome',
  river: 'River',
  lake: 'Lake',
  'world-road': 'World road',
  'world-barrier': 'World barrier',
  'world-layer': 'Layer',
  'world-placement': 'World object',
  island: 'Island project',
  'island-placement': 'Island object',
  'island-road': 'Island road',
  'island-barrier': 'Island barrier',
};

export const getSceneSelectionTypeLabel = (kind: SceneSelectionKind): string => TYPE_LABELS[kind];

const number = (value: number, digits = 2): string => {
  if (!Number.isFinite(value)) return '—';
  const fixed = value.toFixed(digits).replace(/\.?0+$/, '');
  return fixed === '-0' ? '0' : fixed;
};

const vector = (value: { x: number; y: number; z: number }, digits = 2): string =>
  `${number(value.x, digits)}, ${number(value.y, digits)}, ${number(value.z, digits)}`;

const layerName = (project: WorldProject, layerId?: string): string => {
  if (!layerId) return '—';
  return project.layers.find((layer) => layer.id === layerId)?.name ?? layerId;
};

const islandName = (project: WorldProject, islandId?: string): string => {
  if (!islandId) return '—';
  return project.islands.find((island) => island.id === islandId)?.name ?? islandId;
};

/**
 * Resolve a selection against the current real project data. Returns `null`
 * when the entity no longer exists (for example after undo/delete), which lets
 * the UI fall back to its explicit "No selection" state instead of showing
 * stale or invented properties.
 */
export const resolveSceneSelection = (
  selection: SceneSelection | null,
  project: WorldProject,
  island: SavedIslandEntry,
): ResolvedSceneSelection | null => {
  if (!selection) return null;
  const { kind, id } = selection;
  const typeLabel = TYPE_LABELS[kind];

  switch (kind) {
    case 'world-island': {
      const item = project.islands.find((entry) => entry.id === id);
      if (!item) return null;
      return {
        kind,
        id,
        typeLabel,
        title: item.name,
        rows: [
          { label: 'Layer', value: layerName(project, item.layerId) },
          { label: 'Enabled', value: item.enabled ? 'Yes' : 'No' },
          { label: 'Seed', value: String(item.seed) },
          { label: 'Position X / Z', value: `${number(item.transform.x)}, ${number(item.transform.z)}` },
          { label: 'Rotation', value: `${number(item.transform.rotation)}°` },
          { label: 'Scale X / Z', value: `${number(item.transform.scaleX)}, ${number(item.transform.scaleZ)}` },
          { label: 'Boundary', value: `${item.boundary.type} · ${item.boundary.points.length} pts` },
          { label: 'Coast style', value: item.coast.coastStyle },
          { label: 'Beach / shore', value: `${number(item.coast.beachWidth)} / ${number(item.coast.shoreWidth)}` },
          { label: 'Coast slope', value: number(item.coast.coastSlope) },
        ],
      };
    }

    case 'biome': {
      const item = project.biomes.find((entry) => entry.id === id);
      if (!item) return null;
      const presetLabel = getBiomePresetSpec(item.preset).label;
      return {
        kind,
        id,
        typeLabel,
        title: item.name,
        rows: [
          { label: 'Preset', value: `${presetLabel} (${item.preset})` },
          { label: 'Layer', value: layerName(project, item.layerId) },
          { label: 'Island', value: islandName(project, item.islandId) },
          { label: 'Enabled', value: item.enabled ? 'Yes' : 'No' },
          { label: 'Locked', value: item.locked ? 'Yes' : 'No' },
          { label: 'Blend width', value: number(item.blendWidth) },
          { label: 'Transition noise', value: number(item.transitionNoise) },
          { label: 'Seed', value: String(item.seed) },
          { label: 'Boundary', value: `${item.boundary.length} pts` },
        ],
      };
    }

    case 'river': {
      const item = project.water.rivers.find((entry) => entry.id === id);
      if (!item) return null;
      return {
        kind,
        id,
        typeLabel,
        title: item.name,
        rows: [
          { label: 'Layer', value: layerName(project, item.layerId) },
          { label: 'Island', value: islandName(project, item.islandId) },
          { label: 'Width', value: number(item.width) },
          { label: 'Depth', value: number(item.depth) },
          { label: 'Bank width', value: number(item.bankWidth) },
          { label: 'Carve terrain', value: item.carveTerrain ? 'Yes' : 'No' },
          { label: 'Water offset', value: number(item.waterLevelOffset) },
          { label: 'Path', value: `${item.points.length} pts` },
        ],
      };
    }

    case 'lake': {
      const item = project.water.lakes.find((entry) => entry.id === id);
      if (!item) return null;
      return {
        kind,
        id,
        typeLabel,
        title: item.name,
        rows: [
          { label: 'Kind', value: item.kind },
          { label: 'Layer', value: layerName(project, item.layerId) },
          { label: 'Island', value: islandName(project, item.islandId) },
          { label: 'Water level', value: number(item.waterLevel) },
          { label: 'Depth', value: number(item.depth) },
          { label: 'Bank width', value: number(item.bankWidth) },
          { label: 'Carve terrain', value: item.carveTerrain ? 'Yes' : 'No' },
          { label: 'Seed', value: String(item.seed) },
          { label: 'Boundary', value: `${item.boundary.length} pts` },
        ],
      };
    }

    case 'world-road': {
      const item = project.roads.find((entry) => entry.id === id);
      if (!item) return null;
      return {
        kind,
        id,
        typeLabel,
        title: item.name,
        rows: [
          { label: 'Style', value: item.style },
          { label: 'Width', value: number(item.width) },
          { label: 'Curbs', value: item.curbs ? 'Yes' : 'No' },
          { label: 'Path', value: `${item.points.length} pts` },
        ],
      };
    }

    case 'world-barrier': {
      const item = project.barriers.find((entry) => entry.id === id);
      if (!item) return null;
      return {
        kind,
        id,
        typeLabel,
        title: item.name,
        rows: [
          { label: 'Style', value: item.style },
          { label: 'Height', value: number(item.height) },
          { label: 'Spacing', value: number(item.spacing) },
          { label: 'Closed', value: item.closed ? 'Yes' : 'No' },
          { label: 'Path', value: `${item.points.length} pts` },
        ],
      };
    }

    case 'world-layer': {
      const item = project.layers.find((entry) => entry.id === id);
      if (!item) return null;
      return {
        kind,
        id,
        typeLabel,
        title: item.name,
        rows: [
          { label: 'Index', value: String(item.index) },
          { label: 'Visible', value: item.visible ? 'Yes' : 'No' },
          { label: 'Locked', value: item.locked ? 'Yes' : 'No' },
          { label: 'Opacity', value: number(item.opacity) },
          { label: 'Exportable', value: item.exportable ? 'Yes' : 'No' },
        ],
      };
    }

    case 'world-placement': {
      const item = project.placements.find((entry) => entry.id === id);
      if (!item) return null;
      return {
        kind,
        id,
        typeLabel,
        title: item.presetName || item.presetId,
        rows: [
          { label: 'Kind', value: item.kind },
          { label: 'Layer', value: layerName(project, item.layerId) },
          { label: 'Asset ID', value: item.assetId },
          { label: 'Position', value: vector(item.position) },
          { label: 'Rotation', value: vector(item.rotation) },
          { label: 'Scale', value: vector(item.scale) },
          { label: 'Island', value: islandName(project, item.islandId) },
          { label: 'Biome', value: item.biomeId ?? '—' },
          ...(item.variantSeed !== undefined ? [{ label: 'Variant seed', value: String(item.variantSeed) }] : []),
        ],
      };
    }

    case 'island': {
      const item = island.id === id ? island : null;
      if (!item) return null;
      return {
        kind,
        id,
        typeLabel,
        title: item.name,
        rows: [
          { label: 'Seed', value: String(item.config.seed) },
          { label: 'Radius', value: number(item.config.radius) },
          { label: 'Shape', value: item.config.shape },
          { label: 'Season', value: item.config.season },
          { label: 'Quality', value: item.optimization.qualityProfile },
          { label: 'Objects', value: String(item.placements.length) },
          { label: 'Roads', value: String(item.roads?.length ?? 0) },
          { label: 'Barriers', value: String(item.barriers?.length ?? 0) },
          { label: 'Updated', value: item.updatedAt },
        ],
      };
    }

    case 'island-placement': {
      const item = island.placements.find((entry) => entry.id === id);
      if (!item) return null;
      return {
        kind,
        id,
        typeLabel,
        title: item.presetName || item.presetId,
        rows: [
          { label: 'Preset type', value: item.preset.type },
          { label: 'Position', value: vector({ x: item.x, y: item.y, z: item.z }) },
          { label: 'Rotation Y', value: `${number(item.rotationY)}°` },
          { label: 'Scale', value: number(item.scale) },
          { label: 'Preset ID', value: item.presetId },
        ],
      };
    }

    case 'island-road': {
      const item = island.roads?.find((entry) => entry.id === id);
      if (!item) return null;
      return {
        kind,
        id,
        typeLabel,
        title: item.name,
        rows: [
          { label: 'Style', value: item.style },
          { label: 'Width', value: number(item.width) },
          { label: 'Curbs', value: item.curbs ? 'Yes' : 'No' },
          { label: 'Path', value: `${item.points.length} pts` },
        ],
      };
    }

    case 'island-barrier': {
      const item = island.barriers?.find((entry) => entry.id === id);
      if (!item) return null;
      return {
        kind,
        id,
        typeLabel,
        title: item.name,
        rows: [
          { label: 'Style', value: item.style },
          { label: 'Height', value: number(item.height) },
          { label: 'Spacing', value: number(item.spacing) },
          { label: 'Closed', value: item.closed ? 'Yes' : 'No' },
          { label: 'Path', value: `${item.points.length} pts` },
        ],
      };
    }
  }
};
