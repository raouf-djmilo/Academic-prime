// Lazy IndexedDB Knowledge Pack Store (0 KB added to initial Mini App boot!)
// Fetches /packs/vox-en-v3.pack once on first VoxDuel open, caches persistently in IndexedDB (v3),
// and automatically deletes stale v1/v2 cache entries.
import { parseVoxPack, type ParsedVoxPack } from './nextGenMath';

const DB_NAME = 'vox_audit_packs_db';
const STORE_NAME = 'packs';
const PACK_KEY = 'vox-en-v3';
const STALE_KEYS = ['vox-en-v1', 'vox-en-v2'];
const PACK_URL = '/packs/vox-en-v3.pack';

let memoryPack: ParsedVoxPack | null = null;
let loadPromise: Promise<ParsedVoxPack> | null = null;

function openPackDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

async function readCachedPackBuffer(): Promise<ArrayBuffer | null> {
  try {
    const db = await openPackDb();
    return await new Promise<ArrayBuffer | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(PACK_KEY);
      req.onsuccess = () => resolve((req.result as ArrayBuffer) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function writeCachedPackBuffer(buf: ArrayBuffer): Promise<void> {
  try {
    const db = await openPackDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(buf, PACK_KEY);
      for (const oldKey of STALE_KEYS) {
        try {
          store.delete(oldKey);
        } catch {
          // ignore
        }
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore quota errors
  }
}

export async function loadVoxPack(): Promise<ParsedVoxPack> {
  if (memoryPack) return memoryPack;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const cached = await readCachedPackBuffer();
    if (cached && cached.byteLength > 20) {
      try {
        memoryPack = parseVoxPack(cached);
        return memoryPack;
      } catch {
        // corrupt cache — fall through to network fetch
      }
    }

    const resp = await fetch(PACK_URL);
    if (!resp.ok) {
      throw new Error(`Failed loading ${PACK_URL}: HTTP ${resp.status}`);
    }
    const buf = await resp.arrayBuffer();
    const parsed = parseVoxPack(buf);
    memoryPack = parsed;
    await writeCachedPackBuffer(buf);
    return parsed;
  })();

  try {
    return await loadPromise;
  } finally {
    loadPromise = null;
  }
}
