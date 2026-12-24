// Pure Game Utility Helpers (leaf module to prevent circular imports in tgcloud V8 isolate)

export const IDLE_ROOM_TTL_MS = 15 * 60 * 1000; // 15 minutes idle waiting room expiry

export function normalizeRoomCode(raw) {
  return String(raw || '')
    .trim()
    .replace(/^room_/i, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export function computeRankTier(arcadeXp) {
  const xp = Math.max(0, Number(arcadeXp || 0));
  if (xp >= 2500) return 'Master';
  if (xp >= 1500) return 'Diamond';
  if (xp >= 900) return 'Platinum';
  if (xp >= 450) return 'Gold';
  if (xp >= 150) return 'Silver';
  return 'Bronze';
}

/**
 * Determines whether a game room has expired due to hard TTL or 15-minute idle waiting timeout.
 */
export function isRoomIdleExpired(roomRow, nowMs = Date.now()) {
  if (!roomRow) return true;
  if (roomRow.status === 'expired' || roomRow.status === 'closed') return false;
  if (roomRow.status === 'finished') return false;
  const expiresAt = Number(roomRow.expiresAt || 0);
  if (expiresAt > 0 && expiresAt <= nowMs) return true;
  if (roomRow.status === 'waiting') {
    const createdAt = Number(roomRow.createdAt || 0);
    if (createdAt > 0 && nowMs - createdAt > IDLE_ROOM_TTL_MS) {
      return true;
    }
  }
  return false;
}

/**
 * Turn-Based Fairness Evaluator:
 * Never declares Victory/Defeat/Draw until at least 2 distinct participants have submitted.
 */
export function evaluateMatchOutcome(participants = [], viewerUserId = '') {
  const byUser = new Map();
  for (const p of participants || []) {
    if (!p || p.status !== 'submitted') continue;
    const uid = String(p.userId ?? '');
    if (uid && !byUser.has(uid)) {
      byUser.set(uid, p);
    }
  }

  const submitted = Array.from(byUser.values());
  if (submitted.length < 2) {
    return {
      settled: false,
      winnerUserId: null,
      viewerOutcome: 'waiting',
    };
  }

  const [a, b] = submitted;
  const aScore = Number(a.score || 0);
  const bScore = Number(b.score || 0);
  const aTime = Number(a.timeMs || 0);
  const bTime = Number(b.timeMs || 0);

  let winnerUserId = null;
  if (aScore > bScore || (aScore === bScore && aTime > 0 && bTime > 0 && aTime < bTime)) {
    winnerUserId = String(a.userId);
  } else if (bScore > aScore || (aScore === bScore && aTime > 0 && bTime > 0 && bTime < aTime)) {
    winnerUserId = String(b.userId);
  }

  const viewerStr = String(viewerUserId || '');
  const viewerOutcome =
    winnerUserId === null ? 'draw' : winnerUserId === viewerStr ? 'win' : 'loss';

  return {
    settled: true,
    winnerUserId,
    viewerOutcome,
  };
}
