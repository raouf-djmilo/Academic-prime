// Minimal Apple x Gemini Avatar-Glow Voice Pill (Revision 40)
// - ZERO 14-bar waveform loops, ZERO Math.sin(), ZERO backdrop-blur, ZERO React setState per tick
// - Clean symmetric speaking ring glow on BOTH avatars (Sky #0284C7 You · Emerald #059669 Friend)
// - Dual-source sync via webrtcEngine (512-sample FFT + DataChannel tail + getStats fallback)
import React, { useEffect, useRef } from 'react';
import { Mic, MicOff, UserPlus, VolumeX } from 'lucide-react';
import { haptics } from '../../services/tgServerless';
import type { PresenceStatus } from '../core/types';
import { useVoiceSession } from '../voice/VoiceSessionProvider';
import { resolveVoiceDiagnosticBadge } from '../voice/voiceMath';
import { PlayerAvatar } from './PlayerAvatar';

export interface VoiceDockParticipant {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  decorationUrl?: string;
  isOnline?: boolean;
  presenceStatus?: PresenceStatus;
}

interface VoiceGlassDockProps {
  peerNames?: Record<string, string>;
  currentUserId?: string;
  participants?: VoiceDockParticipant[];
}

export function VoiceGlassDock({
  peerNames = {},
  currentUserId = '',
  participants = [],
}: VoiceGlassDockProps) {
  const {
    snapshot,
    peerCount,
    setMode,
    setPttPressed,
    toggleSpeakerMuted,
    unlockAudio,
    retryConnection,
    subscribeVoiceFrames,
  } = useVoiceSession();

  const isMicOpen = snapshot.mode === 'open';
  const isPttMode = snapshot.mode === 'ptt';
  const isMicMuted = snapshot.mode === 'muted';
  const isMicActive = isMicOpen || snapshot.pttPressed;

  const selfP =
    participants.find((p) => p.userId === currentUserId) || participants[0] || null;
  const peerP =
    participants.find((p) => p.userId !== (selfP?.userId || currentUserId)) || null;
  const peerUserId = peerP ? String(peerP.userId) : '';

  // Keep unlocking AudioContext & paused remote <audio> on taps (iOS WebKit gesture rule)
  useEffect(() => {
    const onGesture = () => {
      unlockAudio();
    };
    window.addEventListener('pointerdown', onGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onGesture);
    };
  }, [unlockAudio]);

  // Lightweight DOM refs (zero React setState, zero 14-bar waveform!)
  const selfRingRef = useRef<HTMLSpanElement | null>(null);
  const selfHaloRef = useRef<HTMLSpanElement | null>(null);
  const peerRingRef = useRef<HTMLSpanElement | null>(null);
  const peerHaloRef = useRef<HTMLSpanElement | null>(null);
  const speakerIconWrapRef = useRef<HTMLSpanElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef(false);

  const selfHasSkin = Boolean(selfP?.decorationUrl);
  const peerHasSkin = Boolean(peerP?.decorationUrl);

  useEffect(() => {
    const paintRing = (
      level: number,
      muted: boolean,
      hasSkin: boolean,
      ringEl: HTMLSpanElement | null,
      haloEl: HTMLSpanElement | null
    ) => {
      const clamped = muted ? 0 : Math.max(0, Math.min(1, level));
      // Sensitive symmetric threshold (0.04) so quiet speakers light up clearly on BOTH devices
      const speaking = clamped > 0.04;
      if (ringEl) {
        ringEl.style.opacity = speaking
          ? String(Math.min(1, (hasSkin ? 0.55 : 0.65) + clamped * (hasSkin ? 0.45 : 0.35)))
          : '0';
        ringEl.style.transform = speaking ? (hasSkin ? 'scale(1.03)' : 'scale(1.08)') : 'scale(1)';
      }
      if (haloEl) {
        haloEl.style.opacity = speaking
          ? String((hasSkin ? 0.12 : 0.14) + clamped * 0.18)
          : '0';
        haloEl.style.transform = speaking ? (hasSkin ? 'scale(1.05)' : 'scale(1.18)') : 'scale(1)';
      }
    };

    const unsub = subscribeVoiceFrames((frame) => {
      const localLv = frame.localMuted ? 0 : Math.max(0, Math.min(1, frame.localLevel));
      const directPeerLv = peerUserId ? frame.peerLevels[peerUserId] : undefined;
      const fallbackMaxPeer = Object.values(frame.peerLevels).reduce(
        (m, v) => (Number.isFinite(v) && v > m ? v : m),
        0
      );
      const rawRemote =
        directPeerLv !== undefined ? directPeerLv : Math.max(frame.remoteLevel, fallbackMaxPeer);
      const remoteLv = frame.speakerMuted ? 0 : Math.max(0, Math.min(1, rawRemote));

      paintRing(localLv, frame.localMuted, selfHasSkin, selfRingRef.current, selfHaloRef.current);
      paintRing(remoteLv, frame.speakerMuted, peerHasSkin, peerRingRef.current, peerHaloRef.current);

      if (speakerIconWrapRef.current) {
        speakerIconWrapRef.current.style.opacity = frame.speakerMuted
          ? '0.45'
          : remoteLv > 0.04
          ? '1'
          : '0.82';
      }
    });

    return () => {
      unsub();
    };
  }, [subscribeVoiceFrames, peerUserId, selfHasSkin, peerHasSkin]);

  const badge = resolveVoiceDiagnosticBadge({
    connectionState: snapshot.connectionState,
    signalingMode: snapshot.signalingMode,
    peerCount,
    peerConnectedCount: snapshot.peerConnectedCount,
    iceState: snapshot.diagnostics.iceState,
    signalOk: snapshot.diagnostics.signalOk,
    signalError: snapshot.diagnostics.signalError,
    hasTurnConfigured: snapshot.diagnostics.hasTurnConfigured,
  });

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleMicPointerDown = () => {
    longPressFiredRef.current = false;
    clearLongPress();
    longPressTimerRef.current = window.setTimeout(() => {
      longPressFiredRef.current = true;
      unlockAudio();
      haptics.tap('medium');
      setMode(isPttMode ? 'open' : 'ptt');
    }, 480);
  };

  const handleMicPointerUp = () => {
    clearLongPress();
    if (longPressFiredRef.current) return;
    unlockAudio();
    haptics.tap('light');
    if (isPttMode) {
      setMode('muted');
    } else if (isMicMuted) {
      setMode('open');
    } else {
      setMode('muted');
    }
  };

  const resolvedSelfName = selfP?.displayName || 'You';
  const resolvedPeerName =
    peerP?.displayName || (peerUserId ? peerNames[peerUserId] : '') || 'Waiting';

  return (
    <div className="px-4 pb-safe pt-1.5 shrink-0 pointer-events-none">
      <div className="max-w-[336px] mx-auto flex flex-col items-center gap-1.5 pointer-events-auto">
        {badge.visible && (
          <div
            role="status"
            className={`px-3 py-1 rounded-full border text-[10.5px] font-bold inline-flex items-center gap-2 max-w-full ${
              badge.tone === 'error'
                ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                : badge.tone === 'warning'
                ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                : 'bg-white border-[#E2E8F0] text-[#334155]'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                badge.tone === 'error'
                  ? 'bg-[#EF4444]'
                  : badge.tone === 'warning'
                  ? 'bg-[#F59E0B]'
                  : 'bg-[#0EA5E9]'
              }`}
            />
            <span className="truncate">
              {badge.label}
              {badge.detail ? ` · ${badge.detail}` : ''}
            </span>
            {badge.canRetry && (
              <button
                type="button"
                onClick={() => {
                  haptics.tap('light');
                  retryConnection();
                }}
                className="underline font-black shrink-0"
              >
                Retry
              </button>
            )}
          </div>
        )}

        {snapshot.diagnostics.audioPaused && !snapshot.speakerMuted && snapshot.peerConnectedCount >= 1 && (
          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              unlockAudio();
            }}
            className="px-3 py-1 rounded-full bg-[#FEF2F2] border border-[#FECACA] text-[10.5px] font-semibold text-[#B91C1C] inline-flex items-center gap-1.5"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[#EF4444]" />
            <span>Tap to enable speaker audio</span>
          </button>
        )}

        {snapshot.micAutoPaused && isMicMuted && (
          <button
            type="button"
            onClick={() => {
              unlockAudio();
              haptics.tap('light');
              setMode('open');
            }}
            className="px-3 py-1 rounded-full bg-[#FFFBEB] border border-[#FDE68A] text-[10.5px] font-semibold text-[#B45309] inline-flex items-center gap-1.5"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B]" />
            <span>Mic paused — tap to resume</span>
          </button>
        )}

        {snapshot.voiceIdlePaused && !snapshot.micAutoPaused && isMicMuted && (
          <button
            type="button"
            onClick={() => {
              unlockAudio();
              haptics.tap('light');
              setMode('open');
            }}
            className="px-3 py-1 rounded-full bg-[#F0F9FF] border border-[#BAE6FD] text-[10.5px] font-semibold text-[#0369A1] inline-flex items-center gap-1.5"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[#0284C7]" />
            <span>Voice paused to save battery — tap to resume</span>
          </button>
        )}

        {isPttMode && (
          <button
            type="button"
            onPointerDown={() => {
              unlockAudio();
              haptics.tap('light');
              setPttPressed(true);
            }}
            onPointerUp={() => setPttPressed(false)}
            onPointerLeave={() => setPttPressed(false)}
            onPointerCancel={() => setPttPressed(false)}
            className={`h-7 px-4 rounded-full text-[10.5px] font-bold select-none touch-none border transition-colors ${
              snapshot.pttPressed
                ? 'bg-[#BAE0FF] text-[#0F172A] border-[#93C5FD]'
                : 'bg-white/85 text-[#0F172A] border-slate-900/10 shadow-sm'
            }`}
          >
            {snapshot.pttPressed ? 'On Air' : 'Hold to Talk'}
          </button>
        )}

        {/* Pure Minimal Light-Mode Frosted Pill (zero runtime blur for cool mobile GPU) */}
        <div
          onPointerDown={() => unlockAudio()}
          className="relative w-full h-[54px] px-2 rounded-full flex items-center justify-between gap-2"
          style={{
            background: 'rgba(255, 255, 255, 0.94)',
            border: '1px solid rgba(15, 23, 42, 0.08)',
            boxShadow:
              '0 8px 22px rgba(15, 23, 42, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.96)',
          }}
        >
          {/* Left: 38px light frosted Mic button */}
          <button
            type="button"
            onPointerDown={handleMicPointerDown}
            onPointerUp={handleMicPointerUp}
            onPointerLeave={clearLongPress}
            onPointerCancel={clearLongPress}
            className="h-[38px] w-[38px] rounded-full flex items-center justify-center shrink-0 transition-colors duration-150 active:scale-95"
            style={{
              backgroundColor: isMicActive || isPttMode ? '#E0F2FE' : 'transparent',
              color: '#0F172A',
            }}
            title="Tap to mute or unmute · Hold for Push-to-Talk"
            aria-label={isMicMuted ? 'Turn microphone on' : 'Mute microphone'}
          >
            {isMicMuted ? (
              <MicOff className="w-[18px] h-[18px] opacity-60" strokeWidth={1.6} />
            ) : (
              <Mic className="w-[18px] h-[18px]" strokeWidth={1.6} />
            )}
          </button>

          {/* Center: Clean Symmetric Avatar Glow Indicators w/ exact equipped avatarDeco skin parity */}
          <div className="flex-1 flex items-center justify-center gap-2.5 min-w-0">
            <div className="w-9 h-9 shrink-0 flex items-center justify-center" title={resolvedSelfName}>
              <PlayerAvatar
                userId={selfP?.userId || currentUserId || 'me'}
                displayName={resolvedSelfName}
                avatarUrl={selfP?.avatarUrl}
                decorationUrl={selfP?.decorationUrl}
                isOnline={true}
                presenceStatus={selfP?.presenceStatus || 'in_room'}
                ringRef={selfRingRef}
                haloRef={selfHaloRef}
                ringColor="#0284C7"
                size="xs"
                showPresenceDot={false}
              />
            </div>

            <span
              className="h-[1.5px] w-6 rounded-full shrink-0"
              style={{
                background:
                  snapshot.peerConnectedCount >= 1
                    ? 'linear-gradient(90deg, rgba(2,132,199,0.35), rgba(5,150,105,0.35))'
                    : 'rgba(15, 23, 42, 0.12)',
              }}
              aria-hidden="true"
            />

            <div className="w-9 h-9 shrink-0 flex items-center justify-center" title={resolvedPeerName}>
              {peerP ? (
                <PlayerAvatar
                  userId={peerP.userId}
                  displayName={peerP.displayName}
                  avatarUrl={peerP.avatarUrl}
                  decorationUrl={peerP.decorationUrl}
                  isOnline={Boolean(peerP.isOnline)}
                  presenceStatus={peerP.presenceStatus}
                  ringRef={peerRingRef}
                  haloRef={peerHaloRef}
                  ringColor="#059669"
                  size="xs"
                  showPresenceDot={false}
                />
              ) : (
                <span
                  className="w-7 h-7 rounded-full border border-dashed border-slate-900/20 flex items-center justify-center text-slate-500"
                  aria-label="Waiting for friend"
                >
                  <UserPlus className="w-3.5 h-3.5" strokeWidth={1.75} />
                </span>
              )}
            </div>
          </div>

          {/* Right: 38px light frosted Speaker button */}
          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              toggleSpeakerMuted();
            }}
            className="h-[38px] w-[38px] rounded-full flex items-center justify-center shrink-0 transition-colors duration-150 active:scale-95"
            style={{
              backgroundColor: snapshot.speakerMuted ? '#ECEEF2' : '#E0F2FE',
              color: '#0F172A',
            }}
            aria-label={snapshot.speakerMuted ? 'Unmute speaker' : 'Mute speaker'}
          >
            <span ref={speakerIconWrapRef} className="inline-flex items-center justify-center">
              {snapshot.speakerMuted ? (
                <VolumeX className="w-[18px] h-[18px] opacity-60" strokeWidth={1.6} />
              ) : (
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  className="w-[19px] h-[19px]"
                  stroke="currentColor"
                  strokeWidth="1.55"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M5.5 4.5c2.2 0 4.5 1.8 4.8 4.2l.4 2.1 1.5 2.1c.3.4 0 .9-.5.9h-1.2v1.6c0 1.4-1.1 2.4-2.5 2.4H6.5V20" />
                  <path d="M14.8 9.2c.8.8 1.2 1.8 1.2 2.9s-.4 2.1-1.2 2.9" />
                  <path d="M17.6 6.8c1.4 1.4 2.2 3.3 2.2 5.3s-.8 3.9-2.2 5.3" />
                </svg>
              )}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
