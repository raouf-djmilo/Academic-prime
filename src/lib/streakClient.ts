import { StreakFlameState, UserProgressState } from '../types/ielts';

export function getBrowserTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && typeof tz === 'string') return tz;
  } catch {
    // Fallback to UTC
  }
  return 'UTC';
}

export function sanitizeTimeZone(tz?: string): string {
  const candidate = tz || getBrowserTimeZone();
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: candidate });
    return candidate;
  } catch {
    return 'UTC';
  }
}

export function getLocalDateParts(
  date: Date = new Date(),
  timeZone?: string
): { dateStr: string; hour: number } {
  const tz = sanitizeTimeZone(timeZone);
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
  const year = get('year');
  const month = get('month');
  const day = get('day');
  let hour = Number(get('hour'));
  if (!Number.isFinite(hour) || hour === 24) hour = 0;
  return {
    dateStr: `${year}-${month}-${day}`,
    hour,
  };
}

export function shiftDateStr(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function diffDateDays(laterDate: string, earlierDate: string): number {
  if (!laterDate || !earlierDate) return Infinity;
  const laterMs = Date.parse(`${laterDate}T00:00:00Z`);
  const earlierMs = Date.parse(`${earlierDate}T00:00:00Z`);
  if (Number.isNaN(laterMs) || Number.isNaN(earlierMs)) return Infinity;
  return Math.round((laterMs - earlierMs) / 86400000);
}

export function getTodayXpForUser(user: UserProgressState, now: Date = new Date()): number {
  const { dateStr: today } = getLocalDateParts(now, user.timezone);
  if (user.todayXpDate && user.todayXpDate !== today) return 0;
  return Math.max(0, Number(user.todayXp || 0));
}

export function computeStreakFlameState(
  user: UserProgressState,
  now: Date = new Date()
): StreakFlameState {
  const { dateStr: today, hour } = getLocalDateParts(now, user.timezone);
  const yesterday = shiftDateStr(today, -1);
  const lastCompleted = user.lastCompletedDate || '';
  const streak = Math.max(0, Number(user.streakDays || 0));

  if (lastCompleted === today) {
    return 'lit';
  }
  if (streak === 0) {
    return 'extinguished';
  }
  const frozenDates = user.frozenDates || [];
  const keptAliveYesterday =
    lastCompleted === yesterday ||
    frozenDates.includes(yesterday) ||
    (!lastCompleted && user.lastActiveDate === yesterday);

  if (!keptAliveYesterday) {
    // Allow 1-day gap display if user has a freeze waiting to be applied
    const daysMissed = diffDateDays(today, lastCompleted);
    if (daysMissed === 2 && (user.streakFreezes ?? 0) > 0) {
      return hour >= 20 ? 'at_risk' : 'pending';
    }
    return 'extinguished';
  }

  return hour >= 20 ? 'at_risk' : 'pending';
}

export function isStreakProtectedByFreeze(
  user: Pick<UserProgressState, 'streakDays' | 'lastCompletedDate' | 'frozenDates' | 'timezone'>,
  now: Date = new Date()
): boolean {
  const streak = Math.max(0, Number(user.streakDays || 0));
  if (streak <= 0) return false;
  const { dateStr: today } = getLocalDateParts(now, user.timezone);
  if (user.lastCompletedDate === today) return false;
  const yesterday = shiftDateStr(today, -1);
  return Boolean((user.frozenDates || []).includes(yesterday));
}

export interface WeekDayStatus {
  label: string;
  dateStr: string;
  status: 'lit' | 'frozen' | 'pending_today' | 'missed' | 'future';
  isToday: boolean;
}

const WEEK_LABELS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

export function buildWeekStrip(user: UserProgressState, now: Date = new Date()): WeekDayStatus[] {
  const { dateStr: today } = getLocalDateParts(now, user.timezone);
  const [y, m, d] = today.split('-').map(Number);
  const utcDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
  const offsetFromMonday = (utcDay + 6) % 7;
  const monday = shiftDateStr(today, -offsetFromMonday);

  const litSet = new Set(user.streakHistory || []);
  if (user.lastCompletedDate) litSet.add(user.lastCompletedDate);
  const frozenSet = new Set(user.frozenDates || []);

  return WEEK_LABELS.map((label, idx) => {
    const dateStr = shiftDateStr(monday, idx);
    const isToday = dateStr === today;
    if (litSet.has(dateStr)) {
      return { label, dateStr, status: 'lit', isToday };
    }
    if (frozenSet.has(dateStr)) {
      return { label, dateStr, status: 'frozen', isToday };
    }
    if (isToday) {
      return { label, dateStr, status: 'pending_today', isToday: true };
    }
    if (diffDateDays(dateStr, today) > 0) {
      return { label, dateStr, status: 'future', isToday: false };
    }
    return { label, dateStr, status: 'missed', isToday: false };
  });
}

export function applyClientStreakXp(
  prev: UserProgressState,
  xpDelta: number,
  forceIgniteLesson = false,
  now: Date = new Date()
): { patch: Partial<UserProgressState>; justIgnited: boolean } {
  const tz = sanitizeTimeZone(prev.timezone);
  const { dateStr: today } = getLocalDateParts(now, tz);
  const yesterday = shiftDateStr(today, -1);

  const baseTodayXp = prev.todayXpDate === today ? Math.max(0, Number(prev.todayXp || 0)) : 0;
  const nextTodayXp = baseTodayXp + Math.max(0, xpDelta);
  const goal = Math.max(10, Number(prev.dailyXpGoal || 20));
  const alreadyLitToday = prev.lastCompletedDate === today;

  const patch: Partial<UserProgressState> = {
    timezone: tz,
    todayXp: nextTodayXp,
    todayXpDate: today,
    lastActiveDate: today,
  };

  if (alreadyLitToday) {
    return { patch, justIgnited: false };
  }

  if (nextTodayXp >= goal || forceIgniteLesson) {
    const prevStreak = Math.max(0, Number(prev.streakDays || 0));
    const lastCompleted = prev.lastCompletedDate || '';
    const frozenDates = [...(prev.frozenDates || [])];
    let freezes = Math.max(0, Math.min(2, prev.streakFreezes ?? 1));
    let nextStreak = 1;

    if (lastCompleted === yesterday || frozenDates.includes(yesterday)) {
      nextStreak = Math.max(1, prevStreak + 1);
    } else if (diffDateDays(today, lastCompleted) === 2 && freezes > 0 && prevStreak > 0) {
      freezes -= 1;
      if (!frozenDates.includes(yesterday)) frozenDates.push(yesterday);
      nextStreak = prevStreak + 1;
    }

    if (nextStreak > 0 && nextStreak % 7 === 0 && freezes < 2) {
      freezes = Math.min(2, freezes + 1);
    }

    const historySet = new Set(prev.streakHistory || []);
    historySet.add(today);
    const nextHistory = Array.from(historySet).sort().slice(-14);
    const nextFrozen = Array.from(new Set(frozenDates)).sort().slice(-14);

    patch.streakDays = nextStreak;
    patch.longestStreak = Math.max(Number(prev.longestStreak || 0), nextStreak);
    patch.streakFreezes = freezes;
    patch.lastCompletedDate = today;
    patch.streakHistory = nextHistory;
    patch.frozenDates = nextFrozen;
    return { patch, justIgnited: true };
  }

  return { patch, justIgnited: false };
}
