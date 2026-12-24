// Pure Hybrid Friend Search Normalization & Ranking Engine (Revision 23B)
// Zero SDK imports so it runs identically in tgcloud V8 isolate and Node unit tests.

export const FRIEND_SEARCH_MIN_LEN = 3;
export const FRIEND_SEARCH_MAX_RESULTS = 8;
export const FRIEND_SEARCH_RATE_LIMIT_PER_MIN = 20;

const TELEGRAM_USERNAME_RE = /^[a-z0-9_]{5,32}$/;

export function normalizeSearchQuery(raw) {
  return String(raw || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
}

export function isValidTelegramUsername(normalizedQuery) {
  return TELEGRAM_USERNAME_RE.test(String(normalizedQuery || ''));
}

export function levenshteinDistance(a, b) {
  const s = String(a || '');
  const t = String(b || '');
  const m = s.length;
  const n = t.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Uint16Array(n + 1);
  let curr = new Uint16Array(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;

  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    const chS = s.charCodeAt(i - 1);
    for (let j = 1; j <= n; j += 1) {
      const cost = chS === t.charCodeAt(j - 1) ? 0 : 1;
      const del = prev[j] + 1;
      const ins = curr[j - 1] + 1;
      const sub = prev[j - 1] + cost;
      curr[j] = del < ins ? (del < sub ? del : sub) : ins < sub ? ins : sub;
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

/**
 * Exact hybrid ranking equation:
 *   S(u, q) = 1.0*I(u == q) + 0.65*I(prefix) + 0.35*(1 - d_Lev(u, q) / max(|u|, |q|)) + 0.15*exp(-deltaDays / 14)
 */
export function scoreFriendSearchCandidate({
  username = '',
  displayName = '',
  query = '',
  lastSeenAt = 0,
  nowMs = Date.now(),
} = {}) {
  const q = normalizeSearchQuery(query);
  const u = normalizeSearchQuery(username);
  const nameLower = String(displayName || '').trim().toLowerCase();

  if (!q) return 0;

  const target = u || nameLower;
  if (!target) return 0;

  const isExact = u === q ? 1 : 0;
  const isPrefix = u.startsWith(q) || (!u && nameLower.startsWith(q)) ? 1 : 0;
  const maxLen = Math.max(target.length, q.length, 1);
  const dist = levenshteinDistance(target, q);
  const sim = Math.max(0, 1 - dist / maxLen);

  const deltaDays =
    lastSeenAt > 0 ? Math.max(0, (nowMs - Number(lastSeenAt)) / (24 * 60 * 60 * 1000)) : 365;
  const recency = Math.exp(-deltaDays / 14);

  return Number((1.0 * isExact + 0.65 * isPrefix + 0.35 * sim + 0.15 * recency).toFixed(6));
}

export function rankFriendSearchResults(
  candidates = [],
  query = '',
  nowMs = Date.now(),
  limit = FRIEND_SEARCH_MAX_RESULTS
) {
  const q = normalizeSearchQuery(query);
  if (q.length < FRIEND_SEARCH_MIN_LEN) return [];

  const scored = [];
  for (const cand of candidates) {
    const u = normalizeSearchQuery(cand.username);
    const nameLower = String(cand.displayName || '').trim().toLowerCase();
    const uDist = u ? levenshteinDistance(u, q) : 99;
    const isRelevant =
      (u && (u === q || u.startsWith(q) || u.includes(q) || uDist <= Math.max(2, Math.floor(q.length * 0.35)))) ||
      (nameLower && (nameLower.startsWith(q) || nameLower.includes(q)));

    if (!isRelevant) continue;

    const score = scoreFriendSearchCandidate({
      username: u,
      displayName: cand.displayName,
      query: q,
      lastSeenAt: cand.lastSeenAt,
      nowMs,
    });
    scored.push({ ...cand, score });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return String(a.displayName || '').localeCompare(String(b.displayName || ''));
  });

  return scored.slice(0, Math.max(1, limit));
}
