// Clean Flat-2.5D Trophy SVG Icons (Rank v1.2 — matches Home tab TactileIcons simplicity)
// - Bright, soft pastel Duolingo-style palette (zero dark/deep heavy colors!)
// - Balanced symmetric chalice geometry (no distorted blob), clean diagonal sheen
// - Zero keyhole/lock on Divisions (all 3 tabs always open), zero emojis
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

interface CupColors {
  cup: string;
  lip: string;
  handle: string;
  sheen: string;
  baseTop: string;
  baseLip: string;
}

const SOFT_MUTED: CupColors = {
  cup: '#E8EEF4',
  lip: '#D4DEE8',
  handle: '#D4DEE8',
  sheen: '#FFFFFF',
  baseTop: '#E2ECF5',
  baseLip: '#CBD7E3',
};

const TIER_SOFT_COLORS: Record<RankTier, CupColors> = {
  Bronze: {
    cup: '#FFD08A',
    lip: '#F5A642',
    handle: '#F5A642',
    sheen: '#FFF7E8',
    baseTop: '#E0F2FE',
    baseLip: '#BAE6FD',
  },
  Silver: {
    cup: '#E2E8F0',
    lip: '#B8C4D4',
    handle: '#B8C4D4',
    sheen: '#FFFFFF',
    baseTop: '#E0F2FE',
    baseLip: '#BAE6FD',
  },
  Gold: {
    cup: '#FFD93B',
    lip: '#F5B400',
    handle: '#F5B400',
    sheen: '#FFFBE0',
    baseTop: '#DDF3FE',
    baseLip: '#A8DFFA',
  },
  Platinum: {
    cup: '#7CEAF7',
    lip: '#33C7DC',
    handle: '#33C7DC',
    sheen: '#ECFEFF',
    baseTop: '#E0F2FE',
    baseLip: '#BAE6FD',
  },
  Diamond: {
    cup: '#7DD3FC',
    lip: '#1CB0F6',
    handle: '#1CB0F6',
    sheen: '#F0FAFF',
    baseTop: '#E0F2FE',
    baseLip: '#BAE6FD',
  },
};

function resolveColors(
  kind: RankTrophyKind,
  active: boolean,
  rankTier: RankTier,
  isUnranked: boolean
): CupColors {
  if (!active) return SOFT_MUTED;
  if (kind === 'global') return TIER_SOFT_COLORS.Gold;
  if (kind === 'friends') {
    return {
      cup: '#5FD1FF',
      lip: '#1CB0F6',
      handle: '#1CB0F6',
      sheen: '#F0FAFF',
      baseTop: '#E0F2FE',
      baseLip: '#BAE6FD',
    };
  }
  if (isUnranked) {
    return {
      cup: '#DFABFF',
      lip: '#CE82FF',
      handle: '#CE82FF',
      sheen: '#FAF3FF',
      baseTop: '#F3E8FF',
      baseLip: '#E9D5FF',
    };
  }
  return TIER_SOFT_COLORS[rankTier];
}

export function RankTrophyIcon({
  kind,
  active,
  rankTier = 'Bronze',
  isUnranked = false,
  className = 'w-14 h-14',
}: RankTrophyIconProps) {
  const uid = useId().replace(/[:]/g, '');
  const clipId = `cup-clip-${uid}`;
  const c = resolveColors(kind, active, rankTier, isUnranked);

  return (
    <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
      <defs>
        <clipPath id={clipId}>
          <path d="M17 11H47V26C47 35 40.3 41.5 32 41.5C23.7 41.5 17 35 17 26V11Z" />
        </clipPath>
      </defs>

      {/* Clean symmetric side handles */}
      <path
        d="M17 16H12.5C9.5 16 8 18.2 8 21C8 25.5 11.4 28.5 16.5 29"
        stroke={c.handle}
        strokeWidth="3.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M47 16H51.5C54.5 16 56 18.2 56 21C56 25.5 52.6 28.5 47.5 29"
        stroke={c.handle}
        strokeWidth="3.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Soft rounded base pedestal (subtle 2.5D lip, matching Home tab) */}
      <rect x="19" y="51" width="26" height="6.5" rx="3.25" fill={c.baseLip} />
      <rect x="19" y="48.5" width="26" height="6" rx="3" fill={c.baseTop} />

      {/* Cup stem */}
      <rect x="28.5" y="40" width="7" height="9.5" rx="3.5" fill={c.lip} />

      {/* Clean rounded chalice body (subtle bottom lip depth) */}
      <path
        d="M17 13H47V27.5C47 36.2 40.3 42.5 32 42.5C23.7 42.5 17 36.2 17 27.5V13Z"
        fill={c.lip}
      />
      <path
        d="M17 11H47V26C47 35 40.3 41.5 32 41.5C23.7 41.5 17 35 17 26V11Z"
        fill={c.cup}
      />

      {/* Crisp soft diagonal gloss band */}
      <g clipPath={`url(#${clipId})`}>
        <polygon points="15,10 34,10 21,44 12,44" fill={c.sheen} fillOpacity={active ? '0.68' : '0.6'} />
        <polygon points="37,10 42,10 29,44 24,44" fill={c.sheen} fillOpacity="0.22" />
      </g>

      {/* Clean rim cap */}
      <rect x="15.5" y="9.5" width="33" height="4.5" rx="2.25" fill={c.lip} fillOpacity="0.22" />
      <rect x="15.5" y="8.5" width="33" height="4" rx="2" fill={c.cup} />
      <rect x="18.5" y="9.8" width="11" height="1.5" rx="0.75" fill={c.sheen} fillOpacity="0.85" />
    </svg>
  );
}
