// Next-Gen On-Device 7-Stage Audit Engine Core v4 (Pure TypeScript, Zero DOM)
// Runs inside Web Worker (120 FPS UI) AND directly inside Node golden parity tests.
// Uses:
//   1) 80,000-word VOX1 binary dictionary + Algorithmic Voice-Guided Phonetic Repair
//   2) QuestionAST / AnswerAST + Incomplete Answer Guard
//   3) Learner Grammar Rules (Aux+Subj+V-ing, noun-in-verb-slot, collocations/articles)
//   4) POS-Trigram Perplexity Coherence Guard (H(T) -> P_coh)
//   5) 256-bit 1-Bit SimHash (Uint32Array + SWAR popcount) + Concept Graph + Anti-Echo
//   6) TaskSpec Gate (all 8 task constraints)
//   7) Strict WER (S+D+I) + Physical Fluency Equation (F_fluency) + Calibrated Pace
import type { TurnAuditAst, TurnAuditFix, TurnAuditRequest, TurnAuditResponse } from '../auditContract';
import { alignSpeechDp } from '../dpAlign';
import {
  DEFAULT_POS_TRIGRAM_SCORES,
  POS_BIT,
  charEditDist,
  charSimRatio,
  computePhysicalFluency,
  computePosTrigramCoherence,
  computeSimHash256,
  phoneticKeyAlgo,
  simHashCosineEstimate,
  type ParsedVoxPack,
} from './nextGenMath';

const IRREGULAR_LEMMAS: Record<string, string> = {
  went: 'go', gone: 'go', going: 'go',
  slept: 'sleep', asleep: 'sleep', sleepy: 'sleep', sleeping: 'sleep',
  woke: 'wake', awake: 'wake', waking: 'wake',
  bought: 'buy', buying: 'buy',
  ate: 'eat', eaten: 'eat', eating: 'eat',
  drank: 'drink', drunk: 'drink', drinking: 'drink',
  did: 'do', done: 'do', doing: 'do',
  wrote: 'write', written: 'write',
  spoke: 'speak', spoken: 'speak',
  took: 'take', taken: 'take',
  made: 'make', making: 'make',
  saw: 'see', seen: 'see',
  felt: 'feel', feeling: 'feel',
  spent: 'spend', spending: 'spend',
  read: 'read', ran: 'run', came: 'come', got: 'get', gave: 'give',
  enjoyed: 'enjoy', liked: 'like', loved: 'love', hated: 'hate',
  swam: 'swim', swimming: 'swim',
};

const SYNONYM_BRIDGE: Record<string, string> = {
  sleep: 'syn_sleep', bed: 'syn_sleep', nap: 'syn_sleep', rest: 'syn_sleep', tired: 'syn_sleep',
  eat: 'syn_eat', meal: 'syn_eat', food: 'syn_eat', cook: 'syn_eat', dinner: 'syn_eat', lunch: 'syn_eat', breakfast: 'syn_eat',
  work: 'syn_work', job: 'syn_work', office: 'syn_work', career: 'syn_work', task: 'syn_work',
  beach: 'syn_beach', sea: 'syn_beach', swim: 'syn_beach', ocean: 'syn_beach', sand: 'syn_beach',
  coffee: 'syn_coffee', cafe: 'syn_coffee', espresso: 'syn_coffee', latte: 'syn_coffee', tea: 'syn_coffee',
  travel: 'syn_travel', trip: 'syn_travel', flight: 'syn_travel', airport: 'syn_travel', vacation: 'syn_travel', holiday: 'syn_travel',
  study: 'syn_study', learn: 'syn_study', school: 'syn_study', university: 'syn_study', class: 'syn_study', exam: 'syn_study',
};

const ITS_CONFUSION_ADJS = new Set([
  'amazing', 'good', 'great', 'nice', 'fun', 'bad', 'hard', 'easy', 'very', 'really', 'so', 'too',
  'important', 'interesting', 'cold', 'hot', 'fresh', 'tasty', 'quiet', 'busy', 'big', 'small',
  'relaxing', 'helpful', 'useful', 'a', 'an', 'the',
]);

const DANGLING_TRANSITIVE = new Set(['liked', 'enjoyed', 'loved', 'hated', 'preferred', 'wanted', 'needed']);

const EXPLICIT_TYPOS: Record<string, string> = {
  cofe: 'coffee',
  coffe: 'coffee',
  cofee: 'coffee',
  morining: 'morning',
  mornig: 'morning',
  morninge: 'morning',
  taype: 'type',
  cokis: 'cookies',
  coki: 'cookie',
  examan: 'exam',
  howe: 'how',
  teh: 'the',
  becuase: 'because',
  definately: 'definitely',
  tommorow: 'tomorrow',
  resturant: 'restaurant',
  langauge: 'language',
  freind: 'friend',
  writting: 'writing',
  speeking: 'speaking',
  listning: 'listening',
};

const ING_TO_BASE: Record<string, string> = {
  doing: 'do', going: 'go', being: 'be', having: 'have', making: 'make', taking: 'take',
  coming: 'come', living: 'live', giving: 'give', using: 'use', writing: 'write', driving: 'drive',
  waking: 'wake', moving: 'move', leaving: 'leave', saving: 'save', loving: 'love', hating: 'hate',
  choosing: 'choose', losing: 'lose', sleeping: 'sleep', working: 'work', eating: 'eat', drinking: 'drink',
  playing: 'play', studying: 'study', reading: 'read', speaking: 'speak', listening: 'listen', watching: 'watch',
  walking: 'walk', talking: 'talk', looking: 'look', calling: 'call', cooking: 'cook', cleaning: 'clean',
  buying: 'buy', trying: 'try', running: 'run', swimming: 'swim', sitting: 'sit', getting: 'get',
  putting: 'put', stopping: 'stop', planning: 'plan', shopping: 'shop', traveling: 'travel', travelling: 'travel',
  spending: 'spend', starting: 'start', finishing: 'finish', staying: 'stay', visiting: 'visit', learning: 'learn',
  feeling: 'feel', thinking: 'think', helping: 'help', meeting: 'meet', checking: 'check', wearing: 'wear',
  paying: 'pay', enjoying: 'enjoy', relaxing: 'relax', seeing: 'see',
};

const NOUN_TO_VERB: Record<string, string> = {
  manager: 'manage', management: 'manage', decision: 'decide', teacher: 'teach', writer: 'write',
  speaker: 'speak', reader: 'read', worker: 'work', player: 'play', learner: 'learn',
  driver: 'drive', buyer: 'buy', planner: 'plan', organizer: 'organize', helper: 'help',
  leader: 'lead', maker: 'make', creator: 'create', education: 'educate', preparation: 'prepare',
  choice: 'choose', advice: 'advise', success: 'succeed', speech: 'speak',
};

const IRREGULAR_PAST_TO_BASE: Record<string, string> = {
  slept: 'sleep', went: 'go', ate: 'eat', drank: 'drink', woke: 'wake', bought: 'buy',
  brought: 'bring', thought: 'think', took: 'take', made: 'make', came: 'come', saw: 'see',
  got: 'get', gave: 'give', knew: 'know', spoke: 'speak', wrote: 'write', ran: 'run',
  left: 'leave', spent: 'spend',
};

const SAFE_A_VOWEL = new Set([
  'university', 'unique', 'unit', 'uniform', 'union', 'one', 'european', 'user', 'useful',
]);

const COLLOCATION_RULES: Array<{
  re: RegExp;
  wrong: string;
  fix: string;
  message: string;
  penalty: number;
}> = [
  { re: /\bin\s+future\b/i, wrong: 'in future', fix: 'in the future', message: 'Add "the": say "in the future".', penalty: 10 },
  { re: /\bafter\s+morning\b/i, wrong: 'after morning', fix: 'in the morning', message: 'Use "in the morning" instead of "after morning".', penalty: 10 },
  { re: /\bin\s+morning\b/i, wrong: 'in morning', fix: 'in the morning', message: 'Add "the": say "in the morning".', penalty: 10 },
  { re: /\bin\s+night\b/i, wrong: 'in night', fix: 'at night', message: 'Use "at night" instead of "in night".', penalty: 10 },
  { re: /\bgo\s+to\s+beach\b/i, wrong: 'go to beach', fix: 'go to the beach', message: 'Add "the": say "go to the beach".', penalty: 10 },
  { re: /\bgo\s+to\s+park\b/i, wrong: 'go to park', fix: 'go to the park', message: 'Add "the": say "go to the park".', penalty: 10 },
  { re: /\b(go|come|get|return|drive|walk)\s+to\s+home\b/i, wrong: 'to home', fix: 'home', message: 'Drop "to" before "home".', penalty: 10 },
  { re: /\bdiscuss\s+about\b/i, wrong: 'discuss about', fix: 'discuss', message: '"Discuss" does not take "about".', penalty: 10 },
  { re: /\bdepend(s|ed|ing)?\s+of\b/i, wrong: 'depend of', fix: 'depend on', message: 'Use "depend on" instead of "depend of".', penalty: 10 },
  { re: /\bmarried\s+with\b/i, wrong: 'married with', fix: 'married to', message: 'Use "married to" instead of "married with".', penalty: 10 },
];

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from',
  'is', 'are', 'was', 'were', 'am', 'be', 'been', 'do', 'does', 'did', 'you', 'your', 'i', 'my',
  'me', 'we', 'our', 'they', 'their', 'he', 'she', 'it', 'this', 'that', 'what', 'when', 'where',
  'why', 'how', 'who', 'which', 'would', 'could', 'should', 'can', 'will', 'have', 'has', 'had',
  'very', 'just', 'really', 'so', 'too',
]);

const TIME_CTX = new Set([
  'morning', 'night', 'evening', 'afternoon', 'yesterday', 'today', 'tomorrow', 'weekend',
  'week', 'month', 'year', 'hour', 'time', 'usually', 'often', 'always', 'never', 'early',
  'late', 'before', 'after',
]);

const VERB_HINTS = new Set([
  'am', 'is', 'are', 'was', 'were', 'be', 'been', 'do', 'does', 'did', 'have', 'has', 'had',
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
  'gave', 'tell', 'told', 'ask', 'say', 'said', 'manage', 'depends', 'allows',
  'works', 'studies', 'goes', 'comes', 'drinks', 'eats', 'sleeps', 'likes', 'loves',
  'prefers', 'needs', 'wants', 'uses', 'makes', 'takes', 'gives', 'keeps',
]);

const NON_VERB_ING = new Set([
  'morning', 'evening', 'nothing', 'something', 'anything', 'everything', 'during',
  'thing', 'building', 'ceiling', 'sibling', 'wedding', 'pudding', 'warning',
]);

const SAFE_WORDS_EXTRA = new Set([
  'a', 'i', 'ok', 'wifi', 'ebook', 'ebooks', 'barista', 'latte', 'espresso',
  'podcast', 'podcasts', 'playlist', 'playlists', 'workout', 'workouts',
  'checkup', 'overpacking', 'hood', "don't", "doesn't", "didn't", "can't", "won't",
  "isn't", "aren't", "wasn't", "weren't", "i'm", "it's", "that's", "there's",
  "we're", "they're", "you're", "i've", "you've", "i'll", "you'll", "i'd",
]);

function nowMs(): number {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
}

function tokenizeWords(raw: string): string[] {
  return String(raw || '')
    .toLowerCase()
    .split(/[^a-z0-9']+/)
    .map((t) => t.replace(/^'+|'+$/g, ''))
    .filter(Boolean);
}

function stemLite(word: string): string {
  const w = word.toLowerCase();
  if (IRREGULAR_LEMMAS[w]) return IRREGULAR_LEMMAS[w];
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
  if (w.endsWith('ing') && w.length > 5) return w.slice(0, -3);
  if (w.endsWith('ed') && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('er') && w.length > 5) return w.slice(0, -2);
  if (w.endsWith('ly') && w.length > 5) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) return w.slice(0, -1);
  return w;
}

function synKey(word: string): string {
  const s = stemLite(word);
  return SYNONYM_BRIDGE[s] || s;
}

function preserveCase(orig: string, fixed: string): string {
  if (/^[A-Z]/.test(orig)) {
    return fixed[0].toUpperCase() + fixed.slice(1);
  }
  return fixed;
}

function detectIntentLabel(q: string): string {
  const lower = String(q || '').trim().toLowerCase();
  if (/\b(what\s+time|when)\b/.test(lower)) return 'Time (When)';
  if (lower.startsWith('why')) return 'Reason (Why)';
  if (/\bhow\s+often\b/.test(lower)) return 'Frequency';
  if (lower.startsWith('where')) return 'Place (Where)';
  if (lower.startsWith('who')) return 'Person (Who)';
  if (/\bor\b/.test(lower) && /\b(prefer|like|choose|better)\b/.test(lower)) return 'Choice';
  if (/^(do|does|did|is|are|was|were|am|have|has|had|will|would|can|could|should)\b/.test(lower)) {
    return 'Yes/No';
  }
  if (lower.startsWith('how')) return 'Method (How)';
  return 'Open Detail';
}

function classifyPaceBand(wpm: number): string {
  if (wpm <= 0) return 'No Speech';
  if (wpm < 90) return 'Slow';
  if (wpm < 110) return 'Steady';
  if (wpm <= 155) return 'Natural & Confident';
  if (wpm <= 170) return 'Brisk';
  return 'Fast';
}

function replaceWordCi(text: string, wrong: string, fix: string): string {
  const esc = wrong.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`\\b${esc}\\b`, 'i'), fix);
}

function isKnownWord(w: string, pack: ParsedVoxPack | null): boolean {
  if (SAFE_WORDS_EXTRA.has(w)) return true;
  if (!pack) return false;
  return pack.wordRanks.has(w);
}

function voiceGuidedMatch(
  wrongLower: string,
  spokenTokens: string[],
  pack: ParsedVoxPack | null
): string | null {
  const wrongPhon = phoneticKeyAlgo(wrongLower);
  let bestScore = 0;
  let bestWord: string | null = null;
  for (const spk of spokenTokens) {
    if (spk.length < 3 || !isKnownWord(spk, pack)) continue;
    const spkPhon = phoneticKeyAlgo(spk);
    const sRatio = charSimRatio(wrongLower, spk);
    const phonMatch = Boolean(wrongPhon && wrongPhon === spkPhon);
    const phonSim = charSimRatio(wrongPhon, spkPhon);
    const tailMatch =
      wrongLower.length >= 4 &&
      spk.length >= 4 &&
      (spk.includes(wrongLower) ||
        charSimRatio(wrongLower, spk.slice(Math.max(0, spk.length - wrongLower.length))) >= 0.65);

    if (
      (phonMatch && (wrongPhon.length >= 3 || sRatio >= 0.45) && sRatio >= 0.3) ||
      (tailMatch && phonSim >= 0.55) ||
      (sRatio >= 0.55 && phonSim >= 0.55) ||
      sRatio >= 0.65
    ) {
      const score =
        sRatio * 0.55 + phonSim * 0.35 + (phonMatch ? 0.2 : 0) + (tailMatch ? 0.1 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestWord = spk;
      }
    }
  }
  return bestWord;
}

function symspellLookup80k(
  lower: string,
  pack: ParsedVoxPack | null,
  priorityWords: Set<string>
): string | null {
  if (!pack) return null;
  const first = lower[0];
  let bestTerm: string | null = null;
  let bestScore = -1;

  for (let dLen = -2; dLen <= 2; dLen += 1) {
    const targetLen = lower.length + dLen;
    if (targetLen < 2) continue;
    const bucket = pack.byBucket.get(`${first}:${targetLen}`);
    if (!bucket) continue;
    for (let i = 0; i < bucket.length; i += 1) {
      const cand = bucket[i];
      const dist = charEditDist(lower, cand);
      if (dist > 2 || dist === 0) continue;
      const freq = pack.wordRanks.get(cand) || 0;
      const isTopic = priorityWords.has(cand) ? 18000 : 0;
      const score = freq + isTopic - dist * 14000;
      if (score > bestScore) {
        bestScore = score;
        bestTerm = cand;
      }
    }
  }
  return bestTerm;
}

export function runAuditEngineV4(
  req: TurnAuditRequest,
  pack: ParsedVoxPack | null
): TurnAuditResponse {
  const tStart = nowMs();
  const qCtx = req.questionContext || '';

  // ------------------------------------------------------------------
  // Stage 1: Spell (80k VOX1 Dict + Algorithmic Voice-Guided Repair)
  // ------------------------------------------------------------------
  const tSpell = nowMs();
  const spokenTokens = tokenizeWords(req.spokenText);
  const priorityWords = new Set<string>();
  for (const w of [
    ...req.topic.title.split(/\s+/),
    ...(req.topic.conceptGraph?.core || []),
    ...(req.topic.conceptGraph?.actions || []),
    ...(req.topic.conceptGraph?.objects || []),
    ...tokenizeWords(qCtx),
  ]) {
    if (w.length >= 2) priorityWords.add(w.toLowerCase());
  }

  const spellFixes: TurnAuditFix[] = [];
  const correctedParts: string[] = [];
  for (const rawPiece of String(req.writtenText || '').trim().split(/\s+/).filter(Boolean)) {
    const m = /^([^a-zA-Z']*)([a-zA-Z']+)([^a-zA-Z']*)$/.exec(rawPiece);
    if (!m) {
      correctedParts.push(rawPiece);
      continue;
    }
    const [, leading, core, trailing] = m;
    const lower = core.toLowerCase();
    const known = isKnownWord(lower, pack);

    if (lower.length <= 2 || (known && !(lower in EXPLICIT_TYPOS))) {
      correctedParts.push(rawPiece);
      continue;
    }

    // 1) Voice-Guided Phonetic Repair FIRST
    const voiced = voiceGuidedMatch(lower, spokenTokens, pack);
    if (voiced && voiced !== lower) {
      spellFixes.push({
        category: 'spelling',
        source: 'phonetic_repair',
        wrong: lower,
        fix: voiced,
        message: `${lower} -> ${voiced} (matched spoken word)`,
        penalty: 12,
      });
      correctedParts.push(`${leading}${preserveCase(core, voiced)}${trailing}`);
      continue;
    }

    // 2) Explicit high-frequency learner typo
    if (lower in EXPLICIT_TYPOS) {
      const fix = EXPLICIT_TYPOS[lower];
      spellFixes.push({
        category: 'spelling',
        source: 'symspell',
        wrong: lower,
        fix,
        message: `${lower} -> ${fix}`,
        penalty: 12,
      });
      correctedParts.push(`${leading}${preserveCase(core, fix)}${trailing}`);
      continue;
    }

    // 3) 80k packed frequency dict lookup
    const suggested = symspellLookup80k(lower, pack, priorityWords);
    if (suggested && suggested !== lower) {
      spellFixes.push({
        category: 'spelling',
        source: 'symspell',
        wrong: lower,
        fix: suggested,
        message: `${lower} -> ${suggested}`,
        penalty: 12,
      });
      correctedParts.push(`${leading}${preserveCase(core, suggested)}${trailing}`);
      continue;
    }

    correctedParts.push(rawPiece);
  }
  const correctedText = correctedParts.join(' ');
  const spellScore = Math.max(15, 100 - spellFixes.length * 14);
  const spellMs = nowMs() - tSpell;

  // ------------------------------------------------------------------
  // Stage 2: QuestionAST / AnswerAST + Incomplete Answer Guard
  // ------------------------------------------------------------------
  const tAst = nowMs();
  const lower = correctedText.trim().toLowerCase();
  const words = tokenizeWords(lower);
  const auxMatch = /\b(do|does|did|is|are|was|were|am|have|has|had|will|would|can|could|should|may|might|must)\b/.exec(lower);
  const isNeg = /\b(not|n't|never|don't|didn't|doesn't|won't|can't|couldn't|wouldn't|shouldn't|isn't|aren't)\b/.test(lower);
  const detectedTense = /\b(did|was|were|had|yesterday|last\s+\w+|ago|went|slept|ate|drank|woke|bought|made|took|saw|got|gave|wrote|spoke|ran)\b/.test(lower)
    ? 'past_simple'
    : /\b(will|won't|going\s+to|tomorrow|next\s+\w+)\b/.test(lower)
    ? 'future'
    : /\b(am|is|are)\s+[a-z]{3,}ing\b/.test(lower)
    ? 'present_cont'
    : /\bwould\b/.test(lower)
    ? 'conditional'
    : 'present_simple';

  const hasSubject = /\b(i|you|we|they|he|she|it|there|my|our|their|his|her|this|that|people|everyone|someone|nobody|most|many|some)\b/.test(lower);
  const hasVerb =
    /\b(i'm|it's|that's|there's|we're|they're|you're|i've|i'll|i'd|don't|doesn't|didn't|can't|won't)\b/.test(lower) ||
    words.some(
      (w) =>
        VERB_HINTS.has(w) ||
        (w.length >= 5 && w.endsWith('ed')) ||
        (w.length >= 5 && w.endsWith('ing') && !NON_VERB_ING.has(w))
    );
  const lastWord = words[words.length - 1] || '';
  const trailingTruncated = lastWord.length === 1 && !/^[ia0-9]$/.test(lastWord);
  const isIncomplete =
    req.role === 'asker'
      ? words.length < 5 || trailingTruncated
      : words.length < 6 || trailingTruncated || !hasVerb || (!hasSubject && words.length < 7);

  const isWh = /^(what|when|where|who|whom|whose|which|why|how)\b/.test(lower) ||
    words.slice(0, 3).some((w) => /^(what|when|where|who|whom|whose|which|why|how)$/.test(w));
  const isYn = /^(do|does|did|is|are|was|were|am|have|has|had|will|would|can|could|should)\b/.test(lower);
  const questionType: TurnAuditAst['questionType'] =
    req.role === 'asker' ? (isWh ? 'wh_question' : isYn ? 'yes_no' : 'invalid') : null;

  const ast: TurnAuditAst & { isIncomplete: boolean } = {
    role: req.role,
    questionType,
    intentLabel: req.role === 'asker' ? detectIntentLabel(lower) : qCtx ? detectIntentLabel(qCtx) : null,
    auxiliary: auxMatch?.[1] || null,
    polarity: isNeg ? 'negative' : 'affirmative',
    detectedTense,
    contentLemmas: words.filter((w) => w.length >= 4),
    isIncomplete,
  };
  const astMs = nowMs() - tAst;

  // ------------------------------------------------------------------
  // Stage 3: Grammar, Learner Rules & Collocations
  // ------------------------------------------------------------------
  const tGram = nowMs();
  const grammarFixes: TurnAuditFix[] = [];
  let upgraded = correctedText.trim();
  let grammarPenalty = 0;
  const origTrimmed = String(req.writtenText || '').trim();

  if (req.role === 'answerer' && isIncomplete) {
    grammarFixes.push({
      category: 'incomplete_answer',
      source: 'ast',
      wrong: '',
      fix: '',
      message: 'Incomplete answer — write at least 6 words with a subject and verb.',
      penalty: 50,
    });
    grammarPenalty += 50;
  }
  if (origTrimmed && !/^[A-Z]/.test(origTrimmed)) {
    grammarFixes.push({
      category: 'mechanics',
      source: 'ast',
      wrong: '',
      fix: '',
      message: 'Start your sentence with a capital letter.',
      penalty: 8,
    });
    grammarPenalty += 8;
  }
  if (req.role === 'asker' && !origTrimmed.endsWith('?')) {
    grammarFixes.push({
      category: 'mechanics',
      source: 'ast',
      wrong: '',
      fix: '?',
      message: 'End your question with a question mark (?).',
      penalty: 10,
    });
    grammarPenalty += 10;
  }
  if (req.role === 'answerer' && origTrimmed.endsWith('?')) {
    grammarFixes.push({
      category: 'syntax',
      source: 'ast',
      wrong: '?',
      fix: '.',
      message: 'Write a statement answer instead of a question.',
      penalty: 20,
    });
    grammarPenalty += 20;
  }

  for (let i = 1; i < words.length; i += 1) {
    if (words[i] === words[i - 1]) {
      grammarFixes.push({
        category: 'grammar',
        source: 'ast',
        wrong: words[i],
        fix: '',
        message: `Remove repeated word "${words[i]}".`,
        penalty: 14,
      });
      grammarPenalty += 14;
      break;
    }
  }

  const pastCueRe = /\b(last\s+(night|week|month|year|weekend|summer|winter|morning|friday|monday|tuesday|wednesday|thursday|saturday|sunday)|yesterday|ago)\b/i;
  if (req.role === 'asker') {
    const isItMatch = /\b(is|was)\s+it\s+(you|we|they|he|she|i)\s+([a-z]+)\b/i.exec(lower);
    if (isItMatch) {
      const aux = pastCueRe.test(lower) ? 'did' : 'do';
      grammarFixes.push({
        category: 'grammar',
        source: 'ast',
        wrong: `${isItMatch[1]} it ${isItMatch[2]} ${isItMatch[3]}`,
        fix: `${aux} ${isItMatch[2]} ${isItMatch[3]}`,
        message: `Extra "is it" before "${isItMatch[2]} ${isItMatch[3]}". Use "${aux} ${isItMatch[2]} ${isItMatch[3]}".`,
        penalty: 28,
      });
      grammarPenalty += 28;
      if (/^what\s+time\s+is\s+it\s+you\s+sleep/i.test(lower)) {
        upgraded = pastCueRe.test(lower)
          ? 'What time did you go to sleep last night?'
          : 'What time do you usually go to sleep?';
      }
    }
  }

  const auxSubjVerb = /\b(do|does|did|can|could|will|would|should|may|might|must)\s+(you|i|we|they|he|she|it|people)\s+([a-z]+)\b/i.exec(lower);
  if (auxSubjVerb) {
    const [, aux, subj, verb] = auxSubjVerb;
    if (verb in ING_TO_BASE) {
      const base = ING_TO_BASE[verb];
      grammarFixes.push({
        category: 'pos',
        source: 'ast',
        wrong: verb,
        fix: base,
        message: `Use base verb "${base}" instead of "${verb}" after "${aux} ${subj}".`,
        penalty: 22,
      });
      grammarPenalty += 22;
      upgraded = replaceWordCi(upgraded, verb, base);
    } else if (verb in NOUN_TO_VERB) {
      const base = NOUN_TO_VERB[verb];
      grammarFixes.push({
        category: 'pos',
        source: 'ast',
        wrong: verb,
        fix: base,
        message: `Use base verb "${base}" instead of noun "${verb}" after "${aux} ${subj}".`,
        penalty: 22,
      });
      grammarPenalty += 22;
      upgraded = replaceWordCi(upgraded, verb, base);
    } else if (verb in IRREGULAR_PAST_TO_BASE) {
      const base = IRREGULAR_PAST_TO_BASE[verb];
      grammarFixes.push({
        category: 'grammar',
        source: 'ast',
        wrong: verb,
        fix: base,
        message: `After "${aux}", use base verb "${base}" instead of "${verb}".`,
        penalty: 18,
      });
      grammarPenalty += 18;
      upgraded = replaceWordCi(upgraded, verb, base);
    }
  } else if (req.role === 'answerer') {
    const subjNoun = /\b(i|you|we|they|he|she)\s+(?:(?:always|usually|often|sometimes|never|rarely|really|just|also)\s+)?([a-z]+)\b/i.exec(lower);
    if (subjNoun && subjNoun[2] in NOUN_TO_VERB) {
      const base = NOUN_TO_VERB[subjNoun[2]];
      grammarFixes.push({
        category: 'pos',
        source: 'ast',
        wrong: subjNoun[2],
        fix: base,
        message: `Use verb "${base}" instead of noun "${subjNoun[2]}".`,
        penalty: 22,
      });
      grammarPenalty += 22;
      upgraded = replaceWordCi(upgraded, subjNoun[2], base);
    }
  }

  if (req.role === 'asker' && pastCueRe.test(lower) && !/\b(did|was|were|had|could|would|should)\b/.test(lower)) {
    grammarFixes.push({
      category: 'grammar',
      source: 'ast',
      wrong: 'present',
      fix: 'did',
      message: 'Use past tense ("did") when referring to past time.',
      penalty: 20,
    });
    grammarPenalty += 20;
  }
  if (req.role === 'asker') {
    const missSubj = /^(do|does|did|can|could|will|would|should)\s+(like|want|need|go|sleep|work|study|eat|drink|prefer|visit|enjoy|use)\b/i.exec(lower);
    if (missSubj) {
      grammarFixes.push({
        category: 'grammar',
        source: 'ast',
        wrong: `${missSubj[1]} ${missSubj[2]}`,
        fix: `${missSubj[1]} you ${missSubj[2]}`,
        message: `Add subject "you" after "${missSubj[1]}".`,
        penalty: 20,
      });
      grammarPenalty += 20;
      upgraded = upgraded.replace(new RegExp(`^${missSubj[1]}\\s+${missSubj[2]}`, 'i'), `${missSubj[1]} you ${missSubj[2]}`);
    }

    // Rule v5-1: Missing auxiliary in Wh-question ("Where you live?" -> "Where do you live?")
    const missAuxWh = /^(where|when|why|what|how)\s+(you|they|we|he|she)\s+([a-z]{2,})\b/i.exec(lower);
    if (
      missAuxWh &&
      !/^(do|does|did|is|are|was|were|have|has|had|can|could|will|would|should|might|may|must)$/.test(missAuxWh[3])
    ) {
      const auxWord = missAuxWh[2] === 'he' || missAuxWh[2] === 'she' ? 'does' : 'do';
      const origSpan = `${missAuxWh[1]} ${missAuxWh[2]} ${missAuxWh[3]}`;
      const fixedSpan = `${missAuxWh[1]} ${auxWord} ${missAuxWh[2]} ${missAuxWh[3]}`;
      grammarFixes.push({
        category: 'syntax',
        source: 'ast_v5',
        wrong: origSpan,
        fix: fixedSpan,
        message: `Add helping verb "${auxWord}": "${fixedSpan}".`,
        penalty: 18,
      });
      grammarPenalty += 18;
      upgraded = replaceWordCi(upgraded, origSpan, fixedSpan);
    }
  }

  // Rule v5-2: "its" vs "it's" before adjective / article (using VOX2 POS lexicon!)
  const itsMatch = /\bits\s+([a-z]+)\b/i.exec(lower);
  if (itsMatch) {
    const nextW = itsMatch[1].toLowerCase();
    const posMask = pack?.posMasks.get(nextW) ?? 0;
    const isAdjOrArt = ITS_CONFUSION_ADJS.has(nextW) || ((posMask & POS_BIT.ADJ) !== 0 && (posMask & POS_BIT.NOUN) === 0);
    if (isAdjOrArt) {
      grammarFixes.push({
        category: 'grammar',
        source: 'pos_v5',
        wrong: `its ${nextW}`,
        fix: `it's ${nextW}`,
        message: `Use "it's" (short for "it is") before "${nextW}".`,
        penalty: 12,
      });
      grammarPenalty += 12;
      upgraded = replaceWordCi(upgraded, `its ${nextW}`, `it's ${nextW}`);
    }
  }

  // Rule v5-3: Dangling transitive verb at sentence end ("I liked." -> "I liked it.")
  const endMatch = /\b([a-z]+)[.?!]*$/i.exec(lower.trim());
  if (endMatch && DANGLING_TRANSITIVE.has(endMatch[1].toLowerCase())) {
    const verb = endMatch[1].toLowerCase();
    const prevSlice = lower.slice(0, endMatch.index).trim();
    if (/\b(i|we|they|he|she|you)$/.test(prevSlice)) {
      grammarFixes.push({
        category: 'syntax',
        source: 'ast_v5',
        wrong: verb,
        fix: `${verb} it`,
        message: `Add an object after "${verb}" (e.g. "${verb} it").`,
        penalty: 14,
      });
      grammarPenalty += 14;
      upgraded = upgraded.replace(new RegExp(`\\b${verb}([?!.]*)$`, 'i'), `${verb} it$1`);
    }
  }

  // Rule v5-4: Run-on / double clause without connector ("...it's amazing I liked it")
  const runOnRe = /\b(amazing|great|good|nice|fun|bad|tired|happy|hard|easy|beautiful|tasty|calm|relaxing)\s+(i|we|they|he|she)\s+([a-z]+ed|like|love|enjoy|hate|want|go|went|feel|think|prefer)\b/i;
  const runOnHit = runOnRe.exec(lower);
  if (runOnHit) {
    grammarFixes.push({
      category: 'syntax',
      source: 'clause_v5',
      wrong: `${runOnHit[1]} ${runOnHit[2]}`,
      fix: `${runOnHit[1]}, and ${runOnHit[2]}`,
      message: 'Join the two clauses with "and" or "because", or split into two sentences.',
      penalty: 14,
    });
    grammarPenalty += 14;
    upgraded = replaceWordCi(upgraded, `${runOnHit[1]} ${runOnHit[2]}`, `${runOnHit[1]}, and ${runOnHit[2]}`);
  }

  // Rule v5-5: Missing subject pronoun in declarative answer ("Is very good." -> "It is very good.")
  if (req.role === 'answerer') {
    const missSubjDecl = /^(is|was)\s+(very|really|so|quite|pretty|not|a|an|good|great|amazing|important|hard|easy|fun|nice)\b/i.exec(lower.trim());
    if (missSubjDecl) {
      const orig = `${missSubjDecl[1]} ${missSubjDecl[2]}`;
      const fixed = `It ${missSubjDecl[1].toLowerCase()} ${missSubjDecl[2]}`;
      grammarFixes.push({
        category: 'syntax',
        source: 'ast_v5',
        wrong: orig,
        fix: fixed,
        message: `Add subject "It" at the start: "${fixed}".`,
        penalty: 16,
      });
      grammarPenalty += 16;
      upgraded = upgraded.replace(new RegExp(`^${missSubjDecl[1]}\\s+${missSubjDecl[2]}`, 'i'), fixed);
    }
  }

  const whatThe = /\b(what|which)\s+the\s+(time|type|kind|sort)\b/i.exec(lower);
  if (whatThe) {
    grammarFixes.push({
      category: 'collocation',
      source: 'collocation',
      wrong: `${whatThe[1]} the ${whatThe[2]}`,
      fix: `${whatThe[1]} ${whatThe[2]}`,
      message: `Drop "the": say "${whatThe[1]} ${whatThe[2]}".`,
      penalty: 12,
    });
    grammarPenalty += 12;
    upgraded = replaceWordCi(upgraded, `${whatThe[1]} the ${whatThe[2]}`, `${whatThe[1]} ${whatThe[2]}`);
  }
  const whatType = /\b(what|which)\s+(type|kind|sort)\s+([a-z]+)\b/i.exec(lower);
  if (whatType && !['of', 'is', 'do', 'are'].includes(whatType[3])) {
    grammarFixes.push({
      category: 'collocation',
      source: 'collocation',
      wrong: `${whatType[1]} ${whatType[2]} ${whatType[3]}`,
      fix: `${whatType[1]} ${whatType[2]} of ${whatType[3]}`,
      message: `Add "of": say "${whatType[1]} ${whatType[2]} of ${whatType[3]}".`,
      penalty: 10,
    });
    grammarPenalty += 10;
    upgraded = replaceWordCi(upgraded, `${whatType[1]} ${whatType[2]} ${whatType[3]}`, `${whatType[1]} ${whatType[2]} of ${whatType[3]}`);
  }
  const aVowel = /\ba\s+([aeiou][a-z]+)\b/i.exec(lower);
  if (aVowel && !SAFE_A_VOWEL.has(aVowel[1]) && !aVowel[1].startsWith('uni') && !aVowel[1].startsWith('eu')) {
    grammarFixes.push({
      category: 'collocation',
      source: 'collocation',
      wrong: `a ${aVowel[1]}`,
      fix: `an ${aVowel[1]}`,
      message: `Use "an" before vowel sound "${aVowel[1]}".`,
      penalty: 10,
    });
    grammarPenalty += 10;
    upgraded = replaceWordCi(upgraded, `a ${aVowel[1]}`, `an ${aVowel[1]}`);
  }
  for (const rule of COLLOCATION_RULES) {
    const cm = rule.re.exec(lower);
    if (cm) {
      grammarFixes.push({
        category: 'collocation',
        source: 'collocation',
        wrong: rule.wrong,
        fix: rule.fix,
        message: rule.message,
        penalty: rule.penalty,
      });
      grammarPenalty += rule.penalty;
      upgraded = replaceWordCi(upgraded, cm[0], rule.fix);
    }
  }

  // Capitalize & punctuate upgrade
  upgraded = upgraded.trim().replace(/\s+\?/g, '?').replace(/\bi\b/g, 'I');
  if (upgraded && /^[a-z]/.test(upgraded)) upgraded = upgraded[0].toUpperCase() + upgraded.slice(1);
  if (req.role === 'asker' && upgraded && !upgraded.endsWith('?')) upgraded = upgraded.replace(/\.$/, '') + '?';
  if (req.role === 'answerer' && upgraded) {
    if (upgraded.endsWith('?')) upgraded = upgraded.replace(/\?+$/, '.');
    else if (!/[.!]$/.test(upgraded)) upgraded += '.';
  }
  const gramMs = nowMs() - tGram;

  // ------------------------------------------------------------------
  // Stage 4: POS-Trigram Perplexity Coherence Guard
  // ------------------------------------------------------------------
  const tCoh = nowMs();
  const coh = computePosTrigramCoherence(
    correctedText,
    req.role,
    { isIncomplete, invalidQuestion: questionType === 'invalid' },
    pack?.posTrigrams || DEFAULT_POS_TRIGRAM_SCORES
  );
  const cohFixes: TurnAuditFix[] = [];
  if (coh.probability < 0.45) {
    cohFixes.push({
      category: 'grammar',
      source: 'coherence',
      wrong: correctedText.trim(),
      fix: '',
      message: coh.reason
        ? `Sentence structure feels unnatural — check word order (${coh.reason}).`
        : 'Sentence structure feels unnatural — check word order.',
      penalty: 24,
    });
  }
  const cohMs = nowMs() - tCoh;

  // ------------------------------------------------------------------
  // Stage 5: 1-Bit SimHash (256-bit XOR+POPCNT) + Topic + Q-Match + Anti-Echo
  // ------------------------------------------------------------------
  const tSem = nowMs();
  const textHash = computeSimHash256(upgraded);
  const topicHash =
    pack?.topicHashes.get(req.topic.id) ||
    computeSimHash256(
      [
        req.topic.title,
        ...(req.topic.conceptGraph?.core || []),
        ...(req.topic.conceptGraph?.actions || []),
        ...(req.topic.conceptGraph?.objects || []),
      ].join(' ')
    );
  const simCos = Math.max(0, simHashCosineEstimate(textHash, topicHash));

  const content = tokenizeWords(upgraded).filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
  const lemmas = content.map(stemLite);
  const coreSet = new Set([
    ...req.topic.title.split(/\s+/).map(stemLite),
    ...(req.topic.conceptGraph?.core || []).map(synKey),
  ]);
  const ctxSet = new Set([
    ...(req.topic.conceptGraph?.actions || []).map(synKey),
    ...(req.topic.conceptGraph?.objects || []).map(synKey),
    ...Array.from(TIME_CTX).map(synKey),
  ]);
  const coreHits = new Set<string>();
  const ctxHits = new Set<string>();
  let wSum = 0;
  for (let i = 0; i < lemmas.length; i += 1) {
    const lem = lemmas[i];
    const sk = synKey(lem);
    if (coreSet.has(sk)) {
      if (!coreHits.has(lem)) {
        coreHits.add(lem);
        wSum += 1.0;
      }
    } else if (ctxSet.has(sk)) {
      if (!ctxHits.has(lem)) {
        ctxHits.add(lem);
        wSum += 0.65;
      }
    }
  }
  let rawTopic =
    0.5 * Math.min(1, wSum / 1.35) +
    0.22 * (ctxHits.size > 0 ? 1 : 0) +
    0.18 * Math.min(1, content.length / 5) +
    0.1 * simCos;
  if (coreHits.size === 0 && ctxHits.size === 0) rawTopic = Math.min(0.18, rawTopic * 0.4);
  else if (coreHits.size === 0 && ctxHits.size === 1) rawTopic = Math.min(0.24, rawTopic * 0.45);
  const topicScore = Math.round(Math.max(0, Math.min(1, rawTopic)) * 100);

  let qaMatchScore: number | undefined;
  const semFixes: TurnAuditFix[] = [];
  if (req.role === 'answerer') {
    const qTokens = tokenizeWords(qCtx);
    const qLemmas = new Set(
      qTokens.filter((w) => w.length >= 3 && !STOP_WORDS.has(w)).map(stemLite)
    );
    const aContent = tokenizeWords(upgraded).filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
    const fresh = aContent.filter((w) => !qLemmas.has(stemLite(w))).length;
    const novelty = aContent.length > 0 ? fresh / aContent.length : 0;
    const intent = detectIntentLabel(qCtx);
    const aLow = upgraded.toLowerCase();
    const tokCount = tokenizeWords(upgraded).length;

    if (tokCount < 3) {
      qaMatchScore = 18;
    } else if (novelty < 0.35) {
      qaMatchScore = 24;
      semFixes.push({
        category: 'topic',
        source: 'semantic',
        wrong: '',
        fix: '',
        message: 'Echo penalty: add your own fresh details instead of repeating the question.',
        penalty: 20,
      });
    } else {
      const explicitYesNo = /\b(yes|no|yeah|nope|sure|definitely|actually|of\s+course|not\s+really|depends|i\s+do|i\s+don't|i\s+did|i\s+am|i\s+can)\b/.test(aLow);
      const implicitYesNoStance = /\b(i\s+(really\s+|always\s+|usually\s+|never\s+)?(love|loved|enjoy|enjoyed|like|liked|hate|hated|prefer|preferred|think|feel|went|visited|tried|bought|slept|ate)|it\s+(is|was|feels?|looks?)\s+(really\s+|very\s+)?(amazing|great|good|fun|hard|easy|nice|relaxing|worth))\b/.test(aLow);
      const matched =
        intent === 'Time (When)'
          ? /\b(at\s+\d+|o'clock|am|pm|\d{1,2}:\d{2}|morning|afternoon|evening|night|midnight|noon|today|tomorrow|yesterday|weekend|early|late|before|after|around|about)\b/.test(aLow)
          : intent === 'Reason (Why)'
          ? /\b(because|since|so\s+that|due\s+to|reason|helps?\s+me|makes?\s+me|i\s+want|i\s+need|i\s+like|i\s+love|i\s+prefer|to\s+[a-z]{3,})\b/.test(aLow)
          : intent === 'Frequency'
          ? /\b(always|usually|often|sometimes|rarely|never|daily|weekly|once|twice|every\s+\w+)\b/.test(aLow)
          : intent === 'Place (Where)'
          ? /\b(at\s+home|in\s+the|near|online|home|office|school|university|library|cafe|shop|market|park|gym|beach|city|room|restaurant|airport)\b/.test(aLow)
          : intent === 'Yes/No'
          ? (explicitYesNo || implicitYesNoStance) && tokCount >= 6
          : fresh >= 2;
      qaMatchScore = matched ? Math.min(100, 78 + (tokCount >= 6 ? 12 : 0) + (tokCount >= 9 ? 6 : 0)) : 38;
    }
  }
  const semMs = nowMs() - tSem;

  // ------------------------------------------------------------------
  // Stage 6: TaskSpec Gate (8 Task Constraints)
  // ------------------------------------------------------------------
  const tTask = nowMs();
  let taskPassed = true;
  let taskNote: string | null = null;
  if (req.taskSpec && req.taskSpec.kind && req.taskSpec.kind !== 'open') {
    const upLow = upgraded.toLowerCase();
    const spkLow = String(req.spokenText || '').toLowerCase();
    const taskKind = req.taskSpec.kind as string;
    switch (taskKind) {
      case 'tense_past':
      case 'past_simple':
        taskPassed = ast.detectedTense === 'past_simple';
        taskNote = taskPassed ? 'Past tense task met.' : 'Use past simple tense (did / was / were / yesterday).';
        break;
      case 'tense_future':
      case 'future':
        taskPassed = ast.detectedTense === 'future';
        taskNote = taskPassed ? 'Future tense task met.' : 'Use future tense (will / going to).';
        break;
      case 'present_continuous':
      case 'present_cont':
        taskPassed = ast.detectedTense === 'present_cont';
        taskNote = taskPassed ? 'Present continuous task met.' : 'Use am/is/are + verb-ing.';
        break;
      case 'negative_question':
      case 'negative':
        taskPassed = ast.polarity === 'negative';
        taskNote = taskPassed ? 'Negative form task met.' : "Use a negative form (don't / didn't / won't).";
        break;
      case 'conditional_would':
      case 'conditional':
        taskPassed = upLow.includes('would');
        taskNote = taskPassed ? 'Conditional task met.' : 'Include "would" in your sentence.';
        break;
      case 'polite_indirect':
        taskPassed = /\b(could\s+you\s+tell\s+me|would\s+you\s+mind|do\s+you\s+know|may\s+i\s+ask|can\s+you\s+explain)\b/.test(upLow);
        taskNote = taskPassed ? 'Polite indirect question met.' : 'Start politely (e.g. "Could you tell me...").';
        break;
      case 'must_include': {
        const missing = (req.taskSpec.mustInclude || []).find((w) => !upLow.includes(w.toLowerCase()));
        taskPassed = !missing;
        taskNote = missing ? `Include required word: "${missing}".` : 'Required word included.';
        break;
      }
      case 'taboo_forbid':
      case 'taboo': {
        const hit = (req.taskSpec.tabooWords || []).find((w) => {
          const clean = w.replace(/[^a-z]/gi, '').toLowerCase();
          if (!clean) return false;
          const re = new RegExp(`\\b${clean}\\b`, 'i');
          return re.test(upLow) || re.test(spkLow);
        });
        taskPassed = !hit;
        taskNote = hit ? `Avoid taboo word: "${hit}".` : 'Taboo rule respected.';
        break;
      }
      default:
        break;
    }
  }
  const taskMs = nowMs() - tTask;

  // ------------------------------------------------------------------
  // Stage 7: Strict WER Alignment + Physical Fluency (F_fluency)
  // ------------------------------------------------------------------
  const tSpeech = nowMs();
  const expWords = tokenizeWords(correctedText);
  const spkWords = spokenTokens;
  const effectiveActiveSec = Math.max(
    1.2,
    req.acoustics.activeSpeechSec > 0.35
      ? req.acoustics.activeSpeechSec
      : req.acoustics.voicedSec > 0.35
      ? req.acoustics.voicedSec
      : req.acoustics.durationSec
  );
  const paceWpm =
    spkWords.length === 0 && req.acoustics.voicedSec < 0.3
      ? 0
      : Math.round(
          Math.max(35, Math.min(290, (Math.max(1, spkWords.length || expWords.length) / effectiveActiveSec) * 60))
        );
  const paceLabel = classifyPaceBand(paceWpm);
  const fluency = computePhysicalFluency({
    wpm: paceWpm,
    longPauseCount: req.acoustics.longPauseCount || 0,
    wordCount: Math.max(1, spkWords.length || expWords.length),
  });

  // 5-Transition DP Speech Alignment w/ Merge/Split & Typo-Aware Credit (zero Double Jeopardy!)
  const dpRes = alignSpeechDp({
    rawWrittenText: req.writtenText,
    repairedText: correctedText,
    spokenText: req.spokenText,
  });
  const voiceMatchPct = dpRes.voiceMatchPct;
  const speakScore = Math.round(Math.max(0, Math.min(100, 0.65 * voiceMatchPct + 0.35 * fluency)));
  const typoCreditNotes: TurnAuditFix[] = dpRes.typoCreditedWords.slice(0, 3).map((w) => ({
    category: 'alignment',
    source: 'dp_typo_credit',
    wrong: '',
    fix: w,
    message: `Pronounced right — check spelling of "${w}".`,
    penalty: 0,
  }));
  const speechMs = nowMs() - tSpeech;

  // ------------------------------------------------------------------
  // Final Honesty-Capped Scores & Upgrade Suppression
  // ------------------------------------------------------------------
  const fixes = [...spellFixes, ...grammarFixes, ...cohFixes, ...semFixes, ...typoCreditNotes];
  const totalPenalty = Math.min(90, grammarPenalty + spellFixes.length * 12);
  const qGrammarAst = Math.max(10, 100 - Math.min(90, grammarPenalty));
  let writeRaw = Math.min(
    0.4 * coh.probability * 100 + 0.35 * qGrammarAst + 0.25 * spellScore,
    100 - totalPenalty
  );
  if (req.role === 'answerer' && isIncomplete) writeRaw = Math.min(writeRaw, 50);
  else if (coh.probability < 0.45) writeRaw = Math.min(writeRaw, 65);
  else if (fixes.length > 0) writeRaw = Math.min(writeRaw, 88);
  const writeScore = Math.round(Math.max(10, Math.min(100, writeRaw)));

  const x = Math.max(0, Math.min(1, topicScore / 100));
  const smoothTopic = 0.25 + 0.75 / (1 + Math.exp(-9 * (x - 0.42)));
  const timeBonus =
    req.writeTotalSec > 0 && req.writeRemainingSec > 0
      ? Math.max(0, Math.min(8, (req.writeRemainingSec / req.writeTotalSec) * 8))
      : 0;

  let overallRaw: number;
  if (req.role === 'asker') {
    overallRaw =
      (0.48 * writeScore + 0.4 * speakScore + 0.12 * topicScore) * smoothTopic +
      (topicScore >= 45 ? timeBonus : 0);
    if (questionType === 'invalid') overallRaw = Math.min(overallRaw, 22);
    else if (writeScore <= 70) overallRaw = Math.min(overallRaw, writeScore + 16);
  } else {
    const qa = qaMatchScore ?? 50;
    overallRaw =
      (0.34 * qa + 0.34 * writeScore + 0.24 * speakScore + 0.08 * topicScore) *
        (0.62 + 0.38 * smoothTopic) +
      (qa >= 60 && !isIncomplete ? timeBonus : 0);
    if (isIncomplete) overallRaw = Math.min(overallRaw, 50);
    else if (qa <= 35) overallRaw = Math.min(overallRaw, 48);
    else if (writeScore <= 70) overallRaw = Math.min(overallRaw, writeScore + 16);
  }
  const overallScore = Math.round(Math.max(0, Math.min(100, overallRaw)));

  const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  const suggestedUpgrade =
    !isIncomplete &&
    upgraded &&
    norm(upgraded) !== norm(req.writtenText) &&
    (spellFixes.length > 0 || grammarFixes.length > 0)
      ? upgraded
      : null;

  const totalMs = nowMs() - tStart;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;

  return {
    contractVersion: '1.0',
    engine: 'local-v4-worker',
    role: req.role,
    overallScore,
    ast,
    topicScore,
    coherenceScore: coh.score,
    coherenceProbability: coh.probability,
    taskPassed,
    taskNote,
    qaMatchScore,
    writeScore,
    speakScore,
    voiceMatchPct,
    paceWpm,
    paceLabel,
    fixes,
    suggestedUpgrade,
    telemetry: {
      engineVersion: 'ts-worker-v5.0.0',
      stagesMs: {
        spell: r3(spellMs),
        ast: r3(astMs),
        grammar: r3(gramMs),
        coherence: r3(cohMs),
        topic: r3(semMs),
        task: r3(taskMs),
        speech: r3(speechMs),
        totalMs: r3(totalMs),
      },
      totalMs: r3(totalMs),
    },
  };
}
