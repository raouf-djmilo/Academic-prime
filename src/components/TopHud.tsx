import React, { useEffect, useState } from 'react';
import { Crown, Plus, Ticket } from 'lucide-react';
import { StreakFlameState, UserProgressState } from '../types/ielts';
import { Coin3DIcon, StreakFlame3DIcon, XpBolt3DIcon } from './GameHudIcons';
import { haptics } from '../services/tgServerless';
import { getBandCalibrationStatus } from '../lib/userPrefs';
import type { TicketWalletSnapshot } from '../services/ticketClient';

interface TopHudProps {
  user: UserProgressState;
  flameState: StreakFlameState;
  justIgnited: boolean;
  coins?: number;
  arcadeXp?: number;
  ticketWallet?: TicketWalletSnapshot;
  onOpenBandRadar: () => void;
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
  onOpenBandRadar,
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
  const bandStatus = getBandCalibrationStatus(user);

  const visualFlameState: StreakFlameState =
    flameState === 'extinguished' && user.streakDays >= 1 ? 'pending' : flameState;

  const streakTextClass =
    visualFlameState === 'lit'
      ? 'text-[#A16207]'
      : visualFlameState === 'at_risk'
      ? 'text-[#B45309]'
      : visualFlameState === 'pending'
      ? 'text-[#92400E]'
      : 'text-[#64748B]';

  return (
    <header className="sticky top-0 z-30 pt-safe pb-1 top-hud-fade pointer-events-none">
      <div className="max-w-5xl mx-auto px-3.5 h-[52px] flex items-center justify-between gap-2">
        {/* Left: Avatar + Compact Band Pill + Tickets Pill */}
        <div className="flex items-center gap-1.5 shrink-0 pointer-events-auto min-w-0">
          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              onOpenProfile();
            }}
            className="liquid-glass-bar liquid-glass-circle liquid-glass-press w-[36px] h-[36px] p-[2px] flex items-center justify-center overflow-hidden shrink-0 border border-slate-200/80"
            aria-label="Open learner profile"
          >
            <span className="relative z-10 w-full h-full rounded-full overflow-hidden border border-white/90 bg-slate-100 flex items-center justify-center">
              {showPhoto ? (
                <img
                  src={user.photoUrl}
                  alt={user.displayName}
                  className="w-full h-full object-cover"
                  onError={() => setAvatarBroken(true)}
                />
              ) : (
                <span className="text-[12px] font-bold text-slate-700 leading-none">
                  {(user.displayName || 'L').slice(0, 1).toUpperCase()}
                </span>
              )}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              onOpenBandRadar();
            }}
            className="liquid-glass-bar liquid-glass-press h-[36px] px-2.5 flex items-center gap-1 whitespace-nowrap shrink-0 border border-slate-200/80"
            title={`Target Band: ${user.targetBand.toFixed(1)}`}
          >
            <span className="relative z-10 flex items-center gap-1">
              <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wider leading-none">
                Band
              </span>
              <span
                className={`font-bold num-tabular leading-none ${
                  bandStatus.calibrated ? 'text-[11.5px] text-[#0F8B7D]' : 'text-[10.5px] text-slate-600'
                }`}
              >
                {bandStatus.label}
              </span>
            </span>
          </button>

          {ticketWallet && onOpenTicketShop && (
            <button
              type="button"
              onClick={() => {
                haptics.tap('light');
                onOpenTicketShop();
              }}
              className="liquid-glass-bar liquid-glass-press h-[36px] px-2.5 flex items-center gap-1.5 whitespace-nowrap shrink-0 border border-slate-200/80"
              title="Arena Tickets & Shop"
              aria-label="Open Arena Tickets"
            >
              {ticketWallet.isPro ? (
                <span className="relative z-10 inline-flex items-center gap-1 text-[11px] font-bold text-[#A16207]">
                  <Crown className="w-3.5 h-3.5 text-[#A16207]" strokeWidth={1.75} />
                  <span>PRO</span>
                </span>
              ) : (
                <span className="relative z-10 inline-flex items-center gap-1.5 num-tabular">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700">
                    <Ticket className="w-3.5 h-3.5 text-slate-500" strokeWidth={1.75} />
                    <span>{ticketWallet.silverTotal}</span>
                  </span>
                  <span className="w-px h-3 bg-slate-200" aria-hidden="true" />
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#A16207]">
                    <Crown className="w-3.5 h-3.5 text-[#A16207]" strokeWidth={1.75} />
                    <span>{ticketWallet.goldenTickets}</span>
                  </span>
                  <Plus className="w-3 h-3 text-slate-400" strokeWidth={1.75} aria-hidden="true" />
                </span>
              )}
            </button>
          )}
        </div>

        {/* Right: Unified Stats Pill [ Coins | XP | Streak ] */}
        <div
          className="liquid-glass-bar pointer-events-auto h-[36px] px-2.5 flex items-center gap-2 shrink-0 border border-slate-200/80"
          role="group"
          aria-label="Coins, Arcade XP, and daily study streak"
        >
          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              onOpenArena?.();
            }}
            className="relative z-10 flex items-center gap-1 whitespace-nowrap"
            title="Coins"
            aria-label={`${coins} Coins`}
          >
            <Coin3DIcon size={16} />
            <span className="text-[12px] font-bold text-slate-800 num-tabular leading-none">
              {coins}
            </span>
          </button>

          <span className="relative z-10 w-px h-3.5 bg-slate-200 shrink-0" aria-hidden="true" />

          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              onOpenArena?.();
            }}
            className="relative z-10 flex items-center gap-1 whitespace-nowrap"
            title="Arcade XP"
            aria-label={`${arcadeXp} Arcade XP`}
          >
            <XpBolt3DIcon size={16} />
            <span className="text-[12px] font-bold text-[#0F8B7D] num-tabular leading-none">
              {arcadeXp}
            </span>
          </button>

          <span className="relative z-10 w-px h-3.5 bg-slate-200 shrink-0" aria-hidden="true" />

          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              onOpenStreak();
            }}
            className={`relative z-10 flex items-center gap-1 whitespace-nowrap ${streakTextClass}`}
            title="Daily study streak & reminders"
            aria-label={`Daily streak ${user.streakDays} days`}
          >
            <StreakFlame3DIcon state={visualFlameState} size={16} justIgnited={justIgnited} />
            <span className="text-[12px] font-bold num-tabular leading-none">
              {user.streakDays}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
