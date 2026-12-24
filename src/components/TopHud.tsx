import React, { useEffect, useState } from 'react';
import { StreakFlameState, UserProgressState } from '../types/ielts';
import { StreakFlame3D } from './StreakFlame3D';
import { haptics } from '../services/tgServerless';
import { getBandCalibrationStatus } from '../lib/userPrefs';

interface TopHudProps {
  user: UserProgressState;
  flameState: StreakFlameState;
  justIgnited: boolean;
  onOpenBandRadar: () => void;
  onOpenProfile: () => void;
  onOpenStreak: () => void;
}

export function TopHud({
  user,
  flameState,
  justIgnited,
  onOpenBandRadar,
  onOpenProfile,
  onOpenStreak,
}: TopHudProps) {
  const [avatarBroken, setAvatarBroken] = useState(false);

  useEffect(() => {
    setAvatarBroken(false);
  }, [user.photoUrl]);

  const showPhoto = Boolean(user.photoUrl && !avatarBroken);
  const bandStatus = getBandCalibrationStatus(user);

  const visualFlameState: StreakFlameState =
    flameState === 'extinguished' && user.streakDays >= 1 ? 'pending' : flameState;

  const streakGlassExtra =
    visualFlameState === 'lit'
      ? 'streak-glass-lit text-[#C2410C]'
      : visualFlameState === 'at_risk'
      ? 'streak-glass-at-risk text-[#B45309]'
      : visualFlameState === 'pending'
      ? 'streak-glass-pending text-[#92400E]'
      : 'text-[#64748B]';

  return (
    <header className="sticky top-0 z-30 pt-safe pb-1.5 top-hud-fade pointer-events-none">
      <div className="max-w-5xl mx-auto px-4 h-[54px] flex items-center justify-between gap-2">
        {/* Left: Avatar Glass Bubble (Clean — no EN/Coming Soon dropdown) */}
        <div className="flex items-center gap-2 shrink-0 pointer-events-auto">
          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              onOpenProfile();
            }}
            className="liquid-glass-bar liquid-glass-circle liquid-glass-press w-[38px] h-[38px] p-[2px] flex items-center justify-center overflow-hidden"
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
                <span className="text-[13px] font-black text-[#0284C7] leading-none">
                  {(user.displayName || 'L').slice(0, 1).toUpperCase()}
                </span>
              )}
            </span>
          </button>
        </div>

        {/* Center: Honest BAND Glass Pill (Calibrating or ~X.X -> opens Profile Progress & Radar) */}
        <button
          type="button"
          onClick={() => {
            haptics.tap('light');
            onOpenBandRadar();
          }}
          className="liquid-glass-bar liquid-glass-press pointer-events-auto h-[38px] px-4 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          title={`Target Band: ${user.targetBand.toFixed(1)}`}
        >
          <span className="relative z-10 flex items-center gap-1.5">
            <span className="text-[10px] font-black text-[#0284C7] uppercase tracking-wider leading-none">
              Band
            </span>
            <span
              className={`font-black num-tabular leading-none ${
                bandStatus.calibrated ? 'text-[13.5px] text-[#0284C7]' : 'text-[11.5px] text-[#475569]'
              }`}
            >
              {bandStatus.label}
            </span>
          </span>
        </button>

        {/* Right: Floating 3D Streak Glass Bubble */}
        <button
          type="button"
          onClick={() => {
            haptics.tap('light');
            onOpenStreak();
          }}
          className={`liquid-glass-bar liquid-glass-press pointer-events-auto h-[38px] px-3 flex items-center gap-1.5 whitespace-nowrap shrink-0 ${streakGlassExtra}`}
          title="Daily study streak & reminders"
          aria-label={`Daily streak ${user.streakDays} days`}
        >
          <span className="relative z-10 flex items-center gap-1.5">
            <StreakFlame3D state={visualFlameState} size={20} justIgnited={justIgnited} />
            <span className="text-[13px] font-black num-tabular leading-none">
              {user.streakDays}
            </span>
          </span>
        </button>
      </div>
    </header>
  );
}
