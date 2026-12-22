import React, { useId } from 'react';

interface Icon3DProps {
  size?: number;
  className?: string;
}

/**
 * Lightweight layered 3D-shaded inline SVG icon pack (~1-2 KB each).
 * Matches StreakFlame3D.tsx: multi-stop linear/radial gradients + ground shadow
 * + curved top-left white specular gloss. Zero WebGL/Lottie overhead.
 */

export function Headphones3D({ size = 24, className = '' }: Icon3DProps) {
  const uid = useId().replace(/:/g, '');
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      className={`inline-block shrink-0 ${className}`}
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`hp-band-${uid}`} x1="12" y1="6" x2="36" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7DD3FC" />
          <stop offset="55%" stopColor="#0EA5E9" />
          <stop offset="100%" stopColor="#0369A1" />
        </linearGradient>
        <linearGradient id={`hp-cup-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
        <radialGradient id={`hp-shd-${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="rgba(2,132,199,0.28)" />
          <stop offset="100%" stopColor="rgba(2,132,199,0)" />
        </radialGradient>
      </defs>
      <ellipse cx="24" cy="42.5" rx="14" ry="3" fill={`url(#hp-shd-${uid})`} />
      <path
        d="M11 26V22C11 14.8 16.8 9 24 9C31.2 9 37 14.8 37 22V26"
        stroke={`url(#hp-band-${uid})`}
        strokeWidth="5"
        strokeLinecap="round"
      />
      <path
        d="M15.5 16.5C17.6 13.5 20.6 11.8 24 11.6"
        stroke="#FFFFFF"
        strokeOpacity="0.68"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <rect x="7" y="23" width="9.5" height="15" rx="4.5" fill={`url(#hp-cup-${uid})`} stroke="#0369A1" strokeWidth="1.2" />
      <rect x="31.5" y="23" width="9.5" height="15" rx="4.5" fill={`url(#hp-cup-${uid})`} stroke="#0369A1" strokeWidth="1.2" />
      <path d="M9.6 26.2V31.5" stroke="#FFFFFF" strokeOpacity="0.72" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M34.1 26.2V31.5" stroke="#FFFFFF" strokeOpacity="0.62" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function TrapShield3D({ size = 20, className = '' }: Icon3DProps) {
  const uid = useId().replace(/:/g, '');
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      className={`inline-block shrink-0 ${className}`}
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`ts-bg-${uid}`} x1="12" y1="6" x2="36" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDE047" />
          <stop offset="52%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#C2410C" />
        </linearGradient>
        <linearGradient id={`ts-gl-${uid}`} x1="14" y1="8" x2="26" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.75" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      <ellipse cx="24" cy="43" rx="11" ry="2.5" fill="rgba(194,65,12,0.22)" />
      <path
        d="M24 5L39 11V23C39 32.4 32.5 39.2 24 42.5C15.5 39.2 9 32.4 9 23V11L24 5Z"
        fill={`url(#ts-bg-${uid})`}
        stroke="#B45309"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M24 8.5L12.5 13V22.5C12.5 25.5 13.1 28.2 14.3 30.6C14 23.5 17.5 14.5 24 8.5Z"
        fill={`url(#ts-gl-${uid})`}
      />
      <path d="M24 16V25" stroke="#FFFFFF" strokeWidth="3.8" strokeLinecap="round" />
      <circle cx="24" cy="31.5" r="2.2" fill="#FFFFFF" />
    </svg>
  );
}

export function Notepad3D({ size = 24, className = '' }: Icon3DProps) {
  const uid = useId().replace(/:/g, '');
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      className={`inline-block shrink-0 ${className}`}
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`np-body-${uid}`} x1="10" y1="8" x2="36" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#E0F2FE" />
        </linearGradient>
        <linearGradient id={`np-top-${uid}`} x1="10" y1="8" x2="36" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
        <linearGradient id={`np-pen-${uid}`} x1="28" y1="18" x2="42" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FCD34D" />
          <stop offset="100%" stopColor="#D97706" />
        </linearGradient>
      </defs>
      <ellipse cx="23" cy="43" rx="13" ry="2.6" fill="rgba(2,132,199,0.20)" />
      <rect x="9" y="8" width="26" height="33" rx="5" fill={`url(#np-body-${uid})`} stroke="#7DD3FC" strokeWidth="1.6" />
      <rect x="9" y="8" width="26" height="8" rx="4" fill={`url(#np-top-${uid})`} />
      <path d="M12 10.6H26" stroke="#FFFFFF" strokeOpacity="0.65" strokeWidth="1.6" strokeLinecap="round" />
      <rect x="14" y="21" width="14" height="2.8" rx="1.4" fill="#94A3B8" />
      <rect x="14" y="27" width="11" height="2.8" rx="1.4" fill="#CBD5E1" />
      <rect x="14" y="33" width="14" height="2.8" rx="1.4" fill="#38BDF8" />
      <path
        d="M39.5 19.5L42.5 22.5L31.5 33.5L27 34.5L28 30L39.5 19.5Z"
        fill={`url(#np-pen-${uid})`}
        stroke="#B45309"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Signpost3D({ size = 24, className = '' }: Icon3DProps) {
  const uid = useId().replace(/:/g, '');
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      className={`inline-block shrink-0 ${className}`}
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`sp-pole-${uid}`} x1="21" y1="6" x2="27" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#CBD5E1" />
          <stop offset="100%" stopColor="#64748B" />
        </linearGradient>
        <linearGradient id={`sp-a-${uid}`} x1="8" y1="10" x2="40" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
        <linearGradient id={`sp-b-${uid}`} x1="8" y1="22" x2="38" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#C084FC" />
          <stop offset="100%" stopColor="#7E22CE" />
        </linearGradient>
      </defs>
      <ellipse cx="24" cy="43" rx="11" ry="2.5" fill="rgba(71,85,105,0.22)" />
      <rect x="21.5" y="7" width="5" height="35" rx="2.5" fill={`url(#sp-pole-${uid})`} />
      <path d="M10 11H35L41 16L35 21H10C8.9 21 8 20.1 8 19V13C8 11.9 8.9 11 10 11Z" fill={`url(#sp-a-${uid})`} stroke="#0369A1" strokeWidth="1.2" />
      <path d="M11 13.5H28" stroke="#FFFFFF" strokeOpacity="0.65" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M38 24H13L7 29L13 34H38C39.1 34 40 33.1 40 32V26C40 24.9 39.1 24 38 24Z" fill={`url(#sp-b-${uid})`} stroke="#6B21A8" strokeWidth="1.2" />
      <path d="M15 26.5H34" stroke="#FFFFFF" strokeOpacity="0.52" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Listen & Type icon for Blind Dictation (headphones + keyboard/typing lines)
 * so learners instantly distinguish typing dictation from Speaking mic tasks.
 */
export function DictationType3D({ size = 28, className = '' }: Icon3DProps) {
  const uid = useId().replace(/:/g, '');
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      className={`inline-block shrink-0 ${className}`}
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`dt-band-${uid}`} x1="12" y1="6" x2="36" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7DD3FC" />
          <stop offset="55%" stopColor="#0EA5E9" />
          <stop offset="100%" stopColor="#0369A1" />
        </linearGradient>
        <linearGradient id={`dt-key-${uid}`} x1="10" y1="26" x2="38" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#E0F2FE" />
        </linearGradient>
      </defs>
      <ellipse cx="24" cy="43" rx="14" ry="2.6" fill="rgba(2,132,199,0.20)" />
      <path
        d="M12 22V19C12 12.4 17.4 7 24 7C30.6 7 36 12.4 36 19V22"
        stroke={`url(#dt-band-${uid})`}
        strokeWidth="4.2"
        strokeLinecap="round"
      />
      <rect x="8" y="18.5" width="7.2" height="10.5" rx="3.4" fill="#0284C7" stroke="#0369A1" strokeWidth="1" />
      <rect x="32.8" y="18.5" width="7.2" height="10.5" rx="3.4" fill="#0284C7" stroke="#0369A1" strokeWidth="1" />
      <rect x="11" y="29" width="26" height="12.5" rx="4" fill={`url(#dt-key-${uid})`} stroke="#7DD3FC" strokeWidth="1.5" />
      <rect x="15" y="32.5" width="4" height="2.4" rx="1" fill="#0284C7" />
      <rect x="20.5" y="32.5" width="4" height="2.4" rx="1" fill="#38BDF8" />
      <rect x="26" y="32.5" width="7" height="2.4" rx="1" fill="#0284C7" />
      <rect x="17" y="36.8" width="14" height="2.2" rx="1.1" fill="#94A3B8" />
    </svg>
  );
}

export function DictationMic3D({ size = 28, className = '' }: Icon3DProps) {
  const uid = useId().replace(/:/g, '');
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      className={`inline-block shrink-0 ${className}`}
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`dm-cap-${uid}`} x1="17" y1="6" x2="31" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7DD3FC" />
          <stop offset="50%" stopColor="#0EA5E9" />
          <stop offset="100%" stopColor="#0369A1" />
        </linearGradient>
        <linearGradient id={`dm-base-${uid}`} x1="14" y1="30" x2="34" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#94A3B8" />
          <stop offset="100%" stopColor="#475569" />
        </linearGradient>
      </defs>
      <ellipse cx="24" cy="43" rx="12" ry="2.6" fill="rgba(2,132,199,0.22)" />
      <rect x="17" y="7" width="14" height="22" rx="7" fill={`url(#dm-cap-${uid})`} stroke="#0369A1" strokeWidth="1.3" />
      <path d="M20.5 11.5C20.5 11.5 21 18 21 21" stroke="#FFFFFF" strokeOpacity="0.72" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M12.5 22C12.5 28.4 17.6 33.5 24 33.5C30.4 33.5 35.5 28.4 35.5 22" stroke={`url(#dm-base-${uid})`} strokeWidth="3.2" strokeLinecap="round" />
      <path d="M24 33.5V40" stroke={`url(#dm-base-${uid})`} strokeWidth="3.4" strokeLinecap="round" />
      <path d="M17.5 40.5H30.5" stroke={`url(#dm-base-${uid})`} strokeWidth="3.4" strokeLinecap="round" />
    </svg>
  );
}

export function BonusSpark3D({ size = 28, className = '' }: Icon3DProps) {
  const uid = useId().replace(/:/g, '');
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      className={`inline-block shrink-0 ${className}`}
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`bs-main-${uid}`} x1="12" y1="6" x2="36" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="48%" stopColor="#FBBF24" />
          <stop offset="100%" stopColor="#D97706" />
        </linearGradient>
        <linearGradient id={`bs-sub-${uid}`} x1="30" y1="6" x2="42" y2="18" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7DD3FC" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
      </defs>
      <ellipse cx="22" cy="43" rx="11" ry="2.5" fill="rgba(217,119,6,0.24)" />
      <path
        d="M22 6L26.2 18.2L38.5 22.5L26.2 26.8L22 39L17.8 26.8L5.5 22.5L17.8 18.2L22 6Z"
        fill={`url(#bs-main-${uid})`}
        stroke="#B45309"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <path d="M22 10.5L19.4 18.5L12.5 21.5" stroke="#FFFFFF" strokeOpacity="0.82" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      <path
        d="M36.5 6L38.1 10.4L42.5 12L38.1 13.6L36.5 18L34.9 13.6L30.5 12L34.9 10.4L36.5 6Z"
        fill={`url(#bs-sub-${uid})`}
      />
    </svg>
  );
}

interface MapPin3DProps {
  letter: string;
  state?: 'default' | 'selected' | 'correct' | 'wrong';
  size?: number;
}

/**
 * Standalone 3D map pin icon (for legend/headers). Inside ListeningMapSvg,
 * matching SVG defs render directly inside the map coordinate space.
 */
export function MapPin3D({ letter, state = 'default', size = 28 }: MapPin3DProps) {
  const uid = useId().replace(/:/g, '');
  const palette = {
    default: { top: '#FFFFFF', bot: '#E2E8F0', stroke: '#475569', text: '#0F172A' },
    selected: { top: '#38BDF8', bot: '#0284C7', stroke: '#0369A1', text: '#FFFFFF' },
    correct: { top: '#86EFAC', bot: '#16A34A', stroke: '#15803D', text: '#FFFFFF' },
    wrong: { top: '#FDA4AF', bot: '#E11D48', stroke: '#BE123C', text: '#FFFFFF' },
  }[state];

  return (
    <svg viewBox="0 0 40 46" width={size} height={Math.round((size * 46) / 40)} className="inline-block shrink-0" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`mp-${uid}`} x1="8" y1="4" x2="32" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.top} />
          <stop offset="100%" stopColor={palette.bot} />
        </linearGradient>
      </defs>
      <ellipse cx="20" cy="42.5" rx="9" ry="2.2" fill="rgba(15,23,42,0.20)" />
      <path
        d="M20 4C11.7 4 5 10.7 5 19C5 28.4 16.5 39.2 19.1 41.3C19.6 41.7 20.4 41.7 20.9 41.3C23.5 39.2 35 28.4 35 19C35 10.7 28.3 4 20 4Z"
        fill={`url(#mp-${uid})`}
        stroke={palette.stroke}
        strokeWidth="1.8"
      />
      <path d="M11.5 14C12.8 10.6 15.8 8.3 19.5 7.9" stroke="#FFFFFF" strokeOpacity={state === 'default' ? 0.9 : 0.65} strokeWidth="2.2" strokeLinecap="round" />
      <text x="20" y="23.5" textAnchor="middle" fontSize="14" fontWeight="900" fill={palette.text}>
        {letter}
      </text>
    </svg>
  );
}

export function LoopBadgeIcon({ active = false, size = 14 }: { active?: boolean; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={`inline-block shrink-0 ${active ? 'loop-spin' : ''}`}
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M17 2L21 6L17 10"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M3 11V10C3 7.79 4.79 6 7 6H21"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M7 22L3 18L7 14"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M21 13V14C21 16.21 19.21 18 17 18H3"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
