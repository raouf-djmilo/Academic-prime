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

/* ============================================================================
   PHASE 3.5: EXTRUDED 3D FINISH SCREEN EMBLEMS (Unified 315° Top-Left Light)
   ============================================================================ */

export type MedallionTier = 'exam_mastered' | 'mastered' | 'solid_pass' | 'keep_practicing';

export function ResultMedallion3D({
  tier,
  size = 76,
  className = '',
}: {
  tier: MedallionTier;
  size?: number;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const p = {
    exam_mastered: {
      sideWall: '#92400E',
      rimLight: '#FEF9C3',
      rimMid: '#F59E0B',
      rimDark: '#B45309',
      domeCenter: '#FEF08A',
      domeMid: '#F59E0B',
      domeEdge: '#B45309',
      recessShade: '#78350F',
      glow: 'rgba(245, 158, 11, 0.28)',
    },
    mastered: {
      sideWall: '#14532D',
      rimLight: '#DCFCE7',
      rimMid: '#22C55E',
      rimDark: '#15803D',
      domeCenter: '#86EFAC',
      domeMid: '#16A34A',
      domeEdge: '#14532D',
      recessShade: '#052E16',
      glow: 'rgba(22, 163, 74, 0.24)',
    },
    solid_pass: {
      sideWall: '#0C4A6E',
      rimLight: '#E0F2FE',
      rimMid: '#0EA5E9',
      rimDark: '#0369A1',
      domeCenter: '#7DD3FC',
      domeMid: '#0284C7',
      domeEdge: '#0C4A6E',
      recessShade: '#082F49',
      glow: 'rgba(2, 132, 199, 0.25)',
    },
    keep_practicing: {
      sideWall: '#7C2D12',
      rimLight: '#FFEDD5',
      rimMid: '#F97316',
      rimDark: '#C2410C',
      domeCenter: '#FDBA74',
      domeMid: '#EA580C',
      domeEdge: '#9A3412',
      recessShade: '#431407',
      glow: 'rgba(234, 88, 12, 0.24)',
    },
  }[tier];

  return (
    <div
      className={`relative inline-flex items-center justify-center medallion-spring ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 88 90"
        width={size}
        height={Math.round((size * 90) / 88)}
        className="block overflow-visible"
        fill="none"
      >
        <defs>
          {/* Unified 315° bevel rim */}
          <linearGradient id={`rm-rim-${uid}`} x1="12" y1="8" x2="76" y2="74" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={p.rimLight} />
            <stop offset="48%" stopColor={p.rimMid} />
            <stop offset="100%" stopColor={p.rimDark} />
          </linearGradient>

          {/* Extruded sidewall gradient */}
          <linearGradient id={`rm-wall-${uid}`} x1="10" y1="42" x2="78" y2="76" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={p.rimDark} />
            <stop offset="55%" stopColor={p.sideWall} />
            <stop offset="100%" stopColor={p.recessShade} />
          </linearGradient>

          {/* Offset convex glossy dome (315° light origin) */}
          <radialGradient id={`rm-dome-${uid}`} cx="32%" cy="24%" r="72%">
            <stop offset="0%" stopColor={p.domeCenter} />
            <stop offset="52%" stopColor={p.domeMid} />
            <stop offset="100%" stopColor={p.domeEdge} />
          </radialGradient>

          {/* Tight ambient ground shadow (no muddy vertical puddle) */}
          <radialGradient id={`rm-ao-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(15, 23, 42, 0.28)" />
            <stop offset="65%" stopColor={p.glow} />
            <stop offset="100%" stopColor="rgba(0,0,0,0)" />
          </radialGradient>

          <linearGradient id={`rm-spec-${uid}`} x1="22" y1="12" x2="48" y2="38" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.86" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>

          <clipPath id={`rm-clip-${uid}`}>
            <circle cx="44" cy="40" r="27.5" />
          </clipPath>
        </defs>

        {/* Tight contact shadow directly beneath extruded base */}
        <ellipse cx="44" cy="79.5" rx="26" ry="5.5" fill={`url(#rm-ao-${uid})`} />

        {/* Extruded 3D coin sidewall (+5px solid cylinder extrusion) */}
        <path
          d="M10 40 A34 34 0 0 0 78 40 L78 45.5 A34 34 0 0 1 10 45.5 Z"
          fill={`url(#rm-wall-${uid})`}
        />

        {/* Metallic outer bevel face */}
        <circle
          cx="44"
          cy="40"
          r="34"
          fill={`url(#rm-rim-${uid})`}
          stroke="rgba(255,255,255,0.45)"
          strokeWidth="0.9"
        />

        {/* Inner recessed bevel channel */}
        <circle cx="44" cy="40" r="28.8" fill={p.sideWall} fillOpacity="0.45" />

        {/* Convex glossy inner dome */}
        <circle cx="44" cy="40" r="27.5" fill={`url(#rm-dome-${uid})`} />

        {/* Razor crisp inner top rim catchlight */}
        <path
          d="M21 31 A24.5 24.5 0 0 1 56 18.5"
          stroke="#FFFFFF"
          strokeOpacity="0.72"
          strokeWidth="2.2"
          strokeLinecap="round"
        />

        {/* Curved top-left specular crescent */}
        <path
          d="M20.5 34 C21.5 22 30 14.5 43.5 14 C34.5 17.5 26 24.5 20.5 34 Z"
          fill={`url(#rm-spec-${uid})`}
        />

        {/* Single diagonal sheen sweep clipped to dome */}
        <g clipPath={`url(#rm-clip-${uid})`}>
          <rect
            x="-26"
            y="8"
            width="16"
            height="68"
            fill="#FFFFFF"
            fillOpacity="0.42"
            className="medallion-sheen"
          />
        </g>

        {/* Razor-sharp embossed glyphs (crisp dark underside bevel, zero muddy blur) */}
        {tier === 'exam_mastered' && (
          <g>
            <path
              d="M28.5 51L31.5 34.5L39.5 41.5L44 31L48.5 41.5L56.5 34.5L59.5 51H28.5Z"
              fill={p.sideWall}
              fillOpacity="0.48"
            />
            <path
              d="M28.5 49L31.5 32.5L39.5 39.5L44 29L48.5 39.5L56.5 32.5L59.5 49H28.5Z"
              fill="#FFFFFF"
            />
          </g>
        )}
        {tier === 'mastered' && (
          <g>
            <path
              d="M31.5 42.5L40.2 51L57 33"
              stroke={p.sideWall}
              strokeOpacity="0.45"
              strokeWidth="6.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M31.5 40.5L40.2 49L57 31"
              stroke="#FFFFFF"
              strokeWidth="6.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="check-draw-path"
            />
          </g>
        )}
        {tier === 'solid_pass' && (
          <g>
            <path
              d="M44 53.5V30.5M44 30.5L33.5 41M44 30.5L54.5 41"
              stroke={p.sideWall}
              strokeOpacity="0.42"
              strokeWidth="5.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M44 51.5V28.5M44 28.5L33.5 39M44 28.5L54.5 39"
              stroke="#FFFFFF"
              strokeWidth="5.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        )}
        {tier === 'keep_practicing' && (
          <g>
            <path
              d="M54 37.5A11.5 11.5 0 1 0 53.2 47.5M55.5 30.5V39H47"
              stroke={p.sideWall}
              strokeOpacity="0.4"
              strokeWidth="5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M54 35.5A11.5 11.5 0 1 0 53.2 45.5M55.5 28.5V37H47"
              stroke="#FFFFFF"
              strokeWidth="5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        )}
      </svg>
    </div>
  );
}

/** Extruded dimensional bullseye target (315° bevel + recessed rings + glossy center sphere). */
export function AccuracyTarget3D({ size = 28, className = '' }: Icon3DProps) {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 40 42" width={size} height={size} className={`inline-block shrink-0 ${className}`} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`at-rim-${uid}`} x1="6" y1="4" x2="34" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#86EFAC" />
          <stop offset="50%" stopColor="#22C55E" />
          <stop offset="100%" stopColor="#15803D" />
        </linearGradient>
        <radialGradient id={`at-ball-${uid}`} cx="34%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#DCFCE7" />
          <stop offset="55%" stopColor="#16A34A" />
          <stop offset="100%" stopColor="#14532D" />
        </radialGradient>
      </defs>
      <ellipse cx="20" cy="38.5" rx="11.5" ry="2.4" fill="rgba(20,83,45,0.22)" />
      {/* Extruded base thickness */}
      <circle cx="20" cy="22" r="14.5" fill="#14532D" />
      {/* Beveled outer ring */}
      <circle cx="20" cy="19.5" r="14.5" fill={`url(#at-rim-${uid})`} stroke="rgba(255,255,255,0.45)" strokeWidth="0.8" />
      {/* Recessed ivory middle ring */}
      <circle cx="20" cy="19.5" r="10.2" fill="#F0FDF4" />
      <circle cx="20" cy="19.5" r="10.2" stroke="#15803D" strokeOpacity="0.22" strokeWidth="1" />
      {/* Inner raised green ring */}
      <circle cx="20" cy="19.5" r="7.2" fill="#22C55E" />
      {/* Glossy center bullseye sphere */}
      <circle cx="20" cy="19.5" r="4.2" fill={`url(#at-ball-${uid})`} />
      <circle cx="18.6" cy="18" r="1.2" fill="#FFFFFF" fillOpacity="0.85" />
      {/* Top-left rim catchlight */}
      <path d="M10.2 13.5 A11.8 11.8 0 0 1 24.5 8.5" stroke="#FFFFFF" strokeOpacity="0.72" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

/** Extruded 3D stopwatch matching 315° top-left lighting. */
export function Stopwatch3D({ size = 28, className = '' }: Icon3DProps) {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 40 42" width={size} height={size} className={`inline-block shrink-0 ${className}`} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`sw-rim-${uid}`} x1="8" y1="8" x2="32" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7DD3FC" />
          <stop offset="50%" stopColor="#0EA5E9" />
          <stop offset="100%" stopColor="#0369A1" />
        </linearGradient>
        <radialGradient id={`sw-face-${uid}`} cx="34%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#E0F2FE" />
        </radialGradient>
      </defs>
      <ellipse cx="20" cy="39" rx="11.5" ry="2.4" fill="rgba(12,74,110,0.22)" />
      <rect x="16" y="4" width="8" height="4.2" rx="2" fill="#0369A1" />
      <path d="M29.2 10L32.4 13.2" stroke="#0369A1" strokeWidth="3.2" strokeLinecap="round" />
      {/* Extruded base thickness */}
      <circle cx="20" cy="24" r="13.5" fill="#0C4A6E" />
      <circle cx="20" cy="21.5" r="13.5" fill={`url(#sw-rim-${uid})`} stroke="rgba(255,255,255,0.45)" strokeWidth="0.8" />
      {/* Recessed dial */}
      <circle cx="20" cy="21.5" r="9.6" fill={`url(#sw-face-${uid})`} stroke="#0369A1" strokeOpacity="0.24" strokeWidth="1" />
      <path d="M20 15.8V21.5L24.2 24.2" stroke="#0284C7" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="20" cy="21.5" r="1.7" fill="#0369A1" />
      <path d="M11 15.5 A11 11 0 0 1 23 10.6" stroke="#FFFFFF" strokeOpacity="0.72" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

/** Extruded 3D hexagonal XP coin with recessed metallic star bevel. */
export function XpHexCoin3D({ size = 28, className = '' }: Icon3DProps) {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 40 42" width={size} height={size} className={`inline-block shrink-0 ${className}`} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`xh-face-${uid}`} x1="8" y1="5" x2="32" y2="35" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="48%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#B45309" />
        </linearGradient>
        <linearGradient id={`xh-star-${uid}`} x1="12" y1="10" x2="28" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#FEF3C7" />
        </linearGradient>
      </defs>
      <ellipse cx="20" cy="39" rx="11.5" ry="2.4" fill="rgba(120,53,15,0.24)" />
      {/* Extruded base thickness */}
      <polygon
        points="20,6.5 33.5,14.2 33.5,29.8 20,37.5 6.5,29.8 6.5,14.2"
        fill="#78350F"
      />
      <polygon
        points="20,4 33.5,11.7 33.5,27.3 20,35 6.5,27.3 6.5,11.7"
        fill={`url(#xh-face-${uid})`}
        stroke="rgba(255,255,255,0.48)"
        strokeWidth="0.85"
        strokeLinejoin="round"
      />
      {/* Engraved star recess + bright star face */}
      <polygon
        points="20,11.4 22.8,17.2 29.2,17.9 24.4,22.3 25.7,28.7 20,25.5 14.3,28.7 15.6,22.3 10.8,17.9 17.2,17.2"
        fill="#92400E"
        fillOpacity="0.42"
      />
      <polygon
        points="20,10 22.8,15.8 29.2,16.5 24.4,20.9 25.7,27.3 20,24.1 14.3,27.3 15.6,20.9 10.8,16.5 17.2,15.8"
        fill={`url(#xh-star-${uid})`}
      />
      <path d="M9.5 13L19.5 7.2" stroke="#FFFFFF" strokeOpacity="0.78" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

/** Multi-facet geometric 3D amber diamond with engraved plus mark. */
export function BonusDiamond3D({ size = 24, className = '' }: Icon3DProps) {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 36 38" width={size} height={size} className={`inline-block shrink-0 ${className}`} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`bd-hi-${uid}`} x1="6" y1="3" x2="20" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
        <linearGradient id={`bd-lo-${uid}`} x1="16" y1="14" x2="31" y2="31" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D97706" />
          <stop offset="100%" stopColor="#92400E" />
        </linearGradient>
      </defs>
      {/* Extruded base */}
      <polygon points="18,4 32,19 18,34 4,19" fill="#78350F" />
      {/* Faceted top-left light plane */}
      <polygon points="18,2 32,17 18,17" fill={`url(#bd-hi-${uid})`} />
      <polygon points="18,2 18,17 4,17" fill="#FEF08A" />
      {/* Faceted bottom-right shadow planes */}
      <polygon points="4,17 18,17 18,32" fill="#F59E0B" />
      <polygon points="32,17 18,32 18,17" fill={`url(#bd-lo-${uid})`} />
      {/* Engraved crisp plus */}
      <path d="M18 12.8V23.2M12.8 18H23.2" stroke="#78350F" strokeOpacity="0.38" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M18 11.8V22.2M12.8 17H23.2" stroke="#FFFFFF" strokeWidth="3.2" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Minimal ultra-readable 3D mechanical keycap with engraved cursor bar (3 shapes max).
 * Clearly communicates "Type what you hear" at 20-24px without looking like "AI" or bars.
 */
export function DictationType3D({ size = 24, className = '' }: Icon3DProps) {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 36 36" width={size} height={size} className={`inline-block shrink-0 ${className}`} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`dt-top-${uid}`} x1="5" y1="6" x2="31" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7DD3FC" />
          <stop offset="45%" stopColor="#0EA5E9" />
          <stop offset="100%" stopColor="#0369A1" />
        </linearGradient>
      </defs>
      {/* Extruded 3D mechanical keycap base */}
      <rect x="4" y="10" width="28" height="22" rx="7" fill="#0C4A6E" />
      {/* Sculpted glossy top keycap surface */}
      <rect
        x="4"
        y="5.5"
        width="28"
        height="21.5"
        rx="7"
        fill={`url(#dt-top-${uid})`}
        stroke="rgba(255,255,255,0.52)"
        strokeWidth="0.9"
      />
      {/* Top-left crisp specular lip */}
      <path d="M9.5 8.5H20.5" stroke="#FFFFFF" strokeOpacity="0.78" strokeWidth="1.8" strokeLinecap="round" />
      {/* Clean single minimal pen/text cursor glyph (3 strokes total) */}
      <path
        d="M11 20.5H20.5M24 12.5V21"
        stroke="#FFFFFF"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M11 14.5H17.5"
        stroke="#FFFFFF"
        strokeOpacity="0.75"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
    </svg>
  );
}


