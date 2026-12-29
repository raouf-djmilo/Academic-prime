// Client-Side Custom Debate Idea History Ring Buffer (VoxDuel v2.3)
// - Stores strictly in localStorage key "pa_vox_custom_ideas_v1" (0 SQL queries, ~2 KB max)
// - Deduplicates by lowercase normalized text, tracks useCount & lastLadder, caps at 20 items
// - Recorded strictly on successful Start Match (never while typing)

export type CustomIdeaLadder = 'relaxed' | 'standard' | 'pro';

export interface CustomIdeaHistoryItem {
  text: string;
  norm: string;
  lastUsedAt: number;
  useCount: number;
  lastLadder: CustomIdeaLadder;
}

export const CUSTOM_IDEA_HISTORY_KEY = 'pa_vox_custom_ideas_v1';
export const CUSTOM_IDEA_HISTORY_MAX = 20;

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

function resolveStorage(explicit?: StorageLike | null): StorageLike | null {
  if (explicit) return explicit;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore storage access restrictions
  }
  return null;
}

export function normalizeIdeaKey(raw: string): string {
  return String(raw || '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 96)
    .toLowerCase();
}

export function countCustomIdeaWords(raw: string): number {
  const cleaned = String(raw || '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
  if (!cleaned) return 0;
  return cleaned.split(' ').filter(Boolean).length;
}

export function readCustomIdeaHistory(storage?: StorageLike | null): CustomIdeaHistoryItem[] {
  const store = resolveStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(CUSTOM_IDEA_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is CustomIdeaHistoryItem =>
          Boolean(x && typeof x.text === 'string' && typeof x.norm === 'string' && x.norm.length > 0)
      )
      .sort((a, b) => Number(b.lastUsedAt || 0) - Number(a.lastUsedAt || 0))
      .slice(0, CUSTOM_IDEA_HISTORY_MAX);
  } catch {
    return [];
  }
}

function writeCustomIdeaHistory(items: CustomIdeaHistoryItem[], storage?: StorageLike | null): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.setItem(CUSTOM_IDEA_HISTORY_KEY, JSON.stringify(items.slice(0, CUSTOM_IDEA_HISTORY_MAX)));
  } catch {
    // ignore quota errors
  }
}

export function recordCustomIdeaHistory(
  rawText: string,
  ladder: CustomIdeaLadder = 'standard',
  storage?: StorageLike | null,
  nowMs = Date.now()
): CustomIdeaHistoryItem[] {
  const text = String(rawText || '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 96);
  const norm = normalizeIdeaKey(text);
  if (!norm || countCustomIdeaWords(text) < 3) {
    return readCustomIdeaHistory(storage);
  }

  const prev = readCustomIdeaHistory(storage);
  const existing = prev.find((item) => item.norm === norm);
  const nextEntry: CustomIdeaHistoryItem = {
    text,
    norm,
    lastUsedAt: nowMs,
    useCount: existing ? Number(existing.useCount || 1) + 1 : 1,
    lastLadder: ladder === 'relaxed' || ladder === 'pro' ? ladder : 'standard',
  };

  const next = [nextEntry, ...prev.filter((item) => item.norm !== norm)].slice(
    0,
    CUSTOM_IDEA_HISTORY_MAX
  );
  writeCustomIdeaHistory(next, storage);
  return next;
}

export function filterCustomIdeaHistory(
  items: CustomIdeaHistoryItem[],
  query: string,
  limit = 5
): CustomIdeaHistoryItem[] {
  const q = normalizeIdeaKey(query);
  const filtered = q
    ? items.filter((item) => item.norm.includes(q))
    : items;
  return filtered.slice(0, Math.max(1, limit));
}

export function removeCustomIdeaHistoryItem(
  normToRemove: string,
  storage?: StorageLike | null
): CustomIdeaHistoryItem[] {
  const target = normalizeIdeaKey(normToRemove);
  const next = readCustomIdeaHistory(storage).filter((item) => item.norm !== target);
  writeCustomIdeaHistory(next, storage);
  return next;
}

export function clearCustomIdeaHistory(storage?: StorageLike | null): CustomIdeaHistoryItem[] {
  const store = resolveStorage(storage);
  if (store) {
    try {
      store.removeItem(CUSTOM_IDEA_HISTORY_KEY);
    } catch {
      // ignore storage errors
    }
  }
  return [];
}
