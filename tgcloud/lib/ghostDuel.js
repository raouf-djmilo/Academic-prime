// Ghost Duel Server Logic (Phase B.2 — tgcloud SQLite, zero dynamic imports)
// Handles auto-capturing <=3.5KB GhostTapes, listing friend + Academy fallback ghosts,
// and settling Ghost Duels w/ Sanity Bounds, 5/day reward cap, Birdbrain & HLR updates.
import { db, EndpointError } from 'sdk';
import { and, desc, eq, or } from 'sdk/db';
import { requireAuthUser } from './profileSync.js';
import { computeRankTier, validateSettlementSanityBounds } from './gameUtils.js';
import {
  ACADEMY_SPARRING_GHOST,
  GHOST_DAILY_REWARD_CAP,
  GHOST_MAX_TAPES_PER_USER,
  buildGhostTapePayload,
  computeGhostDuelRewards,
  getUtcDayStamp,
} from './ghostMath.js';
import {
  BIRDBRAIN_PARAMS,
  applyTurnSkillsToHlr,
  computeRoundDifficultyBeta,
  estimateIeltsBand,
  normalizeHlrMemory,
  pickWeakestSkill,
  updateBirdbrain,
} from './learningBrain.js';
import { drillClaims, gameProfiles, userFriends, users, voxGhostTapes } from '../schema.js';
import { getTopicBeta } from './topicIndex500.js';

function safeParse(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Saves an eligible round as a GhostTape and trims owner's tapes to max 3 newest.
 */
export async function saveGhostTapeIfEligible(dbClient, ownerUserId, round, paceMode = 'classic', now = Date.now()) {
  const uid = Number(ownerUserId || 0);
  if (!uid) return null;

  const built = buildGhostTapePayload(round, paceMode);
  if (!built) return null;

  const tapeId = `gt_${uid}_${built.topicId}_${now}_${Math.floor(Math.random() * 1000)}`;
  await dbClient
    .insert(voxGhostTapes)
    .values({
      tapeId,
      ownerUserId: uid,
      topicId: built.topicId,
      paceMode: built.paceMode,
      askerScore: built.askerScore,
      answererScore: built.answererScore,
      totalScore: built.totalScore,
      payloadJson: built.payloadJson,
      createdAt: now,
    })
    .onConflictDoNothing({ target: voxGhostTapes.tapeId })
    .run();

  // Keep only the latest/best 3 tapes per owner to keep SQLite tiny
  const existing = await dbClient
    .select()
    .from(voxGhostTapes)
    .where(eq(voxGhostTapes.ownerUserId, uid))
    .orderBy(desc(voxGhostTapes.createdAt))
    .all();

  if (existing.length > GHOST_MAX_TAPES_PER_USER) {
    const toDelete = existing.slice(GHOST_MAX_TAPES_PER_USER);
    for (const old of toDelete) {
      await dbClient
        .delete(voxGhostTapes)
        .where(eq(voxGhostTapes.tapeId, old.tapeId))
        .run()
        .catch(() => {});
    }
  }

  return { tapeId, totalScore: built.totalScore };
}

export async function handleListGhosts(ctx) {
  const auth = requireAuthUser(ctx);
  const uid = Number(auth.telegramId);
  const now = Date.now();

  // Find accepted friends first
  const friendRows = await db
    .select()
    .from(userFriends)
    .where(or(eq(userFriends.userId, uid), eq(userFriends.friendId, uid)))
    .all();

  const friendIds = new Set();
  for (const fr of friendRows || []) {
    const other = Number(fr.userId) === uid ? Number(fr.friendId) : Number(fr.userId);
    if (other > 0 && other !== uid) friendIds.add(other);
  }

  const ghosts = [];
  for (const fid of friendIds) {
    const tapes = await db
      .select()
      .from(voxGhostTapes)
      .where(eq(voxGhostTapes.ownerUserId, fid))
      .orderBy(desc(voxGhostTapes.totalScore), desc(voxGhostTapes.createdAt))
      .limit(1)
      .all();

    if (!tapes || tapes.length === 0) continue;
    const t = tapes[0];
    const u = await db.select().from(users).where(eq(users.telegramId, fid)).get();
    const gp = await db.select().from(gameProfiles).where(eq(gameProfiles.userId, fid)).get();
    const payload = safeParse(t.payloadJson, null);
    if (!payload) continue;

    ghosts.push({
      tapeId: t.tapeId,
      ownerUserId: String(fid),
      ownerDisplayName: u
        ? [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || 'Friend'
        : `Player ${String(fid).slice(-4)}`,
      ownerUsername: u?.username || '',
      ownerAvatarUrl: u?.photoUrl || '',
      ownerEstimatedBand: Number.isFinite(Number(gp?.estimatedBand))
        ? Number(gp.estimatedBand)
        : 5.0,
      isBuiltIn: false,
      topicId: t.topicId,
      topicTitle: t.topicId.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      paceMode: t.paceMode === 'blitz' ? 'blitz' : 'classic',
      askerScore: Number(t.askerScore || 0),
      answererScore: Number(t.answererScore || 0),
      totalScore: Number(t.totalScore || 0),
      createdAt: Number(t.createdAt || now),
      payload,
    });
  }

  // Always include Academy Sparring Ghost (Band 6.0) as reliable fallback so list is never empty
  ghosts.push(ACADEMY_SPARRING_GHOST);

  // Daily reward remaining count
  const day = getUtcDayStamp(now);
  const claims = await db
    .select()
    .from(drillClaims)
    .where(and(eq(drillClaims.telegramId, uid), eq(drillClaims.drillId, `ghost_day_${day}`)))
    .all();

  const dailyUsed = (claims || []).length;

  return {
    ok: true,
    ghosts,
    dailyUsed,
    dailyCap: GHOST_DAILY_REWARD_CAP,
    dailyRemaining: Math.max(0, GHOST_DAILY_REWARD_CAP - dailyUsed),
  };
}

export async function handleSettleGhostDuel(ctx, input = {}) {
  const auth = requireAuthUser(ctx);
  const uid = Number(auth.telegramId);
  const now = Date.now();

  const tapeId = String(input.tapeId || '').trim();
  const attemptId = String(input.attemptId || `${now}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  const paceMode = input.paceMode === 'blitz' ? 'blitz' : 'classic';
  const durationSec = Math.max(1, Math.round(Number(input.durationSec || 40)));

  const myAskerScore = Math.max(0, Math.min(100, Math.round(Number(input.myAskerScore || 0))));
  const myAnswererScore = Math.max(0, Math.min(100, Math.round(Number(input.myAnswererScore || 0))));
  const myTotal = myAskerScore + myAnswererScore;

  // Validate physical Sanity Bounds on submitted turn text & scores
  const sanity = validateSettlementSanityBounds({
    durationSec,
    rounds: [
      {
        askerScore: myAskerScore,
        answererScore: myAnswererScore,
        askerWpm: Number(input.myAskerWpm || 0),
        answererWpm: Number(input.myAnswererWpm || 0),
        questionText: String(input.myQuestionText || ''),
        answerText: String(input.myAnswerText || ''),
      },
    ],
  }, now);
  if (!sanity.ok) {
    throw new EndpointError(sanity.error, { code: sanity.errorCode });
  }

  let ghostTotal = ACADEMY_SPARRING_GHOST.totalScore;
  let ghostTopicId = ACADEMY_SPARRING_GHOST.topicId;
  if (tapeId && tapeId !== ACADEMY_SPARRING_GHOST.tapeId) {
    const tapeRow = await db
      .select()
      .from(voxGhostTapes)
      .where(eq(voxGhostTapes.tapeId, tapeId))
      .get();
    if (tapeRow) {
      ghostTotal = Number(tapeRow.totalScore || 0);
      ghostTopicId = tapeRow.topicId || ghostTopicId;
    }
  } else if (Number.isFinite(Number(input.ghostTotalScore))) {
    ghostTotal = Math.max(0, Math.min(200, Math.round(Number(input.ghostTotalScore))));
  }

  const outcome = myTotal > ghostTotal ? 'win' : myTotal < ghostTotal ? 'loss' : 'draw';

  // Idempotent attempt claim + daily rewarded duel cap (5/day)
  const day = getUtcDayStamp(now);
  const claimKey = `ghost:${uid}:${attemptId}`;
  const dayDrillId = `ghost_day_${day}`;

  const existingDayClaims = await db
    .select()
    .from(drillClaims)
    .where(and(eq(drillClaims.telegramId, uid), eq(drillClaims.drillId, dayDrillId)))
    .all();
  const dailyUsed = (existingDayClaims || []).length;

  const insertClaim = await db
    .insert(drillClaims)
    .values({
      claimKey,
      telegramId: uid,
      drillId: dayDrillId,
      selectedIndex: Math.min(200, myTotal),
      isCorrect: outcome === 'win' ? 1 : 0,
      createdAt: now,
    })
    .onConflictDoNothing({ target: drillClaims.claimKey })
    .run();

  const wonClaim = !insertClaim || Number(insertClaim.changes ?? 1) > 0;
  const reward = wonClaim
    ? computeGhostDuelRewards({ outcome, dailyUsedCount: dailyUsed })
    : { outcome, tokens: 0, xp: 0, capped: false, dailyRemaining: Math.max(0, GHOST_DAILY_REWARD_CAP - dailyUsed) };

  let profile = await db.select().from(gameProfiles).where(eq(gameProfiles.userId, uid)).get();
  if (!profile) {
    await db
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
    profile = await db.select().from(gameProfiles).where(eq(gameProfiles.userId, uid)).get();
  }

  const prevRounds = Number(profile?.roundsPlayed || 0);
  const beta = computeRoundDifficultyBeta({ paceMode }, getTopicBeta(ghostTopicId) * 0.5);
  const bird = updateBirdbrain(
    { skillTheta: profile?.skillTheta, estimatedBand: profile?.estimatedBand },
    { scoreNorm: myTotal / 200, beta, totalTurns: prevRounds + 2 }
  );
  let nextHlr = normalizeHlrMemory(profile?.hlrMemoryJson);
  if (input.askerSkills) nextHlr = applyTurnSkillsToHlr(nextHlr, input.askerSkills, now);
  if (input.answererSkills) nextHlr = applyTurnSkillsToHlr(nextHlr, input.answererSkills, now);

  const nextXp = Number(profile?.arcadeXp || 0) + reward.xp;
  const nextTokens = Number(profile?.tokens || 0) + reward.tokens;

  // Notice: Ghost Duel NEVER touches official 1v1 wins/losses/draws/winStreak/matchesPlayed!
  if (wonClaim) {
    await db
      .update(gameProfiles)
      .set({
        arcadeXp: nextXp,
        tokens: nextTokens,
        rankTier: computeRankTier(nextXp),
        roundsPlayed: prevRounds + 1,
        skillTheta: bird.skillTheta,
        estimatedBand: bird.estimatedBand,
        hlrMemoryJson: JSON.stringify(nextHlr),
        updatedAt: now,
      })
      .where(eq(gameProfiles.userId, uid))
      .run();
  }

  return {
    ok: true,
    alreadySettled: !wonClaim,
    outcome,
    myTotal,
    ghostTotal,
    tokensAwarded: reward.tokens,
    xpAwarded: reward.xp,
    capped: reward.capped,
    dailyRemaining: reward.dailyRemaining,
    prevBand: bird.prevBand,
    estimatedBand: bird.estimatedBand,
    bandDelta: bird.deltaBand,
    gameProfile: {
      arcadeXp: nextXp,
      tokens: nextTokens,
      rankTier: computeRankTier(nextXp),
      wins: Number(profile?.wins || 0),
      losses: Number(profile?.losses || 0),
      draws: Number(profile?.draws || 0),
      winStreak: Number(profile?.winStreak || 0),
      bestWinStreak: Number(profile?.bestWinStreak || 0),
      matchesPlayed: Number(profile?.matchesPlayed || 0),
      soloSessions: Number(profile?.soloSessions || 0),
      roundsPlayed: prevRounds + (wonClaim ? 1 : 0),
      avgAccuracy: Number(profile?.avgAccuracy || 0),
      avgWpm: Number(profile?.avgWpm || 0),
      skillTheta: bird.skillTheta,
      estimatedBand: bird.estimatedBand,
      weakestSkill: pickWeakestSkill(nextHlr, now, { includeHealthy: true }),
      updatedAt: now,
    },
  };
}
