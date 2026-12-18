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
        currentBand: 5.5,
        targetBand: 7.5,
        streakDays: 1,
        xp: 0,
        credits: 25,
        metaJson: '{}',
        schemaVersion: 1,
        lastActiveDate: today,
        lastSeenAt: now,
        createdAt: now,
      })
      .onConflictDoNothing({ target: users.telegramId })
      .run();

    await db
      .insert(skillProgress)
      .values({
        telegramId: auth.telegramId,
        listening: 5.5,
        reading: 5.5,
        writing: 5.0,
        speaking: 5.5,
        updatedAt: now,
      })
      .onConflictDoNothing({ target: skillProgress.telegramId })
      .run();

    userRow = await db.select().from(users).where(eq(users.telegramId, auth.telegramId)).get();
  } else {
    // Smart Identity Sync: update identity only, preserving Band/XP/Streak/Credits/meta forever
    let nextStreak = Number(userRow.streakDays || 1);
    const prevDate = String(userRow.lastActiveDate || '');
    if (prevDate && prevDate !== today) {
      const prevMs = Date.parse(prevDate);
      const todayMs = Date.parse(today);
      const dayDiff = Math.round((todayMs - prevMs) / 86400000);
      if (dayDiff === 1) {
        nextStreak += 1;
      } else if (dayDiff > 1) {
        nextStreak = 1;
      }
    }

    await db
      .update(users)
      .set({
        firstName: auth.firstName,
        lastName: auth.lastName,
        username: auth.username,
        photoUrl: auth.photoUrl || userRow.photoUrl || '',
        languageCode: auth.languageCode,
        isPremium: auth.isPremium,
        streakDays: nextStreak,
        lastActiveDate: today,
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
        listening: 5.5,
        reading: 5.5,
        writing: 5.0,
        speaking: 5.5,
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
      currentBand: Number(userRow.currentBand),
      targetBand: Number(userRow.targetBand),
      streakDays: Number(userRow.streakDays),
      xp: Number(userRow.xp),
      credits: Number(userRow.credits),
      meta: safeParseJson(userRow.metaJson, {}),
      schemaVersion: Number(userRow.schemaVersion || 1),
      lastActiveDate: userRow.lastActiveDate,
    },
    skillBands: {
      listening: Number(skillRow?.listening ?? 5.5),
      reading: Number(skillRow?.reading ?? 5.5),
      writing: Number(skillRow?.writing ?? 5.0),
      speaking: Number(skillRow?.speaking ?? 5.5),
    },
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
        typeof payload.currentBand === 'number'
          ? payload.currentBand
          : Number(existing?.currentBand ?? 5.5),
      targetBand:
        typeof payload.targetBand === 'number'
          ? payload.targetBand
          : Number(existing?.targetBand ?? 7.5),
      streakDays:
        typeof payload.streakDays === 'number'
          ? payload.streakDays
          : Number(existing?.streakDays ?? 1),
      xp: typeof payload.xp === 'number' ? payload.xp : Number(existing?.xp ?? 0),
      credits:
        typeof payload.energyBolts === 'number'
          ? payload.energyBolts
          : Number(existing?.credits ?? 25),
      metaJson: mergedMeta,
      lastActiveDate: today,
      lastSeenAt: now,
    })
    .where(eq(users.telegramId, auth.telegramId))
    .run();

  if (payload.skillBands && typeof payload.skillBands === 'object') {
    const listening = Number(payload.skillBands.listening ?? 5.5);
    const reading = Number(payload.skillBands.reading ?? 5.5);
    const writing = Number(payload.skillBands.writing ?? 5.0);
    const speaking = Number(payload.skillBands.speaking ?? 5.5);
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
