// Telegram Serverless Scheduled Task (tasks/daily.js)
// Sends gentle daily IELTS streak & SRS review reminders via Bot API.
import { db, api } from 'sdk';
import { ne } from 'sdk/db';
import { users } from '../schema.js';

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
      await api.sendMessage({
        chat_id: user.telegramId,
        text: `Hey ${user.firstName || 'Learner'}! Keep your ${user.streakDays || 1}-day IELTS streak alive with one 2-minute Listening or Vocab SRS drill.`,
      });
    } catch {
      // User may have muted or blocked the bot
    }
  }
}
