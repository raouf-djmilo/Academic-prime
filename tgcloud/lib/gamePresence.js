// 4-State Real-Time Presence Engine (Revision 24)
// States: 'online' | 'in_room' | 'away' | 'offline'
// Server-clock authoritative; supports instant beacon leave (`presenceLeave`).
import { db } from 'sdk';
import { eq } from 'sdk/db';
import { requireAuthUser } from './profileSync.js';
import { userPresence } from '../schema.js';
import { maybePurgeEmptyRoom } from './gameRoomPurge.js';
import {
  normalizeRawPresenceState,
  PRESENCE_HB_DEFAULT_MS,
  PRESENCE_HB_LOBBY_MS,
  PRESENCE_JITTER_MS,
  PRESENCE_TTL_AWAY_MS,
  PRESENCE_TTL_DEFAULT_MS,
  PRESENCE_TTL_ROOM_MS,
  resolvePresenceStatus,
} from './presenceFsm.js';

export const PRESENCE_HEARTBEAT_MS = PRESENCE_HB_DEFAULT_MS;
export const PRESENCE_TTL_MS = PRESENCE_TTL_DEFAULT_MS;
export {
  PRESENCE_HB_DEFAULT_MS,
  PRESENCE_HB_LOBBY_MS,
  PRESENCE_JITTER_MS,
  PRESENCE_TTL_AWAY_MS,
  PRESENCE_TTL_DEFAULT_MS,
  PRESENCE_TTL_ROOM_MS,
  resolvePresenceStatus,
};

export function isUserOnline(lastSeenAt, nowMs = Date.now(), rawState = 'online') {
  const status = resolvePresenceStatus({
    rawState,
    lastSeenAt,
    inRoomCode: null,
    serverNowMs: nowMs,
  });
  return status === 'online' || status === 'in_room';
}

export async function touchUserPresence(
  userId,
  inRoomCode = null,
  nowMs = Date.now(),
  rawState = 'online'
) {
  const normalizedState = normalizeRawPresenceState(rawState);
  const cleanRoom =
    normalizedState === 'offline'
      ? null
      : inRoomCode
      ? String(inRoomCode).trim().toUpperCase().slice(0, 12)
      : null;

  await db
    .insert(userPresence)
    .values({
      userId: Number(userId),
      lastSeenAt: nowMs,
      inRoomCode: cleanRoom,
      presenceState: normalizedState,
    })
    .onConflictDoUpdate({
      target: userPresence.userId,
      set: {
        lastSeenAt: nowMs,
        inRoomCode: cleanRoom,
        presenceState: normalizedState,
      },
    })
    .run();
}

export async function getPresenceMap(userIds, nowMs = Date.now()) {
  const map = new Map();
  const uniqueIds = Array.from(new Set(userIds.map((id) => Number(id)).filter((id) => id > 0)));
  for (const uid of uniqueIds) {
    const row = await db.select().from(userPresence).where(eq(userPresence.userId, uid)).get();
    const lastSeenAt = Number(row?.lastSeenAt || 0);
    const rawState = normalizeRawPresenceState(row?.presenceState || 'online');
    const inRoomCode = row?.inRoomCode || null;
    const presenceStatus = resolvePresenceStatus({
      rawState,
      lastSeenAt,
      inRoomCode,
      serverNowMs: nowMs,
    });
    const activeRoom = presenceStatus === 'in_room' ? inRoomCode : null;
    map.set(uid, {
      lastSeenAt,
      rawState,
      presenceStatus,
      isOnline: presenceStatus === 'online' || presenceStatus === 'in_room',
      inRoomCode: activeRoom,
    });
  }
  return map;
}

export async function handlePresenceHeartbeat(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  const rawState = normalizeRawPresenceState(payload?.state || 'online');
  const inRoomCode = payload?.inRoomCode || null;
  await touchUserPresence(auth.telegramId, inRoomCode, now, rawState);
  const presenceStatus = resolvePresenceStatus({
    rawState,
    lastSeenAt: now,
    inRoomCode,
    serverNowMs: now,
  });
  return {
    ok: true,
    state: rawState,
    presenceStatus,
    serverNowMs: now,
    ttlMs: inRoomCode ? PRESENCE_TTL_ROOM_MS : PRESENCE_TTL_DEFAULT_MS,
  };
}

export async function handlePresenceLeave(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  const prevRow = await db
    .select()
    .from(userPresence)
    .where(eq(userPresence.userId, auth.telegramId))
    .get()
    .catch(() => null);
  const prevRoomCode = payload?.inRoomCode || prevRow?.inRoomCode || null;
  await touchUserPresence(auth.telegramId, null, now, 'offline');
  if (prevRoomCode) {
    await maybePurgeEmptyRoom(prevRoomCode, now, { checkRejoinGrace: true }).catch(() => {});
  }
  return { ok: true, state: 'offline', presenceStatus: 'offline', serverNowMs: now };
}
