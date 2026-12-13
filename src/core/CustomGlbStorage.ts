import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { CustomGlbAssetInfo } from '../types/lab';

const DB_NAME = 'env-asset-lab-v7-glb-db';
const STORE_NAME = 'glbs';
const DB_VERSION = 1;

interface StoredCustomGlbRecord {
  id: string;
  name: string;
  fileName: string;
  byteLength: number;
  defaultScale: number;
  savedAt: string;
  buffer: ArrayBuffer;
}

export interface LoadedCustomGlb {
  info: CustomGlbAssetInfo;
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
  rawSize: { width: number; height: number; depth: number };
}

const customGlbCache = new Map<string, LoadedCustomGlb>();

function createConfiguredLoader(): GLTFLoader {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  return loader;
}

function openGlbDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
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
    req.onerror = () => reject(req.error || new Error('Failed to open GLB IndexedDB.'));
  });
}

async function putStoredRecord(record: StoredCustomGlbRecord): Promise<void> {
  const db = await openGlbDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to save GLB in IndexedDB.'));
    };
  });
}

async function getAllStoredRecords(): Promise<StoredCustomGlbRecord[]> {
  const db = await openGlbDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => {
      db.close();
      resolve((req.result as StoredCustomGlbRecord[]) || []);
    };
    req.onerror = () => {
      db.close();
      reject(req.error || new Error('Failed to read GLBs from IndexedDB.'));
    };
  });
}

async function getStoredRecord(id: string): Promise<StoredCustomGlbRecord | undefined> {
  const db = await openGlbDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(id);
    req.onsuccess = () => {
      db.close();
      resolve(req.result as StoredCustomGlbRecord | undefined);
    };
    req.onerror = () => {
      db.close();
      reject(req.error || new Error('Failed to read GLB record.'));
    };
  });
}

async function deleteStoredRecord(id: string): Promise<void> {
  const db = await openGlbDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to delete GLB from IndexedDB.'));
    };
  });
}

function parseGlbBuffer(buffer: ArrayBuffer): Promise<GLTF> {
  const loader = createConfiguredLoader();
  return new Promise((resolve, reject) => {
    loader.parse(
      buffer,
      '',
      (gltf) => resolve(gltf),
      (err) => reject(err instanceof Error ? err : new Error(String(err))),
    );
  });
}

function disposeGlbSceneTree(root: THREE.Object3D): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  const texs = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) geos.add(mesh.geometry);
    if (mesh.material) {
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of list) {
        mats.add(mat);
        const rec = mat as unknown as Record<string, unknown>;
        for (const val of Object.values(rec)) {
          if (val && (val as THREE.Texture).isTexture) {
            texs.add(val as THREE.Texture);
          }
        }
      }
    }
  });

  geos.forEach((g) => g.dispose());
  texs.forEach((t) => t.dispose());
  mats.forEach((m) => m.dispose());
}

function inspectAndNormalizeGltf(
  gltf: GLTF,
  meta: {
    id: string;
    name: string;
    fileName: string;
    byteLength: number;
    savedAt: string;
    defaultScaleOverride?: number;
  },
): LoadedCustomGlb {
  const rawScene = gltf.scene || gltf.scenes[0];
  if (!rawScene) {
    throw new Error('GLB contains no 3D scene.');
  }

  rawScene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(rawScene);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();

  if (Number.isFinite(box.min.x) && Number.isFinite(box.max.x) && !box.isEmpty()) {
    box.getSize(size);
    box.getCenter(center);
  } else {
    size.set(1, 1, 1);
    center.set(0, 0, 0);
  }

  // Wrap inside a pivot group so AnimationClip tracks targeting child nodes/bones stay intact
  const normalizedRoot = new THREE.Group();
  normalizedRoot.name = `CustomGLB_${meta.name}`;
  rawScene.position.set(-center.x, -box.min.y, -center.z);
  normalizedRoot.add(rawScene);
  normalizedRoot.updateMatrixWorld(true);

  let triangles = 0;
  let meshes = 0;
  const matSet = new Set<THREE.Material>();
  const texSet = new Set<THREE.Texture>();

  rawScene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      meshes++;
      mesh.castShadow = true;
      mesh.receiveShadow = true;

      const geo = mesh.geometry;
      if (geo) {
        if (geo.index) {
          triangles += Math.round(geo.index.count / 3);
        } else if (geo.attributes.position) {
          triangles += Math.round(geo.attributes.position.count / 3);
        }
      }

      if (mesh.material) {
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of list) {
          matSet.add(mat);
          const rec = mat as unknown as Record<string, unknown>;
          for (const val of Object.values(rec)) {
            if (val && (val as THREE.Texture).isTexture) {
              texSet.add(val as THREE.Texture);
            }
          }
        }
      }
    }
  });

  const rawWidth = Math.max(0.001, Number(size.x.toFixed(3)));
  const rawHeight = Math.max(0.001, Number(size.y.toFixed(3)));
  const rawDepth = Math.max(0.001, Number(size.z.toFixed(3)));
  const maxDim = Math.max(rawWidth, rawHeight, rawDepth);

  let defaultScale = meta.defaultScaleOverride ?? 1;
  if (meta.defaultScaleOverride === undefined) {
    if (maxDim > 18 || maxDim < 0.12) {
      defaultScale = Number((2.5 / maxDim).toFixed(4));
    } else {
      defaultScale = 1;
    }
  }

  const animations = (gltf.animations || []).map((clip, i) => clip.name || `Animation ${i + 1}`);

  return {
    info: {
      id: meta.id,
      name: meta.name,
      fileName: meta.fileName,
      byteLength: meta.byteLength,
      triangles,
      meshes,
      materials: matSet.size,
      textures: texSet.size,
      animations,
      width: rawWidth,
      height: rawHeight,
      depth: rawDepth,
      defaultScale,
      savedAt: meta.savedAt,
    },
    scene: normalizedRoot,
    animations: gltf.animations || [],
    rawSize: { width: rawWidth, height: rawHeight, depth: rawDepth },
  };
}

function cleanDisplayName(fileName: string): string {
  const base = fileName.replace(/\.(glb|gltf)$/i, '').replace(/[_-]+/g, ' ').trim();
  if (!base) return 'Custom GLB';
  return base.slice(0, 48);
}

export async function importGlbFile(file: File): Promise<LoadedCustomGlb> {
  const buffer = await file.arrayBuffer();
  const gltf = await parseGlbBuffer(buffer.slice(0));

  const id = `glb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const savedAt = new Date().toISOString();
  const name = cleanDisplayName(file.name);

  const loaded = inspectAndNormalizeGltf(gltf, {
    id,
    name,
    fileName: file.name,
    byteLength: buffer.byteLength,
    savedAt,
  });

  customGlbCache.set(id, loaded);

  try {
    await putStoredRecord({
      id,
      name,
      fileName: file.name,
      byteLength: buffer.byteLength,
      defaultScale: loaded.info.defaultScale,
      savedAt,
      buffer,
    });
  } catch (err) {
    console.warn('IndexedDB persistence skipped:', err);
  }

  return loaded;
}

export async function hydrateCustomGlbs(): Promise<CustomGlbAssetInfo[]> {
  try {
    const records = await getAllStoredRecords();
    records.sort((a, b) => b.savedAt.localeCompare(a.savedAt));

    for (const rec of records) {
      if (customGlbCache.has(rec.id)) continue;
      try {
        const gltf = await parseGlbBuffer(rec.buffer.slice(0));
        const loaded = inspectAndNormalizeGltf(gltf, {
          id: rec.id,
          name: rec.name,
          fileName: rec.fileName,
          byteLength: rec.byteLength,
          savedAt: rec.savedAt,
          defaultScaleOverride: rec.defaultScale,
        });
        customGlbCache.set(rec.id, loaded);
      } catch (err) {
        console.warn(`Failed to parse stored GLB "${rec.name}":`, err);
      }
    }
  } catch (err) {
    console.warn('Failed to hydrate custom GLBs from IndexedDB:', err);
  }
  return listCachedCustomGlbs();
}

export async function updateCustomGlbMeta(
  id: string,
  patch: { name?: string; defaultScale?: number },
): Promise<CustomGlbAssetInfo | null> {
  const cached = customGlbCache.get(id);
  if (!cached) return null;

  if (typeof patch.name === 'string' && patch.name.trim()) {
    cached.info.name = patch.name.trim().slice(0, 48);
  }
  if (typeof patch.defaultScale === 'number' && Number.isFinite(patch.defaultScale) && patch.defaultScale > 0) {
    cached.info.defaultScale = Number(Math.min(100, Math.max(0.001, patch.defaultScale)).toFixed(4));
  }

  try {
    const rec = await getStoredRecord(id);
    if (rec) {
      rec.name = cached.info.name;
      rec.defaultScale = cached.info.defaultScale;
      await putStoredRecord(rec);
    }
  } catch (err) {
    console.warn('Failed to update stored GLB metadata:', err);
  }

  return { ...cached.info };
}

export async function deleteCustomGlb(id: string): Promise<void> {
  const cached = customGlbCache.get(id);
  if (cached) {
    disposeGlbSceneTree(cached.scene);
    customGlbCache.delete(id);
  }
  try {
    await deleteStoredRecord(id);
  } catch (err) {
    console.warn('Failed to delete GLB from IndexedDB:', err);
  }
}

export function getCachedCustomGlb(id?: string): LoadedCustomGlb | undefined {
  if (!id) return undefined;
  return customGlbCache.get(id);
}

export async function getCustomGlbBinaryBuffer(id: string): Promise<ArrayBuffer | null> {
  try {
    const rec = await getStoredRecord(id);
    return rec ? rec.buffer.slice(0) : null;
  } catch {
    return null;
  }
}

export function listCachedCustomGlbs(): CustomGlbAssetInfo[] {
  return Array.from(customGlbCache.values())
    .map((entry) => ({ ...entry.info }))
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
