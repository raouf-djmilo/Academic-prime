// Deterministic Telegram Deep-Link Queue & Consumption Gate (Revision 23A)
// Reads start_param across ALL Telegram WebView/Desktop/Web injection points and ensures
// pending intents are NEVER dropped during AppSplash, async profile bootstrap, or lazy GamesHub mount.
import { getTelegramWebApp } from '../../services/tgServerless';
import { parseCourseStartParamClient } from '../../lib/courseUrlHelpers';

export type PendingDeepLinkKind = 'friend' | 'room' | 'friends' | 'arena' | 'course';

export interface PendingDeepLink {
  kind: PendingDeepLinkKind;
  value: string;
  key: string;
  raw: string;
  lessonIndex?: number;
  refUserId?: string;
}

export interface DeepLinkSources {
  initDataUnsafeStartParam?: string;
  initDataRaw?: string;
  search?: string;
  hash?: string;
}

function readParamFromQueryString(qs: string, names: string[]): string {
  if (!qs) return '';
  const clean = qs.replace(/^[?#]+/, '');
  if (!clean) return '';
  const params = new URLSearchParams(clean);
  for (const name of names) {
    const val = params.get(name);
    if (val && val.trim()) return val.trim();
  }
  return '';
}

/**
 * Extracts raw Telegram start_param from all known delivery surfaces:
 * 1) Telegram.WebApp.initDataUnsafe.start_param
 * 2) start_param inside Telegram.WebApp.initData
 * 3) window.location.search (?tgWebAppStartParam= / ?startapp=)
 * 4) window.location.hash (#tgWebAppStartParam= / #startapp= / nested inside #tgWebAppData=)
 */
export function extractRawStartParam(overrideSources?: DeepLinkSources): string {
  const tg = overrideSources ? undefined : getTelegramWebApp();
  const unsafeParam = (
    overrideSources?.initDataUnsafeStartParam ??
    tg?.initDataUnsafe?.start_param ??
    ''
  ).trim();
  if (unsafeParam) return unsafeParam;

  const initDataRaw = overrideSources?.initDataRaw ?? tg?.initData ?? '';
  const fromInitData = readParamFromQueryString(initDataRaw, ['start_param']);
  if (fromInitData) return fromInitData;

  const search =
    overrideSources?.search ?? (typeof window !== 'undefined' ? window.location.search : '');
  const fromSearch = readParamFromQueryString(search, ['tgWebAppStartParam', 'startapp']);
  if (fromSearch) return fromSearch;

  const hash =
    overrideSources?.hash ?? (typeof window !== 'undefined' ? window.location.hash : '');
  if (hash) {
    const fromHash = readParamFromQueryString(hash, ['tgWebAppStartParam', 'startapp']);
    if (fromHash) return fromHash;
    const nestedData = readParamFromQueryString(hash, ['tgWebAppData']);
    if (nestedData) {
      const fromNested = readParamFromQueryString(nestedData, ['start_param']);
      if (fromNested) return fromNested;
    }
  }

  return '';
}

export function parsePendingDeepLink(rawInput: string): PendingDeepLink | null {
  const raw = String(rawInput || '').trim();
  if (!raw) return null;

  if (/^friend_\d{3,15}$/i.test(raw)) {
    const userId = raw.replace(/^friend_/i, '');
    return {
      kind: 'friend',
      value: userId,
      key: `friend:${userId}`,
      raw,
    };
  }

  if (/^room_[A-Za-z0-9]{4,12}$/i.test(raw)) {
    const code = raw
      .replace(/^room_/i, '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    if (code.length >= 4) {
      return {
        kind: 'room',
        value: code,
        key: `room:${code}`,
        raw,
      };
    }
  }

  if (raw.toLowerCase() === 'friends') {
    return {
      kind: 'friends',
      value: 'friends',
      key: 'friends',
      raw,
    };
  }

  if (raw.toLowerCase() === 'arena') {
    return {
      kind: 'arena',
      value: 'arena',
      key: 'arena',
      raw,
    };
  }

  const courseIntent = parseCourseStartParamClient(raw);
  if (courseIntent) {
    return {
      kind: 'course',
      value: courseIntent.slug,
      lessonIndex: courseIntent.lessonIndex,
      refUserId: courseIntent.refUserId,
      key: courseIntent.lessonIndex
        ? `course:${courseIntent.slug}:l:${courseIntent.lessonIndex}`
        : `course:${courseIntent.slug}`,
      raw: courseIntent.raw,
    };
  }

  return null;
}

export function resolveInitialPendingDeepLink(overrideSources?: DeepLinkSources): PendingDeepLink | null {
  return parsePendingDeepLink(extractRawStartParam(overrideSources));
}

/**
 * Deterministic consumption law:
 *   Consume(I) <=> AuthReady && SplashDone && TargetMounted && !Consumed(I.key)
 */
export function canConsumeDeepLink(params: {
  intent: PendingDeepLink | null;
  authReady: boolean;
  splashDone: boolean;
  targetMounted: boolean;
  consumedKeys: ReadonlySet<string>;
}): boolean {
  const { intent, authReady, splashDone, targetMounted, consumedKeys } = params;
  if (!intent) return false;
  if (!authReady || !splashDone || !targetMounted) return false;
  return !consumedKeys.has(intent.key);
}
