// Local Media Progress Store (v44.0 — zero SQL / zero server writes)
// - Adapted from podcastProgress.store.ts pattern: IndexedDB with ~4.8s write throttle
// - Fully wrapped in try/catch with automatic localStorage fallback for restricted WebViews
// - Distinguishes audio (exact second resume) vs video (opened/saved/completed state)
import type { MediaKind, MediaProgressRecord } from '../types/mediaLibrary';

const DB_NAME = 'pa_media_library_v1';
const DB_VERSION = 1;
const STORE_PROGRESS = 'media_progress';

const LS_PROGRESS_KEY = 'pa_media_progress_v1';
const LS_SAVED_IDS_KEY = 'pa_media_saved_ids_v1';
const MAX_SAVED_IDS = 120;
export const PROGRESS_THROTTLE_MS = 4800;

export interface MediaProgressInput {
  itemId: string;
  kind: MediaKind;
  title: string;
  collectionTitle: string;
  positionSec: number;
  durationSec: number;
  completed?: boolean;
}

/**
 * Computes canonical completion & clamped resume values for both audio and video items.
 */
export function normalizeMediaProgressRecord(
  entry: MediaProgressInput,
  nowMs: number = Date.now()
): MediaProgressRecord {
  const safeDur = Math.max(0, Math.floor(Number(entry.durationSec) || 0));
  const safePos = Math.max(0, Math.floor(Number(entry.positionSec) || 0));
  const autoComplete =
    entry.kind === 'audio' && safeDur > 30 && safePos >= Math.max(0, safeDur - 15);
  const completed = entry.completed === true || autoComplete;
  return {
    itemId: String(entry.itemId).trim(),
    kind: entry.kind,
    title: String(entry.title || '').slice(0, 120),
    collectionTitle: String(entry.collectionTitle || '').slice(0, 100),
    positionSec: completed ? (safeDur > 0 ? safeDur : safePos) : safePos,
    durationSec: safeDur,
    completed,
    updatedAt: nowMs,
  };
}

/**
 * Returns saved resume seconds (0 if completed, video without duration, or near end).
 */
export function getMediaResumeSeconds(record?: MediaProgressRecord | null): number {
  if (!record || record.completed) return 0;
  if (record.durationSec > 0 && record.positionSec >= record.durationSec - 12) return 0;
  return Math.max(0, Math.floor(record.positionSec));
}

/**
 * Returns unfinished items sorted most-recent-first for the Continue Listening strip.
 */
export function getContinueListeningItems(
  map: Record<string, MediaProgressRecord>,
  limit = 6
): MediaProgressRecord[] {
  return Object.values(map || {})
    .filter((item) => {
      if (!item || item.completed) return false;
      if (item.kind === 'audio') return item.positionSec >= 5;
      return item.updatedAt > 0;
    })
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, Math.max(1, limit));
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface MediaProgressStoreAdapter {
  hydrate(): Promise<{ progress: Record<string, MediaProgressRecord>; savedIds: string[] }>;
  saveProgress(
    entry: MediaProgressInput,
    force?: boolean
  ): { wrote: boolean; record: MediaProgressRecord | null };
  markCompleted(itemId: string, fallbackMeta?: Omit<MediaProgressInput, 'positionSec' | 'completed'>): MediaProgressRecord | null;
  toggleSaved(itemId: string): string[];
  getProgress(itemId: string): MediaProgressRecord | null;
  getAllProgress(): Record<string, MediaProgressRecord>;
  getSavedIds(): string[];
}

export function createMediaProgressStore(options?: {
  nowFn?: () => number;
  throttleMs?: number;
  storage?: StorageLike | null;
  useIndexedDb?: boolean;
}): MediaProgressStoreAdapter {
  const nowFn = options?.nowFn || (() => Date.now());
  const throttleMs = options?.throttleMs ?? PROGRESS_THROTTLE_MS;
  const resolveStorage = (): StorageLike | null => {
    if (options && 'storage' in options) return options.storage ?? null;
    try {
      return typeof localStorage !== 'undefined' ? localStorage : null;
    } catch {
      return null;
    }
  };
  const allowIdb =
    options?.useIndexedDb !== false &&
    typeof indexedDB !== 'undefined' &&
    indexedDB !== null;

  let dbPromise: Promise<IDBDatabase | null> | null = null;
  let progressMap: Record<string, MediaProgressRecord> = {};
  let savedIds: string[] = [];
  const lastWriteMap = new Map<string, number>();

  const readLocalJson = <T,>(key: string, fallback: T): T => {
    const ls = resolveStorage();
    if (!ls) return fallback;
    try {
      const raw = ls.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  };

  const writeLocalJson = (key: string, value: unknown): void => {
    const ls = resolveStorage();
    if (!ls) return;
    try {
      ls.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore quota exceeded / restricted WebView errors
    }
  };

  const openDb = (): Promise<IDBDatabase | null> => {
    if (!allowIdb) return Promise.resolve(null);
    if (!dbPromise) {
      dbPromise = new Promise((resolve) => {
        try {
          const req = indexedDB.open(DB_NAME, DB_VERSION);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(STORE_PROGRESS)) {
              db.createObjectStore(STORE_PROGRESS, { keyPath: 'itemId' });
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    }
    return dbPromise;
  };

  const putIdb = async (record: MediaProgressRecord): Promise<boolean> => {
    const db = await openDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_PROGRESS, 'readwrite');
        tx.objectStore(STORE_PROGRESS).put(record);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  };

  const readAllIdb = async (): Promise<Record<string, MediaProgressRecord> | null> => {
    const db = await openDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_PROGRESS, 'readonly');
        const req = tx.objectStore(STORE_PROGRESS).getAll();
        req.onsuccess = () => {
          const rows = Array.isArray(req.result) ? (req.result as MediaProgressRecord[]) : [];
          const out: Record<string, MediaProgressRecord> = {};
          for (const row of rows) {
            if (row?.itemId) out[row.itemId] = row;
          }
          resolve(out);
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  };

  return {
    async hydrate() {
      const localProgress = readLocalJson<Record<string, MediaProgressRecord>>(LS_PROGRESS_KEY, {});
      const localSaved = readLocalJson<string[]>(LS_SAVED_IDS_KEY, []);
      savedIds = Array.isArray(localSaved)
        ? localSaved.filter((x) => typeof x === 'string').slice(0, MAX_SAVED_IDS)
        : [];

      const idbProgress = await readAllIdb();
      progressMap = { ...localProgress };
      if (idbProgress) {
        for (const [id, rec] of Object.entries(idbProgress)) {
          const prev = progressMap[id];
          if (!prev || rec.updatedAt >= prev.updatedAt) {
            progressMap[id] = rec;
          }
        }
      }
      return { progress: { ...progressMap }, savedIds: [...savedIds] };
    },

    saveProgress(entry, force = false) {
      if (!entry?.itemId) return { wrote: false, record: null };
      const now = nowFn();
      const prevWrite = lastWriteMap.get(entry.itemId) ?? 0;
      if (!force && prevWrite > 0 && now - prevWrite < throttleMs) {
        return { wrote: false, record: progressMap[entry.itemId] ?? null };
      }
      lastWriteMap.set(entry.itemId, now);

      const record = normalizeMediaProgressRecord(entry, now);
      progressMap = { ...progressMap, [record.itemId]: record };
      // Mirror to localStorage fallback synchronously and persist to IndexedDB when available
      writeLocalJson(LS_PROGRESS_KEY, progressMap);
      void putIdb(record);
      return { wrote: true, record };
    },

    markCompleted(itemId, fallbackMeta) {
      const existing = progressMap[itemId];
      if (!existing && !fallbackMeta) return null;
      const base: MediaProgressInput = existing
        ? {
            itemId: existing.itemId,
            kind: existing.kind,
            title: existing.title,
            collectionTitle: existing.collectionTitle,
            positionSec: existing.durationSec,
            durationSec: existing.durationSec,
            completed: true,
          }
        : {
            itemId: fallbackMeta!.itemId,
            kind: fallbackMeta!.kind,
            title: fallbackMeta!.title,
            collectionTitle: fallbackMeta!.collectionTitle,
            positionSec: fallbackMeta!.durationSec,
            durationSec: fallbackMeta!.durationSec,
            completed: true,
          };
      const res = this.saveProgress(base, true);
      return res.record;
    },

    toggleSaved(itemId) {
      if (!itemId) return [...savedIds];
      const exists = savedIds.includes(itemId);
      savedIds = exists
        ? savedIds.filter((id) => id !== itemId)
        : [itemId, ...savedIds].slice(0, MAX_SAVED_IDS);
      writeLocalJson(LS_SAVED_IDS_KEY, savedIds);
      return [...savedIds];
    },

    getProgress(itemId) {
      return progressMap[itemId] ?? null;
    },

    getAllProgress() {
      return { ...progressMap };
    },

    getSavedIds() {
      return [...savedIds];
    },
  };
}

let sharedStore: MediaProgressStoreAdapter | null = null;

export function getMediaProgressStore(): MediaProgressStoreAdapter {
  if (!sharedStore) {
    sharedStore = createMediaProgressStore();
  }
  return sharedStore;
}
