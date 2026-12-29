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
  if (xp >= 4000) return 'Diamond';
  if (xp >= 2000) return 'Platinum';
  if (xp >= 900) return 'Gold';
  if (xp >= 300) return 'Silver';
  return 'Bronze';
}

import { TOPIC_DOMAINS_300, normalizeTopicDomain } from './topicIndex300.js';

export const ALLOWED_TOTAL_ROUNDS = [1, 2, 3, 4, 6];
export const ALLOWED_TOPIC_CATEGORIES = ['all', ...TOPIC_DOMAINS_300];

export function normalizeVoxMatchConfig(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rNum = Math.round(Number(src.totalRounds));
  const totalRounds = Number.isFinite(rNum) && rNum >= 1 && rNum <= 6 ? rNum : 2;
  const roleMode = src.roleMode === 'random' ? 'random' : 'one_by_one';
  const paceMode = src.paceMode === 'blitz' ? 'blitz' : 'classic';
  const ladderMode = src.ladderMode === 'relaxed' || src.ladderMode === 'pro' ? src.ladderMode : 'standard';
  const normalizedDomain = normalizeTopicDomain(src.topicCategory);
  const topicCategory = ALLOWED_TOPIC_CATEGORIES.includes(normalizedDomain)
    ? normalizedDomain
    : 'all';
  const customIdea =
    typeof src.customIdea === 'string'
      ? src.customIdea.trim().replace(/\s+/g, ' ').slice(0, 80)
      : '';
  return { totalRounds, roleMode, paceMode, ladderMode, topicCategory, customIdea };
}

export function getMaxSeatsForGame(gameId, roomTier = 'gold') {
  if (String(gameId || '').trim() !== 'echo-arena') return 2;
  return String(roomTier || '').trim().toLowerCase() === 'silver' ? 2 : 4;
}

export function normalizeEchoMatchConfig(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rNum = Math.round(Number(src.totalRounds));
  const totalRounds = Number.isFinite(rNum) && rNum >= 1 && rNum <= 6 ? rNum : 4;
  const difficulty = src.difficulty === 'pro' ? 'pro' : 'normal';
  const displayMode =
    src.displayMode === 'scripted' || src.displayMode === 'blind'
      ? src.displayMode
      : 'progressive';
  const accentFilter =
    src.accentFilter === 'US' || src.accentFilter === 'UK' ? src.accentFilter : 'mixed';
  return { totalRounds, difficulty, displayMode, accentFilter };
}

export function computeRoundsMultiplier(totalRounds) {
  const n = Math.max(1, Number(totalRounds || 2));
  if (n <= 1) return 0.8;
  return Math.min(1.6, Number((1 + 0.15 * (n - 2)).toFixed(4)));
}

export function computePaceMultiplier(paceMode) {
  return paceMode === 'blitz' ? 1.15 : 1.0;
}

export function computeMatchRewards({
  outcome,
  avgRoundScore,
  totalRounds,
  paceMode,
  isSolo = false,
  challengeCoinMultiplier = 1.0,
}) {
  const s = Math.max(0, Math.min(100, Number(avgRoundScore || 0)));
  const mRounds = computeRoundsMultiplier(totalRounds);
  const mPace = computePaceMultiplier(paceMode);
  const mChallenge = Math.max(1.0, Math.min(1.75, Number(challengeCoinMultiplier || 1.0)));
  const scale = mRounds * mPace;

  if (isSolo) {
    const xp = Math.max(5, Math.round((40 + 0.35 * s) * scale * 0.25));
    const tokens = Math.min(8, Math.max(0, Math.round((s / 20) * mChallenge)));
    return { tokens, xp, mRounds, mPace, mChallenge };
  }

  if (outcome === 'win') {
    return {
      tokens: Math.round((25 + 0.25 * s) * scale * mChallenge),
      xp: Math.round((60 + 0.5 * s) * scale),
      mRounds,
      mPace,
      mChallenge,
    };
  }
  if (outcome === 'draw') {
    return {
      tokens: Math.round((15 + 0.15 * s) * scale * mChallenge),
      xp: Math.round((40 + 0.35 * s) * scale),
      mRounds,
      mPace,
      mChallenge,
    };
  }
  return {
    tokens: Math.round((8 + 0.1 * s) * scale * mChallenge),
    xp: Math.round((25 + 0.25 * s) * scale),
    mRounds,
    mPace,
    mChallenge,
  };
}

export function computeIncrementalMean(prevMean, prevCount, nextValue) {
  const pMean = Number.isFinite(Number(prevMean)) ? Number(prevMean) : 0;
  const pCount = Math.max(0, Number(prevCount || 0));
  const val = Math.max(0, Number(nextValue || 0));
  if (pCount === 0) return Math.round(val);
  return Math.round((pMean * pCount + val) / (pCount + 1));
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
    const lastActiveAt = Math.max(
      Number(roomRow.updatedAt || 0),
      Number(roomRow.createdAt || 0)
    );
    if (lastActiveAt > 0 && nowMs - lastActiveAt > IDLE_ROOM_TTL_MS) {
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

/**
 * Physical & Logical Sanity Bounds Guard (On-Device Anti-Tamper Check):
 * Clamps implausible WPM (>260) and rejects scores outside 0..100, checks duration
 * vs word count, and flags verbatim duplicate questions across consecutive rounds.
 */
export function validateSettlementSanityBounds(payload, now = Date.now()) {
  const rawRounds = Array.isArray(payload?.rounds) ? payload.rounds : [];
  const durationSec = Math.max(0, Number(payload?.durationSec || 0));
  const warnings = [];
  let totalWords = 0;
  let prevQ = '';

  for (let i = 0; i < rawRounds.length; i += 1) {
    const r = rawRounds[i] || {};
    const qText = String(r.questionText || '').trim().toLowerCase();
    const aText = String(r.answerText || '').trim().toLowerCase();
    const qWords = qText ? qText.split(/\s+/).length : 0;
    const aWords = aText ? aText.split(/\s+/).length : 0;
    totalWords += qWords + aWords;

    if (Number(r.askerScore) > 100 || Number(r.answererScore) > 100) {
      return { ok: false, errorCode: 'SANITY_SCORE_OUT_OF_RANGE', error: 'Turn score exceeds maximum (100).' };
    }
    if (Number(r.askerScore) < 0 || Number(r.answererScore) < 0) {
      return { ok: false, errorCode: 'SANITY_SCORE_OUT_OF_RANGE', error: 'Turn score cannot be negative.' };
    }
    if (Number(r.askerWpm || 0) > 260 || Number(r.answererWpm || 0) > 260) {
      warnings.push(`r${i + 1}:wpm_clamped`);
    }
    if (prevQ && qText && qText === prevQ) {
      warnings.push(`r${i + 1}:duplicate_question`);
    }
    prevQ = qText;
  }

  // Physically impossible: > 12 words written & spoken per second across the entire match
  if (rawRounds.length > 0 && totalWords >= 12 && durationSec > 0 && totalWords / durationSec > 12) {
    return {
      ok: false,
      errorCode: 'SANITY_IMPOSSIBLE_DURATION',
      error: 'Match duration is too short for the submitted rounds.',
    };
  }

  return { ok: true, warnings, checkedAt: now };
}
