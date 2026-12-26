// Shared Telegram Serverless Game Platform Handlers (Revision 19)
// Enforces zero-trust auth via requireAuthUser and keeps game_profiles strictly
// isolated from academic skill_progress / IELTS Band ratings.
import { api, cache, db, EndpointError } from 'sdk';
import { and, desc, eq, or, sql } from 'sdk/db';
import { requireAuthUser } from './profileSync.js';
import { buildMiniAppDeepLink, buildWebAppUrl, escapeHtml } from './botUx.js';
import { normalizeCardSlots } from './cardThemes.js';
import { getPresenceMap } from './gamePresence.js';
import { isHostDisconnected, shouldAutoUnreadyGuest } from './presenceFsm.js';
import {
  BIRDBRAIN_PARAMS,
  estimateIeltsBand,
  normalizeHlrMemory,
  pickWeakestSkill,
} from './learningBrain.js';
import {
  computeRankTier,
  evaluateMatchOutcome,
  IDLE_ROOM_TTL_MS,
  isRoomIdleExpired,
  normalizeRoomCode,
  normalizeVoxMatchConfig,
} from './gameUtils.js';
import {
  buildMatchManifest,
  canAdvanceOnTimeout,
  createInitialTurnCursor,
  nextCursor,
  validateTurnSyncAuthority,
} from './roleEngine.js';
import { handleSendFriendRequest, listFriendRequestsForUser } from './friendRequests.js';
import { maybePurgeEmptyRoom, purgeRoomAtomic } from './gameRoomPurge.js';
import { isZombieRoom, shouldKillRoomOnExit } from './zombieGuard.js';
import {
  gameInvites,
  gameParticipants,
  gameProfiles,
  gameRooms,
  userFriends,
  userPresence,
  users,
} from '../schema.js';

export { computeRankTier, IDLE_ROOM_TTL_MS, normalizeRoomCode, purgeRoomAtomic };

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const DEFAULT_ELO = 1000;

function safeParseJson(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function generateRoomCode(length = 6) {
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return code;
}

function canonicalFriendPair(a, b) {
  const idA = Number(a);
  const idB = Number(b);
  const userId = Math.min(idA, idB);
  const friendId = Math.max(idA, idB);
  return { pairKey: `${userId}:${friendId}`, userId, friendId };
}

function buildDeepLink(roomCode, botUsername = '') {
  const startParam = `room_${roomCode}`;
  if (botUsername) {
    return `https://t.me/${botUsername}?startapp=${encodeURIComponent(startParam)}`;
  }
  return buildMiniAppDeepLink(startParam);
}

async function ensureGameProfile(userId, now) {
  const existing = await db
    .select()
    .from(gameProfiles)
    .where(eq(gameProfiles.userId, userId))
    .get();
  if (existing) return existing;

  await db
    .insert(gameProfiles)
    .values({
      userId,
      arcadeXp: 0,
      tokens: 0,
      rankTier: 'Bronze',
      wins: 0,
      losses: 0,
      draws: 0,
      winStreak: 0,
      bestWinStreak: 0,
      matchesPlayed: 0,
      soloSessions: 0,
      roundsPlayed: 0,
      avgAccuracy: 0,
      avgWpm: 0,
      skillTheta: BIRDBRAIN_PARAMS.defaultTheta,
      estimatedBand: BIRDBRAIN_PARAMS.defaultBand,
      hlrMemoryJson: '{}',
      perGameRatingJson: '{}',
      updatedAt: now,
    })
    .onConflictDoNothing({ target: gameProfiles.userId })
    .run();

  return db
    .select()
    .from(gameProfiles)
    .where(eq(gameProfiles.userId, userId))
    .get();
}

function formatGameProfile(row) {
  if (!row) {
    return {
      arcadeXp: 0,
      tokens: 0,
      rankTier: 'Bronze',
      wins: 0,
      losses: 0,
      draws: 0,
      winStreak: 0,
      bestWinStreak: 0,
      matchesPlayed: 0,
      soloSessions: 0,
      roundsPlayed: 0,
      avgAccuracy: 0,
      avgWpm: 0,
      skillTheta: BIRDBRAIN_PARAMS.defaultTheta,
      estimatedBand: BIRDBRAIN_PARAMS.defaultBand,
      weakestSkill: null,
      perGameRatings: {},
      updatedAt: Date.now(),
    };
  }
  const arcadeXp = Number(row.arcadeXp || 0);
  const skillTheta = Number.isFinite(Number(row.skillTheta))
    ? Number(row.skillTheta)
    : BIRDBRAIN_PARAMS.defaultTheta;
  const estimatedBand = Number.isFinite(Number(row.estimatedBand))
    ? Number(row.estimatedBand)
    : estimateIeltsBand(skillTheta);
  const hlrMemory = normalizeHlrMemory(row.hlrMemoryJson);
  return {
    arcadeXp,
    tokens: Number(row.tokens || 0),
    rankTier: computeRankTier(arcadeXp),
    wins: Number(row.wins || 0),
    losses: Number(row.losses || 0),
    draws: Number(row.draws || 0),
    winStreak: Number(row.winStreak || 0),
    bestWinStreak: Number(row.bestWinStreak || 0),
    matchesPlayed: Number(row.matchesPlayed || 0),
    soloSessions: Number(row.soloSessions || 0),
    roundsPlayed: Number(row.roundsPlayed || 0),
    avgAccuracy: Number(row.avgAccuracy || 0),
    avgWpm: Number(row.avgWpm || 0),
    skillTheta,
    estimatedBand,
    weakestSkill: pickWeakestSkill(hlrMemory, Date.now(), { includeHealthy: true }),
    perGameRatings: safeParseJson(row.perGameRatingJson, {}),
    updatedAt: Number(row.updatedAt || Date.now()),
  };
}

async function upsertFriendship(idA, idB, source = 'invite_link', now = Date.now(), incrementMatch = false) {
  if (!idA || !idB || Number(idA) === Number(idB)) return;
  const { pairKey, userId, friendId } = canonicalFriendPair(idA, idB);

  const existing = await db
    .select()
    .from(userFriends)
    .where(eq(userFriends.pairKey, pairKey))
    .get();

  if (!existing) {
    await db
      .insert(userFriends)
      .values({
        pairKey,
        userId,
        friendId,
        source,
        matchesPlayed: incrementMatch ? 1 : 0,
        lastPlayedAt: incrementMatch ? now : 0,
        createdAt: now,
      })
      .onConflictDoNothing({ target: userFriends.pairKey })
      .run();
  } else if (incrementMatch) {
    await db
      .update(userFriends)
      .set({
        matchesPlayed: sql`${userFriends.matchesPlayed} + 1`,
        lastPlayedAt: now,
      })
      .where(eq(userFriends.pairKey, pairKey))
      .run();
  }
}

async function loadPublicUserMap(userIds) {
  const uniqueIds = Array.from(new Set(userIds.map((id) => Number(id)).filter((id) => id > 0)));
  const map = new Map();
  for (const uid of uniqueIds) {
    const row = await db.select().from(users).where(eq(users.telegramId, uid)).get();
    if (row) {
      const fullName = [row.firstName, row.lastName].filter(Boolean).join(' ').trim() || 'Player';
      map.set(uid, {
        telegramId: String(row.telegramId),
        displayName: fullName,
        username: row.username || '',
        photoUrl: row.photoUrl || '',
      });
    }
  }
  return map;
}

async function hydrateRoom(roomRow, now = Date.now()) {
  if (!roomRow) return null;

  let status = roomRow.status;
  if (
    (status === 'waiting' || status === 'active') &&
    Number(roomRow.expiresAt || 0) > 0 &&
    Number(roomRow.expiresAt) < now
  ) {
    status = 'expired';
    await db
      .update(gameRooms)
      .set({ status: 'expired' })
      .where(eq(gameRooms.roomCode, roomRow.roomCode))
      .run();
  }

  const pRows = await db
    .select()
    .from(gameParticipants)
    .where(eq(gameParticipants.roomCode, roomRow.roomCode))
    .all();

  const userIds = [roomRow.hostUserId, ...(pRows || []).map((p) => p.userId)];
  const userMap = await loadPublicUserMap(userIds);
  const presenceMap = await getPresenceMap(userIds, now);

  const profileMap = new Map();
  for (const uid of Array.from(new Set(userIds.map((id) => Number(id)).filter((id) => id > 0)))) {
    const gp = await db.select().from(gameProfiles).where(eq(gameProfiles.userId, uid)).get();
    if (gp) profileMap.set(uid, gp);
  }

  const participants = [];
  for (const p of pRows || []) {
    const uid = Number(p.userId);
    const pub = userMap.get(uid) || {
      telegramId: String(p.userId),
      displayName: `Player ${String(p.userId).slice(-4)}`,
      username: '',
      photoUrl: '',
    };
    const gp = profileMap.get(uid);
    const arcadeXp = Number(gp?.arcadeXp || 0);
    const pState = presenceMap.get(uid) || {
      lastSeenAt: 0,
      rawState: 'offline',
      presenceStatus: 'offline',
      isOnline: false,
      inRoomCode: null,
    };

    let effectiveStatus = p.status;
    // Auto-Unready Guard (Rev 24): if a Ready guest went away/offline > 8s, revert to Not Ready
    if (
      status === 'waiting' &&
      shouldAutoUnreadyGuest({
        role: p.role,
        participantStatus: p.status,
        presenceState: pState.rawState,
        lastSeenAt: pState.lastSeenAt,
        serverNowMs: now,
      })
    ) {
      effectiveStatus = 'joined';
      await db
        .update(gameParticipants)
        .set({ status: 'joined' })
        .where(eq(gameParticipants.participantKey, p.participantKey))
        .run()
        .catch(() => {});
    }

    participants.push({
      userId: String(p.userId),
      displayName: pub.displayName,
      username: pub.username,
      photoUrl: pub.photoUrl,
      avatarUrl: pub.photoUrl,
      arcadeXp,
      tokens: Number(gp?.tokens || 0),
      rankTier: gp?.rankTier || computeRankTier(arcadeXp),
      wins: Number(gp?.wins || 0),
      losses: Number(gp?.losses || 0),
      isOnline: Boolean(pState.isOnline),
      presenceStatus: pState.presenceStatus,
      lastSeenAt: pState.lastSeenAt,
      role: p.role,
      status: effectiveStatus,
      score: Number(p.score || 0),
      timeMs: Number(p.timeMs || 0),
      accuracyPct: Number(p.accuracyPct || 0),
      payload: safeParseJson(p.payloadJson, {}),
      readyConfigVersion: Number(p.readyConfigVersion || 0),
      submittedAt: p.submittedAt ? Number(p.submittedAt) : null,
    });
  }

  const hostPresence = presenceMap.get(Number(roomRow.hostUserId)) || {
    rawState: 'online',
    lastSeenAt: 0,
  };
  const hostDisconnected = isHostDisconnected({
    roomStatus: status,
    presenceState: hostPresence.rawState,
    lastSeenAt: hostPresence.lastSeenAt,
    serverNowMs: now,
  });

  return {
    roomCode: roomRow.roomCode,
    gameId: roomRow.gameId,
    hostUserId: String(roomRow.hostUserId),
    networkMode: roomRow.networkMode,
    status,
    hostDisconnected,
    seed: Number(roomRow.seed),
    config: safeParseJson(roomRow.configJson, {}),
    realtimeEndpoint: roomRow.realtimeEndpoint || null,
    expiresAt: Number(roomRow.expiresAt),
    createdAt: Number(roomRow.createdAt),
    participants,
    inviteUrl: buildDeepLink(roomRow.roomCode),
  };
}

function updateElo(current, opponent, outcome) {
  const k = 24;
  const expected = 1 / (1 + Math.pow(10, (opponent - current) / 400));
  return Math.max(400, Math.round(current + k * (outcome - expected)));
}

async function applyMatchProfileUpdate(
  userId,
  opponentId,
  gameId,
  outcome,
  arcadeXpGain,
  tokensGain,
  now
) {
  const profile = await ensureGameProfile(userId, now);
  const oppProfile = opponentId ? await ensureGameProfile(opponentId, now) : null;

  const ratings = safeParseJson(profile?.perGameRatingJson, {});
  const oppRatings = oppProfile ? safeParseJson(oppProfile.perGameRatingJson, {}) : {};

  const myElo = Number(ratings[gameId] || DEFAULT_ELO);
  const oppElo = Number(oppRatings[gameId] || DEFAULT_ELO);
  const outcomeScore = outcome === 'win' ? 1 : outcome === 'loss' ? 0 : 0.5;
  ratings[gameId] = opponentId ? updateElo(myElo, oppElo, outcomeScore) : myElo;

  const nextStreak = outcome === 'win' ? Number(profile.winStreak || 0) + 1 : 0;
  const nextBest = Math.max(Number(profile.bestWinStreak || 0), nextStreak);
  const nextXp = Number(profile.arcadeXp || 0) + arcadeXpGain;
  const nextTokens = Number(profile.tokens || 0) + tokensGain;

  await db
    .update(gameProfiles)
    .set({
      arcadeXp: nextXp,
      tokens: nextTokens,
      rankTier: computeRankTier(nextXp),
      wins: Number(profile.wins || 0) + (outcome === 'win' ? 1 : 0),
      losses: Number(profile.losses || 0) + (outcome === 'loss' ? 1 : 0),
      draws: Number(profile.draws || 0) + (outcome === 'draw' ? 1 : 0),
      winStreak: nextStreak,
      bestWinStreak: nextBest,
      perGameRatingJson: JSON.stringify(ratings),
      updatedAt: now,
    })
    .where(eq(gameProfiles.userId, userId))
    .run();
}

async function clearPresenceForRoom(roomCode) {
  const code = normalizeRoomCode(roomCode);
  if (!code) return;
  await db
    .update(userPresence)
    .set({ inRoomCode: null })
    .where(eq(userPresence.inRoomCode, code))
    .run()
    .catch(() => {});
}

async function expirePendingInvitesForRoom(roomCode) {
  const code = normalizeRoomCode(roomCode);
  if (!code) return;
  await db
    .update(gameInvites)
    .set({ status: 'expired' })
    .where(and(eq(gameInvites.roomCode, code), eq(gameInvites.status, 'pending')))
    .run()
    .catch(() => {});
}

async function expireRoomIfIdle(roomRow, nowMs = Date.now()) {
  if (!roomRow || !isRoomIdleExpired(roomRow, nowMs)) return roomRow;
  const code = roomRow.roomCode;
  await purgeRoomAtomic(db, code);
  return null;
}

async function notifyTelegramUser(targetUserId, text, roomCode) {
  try {
    const cleanCode = normalizeRoomCode(roomCode);
    await api.sendMessage({
      chat_id: Number(targetUserId),
      text,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: `Open Room · ${cleanCode}`,
              web_app: { url: buildWebAppUrl(`room_${cleanCode}`) },
            },
          ],
        ],
      },
    });
    return true;
  } catch {
    // Graceful no-op if user blocked bot or never started chat
    return false;
  }
}

export async function handleCreateGameRoom(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  await sweepZombieRooms(now).catch(() => {});
  const gameId = String(payload.gameId || 'sandbox-ping').trim().slice(0, 64);
  const networkMode = payload.networkMode === 'realtime' ? 'realtime' : 'async';
  const rawConfig = payload.config && typeof payload.config === 'object' ? payload.config : {};
  const config =
    gameId === 'vox-duel'
      ? {
          ...rawConfig,
          ...normalizeVoxMatchConfig(rawConfig),
          configVersion: 1,
          updatedAt: now,
          configUpdatedAt: now,
        }
      : {
          ...rawConfig,
          configVersion: 1,
          updatedAt: now,
        };
  const seed = Number.isInteger(Number(payload.seed))
    ? Math.abs(Number(payload.seed))
    : Math.floor(Math.random() * 2147483640) + 1;

  let roomCode = '';
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const candidate = generateRoomCode(6);
    const exists = await db
      .select()
      .from(gameRooms)
      .where(eq(gameRooms.roomCode, candidate))
      .get();
    if (!exists) {
      roomCode = candidate;
      break;
    }
  }
  if (!roomCode) {
    roomCode = generateRoomCode(8);
  }

  await ensureGameProfile(auth.telegramId, now);

  await db
    .insert(gameRooms)
    .values({
      roomCode,
      gameId,
      hostUserId: auth.telegramId,
      networkMode,
      status: 'waiting',
      seed,
      configJson: JSON.stringify(config),
      realtimeEndpoint:
        networkMode === 'realtime' && typeof payload.realtimeEndpoint === 'string'
          ? payload.realtimeEndpoint
          : null,
      expiresAt: now + ROOM_TTL_MS,
      createdAt: now,
    })
    .run();

  await db
    .insert(gameParticipants)
    .values({
      participantKey: `${roomCode}:${auth.telegramId}`,
      roomCode,
      userId: auth.telegramId,
      role: 'host',
      status: 'joined',
      score: 0,
      timeMs: 0,
      accuracyPct: 0,
      payloadJson: '{}',
      submittedAt: null,
    })
    .run();

  const roomRow = await db
    .select()
    .from(gameRooms)
    .where(eq(gameRooms.roomCode, roomCode))
    .get();
  const room = await hydrateRoom(roomRow, now);

  return { ok: true, room };
}

export async function handleGetGameRoom(ctx, payload = {}) {
  requireAuthUser(ctx);
  const now = Date.now();
  await sweepZombieRooms(now).catch(() => {});
  const code = normalizeRoomCode(payload.roomCode || payload.code);
  if (!code) {
    throw new EndpointError('Missing room code', { code: 'INVALID_ROOM_CODE' });
  }
  let roomRow = await db
    .select()
    .from(gameRooms)
    .where(eq(gameRooms.roomCode, code))
    .get();
  if (!roomRow) {
    throw new EndpointError('Room not found', { code: 'ROOM_NOT_FOUND' });
  }
  roomRow = await expireRoomIfIdle(roomRow, now);
  if (!roomRow) {
    throw new EndpointError('Room has expired and was removed', { code: 'ROOM_EXPIRED' });
  }
  const room = await hydrateRoom(roomRow, now);
  return { ok: true, room };
}

export async function handleJoinGameRoom(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  await sweepZombieRooms(now).catch(() => {});
  const code = normalizeRoomCode(payload.roomCode || payload.code);
  if (!code) {
    throw new EndpointError('Missing room code', { code: 'INVALID_ROOM_CODE' });
  }

  let roomRow = await db
    .select()
    .from(gameRooms)
    .where(eq(gameRooms.roomCode, code))
    .get();
  if (!roomRow) {
    throw new EndpointError('Room not found', { code: 'ROOM_NOT_FOUND' });
  }
  if (roomRow.status === 'closed') {
    await clearPresenceForRoom(code);
    throw new EndpointError('This room was closed by the host', { code: 'ROOM_CLOSED' });
  }
  roomRow = await expireRoomIfIdle(roomRow, now);
  if (!roomRow || roomRow.status === 'expired') {
    throw new EndpointError('This room invite has expired', { code: 'ROOM_EXPIRED' });
  }

  await ensureGameProfile(auth.telegramId, now);

  const pKey = `${code}:${auth.telegramId}`;
  const existingP = await db
    .select()
    .from(gameParticipants)
    .where(eq(gameParticipants.participantKey, pKey))
    .get();

  const isHost = Number(roomRow.hostUserId) === auth.telegramId;
  const firstJoinTransition = !existingP || existingP.status === 'invited';

  if (!existingP) {
    await db
      .insert(gameParticipants)
      .values({
        participantKey: pKey,
        roomCode: code,
        userId: auth.telegramId,
        role: isHost ? 'host' : 'guest',
        status: 'joined',
        score: 0,
        timeMs: 0,
        accuracyPct: 0,
        payloadJson: '{}',
        submittedAt: null,
      })
      .run();
  } else if (existingP.status === 'invited') {
    await db
      .update(gameParticipants)
      .set({ status: 'joined' })
      .where(eq(gameParticipants.participantKey, pKey))
      .run();
  }

  if (!isHost) {
    // Rev 24: Mark any pending game_invites for (roomCode, auth.telegramId) as accepted
    // so InviteGlassModal never pops up on top of the room the player already joined!
    await db
      .update(gameInvites)
      .set({ status: 'accepted', ackedAt: now })
      .where(
        and(
          eq(gameInvites.roomCode, code),
          eq(gameInvites.targetUserId, auth.telegramId),
          eq(gameInvites.status, 'pending')
        )
      )
      .run()
      .catch(() => {});

    // Strict separation (Rev 21): joining a room link NEVER silently creates a friendship.
    if (roomRow.status === 'waiting') {
      await db
        .update(gameRooms)
        .set({ status: 'active' })
        .where(eq(gameRooms.roomCode, code))
        .run();
    }

    // Idempotent join DM: fires ONLY on first transition to joined + 5-min cache dedupe key
    if (firstJoinTransition) {
      const dedupeKey = `notif:join:${code}:${auth.telegramId}`;
      const acquired = await cache.add(dedupeKey, 1, { ttl: 300 }).catch(() => true);
      if (acquired) {
        await notifyTelegramUser(
          roomRow.hostUserId,
          `<b>${escapeHtml(auth.firstName)}</b> joined your room <code>${code}</code>.`,
          code
        );
      }
    }
  }

  const updated = await db
    .select()
    .from(gameRooms)
    .where(eq(gameRooms.roomCode, code))
    .get();
  const room = await hydrateRoom(updated, now);
  return { ok: true, room };
}

export async function handleSubmitGameResult(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  const code = normalizeRoomCode(payload.roomCode || payload.code);
  if (!code) {
    throw new EndpointError('Missing room code', { code: 'INVALID_ROOM_CODE' });
  }

  const roomRow = await db
    .select()
    .from(gameRooms)
    .where(eq(gameRooms.roomCode, code))
    .get();
  if (!roomRow) {
    throw new EndpointError('Room not found', { code: 'ROOM_NOT_FOUND' });
  }

  const score = Math.max(0, Math.round(Number(payload.score || 0)));
  const timeMs = Math.max(0, Math.round(Number(payload.timeMs || 0)));
  const accuracyPct = Math.max(0, Math.min(100, Math.round(Number(payload.accuracyPct || 0))));
  const detailsJson = JSON.stringify(
    payload.details && typeof payload.details === 'object' ? payload.details : {}
  );

  const pKey = `${code}:${auth.telegramId}`;
  const existingP = await db
    .select()
    .from(gameParticipants)
    .where(eq(gameParticipants.participantKey, pKey))
    .get();

  if (!existingP) {
    await db
      .insert(gameParticipants)
      .values({
        participantKey: pKey,
        roomCode: code,
        userId: auth.telegramId,
        role: Number(roomRow.hostUserId) === auth.telegramId ? 'host' : 'guest',
        status: 'submitted',
        score,
        timeMs,
        accuracyPct,
        payloadJson: detailsJson,
        submittedAt: now,
      })
      .run();
  } else {
    await db
      .update(gameParticipants)
      .set({
        status: 'submitted',
        score,
        timeMs,
        accuracyPct,
        payloadJson: detailsJson,
        submittedAt: now,
      })
      .where(eq(gameParticipants.participantKey, pKey))
      .run();
  }

  const allParticipants = await db
    .select()
    .from(gameParticipants)
    .where(eq(gameParticipants.roomCode, code))
    .all();

  const outcome = evaluateMatchOutcome(allParticipants, auth.telegramId);
  const submittedList = (allParticipants || []).filter((p) => p.status === 'submitted');
  let winnerUserId = null;

  // Settle async 1v1 match ONLY when 2 distinct participants have submitted
  if (outcome.settled && roomRow.status !== 'finished') {
    const [a, b] = submittedList;
    winnerUserId = outcome.winnerUserId;
    const outcomeA =
      winnerUserId === null ? 'draw' : String(a.userId) === winnerUserId ? 'win' : 'loss';
    const outcomeB =
      winnerUserId === null ? 'draw' : String(b.userId) === winnerUserId ? 'win' : 'loss';

    await db.update(gameRooms).set({ status: 'finished' }).where(eq(gameRooms.roomCode, code)).run();
    await expirePendingInvitesForRoom(code);
    await clearPresenceForRoom(code);
    // Strict separation (Rev 21): only bump matchesPlayed if they are already mutual friends
    const { pairKey } = canonicalFriendPair(a.userId, b.userId);
    const existingEdge = await db
      .select()
      .from(userFriends)
      .where(eq(userFriends.pairKey, pairKey))
      .get();
    if (existingEdge) {
      await db
        .update(userFriends)
        .set({
          matchesPlayed: sql`${userFriends.matchesPlayed} + 1`,
          lastPlayedAt: now,
        })
        .where(eq(userFriends.pairKey, pairKey))
        .run();
    }

    await applyMatchProfileUpdate(
      a.userId,
      b.userId,
      roomRow.gameId,
      outcomeA,
      outcomeA === 'win' ? 40 : outcomeA === 'draw' ? 25 : 15,
      outcomeA === 'win' ? 30 : outcomeA === 'draw' ? 15 : 5,
      now
    );
    await applyMatchProfileUpdate(
      b.userId,
      a.userId,
      roomRow.gameId,
      outcomeB,
      outcomeB === 'win' ? 40 : outcomeB === 'draw' ? 25 : 15,
      outcomeB === 'win' ? 30 : outcomeB === 'draw' ? 15 : 5,
      now
    );

    const opponent = submittedList.find((p) => Number(p.userId) !== auth.telegramId);
    if (opponent) {
      await notifyTelegramUser(
        opponent.userId,
        `<b>Match finished</b> in room <code>${code}</code>. <b>${escapeHtml(auth.firstName)}</b> posted <b>${score} pts</b>. Tap below to view results or rematch.`,
        code
      );
    }
  } else if (allParticipants.length === 1 && payload.soloMode) {
    // Allow solo practice runs to grant small arcade XP & tokens without affecting Elo or Band
    await applyMatchProfileUpdate(auth.telegramId, null, roomRow.gameId, 'draw', 10, 5, now);
  } else {
    const opponent = allParticipants.find((p) => Number(p.userId) !== auth.telegramId);
    if (opponent) {
      await notifyTelegramUser(
        opponent.userId,
        `<b>${escapeHtml(auth.firstName)}</b> finished their turn in room <code>${code}</code> (${score} pts). It is your turn.`,
        code
      );
    }
  }

  const finalRoomRow = await db
    .select()
    .from(gameRooms)
    .where(eq(gameRooms.roomCode, code))
    .get();
  const room = await hydrateRoom(finalRoomRow, now);
  const profileRow = await ensureGameProfile(auth.telegramId, now);

  return {
    ok: true,
    room,
    winnerUserId,
    gameProfile: formatGameProfile(profileRow),
  };
}

export async function handleGetGameFriends(ctx) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  const profileRow = await ensureGameProfile(auth.telegramId, now);

  const friendEdges = await db
    .select()
    .from(userFriends)
    .where(or(eq(userFriends.userId, auth.telegramId), eq(userFriends.friendId, auth.telegramId)))
    .orderBy(desc(userFriends.lastPlayedAt), desc(userFriends.createdAt))
    .all();

  const friendIds = (friendEdges || []).map((edge) =>
    Number(edge.userId) === auth.telegramId ? Number(edge.friendId) : Number(edge.userId)
  );
  const userMap = await loadPublicUserMap(friendIds);
  const presenceMap = await getPresenceMap(friendIds, now);

  const friends = [];
  for (let i = 0; i < (friendEdges || []).length; i += 1) {
    const edge = friendEdges[i];
    const fId = Number(edge.userId) === auth.telegramId ? Number(edge.friendId) : Number(edge.userId);
    const pub = userMap.get(fId) || {
      telegramId: String(fId),
      displayName: `Player ${String(fId).slice(-4)}`,
      username: '',
      photoUrl: '',
    };
    const fProfile = await db
      .select()
      .from(gameProfiles)
      .where(eq(gameProfiles.userId, fId))
      .get();
    const pState = presenceMap.get(fId) || {
      lastSeenAt: 0,
      presenceStatus: 'offline',
      isOnline: false,
      inRoomCode: null,
    };
    const fXp = Number(fProfile?.arcadeXp || 0);
    friends.push({
      telegramId: pub.telegramId,
      displayName: pub.displayName,
      username: pub.username,
      photoUrl: pub.photoUrl,
      avatarUrl: pub.photoUrl,
      source: edge.source,
      matchesPlayed: Number(edge.matchesPlayed || 0),
      lastPlayedAt: Number(edge.lastPlayedAt || 0),
      createdAt: Number(edge.createdAt || now),
      arcadeXp: fXp,
      tokens: Number(fProfile?.tokens || 0),
      rankTier: fProfile?.rankTier || computeRankTier(fXp),
      wins: Number(fProfile?.wins || 0),
      losses: Number(fProfile?.losses || 0),
      profileCardTheme: fProfile?.profileCardTheme || 'frost_glass',
      roomCardTheme: fProfile?.roomCardTheme || 'frost_glass',
      avatarFrame: fProfile?.avatarFrame || 'clean_ring',
      cardSlots: normalizeCardSlots(fProfile?.cardSlotsJson, fProfile?.profileCardTheme || 'frost_glass'),
      lastSeenAt: pState.lastSeenAt,
      isOnline: pState.isOnline,
      presenceStatus: pState.presenceStatus,
      inRoomCode: pState.inRoomCode,
    });
  }

  const myParticipations = await db
    .select()
    .from(gameParticipants)
    .where(eq(gameParticipants.userId, auth.telegramId))
    .all();

  const roomCodes = Array.from(new Set((myParticipations || []).map((p) => p.roomCode))).slice(0, 20);
  const rooms = [];
  for (const rc of roomCodes) {
    let rRow = await db.select().from(gameRooms).where(eq(gameRooms.roomCode, rc)).get();
    if (!rRow) {
      await purgeRoomAtomic(db, rc);
      continue;
    }
    if (rRow.status === 'closed' || rRow.status === 'expired') {
      await purgeRoomAtomic(db, rc);
      continue;
    }
    rRow = await expireRoomIfIdle(rRow, now);
    if (!rRow) continue;

    // Lazy GC: purge empty rooms and legacy idle solo rooms (>15m with <=1 player)
    const pRows = await db
      .select()
      .from(gameParticipants)
      .where(eq(gameParticipants.roomCode, rc))
      .all();
    const activeCount = (pRows || []).length;
    const ageMs = now - Number(rRow.createdAt || 0);
    if (
      activeCount === 0 ||
      (activeCount === 1 && rRow.status !== 'finished' && ageMs > IDLE_ROOM_TTL_MS)
    ) {
      await purgeRoomAtomic(db, rc);
      continue;
    }

    rooms.push(await hydrateRoom(rRow, now));
  }
  rooms.sort((a, b) => b.createdAt - a.createdAt);

  const friendReqs = await listFriendRequestsForUser(auth.telegramId);

  return {
    ok: true,
    gameProfile: formatGameProfile(profileRow),
    friends,
    rooms: rooms.slice(0, 12),
    incomingFriendRequests: friendReqs.incoming,
    outgoingFriendRequests: friendReqs.outgoing,
  };
}

export async function handleAddGameFriendByUsername(ctx, payload = {}) {
  // Architectural separation: adding by @username ALWAYS sends a real Friend Request
  // instead of silently creating a mutual friendship.
  return handleSendFriendRequest(ctx, payload);
}

export async function handleCloseGameRoom(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const code = normalizeRoomCode(payload.roomCode || payload.code);
  if (!code) {
    throw new EndpointError('Missing room code', { code: 'INVALID_ROOM_CODE' });
  }

  const roomRow = await db
    .select()
    .from(gameRooms)
    .where(eq(gameRooms.roomCode, code))
    .get();
  if (!roomRow) {
    await purgeRoomAtomic(db, code);
    return { ok: true, closed: false, purged: true, reason: 'not_found', roomCode: code };
  }

  const isHost = Number(roomRow.hostUserId) === auth.telegramId;
  const now = Date.now();
  if (isHost) {
    // Hard-delete room + signals + invites + participants + clear presence immediately
    await purgeRoomAtomic(db, code);
    return {
      ok: true,
      closed: true,
      purged: true,
      status: 'closed',
      closedAt: now,
      role: 'host',
      roomCode: code,
    };
  }

  return handleLeaveGameRoom(ctx, payload);
}

export async function handleLeaveGameRoom(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const code = normalizeRoomCode(payload.roomCode || payload.code);
  if (!code) {
    throw new EndpointError('Missing room code', { code: 'INVALID_ROOM_CODE' });
  }

  const roomRow = await db.select().from(gameRooms).where(eq(gameRooms.roomCode, code)).get();
  const isHost = Boolean(roomRow && Number(roomRow.hostUserId) === auth.telegramId);
  if (isHost) {
    // Host Exit Kill: leaving as host immediately terminates the room for everyone
    await purgeRoomAtomic(db, code);
    return {
      ok: true,
      closed: true,
      purged: true,
      status: 'closed',
      role: 'host',
      roomCode: code,
    };
  }

  await db
    .delete(gameParticipants)
    .where(eq(gameParticipants.participantKey, `${code}:${auth.telegramId}`))
    .run()
    .catch(() => {});
  await db
    .update(userPresence)
    .set({ inRoomCode: null })
    .where(and(eq(userPresence.userId, auth.telegramId), eq(userPresence.inRoomCode, code)))
    .run()
    .catch(() => {});

  const remaining = await db
    .select()
    .from(gameParticipants)
    .where(eq(gameParticipants.roomCode, code))
    .all();
  const exitDecision = shouldKillRoomOnExit({
    isHost: false,
    remainingParticipants: (remaining || []).length,
  });
  let purged = false;
  if (exitDecision.kill) {
    await purgeRoomAtomic(db, code);
    purged = true;
  } else {
    purged = await maybePurgeEmptyRoom(code, Date.now(), { checkRejoinGrace: false });
  }
  return {
    ok: true,
    closed: purged,
    purged,
    status: purged ? 'closed' : 'left',
    role: 'guest',
    roomCode: code,
  };
}

export async function handleSetRoomReady(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const code = normalizeRoomCode(payload.roomCode || payload.code);
  if (!code) {
    throw new EndpointError('Missing room code', { code: 'INVALID_ROOM_CODE' });
  }

  const roomRow = await db
    .select()
    .from(gameRooms)
    .where(eq(gameRooms.roomCode, code))
    .get();
  if (!roomRow) {
    throw new EndpointError('Room not found', { code: 'ROOM_NOT_FOUND' });
  }

  const isHost = Number(roomRow.hostUserId) === auth.telegramId;
  if (isHost) {
    return {
      ok: false,
      error: 'Only the guest toggles Ready. The host starts the match.',
      room: await hydrateRoom(roomRow, Date.now()),
    };
  }

  const pKey = `${code}:${auth.telegramId}`;
  const existingP = await db
    .select()
    .from(gameParticipants)
    .where(eq(gameParticipants.participantKey, pKey))
    .get();
  if (!existingP) {
    throw new EndpointError('Join the room before setting Ready status', { code: 'NOT_IN_ROOM' });
  }

  if (existingP.status === 'submitted') {
    return { ok: true, room: await hydrateRoom(roomRow, Date.now()) };
  }

  const cfg = safeParseJson(roomRow.configJson, {});
  const currentConfigVersion = Math.max(1, Number(cfg.configVersion || 1));
  const nextStatus = payload.ready ? 'ready' : 'joined';
  const nextReadyConfigVersion = nextStatus === 'ready' ? currentConfigVersion : 0;
  await db
    .update(gameParticipants)
    .set({ status: nextStatus, readyConfigVersion: nextReadyConfigVersion })
    .where(eq(gameParticipants.participantKey, pKey))
    .run();

  const updatedRow = await db
    .select()
    .from(gameRooms)
    .where(eq(gameRooms.roomCode, code))
    .get();
  return {
    ok: true,
    ready: nextStatus === 'ready',
    readyConfigVersion: nextReadyConfigVersion,
    room: await hydrateRoom(updatedRow, Date.now()),
  };
}

function generateCryptoSeed() {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
      const buf = new Uint32Array(1);
      globalThis.crypto.getRandomValues(buf);
      return (buf[0] >>> 0) || 1;
    }
  } catch {
    // fallback below
  }
  return Math.floor(Math.random() * 2147483640) + 1;
}

export async function handleStartGameRoom(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  const code = normalizeRoomCode(payload.roomCode || payload.code);
  if (!code) {
    throw new EndpointError('Missing room code', { code: 'INVALID_ROOM_CODE' });
  }

  const roomRow = await db
    .select()
    .from(gameRooms)
    .where(eq(gameRooms.roomCode, code))
    .get();
  if (!roomRow) {
    throw new EndpointError('Room not found', { code: 'ROOM_NOT_FOUND' });
  }

  if (Number(roomRow.hostUserId) !== auth.telegramId) {
    return {
      ok: false,
      error: 'Only the room host can start the match.',
      room: await hydrateRoom(roomRow, now),
    };
  }

  const participants = await db
    .select()
    .from(gameParticipants)
    .where(eq(gameParticipants.roomCode, code))
    .all();
  const cfg = safeParseJson(roomRow.configJson, {});
  const expectedConfigVersion = Math.max(1, Number(cfg.configVersion || 1));
  const guest = (participants || []).find((p) => Number(p.userId) !== auth.telegramId);
  if (guest && guest.status !== 'submitted' && !payload.soloMode) {
    const isStaleReady =
      guest.status !== 'ready' ||
      Number(guest.readyConfigVersion || 0) !== expectedConfigVersion;
    if (isStaleReady) {
      const configChanged =
        guest.status === 'ready' &&
        Number(guest.readyConfigVersion || 0) !== expectedConfigVersion;
      if (configChanged) {
        await db
          .update(gameParticipants)
          .set({ status: 'joined', readyConfigVersion: 0 })
          .where(eq(gameParticipants.participantKey, guest.participantKey))
          .run()
          .catch(() => {});
      }
      return {
        ok: false,
        errorCode: 'CONFIG_CHANGED_WAIT_READY',
        error: configChanged
          ? 'Match rules changed — waiting for your opponent to confirm Ready.'
          : 'Wait for your opponent to tap Ready first.',
        room: await hydrateRoom(roomRow, now),
      };
    }
  }
  const matchSeed = generateCryptoSeed();
  const normalizedVox = normalizeVoxMatchConfig(cfg);
  let avgTheta = null;
  if (roomRow.gameId === 'vox-duel' && guest && !payload.soloMode) {
    const hostGp = await db.select().from(gameProfiles).where(eq(gameProfiles.userId, Number(roomRow.hostUserId))).get();
    const guestGp = await db.select().from(gameProfiles).where(eq(gameProfiles.userId, Number(guest.userId))).get();
    const hT = Number.isFinite(Number(hostGp?.skillTheta)) ? Number(hostGp.skillTheta) : BIRDBRAIN_PARAMS.defaultTheta;
    const gT = Number.isFinite(Number(guestGp?.skillTheta)) ? Number(guestGp.skillTheta) : BIRDBRAIN_PARAMS.defaultTheta;
    avgTheta = Number(((hT + gT) / 2).toFixed(3));
  }
  const manifest =
    roomRow.gameId === 'vox-duel' && guest && !payload.soloMode
      ? buildMatchManifest({
          matchId: `mm_${code}_${matchSeed}`,
          roomCode: code,
          seed: matchSeed,
          seats: [String(roomRow.hostUserId), String(guest.userId)],
          totalRounds: normalizedVox.totalRounds,
          roleMode: normalizedVox.roleMode,
          randomStrategy: 'balanced_bag',
          paceMode: normalizedVox.paceMode,
          avgTheta,
          topicCategory: typeof cfg.topicCategory === 'string' ? cfg.topicCategory : 'all',
          createdAt: now,
        })
      : null;
  const initialCursor = manifest ? createInitialTurnCursor(manifest, now) : null;
  const initialLiveTurnState =
    manifest && initialCursor
      ? {
          matchEpoch: initialCursor.matchEpoch,
          round: initialCursor.roundIndex,
          phase: initialCursor.phase,
          activeUserId: initialCursor.activeActorId,
          topicId: manifest.schedule[0]?.topicId || '',
          askerUserId: manifest.schedule[0]?.askerUserId || String(roomRow.hostUserId),
          answererUserId: manifest.schedule[0]?.answererUserId || String(guest?.userId || roomRow.hostUserId),
          questionText: '',
          answerText: '',
          roundStartedAt: now,
          phaseEndsAt: initialCursor.phaseEndsAt,
          askerScore: null,
          answererScore: null,
          updatedBy: String(auth.telegramId),
          updatedAt: now,
        }
      : undefined;

  const nextConfig = {
    ...cfg,
    phase: 'playing',
    matchStartedAt: now,
    soloPractice: !guest && Boolean(payload.soloMode),
    ...(manifest
      ? {
          manifest,
          turnCursor: initialCursor,
          liveTurnState: initialLiveTurnState,
        }
      : {}),
  };

  await db
    .update(gameRooms)
    .set({
      status: 'active',
      seed: manifest ? matchSeed : roomRow.seed,
      configJson: JSON.stringify(nextConfig),
    })
    .where(eq(gameRooms.roomCode, code))
    .run();

  if (guest) {
    await notifyTelegramUser(
      guest.userId,
      `<b>${escapeHtml(auth.firstName)}</b> started your match in room <code>${code}</code>. Tap below to play.`,
      code
    );
  }

  const updatedRow = await db
    .select()
    .from(gameRooms)
    .where(eq(gameRooms.roomCode, code))
    .get();
  return { ok: true, room: await hydrateRoom(updatedRow, now) };
}

export async function handleUpdateRoomConfig(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  const code = normalizeRoomCode(payload.roomCode || payload.code);
  if (!code) {
    throw new EndpointError('Missing room code', { code: 'INVALID_ROOM_CODE' });
  }

  const roomRow = await db
    .select()
    .from(gameRooms)
    .where(eq(gameRooms.roomCode, code))
    .get();
  if (!roomRow) {
    throw new EndpointError('Room not found', { code: 'ROOM_NOT_FOUND' });
  }

  if (Number(roomRow.hostUserId) !== auth.telegramId) {
    return {
      ok: false,
      error: 'Only the room host can change match settings.',
      errorCode: 'FORBIDDEN_NOT_HOST',
      room: await hydrateRoom(roomRow, now),
    };
  }

  const existingCfg = safeParseJson(roomRow.configJson, {});
  const matchAlreadyStarted =
    existingCfg.phase === 'playing' ||
    Boolean(existingCfg.matchStartedAt) ||
    roomRow.status === 'finished' ||
    roomRow.status === 'closed' ||
    roomRow.status === 'expired';
  if (matchAlreadyStarted) {
    return {
      ok: false,
      error: 'Cannot change match settings after the match has started.',
      errorCode: 'ROOM_ALREADY_STARTED',
      room: await hydrateRoom(roomRow, now),
    };
  }

  const mergedRaw = {
    totalRounds: payload.totalRounds ?? existingCfg.totalRounds,
    roleMode: payload.roleMode ?? existingCfg.roleMode,
    paceMode: payload.paceMode ?? existingCfg.paceMode,
  };
  const normalized = normalizeVoxMatchConfig(mergedRaw);
  const changed =
    Number(existingCfg.totalRounds || 2) !== normalized.totalRounds ||
    String(existingCfg.roleMode || 'one_by_one') !== normalized.roleMode ||
    String(existingCfg.paceMode || 'classic') !== normalized.paceMode;

  const baseVersion = Math.max(1, Number(existingCfg.configVersion || 1));
  const nextVersion = changed ? baseVersion + 1 : baseVersion;
  const nextConfig = {
    ...existingCfg,
    ...normalized,
    configVersion: nextVersion,
    updatedAt: changed ? now : Number(existingCfg.updatedAt || existingCfg.configUpdatedAt || now),
    configUpdatedAt: changed ? now : Number(existingCfg.configUpdatedAt || existingCfg.updatedAt || now),
    configUpdatedBy: changed ? String(auth.telegramId) : existingCfg.configUpdatedBy || '',
  };

  await db
    .update(gameRooms)
    .set({ configJson: JSON.stringify(nextConfig) })
    .where(eq(gameRooms.roomCode, code))
    .run();

  let guestUnreadied = false;
  if (changed) {
    const participants = await db
      .select()
      .from(gameParticipants)
      .where(eq(gameParticipants.roomCode, code))
      .all();
    for (const p of participants || []) {
      if (Number(p.userId) !== auth.telegramId) {
        if (p.status === 'ready') {
          guestUnreadied = true;
        }
        await db
          .update(gameParticipants)
          .set({ status: p.status === 'ready' ? 'joined' : p.status, readyConfigVersion: 0 })
          .where(eq(gameParticipants.participantKey, p.participantKey))
          .run();
      }
    }
  }

  const updatedRow = await db
    .select()
    .from(gameRooms)
    .where(eq(gameRooms.roomCode, code))
    .get();
  return {
    ok: true,
    changed,
    guestUnreadied,
    configVersion: nextVersion,
    config: { ...normalized, configVersion: nextVersion, updatedAt: nextConfig.updatedAt },
    room: await hydrateRoom(updatedRow, now),
  };
}

/**
 * Dual-Plane Lockstep Sync (Revision 26 Step 4):
 * Stores the latest monotonic turn snapshot inside game_rooms.config_json.liveTurnState
 * so late-arriving peers, DataChannel drops, or refreshes converge instantaneously.
 */
export async function handleSyncTurnState(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  const code = normalizeRoomCode(payload.roomCode || payload.code);
  if (!code) {
    throw new EndpointError('Missing room code', { code: 'INVALID_ROOM_CODE' });
  }

  const roomRow = await db
    .select()
    .from(gameRooms)
    .where(eq(gameRooms.roomCode, code))
    .get();
  if (!roomRow) {
    return { ok: false, errorCode: 'ROOM_NOT_FOUND', error: 'Room not found.' };
  }
  if (roomRow.status === 'finished' || roomRow.status === 'closed' || roomRow.status === 'expired') {
    return { ok: true, ignored: true, status: roomRow.status };
  }

  const existingP = await db
    .select()
    .from(gameParticipants)
    .where(eq(gameParticipants.participantKey, `${code}:${auth.telegramId}`))
    .get();
  if (!existingP && Number(roomRow.hostUserId) !== auth.telegramId) {
    return { ok: false, errorCode: 'NOT_IN_ROOM', error: 'Not a room participant.' };
  }

  const existingCfg = safeParseJson(roomRow.configJson, {});
  const manifest = existingCfg.manifest || null;
  const prevState = existingCfg.liveTurnState || {};
  const incomingEpoch = Math.max(0, Math.round(Number(payload.matchEpoch || 0)));
  const incomingPhase = String(payload.phase || 'COIN_FLIP').slice(0, 32);
  const incomingRound = Math.max(1, Math.round(Number(payload.round || 1)));

  // Server Authority Gate (Rev 26.2): monotonic epoch + activeActorId enforcement + idempotency
  const gate = validateTurnSyncAuthority({
    manifest,
    prevState,
    incomingEpoch,
    incomingPhase,
    incomingRound,
    callerId: auth.telegramId,
  });
  if (!gate.ok) {
    return {
      ok: false,
      stale: gate.errorCode === 'STALE_EPOCH',
      errorCode: gate.errorCode,
      error: gate.error,
      liveTurnState: prevState,
    };
  }
  if (gate.idempotent) {
    return { ok: true, idempotent: true, stale: false, liveTurnState: prevState };
  }

  const nextState = {
    matchEpoch: incomingEpoch,
    round: incomingRound,
    phase: incomingPhase,
    activeUserId: payload.activeUserId ? String(payload.activeUserId) : null,
    topicId: String(payload.topicId || '').slice(0, 64),
    askerUserId: String(payload.askerUserId || ''),
    answererUserId: String(payload.answererUserId || ''),
    questionText: typeof payload.questionText === 'string' ? payload.questionText.slice(0, 260) : prevState.questionText || '',
    answerText: typeof payload.answerText === 'string' ? payload.answerText.slice(0, 320) : prevState.answerText || '',
    roundStartedAt: Number(payload.roundStartedAt || prevState.roundStartedAt || 0),
    phaseEndsAt: Number(payload.phaseEndsAt || 0),
    askerScore: Number.isFinite(Number(payload.askerScore)) ? Math.round(Number(payload.askerScore)) : prevState.askerScore ?? null,
    answererScore: Number.isFinite(Number(payload.answererScore)) ? Math.round(Number(payload.answererScore)) : prevState.answererScore ?? null,
    updatedBy: String(auth.telegramId),
    updatedAt: now,
  };

  const nextTurnCursor = {
    matchEpoch: incomingEpoch,
    roundIndex: incomingRound,
    halfTurn: incomingPhase.startsWith('ANSWERER_') || incomingPhase === 'ROUND_CLASH' ? 2 : 1,
    phase: incomingPhase,
    activeActorId: nextState.activeUserId,
    viewerId:
      nextState.activeUserId && nextState.askerUserId && nextState.answererUserId
        ? nextState.activeUserId === nextState.askerUserId
          ? nextState.answererUserId
          : nextState.askerUserId
        : null,
    phaseStartedAt: now,
    phaseEndsAt: nextState.phaseEndsAt,
  };

  const nextConfig = {
    ...existingCfg,
    liveTurnState: nextState,
    turnCursor: nextTurnCursor,
  };

  await db
    .update(gameRooms)
    .set({ configJson: JSON.stringify(nextConfig) })
    .where(eq(gameRooms.roomCode, code))
    .run();

  return { ok: true, stale: false, liveTurnState: nextState, turnCursor: nextTurnCursor };
}

/**
 * Authoritative Timeout Takeover (Revision 26.2):
 * Allows a waiting viewer to close a stalled turn once serverNow >= phaseEndsAt + 2500ms.
 */
export async function handleAdvanceOnTimeout(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  const code = normalizeRoomCode(payload.roomCode || payload.code);
  if (!code) {
    throw new EndpointError('Missing room code', { code: 'INVALID_ROOM_CODE' });
  }

  const roomRow = await db
    .select()
    .from(gameRooms)
    .where(eq(gameRooms.roomCode, code))
    .get();
  if (!roomRow) {
    return { ok: false, errorCode: 'ROOM_NOT_FOUND', error: 'Room not found.' };
  }

  const pRows = await db
    .select()
    .from(gameParticipants)
    .where(eq(gameParticipants.roomCode, code))
    .all();
  const participantIds = (pRows || []).map((p) => String(p.userId));
  if (!participantIds.includes(String(roomRow.hostUserId))) {
    participantIds.push(String(roomRow.hostUserId));
  }

  const cfg = safeParseJson(roomRow.configJson, {});
  const manifest = cfg.manifest || null;
  const cursor = cfg.turnCursor || (cfg.liveTurnState ? {
    matchEpoch: Number(cfg.liveTurnState.matchEpoch || 1),
    roundIndex: Number(cfg.liveTurnState.round || 1),
    halfTurn: String(cfg.liveTurnState.phase || '').startsWith('ANSWERER_') ? 2 : 1,
    phase: String(cfg.liveTurnState.phase || 'COIN_FLIP'),
    activeActorId: cfg.liveTurnState.activeUserId || null,
    viewerId: null,
    phaseStartedAt: Number(cfg.liveTurnState.updatedAt || now),
    phaseEndsAt: Number(cfg.liveTurnState.phaseEndsAt || 0),
  } : null);

  if (!cursor) {
    return { ok: false, errorCode: 'NO_ACTIVE_CURSOR', error: 'No active turn cursor.' };
  }

  const expectedEpoch = Number(payload.expectedEpoch || 0);
  if (expectedEpoch > 0 && expectedEpoch !== Number(cursor.matchEpoch || 0)) {
    return {
      ok: true,
      alreadyAdvanced: true,
      turnCursor: cursor,
      liveTurnState: cfg.liveTurnState || null,
    };
  }

  const check = canAdvanceOnTimeout({
    cursor,
    callerId: auth.telegramId,
    participantIds,
    serverNowMs: now,
  });
  if (!check.ok) {
    return {
      ok: false,
      errorCode: check.errorCode,
      error: check.error,
      turnCursor: cursor,
    };
  }

  const advanced = nextCursor(manifest, cursor, now);
  const schedRound = manifest?.schedule?.[Math.max(0, advanced.roundIndex - 1)];
  const prevLive = cfg.liveTurnState || {};
  const nextLive = {
    ...prevLive,
    matchEpoch: advanced.matchEpoch,
    round: advanced.roundIndex,
    phase: advanced.phase,
    activeUserId: advanced.activeActorId,
    topicId: schedRound?.topicId || prevLive.topicId || '',
    askerUserId: schedRound?.askerUserId || prevLive.askerUserId || '',
    answererUserId: schedRound?.answererUserId || prevLive.answererUserId || '',
    phaseEndsAt: advanced.phaseEndsAt,
    timedOutBy: String(auth.telegramId),
    updatedBy: String(auth.telegramId),
    updatedAt: now,
  };

  await db
    .update(gameRooms)
    .set({
      configJson: JSON.stringify({
        ...cfg,
        turnCursor: advanced,
        liveTurnState: nextLive,
      }),
    })
    .where(eq(gameRooms.roomCode, code))
    .run();

  return {
    ok: true,
    advanced: true,
    turnCursor: advanced,
    liveTurnState: nextLive,
  };
}

/**
 * Anti-Zombie Room Reaper (Revision 28):
 * Automatically purges stale waiting (>3m without host heartbeat), stale playing (>15m),
 * and zero-member rooms, clearing in_room_code pointers and cancelling pending invites.
 */
const ZOMBIE_SWEEP_CACHE_KEY = 'zombie_sweep_ts';
const ZOMBIE_SWEEP_THROTTLE_MS = 20 * 1000; // 20s read-side throttle prevents SQLite write-lock storms

export async function sweepZombieRooms(nowMs = Date.now(), options = {}) {
  if (!options.force) {
    try {
      const lastRaw = await cache.get(ZOMBIE_SWEEP_CACHE_KEY);
      const lastTs = Number(lastRaw || 0);
      if (lastTs > 0 && nowMs - lastTs < ZOMBIE_SWEEP_THROTTLE_MS) {
        return { reaped: 0, throttled: true };
      }
      await cache.set(ZOMBIE_SWEEP_CACHE_KEY, String(nowMs), { ttl: 60 });
    } catch {
      // proceed if cache is transiently unavailable
    }
  }

  const activeRows = await db
    .select()
    .from(gameRooms)
    .where(or(eq(gameRooms.status, 'waiting'), eq(gameRooms.status, 'active')))
    .all();
  if (!activeRows || activeRows.length === 0) return { reaped: 0 };

  let reaped = 0;
  for (const row of activeRows) {
    const participants = await db
      .select()
      .from(gameParticipants)
      .where(eq(gameParticipants.roomCode, row.roomCode))
      .all();
    const hostPresence = await db
      .select()
      .from(userPresence)
      .where(eq(userPresence.userId, row.hostUserId))
      .get();
    const cfg = safeParseJson(row.configJson, {});
    const roomUpdatedAt = Math.max(
      Number(cfg?.liveTurnState?.updatedAt || 0),
      Number(cfg?.configUpdatedAt || 0),
      Number(cfg?.updatedAt || 0),
      Number(row.createdAt || 0)
    );
    const check = isZombieRoom({
      status: row.status,
      hostLastSeenAt: Number(hostPresence?.lastSeenAt || 0),
      roomCreatedAt: Number(row.createdAt || 0),
      roomUpdatedAt,
      participantCount: (participants || []).length,
      nowMs,
    });
    if (check.zombie) {
      await purgeRoomAtomic(db, row.roomCode);
      reaped += 1;
    }
  }
  return { reaped };
}

/**
 * GET /api/games/rooms/open (Revision 28)
 * Returns myOpenRoom + friendOpenRooms after running sweepZombieRooms().
 */
export async function handleListOpenRooms(ctx) {
  const auth = requireAuthUser(ctx);
  const uid = Number(auth.telegramId);
  const now = Date.now();
  await sweepZombieRooms(now).catch(() => {});

  const friendRows = await db
    .select()
    .from(userFriends)
    .where(or(eq(userFriends.userId, uid), eq(userFriends.friendId, uid)))
    .all();
  const friendIdSet = new Set();
  for (const fr of friendRows || []) {
    const other = Number(fr.userId) === uid ? Number(fr.friendId) : Number(fr.userId);
    if (other > 0 && other !== uid) friendIdSet.add(other);
  }

  const openRows = await db
    .select()
    .from(gameRooms)
    .where(or(eq(gameRooms.status, 'waiting'), eq(gameRooms.status, 'active')))
    .orderBy(desc(gameRooms.createdAt))
    .all();

  let myOpenRoom = null;
  const friendOpenRooms = [];
  for (const r of openRows || []) {
    const hostId = Number(r.hostUserId);
    const isMine = hostId === uid;
    const isFriendRoom = friendIdSet.has(hostId) && r.status === 'waiting';
    if (!isMine && !isFriendRoom) continue;

    const hydrated = await hydrateRoom(r, now);
    const cfg = hydrated.config || {};
    const vox = normalizeVoxMatchConfig(cfg);
    if (isMine && !myOpenRoom) {
      myOpenRoom = hydrated;
    } else if (isFriendRoom && hydrated.participants.length < 2) {
      const hostP = hydrated.participants.find((p) => Number(p.userId) === hostId) || hydrated.participants[0];
      const hostGp = await db.select().from(gameProfiles).where(eq(gameProfiles.userId, hostId)).get().catch(() => null);
      friendOpenRooms.push({
        roomCode: hydrated.roomCode,
        gameId: hydrated.gameId,
        hostUserId: String(hostId),
        hostDisplayName: hostP?.displayName || 'Friend',
        hostAvatarUrl: hostP?.avatarUrl || hostP?.photoUrl || '',
        hostCardTheme: hostGp?.roomCardTheme || hostGp?.profileCardTheme || 'frost_glass',
        hostAvatarFrame: hostGp?.avatarFrame || 'clean_ring',
        hostCardSlots: normalizeCardSlots(hostGp?.cardSlotsJson, hostGp?.roomCardTheme || hostGp?.profileCardTheme || 'frost_glass'),
        totalRounds: vox.totalRounds,
        roleMode: vox.roleMode,
        paceMode: vox.paceMode,
        playersCount: hydrated.participants.length,
        createdAt: hydrated.createdAt,
        room: hydrated,
      });
    }
  }

  return {
    ok: true,
    myOpenRoom,
    friendOpenRooms,
    openCount: (myOpenRoom ? 1 : 0) + friendOpenRooms.length,
  };
}


