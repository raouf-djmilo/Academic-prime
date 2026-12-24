// Presence TTL Engine (Revision 19B)
// TTL = 2.5 * T_hb + delta_jitter = 2.5 * 8s + 2s = 22s
import { db } from 'sdk';
import { eq } from 'sdk/db';
import { requireAuthUser } from './profileSync.js';
import { userPresence } from '../schema.js';

export const PRESENCE_HEARTBEAT_MS = 8000;
export const PRESENCE_JITTER_MS = 2000;
export const PRESENCE_TTL_MS = 2.5 * PRESENCE_HEARTBEAT_MS + PRESENCE_JITTER_MS; // 22000ms

export function isUserOnline(lastSeenAt, nowMs = Date.now()) {
  const ts = Number(lastSeenAt || 0);
  if (!Number.isFinite(ts) || ts <= 0) return false;
  const ageMs = nowMs - ts;
  return ageMs >= -PRESENCE_JITTER_MS && ageMs <= PRESENCE_TTL_MS;
}

export async function touchUserPresence(userId, inRoomCode = null, nowMs = Date.now()) {
  const cleanRoom = inRoomCode ? String(inRoomCode).trim().toUpperCase().slice(0, 12) : null;
  await db
    .insert(userPresence)
    .values({
      userId: Number(userId),
      lastSeenAt: nowMs,
      inRoomCode: cleanRoom,
    })
    .onConflictDoUpdate({
      target: userPresence.userId,
      set: {
        lastSeenAt: nowMs,
        inRoomCode: cleanRoom,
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
    map.set(uid, {
      lastSeenAt,
      isOnline: isUserOnline(lastSeenAt, nowMs),
      inRoomCode: row?.inRoomCode || null,
    });
  }
  return map;
}

export async function handlePresenceHeartbeat(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  await touchUserPresence(auth.telegramId, payload?.inRoomCode || null, now);
  return { ok: true, serverNowMs: now, ttlMs: PRESENCE_TTL_MS };
}
