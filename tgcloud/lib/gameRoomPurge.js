// Atomic Hard-Delete Room Purge Helper (Revision 25A.2)
// Leaf module imported by gameHandlers.js and gamePresence.js (prevents circular imports in tgcloud V8 isolate).
import { cache, db } from 'sdk';
import { eq } from 'sdk/db';
import { normalizeRoomCode } from './gameUtils.js';
import {
  gameInvites,
  gameParticipants,
  gameRooms,
  userPresence,
  voiceSignals,
} from '../schema.js';

export const REJOIN_GRACE_MS = 12 * 1000; // 12s grace before zero-player room destruction

/**
 * Hard-deletes every record belonging to a room across all related SQLite tables
 * and clears any user_presence.in_room_code pointer back to NULL.
 */
export async function purgeRoomAtomic(dbInstance, roomCode, options = {}) {
  const client = dbInstance || db;
  const code = normalizeRoomCode(roomCode);
  if (!code) return { purged: false, roomCode: '' };

  let oldRematchCode = normalizeRoomCode(options?.oldRoomCode || '');
  if (!oldRematchCode) {
    const cachedOld = await cache.get(`rematch_from:${code}`).catch(() => null);
    if (cachedOld) oldRematchCode = normalizeRoomCode(cachedOld);
  }
  if (!oldRematchCode) {
    const row = await client
      .select()
      .from(gameRooms)
      .where(eq(gameRooms.roomCode, code))
      .get()
      .catch(() => null);
    if (row?.configJson) {
      try {
        const cfg = JSON.parse(row.configJson);
        if (cfg && typeof cfg.isRematchFrom === 'string') {
          oldRematchCode = normalizeRoomCode(cfg.isRematchFrom);
        }
      } catch {
        // ignore malformed configJson
      }
    }
  }

  await client.delete(voiceSignals).where(eq(voiceSignals.roomCode, code)).run().catch(() => {});
  await client.delete(gameInvites).where(eq(gameInvites.roomCode, code)).run().catch(() => {});
  await client.delete(gameParticipants).where(eq(gameParticipants.roomCode, code)).run().catch(() => {});
  await client.delete(gameRooms).where(eq(gameRooms.roomCode, code)).run().catch(() => {});
  await client
    .update(userPresence)
    .set({ inRoomCode: null })
    .where(eq(userPresence.inRoomCode, code))
    .run()
    .catch(() => {});

  if (oldRematchCode) {
    await cache.delete(`rematch:${oldRematchCode}`).catch(() => {});
  }
  await cache.delete(`rematch_from:${code}`).catch(() => {});

  return { purged: true, roomCode: code };
}

/**
 * Purges a room if it has 0 participants or if every participant has been offline
 * past the 12-second rejoin grace window (skipping active async matches with 2 players unless closed/expired).
 */
export async function maybePurgeEmptyRoom(roomCode, nowMs = Date.now(), options = {}) {
  const code = normalizeRoomCode(roomCode);
  if (!code) return false;

  const roomRow = await db.select().from(gameRooms).where(eq(gameRooms.roomCode, code)).get();
  if (!roomRow) {
    await db
      .update(userPresence)
      .set({ inRoomCode: null })
      .where(eq(userPresence.inRoomCode, code))
      .run()
      .catch(() => {});
    return true;
  }

  const participants = await db
    .select()
    .from(gameParticipants)
    .where(eq(gameParticipants.roomCode, code))
    .all();

  if (!participants || participants.length === 0) {
    await purgeRoomAtomic(db, code);
    return true;
  }

  if (options.checkRejoinGrace && roomRow.status === 'waiting') {
    let anyActive = false;
    for (const p of participants) {
      const pr = await db.select().from(userPresence).where(eq(userPresence.userId, p.userId)).get();
      if (!pr) continue;
      const lastSeen = Number(pr.lastSeenAt || 0);
      const isFresh = lastSeen > 0 && nowMs - lastSeen <= REJOIN_GRACE_MS;
      if (pr.presenceState !== 'offline' && isFresh) {
        anyActive = true;
        break;
      }
      if (pr.presenceState === 'offline' && isFresh) {
        anyActive = true;
        break;
      }
    }
    if (!anyActive && nowMs - Number(roomRow.createdAt || 0) > REJOIN_GRACE_MS) {
      await purgeRoomAtomic(db, code);
      return true;
    }
  }

  return false;
}
