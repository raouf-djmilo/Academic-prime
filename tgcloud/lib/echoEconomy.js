// Pure EchoArena Economy, Guidance & HMAC Ticket Verifier Module (Zero SDK / DOM imports)
// Runs identically in tgcloud V8 isolate, Node verification tests, and edge workers.
import { hmacSha256Hex } from './inviteCards.js';

export const ECHO_ECONOMY = {
  DAILY_COINS_CAP: 150,
  DAILY_SOLO_CAP: 5,
  MIN_VALID_SCORE: 25,
  SIX_ROUND_BONUS_COINS: 2,
  PRO_MULTIPLIER: 1.25,
  TICKET_TTL_MS: 5 * 60_000,
};

const BASE_6R_4P = {
  1: { xp: 30, tokens: 16 },
  2: { xp: 22, tokens: 11 },
  3: { xp: 16, tokens: 8 },
  4: { xp: 12, tokens: 6 },
};

function clamp(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function utcDayKey(nowMs = Date.now()) {
  const d = new Date(nowMs);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function canonicalEchoTicketMessage(t) {
  return [
    'v1',
    String(t.matchId || ''),
    String(t.userId || ''),
    Math.round(Number(t.rank || 1)),
    Math.round(Number(t.playerCount || 1)),
    Math.round(Number(t.roundsCompleted || 0)),
    Math.round(Number(t.totalRounds || 1)),
    t.difficulty === 'pro' ? 'pro' : 'normal',
    Math.round(Number(t.avgScore || 0)),
    Math.round(Number(t.avgWordAcc || 0)),
    Math.round(Number(t.exp || 0)),
  ].join('|');
}

export function deriveEchoSettleSecret(env = {}) {
  const direct = String(env.ECHO_SETTLE_SECRET || '').trim();
  if (direct) return direct;
  const botToken = String(env.TELEGRAM_BOT_TOKEN || '').trim();
  if (botToken) return `echo-settle-v1:${botToken}`;
  return '';
}

export function signEchoTicketForTest(payload, secret) {
  return {
    ...payload,
    sig: hmacSha256Hex(canonicalEchoTicketMessage(payload), secret),
  };
}

export function verifyEchoSettlementTicket(ticket, secret, expectedUserId, nowMs = Date.now()) {
  if (!ticket || typeof ticket !== 'object') {
    return { ok: false, reason: 'missing_ticket' };
  }
  if (!secret) {
    return { ok: false, reason: 'settle_secret_unconfigured' };
  }
  if (String(ticket.userId || '') !== String(expectedUserId || '')) {
    return { ok: false, reason: 'user_mismatch' };
  }
  const exp = Number(ticket.exp || 0);
  if (!Number.isFinite(exp) || exp <= nowMs || exp > nowMs + ECHO_ECONOMY.TICKET_TTL_MS + 60_000) {
    return { ok: false, reason: 'ticket_expired' };
  }
  const expectedSig = hmacSha256Hex(canonicalEchoTicketMessage(ticket), secret);
  const providedSig = String(ticket.sig || '').trim().toLowerCase();
  if (!timingSafeEqualStr(providedSig, expectedSig)) {
    return { ok: false, reason: 'signature_mismatch' };
  }
  return { ok: true };
}

export function computeEchoMatchReward({
  rank = 1,
  playerCount = 1,
  roundsCompleted = 0,
  totalRounds = 6,
  difficulty = 'normal',
  avgScore = 0,
  soloMode = false,
  dailyCoinsUsed = 0,
  dailySoloUsed = 0,
} = {}) {
  const rc = Math.max(0, Math.min(6, Math.round(Number(roundsCompleted || 0))));
  const tr = Math.max(1, Math.min(6, Math.round(Number(totalRounds || 6))));
  const score = clamp(avgScore, 0, 100);
  const isPro = difficulty === 'pro';
  const isSolo = Boolean(soloMode) || Number(playerCount || 1) <= 1;

  if (rc < 1 || score < ECHO_ECONOMY.MIN_VALID_SCORE) {
    return {
      xp: 0,
      tokens: 0,
      rawTokens: 0,
      bonusLabel: 'No reward',
      proApplied: false,
      sixRoundBonus: false,
      coinsCapped: false,
      blockedReason: 'low_performance',
    };
  }

  if (isSolo && Number(dailySoloUsed || 0) >= ECHO_ECONOMY.DAILY_SOLO_CAP) {
    return {
      xp: 0,
      tokens: 0,
      rawTokens: 0,
      bonusLabel: 'Solo limit reached',
      proApplied: false,
      sixRoundBonus: false,
      coinsCapped: true,
      blockedReason: 'solo_daily_cap',
    };
  }

  let baseXp = 0;
  let baseTokens = 0;
  if (isSolo) {
    const ratio = (clamp(score, 25, 100) - 25) / 75;
    baseTokens = 4 + Math.round(ratio * 3); // 4..7 Coins
    baseXp = 10 + Math.round(ratio * 8); // 10..18 XP
  } else {
    const pc = Math.max(2, Math.min(4, Math.round(Number(playerCount || 2))));
    const rk = Math.max(1, Math.min(pc, Math.round(Number(rank || pc))));
    if (pc === 2) {
      if (rk === 1) {
        baseXp = 24;
        baseTokens = 13; // ~80% of 4P 1st
      } else {
        baseXp = BASE_6R_4P[4].xp;
        baseTokens = BASE_6R_4P[4].tokens; // Last-place reward
      }
    } else if (pc === 3) {
      const slot = rk === 3 ? BASE_6R_4P[4] : BASE_6R_4P[rk];
      baseXp = slot.xp;
      baseTokens = slot.tokens;
    } else {
      const slot = BASE_6R_4P[rk] || BASE_6R_4P[4];
      baseXp = slot.xp;
      baseTokens = slot.tokens;
    }
  }

  let xp = rc >= 6 ? baseXp : Math.max(3, Math.floor((baseXp * rc) / 6));
  let tokens = rc >= 6 ? baseTokens : Math.max(1, Math.floor((baseTokens * rc) / 6));

  const sixRoundBonus = !isSolo && rc >= 6 && tr >= 6;
  if (sixRoundBonus) {
    tokens += ECHO_ECONOMY.SIX_ROUND_BONUS_COINS;
  }

  if (isPro) {
    xp = Math.round(xp * ECHO_ECONOMY.PRO_MULTIPLIER);
    tokens = Math.round(tokens * ECHO_ECONOMY.PRO_MULTIPLIER);
  }

  const remainingCoins = Math.max(0, ECHO_ECONOMY.DAILY_COINS_CAP - Math.max(0, Number(dailyCoinsUsed || 0)));
  const rawTokens = tokens;
  const finalTokens = Math.min(tokens, remainingCoins);
  const coinsCapped = finalTokens < rawTokens;

  const bonusParts = [];
  if (isPro) bonusParts.push('Pro x1.25');
  if (sixRoundBonus) bonusParts.push('+2 6R Bonus');
  if (coinsCapped && remainingCoins === 0) bonusParts.push('Daily Coin Cap');

  return {
    xp,
    tokens: finalTokens,
    rawTokens,
    bonusLabel: bonusParts.length > 0 ? bonusParts.join(' · ') : isSolo ? 'Solo Practice' : 'Standard',
    proApplied: isPro,
    sixRoundBonus,
    coinsCapped,
    blockedReason: null,
  };
}

export function buildEchoGuidance(axesAvg = {}) {
  const words = clamp(axesAvg.pron_words ?? axesAvg.words, 0, 100);
  const stress = clamp(axesAvg.pron_stress ?? axesAvg.stress, 0, 100);
  const rhythm = clamp(axesAvg.pron_rhythm ?? axesAvg.rhythm, 0, 100);
  if (words >= 80 && stress >= 80 && rhythm >= 80) {
    return {
      allStrong: true,
      weakestSkill: null,
      guidanceMessage: 'Strong pronunciation — ready for Pro!',
    };
  }
  const ranked = [
    { key: 'pron_words', label: 'Words', val: words },
    { key: 'pron_stress', label: 'Stress', val: stress },
    { key: 'pron_rhythm', label: 'Rhythm', val: rhythm },
  ].sort((a, b) => a.val - b.val);
  return {
    allStrong: false,
    weakestSkill: ranked[0].key,
    guidanceMessage: `Focus next: ${ranked[0].label}`,
  };
}
