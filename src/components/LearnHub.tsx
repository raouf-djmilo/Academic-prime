import React, { useState } from 'react';
import { Check, Lock, Star, Volume2, X } from 'lucide-react';
import { SkillId, UnitModule, UserProgressState } from '../types/ielts';
import { haptics, speakText } from '../services/tgServerless';
import { useTelegramBackButton } from '../lib/telegramNative';
import {
  Book25DIcon,
  Chest25DIcon,
  GuidebookIcon,
  Headphones25DIcon,
  Mic25DIcon,
  PenNib25DIcon,
} from './TactileIcons';

interface LearnHubProps {
  units: UnitModule[];
  selectedUnitId: string;
  onSelectUnit: (unitId: string) => void;
  user: UserProgressState;
  onStartSkill: (unit: UnitModule, skill: SkillId) => void;
  onStartCheckpoint: (unit: UnitModule) => void;
  onSaveToSrs: (entry: UnitModule['guidebookVocab'][number]) => void;
}

const SKILL_META: Record<
  SkillId,
  {
    title: string;
    subtitle: string;
    bg: string;
    lip: string;
    trackTint: string;
    softBorder: string;
    softLip: string;
    activeCardBg: string;
    icon: React.ComponentType<{ className?: string; muted?: boolean }>;
  }
> = {
  listening: {
    title: 'Listening Studio',
    subtitle: 'Audio & Distractors',
    bg: '#1CB0F6',
    lip: '#1899D6',
    trackTint: 'rgba(28, 176, 246, 0.18)',
    softBorder: 'rgba(28, 176, 246, 0.55)',
    softLip: 'rgba(24, 153, 214, 0.55)',
    activeCardBg: '#F0FAFF',
    icon: Headphones25DIcon,
  },
  reading: {
    title: 'Reading Lab',
    subtitle: 'TFNG & Scanning',
    bg: '#58CC02',
    lip: '#46A302',
    trackTint: 'rgba(88, 204, 2, 0.18)',
    softBorder: 'rgba(88, 204, 2, 0.55)',
    softLip: 'rgba(70, 163, 2, 0.55)',
    activeCardBg: '#F4FCEE',
    icon: Book25DIcon,
  },
  writing: {
    title: 'Writing Clinic',
    subtitle: 'Band 8 Cohesion',
    bg: '#CE82FF',
    lip: '#A55EEA',
    trackTint: 'rgba(206, 130, 255, 0.18)',
    softBorder: 'rgba(206, 130, 255, 0.55)',
    softLip: 'rgba(165, 94, 234, 0.55)',
    activeCardBg: '#FAF3FF',
    icon: PenNib25DIcon,
  },
  speaking: {
    title: 'Speaking Arena',
    subtitle: 'Fluency & Pacing',
    bg: '#FF5C8D',
    lip: '#D9386A',
    trackTint: 'rgba(255, 92, 141, 0.18)',
    softBorder: 'rgba(255, 92, 141, 0.55)',
    softLip: 'rgba(217, 56, 106, 0.55)',
    activeCardBg: '#FFF4F7',
    icon: Mic25DIcon,
  },
};

const UNIT_BANNER_COLORS: Record<string, { bg: string; lip: string }> = {
  'unit-1': { bg: '#149FE8', lip: '#0F7DB8' },
  'unit-2': { bg: '#48B802', lip: '#388F00' },
  'unit-3': { bg: '#A55EEA', lip: '#7E3AF2' },
};

const SKILL_ORDER: SkillId[] = ['listening', 'reading', 'writing', 'speaking'];

export function LearnHub({
  units,
  selectedUnitId,
  onSelectUnit,
  user,
  onStartSkill,
  onStartCheckpoint,
  onSaveToSrs,
}: LearnHubProps) {
  const [guidebookOpen, setGuidebookOpen] = useState(false);
  const [chestShake, setChestShake] = useState(false);
  const [lockedHint, setLockedHint] = useState(false);

  useTelegramBackButton(guidebookOpen, () => setGuidebookOpen(false));

  const activeUnit = units.find((u) => u.id === selectedUnitId) || units[0];
  const bannerColors = UNIT_BANNER_COLORS[activeUnit.id] || {
    bg: activeUnit.themeColor,
    lip: activeUnit.themeLip,
  };

  const unitProgress = user.completedSkillsByUnit[activeUnit.id] || {
    listening: 0,
    reading: 0,
    writing: 0,
    speaking: 0,
  };

  const completedCount = SKILL_ORDER.filter((s) => (unitProgress[s] || 0) >= 100).length;
  const unitPct = Math.round((completedCount / 4) * 100);
  const allSkillsComplete = completedCount === 4;
  const checkpointDone = Boolean(user.completedCheckpoints[activeUnit.id]);
  const unitXp =
    SKILL_ORDER.reduce((sum, s) => sum + ((unitProgress[s] || 0) >= 100 ? 35 : (unitProgress[s] || 0) > 0 ? 15 : 0), 0) +
    (checkpointDone ? 60 : 0);

  // Recommend first incomplete skill
  const recommendedSkill = SKILL_ORDER.find((s) => (unitProgress[s] || 0) < 100) || null;

  // Exact SVG Progress Ring Geometry: 56x56 container, cx=28 cy=28 r=25 strokeWidth=3.5
  const ringRadius = 25;
  const circumference = 2 * Math.PI * ringRadius;

  const handleChestClick = () => {
    if (!allSkillsComplete && !checkpointDone) {
      haptics.error();
      setChestShake(true);
      setLockedHint(true);
      window.setTimeout(() => setChestShake(false), 380);
      window.setTimeout(() => setLockedHint(false), 2400);
      return;
    }
    haptics.tap('light');
    onStartCheckpoint(activeUnit);
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-3.5 pb-nav-safe space-y-3.5">
      {/* ZONE 2A — Compact Unit Switcher Strip (Synced to Unit Banner Color) */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
        {units.map((unit) => {
          const isSelected = unit.id === activeUnit.id;
          const unitDone = Boolean(user.completedCheckpoints[unit.id]);
          const pillPalette = UNIT_BANNER_COLORS[unit.id] || {
            bg: unit.themeColor,
            lip: unit.themeLip,
          };
          return (
            <button
              key={unit.id}
              type="button"
              onClick={() => {
                haptics.tap('light');
                haptics.select();
                onSelectUnit(unit.id);
              }}
              className={`btn-3d px-3.5 py-2 rounded-2xl text-xs sm:text-sm font-black whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                isSelected ? 'text-white' : 'bg-white text-[#3C3C3C] border-2 border-[#E5E5E5]'
              }`}
              style={{
                backgroundColor: isSelected ? pillPalette.bg : '#FFFFFF',
                ['--lip-color' as string]: isSelected ? pillPalette.lip : '#D4D4D4',
                ['--lip-height' as string]: '3px',
              }}
            >
              <span>Unit {unit.number}</span>
              <span className="text-[11px] opacity-85 num-tabular">· {unit.targetBandValue.toFixed(1)}</span>
              {unitDone && <Check className="w-3.5 h-3.5 stroke-[3]" />}
            </button>
          );
        })}
      </div>

      {/* ZONE 2B — Integrated Mission Hero Banner (with embedded Unit Progress strip) */}
      <section
        className="btn-3d rounded-[20px] text-white overflow-hidden"
        style={{
          backgroundColor: bannerColors.bg,
          ['--lip-color' as string]: bannerColors.lip,
          ['--lip-height' as string]: '5px',
        }}
      >
        <div className="flex items-stretch justify-between">
          <div className="p-4 space-y-1 min-w-0">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-white/85">
              UNIT {activeUnit.number} • TARGET BAND {activeUnit.targetBandValue.toFixed(1)}
            </p>
            <h1 className="text-[20px] font-black leading-tight text-white text-balance">
              {activeUnit.title}
            </h1>
            <p className="text-[13px] font-bold text-white/95 leading-snug">
              {activeUnit.subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              setGuidebookOpen(true);
            }}
            className="px-4 bg-black/12 hover:bg-black/20 active:bg-black/25 border-l-[1.5px] border-white/28 flex flex-col items-center justify-center gap-1 shrink-0 transition-colors"
            aria-label="Open unit guidebook and key vocabulary"
          >
            <GuidebookIcon className="w-6 h-6" />
            <span className="text-[11px] font-black uppercase tracking-wider whitespace-nowrap">
              GUIDE
            </span>
          </button>
        </div>

        {/* Bottom Integrated Progress Strip INSIDE the Hero Banner */}
        <div className="px-4 py-2.5 bg-black/15 border-t border-white/15 flex items-center gap-3">
          <span className="text-[11px] font-black text-white/90 uppercase tracking-wider whitespace-nowrap">
            Unit Progress
          </span>
          <div className="flex-1 h-2.5 rounded-full bg-black/22 overflow-hidden">
            {unitPct > 0 && (
              <div
                className="h-full rounded-full bg-[#FFC800] transition-all duration-300"
                style={{ width: `${unitPct}%` }}
              />
            )}
          </div>
          <span className="text-xs font-black text-white whitespace-nowrap num-tabular">
            {completedCount} / 4 Skills • {unitXp} XP
          </span>
        </div>
      </section>

      {/* ZONE 3 — Smart 2x2 Skill Grid (Strict 3-State Visual Hierarchy & Exact 56x56 SVG Ring Math) */}
      <section aria-label="4-Skill IELTS Modules" className="grid grid-cols-2 gap-3">
        {SKILL_ORDER.map((skillId) => {
          const meta = SKILL_META[skillId];
          const Icon = meta.icon;
          const pct = unitProgress[skillId] || 0;
          const isMastered = pct >= 100;
          const isNext = recommendedSkill === skillId;

          const dashOffset = circumference - (pct / 100) * circumference;

          return (
            <button
              key={skillId}
              type="button"
              onClick={() => {
                haptics.tap('light');
                onStartSkill(activeUnit, skillId);
              }}
              className="card-3d card-3d-interactive relative rounded-[20px] p-3.5 text-left flex flex-col justify-between min-h-[136px] transition-colors"
              style={{
                backgroundColor: isNext ? meta.activeCardBg : '#FFFFFF',
                borderColor: isNext
                  ? meta.bg
                  : isMastered
                  ? meta.softBorder
                  : '#E5E5E5',
                borderBottomWidth: isNext ? '5px' : '4px',
                ['--lip-color' as string]: isNext
                  ? meta.lip
                  : isMastered
                  ? meta.softLip
                  : '#D4D4D4',
              }}
            >
              {/* Top Row: Exact 56x56 SVG Progress Ring + 42x42 Centered Disc + State Badge */}
              <div className="flex items-start justify-between gap-2 w-full">
                <div className="w-[56px] h-[56px] relative flex items-center justify-center shrink-0">
                  <svg
                    viewBox="0 0 56 56"
                    width="56"
                    height="56"
                    className="block -rotate-90"
                    aria-hidden="true"
                  >
                    <circle
                      cx="28"
                      cy="28"
                      r={ringRadius}
                      strokeWidth="3.5"
                      stroke={meta.trackTint}
                      fill="none"
                    />
                    {pct > 0 && (
                      <circle
                        cx="28"
                        cy="28"
                        r={ringRadius}
                        strokeWidth="3.5"
                        stroke={meta.bg}
                        fill="none"
                        strokeLinecap="round"
                        strokeDasharray={circumference}
                        strokeDashoffset={dashOffset}
                      />
                    )}
                  </svg>
                  <div
                    className="absolute w-[42px] h-[42px] rounded-full flex items-center justify-center"
                    style={{ backgroundColor: meta.bg }}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                </div>

                {isNext ? (
                  <span
                    className="cta-pulse px-2.5 py-1 rounded-full text-white text-[10px] font-black tracking-wider uppercase whitespace-nowrap shrink-0"
                    style={{ backgroundColor: meta.lip }}
                  >
                    START
                  </span>
                ) : isMastered ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FFF6D6] border border-[#F0D06B] text-[#D99600] text-[10px] font-black whitespace-nowrap shrink-0">
                    <Star className="w-3 h-3 fill-[#FFC800] text-[#D99600]" />
                    Done
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-[#F7F7F7] border border-[#E5E5E5] text-[#777777] text-[10px] font-extrabold whitespace-nowrap shrink-0 num-tabular">
                    {pct}% · Open
                  </span>
                )}
              </div>

              {/* Bottom Row: Compact Title + Subtitle */}
              <div className="mt-2.5 space-y-0.5">
                <h2 className="text-[15px] sm:text-base font-black text-[#3C3C3C] leading-tight">
                  {meta.title}
                </h2>
                <p className="text-xs font-bold text-[#777777] leading-tight">{meta.subtitle}</p>
              </div>
            </button>
          );
        })}
      </section>

      {/* ZONE 4 — Honest Band Checkpoint Chest (Locked with Lock Icon vs Radiant Gold Claim) */}
      <section>
        <button
          type="button"
          onClick={handleChestClick}
          className={`card-3d w-full rounded-[20px] px-4 py-3.5 flex items-center justify-between gap-3 text-left ${
            allSkillsComplete || checkpointDone ? 'card-3d-interactive spring-pop' : ''
          } ${chestShake ? 'shake-error' : ''}`}
          style={{
            backgroundColor: checkpointDone
              ? '#FFF9DB'
              : allSkillsComplete
              ? '#FFC800'
              : '#F7F7F7',
            borderColor: allSkillsComplete || checkpointDone ? '#E5A400' : '#E5E5E5',
            borderBottomWidth: allSkillsComplete || checkpointDone ? '5px' : '4px',
            ['--lip-color' as string]:
              allSkillsComplete || checkpointDone ? '#E5A400' : '#D4D4D4',
          }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <Chest25DIcon
              unlocked={allSkillsComplete || checkpointDone}
              className="w-12 h-12 shrink-0"
            />
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-[15px] sm:text-base font-black text-[#3C3C3C]">
                  Band {activeUnit.targetBandValue.toFixed(1)} Mini-Mock
                </h3>
                <span
                  className="px-2 py-0.5 rounded-full text-[10px] font-black num-tabular whitespace-nowrap"
                  style={{
                    backgroundColor: allSkillsComplete || checkpointDone ? '#FFF6D6' : '#E5E5E5',
                    color: allSkillsComplete || checkpointDone ? '#8C5A00' : '#777777',
                  }}
                >
                  {checkpointDone ? 'Cleared' : `${completedCount} / 4 Skills`}
                </span>
              </div>
              <p className="text-xs font-bold text-[#777777]">
                {lockedHint
                  ? `Complete all 4 skills first (${completedCount}/4 done)`
                  : allSkillsComplete
                  ? 'Unlocked! Claim your Band upgrade test'
                  : 'Complete all 4 skills in this unit to unlock'}
              </p>
            </div>
          </div>

          {allSkillsComplete || checkpointDone ? (
            <span className="px-3 py-1.5 rounded-xl bg-white text-[#8C5A00] text-[11px] font-black uppercase tracking-wide whitespace-nowrap shrink-0">
              {checkpointDone ? 'REPLAY' : 'CLAIM & START'}
            </span>
          ) : (
            <div className="w-9 h-9 rounded-xl bg-[#EAEAEA] text-[#9E9E9E] flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4 stroke-[2.5]" />
            </div>
          )}
        </button>
      </section>

      {/* Guidebook Modal Sheet: Band 7-8 AWL Vocabulary, Common Exam Distractors & Connectors */}
      {guidebookOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="spring-pop w-full sm:max-w-xl max-h-[88vh] bg-white rounded-t-3xl sm:rounded-3xl border-2 border-[#E5E5E5] flex flex-col overflow-hidden pb-safe">
            <div
              className="p-4 sm:p-5 text-white flex items-center justify-between"
              style={{ backgroundColor: bannerColors.bg }}
            >
              <div>
                <p className="eyebrow-track text-white/90">UNIT {activeUnit.number} GUIDEBOOK</p>
                <h2 className="text-lg font-black">{activeUnit.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  haptics.tap('light');
                  setGuidebookOpen(false);
                }}
                className="w-10 h-10 rounded-xl bg-black/15 hover:bg-black/25 flex items-center justify-center"
                aria-label="Close guidebook"
              >
                <X className="w-5 h-5 stroke-[3]" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              {/* Grammar */}
              <div className="rounded-2xl bg-[#F7F7F7] border-2 border-[#E5E5E5] p-4 space-y-1.5">
                <p className="eyebrow-track text-[#1899D6]">Grammar & Structure</p>
                <h3 className="text-base font-black text-[#3C3C3C]">{activeUnit.guidebookGrammarTitle}</h3>
                <p className="text-sm font-bold text-[#555555] leading-relaxed">
                  {activeUnit.guidebookGrammarRule}
                </p>
              </div>

              {/* Common Exam Distractors */}
              <div className="rounded-2xl bg-[#FFF9DB] border-2 border-[#FFC800] p-4 space-y-2">
                <p className="eyebrow-track text-[#B97800]">Common IELTS Exam Distractors</p>
                <ul className="space-y-1.5">
                  {activeUnit.guidebookDistractors.map((tip) => (
                    <li key={tip} className="text-xs font-bold text-[#3C3C3C] leading-relaxed">
                      • {tip}
                    </li>
                  ))}
                </ul>
              </div>

              {/* Speaking & Writing Connectors */}
              <div className="space-y-2">
                <p className="eyebrow-track text-[#A55EEA]">Useful Speaking & Writing Connectors</p>
                <div className="flex flex-wrap gap-2">
                  {activeUnit.guidebookConnectors.map((conn) => (
                    <span
                      key={conn}
                      className="px-3 py-1 rounded-xl bg-[#FAF3FF] border border-[#DFB3FF] text-xs font-black text-[#7E3AF2]"
                    >
                      {conn}
                    </span>
                  ))}
                </div>
              </div>

              {/* Key Academic Word List (AWL) with RTL Arabic & + SRS Toggle */}
              <div className="space-y-3">
                <p className="eyebrow-track text-[#777777]">Band 7–8 Key Vocabulary (AWL)</p>
                {activeUnit.guidebookVocab.map((item) => {
                  const isSaved = user.srsCards.some(
                    (c) => c.word.toLowerCase() === item.word.toLowerCase()
                  );
                  return (
                    <div
                      key={item.word}
                      className="rounded-2xl border-2 border-[#E5E5E5] p-3.5 space-y-2 bg-white cv-auto"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-baseline gap-2 flex-wrap">
                          <span className="text-base font-black text-[#3C3C3C]">{item.word}</span>
                          <span className="text-xs font-bold text-[#777777]">{item.ipa}</span>
                          <span className="text-xs font-extrabold text-[#1899D6]">{item.bandLevel}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              haptics.tap('light');
                              if (!isSaved) {
                                haptics.success();
                                onSaveToSrs(item);
                              }
                            }}
                            className={`h-9 px-2.5 rounded-xl text-[11px] font-black whitespace-nowrap border transition-colors ${
                              isSaved
                                ? 'bg-[#E6FBE0] border-[#58CC02] text-[#46A302]'
                                : 'bg-[#F7F7F7] border-[#E5E5E5] hover:border-[#1CB0F6] text-[#3C3C3C]'
                            }`}
                          >
                            {isSaved ? '✓ Saved' : '+ SRS'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              haptics.tap('light');
                              speakText(`${item.word}. ${item.example}`, 'en-GB');
                            }}
                            className="w-9 h-9 rounded-xl bg-[#DDF4FF] text-[#1899D6] flex items-center justify-center shrink-0 active:scale-95"
                            aria-label={`Pronounce ${item.word}`}
                          >
                            <Volume2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      <p className="text-xs font-bold text-[#555555]">{item.meaningEn}</p>
                      <p
                        dir="rtl"
                        className="text-xs font-bold text-[#1899D6] font-arabic text-right bg-[#F3F8FF] rounded-lg px-2.5 py-1.5"
                      >
                        {item.meaningAr}
                      </p>
                      <p className="text-xs font-semibold text-[#777777]">
                        Collocation: <span className="text-[#3C3C3C] font-extrabold">{item.collocation}</span>
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
