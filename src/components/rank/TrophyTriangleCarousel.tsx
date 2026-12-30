// 2D Triangle Trophy Carousel (Rank v1.1)
// - Safe iOS WKWebView projection using Framer Motion x/y/scale/opacity/zIndex (ZERO rotateY / preserve-3d!)
// - Circular ring order: Friends (-1 left) <-> Global (0 center default) <-> Divisions (+1 right)
// - Swipe horizontally (touch-action: pan-y preserves vertical list scroll) OR tap either side trophy
import React, { useEffect, useState } from 'react';
import { m, useReducedMotion, type PanInfo } from 'framer-motion';
import { haptics } from '../../services/tgServerless';
import { RankTrophyIcon, type RankTrophyKind } from './RankTrophyIcon';
import type { RankTier } from '../../games/core/types';

export const RANK_TABS: readonly RankTrophyKind[] = ['friends', 'global', 'divisions'] as const;

const TAB_LABELS: Record<RankTrophyKind, string> = {
  friends: 'Friends',
  global: 'Global',
  divisions: 'Divisions',
};

const TAB_ACTIVE_COLORS: Record<RankTrophyKind, string> = {
  friends: 'text-[#0284C7]',
  global: 'text-[#B45309]',
  divisions: 'text-[#4F46E5]',
};

function getRelativeSlot(index: number, activeIndex: number): -1 | 0 | 1 {
  const diff = (index - activeIndex + 3) % 3;
  if (diff === 0) return 0;
  if (diff === 1) return 1;
  return -1;
}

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
  const [spreadX, setSpreadX] = useState(102);

  useEffect(() => {
    const syncSpread = () => {
      const w = typeof window !== 'undefined' ? window.innerWidth : 375;
      setSpreadX(w < 368 ? 86 : w < 410 ? 98 : 108);
    };
    syncSpread();
    window.addEventListener('resize', syncSpread);
    return () => window.removeEventListener('resize', syncSpread);
  }, []);

  const activeIndex = RANK_TABS.indexOf(activeTab);

  const rotateBy = (step: -1 | 1) => {
    const nextIdx = (activeIndex + step + 3) % 3;
    haptics.tap('light');
    onChangeTab(RANK_TABS[nextIdx], step);
  };

  const handlePanEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    const dx = info.offset.x;
    const vx = info.velocity.x;
    if (dx < -34 || vx < -260) {
      rotateBy(1);
    } else if (dx > 34 || vx > 260) {
      rotateBy(-1);
    }
  };

  return (
    <div className="space-y-1 select-none">
      <m.div
        role="tablist"
        aria-label="Rank sections"
        onPanEnd={handlePanEnd}
        className="relative h-[132px] w-full flex items-center justify-center touch-pan-y overflow-x-clip"
      >
        {RANK_TABS.map((kind, idx) => {
          const slot = getRelativeSlot(idx, activeIndex);
          const isCenter = slot === 0;
          const targetX = slot * spreadX;
          const targetY = isCenter ? 6 : -14;
          const targetScale = isCenter ? 1.0 : 0.68;
          const targetOpacity = isCenter ? 1 : 0.72;

          return (
            <m.button
              key={kind}
              type="button"
              role="tab"
              aria-selected={isCenter}
              aria-label={TAB_LABELS[kind]}
              onClick={() => {
                if (slot === 0) return;
                rotateBy(slot);
              }}
              initial={false}
              animate={{
                x: targetX,
                y: targetY,
                scale: targetScale,
                opacity: targetOpacity,
              }}
              transition={
                prefersReducedMotion
                  ? { duration: 0.12 }
                  : { type: 'spring', stiffness: 320, damping: 28, mass: 0.9 }
              }
              style={{ zIndex: isCenter ? 3 : 1 }}
              className={`absolute flex flex-col items-center justify-center focus:outline-none ${
                isCenter ? 'cursor-default' : 'cursor-pointer active:scale-[0.64]'
              }`}
            >
              <RankTrophyIcon
                kind={kind}
                active={isCenter}
                rankTier={rankTier}
                isUnranked={isUnranked}
                className="w-[96px] h-[96px]"
              />
              <span
                className={`-mt-1 px-2 py-0.5 rounded-full text-[11px] font-black tracking-tight whitespace-nowrap transition-colors ${
                  isCenter
                    ? TAB_ACTIVE_COLORS[kind]
                    : 'text-[#64748B]'
                }`}
              >
                {TAB_LABELS[kind]}
              </span>
            </m.button>
          );
        })}
      </m.div>

      {/* Subtle circular step indicators */}
      <div className="flex items-center justify-center gap-1.5" aria-hidden="true">
        {RANK_TABS.map((kind) => {
          const isCenter = kind === activeTab;
          return (
            <span
              key={`dot-${kind}`}
              className={`h-1.5 rounded-full transition-all duration-200 ${
                isCenter ? 'w-5 bg-[#0EA5E9]' : 'w-1.5 bg-[#CBD5E1]'
              }`}
            />
          );
        })}
      </div>
    </div>
  );
}
