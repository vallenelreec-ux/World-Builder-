import * as THREE from 'three';
import { categorizeAnimationName, type AnimationCategory } from './animationCatalog';

export interface SavedAnimationStockEntry {
  id: string;
  name: string;
  category: Exclude<AnimationCategory, 'all'>;
  duration: number;
  trackCount: number;
  sourceGlbName: string;
  savedAt: string;
}

interface SavedAnimationStockRecord extends SavedAnimationStockEntry {
  clipJson: ReturnType<typeof THREE.AnimationClip.toJSON>;
}

const DB_NAME = 'iwstudio-animation-stock-v1';
const DB_VERSION = 1;
const STORE_NAME = 'clips';

const stockCache = new Map<string, { entry: SavedAnimationStockEntry; clip: THREE.AnimationClip }>();

function openStockDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open animation stock DB'));
  });
}

function toEntry(rec: SavedAnimationStockRecord): SavedAnimationStockEntry {
  return {
    id: rec.id,
    name: rec.name,
    category: rec.category,
    duration: rec.duration,
    trackCount: rec.trackCount,
    sourceGlbName: rec.sourceGlbName,
    savedAt: rec.savedAt,
  };
}

function makeStockId(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `anim-${slug || 'clip'}`;
}

export async function hydrateAnimationStock(): Promise<SavedAnimationStockEntry[]> {
  try {
    const db = await openStockDb();
    const records = await new Promise<SavedAnimationStockRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as SavedAnimationStockRecord[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();

    stockCache.clear();
    const entries: SavedAnimationStockEntry[] = [];
    for (const rec of records) {
      try {
        const clip = THREE.AnimationClip.parse(rec.clipJson);
        const entry = toEntry(rec);
        stockCache.set(entry.id, { entry, clip });
        entries.push(entry);
      } catch {
        // Skip malformed record
      }
    }
    return entries.sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return listStockAnimations();
  }
}

export function listStockAnimations(): SavedAnimationStockEntry[] {
  return Array.from(stockCache.values())
    .map((v) => v.entry)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function getStockAnimationClip(id: string): THREE.AnimationClip | undefined {
  return stockCache.get(id)?.clip;
}

export function getAllStockAnimationClips(): Array<{
  entry: SavedAnimationStockEntry;
  clip: THREE.AnimationClip;
}> {
  return Array.from(stockCache.values());
}

export async function saveClipToAnimationStock(
  clip: THREE.AnimationClip,
  sourceGlbName: string,
): Promise<SavedAnimationStockEntry> {
  const name = (clip.name || 'Animation').trim();
  const id = makeStockId(name);
  const record: SavedAnimationStockRecord = {
    id,
    name,
    category: categorizeAnimationName(name),
    duration: clip.duration,
    trackCount: clip.tracks.length,
    sourceGlbName,
    savedAt: new Date().toISOString(),
    clipJson: THREE.AnimationClip.toJSON(clip),
  };

  const parsedClip = THREE.AnimationClip.parse(record.clipJson);
  const entry = toEntry(record);
  stockCache.set(id, { entry, clip: parsedClip });

  try {
    const db = await openStockDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Keep in-memory cache even if IndexedDB is unavailable (e.g. headless tests)
  }

  return entry;
}

export async function saveBatchToAnimationStock(
  clips: readonly THREE.AnimationClip[],
  sourceGlbName: string,
): Promise<number> {
  let saved = 0;
  for (const clip of clips) {
    await saveClipToAnimationStock(clip, sourceGlbName);
    saved += 1;
  }
  return saved;
}

export async function deleteFromAnimationStock(id: string): Promise<void> {
  stockCache.delete(id);
  try {
    const db = await openStockDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore storage error
  }
}
