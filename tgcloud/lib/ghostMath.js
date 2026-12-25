// Pure Ghost Duel Math & Tape Helpers (Phase B.2 — zero SDK/DOM imports)
// Enforces <= 3500 char GhostTape payload, max 3 tapes per owner, 5 rewarded duels/day cap,
// and built-in Academy Sparring Ghost (Band 6.0) fallback so Ghost Duel is never empty.

export const GHOST_MAX_TAPES_PER_USER = 3;
export const GHOST_MAX_PAYLOAD_CHARS = 3500;
export const GHOST_MIN_ASKER_SCORE = 60;
export const GHOST_MIN_ANSWERER_SCORE = 55;
export const GHOST_DAILY_REWARD_CAP = 5;

export const ACADEMY_SPARRING_GHOST = {
  tapeId: 'academy_sparring_band6_coffee',
  ownerUserId: '0',
  ownerDisplayName: 'Academy Ghost',
  ownerUsername: 'sparring',
  ownerAvatarUrl: '',
  ownerEstimatedBand: 6.0,
  isBuiltIn: true,
  topicId: 'coffee-shop',
  topicTitle: 'Coffee Shop',
  paceMode: 'classic',
  askerScore: 82,
  answererScore: 79,
  totalScore: 161,
  createdAt: 1700000000000,
  payload: {
    topicId: 'coffee-shop',
    paceMode: 'classic',
    asker: {
      questionClean: 'Why do you think many students enjoy studying at a coffee shop?',
      writeMs: 18500,
      speakMs: 4200,
      score: 82,
      wpm: 128,
      typingCurve: [10, 26, 42, 58, 72, 84, 95, 100],
    },
    answerer: {
      answerClean: 'They like the calm background noise and warm drinks that keep them focused.',
      writeMs: 21000,
      speakMs: 4800,
      score: 79,
      wpm: 122,
    },
  },
};

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function normalizeTypingCurve(rawCurve, writeMs = 18000) {
  if (Array.isArray(rawCurve) && rawCurve.length >= 4) {
    const out = rawCurve.slice(0, 8).map((n) => Math.round(clamp(Number(n || 0), 0, 100)));
    while (out.length < 8) out.push(100);
    out[7] = 100;
    return out;
  }
  const fastBias = writeMs < 16000 ? 1.15 : writeMs > 28000 ? 0.85 : 1.0;
  return [12, 26, 42, 58, 71, 84, 94, 100].map((v, i) =>
    i === 7 ? 100 : Math.round(clamp(v * fastBias, 5, 98))
  );
}

/**
 * Returns a validated GhostTape payload JSON string (<= 3500 chars) or null if ineligible.
 */
export function buildGhostTapePayload(round, paceMode = 'classic') {
  if (!round || typeof round !== 'object') return null;
  const askerScore = Math.round(Number(round.askerScore || 0));
  const answererScore = Math.round(Number(round.answererScore || 0));
  if (askerScore < GHOST_MIN_ASKER_SCORE || answererScore < GHOST_MIN_ANSWERER_SCORE) {
    return null;
  }

  const topicId = String(round.topicId || '').trim();
  const questionClean = String(round.questionText || '').trim().slice(0, 260);
  const answerClean = String(round.answerText || '').trim().slice(0, 380);
  if (!topicId || questionClean.split(/\s+/).length < 4 || answerClean.split(/\s+/).length < 4) {
    return null;
  }

  const normPace = paceMode === 'blitz' ? 'blitz' : 'classic';
  const askerWriteMs = Math.round(clamp(Number(round.askerWriteMs || (normPace === 'blitz' ? 14000 : 19000)), 4000, 45000));
  const askerSpeakMs = Math.round(clamp(Number(round.askerSpeakMs || 4200), 1500, 25000));
  const answererWriteMs = Math.round(clamp(Number(round.answererWriteMs || (normPace === 'blitz' ? 16000 : 22000)), 4000, 45000));
  const answererSpeakMs = Math.round(clamp(Number(round.answererSpeakMs || 5200), 1500, 25000));

  const payload = {
    topicId,
    paceMode: normPace,
    asker: {
      questionClean,
      writeMs: askerWriteMs,
      speakMs: askerSpeakMs,
      score: clamp(askerScore, 0, 100),
      wpm: clamp(Math.round(Number(round.askerWpm || 125)), 0, 260),
      typingCurve: normalizeTypingCurve(round.askerTypingCurve, askerWriteMs),
    },
    answerer: {
      answerClean,
      writeMs: answererWriteMs,
      speakMs: answererSpeakMs,
      score: clamp(answererScore, 0, 100),
      wpm: clamp(Math.round(Number(round.answererWpm || 120)), 0, 260),
    },
  };

  const json = JSON.stringify(payload);
  if (json.length > GHOST_MAX_PAYLOAD_CHARS) return null;

  return {
    topicId,
    paceMode: normPace,
    askerScore: payload.asker.score,
    answererScore: payload.answerer.score,
    totalScore: payload.asker.score + payload.answerer.score,
    payload,
    payloadJson: json,
  };
}

/**
 * Computes Ghost Duel rewards (~60% of PvP) respecting the 5/day cap.
 */
export function computeGhostDuelRewards({ outcome, dailyUsedCount = 0 }) {
  if (Number(dailyUsedCount || 0) >= GHOST_DAILY_REWARD_CAP) {
    return { outcome, tokens: 0, xp: 0, capped: true, dailyRemaining: 0 };
  }
  const tokens = outcome === 'win' ? 12 : outcome === 'draw' ? 8 : 4;
  const xp = outcome === 'win' ? 28 : outcome === 'draw' ? 20 : 14;
  return {
    outcome,
    tokens,
    xp,
    capped: false,
    dailyRemaining: Math.max(0, GHOST_DAILY_REWARD_CAP - Number(dailyUsedCount || 0) - 1),
  };
}

export function getUtcDayStamp(nowMs = Date.now()) {
  const d = new Date(nowMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

export function interpolateTypingProgress(typingCurve, writeMs, elapsedMs) {
  const curve = normalizeTypingCurve(typingCurve, writeMs);
  const total = Math.max(4000, Number(writeMs || 18000));
  if (elapsedMs >= total) return { pct: 100, locked: true };
  if (elapsedMs <= 0) return { pct: 0, locked: false };
  const t = clamp(elapsedMs / total, 0, 1);
  const pos = t * (curve.length - 1);
  const idx = Math.floor(pos);
  const frac = pos - idx;
  const a = curve[idx] ?? 0;
  const b = curve[Math.min(curve.length - 1, idx + 1)] ?? 100;
  return { pct: Math.round(a + (b - a) * frac), locked: false };
}
