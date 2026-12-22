// Deterministic 4-Criteria IELTS Writing Grader & Trap Analytics (Revision 14).
// - Zero runtime AI, pure TypeScript aligned with official TA/TR, CC, LR, GRA descriptors
// - Reuses generalized Bigram phonotactics from listeningGrader.ts (blocks gibberish!)
// - Returns token-tagged inline segments for safe post-submit Writing Autopsy
// - Records criteria weaknesses into meta_json.writingTraps with Beta(1,3) smoothing

import { isPlausibleEnglishWord } from './listeningGrader';
import type { WritingClinicPack, WritingTrapType } from '../data/writingPacks';

export interface WeakWordHit {
  word: string;
  upgrades: string[];
}

export interface InlineSegment {
  text: string;
  kind: 'plain' | 'connector' | 'lexis' | 'weak' | 'mechanic';
  tip?: string;
}

export interface WritingGradeReport {
  readyToScore: boolean;
  guardMessage: string | null;
  wordCount: number;
  minWords: number;
  sentenceCount: number;
  uniqueRatio: number;
  overallBand: number | null;
  criteria: {
    ta: number;
    cc: number;
    lr: number;
    gra: number;
  } | null;
  connectorsFound: string[];
  lexisFound: string[];
  keywordsFound: string[];
  missingKeywords: string[];
  weakHits: WeakWordHit[];
  mechanicIssues: string[];
  segments: InlineSegment[];
  topTips: string[];
  weakestTrap: WritingTrapType | null;
}

export interface WritingTrapStat {
  attempts: number;
  misses: number;
}

export type WritingTrapsMap = Partial<Record<WritingTrapType, WritingTrapStat>>;

export interface WeakestWritingTrapSummary {
  trapType: WritingTrapType;
  label: string;
  attempts: number;
  misses: number;
  smoothedRisk: number;
  recommendedUnitId: string;
}

export const WRITING_TRAP_LABELS: Record<WritingTrapType, string> = {
  overview_missing: 'Overview / Thesis clarity',
  low_cohesion: 'Cohesion & linkers (CC)',
  weak_lexis: 'Band 7+ vocabulary (LR)',
  basic_grammar: 'Sentence range & accuracy',
  data_omission: 'Key Task 1 data figures',
};

export const WRITING_TRAP_PREFERRED_UNITS: Record<WritingTrapType, string> = {
  overview_missing: 'unit-1',
  low_cohesion: 'unit-4',
  weak_lexis: 'unit-2',
  basic_grammar: 'unit-8',
  data_omission: 'unit-10',
};

const ACADEMIC_CONNECTORS = [
  'overall',
  'whereas',
  'while',
  'however',
  'consequently',
  'furthermore',
  'nevertheless',
  'nonetheless',
  'subsequently',
  'in contrast',
  'meanwhile',
  'therefore',
  'although',
  'initially',
  'finally',
  'moreover',
  'for instance',
  'as a result',
];

const SUBORDINATORS = ['although', 'whereas', 'while', 'which', 'because', 'despite', 'once', 'when', 'unless', 'since'];

const WEAK_WORDS_MAP: Record<string, string[]> = {
  very: ['markedly', 'considerably', 'sharply'],
  good: ['beneficial', 'effective', 'advantageous'],
  bad: ['adverse', 'detrimental', 'harmful'],
  big: ['substantial', 'significant', 'considerable'],
  things: ['factors', 'aspects', 'elements'],
  get: ['obtain', 'achieve', 'gain'],
  nice: ['appealing', 'effective', 'constructive'],
  make: ['create', 'generate', 'produce'],
  stuff: ['materials', 'resources', 'items'],
  lots: ['numerous', 'substantial', 'widespread'],
};

function roundHalfBand(val: number): number {
  const clamped = Math.max(4.0, Math.min(8.5, val));
  return Math.round(clamped * 2) / 2;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasPhrase(text: string, phrase: string): boolean {
  const re = new RegExp(`\\b${escapeRegExp(phrase)}\\b`, 'i');
  return re.test(text);
}

function isGibberishDraft(words: string[]): boolean {
  const alphaWords = words.map((w) => w.replace(/[^A-Za-z]/g, '')).filter((w) => w.length >= 3);
  if (alphaWords.length === 0) return true;
  let plausible = 0;
  for (const w of alphaWords) {
    if (isPlausibleEnglishWord(w)) plausible += 1;
  }
  return plausible / alphaWords.length < 0.72;
}

function findMechanicSpans(text: string): { issues: string[]; flaggedTokens: Set<string> } {
  const issues: string[] = [];
  const flaggedTokens = new Set<string>();

  // Duplicate adjacent words (e.g. "the the")
  for (const m of text.matchAll(/\b([A-Za-z]+)\s+\1\b/gi)) {
    issues.push(`Repeated word: "${m[1]} ${m[1]}"`);
    flaggedTokens.add(m[1].toLowerCase());
  }
  // Standalone lowercase "i"
  if (/(^|\s)i(\s|$|[.,!?])/.test(text)) {
    issues.push('Capitalize standalone pronoun "I".');
    flaggedTokens.add('i');
  }
  // Basic "a + vowel" slip (exclude u-consonant sounds like university/uniform/unit/urban/user/one)
  for (const m of text.matchAll(/\b(a)\s+([aeiou][a-z]{2,})\b/gi)) {
    const next = m[2].toLowerCase();
    if (!/^(uni|use|eu|one)/.test(next)) {
      issues.push(`Use "an" before "${m[2]}" (not "a ${m[2]}").`);
      flaggedTokens.add(m[2].toLowerCase());
    }
  }
  // Missing capital on first sentence char
  const trimmed = text.trim();
  if (trimmed && /^[a-z]/.test(trimmed)) {
    issues.push('Start your opening sentence with a capital letter.');
  }
  // Missing ending punctuation
  if (trimmed && !/[.!?]$/.test(trimmed)) {
    issues.push('End your final sentence with a period.');
  }

  return { issues, flaggedTokens };
}

function buildInlineSegments(
  text: string,
  targetLexis: string[],
  flaggedTokens: Set<string>
): InlineSegment[] {
  if (!text) return [];
  const lowerLexis = new Set(targetLexis.map((t) => t.toLowerCase()));
  const multiPhrases = [
    ...ACADEMIC_CONNECTORS.filter((c) => c.includes(' ')),
    ...targetLexis.filter((l) => l.includes(' ')),
  ].sort((a, b) => b.length - a.length);

  // Split preserving whitespace and punctuation
  const phraseRegex = multiPhrases.length
    ? new RegExp(`(${multiPhrases.map(escapeRegExp).join('|')})`, 'gi')
    : null;

  const chunks = phraseRegex ? text.split(phraseRegex) : [text];
  const segments: InlineSegment[] = [];

  for (const chunk of chunks) {
    if (!chunk) continue;
    const chunkLow = chunk.toLowerCase();
    if (ACADEMIC_CONNECTORS.includes(chunkLow)) {
      segments.push({ text: chunk, kind: 'connector', tip: 'Academic linker (CC)' });
      continue;
    }
    if (lowerLexis.has(chunkLow)) {
      segments.push({ text: chunk, kind: 'lexis', tip: 'Target Band 7+ phrase (LR)' });
      continue;
    }
    const tokens = chunk.split(/(\b[A-Za-z']+\b)/);
    for (const tok of tokens) {
      if (!tok) continue;
      const low = tok.toLowerCase();
      if (!/^[a-z']+$/i.test(tok)) {
        segments.push({ text: tok, kind: 'plain' });
      } else if (flaggedTokens.has(low)) {
        segments.push({ text: tok, kind: 'mechanic', tip: 'Grammar / mechanics slip (GRA)' });
      } else if (WEAK_WORDS_MAP[low]) {
        segments.push({
          text: tok,
          kind: 'weak',
          tip: `Try: ${WEAK_WORDS_MAP[low].join(' / ')}`,
        });
      } else if (ACADEMIC_CONNECTORS.includes(low)) {
        segments.push({ text: tok, kind: 'connector', tip: 'Academic linker (CC)' });
      } else if (lowerLexis.has(low)) {
        segments.push({ text: tok, kind: 'lexis', tip: 'Target Band 7+ lexis (LR)' });
      } else {
        segments.push({ text: tok, kind: 'plain' });
      }
    }
  }
  return segments;
}

export function gradeWritingDraft(
  draft: string,
  pack: WritingClinicPack,
  examMode = false
): WritingGradeReport {
  const minWords = examMode ? pack.step3_write.examMinWords : pack.step3_write.defaultMinWords;
  const trimmed = draft.trim();
  const words = trimmed ? trimmed.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const lowerWords = words.map((w) => w.toLowerCase().replace(/[^a-z0-9]/g, '')).filter(Boolean);
  const uniqueRatio = lowerWords.length ? new Set(lowerWords).size / lowerWords.length : 0;
  const sentences = trimmed
    ? trimmed
        .split(/[.!?]+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 3)
    : [];
  const sentenceCount = sentences.length;

  const keywordsFound = pack.step3_write.requiredKeywords.filter((kw) =>
    trimmed.toLowerCase().includes(kw.toLowerCase())
  );
  const missingKeywords = pack.step3_write.requiredKeywords.filter(
    (kw) => !trimmed.toLowerCase().includes(kw.toLowerCase())
  );
  const connectorsFound = ACADEMIC_CONNECTORS.filter((c) => hasPhrase(trimmed, c));
  const lexisFound = pack.step3_write.targetLexis.filter((l) => hasPhrase(trimmed, l));

  // Incomplete / Anti-Gibberish Guard: never score noise or tiny fragments!
  if (wordCount < minWords) {
    const need = minWords - wordCount;
    return {
      readyToScore: false,
      guardMessage: `Need ${need} more ${need === 1 ? 'word' : 'words'} to score`,
      wordCount,
      minWords,
      sentenceCount,
      uniqueRatio,
      overallBand: null,
      criteria: null,
      connectorsFound,
      lexisFound,
      keywordsFound,
      missingKeywords,
      weakHits: [],
      mechanicIssues: [],
      segments: [{ text: draft, kind: 'plain' }],
      topTips: [],
      weakestTrap: null,
    };
  }
  if (sentenceCount < 2 || uniqueRatio < 0.35 || isGibberishDraft(words)) {
    return {
      readyToScore: false,
      guardMessage: 'Write at least 2 real sentences to score',
      wordCount,
      minWords,
      sentenceCount,
      uniqueRatio,
      overallBand: null,
      criteria: null,
      connectorsFound,
      lexisFound,
      keywordsFound,
      missingKeywords,
      weakHits: [],
      mechanicIssues: [],
      segments: [{ text: draft, kind: 'plain' }],
      topTips: [],
      weakestTrap: null,
    };
  }

  // 1) TA / TR Score
  const kwRatio = keywordsFound.length / Math.max(1, pack.step3_write.requiredKeywords.length);
  const hasOverviewOrThesis =
    pack.taskType === 'task1'
      ? hasPhrase(trimmed, 'overall') || hasPhrase(trimmed, 'in general')
      : sentenceCount >= 2;
  let ta = 5.0 + kwRatio * 2.0 + (hasOverviewOrThesis ? 0.5 : -0.5);
  if (sentenceCount >= 3) ta += 0.5;
  if (wordCount >= minWords * 1.15) ta += 0.5;
  if (pack.taskType === 'task1' && missingKeywords.length >= 2) ta -= 0.5;
  ta = roundHalfBand(ta);

  // 2) CC Score (distinct linkers, varied openers, penalize And/But/So sentence starts)
  const badStarts = sentences.filter((s) => /^(and|but|so)\b/i.test(s)).length;
  const openerWords = new Set(sentences.map((s) => (s.split(/\s+/)[0] || '').toLowerCase()));
  let cc = 4.5 + Math.min(2.5, connectorsFound.length * 0.75);
  if (openerWords.size >= Math.min(3, sentenceCount)) cc += 0.5;
  if (sentenceCount >= 3) cc += 0.5;
  cc -= badStarts * 0.5;
  cc = roundHalfBand(cc);

  // 3) LR Score (Type-Token Ratio, targetLexis hits, weak Band 5 word hits)
  const weakHits: WeakWordHit[] = [];
  for (const [w, upgrades] of Object.entries(WEAK_WORDS_MAP)) {
    if (hasPhrase(trimmed, w)) {
      weakHits.push({ word: w, upgrades });
    }
  }
  let lr = 4.5 + Math.min(2.5, lexisFound.length * 0.65);
  if (uniqueRatio >= 0.68) lr += 1.0;
  else if (uniqueRatio >= 0.56) lr += 0.5;
  lr -= Math.min(1.5, weakHits.length * 0.4);
  lr = roundHalfBand(lr);

  // 4) GRA Score (sentence-length variance + subordinators + mechanics)
  const sentLengths = sentences.map((s) => s.split(/\s+/).filter(Boolean).length);
  const avgLen = sentLengths.reduce((a, b) => a + b, 0) / Math.max(1, sentLengths.length);
  const variance =
    sentLengths.reduce((sum, l) => sum + (l - avgLen) ** 2, 0) / Math.max(1, sentLengths.length);
  const subHits = SUBORDINATORS.filter((sub) => hasPhrase(trimmed, sub)).length;
  const { issues: mechanicIssues, flaggedTokens } = findMechanicSpans(trimmed);
  let gra = 5.0 + Math.min(1.5, subHits * 0.5);
  if (variance >= 14) gra += 1.0;
  else if (variance >= 5) gra += 0.5;
  if (avgLen >= 12) gra += 0.5;
  gra -= Math.min(2.0, mechanicIssues.length * 0.5);
  gra = roundHalfBand(gra);

  const overallBand = roundHalfBand((ta + cc + lr + gra) / 4);

  // Determine weakest criteria -> max 2 dynamic tips + trap tag
  const ranked: { key: 'ta' | 'cc' | 'lr' | 'gra'; score: number; trap: WritingTrapType; tip: string }[] = [
    {
      key: 'ta' as const,
      score: ta,
      trap: (pack.taskType === 'task1' && missingKeywords.length > 0
        ? 'data_omission'
        : 'overview_missing') as WritingTrapType,
      tip:
        pack.taskType === 'task1' && missingKeywords.length > 0
          ? `Include key figure(s): ${missingKeywords.slice(0, 3).join(', ')}.`
          : 'Open with a clear "Overall," summary before citing details.',
    },
    {
      key: 'cc' as const,
      score: cc,
      trap: 'low_cohesion' as WritingTrapType,
      tip: 'Link ideas with varied cohesive words (whereas, consequently, furthermore).',
    },
    {
      key: 'lr' as const,
      score: lr,
      trap: 'weak_lexis' as WritingTrapType,
      tip:
        weakHits.length > 0
          ? `Upgrade "${weakHits[0].word}" to ${weakHits[0].upgrades.slice(0, 2).join(' or ')}.`
          : 'Weave in 2+ more target academic phrases from the chip bar.',
    },
    {
      key: 'gra' as const,
      score: gra,
      trap: 'basic_grammar' as WritingTrapType,
      tip:
        mechanicIssues.length > 0
          ? mechanicIssues[0]
          : 'Mix short and complex sentences using although, while, or which.',
    },
  ].sort((a, b) => a.score - b.score);

  const topTips = ranked.filter((r) => r.score < 7.5).slice(0, 2).map((r) => r.tip);
  const weakestTrap = ranked[0].score < 6.5 ? ranked[0].trap : null;
  const segments = buildInlineSegments(draft, pack.step3_write.targetLexis, flaggedTokens);

  return {
    readyToScore: true,
    guardMessage: null,
    wordCount,
    minWords,
    sentenceCount,
    uniqueRatio,
    overallBand,
    criteria: { ta, cc, lr, gra },
    connectorsFound,
    lexisFound,
    keywordsFound,
    missingKeywords,
    weakHits,
    mechanicIssues,
    segments,
    topTips,
    weakestTrap,
  };
}

export function readWritingTraps(meta?: Record<string, unknown>): WritingTrapsMap {
  if (!meta || typeof meta !== 'object') return {};
  const raw = meta.writingTraps;
  if (!raw || typeof raw !== 'object') return {};
  return raw as WritingTrapsMap;
}

export function recordWritingTrapInMeta(
  meta: Record<string, unknown> | undefined,
  trapType: WritingTrapType,
  isCorrect: boolean
): Record<string, unknown> {
  const baseMeta = meta && typeof meta === 'object' ? meta : {};
  const currentMap = readWritingTraps(baseMeta);
  const prev = currentMap[trapType] || { attempts: 0, misses: 0 };
  return {
    ...baseMeta,
    writingTraps: {
      ...currentMap,
      [trapType]: {
        attempts: Math.max(0, Number(prev.attempts || 0)) + 1,
        misses: Math.max(0, Number(prev.misses || 0)) + (isCorrect ? 0 : 1),
      },
    },
  };
}

/** Beta(1, 3) smoothed risk: (misses + 1) / (attempts + 4). */
export function getWeakestWritingTrap(
  meta?: Record<string, unknown>
): WeakestWritingTrapSummary | null {
  const map = readWritingTraps(meta);
  let best: WeakestWritingTrapSummary | null = null;
  (Object.keys(WRITING_TRAP_LABELS) as WritingTrapType[]).forEach((trapType) => {
    const stat = map[trapType];
    if (!stat) return;
    const attempts = Math.max(0, Number(stat.attempts || 0));
    const misses = Math.max(0, Number(stat.misses || 0));
    if (attempts < 2 || misses < 1) return;
    const smoothedRisk = (misses + 1) / (attempts + 4);
    const candidate: WeakestWritingTrapSummary = {
      trapType,
      label: WRITING_TRAP_LABELS[trapType],
      attempts,
      misses,
      smoothedRisk,
      recommendedUnitId: WRITING_TRAP_PREFERRED_UNITS[trapType],
    };
    if (
      !best ||
      candidate.smoothedRisk > best.smoothedRisk ||
      (candidate.smoothedRisk === best.smoothedRisk && candidate.misses > best.misses)
    ) {
      best = candidate;
    }
  });
  return best;
}
