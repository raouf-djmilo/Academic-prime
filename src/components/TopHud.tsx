import React, { useEffect, useState } from 'react';
import { Crown } from 'lucide-react';
import { StreakFlameState, UserProgressState } from '../types/ielts';
import { Coin3DIcon, StreakFlame3DIcon, XpBolt3DIcon } from './GameHudIcons';
import { TicketIcon } from './icons/TicketIcon';
import { haptics } from '../services/tgServerless';
import type { TicketWalletSnapshot } from '../services/ticketClient';

interface TopHudProps {
  user: UserProgressState;
  flameState: StreakFlameState;
  justIgnited: boolean;
  coins?: number;
  arcadeXp?: number;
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
  arcadeXp = 0,
  ticketWallet,
  onOpenProfile,
  onOpenStreak,
  onOpenArena,
  onOpenTicketShop,
}: TopHudProps) {
  const [avatarBroken, setAvatarBroken] = useState(false);

  useEffect(() => {
    setAvatarBroken(false);
  }, [user.photoUrl]);

  const showPhoto = Boolean(user.photoUrl && !avatarBroken);

  const visualFlameState: StreakFlameState =
    flameState === 'extinguished' && user.streakDays >= 1 ? 'pending' : flameState;

  const streakTextClass =
    visualFlameState === 'lit'
      ? 'text-[#D97706]'
      : visualFlameState === 'at_risk'
      ? 'text-[#B45309]'
      : visualFlameState === 'pending'
      ? 'text-[#92400E]'
      : 'text-slate-500';

  return (
    <header className="sticky top-0 z-30 pt-safe pb-1 top-hud-fade pointer-events-none">
      <div className="max-w-5xl mx-auto px-3 h-[50px] flex items-center justify-between gap-2 w-full">
        {/* 1. Left: Clean Avatar */}
        <button
          type="button"
          onClick={() => {
            haptics.tap('light');
            onOpenProfile();
          }}
          className="pointer-events-auto w-[34px] h-[34px] rounded-full p-[1.5px] bg-white border border-slate-200 shadow-[0_2px_8px_rgba(15,23,42,0.06)] active:scale-95 transition-transform flex items-center justify-center overflow-hidden shrink-0"
          aria-label="Open learner profile"
        >
          <span className="w-full h-full rounded-full overflow-hidden bg-slate-100 flex items-center justify-center">
            {showPhoto ? (
              <img
                src={user.photoUrl}
                alt={user.displayName}
                className="w-full h-full object-cover"
                onError={() => setAvatarBroken(true)}
              />
            ) : (
              <span className="text-[12px] font-extrabold text-slate-700 leading-none">
                {(user.displayName || 'L').slice(0, 1).toUpperCase()}
              </span>
            )}
          </span>
        </button>

        {/* 2. Center: Open Duolingo-Style Stats directly on canvas (ZERO bubble/box) */}
        <div
          className="pointer-events-auto flex items-center justify-center gap-3.5 sm:gap-5 min-w-0"
          role="group"
          aria-label="Coins, Arcade XP, and daily study streak"
        >
          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              onOpenArena?.();
            }}
            className="flex items-center gap-1 whitespace-nowrap active:scale-95 transition-transform"
            title="Coins"
            aria-label={`${coins} Coins`}
          >
            <Coin3DIcon size={18} />
            <span className="text-[13px] font-extrabold text-[#0F172A] num-tabular leading-none">
              {coins}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              onOpenArena?.();
            }}
            className="flex items-center gap-1 whitespace-nowrap active:scale-95 transition-transform"
            title="Arcade XP"
            aria-label={`${arcadeXp} Arcade XP`}
          >
            <XpBolt3DIcon size={18} />
            <span className="text-[13px] font-extrabold text-[#0284C7] num-tabular leading-none">
              {arcadeXp}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              onOpenStreak();
            }}
            className={`flex items-center gap-1 whitespace-nowrap active:scale-95 transition-transform ${streakTextClass}`}
            title="Daily study streak & reminders"
            aria-label={`Daily streak ${user.streakDays} days`}
          >
            <StreakFlame3DIcon state={visualFlameState} size={18} justIgnited={justIgnited} />
            <span className="text-[13px] font-extrabold num-tabular leading-none">
              {user.streakDays}
            </span>
          </button>
        </div>

        {/* 3. Right: Single Exclusive Floating Glass Bubble for Tickets ONLY */}
        {ticketWallet && onOpenTicketShop ? (
          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              onOpenTicketShop();
            }}
            className="liquid-glass-bar liquid-glass-press pointer-events-auto h-[34px] px-2.5 flex items-center gap-2 whitespace-nowrap shrink-0"
            title="Arena Tickets & Shop"
            aria-label="Open Arena Tickets"
          >
            {ticketWallet.isPro ? (
              <span className="relative z-10 inline-flex items-center gap-1 text-[11.5px] font-extrabold text-[#B45309]">
                <Crown className="w-3.5 h-3.5 text-[#D97706]" strokeWidth={1.9} />
                <span>PRO</span>
              </span>
            ) : (
              <span className="relative z-10 inline-flex items-center gap-2 num-tabular">
                <span className="inline-flex items-center gap-1 text-[12px] font-extrabold text-slate-700 leading-none">
                  <TicketIcon variant="silver" size={18} />
                  <span>{ticketWallet.silverTotal}</span>
                </span>
                <span className="w-px h-3.5 bg-slate-200/90" aria-hidden="true" />
                <span className="inline-flex items-center gap-1 text-[12px] font-extrabold text-[#B45309] leading-none">
                  <TicketIcon variant="gold" size={18} />
                  <span>{ticketWallet.goldenTickets}</span>
                </span>
              </span>
            )}
          </button>
        ) : (
          <div className="w-[34px] shrink-0" aria-hidden="true" />
        )}
      </div>
    </header>
  );
}
