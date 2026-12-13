export type RngFn = () => number;

/**
 * Deterministic Mulberry32 PRNG.
 * Given the same 32-bit integer seed, always yields the exact same sequence.
 */
export function createRng(seed: number): RngFn {
  let a = seed | 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic 32-bit integer hash combiner.
 */
export function hashSeed(a: number, b: number): number {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 1, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  return (h ^ (h >>> 12)) | 0;
}

export function deriveSeed(...parts: number[]): number {
  let acc = 0x517cc1b7;
  for (let i = 0; i < parts.length; i++) {
    acc = hashSeed(acc, parts[i]);
  }
  return acc >>> 0;
}

/**
 * Generates deterministic, non-timestamp-based stable entity IDs.
 * Format: `${prefix}-${seedHex}-${counterPadded}-${hash4}`
 */
export function createStableId(prefix: string, counter: number, seed: number): string {
  const cleanPrefix = prefix.trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'ent';
  const c = Math.max(0, Math.trunc(counter));
  const s = (Math.trunc(seed) >>> 0).toString(36);
  const tag = (deriveSeed(c + 1, Math.trunc(seed)) & 0xffff).toString(16).padStart(4, '0');
  return `${cleanPrefix}-${s}-${String(c).padStart(4, '0')}-${tag}`;
}

export interface StableIdSequence {
  next: (prefix: string) => string;
  currentCount: () => number;
}

export function createStableIdSequence(seed: number, startCounter = 1): StableIdSequence {
  let counter = Math.max(1, Math.trunc(startCounter));
  return {
    next: (prefix: string) => {
      const id = createStableId(prefix, counter, seed);
      counter++;
      return id;
    },
    currentCount: () => counter,
  };
}

