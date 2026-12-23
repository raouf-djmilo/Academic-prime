// Shared Zero-Trust Profile Bootstrap & Sync Library for tgcloud Endpoints
import { db, EndpointError } from 'sdk';
import { and, eq } from 'sdk/db';
import { users, skillProgress, completedLessons, srsVocab } from '../schema.js';
import {
  encodeStreakHistory,
  evaluateStreakDrift,
  getLocalDateInfo,
  parseStreakHistory,
  sanitizeTimeZone,
} from './streakEngine.js';
import { mergeUserMeta } from './metaMerge.js';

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

export async function runProfileBootstrap(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  const tz = sanitizeTimeZone(payload?.timezone);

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
        longestStreak: 0,
        streakFreezes: 1,
        dailyXpGoal: 20,
        todayXp: 0,
        streakHistoryJson: '[]',
        lastCompletedDate: '',
        timezone: tz,
        reminderEnabled: 1,
        reminderHour: 19,
        mutedUntilTs: 0,
        lastNotifDate: '',
        lastNotifStage: '',
        missedNotifCount: 0,
        botBlocked: 0,
        xp: 0,
        credits: 0,
        metaJson: '{}',
        schemaVersion: 3,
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
    // Smart Identity Sync: update identity + timezone only, preserving Band/XP/Streak/meta forever
    await db
      .update(users)
      .set({
        firstName: auth.firstName,
        lastName: auth.lastName,
        username: auth.username,
        photoUrl: auth.photoUrl || userRow.photoUrl || '',
        languageCode: auth.languageCode,
        isPremium: auth.isPremium,
        timezone: payload?.timezone ? tz : userRow.timezone || 'UTC',
        lastSeenAt: now,
      })
      .where(eq(users.telegramId, auth.telegramId))
      .run();

    userRow = await db.select().from(users).where(eq(users.telegramId, auth.telegramId)).get();
  }

  const drifted = await evaluateStreakDrift(userRow, now, payload?.timezone || userRow.timezone);
  const { litDates, frozenDates } = parseStreakHistory(drifted.streakHistoryJson);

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
    Number(drifted.xp || 0) > 0 || (lessonRows || []).length > 0 || (srsRows || []).length > 0;

  return {
    ok: true,
    syncedAt: now,
    user: {
      telegramId: String(drifted.telegramId),
      firstName: drifted.firstName,
      lastName: drifted.lastName,
      username: drifted.username,
      photoUrl: drifted.photoUrl,
      nativeLang: drifted.nativeLang,
      targetTrack: drifted.targetTrack,
      currentBand:
        hasRealProgress && Number(drifted.currentBand) > 0 ? Number(drifted.currentBand) : null,
      targetBand: Number(drifted.targetBand || 7.5),
      streakDays: hasRealProgress || drifted.lastCompletedDate ? Number(drifted.streakDays || 0) : 0,
      longestStreak: Number(drifted.longestStreak || 0),
      streakFreezes: Math.max(0, Math.min(2, Number(drifted.streakFreezes ?? 1))),
      dailyXpGoal: Math.max(10, Number(drifted.dailyXpGoal || 20)),
      todayXp: Math.max(0, Number(drifted.todayXp || 0)),
      lastCompletedDate: String(drifted.lastCompletedDate || ''),
      streakHistory: litDates,
      frozenDates,
      timezone: String(drifted.timezone || tz),
      reminderEnabled: Number(drifted.reminderEnabled ?? 1) === 1,
      reminderHour: Number.isFinite(Number(drifted.reminderHour)) ? Number(drifted.reminderHour) : 19,
      mutedUntilTs: Number(drifted.mutedUntilTs || 0),
      xp: Number(drifted.xp || 0),
      meta: safeParseJson(drifted.metaJson, {}),
      schemaVersion: Number(drifted.schemaVersion || 3),
      lastActiveDate: drifted.lastActiveDate,
      createdAt: Number(drifted.createdAt || now),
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

  let existing = await db.select().from(users).where(eq(users.telegramId, auth.telegramId)).get();
  if (!existing) {
    await runProfileBootstrap(ctx, payload);
    existing = await db.select().from(users).where(eq(users.telegramId, auth.telegramId)).get();
  }

  const tz = sanitizeTimeZone(payload.timezone || existing?.timezone);
  const { dateStr: localToday } = getLocalDateInfo(tz, now);

  const prevMeta = safeParseJson(existing?.metaJson, {});
  const incomingMeta = payload?.meta && typeof payload.meta === 'object' ? payload.meta : {};
  const mergedMeta = JSON.stringify(mergeUserMeta(prevMeta, incomingMeta, now));

  const prevParsedHistory = parseStreakHistory(existing?.streakHistoryJson);
  const mergedLit = Array.isArray(payload.streakHistory)
    ? Array.from(new Set([...prevParsedHistory.litDates, ...payload.streakHistory]))
    : prevParsedHistory.litDates;
  const mergedFrozen = Array.isArray(payload.frozenDates)
    ? Array.from(new Set([...prevParsedHistory.frozenDates, ...payload.frozenDates]))
    : prevParsedHistory.frozenDates;

  const incomingGoal = Number(payload.dailyXpGoal);
  const validGoal = [10, 20, 30, 40, 50, 60].includes(incomingGoal)
    ? incomingGoal
    : Number(existing?.dailyXpGoal ?? 20);

  const incomingHour = Number(payload.reminderHour);
  const validHour =
    Number.isFinite(incomingHour) && incomingHour >= 0 && incomingHour <= 23
      ? Math.round(incomingHour)
      : Number(existing?.reminderHour ?? 19);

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
          ? Math.max(0, payload.streakDays)
          : Number(existing?.streakDays ?? 0),
      longestStreak:
        typeof payload.longestStreak === 'number'
          ? Math.max(Number(existing?.longestStreak ?? 0), payload.longestStreak)
          : Number(existing?.longestStreak ?? 0),
      streakFreezes:
        typeof payload.streakFreezes === 'number'
          ? Math.max(0, Math.min(2, payload.streakFreezes))
          : Number(existing?.streakFreezes ?? 1),
      dailyXpGoal: validGoal,
      todayXp:
        typeof payload.todayXp === 'number'
          ? Math.max(0, payload.todayXp)
          : Number(existing?.todayXp ?? 0),
      lastCompletedDate:
        typeof payload.lastCompletedDate === 'string' && payload.lastCompletedDate
          ? payload.lastCompletedDate
          : String(existing?.lastCompletedDate || ''),
      streakHistoryJson: encodeStreakHistory(mergedLit, mergedFrozen),
      timezone: tz,
      reminderEnabled:
        typeof payload.reminderEnabled === 'boolean'
          ? payload.reminderEnabled
            ? 1
            : 0
          : Number(existing?.reminderEnabled ?? 1),
      reminderHour: validHour,
      mutedUntilTs:
        typeof payload.mutedUntilTs === 'number'
          ? Math.max(0, payload.mutedUntilTs)
          : Number(existing?.mutedUntilTs ?? 0),
      xp: typeof payload.xp === 'number' ? payload.xp : Number(existing?.xp ?? 0),
      metaJson: mergedMeta,
      lastActiveDate:
        Number(payload.xp ?? existing?.xp ?? 0) > 0
          ? localToday
          : String(existing?.lastActiveDate || ''),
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
