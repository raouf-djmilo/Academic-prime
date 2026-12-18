// Shared Zero-Trust Profile Bootstrap & Sync Library for tgcloud Endpoints
import { db, EndpointError } from 'sdk';
import { and, eq } from 'sdk/db';
import { users, skillProgress, completedLessons, srsVocab } from '../schema.js';

export function requireAuthUser(ctx) {
  const authUser = ctx?.initData?.user;
  if (!authUser || !authUser.id) {
    throw new EndpointError('Unauthorized: verified Telegram initData required', {
      code: 'UNAUTHORIZED',
    });
  }
  return {
    telegramId: Number(authUser.id),
    firstName: String(authUser.first_name || 'Learner'),
    lastName: String(authUser.last_name || ''),
    username: String(authUser.username || ''),
    photoUrl: String(authUser.photo_url || ''),
    languageCode: String(authUser.language_code || 'en'),
    isPremium: authUser.is_premium ? 1 : 0,
  };
}

function safeParseJson(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export async function runProfileBootstrap(ctx) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  const today = new Date().toISOString().slice(0, 10);

  let userRow = await db.select().from(users).where(eq(users.telegramId, auth.telegramId)).get();

  if (!userRow) {
    await db
      .insert(users)
      .values({
        telegramId: auth.telegramId,
        firstName: auth.firstName,
        lastName: auth.lastName,
        username: auth.username,
        photoUrl: auth.photoUrl,
        languageCode: auth.languageCode,
        isPremium: auth.isPremium,
        nativeLang: 'ar',
        targetTrack: 'en-ielts',
        currentBand: 0,
        targetBand: 7.5,
        streakDays: 0,
        xp: 0,
        credits: 0,
        metaJson: '{}',
        schemaVersion: 2,
        lastActiveDate: '',
        lastSeenAt: now,
        createdAt: now,
      })
      .onConflictDoNothing({ target: users.telegramId })
      .run();

    await db
      .insert(skillProgress)
      .values({
        telegramId: auth.telegramId,
        listening: 0,
        reading: 0,
        writing: 0,
        speaking: 0,
        updatedAt: now,
      })
      .onConflictDoNothing({ target: skillProgress.telegramId })
      .run();

    userRow = await db.select().from(users).where(eq(users.telegramId, auth.telegramId)).get();
  } else {
    // Smart Identity Sync: update identity only, preserving Band/XP/Streak/meta forever
    await db
      .update(users)
      .set({
        firstName: auth.firstName,
        lastName: auth.lastName,
        username: auth.username,
        photoUrl: auth.photoUrl || userRow.photoUrl || '',
        languageCode: auth.languageCode,
        isPremium: auth.isPremium,
        lastSeenAt: now,
      })
      .where(eq(users.telegramId, auth.telegramId))
      .run();

    userRow = await db.select().from(users).where(eq(users.telegramId, auth.telegramId)).get();
  }

  let skillRow = await db
    .select()
    .from(skillProgress)
    .where(eq(skillProgress.telegramId, auth.telegramId))
    .get();

  if (!skillRow) {
    await db
      .insert(skillProgress)
      .values({
        telegramId: auth.telegramId,
        listening: 0,
        reading: 0,
        writing: 0,
        speaking: 0,
        updatedAt: now,
      })
      .onConflictDoNothing({ target: skillProgress.telegramId })
      .run();
    skillRow = await db
      .select()
      .from(skillProgress)
      .where(eq(skillProgress.telegramId, auth.telegramId))
      .get();
  }

  const lessonRows = await db
    .select()
    .from(completedLessons)
    .where(eq(completedLessons.telegramId, auth.telegramId))
    .all();

  const srsRows = await db
    .select()
    .from(srsVocab)
    .where(eq(srsVocab.telegramId, auth.telegramId))
    .all();

  const dueSrsCount = (srsRows || []).filter((r) => Number(r.dueAt || 0) <= now).length;
  const hasRealProgress =
    Number(userRow.xp || 0) > 0 || (lessonRows || []).length > 0 || (srsRows || []).length > 0;

  return {
    ok: true,
    syncedAt: now,
    user: {
      telegramId: String(userRow.telegramId),
      firstName: userRow.firstName,
      lastName: userRow.lastName,
      username: userRow.username,
      photoUrl: userRow.photoUrl,
      nativeLang: userRow.nativeLang,
      targetTrack: userRow.targetTrack,
      currentBand:
        hasRealProgress && Number(userRow.currentBand) > 0 ? Number(userRow.currentBand) : null,
      targetBand: Number(userRow.targetBand || 7.5),
      streakDays: hasRealProgress ? Number(userRow.streakDays || 0) : 0,
      xp: Number(userRow.xp || 0),
      meta: safeParseJson(userRow.metaJson, {}),
      schemaVersion: Number(userRow.schemaVersion || 2),
      lastActiveDate: userRow.lastActiveDate,
    },
    skillBands: hasRealProgress
      ? {
          listening: Number(skillRow?.listening ?? 0),
          reading: Number(skillRow?.reading ?? 0),
          writing: Number(skillRow?.writing ?? 0),
          speaking: Number(skillRow?.speaking ?? 0),
        }
      : { listening: 0, reading: 0, writing: 0, speaking: 0 },
    completedLessons: (lessonRows || []).map((r) => ({
      unit_id: r.unitId,
      skill_id: r.skillId,
      score_percent: Number(r.scorePercent || 0),
      updated_at: Number(r.updatedAt || now),
    })),
    srsCards: (srsRows || []).map((r) => ({
      ...safeParseJson(r.cardJson, {}),
      word: r.word,
      intervalDays: Number(r.intervalDays || 0),
      easeFactor: Number(r.easeFactor || 2.5),
      reps: Number(r.reps || 0),
      dueAt: Number(r.dueAt || now),
    })),
    dueSrsCount,
  };
}

export async function runProfileSync(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  const today = new Date().toISOString().slice(0, 10);

  let existing = await db.select().from(users).where(eq(users.telegramId, auth.telegramId)).get();
  if (!existing) {
    await runProfileBootstrap(ctx);
    existing = await db.select().from(users).where(eq(users.telegramId, auth.telegramId)).get();
  }

  const prevMeta = safeParseJson(existing?.metaJson, {});
  const incomingMeta = payload?.meta && typeof payload.meta === 'object' ? payload.meta : {};
  const mergedMeta = JSON.stringify({ ...prevMeta, ...incomingMeta });

  await db
    .update(users)
    .set({
      nativeLang: payload.nativeLang ?? existing?.nativeLang ?? 'ar',
      targetTrack: payload.targetTrack ?? existing?.targetTrack ?? 'en-ielts',
      currentBand:
        payload.currentBand === null
          ? 0
          : typeof payload.currentBand === 'number'
          ? payload.currentBand
          : Number(existing?.currentBand ?? 0),
      targetBand:
        typeof payload.targetBand === 'number'
          ? payload.targetBand
          : Number(existing?.targetBand ?? 7.5),
      streakDays:
        typeof payload.streakDays === 'number'
          ? payload.streakDays
          : Number(existing?.streakDays ?? 0),
      xp: typeof payload.xp === 'number' ? payload.xp : Number(existing?.xp ?? 0),
      metaJson: mergedMeta,
      lastActiveDate: Number(payload.xp ?? existing?.xp ?? 0) > 0 ? today : String(existing?.lastActiveDate || ''),
      lastSeenAt: now,
    })
    .where(eq(users.telegramId, auth.telegramId))
    .run();

  if (payload.skillBands && typeof payload.skillBands === 'object') {
    const listening = Number(payload.skillBands.listening ?? 0);
    const reading = Number(payload.skillBands.reading ?? 0);
    const writing = Number(payload.skillBands.writing ?? 0);
    const speaking = Number(payload.skillBands.speaking ?? 0);
    await db
      .insert(skillProgress)
      .values({
        telegramId: auth.telegramId,
        listening,
        reading,
        writing,
        speaking,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: skillProgress.telegramId,
        set: { listening, reading, writing, speaking, updatedAt: now },
      })
      .run();
  }

  if (payload.completedSkillsByUnit && typeof payload.completedSkillsByUnit === 'object') {
    for (const [unitId, skillMap] of Object.entries(payload.completedSkillsByUnit)) {
      if (!skillMap || typeof skillMap !== 'object') continue;
      for (const [skillId, score] of Object.entries(skillMap)) {
        const numericScore = Number(score);
        if (numericScore > 0) {
          const found = await db
            .select()
            .from(completedLessons)
            .where(
              and(
                eq(completedLessons.telegramId, auth.telegramId),
                eq(completedLessons.unitId, unitId),
                eq(completedLessons.skillId, skillId)
              )
            )
            .get();
          if (found) {
            await db
              .update(completedLessons)
              .set({ scorePercent: Math.max(Number(found.scorePercent || 0), numericScore), updatedAt: now })
              .where(eq(completedLessons.id, found.id))
              .run();
          } else {
            await db
              .insert(completedLessons)
              .values({
                telegramId: auth.telegramId,
                unitId,
                skillId,
                scorePercent: numericScore,
                updatedAt: now,
              })
              .run();
          }
        }
      }
    }
  }

  if (payload.completedCheckpoints && typeof payload.completedCheckpoints === 'object') {
    for (const [unitId, done] of Object.entries(payload.completedCheckpoints)) {
      if (!done) continue;
      const found = await db
        .select()
        .from(completedLessons)
        .where(
          and(
            eq(completedLessons.telegramId, auth.telegramId),
            eq(completedLessons.unitId, unitId),
            eq(completedLessons.skillId, 'checkpoint')
          )
        )
        .get();
      if (!found) {
        await db
          .insert(completedLessons)
          .values({
            telegramId: auth.telegramId,
            unitId,
            skillId: 'checkpoint',
            scorePercent: 100,
            updatedAt: now,
          })
          .run();
      }
    }
  }

  if (Array.isArray(payload.srsCards)) {
    for (const card of payload.srsCards.slice(0, 120)) {
      if (!card?.word) continue;
      const word = String(card.word);
      const cardJson = JSON.stringify(card);
      const intervalDays = Number(card.intervalDays || 0);
      const easeFactor = Number(card.easeFactor || 2.5);
      const reps = Number(card.reps || 0);
      const dueAt = Number(card.dueAt || now);

      const found = await db
        .select()
        .from(srsVocab)
        .where(and(eq(srsVocab.telegramId, auth.telegramId), eq(srsVocab.word, word)))
        .get();

      if (found) {
        await db
          .update(srsVocab)
          .set({ cardJson, intervalDays, easeFactor, reps, dueAt })
          .where(eq(srsVocab.id, found.id))
          .run();
      } else {
        await db
          .insert(srsVocab)
          .values({
            telegramId: auth.telegramId,
            word,
            cardJson,
            intervalDays,
            easeFactor,
            reps,
            dueAt,
          })
          .run();
      }
    }
  }

  return { ok: true, syncedAt: now };
}
