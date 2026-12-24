// Dedicated Friend Request System (Revision 20C)
// Strictly separated from game_invites / room session invitations.
// - Friend Requests establish the permanent social graph (user_friends).
// - Match/Room Invites invite players into a temporary game room (game_invites).
import { api, db } from 'sdk';
import { and, desc, eq, or } from 'sdk/db';
import { requireAuthUser } from './profileSync.js';
import { BOT_USERNAME, buildWebAppUrl, escapeHtml } from './botUx.js';
import { resolveCardRendererEnv } from './cardConfig.js';
import { buildExternalCardImageUrl } from './inviteCards.js';
import { friendRequests, gameProfiles, userFriends, users } from '../schema.js';
import { computeRankTier } from './gameHandlers.js';

function canonicalPair(a, b) {
  const idA = Number(a);
  const idB = Number(b);
  const userId = Math.min(idA, idB);
  const friendId = Math.max(idA, idB);
  return { pairKey: `${userId}:${friendId}`, userId, friendId };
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
    tokens: Number(gp?.tokens || 0),
    rankTier: gp?.rankTier || computeRankTier(arcadeXp),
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
    `Rank: <b>${escapeHtml(rank)}</b> · ${Number(peerMeta.tokens || 0)} Tokens`,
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
      [
        { text: 'Open Mini App', web_app: { url: buildWebAppUrl('friends') } },
        { text: 'Open Bot', url: `https://t.me/${BOT_USERNAME}` },
      ],
    ],
  };

  const cardUrl = buildExternalCardImageUrl(
    'friend',
    {
      fromName,
      username: peerMeta.username || '',
      rankTier: rank,
      tokens: peerMeta.tokens || 0,
      avatarUrl: peerMeta.avatarUrl || '',
      userSeed: peerMeta.userId || fromName,
    },
    env
  );
  if (cardUrl) {
    try {
      await api.sendPhoto({
        chat_id: Number(targetUserId),
        photo: cardUrl,
        caption,
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
      });
      return true;
    } catch {
      // fall through to text message
    }
  }

  try {
    await api.sendMessage({
      chat_id: Number(targetUserId),
      text: caption,
      parse_mode: 'HTML',
      reply_markup: replyMarkup,
    });
    return true;
  } catch {
    // graceful no-op if target blocked bot or never started chat
    return false;
  }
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
    return { ok: true, status: 'accepted', peer };
  }

  return { ok: true, status: 'declined' };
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

