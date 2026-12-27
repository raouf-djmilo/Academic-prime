// Direct REST Gemini 3.5 Flash-Lite Multimodal Audit & Shadow Client (Revision 34)
// - Audio-FIRST contents ordering + `tr`-FIRST responseSchema (eliminates typo copying into tr)
// - Adds ql (1..4 Question/Answer Quality Level) & pw (0..2 genuine acoustic pronunciation words)
// - Deterministic Yes/No cap (did/do/does/is/are/was/were/can/could/will/would/have/has -> ql<=2)
// - Deterministic LCS edit-count error density cap (>=0.40 or ql===1 -> wr<=45, sc<=55)
// - Filters spelling typos & non-model words out of pw so Speaking Check stays acoustically honest
// - Passes active challenge rules to Gemini for compliant Model Question/Answer + specific fail hints
import { bytesToBase64 } from './security';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const GEMINI_TIMEOUT_MS = 7500;

export type AuditErrorCode =
  | 'ERR_MODEL'
  | 'ERR_BAD_REQ'
  | 'ERR_PARSE'
  | 'ERR_RATE'
  | 'ERR_TIMEOUT'
  | 'ERR_NET'
  | 'ERR_AUTH';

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

export const NOTE_CRITERION_ENUM = [
  'grammar',
  'spelling',
  'pronunciation',
  'task',
  'pace',
  'praise',
] as const;

export type NoteCriterion = (typeof NOTE_CRITERION_ENUM)[number];

export type QualityLevel = 1 | 2 | 3 | 4;

export interface GeminiChallengeMeta {
  id: string;
  title: string;
  tier: number;
  rule: string;
  failHint?: string;
  verifier: 'js' | 'gemini' | 'hybrid' | 'score';
  localPass: boolean;
  coinMult: number;
}

export interface GeminiChallengeResult {
  id: string;
  cleared: boolean;
  note: string;
  bonusPts: number;
  coinMult: number;
}

export interface GeminiAuditPayload {
  sc: number; // deterministically computed overall 0..100
  wr: number; // writing 0..100 (capped <=45 when error density >=0.40 or ql===1)
  sp: number; // speaking/pronunciation 0..100
  tp: number; // topic relevance 0..100 (capped <=50 on challenge miss)
  qa: number; // Q-match 0..100 (0 for asker, capped <=50 on challenge miss)
  vm: number; // written-vs-spoken match 0..100
  ql: QualityLevel; // 1=Broken/Incomplete (forced when wr<=45 or density>=0.40), 2..4
  pw: string[]; // 0..2 words with genuine phonetic pronunciation issues (never spelling typos)
  fx: string[]; // up to 6 "wrong->fix" pairs (supports "word->(remove)")
  up: string; // natural upgrade or ""
  tr: string; // literal heard audio transcript or "" / "[noise]" / "[non-english]"
  nt: string; // concise <=14 word note, zero emojis
  nc: NoteCriterion; // criterion label for nt
  er: HlrSkillKey[]; // 0..2 canonical HLR skill keys
  ch?: GeminiChallengeResult; // Revision 33 challenge verdict
}

export interface GeminiShadowPayload {
  match: number; // 0..100
  ok: boolean;
  tr: string;
}

export function isNonSpeechTranscript(raw: string): boolean {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return true;
  return (
    s === '[noise]' ||
    s === '[non-english]' ||
    s === '[unclear]' ||
    s.startsWith('[noise') ||
    s.startsWith('[non-english') ||
    s.startsWith('[unclear') ||
    s.includes('no english speech')
  );
}

const SHORT_NO_VOWEL_ALLOWLIST = new Set([
  'tv', 'pc', 'uk', 'us', 'mr', 'ms', 'dr', 'vs', 'hr', 'km', 'kg', 'dj', 'cd', 'pm', 'cm', 'mm', 'ft', 'lb', 'st', 'rd',
]);

function isLikelyGibberishTokenLite(rawToken: string): boolean {
  const w = String(rawToken || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!w || /^\d+$/.test(w) || SHORT_NO_VOWEL_ALLOWLIST.has(w)) return false;
  if (/(.)\1{3,}/.test(w)) return true;
  if (w.length >= 2 && /^[a-z]+$/.test(w) && !/[aeiouy]/.test(w)) return true;
  if (/(asdf|fdsa|qwer|rewq|zxcv|vcxz|hjkl|lkjh|jklm|mnbv|qazw)/.test(w)) return true;
  if (/[bcdfghjklmnpqrstvwxz]{5,}/.test(w)) return true;
  if (/(vh|hj|jh|zj|qj|xj|jq|qx|vq|zx|kz|jf|jg|jd|jk|jl|jz|gv|fv|bv|cv|dv|pv|xv|kv)/.test(w)) return true;
  return false;
}

export function countGibberishTokensLite(raw: string): number {
  let count = 0;
  for (const w of tokenizeSimple(raw)) {
    if (isLikelyGibberishTokenLite(w)) count += 1;
  }
  return count;
}

export function computeFluencyScore(wpm: number, hasAudio: boolean, longPauses = 0): number {
  if (!hasAudio || !Number.isFinite(wpm) || wpm <= 0) return 0;
  let score = 30;
  if (wpm >= 110 && wpm <= 155) score = 100;
  else if ((wpm >= 95 && wpm < 110) || (wpm > 155 && wpm <= 170)) score = 85;
  else if ((wpm >= 80 && wpm < 95) || (wpm > 170 && wpm <= 185)) score = 70;
  else if ((wpm >= 60 && wpm < 80) || (wpm > 185 && wpm <= 210)) score = 50;
  const pauses = Math.max(0, Math.round(longPauses || 0));
  if (pauses >= 3) return Math.min(score, 65);
  if (pauses === 2) return Math.min(score, 80);
  return score;
}

export function countWordsLite(raw: string): number {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9'\s-]/g, ' ')
    .replace(/-/g, ' ')
    .trim();
  return cleaned ? cleaned.split(/\s+/).filter(Boolean).length : 0;
}

export function tokenizeSimple(raw: string): string[] {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^a-z0-9'\s-]/g, ' ')
    .replace(/-/g, ' ')
    .replace(/'/g, '')
    .trim();
  return cleaned ? cleaned.split(/\s+/).filter(Boolean) : [];
}

/**
 * Deterministic check for closed Yes/No questions starting with an auxiliary verb.
 * Ensures questions like "Did you like...?" NEVER receive L3 Clear Open or L4 Academic.
 */
export function isClosedYesNoQuestion(raw: string): boolean {
  const trimmed = String(raw || '').trim().toLowerCase();
  if (!trimmed) return false;
  return /^(did|do|does|is|are|was|were|can|could|will|would|have|has)\b/.test(trimmed);
}

/**
 * Token-level LCS edit count between writtenText and modelText (up).
 * Captures merged/unlisted edits (e.g. "your" -> "you were" + typos) even when Gemini omits fx entries.
 */
export function computeLcsEditStats(
  writtenText: string,
  modelText: string
): {
  lcsMatches: number;
  writtenLen: number;
  modelLen: number;
  writtenMissed: number;
  editCount: number;
} {
  const w = tokenizeSimple(writtenText);
  const m = tokenizeSimple(modelText);
  if (w.length === 0 || m.length === 0) {
    return { lcsMatches: 0, writtenLen: w.length, modelLen: m.length, writtenMissed: 0, editCount: 0 };
  }
  const rows = w.length;
  const cols = m.length;
  const dp: number[][] = Array.from({ length: rows + 1 }, () => new Array<number>(cols + 1).fill(0));
  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = cols - 1; j >= 0; j -= 1) {
      if (w[i] === m[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
      else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const lcsMatches = dp[0][0];
  const writtenMissed = rows - lcsMatches;
  const editCount = Math.max(rows - lcsMatches, cols - lcsMatches);
  return { lcsMatches, writtenLen: rows, modelLen: cols, writtenMissed, editCount };
}

const CHALLENGE_FALLBACK_HINTS: Record<string, { asker: string; answerer: string }> = {
  open_wh: {
    asker: 'Start with What, Why, How, Where, or When.',
    answerer: 'Answer directly with at least 6 words.',
  },
  personal_angle: {
    asker: 'Ask using "you" or "your".',
    answerer: 'Include a personal angle with "I" or "my".',
  },
  everyday_habit: {
    asker: 'Add usually, often, or every day.',
    answerer: 'Add always, usually, often, or sometimes.',
  },
  clean_classic: {
    asker: 'Reach >= 75% writing & speaking accuracy.',
    answerer: 'Reach >= 75% writing & speaking accuracy.',
  },
  past_memory: {
    asker: 'Ask in Past Simple (did / was / were / last time).',
    answerer: 'Answer in Past Simple about a past moment.',
  },
  future_plan: {
    asker: 'Ask in Future tense (will / going to).',
    answerer: 'Reply using future tense (will / going to).',
  },
  give_reason: {
    asker: 'Include "why" or "reason".',
    answerer: 'Explain using because, since, or so that.',
  },
  add_example: {
    asker: 'Include "example", "such as", or "like".',
    answerer: 'Support your answer with "for example" or "such as".',
  },
  taboo_single: {
    asker: 'Avoid using the forbidden taboo word.',
    answerer: 'Avoid using the forbidden taboo word.',
  },
  power_word: {
    asker: 'Include the target power word naturally.',
    answerer: 'Include the target power word naturally.',
  },
  compare_two: {
    asker: 'Compare two choices (better than / prefer...to).',
    answerer: 'Compare two options clearly and pick a side.',
  },
  advice_mode: {
    asker: 'Ask using should, shouldn\'t, or ought to.',
    answerer: 'Give advice using should, shouldn\'t, or better to.',
  },
  hypothetical_if: {
    asker: 'Use "If you could" or "Would you".',
    answerer: 'Answer using "would" or "could".',
  },
  two_sides: {
    asker: 'Show contrast with although, however, or while.',
    answerer: 'Balance two sides with although, however, or but.',
  },
  cause_effect: {
    asker: 'Ask how one factor leads to or affects another.',
    answerer: 'Connect cause and result (leads to / as a result).',
  },
  taboo_double: {
    asker: 'Avoid using either forbidden taboo word.',
    answerer: 'Avoid using either forbidden taboo word.',
  },
  boss_past_taboo: {
    asker: 'Use Past Simple and avoid the taboo word.',
    answerer: 'Use Past Simple and avoid the taboo word.',
  },
  boss_future_power: {
    asker: 'Use Future tense and include the power word.',
    answerer: 'Use Future tense and include the power word.',
  },
  boss_if_reason: {
    asker: 'Use if/would and ask why / for a reason.',
    answerer: 'Use would/could and give a reason with because.',
  },
  boss_precision_sprint: {
    asker: 'Hit >= 80% accuracy at 100-165 WPM.',
    answerer: 'Hit >= 80% accuracy at 100-165 WPM.',
  },
};

export function getChallengeFallbackHint(id: string, role: 'asker' | 'answerer'): string {
  const entry = CHALLENGE_FALLBACK_HINTS[String(id || '').trim()];
  if (!entry) return '';
  return role === 'answerer' ? entry.answerer : entry.asker;
}

export function filterPronunciationWords(params: {
  pwRaw: unknown;
  fx: string[];
  modelText: string;
  transcript: string;
  writtenText?: string;
}): string[] {
  if (!Array.isArray(params.pwRaw)) return [];
  const wrongFxTokens = new Set<string>();
  for (const pair of params.fx) {
    const idx = pair.indexOf('->');
    if (idx <= 0) continue;
    const wrongSide = pair.slice(0, idx);
    for (const tok of tokenizeSimple(wrongSide)) {
      wrongFxTokens.add(tok);
    }
  }
  const modelTokens = new Set(tokenizeSimple(params.modelText));
  const transcriptTokens = new Set(tokenizeSimple(params.transcript));
  const writtenTokens = new Set(tokenizeSimple(params.writtenText || ''));

  const out: string[] = [];
  for (const item of params.pwRaw) {
    const clean = stripEmoji(String(item || ''))
      .toLowerCase()
      .replace(/[^a-z']/g, '')
      .trim();
    if (clean.length < 2 || out.includes(clean)) continue;
    // Never leak any misspelled/wrong word from fx into pronunciation warnings
    if (wrongFxTokens.has(clean)) continue;
    // When modelText (up) is provided, pw MUST be a standard English word in up
    if (modelTokens.size > 0) {
      if (!modelTokens.has(clean)) continue;
    } else if (!transcriptTokens.has(clean) && !writtenTokens.has(clean)) {
      continue;
    }
    out.push(clean);
    if (out.length >= 2) break;
  }
  return out;
}

function buildSpecificWritingFallbackNote(fx: string[]): string {
  const parts: string[] = [];
  for (const pair of fx.slice(0, 3)) {
    const idx = pair.indexOf('->');
    if (idx <= 0) continue;
    const wrong = pair.slice(0, idx).trim();
    const fix = pair.slice(idx + 2).trim();
    if (!wrong) continue;
    const lowerFix = fix.toLowerCase();
    if (!fix || lowerFix === '(remove)' || lowerFix === 'remove' || lowerFix === 'delete' || lowerFix === '(delete)') {
      parts.push(`remove "${wrong}"`);
    } else {
      parts.push(`"${wrong}" -> "${fix}"`);
    }
  }
  if (parts.length === 0) return '';
  return `Fix ${parts.join(', ')}.`.slice(0, 140);
}

export function computeDeterministicAuditScore(params: {
  role: 'asker' | 'answerer';
  wr: number;
  sp: number;
  tp: number;
  qa: number;
  wpm: number;
  longPauses?: number;
  hasAudio: boolean;
  transcript: string;
  ql?: QualityLevel;
  errorCount?: number;
  wordCount?: number;
  writtenText?: string;
  modelText?: string;
  challengeCleared?: boolean | null;
}): {
  overall: number;
  wr: number;
  sp: number;
  tp: number;
  qa: number;
  ql: QualityLevel;
  fluency: number;
  errorDensity: number;
  bonusPts: number;
  cappedReason: 'non_speech' | 'low_speaking' | 'low_task' | 'error_density' | 'ql_broken' | 'ql_closed' | 'challenge_miss' | 'no_audio' | null;
} {
  const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(Number.isFinite(v) ? v : 0)));
  let wr = clamp(params.wr);
  let tp = clamp(params.tp);
  let qa = clamp(params.qa);
  let ql: QualityLevel = params.ql || 2;
  const fxErrorCount = Math.max(0, Number(params.errorCount || 0));
  const writtenStr = String(params.writtenText || '');
  const modelStr = String(params.modelText || '');
  const lcsStats = modelStr && writtenStr ? computeLcsEditStats(writtenStr, modelStr) : null;
  // Avoid falsely inflating edits when a clean sentence only needed an inserted challenge word in `up`
  const lcsEditCount =
    lcsStats && (fxErrorCount > 0 || wr < 88 || lcsStats.writtenMissed > 0)
      ? lcsStats.editCount
      : 0;
  const errCount = Math.max(fxErrorCount, lcsEditCount);
  const wordCount = Math.max(0, Number(params.wordCount || 0), lcsStats?.writtenLen || 0);
  const errorDensity = wordCount > 0 ? Number((errCount / wordCount).toFixed(3)) : 0;

  // Deterministic Yes/No cap: closed auxiliary asker questions cannot exceed L2 Basic Closed
  if (params.role === 'asker' && writtenStr && isClosedYesNoQuestion(writtenStr)) {
    ql = Math.min(ql, 2) as QualityLevel;
  }

  let cappedReason:
    | 'non_speech'
    | 'low_speaking'
    | 'low_task'
    | 'error_density'
    | 'ql_broken'
    | 'ql_closed'
    | 'challenge_miss'
    | 'no_audio'
    | null = null;

  // Strict Academic Error-Density & L1 Quality Cap: >=40% errors, wr<=45, or L1 forces wr<=45, ql=1, sc<=55
  const hitDensityOrBroken = errorDensity >= 0.4 || wr <= 45 || ql === 1;
  if (hitDensityOrBroken) {
    wr = Math.min(wr, 45);
    ql = 1;
    cappedReason = errorDensity >= 0.4 ? 'error_density' : 'ql_broken';
  }

  // Revision 33 Challenge enforcement: missed caps Task/Relevance <= 50; cleared adds +10 bonus (capped <= 100)
  let bonusPts = 0;
  if (params.challengeCleared === false) {
    if (params.role === 'answerer') qa = Math.min(qa, 50);
    else tp = Math.min(tp, 50);
    cappedReason = cappedReason || 'challenge_miss';
  } else if (params.challengeCleared === true) {
    bonusPts = 10;
  }

  const taskScore = params.role === 'answerer' ? qa : tp;

  if (!params.hasAudio) {
    const textOnly = Math.round(0.65 * wr + 0.35 * taskScore) + bonusPts;
    let overall = Math.min(45, taskScore < 30 ? Math.min(textOnly, 35) : textOnly);
    if (hitDensityOrBroken) overall = Math.min(overall, 55);
    return {
      overall,
      wr,
      sp: 0,
      tp,
      qa,
      ql,
      fluency: 0,
      errorDensity,
      bonusPts,
      cappedReason: taskScore < 30 ? 'low_task' : cappedReason || 'no_audio',
    };
  }

  const nonSpeech = isNonSpeechTranscript(params.transcript);
  const sp = nonSpeech ? 0 : clamp(params.sp);
  const fluency = nonSpeech ? 0 : computeFluencyScore(params.wpm, true, params.longPauses ?? 0);
  let overall = clamp(0.35 * wr + 0.35 * sp + 0.2 * taskScore + 0.1 * fluency + bonusPts);

  if (hitDensityOrBroken) {
    overall = Math.min(overall, 55);
  } else if (params.role === 'asker' && ql === 2) {
    overall = Math.min(overall, 75);
    cappedReason = cappedReason || 'ql_closed';
  }

  if (nonSpeech) {
    overall = Math.min(overall, 30);
    cappedReason = 'non_speech';
  } else if (sp < 25) {
    overall = Math.min(overall, 30);
    cappedReason = 'low_speaking';
  }

  if (taskScore < 30) {
    overall = Math.min(overall, 35);
    cappedReason = cappedReason || 'low_task';
  }

  return { overall, wr, sp, tp, qa, ql, fluency, errorDensity, bonusPts, cappedReason };
}

const AUDIT_SYSTEM_INSTRUCTION =
  'Strict academic IELTS-aligned English speaking game grader. Return JSON only, zero emojis. ' +
  'ORDER RULE: Step 1 — listen to the attached audio FIRST and write tr using ONLY the actual spoken words in standard correct English spelling. ' +
  'NEVER copy misspelled written typos (like "whot", "tapye", "expresso", "likid") or random/nonsense gibberish tokens (like "avhah", "jh", "asdf") into tr, and NEVER guess/autocomplete missing words from text! ' +
  'If audio contains unintelligible nonsense sounds with no clear English speech, set tr="[unclear]", sp=0, vm=0, pw=[], nt="Please speak clear English words aloud.", nc="pronunciation". ' +
  'If audio is silence, clapping, tapping, knocking, music, or noise with no clear English speech, set tr="[noise]", sp=0, vm=0, pw=[], nt="No clear English speech detected.", nc="pronunciation". ' +
  'If audio is Arabic or any non-English language, set tr="[non-english]", sp=0, vm=0, pw=[], nt="Please speak the English sentence aloud.", nc="pronunciation". ' +
  'If speaker says wrong or repeated English words, transcribe them literally in tr and lower sp and vm honestly. ' +
  'Step 2 — evaluate spelling/grammar strictly on text vs up. No double penalty: if a typo in text was pronounced right in tr (e.g. wrote "expresso" or "tapye", spoke "espresso" or "type"), keep sp and vm high and flag the typo ONLY in wr, fx, and er ("spelling"). ' +
  'Set pw to 0..2 correctly spelled standard English words from up/tr that actually sounded mispronounced or muffled in the audio (EMPTY [] if spoken clearly; NEVER put misspelled words from text or any wrong word from fx in pw!). ' +
  'Step 3 — fx (max 6 "wrong->fix" pairs) MUST list ALL significant errors between text and up: spelling ("expresso->espresso"), wrong words ("code->coffee"), verb/grammar ("your->you were", "likid->like"), and EXTRA words to delete using "(remove)" (e.g. "the->(remove)"). ' +
  'Set ql (1..4): Asker 1=broken syntax or >=3 errors, 2=valid closed Yes/No (did/do/does/is/are/was/were/can/could/will/would/have/has) or shallow, 3=clear open Wh- question, 4=deep academic/analytical question. Answerer 1=incomplete/broken/echo, 2=short simple answer, 3=clear complete direct answer, 4=developed academic answer with reason/example. ' +
  'Set nc to match nt (grammar, spelling, pronunciation, task, pace, or praise). Never mention pronunciation errors for spelling-only typos! Name the actual mistake in nt (NEVER write vague "Check spelling and grammar carefully."). ' +
  'Penalize echo (qa<=25). Enforce tense match. Accept natural implicit Yes/No answers. ' +
  'Incomplete answers (<6 words for answerer): wr<=50, ql=1, include incomplete_sentence. ' +
  'If challenge line is given, up (Model Question/Answer) MUST strictly satisfy the challenge rule (e.g., include usually/often/every day for frequency, start with Wh- for open question, use Past Simple for past memory, avoid taboo words). Check it strictly on text: set ch=1 if satisfied else ch=0, and cn (<=10 specific actionable words if ch=0, e.g. "Add usually, often, or every day.", else ""). ' +
  'When tier is given (1..5), calibrate feedback depth: Tier 1-2 focus on clear basic accuracy; Tier 3 expect structured clause linking; Tier 4-5 expect developed academic phrasing and steady pace (if long_pauses>=2 and grammar/pronunciation are clean, note pacing concisely with nc="pace"). ' +
  'If no challenge line is given, set ch=1, cn="". ' +
  'If no audio attached (audio:none), set tr="", sp=0, vm=0, pw=[], AND STILL grade wr, tp, qa, ql, fx, up, nt, nc, er honestly based strictly on the written English text (NEVER return wr=0 or tp=0 for a readable English sentence just because audio is missing!). ' +
  'Properly capitalize up (and end asker questions with "?"). Keep up natural, clean, and challenge-compliant (or "" only if text has zero errors and satisfies the challenge), er max 2 enum keys, nt <=14 words.';

const SHADOW_SYSTEM_INSTRUCTION =
  'Listen strictly to the audio clip FIRST and transcribe what you actually heard into tr in standard English spelling. ' +
  'NEVER guess or copy from targetText! ' +
  'If noise/clapping/silence or non-English (e.g. Arabic), set tr="[noise]" or "[non-english]", match=0, ok=false. ' +
  'Otherwise compare tr to targetText: return match (0..100) and ok (true only if >=85% targetText English words were clearly spoken). JSON only, zero emojis.';

// tr is FIRST so autoregressive decoding transcribes audio BEFORE seeing/copying scores or fixes.
export const AUDIT_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    tr: { type: 'STRING' },
    wr: { type: 'INTEGER' },
    sp: { type: 'INTEGER' },
    tp: { type: 'INTEGER' },
    qa: { type: 'INTEGER' },
    vm: { type: 'INTEGER' },
    ql: { type: 'INTEGER' },
    pw: { type: 'ARRAY', items: { type: 'STRING' } },
    fx: { type: 'ARRAY', items: { type: 'STRING' } },
    up: { type: 'STRING' },
    nt: { type: 'STRING' },
    nc: { type: 'STRING', enum: [...NOTE_CRITERION_ENUM] },
    er: {
      type: 'ARRAY',
      items: {
        type: 'STRING',
        enum: [...HLR_SKILL_ENUM],
      },
    },
    ch: { type: 'INTEGER' },
    cn: { type: 'STRING' },
  },
  required: ['tr', 'wr', 'sp', 'tp', 'qa', 'vm', 'ql', 'pw', 'fx', 'up', 'nt', 'nc', 'er', 'ch', 'cn'],
} as const;

export const SHADOW_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    tr: { type: 'STRING' },
    match: { type: 'INTEGER' },
    ok: { type: 'BOOLEAN' },
  },
  required: ['tr', 'match', 'ok'],
} as const;

export function buildAuditRequestBody(params: {
  role: 'asker' | 'answerer';
  topicTitle: string;
  writtenText: string;
  questionContext?: string;
  challengeRule?: string;
  challengeTier?: number;
  durationSec: number;
  wpm: number;
  activeSec?: number;
  longPauses?: number;
  pauseRatio?: number;
  avgDbfs?: number;
  audioBytes?: Uint8Array | null;
  audioMime?: string;
}) {
  const audioTelemetryParts: string[] = [];
  if (params.audioBytes && params.audioBytes.byteLength > 0) {
    audioTelemetryParts.push(`audio_sec:${params.durationSec.toFixed(1)}`);
    if (params.activeSec !== undefined && params.activeSec > 0) {
      audioTelemetryParts.push(`active_sec:${params.activeSec.toFixed(1)}`);
    }
    audioTelemetryParts.push(`wpm_est:${params.wpm}`);
    if (params.longPauses !== undefined) {
      audioTelemetryParts.push(`long_pauses:${Math.max(0, Math.round(params.longPauses))}`);
    }
    if (params.pauseRatio !== undefined) {
      audioTelemetryParts.push(`pause_ratio:${Math.max(0, Math.min(1, params.pauseRatio)).toFixed(2)}`);
    }
    if (params.avgDbfs !== undefined) {
      audioTelemetryParts.push(`rms_dbfs:${Math.round(params.avgDbfs)}`);
    }
  }
  const lines = [
    `role:${params.role}`,
    `topic:${params.topicTitle}`,
    params.role === 'answerer' && params.questionContext ? `question:${params.questionContext}` : '',
    params.challengeTier ? `tier:${Math.max(1, Math.min(5, Math.round(params.challengeTier)))}` : '',
    params.challengeRule ? `challenge:${params.challengeRule}` : '',
    `text:${params.writtenText}`,
    audioTelemetryParts.length > 0 ? audioTelemetryParts.join(' ') : 'audio:none',
  ]
    .filter(Boolean)
    .join('\n');

  // Audio FIRST so Gemini transcribes the acoustic stream before attending to writtenText
  const parts: Array<Record<string, unknown>> = [];
  if (params.audioBytes && params.audioBytes.byteLength > 0) {
    parts.push({
      inline_data: {
        mime_type: params.audioMime || 'audio/webm',
        data: bytesToBase64(params.audioBytes),
      },
    });
  }
  parts.push({ text: lines });

  return {
    system_instruction: { parts: [{ text: AUDIT_SYSTEM_INSTRUCTION }] },
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature: 0,
      maxOutputTokens: 390,
      thinkingConfig: { thinkingLevel: 'minimal' },
      responseMimeType: 'application/json',
      responseSchema: AUDIT_RESPONSE_SCHEMA,
    },
  };
}

export function buildShadowRequestBody(params: {
  targetText: string;
  audioBytes: Uint8Array;
  audioMime: string;
}) {
  return {
    system_instruction: { parts: [{ text: SHADOW_SYSTEM_INSTRUCTION }] },
    contents: [
      {
        role: 'user',
        parts: [
          {
            inline_data: {
              mime_type: params.audioMime || 'audio/webm',
              data: bytesToBase64(params.audioBytes),
            },
          },
          { text: `targetText:${params.targetText}` },
        ],
      },
    ],
    generationConfig: {
      temperature: 0,
      maxOutputTokens: 80,
      thinkingConfig: { thinkingLevel: 'minimal' },
      responseMimeType: 'application/json',
      responseSchema: SHADOW_RESPONSE_SCHEMA,
    },
  };
}

function clampInt(v: unknown, min = 0, max = 100): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function stripEmoji(raw: string): string {
  return String(raw || '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .trim();
}

const VALID_HLR_SET = new Set<string>(HLR_SKILL_ENUM);
const VALID_NC_SET = new Set<string>(NOTE_CRITERION_ENUM);

function clampQualityLevel(v: unknown, wr: number, fxCount: number, hasIncomplete: boolean): QualityLevel {
  if (hasIncomplete) return 1;
  const n = Math.round(Number(v));
  if (n >= 1 && n <= 4) return n as QualityLevel;
  if (wr < 50 || fxCount >= 4) return 1;
  if (wr < 72) return 2;
  if (wr < 90) return 3;
  return 4;
}

export function normalizeAuditPayload(
  raw: Record<string, unknown>,
  hasAudio: boolean,
  opts?: {
    role?: 'asker' | 'answerer';
    wpm?: number;
    longPauses?: number;
    writtenText?: string;
    challenge?: GeminiChallengeMeta | null;
  }
): GeminiAuditPayload {
  const fxRaw = Array.isArray(raw.fx) ? raw.fx : [];
  const fx = fxRaw
    .map((s) => stripEmoji(String(s || '')))
    .filter((s) => s.includes('->') && s.length <= 72)
    .slice(0, 6);

  const erRaw = Array.isArray(raw.er) ? raw.er : [];
  const er: HlrSkillKey[] = [];
  for (const item of erRaw) {
    const key = String(item || '').trim();
    if (VALID_HLR_SET.has(key) && !er.includes(key as HlrSkillKey)) {
      er.push(key as HlrSkillKey);
      if (er.length >= 2) break;
    }
  }

  const upRawClean = stripEmoji(String(raw.up || '')).slice(0, 260);
  const up =
    upRawClean && opts?.role === 'asker' && !upRawClean.endsWith('?')
      ? `${upRawClean.charAt(0).toUpperCase()}${upRawClean.slice(1)}?`
      : upRawClean
      ? `${upRawClean.charAt(0).toUpperCase()}${upRawClean.slice(1)}`
      : '';
  const tr = hasAudio ? stripEmoji(String(raw.tr || '')).slice(0, 280) : '';
  const writtenText = opts?.writtenText || '';
  const wordCount = countWordsLite(writtenText);
  const gibCountPre = countGibberishTokensLite(writtenText);
  let wrRaw = clampInt(raw.wr);
  let tpRaw = clampInt(raw.tp);
  let qaRaw = opts?.role === 'answerer' ? clampInt(raw.qa) : 0;
  // Guard against Gemini returning wr=0 / tp=0 / ql=1 on readable text solely because audio:none was sent
  let textOnlyRecovered = false;
  if (!hasAudio && wordCount >= 3 && gibCountPre < 2 && wrRaw === 0 && fx.length <= 2) {
    textOnlyRecovered = true;
    wrRaw = fx.length === 0 ? 85 : fx.length === 1 ? 75 : 58;
    if (tpRaw === 0) tpRaw = 70;
    if (opts?.role === 'answerer' && qaRaw === 0) qaRaw = 70;
  }
  const nonSpeech = hasAudio && isNonSpeechTranscript(tr);
  const rawSp = hasAudio && !nonSpeech ? clampInt(raw.sp) : 0;
  const vm = hasAudio && !nonSpeech ? clampInt(raw.vm) : 0;

  // Genuine acoustic pronunciation warnings ONLY (never spelling typos from fx or words absent from up)
  const pw =
    hasAudio && !nonSpeech
      ? filterPronunciationWords({
          pwRaw: raw.pw,
          fx,
          modelText: up,
          transcript: tr,
          writtenText,
        })
      : [];

  const qlInitial = clampQualityLevel(
    textOnlyRecovered ? undefined : raw.ql,
    wrRaw,
    fx.length,
    er.includes('incomplete_sentence')
  );

  // Resolve challenge pass/fail deterministically based on verifier type
  let challengeCleared: boolean | null = null;
  let chResult: GeminiChallengeResult | undefined;
  const chMeta = opts?.challenge;
  const roleVal: 'asker' | 'answerer' = opts?.role || 'asker';
  if (chMeta && chMeta.id) {
    const llmChPass = Number(raw.ch ?? 1) === 1;
    const llmChNote = stripEmoji(String(raw.cn || '')).slice(0, 96);
    const wpmVal = Number(opts?.wpm || 0);
    if (chMeta.verifier === 'js') {
      challengeCleared = Boolean(chMeta.localPass);
    } else if (chMeta.verifier === 'gemini') {
      challengeCleared = llmChPass;
    } else if (chMeta.verifier === 'hybrid') {
      challengeCleared = Boolean(chMeta.localPass) && llmChPass;
    } else {
      // 'score' verifier (clean_classic = 75%+, boss_precision_sprint = 80%+ & 100-165 WPM)
      if (chMeta.id === 'boss_precision_sprint') {
        challengeCleared = !nonSpeech && wrRaw >= 80 && rawSp >= 80 && wpmVal >= 100 && wpmVal <= 165;
      } else {
        challengeCleared = !nonSpeech && wrRaw >= 75 && rawSp >= 75;
      }
    }
    if (nonSpeech) challengeCleared = false;
    const clampedMult = Math.max(1.0, Math.min(1.75, Number(chMeta.coinMult || 1.0)));
    const fallbackHint =
      stripEmoji(String(chMeta.failHint || '')).slice(0, 96) ||
      getChallengeFallbackHint(chMeta.id, roleVal) ||
      stripEmoji(String(chMeta.rule || '')).slice(0, 96);
    const isGenericNote = !llmChNote || /^rule not met\.?$/i.test(llmChNote);
    const specificFailNote =
      !hasAudio && chMeta.verifier === 'score'
        ? 'Record your voice to qualify for this bonus.'
        : chMeta.verifier === 'js' || (chMeta.verifier === 'hybrid' && !chMeta.localPass)
        ? fallbackHint || llmChNote || 'Follow the round rule.'
        : !isGenericNote
        ? llmChNote
        : fallbackHint || (chMeta.verifier === 'score' ? 'Reach accuracy & pace target.' : 'Follow the round rule.');
    chResult = {
      id: chMeta.id,
      cleared: challengeCleared,
      note: challengeCleared ? '' : specificFailNote,
      bonusPts: challengeCleared ? 10 : 0,
      coinMult: challengeCleared ? clampedMult : 1.0,
    };
  }

  const det = computeDeterministicAuditScore({
    role: roleVal,
    wr: wrRaw,
    sp: rawSp,
    tp: tpRaw,
    qa: qaRaw,
    wpm: opts?.wpm ?? 0,
    longPauses: opts?.longPauses,
    hasAudio,
    transcript: tr,
    ql: qlInitial,
    errorCount: fx.length,
    wordCount,
    writtenText,
    modelText: up,
    challengeCleared,
  });

  // Strict Academic Challenge Guard (Rev 35): NEVER award Challenge Cleared (+10)
  // to broken/gibberish/low-writing turns (e.g. "yes i study ??? avhah jh jh" containing "i"!)
  let finalDet = det;
  const gibCount = countGibberishTokensLite(writtenText);
  const taskAfterDet = roleVal === 'answerer' ? det.qa : det.tp;
  const ineligibleForChallengeBonus =
    det.wr < 40 ||
    taskAfterDet < 40 ||
    gibCount >= 2 ||
    (det.ql === 1 && (er.includes('incomplete_sentence') || det.errorDensity >= 0.4));
  if (chResult && chResult.cleared && ineligibleForChallengeBonus) {
    challengeCleared = false;
    chResult = {
      ...chResult,
      cleared: false,
      note: gibCount >= 2 ? 'Write real English words first.' : 'Fix writing quality to earn challenge bonus.',
      bonusPts: 0,
      coinMult: 1.0,
    };
    finalDet = computeDeterministicAuditScore({
      role: roleVal,
      wr: wrRaw,
      sp: rawSp,
      tp: tpRaw,
      qa: qaRaw,
      wpm: opts?.wpm ?? 0,
      longPauses: opts?.longPauses,
      hasAudio,
      transcript: tr,
      ql: qlInitial,
      errorCount: fx.length,
      wordCount,
      writtenText,
      modelText: up,
      challengeCleared: false,
    });
  }

  let nt = stripEmoji(String(raw.nt || '')).slice(0, 140);
  if (
    fx.length > 0 &&
    (!nt || /^check (your )?spelling( and grammar)?( carefully)?\.?$/i.test(nt))
  ) {
    const specific = buildSpecificWritingFallbackNote(fx);
    if (specific) nt = specific;
  }

  // Reconcile contradictory skill pill (e.g. "Verb Forms" pill when note/fx is purely an article removal!)
  const hasArticleFx = fx.some((pair) => /^(a|an|the)\s*->\s*\(?(remove|delete)\)?$/i.test(pair.trim()));
  if ((hasArticleFx || /\barticle\b/i.test(nt)) && er.includes('pos_verb_slot') && !er.includes('missing_article')) {
    const vIdx = er.indexOf('pos_verb_slot');
    er[vIdx] = 'missing_article';
  }

  const rawNc = String(raw.nc || '').trim().toLowerCase();
  const wrongFxHit = fx.some((pair) => {
    const wrong = pair.split('->')[0]?.trim().toLowerCase() || '';
    return wrong.length >= 3 && nt.toLowerCase().includes(wrong);
  });
  const nc: NoteCriterion = nonSpeech
    ? 'pronunciation'
    : rawNc === 'pronunciation' && pw.length === 0 && (er.includes('spelling') || wrongFxHit || /spell/i.test(nt))
    ? 'spelling'
    : VALID_NC_SET.has(rawNc)
    ? (rawNc as NoteCriterion)
    : finalDet.overall >= 85 && er.length === 0
    ? 'praise'
    : pw.length > 0
    ? 'pronunciation'
    : er.includes('spelling')
    ? 'spelling'
    : er.includes('pace_fluency')
    ? 'pace'
    : 'grammar';

  return {
    sc: finalDet.overall,
    wr: finalDet.wr,
    sp: finalDet.sp,
    tp: finalDet.tp,
    qa: finalDet.qa,
    vm,
    ql: finalDet.ql,
    pw,
    fx,
    up,
    tr,
    nt,
    nc,
    er,
    ch: chResult,
  };
}

export function normalizeShadowPayload(raw: Record<string, unknown>): GeminiShadowPayload {
  const tr = stripEmoji(String(raw.tr || '')).slice(0, 240);
  if (isNonSpeechTranscript(tr)) {
    return { match: 0, ok: false, tr };
  }
  const match = clampInt(raw.match);
  const ok = Boolean(raw.ok) && match >= 85;
  return {
    match,
    ok,
    tr,
  };
}

function stripThinkingConfig(body: Record<string, unknown>): Record<string, unknown> {
  const gen = (body.generationConfig || {}) as Record<string, unknown>;
  const { thinkingConfig: _drop, ...restGen } = gen;
  return { ...body, generationConfig: restGen };
}

export function mapGeminiError(status: number, rawMessage = ''): {
  code: AuditErrorCode;
  userMessage: string;
} {
  const lower = String(rawMessage || '').toLowerCase();
  if (status === 404 || lower.includes('no longer available') || lower.includes('not found')) {
    return { code: 'ERR_MODEL', userMessage: 'Grading service temporarily unavailable — tap Retry.' };
  }
  if (status === 400) {
    return { code: 'ERR_BAD_REQ', userMessage: 'Audio format or request rejected — record again.' };
  }
  if (status === 429) {
    return { code: 'ERR_RATE', userMessage: 'Server busy — wait a moment and tap Retry.' };
  }
  if (status === 504) {
    return { code: 'ERR_TIMEOUT', userMessage: 'Request timed out — tap Retry.' };
  }
  if (status === 401 || status === 403) {
    return { code: 'ERR_MODEL', userMessage: 'Grading service temporarily unavailable — tap Retry.' };
  }
  return { code: 'ERR_NET', userMessage: 'Could not reach grading server — tap Retry.' };
}

export function extractJsonTextFromGeminiResponse(json: unknown): string {
  const obj = json as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string; thought?: boolean }> };
    }>;
  };
  const parts = obj?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts) || parts.length === 0) return '';
  const nonThought = parts.filter((p) => !p.thought && typeof p.text === 'string' && p.text.trim().length > 0);
  const picked = nonThought.length > 0 ? nonThought[nonThought.length - 1] : parts[parts.length - 1];
  return String(picked?.text || '').trim();
}

async function callGeminiRest(
  apiKey: string,
  model: string,
  body: Record<string, unknown>
): Promise<{
  ok: boolean;
  status: number;
  code?: AuditErrorCode;
  data?: Record<string, unknown>;
  error?: string;
  rawDetail?: string;
}> {
  const safeModel = String(model || DEFAULT_GEMINI_MODEL).replace(/[^a-z0-9._-]/gi, '') || DEFAULT_GEMINI_MODEL;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${safeModel}:generateContent`;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const reqBody = attempt === 0 ? body : stripThinkingConfig(body);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(reqBody),
        signal: controller.signal,
      });

      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        // Safe fallback: if the target model rejects thinkingConfig with HTTP 400, retry once without it
        if (resp.status === 400 && attempt === 0 && /thinking|level|budget|config/i.test(errText)) {
          continue;
        }
        const mapped = mapGeminiError(resp.status, errText);
        return {
          ok: false,
          status: resp.status,
          code: mapped.code,
          error: mapped.userMessage,
          rawDetail: errText.slice(0, 320),
        };
      }

      const json = (await resp.json()) as Record<string, unknown>;
      const text = extractJsonTextFromGeminiResponse(json);
      if (!text) {
        return {
          ok: false,
          status: 502,
          code: 'ERR_PARSE',
          error: 'Empty grading response — tap Retry.',
          rawDetail: JSON.stringify(json).slice(0, 200),
        };
      }
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        return {
          ok: false,
          status: 502,
          code: 'ERR_PARSE',
          error: 'Invalid grading response — tap Retry.',
          rawDetail: text.slice(0, 200),
        };
      }
      if (!parsed || typeof parsed !== 'object') {
        return {
          ok: false,
          status: 502,
          code: 'ERR_PARSE',
          error: 'Invalid grading response — tap Retry.',
        };
      }
      return { ok: true, status: 200, data: parsed };
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const mapped = mapGeminiError(isAbort ? 504 : 502);
      return {
        ok: false,
        status: isAbort ? 504 : 502,
        code: mapped.code,
        error: mapped.userMessage,
        rawDetail: err instanceof Error ? err.message : 'network_error',
      };
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    ok: false,
    status: 502,
    code: 'ERR_NET',
    error: 'Grading service temporarily unavailable — tap Retry.',
  };
}

export async function runGeminiTurnAudit(params: {
  apiKey: string;
  model?: string;
  role: 'asker' | 'answerer';
  topicTitle: string;
  writtenText: string;
  questionContext?: string;
  challenge?: GeminiChallengeMeta | null;
  durationSec: number;
  wpm: number;
  activeSec?: number;
  longPauses?: number;
  pauseRatio?: number;
  avgDbfs?: number;
  audioBytes?: Uint8Array | null;
  audioMime?: string;
}): Promise<{
  ok: boolean;
  status: number;
  code?: AuditErrorCode;
  result?: GeminiAuditPayload;
  error?: string;
  rawDetail?: string;
}> {
  // Always send the active challenge tier + rule to Gemini so `up` and coaching depth match Tier 1..5
  const challengeTier = params.challenge?.tier
    ? Math.max(1, Math.min(5, Math.round(params.challenge.tier)))
    : undefined;
  const challengeRule =
    params.challenge && params.challenge.verifier !== 'score'
      ? params.challenge.rule
      : '';
  const body = buildAuditRequestBody({ ...params, challengeRule, challengeTier });
  const res = await callGeminiRest(params.apiKey, params.model || DEFAULT_GEMINI_MODEL, body);
  if (!res.ok || !res.data) {
    return { ok: false, status: res.status, code: res.code, error: res.error, rawDetail: res.rawDetail };
  }
  const hasAudio = Boolean(params.audioBytes && params.audioBytes.byteLength > 0);
  return {
    ok: true,
    status: 200,
    result: normalizeAuditPayload(res.data, hasAudio, {
      role: params.role,
      wpm: params.wpm,
      longPauses: params.longPauses,
      writtenText: params.writtenText,
      challenge: params.challenge,
    }),
  };
}

export async function runGeminiShadowCheck(params: {
  apiKey: string;
  model?: string;
  targetText: string;
  audioBytes: Uint8Array;
  audioMime: string;
}): Promise<{
  ok: boolean;
  status: number;
  code?: AuditErrorCode;
  result?: GeminiShadowPayload;
  error?: string;
  rawDetail?: string;
}> {
  const body = buildShadowRequestBody(params);
  const res = await callGeminiRest(params.apiKey, params.model || DEFAULT_GEMINI_MODEL, body);
  if (!res.ok || !res.data) {
    return { ok: false, status: res.status, code: res.code, error: res.error, rawDetail: res.rawDetail };
  }
  return { ok: true, status: 200, result: normalizeShadowPayload(res.data) };
}

// ── EchoArena 4-Axis Pronunciation Engine (maxOutputTokens: 110, thinkingLevel: minimal) ──
// Weights: Word Accuracy 35% + Phoneme Clarity 30% + Stress & Intonation 20% + Rhythm & Pace 15%
export interface GeminiEchoPayload {
  tr: string;
  wa: number; // Word Accuracy 0..100
  pc: number; // Phoneme Clarity 0..100
  si: number; // Stress & Intonation 0..100
  rp: number; // Rhythm & Pace 0..100
  pw: string[]; // 0..3 mispronounced words
  nt: string; // concise <=12 word coaching note
  nonEnglish: boolean;
}

const ECHO_SYSTEM_INSTRUCTION =
  'Strict English pronunciation coach scoring a shadowing clip. Return JSON only, zero emojis. ' +
  'Listen to the attached audio FIRST and transcribe literally into tr in standard English spelling. ' +
  'If silence/clapping/noise set tr="[noise]", wa=0, pc=0, si=0, rp=0, pw=[], nt="No clear English speech detected.". ' +
  'If non-English (e.g. Arabic) set tr="[non-english]", wa=0, pc=0, si=0, rp=0, pw=[], nt="Please speak the English prompt aloud.". ' +
  'Otherwise compare tr and acoustics to targetText (accent + targetPhonemes + refDurationSec): ' +
  'wa (0..100 word accuracy incl. -ed/-s endings), pc (0..100 phoneme clarity on th/r/minimal pairs/silent letters), ' +
  'si (0..100 word stress & sentence intonation), rp (0..100 rhythm & pace closeness to refDurationSec), ' +
  'pw (0..3 targetText words mispronounced/dropped, empty [] if clean), nt (<=12 words, specific phonetic tip).';

const ECHO_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    tr: { type: 'STRING' },
    wa: { type: 'INTEGER' },
    pc: { type: 'INTEGER' },
    si: { type: 'INTEGER' },
    rp: { type: 'INTEGER' },
    pw: { type: 'ARRAY', items: { type: 'STRING' } },
    nt: { type: 'STRING' },
  },
  required: ['tr', 'wa', 'pc', 'si', 'rp', 'pw', 'nt'],
} as const;

export function normalizeEchoPayload(raw: Record<string, unknown>): GeminiEchoPayload {
  const tr = stripEmoji(String(raw.tr || '')).slice(0, 240);
  const lower = tr.toLowerCase();
  const nonEnglish = lower.includes('[non-english]');
  if (nonEnglish || isNonSpeechTranscript(tr)) {
    return {
      tr,
      wa: 0,
      pc: 0,
      si: 0,
      rp: 0,
      pw: [],
      nt: nonEnglish
        ? 'Please speak the English prompt aloud.'
        : 'No clear English speech detected.',
      nonEnglish,
    };
  }
  const pw = Array.isArray(raw.pw)
    ? raw.pw
        .map((w) => stripEmoji(String(w || '')).toLowerCase().replace(/[^a-z'-]/g, '').trim())
        .filter(Boolean)
        .slice(0, 3)
    : [];
  return {
    tr,
    wa: clampInt(raw.wa),
    pc: clampInt(raw.pc),
    si: clampInt(raw.si),
    rp: clampInt(raw.rp),
    pw,
    nt: stripEmoji(String(raw.nt || '')).slice(0, 110) || 'Good shadowing rhythm.',
    nonEnglish: false,
  };
}

export async function runGeminiEchoAudit(params: {
  apiKey: string;
  model?: string;
  targetText: string;
  refDurationSec: number;
  spokenDurationSec: number;
  accent?: string;
  targetPhonemes?: string;
  audioBytes: Uint8Array;
  audioMime: string;
}): Promise<{
  ok: boolean;
  status: number;
  code?: AuditErrorCode;
  result?: GeminiEchoPayload;
  error?: string;
  rawDetail?: string;
}> {
  const meta = [
    `targetText:${params.targetText}`,
    params.accent ? `accent:${params.accent}` : '',
    params.targetPhonemes ? `phonemes:${params.targetPhonemes}` : '',
    `refDurationSec:${params.refDurationSec.toFixed(2)}`,
    `spokenDurationSec:${params.spokenDurationSec.toFixed(2)}`,
  ]
    .filter(Boolean)
    .join('\n');

  const body = {
    system_instruction: { parts: [{ text: ECHO_SYSTEM_INSTRUCTION }] },
    contents: [
      {
        role: 'user',
        parts: [
          {
            inline_data: {
              mime_type: params.audioMime || 'audio/webm',
              data: bytesToBase64(params.audioBytes),
            },
          },
          { text: meta },
        ],
      },
    ],
    generationConfig: {
      temperature: 0,
      maxOutputTokens: 110,
      thinkingConfig: { thinkingLevel: 'minimal' },
      responseMimeType: 'application/json',
      responseSchema: ECHO_RESPONSE_SCHEMA,
    },
  };

  const res = await callGeminiRest(params.apiKey, params.model || DEFAULT_GEMINI_MODEL, body);
  if (!res.ok || !res.data) {
    return { ok: false, status: res.status, code: res.code, error: res.error, rawDetail: res.rawDetail };
  }
  return { ok: true, status: 200, result: normalizeEchoPayload(res.data) };
}

