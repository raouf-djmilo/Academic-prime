// Pure Anti-Zombie Room TTL Constants & Decision Helper (Revision 28 — zero SDK imports)
export const ZOMBIE_WAITING_TTL_MS = 3 * 60 * 1000; // 3 minutes without host heartbeat -> auto-close
export const ZOMBIE_PLAYING_TTL_MS = 15 * 60 * 1000; // 15 minutes idle playing -> auto-close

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
    const lastMove = Math.max(Number(roomUpdatedAt || 0), Number(roomCreatedAt || 0));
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
