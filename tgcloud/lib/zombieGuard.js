// Pure Anti-Zombie Room TTL Constants & Decision Helper (Revision 28 — zero SDK imports)
export const ZOMBIE_WAITING_TTL_MS = 3 * 60 * 1000; // 3 minutes without host heartbeat -> auto-close
export const ZOMBIE_PLAYING_TTL_MS = 15 * 60 * 1000; // 15 minutes idle playing -> auto-close
export const MAX_ROOM_SEATS = 2;
export const ROOM_CREATE_MAX_PER_MIN = 3;
export const ROOM_CREATE_COOLDOWN_MS = 4000;

/**
 * Pure 2-seat capacity guard for concurrent Join / Invite Accept checks.
 */
export function evaluateRoomCapacity({
  participantUserIds = [],
  joiningUserId,
  maxSeats = MAX_ROOM_SEATS,
}) {
  const uid = String(joiningUserId || '');
  const uniqueIds = Array.from(
    new Set((participantUserIds || []).map((x) => String(x || '')).filter(Boolean))
  );
  if (uid && uniqueIds.includes(uid)) {
    return { allow: true, isReentry: true, reason: null, count: uniqueIds.length };
  }
  if (uniqueIds.length >= Number(maxSeats || MAX_ROOM_SEATS)) {
    return { allow: false, isReentry: false, reason: 'ROOM_FULL', count: uniqueIds.length };
  }
  return { allow: true, isReentry: false, reason: null, count: uniqueIds.length };
}

/**
 * Pure sliding-window + short-cooldown anti-spam check for room creation.
 */
export function checkRoomCreateRateLimit({
  recentCount = 0,
  lastCreatedAt = 0,
  nowMs = Date.now(),
  maxPerMin = ROOM_CREATE_MAX_PER_MIN,
  cooldownMs = ROOM_CREATE_COOLDOWN_MS,
}) {
  const elapsed = lastCreatedAt > 0 ? nowMs - Number(lastCreatedAt) : Number.MAX_SAFE_INTEGER;
  if (elapsed < cooldownMs) {
    return {
      allowed: false,
      reason: 'ROOM_COOLDOWN',
      retryAfterSec: Math.max(1, Math.ceil((cooldownMs - elapsed) / 1000)),
    };
  }
  if (Number(recentCount || 0) >= maxPerMin) {
    return { allowed: false, reason: 'ROOM_RATE_LIMITED', retryAfterSec: 15 };
  }
  return { allowed: true, reason: null, retryAfterSec: 0 };
}

/**
 * Determines whether a room should be reaped as a zombie room.
 */
export function isZombieRoom({
  status,
  hostLastSeenAt = 0,
  roomCreatedAt = 0,
  roomUpdatedAt = 0,
  participantCount = 0,
  nowMs = Date.now(),
}) {
  if (status === 'closed' || status === 'expired' || status === 'finished') {
    return { zombie: false, reason: null };
  }
  if (Number(participantCount || 0) <= 0) {
    return { zombie: true, reason: 'zero_members' };
  }
  if (status === 'waiting') {
    const lastAlive = Math.max(
      Number(hostLastSeenAt || 0),
      Number(roomUpdatedAt || 0),
      Number(roomCreatedAt || 0)
    );
    if (lastAlive > 0 && nowMs - lastAlive > ZOMBIE_WAITING_TTL_MS) {
      return { zombie: true, reason: 'waiting_stale_3m' };
    }
  }
  if (status === 'active' || status === 'playing') {
    // Allow active long-running voice sessions to stay open while host heartbeat/activity is fresh
    const lastMove = Math.max(
      Number(hostLastSeenAt || 0),
      Number(roomUpdatedAt || 0),
      Number(roomCreatedAt || 0)
    );
    if (lastMove > 0 && nowMs - lastMove > ZOMBIE_PLAYING_TTL_MS) {
      return { zombie: true, reason: 'playing_stale_15m' };
    }
  }
  return { zombie: false, reason: null };
}

/**
 * Host Exit Kill rule: if the departing user is the host OR remaining members drop to 0,
 * the room MUST terminate immediately.
 */
export function shouldKillRoomOnExit({ isHost, remainingParticipants = 0 }) {
  if (Boolean(isHost)) return { kill: true, reason: 'host_exit' };
  if (Number(remainingParticipants || 0) <= 0) return { kill: true, reason: 'zero_members' };
  return { kill: false, reason: null };
}
