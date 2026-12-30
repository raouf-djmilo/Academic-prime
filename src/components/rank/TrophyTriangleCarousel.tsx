// Bare Fixed 3-Cup Selector (Rank v1.4)
// - Pure custom transparent WebP mascot cups for Friends, Global & Divisions
// - ZERO card background, ZERO border, ZERO box, ZERO framer-motion overhead
// - Silky GPU-only CSS transition (opacity + scale) with generous top sizing
import React from 'react';
import { haptics } from '../../services/tgServerless';
import type { RankTrophyKind } from './RankTrophyIcon';

export const RANK_TABS: readonly RankTrophyKind[] = ['friends', 'global', 'divisions'] as const;

const TAB_META: Record<
  RankTrophyKind,
  { label: string; src: string; sizeClass: string; activeTextClass: string }
> = {
  friends: {
    label: 'Friends',
    src: '/icons/rank/trophy_friends.webp',
    sizeClass: 'w-[92px] h-[92px] sm:w-[100px] sm:h-[100px]',
    activeTextClass: 'text-[#7C3AED]',
  },
  global: {
    label: 'Global',
    src: '/icons/rank/trophy_global.webp',
    sizeClass: 'w-[112px] h-[112px] sm:w-[122px] sm:h-[122px]',
    activeTextClass: 'text-[#B45309]',
  },
  divisions: {
    label: 'Divisions',
    src: '/icons/rank/trophy_divisions.webp',
    sizeClass: 'w-[92px] h-[92px] sm:w-[100px] sm:h-[100px]',
    activeTextClass: 'text-[#0284C7]',
  },
};

interface TrophyTriangleCarouselProps {
  activeTab: RankTrophyKind;
  onChangeTab: (next: RankTrophyKind) => void;
}

export const TrophyTriangleCarousel = React.memo(function TrophyTriangleCarousel({
  activeTab,
  onChangeTab,
}: TrophyTriangleCarouselProps) {
  return (
    <div
      role="tablist"
      aria-label="Rank sections"
      className="grid grid-cols-[1fr_1.18fr_1fr] items-end gap-1 pt-2 pb-1 select-none"
    >
      {RANK_TABS.map((kind) => {
        const meta = TAB_META[kind];
        const isActive = kind === activeTab;

        return (
          <button
            key={kind}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-label={meta.label}
            onClick={() => {
              if (isActive) return;
              haptics.tap('light');
              onChangeTab(kind);
            }}
            className="flex flex-col items-center justify-end gap-1.5 bg-transparent border-0 p-1 min-w-0 focus:outline-none cursor-pointer touch-manipulation"
            style={{
              opacity: isActive ? 1 : 0.56,
              transform: isActive ? 'scale(1)' : 'scale(0.88)',
              transition: 'opacity 140ms ease-out, transform 140ms ease-out',
            }}
          >
            <div className="h-[114px] sm:h-[124px] flex items-end justify-center">
              <img
                src={meta.src}
                alt=""
                draggable={false}
                decoding="async"
                className={`${meta.sizeClass} object-contain pointer-events-none select-none`}
              />
            </div>
            <span
              className={`text-[12.5px] tracking-tight leading-none whitespace-nowrap ${
                isActive ? `font-extrabold ${meta.activeTextClass}` : 'font-semibold text-[#94A3B8]'
              }`}
            >
              {meta.label}
            </span>
          </button>
        );
      })}
    </div>
  );
});
