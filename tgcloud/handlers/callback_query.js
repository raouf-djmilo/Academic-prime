// Telegram Serverless Callback Query Handler (handlers/callback_query.js)
// Enforces single-attempt quiz locking (prevents XP farming & double-tap bugs).
import { db, api } from 'sdk';
import { eq, sql } from 'sdk/db';
import { users, drillClaims } from '../schema.js';
import { recordStreakActivity } from '../lib/streakEngine.js';
import { handleDeclineInviteCallback } from '../lib/gameInviteQueue.js';
import { handleFriendRequestCallback } from '../lib/friendRequests.js';
import {
  handleCourseNudgePrefCallback,
  handleCourseQuizAnswerCallback,
  handleCourseSubmissionModeration,
  handleCoursesFilterCallback,
} from '../lib/courseBot.js';
import {
  buildDailyReminderCopy,
  buildDrillKeyboard,
  buildLaunchRow,
  buildMuteMenuKeyboard,
  buildReminderInlineKeyboard,
  buildRemindersStatusMessage,
  buildSpeakingPromptMessage,
  buildStatsMessage,
  buildWebAppUrl,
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

export default async function (callbackQuery, ctx = {}) {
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
    await safeAnswer(callbackQuery.id, 'Loaded your Premium Academic stats');
    await api.sendMessage({
      chat_id: chatId,
      text: buildStatsMessage(userRow, skillRow),
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          buildLaunchRow('🚀 Open Premium Academic Mini App'),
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

    let streakNote = '';
    if (isCorrect) {
      await db
        .update(users)
        .set({
          xp: sql`${users.xp} + 10`,
          lastSeenAt: now,
        })
        .where(eq(users.telegramId, userId))
        .run();

      const streakResult = await recordStreakActivity(userId, 10, { nowMs: now });
      if (streakResult?.justIgnited) {
        streakNote = `\nStreak lit! (${streakResult.streakDays} day${streakResult.streakDays === 1 ? '' : 's'})`;
        await safeAnswer(callbackQuery.id, 'Correct! +10 XP · Streak lit!');
      } else {
        await safeAnswer(callbackQuery.id, 'Correct! +10 XP');
      }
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
          `Added to your Premium Academic profile.${streakNote}`,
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
        buildLaunchRow('🚀 Open Premium Academic Mini App'),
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
    let legacyStreakNote = '';
    if (isCorrect) {
      await db
        .update(users)
        .set({ xp: sql`${users.xp} + 10`, lastSeenAt: now })
        .where(eq(users.telegramId, userId))
        .run();

      const streakResult = await recordStreakActivity(userId, 10, { nowMs: now });
      if (streakResult?.justIgnited) {
        legacyStreakNote = `\nStreak lit! (${streakResult.streakDays} day${streakResult.streakDays === 1 ? '' : 's'})`;
        await safeAnswer(callbackQuery.id, 'Band 8.0! +10 XP · Streak lit!');
      } else {
        await safeAnswer(callbackQuery.id, 'Band 8.0! +10 XP');
      }
    } else {
      await safeAnswer(callbackQuery.id, 'Try an academic verb!');
    }

    const resultText = isCorrect
      ? `✅ <b>Exact Band 8.0 collocation! +10 XP</b>\n\n"Alleviate congestion" was added to your Premium Academic profile.${legacyStreakNote}`
      : '❌ <b>Close!</b>\n\nIn IELTS Writing/Speaking, <b>"alleviate congestion"</b> scores higher Lexical Resource than "make smaller".';

    const keyboard = {
      inline_keyboard: [
        [{ text: '➡️ Next Drill', callback_data: 'drill:next' }],
        buildLaunchRow('🚀 Open Premium Academic Mini App'),
      ],
    };

    if (messageId) {
      await safeEditMessage(chatId, messageId, resultText, keyboard);
    } else {
      await api.sendMessage({ chat_id: chatId, text: resultText, parse_mode: 'HTML', reply_markup: keyboard });
    }
    return;
  }

  // 6) Notification Mute / Settings inline callbacks
  if (data.startsWith('notif:')) {
    let updatedRow = userRow;
    let feedbackText = '';

    if (data === 'notif:menu') {
      await safeAnswer(callbackQuery.id, 'Reminder settings');
      const statusText = buildRemindersStatusMessage(updatedRow, now);
      const menuKeyboard = buildMuteMenuKeyboard(updatedRow);
      if (messageId) {
        await safeEditMessage(chatId, messageId, statusText, menuKeyboard);
      } else {
        await api.sendMessage({ chat_id: chatId, text: statusText, parse_mode: 'HTML', reply_markup: menuKeyboard });
      }
      return;
    }

    if (data === 'notif:mute:24h') {
      const mutedUntilTs = now + 86400000;
      await db
        .update(users)
        .set({ mutedUntilTs })
        .where(eq(users.telegramId, userId))
        .run();
      updatedRow = { ...userRow, mutedUntilTs };
      feedbackText = 'Snoozed for 24 hours';
    } else if (data === 'notif:mute:7d') {
      const mutedUntilTs = now + 7 * 86400000;
      await db
        .update(users)
        .set({ mutedUntilTs })
        .where(eq(users.telegramId, userId))
        .run();
      updatedRow = { ...userRow, mutedUntilTs };
      feedbackText = 'Snoozed for 7 days';
    } else if (data === 'notif:off') {
      await db
        .update(users)
        .set({ reminderEnabled: 0 })
        .where(eq(users.telegramId, userId))
        .run();
      updatedRow = { ...userRow, reminderEnabled: 0 };
      feedbackText = 'Reminders turned off';
    } else if (data === 'notif:on') {
      await db
        .update(users)
        .set({
          reminderEnabled: 1,
          mutedUntilTs: 0,
          lastNotifStage: '',
          missedNotifCount: 0,
        })
        .where(eq(users.telegramId, userId))
        .run();
      updatedRow = {
        ...userRow,
        reminderEnabled: 1,
        mutedUntilTs: 0,
        lastNotifStage: '',
        missedNotifCount: 0,
      };
      feedbackText = 'Reminders turned on';
    } else if (data === 'notif:back') {
      // 9) Courses Hub KV Filter callbacks — cc:f:all|free|coins|pro (<= 10 bytes)
  if (data.startsWith('cc:f:')) {
    const filterKey = data.slice('cc:f:'.length).trim();
    await handleCoursesFilterCallback(callbackQuery, filterKey);
    return;
  }

  // 10) Courses Micro-Quiz callbacks — cq:start or cq:<numId>:<l>:<q>:<o> (<= 64 bytes)
  if (data.startsWith('cq:')) {
    await handleCourseQuizAnswerCallback(callbackQuery);
    return;
  }

  // 11) Course Nudge Mute/Resume callbacks — cn:mute / cn:on
  if (data === 'cn:mute' || data === 'cn:on') {
    await handleCourseNudgePrefCallback(callbackQuery, data === 'cn:mute');
    return;
  }

  // 12) Admin Creator Submission Moderation — cs:ok:<id> / cs:no:<id> (strict ADMIN_TG_ID check)
  if (data.startsWith('cs:ok:') || data.startsWith('cs:no:')) {
    await handleCourseSubmissionModeration(callbackQuery, ctx);
    return;
  }

  await safeAnswer(callbackQuery.id);
      const reminderText = buildDailyReminderCopy(updatedRow);
      const reminderKeyboard = buildReminderInlineKeyboard();
      if (messageId) {
        await safeEditMessage(chatId, messageId, reminderText, reminderKeyboard);
      } else {
        await api.sendMessage({ chat_id: chatId, text: reminderText, parse_mode: 'HTML', reply_markup: reminderKeyboard });
      }
      return;
    }

    await safeAnswer(callbackQuery.id, feedbackText);
    const updatedText = buildRemindersStatusMessage(updatedRow, now);
    const updatedKeyboard = buildMuteMenuKeyboard(updatedRow);
    if (messageId) {
      await safeEditMessage(chatId, messageId, updatedText, updatedKeyboard);
    } else {
      await api.sendMessage({ chat_id: chatId, text: updatedText, parse_mode: 'HTML', reply_markup: updatedKeyboard });
    }
    return;
  }

  // 7) Game Invite Decline callback — inv_decline:<invite_id>
  if (data.startsWith('inv_decline:')) {
    const inviteId = data.slice('inv_decline:'.length).trim();
    const res = await handleDeclineInviteCallback(inviteId, callbackQuery.from);
    if (res.ok) {
      await safeAnswer(callbackQuery.id, 'Invite declined.');
      if (messageId) {
        await safeEditMessage(
          chatId,
          messageId,
          `Invite to room <code>${escapeHtml(res.roomCode || '')}</code> declined.`,
          { inline_keyboard: [] }
        );
      }
    } else {
      await safeAnswer(callbackQuery.id, 'Invite already expired or handled.');
    }
    return;
  }

  // 8) Friend Request inline Accept/Decline — fr_accept:<id> / fr_decline:<id>
  if (data.startsWith('fr_accept:') || data.startsWith('fr_decline:')) {
    const isAccept = data.startsWith('fr_accept:');
    const requestId = data.slice(isAccept ? 'fr_accept:'.length : 'fr_decline:'.length).trim();
    const res = await handleFriendRequestCallback(
      requestId,
      isAccept ? 'accept' : 'decline',
      callbackQuery.from
    );
    if (res.ok) {
      await safeAnswer(
        callbackQuery.id,
        isAccept ? 'Friend request accepted!' : 'Friend request declined.'
      );
      if (messageId) {
        const msgText = isAccept
          ? `You and <b>${escapeHtml(res.peerName || 'your friend')}</b> are now friends on Premium Academic.`
          : `Friend request from <b>${escapeHtml(res.peerName || 'player')}</b> declined.`;
        await safeEditMessage(
          chatId,
          messageId,
          msgText,
          isAccept
            ? {
                inline_keyboard: [
                  [{ text: 'Open Friends & Challenge', web_app: { url: buildWebAppUrl('friends') } }],
                ],
              }
            : { inline_keyboard: [] }
        );
      }
    } else {
      await safeAnswer(callbackQuery.id, 'Friend request already handled or expired.');
    }
    return;
  }

  // 9) Courses Hub KV Filter callbacks — cc:f:all|free|coins|pro (<= 10 bytes)
  if (data.startsWith('cc:f:')) {
    const filterKey = data.slice('cc:f:'.length).trim();
    await handleCoursesFilterCallback(callbackQuery, filterKey);
    return;
  }

  // 10) Courses Micro-Quiz callbacks — cq:start or cq:<numId>:<l>:<q>:<o> (<= 64 bytes)
  if (data.startsWith('cq:')) {
    await handleCourseQuizAnswerCallback(callbackQuery);
    return;
  }

  // 11) Course Nudge Mute/Resume callbacks — cn:mute / cn:on
  if (data === 'cn:mute' || data === 'cn:on') {
    await handleCourseNudgePrefCallback(callbackQuery, data === 'cn:mute');
    return;
  }

  // 12) Admin Creator Submission Moderation — cs:ok:<id> / cs:no:<id> (strict ADMIN_TG_ID check)
  if (data.startsWith('cs:ok:') || data.startsWith('cs:no:')) {
    await handleCourseSubmissionModeration(callbackQuery, ctx);
    return;
  }

  await safeAnswer(callbackQuery.id);
}
