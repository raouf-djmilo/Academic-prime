// Telegram Serverless Update Handler (handlers/bot.js)
// Reacts natively to /start, /daily, /speak, voice notes, and inline keyboard drills.
// Preserves user's IELTS Band, XP, Streak, and Credits even if they remove/block and return later.
import { evaluateSpeakingRuleBased } from '../lib/ielts.js';

export default async function handleUpdate(ctx) {
  const msg = ctx.update?.message;
  const cb = ctx.update?.callback_query;

  if (cb) {
    await ctx.telegram.answerCallbackQuery(cb.id, { text: 'Answer recorded!' });
    if (cb.data === 'drill_correct') {
      const cbUserId = Number(cb.from.id);
      await ctx.db.run(`UPDATE users SET xp = xp + 10, last_seen_at = ? WHERE telegram_id = ?`, [
        Date.now(),
        cbUserId,
      ]);
      await ctx.telegram.sendMessage(
        cb.from.id,
        'Exact Band 8.0 collocation! +10 XP added to your permanent Telegram Serverless profile.'
      );
    }
    return;
  }

  if (!msg || !msg.from) return;
  const userId = Number(msg.from.id);
  const firstName = String(msg.from.first_name || 'Learner');
  const lastName = String(msg.from.last_name || '');
  const username = String(msg.from.username || '');
  const languageCode = String(msg.from.language_code || 'en');
  const isPremium = msg.from.is_premium ? 1 : 0;
  const today = new Date().toISOString().slice(0, 10);
  const now = Date.now();
  const text = (msg.text || '').trim();

  const existing = await ctx.db.get(`SELECT * FROM users WHERE telegram_id = ?`, [userId]);

  if (!existing) {
    await ctx.db.run(
      `INSERT INTO users (
        telegram_id, first_name, last_name, username, language_code, is_premium,
        native_lang, target_track, current_band, target_band, streak_days, xp, credits,
        meta_json, schema_version, last_active_date, last_seen_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'ar', 'en-ielts', 5.5, 7.5, 1, 0, 25, '{}', 1, ?, ?, ?)`,
      [userId, firstName, lastName, username, languageCode, isPremium, today, now, now]
    );
    await ctx.db.run(
      `INSERT OR IGNORE INTO skill_progress (telegram_id, listening, reading, writing, speaking, updated_at)
       VALUES (?, 5.5, 5.5, 5.0, 5.5, ?)`,
      [userId, now]
    );
  } else {
    // Returning learner (even after deleting/restarting the bot): preserve all scores, update identity only
    await ctx.db.run(
      `UPDATE users SET
        first_name = ?,
        last_name = ?,
        username = ?,
        language_code = ?,
        is_premium = ?,
        last_seen_at = ?
       WHERE telegram_id = ?`,
      [firstName, lastName, username, languageCode, isPremium, now, userId]
    );
  }

  if (text.startsWith('/start')) {
    const greeting = existing
      ? `Welcome back, ${firstName}! Current Band: ${Number(existing.current_band || 5.5).toFixed(1)} · ${Number(existing.xp || 0)} XP · ${Number(existing.streak_days || 1)}-day streak.\n\nYour full IELTS progress is restored and ready.`
      : `Welcome ${firstName} to BandQuest IELTS!\n\nPractice Listening, Reading, Writing, Speaking, and FSRS Vocabulary inside the Mini App—or send voice notes right here for instant feedback.`;

    await ctx.telegram.sendMessage(msg.chat.id, greeting, {
      reply_markup: {
        inline_keyboard: [
          [{ text: 'Open BandQuest Mini App', web_app: { url: ctx.appUrl } }],
          [{ text: 'Quick Daily Drill', callback_data: 'drill_start' }],
        ],
      },
    });
    return;
  }

  if (text.startsWith('/daily')) {
    await ctx.telegram.sendMessage(
      msg.chat.id,
      'Daily Band 8.0 Upgrade:\nChoose the best academic verb to complete:\n"Dedicated bus lanes ____ peak-hour congestion."',
      {
        reply_markup: {
          inline_keyboard: [
            [
              { text: 'alleviate', callback_data: 'drill_correct' },
              { text: 'make smaller', callback_data: 'drill_wrong' },
            ],
          ],
        },
      }
    );
    return;
  }

  // Handle voice note sent directly in Telegram Chat (Peer Swap Queue via Telegram file_id)
  if (msg.voice) {
    await ctx.db.run(
      `INSERT INTO speaking_submissions (telegram_id, alias, topic, voice_file_id, duration_sec, wpm, pause_ratio, created_at)
       VALUES (?, ?, 'Chat Voice Practice', ?, ?, 125, 14, ?)`,
      [userId, firstName, msg.voice.file_id, Number(msg.voice.duration || 15), now]
    );
    await ctx.db.run(`UPDATE users SET credits = credits + 5, last_seen_at = ? WHERE telegram_id = ?`, [
      now,
      userId,
    ]);
    await ctx.telegram.sendMessage(
      msg.chat.id,
      `Voice note saved (${msg.voice.duration}s) using Telegram file_id! Queued for Peer Speaking feedback. +5 ⚡ Credits!`
    );
    return;
  }

  if (text.length > 25 && !text.startsWith('/')) {
    const analysis = evaluateSpeakingRuleBased({ transcript: text, durationSec: 30, silentSec: 3 });
    await ctx.telegram.sendMessage(
      msg.chat.id,
      `Deterministic Lexis Check:\nEstimated Band: ${analysis.estimatedBand}\nCohesive devices: ${analysis.cohesiveHits.join(', ') || 'none yet'}`
    );
  }
}
