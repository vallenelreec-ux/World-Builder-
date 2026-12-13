import type {
  WorldProject,
  WorldProjectBinaryPayload,
  WorldProjectSummary,
} from '../types/world';

const DB_NAME = 'island-world-studio-v8-db';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const STORE_CHUNKS = 'chunks';
const STORE_RECOVERY = 'recovery';
const STORE_RECOVERY_CHUNKS = 'recovery_chunks';

interface StoredProjectRecord {
  id: string;
  projectJson: string;
  updatedAt: string;
  chunkKeys: string[];
  summary: Omit<WorldProjectSummary, 'hasRecovery'>;
}

interface StoredChunkRecord {
  storageKey: string;
  projectId: string;
  chunkKey: string;
  buffer: ArrayBuffer;
}

interface StoredRecoveryRecord {
  id: string;
  projectJson: string;
  savedAt: string;
  chunkKeys: string[];
}

export interface StorageFaultHook {
  beforeCommitPut?: (projectId: string) => void;
  beforeChunkWrite?: (projectId: string, chunkKey: string) => void;
}

export interface WorldProjectStorageBackend {
  saveProject(
    payload: WorldProjectBinaryPayload,
    faultHook?: StorageFaultHook,
  ): Promise<void>;
  loadProject(id: string): Promise<WorldProjectBinaryPayload | null>;
  saveRecovery(
    payload: WorldProjectBinaryPayload,
    faultHook?: StorageFaultHook,
  ): Promise<string>;
  loadRecovery(id: string): Promise<WorldProjectBinaryPayload | null>;
  clearRecovery(id: string): Promise<void>;
  listProjects(): Promise<WorldProjectSummary[]>;
  deleteProject(id: string): Promise<void>;
}

function makeChunkStorageKey(projectId: string, chunkKey: string): string {
  return `${projectId}::${chunkKey}`;
}

function makeSummary(project: WorldProject): Omit<WorldProjectSummary, 'hasRecovery'> {
  return {
    id: project.metadata.id,
    name: project.metadata.name,
    width: project.settings.width,
    length: project.settings.length,
    islandCount: project.islands.length,
    placementCount: project.placements.length,
    updatedAt: project.metadata.updatedAt,
  };
}

function cloneArrayBuffer(buf: ArrayBuffer): ArrayBuffer {
  return buf.slice(0);
}

function openWorldDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this environment.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_CHUNKS)) {
        const chunkStore = db.createObjectStore(STORE_CHUNKS, { keyPath: 'storageKey' });
        chunkStore.createIndex('byProject', 'projectId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_RECOVERY)) {
        db.createObjectStore(STORE_RECOVERY, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_RECOVERY_CHUNKS)) {
        const recChunkStore = db.createObjectStore(STORE_RECOVERY_CHUNKS, { keyPath: 'storageKey' });
        recChunkStore.createIndex('byProject', 'projectId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open WorldProject IndexedDB.'));
  });
}

function deleteIndexKeysInTx(
  store: IDBObjectStore,
  projectId: string,
  onDone: () => void,
  onError: (err: unknown) => void,
): void {
  const idx = store.index('byProject');
  const keyReq = idx.getAllKeys(IDBKeyRange.only(projectId));
  keyReq.onsuccess = () => {
    const keys = keyReq.result || [];
    for (const k of keys) {
      store.delete(k);
    }
    onDone();
  };
  keyReq.onerror = () => onError(keyReq.error || new Error('Failed to query project chunk keys.'));
}

export class IndexedDbWorldProjectBackend implements WorldProjectStorageBackend {
  async saveProject(payload: WorldProjectBinaryPayload, faultHook?: StorageFaultHook): Promise<void> {
    const db = await openWorldDatabase();
    const projectId = payload.project.metadata.id;
    const chunkEntries = Object.entries(payload.chunkBuffers);
    const projectJson = JSON.stringify(payload.project);

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_PROJECTS, STORE_CHUNKS, STORE_RECOVERY, STORE_RECOVERY_CHUNKS], 'readwrite');
      const projectStore = tx.objectStore(STORE_PROJECTS);
      const chunkStore = tx.objectStore(STORE_CHUNKS);
      const recoveryStore = tx.objectStore(STORE_RECOVERY);
      const recoveryChunkStore = tx.objectStore(STORE_RECOVERY_CHUNKS);

      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        const err = tx.error || new Error('IndexedDB transaction failed while saving WorldProject.');
        db.close();
        reject(err);
      };
      tx.onabort = () => {
        const err = tx.error || new Error('IndexedDB transaction aborted while saving WorldProject.');
        db.close();
        reject(err);
      };

      const abortWith = (err: unknown) => {
        try {
          tx.abort();
        } catch {
          // ignore if already aborting
        }
        reject(err instanceof Error ? err : new Error(String(err)));
      };

      try {
        deleteIndexKeysInTx(
          chunkStore,
          projectId,
          () => {
            try {
              for (const [chunkKey, buf] of chunkEntries) {
                faultHook?.beforeChunkWrite?.(projectId, chunkKey);
                const rec: StoredChunkRecord = {
                  storageKey: makeChunkStorageKey(projectId, chunkKey),
                  projectId,
                  chunkKey,
                  buffer: cloneArrayBuffer(buf),
                };
                chunkStore.put(rec);
              }
              faultHook?.beforeCommitPut?.(projectId);
              const projectRecord: StoredProjectRecord = {
                id: projectId,
                projectJson,
                updatedAt: payload.project.metadata.updatedAt,
                chunkKeys: chunkEntries.map(([k]) => k),
                summary: makeSummary(payload.project),
              };
              projectStore.put(projectRecord);
              // Clear stale recovery snapshot atomically inside same successful commit transaction
              recoveryStore.delete(projectId);
              deleteIndexKeysInTx(recoveryChunkStore, projectId, () => undefined, abortWith);
            } catch (err) {
              abortWith(err);
            }
          },
          abortWith,
        );
      } catch (err) {
        abortWith(err);
      }
    });
  }

  async loadProject(id: string): Promise<WorldProjectBinaryPayload | null> {
    const db = await openWorldDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_PROJECTS, STORE_CHUNKS], 'readonly');
      const projectReq = tx.objectStore(STORE_PROJECTS).get(id);
      const chunksReq = tx.objectStore(STORE_CHUNKS).index('byProject').getAll(IDBKeyRange.only(id));

      tx.oncomplete = () => {
        const rec = projectReq.result as StoredProjectRecord | undefined;
        db.close();
        if (!rec) {
          resolve(null);
          return;
        }
        const project = JSON.parse(rec.projectJson) as WorldProject;
        const chunkRecords = (chunksReq.result as StoredChunkRecord[]) || [];
        const chunkBuffers: Record<string, ArrayBuffer> = {};
        for (const c of chunkRecords) {
          chunkBuffers[c.chunkKey] = cloneArrayBuffer(c.buffer);
        }
        resolve({ project, chunkBuffers });
      };
      tx.onerror = () => {
        const err = tx.error || new Error('Failed to load WorldProject from IndexedDB.');
        db.close();
        reject(err);
      };
    });
  }

  async saveRecovery(payload: WorldProjectBinaryPayload, faultHook?: StorageFaultHook): Promise<string> {
    const db = await openWorldDatabase();
    const projectId = payload.project.metadata.id;
    const savedAt = new Date().toISOString();
    const chunkEntries = Object.entries(payload.chunkBuffers);
    const projectJson = JSON.stringify(payload.project);

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_RECOVERY, STORE_RECOVERY_CHUNKS], 'readwrite');
      const recStore = tx.objectStore(STORE_RECOVERY);
      const recChunkStore = tx.objectStore(STORE_RECOVERY_CHUNKS);

      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        const err = tx.error || new Error('Failed to save autosave recovery snapshot.');
        db.close();
        reject(err);
      };
      tx.onabort = () => {
        const err = tx.error || new Error('Autosave recovery transaction aborted.');
        db.close();
        reject(err);
      };

      const abortWith = (err: unknown) => {
        try {
          tx.abort();
        } catch {
          // ignore
        }
        reject(err instanceof Error ? err : new Error(String(err)));
      };

      deleteIndexKeysInTx(
        recChunkStore,
        projectId,
        () => {
          try {
            for (const [chunkKey, buf] of chunkEntries) {
              faultHook?.beforeChunkWrite?.(projectId, chunkKey);
              recChunkStore.put({
                storageKey: makeChunkStorageKey(projectId, chunkKey),
                projectId,
                chunkKey,
                buffer: cloneArrayBuffer(buf),
              } satisfies StoredChunkRecord);
            }
            faultHook?.beforeCommitPut?.(projectId);
            recStore.put({
              id: projectId,
              projectJson,
              savedAt,
              chunkKeys: chunkEntries.map(([k]) => k),
            } satisfies StoredRecoveryRecord);
          } catch (err) {
            abortWith(err);
          }
        },
        abortWith,
      );
    });

    return savedAt;
  }

  async loadRecovery(id: string): Promise<WorldProjectBinaryPayload | null> {
    const db = await openWorldDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_RECOVERY, STORE_RECOVERY_CHUNKS], 'readonly');
      const recReq = tx.objectStore(STORE_RECOVERY).get(id);
      const chunkReq = tx.objectStore(STORE_RECOVERY_CHUNKS).index('byProject').getAll(IDBKeyRange.only(id));

      tx.oncomplete = () => {
        const rec = recReq.result as StoredRecoveryRecord | undefined;
        db.close();
        if (!rec) {
          resolve(null);
          return;
        }
        const project = JSON.parse(rec.projectJson) as WorldProject;
        const chunkRecords = (chunkReq.result as StoredChunkRecord[]) || [];
        const chunkBuffers: Record<string, ArrayBuffer> = {};
        for (const c of chunkRecords) {
          chunkBuffers[c.chunkKey] = cloneArrayBuffer(c.buffer);
        }
        resolve({ project, chunkBuffers });
      };
      tx.onerror = () => {
        const err = tx.error || new Error('Failed to load autosave recovery snapshot.');
        db.close();
        reject(err);
      };
    });
  }

  async clearRecovery(id: string): Promise<void> {
    const db = await openWorldDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_RECOVERY, STORE_RECOVERY_CHUNKS], 'readwrite');
      tx.objectStore(STORE_RECOVERY).delete(id);
      deleteIndexKeysInTx(
        tx.objectStore(STORE_RECOVERY_CHUNKS),
        id,
        () => undefined,
        (err) => {
          try {
            tx.abort();
          } catch {
            // ignore
          }
          reject(err);
        },
      );
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        const err = tx.error || new Error('Failed to clear autosave recovery snapshot.');
        db.close();
        reject(err);
      };
    });
  }

  async listProjects(): Promise<WorldProjectSummary[]> {
    const db = await openWorldDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_PROJECTS, STORE_RECOVERY], 'readonly');
      const projectsReq = tx.objectStore(STORE_PROJECTS).getAll();
      const recoveryKeysReq = tx.objectStore(STORE_RECOVERY).getAllKeys();

      tx.oncomplete = () => {
        const recs = (projectsReq.result as StoredProjectRecord[]) || [];
        const recoveryIds = new Set((recoveryKeysReq.result as string[]) || []);
        db.close();
        const summaries: WorldProjectSummary[] = recs.map((r) => ({
          ...r.summary,
          hasRecovery: recoveryIds.has(r.id),
        }));
        summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        resolve(summaries);
      };
      tx.onerror = () => {
        const err = tx.error || new Error('Failed to list WorldProjects.');
        db.close();
        reject(err);
      };
    });
  }

  async deleteProject(id: string): Promise<void> {
    const db = await openWorldDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_PROJECTS, STORE_CHUNKS, STORE_RECOVERY, STORE_RECOVERY_CHUNKS], 'readwrite');
      tx.objectStore(STORE_PROJECTS).delete(id);
      tx.objectStore(STORE_RECOVERY).delete(id);
      const abortOnErr = (err: unknown) => {
        try {
          tx.abort();
        } catch {
          // ignore
        }
        reject(err);
      };
      deleteIndexKeysInTx(tx.objectStore(STORE_CHUNKS), id, () => undefined, abortOnErr);
      deleteIndexKeysInTx(tx.objectStore(STORE_RECOVERY_CHUNKS), id, () => undefined, abortOnErr);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        const err = tx.error || new Error('Failed to delete WorldProject.');
        db.close();
        reject(err);
      };
    });
  }
}

/**
 * Transactional in-memory backend mirroring IndexedDB store/rollback guarantees
 * for environments without native IndexedDB (e.g. headless verification suites).
 */
export class MemoryWorldProjectBackend implements WorldProjectStorageBackend {
  private projects = new Map<string, StoredProjectRecord>();
  private chunks = new Map<string, StoredChunkRecord>();
  private recovery = new Map<string, StoredRecoveryRecord>();
  private recoveryChunks = new Map<string, StoredChunkRecord>();

  async saveProject(payload: WorldProjectBinaryPayload, faultHook?: StorageFaultHook): Promise<void> {
    const projectId = payload.project.metadata.id;
    const projectJson = JSON.stringify(payload.project);
    const nextChunks: StoredChunkRecord[] = [];

    for (const [chunkKey, buf] of Object.entries(payload.chunkBuffers)) {
      faultHook?.beforeChunkWrite?.(projectId, chunkKey);
      nextChunks.push({
        storageKey: makeChunkStorageKey(projectId, chunkKey),
        projectId,
        chunkKey,
        buffer: cloneArrayBuffer(buf),
      });
    }

    faultHook?.beforeCommitPut?.(projectId);

    // Atomic swap only after staging completes without throwing
    for (const [k, rec] of this.chunks.entries()) {
      if (rec.projectId === projectId) this.chunks.delete(k);
    }
    for (const rec of nextChunks) {
      this.chunks.set(rec.storageKey, rec);
    }
    this.projects.set(projectId, {
      id: projectId,
      projectJson,
      updatedAt: payload.project.metadata.updatedAt,
      chunkKeys: nextChunks.map((c) => c.chunkKey),
      summary: makeSummary(payload.project),
    });
    this.recovery.delete(projectId);
    for (const [k, rec] of this.recoveryChunks.entries()) {
      if (rec.projectId === projectId) this.recoveryChunks.delete(k);
    }
  }

  async loadProject(id: string): Promise<WorldProjectBinaryPayload | null> {
    const rec = this.projects.get(id);
    if (!rec) return null;
    const project = JSON.parse(rec.projectJson) as WorldProject;
    const chunkBuffers: Record<string, ArrayBuffer> = {};
    for (const chunk of this.chunks.values()) {
      if (chunk.projectId === id) {
        chunkBuffers[chunk.chunkKey] = cloneArrayBuffer(chunk.buffer);
      }
    }
    return { project, chunkBuffers };
  }

  async saveRecovery(payload: WorldProjectBinaryPayload, faultHook?: StorageFaultHook): Promise<string> {
    const projectId = payload.project.metadata.id;
    const savedAt = new Date().toISOString();
    const projectJson = JSON.stringify(payload.project);
    const nextChunks: StoredChunkRecord[] = [];

    for (const [chunkKey, buf] of Object.entries(payload.chunkBuffers)) {
      faultHook?.beforeChunkWrite?.(projectId, chunkKey);
      nextChunks.push({
        storageKey: makeChunkStorageKey(projectId, chunkKey),
        projectId,
        chunkKey,
        buffer: cloneArrayBuffer(buf),
      });
    }

    faultHook?.beforeCommitPut?.(projectId);

    for (const [k, rec] of this.recoveryChunks.entries()) {
      if (rec.projectId === projectId) this.recoveryChunks.delete(k);
    }
    for (const rec of nextChunks) {
      this.recoveryChunks.set(rec.storageKey, rec);
    }
    this.recovery.set(projectId, {
      id: projectId,
      projectJson,
      savedAt,
      chunkKeys: nextChunks.map((c) => c.chunkKey),
    });

    return savedAt;
  }

  async loadRecovery(id: string): Promise<WorldProjectBinaryPayload | null> {
    const rec = this.recovery.get(id);
    if (!rec) return null;
    const project = JSON.parse(rec.projectJson) as WorldProject;
    const chunkBuffers: Record<string, ArrayBuffer> = {};
    for (const chunk of this.recoveryChunks.values()) {
      if (chunk.projectId === id) {
        chunkBuffers[chunk.chunkKey] = cloneArrayBuffer(chunk.buffer);
      }
    }
    return { project, chunkBuffers };
  }

  async clearRecovery(id: string): Promise<void> {
    this.recovery.delete(id);
    for (const [k, rec] of this.recoveryChunks.entries()) {
      if (rec.projectId === id) this.recoveryChunks.delete(k);
    }
  }

  async listProjects(): Promise<WorldProjectSummary[]> {
    const out: WorldProjectSummary[] = [];
    for (const rec of this.projects.values()) {
      out.push({
        ...rec.summary,
        hasRecovery: this.recovery.has(rec.id),
      });
    }
    out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return out;
  }

  async deleteProject(id: string): Promise<void> {
    this.projects.delete(id);
    this.recovery.delete(id);
    for (const [k, rec] of this.chunks.entries()) {
      if (rec.projectId === id) this.chunks.delete(k);
    }
    for (const [k, rec] of this.recoveryChunks.entries()) {
      if (rec.projectId === id) this.recoveryChunks.delete(k);
    }
  }
}

export class WorldProjectStorage {
  private backend: WorldProjectStorageBackend;
  private autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingAutosaveGetter: (() => WorldProjectBinaryPayload | null) | null = null;

  constructor(backend?: WorldProjectStorageBackend) {
    if (backend) {
      this.backend = backend;
    } else if (typeof indexedDB !== 'undefined') {
      this.backend = new IndexedDbWorldProjectBackend();
    } else {
      this.backend = new MemoryWorldProjectBackend();
    }
  }

  async saveProject(payload: WorldProjectBinaryPayload, faultHook?: StorageFaultHook): Promise<void> {
    await this.backend.saveProject(payload, faultHook);
  }

  async loadProject(id: string): Promise<WorldProjectBinaryPayload | null> {
    return this.backend.loadProject(id);
  }

  async saveRecovery(payload: WorldProjectBinaryPayload, faultHook?: StorageFaultHook): Promise<string> {
    return this.backend.saveRecovery(payload, faultHook);
  }

  async loadRecovery(id: string): Promise<WorldProjectBinaryPayload | null> {
    return this.backend.loadRecovery(id);
  }

  async clearRecovery(id: string): Promise<void> {
    await this.backend.clearRecovery(id);
  }

  async listProjects(): Promise<WorldProjectSummary[]> {
    return this.backend.listProjects();
  }

  async deleteProject(id: string): Promise<void> {
    await this.backend.deleteProject(id);
  }

  scheduleAutosave(
    getPayload: () => WorldProjectBinaryPayload | null,
    options?: {
      delayMs?: number;
      onSaved?: (savedAt: string) => void;
      onError?: (err: Error) => void;
      faultHook?: StorageFaultHook;
    },
  ): void {
    this.cancelAutosave();
    this.pendingAutosaveGetter = getPayload;
    const delay = Math.max(200, options?.delayMs ?? 1200);
    this.autosaveTimer = setTimeout(async () => {
      this.autosaveTimer = null;
      const getter = this.pendingAutosaveGetter;
      this.pendingAutosaveGetter = null;
      const payload = getter?.();
      if (!payload) return;
      try {
        const savedAt = await this.saveRecovery(payload, options?.faultHook);
        options?.onSaved?.(savedAt);
      } catch (err) {
        options?.onError?.(err instanceof Error ? err : new Error(String(err)));
      }
    }, delay);
  }

  async flushAutosave(faultHook?: StorageFaultHook): Promise<string | null> {
    if (this.autosaveTimer) {
      clearTimeout(this.autosaveTimer);
      this.autosaveTimer = null;
    }
    const getter = this.pendingAutosaveGetter;
    this.pendingAutosaveGetter = null;
    const payload = getter?.();
    if (!payload) return null;
    return this.saveRecovery(payload, faultHook);
  }

  cancelAutosave(): void {
    if (this.autosaveTimer) {
      clearTimeout(this.autosaveTimer);
      this.autosaveTimer = null;
    }
    this.pendingAutosaveGetter = null;
  }
}

export const defaultWorldProjectStorage = new WorldProjectStorage();
