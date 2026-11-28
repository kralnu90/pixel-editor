import { Sprite } from '../core/sprite';

// Projects live in IndexedDB inside the app's private storage. The sprite is
// stored as-is (Maps and typed arrays survive structured clone).
// Phase 3 adds .aseprite as the file format used for Drive and export.

export interface ProjectMeta {
  id: string;
  name: string;
  width: number;
  height: number;
  frames: number;
  updatedAt: number;
  createdAt: number;
  thumb: string; // small PNG data URL
}

interface ProjectRecord extends ProjectMeta { sprite: Sprite; }

const DB = 'kralnu-pixel-labs';
const STORE = 'projects';
let dbp: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return db().then((d) => new Promise<T>((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req ? req.result : (undefined as T));
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

export function newId(): string {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return Date.now().toString(36) + '-' + [...a].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 8);
}

export async function listProjects(): Promise<ProjectMeta[]> {
  const all = await tx<ProjectRecord[]>('readonly', (s) => s.getAll());
  return all
    .map(({ sprite: _s, ...meta }) => meta)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function loadProject(id: string): Promise<{ meta: ProjectMeta; sprite: Sprite } | null> {
  const rec = await tx<ProjectRecord | undefined>('readonly', (s) => s.get(id));
  if (!rec) return null;
  const { sprite, ...meta } = rec;
  return { meta, sprite };
}

export async function saveProject(meta: ProjectMeta, sprite: Sprite): Promise<void> {
  await tx('readwrite', (s) => s.put({ ...meta, sprite }));
}

export async function deleteProject(id: string): Promise<void> {
  await tx('readwrite', (s) => s.delete(id));
}

export async function clearAllProjects(): Promise<void> {
  await tx('readwrite', (s) => s.clear());
}

/** Ask the browser not to evict our storage under pressure. */
export function requestPersistence() {
  try { navigator.storage?.persist?.(); } catch { /* ignore */ }
}
