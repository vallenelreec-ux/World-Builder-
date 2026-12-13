import { createRng } from '../core/SeededRandom';
import type { IslandDefinition, TerrainChunkDocument, WorldSettings } from '../types/world';
import {
  prepareIslandMaskEntries,
  samplePreparedIslandMaskAt,
  type PreparedIslandMaskEntry,
} from './IslandMaskBuilder';

export interface TerrainChunkMeta {
  key: string;
  cx: number;
  cz: number;
  originX: number;
  originZ: number;
  spanX: number;
  spanZ: number;
  cols: number;
  rows: number;
  stepX: number;
  stepZ: number;
  revision: number;
}

export interface TerrainChunkData extends TerrainChunkMeta {
  heights: Float32Array;
}

export interface WorldRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (Math.abs(edge1 - edge0) < 1e-6) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function makeChunkKey(cx: number, cz: number): string {
  return `chunk_${cx}_${cz}`;
}

export class HeightField {
  public readonly width: number;
  public readonly length: number;
  public readonly cellSize: number;
  public readonly chunkSize: number;
  public readonly seaLevel: number;
  public readonly seed: number;
  public readonly chunksX: number;
  public readonly chunksZ: number;
  public readonly minWorldX: number;
  public readonly minWorldZ: number;

  private chunks = new Map<string, TerrainChunkData>();
  private dirtyChunks = new Set<string>();
  private phaseOffsets: { p1: number; p2: number; p3: number; p4: number };

  constructor(settings: Pick<WorldSettings, 'width' | 'length' | 'cellSize' | 'chunkSize' | 'seaLevel' | 'seed'>) {
    this.width = Math.max(32, settings.width);
    this.length = Math.max(32, settings.length);
    this.cellSize = Math.max(0.25, settings.cellSize);
    this.chunkSize = Math.max(16, settings.chunkSize);
    this.seaLevel = Number.isFinite(settings.seaLevel) ? settings.seaLevel : 0;
    this.seed = Math.trunc(settings.seed);
    this.chunksX = Math.max(1, Math.ceil(this.width / this.chunkSize));
    this.chunksZ = Math.max(1, Math.ceil(this.length / this.chunkSize));
    this.minWorldX = -this.width * 0.5;
    this.minWorldZ = -this.length * 0.5;

    const rng = createRng(this.seed);
    this.phaseOffsets = {
      p1: rng() * Math.PI * 2,
      p2: rng() * Math.PI * 2,
      p3: rng() * Math.PI * 2,
      p4: rng() * Math.PI * 2,
    };

    this.allocateEmptyChunks();
  }

  private allocateEmptyChunks(): void {
    this.chunks.clear();
    this.dirtyChunks.clear();

    for (let cz = 0; cz < this.chunksZ; cz++) {
      const originZ = this.minWorldZ + cz * this.chunkSize;
      const endZ = Math.min(this.minWorldZ + this.length, originZ + this.chunkSize);
      const spanZ = Math.max(this.cellSize, endZ - originZ);
      const rows = Math.max(2, Math.ceil(spanZ / this.cellSize) + 1);
      const stepZ = spanZ / (rows - 1);

      for (let cx = 0; cx < this.chunksX; cx++) {
        const originX = this.minWorldX + cx * this.chunkSize;
        const endX = Math.min(this.minWorldX + this.width, originX + this.chunkSize);
        const spanX = Math.max(this.cellSize, endX - originX);
        const cols = Math.max(2, Math.ceil(spanX / this.cellSize) + 1);
        const stepX = spanX / (cols - 1);

        const key = makeChunkKey(cx, cz);
        const heights = new Float32Array(cols * rows);
        heights.fill(this.seaLevel - 3.6);

        this.chunks.set(key, {
          key,
          cx,
          cz,
          originX,
          originZ,
          spanX,
          spanZ,
          cols,
          rows,
          stepX,
          stepZ,
          revision: 1,
          heights,
        });
        this.dirtyChunks.add(key);
      }
    }
  }

  getChunk(key: string): TerrainChunkData | undefined {
    return this.chunks.get(key);
  }

  getAllChunks(): TerrainChunkData[] {
    return Array.from(this.chunks.values());
  }

  getChunkKeys(): string[] {
    return Array.from(this.chunks.keys());
  }

  getDirtyChunkKeys(): string[] {
    return Array.from(this.dirtyChunks);
  }

  clearDirtyChunks(keys?: readonly string[]): void {
    if (!keys) {
      this.dirtyChunks.clear();
      return;
    }
    for (const k of keys) this.dirtyChunks.delete(k);
  }

  markChunkDirty(key: string): void {
    if (this.chunks.has(key)) this.dirtyChunks.add(key);
  }

  /**
   * Computes deterministic base elevation from multi-island SDF masks & world seed.
   */
  sampleProceduralBaseHeight(
    wx: number,
    wz: number,
    preparedIslands: readonly PreparedIslandMaskEntry[],
  ): number {
    const mask = samplePreparedIslandMaskAt(wx, wz, preparedIslands);
    const { p1, p2, p3, p4 } = this.phaseOffsets;

    const fbm =
      0.64 * Math.sin(wx * 0.055 + p1) * Math.cos(wz * 0.052 + p2) +
      0.38 * Math.sin((wx + wz) * 0.095 + p3) +
      0.24 * Math.cos((wx - wz) * 0.14 + p4) +
      0.12 * Math.sin(wx * 0.24 + wz * 0.21 + p2);

    const interiorDepth = Math.max(0, -mask.signedDistance);
    const ridgeRise = (1 - Math.exp(-interiorDepth / 18)) * 3.1;
    const beachLift = smoothstep(0.0, 1.0, mask.landFactor) * 0.65;
    const landElevation = this.seaLevel + 0.35 + beachLift + ridgeRise + fbm * (0.45 + 0.55 * smoothstep(2, 14, interiorDepth));

    // Ocean shelf slopes smoothly down as distance increases outside coast
    const shelfMask = 1 - smoothstep(0, 26, Math.max(0, mask.signedDistance));
    const seaFloor = this.seaLevel - 3.8 + shelfMask * 2.4 + fbm * 0.18;

    return lerp(seaFloor, Math.max(this.seaLevel + 0.22, landElevation), mask.landFactor);
  }

  populateFromIslands(islands: readonly IslandDefinition[]): void {
    const prepared = prepareIslandMaskEntries(islands);
    for (const chunk of this.chunks.values()) {
      for (let r = 0; r < chunk.rows; r++) {
        const wz = chunk.originZ + r * chunk.stepZ;
        for (let c = 0; c < chunk.cols; c++) {
          const wx = chunk.originX + c * chunk.stepX;
          chunk.heights[r * chunk.cols + c] = this.sampleProceduralBaseHeight(wx, wz, prepared);
        }
      }
      chunk.revision += 1;
      this.dirtyChunks.add(chunk.key);
    }
  }

  loadFromChunkBuffers(
    buffers: Readonly<Record<string, ArrayBuffer>>,
    chunkDocs?: readonly TerrainChunkDocument[],
  ): boolean {
    let loadedAny = false;
    const docByKey = new Map<string, TerrainChunkDocument>();
    if (chunkDocs) {
      for (const d of chunkDocs) docByKey.set(d.key, d);
    }

    for (const chunk of this.chunks.values()) {
      const buf = buffers[chunk.key];
      if (!buf) continue;
      const incoming = new Float32Array(buf);
      if (incoming.length !== chunk.heights.length) continue;
      chunk.heights.set(incoming);
      const doc = docByKey.get(chunk.key);
      if (doc) chunk.revision = doc.revision;
      this.dirtyChunks.add(chunk.key);
      loadedAny = true;
    }
    return loadedAny;
  }

  exportChunkBuffers(): {
    buffers: Record<string, ArrayBuffer>;
    docs: TerrainChunkDocument[];
  } {
    const buffers: Record<string, ArrayBuffer> = {};
    const docs: TerrainChunkDocument[] = [];
    for (const chunk of this.chunks.values()) {
      const copy = new Float32Array(chunk.heights.length);
      copy.set(chunk.heights);
      buffers[chunk.key] = copy.buffer;
      docs.push({
        key: chunk.key,
        cx: chunk.cx,
        cz: chunk.cz,
        gridCols: chunk.cols,
        gridRows: chunk.rows,
        byteLength: copy.byteLength,
        revision: chunk.revision,
      });
    }
    return { buffers, docs };
  }

  /**
   * Bilinearly samples height at arbitrary world coordinate (wx, wz).
   */
  getHeightAt(wx: number, wz: number): number {
    const clampedX = Math.max(this.minWorldX, Math.min(this.minWorldX + this.width, wx));
    const clampedZ = Math.max(this.minWorldZ, Math.min(this.minWorldZ + this.length, wz));

    const cx = Math.min(this.chunksX - 1, Math.max(0, Math.floor((clampedX - this.minWorldX) / this.chunkSize)));
    const cz = Math.min(this.chunksZ - 1, Math.max(0, Math.floor((clampedZ - this.minWorldZ) / this.chunkSize)));
    const chunk = this.chunks.get(makeChunkKey(cx, cz));
    if (!chunk) return this.seaLevel - 3.6;

    const fx = clamp01((clampedX - chunk.originX) / chunk.spanX) * (chunk.cols - 1);
    const fz = clamp01((clampedZ - chunk.originZ) / chunk.spanZ) * (chunk.rows - 1);

    const c0 = Math.min(chunk.cols - 2, Math.max(0, Math.floor(fx)));
    const r0 = Math.min(chunk.rows - 2, Math.max(0, Math.floor(fz)));
    const c1 = c0 + 1;
    const r1 = r0 + 1;

    const tx = fx - c0;
    const tz = fz - r0;

    const h00 = chunk.heights[r0 * chunk.cols + c0];
    const h10 = chunk.heights[r0 * chunk.cols + c1];
    const h01 = chunk.heights[r1 * chunk.cols + c0];
    const h11 = chunk.heights[r1 * chunk.cols + c1];

    const h0 = lerp(h00, h10, tx);
    const h1 = lerp(h01, h11, tx);
    return lerp(h0, h1, tz);
  }

  /**
   * Returns all chunks intersecting a world rectangle (expanded by seam epsilon so shared
   * border vertices stay 100% synchronized across neighboring chunks).
   */
  getChunksInRect(rect: WorldRect): TerrainChunkData[] {
    const eps = 1e-4;
    const minCx = Math.max(0, Math.floor((rect.minX - eps - this.minWorldX) / this.chunkSize));
    const maxCx = Math.min(this.chunksX - 1, Math.floor((rect.maxX + eps - this.minWorldX) / this.chunkSize));
    const minCz = Math.max(0, Math.floor((rect.minZ - eps - this.minWorldZ) / this.chunkSize));
    const maxCz = Math.min(this.chunksZ - 1, Math.floor((rect.maxZ + eps - this.minWorldZ) / this.chunkSize));

    const out: TerrainChunkData[] = [];
    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const chunk = this.chunks.get(makeChunkKey(cx, cz));
        if (chunk) out.push(chunk);
      }
    }
    return out;
  }

  /**
   * Applies a height evaluation/modification callback over all chunk vertices intersecting `rect`,
   * updating shared seam vertices cleanly across every intersecting chunk and marking only those
   * chunks dirty. Returns the list of modified chunk keys.
   */
  modifyRect(
    rect: WorldRect,
    mutator: (wx: number, wz: number, currentHeight: number) => number,
  ): string[] {
    const affected = this.getChunksInRect(rect);
    const modifiedKeys: string[] = [];
    const eps = 1e-4;

    for (const chunk of affected) {
      let chunkChanged = false;
      for (let r = 0; r < chunk.rows; r++) {
        const wz = chunk.originZ + r * chunk.stepZ;
        if (wz < rect.minZ - eps || wz > rect.maxZ + eps) continue;
        for (let c = 0; c < chunk.cols; c++) {
          const wx = chunk.originX + c * chunk.stepX;
          if (wx < rect.minX - eps || wx > rect.maxX + eps) continue;
          const idx = r * chunk.cols + c;
          const prev = chunk.heights[idx];
          const next = mutator(wx, wz, prev);
          if (Math.abs(next - prev) > 1e-6) {
            chunk.heights[idx] = next;
            chunkChanged = true;
          }
        }
      }
      if (chunkChanged) {
        chunk.revision += 1;
        this.dirtyChunks.add(chunk.key);
        modifiedKeys.push(chunk.key);
      }
    }

    return modifiedKeys;
  }
}
