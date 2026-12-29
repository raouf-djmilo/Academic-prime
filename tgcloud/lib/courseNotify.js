// Shared KV-backed Course Bot Notification Helpers (tgcloud/lib/courseNotify.js)
// Keeps Mute prefs, weekly nudge log & 403 bot_unreachable list strictly in tgcloud KV (zero schema changes).
import { api, kv } from 'sdk';
import {
  COURSE_NUDGE_WEEK_MS,
  formatCourseStartParam,
  isTelegramForbiddenError,
} from './courseEngine.js';
import { buildWebAppUrl, escapeHtml } from './botUx.js';

export const KV_BOT_UNREACHABLE_KEY = 'courses:bot_unreachable';
export const KV_NUDGE_PREFS_KEY = 'courses:nudge_prefs';
export const KV_NUDGE_LOG_KEY = 'courses:nudge_log';

export async function kvGetObj(key) {
  try {
    const val = await kv.get(key);
    return val && typeof val === 'object' ? val : {};
  } catch {
    return {};
  }
}

export async function kvSetObj(key, val) {
  try {
    await kv.set(key, val);
    return true;
  } catch {
    return false;
  }
}

export async function markBotUnreachable(userId, nowMs = Date.now()) {
  const uid = String(userId || '').trim();
  if (!uid) return;
  const map = await kvGetObj(KV_BOT_UNREACHABLE_KEY);
  if (map[uid]) return;
  map[uid] = nowMs;
  await kvSetObj(KV_BOT_UNREACHABLE_KEY, map);
}

export async function setCourseNudgeMuted(userId, muted, nowMs = Date.now()) {
  const uid = String(userId || '').trim();
  if (!uid) return false;
  const map = await kvGetObj(KV_NUDGE_PREFS_KEY);
  map[uid] = { muted: Boolean(muted), at: nowMs };
  return kvSetObj(KV_NUDGE_PREFS_KEY, map);
}

export async function recordCourseNudgeSent(userId, nowMs = Date.now()) {
  const uid = String(userId || '').trim();
  if (!uid) return;
  const log = await kvGetObj(KV_NUDGE_LOG_KEY);
  const prev = Array.isArray(log[uid]) ? log[uid] : [];
  const pruned = prev.filter((ts) => nowMs - Number(ts || 0) < COURSE_NUDGE_WEEK_MS);
  pruned.push(nowMs);
  log[uid] = pruned;
  await kvSetObj(KV_NUDGE_LOG_KEY, log);
}

/**
 * Safely sends a Telegram message for Courses notifications.
 * Records 403 Forbidden in courses:bot_unreachable and NEVER throws to callers.
 */
export async function safeSendCourseBotMessage(userId, payload, nowMs = Date.now()) {
  try {
    await api.sendMessage({ chat_id: Number(userId), ...payload });
    return { ok: true, forbidden: false };
  } catch (err) {
    const forbidden = isTelegramForbiddenError(err);
    if (forbidden) {
      await markBotUnreachable(userId, nowMs);
    }
    return { ok: false, forbidden };
  }
}

/**
 * Sends a single calm receipt after completing Free Preview Lesson 1 of a standard/signature course.
 * Never throws or blocks Mini App completion if the user blocked the bot.
 */
export async function sendLesson1ReceiptIfEligible({
  userId,
  course,
  xpEarned = 0,
  vocabAdded = 0,
  nowMs = Date.now(),
}) {
  if (!userId || !course) return { sent: false };
  if (course.accessType !== 'standard' && course.accessType !== 'signature') {
    return { sent: false };
  }

  const unreachable = await kvGetObj(KV_BOT_UNREACHABLE_KEY);
  if (unreachable[String(userId)]) {
    return { sent: false, skipped: 'unreachable' };
  }

  const startParam = formatCourseStartParam(course.slug);
  const ctaLabel =
    course.accessType === 'standard'
      ? `Unlock Full Course (${course.priceStars} Stars or PRO)`
      : `Unlock Signature Course (${course.priceStars} Stars)`;
  const vocabLine = vocabAdded > 0 ? `\nFSRS Queue: +<b>${vocabAdded}</b> new words saved` : '';

  const text = [
    `<b>Lesson 1 Complete: ${escapeHtml(course.title)}</b>`,
    '',
    `Earned: +<b>${Math.max(0, Number(xpEarned || 0))} XP</b>${vocabLine}`,
    '',
    'Ready for the remaining lessons and practice checks?',
  ].join('\n');

  const res = await safeSendCourseBotMessage(
    userId,
    {
      text,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: ctaLabel.slice(0, 48), web_app: { url: buildWebAppUrl(startParam) } }],
        ],
      },
    },
    nowMs
  );
  return { sent: res.ok, forbidden: res.forbidden };
}
