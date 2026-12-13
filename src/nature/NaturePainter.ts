import {
  evaluateBiomesAt,
  prepareBiomesForEvaluation,
  type PreparedBiomeEntry,
} from '../biomes/BiomeEngine';
import { createRng } from '../core/SeededRandom';
import type { TerrainSampler } from '../terrain/TerrainSampler';
import type { AssetPreset, AssetType, SavedPresetEntry } from '../types/lab';
import type { WorldPlacement, WorldProject } from '../types/world';
import type { ExclusionMask, ExclusionRulePreset } from '../world/ExclusionMask';
import { getLayerIdForPlacement, isLayerLocked, WORLD_LAYER_IDS } from '../world/WorldLayers';
import {
  buildMergedNatureCatalog,
  defaultMinSpacingForPreset,
  generateVegetationCluster,
  isNatureSiteSuitable,
  pickWeightedNatureItem,
  type NaturePresetCatalogItem,
} from './VegetationCluster';

export type NatureBrushMode = 'paint' | 'erase' | 'replace' | 'scatter';

export interface NatureBrushSettings {
  mode: NatureBrushMode;
  radius: number;
  density: number;
  presetId: string;
  mixBiomeAssets: boolean;
  respectBiomes: boolean;
  exclusionRule: ExclusionRulePreset;
  minSpacingScale: number;
  randomYaw: boolean;
  randomScaleJitter: boolean;
  scale: number;
  clusterUnderstory: boolean;
  seed: number;
}

export const DEFAULT_NATURE_BRUSH: NatureBrushSettings = {
  mode: 'paint',
  radius: 10,
  density: 45,
  presetId: 'starter-oak',
  mixBiomeAssets: true,
  respectBiomes: true,
  exclusionRule: 'default',
  minSpacingScale: 0.9,
  randomYaw: true,
  randomScaleJitter: true,
  scale: 1.0,
  clusterUnderstory: true,
  seed: 3104,
};

export interface NatureOperationReport {
  added: WorldPlacement[];
  removedIds: string[];
  replacedCount: number;
  skippedByExclusion: number;
  skippedBySlope: number;
  skippedBySpacing: number;
  skippedByLockedLayer: number;
}

function findIslandAtPoint(project: WorldProject, x: number, z: number): string | undefined {
  for (const isl of project.islands) {
    if (!isl.enabled || isl.boundary.points.length < 3) continue;
    const pts = isl.boundary.points;
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i].x * isl.transform.scaleX + isl.transform.x;
      const zi = pts[i].z * isl.transform.scaleZ + isl.transform.z;
      const xj = pts[j].x * isl.transform.scaleX + isl.transform.x;
      const zj = pts[j].z * isl.transform.scaleZ + isl.transform.z;
      const hit = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
      if (hit) inside = !inside;
    }
    if (inside) return isl.id;
  }
  return project.islands[0]?.id;
}

function emptyBiomeEval() {
  return {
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
}

function isPlacementEditableNature(
  p: WorldPlacement,
  project: WorldProject,
): boolean {
  if (p.kind !== 'nature' || p.locked) return false;
  if (isLayerLocked(project.layers, p.layerId)) return false;
  return true;
}

/**
 * Pure-data Nature Painter & Scatter Engine (zero Three.js imports).
 * All coordinates snap to TerrainSampler height and honor ExclusionMask,
 * BiomeDefinition rules, layer locks, and deterministic SeededRandom + stable IDs.
 */
export class NaturePainter {
  static getCatalog(savedPresets: readonly SavedPresetEntry[] = []): NaturePresetCatalogItem[] {
    return buildMergedNatureCatalog(savedPresets);
  }

  static paintStroke(params: {
    project: WorldProject;
    centerX: number;
    centerZ: number;
    brush: NatureBrushSettings;
    savedPresets: readonly SavedPresetEntry[];
    sampler: TerrainSampler;
    exclusionMask: ExclusionMask;
    allocateId: (prefix: string) => string;
    strokeCounter?: number;
  }): NatureOperationReport {
    const {
      project,
      centerX,
      centerZ,
      brush,
      savedPresets,
      sampler,
      exclusionMask,
      allocateId,
      strokeCounter = 0,
    } = params;

    const catalog = buildMergedNatureCatalog(savedPresets);
    const activeItem = catalog.find((c) => c.id === brush.presetId) ?? catalog[0];
    if (!activeItem) {
      return {
        added: [],
        removedIds: [],
        replacedCount: 0,
        skippedByExclusion: 0,
        skippedBySlope: 0,
        skippedBySpacing: 0,
        skippedByLockedLayer: 0,
      };
    }

    const preparedBiomes: PreparedBiomeEntry[] = brush.respectBiomes
      ? prepareBiomesForEvaluation(project.biomes, true)
      : [];

    const rng = createRng(brush.seed + strokeCounter * 7919 + Math.round(centerX * 31) + Math.round(centerZ * 97));
    const areaFactor = Math.max(0.25, (brush.radius * brush.radius) / 72);
    const desiredCount = Math.max(
      1,
      Math.min(40, Math.round((brush.density / 100) * areaFactor * (activeItem.category === 'tree' ? 4.2 : 12))),
    );
    const maxAttempts = desiredCount * 10;

    const occupied: Array<{ x: number; z: number; type: AssetType }> = project.placements.map((p) => ({
      x: p.position.x,
      z: p.position.z,
      type: p.preset?.type ?? 'tree',
    }));

    const added: WorldPlacement[] = [];
    let skippedByExclusion = 0;
    let skippedBySlope = 0;
    let skippedBySpacing = 0;
    let skippedByLockedLayer = 0;

    for (let attempt = 0; attempt < maxAttempts && added.length < desiredCount; attempt++) {
      const ang = rng() * Math.PI * 2;
      const dist = Math.sqrt(rng()) * brush.radius;
      const wx = centerX + Math.cos(ang) * dist;
      const wz = centerZ + Math.sin(ang) * dist;

      const y = sampler.getHeightAt(wx, wz);
      const relY = y - sampler.seaLevel;
      const slope = sampler.getSlopeAt(wx, wz);
      const biomeEval = preparedBiomes.length
        ? evaluateBiomesAt(preparedBiomes, wx, wz, relY, slope)
        : emptyBiomeEval();

      const chosen =
        brush.mixBiomeAssets
          ? pickWeightedNatureItem(rng, catalog, biomeEval, preparedBiomes, relY, slope) ?? activeItem
          : activeItem;

      const targetLayer = getLayerIdForPlacement(chosen.preset.type, 'nature');
      if (isLayerLocked(project.layers, targetLayer)) {
        skippedByLockedLayer++;
        continue;
      }

      if (!isNatureSiteSuitable(chosen.preset, relY, slope)) {
        skippedBySlope++;
        continue;
      }

      const ex = exclusionMask.evaluateAt(wx, wz, {
        rule: brush.exclusionRule,
        radius: chosen.preset.type === 'tree' ? 0.85 : chosen.preset.type === 'rock' ? 0.65 : 0.32,
      });
      if (ex.blocked) {
        skippedByExclusion++;
        continue;
      }

      const spacing = defaultMinSpacingForPreset(chosen.preset) * Math.max(0.35, brush.minSpacingScale);
      let tooClose = false;
      for (let i = 0; i < occupied.length; i++) {
        const occ = occupied[i];
        const req =
          chosen.preset.type === 'tree' && occ.type === 'tree'
            ? spacing
            : chosen.preset.type === occ.type
              ? spacing * 0.78
              : Math.min(1.2, spacing * 0.42);
        const dx = occ.x - wx;
        const dz = occ.z - wz;
        if (dx * dx + dz * dz < req * req) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) {
        skippedBySpacing++;
        continue;
      }

      const islandId = findIslandAtPoint(project, wx, wz);

      if (
        brush.clusterUnderstory &&
        (chosen.category === 'tree' || chosen.category === 'bush') &&
        desiredCount - added.length >= 2 &&
        rng() < 0.45
      ) {
        const cluster = generateVegetationCluster({
          centerX: wx,
          centerZ: wz,
          radius: Math.min(brush.radius, 4.8),
          seed: brush.seed + attempt * 131 + added.length * 19,
          primaryItem: chosen,
          catalog,
          sampler,
          exclusionMask,
          exclusionRule: brush.exclusionRule,
          biomes: preparedBiomes,
          existingPoints: occupied,
          allocateId,
          randomYaw: brush.randomYaw,
          scaleRange: brush.randomScaleJitter
            ? [brush.scale * 0.82, brush.scale * 1.18]
            : [brush.scale, brush.scale],
          maxSatellites: Math.min(4, desiredCount - added.length - 1),
          islandId,
        });
        for (const item of cluster) {
          if (isLayerLocked(project.layers, item.layerId)) continue;
          added.push(item);
          occupied.push({
            x: item.position.x,
            z: item.position.z,
            type: item.preset?.type ?? 'grass',
          });
        }
        continue;
      }

      const s = brush.randomScaleJitter
        ? Number((brush.scale * (0.82 + rng() * 0.36)).toFixed(3))
        : Number(brush.scale.toFixed(3));
      const yaw = brush.randomYaw ? Number((rng() * Math.PI * 2).toFixed(4)) : 0;

      const placed: WorldPlacement = {
        id: allocateId('pl'),
        assetId: chosen.id,
        presetId: chosen.id,
        presetName: chosen.name,
        preset: JSON.parse(JSON.stringify(chosen.preset)) as AssetPreset,
        ...(islandId ? { islandId } : {}),
        ...(biomeEval.dominantBiomeId ? { biomeId: biomeEval.dominantBiomeId } : {}),
        layerId: targetLayer,
        kind: 'nature',
        position: {
          x: Number(wx.toFixed(3)),
          y: Number(y.toFixed(3)),
          z: Number(wz.toFixed(3)),
        },
        rotation: { x: 0, y: yaw, z: 0 },
        scale: { x: s, y: s, z: s },
        variantSeed: chosen.preset.seed,
      };
      added.push(placed);
      occupied.push({ x: placed.position.x, z: placed.position.z, type: chosen.preset.type });
    }

    return {
      added,
      removedIds: [],
      replacedCount: 0,
      skippedByExclusion,
      skippedBySlope,
      skippedBySpacing,
      skippedByLockedLayer,
    };
  }

  static eraseInRadius(params: {
    project: WorldProject;
    centerX: number;
    centerZ: number;
    radius: number;
    filterPresetId?: string;
  }): { nextPlacements: WorldPlacement[]; report: NatureOperationReport } {
    const { project, centerX, centerZ, radius, filterPresetId } = params;
    const rSq = radius * radius;
    const nextPlacements: WorldPlacement[] = [];
    const removedIds: string[] = [];
    let skippedByLockedLayer = 0;

    for (const p of project.placements) {
      const dx = p.position.x - centerX;
      const dz = p.position.z - centerZ;
      if (dx * dx + dz * dz <= rSq) {
        if (filterPresetId && p.presetId !== filterPresetId) {
          nextPlacements.push(p);
          continue;
        }
        if (p.kind !== 'nature') {
          nextPlacements.push(p);
          continue;
        }
        if (!isPlacementEditableNature(p, project)) {
          skippedByLockedLayer++;
          nextPlacements.push(p);
          continue;
        }
        removedIds.push(p.id);
        continue;
      }
      nextPlacements.push(p);
    }

    return {
      nextPlacements,
      report: {
        added: [],
        removedIds,
        replacedCount: 0,
        skippedByExclusion: 0,
        skippedBySlope: 0,
        skippedBySpacing: 0,
        skippedByLockedLayer,
      },
    };
  }

  static replaceInRadius(params: {
    project: WorldProject;
    centerX: number;
    centerZ: number;
    brush: NatureBrushSettings;
    savedPresets: readonly SavedPresetEntry[];
    sampler: TerrainSampler;
    exclusionMask: ExclusionMask;
  }): { nextPlacements: WorldPlacement[]; report: NatureOperationReport } {
    const { project, centerX, centerZ, brush, savedPresets, sampler, exclusionMask } = params;
    const catalog = buildMergedNatureCatalog(savedPresets);
    const target = catalog.find((c) => c.id === brush.presetId) ?? catalog[0];
    if (!target) {
      return {
        nextPlacements: [...project.placements],
        report: {
          added: [],
          removedIds: [],
          replacedCount: 0,
          skippedByExclusion: 0,
          skippedBySlope: 0,
          skippedBySpacing: 0,
          skippedByLockedLayer: 0,
        },
      };
    }

    const rSq = brush.radius * brush.radius;
    let replacedCount = 0;
    let skippedByExclusion = 0;
    let skippedByLockedLayer = 0;
    const nextLayerId = getLayerIdForPlacement(target.preset.type, 'nature');
    const targetLocked = isLayerLocked(project.layers, target.preset.type === 'rock' ? WORLD_LAYER_IDS.ROCKS : WORLD_LAYER_IDS.TREES_VEGETATION);

    const nextPlacements = project.placements.map((p) => {
      const dx = p.position.x - centerX;
      const dz = p.position.z - centerZ;
      if (dx * dx + dz * dz > rSq) return p;
      if (!isPlacementEditableNature(p, project) || targetLocked) {
        if (p.kind === 'nature') skippedByLockedLayer++;
        return p;
      }
      const ex = exclusionMask.evaluateAt(p.position.x, p.position.z, {
        rule: brush.exclusionRule,
        radius: target.preset.type === 'tree' ? 0.85 : 0.4,
      });
      if (ex.blocked) {
        skippedByExclusion++;
        return p;
      }
      const y = sampler.getHeightAt(p.position.x, p.position.z);
      replacedCount++;
      return {
        ...p,
        assetId: target.id,
        presetId: target.id,
        presetName: target.name,
        preset: JSON.parse(JSON.stringify(target.preset)) as AssetPreset,
        layerId: nextLayerId,
        position: { x: p.position.x, y: Number(y.toFixed(3)), z: p.position.z },
        variantSeed: target.preset.seed,
      };
    });

    return {
      nextPlacements,
      report: {
        added: [],
        removedIds: [],
        replacedCount,
        skippedByExclusion,
        skippedBySlope: 0,
        skippedBySpacing: 0,
        skippedByLockedLayer,
      },
    };
  }

  static scatterWorldArea(params: {
    project: WorldProject;
    savedPresets: readonly SavedPresetEntry[];
    sampler: TerrainSampler;
    exclusionMask: ExclusionMask;
    allocateId: (prefix: string) => string;
    seed?: number;
    density?: 'light' | 'medium' | 'lush';
    exclusionRule?: ExclusionRulePreset;
    respectBiomes?: boolean;
    targetCenter?: { x: number; z: number; radius: number } | null;
    maxAdditions?: number;
  }): NatureOperationReport {
    const {
      project,
      savedPresets,
      sampler,
      exclusionMask,
      allocateId,
      seed = project.settings.seed + 901,
      density = 'medium',
      exclusionRule = 'default',
      respectBiomes = true,
      targetCenter = null,
      maxAdditions = 420,
    } = params;

    const catalog = buildMergedNatureCatalog(savedPresets);
    if (!catalog.length) {
      return {
        added: [],
        removedIds: [],
        replacedCount: 0,
        skippedByExclusion: 0,
        skippedBySlope: 0,
        skippedBySpacing: 0,
        skippedByLockedLayer: 0,
      };
    }

    const preparedBiomes = respectBiomes ? prepareBiomesForEvaluation(project.biomes, true) : [];
    const rng = createRng(seed);

    const halfW = project.settings.width * 0.5;
    const halfL = project.settings.length * 0.5;
    const mult = density === 'light' ? 0.55 : density === 'lush' ? 1.5 : 1.0;
    const areaSq = targetCenter
      ? Math.PI * targetCenter.radius * targetCenter.radius
      : project.settings.width * project.settings.length * 0.35;
    const desiredCount = Math.min(
      maxAdditions,
      Math.max(12, Math.round((areaSq / 185) * mult)),
    );
    const maxAttempts = desiredCount * 14;

    const occupied: Array<{ x: number; z: number; type: AssetType }> = project.placements.map((p) => ({
      x: p.position.x,
      z: p.position.z,
      type: p.preset?.type ?? 'tree',
    }));

    const added: WorldPlacement[] = [];
    let skippedByExclusion = 0;
    let skippedBySlope = 0;
    let skippedBySpacing = 0;
    let skippedByLockedLayer = 0;

    for (let attempt = 0; attempt < maxAttempts && added.length < desiredCount; attempt++) {
      let wx: number;
      let wz: number;
      if (targetCenter) {
        const ang = rng() * Math.PI * 2;
        const r = Math.sqrt(rng()) * targetCenter.radius;
        wx = targetCenter.x + Math.cos(ang) * r;
        wz = targetCenter.z + Math.sin(ang) * r;
      } else {
        wx = (rng() * 2 - 1) * (halfW * 0.94);
        wz = (rng() * 2 - 1) * (halfL * 0.94);
      }

      const y = sampler.getHeightAt(wx, wz);
      const relY = y - sampler.seaLevel;
      const slope = sampler.getSlopeAt(wx, wz);
      if (relY < 0.16) {
        skippedByExclusion++;
        continue;
      }

      const biomeEval = preparedBiomes.length
        ? evaluateBiomesAt(preparedBiomes, wx, wz, relY, slope)
        : emptyBiomeEval();

      const chosen = pickWeightedNatureItem(rng, catalog, biomeEval, preparedBiomes, relY, slope);
      if (!chosen) {
        skippedBySlope++;
        continue;
      }

      const layerId = getLayerIdForPlacement(chosen.preset.type, 'nature');
      if (isLayerLocked(project.layers, layerId)) {
        skippedByLockedLayer++;
        continue;
      }

      const ex = exclusionMask.evaluateAt(wx, wz, {
        rule: exclusionRule,
        radius: chosen.preset.type === 'tree' ? 0.85 : chosen.preset.type === 'rock' ? 0.65 : 0.35,
      });
      if (ex.blocked) {
        skippedByExclusion++;
        continue;
      }

      const spacing = defaultMinSpacingForPreset(chosen.preset);
      let tooClose = false;
      for (let i = 0; i < occupied.length; i++) {
        const occ = occupied[i];
        const req =
          chosen.preset.type === 'tree' && occ.type === 'tree'
            ? spacing
            : chosen.preset.type === occ.type
              ? spacing * 0.82
              : Math.min(1.25, spacing * 0.45);
        const dx = occ.x - wx;
        const dz = occ.z - wz;
        if (dx * dx + dz * dz < req * req) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) {
        skippedBySpacing++;
        continue;
      }

      const islandId = findIslandAtPoint(project, wx, wz);
      const scale = Number((0.8 + rng() * 0.42).toFixed(3));
      const yaw = Number((rng() * Math.PI * 2).toFixed(4));

      const placement: WorldPlacement = {
        id: allocateId('pl'),
        assetId: chosen.id,
        presetId: chosen.id,
        presetName: chosen.name,
        preset: JSON.parse(JSON.stringify(chosen.preset)) as AssetPreset,
        ...(islandId ? { islandId } : {}),
        ...(biomeEval.dominantBiomeId ? { biomeId: biomeEval.dominantBiomeId } : {}),
        layerId,
        kind: 'nature',
        position: {
          x: Number(wx.toFixed(3)),
          y: Number(y.toFixed(3)),
          z: Number(wz.toFixed(3)),
        },
        rotation: { x: 0, y: yaw, z: 0 },
        scale: { x: scale, y: scale, z: scale },
        variantSeed: chosen.preset.seed,
      };
      added.push(placement);
      occupied.push({ x: placement.position.x, z: placement.position.z, type: chosen.preset.type });
    }

    return {
      added,
      removedIds: [],
      replacedCount: 0,
      skippedByExclusion,
      skippedBySlope,
      skippedBySpacing,
      skippedByLockedLayer,
    };
  }
}
