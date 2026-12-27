// Pluggable Scalable WebRTC Voice Signaling Transport (Revision 39.2 — Zero Split-Brain)
// 1) Primary: Cloudflare Worker + Durable Object WebSocket Hibernation hub (0 SQLite polling)
// 2) Queues outgoing signals while WS is CONNECTING and flushes them on open (NEVER drops/splits first offer!)
// 3) Fallback: Adaptive tgcloud HTTP relay ONLY if WS genuinely fails/times out (NEVER wipes SQLite with 'clear'!)
// 4) TURN ICE Config: tries Edge /turn-config first (Cloudflare Realtime TURN), then tgcloud config fallback
import {
  callServerlessEndpoint,
  getTelegramWebApp,
  isTelegramServerlessLive,
} from '../../services/tgServerless';
import type { VoiceIceServerConfig, VoiceSignalPacket, VoiceSignalType } from './voiceTypes';

export interface VoiceSignalConfigResult {
  iceServers: VoiceIceServerConfig[];
  hasTurn: boolean;
}

export interface VoiceSignalTransport {
  mode: 'go_ws' | 'edge_ws' | 'tgcloud_relay' | 'local';
  getTransportState: () => string;
  fetchConfig: () => Promise<VoiceSignalConfigResult | null>;
  send: (
    targetUserId: string,
    signalType: VoiceSignalType,
    data: Record<string, unknown>
  ) => Promise<boolean>;
  setFastPolling: (fast: boolean) => void;
  start: (
    onPacket: (packet: VoiceSignalPacket) => void,
    onStatus?: (ok: boolean, error: string | null) => void
  ) => void;
  stop: () => void;
}

const DEFAULT_EDGE_VOICE_WS_URL = 'wss://premium-academic-voice-hub.a7flowdzd.workers.dev/ws';
const FAST_POLL_START_MS = 1200;
const FAST_POLL_BACKOFF_MS = 2200;
const FAST_POLL_IDLE_MS = 3800;
const STEADY_POLL_INTERVAL_MS = 3500;
const WS_FALLBACK_TIMEOUT_MS = 4500;
const WS_KEEPALIVE_MS = 25_000;
const WS_MAX_RECONNECT_ATTEMPTS = 3;

function deriveTurnConfigUrl(wsBaseUrl: string): string | null {
  try {
    const parsed = new URL(wsBaseUrl);
    parsed.protocol = parsed.protocol === 'wss:' ? 'https:' : 'http:';
    parsed.pathname = '/turn-config';
    parsed.search = '';
    return parsed.toString();
  } catch {
    return null;
  }
}

async function fetchTgcloudIceConfig(roomCode: string): Promise<VoiceSignalConfigResult | null> {
  if (!isTelegramServerlessLive()) return null;
  try {
    const res = await callServerlessEndpoint<{
      ok: boolean;
      iceServers?: VoiceIceServerConfig[];
      hasTurn?: boolean;
    }>('gameVoiceSignal', {
      action: 'config',
      roomCode,
    });
    if (res.source === 'tgcloud' && res.data?.ok && Array.isArray(res.data.iceServers)) {
      return {
        iceServers: res.data.iceServers,
        hasTurn: Boolean(res.data.hasTurn),
      };
    }
  } catch {
    // ignore
  }
  return null;
}

function createTgcloudHttpTransport(params: {
  roomCode: string;
  currentUserId: string;
}): VoiceSignalTransport {
  let timer: number | null = null;
  let stopped = false;
  let inFlight = false;
  let fastMode = true;
  let fastStartedAt = Date.now();
  let activeOnPacket: ((packet: VoiceSignalPacket) => void) | null = null;
  let activeOnStatus: ((ok: boolean, error: string | null) => void) | undefined;

  const getPollDelayMs = () => {
    if (!fastMode) return STEADY_POLL_INTERVAL_MS;
    const elapsed = Date.now() - fastStartedAt;
    if (elapsed < 12_000) return FAST_POLL_START_MS;
    if (elapsed < 30_000) return FAST_POLL_BACKOFF_MS;
    return FAST_POLL_IDLE_MS;
  };

  const reschedule = () => {
    if (stopped || !activeOnPacket) return;
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    timer = window.setTimeout(() => {
      timer = null;
      if (!stopped && activeOnPacket) {
        pollOnce(activeOnPacket, activeOnStatus).finally(() => {
          if (!stopped) reschedule();
        });
      }
    }, getPollDelayMs());
  };

  const pollOnce = async (
    onPacket: (packet: VoiceSignalPacket) => void,
    onStatus?: (ok: boolean, error: string | null) => void
  ) => {
    if (
      stopped ||
      inFlight ||
      (typeof document !== 'undefined' && document.visibilityState !== 'visible')
    ) {
      return;
    }
    inFlight = true;
    try {
      const res = await callServerlessEndpoint<{
        ok: boolean;
        error?: string;
        signals?: VoiceSignalPacket[];
        serverTime?: number;
      }>('gameVoiceSignal', {
        action: 'poll',
        roomCode: params.roomCode,
      });
      if (stopped) return;
      if (res.source !== 'tgcloud') {
        onStatus?.(false, 'Signal endpoint unreachable.');
        return;
      }
      if (!res.data?.ok) {
        onStatus?.(false, res.data?.error || 'Voice signaling unavailable.');
        return;
      }
      onStatus?.(true, null);
      if (Array.isArray(res.data.signals)) {
        for (const pkt of res.data.signals) {
          if (pkt && String(pkt.senderUserId) !== params.currentUserId) {
            onPacket(pkt);
          }
        }
      }
    } catch {
      if (!stopped) onStatus?.(false, 'Voice signal poll error.');
    } finally {
      inFlight = false;
    }
  };

  return {
    mode: 'tgcloud_relay',
    getTransportState: () => 'http',
    fetchConfig: () => fetchTgcloudIceConfig(params.roomCode),
    setFastPolling: (fast) => {
      if (fastMode === fast) return;
      fastMode = fast;
      if (fast) fastStartedAt = Date.now();
      reschedule();
    },
    start: (onPacket, onStatus) => {
      if (stopped) return;
      activeOnPacket = onPacket;
      activeOnStatus = onStatus;
      fastStartedAt = Date.now();
      pollOnce(onPacket, onStatus).finally(() => {
        if (!stopped) reschedule();
      });
    },
    send: async (targetUserId, signalType, data) => {
      if (stopped) return false;
      try {
        const res = await callServerlessEndpoint<{ ok: boolean; error?: string }>(
          'gameVoiceSignal',
          {
            action: 'send',
            roomCode: params.roomCode,
            targetUserId,
            signalType,
            data,
          }
        );
        if (res.source !== 'tgcloud' || !res.data?.ok) {
          activeOnStatus?.(false, res.data?.error || 'Could not deliver voice signal.');
          return false;
        }
        activeOnStatus?.(true, null);
        return true;
      } catch {
        activeOnStatus?.(false, 'Failed to send voice signal.');
        return false;
      }
    },
    stop: () => {
      stopped = true;
      activeOnPacket = null;
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
      // Do NOT call action:'clear' here — prevents wiping an offer that just arrived during WS handoff!
    },
  };
}

export function createVoiceSignalTransport(params: {
  roomCode: string;
  currentUserId: string;
}): VoiceSignalTransport {
  const customGoWs = (import.meta.env.VITE_GO_VOICE_WS_URL as string | undefined)?.trim();
  const customEdgeWs = (import.meta.env.VITE_VOICE_HUB_WS_URL as string | undefined)?.trim();
  const wsBaseUrl =
    customGoWs || customEdgeWs || (isTelegramServerlessLive() ? DEFAULT_EDGE_VOICE_WS_URL : '');

  // 1) Primary: Edge Durable Object WebSocket (zero split-brain queue + non-destructive fallback)
  if (wsBaseUrl && typeof WebSocket !== 'undefined') {
    const isCustomGo = Boolean(customGoWs);
    const turnConfigUrl = deriveTurnConfigUrl(wsBaseUrl);
    let ws: WebSocket | null = null;
    let stopped = false;
    let everOpened = false;
    let transportState = 'ws:init';
    let fallback: VoiceSignalTransport | null = null;
    let fallbackTimer: number | null = null;
    let reconnectTimer: number | null = null;
    let keepaliveTimer: number | null = null;
    let reconnectAttempt = 0;
    let pendingWsQueue: string[] = [];
    let pendingObjects: Array<{ targetUserId: string; signalType: VoiceSignalType; data: Record<string, unknown> }> = [];
    let activeOnPacket: ((packet: VoiceSignalPacket) => void) | null = null;
    let activeOnStatus: ((ok: boolean, error: string | null) => void) | undefined;
    let fastMode = true;

    const clearTimers = () => {
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (keepaliveTimer !== null) {
        window.clearInterval(keepaliveTimer);
        keepaliveTimer = null;
      }
    };

    const stopFallback = () => {
      if (fallback) {
        fallback.stop();
        fallback = null;
      }
    };

    const flushPendingToFallback = () => {
      if (!fallback || pendingObjects.length === 0) return;
      const items = pendingObjects.splice(0);
      for (const item of items) {
        fallback.send(item.targetUserId, item.signalType, item.data).catch(() => {});
      }
      pendingWsQueue = [];
    };

    const activateFallback = (reasonLabel: string) => {
      if (stopped || fallback || !isTelegramServerlessLive() || !activeOnPacket) return;
      transportState = `http(${reasonLabel})`;
      fallback = createTgcloudHttpTransport(params);
      fallback.setFastPolling(fastMode);
      fallback.start(activeOnPacket, activeOnStatus);
      flushPendingToFallback();
    };

    const openSocket = () => {
      if (stopped || !activeOnPacket) return;
      const tgInitData = getTelegramWebApp()?.initData || '';
      const sep = wsBaseUrl.includes('?') ? '&' : '?';
      let url = `${wsBaseUrl.replace(/\/+$/, '')}${sep}room=${encodeURIComponent(
        params.roomCode
      )}&uid=${encodeURIComponent(params.currentUserId)}`;
      if (!isCustomGo && tgInitData) {
        url += `&initData=${encodeURIComponent(tgInitData)}`;
      }
      transportState = 'ws:conn';

      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
      fallbackTimer = window.setTimeout(() => {
        if (!stopped && (!ws || ws.readyState !== WebSocket.OPEN)) {
          activateFallback('timeout');
        }
      }, WS_FALLBACK_TIMEOUT_MS);

      try {
        const sock = new WebSocket(url);
        ws = sock;

        sock.onopen = () => {
          if (stopped || ws !== sock) {
            try {
              sock.close();
            } catch {
              // ignore
            }
            return;
          }
          everOpened = true;
          reconnectAttempt = 0;
          transportState = 'ws:open';
          if (fallbackTimer !== null) {
            window.clearTimeout(fallbackTimer);
            fallbackTimer = null;
          }
          stopFallback();
          activeOnStatus?.(true, null);

          // Flush queued offers/ICE generated while WS was opening — ZERO dropped first offer!
          const queued = pendingWsQueue.splice(0);
          pendingObjects = [];
          for (const raw of queued) {
            try {
              sock.send(raw);
            } catch {
              // ignore
            }
          }

          if (keepaliveTimer !== null) window.clearInterval(keepaliveTimer);
          keepaliveTimer = window.setInterval(() => {
            if (
              !stopped &&
              ws === sock &&
              sock.readyState === WebSocket.OPEN &&
              (typeof document === 'undefined' || document.visibilityState === 'visible')
            ) {
              try {
                sock.send('{"t":"ping"}');
              } catch {
                // ignore
              }
            }
          }, WS_KEEPALIVE_MS);
        };

        sock.onmessage = (ev) => {
          if (stopped || ws !== sock || !activeOnPacket) return;
          try {
            const raw = JSON.parse(String(ev.data)) as Record<string, unknown>;
            if (!raw || typeof raw !== 'object') return;
            if (raw.t === 'pong' || raw.t === 'room_event' || raw.t === 'error') {
              return;
            }
            if (raw.t === 'peers' && Array.isArray(raw.peers)) {
              activeOnStatus?.(true, null);
              for (const pUid of raw.peers) {
                if (typeof pUid === 'string' && pUid && pUid !== params.currentUserId) {
                  activeOnPacket({
                    roomCode: params.roomCode,
                    senderUserId: pUid,
                    targetUserId: params.currentUserId,
                    signalType: 'ready',
                    data: { ts: Date.now(), reason: 'peers_snapshot' },
                  });
                }
              }
              return;
            }
            if (raw.t === 'peer_joined' && typeof raw.uid === 'string' && raw.uid !== params.currentUserId) {
              activeOnStatus?.(true, null);
              activeOnPacket({
                roomCode: params.roomCode,
                senderUserId: raw.uid,
                targetUserId: params.currentUserId,
                signalType: 'ready',
                data: { ts: Date.now() },
              });
              return;
            }
            if (raw.t === 'peer_left' && typeof raw.uid === 'string' && raw.uid !== params.currentUserId) {
              activeOnPacket({
                roomCode: params.roomCode,
                senderUserId: raw.uid,
                targetUserId: params.currentUserId,
                signalType: 'leave',
                data: {},
              });
              return;
            }
            const pkt = raw as unknown as VoiceSignalPacket;
            if (pkt.senderUserId && String(pkt.senderUserId) !== params.currentUserId && pkt.signalType) {
              activeOnStatus?.(true, null);
              activeOnPacket(pkt);
            }
          } catch {
            // ignore malformed packet
          }
        };

        sock.onerror = () => {
          if (stopped || ws !== sock) return;
          if (!everOpened) activateFallback('ws_err');
        };

        sock.onclose = (ev) => {
          if (ws === sock) ws = null;
          if (keepaliveTimer !== null) {
            window.clearInterval(keepaliveTimer);
            keepaliveTimer = null;
          }
          if (stopped) return;
          const codeTag = ev?.code ? `c${ev.code}` : 'closed';
          activateFallback(codeTag);
          // Cap WS retries to avoid heating up the modem if WS is blocked/401 on this network
          if (reconnectAttempt >= WS_MAX_RECONNECT_ATTEMPTS) return;
          reconnectAttempt += 1;
          const delay = Math.min(20_000, 4_000 * reconnectAttempt);
          if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
          reconnectTimer = window.setTimeout(() => {
            reconnectTimer = null;
            if (!stopped) openSocket();
          }, delay);
        };
      } catch {
        activateFallback('throw');
      }
    };

    return {
      mode: isCustomGo ? 'go_ws' : 'edge_ws',
      getTransportState: () => transportState,
      fetchConfig: async () => {
        if (turnConfigUrl && !isCustomGo) {
          try {
            const resp = await fetch(`${turnConfigUrl}?room=${encodeURIComponent(params.roomCode)}`);
            if (resp.ok) {
              const json = (await resp.json()) as {
                ok?: boolean;
                iceServers?: VoiceIceServerConfig[];
                hasTurn?: boolean;
              };
              if (json.ok && Array.isArray(json.iceServers) && json.iceServers.length > 0) {
                if (json.hasTurn) {
                  return { iceServers: json.iceServers, hasTurn: true };
                }
                const tgCfg = await fetchTgcloudIceConfig(params.roomCode);
                if (tgCfg?.hasTurn) return tgCfg;
                return { iceServers: json.iceServers, hasTurn: false };
              }
            }
          } catch {
            // fall through to tgcloud config
          }
        }
        return fetchTgcloudIceConfig(params.roomCode);
      },
      setFastPolling: (fast) => {
        fastMode = fast;
        fallback?.setFastPolling(fast);
      },
      start: (onPacket, onStatus) => {
        if (stopped) return;
        activeOnPacket = onPacket;
        activeOnStatus = onStatus;
        openSocket();
      },
      send: async (targetUserId, signalType, data) => {
        if (stopped) return false;
        const payloadStr = JSON.stringify({
          roomCode: params.roomCode,
          senderUserId: params.currentUserId,
          targetUserId,
          signalType,
          data,
        });
        if (ws && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send(payloadStr);
            return true;
          } catch {
            // fall through
          }
        }
        // Buffer briefly while WS is actively handshaking so offer+ICE never split across servers!
        if (ws && ws.readyState === WebSocket.CONNECTING && !fallback) {
          pendingWsQueue.push(payloadStr);
          pendingObjects.push({ targetUserId, signalType, data });
          if (pendingWsQueue.length > 60) {
            pendingWsQueue.shift();
            pendingObjects.shift();
          }
          return true;
        }
        if (fallback) {
          return fallback.send(targetUserId, signalType, data);
        }
        if (isTelegramServerlessLive()) {
          activateFallback('send');
          const fbAfter = fallback as VoiceSignalTransport | null;
          if (fbAfter) return fbAfter.send(targetUserId, signalType, data);
        }
        return false;
      },
      stop: () => {
        stopped = true;
        activeOnPacket = null;
        pendingWsQueue = [];
        pendingObjects = [];
        clearTimers();
        stopFallback();
        if (ws) {
          const closing = ws;
          ws = null;
          try {
            closing.close(1000, 'leave');
          } catch {
            // ignore
          }
        }
      },
    };
  }

  // 2) Live tgcloud HTTP signaling relay
  if (isTelegramServerlessLive()) {
    return createTgcloudHttpTransport(params);
  }

  // 3) Local browser preview no-op relay (still runs live local mic meter & PTT UI)
  return {
    mode: 'local',
    getTransportState: () => 'local',
    fetchConfig: async () => null,
    setFastPolling: () => {},
    start: () => {},
    send: async () => false,
    stop: () => {},
  };
}
