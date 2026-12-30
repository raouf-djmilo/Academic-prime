// Atomic Idempotent Match Settlement Engine (Revision 26)
// - Guarantees zero double-crediting via UNIQUE(room_code) insert lock on game_match_history
// - Only the winning inserter updates both players' game_profiles, inserts game_match_rounds,
//   marks game_rooms.status = 'finished', and clears user_presence.in_room_code
// - Concurrent second caller reads & returns the saved settlement payload verbatim
// - Solo training increments soloSessions + light practice XP (25%) & 0..5 tokens only
// - Static ES imports only (tgcloud V8 isolate safe)
import { cache, db, EndpointError } from 'sdk';
import { and, eq } from 'sdk/db';
import { requireAuthUser } from './profileSync.js';
import {
  computeIncrementalMean,
  computeMatchRewards,
  computeRankTier,
  normalizeRoomCode,
  normalizeVoxMatchConfig,
  validateSettlementSanityBounds,
} from './gameUtils.js';
import {
  BIRDBRAIN_PARAMS,
  applyTurnSkillsToHlr,
  computeRoundDifficultyBeta,
  estimateIeltsBand,
  normalizeHlrMemory,
  pickWeakestSkill,
  updateBirdbrain,
} from './learningBrain.js';
import { getTopicBeta } from './topicIndex300.js';

export { validateSettlementSanityBounds };
import {
  gameMatchHistory,
  gameMatchRounds,
  gameProfiles,
  gameRooms,
  userPresence,
} from '../schema.js';

function safeParseJson(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function buildProfileResponse(row, now = Date.now()) {
  const arcadeXp = Number(row?.arcadeXp || 0);
  const skillTheta = Number.isFinite(Number(row?.skillTheta))
    ? Number(row.skillTheta)
    : BIRDBRAIN_PARAMS.defaultTheta;
  const estimatedBand = Number.isFinite(Number(row?.estimatedBand))
    ? Number(row.estimatedBand)
    : estimateIeltsBand(skillTheta);
  const hlrMemory = normalizeHlrMemory(row?.hlrMemoryJson);
  return {
    arcadeXp,
    tokens: Number(row?.tokens || 0),
    rankTier: computeRankTier(arcadeXp),
    wins: Number(row?.wins || 0),
    losses: Number(row?.losses || 0),
    draws: Number(row?.draws || 0),
    winStreak: Number(row?.winStreak || 0),
    bestWinStreak: Number(row?.bestWinStreak || 0),
    matchesPlayed: Number(row?.matchesPlayed || 0),
    soloSessions: Number(row?.soloSessions || 0),
    roundsPlayed: Number(row?.roundsPlayed || 0),
    avgAccuracy: Number(row?.avgAccuracy || 0),
    avgWpm: Number(row?.avgWpm || 0),
    skillTheta,
    estimatedBand,
    weakestSkill: pickWeakestSkill(hlrMemory, now, { includeHealthy: true }),
    perGameRatings: safeParseJson(row?.perGameRatingJson, {}),
    updatedAt: Number(row?.updatedAt || now),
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

function aggregatePlayerMetrics(rounds, userIdStr) {
  let totalScore = 0;
  let scoreTurns = 0;
  let accSum = 0;
  let accCount = 0;
  let wpmSum = 0;
  let wpmCount = 0;
  let roundsWon = 0;
  let chMultSum = 0;
  let chMultCount = 0;
  let sabotageTurns = 0;
  let irtScoreWeightedSum = 0;
  let irtWeightSum = 0;

  for (const r of rounds || []) {
    const askerId = String(r.askerUserId ?? r.askerId ?? '');
    const answererId = String(r.answererUserId ?? r.answererId ?? '');
    const askerScore = Math.max(0, Math.min(100, Number(r.askerScore || 0)));
    const answererScore = Math.max(0, Math.min(100, Number(r.answererScore || 0)));
    const roundVoid = Boolean(r.voidForIrt);

    if (askerId === userIdStr) {
      totalScore += askerScore;
      scoreTurns += 1;
      const mult = Math.max(1.0, Math.min(1.75, Number(r.askerChallengeMult ?? r.challengeCoinMultiplier ?? 1.0)));
      chMultSum += mult;
      chMultCount += 1;
      const isSabotage = Boolean(r.askerTimedOut || r.askerNonSpeech || r.askerUnsafe);
      if (isSabotage) sabotageTurns += 1;
      if (!roundVoid && !isSabotage) {
        const w = r.askerSpeechMode === 'text_only' ? 0.25 : 1.0;
        irtScoreWeightedSum += askerScore * w;
        irtWeightSum += w;
      }
      if (Number.isFinite(Number(r.askerAccuracy)) && Number(r.askerAccuracy) > 0) {
        accSum += Number(r.askerAccuracy);
        accCount += 1;
      }
      if (Number.isFinite(Number(r.askerWpm)) && Number(r.askerWpm) > 0) {
        wpmSum += Number(r.askerWpm);
        wpmCount += 1;
      }
      if (askerScore > answererScore) roundsWon += 1;
    }
    if (answererId === userIdStr) {
      totalScore += answererScore;
      scoreTurns += 1;
      const mult = Math.max(1.0, Math.min(1.75, Number(r.answererChallengeMult ?? r.challengeCoinMultiplier ?? 1.0)));
      chMultSum += mult;
      chMultCount += 1;
      const isSabotage = Boolean(r.answererTimedOut || r.answererNonSpeech || r.answererUnsafe);
      if (isSabotage) sabotageTurns += 1;
      if (!roundVoid && !isSabotage) {
        const w = r.answererSpeechMode === 'text_only' ? 0.25 : 1.0;
        irtScoreWeightedSum += answererScore * w;
        irtWeightSum += w;
      }
      if (Number.isFinite(Number(r.answererAccuracy)) && Number(r.answererAccuracy) > 0) {
        accSum += Number(r.answererAccuracy);
        accCount += 1;
      }
      if (Number.isFinite(Number(r.answererWpm)) && Number(r.answererWpm) > 0) {
        wpmSum += Number(r.answererWpm);
        wpmCount += 1;
      }
      if (answererScore > askerScore) roundsWon += 1;
    }
  }

  const avgRoundScore = scoreTurns > 0 ? totalScore / scoreTurns : 0;
  const avgAccuracy = accCount > 0 ? Math.round(accSum / accCount) : 0;
  const avgWpm = wpmCount > 0 ? Math.round(wpmSum / wpmCount) : 0;
  const ownChallengeMult = chMultCount > 0 ? Number((chMultSum / chMultCount).toFixed(3)) : 1.0;
  // Sabotage penalty ONLY for deliberate timedOut / non_speech / unsafe >= 50% (NEVER sincere off-topic beginners!)
  const sabotageRatio = scoreTurns > 0 ? sabotageTurns / scoreTurns : 0;
  const isDeliberateSabotage = scoreTurns > 0 && sabotageRatio >= 0.5;
  const isAllEmptyOrSabotage = scoreTurns > 0 && (sabotageTurns >= scoreTurns || avgRoundScore <= 0);
  const irtAvgScore = irtWeightSum > 0 ? irtScoreWeightedSum / irtWeightSum : null;
  const irtWeight = irtWeightSum;
  return {
    totalScore: Math.round(totalScore),
    avgRoundScore,
    avgAccuracy,
    avgWpm,
    roundsWon,
    turns: scoreTurns,
    ownChallengeMult,
    isDeliberateSabotage,
    isAllEmptyOrSabotage,
    irtAvgScore,
    irtWeight,
  };
}

/**
 * Pure injectable atomic settlement core (used by both tgcloud endpoint & verify_phase_a unit tests).
 */
export async function settleMatchAtomic(dbClient, payload, actorUserId, now = Date.now()) {
  const roomCode = normalizeRoomCode(payload.roomCode || payload.code);
  if (!roomCode) {
    throw new EndpointError('Missing room code', { code: 'INVALID_ROOM_CODE' });
  }

  const sanity = validateSettlementSanityBounds(payload, now);
  if (!sanity.ok) {
    throw new EndpointError(sanity.error, { code: sanity.errorCode });
  }

  const isSolo = Boolean(payload.soloMode);
  const rawRounds = Array.isArray(payload.rounds) ? payload.rounds : [];
  const config = normalizeVoxMatchConfig(payload.config || {});
  const durationSec = Math.max(0, Math.round(Number(payload.durationSec || 0)));

  if (isSolo) {
    const uid = Number(actorUserId);
    const uidStr = String(uid);
    const metrics = aggregatePlayerMetrics(rawRounds, uidStr);
    const rawSoloReward = computeMatchRewards({
      outcome: 'draw',
      avgRoundScore: metrics.avgRoundScore,
      totalRounds: config.totalRounds,
      paceMode: config.paceMode,
      isSolo: true,
      challengeCoinMultiplier: metrics.ownChallengeMult,
    });
    const reward =
      metrics.isAllEmptyOrSabotage || metrics.totalScore <= 0
        ? { ...rawSoloReward, tokens: 0, xp: 0 }
        : metrics.isDeliberateSabotage
        ? { ...rawSoloReward, tokens: 0, xp: Math.max(1, Math.round(rawSoloReward.xp * 0.2)) }
        : rawSoloReward;

    const profileRow = await ensureProfileRow(dbClient, uid, now);
    const prevRounds = Number(profileRow?.roundsPlayed || 0);
    const nextXp = Number(profileRow?.arcadeXp || 0) + reward.xp;
    const nextTokens = Number(profileRow?.tokens || 0) + reward.tokens;
    const nextRank = computeRankTier(nextXp);
    const nextAvgAcc =
      metrics.avgAccuracy > 0
        ? computeIncrementalMean(profileRow?.avgAccuracy, prevRounds, metrics.avgAccuracy)
        : Number(profileRow?.avgAccuracy || 0);
    const nextAvgWpm =
      metrics.avgWpm > 0
        ? computeIncrementalMean(profileRow?.avgWpm, prevRounds, metrics.avgWpm)
        : Number(profileRow?.avgWpm || 0);

    const avgTopicBeta =
      rawRounds.length > 0
        ? rawRounds.reduce((s, r) => s + getTopicBeta(r.topicId), 0) / rawRounds.length
        : 0;
    const avgTier =
      rawRounds.length > 0
        ? rawRounds.reduce((s, r) => s + Math.max(1, Math.min(5, Number(r.challengeTier || 1))), 0) / rawRounds.length
        : 1;
    const beta = computeRoundDifficultyBeta(config, avgTopicBeta, avgTier);
    const bird =
      metrics.irtAvgScore !== null && metrics.irtWeight > 0
        ? updateBirdbrain(
            { skillTheta: profileRow?.skillTheta, estimatedBand: profileRow?.estimatedBand },
            {
              scoreNorm: metrics.irtAvgScore / 100,
              beta,
              totalTurns: prevRounds + metrics.irtWeight,
            }
          )
        : {
            skillTheta: Number.isFinite(Number(profileRow?.skillTheta))
              ? Number(profileRow.skillTheta)
              : BIRDBRAIN_PARAMS.defaultTheta,
            estimatedBand: Number.isFinite(Number(profileRow?.estimatedBand))
              ? Number(profileRow.estimatedBand)
              : estimateIeltsBand(BIRDBRAIN_PARAMS.defaultTheta),
            prevBand: Number.isFinite(Number(profileRow?.estimatedBand))
              ? Number(profileRow.estimatedBand)
              : estimateIeltsBand(BIRDBRAIN_PARAMS.defaultTheta),
            deltaBand: 0,
          };
    let nextHlr = normalizeHlrMemory(profileRow?.hlrMemoryJson);
    for (const r of rawRounds) {
      const skipAskerHlr = Boolean(r.voidForIrt || r.askerTimedOut || r.askerNonSpeech || r.askerUnsafe);
      const skipAnsHlr = Boolean(r.voidForIrt || r.answererTimedOut || r.answererNonSpeech || r.answererUnsafe);
      if (String(r.askerUserId ?? r.askerId ?? '') === uidStr && r.askerSkills && !skipAskerHlr) {
        nextHlr = applyTurnSkillsToHlr(nextHlr, r.askerSkills, now);
      }
      if (String(r.answererUserId ?? r.answererId ?? '') === uidStr && r.answererSkills && !skipAnsHlr) {
        nextHlr = applyTurnSkillsToHlr(nextHlr, r.answererSkills, now);
      }
    }

    await dbClient
      .update(gameProfiles)
      .set({
        arcadeXp: nextXp,
        tokens: nextTokens,
        rankTier: nextRank,
        soloSessions: Number(profileRow?.soloSessions || 0) + 1,
        roundsPlayed: prevRounds + Math.max(1, rawRounds.length),
        avgAccuracy: nextAvgAcc,
        avgWpm: nextAvgWpm,
        skillTheta: bird.skillTheta,
        estimatedBand: bird.estimatedBand,
        hlrMemoryJson: JSON.stringify(nextHlr),
        updatedAt: now,
      })
      .where(eq(gameProfiles.userId, uid))
      .run();

    const updatedProfile = await dbClient
      .select()
      .from(gameProfiles)
      .where(eq(gameProfiles.userId, uid))
      .get();
    await cache?.delete?.(`rank:me:${uid}`).catch(() => {});

    return {
      ok: true,
      alreadySettled: false,
      soloMode: true,
      matchId: `solo_${roomCode}_${now}`,
      roomCode,
      winnerUserId: null,
      player1Id: uidStr,
      player2Id: uidStr,
      player1Total: metrics.totalScore,
      player2Total: 0,
      tokensAwarded: reward.tokens,
      xpAwarded: reward.xp,
      p1TokensAwarded: reward.tokens,
      p2TokensAwarded: 0,
      p1XpAwarded: reward.xp,
      p2XpAwarded: 0,
      prevBand: bird.prevBand,
      estimatedBand: bird.estimatedBand,
      bandDelta: bird.deltaBand,
      roundsCount: rawRounds.length,
      settledAt: now,
      gameProfile: buildProfileResponse(updatedProfile, now),
    };
  }

  // Check for existing settled match first (fast idempotent path)
  const existing = await dbClient
    .select()
    .from(gameMatchHistory)
    .where(eq(gameMatchHistory.roomCode, roomCode))
    .get();

  if (existing) {
    const actorNum = Number(actorUserId);
    const isP1 = Number(existing.player1Id) === actorNum;
    const myProfile = await ensureProfileRow(dbClient, actorNum, now);
    return {
      ok: true,
      alreadySettled: true,
      soloMode: false,
      matchId: existing.matchId,
      roomCode: existing.roomCode,
      winnerUserId: existing.winnerId ? String(existing.winnerId) : null,
      player1Id: String(existing.player1Id),
      player2Id: String(existing.player2Id),
      player1Total: Number(existing.player1Total || 0),
      player2Total: Number(existing.player2Total || 0),
      tokensAwarded: Number(isP1 ? existing.p1TokensAwarded : existing.p2TokensAwarded),
      xpAwarded: Number(isP1 ? existing.p1XpAwarded : existing.p2XpAwarded),
      p1TokensAwarded: Number(existing.p1TokensAwarded || 0),
      p2TokensAwarded: Number(existing.p2TokensAwarded || 0),
      p1XpAwarded: Number(existing.p1XpAwarded || 0),
      p2XpAwarded: Number(existing.p2XpAwarded || 0),
      roundsCount: Number(existing.roundsCount || 0),
      settledAt: Number(existing.settledAt || now),
      gameProfile: buildProfileResponse(myProfile),
    };
  }

  const player1Id = Number(payload.player1Id || actorUserId);
  const player2Id = Number(payload.player2Id || 0);
  if (!player1Id || !player2Id || player1Id === player2Id) {
    throw new EndpointError('Two distinct players are required to settle a PvP match.', {
      code: 'INVALID_PLAYERS',
    });
  }

  const p1Metrics = aggregatePlayerMetrics(rawRounds, String(player1Id));
  const p2Metrics = aggregatePlayerMetrics(rawRounds, String(player2Id));

  // Server-authoritative PvP totals: ALWAYS derive from rawRounds when present (never trust spoofed client player1Total/player2Total!)
  const p1Total = rawRounds.length > 0 ? p1Metrics.totalScore : Math.max(0, Math.round(Number(payload.player1Total || 0)));
  const p2Total = rawRounds.length > 0 ? p2Metrics.totalScore : Math.max(0, Math.round(Number(payload.player2Total || 0)));

  const winnerId = p1Total > p2Total ? player1Id : p2Total > p1Total ? player2Id : null;
  const p1Outcome = winnerId === null ? 'draw' : winnerId === player1Id ? 'win' : 'loss';
  const p2Outcome = winnerId === null ? 'draw' : winnerId === player2Id ? 'win' : 'loss';

  const effectiveRounds = Math.max(1, rawRounds.length || config.totalRounds);
  const p1Avg = p1Metrics.turns > 0 ? p1Metrics.avgRoundScore : p1Total / effectiveRounds;
  const p2Avg = p2Metrics.turns > 0 ? p2Metrics.avgRoundScore : p2Total / effectiveRounds;

  const p1RawReward = computeMatchRewards({
    outcome: p1Outcome,
    avgRoundScore: p1Avg,
    totalRounds: config.totalRounds,
    paceMode: config.paceMode,
    isSolo: false,
    challengeCoinMultiplier: p1Metrics.ownChallengeMult,
  });
  const p2RawReward = computeMatchRewards({
    outcome: p2Outcome,
    avgRoundScore: p2Avg,
    totalRounds: config.totalRounds,
    paceMode: config.paceMode,
    isSolo: false,
    challengeCoinMultiplier: p2Metrics.ownChallengeMult,
  });
  const bothBlank = p1Total <= 0 && p2Total <= 0;
  const p1Reward =
    bothBlank || p1Metrics.isAllEmptyOrSabotage
      ? { ...p1RawReward, tokens: 0, xp: 0 }
      : p1Metrics.isDeliberateSabotage
      ? { ...p1RawReward, tokens: 0, xp: Math.max(1, Math.round(p1RawReward.xp * 0.2)) }
      : p1RawReward;
  const p2Reward =
    bothBlank || p2Metrics.isAllEmptyOrSabotage
      ? { ...p2RawReward, tokens: 0, xp: 0 }
      : p2Metrics.isDeliberateSabotage
      ? { ...p2RawReward, tokens: 0, xp: Math.max(1, Math.round(p2RawReward.xp * 0.2)) }
      : p2RawReward;

  const matchId = `m_${roomCode}_${now}`;

  // Atomic UNIQUE(room_code) lock — only the first inserter executes profile/round updates
  const insertRes = await dbClient
    .insert(gameMatchHistory)
    .values({
      matchId,
      roomCode,
      gameId: String(payload.gameId || 'vox-duel'),
      configJson: JSON.stringify(config),
      player1Id,
      player2Id,
      player1Total: p1Total,
      player2Total: p2Total,
      winnerId,
      p1TokensAwarded: p1Reward.tokens,
      p2TokensAwarded: p2Reward.tokens,
      p1XpAwarded: p1Reward.xp,
      p2XpAwarded: p2Reward.xp,
      roundsCount: rawRounds.length,
      durationSec,
      settledAt: now,
    })
    .onConflictDoNothing({ target: gameMatchHistory.roomCode })
    .run();

  const inserted = await dbClient
    .select()
    .from(gameMatchHistory)
    .where(eq(gameMatchHistory.roomCode, roomCode))
    .get();

  const wonRace =
    (insertRes && Number(insertRes.changes ?? 1) > 0 && inserted?.matchId === matchId) ||
    (!insertRes && inserted?.matchId === matchId);

  if (!wonRace && inserted) {
    const actorNum = Number(actorUserId);
    const isP1 = Number(inserted.player1Id) === actorNum;
    const myProfile = await ensureProfileRow(dbClient, actorNum, now);
    return {
      ok: true,
      alreadySettled: true,
      soloMode: false,
      matchId: inserted.matchId,
      roomCode: inserted.roomCode,
      winnerUserId: inserted.winnerId ? String(inserted.winnerId) : null,
      player1Id: String(inserted.player1Id),
      player2Id: String(inserted.player2Id),
      player1Total: Number(inserted.player1Total || 0),
      player2Total: Number(inserted.player2Total || 0),
      tokensAwarded: Number(isP1 ? inserted.p1TokensAwarded : inserted.p2TokensAwarded),
      xpAwarded: Number(isP1 ? inserted.p1XpAwarded : inserted.p2XpAwarded),
      p1TokensAwarded: Number(inserted.p1TokensAwarded || 0),
      p2TokensAwarded: Number(inserted.p2TokensAwarded || 0),
      p1XpAwarded: Number(inserted.p1XpAwarded || 0),
      p2XpAwarded: Number(inserted.p2XpAwarded || 0),
      roundsCount: Number(inserted.roundsCount || 0),
      settledAt: Number(inserted.settledAt || now),
      gameProfile: buildProfileResponse(myProfile),
    };
  }

  // Winning inserter writes round breakdown rows + updates both player profiles + finishes room
  for (let i = 0; i < rawRounds.length; i += 1) {
    const r = rawRounds[i];
    const rIdx = Number(r.round ?? r.roundIndex ?? i + 1);
    await dbClient
      .insert(gameMatchRounds)
      .values({
        id: `${matchId}_r${rIdx}`,
        matchId,
        roundIndex: rIdx,
        topicId: String(r.topicId || ''),
        askerId: Number(r.askerUserId ?? r.askerId ?? player1Id),
        answererId: Number(r.answererUserId ?? r.answererId ?? player2Id),
        askerScore: Math.max(0, Math.round(Number(r.askerScore || 0))),
        answererScore: Math.max(0, Math.round(Number(r.answererScore || 0))),
        askerAccuracy: Math.max(0, Math.min(100, Math.round(Number(r.askerAccuracy || 0)))),
        answererAccuracy: Math.max(0, Math.min(100, Math.round(Number(r.answererAccuracy || 0)))),
        askerWpm: Math.max(0, Math.min(260, Math.round(Number(r.askerWpm || 0)))),
        answererWpm: Math.max(0, Math.min(260, Math.round(Number(r.answererWpm || 0)))),
        payloadJson: JSON.stringify({
          topicTitle: r.topicTitle || '',
          questionText: r.questionText || '',
          answerText: r.answerText || '',
        }),
      })
      .onConflictDoNothing({ target: gameMatchRounds.id })
      .run();
  }

  const updatePlayer = async (uid, outcome, reward, metrics) => {
    const uidStr = String(uid);
    const row = await ensureProfileRow(dbClient, uid, now);
    const prevMatches = Number(row?.matchesPlayed || 0);
    const prevRounds = Number(row?.roundsPlayed || 0);
    const nextXp = Number(row?.arcadeXp || 0) + reward.xp;
    const nextTokens = Number(row?.tokens || 0) + reward.tokens;
    const nextRank = computeRankTier(nextXp);
    const nextWins = Number(row?.wins || 0) + (outcome === 'win' ? 1 : 0);
    const nextLosses = Number(row?.losses || 0) + (outcome === 'loss' ? 1 : 0);
    const nextDraws = Number(row?.draws || 0) + (outcome === 'draw' ? 1 : 0);
    const nextStreak = outcome === 'win' ? Number(row?.winStreak || 0) + 1 : 0;
    const nextBestStreak = Math.max(Number(row?.bestWinStreak || 0), nextStreak);
    const nextAvgAcc =
      metrics.avgAccuracy > 0
        ? computeIncrementalMean(row?.avgAccuracy, prevRounds, metrics.avgAccuracy)
        : Number(row?.avgAccuracy || 0);
    const nextAvgWpm =
      metrics.avgWpm > 0
        ? computeIncrementalMean(row?.avgWpm, prevRounds, metrics.avgWpm)
        : Number(row?.avgWpm || 0);

    const avgTopicBeta =
      rawRounds.length > 0
        ? rawRounds.reduce((s, r) => s + getTopicBeta(r.topicId), 0) / rawRounds.length
        : 0;
    const avgTier =
      rawRounds.length > 0
        ? rawRounds.reduce((s, r) => s + Math.max(1, Math.min(5, Number(r.challengeTier || 1))), 0) / rawRounds.length
        : 1;
    const beta = computeRoundDifficultyBeta(config, avgTopicBeta, avgTier);
    const bird =
      metrics.irtAvgScore !== null && metrics.irtWeight > 0
        ? updateBirdbrain(
            { skillTheta: row?.skillTheta, estimatedBand: row?.estimatedBand },
            {
              scoreNorm: metrics.irtAvgScore / 100,
              beta,
              totalTurns: prevRounds + metrics.irtWeight,
            }
          )
        : {
            skillTheta: Number.isFinite(Number(row?.skillTheta))
              ? Number(row.skillTheta)
              : BIRDBRAIN_PARAMS.defaultTheta,
            estimatedBand: Number.isFinite(Number(row?.estimatedBand))
              ? Number(row.estimatedBand)
              : estimateIeltsBand(BIRDBRAIN_PARAMS.defaultTheta),
            prevBand: Number.isFinite(Number(row?.estimatedBand))
              ? Number(row.estimatedBand)
              : estimateIeltsBand(BIRDBRAIN_PARAMS.defaultTheta),
            deltaBand: 0,
          };
    let nextHlr = normalizeHlrMemory(row?.hlrMemoryJson);
    for (const r of rawRounds) {
      const skipAskerHlr = Boolean(r.voidForIrt || r.askerTimedOut || r.askerNonSpeech || r.askerUnsafe);
      const skipAnsHlr = Boolean(r.voidForIrt || r.answererTimedOut || r.answererNonSpeech || r.answererUnsafe);
      if (String(r.askerUserId ?? r.askerId ?? '') === uidStr && r.askerSkills && !skipAskerHlr) {
        nextHlr = applyTurnSkillsToHlr(nextHlr, r.askerSkills, now);
      }
      if (String(r.answererUserId ?? r.answererId ?? '') === uidStr && r.answererSkills && !skipAnsHlr) {
        nextHlr = applyTurnSkillsToHlr(nextHlr, r.answererSkills, now);
      }
    }

    await dbClient
      .update(gameProfiles)
      .set({
        arcadeXp: nextXp,
        tokens: nextTokens,
        rankTier: nextRank,
        wins: nextWins,
        losses: nextLosses,
        draws: nextDraws,
        winStreak: nextStreak,
        bestWinStreak: nextBestStreak,
        matchesPlayed: prevMatches + 1,
        roundsPlayed: prevRounds + rawRounds.length,
        avgAccuracy: nextAvgAcc,
        avgWpm: nextAvgWpm,
        skillTheta: bird.skillTheta,
        estimatedBand: bird.estimatedBand,
        hlrMemoryJson: JSON.stringify(nextHlr),
        updatedAt: now,
      })
      .where(eq(gameProfiles.userId, uid))
      .run();
    return bird;
  };

  const p1Bird = await updatePlayer(player1Id, p1Outcome, p1Reward, p1Metrics);
  const p2Bird = await updatePlayer(player2Id, p2Outcome, p2Reward, p2Metrics);
  await Promise.all([
    cache?.delete?.(`rank:me:${player1Id}`).catch(() => {}),
    cache?.delete?.(`rank:me:${player2Id}`).catch(() => {}),
  ]);

  await dbClient
    .update(gameRooms)
    .set({ status: 'finished' })
    .where(eq(gameRooms.roomCode, roomCode))
    .run()
    .catch(() => {});

  await dbClient
    .update(userPresence)
    .set({ inRoomCode: null })
    .where(and(eq(userPresence.userId, player1Id), eq(userPresence.inRoomCode, roomCode)))
    .run()
    .catch(() => {});
  await dbClient
    .update(userPresence)
    .set({ inRoomCode: null })
    .where(and(eq(userPresence.userId, player2Id), eq(userPresence.inRoomCode, roomCode)))
    .run()
    .catch(() => {});

  const actorNum = Number(actorUserId);
  const isP1 = player1Id === actorNum;
  const updatedMyProfile = await dbClient
    .select()
    .from(gameProfiles)
    .where(eq(gameProfiles.userId, actorNum))
    .get();

  return {
    ok: true,
    alreadySettled: false,
    soloMode: false,
    matchId,
    roomCode,
    winnerUserId: winnerId ? String(winnerId) : null,
    player1Id: String(player1Id),
    player2Id: String(player2Id),
    player1Total: p1Total,
    player2Total: p2Total,
    tokensAwarded: isP1 ? p1Reward.tokens : p2Reward.tokens,
    xpAwarded: isP1 ? p1Reward.xp : p2Reward.xp,
    p1TokensAwarded: p1Reward.tokens,
    p2TokensAwarded: p2Reward.tokens,
    p1XpAwarded: p1Reward.xp,
    p2XpAwarded: p2Reward.xp,
    prevBand: isP1 ? p1Bird.prevBand : p2Bird.prevBand,
    estimatedBand: isP1 ? p1Bird.estimatedBand : p2Bird.estimatedBand,
    bandDelta: isP1 ? p1Bird.deltaBand : p2Bird.deltaBand,
    roundsCount: rawRounds.length,
    settledAt: now,
    gameProfile: buildProfileResponse(updatedMyProfile, now),
  };
}

export async function handleSettleMatch(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  return settleMatchAtomic(db, payload, auth.telegramId, Date.now());
}
