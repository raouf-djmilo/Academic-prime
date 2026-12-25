// Pure Minimal Apple/Gemini Liquid Glass Split-Wave Voice Pill (Revision 25C)
// Directional 14-bar Split-Wave at 120 FPS (zero React re-renders):
// - Left 7 bars (0..6): P1 / You ONLY (inward ripple from left avatar to center)
// - Tiny center hairline dot separator
// - Right 7 bars (7..13): P2 / Friend ONLY (inward ripple from right avatar to center)
// - Silence: subtle resting dots (scaleY 0.16, opacity 0.22)
// - Active: Bell Window + Inward Phase-Shift Ripple, dynamic alpha 0.22 + 0.73 * E(t)
// - Full-Duplex: both halves pulse independently if both players speak at once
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
  isOnline?: boolean;
  presenceStatus?: PresenceStatus;
}

interface VoiceGlassDockProps {
  peerNames?: Record<string, string>;
  currentUserId?: string;
  participants?: VoiceDockParticipant[];
}

// 7-bar Bell Window per player channel (index 0 = nearest avatar, index 6 = nearest center dot)
const HALF_BELL_WEIGHTS = [0.34, 0.56, 0.78, 0.96, 1.0, 0.82, 0.52];
const LEFT_INDICES = [0, 1, 2, 3, 4, 5, 6];
const RIGHT_INDICES = [7, 8, 9, 10, 11, 12, 13];
const REST_SCALE_Y = 0.16;
const REST_OPACITY = 0.22;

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
  const peerUserId = peerP?.userId || '';

  // 120 FPS DOM refs (zero React setState inside rAF!)
  const selfRingRef = useRef<HTMLSpanElement | null>(null);
  const selfHaloRef = useRef<HTMLSpanElement | null>(null);
  const peerRingRef = useRef<HTMLSpanElement | null>(null);
  const peerHaloRef = useRef<HTMLSpanElement | null>(null);
  const waveBarsRef = useRef<Array<HTMLSpanElement | null>>([]);
  const speakerIconWrapRef = useRef<HTMLSpanElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef(false);

  useEffect(() => {
    const paintRing = (
      level: number,
      muted: boolean,
      ringEl: HTMLSpanElement | null,
      haloEl: HTMLSpanElement | null
    ) => {
      const clamped = muted ? 0 : Math.max(0, Math.min(1, level));
      const speaking = clamped > 0.08;
      if (ringEl) {
        ringEl.style.opacity = speaking ? String(0.45 + clamped * 0.55) : '0';
        ringEl.style.transform = `scale(${(1 + clamped * 0.1).toFixed(3)})`;
      }
      if (haloEl) {
        haloEl.style.opacity = speaking ? String(clamped * 0.22) : '0';
        haloEl.style.transform = `scale(${(1 + clamped * 0.18).toFixed(3)})`;
      }
    };

    const paintHalfWave = (
      barIndices: number[],
      level: number,
      phase: number,
      reverseDirection: boolean
    ) => {
      const energy = Math.max(0, Math.min(1, level));
      const active = energy > 0.045;
      const alpha = Math.min(0.95, REST_OPACITY + 0.73 * energy);

      for (let step = 0; step < barIndices.length; step += 1) {
        // distFromAvatar: 0 nearest avatar -> 6 nearest center dot
        const distFromAvatar = reverseDirection ? barIndices.length - 1 - step : step;
        const barIdx = barIndices[step];
        const el = waveBarsRef.current[barIdx];
        if (!el) continue;

        if (!active) {
          el.style.transform = `scaleY(${REST_SCALE_Y})`;
          el.style.opacity = String(REST_OPACITY);
          continue;
        }

        const bellWeight = HALF_BELL_WEIGHTS[distFromAvatar];
        // Inward phase-shift ripple traveling from the speaker's avatar toward the center dot
        const ripple = 0.62 + 0.38 * Math.sin(phase - distFromAvatar * 0.74);
        const h = Math.max(
          REST_SCALE_Y,
          Math.min(1, (0.18 + bellWeight * (0.3 + energy * 0.92)) * ripple)
        );
        el.style.transform = `scaleY(${h.toFixed(3)})`;
        el.style.opacity = alpha.toFixed(3);
      }
    };

    const unsub = subscribeVoiceFrames((frame) => {
      const localLv = frame.localMuted ? 0 : Math.max(0, Math.min(1, frame.localLevel));
      const rawRemote = peerUserId
        ? frame.peerLevels[peerUserId] ?? frame.remoteLevel
        : frame.remoteLevel;
      const remoteLv = frame.speakerMuted ? 0 : Math.max(0, Math.min(1, rawRemote));

      paintRing(localLv, frame.localMuted, selfRingRef.current, selfHaloRef.current);
      paintRing(remoteLv, frame.speakerMuted, peerRingRef.current, peerHaloRef.current);

      const phase = performance.now() * 0.0125;
      // Independent Full-Duplex channels: Left = P1 / You, Right = P2 / Friend
      paintHalfWave(LEFT_INDICES, localLv, phase, false);
      paintHalfWave(RIGHT_INDICES, remoteLv, phase + 0.9, true);

      if (speakerIconWrapRef.current) {
        speakerIconWrapRef.current.style.opacity = frame.speakerMuted
          ? '0.45'
          : remoteLv > 0.06
          ? '1'
          : '0.82';
      }
    });

    return () => {
      unsub();
    };
  }, [subscribeVoiceFrames, peerUserId]);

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
                : 'bg-white/90 border-slate-900/10 text-[#334155]'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                badge.tone === 'error'
                  ? 'bg-[#EF4444]'
                  : badge.tone === 'warning'
                  ? 'bg-[#F59E0B]'
                  : 'bg-[#0EA5E9] animate-pulse'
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

        {/* Pure Minimal Light-Mode Liquid Glass Split-Wave Pill */}
        <div
          className="relative w-full h-[54px] px-2 rounded-full flex items-center justify-between gap-2"
          style={{
            background: 'rgba(255, 255, 255, 0.78)',
            backdropFilter: 'blur(24px) saturate(180%)',
            WebkitBackdropFilter: 'blur(24px) saturate(180%)',
            border: '1px solid rgba(15, 23, 42, 0.08)',
            boxShadow:
              '0 10px 28px rgba(15, 23, 42, 0.07), inset 0 1px 0 rgba(255, 255, 255, 0.96)',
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

          {/* Center: Directional Split-Wave (7 bars P1 · dot · 7 bars P2) */}
          <div className="flex-1 flex items-center justify-center gap-2 min-w-0">
            <div className="w-6 h-6 shrink-0 flex items-center justify-center" title={resolvedSelfName}>
              <div className="scale-[0.86] origin-center flex items-center justify-center">
                <PlayerAvatar
                  userId={selfP?.userId || currentUserId || 'me'}
                  displayName={resolvedSelfName}
                  avatarUrl={selfP?.avatarUrl}
                  isOnline={true}
                  presenceStatus={selfP?.presenceStatus || 'in_room'}
                  ringRef={selfRingRef}
                  haloRef={selfHaloRef}
                  size="xs"
                  showPresenceDot={false}
                />
              </div>
            </div>

            <div className="flex items-center justify-center gap-[3.5px] h-6" aria-hidden="true">
              {LEFT_INDICES.map((barIdx) => (
                <span
                  key={barIdx}
                  ref={(el) => {
                    waveBarsRef.current[barIdx] = el;
                  }}
                  data-wave-side="left"
                  className="w-[2px] h-[22px] rounded-full origin-center"
                  style={{
                    backgroundColor: '#0F172A',
                    transform: `scaleY(${REST_SCALE_Y})`,
                    opacity: REST_OPACITY,
                    willChange: 'transform, opacity',
                  }}
                />
              ))}

              <span
                className="w-[3px] h-[3px] rounded-full mx-[2px] shrink-0"
                style={{ backgroundColor: 'rgba(15, 23, 42, 0.25)' }}
              />

              {RIGHT_INDICES.map((barIdx) => (
                <span
                  key={barIdx}
                  ref={(el) => {
                    waveBarsRef.current[barIdx] = el;
                  }}
                  data-wave-side="right"
                  className="w-[2px] h-[22px] rounded-full origin-center"
                  style={{
                    backgroundColor: '#0F172A',
                    transform: `scaleY(${REST_SCALE_Y})`,
                    opacity: REST_OPACITY,
                    willChange: 'transform, opacity',
                  }}
                />
              ))}
            </div>

            <div className="w-6 h-6 shrink-0 flex items-center justify-center" title={resolvedPeerName}>
              {peerP ? (
                <div className="scale-[0.86] origin-center flex items-center justify-center">
                  <PlayerAvatar
                    userId={peerP.userId}
                    displayName={peerP.displayName}
                    avatarUrl={peerP.avatarUrl}
                    isOnline={Boolean(peerP.isOnline)}
                    presenceStatus={peerP.presenceStatus}
                    ringRef={peerRingRef}
                    haloRef={peerHaloRef}
                    size="xs"
                    showPresenceDot={false}
                  />
                </div>
              ) : (
                <span
                  className="w-6 h-6 rounded-full border border-dashed border-slate-900/20 flex items-center justify-center text-slate-500"
                  aria-label="Waiting for friend"
                >
                  <UserPlus className="w-3 h-3" strokeWidth={1.75} />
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
