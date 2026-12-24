// Telegram Serverless Hourly Smart Notification Task (tasks/daily.js)
// Runs every hour (cron: "0 * * * *") and respects each user's local timezone,
// reminderHour, snooze window, smart anti-spam backoff, and 403 bot-blocked guard.
import { db, api } from 'sdk';
import { eq } from 'sdk/db';
import { users } from '../schema.js';
import {
  buildDailyReminderCopy,
  buildReminderInlineKeyboard,
  escapeHtml,
} from '../lib/botUx.js';
import {
  diffLocalDays,
  evaluateStreakDrift,
  getLocalDateInfo,
  shiftDateStr,
} from '../lib/streakEngine.js';

export default async function () {
  const now = Date.now();
  const candidates = await db
    .select({
      telegramId: users.telegramId,
      firstName: users.firstName,
      streakDays: users.streakDays,
      streakFreezes: users.streakFreezes,
      dailyXpGoal: users.dailyXpGoal,
      todayXp: users.todayXp,
      streakHistoryJson: users.streakHistoryJson,
      lastCompletedDate: users.lastCompletedDate,
      lastActiveDate: users.lastActiveDate,
      timezone: users.timezone,
      reminderEnabled: users.reminderEnabled,
      reminderHour: users.reminderHour,
      mutedUntilTs: users.mutedUntilTs,
      lastNotifDate: users.lastNotifDate,
      lastNotifStage: users.lastNotifStage,
      missedNotifCount: users.missedNotifCount,
      botBlocked: users.botBlocked,
    })
    .from(users)
    .where(eq(users.botBlocked, 0))
    .limit(500)
    .all();

  const keyboard = buildReminderInlineKeyboard();

  for (const user of candidates) {
    if (Number(user.botBlocked || 0) === 1) continue;
    if (Number(user.reminderEnabled ?? 1) === 0) continue;
    if (now < Number(user.mutedUntilTs || 0)) continue;
    if (user.lastNotifStage === 'dormant') continue;

    let drifted;
    try {
      drifted = await evaluateStreakDrift(user, now);
    } catch {
      continue;
    }
    if (!drifted) continue;

    const { dateStr: localToday, hour: localHour } = getLocalDateInfo(drifted.timezone, now);
    const yesterday = shiftDateStr(localToday, -1);

    // Never nag learners who already completed today's goal
    if (drifted.lastCompletedDate === localToday) continue;

    const safeName = escapeHtml(drifted.firstName || 'Learner');
    const reminderHour = Math.max(0, Math.min(23, Number(drifted.reminderHour ?? 19)));
    const lastNotifDate = String(drifted.lastNotifDate || '');
    const lastNotifStage = String(drifted.lastNotifStage || '');
    const missedNotifCount = Math.max(0, Number(drifted.missedNotifCount || 0));
    const missedDays = drifted.lastCompletedDate
      ? diffLocalDays(localToday, drifted.lastCompletedDate)
      : 1;

    let messageText = '';
    let nextStage = '';
    let nextMissedCount = missedNotifCount;

    // Stage 2: At-Risk last-chance alert at 22:00 local time (2 hours left)
    if (
      localHour === 22 &&
      drifted.streakDays >= 2 &&
      drifted.lastCompletedDate === yesterday &&
      lastNotifStage !== 'risk'
    ) {
      messageText = `<b>${safeName}</b>, about 2 hours left today. Complete one quick drill to protect your <b>${drifted.streakDays}-day</b> streak.`;
      nextStage = 'risk';
    } else if (localHour === reminderHour) {
      // Stage 1: Daily reminder when missedDays < 3
      if (missedDays < 3 && lastNotifDate !== localToday) {
        messageText = buildDailyReminderCopy(drifted);
        nextStage = 'daily';
        nextMissedCount = missedNotifCount + 1;
      } else if (missedDays === 3 && lastNotifStage !== 'winback_3d') {
        // Stage 3a: Gentle comeback nudge on day 3
        messageText = `<b>${safeName}</b>, it has been a few days. One 30-second Band 8 drill is all it takes to restart your momentum.`;
        nextStage = 'winback_3d';
        nextMissedCount = missedNotifCount + 1;
      } else if (missedDays >= 7 && lastNotifStage !== 'winback_7d') {
        // Stage 3b: Final pause notice on day 7 -> dormant (days 4-6 stay completely silent)
        messageText = `<b>${safeName}</b>, we have paused your daily reminders so we do not clutter your chat. Open Premium Academic or tap /reminders anytime to turn them back on.`;
        nextStage = 'dormant';
        nextMissedCount = missedNotifCount + 1;
      }
    }

    if (!messageText || !nextStage) continue;

    try {
      await api.sendMessage({
        chat_id: drifted.telegramId,
        text: messageText,
        parse_mode: 'HTML',
        reply_markup: keyboard,
      });

      await db
        .update(users)
        .set({
          lastNotifDate: localToday,
          lastNotifStage: nextStage,
          missedNotifCount: nextMissedCount,
        })
        .where(eq(users.telegramId, drifted.telegramId))
        .run();
    } catch (err) {
      const code = Number(err?.code ?? err?.error_code ?? err?.response?.error_code ?? 0);
      const desc = String(err?.description ?? err?.message ?? '').toLowerCase();
      if (code === 403 || desc.includes('blocked by the user') || desc.includes('deactivated')) {
        await db
          .update(users)
          .set({ botBlocked: 1 })
          .where(eq(users.telegramId, drifted.telegramId))
          .run();
      }
    }
  }
}
