// Client WebSocket Bridge for EchoRoomDO (Cloudflare Durable Object)
// Resolves VITE_VOICE_HUB_URL or derives origin from VITE_VOICE_HUB_WS_URL (/ws).
import { getTelegramWebApp } from '../../../services/tgServerless';
import type {
  EchoAuditResult,
  EchoDifficulty,
  EchoDisplayMode,
  EchoPlayerActivity,
  EchoPlayerLiveStatus,
  EchoPlayerState,
  EchoPhase,
  EchoRoundPlayerResult,
  EchoSettlementTicket,
} from './types';

export interface EchoServerState {
  roomCode: string;
  matchId?: string;
  hostUserId: string;
  waitingForPlayers?: boolean;
  expectedCount?: number;
  connectedCount?: number;
  pendingStartDeadlineAt?: number;
  phase: EchoPhase | 'LOBBY';
  roundIndex: number;
  totalRounds: number;
  clipId: string | null;
  nextClipId?: string | null;
  clipIds: string[];
  difficulty: EchoDifficulty;
  displayMode: EchoDisplayMode;
  blindRound: boolean;
  playCount: 1 | 2;
  referenceText?: string;
  phaseStartedAt: number;
  listenAudioStartsAt?: number;
  phaseEndsAt: number;
  players: EchoPlayerState[];
  preloadAckIds?: string[];
  preloadAckCount?: number;
  podiumReadyIds?: string[];
  rematchReadyIds?: string[];
  settlementTicket?: EchoSettlementTicket;
  gradedCount?: number;
  totalActiveCount?: number;
  roundResults: EchoRoundPlayerResult[];
  topClipAvailable: boolean;
  topClipMime?: string;
  winnerClipReady?: boolean;
  winnerClipMime?: string;
  winnerClipUserId?: string;
  winnerClipToken?: string;
}

export interface EchoSocketHandlers {
  onState: (state: EchoServerState, serverOffsetMs: number) => void;
  onPlayerStatus: (
    userId: string,
    liveStatus: EchoPlayerLiveStatus,
    lastRoundScore?: number,
    meta?: { gradedCount?: number; totalActiveCount?: number; activity?: EchoPlayerActivity }
  ) => void;
  onActivity?: (userId: string, activity: EchoPlayerActivity, liveStatus?: EchoPlayerLiveStatus) => void;
  onPodiumReady?: (podiumReadyIds: string[]) => void;
  onRematchState?: (rematchReadyIds: string[]) => void;
  onTopClip: (roundIndex: number, dataUrl: string, mimeType?: string) => void;
  onConnectionChange?: (connected: boolean) => void;
  onCloseReason?: (code: number, reason: string) => void;
}

const DEFAULT_VOICE_HUB_URL = 'https://premium-academic-voice-hub.a7flowdzd.workers.dev';

export function resolveEchoHttpBaseUrl(): string {
  const direct = (import.meta.env?.VITE_VOICE_HUB_URL as string | undefined) || '';
  const wsFallback = (import.meta.env?.VITE_VOICE_HUB_WS_URL as string | undefined) || '';
  const raw = (direct.trim() || wsFallback.trim().replace(/\/ws\/?$/i, '') || DEFAULT_VOICE_HUB_URL).replace(/\/+$/, '');
  if (raw.startsWith('wss://')) return `https://${raw.slice('wss://'.length)}`;
  if (raw.startsWith('ws://')) return `http://${raw.slice('ws://'.length)}`;
  return raw;
}

export function resolveEchoWsBaseUrl(): string {
  const httpBase = resolveEchoHttpBaseUrl();
  if (httpBase.startsWith('https://')) return `wss://${httpBase.slice('https://'.length)}`;
  if (httpBase.startsWith('http://')) return `ws://${httpBase.slice('http://'.length)}`;
  return httpBase;
}

/** Uploads raw binary audio (<= 180 KB) to EchoRoomDO RAM (zero Base64 over WebSocket). */
export async function uploadEchoCandidateClip(params: {
  roomCode: string;
  roundIndex: number;
  userId: string;
  blob: Blob;
  mimeType?: string;
  timeoutMs?: number;
}): Promise<boolean> {
  if (!params.blob || params.blob.size < 1024 || params.blob.size > 180 * 1024) return false;
  const base = resolveEchoHttpBaseUrl();
  if (!base) return false;
  const q = new URLSearchParams({
    room: params.roomCode,
    round: String(params.roundIndex),
    uid: params.userId,
  });
  const headers: Record<string, string> = {
    'Content-Type': (params.mimeType || params.blob.type || 'audio/mp4').split(';')[0].trim() || 'audio/mp4',
  };
  const initData = getTelegramWebApp()?.initData || '';
  if (initData) headers['X-Telegram-Init-Data'] = initData;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), params.timeoutMs ?? 2500);
  try {
    const resp = await fetch(`${base}/echo-clip-upload?${q.toString()}`, {
      method: 'POST',
      headers,
      body: params.blob,
      signal: controller.signal,
    });
    return resp.ok;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

/** Lazy Binary Pull: fetches the #1 winner clip from DO RAM ONLY when listener taps Hear #1. */
export async function fetchEchoWinnerClipBlob(params: {
  roomCode: string;
  roundIndex: number;
  token: string;
  userId?: string;
  timeoutMs?: number;
}): Promise<Blob | null> {
  if (!params.token) return null;
  const base = resolveEchoHttpBaseUrl();
  if (!base) return null;
  const q = new URLSearchParams({
    room: params.roomCode,
    round: String(params.roundIndex),
    token: params.token,
  });
  if (params.userId) q.set('uid', params.userId);
  const headers: Record<string, string> = {};
  const initData = getTelegramWebApp()?.initData || '';
  if (initData) headers['X-Telegram-Init-Data'] = initData;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), params.timeoutMs ?? 4500);
  try {
    const resp = await fetch(`${base}/echo-clip?${q.toString()}`, {
      method: 'GET',
      headers,
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    const blob = await resp.blob();
    return blob.size >= 1024 ? blob : null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export interface EchoRoomClient {
  isConnected: () => boolean;
  startMatch: (opts: {
    clipIds: string[];
    totalRounds: number;
    difficulty: EchoDifficulty;
    hostUserId?: string;
    expectedPlayerIds?: string[];
    auditPass?: unknown;
  }) => void;
  sendPreloadAck: () => void;
  sendPodiumReady: () => void;
  sendRematchSeat: () => void;
  sendStatus: (status: EchoPlayerLiveStatus) => void;
  sendActivity: (activity: EchoPlayerActivity) => void;
  submitRound: (params: {
    roundIndex: number;
    result: EchoAuditResult;
    clipDataUrl?: string;
    clipMime?: string;
  }) => void;
  requestTopClip: () => void;
  close: () => void;
}

export function connectEchoRoomSocket(params: {
  roomCode: string;
  userId: string;
  displayName: string;
  avatarUrl?: string;
  hostUserId?: string;
  expectedPlayerIds?: string[];
  handlers: EchoSocketHandlers;
}): EchoRoomClient | null {
  const wsBase = resolveEchoWsBaseUrl();
  if (!wsBase) return null;

  let ws: WebSocket | null = null;
  let closed = false;
  let reconnectTimer: number | null = null;
  let pingTimer: number | null = null;
  let connected = false;

  const initData = getTelegramWebApp()?.initData || '';

  const buildUrl = () => {
    const q = new URLSearchParams({
      room: params.roomCode,
      uid: params.userId,
      name: params.displayName,
    });
    if (params.hostUserId) q.set('host', params.hostUserId);
    if (params.expectedPlayerIds && params.expectedPlayerIds.length > 0) {
      q.set('expected', params.expectedPlayerIds.join(','));
    }
    if (params.avatarUrl) q.set('avatar', params.avatarUrl);
    if (initData) q.set('initData', initData);
    return `${wsBase}/echo-ws?${q.toString()}`;
  };

  const sendRaw = (obj: Record<string, unknown>) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(obj));
    } catch {
      // ignore send error on closing socket
    }
  };

  const clearTimers = () => {
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (pingTimer !== null) {
      window.clearInterval(pingTimer);
      pingTimer = null;
    }
  };

  const openSocket = () => {
    if (closed) return;
    try {
      ws = new WebSocket(buildUrl());
    } catch {
      params.handlers.onCloseReason?.(0, 'ws_init');
      reconnectTimer = window.setTimeout(openSocket, 2200);
      return;
    }

    ws.onopen = () => {
      connected = true;
      params.handlers.onConnectionChange?.(true);
      pingTimer = window.setInterval(() => sendRaw({ t: 'ping' }), 25_000);
    };

    ws.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return;
      let pkt: Record<string, unknown>;
      try {
        pkt = JSON.parse(ev.data) as Record<string, unknown>;
      } catch {
        return;
      }
      if (pkt.t === 'echo_state' && pkt.state && typeof pkt.state === 'object') {
        const serverTime = Number(pkt.serverTime || Date.now());
        const offset = serverTime - Date.now();
        params.handlers.onState(pkt.state as EchoServerState, offset);
      } else if (pkt.t === 'echo_player_status' && typeof pkt.userId === 'string') {
        params.handlers.onPlayerStatus(
          pkt.userId,
          pkt.liveStatus as EchoPlayerLiveStatus,
          typeof pkt.lastRoundScore === 'number' ? pkt.lastRoundScore : undefined,
          {
            gradedCount: typeof pkt.gradedCount === 'number' ? pkt.gradedCount : undefined,
            totalActiveCount: typeof pkt.totalActiveCount === 'number' ? pkt.totalActiveCount : undefined,
            activity: typeof pkt.activity === 'string' ? (pkt.activity as EchoPlayerActivity) : undefined,
          }
        );
      } else if (pkt.t === 'echo_activity' && typeof pkt.userId === 'string' && typeof pkt.activity === 'string') {
        params.handlers.onActivity?.(
          pkt.userId,
          pkt.activity as EchoPlayerActivity,
          typeof pkt.liveStatus === 'string' ? (pkt.liveStatus as EchoPlayerLiveStatus) : undefined
        );
      } else if (pkt.t === 'echo_podium_ready_state' && Array.isArray(pkt.podiumReadyIds)) {
        params.handlers.onPodiumReady?.(pkt.podiumReadyIds.map(String));
      } else if (pkt.t === 'echo_rematch_state' && Array.isArray(pkt.rematchReadyIds)) {
        params.handlers.onRematchState?.(pkt.rematchReadyIds.map(String));
      } else if (pkt.t === 'echo_top_clip' && typeof pkt.dataUrl === 'string') {
        params.handlers.onTopClip(
          Number(pkt.roundIndex || 0),
          pkt.dataUrl,
          typeof pkt.mimeType === 'string' ? pkt.mimeType : undefined
        );
      }
    };

    ws.onclose = (ev) => {
      connected = false;
      params.handlers.onConnectionChange?.(false);
      if (!closed && ev.code !== 1000) {
        params.handlers.onCloseReason?.(ev.code || 0, ev.reason || '');
      }
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
      if (!closed) {
        reconnectTimer = window.setTimeout(openSocket, 2000);
      }
    };

    ws.onerror = () => {
      try {
        ws?.close();
      } catch {
        // ignore
      }
    };
  };

  openSocket();

  return {
    isConnected: () => connected,
    startMatch: (opts) =>
      sendRaw({
        t: 'echo_start',
        clipIds: opts.clipIds,
        totalRounds: opts.totalRounds,
        difficulty: opts.difficulty,
        hostUserId: opts.hostUserId,
        expectedPlayerIds: opts.expectedPlayerIds,
        ...(opts.auditPass ? { auditPass: opts.auditPass } : {}),
      }),
    sendPreloadAck: () => sendRaw({ t: 'echo_preload_ack' }),
    sendPodiumReady: () => sendRaw({ t: 'echo_podium_ready' }),
    sendRematchSeat: () => sendRaw({ t: 'echo_rematch_seat' }),
    sendStatus: (status) => sendRaw({ t: 'echo_status', status }),
    sendActivity: (activity) => sendRaw({ t: 'echo_activity', activity }),
    submitRound: ({ roundIndex, result, clipDataUrl, clipMime }) =>
      sendRaw({
        t: 'echo_submit',
        roundIndex,
        status: result.engine === 'missed' || result.axesGraded === false ? 'missed' : 'done',
        axesGraded: result.axesGraded !== false,
        axes: result.axes,
        missedWords: result.missedWords,
        wordTips: result.wordTips,
        phonemeNote: result.phonemeNote,
        transcript: result.transcript,
        replayUsed: Boolean(result.replayUsed),
        clipDataUrl,
        clipMime,
      }),
    requestTopClip: () => sendRaw({ t: 'echo_get_top_clip' }),
    close: () => {
      closed = true;
      clearTimers();
      try {
        ws?.close(1000, 'client_exit');
      } catch {
        // ignore
      }
      ws = null;
    },
  };
}
