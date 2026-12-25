// Next-Gen On-Device Math Core (Zero DOM, Zero AI APIs, TypedArray-fast)
// Shared by auditWorker.ts (browser Web Worker) and verify_worker_golden.ts (Node).
// Implements:
//  1) 256-bit 1-Bit SimHash (Uint32Array[8]) + SWAR popcount -> cos(pi * dH / 256)
//  2) POS-Trigram Perplexity H(T) -> P_coh(T) in [0, 1]
//  3) Physical Fluency Equation F_fluency (Gaussian WPM * long-pause * CV_pause rhythm)
//  4) Algorithmic Voice-Guided Phonetic Key + Similarity
//  5) VOX1 Binary Knowledge Pack Parser (80,000-word SymSpell dict + topics + trigrams)

export const POS_BIT = {
  NOUN: 1,
  VERB: 2,
  ADJ: 4,
  ADV: 8,
  AUX: 16,
  PRON: 32,
  DET: 64,
  PREP: 128,
} as const;

export interface PackTopicMeta {
  id: string;
  title: string;
  category: string;
  catIdx: number;
  beta: number;
  cefr: 'A2' | 'B1' | 'B2' | 'C1';
  hlrFocus: string[];
  hint: string;
}

export interface ParsedVoxPack {
  version: number;
  wordCount: number;
  posCount?: number;
  wordRanks: Map<string, number>; // lower word -> quantized log-freq score (0..65535)
  posMasks: Map<string, number>; // top 15k lower word -> 1-byte POS bitmask
  byBucket: Map<string, string[]>; // "firstChar:len" -> words for fast SymSpell-like lookup
  topicHashes: Map<string, Uint32Array>; // topicId -> 8 x uint32 (256-bit SimHash)
  topicMeta: PackTopicMeta[]; // full 500-topic metadata from VOX3 (zero React bloat!)
  posTrigrams: Record<string, number>; // "T1|T2|T3" -> -log2 P(T3 | T1, T2)
}

export const DEFAULT_POS_TRIGRAM_SCORES: Record<string, number> = (() => {
  const m: Record<string, number> = {};
  const set = (k: string, v: number) => {
    m[k] = v;
  };
  // Core curated high-probability trigrams
  const natural: Array<[string, number]> = [
    ['BOS|WH|AUX', 0.8], ['WH|AUX|PRON', 0.7], ['WH|NOUN|AUX', 1.2], ['AUX|PRON|VERB', 0.8],
    ['AUX|PRON|ADV', 1.4], ['PRON|ADV|VERB', 1.0], ['BOS|AUX|PRON', 0.9], ['BOS|PRON|VERB', 0.8],
    ['BOS|PRON|ADV', 1.1], ['BOS|PRON|AUX', 1.0], ['BOS|PRON|BE', 0.9], ['PRON|VERB|DET', 1.1],
    ['PRON|VERB|PREP', 1.2], ['PRON|VERB|NOUN', 1.1], ['PRON|VERB|ADJ', 1.3], ['PRON|BE|ADJ', 0.9],
    ['PRON|BE|DET', 1.0], ['PRON|BE|ADV', 1.2], ['PRON|BE|PREP', 1.3], ['PRON|BE|NOUN', 1.2],
    ['VERB|DET|NOUN', 0.9], ['VERB|PREP|DET', 1.0], ['PREP|DET|NOUN', 0.8], ['DET|ADJ|NOUN', 0.9],
    ['DET|NOUN|PREP', 1.2], ['NOUN|PREP|DET', 1.1], ['PREP|NOUN|EOS', 1.3], ['NOUN|EOS|EOS', 1.1],
    ['WH|MUCH|AUX', 0.9], ['MUCH|AUX|PRON', 0.9], ['BOS|CONJ|PRON', 1.3], ['CONJ|PRON|VERB', 0.9],
    ['BOS|DET|NOUN', 1.0], ['ADJ|CONJ|ADJ', 1.2], ['VERB|TO|VERB', 0.8], ['NOUN|TO|VERB', 1.3],
    ['DET|NOUN|BE', 1.0], ['DET|NOUN|VERB', 1.0], ['DET|NOUN|AUX', 1.1], ['NOUN|BE|ADJ', 1.0],
    ['NOUN|BE|DET', 1.1], ['NOUN|BE|ADV', 1.3], ['BE|ADV|ADJ', 0.9], ['ADV|ADJ|NOUN', 1.0],
    ['ADV|ADJ|EOS', 1.1], ['PRON|AUX|VERB', 0.9], ['PRON|AUX|ADV', 1.2], ['AUX|ADV|VERB', 0.9],
    ['VERB|TO|DET', 1.1], ['TO|DET|NOUN', 0.9], ['TO|VERB|DET', 1.0], ['TO|VERB|NOUN', 1.1],
    ['TO|VERB|PREP', 1.1], ['VERB|PRON|PREP', 1.2], ['VERB|PRON|TO', 1.1], ['VERB|PRON|ADV', 1.2],
    ['VERB|PRON|EOS', 1.1], ['VERB|ADJ|NOUN', 1.2], ['VERB|ADV|PREP', 1.3], ['VERB|ADV|EOS', 1.2],
    ['PREP|PRON|EOS', 1.4], ['PREP|DET|ADJ', 0.9], ['PREP|ADJ|NOUN', 1.0], ['ADJ|NOUN|PREP', 1.1],
    ['ADJ|NOUN|CONJ', 1.2], ['ADJ|NOUN|EOS', 1.0], ['NOUN|CONJ|NOUN', 1.0], ['NOUN|CONJ|PRON', 1.3],
    ['NOUN|CONJ|DET', 1.2], ['VERB|CONJ|VERB', 1.1], ['CONJ|DET|NOUN', 1.1], ['CONJ|ADJ|NOUN', 1.2],
    ['CONJ|VERB|DET', 1.2], ['BOS|ADV|PRON', 1.3], ['ADV|PRON|VERB', 1.1], ['ADV|PRON|AUX', 1.2],
    ['BOS|PREP|DET', 1.2], ['BOS|DET|ADJ', 1.0], ['BOS|WH|BE', 0.9], ['WH|BE|DET', 0.9],
    ['WH|BE|PRON', 0.9], ['BE|PRON|ADV', 1.2], ['BE|PRON|ADJ', 1.2], ['BE|PRON|PREP', 1.2],
    ['BE|DET|ADJ', 0.9], ['BE|DET|NOUN', 0.9], ['WH|AUX|DET', 1.0], ['AUX|DET|NOUN', 1.0],
    ['BOS|WH|NOUN', 1.1], ['WH|NOUN|BE', 1.1], ['WH|ADJ|NOUN', 1.1], ['ADJ|NOUN|BE', 1.1],
    ['ADJ|NOUN|VERB', 1.1], ['ADJ|NOUN|AUX', 1.1], ['NOUN|AUX|VERB', 1.0], ['NOUN|AUX|ADV', 1.2],
    ['PREP|VERB|DET', 1.3], ['PREP|VERB|NOUN', 1.3], ['VERB|MUCH|NOUN', 1.3], ['HOW|MUCH|BE', 1.0],
    ['DET|NOUN|EOS', 1.0], ['ADJ|EOS|EOS', 1.1], ['VERB|EOS|EOS', 1.3], ['ADV|EOS|EOS', 1.3],
  ];
  for (const [k, v] of natural) set(k, v);

  // Expand calibrated valid transitions across canonical English phrase templates -> 400+ entries
  const starters = ['BOS', 'CONJ', 'PREP'];
  const subjects = ['PRON', 'NOUN', 'DET'];
  const verbs = ['VERB', 'AUX', 'BE'];
  const objects = ['NOUN', 'ADJ', 'DET', 'ADV', 'PREP', 'TO', 'PRON', 'EOS'];
  for (const s of starters) {
    for (const sb of subjects) {
      for (const v of verbs) {
        const k = `${s}|${sb}|${v}`;
        if (m[k] === undefined) set(k, s === 'BOS' ? 1.25 : 1.45);
      }
    }
  }
  for (const sb of subjects) {
    for (const v of verbs) {
      for (const o of objects) {
        const k = `${sb}|${v}|${o}`;
        if (m[k] === undefined) set(k, 1.4);
      }
    }
  }
  for (const p1 of ['VERB', 'BE', 'AUX']) {
    for (const p2 of ['DET', 'PREP', 'ADV', 'ADJ', 'TO']) {
      for (const p3 of ['NOUN', 'ADJ', 'VERB', 'PRON', 'DET', 'EOS']) {
        const k = `${p1}|${p2}|${p3}`;
        if (m[k] === undefined) {
          const valid =
            (p2 === 'DET' && (p3 === 'NOUN' || p3 === 'ADJ')) ||
            (p2 === 'TO' && (p3 === 'VERB' || p3 === 'DET' || p3 === 'NOUN')) ||
            (p2 === 'PREP' && (p3 === 'DET' || p3 === 'NOUN' || p3 === 'ADJ' || p3 === 'PRON')) ||
            (p2 === 'ADV' && (p3 === 'VERB' || p3 === 'ADJ' || p3 === 'EOS')) ||
            (p2 === 'ADJ' && (p3 === 'NOUN' || p3 === 'EOS' || p3 === 'PREP'));
          if (valid) set(k, 1.35);
        }
      }
    }
  }
  for (const w of ['WH']) {
    for (const a of ['AUX', 'BE']) {
      for (const s of ['PRON', 'DET', 'NOUN', 'ADV']) {
        set(`${w}|${a}|${s}`, 0.95);
        for (const v of ['VERB', 'ADJ', 'PREP', 'DET', 'NOUN']) {
          const k2 = `${a}|${s}|${v}`;
          if (m[k2] === undefined) set(k2, 1.15);
        }
      }
    }
  }
  for (const n1 of ['DET', 'ADJ', 'PREP', 'NOUN']) {
    for (const n2 of ['NOUN', 'ADJ']) {
      for (const n3 of ['PREP', 'CONJ', 'VERB', 'BE', 'AUX', 'EOS', 'NOUN', 'TO']) {
        const k = `${n1}|${n2}|${n3}`;
        if (m[k] === undefined) set(k, 1.5);
      }
    }
  }
  for (const c of ['CONJ', 'PREP']) {
    for (const s of ['PRON', 'DET', 'NOUN', 'ADJ']) {
      for (const t of ['VERB', 'BE', 'NOUN', 'ADJ', 'PREP', 'EOS']) {
        const k = `${c}|${s}|${t}`;
        if (m[k] === undefined) set(k, 1.55);
      }
    }
  }
  for (const a of ['AUX', 'BE', 'ADV']) {
    for (const b of ['PRON', 'DET', 'NOUN', 'ADJ', 'ADV']) {
      for (const c of ['VERB', 'NOUN', 'ADJ', 'PREP', 'CONJ', 'EOS']) {
        const k = `${a}|${b}|${c}`;
        if (m[k] === undefined) set(k, 1.6);
      }
    }
  }
  for (const v of ['VERB', 'NOUN']) {
    for (const p of ['PREP', 'TO', 'CONJ']) {
      for (const x of ['PRON', 'DET', 'NOUN', 'VERB', 'ADJ']) {
        const k = `${v}|${p}|${x}`;
        if (m[k] === undefined) set(k, 1.55);
      }
    }
  }

  // Anomalous / broken English word-order trigrams (HIGH surprisal — overrides generated defaults!)
  const anomalous: Array<[string, number]> = [
    ['AUX|PRON|MUCH', 9.4],
    ['PRON|MUCH|VERB', 9.2],
    ['WH|AUX|MUCH', 8.5],
    ['NOUN|ITS|ADJ', 7.8],
    ['ITS|ADJ|PRON', 9.0],
    ['ADJ|PRON|VERB', 6.4],
    ['PRON|BE|VERB', 8.1],
    ['PREP|PREP|DET', 7.6],
    ['PREP|PREP|NOUN', 7.4],
    ['MUCH|VERB|NOUN', 8.4],
    ['BOS|WH|PRON', 7.9],
    ['WH|PRON|VERB', 7.2],
    ['DET|DET|NOUN', 7.8],
    ['AUX|AUX|PRON', 8.6],
    ['BE|BE|ADJ', 8.4],
    ['PRON|PRON|VERB', 7.5],
    ['BOS|BE|ADV', 6.9],
    ['ADV|VERB|EOS', 3.2],
  ];
  for (const [k, v] of anomalous) set(k, v);
  return m;
})();

// ============================================================================
// 1) 256-bit 1-Bit SimHash (Uint32Array[8]) + SWAR Popcount
// ============================================================================
function fnv1a32(str: string, seedOffset: number): number {
  let h = (0x811c9dc5 ^ seedOffset) >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function popcount32(x: number): number {
  let v = x >>> 0;
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

export function computeSimHash256(text: string): Uint32Array {
  const accum = new Int32Array(256);
  const clean = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim();
  const tokens = clean.split(/\s+/).filter((t) => t.length >= 2);

  const addFeature = (feat: string, weight: number) => {
    for (let lane = 0; lane < 8; lane += 1) {
      const h = fnv1a32(feat, lane * 0x9e3779b1);
      const base = lane * 32;
      for (let bit = 0; bit < 32; bit += 1) {
        if ((h >>> bit) & 1) accum[base + bit] += weight;
        else accum[base + bit] -= weight;
      }
    }
  };

  for (const tok of tokens) {
    addFeature(`w:${tok}`, tok.length >= 4 ? 3 : 1);
    if (tok.length >= 4) {
      for (let i = 0; i <= tok.length - 3; i += 1) {
        addFeature(`g:${tok.slice(i, i + 3)}`, 1);
      }
    }
  }

  const out = new Uint32Array(8);
  for (let lane = 0; lane < 8; lane += 1) {
    let word = 0;
    const base = lane * 32;
    for (let bit = 0; bit < 32; bit += 1) {
      if (accum[base + bit] > 0) word |= 1 << bit;
    }
    out[lane] = word >>> 0;
  }
  return out;
}

export function hammingDistance256(a: Uint32Array, b: Uint32Array): number {
  let dist = 0;
  for (let i = 0; i < 8; i += 1) {
    dist += popcount32(a[i] ^ b[i]);
  }
  return dist;
}

export function simHashCosineEstimate(a: Uint32Array, b: Uint32Array): number {
  const d = hammingDistance256(a, b);
  return Number(Math.cos((Math.PI * d) / 256).toFixed(4));
}

// ============================================================================
// 2) POS-Trigram Perplexity Coherence Engine (H(T) -> P_coh in [0, 1])
// ============================================================================
const WH_SET = new Set(['what', 'when', 'where', 'who', 'whom', 'whose', 'which', 'why', 'how']);
const AUX_DO_MOD = new Set(['do', 'does', 'did', 'can', 'could', 'will', 'would', 'should', 'shall', 'may', 'might', 'must', 'have', 'has', 'had']);
const BE_SET = new Set(['am', 'is', 'are', 'was', 'were']);
const PRON_SET = new Set(['i', 'you', 'we', 'they', 'he', 'she', 'it']);
const DET_SET = new Set(['the', 'a', 'an', 'this', 'that', 'these', 'those', 'my', 'your', 'our', 'their', 'his', 'her']);
const PREP_SET = new Set(['in', 'on', 'at', 'for', 'from', 'of', 'with', 'by', 'after', 'before', 'about', 'into', 'during', 'near']);
const CONJ_SET = new Set(['and', 'or', 'but', 'because', 'since', 'although', 'while', 'when', 'if', 'so']);
const ADV_SET = new Set(['usually', 'always', 'often', 'sometimes', 'rarely', 'never', 'really', 'just', 'also', 'well', 'clearly', 'very', 'too']);
const VERB_COMMON = new Set([
  'like', 'liked', 'love', 'loved', 'hate', 'want', 'wanted', 'need', 'go', 'went', 'sleep', 'slept',
  'wake', 'woke', 'drink', 'drank', 'eat', 'ate', 'work', 'worked', 'study', 'studied', 'play', 'watch',
  'read', 'write', 'wrote', 'speak', 'spoke', 'visit', 'enjoy', 'prefer', 'make', 'made', 'take', 'took',
  'get', 'got', 'give', 'gave', 'help', 'helps', 'manage', 'plan', 'travel', 'use', 'think', 'feel',
  'stay', 'buy', 'bought', 'look', 'looks', 'seem', 'focus', 'live', 'come', 'came',
]);
const ADJ_COMMON = new Set([
  'amazing', 'good', 'great', 'nice', 'bad', 'hard', 'easy', 'fun', 'important', 'interesting', 'boring',
  'tired', 'happy', 'calm', 'quiet', 'busy', 'fresh', 'healthy', 'fast', 'slow', 'big', 'small', 'late', 'early',
]);

function tagWordPos(tok: string): string {
  const w = tok.toLowerCase();
  if (w === 'much' || w === 'many') return 'MUCH';
  if (w === 'its') return 'ITS';
  if (w === 'to') return 'TO';
  if (WH_SET.has(w)) return 'WH';
  if (AUX_DO_MOD.has(w)) return 'AUX';
  if (BE_SET.has(w)) return 'BE';
  if (PRON_SET.has(w)) return 'PRON';
  if (DET_SET.has(w)) return 'DET';
  if (PREP_SET.has(w)) return 'PREP';
  if (CONJ_SET.has(w)) return 'CONJ';
  if (ADV_SET.has(w)) return 'ADV';
  if (ADJ_COMMON.has(w)) return 'ADJ';
  if (VERB_COMMON.has(w)) return 'VERB';
  return 'NOUN';
}

export function computePosTrigramCoherence(
  rawText: string,
  role: 'asker' | 'answerer',
  opts: { isIncomplete: boolean; invalidQuestion: boolean },
  trigramTable: Record<string, number> = DEFAULT_POS_TRIGRAM_SCORES
): {
  entropyBits: number;
  perplexity: number;
  probability: number;
  score: number;
  reason: string | null;
} {
  const lower = String(rawText || '').trim().toLowerCase();
  const tokens = lower
    .split(/[^a-z']+/)
    .map((t) => t.replace(/^'+|'+$/g, ''))
    .filter(Boolean);

  const tags = ['BOS', ...tokens.map(tagWordPos), 'EOS', 'EOS'];
  let surprisalSum = 0;
  let steps = 0;
  let peakSurprisal = 0;
  let reason: string | null = null;

  for (let i = 2; i < tags.length; i += 1) {
    const key = `${tags[i - 2]}|${tags[i - 1]}|${tags[i]}`;
    const s = trigramTable[key] ?? 2.35; // smoothed Kneser-Ney fallback
    surprisalSum += s;
    steps += 1;
    if (s > peakSurprisal) {
      peakSurprisal = s;
      if (key === 'AUX|PRON|MUCH' || key === 'PRON|MUCH|VERB' || key === 'WH|AUX|MUCH') {
        reason = 'misplaced quantifier (e.g. "How much do you like..." instead of "How do you much like...")';
      } else if (key === 'NOUN|ITS|ADJ' || key === 'ITS|ADJ|PRON' || key === 'ADJ|PRON|VERB') {
        reason = 'broken clause boundary and missing pronoun/punctuation';
      } else if (key === 'PRON|BE|VERB') {
        reason = 'mixed "be" helper with a plain verb';
      } else if (key === 'PREP|PREP|DET' || key === 'PREP|PREP|NOUN') {
        reason = 'stacked prepositions';
      }
    }
  }

  const entropyBits = steps > 0 ? surprisalSum / steps : 4.5;
  const perplexity = Math.pow(2, entropyBits);
  // Calibrated logistic curve centered at tau_nat = 3.2 bits
  let probability = 1 / (1 + Math.exp(1.65 * (entropyBits - 3.25)));

  // High-surprisal local spike drops acceptability below 0.45 cleanly
  if (peakSurprisal >= 7.5) {
    probability = Math.min(probability, 0.34);
  }
  // Low lexical diversity mash penalty
  if (tokens.length >= 5) {
    const uniqueRatio = new Set(tokens).size / tokens.length;
    if (uniqueRatio < 0.5) {
      probability = Math.min(probability, 0.35);
      reason = reason || 'highly repetitive word sequence';
    }
  }
  if (role === 'answerer' && opts.isIncomplete) {
    probability = Math.min(probability, 0.32);
    reason = reason || 'incomplete sentence';
  }
  if (role === 'asker' && opts.invalidQuestion) {
    probability = Math.min(probability, 0.35);
    reason = reason || 'not formed as a valid question';
  }

  const clamped = Math.max(0.05, Math.min(0.99, probability));
  return {
    entropyBits: Number(entropyBits.toFixed(3)),
    perplexity: Number(perplexity.toFixed(2)),
    probability: Number(clamped.toFixed(3)),
    score: Math.round(clamped * 100),
    reason,
  };
}

// ============================================================================
// 3) Physical Fluency Equation (F_fluency)
// ============================================================================
export function computePhysicalFluency(params: {
  wpm: number;
  longPauseCount: number;
  wordCount: number;
  pauseCv?: number; // coefficient of variation of pause gaps
}): number {
  const { wpm, longPauseCount, wordCount, pauseCv = 0.25 } = params;
  if (wpm <= 0 || wordCount <= 0) return 0;
  const z = (wpm - 128) / 38;
  const gauss = Math.exp(-0.5 * z * z);
  const pauseFactor = Math.max(0.35, 1 - 0.85 * (longPauseCount / Math.max(1, wordCount)));
  const rhythmFactor = 1 / (1 + 0.35 * Math.max(0, pauseCv));
  return Math.round(Math.max(0, Math.min(1, gauss * pauseFactor * rhythmFactor)) * 100);
}

// ============================================================================
// 4) Algorithmic Phonetic Key + Edit Similarity
// ============================================================================
export function phoneticKeyAlgo(raw: string): string {
  let w = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  if (!w) return '';
  w = w
    .replace(/ph/g, 'f')
    .replace(/gh/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/qu/g, 'kw')
    .replace(/sh|ch/g, 'x')
    .replace(/th/g, '0')
    .replace(/c/g, 'k')
    .replace(/z/g, 's')
    .replace(/v/g, 'f')
    .replace(/q/g, 'k')
    .replace(/oo|ou|ow/g, 'u')
    .replace(/ee|ea/g, 'i')
    .replace(/(.)\1+/g, '$1');

  if (w.length > 2) {
    let out = w[0];
    for (let i = 1; i < w.length; i += 1) {
      const ch = w[i];
      if (!/[aeiouy]/.test(ch) && out[out.length - 1] !== ch) {
        out += ch;
      }
    }
    return out.slice(0, 6);
  }
  return w;
}

export function charEditDist(a: string, b: string): number {
  const s = a.toLowerCase();
  const t = b.toLowerCase();
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;
  const dp = new Array<number>(t.length + 1);
  for (let j = 0; j <= t.length; j += 1) dp[j] = j;
  for (let i = 1; i <= s.length; i += 1) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= t.length; j += 1) {
      const temp = dp[j];
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[t.length];
}

export function charSimRatio(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - charEditDist(a, b) / maxLen;
}

export function classifyPosBitmask(word: string): number {
  const w = word.toLowerCase();
  let mask = 0;
  if (PRON_SET.has(w)) mask |= POS_BIT.PRON;
  if (DET_SET.has(w)) mask |= POS_BIT.DET;
  if (PREP_SET.has(w) || w === 'to') mask |= POS_BIT.PREP;
  if (AUX_DO_MOD.has(w) || BE_SET.has(w)) mask |= POS_BIT.AUX;
  if (ADV_SET.has(w) || (w.length > 4 && w.endsWith('ly'))) mask |= POS_BIT.ADV;
  if (ADJ_COMMON.has(w) || /(ous|ful|less|able|ible|ive|ish|al|ic)$/.test(w)) mask |= POS_BIT.ADJ;
  if (VERB_COMMON.has(w) || /(ize|ise|ify|ate|ed|ing)$/.test(w)) mask |= POS_BIT.VERB;
  if (mask === 0 || /(tion|sion|ment|ness|ity|ship|ence|ance|er|or|ist)$/.test(w)) mask |= POS_BIT.NOUN;
  return mask;
}

// ============================================================================
// 5) Binary VOX1 / VOX2 / VOX3 Knowledge Pack Parser (15k POS + 400+ Trigrams + 500 Topics)
// ============================================================================
const PACK_DOMAINS = [
  'Daily Life',
  'Food & Dining',
  'Travel & Cities',
  'Work & Careers',
  'Education & Exams',
  'Tech & AI',
  'Health & Sports',
  'Nature & Climate',
  'Culture & Media',
  'Society & Future',
];
const PACK_CEFR: Array<'A2' | 'B1' | 'B2' | 'C1'> = ['A2', 'B1', 'B2', 'C1'];

export function parseVoxPack(buffer: ArrayBuffer): ParsedVoxPack {
  const dv = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder('utf-8');

  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (magic !== 'VOX1' && magic !== 'VOX2' && magic !== 'VOX3') {
    throw new Error(`Invalid VOX pack magic: ${magic}`);
  }
  const isV2Plus = magic === 'VOX2' || magic === 'VOX3';
  const isV3 = magic === 'VOX3';
  const version = dv.getUint32(4, true);
  const wordCount = dv.getUint32(8, true);
  const topicCount = dv.getUint32(12, true);
  const posCount = isV2Plus ? dv.getUint32(20, true) : 0;
  let offset = isV2Plus ? 24 : 20;

  const wordsByteLen = dv.getUint32(offset, true);
  offset += 4;
  const wordsText = decoder.decode(bytes.subarray(offset, offset + wordsByteLen));
  offset += wordsByteLen;
  const words = wordsText.split('\n');

  const wordRanks = new Map<string, number>();
  const byBucket = new Map<string, string[]>();
  for (let i = 0; i < wordCount && i < words.length; i += 1) {
    const w = words[i];
    const freq = dv.getUint16(offset + i * 2, true);
    wordRanks.set(w, freq);
    if (w.length >= 2) {
      const bKey = `${w[0]}:${w.length}`;
      const list = byBucket.get(bKey);
      if (list) list.push(w);
      else byBucket.set(bKey, [w]);
    }
  }
  offset += wordCount * 2;

  const posMasks = new Map<string, number>();
  if (isV2Plus && posCount > 0) {
    for (let i = 0; i < posCount && i < words.length; i += 1) {
      posMasks.set(words[i], bytes[offset + i]);
    }
    offset += posCount;
  }

  const topicHashes = new Map<string, Uint32Array>();
  for (let t = 0; t < topicCount; t += 1) {
    const idLen = dv.getUint16(offset, true);
    offset += 2;
    const id = decoder.decode(bytes.subarray(offset, offset + idLen));
    offset += idLen;
    const hash = new Uint32Array(8);
    for (let k = 0; k < 8; k += 1) {
      hash[k] = dv.getUint32(offset + k * 4, true);
    }
    offset += 32;
    topicHashes.set(id, hash);
  }

  const trigramsByteLen = dv.getUint32(offset, true);
  offset += 4;
  const trigramsStr = decoder.decode(bytes.subarray(offset, offset + trigramsByteLen));
  offset += trigramsByteLen;
  const posTrigrams = JSON.parse(trigramsStr) as Record<string, number>;

  let topicMeta: PackTopicMeta[] = [];
  if (isV3 && offset + 4 <= bytes.length) {
    const metaByteLen = dv.getUint32(offset, true);
    offset += 4;
    const metaStr = decoder.decode(bytes.subarray(offset, offset + metaByteLen));
    const rawRows = JSON.parse(metaStr) as Array<[string, string, number, number, number, string[], string]>;
    topicMeta = rawRows.map(([id, title, catIdx, betaX100, cefrIdx, hlrFocus, hint]) => ({
      id,
      title,
      catIdx,
      category: PACK_DOMAINS[catIdx] || 'Daily Life',
      beta: betaX100 / 100,
      cefr: PACK_CEFR[cefrIdx] || 'B1',
      hlrFocus: hlrFocus || [],
      hint: hint || '',
    }));
  }

  return {
    version,
    wordCount,
    posCount,
    wordRanks,
    posMasks,
    byBucket,
    topicHashes,
    topicMeta,
    posTrigrams,
  };
}
