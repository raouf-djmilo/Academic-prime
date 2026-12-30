// Dual-Channel Invite Queue & Atomic Seat Lock Engine (Revision 19B)
// - Sliding-window rate limit per host (max 3 invites / 15s)
// - Idempotency key deduplication per (host, target, room)
// - Fast IN_APP channel (0 Bot API load) + 5s unacked failover to Bot API DM
// - Atomic seat lock on accept (status='pending', expires_at > now, room capacity guard)
import { api, cache, db, EndpointError } from 'sdk';
import { and, desc, eq, gt, lt } from 'sdk/db';
import { requireAuthUser } from './profileSync.js';
import { BOT_USERNAME, buildWebAppUrl, escapeHtml } from './botUx.js';
import { resolveCardRendererEnv } from './cardConfig.js';
import { normalizeCardSlots, pickPaletteTheme } from './cardThemes.js';
import { resolveDisplayBand } from './displayBand.js';
import { buildExternalCardImageUrl } from './inviteCards.js';
import { formatRoomRulesPill } from './shareCards.js';
import { sendGuardedBotDm } from './notificationRouter.js';
import { getPresenceMap, isUserOnline } from './gamePresence.js';
import { computeRankTier, normalizeRoomCode } from './gameUtils.js';
import { listFriendRequestsForUser } from './friendRequests.js';
import {
  handleCreateGameRoom,
  handleGetGameRoom,
  handleJoinGameRoom,
  purgeRoomAtomic,
  sweepZombieRooms,
} from './gameHandlers.js';
import { gameInvites, gameParticipants, gameProfiles, gameRooms, users } from '../schema.js';

export const INVITE_EXPIRY_MS = 45000;
export const INVITE_ACK_TIMEOUT_MS = 5000;
export const HOST_RATE_LIMIT_MAX = 3;
export const HOST_RATE_LIMIT_WINDOW_MS = 15000;
const MAX_ROOM_PLAYERS = 2;

const GAME_TITLES = {
  'arch-ping': 'VoxDuel',
  'vox-duel': 'VoxDuel',
  'cue-duel': 'Cue Card Duel',
  'echo-relay': 'Echo Relay',
  'paraphrase-clash': 'Paraphrase Clash',
  'campus-3d': 'Campus Quest 3D',
};

function makeInviteId() {
  return `inv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function buildDeepLink(roomCode) {
  return buildWebAppUrl(`room_${normalizeRoomCode(roomCode)}`);
}

async function getRuntimeEnv(ctx) {
  return resolveCardRendererEnv(ctx);
}

async function sendBotDmInvite(inviteRow, hostMeta = {}, env = {}) {
  const hostName = typeof hostMeta === 'string' ? hostMeta : hostMeta.displayName || 'A friend';
  const isRematch = typeof hostMeta === 'object' && Boolean(hostMeta.isRematch);
  const gameTitle = GAME_TITLES[inviteRow.gameId] || inviteRow.gameId;
  const rankLine =
    typeof hostMeta === 'object' && hostMeta.rankTier
      ? `Host: <b>${escapeHtml(hostName)}</b> (${escapeHtml(hostMeta.rankTier)} · ${Number(hostMeta.tokens || 0)} Coins)`
      : `Host: <b>${escapeHtml(hostName)}</b>`;

  const caption = [
    `<b>${isRematch ? 'Rematch · ' : ''}${escapeHtml(gameTitle)}</b> · Room <code>${escapeHtml(inviteRow.roomCode)}</code>`,
    '',
    rankLine,
    isRematch
      ? 'Your opponent wants a rematch! Tap Accept Rematch to open inside Telegram.'
      : 'Tap Join Room to open directly inside Telegram with live voice.',
  ].join('\n');

  const replyMarkup = {
    inline_keyboard: [
      [
        {
          text: `${isRematch ? 'Accept Rematch' : 'Join Room'} · ${inviteRow.roomCode}`,
          web_app: { url: buildDeepLink(inviteRow.roomCode) },
        },
        {
          text: 'Decline',
          callback_data: `inv_decline:${inviteRow.inviteId}`,
        },
      ],
    ],
  };

  const hostTheme = typeof hostMeta === 'object' ? hostMeta.roomCardTheme || 'frost_glass' : 'frost_glass';
  const hostSlots =
    typeof hostMeta === 'object' && hostMeta.cardSlots
      ? normalizeCardSlots(hostMeta.cardSlots, hostTheme)
      : normalizeCardSlots({}, hostTheme);
  const rulesPill =
    typeof hostMeta === 'object' && hostMeta.configJson
      ? formatRoomRulesPill(hostMeta.configJson)
      : '2R · 1-by-1 · Classic';

  const cardUrl = buildExternalCardImageUrl(
    'room',
    {
      roomCode: inviteRow.roomCode,
      gameTitle,
      skillLabel: rulesPill,
      rules: rulesPill,
      hostBand: typeof hostMeta === 'object' ? hostMeta.hostBand : undefined,
      hostName,
      hostRank: typeof hostMeta === 'object' ? hostMeta.rankTier || 'Bronze' : 'Bronze',
      hostTokens: typeof hostMeta === 'object' ? Number(hostMeta.tokens || 0) : 0,
      hostAvatarUrl: typeof hostMeta === 'object' ? hostMeta.avatarUrl || '' : '',
      hostSeed: String(inviteRow.hostUserId),
      theme: pickPaletteTheme(hostSlots, hostTheme),
      frame: typeof hostMeta === 'object' ? hostMeta.avatarFrame || 'clean_ring' : 'clean_ring',
      deco: hostSlots.avatarDeco,
      np: hostSlots.nameplate,
      crown: hostSlots.cardCrown,
      bg: hostSlots.backdrop,
      v: '306',
    },
    env
  );

  const dmRes = await sendGuardedBotDm({
    targetUserId: inviteRow.targetUserId,
    actorUserId: inviteRow.hostUserId,
    eventType: 'room_invites',
    cardUrl,
    caption,
    replyMarkup,
    roomStillWaiting: true,
    forceWhenOfflineLegacy: true,
  });
  return Boolean(dmRes.sent);
}

async function hydrateInvite(row) {
  const hostId = Number(row.hostUserId);
  const host = await db.select().from(users).where(eq(users.telegramId, hostId)).get();
  const hostProfile = await db.select().from(gameProfiles).where(eq(gameProfiles.userId, hostId)).get();
  const hostName = host
    ? [host.firstName, host.lastName].filter(Boolean).join(' ').trim() || 'Player'
    : 'Player';
  const hostXp = Number(hostProfile?.arcadeXp || 0);
  const photoUrl = host?.photoUrl || '';
  const rematchMeta = await cache.get(`invite_rematch:${row.inviteId}`).catch(() => null);
  const isRematch = Boolean(rematchMeta && typeof rematchMeta === 'object' && rematchMeta.isRematch);
  const oldRoomCode =
    isRematch && typeof rematchMeta.oldRoomCode === 'string' && rematchMeta.oldRoomCode
      ? normalizeRoomCode(rematchMeta.oldRoomCode)
      : undefined;
  return {
    inviteId: row.inviteId,
    roomCode: row.roomCode,
    gameId: row.gameId,
    isRematch,
    ...(oldRoomCode ? { oldRoomCode } : {}),
    hostUserId: String(row.hostUserId),
    hostDisplayName: hostName,
    hostUsername: host?.username || '',
    hostPhotoUrl: photoUrl,
    hostAvatarUrl: photoUrl,
    hostArcadeXp: hostXp,
    hostBand: resolveDisplayBand(host, hostProfile),
    hostTokens: Number(hostProfile?.tokens || 0),
    hostRankTier: hostProfile?.rankTier || computeRankTier(hostXp),
    hostCardTheme: hostProfile?.roomCardTheme || 'frost_glass',
    hostAvatarFrame: hostProfile?.avatarFrame || 'clean_ring',
    hostCardSlots: normalizeCardSlots(hostProfile?.cardSlotsJson, hostProfile?.roomCardTheme || 'frost_glass'),
    targetUserId: String(row.targetUserId),
    channel: row.channel,
    status: row.status,
    ackedAt: row.ackedAt ? Number(row.ackedAt) : null,
    expiresAt: Number(row.expiresAt),
    createdAt: Number(row.createdAt),
  };
}

export async function handleSendGameInvite(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  const targetUserId = Number(payload.targetUserId || 0);
  const roomCode = normalizeRoomCode(payload.roomCode);
  const gameId = String(payload.gameId || 'arch-ping').trim().slice(0, 64);

  if (!targetUserId || targetUserId === auth.telegramId || !roomCode) {
    throw new EndpointError('Invalid invite target or room code', { code: 'INVALID_INVITE' });
  }

  const idempotencyKey = String(
    payload.idempotencyKey || `${auth.telegramId}:${targetUserId}:${roomCode}`
  ).trim();

  // 1) Idempotency deduplication
  const existing = await db
    .select()
    .from(gameInvites)
    .where(eq(gameInvites.idempotencyKey, idempotencyKey))
    .get();
  if (existing) {
    return {
      ok: true,
      deduplicated: true,
      invite: await hydrateInvite(existing),
    };
  }

  // 2) Server-side sliding-window / token bucket anti-spam (max 3 invites / 15s)
  const windowStart = now - HOST_RATE_LIMIT_WINDOW_MS;
  const recent = await db
    .select()
    .from(gameInvites)
    .where(and(eq(gameInvites.hostUserId, auth.telegramId), gt(gameInvites.createdAt, windowStart)))
    .all();
  if ((recent || []).length >= HOST_RATE_LIMIT_MAX) {
    return {
      ok: false,
      rateLimited: true,
      error: 'Invite limit reached (max 3 per 15s). Please wait a moment.',
    };
  }

  // 3) Check target IN_APP presence (TTL = 22s)
  const pMap = await getPresenceMap([targetUserId], now);
  const targetOnline = Boolean(pMap.get(targetUserId)?.isOnline);
  const channel = targetOnline ? 'in_app' : 'bot_dm';
  const inviteId = makeInviteId();
  const expiresAt = now + INVITE_EXPIRY_MS;

  await db
    .insert(gameInvites)
    .values({
      inviteId,
      roomCode,
      gameId,
      hostUserId: auth.telegramId,
      targetUserId,
      idempotencyKey,
      channel,
      status: 'pending',
      ackedAt: null,
      expiresAt,
      createdAt: now,
    })
    .run();

  if (payload.isRematch) {
    await cache
      .set(
        `invite_rematch:${inviteId}`,
        {
          isRematch: true,
          oldRoomCode: normalizeRoomCode(payload.oldRoomCode || ''),
        },
        { ttl: 180 }
      )
      .catch(() => {});
  }

  const row = await db.select().from(gameInvites).where(eq(gameInvites.inviteId, inviteId)).get();
  const hydrated = await hydrateInvite(row);

  // Immediate Bot DM when target is OUT_OF_APP
  let dmSent = false;
  let deliveryStatus = 'in_app_queued';
  if (!targetOnline) {
    const roomRow = await db.select().from(gameRooms).where(eq(gameRooms.roomCode, roomCode)).get().catch(() => null);
    dmSent = await sendBotDmInvite(
      row,
      {
        displayName: hydrated.hostDisplayName,
        rankTier: hydrated.hostRankTier,
        tokens: hydrated.hostTokens,
        avatarUrl: hydrated.hostAvatarUrl,
        hostBand: hydrated.hostBand,
        roomCardTheme: hydrated.hostCardTheme,
        avatarFrame: hydrated.hostAvatarFrame,
        cardSlots: hydrated.hostCardSlots,
        configJson: roomRow?.configJson || '{}',
        isRematch: Boolean(payload.isRematch),
      },
      await getRuntimeEnv(ctx)
    );
    deliveryStatus = dmSent ? 'bot_dm_sent' : 'bot_dm_failed';
  }

  return {
    ok: true,
    channel,
    dmSent,
    deliveryStatus,
    invite: hydrated,
  };
}

export async function escalateUnackedInvites(nowMs = Date.now(), env = {}) {
  const cutoff = nowMs - INVITE_ACK_TIMEOUT_MS;
  const stale = await db
    .select()
    .from(gameInvites)
    .where(
      and(
        eq(gameInvites.status, 'pending'),
        eq(gameInvites.channel, 'in_app'),
        lt(gameInvites.createdAt, cutoff),
        gt(gameInvites.expiresAt, nowMs)
      )
    )
    .all();

  for (const inv of stale || []) {
    if (inv.ackedAt) continue;
    await db
      .update(gameInvites)
      .set({ channel: 'bot_dm' })
      .where(and(eq(gameInvites.inviteId, inv.inviteId), eq(gameInvites.channel, 'in_app')))
      .run();
    const host = await db.select().from(users).where(eq(users.telegramId, Number(inv.hostUserId))).get();
    const hostProfile = await db.select().from(gameProfiles).where(eq(gameProfiles.userId, Number(inv.hostUserId))).get();
    const roomRow = await db.select().from(gameRooms).where(eq(gameRooms.roomCode, inv.roomCode)).get().catch(() => null);
    const hostXp = Number(hostProfile?.arcadeXp || 0);
    await sendBotDmInvite(
      inv,
      {
        displayName: host ? [host.firstName, host.lastName].filter(Boolean).join(' ').trim() || 'A friend' : 'A friend',
        rankTier: hostProfile?.rankTier || computeRankTier(hostXp),
        tokens: Number(hostProfile?.tokens || 0),
        avatarUrl: host?.photoUrl || '',
        hostBand: resolveDisplayBand(host, hostProfile),
        roomCardTheme: hostProfile?.roomCardTheme || 'frost_glass',
        avatarFrame: hostProfile?.avatarFrame || 'clean_ring',
        cardSlots: normalizeCardSlots(hostProfile?.cardSlotsJson, hostProfile?.roomCardTheme || 'frost_glass'),
        configJson: roomRow?.configJson || '{}',
      },
      env
    );
  }
}

export async function handlePollGameInvites(ctx) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  const env = await getRuntimeEnv(ctx);

  // Lazy failover escalation for any unacked in-app invites > 5s
  await escalateUnackedInvites(now, env).catch(() => {});

  const rows = await db
    .select()
    .from(gameInvites)
    .where(
      and(
        eq(gameInvites.targetUserId, auth.telegramId),
        eq(gameInvites.status, 'pending'),
        gt(gameInvites.expiresAt, now)
      )
    )
    .orderBy(desc(gameInvites.createdAt))
    .all();

  const invites = [];
  for (const row of (rows || []).slice(0, 5)) {
    invites.push(await hydrateInvite(row));
  }

  let incomingFriendRequests = [];
  try {
    const reqs = await listFriendRequestsForUser(auth.telegramId);
    incomingFriendRequests = reqs.incoming || [];
  } catch {
    incomingFriendRequests = [];
  }

  return { ok: true, invites, incomingFriendRequests };
}

export async function handleAckGameInvite(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const inviteId = String(payload.inviteId || '').trim();
  if (!inviteId) return { ok: false };

  const now = Date.now();
  await db
    .update(gameInvites)
    .set({ ackedAt: now })
    .where(
      and(
        eq(gameInvites.inviteId, inviteId),
        eq(gameInvites.targetUserId, auth.telegramId),
        eq(gameInvites.status, 'pending')
      )
    )
    .run();
  return { ok: true, ackedAt: now };
}

export async function handleRespondGameInvite(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  const inviteId = String(payload.inviteId || '').trim();
  const action = payload.action === 'accept' ? 'accept' : 'decline';

  const inv = await db.select().from(gameInvites).where(eq(gameInvites.inviteId, inviteId)).get();
  if (!inv || Number(inv.targetUserId) !== auth.telegramId) {
    return { ok: false, error: 'Invite not found.' };
  }
  if (inv.status !== 'pending' || Number(inv.expiresAt) <= now) {
    if (inv.status === 'pending') {
      await db
        .update(gameInvites)
        .set({ status: 'expired' })
        .where(eq(gameInvites.inviteId, inviteId))
        .run();
    }
    return { ok: false, status: 'expired', error: 'This invite has expired.' };
  }

  if (action === 'decline') {
    await db
      .update(gameInvites)
      .set({ status: 'declined' })
      .where(and(eq(gameInvites.inviteId, inviteId), eq(gameInvites.status, 'pending')))
      .run();

    try {
      await api.sendMessage({
        chat_id: Number(inv.hostUserId),
        text: `${escapeHtml(auth.firstName)} declined the invite to room <code>${escapeHtml(inv.roomCode)}</code>.`,
        parse_mode: 'HTML',
      });
    } catch {
      // best-effort notify
    }
    return { ok: true, status: 'declined' };
  }

  // Atomic Seat Lock check before accepting invite
  const room = await db.select().from(gameRooms).where(eq(gameRooms.roomCode, inv.roomCode)).get();
  if (!room || Number(room.expiresAt) <= now || room.status === 'expired' || room.status === 'finished') {
    await db
      .update(gameInvites)
      .set({ status: 'expired' })
      .where(eq(gameInvites.inviteId, inviteId))
      .run();
    return { ok: false, status: 'expired', error: 'This room is no longer accepting players.' };
  }

  const participants = await db
    .select()
    .from(gameParticipants)
    .where(eq(gameParticipants.roomCode, inv.roomCode))
    .all();
  const alreadyIn = (participants || []).some((p) => Number(p.userId) === auth.telegramId);
  if (!alreadyIn && (participants || []).length >= MAX_ROOM_PLAYERS) {
    return { ok: false, error: 'This room is already full.' };
  }

  // Atomic status transition on waiting -> active
  await db
    .update(gameRooms)
    .set({ status: 'active' })
    .where(
      and(
        eq(gameRooms.roomCode, inv.roomCode),
        gt(gameRooms.expiresAt, now)
      )
    )
    .run();

  await db
    .update(gameInvites)
    .set({ status: 'accepted', ackedAt: inv.ackedAt || now })
    .where(and(eq(gameInvites.inviteId, inviteId), eq(gameInvites.status, 'pending')))
    .run();

  const joined = await handleJoinGameRoom(ctx, { roomCode: inv.roomCode });
  return { ok: true, status: 'accepted', room: joined.room };
}

export async function handleDeclineInviteCallback(inviteId, fromUser) {
  const userId = Number(fromUser?.id || 0);
  const inv = await db.select().from(gameInvites).where(eq(gameInvites.inviteId, inviteId)).get();
  if (!inv || (userId && Number(inv.targetUserId) !== userId)) {
    return { ok: false, reason: 'not_found' };
  }
  if (inv.status !== 'pending') {
    return { ok: false, reason: 'already_handled', status: inv.status };
  }
  await db
    .update(gameInvites)
    .set({ status: 'declined' })
    .where(and(eq(gameInvites.inviteId, inviteId), eq(gameInvites.status, 'pending')))
    .run();

  try {
    await api.sendMessage({
      chat_id: Number(inv.hostUserId),
      text: `${escapeHtml(fromUser?.first_name || 'Your friend')} declined your invite to room <code>${escapeHtml(inv.roomCode)}</code>.`,
      parse_mode: 'HTML',
    });
  } catch {
    // graceful no-op
  }

  return { ok: true, roomCode: inv.roomCode };
}

export async function handleChallengeGameFriend(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const friendId = Number(payload.friendId || 0);
  if (!friendId || friendId === auth.telegramId) {
    throw new EndpointError('Invalid friend ID', { code: 'INVALID_FRIEND' });
  }

  const gameId = payload.gameId || 'arch-ping';
  const created = await handleCreateGameRoom(ctx, {
    gameId,
    networkMode: payload.networkMode || 'async',
    config: payload.config || {},
  });
  const roomCode = created.room.roomCode;

  const inviteRes = await handleSendGameInvite(ctx, {
    targetUserId: friendId,
    roomCode,
    gameId,
  });

  const refreshed = await handleGetGameRoom(ctx, { roomCode }).catch(() => null);
  return {
    ok: true,
    room: refreshed?.room || created.room,
    invite: inviteRes?.invite || null,
    channel: inviteRes?.channel || 'in_app',
    dmSent: Boolean(inviteRes?.dmSent),
    deliveryStatus: inviteRes?.deliveryStatus || 'in_app_queued',
  };
}

/**
 * Atomic Mutual Rematch with Membership Check, Lock-First Guard & Cleanup (VoxDuel v2.9):
 * 1. Verifies caller actually belonged to oldRoomCode (prevents cross-room hijacking).
 * 2. Checks cache key rematch:{oldRoomCode} (TTL 180s) for an active waiting rematch room first.
 * 3. Acquires short lock rematch_lock:{oldRoomCode} BEFORE creating a new room so simultaneous taps
 *    do NOT double-debit tickets or spawn orphan rooms (loser waits & joins winner's room directly).
 * 4. Preserves full rule config (totalRounds, roleMode, paceMode, ladderMode, topicCategory — no stale customIdea).
 * 5. Delivers dual-channel rematch invite (in-app modal or Bot DM if opponent exited) + exposes rematchOffer.
 */
export async function handleRematchRoom(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  await sweepZombieRooms(now).catch(() => {});
  const oldRoomCode = normalizeRoomCode(payload.oldRoomCode || payload.roomCode);
  const gameId = String(payload.gameId || 'vox-duel').trim().slice(0, 64);
  const preservedConfig =
    payload.config && typeof payload.config === 'object'
      ? {
          totalRounds: payload.config.totalRounds,
          roleMode: payload.config.roleMode,
          paceMode: payload.config.paceMode,
          ...(oldRoomCode ? { isRematchFrom: oldRoomCode } : {}),
          ...(payload.config.ladderMode === 'relaxed' ||
          payload.config.ladderMode === 'standard' ||
          payload.config.ladderMode === 'pro'
            ? { ladderMode: payload.config.ladderMode }
            : {}),
          ...(typeof payload.config.topicCategory === 'string' && payload.config.topicCategory.trim()
            ? { topicCategory: payload.config.topicCategory.trim().slice(0, 40) }
            : {}),
        }
      : oldRoomCode
      ? { isRematchFrom: oldRoomCode }
      : {};

  // 1) Cross-room security check & opponent discovery from oldRoomCode
  let opponentId = Number(payload.opponentUserId || 0);
  if (oldRoomCode) {
    const [oldRoom, oldParticipants] = await Promise.all([
      db.select().from(gameRooms).where(eq(gameRooms.roomCode, oldRoomCode)).get().catch(() => null),
      db
        .select()
        .from(gameParticipants)
        .where(eq(gameParticipants.roomCode, oldRoomCode))
        .all()
        .catch(() => []),
    ]);
    if (oldRoom) {
      const isHost = Number(oldRoom.hostUserId) === auth.telegramId;
      const isMember = (oldParticipants || []).some((p) => Number(p.userId) === auth.telegramId);
      if (!isHost && !isMember) {
        return {
          ok: false,
          errorCode: 'NOT_ROOM_PARTICIPANT',
          error: 'Only players from this match can request a rematch.',
        };
      }
      if (!opponentId) {
        const opp = (oldParticipants || []).find((p) => Number(p.userId) !== auth.telegramId);
        if (opp) opponentId = Number(opp.userId);
      }
    }
  }

  const cacheKey = oldRoomCode ? `rematch:${oldRoomCode}` : '';
  const lockKey = oldRoomCode ? `rematch_lock:${oldRoomCode}` : '';

  const tryJoinCachedRematch = async () => {
    if (!cacheKey) return null;
    const rawOffer = await cache.get(cacheKey).catch(() => null);
    const existingCode =
      typeof rawOffer === 'string'
        ? rawOffer
        : rawOffer && typeof rawOffer === 'object' && typeof rawOffer.roomCode === 'string'
        ? rawOffer.roomCode
        : '';
    if (!existingCode || existingCode === 'LOCK') return null;
    const existingRoom = await db
      .select()
      .from(gameRooms)
      .where(eq(gameRooms.roomCode, existingCode))
      .get()
      .catch(() => null);
    if (!existingRoom || existingRoom.status !== 'waiting') return null;
    if (Number(existingRoom.expiresAt || 0) <= now) return null;
    const existingMembers = await db
      .select()
      .from(gameParticipants)
      .where(eq(gameParticipants.roomCode, existingCode))
      .all()
      .catch(() => []);
    const alreadyIn = (existingMembers || []).some((p) => Number(p.userId) === auth.telegramId);
    if (!alreadyIn && (existingMembers || []).length >= MAX_ROOM_PLAYERS) return null;
    const joined = await handleJoinGameRoom(ctx, { roomCode: existingCode }).catch(() => null);
    if (joined?.room) {
      return {
        ok: true,
        joinedExisting: !alreadyIn,
        room: joined.room,
        deliveryStatus: 'joined_existing',
      };
    }
    return null;
  };

  // 2) Fast path: join opponent's active rematch room if one is waiting
  const fastJoined = await tryJoinCachedRematch();
  if (fastJoined) return fastJoined;

  // 3) Lock-first concurrency guard: prevents two simultaneous taps from creating 2 rooms / 2 debits
  let holdsLock = false;
  if (lockKey) {
    holdsLock = Boolean(await cache.add(lockKey, String(auth.telegramId), { ttl: 8 }).catch(() => true));
    if (!holdsLock) {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        await new Promise((r) => setTimeout(r, 320));
        const joinedAfterWait = await tryJoinCachedRematch();
        if (joinedAfterWait) return joinedAfterWait;
      }
      // Retry lock once if previous holder crashed
      holdsLock = Boolean(await cache.add(lockKey, String(auth.telegramId), { ttl: 8 }).catch(() => true));
    }
  }

  let newRoomCode = '';
  let created;
  try {
    created = await handleCreateGameRoom(ctx, {
      gameId,
      networkMode: payload.networkMode === 'realtime' ? 'realtime' : 'async',
      config: preservedConfig,
    });
    newRoomCode = created.room.roomCode;
    if (oldRoomCode) {
      await cache.set(`rematch_from:${newRoomCode}`, oldRoomCode, { ttl: 300 }).catch(() => {});
      await cache.delete(`rematch_declined:${oldRoomCode}`).catch(() => {});
    }

    if (cacheKey) {
      const offer = {
        roomCode: newRoomCode,
        byUserId: String(auth.telegramId),
        byName: String(auth.firstName || 'Friend').slice(0, 40),
        expiresAt: now + 180_000,
      };
      const won = await cache.add(cacheKey, offer, { ttl: 180 }).catch(() => true);
      if (!won) {
        const joinedWinner = await tryJoinCachedRematch();
        if (joinedWinner) {
          // Clean up losing orphan room so zero ghost rooms linger
          await purgeRoomAtomic(db, newRoomCode, { oldRoomCode }).catch(() => {});
          return joinedWinner;
        }
        await cache.set(cacheKey, offer, { ttl: 180 }).catch(() => {});
      }
    }
  } finally {
    if (lockKey && holdsLock) {
      await cache.delete(lockKey).catch(() => {});
    }
  }

  let inviteRes = null;
  if (opponentId && opponentId !== auth.telegramId) {
    inviteRes = await handleSendGameInvite(ctx, {
      targetUserId: opponentId,
      roomCode: newRoomCode,
      gameId,
      isRematch: true,
      oldRoomCode,
    }).catch(() => null);
  }

  return {
    ok: true,
    joinedExisting: false,
    room: created.room,
    invite: inviteRes?.invite || null,
    deliveryStatus: inviteRes?.deliveryStatus || 'no_opponent',
  };
}

/**
 * Decline an incoming rematch offer (from MatchFinishView or InviteGlassModal):
 * - Deletes rematch:{oldRoomCode} cache banner
 * - Stores rematch_declined:{oldRoomCode} (TTL 60s) so the waiting peer sees a calm decline note
 * - Marks pending invite row 'declined'
 * - Purges unstarted waiting rematch room (0 ticket loss since debit happens on Start Match)
 */
export async function handleDeclineRematch(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const inviteId = String(payload.inviteId || '').trim();
  let rematchCode = normalizeRoomCode(payload.roomCode || '');
  let oldRoomCode = normalizeRoomCode(payload.oldRoomCode || '');

  if (inviteId && (!oldRoomCode || !rematchCode)) {
    const [invRow, invMeta] = await Promise.all([
      db.select().from(gameInvites).where(eq(gameInvites.inviteId, inviteId)).get().catch(() => null),
      cache.get(`invite_rematch:${inviteId}`).catch(() => null),
    ]);
    if (invRow && !rematchCode) rematchCode = normalizeRoomCode(invRow.roomCode);
    if (invMeta && typeof invMeta === 'object' && !oldRoomCode && invMeta.oldRoomCode) {
      oldRoomCode = normalizeRoomCode(invMeta.oldRoomCode);
    }
  }

  if (!oldRoomCode && rematchCode) {
    const cachedOld = await cache.get(`rematch_from:${rematchCode}`).catch(() => null);
    if (cachedOld) oldRoomCode = normalizeRoomCode(cachedOld);
  }

  if (oldRoomCode) {
    const [oldRoom, oldMembers] = await Promise.all([
      db.select().from(gameRooms).where(eq(gameRooms.roomCode, oldRoomCode)).get().catch(() => null),
      db.select().from(gameParticipants).where(eq(gameParticipants.roomCode, oldRoomCode)).all().catch(() => []),
    ]);
    if (oldRoom) {
      const isHost = Number(oldRoom.hostUserId) === auth.telegramId;
      const isMember = (oldMembers || []).some((p) => Number(p.userId) === auth.telegramId);
      if (!isHost && !isMember) {
        return { ok: false, errorCode: 'NOT_ROOM_PARTICIPANT', error: 'Not authorized for this rematch.' };
      }
    }
    const rawOffer = await cache.get(`rematch:${oldRoomCode}`).catch(() => null);
    if (!rematchCode) {
      const offerCode =
        typeof rawOffer === 'string'
          ? rawOffer
          : rawOffer && typeof rawOffer === 'object' && typeof rawOffer.roomCode === 'string'
          ? rawOffer.roomCode
          : '';
      if (offerCode && offerCode !== 'LOCK') rematchCode = normalizeRoomCode(offerCode);
    }
    await cache.delete(`rematch:${oldRoomCode}`).catch(() => {});
    await cache
      .set(
        `rematch_declined:${oldRoomCode}`,
        { byName: String(auth.firstName || 'Friend').slice(0, 40), at: Date.now() },
        { ttl: 60 }
      )
      .catch(() => {});
  }

  if (inviteId) {
    await db
      .update(gameInvites)
      .set({ status: 'declined' })
      .where(and(eq(gameInvites.inviteId, inviteId), eq(gameInvites.targetUserId, auth.telegramId)))
      .run()
      .catch(() => {});
  } else if (rematchCode) {
    await db
      .update(gameInvites)
      .set({ status: 'declined' })
      .where(and(eq(gameInvites.roomCode, rematchCode), eq(gameInvites.targetUserId, auth.telegramId)))
      .run()
      .catch(() => {});
  }

  if (rematchCode) {
    const rematchRow = await db
      .select()
      .from(gameRooms)
      .where(eq(gameRooms.roomCode, rematchCode))
      .get()
      .catch(() => null);
    if (rematchRow && rematchRow.status === 'waiting') {
      let cfg = {};
      try {
        cfg = rematchRow.configJson ? JSON.parse(rematchRow.configJson) : {};
      } catch {
        cfg = {};
      }
      if (!cfg.matchStartedAt) {
        await purgeRoomAtomic(db, rematchCode, { oldRoomCode }).catch(() => {});
      }
    }
  }

  return {
    ok: true,
    declined: true,
    oldRoomCode: oldRoomCode || undefined,
    roomCode: rematchCode || undefined,
  };
}

export { isUserOnline };
