// Dedicated Friend Request System (Revision 20C)
// Strictly separated from game_invites / room session invitations.
// - Friend Requests establish the permanent social graph (user_friends).
// - Match/Room Invites invite players into a temporary game room (game_invites).
import { api, cache, db } from 'sdk';
import { and, desc, eq, or } from 'sdk/db';
import { requireAuthUser } from './profileSync.js';
import { BOT_USERNAME, buildWebAppUrl, escapeHtml } from './botUx.js';
import { resolveCardRendererEnv } from './cardConfig.js';
import { normalizeCardSlots, pickPaletteTheme } from './cardThemes.js';
import { resolveDisplayBand } from './displayBand.js';
import { buildExternalCardImageUrl } from './inviteCards.js';
import { sendGuardedBotDm } from './notificationRouter.js';
import { friendRequests, gameProfiles, userFriends, users } from '../schema.js';
import { computeRankTier } from './gameUtils.js';
import { getPresenceMap } from './gamePresence.js';
import {
  canonicalFriendPair,
  DECLINE_COOLDOWN_MS,
  projectPublicPlayerProfile,
  resolveFriendRelationshipState,
} from './friendFsm.js';
import {
  FRIEND_SEARCH_MAX_RESULTS,
  FRIEND_SEARCH_MIN_LEN,
  FRIEND_SEARCH_RATE_LIMIT_PER_MIN,
  isValidTelegramUsername,
  normalizeSearchQuery,
  rankFriendSearchResults,
} from './friendSearch.js';

function canonicalPair(a, b) {
  return canonicalFriendPair(a, b);
}

function makeRequestId() {
  return `fr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

async function hydrateFriendUser(uid) {
  const u = await db.select().from(users).where(eq(users.telegramId, Number(uid))).get();
  const gp = await db.select().from(gameProfiles).where(eq(gameProfiles.userId, Number(uid))).get();
  const arcadeXp = Number(gp?.arcadeXp || 0);
  const displayName = u
    ? [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || 'Player'
    : `Player ${String(uid).slice(-4)}`;
  return {
    userId: String(uid),
    displayName,
    username: u?.username || '',
    avatarUrl: u?.photoUrl || '',
    arcadeXp,
    band: resolveDisplayBand(u, gp),
    tokens: Number(gp?.tokens || 0),
    rankTier: gp?.rankTier || computeRankTier(arcadeXp),
    profileCardTheme: gp?.profileCardTheme || 'frost_glass',
    avatarFrame: gp?.avatarFrame || 'clean_ring',
    cardSlots: normalizeCardSlots(gp?.cardSlotsJson, gp?.profileCardTheme || 'frost_glass'),
  };
}

async function getRuntimeEnv(ctx) {
  return resolveCardRendererEnv(ctx);
}

async function notifyFriendRequestDm(targetUserId, fromName, requestId = '', peerMeta = {}, env = {}) {
  const rank = peerMeta.rankTier || 'Bronze';
  const usernameLine = peerMeta.username ? ` (@${escapeHtml(peerMeta.username)})` : '';
  const caption = [
    `<b>Friend Request · Premium Academic</b>`,
    '',
    `<b>${escapeHtml(fromName)}</b>${usernameLine} wants to connect with you.`,
    `Rank: <b>${escapeHtml(rank)}</b> · ${Number(peerMeta.tokens || 0)} Coins`,
    '',
    'Accept or decline right here, or open the Friends tab.',
  ].join('\n');

  const actionRow = requestId
    ? [
        { text: 'Accept', callback_data: `fr_accept:${requestId}` },
        { text: 'Decline', callback_data: `fr_decline:${requestId}` },
      ]
    : [];
  const replyMarkup = {
    inline_keyboard: [
      ...(actionRow.length ? [actionRow] : []),
      [{ text: 'View Profile & Friends', web_app: { url: buildWebAppUrl('friends') } }],
    ],
  };

  const frTheme = peerMeta.profileCardTheme || 'frost_glass';
  const frSlots = peerMeta.cardSlots
    ? normalizeCardSlots(peerMeta.cardSlots, frTheme)
    : normalizeCardSlots({}, frTheme);
  const cardUrl = buildExternalCardImageUrl(
    'friend',
    {
      fromName,
      username: peerMeta.username || '',
      rankTier: rank,
      tokens: peerMeta.tokens || 0,
      xp: Number(peerMeta.arcadeXp || 0),
      band: peerMeta.band,
      avatarUrl: peerMeta.avatarUrl || '',
      userSeed: peerMeta.userId || fromName,
      theme: pickPaletteTheme(frSlots, frTheme),
      frame: peerMeta.avatarFrame || 'clean_ring',
      deco: frSlots.avatarDeco,
      np: frSlots.nameplate,
      crown: frSlots.cardCrown,
      bg: frSlots.backdrop,
      v: '306',
    },
    env
  );
  const dmRes = await sendGuardedBotDm({
    targetUserId,
    actorUserId: peerMeta.userId || 0,
    eventType: 'friend_requests',
    cardUrl,
    caption,
    replyMarkup,
    forceWhenOfflineLegacy: true,
  });
  return Boolean(dmRes.sent);
}

async function acceptMutualFriendship(idA, idB, now) {
  const { pairKey, userId, friendId } = canonicalPair(idA, idB);
  await db
    .insert(userFriends)
    .values({
      pairKey,
      userId,
      friendId,
      source: 'friend_request',
      matchesPlayed: 0,
      lastPlayedAt: 0,
      createdAt: now,
    })
    .onConflictDoNothing({ target: userFriends.pairKey })
    .run();
}

export async function listFriendRequestsForUser(userId) {
  const incomingRows = await db
    .select()
    .from(friendRequests)
    .where(and(eq(friendRequests.toUserId, Number(userId)), eq(friendRequests.status, 'pending')))
    .orderBy(desc(friendRequests.createdAt))
    .all();

  const outgoingRows = await db
    .select()
    .from(friendRequests)
    .where(and(eq(friendRequests.fromUserId, Number(userId)), eq(friendRequests.status, 'pending')))
    .orderBy(desc(friendRequests.createdAt))
    .all();

  const incoming = [];
  for (const r of incomingRows || []) {
    const peer = await hydrateFriendUser(r.fromUserId);
    incoming.push({
      requestId: r.requestId,
      direction: 'incoming',
      status: r.status,
      createdAt: Number(r.createdAt),
      peer,
    });
  }

  const outgoing = [];
  for (const r of outgoingRows || []) {
    const peer = await hydrateFriendUser(r.toUserId);
    outgoing.push({
      requestId: r.requestId,
      direction: 'outgoing',
      status: r.status,
      createdAt: Number(r.createdAt),
      peer,
    });
  }

  return { incoming, outgoing };
}

export async function handleSendFriendRequest(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  let target = null;

  if (payload.targetUserId) {
    const tid = Number(payload.targetUserId);
    if (Number.isFinite(tid) && tid > 0) {
      target = await db.select().from(users).where(eq(users.telegramId, tid)).get();
    }
  } else {
    const clean = String(payload.username || '').trim().replace(/^@+/, '').toLowerCase();
    if (clean.length < 3) {
      return { ok: false, error: 'Enter a valid Telegram @username.' };
    }
    const allUsers = await db.select().from(users).all();
    target = (allUsers || []).find((u) => String(u.username || '').toLowerCase() === clean) || null;
    if (!target) {
      return {
        ok: false,
        notFound: true,
        error: `@${clean} has not opened Premium Academic yet. Share your Friend Card on Telegram.`,
      };
    }
  }

  if (!target) {
    return { ok: false, notFound: true, error: 'Player not found yet.' };
  }
  const targetId = Number(target.telegramId);
  if (targetId === auth.telegramId) {
    return { ok: false, error: 'You cannot send a friend request to yourself.' };
  }

  // Already friends?
  const { pairKey } = canonicalPair(auth.telegramId, targetId);
  const existingFriend = await db
    .select()
    .from(userFriends)
    .where(eq(userFriends.pairKey, pairKey))
    .get();
  if (existingFriend) {
    return { ok: true, alreadyFriends: true, message: 'You are already friends.' };
  }

  // Did the other player already send US a pending friend request? Auto-accept!
  const reversePending = await db
    .select()
    .from(friendRequests)
    .where(
      and(
        eq(friendRequests.fromUserId, targetId),
        eq(friendRequests.toUserId, auth.telegramId),
        eq(friendRequests.status, 'pending')
      )
    )
    .get();

  if (reversePending) {
    await db
      .update(friendRequests)
      .set({ status: 'accepted', respondedAt: now })
      .where(eq(friendRequests.requestId, reversePending.requestId))
      .run();
    await acceptMutualFriendship(auth.telegramId, targetId, now);
    const peer = await hydrateFriendUser(targetId);
    return {
      ok: true,
      autoAccepted: true,
      message: `You and ${peer.displayName} are now friends.`,
      peer,
    };
  }

  // Existing outgoing request?
  const existingReq = await db
    .select()
    .from(friendRequests)
    .where(and(eq(friendRequests.fromUserId, auth.telegramId), eq(friendRequests.toUserId, targetId)))
    .get();

  if (existingReq) {
    if (existingReq.status === 'pending') {
      const peer = await hydrateFriendUser(targetId);
      return {
        ok: true,
        alreadySent: true,
        message: `Friend request already pending for ${peer.displayName}.`,
        peer,
      };
    }
    // Re-open previously declined request
    await db
      .update(friendRequests)
      .set({ status: 'pending', createdAt: now, respondedAt: null })
      .where(eq(friendRequests.requestId, existingReq.requestId))
      .run();
    const dmSent = await notifyFriendRequestDm(
      targetId,
      auth.firstName,
      existingReq.requestId,
      await hydrateFriendUser(auth.telegramId),
      await getRuntimeEnv(ctx)
    );
    const peer = await hydrateFriendUser(targetId);
    return {
      ok: true,
      requestId: existingReq.requestId,
      status: 'pending',
      dmSent,
      peer,
      message: `Friend request sent to ${peer.displayName}.`,
    };
  }

  const requestId = makeRequestId();
  await db
    .insert(friendRequests)
    .values({
      requestId,
      fromUserId: auth.telegramId,
      toUserId: targetId,
      status: 'pending',
      createdAt: now,
      respondedAt: null,
    })
    .run();

  const dmSent = await notifyFriendRequestDm(
    targetId,
    auth.firstName,
    requestId,
    await hydrateFriendUser(auth.telegramId),
    await getRuntimeEnv(ctx)
  );
  const peer = await hydrateFriendUser(targetId);

  return {
    ok: true,
    requestId,
    status: 'pending',
    dmSent,
    peer,
    message: `Friend request sent to ${peer.displayName}.`,
  };
}

export async function handleRespondFriendRequest(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  const requestId = String(payload.requestId || '').trim();
  const action = payload.action === 'accept' ? 'accept' : 'decline';

  const reqRow = await db
    .select()
    .from(friendRequests)
    .where(eq(friendRequests.requestId, requestId))
    .get();

  if (!reqRow || Number(reqRow.toUserId) !== auth.telegramId) {
    return { ok: false, error: 'Friend request not found.' };
  }
  if (reqRow.status !== 'pending') {
    return { ok: false, error: 'This friend request was already handled.' };
  }

  const nextStatus = action === 'accept' ? 'accepted' : 'declined';
  await db
    .update(friendRequests)
    .set({ status: nextStatus, respondedAt: now })
    .where(and(eq(friendRequests.requestId, requestId), eq(friendRequests.status, 'pending')))
    .run();

  // Also clear any mirror pending request between the pair
  if (action === 'accept') {
    await db
      .update(friendRequests)
      .set({ status: 'accepted', respondedAt: now })
      .where(
        and(
          or(
            and(eq(friendRequests.fromUserId, reqRow.fromUserId), eq(friendRequests.toUserId, reqRow.toUserId)),
            and(eq(friendRequests.fromUserId, reqRow.toUserId), eq(friendRequests.toUserId, reqRow.fromUserId))
          ),
          eq(friendRequests.status, 'pending')
        )
      )
      .run();
    await acceptMutualFriendship(reqRow.fromUserId, reqRow.toUserId, now);
    const peer = await hydrateFriendUser(reqRow.fromUserId);
    try {
      await api.sendMessage({
        chat_id: Number(reqRow.fromUserId),
        text: `<b>${escapeHtml(auth.firstName)}</b> accepted your Friend Request. You can now challenge each other anytime.`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[{ text: 'Open Friends', web_app: { url: buildWebAppUrl('friends') } }]],
        },
      });
    } catch {
      // graceful no-op
    }
    return { ok: true, status: 'accepted', relationship: 'friends', peer };
  }

  return {
    ok: true,
    status: 'declined',
    relationship: 'declined_cooldown',
    cooldownUntil: now + DECLINE_COOLDOWN_MS,
  };
}

/**
 * Revision 23A — Public Friend Profile Inspection + Atomic Idempotent Lazy Materialization.
 * Strictly returns ONLY public projection fields (zero private learning or account data).
 */
export async function handleInspectFriendProfile(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  const targetId = Number(payload.targetUserId || 0);
  const fromInviteCard = Boolean(payload.fromInviteCard);

  if (!Number.isFinite(targetId) || targetId <= 0) {
    return { ok: false, error: 'Invalid player ID.' };
  }

  const targetUser = await db.select().from(users).where(eq(users.telegramId, targetId)).get();
  if (!targetUser) {
    return { ok: false, notFound: true, error: 'Player profile not found.' };
  }

  const targetProfile = await db
    .select()
    .from(gameProfiles)
    .where(eq(gameProfiles.userId, targetId))
    .get();
  const presenceMap = await getPresenceMap([targetId], now);
  const presence = presenceMap.get(targetId) || null;

  const { pairKey } = canonicalPair(auth.telegramId, targetId);
  const friendRow =
    auth.telegramId === targetId
      ? null
      : await db.select().from(userFriends).where(eq(userFriends.pairKey, pairKey)).get();

  const incomingRow =
    auth.telegramId === targetId
      ? null
      : await db
          .select()
          .from(friendRequests)
          .where(and(eq(friendRequests.fromUserId, targetId), eq(friendRequests.toUserId, auth.telegramId)))
          .get();

  const outgoingRow =
    auth.telegramId === targetId
      ? null
      : await db
          .select()
          .from(friendRequests)
          .where(and(eq(friendRequests.fromUserId, auth.telegramId), eq(friendRequests.toUserId, targetId)))
          .get();

  const fsm = resolveFriendRelationshipState({
    viewerId: auth.telegramId,
    targetId,
    isFriend: Boolean(friendRow),
    incomingRow,
    outgoingRow,
    nowMs: now,
  });

  let relationship = fsm.relationship;
  let requestId = fsm.requestId;
  let cooldownUntil = fsm.cooldownUntil;
  let materialized = false;

  // Lazy Request Materialization when opened from a shared Profile Card:
  // Creates a single idempotent pending incoming request (from card owner -> viewer)
  // so it persists in Pending Requests even if the viewer closes the modal before deciding.
  if (fromInviteCard && fsm.canMaterializeFromCard) {
    if (incomingRow) {
      await db
        .update(friendRequests)
        .set({ status: 'pending', createdAt: now, respondedAt: null })
        .where(eq(friendRequests.requestId, incomingRow.requestId))
        .run();
      requestId = incomingRow.requestId;
    } else {
      const nextReqId = makeRequestId();
      await db
        .insert(friendRequests)
        .values({
          requestId: nextReqId,
          fromUserId: targetId,
          toUserId: auth.telegramId,
          status: 'pending',
          createdAt: now,
          respondedAt: null,
        })
        .onConflictDoNothing()
        .run();
      const persisted = await db
        .select()
        .from(friendRequests)
        .where(and(eq(friendRequests.fromUserId, targetId), eq(friendRequests.toUserId, auth.telegramId)))
        .get();
      requestId = persisted?.requestId || nextReqId;
    }
    relationship = 'pending_in';
    cooldownUntil = null;
    materialized = true;
  }

  const projected = projectPublicPlayerProfile(targetUser, targetProfile, presence, computeRankTier);
  const profileCardTheme = targetProfile?.profileCardTheme || 'frost_glass';

  return {
    ok: true,
    profile: {
      ...projected,
      profileCardTheme,
      avatarFrame: targetProfile?.avatarFrame || 'clean_ring',
      cardSlots: normalizeCardSlots(targetProfile?.cardSlotsJson, profileCardTheme),
      relationship,
      requestId,
      cooldownUntil,
      materialized,
    },
  };
}

export async function handleCancelFriendRequest(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const requestId = String(payload.requestId || '').trim();
  if (!requestId) {
    return { ok: false, error: 'Missing request ID.' };
  }

  const reqRow = await db
    .select()
    .from(friendRequests)
    .where(eq(friendRequests.requestId, requestId))
    .get();

  if (!reqRow || Number(reqRow.fromUserId) !== auth.telegramId) {
    return { ok: false, error: 'Friend request not found.' };
  }
  if (reqRow.status !== 'pending') {
    return { ok: false, error: 'This friend request is no longer pending.' };
  }

  await db
    .delete(friendRequests)
    .where(and(eq(friendRequests.requestId, requestId), eq(friendRequests.fromUserId, auth.telegramId)))
    .run();

  return { ok: true, status: 'cancelled', relationship: 'none' };
}

export async function handleRemoveFriend(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const targetId = Number(payload.targetUserId || 0);
  if (!Number.isFinite(targetId) || targetId <= 0 || targetId === auth.telegramId) {
    return { ok: false, error: 'Invalid friend ID.' };
  }

  const { pairKey } = canonicalPair(auth.telegramId, targetId);
  await db.delete(userFriends).where(eq(userFriends.pairKey, pairKey)).run();
  return { ok: true, status: 'removed', relationship: 'none' };
}

/**
 * Revision 23B — Rate-Limited Hybrid @username Search (20 req/min, Public Projection Only).
 * Returns top 8 ranked registered users, or `{ status: 'external_telegram_user' }` for valid
 * Telegram usernames not yet registered on Premium Academic.
 */
export async function handleSearchGameFriends(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  const q = normalizeSearchQuery(payload.query || payload.username || '');

  if (q.length < FRIEND_SEARCH_MIN_LEN) {
    return { ok: true, status: 'too_short', query: q, results: [] };
  }

  // Sliding 60s rate limit: max 20 search queries/min per user (prevents user scraping)
  const rlKey = `rl:fsearch:${auth.telegramId}`;
  const reqCount = await cache.incr(rlKey, 1, { ttl: 60 }).catch(() => 1);
  if (Number(reqCount) > FRIEND_SEARCH_RATE_LIMIT_PER_MIN) {
    return {
      ok: false,
      rateLimited: true,
      query: q,
      results: [],
      error: 'Too many searches. Please wait a minute.',
    };
  }

  const allUsers = await db.select().from(users).all();
  const candidatesRaw = (allUsers || []).filter((u) => Number(u.telegramId) !== auth.telegramId);
  const preRanked = rankFriendSearchResults(
    candidatesRaw.map((u) => ({
      telegramId: Number(u.telegramId),
      firstName: u.firstName,
      lastName: u.lastName,
      username: u.username || '',
      photoUrl: u.photoUrl || '',
      createdAt: Number(u.createdAt || 0),
      lastSeenAt: Number(u.lastSeenAt || 0),
      displayName: [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || 'Player',
    })),
    q,
    now,
    FRIEND_SEARCH_MAX_RESULTS
  );

  if (preRanked.length === 0) {
    if (isValidTelegramUsername(q)) {
      return {
        ok: true,
        status: 'external_telegram_user',
        query: q,
        results: [],
      };
    }
    return { ok: true, status: 'no_results', query: q, results: [] };
  }

  const ids = preRanked.map((c) => c.telegramId);
  const presenceMap = await getPresenceMap(ids, now);

  const myFriends = await db
    .select()
    .from(userFriends)
    .where(or(eq(userFriends.userId, auth.telegramId), eq(userFriends.friendId, auth.telegramId)))
    .all();
  const friendSet = new Set(
    (myFriends || []).map((e) =>
      Number(e.userId) === auth.telegramId ? Number(e.friendId) : Number(e.userId)
    )
  );

  const incomingRows = await db
    .select()
    .from(friendRequests)
    .where(eq(friendRequests.toUserId, auth.telegramId))
    .all();
  const incomingByFrom = new Map((incomingRows || []).map((r) => [Number(r.fromUserId), r]));

  const outgoingRows = await db
    .select()
    .from(friendRequests)
    .where(eq(friendRequests.fromUserId, auth.telegramId))
    .all();
  const outgoingByTo = new Map((outgoingRows || []).map((r) => [Number(r.toUserId), r]));

  const results = [];
  for (const cand of preRanked) {
    const gp = await db
      .select()
      .from(gameProfiles)
      .where(eq(gameProfiles.userId, cand.telegramId))
      .get();
    const presence = presenceMap.get(cand.telegramId) || null;
    const fsm = resolveFriendRelationshipState({
      viewerId: auth.telegramId,
      targetId: cand.telegramId,
      isFriend: friendSet.has(cand.telegramId),
      incomingRow: incomingByFrom.get(cand.telegramId) || null,
      outgoingRow: outgoingByTo.get(cand.telegramId) || null,
      nowMs: now,
    });
    const projected = projectPublicPlayerProfile(cand, gp, presence, computeRankTier);
    results.push({
      ...projected,
      relationship: fsm.relationship,
      requestId: fsm.requestId,
      score: cand.score,
    });
  }

  return {
    ok: true,
    status: 'found',
    query: q,
    results,
  };
}

export async function handleFriendRequestCallback(requestId, action, fromUser) {
  const userId = Number(fromUser?.id || 0);
  const reqRow = await db
    .select()
    .from(friendRequests)
    .where(eq(friendRequests.requestId, requestId))
    .get();
  if (!reqRow || (userId && Number(reqRow.toUserId) !== userId)) {
    return { ok: false, reason: 'not_found' };
  }
  if (reqRow.status !== 'pending') {
    return { ok: false, reason: 'already_handled', status: reqRow.status };
  }

  const now = Date.now();
  const nextStatus = action === 'accept' ? 'accepted' : 'declined';
  await db
    .update(friendRequests)
    .set({ status: nextStatus, respondedAt: now })
    .where(and(eq(friendRequests.requestId, requestId), eq(friendRequests.status, 'pending')))
    .run();

  const peer = await hydrateFriendUser(reqRow.fromUserId);
  if (action === 'accept') {
    await acceptMutualFriendship(reqRow.fromUserId, reqRow.toUserId, now);
    try {
      await api.sendMessage({
        chat_id: Number(reqRow.fromUserId),
        text: `<b>${escapeHtml(fromUser?.first_name || 'Your friend')}</b> accepted your Friend Request. You can challenge each other anytime.`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[{ text: 'Open Friends', web_app: { url: buildWebAppUrl('friends') } }]],
        },
      });
    } catch {
      // graceful no-op
    }
  }
  return { ok: true, status: nextStatus, peerName: peer.displayName };
}

