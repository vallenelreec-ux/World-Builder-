import type { IslandDefinition } from '../types/world';
import type { HeightField } from './HeightField';
import { prepareIslandMaskEntries } from './IslandMaskBuilder';

export interface ChunkHeightDelta {
  chunkKey: string;
  indices: Uint32Array;
  beforeHeights: Float32Array;
  afterHeights: Float32Array;
}

export interface LockedSculptZone {
  id: string;
  name: string;
  centerX: number;
  centerZ: number;
  radius: number;
}

export interface NonDestructiveSnapshot {
  chunkDeltas: Record<string, Array<{ index: number; delta: number }>>;
  lockedZones: LockedSculptZone[];
}

export function applyChunkHeightDeltas(
  heightField: HeightField,
  deltas: readonly ChunkHeightDelta[],
  direction: 'undo' | 'redo',
): string[] {
  const touched: string[] = [];
  for (const delta of deltas) {
    const chunk = heightField.getChunk(delta.chunkKey);
    if (!chunk) continue;
    const source = direction === 'undo' ? delta.beforeHeights : delta.afterHeights;
    for (let i = 0; i < delta.indices.length; i++) {
      const idx = delta.indices[i];
      if (idx < chunk.heights.length) {
        chunk.heights[idx] = source[i];
      }
    }
    chunk.revision += 1;
    heightField.markChunkDirty(delta.chunkKey);
    touched.push(delta.chunkKey);
  }
  return touched;
}

/**
 * Maintains sparse manual sculpt offsets separate from procedural island generation,
 * allowing island outlines to be regenerated non-destructively while preserving
 * manual terrain sculpting and locked regions.
 */
export class NonDestructiveLayer {
  private deltaMap = new Map<string, Map<number, number>>();
  private lockedZones: LockedSculptZone[] = [];

  clear(): void {
    this.deltaMap.clear();
    this.lockedZones = [];
  }

  getLockedZones(): LockedSculptZone[] {
    return this.lockedZones.map((z) => ({ ...z }));
  }

  addLockedZone(zone: LockedSculptZone): void {
    this.lockedZones = [...this.lockedZones.filter((z) => z.id !== zone.id), { ...zone }];
  }

  removeLockedZone(id: string): void {
    this.lockedZones = this.lockedZones.filter((z) => z.id !== id);
  }

  isPointInLockedZone(wx: number, wz: number): boolean {
    for (const z of this.lockedZones) {
      const dx = wx - z.centerX;
      const dz = wz - z.centerZ;
      if (dx * dx + dz * dz <= z.radius * z.radius) {
        return true;
      }
    }
    return false;
  }

  recordAppliedDeltas(
    deltas: readonly ChunkHeightDelta[],
    direction: 'undo' | 'redo',
  ): void {
    for (const chunkDelta of deltas) {
      let chunkEntries = this.deltaMap.get(chunkDelta.chunkKey);
      if (!chunkEntries) {
        chunkEntries = new Map<number, number>();
        this.deltaMap.set(chunkDelta.chunkKey, chunkEntries);
      }

      for (let i = 0; i < chunkDelta.indices.length; i++) {
        const idx = chunkDelta.indices[i];
        const stepDelta =
          direction === 'redo'
            ? chunkDelta.afterHeights[i] - chunkDelta.beforeHeights[i]
            : chunkDelta.beforeHeights[i] - chunkDelta.afterHeights[i];
        const nextTotal = (chunkEntries.get(idx) ?? 0) + stepDelta;
        if (Math.abs(nextTotal) < 1e-6) {
          chunkEntries.delete(idx);
        } else {
          chunkEntries.set(idx, nextTotal);
        }
      }

      if (chunkEntries.size === 0) {
        this.deltaMap.delete(chunkDelta.chunkKey);
      }
    }
  }

  getDeltaAtChunkVertex(chunkKey: string, index: number): number {
    return this.deltaMap.get(chunkKey)?.get(index) ?? 0;
  }

  getModifiedVertexCount(): number {
    let total = 0;
    for (const entries of this.deltaMap.values()) {
      total += entries.size;
    }
    return total;
  }

  repopulateBasePreservingManualEdits(
    heightField: HeightField,
    islands: readonly IslandDefinition[],
    preserveManualEdits = true,
  ): string[] {
    const prepared = prepareIslandMaskEntries(islands);
    const updatedKeys: string[] = [];

    for (const chunk of heightField.getAllChunks()) {
      const manual = preserveManualEdits ? this.deltaMap.get(chunk.key) : undefined;
      for (let r = 0; r < chunk.rows; r++) {
        const wz = chunk.originZ + r * chunk.stepZ;
        for (let c = 0; c < chunk.cols; c++) {
          const wx = chunk.originX + c * chunk.stepX;
          const idx = r * chunk.cols + c;
          const baseH = heightField.sampleProceduralBaseHeight(wx, wz, prepared);
          const offset = manual?.get(idx) ?? 0;
          chunk.heights[idx] = baseH + offset;
        }
      }
      chunk.revision += 1;
      heightField.markChunkDirty(chunk.key);
      updatedKeys.push(chunk.key);
    }

    return updatedKeys;
  }

  exportSnapshot(): NonDestructiveSnapshot {
    const chunkDeltas: Record<string, Array<{ index: number; delta: number }>> = {};
    for (const [key, map] of this.deltaMap.entries()) {
      chunkDeltas[key] = Array.from(map.entries()).map(([index, delta]) => ({ index, delta }));
    }
    return {
      chunkDeltas,
      lockedZones: this.getLockedZones(),
    };
  }

  importSnapshot(snapshot: NonDestructiveSnapshot): void {
    this.deltaMap.clear();
    for (const [key, entries] of Object.entries(snapshot.chunkDeltas)) {
      const map = new Map<number, number>();
      for (const e of entries) {
        if (Math.abs(e.delta) >= 1e-6) map.set(e.index, e.delta);
      }
      if (map.size > 0) this.deltaMap.set(key, map);
    }
    this.lockedZones = snapshot.lockedZones.map((z) => ({ ...z }));
  }
}
