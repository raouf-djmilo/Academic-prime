// Shared CRDT-lite Semantic Merger for users.meta_json (tgcloud + unit tests).
// Guarantees multi-device safety without counter regressions or SQLite bloat.

export const SEEN_ITEMS_LIMIT = 60;
export const SEEN_SURNAMES_LIMIT = 200;
export const BONUS_HITS_LIMIT = 120;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function mergeListeningTraps(prevRaw, nextRaw) {
  const prev = isPlainObject(prevRaw) ? prevRaw : {};
  const next = isPlainObject(nextRaw) ? nextRaw : {};
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  const merged = {};
  for (const k of keys) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    const p = isPlainObject(prev[k]) ? prev[k] : {};
    const n = isPlainObject(next[k]) ? next[k] : {};
    merged[k] = {
      attempts: Math.max(0, Math.floor(Number(p.attempts || 0)), Math.floor(Number(n.attempts || 0))),
      misses: Math.max(0, Math.floor(Number(p.misses || 0)), Math.floor(Number(n.misses || 0))),
    };
  }
  return merged;
}

/**
 * Merges an LRU map `{ id: lastSeenTimestampMs }` (also migrates legacy string[]),
 * keeping the newest timestamp per id and trimming strictly to `limit`.
 */
function mergeBoundedLruMap(prevRaw, nextRaw, limit, serverNowMs = 0, fallbackTs = 1) {
  const combined = new Map();
  const clampTs = (ts) => (serverNowMs > 0 ? Math.min(ts, serverNowMs) : ts);

  const ingest = (raw, baseTs) => {
    if (Array.isArray(raw)) {
      raw.forEach((item, idx) => {
        if (typeof item === 'string' && item && !FORBIDDEN_KEYS.has(item)) {
          const ts = clampTs(baseTs + idx);
          combined.set(item, Math.max(combined.get(item) || 0, ts));
        }
      });
    } else if (isPlainObject(raw)) {
      for (const [k, v] of Object.entries(raw)) {
        if (!k || FORBIDDEN_KEYS.has(k)) continue;
        const ts = clampTs(Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : baseTs);
        combined.set(k, Math.max(combined.get(k) || 0, ts));
      }
    }
  };

  ingest(prevRaw, fallbackTs);
  ingest(nextRaw, fallbackTs + 1);

  const entries = Array.from(combined.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit);

  const out = {};
  for (const [k, ts] of entries) {
    out[k] = Math.floor(ts);
  }
  return out;
}

function mergeBonusHits(prevRaw, nextRaw, limit) {
  const p = Array.isArray(prevRaw) ? prevRaw.filter((x) => typeof x === 'string' && x) : [];
  const n = Array.isArray(nextRaw) ? nextRaw.filter((x) => typeof x === 'string' && x) : [];
  const set = new Set([...p, ...n]);
  const arr = Array.from(set);
  return arr.length > limit ? arr.slice(arr.length - limit) : arr;
}

function mergeListeningAbility(prevRaw, nextRaw, serverNowMs = 0) {
  const p = isPlainObject(prevRaw) ? prevRaw : null;
  const n = isPlainObject(nextRaw) ? nextRaw : null;
  if (!p && !n) return undefined;
  if (p && !n) return sanitizeAbility(p, serverNowMs);
  if (!p && n) return sanitizeAbility(n, serverNowMs);

  const pSafe = sanitizeAbility(p, serverNowMs);
  const nSafe = sanitizeAbility(n, serverNowMs);

  if (nSafe.updatedAt > pSafe.updatedAt) return nSafe;
  if (pSafe.updatedAt > nSafe.updatedAt) return pSafe;
  return nSafe.freshAttempts >= pSafe.freshAttempts ? nSafe : pSafe;
}

function sanitizeAbility(raw, serverNowMs = 0) {
  const thetaRaw = Number(raw.theta);
  const theta = Number.isFinite(thetaRaw) ? Math.min(9.0, Math.max(4.0, Math.round(thetaRaw * 100) / 100)) : 5.5;
  const freshAttempts = Math.max(0, Math.floor(Number(raw.freshAttempts || 0)));
  const rawTs = Math.max(0, Math.floor(Number(raw.updatedAt || 0)));
  const updatedAt = serverNowMs > 0 ? Math.min(rawTs, Math.floor(serverNowMs)) : rawTs;
  return { theta, freshAttempts, updatedAt };
}

function deepMergeGeneric(prevObj, nextObj, depth = 0) {
  if (depth > 4) return nextObj;
  const out = { ...prevObj };
  for (const [k, v] of Object.entries(nextObj)) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    if (isPlainObject(v) && isPlainObject(out[k])) {
      out[k] = deepMergeGeneric(out[k], v, depth + 1);
    } else if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

function mergeCounterMap(prevRaw, nextRaw) {
  const prev = isPlainObject(prevRaw) ? prevRaw : {};
  const next = isPlainObject(nextRaw) ? nextRaw : {};
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  const merged = {};
  for (const k of keys) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    merged[k] = Math.max(0, Math.floor(Number(prev[k] || 0)), Math.floor(Number(next[k] || 0)));
  }
  return merged;
}

function sanitizePrefs(raw, serverNowMs = 0) {
  const audioSpeed = Number(raw.audioSpeed) === 0.85 ? 0.85 : 1.0;
  const glossLang = raw.glossLang === 'en' ? 'en' : 'en_ar';
  const defaultPracticeMode = raw.defaultPracticeMode === 'exam' ? 'exam' : 'guided';
  const hapticsEnabled = raw.hapticsEnabled !== false;
  const rawDate = typeof raw.examDate === 'string' ? raw.examDate.trim() : '';
  const examDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : '';
  const rawTs = Math.max(0, Math.floor(Number(raw.updatedAt || 0)));
  const updatedAt = serverNowMs > 0 ? Math.min(rawTs, Math.floor(serverNowMs)) : rawTs;
  return { audioSpeed, glossLang, defaultPracticeMode, hapticsEnabled, examDate, updatedAt };
}

function mergeUserPrefs(prevRaw, nextRaw, serverNowMs = 0) {
  const p = isPlainObject(prevRaw) ? prevRaw : null;
  const n = isPlainObject(nextRaw) ? nextRaw : null;
  if (!p && !n) return undefined;
  if (p && !n) return sanitizePrefs(p, serverNowMs);
  if (!p && n) return sanitizePrefs(n, serverNowMs);

  const pSafe = sanitizePrefs(p, serverNowMs);
  const nSafe = sanitizePrefs(n, serverNowMs);
  return nSafe.updatedAt >= pSafe.updatedAt ? nSafe : pSafe;
}

export function mergeUserMeta(prevRaw, incomingRaw, serverNowMs = 0) {
  const prev = isPlainObject(prevRaw) ? prevRaw : {};
  const incoming = isPlainObject(incomingRaw) ? incomingRaw : {};
  const merged = deepMergeGeneric(prev, incoming);

  if (prev.listeningTraps !== undefined || incoming.listeningTraps !== undefined) {
    merged.listeningTraps = mergeListeningTraps(prev.listeningTraps, incoming.listeningTraps);
  }

  if (prev.readingTraps !== undefined || incoming.readingTraps !== undefined) {
    merged.readingTraps = mergeListeningTraps(prev.readingTraps, incoming.readingTraps);
  }

  if (prev.writingTraps !== undefined || incoming.writingTraps !== undefined) {
    merged.writingTraps = mergeListeningTraps(prev.writingTraps, incoming.writingTraps);
  }

  if (prev.speakingTraps !== undefined || incoming.speakingTraps !== undefined) {
    merged.speakingTraps = mergeListeningTraps(prev.speakingTraps, incoming.speakingTraps);
  }

  if (prev.mistakeTags !== undefined || incoming.mistakeTags !== undefined) {
    merged.mistakeTags = mergeCounterMap(prev.mistakeTags, incoming.mistakeTags);
  }

  if (prev.seenItems !== undefined || incoming.seenItems !== undefined) {
    merged.seenItems = mergeBoundedLruMap(prev.seenItems, incoming.seenItems, SEEN_ITEMS_LIMIT, serverNowMs);
  }

  if (prev.seenSurnames !== undefined || incoming.seenSurnames !== undefined) {
    merged.seenSurnames = mergeBoundedLruMap(prev.seenSurnames, incoming.seenSurnames, SEEN_SURNAMES_LIMIT, serverNowMs);
  }

  if (prev.bonusHits !== undefined || incoming.bonusHits !== undefined) {
    merged.bonusHits = mergeBonusHits(prev.bonusHits, incoming.bonusHits, BONUS_HITS_LIMIT);
  }

  if (prev.listeningAbility !== undefined || incoming.listeningAbility !== undefined) {
    const ability = mergeListeningAbility(prev.listeningAbility, incoming.listeningAbility, serverNowMs);
    if (ability) merged.listeningAbility = ability;
  }

  if (prev.prefs !== undefined || incoming.prefs !== undefined) {
    const prefs = mergeUserPrefs(prev.prefs, incoming.prefs, serverNowMs);
    if (prefs) merged.prefs = prefs;
  }

  return merged;
}
