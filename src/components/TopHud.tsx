// Clean Unified TopHud (v43.0 — Avatar + Parallel Daily Streak | Unified Silver · Gold · Coins Pill)
// - Silver button -> opens lightweight EarnTicketsSheet (free refills, tasks, ads & milestones)
// - Gold / PRO button -> jumps directly to Shop tab (Tickets section)
// - Coins button -> jumps directly to Shop tab (Skins section)
// - Compact K / M formatting for balances >= 1,000 (keeps exact values in aria-label / title)
// - Larger aligned StreakFlameIcon (28px) sitting dead-level with the unified 40px capsule
import React from 'react';
import { StreakFlameState, UserProgressState } from '../types/ielts';
import { PlayerAvatar } from '../games/ui/PlayerAvatar';
import { AcademicProIcon } from './icons/AcademicProIcon';
import { HudCoinIcon } from './icons/HudMetricIcons';
import { StreakFlameIcon, getStreakTier } from './icons/StreakFlameIcon';
import { TicketIcon } from './icons/TicketIcon';
import { isStreakProtectedByFreeze } from '../lib/streakClient';
import { haptics } from '../services/tgServerless';
import type { TicketWalletSnapshot } from '../services/ticketClient';

interface TopHudProps {
  user: UserProgressState;
  flameState: StreakFlameState;
  justIgnited: boolean;
  coins?: number;
  arcadeXp?: number;
  avatarDecorationUrl?: string;
  ticketWallet?: TicketWalletSnapshot;
  onOpenBandRadar?: () => void;
  onOpenProfile: () => void;
  onOpenStreak: () => void;
  onOpenArena?: () => void;
  onOpenTicketShop?: () => void;
  onOpenEarnTickets?: () => void;
  onOpenShopTickets?: () => void;
  onOpenShopSkins?: () => void;
}

/**
 * Formats large HUD counts concisely without rounding upward across unit boundaries:
 * 0..999 -> "999", 1,000 -> "1K", 1,250 -> "1.2K", 100,000 -> "100K", 1,000,000 -> "1M", 1,250,000 -> "1.2M".
 */
export function formatCompactCount(value: number): string {
  const n = Math.max(0, Math.floor(Number(value) || 0));
  if (n < 1000) return String(n);
  if (n < 10_000) {
    const k = Math.floor(n / 100) / 10;
    return `${Number.isInteger(k) ? k.toFixed(0) : k.toFixed(1)}K`;
  }
  if (n < 1_000_000) return `${Math.floor(n / 1000)}K`;
  if (n < 10_000_000) {
    const m = Math.floor(n / 100_000) / 10;
    return `${Number.isInteger(m) ? m.toFixed(0) : m.toFixed(1)}M`;
  }
  return `${Math.floor(n / 1_000_000)}M`;
}

export function TopHud({
  user,
  flameState,
  justIgnited,
  coins = 0,
  avatarDecorationUrl,
  ticketWallet,
  onOpenProfile,
  onOpenStreak,
  onOpenArena,
  onOpenTicketShop,
  onOpenEarnTickets,
  onOpenShopTickets,
  onOpenShopSkins,
}: TopHudProps) {
  const visualFlameState: StreakFlameState =
    flameState === 'extinguished' && user.streakDays >= 1 ? 'pending' : flameState;
  const isFrozenActive = isStreakProtectedByFreeze(user);
  const streakTier = getStreakTier(user.streakDays, isFrozenActive);
  const streakTextClass =
    visualFlameState === 'extinguished' && user.streakDays <= 0 && !isFrozenActive
      ? 'text-slate-500'
      : streakTier.textColorClass;

  const coinExact = Math.max(0, Math.floor(Number(coins) || 0));
  const coinLabel = formatCompactCount(coinExact);
  const hasTickets = Boolean(
    ticketWallet && (onOpenEarnTickets || onOpenShopTickets || onOpenTicketShop)
  );
  const silverExact = Math.max(0, Math.floor(Number(ticketWallet?.silverTotal) || 0));
  const goldExact = Math.max(0, Math.floor(Number(ticketWallet?.goldenTickets) || 0));

  const openCoinsTarget = () => {
    haptics.tap('light');
    if (onOpenShopSkins) {
      onOpenShopSkins();
    } else {
      onOpenArena?.();
    }
  };

  return (
    <header className="sticky top-0 z-30 pt-safe pb-1 top-hud-fade pointer-events-none overflow-visible">
      <div className="max-w-5xl mx-auto px-3.5 sm:px-4 pt-3 pb-2 min-h-[60px] flex items-center justify-between gap-2 w-full overflow-visible">
        {/* 1. Left: Real Avatar + Clear Parallel Daily Streak */}
        <div className="pointer-events-auto flex items-center gap-2.5 shrink-0 overflow-visible">
          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              onOpenProfile();
            }}
            className="relative shrink-0 h-[40px] flex items-center justify-center overflow-visible pl-1 active:scale-95 transition-transform"
            aria-label="Open learner profile"
          >
            <PlayerAvatar
              userId={user.telegramUserId || 'local-learner'}
              displayName={user.displayName || 'Learner'}
              avatarUrl={user.photoUrl}
              decorationUrl={avatarDecorationUrl}
              size="sm"
              showPresenceDot={false}
            />
          </button>

          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              onOpenStreak();
            }}
            className={`h-[40px] inline-flex items-center gap-1 whitespace-nowrap active:scale-95 transition-transform ${
              justIgnited ? 'scale-105' : ''
            } ${streakTextClass}`}
            title={`Daily streak: ${user.streakDays} days (${streakTier.label})`}
            aria-label={`Daily streak ${user.streakDays} days, ${streakTier.label}`}
          >
            <StreakFlameIcon
              streak={user.streakDays}
              frozen={isFrozenActive}
              size={28}
            />
            <span className="text-[14px] font-extrabold num-tabular leading-none">
              {formatCompactCount(user.streakDays)}
            </span>
          </button>
        </div>

        {/* 2. Right: Unified Glass Capsule (Silver Tickets | Gold Tickets | Coins) */}
        <div
          className="liquid-glass-bar pointer-events-auto h-[40px] p-0 flex items-center overflow-hidden shrink-0"
          role="group"
          aria-label="Tickets and coins"
        >
          {hasTickets && ticketWallet ? (
            ticketWallet.isPro ? (
              <button
                type="button"
                onClick={() => {
                  haptics.tap('light');
                  (onOpenShopTickets || onOpenTicketShop)?.();
                }}
                className="relative z-10 h-full pl-2.5 pr-2 inline-flex items-center justify-center gap-1 text-[11.5px] font-extrabold text-[#0F766E] whitespace-nowrap active:scale-95 transition-transform"
                title="Academic PRO — open Shop"
                aria-label="Academic PRO active — open Shop"
              >
                <AcademicProIcon size={22} />
                <span>PRO</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    haptics.tap('light');
                    (onOpenEarnTickets || onOpenTicketShop)?.();
                  }}
                  className="relative z-10 h-full min-w-[42px] pl-2.5 pr-2 inline-flex items-center justify-center gap-0.5 text-[12.5px] font-extrabold text-slate-700 leading-none num-tabular active:scale-95 transition-transform"
                  title={`${silverExact.toLocaleString()} Silver Tickets`}
                  aria-label={`${silverExact.toLocaleString()} Silver Tickets — open Earn Tickets`}
                >
                  <TicketIcon variant="silver" size={23} />
                  <span>{formatCompactCount(silverExact)}</span>
                </button>
                <span className="relative z-10 w-px h-4 bg-slate-200/90 shrink-0" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => {
                    haptics.tap('light');
                    (onOpenShopTickets || onOpenTicketShop)?.();
                  }}
                  className="relative z-10 h-full min-w-[42px] px-2 inline-flex items-center justify-center gap-0.5 text-[12.5px] font-extrabold text-[#B45309] leading-none num-tabular active:scale-95 transition-transform"
                  title={`${goldExact.toLocaleString()} Golden Tickets`}
                  aria-label={`${goldExact.toLocaleString()} Golden Tickets — open Ticket Shop`}
                >
                  <TicketIcon variant="gold" size={23} />
                  <span>{formatCompactCount(goldExact)}</span>
                </button>
              </>
            )
          ) : null}

          {hasTickets && (
            <span className="relative z-10 w-px h-4 bg-slate-200/90 shrink-0" aria-hidden="true" />
          )}

          <button
            type="button"
            onClick={openCoinsTarget}
            className={`relative z-10 h-full min-w-[44px] pr-2.5 inline-flex items-center justify-center gap-1 text-[12.5px] font-extrabold text-[#0F172A] leading-none num-tabular active:scale-95 transition-transform ${
              hasTickets ? 'pl-2' : 'pl-2.5'
            }`}
            title={`${coinExact.toLocaleString()} Coins`}
            aria-label={`${coinExact.toLocaleString()} Coins — open Skins Shop`}
          >
            <HudCoinIcon size={21} />
            <span>{coinLabel}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
