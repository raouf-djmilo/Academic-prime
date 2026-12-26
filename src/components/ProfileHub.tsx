// Rebuilt Honest Profile Hub (Revision 18A) — 3 Clean Notion-style Tactile 2.5D Blocks:
// 1) Identity & Account (Real Telegram identity, copyable TG ID, sync status, Member since)
// 2) Progress & Analytics (Curriculum location, 4-skill calibration matrix, collapsible BandRadar)
// 3) Parameters & Data (Real synced meta.prefs, Sync Now, Export JSON w/ iOS fallback, Reset Progress)
// Zero fluff, zero fake Baseline boost, zero fake FAQ bot chat, zero Soon cards, zero emojis.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
} from 'lucide-react';
import type { SkillId, UnitModule, UserProgressState } from '../types/ielts';
import { haptics, isTelegramServerlessLive } from '../services/tgServerless';
import {
  UserPrefs,
  computeDaysUntilExam,
  getBandCalibrationStatus,
  readUserPrefs,
} from '../lib/userPrefs';
import { getWeakestTrap } from '../lib/trapAnalytics';
import { getWeakestReadingTrap } from '../lib/readingAnalytics';
import { getWeakestWritingTrap } from '../lib/writingGrader';
import { getWeakestSpeakingTrap } from '../lib/speakingAcousticEngine';
import { BandRadar } from './BandRadar';
import { ProfileSettingsStudio } from './ProfileSettingsStudio';

interface ProfileHubProps {
  user: UserProgressState;
  units: UnitModule[];
  selectedUnitId: string;
  coins?: number;
  arcadeXp?: number;
  autoExpandRadar?: boolean;
  onRadarAutoExpanded?: () => void;
  onCoinsChange?: (nextCoins: number) => void;
  onUpdateSettings?: (patch: Partial<UserProgressState>) => void;
  onUpdatePrefs?: (patch: Partial<Omit<UserPrefs, 'updatedAt'>>) => void;
  onSyncNow: () => Promise<boolean>;
  onResetProgress: () => Promise<boolean>;
  onPracticeListeningTrap?: (unitId: string) => void;
  onPracticeReadingTrap?: (unitId: string) => void;
  onPracticeWritingTrap?: (unitId: string) => void;
  onPracticeSpeakingTrap?: (unitId: string) => void;
}

const APP_VERSION_LABEL = 'Rev 29';

function formatRelativeSync(ts?: number): string {
  if (!ts || ts <= 0) return 'Pending';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ago`;
}

function formatMemberSince(ts?: number): string {
  if (!ts || ts <= 0) return 'Active member';
  try {
    return new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric' }).format(new Date(ts));
  } catch {
    return 'Active member';
  }
}

export function ProfileHub({
  user,
  units,
  selectedUnitId,
  coins,
  arcadeXp,
  autoExpandRadar = false,
  onRadarAutoExpanded,
  onCoinsChange,
  onSyncNow,
  onResetProgress,
  onPracticeListeningTrap,
  onPracticeReadingTrap,
  onPracticeWritingTrap,
  onPracticeSpeakingTrap,
}: ProfileHubProps) {
  const [avatarBroken, setAvatarBroken] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [profileTab, setProfileTab] = useState<'overview' | 'settings'>('overview');
  const [radarOpen, setRadarOpen] = useState(autoExpandRadar);
  const radarSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setAvatarBroken(false);
  }, [user.photoUrl]);

  useEffect(() => {
    if (autoExpandRadar) {
      setProfileTab('overview');
      setRadarOpen(true);
      window.setTimeout(() => {
        radarSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        onRadarAutoExpanded?.();
      }, 90);
    }
  }, [autoExpandRadar, onRadarAutoExpanded]);

  const prefs = useMemo(() => readUserPrefs(user.meta), [user.meta]);
  const bandStatus = useMemo(() => getBandCalibrationStatus(user), [user]);
  const daysUntilExam = useMemo(() => computeDaysUntilExam(prefs.examDate), [prefs.examDate]);

  const isCloudSynced = user.syncSource === 'tgcloud' || isTelegramServerlessLive();
  const showPhoto = Boolean(user.photoUrl && !avatarBroken);

  const currentUnit = units.find((u) => u.id === selectedUnitId) || units[0];
  const unitsPassed = useMemo(
    () =>
      units.filter((u) => {
        const m = user.completedSkillsByUnit[u.id];
        if (!m) return false;
        return (
          (m.listening || 0) >= 60 &&
          (m.reading || 0) >= 60 &&
          (m.writing || 0) >= 60 &&
          (m.speaking || 0) >= 60
        );
      }).length,
    [units, user.completedSkillsByUnit]
  );
  const checkpointsDone = Object.values(user.completedCheckpoints || {}).filter(Boolean).length;
  const dueVocabCount = user.srsCards.filter((c) => c.dueAt <= Date.now()).length;

  const weakestL = getWeakestTrap(user.meta);
  const weakestR = getWeakestReadingTrap(user.meta);
  const weakestW = getWeakestWritingTrap(user.meta);
  const weakestS = getWeakestSpeakingTrap(user.meta);

  const skillRows: {
    id: SkillId;
    label: string;
    color: string;
    band: number;
    focusLabel?: string;
    attempts?: number;
    onPractice?: () => void;
  }[] = [
    {
      id: 'listening',
      label: 'Listening',
      color: '#0284C7',
      band: user.skillBands.listening,
      focusLabel: weakestL?.label,
      attempts: weakestL?.attempts,
      onPractice: weakestL && onPracticeListeningTrap ? () => onPracticeListeningTrap(weakestL.recommendedUnitId) : undefined,
    },
    {
      id: 'reading',
      label: 'Reading',
      color: '#059669',
      band: user.skillBands.reading,
      focusLabel: weakestR?.label,
      attempts: weakestR?.attempts,
      onPractice: weakestR && onPracticeReadingTrap ? () => onPracticeReadingTrap(weakestR.recommendedUnitId) : undefined,
    },
    {
      id: 'writing',
      label: 'Writing',
      color: '#7E22CE',
      band: user.skillBands.writing,
      focusLabel: weakestW?.label,
      attempts: weakestW?.attempts,
      onPractice: weakestW && onPracticeWritingTrap ? () => onPracticeWritingTrap(weakestW.recommendedUnitId) : undefined,
    },
    {
      id: 'speaking',
      label: 'Speaking',
      color: '#BE185D',
      band: user.skillBands.speaking,
      focusLabel: weakestS?.label,
      attempts: weakestS?.attempts,
      onPractice: weakestS && onPracticeSpeakingTrap ? () => onPracticeSpeakingTrap(weakestS.recommendedUnitId) : undefined,
    },
  ];

  const handleCopyTgId = async () => {
    haptics.tap('light');
    try {
      await navigator.clipboard.writeText(user.telegramUserId);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1600);
    } catch {
      setCopiedId(false);
    }
  };

  const buildExportJson = () =>
    JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        appVersion: APP_VERSION_LABEL,
        telegramUserId: user.telegramUserId,
        displayName: user.displayName,
        username: user.username || null,
        targetBand: user.targetBand,
        dailyXpGoal: user.dailyXpGoal ?? 20,
        xp: user.xp,
        streakDays: user.streakDays,
        longestStreak: user.longestStreak ?? 0,
        currentBand: user.currentBand,
        skillBands: user.skillBands,
        completedSkillsByUnit: user.completedSkillsByUnit,
        completedCheckpoints: user.completedCheckpoints,
        srsCards: user.srsCards,
        meta: user.meta || {},
      },
      null,
      2
    );

  const handleExportDownload = async () => {
    haptics.tap('light');
    const json = buildExportJson();
    const filename = `premium-academic-${user.telegramUserId}.json`;

    try {
      const file = new File([json], filename, { type: 'application/json' });
      const nav = navigator as Navigator & {
        canShare?: (d: { files?: File[] }) => boolean;
      };
      if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
        await nav.share({ files: [file], title: 'Premium Academic Export' });
        return;
      }
    } catch {
      // Fall through to anchor download / clipboard fallback
    }

    try {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      await handleCopyExportJson();
    }
  };

  const handleCopyExportJson = async () => {
    haptics.tap('light');
    try {
      await navigator.clipboard.writeText(buildExportJson());
    } catch {
      // ignore clipboard errors on restricted WebViews
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-3.5 pb-nav-safe space-y-3.5">
      {/* ================= PINNED COMPACT IDENTITY CARD (2 TIGHT ROWS) ================= */}
      <section
        className="tactile-25d rounded-3xl bg-white px-4 py-3 space-y-2"
        style={{ ['--lip-color' as string]: '#CBD5E1' }}
      >
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-full bg-[#E0F2FE] border border-[#7DD3FC] flex items-center justify-center overflow-hidden shrink-0">
            {showPhoto ? (
              <img
                src={user.photoUrl}
                alt={user.displayName}
                className="w-full h-full object-cover"
                onError={() => setAvatarBroken(true)}
              />
            ) : (
              <span className="text-base font-black text-[#0284C7]">
                {(user.displayName || 'L').slice(0, 1).toUpperCase()}
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-base sm:text-lg font-black text-[#0F172A] truncate leading-tight">
                {user.displayName}
              </h1>
              {user.username && (
                <span className="text-[11.5px] font-extrabold text-[#0284C7]">@{user.username}</span>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 flex-wrap mt-1 text-[10.5px] font-bold text-[#64748B]">
              <button
                type="button"
                onClick={handleCopyTgId}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[10px] font-extrabold text-[#475569] num-tabular"
              >
                <span>TG {user.telegramUserId}</span>
                {copiedId ? (
                  <Check className="w-2.5 h-2.5 text-[#16A34A]" />
                ) : (
                  <Copy className="w-2.5 h-2.5 text-[#64748B]" />
                )}
              </button>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${isCloudSynced ? 'bg-[#16A34A]' : 'bg-[#F59E0B]'}`}
                />
                <span>
                  {isCloudSynced ? `Synced · ${formatRelativeSync(user.lastSyncedAt)}` : 'Offline'}
                </span>
                <span>·</span>
                <span>{formatMemberSince(user.createdAt)}</span>
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* ================= LIQUID GLASS 2-TAB SWITCHER (OVERVIEW | SETTINGS) ================= */}
      <div
        role="tablist"
        aria-label="Profile sections"
        className="liquid-glass-bar w-full grid grid-cols-2 p-1"
        style={{ ['--active-idx' as string]: profileTab === 'overview' ? 0 : 1 }}
      >
        <div
          aria-hidden="true"
          className="liquid-glass-lens pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/2)] z-[1]"
          style={{ transform: 'translateX(calc(var(--active-idx) * 100%))' }}
        />
        {(
          [
            { id: 'overview', label: 'Overview' },
            { id: 'settings', label: 'Settings' },
          ] as const
        ).map((tab) => {
          const active = profileTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                haptics.select();
                setProfileTab(tab.id);
              }}
              className={`relative z-10 h-8 rounded-full text-xs flex items-center justify-center liquid-glass-press-subtle ${
                active ? 'font-extrabold text-[#0F172A]' : 'font-bold text-[#64748B]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* ================= TAB 1: OVERVIEW (PROGRESS & ANALYTICS) ================= */}
      {profileTab === 'overview' && (
      <section
        ref={radarSectionRef}
        className="tactile-25d rounded-3xl bg-white p-4 sm:p-5 space-y-4"
        style={{ ['--lip-color' as string]: '#CBD5E1' }}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <p className="eyebrow-track text-[#0284C7]">PROGRESS &amp; ANALYTICS</p>
            <h2 className="text-base font-black text-[#0F172A]">
              Unit {currentUnit?.number || 1} / {units.length} · {currentUnit?.title}
            </h2>
          </div>
          {daysUntilExam !== null && (
            <span className="px-2.5 py-1 rounded-full bg-[#F0F9FF] border border-[#BAE6FD] text-[11px] font-black text-[#0284C7] num-tabular">
              {daysUntilExam > 0 ? `${daysUntilExam} days left` : 'Exam day'}
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
          {[
            { label: 'Est. Band', value: bandStatus.label },
            { label: 'Units Passed', value: `${unitsPassed}/${units.length}` },
            { label: 'Total XP', value: String(user.xp) },
            { label: 'Streak', value: `${user.streakDays}/${Math.max(user.streakDays, user.longestStreak || 0)}` },
            { label: 'Vocab', value: `${user.srsCards.length} (${dueVocabCount})` },
            { label: 'Mocks', value: `${checkpointsDone}/${units.length}` },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] px-2 py-2"
            >
              <p className="text-[9.5px] font-extrabold uppercase tracking-wider text-[#64748B]">
                {stat.label}
              </p>
              <p className="text-xs sm:text-sm font-black text-[#0F172A] num-tabular mt-0.5 truncate">
                {stat.value}
              </p>
            </div>
          ))}
        </div>

        {/* 4-Skill Calibration & Focus Matrix */}
        <div className="space-y-2">
          {skillRows.map((row) => (
            <div
              key={row.id}
              className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2.5 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-black text-[#0F172A]">{row.label}</span>
                  <span
                    className="text-[11px] font-black num-tabular"
                    style={{ color: row.band > 0 ? row.color : '#64748B' }}
                  >
                    {row.band > 0 && bandStatus.calibrated
                      ? `~${row.band.toFixed(1)}`
                      : row.band > 0
                      ? 'Calibrating'
                      : 'Not started'}
                  </span>
                </div>
                <p className="text-[11px] font-semibold text-[#64748B] truncate">
                  {row.focusLabel
                    ? `Focus: ${row.focusLabel} (${row.attempts || 0} tracked)`
                    : 'Complete lessons to log focus traps'}
                </p>
              </div>
              {row.onPractice && (
                <button
                  type="button"
                  onClick={() => {
                    haptics.tap('light');
                    row.onPractice?.();
                  }}
                  className="h-7 px-2.5 rounded-lg bg-white border border-[#CBD5E1] text-[11px] font-black text-[#0F172A] inline-flex items-center gap-1 shrink-0"
                >
                  <span>Drill</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
        </div>

        {/* Collapsible Full Band Radar */}
        <div className="pt-1 border-t border-[#F1F5F9]">
          <button
            type="button"
            onClick={() => {
              haptics.select();
              setRadarOpen((o) => !o);
            }}
            className="w-full py-2 flex items-center justify-between text-xs font-black text-[#0284C7]"
          >
            <span>{radarOpen ? 'Hide Band Radar & History' : 'Expand Band Radar & History'}</span>
            {radarOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {radarOpen && (
            <div className="pt-2">
              <BandRadar
                embedded
                user={user}
                onPracticeListeningTrap={onPracticeListeningTrap}
                onPracticeReadingTrap={onPracticeReadingTrap}
                onPracticeWritingTrap={onPracticeWritingTrap}
                onPracticeSpeakingTrap={onPracticeSpeakingTrap}
              />
            </div>
          )}
        </div>
      </section>
      )}

      {/* ================= TAB 2: SETTINGS (CONTROL & CARD STUDIO · REV 29) ================= */}
      {profileTab === 'settings' && (
        <ProfileSettingsStudio
          user={user}
          coins={coins}
          arcadeXp={arcadeXp}
          appVersionLabel={APP_VERSION_LABEL}
          onCoinsChange={onCoinsChange}
          onSyncNow={onSyncNow}
          onExportDownload={handleExportDownload}
          onCopyExportJson={handleCopyExportJson}
          onResetProgress={onResetProgress}
        />
      )}
    </div>
  );
}
