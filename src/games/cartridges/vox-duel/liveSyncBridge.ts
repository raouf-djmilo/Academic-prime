// Throttled P2P DataChannel Live Sync Bridge for VoxDuel (Revision 25A)
// Broadcasts typing deltas at most every 120ms and synchronizes phase/speak/verdict packets.
import { useCallback, useEffect, useRef } from 'react';
import { useVoiceSession } from '../../voice/VoiceSessionProvider';
import type { VoxSyncPacket } from './types';

export function useVoxLiveSync(onPacket: (fromUserId: string, packet: VoxSyncPacket) => void) {
  const { sendDataMessage, subscribeDataMessages, isDataChannelOpen } = useVoiceSession();
  const onPacketRef = useRef(onPacket);
  onPacketRef.current = onPacket;
  const lastTypingSentAtRef = useRef(0);
  const pendingTypingTimerRef = useRef<number | null>(null);
  const pendingTypingPacketRef = useRef<VoxSyncPacket | null>(null);

  useEffect(() => {
    return subscribeDataMessages((fromUserId, raw) => {
      const t = raw.t;
      if (
        t === 'vox_typing' ||
        t === 'vox_phase' ||
        t === 'vox_speak' ||
        t === 'vox_verdict' ||
        t === 'vox_answer_verdict'
      ) {
        onPacketRef.current(fromUserId, raw as unknown as VoxSyncPacket);
      }
    });
  }, [subscribeDataMessages]);

  useEffect(() => {
    return () => {
      if (pendingTypingTimerRef.current !== null) {
        window.clearTimeout(pendingTypingTimerRef.current);
        pendingTypingTimerRef.current = null;
      }
    };
  }, []);

  const sendPacket = useCallback(
    (packet: VoxSyncPacket): boolean => {
      return sendDataMessage(packet as unknown as Record<string, unknown>);
    },
    [sendDataMessage]
  );

  const sendTypingThrottled = useCallback(
    (packet: Extract<VoxSyncPacket, { t: 'vox_typing' }>) => {
      const now = Date.now();
      const elapsed = now - lastTypingSentAtRef.current;
      if (elapsed >= 120 || packet.locked) {
        if (pendingTypingTimerRef.current !== null) {
          window.clearTimeout(pendingTypingTimerRef.current);
          pendingTypingTimerRef.current = null;
        }
        lastTypingSentAtRef.current = now;
        pendingTypingPacketRef.current = null;
        sendDataMessage(packet as unknown as Record<string, unknown>);
        return;
      }

      pendingTypingPacketRef.current = packet;
      if (pendingTypingTimerRef.current === null) {
        pendingTypingTimerRef.current = window.setTimeout(() => {
          pendingTypingTimerRef.current = null;
          if (pendingTypingPacketRef.current) {
            lastTypingSentAtRef.current = Date.now();
            sendDataMessage(pendingTypingPacketRef.current as unknown as Record<string, unknown>);
            pendingTypingPacketRef.current = null;
          }
        }, Math.max(20, 120 - elapsed));
      }
    },
    [sendDataMessage]
  );

  return {
    sendPacket,
    sendTypingThrottled,
    isLiveChannelOpen: isDataChannelOpen,
  };
}
