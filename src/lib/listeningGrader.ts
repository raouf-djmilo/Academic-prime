// Canonical deterministic grader for IELTS Listening Studio (Core, Bonus, and Infinite Drills).
// Pure TypeScript with zero DOM dependencies so it is safe in browsers, Node, and test scripts.
//
// Enforces:
// 1. UK/US spelling canonicalization (via spellingNormalize.ts)
// 2. Price, Phone, Postcode/Code, Date, and Map Pin canonical matching
// 3. Hyphenated words ("part-time") count as ONE word for IELTS word limits
// 4. Bigram plausibility filter rejecting keyboard gibberish ("lsjfjafljdf")
//    while explicitly allowing real consonant-heavy words ("strengths", "twelfths", "rhythms")
// 5. Extra leading article guard ("the month" -> warning without burning an attempt)
// 6. Strict NO near_miss on teen/ty contrast pairs (13/30 .. 19/90)
// 7. Singular/plural (-s) mismatch detection ("month" vs "months")

import { isPhraseMatchUkUs, normalizeSpellingToken } from './spellingNormalize';

export type ListeningGradeKind =
  | 'text'
  | 'price'
  | 'phone'
  | 'postcode'
  | 'date'
  | 'code'
  | 'map_pin';

export type ListeningGradeVerdict =
  | 'correct'
  | 'article_warning'
  | 'word_limit_exceeded'
  | 'gibberish'
  | 'plural_mismatch'
  | 'near_miss'
  | 'wrong';

export interface ListeningGradeResult {
  matched: boolean;
  verdict: ListeningGradeVerdict;
  burnAttempt: boolean;
  message?: string;
}

export interface GradeableQuestion {
  type?: string;
  correctAnswer: string;
  acceptedAnswers?: string[];
  gradeKind?: ListeningGradeKind;
  wordLimit?: string;
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const WORD_NUMBERS: Record<string, number> = {
  zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40,
  fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6,
  seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12,
  thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16,
  seventeenth: 17, eighteenth: 18, nineteenth: 19, twentieth: 20, thirtieth: 30,
};

const TEEN_TY_CONFLICTS = new Map<string, string>([
  ['13', '30'], ['30', '13'],
  ['14', '40'], ['40', '14'],
  ['15', '50'], ['50', '15'],
  ['16', '60'], ['60', '16'],
  ['17', '70'], ['70', '17'],
  ['18', '80'], ['80', '18'],
  ['19', '90'], ['90', '19'],
]);

// High-frequency English letter bigrams (phonotactic rule-based check — no growing word allowlist)
const COMMON_ENGLISH_BIGRAMS = new Set([
  'th','he','in','er','an','re','on','at','en','nd','ti','es','or','te','of','ed','is','it','al','ar',
  'st','to','nt','ng','se','ha','as','ou','io','le','ve','co','me','de','hi','ri','ro','ic','ne','ea',
  'ra','ce','li','ch','ll','be','ma','si','om','ur','ca','el','ta','la','ns','di','fo','ho','pe','ec',
  'pr','no','ct','us','ac','ot','il','tr','ly','nc','et','ut','ss','so','rs','un','lo','wa','ge','ie',
  'wh','ee','wi','em','ad','ol','rt','po','we','na','ul','ni','ts','mo','ow','pa','im','mi','ai','sh',
  'ir','su','id','os','iv','ia','am','fi','ci','vi','pl','ig','tu','ev','ld','ry','mp','fe','bl','ab',
  'gh','ty','op','wo','sa','ay','ex','ke','fr','oo','av','ag','if','ap','gr','od','bo','sp','rd','do',
  'uc','bu','ei','ov','by','rm','ep','tt','oc','fa','ef','cu','rn','sc','gi','da','yo','cr','cl','du',
  'ga','qu','ue','ck','sw','br','dr','fl','gl','sk','sl','sm','sn','tw','wr','ph','kn','nk','lf','ft',
  'ht','pt','xt','lk','lt','rk','rp','rb','rf','rg','rv','ms','ps','ds','gs','bs','ws','gt','hm','rh',
  'hy','yt','mp','ym','gl','ny','ix','xt','lf','we','el','ng','hs','bs','fs','ns',
]);

// Valid English consonant-cluster endings/roots so words like strengths, twelfths,
// lengths, sixths, nymphs, rhythms, depths, widths pass via phonotactics (not a word list).
const VALID_CLUSTER_SUFFIX_RE = /(?:ngths?|lths?|fths?|xths?|mphs?|thms?|pths?|dths?|ths|phs|hms|chs|cks|nts|rts|nds|lds|sts|sks|sps)$/;
const VALID_ONSET_RE = /^(?:str|spr|spl|scr|shr|thr|sch|squ|[bcdfghjklmnpqrstvwz]{1,2})/;

const WORD_LIMIT_MAP: Record<string, number> = {
  'ONE WORD ONLY': 1,
  'ONE NUMBER ONLY': 1,
  'NO MORE THAN TWO WORDS': 2,
  'NO MORE THAN THREE WORDS': 3,
};

/**
 * Counts words using IELTS rules: hyphenated compounds like "part-time"
 * count as ONE single word.
 */
export function countIeltsWords(raw: string): number {
  const cleaned = raw
    .trim()
    .replace(/[£$€,%]/g, '')
    .replace(/[.,!?;:'"()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 0;
  return cleaned
    .split(/\s+/)
    .filter((tok) => tok.replace(/-/g, '').length > 0).length;
}

/**
 * Checks whether an alphabetic text answer looks plausibly like English rather
 * than keyboard mashing (e.g. "lsjfjafljdf"). Uses general English phonotactics
 * + bigram plausibility — zero hardcoded word allowlist.
 */
export function isPlausibleEnglishWord(raw: string): boolean {
  const lower = raw.toLowerCase().replace(/[^a-z-]/g, '').replace(/^-+|-+$/g, '');
  if (!lower) return true;
  const parts = lower.split('-').filter(Boolean);

  for (const part of parts) {
    if (part.length <= 3) continue;

    // Repeated single character >= 3 times (e.g. "aaaa", "xxx")
    if (/(.)\1\1/.test(part)) return false;

    // Must contain at least one vowel (incl. y — covers rhythms, nymphs, glyphs, myths, syzygy)
    if (!/[aeiouy]/.test(part)) return false;

    // Strip valid English consonant suffix before checking impossible consonant runs
    const stem = part.replace(VALID_CLUSTER_SUFFIX_RE, '');
    const stemRuns = stem.match(/[bcdfghjklmnpqrstvwxz]{5,}/g);
    if (stemRuns) return false;

    // Ensure raw consonant runs are only allowed if matching valid onset or valid cluster suffix
    const rawRuns = part.match(/[bcdfghjklmnpqrstvwxz]{5,}/g);
    if (rawRuns) {
      const onlyValidEnding = rawRuns.every(
        (run) => part.endsWith(run) && VALID_CLUSTER_SUFFIX_RE.test(run)
      );
      if (!onlyValidEnding) return false;
    }

    if (!VALID_ONSET_RE.test(part)) return false;

    // General bigram plausibility check across full word
    if (part.length >= 5) {
      let hits = 0;
      const total = part.length - 1;
      for (let i = 0; i < total; i++) {
        if (COMMON_ENGLISH_BIGRAMS.has(part.slice(i, i + 2))) hits += 1;
      }
      if (hits / total < 0.35) return false;
    }
  }
  return true;
}

export function normalizeListeningAnswer(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[£$€,%]/g, '')
    .replace(/[.,!?;:'"()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function canonicalizePrice(raw: string): string | null {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[£$€,]/g, '')
    .replace(/\b(pounds?|gbp|dollars?|usd|euros?|eur|per month|a month|only)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  if (/^\d+(?:\.\d{1,2})?$/.test(cleaned)) {
    return String(Number(cleaned));
  }
  const parts = cleaned.split(/\s+/);
  if (parts.length === 1 && WORD_NUMBERS[parts[0]] !== undefined) {
    return String(WORD_NUMBERS[parts[0]]);
  }
  if (
    parts.length === 2 &&
    WORD_NUMBERS[parts[0]] !== undefined &&
    WORD_NUMBERS[parts[1]] !== undefined &&
    WORD_NUMBERS[parts[0]] >= 20 &&
    WORD_NUMBERS[parts[1]] < 10
  ) {
    return String(WORD_NUMBERS[parts[0]] + WORD_NUMBERS[parts[1]]);
  }
  return null;
}

export function canonicalizePhone(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\bo\b/g, '0')
    .replace(/\boh\b/g, '0')
    .replace(/[^0-9]/g, '');
}

export function canonicalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function parseDayToken(tok: string): number | null {
  const clean = tok.toLowerCase().replace(/(st|nd|rd|th)$/, '');
  if (/^\d{1,2}$/.test(clean)) {
    const n = Number(clean);
    return n >= 1 && n <= 31 ? n : null;
  }
  if (WORD_NUMBERS[tok.toLowerCase()] !== undefined) {
    const n = WORD_NUMBERS[tok.toLowerCase()];
    return n >= 1 && n <= 31 ? n : null;
  }
  return null;
}

/**
 * Parses common IELTS date formats into "MM-DD" (e.g. "October 15th",
 * "15 October", "Oct 15", "October fifteenth", "the fifteenth of October",
 * "15/10" assuming UK DD/MM).
 */
export function canonicalizeDate(raw: string): string | null {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[,]/g, ' ')
    .replace(/\b(the|of|on)\b/g, ' ')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;

  const slash = cleaned.match(/^(\d{1,2})\/(\d{1,2})$/);
  if (slash) {
    const day = Number(slash[1]);
    const month = Number(slash[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return null;
  }

  const tokens = cleaned.split(/\s+/);
  let month: number | null = null;
  const rest: string[] = [];
  for (const t of tokens) {
    if (MONTH_MAP[t] !== undefined && month === null) {
      month = MONTH_MAP[t];
    } else {
      rest.push(t);
    }
  }
  if (month === null || rest.length === 0) return null;

  let day: number | null = null;
  if (rest.length === 1) {
    day = parseDayToken(rest[0]);
  } else if (rest.length === 2) {
    const tens = WORD_NUMBERS[rest[0]];
    const ones = WORD_NUMBERS[rest[1]];
    if (tens !== undefined && ones !== undefined && tens >= 20 && ones >= 1 && ones <= 9) {
      day = tens + ones;
    }
  }
  if (day === null || day < 1 || day > 31) return null;
  return `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function inferGradeKind(q: GradeableQuestion): ListeningGradeKind {
  if (q.gradeKind) return q.gradeKind;
  if (q.type === 'map_pin') return 'map_pin';
  const ans = q.correctAnswer.trim();
  if (/^[£$€]\s*\d+/.test(ans)) return 'price';
  if (canonicalizeDate(ans)) return 'date';
  if (/^0\d[\d\s-]{5,}$/.test(ans)) return 'phone';
  return 'text';
}

function isPluralMismatch(guess: string, target: string): boolean {
  const g = normalizeSpellingToken(guess);
  const t = normalizeSpellingToken(target);
  if (!g || !t || g === t) return false;
  if (g === `${t}s` || t === `${g}s`) return true;
  if (g === `${t}es` || t === `${g}es`) return true;
  return false;
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return dp[n];
}

function isTeenTyConflict(guess: string, target: string): boolean {
  const g = canonicalizePrice(guess);
  const t = canonicalizePrice(target);
  if (!g || !t) return false;
  return TEEN_TY_CONFLICTS.get(t) === g;
}

export function gradeListeningAnswer(q: GradeableQuestion, userInput: string): ListeningGradeResult {
  const raw = userInput.trim();
  if (!raw) {
    return { matched: false, verdict: 'wrong', burnAttempt: false, message: 'Enter an answer first.' };
  }

  const candidates = [q.correctAnswer, ...(q.acceptedAnswers || [])];
  const kind = inferGradeKind(q);

  if (kind === 'map_pin') {
    const ok = raw.toUpperCase() === q.correctAnswer.trim().toUpperCase();
    return { matched: ok, verdict: ok ? 'correct' : 'wrong', burnAttempt: true };
  }

  if (kind === 'price') {
    const gPrice = canonicalizePrice(raw);
    if (gPrice !== null) {
      for (const c of candidates) {
        if (canonicalizePrice(c) === gPrice) {
          return { matched: true, verdict: 'correct', burnAttempt: true };
        }
      }
      // Explicitly forbid near_miss on teen/ty contrast pairs (13/30 .. 19/90)
      for (const c of candidates) {
        if (isTeenTyConflict(raw, c)) {
          return {
            matched: false,
            verdict: 'wrong',
            burnAttempt: true,
            message: 'Teen/ty trap (e.g. 15 vs 50) — listen closely to the stressed syllable.',
          };
        }
      }
    }
  }

  if (kind === 'phone') {
    const gPhone = canonicalizePhone(raw);
    if (gPhone.length >= 6) {
      for (const c of candidates) {
        if (canonicalizePhone(c) === gPhone) {
          return { matched: true, verdict: 'correct', burnAttempt: true };
        }
      }
    }
    return { matched: false, verdict: 'wrong', burnAttempt: true };
  }

  if (kind === 'postcode' || kind === 'code') {
    const gCode = canonicalizeCode(raw);
    if (gCode.length >= 3) {
      for (const c of candidates) {
        if (canonicalizeCode(c) === gCode) {
          return { matched: true, verdict: 'correct', burnAttempt: true };
        }
      }
    }
    return { matched: false, verdict: 'wrong', burnAttempt: true };
  }

  if (kind === 'date') {
    const gDate = canonicalizeDate(raw);
    if (gDate !== null) {
      for (const c of candidates) {
        if (canonicalizeDate(c) === gDate) {
          return { matched: true, verdict: 'correct', burnAttempt: true };
        }
      }
    }
  }

  const norm = normalizeListeningAnswer(raw);
  if (!norm) return { matched: false, verdict: 'wrong', burnAttempt: true };

  // Direct / UK-US canonical match
  for (const c of candidates) {
    if (norm === normalizeListeningAnswer(c) || isPhraseMatchUkUs(raw, c)) {
      return { matched: true, verdict: 'correct', burnAttempt: true };
    }
  }

  // Extra leading article guard ("the month" -> "Drop extra article", do NOT burn attempt)
  if (kind === 'text') {
    const articleStripped = norm.match(/^(the|a|an)\s+(.+)$/);
    if (articleStripped) {
      const bare = articleStripped[2].trim();
      const wouldMatch = candidates.some(
        (c) => normalizeListeningAnswer(c) === bare || isPhraseMatchUkUs(bare, c)
      );
      if (wouldMatch) {
        return {
          matched: false,
          verdict: 'article_warning',
          burnAttempt: false,
          message: 'Drop extra article ("the" / "a" / "an") — write only the key word.',
        };
      }
    }

    // Word limit check (hyphenated compounds like "part-time" count as 1 word)
    const maxWords = q.wordLimit ? WORD_LIMIT_MAP[q.wordLimit.toUpperCase()] : undefined;
    if (maxWords !== undefined && countIeltsWords(raw) > maxWords) {
      return {
        matched: false,
        verdict: 'word_limit_exceeded',
        burnAttempt: false,
        message: `Over word limit (${q.wordLimit}). Hyphenated words like "part-time" count as one word.`,
      };
    }

    // Bigram plausibility guard against keyboard gibberish
    if (!isPlausibleEnglishWord(raw)) {
      return {
        matched: false,
        verdict: 'gibberish',
        burnAttempt: true,
        message: 'That does not look like a valid English word — check your spelling.',
      };
    }

    // Singular/plural (-s/-es) mismatch check
    if (candidates.some((c) => isPluralMismatch(raw, c))) {
      return {
        matched: false,
        verdict: 'plural_mismatch',
        burnAttempt: true,
        message: 'Close — check singular vs plural (-s).',
      };
    }

    // Never emit near_miss on teen/ty numeric words
    if (candidates.some((c) => isTeenTyConflict(raw, c))) {
      return {
        matched: false,
        verdict: 'wrong',
        burnAttempt: true,
        message: 'Teen/ty trap (e.g. fifteen vs fifty) — listen closely to the ending.',
      };
    }

    // Mild spelling near_miss (edit distance 1 on alphabetic words length >= 5)
    if (
      /^[a-z-]+$/.test(norm) &&
      norm.length >= 5 &&
      candidates.some((c) => {
        const cn = normalizeListeningAnswer(c);
        return /^[a-z-]+$/.test(cn) && levenshtein(norm, cn) === 1;
      })
    ) {
      return {
        matched: false,
        verdict: 'near_miss',
        burnAttempt: true,
        message: 'Very close spelling — check one letter.',
      };
    }
  }

  return { matched: false, verdict: 'wrong', burnAttempt: true };
}

export function isListeningAnswerCorrect(q: GradeableQuestion, userInput: string): boolean {
  return gradeListeningAnswer(q, userInput).matched;
}

export function computeLetterDiff(
  guess: string,
  target: string
): Array<{ char: string; matched: boolean }> {
  const g = normalizeSpellingToken(guess);
  const t = target.trim();
  const maxLen = Math.max(g.length, t.length);
  const out: Array<{ char: string; matched: boolean }> = [];
  for (let i = 0; i < maxLen; i++) {
    const tc = t[i] || '';
    const gc = g[i] || '';
    out.push({
      char: tc || gc,
      matched: Boolean(tc) && gc.toLowerCase() === tc.toLowerCase(),
    });
  }
  return out;
}
