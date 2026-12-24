// 120 FPS Audio-Reactive Mic & Speaker Simulators (Revision 20B)
// Strictly ZERO React setState in animation loops: updates SVG DOM refs directly
// using GPU-composited transform & opacity only.
import React, { useEffect, useId, useRef } from 'react';
import { computeSpeakerArcStates } from '../voice/voiceMath';
import { useVoiceSession } from '../voice/VoiceSessionProvider';

interface ReactiveMicIconProps {
  muted: boolean;
  isLive: boolean;
  className?: string;
}

/**
 * Simulates YOUR live voice inside the microphone capsule:
 * - Luminous emerald liquid level rises/falls via scaleY(L_local) inside <clipPath>.
 * - Two micro-acoustic side waves glow when L_local > 0.35.
 * - Clean red diagonal slash when muted; gentle idle breathing rim when open & quiet > 4s.
 */
export function ReactiveMicIcon({
  muted,
  isLive,
  className = 'w-5 h-5',
}: ReactiveMicIconProps) {
  const { subscribeVoiceFrames } = useVoiceSession();
  const uid = useId().replace(/:/g, '');
  const clipId = `bqMicClip_${uid}`;

  const liquidRef = useRef<SVGRectElement | null>(null);
  const leftWaveRef = useRef<SVGPathElement | null>(null);
  const rightWaveRef = useRef<SVGPathElement | null>(null);
  const breathRingRef = useRef<SVGRectElement | null>(null);

  useEffect(() => {
    return subscribeVoiceFrames((frame) => {
      const level = frame.localMuted || muted ? 0 : frame.localLevel;

      if (liquidRef.current) {
        const fill = Math.max(0, Math.min(1, level));
        liquidRef.current.style.transform = `scaleY(${fill.toFixed(3)})`;
        liquidRef.current.style.opacity = fill > 0.02 ? '1' : '0';
      }

      const waveVisible = level > 0.35;
      const waveT = waveVisible ? Math.min(1, (level - 0.35) / 0.65) : 0;
      const waveOpacity = waveVisible ? (0.45 + waveT * 0.55).toFixed(2) : '0';
      const waveScale = (0.94 + waveT * 0.14).toFixed(3);

      if (leftWaveRef.current) {
        leftWaveRef.current.style.opacity = waveOpacity;
        leftWaveRef.current.style.transform = `translateX(${(-waveT * 0.9).toFixed(2)}px) scaleY(${waveScale})`;
      }
      if (rightWaveRef.current) {
        rightWaveRef.current.style.opacity = waveOpacity;
        rightWaveRef.current.style.transform = `translateX(${(waveT * 0.9).toFixed(2)}px) scaleY(${waveScale})`;
      }

      if (breathRingRef.current) {
        const showIdleBreath = isLive && !frame.localMuted && frame.localIdleMs > 4000 && level < 0.06;
        breathRingRef.current.style.opacity = showIdleBreath ? '0.55' : '0';
      }
    });
  }, [subscribeVoiceFrames, muted, isLive]);

  const strokeColor = muted ? '#64748B' : isLive ? '#0F766E' : '#0369A1';

  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <defs>
        <clipPath id={clipId}>
          <rect x="8.5" y="3" width="7" height="11" rx="3.5" />
        </clipPath>
        <linearGradient id={`${clipId}_liq`} x1="12" y1="14" x2="12" y2="3" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#10B981" />
          <stop offset="65%" stopColor="#34D399" />
          <stop offset="100%" stopColor="#6EE7B7" />
        </linearGradient>
      </defs>

      {/* Idle breathing rim when open mic has been silent > 4s */}
      <rect
        ref={breathRingRef}
        x="7"
        y="1.6"
        width="10"
        height="13.8"
        rx="5"
        stroke="#10B981"
        strokeWidth="1.25"
        className="voice-mic-idle-breath"
        style={{ opacity: 0, transition: 'opacity 260ms ease' }}
      />

      {/* Side acoustic micro-waves (appear smoothly above L > 0.35) */}
      <path
        ref={leftWaveRef}
        d="M5.2 6.8C4.3 7.8 4.3 9.7 5.2 10.7"
        stroke="#10B981"
        strokeWidth="1.9"
        strokeLinecap="round"
        style={{
          opacity: 0,
          transformOrigin: '5px 8.75px',
          willChange: 'transform, opacity',
        }}
      />
      <path
        ref={rightWaveRef}
        d="M18.8 6.8C19.7 7.8 19.7 9.7 18.8 10.7"
        stroke="#10B981"
        strokeWidth="1.9"
        strokeLinecap="round"
        style={{
          opacity: 0,
          transformOrigin: '19px 8.75px',
          willChange: 'transform, opacity',
        }}
      />

      {/* Capsule background */}
      <rect
        x="8.5"
        y="3"
        width="7"
        height="11"
        rx="3.5"
        fill={muted ? '#F1F5F9' : '#ECFDF5'}
      />

      {/* Live liquid level inside capsule (GPU scaleY from bottom) */}
      <g clipPath={`url(#${clipId})`}>
        <rect
          ref={liquidRef}
          x="8.5"
          y="3"
          width="7"
          height="11"
          fill={`url(#${clipId}_liq)`}
          style={{
            transform: 'scaleY(0)',
            transformOrigin: '12px 14px',
            opacity: 0,
            willChange: 'transform, opacity',
          }}
        />
      </g>

      {/* Crisp 2px SF-style mic outline & inner specular gleam */}
      <rect
        x="8.5"
        y="3"
        width="7"
        height="11"
        rx="3.5"
        stroke={strokeColor}
        strokeWidth="2"
      />
      <path
        d="M10.4 5.5V8.6"
        stroke="#FFFFFF"
        strokeOpacity="0.65"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <path
        d="M6.2 11.2C6.2 14.4 8.8 17 12 17C15.2 17 17.8 14.4 17.8 11.2"
        stroke={strokeColor}
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M12 17V20.5M8.8 20.5H15.2"
        stroke={strokeColor}
        strokeWidth="2"
        strokeLinecap="round"
      />

      {/* Clean red slash when muted */}
      {muted && (
        <path
          d="M4.2 4.2L19.8 19.8"
          stroke="#EF4444"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

interface ReactiveSpeakerIconProps {
  muted: boolean;
  className?: string;
}

/**
 * Simulates FRIEND'S incoming audio with 3 progressive wave arcs:
 * - L < 0.10: all 3 dim (opacity: 0.22)
 * - L >= 0.10: arc1 lights up
 * - L >= 0.38: arc1 + arc2 glow
 * - L >= 0.68: all 3 arcs glow brightly with outward translateX + scale
 */
export function ReactiveSpeakerIcon({
  muted,
  className = 'w-5 h-5',
}: ReactiveSpeakerIconProps) {
  const { subscribeVoiceFrames } = useVoiceSession();
  const arc1Ref = useRef<SVGPathElement | null>(null);
  const arc2Ref = useRef<SVGPathElement | null>(null);
  const arc3Ref = useRef<SVGPathElement | null>(null);

  useEffect(() => {
    return subscribeVoiceFrames((frame) => {
      const state = computeSpeakerArcStates(frame.remoteLevel, muted || frame.speakerMuted);
      const refs = [arc1Ref.current, arc2Ref.current, arc3Ref.current];
      for (let i = 0; i < 3; i += 1) {
        const el = refs[i];
        if (!el) continue;
        el.style.opacity = state.opacities[i].toFixed(2);
        el.style.transform = `translateX(${state.offsets[i].toFixed(2)}px) scale(${state.scales[i].toFixed(3)})`;
      }
    });
  }, [subscribeVoiceFrames, muted]);

  const coneStroke = muted ? '#B91C1C' : '#334155';
  const coneFill = muted ? '#FEE2E2' : '#E0F2FE';

  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      {/* Crisp SF-style dual-tone speaker cone */}
      <path
        d="M4.2 9.2H7.4L11.8 5.4V18.6L7.4 14.8H4.2C3.65 14.8 3.2 14.35 3.2 13.8V10.2C3.2 9.65 3.65 9.2 4.2 9.2Z"
        fill={coneFill}
        stroke={coneStroke}
        strokeWidth="2"
        strokeLinejoin="round"
      />

      {!muted ? (
        <>
          <path
            ref={arc1Ref}
            d="M14.7 9.4C15.8 10.7 15.8 13.3 14.7 14.6"
            stroke="#0284C7"
            strokeWidth="2"
            strokeLinecap="round"
            style={{
              opacity: 0.22,
              transformOrigin: '14.5px 12px',
              willChange: 'transform, opacity',
            }}
          />
          <path
            ref={arc2Ref}
            d="M17.2 7.2C19.2 9.6 19.2 14.4 17.2 16.8"
            stroke="#0EA5E9"
            strokeWidth="2"
            strokeLinecap="round"
            style={{
              opacity: 0.22,
              transformOrigin: '16.5px 12px',
              willChange: 'transform, opacity',
            }}
          />
          <path
            ref={arc3Ref}
            d="M19.8 5.1C22.4 8.7 22.4 15.3 19.8 18.9"
            stroke="#38BDF8"
            strokeWidth="1.9"
            strokeLinecap="round"
            style={{
              opacity: 0.22,
              transformOrigin: '18.8px 12px',
              willChange: 'transform, opacity',
            }}
          />
        </>
      ) : (
        <path
          d="M15.2 9.2L20.6 14.8M20.6 9.2L15.2 14.8"
          stroke="#EF4444"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}
