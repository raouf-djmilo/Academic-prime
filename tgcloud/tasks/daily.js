// Telegram Serverless Scheduled Task (tasks/daily.js)
// Sends gentle daily IELTS streak & SRS review reminders via Bot API.

export default async function runDailyTask(ctx) {
  const today = new Date().toISOString().slice(0, 10);
  const inactiveUsers = await ctx.db.all(
    `SELECT telegram_id, first_name, streak_days FROM users WHERE last_active_date != ? LIMIT 200`,
    [today]
  );

  for (const user of inactiveUsers) {
    try {
      await ctx.telegram.sendMessage(
        user.telegram_id,
        `Hey ${user.first_name || 'Learner'}! Keep your ${user.streak_days || 1}-day IELTS streak alive with one 2-minute Listening or Vocab SRS drill.`
      );
    } catch {
      // User may have muted or blocked the bot
    }
  }
}
