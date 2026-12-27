// Typed Client Mirror of 5-Tier Progressive Challenge Matrix (Revision 33)
// Exact parity with tgcloud/lib/challengeMatrix.js (5 tiers x 4 challenges = 20).

export type LadderMode = 'relaxed' | 'standard' | 'pro';
export type ChallengeTier = 1 | 2 | 3 | 4 | 5;
export type ChallengeVerifier = 'js' | 'gemini' | 'hybrid' | 'score';

export interface ChallengeSpec {
  id: string;
  tier: ChallengeTier;
  title: string;
  badge: string;
  coinMultiplier: number;
  verifier: ChallengeVerifier;
  askerRule: string;
  answererRule: string;
  geminiPromptRule: string;
}

export interface ChallengeTierMeta {
  tier: ChallengeTier;
  name: string;
  cefr: string;
  coinMultiplier: number;
}

export const TIER_META: Record<ChallengeTier, ChallengeTierMeta> = {
  1: { tier: 1, name: 'Warm-Up', cefr: 'A2', coinMultiplier: 1.0 },
  2: { tier: 2, name: 'Time Shift', cefr: 'A2+', coinMultiplier: 1.15 },
  3: { tier: 3, name: 'Smart Vocab', cefr: 'B1', coinMultiplier: 1.3 },
  4: { tier: 4, name: 'Deep Think', cefr: 'B1+', coinMultiplier: 1.45 },
  5: { tier: 5, name: 'Final Boss', cefr: 'B2', coinMultiplier: 1.75 },
};

export const CHALLENGE_MATRIX: ChallengeSpec[] = [
  // Tier 1: Warm-Up (x1.00)
  {
    id: 'open_wh',
    tier: 1,
    title: 'Open Start',
    badge: 'Wh- Question',
    coinMultiplier: 1.0,
    verifier: 'js',
    askerRule: 'Start with What, Why, How, Where, or When (no Yes/No).',
    answererRule: 'Answer directly with at least 6 words.',
    geminiPromptRule: '',
  },
  {
    id: 'personal_angle',
    tier: 1,
    title: 'Personal Angle',
    badge: 'Use I / My',
    coinMultiplier: 1.0,
    verifier: 'js',
    askerRule: 'Ask about personal opinion using you / your.',
    answererRule: 'Include a personal angle using I, my, or for me.',
    geminiPromptRule: '',
  },
  {
    id: 'everyday_habit',
    tier: 1,
    title: 'Everyday Habit',
    badge: 'Frequency',
    coinMultiplier: 1.0,
    verifier: 'js',
    askerRule: 'Use a frequency word (usually, often, always, every day).',
    answererRule: 'Describe your habit using always, usually, often, or sometimes.',
    geminiPromptRule: '',
  },
  {
    id: 'clean_classic',
    tier: 1,
    title: 'Clean Classic',
    badge: '75%+ Accuracy',
    coinMultiplier: 1.0,
    verifier: 'score',
    askerRule: 'No extra constraint — aim for >= 75% writing & speaking.',
    answererRule: 'No extra constraint — aim for >= 75% writing & speaking.',
    geminiPromptRule: '',
  },

  // Tier 2: Time Shift (x1.15)
  {
    id: 'past_memory',
    tier: 2,
    title: 'Past Memory',
    badge: 'Past Tense',
    coinMultiplier: 1.15,
    verifier: 'gemini',
    askerRule: 'Ask strictly in Past Simple (did / was / were / last time).',
    answererRule: 'Reply strictly in Past Simple about a real past moment.',
    geminiPromptRule: 'Must use Past Simple tense accurately.',
  },
  {
    id: 'future_plan',
    tier: 2,
    title: 'Future Plan',
    badge: 'Future Tense',
    coinMultiplier: 1.15,
    verifier: 'gemini',
    askerRule: 'Ask strictly about the future (will / going to / next).',
    answererRule: 'Reply strictly using future tense (will / going to).',
    geminiPromptRule: 'Must use Future tense (will or going to) accurately.',
  },
  {
    id: 'give_reason',
    tier: 2,
    title: 'Give a Reason',
    badge: 'Use Because',
    coinMultiplier: 1.15,
    verifier: 'js',
    askerRule: 'Ask a "Why" question or include "because / reason".',
    answererRule: 'Explain clearly using because, since, or so that.',
    geminiPromptRule: '',
  },
  {
    id: 'add_example',
    tier: 2,
    title: 'Add an Example',
    badge: 'For Example',
    coinMultiplier: 1.15,
    verifier: 'js',
    askerRule: 'Mention "example", "such as", or "like" in your question.',
    answererRule: 'Support your answer with "for example", "such as", or "like".',
    geminiPromptRule: '',
  },

  // Tier 3: Smart Vocab (x1.30)
  {
    id: 'taboo_single',
    tier: 3,
    title: 'Taboo Word',
    badge: 'Avoid Word',
    coinMultiplier: 1.3,
    verifier: 'js',
    askerRule: 'Ask about the idea WITHOUT using the forbidden word.',
    answererRule: 'Answer clearly WITHOUT using the forbidden word.',
    geminiPromptRule: '',
  },
  {
    id: 'power_word',
    tier: 3,
    title: 'Power Word',
    badge: 'Target Word',
    coinMultiplier: 1.3,
    verifier: 'js',
    askerRule: 'Include the target power word naturally in your question.',
    answererRule: 'Include the target power word naturally in your answer.',
    geminiPromptRule: '',
  },
  {
    id: 'compare_two',
    tier: 3,
    title: 'Compare Two',
    badge: 'Compare',
    coinMultiplier: 1.3,
    verifier: 'gemini',
    askerRule: 'Compare two choices (better than, prefer...to, more...than).',
    answererRule: 'Compare two options clearly and pick your side.',
    geminiPromptRule: 'Must meaningfully compare two options or viewpoints.',
  },
  {
    id: 'advice_mode',
    tier: 3,
    title: 'Advice Mode',
    badge: 'Should / Better',
    coinMultiplier: 1.3,
    verifier: 'js',
    askerRule: 'Ask for advice using should, shouldn\'t, or ought to.',
    answererRule: 'Give practical advice using should, shouldn\'t, or better to.',
    geminiPromptRule: '',
  },

  // Tier 4: Deep Think (x1.45)
  {
    id: 'hypothetical_if',
    tier: 4,
    title: 'What If?',
    badge: 'Would / If',
    coinMultiplier: 1.45,
    verifier: 'gemini',
    askerRule: 'Ask an imaginary scenario using "If you could / Would you".',
    answererRule: 'Answer the hypothetical scenario using "would / could".',
    geminiPromptRule: 'Must use a hypothetical/second-conditional (would/could + if) structure.',
  },
  {
    id: 'two_sides',
    tier: 4,
    title: 'Two Sides',
    badge: 'Contrast',
    coinMultiplier: 1.45,
    verifier: 'js',
    askerRule: 'Show contrast using although, however, even though, or while.',
    answererRule: 'Balance two sides using although, however, even though, or but.',
    geminiPromptRule: '',
  },
  {
    id: 'cause_effect',
    tier: 4,
    title: 'Cause & Effect',
    badge: 'Impact',
    coinMultiplier: 1.45,
    verifier: 'gemini',
    askerRule: 'Ask how one factor leads to, affects, or causes another.',
    answererRule: 'Connect cause and result (leads to, makes people, as a result).',
    geminiPromptRule: 'Must explain a clear cause-and-effect relationship.',
  },
  {
    id: 'taboo_double',
    tier: 4,
    title: 'Double Taboo',
    badge: 'Avoid 2 Words',
    coinMultiplier: 1.45,
    verifier: 'js',
    askerRule: 'Ask about the idea WITHOUT using either forbidden word.',
    answererRule: 'Answer clearly WITHOUT using either forbidden word.',
    geminiPromptRule: '',
  },

  // Tier 5: Final Boss (x1.75)
  {
    id: 'boss_past_taboo',
    tier: 5,
    title: 'Boss: Past + Taboo',
    badge: 'Past & No Taboo',
    coinMultiplier: 1.75,
    verifier: 'hybrid',
    askerRule: 'Ask in Past Simple AND avoid the first taboo word.',
    answererRule: 'Reply in Past Simple AND avoid the first taboo word.',
    geminiPromptRule: 'Must use Past Simple tense accurately.',
  },
  {
    id: 'boss_future_power',
    tier: 5,
    title: 'Boss: Future + Power',
    badge: 'Future & Target',
    coinMultiplier: 1.75,
    verifier: 'hybrid',
    askerRule: 'Ask in Future tense AND include the target power word.',
    answererRule: 'Reply in Future tense AND include the target power word.',
    geminiPromptRule: 'Must use Future tense (will or going to) accurately.',
  },
  {
    id: 'boss_if_reason',
    tier: 5,
    title: 'Boss: What If + Why',
    badge: 'Would & Because',
    coinMultiplier: 1.75,
    verifier: 'hybrid',
    askerRule: 'Use hypothetical (if/would) AND ask Why / for a reason.',
    answererRule: 'Answer with would/could AND give a reason using because.',
    geminiPromptRule: 'Must use hypothetical conditional (if/would) structure accurately.',
  },
  {
    id: 'boss_precision_sprint',
    tier: 5,
    title: 'Boss: Precision Sprint',
    badge: '80%+ & Steady',
    coinMultiplier: 1.75,
    verifier: 'score',
    askerRule: 'Hit >= 80% writing & speaking at 100-165 WPM.',
    answererRule: 'Hit >= 80% writing & speaking at 100-165 WPM.',
    geminiPromptRule: '',
  },
];

const BY_ID = new Map<string, ChallengeSpec>(CHALLENGE_MATRIX.map((c) => [c.id, c]));

export function getChallengeById(id: string | null | undefined): ChallengeSpec | null {
  if (!id) return null;
  return BY_ID.get(String(id)) || null;
}

export function getTierCurveForRounds(totalRounds = 2, ladderMode: LadderMode = 'standard'): ChallengeTier[] {
  const n = Math.max(1, Math.min(8, Math.floor(Number(totalRounds || 2))));
  let curve: ChallengeTier[];
  if (n === 1) curve = [1];
  else if (n === 2) curve = [1, 3];
  else if (n === 3) curve = [1, 2, 4];
  else if (n === 4) curve = [1, 2, 3, 5];
  else if (n === 5) curve = [1, 2, 3, 4, 5];
  else curve = [1, 2, 3, 4, 5, ...(new Array<ChallengeTier>(n - 5).fill(5))];

  if (ladderMode === 'relaxed') {
    return curve.map((t, i) => {
      if (n === 4 && i === 3) return 3;
      if (n >= 5 && i >= 2) return 3;
      return Math.min(3, t) as ChallengeTier;
    });
  }
  if (ladderMode === 'pro') {
    return curve.map((t) => {
      const next = t === 1 ? 2 : n <= 2 && t === 3 ? 4 : n === 3 && t === 4 ? 5 : n === 4 && t === 3 ? 4 : t + (t < 5 && n <= 3 ? 1 : 0);
      return Math.min(5, Math.max(2, next)) as ChallengeTier;
    });
  }
  return curve;
}

function mulberry32(seed: number): () => number {
  let s = (Number(seed) >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pickChallengeSchedule(params: {
  seed: number;
  totalRounds: number;
  ladderMode?: LadderMode;
  excludeChallengeIds?: string[];
}): Array<{ challenge: ChallengeSpec; tier: ChallengeTier }> {
  const mode: LadderMode =
    params.ladderMode === 'relaxed' || params.ladderMode === 'pro' ? params.ladderMode : 'standard';
  const tiers = getTierCurveForRounds(params.totalRounds, mode);
  const rng = mulberry32((params.seed ^ 0x4348414c) >>> 0);
  const recentSet = new Set(params.excludeChallengeIds || []);
  const usedInMatch = new Set<string>();

  return tiers.map((tierNum) => {
    const tierPool = CHALLENGE_MATRIX.filter((c) => c.tier === tierNum && !usedInMatch.has(c.id));
    const freshPool = tierPool.filter((c) => !recentSet.has(c.id));
    const pool =
      freshPool.length > 0
        ? freshPool
        : tierPool.length > 0
        ? tierPool
        : CHALLENGE_MATRIX.filter((c) => c.tier === tierNum);
    const chosen = pool[Math.floor(rng() * pool.length)] || CHALLENGE_MATRIX[0];
    usedInMatch.add(chosen.id);
    return { challenge: chosen, tier: tierNum };
  });
}
