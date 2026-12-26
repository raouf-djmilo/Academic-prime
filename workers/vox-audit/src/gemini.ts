// Direct REST Gemini 3.5 Flash-Lite Multimodal Audit & Shadow Client (Revision 32.1)
// - Audio-FIRST contents ordering + `tr`-FIRST responseSchema (eliminates typo copying into tr)
// - Adds ql (1..4 Question/Answer Quality Level) & pw (0..2 genuine acoustic pronunciation words)
// - fx cap raised to 6 (supports deletion pairs like "the->(remove)")
// - Strict deterministic scoring with error-density cap (>=0.40 or ql===1 -> wr<=45, sc<=55)
// - Hard anti-cheat caps (<=30 non-speech/low-sp, <=35 off-topic/echo, <=75 L2 closed asker)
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

export interface GeminiAuditPayload {
  sc: number; // deterministically computed overall 0..100
  wr: number; // writing 0..100 (capped <=45 when error density >=0.40 or ql===1)
  sp: number; // speaking/pronunciation 0..100
  tp: number; // topic relevance 0..100
  qa: number; // Q-match 0..100 (0 for asker)
  vm: number; // written-vs-spoken match 0..100
  ql: QualityLevel; // 1=Broken/Incomplete, 2=Basic Closed/Simple, 3=Clear Open/Direct, 4=Academic/Developed
  pw: string[]; // 0..2 words with genuine phonetic pronunciation issues (never spelling typos)
  fx: string[]; // up to 6 "wrong->fix" pairs (supports "word->(remove)")
  up: string; // natural upgrade or ""
  tr: string; // literal heard audio transcript or "" / "[noise]" / "[non-english]"
  nt: string; // concise <=14 word note, zero emojis
  nc: NoteCriterion; // criterion label for nt
  er: HlrSkillKey[]; // 0..2 canonical HLR skill keys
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
    s.startsWith('[noise') ||
    s.startsWith('[non-english') ||
    s.includes('no english speech')
  );
}

export function computeFluencyScore(wpm: number, hasAudio: boolean): number {
  if (!hasAudio || !Number.isFinite(wpm) || wpm <= 0) return 0;
  if (wpm >= 110 && wpm <= 155) return 100;
  if ((wpm >= 95 && wpm < 110) || (wpm > 155 && wpm <= 170)) return 85;
  if ((wpm >= 80 && wpm < 95) || (wpm > 170 && wpm <= 185)) return 70;
  if ((wpm >= 60 && wpm < 80) || (wpm > 185 && wpm <= 210)) return 50;
  return 30;
}

export function countWordsLite(raw: string): number {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9'\s-]/g, ' ')
    .replace(/-/g, ' ')
    .trim();
  return cleaned ? cleaned.split(/\s+/).filter(Boolean).length : 0;
}

export function computeDeterministicAuditScore(params: {
  role: 'asker' | 'answerer';
  wr: number;
  sp: number;
  tp: number;
  qa: number;
  wpm: number;
  hasAudio: boolean;
  transcript: string;
  ql?: QualityLevel;
  errorCount?: number;
  wordCount?: number;
}): {
  overall: number;
  wr: number;
  sp: number;
  fluency: number;
  errorDensity: number;
  cappedReason: 'non_speech' | 'low_speaking' | 'low_task' | 'error_density' | 'ql_broken' | 'ql_closed' | 'no_audio' | null;
} {
  const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(Number.isFinite(v) ? v : 0)));
  let wr = clamp(params.wr);
  const tp = clamp(params.tp);
  const qa = clamp(params.qa);
  const taskScore = params.role === 'answerer' ? qa : tp;
  const errCount = Math.max(0, Number(params.errorCount || 0));
  const wordCount = Math.max(0, Number(params.wordCount || 0));
  const errorDensity = wordCount > 0 ? Number((errCount / wordCount).toFixed(3)) : 0;
  const ql = params.ql;

  let cappedReason:
    | 'non_speech'
    | 'low_speaking'
    | 'low_task'
    | 'error_density'
    | 'ql_broken'
    | 'ql_closed'
    | 'no_audio'
    | null = null;

  // Strict Academic Error-Density & L1 Quality Cap: >=40% errors or L1 caps wr<=45 and sc<=55
  const hitDensityOrBroken = errorDensity >= 0.4 || ql === 1;
  if (hitDensityOrBroken) {
    wr = Math.min(wr, 45);
    cappedReason = ql === 1 ? 'ql_broken' : 'error_density';
  }

  if (!params.hasAudio) {
    const textOnly = Math.round(0.65 * wr + 0.35 * taskScore);
    let overall = Math.min(45, taskScore < 30 ? Math.min(textOnly, 35) : textOnly);
    if (hitDensityOrBroken) overall = Math.min(overall, 55);
    return {
      overall,
      wr,
      sp: 0,
      fluency: 0,
      errorDensity,
      cappedReason: taskScore < 30 ? 'low_task' : cappedReason || 'no_audio',
    };
  }

  const nonSpeech = isNonSpeechTranscript(params.transcript);
  const sp = nonSpeech ? 0 : clamp(params.sp);
  const fluency = nonSpeech ? 0 : computeFluencyScore(params.wpm, true);
  let overall = clamp(0.35 * wr + 0.35 * sp + 0.2 * taskScore + 0.1 * fluency);

  if (hitDensityOrBroken) {
    overall = Math.min(overall, 55);
  } else if (params.role === 'asker' && ql === 2) {
    overall = Math.min(overall, 75);
    cappedReason = 'ql_closed';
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

  return { overall, wr, sp, fluency, errorDensity, cappedReason };
}

const AUDIT_SYSTEM_INSTRUCTION =
  'Strict academic IELTS-aligned English speaking game grader. Return JSON only, zero emojis. ' +
  'ORDER RULE: Step 1 — listen to the attached audio FIRST and write tr using ONLY the actual spoken words in standard correct English spelling. ' +
  'NEVER copy misspelled written typos (like "whot", "tapye", "expresso", "likid") into tr, and NEVER guess/autocomplete missing words from text! ' +
  'If audio is silence, clapping, tapping, knocking, music, or noise with no clear English speech, set tr="[noise]", sp=0, vm=0, pw=[], nt="No clear English speech detected.", nc="pronunciation". ' +
  'If audio is Arabic or any non-English language, set tr="[non-english]", sp=0, vm=0, pw=[], nt="Please speak the English sentence aloud.", nc="pronunciation". ' +
  'If speaker says wrong or repeated English words, transcribe them literally in tr and lower sp and vm honestly. ' +
  'Step 2 — evaluate spelling/grammar strictly on text vs up. No double penalty: if a typo in text was pronounced right in tr (e.g. wrote "expresso" or "tapye", spoke "espresso" or "type"), keep sp and vm high and flag the typo ONLY in wr, fx, and er ("spelling"). ' +
  'Set pw to 0..2 standard English words that actually sounded mispronounced or muffled in the audio (EMPTY [] if spoken clearly; NEVER put spelling typos in pw!). ' +
  'Step 3 — fx (max 6 "wrong->fix" pairs) MUST list ALL significant errors between text and up: spelling ("expresso->espresso"), wrong words ("code->coffee"), verb/grammar ("likid->like"), and EXTRA words to delete using "(remove)" (e.g. "the->(remove)"). ' +
  'Set ql (1..4): Asker 1=broken syntax or >=3 errors, 2=valid closed Yes/No or shallow, 3=clear open Wh- question, 4=deep academic/analytical question. Answerer 1=incomplete/broken/echo, 2=short simple answer, 3=clear complete direct answer, 4=developed academic answer with reason/example. ' +
  'Set nc to match nt (grammar, spelling, pronunciation, task, pace, or praise). Never mention pronunciation errors for spelling-only typos! ' +
  'Penalize echo (qa<=25). Enforce tense match. Accept natural implicit Yes/No answers. ' +
  'Incomplete answers (<6 words for answerer): wr<=50, ql=1, include incomplete_sentence. ' +
  'If no audio attached, set tr="", sp=0, vm=0, pw=[]. Keep up natural and clean (or "" if text has zero errors), er max 2 enum keys, nt <=14 words.';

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
  },
  required: ['tr', 'wr', 'sp', 'tp', 'qa', 'vm', 'ql', 'pw', 'fx', 'up', 'nt', 'nc', 'er'],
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
  durationSec: number;
  wpm: number;
  audioBytes?: Uint8Array | null;
  audioMime?: string;
}) {
  const lines = [
    `role:${params.role}`,
    `topic:${params.topicTitle}`,
    params.role === 'answerer' && params.questionContext ? `question:${params.questionContext}` : '',
    `text:${params.writtenText}`,
    params.audioBytes && params.audioBytes.byteLength > 0
      ? `audio_sec:${params.durationSec.toFixed(1)} wpm_est:${params.wpm}`
      : 'audio:none',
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
      maxOutputTokens: 360,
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
  opts?: { role?: 'asker' | 'answerer'; wpm?: number; writtenText?: string }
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

  const tr = hasAudio ? stripEmoji(String(raw.tr || '')).slice(0, 280) : '';
  const wrRaw = clampInt(raw.wr);
  const tp = clampInt(raw.tp);
  const qa = opts?.role === 'answerer' ? clampInt(raw.qa) : 0;
  const nonSpeech = hasAudio && isNonSpeechTranscript(tr);
  const rawSp = hasAudio && !nonSpeech ? clampInt(raw.sp) : 0;
  const vm = hasAudio && !nonSpeech ? clampInt(raw.vm) : 0;

  // Genuine acoustic pronunciation warnings ONLY (never spelling typos, empty when non-speech)
  const pwRaw = hasAudio && !nonSpeech && Array.isArray(raw.pw) ? raw.pw : [];
  const pw: string[] = [];
  for (const item of pwRaw) {
    const clean = stripEmoji(String(item || ''))
      .toLowerCase()
      .replace(/[^a-z']/g, '')
      .trim();
    if (clean.length >= 2 && !pw.includes(clean)) {
      pw.push(clean);
      if (pw.length >= 2) break;
    }
  }

  const wordCount = countWordsLite(opts?.writtenText || '');
  const ql = clampQualityLevel(raw.ql, wrRaw, fx.length, er.includes('incomplete_sentence'));

  const det = computeDeterministicAuditScore({
    role: opts?.role || 'asker',
    wr: wrRaw,
    sp: rawSp,
    tp,
    qa,
    wpm: opts?.wpm ?? 0,
    hasAudio,
    transcript: tr,
    ql,
    errorCount: fx.length,
    wordCount,
  });

  const rawNc = String(raw.nc || '').trim().toLowerCase();
  const nc: NoteCriterion = nonSpeech
    ? 'pronunciation'
    : VALID_NC_SET.has(rawNc)
    ? (rawNc as NoteCriterion)
    : det.overall >= 85 && er.length === 0
    ? 'praise'
    : pw.length > 0
    ? 'pronunciation'
    : er.includes('spelling')
    ? 'spelling'
    : er.includes('pace_fluency')
    ? 'pace'
    : 'grammar';

  return {
    sc: det.overall,
    wr: det.wr,
    sp: det.sp,
    tp,
    qa,
    vm,
    ql,
    pw,
    fx,
    up: stripEmoji(String(raw.up || '')).slice(0, 260),
    tr,
    nt: stripEmoji(String(raw.nt || '')).slice(0, 140),
    nc,
    er,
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
  durationSec: number;
  wpm: number;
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
  const body = buildAuditRequestBody(params);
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
      writtenText: params.writtenText,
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
