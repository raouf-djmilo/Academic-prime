import React, { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { StreakFlameState, UserProgressState } from '../types/ielts';
import { TargetFlagIcon } from './TactileIcons';
import { StreakFlame3D } from './StreakFlame3D';
import { haptics, isDemoPreviewEnabled } from '../services/tgServerless';

interface TopHudProps {
  user: UserProgressState;
  flameState: StreakFlameState;
  justIgnited: boolean;
  onOpenBandRadar: () => void;
  onOpenProfile: () => void;
  onOpenStreak: () => void;
}

const UPCOMING_TRACKS = [
  { id: 'fr', code: 'FR', label: 'TCF French' },
  { id: 'es', code: 'ES', label: 'DELE Spanish' },
  { id: 'de', code: 'DE', label: 'Goethe German' },
];

export function TopHud({
  user,
  flameState,
  justIgnited,
  onOpenBandRadar,
  onOpenProfile,
  onOpenStreak,
}: TopHudProps) {
  const [avatarBroken, setAvatarBroken] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  const langRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setAvatarBroken(false);
  }, [user.photoUrl]);

  useEffect(() => {
    if (!langOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (langRef.current && !langRef.current.contains(e.target as Node)) {
        setLangOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [langOpen]);

  const showPhoto = Boolean(user.photoUrl && !avatarBroken);

  // Guard BAND badge strictly against stale/unearned scores when 0 skills are completed
  const completedSkillsCount = Object.values(user.completedSkillsByUnit || {}).reduce(
    (sum, unitMap) =>
      sum +
      Object.values(unitMap || {}).filter((val) => Number(val || 0) >= 100).length,
    0
  );
  const demoMode = isDemoPreviewEnabled();
  const hasRealBand =
    (completedSkillsCount > 0 || demoMode) &&
    user.currentBand !== null &&
    user.currentBand > 0;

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
    <header className="sticky top-0 z-30 pt-safe top-hud-fade pointer-events-none">
      <div className="max-w-5xl mx-auto px-4 h-[54px] flex items-center justify-between gap-2">
        {/* Left Cluster: Avatar Glass Bubble + Guarded Language Flag Capsule */}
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

          <div ref={langRef} className="relative">
            <button
              type="button"
              onClick={() => {
                haptics.tap('light');
                setLangOpen((open) => !open);
              }}
              aria-expanded={langOpen}
              aria-haspopup="menu"
              className="liquid-glass-bar liquid-glass-press h-[38px] px-3 flex items-center gap-1.5"
              title="Active curriculum track"
              aria-label="Learning track EN IELTS Academic"
            >
              <span className="relative z-10 flex items-center gap-1.5">
                <TargetFlagIcon track="en-ielts" className="w-[18px] h-[13px] rounded-[3px]" />
                <span className="text-[11.5px] font-extrabold text-[#1E293B] leading-none tracking-tight">
                  EN
                </span>
              </span>
            </button>

            {langOpen && (
              <div
                role="menu"
                className="spring-pop absolute left-0 top-[46px] w-56 rounded-2xl bg-white/96 backdrop-blur-xl border border-slate-200/90 shadow-[0_14px_34px_rgba(15,23,42,0.14)] p-2 z-50 space-y-1"
              >
                <div className="px-2.5 pt-1 pb-1.5 text-[10px] font-extrabold uppercase tracking-[0.08em] text-slate-400">
                  Curriculum Track
                </div>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    haptics.select();
                    setLangOpen(false);
                  }}
                  className="w-full px-2.5 py-2 rounded-xl bg-[#F0F9FF] border border-[#BAE6FD] flex items-center justify-between gap-2 text-left"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <TargetFlagIcon track="en-ielts" className="w-[18px] h-[13px] rounded-[3px] shrink-0" />
                    <span className="min-w-0">
                      <span className="block text-xs font-black text-[#0F172A] leading-tight">
                        EN
                      </span>
                      <span className="block text-[10.5px] font-semibold text-[#0284C7] leading-tight truncate">
                        IELTS Academic
                      </span>
                    </span>
                  </span>
                  <Check className="w-3.5 h-3.5 text-[#0284C7] shrink-0" strokeWidth={3} />
                </button>

                {UPCOMING_TRACKS.map((track) => (
                  <div
                    key={track.id}
                    aria-disabled="true"
                    className="w-full px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 opacity-60 cursor-not-allowed select-none"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="w-[18px] h-[13px] rounded-[3px] bg-slate-200 text-[8.5px] font-black text-slate-600 flex items-center justify-center shrink-0">
                        {track.code}
                      </span>
                      <span className="text-xs font-bold text-slate-500 truncate">
                        {track.label}
                      </span>
                    </span>
                    <span className="px-1.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[9.5px] font-extrabold text-slate-500 whitespace-nowrap shrink-0">
                      Coming Soon
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Center: Floating BAND Glass Pill */}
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
            <span className="text-[13.5px] font-black text-[#0284C7] num-tabular leading-none">
              {hasRealBand ? user.currentBand!.toFixed(1) : '—'}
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
