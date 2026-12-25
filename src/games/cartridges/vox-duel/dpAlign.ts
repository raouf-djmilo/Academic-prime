// Enhanced 5-Transition DP Speech Alignment & Bidirectional Canonicalizer (Phase B.3)
// Zero DOM imports — runs identically in Web Worker, main thread, and Node tests.
// Supports:
//  - Contraction / Number / Homophone canonicalization
//  - 1-to-2 split (e.g. "liked" <-> "like it", "weekend" <-> "week end", "it's" <-> "it is")
//  - 2-to-1 merge (e.g. "in to" <-> "into", "can not" <-> "cannot")
//  - Typo-aware speech credit (eliminates Double Jeopardy when spelling was wrong but spoken right)
//  - iOS WebKit overlap stutter deduplication
import { charSimRatio, phoneticKeyAlgo } from './worker/nextGenMath';

const NUMBER_WORDS: Record<string, string> = {
  '0': 'zero', '1': 'one', '2': 'two', '3': 'three', '4': 'four',
  '5': 'five', '6': 'six', '7': 'seven', '8': 'eight', '9': 'nine',
  '10': 'ten', '11': 'eleven', '12': 'twelve', '13': 'thirteen',
  '14': 'fourteen', '15': 'fifteen', '16': 'sixteen', '17': 'seventeen',
  '18': 'eighteen', '19': 'nineteen', '20': 'twenty', '30': 'thirty',
  '40': 'forty', '50': 'fifty', '60': 'sixty', '70': 'seventy',
  '80': 'eighty', '90': 'ninety', '100': 'hundred',
};

const CONTRACTION_EXPANSIONS: Record<string, string[]> = {
  "it's": ['it', 'is'],
  "that's": ['that', 'is'],
  "what's": ['what', 'is'],
  "who's": ['who', 'is'],
  "where's": ['where', 'is'],
  "there's": ['there', 'is'],
  "he's": ['he', 'is'],
  "she's": ['she', 'is'],
  "i'm": ['i', 'am'],
  "you're": ['you', 'are'],
  "we're": ['we', 'are'],
  "they're": ['they', 'are'],
  "don't": ['do', 'not'],
  "doesn't": ['does', 'not'],
  "didn't": ['did', 'not'],
  "isn't": ['is', 'not'],
  "aren't": ['are', 'not'],
  "wasn't": ['was', 'not'],
  "weren't": ['were', 'not'],
  "can't": ['can', 'not'],
  cannot: ['can', 'not'],
  "won't": ['will', 'not'],
  "wouldn't": ['would', 'not'],
  "shouldn't": ['should', 'not'],
  "couldn't": ['could', 'not'],
  "haven't": ['have', 'not'],
  "hasn't": ['has', 'not'],
  "i've": ['i', 'have'],
  "i'll": ['i', 'will'],
  "you'll": ['you', 'will'],
  "we'll": ['we', 'will'],
  "i'd": ['i', 'would'],
  "you'd": ['you', 'would'],
  "let's": ['let', 'us'],
};

// Homophones mapped to one canonical phonetic group id
const HOMOPHONE_GROUP: Record<string, string> = {
  to: 'hom_to', too: 'hom_to', two: 'hom_to',
  there: 'hom_there', their: 'hom_there',
  for: 'hom_for', four: 'hom_for',
  write: 'hom_write', right: 'hom_write',
  here: 'hom_here', hear: 'hom_here',
  know: 'hom_know', no: 'hom_know',
  buy: 'hom_buy', by: 'hom_buy', bye: 'hom_buy',
  sea: 'hom_sea', see: 'hom_sea',
  meet: 'hom_meet', meat: 'hom_meet',
  wear: 'hom_wear', where: 'hom_wear',
  weather: 'hom_weather', whether: 'hom_weather',
  hour: 'hom_hour', our: 'hom_hour',
  one: 'hom_one', won: 'hom_one',
  be: 'hom_be', bee: 'hom_be',
};

// Known ASR 1-to-2 split equivalences (lowercase single -> acceptable joined/split pair)
const KNOWN_SPLITS: Record<string, string[]> = {
  liked: ['likeit', 'likeed'],
  loved: ['loveit'],
  weekend: ['weekend'],
  something: ['something'],
  everyone: ['everyone'],
  everything: ['everything'],
  someone: ['someone'],
  anywhere: ['anywhere'],
  everyday: ['everyday'],
  breakfast: ['breakfast'],
  afternoon: ['afternoon'],
  cannot: ['cannot'],
  into: ['into'],
  onto: ['onto'],
  alot: ['alot'],
  maybe: ['maybe'],
  sometimes: ['sometimes'],
  outside: ['outside'],
  inside: ['inside'],
  online: ['online'],
  workout: ['workout'],
  airport: ['airport'],
  homework: ['homework'],
  bedroom: ['bedroom'],
  without: ['without'],
  another: ['another'],
  already: ['already'],
  today: ['today'],
  tonight: ['tonight'],
  tomorrow: ['tomorrow'],
  goodbye: ['goodbye'],
};

function cleanTokenRaw(tok: string): string {
  return String(tok || '')
    .toLowerCase()
    .replace(/[^a-z0-9']/g, '')
    .replace(/^'+|'+$/g, '');
}

/**
 * Bidirectional canonical tokenization: expands contractions & 0..100 numbers cleanly.
 */
export function canonicalizeTokens(rawText: string): string[] {
  const parts = String(rawText || '')
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .split(/[\s,.;:!?()[\]{}"]+/)
    .map(cleanTokenRaw)
    .filter(Boolean);

  const out: string[] = [];
  for (const tok of parts) {
    if (NUMBER_WORDS[tok]) {
      out.push(NUMBER_WORDS[tok]);
      continue;
    }
    const exp = CONTRACTION_EXPANSIONS[tok];
    if (exp) {
      for (const e of exp) out.push(e);
      continue;
    }
    const stripped = tok.replace(/'/g, '');
    if (stripped) out.push(stripped);
  }
  return out;
}

/**
 * Remove Safari/WebKit interimResults overlap stutters:
 *   "How do you how do you manage" -> "How do you manage"
 *   "I really | I really enjoy coffee" -> "I really enjoy coffee"
 */
export function dedupeOverlapStutter(rawTranscript: string): string {
  const cleaned = String(rawTranscript || '')
    .replace(/[|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  const words = cleaned.split(' ');
  if (words.length < 4) return cleaned;

  const norm = words.map((w) => w.toLowerCase().replace(/[^a-z0-9']/g, ''));
  const result: string[] = [];
  const resNorm: string[] = [];

  for (let i = 0; i < words.length; i += 1) {
    // Look ahead for repeated n-gram prefix of length 2..6 already emitted at tail
    let skipped = false;
    const maxN = Math.min(6, resNorm.length, words.length - i);
    for (let n = maxN; n >= 2; n -= 1) {
      let match = true;
      for (let k = 0; k < n; k += 1) {
        if (resNorm[resNorm.length - n + k] !== norm[i + k]) {
          match = false;
          break;
        }
      }
      if (match) {
        i += n - 1;
        skipped = true;
        break;
      }
    }
    if (!skipped) {
      result.push(words[i]);
      resNorm.push(norm[i]);
    }
  }
  return result.join(' ');
}

function tokenPairCost(a: string, b: string): number {
  if (a === b) return 0;
  const ha = HOMOPHONE_GROUP[a];
  const hb = HOMOPHONE_GROUP[b];
  if (ha && hb && ha === hb) return 0;

  const pa = phoneticKeyAlgo(a);
  const pb = phoneticKeyAlgo(b);
  if (pa && pb && pa === pb) return 0.2;

  const sim = charSimRatio(a, b);
  if (sim >= 0.8) return 0.2;
  if (sim >= 0.65 && pa && pb && (pa.startsWith(pb.slice(0, 2)) || pb.startsWith(pa.slice(0, 2)))) {
    return 0.35;
  }
  return 1.0;
}

function splitMergeCost(single: string, p1: string, p2: string): number {
  const joined = `${p1}${p2}`;
  if (joined === single) return 0;
  // Classic iOS ASR split: "liked" -> "like it" / "loved" -> "love it"
  const known = KNOWN_SPLITS[single];
  if (known && known.includes(joined)) return 0.1;
  if (single.endsWith('ed') && p2 === 'it' && charSimRatio(single.slice(0, -1), p1) >= 0.78) {
    return 0.12;
  }
  if (single.endsWith('ed') && p2 === 'to' && charSimRatio(single.slice(0, -2), p1) >= 0.8) {
    return 0.15;
  }
  const sim = charSimRatio(single, joined);
  if (sim >= 0.86) return 0.15;
  const pSingle = phoneticKeyAlgo(single);
  const pJoined = phoneticKeyAlgo(joined);
  if (pSingle && pJoined && pSingle === pJoined) return 0.18;
  return 99; // disallowed
}

export interface DpAlignResult {
  voiceMatchPct: number;
  wer: number;
  extraWords: string[];
  missedWords: string[];
  typoCreditedWords: string[];
  alignments: Array<{ expected: string; spoken: string; status: 'exact' | 'near' | 'miss' }>;
}

/**
 * 5-Transition DP alignment with Typo-Aware Speech Credit.
 * Each expected slot can match either `rawExpectedTokens[i]` OR `repairedTokens[i]`
 * so pronouncing a misspelled word correctly ("enghaf" -> "enough") earns 100% speech credit!
 */
export function alignSpeechDp(params: {
  rawWrittenText: string;
  repairedText: string;
  spokenText: string;
}): DpAlignResult {
  const dedupedSpoken = dedupeOverlapStutter(params.spokenText);
  const expRepaired = canonicalizeTokens(params.repairedText);
  const expRaw = canonicalizeTokens(params.rawWrittenText);
  const spk = canonicalizeTokens(dedupedSpoken);

  const m = expRepaired.length;
  const n = spk.length;
  if (m === 0 || n === 0) {
    return {
      voiceMatchPct: 0,
      wer: m > 0 ? 1 : 0,
      extraWords: spk,
      missedWords: expRepaired,
      typoCreditedWords: [],
      alignments: expRepaired.map((e) => ({ expected: e, spoken: '', status: 'miss' as const })),
    };
  }

  // Optional alternate spelling at slot i (raw vs repaired) for zero Double Jeopardy
  const altFor = (i: number): string[] => {
    const out = [expRepaired[i]];
    if (expRaw[i] && expRaw[i] !== expRepaired[i]) out.push(expRaw[i]);
    return out;
  };

  const INF = 1e9;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(INF));
  const bt: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  // bt codes: 1=sub/match, 2=del, 3=ins, 4=split(1->2), 5=merge(2->1)
  dp[0][0] = 0;
  for (let i = 1; i <= m; i += 1) {
    dp[i][0] = i;
    bt[i][0] = 2;
  }
  for (let j = 1; j <= n; j += 1) {
    dp[0][j] = j * 0.85;
    bt[0][j] = 3;
  }

  for (let i = 1; i <= m; i += 1) {
    const cands = altFor(i - 1);
    for (let j = 1; j <= n; j += 1) {
      // 1) match / phonetic-sub
      let bestSub = INF;
      for (const c of cands) {
        const sc = tokenPairCost(c, spk[j - 1]);
        if (sc < bestSub) bestSub = sc;
      }
      let best = dp[i - 1][j - 1] + bestSub;
      let op = 1;

      // 2) delete expected word
      const delCost = dp[i - 1][j] + 1.0;
      if (delCost < best) {
        best = delCost;
        op = 2;
      }

      // 3) insert extra spoken word
      const insCost = dp[i][j - 1] + 0.85;
      if (insCost < best) {
        best = insCost;
        op = 3;
      }

      // 4) 1-to-2 split (single expected <-> two spoken words)
      if (j >= 2) {
        let bestSplit = 99;
        for (const c of cands) {
          const sc = splitMergeCost(c, spk[j - 2], spk[j - 1]);
          if (sc < bestSplit) bestSplit = sc;
        }
        if (bestSplit < 10) {
          const spCost = dp[i - 1][j - 2] + bestSplit;
          if (spCost < best) {
            best = spCost;
            op = 4;
          }
        }
      }

      // 5) 2-to-1 merge (two expected <-> single spoken word)
      if (i >= 2) {
        const mgCostVal = splitMergeCost(spk[j - 1], expRepaired[i - 2], expRepaired[i - 1]);
        if (mgCostVal < 10) {
          const mgCost = dp[i - 2][j - 1] + mgCostVal;
          if (mgCost < best) {
            best = mgCost;
            op = 5;
          }
        }
      }

      dp[i][j] = best;
      bt[i][j] = op;
    }
  }

  // Backtrack true optimal path
  const extraWords: string[] = [];
  const missedWords: string[] = [];
  const typoCreditedWords: string[] = [];
  const alignments: Array<{ expected: string; spoken: string; status: 'exact' | 'near' | 'miss' }> = [];

  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    const op = bt[i][j];
    if (op === 1 && i > 0 && j > 0) {
      const repTok = expRepaired[i - 1];
      const rawTok = expRaw[i - 1];
      const spkTok = spk[j - 1];
      const costRep = tokenPairCost(repTok, spkTok);
      const costRaw = rawTok ? tokenPairCost(rawTok, spkTok) : 1;
      const bestCost = Math.min(costRep, costRaw);
      if (rawTok && rawTok !== repTok && costRep <= 0.2 && charSimRatio(rawTok, spkTok) < charSimRatio(repTok, spkTok)) {
        typoCreditedWords.push(repTok);
      }
      const status = bestCost === 0 ? 'exact' : bestCost <= 0.35 ? 'near' : 'miss';
      alignments.unshift({ expected: repTok, spoken: spkTok, status });
      if (status === 'miss') missedWords.unshift(repTok);
      i -= 1;
      j -= 1;
    } else if (op === 4 && i > 0 && j >= 2) {
      alignments.unshift({
        expected: expRepaired[i - 1],
        spoken: `${spk[j - 2]} ${spk[j - 1]}`,
        status: 'exact',
      });
      i -= 1;
      j -= 2;
    } else if (op === 5 && i >= 2 && j > 0) {
      alignments.unshift({
        expected: `${expRepaired[i - 2]} ${expRepaired[i - 1]}`,
        spoken: spk[j - 1],
        status: 'exact',
      });
      i -= 2;
      j -= 1;
    } else if (op === 2 && i > 0) {
      alignments.unshift({ expected: expRepaired[i - 1], spoken: '', status: 'miss' });
      missedWords.unshift(expRepaired[i - 1]);
      i -= 1;
    } else {
      extraWords.unshift(spk[j - 1]);
      j -= 1;
    }
  }

  const wer = dp[m][n] / m;
  const voiceMatchPct = Math.round(Math.max(0, Math.min(1, 1 - wer)) * 100);
  return {
    voiceMatchPct,
    wer: Number(wer.toFixed(4)),
    extraWords,
    missedWords,
    typoCreditedWords,
    alignments,
  };
}
