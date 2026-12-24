import { SkillId } from '../types/ielts';

export type MasteryTier = 'exam_mastered' | 'mastered' | 'solid_pass' | 'keep_practicing';

export type PaceTag = 'Exam Pace' | 'Quick Recall' | 'Deep Study' | 'Rushed' | 'Steady Pace';

export interface XpBreakdown {
  total: number;
  base: number;
  accuracyBonus: number;
  examBonus: number;
  isRepeatCap: boolean;
}

export interface LessonScoreInput {
  mode: SkillId | 'checkpoint';
  firstTryCorrect: number;
  totalQuestions: number;
  elapsedSec: number;
  clipDurationSec?: number;
  examModeUsed?: boolean;
  usedScriptPeek?: boolean;
  usedRewind?: boolean;
  isRepeatAfterMastery?: boolean;
}

export interface LessonScoreEvaluation {
  accuracyPct: number;
  firstTryCorrect: number;
  totalQuestions: number;
  elapsedSec: number;
  clipDurationSec: number;
  isTooFastForMastery: boolean;
  paceTag: PaceTag;
  paceDetail: string;
  xp: XpBreakdown;
  xpSubLabel: string;
  tier: MasteryTier;
  tierTitle: string;
  ctaMode: 'next' | 'retry';
  accuracyDetail: string;
  xpDetail: string;
}

function getShortModeLabel(mode: SkillId | 'checkpoint'): string {
  switch (mode) {
    case 'listening':
      return 'Listening';
    case 'reading':
      return 'Reading';
    case 'writing':
      return 'Writing';
    case 'speaking':
      return 'Speaking';
    case 'checkpoint':
      return 'Checkpoint';
  }
}

export function evaluateLessonScore(input: LessonScoreInput): LessonScoreEvaluation {
  const totalQuestions = Math.max(1, input.totalQuestions);
  const firstTryCorrect = Math.max(0, Math.min(totalQuestions, input.firstTryCorrect));
  const accuracyPct = Math.round((firstTryCorrect / totalQuestions) * 100);
  const elapsedSec = Math.max(1, Math.round(input.elapsedSec));
  const clipDurationSec = input.mode === 'listening' ? Math.max(0, input.clipDurationSec || 0) : 0;
  const isTooFastForMastery =
    clipDurationSec > 0 && elapsedSec < clipDurationSec * 0.65;

  const cleanExamRun =
    Boolean(input.examModeUsed) &&
    !input.usedScriptPeek &&
    !input.usedRewind &&
    !isTooFastForMastery;

  // Pace tag relative to real audio duration for Listening
  let paceTag: PaceTag = 'Steady Pace';
  let paceDetail = `Completed in ${elapsedSec}s`;
  if (clipDurationSec > 0) {
    const ratio = elapsedSec / clipDurationSec;
    if (ratio < 0.65) {
      if (accuracyPct < 100) {
        paceTag = 'Rushed';
        paceDetail = `${elapsedSec}s vs ${Math.round(clipDurationSec)}s clip — listen longer`;
      } else {
        paceTag = 'Quick Recall';
        paceDetail = `${elapsedSec}s vs ${Math.round(clipDurationSec)}s clip — too fast for Mastered`;
      }
    } else if (ratio <= 2.2) {
      paceTag = 'Exam Pace';
      paceDetail = `${elapsedSec}s vs ${Math.round(clipDurationSec)}s clip — ideal pace`;
    } else {
      paceTag = 'Deep Study';
      paceDetail = `${elapsedSec}s vs ${Math.round(clipDurationSec)}s clip — careful review`;
    }
  }

  // Dynamic XP formula with anti-farm review cap
  let xp: XpBreakdown;
  if (input.isRepeatAfterMastery) {
    xp = {
      total: 5,
      base: 5,
      accuracyBonus: 0,
      examBonus: 0,
      isRepeatCap: true,
    };
  } else {
    const base = input.mode === 'checkpoint' ? 25 : 10;
    const accuracyBonus = Math.round((firstTryCorrect / totalQuestions) * 15);
    const examBonus = cleanExamRun ? 10 : 0;
    xp = {
      total: base + accuracyBonus + examBonus,
      base,
      accuracyBonus,
      examBonus,
      isRepeatCap: false,
    };
  }

  const shortMode = getShortModeLabel(input.mode);

  // Honest 4-Tier Mastery Gate:
  // If Listening finishes faster than 0.65x clip duration, cap at 'solid_pass' ("Listening Complete")
  // so Mastered / Exam Mastered stays academically trustworthy.
  let tier: MasteryTier;
  let tierTitle: string;
  let ctaMode: 'next' | 'retry' = 'next';

  if (accuracyPct === 100 && cleanExamRun) {
    tier = 'exam_mastered';
    tierTitle = 'Exam Mastered';
  } else if (accuracyPct >= 90 && !isTooFastForMastery) {
    tier = 'mastered';
    tierTitle = `${shortMode} Mastered`;
  } else if (accuracyPct >= 90 && isTooFastForMastery) {
    tier = 'solid_pass';
    tierTitle = `${shortMode} Complete`;
  } else if (accuracyPct >= 60) {
    tier = 'solid_pass';
    tierTitle = 'Solid Pass';
  } else {
    tier = 'keep_practicing';
    tierTitle = 'Keep Practicing';
    ctaMode = 'retry';
  }

  const xpSubLabel = xp.isRepeatCap
    ? 'Review Cap'
    : xp.examBonus > 0
    ? `Exam +${xp.examBonus}`
    : `Base+${xp.base} Acc+${xp.accuracyBonus}`;

  const accuracyDetail = `${firstTryCorrect} of ${totalQuestions} right on first try`;
  const xpDetail = xp.isRepeatCap
    ? 'Already mastered — +5 XP review cap'
    : `Base +${xp.base} • Accuracy +${xp.accuracyBonus}${
        xp.examBonus > 0 ? ` • Exam +${xp.examBonus}` : ' • No Exam Bonus'
      }`;

  return {
    accuracyPct,
    firstTryCorrect,
    totalQuestions,
    elapsedSec,
    clipDurationSec,
    isTooFastForMastery,
    paceTag,
    paceDetail,
    xp,
    xpSubLabel,
    tier,
    tierTitle,
    ctaMode,
    accuracyDetail,
    xpDetail,
  };
}
