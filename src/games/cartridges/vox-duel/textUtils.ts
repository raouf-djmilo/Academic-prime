// Lightweight Pure Text Utility Helpers for VoxDuel (Revision 32)
// Replaces heavy grammarAudit / speechScoring / spellCheck / dpAlign imports.
// Zero DOM, zero dictionaries, zero regex backtracking risks.
// Includes Ordered LCS Alignment with spelling-fix equivalence & +extra detection.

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
  ran: 'run', came: 'come', got: 'get', gave: 'give',
  enjoyed: 'enjoy', liked: 'like', loved: 'love', hated: 'hate',
  swam: 'swim', swimming: 'swim',
};

export function normalizeText(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[^a-z0-9'\s-]/g, ' ')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeWords(raw: string): string[] {
  const norm = normalizeText(raw).replace(/'/g, '');
  return norm ? norm.split(' ').filter(Boolean) : [];
}

export function lemmatizeLite(word: string): string {
  const w = String(word || '').toLowerCase().replace(/[^a-z]/g, '');
  if (w.length <= 3) return w;
  if (IRREGULAR_LEMMAS[w]) return IRREGULAR_LEMMAS[w];
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
  if (w.endsWith('ing') && w.length > 5) return w.slice(0, -3);
  if (w.endsWith('ed') && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) return w.slice(0, -1);
  return w;
}

export function shannonEntropy(raw: string): number {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  if (!cleaned.length) return 0;
  const counts = new Map<string, number>();
  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    counts.set(ch, (counts.get(ch) || 0) + 1);
  }
  let h = 0;
  for (const c of counts.values()) {
    const p = c / cleaned.length;
    h -= p * Math.log2(p);
  }
  return Number(h.toFixed(3));
}

const SHORT_NO_VOWEL_ALLOWLIST = new Set([
  'tv', 'pc', 'uk', 'us', 'mr', 'ms', 'dr', 'vs', 'hr', 'km', 'kg', 'dj', 'cd', 'pm', 'cm', 'mm', 'ft', 'lb', 'st', 'rd',
]);

/**
 * Deterministic check for random/gibberish tokens (e.g. "jh", "avhah", "asdfg", "qwrty")
 * while keeping real English words and common abbreviations safe.
 */
export function isLikelyGibberishToken(rawToken: string): boolean {
  const w = String(rawToken || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  if (!w) return false;
  if (/^\d+$/.test(w)) return false;
  if (SHORT_NO_VOWEL_ALLOWLIST.has(w)) return false;
  // 4+ identical characters in a row
  if (/(.)\1{3,}/.test(w)) return true;
  // 2+ letter alphabetic token with zero vowels (e.g. "jh", "bc", "fgh", "dfg")
  if (w.length >= 2 && /^[a-z]+$/.test(w) && !/[aeiouy]/.test(w)) return true;
  // Keyboard mash rows or impossible consonant-pair/cluster bursts
  if (/(asdf|fdsa|qwer|rewq|zxcv|vcxz|hjkl|lkjh|jklm|mnbv|qazw)/.test(w)) return true;
  if (/[bcdfghjklmnpqrstvwxz]{5,}/.test(w)) return true;
  if (/(vh|hj|jh|zj|qj|xj|jq|qx|vq|zx|kz|jf|jg|jd|jk|jl|jz|gv|fv|bv|cv|dv|pv|xv|kv)/.test(w)) return true;
  return false;
}

export function countGibberishTokens(raw: string): number {
  const words = tokenizeWords(raw);
  let count = 0;
  for (const w of words) {
    if (isLikelyGibberishToken(w)) count += 1;
  }
  return count;
}

export function isGibberishText(raw: string): boolean {
  const words = tokenizeWords(raw);
  if (words.length === 0) return true;
  if (countGibberishTokens(raw) >= 2) return true;
  if (shannonEntropy(raw) < 2.1) return true;
  const hasLongRepeat = /(.)\1{4,}/i.test(raw);
  if (hasLongRepeat) return true;
  const mashWords = words.filter((w) => w.length >= 6 && !/[aeiouy0-9]/.test(w));
  if (mashWords.length > 0 && mashWords.length >= Math.ceil(words.length / 2)) return true;
  return false;
}

export function computeSimpleEchoRatio(questionText: string, answerText: string): number {
  const qTokens = tokenizeWords(questionText);
  const aTokens = tokenizeWords(answerText);
  if (qTokens.length === 0 || aTokens.length === 0) return 0;
  const qSet = new Set(qTokens);
  let hits = 0;
  for (const t of aTokens) {
    if (qSet.has(t)) hits += 1;
  }
  return Number((hits / aTokens.length).toFixed(3));
}

import { containsUnsafeText } from './safety';

export const HLR_SKILL_LABELS: Record<string, string> = {
  spelling: 'Spelling',
  pos_verb_slot: 'Verb Forms',
  missing_article: 'Articles',
  collocation: 'Natural Phrases',
  word_order: 'Word Order',
  tense_echo: 'Tense Match',
  question_format: 'Question Format',
  incomplete_sentence: 'Full Sentences',
  spoken_insertions: 'Clean Read-Aloud',
  pace_fluency: 'Speaking Pace',
};

export function formatSkillLabel(key: string): string {
  const clean = String(key || '').trim();
  if (HLR_SKILL_LABELS[clean]) return HLR_SKILL_LABELS[clean];
  return clean
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function isNonSpeechTranscript(raw: string): boolean {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return true;
  return (
    s === '[noise]' ||
    s === '[non-english]' ||
    s.startsWith('[noise') ||
    s.startsWith('[non-english') ||
    s.includes('no english speech')
  );
}

export function formatNonSpeechTranscript(raw: string): string {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('non-english')) {
    return 'Non-English speech detected — please speak in English.';
  }
  return 'No clear English speech detected.';
}

export function hasQuestionCue(raw: string): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return false;
  if (trimmed.endsWith('?')) return true;
  return /^(what|when|where|who|whom|whose|which|why|how|do|does|did|is|are|was|were|am|have|has|had|will|would|can|could|should|may|might)\b/i.test(
    trimmed
  );
}

const URL_OR_PROMO_RE = /(https?:\/\/\S+|www\.\S+|t\.me\/\S+|@[a-z0-9_]{3,}|\b\d[\d\s\-()]{6,}\d\b)/i;
const ENGLISH_FUNC_WORDS = new Set([
  'the', 'a', 'an', 'is', 'are', 'was', 'were', 'do', 'does', 'did', 'to', 'of', 'in', 'on', 'for',
  'with', 'and', 'or', 'but', 'if', 'because', 'what', 'why', 'how', 'when', 'where', 'which', 'who',
  'you', 'your', 'i', 'my', 'me', 'we', 'our', 'they', 'their', 'it', 'its', 'this', 'that', 'can',
  'could', 'would', 'should', 'will', 'have', 'has', 'had', 'not', 'very', 'more', 'most', 'about',
  'from', 'into', 'like', 'prefer', 'think', 'believe', 'usually', 'often',
]);
const ARABIZI_FRENCH_MARKERS = new Set([
  'kifach', 'rak', 'rani', 'machi', 'bezaf', 'bezzaf', 'khoya', 'kho', 'wach', 'lyoum', 'chhal',
  'bghit', 'dial', 'dyal', 'nta', 'nti', 'haka', 'bzzaf', 'marak', 'saha', 'sahit', 'pourquoi',
  'comment', 'avec', 'suis', 'dans', 'mais', 'tres', 'bonjour', 'salut', 'merci', 'estce', 'parce',
  'nous', 'vous', 'sont', 'pour', 'cest', 'quoi', 'quand', 'votre', 'notre', 'aussi', 'toujours',
]);

export function hasUrlOrPromo(raw: string): boolean {
  return URL_OR_PROMO_RE.test(String(raw || ''));
}

export function detectNonEnglishDraft(raw: string): boolean {
  const words = tokenizeWords(raw);
  if (words.length < 2) return false;
  let enHits = 0;
  let nonEnHits = 0;
  for (const w of words) {
    if (ENGLISH_FUNC_WORDS.has(w)) enHits += 1;
    if (ARABIZI_FRENCH_MARKERS.has(w)) nonEnHits += 1;
  }
  // Strictly zero English function words + >=2 clear non-English markers (zero false positives)
  return enHits === 0 && nonEnHits >= 2;
}

export function isBareDontKnowAnswer(raw: string): boolean {
  const norm = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!norm) return false;
  return /^(i\s+(don'?t|do\s+not)\s+know|idk|i\s+dunno|no\s+idea|nothing|i\s+have\s+no\s+idea|not\s+sure|i\s+(don'?t|do\s+not)\s+know\s+(nothing|anything))\.?$/i.test(
    norm
  );
}

export function computeUniqueRatio(tokens: string[]): number {
  if (tokens.length === 0) return 0;
  return Number((new Set(tokens).size / tokens.length).toFixed(3));
}

export interface Stage0Result {
  ok: boolean;
  code?:
    | 'too_short'
    | 'unsafe'
    | 'url_promo'
    | 'non_alpha'
    | 'gibberish'
    | 'low_variety'
    | 'non_english'
    | 'not_question'
    | 'bare_idk'
    | 'echo';
  reason?: string;
}

/**
 * Shared 0-Token Stage-0 Gate (<1ms) used at Confirm & before calling Worker.
 * NEVER rejects off-topic by keywords — semantic topic relevance stays with Gemini.
 */
export function runStage0TextGate(params: {
  role: 'asker' | 'answerer';
  text: string;
  questionContext?: string;
  enforceConfirmMin?: boolean;
}): Stage0Result {
  const trimmed = String(params.text || '').trim();
  const words = tokenizeWords(trimmed);
  const minWords = params.enforceConfirmMin ? (params.role === 'asker' ? 3 : 6) : 3;

  if (containsUnsafeText(trimmed)) {
    return {
      ok: false,
      code: 'unsafe',
      reason: 'Please keep your message respectful and classroom-safe.',
    };
  }
  if (hasUrlOrPromo(trimmed)) {
    return {
      ok: false,
      code: 'url_promo',
      reason: 'Links, handles, and phone numbers are not allowed.',
    };
  }
  if (params.role === 'answerer' && isBareDontKnowAnswer(trimmed)) {
    return {
      ok: false,
      code: 'bare_idk',
      reason: 'Share a short reason or opinion instead of just "I don\'t know".',
    };
  }
  if (words.length < minWords) {
    return {
      ok: false,
      code: 'too_short',
      reason:
        params.role === 'asker'
          ? 'Write at least 3 words to form a clear question.'
          : 'Write a fuller sentence (at least 6 words) to answer clearly.',
    };
  }
  const alphaWords = words.filter((w) => /[a-z]{2,}/i.test(w));
  if (alphaWords.length < 2) {
    return {
      ok: false,
      code: 'non_alpha',
      reason: 'Use real English words instead of only numbers.',
    };
  }
  if (detectNonEnglishDraft(trimmed)) {
    return {
      ok: false,
      code: 'non_english',
      reason: 'Please write your response in English.',
    };
  }
  if (isGibberishText(trimmed)) {
    return {
      ok: false,
      code: 'gibberish',
      reason: 'Please write a real English sentence before locking.',
    };
  }
  if (words.length >= 6 && computeUniqueRatio(words) < 0.4) {
    return {
      ok: false,
      code: 'low_variety',
      reason: 'Avoid repeating the same words — add a complete idea.',
    };
  }
  if (params.role === 'asker' && !hasQuestionCue(trimmed)) {
    return {
      ok: false,
      code: 'not_question',
      reason: 'Ask a question (start with What/Why/How/Do/Is or end with "?").',
    };
  }
  if (params.role === 'answerer' && params.questionContext) {
    const qWords = tokenizeWords(params.questionContext);
    const qSet = new Set(qWords);
    const echoRatio = computeSimpleEchoRatio(params.questionContext, trimmed);
    const novelContentWords = words.filter((w) => w.length >= 4 && !qSet.has(w)).length;
    if (qWords.length >= 3 && echoRatio >= 0.83 && words.length <= qWords.length + 2 && novelContentWords < 2) {
      return {
        ok: false,
        code: 'echo',
        reason: 'Echo penalty: add your own fresh details instead of repeating the question.',
      };
    }
  }
  return { ok: true };
}

export interface LcsAlignmentEntry {
  expected: string;
  spoken: string | null;
  status: 'exact' | 'near' | 'miss';
  similarity: number;
}

export interface LcsAlignmentOutput {
  alignments: LcsAlignmentEntry[];
  extraSpokenWords: string[];
  usedSpokenIndices: Set<number>;
}

export interface InlineDiffToken {
  kind: 'ok' | 'spelling' | 'replace' | 'remove' | 'add';
  text: string;
  fix?: string;
}

export interface SpeakingWordCheck {
  text: string;
  status: 'clear' | 'unclear' | 'missed' | 'extra';
}

export function levenshteinDistance(a: string, b: string): number {
  const s = String(a || '').toLowerCase();
  const t = String(b || '').toLowerCase();
  const m = s.length;
  const n = t.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;
  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

export function isRemovalFix(fix: string): boolean {
  const s = String(fix || '').trim().toLowerCase();
  return !s || s === '(remove)' || s === 'remove' || s === 'delete' || s === '(delete)' || s === 'none';
}

function isFuzzyTypoMatch(a: string, b: string): boolean {
  // Strictly guard length >= 4 so short function words (do/to, in/on, is/as) are NEVER conflated
  if (a.length < 4 || b.length < 4) return false;
  return levenshteinDistance(a, b) <= 2;
}

/**
 * Ordered LCS alignment between written text and Gemini's literal English transcript.
 * Zero double jeopardy: single-word spelling/verb fixes (e.g. taype -> type) AND fuzzy
 * edit-distance <= 2 matches on words length >= 4 (e.g. expresso <-> espresso) match
 * cleanly without false missed/+extra double penalties.
 */
export function buildOrderedLcsAlignments(
  writtenText: string,
  spokenTranscript: string,
  fixPairs: Array<{ wrong: string; fix: string }> = []
): LcsAlignmentOutput {
  const exp = tokenizeWords(writtenText);
  if (exp.length === 0) return { alignments: [], extraSpokenWords: [], usedSpokenIndices: new Set() };
  if (isNonSpeechTranscript(spokenTranscript)) {
    return {
      alignments: exp.map((w) => ({ expected: w, spoken: null, status: 'miss', similarity: 0 })),
      extraSpokenWords: [],
      usedSpokenIndices: new Set(),
    };
  }
  const spk = tokenizeWords(spokenTranscript);
  if (spk.length === 0) {
    return {
      alignments: exp.map((w) => ({ expected: w, spoken: null, status: 'miss', similarity: 0 })),
      extraSpokenWords: [],
      usedSpokenIndices: new Set(),
    };
  }

  const equivMap = new Map<string, Set<string>>();
  for (const pair of fixPairs) {
    if (isRemovalFix(pair.fix)) continue;
    const wTokens = tokenizeWords(pair.wrong);
    const fTokens = tokenizeWords(pair.fix);
    if (wTokens.length === 1 && fTokens.length === 1) {
      const set = equivMap.get(wTokens[0]) || new Set<string>();
      set.add(fTokens[0]);
      equivMap.set(wTokens[0], set);
    }
  }

  const pairScore = (expectedTok: string, spokenTok: string): { status: 'exact' | 'near'; sim: number; weight: number } | null => {
    if (spokenTok === expectedTok) return { status: 'exact', sim: 1, weight: 2.0 };
    const altFixes = equivMap.get(expectedTok);
    if (altFixes && altFixes.has(spokenTok)) return { status: 'exact', sim: 1, weight: 2.0 };
    const spkLem = lemmatizeLite(spokenTok);
    if (spkLem === lemmatizeLite(expectedTok)) return { status: 'near', sim: 0.85, weight: 1.6 };
    if (altFixes) {
      for (const alt of altFixes) {
        if (spkLem === lemmatizeLite(alt)) return { status: 'near', sim: 0.85, weight: 1.6 };
      }
    }
    if (isFuzzyTypoMatch(expectedTok, spokenTok)) {
      return { status: 'near', sim: 0.82, weight: 1.4 };
    }
    return null;
  };

  const m = exp.length;
  const n = spk.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      const match = pairScore(exp[i], spk[j]);
      const diag = match ? dp[i + 1][j + 1] + match.weight : -1;
      dp[i][j] = Math.max(diag, dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const alignments: LcsAlignmentEntry[] = new Array(m);
  const usedSpokenIndices = new Set<number>();
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    const match = pairScore(exp[i], spk[j]);
    const diagScore = match ? dp[i + 1][j + 1] + match.weight : -1;
    if (match && Math.abs(dp[i][j] - diagScore) < 1e-6) {
      alignments[i] = {
        expected: exp[i],
        spoken: spk[j],
        status: match.status,
        similarity: match.sim,
      };
      usedSpokenIndices.add(j);
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      alignments[i] = { expected: exp[i], spoken: null, status: 'miss', similarity: 0 };
      i += 1;
    } else {
      j += 1;
    }
  }
  while (i < m) {
    alignments[i] = { expected: exp[i], spoken: null, status: 'miss', similarity: 0 };
    i += 1;
  }

  const extraSpokenWords: string[] = [];
  for (let sIdx = 0; sIdx < n; sIdx += 1) {
    if (!usedSpokenIndices.has(sIdx)) extraSpokenWords.push(spk[sIdx]);
  }

  return { alignments, extraSpokenWords, usedSpokenIndices };
}

/**
 * Deterministic Inline Diff between writtenText and modelText (up) via LCS + fixPairs.
 * Highlights removed/extra words in red strikethrough, spelling/grammar swaps in amber,
 * and inserted model words (+you, +were) in emerald so the corrected sentence reads completely.
 */
export function buildInlineWritingDiff(
  writtenText: string,
  modelText: string | null | undefined,
  fixPairs: Array<{ wrong: string; fix: string }> = []
): InlineDiffToken[] {
  const writtenTokens = tokenizeWords(writtenText);
  if (writtenTokens.length === 0) return [];

  const fixMap = new Map<string, string>();
  const multiFixMap = new Map<string, string[]>();
  const removalSet = new Set<string>();
  for (const p of fixPairs) {
    const wt = tokenizeWords(p.wrong);
    if (wt.length !== 1) continue;
    if (isRemovalFix(p.fix)) {
      removalSet.add(wt[0]);
    } else {
      const ft = tokenizeWords(p.fix);
      // Skip punctuation-only no-ops (e.g. "watches,->watches" or "watches?->watches")!
      if (ft.length === 1 && wt[0] !== ft[0]) {
        fixMap.set(wt[0], ft[0]);
      } else if (ft.length > 1) {
        multiFixMap.set(wt[0], ft);
      }
    }
  }

  const modelTokens = modelText ? tokenizeWords(modelText) : [];
  if (modelTokens.length === 0) {
    const fallbackOut: InlineDiffToken[] = [];
    for (const w of writtenTokens) {
      if (removalSet.has(w) || isLikelyGibberishToken(w)) {
        fallbackOut.push({ kind: 'remove', text: w });
        continue;
      }
      const mapped = fixMap.get(w);
      if (mapped) {
        fallbackOut.push({
          kind: isFuzzyTypoMatch(w, mapped) ? 'spelling' : 'replace',
          text: w,
          fix: mapped,
        });
        continue;
      }
      const multi = multiFixMap.get(w);
      if (multi) {
        fallbackOut.push({ kind: 'remove', text: w });
        for (const mTok of multi) fallbackOut.push({ kind: 'add', text: mTok });
        continue;
      }
      fallbackOut.push({ kind: 'ok', text: w });
    }
    return fallbackOut;
  }

  // LCS between writtenTokens and modelTokens (exact match = 2, fix/fuzzy = 1.4..1.7)
  const pairKind = (w: string, mTok: string): { kind: InlineDiffToken['kind']; weight: number } | null => {
    if (w === mTok) return { kind: 'ok', weight: 2 };
    if (fixMap.get(w) === mTok) {
      return { kind: isFuzzyTypoMatch(w, mTok) ? 'spelling' : 'replace', weight: 1.7 };
    }
    if (isFuzzyTypoMatch(w, mTok)) {
      return { kind: 'spelling', weight: 1.4 };
    }
    return null;
  };

  const m = writtenTokens.length;
  const n = modelTokens.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      const pk = pairKind(writtenTokens[i], modelTokens[j]);
      const diag = pk ? dp[i + 1][j + 1] + pk.weight : -1;
      dp[i][j] = Math.max(diag, dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const out: InlineDiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    const pk = pairKind(writtenTokens[i], modelTokens[j]);
    const diagScore = pk ? dp[i + 1][j + 1] + pk.weight : -1;
    if (pk && Math.abs(dp[i][j] - diagScore) < 1e-6) {
      out.push(
        pk.kind === 'ok'
          ? { kind: 'ok', text: writtenTokens[i] }
          : { kind: pk.kind, text: writtenTokens[i], fix: modelTokens[j] }
      );
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      const w = writtenTokens[i];
      if (removalSet.has(w)) {
        out.push({ kind: 'remove', text: w });
      } else if (fixMap.has(w)) {
        const fx = fixMap.get(w)!;
        out.push({ kind: isFuzzyTypoMatch(w, fx) ? 'spelling' : 'replace', text: w, fix: fx });
      } else {
        out.push({ kind: 'remove', text: w });
      }
      i += 1;
    } else {
      out.push({ kind: 'add', text: modelTokens[j] });
      j += 1;
    }
  }
  while (i < m) {
    const w = writtenTokens[i];
    if (fixMap.has(w)) {
      const fx = fixMap.get(w)!;
      out.push({ kind: isFuzzyTypoMatch(w, fx) ? 'spelling' : 'replace', text: w, fix: fx });
    } else {
      out.push({ kind: 'remove', text: w });
    }
    i += 1;
  }
  while (j < n) {
    out.push({ kind: 'add', text: modelTokens[j] });
    j += 1;
  }

  // Collapse any redundant adjacent remove + add of the exact same word (e.g. "study×" + "+study" -> "study")
  // AND enforce hard invariant: NEVER emit a self-replacement pill like "watches -> watches"!
  const collapsed: InlineDiffToken[] = [];
  for (let k = 0; k < out.length; k += 1) {
    const curr = out[k];
    const next = out[k + 1];
    if (
      next &&
      ((curr.kind === 'remove' && next.kind === 'add') || (curr.kind === 'add' && next.kind === 'remove')) &&
      curr.text.toLowerCase() === next.text.toLowerCase()
    ) {
      collapsed.push({ kind: 'ok', text: next.text });
      k += 1;
      continue;
    }
    if (
      (curr.kind === 'spelling' || curr.kind === 'replace') &&
      curr.fix !== undefined &&
      normalizeText(curr.text) === normalizeText(curr.fix)
    ) {
      collapsed.push({ kind: 'ok', text: curr.text });
      continue;
    }
    collapsed.push(curr);
  }
  return collapsed;
}

/**
 * Clean Standard-English Speaking Check pills derived from `tr` (NOT raw misspelled writtenText!).
 * Aligns spoken words against `modelText` (up) AND `writtenText` (with fixPairs) so clean spoken
 * words like "you" and "were" (when the student wrote "your") render green instead of red +extra!
 */
export function buildSpeakingWordChecks(
  spokenTranscript: string,
  writtenText: string,
  fixPairs: Array<{ wrong: string; fix: string }> = [],
  pronunciationWords: string[] = [],
  modelText: string | null = null
): SpeakingWordCheck[] {
  if (!spokenTranscript || isNonSpeechTranscript(spokenTranscript)) return [];
  const spkTokens = tokenizeWords(spokenTranscript);
  if (spkTokens.length === 0) return [];

  const lcsWritten = buildOrderedLcsAlignments(writtenText, spokenTranscript, fixPairs);
  const lcsModel = modelText
    ? buildOrderedLcsAlignments(modelText, spokenTranscript, [])
    : null;

  const wrongFxTokens = new Set<string>();
  const removalSet = new Set<string>();
  const fixMap = new Map<string, string>();
  for (const p of fixPairs) {
    const wt = tokenizeWords(p.wrong);
    for (const t of wt) wrongFxTokens.add(t);
    if (wt.length !== 1) continue;
    if (isRemovalFix(p.fix)) removalSet.add(wt[0]);
    else {
      const ft = tokenizeWords(p.fix);
      if (ft.length === 1) fixMap.set(wt[0], ft[0]);
    }
  }

  // Never mark spelling-error words as unclear pronunciation warnings
  const pwSet = new Set(
    pronunciationWords
      .map((w) => w.toLowerCase().trim())
      .filter((w) => w.length >= 2 && !wrongFxTokens.has(w))
  );

  // Exclude any word marked as `remove` by Inline Diff against modelText (e.g. extra "the", replaced "your")
  if (modelText) {
    const diff = buildInlineWritingDiff(writtenText, modelText, fixPairs);
    for (const d of diff) {
      if (d.kind === 'remove') removalSet.add(d.text.toLowerCase());
    }
  }

  const checks: SpeakingWordCheck[] = spkTokens.map((tok, idx) => {
    if (pwSet.has(tok)) return { text: tok, status: 'unclear' };
    // Never mark gibberish or words absent from modelText as green "clear"
    if (isLikelyGibberishToken(tok)) return { text: `+${tok}`, status: 'extra' };
    if (lcsModel) {
      if (lcsModel.usedSpokenIndices.has(idx)) return { text: tok, status: 'clear' };
      return { text: `+${tok}`, status: 'extra' };
    }
    if (lcsWritten.usedSpokenIndices.has(idx)) return { text: tok, status: 'clear' };
    return { text: `+${tok}`, status: 'extra' };
  });

  // Append genuinely omitted words from writtenText only (never deleted extras or newly added challenge words in modelText)
  for (const entry of lcsWritten.alignments) {
    if (entry.status !== 'miss') continue;
    if (removalSet.has(entry.expected)) continue;
    checks.push({ text: fixMap.get(entry.expected) || entry.expected, status: 'missed' });
  }

  return checks;
}

export function buildLightWordAlignments(
  writtenText: string,
  spokenTranscript: string,
  fixPairs: Array<{ wrong: string; fix: string }> = []
): LcsAlignmentEntry[] {
  return buildOrderedLcsAlignments(writtenText, spokenTranscript, fixPairs).alignments;
}

