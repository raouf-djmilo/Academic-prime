// Dual-Channel Invite Client (Revision 19B) — Pure TypeScript, zero React JSX.
// Implements:
// - Client-side Token Bucket: B(t) = min(B_max, B(t0) + r*(t - t0)), B_max=3, r=1/5s
// - Deterministic Idempotency Key per (host, target, room)
// - Native Telegram.WebApp.requestWriteAccess() wrapper for Bot DM permission
// - Incoming invite polling, ACK (prevents 5s DM failover), and Accept/Decline
import { callServerlessEndpoint, getTelegramWebApp } from '../../services/tgServerless';
import type { FriendRequestItem, GameInvite, GameRoomRecord } from './types';

export const INVITE_EXPIRY_MS = 45_000;
export const INVITE_ACK_TIMEOUT_MS = 5_000;
export const TOKEN_BUCKET_MAX = 3;
export const TOKEN_BUCKET_REFILL_MS = 5_000; // 1 token / 5s

export interface TokenBucketState {
  tokens: number;
  lastRefillMs: number;
}

export function createTokenBucket(nowMs: number = Date.now()): TokenBucketState {
  return { tokens: TOKEN_BUCKET_MAX, lastRefillMs: nowMs };
}

export function consumeInviteToken(
  state: TokenBucketState,
  nowMs: number = Date.now()
): { allowed: boolean; retryAfterMs: number; nextState: TokenBucketState } {
  const elapsed = Math.max(0, nowMs - state.lastRefillMs);
  const refilled = Math.min(
    TOKEN_BUCKET_MAX,
    state.tokens + elapsed / TOKEN_BUCKET_REFILL_MS
  );

  if (refilled >= 1) {
    return {
      allowed: true,
      retryAfterMs: 0,
      nextState: { tokens: refilled - 1, lastRefillMs: nowMs },
    };
  }

  const missing = 1 - refilled;
  return {
    allowed: false,
    retryAfterMs: Math.ceil(missing * TOKEN_BUCKET_REFILL_MS),
    nextState: { tokens: refilled, lastRefillMs: nowMs },
  };
}

export function buildIdempotencyKey(hostUserId: string, targetUserId: string, roomCode: string): string {
  return `${String(hostUserId).trim()}:${String(targetUserId).trim()}:${String(roomCode).trim().toUpperCase()}`;
}

export function isInviteExpired(invite: Pick<GameInvite, 'expiresAt' | 'status'>, nowMs: number = Date.now()): boolean {
  if (invite.status !== 'pending') return true;
  return Number(invite.expiresAt || 0) <= nowMs;
}

let clientBucket: TokenBucketState = createTokenBucket();

/**
 * Official Telegram native dialog:
 * "Allow <Bot> to message you? [Cancel] [Allow]"
 * Unlocks direct Bot API DM game invites when the friend is offline / backgrounded.
 */
export function requestTelegramWriteAccess(): Promise<{ supported: boolean; granted: boolean }> {
  const tg = getTelegramWebApp();
  if (!tg?.requestWriteAccess) {
    return Promise.resolve({ supported: false, granted: false });
  }
  return new Promise((resolve) => {
    try {
      tg.requestWriteAccess?.((granted) => {
        resolve({ supported: true, granted: Boolean(granted) });
      });
    } catch {
      resolve({ supported: false, granted: false });
    }
  });
}

export async function sendGameInvite(params: {
  hostUserId: string;
  targetUserId: string;
  roomCode: string;
  gameId: string;
}): Promise<{
  ok: boolean;
  rateLimited?: boolean;
  retryAfterMs?: number;
  channel?: 'in_app' | 'bot_dm';
  dmSent?: boolean;
  deliveryStatus?: 'in_app_queued' | 'bot_dm_sent' | 'bot_dm_failed';
  invite?: GameInvite;
  deduplicated?: boolean;
  error?: string;
}> {
  const gate = consumeInviteToken(clientBucket, Date.now());
  clientBucket = gate.nextState;
  if (!gate.allowed) {
    return {
      ok: false,
      rateLimited: true,
      retryAfterMs: gate.retryAfterMs,
      error: `Please wait ${Math.ceil(gate.retryAfterMs / 1000)}s before sending another invite.`,
    };
  }

  const idempotencyKey = buildIdempotencyKey(params.hostUserId, params.targetUserId, params.roomCode);
  const res = await callServerlessEndpoint<{
    ok: boolean;
    channel?: 'in_app' | 'bot_dm';
    dmSent?: boolean;
    deliveryStatus?: 'in_app_queued' | 'bot_dm_sent' | 'bot_dm_failed';
    invite?: GameInvite;
    deduplicated?: boolean;
    error?: string;
  }>('sendGameInvite', {
    targetUserId: Number(params.targetUserId),
    roomCode: params.roomCode,
    gameId: params.gameId,
    idempotencyKey,
  });

  if (res.source === 'tgcloud' && res.data) {
    return res.data;
  }
  return {
    ok: true,
    channel: 'in_app',
    dmSent: false,
    deliveryStatus: 'in_app_queued',
    invite: {
      inviteId: `local-${idempotencyKey}`,
      roomCode: params.roomCode,
      gameId: params.gameId,
      hostUserId: params.hostUserId,
      hostDisplayName: 'You',
      targetUserId: params.targetUserId,
      channel: 'in_app',
      status: 'pending',
      ackedAt: null,
      expiresAt: Date.now() + INVITE_EXPIRY_MS,
      createdAt: Date.now(),
    },
  };
}

export async function pollIncomingNotifications(): Promise<{
  invites: GameInvite[];
  friendRequests: FriendRequestItem[];
}> {
  const res = await callServerlessEndpoint<{
    ok: boolean;
    invites?: GameInvite[];
    incomingFriendRequests?: FriendRequestItem[];
  }>('pollGameInvites', {});
  if (res.source === 'tgcloud' && res.data?.ok) {
    return {
      invites: Array.isArray(res.data.invites) ? res.data.invites : [],
      friendRequests: Array.isArray(res.data.incomingFriendRequests)
        ? res.data.incomingFriendRequests
        : [],
    };
  }
  return { invites: [], friendRequests: [] };
}

export async function pollIncomingInvites(): Promise<GameInvite[]> {
  const res = await pollIncomingNotifications();
  return res.invites;
}

export async function ackIncomingInvite(inviteId: string): Promise<void> {
  if (!inviteId || inviteId.startsWith('local-')) return;
  await callServerlessEndpoint('ackGameInvite', { inviteId }).catch(() => {});
}

export async function respondToInvite(params: {
  inviteId: string;
  action: 'accept' | 'decline';
}): Promise<{
  ok: boolean;
  status?: 'accepted' | 'declined' | 'expired';
  room?: GameRoomRecord | null;
  error?: string;
}> {
  const res = await callServerlessEndpoint<{
    ok: boolean;
    status?: 'accepted' | 'declined' | 'expired';
    room?: GameRoomRecord | null;
    error?: string;
  }>('respondGameInvite', {
    inviteId: params.inviteId,
    action: params.action,
  });
  if (res.source === 'tgcloud' && res.data) {
    return res.data;
  }
  return { ok: true, status: params.action === 'accept' ? 'accepted' : 'declined', room: null };
}
