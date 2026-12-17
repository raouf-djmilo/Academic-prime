// Telegram Serverless Endpoints (endpoints/api.js)
// Zero-Trust endpoints: user identity always extracted from verified ctx.auth.user (initData).
import {
  requireAuthUser,
  runProfileBootstrap,
  runProfileSync,
} from '../lib/profileSync.js';

export async function bootstrapProfile(ctx) {
  return runProfileBootstrap(ctx);
}

export async function syncProfile(ctx, payload) {
  if (payload?.action === 'boot') {
    return runProfileBootstrap(ctx);
  }
  return runProfileSync(ctx, payload);
}

export async function recordLessonProgress(ctx, payload) {
  const auth = requireAuthUser(ctx);
  if (!auth) return { ok: false, error: 'Unauthorized' };

  const now = Date.now();
  const unitId = String(payload?.unitId || 'unit-1');
  const mode = String(payload?.mode || 'listening');
  const scorePercent = Number(payload?.scorePercent || 100);
  const xpEarned = Number(payload?.xpEarned || (mode === 'checkpoint' ? 60 : 30));
  const boltsDelta = mode === 'checkpoint' ? 10 : 2;

  const existing = await ctx.db.get(
    `SELECT id FROM completed_lessons WHERE telegram_id = ? AND unit_id = ? AND skill_id = ?`,
    [auth.telegramId, unitId, mode]
  );

  if (existing) {
    await ctx.db.run(
      `UPDATE completed_lessons SET score_percent = MAX(score_percent, ?), updated_at = ? WHERE id = ?`,
      [scorePercent, now, existing.id]
    );
  } else {
    await ctx.db.run(
      `INSERT INTO completed_lessons (telegram_id, unit_id, skill_id, score_percent, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
      [auth.telegramId, unitId, mode, scorePercent, now]
    );
  }

  await ctx.db.run(
    `UPDATE users SET xp = xp + ?, credits = credits + ?, last_seen_at = ? WHERE telegram_id = ?`,
    [xpEarned, boltsDelta, now, auth.telegramId]
  );

  return { ok: true, syncedAt: now };
}

export async function saveSrsWord(ctx, payload) {
  const auth = requireAuthUser(ctx);
  if (!auth) return { ok: false, error: 'Unauthorized' };

  const word = String(payload?.word || '').trim();
  if (!word) return { ok: false, error: 'Missing word' };

  const now = Date.now();
  const existing = await ctx.db.get(
    `SELECT id FROM srs_vocab WHERE telegram_id = ? AND word = ?`,
    [auth.telegramId, word]
  );
  const cardJson = JSON.stringify(payload?.card || { word });

  if (!existing) {
    await ctx.db.run(
      `INSERT INTO srs_vocab (telegram_id, word, card_json, interval_days, ease_factor, reps, due_at)
       VALUES (?, ?, ?, 0, 2.5, 0, ?)`,
      [auth.telegramId, word, cardJson, now]
    );
    await ctx.db.run(`UPDATE users SET xp = xp + 5, last_seen_at = ? WHERE telegram_id = ?`, [
      now,
      auth.telegramId,
    ]);
  }
  return { ok: true, syncedAt: now };
}

export async function reviewSrsCard(ctx, payload) {
  const auth = requireAuthUser(ctx);
  if (!auth) return { ok: false, error: 'Unauthorized' };

  const now = Date.now();
  const xpGain = payload?.rating === 'again' ? 2 : 5;
  await ctx.db.run(`UPDATE users SET xp = xp + ?, last_seen_at = ? WHERE telegram_id = ?`, [
    xpGain,
    now,
    auth.telegramId,
  ]);
  return { ok: true, syncedAt: now };
}

export async function publishSpeakingPeer(ctx, payload) {
  const auth = requireAuthUser(ctx);
  if (!auth) return { ok: false, error: 'Unauthorized' };

  const now = Date.now();
  const cost = Number(payload?.boltCost ?? 1);
  await ctx.db.run(
    `INSERT INTO speaking_submissions (telegram_id, alias, topic, prompt, duration_sec, wpm, pause_ratio, transcript_snippet, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      auth.telegramId,
      `${auth.firstName}`,
      String(payload?.topic || 'Cue Card'),
      String(payload?.prompt || ''),
      Number(payload?.durationSec || 15),
      Number(payload?.wpm || 120),
      Number(payload?.pauseRatio || 12),
      String(payload?.snippet || ''),
      now,
    ]
  );
  await ctx.db.run(
    `UPDATE users SET credits = MAX(0, credits - ?), xp = xp + 25, last_seen_at = ? WHERE telegram_id = ?`,
    [cost, now, auth.telegramId]
  );
  return { ok: true, syncedAt: now };
}

export async function submitPeerReview(ctx, payload) {
  const auth = requireAuthUser(ctx);
  if (!auth) return { ok: false, error: 'Unauthorized' };

  const now = Date.now();
  const { submissionId, score } = payload || {};
  if (submissionId) {
    await ctx.db.run(
      `UPDATE speaking_submissions
       SET ratings_count = ratings_count + 1,
           avg_score = ((avg_score * ratings_count) + ?) / (ratings_count + 1)
       WHERE id = ?`,
      [Number(score || 7.0), Number(submissionId)]
    );
  }
  await ctx.db.run(
    `UPDATE users SET credits = credits + 3, xp = xp + 15, last_seen_at = ? WHERE telegram_id = ?`,
    [now, auth.telegramId]
  );
  return { ok: true, syncedAt: now };
}
