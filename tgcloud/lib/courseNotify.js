// Shared KV-backed Course Bot Notification Helpers (tgcloud/lib/courseNotify.js)
// Keeps Mute prefs, weekly nudge log & 403 bot_unreachable list strictly in tgcloud KV (zero schema changes).
import { api, kv } from 'sdk';
import {
  COURSE_NUDGE_WEEK_MS,
  buildSubmissionModerationCallback,
  formatCourseStartParam,
  isTelegramForbiddenError,
} from './courseEngine.js';
import { buildWebAppUrl, escapeHtml } from './botUx.js';

export const KV_BOT_UNREACHABLE_KEY = 'courses:bot_unreachable';
export const KV_NUDGE_PREFS_KEY = 'courses:nudge_prefs';
export const KV_NUDGE_LOG_KEY = 'courses:nudge_log';
export const KV_COURSE_ADMIN_KEY = 'config:course_admin';
export const KV_ORDER_REFS_KEY = 'courses:order_refs';
export const KV_BUNDLE_ORDERS_KEY = 'courses:bundle_orders';
export const KV_SUB_RATE_KEY = 'courses:sub_rate';

export async function savePendingBundleOrderMeta(orderId, meta, nowMs = Date.now()) {
  if (!orderId || !meta || !Array.isArray(meta.courseIds)) return;
  const map = await kvGetObj(KV_BUNDLE_ORDERS_KEY);
  map[String(orderId)] = {
    bundleId: String(meta.bundleId || ''),
    bundleTitle: String(meta.bundleTitle || ''),
    courseIds: meta.courseIds.map(String),
    referrerId: meta.referrerId ? String(meta.referrerId) : '',
    at: nowMs,
  };
  const keys = Object.keys(map);
  if (keys.length > 500) {
    keys
      .sort((a, b) => Number(map[a]?.at || 0) - Number(map[b]?.at || 0))
      .slice(0, keys.length - 500)
      .forEach((k) => delete map[k]);
  }
  await kvSetObj(KV_BUNDLE_ORDERS_KEY, map);
}

export async function readPendingBundleOrderMeta(orderId) {
  if (!orderId) return null;
  const map = await kvGetObj(KV_BUNDLE_ORDERS_KEY);
  const entry = map[String(orderId)];
  if (!entry || typeof entry !== 'object' || !Array.isArray(entry.courseIds)) return null;
  return entry;
}

export async function resolveCourseAdminTgId(ctx = {}) {
  const runtimeEnv =
    (ctx && ctx.env) || (typeof process !== 'undefined' && process.env ? process.env : {});
  const envVal = String(runtimeEnv.ADMIN_TG_ID || '').trim();
  if (/^\d{3,15}$/.test(envVal)) return envVal;
  const stored = await kvGetObj(KV_COURSE_ADMIN_KEY);
  const kvVal = String(stored.adminTgId || '').trim();
  if (/^\d{3,15}$/.test(kvVal)) return kvVal;
  return '';
}

export async function saveCourseAdminTgId(adminTgId) {
  const clean = String(adminTgId || '').trim();
  if (!/^\d{3,15}$/.test(clean)) throw new Error('ADMIN_TG_ID must be a numeric Telegram user ID.');
  await kvSetObj(KV_COURSE_ADMIN_KEY, { adminTgId: clean, updatedAt: Date.now() });
  return { ok: true, adminTgIdConfigured: true };
}

export async function savePendingOrderRef(orderId, referrerId, nowMs = Date.now()) {
  if (!orderId || !referrerId) return;
  const map = await kvGetObj(KV_ORDER_REFS_KEY);
  map[String(orderId)] = { referrerId: String(referrerId), at: nowMs };
  // Keep compact (max 500 pending entries)
  const keys = Object.keys(map);
  if (keys.length > 500) {
    keys
      .sort((a, b) => Number(map[a]?.at || 0) - Number(map[b]?.at || 0))
      .slice(0, keys.length - 500)
      .forEach((k) => delete map[k]);
  }
  await kvSetObj(KV_ORDER_REFS_KEY, map);
}

export async function readPendingOrderRef(orderId) {
  if (!orderId) return '';
  const map = await kvGetObj(KV_ORDER_REFS_KEY);
  const entry = map[String(orderId)];
  return entry && typeof entry.referrerId === 'string' ? entry.referrerId : '';
}

export async function sendAdminSubmissionNotice(submission, ctx = {}, nowMs = Date.now()) {
  const adminId = await resolveCourseAdminTgId(ctx);
  if (!adminId || !submission?.submissionId) return { sent: false, reason: 'admin_not_configured' };

  const text = [
    '<b>New Creator Course Submission</b>',
    '',
    `Title: <b>${escapeHtml(submission.title)}</b>`,
    `Level / Skill: ${escapeHtml(submission.level)} · ${escapeHtml(submission.category)}`,
    `Suggested Price: <b>${Number(submission.proposedPriceStars || 0)} Stars</b>`,
    `Creator: ${escapeHtml(submission.creatorName || 'Learner')} (<code>${submission.creatorUserId}</code>)`,
    '',
    `Sample Summary:\n${escapeHtml(submission.sampleLessonSummary)}`,
    '',
    'Status: pending manual review (not published automatically).',
  ].join('\n');

  const res = await safeSendCourseBotMessage(
    adminId,
    {
      text,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: 'Approve',
              callback_data: buildSubmissionModerationCallback('approve', submission.submissionId),
            },
            {
              text: 'Reject',
              callback_data: buildSubmissionModerationCallback('reject', submission.submissionId),
            },
          ],
        ],
      },
    },
    nowMs
  );
  return { sent: res.ok, forbidden: res.forbidden };
}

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
