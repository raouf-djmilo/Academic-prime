// Telegram Serverless Callback Query Handler (handlers/callback_query.js)
// Enforces single-attempt quiz locking (prevents XP farming & double-tap bugs).
import { db, api } from 'sdk';
import { eq, sql } from 'sdk/db';
import { users, drillClaims } from '../schema.js';
import {
  buildDrillKeyboard,
  buildLaunchRow,
  buildSpeakingPromptMessage,
  buildStatsMessage,
  ensureUserRecord,
  escapeHtml,
  formatDrillMessage,
  getDrillById,
  pickRandomDrill,
  pickRandomSpeakingPrompt,
} from '../lib/botUx.js';

async function safeAnswer(callbackQueryId, text = '', showAlert = false) {
  try {
    await api.answerCallbackQuery({
      callback_query_id: callbackQueryId,
      ...(text ? { text } : {}),
      ...(showAlert ? { show_alert: true } : {}),
    });
  } catch {
    // Ignore expired callback IDs
  }
}

async function safeEditMessage(chatId, messageId, text, replyMarkup) {
  try {
    await api.editMessageText({
      chat_id: chatId,
      message_id: messageId,
      text,
      parse_mode: 'HTML',
      reply_markup: replyMarkup,
    });
  } catch {
    // Fallback if message cannot be edited (e.g., identical content or too old)
  }
}

export default async function (callbackQuery) {
  if (!callbackQuery?.id || !callbackQuery.from) return;

  const data = String(callbackQuery.data || '');
  const chatId = callbackQuery.message?.chat?.id ?? callbackQuery.from.id;
  const messageId = callbackQuery.message?.message_id ?? 0;

  const { userId, userRow, skillRow, now } = await ensureUserRecord(callbackQuery.from);

  // 1) Next Drill button
  if (data === 'drill:next' || data === 'drill_start') {
    await safeAnswer(callbackQuery.id, 'Loading fresh drill...');
    const drill = pickRandomDrill();
    await api.sendMessage({
      chat_id: chatId,
      text: formatDrillMessage(drill),
      parse_mode: 'HTML',
      reply_markup: buildDrillKeyboard(drill),
    });
    return;
  }

  // 2) Speaking Prompt button
  if (data === 'speak:prompt') {
    await safeAnswer(callbackQuery.id, 'Here is your Speaking prompt!');
    const promptItem = pickRandomSpeakingPrompt();
    await api.sendMessage({
      chat_id: chatId,
      text: buildSpeakingPromptMessage(promptItem),
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🔄 Another Prompt', callback_data: 'speak:prompt' }],
          buildLaunchRow('🎙️ Open Speak Club'),
        ],
      },
    });
    return;
  }

  // 3) Stats button
  if (data === 'stats:show') {
    await safeAnswer(callbackQuery.id, 'Loaded your BandQuest stats');
    await api.sendMessage({
      chat_id: chatId,
      text: buildStatsMessage(userRow, skillRow),
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          buildLaunchRow('🚀 Open BandQuest Mini App'),
          [{ text: '⚡ Quick Daily Drill', callback_data: 'drill:next' }],
        ],
      },
    });
    return;
  }

  // 4) Versioned Drill Answer — drill:ans:<drillId>:<choiceIndex>
  if (data.startsWith('drill:ans:')) {
    const parts = data.split(':');
    const drillId = parts[2] || '';
    const choiceIdx = Number(parts[3]);
    const drill = getDrillById(drillId);

    if (!drill || Number.isNaN(choiceIdx) || choiceIdx < 0 || choiceIdx >= drill.options.length) {
      await safeAnswer(callbackQuery.id, 'This drill expired. Starting a fresh one!');
      return;
    }

    const claimKey = `${userId}:${messageId || drillId}`;
    let alreadyAnswered = false;
    try {
      const existingClaim = await db
        .select()
        .from(drillClaims)
        .where(eq(drillClaims.claimKey, claimKey))
        .get();
      if (existingClaim) {
        alreadyAnswered = true;
      } else {
        await db
          .insert(drillClaims)
          .values({
            claimKey,
            telegramId: userId,
            drillId: drill.id,
            selectedIndex: choiceIdx,
            isCorrect: choiceIdx === drill.correctIndex ? 1 : 0,
            createdAt: now,
          })
          .run();
      }
    } catch {
      // Unique PK conflict means a concurrent double-tap already claimed this drill
      alreadyAnswered = true;
    }

    if (alreadyAnswered) {
      await safeAnswer(callbackQuery.id, 'Already answered — tap Next Drill!');
      return;
    }

    const isCorrect = choiceIdx === drill.correctIndex;
    const chosenText = escapeHtml(drill.options[choiceIdx]);
    const correctText = escapeHtml(drill.options[drill.correctIndex]);

    if (isCorrect) {
      await safeAnswer(callbackQuery.id, '✅ Correct! +10 XP');
      await db
        .update(users)
        .set({
          xp: sql`${users.xp} + 10`,
          lastSeenAt: now,
        })
        .where(eq(users.telegramId, userId))
        .run();
    } else {
      await safeAnswer(callbackQuery.id, 'Not quite — check the Band 8 tip!');
    }

    const lockedResult = isCorrect
      ? [
          `✅ <b>Spot on! +10 XP</b> · <i>${escapeHtml(drill.category)}</i>`,
          '',
          escapeHtml(drill.question),
          '',
          `Your answer: <b>${chosenText}</b>`,
          `💡 ${escapeHtml(drill.explanation)}`,
          '',
          'Added to your BandQuest profile.',
        ].join('\n')
      : [
          `❌ <b>Close!</b> · <i>${escapeHtml(drill.category)}</i>`,
          '',
          escapeHtml(drill.question),
          '',
          `Your answer: <s>${chosenText}</s>`,
          `Best answer: <b>${correctText}</b>`,
          `💡 ${escapeHtml(drill.explanation)}`,
        ].join('\n');

    const postAnswerKeyboard = {
      inline_keyboard: [
        [
          { text: '➡️ Next Drill', callback_data: 'drill:next' },
          { text: '🎙️ Speaking', callback_data: 'speak:prompt' },
        ],
        buildLaunchRow('🚀 Open BandQuest Mini App'),
      ],
    };

    if (messageId) {
      await safeEditMessage(chatId, messageId, lockedResult, postAnswerKeyboard);
    } else {
      await api.sendMessage({
        chat_id: chatId,
        text: lockedResult,
        parse_mode: 'HTML',
        reply_markup: postAnswerKeyboard,
      });
    }
    return;
  }

  // 5) Legacy drill_correct / drill_wrong safeguard (lock old chat cards, no XP farming)
  if (data === 'drill_correct' || data === 'drill_wrong') {
    const claimKey = `legacy:${userId}:${messageId}`;
    let claimed = false;
    try {
      const existing = await db
        .select()
        .from(drillClaims)
        .where(eq(drillClaims.claimKey, claimKey))
        .get();
      if (existing) {
        claimed = true;
      } else {
        await db
          .insert(drillClaims)
          .values({
            claimKey,
            telegramId: userId,
            drillId: 'legacy_d01',
            selectedIndex: data === 'drill_correct' ? 0 : 1,
            isCorrect: data === 'drill_correct' ? 1 : 0,
            createdAt: now,
          })
          .run();
      }
    } catch {
      claimed = true;
    }

    if (claimed) {
      await safeAnswer(callbackQuery.id, 'Already answered — tap Next Drill!');
      return;
    }

    const isCorrect = data === 'drill_correct';
    if (isCorrect) {
      await safeAnswer(callbackQuery.id, 'Band 8.0! +10 XP');
      await db
        .update(users)
        .set({ xp: sql`${users.xp} + 10`, lastSeenAt: now })
        .where(eq(users.telegramId, userId))
        .run();
    } else {
      await safeAnswer(callbackQuery.id, 'Try an academic verb!');
    }

    const resultText = isCorrect
      ? '✅ <b>Exact Band 8.0 collocation! +10 XP</b>\n\n"Alleviate congestion" was added to your BandQuest profile.'
      : '❌ <b>Close!</b>\n\nIn IELTS Writing/Speaking, <b>"alleviate congestion"</b> scores higher Lexical Resource than "make smaller".';

    const keyboard = {
      inline_keyboard: [
        [{ text: '➡️ Next Drill', callback_data: 'drill:next' }],
        buildLaunchRow('🚀 Open BandQuest Mini App'),
      ],
    };

    if (messageId) {
      await safeEditMessage(chatId, messageId, resultText, keyboard);
    } else {
      await api.sendMessage({ chat_id: chatId, text: resultText, parse_mode: 'HTML', reply_markup: keyboard });
    }
    return;
  }

  await safeAnswer(callbackQuery.id);
}
