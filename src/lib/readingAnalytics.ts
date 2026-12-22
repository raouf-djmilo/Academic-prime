// Reading Lab analytics, Beta(1,3) trap smoothing, FKGL readability,
// guessing-corrected theta_R accuracy, WPM pace gate, and Mulberry32 option shuffling.

import { ReadingQuestion, ReadingTrapType, ReadingVocabSpot, UnitModule } from '../types/ielts';
import { createMulberry32, hashSeedString, seededShuffle } from './proceduralListening';

export interface TrapStat {
  attempts: number;
  misses: number;
}

export type ReadingTrapsMap = Partial<Record<ReadingTrapType, TrapStat>>;

export interface WeakestReadingTrapSummary {
  trapType: ReadingTrapType;
  label: string;
  attempts: number;
  misses: number;
  smoothedRisk: number;
  recommendedUnitId: string;
}

export const READING_TRAP_LABELS: Record<ReadingTrapType, string> = {
  tfng_ng_confusion: 'TFNG vs Not Given',
  qualifier_flip: 'Quantifier flips (all/some)',
  paraphrase_miss: 'Paraphrase scanning',
  heading_detail_trap: 'Heading vs detail',
  word_limit_error: 'Word limit & exact noun',
  fact_vs_opinion: 'Fact vs opinion',
  inference_overreach: 'Tone & inference',
};

export const READING_TRAP_PREFERRED_UNITS: Record<ReadingTrapType, string> = {
  tfng_ng_confusion: 'unit-1',
  qualifier_flip: 'unit-1',
  paraphrase_miss: 'unit-6',
  heading_detail_trap: 'unit-2',
  word_limit_error: 'unit-3',
  fact_vs_opinion: 'unit-10',
  inference_overreach: 'unit-9',
};

export function readReadingTraps(meta?: Record<string, unknown>): ReadingTrapsMap {
  if (!meta || typeof meta !== 'object') return {};
  const raw = meta.readingTraps;
  if (!raw || typeof raw !== 'object') return {};
  return raw as ReadingTrapsMap;
}

export function recordReadingTrapInMeta(
  meta: Record<string, unknown> | undefined,
  trapType: ReadingTrapType,
  isCorrect: boolean
): Record<string, unknown> {
  const baseMeta = meta && typeof meta === 'object' ? meta : {};
  const currentMap = readReadingTraps(baseMeta);
  const prev = currentMap[trapType] || { attempts: 0, misses: 0 };
  return {
    ...baseMeta,
    readingTraps: {
      ...currentMap,
      [trapType]: {
        attempts: Math.max(0, Number(prev.attempts || 0)) + 1,
        misses: Math.max(0, Number(prev.misses || 0)) + (isCorrect ? 0 : 1),
      },
    },
  };
}

/** Beta(1, 3) smoothed trap risk: (misses + 1) / (attempts + 4). */
export function getWeakestReadingTrap(
  meta?: Record<string, unknown>
): WeakestReadingTrapSummary | null {
  const map = readReadingTraps(meta);
  let best: WeakestReadingTrapSummary | null = null;
  (Object.keys(READING_TRAP_LABELS) as ReadingTrapType[]).forEach((trapType) => {
    const stat = map[trapType];
    if (!stat) return;
    const attempts = Math.max(0, Number(stat.attempts || 0));
    const misses = Math.max(0, Number(stat.misses || 0));
    if (attempts < 2 || misses < 1) return;
    const smoothedRisk = (misses + 1) / (attempts + 4);
    const candidate: WeakestReadingTrapSummary = {
      trapType,
      label: READING_TRAP_LABELS[trapType],
      attempts,
      misses,
      smoothedRisk,
      recommendedUnitId: READING_TRAP_PREFERRED_UNITS[trapType],
    };
    if (
      !best ||
      candidate.smoothedRisk > best.smoothedRisk ||
      (candidate.smoothedRisk === best.smoothedRisk && candidate.misses > best.misses)
    ) {
      best = candidate;
    }
  });
  return best;
}

export function getTopReadingMissedTrap(
  missedTraps: ReadingTrapType[]
): { trapType: ReadingTrapType; label: string } | null {
  if (!missedTraps.length) return null;
  const counts = new Map<ReadingTrapType, number>();
  for (const t of missedTraps) counts.set(t, (counts.get(t) || 0) + 1);
  let top = missedTraps[0];
  let max = 0;
  counts.forEach((c, t) => {
    if (c > max) {
      max = c;
      top = t;
    }
  });
  return { trapType: top, label: READING_TRAP_LABELS[top] };
}

function countSyllables(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return 0;
  if (clean.length <= 3) return 1;
  const stripped = clean.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const groups = stripped.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

/**
 * Flesch-Kincaid Grade Level (FKGL):
 *   0.39 * (words / sentences) + 11.8 * (syllables / words) - 15.59
 */
export function computeFleschKincaid(text: string): number {
  const sentences = (text.match(/[.!?]+/g) || []).length || 1;
  const words = text.match(/[A-Za-z]+(?:['-][A-Za-z]+)*/g) || [];
  if (!words.length) return 0;
  const syllables = words.reduce((sum, w) => sum + countSyllables(w), 0);
  const fkgl = 0.39 * (words.length / sentences) + 11.8 * (syllables / words.length) - 15.59;
  return Math.round(Math.max(0, fkgl) * 10) / 10;
}

/**
 * Guessing-corrected accuracy for internal theta_R updates (UI still displays raw %):
 *   A_corr = max(0, (C - W / (k - 1)) / N)
 * For TFNG (k=3): 1/3 -> 0.0, 2/3 -> 0.5, 3/3 -> 1.0.
 */
export function guessingCorrectedAccuracy(
  correct: number,
  wrong: number,
  total: number,
  kOptions = 3
): number {
  if (total <= 0 || kOptions <= 1) return 0;
  const raw = (correct - wrong / (kOptions - 1)) / total;
  return Math.round(Math.max(0, Math.min(1, raw)) * 1000) / 1000;
}

/**
 * Dual-factor effective reading pace gate:
 *   - Quick Recall if elapsedSec < max(25, questionCount * 8) OR WPM > 420
 *   - Deep Read if WPM < 65
 *   - Exam Pace otherwise
 */
export function computeReadingPace(
  wordCount: number,
  elapsedSec: number,
  questionCount = 3
): { wpm: number; paceTag: 'Quick Recall' | 'Exam Pace' | 'Deep Study'; isQuickRecall: boolean } {
  const safeSec = Math.max(1, elapsedSec);
  const wpm = Math.round(wordCount / (safeSec / 60));
  const minSecRequired = Math.max(25, questionCount * 8);
  if (safeSec < minSecRequired || wpm > 420) {
    return { wpm, paceTag: 'Quick Recall', isQuickRecall: true };
  }
  if (wpm < 65) {
    return { wpm, paceTag: 'Deep Study', isQuickRecall: false };
  }
  return { wpm, paceTag: 'Exam Pace', isQuickRecall: false };
}

/**
 * Seeded Fisher-Yates option shuffling for MCQ / Matching Headings.
 * NEVER shuffles fixed-order IELTS types (TFNG, YNNG, FACT/OPINION, Para A-C).
 */
export function getOrderedReadingOptions(
  question: ReadingQuestion,
  seedKey: string
): string[] {
  const opts = question.options || [];
  if (
    question.type === 'tfng' ||
    question.type === 'ynng' ||
    question.type === 'fact_opinion' ||
    question.type === 'paragraph_pick'
  ) {
    return opts;
  }
  if (opts.length <= 2) return opts;
  const rng = createMulberry32(hashSeedString(`${seedKey}:${question.id}`));
  return seededShuffle(opts, rng);
}

const FALLBACK_DEFS = [
  'Short temporary financial tax.',
  'Formal written public complaint.',
  'Rapid rise in retail demand.',
  'Strict rule banning night travel.',
];

export function buildVocabQuizOptions(
  target: ReadingVocabSpot,
  allSpots: ReadingVocabSpot[],
  guidebookVocab: UnitModule['guidebookVocab'],
  seedKey: string
): string[] {
  const pool = new Set<string>([target.meaningEn]);
  for (const s of allSpots) {
    if (s.word.toLowerCase() !== target.word.toLowerCase() && s.meaningEn) {
      pool.add(s.meaningEn);
    }
    if (pool.size >= 3) break;
  }
  if (pool.size < 3) {
    for (const v of guidebookVocab) {
      if (v.word.toLowerCase() !== target.word.toLowerCase() && v.meaningEn) {
        pool.add(v.meaningEn);
      }
      if (pool.size >= 3) break;
    }
  }
  let fi = 0;
  while (pool.size < 3 && fi < FALLBACK_DEFS.length) {
    pool.add(FALLBACK_DEFS[fi++]);
  }
  const rng = createMulberry32(hashSeedString(`${seedKey}:${target.word}`));
  return seededShuffle(Array.from(pool).slice(0, 3), rng);
}
