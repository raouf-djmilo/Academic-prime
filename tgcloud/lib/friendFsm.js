// Pure Friend Relationship Finite State Machine & Public Projection (Revision 23A)
// Zero external/SDK imports so it runs identically in tgcloud V8 isolate and Node test suites.

export const DECLINE_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24 hours

export function canonicalFriendPair(a, b) {
  const idA = Number(a);
  const idB = Number(b);
  const userId = Math.min(idA, idB);
  const friendId = Math.max(idA, idB);
  return { pairKey: `${userId}:${friendId}`, userId, friendId };
}

/**
 * Resolves the exact 6-state relationship FSM between viewer and target:
 *   'self' | 'friends' | 'pending_in' | 'pending_out' | 'declined_cooldown' | 'none'
 *
 * @param {{
 *   viewerId?: number | string,
 *   targetId?: number | string,
 *   isFriend?: boolean,
 *   incomingRow?: { requestId?: string, status?: string, createdAt?: number, respondedAt?: number | null } | null,
 *   outgoingRow?: { requestId?: string, status?: string, createdAt?: number, respondedAt?: number | null } | null,
 *   nowMs?: number
 * }} [params]
 */
export function resolveFriendRelationshipState({
  viewerId = 0,
  targetId = 0,
  isFriend = false,
  incomingRow = null,
  outgoingRow = null,
  nowMs = Date.now(),
} = {}) {
  const vId = Number(viewerId || 0);
  const tId = Number(targetId || 0);

  if (vId > 0 && tId > 0 && vId === tId) {
    return {
      relationship: 'self',
      requestId: null,
      cooldownUntil: null,
      canMaterializeFromCard: false,
    };
  }

  if (isFriend) {
    return {
      relationship: 'friends',
      requestId: null,
      cooldownUntil: null,
      canMaterializeFromCard: false,
    };
  }

  if (incomingRow && incomingRow.status === 'pending') {
    return {
      relationship: 'pending_in',
      requestId: String(incomingRow.requestId || ''),
      cooldownUntil: null,
      canMaterializeFromCard: false,
    };
  }

  if (outgoingRow && outgoingRow.status === 'pending') {
    return {
      relationship: 'pending_out',
      requestId: String(outgoingRow.requestId || ''),
      cooldownUntil: null,
      canMaterializeFromCard: false,
    };
  }

  if (incomingRow && incomingRow.status === 'declined') {
    const respondedAt = Number(incomingRow.respondedAt || incomingRow.createdAt || 0);
    const cooldownUntil = respondedAt + DECLINE_COOLDOWN_MS;
    if (respondedAt > 0 && nowMs < cooldownUntil) {
      return {
        relationship: 'declined_cooldown',
        requestId: String(incomingRow.requestId || ''),
        cooldownUntil,
        canMaterializeFromCard: false,
      };
    }
  }

  return {
    relationship: 'none',
    requestId: null,
    cooldownUntil: null,
    canMaterializeFromCard: true,
  };
}

/**
 * Strict Public Projection Only:
 * Returns ONLY public game & identity fields (never IELTS bands, timezone, reminders, or private meta).
 */
export function projectPublicPlayerProfile(userRow, gameProfileRow, presenceRow, computeRankFn) {
  const uid = Number(userRow?.telegramId || gameProfileRow?.userId || 0);
  const displayName = userRow
    ? [userRow.firstName, userRow.lastName].filter(Boolean).join(' ').trim() || 'Player'
    : `Player ${String(uid).slice(-4)}`;
  const arcadeXp = Math.max(0, Number(gameProfileRow?.arcadeXp || 0));
  const rankTier =
    gameProfileRow?.rankTier || (typeof computeRankFn === 'function' ? computeRankFn(arcadeXp) : 'Bronze');

  return {
    userId: String(uid),
    displayName,
    username: String(userRow?.username || ''),
    avatarUrl: String(userRow?.photoUrl || ''),
    rankTier,
    tokens: Math.max(0, Number(gameProfileRow?.tokens || 0)),
    arcadeXp,
    wins: Math.max(0, Number(gameProfileRow?.wins || 0)),
    losses: Math.max(0, Number(gameProfileRow?.losses || 0)),
    bestWinStreak: Math.max(0, Number(gameProfileRow?.bestWinStreak || 0)),
    estimatedBand: Number.isFinite(Number(gameProfileRow?.estimatedBand))
      ? Number(gameProfileRow.estimatedBand)
      : 5.0,
    memberSince: Math.max(0, Number(userRow?.createdAt || 0)),
    isOnline: Boolean(presenceRow?.isOnline),
    presenceStatus:
      presenceRow?.presenceStatus ||
      (presenceRow?.inRoomCode ? 'in_room' : presenceRow?.isOnline ? 'online' : 'offline'),
    inRoomCode: presenceRow?.inRoomCode || null,
  };
}
