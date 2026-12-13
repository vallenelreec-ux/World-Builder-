import { createStableIdSequence } from '../core/SeededRandom';
import {
  WorldProjectStorage,
  defaultWorldProjectStorage,
  type StorageFaultHook,
} from '../core/WorldProjectStorage';
import { migrateV7LayoutToWorldProject, type V7MigrationOptions } from '../core/migrateV7ToV8';
import { GENERATOR_VERSION, type IslandBarrier, type IslandLayoutData, type IslandRoad } from '../types/lab';
import { duplicateBiome as duplicateBiomeData, mergeBiomes as mergeBiomesData, splitBiome as splitBiomeData } from '../biomes/BiomeEngine';
import {
  TERRAIN_RESOLUTION_CELL_SIZE,
  WORLD_EDITOR_VERSION,
  WORLD_FORMAT_VERSION,
  WORLD_PROJECT_FORMAT,
  type BiomeDefinition,
  type IslandDefinition,
  type LakeDefinition,
  type RiverDefinition,
  type TerrainResolution,
  type WorldLayer,
  type WorldPlacement,
  type WorldProject,
  type WorldProjectBinaryPayload,
  type WorldProjectSummary,
  type WorldSaveStatus,
} from '../types/world';
import { CommandHistory, type CommandHistorySnapshot, type WorldCommand } from './CommandHistory';
import { createDefaultWorldLayers, ensureWorldLayers, updateWorldLayer } from './WorldLayers';
import { applyResolutionPreservingDimensions } from './WorldPresets';

export interface CreateWorldProjectParams {
  name?: string;
  width?: number;
  length?: number;
  seaLevel?: number;
  seed?: number;
  terrainResolution?: TerrainResolution;
  chunkSize?: number;
  projectId?: string;
}

export function createEmptyWorldProject(params?: CreateWorldProjectParams): WorldProject {
  const seed = Math.trunc(params?.seed ?? 4812);
  const idSeq = createStableIdSequence(seed, 1);
  const now = new Date().toISOString();
  const resolution: TerrainResolution = params?.terrainResolution ?? 'balanced';
  const cellSize = TERRAIN_RESOLUTION_CELL_SIZE[resolution];
  const width = Math.max(32, Math.round(params?.width ?? 256));
  const length = Math.max(32, Math.round(params?.length ?? 256));
  const chunkSize = Math.max(16, Math.round(params?.chunkSize ?? 64));
  const seaLevel = Number.isFinite(params?.seaLevel) ? Number(params?.seaLevel) : 0;

  return {
    format: WORLD_PROJECT_FORMAT,
    formatVersion: WORLD_FORMAT_VERSION,
    editorVersion: WORLD_EDITOR_VERSION,
    generatorVersion: GENERATOR_VERSION,
    metadata: {
      id: params?.projectId || idSeq.next('world'),
      name: params?.name?.trim() || 'Untitled World',
      createdAt: now,
      updatedAt: now,
      nextEntityCounter: idSeq.currentCount(),
    },
    settings: {
      width,
      length,
      seaLevel,
      seed,
      units: 'world-units',
      terrainResolution: resolution,
      cellSize,
      chunkSize,
      season: 'summer',
      ground: {
        surface: 'auto',
        tileSize: 5.5,
        normalStrength: 1.15,
        roughness: 0.9,
      },
    },
    islands: [],
    terrain: {
      resolution,
      cellSize,
      chunkSize,
      chunks: [],
      sculptOperations: [],
      surfaceLayers: [
        {
          id: 'surface-default-ground',
          name: 'Default Ground',
          surface: 'auto',
          enabled: true,
          locked: false,
        },
      ],
    },
    water: {
      rivers: [],
      lakes: [],
      seaLevel,
    },
    roads: [],
    barriers: [],
    biomes: [],
    placements: [],
    layers: createDefaultWorldLayers(),
    markers: [],
  };
}

export class WorldStore {
  private project: WorldProject;
  private chunkBuffers: Record<string, ArrayBuffer> = {};
  public readonly history: CommandHistory;
  private storage: WorldProjectStorage;
  private dirty = false;
  private saveStatus: WorldSaveStatus = {
    state: 'idle',
    lastSavedAt: null,
    lastAutosaveAt: null,
    errorMessage: null,
  };
  private listeners = new Set<() => void>();
  private autosaveEnabled = true;

  constructor(options?: {
    initialProject?: WorldProject;
    storage?: WorldProjectStorage;
    history?: CommandHistory;
    autosaveEnabled?: boolean;
  }) {
    this.project = options?.initialProject ? { ...options.initialProject } : createEmptyWorldProject();
    this.project.layers = ensureWorldLayers(this.project.layers);
    this.storage = options?.storage ?? defaultWorldProjectStorage;
    this.history = options?.history ?? new CommandHistory(120);
    this.autosaveEnabled = options?.autosaveEnabled ?? true;
    this.history.subscribe(() => this.emit());
  }

  getProject(): WorldProject {
    return this.project;
  }

  getChunkBuffers(): Readonly<Record<string, ArrayBuffer>> {
    return this.chunkBuffers;
  }

  getChunkFloat32(chunkKey: string): Float32Array | null {
    const buf = this.chunkBuffers[chunkKey];
    if (!buf) return null;
    return new Float32Array(buf);
  }

  setChunkFloat32(chunkKey: string, data: Float32Array, meta: { cx: number; cz: number; cols: number; rows: number; revision?: number }): void {
    const copy = new Float32Array(data.length);
    copy.set(data);
    this.chunkBuffers[chunkKey] = copy.buffer;

    const existingIdx = this.project.terrain.chunks.findIndex((c) => c.key === chunkKey);
    const nextDoc = {
      key: chunkKey,
      cx: meta.cx,
      cz: meta.cz,
      gridCols: meta.cols,
      gridRows: meta.rows,
      byteLength: copy.byteLength,
      revision: meta.revision ?? (existingIdx >= 0 ? this.project.terrain.chunks[existingIdx].revision + 1 : 1),
    };
    if (existingIdx >= 0) {
      this.project.terrain.chunks[existingIdx] = nextDoc;
    } else {
      this.project.terrain.chunks.push(nextDoc);
    }
    this.touchDirty();
  }

  syncTerrainChunkBuffers(
    buffers: Readonly<Record<string, ArrayBuffer>>,
    docs: WorldProject['terrain']['chunks'],
    markDirty = false,
  ): void {
    const nextBuffers: Record<string, ArrayBuffer> = {};
    for (const [key, buf] of Object.entries(buffers)) {
      nextBuffers[key] = buf.slice(0);
    }
    this.chunkBuffers = nextBuffers;
    this.project = {
      ...this.project,
      terrain: {
        ...this.project.terrain,
        chunks: docs.map((d) => ({ ...d })),
      },
    };
    if (markDirty) {
      this.touchDirty();
    }
  }

  isDirty(): boolean {
    return this.dirty;
  }

  getSaveStatus(): WorldSaveStatus {
    return { ...this.saveStatus };
  }

  getHistorySnapshot(): CommandHistorySnapshot {
    return this.history.getSnapshot();
  }

  allocateStableId(prefix: string): string {
    const seq = createStableIdSequence(this.project.settings.seed, this.project.metadata.nextEntityCounter);
    const id = seq.next(prefix);
    this.project.metadata.nextEntityCounter = seq.currentCount();
    return id;
  }

  executeCommand(command: WorldCommand): void {
    this.history.execute(command);
    this.touchDirty();
  }

  pushExecutedCommand(command: WorldCommand): void {
    this.history.pushExecuted(command);
    this.touchDirty();
  }

  undo(): WorldCommand | null {
    const cmd = this.history.undo();
    if (cmd) this.touchDirty();
    return cmd;
  }

  redo(): WorldCommand | null {
    const cmd = this.history.redo();
    if (cmd) this.touchDirty();
    return cmd;
  }

  replaceProjectFromCommand(next: WorldProject): void {
    this.project = next;
  }

  setLayerState(
    layerId: string,
    patch: Partial<Pick<WorldLayer, 'name' | 'visible' | 'locked' | 'opacity' | 'exportable'>>,
  ): void {
    const before = this.project.layers.map((l) => ({ ...l }));
    const after = updateWorldLayer(before, layerId, patch);
    const cmd: WorldCommand = {
      type: 'layer-update',
      label: `Update layer ${layerId}`,
      execute: () => {
        this.project = { ...this.project, layers: after.map((l) => ({ ...l })) };
      },
      undo: () => {
        this.project = { ...this.project, layers: before.map((l) => ({ ...l })) };
      },
      redo: () => {
        this.project = { ...this.project, layers: after.map((l) => ({ ...l })) };
      },
    };
    this.executeCommand(cmd);
  }

  updateTerrainResolution(nextResolution: TerrainResolution, nextChunkSize?: number): void {
    const beforeSettings = { ...this.project.settings, ground: { ...this.project.settings.ground } };
    const beforeTerrainMeta = {
      resolution: this.project.terrain.resolution,
      cellSize: this.project.terrain.cellSize,
      chunkSize: this.project.terrain.chunkSize,
    };
    const afterSettings = applyResolutionPreservingDimensions(beforeSettings, nextResolution, nextChunkSize);
    const applyState = (settings: typeof beforeSettings, terrainMeta: typeof beforeTerrainMeta) => {
      this.project = {
        ...this.project,
        settings: { ...settings, ground: { ...settings.ground } },
        terrain: {
          ...this.project.terrain,
          resolution: terrainMeta.resolution,
          cellSize: terrainMeta.cellSize,
          chunkSize: terrainMeta.chunkSize,
        },
      };
    };
    const afterTerrainMeta = {
      resolution: afterSettings.terrainResolution,
      cellSize: afterSettings.cellSize,
      chunkSize: afterSettings.chunkSize,
    };
    this.executeCommand({
      type: 'world-resolution-update',
      label: `Set resolution ${nextResolution}`,
      execute: () => applyState(afterSettings, afterTerrainMeta),
      undo: () => applyState(beforeSettings, beforeTerrainMeta),
      redo: () => applyState(afterSettings, afterTerrainMeta),
    });
  }

  updateGroundSettings(nextGround: WorldProject['settings']['ground']): void {
    const beforeGround = { ...this.project.settings.ground };
    const afterGround = { ...nextGround };
    const applyGround = (ground: typeof beforeGround) => {
      this.project = {
        ...this.project,
        settings: {
          ...this.project.settings,
          ground: { ...ground },
        },
      };
    };
    this.executeCommand({
      type: 'world-ground-update',
      label: `Set floor surface ${afterGround.surface}`,
      execute: () => applyGround(afterGround),
      undo: () => applyGround(beforeGround),
      redo: () => applyGround(afterGround),
    });
  }

  replaceIslands(nextIslands: readonly IslandDefinition[], label = 'Update islands'): void {
    const before = JSON.parse(JSON.stringify(this.project.islands)) as IslandDefinition[];
    const after = JSON.parse(JSON.stringify(nextIslands)) as IslandDefinition[];
    this.executeCommand({
      type: 'islands-replace',
      label,
      execute: () => {
        this.project = {
          ...this.project,
          islands: JSON.parse(JSON.stringify(after)) as IslandDefinition[],
        };
      },
      undo: () => {
        this.project = {
          ...this.project,
          islands: JSON.parse(JSON.stringify(before)) as IslandDefinition[],
        };
      },
      redo: () => {
        this.project = {
          ...this.project,
          islands: JSON.parse(JSON.stringify(after)) as IslandDefinition[],
        };
      },
    });
  }

  addIsland(island: IslandDefinition): void {
    const cloned = JSON.parse(JSON.stringify(island)) as IslandDefinition;
    this.replaceIslands([...this.project.islands, cloned], `Add island ${cloned.name}`);
  }

  updateIsland(
    islandId: string,
    updater: (prev: IslandDefinition) => IslandDefinition,
    label = 'Edit island',
  ): void {
    const idx = this.project.islands.findIndex((i) => i.id === islandId);
    if (idx < 0) return;
    const prevCopy = JSON.parse(JSON.stringify(this.project.islands[idx])) as IslandDefinition;
    const nextIsland = updater(prevCopy);
    const nextAll = this.project.islands.map((item, i) => (i === idx ? nextIsland : item));
    this.replaceIslands(nextAll, label);
  }

  deleteIsland(islandId: string): void {
    const target = this.project.islands.find((i) => i.id === islandId);
    if (!target) return;
    this.replaceIslands(
      this.project.islands.filter((i) => i.id !== islandId),
      `Delete island ${target.name}`,
    );
  }

  replaceWater(
    nextRivers: readonly RiverDefinition[],
    nextLakes: readonly LakeDefinition[],
    label = 'Update water features',
  ): void {
    const beforeRivers = JSON.parse(JSON.stringify(this.project.water.rivers)) as RiverDefinition[];
    const beforeLakes = JSON.parse(JSON.stringify(this.project.water.lakes)) as LakeDefinition[];
    const afterRivers = JSON.parse(JSON.stringify(nextRivers)) as RiverDefinition[];
    const afterLakes = JSON.parse(JSON.stringify(nextLakes)) as LakeDefinition[];
    this.executeCommand({
      type: 'water-replace',
      label,
      execute: () => {
        this.project = {
          ...this.project,
          water: {
            ...this.project.water,
            rivers: JSON.parse(JSON.stringify(afterRivers)) as RiverDefinition[],
            lakes: JSON.parse(JSON.stringify(afterLakes)) as LakeDefinition[],
          },
        };
      },
      undo: () => {
        this.project = {
          ...this.project,
          water: {
            ...this.project.water,
            rivers: JSON.parse(JSON.stringify(beforeRivers)) as RiverDefinition[],
            lakes: JSON.parse(JSON.stringify(beforeLakes)) as LakeDefinition[],
          },
        };
      },
      redo: () => {
        this.project = {
          ...this.project,
          water: {
            ...this.project.water,
            rivers: JSON.parse(JSON.stringify(afterRivers)) as RiverDefinition[],
            lakes: JSON.parse(JSON.stringify(afterLakes)) as LakeDefinition[],
          },
        };
      },
    });
  }

  addRiver(river: RiverDefinition): void {
    const cloned = JSON.parse(JSON.stringify(river)) as RiverDefinition;
    this.replaceWater(
      [...this.project.water.rivers, cloned],
      this.project.water.lakes,
      `Add river ${cloned.name}`,
    );
  }

  updateRiver(
    riverId: string,
    updater: (prev: RiverDefinition) => RiverDefinition,
    label = 'Edit river',
  ): void {
    const idx = this.project.water.rivers.findIndex((r) => r.id === riverId);
    if (idx < 0) return;
    const prevCopy = JSON.parse(JSON.stringify(this.project.water.rivers[idx])) as RiverDefinition;
    const nextRiver = updater(prevCopy);
    const nextAll = this.project.water.rivers.map((item, i) => (i === idx ? nextRiver : item));
    this.replaceWater(nextAll, this.project.water.lakes, label);
  }

  deleteRiver(riverId: string): void {
    const target = this.project.water.rivers.find((r) => r.id === riverId);
    if (!target) return;
    this.replaceWater(
      this.project.water.rivers.filter((r) => r.id !== riverId),
      this.project.water.lakes,
      `Delete river ${target.name}`,
    );
  }

  addLake(lake: LakeDefinition): void {
    const cloned = JSON.parse(JSON.stringify(lake)) as LakeDefinition;
    this.replaceWater(
      this.project.water.rivers,
      [...this.project.water.lakes, cloned],
      `Add lake ${cloned.name}`,
    );
  }

  updateLake(
    lakeId: string,
    updater: (prev: LakeDefinition) => LakeDefinition,
    label = 'Edit lake',
  ): void {
    const idx = this.project.water.lakes.findIndex((l) => l.id === lakeId);
    if (idx < 0) return;
    const prevCopy = JSON.parse(JSON.stringify(this.project.water.lakes[idx])) as LakeDefinition;
    const nextLake = updater(prevCopy);
    const nextAll = this.project.water.lakes.map((item, i) => (i === idx ? nextLake : item));
    this.replaceWater(this.project.water.rivers, nextAll, label);
  }

  deleteLake(lakeId: string): void {
    const target = this.project.water.lakes.find((l) => l.id === lakeId);
    if (!target) return;
    this.replaceWater(
      this.project.water.rivers,
      this.project.water.lakes.filter((l) => l.id !== lakeId),
      `Delete lake ${target.name}`,
    );
  }

  replaceInfrastructure(
    nextRoads: readonly IslandRoad[],
    nextBarriers: readonly IslandBarrier[],
    label = 'Update roads & barriers',
  ): void {
    const beforeRoads = JSON.parse(JSON.stringify(this.project.roads)) as IslandRoad[];
    const beforeBarriers = JSON.parse(JSON.stringify(this.project.barriers)) as IslandBarrier[];
    const afterRoads = JSON.parse(JSON.stringify(nextRoads)) as IslandRoad[];
    const afterBarriers = JSON.parse(JSON.stringify(nextBarriers)) as IslandBarrier[];
    this.executeCommand({
      type: 'infra-replace',
      label,
      execute: () => {
        this.project = {
          ...this.project,
          roads: JSON.parse(JSON.stringify(afterRoads)) as IslandRoad[],
          barriers: JSON.parse(JSON.stringify(afterBarriers)) as IslandBarrier[],
        };
      },
      undo: () => {
        this.project = {
          ...this.project,
          roads: JSON.parse(JSON.stringify(beforeRoads)) as IslandRoad[],
          barriers: JSON.parse(JSON.stringify(beforeBarriers)) as IslandBarrier[],
        };
      },
      redo: () => {
        this.project = {
          ...this.project,
          roads: JSON.parse(JSON.stringify(afterRoads)) as IslandRoad[],
          barriers: JSON.parse(JSON.stringify(afterBarriers)) as IslandBarrier[],
        };
      },
    });
  }

  addRoad(road: IslandRoad): void {
    const cloned = JSON.parse(JSON.stringify(road)) as IslandRoad;
    this.replaceInfrastructure(
      [...this.project.roads, cloned],
      this.project.barriers,
      `Add road ${cloned.name}`,
    );
  }

  updateRoad(
    roadId: string,
    updater: (prev: IslandRoad) => IslandRoad,
    label = 'Edit road',
  ): void {
    const idx = this.project.roads.findIndex((r) => r.id === roadId);
    if (idx < 0) return;
    const prevCopy = JSON.parse(JSON.stringify(this.project.roads[idx])) as IslandRoad;
    const nextRoad = updater(prevCopy);
    const nextAll = this.project.roads.map((item, i) => (i === idx ? nextRoad : item));
    this.replaceInfrastructure(nextAll, this.project.barriers, label);
  }

  deleteRoad(roadId: string): void {
    const target = this.project.roads.find((r) => r.id === roadId);
    if (!target) return;
    this.replaceInfrastructure(
      this.project.roads.filter((r) => r.id !== roadId),
      this.project.barriers,
      `Delete road ${target.name}`,
    );
  }

  addBarrier(barrier: IslandBarrier): void {
    const cloned = JSON.parse(JSON.stringify(barrier)) as IslandBarrier;
    this.replaceInfrastructure(
      this.project.roads,
      [...this.project.barriers, cloned],
      `Add barrier ${cloned.name}`,
    );
  }

  updateBarrier(
    barrierId: string,
    updater: (prev: IslandBarrier) => IslandBarrier,
    label = 'Edit barrier',
  ): void {
    const idx = this.project.barriers.findIndex((b) => b.id === barrierId);
    if (idx < 0) return;
    const prevCopy = JSON.parse(JSON.stringify(this.project.barriers[idx])) as IslandBarrier;
    const nextBarrier = updater(prevCopy);
    const nextAll = this.project.barriers.map((item, i) => (i === idx ? nextBarrier : item));
    this.replaceInfrastructure(this.project.roads, nextAll, label);
  }

  deleteBarrier(barrierId: string): void {
    const target = this.project.barriers.find((b) => b.id === barrierId);
    if (!target) return;
    this.replaceInfrastructure(
      this.project.roads,
      this.project.barriers.filter((b) => b.id !== barrierId),
      `Delete barrier ${target.name}`,
    );
  }

  replaceBiomes(nextBiomes: readonly BiomeDefinition[], label = 'Update biomes'): void {
    const before = JSON.parse(JSON.stringify(this.project.biomes)) as BiomeDefinition[];
    const after = JSON.parse(JSON.stringify(nextBiomes)) as BiomeDefinition[];
    this.executeCommand({
      type: 'biome-replace',
      label,
      execute: () => {
        this.project = {
          ...this.project,
          biomes: JSON.parse(JSON.stringify(after)) as BiomeDefinition[],
        };
      },
      undo: () => {
        this.project = {
          ...this.project,
          biomes: JSON.parse(JSON.stringify(before)) as BiomeDefinition[],
        };
      },
      redo: () => {
        this.project = {
          ...this.project,
          biomes: JSON.parse(JSON.stringify(after)) as BiomeDefinition[],
        };
      },
    });
  }

  addBiome(biome: BiomeDefinition): void {
    const cloned = JSON.parse(JSON.stringify(biome)) as BiomeDefinition;
    this.replaceBiomes([...this.project.biomes, cloned], `Add biome ${cloned.name}`);
  }

  updateBiome(
    biomeId: string,
    updater: (prev: BiomeDefinition) => BiomeDefinition,
    label = 'Edit biome',
  ): void {
    const idx = this.project.biomes.findIndex((b) => b.id === biomeId);
    if (idx < 0) return;
    const prevCopy = JSON.parse(JSON.stringify(this.project.biomes[idx])) as BiomeDefinition;
    const nextBiome = updater(prevCopy);
    const nextAll = this.project.biomes.map((item, i) => (i === idx ? nextBiome : item));
    this.replaceBiomes(nextAll, label);
  }

  deleteBiome(biomeId: string): void {
    const target = this.project.biomes.find((b) => b.id === biomeId);
    if (!target || target.locked) return;
    this.replaceBiomes(
      this.project.biomes.filter((b) => b.id !== biomeId),
      `Delete biome ${target.name}`,
    );
  }

  duplicateBiomeById(
    biomeId: string,
    offset: { x: number; z: number } = { x: 8, z: 8 },
  ): BiomeDefinition | null {
    const target = this.project.biomes.find((b) => b.id === biomeId);
    if (!target) return null;
    const copy = duplicateBiomeData(target, this.allocateStableId('biome'), offset);
    this.replaceBiomes([...this.project.biomes, copy], `Duplicate biome ${target.name}`);
    return copy;
  }

  mergeBiomesById(primaryId: string, secondaryId: string): BiomeDefinition | null {
    if (primaryId === secondaryId) return null;
    const primary = this.project.biomes.find((b) => b.id === primaryId);
    const secondary = this.project.biomes.find((b) => b.id === secondaryId);
    if (!primary || !secondary || primary.locked || secondary.locked) return null;
    const merged = mergeBiomesData(primary, secondary, primary.id);
    const next = this.project.biomes
      .filter((b) => b.id !== secondaryId)
      .map((b) => (b.id === primaryId ? merged : b));
    this.replaceBiomes(next, `Merge ${primary.name} + ${secondary.name}`);
    return merged;
  }

  splitBiomeById(biomeId: string, axis: 'x' | 'z' | 'auto' = 'auto'): [BiomeDefinition, BiomeDefinition] | null {
    const target = this.project.biomes.find((b) => b.id === biomeId);
    if (!target || target.locked) return null;
    const splitResult = splitBiomeData(target, this.allocateStableId('biome'), axis);
    if (!splitResult) return null;
    const [partA, partB] = splitResult;
    const next: BiomeDefinition[] = [];
    for (const item of this.project.biomes) {
      if (item.id === biomeId) {
        next.push(partA, partB);
      } else {
        next.push(item);
      }
    }
    this.replaceBiomes(next, `Split biome ${target.name}`);
    return splitResult;
  }

  replacePlacements(nextPlacements: readonly WorldPlacement[], label = 'Update placements'): void {
    const before = JSON.parse(JSON.stringify(this.project.placements)) as WorldPlacement[];
    const after = JSON.parse(JSON.stringify(nextPlacements)) as WorldPlacement[];
    this.executeCommand({
      type: 'placements-replace',
      label,
      execute: () => {
        this.project = {
          ...this.project,
          placements: JSON.parse(JSON.stringify(after)) as WorldPlacement[],
        };
      },
      undo: () => {
        this.project = {
          ...this.project,
          placements: JSON.parse(JSON.stringify(before)) as WorldPlacement[],
        };
      },
      redo: () => {
        this.project = {
          ...this.project,
          placements: JSON.parse(JSON.stringify(after)) as WorldPlacement[],
        };
      },
    });
  }

  addPlacements(added: readonly WorldPlacement[], label = 'Add placements'): void {
    if (!added.length) return;
    this.replacePlacements([...this.project.placements, ...added], label);
  }

  updatePlacements(
    placementIds: readonly string[],
    updater: (prev: WorldPlacement) => WorldPlacement,
    label = 'Edit placements',
  ): void {
    const idSet = new Set(placementIds);
    let touched = false;
    const next = this.project.placements.map((p) => {
      if (!idSet.has(p.id)) return p;
      touched = true;
      return updater(JSON.parse(JSON.stringify(p)) as WorldPlacement);
    });
    if (touched) {
      this.replacePlacements(next, label);
    }
  }

  deletePlacementsById(placementIds: readonly string[], label = 'Delete placements'): void {
    const idSet = new Set(placementIds);
    const next = this.project.placements.filter((p) => !idSet.has(p.id));
    if (next.length !== this.project.placements.length) {
      this.replacePlacements(next, label);
    }
  }

  updateSeaLevel(nextSeaLevel: number): void {
    const prevSea = this.project.settings.seaLevel;
    const nextSea = Number(nextSeaLevel.toFixed(2));
    const applySea = (val: number) => {
      this.project = {
        ...this.project,
        settings: { ...this.project.settings, seaLevel: val },
        water: { ...this.project.water, seaLevel: val },
      };
    };
    this.executeCommand({
      type: 'world-sea-level',
      label: `Set sea level ${nextSea}m`,
      execute: () => applySea(nextSea),
      undo: () => applySea(prevSea),
      redo: () => applySea(nextSea),
    });
  }

  setActiveProject(project: WorldProject, chunkBuffers: Record<string, ArrayBuffer> = {}): void {
    this.storage.cancelAutosave();
    this.project = {
      ...project,
      layers: ensureWorldLayers(project.layers),
    };
    this.chunkBuffers = {};
    for (const [k, buf] of Object.entries(chunkBuffers)) {
      this.chunkBuffers[k] = buf.slice(0);
    }
    this.history.clear();
    this.dirty = false;
    this.emit();
  }

  importFromV7Layout(layout: IslandLayoutData, options?: V7MigrationOptions): { project: WorldProject; warnings: string[] } {
    const res = migrateV7LayoutToWorldProject(layout, options);
    this.setActiveProject(res.project, {});
    this.dirty = true;
    this.emit();
    return res;
  }

  toBinaryPayload(): WorldProjectBinaryPayload {
    const chunkBuffers: Record<string, ArrayBuffer> = {};
    for (const [k, buf] of Object.entries(this.chunkBuffers)) {
      chunkBuffers[k] = buf.slice(0);
    }
    return {
      project: JSON.parse(JSON.stringify(this.project)) as WorldProject,
      chunkBuffers,
    };
  }

  async saveProjectNow(faultHook?: StorageFaultHook): Promise<void> {
    this.storage.cancelAutosave();
    this.project.metadata.updatedAt = new Date().toISOString();
    this.saveStatus = { ...this.saveStatus, state: 'saving', errorMessage: null };
    this.emit();

    try {
      await this.storage.saveProject(this.toBinaryPayload(), faultHook);
      this.dirty = false;
      this.saveStatus = {
        state: 'saved',
        lastSavedAt: this.project.metadata.updatedAt,
        lastAutosaveAt: this.saveStatus.lastAutosaveAt,
        errorMessage: null,
      };
      this.emit();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save WorldProject.';
      this.saveStatus = {
        ...this.saveStatus,
        state: 'error',
        errorMessage: msg,
      };
      this.emit();
      throw err;
    }
  }

  async loadProject(id: string): Promise<boolean> {
    const payload = await this.storage.loadProject(id);
    if (!payload) return false;
    this.setActiveProject(payload.project, payload.chunkBuffers);
    this.saveStatus = {
      state: 'saved',
      lastSavedAt: payload.project.metadata.updatedAt,
      lastAutosaveAt: null,
      errorMessage: null,
    };
    this.emit();
    return true;
  }

  async checkRecovery(id: string): Promise<WorldProjectBinaryPayload | null> {
    return this.storage.loadRecovery(id);
  }

  async restoreRecovery(id: string): Promise<boolean> {
    const payload = await this.storage.loadRecovery(id);
    if (!payload) return false;
    this.setActiveProject(payload.project, payload.chunkBuffers);
    this.dirty = true;
    this.emit();
    return true;
  }

  async listSavedProjects(): Promise<WorldProjectSummary[]> {
    return this.storage.listProjects();
  }

  async deleteSavedProject(id: string): Promise<void> {
    await this.storage.deleteProject(id);
  }

  async flushAutosave(faultHook?: StorageFaultHook): Promise<string | null> {
    const savedAt = await this.storage.flushAutosave(faultHook);
    if (savedAt) {
      this.saveStatus = {
        ...this.saveStatus,
        lastAutosaveAt: savedAt,
      };
      this.emit();
    }
    return savedAt;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private touchDirty(): void {
    this.dirty = true;
    this.project.metadata.updatedAt = new Date().toISOString();
    if (this.autosaveEnabled) {
      this.storage.scheduleAutosave(() => this.toBinaryPayload(), {
        delayMs: 1000,
        onSaved: (savedAt) => {
          this.saveStatus = { ...this.saveStatus, lastAutosaveAt: savedAt };
          this.emit();
        },
        onError: (err) => {
          this.saveStatus = {
            ...this.saveStatus,
            state: 'error',
            errorMessage: err.message,
          };
          this.emit();
        },
      });
    }
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
