// Telegram Serverless Update Handler (handlers/message.js)
// Reacts natively to /start, /daily, voice notes, and IELTS text practice.
import { db, api } from 'sdk';
import { eq, sql } from 'sdk/db';
import { users, skillProgress, speakingSubmissions } from '../schema.js';
import { evaluateSpeakingRuleBased } from '../lib/ielts.js';

export default async function (message) {
  if (!message || !message.from) return;

  const userId = Number(message.from.id);
  const firstName = String(message.from.first_name || 'Learner');
  const lastName = String(message.from.last_name || '');
  const username = String(message.from.username || '');
  const languageCode = String(message.from.language_code || 'en');
  const isPremium = message.from.is_premium ? 1 : 0;
  const today = new Date().toISOString().slice(0, 10);
  const now = Date.now();
  const text = (message.text || '').trim();

  const existing = await db.select().from(users).where(eq(users.telegramId, userId)).get();

  if (!existing) {
    await db
      .insert(users)
      .values({
        telegramId: userId,
        firstName,
        lastName,
        username,
        photoUrl: '',
        languageCode,
        isPremium,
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
        telegramId: userId,
        listening: 5.5,
        reading: 5.5,
        writing: 5.0,
        speaking: 5.5,
        updatedAt: now,
      })
      .onConflictDoNothing({ target: skillProgress.telegramId })
      .run();
  } else {
    // Returning learner: preserve all scores, update identity only
    await db
      .update(users)
      .set({
        firstName,
        lastName,
        username,
        languageCode,
        isPremium,
        lastSeenAt: now,
      })
      .where(eq(users.telegramId, userId))
      .run();
  }

  if (text.startsWith('/start')) {
    const greeting = existing
      ? `Welcome back, ${firstName}! Current Band: ${Number(existing.currentBand || 5.5).toFixed(1)} · ${Number(existing.xp || 0)} XP · ${Number(existing.streakDays || 1)}-day streak.\n\nYour full IELTS progress is restored and ready.`
      : `Welcome ${firstName} to BandQuest IELTS!\n\nPractice Listening, Reading, Writing, Speaking, and FSRS Vocabulary inside the Mini App—or send voice notes right here for instant feedback.`;

    const keyboardRows = [];
    try {
      const menuBtn = await api.getChatMenuButton({});
      if (menuBtn?.web_app?.url) {
        keyboardRows.push([{ text: 'Open BandQuest Mini App', web_app: { url: menuBtn.web_app.url } }]);
      }
    } catch {
      // Menu button not configured yet; fall back to bot deep-link or drill button
    }
    keyboardRows.push([{ text: 'Quick Daily Drill', callback_data: 'drill_start' }]);

    await api.sendMessage({
      chat_id: message.chat.id,
      text: greeting,
      reply_markup: { inline_keyboard: keyboardRows },
    });
    return;
  }

  if (text.startsWith('/daily')) {
    await api.sendMessage({
      chat_id: message.chat.id,
      text:
        'Daily Band 8.0 Upgrade:\nChoose the best academic verb to complete:\n"Dedicated bus lanes ____ peak-hour congestion."',
      reply_markup: {
        inline_keyboard: [
          [
            { text: 'alleviate', callback_data: 'drill_correct' },
            { text: 'make smaller', callback_data: 'drill_wrong' },
          ],
        ],
      },
    });
    return;
  }

  if (message.voice) {
    await db
      .insert(speakingSubmissions)
      .values({
        telegramId: userId,
        alias: firstName,
        topic: 'Chat Voice Practice',
        prompt: '',
        voiceFileId: message.voice.file_id,
        durationSec: Number(message.voice.duration || 15),
        wpm: 125,
        pauseRatio: 14,
        transcriptSnippet: '',
        createdAt: now,
      })
      .run();

    await db
      .update(users)
      .set({
        credits: sql`${users.credits} + 5`,
        lastSeenAt: now,
      })
      .where(eq(users.telegramId, userId))
      .run();

    await api.sendMessage({
      chat_id: message.chat.id,
      text: `Voice note saved (${message.voice.duration}s) using Telegram file_id! Queued for Peer Speaking feedback. +5 ⚡ Credits!`,
    });
    return;
  }

  if (text.length > 25 && !text.startsWith('/')) {
    const analysis = evaluateSpeakingRuleBased({ transcript: text, durationSec: 30, silentSec: 3 });
    await api.sendMessage({
      chat_id: message.chat.id,
      text: `Deterministic Lexis Check:\nEstimated Band: ${analysis.estimatedBand}\nCohesive devices: ${analysis.cohesiveHits.join(', ') || 'none yet'}`,
    });
  }
}
