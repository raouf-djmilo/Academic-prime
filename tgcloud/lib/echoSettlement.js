// Atomic Idempotent EchoArena Settlement Engine (2–4P Squad + 1P Solo)
// - Isolated from VoxDuel settleMatchAtomic (ZERO modifications to VoxDuel flow!)
// - Zero schema.js migration required: uses game_match_history UNIQUE(match_id / room_code)
//   with scoped key ("echo:<matchId>:<userId>" / "ECHO:<matchId>:<userId>") for atomic (matchId, userId) idempotency.
import { cache, db, EndpointError, kv } from 'sdk';
import { eq } from 'sdk/db';
import { requireAuthUser } from './profileSync.js';
import { computeRankTier } from './gameUtils.js';
import {
  ECHO_ECONOMY,
  buildEchoGuidance,
  canonicalEchoTicketMessage,
  computeEchoMatchReward,
  deriveEchoSettleSecret,
  utcDayKey,
  verifyEchoSettlementTicket,
} from './echoEconomy.js';
import {
  BIRDBRAIN_PARAMS,
  ECHO_HLR_SKILL_KEYS,
  applyTurnSkillsToHlr,
  computeEchoHlrSignals,
  estimateIeltsBand,
  normalizeHlrMemory,
  pickWeakestSkill,
} from './learningBrain.js';
import { gameMatchHistory, gameProfiles } from '../schema.js';
import { TICKET_ECONOMY } from './ticketEconomy.js';
import { ensureTicketWalletRow } from './ticketWallet.js';

export {
  ECHO_ECONOMY,
  buildEchoGuidance,
  canonicalEchoTicketMessage,
  computeEchoMatchReward,
  deriveEchoSettleSecret,
  verifyEchoSettlementTicket,
};

function clamp(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

function safeParseJson(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

async function resolveRuntimeSecret(ctx = {}) {
  const runtimeEnv = (ctx && ctx.env) || (typeof process !== 'undefined' && process.env ? process.env : {});
  const fromEnv = deriveEchoSettleSecret(runtimeEnv);
  if (fromEnv) return fromEnv;
  try {
    const stored = await kv.get('config:echo_settle');
    if (stored && typeof stored === 'object') {
      const directSecret = String(stored.secret || '').trim();
      if (directSecret) return directSecret;
      return deriveEchoSettleSecret(stored);
    }
  } catch {
    // ignore kv unavailable
  }
  return '';
}

export async function saveEchoSettleConfig({ secret = '' } = {}) {
  const cleanSecret = String(secret || '').trim();
  if (!cleanSecret || cleanSecret.length < 32) {
    throw new Error('ECHO_SETTLE_SECRET must be at least 32 characters');
  }
  const payload = {
    ECHO_SETTLE_SECRET: cleanSecret,
    updatedAt: Date.now(),
  };
  await kv.set('config:echo_settle', payload);
  return {
    ok: true,
    secretConfigured: true,
    updatedAt: payload.updatedAt,
  };
}

async function ensureProfileRow(dbClient, userId, now) {
  const uid = Number(userId);
  const existing = await dbClient
    .select()
    .from(gameProfiles)
    .where(eq(gameProfiles.userId, uid))
    .get();
  if (existing) return existing;

  await dbClient
    .insert(gameProfiles)
    .values({
      userId: uid,
      arcadeXp: 0,
      tokens: 0,
      rankTier: 'Bronze',
      wins: 0,
      losses: 0,
      draws: 0,
      winStreak: 0,
      bestWinStreak: 0,
      matchesPlayed: 0,
      soloSessions: 0,
      roundsPlayed: 0,
      avgAccuracy: 0,
      avgWpm: 0,
      skillTheta: BIRDBRAIN_PARAMS.defaultTheta,
      estimatedBand: BIRDBRAIN_PARAMS.defaultBand,
      hlrMemoryJson: '{}',
      perGameRatingJson: '{}',
      updatedAt: now,
    })
    .onConflictDoNothing({ target: gameProfiles.userId })
    .run();

  return dbClient
    .select()
    .from(gameProfiles)
    .where(eq(gameProfiles.userId, uid))
    .get();
}

function buildSavedPayloadFromRow(row, now = Date.now()) {
  const cfg = safeParseJson(row?.configJson, {});
  return {
    ok: true,
    alreadySettled: true,
    matchId: cfg.matchId || row.matchId,
    soloMode: Boolean(cfg.soloMode),
    rank: Number(cfg.rank || 1),
    playerCount: Number(cfg.playerCount || 1),
    tokensAwarded: Number(row?.p1TokensAwarded || 0),
    xpAwarded: Number(row?.p1XpAwarded || 0),
    bonusLabel: String(cfg.bonusLabel || 'Standard'),
    proApplied: Boolean(cfg.proApplied),
    sixRoundBonus: Boolean(cfg.sixRoundBonus),
    coinsCapped: Boolean(cfg.coinsCapped),
    blockedReason: cfg.blockedReason || null,
    weakestEchoSkill: cfg.weakestEchoSkill || null,
    guidanceMessage: cfg.guidanceMessage || '',
    settledAt: Number(row?.settledAt || now),
  };
}

export async function settleEchoMatchAtomic(dbClient, payload = {}, actorUserId, ctx = {}, now = Date.now()) {
  const uidNum = Number(actorUserId);
  const uidStr = String(uidNum);
  const soloMode = Boolean(payload.soloMode);

  let matchId = '';
  let rank = 1;
  let playerCount = 1;
  let roundsCompleted = 0;
  let totalRounds = 1;
  let difficulty = 'normal';
  let avgScore = 0;
  let avgWordAcc = 0;
  let avgStress = 0;
  let avgRhythm = 0;

  if (!soloMode) {
    const ticket = payload.ticket;
    const secret = await resolveRuntimeSecret(ctx);
    const ver = verifyEchoSettlementTicket(ticket, secret, uidStr, now);
    if (!ver.ok) {
      throw new EndpointError(`Invalid Echo settlement ticket (${ver.reason}).`, {
        code: String(ver.reason || 'INVALID_TICKET').toUpperCase(),
      });
    }
    matchId = String(ticket.matchId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    rank = Math.max(1, Math.min(4, Math.round(Number(ticket.rank || 1))));
    playerCount = Math.max(2, Math.min(4, Math.round(Number(ticket.playerCount || 2))));
    roundsCompleted = Math.max(0, Math.min(6, Math.round(Number(ticket.roundsCompleted || 0))));
    totalRounds = Math.max(1, Math.min(6, Math.round(Number(ticket.totalRounds || 6))));
    difficulty = ticket.difficulty === 'pro' ? 'pro' : 'normal';
    avgScore = clamp(ticket.avgScore, 0, 100);
    avgWordAcc = clamp(ticket.avgWordAcc, 0, 100);
    avgStress = clamp(ticket.avgStress, 0, 100);
    avgRhythm = clamp(ticket.avgRhythm, 0, 100);
  } else {
    const rawId = String(payload.matchId || `solo_${uidStr}_${now}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    matchId = rawId || `solo_${uidStr}_${now}`;
    rank = 1;
    playerCount = 1;
    roundsCompleted = Math.max(0, Math.min(6, Math.round(Number(payload.roundsCompleted || 0))));
    totalRounds = Math.max(1, Math.min(6, Math.round(Number(payload.totalRounds || 4))));
    difficulty = payload.difficulty === 'pro' ? 'pro' : 'normal';
    avgScore = clamp(payload.avgScore, 0, 100);
    avgWordAcc = clamp(payload.avgWordAcc ?? payload.avgScore, 0, 100);
    avgStress = clamp(payload.avgStress ?? payload.avgScore, 0, 100);
    avgRhythm = clamp(payload.avgRhythm ?? payload.avgScore, 0, 100);
  }

  const scopedMatchId = `echo:${matchId}:${uidStr}`;
  const scopedRoomKey = `ECHO:${matchId}:${uidStr}`;

  const existing = await dbClient
    .select()
    .from(gameMatchHistory)
    .where(eq(gameMatchHistory.matchId, scopedMatchId))
    .get();
  if (existing) {
    return buildSavedPayloadFromRow(existing, now);
  }

  const profileRow = await ensureProfileRow(dbClient, uidNum, now);
  const perGame = safeParseJson(profileRow?.perGameRatingJson, {});
  const echoMeta = perGame['echo-arena'] && typeof perGame['echo-arena'] === 'object' ? perGame['echo-arena'] : {};
  const todayKey = utcDayKey(now);
  const dailyCoinsUsed = echoMeta.dailyDate === todayKey ? Number(echoMeta.dailyCoins || 0) : 0;
  const dailySoloUsed = echoMeta.dailyDate === todayKey ? Number(echoMeta.dailySoloCount || 0) : 0;

  const reward = computeEchoMatchReward({
    rank,
    playerCount,
    roundsCompleted,
    totalRounds,
    difficulty,
    avgScore,
    soloMode,
    dailyCoinsUsed,
    dailySoloUsed,
  });

  // Academic PRO subscriber boost: 1.5x Coins & XP across matches
  const { snap: walletSnap } = await ensureTicketWalletRow(dbClient, uidNum, now).catch(() => ({
    snap: { isPro: false },
  }));
  if (walletSnap?.isPro && reward.tokens > 0) {
    reward.xp = Math.round(reward.xp * TICKET_ECONOMY.PRO_COINS_MULTIPLIER);
    const remainingCoins = Math.max(0, ECHO_ECONOMY.DAILY_COINS_CAP - Math.max(0, Number(dailyCoinsUsed || 0)));
    reward.tokens = Math.min(remainingCoins, Math.round(reward.tokens * TICKET_ECONOMY.PRO_COINS_MULTIPLIER));
    reward.bonusLabel =
      reward.bonusLabel && reward.bonusLabel !== 'Standard' && reward.bonusLabel !== 'Solo Practice'
        ? `PRO 1.5x · ${reward.bonusLabel}`
        : 'PRO 1.5x';
  }

  const axesAvg = {
    pron_words: avgWordAcc,
    pron_stress: avgStress,
    pron_rhythm: avgRhythm,
  };
  const guidance = buildEchoGuidance(axesAvg);

  const recordCfg = {
    matchId,
    rank,
    playerCount,
    roundsCompleted,
    totalRounds,
    difficulty,
    avgScore,
    avgWordAcc,
    soloMode,
    bonusLabel: reward.bonusLabel,
    proApplied: reward.proApplied,
    sixRoundBonus: reward.sixRoundBonus,
    coinsCapped: reward.coinsCapped,
    blockedReason: reward.blockedReason,
    weakestEchoSkill: guidance.weakestSkill,
    guidanceMessage: guidance.guidanceMessage,
    axesAvg,
  };

  await dbClient
    .insert(gameMatchHistory)
    .values({
      matchId: scopedMatchId,
      roomCode: scopedRoomKey,
      gameId: 'echo-arena',
      configJson: JSON.stringify(recordCfg),
      player1Id: uidNum,
      player2Id: 0,
      player1Total: Math.round(avgScore * totalRounds),
      player2Total: 0,
      winnerId: rank === 1 ? uidNum : null,
      p1TokensAwarded: reward.tokens,
      p2TokensAwarded: 0,
      p1XpAwarded: reward.xp,
      p2XpAwarded: 0,
      roundsCount: roundsCompleted,
      durationSec: Math.max(0, Math.round(roundsCompleted * 15)),
      settledAt: now,
    })
    .onConflictDoNothing({ target: gameMatchHistory.matchId })
    .run();

  const savedRow = await dbClient
    .select()
    .from(gameMatchHistory)
    .where(eq(gameMatchHistory.matchId, scopedMatchId))
    .get();
  if (savedRow && Number(savedRow.settledAt) !== now) {
    return buildSavedPayloadFromRow(savedRow, now);
  }

  // One-shot HLR update strictly for ECHO_HLR_SKILL_KEYS (VoxDuel's 10 keys remain untouched!)
  const prevHlr = normalizeHlrMemory(profileRow?.hlrMemoryJson);
  const hlrSignals = roundsCompleted >= 1 ? computeEchoHlrSignals(axesAvg) : { failedSkills: [], passedSkills: [] };
  const nextHlr = applyTurnSkillsToHlr(prevHlr, hlrSignals, now);
  const nextWeakestEcho = pickWeakestSkill(nextHlr, now, {
    allowedKeys: ECHO_HLR_SKILL_KEYS,
    includeHealthy: true,
  });

  const nextPerGame = {
    ...perGame,
    'echo-arena': {
      ...echoMeta,
      dailyDate: todayKey,
      dailyCoins: dailyCoinsUsed + reward.tokens,
      dailySoloCount: dailySoloUsed + (soloMode && reward.blockedReason !== 'low_performance' ? 1 : 0),
      lastMatchAt: now,
    },
  };

  const nextXp = Number(profileRow?.arcadeXp || 0) + reward.xp;
  const nextTokens = Number(profileRow?.tokens || 0) + reward.tokens;

  await dbClient
    .update(gameProfiles)
    .set({
      arcadeXp: nextXp,
      tokens: nextTokens,
      rankTier: computeRankTier(nextXp),
      hlrMemoryJson: JSON.stringify(nextHlr),
      perGameRatingJson: JSON.stringify(nextPerGame),
      updatedAt: now,
    })
    .where(eq(gameProfiles.userId, uidNum))
    .run();
  await cache?.delete?.(`rank:me:${uidNum}`).catch(() => {});

  const skillTheta = Number.isFinite(Number(profileRow?.skillTheta))
    ? Number(profileRow.skillTheta)
    : BIRDBRAIN_PARAMS.defaultTheta;

  return {
    ok: true,
    alreadySettled: false,
    matchId,
    soloMode,
    rank,
    playerCount,
    tokensAwarded: reward.tokens,
    xpAwarded: reward.xp,
    bonusLabel: reward.bonusLabel,
    proApplied: reward.proApplied,
    sixRoundBonus: reward.sixRoundBonus,
    coinsCapped: reward.coinsCapped,
    blockedReason: reward.blockedReason,
    weakestEchoSkill: guidance.weakestSkill,
    guidanceMessage: guidance.guidanceMessage,
    settledAt: now,
    gameProfile: {
      arcadeXp: nextXp,
      tokens: nextTokens,
      rankTier: computeRankTier(nextXp),
      skillTheta,
      estimatedBand: Number.isFinite(Number(profileRow?.estimatedBand))
        ? Number(profileRow.estimatedBand)
        : estimateIeltsBand(skillTheta),
      weakestSkill: pickWeakestSkill(nextHlr, now, { includeHealthy: true }),
      weakestEchoSkill: nextWeakestEcho,
      updatedAt: now,
    },
  };
}

export async function handleSettleEchoMatch(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  return settleEchoMatchAtomic(db, payload, auth.telegramId, ctx, Date.now());
}
