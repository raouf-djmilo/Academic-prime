// Clean 3-Anchor TopHud (v41.4 — Equipped Avatar Frame | Open Coins & Streak | Exclusive Floating Ticket Bubble)
// - Removes BAND pill & XP from global header (XP stays in Profile & Match Complete)
// - Renders user's real equipped Avatar Frame Skin via PlayerAvatar inside overflow-visible frame
// - Flat two-tone HudCoinIcon & HudStreakIcon match TicketIcon cohesive vector aesthetic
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
              onOpenArena?.();
            }}
            className="flex items-center gap-1.5 whitespace-nowrap active:scale-95 transition-transform"
            title="Coins"
            aria-label={`${coins} Coins`}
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

        {/* 3. Right: Exclusive Floating Glass Bubble for Tickets ONLY */}
        {ticketWallet && onOpenTicketShop ? (
          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              onOpenTicketShop();
            }}
            className="liquid-glass-bar liquid-glass-press pointer-events-auto h-[36px] px-2.5 flex items-center gap-2 whitespace-nowrap shrink-0"
            title="Arena Tickets & Shop"
            aria-label="Open Arena Tickets"
          >
            {ticketWallet.isPro ? (
              <span className="relative z-10 inline-flex items-center gap-1.5 text-[11.5px] font-extrabold text-[#0F766E]">
                <AcademicProIcon size={22} />
                <span>PRO</span>
              </span>
            ) : (
              <span className="relative z-10 inline-flex items-center gap-2 num-tabular">
                <span className="inline-flex items-center gap-0.5 text-[12.5px] font-extrabold text-slate-700 leading-none">
                  <TicketIcon variant="silver" size={26} />
                  <span>{ticketWallet.silverTotal}</span>
                </span>
                <span className="w-px h-3.5 bg-slate-200/90" aria-hidden="true" />
                <span className="inline-flex items-center gap-0.5 text-[12.5px] font-extrabold text-[#B45309] leading-none">
                  <TicketIcon variant="gold" size={26} />
                  <span>{ticketWallet.goldenTickets}</span>
                </span>
              </span>
            )}
          </button>
        ) : (
          <div className="w-[36px] shrink-0" aria-hidden="true" />
        )}
      </div>
    </header>
  );
}
