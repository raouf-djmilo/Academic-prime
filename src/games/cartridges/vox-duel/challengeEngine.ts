// 0-Token Hybrid Challenge Evaluator & Anti-Repeat Persistence (Revision 33)
// Evaluates JS-verifiable constraints live while typing (Taboo, Power Word, Open Start, Connectors)
// and tracks recent challenge/topic IDs so every match & Ghost Duel feels fresh.
import { tokenizeWords } from './textUtils';
import type { ChallengeSpec } from './challengeMatrix';
import type { TopicCard } from './types';

export type LocalChallengeStatus = 'pass' | 'fail' | 'neutral' | 'pending_ai';

export interface LocalChallengeEvaluation {
  status: LocalChallengeStatus;
  passed: boolean;
  label: string;
  detail: string;
  tabooHit?: string;
  powerHit?: string;
  requiredWords: string[];
  forbiddenWords: string[];
}

const RECENT_CHALLENGES_KEY = 'vox_recent_challenges_v33';
const RECENT_TOPICS_KEY = 'vox_recent_topics_v33';

export function readRecentIds(kind: 'challenges' | 'topics'): string[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(kind === 'challenges' ? RECENT_CHALLENGES_KEY : RECENT_TOPICS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function pushRecentId(kind: 'challenges' | 'topics', id: string): void {
  if (!id || typeof window === 'undefined' || !window.localStorage) return;
  try {
    const cap = kind === 'challenges' ? 8 : 12;
    const key = kind === 'challenges' ? RECENT_CHALLENGES_KEY : RECENT_TOPICS_KEY;
    const prev = readRecentIds(kind).filter((x) => x !== id);
    prev.unshift(id);
    window.localStorage.setItem(key, JSON.stringify(prev.slice(0, cap)));
  } catch {
    // ignore storage quota restrictions
  }
}

/**
 * Case-insensitive word-boundary token matcher with common English inflections:
 * matches exact token + standard verb/noun/adj inflections (-s, -es, -ed, -d, -ing, -er, -est,
 * y -> ies/ied, trailing-e drop -> -ing/-ed/-er, CVC doubled final consonant -> -ed/-ing).
 */
export function containsTokenOrStem(tokens: string[], target: string): boolean {
  const cleanTarget = String(target || '').toLowerCase().trim();
  if (!cleanTarget) return false;
  if (tokens.includes(cleanTarget)) return true;
  if (cleanTarget.length < 4) return false;

  const variants = new Set<string>([
    `${cleanTarget}s`,
    `${cleanTarget}es`,
    `${cleanTarget}ed`,
    `${cleanTarget}d`,
    `${cleanTarget}ing`,
    `${cleanTarget}er`,
    `${cleanTarget}est`,
  ]);
  if (cleanTarget.endsWith('y') && !/[aeiou]y$/.test(cleanTarget)) {
    const stem = cleanTarget.slice(0, -1);
    variants.add(`${stem}ies`);
    variants.add(`${stem}ied`);
    variants.add(`${stem}ier`);
    variants.add(`${stem}iest`);
  }
  if (cleanTarget.endsWith('e')) {
    const stem = cleanTarget.slice(0, -1);
    variants.add(`${stem}ing`);
    variants.add(`${stem}ed`);
    variants.add(`${stem}er`);
    variants.add(`${stem}est`);
  }
  if (/[aeiou][bcdfghklmnprstz]$/.test(cleanTarget)) {
    const last = cleanTarget[cleanTarget.length - 1];
    variants.add(`${cleanTarget}${last}ed`);
    variants.add(`${cleanTarget}${last}ing`);
    variants.add(`${cleanTarget}${last}er`);
  }
  return tokens.some((t) => variants.has(t));
}

/**
 * Normalizes obfuscated leetspeak/symbol-split taboo evasions ("h0me", "tr1p", "f*iend", "h.o.m.e").
 */
export function extractNormalizedTabooTokens(rawText: string): string[] {
  let collapsed = String(rawText || '')
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'");
  for (let i = 0; i < 6; i += 1) {
    const next = collapsed.replace(/([a-z0-9@$])[.*_\-]+([a-z0-9@$])/g, '$1$2');
    if (next === collapsed) break;
    collapsed = next;
  }
  const spaced = collapsed
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/@/g, 'a')
    .replace(/\$/g, 's')
    .replace(/[^a-z'\s]/g, ' ')
    .replace(/'/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return spaced ? spaced.split(' ').filter(Boolean) : [];
}

function containsTabooWord(rawText: string, tokens: string[], tabooWord: string): boolean {
  if (containsTokenOrStem(tokens, tabooWord)) return true;
  const normTokens = extractNormalizedTabooTokens(rawText);
  if (containsTokenOrStem(normTokens, tabooWord)) return true;
  // Also catch single-char asterisk replacement (e.g. "f*iend" -> "f?iend" vs "friend")
  const cleanTarget = String(tabooWord || '').toLowerCase().trim();
  if (cleanTarget.length >= 4) {
    const rawParts = String(rawText || '').toLowerCase().split(/\s+/);
    for (const part of rawParts) {
      const bare = part.replace(/[^a-z*]/g, '');
      if (bare.includes('*') && bare.length === cleanTarget.length) {
        let match = true;
        for (let i = 0; i < bare.length; i += 1) {
          if (bare[i] !== '*' && bare[i] !== cleanTarget[i]) {
            match = false;
            break;
          }
        }
        if (match) return true;
      }
    }
  }
  return false;
}

export function textContainsWordOrStem(text: string, target: string): boolean {
  return containsTokenOrStem(tokenizeWords(text), target);
}

export function resolveChallengeDisplayWords(
  challenge: ChallengeSpec,
  topic: TopicCard
): { forbiddenWords: string[]; requiredWords: string[] } {
  const taboo = (topic.tabooWords || []).map((w) => w.toLowerCase()).filter(Boolean);
  const powerCandidate =
    topic.powerWord?.toLowerCase().trim() ||
    topic.helperWords?.[0]?.toLowerCase().trim() ||
    topic.targetWords?.[0]?.toLowerCase().trim() ||
    '';
  const firstTaboo = taboo[0] ? [taboo[0]] : ['good'];
  const firstTarget = powerCandidate ? [powerCandidate] : topic.isCustomIdea ? [] : ['experience'];

  if (challenge.id === 'taboo_single' || challenge.id === 'boss_past_taboo') {
    return { forbiddenWords: firstTaboo, requiredWords: [] };
  }
  if (challenge.id === 'taboo_double') {
    return {
      forbiddenWords: taboo.slice(0, 2).length ? taboo.slice(0, 2) : ['good', 'very'],
      requiredWords: [],
    };
  }
  if (challenge.id === 'power_word' || challenge.id === 'boss_future_power') {
    return { forbiddenWords: [], requiredWords: firstTarget };
  }
  return { forbiddenWords: [], requiredWords: [] };
}

export function formatResolvedChallengeWords(challenge: ChallengeSpec, topic: TopicCard): string {
  const { forbiddenWords, requiredWords } = resolveChallengeDisplayWords(challenge, topic);
  if (requiredWords.length > 0) {
    return `must include "${requiredWords.join('", "')}"`;
  }
  if (forbiddenWords.length > 0) {
    return `must avoid "${forbiddenWords.join('", "')}"`;
  }
  return '';
}

export function evaluateLocalChallenge(params: {
  challenge: ChallengeSpec;
  role: 'asker' | 'answerer';
  text: string;
  topic: TopicCard;
}): LocalChallengeEvaluation {
  const { challenge, role, text, topic } = params;
  const trimmed = String(text || '').trim();
  const lower = trimmed.toLowerCase();
  const tokens = tokenizeWords(trimmed);
  const { forbiddenWords, requiredWords } = resolveChallengeDisplayWords(challenge, topic);
  const hasTyped = tokens.length >= 1;

  // Empty state before typing starts
  if (!hasTyped) {
    if (forbiddenWords.length > 0) {
      return {
        status: 'neutral',
        passed: false,
        label: `Avoid: ${forbiddenWords.join(', ')}`,
        detail: role === 'asker' ? challenge.askerRule : challenge.answererRule,
        requiredWords,
        forbiddenWords,
      };
    }
    if (requiredWords.length > 0) {
      return {
        status: 'neutral',
        passed: false,
        label: `Use: ${requiredWords.join(', ')}`,
        detail: role === 'asker' ? challenge.askerRule : challenge.answererRule,
        requiredWords,
        forbiddenWords,
      };
    }
    return {
      status: challenge.verifier === 'gemini' ? 'pending_ai' : 'neutral',
      passed: challenge.verifier === 'score',
      label: challenge.badge,
      detail: role === 'asker' ? challenge.askerRule : challenge.answererRule,
      requiredWords,
      forbiddenWords,
    };
  }

  switch (challenge.id) {
    case 'open_wh': {
      if (role === 'answerer') {
        const ok = tokens.length >= 6;
        return {
          status: ok ? 'pass' : 'fail',
          passed: ok,
          label: ok ? '6+ words ready' : `${tokens.length}/6 words`,
          detail: challenge.answererRule,
          requiredWords,
          forbiddenWords,
        };
      }
      const ok = /^(what|why|how|where|when|which|who)\b/i.test(trimmed);
      return {
        status: ok ? 'pass' : 'fail',
        passed: ok,
        label: ok ? 'Open Wh- ready' : 'Start with What/Why/How',
        detail: challenge.askerRule,
        requiredWords,
        forbiddenWords,
      };
    }

    case 'personal_angle': {
      const ok =
        role === 'asker'
          ? /\b(you|your|yourself)\b/i.test(lower)
          : /\b(i|my|me|mine|myself)\b/i.test(lower);
      return {
        status: ok ? 'pass' : 'fail',
        passed: ok,
        label: ok ? 'Personal angle ready' : role === 'asker' ? 'Add "you / your"' : 'Add "I / my"',
        detail: role === 'asker' ? challenge.askerRule : challenge.answererRule,
        requiredWords,
        forbiddenWords,
      };
    }

    case 'everyday_habit': {
      const ok = /\b(always|usually|often|sometimes|never|rarely|every day|daily|weekly|normally)\b/i.test(lower);
      return {
        status: ok ? 'pass' : 'fail',
        passed: ok,
        label: ok ? 'Frequency word found' : 'Add usually / often / every day',
        detail: role === 'asker' ? challenge.askerRule : challenge.answererRule,
        requiredWords,
        forbiddenWords,
      };
    }

    case 'give_reason': {
      const ok =
        role === 'asker'
          ? /\b(why|because|reason|since)\b/i.test(lower)
          : /\b(because|since|so that|reason|therefore|as)\b/i.test(lower);
      return {
        status: ok ? 'pass' : 'fail',
        passed: ok,
        label: ok ? 'Reason cue found' : role === 'asker' ? 'Include "why" or "reason"' : 'Add because / since',
        detail: role === 'asker' ? challenge.askerRule : challenge.answererRule,
        requiredWords,
        forbiddenWords,
      };
    }

    case 'add_example': {
      const ok = /\b(for example|such as|example|for instance|like)\b/i.test(lower);
      return {
        status: ok ? 'pass' : 'fail',
        passed: ok,
        label: ok ? 'Example cue found' : 'Add "for example" or "like"',
        detail: role === 'asker' ? challenge.askerRule : challenge.answererRule,
        requiredWords,
        forbiddenWords,
      };
    }

    case 'advice_mode': {
      const ok = /\b(should|shouldn't|shouldnt|ought to|better to|recommend|advise)\b/i.test(lower);
      return {
        status: ok ? 'pass' : 'fail',
        passed: ok,
        label: ok ? 'Advice form ready' : 'Add should / better to',
        detail: role === 'asker' ? challenge.askerRule : challenge.answererRule,
        requiredWords,
        forbiddenWords,
      };
    }

    case 'two_sides': {
      const ok = /\b(although|however|even though|though|while|whereas|on the other hand|but)\b/i.test(lower);
      return {
        status: ok ? 'pass' : 'fail',
        passed: ok,
        label: ok ? 'Contrast word ready' : 'Add although / however',
        detail: role === 'asker' ? challenge.askerRule : challenge.answererRule,
        requiredWords,
        forbiddenWords,
      };
    }

    case 'taboo_single':
    case 'taboo_double': {
      const hit = forbiddenWords.find((w) => containsTabooWord(trimmed, tokens, w));
      if (hit) {
        return {
          status: 'fail',
          passed: false,
          label: `Avoided word used: "${hit}"`,
          detail: `Remove "${hit}" before confirming.`,
          tabooHit: hit,
          requiredWords,
          forbiddenWords,
        };
      }
      return {
        status: 'pass',
        passed: true,
        label: `Clean — avoiding "${forbiddenWords.join('", "')}"`,
        detail: role === 'asker' ? challenge.askerRule : challenge.answererRule,
        requiredWords,
        forbiddenWords,
      };
    }

    case 'power_word': {
      if (requiredWords.length === 0) {
        return {
          status: 'pass',
          passed: true,
          label: 'Custom idea — no locked word',
          detail: role === 'asker' ? challenge.askerRule : challenge.answererRule,
          requiredWords,
          forbiddenWords,
        };
      }
      const hit = requiredWords.find((w) => containsTokenOrStem(tokens, w));
      return {
        status: hit ? 'pass' : 'fail',
        passed: Boolean(hit),
        label: hit ? `Power word "${hit}" used` : `Use "${requiredWords[0]}"`,
        detail: role === 'asker' ? challenge.askerRule : challenge.answererRule,
        powerHit: hit,
        requiredWords,
        forbiddenWords,
      };
    }

    case 'boss_past_taboo': {
      const hit = forbiddenWords.find((w) => containsTabooWord(trimmed, tokens, w));
      if (hit) {
        return {
          status: 'fail',
          passed: false,
          label: `Taboo hit: "${hit}"`,
          detail: `Use Past Simple and remove "${hit}".`,
          tabooHit: hit,
          requiredWords,
          forbiddenWords,
        };
      }
      return {
        status: 'pending_ai',
        passed: true,
        label: 'Taboo clean · Past checked on submit',
        detail: role === 'asker' ? challenge.askerRule : challenge.answererRule,
        requiredWords,
        forbiddenWords,
      };
    }

    case 'boss_future_power': {
      if (requiredWords.length === 0) {
        return {
          status: 'pending_ai',
          passed: true,
          label: 'Future checked on submit',
          detail: role === 'asker' ? challenge.askerRule : challenge.answererRule,
          requiredWords,
          forbiddenWords,
        };
      }
      const hit = requiredWords.find((w) => containsTokenOrStem(tokens, w));
      return {
        status: hit ? 'pending_ai' : 'fail',
        passed: Boolean(hit),
        label: hit ? `"${hit}" ready · Future checked on submit` : `Add "${requiredWords[0]}" + Future`,
        detail: role === 'asker' ? challenge.askerRule : challenge.answererRule,
        powerHit: hit,
        requiredWords,
        forbiddenWords,
      };
    }

    case 'boss_if_reason': {
      const hasReason =
        role === 'asker'
          ? /\b(why|reason|because)\b/i.test(lower)
          : /\b(because|since|so that|reason)\b/i.test(lower);
      return {
        status: hasReason ? 'pending_ai' : 'fail',
        passed: hasReason,
        label: hasReason ? 'Reason ready · If/Would checked on submit' : role === 'asker' ? 'Add "why" + if/would' : 'Add "because" + would',
        detail: role === 'asker' ? challenge.askerRule : challenge.answererRule,
        requiredWords,
        forbiddenWords,
      };
    }

    case 'clean_classic':
    case 'boss_precision_sprint':
      return {
        status: 'neutral',
        passed: true,
        label: challenge.badge,
        detail: role === 'asker' ? challenge.askerRule : challenge.answererRule,
        requiredWords,
        forbiddenWords,
      };

    default:
      return {
        status: 'pending_ai',
        passed: true,
        label: `${challenge.badge} · AI verified`,
        detail: role === 'asker' ? challenge.askerRule : challenge.answererRule,
        requiredWords,
        forbiddenWords,
      };
  }
}
