// Clean Room & Friends Client Adapter (Revision 19B) — Pure TypeScript, zero React JSX.
// Talks to tgcloud endpoints inside Telegram WebView and mirrors flows locally in web preview.
import { callServerlessEndpoint, getTelegramWebApp, isTelegramServerlessLive } from '../../services/tgServerless';
import {
  mergeWalletPatchIntoCache,
  type RoomTier,
  type TicketWalletSnapshot,
} from '../../services/ticketClient';
import type { UnitModule } from '../../types/ielts';
import type {
  FriendPresence,
  FriendRequestItem,
  FriendSearchResult,
  GameHostSDK,
  GameMatchSummary,
  GameNetworkMode,
  GameParticipant,
  GamePlayerIdentity,
  GameProfile,
  GameRoomRecord,
  GhostDuelSettlementResult,
  GhostTapeRecord,
  MatchRoundPayload,
  MatchSettlementResult,
  PlayerIdentityCard,
  PublicPlayerProfile,
  RankTier,
  VoxDuelMatchConfig,
  VoxPaceMode,
  VoxRoleMode,
  VoxTotalRounds,
} from './types';

const LOCAL_STORE_KEY = 'bandquest_games_platform_v2';
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_TTL_MS = 24 * 60 * 60 * 1000;
export const BOT_DEEP_LINK_BASE = 'https://t.me/premium_academic_bot';

export function computeRankTier(arcadeXp: number): RankTier {
  const xp = Math.max(0, Number(arcadeXp || 0));
  if (xp >= 4000) return 'Diamond';
  if (xp >= 2000) return 'Platinum';
  if (xp >= 900) return 'Gold';
  if (xp >= 300) return 'Silver';
  return 'Bronze';
}

export function computeRankProgress(arcadeXp: number): {
  tier: RankTier;
  nextTier: RankTier | null;
  floorXp: number;
  ceilXp: number;
  pct: number;
} {
  const xp = Math.max(0, Math.round(Number(arcadeXp || 0)));
  if (xp >= 4000) return { tier: 'Diamond', nextTier: null, floorXp: 4000, ceilXp: 4000, pct: 100 };
  if (xp >= 2000) {
    return {
      tier: 'Platinum',
      nextTier: 'Diamond',
      floorXp: 2000,
      ceilXp: 4000,
      pct: Math.round(((xp - 2000) / 2000) * 100),
    };
  }
  if (xp >= 900) {
    return {
      tier: 'Gold',
      nextTier: 'Platinum',
      floorXp: 900,
      ceilXp: 2000,
      pct: Math.round(((xp - 900) / 1100) * 100),
    };
  }
  if (xp >= 300) {
    return {
      tier: 'Silver',
      nextTier: 'Gold',
      floorXp: 300,
      ceilXp: 900,
      pct: Math.round(((xp - 300) / 600) * 100),
    };
  }
  return {
    tier: 'Bronze',
    nextTier: 'Silver',
    floorXp: 0,
    ceilXp: 300,
    pct: Math.round((xp / 300) * 100),
  };
}

export function normalizePlayerIdentity(
  raw: Partial<PlayerIdentityCard> & {
    telegramId?: string;
    photoUrl?: string;
  }
): PlayerIdentityCard {
  const arcadeXp = Math.max(0, Number(raw.arcadeXp || 0));
  return {
    userId: String(raw.userId || raw.telegramId || 'unknown'),
    displayName: (raw.displayName || 'Player').trim() || 'Player',
    username: raw.username || '',
    avatarUrl: raw.avatarUrl || raw.photoUrl || '',
    arcadeXp,
    tokens: Math.max(0, Number(raw.tokens || 0)),
    rankTier: raw.rankTier || computeRankTier(arcadeXp),
    wins: Math.max(0, Number(raw.wins || 0)),
    losses: Math.max(0, Number(raw.losses || 0)),
    isOnline: Boolean(raw.isOnline),
    presenceStatus: raw.presenceStatus || (raw.isOnline ? 'online' : 'offline'),
  };
}

export function participantToIdentity(p: GameParticipant): PlayerIdentityCard {
  return normalizePlayerIdentity({
    userId: p.userId,
    displayName: p.displayName,
    username: p.username,
    avatarUrl: p.avatarUrl || p.photoUrl,
    arcadeXp: p.arcadeXp,
    tokens: p.tokens,
    rankTier: p.rankTier,
    wins: p.wins,
    losses: p.losses,
    isOnline: p.isOnline,
    presenceStatus: p.presenceStatus,
  });
}

interface LocalGamesStore {
  profile: GameProfile;
  friends: FriendPresence[];
  rooms: Record<string, GameRoomRecord>;
}

const DEFAULT_PROFILE: GameProfile = {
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
  perGameRatings: {},
  updatedAt: 0,
};

function readLocalStore(): LocalGamesStore {
  try {
    const raw = localStorage.getItem(LOCAL_STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalGamesStore>;
      return {
        profile: parsed.profile ? { ...DEFAULT_PROFILE, ...parsed.profile } : { ...DEFAULT_PROFILE },
        friends: Array.isArray(parsed.friends) ? parsed.friends : [],
        rooms: parsed.rooms && typeof parsed.rooms === 'object' ? parsed.rooms : {},
      };
    }
  } catch {
    // ignore storage errors
  }
  return { profile: { ...DEFAULT_PROFILE }, friends: [], rooms: {} };
}

function writeLocalStore(store: LocalGamesStore): void {
  try {
    localStorage.setItem(LOCAL_STORE_KEY, JSON.stringify(store));
  } catch {
    // ignore quota errors
  }
}

export function normalizeRoomCode(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^room_/i, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function generateLocalRoomCode(): string {
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return code;
}

function readRawStartParam(overrideRaw?: string): string {
  let raw = overrideRaw || '';
  if (!raw) {
    raw = getTelegramWebApp()?.initDataUnsafe?.start_param || '';
  }
  if (!raw && typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    raw = params.get('startapp') || params.get('tgWebAppStartParam') || '';
  }
  return raw.trim();
}

export function buildRoomInviteUrl(roomCode: string): string {
  return `${BOT_DEEP_LINK_BASE}?startapp=room_${normalizeRoomCode(roomCode)}`;
}

export function buildFriendInviteUrl(telegramUserId: string): string {
  const clean = String(telegramUserId || '').replace(/[^0-9]/g, '');
  if (!clean) return `${BOT_DEEP_LINK_BASE}?startapp=friends`;
  return `${BOT_DEEP_LINK_BASE}?startapp=friend_${clean}`;
}

export function parseRoomStartParam(overrideRaw?: string): string | null {
  const raw = readRawStartParam(overrideRaw);
  if (!raw || !/^room_/i.test(raw)) return null;
  const code = normalizeRoomCode(raw);
  return code.length >= 4 ? code : null;
}

export function parseFriendStartParam(overrideRaw?: string): string | null {
  const raw = readRawStartParam(overrideRaw);
  if (!raw || !/^friend_\d{3,15}$/i.test(raw)) return null;
  return raw.replace(/^friend_/i, '');
}

export function parseFriendsTabStartParam(overrideRaw?: string): boolean {
  const raw = readRawStartParam(overrideRaw);
  return raw.toLowerCase() === 'friends' || /^friend_\d{3,15}$/i.test(raw);
}

/**
 * Shares a room invite using Telegram Inline Mode rich card (when supported inside Telegram)
 * so contacts receive a VS room card with inline buttons, falling back to a native
 * https://t.me/premium_academic_bot?startapp=room_CODE deep link (never raw tgcloud.ai).
 */
export function shareTelegramRoomInvite(room: GameRoomRecord, gameTitle: string): {
  method: 'telegram_inline' | 'telegram_share' | 'clipboard';
  url: string;
} {
  const candidate = room.inviteUrl || '';
  const inviteUrl = candidate.startsWith('https://t.me/')
    ? candidate
    : buildRoomInviteUrl(room.roomCode);
  const shareText = `Join my ${gameTitle} match on Premium Academic. Room ${room.roomCode}`;
  const tg = getTelegramWebApp();

  // 1) Prefer Telegram Inline Mode so the friend receives a rich card with Join Room & Open Bot buttons
  if (tg?.switchInlineQuery && tg.isVersionAtLeast?.('6.7')) {
    try {
      tg.switchInlineQuery(`room_${normalizeRoomCode(room.roomCode)}`, ['users', 'groups']);
      return { method: 'telegram_inline', url: inviteUrl };
    } catch {
      // fall through to deep-link share
    }
  }

  // 2) Fallback to native t.me deep link share sheet (opens inside Telegram Mini App)
  if (tg?.openTelegramLink) {
    try {
      const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(inviteUrl)}&text=${encodeURIComponent(shareText)}`;
      tg.openTelegramLink(shareUrl);
      return { method: 'telegram_share', url: inviteUrl };
    } catch {
      // fall through
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(`${shareText}\n${inviteUrl}`).catch(() => {});
  }
  return { method: 'clipboard', url: inviteUrl };
}

export function shareTelegramFriendLink(currentUser: GamePlayerIdentity): {
  method: 'telegram_inline' | 'telegram_share' | 'clipboard';
  url: string;
} {
  const url = buildFriendInviteUrl(currentUser.telegramId);
  const shareText = `Add me as a friend on Premium Academic Arena (${currentUser.displayName})`;
  const tg = getTelegramWebApp();
  const cleanId = String(currentUser.telegramId || '').replace(/[^0-9]/g, '');

  if (cleanId && tg?.switchInlineQuery && tg.isVersionAtLeast?.('6.7')) {
    try {
      tg.switchInlineQuery(`friend_${cleanId}`, ['users']);
      return { method: 'telegram_inline', url };
    } catch {
      // fall through
    }
  }

  if (tg?.openTelegramLink) {
    try {
      const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(shareText)}`;
      tg.openTelegramLink(shareUrl);
      return { method: 'telegram_share', url };
    } catch {
      // fall through
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(`${shareText}\n${url}`).catch(() => {});
  }
  return { method: 'clipboard', url };
}

function invokeTelegramShareMessage(preparedMessageId: string): Promise<boolean> {
  const tg = getTelegramWebApp();
  if (!tg?.shareMessage || !preparedMessageId) {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (sent: boolean) => {
      if (settled) return;
      settled = true;
      resolve(Boolean(sent));
    };
    try {
      const maybePromise = tg.shareMessage?.(preparedMessageId, (sent) => finish(Boolean(sent))) as unknown;
      if (maybePromise && typeof (maybePromise as Promise<boolean>).then === 'function') {
        (maybePromise as Promise<boolean>).then(
          (res) => finish(Boolean(res)),
          () => finish(false)
        );
      }
    } catch {
      finish(false);
    }
  });
}

/**
 * One-tap Telegram Bot API 8.0 sharing (savePreparedInlineMessage -> Telegram.WebApp.shareMessage).
 * Opens the native Telegram contact picker INSIDE the Mini App (never kicks the user out).
 * Only falls back to switchInlineQuery / share sheet / clipboard on older Telegram clients
 * where Telegram.WebApp.shareMessage is not a function.
 */
export async function prepareAndShareTelegramRoomInvite(
  room: GameRoomRecord,
  gameTitle: string
): Promise<{
  method:
    | 'telegram_prepared'
    | 'telegram_prepared_failed'
    | 'telegram_inline'
    | 'telegram_share'
    | 'clipboard';
  sent?: boolean;
  hasPhotoCard?: boolean;
  error?: string;
  url: string;
}> {
  const inviteUrl = room.inviteUrl?.startsWith('https://t.me/')
    ? room.inviteUrl
    : buildRoomInviteUrl(room.roomCode);
  const tg = getTelegramWebApp();
  const supportsShareMessage = typeof tg?.shareMessage === 'function';

  if (supportsShareMessage && isTelegramServerlessLive()) {
    const prep = await callServerlessEndpoint<{
      ok: boolean;
      preparedMessageId?: string;
      hasPhotoCard?: boolean;
      error?: string;
      fallbackUrl?: string;
    }>('prepareShareCard', {
      kind: 'room',
      roomCode: normalizeRoomCode(room.roomCode),
    });

    if (prep.source === 'tgcloud' && prep.data?.ok && prep.data.preparedMessageId) {
      const sent = await invokeTelegramShareMessage(prep.data.preparedMessageId);
      return {
        method: 'telegram_prepared',
        sent,
        hasPhotoCard: Boolean(prep.data.hasPhotoCard),
        url: prep.data.fallbackUrl || inviteUrl,
      };
    }

    // Do NOT fall back to switchInlineQuery when shareMessage is supported,
    // because switchInlineQuery closes/exits the Mini App.
    return {
      method: 'telegram_prepared_failed',
      sent: false,
      error: prep.data?.error || 'Could not prepare room card right now. Please try again.',
      url: prep.data?.fallbackUrl || inviteUrl,
    };
  }

  return shareTelegramRoomInvite(room, gameTitle);
}

/**
 * One-tap Telegram Bot API 8.0 profile/friend card sharing (savePreparedInlineMessage -> Telegram.WebApp.shareMessage).
 * Stays inside the Mini App; never falls back to switchInlineQuery on Bot API 8.0+ clients.
 */
export async function prepareAndShareTelegramFriendLink(
  currentUser: GamePlayerIdentity
): Promise<{
  method:
    | 'telegram_prepared'
    | 'telegram_prepared_failed'
    | 'telegram_inline'
    | 'telegram_share'
    | 'clipboard';
  sent?: boolean;
  hasPhotoCard?: boolean;
  error?: string;
  url: string;
}> {
  const url = buildFriendInviteUrl(currentUser.telegramId);
  const tg = getTelegramWebApp();
  const supportsShareMessage = typeof tg?.shareMessage === 'function';

  if (supportsShareMessage && isTelegramServerlessLive()) {
    const prep = await callServerlessEndpoint<{
      ok: boolean;
      preparedMessageId?: string;
      hasPhotoCard?: boolean;
      error?: string;
      fallbackUrl?: string;
    }>('prepareShareCard', { kind: 'friend' });

    if (prep.source === 'tgcloud' && prep.data?.ok && prep.data.preparedMessageId) {
      const sent = await invokeTelegramShareMessage(prep.data.preparedMessageId);
      return {
        method: 'telegram_prepared',
        sent,
        hasPhotoCard: Boolean(prep.data.hasPhotoCard),
        url: prep.data.fallbackUrl || url,
      };
    }

    return {
      method: 'telegram_prepared_failed',
      sent: false,
      error: prep.data?.error || 'Could not prepare profile card right now. Please try again.',
      url: prep.data?.fallbackUrl || url,
    };
  }

  return shareTelegramFriendLink(currentUser);
}

export async function createGameRoom(params: {
  gameId: string;
  networkMode: GameNetworkMode;
  currentUser: GamePlayerIdentity;
  roomTier?: RoomTier;
  allowGoldFallback?: boolean;
  soloOnly?: boolean;
  config?: Record<string, unknown>;
}): Promise<{
  ok: boolean;
  source: 'tgcloud' | 'local-preview';
  room: GameRoomRecord | null;
  wallet?: TicketWalletSnapshot;
  error?: string;
  errorCode?: string;
}> {
  const mappedMode: 'async' | 'realtime' =
    params.networkMode === 'realtime-go' ? 'realtime' : 'async';

  const res = await callServerlessEndpoint<{
    ok: boolean;
    room?: GameRoomRecord;
    wallet?: TicketWalletSnapshot;
    error?: string;
    errorCode?: string;
  }>('createGameRoom', {
    gameId: params.gameId,
    networkMode: mappedMode,
    roomTier: params.roomTier,
    allowGoldFallback: Boolean(params.allowGoldFallback),
    soloOnly: Boolean(params.soloOnly),
    config: params.config || {},
  });
  if (res.source === 'tgcloud') {
    if (res.data?.wallet) mergeWalletPatchIntoCache(res.data.wallet);
    if (res.data?.ok && res.data.room) {
      return { ok: true, source: 'tgcloud', room: res.data.room, wallet: res.data.wallet };
    }
    // NEVER fabricate a fake local room on server rejection (e.g. NO_SILVER_TICKETS / ROOM_COOLDOWN / ALREADY_IN_ROOM)!
    return {
      ok: false,
      source: 'tgcloud',
      room: null,
      wallet: res.data?.wallet,
      error: res.data?.error || res.error || 'Could not create room right now.',
      errorCode: res.data?.errorCode || res.errorCode,
    };
  }

  const now = Date.now();
  const roomCode = generateLocalRoomCode();
  const room: GameRoomRecord = {
    roomCode,
    gameId: params.gameId,
    hostUserId: params.currentUser.telegramId,
    networkMode: mappedMode,
    status: 'waiting',
    seed: Math.floor(Math.random() * 2147483640) + 1,
    config: {
      ...(params.config || {}),
      configVersion: Number(params.config?.configVersion || 1),
      updatedAt: now,
    },
    realtimeEndpoint: null,
    expiresAt: now + ROOM_TTL_MS,
    createdAt: now,
    inviteUrl: buildRoomInviteUrl(roomCode),
    participants: [
      {
        userId: params.currentUser.telegramId,
        displayName: params.currentUser.displayName,
        username: params.currentUser.username,
        photoUrl: params.currentUser.photoUrl,
        avatarUrl: params.currentUser.photoUrl,
        arcadeXp: readLocalStore().profile.arcadeXp,
        tokens: readLocalStore().profile.tokens,
        rankTier: readLocalStore().profile.rankTier,
        wins: readLocalStore().profile.wins,
        losses: readLocalStore().profile.losses,
        isOnline: true,
        role: 'host',
        status: 'joined',
        score: 0,
        timeMs: 0,
        accuracyPct: 0,
        payload: {},
        submittedAt: null,
      },
    ],
  };

  const store = readLocalStore();
  store.rooms[roomCode] = room;
  writeLocalStore(store);
  return { ok: true, source: 'local-preview', room };
}

export async function getGameRoom(
  roomCodeRaw: string
): Promise<{
  ok: boolean;
  source: 'tgcloud' | 'local-preview';
  room: GameRoomRecord | null;
  error?: string;
  errorCode?: string;
}> {
  const code = normalizeRoomCode(roomCodeRaw);
  const res = await callServerlessEndpoint<{ ok: boolean; room?: GameRoomRecord }>(
    'getGameRoom',
    { roomCode: code }
  );
  if (res.source === 'tgcloud') {
    return {
      ok: Boolean(res.ok && res.data?.ok && res.data.room),
      source: 'tgcloud',
      room: res.data?.room || null,
      error: res.error,
      errorCode: res.errorCode,
    };
  }
  const store = readLocalStore();
  const room = store.rooms[code] || null;
  return { ok: Boolean(room), source: 'local-preview', room };
}

export async function joinGameRoom(params: {
  roomCode: string;
  currentUser: GamePlayerIdentity;
}): Promise<{
  ok: boolean;
  source: 'tgcloud' | 'local-preview';
  room: GameRoomRecord | null;
  error?: string;
  errorCode?: string;
}> {
  const code = normalizeRoomCode(params.roomCode);
  const res = await callServerlessEndpoint<{ ok: boolean; room?: GameRoomRecord }>(
    'joinGameRoom',
    { roomCode: code }
  );
  if (res.source === 'tgcloud') {
    return {
      ok: Boolean(res.ok && res.data?.ok && res.data.room),
      source: 'tgcloud',
      room: res.data?.room || null,
      error: res.error,
      errorCode: res.errorCode,
    };
  }

  const store = readLocalStore();
  const now = Date.now();
  let room = store.rooms[code];
  if (!room) {
    room = {
      roomCode: code,
      gameId: 'arch-ping',
      hostUserId: 'invite-host',
      networkMode: 'async',
      status: 'active',
      seed: Array.from(code).reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7) >>> 0,
      config: {},
      realtimeEndpoint: null,
      expiresAt: now + ROOM_TTL_MS,
      createdAt: now,
      inviteUrl: buildRoomInviteUrl(code),
      participants: [
        {
          userId: 'invite-host',
          displayName: 'Telegram Friend',
          avatarUrl: '',
          arcadeXp: 0,
          tokens: 0,
          rankTier: 'Bronze',
          wins: 0,
          losses: 0,
          isOnline: true,
          role: 'host',
          status: 'joined',
          score: 0,
          timeMs: 0,
          accuracyPct: 0,
          payload: {},
          submittedAt: null,
        },
      ],
    };
  }

  if (!room.participants.some((p) => p.userId === params.currentUser.telegramId)) {
    room.participants.push({
      userId: params.currentUser.telegramId,
      displayName: params.currentUser.displayName,
      username: params.currentUser.username,
      photoUrl: params.currentUser.photoUrl,
      avatarUrl: params.currentUser.photoUrl,
      arcadeXp: store.profile.arcadeXp,
      tokens: store.profile.tokens,
      rankTier: store.profile.rankTier,
      wins: store.profile.wins,
      losses: store.profile.losses,
      isOnline: true,
      role: 'guest',
      status: 'joined',
      score: 0,
      timeMs: 0,
      accuracyPct: 0,
      payload: {},
      submittedAt: null,
    });
  }

  if (room.hostUserId !== params.currentUser.telegramId) {
    // Strict separation (Rev 21): joining a room link never silently adds a friend locally.
    room.status = 'active';
  }

  store.rooms[code] = room;
  writeLocalStore(store);
  return { ok: true, source: 'local-preview', room };
}

export async function submitGameResult(params: {
  roomCode: string;
  currentUser: GamePlayerIdentity;
  summary: GameMatchSummary;
}): Promise<{
  ok: boolean;
  source: 'tgcloud' | 'local-preview';
  room?: GameRoomRecord;
  winnerUserId?: string | null;
  gameProfile?: GameProfile;
}> {
  const code = normalizeRoomCode(params.roomCode);
  const res = await callServerlessEndpoint<{
    ok: boolean;
    room?: GameRoomRecord;
    winnerUserId?: string | null;
    gameProfile?: GameProfile;
  }>('submitGameResult', {
    roomCode: code,
    score: params.summary.score,
    timeMs: params.summary.timeMs,
    accuracyPct: params.summary.accuracyPct,
    details: params.summary.details || {},
    soloMode: Boolean(params.summary.soloMode),
  });
  if (res.source === 'tgcloud' && res.data?.ok) {
    return { ...res.data, ok: true, source: 'tgcloud' };
  }

  const store = readLocalStore();
  const now = Date.now();
  const room = store.rooms[code];
  if (!room) return { ok: false, source: 'local-preview' };

  const target = room.participants.find((p) => p.userId === params.currentUser.telegramId);
  if (target) {
    target.status = 'submitted';
    target.score = Math.max(0, Math.round(params.summary.score));
    target.timeMs = Math.max(0, Math.round(params.summary.timeMs));
    target.accuracyPct = Math.max(0, Math.min(100, Math.round(params.summary.accuracyPct)));
    target.payload = params.summary.details || {};
    target.submittedAt = now;
  }

  const submitted = room.participants.filter((p) => p.status === 'submitted');
  let winnerUserId: string | null = null;
  if (submitted.length >= 2) {
    room.status = 'finished';
    const [a, b] = submitted;
    if (a.score > b.score || (a.score === b.score && a.timeMs < b.timeMs)) winnerUserId = a.userId;
    else if (b.score > a.score || (b.score === a.score && b.timeMs < a.timeMs)) winnerUserId = b.userId;
    const isWin = winnerUserId === params.currentUser.telegramId;
    const isDraw = winnerUserId === null;
    store.profile.arcadeXp += isWin ? 40 : isDraw ? 25 : 15;
    store.profile.tokens += isWin ? 30 : isDraw ? 15 : 5;
    store.profile.rankTier = computeRankTier(store.profile.arcadeXp);
    store.profile.wins += isWin ? 1 : 0;
    store.profile.draws += isDraw ? 1 : 0;
    store.profile.losses += !isWin && !isDraw ? 1 : 0;
    store.profile.winStreak = isWin ? store.profile.winStreak + 1 : 0;
    store.profile.bestWinStreak = Math.max(store.profile.bestWinStreak, store.profile.winStreak);
    store.profile.updatedAt = now;
  } else if (params.summary.soloMode) {
    store.profile.arcadeXp += 10;
    store.profile.tokens += 5;
    store.profile.rankTier = computeRankTier(store.profile.arcadeXp);
    store.profile.updatedAt = now;
  }

  store.rooms[code] = room;
  writeLocalStore(store);
  return { ok: true, source: 'local-preview', room, winnerUserId, gameProfile: store.profile };
}

export async function closeGameRoom(
  roomCodeRaw: string
): Promise<{
  ok: boolean;
  source: 'tgcloud' | 'local-preview';
  status?: string;
  role?: 'host' | 'guest';
  ticketRefunded?: boolean;
  refundMessage?: string;
  wallet?: TicketWalletSnapshot;
}> {
  const code = normalizeRoomCode(roomCodeRaw);
  const res = await callServerlessEndpoint<{
    ok: boolean;
    status?: string;
    role?: 'host' | 'guest';
    ticketRefunded?: boolean;
    refundMessage?: string;
    wallet?: TicketWalletSnapshot;
  }>('closeGameRoom', { roomCode: code });
  if (res.source === 'tgcloud') {
    if (res.data?.wallet) {
      mergeWalletPatchIntoCache(res.data.wallet);
    }
    return {
      ok: Boolean(res.ok && res.data?.ok),
      source: 'tgcloud',
      status: res.data?.status,
      role: res.data?.role,
      ticketRefunded: Boolean(res.data?.ticketRefunded),
      refundMessage: res.data?.refundMessage,
      wallet: res.data?.wallet,
    };
  }
  const store = readLocalStore();
  if (store.rooms[code]) {
    delete store.rooms[code];
    writeLocalStore(store);
  }
  return { ok: true, source: 'local-preview', status: 'closed', role: 'host' };
}

export async function leaveGameRoom(
  roomCodeRaw: string
): Promise<{
  ok: boolean;
  source: 'tgcloud' | 'local-preview';
  purged?: boolean;
  ticketRefunded?: boolean;
  refundMessage?: string;
  wallet?: TicketWalletSnapshot;
}> {
  const code = normalizeRoomCode(roomCodeRaw);
  const res = await callServerlessEndpoint<{
    ok: boolean;
    purged?: boolean;
    ticketRefunded?: boolean;
    refundMessage?: string;
    wallet?: TicketWalletSnapshot;
  }>('leaveGameRoom', { roomCode: code });
  if (res.source === 'tgcloud') {
    if (res.data?.wallet) {
      mergeWalletPatchIntoCache(res.data.wallet);
    }
    return {
      ok: Boolean(res.ok && res.data?.ok),
      source: 'tgcloud',
      purged: Boolean(res.data?.purged),
      ticketRefunded: Boolean(res.data?.ticketRefunded),
      refundMessage: res.data?.refundMessage,
      wallet: res.data?.wallet,
    };
  }
  const store = readLocalStore();
  if (store.rooms[code]) {
    delete store.rooms[code];
    writeLocalStore(store);
  }
  return { ok: true, source: 'local-preview', purged: true };
}

export async function kickGamePlayer(params: {
  roomCode: string;
  targetUserId: string;
}): Promise<{
  ok: boolean;
  kicked?: boolean;
  room?: GameRoomRecord | null;
  error?: string;
  errorCode?: string;
}> {
  const code = normalizeRoomCode(params.roomCode);
  const res = await callServerlessEndpoint<{
    ok: boolean;
    kicked?: boolean;
    room?: GameRoomRecord;
  }>('kickGamePlayer', { roomCode: code, targetUserId: params.targetUserId });
  if (res.source === 'tgcloud') {
    return {
      ok: Boolean(res.ok && res.data?.ok),
      kicked: Boolean(res.data?.kicked),
      room: res.data?.room || null,
      error: res.error,
      errorCode: res.errorCode,
    };
  }
  return { ok: false, error: 'Kick requires live room connection.' };
}

export async function setRoomReady(params: {
  roomCode: string;
  ready: boolean;
  currentUserId: string;
}): Promise<{
  ok: boolean;
  ready?: boolean;
  readyConfigVersion?: number;
  room?: GameRoomRecord | null;
  error?: string;
}> {
  const code = normalizeRoomCode(params.roomCode);
  const res = await callServerlessEndpoint<{
    ok: boolean;
    ready?: boolean;
    readyConfigVersion?: number;
    room?: GameRoomRecord;
    error?: string;
  }>('setRoomReady', { roomCode: code, ready: params.ready });
  if (res.source === 'tgcloud' && res.data) {
    return res.data;
  }
  const store = readLocalStore();
  const room = store.rooms[code];
  if (!room) return { ok: false, error: 'Room not found.' };
  const target = room.participants.find((p) => p.userId === params.currentUserId);
  if (!target || target.role === 'host') {
    return { ok: false, error: 'Only the guest toggles Ready.', room };
  }
  const currentConfigVersion = Math.max(1, Number(room.config?.configVersion || 1));
  target.status = params.ready ? 'ready' : 'joined';
  target.readyConfigVersion = params.ready ? currentConfigVersion : 0;
  store.rooms[code] = room;
  writeLocalStore(store);
  return { ok: true, ready: params.ready, readyConfigVersion: target.readyConfigVersion, room };
}

export async function startGameRoom(params: {
  roomCode: string;
  soloMode?: boolean;
}): Promise<{
  ok: boolean;
  room?: GameRoomRecord | null;
  wallet?: TicketWalletSnapshot;
  error?: string;
  errorCode?: string;
}> {
  const code = normalizeRoomCode(params.roomCode);
  const res = await callServerlessEndpoint<{
    ok: boolean;
    room?: GameRoomRecord;
    wallet?: TicketWalletSnapshot;
    error?: string;
    errorCode?: string;
  }>('startGameRoom', { roomCode: code, soloMode: Boolean(params.soloMode) });
  if (res.source === 'tgcloud' && res.data) {
    if (res.data.wallet) mergeWalletPatchIntoCache(res.data.wallet);
    return res.data;
  }
  const store = readLocalStore();
  const room = store.rooms[code];
  if (!room) return { ok: false, error: 'Room not found.' };
  const isEcho = room.gameId === 'echo-arena';
  const expectedVer = Math.max(1, Number(room.config?.configVersion || 1));
  const guests = room.participants.filter((p) => p.userId !== room.hostUserId);
  const notReadyGuests =
    guests.length > 0 && !params.soloMode
      ? guests.filter(
          (g) =>
            g.status !== 'submitted' &&
            (g.status !== 'ready' || Number(g.readyConfigVersion || 0) !== expectedVer)
        )
      : [];
  if (notReadyGuests.length > 0) {
    const anyChanged = notReadyGuests.some(
      (g) => g.status === 'ready' && Number(g.readyConfigVersion || 0) !== expectedVer
    );
    if (anyChanged) {
      for (const g of notReadyGuests) {
        if (g.status === 'ready' && Number(g.readyConfigVersion || 0) !== expectedVer) {
          g.status = 'joined';
          g.readyConfigVersion = 0;
        }
      }
      store.rooms[code] = room;
      writeLocalStore(store);
    }
    return {
      ok: false,
      errorCode: 'CONFIG_CHANGED_WAIT_READY',
      error: anyChanged
        ? 'Match rules changed — waiting for players to confirm Ready.'
        : isEcho
        ? `Waiting for ${notReadyGuests.length} player${notReadyGuests.length === 1 ? '' : 's'} to tap Ready.`
        : 'Wait for your opponent to tap Ready first.',
      room,
    };
  }
  room.status = 'active';
  room.config = {
    ...(room.config || {}),
    phase: 'playing',
    matchStartedAt: Date.now(),
    soloPractice: Boolean(params.soloMode),
  };
  store.rooms[code] = room;
  writeLocalStore(store);
  return { ok: true, room };
}

export async function advanceGameTurnOnTimeout(params: {
  roomCode: string;
  expectedEpoch: number;
}): Promise<{
  ok: boolean;
  advanced?: boolean;
  alreadyAdvanced?: boolean;
  liveTurnState?: Record<string, unknown>;
  errorCode?: string;
}> {
  const code = normalizeRoomCode(params.roomCode);
  const res = await callServerlessEndpoint<{
    ok: boolean;
    advanced?: boolean;
    alreadyAdvanced?: boolean;
    liveTurnState?: Record<string, unknown>;
    errorCode?: string;
  }>('advanceOnTimeout', { roomCode: code, expectedEpoch: params.expectedEpoch });
  if (res.source === 'tgcloud' && res.data) {
    return res.data;
  }
  return { ok: false, errorCode: 'LOCAL_PREVIEW' };
}

export async function rematchGameRoom(params: {
  oldRoomCode: string;
  gameId: string;
  opponentUserId?: string;
  networkMode?: GameNetworkMode;
  currentUser: GamePlayerIdentity;
  config?: Record<string, unknown>;
}): Promise<{
  ok: boolean;
  joinedExisting?: boolean;
  room: GameRoomRecord | null;
  deliveryStatus?: string;
  error?: string;
}> {
  const mappedMode: 'async' | 'realtime' =
    params.networkMode === 'realtime-go' ? 'realtime' : 'async';
  const res = await callServerlessEndpoint<{
    ok: boolean;
    joinedExisting?: boolean;
    room?: GameRoomRecord;
    deliveryStatus?: string;
  }>('rematchRoom', {
    oldRoomCode: normalizeRoomCode(params.oldRoomCode),
    gameId: params.gameId,
    opponentUserId: params.opponentUserId,
    networkMode: mappedMode,
    config: params.config || {},
  });
  if (res.source === 'tgcloud' && res.data?.ok && res.data.room) {
    return {
      ok: true,
      joinedExisting: Boolean(res.data.joinedExisting),
      room: res.data.room,
      deliveryStatus: res.data.deliveryStatus,
    };
  }
  const fallback = await createGameRoom({
    gameId: params.gameId,
    networkMode: params.networkMode || 'async-tgcloud',
    currentUser: params.currentUser,
    config: params.config,
  });
  if (!fallback.ok || !fallback.room) {
    return {
      ok: false,
      joinedExisting: false,
      room: null,
      deliveryStatus: fallback.errorCode || 'create_failed',
      error: fallback.error,
    };
  }
  return {
    ok: true,
    joinedExisting: false,
    room: fallback.room,
    deliveryStatus: fallback.source === 'tgcloud' ? 'in_app_queued' : 'local_preview',
  };
}

export async function declineRematchOffer(params: {
  oldRoomCode?: string;
  roomCode?: string;
  inviteId?: string;
}): Promise<{ ok: boolean; declined?: boolean; error?: string }> {
  const res = await callServerlessEndpoint<{
    ok: boolean;
    declined?: boolean;
    error?: string;
  }>('rematchRoom', {
    action: 'decline',
    oldRoomCode: params.oldRoomCode ? normalizeRoomCode(params.oldRoomCode) : undefined,
    roomCode: params.roomCode ? normalizeRoomCode(params.roomCode) : undefined,
    inviteId: params.inviteId || undefined,
  });
  if (res.source === 'tgcloud' && res.data) {
    return {
      ok: Boolean(res.data.ok),
      declined: Boolean(res.data.declined),
      error: res.data.error,
    };
  }
  return { ok: true, declined: true };
}

export async function sendMatchAction(params: {
  roomCode: string;
  action: 'submit_turn' | 'advance_phase' | 'ready_result' | 'ready_next_round' | 'extend_result_hold' | 'set_sub_step' | 'set_turn_privacy' | 'pause_match' | 'resume_match';
  expectedSeq?: number;
  role?: 'asker' | 'answerer';
  shared?: boolean;
  roundIndex?: number;
  stage?: string;
  lockedQuestion?: string;
  questionSource?: 'player' | 'backup';
  questionQuality?: 'valid' | 'weak' | 'backup';
  turn?: Record<string, unknown>;
  subStep?: 'write' | 'speak' | 'audit';
}): Promise<{
  ok: boolean;
  changed?: boolean;
  idempotent?: boolean;
  errorCode?: string;
  error?: string;
  matchState?: import('./types').ServerMatchState | null;
}> {
  const code = normalizeRoomCode(params.roomCode);
  const res = await callServerlessEndpoint<{
    ok: boolean;
    changed?: boolean;
    idempotent?: boolean;
    errorCode?: string;
    error?: string;
    matchState?: import('./types').ServerMatchState | null;
  }>('matchAction', { ...params, roomCode: code });
  if (res.source === 'tgcloud' && res.data) {
    return res.data;
  }
  return { ok: false, errorCode: 'LOCAL_PREVIEW' };
}

export async function syncGameTurnState(params: {
  roomCode: string;
  matchEpoch: number;
  round: number;
  phase: string;
  activeUserId: string | null;
  topicId: string;
  askerUserId: string;
  answererUserId: string;
  questionText?: string;
  answerText?: string;
  roundStartedAt?: number;
  phaseEndsAt: number;
  askerScore?: number | null;
  answererScore?: number | null;
}): Promise<{ ok: boolean; stale?: boolean; liveTurnState?: Record<string, unknown> }> {
  const code = normalizeRoomCode(params.roomCode);
  const res = await callServerlessEndpoint<{
    ok: boolean;
    stale?: boolean;
    liveTurnState?: Record<string, unknown>;
  }>('syncTurnState', { ...params, roomCode: code });
  if (res.source === 'tgcloud' && res.data) {
    return res.data;
  }
  return { ok: true };
}

export async function updateRoomConfig(params: {
  roomCode: string;
  currentUserId: string;
  roomTier?: RoomTier;
  totalRounds?: VoxTotalRounds | number;
  roleMode?: VoxRoleMode;
  paceMode?: VoxPaceMode;
  ladderMode?: 'relaxed' | 'standard' | 'pro';
  topicCategory?: string;
  customIdea?: string;
  displayMode?: 'progressive' | 'scripted' | 'blind';
  difficulty?: 'normal' | 'pro';
  accentFilter?: 'mixed' | 'US' | 'UK';
}): Promise<{
  ok: boolean;
  changed?: boolean;
  guestUnreadied?: boolean;
  configVersion?: number;
  config?: VoxDuelMatchConfig | Record<string, unknown>;
  room?: GameRoomRecord | null;
  wallet?: TicketWalletSnapshot;
  error?: string;
  errorCode?: string;
}> {
  const code = normalizeRoomCode(params.roomCode);
  const res = await callServerlessEndpoint<{
    ok: boolean;
    changed?: boolean;
    guestUnreadied?: boolean;
    configVersion?: number;
    config?: VoxDuelMatchConfig | Record<string, unknown>;
    room?: GameRoomRecord;
    wallet?: TicketWalletSnapshot;
    error?: string;
    errorCode?: string;
  }>('updateRoomConfig', {
    roomCode: code,
    roomTier: params.roomTier,
    totalRounds: params.totalRounds,
    roleMode: params.roleMode,
    paceMode: params.paceMode,
    ladderMode: params.ladderMode,
    topicCategory: params.topicCategory,
    customIdea: params.customIdea,
    displayMode: params.displayMode,
    difficulty: params.difficulty,
    accentFilter: params.accentFilter,
  });
  if (res.source === 'tgcloud' && res.data) {
    if (res.data.wallet) mergeWalletPatchIntoCache(res.data.wallet);
    return res.data;
  }

  const store = readLocalStore();
  const room = store.rooms[code];
  if (!room) return { ok: false, error: 'Room not found.' };
  if (room.hostUserId !== params.currentUserId) {
    return {
      ok: false,
      error: 'Only the room host can change match settings.',
      errorCode: 'FORBIDDEN_NOT_HOST',
      room,
    };
  }
  const existing = room.config || {};
  const isEcho = room.gameId === 'echo-arena';
  const rRaw = Math.round(Number(params.totalRounds ?? existing.totalRounds));
  const now = Date.now();
  const baseVersion = Math.max(1, Number(existing.configVersion || 1));

  let changed = false;
  let nextFields: Record<string, unknown> = {};
  const nextTier = params.roomTier ?? (existing.roomTier === 'gold' ? 'gold' : 'silver');
  if (isEcho) {
    const maxR = nextTier === 'gold' ? 6 : 3;
    const totalRounds = Math.max(1, Math.min(maxR, Number.isFinite(rRaw) && rRaw > 0 ? rRaw : nextTier === 'gold' ? 4 : 3));
    const difficulty = nextTier === 'gold' && (params.difficulty ?? existing.difficulty) === 'pro' ? 'pro' : 'normal';
    const dmRaw = params.displayMode ?? existing.displayMode;
    const displayMode = dmRaw === 'scripted' || dmRaw === 'blind' ? dmRaw : 'progressive';
    const afRaw = params.accentFilter ?? existing.accentFilter;
    const accentFilter = nextTier === 'gold' && (afRaw === 'US' || afRaw === 'UK') ? afRaw : 'mixed';
    changed =
      String(existing.roomTier || 'silver') !== nextTier ||
      Number(existing.totalRounds || 3) !== totalRounds ||
      String(existing.difficulty || 'normal') !== difficulty ||
      String(existing.displayMode || 'progressive') !== displayMode ||
      String(existing.accentFilter || 'mixed') !== accentFilter;
    nextFields = { roomTier: nextTier, maxSeats: nextTier === 'gold' ? 4 : 2, totalRounds, difficulty, displayMode, accentFilter };
  } else {
    const maxR = nextTier === 'gold' ? 6 : 3;
    const clampedR = Math.min(maxR, Number.isFinite(rRaw) && rRaw > 0 ? rRaw : 2);
    const totalRounds: VoxTotalRounds =
      clampedR === 1 || clampedR === 2 || clampedR === 3 || clampedR === 4 || clampedR === 6 ? clampedR : 2;
    const roleMode: VoxRoleMode =
      (params.roleMode ?? existing.roleMode) === 'random' ? 'random' : 'one_by_one';
    const paceMode: VoxPaceMode =
      nextTier === 'gold' && (params.paceMode ?? existing.paceMode) === 'blitz' ? 'blitz' : 'classic';
    const ladderRaw = params.ladderMode ?? existing.ladderMode;
    const ladderMode = nextTier === 'gold' && ladderRaw === 'pro' ? 'pro' : ladderRaw === 'relaxed' ? 'relaxed' : 'standard';
    const customIdea = nextTier === 'gold' ? String(params.customIdea ?? existing.customIdea ?? '').trim().replace(/\s+/g, ' ').slice(0, 96) : '';
    const existingNormIdea = String(existing.customIdea || '').trim().replace(/\s+/g, ' ').slice(0, 96);
    changed =
      String(existing.roomTier || 'silver') !== nextTier ||
      Number(existing.totalRounds || 2) !== totalRounds ||
      String(existing.roleMode || 'one_by_one') !== roleMode ||
      String(existing.paceMode || 'classic') !== paceMode ||
      String(existing.ladderMode || 'standard') !== ladderMode ||
      existingNormIdea !== customIdea;
    nextFields = { roomTier: nextTier, maxSeats: 2, totalRounds, roleMode, paceMode, ladderMode, customIdea };
  }

  const nextVersion = changed ? baseVersion + 1 : baseVersion;
  room.config = {
    ...existing,
    ...nextFields,
    configVersion: nextVersion,
    updatedAt: changed ? now : Number(existing.updatedAt || existing.configUpdatedAt || now),
    configUpdatedAt: changed ? now : Number(existing.configUpdatedAt || existing.updatedAt || now),
    configUpdatedBy: changed ? params.currentUserId : existing.configUpdatedBy || '',
  };
  let guestUnreadied = false;
  if (changed) {
    for (const p of room.participants) {
      if (p.userId !== params.currentUserId) {
        if (p.status === 'ready') {
          p.status = 'joined';
          guestUnreadied = true;
        }
        p.readyConfigVersion = 0;
      }
    }
  }
  store.rooms[code] = room;
  writeLocalStore(store);
  return {
    ok: true,
    changed,
    guestUnreadied,
    configVersion: nextVersion,
    config: { ...nextFields, configVersion: nextVersion, updatedAt: room.config.updatedAt as number },
    room,
  };
}

export async function settleEchoMatch(params: {
  soloMode: boolean;
  matchId?: string;
  ticket?: {
    matchId: string;
    userId: string;
    rank: number;
    playerCount: number;
    roundsCompleted: number;
    totalRounds: number;
    difficulty: 'normal' | 'pro';
    avgScore: number;
    avgWordAcc: number;
    avgStress: number;
    avgRhythm: number;
    exp: number;
    sig: string;
  };
  roundsCompleted?: number;
  totalRounds?: number;
  difficulty?: 'normal' | 'pro';
  avgScore?: number;
  avgWordAcc?: number;
  avgStress?: number;
  avgRhythm?: number;
}): Promise<{
  ok: boolean;
  alreadySettled?: boolean;
  tokensAwarded: number;
  xpAwarded: number;
  bonusLabel: string;
  guidanceMessage?: string;
  blockedReason?: string | null;
  errorCode?: string | null;
  gameProfile?: GameProfile;
}> {
  const res = await callServerlessEndpoint<{
    ok: boolean;
    errorCode?: string;
    error?: string;
    alreadySettled?: boolean;
    tokensAwarded?: number;
    xpAwarded?: number;
    bonusLabel?: string;
    guidanceMessage?: string;
    blockedReason?: string | null;
    gameProfile?: GameProfile;
  }>('settleEchoMatch', params);

  if (res.source === 'tgcloud' && res.data?.ok) {
    return {
      ok: true,
      alreadySettled: Boolean(res.data.alreadySettled),
      tokensAwarded: Number(res.data.tokensAwarded || 0),
      xpAwarded: Number(res.data.xpAwarded || 0),
      bonusLabel: String(res.data.bonusLabel || 'Standard'),
      guidanceMessage: res.data.guidanceMessage,
      blockedReason: res.data.blockedReason || null,
      errorCode: null,
      gameProfile: res.data.gameProfile,
    };
  }

  if (res.source === 'local-preview') {
    return {
      ok: false,
      tokensAwarded: 0,
      xpAwarded: 0,
      bonusLabel: 'Preview',
      blockedReason: 'local_preview',
      errorCode: 'PREVIEW',
    };
  }

  const rawCode = String(res.errorCode || res.data?.errorCode || '').trim().toUpperCase();
  const shortCode = rawCode ? rawCode.slice(0, 14) : 'ERR';
  return {
    ok: false,
    tokensAwarded: 0,
    xpAwarded: 0,
    bonusLabel: `Sync ${shortCode}`,
    blockedReason: shortCode.toLowerCase(),
    errorCode: shortCode,
  };
}

export async function settleGameMatch(params: {
  roomCode: string;
  gameId?: string;
  currentUserId: string;
  player1Id: string;
  player2Id: string;
  player1Total: number;
  player2Total: number;
  config: VoxDuelMatchConfig;
  rounds: MatchRoundPayload[];
  durationSec: number;
  soloMode?: boolean;
}): Promise<MatchSettlementResult> {
  const code = normalizeRoomCode(params.roomCode);
  const res = await callServerlessEndpoint<MatchSettlementResult>('settleMatch', {
    roomCode: code,
    gameId: params.gameId || 'vox-duel',
    player1Id: params.player1Id,
    player2Id: params.player2Id,
    player1Total: params.player1Total,
    player2Total: params.player2Total,
    config: params.config,
    rounds: params.rounds,
    durationSec: params.durationSec,
    soloMode: Boolean(params.soloMode),
  });
  if (res.source === 'tgcloud' && res.data) {
    return res.data;
  }

  // Deterministic local-preview mirror (idempotent per roomCode via localStorage key)
  const store = readLocalStore();
  const mRounds =
    params.config.totalRounds <= 1
      ? 0.8
      : Math.min(1.6, 1 + 0.15 * (params.config.totalRounds - 2));
  const mPace = params.config.paceMode === 'blitz' ? 1.15 : 1.0;
  const scale = mRounds * mPace;

  let mySum = 0;
  let myTurns = 0;
  let accSum = 0;
  let accCount = 0;
  let wpmSum = 0;
  let wpmCount = 0;
  for (const r of params.rounds) {
    if (r.askerUserId === params.currentUserId) {
      mySum += r.askerScore;
      myTurns += 1;
      if (r.askerAccuracy && r.askerAccuracy > 0) {
        accSum += r.askerAccuracy;
        accCount += 1;
      }
      if (r.askerWpm && r.askerWpm > 0) {
        wpmSum += r.askerWpm;
        wpmCount += 1;
      }
    }
    if (r.answererUserId === params.currentUserId) {
      mySum += r.answererScore;
      myTurns += 1;
      if (r.answererAccuracy && r.answererAccuracy > 0) {
        accSum += r.answererAccuracy;
        accCount += 1;
      }
      if (r.answererWpm && r.answererWpm > 0) {
        wpmSum += r.answererWpm;
        wpmCount += 1;
      }
    }
  }
  const avgS = myTurns > 0 ? mySum / myTurns : 0;
  const isSolo = Boolean(params.soloMode);
  const winnerUserId = isSolo
    ? null
    : params.player1Total > params.player2Total
    ? params.player1Id
    : params.player2Total > params.player1Total
    ? params.player2Id
    : null;
  const outcome =
    winnerUserId === null ? 'draw' : winnerUserId === params.currentUserId ? 'win' : 'loss';
  const tokensAwarded = isSolo
    ? Math.min(5, Math.max(0, Math.round(avgS / 20)))
    : Math.round(
        (outcome === 'win'
          ? 25 + 0.25 * avgS
          : outcome === 'draw'
          ? 15 + 0.15 * avgS
          : 8 + 0.1 * avgS) * scale
      );
  const xpAwarded = isSolo
    ? Math.max(5, Math.round((40 + 0.35 * avgS) * scale * 0.25))
    : Math.round(
        (outcome === 'win'
          ? 60 + 0.5 * avgS
          : outcome === 'draw'
          ? 40 + 0.35 * avgS
          : 25 + 0.25 * avgS) * scale
      );

  const settleLockKey = `vox_settled_${code}`;
  const alreadyLocal =
    typeof localStorage !== 'undefined' && Boolean(localStorage.getItem(settleLockKey));
  if (!alreadyLocal) {
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(settleLockKey, '1');
      } catch {
        // ignore quota errors
      }
    }
    const prevRounds = Number(store.profile.roundsPlayed || 0);
    const nextAcc =
      accCount > 0
        ? prevRounds === 0
          ? Math.round(accSum / accCount)
          : Math.round(
              ((store.profile.avgAccuracy || 0) * prevRounds + accSum / accCount) /
                (prevRounds + 1)
            )
        : store.profile.avgAccuracy || 0;
    const nextWpm =
      wpmCount > 0
        ? prevRounds === 0
          ? Math.round(wpmSum / wpmCount)
          : Math.round(
              ((store.profile.avgWpm || 0) * prevRounds + wpmSum / wpmCount) / (prevRounds + 1)
            )
        : store.profile.avgWpm || 0;

    store.profile.arcadeXp += xpAwarded;
    store.profile.tokens += tokensAwarded;
    store.profile.rankTier = computeRankTier(store.profile.arcadeXp);
    store.profile.roundsPlayed = prevRounds + Math.max(1, params.rounds.length);
    store.profile.avgAccuracy = nextAcc;
    store.profile.avgWpm = nextWpm;
    store.profile.updatedAt = Date.now();
    if (isSolo) {
      store.profile.soloSessions = Number(store.profile.soloSessions || 0) + 1;
    } else {
      store.profile.matchesPlayed = Number(store.profile.matchesPlayed || 0) + 1;
      if (outcome === 'win') {
        store.profile.wins += 1;
        store.profile.winStreak += 1;
        store.profile.bestWinStreak = Math.max(store.profile.bestWinStreak, store.profile.winStreak);
      } else if (outcome === 'loss') {
        store.profile.losses += 1;
        store.profile.winStreak = 0;
      } else {
        store.profile.draws += 1;
        store.profile.winStreak = 0;
      }
    }
    if (store.rooms[code]) {
      store.rooms[code].status = 'finished';
    }
    writeLocalStore(store);
  }

  return {
    ok: true,
    alreadySettled: alreadyLocal,
    soloMode: isSolo,
    matchId: `local_${code}`,
    roomCode: code,
    winnerUserId,
    player1Id: params.player1Id,
    player2Id: params.player2Id,
    player1Total: params.player1Total,
    player2Total: params.player2Total,
    tokensAwarded,
    xpAwarded,
    roundsCount: params.rounds.length,
    settledAt: Date.now(),
    gameProfile: { ...store.profile },
  };
}

export async function submitShadowRecovery(params: {
  roomCode: string;
  round: number;
  role: 'asker' | 'answerer';
  expectedText: string;
  spokenText: string;
  skills?: string[];
}): Promise<{
  ok: boolean;
  recovered: boolean;
  alreadyClaimed?: boolean;
  matchPct: number;
  xpAwarded: number;
  recoveredSkills?: string[];
  gameProfile?: GameProfile;
  error?: string;
}> {
  const res = await callServerlessEndpoint<{
    ok: boolean;
    recovered: boolean;
    alreadyClaimed?: boolean;
    matchPct: number;
    xpAwarded: number;
    recoveredSkills?: string[];
    gameProfile?: GameProfile;
    error?: string;
  }>('shadowRecover', {
    roomCode: normalizeRoomCode(params.roomCode || 'SOLO'),
    round: params.round,
    role: params.role,
    expectedText: params.expectedText,
    spokenText: params.spokenText,
    skills: params.skills || [],
  });
  if (res.source === 'tgcloud' && res.data) {
    return res.data;
  }

  // Local-preview fallback: compute match client-side and grant +5 XP once per round
  const store = readLocalStore();
  const key = `shadow_${params.roomCode}_${params.round}_${params.role}`;
  const existing = (store.profile.perGameRatings as Record<string, number>)?.[key];
  if (existing) {
    return {
      ok: true,
      recovered: true,
      alreadyClaimed: true,
      matchPct: 100,
      xpAwarded: 0,
      gameProfile: { ...store.profile },
    };
  }
  store.profile.arcadeXp += 5;
  store.profile.rankTier = computeRankTier(store.profile.arcadeXp);
  store.profile.perGameRatings = {
    ...(store.profile.perGameRatings || {}),
    [key]: 1,
  };
  store.profile.updatedAt = Date.now();
  writeLocalStore(store);
  return {
    ok: true,
    recovered: true,
    alreadyClaimed: false,
    matchPct: 100,
    xpAwarded: 5,
    gameProfile: { ...store.profile },
  };
}

export async function listGhostDuels(): Promise<{
  ok: boolean;
  ghosts: GhostTapeRecord[];
  dailyRemaining: number;
  dailyCap: number;
}> {
  const res = await callServerlessEndpoint<{
    ok: boolean;
    ghosts: GhostTapeRecord[];
    dailyRemaining: number;
    dailyCap: number;
  }>('listGhosts', {});
  if (res.source === 'tgcloud' && res.data?.ok) {
    return res.data;
  }

  // Local-preview fallback: built-in Academy Sparring Ghost (Band 6.0)
  return {
    ok: true,
    dailyRemaining: 5,
    dailyCap: 5,
    ghosts: [
      {
        tapeId: 'academy_sparring_band6_coffee',
        ownerUserId: '0',
        ownerDisplayName: 'Academy Ghost',
        ownerUsername: 'sparring',
        ownerAvatarUrl: '',
        ownerEstimatedBand: 6.0,
        isBuiltIn: true,
        topicId: 'coffee-shop',
        topicTitle: 'Coffee Shop',
        paceMode: 'classic',
        askerScore: 82,
        answererScore: 79,
        totalScore: 161,
        createdAt: 1700000000000,
        payload: {
          topicId: 'coffee-shop',
          paceMode: 'classic',
          asker: {
            questionClean: 'Why do you think many students enjoy studying at a coffee shop?',
            writeMs: 18500,
            speakMs: 4200,
            score: 82,
            wpm: 128,
            typingCurve: [10, 26, 42, 58, 72, 84, 95, 100],
          },
          answerer: {
            answerClean: 'They like the calm background noise and warm drinks that keep them focused.',
            writeMs: 21000,
            speakMs: 4800,
            score: 79,
            wpm: 122,
          },
        },
      },
    ],
  };
}

export async function settleGhostDuel(params: {
  tapeId: string;
  attemptId: string;
  paceMode: 'classic' | 'blitz';
  durationSec: number;
  myAskerScore: number;
  myAnswererScore: number;
  myAskerWpm: number;
  myAnswererWpm: number;
  myQuestionText: string;
  myAnswerText: string;
  ghostTotalScore: number;
  askerSkills?: { failedSkills: string[]; passedSkills: string[] };
  answererSkills?: { failedSkills: string[]; passedSkills: string[] };
}): Promise<GhostDuelSettlementResult> {
  const res = await callServerlessEndpoint<GhostDuelSettlementResult>('settleGhostDuel', params);
  if (res.source === 'tgcloud' && res.data?.ok) {
    return res.data;
  }

  const myTotal = Math.max(0, Math.round(params.myAskerScore)) + Math.max(0, Math.round(params.myAnswererScore));
  const outcome: 'win' | 'loss' | 'draw' =
    myTotal > params.ghostTotalScore ? 'win' : myTotal < params.ghostTotalScore ? 'loss' : 'draw';
  const tokensAwarded = outcome === 'win' ? 12 : outcome === 'draw' ? 8 : 4;
  const xpAwarded = outcome === 'win' ? 28 : outcome === 'draw' ? 20 : 14;
  const store = readLocalStore();
  store.profile.tokens += tokensAwarded;
  store.profile.arcadeXp += xpAwarded;
  store.profile.rankTier = computeRankTier(store.profile.arcadeXp);
  store.profile.updatedAt = Date.now();
  writeLocalStore(store);

  return {
    ok: true,
    outcome,
    myTotal,
    ghostTotal: params.ghostTotalScore,
    tokensAwarded,
    xpAwarded,
    dailyRemaining: 4,
    prevBand: store.profile.estimatedBand ?? 5.0,
    estimatedBand: store.profile.estimatedBand ?? 5.0,
    bandDelta: 0,
    gameProfile: { ...store.profile },
  };
}

export interface OpenRoomListingItem {
  roomCode: string;
  gameId: string;
  hostUserId: string;
  hostDisplayName: string;
  hostAvatarUrl?: string;
  hostCardTheme?: string;
  hostAvatarFrame?: string;
  hostCardSlots?: Partial<CardSlotsConfig> & { roomBarSkin?: string };
  totalRounds: number;
  roleMode: 'one_by_one' | 'random';
  paceMode: 'classic' | 'blitz';
  playersCount: number;
  isFull?: boolean;
  createdAt: number;
  room: GameRoomRecord;
}

const SWR_CACHE_KEY = 'pa_games_swr_v1';
const REQUEST_TIMEOUT_MS = 6000;

export interface GamesHubSwrSnapshot {
  updatedAt: number;
  gameProfile: GameProfile;
  friends: FriendPresence[];
  rooms: GameRoomRecord[];
  incomingFriendRequests: FriendRequestItem[];
  outgoingFriendRequests: FriendRequestItem[];
  myOpenRoom?: GameRoomRecord | null;
  friendOpenRooms?: OpenRoomListingItem[];
}

let _swrMemory: GamesHubSwrSnapshot | null = null;
const _inFlight = new Map<string, Promise<unknown>>();

export function readGamesHubSwrCache(): GamesHubSwrSnapshot | null {
  if (_swrMemory) return _swrMemory;
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SWR_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GamesHubSwrSnapshot;
    if (parsed && parsed.gameProfile) {
      _swrMemory = parsed;
      return parsed;
    }
  } catch {
    // ignore corrupt storage
  }
  return null;
}

function writeGamesHubSwrCache(patch: Partial<GamesHubSwrSnapshot>): void {
  const prev = readGamesHubSwrCache() || {
    updatedAt: 0,
    gameProfile: { ...DEFAULT_PROFILE },
    friends: [],
    rooms: [],
    incomingFriendRequests: [],
    outgoingFriendRequests: [],
  };
  const next: GamesHubSwrSnapshot = {
    ...prev,
    ...patch,
    updatedAt: Date.now(),
  };
  _swrMemory = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SWR_CACHE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  }
}

function dedupeInFlight<T>(key: string, factory: () => Promise<T>): Promise<T> {
  const existing = _inFlight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const controller = new AbortController();
  let timer: number | undefined;
  const guarded = Promise.race([
    factory(),
    new Promise<T>((_, reject) => {
      if (typeof window !== 'undefined') {
        timer = window.setTimeout(() => {
          controller.abort();
          reject(new Error(`Request timeout: ${key}`));
        }, REQUEST_TIMEOUT_MS);
      }
    }),
  ]).finally(() => {
    if (timer !== undefined && typeof window !== 'undefined') window.clearTimeout(timer);
    _inFlight.delete(key);
  });
  void controller.signal;
  _inFlight.set(key, guarded);
  return guarded;
}

export async function listOpenRooms(): Promise<{
  ok: boolean;
  myOpenRoom: GameRoomRecord | null;
  friendOpenRooms: OpenRoomListingItem[];
  openCount: number;
}> {
  return dedupeInFlight('listOpenRooms', async () => {
    const res = await callServerlessEndpoint<{
      ok: boolean;
      myOpenRoom: GameRoomRecord | null;
      friendOpenRooms: OpenRoomListingItem[];
      openCount: number;
    }>('listOpenRooms', {});
    if (res.source === 'tgcloud' && res.data?.ok) {
      writeGamesHubSwrCache({
        myOpenRoom: res.data.myOpenRoom || null,
        friendOpenRooms: res.data.friendOpenRooms || [],
      });
      return res.data;
    }
    const cached = readGamesHubSwrCache();
    return {
      ok: true,
      myOpenRoom: cached?.myOpenRoom ?? null,
      friendOpenRooms: cached?.friendOpenRooms ?? [],
      openCount: (cached?.myOpenRoom ? 1 : 0) + (cached?.friendOpenRooms?.length ?? 0),
    };
  });
}

export async function getGameFriendsAndRooms(): Promise<{
  ok: boolean;
  source: 'tgcloud' | 'local-preview';
  gameProfile: GameProfile;
  friends: FriendPresence[];
  rooms: GameRoomRecord[];
  incomingFriendRequests: FriendRequestItem[];
  outgoingFriendRequests: FriendRequestItem[];
}> {
  return dedupeInFlight('getGameFriends', async () => {
    const res = await callServerlessEndpoint<{
      ok: boolean;
      gameProfile?: GameProfile;
      friends?: FriendPresence[];
      rooms?: GameRoomRecord[];
      incomingFriendRequests?: FriendRequestItem[];
      outgoingFriendRequests?: FriendRequestItem[];
    }>('getGameFriends', {});
    if (res.source === 'tgcloud' && res.data?.ok) {
      const payload = {
        ok: true,
        source: 'tgcloud' as const,
        gameProfile: res.data.gameProfile || { ...DEFAULT_PROFILE },
        friends: res.data.friends || [],
        rooms: res.data.rooms || [],
        incomingFriendRequests: res.data.incomingFriendRequests || [],
        outgoingFriendRequests: res.data.outgoingFriendRequests || [],
      };
      writeGamesHubSwrCache(payload);
      return payload;
    }
    const store = readLocalStore();
    const profile: GameProfile = {
      ...DEFAULT_PROFILE,
      ...store.profile,
      rankTier: store.profile.rankTier || computeRankTier(store.profile.arcadeXp),
    };
    const friends = store.friends.map((f) => ({
      ...f,
      avatarUrl: f.avatarUrl || f.photoUrl || '',
      tokens: Number(f.tokens || 0),
      rankTier: f.rankTier || computeRankTier(f.arcadeXp),
    }));
    const rooms = Object.values(store.rooms)
      .filter((r) => r.status !== 'expired')
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 12);
    return {
      ok: true,
      source: 'local-preview',
      gameProfile: profile,
      friends,
      rooms,
      incomingFriendRequests: [],
      outgoingFriendRequests: [],
    };
  });
}

export async function sendFriendRequest(params: {
  username?: string;
  targetUserId?: string;
}): Promise<{
  ok: boolean;
  alreadyFriends?: boolean;
  alreadySent?: boolean;
  autoAccepted?: boolean;
  notFound?: boolean;
  message?: string;
  error?: string;
}> {
  const payload: Record<string, unknown> = {};
  if (params.targetUserId) {
    payload.targetUserId = Number(params.targetUserId);
  } else {
    const clean = String(params.username || '').trim().replace(/^@+/, '').toLowerCase();
    if (clean.length < 3) {
      return { ok: false, error: 'Enter a valid Telegram @username.' };
    }
    payload.username = clean;
  }

  const res = await callServerlessEndpoint<{
    ok: boolean;
    alreadyFriends?: boolean;
    alreadySent?: boolean;
    autoAccepted?: boolean;
    notFound?: boolean;
    message?: string;
    error?: string;
  }>('sendFriendRequest', payload);

  if (res.source === 'tgcloud' && res.data) {
    return res.data;
  }
  return {
    ok: false,
    error: 'Friend requests run inside Telegram once your friend has opened the bot.',
  };
}

export async function respondToFriendRequest(params: {
  requestId: string;
  action: 'accept' | 'decline';
}): Promise<{
  ok: boolean;
  status?: 'accepted' | 'declined';
  relationship?: PublicPlayerProfile['relationship'];
  cooldownUntil?: number;
  error?: string;
}> {
  const res = await callServerlessEndpoint<{
    ok: boolean;
    status?: 'accepted' | 'declined';
    relationship?: PublicPlayerProfile['relationship'];
    cooldownUntil?: number;
    error?: string;
  }>('respondFriendRequest', {
    requestId: params.requestId,
    action: params.action,
  });
  if (res.source === 'tgcloud' && res.data) {
    return res.data;
  }
  return { ok: false, error: 'Open inside Telegram to respond to friend requests.' };
}

export async function inspectFriendProfile(params: {
  targetUserId: string;
  fromInviteCard?: boolean;
}): Promise<{
  ok: boolean;
  notFound?: boolean;
  profile?: PublicPlayerProfile;
  error?: string;
}> {
  const numericId = Number(String(params.targetUserId || '').replace(/[^0-9]/g, ''));
  if (!Number.isFinite(numericId) || numericId <= 0) {
    return { ok: false, error: 'Invalid player ID.' };
  }

  const res = await callServerlessEndpoint<{
    ok: boolean;
    notFound?: boolean;
    profile?: PublicPlayerProfile;
    error?: string;
  }>('inspectFriendProfile', {
    targetUserId: numericId,
    fromInviteCard: Boolean(params.fromInviteCard),
  });

  if (res.source === 'tgcloud' && res.data) {
    return res.data;
  }

  // Graceful local preview fallback
  const store = readLocalStore();
  const knownFriend = store.friends.find((f) => f.telegramId === String(numericId));
  return {
    ok: true,
    profile: {
      userId: String(numericId),
      displayName: knownFriend?.displayName || `Player ${String(numericId).slice(-4)}`,
      username: knownFriend?.username || '',
      avatarUrl: knownFriend?.avatarUrl || knownFriend?.photoUrl || '',
      rankTier: knownFriend?.rankTier || 'Bronze',
      tokens: knownFriend?.tokens || 0,
      arcadeXp: knownFriend?.arcadeXp || 0,
      wins: knownFriend?.wins || 0,
      losses: knownFriend?.losses || 0,
      bestWinStreak: 0,
      memberSince: knownFriend?.createdAt || Date.now(),
      isOnline: Boolean(knownFriend?.isOnline),
      inRoomCode: knownFriend?.inRoomCode || null,
      relationship: knownFriend ? 'friends' : params.fromInviteCard ? 'pending_in' : 'none',
      requestId: params.fromInviteCard ? `local_fr_${numericId}` : null,
      materialized: Boolean(params.fromInviteCard && !knownFriend),
    },
  };
}

export async function cancelFriendRequest(params: {
  requestId: string;
}): Promise<{ ok: boolean; status?: 'cancelled'; error?: string }> {
  const res = await callServerlessEndpoint<{
    ok: boolean;
    status?: 'cancelled';
    error?: string;
  }>('cancelFriendRequest', { requestId: params.requestId });
  if (res.source === 'tgcloud' && res.data) {
    return res.data;
  }
  return { ok: false, error: 'Open inside Telegram to cancel friend requests.' };
}

export async function removeFriend(params: {
  targetUserId: string;
}): Promise<{ ok: boolean; status?: 'removed'; error?: string }> {
  const numericId = Number(String(params.targetUserId || '').replace(/[^0-9]/g, ''));
  const res = await callServerlessEndpoint<{
    ok: boolean;
    status?: 'removed';
    error?: string;
  }>('removeFriend', { targetUserId: numericId });
  if (res.source === 'tgcloud' && res.data) {
    return res.data;
  }
  return { ok: false, error: 'Open inside Telegram to manage friends.' };
}

export async function searchGameFriends(
  rawQuery: string,
  signal?: AbortSignal
): Promise<{
  ok: boolean;
  status: 'too_short' | 'found' | 'external_telegram_user' | 'no_results' | 'rate_limited';
  query: string;
  results: FriendSearchResult[];
  rateLimited?: boolean;
  error?: string;
}> {
  const clean = String(rawQuery || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
  if (clean.length < 3) {
    return { ok: true, status: 'too_short', query: clean, results: [] };
  }
  if (signal?.aborted) {
    return { ok: false, status: 'no_results', query: clean, results: [] };
  }

  const res = await callServerlessEndpoint<{
    ok: boolean;
    status?: 'too_short' | 'found' | 'external_telegram_user' | 'no_results';
    query?: string;
    results?: FriendSearchResult[];
    rateLimited?: boolean;
    error?: string;
  }>('searchGameFriends', { query: clean });

  if (signal?.aborted) {
    return { ok: false, status: 'no_results', query: clean, results: [] };
  }

  if (res.source === 'tgcloud' && res.data) {
    if (res.data.rateLimited) {
      return {
        ok: false,
        status: 'rate_limited',
        query: clean,
        results: [],
        rateLimited: true,
        error: res.data.error || 'Too many searches. Please wait a minute.',
      };
    }
    return {
      ok: Boolean(res.data.ok),
      status: res.data.status || (res.data.results?.length ? 'found' : 'no_results'),
      query: res.data.query || clean,
      results: Array.isArray(res.data.results) ? res.data.results : [],
      error: res.data.error,
    };
  }

  // Local browser preview fallback
  const store = readLocalStore();
  const matched: FriendSearchResult[] = store.friends
    .filter(
      (f) =>
        (f.username || '').toLowerCase().includes(clean) ||
        f.displayName.toLowerCase().includes(clean)
    )
    .slice(0, 8)
    .map((f) => ({
      userId: f.telegramId,
      displayName: f.displayName,
      username: f.username || '',
      avatarUrl: f.avatarUrl || f.photoUrl || '',
      rankTier: f.rankTier,
      tokens: f.tokens,
      arcadeXp: f.arcadeXp,
      wins: f.wins || 0,
      losses: f.losses || 0,
      bestWinStreak: 0,
      memberSince: f.createdAt || 0,
      isOnline: f.isOnline,
      inRoomCode: f.inRoomCode || null,
      relationship: 'friends',
    }));

  if (matched.length > 0) {
    return { ok: true, status: 'found', query: clean, results: matched };
  }
  if (/^[a-z0-9_]{5,32}$/.test(clean)) {
    return { ok: true, status: 'external_telegram_user', query: clean, results: [] };
  }
  return { ok: true, status: 'no_results', query: clean, results: [] };
}

export async function addFriendByUsername(usernameRaw: string): Promise<{
  ok: boolean;
  friend?: FriendPresence;
  message?: string;
  error?: string;
}> {
  return sendFriendRequest({ username: usernameRaw });
}

function playTone(frequencyHz: number, durationMs = 90): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = frequencyHz;
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationMs / 1000 + 0.02);
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, durationMs + 100);
  } catch {
    // ignore audio block
  }
}

export function buildGameHostSdk(params: {
  currentUser: GamePlayerIdentity;
  room: GameRoomRecord;
  networkMode: GameNetworkMode;
  units: UnitModule[];
  onSaveToSrs: (entry: UnitModule['guidebookVocab'][number]) => void;
  registerCleanup: (fn: () => void) => void;
  onMatchFinished: (payload: {
    summary: GameMatchSummary;
    room?: GameRoomRecord;
    winnerUserId?: string | null;
    gameProfile?: GameProfile;
  }) => void;
  onProfileUpdated?: (profile: GameProfile) => void;
  onRematchSameRules?: () => void;
  onExit: () => void;
}): GameHostSDK {
  const findUnitVocab = (lemma: string): UnitModule['guidebookVocab'][number] | null => {
    const clean = lemma.trim().toLowerCase();
    for (const unit of params.units) {
      const hit = unit.guidebookVocab.find((v) => v.word.trim().toLowerCase() === clean);
      if (hit) return hit;
    }
    return null;
  };

  const saveWordsToSrs = (lemmas: string[]): number => {
    let saved = 0;
    const seen = new Set<string>();
    for (const raw of lemmas) {
      const clean = raw.trim().toLowerCase();
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      const found = findUnitVocab(clean);
      params.onSaveToSrs(
        found || {
          word: raw.trim(),
          ipa: '',
          pos: 'academic',
          bandLevel: 'Band 7+',
          meaningAr: '',
          meaningEn: 'Saved from a competitive game round for review.',
          collocation: raw.trim(),
          example: `Review "${raw.trim()}" in context to use it accurately under exam pressure.`,
        }
      );
      saved += 1;
    }
    return saved;
  };

  const submitResult = async (summary: GameMatchSummary) => {
    const res = await submitGameResult({
      roomCode: params.room.roomCode,
      currentUser: params.currentUser,
      summary,
    });
    return {
      ok: res.ok,
      room: res.room,
      winnerUserId: res.winnerUserId,
      gameProfile: res.gameProfile,
    };
  };

  return {
    currentUser: params.currentUser,
    room: params.room,
    audio: {
      stopAll: () => {
        if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
      },
      playTone,
      isMicSupported: () =>
        typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia),
    },
    lexicon: { saveWordsToSrs, findUnitVocab },
    transport: {
      mode: params.networkMode,
      roomCode: params.room.roomCode,
      submitResult,
      refreshRoom: async () => (await getGameRoom(params.room.roomCode)).room,
    },
    onComplete: async (summary) => {
      const res = await submitResult(summary);
      params.onMatchFinished({
        summary,
        room: res.room,
        winnerUserId: res.winnerUserId,
        gameProfile: res.gameProfile,
      });
    },
    onProfileUpdated: params.onProfileUpdated,
    onRematchSameRules: params.onRematchSameRules,
    onExit: params.onExit,
    registerCleanup: params.registerCleanup,
  };
}

// ============================================================================
// Revision 29: User Customization & Smart Notification Preferences Client
// ============================================================================
import type { CardSlotsConfig, UserCustomizationState } from './cardThemes';
import { CARD_THEMES } from './cardThemes';

const CUSTOMIZATION_CACHE_KEY = 'bandquest_user_customization_v1';

const DEFAULT_CUSTOMIZATION: UserCustomizationState = {
  botDmEnabled: true,
  tgWriteAllowed: false,
  dmPrefs: {
    room_invites: true,
    friend_requests: true,
    ghost_beaten: true,
  },
  profileCardTheme: 'frost_glass',
  roomCardTheme: 'frost_glass',
  avatarFrame: 'clean_ring',
  cardSlots: {
    avatarDeco: 'none',
    nameplate: 'none',
    cardCrown: 'none',
    backdrop: 'none',
  },
  ownedThemes: ['frost_glass', 'sky_aurora', 'emerald_pulse'],
  coins: 0,
};

let _customizationMemory: UserCustomizationState | null = null;

export function readUserCustomizationCache(): UserCustomizationState {
  if (_customizationMemory) return _customizationMemory;
  if (typeof window === 'undefined') return { ...DEFAULT_CUSTOMIZATION };
  try {
    const raw = window.localStorage.getItem(CUSTOMIZATION_CACHE_KEY);
    if (!raw) return { ...DEFAULT_CUSTOMIZATION };
    const parsed = JSON.parse(raw) as Partial<UserCustomizationState>;
    const merged: UserCustomizationState = {
      ...DEFAULT_CUSTOMIZATION,
      ...parsed,
      dmPrefs: {
        ...DEFAULT_CUSTOMIZATION.dmPrefs,
        ...(parsed.dmPrefs || {}),
      },
      cardSlots: {
        ...DEFAULT_CUSTOMIZATION.cardSlots,
        ...(parsed.cardSlots || {}),
      },
      ownedThemes: Array.isArray(parsed.ownedThemes)
        ? parsed.ownedThemes
        : DEFAULT_CUSTOMIZATION.ownedThemes,
    };
    _customizationMemory = merged;
    return merged;
  } catch {
    return { ...DEFAULT_CUSTOMIZATION };
  }
}

function writeUserCustomizationCache(next: UserCustomizationState): void {
  _customizationMemory = next;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CUSTOMIZATION_CACHE_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
  try {
    window.dispatchEvent(new CustomEvent('pa_customization_updated', { detail: next }));
  } catch {
    // ignore custom event failure
  }
}

export async function getUserCustomization(): Promise<{
  ok: boolean;
  customization: UserCustomizationState;
  source: 'tgcloud' | 'local';
}> {
  if (!isTelegramServerlessLive()) {
    return { ok: true, customization: readUserCustomizationCache(), source: 'local' };
  }
  const res = await callServerlessEndpoint<{
    ok: boolean;
    customization?: UserCustomizationState;
  }>('userCustomization', { action: 'get' });
  if (res.source === 'tgcloud' && res.data?.ok && res.data.customization) {
    writeUserCustomizationCache(res.data.customization);
    return { ok: true, customization: res.data.customization, source: 'tgcloud' };
  }
  return { ok: true, customization: readUserCustomizationCache(), source: 'local' };
}

export async function saveNotificationPrefs(patch: {
  botDmEnabled?: boolean;
  tgWriteAllowed?: boolean;
  dmPrefs?: Partial<UserCustomizationState['dmPrefs']>;
}): Promise<{ ok: boolean; customization: UserCustomizationState; error?: string }> {
  const prev = readUserCustomizationCache();
  const optimistic: UserCustomizationState = {
    ...prev,
    botDmEnabled: typeof patch.botDmEnabled === 'boolean' ? patch.botDmEnabled : prev.botDmEnabled,
    tgWriteAllowed:
      typeof patch.tgWriteAllowed === 'boolean' ? patch.tgWriteAllowed : prev.tgWriteAllowed,
    dmPrefs: {
      ...prev.dmPrefs,
      ...(patch.dmPrefs || {}),
    },
  };
  writeUserCustomizationCache(optimistic);

  if (!isTelegramServerlessLive()) {
    return { ok: true, customization: optimistic };
  }
  const res = await callServerlessEndpoint<{
    ok: boolean;
    customization?: UserCustomizationState;
    error?: string;
  }>('userCustomization', {
    action: 'save_notifications',
    ...patch,
  });
  if (res.source === 'tgcloud' && res.data?.ok && res.data.customization) {
    writeUserCustomizationCache(res.data.customization);
    return { ok: true, customization: res.data.customization };
  }
  return { ok: false, customization: optimistic, error: res.data?.error };
}

export async function unlockCardTheme(themeId: string): Promise<{
  ok: boolean;
  unlocked?: boolean;
  costCoins?: number;
  error?: string;
  errorCode?: string;
  customization: UserCustomizationState;
}> {
  const prev = readUserCustomizationCache();
  if (!isTelegramServerlessLive()) {
    const theme = CARD_THEMES.find((t) => t.id === themeId);
    if (!theme) return { ok: false, error: 'Theme not found.', customization: prev };
    if (prev.ownedThemes.includes(themeId)) {
      return { ok: true, unlocked: false, costCoins: 0, customization: prev };
    }
    const cost = theme.unlock.costCoins;
    if (prev.coins < cost) {
      return {
        ok: false,
        errorCode: 'INSUFFICIENT_COINS',
        error: `Need ${cost} Coins (you have ${prev.coins}).`,
        customization: prev,
      };
    }
    const next: UserCustomizationState = {
      ...prev,
      coins: prev.coins - cost,
      ownedThemes: [...prev.ownedThemes, themeId],
    };
    writeUserCustomizationCache(next);
    return { ok: true, unlocked: true, costCoins: cost, customization: next };
  }

  const res = await callServerlessEndpoint<{
    ok: boolean;
    unlocked?: boolean;
    costCoins?: number;
    error?: string;
    errorCode?: string;
    customization?: UserCustomizationState;
  }>('userCustomization', { action: 'unlock_theme', themeId });

  if (res.source === 'tgcloud' && res.data) {
    const next = res.data.customization || prev;
    if (res.data.customization) writeUserCustomizationCache(res.data.customization);
    return {
      ok: Boolean(res.data.ok),
      unlocked: res.data.unlocked,
      costCoins: res.data.costCoins,
      error: res.data.error,
      errorCode: res.data.errorCode,
      customization: next,
    };
  }
  return { ok: false, error: 'Could not unlock theme right now.', customization: prev };
}

export async function equipCardCustomization(patch: {
  profileCardTheme?: string;
  roomCardTheme?: string;
  avatarFrame?: string;
  cardSlots?: Partial<CardSlotsConfig>;
}): Promise<{ ok: boolean; customization: UserCustomizationState; error?: string }> {
  const prev = readUserCustomizationCache();
  const nextSlots: CardSlotsConfig = patch.cardSlots
    ? { ...prev.cardSlots, ...patch.cardSlots }
    : patch.profileCardTheme || patch.roomCardTheme
    ? (() => {
        const applied = patch.profileCardTheme || patch.roomCardTheme || 'frost_glass';
        const isArt = CARD_THEMES.some((t) => t.id === applied && t.hasArtBundle);
        const slotVal = isArt ? applied : 'none';
        return {
          avatarDeco: slotVal,
          nameplate: slotVal,
          cardCrown: slotVal,
          backdrop: slotVal,
        };
      })()
    : prev.cardSlots;
  const optimistic: UserCustomizationState = {
    ...prev,
    profileCardTheme: patch.profileCardTheme || prev.profileCardTheme,
    roomCardTheme: patch.roomCardTheme || prev.roomCardTheme,
    avatarFrame: patch.avatarFrame || prev.avatarFrame,
    cardSlots: nextSlots,
  };
  writeUserCustomizationCache(optimistic);

  if (!isTelegramServerlessLive()) {
    return { ok: true, customization: optimistic };
  }
  const res = await callServerlessEndpoint<{
    ok: boolean;
    customization?: UserCustomizationState;
    error?: string;
  }>('userCustomization', { action: 'equip', ...patch });
  if (res.source === 'tgcloud' && res.data?.ok && res.data.customization) {
    writeUserCustomizationCache(res.data.customization);
    return { ok: true, customization: res.data.customization };
  }
  return { ok: false, customization: prev, error: res.data?.error };
}
