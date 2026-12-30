// Bare Fixed 3-Cup Selector (Rank v1.3)
// - ZERO card background, ZERO border, ZERO box, ZERO effects behind cups!
// - Uses real custom transparent WebP mascot cups for Friends & Global (+ clean bare vector for Divisions)
// - Simple label text underneath each cup only: Friends · Global · Divisions
import React from 'react';
import { m, useReducedMotion } from 'framer-motion';
import { haptics } from '../../services/tgServerless';
import { RankTrophyIcon, type RankTrophyKind } from './RankTrophyIcon';
import type { RankTier } from '../../games/core/types';

export const RANK_TABS: readonly RankTrophyKind[] = ['friends', 'global', 'divisions'] as const;

const TAB_LABELS: Record<RankTrophyKind, string> = {
  friends: 'Friends',
  global: 'Global',
  divisions: 'Divisions',
};

const TAB_ACTIVE_TEXT: Record<RankTrophyKind, string> = {
  friends: 'text-[#7C3AED]',
  global: 'text-[#B45309]',
  divisions: 'text-[#0284C7]',
};

interface TrophyTriangleCarouselProps {
  activeTab: RankTrophyKind;
  onChangeTab: (next: RankTrophyKind, direction: -1 | 1) => void;
  rankTier: RankTier;
  isUnranked: boolean;
}

export function TrophyTriangleCarousel({
  activeTab,
  onChangeTab,
  rankTier,
  isUnranked,
}: TrophyTriangleCarouselProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const activeIdx = RANK_TABS.indexOf(activeTab);

  return (
    <div
      role="tablist"
      aria-label="Rank sections"
      className="grid grid-cols-3 items-end gap-2 pt-1 pb-1 select-none"
    >
      {RANK_TABS.map((kind, idx) => {
        const isActive = kind === activeTab;

        return (
          <m.button
            key={kind}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-label={TAB_LABELS[kind]}
            onClick={() => {
              if (isActive) return;
              haptics.tap('light');
              onChangeTab(kind, idx > activeIdx ? 1 : -1);
            }}
            animate={
              prefersReducedMotion
                ? { opacity: isActive ? 1 : 0.55, scale: 1 }
                : { opacity: isActive ? 1 : 0.55, scale: isActive ? 1.04 : 0.9 }
            }
            transition={{ type: 'spring', stiffness: 320, damping: 26 }}
            className="flex flex-col items-center justify-end gap-1 bg-transparent border-0 p-1 min-w-0 focus:outline-none cursor-pointer"
          >
            <div className="h-[88px] flex items-end justify-center">
              {kind === 'global' ? (
                <img
                  src="/icons/rank/trophy_global.webp"
                  alt=""
                  draggable={false}
                  className="w-[86px] h-[86px] object-contain pointer-events-none select-none"
                />
              ) : kind === 'friends' ? (
                <img
                  src="/icons/rank/trophy_friends.webp"
                  alt=""
                  draggable={false}
                  className="w-[74px] h-[74px] object-contain pointer-events-none select-none"
                />
              ) : (
                <RankTrophyIcon
                  kind="divisions"
                  active={isActive}
                  rankTier={rankTier}
                  isUnranked={isUnranked}
                  className="w-[62px] h-[62px] pointer-events-none select-none"
                />
              )}
            </div>
            <span
              className={`text-[12px] tracking-tight leading-none whitespace-nowrap ${
                isActive ? `font-extrabold ${TAB_ACTIVE_TEXT[kind]}` : 'font-semibold text-[#94A3B8]'
              }`}
            >
              {TAB_LABELS[kind]}
            </span>
          </m.button>
        );
      })}
    </div>
  );
}
