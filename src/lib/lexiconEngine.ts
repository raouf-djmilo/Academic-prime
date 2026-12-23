// Universal Tap-to-Define Lexicon Engine:
// - Lexicon-guided deterministic lemmatizer (buses->bus, registered->register,
//   commuters->commuter, outweighs->outweigh, studies->study, abolished->abolish)
// - Formal AllowGloss(word, question, mode) spoiler-prevention policy
// - Lookup Budget & internal theta_R scaling (k_0 = 2 free lookups, floor 0.65)
// - Exam Integrity Law (examMode && totalLookups === 0 && hintPeeks === 0 && paceOK)
// - Decoupled Popover + Caret Clamp Geometry (no viewport clipping on edges)

import type { ReadingQuestion } from '../types/ielts';

export interface LexiconEntry {
  lemma: string;
  pos: string;
  ipa: string;
  defSimpleEn: string; // <= 8 simple words
  exampleEn?: string; // <= 12 words (Tier 1 academic words)
  glossAr: string; // concise RTL Arabic
  tier?: 1 | 2; // Tier 1 = dotted underline + neural MP3; Tier 2 = plain text, quiet tap
}

export type GlossAccess = 'full' | 'ipa_only' | 'locked';
export type GlossContextMode = 'review' | 'guide' | 'transcript' | 'vocab_intro' | 'practice' | 'exam_sim';

export const LEXICON_FREE_LOOKUP_BUDGET = 2;

const IRREGULAR_LEMMAS: Record<string, string> = {
  buses: 'bus',
  cities: 'city',
  families: 'family',
  studies: 'study',
  economies: 'economy',
  libraries: 'library',
  policies: 'policy',
  categories: 'category',
  activities: 'activity',
  countries: 'country',
  stories: 'story',
  universities: 'university',
  faculties: 'faculty',
  municipalities: 'municipality',
  agencies: 'agency',
  companies: 'company',
  businesses: 'business',
  processes: 'process',
  passes: 'pass',
  classes: 'class',
  analyses: 'analysis',
  criteria: 'criterion',
  phenomena: 'phenomenon',
  children: 'child',
  people: 'person',
  went: 'go',
  gone: 'go',
  made: 'make',
  fell: 'fall',
  fallen: 'fall',
  rose: 'rise',
  risen: 'rise',
  took: 'take',
  taken: 'take',
  began: 'begin',
  begun: 'begin',
  became: 'become',
  ran: 'run',
  paid: 'pay',
  spent: 'spend',
  given: 'give',
  gave: 'give',
  found: 'find',
  built: 'build',
  kept: 'keep',
  left: 'leave',
  lost: 'lose',
  grew: 'grow',
  known: 'know',
  quizzes: 'quiz',
  curricula: 'curriculum',
  others: 'other',
  seen: 'see',
  saw: 'see',
  shown: 'show',
  done: 'do',
  better: 'good',
  best: 'good',
  worse: 'bad',
  worst: 'bad',
  higher: 'high',
  highest: 'high',
  lower: 'low',
  lowest: 'low',
  larger: 'large',
  largest: 'large',
  smaller: 'small',
  smallest: 'small',
  longer: 'long',
  shorter: 'short',
  faster: 'fast',
  slower: 'slow',
  quieter: 'quiet',
  easier: 'easy',
  harder: 'hard',
  deeper: 'deep',
  wider: 'wide',
  earlier: 'early',
  sharper: 'sharp',
  stronger: 'strong',
  subtler: 'subtle',
  simpler: 'simple',
  older: 'old',
  newer: 'new',
  fewer: 'few',
  rising: 'rise',
  using: 'use',
  making: 'make',
  giving: 'give',
  taking: 'take',
  cutting: 'cut',
  putting: 'put',
  getting: 'get',
  setting: 'set',
  running: 'run',
  sitting: 'sit',
  planning: 'plan',
  stopping: 'stop',
  dropping: 'drop',
  moving: 'move',
  living: 'live',
  having: 'have',
  becoming: 'become',
  coming: 'come',
  writing: 'write',
  driving: 'drive',
  riding: 'ride',
  reducing: 'reduce',
  producing: 'produce',
  replacing: 'replace',
  reversing: 'reverse',
  removing: 'remove',
  preserving: 'preserve',
  requiring: 'require',
  reserving: 'reserve',
  widening: 'widen',
  changing: 'change',
  charging: 'charge',
  choosing: 'choose',
  closing: 'close',
  solving: 'solve',
  facing: 'face',
  forcing: 'force',
  encouraging: 'encourage',
  providing: 'provide',
  combining: 'combine',
  creating: 'create',
  exploring: 'explore',
  raising: 'raise',
  favouring: 'favour',
  favoring: 'favour',
  maximising: 'maximise',
  minimising: 'minimise',
  organising: 'organise',
  recognising: 'recognise',
  stabilising: 'stabilise',
  destabilising: 'destabilise',
  synchronising: 'synchronise',
  internalising: 'internalise',
  anonymised: 'anonymise',
  recognisable: 'recognise',
  recognised: 'recognise',
  organised: 'organise',
  registered: 'register',
  registering: 'register',
  abolished: 'abolish',
  abolishing: 'abolish',
  outweighs: 'outweigh',
  outweighed: 'outweigh',
  commuters: 'commuter',
  commuting: 'commute',
  commuted: 'commute',
  commutes: 'commute',
  subsidies: 'subsidy',
  surveys: 'survey',
  sceptical: 'sceptical',
  skeptical: 'sceptical',
  color: 'colour',
  colors: 'colour',
  center: 'centre',
  centers: 'centre',
  behavior: 'behaviour',
  favor: 'favour',
  favorite: 'favourite',
  labor: 'labour',
  neighbor: 'neighbour',
  neighborhood: 'neighbourhood',
  program: 'programme',
  programs: 'programme',
  traveling: 'travelling',
  traveled: 'travel',
  canceled: 'cancelled',
  labeling: 'labelling',
  modeling: 'modelling',
  defense: 'defence',
  offense: 'offence',
  analyze: 'analyse',
  analyzed: 'analyse',
  organize: 'organise',
  organized: 'organise',
  stabilize: 'stabilise',
  destabilize: 'destabilise',
  minimize: 'minimise',
  maximize: 'maximise',
  summarize: 'summarise',
  prioritize: 'prioritise',
  realize: 'realise',
  recognize: 'recognise',
  emphasize: 'emphasise',
  equalize: 'equalise',
  urbanization: 'urbanisation',
  levelled: 'level',
  leveled: 'level',
  channelled: 'channel',
  channeled: 'channel',
  travelled: 'travel',
  stopped: 'stop',
  dropped: 'drop',
  planned: 'plan',
  capped: 'cap',
  trimmed: 'trim',
  mapped: 'map',
  starred: 'star',
  preferred: 'prefer',
};

/** Generates ordered candidate lemmas for deterministic lookup. */
export function getLemmaCandidates(rawWord: string): string[] {
  const clean = rawWord.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, '');
  if (!clean) return [];
  const out: string[] = [clean];
  if (IRREGULAR_LEMMAS[clean]) out.push(IRREGULAR_LEMMAS[clean]);

  if (clean.endsWith('ies') && clean.length > 4) {
    out.push(`${clean.slice(0, -3)}y`);
  }
  if (clean.endsWith('ied') && clean.length > 4) {
    out.push(`${clean.slice(0, -3)}y`);
  }
  if (clean.endsWith('es') && clean.length > 4) {
    out.push(clean.slice(0, -2));
    out.push(clean.slice(0, -1));
  }
  if (clean.endsWith('s') && clean.length > 3 && !clean.endsWith('ss')) {
    out.push(clean.slice(0, -1));
  }
  if (clean.endsWith('ing') && clean.length > 5) {
    const stem = clean.slice(0, -3);
    out.push(stem);
    out.push(`${stem}e`);
    if (stem.length > 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
      out.push(stem.slice(0, -1));
    }
  }
  if (clean.endsWith('ed') && clean.length >= 4) {
    const stem = clean.slice(0, -2);
    out.push(stem);
    out.push(`${stem}e`);
    if (stem.length > 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
      out.push(stem.slice(0, -1));
    }
  }
  if (clean.endsWith('er') && clean.length > 4) {
    out.push(clean.slice(0, -2));
    out.push(clean.slice(0, -1));
  }
  if (clean.endsWith('ly') && clean.length > 5) {
    const stem = clean.slice(0, -2);
    out.push(stem);
    if (stem.endsWith('i')) out.push(`${stem.slice(0, -1)}y`);
  }
  if (clean.endsWith('ment') && clean.length > 6) {
    out.push(clean.slice(0, -4));
  }
  return Array.from(new Set(out));
}

export function normalizeLemma(rawWord: string, lexicon?: Record<string, LexiconEntry>): string {
  const cands = getLemmaCandidates(rawWord);
  if (lexicon) {
    for (const c of cands) {
      if (lexicon[c]) return c;
    }
  }
  return IRREGULAR_LEMMAS[cands[0]] || cands[0] || '';
}

export function lookupLexiconEntry(
  rawWord: string,
  lexicon: Record<string, LexiconEntry> | null
): LexiconEntry | null {
  if (!lexicon) return null;
  for (const cand of getLemmaCandidates(rawWord)) {
    const hit = lexicon[cand];
    if (hit) return hit;
  }
  return null;
}

const STOP_WORDS_FOR_SPOILER = new Set([
  'the', 'a', 'an', 'and', 'or', 'for', 'of', 'in', 'on', 'at', 'to', 'by', 'is', 'are', 'was',
  'were', 'not', 'no', 'from', 'with', 'that', 'this', 'more', 'most', 'very', 'only', 'all',
]);

/** Auto-derives the Spoiler Exclusion Set F(q) of lemmas for the active Reading question. */
export function buildSpoilerSet(
  question?: ReadingQuestion | null,
  lexicon?: Record<string, LexiconEntry> | null
): Set<string> {
  const out = new Set<string>();
  if (!question) return out;
  const ingest = (text?: string) => {
    if (!text) return;
    const words = text.match(/[A-Za-z]{3,}/g) || [];
    for (const w of words) {
      const low = w.toLowerCase();
      if (STOP_WORDS_FOR_SPOILER.has(low)) continue;
      out.add(normalizeLemma(low, lexicon || undefined));
      out.add(low);
    }
  };
  if (question.type === 'gap_fill') {
    ingest(question.correctAnswer);
    (question.acceptedAnswers || []).forEach(ingest);
  }
  if (question.contrastPair) {
    ingest(question.contrastPair.claim);
    ingest(question.contrastPair.passage);
  }
  if (question.paraphrasePair) {
    ingest(question.paraphrasePair.question);
    ingest(question.paraphrasePair.passage);
  }
  if (question.spoilerWords && question.spoilerWords.length > 0) {
    question.spoilerWords.forEach(ingest);
  }
  return out;
}

/**
 * Formal spoiler-free access control rule:
 *   - review / guide / transcript / vocab_intro -> 'full'
 *   - exam_sim -> 'locked'
 *   - practice: in F(q) -> 'ipa_only', otherwise -> 'full'
 */
export function allowGloss(
  rawWord: string,
  mode: GlossContextMode,
  spoilerSet: Set<string>,
  lexicon: Record<string, LexiconEntry> | null
): GlossAccess {
  if (mode === 'exam_sim' || !lexicon) return 'locked';
  const entry = lookupLexiconEntry(rawWord, lexicon);
  if (!entry) return 'locked';
  if (mode === 'review' || mode === 'guide' || mode === 'transcript' || mode === 'vocab_intro') {
    return 'full';
  }
  // practice mode
  const low = rawWord.toLowerCase().replace(/[^a-z]/g, '');
  if (spoilerSet.has(entry.lemma) || spoilerSet.has(low)) {
    return 'ipa_only';
  }
  return 'full';
}

/**
 * Lookup Budget penalty multiplier applied ONLY to internal theta_R & Exam Mastered gate:
 *   eta(k) = 1.0 if k <= 2, else max(0.65, 1 - 0.10 * (k - 2))
 */
export function computeLookupEta(lookupCount: number, freeBudget = LEXICON_FREE_LOOKUP_BUDGET): number {
  const k = Math.max(0, Math.floor(lookupCount));
  if (k <= freeBudget) return 1.0;
  return Math.max(0.65, Math.round((1 - 0.1 * (k - freeBudget)) * 100) / 100);
}

/** Exam Integrity Law */
export function isExamValid(opts: {
  examMode: boolean;
  totalLookups: number;
  hintPeeks: number;
  paceOk: boolean;
}): boolean {
  return opts.examMode && opts.totalLookups === 0 && opts.hintPeeks === 0 && opts.paceOk;
}

/**
 * Decoupled Popover + Caret Clamp Geometry (keeps bubble inside [pad, vpW-bubbleW-pad]
 * while aiming triangle caret directly at the tapped anchor word!).
 */
export function computePopoverGeometry(opts: {
  anchorLeft: number;
  anchorRight: number;
  anchorTop: number;
  anchorBottom: number;
  vpWidth: number;
  vpHeight: number;
  bubbleWidth?: number;
  bubbleHeight?: number;
  edgePad?: number;
  cornerRadius?: number;
  bottomSafe?: number;
}): {
  boxLeft: number;
  boxTop: number;
  arrowLeft: number;
  placement: 'above' | 'below';
  bubbleWidth: number;
} {
  const pad = opts.edgePad ?? 12;
  const radius = opts.cornerRadius ?? 14;
  const bubbleW = Math.min(opts.bubbleWidth ?? 264, Math.max(200, opts.vpWidth - pad * 2));
  const bubbleH = opts.bubbleHeight ?? 146;
  const bottomSafe = opts.bottomSafe ?? 92;

  const anchorCenterX = (opts.anchorLeft + opts.anchorRight) / 2;
  const maxBoxLeft = Math.max(pad, opts.vpWidth - bubbleW - pad);
  const boxLeft = Math.min(maxBoxLeft, Math.max(pad, anchorCenterX - bubbleW / 2));

  const minArrow = radius + 8;
  const maxArrow = Math.max(minArrow, bubbleW - radius - 8);
  const arrowLeft = Math.min(maxArrow, Math.max(minArrow, anchorCenterX - boxLeft));

  const spaceBelow = opts.vpHeight - opts.anchorBottom - bottomSafe;
  const placement: 'above' | 'below' =
    spaceBelow >= bubbleH + 10 || opts.anchorTop < bubbleH + 56 ? 'below' : 'above';
  const boxTop =
    placement === 'below'
      ? Math.min(opts.vpHeight - bubbleH - 12, opts.anchorBottom + 8)
      : Math.max(12, opts.anchorTop - bubbleH - 8);

  return {
    boxLeft: Math.round(boxLeft),
    boxTop: Math.round(boxTop),
    arrowLeft: Math.round(arrowLeft),
    placement,
    bubbleWidth: Math.round(bubbleW),
  };
}

// ================= Revision 14.5: Duolingo 2-Tap (Normal <-> Slow) & DSP Math =================

export type WordPlaySpeedMode = 'normal' | 'slow';

export interface TapModeState {
  lastLemma: string | null;
  lastMode: WordPlaySpeedMode;
  lastTapMs: number;
}

export const TAP_RESET_WINDOW_MS = 6000;
export const TAP_DEBOUNCE_MS = 120;

export function countWordSyllables(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return 1;
  if (clean.length <= 3) return 1;
  const stripped = clean.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const groups = stripped.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

/**
 * Syllable-normalized slow factor:
 *   alpha_slow(w) = clamp(0.82 - 0.04 * max(0, 4 - S(w)), 0.68, 0.80)
 * 1 sym -> 0.70, 2 sym -> 0.74, 3 sym -> 0.78, 4+ sym -> 0.80
 */
export function computeAlphaSlow(word: string): number {
  const s = countWordSyllables(word);
  const raw = 0.82 - 0.04 * Math.max(0, 4 - s);
  return Math.round(Math.min(0.8, Math.max(0.68, raw)) * 100) / 100;
}

/** Maps syllable count into 3 natural neural TTS rate buckets. */
export function getSlowRateBucket(word: string): '-28%' | '-24%' | '-20%' {
  const s = countWordSyllables(word);
  if (s <= 2) return '-28%';
  if (s === 3) return '-24%';
  return '-20%';
}

/**
 * Pure 2-Tap state machine:
 * - Debounces accidental double-events within 120 ms.
 * - Tapping the same word again within 6000 ms flips normal -> slow -> normal.
 * - Different word or >6s idle resets cleanly to normal.
 */
export function resolveTapMode(
  prev: TapModeState,
  lemma: string,
  nowMs: number,
  resetWindowMs = TAP_RESET_WINDOW_MS,
  debounceMs = TAP_DEBOUNCE_MS
): { play: boolean; mode: WordPlaySpeedMode; nextState: TapModeState } {
  const clean = lemma.trim().toLowerCase();
  if (!clean) {
    return { play: false, mode: 'normal', nextState: prev };
  }
  const dt = nowMs - prev.lastTapMs;
  if (prev.lastLemma === clean && dt >= 0 && dt < debounceMs) {
    return { play: false, mode: prev.lastMode, nextState: prev };
  }
  const isRepeatInsideWindow =
    prev.lastLemma === clean && dt >= 0 && dt <= resetWindowMs;
  const nextMode: WordPlaySpeedMode =
    isRepeatInsideWindow && prev.lastMode === 'normal' ? 'slow' : 'normal';
  return {
    play: true,
    mode: nextMode,
    nextState: { lastLemma: clean, lastMode: nextMode, lastTapMs: nowMs },
  };
}

/** Raised-Cosine fade window: g(n) = 0.5 * (1 - cos(pi * n / N)) */
export function computeRaisedCosineGain(n: number, fadeLen: number): number {
  if (fadeLen <= 0) return 1;
  const clamped = Math.max(0, Math.min(fadeLen, n));
  return 0.5 * (1 - Math.cos((Math.PI * clamped) / fadeLen));
}

/** iOS WKWebView DAC cold-wake lead-in (seconds). */
export function getDacWakeLeadInSec(idleMs: number, wasSuspended: boolean): number {
  return idleMs > 2000 || wasSuspended ? 0.11 : 0.02;
}
