import React, { useEffect, useState } from 'react';
import { Crown, Ticket } from 'lucide-react';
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
      ? 'text-[#C2410C]'
      : visualFlameState === 'at_risk'
      ? 'text-[#B45309]'
      : visualFlameState === 'pending'
      ? 'text-[#92400E]'
      : 'text-[#64748B]';

  return (
    <header className="sticky top-0 z-30 pt-safe pb-1 top-hud-fade pointer-events-none">
      <div className="max-w-5xl mx-auto px-3.5 h-[52px] flex items-center justify-between gap-2">
        {/* Left: Avatar + Compact Band Pill */}
        <div className="flex items-center gap-1.5 shrink-0 pointer-events-auto min-w-0">
          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              onOpenProfile();
            }}
            className="liquid-glass-bar liquid-glass-circle liquid-glass-press w-[36px] h-[36px] p-[2px] flex items-center justify-center overflow-hidden shrink-0"
            aria-label="Open learner profile"
          >
            <span className="relative z-10 w-full h-full rounded-full overflow-hidden border border-white/90 bg-[#E8F3FC] flex items-center justify-center">
              {showPhoto ? (
                <img
                  src={user.photoUrl}
                  alt={user.displayName}
                  className="w-full h-full object-cover"
                  onError={() => setAvatarBroken(true)}
                />
              ) : (
                <span className="text-[12px] font-black text-[#0284C7] leading-none">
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
            className="liquid-glass-bar liquid-glass-press h-[36px] px-2 flex items-center gap-1 whitespace-nowrap shrink-0"
            title={`Target Band: ${user.targetBand.toFixed(1)}`}
          >
            <span className="relative z-10 flex items-center gap-1">
              <span className="text-[9px] font-black text-[#0284C7] uppercase tracking-wider leading-none">
                Band
              </span>
              <span
                className={`font-black num-tabular leading-none ${
                  bandStatus.calibrated ? 'text-[11.5px] text-[#0284C7]' : 'text-[10px] text-[#475569]'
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
              className="liquid-glass-bar liquid-glass-press h-[36px] px-2 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              title="Arena Tickets & Shop"
              aria-label="Open Arena Tickets"
            >
              {ticketWallet.isPro ? (
                <span className="relative z-10 inline-flex items-center gap-1 text-[11px] font-black text-[#B45309]">
                  <Crown className="w-3.5 h-3.5 text-[#D97706]" strokeWidth={2.3} />
                  <span>PRO</span>
                </span>
              ) : (
                <span className="relative z-10 inline-flex items-center gap-1.5 num-tabular">
                  <span className="inline-flex items-center gap-0.5 text-[11px] font-black text-[#334155]">
                    <Ticket className="w-3.5 h-3.5 text-[#64748B]" strokeWidth={2.2} />
                    <span>{ticketWallet.silverTotal}</span>
                  </span>
                  <span className="w-px h-3 bg-slate-900/10" aria-hidden="true" />
                  <span className="inline-flex items-center gap-0.5 text-[11px] font-black text-[#B45309]">
                    <Crown className="w-3.5 h-3.5 text-[#D97706]" strokeWidth={2.2} />
                    <span>{ticketWallet.goldenTickets}</span>
                  </span>
                </span>
              )}
            </button>
          )}
        </div>

        {/* Right: Unified 3D Glass Stats Pill [ Coin3D | XpBolt3D | Streak3D ] */}
        <div
          className="liquid-glass-bar pointer-events-auto h-[36px] px-2.5 flex items-center gap-2 shrink-0"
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
            <Coin3DIcon size={17} />
            <span className="text-[12px] font-black text-[#0F172A] num-tabular leading-none">
              {coins}
            </span>
          </button>

          <span className="relative z-10 w-px h-3.5 bg-slate-900/10 shrink-0" aria-hidden="true" />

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
            <XpBolt3DIcon size={17} />
            <span className="text-[12px] font-black text-[#0284C7] num-tabular leading-none">
              {arcadeXp}
            </span>
          </button>

          <span className="relative z-10 w-px h-3.5 bg-slate-900/10 shrink-0" aria-hidden="true" />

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
            <StreakFlame3DIcon state={visualFlameState} size={17} justIgnited={justIgnited} />
            <span className="text-[12px] font-black num-tabular leading-none">
              {user.streakDays}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
