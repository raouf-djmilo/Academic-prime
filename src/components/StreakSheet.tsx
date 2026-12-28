import React from 'react';
import { Bell, BellOff, Check, Snowflake, X } from 'lucide-react';
import { StreakFlameState, UserProgressState } from '../types/ielts';
import { haptics } from '../services/tgServerless';
import { useTelegramBackButton } from '../lib/telegramNative';
import {
  buildWeekStrip,
  getTodayXpForUser,
  isStreakProtectedByFreeze,
  sanitizeTimeZone,
} from '../lib/streakClient';
import { STREAK_FRONT_ASSETS, getStreakTier } from './icons/StreakFlameIcon';

interface StreakSheetProps {
  open: boolean;
  user: UserProgressState;
  flameState: StreakFlameState;
  justIgnited: boolean;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<UserProgressState>) => void;
}

const XP_GOALS = [10, 20, 40, 60];
const REMINDER_HOURS = [
  { hour: 9, label: '09:00' },
  { hour: 13, label: '13:00' },
  { hour: 19, label: '19:00' },
  { hour: 21, label: '21:00' },
];

export function StreakSheet({
  open,
  user,
  flameState,
  justIgnited,
  onClose,
  onUpdateSettings,
}: StreakSheetProps) {
  useTelegramBackButton(open, onClose);

  if (!open) return null;

  const streakDays = Math.max(0, Number(user.streakDays || 0));
  const longestStreak = Math.max(streakDays, Number(user.longestStreak || 0));
  const isFrozenActive = isStreakProtectedByFreeze(user);
  const streakTier = getStreakTier(streakDays, isFrozenActive);
  const freezes = Math.max(0, Math.min(2, user.streakFreezes ?? 1));
  const dailyGoal = Math.max(10, Number(user.dailyXpGoal || 20));
  const todayXp = getTodayXpForUser(user);
  const goalPct = Math.min(100, Math.round((todayXp / dailyGoal) * 100));
  const reminderEnabled = user.reminderEnabled !== false;
  const reminderHour = Number.isFinite(user.reminderHour) ? Number(user.reminderHour) : 19;
  const isMuted = Boolean(user.mutedUntilTs && user.mutedUntilTs > Date.now());
  const timezone = sanitizeTimeZone(user.timezone);
  const weekDays = buildWeekStrip(user);

  const statusHeadline =
    flameState === 'lit'
      ? 'Lit today'
      : flameState === 'at_risk'
      ? 'Keep it alive before midnight'
      : flameState === 'pending'
      ? 'Complete today to extend your streak'
      : 'Start a 1-day streak';

  const statusTone =
    flameState === 'lit'
      ? 'text-[#C2410C]'
      : flameState === 'at_risk'
      ? 'text-[#B45309]'
      : flameState === 'pending'
      ? 'text-[#92400E]'
      : 'text-[#64748B]';

  const heroBackdrop = '#FFFFFF';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Streak and Daily Progress"
    >
      <div
        className="spring-pop w-full sm:max-w-md max-h-[90vh] bg-[#F2F4F8] rounded-t-3xl sm:rounded-3xl border-2 border-[#E2E8F0] flex flex-col overflow-hidden pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Hero Header */}
        <div
          className="relative px-5 pt-2.5 pb-4 border-b border-[#E5E9F0] flex flex-col items-center text-center"
          style={{ background: heroBackdrop }}
        >
          <div className="w-10 h-1 rounded-full bg-slate-300/80 mb-1.5" aria-hidden="true" />

          <div className="absolute top-[14px] right-[16px] z-20">
            <button
              type="button"
              onClick={() => {
                haptics.tap('light');
                onClose();
              }}
              aria-label="Close streak details"
              className="liquid-glass-bar liquid-glass-circle liquid-glass-press w-[34px] h-[34px] text-[#334155] flex items-center justify-center"
            >
              <X className="relative z-10 w-4 h-4" strokeWidth={2.5} />
            </button>
          </div>

          <div className="flex items-center justify-center">
            <img
              src={STREAK_FRONT_ASSETS[streakTier.id]}
              alt={`${streakTier.label} streak medallion`}
              width={138}
              height={138}
              decoding="async"
              draggable={false}
              data-streak-tier={streakTier.id}
              className={`object-contain select-none pointer-events-none ${
                justIgnited ? 'scale-105 transition-transform' : ''
              }`}
              style={{
                width: 138,
                height: 138,
                filter: 'drop-shadow(0 6px 12px rgba(15, 23, 42, 0.12))',
              }}
            />
          </div>

          <h2 className="mt-1 text-2xl font-black text-[#0F172A] num-tabular leading-tight">
            {streakDays} day streak
          </h2>
          <span
            className={`mt-1 px-2.5 py-0.5 rounded-full border text-[10.5px] font-extrabold ${streakTier.badgeBgClass} ${streakTier.badgeBorderClass} ${streakTier.textColorClass}`}
          >
            {streakTier.label}
          </span>
          <p className={`mt-1 text-xs font-extrabold ${statusTone}`}>
            {statusHeadline}
          </p>
          {longestStreak > 0 && (
            <p className="mt-0.5 text-[11px] font-bold text-[#64748B] num-tabular">
              Best: {longestStreak} day{longestStreak === 1 ? '' : 's'}
            </p>
          )}
        </div>

        {/* Scrollable Content */}
        <div className="p-4 overflow-y-auto space-y-3">
          {/* 7-Day Week Strip */}
          <div className="card-3d rounded-2xl bg-white p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-[#64748B]">
                This Week
              </span>
              <span className="text-[11px] font-bold text-[#94A3B8]">{timezone}</span>
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {weekDays.map((day) => (
                <div key={day.dateStr} className="flex flex-col items-center gap-1">
                  <span
                    className={`text-[10.5px] font-extrabold ${
                      day.isToday ? 'text-[#0F172A]' : 'text-[#94A3B8]'
                    }`}
                  >
                    {day.label}
                  </span>
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center border ${
                      day.status === 'lit'
                        ? 'bg-[#F97316] border-[#EA580C] text-white'
                        : day.status === 'frozen'
                        ? 'bg-[#E0F2FE] border-[#38BDF8] text-[#0284C7]'
                        : day.status === 'pending_today'
                        ? 'bg-[#F8FAFC] border-2 border-[#334155] border-dashed text-[#334155]'
                        : day.status === 'missed'
                        ? 'bg-[#F1F5F9] border-[#E2E8F0] text-[#CBD5E1]'
                        : 'bg-[#F8FAFC] border-[#E2E8F0] text-transparent'
                    }`}
                  >
                    {day.status === 'lit' && <Check className="w-4 h-4 stroke-[3]" />}
                    {day.status === 'frozen' && <Snowflake className="w-3.5 h-3.5 stroke-[2.2]" />}
                    {day.status === 'pending_today' && (
                      <span className="w-2 h-2 rounded-full bg-[#334155]" />
                    )}
                    {day.status === 'missed' && (
                      <span className="w-1.5 h-1.5 rounded-full bg-[#CBD5E1]" />
                    )}
                  </div>
                  <span
                    className={`text-[9px] font-extrabold tracking-tight leading-none h-2.5 ${
                      day.isToday ? 'text-[#0F172A]' : 'text-transparent select-none'
                    }`}
                    aria-hidden={!day.isToday}
                  >
                    Today
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Today's Daily XP Goal */}
          <div className="card-3d rounded-2xl bg-white p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-[#64748B]">
                Today&apos;s XP Goal
              </span>
              <span className="text-xs font-black text-[#0F172A] num-tabular">
                {todayXp} / {dailyGoal} XP
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-[#E2E8F0] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${goalPct}%`,
                  background:
                    flameState === 'lit'
                      ? 'linear-gradient(90deg, #F97316 0%, #FACC15 100%)'
                      : '#1CB0F6',
                }}
              />
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {XP_GOALS.map((goal) => {
                const active = dailyGoal === goal;
                return (
                  <button
                    key={goal}
                    type="button"
                    onClick={() => {
                      haptics.select();
                      onUpdateSettings({ dailyXpGoal: goal });
                    }}
                    className={`h-8 rounded-full text-[11px] font-black num-tabular border transition-colors ${
                      active
                        ? 'bg-[#0F172A] border-[#0F172A] text-white'
                        : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#475569] hover:border-[#CBD5E1]'
                    }`}
                  >
                    {goal} XP
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] font-semibold text-[#64748B]">
              Complete 1 lesson or hit your daily XP goal.
            </p>
          </div>

          {/* Streak Freeze Status */}
          <div className="card-3d rounded-2xl bg-white px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={STREAK_FRONT_ASSETS.frozen}
                alt="Streak Freeze"
                width={44}
                height={44}
                decoding="async"
                draggable={false}
                className="shrink-0 object-contain select-none pointer-events-none"
                style={{
                  width: 44,
                  height: 44,
                  filter: 'drop-shadow(0 2px 5px rgba(15, 23, 42, 0.12))',
                }}
              />
              <div className="min-w-0">
                <p className="text-xs font-black text-[#0F172A]">Streak Freeze</p>
                <p className="text-[11px] font-semibold text-[#64748B]">
                  Earn +1 every 7-day streak
                </p>
              </div>
            </div>
            <span className="text-xs font-extrabold text-[#334155] bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 py-1 rounded-full num-tabular shrink-0">
              {freezes} / 2
            </span>
          </div>

          {/* Bot Reminder Settings */}
          <div className="card-3d rounded-2xl bg-white p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 border ${
                    reminderEnabled && !isMuted
                      ? 'bg-[#F0F9FF] border-[#BAE6FD] text-[#0284C7]'
                      : 'bg-[#F1F5F9] border-[#E2E8F0] text-[#64748B]'
                  }`}
                >
                  {reminderEnabled && !isMuted ? (
                    <Bell className="w-4 h-4 stroke-[2.2]" />
                  ) : (
                    <BellOff className="w-4 h-4 stroke-[2.2]" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-black text-[#0F172A]">Daily Bot Reminders</p>
                  <p className="text-[11px] font-semibold text-[#64748B]">
                    {isMuted
                      ? 'Temporarily snoozed'
                      : reminderEnabled
                      ? 'Skipped automatically once you study'
                      : 'Paused until turned back on'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={reminderEnabled && !isMuted}
                aria-label="Toggle daily bot reminders"
                onClick={() => {
                  haptics.select();
                  const next = !(reminderEnabled && !isMuted);
                  onUpdateSettings({
                    reminderEnabled: next,
                    mutedUntilTs: 0,
                  });
                }}
                className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                  reminderEnabled && !isMuted ? 'bg-[#0F172A]' : 'bg-[#CBD5E1]'
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform duration-200 ${
                    reminderEnabled && !isMuted ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div
              className={`grid transition-[grid-template-rows,opacity] duration-250 ease-out ${
                reminderEnabled && !isMuted
                  ? 'grid-rows-[1fr] opacity-100'
                  : 'grid-rows-[0fr] opacity-0 pointer-events-none'
              }`}
              aria-hidden={!(reminderEnabled && !isMuted)}
            >
              <div className="overflow-hidden">
                <div className="grid grid-cols-4 gap-1.5 pt-3">
                  {REMINDER_HOURS.map((slot) => {
                    const selected = reminderHour === slot.hour;
                    return (
                      <button
                        key={slot.hour}
                        type="button"
                        tabIndex={reminderEnabled && !isMuted ? 0 : -1}
                        onClick={() => {
                          haptics.select();
                          onUpdateSettings({ reminderHour: slot.hour });
                        }}
                        className={`h-8 rounded-full text-[11px] font-extrabold num-tabular border transition-colors ${
                          selected
                            ? 'bg-[#DDF4FF] border-[#38BDF8] text-[#0284C7]'
                            : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#64748B] hover:border-[#CBD5E1]'
                        }`}
                      >
                        {slot.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
