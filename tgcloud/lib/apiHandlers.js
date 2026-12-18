// Shared Telegram Serverless Endpoint Handlers (in tgcloud/lib/ so tgcloud/endpoints/ stays flat)
import { db, EndpointError } from 'sdk';
import { and, eq, sql } from 'sdk/db';
import { requireAuthUser } from './profileSync.js';
import { users, completedLessons, srsVocab, speakingSubmissions } from '../schema.js';

export async function handleRecordLessonProgress(ctx, payload) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  const unitId = String(payload?.unitId || 'unit-1');
  const mode = String(payload?.mode || 'listening');
  const scorePercent = Number(payload?.scorePercent || 100);
  const xpEarned = Number(payload?.xpEarned || (mode === 'checkpoint' ? 60 : 30));
  const boltsDelta = mode === 'checkpoint' ? 10 : 2;

  const existing = await db
    .select()
    .from(completedLessons)
    .where(
      and(
        eq(completedLessons.telegramId, auth.telegramId),
        eq(completedLessons.unitId, unitId),
        eq(completedLessons.skillId, mode)
      )
    )
    .get();

  if (existing) {
    await db
      .update(completedLessons)
      .set({
        scorePercent: Math.max(Number(existing.scorePercent || 0), scorePercent),
        updatedAt: now,
      })
      .where(eq(completedLessons.id, existing.id))
      .run();
  } else {
    await db
      .insert(completedLessons)
      .values({
        telegramId: auth.telegramId,
        unitId,
        skillId: mode,
        scorePercent,
        updatedAt: now,
      })
      .run();
  }

  await db
    .update(users)
    .set({
      xp: sql`${users.xp} + ${xpEarned}`,
      credits: sql`${users.credits} + ${boltsDelta}`,
      lastSeenAt: now,
    })
    .where(eq(users.telegramId, auth.telegramId))
    .run();

  return { ok: true, syncedAt: now };
}

export async function handleSaveSrsWord(ctx, payload) {
  const auth = requireAuthUser(ctx);
  const word = String(payload?.word || '').trim();
  if (!word) {
    throw new EndpointError('Missing word', { code: 'INVALID_WORD' });
  }

  const now = Date.now();
  const existing = await db
    .select()
    .from(srsVocab)
    .where(and(eq(srsVocab.telegramId, auth.telegramId), eq(srsVocab.word, word)))
    .get();

  if (!existing) {
    await db
      .insert(srsVocab)
      .values({
        telegramId: auth.telegramId,
        word,
        cardJson: JSON.stringify(payload?.card || { word }),
        intervalDays: 0,
        easeFactor: 2.5,
        reps: 0,
        dueAt: now,
      })
      .run();

    await db
      .update(users)
      .set({
        xp: sql`${users.xp} + ${5}`,
        lastSeenAt: now,
      })
      .where(eq(users.telegramId, auth.telegramId))
      .run();
  }

  return { ok: true, syncedAt: now };
}

export async function handleReviewSrsCard(ctx, payload) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  const xpGain = payload?.rating === 'again' ? 2 : 5;

  await db
    .update(users)
    .set({
      xp: sql`${users.xp} + ${xpGain}`,
      lastSeenAt: now,
    })
    .where(eq(users.telegramId, auth.telegramId))
    .run();

  return { ok: true, syncedAt: now };
}

export async function handlePublishSpeakingPeer(ctx, payload) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  const cost = Number(payload?.boltCost ?? 1);

  await db
    .insert(speakingSubmissions)
    .values({
      telegramId: auth.telegramId,
      alias: auth.firstName,
      topic: String(payload?.topic || 'Cue Card'),
      prompt: String(payload?.prompt || ''),
      durationSec: Number(payload?.durationSec || 15),
      wpm: Number(payload?.wpm || 120),
      pauseRatio: Number(payload?.pauseRatio || 12),
      transcriptSnippet: String(payload?.snippet || ''),
      createdAt: now,
    })
    .run();

  await db
    .update(users)
    .set({
      credits: sql`MAX(0, ${users.credits} - ${cost})`,
      xp: sql`${users.xp} + ${25}`,
      lastSeenAt: now,
    })
    .where(eq(users.telegramId, auth.telegramId))
    .run();

  return { ok: true, syncedAt: now };
}

export async function handleSubmitPeerReview(ctx, payload) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  const { submissionId, score } = payload || {};

  if (submissionId) {
    const numericScore = Number(score || 7.0);
    await db
      .update(speakingSubmissions)
      .set({
        ratingsCount: sql`${speakingSubmissions.ratingsCount} + 1`,
        avgScore: sql`((${speakingSubmissions.avgScore} * ${speakingSubmissions.ratingsCount}) + ${numericScore}) / (${speakingSubmissions.ratingsCount} + 1)`,
      })
      .where(eq(speakingSubmissions.id, Number(submissionId)))
      .run();
  }

  await db
    .update(users)
    .set({
      credits: sql`${users.credits} + ${3}`,
      xp: sql`${users.xp} + ${15}`,
      lastSeenAt: now,
    })
    .where(eq(users.telegramId, auth.telegramId))
    .run();

  return { ok: true, syncedAt: now };
}
