// Shared Zero-Trust Profile Bootstrap & Sync Library for tgcloud Endpoints

export function normalizeInvocation(arg1, arg2) {
  if (arg1 && (arg1.db || arg1.auth || arg1.initData || arg1.telegram)) {
    return { ctx: arg1, payload: arg2 || {} };
  }
  if (arg2 && (arg2.db || arg2.auth || arg2.initData || arg2.telegram)) {
    return { ctx: arg2, payload: arg1 || {} };
  }
  return { ctx: arg1 || {}, payload: arg2 || {} };
}

export function requireAuthUser(ctx) {
  const authUser = ctx?.auth?.user || ctx?.initData?.user || ctx?.user;
  if (!authUser || !authUser.id) {
    return null;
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
  if (!auth) {
    return { ok: false, error: 'Unauthorized: verified Telegram initData required' };
  }

  const now = Date.now();
  const today = new Date().toISOString().slice(0, 10);

  let userRow = await ctx.db.get(`SELECT * FROM users WHERE telegram_id = ?`, [auth.telegramId]);

  if (!userRow) {
    await ctx.db.run(
      `INSERT INTO users (
        telegram_id, first_name, last_name, username, photo_url, language_code, is_premium,
        native_lang, target_track, current_band, target_band, streak_days, xp, credits,
        meta_json, schema_version, last_active_date, last_seen_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'ar', 'en-ielts', 5.5, 7.5, 1, 0, 25, '{}', 1, ?, ?, ?)`,
      [
        auth.telegramId,
        auth.firstName,
        auth.lastName,
        auth.username,
        auth.photoUrl,
        auth.languageCode,
        auth.isPremium,
        today,
        now,
        now,
      ]
    );

    await ctx.db.run(
      `INSERT OR IGNORE INTO skill_progress (telegram_id, listening, reading, writing, speaking, updated_at)
       VALUES (?, 5.5, 5.5, 5.0, 5.5, ?)`,
      [auth.telegramId, now]
    );

    userRow = await ctx.db.get(`SELECT * FROM users WHERE telegram_id = ?`, [auth.telegramId]);
  } else {
    // Smart Identity Sync: update profile identity only, preserving Band/XP/Streak/Credits/meta_json forever
    let nextStreak = Number(userRow.streak_days || 1);
    const prevDate = String(userRow.last_active_date || '');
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

    await ctx.db.run(
      `UPDATE users SET
        first_name = ?,
        last_name = ?,
        username = ?,
        photo_url = CASE WHEN ? != '' THEN ? ELSE photo_url END,
        language_code = ?,
        is_premium = ?,
        streak_days = ?,
        last_active_date = ?,
        last_seen_at = ?
       WHERE telegram_id = ?`,
      [
        auth.firstName,
        auth.lastName,
        auth.username,
        auth.photoUrl,
        auth.photoUrl,
        auth.languageCode,
        auth.isPremium,
        nextStreak,
        today,
        now,
        auth.telegramId,
      ]
    );

    userRow = await ctx.db.get(`SELECT * FROM users WHERE telegram_id = ?`, [auth.telegramId]);
  }

  let skillRow = await ctx.db.get(`SELECT * FROM skill_progress WHERE telegram_id = ?`, [
    auth.telegramId,
  ]);
  if (!skillRow) {
    await ctx.db.run(
      `INSERT OR IGNORE INTO skill_progress (telegram_id, listening, reading, writing, speaking, updated_at)
       VALUES (?, 5.5, 5.5, 5.0, 5.5, ?)`,
      [auth.telegramId, now]
    );
    skillRow = await ctx.db.get(`SELECT * FROM skill_progress WHERE telegram_id = ?`, [
      auth.telegramId,
    ]);
  }

  const lessonRows = await ctx.db.all(
    `SELECT unit_id, skill_id, score_percent, updated_at FROM completed_lessons WHERE telegram_id = ?`,
    [auth.telegramId]
  );

  const srsRows = await ctx.db.all(
    `SELECT word, card_json, interval_days, ease_factor, reps, due_at FROM srs_vocab WHERE telegram_id = ?`,
    [auth.telegramId]
  );

  const dueSrsCount = (srsRows || []).filter((r) => Number(r.due_at || 0) <= now).length;

  return {
    ok: true,
    syncedAt: now,
    user: {
      telegramId: String(userRow.telegram_id),
      firstName: userRow.first_name,
      lastName: userRow.last_name,
      username: userRow.username,
      photoUrl: userRow.photo_url,
      nativeLang: userRow.native_lang,
      targetTrack: userRow.target_track,
      currentBand: Number(userRow.current_band),
      targetBand: Number(userRow.target_band),
      streakDays: Number(userRow.streak_days),
      xp: Number(userRow.xp),
      credits: Number(userRow.credits),
      meta: safeParseJson(userRow.meta_json, {}),
      schemaVersion: Number(userRow.schema_version || 1),
      lastActiveDate: userRow.last_active_date,
    },
    skillBands: {
      listening: Number(skillRow?.listening ?? 5.5),
      reading: Number(skillRow?.reading ?? 5.5),
      writing: Number(skillRow?.writing ?? 5.0),
      speaking: Number(skillRow?.speaking ?? 5.5),
    },
    completedLessons: lessonRows || [],
    srsCards: (srsRows || []).map((r) => ({
      ...safeParseJson(r.card_json, {}),
      word: r.word,
      intervalDays: Number(r.interval_days || 0),
      easeFactor: Number(r.ease_factor || 2.5),
      reps: Number(r.reps || 0),
      dueAt: Number(r.due_at || now),
    })),
    dueSrsCount,
  };
}

export async function runProfileSync(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  if (!auth) {
    return { ok: false, error: 'Unauthorized: verified Telegram initData required' };
  }

  const now = Date.now();
  const today = new Date().toISOString().slice(0, 10);

  const existing = await ctx.db.get(`SELECT * FROM users WHERE telegram_id = ?`, [auth.telegramId]);
  if (!existing) {
    await runProfileBootstrap(ctx);
  }

  const prevMeta = safeParseJson(existing?.meta_json, {});
  const incomingMeta = payload?.meta && typeof payload.meta === 'object' ? payload.meta : {};
  const mergedMeta = JSON.stringify({ ...prevMeta, ...incomingMeta });

  await ctx.db.run(
    `UPDATE users SET
      native_lang = COALESCE(?, native_lang),
      target_track = COALESCE(?, target_track),
      current_band = COALESCE(?, current_band),
      target_band = COALESCE(?, target_band),
      streak_days = COALESCE(?, streak_days),
      xp = COALESCE(?, xp),
      credits = COALESCE(?, credits),
      meta_json = ?,
      last_active_date = ?,
      last_seen_at = ?
     WHERE telegram_id = ?`,
    [
      payload.nativeLang ?? null,
      payload.targetTrack ?? null,
      typeof payload.currentBand === 'number' ? payload.currentBand : null,
      typeof payload.targetBand === 'number' ? payload.targetBand : null,
      typeof payload.streakDays === 'number' ? payload.streakDays : null,
      typeof payload.xp === 'number' ? payload.xp : null,
      typeof payload.energyBolts === 'number' ? payload.energyBolts : null,
      mergedMeta,
      today,
      now,
      auth.telegramId,
    ]
  );

  if (payload.skillBands && typeof payload.skillBands === 'object') {
    await ctx.db.run(
      `INSERT INTO skill_progress (telegram_id, listening, reading, writing, speaking, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(telegram_id) DO UPDATE SET
         listening = excluded.listening,
         reading = excluded.reading,
         writing = excluded.writing,
         speaking = excluded.speaking,
         updated_at = excluded.updated_at`,
      [
        auth.telegramId,
        Number(payload.skillBands.listening ?? 5.5),
        Number(payload.skillBands.reading ?? 5.5),
        Number(payload.skillBands.writing ?? 5.0),
        Number(payload.skillBands.speaking ?? 5.5),
        now,
      ]
    );
  }

  if (payload.completedSkillsByUnit && typeof payload.completedSkillsByUnit === 'object') {
    for (const [unitId, skillMap] of Object.entries(payload.completedSkillsByUnit)) {
      if (!skillMap || typeof skillMap !== 'object') continue;
      for (const [skillId, score] of Object.entries(skillMap)) {
        if (Number(score) > 0) {
          const found = await ctx.db.get(
            `SELECT id FROM completed_lessons WHERE telegram_id = ? AND unit_id = ? AND skill_id = ?`,
            [auth.telegramId, unitId, skillId]
          );
          if (found) {
            await ctx.db.run(
              `UPDATE completed_lessons SET score_percent = ?, updated_at = ? WHERE id = ?`,
              [Number(score), now, found.id]
            );
          } else {
            await ctx.db.run(
              `INSERT INTO completed_lessons (telegram_id, unit_id, skill_id, score_percent, updated_at)
               VALUES (?, ?, ?, ?, ?)`,
              [auth.telegramId, unitId, skillId, Number(score), now]
            );
          }
        }
      }
    }
  }

  if (payload.completedCheckpoints && typeof payload.completedCheckpoints === 'object') {
    for (const [unitId, done] of Object.entries(payload.completedCheckpoints)) {
      if (!done) continue;
      const found = await ctx.db.get(
        `SELECT id FROM completed_lessons WHERE telegram_id = ? AND unit_id = ? AND skill_id = 'checkpoint'`,
        [auth.telegramId, unitId]
      );
      if (!found) {
        await ctx.db.run(
          `INSERT INTO completed_lessons (telegram_id, unit_id, skill_id, score_percent, updated_at)
           VALUES (?, ?, 'checkpoint', 100, ?)`,
          [auth.telegramId, unitId, now]
        );
      }
    }
  }

  if (Array.isArray(payload.srsCards)) {
    for (const card of payload.srsCards.slice(0, 120)) {
      if (!card?.word) continue;
      const found = await ctx.db.get(
        `SELECT id FROM srs_vocab WHERE telegram_id = ? AND word = ?`,
        [auth.telegramId, String(card.word)]
      );
      const cardJson = JSON.stringify(card);
      if (found) {
        await ctx.db.run(
          `UPDATE srs_vocab SET card_json = ?, interval_days = ?, ease_factor = ?, reps = ?, due_at = ? WHERE id = ?`,
          [
            cardJson,
            Number(card.intervalDays || 0),
            Number(card.easeFactor || 2.5),
            Number(card.reps || 0),
            Number(card.dueAt || now),
            found.id,
          ]
        );
      } else {
        await ctx.db.run(
          `INSERT INTO srs_vocab (telegram_id, word, card_json, interval_days, ease_factor, reps, due_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            auth.telegramId,
            String(card.word),
            cardJson,
            Number(card.intervalDays || 0),
            Number(card.easeFactor || 2.5),
            Number(card.reps || 0),
            Number(card.dueAt || now),
          ]
        );
      }
    }
  }

  return { ok: true, syncedAt: now };
}
