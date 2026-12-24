// Presence TTL Engine (Revision 19B) — Pure TypeScript, zero React JSX.
// Implements: TTL = 2.5 * T_hb + delta_jitter (8s * 2.5 + 2s = 22s).
// Pauses immediately when document.visibilityState !== 'visible'.
import { callServerlessEndpoint } from '../../services/tgServerless';

export const PRESENCE_HEARTBEAT_MS = 8_000;
export const PRESENCE_JITTER_MS = 2_000;
export const PRESENCE_TTL_MS = 2.5 * PRESENCE_HEARTBEAT_MS + PRESENCE_JITTER_MS; // 22_000 ms

export function isUserOnline(lastSeenAt: number, nowMs: number = Date.now()): boolean {
  if (!Number.isFinite(lastSeenAt) || lastSeenAt <= 0) return false;
  const ageMs = nowMs - lastSeenAt;
  return ageMs >= -PRESENCE_JITTER_MS && ageMs <= PRESENCE_TTL_MS;
}

export function sendPresenceHeartbeat(inRoomCode?: string | null): Promise<void> {
  return callServerlessEndpoint('presenceHeartbeat', {
    inRoomCode: inRoomCode || null,
  })
    .then(() => {})
    .catch(() => {});
}

/**
 * Starts a visibility-aware heartbeat loop.
 * Sends immediately while visible, repeats every T_hb (8s), and halts on hidden/background.
 */
export function startPresenceLoop(getActiveRoomCode?: () => string | null): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  let timerId: number | null = null;

  const stopTimer = () => {
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
  };

  const tick = () => {
    if (document.visibilityState === 'visible') {
      sendPresenceHeartbeat(getActiveRoomCode?.() || null);
    }
  };

  const syncVisibility = () => {
    if (document.visibilityState === 'visible') {
      tick();
      if (timerId === null) {
        timerId = window.setInterval(tick, PRESENCE_HEARTBEAT_MS);
      }
    } else {
      stopTimer();
    }
  };

  syncVisibility();
  document.addEventListener('visibilitychange', syncVisibility);

  return () => {
    stopTimer();
    document.removeEventListener('visibilitychange', syncVisibility);
  };
}
