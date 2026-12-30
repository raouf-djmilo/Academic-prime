// Original Glossy Tactile Trophy SVG Icons (Rank v1.1)
// - Pure crisp vector silhouette with thick rounded rim, diagonal sheen, and layered sky-blue pedestal
// - Zero copied bitmap assets, zero emojis, ZERO lock/keyhole on Divisions (all 3 tabs always open!)
import React, { useId } from 'react';
import type { RankTier } from '../../games/core/types';

export type RankTrophyKind = 'friends' | 'global' | 'divisions';

interface RankTrophyIconProps {
  kind: RankTrophyKind;
  active: boolean;
  rankTier?: RankTier;
  isUnranked?: boolean;
  className?: string;
}

interface TrophyPalette {
  rimOuter: string;
  rimDepth: string;
  cupFill: string;
  cupShade: string;
  sheen: string;
  stem: string;
  stemShade: string;
  pedestalTop: string;
  pedestalEdge: string;
  pedestalRim: string;
}

const INACTIVE_PALETTES: Record<RankTrophyKind, TrophyPalette> = {
  friends: {
    rimOuter: '#93B4CC',
    rimDepth: '#789AB3',
    cupFill: '#E6F0F7',
    cupShade: '#CFE0EC',
    sheen: '#FFFFFF',
    stem: '#94ACC0',
    stemShade: '#7A93A8',
    pedestalTop: '#B8DCF0',
    pedestalEdge: '#8EC1DE',
    pedestalRim: '#E1F2FA',
  },
  global: {
    rimOuter: '#C6B491',
    rimDepth: '#AB9773',
    cupFill: '#F4EFE4',
    cupShade: '#E6DCC7',
    sheen: '#FFFFFF',
    stem: '#B3A181',
    stemShade: '#948365',
    pedestalTop: '#C1DFEF',
    pedestalEdge: '#95C3DC',
    pedestalRim: '#E4F3FA',
  },
  divisions: {
    rimOuter: '#CBD5E1',
    rimDepth: '#B0BECB',
    cupFill: '#F1F5F9',
    cupShade: '#E2E8F0',
    sheen: '#FFFFFF',
    stem: '#BAC7D5',
    stemShade: '#9BAAB9',
    pedestalTop: '#D3E6F2',
    pedestalEdge: '#B0CEE0',
    pedestalRim: '#EAF4FA',
  },
};

const TIER_ACTIVE_PALETTES: Record<RankTier, TrophyPalette> = {
  Bronze: {
    rimOuter: '#D97706',
    rimDepth: '#B45309',
    cupFill: '#FBBF24',
    cupShade: '#F59E0B',
    sheen: '#FFFBEB',
    stem: '#D97706',
    stemShade: '#B45309',
    pedestalTop: '#7DD3FC',
    pedestalEdge: '#38BDF8',
    pedestalRim: '#BAE6FD',
  },
  Silver: {
    rimOuter: '#64748B',
    rimDepth: '#475569',
    cupFill: '#E2E8F0',
    cupShade: '#CBD5E1',
    sheen: '#FFFFFF',
    stem: '#64748B',
    stemShade: '#475569',
    pedestalTop: '#7DD3FC',
    pedestalEdge: '#38BDF8',
    pedestalRim: '#BAE6FD',
  },
  Gold: {
    rimOuter: '#FF9600',
    rimDepth: '#EA7A00',
    cupFill: '#FFDE00',
    cupShade: '#FFC800',
    sheen: '#FFFFFF',
    stem: '#FF9600',
    stemShade: '#EA7A00',
    pedestalTop: '#7DD3FC',
    pedestalEdge: '#38BDF8',
    pedestalRim: '#BAE6FD',
  },
  Platinum: {
    rimOuter: '#0891B2',
    rimDepth: '#0E7490',
    cupFill: '#67E8F9',
    cupShade: '#22D3EE',
    sheen: '#ECFEFF',
    stem: '#0891B2',
    stemShade: '#0E7490',
    pedestalTop: '#7DD3FC',
    pedestalEdge: '#38BDF8',
    pedestalRim: '#BAE6FD',
  },
  Diamond: {
    rimOuter: '#2563EB',
    rimDepth: '#1D4ED8',
    cupFill: '#60A5FA',
    cupShade: '#3B82F6',
    sheen: '#EFF6FF',
    stem: '#2563EB',
    stemShade: '#1D4ED8',
    pedestalTop: '#7DD3FC',
    pedestalEdge: '#38BDF8',
    pedestalRim: '#BAE6FD',
  },
};

function resolvePalette(
  kind: RankTrophyKind,
  active: boolean,
  rankTier: RankTier,
  isUnranked: boolean
): TrophyPalette {
  if (!active) return INACTIVE_PALETTES[kind];
  if (kind === 'global') return TIER_ACTIVE_PALETTES.Gold;
  if (kind === 'friends') {
    return {
      rimOuter: '#0EA5E9',
      rimDepth: '#0284C7',
      cupFill: '#7DD3FC',
      cupShade: '#38BDF8',
      sheen: '#FFFFFF',
      stem: '#0EA5E9',
      stemShade: '#0284C7',
      pedestalTop: '#BAE6FD',
      pedestalEdge: '#7DD3FC',
      pedestalRim: '#E0F2FE',
    };
  }
  if (isUnranked) {
    return {
      rimOuter: '#6366F1',
      rimDepth: '#4F46E5',
      cupFill: '#A5B4FC',
      cupShade: '#818CF8',
      sheen: '#EEF2FF',
      stem: '#6366F1',
      stemShade: '#4F46E5',
      pedestalTop: '#7DD3FC',
      pedestalEdge: '#38BDF8',
      pedestalRim: '#BAE6FD',
    };
  }
  return TIER_ACTIVE_PALETTES[rankTier];
}

export function RankTrophyIcon({
  kind,
  active,
  rankTier = 'Bronze',
  isUnranked = false,
  className = 'w-[92px] h-[92px]',
}: RankTrophyIconProps) {
  const uid = useId().replace(/[:]/g, '');
  const clipId = `trophy-cup-${uid}`;
  const pal = resolvePalette(kind, active, rankTier, isUnranked);

  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <clipPath id={clipId}>
          <path d="M35 28C41 21 49 26 60 26C71 26 79 21 85 28C89 32 88 38 92 40C97 42 97 53 91 61C84 70 73 79 60 80C47 79 36 70 29 61C23 53 23 42 28 40C32 38 31 32 35 28Z" />
        </clipPath>
      </defs>

      {/* Soft grounded shadow */}
      <ellipse cx="60" cy="109" rx="31" ry="6" fill="#0F172A" fillOpacity={active ? '0.09' : '0.05'} />

      {/* Layered circular pedestal (Duolingo-inspired friendly sky-blue base) */}
      <ellipse cx="60" cy="99" rx="28" ry="10.5" fill={pal.pedestalEdge} />
      <ellipse cx="60" cy="94" rx="28" ry="10" fill={pal.pedestalTop} />
      <ellipse cx="60" cy="92.5" rx="22" ry="7.2" fill={pal.pedestalRim} />

      {/* Stem collar & neck */}
      <path d="M46 89C46 83 51 82 60 82C69 82 74 83 74 89C74 93 68 95 60 95C52 95 46 93 46 89Z" fill={pal.stemShade} />
      <ellipse cx="60" cy="87.5" rx="13" ry="4.6" fill={pal.stem} />
      <path d="M51 72H69L67 87C67 89 64 90 60 90C56 90 53 89 53 87L51 72Z" fill={pal.stemShade} />
      <path d="M53 72H64L63 86.5C61.5 87.2 58.5 87.2 56.5 86.5L53 72Z" fill={pal.stem} />

      {/* 3D depth rim behind cup */}
      <path
        d="M31 24C39 14 48 20 60 20C72 20 81 14 89 24C94 30 93 34 97 36C106 40 105 56 97 67C88 79 75 88 60 89C45 88 32 79 23 67C15 56 14 40 23 36C27 34 26 30 31 24Z"
        fill={pal.rimDepth}
        transform="translate(0, 3.5)"
      />

      {/* Thick rounded outer shield-chalice rim */}
      <path
        d="M31 24C39 14 48 20 60 20C72 20 81 14 89 24C94 30 93 34 97 36C106 40 105 56 97 67C88 79 75 88 60 89C45 88 32 79 23 67C15 56 14 40 23 36C27 34 26 30 31 24Z"
        fill={pal.rimOuter}
      />

      {/* Inner glossy cup surface + diagonal specular sheen */}
      <g clipPath={`url(#${clipId})`}>
        <rect x="18" y="18" width="84" height="68" fill={pal.cupShade} />
        <path d="M22 20H98L68 86H18Z" fill={pal.cupFill} />
        {/* Crisp diagonal white/cream gloss matching friendly tactile style */}
        <polygon points="18,18 67,18 39,84 18,84" fill={pal.sheen} fillOpacity={active ? '0.88' : '0.72'} />
        {/* Subtle secondary highlight edge */}
        <polygon points="71,18 78,18 51,84 44,84" fill={pal.sheen} fillOpacity="0.24" />
      </g>

      {/* Clean minimal inner rim highlight (no lock/keyhole!) */}
      <path
        d="M36 28C41 23 49 27 60 27C71 27 79 23 84 28"
        stroke={pal.sheen}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeOpacity={active ? '0.65' : '0.45'}
      />

      {/* Subtle top shoulder sparkle dot when active */}
      {active && (
        <circle cx="38" cy="36" r="2.2" fill={pal.sheen} fillOpacity="0.92" />
      )}
    </svg>
  );
}
