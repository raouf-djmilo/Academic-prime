// Clean 3-Anchor TopHud (v42.0 — Equipped Avatar Frame | Open Coins & Streak | Split Silver/Gold Ticket Bubble)
// - Silver button -> opens lightweight EarnTicketsSheet (free refills, tasks, ads & milestones)
// - Gold / PRO button -> jumps directly to Shop tab (Tickets section)
// - Coins button -> jumps directly to Shop tab (Skins section)
// - Independent >=42px touch targets inside the floating glass capsule without increasing header height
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

  return (
    <header className="sticky top-0 z-30 pt-safe pb-1 top-hud-fade pointer-events-none overflow-visible">
      <div className="max-w-5xl mx-auto px-4 pt-3 pb-2 min-h-[58px] flex items-center justify-between gap-3 w-full overflow-visible">
        {/* 1. Left: Real Avatar + Live Equipped Avatar Frame Skin (overflow-visible prevents clipping) */}
        <button
          type="button"
          onClick={() => {
            haptics.tap('light');
            onOpenProfile();
          }}
          className="pointer-events-auto relative shrink-0 flex items-center justify-center overflow-visible pl-1.5 active:scale-95 transition-transform"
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

        {/* 2. Center: Open Coins & Daily Streak ONLY (Duolingo open-canvas rhythm, zero bubble) */}
        <div
          className="pointer-events-auto flex items-center justify-center gap-5 min-w-0"
          role="group"
          aria-label="Coins and daily study streak"
        >
          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              if (onOpenShopSkins) {
                onOpenShopSkins();
              } else {
                onOpenArena?.();
              }
            }}
            className="flex items-center gap-1.5 whitespace-nowrap active:scale-95 transition-transform"
            title="Skins Shop"
            aria-label={`${coins} Coins — open Skins Shop`}
          >
            <HudCoinIcon size={24} />
            <span className="text-[13.5px] font-extrabold text-[#0F172A] num-tabular leading-none">
              {coins}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              onOpenStreak();
            }}
            className={`flex items-center gap-1.5 whitespace-nowrap active:scale-95 transition-transform ${
              justIgnited ? 'scale-105' : ''
            } ${streakTextClass}`}
            title={`Daily streak: ${streakTier.label}`}
            aria-label={`Daily streak ${user.streakDays} days, ${streakTier.label}`}
          >
            <StreakFlameIcon
              streak={user.streakDays}
              frozen={isFrozenActive}
              size={user.streakDays <= 0 && !isFrozenActive ? 26 : 22}
            />
            <span className="text-[13.5px] font-extrabold num-tabular leading-none">
              {user.streakDays}
            </span>
          </button>
        </div>

        {/* 3. Right: Split Floating Glass Bubble (Independent Silver -> Earn | Gold -> Shop) */}
        {ticketWallet && (onOpenEarnTickets || onOpenShopTickets || onOpenTicketShop) ? (
          ticketWallet.isPro ? (
            <button
              type="button"
              onClick={() => {
                haptics.tap('light');
                (onOpenShopTickets || onOpenTicketShop)?.();
              }}
              className="liquid-glass-bar liquid-glass-press pointer-events-auto h-[38px] px-3 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              title="Academic PRO — open Shop"
              aria-label="Academic PRO active — open Shop"
            >
              <span className="relative z-10 inline-flex items-center gap-1.5 text-[11.5px] font-extrabold text-[#0F766E]">
                <AcademicProIcon size={22} />
                <span>PRO</span>
              </span>
            </button>
          ) : (
            <div
              className="liquid-glass-bar pointer-events-auto h-[38px] p-0 flex items-center overflow-hidden shrink-0"
              role="group"
              aria-label="Tickets"
            >
              <button
                type="button"
                onClick={() => {
                  haptics.tap('light');
                  (onOpenEarnTickets || onOpenTicketShop)?.();
                }}
                className="relative z-10 h-full min-w-[44px] pl-2.5 pr-2 inline-flex items-center justify-center gap-0.5 text-[12.5px] font-extrabold text-slate-700 leading-none num-tabular active:scale-95 transition-transform"
                title="Earn Silver Tickets"
                aria-label={`${ticketWallet.silverTotal} Silver Tickets — open Earn Tickets`}
              >
                <TicketIcon variant="silver" size={24} />
                <span>{ticketWallet.silverTotal}</span>
              </button>
              <span className="relative z-10 w-px h-4 bg-slate-200/90 shrink-0" aria-hidden="true" />
              <button
                type="button"
                onClick={() => {
                  haptics.tap('light');
                  (onOpenShopTickets || onOpenTicketShop)?.();
                }}
                className="relative z-10 h-full min-w-[44px] pl-2 pr-2.5 inline-flex items-center justify-center gap-0.5 text-[12.5px] font-extrabold text-[#B45309] leading-none num-tabular active:scale-95 transition-transform"
                title="Golden Tickets — open Shop"
                aria-label={`${ticketWallet.goldenTickets} Golden Tickets — open Ticket Shop`}
              >
                <TicketIcon variant="gold" size={24} />
                <span>{ticketWallet.goldenTickets}</span>
              </button>
            </div>
          )
        ) : (
          <div className="w-[36px] shrink-0" aria-hidden="true" />
        )}
      </div>
    </header>
  );
}
