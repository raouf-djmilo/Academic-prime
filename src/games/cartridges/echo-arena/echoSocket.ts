// Client WebSocket Bridge for EchoRoomDO (Cloudflare Durable Object)
// Uses Vite env VITE_VOICE_HUB_URL (/echo-ws) with automatic reconnect & serverTime clock sync.
import { getTelegramWebApp } from '../../../services/tgServerless';
import type {
  EchoAuditResult,
  EchoDisplayMode,
  EchoPlayerLiveStatus,
  EchoPlayerState,
  EchoPhase,
  EchoRoundPlayerResult,
} from './types';

export interface EchoServerState {
  roomCode: string;
  hostUserId: string;
  phase: EchoPhase | 'LOBBY';
  roundIndex: number;
  totalRounds: number;
  clipId: string | null;
  clipIds: string[];
  displayMode: EchoDisplayMode;
  blindRound: boolean;
  phaseStartedAt: number;
  phaseEndsAt: number;
  players: EchoPlayerState[];
  roundResults: EchoRoundPlayerResult[];
  topClipAvailable: boolean;
}

export interface EchoSocketHandlers {
  onState: (state: EchoServerState, serverOffsetMs: number) => void;
  onPlayerStatus: (userId: string, liveStatus: EchoPlayerLiveStatus, lastRoundScore?: number) => void;
  onTopClip: (roundIndex: number, dataUrl: string) => void;
  onConnectionChange?: (connected: boolean) => void;
}

export function resolveEchoWsBaseUrl(): string {
  const raw = (import.meta.env?.VITE_VOICE_HUB_URL as string | undefined) || '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (trimmed.startsWith('https://')) return `wss://${trimmed.slice('https://'.length)}`;
  if (trimmed.startsWith('http://')) return `ws://${trimmed.slice('http://'.length)}`;
  return trimmed;
}

export interface EchoRoomClient {
  isConnected: () => boolean;
  startMatch: (opts: { clipIds: string[]; totalRounds: number; displayMode: EchoDisplayMode }) => void;
  sendStatus: (status: EchoPlayerLiveStatus) => void;
  submitRound: (params: {
    roundIndex: number;
    result: EchoAuditResult;
    clipDataUrl?: string;
  }) => void;
  requestTopClip: () => void;
  close: () => void;
}

export function connectEchoRoomSocket(params: {
  roomCode: string;
  userId: string;
  displayName: string;
  avatarUrl?: string;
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
          typeof pkt.lastRoundScore === 'number' ? pkt.lastRoundScore : undefined
        );
      } else if (pkt.t === 'echo_top_clip' && typeof pkt.dataUrl === 'string') {
        params.handlers.onTopClip(Number(pkt.roundIndex || 0), pkt.dataUrl);
      }
    };

    ws.onclose = () => {
      connected = false;
      params.handlers.onConnectionChange?.(false);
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
        displayMode: opts.displayMode,
      }),
    sendStatus: (status) => sendRaw({ t: 'echo_status', status }),
    submitRound: ({ roundIndex, result, clipDataUrl }) =>
      sendRaw({
        t: 'echo_submit',
        roundIndex,
        status: result.engine === 'missed' ? 'missed' : 'done',
        axes: result.axes,
        missedWords: result.missedWords,
        phonemeNote: result.phonemeNote,
        transcript: result.transcript,
        clipDataUrl,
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
