import React, { useState } from 'react';
import { BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, Lock, Search, Volume2, X } from 'lucide-react';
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
    bg: string;
    lip: string;
    softBorder: string;
    softLip: string;
    activeCardBg: string;
    icon: React.ComponentType<{ className?: string; muted?: boolean }>;
  }
> = {
  listening: {
    title: 'Listening Studio',
    bg: '#1CB0F6',
    lip: '#1899D6',
    softBorder: 'rgba(28, 176, 246, 0.5)',
    softLip: 'rgba(24, 153, 214, 0.5)',
    activeCardBg: '#F0FAFF',
    icon: Headphones25DIcon,
  },
  reading: {
    title: 'Reading Lab',
    bg: '#58CC02',
    lip: '#46A302',
    softBorder: 'rgba(88, 204, 2, 0.5)',
    softLip: 'rgba(70, 163, 2, 0.5)',
    activeCardBg: '#F4FCEE',
    icon: Book25DIcon,
  },
  writing: {
    title: 'Writing Clinic',
    bg: '#CE82FF',
    lip: '#A55EEA',
    softBorder: 'rgba(206, 130, 255, 0.5)',
    softLip: 'rgba(165, 94, 234, 0.5)',
    activeCardBg: '#FAF3FF',
    icon: PenNib25DIcon,
  },
  speaking: {
    title: 'Speaking Arena',
    bg: '#FF5C8D',
    lip: '#D9386A',
    softBorder: 'rgba(255, 92, 141, 0.5)',
    softLip: 'rgba(217, 56, 106, 0.5)',
    activeCardBg: '#FFF4F7',
    icon: Mic25DIcon,
  },
};

const SKILL_ORDER: SkillId[] = ['listening', 'reading', 'writing', 'speaking'];

const COMPACT_CHIP_MAP: Record<string, string> = {
  'Price & Number Traps': 'Price Traps',
  'Yes / No / Not Given': 'YNNG',
  'Summary Completion': 'Summary Fill',
  'Sentence Completion': 'Sentence Fill',
  'Table Completion': 'Table Fill',
  'Note Completion': 'Note Fill',
  'Matching Headings': 'Match Headings',
  'Paragraph Matching': 'Match Paras',
  'Lecture Signposting': 'Signposting',
  'Lecture Synthesis': 'Synthesis',
  'Paraphrase Scanning': 'Paraphrasing',
  'Flowchart Steps': 'Flowcharts',
  'Self-Corrections': 'Corrections',
  'Adv / Disadv Essay': 'Adv / Disadv',
  'Problem & Solution': 'Problem / Sol',
  'Two-Part Essay': 'Two-Part',
  'Process Diagram': 'Process',
  'Balanced Hedging': 'Hedging',
  'Task 1 Intro': 'T1 Intro',
  'Task 1 Pie Chart': 'T1 Pie Chart',
  'Task 1 Map Changes': 'T1 Map Changes',
  'Task 1 Tables': 'T1 Tables',
  'Task 2 Discussion': 'T2 Discussion',
  'Part 1 Work & Routine': 'P1 Work & Routine',
  'Part 2 Study Memory': 'P2 Study Memory',
  'Part 2 Natural Place': 'P2 Nature Place',
  'Part 2 Book or Film': 'P2 Book / Film',
  'Part 2 Memorable Trip': 'P2 Trip',
};

function compactChipLabel(label: string): string {
  if (COMPACT_CHIP_MAP[label]) return COMPACT_CHIP_MAP[label];
  return label
    .replace(/^Part 1 /, 'P1 ')
    .replace(/^Part 2 /, 'P2 ')
    .replace(/^Part 3 /, 'P3 ');
}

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
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryFilter, setLibraryFilter] = useState<'all' | 'active' | 'done'>('all');
  const [libraryQuery, setLibraryQuery] = useState('');
  const [chestShake, setChestShake] = useState(false);
  const [lockedHint, setLockedHint] = useState(false);

  useTelegramBackButton(guidebookOpen, () => setGuidebookOpen(false));
  useTelegramBackButton(libraryOpen, () => setLibraryOpen(false));

  const activeIdx = Math.max(0, units.findIndex((u) => u.id === selectedUnitId));
  const activeUnit = units[activeIdx] || units[0];
  const bannerColors = {
    bg: activeUnit.themeColor,
    lip: activeUnit.themeLip,
  };

  const getUnitStats = (unitId: string) => {
    const map = user.completedSkillsByUnit[unitId] || {
      listening: 0,
      reading: 0,
      writing: 0,
      speaking: 0,
    };
    const done = SKILL_ORDER.filter((s) => (map[s] || 0) >= 100).length;
    const anyProgress = SKILL_ORDER.some((s) => (map[s] || 0) > 0);
    const cpDone = Boolean(user.completedCheckpoints[unitId]);
    const xp =
      SKILL_ORDER.reduce((sum, s) => sum + ((map[s] || 0) >= 100 ? 35 : (map[s] || 0) > 0 ? 15 : 0), 0) +
      (cpDone ? 60 : 0);
    return { map, done, anyProgress, cpDone, xp, pct: Math.round((done / 4) * 100) };
  };

  const activeStats = getUnitStats(activeUnit.id);
  const allSkillsComplete = activeStats.done === 4;
  const recommendedSkill = SKILL_ORDER.find((s) => (activeStats.map[s] || 0) < 100) || null;

  // Clean single-ring geometry (only rendered when 0 < pct < 100)
  const ringRadius = 26;
  const circumference = 2 * Math.PI * ringRadius;

  const filteredUnits = units.filter((u) => {
    const st = getUnitStats(u.id);
    if (libraryFilter === 'active' && !(st.anyProgress && st.done < 4)) return false;
    if (libraryFilter === 'done' && !(st.done === 4 || st.cpDone)) return false;
    const q = libraryQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      u.title.toLowerCase().includes(q) ||
      u.categoryLabel.toLowerCase().includes(q) ||
      u.examSkills.listening.toLowerCase().includes(q) ||
      u.examSkills.reading.toLowerCase().includes(q) ||
      u.examSkills.writing.toLowerCase().includes(q) ||
      u.examSkills.speaking.toLowerCase().includes(q) ||
      `unit ${u.number}`.includes(q)
    );
  });

  const getListeningMeta = (unit: UnitModule): string => {
    const rawPart = unit.listening?.partLabel || 'Part 1';
    const partCode = rawPart.replace(/^Part\s*/i, 'P');
    const mins = partCode === 'P4' ? 15 : partCode === 'P3' ? 14 : 12;
    return `${partCode} • ~${mins}m`;
  };

  const handleStepUnit = (delta: number) => {
    const nextIdx = (activeIdx + delta + units.length) % units.length;
    haptics.tap('light');
    haptics.select();
    onSelectUnit(units[nextIdx].id);
  };

  const handleChestClick = () => {
    if (!allSkillsComplete && !activeStats.cpDone) {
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
      {/* ZONE 2A — Optical Liquid Glass Unit Selector Bar (12+ Open Modular IELTS Units) */}
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => handleStepUnit(-1)}
          aria-label="Previous unit"
          className="liquid-glass-bar liquid-glass-circle liquid-glass-press w-[38px] h-[38px] text-[#334155] flex items-center justify-center shrink-0"
        >
          <ChevronLeft className="relative z-10 w-[18px] h-[18px]" strokeWidth={2.2} />
        </button>

        <button
          type="button"
          onClick={() => {
            haptics.tap('light');
            setLibraryOpen(true);
          }}
          className="liquid-glass-bar liquid-glass-press-subtle flex-1 h-[38px] px-4 flex items-center justify-between gap-2 min-w-0"
        >
          <span className="relative z-10 flex items-center gap-2 min-w-0">
            <BookOpen className="w-4 h-4 text-[#475569] shrink-0" strokeWidth={2} />
            <span className="text-xs sm:text-[13px] font-extrabold text-[#0F172A] whitespace-nowrap num-tabular">
              Unit {activeUnit.number} / {units.length}
            </span>
          </span>
          <span className="relative z-10 inline-flex items-center gap-1 text-[11px] font-extrabold text-[#334155] whitespace-nowrap shrink-0">
            Library
            <ChevronDown className="w-3.5 h-3.5" strokeWidth={2.4} />
          </span>
        </button>

        <button
          type="button"
          onClick={() => handleStepUnit(1)}
          aria-label="Next unit"
          className="liquid-glass-bar liquid-glass-circle liquid-glass-press w-[38px] h-[38px] text-[#334155] flex items-center justify-center shrink-0"
        >
          <ChevronRight className="relative z-10 w-[18px] h-[18px]" strokeWidth={2.2} />
        </button>
      </div>

      {/* ZONE 2B — Integrated Mission Hero Banner (NO Band Labels on Units) */}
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
            <p className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-white/90">
              UNIT {activeUnit.number} • {activeUnit.categoryLabel}
            </p>
            <h1 className="text-[20px] font-black leading-tight text-white text-balance">
              {activeUnit.title}
            </h1>
            <p className="text-[13px] font-bold text-white/95 leading-snug truncate">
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
            {activeStats.pct > 0 && (
              <div
                className="h-full rounded-full bg-[#FFC800] transition-all duration-300"
                style={{ width: `${activeStats.pct}%` }}
              />
            )}
          </div>
          <span className="text-xs font-black text-white whitespace-nowrap num-tabular">
            {activeStats.done} / 4 Skills • {activeStats.xp} XP
          </span>
        </div>
      </section>

      {/* ZONE 3 — Smart 2x2 Skill Grid (ZERO "circles inside circles" clutter!) */}
      <section aria-label="4-Skill IELTS Modules" className="grid grid-cols-2 gap-3">
        {SKILL_ORDER.map((skillId) => {
          const meta = SKILL_META[skillId];
          const Icon = meta.icon;
          const pct = Math.max(0, Math.min(100, Number(activeStats.map[skillId] || 0)));
          const isMastered = pct >= 100;
          const isInProgress = pct > 0 && pct < 100;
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
              className="card-3d card-3d-interactive relative rounded-[20px] p-3.5 text-left flex flex-col justify-between min-h-[138px] transition-colors"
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
              {/* Top Row: Clean 3-State Icon Geometry + Honest Badge */}
              <div className="flex items-start justify-between gap-2 w-full">
                {isInProgress ? (
                  /* State B: 1..99% -> Single thin outer SVG arc with 4px air gap */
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
                        strokeWidth="3"
                        stroke="#ECECEC"
                        fill="none"
                      />
                      <circle
                        cx="28"
                        cy="28"
                        r={ringRadius}
                        strokeWidth="3"
                        stroke={meta.bg}
                        fill="none"
                        strokeLinecap="round"
                        strokeDasharray={circumference}
                        strokeDashoffset={dashOffset}
                      />
                    </svg>
                    <div
                      className="absolute w-[40px] h-[40px] rounded-full flex items-center justify-center"
                      style={{ backgroundColor: meta.bg }}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                  </div>
                ) : (
                  /* State A (0%) & State C (100%) -> Clean solid disc, NO outer ring */
                  <div className="relative w-[44px] h-[44px] shrink-0">
                    <div
                      className="w-[44px] h-[44px] rounded-full flex items-center justify-center"
                      style={{ backgroundColor: meta.bg }}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    {isMastered && (
                      <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-[#FFC800] border-2 border-white flex items-center justify-center text-[#704600]">
                        <Check className="w-3 h-3 stroke-[3.5]" />
                      </span>
                    )}
                  </div>
                )}

                {isNext ? (
                  <span
                    className="cta-pulse px-2.5 py-1 rounded-full text-white text-[10px] font-black tracking-wider uppercase whitespace-nowrap shrink-0"
                    style={{ backgroundColor: meta.lip }}
                  >
                    START
                  </span>
                ) : isMastered ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#E6FBE0] border border-[#58CC02]/60 text-[#2F6F00] text-[10px] font-black whitespace-nowrap shrink-0">
                    <Check className="w-3 h-3 stroke-[3]" />
                    Done
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-[#F7F7F7] border border-[#E5E5E5] text-[#777777] text-[10px] font-extrabold whitespace-nowrap shrink-0 num-tabular">
                    {pct}%
                  </span>
                )}
              </div>

              {/* Bottom Row: Skill Title + Official IELTS Sub-Skill Technique */}
              <div className="mt-3 space-y-0.5">
                <h2 className="text-[15px] sm:text-base font-black text-[#3C3C3C] leading-tight">
                  {meta.title}
                </h2>
                <p className="text-xs font-bold text-[#777777] leading-tight">
                  {activeUnit.examSkills[skillId]}
                </p>
              </div>
            </button>
          );
        })}
      </section>

      {/* ZONE 4 — Honest Unit Checkpoint Chest (No Band Label) */}
      <section>
        <button
          type="button"
          onClick={handleChestClick}
          className={`card-3d w-full rounded-[20px] px-4 py-3.5 flex items-center justify-between gap-3 text-left ${
            allSkillsComplete || activeStats.cpDone ? 'card-3d-interactive spring-pop' : ''
          } ${chestShake ? 'shake-error' : ''}`}
          style={{
            backgroundColor: activeStats.cpDone
              ? '#FFF9DB'
              : allSkillsComplete
              ? '#FFC800'
              : '#F7F7F7',
            borderColor: allSkillsComplete || activeStats.cpDone ? '#E5A400' : '#E5E5E5',
            borderBottomWidth: allSkillsComplete || activeStats.cpDone ? '5px' : '4px',
            ['--lip-color' as string]:
              allSkillsComplete || activeStats.cpDone ? '#E5A400' : '#D4D4D4',
          }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <Chest25DIcon
              unlocked={allSkillsComplete || activeStats.cpDone}
              className="w-12 h-12 shrink-0"
            />
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-[15px] sm:text-base font-black text-[#3C3C3C]">
                  Unit Checkpoint Mock
                </h3>
                <span
                  className="px-2 py-0.5 rounded-full text-[10px] font-black num-tabular whitespace-nowrap"
                  style={{
                    backgroundColor: allSkillsComplete || activeStats.cpDone ? '#FFF6D6' : '#E5E5E5',
                    color: allSkillsComplete || activeStats.cpDone ? '#8C5A00' : '#777777',
                  }}
                >
                  {activeStats.cpDone ? 'Cleared' : `${activeStats.done} / 4 Skills`}
                </span>
              </div>
              <p className="text-xs font-bold text-[#777777]">
                {lockedHint
                  ? `Complete all 4 skills first (${activeStats.done}/4 done)`
                  : allSkillsComplete
                  ? 'Unlocked! Take this unit’s mixed-skill mock'
                  : 'Complete all 4 skills in this unit to unlock'}
              </p>
            </div>
          </div>

          {allSkillsComplete || activeStats.cpDone ? (
            <span className="px-3 py-1.5 rounded-xl bg-white text-[#8C5A00] text-[11px] font-black uppercase tracking-wide whitespace-nowrap shrink-0">
              {activeStats.cpDone ? 'REPLAY' : 'START MOCK'}
            </span>
          ) : (
            <div className="w-9 h-9 rounded-xl bg-[#EAEAEA] text-[#9E9E9E] flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4 stroke-[2.5]" />
            </div>
          )}
        </button>
      </section>

      {/* Unit Library Slide-Up Sheet (Calm Apple-Grade Liquid Glass Aesthetic) */}
      {libraryOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setLibraryOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Unit Library"
        >
          <div
            className="spring-pop w-full sm:max-w-xl max-h-[88vh] bg-[#F2F4F8] rounded-t-3xl sm:rounded-3xl border border-[#E2E8F0] flex flex-col overflow-hidden pb-safe"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Light Frosted Header */}
            <div className="relative px-4 pt-3 pb-3.5 bg-[#F7F9FC] border-b border-[#E5E9F0]">
              <div className="w-10 h-1 rounded-full bg-slate-300/80 mx-auto mb-2.5" aria-hidden="true" />
              <div className="pr-11">
                <h2 className="text-[19px] font-black text-[#0F172A] leading-tight">
                  Unit Library
                </h2>
                <p className="mt-0.5 text-xs font-semibold text-[#64748B]">
                  {units.length} open topics • Any order
                </p>
              </div>
              <div className="absolute top-[14px] right-[16px] z-20">
                <button
                  type="button"
                  onClick={() => {
                    haptics.tap('light');
                    setLibraryOpen(false);
                  }}
                  className="liquid-glass-bar liquid-glass-circle liquid-glass-press w-[34px] h-[34px] flex items-center justify-center text-[#334155]"
                  aria-label="Close unit library"
                >
                  <X className="relative z-10 w-4 h-4" strokeWidth={2.5} />
                </button>
              </div>
            </div>

            {/* Segmented Optical Liquid Glass Filter Pill + Slim Search Input */}
            <div className="px-4 py-3 border-b border-[#E5E9F0] bg-[#F7F9FC]/90 space-y-2.5">
              {(() => {
                const filterItems = [
                  { id: 'all', label: `All (${units.length})` },
                  { id: 'active', label: 'Active' },
                  { id: 'done', label: 'Done' },
                ] as const;
                const activeFilterIdx = Math.max(
                  0,
                  filterItems.findIndex((c) => c.id === libraryFilter)
                );
                return (
                  <div
                    role="tablist"
                    aria-label="Filter units"
                    className="liquid-glass-bar w-full grid grid-cols-3 p-1"
                    style={{ ['--active-idx' as string]: activeFilterIdx }}
                  >
                    <div
                      aria-hidden="true"
                      className="liquid-glass-lens pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/3)] z-[1]"
                      style={{ transform: 'translateX(calc(var(--active-idx) * 100%))' }}
                    />
                    {filterItems.map((chip) => {
                      const selected = libraryFilter === chip.id;
                      return (
                        <button
                          key={chip.id}
                          type="button"
                          role="tab"
                          aria-selected={selected}
                          onClick={() => {
                            haptics.select();
                            setLibraryFilter(chip.id);
                          }}
                          className={`relative z-10 h-8 rounded-full text-xs whitespace-nowrap flex items-center justify-center liquid-glass-press-subtle num-tabular ${
                            selected ? 'font-extrabold text-[#0F172A]' : 'font-bold text-[#64748B]'
                          }`}
                        >
                          {chip.label}
                        </button>
                      );
                    })}
                  </div>
                );
              })()}

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={libraryQuery}
                  onChange={(e) => setLibraryQuery(e.target.value)}
                  placeholder="Filter topics..."
                  className="w-full h-9 pl-8 pr-8 rounded-full bg-white border border-[#E2E8F0] focus:border-[#38BDF8] outline-none text-xs font-semibold text-[#0F172A] placeholder:text-slate-400 transition-colors"
                />
                {libraryQuery && (
                  <button
                    type="button"
                    onClick={() => setLibraryQuery('')}
                    aria-label="Clear topic filter"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center"
                  >
                    <X className="w-3 h-3" strokeWidth={2.5} />
                  </button>
                )}
              </div>
            </div>

            {/* Scrollable Uniform Unit Cards */}
            <div className="p-4 overflow-y-auto space-y-2.5">
              {filteredUnits.length === 0 ? (
                <div className="rounded-2xl bg-white border border-[#E2E8F0] p-6 text-center text-sm font-bold text-[#64748B]">
                  No topics match this filter yet.
                </div>
              ) : (
                filteredUnits.map((unit) => {
                  const st = getUnitStats(unit.id);
                  const isCurrent = unit.id === activeUnit.id;
                  const skillDots: { id: SkillId; dot: string; label: string }[] = [
                    { id: 'listening', dot: '#1CB0F6', label: compactChipLabel(unit.examSkills.listening) },
                    { id: 'reading', dot: '#58CC02', label: compactChipLabel(unit.examSkills.reading) },
                    { id: 'writing', dot: '#CE82FF', label: compactChipLabel(unit.examSkills.writing) },
                    { id: 'speaking', dot: '#FF5C8D', label: compactChipLabel(unit.examSkills.speaking) },
                  ];
                  const fillColor = st.done === 4 ? '#10B981' : unit.themeColor;

                  return (
                    <button
                      key={unit.id}
                      type="button"
                      onClick={() => {
                        haptics.tap('light');
                        haptics.select();
                        onSelectUnit(unit.id);
                        setLibraryOpen(false);
                      }}
                      className="relative overflow-hidden w-full rounded-2xl bg-white p-3.5 pb-4 text-left border transition-colors shadow-[0_1px_2px_rgba(15,23,42,0.04)] active:scale-[0.99] cv-auto"
                      style={{
                        borderColor: isCurrent ? unit.themeColor : '#E2E8F0',
                        boxShadow: isCurrent
                          ? `0 0 0 1px ${unit.themeColor}33, 0 4px 14px rgba(15,23,42,0.06)`
                          : undefined,
                      }}
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className="w-8 h-8 rounded-xl text-xs font-black flex items-center justify-center shrink-0 mt-0.5 num-tabular border"
                            style={{
                              backgroundColor: `${unit.themeColor}1A`,
                              borderColor: `${unit.themeColor}40`,
                              color: unit.themeLip,
                            }}
                          >
                            {unit.number}
                          </span>
                          <div className="min-w-0">
                            <p className="text-[10.5px] font-extrabold uppercase tracking-[0.06em] text-[#64748B] truncate">
                              {unit.categoryLabel}
                            </p>
                            <h3 className="text-[13.5px] font-black text-[#0F172A] leading-snug truncate">
                              {unit.title}
                            </h3>
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <div className="flex items-center gap-1.5">
                            {isCurrent && (
                              <span
                                className="px-1.5 py-0.5 rounded-full text-[9.5px] font-extrabold uppercase tracking-wider"
                                style={{
                                  backgroundColor: `${unit.themeColor}1F`,
                                  color: unit.themeLip,
                                }}
                              >
                                Current
                              </span>
                            )}
                            <span
                              className={`text-[11px] font-black num-tabular ${
                                st.done === 4 ? 'text-[#059669]' : 'text-[#334155]'
                              }`}
                            >
                              {st.done}/4
                            </span>
                          </div>
                          <span className="text-[10px] font-bold text-[#94A3B8] num-tabular whitespace-nowrap">
                            {getListeningMeta(unit)}
                          </span>
                        </div>
                      </div>

                      {/* Uniform 2x2 Minimal Skill Dot Grid */}
                      <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5">
                        {skillDots.map((item) => {
                          const skillDone = (st.map[item.id] || 0) >= 100;
                          return (
                            <div key={item.id} className="flex items-center gap-1.5 min-w-0">
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: item.dot }}
                                aria-hidden="true"
                              />
                              <span
                                className={`text-[11px] truncate ${
                                  skillDone
                                    ? 'font-bold text-[#0F172A]'
                                    : 'font-semibold text-slate-600'
                                }`}
                              >
                                {item.label}
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      {/* Slim 3px Bottom Progress Track */}
                      <div className="absolute inset-x-0 bottom-0 h-[3px] bg-slate-100">
                        {st.pct > 0 && (
                          <div
                            className="h-full transition-all duration-300"
                            style={{
                              width: `${st.pct}%`,
                              backgroundColor: fillColor,
                            }}
                          />
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Guidebook Modal Sheet */}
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
              <div className="rounded-2xl bg-[#F7F7F7] border-2 border-[#E5E5E5] p-4 space-y-1.5">
                <p className="eyebrow-track text-[#1899D6]">Grammar &amp; Structure</p>
                <h3 className="text-base font-black text-[#3C3C3C]">{activeUnit.guidebookGrammarTitle}</h3>
                <p className="text-sm font-bold text-[#555555] leading-relaxed">
                  {activeUnit.guidebookGrammarRule}
                </p>
              </div>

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

              <div className="space-y-2">
                <p className="eyebrow-track text-[#A55EEA]">Useful Speaking &amp; Writing Connectors</p>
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

              <div className="space-y-3">
                <p className="eyebrow-track text-[#777777]">Key Academic Word List (AWL)</p>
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
                            {isSaved ? 'Saved' : '+ SRS'}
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
