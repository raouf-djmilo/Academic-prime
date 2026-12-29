// Deterministic Timezone-Aware Streak & Freeze Engine for Telegram Serverless (tgcloud)
import { db } from 'sdk';
import { eq } from 'sdk/db';
import { users } from '../schema.js';

export function sanitizeTimeZone(tz) {
  const candidate = typeof tz === 'string' && tz.trim() ? tz.trim() : 'UTC';
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: candidate });
    return candidate;
  } catch {
    return 'UTC';
  }
}

export function getLocalDateInfo(timeZone, nowMs = Date.now()) {
  const tz = sanitizeTimeZone(timeZone);
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(new Date(nowMs));
  const pick = (type) => parts.find((p) => p.type === type)?.value || '';
  const year = pick('year');
  const month = pick('month');
  const day = pick('day');
  let hour = Number(pick('hour'));
  if (!Number.isFinite(hour) || hour === 24) hour = 0;
  return {
    timezone: tz,
    dateStr: `${year}-${month}-${day}`,
    hour,
  };
}

export function shiftDateStr(dateStr, deltaDays) {
  const [y, m, d] = String(dateStr || '').split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

export function diffLocalDays(laterDate, earlierDate) {
  if (!laterDate || !earlierDate) return Infinity;
  const laterMs = Date.parse(`${laterDate}T00:00:00Z`);
  const earlierMs = Date.parse(`${earlierDate}T00:00:00Z`);
  if (Number.isNaN(laterMs) || Number.isNaN(earlierMs)) return Infinity;
  return Math.round((laterMs - earlierMs) / 86400000);
}

export function parseStreakHistory(raw) {
  try {
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return { litDates: [], frozenDates: [] };
    const litDates = [];
    const frozenDates = [];
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      if (item.startsWith('freeze:')) frozenDates.push(item.slice(7));
      else litDates.push(item);
    }
    return { litDates, frozenDates };
  } catch {
    return { litDates: [], frozenDates: [] };
  }
}

export function encodeStreakHistory(litDates = [], frozenDates = []) {
  const combined = new Set();
  for (const d of litDates) {
    if (d && typeof d === 'string') combined.add(d);
  }
  for (const d of frozenDates) {
    if (d && typeof d === 'string') combined.add(`freeze:${d}`);
  }
  const sorted = Array.from(combined).sort((a, b) => {
    const da = a.startsWith('freeze:') ? a.slice(7) : a;
    const dbDate = b.startsWith('freeze:') ? b.slice(7) : b;
    return da.localeCompare(dbDate);
  });
  return JSON.stringify(sorted.slice(-14));
}

/**
 * Evaluate streak drift using user's local timezone.
 * - Preserves streak if lastCompletedDate is today or yesterday (or frozen yesterday).
 * - If exactly 1 full day missed and streakFreezes > 0, consumes 1 freeze to protect streak.
 * - Otherwise resets streakDays = 0.
 * - Resets todayXp = 0 if local calendar day rolled over.
 */
export async function evaluateStreakDrift(userRow, nowMs = Date.now(), preferredTimeZone = null) {
  if (!userRow) return null;
  const tz = sanitizeTimeZone(preferredTimeZone || userRow.timezone);
  const { dateStr: today } = getLocalDateInfo(tz, nowMs);
  const yesterday = shiftDateStr(today, -1);

  const lastCompleted = String(userRow.lastCompletedDate || '');
  const lastActive = String(userRow.lastActiveDate || '');
  const { litDates, frozenDates } = parseStreakHistory(userRow.streakHistoryJson);

  let streakDays = Math.max(0, Number(userRow.streakDays || 0));
  let streakFreezes = Math.max(0, Math.min(2, Number(userRow.streakFreezes ?? 1)));
  let todayXp = lastActive === today ? Math.max(0, Number(userRow.todayXp || 0)) : 0;
  let dirty = tz !== userRow.timezone || (lastActive !== today && Number(userRow.todayXp || 0) !== 0);

  if (streakDays > 0 && lastCompleted && lastCompleted !== today && lastCompleted !== yesterday) {
    const missedDays = diffLocalDays(today, lastCompleted);
    const dayBeforeYesterday = shiftDateStr(today, -2);
    if (missedDays === 2 && !frozenDates.includes(yesterday) && streakFreezes > 0) {
      streakFreezes -= 1;
      frozenDates.push(yesterday);
      dirty = true;
    } else if (
      missedDays === 3 &&
      !frozenDates.includes(yesterday) &&
      !frozenDates.includes(dayBeforeYesterday) &&
      streakFreezes >= 2
    ) {
      streakFreezes -= 2;
      frozenDates.push(dayBeforeYesterday, yesterday);
      dirty = true;
    } else if (missedDays === 3 && frozenDates.includes(dayBeforeYesterday) && !frozenDates.includes(yesterday) && streakFreezes > 0) {
      streakFreezes -= 1;
      frozenDates.push(yesterday);
      dirty = true;
    } else if (missedDays >= 2 && !frozenDates.includes(yesterday)) {
      streakDays = 0;
      dirty = true;
    }
  }

  const nextHistoryJson = encodeStreakHistory(litDates, frozenDates);
  if (dirty) {
    await db
      .update(users)
      .set({
        timezone: tz,
        streakDays,
        streakFreezes,
        todayXp,
        streakHistoryJson: nextHistoryJson,
      })
      .where(eq(users.telegramId, userRow.telegramId))
      .run();
  }

  return {
    ...userRow,
    timezone: tz,
    streakDays,
    streakFreezes,
    todayXp,
    streakHistoryJson: nextHistoryJson,
    litDates,
    frozenDates,
    localToday: today,
  };
}

/**
 * Record XP / lesson completion / valid voice note / chat drill toward today's flame.
 * Returns { justIgnited, streakDays, longestStreak, streakFreezes, todayXp, lastCompletedDate }.
 */
export async function recordStreakActivity(
  telegramId,
  xpDelta = 0,
  { forceIgniteLesson = false, timezone = null, nowMs = Date.now() } = {}
) {
  const row = await db.select().from(users).where(eq(users.telegramId, Number(telegramId))).get();
  if (!row) return { justIgnited: false };

  const checked = await evaluateStreakDrift(row, nowMs, timezone);
  const { dateStr: today } = getLocalDateInfo(checked.timezone, nowMs);
  const yesterday = shiftDateStr(today, -1);

  const safeXp = Math.max(0, Number(xpDelta || 0));
  const dailyGoal = Math.max(10, Number(checked.dailyXpGoal || 20));
  const nextTodayXp = Math.max(0, Number(checked.todayXp || 0)) + safeXp;
  const alreadyLit = checked.lastCompletedDate === today;

  let streakDays = checked.streakDays;
  let longestStreak = Math.max(streakDays, Number(checked.longestStreak || 0));
  let streakFreezes = checked.streakFreezes;
  let lastCompletedDate = String(checked.lastCompletedDate || '');
  let litDates = [...checked.litDates];
  let frozenDates = [...checked.frozenDates];
  let justIgnited = false;
  let missedNotifCount = Number(checked.missedNotifCount || 0);
  let lastNotifStage = String(checked.lastNotifStage || '');

  if (!alreadyLit && (nextTodayXp >= dailyGoal || forceIgniteLesson)) {
    justIgnited = true;
    if (lastCompletedDate === yesterday || frozenDates.includes(yesterday)) {
      streakDays = Math.max(1, streakDays + 1);
    } else {
      streakDays = 1;
    }
    if (streakDays > 0 && streakDays % 7 === 0 && streakFreezes < 2) {
      streakFreezes = Math.min(2, streakFreezes + 1);
    }
    longestStreak = Math.max(longestStreak, streakDays);
    lastCompletedDate = today;
    if (!litDates.includes(today)) litDates.push(today);
    missedNotifCount = 0;
    if (lastNotifStage === 'winback_3d' || lastNotifStage === 'winback_7d' || lastNotifStage === 'dormant' || lastNotifStage === 'risk') {
      lastNotifStage = '';
    }
  }

  await db
    .update(users)
    .set({
      todayXp: nextTodayXp,
      streakDays,
      longestStreak,
      streakFreezes,
      lastCompletedDate,
      lastActiveDate: today,
      streakHistoryJson: encodeStreakHistory(litDates, frozenDates),
      missedNotifCount,
      lastNotifStage,
      lastSeenAt: nowMs,
    })
    .where(eq(users.telegramId, Number(telegramId)))
    .run();

  return {
    justIgnited,
    streakDays,
    longestStreak,
    streakFreezes,
    todayXp: nextTodayXp,
    lastCompletedDate,
  };
}
