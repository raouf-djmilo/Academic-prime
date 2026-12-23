// Modular 3-Step IELTS Writing Clinic (Revision 14).
// - Step 1: Overview (Task 1) / Thesis (Task 2) 4-choice MCQ (honest 2-attempt flow)
// - Step 2: Band 5 -> Band 7+ Sentence Upgrade MCQ
// - Step 3: Mobile-keyboard-safe Guided Drafting Editor + isolated Exam countdown
//   + inline Task 1 Chart/Hide toggle + wrapping targetLexis chips
//   + post-submit 4-criteria Writing Autopsy (TA/TR | CC | LR | GRA)
// - Zero Unicode emojis, zero external editors, solid Duolingo 2.5D cards
//   with Liquid Glass reserved strictly for small segmented switches/pills.

import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import type { UnitModule } from '../types/ielts';
import { WRITING_PACKS, WritingMcqStep, WritingTrapType } from '../data/writingPacks';
import { gradeWritingDraft, InlineSegment } from '../lib/writingGrader';
import { createMulberry32, hashSeedString, seededShuffle } from '../lib/proceduralListening';
import { Task1Visuals } from './Task1Visuals';
import { haptics } from '../services/tgServerless';
import { getActiveUserPrefs } from '../lib/userPrefs';

interface WritingClinicViewProps {
  unit: UnitModule;
  telegramId: string;
  onRecordWritingTrap?: (trapType: WritingTrapType, isCorrect: boolean) => void;
  onProgressChange?: (pct: number) => void;
  onFinish: (result: {
    scorePercent: number;
    firstTryHits: number;
    totalSteps: number;
    estimatedBand: number;
    examMode: boolean;
  }) => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

/** Isolated Exam countdown timer (prevents re-rendering textarea/editor every second!). */
const ExamCountdownPill = memo(function ExamCountdownPill({
  minutes,
  active,
}: {
  minutes: 20 | 40;
  active: boolean;
}) {
  const [secLeft, setSecLeft] = useState(minutes * 60);

  useEffect(() => {
    setSecLeft(minutes * 60);
  }, [minutes, active]);

  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => {
      if (!document.hidden) {
        setSecLeft((s) => (s > 0 ? s - 1 : 0));
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [active]);

  if (!active) return null;
  const mm = String(Math.floor(secLeft / 60)).padStart(2, '0');
  const ss = String(secLeft % 60).padStart(2, '0');
  return (
    <span
      className={`text-[10.5px] font-black num-tabular whitespace-nowrap ${
        secLeft <= 120 ? 'text-[#B91C1C]' : 'text-[#92400E]'
      }`}
    >
      {mm}:{ss}
    </span>
  );
});

function renderModelWithHighlights(model: string, phrases: string[]): React.ReactNode {
  if (!phrases.length) return model;
  const escaped = phrases
    .slice()
    .sort((a, b) => b.length - a.length)
    .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = model.split(re);
  if (parts.length === 1) return model;
  return parts.map((part, i) => {
    const isHit = phrases.some((p) => p.toLowerCase() === part.toLowerCase());
    return isHit ? (
      <mark
        key={i}
        className="px-1 py-0.5 rounded bg-[#DCFCE7] text-[#14532D] font-extrabold border border-[#86EFAC]"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    );
  });
}

function segmentClass(kind: InlineSegment['kind']): string {
  switch (kind) {
    case 'connector':
      return 'px-1 py-0.5 rounded bg-[#EDE9FE] text-[#6B21A8] font-extrabold';
    case 'lexis':
      return 'px-1 py-0.5 rounded bg-[#DCFCE7] text-[#14532D] font-extrabold';
    case 'weak':
      return 'px-1 py-0.5 rounded bg-[#FEF3C7] text-[#92400E] font-extrabold border-b border-dashed border-[#D97706] cursor-pointer';
    case 'mechanic':
      return 'px-1 py-0.5 rounded bg-[#FFE4E6] text-[#9F1239] font-extrabold underline decoration-wavy decoration-[#E11D48]';
    default:
      return '';
  }
}

export function WritingClinicView({
  unit,
  telegramId,
  onRecordWritingTrap,
  onProgressChange,
  onFinish,
}: WritingClinicViewProps) {
  const pack = WRITING_PACKS[unit.id] || WRITING_PACKS['unit-1'];

  // 0 = Step 1 (Overview/Thesis), 1 = Step 2 (Band Upgrade), 2 = Step 3 (Guided Draft)
  const [stage, setStage] = useState<0 | 1 | 2>(0);
  const [firstTryHits, setFirstTryHits] = useState(0);
  const [shakeCard, setShakeCard] = useState(false);

  // MCQ step state
  const [pickedOpt, setPickedOpt] = useState<string | null>(null);
  const [attempts, setAttempts] = useState(0);
  const [mcqFeedback, setMcqFeedback] = useState<'idle' | 'correct' | 'wrong'>('idle');

  // Step 3 draft state
  const [examMode, setExamMode] = useState(() => getActiveUserPrefs().defaultPracticeMode === 'exam');
  const [showChart, setShowChart] = useState(true);
  const [draft, setDraft] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [autopsyTab, setAutopsyTab] = useState<'draft' | 'model'>('draft');
  const [activeWeakTip, setActiveWeakTip] = useState<string | null>(null);
  const prevChipCountRef = useRef(0);

  const currentMcq: WritingMcqStep | null =
    stage === 0 ? pack.step1_plan : stage === 1 ? pack.step2_upgrade : null;

  const shuffledOptions = useMemo(() => {
    if (!currentMcq) return [];
    const rng = createMulberry32(hashSeedString(`${telegramId}:${pack.unitId}:${currentMcq.id}`));
    return seededShuffle(currentMcq.options, rng);
  }, [currentMcq, telegramId, pack.unitId]);

  const gradeReport = useMemo(
    () => gradeWritingDraft(draft, pack, examMode),
    [draft, pack, examMode]
  );

  // Inform top progress bar inside LessonModal
  useEffect(() => {
    if (!onProgressChange) return;
    if (submitted) {
      onProgressChange(100);
    } else if (stage === 0) {
      onProgressChange(mcqFeedback === 'correct' ? 33 : 16);
    } else if (stage === 1) {
      onProgressChange(mcqFeedback === 'correct' ? 66 : 48);
    } else {
      const ratio = Math.min(1, gradeReport.wordCount / Math.max(1, gradeReport.minWords));
      onProgressChange(Math.round(68 + ratio * 26));
    }
  }, [stage, mcqFeedback, submitted, gradeReport.wordCount, gradeReport.minWords, onProgressChange]);

  // Tactile feedback when a new targetLexis phrase lights up in draft
  useEffect(() => {
    if (stage !== 2) return;
    if (gradeReport.lexisFound.length > prevChipCountRef.current) {
      haptics.select();
    }
    prevChipCountRef.current = gradeReport.lexisFound.length;
  }, [stage, gradeReport.lexisFound.length]);

  const answerRevealed =
    mcqFeedback === 'correct' || (mcqFeedback === 'wrong' && attempts >= 2);

  const handleCheckMcq = () => {
    if (!currentMcq || !pickedOpt) return;
    const isOk = pickedOpt === currentMcq.correctAnswer;
    if (isOk) {
      haptics.success();
      setMcqFeedback('correct');
      if (attempts === 0) {
        setFirstTryHits((h) => h + 1);
        onRecordWritingTrap?.(currentMcq.trapType, true);
      }
    } else {
      haptics.error();
      const nextAtt = attempts + 1;
      setAttempts(nextAtt);
      setMcqFeedback('wrong');
      if (attempts === 0) {
        onRecordWritingTrap?.(currentMcq.trapType, false);
      }
      setShakeCard(true);
      window.setTimeout(() => setShakeCard(false), 360);
    }
  };

  const handleNextFromMcq = () => {
    haptics.tap('light');
    setStage((s) => (s === 0 ? 1 : 2));
    setPickedOpt(null);
    setAttempts(0);
    setMcqFeedback('idle');
  };

  const handleSubmitDraft = () => {
    if (!gradeReport.readyToScore || gradeReport.overallBand === null) return;
    haptics.success();
    setSubmitted(true);
    setAutopsyTab('draft');
    setActiveWeakTip(null);
    if (gradeReport.weakestTrap) {
      onRecordWritingTrap?.(gradeReport.weakestTrap, false);
    } else {
      onRecordWritingTrap?.('weak_lexis', true);
    }
  };

  const handleFinishClinic = () => {
    const band = gradeReport.overallBand ?? 5.5;
    const draftPassed = band >= 6.0;
    const hits = firstTryHits + (draftPassed ? 1 : 0);
    const pct = Math.round((hits / 3) * 100);
    onFinish({
      scorePercent: pct,
      firstTryHits: hits,
      totalSteps: 3,
      estimatedBand: band,
      examMode,
    });
  };

  const handleSwapWeakWord = (weakWord: string, replacement: string) => {
    const re = new RegExp(`\\b${weakWord}\\b`, 'i');
    setDraft((prev) => prev.replace(re, replacement));
    setActiveWeakTip(null);
    haptics.select();
  };

  // ================= STEP 1 & STEP 2 (MCQ PLAN / UPGRADE) =================
  if (currentMcq) {
    return (
      <div className="space-y-3">
        {/* Compact calm header row */}
        <div className="flex items-center justify-between gap-2 flex-nowrap">
          <span className="text-[10.5px] font-black uppercase tracking-[0.08em] text-[#7E22CE] whitespace-nowrap">
            {pack.badgeLabel}
          </span>
          <span className="text-[10.5px] font-extrabold text-[#64748B] num-tabular whitespace-nowrap">
            Step {stage + 1} / 3
          </span>
        </div>

        {/* Show compact Task 1 Visual on Step 1 Overview */}
        {stage === 0 && pack.visual && <Task1Visuals visual={pack.visual} />}

        {/* Question Card */}
        <div
          className={`tactile-25d rounded-2xl p-3.5 space-y-2 ${shakeCard ? 'shake-error' : ''}`}
          style={{
            backgroundColor: '#FAF5FF',
            borderColor: '#E9D5FF',
            ['--lip-color' as string]: '#D8B4FE',
          }}
        >
          <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#7E22CE]">
            {currentMcq.eyebrow}
          </p>
          <h2 className="text-[15px] font-black text-[#0F172A] leading-snug">
            {currentMcq.prompt}
          </h2>
          {currentMcq.baselineText && (
            <div className="rounded-xl bg-white border border-[#E2E8F0] px-3 py-2 space-y-0.5">
              <p className="text-[9.5px] font-extrabold uppercase tracking-wider text-[#64748B]">
                {currentMcq.baselineLabel || 'Band 5.0 Baseline'}
              </p>
              <p className="text-[12.5px] font-semibold text-[#475569] italic leading-snug">
                “{currentMcq.baselineText}”
              </p>
            </div>
          )}
        </div>

        {/* 4 Tactile 2.5D Options */}
        <div className="space-y-2">
          {shuffledOptions.map((opt, idx) => {
            const picked = pickedOpt === opt;
            const showOk = answerRevealed && opt === currentMcq.correctAnswer;
            const showErr = mcqFeedback === 'wrong' && picked && opt !== currentMcq.correctAnswer;
            return (
              <button
                key={opt}
                type="button"
                disabled={answerRevealed}
                onClick={() => {
                  haptics.select();
                  setPickedOpt(opt);
                  if (mcqFeedback === 'wrong' && attempts < 2) setMcqFeedback('idle');
                }}
                className="tactile-25d tactile-25d-interactive w-full px-3 py-2.5 rounded-2xl text-left text-[13px] font-bold flex items-start gap-2.5"
                style={{
                  backgroundColor: showOk
                    ? '#ECFDF5'
                    : showErr
                    ? '#FFF1F2'
                    : picked
                    ? '#FAF5FF'
                    : '#FFFFFF',
                  borderColor: showOk
                    ? '#10B981'
                    : showErr
                    ? '#F43F5E'
                    : picked
                    ? '#A855F7'
                    : '#E2E8F0',
                  ['--lip-color' as string]: showOk
                    ? '#059669'
                    : showErr
                    ? '#E11D48'
                    : picked
                    ? '#7E22CE'
                    : '#CBD5E1',
                }}
              >
                <span
                  className={`w-6 h-6 rounded-lg text-[11px] font-black flex items-center justify-center shrink-0 mt-0.5 border ${
                    showOk
                      ? 'bg-[#10B981] border-[#059669] text-white'
                      : showErr
                      ? 'bg-[#F43F5E] border-[#E11D48] text-white'
                      : picked
                      ? 'bg-[#9333EA] border-[#7E22CE] text-white'
                      : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#64748B]'
                  }`}
                >
                  {showOk ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : OPTION_LETTERS[idx]}
                </span>
                <span className="flex-1 leading-snug text-[#0F172A]">{opt}</span>
              </button>
            );
          })}
        </div>

        {/* Inline Honest 2-Attempt Feedback */}
        {mcqFeedback !== 'idle' && (
          <div
            className="spring-pop tactile-25d rounded-2xl px-3.5 py-2.5 space-y-1"
            style={{
              backgroundColor: mcqFeedback === 'correct' ? '#ECFDF5' : '#FFF1F2',
              borderColor: mcqFeedback === 'correct' ? '#86EFAC' : '#FDA4AF',
              ['--lip-color' as string]: mcqFeedback === 'correct' ? '#34D399' : '#FB7185',
            }}
          >
            <p
              className="text-xs font-black flex items-center gap-1.5"
              style={{ color: mcqFeedback === 'correct' ? '#047857' : '#BE123C' }}
            >
              {mcqFeedback === 'correct' ? (
                <>
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Strong academic choice</span>
                </>
              ) : answerRevealed ? (
                <>
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Answer highlighted above</span>
                </>
              ) : (
                <>
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Try once more</span>
                </>
              )}
            </p>
            <p className="text-[12px] font-bold text-[#334155] leading-snug">
              {answerRevealed ? currentMcq.proofNote : currentMcq.hint}
            </p>
          </div>
        )}

        {/* Single Clear Step CTA */}
        {answerRevealed ? (
          <button
            type="button"
            onClick={handleNextFromMcq}
            className="tactile-25d tactile-25d-interactive w-full py-3 rounded-2xl text-white text-[14.5px] font-black"
            style={{
              backgroundColor: '#58CC02',
              borderColor: '#46A302',
              ['--lip-color' as string]: '#46A302',
            }}
          >
            Next Step
          </button>
        ) : mcqFeedback === 'wrong' ? (
          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              setMcqFeedback('idle');
              setPickedOpt(null);
            }}
            className="tactile-25d tactile-25d-interactive w-full py-3 rounded-2xl text-white text-[14.5px] font-black"
            style={{
              backgroundColor: '#1CB0F6',
              borderColor: '#1899D6',
              ['--lip-color' as string]: '#1899D6',
            }}
          >
            Try Again
          </button>
        ) : (
          <button
            type="button"
            disabled={!pickedOpt}
            onClick={handleCheckMcq}
            className="tactile-25d tactile-25d-interactive w-full py-3 rounded-2xl text-[14.5px] font-black"
            style={{
              backgroundColor: pickedOpt ? '#9333EA' : '#E5E7EB',
              borderColor: pickedOpt ? '#7E22CE' : '#D1D5DB',
              color: pickedOpt ? '#FFFFFF' : '#94A3B8',
              ['--lip-color' as string]: pickedOpt ? '#7E22CE' : '#CBD5E1',
            }}
          >
            Check Choice
          </button>
        )}
      </div>
    );
  }

  // ================= STEP 3: GUIDED DRAFTING EDITOR & AUTOPSY =================
  const progressRatio = Math.min(100, Math.round((gradeReport.wordCount / Math.max(1, gradeReport.minWords)) * 100));

  return (
    <div className="space-y-2.5">
      {/* Single Calm Row Toolbar: TASK badge | Exam pill + timer | Chart toggle */}
      <div className="flex items-center justify-between gap-2 flex-nowrap">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[10.5px] font-black uppercase tracking-[0.08em] text-[#7E22CE] whitespace-nowrap truncate">
            {pack.badgeLabel}
          </span>
          <ExamCountdownPill minutes={pack.examMinutes} active={examMode && !submitted} />
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {pack.visual && (
            <button
              type="button"
              onClick={() => {
                haptics.tap('light');
                setShowChart((v) => !v);
              }}
              className="liquid-glass-bar h-7 px-2.5 text-[10px] font-black text-[#475569] inline-flex items-center gap-1 whitespace-nowrap"
            >
              {showChart ? (
                <EyeOff className="relative z-10 w-3 h-3" />
              ) : (
                <Eye className="relative z-10 w-3 h-3" />
              )}
              <span className="relative z-10">{showChart ? 'Hide' : 'Chart'}</span>
            </button>
          )}
          {!submitted && (
            <button
              type="button"
              aria-pressed={examMode}
              onClick={() => {
                haptics.select();
                setExamMode((e) => !e);
              }}
              className="h-7 px-2.5 rounded-full border text-[10px] font-black whitespace-nowrap inline-flex items-center gap-1 transition-colors"
              style={
                examMode
                  ? {
                      backgroundColor: '#7C3AED',
                      borderColor: '#6D28D9',
                      color: '#FFFFFF',
                    }
                  : {
                      backgroundColor: 'rgba(255,255,255,0.82)',
                      borderColor: '#CBD5E1',
                      color: '#475569',
                    }
              }
              title={`Full IELTS target (${pack.step3_write.examMinWords} words, ${pack.examMinutes} min)`}
            >
              {examMode && <span className="w-1.5 h-1.5 rounded-full bg-white" aria-hidden="true" />}
              <span>Exam</span>
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Task 1 Visual (hideable for mobile keyboard room!) */}
      {pack.visual && showChart && <Task1Visuals visual={pack.visual} />}

      {/* Compact Prompt Card */}
      <div
        className="tactile-25d rounded-2xl px-3 py-2.5 space-y-1"
        style={{ backgroundColor: '#FAF5FF', borderColor: '#E9D5FF', ['--lip-color' as string]: '#D8B4FE' }}
      >
        <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#7E22CE]">
          Step 3 / 3 • Guided Draft
        </p>
        <p className="text-[13px] font-black text-[#0F172A] leading-snug">
          {pack.step3_write.prompt}
        </p>
      </div>

      {/* Wrapping Target Lexis Chips (hidden during Exam Mode) */}
      {!submitted && !examMode && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10px] font-extrabold text-[#64748B]">
            <span>Tap phrases to insert</span>
            <span className="text-[#059669] num-tabular">
              {gradeReport.lexisFound.length} / {pack.step3_write.targetLexis.length} used
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {pack.step3_write.targetLexis.map((chip) => {
              const used = gradeReport.lexisFound.includes(chip);
              return (
                <button
                  key={chip}
                  type="button"
                  onClick={() => {
                    haptics.tap('light');
                    setDraft((d) => (d ? `${d.trimEnd()} ${chip} ` : `${chip} `));
                  }}
                  className="h-7 px-2.5 rounded-full text-[11px] font-extrabold border inline-flex items-center gap-1 transition-colors"
                  style={{
                    backgroundColor: used ? '#DCFCE7' : '#FFFFFF',
                    borderColor: used ? '#86EFAC' : '#DDD6FE',
                    color: used ? '#15803D' : '#6B21A8',
                  }}
                >
                  {used && <Check className="w-3 h-3 stroke-[3]" />}
                  <span>{chip}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {!submitted ? (
        <>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={5}
            placeholder={
              pack.taskType === 'task1'
                ? 'Overall, the chart illustrates...'
                : 'While some argue that..., I believe...'
            }
            className="w-full rounded-2xl bg-white border border-[#CBD5E1] focus:border-[#9333EA] focus:outline-none p-3 text-[13.5px] font-semibold text-[#0F172A] leading-relaxed"
          />

          {/* Live Progress Bar + Isolated Exam Timer + Neutral Band Guard ("—" while typing!) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-extrabold num-tabular gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[#475569]">
                  {gradeReport.wordCount} / {gradeReport.minWords}w
                </span>
                {examMode && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#FEF3C7] border border-[#F59E0B]/60 text-[10px] font-black text-[#92400E]">
                    <ExamCountdownPill minutes={pack.examMinutes} active={examMode && !submitted} />
                  </span>
                )}
              </div>
              <span className="text-[#64748B]">Est. Band —</span>
            </div>
            <div className="w-full h-2 rounded-full bg-[#E2E8F0] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-200"
                style={{
                  width: `${progressRatio}%`,
                  backgroundColor: gradeReport.readyToScore ? '#58CC02' : '#A855F7',
                }}
              />
            </div>
          </div>

          <button
            type="button"
            disabled={!gradeReport.readyToScore}
            onClick={handleSubmitDraft}
            className="tactile-25d tactile-25d-interactive w-full py-3 rounded-2xl text-[14.5px] font-black"
            style={{
              backgroundColor: gradeReport.readyToScore ? '#9333EA' : '#E5E7EB',
              borderColor: gradeReport.readyToScore ? '#7E22CE' : '#D1D5DB',
              color: gradeReport.readyToScore ? '#FFFFFF' : '#94A3B8',
              ['--lip-color' as string]: gradeReport.readyToScore ? '#7E22CE' : '#CBD5E1',
            }}
          >
            {gradeReport.readyToScore
              ? 'Submit & Grade Draft'
              : gradeReport.guardMessage || 'Write more to unlock grading'}
          </button>
        </>
      ) : (
        /* ================= POST-SUBMIT WRITING AUTOPSY ================= */
        <div className="spring-pop space-y-2.5">
          {/* 4-Criteria Score Pills + Overall Est. Band */}
          <div
            className="tactile-25d rounded-2xl p-3 space-y-2.5"
            style={{ borderColor: '#DDD6FE', ['--lip-color' as string]: '#C4B5FD' }}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#7E22CE]">
                  Writing Autopsy
                </p>
                <h3 className="text-lg font-black text-[#0F172A] num-tabular">
                  Est. Band {gradeReport.overallBand?.toFixed(1) ?? '—'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  haptics.tap('light');
                  setSubmitted(false);
                }}
                className="h-7 px-2.5 rounded-full bg-[#F8FAFC] border border-[#CBD5E1] text-[10.5px] font-extrabold text-[#334155]"
              >
                Edit Draft
              </button>
            </div>

            {gradeReport.criteria && (
              <div className="grid grid-cols-4 gap-1.5 text-center">
                {[
                  { label: pack.taskType === 'task1' ? 'TA' : 'TR', val: gradeReport.criteria.ta },
                  { label: 'CC', val: gradeReport.criteria.cc },
                  { label: 'LR', val: gradeReport.criteria.lr },
                  { label: 'GRA', val: gradeReport.criteria.gra },
                ].map((c) => (
                  <div
                    key={c.label}
                    className="rounded-xl bg-[#FAF5FF] border border-[#E9D5FF] py-1.5"
                  >
                    <p className="text-[9.5px] font-extrabold text-[#7E22CE]">{c.label}</p>
                    <p className="text-sm font-black text-[#0F172A] num-tabular">
                      {c.val.toFixed(1)}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* Liquid Glass Segmented Switcher: Your Draft | Band 8.0 Model */}
            <div className="liquid-glass-bar w-full grid grid-cols-2 p-0.5">
              {(['draft', 'model'] as const).map((tabId) => {
                const active = autopsyTab === tabId;
                return (
                  <button
                    key={tabId}
                    type="button"
                    onClick={() => {
                      haptics.select();
                      setAutopsyTab(tabId);
                    }}
                    className={`relative z-10 h-7 rounded-full text-[11px] font-extrabold ${
                      active ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B]'
                    }`}
                  >
                    {tabId === 'draft' ? 'Your Draft' : 'Band 8.0 Model'}
                  </button>
                );
              })}
            </div>

            {autopsyTab === 'draft' ? (
              <div className="space-y-2">
                <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] p-2.5 text-[12.5px] font-semibold text-[#1E293B] leading-relaxed">
                  {gradeReport.segments.map((seg, i) =>
                    seg.kind === 'plain' ? (
                      <React.Fragment key={i}>{seg.text}</React.Fragment>
                    ) : (
                      <span
                        key={i}
                        title={seg.tip}
                        onClick={() => {
                          if (seg.kind === 'weak') {
                            setActiveWeakTip(seg.text.toLowerCase());
                          }
                        }}
                        className={segmentClass(seg.kind)}
                      >
                        {seg.text}
                      </span>
                    )
                  )}
                </div>

                {/* Compact Legend */}
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[9.5px] font-bold text-[#64748B]">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-sm bg-[#C4B5FD]" />Linker
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-sm bg-[#86EFAC]" />Lexis
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-sm bg-[#FCD34D]" />Weak (tap swap)
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-sm bg-[#FDA4AF]" />Grammar
                  </span>
                </div>

                {/* Quick Swap Chips for Weak Band 5 Words */}
                {activeWeakTip && (() => {
                  const hit = gradeReport.weakHits.find((w) => w.word === activeWeakTip);
                  if (!hit) return null;
                  return (
                    <div className="flex items-center flex-wrap gap-1.5 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] px-2.5 py-2">
                      <span className="text-[10.5px] font-black text-[#92400E]">
                        Swap “{hit.word}”:
                      </span>
                      {hit.upgrades.map((up) => (
                        <button
                          key={up}
                          type="button"
                          onClick={() => handleSwapWeakWord(hit.word, up)}
                          className="h-6 px-2 rounded-full bg-white border border-[#F59E0B] text-[10.5px] font-extrabold text-[#92400E]"
                        >
                          {up}
                        </button>
                      ))}
                    </div>
                  );
                })()}
              </div>
            ) : (
              <div className="rounded-xl bg-[#F7FFF2] border border-[#BBF7D0] p-2.5 text-[12.5px] font-semibold text-[#1E293B] leading-relaxed">
                {renderModelWithHighlights(
                  pack.step3_write.band8Model,
                  pack.step3_write.highlightedPhrases
                )}
              </div>
            )}

            {/* Max 2 Dynamic Weak-Criteria Tips */}
            {gradeReport.topTips.length > 0 && (
              <div className="space-y-1 pt-1 border-t border-[#E2E8F0]">
                {gradeReport.topTips.map((tip) => (
                  <p key={tip} className="text-[11.5px] font-bold text-[#475569] flex items-start gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#9333EA] shrink-0 mt-1.5" />
                    <span>{tip}</span>
                  </p>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleFinishClinic}
            className="tactile-25d tactile-25d-interactive w-full py-3 rounded-2xl text-white text-[14.5px] font-black"
            style={{
              backgroundColor: '#58CC02',
              borderColor: '#46A302',
              ['--lip-color' as string]: '#46A302',
            }}
          >
            Finish Writing
          </button>
        </div>
      )}
    </div>
  );
}
