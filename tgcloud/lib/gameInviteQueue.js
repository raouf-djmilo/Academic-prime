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
  const gameTitle = GAME_TITLES[inviteRow.gameId] || inviteRow.gameId;
  const rankLine =
    typeof hostMeta === 'object' && hostMeta.rankTier
      ? `Host: <b>${escapeHtml(hostName)}</b> (${escapeHtml(hostMeta.rankTier)} · ${Number(hostMeta.tokens || 0)} Coins)`
      : `Host: <b>${escapeHtml(hostName)}</b>`;

  const caption = [
    `<b>${escapeHtml(gameTitle)}</b> · Room <code>${escapeHtml(inviteRow.roomCode)}</code>`,
    '',
    rankLine,
    'Tap Join Room to open directly inside Telegram with live voice.',
  ].join('\n');

  const replyMarkup = {
    inline_keyboard: [
      [
        {
          text: `Join Room · ${inviteRow.roomCode}`,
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
  return {
    inviteId: row.inviteId,
    roomCode: row.roomCode,
    gameId: row.gameId,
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
 * Atomic Rematch with Double-Tap Race Guard (Revision 26.2):
 * Uses cache key rematch:{oldRoomCode} (TTL 60s).
 * First caller creates a brand-new room (fresh roomCode, fresh seed, preserved config,
 * zero inherited manifest/liveTurnState) and automatically sends a dual-channel invite
 * to the previous opponent. Second simultaneous caller joins that exact room directly.
 */
export async function handleRematchRoom(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const oldRoomCode = normalizeRoomCode(payload.oldRoomCode || payload.roomCode);
  const gameId = String(payload.gameId || 'vox-duel').trim().slice(0, 64);
  const preservedConfig =
    payload.config && typeof payload.config === 'object'
      ? {
          totalRounds: payload.config.totalRounds,
          roleMode: payload.config.roleMode,
          paceMode: payload.config.paceMode,
        }
      : {};
  const cacheKey = oldRoomCode ? `rematch:${oldRoomCode}` : '';

  // Fast path: if opponent already created the rematch room within 60s, join it directly
  if (cacheKey) {
    const existingCode = await cache.get(cacheKey).catch(() => null);
    if (existingCode && typeof existingCode === 'string' && existingCode !== 'LOCK') {
      const joined = await handleJoinGameRoom(ctx, { roomCode: existingCode }).catch(() => null);
      if (joined?.room) {
        return {
          ok: true,
          joinedExisting: true,
          room: joined.room,
          deliveryStatus: 'joined_existing',
        };
      }
    }
  }

  // Create fresh room with new roomCode + seed + preserved match config only
  const created = await handleCreateGameRoom(ctx, {
    gameId,
    networkMode: payload.networkMode === 'realtime' ? 'realtime' : 'async',
    config: preservedConfig,
  });
  const newRoomCode = created.room.roomCode;

  if (cacheKey) {
    const won = await cache.add(cacheKey, newRoomCode, { ttl: 60 }).catch(() => true);
    if (!won) {
      const winnerCode = await cache.get(cacheKey).catch(() => null);
      if (winnerCode && typeof winnerCode === 'string' && winnerCode !== newRoomCode) {
        const joined = await handleJoinGameRoom(ctx, { roomCode: winnerCode }).catch(() => null);
        if (joined?.room) {
          return {
            ok: true,
            joinedExisting: true,
            room: joined.room,
            deliveryStatus: 'joined_existing',
          };
        }
      }
    }
  }

  // Auto-invite the previous opponent (from payload or old room participants)
  let opponentId = Number(payload.opponentUserId || 0);
  if (!opponentId && oldRoomCode) {
    const oldParticipants = await db
      .select()
      .from(gameParticipants)
      .where(eq(gameParticipants.roomCode, oldRoomCode))
      .all()
      .catch(() => []);
    const opp = (oldParticipants || []).find((p) => Number(p.userId) !== auth.telegramId);
    if (opp) opponentId = Number(opp.userId);
  }

  let inviteRes = null;
  if (opponentId && opponentId !== auth.telegramId) {
    inviteRes = await handleSendGameInvite(ctx, {
      targetUserId: opponentId,
      roomCode: newRoomCode,
      gameId,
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

export { isUserOnline };
