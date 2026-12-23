import React from 'react';
import { BookOpen, FileText, Infinity as InfinityIcon, Layers } from 'lucide-react';
import { DictationType3D } from './Icons3D';
import { haptics } from '../services/tgServerless';

export interface FinishXpBreakdown {
  total: number;
  subLabel: string;
}

export interface LessonFinishViewProps {
  eyebrow: string;
  title: string;
  accuracyPercent: number;
  hits: number;
  total: number;
  elapsedSec: number;
  xp: FinishXpBreakdown;
  paceTag: 'Quick Recall' | 'Exam Pace' | 'Deep Study';
  reviewFocusLabel?: string | null;
  secondaryMetaLine?: string | null;
  lookupCount?: number;
  primaryCtaLabel: string;
  onPrimaryCta: () => void;
  bonusCount?: number;
  onOpenBonus?: () => void;
  dictationCount?: number;
  onOpenDictation?: () => void;
  vocabCount?: number;
  onOpenVocab?: () => void;
  onOpenInfinite?: () => void;
  reviewBtnLabel?: string | null;
  onReviewBtn?: () => void;
  secondaryBtnLabel?: string | null;
  onSecondaryBtn?: () => void;
}

export function formatMmSs(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function computeDynamicXp(opts: {
  accuracyPercent: number;
  examMode?: boolean;
  isRepeatMastery?: boolean;
}): FinishXpBreakdown {
  if (opts.isRepeatMastery) {
    return { total: 5, subLabel: 'Repeat cap' };
  }
  const base = 10;
  const accBonus = Math.round((Math.max(0, Math.min(100, opts.accuracyPercent)) / 100) * 15);
  const examBonus = opts.examMode ? 10 : 0;
  const parts = [`${base}`, `${accBonus}`];
  if (examBonus > 0) parts.push(`${examBonus}`);
  return {
    total: base + accBonus + examBonus,
    subLabel: parts.join(' + '),
  };
}

export function resolvePaceTag(
  elapsedSec: number,
  clipDurationSec?: number
): 'Quick Recall' | 'Exam Pace' | 'Deep Study' {
  if (clipDurationSec && clipDurationSec > 0) {
    if (elapsedSec < clipDurationSec * 0.65) return 'Quick Recall';
    if (elapsedSec <= clipDurationSec * 2.4) return 'Exam Pace';
    return 'Deep Study';
  }
  if (elapsedSec < 25) return 'Quick Recall';
  if (elapsedSec <= 150) return 'Exam Pace';
  return 'Deep Study';
}

/**
 * Single-viewport Duolingo Soft Tactile 2.5D Finish Screen shared by
 * Listening (Core, Bonus, Dictation, Infinite), Reading (Core, Bonus, Vocab),
 * Writing, Speaking, and Checkpoint.
 * Solid #FFFFFF + uniform 1px border + soft 3px box-shadow lip (ZERO blur!).
 * Distinct minimal icons for Bonus (Layers), Dictation (DictationType3D),
 * Vocab (BookOpen), Review Passage (FileText), and Infinite Drills (Infinity).
 */
export function LessonFinishView({
  eyebrow,
  title,
  accuracyPercent,
  hits,
  total,
  elapsedSec,
  xp,
  paceTag,
  reviewFocusLabel,
  secondaryMetaLine,
  lookupCount = 0,
  primaryCtaLabel,
  onPrimaryCta,
  bonusCount = 0,
  onOpenBonus,
  dictationCount = 0,
  onOpenDictation,
  vocabCount = 0,
  onOpenVocab,
  onOpenInfinite,
  reviewBtnLabel,
  onReviewBtn,
  secondaryBtnLabel,
  onSecondaryBtn,
}: LessonFinishViewProps) {
  // Tier Honesty Gate: Quick Recall / Short Session / Self-Check NEVER displays Mastered!
  const blockMasteryBadge =
    /Quick Recall|Short Session/i.test(paceTag) || /Self-Check/i.test(`${eyebrow} ${title}`);
  const safeTitle =
    blockMasteryBadge && /Mastered/i.test(title)
      ? title.replace(/Mastered/gi, 'Complete')
      : title;
  const isMasteredHeading = !blockMasteryBadge && /Mastered/i.test(safeTitle);
  const accColors =
    accuracyPercent >= 80
      ? { bg: '#ECFDF5', border: '#A7F3D0', lip: '#6EE7B7', text: '#047857' }
      : accuracyPercent >= 50
      ? { bg: '#FFFBEB', border: '#FDE68A', lip: '#FCD34D', text: '#B45309' }
      : { bg: '#F0F9FF', border: '#BAE6FD', lip: '#7DD3FC', text: '#0369A1' };

  const hasSecondTile = (dictationCount > 0 && onOpenDictation) || (vocabCount > 0 && onOpenVocab);

  return (
    <div
      className="spring-pop tactile-25d rounded-3xl p-4 sm:p-5 max-w-[400px] w-full mx-auto text-center space-y-3 mt-1"
      style={{ ['--lip-color' as string]: '#CBD5E1' }}
    >
      {/* Crisp Stroke-Draw Checkmark Medal (2.5D solid disc) */}
      <div
        className="spring-pop w-14 h-14 rounded-full mx-auto flex items-center justify-center"
        style={{
          backgroundColor: isMasteredHeading ? '#58CC02' : '#1CB0F6',
          boxShadow: isMasteredHeading ? '0 3px 0 #46A302' : '0 3px 0 #1899D6',
        }}
      >
        <svg viewBox="0 0 40 40" className="w-7 h-7" fill="none" aria-hidden="true">
          <path
            d="M10 21 L17 28 L31 13"
            stroke="#FFFFFF"
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="check-draw-path"
          />
        </svg>
      </div>

      {/* Compact Title Block */}
      <div className="space-y-0.5">
        <p className="text-[10px] font-extrabold uppercase tracking-[0.09em] text-[#0284C7]">
          {eyebrow}
        </p>
        <h2 className="text-[20px] font-black text-[#0F172A] leading-tight">
          {safeTitle}
        </h2>
      </div>

      {/* 3 Clean Tactile 2.5D Stat Cards */}
      <div className="grid grid-cols-3 gap-2">
        <div
          className="tactile-25d rounded-2xl px-1.5 py-2 space-y-0.5"
          style={{
            backgroundColor: accColors.bg,
            borderColor: accColors.border,
            ['--lip-color' as string]: accColors.lip,
          }}
        >
          <p className="text-[9px] font-extrabold uppercase tracking-[0.06em]" style={{ color: accColors.text }}>
            Accuracy
          </p>
          <p className="text-[19px] font-black text-[#0F172A] leading-tight num-tabular">
            {accuracyPercent}%
          </p>
          <p className="text-[10px] font-bold text-[#475569] leading-none num-tabular">
            {hits}/{total} 1st try
          </p>
        </div>

        <div
          className="tactile-25d rounded-2xl px-1.5 py-2 space-y-0.5"
          style={{
            backgroundColor: '#F8FAFC',
            borderColor: '#E2E8F0',
            ['--lip-color' as string]: '#CBD5E1',
          }}
        >
          <p className="text-[9px] font-extrabold uppercase tracking-[0.06em] text-[#64748B]">
            Time
          </p>
          <p className="text-[19px] font-black text-[#0F172A] leading-tight num-tabular">
            {formatMmSs(elapsedSec)}
          </p>
          <p className="text-[10px] font-bold text-[#64748B] leading-none truncate">
            {paceTag}
          </p>
        </div>

        <div
          className="tactile-25d rounded-2xl px-1.5 py-2 space-y-0.5"
          style={{
            backgroundColor: '#FFFBEB',
            borderColor: '#FDE68A',
            ['--lip-color' as string]: '#FCD34D',
          }}
        >
          <p className="text-[9px] font-extrabold uppercase tracking-[0.06em] text-[#B45309]">
            XP
          </p>
          <p className="text-[19px] font-black text-[#0F172A] leading-tight num-tabular">
            +{xp.total}
          </p>
          <p className="text-[10px] font-bold text-[#92400E] leading-none truncate num-tabular">
            {xp.subLabel}
          </p>
        </div>
      </div>

      {/* Honest Single-Line Review Focus or Calibration Status */}
      {(reviewFocusLabel || secondaryMetaLine || lookupCount > 2) && (
        <div className="space-y-1">
          {reviewFocusLabel && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[10.5px] font-bold text-[#475569]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#F97316]" aria-hidden="true" />
              <span>Review focus: {reviewFocusLabel}</span>
            </div>
          )}
          {secondaryMetaLine && (
            <p className="text-[10.5px] font-bold text-[#64748B] num-tabular">
              {secondaryMetaLine}
            </p>
          )}
          {lookupCount > 2 && !(secondaryMetaLine && /lookup/i.test(secondaryMetaLine)) && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#F1F5F9] border border-[#E2E8F0] text-[10px] font-bold text-[#475569] num-tabular">
              Lookups: {lookupCount}
            </span>
          )}
        </div>
      )}

      {/* Compact Action Stack (fits cleanly in one mobile viewport) */}
      <div className="space-y-1.5 pt-0.5">
        <button
          type="button"
          onClick={() => {
            haptics.success();
            onPrimaryCta();
          }}
          className="tactile-25d tactile-25d-interactive w-full py-2.5 px-5 rounded-2xl text-white text-[14.5px] font-black outline-none"
          style={{
            backgroundColor: '#58CC02',
            borderColor: '#46A302',
            ['--lip-color' as string]: '#46A302',
          }}
        >
          {primaryCtaLabel}
        </button>

        {((bonusCount > 0 && onOpenBonus) || hasSecondTile) && (
          <div className={`grid gap-2 ${bonusCount > 0 && onOpenBonus && hasSecondTile ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {bonusCount > 0 && onOpenBonus && (
              <button
                type="button"
                onClick={onOpenBonus}
                className="tactile-25d tactile-25d-interactive py-2 px-2.5 rounded-xl flex items-center justify-center gap-1.5 text-[#92400E]"
                style={{
                  backgroundColor: '#FFFBEB',
                  borderColor: '#FDE68A',
                  ['--lip-color' as string]: '#F59E0B',
                }}
              >
                <Layers className="w-4 h-4 text-[#D97706] shrink-0" strokeWidth={2.4} />
                <span className="text-[11.5px] font-black leading-none whitespace-nowrap">Bonus (+{bonusCount})</span>
              </button>
            )}
            {dictationCount > 0 && onOpenDictation && (
              <button
                type="button"
                onClick={onOpenDictation}
                className="tactile-25d tactile-25d-interactive py-2 px-2.5 rounded-xl flex items-center justify-center gap-1.5 text-[#0369A1]"
                style={{
                  backgroundColor: '#F0F9FF',
                  borderColor: '#BAE6FD',
                  ['--lip-color' as string]: '#38BDF8',
                }}
              >
                <DictationType3D size={20} />
                <span className="text-[11.5px] font-black leading-none whitespace-nowrap">Dictation ({dictationCount})</span>
              </button>
            )}
            {vocabCount > 0 && onOpenVocab && (
              <button
                type="button"
                onClick={onOpenVocab}
                className="tactile-25d tactile-25d-interactive py-2 px-2.5 rounded-xl flex items-center justify-center gap-1.5 text-[#047857]"
                style={{
                  backgroundColor: '#ECFDF5',
                  borderColor: '#A7F3D0',
                  ['--lip-color' as string]: '#34D399',
                }}
              >
                <BookOpen className="w-4 h-4 text-[#059669] shrink-0" strokeWidth={2.4} />
                <span className="text-[11.5px] font-black leading-none whitespace-nowrap">Vocab ({vocabCount})</span>
              </button>
            )}
          </div>
        )}

        {onOpenInfinite && (
          <button
            type="button"
            onClick={onOpenInfinite}
            className="tactile-25d tactile-25d-interactive w-full py-2 px-4 rounded-xl text-[#0369A1] text-xs font-black flex items-center justify-center gap-1.5"
            style={{
              backgroundColor: '#F0F9FF',
              borderColor: '#7DD3FC',
              ['--lip-color' as string]: '#38BDF8',
            }}
          >
            <InfinityIcon className="w-4 h-4 text-[#0284C7] shrink-0" strokeWidth={2.6} />
            <span>Infinite Ear Drills (5 fresh)</span>
          </button>
        )}

        {(reviewBtnLabel && onReviewBtn) || (secondaryBtnLabel && onSecondaryBtn) ? (
          <div className="flex items-center justify-center gap-2 pt-0.5">
            {reviewBtnLabel && onReviewBtn && (
              <button
                type="button"
                onClick={onReviewBtn}
                className="tactile-25d tactile-25d-interactive flex-1 py-2 px-3 rounded-xl text-[#0284C7] text-[11.5px] font-black flex items-center justify-center gap-1.5"
                style={{ ['--lip-color' as string]: '#CBD5E1' }}
              >
                <FileText className="w-3.5 h-3.5 shrink-0" strokeWidth={2.4} />
                <span>{reviewBtnLabel}</span>
              </button>
            )}
            {secondaryBtnLabel && onSecondaryBtn && (
              <button
                type="button"
                onClick={onSecondaryBtn}
                className="tactile-25d tactile-25d-interactive flex-1 py-2 px-3 rounded-xl text-[#334155] text-[11.5px] font-black"
                style={{ ['--lip-color' as string]: '#CBD5E1' }}
              >
                {secondaryBtnLabel}
              </button>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
