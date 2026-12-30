// Fixed 3-Cup Selector Bar (Rank v1.2 — zero confusing rotation/orbit!)
// - Friends (left) · Global (center) · Divisions (right) stay permanently anchored in place
// - Tapping any cup gently lifts & highlights it with a soft Home-matching pastel pill
import React from 'react';
import { m, useReducedMotion } from 'framer-motion';
import { haptics } from '../../services/tgServerless';
import { RankTrophyIcon, type RankTrophyKind } from './RankTrophyIcon';
import type { RankTier } from '../../games/core/types';

export const RANK_TABS: readonly RankTrophyKind[] = ['friends', 'global', 'divisions'] as const;

const TAB_META: Record<
  RankTrophyKind,
  { label: string; activeBg: string; activeBorder: string; activeLip: string; activeText: string; dot: string }
> = {
  friends: {
    label: 'Friends',
    activeBg: '#F0FAFF',
    activeBorder: '#7DD3FC',
    activeLip: '#38BDF8',
    activeText: '#0284C7',
    dot: 'bg-[#1CB0F6]',
  },
  global: {
    label: 'Global',
    activeBg: '#FFFBEB',
    activeBorder: '#FCD34D',
    activeLip: '#F5B400',
    activeText: '#B45309',
    dot: 'bg-[#FFC800]',
  },
  divisions: {
    label: 'Divisions',
    activeBg: '#FAF3FF',
    activeBorder: '#E9D5FF',
    activeLip: '#CE82FF',
    activeText: '#7E22CE',
    dot: 'bg-[#CE82FF]',
  },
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
      className="grid grid-cols-3 gap-2.5 select-none"
    >
      {RANK_TABS.map((kind, idx) => {
        const meta = TAB_META[kind];
        const isActive = kind === activeTab;
        const isCenterGlobal = kind === 'global';

        return (
          <m.button
            key={kind}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-label={meta.label}
            onClick={() => {
              if (isActive) return;
              haptics.tap('light');
              onChangeTab(kind, idx > activeIdx ? 1 : -1);
            }}
            animate={
              prefersReducedMotion
                ? { scale: 1, y: 0 }
                : { scale: isActive ? 1.03 : 0.97, y: isActive ? -2 : 0 }
            }
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            className="tactile-25d tactile-25d-interactive rounded-[20px] px-2 py-2.5 flex flex-col items-center justify-center gap-1 min-w-0 focus:outline-none"
            style={{
              backgroundColor: isActive ? meta.activeBg : '#FFFFFF',
              borderColor: isActive ? meta.activeBorder : '#E2E8F0',
              ['--lip-color' as string]: isActive ? meta.activeLip : '#E2E8F0',
            }}
          >
            <RankTrophyIcon
              kind={kind}
              active={isActive}
              rankTier={rankTier}
              isUnranked={isUnranked}
              className={isCenterGlobal ? 'w-14 h-14' : 'w-12 h-12'}
            />
            <span
              className="text-[12px] font-extrabold tracking-tight leading-none whitespace-nowrap"
              style={{ color: isActive ? meta.activeText : '#64748B' }}
            >
              {meta.label}
            </span>
            <span
              aria-hidden="true"
              className={`h-1 rounded-full transition-all duration-200 ${
                isActive ? `w-5 ${meta.dot}` : 'w-1.5 bg-transparent'
              }`}
            />
          </m.button>
        );
      })}
    </div>
  );
}
