import React, { useEffect, useState } from 'react';
import { UserProgressState } from '../types/ielts';
import { Bolt25DIcon, Flame25DIcon, TargetFlagIcon } from './TactileIcons';
import { haptics } from '../services/tgServerless';

interface TopHudProps {
  user: UserProgressState;
  onOpenBandRadar: () => void;
  onOpenProfile: () => void;
}

const TRACK_CODES: Record<UserProgressState['targetTrack'], string> = {
  'en-ielts': 'EN',
  'fr-tcf': 'FR',
  'es-dele': 'ES',
};

export function TopHud({ user, onOpenBandRadar, onOpenProfile }: TopHudProps) {
  const [scrolled, setScrolled] = useState(false);
  const [avatarBroken, setAvatarBroken] = useState(false);

  useEffect(() => {
    setAvatarBroken(false);
  }, [user.photoUrl]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const showPhoto = Boolean(user.photoUrl && !avatarBroken);

  return (
    <header
      className={`sticky top-0 z-30 bg-white pt-safe transition-shadow duration-150 ${
        scrolled ? 'shadow-[0_3px_10px_rgba(0,0,0,0.06)] border-b border-[#ECECEC]' : 'border-b border-[#EFEFEF]'
      }`}
    >
      <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between gap-2">
        {/* Left: Compact Circular Avatar (34px) + Flag Pill (34px) */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              onOpenProfile();
            }}
            className="w-[34px] h-[34px] rounded-full bg-[#DDF4FF] border-2 border-[#84D8FF] flex items-center justify-center text-base overflow-hidden active:scale-95 transition-transform"
            aria-label="Open learner profile"
          >
            {showPhoto ? (
              <img
                src={user.photoUrl}
                alt={user.displayName}
                className="w-full h-full object-cover"
                onError={() => setAvatarBroken(true)}
              />
            ) : (
              <span>{user.avatarEmoji}</span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              onOpenProfile();
            }}
            className="h-[34px] px-2.5 rounded-full bg-[#F7F7F7] border border-[#E5E5E5] hover:border-[#1CB0F6] flex items-center gap-1.5 transition-colors"
            title="Switch learning track"
          >
            <TargetFlagIcon track={user.targetTrack} className="w-[18px] h-[13px] rounded-[3px]" />
            <span className="text-[11px] font-black text-[#3C3C3C] leading-none">
              {TRACK_CODES[user.targetTrack]}
            </span>
          </button>
        </div>

        {/* Center: Interactive BAND 5.5 Tactile Pill (34px) */}
        <button
          type="button"
          onClick={() => {
            haptics.tap('light');
            onOpenBandRadar();
          }}
          className="h-[34px] px-3 rounded-full bg-[#F3F8FF] border-2 border-[#B8E3FF] hover:border-[#1CB0F6] flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors active:scale-95"
          title={`Target Band: ${user.targetBand.toFixed(1)}`}
        >
          <span className="text-[10px] font-black text-[#1899D6] uppercase tracking-wider leading-none">
            Band
          </span>
          <span className="text-sm font-black text-[#1899D6] num-tabular leading-none">
            {user.currentBand.toFixed(1)}
          </span>
        </button>

        {/* Right: Uniform 34px Stat Pills (Streak + Credits) */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div
            className="h-[34px] px-2.5 rounded-full bg-[#FFF7E6] border border-[#FFE0A3] flex items-center gap-1 whitespace-nowrap shrink-0"
            title="Daily study streak"
          >
            <Flame25DIcon className="w-4 h-4 shrink-0" />
            <span className="text-xs font-black text-[#E58A00] num-tabular leading-none">
              {user.streakDays}
            </span>
          </div>

          <div
            className="h-[34px] px-2.5 rounded-full bg-[#FFF0F5] border border-[#FFC2D6] flex items-center gap-1 whitespace-nowrap shrink-0"
            title="Peer Practice Credits"
          >
            <Bolt25DIcon className="w-4 h-4 shrink-0" />
            <span className="text-xs font-black text-[#D9386A] num-tabular leading-none">
              {user.energyBolts}
            </span>
          </div>
        </div>
      </div>
    </header>
  );
}
