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
  getMaxSeatsForGame,
  IDLE_ROOM_TTL_MS,
  isRoomIdleExpired,
  normalizeEchoMatchConfig,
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
import {
  applyMatchAction,
  createInitialMatchState,
  isValidMatchState,
  maybeAutoAdvanceMatchState,
  redactMatchStateForViewer,
} from './matchStateFsm.js';
import { handleSendFriendRequest, listFriendRequestsForUser } from './friendRequests.js';
import { maybePurgeEmptyRoom, purgeRoomAtomic } from './gameRoomPurge.js';
import {
  checkRoomCreateRateLimit,
  evaluateRoomCapacity,
  isZombieRoom,
  MAX_ROOM_SEATS,
  shouldKillRoomOnExit,
} from './zombieGuard.js';
import {
  JOIN_FAIL_LIMIT_PER_MIN,
  enforceConfigForRoomTier,
  getMaxSeatsForGameAndTier,
  isLobbyGuestAfk,
  normalizeRoomTier,
} from './ticketEconomy.js';
import {
  buildDeterministicCustomPack,
  sanitizeCustomIdea,
  stampEphemeralRoomNodes,
} from './customIdeaPack.js';
import {
  checkAndRecordGuestFreeJoin,
  debitHostTicketForMatchStart,
  ensureTicketWalletRow,
  mintSoloAuditPass,
  refundHostTicketIfZeroRounds,
  resolveAuditSigningSecret,
} from './ticketWallet.js';
import {
  gameInvites,
  gameMatchRounds,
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

async function hydrateRoom(roomRow, now = Date.now(), viewerUserId = null) {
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

  const roomCfg = safeParseJson(roomRow.configJson, {});
  const inWaitingLobby =
    (status === 'waiting' || status === 'active') &&
    roomCfg.phase !== 'playing' &&
    !roomCfg.matchStartedAt;
  const participants = [];
  let evictedAnyAfk = false;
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

    const pPayload = safeParseJson(p.payloadJson, {});
    let effectiveStatus = p.status;
    // Auto-Unready Guard (Rev 24): if a Ready guest went away/offline > 8s, revert to Not Ready
    if (
      inWaitingLobby &&
      shouldAutoUnreadyGuest({
        role: p.role,
        participantStatus: p.status,
        presenceState: pState.rawState,
        lastSeenAt: pState.lastSeenAt,
        serverNowMs: now,
      })
    ) {
      effectiveStatus = 'joined';
      pPayload.unreadyAt = now;
      await db
        .update(gameParticipants)
        .set({ status: 'joined', payloadJson: JSON.stringify(pPayload) })
        .where(eq(gameParticipants.participantKey, p.participantKey))
        .run()
        .catch(() => {});
    }

    // Lobby Seat-Squatting / AFK Eviction (v41.1): remove unready guests idle > 90s in lobby
    if (
      inWaitingLobby &&
      isLobbyGuestAfk({
        role: p.role,
        participantStatus: effectiveStatus,
        joinedAt: Number(pPayload?.joinedAt || 0),
        unreadyAt: Number(pPayload?.unreadyAt || 0),
        configUpdatedAt: Number(roomCfg.configUpdatedAt || 0),
        roomCreatedAt: Number(roomRow.createdAt || 0),
        nowMs: now,
      })
    ) {
      evictedAnyAfk = true;
      await cache
        .set(`kicked:${roomRow.roomCode}:${uid}`, 'AFK timeout (90s)', { ttl: 30 })
        .catch(() => {});
      await db
        .delete(gameParticipants)
        .where(eq(gameParticipants.participantKey, p.participantKey))
        .run()
        .catch(() => {});
      await db
        .update(userPresence)
        .set({ inRoomCode: null })
        .where(and(eq(userPresence.userId, uid), eq(userPresence.inRoomCode, roomRow.roomCode)))
        .run()
        .catch(() => {});
      continue;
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
      profileCardTheme: gp?.profileCardTheme || 'frost_glass',
      cardSlots: normalizeCardSlots(gp?.cardSlotsJson, gp?.profileCardTheme || 'frost_glass'),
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

  if (evictedAnyAfk && status === 'active' && participants.length <= 1) {
    status = 'waiting';
    await db
      .update(gameRooms)
      .set({ status: 'waiting' })
      .where(eq(gameRooms.roomCode, roomRow.roomCode))
      .run()
      .catch(() => {});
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

  const parsedMatchState = safeParseJson(roomRow.matchStateJson, null);
  const validMatchState = isValidMatchState(parsedMatchState) ? parsedMatchState : null;
  const projectedMatchState =
    validMatchState && viewerUserId !== null
      ? redactMatchStateForViewer(validMatchState, viewerUserId)
      : validMatchState;
  let rematchOffer = null;
  let rematchDeclinedBy = null;
  if (status === 'finished' || validMatchState?.phase === 'MATCH_FINISH') {
    const [rawOffer, rawDeclined] = await Promise.all([
      cache.get(`rematch:${roomRow.roomCode}`).catch(() => null),
      cache.get(`rematch_declined:${roomRow.roomCode}`).catch(() => null),
    ]);
    if (typeof rawOffer === 'string' && rawOffer !== 'LOCK') {
      rematchOffer = { roomCode: rawOffer, byUserId: '', expiresAt: 0 };
    } else if (rawOffer && typeof rawOffer === 'object' && typeof rawOffer.roomCode === 'string') {
      const exp = Number(rawOffer.expiresAt || 0);
      if (!exp || exp > now) {
        rematchOffer = {
          roomCode: rawOffer.roomCode,
          byUserId: String(rawOffer.byUserId || ''),
          byName: typeof rawOffer.byName === 'string' ? rawOffer.byName : undefined,
          expiresAt: exp,
        };
      }
    }
    if (rawDeclined && typeof rawDeclined === 'string') {
      rematchDeclinedBy = rawDeclined;
    } else if (rawDeclined && typeof rawDeclined === 'object' && typeof rawDeclined.byName === 'string') {
      rematchDeclinedBy = rawDeclined.byName;
    }
  }
  return {
    roomCode: roomRow.roomCode,
    gameId: roomRow.gameId,
    hostUserId: String(roomRow.hostUserId),
    networkMode: roomRow.networkMode,
    status,
    hostDisconnected,
    seed: Number(roomRow.seed),
    config: safeParseJson(roomRow.configJson, {}),
    matchState: projectedMatchState,
    rematchOffer,
    rematchDeclinedBy,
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

async function expireRoomIfIdle(roomRow, nowMs = Date.now(), ctx = {}) {
  if (!roomRow || !isRoomIdleExpired(roomRow, nowMs)) return roomRow;
  const code = roomRow.roomCode;
  const pRows = await db
    .select()
    .from(gameParticipants)
    .where(eq(gameParticipants.roomCode, code))
    .all()
    .catch(() => []);
  await refundHostTicketIfZeroRounds(
    db,
    { roomRow, participants: pRows || [], reason: 'room_idle_expired' },
    ctx,
    nowMs
  ).catch(() => {});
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

  // Anti-spam guard (Rev 47 Tranche 1): 4s cooldown + max 3 room creations per 60s
  const cdKey = `cd:createroom:${auth.telegramId}`;
  const rlKey = `rl:createroom:${auth.telegramId}`;
  const lastCreateRaw = await cache.get(cdKey).catch(() => 0);
  const recentRaw = await cache.get(rlKey).catch(() => 0);
  const rlCheck = checkRoomCreateRateLimit({
    recentCount: Number(recentRaw || 0),
    lastCreatedAt: Number(lastCreateRaw || 0),
    nowMs: now,
  });
  if (!rlCheck.allowed) {
    throw new EndpointError(
      rlCheck.reason === 'ROOM_COOLDOWN'
        ? `Please wait ${rlCheck.retryAfterSec}s before opening another room.`
        : 'Too many rooms created recently. Please wait a moment.',
      { code: rlCheck.reason }
    );
  }

  // Single-Active-Room Invariant: auto-purge user's own stale waiting rooms (<=1 member),
  // and block opening a second overlapping room while seated in an active 2/2 match.
  const myParts = await db
    .select()
    .from(gameParticipants)
    .where(eq(gameParticipants.userId, auth.telegramId))
    .all();
  for (const mp of myParts || []) {
    const rRow = await db
      .select()
      .from(gameRooms)
      .where(eq(gameRooms.roomCode, mp.roomCode))
      .get();
    if (!rRow || rRow.status === 'closed' || rRow.status === 'expired' || rRow.status === 'finished') {
      continue;
    }
    const members = await db
      .select()
      .from(gameParticipants)
      .where(eq(gameParticipants.roomCode, rRow.roomCode))
      .all();
    const isHostOld = Number(rRow.hostUserId) === auth.telegramId;
    if (isHostOld && (rRow.status === 'waiting' || (members || []).length <= 1)) {
      await purgeRoomAtomic(db, rRow.roomCode);
      continue;
    }
    if ((members || []).length >= MAX_ROOM_SEATS && rRow.status === 'active' && !payload.forceReplace) {
      throw new EndpointError(
        `Finish or close room ${rRow.roomCode} before creating a new one.`,
        { code: 'ALREADY_IN_ROOM' }
      );
    }
  }

  await cache.set(cdKey, String(now), { ttl: 10 }).catch(() => {});
  await cache.incr(rlKey, 1, { ttl: 60 }).catch(() => {});

  const gameId = String(payload.gameId || 'sandbox-ping').trim().slice(0, 64);
  const networkMode = payload.networkMode === 'realtime' ? 'realtime' : 'async';
  const rawConfig = payload.config && typeof payload.config === 'object' ? payload.config : {};
  const isSoloOnly = Boolean(
    payload.soloOnly || rawConfig.soloOnly || payload.soloPractice || rawConfig.soloPractice
  );

  // Silver / Golden Ticket Balance Pre-Check:
  // - Solo practice (soloOnly) is ALWAYS FREE (0 tickets) so 0-ticket players can complete daily Solo tasks!
  // - Multiplayer rooms check balance upfront and debit atomically on startGameRoom (unused lobbies never burn tickets).
  const { snap: hostWallet } = await ensureTicketWalletRow(db, auth.telegramId, now);
  const explicitTier = payload.roomTier || rawConfig.roomTier;
  let roomTier = isSoloOnly
    ? hostWallet.isPro
      ? 'gold'
      : 'silver'
    : explicitTier
    ? normalizeRoomTier(explicitTier)
    : hostWallet.isPro
    ? 'gold'
    : 'silver';

  if (!isSoloOnly) {
    if (roomTier === 'gold' && !hostWallet.isPro && hostWallet.goldenTickets < 1) {
      return {
        ok: false,
        errorCode: 'NO_GOLDEN_TICKETS',
        error: 'You need a Golden Ticket to open a Golden room.',
        wallet: hostWallet,
      };
    }
    if (roomTier === 'silver' && !hostWallet.isPro && hostWallet.silverTotal < 1) {
      if (payload.allowGoldFallback && hostWallet.goldenTickets >= 1) {
        roomTier = 'gold';
      } else {
        return {
          ok: false,
          errorCode: 'NO_SILVER_TICKETS',
          error: 'Out of Silver Tickets — watch a short ad, practice Solo free, or use a Golden Ticket.',
          wallet: hostWallet,
        };
      }
    }
  }

  const soloFields = isSoloOnly ? { soloOnly: true, soloPractice: true, maxSeats: 1 } : {};
  const config =
    gameId === 'vox-duel'
      ? {
          ...rawConfig,
          ...enforceConfigForRoomTier(gameId, normalizeVoxMatchConfig(rawConfig), roomTier),
          ...soloFields,
          configVersion: 1,
          updatedAt: now,
          configUpdatedAt: now,
        }
      : gameId === 'echo-arena'
      ? {
          ...rawConfig,
          ...enforceConfigForRoomTier(gameId, normalizeEchoMatchConfig(rawConfig), roomTier),
          ...soloFields,
          configVersion: 1,
          updatedAt: now,
          configUpdatedAt: now,
        }
      : {
          ...rawConfig,
          roomTier,
          maxSeats: isSoloOnly ? 1 : 2,
          ...soloFields,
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

  return { ok: true, room, wallet: hostWallet };
}

export async function handleGetGameRoom(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  await sweepZombieRooms(now).catch(() => {});
  const code = normalizeRoomCode(payload.roomCode || payload.code);
  if (!code) {
    throw new EndpointError('Missing room code', { code: 'INVALID_ROOM_CODE' });
  }
  const kickerName = await cache.get(`kicked:${code}:${auth.telegramId}`).catch(() => '');
  if (kickerName) {
    throw new EndpointError(`You were removed from room ${code} by ${kickerName}.`, {
      code: 'PLAYER_KICKED',
    });
  }
  let roomRow = await db
    .select()
    .from(gameRooms)
    .where(eq(gameRooms.roomCode, code))
    .get();
  if (!roomRow) {
    const closerName = await cache.get(`closed_by_host:${code}`).catch(() => '');
    if (closerName) {
      throw new EndpointError(`${closerName} closed this room.`, { code: 'ROOM_CLOSED' });
    }
    throw new EndpointError('Room not found', { code: 'ROOM_NOT_FOUND' });
  }
  roomRow = await expireRoomIfIdle(roomRow, now);
  if (!roomRow) {
    throw new EndpointError('Room has expired and was removed', { code: 'ROOM_EXPIRED' });
  }
  // Server Auto-Advance on Poll (Rev 36 Zero-Deadlock Guarantee)
  const rawMatchState = safeParseJson(roomRow.matchStateJson, null);
  if (isValidMatchState(rawMatchState) && roomRow.status === 'active') {
    const cfg = safeParseJson(roomRow.configJson, {});
    const auto = maybeAutoAdvanceMatchState(rawMatchState, cfg.manifest || null, now);
    if (auto.advanced) {
      const nextJson = JSON.stringify(auto.state);
      await db
        .update(gameRooms)
        .set({ matchStateJson: nextJson })
        .where(eq(gameRooms.roomCode, code))
        .run()
        .catch(() => {});
      roomRow = { ...roomRow, matchStateJson: nextJson };
    }
  }
  const room = await hydrateRoom(roomRow, now, auth.telegramId);
  return { ok: true, room };
}

export async function handleJoinGameRoom(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  await sweepZombieRooms(now).catch(() => {});

  // Brute-force room-code guessing protection (v41.1): max 5 failed join attempts / min per user
  const failKey = `rl:joinfail:${auth.telegramId}`;
  const prevFails = Number((await cache.get(failKey).catch(() => 0)) || 0);
  if (prevFails >= JOIN_FAIL_LIMIT_PER_MIN) {
    throw new EndpointError('Too many failed room attempts. Please wait a minute.', {
      code: 'JOIN_RATE_LIMITED',
    });
  }
  const recordJoinFail = async () => {
    await cache.set(failKey, String(prevFails + 1), { ttl: 60 }).catch(() => {});
  };

  const code = normalizeRoomCode(payload.roomCode || payload.code);
  if (!code) {
    await recordJoinFail();
    throw new EndpointError('Missing room code', { code: 'INVALID_ROOM_CODE' });
  }

  let roomRow = await db
    .select()
    .from(gameRooms)
    .where(eq(gameRooms.roomCode, code))
    .get();
  if (!roomRow) {
    await recordJoinFail();
    const closerName = await cache.get(`closed_by_host:${code}`).catch(() => '');
    if (closerName) {
      throw new EndpointError(`${closerName} closed this room.`, { code: 'ROOM_CLOSED' });
    }
    throw new EndpointError('Room not found', { code: 'ROOM_NOT_FOUND' });
  }
  if (roomRow.status === 'closed') {
    await recordJoinFail();
    await clearPresenceForRoom(code);
    throw new EndpointError('This room was closed by the host', { code: 'ROOM_CLOSED' });
  }
  roomRow = await expireRoomIfIdle(roomRow, now, ctx);
  if (!roomRow || roomRow.status === 'expired') {
    await recordJoinFail();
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
  if (!isHost) {
    const kickerName = await cache.get(`kicked:${code}:${auth.telegramId}`).catch(() => '');
    if (kickerName) {
      throw new EndpointError(
        `You were removed from room ${code} by ${kickerName}. Please wait a minute before rejoining.`,
        { code: 'PLAYER_KICKED' }
      );
    }
  }
  const firstJoinTransition = !existingP || existingP.status === 'invited';

  // Atomic per-game + roomTier seat concurrency guard (EchoArena Silver = 2P, EchoArena Gold = 4P, VoxDuel = 2P)
  const roomCfg = safeParseJson(roomRow.configJson, {});
  if (!isHost && roomCfg.soloOnly) {
    await recordJoinFail();
    throw new EndpointError('This is a Solo practice room.', { code: 'SOLO_ROOM_ONLY' });
  }
  const roomTier = normalizeRoomTier(roomCfg.roomTier);
  const roomMaxSeats = getMaxSeatsForGameAndTier(roomRow.gameId, roomTier);
  const currentMembers = await db
    .select()
    .from(gameParticipants)
    .where(eq(gameParticipants.roomCode, code))
    .all();
  const capCheck = evaluateRoomCapacity({
    participantUserIds: (currentMembers || []).map((m) => m.userId),
    joiningUserId: auth.telegramId,
    maxSeats: roomMaxSeats,
  });
  if (!capCheck.allow) {
    throw new EndpointError(
      roomRow.gameId === 'echo-arena' && roomTier === 'silver'
        ? 'This Silver room is full (2/2 players). Host can upgrade to a Golden Ticket for 4 players.'
        : `This room is full (${roomMaxSeats}/${roomMaxSeats} players).`,
      { code: 'ROOM_FULL' }
    );
  }

  // Viral Guest-Free Rule w/ Anti-Bot Cap: Guests join ANY Silver or Golden room FREE (up to 10/day)
  if (!isHost && !existingP) {
    const guestGate = await checkAndRecordGuestFreeJoin(db, auth.telegramId, code, now);
    if (!guestGate.ok) {
      throw new EndpointError(guestGate.error, { code: guestGate.errorCode });
    }
  }

  let acquiredSeatLock = false;
  const seatLockKey = `seatlock:${code}`;
  if (!existingP) {
    acquiredSeatLock = await cache
      .add(seatLockKey, String(auth.telegramId), { ttl: 4 })
      .catch(() => true);
    if (!acquiredSeatLock) {
      const holder = await cache.get(seatLockKey).catch(() => '');
      if (holder && String(holder) !== String(auth.telegramId)) {
        throw new EndpointError('This room is filling up right now — try again in a second.', {
          code: 'ROOM_FULL',
        });
      }
    }
  }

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
        payloadJson: JSON.stringify({ joinedAt: now }),
        submittedAt: null,
      })
      .run();

    // Defensive post-insert check guarantees zero >2 overbooking even if cache degraded
    const afterMembers = await db
      .select()
      .from(gameParticipants)
      .where(eq(gameParticipants.roomCode, code))
      .all();
    const afterUnique = Array.from(
      new Set((afterMembers || []).map((m) => String(m.userId)))
    );
    if (afterUnique.length > roomMaxSeats && !isHost) {
      const hostStr = String(roomRow.hostUserId);
      const nonHosts = afterUnique.filter((id) => id !== hostStr).sort();
      // Keep the earliest deterministic non-host survivors up to roomMaxSeats - 1
      const allowedNonHosts = nonHosts.slice(0, Math.max(0, roomMaxSeats - 1));
      if (!allowedNonHosts.includes(String(auth.telegramId))) {
        await db
          .delete(gameParticipants)
          .where(eq(gameParticipants.participantKey, pKey))
          .run()
          .catch(() => {});
        throw new EndpointError(`This room is full (${roomMaxSeats}/${roomMaxSeats} players).`, { code: 'ROOM_FULL' });
      }
    }
  } else if (existingP.status === 'invited') {
    const prevPayload = safeParseJson(existingP.payloadJson, {});
    await db
      .update(gameParticipants)
      .set({ status: 'joined', payloadJson: JSON.stringify({ ...prevPayload, joinedAt: now }) })
      .where(eq(gameParticipants.participantKey, pKey))
      .run();
  }

  if (!isHost) {
    // Auto-resume match if this guest previously left during an active paused round (Rev 48 Tranche 2)
    const currMs = safeParseJson(roomRow.matchStateJson, null);
    if (isValidMatchState(currMs) && currMs.paused === true) {
      const cfg = safeParseJson(roomRow.configJson, {});
      const resumed = applyMatchAction({
        state: currMs,
        manifest: cfg.manifest || null,
        action: 'resume_match',
        payload: {},
        callerId: auth.telegramId,
        participantIds: [String(roomRow.hostUserId), String(auth.telegramId)],
        nowMs: now,
      });
      if (resumed.changed && resumed.state) {
        await db
          .update(gameRooms)
          .set({ matchStateJson: JSON.stringify(resumed.state) })
          .where(eq(gameRooms.roomCode, code))
          .run()
          .catch(() => {});
      }
    }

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
    const closerName = await cache.get(`closed_by_host:${code}`).catch(() => '');
    if (closerName) {
      throw new EndpointError(`${closerName} closed this room.`, { code: 'ROOM_CLOSED' });
    }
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
    const pRows = await db
      .select()
      .from(gameParticipants)
      .where(eq(gameParticipants.roomCode, code))
      .all()
      .catch(() => []);
    const refundRes = await refundHostTicketIfZeroRounds(
      db,
      { roomRow, participants: pRows || [], reason: 'host_closed_room' },
      ctx,
      now
    ).catch(() => ({ refunded: false }));
    // Clear any rematch offer banner tied to this room before purging
    const cfg = safeParseJson(roomRow.configJson, {});
    const oldRematchCode =
      normalizeRoomCode(cfg?.isRematchFrom || '') ||
      normalizeRoomCode((await cache.get(`rematch_from:${code}`).catch(() => '')) || '');
    // Mark short-lived host-close reason so guests polling get ROOM_CLOSED naming the host (Rev 48)
    await cache
      .set(`closed_by_host:${code}`, auth.firstName || 'Host', { ttl: 90 })
      .catch(() => {});
    // Hard-delete room + signals + invites + participants + clear presence immediately
    await purgeRoomAtomic(db, code, { oldRoomCode: oldRematchCode });
    return {
      ok: true,
      closed: true,
      purged: true,
      status: 'closed',
      closedAt: now,
      role: 'host',
      roomCode: code,
      ticketRefunded: Boolean(refundRes?.refunded),
      refundTier: refundRes?.tier || undefined,
      refundMessage: refundRes?.refunded ? refundRes.message : undefined,
      wallet: refundRes?.wallet || undefined,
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
    const now = Date.now();
    const pRows = await db
      .select()
      .from(gameParticipants)
      .where(eq(gameParticipants.roomCode, code))
      .all()
      .catch(() => []);
    const refundRes = await refundHostTicketIfZeroRounds(
      db,
      { roomRow, participants: pRows || [], reason: 'host_left_room' },
      ctx,
      now
    ).catch(() => ({ refunded: false }));
    // Host Exit Kill: leaving as host immediately terminates the room for everyone
    await cache
      .set(`closed_by_host:${code}`, auth.firstName || 'Host', { ttl: 90 })
      .catch(() => {});
    await purgeRoomAtomic(db, code);
    return {
      ok: true,
      closed: true,
      purged: true,
      status: 'closed',
      role: 'host',
      roomCode: code,
      ticketRefunded: Boolean(refundRes?.refunded),
      refundTier: refundRes?.tier || undefined,
      refundMessage: refundRes?.refunded ? refundRes.message : undefined,
      wallet: refundRes?.wallet || undefined,
    };
  }

  // Rev 48 Tranche 2: if guest leaves during an active match, pause the match & freeze its timer
  const leaveNow = Date.now();
  let paused = false;
  if (roomRow && roomRow.status === 'active') {
    const currMs = safeParseJson(roomRow.matchStateJson, null);
    if (
      isValidMatchState(currMs) &&
      !currMs.paused &&
      currMs.phase !== 'LOBBY_READY' &&
      currMs.phase !== 'MATCH_FINISH'
    ) {
      const cfg = safeParseJson(roomRow.configJson, {});
      const pausedRes = applyMatchAction({
        state: currMs,
        manifest: cfg.manifest || null,
        action: 'pause_match',
        payload: { name: auth.firstName || 'Opponent' },
        callerId: auth.telegramId,
        participantIds: [String(roomRow.hostUserId), String(auth.telegramId)],
        nowMs: leaveNow,
      });
      if (pausedRes.changed && pausedRes.state) {
        paused = true;
        await db
          .update(gameRooms)
          .set({ matchStateJson: JSON.stringify(pausedRes.state) })
          .where(eq(gameRooms.roomCode, code))
          .run()
          .catch(() => {});
      }
    }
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
    if (roomRow) {
      await refundHostTicketIfZeroRounds(
        db,
        { roomRow, participants: remaining || [], reason: 'room_emptied' },
        ctx,
        leaveNow
      ).catch(() => {});
    }
    await purgeRoomAtomic(db, code);
    purged = true;
  } else {
    purged = await maybePurgeEmptyRoom(code, Date.now(), { checkRejoinGrace: false });
  }
  return {
    ok: true,
    closed: purged,
    purged,
    paused,
    status: purged ? 'closed' : paused ? 'paused' : 'left',
    role: 'guest',
    roomCode: code,
  };
}

/**
 * Host-Only Kick Authority (Rev 50 Tranche 1):
 * Removes a guest from the room, clears their presence & pending invites, sets a 90s
 * kick marker so the guest immediately receives PLAYER_KICKED and cannot insta-rejoin,
 * and either reopens lobby (waiting 1/2) or pauses an active match cleanly.
 */
export async function handleKickGamePlayer(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  const code = normalizeRoomCode(payload.roomCode || payload.code);
  const targetUserId = Number(payload.targetUserId || 0);
  if (!code || !Number.isFinite(targetUserId) || targetUserId <= 0) {
    throw new EndpointError('Invalid room or player ID.', { code: 'INVALID_KICK' });
  }

  const roomRow = await db.select().from(gameRooms).where(eq(gameRooms.roomCode, code)).get();
  if (!roomRow) {
    throw new EndpointError('Room not found.', { code: 'ROOM_NOT_FOUND' });
  }
  if (Number(roomRow.hostUserId) !== auth.telegramId) {
    throw new EndpointError('Only the room host can remove players.', { code: 'HOST_ONLY' });
  }
  if (targetUserId === auth.telegramId) {
    throw new EndpointError('Use Close Room to end your own room.', { code: 'INVALID_KICK' });
  }

  const targetPart = await db
    .select()
    .from(gameParticipants)
    .where(eq(gameParticipants.participantKey, `${code}:${targetUserId}`))
    .get();
  if (!targetPart) {
    return { ok: true, kicked: false, room: await hydrateRoom(roomRow, now) };
  }

  await cache
    .set(`kicked:${code}:${targetUserId}`, auth.firstName || 'Host', { ttl: 90 })
    .catch(() => {});
  await db
    .delete(gameParticipants)
    .where(eq(gameParticipants.participantKey, `${code}:${targetUserId}`))
    .run()
    .catch(() => {});
  await db
    .update(userPresence)
    .set({ inRoomCode: null })
    .where(and(eq(userPresence.userId, targetUserId), eq(userPresence.inRoomCode, code)))
    .run()
    .catch(() => {});
  await db
    .update(gameInvites)
    .set({ status: 'expired' })
    .where(
      and(
        eq(gameInvites.roomCode, code),
        eq(gameInvites.targetUserId, targetUserId),
        eq(gameInvites.status, 'pending')
      )
    )
    .run()
    .catch(() => {});

  const currMs = safeParseJson(roomRow.matchStateJson, null);
  const inActiveMatch = Boolean(
    isValidMatchState(currMs) &&
      currMs.phase !== 'LOBBY_READY' &&
      currMs.phase !== 'MATCH_FINISH'
  );
  if (inActiveMatch && !currMs.paused) {
    const cfg = safeParseJson(roomRow.configJson, {});
    const pausedRes = applyMatchAction({
      state: currMs,
      manifest: cfg.manifest || null,
      action: 'pause_match',
      payload: { name: 'Removed player' },
      callerId: auth.telegramId,
      participantIds: [String(roomRow.hostUserId)],
      nowMs: now,
    });
    if (pausedRes.changed && pausedRes.state) {
      await db
        .update(gameRooms)
        .set({ matchStateJson: JSON.stringify(pausedRes.state) })
        .where(eq(gameRooms.roomCode, code))
        .run()
        .catch(() => {});
    }
  } else if (roomRow.status === 'active' && !inActiveMatch) {
    // Return lobby cleanly to Waiting (1/2) so another friend can take the seat
    await db
      .update(gameRooms)
      .set({ status: 'waiting' })
      .where(eq(gameRooms.roomCode, code))
      .run()
      .catch(() => {});
  }

  const updatedRow = await db.select().from(gameRooms).where(eq(gameRooms.roomCode, code)).get();
  return {
    ok: true,
    kicked: true,
    room: updatedRow ? await hydrateRoom(updatedRow, now) : null,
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
    const closerName = await cache.get(`closed_by_host:${code}`).catch(() => '');
    if (closerName) {
      throw new EndpointError(`${closerName} closed this room.`, { code: 'ROOM_CLOSED' });
    }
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
  const prevPayload = safeParseJson(existingP.payloadJson, {});
  const nextPayload =
    nextStatus === 'joined'
      ? { ...prevPayload, unreadyAt: Date.now() }
      : prevPayload;
  await db
    .update(gameParticipants)
    .set({
      status: nextStatus,
      readyConfigVersion: nextReadyConfigVersion,
      payloadJson: JSON.stringify(nextPayload),
    })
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

const DEFAULT_VOX_AUDIT_BASE_URL = 'https://premium-academic-vox-audit.a7flowdzd.workers.dev';
const CUSTOM_PACK_COOLDOWN_SEC = 10;
const CUSTOM_PACK_DAILY_CAP = 20;

function formatCustomIdeaRejection(reason) {
  if (reason === 'unsafe') {
    return 'Please choose a respectful, classroom-safe debate idea.';
  }
  if (reason === 'gibberish') {
    return 'Please write a clear English debate idea (3-12 words).';
  }
  return 'Write at least 3 words to build a multi-round debate.';
}

async function resolveCustomTopicsForStart({
  ctx,
  userId,
  roomCode,
  idea,
  ladder,
  domainHint,
  totalRounds,
  now,
}) {
  const sanitized = sanitizeCustomIdea(idea);
  if (!sanitized.ok) {
    return {
      ok: false,
      errorCode: 'CUSTOM_IDEA_REJECTED',
      error: formatCustomIdeaRejection(sanitized.reason),
    };
  }

  let workerBase = DEFAULT_VOX_AUDIT_BASE_URL;
  try {
    const env = (ctx && ctx.env) || (typeof process !== 'undefined' && process.env ? process.env : {});
    if (env.VOX_AUDIT_URL) {
      workerBase = String(env.VOX_AUDIT_URL).trim().replace(/\/+$/, '');
    }
  } catch {
    // keep default worker url
  }

  const secret = await resolveAuditSigningSecret(ctx).catch(() => '');
  const dayKey = new Date(now).toISOString().slice(0, 10);
  const cdKey = `cp_cd:${userId}`;
  const dayCountKey = `cp_day:${userId}:${dayKey}`;

  // Try Worker /custom-pack first (24h Edge Cache -> fast HITs skip cooldown & daily cap!)
  if (secret && workerBase && typeof fetch === 'function') {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 4500) : null;
    try {
      const resp = await fetch(`${workerBase}/custom-pack`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Pack-Secret': secret,
        },
        body: JSON.stringify({
          idea: sanitized.text,
          ladder,
          domainHint: domainHint && domainHint !== 'all' ? domainHint : undefined,
          rounds: totalRounds,
          userId: String(userId),
        }),
        signal: controller ? controller.signal : undefined,
      });
      if (resp.ok) {
        const cacheStatus = String(resp.headers?.get?.('X-Custom-Pack-Cache') || '').toUpperCase();
        const data = await resp.json();
        if (data && data.ok) {
          if (data.safe === false) {
            return {
              ok: false,
              errorCode: 'CUSTOM_IDEA_REJECTED',
              error: formatCustomIdeaRejection(data.reason),
            };
          }
          if (cacheStatus !== 'HIT' && data.source === 'gemini') {
            await cache.set(cdKey, String(now), { ttl: CUSTOM_PACK_COOLDOWN_SEC }).catch(() => {});
            const prevDay = Number((await cache.get(dayCountKey).catch(() => 0)) || 0);
            await cache.set(dayCountKey, String(prevDay + 1), { ttl: 86_400 }).catch(() => {});
          }
          if (Array.isArray(data.rounds) && data.rounds.length > 0) {
            return {
              ok: true,
              source: data.source || 'gemini',
              cacheStatus: cacheStatus || 'MISS',
              customPreviewTitles: data.rounds
                .map((r) => String(r?.title || '').trim())
                .filter(Boolean)
                .slice(0, 6),
              customTopics: stampEphemeralRoomNodes({
                rounds: data.rounds,
                roomCode,
                totalRounds,
                domainHint,
                ladder,
              }),
            };
          }
        }
      }
    } catch {
      // Fall through to instant local deterministic pack below
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // Zero-deadlock rate-limited fallback on server (never blocks valid Golden match start!)
  const inCd = await cache.get(cdKey).catch(() => null);
  const prevDay = Number((await cache.get(dayCountKey).catch(() => 0)) || 0);
  if (!inCd && prevDay >= CUSTOM_PACK_DAILY_CAP) {
    // Still serve deterministic local arc so the user isn't trapped; just skip AI calls
  }
  const fb = buildDeterministicCustomPack({ idea: sanitized.text, ladder });
  if (!fb.safe) {
    return {
      ok: false,
      errorCode: 'CUSTOM_IDEA_REJECTED',
      error: formatCustomIdeaRejection(fb.reason),
    };
  }
  return {
    ok: true,
    source: 'fallback',
    cacheStatus: 'BYPASS',
    customPreviewTitles: fb.rounds
      .map((r) => String(r?.title || '').trim())
      .filter(Boolean)
      .slice(0, 6),
    customTopics: stampEphemeralRoomNodes({
      rounds: fb.rounds,
      roomCode,
      totalRounds,
      domainHint,
      ladder,
    }),
  };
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
    const closerName = await cache.get(`closed_by_host:${code}`).catch(() => '');
    if (closerName) {
      throw new EndpointError(`${closerName} closed this room.`, { code: 'ROOM_CLOSED' });
    }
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
  const isEchoArena = roomRow.gameId === 'echo-arena';
  const guests = (participants || []).filter((p) => Number(p.userId) !== auth.telegramId);
  const guest = guests[0] || null;
  if (guests.length > 0 && !payload.soloMode) {
    const checkList = isEchoArena ? guests : guest ? [guest] : [];
    const staleGuests = checkList.filter(
      (g) =>
        g.status !== 'submitted' &&
        (g.status !== 'ready' || Number(g.readyConfigVersion || 0) !== expectedConfigVersion)
    );
    if (staleGuests.length > 0) {
      let configChanged = false;
      for (const g of staleGuests) {
        if (g.status === 'ready' && Number(g.readyConfigVersion || 0) !== expectedConfigVersion) {
          configChanged = true;
          await db
            .update(gameParticipants)
            .set({ status: 'joined', readyConfigVersion: 0 })
            .where(eq(gameParticipants.participantKey, g.participantKey))
            .run()
            .catch(() => {});
        }
      }
      return {
        ok: false,
        errorCode: 'CONFIG_CHANGED_WAIT_READY',
        error: configChanged
          ? isEchoArena
            ? 'Match rules changed — waiting for players to confirm Ready.'
            : 'Match rules changed — waiting for your opponent to confirm Ready.'
          : isEchoArena
          ? `Waiting for ${staleGuests.length} player${staleGuests.length === 1 ? '' : 's'} to tap Ready.`
          : 'Wait for your opponent to tap Ready first.',
        room: await hydrateRoom(roomRow, now),
      };
    }
  }
  const matchSeed = generateCryptoSeed();
  const isSoloRun = guests.length === 0 || Boolean(payload.soloMode) || Boolean(cfg.soloOnly);
  const requestedRoomTier = normalizeRoomTier(cfg.roomTier);
  const enforcedCfg = enforceConfigForRoomTier(roomRow.gameId, cfg, requestedRoomTier);
  const preNormalizedVox = normalizeVoxMatchConfig(enforcedCfg);

  // Resolve & safety-check Custom Debate Idea BEFORE ticket debit (0 zombie topics, 0 lost tickets on reject!)
  let resolvedCustomTopics = null;
  let resolvedCustomPreviewTitles = null;
  if (
    roomRow.gameId === 'vox-duel' &&
    !isSoloRun &&
    requestedRoomTier === 'gold' &&
    preNormalizedVox.customIdea
  ) {
    const packRes = await resolveCustomTopicsForStart({
      ctx,
      userId: auth.telegramId,
      roomCode: code,
      idea: preNormalizedVox.customIdea,
      ladder: preNormalizedVox.ladderMode,
      domainHint: preNormalizedVox.topicCategory,
      totalRounds: preNormalizedVox.totalRounds,
      now,
    });
    if (!packRes.ok) {
      return {
        ok: false,
        errorCode: packRes.errorCode || 'CUSTOM_IDEA_REJECTED',
        error: packRes.error || 'Please choose a different custom debate idea.',
        room: await hydrateRoom(roomRow, now),
      };
    }
    resolvedCustomTopics = packRes.customTopics;
    resolvedCustomPreviewTitles = packRes.customPreviewTitles || null;
  }

  let effectiveRoomTier = requestedRoomTier;
  let auditPass = null;
  let updatedWallet = null;
  let ticketDebitReceipt = null;

  if (!isSoloRun) {
    // Host-Pays Atomic Ticket Debit + Signed HMAC auditPass for all seated players (Guests ride FREE!)
    const debitRes = await debitHostTicketForMatchStart(
      db,
      {
        hostUserId: auth.telegramId,
        roomCode: code,
        gameId: roomRow.gameId,
        roomTier: requestedRoomTier,
        matchSeq: expectedConfigVersion,
        participantUserIds: (participants || []).map((p) => p.userId),
        maxRounds: enforcedCfg.totalRounds || (isEchoArena ? 3 : 2),
      },
      ctx,
      now
    );
    if (!debitRes.ok) {
      return {
        ok: false,
        errorCode: debitRes.errorCode,
        error: debitRes.error,
        wallet: debitRes.wallet,
        room: await hydrateRoom(roomRow, now),
      };
    }
    effectiveRoomTier = debitRes.effectiveTier;
    auditPass = debitRes.auditPass;
    updatedWallet = debitRes.wallet;
    ticketDebitReceipt = debitRes.ticketDebit || null;
  } else {
    // Solo practice: 0 tickets spent, receives signed Silver pass (or Gold if PRO) so Solo never drains Gemini Audio
    const soloPass = await mintSoloAuditPass(
      db,
      {
        userId: auth.telegramId,
        roomCode: code,
        gameId: roomRow.gameId,
        maxRounds: enforcedCfg.totalRounds || (isEchoArena ? 3 : 2),
      },
      ctx,
      now
    );
    effectiveRoomTier = soloPass.effectiveTier;
    auditPass = soloPass.auditPass;
    updatedWallet = soloPass.wallet;
  }

  const finalEnforced = enforceConfigForRoomTier(roomRow.gameId, cfg, effectiveRoomTier);
  const normalizedVox = normalizeVoxMatchConfig(finalEnforced);
  let avgTheta = null;
  let recentTopicIds = [];
  if (roomRow.gameId === 'vox-duel' && guest && !payload.soloMode) {
    const hostUid = Number(roomRow.hostUserId);
    const guestUid = Number(guest.userId);
    const hostGp = await db.select().from(gameProfiles).where(eq(gameProfiles.userId, hostUid)).get();
    const guestGp = await db.select().from(gameProfiles).where(eq(gameProfiles.userId, guestUid)).get();
    const hT = Number.isFinite(Number(hostGp?.skillTheta)) ? Number(hostGp.skillTheta) : BIRDBRAIN_PARAMS.defaultTheta;
    const gT = Number.isFinite(Number(guestGp?.skillTheta)) ? Number(guestGp.skillTheta) : BIRDBRAIN_PARAMS.defaultTheta;
    avgTheta = Number(((hT + gT) / 2).toFixed(3));
    // Server-merged H_recent (H_p1 U H_p2) so both peers draw identical anti-repeat topics deterministically
    const recentRows = await db
      .select({ topicId: gameMatchRounds.topicId })
      .from(gameMatchRounds)
      .where(
        or(
          eq(gameMatchRounds.askerId, hostUid),
          eq(gameMatchRounds.answererId, hostUid),
          eq(gameMatchRounds.askerId, guestUid),
          eq(gameMatchRounds.answererId, guestUid)
        )
      )
      .orderBy(desc(gameMatchRounds.id))
      .limit(24)
      .all()
      .catch(() => []);
    recentTopicIds = Array.from(
      new Set((recentRows || []).map((r) => String(r?.topicId || '').trim()).filter(Boolean))
    );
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
          ladderMode: normalizedVox.ladderMode,
          customIdea: normalizedVox.customIdea,
          customTopics: resolvedCustomTopics,
          customPreviewTitles: resolvedCustomPreviewTitles,
          avgTheta,
          topicCategory: normalizedVox.topicCategory,
          recentTopicIds,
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
    ...finalEnforced,
    roomTier: effectiveRoomTier,
    auditPass: auditPass || undefined,
    ticketDebit: ticketDebitReceipt || undefined,
    phase: 'playing',
    matchStartedAt: now,
    updatedAt: now,
    soloPractice: !guest && Boolean(payload.soloMode),
    ...(isEchoArena ? { configVersion: expectedConfigVersion + 1 } : {}),
    ...(manifest
      ? {
          manifest,
          turnCursor: initialCursor,
          liveTurnState: initialLiveTurnState,
        }
      : {}),
  };

  const initialMatchState = manifest
    ? createInitialMatchState({
        manifest,
        seats: [String(roomRow.hostUserId), String(guest?.userId || roomRow.hostUserId)],
        totalRounds: normalizedVox.totalRounds,
        nowMs: now,
      })
    : null;

  await db
    .update(gameRooms)
    .set({
      status: 'active',
      seed: manifest ? matchSeed : roomRow.seed,
      configJson: JSON.stringify(nextConfig),
      ...(initialMatchState ? { matchStateJson: JSON.stringify(initialMatchState) } : {}),
    })
    .where(eq(gameRooms.roomCode, code))
    .run();

  const notifyTargets = (isEchoArena ? guests : guest ? [guest] : []).filter(
    (target) =>
      target &&
      String(target.userId) !== String(roomRow.hostUserId) &&
      String(target.userId) !== String(auth.telegramId)
  );
  for (const target of notifyTargets) {
    await notifyTelegramUser(
      target.userId,
      `<b>${escapeHtml(auth.firstName)}</b> started your match in room <code>${code}</code>. Tap below to play.`,
      code
    );
  }

  const updatedRow = await db
    .select()
    .from(gameRooms)
    .where(eq(gameRooms.roomCode, code))
    .get();
  return { ok: true, room: await hydrateRoom(updatedRow, now, auth.telegramId), wallet: updatedWallet };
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
    const closerName = await cache.get(`closed_by_host:${code}`).catch(() => '');
    if (closerName) {
      throw new EndpointError(`${closerName} closed this room.`, { code: 'ROOM_CLOSED' });
    }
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

  const isEcho = roomRow.gameId === 'echo-arena';
  const currentTier = normalizeRoomTier(existingCfg.roomTier);
  const targetTier = payload.roomTier !== undefined ? normalizeRoomTier(payload.roomTier) : currentTier;
  const { snap: hostWallet } = await ensureTicketWalletRow(db, auth.telegramId, now);

  if (targetTier === 'gold' && !hostWallet.isPro && hostWallet.goldenTickets < 1) {
    return {
      ok: false,
      error: 'Unlock a Golden Ticket to enable Full Squad, 6 Rounds, Pro & Accents.',
      errorCode: 'NO_GOLDEN_TICKETS',
      wallet: hostWallet,
      room: await hydrateRoom(roomRow, now),
    };
  }

  if (targetTier === 'silver' && currentTier === 'gold') {
    const seatedNow = await db
      .select()
      .from(gameParticipants)
      .where(eq(gameParticipants.roomCode, code))
      .all();
    if ((seatedNow || []).length > 2) {
      return {
        ok: false,
        error: 'Silver rooms allow up to 2 players. Remove extra players or keep Golden.',
        errorCode: 'TOO_MANY_PLAYERS_FOR_SILVER',
        wallet: hostWallet,
        room: await hydrateRoom(roomRow, now),
      };
    }
  }

  // Reject Gold-only customizations explicitly when host is still on Silver tier
  if (targetTier === 'silver' && !hostWallet.isPro) {
    const wantsGoldOnly = isEcho
      ? (payload.totalRounds !== undefined && Number(payload.totalRounds) > 3) ||
        payload.difficulty === 'pro' ||
        payload.accentFilter === 'US' ||
        payload.accentFilter === 'UK'
      : (payload.totalRounds !== undefined && Number(payload.totalRounds) > 3) ||
        payload.paceMode === 'blitz' ||
        payload.ladderMode === 'pro' ||
        Boolean(typeof payload.customIdea === 'string' && payload.customIdea.trim().length > 0);
    if (wantsGoldOnly) {
      return {
        ok: false,
        error: 'Switch to a Golden Ticket to unlock this setting.',
        errorCode: 'GOLD_REQUIRED_FOR_OPTION',
        wallet: hostWallet,
        room: await hydrateRoom(roomRow, now),
      };
    }
  }

  const mergedRaw = isEcho
    ? {
        totalRounds: payload.totalRounds ?? existingCfg.totalRounds,
        difficulty: payload.difficulty ?? existingCfg.difficulty,
        displayMode: payload.displayMode ?? existingCfg.displayMode,
        accentFilter: payload.accentFilter ?? existingCfg.accentFilter,
      }
    : {
        totalRounds: payload.totalRounds ?? existingCfg.totalRounds,
        roleMode: payload.roleMode ?? existingCfg.roleMode,
        paceMode: payload.paceMode ?? existingCfg.paceMode,
        ladderMode: payload.ladderMode ?? existingCfg.ladderMode,
        topicCategory: payload.topicCategory ?? existingCfg.topicCategory,
        customIdea: payload.customIdea ?? existingCfg.customIdea,
      };
  const baseNormalized = isEcho ? normalizeEchoMatchConfig(mergedRaw) : normalizeVoxMatchConfig(mergedRaw);
  const normalized = enforceConfigForRoomTier(roomRow.gameId, baseNormalized, targetTier);
  const changed = isEcho
    ? currentTier !== targetTier ||
      Number(existingCfg.totalRounds || 3) !== normalized.totalRounds ||
      String(existingCfg.difficulty || 'normal') !== normalized.difficulty ||
      String(existingCfg.displayMode || 'progressive') !== normalized.displayMode ||
      String(existingCfg.accentFilter || 'mixed') !== normalized.accentFilter
    : currentTier !== targetTier ||
      Number(existingCfg.totalRounds || 2) !== normalized.totalRounds ||
      String(existingCfg.roleMode || 'one_by_one') !== normalized.roleMode ||
      String(existingCfg.paceMode || 'classic') !== normalized.paceMode ||
      String(existingCfg.ladderMode || 'standard') !== normalized.ladderMode ||
      String(existingCfg.topicCategory || 'all') !== normalized.topicCategory ||
      String(existingCfg.customIdea || '').trim().replace(/\s+/g, ' ').slice(0, 96) !== normalized.customIdea;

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
 * Server-Authoritative 8-State MatchState Action Handler (Revision 36):
 * Actions: submit_turn | advance_phase | ready_next_round | extend_result_hold | set_sub_step
 * All transitions are idempotent (expectedSeq) and auto-advance expired states first.
 */
export async function handleMatchAction(ctx, payload = {}) {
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
  let currState = safeParseJson(roomRow.matchStateJson, null);
  if (!isValidMatchState(currState)) {
    if (manifest) {
      currState = createInitialMatchState({
        manifest,
        seats: manifest.seats || participantIds,
        totalRounds: manifest.totalRounds || cfg.totalRounds || 1,
        nowMs: now,
      });
    } else {
      return { ok: false, errorCode: 'NO_MATCH_STATE', error: 'Match state not initialized.' };
    }
  }

  if (String(payload.action || '') === 'resume_match' && participantIds.length < MAX_ROOM_SEATS) {
    return {
      ok: false,
      changed: false,
      errorCode: 'OPPONENT_AWAY',
      error: 'Waiting for your opponent to rejoin the room.',
      matchState: currState,
    };
  }

  const res = applyMatchAction({
    state: currState,
    manifest,
    action: String(payload.action || ''),
    payload,
    callerId: auth.telegramId,
    participantIds,
    nowMs: now,
  });

  if (res.changed && res.state) {
    await db
      .update(gameRooms)
      .set({ matchStateJson: JSON.stringify(res.state) })
      .where(eq(gameRooms.roomCode, code))
      .run();
  }

  const rawOutState = res.state || currState;
  return {
    ok: Boolean(res.ok),
    changed: Boolean(res.changed),
    idempotent: Boolean(res.idempotent),
    errorCode: res.errorCode,
    error: res.error,
    matchState: redactMatchStateForViewer(rawOutState, auth.telegramId),
  };
}

/**
 * Anti-Zombie Room Reaper (Revision 28):
 * Automatically purges stale waiting (>3m without host heartbeat), stale playing (>15m),
 * and zero-member rooms, clearing in_room_code pointers and cancelling pending invites.
 */
const ZOMBIE_SWEEP_CACHE_KEY = 'zombie_sweep_ts';
const ZOMBIE_SWEEP_THROTTLE_MS = 45 * 1000; // 45s read-side throttle prevents SQLite write-lock storms
const ZOMBIE_ACTIVE_SKIP_MS = 5 * 60 * 1000; // Skip N+1 queries for healthy rooms active in last 5m
const ZOMBIE_SWEEP_BATCH_CAP = 20;
const REMATCH_OFFLINE_SWEEP_MS = 60 * 1000; // Purge unstarted 0/2 offline rematch rooms after 60s

export async function sweepZombieRooms(nowMs = Date.now(), options = {}) {
  if (!options.force) {
    try {
      const lastRaw = await cache.get(ZOMBIE_SWEEP_CACHE_KEY);
      const lastTs = Number(lastRaw || 0);
      if (lastTs > 0 && nowMs - lastTs < ZOMBIE_SWEEP_THROTTLE_MS) {
        return { reaped: 0, throttled: true };
      }
      await cache.set(ZOMBIE_SWEEP_CACHE_KEY, String(nowMs), { ttl: 90 });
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
  let checked = 0;
  for (const row of activeRows) {
    if (checked >= ZOMBIE_SWEEP_BATCH_CAP) break;
    const cfg = safeParseJson(row.configJson, {});
    const roomUpdatedAt = Math.max(
      Number(cfg?.liveTurnState?.updatedAt || 0),
      Number(cfg?.configUpdatedAt || 0),
      Number(cfg?.updatedAt || 0),
      Number(row.createdAt || 0)
    );
    // Skip N+1 SQLite reads for clearly fresh healthy rooms (except waiting rematch rooms >= 60s)
    const ageSinceActivity = nowMs - roomUpdatedAt;
    const isRematchRoom = Boolean(
      cfg?.isRematchFrom || (await cache.get(`rematch_from:${row.roomCode}`).catch(() => null))
    );
    const waitingSkipMs = isRematchRoom ? REMATCH_OFFLINE_SWEEP_MS : 3 * 60 * 1000;
    if (
      (row.status === 'waiting' && ageSinceActivity < waitingSkipMs) ||
      (row.status === 'active' && ageSinceActivity < ZOMBIE_ACTIVE_SKIP_MS)
    ) {
      continue;
    }
    checked += 1;
    const participants = await db
      .select()
      .from(gameParticipants)
      .where(eq(gameParticipants.roomCode, row.roomCode))
      .all();
    if (row.status === 'waiting' && isRematchRoom && ageSinceActivity >= REMATCH_OFFLINE_SWEEP_MS) {
      let anyParticipantOnline = false;
      for (const p of participants || []) {
        const pr = await db
          .select()
          .from(userPresence)
          .where(eq(userPresence.userId, p.userId))
          .get();
        if (
          pr &&
          pr.presenceState !== 'offline' &&
          Number(pr.lastSeenAt || 0) > 0 &&
          nowMs - Number(pr.lastSeenAt || 0) <= REMATCH_OFFLINE_SWEEP_MS
        ) {
          anyParticipantOnline = true;
          break;
        }
      }
      if (!anyParticipantOnline) {
        const oldRematchCode =
          normalizeRoomCode(cfg?.isRematchFrom || '') ||
          normalizeRoomCode((await cache.get(`rematch_from:${row.roomCode}`).catch(() => '')) || '');
        await refundHostTicketIfZeroRounds(
          db,
          { roomRow: row, participants: participants || [], reason: 'rematch_room_offline_reaped' },
          {},
          nowMs
        ).catch(() => {});
        await purgeRoomAtomic(db, row.roomCode, { oldRoomCode: oldRematchCode });
        reaped += 1;
        continue;
      }
    }
    const hostPresence = await db
      .select()
      .from(userPresence)
      .where(eq(userPresence.userId, row.hostUserId))
      .get();
    const check = isZombieRoom({
      status: row.status,
      hostLastSeenAt: Number(hostPresence?.lastSeenAt || 0),
      roomCreatedAt: Number(row.createdAt || 0),
      roomUpdatedAt,
      participantCount: (participants || []).length,
      nowMs,
    });
    if (check.zombie) {
      await refundHostTicketIfZeroRounds(
        db,
        { roomRow: row, participants: participants || [], reason: 'zombie_room_reaped' },
        {},
        nowMs
      ).catch(() => {});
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

  const myPartRows = await db
    .select()
    .from(gameParticipants)
    .where(eq(gameParticipants.userId, uid))
    .all();
  const myRoomCodeSet = new Set((myPartRows || []).map((p) => String(p.roomCode)));

  let myOpenRoom = null;
  const friendOpenRooms = [];
  for (const r of openRows || []) {
    const hostId = Number(r.hostUserId);
    const isMine = hostId === uid || myRoomCodeSet.has(String(r.roomCode));
    const isFriendRoom = friendIdSet.has(hostId) && !isMine;
    if (!isMine && !isFriendRoom) continue;

    const hydrated = await hydrateRoom(r, now);
    const cfg = hydrated.config || {};
    const vox = normalizeVoxMatchConfig(cfg);
    if (isMine && !myOpenRoom) {
      myOpenRoom = hydrated;
    } else if (isFriendRoom) {
      const playersCount = hydrated.participants.length;
      const isFull = playersCount >= getMaxSeatsForGameAndTier(hydrated.gameId, cfg.roomTier);
      const hostP =
        hydrated.participants.find((p) => Number(p.userId) === hostId) ||
        hydrated.participants[0];
      const hostGp = await db
        .select()
        .from(gameProfiles)
        .where(eq(gameProfiles.userId, hostId))
        .get()
        .catch(() => null);
      friendOpenRooms.push({
        roomCode: hydrated.roomCode,
        gameId: hydrated.gameId,
        hostUserId: String(hostId),
        hostDisplayName: hostP?.displayName || 'Friend',
        hostAvatarUrl: hostP?.avatarUrl || hostP?.photoUrl || '',
        hostCardTheme: hostGp?.roomCardTheme || hostGp?.profileCardTheme || 'frost_glass',
        hostAvatarFrame: hostGp?.avatarFrame || 'clean_ring',
        hostCardSlots: normalizeCardSlots(
          hostGp?.cardSlotsJson,
          hostGp?.roomCardTheme || hostGp?.profileCardTheme || 'frost_glass'
        ),
        totalRounds: vox.totalRounds,
        roleMode: vox.roleMode,
        paceMode: vox.paceMode,
        playersCount,
        isFull,
        createdAt: hydrated.createdAt,
        room: hydrated,
      });
    }
  }

  return {
    ok: true,
    myOpenRoom,
    friendOpenRooms,
    openCount: (myOpenRoom ? 1 : 0) + friendOpenRooms.filter((fr) => !fr.isFull).length,
  };
}


