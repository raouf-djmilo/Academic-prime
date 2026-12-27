// 4-State Adaptive Presence Engine (Revision 24) — Pure TypeScript, zero React JSX.
// - Native Telegram WebApp events (`activated` / `deactivated`)
// - Browser `visibilitychange` + `pagehide` + `beforeunload` with instant keepalive leave
// - Adaptive heartbeat: 4s inside lobby/match, 10s outside rooms
import { callServerlessEndpoint, getTelegramWebApp } from '../../services/tgServerless';
import type { PresenceStatus } from './types';

export const PRESENCE_HEARTBEAT_MS = 14_000; // Outside rooms (server TTL 24s)
export const PRESENCE_HEARTBEAT_LOBBY_MS = 5_500; // Inside lobby/match (server TTL 10s)
export const PRESENCE_JITTER_MS = 2_000;
export const PRESENCE_TTL_ROOM_MS = 10_000;
export const PRESENCE_TTL_AWAY_MS = 25_000;
export const PRESENCE_TTL_MS = 24_000;

export function isUserOnline(lastSeenAt: number, nowMs: number = Date.now()): boolean {
  if (!Number.isFinite(lastSeenAt) || lastSeenAt <= 0) return false;
  const ageMs = nowMs - lastSeenAt;
  return ageMs >= -PRESENCE_JITTER_MS && ageMs <= PRESENCE_TTL_MS;
}

export function resolveClientPresenceStatus(params: {
  presenceStatus?: PresenceStatus;
  isOnline?: boolean;
  inRoomCode?: string | null;
}): PresenceStatus {
  if (params.presenceStatus) return params.presenceStatus;
  if (params.inRoomCode && params.isOnline) return 'in_room';
  if (params.isOnline) return 'online';
  return 'offline';
}

export function sendPresenceHeartbeat(
  inRoomCode?: string | null,
  state: 'online' | 'away' | 'offline' = 'online'
): Promise<void> {
  return callServerlessEndpoint('presenceHeartbeat', {
    inRoomCode: state === 'offline' ? null : inRoomCode || null,
    state,
  })
    .then(() => {})
    .catch(() => {});
}

/**
 * Best-effort instant offline signal when closing/leaving the Mini App.
 * Uses tgcloud endpoint call AND a non-blocking keepalive fetch for /api/presenceLeave
 * when inside a live Telegram WebView with initData.
 */
export function sendPresenceLeave(): void {
  const tg = getTelegramWebApp();
  try {
    if (tg?.initData && typeof fetch === 'function') {
      fetch('/api/presenceLeave', {
        method: 'POST',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          'X-Telegram-Init-Data': tg.initData,
        },
        body: '{}',
      }).catch(() => {});
    }
  } catch {
    // Graceful no-op
  }
  callServerlessEndpoint('presenceLeave', {}).catch(() => {});
}

/**
 * Starts an adaptive lifecycle-aware presence loop:
 * - `activated` / `visible` -> state='online' immediately
 * - `deactivated` / `hidden` -> state='away' immediately (keeps 25s grace window)
 * - `pagehide` / `beforeunload` -> state='offline' immediately via keepalive/beacon
 * - Adaptive interval: 4s when inside a room/lobby, 10s in general tabs
 */
export function startPresenceLoop(getActiveRoomCode?: () => string | null): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  let timerId: number | null = null;
  let currentIntervalMs = 0;
  let isActive = document.visibilityState === 'visible';
  let left = false;

  const stopTimer = () => {
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
      currentIntervalMs = 0;
    }
  };

  const ensureAdaptiveTimer = () => {
    if (!isActive) {
      stopTimer();
      return;
    }
    const inRoom = Boolean(getActiveRoomCode?.());
    const desiredMs = inRoom ? PRESENCE_HEARTBEAT_LOBBY_MS : PRESENCE_HEARTBEAT_MS;
    if (timerId !== null && currentIntervalMs === desiredMs) return;
    stopTimer();
    currentIntervalMs = desiredMs;
    timerId = window.setInterval(() => {
      if (!isActive) return;
      const roomCode = getActiveRoomCode?.() || null;
      sendPresenceHeartbeat(roomCode, 'online');
      ensureAdaptiveTimer();
    }, desiredMs);
  };

  const markOnline = () => {
    left = false;
    isActive = true;
    sendPresenceHeartbeat(getActiveRoomCode?.() || null, 'online');
    ensureAdaptiveTimer();
  };

  const markAway = () => {
    if (left) return;
    isActive = false;
    stopTimer();
    sendPresenceHeartbeat(getActiveRoomCode?.() || null, 'away');
  };

  const markOffline = () => {
    if (left) return;
    left = true;
    isActive = false;
    stopTimer();
    sendPresenceLeave();
  };

  const handleVisibility = () => {
    if (document.visibilityState === 'visible') markOnline();
    else markAway();
  };

  const tg = getTelegramWebApp();
  if (isActive) markOnline();
  else markAway();

  document.addEventListener('visibilitychange', handleVisibility);
  window.addEventListener('pagehide', markOffline);
  window.addEventListener('beforeunload', markOffline);
  try {
    tg?.onEvent?.('activated', markOnline);
    tg?.onEvent?.('deactivated', markAway);
  } catch {
    // Unsupported older client
  }

  return () => {
    stopTimer();
    document.removeEventListener('visibilitychange', handleVisibility);
    window.removeEventListener('pagehide', markOffline);
    window.removeEventListener('beforeunload', markOffline);
    try {
      tg?.offEvent?.('activated', markOnline);
      tg?.offEvent?.('deactivated', markAway);
    } catch {
      // Ignore cleanup error
    }
  };
}
