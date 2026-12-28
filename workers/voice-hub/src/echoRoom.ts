// Cloudflare Durable Object: EchoRoomDO (1 Room = 1 Isolated DO · WebSocket Hibernation)
// Authoritative 2–4 Player Simultaneous Audio-Only Shadowing State Machine:
//   PRELOAD (<=3s Ack gate) -> LISTEN (dynamic durationSec * playCount) -> SPEAK (<=14s + guard gap)
//   -> AUDIT (<=7s atomic gate w/ X/N graded) -> PODIUM (14s w/ Ready X/N early advance) -> FINISH
// Zero-Block Rule: disconnected/late players automatically score 0 (missed) on phaseEndsAt so the room NEVER freezes.
// Security: #1 winner clip lives STRICTLY in isolate memory (<=64KB, TTL 45s, wiped on next PRELOAD).
import { DurableObject } from 'cloudflare:workers';
import echoClipsPrivateJson from './echoClipsPrivate.json';
import {
  computeFocusCountdownMs,
  computeListenMsFromDuration,
  computeSpeakMsFromDuration,
} from './echoTiming';

export type EchoPhase = 'LOBBY' | 'PRELOAD' | 'LISTEN' | 'SPEAK' | 'AUDIT' | 'PODIUM' | 'FINISH';
export type EchoDifficulty = 'normal' | 'pro';
export type EchoRoomTier = 'silver' | 'gold';

export interface EchoDoEnv {
  ECHO_ROOM: DurableObjectNamespace<EchoRoomDO>;
  ALLOWED_ORIGINS?: string;
  TELEGRAM_BOT_TOKEN?: string;
  ECHO_SETTLE_SECRET?: string;
  AUDIT_SIGNING_SECRET?: string;
}

export interface EchoSettlementTicket {
  matchId: string;
  userId: string;
  rank: number;
  playerCount: number;
  roundsCompleted: number;
  totalRounds: number;
  difficulty: EchoDifficulty;
  avgScore: number;
  avgWordAcc: number;
  avgStress: number;
  avgRhythm: number;
  exp: number;
  sig: string;
}

interface PrivateEchoClip {
  clipId: string;
  sentenceId: string;
  accent: 'US' | 'UK';
  level: number;
  durationSec: number;
  text: string;
  hardWords: string[];
  targetPhonemes: string[];
  topic: string;
}

const PRIVATE_CLIP_LIST = ((echoClipsPrivateJson as { clips?: PrivateEchoClip[] }).clips || []);
const PRIVATE_CLIP_MAP = new Map<string, PrivateEchoClip>(PRIVATE_CLIP_LIST.map((c) => [c.clipId, c]));

export type EchoPlayerActivity = 'listening_again' | 'recording' | 'grading' | 'submitted';

interface EchoPlayerRecord {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  liveStatus: 'waiting' | 'preloading' | 'listening' | 'speaking' | 'uploading' | 'auditing' | 'done' | 'missed';
  activity?: EchoPlayerActivity;
  preloadReady?: boolean;
  totalScore: number;
  roundScores: number[];
  lastRoundScore: number | null;
  roundsCompleted: number;
  wordAccSum: number;
  stressSum: number;
  rhythmSum: number;
  gradedCount: number;
  connected: boolean;
}

interface EchoWordTip {
  word: string;
  tip: string;
}

interface EchoSubmission {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  status: 'done' | 'missed';
  score: number;
  axes: {
    wordAccuracy: number;
    phonemeClarity: number;
    stressIntonation: number;
    rhythmPace: number;
  };
  axesGraded: boolean;
  missedWords: string[];
  wordTips: EchoWordTip[];
  phonemeNote: string;
  transcript: string;
  replayUsed?: boolean;
  clipMime?: string;
}

interface EchoPendingStart {
  clipIds: string[];
  totalRounds: number;
  difficulty: EchoDifficulty;
  roomTier: EchoRoomTier;
  expectedPlayerIds: string[];
  allowedUserIds?: string[];
  requestedAt: number;
  deadlineAt: number;
}

interface EchoRoomState {
  roomCode: string;
  matchId: string;
  hostUserId: string;
  roomTier?: EchoRoomTier;
  allowedUserIds?: string[];
  expectedPlayerIds?: string[];
  pendingStart?: EchoPendingStart | null;
  phase: EchoPhase;
  roundIndex: number;
  totalRounds: number;
  clipIds: string[];
  difficulty: EchoDifficulty;
  displayMode: 'progressive' | 'scripted' | 'blind';
  phaseStartedAt: number;
  listenAudioStartsAt?: number;
  phaseEndsAt: number;
  players: Record<string, EchoPlayerRecord>;
  preloadAckIds: string[];
  podiumReadyIds: string[];
  rematchReadyIds: string[];
  settlementTickets: Record<string, EchoSettlementTicket>;
  roundSubmissions: Record<string, EchoSubmission>;
  roundResults: Array<EchoSubmission & { rank: number }>;
  topClipAvailable: boolean;
  topClipMime?: string;
  winnerClipReady?: boolean;
  winnerClipMime?: string;
  winnerClipUserId?: string;
  winnerClipToken?: string;
  updatedAt: number;
}

interface EchoSocketMeta {
  uid: string;
  roomCode: string;
  displayName: string;
  avatarUrl?: string;
}

const MAX_PLAYERS = 4;
const LOBBY_WAIT_MAX_MS = 8000;
const PRELOAD_MAX_MS = 5000; // 5.0s Sync Barrier so all players start LISTEN together
const AUDIT_MAX_MS = 15000;
const PODIUM_MS = 22000; // 22s comfortable review & Round MVP listening window
export const TOP_CLIP_MAX_BYTES = 180 * 1024; // 180 KB binary cap strictly in DO RAM (covers 4-6s iPhone audio/mp4)
export const TOP_CLIP_TTL_MS = 45_000;
const TICKET_TTL_MS = 5 * 60_000;
const STATE_KEY = 'echo_state_v2';
const MAX_MESSAGE_BYTES = 32_000; // WebSocket stays lean (ZERO Base64 audio frames over WS!)

export function generateWinnerClipToken(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID().replace(/-/g, '');
    }
  } catch {
    // fallback below
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

export function isValidWinnerClipToken(
  expected: string | undefined,
  provided: string | undefined
): boolean {
  if (!expected || !provided || expected.length < 16 || expected.length !== provided.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) {
    diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
  }
  return diff === 0;
}

function resolveSettleSecret(env: EchoDoEnv): string {
  const audit = String(env.AUDIT_SIGNING_SECRET || '').trim();
  if (audit) return audit;
  const direct = String(env.ECHO_SETTLE_SECRET || '').trim();
  if (direct) return direct;
  const botToken = String(env.TELEGRAM_BOT_TOKEN || '').trim();
  if (botToken) return `echo-settle-v1:${botToken}`;
  return '';
}

async function verifyEchoAuditPass(
  rawPass: unknown,
  secret: string,
  roomCode: string,
  hostUid: string,
  now = Date.now()
): Promise<{ ok: boolean; tier: EchoRoomTier; allowedUsers: string[] }> {
  if (!secret || !rawPass || typeof rawPass !== 'object') {
    return { ok: false, tier: 'silver', allowedUsers: [] };
  }
  const p = rawPass as Record<string, unknown>;
  const exp = Number(p.exp || 0);
  if (!Number.isFinite(exp) || exp <= now || exp > now + 28 * 60_000) {
    return { ok: false, tier: 'silver', allowedUsers: [] };
  }
  if (String(p.roomCode || '').toUpperCase() !== roomCode.toUpperCase()) {
    return { ok: false, tier: 'silver', allowedUsers: [] };
  }
  if (hostUid && String(p.hostUserId || '') !== hostUid) {
    return { ok: false, tier: 'silver', allowedUsers: [] };
  }
  const tier: EchoRoomTier = String(p.tier || '').toLowerCase() === 'gold' ? 'gold' : 'silver';
  const providedSig = String(p.sig || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(providedSig)) {
    return { ok: false, tier: 'silver', allowedUsers: [] };
  }
  const allowedList = Array.isArray(p.allowedUsers)
    ? Array.from(new Set(p.allowedUsers.map((u) => sanitizeUid(u)).filter(Boolean))).sort()
    : [];
  const msg = [
    'ap1',
    String(p.roomCode || '').toUpperCase(),
    String(p.gameId || ''),
    tier,
    Math.max(1, Math.min(6, Math.round(Number(p.maxRounds || 3)))),
    String(p.hostUserId || ''),
    allowedList.join(','),
    Math.round(exp),
  ].join('|');
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(msg));
  const bytes = new Uint8Array(sigBuf);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) hex += bytes[i].toString(16).padStart(2, '0');
  let diff = 0;
  for (let i = 0; i < hex.length; i += 1) diff |= hex.charCodeAt(i) ^ providedSig.charCodeAt(i);
  if (diff !== 0) {
    return { ok: false, tier: 'silver', allowedUsers: [] };
  }
  return { ok: true, tier, allowedUsers: allowedList };
}

function canonicalTicketMessage(t: Omit<EchoSettlementTicket, 'sig'>): string {
  return [
    'v1',
    t.matchId,
    t.userId,
    t.rank,
    t.playerCount,
    t.roundsCompleted,
    t.totalRounds,
    t.difficulty,
    t.avgScore,
    t.avgWordAcc,
    t.exp,
  ].join('|');
}

async function signSettlementTicket(
  payload: Omit<EchoSettlementTicket, 'sig'>,
  secret: string
): Promise<EchoSettlementTicket | null> {
  if (!secret) return null;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(canonicalTicketMessage(payload)));
  const bytes = new Uint8Array(sigBuf);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) hex += bytes[i].toString(16).padStart(2, '0');
  return { ...payload, sig: hex };
}

function safeClamp(v: unknown, lo = 0, hi = 100): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, Math.round(n)));
}

function getPlayCount(difficulty: EchoDifficulty, roundIndex: number): 1 | 2 {
  return difficulty === 'normal' && roundIndex <= 2 ? 2 : 1;
}

export { computeFocusCountdownMs };

function computeListenMs(clipId: string | undefined, difficulty: EchoDifficulty, _roundIndex: number): number {
  const clip = clipId ? PRIVATE_CLIP_MAP.get(clipId) : undefined;
  return computeListenMsFromDuration(clip?.durationSec || 3.2, difficulty);
}

export function computeSpeakMs(clipId: string | undefined, difficulty: EchoDifficulty = 'normal'): number {
  const clip = clipId ? PRIVATE_CLIP_MAP.get(clipId) : undefined;
  return computeSpeakMsFromDuration(clip?.durationSec || 3.2, difficulty);
}

function sanitizeUid(raw: unknown): string {
  return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

function sanitizeExpectedIds(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
    ? raw.split(',')
    : [];
  const out: string[] = [];
  for (const item of list) {
    const id = sanitizeUid(item);
    if (id && !out.includes(id)) out.push(id);
    if (out.length >= MAX_PLAYERS) break;
  }
  return out;
}

function dedupeClipIdsBySentence(rawIds: string[], totalRounds: number): string[] {
  const seenSentences = new Set<string>();
  const picked: string[] = [];
  for (const id of rawIds) {
    const clip = PRIVATE_CLIP_MAP.get(id);
    if (!clip) continue;
    if (seenSentences.has(clip.sentenceId)) continue;
    seenSentences.add(clip.sentenceId);
    picked.push(clip.clipId);
    if (picked.length >= totalRounds) break;
  }
  if (picked.length < totalRounds) {
    for (const clip of PRIVATE_CLIP_LIST) {
      if (seenSentences.has(clip.sentenceId)) continue;
      seenSentences.add(clip.sentenceId);
      picked.push(clip.clipId);
      if (picked.length >= totalRounds) break;
    }
  }
  return picked;
}

export class EchoRoomDO extends DurableObject<EchoDoEnv> {
  // Strictly in-memory transient #1 winner clip (NEVER persisted to SQLite or R2!)
  private transientTopClip: {
    roundIndex: number;
    userId: string;
    bytes: ArrayBuffer;
    mimeType: string;
    token: string;
    expiresAt: number;
  } | null = null;
  private transientCandidateClips = new Map<string, { bytes: ArrayBuffer; mimeType: string }>();

  constructor(ctx: DurableObjectState, env: EchoDoEnv) {
    super(ctx, env);
  }

  private safeSend(ws: WebSocket, obj: Record<string, unknown>): void {
    try {
      ws.send(JSON.stringify(obj));
    } catch {
      // socket closing
    }
  }

  private broadcast(obj: Record<string, unknown>): void {
    const raw = JSON.stringify(obj);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(raw);
      } catch {
        // ignore closed sockets
      }
    }
  }

  private getMeta(ws: WebSocket): EchoSocketMeta | null {
    try {
      const m = ws.deserializeAttachment() as EchoSocketMeta | null;
      return m && typeof m.uid === 'string' ? m : null;
    } catch {
      return null;
    }
  }

  private clearTopClip(): void {
    this.transientTopClip = null;
    this.transientCandidateClips.clear();
  }

  private getLiveTopClip(
    roundIndex: number,
    now = Date.now()
  ): { userId: string; bytes: ArrayBuffer; mimeType: string; token: string } | null {
    if (!this.transientTopClip) return null;
    if (this.transientTopClip.roundIndex !== roundIndex || this.transientTopClip.expiresAt <= now) {
      this.transientTopClip = null;
      return null;
    }
    return {
      userId: this.transientTopClip.userId,
      bytes: this.transientTopClip.bytes,
      mimeType: this.transientTopClip.mimeType,
      token: this.transientTopClip.token,
    };
  }

  private async loadState(roomCode: string): Promise<EchoRoomState> {
    const stored = await this.ctx.storage.get<EchoRoomState>(STATE_KEY);
    if (stored && stored.roomCode === roomCode) return stored;
    return {
      roomCode,
      matchId: `${roomCode}-${Date.now().toString(36)}`,
      hostUserId: '',
      expectedPlayerIds: [],
      pendingStart: null,
      phase: 'LOBBY',
      roundIndex: 1,
      totalRounds: 4,
      clipIds: [],
      difficulty: 'normal',
      displayMode: 'blind',
      phaseStartedAt: Date.now(),
      phaseEndsAt: 0,
      players: {},
      preloadAckIds: [],
      podiumReadyIds: [],
      rematchReadyIds: [],
      settlementTickets: {},
      roundSubmissions: {},
      roundResults: [],
      topClipAvailable: false,
      updatedAt: Date.now(),
    };
  }

  private async saveState(state: EchoRoomState): Promise<void> {
    state.updatedAt = Date.now();
    await this.ctx.storage.put(STATE_KEY, state);
  }

  private buildSnapshotPacket(state: EchoRoomState, now = Date.now(), targetUid?: string): Record<string, unknown> {
    const currentClipId = state.clipIds[state.roundIndex - 1] || null;
    const clip = currentClipId ? PRIVATE_CLIP_MAP.get(currentClipId) : undefined;
    const nextClipId = state.clipIds[state.roundIndex] || null;
    const playCount = getPlayCount(state.difficulty, state.roundIndex);
    const activePlayers = Object.values(state.players).filter((p) => p.connected);
    const gradedCount = activePlayers.filter((p) => Boolean(state.roundSubmissions[p.userId])).length;
    const liveTop = this.getLiveTopClip(state.roundIndex, now);
    const myTicket = targetUid && state.phase === 'FINISH' ? state.settlementTickets?.[targetUid] : undefined;
    const pending = state.phase === 'LOBBY' ? state.pendingStart || null : null;
    const expectedList = pending?.expectedPlayerIds || state.expectedPlayerIds || [];
    const expectedConnectedCount = pending
      ? pending.expectedPlayerIds.filter((id) => Boolean(state.players[id]?.connected)).length
      : activePlayers.length;

    return {
      t: 'echo_state',
      serverTime: now,
      state: {
        roomCode: state.roomCode,
        matchId: state.matchId,
        hostUserId: state.hostUserId,
        waitingForPlayers: Boolean(pending),
        expectedCount: pending ? pending.expectedPlayerIds.length : expectedList.length || activePlayers.length,
        connectedCount: expectedConnectedCount,
        pendingStartDeadlineAt: pending?.deadlineAt || 0,
        phase: state.phase,
        roundIndex: state.roundIndex,
        totalRounds: state.totalRounds,
        clipId: currentClipId,
        nextClipId,
        clipIds: state.clipIds,
        difficulty: state.difficulty,
        displayMode: 'blind',
        blindRound: true, // 100% Audio-Only before PODIUM
        playCount,
        referenceText: state.phase === 'PODIUM' && clip ? clip.text : undefined,
        phaseStartedAt: state.phaseStartedAt,
        listenAudioStartsAt: state.phase === 'LISTEN' ? state.listenAudioStartsAt || 0 : 0,
        phaseEndsAt: state.phaseEndsAt,
        players: Object.values(state.players),
        preloadAckIds: state.preloadAckIds,
        preloadAckCount: state.preloadAckIds.length,
        podiumReadyIds: state.podiumReadyIds,
        rematchReadyIds: state.rematchReadyIds || [],
        settlementTicket: myTicket || undefined,
        gradedCount,
        totalActiveCount: activePlayers.length,
        roundResults: state.roundResults,
        topClipAvailable: Boolean(liveTop && state.topClipAvailable),
        topClipMime: liveTop ? liveTop.mimeType : state.topClipMime,
        winnerClipReady: Boolean(liveTop && state.winnerClipReady),
        winnerClipMime: liveTop ? liveTop.mimeType : undefined,
        winnerClipUserId: liveTop ? liveTop.userId : undefined,
        winnerClipToken: liveTop ? liveTop.token : undefined,
      },
    };
  }

  private broadcastStatePerSocket(state: EchoRoomState, now = Date.now()): void {
    for (const ws of this.ctx.getWebSockets()) {
      const meta = this.getMeta(ws);
      this.safeSend(ws, this.buildSnapshotPacket(state, now, meta?.uid));
    }
  }

  private async issueFinishTickets(state: EchoRoomState, now = Date.now()): Promise<void> {
    const secret = resolveSettleSecret(this.env);
    const list = Object.values(state.players).map((p) => {
      const denom = Math.max(1, p.gradedCount || 0);
      // Divide by actually graded rounds (not totalRounds) so 502/503 or missed rounds never zero out valid play
      const avgScore = p.gradedCount > 0 ? Math.round(p.totalScore / denom) : 0;
      const avgWordAcc = p.gradedCount > 0 ? Math.round(p.wordAccSum / denom) : 0;
      const avgStress = p.gradedCount > 0 ? Math.round(p.stressSum / denom) : 0;
      const avgRhythm = p.gradedCount > 0 ? Math.round(p.rhythmSum / denom) : 0;
      return { p, avgScore, avgWordAcc, avgStress, avgRhythm };
    });

    // Tie-breaker: totalScore DESC -> avgWordAcc DESC -> shared competition rank
    list.sort((a, b) => {
      if (b.p.totalScore !== a.p.totalScore) return b.p.totalScore - a.p.totalScore;
      if (b.avgWordAcc !== a.avgWordAcc) return b.avgWordAcc - a.avgWordAcc;
      return a.p.displayName.localeCompare(b.p.displayName);
    });

    const playerCount = Math.max(1, list.length);
    const exp = now + TICKET_TTL_MS;
    const tickets: Record<string, EchoSettlementTicket> = {};
    let prevScore = -1;
    let prevWordAcc = -1;
    let prevRank = 1;

    for (let i = 0; i < list.length; i += 1) {
      const item = list[i];
      const rank =
        i > 0 && item.p.totalScore === prevScore && item.avgWordAcc === prevWordAcc
          ? prevRank
          : i + 1;
      prevScore = item.p.totalScore;
      prevWordAcc = item.avgWordAcc;
      prevRank = rank;

      const signed = await signSettlementTicket(
        {
          matchId: state.matchId || `${state.roomCode}-${now.toString(36)}`,
          userId: item.p.userId,
          rank,
          playerCount,
          roundsCompleted: item.p.roundsCompleted || 0,
          totalRounds: state.totalRounds,
          difficulty: state.difficulty,
          avgScore: item.avgScore,
          avgWordAcc: item.avgWordAcc,
          avgStress: item.avgStress,
          avgRhythm: item.avgRhythm,
          exp,
        },
        secret
      );
      if (signed) tickets[item.p.userId] = signed;
    }

    state.settlementTickets = tickets;
  }

  private finalizeRoundResults(state: EchoRoomState, now = Date.now()): void {
    const entries: EchoSubmission[] = [];
    for (const p of Object.values(state.players)) {
      const sub = state.roundSubmissions[p.userId];
      if (sub) {
        entries.push(sub);
      } else {
        entries.push({
          userId: p.userId,
          displayName: p.displayName,
          avatarUrl: p.avatarUrl,
          status: 'missed',
          score: 0,
          axes: {
            wordAccuracy: 0,
            phonemeClarity: 0,
            stressIntonation: 0,
            rhythmPace: 0,
          },
          axesGraded: false,
          missedWords: [],
          wordTips: [],
          phonemeNote: 'Missed this round.',
          transcript: '',
        });
      }
    }

    entries.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.axes.wordAccuracy !== a.axes.wordAccuracy) {
        return b.axes.wordAccuracy - a.axes.wordAccuracy;
      }
      return a.displayName.localeCompare(b.displayName);
    });

    const winner = entries[0];
    const winnerClip =
      winner && winner.score > 0 && winner.axesGraded
        ? this.transientCandidateClips.get(winner.userId)
        : undefined;
    // Keep strictly #1 winner clip in RAM for 45s; wipe all losing candidates immediately!
    this.transientCandidateClips.clear();
    if (winner && winnerClip) {
      const token = generateWinnerClipToken();
      this.transientTopClip = {
        roundIndex: state.roundIndex,
        userId: winner.userId,
        bytes: winnerClip.bytes,
        mimeType: winnerClip.mimeType,
        token,
        expiresAt: now + TOP_CLIP_TTL_MS,
      };
      state.topClipAvailable = true;
      state.topClipMime = winnerClip.mimeType;
      state.winnerClipReady = true;
      state.winnerClipMime = winnerClip.mimeType;
      state.winnerClipUserId = winner.userId;
      state.winnerClipToken = token;
    } else {
      this.transientTopClip = null;
      state.topClipAvailable = false;
      state.topClipMime = undefined;
      state.winnerClipReady = false;
      state.winnerClipMime = undefined;
      state.winnerClipUserId = undefined;
      state.winnerClipToken = undefined;
    }

    const ranked = entries.map((e, idx) => {
      const p = state.players[e.userId];
      if (p) {
        p.totalScore += e.score;
        p.roundScores[state.roundIndex - 1] = e.score;
        p.lastRoundScore = e.score;
        p.liveStatus = e.status;
        if (e.axesGraded) {
          p.roundsCompleted = (p.roundsCompleted || 0) + 1;
          p.wordAccSum = (p.wordAccSum || 0) + e.axes.wordAccuracy;
          p.stressSum = (p.stressSum || 0) + e.axes.stressIntonation;
          p.rhythmSum = (p.rhythmSum || 0) + e.axes.rhythmPace;
          p.gradedCount = (p.gradedCount || 0) + 1;
        }
      }
      return { ...e, rank: idx + 1 };
    });

    state.roundResults = ranked;
  }

  private async transitionPhase(state: EchoRoomState, nextPhase: EchoPhase, now = Date.now()): Promise<void> {
    state.phase = nextPhase;
    state.phaseStartedAt = now;
    const currentClipId = state.clipIds[state.roundIndex - 1];

    if (nextPhase === 'PRELOAD') {
      this.clearTopClip();
      state.roundSubmissions = {};
      state.roundResults = [];
      state.preloadAckIds = [];
      state.podiumReadyIds = [];
      state.topClipAvailable = false;
      state.topClipMime = undefined;
      state.winnerClipReady = false;
      state.winnerClipMime = undefined;
      state.winnerClipUserId = undefined;
      state.winnerClipToken = undefined;
      for (const p of Object.values(state.players)) {
        p.liveStatus = 'preloading';
        p.preloadReady = false;
        p.activity = undefined;
      }
      state.phaseEndsAt = now + PRELOAD_MAX_MS;
    } else if (nextPhase === 'LISTEN') {
      for (const p of Object.values(state.players)) {
        p.liveStatus = 'listening';
        p.activity = undefined;
      }
      state.listenAudioStartsAt = now + computeFocusCountdownMs(state.difficulty);
      state.phaseEndsAt = now + computeListenMs(currentClipId, state.difficulty, state.roundIndex);
    } else if (nextPhase === 'SPEAK') {
      for (const p of Object.values(state.players)) {
        p.liveStatus = 'speaking';
        p.activity = undefined;
      }
      state.listenAudioStartsAt = 0;
      state.phaseEndsAt = now + computeSpeakMs(currentClipId, state.difficulty);
    } else if (nextPhase === 'AUDIT') {
      for (const p of Object.values(state.players)) {
        if (p.liveStatus !== 'done' && p.liveStatus !== 'missed') {
          p.liveStatus = 'auditing';
        }
      }
      state.phaseEndsAt = now + AUDIT_MAX_MS;
    } else if (nextPhase === 'PODIUM') {
      this.finalizeRoundResults(state, now);
      state.podiumReadyIds = [];
      state.phaseEndsAt = now + PODIUM_MS;
    } else if (nextPhase === 'FINISH') {
      this.clearTopClip();
      state.topClipAvailable = false;
      state.topClipMime = undefined;
      state.winnerClipReady = false;
      state.winnerClipMime = undefined;
      state.winnerClipUserId = undefined;
      state.winnerClipToken = undefined;
      state.rematchReadyIds = [];
      await this.issueFinishTickets(state, now);
      state.phaseEndsAt = 0;
    }

    await this.saveState(state);
    if (nextPhase === 'FINISH') {
      this.broadcastStatePerSocket(state, now);
    } else {
      this.broadcast(this.buildSnapshotPacket(state, now));
    }

    if (state.phaseEndsAt > now) {
      await this.ctx.storage.setAlarm(state.phaseEndsAt);
    }
  }

  private async applyStartAndEnterPreload(
    state: EchoRoomState,
    params: {
      clipIds: string[];
      totalRounds: number;
      difficulty: EchoDifficulty;
      roomTier?: EchoRoomTier;
      allowedUserIds?: string[];
    },
    now: number
  ): Promise<void> {
    const tier: EchoRoomTier = params.roomTier === 'gold' ? 'gold' : 'silver';
    const maxRoundsForTier = tier === 'gold' ? 6 : 3;
    const totalRounds = Math.max(1, Math.min(maxRoundsForTier, Number(params.totalRounds || (tier === 'gold' ? 4 : 3))));
    const rawClipIds = Array.isArray(params.clipIds)
      ? params.clipIds.map((c) => String(c || '').slice(0, 32)).filter(Boolean)
      : [];
    state.roomTier = tier;
    if (params.allowedUserIds && params.allowedUserIds.length > 0) {
      state.allowedUserIds = params.allowedUserIds;
      // Evict any uninvited sockets/players outside the cryptographically signed allowedUsers list
      for (const existingUid of Object.keys(state.players)) {
        if (!params.allowedUserIds.includes(existingUid)) {
          delete state.players[existingUid];
          for (const ws of this.ctx.getWebSockets(existingUid)) {
            try {
              ws.close(4003, 'not_authorized');
            } catch {
              // ignore
            }
          }
        }
      }
    }
    state.pendingStart = null;
    state.totalRounds = totalRounds;
    state.matchId = `${state.roomCode}-${now.toString(36)}`;
    state.clipIds = dedupeClipIdsBySentence(rawClipIds, totalRounds);
    state.difficulty = tier === 'gold' && params.difficulty === 'pro' ? 'pro' : 'normal';
    state.displayMode = 'blind';
    state.roundIndex = 1;
    state.rematchReadyIds = [];
    state.settlementTickets = {};
    for (const p of Object.values(state.players)) {
      p.totalScore = 0;
      p.roundScores = [];
      p.lastRoundScore = null;
      p.roundsCompleted = 0;
      p.wordAccSum = 0;
      p.stressSum = 0;
      p.rhythmSum = 0;
      p.gradedCount = 0;
    }
    await this.transitionPhase(state, 'PRELOAD', now);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const roomCode = String(url.searchParams.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);

    // Internal graded-rounds status check for tgcloud Auto-Refund Guard (v41.1)
    if (request.method === 'GET' && url.pathname === '/echo-internal-status') {
      if (!roomCode) return Response.json({ ok: false, error: 'missing_room' }, { status: 400 });
      const stored = await this.ctx.storage.get<EchoRoomState>(STATE_KEY);
      if (!stored || stored.roomCode !== roomCode) {
        return Response.json({ ok: true, roomCode, exists: false, phase: 'LOBBY', roundIndex: 0, gradedRounds: 0 });
      }
      const playerGraded = Object.values(stored.players || {}).reduce(
        (max, p) => Math.max(max, Number(p?.gradedCount || 0), Number(p?.roundsCompleted || 0)),
        0
      );
      const liveGraded = Object.values(stored.roundSubmissions || {}).some((s) => s?.axesGraded) ? 1 : 0;
      const gradedRounds = Math.max(playerGraded, liveGraded);
      return Response.json({
        ok: true,
        roomCode,
        exists: true,
        phase: stored.phase,
        roundIndex: stored.roundIndex,
        gradedRounds,
      });
    }

    // Binary RAM-only candidate upload (<= 180 KB, ZERO Base64 over WebSocket)
    if (request.method === 'POST' && url.pathname === '/echo-clip-upload') {
      const uid = sanitizeUid(url.searchParams.get('uid'));
      const rIdx = Number(url.searchParams.get('round') || 0);
      if (!roomCode || !uid || rIdx < 1) {
        return new Response('Bad request', { status: 400 });
      }
      const state = await this.loadState(roomCode);
      // Voice Isolation (v41.1): reject uploads from anyone not seated or outside signed allowedUsers
      const isAllowedUploader =
        Boolean(state.players[uid]) &&
        (!state.allowedUserIds?.length || state.allowedUserIds.includes(uid));
      if (!isAllowedUploader) {
        return new Response('Forbidden', { status: 403 });
      }
      if ((state.phase !== 'SPEAK' && state.phase !== 'AUDIT') || state.roundIndex !== rIdx) {
        return new Response('Round closed', { status: 409 });
      }
      const mimeType = String(request.headers.get('Content-Type') || 'audio/mp4')
        .split(';')[0]
        .trim()
        .toLowerCase()
        .slice(0, 48);
      if (!mimeType.startsWith('audio/')) {
        return new Response('Unsupported media type', { status: 415 });
      }
      const buf = await request.arrayBuffer();
      if (buf.byteLength < 1024 || buf.byteLength > TOP_CLIP_MAX_BYTES) {
        return new Response('Clip size out of bounds', { status: 413 });
      }
      this.transientCandidateClips.set(uid, { bytes: buf, mimeType });
      return Response.json({ ok: true, bytes: buf.byteLength, mimeType });
    }

    // Lazy Binary Pull for #1 winner clip (token-gated + room-member isolated, RAM-only, 45s TTL)
    if (request.method === 'GET' && url.pathname === '/echo-clip') {
      const uid = sanitizeUid(url.searchParams.get('uid'));
      const rIdx = Number(url.searchParams.get('round') || 0);
      const token = String(url.searchParams.get('token') || '').trim();
      if (!roomCode || rIdx < 1 || !token) {
        return new Response('Bad request', { status: 400 });
      }
      const state = await this.loadState(roomCode);
      // Voice Privacy Guard (v41.1): refuse clip downloads for anyone outside this room
      const isAllowedListener =
        Boolean(uid) &&
        Boolean(state.players[uid]) &&
        (!state.allowedUserIds?.length || state.allowedUserIds.includes(uid));
      if (!isAllowedListener) {
        return new Response('Forbidden', { status: 403 });
      }
      if (state.phase !== 'PODIUM' || state.roundIndex !== rIdx) {
        return new Response('Clip expired', { status: 404 });
      }
      const liveTop = this.getLiveTopClip(rIdx, Date.now());
      if (!liveTop || !isValidWinnerClipToken(liveTop.token, token)) {
        return new Response('Not found', { status: 404 });
      }
      return new Response(liveTop.bytes, {
        status: 200,
        headers: {
          'Content-Type': liveTop.mimeType || 'audio/mp4',
          'Content-Length': String(liveTop.bytes.byteLength),
          'Cache-Control': 'no-store',
        },
      });
    }

    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket Upgrade', { status: 426 });
    }
    const uid = sanitizeUid(url.searchParams.get('uid'));
    const hostUidParam = sanitizeUid(url.searchParams.get('host'));
    const expectedParam = sanitizeExpectedIds(url.searchParams.get('expected') || '');
    const displayName = String(url.searchParams.get('name') || 'Player').trim().slice(0, 32) || 'Player';
    const avatarUrl = String(url.searchParams.get('avatar') || '').trim().slice(0, 240);

    if (!roomCode || !uid) {
      return new Response('Missing room or uid', { status: 400 });
    }

    const state = await this.loadState(roomCode);
    const isExisting = Boolean(state.players[uid]);
    // Strict Room Membership Enforcement (v41.1): block unauthorized users from joining/eavesdropping on a locked room
    if (state.allowedUserIds && state.allowedUserIds.length > 0 && !state.allowedUserIds.includes(uid)) {
      return new Response('Forbidden', { status: 403 });
    }
    if (state.phase !== 'LOBBY' && !isExisting) {
      return new Response('Match already in progress', { status: 403 });
    }
    if (!isExisting && Object.keys(state.players).length >= MAX_PLAYERS) {
      return new Response('Room is full (4/4)', { status: 429 });
    }

    for (const oldWs of this.ctx.getWebSockets(uid)) {
      try {
        oldWs.close(1000, 'replaced');
      } catch {
        // ignore
      }
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server, [uid]);
    server.serializeAttachment({ uid, roomCode, displayName, avatarUrl } satisfies EchoSocketMeta);

    // Trust explicit room hostUserId over whichever socket happened to connect first
    if (hostUidParam && (!state.hostUserId || state.phase === 'LOBBY')) {
      state.hostUserId = hostUidParam;
    } else if (!state.hostUserId && !hostUidParam) {
      state.hostUserId = uid;
    }

    if (expectedParam.length > 0 && state.phase === 'LOBBY') {
      const merged = sanitizeExpectedIds([...(state.expectedPlayerIds || []), ...expectedParam]);
      state.expectedPlayerIds = merged;
    }

    if (!state.players[uid]) {
      state.players[uid] = {
        userId: uid,
        displayName,
        avatarUrl: avatarUrl || undefined,
        liveStatus: 'waiting',
        totalScore: 0,
        roundScores: [],
        lastRoundScore: null,
        roundsCompleted: 0,
        wordAccSum: 0,
        stressSum: 0,
        rhythmSum: 0,
        gradedCount: 0,
        connected: true,
      };
    } else {
      state.players[uid].connected = true;
      state.players[uid].displayName = displayName;
      if (avatarUrl) state.players[uid].avatarUrl = avatarUrl;
    }

    const now = Date.now();
    // Arrival-order-independent start: launch PRELOAD immediately once the last expected player arrives
    if (state.phase === 'LOBBY' && state.pendingStart) {
      const allExpectedHere =
        state.pendingStart.expectedPlayerIds.length > 0 &&
        state.pendingStart.expectedPlayerIds.every((id) => Boolean(state.players[id]?.connected));
      if (allExpectedHere) {
        const ps = state.pendingStart;
        await this.applyStartAndEnterPreload(
          state,
          {
            clipIds: ps.clipIds,
            totalRounds: ps.totalRounds,
            difficulty: ps.difficulty,
            roomTier: ps.roomTier,
            allowedUserIds: ps.allowedUserIds,
          },
          now
        );
        return new Response(null, { status: 101, webSocket: client });
      }
    }

    await this.saveState(state);
    this.broadcastStatePerSocket(state, now);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string' || message.length > MAX_MESSAGE_BYTES) return;
    const meta = this.getMeta(ws);
    if (!meta) return;

    let pkt: Record<string, unknown>;
    try {
      pkt = JSON.parse(message) as Record<string, unknown>;
    } catch {
      return;
    }
    if (!pkt || typeof pkt !== 'object') return;

    const now = Date.now();
    if (pkt.t === 'ping') {
      this.safeSend(ws, { t: 'pong', ts: now });
      return;
    }

    const state = await this.loadState(meta.roomCode);

    // Host starts synchronized match (waits up to 8s for expected players; starts instantly once all arrive)
    if (pkt.t === 'echo_start' && state.phase === 'LOBBY') {
      const explicitHost = sanitizeUid(pkt.hostUserId);
      if (explicitHost && !state.hostUserId) {
        state.hostUserId = explicitHost;
      }
      if (state.hostUserId && meta.uid !== state.hostUserId) {
        return;
      }
      // Verify server-signed auditPass before allowing Gold rules (4P / 6R / Pro) & extract allowedUsers!
      const verifiedPass = await verifyEchoAuditPass(
        pkt.auditPass,
        resolveSettleSecret(this.env),
        state.roomCode,
        state.hostUserId || meta.uid,
        now
      );
      const verifiedTier = verifiedPass.tier;
      const maxRoundsForTier = verifiedTier === 'gold' ? 6 : 3;
      const maxPlayersForTier = verifiedTier === 'gold' ? MAX_PLAYERS : 2;
      const totalRounds = Math.max(
        1,
        Math.min(maxRoundsForTier, Number(pkt.totalRounds || (verifiedTier === 'gold' ? 4 : 3)))
      );
      const rawClipIds = Array.isArray(pkt.clipIds)
        ? pkt.clipIds.map((c) => String(c || '').slice(0, 32)).filter(Boolean)
        : [];
      const difficulty: EchoDifficulty =
        verifiedTier === 'gold' && pkt.difficulty === 'pro' ? 'pro' : 'normal';
      const expectedFromPkt = sanitizeExpectedIds(pkt.expectedPlayerIds);
      const signedAllowed =
        verifiedPass.ok && verifiedPass.allowedUsers.length > 0
          ? verifiedPass.allowedUsers.slice(0, maxPlayersForTier)
          : [];
      const expectedIds = (
        signedAllowed.length > 0
          ? signedAllowed
          : sanitizeExpectedIds([...(state.expectedPlayerIds || []), ...expectedFromPkt, meta.uid])
      ).slice(0, maxPlayersForTier);
      state.roomTier = verifiedTier;
      state.expectedPlayerIds = expectedIds;
      if (signedAllowed.length > 0) {
        state.allowedUserIds = signedAllowed;
      }

      const allExpectedHere =
        expectedIds.length <= 1 ||
        expectedIds.every((id) => Boolean(state.players[id]?.connected));

      if (allExpectedHere) {
        await this.applyStartAndEnterPreload(
          state,
          {
            clipIds: rawClipIds,
            totalRounds,
            difficulty,
            roomTier: verifiedTier,
            allowedUserIds: signedAllowed.length > 0 ? signedAllowed : undefined,
          },
          now
        );
        return;
      }

      const deadlineAt = state.pendingStart?.deadlineAt || now + LOBBY_WAIT_MAX_MS;
      state.pendingStart = {
        clipIds: rawClipIds,
        totalRounds,
        difficulty,
        roomTier: verifiedTier,
        expectedPlayerIds: expectedIds,
        allowedUserIds: signedAllowed.length > 0 ? signedAllowed : undefined,
        requestedAt: state.pendingStart?.requestedAt || now,
        deadlineAt,
      };
      await this.saveState(state);
      this.broadcastStatePerSocket(state, now);
      await this.ctx.storage.setAlarm(deadlineAt);
      return;
    }

    // PRELOAD Ack gate: start LISTEN immediately once all connected players finish caching
    if (pkt.t === 'echo_preload_ack' && state.phase === 'PRELOAD') {
      const p = state.players[meta.uid];
      if (p) p.preloadReady = true;
      if (!state.preloadAckIds.includes(meta.uid)) {
        state.preloadAckIds.push(meta.uid);
        await this.saveState(state);
      }
      const activePlayers = Object.values(state.players).filter((pl) => pl.connected);
      const allAcked =
        activePlayers.length > 0 && activePlayers.every((pl) => state.preloadAckIds.includes(pl.userId));
      if (allAcked) {
        await this.transitionPhase(state, 'LISTEN', now);
      } else {
        this.broadcastStatePerSocket(state, now);
      }
      return;
    }

    // Live per-player activity broadcast during SPEAK (listening_again | recording | grading | submitted)
    if (pkt.t === 'echo_activity' && (state.phase === 'SPEAK' || state.phase === 'AUDIT')) {
      const p = state.players[meta.uid];
      const next = String(pkt.activity || '');
      const allowed = new Set<EchoPlayerActivity>(['listening_again', 'recording', 'grading', 'submitted']);
      if (p && allowed.has(next as EchoPlayerActivity)) {
        p.activity = next as EchoPlayerActivity;
        if (next === 'recording') p.liveStatus = 'speaking';
        else if (next === 'grading') p.liveStatus = 'auditing';
        await this.saveState(state);
        this.broadcast({
          t: 'echo_activity',
          userId: meta.uid,
          activity: p.activity,
          liveStatus: p.liveStatus,
          serverTime: now,
        });
      }
      return;
    }

    // Lightweight live status broadcast (listening -> speaking -> uploading -> auditing)
    if (pkt.t === 'echo_status') {
      const p = state.players[meta.uid];
      const next = String(pkt.status || '');
      const allowed = new Set(['preloading', 'listening', 'speaking', 'uploading', 'auditing', 'done', 'missed']);
      if (p && allowed.has(next)) {
        p.liveStatus = next as EchoPlayerRecord['liveStatus'];
        await this.saveState(state);
        this.broadcast({
          t: 'echo_player_status',
          userId: meta.uid,
          liveStatus: p.liveStatus,
          serverTime: now,
        });
      }
      return;
    }

    // Player submits graded round result (atomic AUDIT gate w/ live X/N counter)
    if (pkt.t === 'echo_submit' && (state.phase === 'SPEAK' || state.phase === 'AUDIT')) {
      const rIdx = Number(pkt.roundIndex || state.roundIndex);
      if (rIdx !== state.roundIndex) return;
      const p = state.players[meta.uid];
      if (!p) return;

      const rawAxes = (pkt.axes && typeof pkt.axes === 'object' ? pkt.axes : {}) as Record<string, unknown>;
      const axes = {
        wordAccuracy: safeClamp(rawAxes.wordAccuracy),
        phonemeClarity: safeClamp(rawAxes.phonemeClarity),
        stressIntonation: safeClamp(rawAxes.stressIntonation),
        rhythmPace: safeClamp(rawAxes.rhythmPace),
      };
      const axesGraded = pkt.axesGraded !== false && pkt.status !== 'missed';
      const replayUsed = Boolean(pkt.replayUsed);
      const baseScore = safeClamp(
        Math.round(
          axes.wordAccuracy * 0.35 +
            axes.phonemeClarity * 0.3 +
            axes.stressIntonation * 0.2 +
            axes.rhythmPace * 0.15
        )
      );
      const score = !axesGraded ? 0 : Math.max(0, baseScore - (replayUsed ? 5 : 0));

      const wordTips: EchoWordTip[] = Array.isArray(pkt.wordTips)
        ? pkt.wordTips
            .filter((item): item is { word?: unknown; tip?: unknown } => Boolean(item && typeof item === 'object'))
            .map((item) => ({
              word: String(item.word || '').slice(0, 28).trim(),
              tip: String(item.tip || '').slice(0, 60).trim(),
            }))
            .filter((t) => t.word && t.tip)
            .slice(0, 3)
        : [];

      const clipMime = typeof pkt.clipMime === 'string' ? pkt.clipMime.slice(0, 48) : undefined;
      if (!axesGraded) {
        this.transientCandidateClips.delete(meta.uid);
      }

      state.roundSubmissions[meta.uid] = {
        userId: meta.uid,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl,
        status: !axesGraded ? 'missed' : 'done',
        score,
        axes,
        axesGraded,
        missedWords: Array.isArray(pkt.missedWords)
          ? pkt.missedWords.map((w) => String(w || '').slice(0, 28)).filter(Boolean).slice(0, 4)
          : [],
        wordTips,
        phonemeNote: String(pkt.phonemeNote || '').slice(0, 140),
        transcript: String(pkt.transcript || '').slice(0, 240),
        replayUsed,
        clipMime,
      };
      p.liveStatus = !axesGraded ? 'missed' : 'done';
      p.activity = 'submitted';
      await this.saveState(state);

      const activePlayers = Object.values(state.players).filter((pl) => pl.connected);
      const gradedCount = activePlayers.filter((pl) => Boolean(state.roundSubmissions[pl.userId])).length;

      // Never spoil lastRoundScore before PODIUM reveal!
      this.broadcast({
        t: 'echo_player_status',
        userId: meta.uid,
        liveStatus: 'done',
        activity: 'submitted',
        gradedCount,
        totalActiveCount: activePlayers.length,
        serverTime: now,
      });

      const allDone =
        activePlayers.length > 0 &&
        activePlayers.every((pl) => Boolean(state.roundSubmissions[pl.userId]));
      if (allDone && (state.phase === 'AUDIT' || state.phase === 'SPEAK')) {
        await this.transitionPhase(state, 'PODIUM', now);
      }
      return;
    }

    // PODIUM Ready X/N early advance
    if (pkt.t === 'echo_podium_ready' && state.phase === 'PODIUM') {
      if (!state.podiumReadyIds.includes(meta.uid)) {
        state.podiumReadyIds.push(meta.uid);
        await this.saveState(state);
      }
      this.broadcast({
        t: 'echo_podium_ready_state',
        podiumReadyIds: state.podiumReadyIds,
        serverTime: now,
      });
      const activePlayers = Object.values(state.players).filter((pl) => pl.connected);
      const allReady =
        activePlayers.length > 0 &&
        activePlayers.every((pl) => state.podiumReadyIds.includes(pl.userId));
      if (allReady) {
        if (state.roundIndex < state.totalRounds) {
          state.roundIndex += 1;
          await this.transitionPhase(state, 'PRELOAD', now);
        } else {
          await this.transitionPhase(state, 'FINISH', now);
        }
      }
      return;
    }

    // Safe Squad Play Again: records only THIS player returning to lobby without pulling others off Final Podium
    if (pkt.t === 'echo_rematch_seat' && state.phase === 'FINISH') {
      if (!Array.isArray(state.rematchReadyIds)) state.rematchReadyIds = [];
      if (!state.rematchReadyIds.includes(meta.uid)) {
        state.rematchReadyIds.push(meta.uid);
        await this.saveState(state);
      }
      this.broadcast({
        t: 'echo_rematch_state',
        rematchReadyIds: state.rematchReadyIds,
        serverTime: now,
      });
      return;
    }

    // Deprecated Base64 pull removed in v40.6 (use HTTP GET /echo-clip?room=...&round=...&token=...)
    if (pkt.t === 'echo_get_top_clip') {
      return;
    }
  }

  async webSocketClose(ws: WebSocket, _code: number, reason: string): Promise<void> {
    const meta = this.getMeta(ws);
    if (!meta || reason === 'replaced') return;
    const state = await this.loadState(meta.roomCode);
    if (state.players[meta.uid]) {
      state.players[meta.uid].connected = false;
      await this.saveState(state);
      this.broadcast(this.buildSnapshotPacket(state));
    }
    if (this.ctx.getWebSockets().filter((s) => s !== ws).length === 0) {
      this.clearTopClip();
      await this.ctx.storage.setAlarm(Date.now() + 60_000);
    }
  }

  async alarm(): Promise<void> {
    const sockets = this.ctx.getWebSockets();
    const state = await this.ctx.storage.get<EchoRoomState>(STATE_KEY);
    if (!state) return;

    if (sockets.length === 0 && (state.phase === 'LOBBY' || state.phase === 'FINISH')) {
      this.clearTopClip();
      await this.ctx.storage.deleteAll();
      return;
    }

    const now = Date.now();
    if (state.phase === 'LOBBY' && state.pendingStart) {
      const ps = state.pendingStart;
      await this.applyStartAndEnterPreload(
        state,
        {
          clipIds: ps.clipIds,
          totalRounds: ps.totalRounds,
          difficulty: ps.difficulty,
          roomTier: ps.roomTier,
          allowedUserIds: ps.allowedUserIds,
        },
        now
      );
      return;
    }
    if (state.phase === 'PRELOAD') {
      await this.transitionPhase(state, 'LISTEN', now);
    } else if (state.phase === 'LISTEN') {
      await this.transitionPhase(state, 'SPEAK', now);
    } else if (state.phase === 'SPEAK') {
      await this.transitionPhase(state, 'AUDIT', now);
    } else if (state.phase === 'AUDIT') {
      await this.transitionPhase(state, 'PODIUM', now);
    } else if (state.phase === 'PODIUM') {
      if (state.roundIndex < state.totalRounds) {
        state.roundIndex += 1;
        await this.transitionPhase(state, 'PRELOAD', now);
      } else {
        await this.transitionPhase(state, 'FINISH', now);
      }
    }
  }
}
