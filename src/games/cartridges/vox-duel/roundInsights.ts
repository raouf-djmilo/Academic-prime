// Pure Deterministic Academic Result Diagnostics & Winning Edge Helpers (VoxDuel v2.7)
// - Built STRICTLY from authoritative server audit fields (zero speculative local grades)
// - Zero DOM, zero React JSX, zero emojis, zero internal/technical labels
import type { AnswerAuditResult, AskerAuditResult, CappedReason, VoxRoundScore } from './types';
import type { LadderMode } from './challengeMatrix';

export interface CriterionChip {
  label: string;
  value: string;
  tone: 'good' | 'warn' | 'bad';
}

export function formatCappedReasonLabel(
  reason: CappedReason | null | undefined,
  ladderMode?: LadderMode
): string | null {
  if (!reason) return null;
  const textOnlyCap = ladderMode === 'relaxed' ? 50 : ladderMode === 'pro' ? 42 : 45;
  const closedCap = ladderMode === 'relaxed' ? 78 : ladderMode === 'pro' ? 72 : 75;
  switch (reason) {
    case 'no_audio':
      return `Text-only cap (${textOnlyCap} max) · Speak next turn for full score`;
    case 'ql_closed':
      return `Capped at ${closedCap} · Closed Yes/No question`;
    case 'error_density':
      return 'Score capped at 55 · Fix key errors first';
    case 'ql_broken':
      return 'Score capped at 55 · Incomplete sentence';
    case 'challenge_miss':
      return 'Task capped at 50 · Round rule missed';
    case 'non_speech':
      return 'Capped at 30 · No clear English speech heard';
    case 'low_speaking':
      return 'Capped at 30 · Speaking clarity too low';
    case 'voice_mismatch':
      return 'Capped at 40 · Spoken words differed from written text';
    case 'low_task':
      return 'Task relevance too low · Stay closer to the topic';
    default:
      return null;
  }
}

export function buildVerdictCriteriaChips(
  role: 'asker' | 'answerer',
  audit: AskerAuditResult | AnswerAuditResult
): CriterionChip[] {
  const failed = new Set(audit.turnSkills?.failedSkills || []);
  const wr = Number(audit.writing?.score ?? 0);
  const ql = Number(audit.qualityLevel ?? 2);

  if (role === 'asker') {
    const tp = Number(audit.topic?.score ?? 0);
    const syntaxBad = wr < 55 || failed.has('pos_verb_slot') || failed.has('word_order') || failed.has('incomplete_sentence');
    const syntaxTone: CriterionChip['tone'] = wr >= 80 && !syntaxBad ? 'good' : wr >= 55 ? 'warn' : 'bad';
    const syntaxValue = wr >= 80 && !syntaxBad ? 'Strong' : wr >= 55 ? 'Fair' : 'Fix';

    const opennessTone: CriterionChip['tone'] = ql >= 3 ? 'good' : ql === 2 ? 'warn' : 'bad';
    const opennessValue = ql >= 4 ? 'Deep Open' : ql === 3 ? 'Open Wh-' : ql === 2 ? 'Closed Y/N' : 'Broken';

    const topicTone: CriterionChip['tone'] = tp >= 75 ? 'good' : tp >= 50 ? 'warn' : 'bad';
    const topicValue = tp >= 75 ? 'On Angle' : tp >= 50 ? 'Partial' : 'Off Angle';

    return [
      { label: 'Syntax', value: syntaxValue, tone: syntaxTone },
      { label: 'Openness', value: opennessValue, tone: opennessTone },
      { label: 'Topic Angle', value: topicValue, tone: topicTone },
    ];
  }

  const ans = audit as AnswerAuditResult;
  const qa = Number(ans.qaMatchScore ?? 0);
  const directTone: CriterionChip['tone'] = qa >= 75 ? 'good' : qa >= 50 ? 'warn' : 'bad';
  const directValue = qa >= 75 ? 'Direct' : qa >= 50 ? 'Partial' : 'Off-Target';

  const tenseMismatch = Boolean(ans.tenseMismatch || failed.has('tense_echo'));
  const grammarTone: CriterionChip['tone'] = tenseMismatch ? 'bad' : wr >= 70 ? 'good' : wr >= 50 ? 'warn' : 'bad';
  const depthTone: CriterionChip['tone'] = ql >= 3 ? 'good' : ql === 2 ? 'warn' : 'bad';
  const depthValue = ql >= 4 ? 'Developed' : ql === 3 ? 'Complete' : ql === 2 ? 'Simple' : 'Brief';

  // Only show "Tense Match" when a real tense signal/issue exists (never falsely flag wr<55 grammar as tense error!)
  const middleChip: CriterionChip = tenseMismatch
    ? { label: 'Tense Match', value: 'Mismatch', tone: 'bad' }
    : wr < 55
    ? { label: 'Accuracy', value: wr >= 40 ? 'Fix Errors' : 'Rebuild', tone: grammarTone }
    : { label: 'Tense Match', value: 'Aligned', tone: 'good' };

  return [
    { label: 'Directness', value: directValue, tone: directTone },
    middleChip,
    { label: 'Depth', value: depthValue, tone: depthTone },
  ];
}

export interface RoundAxisComparison {
  label: string;
  myVal: number;
  oppVal: number;
}

export interface RoundWinningEdgeResult {
  hasAxisBreakdown: boolean;
  axes: RoundAxisComparison[];
  edgeSummary: string;
}

function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function computeRoundWinningEdge(
  rs: VoxRoundScore,
  currentUserId: string
): RoundWinningEdgeResult {
  const iAmAsker = String(rs.askerUserId) === String(currentUserId);
  const hasAllAxes =
    isNum(rs.askerWriteScore) &&
    isNum(rs.askerSpeakScore) &&
    isNum(rs.askerTaskScore) &&
    isNum(rs.askerFluencyScore) &&
    isNum(rs.answererWriteScore) &&
    isNum(rs.answererSpeakScore) &&
    isNum(rs.answererTaskScore) &&
    isNum(rs.answererFluencyScore);

  const axes: RoundAxisComparison[] = hasAllAxes
    ? [
        {
          label: 'Writing',
          myVal: iAmAsker ? rs.askerWriteScore! : rs.answererWriteScore!,
          oppVal: iAmAsker ? rs.answererWriteScore! : rs.askerWriteScore!,
        },
        {
          label: 'Speaking',
          myVal: iAmAsker ? rs.askerSpeakScore! : rs.answererSpeakScore!,
          oppVal: iAmAsker ? rs.answererSpeakScore! : rs.askerSpeakScore!,
        },
        {
          label: 'Task',
          myVal: iAmAsker ? rs.askerTaskScore! : rs.answererTaskScore!,
          oppVal: iAmAsker ? rs.answererTaskScore! : rs.askerTaskScore!,
        },
        {
          label: 'Fluency',
          myVal: iAmAsker ? rs.askerFluencyScore! : rs.answererFluencyScore!,
          oppVal: iAmAsker ? rs.answererFluencyScore! : rs.askerFluencyScore!,
        },
      ]
    : [];

  const diff = Math.round(Number(rs.askerScore || 0) - Number(rs.answererScore || 0));
  if (diff === 0) {
    return {
      hasAxisBreakdown: hasAllAxes,
      axes,
      edgeSummary: 'Balanced finish · Equal round score',
    };
  }

  const askerWon = diff > 0;
  const absDiff = Math.abs(diff);
  if (!hasAllAxes) {
    return {
      hasAxisBreakdown: false,
      axes: [],
      edgeSummary: `+${absDiff} pt round edge`,
    };
  }

  const diffs = [
    { label: 'Writing', d: (rs.askerWriteScore! - rs.answererWriteScore!) * (askerWon ? 1 : -1) },
    { label: 'Speaking', d: (rs.askerSpeakScore! - rs.answererSpeakScore!) * (askerWon ? 1 : -1) },
    { label: 'Task focus', d: (rs.askerTaskScore! - rs.answererTaskScore!) * (askerWon ? 1 : -1) },
    { label: 'Fluency', d: (rs.askerFluencyScore! - rs.answererFluencyScore!) * (askerWon ? 1 : -1) },
  ]
    .filter((x) => x.d > 0)
    .sort((a, b) => b.d - a.d)
    .slice(0, 2);

  if (diffs.length === 0) {
    return {
      hasAxisBreakdown: true,
      axes,
      edgeSummary: `+${absDiff} pt edge · Round bonus`,
    };
  }
  const reasons = diffs.map((x) => x.label).join(' & ');
  return {
    hasAxisBreakdown: true,
    axes,
    edgeSummary: `+${absDiff} pt edge from ${reasons}`,
  };
}
