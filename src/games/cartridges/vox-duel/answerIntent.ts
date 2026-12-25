// Pure Question Intent & Tense Context Extractor for VoxDuel Answerer Role (Revision 25C)
// Reusable by both answerAudit.ts (5-Gate Pipeline) and AnswererStageView.tsx (non-spoiler hint pill).
// Zero React JSX, zero AI APIs, zero emojis.
import { tokenizeWords } from './grammarAudit';
import { lemmatizeLite } from './speechScoring';

export type ExpectedAnswerIntent =
  | 'TIME'
  | 'FREQUENCY'
  | 'REASON'
  | 'PLACE'
  | 'PERSON'
  | 'METHOD'
  | 'YES_NO'
  | 'CHOICE'
  | 'OPEN';

export type LegacyQuestionIntentType =
  | 'when'
  | 'why'
  | 'how_often'
  | 'where'
  | 'who'
  | 'how_manner'
  | 'yes_no'
  | 'choice'
  | 'what_which';

export type ExpectedAnswerTense = 'past' | 'present' | 'future' | 'conditional' | 'any';

export interface AnswerTurnContext {
  expectedIntent: ExpectedAnswerIntent;
  legacyIntent: LegacyQuestionIntentType;
  intentLabel: string;
  expectedTense: ExpectedAnswerTense;
  tenseLabel: string;
  hintPillLabel: string;
  choiceOptions: string[];
  questionContentLemmas: string[];
}

const QUESTION_STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from',
  'is', 'are', 'was', 'were', 'am', 'be', 'been', 'being', 'do', 'does', 'did',
  'you', 'your', 'i', 'my', 'me', 'we', 'our', 'they', 'their', 'he', 'she', 'it', 'its',
  'this', 'that', 'these', 'those', 'what', 'when', 'where', 'why', 'how', 'who', 'which',
  'would', 'could', 'should', 'can', 'will', 'shall', 'may', 'might', 'have', 'has', 'had',
  'much', 'many', 'more', 'most', 'very', 'really', 'just', 'so', 'too', 'prefer', 'better',
]);

const IRREGULAR_PAST_VERBS = new Set([
  'was', 'were', 'went', 'slept', 'woke', 'ate', 'drank', 'bought', 'took', 'made', 'got',
  'had', 'did', 'said', 'came', 'saw', 'knew', 'thought', 'felt', 'gave', 'found', 'told',
  'left', 'met', 'read', 'spent', 'wrote', 'spoke', 'heard', 'ran', 'began', 'finished',
  'studied', 'worked', 'played', 'watched', 'visited', 'cooked', 'cleaned', 'learned',
  'started', 'stopped', 'tried', 'used', 'walked', 'called', 'helped', 'stayed', 'arrived',
]);

function extractChoiceOptions(lower: string): string[] {
  // Match simple A or B choices (e.g. "tea or coffee", "home or office", "morning or night")
  const match = /\b(?:prefer|like|choose|want|pick|better|is|are|study|work|live|go|eat|drink)\b[^?]{0,30}?\b([a-z]{2,15})\s+or\s+([a-z]{2,15})\b/i.exec(
    lower
  );
  if (!match) return [];
  const a = match[1].toLowerCase();
  const b = match[2].toLowerCase();
  if (a === b || QUESTION_STOP_WORDS.has(a) || QUESTION_STOP_WORDS.has(b)) return [];
  return [a, b];
}

function detectExpectedTense(lower: string): { tense: ExpectedAnswerTense; label: string } {
  if (
    /\b(did|was|were|had|yesterday|last\s+(?:night|week|month|year|weekend|time|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|ago)\b/.test(
      lower
    )
  ) {
    return { tense: 'past', label: 'Past Tense' };
  }
  if (
    /\b(will|won't|going\s+to|gonna|tomorrow|next\s+(?:week|month|year|weekend|morning|night|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|in\s+the\s+future|soon)\b/.test(
      lower
    )
  ) {
    return { tense: 'future', label: 'Future Tense' };
  }
  if (/\bwould\b/.test(lower)) {
    return { tense: 'conditional', label: 'Would / Conditional' };
  }
  if (/\b(do|does|is|are|am|usually|always|often|sometimes|every\s+day|in\s+general)\b/.test(lower)) {
    return { tense: 'present', label: 'Present Tense' };
  }
  return { tense: 'any', label: '' };
}

export function extractAnswerTurnContext(questionText: string): AnswerTurnContext {
  const clean = String(questionText || '').trim();
  const lower = clean.toLowerCase();
  const choiceOptions = extractChoiceOptions(lower);

  let expectedIntent: ExpectedAnswerIntent = 'OPEN';
  let legacyIntent: LegacyQuestionIntentType = 'what_which';
  let intentLabel = 'Specific Detail';

  if (/^(when|what\s+time|at\s+what\s+time)\b/.test(lower)) {
    expectedIntent = 'TIME';
    legacyIntent = 'when';
    intentLabel = 'Time (When)';
  } else if (/^why\b/.test(lower)) {
    expectedIntent = 'REASON';
    legacyIntent = 'why';
    intentLabel = 'Reason (Why)';
  } else if (/^how\s+often\b/.test(lower)) {
    expectedIntent = 'FREQUENCY';
    legacyIntent = 'how_often';
    intentLabel = 'Frequency';
  } else if (/^where\b/.test(lower)) {
    expectedIntent = 'PLACE';
    legacyIntent = 'where';
    intentLabel = 'Place (Where)';
  } else if (/^who\b/.test(lower)) {
    expectedIntent = 'PERSON';
    legacyIntent = 'who';
    intentLabel = 'Person (Who)';
  } else if (choiceOptions.length === 2) {
    expectedIntent = 'CHOICE';
    legacyIntent = 'choice';
    intentLabel = `Choice (${choiceOptions[0]} / ${choiceOptions[1]})`;
  } else if (/^how\b/.test(lower)) {
    expectedIntent = 'METHOD';
    legacyIntent = 'how_manner';
    intentLabel = 'Method (How)';
  } else if (/^(do|does|did|can|could|will|would|should|is|are|was|were|have|has)\b/.test(lower)) {
    expectedIntent = 'YES_NO';
    legacyIntent = 'yes_no';
    intentLabel = 'Yes / No';
  }

  const { tense: expectedTense, label: tenseLabel } = detectExpectedTense(lower);
  const shortIntent =
    expectedIntent === 'TIME'
      ? 'Time'
      : expectedIntent === 'FREQUENCY'
      ? 'Frequency'
      : expectedIntent === 'REASON'
      ? 'Reason'
      : expectedIntent === 'PLACE'
      ? 'Place'
      : expectedIntent === 'PERSON'
      ? 'Person'
      : expectedIntent === 'METHOD'
      ? 'How / Method'
      : expectedIntent === 'YES_NO'
      ? 'Yes / No + Detail'
      : expectedIntent === 'CHOICE'
      ? `Choice (${choiceOptions[0]} / ${choiceOptions[1]})`
      : 'Detail';

  const hintPillLabel = tenseLabel
    ? `Answer with: ${shortIntent} · ${tenseLabel}`
    : `Answer with: ${shortIntent}`;

  const qTokens = tokenizeWords(clean);
  const questionContentLemmas = Array.from(
    new Set(
      qTokens
        .filter((w) => w.length >= 3 && !QUESTION_STOP_WORDS.has(w))
        .map(lemmatizeLite)
    )
  );

  return {
    expectedIntent,
    legacyIntent,
    intentLabel,
    expectedTense,
    tenseLabel,
    hintPillLabel,
    choiceOptions,
    questionContentLemmas,
  };
}

export function detectAnswerTense(answerText: string): ExpectedAnswerTense {
  const lower = String(answerText || '').toLowerCase();
  const tokens = tokenizeWords(lower);

  const hasFuture =
    /\b(will|won't|i'll|we'll|going\s+to|gonna|plan\s+to|hope\s+to|tomorrow|next\s+\w+|soon)\b/.test(
      lower
    );
  if (hasFuture) return 'future';

  const hasConditional = /\b(would|i'd|wouldn't|could|might)\b/.test(lower);
  if (hasConditional) return 'conditional';

  const hasPastMarker =
    /\b(yesterday|last\s+\w+|ago|earlier\s+today|didn't|wasn't|weren't)\b/.test(lower) ||
    tokens.some((t) => IRREGULAR_PAST_VERBS.has(t)) ||
    tokens.some((t) => t.length >= 5 && t.endsWith('ed') && !['need', 'seed', 'feed', 'speed'].includes(t));
  if (hasPastMarker) return 'past';

  return 'present';
}
