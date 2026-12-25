// Pure Local 5-Gate Answerer Auditing Engine for VoxDuel (Revision 25C)
// Gate 1: Q-Match (incl. CHOICE, strict TIME, terse YES_NO guard)
// Gate 2: Anti-Echo / Novelty Ratio (< 0.35 triggers explicit Echo Penalty)
// Gate 3: AnswerAST (declarative check + Tense Echo Rule + SymSpell + POS + Collocations)
// Gate 4: Smooth Sigmoid Topic Gate + Context Continuity
// Gate 5: Strict WER (S + D + I) + Pace + Fluency + Honesty Cap + Depth Bonus
// Zero Cloudflare AI, zero emojis, deterministic <5 ms runtime.
import {
  detectAnswerTense,
  extractAnswerTurnContext,
  type LegacyQuestionIntentType,
} from './answerIntent';
import { auditCollocations } from './collocationAudit';
import {
  NOUN_TO_VERB_TRAP,
  tokenizeWords,
} from './grammarAudit';
import {
  alignSpokenWords,
  computeAcousticScore,
  computeComplexClauseBonus,
  computeSmoothTopicFactor,
  computeTimeBonus,
  dedupeSpeechTranscript,
  lemmatizeLite,
  scoreTopicRelevance,
} from './speechScoring';
import { spellCheckText } from './spellCheck';
import type {
  AcousticMetricsInput,
  AnswerAuditResult,
  CollocationIssue,
  FeedbackItem,
  GrammarIssue,
  SpeechScoringMode,
  SpellingFix,
  TopicCard,
  WordAlignment,
  WordDiffItem,
  WritingAuditResult,
} from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export type QuestionIntentType = LegacyQuestionIntentType;

export function detectQuestionIntent(questionText: string): {
  intent: QuestionIntentType;
  label: string;
} {
  const ctx = extractAnswerTurnContext(questionText);
  return { intent: ctx.legacyIntent, label: ctx.intentLabel };
}

const ANSWER_STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from',
  'is', 'are', 'was', 'were', 'am', 'be', 'been', 'being', 'do', 'does', 'did',
  'you', 'your', 'i', 'my', 'me', 'we', 'our', 'they', 'their', 'he', 'she', 'it', 'its',
  'this', 'that', 'these', 'those', 'what', 'when', 'where', 'why', 'how', 'who', 'which',
  'would', 'could', 'should', 'can', 'will', 'shall', 'may', 'might', 'have', 'has', 'had',
  'so', 'too', 'very', 'just', 'really',
]);

const TIME_MARKERS_RE =
  /\b(at\s+\d+|o'clock|am|pm|\d{1,2}:\d{2}|in\s+the\s+(morning|afternoon|evening)|at\s+(night|noon|midnight|dawn|dusk)|morning|afternoon|evening|night|midnight|noon|today|tomorrow|yesterday|last\s+\w+|next\s+\w+|on\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday|the\s+weekend)|monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekend|early|late|before\s+\w+|after\s+\w+|around\s+\d+|about\s+\d+|by\s+\d+)\b/i;

const REASON_MARKERS_RE =
  /\b(because|since|as|so\s+that|in\s+order\s+to|due\s+to|reason|helps?\s+me|makes?\s+me|keeps?\s+me|allows?\s+me|saves?\s+me|i\s+want|i\s+need|i\s+like|i\s+love|i\s+enjoy|i\s+prefer|to\s+[a-z]{3,})\b/i;

const FREQUENCY_MARKERS_RE =
  /\b(always|usually|often|sometimes|rarely|seldom|never|occasionally|daily|weekly|monthly|yearly|once|twice|three\s+times|several\s+times|every\s+\w+|a\s+day|a\s+week|a\s+month)\b/i;

const PLACE_MARKERS_RE =
  /\b(at\s+(home|work|school|the|a|my)|in\s+(the|a|my|an)|near|next\s+to|across|outside|inside|online|home|office|school|university|library|cafe|coffee\s+shop|shop|market|park|gym|street|city|town|country|beach|forest|mountain|room|kitchen|bedroom|restaurant|hospital|airport)\b/i;

const PERSON_MARKERS_RE =
  /\b(myself|alone|mom|mother|dad|father|parents?|brother|sister|family|friend|friends|best\s+friend|partner|wife|husband|colleague|coworker|boss|manager|teacher|professor|doctor|barber|team|classmate|neighbor|someone|nobody|everyone|my\s+[a-z]+)\b/i;

const YES_NO_MARKERS_RE =
  /\b(yes|no|yeah|yep|nope|sure|definitely|absolutely|of\s+course|not\s+really|actually|depends|sometimes|never|always|i\s+do|i\s+don't|i\s+did|i\s+didn't|i\s+am|i'm\s+not|i\s+can|i\s+can't|i\s+would|i\s+wouldn't|i\s+have|i\s+haven't)\b/i;

const HOW_MARKERS_RE =
  /\b(by\s+\w+|with\s+\w+|using|through|first|then|usually|mostly|try\s+to|make\s+a|set\s+a|keep\s+a|write|plan|schedule|list|focus|break|start|avoid|well|good|great|bad|better|easily|slowly|quickly|carefully|really|very|pretty)\b/i;

export function computeAnswerNoveltyRatio(questionText: string, answerText: string): number {
  const ctx = extractAnswerTurnContext(questionText);
  const qLemmaSet = new Set(ctx.questionContentLemmas);
  const aContent = tokenizeWords(answerText).filter(
    (w) => w.length >= 3 && !ANSWER_STOP_WORDS.has(w)
  );
  if (aContent.length === 0) return 0;
  const fresh = aContent.filter((w) => !qLemmaSet.has(lemmatizeLite(w)));
  return Number((fresh.length / aContent.length).toFixed(2));
}

export function evaluateQuestionAnswerMatch(
  questionText: string,
  answerText: string
): { score: number; label: string; note: string; noveltyRatio: number } {
  const ctx = extractAnswerTurnContext(questionText);
  const label = ctx.intentLabel;
  const qTokens = tokenizeWords(questionText);
  const aTokens = tokenizeWords(answerText);
  const noveltyRatio = computeAnswerNoveltyRatio(questionText, answerText);

  if (aTokens.length < 3) {
    return {
      score: 18,
      label,
      note: 'Write a fuller sentence (at least 6 words) to answer clearly.',
      noveltyRatio,
    };
  }

  // Gate 2: Anti-Echo / Novelty Ratio check
  const qSet = new Set(qTokens);
  const echoHits = aTokens.filter((t) => qSet.has(t)).length;
  const echoRatio = aTokens.length > 0 ? echoHits / aTokens.length : 0;
  const isVerbatimEcho = echoRatio >= 0.85 && aTokens.length <= qTokens.length + 1;
  const isLowNovelty = aTokens.length >= 3 && noveltyRatio < 0.35;

  if (isVerbatimEcho || isLowNovelty) {
    return {
      score: isVerbatimEcho ? 20 : 28,
      label,
      note: 'Echo penalty: add your own fresh details instead of repeating the question.',
      noveltyRatio,
    };
  }

  const lower = answerText.toLowerCase();
  const hasDepth = aTokens.length >= 6;
  let matched = false;
  let hint = '';

  switch (ctx.expectedIntent) {
    case 'TIME':
      matched = TIME_MARKERS_RE.test(lower);
      hint = 'Add a clear time expression (e.g. "around 7 AM", "in the morning", "at night").';
      break;
    case 'REASON':
      matched = REASON_MARKERS_RE.test(lower);
      hint = 'Give a reason using "because", "since", or "to + verb".';
      break;
    case 'FREQUENCY':
      matched = FREQUENCY_MARKERS_RE.test(lower);
      hint = 'Include frequency (e.g. "usually", "twice a week", "every day").';
      break;
    case 'PLACE':
      matched = PLACE_MARKERS_RE.test(lower);
      hint = 'Mention a clear place or location (e.g. "at home", "in a quiet cafe").';
      break;
    case 'PERSON':
      matched = PERSON_MARKERS_RE.test(lower);
      hint = 'Name who (e.g. "my brother", "a close friend", "alone").';
      break;
    case 'CHOICE': {
      const namedOption = ctx.choiceOptions.some((opt) =>
        new RegExp(`\\b${opt}\\b`, 'i').test(lower)
      );
      const compared = /\b(prefer|both|neither|first|second|better|rather)\b/i.test(lower);
      matched = namedOption || compared;
      hint =
        ctx.choiceOptions.length === 2
          ? `Pick "${ctx.choiceOptions[0]}" or "${ctx.choiceOptions[1]}" and explain briefly.`
          : 'Pick one option clearly and add one short reason.';
      break;
    }
    case 'YES_NO': {
      const hasYesNo = YES_NO_MARKERS_RE.test(lower);
      if (hasYesNo && aTokens.length < 6) {
        return {
          score: 44,
          label,
          note: 'Good start, now expand your Yes/No answer with one short detail (6+ words).',
          noveltyRatio,
        };
      }
      matched = hasYesNo;
      hint = 'Start with a clear "Yes", "No", or "It depends", then add one detail.';
      break;
    }
    case 'METHOD':
      matched = HOW_MARKERS_RE.test(lower) || hasDepth;
      hint = 'Explain your method clearly (e.g. "by making a list", "with a timer").';
      break;
    case 'OPEN': {
      const freshWords = aTokens.filter((t) => t.length >= 3 && !qSet.has(t));
      matched = freshWords.length >= 2;
      hint = 'Include a specific answer with fresh details beyond the question words.';
      break;
    }
  }

  // Reward adding natural detail + sharing stem with question
  const qStems = new Set(qTokens.filter((w) => w.length >= 4).map(lemmatizeLite));
  const sharedStem = aTokens.some((w) => qStems.has(lemmatizeLite(w)));

  if (!matched) {
    return {
      score: sharedStem ? 42 : 30,
      label,
      note: hint,
      noveltyRatio,
    };
  }

  let score = 78;
  if (hasDepth) score += 12;
  if (sharedStem) score += 6;
  if (aTokens.length >= 9) score += 4;
  return {
    score: Math.round(clamp(score, 0, 100)),
    label,
    note: `Directly answers the ${label.toLowerCase()} question.`,
    noveltyRatio,
  };
}

const ANSWER_VERB_HINT_SET = new Set([
  'am', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'do', 'does', 'did', 'done', 'have', 'has', 'had',
  'can', 'could', 'will', 'would', 'shall', 'should', 'may', 'might', 'must',
  'sleep', 'slept', 'wake', 'woke', 'go', 'went', 'come', 'came', 'eat', 'ate',
  'drink', 'drank', 'work', 'study', 'read', 'write', 'wrote', 'speak', 'spoke',
  'talk', 'listen', 'play', 'watch', 'walk', 'run', 'ran', 'drive', 'ride',
  'buy', 'bought', 'cook', 'make', 'made', 'take', 'took', 'get', 'got',
  'want', 'need', 'like', 'love', 'hate', 'prefer', 'feel', 'felt', 'think',
  'thought', 'know', 'knew', 'live', 'stay', 'visit', 'travel', 'use', 'open',
  'close', 'start', 'finish', 'stop', 'spend', 'spent', 'save', 'choose', 'chose',
  'call', 'meet', 'met', 'check', 'clean', 'wash', 'brush', 'try', 'learn', 'find',
  'found', 'keep', 'kept', 'bring', 'brought', 'forget', 'remember', 'enjoy',
  'relax', 'rest', 'train', 'exercise', 'wear', 'wore', 'pay', 'paid', 'leave',
  'left', 'arrive', 'plan', 'book', 'order', 'help', 'helps', 'share', 'give',
  'gave', 'tell', 'told', 'ask', 'say', 'said', 'feel', 'feels', 'makes', 'takes',
  'gives', 'keeps', 'works', 'studies', 'goes', 'comes', 'drinks', 'eats', 'sleeps',
  'wakes', 'plays', 'watches', 'likes', 'loves', 'prefers', 'needs', 'wants', 'uses',
  'starts', 'finishes', 'saves', 'lives', 'stays', 'visits', 'travels', 'depends',
  'means', 'allows', 'improves', 'builds', 'reads', 'writes', 'speaks', 'listens',
]);

const NON_VERB_ING_WORDS = new Set([
  'morning', 'evening', 'nothing', 'something', 'anything', 'everything',
  'during', 'thing', 'building', 'ceiling', 'sibling', 'wedding', 'pudding',
]);

function isIncompleteOrTruncatedAnswer(correctedText: string, words: string[]): boolean {
  if (words.length < 6) return true;
  const lastWord = words[words.length - 1] || '';
  if (lastWord.length === 1 && !/^[ia0-9]$/.test(lastWord)) return true;

  const hasSubjectPronoun =
    /\b(i|you|we|they|he|she|it|there|my|our|their|his|her|this|that|people|everyone|someone|nobody|most|many|some)\b/i.test(
      correctedText
    );
  const hasVerb =
    /\b(don't|doesn't|didn't|can't|won't|isn't|aren't|wasn't|weren't|i'm|it's|that's|there's|we're|they're|you're|i've|i'll|i'd)\b/i.test(
      correctedText
    ) ||
    words.some((w) => {
      if (ANSWER_VERB_HINT_SET.has(w)) return true;
      const lem = lemmatizeLite(w);
      if (ANSWER_VERB_HINT_SET.has(lem)) return true;
      if (w.length >= 4 && w.endsWith('ed')) return true;
      if (w.length >= 5 && w.endsWith('ing') && !NON_VERB_ING_WORDS.has(w)) return true;
      return false;
    });

  if (!hasVerb) return true;
  if (!hasSubjectPronoun && words.length < 7) return true;
  return false;
}

function evaluateAnswerWriting(
  rawAnswer: string,
  questionText: string,
  priorityWords: Iterable<string>
): WritingAuditResult & { tenseMismatch: boolean; isQuestionError: boolean; isIncomplete: boolean } {
  const trimmed = String(rawAnswer || '').trim();
  const spellRes = spellCheckText(trimmed, priorityWords);
  const correctedText = spellRes.correctedText || trimmed;
  const correctedTokens = spellRes.correctedTokens;
  const spellingFixes: SpellingFix[] = spellRes.spellingFixes;
  const words = tokenizeWords(correctedText);
  const lower = correctedText.toLowerCase();

  const grammarIssues: GrammarIssue[] = [];
  const misspelled = new Set<string>(spellingFixes.map((f) => f.wrote));

  // Gate 3a: AnswerAST declarative check (reject trailing '?' or inverted question syntax)
  const endsWithQuestionMark = /\?$/.test(trimmed);
  const startsInvertedQuestion =
    /^(do|does|did|is|are|was|were|can|could|will|would|should)\s+(i|you|we|they|he|she)\b/i.test(
      correctedText
    );
  const isQuestionError = endsWithQuestionMark || startsInvertedQuestion;
  if (isQuestionError) {
    grammarIssues.push({
      code: 'syntax',
      message: endsWithQuestionMark
        ? 'Write a statement answer instead of a question (replace "?" with ".").'
        : 'Answer in statement order (e.g. "I do..." instead of "Do I...").',
      penalty: 20,
    });
  }

  // Gate 3b: Tense Echo Rule (question tense vs answer tense)
  const ctx = extractAnswerTurnContext(questionText);
  const ansTense = detectAnswerTense(correctedText);
  let tenseMismatch = false;
  if (ctx.expectedTense === 'past' && ansTense === 'present' && words.length >= 4) {
    tenseMismatch = true;
    grammarIssues.push({
      code: 'tense_mismatch',
      message: 'The question asks about the past — use past tense (e.g. went, slept, studied).',
      penalty: 16,
    });
  } else if (ctx.expectedTense === 'future' && ansTense === 'present' && words.length >= 4) {
    tenseMismatch = true;
    grammarIssues.push({
      code: 'tense_mismatch',
      message: 'The question asks about the future — use "will" or "going to" in your answer.',
      penalty: 16,
    });
  }

  // Mechanics
  let mechanics = 100;
  if (trimmed.length > 0 && !/^[A-Z]/.test(trimmed)) {
    mechanics -= 8;
    grammarIssues.push({
      code: 'mechanics',
      message: 'Start your answer with a capital letter.',
      penalty: 8,
    });
  }
  if (trimmed.length > 0 && !/[.!?]$/.test(trimmed)) {
    mechanics -= 8;
    grammarIssues.push({
      code: 'mechanics',
      message: 'End your answer with a period (.).',
      penalty: 8,
    });
  }
  if (/\bi\b/.test(trimmed)) {
    mechanics -= 8;
    grammarIssues.push({
      code: 'mechanics',
      message: 'Always capitalize the pronoun "I".',
      penalty: 8,
    });
  }

  // Spelling
  const typoCount = spellingFixes.length;
  const spellingScore = clamp(100 - typoCount * 12, 15, 100);
  if (typoCount > 0) {
    const summaryPairs = spellingFixes
      .slice(0, 4)
      .map((f) => `${f.wrote} -> ${f.fix}`)
      .join(' · ');
    grammarIssues.push({
      code: 'spelling',
      message: `Spelling: ${summaryPairs}`,
      penalty: Math.min(48, typoCount * 12),
      suggestion: summaryPairs,
    });
  }

  // POS Noun-in-Verb-Slot after subject/modal ("I usually manager my time", "I can decision")
  let posTrapFix: { wrote: string; fix: string } | null = null;
  const candidateVerbs: string[] = [];
  for (const m of lower.matchAll(
    /\b(to|will|would|can|could|should|must|don't|didn't|do|did)\s+([a-z]+)\b/gi
  )) {
    candidateVerbs.push(m[2].toLowerCase());
  }
  for (const m of lower.matchAll(
    /\b(i|you|we|they|he|she)\s+(?:(?:always|usually|often|sometimes|never|rarely|really|just|also)\s+)?([a-z]+)\b/gi
  )) {
    candidateVerbs.push(m[2].toLowerCase());
  }
  const trappedVerb = candidateVerbs.find((v) => v in NOUN_TO_VERB_TRAP) || '';
  if (trappedVerb) {
    const baseVerb = NOUN_TO_VERB_TRAP[trappedVerb];
    posTrapFix = { wrote: trappedVerb, fix: baseVerb };
    grammarIssues.push({
      code: 'pos_verb_slot',
      message: `Use verb "${baseVerb}" instead of noun "${trappedVerb}".`,
      penalty: 22,
      suggestion: `${trappedVerb} -> ${baseVerb}`,
    });
  }

  // Duplicate word check
  for (let i = 1; i < words.length; i += 1) {
    if (words[i] === words[i - 1]) {
      grammarIssues.push({
        code: 'duplicate_word',
        message: `Remove repeated word "${words[i]}".`,
        penalty: 14,
      });
      break;
    }
  }

  // Collocations & Articles
  const collocationRes = auditCollocations(correctedText);
  const collocationFixes: CollocationIssue[] = collocationRes.issues;
  for (const cf of collocationFixes) {
    grammarIssues.push({
      code: 'collocation',
      message: cf.message,
      penalty: cf.penalty,
      suggestion: `${cf.wrong} -> ${cf.fix}`,
    });
  }

  // Gate 3: Truncated / Incomplete Answer Guard
  const isIncomplete = isIncompleteOrTruncatedAnswer(correctedText, words);
  if (isIncomplete) {
    grammarIssues.push({
      code: 'incomplete_answer',
      message: 'Incomplete answer — write at least 6 words with a subject and verb.',
      penalty: 50,
    });
  }

  // Honesty Cap Formula
  const eIncomplete = isIncomplete ? 1 : 0;
  const ePos = grammarIssues.filter((i) => i.code === 'pos_verb_slot').length;
  const eSyntax = grammarIssues.filter((i) => i.code === 'syntax').length;
  const eTense = grammarIssues.filter((i) => i.code === 'tense_mismatch').length;
  const eGrammar = grammarIssues.filter((i) => i.code === 'duplicate_word').length;
  const eSpell = typoCount;
  const eColloc = collocationFixes.length;
  const ePunct = grammarIssues.filter((i) => i.code === 'mechanics').length;
  const eTotal = eIncomplete + ePos + eSyntax + eTense + eGrammar + eSpell + eColloc + ePunct;

  let rawScore =
    100 -
    50 * eIncomplete -
    22 * ePos -
    20 * eSyntax -
    16 * eTense -
    16 * eGrammar -
    12 * eSpell -
    10 * eColloc -
    8 * ePunct;
  if (eIncomplete > 0) rawScore = Math.min(rawScore, 50);
  else if (eTotal > 0) rawScore = Math.min(rawScore, 88);
  const score = Math.round(clamp(rawScore, 10, 100));

  let upgraded = collocationRes.upgradedText || correctedText;
  if (posTrapFix) {
    upgraded = upgraded.replace(new RegExp(`\\b${posTrapFix.wrote}\\b`, 'i'), posTrapFix.fix);
  }
  upgraded = upgraded.trim().replace(/\bi\b/g, 'I');
  if (endsWithQuestionMark) {
    upgraded = upgraded.replace(/\?+$/, '.');
  }
  if (upgraded && /^[a-z]/.test(upgraded)) upgraded = upgraded[0].toUpperCase() + upgraded.slice(1);
  if (upgraded && !/[.!]$/.test(upgraded)) upgraded += '.';

  const suggestedUpgrade =
    !isIncomplete &&
    words.length >= 6 &&
    eTotal > 0 &&
    upgraded &&
    upgraded.toLowerCase() !== trimmed.toLowerCase()
      ? upgraded
      : null;

  const uniqueCount = new Set(words).size;
  const typeTokenRatio = words.length > 0 ? Number((uniqueCount / words.length).toFixed(2)) : 0;

  return {
    score,
    grammarScore: Math.round(
      clamp(100 - 50 * eIncomplete - 22 * ePos - 20 * eSyntax - 16 * eTense - 16 * eGrammar, 15, 100)
    ),
    spellingScore: Math.round(spellingScore),
    mechanicsScore: Math.round(clamp(mechanics, 20, 100)),
    typeTokenRatio,
    grammarIssues,
    issues: grammarIssues.map((i) => i.message),
    misspelledWords: Array.from(misspelled),
    spellingFixes,
    collocationFixes,
    correctedTokens,
    correctedText,
    suggestedFix: suggestedUpgrade,
    suggestedUpgrade,
    tenseMismatch,
    isQuestionError,
    isIncomplete,
  };
}

export function computeAnswerAudit(params: {
  questionText: string;
  answerText: string;
  topic: TopicCard;
  spokenTranscript: string;
  acousticMetrics: AcousticMetricsInput;
  writeRemainingSec: number;
  writeTotalSec?: number;
}): AnswerAuditResult {
  const {
    questionText,
    answerText,
    topic,
    spokenTranscript,
    acousticMetrics,
    writeRemainingSec,
    writeTotalSec = 45,
  } = params;

  const ctx = extractAnswerTurnContext(questionText);
  const transcriptUsed = dedupeSpeechTranscript(String(spokenTranscript || '').trim());
  const hasTranscript = transcriptUsed.length > 0;
  const speechMode: SpeechScoringMode = hasTranscript ? 'stt_dsp' : 'acoustic_only';

  const priorityWords = [
    ...topic.title.split(/\s+/),
    ...topic.conceptGraph.core,
    ...topic.conceptGraph.actions,
    ...topic.conceptGraph.objects,
    ...tokenizeWords(questionText),
  ];

  // Gate 3: Writing & AnswerAST
  const writing = evaluateAnswerWriting(answerText, questionText, priorityWords);
  // Gates 1 & 2: Q-Match & Anti-Echo Novelty Ratio
  const rawQaMatch = evaluateQuestionAnswerMatch(questionText, writing.correctedText || answerText);
  // Gate 4: Smooth Topic Gate + Context Continuity
  const topicRes = scoreTopicRelevance(
    writing.correctedText || answerText,
    topic,
    writing.correctedTokens,
    writing.spellingFixes
  );
  const qStems = new Set(tokenizeWords(questionText).filter((w) => w.length >= 4).map(lemmatizeLite));
  const aTokensForCheck = tokenizeWords(writing.correctedText || answerText);
  const hasSharedStem = aTokensForCheck.some((w) => qStems.has(lemmatizeLite(w)));
  const hasBackRef = /\b(it|they|them|that|this|because|yes|no)\b/i.test(writing.correctedText || answerText);
  const qaMatch =
    rawQaMatch.score >= 70 && topicRes.score < 28 && !hasSharedStem && !hasBackRef
      ? {
          ...rawQaMatch,
          score: 42,
          note: 'Your answer sounds off-topic. Respond directly to the question.',
        }
      : rawQaMatch;

  // Gate 5: Strict WER + Acoustic DSP + Honesty Cap
  const speechRefText = writing.correctedText || answerText;
  const expectedWords = tokenizeWords(speechRefText);
  const spokenWordCount = tokenizeWords(transcriptUsed).length;
  const effectiveWordCount = spokenWordCount > 0 ? spokenWordCount : expectedWords.length;

  const acoustic = computeAcousticScore(
    acousticMetrics,
    effectiveWordCount,
    'invalid',
    hasTranscript
  );

  let alignments: WordAlignment[];
  let wordDiffs: WordDiffItem[] = [];
  let extraSpokenWords: string[] = [];
  let voiceMatchPct: number;

  if (!hasTranscript && acoustic.paceLabel !== 'No Speech') {
    voiceMatchPct = acoustic.score >= 55 ? 74 : 45;
    alignments = expectedWords.map((w) => ({
      expected: w,
      spoken: null,
      status: acoustic.score >= 55 ? 'near' : 'miss',
      similarity: Number((voiceMatchPct / 100).toFixed(2)),
    }));
  } else {
    const res = alignSpokenWords(speechRefText, transcriptUsed);
    alignments = res.alignments;
    wordDiffs = res.wordDiffs;
    extraSpokenWords = res.extraWords;
    voiceMatchPct = res.voiceMatchPct;
  }

  const speakScore = Math.round(clamp(0.62 * voiceMatchPct + 0.38 * acoustic.score, 0, 100));
  const timeBonus = computeTimeBonus(writeRemainingSec, writeTotalSec);
  const smoothTopicFactor = computeSmoothTopicFactor(topicRes.score);
  const depthBonus =
    writing.score > 70 && qaMatch.score >= 65 ? computeComplexClauseBonus(speechRefText) : 0;

  const rawBlend =
    0.34 * qaMatch.score + 0.34 * writing.score + 0.24 * speakScore + 0.08 * topicRes.score;
  const softenedFactor = hasSharedStem || hasBackRef ? Math.max(0.84, smoothTopicFactor) : 0.62 + 0.38 * smoothTopicFactor;

  let overallScore = Math.round(
    clamp(rawBlend * softenedFactor + (qaMatch.score >= 60 ? timeBonus : 0) + depthBonus, 0, 100)
  );
  if (qaMatch.score <= 35) {
    overallScore = Math.min(overallScore, 48);
  } else if (writing.isQuestionError) {
    overallScore = Math.min(overallScore, 54);
  } else if (writing.score <= 70) {
    overallScore = Math.min(overallScore, Math.round(writing.score + 16));
  }

  const feedbackItems: FeedbackItem[] = [];
  if (writing.isIncomplete) {
    feedbackItems.push({
      kind: 'grammar',
      title: 'Incomplete Answer',
      detail: 'Incomplete answer — write at least 6 words with a subject and verb.',
    });
  } else if (qaMatch.score < 60) {
    feedbackItems.push({
      kind: 'topic',
      title: rawQaMatch.noveltyRatio < 0.35 ? 'Echo Penalty' : `Match ${qaMatch.label}`,
      detail: qaMatch.note,
    });
  }
  const nonDuplicateIssues = (
    writing.spellingFixes.length > 0
      ? writing.grammarIssues.filter((i) => i.code !== 'spelling')
      : writing.grammarIssues
  ).filter((i) => i.code !== 'incomplete_answer');
  if (nonDuplicateIssues.length > 0) {
    const primary =
      nonDuplicateIssues.find((i) => i.code === 'syntax') ||
      nonDuplicateIssues.find((i) => i.code === 'tense_mismatch') ||
      nonDuplicateIssues.find((i) => i.code === 'pos_verb_slot') ||
      nonDuplicateIssues.find((i) => i.code === 'collocation') ||
      nonDuplicateIssues[0];
    const title =
      primary.code === 'syntax'
        ? 'Use Statement Form'
        : primary.code === 'tense_mismatch'
        ? 'Tense Echo Check'
        : primary.code === 'pos_verb_slot'
        ? 'Verb Slot Error'
        : 'Natural Phrasing';
    feedbackItems.push({
      kind: primary.code === 'collocation' ? 'collocation' : 'grammar',
      title,
      detail: primary.message,
    });
  }
  if (feedbackItems.length < 2 && speechMode === 'stt_dsp' && wordDiffs.length > 0) {
    const d = wordDiffs[0];
    feedbackItems.push({
      kind: 'pronunciation',
      title: d.kind === 'extra' ? 'Extra Words Spoken' : 'Read-Aloud Difference',
      detail:
        d.kind === 'extra' && d.said
          ? `Added extra words: "${d.said}". Read only the exact answer you wrote.`
          : d.said
          ? `Wrote "${d.wrote}" · Said "${d.said}".`
          : `Skipped "${d.wrote}" while reading aloud.`,
    });
  }
  if (feedbackItems.length < 2 && (acoustic.paceLabel === 'Slow' || acoustic.paceLabel === 'Fast')) {
    feedbackItems.push({
      kind: 'pace',
      title: `${acoustic.paceLabel} Pace (${acoustic.wpm} WPM)`,
      detail: `${acoustic.paceHint}. Target 110–155 WPM.`,
    });
  }
  if (feedbackItems.length === 0) {
    const paceCopy =
      acoustic.paceLabel === 'Natural & Confident'
        ? `natural pace (${acoustic.wpm} WPM)`
        : `${acoustic.paceLabel.toLowerCase()} pace (${acoustic.wpm} WPM)`;
    feedbackItems.push({
      kind: 'praise',
      title: 'Strong, Direct Answer',
      detail: `Matches the question cleanly with ${paceCopy}.`,
    });
  }

  return {
    overallScore,
    qaMatchScore: qaMatch.score,
    qaTypeLabel: qaMatch.label,
    qaNote: qaMatch.note,
    noveltyRatio: rawQaMatch.noveltyRatio,
    expectedIntent: ctx.expectedIntent,
    expectedTense: ctx.expectedTense,
    tenseMismatch: writing.tenseMismatch,
    isQuestionError: writing.isQuestionError,
    topic: topicRes,
    writing,
    voiceMatchPct,
    alignments,
    wordDiffs,
    extraSpokenWords,
    acoustic,
    speechMode,
    timeBonus: qaMatch.score >= 60 ? timeBonus : 0,
    transcriptUsed,
    feedbackItems: feedbackItems.slice(0, 2),
    tip: feedbackItems[0]?.detail || 'Ready for the next round.',
  };
}
