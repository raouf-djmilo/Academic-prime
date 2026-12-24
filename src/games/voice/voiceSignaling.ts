// Pluggable WebRTC Voice Signaling Transport (Revision 20A)
// Supports high-speed Go WebSocket relay (VITE_GO_VOICE_WS_URL) when configured,
// with automatic tgcloud HTTP relay fallback (gameVoiceSignal endpoint, 60s TTL).
import { callServerlessEndpoint, isTelegramServerlessLive } from '../../services/tgServerless';
import type { VoiceSignalPacket, VoiceSignalType } from './voiceTypes';

export interface VoiceSignalTransport {
  mode: 'go_ws' | 'tgcloud_relay' | 'local';
  send: (targetUserId: string, signalType: VoiceSignalType, data: Record<string, unknown>) => Promise<void>;
  start: (onPacket: (packet: VoiceSignalPacket) => void) => void;
  stop: () => void;
}

const POLL_INTERVAL_MS = 1600;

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
      start: (onPacket) => {
        if (stopped || typeof WebSocket === 'undefined') return;
        const url = `${wsBaseUrl.replace(/\/+$/, '')}?room=${encodeURIComponent(
          params.roomCode
        )}&uid=${encodeURIComponent(params.currentUserId)}`;
        try {
          ws = new WebSocket(url);
          ws.onmessage = (ev) => {
            try {
              const pkt = JSON.parse(String(ev.data)) as VoiceSignalPacket;
              if (pkt && pkt.senderUserId !== params.currentUserId && pkt.signalType) {
                onPacket(pkt);
              }
            } catch {
              // ignore malformed packet
            }
          };
        } catch {
          // graceful no-op
        }
      },
      send: async (targetUserId, signalType, data) => {
        if (!ws || ws.readyState !== WebSocket.OPEN) return;
        ws.send(
          JSON.stringify({
            roomCode: params.roomCode,
            senderUserId: params.currentUserId,
            targetUserId,
            signalType,
            data,
          })
        );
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

  // 2) Live tgcloud HTTP signaling relay fallback
  if (isTelegramServerlessLive()) {
    let timer: number | null = null;
    let stopped = false;
    let lastTs = 0;

    const pollOnce = async (onPacket: (packet: VoiceSignalPacket) => void) => {
      if (stopped || typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return;
      }
      const res = await callServerlessEndpoint<{
        ok: boolean;
        signals?: VoiceSignalPacket[];
        serverTime?: number;
      }>('gameVoiceSignal', {
        action: 'poll',
        roomCode: params.roomCode,
        sinceTs: lastTs,
      });
      if (stopped || res.source !== 'tgcloud' || !res.data?.ok) return;
      if (Array.isArray(res.data.signals)) {
        for (const pkt of res.data.signals) {
          if (pkt.createdAt && pkt.createdAt > lastTs) lastTs = pkt.createdAt;
          onPacket(pkt);
        }
      }
    };

    return {
      mode: 'tgcloud_relay',
      start: (onPacket) => {
        if (stopped) return;
        pollOnce(onPacket);
        timer = window.setInterval(() => {
          pollOnce(onPacket);
        }, POLL_INTERVAL_MS);
      },
      send: async (targetUserId, signalType, data) => {
        await callServerlessEndpoint('gameVoiceSignal', {
          action: 'send',
          roomCode: params.roomCode,
          targetUserId,
          signalType,
          data,
        });
      },
      stop: () => {
        stopped = true;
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
    start: () => {},
    send: async () => {},
    stop: () => {},
  };
}
