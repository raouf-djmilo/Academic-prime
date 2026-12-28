import { SkillId, SrsCard, UserProgressState } from '../types/ielts';
import { getBrowserTimeZone } from '../lib/streakClient';

interface TelegramWebApp {
  initData?: string;
  version?: string;
  isVersionAtLeast?: (version: string) => boolean;
  initDataUnsafe?: {
    start_param?: string;
    user?: {
      id: number;
      first_name: string;
      last_name?: string;
      username?: string;
      language_code?: string;
      photo_url?: string;
      is_premium?: boolean;
    };
  };
  ready?: () => void;
  expand?: () => void;
  disableVerticalSwipes?: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  openTelegramLink?: (url: string) => void;
  openLink?: (url: string) => void;
  switchInlineQuery?: (
    query: string,
    chooseChatTypes?: Array<'users' | 'bots' | 'groups' | 'channels'>
  ) => void;
  shareMessage?: (msgId: string, callback?: (sent: boolean) => void) => void;
  openInvoice?: (
    url: string,
    callback?: (status: 'paid' | 'cancelled' | 'failed' | 'pending') => void
  ) => void;
  requestWriteAccess?: (callback?: (granted: boolean) => void) => void;
  onEvent?: (eventType: string, eventHandler: () => void) => void;
  offEvent?: (eventType: string, eventHandler: () => void) => void;
  BackButton?: {
    isVisible?: boolean;
    show: () => void;
    hide: () => void;
    onClick: (cb: () => void) => void;
    offClick: (cb: () => void) => void;
  };
  HapticFeedback?: {
    impactOccurred: (style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => void;
    notificationOccurred: (type: 'error' | 'success' | 'warning') => void;
    selectionChanged: () => void;
  };
  CloudStorage?: {
    getItem: (key: string, cb: (err: unknown, value: string | null) => void) => void;
    setItem: (key: string, value: string, cb?: (err: unknown, stored: boolean) => void) => void;
  };
  Serverless?: {
    call: <T = unknown>(
      endpoint: string,
      payload?: Record<string, unknown>,
      cb?: (err: { message?: string; type?: string; parameters?: Record<string, unknown> } | null, result?: T) => void
    ) => Promise<T> | void;
  };
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebApp;
    };
  }
}

const STORAGE_KEY = 'bandquest_tg_serverless_state_v1';

export function getTelegramWebApp(): TelegramWebApp | undefined {
  return typeof window !== 'undefined' ? window.Telegram?.WebApp : undefined;
}

export function isTelegramServerlessLive(): boolean {
  const tg = getTelegramWebApp();
  return Boolean(tg?.initData && tg.initData.length > 0 && tg?.Serverless?.call);
}

/**
 * Opens an official Telegram Stars (XTR) invoice sheet natively inside Telegram Mini App.
 */
export function openTelegramInvoice(
  invoiceUrl: string
): Promise<'paid' | 'cancelled' | 'failed' | 'pending' | 'unsupported'> {
  const tg = getTelegramWebApp();
  if (!tg?.openInvoice || !invoiceUrl) {
    return Promise.resolve('unsupported');
  }
  return new Promise((resolve) => {
    let settled = false;
    const done = (status: 'paid' | 'cancelled' | 'failed' | 'pending' | 'unsupported') => {
      if (settled) return;
      settled = true;
      resolve(status);
    };
    try {
      tg.openInvoice?.(invoiceUrl, (status) => {
        done(status || 'failed');
      });
    } catch {
      done('failed');
    }
  });
}

export function initTelegramMiniApp(): void {
  const tg = getTelegramWebApp();
  if (!tg) return;
  try {
    tg.ready?.();
    tg.expand?.();
  } catch {
    // Ignore outside Telegram WebView
  }
}

let hapticsEnabledFlag = true;

export function setHapticsEnabled(enabled: boolean): void {
  hapticsEnabledFlag = enabled;
}

function canUseHaptics(): TelegramWebApp | undefined {
  if (!hapticsEnabledFlag) return undefined;
  const tg = getTelegramWebApp();
  if (!tg?.HapticFeedback) return undefined;
  if (tg.isVersionAtLeast && !tg.isVersionAtLeast('6.1')) return undefined;
  return tg;
}

export const haptics = {
  tap(style: 'light' | 'medium' | 'heavy' = 'medium') {
    try {
      canUseHaptics()?.HapticFeedback?.impactOccurred(style);
    } catch {
      // No-op outside Telegram
    }
  },
  success() {
    try {
      canUseHaptics()?.HapticFeedback?.notificationOccurred('success');
    } catch {
      // No-op
    }
  },
  error() {
    try {
      canUseHaptics()?.HapticFeedback?.notificationOccurred('error');
    } catch {
      // No-op
    }
  },
  select() {
    try {
      canUseHaptics()?.HapticFeedback?.selectionChanged();
    } catch {
      // No-op
    }
  },
};

/**
 * Unified Telegram Serverless RPC Caller.
 * Uses native Telegram.WebApp.Serverless.call(endpoint, payload, cb) inside Telegram when initData is present,
 * supporting both callback-style (telegram-web-app.js) and Promise return values,
 * and gracefully persists via localStorage in web preview.
 */
export async function callServerlessEndpoint<TResponse = unknown>(
  endpoint: string,
  payload: Record<string, unknown> = {}
): Promise<{
  ok: boolean;
  source: 'tgcloud' | 'local-preview';
  data?: TResponse;
  error?: string;
  errorCode?: string;
}> {
  const tg = getTelegramWebApp();
  if (tg?.initData && tg.initData.length > 0 && tg?.Serverless?.call) {
    try {
      const data = await new Promise<TResponse>((resolve, reject) => {
        let settled = false;
        const finish = (err: unknown, result?: TResponse) => {
          if (settled) return;
          settled = true;
          if (err) reject(err);
          else resolve(result as TResponse);
        };

        try {
          const maybePromise = tg.Serverless!.call<TResponse>(endpoint, payload, (err, result) => {
            finish(err, result);
          });
          if (maybePromise && typeof (maybePromise as Promise<TResponse>).then === 'function') {
            (maybePromise as Promise<TResponse>).then(
              (res) => finish(null, res),
              (err) => finish(err)
            );
          }
        } catch (err) {
          finish(err);
        }
      });
      return { ok: true, source: 'tgcloud', data };
    } catch (err) {
      const e = err as { message?: string; type?: string; parameters?: Record<string, unknown> };
      if (e?.type === 'ENDPOINT_ERROR') {
        return {
          ok: false,
          source: 'tgcloud',
          error: e.message || 'Request failed.',
          errorCode: typeof e.parameters?.code === 'string' ? e.parameters.code : undefined,
        };
      }
      // Fall back to local preview cache if endpoint unreachable outside live cloud
    }
  }
  return { ok: true, source: 'local-preview' };
}

export function saveUserStateLocal(state: UserProgressState): void {
  try {
    const serialized = JSON.stringify(state);
    localStorage.setItem(STORAGE_KEY, serialized);
    const tg = getTelegramWebApp();
    if (
      tg?.initData &&
      tg.initData.length > 0 &&
      tg.isVersionAtLeast?.('6.9') &&
      tg.CloudStorage?.setItem
    ) {
      tg.CloudStorage.setItem(STORAGE_KEY, serialized);
    }
  } catch {
    // Ignore storage quota issues
  }
}

export function isDemoPreviewEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  const tg = getTelegramWebApp();
  if (tg?.initData && tg.initData.length > 0) return false;
  return new URLSearchParams(window.location.search).get('demo') === '1';
}

export function loadUserStateLocal(defaultState: UserProgressState): UserProgressState {
  try {
    const tgUser = getTelegramWebApp()?.initDataUnsafe?.user;
    const tgFullName = tgUser
      ? [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ').trim() || tgUser.first_name
      : '';
    const demoMode = isDemoPreviewEnabled();
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as UserProgressState;
      // Purge any stale prototype demo seed cached in real Telegram WebView / normal browser
      const isStaleDemoSeed = !demoMode && parsed.telegramUserId === 'demo-tg-user';
      if (!isStaleDemoSeed) {
        if (tgUser) {
          parsed.telegramUserId = String(tgUser.id);
          parsed.displayName = tgFullName || parsed.displayName;
          parsed.username = tgUser.username || parsed.username;
          parsed.photoUrl = tgUser.photo_url || parsed.photoUrl;
        }
        // Normalize unready tracks back to active English IELTS curriculum
        if (parsed.targetTrack !== 'en-ielts') {
          parsed.targetTrack = 'en-ielts';
        }
        // Normalize unrated state honestly when no skills are completed
        const completedSkillsCount = Object.values(parsed.completedSkillsByUnit || {}).reduce(
          (sum, unitMap) =>
            sum + Object.values(unitMap || {}).filter((v) => Number(v || 0) >= 100).length,
          0
        );
        if (completedSkillsCount === 0 && !demoMode) {
          parsed.currentBand = null;
          if (Number(parsed.xp || 0) === 0) {
            parsed.streakDays = 0;
          }
          parsed.skillBands = { listening: 0, reading: 0, writing: 0, speaking: 0 };
        }
        return parsed;
      }
      localStorage.removeItem(STORAGE_KEY);
    }
    if (tgUser) {
      return {
        ...defaultState,
        telegramUserId: String(tgUser.id),
        displayName: tgFullName || defaultState.displayName,
        username: tgUser.username,
        photoUrl: tgUser.photo_url,
      };
    }
  } catch {
    // Return default
  }
  return defaultState;
}

export interface ProfileBootstrapResponse {
  ok: boolean;
  syncedAt?: number;
  user?: {
    telegramId: string;
    firstName: string;
    lastName?: string;
    username?: string;
    photoUrl?: string;
    nativeLang?: UserProgressState['nativeLang'];
    targetTrack?: UserProgressState['targetTrack'];
    currentBand: number | null;
    targetBand: number;
    streakDays: number;
    longestStreak?: number;
    streakFreezes?: number;
    dailyXpGoal?: number;
    todayXp?: number;
    lastCompletedDate?: string;
    streakHistory?: string[];
    frozenDates?: string[];
    timezone?: string;
    reminderEnabled?: boolean;
    reminderHour?: number;
    mutedUntilTs?: number;
    xp: number;
    meta?: Record<string, unknown>;
    schemaVersion?: number;
    lastActiveDate?: string;
    createdAt?: number;
  };
  skillBands?: UserProgressState['skillBands'];
  completedLessons?: { unit_id: string; skill_id: string; score_percent: number }[];
  srsCards?: SrsCard[];
}

export function mergeBootstrapIntoState(
  local: UserProgressState,
  remote: ProfileBootstrapResponse
): UserProgressState {
  if (!remote?.ok || !remote.user) return local;
  const rUser = remote.user;

  const nextCompletedByUnit: UserProgressState['completedSkillsByUnit'] = {};
  for (const [unitId, skillMap] of Object.entries(local.completedSkillsByUnit)) {
    nextCompletedByUnit[unitId] = { ...skillMap };
  }
  const nextCheckpoints: Record<string, boolean> = { ...local.completedCheckpoints };

  const remoteLessons = remote.completedLessons || [];
  for (const row of remoteLessons) {
    if (row.skill_id === 'checkpoint') {
      nextCheckpoints[row.unit_id] = true;
    } else if (
      row.skill_id === 'listening' ||
      row.skill_id === 'reading' ||
      row.skill_id === 'writing' ||
      row.skill_id === 'speaking'
    ) {
      const skillKey = row.skill_id as SkillId;
      const existingUnit = nextCompletedByUnit[row.unit_id] || {
        listening: 0,
        reading: 0,
        writing: 0,
        speaking: 0,
      };
      existingUnit[skillKey] = Math.max(existingUnit[skillKey] || 0, Number(row.score_percent || 0));
      nextCompletedByUnit[row.unit_id] = existingUnit;
    }
  }

  // Merge remote SRS cards permanently (preserving remote intervals while keeping starter/local cards)
  const mergedCardsMap = new Map<string, SrsCard>();
  for (const c of local.srsCards) {
    mergedCardsMap.set(c.word.trim().toLowerCase(), c);
  }
  for (const rc of remote.srsCards || []) {
    if (!rc?.word) continue;
    const key = rc.word.trim().toLowerCase();
    const prev = mergedCardsMap.get(key);
    mergedCardsMap.set(key, {
      ...(prev || ({} as SrsCard)),
      ...rc,
      id: rc.id || prev?.id || `srs-${key}`,
      collocations: Array.isArray(rc.collocations)
        ? rc.collocations
        : prev?.collocations || [],
    });
  }

  const remoteFullName = [rUser.firstName, rUser.lastName].filter(Boolean).join(' ').trim();
  const hasRemoteHistory = rUser.xp > 0 || remoteLessons.length > 0 || (remote.srsCards || []).length > 0;
  const mergedCompletedCount = Object.values(nextCompletedByUnit).reduce(
    (sum: number, unitMap) =>
      sum + Object.values(unitMap || {}).filter((val) => Number(val || 0) >= 100).length,
    0
  );

  return {
    ...local,
    telegramUserId: rUser.telegramId || local.telegramUserId,
    displayName: remoteFullName || local.displayName,
    username: rUser.username || local.username,
    photoUrl: rUser.photoUrl || local.photoUrl,
    nativeLang: rUser.nativeLang || local.nativeLang,
    targetTrack: 'en-ielts',
    currentBand:
      mergedCompletedCount > 0 && rUser.currentBand !== null && Number(rUser.currentBand) > 0
        ? Number(rUser.currentBand)
        : null,
    targetBand: Number(rUser.targetBand || local.targetBand),
    streakDays: hasRemoteHistory || rUser.lastCompletedDate ? Math.max(0, Number(rUser.streakDays || 0)) : 0,
    longestStreak: Math.max(0, Number(rUser.longestStreak ?? local.longestStreak ?? 0)),
    streakFreezes:
      typeof rUser.streakFreezes === 'number'
        ? Math.max(0, Math.min(2, rUser.streakFreezes))
        : local.streakFreezes ?? 1,
    dailyXpGoal:
      typeof rUser.dailyXpGoal === 'number' && rUser.dailyXpGoal >= 10
        ? rUser.dailyXpGoal
        : local.dailyXpGoal ?? 20,
    todayXp: typeof rUser.todayXp === 'number' ? Math.max(0, rUser.todayXp) : local.todayXp ?? 0,
    todayXpDate: rUser.lastActiveDate || local.todayXpDate || '',
    lastCompletedDate: rUser.lastCompletedDate ?? local.lastCompletedDate ?? '',
    streakHistory: Array.isArray(rUser.streakHistory) ? rUser.streakHistory : local.streakHistory ?? [],
    frozenDates: Array.isArray(rUser.frozenDates) ? rUser.frozenDates : local.frozenDates ?? [],
    timezone: rUser.timezone || local.timezone || getBrowserTimeZone(),
    reminderEnabled:
      typeof rUser.reminderEnabled === 'boolean'
        ? rUser.reminderEnabled
        : local.reminderEnabled !== false,
    reminderHour:
      typeof rUser.reminderHour === 'number' ? rUser.reminderHour : local.reminderHour ?? 19,
    mutedUntilTs:
      typeof rUser.mutedUntilTs === 'number' ? rUser.mutedUntilTs : local.mutedUntilTs ?? 0,
    xp: Number(rUser.xp || 0),
    skillBands:
      hasRemoteHistory && remote.skillBands
        ? {
            listening: Number(remote.skillBands.listening ?? 0),
            reading: Number(remote.skillBands.reading ?? 0),
            writing: Number(remote.skillBands.writing ?? 0),
            speaking: Number(remote.skillBands.speaking ?? 0),
          }
        : { listening: 0, reading: 0, writing: 0, speaking: 0 },
    completedSkillsByUnit: hasRemoteHistory ? nextCompletedByUnit : {},
    completedCheckpoints: hasRemoteHistory ? nextCheckpoints : {},
    srsCards: hasRemoteHistory ? Array.from(mergedCardsMap.values()) : [],
    lastActiveDate: rUser.lastActiveDate || local.lastActiveDate,
    createdAt: rUser.createdAt || local.createdAt,
    lastSyncedAt: remote.syncedAt || Date.now(),
    syncSource: 'tgcloud',
    meta: { ...(local.meta || {}), ...(rUser.meta || {}) },
  };
}

export async function bootstrapTelegramProfile(
  currentLocal: UserProgressState
): Promise<{ synced: boolean; state: UserProgressState }> {
  const timezone = getBrowserTimeZone();
  const res = await callServerlessEndpoint<ProfileBootstrapResponse>('bootstrapProfile', {
    timezone,
  });
  if (res.source === 'tgcloud' && res.data?.ok && res.data.user) {
    const hydrated = mergeBootstrapIntoState(currentLocal, res.data);
    saveUserStateLocal(hydrated);
    return { synced: true, state: hydrated };
  }
  return {
    synced: false,
    state: {
      ...currentLocal,
      timezone: currentLocal.timezone || timezone,
      syncSource: currentLocal.syncSource || 'local-preview',
    },
  };
}

let syncDebounceTimer: number | null = null;
let latestPendingSyncState: UserProgressState | null = null;
let latestOnSyncedCb: ((ts: number) => void) | undefined;

async function dispatchProfileSync(state: UserProgressState): Promise<void> {
  if (!isTelegramServerlessLive()) return;
  const res = await callServerlessEndpoint<{ ok: boolean; syncedAt?: number }>('syncProfile', {
    nativeLang: state.nativeLang,
    targetTrack: state.targetTrack,
    currentBand: state.currentBand,
    targetBand: state.targetBand,
    streakDays: state.streakDays,
    longestStreak: state.longestStreak ?? 0,
    streakFreezes: state.streakFreezes ?? 1,
    dailyXpGoal: state.dailyXpGoal ?? 20,
    todayXp: state.todayXp ?? 0,
    lastCompletedDate: state.lastCompletedDate ?? '',
    streakHistory: state.streakHistory ?? [],
    frozenDates: state.frozenDates ?? [],
    timezone: state.timezone || getBrowserTimeZone(),
    reminderEnabled: state.reminderEnabled !== false,
    reminderHour: state.reminderHour ?? 19,
    mutedUntilTs: state.mutedUntilTs ?? 0,
    xp: state.xp,
    skillBands: state.skillBands,
    completedSkillsByUnit: state.completedSkillsByUnit,
    completedCheckpoints: state.completedCheckpoints,
    srsCards: state.srsCards,
    meta: state.meta || {},
  });
  if (res.source === 'tgcloud' && res.data?.ok) {
    latestOnSyncedCb?.(res.data.syncedAt || Date.now());
  }
}

export function scheduleDebouncedProfileSync(
  state: UserProgressState,
  onSynced?: (ts: number) => void
): void {
  latestPendingSyncState = state;
  if (onSynced) latestOnSyncedCb = onSynced;
  if (!isTelegramServerlessLive()) return;
  if (syncDebounceTimer !== null) {
    window.clearTimeout(syncDebounceTimer);
  }
  syncDebounceTimer = window.setTimeout(() => {
    syncDebounceTimer = null;
    const toSync = latestPendingSyncState;
    latestPendingSyncState = null;
    if (toSync) {
      dispatchProfileSync(toSync).catch(() => {});
    }
  }, 1200);
}

export function flushPendingProfileSync(): void {
  if (syncDebounceTimer !== null) {
    window.clearTimeout(syncDebounceTimer);
    syncDebounceTimer = null;
  }
  const toSync = latestPendingSyncState;
  latestPendingSyncState = null;
  if (toSync && isTelegramServerlessLive()) {
    dispatchProfileSync(toSync).catch(() => {});
  }
}

export function cancelPendingProfileSync(): void {
  if (syncDebounceTimer !== null) {
    window.clearTimeout(syncDebounceTimer);
    syncDebounceTimer = null;
  }
  latestPendingSyncState = null;
}

export function clearUserStateLocal(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
    const tg = getTelegramWebApp();
    if (tg?.CloudStorage?.setItem) {
      tg.CloudStorage.setItem(STORAGE_KEY, '');
    }
  } catch {
    // ignore storage errors
  }
}

export async function syncProfileNow(
  state: UserProgressState
): Promise<{ synced: boolean; syncedAt?: number }> {
  cancelPendingProfileSync();
  if (!isTelegramServerlessLive()) {
    saveUserStateLocal(state);
    return { synced: false };
  }
  const res = await callServerlessEndpoint<{ ok: boolean; syncedAt?: number }>('syncProfile', {
    nativeLang: state.nativeLang,
    targetTrack: state.targetTrack,
    currentBand: state.currentBand,
    targetBand: state.targetBand,
    streakDays: state.streakDays,
    longestStreak: state.longestStreak ?? 0,
    streakFreezes: state.streakFreezes ?? 1,
    dailyXpGoal: state.dailyXpGoal ?? 20,
    todayXp: state.todayXp ?? 0,
    lastCompletedDate: state.lastCompletedDate ?? '',
    streakHistory: state.streakHistory ?? [],
    frozenDates: state.frozenDates ?? [],
    timezone: state.timezone || getBrowserTimeZone(),
    reminderEnabled: state.reminderEnabled !== false,
    reminderHour: state.reminderHour ?? 19,
    mutedUntilTs: state.mutedUntilTs ?? 0,
    xp: state.xp,
    skillBands: state.skillBands,
    completedSkillsByUnit: state.completedSkillsByUnit,
    completedCheckpoints: state.completedCheckpoints,
    srsCards: state.srsCards,
    meta: state.meta || {},
  });
  if (res.source === 'tgcloud' && res.data?.ok) {
    return { synced: true, syncedAt: res.data.syncedAt || Date.now() };
  }
  return { synced: false };
}

export async function resetRemoteProfile(): Promise<{ ok: boolean; source: 'tgcloud' | 'local-preview' }> {
  cancelPendingProfileSync();
  const res = await callServerlessEndpoint<{ ok: boolean }>('resetProfile', {
    confirm: 'RESET_ALL_PROGRESS',
  });
  if (res.source === 'tgcloud') {
    return { ok: Boolean(res.ok && res.data?.ok), source: 'tgcloud' };
  }
  return { ok: true, source: 'local-preview' };
}

/* ============================================================================
   ZERO-AI DETERMINISTIC IELTS SCORING & SPEAKING ANALYZER
   Runs 100% client-side / tgcloud library without LLM or external AI APIs
   ============================================================================ */

const COHESIVE_DEVICES = [
  'however', 'furthermore', 'moreover', 'consequently', 'therefore',
  'on the other hand', 'in addition', 'nevertheless', 'although',
  'despite', 'as a result', 'for instance', 'in contrast', 'meanwhile',
  'primarily', 'undoubtedly', 'significantly', 'whereas', 'thus',
];

const ACADEMIC_LEXIS = [
  'infrastructure', 'commute', 'congestion', 'sustainable', 'mitigate',
  'ubiquitous', 'efficient', 'implement', 'allocate', 'incentive',
  'urbanization', 'emissions', 'transition', 'accessibility', 'reliable',
  'predominantly', 'substantial', 'fundamental', 'empirical', 'innovation',
  'viability', 'disparity', 'enhance', 'prioritize', 'comprehensive',
  'affordable', 'convenient', 'environmentally', 'initiative', 'transform',
];

const FILLER_WORDS = ['um', 'uh', 'er', 'ah', 'like', 'you know', 'basically', 'actually'];

export interface SpeakingDeterministicReport {
  wordCount: number;
  wpm: number;
  fluencyScore: number; // 0..100
  pauseRatioPercent: number;
  longestPauseSec: number;
  fillerCount: number;
  cohesiveHits: string[];
  academicHits: string[];
  uniqueRatioPercent: number;
  estimatedBand: number;
  suggestions: string[];
}

export function analyzeSpeakingDeterministic(params: {
  transcript: string;
  durationSec: number;
  silentSeconds: number;
  longestPauseSec: number;
}): SpeakingDeterministicReport {
  const { transcript, durationSec, silentSeconds, longestPauseSec } = params;
  const cleanText = transcript.toLowerCase().replace(/[^a-z0-9'\s-]/g, ' ').trim();
  const words = cleanText ? cleanText.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;

  const safeDuration = Math.max(durationSec, 1);
  const wpm = Math.round((wordCount / safeDuration) * 60);

  const pauseRatioPercent = Math.min(100, Math.round((silentSeconds / safeDuration) * 100));

  let fillerCount = 0;
  for (const filler of FILLER_WORDS) {
    const regex = new RegExp(`\\b${filler}\\b`, 'gi');
    const matches = cleanText.match(regex);
    if (matches) fillerCount += matches.length;
  }

  const cohesiveHits = COHESIVE_DEVICES.filter((phrase) =>
    new RegExp(`\\b${phrase}\\b`, 'i').test(cleanText)
  );
  const academicHits = ACADEMIC_LEXIS.filter((word) =>
    new RegExp(`\\b${word}\\b`, 'i').test(cleanText)
  );

  const uniqueWords = new Set(words);
  const uniqueRatioPercent = wordCount > 0 ? Math.round((uniqueWords.size / wordCount) * 100) : 0;

  // Fluency score from speech continuity & WPM target band (115–155 WPM ideal for IELTS)
  const continuityScore = Math.max(0, 100 - pauseRatioPercent * 1.25);
  const pacePenalty = wpm === 0 ? 50 : wpm < 95 ? (95 - wpm) * 0.7 : wpm > 175 ? (wpm - 175) * 0.5 : 0;
  const fillerPenalty = Math.min(25, fillerCount * 4);
  const fluencyScore = Math.max(15, Math.min(98, Math.round(continuityScore - pacePenalty - fillerPenalty)));

  // Calculate deterministic IELTS Band (4.5 to 8.5)
  let rawBand = 5.0;
  if (fluencyScore >= 78) rawBand += 1.0;
  else if (fluencyScore >= 60) rawBand += 0.5;
  if (cohesiveHits.length >= 2) rawBand += 0.5;
  if (academicHits.length >= 2) rawBand += 0.5;
  if (academicHits.length >= 4) rawBand += 0.5;
  if (uniqueRatioPercent >= 62 && wordCount >= 35) rawBand += 0.5;
  if (longestPauseSec > 3.5) rawBand -= 0.5;
  if (wordCount < 15) rawBand = Math.min(rawBand, 5.0);

  const estimatedBand = Math.max(4.5, Math.min(8.5, Math.round(rawBand * 2) / 2));

  const suggestions: string[] = [];
  if (pauseRatioPercent > 30 || longestPauseSec > 2.5) {
    suggestions.push('Keep pauses under 1.5s using natural fillers like "Well, to be honest..." instead of silence.');
  }
  if (cohesiveHits.length < 2) {
    suggestions.push('Add linking signposts such as "Furthermore", "On the other hand", or "Consequently".');
  }
  if (academicHits.length < 2) {
    suggestions.push('Upgrade everyday adjectives with Band 7+ lexis (e.g., "efficient", "sustainable", "infrastructure").');
  }
  if (wpm > 0 && wpm < 110) {
    suggestions.push('Increase your steady speaking pace slightly toward 120–145 WPM for stronger fluency.');
  }
  if (suggestions.length === 0) {
    suggestions.push('Strong pacing, natural cohesion, and varied Band 7.5+ vocabulary. Ready for Part 3 follow-ups!');
  }

  return {
    wordCount,
    wpm,
    fluencyScore,
    pauseRatioPercent,
    longestPauseSec: Number(longestPauseSec.toFixed(1)),
    fillerCount,
    cohesiveHits,
    academicHits,
    uniqueRatioPercent,
    estimatedBand,
    suggestions,
  };
}

export interface WritingDeterministicReport {
  wordCount: number;
  connectorsFound: string[];
  academicFound: string[];
  sentenceCount: number;
  estimatedBand: number;
  passedChecklist: boolean[];
}

export function analyzeWritingDeterministic(
  text: string,
  targetConnectors: string[],
  targetAcademicWords: string[],
  minWords: number
): WritingDeterministicReport {
  const clean = text.trim();
  const words = clean ? clean.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  if (wordCount === 0) {
    return {
      wordCount: 0,
      connectorsFound: [],
      academicFound: [],
      sentenceCount: 0,
      estimatedBand: 0,
      passedChecklist: [false, false, false, false],
    };
  }

  const sentences = clean.split(/[.!?]+/).filter((s) => s.trim().length > 3);
  const sentenceCount = sentences.length;

  const lower = clean.toLowerCase();
  const connectorsFound = [...new Set([...targetConnectors, ...COHESIVE_DEVICES])].filter((c) =>
    new RegExp(`\\b${c}\\b`, 'i').test(lower)
  );
  const academicFound = [...new Set([...targetAcademicWords, ...ACADEMIC_LEXIS])].filter((w) =>
    new RegExp(`\\b${w}\\b`, 'i').test(lower)
  );

  let band = 5.0;
  if (wordCount >= minWords) band += 0.5;
  if (wordCount >= minWords + 20) band += 0.5;
  if (connectorsFound.length >= 1) band += 0.5;
  if (connectorsFound.length >= 2) band += 0.5;
  if (academicFound.length >= 2) band += 0.5;
  if (sentenceCount >= 2) band += 0.5;

  const estimatedBand = Math.max(4.5, Math.min(8.5, Math.round(band * 2) / 2));

  return {
    wordCount,
    connectorsFound,
    academicFound,
    sentenceCount,
    estimatedBand,
    passedChecklist: [
      wordCount >= minWords,
      connectorsFound.length >= 1,
      academicFound.length >= 2,
      sentenceCount >= 2,
    ],
  };
}

/**
 * Deterministic FSRS-inspired Spaced Repetition interval updater
 */
export function scheduleSrsCard(card: SrsCard, rating: 'again' | 'good' | 'easy'): SrsCard {
  const now = Date.now();
  let intervalDays = card.intervalDays;
  let easeFactor = card.easeFactor;
  let reps = card.reps;

  if (rating === 'again') {
    reps = 0;
    intervalDays = 0;
    easeFactor = Math.max(1.3, easeFactor - 0.2);
  } else if (rating === 'good') {
    reps += 1;
    intervalDays =
      reps === 1
        ? 1
        : reps === 2
        ? 3
        : Math.max(intervalDays + 1, Math.round(intervalDays * easeFactor));
  } else {
    const nextReps = reps + 1;
    const goodDays =
      nextReps === 1
        ? 1
        : nextReps === 2
        ? 3
        : Math.max(intervalDays + 1, Math.round(intervalDays * easeFactor));
    reps = nextReps;
    easeFactor = Math.min(2.8, easeFactor + 0.15);
    intervalDays =
      reps === 1
        ? 3
        : Math.max(goodDays + 1, Math.round(intervalDays * easeFactor * 1.3));
  }

  return {
    ...card,
    reps,
    easeFactor: Number(easeFactor.toFixed(2)),
    intervalDays,
    dueAt: rating === 'again' ? now - 1000 : now + intervalDays * 24 * 60 * 60 * 1000,
  };
}

/** Pure non-mutating preview of exact next intervals (in days) for each SRS rating. */
export function previewSrsIntervals(card: SrsCard): Record<'again' | 'good' | 'easy', number> {
  return {
    again: scheduleSrsCard(card, 'again').intervalDays,
    good: scheduleSrsCard(card, 'good').intervalDays,
    easy: scheduleSrsCard(card, 'easy').intervalDays,
  };
}

export function roundIeltsBand(score: number): number {
  return Math.round(score * 2) / 2;
}

function pickPreferredVoice(lang: 'en-GB' | 'en-AU' | 'en-US'): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return undefined;
  return (
    voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(lang.toLowerCase())) ||
    voices.find((v) => v.lang.toLowerCase().startsWith('en-gb')) ||
    voices.find((v) => v.lang.toLowerCase().startsWith('en'))
  );
}

/**
 * Hardened SpeechSynthesis fallback: waits briefly for voiceschanged on iOS WKWebView
 * so cold tabs do not drop into missing/wrong-accent voices.
 */
export function speakText(text: string, lang: 'en-GB' | 'en-AU' | 'en-US' = 'en-GB', rate = 0.92): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve();
      return;
    }
    let started = false;
    const run = () => {
      if (started) return;
      started = true;
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = lang;
        utterance.rate = rate;
        const matched = pickPreferredVoice(lang);
        if (matched) utterance.voice = matched;
        utterance.onend = () => resolve();
        utterance.onerror = () => resolve();
        window.speechSynthesis.speak(utterance);
      } catch {
        resolve();
      }
    };

    if (window.speechSynthesis.getVoices().length > 0) {
      run();
      return;
    }
    const timer = window.setTimeout(run, 250);
    const onVoices = () => {
      window.clearTimeout(timer);
      window.speechSynthesis.removeEventListener('voiceschanged', onVoices);
      run();
    };
    window.speechSynthesis.addEventListener('voiceschanged', onVoices);
  });
}
