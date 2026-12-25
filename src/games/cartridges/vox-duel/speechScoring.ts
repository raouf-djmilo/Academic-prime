// 100% Local 5-Layer Speech, Topic Anchor & DSP Scoring Engine for VoxDuel (Revision 25A.1)
// Zero Cloudflare AI, zero network latency (<15ms deterministic execution).
import {
  NOUN_TO_VERB_TRAP,
  evaluateQuestionGate,
  evaluateWritingAudit,
  tokenizeWords,
} from './grammarAudit';
import { spellCheckText } from './spellCheck';
import type {
  AcousticAuditResult,
  AcousticMetricsInput,
  AskerAuditResult,
  CrossModalRepair,
  FeedbackItem,
  ProsodyResult,
  SpeechScoringMode,
  SpellingFix,
  TopicCard,
  TopicRelevanceResult,
  WordAlignment,
  WordDiffItem,
} from './types';

/**
 * Collapses adjacent WebKit/iOS SpeechRecognition stutter duplicates
 * (e.g. "What what the type of coffee coffee do you like" -> "What the type of coffee do you like").
 */
export function dedupeSpeechTranscript(raw: string): string {
  const tokens = String(raw || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length <= 1) return tokens.join(' ');

  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9']/g, '');

  // Pass 1: collapse adjacent identical single tokens
  const singleDedup: string[] = [tokens[0]];
  for (let i = 1; i < tokens.length; i += 1) {
    const prev = norm(singleDedup[singleDedup.length - 1]);
    const curr = norm(tokens[i]);
    if (curr && curr === prev) continue;
    singleDedup.push(tokens[i]);
  }

  // Pass 2: collapse repeated adjacent 2-word and 3-word phrases
  const out: string[] = [];
  let idx = 0;
  while (idx < singleDedup.length) {
    let skipped = false;
    for (const span of [3, 2]) {
      if (out.length >= span && idx + span <= singleDedup.length) {
        let same = true;
        for (let k = 0; k < span; k += 1) {
          if (norm(out[out.length - span + k]) !== norm(singleDedup[idx + k])) {
            same = false;
            break;
          }
        }
        if (same) {
          idx += span;
          skipped = true;
          break;
        }
      }
    }
    if (!skipped) {
      out.push(singleDedup[idx]);
      idx += 1;
    }
  }

  return out.join(' ');
}

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from',
  'is', 'are', 'was', 'were', 'am', 'be', 'been', 'being', 'do', 'does', 'did',
  'you', 'your', 'i', 'my', 'me', 'we', 'our', 'they', 'their', 'he', 'she', 'it', 'its',
  'this', 'that', 'these', 'those', 'what', 'when', 'where', 'why', 'how', 'who', 'which',
  'would', 'could', 'should', 'can', 'will', 'shall', 'may', 'might', 'have', 'has', 'had',
  'go', 'get', 'make', 'very', 'most', 'more', 'really', 'just', 'so', 'too',
]);

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function lemmatizeLite(word: string): string {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (w.length <= 3) return w;
  if (w === 'slept' || w === 'asleep' || w === 'sleepy' || w === 'sleeping') return 'sleep';
  if (w === 'woke' || w === 'awake' || w === 'waking') return 'wake';
  if (w === 'bought') return 'buy';
  if (w === 'ate') return 'eat';
  if (w === 'drank') return 'drink';
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
  if (w.endsWith('ing') && w.length > 5) return w.slice(0, -3);
  if (w.endsWith('ers') && w.length > 5) return w.slice(0, -3);
  if (w.endsWith('ed') && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('es') && w.length > 4 && /(ch|sh|x|z|s)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) return w.slice(0, -1);
  return w;
}

export function charLevenshtein(a: string, b: string): number {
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

export function normalizedCharSimilarity(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return clamp(1 - charLevenshtein(a, b) / maxLen, 0, 1);
}

/**
 * Compact Double-Metaphone-inspired phonetic encoder for forgiving natural accents
 * (e.g. "barber"/"barbur", "phone"/"fone", "sleep"/"slep").
 */
export function phoneticKey(raw: string): string {
  let w = raw.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return '';
  w = w
    .replace(/^kn|^gn|^pn|^wr/, (m) => m.slice(1))
    .replace(/^wh/, 'w')
    .replace(/^x/, 's')
    .replace(/ph/g, 'f')
    .replace(/gh/g, '')
    .replace(/ck/g, 'k')
    .replace(/qu/g, 'kw')
    .replace(/sh|ch|zh/g, 'x')
    .replace(/th/g, '0')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/z/g, 's')
    .replace(/v/g, 'f')
    .replace(/q/g, 'k')
    .replace(/y(?![aeiou])/g, 'i')
    .replace(/ou|ow/g, 'u')
    .replace(/ee|ea|ie|ei/g, 'i')
    .replace(/(.)\1+/g, '$1');
  if (w.length > 2) {
    w = w[0] + w.slice(1).replace(/[aeiou]/g, '');
  }
  return w.slice(0, 6);
}

// =====================================================================
// Layer 1: Topic Anchor & Depth Engine (Topic = Primary Reference Axis)
// S_topic = clamp(0.55*min(1, sumW/1.35) + 0.25*I(context>=1) + 0.20*min(1, N_content/5), 0, 1)
// =====================================================================
const TIME_CONTEXT_WORDS = new Set([
  'morning', 'night', 'evening', 'afternoon', 'yesterday', 'today', 'tomorrow',
  'weekend', 'week', 'month', 'year', 'hour', 'minute', 'time', 'last', 'every',
  'usually', 'often', 'always', 'never', 'sometimes', 'early', 'late', 'before', 'after',
]);

export function scoreTopicRelevance(
  rawQuestion: string,
  topic: TopicCard,
  correctedTokens?: string[],
  spellingFixes?: SpellingFix[]
): TopicRelevanceResult {
  const sourceTokens =
    correctedTokens && correctedTokens.length > 0
      ? correctedTokens.map((t) => t.toLowerCase())
      : tokenizeWords(rawQuestion);
  const fixedWordSet = new Set((spellingFixes || []).map((f) => f.fix.toLowerCase()));

  const contentWords = sourceTokens.filter((w) => !STOP_WORDS.has(w) && w.length >= 2);
  const lemmas = contentWords.map(lemmatizeLite);
  const titleWords = tokenizeWords(topic.title).map(lemmatizeLite);

  const coreSet = new Set([...topic.conceptGraph.core, ...titleWords].map(lemmatizeLite));
  const contextSet = new Set(
    [...topic.conceptGraph.actions, ...topic.conceptGraph.objects, ...TIME_CONTEXT_WORDS].map(lemmatizeLite)
  );

  const coreHits = new Set<string>();
  const contextHits = new Set<string>();
  let weightSum = 0;

  for (let i = 0; i < lemmas.length; i += 1) {
    const lem = lemmas[i];
    const raw = contentWords[i];
    const spellPenaltyWeight = fixedWordSet.has(raw) ? 0.85 : 1.0;

    if (coreSet.has(lem)) {
      if (!coreHits.has(lem)) {
        coreHits.add(lem);
        weightSum += 1.0 * spellPenaltyWeight;
      }
      continue;
    }
    if (contextSet.has(lem)) {
      if (!contextHits.has(lem) && !coreHits.has(lem)) {
        contextHits.add(lem);
        weightSum += 0.65 * spellPenaltyWeight;
      }
      continue;
    }
    // Forgive minor typo in core OR context anchors (including 4-letter typos like cofe -> coffee)
    let matchedFuzzy = false;
    if (raw.length >= 4) {
      for (const anchor of coreSet) {
        if (anchor.length >= 4 && normalizedCharSimilarity(lem, anchor) >= 0.66) {
          if (!coreHits.has(anchor)) {
            coreHits.add(anchor);
            weightSum += 0.85;
          }
          matchedFuzzy = true;
          break;
        }
      }
      if (!matchedFuzzy) {
        for (const ctx of contextSet) {
          if (ctx.length >= 5 && normalizedCharSimilarity(lem, ctx) >= 0.78) {
            if (!contextHits.has(ctx) && !coreHits.has(ctx)) {
              contextHits.add(ctx);
              weightSum += 0.65 * 0.85;
            }
            break;
          }
        }
      }
    }
  }

  // Must have at least one anchor or two context hits to count as meaningfully on-topic
  const anchorCoverage = Math.min(1, weightSum / 1.35);
  const hasContext = contextHits.size >= 1 ? 1 : 0;
  const depthRatio = Math.min(1, contentWords.length / 5);

  let rawScore01 = 0.55 * anchorCoverage + 0.25 * hasContext + 0.2 * depthRatio;
  if (coreHits.size === 0 && contextHits.size === 0) {
    rawScore01 = Math.min(0.18, depthRatio * 0.18);
  } else if (coreHits.size === 0 && contextHits.size === 1) {
    rawScore01 = Math.min(0.32, rawScore01 * 0.55);
  }

  const score = Math.round(clamp(rawScore01, 0, 1) * 100);
  return {
    score,
    coreHits: Array.from(coreHits),
    contextHits: Array.from(contextHits),
    contentWordCount: contentWords.length,
    depthRatio: Number(depthRatio.toFixed(2)),
    onTopic: score >= 50,
  };
}

export function computeSmoothTopicFactor(topicScore: number): number {
  const x = clamp(topicScore, 0, 100) / 100;
  return Number((0.25 + 0.75 / (1 + Math.exp(-9 * (x - 0.42)))).toFixed(3));
}

export function computeComplexClauseBonus(text: string): number {
  const lower = String(text || '').toLowerCase();
  const hasClause =
    /\b(because|before|after|instead of|although|even though|while|unless|whenever|whereas)\b/.test(
      lower
    );
  if (!hasClause) return 0;
  const wordCount = tokenizeWords(text).length;
  if (wordCount >= 10) return 5;
  if (wordCount >= 7) return 4;
  return 0;
}

// =====================================================================
// Layer 2: 3-Tier Needleman-Wunsch Word & Phonetic Alignment + Diffs
// =====================================================================
function scoreWordPair(
  expected: string,
  spoken: string
): { status: 'exact' | 'near' | 'miss'; similarity: number } {
  if (expected === spoken) return { status: 'exact', similarity: 1 };
  const sim = normalizedCharSimilarity(expected, spoken);
  const samePhon = phoneticKey(expected) !== '' && phoneticKey(expected) === phoneticKey(spoken);
  if (samePhon || sim >= 0.78) {
    return { status: 'near', similarity: Math.max(sim, 0.8) };
  }
  return { status: 'miss', similarity: sim };
}

export function alignSpokenWords(
  expectedText: string,
  spokenText: string
): {
  alignments: WordAlignment[];
  voiceMatchPct: number;
  wordDiffs: WordDiffItem[];
  extraWords: string[];
  substitutions: number;
  deletions: number;
  insertions: number;
} {
  const exp = tokenizeWords(expectedText);
  const spk = tokenizeWords(spokenText);

  if (exp.length === 0) {
    return {
      alignments: [],
      voiceMatchPct: 0,
      wordDiffs: [],
      extraWords: spk,
      substitutions: 0,
      deletions: 0,
      insertions: spk.length,
    };
  }
  if (spk.length === 0) {
    return {
      alignments: exp.map((w) => ({ expected: w, spoken: null, status: 'miss', similarity: 0 })),
      voiceMatchPct: 0,
      wordDiffs: exp.slice(0, 3).map((w) => ({ wrote: w, said: null, kind: 'miss' })),
      extraWords: [],
      substitutions: 0,
      deletions: exp.length,
      insertions: 0,
    };
  }

  const m = exp.length;
  const n = spk.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;

  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const pair = scoreWordPair(exp[i - 1], spk[j - 1]);
      const subCost = pair.status === 'exact' ? 0 : pair.status === 'near' ? 0.25 : 1;
      dp[i][j] = Math.min(dp[i - 1][j - 1] + subCost, dp[i - 1][j] + 1, dp[i][j - 1] + 0.9);
    }
  }

  const alignments: WordAlignment[] = [];
  const extraWordsRev: string[] = [];
  let substitutions = 0;
  let deletions = 0;
  let insertions = 0;
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const pair = scoreWordPair(exp[i - 1], spk[j - 1]);
      const subCost = pair.status === 'exact' ? 0 : pair.status === 'near' ? 0.25 : 1;
      if (Math.abs(dp[i][j] - (dp[i - 1][j - 1] + subCost)) < 1e-6) {
        if (pair.status === 'miss') substitutions += 1;
        else if (pair.status === 'near') substitutions += 0.25;
        alignments.push({
          expected: exp[i - 1],
          spoken: spk[j - 1],
          status: pair.status,
          similarity: Number(pair.similarity.toFixed(2)),
        });
        i -= 1;
        j -= 1;
        continue;
      }
    }
    if (j > 0 && (i === 0 || Math.abs(dp[i][j] - (dp[i][j - 1] + 0.9)) < 1e-6)) {
      insertions += 1;
      extraWordsRev.push(spk[j - 1]);
      j -= 1;
      continue;
    }
    if (i > 0) {
      deletions += 1;
      alignments.push({ expected: exp[i - 1], spoken: null, status: 'miss', similarity: 0 });
      i -= 1;
    }
  }
  alignments.reverse();
  const extraWords = extraWordsRev.reverse();

  // Merge adjacent missed/swapped spans into readable diffs (e.g., Wrote "is it" · Said "do")
  const wordDiffs: WordDiffItem[] = [];
  let k = 0;
  while (k < alignments.length && wordDiffs.length < 2) {
    if (alignments[k].status !== 'miss') {
      k += 1;
      continue;
    }
    const wroteParts: string[] = [];
    const saidParts: string[] = [];
    while (k < alignments.length && alignments[k].status === 'miss') {
      wroteParts.push(alignments[k].expected);
      if (alignments[k].spoken) saidParts.push(alignments[k].spoken!);
      k += 1;
    }
    const wrote = wroteParts.join(' ');
    const said = saidParts.length > 0 ? saidParts.join(' ') : null;
    wordDiffs.push({ wrote, said, kind: said ? 'swap' : 'miss' });
  }
  if (extraWords.length > 0 && wordDiffs.length < 3) {
    wordDiffs.push({
      wrote: '(extra)',
      said: extraWords.slice(0, 4).join(' '),
      kind: 'extra',
    });
  }

  // Real WER-based match: M_wer = max(0, 1 - (S + D + I) / N_W)
  const werMatch01 = Math.max(0, 1 - (substitutions + deletions + insertions) / exp.length);
  const voiceMatchPct = Math.round(clamp(werMatch01 * 100, 0, 100));
  return {
    alignments,
    voiceMatchPct,
    wordDiffs,
    extraWords,
    substitutions: Number(substitutions.toFixed(2)),
    deletions,
    insertions,
  };
}

/**
 * Checks whether an expected word index has been spoken so far for live Karaoke Highlighting.
 */
export function computeKaraokeHitIndices(expectedText: string, liveTranscript: string): Set<number> {
  const exp = tokenizeWords(expectedText);
  const spk = tokenizeWords(liveTranscript);
  const hits = new Set<number>();
  if (!exp.length || !spk.length) return hits;

  let cursor = 0;
  for (const sw of spk) {
    for (let i = cursor; i < Math.min(exp.length, cursor + 3); i += 1) {
      const pair = scoreWordPair(exp[i], sw);
      if (pair.status === 'exact' || pair.status === 'near') {
        hits.add(i);
        cursor = i + 1;
        break;
      }
    }
  }
  return hits;
}

// =====================================================================
// Layer 3: Lightweight Autocorrelation F0 Pitch Estimator & Prosody
// =====================================================================
export function estimatePitchF0Hz(timeDomain: Float32Array, sampleRate: number): number | null {
  const n = timeDomain.length;
  if (n < 256 || !sampleRate) return null;

  let energy = 0;
  for (let i = 0; i < n; i += 1) energy += timeDomain[i] * timeDomain[i];
  const rms = Math.sqrt(energy / n);
  if (rms < 0.015) return null;

  const minLag = Math.floor(sampleRate / 340); // ~340 Hz max human fundamental
  const maxLag = Math.min(n - 1, Math.floor(sampleRate / 75)); // ~75 Hz min human fundamental
  let bestLag = -1;
  let bestCorr = 0;

  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let corr = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < n - lag; i += 1) {
      const a = timeDomain[i];
      const b = timeDomain[i + lag];
      corr += a * b;
      normA += a * a;
      normB += b * b;
    }
    const denom = Math.sqrt(normA * normB);
    const val = denom > 0 ? corr / denom : 0;
    if (val > bestCorr) {
      bestCorr = val;
      bestLag = lag;
    }
  }

  if (bestLag <= 0 || bestCorr < 0.55) return null;
  const f0 = sampleRate / bestLag;
  return f0 >= 75 && f0 <= 340 ? Number(f0.toFixed(1)) : null;
}

export function analyzeProsody(
  samples: number[],
  questionKind: 'wh' | 'yes_no' | 'subject' | 'invalid'
): ProsodyResult {
  const valid = samples.filter((v) => Number.isFinite(v) && v >= 75 && v <= 340);
  if (valid.length < 4) {
    return {
      score: 72,
      startF0Hz: 0,
      endF0Hz: 0,
      pitchVarianceRatio: 0,
      risingEnding: false,
      label: 'No Pitch',
    };
  }
  const midIdx = Math.floor(valid.length * 0.5);
  const endStart = Math.max(1, Math.floor(valid.length * 0.75));
  const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length);

  const startF0Hz = avg(valid.slice(0, Math.max(1, midIdx)));
  const endF0Hz = avg(valid.slice(endStart));
  const mean = avg(valid);
  const std = Math.sqrt(avg(valid.map((v) => (v - mean) * (v - mean))));
  const varianceRatio = mean > 0 ? std / mean : 0;
  const risingEnding = startF0Hz > 0 && endF0Hz > startF0Hz * 1.06;

  let score = 75;
  let label: ProsodyResult['label'] = 'Natural';
  if (questionKind === 'yes_no' && risingEnding) {
    score = 96;
    label = 'Rising';
  } else if (varianceRatio >= 0.08) {
    score = 90;
    label = 'Natural';
  } else if (varianceRatio < 0.035) {
    score = 62;
    label = 'Flat';
  }

  return {
    score,
    startF0Hz: Math.round(startF0Hz),
    endF0Hz: Math.round(endF0Hz),
    pitchVarianceRatio: Number(varianceRatio.toFixed(3)),
    risingEnding,
    label,
  };
}

// =====================================================================
// Layer 4: Active-Speech WPM & Acoustic Fluency Physics
// Guaranteed numeric WPM whenever speech was recorded (NEVER "--"!)
// =====================================================================
export function computeGaussianPaceScore(wpm: number, mu = 120, sigma = 45): number {
  if (wpm <= 0) return 0;
  const z = (wpm - mu) / sigma;
  return Math.round(clamp(Math.exp(-0.5 * z * z) * 100, 0, 100));
}

export function estimateWordSyllables(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return 0;
  if (clean.length <= 3) return 1;
  const trimmed = clean.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const groups = trimmed.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

export function classifyPaceBand(wpm: number): {
  paceLabel: AcousticAuditResult['paceLabel'];
  paceHint: string;
} {
  if (wpm <= 0) return { paceLabel: 'No Speech', paceHint: 'No audio captured' };
  if (wpm < 90) return { paceLabel: 'Slow', paceHint: 'Try linking words smoothly' };
  if (wpm < 110) return { paceLabel: 'Steady', paceHint: 'Clear and measured' };
  if (wpm <= 155) return { paceLabel: 'Natural & Confident', paceHint: 'Target fluency band' };
  if (wpm <= 170) return { paceLabel: 'Brisk', paceHint: 'Slightly brisk — ease up a little' };
  return { paceLabel: 'Fast', paceHint: 'Slow down slightly' };
}

export function computeAcousticScore(
  metrics: AcousticMetricsInput,
  wordCount: number,
  questionKind: 'wh' | 'yes_no' | 'subject' | 'invalid',
  hasTranscript: boolean
): AcousticAuditResult {
  const durationSec = Math.max(0, metrics.durationSec);
  // Guaranteed active-speech span: never divide by 0 and never drop to 0 when STT captured words!
  const effectiveActiveSec = Math.max(
    1.2,
    metrics.activeSpeechSec > 0.35
      ? metrics.activeSpeechSec
      : metrics.voicedSec > 0.35
      ? metrics.voicedSec
      : durationSec
  );

  const trulySilent =
    !hasTranscript &&
    metrics.voicedSec < 0.3 &&
    metrics.peakRms < 0.008 &&
    metrics.estimatedSyllables < 2;

  if (trulySilent || durationSec < 0.6) {
    return {
      score: 0,
      wpm: 0,
      paceScore: 0,
      fluencyScore: 0,
      voicedRatio: 0,
      clarityScore: 0,
      pausePenalty: 25,
      prosody: {
        score: 0,
        startF0Hz: 0,
        endF0Hz: 0,
        pitchVarianceRatio: 0,
        risingEnding: false,
        label: 'No Pitch',
      },
      paceLabel: 'No Speech',
      paceHint: 'No audio captured',
    };
  }

  const voicedRatio = clamp(
    hasTranscript && metrics.voicedSec < 0.5
      ? 0.72
      : metrics.voicedSec / Math.max(durationSec, 0.1),
    0.15,
    1
  );

  const wpm = Math.round(clamp((Math.max(1, wordCount) / effectiveActiveSec) * 60, 35, 290));
  const paceScore = computeGaussianPaceScore(wpm, 132, 38);

  const clarityScore = hasTranscript && metrics.avgRmsDbfs < -52
    ? 78
    : Math.round(clamp(((metrics.avgRmsDbfs + 56) / 28) * 100, 35, 100));
  const pausePenalty = clamp(metrics.longPauseCount * 6, 0, 22);
  // Fluency ratio derived from active articulation share T_artic / T_active
  const articRatio = clamp(metrics.voicedSec / Math.max(effectiveActiveSec, 0.1), 0.2, 1);
  const fluencyScore = Math.round(
    clamp((0.55 * (1 - metrics.pauseRatio * 0.7) + 0.45 * articRatio) * 100 - pausePenalty * 0.4, 20, 100)
  );
  const prosody = analyzeProsody(metrics.pitchF0Samples, questionKind);

  const score = Math.round(
    clamp(
      0.38 * paceScore + 0.25 * fluencyScore + 0.22 * clarityScore + 0.15 * prosody.score,
      15,
      100
    )
  );

  const { paceLabel, paceHint } = classifyPaceBand(wpm);

  return {
    score,
    wpm,
    paceScore,
    fluencyScore,
    voicedRatio: Number(voicedRatio.toFixed(2)),
    clarityScore,
    pausePenalty,
    prosody,
    paceLabel,
    paceHint,
  };
}

export function computeTimeBonus(writeRemainingSec: number, writeTotalSec = 45): number {
  if (writeTotalSec <= 0 || writeRemainingSec <= 0) return 0;
  return Math.round(clamp((writeRemainingSec / writeTotalSec) * 8, 0, 8));
}

// =====================================================================
// Layer 4.5: Cross-Modal Written-vs-Spoken Repair Detector (Rev 25A.3)
// Recognizes when the player wrote a grammatical slip ("manager")
// but naturally spoke the valid form ("manage")!
// =====================================================================
export function detectCrossModalRepairs(alignments: WordAlignment[]): CrossModalRepair[] {
  const repairs: CrossModalRepair[] = [];
  for (let i = 0; i < alignments.length; i += 1) {
    const a = alignments[i];
    if (!a.spoken || a.status === 'exact') continue;
    const wrote = a.expected.toLowerCase();
    const spoke = a.spoken.toLowerCase();
    if (wrote === spoke) continue;

    if (NOUN_TO_VERB_TRAP[wrote] && NOUN_TO_VERB_TRAP[wrote] === spoke) {
      repairs.push({
        wrote,
        spoke,
        note: `You wrote "${wrote}" (noun) but spoke "${spoke}" (verb) — use "${spoke}" in the verb slot.`,
      });
      continue;
    }
    if ((wrote === 'is' || wrote === 'are') && (spoke === 'do' || spoke === 'did')) {
      repairs.push({
        wrote,
        spoke,
        note: `You wrote "${wrote}" but spoke "${spoke}" — your voice corrected the helper verb.`,
      });
    }
  }
  return repairs.slice(0, 2);
}

// =====================================================================
// Layer 5: Truthful, Prioritized Actionable Feedback Builder
// =====================================================================
function buildFeedbackItems(params: {
  writing: ReturnType<typeof evaluateWritingAudit>;
  topic: TopicRelevanceResult;
  wordDiffs: WordDiffItem[];
  crossModalRepairs: CrossModalRepair[];
  acoustic: AcousticAuditResult;
  gatePassed: boolean;
  gateReason: string | null;
  speechMode: SpeechScoringMode;
}): FeedbackItem[] {
  const {
    writing,
    topic,
    wordDiffs,
    crossModalRepairs,
    acoustic,
    gatePassed,
    gateReason,
    speechMode,
  } = params;
  const items: FeedbackItem[] = [];

  if (!gatePassed && gateReason) {
    items.push({ kind: 'grammar', title: 'Fix Question Format', detail: gateReason });
    return items;
  }

  if (!topic.onTopic) {
    items.push({
      kind: 'topic',
      title: 'Tie Back to the Topic',
      detail: 'Include at least one core keyword and one context detail from the topic card.',
    });
  }

  // Prioritize Cross-Modal Repair when voice caught a real written slip
  if (crossModalRepairs.length > 0) {
    items.push({
      kind: 'repair',
      title: 'Voice Caught a Writing Slip',
      detail: crossModalRepairs[0].note,
    });
  }

  const nonDuplicateIssues =
    writing.spellingFixes.length > 0
      ? writing.grammarIssues.filter((i) => i.code !== 'spelling')
      : writing.grammarIssues;

  if (nonDuplicateIssues.length > 0) {
    const primary =
      nonDuplicateIssues.find((i) => i.code === 'pos_verb_slot') ||
      nonDuplicateIssues.find(
        (i) => i.code === 'aux_overlap' || i.code === 'tense_mismatch' || i.code === 'extra_article'
      ) ||
      nonDuplicateIssues[0];
    const title =
      primary.code === 'pos_verb_slot'
        ? 'Verb Slot Error'
        : primary.code === 'collocation' || primary.code === 'missing_preposition'
        ? 'Natural Phrasing'
        : primary.code === 'tense_mismatch'
        ? 'Tense Check'
        : 'Grammar Fix';
    items.push({
      kind: primary.code === 'collocation' ? 'collocation' : 'grammar',
      title,
      detail: primary.message,
    });
  }

  if (items.length < 2 && speechMode === 'stt_dsp' && wordDiffs.length > 0) {
    const d = wordDiffs[0];
    const diffText =
      d.kind === 'extra' && d.said
        ? `Added extra words: "${d.said}"`
        : d.said
        ? `Wrote "${d.wrote}" · Said "${d.said}"`
        : `Skipped "${d.wrote}" while reading aloud`;
    items.push({
      kind: 'pronunciation',
      title: d.kind === 'extra' ? 'Extra Words Spoken' : 'Read-Aloud Difference',
      detail:
        d.kind === 'extra'
          ? `${diffText}. Read only the exact question you wrote.`
          : `${diffText}. Match your spoken words to what you wrote.`,
    });
  } else if (items.length < 2 && acoustic.paceLabel === 'No Speech') {
    items.push({
      kind: 'pace',
      title: 'No Audio Captured',
      detail: 'Hold closer to your mic and read the full question aloud.',
    });
  } else if (items.length < 2 && (acoustic.paceLabel === 'Fast' || acoustic.paceLabel === 'Slow')) {
    items.push({
      kind: 'pace',
      title: `${acoustic.paceLabel} Pace (${acoustic.wpm} WPM)`,
      detail: `${acoustic.paceHint}. Natural questions land around 110–155 WPM.`,
    });
  }

  // Honesty Cap: NEVER praise "Clean grammar" if ANY error exists!
  const hasAnyError =
    writing.grammarIssues.length > 0 ||
    writing.collocationFixes.length > 0 ||
    writing.spellingFixes.length > 0 ||
    !topic.onTopic;

  if (items.length === 0 && !hasAnyError) {
    const paceCopy =
      acoustic.paceLabel === 'Natural & Confident'
        ? `natural, confident pace (${acoustic.wpm} WPM)`
        : `${acoustic.paceLabel.toLowerCase()} pace (${acoustic.wpm} WPM) — aim for 110–155 WPM`;
    items.push({
      kind: 'praise',
      title: 'Sharp Question & Delivery',
      detail: `Clean grammar, on-topic idea, and ${paceCopy}.`,
    });
  }

  return items.slice(0, 2);
}

export function computeAskerAudit(params: {
  questionText: string;
  topic: TopicCard;
  spokenTranscript: string;
  acousticMetrics: AcousticMetricsInput;
  writeRemainingSec: number;
  writeTotalSec?: number;
}): AskerAuditResult {
  const {
    questionText,
    topic,
    spokenTranscript,
    acousticMetrics,
    writeRemainingSec,
    writeTotalSec = 45,
  } = params;

  const transcriptUsed = dedupeSpeechTranscript(String(spokenTranscript || '').trim());
  const hasTranscript = transcriptUsed.length > 0;
  const speechMode: SpeechScoringMode = hasTranscript ? 'stt_dsp' : 'acoustic_only';

  const priorityTopicWords = [
    ...topic.title.split(/\s+/),
    ...topic.conceptGraph.core,
    ...topic.conceptGraph.actions,
    ...topic.conceptGraph.objects,
  ];

  // Golden Law Pipeline Order:
  // 1) Spell Repair FIRST so typos like "Howe" -> "How" never trigger fake question-gate failures!
  const preSpell = spellCheckText(questionText, priorityTopicWords);
  const repairedQuestion = preSpell.correctedText || questionText;
  // 2) Question Gate on the repaired sentence (with original trailing punctuation preserved)
  const gate = evaluateQuestionGate(repairedQuestion);
  // 3) Full Writing Audit (still penalizes spellingFixes honestly via Honesty Cap)
  const writing = evaluateWritingAudit(questionText, gate, priorityTopicWords);
  // Feed spell-corrected tokens into topic relevance (0.85 weight for corrected hits)
  const topicRes = scoreTopicRelevance(
    questionText,
    topic,
    writing.correctedTokens,
    writing.spellingFixes
  );

  // Align spoken words against correctedText so learner isn't double-penalized for spelling typos
  const speechRefText = writing.correctedText || questionText;
  const expectedWords = tokenizeWords(speechRefText);
  const spokenWordCount = tokenizeWords(transcriptUsed).length;
  const effectiveWordCount = spokenWordCount > 0 ? spokenWordCount : expectedWords.length;

  const acoustic = computeAcousticScore(
    acousticMetrics,
    effectiveWordCount,
    gate.questionKind,
    hasTranscript
  );

  let alignments: WordAlignment[];
  let wordDiffs: WordDiffItem[] = [];
  let extraSpokenWords: string[] = [];
  let crossModalRepairs: CrossModalRepair[] = [];
  let voiceMatchPct: number;

  if (!hasTranscript && acoustic.paceLabel !== 'No Speech') {
    // Honest Acoustic Mode fallback (compares syllable nuclei count vs written syllables)
    const expectedSyllables = Math.max(
      1,
      expectedWords.reduce((sum, w) => sum + estimateWordSyllables(w), 0)
    );
    const ratio =
      acousticMetrics.estimatedSyllables > 0
        ? Math.min(acousticMetrics.estimatedSyllables, expectedSyllables) /
          Math.max(acousticMetrics.estimatedSyllables, expectedSyllables)
        : 0.7;
    voiceMatchPct = Math.round(clamp(ratio * 60 + acoustic.fluencyScore * 0.32, 30, 92));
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
    crossModalRepairs = detectCrossModalRepairs(alignments);
  }

  const speakScore = Math.round(clamp(0.62 * voiceMatchPct + 0.38 * acoustic.score, 0, 100));
  const timeBonus = computeTimeBonus(writeRemainingSec, writeTotalSec);

  let overallScore: number;
  if (!gate.passed) {
    overallScore = Math.round(clamp(writing.score * 0.25, 0, 22));
  } else {
    const topicFactor = computeSmoothTopicFactor(topicRes.score);
    const depthBonus =
      writing.score > 70 && topicRes.score >= 45
        ? computeComplexClauseBonus(speechRefText)
        : 0;
    const rawBlend = 0.48 * writing.score + 0.4 * speakScore + 0.12 * topicRes.score;
    overallScore = Math.round(
      clamp(rawBlend * topicFactor + (topicRes.score >= 45 ? timeBonus : 0) + depthBonus, 0, 100)
    );
    // Keep overall score honest when writing has real errors
    if (writing.score <= 70) {
      overallScore = Math.min(overallScore, Math.round(writing.score + 16));
    }
  }

  const feedbackItems = buildFeedbackItems({
    writing,
    topic: topicRes,
    wordDiffs,
    crossModalRepairs,
    acoustic,
    gatePassed: gate.passed,
    gateReason: gate.reason,
    speechMode,
  });

  return {
    overallScore,
    topic: topicRes,
    gate,
    writing,
    voiceMatchPct,
    alignments,
    wordDiffs,
    extraSpokenWords,
    crossModalRepairs,
    acoustic,
    speechMode,
    timeBonus: gate.passed && topicRes.onTopic ? timeBonus : 0,
    transcriptUsed,
    feedbackItems,
    tip: feedbackItems[0]?.detail || 'Ready for the next round.',
  };
}
