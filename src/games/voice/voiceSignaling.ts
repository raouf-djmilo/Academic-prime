// Pluggable WebRTC Voice Signaling Transport (Revision 21)
// - Supports high-speed Go WebSocket relay (VITE_GO_VOICE_WS_URL) when configured
// - Adaptive tgcloud HTTP relay (750ms linking -> 2000ms linked) with explicit error reporting
// - Server-provided TURN iceServers fetcher (keeps TURN credentials server-side)
import { callServerlessEndpoint, isTelegramServerlessLive } from '../../services/tgServerless';
import type { VoiceIceServerConfig, VoiceSignalPacket, VoiceSignalType } from './voiceTypes';

export interface VoiceSignalConfigResult {
  iceServers: VoiceIceServerConfig[];
  hasTurn: boolean;
}

export interface VoiceSignalTransport {
  mode: 'go_ws' | 'tgcloud_relay' | 'local';
  fetchConfig: () => Promise<VoiceSignalConfigResult | null>;
  send: (targetUserId: string, signalType: VoiceSignalType, data: Record<string, unknown>) => Promise<boolean>;
  setFastPolling: (fast: boolean) => void;
  start: (
    onPacket: (packet: VoiceSignalPacket) => void,
    onStatus?: (ok: boolean, error: string | null) => void
  ) => void;
  stop: () => void;
}

const FAST_POLL_INTERVAL_MS = 750;
const STEADY_POLL_INTERVAL_MS = 2000;

export function createVoiceSignalTransport(params: {
  roomCode: string;
  currentUserId: string;
}): VoiceSignalTransport {
  const wsBaseUrl = (import.meta.env.VITE_GO_VOICE_WS_URL as string | undefined)?.trim();

  // 1) Pluggable Go WebSocket relay when configured
  if (wsBaseUrl) {
    let ws: WebSocket | null = null;
    let stopped = false;

    return {
      mode: 'go_ws',
      fetchConfig: async () => null,
      setFastPolling: () => {},
      start: (onPacket, onStatus) => {
        if (stopped || typeof WebSocket === 'undefined') return;
        const url = `${wsBaseUrl.replace(/\/+$/, '')}?room=${encodeURIComponent(
          params.roomCode
        )}&uid=${encodeURIComponent(params.currentUserId)}`;
        try {
          ws = new WebSocket(url);
          ws.onopen = () => onStatus?.(true, null);
          ws.onerror = () => onStatus?.(false, 'Voice relay connection failed.');
          ws.onclose = () => {
            if (!stopped) onStatus?.(false, 'Voice relay closed.');
          };
          ws.onmessage = (ev) => {
            try {
              const pkt = JSON.parse(String(ev.data)) as VoiceSignalPacket;
              if (pkt && pkt.senderUserId !== params.currentUserId && pkt.signalType) {
                onStatus?.(true, null);
                onPacket(pkt);
              }
            } catch {
              // ignore malformed packet
            }
          };
        } catch {
          onStatus?.(false, 'Unable to open voice relay socket.');
        }
      },
      send: async (targetUserId, signalType, data) => {
        if (!ws || ws.readyState !== WebSocket.OPEN) return false;
        ws.send(
          JSON.stringify({
            roomCode: params.roomCode,
            senderUserId: params.currentUserId,
            targetUserId,
            signalType,
            data,
          })
        );
        return true;
      },
      stop: () => {
        stopped = true;
        if (ws) {
          try {
            ws.close();
          } catch {
            // ignore
          }
          ws = null;
        }
      },
    };
  }

  // 2) Live tgcloud HTTP signaling relay with explicit status reporting
  if (isTelegramServerlessLive()) {
    let timer: number | null = null;
    let stopped = false;
    let inFlight = false;
    let fastMode = true;
    let activeOnPacket: ((packet: VoiceSignalPacket) => void) | null = null;
    let activeOnStatus: ((ok: boolean, error: string | null) => void) | undefined;

    const reschedule = () => {
      if (stopped || !activeOnPacket) return;
      if (timer !== null) window.clearInterval(timer);
      const ms = fastMode ? FAST_POLL_INTERVAL_MS : STEADY_POLL_INTERVAL_MS;
      timer = window.setInterval(() => {
        if (activeOnPacket) pollOnce(activeOnPacket, activeOnStatus);
      }, ms);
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
          onStatus?.(false, 'Signal endpoint unreachable. Run tgcloud push.');
          return;
        }
        if (!res.data?.ok) {
          onStatus?.(false, res.data?.error || 'Voice signaling unavailable.');
          return;
        }
        onStatus?.(true, null);
        if (Array.isArray(res.data.signals)) {
          for (const pkt of res.data.signals) {
            if (pkt && pkt.senderUserId !== params.currentUserId) {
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
      fetchConfig: async () => {
        try {
          const res = await callServerlessEndpoint<{
            ok: boolean;
            iceServers?: VoiceIceServerConfig[];
            hasTurn?: boolean;
          }>('gameVoiceSignal', {
            action: 'config',
            roomCode: params.roomCode,
          });
          if (res.source === 'tgcloud' && res.data?.ok && Array.isArray(res.data.iceServers)) {
            return {
              iceServers: res.data.iceServers,
              hasTurn: Boolean(res.data.hasTurn),
            };
          }
        } catch {
          // fallback to client ICE config
        }
        return null;
      },
      setFastPolling: (fast) => {
        if (fastMode === fast) return;
        fastMode = fast;
        reschedule();
      },
      start: (onPacket, onStatus) => {
        if (stopped) return;
        activeOnPacket = onPacket;
        activeOnStatus = onStatus;
        pollOnce(onPacket, onStatus);
        reschedule();
      },
      send: async (targetUserId, signalType, data) => {
        if (stopped) return false;
        try {
          const res = await callServerlessEndpoint<{ ok: boolean; error?: string }>('gameVoiceSignal', {
            action: 'send',
            roomCode: params.roomCode,
            targetUserId,
            signalType,
            data,
          });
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
          window.clearInterval(timer);
          timer = null;
        }
        callServerlessEndpoint('gameVoiceSignal', {
          action: 'clear',
          roomCode: params.roomCode,
        }).catch(() => {});
      },
    };
  }

  // 3) Local browser preview no-op relay (still runs live local mic meter & PTT UI)
  return {
    mode: 'local',
    fetchConfig: async () => null,
    setFastPolling: () => {},
    start: () => {},
    send: async () => false,
    stop: () => {},
  };
}
