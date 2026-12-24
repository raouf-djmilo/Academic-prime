// Ephemeral WebRTC Voice Signaling Relay (Revision 20A)
// Supports send / poll / clear with 60s TTL and lazy expired cleanup.
// Protected by requireAuthUser; pairs seamlessly with optional Go WebSocket relay.
import { db, EndpointError } from 'sdk';
import { and, asc, eq, gt, lt } from 'sdk/db';
import { requireAuthUser } from './profileSync.js';
import { normalizeRoomCode } from './gameHandlers.js';
import { gameParticipants, voiceSignals } from '../schema.js';

export const VOICE_SIGNAL_TTL_MS = 60_000;
const ALLOWED_TYPES = new Set(['ready', 'offer', 'answer', 'ice', 'leave']);

function makeSignalId() {
  return `vs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

async function pruneExpiredSignals(nowMs) {
  await db.delete(voiceSignals).where(lt(voiceSignals.expiresAt, nowMs)).run();
}

function buildIceServersFromEnv(ctx) {
  const servers = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ];
  const env = (ctx && ctx.env) || (typeof process !== 'undefined' && process.env ? process.env : {});
  const turnUrl = String(env.TURN_URL || '').trim();
  if (turnUrl) {
    const urls = turnUrl
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length > 0) {
      const entry = { urls };
      if (env.TURN_USERNAME) entry.username = String(env.TURN_USERNAME).trim();
      if (env.TURN_CREDENTIAL) entry.credential = String(env.TURN_CREDENTIAL).trim();
      servers.push(entry);
    }
  }
  return servers;
}

export async function handleGameVoiceSignal(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const now = Date.now();
  const action = String(payload.action || 'poll').trim();
  const roomCode = normalizeRoomCode(payload.roomCode);

  if (!roomCode) {
    throw new EndpointError('Missing room code', { code: 'INVALID_ROOM_CODE' });
  }

  // Verify caller belongs to this room before relaying/reading voice packets
  const membership = await db
    .select()
    .from(gameParticipants)
    .where(eq(gameParticipants.participantKey, `${roomCode}:${auth.telegramId}`))
    .get();
  if (!membership) {
    return { ok: false, error: 'Join this room before connecting voice.' };
  }

  // Lazy TTL purge keeps SQLite tiny without cron overhead
  await pruneExpiredSignals(now).catch(() => {});

  if (action === 'config') {
    const iceServers = buildIceServersFromEnv(ctx);
    const hasTurn = iceServers.some((s) =>
      (Array.isArray(s.urls) ? s.urls : [s.urls]).some((u) => /^turns?:/i.test(String(u)))
    );
    return { ok: true, iceServers, hasTurn, serverTime: now };
  }

  if (action === 'send') {
    const targetUserId = Number(payload.targetUserId || 0);
    const signalType = String(payload.signalType || '').trim();
    if (!targetUserId || targetUserId === auth.telegramId || !ALLOWED_TYPES.has(signalType)) {
      return { ok: false, error: 'Invalid voice signal packet.' };
    }
    const rawData =
      payload.data && typeof payload.data === 'object' ? JSON.stringify(payload.data) : '{}';
    if (rawData.length > 16_384) {
      return { ok: false, error: 'Signal payload too large.' };
    }

    const signalId = makeSignalId();
    await db
      .insert(voiceSignals)
      .values({
        signalId,
        roomCode,
        senderUserId: auth.telegramId,
        targetUserId,
        signalType,
        payloadJson: rawData,
        expiresAt: now + VOICE_SIGNAL_TTL_MS,
        createdAt: now,
      })
      .run();

    return { ok: true, signalId, expiresAt: now + VOICE_SIGNAL_TTL_MS };
  }

  if (action === 'clear') {
    await db
      .delete(voiceSignals)
      .where(
        and(eq(voiceSignals.roomCode, roomCode), eq(voiceSignals.targetUserId, auth.telegramId))
      )
      .run();
    return { ok: true };
  }

  // action === 'poll' — delivered signals are deleted atomically after read so no sinceTs cursor skips same-ms ICE packets
  const rows = await db
    .select()
    .from(voiceSignals)
    .where(
      and(
        eq(voiceSignals.roomCode, roomCode),
        eq(voiceSignals.targetUserId, auth.telegramId),
        gt(voiceSignals.expiresAt, now)
      )
    )
    .orderBy(asc(voiceSignals.createdAt))
    .all();

  const signals = (rows || []).slice(0, 60).map((r) => {
    let data = {};
    try {
      data = r.payloadJson ? JSON.parse(r.payloadJson) : {};
    } catch {
      data = {};
    }
    return {
      signalId: r.signalId,
      roomCode: r.roomCode,
      senderUserId: String(r.senderUserId),
      targetUserId: String(r.targetUserId),
      signalType: r.signalType,
      data,
      createdAt: Number(r.createdAt),
    };
  });

  for (const s of signals) {
    await db.delete(voiceSignals).where(eq(voiceSignals.signalId, s.signalId)).run();
  }

  return { ok: true, signals, serverTime: now };
}

