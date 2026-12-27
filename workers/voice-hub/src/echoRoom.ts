// Cloudflare Durable Object: EchoRoomDO (1 Room = 1 Isolated DO · WebSocket Hibernation)
// Authoritative 2–4 Player Simultaneous Shadowing State Machine:
//   PRELOAD (2s) -> LISTEN (5-7s) -> SPEAK (7-10s + 300ms gap) -> AUDIT (~1.5s) -> PODIUM (6s) -> FINISH
// Zero-Block Rule: disconnected/late players automatically score 0 (missed) on phaseEndsAt so the room NEVER freezes.
import { DurableObject } from 'cloudflare:workers';

export type EchoPhase = 'LOBBY' | 'PRELOAD' | 'LISTEN' | 'SPEAK' | 'AUDIT' | 'PODIUM' | 'FINISH';

export interface EchoDoEnv {
  ECHO_ROOM: DurableObjectNamespace<EchoRoomDO>;
  ALLOWED_ORIGINS?: string;
  TELEGRAM_BOT_TOKEN?: string;
}

interface EchoPlayerRecord {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  liveStatus: 'waiting' | 'preloading' | 'listening' | 'speaking' | 'uploading' | 'auditing' | 'done' | 'missed';
  totalScore: number;
  roundScores: number[];
  lastRoundScore: number | null;
  connected: boolean;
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
  missedWords: string[];
  phonemeNote: string;
  transcript: string;
  clipDataUrl?: string;
}

interface EchoRoomState {
  roomCode: string;
  hostUserId: string;
  phase: EchoPhase;
  roundIndex: number;
  totalRounds: number;
  clipIds: string[];
  displayMode: 'progressive' | 'scripted' | 'blind';
  phaseStartedAt: number;
  phaseEndsAt: number;
  players: Record<string, EchoPlayerRecord>;
  roundSubmissions: Record<string, EchoSubmission>;
  roundResults: Array<EchoSubmission & { rank: number }>;
  topClipDataUrl?: string;
  updatedAt: number;
}

interface EchoSocketMeta {
  uid: string;
  roomCode: string;
  displayName: string;
  avatarUrl?: string;
}

const MAX_PLAYERS = 4;
const PRELOAD_MS = 2000;
const LISTEN_MS = 6000;
const SPEAK_MS = 9500; // Includes 300ms AVAudioSession guard gap on client
const AUDIT_MAX_MS = 7000;
const PODIUM_MS = 14000;
const STATE_KEY = 'echo_state_v1';
const MAX_MESSAGE_BYTES = 48_000;

function safeClamp(v: unknown, lo = 0, hi = 100): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, Math.round(n)));
}

export class EchoRoomDO extends DurableObject<EchoDoEnv> {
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

  private async loadState(roomCode: string): Promise<EchoRoomState> {
    const stored = await this.ctx.storage.get<EchoRoomState>(STATE_KEY);
    if (stored && stored.roomCode === roomCode) return stored;
    return {
      roomCode,
      hostUserId: '',
      phase: 'LOBBY',
      roundIndex: 1,
      totalRounds: 4,
      clipIds: [],
      displayMode: 'progressive',
      phaseStartedAt: Date.now(),
      phaseEndsAt: 0,
      players: {},
      roundSubmissions: {},
      roundResults: [],
      updatedAt: Date.now(),
    };
  }

  private async saveState(state: EchoRoomState): Promise<void> {
    state.updatedAt = Date.now();
    await this.ctx.storage.put(STATE_KEY, state);
  }

  private buildSnapshotPacket(state: EchoRoomState, now = Date.now()): Record<string, unknown> {
    const blindRound =
      state.displayMode === 'blind'
        ? true
        : state.displayMode === 'scripted'
        ? false
        : state.roundIndex >= 4;
    return {
      t: 'echo_state',
      serverTime: now,
      state: {
        roomCode: state.roomCode,
        hostUserId: state.hostUserId,
        phase: state.phase,
        roundIndex: state.roundIndex,
        totalRounds: state.totalRounds,
        clipId: state.clipIds[state.roundIndex - 1] || null,
        clipIds: state.clipIds,
        displayMode: state.displayMode,
        blindRound,
        phaseStartedAt: state.phaseStartedAt,
        phaseEndsAt: state.phaseEndsAt,
        players: Object.values(state.players),
        roundResults: state.roundResults,
        topClipAvailable: Boolean(state.topClipDataUrl),
      },
    };
  }

  private finalizeRoundResults(state: EchoRoomState): void {
    const entries: EchoSubmission[] = [];
    for (const p of Object.values(state.players)) {
      const sub = state.roundSubmissions[p.userId];
      if (sub) {
        entries.push(sub);
      } else {
        // Zero-Block Rule: missing or disconnected player scores 0 (missed) automatically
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
          missedWords: [],
          phonemeNote: 'Missed this round.',
          transcript: '',
        });
      }
    }

    entries.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.axes.phonemeClarity !== a.axes.phonemeClarity) {
        return b.axes.phonemeClarity - a.axes.phonemeClarity;
      }
      return a.displayName.localeCompare(b.displayName);
    });

    let topClip = '';
    const ranked = entries.map((e, idx) => {
      if (idx === 0 && e.clipDataUrl && e.score > 0) {
        topClip = e.clipDataUrl;
      }
      const p = state.players[e.userId];
      if (p) {
        p.totalScore += e.score;
        p.roundScores[state.roundIndex - 1] = e.score;
        p.lastRoundScore = e.score;
        p.liveStatus = e.status;
      }
      return { ...e, rank: idx + 1, clipDataUrl: undefined };
    });

    state.roundResults = ranked;
    state.topClipDataUrl = topClip || undefined;
  }

  private async transitionPhase(state: EchoRoomState, nextPhase: EchoPhase, now = Date.now()): Promise<void> {
    state.phase = nextPhase;
    state.phaseStartedAt = now;
    if (nextPhase === 'PRELOAD') {
      state.roundSubmissions = {};
      state.roundResults = [];
      state.topClipDataUrl = undefined;
      for (const p of Object.values(state.players)) {
        p.liveStatus = 'preloading';
      }
      state.phaseEndsAt = now + PRELOAD_MS;
    } else if (nextPhase === 'LISTEN') {
      for (const p of Object.values(state.players)) {
        p.liveStatus = 'listening';
      }
      state.phaseEndsAt = now + LISTEN_MS;
    } else if (nextPhase === 'SPEAK') {
      for (const p of Object.values(state.players)) {
        p.liveStatus = 'speaking';
      }
      state.phaseEndsAt = now + SPEAK_MS;
    } else if (nextPhase === 'AUDIT') {
      for (const p of Object.values(state.players)) {
        if (p.liveStatus !== 'done' && p.liveStatus !== 'missed') {
          p.liveStatus = 'auditing';
        }
      }
      state.phaseEndsAt = now + AUDIT_MAX_MS;
    } else if (nextPhase === 'PODIUM') {
      this.finalizeRoundResults(state);
      state.phaseEndsAt = now + PODIUM_MS;
    } else if (nextPhase === 'FINISH') {
      state.phaseEndsAt = 0;
    }

    await this.saveState(state);
    this.broadcast(this.buildSnapshotPacket(state, now));

    if (state.phaseEndsAt > now) {
      await this.ctx.storage.setAlarm(state.phaseEndsAt);
    }
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket Upgrade', { status: 426 });
    }
    const url = new URL(request.url);
    const roomCode = String(url.searchParams.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    const uid = String(url.searchParams.get('uid') || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    const displayName = String(url.searchParams.get('name') || 'Player').trim().slice(0, 32) || 'Player';
    const avatarUrl = String(url.searchParams.get('avatar') || '').trim().slice(0, 240);

    if (!roomCode || !uid) {
      return new Response('Missing room or uid', { status: 400 });
    }

    const state = await this.loadState(roomCode);
    const isExisting = Boolean(state.players[uid]);
    if (!isExisting && Object.keys(state.players).length >= MAX_PLAYERS) {
      return new Response('Room is full (4/4)', { status: 429 });
    }

    // Replace stale duplicate socket for same uid so reconnects are instant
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

    if (!state.hostUserId) state.hostUserId = uid;
    if (!state.players[uid]) {
      state.players[uid] = {
        userId: uid,
        displayName,
        avatarUrl: avatarUrl || undefined,
        liveStatus: 'waiting',
        totalScore: 0,
        roundScores: [],
        lastRoundScore: null,
        connected: true,
      };
    } else {
      state.players[uid].connected = true;
      state.players[uid].displayName = displayName;
      if (avatarUrl) state.players[uid].avatarUrl = avatarUrl;
    }

    await this.saveState(state);
    this.broadcast(this.buildSnapshotPacket(state));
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

    // Host starts the synchronized 1–6 round match
    if (pkt.t === 'echo_start' && state.phase === 'LOBBY') {
      const clipIds = Array.isArray(pkt.clipIds)
        ? pkt.clipIds.map((c) => String(c || '').slice(0, 32)).filter(Boolean).slice(0, 6)
        : [];
      state.totalRounds = Math.max(1, Math.min(6, Number(pkt.totalRounds || clipIds.length || 4)));
      state.clipIds = clipIds;
      state.displayMode =
        pkt.displayMode === 'scripted' || pkt.displayMode === 'blind' ? pkt.displayMode : 'progressive';
      state.roundIndex = 1;
      for (const p of Object.values(state.players)) {
        p.totalScore = 0;
        p.roundScores = [];
        p.lastRoundScore = null;
      }
      await this.transitionPhase(state, 'PRELOAD', now);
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

    // Player submits their parallel audit result for the current round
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
      const score = safeClamp(
        Math.round(
          axes.wordAccuracy * 0.35 +
            axes.phonemeClarity * 0.3 +
            axes.stressIntonation * 0.2 +
            axes.rhythmPace * 0.15
        )
      );
      const isMissed = pkt.status === 'missed';
      state.roundSubmissions[meta.uid] = {
        userId: meta.uid,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl,
        status: isMissed ? 'missed' : 'done',
        score: isMissed ? 0 : score,
        axes,
        missedWords: Array.isArray(pkt.missedWords)
          ? pkt.missedWords.map((w) => String(w || '').slice(0, 28)).filter(Boolean).slice(0, 4)
          : [],
        phonemeNote: String(pkt.phonemeNote || '').slice(0, 140),
        transcript: String(pkt.transcript || '').slice(0, 240),
        clipDataUrl:
          typeof pkt.clipDataUrl === 'string' && pkt.clipDataUrl.length < 38_000
            ? pkt.clipDataUrl
            : undefined,
      };
      p.liveStatus = isMissed ? 'missed' : 'done';
      await this.saveState(state);

      this.broadcast({
        t: 'echo_player_status',
        userId: meta.uid,
        liveStatus: p.liveStatus,
        lastRoundScore: isMissed ? 0 : score,
        serverTime: now,
      });

      // Short-circuit AUDIT immediately once every connected player has submitted
      const activePlayers = Object.values(state.players).filter((pl) => pl.connected);
      const allDone =
        activePlayers.length > 0 &&
        activePlayers.every((pl) => Boolean(state.roundSubmissions[pl.userId]));
      if (allDone && (state.phase === 'AUDIT' || state.phase === 'SPEAK')) {
        await this.transitionPhase(state, 'PODIUM', now);
      }
      return;
    }

    // Step 2 hook: request transient in-memory #1 clip replay in PODIUM
    if (pkt.t === 'echo_get_top_clip' && state.phase === 'PODIUM' && state.topClipDataUrl) {
      this.safeSend(ws, {
        t: 'echo_top_clip',
        roundIndex: state.roundIndex,
        dataUrl: state.topClipDataUrl,
      });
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
      // Wipe transient audio/state after 60s of empty room
      await this.ctx.storage.setAlarm(Date.now() + 60_000);
    }
  }

  async alarm(): Promise<void> {
    const sockets = this.ctx.getWebSockets();
    const state = await this.ctx.storage.get<EchoRoomState>(STATE_KEY);
    if (!state) return;

    if (sockets.length === 0 && (state.phase === 'LOBBY' || state.phase === 'FINISH')) {
      await this.ctx.storage.deleteAll();
      return;
    }

    const now = Date.now();
    if (state.phase === 'PRELOAD') {
      await this.transitionPhase(state, 'LISTEN', now);
    } else if (state.phase === 'LISTEN') {
      await this.transitionPhase(state, 'SPEAK', now);
    } else if (state.phase === 'SPEAK') {
      await this.transitionPhase(state, 'AUDIT', now);
    } else if (state.phase === 'AUDIT') {
      // Zero-Block Rule: advance straight to PODIUM even if 1 player never submitted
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
