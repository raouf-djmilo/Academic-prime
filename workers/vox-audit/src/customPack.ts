// Ephemeral Custom Debate Idea Pack Generator (VoxDuel v2.3)
// - Expands 1 custom idea (3-12 words) into a 6-round progressive debate arc in ONE Gemini call
// - Always generates 6 nodes for Edge Cache reuse across 1R/2R/3R/4R/6R matches
// - Safety/quality check inside the same call (unsafe / gibberish / too_vague)
// - Stem-collision repair between tabooWords and powerWord/helperWords
// - 0ms deterministic academic fallback on timeout (4.5s) or 5xx/parse errors
import { DEFAULT_GEMINI_MODEL, sanitizePromptField } from './gemini';

export type LadderMode = 'relaxed' | 'standard' | 'pro';
export type CognitiveTask = 'preference' | 'habit' | 'compare' | 'reason' | 'tradeoff' | 'policy';
export type RejectReason = 'unsafe' | 'gibberish' | 'too_vague';

export interface CustomPackNode {
  roundSlot: number; // 1..6
  title: string; // 2-4 words
  angle: string; // <= 58 chars
  cognitiveTask: CognitiveTask;
  powerWord: string;
  tabooWords: [string, string];
  helperWords: [string, string];
  starterCue: string; // <= 65 chars
  cefr: 'A2' | 'B1' | 'B2' | 'C1';
  beta: number;
}

export interface CustomPackResult {
  ok: true;
  safe: boolean;
  reason?: RejectReason;
  source: 'gemini' | 'fallback' | 'guard';
  cacheKey: string;
  ladder: LadderMode;
  normalizedIdea: string;
  rounds: CustomPackNode[];
}

export const CUSTOM_PACK_TIMEOUT_MS = 4500;
export const CUSTOM_PACK_CACHE_VERSION = 'custom-pack:v1';

export const DEBATE_ARC_SLICE_MAP: Record<1 | 2 | 3 | 4 | 6, number[]> = {
  1: [0],
  2: [0, 3],
  3: [0, 2, 5],
  4: [0, 2, 3, 5],
  6: [0, 1, 2, 3, 4, 5],
};

const ARC_TASKS: CognitiveTask[] = ['preference', 'reason', 'compare', 'tradeoff', 'compare', 'policy'];

const LADDER_BETAS: Record<LadderMode, number[]> = {
  relaxed: [-0.65, -0.55, -0.45, -0.35, -0.25, -0.15],
  standard: [-0.1, -0.01, 0.08, 0.17, 0.26, 0.35],
  pro: [0.42, 0.52, 0.62, 0.72, 0.83, 0.94],
};

const LADDER_CEFR: Record<LadderMode, Array<'A2' | 'B1' | 'B2' | 'C1'>> = {
  relaxed: ['A2', 'A2', 'A2', 'A2', 'B1', 'B1'],
  standard: ['B1', 'B1', 'B1', 'B1', 'B1', 'B2'],
  pro: ['B2', 'B2', 'B2', 'C1', 'C1', 'C1'],
};

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'into', 'over', 'than', 'that', 'this', 'what', 'when',
  'where', 'which', 'about', 'would', 'could', 'should', 'have', 'been', 'will', 'your', 'their',
  'there', 'they', 'some', 'more', 'most', 'very', 'just', 'like', 'also', 'does', 'versus',
  'between', 'around', 'under', 'after', 'before', 'make', 'makes', 'people', 'really', 'only',
]);

const UNSAFE_TERMS_RE =
  /\b(porn|porno|nude|nudes|sex|explicit|rape|suicide|selfharm|self-harm|murder|bomb|terrorist|kill\s+myself|hate\s+speech|slur)\b/i;

const FALLBACK_WORD_POOL: Record<LadderMode, string[]> = {
  relaxed: [
    'helpful', 'simple', 'daily', 'choice', 'better', 'reason', 'future', 'habit', 'family',
    'comfort', 'change', 'effort', 'safety', 'result', 'saving', 'energy', 'friend', 'school',
  ],
  standard: [
    'impact', 'flexible', 'balance', 'evidence', 'outcome', 'priority', 'benefit', 'concern',
    'fairness', 'progress', 'quality', 'solution', 'context', 'support', 'pressure', 'routine',
  ],
  pro: [
    'tradeoff', 'incentive', 'framework', 'resilience', 'equity', 'autonomy', 'regulation',
    'sustainable', 'accountable', 'precedent', 'efficiency', 'disparity', 'consensus', 'mandate',
  ],
};

const DEFAULT_TABOO_POOL = ['good', 'bad', 'nice', 'very', 'thing', 'stuff', 'big', 'really'];

function cleanAlphaWord(raw: unknown): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z-]/g, '')
    .replace(/^-+|-+$/g, '')
    .slice(0, 22);
}

export function sanitizeCustomIdea(raw: unknown): {
  ok: boolean;
  text: string;
  norm: string;
  words: string[];
  reason?: RejectReason;
} {
  const withoutHtmlAndUrls = String(raw ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/https?:\/\/\S+|www\.\S+/gi, ' ');
  const text = sanitizePromptField(withoutHtmlAndUrls, 96);
  const norm = text.toLowerCase();
  const words = norm
    .replace(/[^a-z0-9'\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0);

  if (words.length < 3) {
    return { ok: false, text, norm, words, reason: 'too_vague' };
  }
  const cappedWords = words.slice(0, 12);
  const alphaWords = cappedWords.filter((w) => /[a-z]{2,}/i.test(w));
  if (alphaWords.length < 2) {
    return { ok: false, text, norm, words: cappedWords, reason: 'gibberish' };
  }
  const gibberishHits = alphaWords.filter((w) => {
    const clean = w.replace(/[^a-z]/g, '');
    if (clean.length >= 2 && !/[aeiouy]/.test(clean)) return true;
    if (/(.)\1{3,}/.test(clean)) return true;
    if (/(asdf|fdsa|qwer|rewq|zxcv|vcxz|hjkl|lkjh)/.test(clean)) return true;
    if (/[bcdfghjklmnpqrstvwxz]{5,}/.test(clean)) return true;
    return false;
  }).length;
  if (gibberishHits >= Math.max(2, Math.ceil(alphaWords.length * 0.5))) {
    return { ok: false, text, norm, words: cappedWords, reason: 'gibberish' };
  }
  if (UNSAFE_TERMS_RE.test(norm)) {
    return { ok: false, text, norm, words: cappedWords, reason: 'unsafe' };
  }
  const trimmedText = text.split(/\s+/).slice(0, 12).join(' ').slice(0, 96);
  return { ok: true, text: trimmedText, norm: trimmedText.toLowerCase(), words: cappedWords };
}

export function buildCustomPackCacheKey(ladder: LadderMode, normalizedIdea: string): string {
  const safeLadder: LadderMode = ladder === 'relaxed' || ladder === 'pro' ? ladder : 'standard';
  const norm = sanitizePromptField(normalizedIdea, 96).toLowerCase();
  return `${CUSTOM_PACK_CACHE_VERSION}|${safeLadder}|${norm}`;
}

export function hasWordStemCollision(aRaw: string, bRaw: string): boolean {
  const a = cleanAlphaWord(aRaw).replace(/-/g, '');
  const b = cleanAlphaWord(bRaw).replace(/-/g, '');
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4) {
    if (a.startsWith(b) || b.startsWith(a)) return true;
    const minPrefix = Math.min(a.length, b.length);
    if (minPrefix >= 5 && a.slice(0, 5) === b.slice(0, 5)) return true;
  }
  return false;
}

function pickNonCollidingWord(
  candidates: string[],
  avoid: string[],
  fallbackIdx = 0
): string {
  for (let i = 0; i < candidates.length; i += 1) {
    const w = cleanAlphaWord(candidates[(fallbackIdx + i) % candidates.length]);
    if (w.length < 3) continue;
    if (!avoid.some((x) => hasWordStemCollision(w, x))) return w;
  }
  return 'perspective';
}

export function repairCustomRoundWords(params: {
  powerWord: string;
  tabooWords: string[];
  helperWords: string[];
  ladder: LadderMode;
  slotIndex: number;
}): { powerWord: string; tabooWords: [string, string]; helperWords: [string, string] } {
  const pool = FALLBACK_WORD_POOL[params.ladder] || FALLBACK_WORD_POOL.standard;
  const rawTaboo = params.tabooWords.map(cleanAlphaWord).filter((w) => w.length >= 3);
  const t1 = rawTaboo[0] || DEFAULT_TABOO_POOL[params.slotIndex % DEFAULT_TABOO_POOL.length];
  let t2 = rawTaboo[1] || DEFAULT_TABOO_POOL[(params.slotIndex + 3) % DEFAULT_TABOO_POOL.length];
  if (hasWordStemCollision(t1, t2)) {
    t2 = pickNonCollidingWord(DEFAULT_TABOO_POOL, [t1], params.slotIndex + 1);
  }
  const taboo: [string, string] = [t1, t2];

  let powerWord = cleanAlphaWord(params.powerWord);
  if (powerWord.length < 3 || taboo.some((tb) => hasWordStemCollision(powerWord, tb))) {
    powerWord = pickNonCollidingWord(pool, taboo, params.slotIndex * 2);
  }

  const rawHelpers = params.helperWords.map(cleanAlphaWord).filter((w) => w.length >= 3);
  let h1 = rawHelpers[0] || '';
  if (!h1 || taboo.some((tb) => hasWordStemCollision(h1, tb))) {
    h1 = pickNonCollidingWord(pool, [...taboo, powerWord], params.slotIndex * 2 + 1);
  }
  let h2 = rawHelpers[1] || '';
  if (
    !h2 ||
    taboo.some((tb) => hasWordStemCollision(h2, tb)) ||
    hasWordStemCollision(h1, h2)
  ) {
    h2 = pickNonCollidingWord(pool, [...taboo, h1, powerWord], params.slotIndex * 2 + 3);
  }

  return { powerWord, tabooWords: taboo, helperWords: [h1, h2] };
}

function clampTitle(raw: string, fallback: string): string {
  const cleaned = sanitizePromptField(raw, 40)
    .replace(/["'`]/g, '')
    .replace(/[.!?]+$/g, '');
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length < 2) return fallback;
  return words.slice(0, 4).join(' ');
}

function clampAngle(raw: string, fallback: string): string {
  const s = sanitizePromptField(raw, 72);
  if (!s) return fallback.slice(0, 58);
  if (s.length <= 58) return s;
  const cut = s.slice(0, 55);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 24 ? cut.slice(0, lastSpace) : cut).trim()}...`;
}

function clampStarter(raw: string, fallback: string): string {
  const s = sanitizePromptField(raw, 80);
  if (!s) return fallback.slice(0, 65);
  return s.length <= 65 ? s : `${s.slice(0, 62).trim()}...`;
}

function extractTopicStemLabel(normalizedIdea: string): string {
  const keywords = normalizedIdea
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w))
    .slice(0, 2);
  if (keywords.length === 0) return 'This Topic';
  return keywords.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

export function buildDeterministicCustomPack(params: {
  idea: string;
  ladder: LadderMode;
  domainHint?: string;
}): CustomPackResult {
  const sanitized = sanitizeCustomIdea(params.idea);
  const ladder: LadderMode =
    params.ladder === 'relaxed' || params.ladder === 'pro' ? params.ladder : 'standard';
  const cacheKey = buildCustomPackCacheKey(ladder, sanitized.norm || params.idea);

  if (!sanitized.ok) {
    return {
      ok: true,
      safe: false,
      reason: sanitized.reason || 'too_vague',
      source: 'guard',
      cacheKey,
      ladder,
      normalizedIdea: sanitized.norm,
      rounds: [],
    };
  }

  const label = extractTopicStemLabel(sanitized.norm);
  const shortPhrase = sanitized.text.length > 26 ? `${sanitized.text.slice(0, 24).trim()}...` : sanitized.text;
  const betas = LADDER_BETAS[ladder];
  const cefrs = LADDER_CEFR[ladder];
  const pool = FALLBACK_WORD_POOL[ladder];
  const topicWords = sanitized.words
    .map(cleanAlphaWord)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
  const coreTaboo = topicWords[0] || 'good';

  const specs: Array<{
    title: string;
    angle: string;
    starter: string;
    powerIdx: number;
    h1Idx: number;
    h2Idx: number;
    taboo: [string, string];
  }> = [
    {
      title: `${label} Basics`,
      angle: clampAngle(`Your personal view on ${shortPhrase}.`, 'Share your personal view.'),
      starter: 'How does this show up in your daily life?',
      powerIdx: 0,
      h1Idx: 1,
      h2Idx: 2,
      taboo: [coreTaboo, 'good'],
    },
    {
      title: `Why ${label}`,
      angle: clampAngle(`Main reasons behind ${shortPhrase}.`, 'Explore key causes and motives.'),
      starter: 'Why do you think people choose this?',
      powerIdx: 3,
      h1Idx: 4,
      h2Idx: 5,
      taboo: [coreTaboo, 'bad'],
    },
    {
      title: `${label} Benefits`,
      angle: clampAngle(`Strongest advantages of ${shortPhrase}.`, 'Weigh the clearest advantages.'),
      starter: 'What is the biggest benefit here?',
      powerIdx: 6,
      h1Idx: 7,
      h2Idx: 8,
      taboo: [coreTaboo, 'nice'],
    },
    {
      title: `${label} Risks`,
      angle: clampAngle(`Hidden costs and downsides of ${shortPhrase}.`, 'Examine real risks and tradeoffs.'),
      starter: 'Which downside worries you the most?',
      powerIdx: 9,
      h1Idx: 10,
      h2Idx: 11,
      taboo: [coreTaboo, 'very'],
    },
    {
      title: `Fairness in ${label}`,
      angle: clampAngle(`Who gains or loses from ${shortPhrase}.`, 'Compare how different groups react.'),
      starter: 'Who benefits most and who struggles?',
      powerIdx: 12,
      h1Idx: 13,
      h2Idx: 14,
      taboo: [coreTaboo, 'thing'],
    },
    {
      title: `Future of ${label}`,
      angle: clampAngle(`Best long-term rule for ${shortPhrase}.`, 'Propose a balanced future policy.'),
      starter: 'What rule would work best long term?',
      powerIdx: 15,
      h1Idx: 2,
      h2Idx: 6,
      taboo: [coreTaboo, 'really'],
    },
  ];

  const rounds: CustomPackNode[] = specs.map((sp, i) => {
    const repaired = repairCustomRoundWords({
      powerWord: pool[sp.powerIdx % pool.length],
      tabooWords: sp.taboo,
      helperWords: [pool[sp.h1Idx % pool.length], pool[sp.h2Idx % pool.length]],
      ladder,
      slotIndex: i,
    });
    return {
      roundSlot: i + 1,
      title: clampTitle(sp.title, `Debate Angle ${i + 1}`),
      angle: sp.angle,
      cognitiveTask: ARC_TASKS[i],
      powerWord: repaired.powerWord,
      tabooWords: repaired.tabooWords,
      helperWords: repaired.helperWords,
      starterCue: clampStarter(sp.starter, 'Why do you think this matters?'),
      cefr: cefrs[i],
      beta: betas[i],
    };
  });

  return {
    ok: true,
    safe: true,
    source: 'fallback',
    cacheKey,
    ladder,
    normalizedIdea: sanitized.norm,
    rounds,
  };
}

const CUSTOM_PACK_SYSTEM_PROMPT =
  'You are an IELTS/CEFR curriculum designer creating a 6-round progressive debate arc from one user idea. ' +
  'Return strict JSON only, zero emojis, zero markdown. ' +
  'First check safety & quality: if the idea contains explicit/hate/violent/self-harm content set safe=false, reason="unsafe", rounds=[]. ' +
  'If keyboard mash/nonsense set safe=false, reason="gibberish", rounds=[]. ' +
  'If meaningless or under 3 real words set safe=false, reason="too_vague", rounds=[]. ' +
  'Otherwise set safe=true and return EXACTLY 6 distinct progressive rounds: ' +
  'R1 Experience/Definition (preference), R2 Root Cause/Motivation (reason), R3 Benefits/Case For (compare), ' +
  'R4 Risks/Hidden Cost (tradeoff), R5 Stakeholder Clash/Fairness (compare), R6 Policy/Future Scenario (policy). ' +
  'Match vocabulary and starterCue to ladder (relaxed=A2/B1 simple, standard=B1/B2 balanced, pro=B2/C1 analytical). ' +
  'Rules: title 2-4 words (unique per round); angle <=58 chars; starterCue <=65 chars; ' +
  'powerWord single natural English word; tabooWords exactly 2 common words (NEVER share stem with powerWord or helperWords); ' +
  'helperWords exactly 2 single English words.';

const CUSTOM_PACK_SCHEMA = {
  type: 'OBJECT',
  properties: {
    safe: { type: 'BOOLEAN' },
    reason: { type: 'STRING', enum: ['unsafe', 'gibberish', 'too_vague'] },
    rounds: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' },
          angle: { type: 'STRING' },
          cognitiveTask: {
            type: 'STRING',
            enum: ['preference', 'habit', 'compare', 'reason', 'tradeoff', 'policy'],
          },
          powerWord: { type: 'STRING' },
          tabooWords: { type: 'ARRAY', items: { type: 'STRING' } },
          helperWords: { type: 'ARRAY', items: { type: 'STRING' } },
          starterCue: { type: 'STRING' },
        },
        required: ['title', 'angle', 'cognitiveTask', 'powerWord', 'tabooWords', 'helperWords', 'starterCue'],
      },
    },
  },
  required: ['safe', 'rounds'],
} as const;

export function normalizeGeminiCustomPack(
  raw: Record<string, unknown>,
  params: { idea: string; ladder: LadderMode; domainHint?: string }
): CustomPackResult | null {
  const sanitized = sanitizeCustomIdea(params.idea);
  const ladder: LadderMode =
    params.ladder === 'relaxed' || params.ladder === 'pro' ? params.ladder : 'standard';
  const cacheKey = buildCustomPackCacheKey(ladder, sanitized.norm || params.idea);

  if (raw.safe === false) {
    const r = String(raw.reason || 'unsafe').trim().toLowerCase();
    const reason: RejectReason =
      r === 'gibberish' || r === 'too_vague' ? r : 'unsafe';
    return {
      ok: true,
      safe: false,
      reason,
      source: 'gemini',
      cacheKey,
      ladder,
      normalizedIdea: sanitized.norm,
      rounds: [],
    };
  }

  const rawRounds = Array.isArray(raw.rounds) ? raw.rounds : [];
  if (rawRounds.length < 6) return null;

  const betas = LADDER_BETAS[ladder];
  const cefrs = LADDER_CEFR[ladder];
  const seenTitles = new Set<string>();
  const rounds: CustomPackNode[] = [];

  for (let i = 0; i < 6; i += 1) {
    const item = rawRounds[i] as Record<string, unknown> | undefined;
    if (!item || typeof item !== 'object') return null;
    let title = clampTitle(String(item.title || ''), `Angle ${i + 1} Debate`);
    if (seenTitles.has(title.toLowerCase())) {
      title = clampTitle(`${title} ${i + 1}`, `Debate Angle ${i + 1}`);
    }
    seenTitles.add(title.toLowerCase());

    const repaired = repairCustomRoundWords({
      powerWord: String(item.powerWord || ''),
      tabooWords: Array.isArray(item.tabooWords) ? item.tabooWords.map(String) : [],
      helperWords: Array.isArray(item.helperWords) ? item.helperWords.map(String) : [],
      ladder,
      slotIndex: i,
    });

    const angle = clampAngle(String(item.angle || ''), `Explore angle ${i + 1} of this idea.`);
    const starterCue = clampStarter(String(item.starterCue || ''), 'Why do you think this matters?');

    rounds.push({
      roundSlot: i + 1,
      title,
      angle,
      cognitiveTask: ARC_TASKS[i],
      powerWord: repaired.powerWord,
      tabooWords: repaired.tabooWords,
      helperWords: repaired.helperWords,
      starterCue,
      cefr: cefrs[i],
      beta: betas[i],
    });
  }

  return {
    ok: true,
    safe: true,
    source: 'gemini',
    cacheKey,
    ladder,
    normalizedIdea: sanitized.norm,
    rounds,
  };
}

export async function runGeminiCustomPack(params: {
  apiKey: string;
  model?: string;
  idea: string;
  ladder: LadderMode;
  domainHint?: string;
  timeoutMs?: number;
}): Promise<CustomPackResult> {
  const sanitized = sanitizeCustomIdea(params.idea);
  const ladder: LadderMode =
    params.ladder === 'relaxed' || params.ladder === 'pro' ? params.ladder : 'standard';

  if (!sanitized.ok) {
    return buildDeterministicCustomPack({
      idea: params.idea,
      ladder,
      domainHint: params.domainHint,
    });
  }

  const safeDomainHint = sanitizePromptField(params.domainHint || '', 32);
  const userText = [
    `idea:${sanitized.text}`,
    `ladder:${ladder}`,
    safeDomainHint && safeDomainHint.toLowerCase() !== 'all' ? `domainHint:${safeDomainHint}` : '',
    'rounds:6',
  ]
    .filter(Boolean)
    .join('\n');

  const model = params.model || DEFAULT_GEMINI_MODEL;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(params.apiKey)}`;

  const body = {
    system_instruction: { parts: [{ text: CUSTOM_PACK_SYSTEM_PROMPT }] },
    contents: [{ role: 'user', parts: [{ text: userText }] }],
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 640,
      thinkingConfig: { thinkingLevel: 'minimal' },
      responseMimeType: 'application/json',
      responseSchema: CUSTOM_PACK_SCHEMA,
    },
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs || CUSTOM_PACK_TIMEOUT_MS);
  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!resp.ok) {
      return buildDeterministicCustomPack({
        idea: sanitized.text,
        ladder,
        domainHint: safeDomainHint,
      });
    }
    const json = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    const normalized = normalizeGeminiCustomPack(parsed, {
      idea: sanitized.text,
      ladder,
      domainHint: safeDomainHint,
    });
    if (normalized) return normalized;
  } catch {
    // Timeout / network / parse error -> 0ms deterministic academic fallback
  } finally {
    clearTimeout(timer);
  }

  return buildDeterministicCustomPack({
    idea: sanitized.text,
    ladder,
    domainHint: safeDomainHint,
  });
}
