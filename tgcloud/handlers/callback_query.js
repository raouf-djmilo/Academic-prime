// Telegram Serverless Callback Query Handler (handlers/callback_query.js)
import { db, api } from 'sdk';
import { eq, sql } from 'sdk/db';
import { users } from '../schema.js';

export default async function (callbackQuery) {
  if (!callbackQuery?.id) return;

  if (callbackQuery.data === 'drill_start') {
    await api.answerCallbackQuery({ callback_query_id: callbackQuery.id, text: 'Loading drill...' });
    await api.sendMessage({
      chat_id: callbackQuery.from.id,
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

  if (callbackQuery.data === 'drill_correct') {
    await api.answerCallbackQuery({ callback_query_id: callbackQuery.id, text: 'Band 8.0! +10 XP' });
    const cbUserId = Number(callbackQuery.from.id);
    await db
      .update(users)
      .set({
        xp: sql`${users.xp} + 10`,
        lastSeenAt: Date.now(),
      })
      .where(eq(users.telegramId, cbUserId))
      .run();

    await api.sendMessage({
      chat_id: callbackQuery.from.id,
      text: 'Exact Band 8.0 collocation! +10 XP added to your permanent Telegram Serverless profile.',
    });
    return;
  }

  if (callbackQuery.data === 'drill_wrong') {
    await api.answerCallbackQuery({ callback_query_id: callbackQuery.id, text: 'Try an academic verb!' });
    await api.sendMessage({
      chat_id: callbackQuery.from.id,
      text: 'Close! In IELTS Writing/Speaking, "alleviate congestion" scores higher Lexical Resource than "make smaller".',
    });
    return;
  }

  await api.answerCallbackQuery({ callback_query_id: callbackQuery.id });
}
