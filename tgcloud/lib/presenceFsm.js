// Pure 4-State Mini App Presence FSM & Lobby Safety Guards (Revision 24)
// Zero SDK imports so it runs identically in tgcloud V8 isolate and Node unit tests.

export const PRESENCE_HB_DEFAULT_MS = 10_000; // 10s outside rooms (battery friendly)
export const PRESENCE_HB_LOBBY_MS = 4_000; // 4s inside lobby/match (real-time sync)
export const PRESENCE_JITTER_MS = 2_000;

export const PRESENCE_TTL_ROOM_MS = 10_000; // 10s inside rooms
export const PRESENCE_TTL_AWAY_MS = 25_000; // 25s grace when minimized/backgrounded
export const PRESENCE_TTL_DEFAULT_MS = 24_000; // 24s in general lists

export const AUTO_UNREADY_GRACE_MS = 8_000; // 8s away/offline un-readies guest
export const HOST_DISCONNECTED_MS = 45_000; // 45s host offline warns guest

/**
 * Normalizes raw client presence state to strict enum: 'online' | 'away' | 'offline'.
 */
export function normalizeRawPresenceState(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'away' || s === 'offline') return s;
  return 'online';
}

/**
 * Server-clock-only 4-state presence equation:
 *   offline  if rawState === 'offline' OR delta > ttl (10s in room, 24s outside)
 *   away     if rawState === 'away'    AND delta <= 25s
 *   in_room  if inRoomCode != null     AND delta <= 10s
 *   online   otherwise
 *
 * @param {{
 *   rawState?: string,
 *   lastSeenAt?: number,
 *   inRoomCode?: string | null,
 *   serverNowMs?: number
 * }} [params]
 */
export function resolvePresenceStatus({
  rawState = 'online',
  lastSeenAt = 0,
  inRoomCode = null,
  serverNowMs = Date.now(),
} = {}) {
  const ts = Number(lastSeenAt || 0);
  if (!Number.isFinite(ts) || ts <= 0) return 'offline';

  const normalized = normalizeRawPresenceState(rawState);
  if (normalized === 'offline') return 'offline';

  const delta = Math.max(0, serverNowMs - ts);
  const hasRoom = Boolean(inRoomCode && String(inRoomCode).trim());

  if (normalized === 'away') {
    return delta <= PRESENCE_TTL_AWAY_MS ? 'away' : 'offline';
  }

  const effectiveTtl = hasRoom ? PRESENCE_TTL_ROOM_MS : PRESENCE_TTL_DEFAULT_MS;
  if (delta > effectiveTtl) return 'offline';

  if (hasRoom) return 'in_room';
  return 'online';
}

/**
 * Auto-Unready Guard:
 * If a Ready guest has been away or offline for > 8s, revert them to Not Ready
 * so the Host cannot start a match against an absent player.
 */
export function shouldAutoUnreadyGuest({
  role = 'guest',
  participantStatus = 'joined',
  presenceState = 'online',
  lastSeenAt = 0,
  serverNowMs = Date.now(),
} = {}) {
  if (role === 'host') return false;
  if (participantStatus !== 'ready') return false;
  const normalized = normalizeRawPresenceState(presenceState);
  const ts = Number(lastSeenAt || 0);
  if (ts <= 0) return true;
  const delta = Math.max(0, serverNowMs - ts);
  if (normalized === 'offline') return true;
  if (normalized === 'away' && delta > AUTO_UNREADY_GRACE_MS) return true;
  if (delta > PRESENCE_TTL_ROOM_MS + AUTO_UNREADY_GRACE_MS) return true;
  return false;
}

/**
 * Host Abandon Guard:
 * Flags when the room host has been offline for > 45s in a waiting lobby.
 */
export function isHostDisconnected({
  roomStatus = 'waiting',
  presenceState = 'online',
  lastSeenAt = 0,
  serverNowMs = Date.now(),
} = {}) {
  if (roomStatus !== 'waiting') return false;
  const ts = Number(lastSeenAt || 0);
  if (ts <= 0) return false; // Never treat brand-new host without first heartbeat as disconnected
  const normalized = normalizeRawPresenceState(presenceState);
  const delta = Math.max(0, serverNowMs - ts);
  if (normalized === 'offline' && delta >= HOST_DISCONNECTED_MS) return true;
  return delta > HOST_DISCONNECTED_MS;
}
