import type { WorldPlacement, WorldProject } from '../types/world';
import { WORLD_LAYER_IDS } from '../world/WorldLayers';
import {
  ProtectedCorridorProvider,
  type ProtectedCorridor,
  type ProtectedCorridorBounds,
} from '../world/ProtectedCorridorProvider';

export interface SculptProtectionOptions {
  protectInfrastructure: boolean;
  protectPlacedAssets: boolean;
  editSeaFloor: boolean;
  protectWaterCorridors: boolean;
  respectLayerLocks: boolean;
}

export const DEFAULT_SCULPT_PROTECTION_OPTIONS: SculptProtectionOptions = {
  protectInfrastructure: true,
  protectPlacedAssets: true,
  editSeaFloor: false,
  protectWaterCorridors: true,
  respectLayerLocks: true,
};

export type ProtectionLockReason =
  | 'infrastructure'
  | 'asset'
  | 'sea-floor'
  | 'water-corridor'
  | 'locked-layer';

export interface SculptWeightEvaluation {
  weight: number;
  reason: ProtectionLockReason | null;
}

export interface PlacementElevationDelta {
  placementId: string;
  prevY: number;
  nextY: number;
}

export interface StrokeProtectionSummary {
  lockedVertexCount: number;
  reasons: Partial<Record<ProtectionLockReason, number>>;
}

interface PlacementGuardEntry {
  placement: WorldPlacement;
  guardRadiusSq: number;
}

export interface PreparedStrokeGuard {
  localInfraCorridors: ProtectedCorridor[];
  localWaterCorridors: ProtectedCorridor[];
  localPlacements: PlacementGuardEntry[];
  baseTerrainLocked: boolean;
  seaFloorCutoff: number;
}

export class SculptProtectionGuard {
  private corridors: ProtectedCorridorProvider;

  constructor(corridors?: ProtectedCorridorProvider) {
    this.corridors = corridors ?? new ProtectedCorridorProvider();
  }

  getCorridorProvider(): ProtectedCorridorProvider {
    return this.corridors;
  }

  syncWorld(project: WorldProject): void {
    this.corridors.syncFromWorldProject(project);
  }

  prepareForRegion(
    project: WorldProject,
    bounds: ProtectedCorridorBounds,
    options: SculptProtectionOptions,
  ): PreparedStrokeGuard {
    const localInfraCorridors = options.protectInfrastructure
      ? this.corridors.getProtectedCorridors(bounds, ['road', 'barrier'])
      : [];

    const localWaterCorridors = options.protectWaterCorridors
      ? this.corridors.getProtectedCorridors(bounds, ['river', 'lake'])
      : [];

    const localPlacements: PlacementGuardEntry[] = [];
    if (options.protectPlacedAssets) {
      for (const pl of project.placements) {
        const radius = Math.max(0.85, (pl.footprintRadius ?? 1.2) + 0.65);
        if (
          pl.position.x + radius < bounds.minX ||
          pl.position.x - radius > bounds.maxX ||
          pl.position.z + radius < bounds.minZ ||
          pl.position.z - radius > bounds.maxZ
        ) {
          continue;
        }
        localPlacements.push({
          placement: pl,
          guardRadiusSq: radius * radius,
        });
      }
    }

    const baseLayer = project.layers.find((l) => l.id === WORLD_LAYER_IDS.TERRAIN);
    const sculptLayer = project.layers.find((l) => l.id === WORLD_LAYER_IDS.MOUNTAINS_SCULPT);
    const baseTerrainLocked =
      options.respectLayerLocks && Boolean(baseLayer?.locked || sculptLayer?.locked);

    return {
      localInfraCorridors,
      localWaterCorridors,
      localPlacements,
      baseTerrainLocked,
      seaFloorCutoff: project.settings.seaLevel - 0.12,
    };
  }

  evaluateVertexWeight(
    wx: number,
    wz: number,
    currentHeight: number,
    prepared: PreparedStrokeGuard,
    options: SculptProtectionOptions,
  ): SculptWeightEvaluation {
    if (prepared.baseTerrainLocked) {
      return { weight: 0, reason: 'locked-layer' };
    }

    if (options.protectInfrastructure && prepared.localInfraCorridors.length > 0) {
      if (this.corridors.findInfrastructureMatch(wx, wz, prepared.localInfraCorridors)) {
        return { weight: 0, reason: 'infrastructure' };
      }
    }

    if (options.protectWaterCorridors && prepared.localWaterCorridors.length > 0) {
      if (this.corridors.isWaterLockedAt(wx, wz, prepared.localWaterCorridors)) {
        return { weight: 0, reason: 'water-corridor' };
      }
    }

    if (!options.editSeaFloor && currentHeight < prepared.seaFloorCutoff) {
      return { weight: 0, reason: 'sea-floor' };
    }

    if (options.protectPlacedAssets && prepared.localPlacements.length > 0) {
      for (const entry of prepared.localPlacements) {
        const dx = wx - entry.placement.position.x;
        const dz = wz - entry.placement.position.z;
        if (dx * dx + dz * dz <= entry.guardRadiusSq) {
          return { weight: 0, reason: 'asset' };
        }
      }
    }

    return { weight: 1, reason: null };
  }

  inspectBrushFootprint(
    project: WorldProject,
    cx: number,
    cz: number,
    radius: number,
    centerHeight: number,
    options: SculptProtectionOptions,
  ): ProtectionLockReason | null {
    const bounds: ProtectedCorridorBounds = {
      minX: cx - radius,
      maxX: cx + radius,
      minZ: cz - radius,
      maxZ: cz + radius,
    };
    const prepared = this.prepareForRegion(project, bounds, options);
    const centerEval = this.evaluateVertexWeight(cx, cz, centerHeight, prepared, options);
    if (centerEval.reason) return centerEval.reason;

    if (prepared.localInfraCorridors.length > 0) return 'infrastructure';
    if (prepared.localWaterCorridors.length > 0) return 'water-corridor';
    if (prepared.localPlacements.length > 0) return 'asset';
    return null;
  }

  computePlacementElevationUpdates(
    placements: readonly WorldPlacement[],
    bounds: ProtectedCorridorBounds,
    sampleHeight: (x: number, z: number) => number,
  ): PlacementElevationDelta[] {
    const updates: PlacementElevationDelta[] = [];
    for (const pl of placements) {
      const px = pl.position.x;
      const pz = pl.position.z;
      if (px < bounds.minX || px > bounds.maxX || pz < bounds.minZ || pz > bounds.maxZ) {
        continue;
      }
      const nextY = Number(sampleHeight(px, pz).toFixed(3));
      const prevY = Number(pl.position.y.toFixed(3));
      if (Math.abs(nextY - prevY) >= 0.0005) {
        updates.push({
          placementId: pl.id,
          prevY,
          nextY,
        });
      }
    }
    return updates;
  }
}
