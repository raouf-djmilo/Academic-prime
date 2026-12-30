// Pure Privacy Redaction Helper for Opponent Turn Verdicts (VoxDuel v2.4)
// Strips ALL private text (errors, spelling/grammar fixes, transcript, suggested upgrade, coaching notes)
// before broadcasting P2P DataChannel verdict packets to the opponent.
import type { AnswerAuditResult, AskerAuditResult } from './types';

function emptyWritingSummary(score: number) {
  return {
    score,
    grammarScore: score,
    spellingScore: score,
    mechanicsScore: score,
    typeTokenRatio: 0,
    grammarIssues: [],
    issues: [],
    misspelledWords: [],
    spellingFixes: [],
    collocationFixes: [],
    correctedTokens: [],
    correctedText: '',
    suggestedFix: null,
    suggestedUpgrade: null,
  };
}

export function buildOpponentSummaryVerdict<T extends AskerAuditResult | AnswerAuditResult>(
  verdict: T
): T {
  const baseAcoustic = {
    ...verdict.acoustic,
    // Keep only numeric pacing / delivery bars for opponent view
    score: verdict.acoustic.score,
    wpm: verdict.acoustic.wpm,
    paceLabel: verdict.acoustic.paceLabel,
    longPauseCount: verdict.acoustic.longPauseCount,
  };
  const safeChallenge = verdict.challengeOutcome
    ? {
        id: verdict.challengeOutcome.id,
        tier: verdict.challengeOutcome.tier,
        title: verdict.challengeOutcome.title,
        cleared: verdict.challengeOutcome.cleared,
        note: '',
        bonusPts: verdict.challengeOutcome.bonusPts,
        coinMultiplier: verdict.challengeOutcome.coinMultiplier,
      }
    : undefined;

  return {
    ...verdict,
    writing: emptyWritingSummary(verdict.writing.score),
    acoustic: baseAcoustic,
    transcriptUsed: '',
    pronunciationWords: [],
    alignments: [],
    wordDiffs: [],
    extraSpokenWords: [],
    feedbackItems: [],
    tip: '',
    cappedReason: null,
    unsafe: undefined,
    questionReplaced: undefined,
    sharedByOwner: false,
    turnSkills: { failedSkills: [], passedSkills: [] },
    challengeOutcome: safeChallenge,
    ...('qaNote' in verdict ? { qaNote: '' } : {}),
    ...('crossModalRepairs' in verdict ? { crossModalRepairs: [] } : {}),
    ...('gate' in verdict
      ? {
          gate: {
            ...verdict.gate,
            reason: null,
          },
        }
      : {}),
  };
}
