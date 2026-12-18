// Telegram Serverless Scheduled Task (tasks/daily.js)
// Sends gentle daily IELTS streak & SRS review reminders via Bot API.
import { db, api } from 'sdk';
import { ne } from 'sdk/db';
import { users } from '../schema.js';
import { buildLaunchRow, escapeHtml } from '../lib/botUx.js';

export default async function () {
  const today = new Date().toISOString().slice(0, 10);
  const inactiveUsers = await db
    .select({
      telegramId: users.telegramId,
      firstName: users.firstName,
      streakDays: users.streakDays,
    })
    .from(users)
    .where(ne(users.lastActiveDate, today))
    .limit(200)
    .all();

  for (const user of inactiveUsers) {
    try {
      const safeName = escapeHtml(user.firstName || 'Learner');
      const streak = Number(user.streakDays || 1);
      await api.sendMessage({
        chat_id: user.telegramId,
        text: `Hey <b>${safeName}</b>! 🔥 Keep your <b>${streak}-day</b> IELTS streak alive with one 2-minute drill.`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            buildLaunchRow('🚀 Open BandQuest Mini App'),
            [{ text: '⚡ Quick Daily Drill', callback_data: 'drill:next' }],
          ],
        },
      });
    } catch {
      // User may have muted or blocked the bot
    }
  }
}
