// Unified Gemini 3.5 Flash-Lite Turn Audit Contract & Zero-Token Pre-Gate (Revision 32)
// - ZERO Web Worker, ZERO localBaseline() double-execution, ZERO vox-en-v3.pack
// - 0-Token Pre-Gate (<0.1ms): rejects <3 words, gibberish, verbatim echo, or <0.5s/<2KB clips
// - Direct multipart/form-data upload to Cloudflare Worker (workers/vox-audit)
// - Speech Span WPM (trims leading/trailing silence while keeping natural pauses)
// - Ordered LCS alignment with spelling-fix equivalence (zero double jeopardy) & +extra tokens
// - AbortController(8500ms) + 1 retry on 5xx/429 + clean error surfacing (never silent fake pass)
import { getTelegramWebApp } from '../../../services/tgServerless';
import {
  buildOrderedLcsAlignments,
  isNonSpeechTranscript,
  isRemovalFix,
  runStage0TextGate,
  tokenizeWords,
} from './textUtils';
import { evaluateLocalChallenge, formatResolvedChallengeWords } from './challengeEngine';
import type { ChallengeSpec } from './challengeMatrix';
import type {
  AcousticAuditResult,
  AcousticMetricsInput,
  AnswerAuditResult,
  AskerAuditResult,
  CappedReason,
  ChallengeOutcome,
  CollocationIssue,
  FeedbackItem,
  GrammarIssue,
  SpellingFix,
  TopicCard,
  WritingAuditResult,
} from './types';

export const VOX_AUDIT_TIMEOUT_MS = 9500;
export const VOX_AUDIT_TIMEOUT_GOLD_MS = 9500;
export const VOX_AUDIT_TIMEOUT_SILVER_MS = 13500;

export function resolveAuditTimeoutMs(roomTier?: string | null): number {
  return String(roomTier || '').toLowerCase() === 'silver'
    ? VOX_AUDIT_TIMEOUT_SILVER_MS
    : VOX_AUDIT_TIMEOUT_GOLD_MS;
}
export const VOX_MIN_AUDIO_BYTES = 2048;
export const VOX_MIN_AUDIO_SEC = 0.5;
export const VOX_MAX_AUDIO_BYTES = 262_144; // 256 KB hard cap matching Worker v32.1

export const HLR_SKILL_ENUM = [
  'spelling',
  'pos_verb_slot',
  'missing_article',
  'collocation',
  'word_order',
  'tense_echo',
  'question_format',
  'incomplete_sentence',
  'spoken_insertions',
  'pace_fluency',
] as const;

export type HlrSkillKey = (typeof HLR_SKILL_ENUM)[number];

export type TurnRole = 'asker' | 'answerer';

export type TaskKind =
  | 'open'
  | 'tense_past'
  | 'tense_present'
  | 'tense_future'
  | 'present_continuous'
  | 'conditional_would'
  | 'negative_question'
  | 'must_include'
  | 'taboo_forbid';

export interface TaskSpec {
  kind: TaskKind;
  label: string;
  targetTense?: 'past_simple' | 'present_simple' | 'present_cont' | 'future';
  mustInclude?: string[];
  tabooWords?: string[];
  maxWriteSec?: number;
  maxSpeakSec?: number;
}

export interface TurnAuditAst {
  role: TurnRole;
  questionType?: 'wh_question' | 'yes_no' | 'invalid' | null;
  intentLabel?: string | null;
  auxiliary?: string | null;
  polarity: 'affirmative' | 'negative';
  detectedTense: string;
  contentLemmas: string[];
}

export interface TurnAuditFix {
  category:
    | 'pos'
    | 'grammar'
    | 'spelling'
    | 'collocation'
    | 'mechanics'
    | 'alignment'
    | 'topic'
    | 'incomplete_answer'
    | 'syntax';
  source?: string;
  wrong: string;
  fix: string;
  message: string;
  penalty?: number;
}

export type NoteCriterion =
  | 'grammar'
  | 'spelling'
  | 'pronunciation'
  | 'task'
  | 'pace'
  | 'praise';

export interface GeminiCompactAudit {
  sc: number;
  wr: number;
  sp: number;
  tp: number;
  qa: number;
  vm: number;
  ql?: 1 | 2 | 3 | 4;
  pw?: string[];
  fx: string[];
  up: string;
  tr: string;
  nt: string;
  nc?: NoteCriterion;
  er: string[];
  fl?: number;
  cr?: CappedReason | null;
  unsafe?: boolean;
  ch?: {
    id: string;
    cleared: boolean;
    note: string;
    bonusPts: number;
    coinMult: number;
  };
}

export interface TurnAuditRequest {
  contractVersion: '1.0';
  lang: 'en' | 'fr' | 'es';
  role: TurnRole;
  topic: TopicCard;
  roomLadder?: 'relaxed' | 'standard' | 'pro';
  roomTier?: 'silver' | 'gold';
  challenge?: ChallengeSpec | null;
  taskSpec?: TaskSpec;
  questionContext?: string;
  questionQuality?: 'valid' | 'weak' | 'backup';
  writtenText: string;
  spokenText: string;
  audioBlob?: Blob | null;
  audioMimeType?: string;
  roomCode?: string;
  round?: number;
  auditPass?: unknown;
  acoustics: AcousticMetricsInput;
  writeRemainingSec: number;
  writeTotalSec: number;
}

export interface TurnAuditResponse {
  ok: boolean;
  contractVersion: '1.0';
  engine: 'gemini-3.5-flash-lite' | 'pre-gate' | 'network-error';
  role: TurnRole;
  overallScore: number;
  ast: TurnAuditAst;
  topicScore: number;
  coherenceScore?: number;
  coherenceProbability?: number;
  taskPassed: boolean;
  taskNote: string | null;
  qaMatchScore?: number;
  writeScore: number;
  speakScore: number;
  voiceMatchPct: number;
  paceWpm: number;
  paceLabel: string;
  fixes: TurnAuditFix[];
  suggestedUpgrade: string | null;
  hlrFailedSkills?: HlrSkillKey[];
  preGateRejected?: boolean;
  timedOut?: boolean;
  networkError?: boolean;
  errorMessage?: string;
  errorCode?: string;
  rawAskerAudit?: AskerAuditResult;
  rawAnswerAudit?: AnswerAuditResult;
}

export interface ShadowCheckResult {
  ok: boolean;
  match: number;
  passed: boolean;
  tr: string;
  networkError?: boolean;
  error?: string;
}

const VALID_HLR_SET = new Set<string>(HLR_SKILL_ENUM);

export function resolveVoxAuditBaseUrl(): string {
  const raw = (import.meta.env?.VITE_VOX_AUDIT_URL as string | undefined) || '';
  return raw.trim().replace(/\/+$/, '');
}

export function computeQuickWpm(
  text: string,
  durationSec: number,
  activeSpeechSec?: number
): number {
  const words = tokenizeWords(text).length;
  if (words <= 0 || !Number.isFinite(durationSec) || durationSec < 0.5) return 0;
  // Speech Span WPM: trim leading/trailing silence while keeping natural internal pauses
  const spanSec =
    typeof activeSpeechSec === 'number' && Number.isFinite(activeSpeechSec) && activeSpeechSec >= 0.5
      ? Math.max(1.0, Math.min(durationSec, activeSpeechSec))
      : Math.max(1.0, durationSec);
  return Math.max(35, Math.min(240, Math.round((words / spanSec) * 60)));
}

function getCriterionNoteTitle(nc: NoteCriterion | undefined, overallScore: number, erClean: HlrSkillKey[]): string {
  switch (nc) {
    case 'grammar':
      return 'Grammar Note';
    case 'spelling':
      return 'Spelling Note';
    case 'pronunciation':
      return 'Pronunciation Note';
    case 'task':
      return 'Task Note';
    case 'pace':
      return 'Fluency Note';
    case 'praise':
      return 'Strong Delivery';
    default:
      if (overallScore >= 85 && erClean.length === 0) return 'Strong Delivery';
      if (erClean.includes('spelling')) return 'Spelling Note';
      if (erClean.includes('pace_fluency')) return 'Fluency Note';
      if (erClean.includes('spoken_insertions')) return 'Pronunciation Note';
      return 'Grammar Note';
  }
}

function classifyPaceLabel(wpm: number): {
  paceLabel: AcousticAuditResult['paceLabel'];
  paceHint: string;
} {
  if (wpm <= 0) return { paceLabel: 'No Speech', paceHint: 'No audio captured' };
  if (wpm < 90) return { paceLabel: 'Slow', paceHint: 'Try linking words smoothly' };
  if (wpm < 110) return { paceLabel: 'Steady', paceHint: 'Clear and measured' };
  if (wpm <= 155) return { paceLabel: 'Natural & Confident', paceHint: 'Target fluency band' };
  if (wpm <= 170) return { paceLabel: 'Brisk', paceHint: 'Slightly brisk' };
  return { paceLabel: 'Fast', paceHint: 'Slow down slightly' };
}

function buildQuickAst(role: TurnRole, text: string): TurnAuditAst {
  const tokens = tokenizeWords(text);
  const lower = String(text || '').toLowerCase();
  const auxMatch = /\b(do|does|did|is|are|was|were|have|has|had|will|would|can|could|should)\b/.exec(lower);
  const isNeg = /\b(not|n't|never|dont|didnt|doesnt|wont|cant)\b/.test(lower);
  let detectedTense = 'present_simple';
  if (/\b(did|was|were|yesterday|last\s+\w+|ago)\b/.test(lower)) detectedTense = 'past_simple';
  else if (/\b(will|going\s+to|tomorrow|next\s+\w+)\b/.test(lower)) detectedTense = 'future';
  else if (/\bwould\b/.test(lower)) detectedTense = 'conditional';
  else if (/\b(am|is|are)\s+[a-z]+ing\b/.test(lower)) detectedTense = 'present_cont';

  const isQuestion =
    /^(what|when|where|who|whom|whose|which|why|how|do|does|did|is|are|was|were|am|have|has|had|will|would|can|could|should)\b/.test(
      lower.trim()
    );

  return {
    role,
    questionType:
      role === 'asker'
        ? isQuestion
          ? /^(what|when|where|who|whom|whose|which|why|how)\b/.test(lower.trim())
            ? 'wh_question'
            : 'yes_no'
          : 'invalid'
        : null,
    intentLabel: null,
    auxiliary: auxMatch?.[1] || null,
    polarity: isNeg ? 'negative' : 'affirmative',
    detectedTense,
    contentLemmas: tokens.filter((t) => t.length >= 4),
  };
}

function buildAcousticResult(
  speakScore: number,
  wpm: number,
  hasAudio: boolean,
  longPauseCount = 0
): AcousticAuditResult {
  const { paceLabel, paceHint } = classifyPaceLabel(wpm);
  const safePauses = hasAudio ? Math.max(0, Math.round(longPauseCount || 0)) : 0;
  return {
    score: hasAudio ? speakScore : 0,
    wpm: hasAudio ? wpm : 0,
    paceScore: hasAudio ? speakScore : 0,
    fluencyScore: hasAudio ? speakScore : 0,
    voicedRatio: hasAudio ? 0.85 : 0,
    clarityScore: hasAudio ? speakScore : 0,
    pausePenalty: safePauses >= 3 ? 20 : safePauses === 2 ? 10 : 0,
    longPauseCount: safePauses,
    prosody: {
      score: hasAudio ? speakScore : 0,
      startF0Hz: 0,
      endF0Hz: 0,
      pitchVarianceRatio: 0,
      risingEnding: false,
      label: hasAudio ? 'Natural' : 'No Pitch',
    },
    paceLabel: hasAudio ? paceLabel : 'No Speech',
    paceHint,
  };
}

function buildPreGateResponse(
  req: TurnAuditRequest,
  reason: string,
  errorKey: HlrSkillKey,
  overallScore: number,
  qaMatchScore = 0,
  isUnsafe = false,
  isEmptyTurn = false
): TurnAuditResponse {
  const ast = buildQuickAst(req.role, req.writtenText);
  const issue: GrammarIssue = {
    code: errorKey === 'incomplete_sentence' ? 'incomplete_answer' : 'syntax',
    message: reason,
    penalty: Math.max(0, 100 - overallScore),
  };
  const writing: WritingAuditResult = {
    score: overallScore,
    grammarScore: overallScore,
    spellingScore: 100,
    mechanicsScore: 100,
    typeTokenRatio: 0,
    grammarIssues: [issue],
    issues: [reason],
    misspelledWords: [],
    spellingFixes: [],
    collocationFixes: [],
    correctedTokens: tokenizeWords(req.writtenText),
    correctedText: req.writtenText,
    suggestedFix: null,
    suggestedUpgrade: null,
  };
  const acoustic = buildAcousticResult(0, 0, false);
  const feedbackItems: FeedbackItem[] = [{ kind: 'grammar', title: 'Quick Check', detail: reason }];
  const turnSkills = { failedSkills: [errorKey], passedSkills: [] as string[] };
  const topicRes = {
    score: 0,
    coreHits: [] as string[],
    contextHits: [] as string[],
    contentWordCount: tokenizeWords(req.writtenText).length,
    depthRatio: 0,
    onTopic: false,
  };

  const baseCommon = {
    overallScore,
    topic: topicRes,
    writing,
    voiceMatchPct: 0,
    alignments: [],
    wordDiffs: [],
    extraSpokenWords: [],
    acoustic,
    speechMode: 'text_only' as const,
    timeBonus: 0,
    transcriptUsed: '',
    feedbackItems,
    tip: reason,
    engine: 'pre-gate',
    coherenceProbability: 0.25,
    cappedReason: isEmptyTurn ? ('empty_turn' as const) : ('low_task' as const),
    timedOut: isEmptyTurn || undefined,
    unsafe: isUnsafe || undefined,
    turnSkills,
  };

  const rawAskerAudit: AskerAuditResult | undefined =
    req.role === 'asker'
      ? {
          ...baseCommon,
          gate: {
            passed: false,
            reason,
            wordCount: tokenizeWords(req.writtenText).length,
            questionKind: 'invalid',
            hasQuestionSyntax: false,
            hasTrailingQuestionMark: req.writtenText.trim().endsWith('?'),
            entropy: 0,
            duplicateRatio: 0,
          },
          crossModalRepairs: [],
        }
      : undefined;

  const rawAnswerAudit: AnswerAuditResult | undefined =
    req.role === 'answerer'
      ? {
          ...baseCommon,
          qaMatchScore,
          qaTypeLabel: qaMatchScore <= 25 ? 'Echo Guard' : 'Direct',
          qaNote: reason,
        }
      : undefined;

  return {
    ok: true,
    contractVersion: '1.0',
    engine: 'pre-gate',
    role: req.role,
    overallScore,
    ast,
    topicScore: 0,
    coherenceScore: 25,
    coherenceProbability: 0.25,
    taskPassed: false,
    taskNote: reason,
    qaMatchScore: req.role === 'answerer' ? qaMatchScore : undefined,
    writeScore: overallScore,
    speakScore: 0,
    voiceMatchPct: 0,
    paceWpm: 0,
    paceLabel: 'No Speech',
    fixes: [
      {
        category: errorKey === 'incomplete_sentence' ? 'incomplete_answer' : 'syntax',
        source: 'pre-gate',
        wrong: '',
        fix: '',
        message: reason,
      },
    ],
    suggestedUpgrade: null,
    hlrFailedSkills: [errorKey],
    preGateRejected: true,
    timedOut: isEmptyTurn || undefined,
    rawAskerAudit,
    rawAnswerAudit,
  };
}

/**
 * 0-Token Pre-Gate (<0.1ms): blocks empty/short text, keyboard mash, and verbatim echoes
 * BEFORE spending any bandwidth or Gemini tokens.
 * Blank, <3 word, bare "idk", gibberish, unsafe, and echo turns ALWAYS score 0 points.
 */
export function runZeroTokenPreGate(req: TurnAuditRequest): TurnAuditResponse | null {
  const hasUsableAudio = Boolean(
    req.audioBlob &&
      req.audioBlob.size >= VOX_MIN_AUDIO_BYTES &&
      (req.acoustics?.durationSec || 0) >= VOX_MIN_AUDIO_SEC
  );
  if (!String(req.writtenText || '').trim() && !hasUsableAudio) {
    return buildPreGateResponse(
      req,
      'No response submitted.',
      'incomplete_sentence',
      0,
      0,
      false,
      true
    );
  }
  const stage0 = runStage0TextGate({
    role: req.role,
    text: req.writtenText,
    questionContext: req.questionContext,
    enforceConfirmMin: false,
  });
  if (stage0.ok) return null;

  const reason = stage0.reason || 'Please write a clear English sentence before locking.';
  if (stage0.code === 'too_short' || stage0.code === 'bare_idk') {
    const emptyLike = tokenizeWords(req.writtenText).length === 0;
    return buildPreGateResponse(req, reason, 'incomplete_sentence', 0, 0, false, emptyLike);
  }
  if (stage0.code === 'unsafe' || stage0.code === 'url_promo') {
    return buildPreGateResponse(req, reason, 'word_order', 0, 0, stage0.code === 'unsafe', false);
  }
  if (stage0.code === 'echo') {
    return buildPreGateResponse(req, reason, 'word_order', 0, 0, false, false);
  }
  if (stage0.code === 'not_question') {
    return buildPreGateResponse(req, reason, 'question_format', 0, 0, false, false);
  }
  return buildPreGateResponse(req, reason, 'word_order', 0, 0, false, false);
}

export function extractGeminiFixPairs(fxList: string[] = []): Array<{ wrong: string; fix: string }> {
  const out: Array<{ wrong: string; fix: string }> = [];
  for (const raw of fxList) {
    const idx = String(raw || '').indexOf('->');
    if (idx <= 0) continue;
    const wrong = raw.slice(0, idx).trim();
    const rawFix = raw.slice(idx + 2).trim();
    if (!wrong) continue;
    if (isRemovalFix(rawFix)) {
      out.push({ wrong, fix: '' });
    } else if (wrong.toLowerCase() !== rawFix.toLowerCase()) {
      out.push({ wrong, fix: rawFix });
    }
    if (out.length >= 6) break;
  }
  return out;
}

/**
 * Pure adapter mapping Gemini's compact JSON into TurnAuditResponse + legacy UI view models.
 * Preserves RoundVerdictView, RoundClashView, MatchFinishView, GhostDuelShell & HLR seamlessly.
 */
export function adaptGeminiAuditToTurnResponse(
  gemini: GeminiCompactAudit,
  req: TurnAuditRequest
): TurnAuditResponse {
  const clamp = (v: unknown, lo = 0, hi = 100) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : lo;
  };

  const hasAudio = Boolean(
    req.audioBlob &&
      req.audioBlob.size >= VOX_MIN_AUDIO_BYTES &&
      (req.acoustics?.durationSec || 0) >= VOX_MIN_AUDIO_SEC
  );
  const rawTr = hasAudio ? String(gemini.tr || '').trim() : '';
  const nonSpeech = hasAudio && isNonSpeechTranscript(rawTr);
  const effectiveDuration = req.acoustics?.durationSec || 0;
  const effectiveSpan = req.acoustics?.activeSpeechSec || effectiveDuration;
  const paceWpm =
    hasAudio && !nonSpeech
      ? computeQuickWpm(rawTr || req.writtenText, effectiveDuration, effectiveSpan)
      : 0;

  const overallScore = clamp(gemini.sc);
  const writeScore = clamp(gemini.wr);
  const speakScore = hasAudio && !nonSpeech ? clamp(gemini.sp) : 0;
  const topicScore = clamp(gemini.tp);
  const qaMatchScore = req.role === 'answerer' ? clamp(gemini.qa) : undefined;
  const voiceMatchPct = hasAudio && !nonSpeech ? clamp(gemini.vm) : 0;
  const transcriptUsed = hasAudio ? rawTr : '';

  const erClean: HlrSkillKey[] = [];
  for (const k of Array.isArray(gemini.er) ? gemini.er : []) {
    const s = String(k || '').trim();
    if (VALID_HLR_SET.has(s) && !erClean.includes(s as HlrSkillKey)) {
      erClean.push(s as HlrSkillKey);
      if (erClean.length >= 2) break;
    }
  }

  const fixPairs = extractGeminiFixPairs(gemini.fx);
  const spellingFixes: SpellingFix[] = [];
  const collocationFixes: CollocationIssue[] = [];
  const grammarIssues: GrammarIssue[] = [];
  const fixes: TurnAuditFix[] = [];

  for (const pair of fixPairs) {
    if (isRemovalFix(pair.fix)) {
      grammarIssues.push({
        code: 'extra_article',
        message: `Remove "${pair.wrong}".`,
        suggestion: `${pair.wrong}->(remove)`,
        penalty: 8,
      });
      fixes.push({
        category: 'grammar',
        source: 'gemini',
        wrong: pair.wrong,
        fix: '(remove)',
        message: `${pair.wrong} -> (remove)`,
      });
      continue;
    }
    const isSingleWordTypo =
      !pair.wrong.includes(' ') &&
      !pair.fix.includes(' ') &&
      erClean.includes('spelling');
    if (isSingleWordTypo) {
      spellingFixes.push({ wrote: pair.wrong, fix: pair.fix, distance: 1 });
      fixes.push({
        category: 'spelling',
        source: 'gemini',
        wrong: pair.wrong,
        fix: pair.fix,
        message: `${pair.wrong} -> ${pair.fix}`,
      });
    } else {
      collocationFixes.push({
        wrong: pair.wrong,
        fix: pair.fix,
        message: `${pair.wrong} -> ${pair.fix}`,
        penalty: 10,
      });
      fixes.push({
        category: 'collocation',
        source: 'gemini',
        wrong: pair.wrong,
        fix: pair.fix,
        message: `${pair.wrong} -> ${pair.fix}`,
      });
    }
  }

  if (erClean.includes('incomplete_sentence')) {
    grammarIssues.push({
      code: 'incomplete_answer',
      message: gemini.nt || 'Write a fuller sentence with a subject and verb.',
      penalty: 50,
    });
  }

  const normCmp = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  const rawUpgrade = String(gemini.up || '').trim();
  const minModelWords = req.role === 'answerer' ? 6 : 3;
  const rawUpgradeWordCount = tokenizeWords(rawUpgrade).length;
  // Keep any real, complete model sentence (>=6 words for answerer, >=3 for asker) even on incomplete_sentence;
  // only suppress short/broken upgrade lines (e.g. "Yes very good.")!
  const suggestedUpgrade =
    rawUpgrade &&
    rawUpgradeWordCount >= minModelWords &&
    normCmp(rawUpgrade) !== normCmp(req.writtenText)
      ? rawUpgrade
      : null;

  const passedSkills: string[] = [];
  if (writeScore >= 90) {
    if (!erClean.includes('spelling')) passedSkills.push('spelling');
    if (!erClean.includes('pos_verb_slot')) passedSkills.push('pos_verb_slot');
  }
  if (hasAudio && voiceMatchPct >= 90 && !erClean.includes('spoken_insertions')) {
    passedSkills.push('spoken_insertions');
  }
  if (paceWpm >= 105 && paceWpm <= 165 && !erClean.includes('pace_fluency')) {
    passedSkills.push('pace_fluency');
  }
  if (req.role === 'answerer' && (qaMatchScore ?? 0) >= 75 && !erClean.includes('tense_echo')) {
    passedSkills.push('tense_echo');
  }
  const turnSkills = { failedSkills: erClean, passedSkills };

  const note = String(gemini.nt || '').trim();
  const feedbackItems: FeedbackItem[] = [];
  if (note) {
    const resolvedNc = gemini.nc;
    const kind: FeedbackItem['kind'] =
      resolvedNc === 'praise' || (overallScore >= 85 && erClean.length === 0 && !resolvedNc)
        ? 'praise'
        : resolvedNc === 'pronunciation'
        ? 'pronunciation'
        : resolvedNc === 'task'
        ? 'topic'
        : resolvedNc === 'pace'
        ? 'pace'
        : resolvedNc === 'spelling' || erClean.includes('spelling')
        ? 'collocation'
        : 'grammar';
    feedbackItems.push({
      kind,
      title: getCriterionNoteTitle(resolvedNc, overallScore, erClean),
      detail: note,
    });
  }

  const acoustic = buildAcousticResult(
    speakScore,
    paceWpm,
    hasAudio && !nonSpeech,
    req.acoustics?.longPauseCount ?? 0
  );
  if (hasAudio && !nonSpeech && typeof gemini.fl === 'number' && Number.isFinite(gemini.fl)) {
    acoustic.fluencyScore = clamp(gemini.fl);
  }
  const lcsResult = hasAudio
    ? buildOrderedLcsAlignments(req.writtenText, transcriptUsed, fixPairs)
    : { alignments: [], extraSpokenWords: [] };
  const alignments = lcsResult.alignments;
  const extraSpokenWords = lcsResult.extraSpokenWords;
  const words = tokenizeWords(req.writtenText);
  const uniqueCount = new Set(words).size;
  const writing: WritingAuditResult = {
    score: writeScore,
    grammarScore: writeScore,
    spellingScore: erClean.includes('spelling') ? Math.max(40, writeScore) : Math.max(writeScore, 90),
    mechanicsScore: writeScore,
    typeTokenRatio: words.length > 0 ? Number((uniqueCount / words.length).toFixed(2)) : 0,
    grammarIssues,
    issues: note ? [note] : [],
    misspelledWords: spellingFixes.map((f) => f.wrote),
    spellingFixes,
    collocationFixes,
    correctedTokens: words,
    correctedText: suggestedUpgrade || req.writtenText,
    suggestedFix: suggestedUpgrade,
    suggestedUpgrade,
  };

  const topicRes = {
    score: topicScore,
    coreHits: [],
    contextHits: [],
    contentWordCount: words.length,
    depthRatio: Math.min(1, Number((words.length / 6).toFixed(2))),
    onTopic: topicScore >= 50,
  };

  const ast = buildQuickAst(req.role, req.writtenText);
  const cohProb = Number(Math.max(0.1, Math.min(0.99, writeScore / 100)).toFixed(3));
  const speechMode = hasAudio ? ('gemini_audio' as const) : ('text_only' as const);

  const rawQl = Math.round(Number(gemini.ql || 0));
  const baseQl: 1 | 2 | 3 | 4 =
    rawQl >= 1 && rawQl <= 4
      ? (rawQl as 1 | 2 | 3 | 4)
      : erClean.includes('incomplete_sentence') || writeScore < 50
      ? 1
      : writeScore < 72
      ? 2
      : writeScore < 90
      ? 3
      : 4;
  // Deterministic client mirror: closed Yes/No asker questions never show L3/L4
  const qualityLevel: 1 | 2 | 3 | 4 =
    req.role === 'asker' && ast.questionType === 'yes_no' && baseQl > 2 ? 2 : baseQl;
  const wrongFxSet = new Set<string>();
  for (const pair of fixPairs) {
    for (const t of tokenizeWords(pair.wrong)) wrongFxSet.add(t);
  }
  const modelTokenSet = new Set(suggestedUpgrade ? tokenizeWords(suggestedUpgrade) : []);
  const pronunciationWords =
    hasAudio && !nonSpeech && Array.isArray(gemini.pw)
      ? gemini.pw
          .map((w) => String(w || '').toLowerCase().replace(/[^a-z']/g, '').trim())
          .filter(
            (w) =>
              w.length >= 2 &&
              !wrongFxSet.has(w) &&
              (modelTokenSet.size === 0 || modelTokenSet.has(w))
          )
          .slice(0, 2)
      : [];

  const challengeOutcome: ChallengeOutcome | null =
    req.challenge && gemini.ch
      ? {
          id: req.challenge.id,
          tier: req.challenge.tier,
          title: req.challenge.title,
          cleared: Boolean(gemini.ch.cleared),
          note: String(gemini.ch.note || '').trim(),
          bonusPts: Math.max(0, Number(gemini.ch.bonusPts || 0)),
          coinMultiplier: Math.max(1.0, Math.min(1.75, Number(gemini.ch.coinMult || 1.0))),
        }
      : null;

  const commonRaw = {
    overallScore,
    topic: topicRes,
    writing,
    voiceMatchPct,
    alignments,
    wordDiffs: [],
    extraSpokenWords,
    acoustic,
    speechMode,
    timeBonus: 0,
    transcriptUsed,
    feedbackItems,
    tip: note || 'Ready for the next round.',
    engine: 'gemini-3.5-flash-lite',
    coherenceProbability: cohProb,
    qualityLevel,
    cappedReason: gemini.cr ?? (hasAudio ? null : 'no_audio'),
    unsafe: Boolean(gemini.unsafe),
    pronunciationWords,
    challengeOutcome,
    turnSkills,
  };

  const rawAskerAudit: AskerAuditResult | undefined =
    req.role === 'asker'
      ? {
          ...commonRaw,
          gate: {
            passed: !erClean.includes('question_format') && overallScore >= 30,
            reason: erClean.includes('question_format') ? note || 'Start with a valid question.' : null,
            wordCount: words.length,
            questionKind: ast.questionType === 'wh_question' ? 'wh' : ast.questionType === 'yes_no' ? 'yes_no' : 'invalid',
            hasQuestionSyntax: ast.questionType !== 'invalid',
            hasTrailingQuestionMark: req.writtenText.trim().endsWith('?'),
            entropy: 3,
            duplicateRatio: 0,
          },
          crossModalRepairs: [],
        }
      : undefined;

  const rawAnswerAudit: AnswerAuditResult | undefined =
    req.role === 'answerer'
      ? {
          ...commonRaw,
          qaMatchScore: qaMatchScore ?? 0,
          qaTypeLabel: (qaMatchScore ?? 0) <= 30 ? 'Off-Target' : 'Direct',
          qaNote: note || 'Evaluated by Gemini.',
          tenseMismatch: erClean.includes('tense_echo'),
        }
      : undefined;

  return {
    ok: true,
    contractVersion: '1.0',
    engine: 'gemini-3.5-flash-lite',
    role: req.role,
    overallScore,
    ast,
    topicScore,
    coherenceScore: writeScore,
    coherenceProbability: cohProb,
    taskPassed: erClean.length === 0 || overallScore >= 70,
    taskNote: note || null,
    qaMatchScore,
    writeScore,
    speakScore,
    voiceMatchPct,
    paceWpm,
    paceLabel: acoustic.paceLabel,
    fixes,
    suggestedUpgrade,
    hlrFailedSkills: erClean,
    rawAskerAudit,
    rawAnswerAudit,
  };
}

function sanitizeClientError(rawError: string, status: number): {
  message: string;
  code: string;
} {
  const txt = String(rawError || '').trim();
  // NEVER leak raw Google JSON / stack payloads to the player UI
  const looksRawJson = txt.startsWith('{') || txt.includes('"error"') || txt.includes('models/gemini');
  if (status === 404 || looksRawJson) {
    return {
      code: 'ERR_MODEL',
      message: 'Grading service temporarily unavailable — tap Retry.',
    };
  }
  if (status === 400) {
    return { code: 'ERR_BAD_REQ', message: 'Audio format or request rejected — record again.' };
  }
  if (status === 401 || status === 403) {
    return { code: 'ERR_AUTH', message: 'Session expired — reload the Mini App.' };
  }
  if (status === 429) {
    return { code: 'ERR_RATE', message: 'Server busy — wait a moment and tap Retry.' };
  }
  if (status === 504) {
    return { code: 'ERR_TIMEOUT', message: 'Request timed out — tap Retry.' };
  }
  if (!txt || txt.length > 96) {
    return { code: 'ERR_NET', message: 'Could not reach grading server — tap Retry.' };
  }
  return { code: 'ERR_NET', message: txt };
}

function buildNetworkErrorResponse(
  req: TurnAuditRequest,
  message: string,
  errorCode = 'ERR_NET'
): TurnAuditResponse {
  return {
    ok: false,
    contractVersion: '1.0',
    engine: 'network-error',
    role: req.role,
    overallScore: 0,
    ast: buildQuickAst(req.role, req.writtenText),
    topicScore: 0,
    taskPassed: false,
    taskNote: message,
    writeScore: 0,
    speakScore: 0,
    voiceMatchPct: 0,
    paceWpm: 0,
    paceLabel: 'No Speech',
    fixes: [],
    suggestedUpgrade: null,
    networkError: true,
    errorMessage: message,
    errorCode,
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function postAuditForm(
  endpoint: string,
  form: FormData,
  initData: string,
  timeoutMs: number = VOX_AUDIT_TIMEOUT_GOLD_MS
): Promise<{ ok: boolean; status: number; code?: string; json?: Record<string, unknown>; error?: string }> {
  const headers: Record<string, string> = {};
  if (initData) headers['X-Telegram-Init-Data'] = initData;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const resp = await fetchWithTimeout(
        endpoint,
        { method: 'POST', headers, body: form },
        timeoutMs
      );
      if (resp.ok) {
        const stHeader = resp.headers.get('server-timing');
        const xtHeader = resp.headers.get('x-audit-timing');
        if (stHeader || xtHeader) {
          console.debug('[vox-audit] timing', xtHeader || stHeader);
        }
        const json = (await resp.json()) as Record<string, unknown>;
        return { ok: true, status: resp.status, json };
      }
      if (resp.status >= 500 && attempt === 0) {
        await new Promise((r) => setTimeout(r, 400 + Math.floor(Math.random() * 200)));
        continue;
      }
      if (resp.status === 429 && attempt === 0) {
        await new Promise((r) => setTimeout(r, 1200));
        continue;
      }
      const errJson = (await resp.json().catch(() => ({}))) as { error?: string; code?: string };
      const clean = sanitizeClientError(errJson.error || '', resp.status);
      return {
        ok: false,
        status: resp.status,
        code: errJson.code || clean.code,
        error: clean.message,
      };
    } catch (err) {
      const timedOut = err instanceof Error && err.name === 'AbortError';
      if (timedOut) {
        return {
          ok: false,
          status: 504,
          code: 'ERR_TIMEOUT',
          error: 'Connection timed out — tap Retry.',
        };
      }
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
      return {
        ok: false,
        status: 0,
        code: 'ERR_NET',
        error: 'Could not reach grading server — tap Retry.',
      };
    }
  }
  return { ok: false, status: 0, code: 'ERR_NET', error: 'Could not reach grading server — tap Retry.' };
}

/**
 * Single clean async audit path:
 *   1) Zero-Token Pre-Gate (<0.1ms)
 *   2) multipart/form-data upload to Cloudflare Worker (workers/vox-audit) -> Gemini 3.5 Flash-Lite
 *   3) AbortController(8500ms) + 1 retry on 5xx/429 + clean error state (never hangs or fakes scores)
 */
export async function auditTurnAsync(req: TurnAuditRequest): Promise<TurnAuditResponse> {
  const preGate = runZeroTokenPreGate(req);
  if (preGate) return preGate;

  const baseUrl = resolveVoxAuditBaseUrl();
  if (!baseUrl) {
    return buildNetworkErrorResponse(
      req,
      'Audit service URL is not configured (VITE_VOX_AUDIT_URL).'
    );
  }

  const form = new FormData();
  form.set('mode', 'audit');
  form.set('role', req.role);
  form.set('topicId', req.topic.id);
  form.set('topicTitle', req.topic.title);
  const effectiveLadder = req.roomLadder || req.topic.ladder;
  if (effectiveLadder) form.set('roomLadder', effectiveLadder);
  const topicDomainRaw = req.topic.isCustomIdea
    ? String(req.topic.category || req.topic.domain || 'Custom')
    : String(req.topic.domain || req.topic.category || '');
  const topicDomain = topicDomainRaw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 40);
  if (topicDomain) form.set('topicDomain', topicDomain);
  if (req.topic.cefr) form.set('topicCefr', req.topic.cefr);
  const topicAngle = String(req.topic.angle || req.topic.ideaPrompt || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 80);
  if (topicAngle) form.set('topicAngle', topicAngle);
  form.set('writtenText', req.writtenText.trim());
  if (req.role === 'answerer' && req.questionContext) {
    form.set('questionContext', req.questionContext.trim());
    if (req.questionQuality) form.set('questionQuality', req.questionQuality);
  }
  if (req.roomCode) form.set('roomCode', req.roomCode);
  if (req.round) form.set('round', String(req.round));
  if (req.auditPass && typeof req.auditPass === 'object') {
    form.set('auditPass', JSON.stringify(req.auditPass));
  }

  if (req.challenge) {
    const localEval = evaluateLocalChallenge({
      challenge: req.challenge,
      role: req.role,
      text: req.writtenText,
      topic: req.topic,
    });
    const resolvedWords = formatResolvedChallengeWords(req.challenge, req.topic);
    const baseRuleText =
      req.challenge.geminiPromptRule ||
      (req.role === 'asker' ? req.challenge.askerRule : req.challenge.answererRule);
    const ruleText = resolvedWords ? `${baseRuleText} (${resolvedWords})` : baseRuleText;
    const failHintText = !localEval.passed
      ? localEval.label
      : req.role === 'asker'
      ? req.challenge.askerRule
      : req.challenge.answererRule;
    form.set('chId', req.challenge.id);
    form.set('chTitle', req.challenge.title);
    form.set('chTier', String(req.challenge.tier));
    form.set('chRule', ruleText.slice(0, 140));
    if (resolvedWords) form.set('chResolvedWords', resolvedWords.slice(0, 64));
    form.set('chFailHint', failHintText);
    form.set('chVerifier', req.challenge.verifier);
    form.set('chLocalPass', localEval.passed ? '1' : '0');
    form.set('chCoinMult', String(req.challenge.coinMultiplier));
  }

  const durationSec = Math.max(0, req.acoustics?.durationSec || 0);
  const activeSpeechSec = Math.max(0, req.acoustics?.activeSpeechSec || durationSec);
  const hasUsableAudio = Boolean(
    req.audioBlob &&
      req.audioBlob.size >= VOX_MIN_AUDIO_BYTES &&
      req.audioBlob.size <= VOX_MAX_AUDIO_BYTES &&
      durationSec >= VOX_MIN_AUDIO_SEC
  );
  form.set('durationSec', durationSec.toFixed(2));
  form.set('wpm', String(hasUsableAudio ? computeQuickWpm(req.writtenText, durationSec, activeSpeechSec) : 0));
  if (hasUsableAudio && req.acoustics) {
    form.set('activeSec', activeSpeechSec.toFixed(2));
    form.set('longPauses', String(Math.max(0, Math.round(req.acoustics.longPauseCount || 0))));
    form.set('pauseRatio', Math.max(0, Math.min(1, req.acoustics.pauseRatio ?? 1)).toFixed(2));
    form.set('avgDbfs', String(Math.round(req.acoustics.avgRmsDbfs ?? -65)));
  }

  if (hasUsableAudio && req.audioBlob) {
    const ext = pickAudioUploadExt(req.audioMimeType || req.audioBlob.type || '');
    form.set('audioMime', req.audioMimeType || req.audioBlob.type || 'audio/webm');
    form.set('audio', req.audioBlob, `turn.${ext}`);
  }

  const initData = getTelegramWebApp()?.initData || '';
  const passTier =
    req.auditPass && typeof req.auditPass === 'object'
      ? (req.auditPass as { tier?: string }).tier
      : undefined;
  const effectiveTier = req.roomTier || (passTier === 'gold' ? 'gold' : passTier === 'silver' ? 'silver' : undefined);
  const timeoutMs = resolveAuditTimeoutMs(effectiveTier);
  const res = await postAuditForm(`${baseUrl}/audit-turn`, form, initData, timeoutMs);
  if (!res.ok || !res.json?.ok || !res.json?.result) {
    return buildNetworkErrorResponse(
      req,
      res.error || 'Grading service temporarily unavailable — tap Retry.',
      res.code || 'ERR_NET'
    );
  }

  return adaptGeminiAuditToTurnResponse(res.json.result as GeminiCompactAudit, req);
}

/**
 * Micro Shadow Recovery verification via Cloudflare Worker mode="shadow" (<=36 output tokens).
 */
export function pickAudioUploadExt(rawMime: string): string {
  const m = String(rawMime || '').toLowerCase();
  if (m.includes('wav')) return 'wav';
  if (m.includes('mp4') || m.includes('m4a') || m.includes('aac')) return 'm4a';
  if (m.includes('ogg')) return 'ogg';
  if (m.includes('mpeg') || m.includes('mp3')) return 'mp3';
  return 'webm';
}

export async function verifyShadowSpeechAsync(params: {
  targetText: string;
  audioBlob: Blob | null;
  audioMimeType?: string;
  durationSec: number;
  roomCode?: string;
  round?: number;
}): Promise<ShadowCheckResult> {
  if (!params.audioBlob || params.audioBlob.size < VOX_MIN_AUDIO_BYTES || params.durationSec < 0.4) {
    return {
      ok: false,
      match: 0,
      passed: false,
      tr: '',
      error: 'Speak a little louder and try again.',
    };
  }
  if (params.audioBlob.size > VOX_MAX_AUDIO_BYTES) {
    return {
      ok: false,
      match: 0,
      passed: false,
      tr: '',
      error: 'Clip too long — say the line once clearly.',
    };
  }

  const baseUrl = resolveVoxAuditBaseUrl();
  if (!baseUrl) {
    return {
      ok: false,
      match: 0,
      passed: false,
      tr: '',
      networkError: true,
      error: 'Audit service URL is not configured.',
    };
  }

  const form = new FormData();
  form.set('mode', 'shadow');
  form.set('targetText', params.targetText.trim());
  form.set('durationSec', Math.min(12, Math.max(0.4, params.durationSec)).toFixed(2));
  if (params.roomCode) form.set('roomCode', params.roomCode);
  if (params.round) form.set('round', String(params.round));
  const ext = pickAudioUploadExt(params.audioMimeType || params.audioBlob.type || '');
  form.set('audioMime', params.audioMimeType || params.audioBlob.type || 'audio/webm');
  form.set('audio', params.audioBlob, `shadow.${ext}`);

  const initData = getTelegramWebApp()?.initData || '';
  const res = await postAuditForm(`${baseUrl}/audit-turn`, form, initData, VOX_AUDIT_TIMEOUT_GOLD_MS);
  if (!res.ok || !res.json?.ok) {
    return {
      ok: false,
      match: 0,
      passed: false,
      tr: '',
      networkError: true,
      error: res.error || 'Could not verify speech. Tap to retry.',
    };
  }

  const match = Math.max(0, Math.min(100, Math.round(Number(res.json.match || 0))));
  const passed = Boolean(res.json.passed) || match >= 85;
  return {
    ok: true,
    match,
    passed,
    tr: String(res.json.tr || '').trim(),
  };
}

export interface QuestionTtsBytesResult {
  ok: boolean;
  bytes?: ArrayBuffer;
  status?: number;
  code?: string;
  error?: string;
}

/**
 * Fetches clear spoken question audio (MP3 ArrayBuffer) from POST /tts-question for Web Audio API playback.
 * Strictly passes raw questionText ONLY — never rewrites or fixes.
 * Logs status/code on failures via console.debug (never silently swallows 403/503!).
 */
export async function fetchQuestionTtsArrayBuffer(
  rawQuestionText: string,
  opts?: {
    roomCode?: string;
    round?: number;
    auditPass?: unknown;
    signal?: AbortSignal;
  }
): Promise<QuestionTtsBytesResult> {
  const cleaned = String(rawQuestionText || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
  if (!cleaned || !/[a-z0-9]/i.test(cleaned)) {
    return { ok: false, status: 0, code: 'EMPTY_TEXT' };
  }

  const baseUrl = resolveVoxAuditBaseUrl();
  if (!baseUrl) {
    console.debug('[tts-question] missing_base_url');
    return { ok: false, status: 0, code: 'MISSING_URL' };
  }
  const initData = getTelegramWebApp()?.initData || '';

  const localCtrl = new AbortController();
  const timeout = window.setTimeout(() => localCtrl.abort(), 8000);
  const onOuterAbort = () => localCtrl.abort();
  opts?.signal?.addEventListener('abort', onOuterAbort, { once: true });

  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const resp = await fetch(`${baseUrl}/tts-question`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(initData ? { 'X-Telegram-Init-Data': initData } : {}),
          },
          body: JSON.stringify({
            text: cleaned,
            roomCode: opts?.roomCode,
            round: opts?.round,
            auditPass: opts?.auditPass,
          }),
          signal: localCtrl.signal,
        });
        if (!resp.ok) {
          let code = '';
          let error = '';
          try {
            const errJson = (await resp.json()) as { code?: string; error?: string };
            code = String(errJson.code || '');
            error = String(errJson.error || '');
          } catch {
            // non-JSON error body
          }
          if (resp.status === 503 && attempt === 0 && !opts?.signal?.aborted) {
            await new Promise((r) => window.setTimeout(r, 350));
            continue;
          }
          console.debug('[tts-question] failed', resp.status, code || 'HTTP_ERR', error);
          return { ok: false, status: resp.status, code: code || `HTTP_${resp.status}`, error };
        }
        const cType = String(resp.headers.get('content-type') || '').toLowerCase();
        if (!cType.includes('audio')) {
          console.debug('[tts-question] bad_content_type', resp.status, cType);
          return { ok: false, status: resp.status, code: 'BAD_CONTENT_TYPE' };
        }
        const bytes = await resp.arrayBuffer();
        if (bytes.byteLength <= 256 || opts?.signal?.aborted) {
          if (!opts?.signal?.aborted) console.debug('[tts-question] empty_audio', resp.status, bytes.byteLength);
          return { ok: false, status: resp.status, code: opts?.signal?.aborted ? 'ABORTED' : 'EMPTY_AUDIO' };
        }
        return { ok: true, bytes, status: resp.status };
      } catch (err) {
        const aborted = err instanceof Error && err.name === 'AbortError';
        if (!aborted && attempt === 0 && !opts?.signal?.aborted) {
          await new Promise((r) => window.setTimeout(r, 350));
          continue;
        }
        if (!aborted) {
          console.debug('[tts-question] network_error', err instanceof Error ? err.message : String(err));
        }
        return { ok: false, status: 0, code: aborted ? 'ABORTED' : 'NETWORK_ERR' };
      }
    }
    return { ok: false, status: 0, code: 'NETWORK_ERR' };
  } finally {
    window.clearTimeout(timeout);
    opts?.signal?.removeEventListener('abort', onOuterAbort);
  }
}

/**
 * Fetches clear spoken question audio (MP3 ObjectURL) from POST /tts-question.
 * Kept for backwards compatibility — AnswererStageView v2.9.2 prefers fetchQuestionTtsArrayBuffer + Web Audio API.
 */
export async function fetchQuestionTtsBlobUrl(
  rawQuestionText: string,
  opts?: {
    roomCode?: string;
    round?: number;
    auditPass?: unknown;
    signal?: AbortSignal;
  }
): Promise<string | null> {
  const res = await fetchQuestionTtsArrayBuffer(rawQuestionText, opts);
  if (!res.ok || !res.bytes) return null;
  const blob = new Blob([res.bytes], { type: 'audio/mpeg' });
  return URL.createObjectURL(blob);
}
