import type { TerrainOperation, WorldProject } from '../types/world';
import type { WorldCommand } from '../world/CommandHistory';
import type { ProtectedCorridorBounds } from '../world/ProtectedCorridorProvider';
import { makeChunkKey, type HeightField } from './HeightField';
import {
  NonDestructiveLayer,
  applyChunkHeightDeltas,
  type ChunkHeightDelta,
} from './NonDestructiveLayer';
import {
  DEFAULT_SCULPT_PROTECTION_OPTIONS,
  SculptProtectionGuard,
  type PlacementElevationDelta,
  type ProtectionLockReason,
  type SculptProtectionOptions,
  type StrokeProtectionSummary,
} from './SculptProtectionGuard';

export type SculptToolId = TerrainOperation['tool'];
export type SculptFalloffId = 'smooth' | 'linear' | 'flat';

export interface SculptBrushSettings {
  tool: SculptToolId;
  radius: number;
  strength: number;
  falloff: SculptFalloffId;
  targetHeight: number;
  terraceSteps: number;
  seed: number;
}

export const DEFAULT_SCULPT_BRUSH: SculptBrushSettings = {
  tool: 'raise',
  radius: 8,
  strength: 0.45,
  falloff: 'smooth',
  targetHeight: 2.0,
  terraceSteps: 4,
  seed: 1337,
};

export const SCULPT_TOOL_CATALOG: ReadonlyArray<{
  id: SculptToolId;
  label: string;
  group: 'basic' | 'shaping' | 'stamps';
}> = [
  { id: 'raise', label: 'Raise', group: 'basic' },
  { id: 'lower', label: 'Lower', group: 'basic' },
  { id: 'smooth', label: 'Smooth', group: 'basic' },
  { id: 'flatten', label: 'Flatten', group: 'basic' },
  { id: 'level', label: 'Level', group: 'basic' },
  { id: 'set-height', label: 'Set Height', group: 'basic' },
  { id: 'noise', label: 'Noise', group: 'shaping' },
  { id: 'terrace', label: 'Terrace', group: 'shaping' },
  { id: 'cliff', label: 'Cliff', group: 'shaping' },
  { id: 'plateau', label: 'Plateau', group: 'stamps' },
  { id: 'ridge', label: 'Ridge', group: 'stamps' },
  { id: 'crater', label: 'Crater', group: 'stamps' },
  { id: 'mountain-stamp', label: 'Mountain', group: 'stamps' },
];

export interface SculptDabResult {
  modifiedChunks: string[];
  protection: StrokeProtectionSummary;
  changedVertexCount: number;
}

export interface CommittedSculptStroke {
  command: WorldCommand;
  operation: TerrainOperation;
  deltas: ChunkHeightDelta[];
  placementUpdates: PlacementElevationDelta[];
  protection: StrokeProtectionSummary;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function evalFalloff(distNorm: number, falloff: SculptFalloffId): number {
  if (distNorm >= 1) return 0;
  if (distNorm <= 0) return 1;
  if (falloff === 'flat') return 1;
  if (falloff === 'linear') return 1 - distNorm;
  const t = 1 - distNorm;
  return t * t * (3 - 2 * t);
}

function hashNoise2D(x: number, z: number, seed: number): number {
  const s =
    Math.sin(x * 0.37 + z * 0.23 + seed * 0.17) * 0.55 +
    Math.cos(x * 0.71 - z * 0.63 + seed * 0.41) * 0.3 +
    Math.sin(x * 1.43 + z * 1.19 - seed * 0.29) * 0.15;
  return s;
}

interface PendingStroke {
  startX: number;
  startZ: number;
  anchorHeight: number;
  brush: SculptBrushSettings;
  protectionOptions: SculptProtectionOptions;
  dirtyBounds: ProtectedCorridorBounds;
  chunkSamples: Map<string, Map<number, { before: number; after: number }>>;
  protection: StrokeProtectionSummary;
  dabCount: number;
}

export class SculptEngine {
  private guard: SculptProtectionGuard;
  private nonDestructive: NonDestructiveLayer;
  private activeStroke: PendingStroke | null = null;

  constructor(options?: {
    guard?: SculptProtectionGuard;
    nonDestructive?: NonDestructiveLayer;
  }) {
    this.guard = options?.guard ?? new SculptProtectionGuard();
    this.nonDestructive = options?.nonDestructive ?? new NonDestructiveLayer();
  }

  getGuard(): SculptProtectionGuard {
    return this.guard;
  }

  getNonDestructiveLayer(): NonDestructiveLayer {
    return this.nonDestructive;
  }

  hasActiveStroke(): boolean {
    return this.activeStroke !== null;
  }

  beginStroke(
    project: WorldProject,
    heightField: HeightField,
    startX: number,
    startZ: number,
    brush: SculptBrushSettings,
    protectionOptions: SculptProtectionOptions = DEFAULT_SCULPT_PROTECTION_OPTIONS,
  ): void {
    this.guard.syncWorld(project);
    this.activeStroke = {
      startX,
      startZ,
      anchorHeight: heightField.getHeightAt(startX, startZ),
      brush: { ...brush },
      protectionOptions: { ...protectionOptions },
      dirtyBounds: {
        minX: startX - brush.radius,
        maxX: startX + brush.radius,
        minZ: startZ - brush.radius,
        maxZ: startZ + brush.radius,
      },
      chunkSamples: new Map(),
      protection: {
        lockedVertexCount: 0,
        reasons: {},
      },
      dabCount: 0,
    };
  }

  applyDab(
    project: WorldProject,
    heightField: HeightField,
    cx: number,
    cz: number,
    intensityScale = 1,
  ): SculptDabResult {
    if (!this.activeStroke) {
      this.beginStroke(project, heightField, cx, cz, DEFAULT_SCULPT_BRUSH);
    }
    const stroke = this.activeStroke!;
    const brush = stroke.brush;
    const radius = Math.max(0.5, brush.radius);
    const strength = clamp01(brush.strength) * Math.max(0.1, intensityScale);
    const bounds: ProtectedCorridorBounds = {
      minX: cx - radius,
      maxX: cx + radius,
      minZ: cz - radius,
      maxZ: cz + radius,
    };

    stroke.dirtyBounds = {
      minX: Math.min(stroke.dirtyBounds.minX, bounds.minX),
      maxX: Math.max(stroke.dirtyBounds.maxX, bounds.maxX),
      minZ: Math.min(stroke.dirtyBounds.minZ, bounds.minZ),
      maxZ: Math.max(stroke.dirtyBounds.maxZ, bounds.maxZ),
    };
    stroke.dabCount += 1;

    const prepared = this.guard.prepareForRegion(project, bounds, stroke.protectionOptions);
    const localCenterHeight = heightField.getHeightAt(cx, cz);

    // Pre-sample neighbor average heights for Smooth tool so reads stay order-independent
    const smoothSnapshot = new Map<string, number>();
    if (brush.tool === 'smooth') {
      const eps = heightField.cellSize;
      const chunks = heightField.getChunksInRect(bounds);
      for (const chunk of chunks) {
        for (let r = 0; r < chunk.rows; r++) {
          const wz = chunk.originZ + r * chunk.stepZ;
          if (wz < bounds.minZ - 1e-4 || wz > bounds.maxZ + 1e-4) continue;
          for (let c = 0; c < chunk.cols; c++) {
            const wx = chunk.originX + c * chunk.stepX;
            if (wx < bounds.minX - 1e-4 || wx > bounds.maxX + 1e-4) continue;
            if (Math.hypot(wx - cx, wz - cz) > radius) continue;
            const avg =
              (heightField.getHeightAt(wx, wz) +
                heightField.getHeightAt(wx - eps, wz) +
                heightField.getHeightAt(wx + eps, wz) +
                heightField.getHeightAt(wx, wz - eps) +
                heightField.getHeightAt(wx, wz + eps)) /
              5;
            smoothSnapshot.set(`${chunk.key}:${r * chunk.cols + c}`, avg);
          }
        }
      }
    }

    const modifiedChunks: string[] = [];
    let changedVertexCount = 0;
    const minCx = Math.max(0, Math.floor((bounds.minX - 1e-4 - heightField.minWorldX) / heightField.chunkSize));
    const maxCx = Math.min(
      heightField.chunksX - 1,
      Math.floor((bounds.maxX + 1e-4 - heightField.minWorldX) / heightField.chunkSize),
    );
    const minCz = Math.max(0, Math.floor((bounds.minZ - 1e-4 - heightField.minWorldZ) / heightField.chunkSize));
    const maxCz = Math.min(
      heightField.chunksZ - 1,
      Math.floor((bounds.maxZ + 1e-4 - heightField.minWorldZ) / heightField.chunkSize),
    );

    const isStampTool =
      brush.tool === 'mountain-stamp' || brush.tool === 'crater' || brush.tool === 'plateau';

    for (let czIdx = minCz; czIdx <= maxCz; czIdx++) {
      for (let cxIdx = minCx; cxIdx <= maxCx; cxIdx++) {
        const chunkKey = makeChunkKey(cxIdx, czIdx);
        const chunk = heightField.getChunk(chunkKey);
        if (!chunk) continue;
        let chunkTouched = false;

        for (let r = 0; r < chunk.rows; r++) {
          const wz = chunk.originZ + r * chunk.stepZ;
          if (wz < bounds.minZ - 1e-4 || wz > bounds.maxZ + 1e-4) continue;
          for (let c = 0; c < chunk.cols; c++) {
            const wx = chunk.originX + c * chunk.stepX;
            if (wx < bounds.minX - 1e-4 || wx > bounds.maxX + 1e-4) continue;

            const dist = Math.hypot(wx - cx, wz - cz);
            if (dist > radius) continue;
            const distNorm = dist / radius;
            const falloffWeight = evalFalloff(distNorm, brush.falloff);
            if (falloffWeight <= 0) continue;

            const idx = r * chunk.cols + c;
            const curH = chunk.heights[idx];

            if (
              stroke.protectionOptions.respectLayerLocks &&
              this.nonDestructive.isPointInLockedZone(wx, wz)
            ) {
              stroke.protection.lockedVertexCount += 1;
              stroke.protection.reasons['locked-layer'] =
                (stroke.protection.reasons['locked-layer'] ?? 0) + 1;
              continue;
            }

            const evalResult = this.guard.evaluateVertexWeight(
              wx,
              wz,
              curH,
              prepared,
              stroke.protectionOptions,
            );
            if (evalResult.weight <= 0) {
              if (evalResult.reason) {
                stroke.protection.lockedVertexCount += 1;
                stroke.protection.reasons[evalResult.reason] =
                  (stroke.protection.reasons[evalResult.reason] ?? 0) + 1;
              }
              continue;
            }

            const w = falloffWeight * evalResult.weight;
            let nextH = curH;

            switch (brush.tool) {
              case 'raise':
                nextH = curH + strength * 0.9 * w;
                break;
              case 'lower': {
                const candidate = curH - strength * 0.9 * w;
                nextH = stroke.protectionOptions.editSeaFloor
                  ? candidate
                  : Math.max(project.settings.seaLevel - 0.1, candidate);
                break;
              }
              case 'smooth': {
                const avg = smoothSnapshot.get(`${chunkKey}:${idx}`) ?? curH;
                nextH = curH + (avg - curH) * clamp01(strength * w);
                break;
              }
              case 'flatten':
                nextH = curH + (localCenterHeight - curH) * clamp01(strength * w);
                break;
              case 'level':
                nextH = curH + (stroke.anchorHeight - curH) * clamp01(strength * w);
                break;
              case 'set-height':
                nextH = curH + (brush.targetHeight - curH) * clamp01(strength * w);
                break;
              case 'noise': {
                const n = hashNoise2D(wx, wz, brush.seed + stroke.dabCount * 7);
                nextH = curH + n * strength * 0.75 * w;
                break;
              }
              case 'terrace': {
                const steps = Math.max(2, Math.round(brush.terraceSteps));
                const stepH = Math.max(0.4, 8 / steps);
                const quantized = Math.round(curH / stepH) * stepH;
                nextH = curH + (quantized - curH) * clamp01(strength * 0.85 * w);
                break;
              }
              case 'cliff': {
                const angle = Math.atan2(wz - stroke.startZ, wx - stroke.startX);
                const dirSign = Math.cos(angle) >= 0 ? 1 : -1;
                const ledge = stroke.anchorHeight + dirSign * (strength * 2.2);
                nextH = curH + (ledge - curH) * clamp01(w * 0.55);
                break;
              }
              case 'plateau': {
                const plateauTop = Math.max(stroke.anchorHeight + 2.5, brush.targetHeight);
                const rim = distNorm < 0.62 ? 1 : clamp01((1 - distNorm) / 0.38);
                const desired = curH + (plateauTop - curH) * rim * rim;
                nextH = curH + (desired - curH) * clamp01((isStampTool ? strength * 0.7 : strength) * evalResult.weight);
                break;
              }
              case 'ridge': {
                const n = 1 - Math.abs(hashNoise2D(wx * 0.45, wz * 0.45, brush.seed));
                nextH = curH + Math.max(0, n) * strength * 1.15 * w;
                break;
              }
              case 'crater': {
                const rimDist = Math.abs(distNorm - 0.68);
                const rimBump = Math.exp(-rimDist * rimDist * 28) * 1.9 * strength;
                const bowlDip = (distNorm < 0.55 ? 1 - distNorm / 0.55 : 0) * 2.4 * strength;
                nextH = curH + (rimBump - bowlDip) * evalResult.weight;
                break;
              }
              case 'mountain-stamp': {
                const cone = Math.pow(Math.max(0, 1 - distNorm), 1.45);
                const detail = 0.75 + 0.35 * Math.abs(hashNoise2D(wx * 0.35, wz * 0.35, brush.seed));
                nextH = curH + cone * detail * strength * 3.4 * evalResult.weight;
                break;
              }
            }

            if (!stroke.protectionOptions.editSeaFloor && nextH < prepared.seaFloorCutoff) {
              nextH = Math.max(curH, prepared.seaFloorCutoff);
            }

            if (Math.abs(nextH - curH) > 1e-6) {
              chunk.heights[idx] = nextH;
              chunkTouched = true;
              changedVertexCount += 1;

              let chunkSampleMap = stroke.chunkSamples.get(chunkKey);
              if (!chunkSampleMap) {
                chunkSampleMap = new Map();
                stroke.chunkSamples.set(chunkKey, chunkSampleMap);
              }
              const existing = chunkSampleMap.get(idx);
              if (existing) {
                existing.after = nextH;
              } else {
                chunkSampleMap.set(idx, { before: curH, after: nextH });
              }
            }
          }
        }

        if (chunkTouched) {
          chunk.revision += 1;
          heightField.markChunkDirty(chunkKey);
          modifiedChunks.push(chunkKey);
        }
      }
    }

    return {
      modifiedChunks,
      protection: {
        lockedVertexCount: stroke.protection.lockedVertexCount,
        reasons: { ...stroke.protection.reasons },
      },
      changedVertexCount,
    };
  }

  /**
   * Convenience single-shot stamp/dab helper (begins, applies, and commits one atomic command).
   */
  applySingleStroke(
    project: WorldProject,
    heightField: HeightField,
    cx: number,
    cz: number,
    brush: SculptBrushSettings,
    protectionOptions: SculptProtectionOptions,
    hooks: {
      allocateId: (prefix: string) => string;
      getProject: () => WorldProject;
      setProject: (next: WorldProject) => void;
      onAfterChunksUpdated?: (chunkKeys: string[], placementUpdated: boolean) => void;
    },
  ): CommittedSculptStroke | null {
    this.beginStroke(project, heightField, cx, cz, brush, protectionOptions);
    this.applyDab(project, heightField, cx, cz, 1);
    return this.commitStroke(heightField, hooks);
  }

  commitStroke(
    heightField: HeightField,
    hooks: {
      allocateId: (prefix: string) => string;
      getProject: () => WorldProject;
      setProject: (next: WorldProject) => void;
      onAfterChunksUpdated?: (chunkKeys: string[], placementUpdated: boolean) => void;
    },
  ): CommittedSculptStroke | null {
    const stroke = this.activeStroke;
    this.activeStroke = null;
    if (!stroke || stroke.chunkSamples.size === 0) {
      return null;
    }

    const deltas: ChunkHeightDelta[] = [];
    const affectedChunks: string[] = [];

    for (const [chunkKey, entries] of stroke.chunkSamples.entries()) {
      const count = entries.size;
      if (count === 0) continue;
      const indices = new Uint32Array(count);
      const beforeHeights = new Float32Array(count);
      const afterHeights = new Float32Array(count);
      let i = 0;
      for (const [idx, pair] of entries.entries()) {
        indices[i] = idx;
        beforeHeights[i] = pair.before;
        afterHeights[i] = pair.after;
        i += 1;
      }
      deltas.push({ chunkKey, indices, beforeHeights, afterHeights });
      affectedChunks.push(chunkKey);
    }

    if (deltas.length === 0) return null;

    const currentProj = hooks.getProject();
    const placementUpdates = !stroke.protectionOptions.protectPlacedAssets
      ? this.guard.computePlacementElevationUpdates(
          currentProj.placements,
          stroke.dirtyBounds,
          (x, z) => heightField.getHeightAt(x, z),
        )
      : [];

    const operation: TerrainOperation = {
      id: hooks.allocateId('sculpt'),
      tool: stroke.brush.tool,
      centerX: Number(stroke.startX.toFixed(3)),
      centerZ: Number(stroke.startZ.toFixed(3)),
      radius: Number(stroke.brush.radius.toFixed(3)),
      strength: Number(stroke.brush.strength.toFixed(3)),
      targetHeight:
        stroke.brush.tool === 'set-height' || stroke.brush.tool === 'plateau'
          ? stroke.brush.targetHeight
          : stroke.brush.tool === 'level'
            ? Number(stroke.anchorHeight.toFixed(3))
            : undefined,
      seed: stroke.brush.seed,
      createdAtRev: currentProj.terrain.sculptOperations.length + 1,
    };

    const applyPlacementY = (
      proj: WorldProject,
      updates: readonly PlacementElevationDelta[],
      direction: 'undo' | 'redo',
    ): WorldProject => {
      if (updates.length === 0) return proj;
      const byId = new Map<string, number>();
      for (const u of updates) {
        byId.set(u.placementId, direction === 'undo' ? u.prevY : u.nextY);
      }
      return {
        ...proj,
        placements: proj.placements.map((pl) => {
          const y = byId.get(pl.id);
          return y !== undefined ? { ...pl, position: { ...pl.position, y } } : pl;
        }),
      };
    };

    // Since stroke dabs were already applied live to HeightField, execute records the committed
    // operation/deltas/placements without double-mutating HeightField; undo/redo mutate HeightField cleanly.
    const command: WorldCommand = {
      type: 'terrain-sculpt-stroke',
      label: `Sculpt (${operation.tool})`,
      execute: () => {
        this.nonDestructive.recordAppliedDeltas(deltas, 'redo');
        const p = applyPlacementY(hooks.getProject(), placementUpdates, 'redo');
        hooks.setProject({
          ...p,
          terrain: {
            ...p.terrain,
            sculptOperations: [...p.terrain.sculptOperations, operation],
          },
        });
        hooks.onAfterChunksUpdated?.(affectedChunks, placementUpdates.length > 0);
      },
      undo: () => {
        const touched = applyChunkHeightDeltas(heightField, deltas, 'undo');
        this.nonDestructive.recordAppliedDeltas(deltas, 'undo');
        const p = applyPlacementY(hooks.getProject(), placementUpdates, 'undo');
        hooks.setProject({
          ...p,
          terrain: {
            ...p.terrain,
            sculptOperations: p.terrain.sculptOperations.filter((op) => op.id !== operation.id),
          },
        });
        hooks.onAfterChunksUpdated?.(touched, placementUpdates.length > 0);
      },
      redo: () => {
        const touched = applyChunkHeightDeltas(heightField, deltas, 'redo');
        this.nonDestructive.recordAppliedDeltas(deltas, 'redo');
        const p = applyPlacementY(hooks.getProject(), placementUpdates, 'redo');
        hooks.setProject({
          ...p,
          terrain: {
            ...p.terrain,
            sculptOperations: [...p.terrain.sculptOperations, operation],
          },
        });
        hooks.onAfterChunksUpdated?.(touched, placementUpdates.length > 0);
      },
    };

    return {
      command,
      operation,
      deltas,
      placementUpdates,
      protection: {
        lockedVertexCount: stroke.protection.lockedVertexCount,
        reasons: { ...stroke.protection.reasons },
      },
    };
  }

  cancelStroke(heightField: HeightField): string[] {
    const stroke = this.activeStroke;
    this.activeStroke = null;
    if (!stroke || stroke.chunkSamples.size === 0) return [];
    const reverted: string[] = [];
    for (const [chunkKey, entries] of stroke.chunkSamples.entries()) {
      const chunk = heightField.getChunk(chunkKey);
      if (!chunk) continue;
      for (const [idx, pair] of entries.entries()) {
        chunk.heights[idx] = pair.before;
      }
      chunk.revision += 1;
      heightField.markChunkDirty(chunkKey);
      reverted.push(chunkKey);
    }
    return reverted;
  }
}
