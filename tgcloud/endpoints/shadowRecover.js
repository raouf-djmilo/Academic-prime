// POST /api/games/voxduel/shadow-recover (Phase B.1 — 2-Second Shadow Recovery)
// Grants +5 Arcade XP once per (roomCode, round, role) and boosts HLR half-life for recovered skills.
// Uses existing drill_claims PK for atomic idempotency (zero extra tables needed).
import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { requireAuthUser } from '../lib/profileSync.js';
import { computeRankTier, normalizeRoomCode } from '../lib/gameUtils.js';
import {
  BIRDBRAIN_PARAMS,
  HLR_SKILL_KEYS,
  computeShadowRecoveryMatch,
  estimateIeltsBand,
  normalizeHlrMemory,
  pickWeakestSkill,
  recordHlrOutcome,
} from '../lib/learningBrain.js';
import { drillClaims, gameProfiles } from '../schema.js';

const SHADOW_RECOVERY_XP = 5;

export default async function (input = {}, ctx) {
  const auth = requireAuthUser(ctx);
  const uid = Number(auth.telegramId);
  const now = Date.now();

  const roomCode = normalizeRoomCode(input.roomCode || 'SOLO');
  const roundIndex = Math.max(1, Math.min(20, Math.round(Number(input.round || 1))));
  const role = input.role === 'answerer' ? 'answerer' : 'asker';
  const expectedText = String(input.expectedText || '').trim();
  const spokenText = String(input.spokenText || '').trim();

  if (!expectedText || !spokenText) {
    throw new EndpointError('Expected and spoken text are required.', { code: 'INVALID_INPUT' });
  }

  const match = computeShadowRecoveryMatch(expectedText, spokenText);
  if (!match.passed) {
    return {
      ok: false,
      recovered: false,
      matchPct: match.pct,
      xpAwarded: 0,
      error: `Matched ${match.pct}% — aim for 85%+ to recover.`,
    };
  }

  const claimKey = `shadow:${uid}:${roomCode}:${roundIndex}:${role}`;
  const insertRes = await db
    .insert(drillClaims)
    .values({
      claimKey,
      telegramId: uid,
      drillId: `vox_shadow_${roomCode}_r${roundIndex}_${role}`,
      selectedIndex: Math.min(100, match.pct),
      isCorrect: 1,
      createdAt: now,
    })
    .onConflictDoNothing({ target: drillClaims.claimKey })
    .run();

  const wonClaim = !insertRes || Number(insertRes.changes ?? 1) > 0;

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

  const rawSkills = Array.isArray(input.skills) ? input.skills : [];
  const skills = rawSkills.filter((k) => HLR_SKILL_KEYS.includes(String(k)));
  const effectiveSkills = skills.length > 0 ? skills : ['pos_verb_slot'];

  let nextMemory = normalizeHlrMemory(profile?.hlrMemoryJson);
  let nextXp = Number(profile?.arcadeXp || 0);
  let xpAwarded = 0;

  if (wonClaim) {
    nextXp += SHADOW_RECOVERY_XP;
    xpAwarded = SHADOW_RECOVERY_XP;
    for (const k of effectiveSkills) {
      nextMemory = recordHlrOutcome(nextMemory, String(k), true, now);
    }

    await db
      .update(gameProfiles)
      .set({
        arcadeXp: nextXp,
        rankTier: computeRankTier(nextXp),
        hlrMemoryJson: JSON.stringify(nextMemory),
        updatedAt: now,
      })
      .where(eq(gameProfiles.userId, uid))
      .run();
  }

  const skillTheta = Number.isFinite(Number(profile?.skillTheta))
    ? Number(profile.skillTheta)
    : BIRDBRAIN_PARAMS.defaultTheta;
  const estimatedBand = Number.isFinite(Number(profile?.estimatedBand))
    ? Number(profile.estimatedBand)
    : estimateIeltsBand(skillTheta);

  return {
    ok: true,
    recovered: true,
    alreadyClaimed: !wonClaim,
    matchPct: match.pct,
    xpAwarded,
    recoveredSkills: effectiveSkills,
    gameProfile: {
      arcadeXp: nextXp,
      tokens: Number(profile?.tokens || 0),
      rankTier: computeRankTier(nextXp),
      wins: Number(profile?.wins || 0),
      losses: Number(profile?.losses || 0),
      draws: Number(profile?.draws || 0),
      winStreak: Number(profile?.winStreak || 0),
      bestWinStreak: Number(profile?.bestWinStreak || 0),
      matchesPlayed: Number(profile?.matchesPlayed || 0),
      soloSessions: Number(profile?.soloSessions || 0),
      roundsPlayed: Number(profile?.roundsPlayed || 0),
      avgAccuracy: Number(profile?.avgAccuracy || 0),
      avgWpm: Number(profile?.avgWpm || 0),
      skillTheta,
      estimatedBand,
      weakestSkill: pickWeakestSkill(nextMemory, now, { includeHealthy: true }),
      updatedAt: now,
    },
  };
}
