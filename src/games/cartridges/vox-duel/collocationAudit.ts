// Pure Local Collocation, Preposition & Article Auditor for VoxDuel (Revision 25A.3)
// Catches ~55 high-frequency English learner slips with exact inline fixes. Zero AI APIs.
import type { CollocationIssue } from './types';

interface CollocationRule {
  regex: RegExp;
  wrongLabel: (m: RegExpExecArray) => string;
  fixLabel: (m: RegExpExecArray) => string;
  replaceWith: string | ((m: RegExpExecArray) => string);
  message: (m: RegExpExecArray) => string;
  penalty?: number;
}

const COLLOCATION_RULES: CollocationRule[] = [
  // --- Time & Article Collocations ---
  {
    regex: /\bafter\s+morning\b/i,
    wrongLabel: () => 'after morning',
    fixLabel: () => 'in the morning',
    replaceWith: 'in the morning',
    message: () => 'Use "in the morning" (or "after the morning") instead of "after morning".',
  },
  {
    regex: /\bin\s+night\b/i,
    wrongLabel: () => 'in night',
    fixLabel: () => 'at night',
    replaceWith: 'at night',
    message: () => 'Use "at night" instead of "in night".',
  },
  {
    regex: /\bon\s+morning\b/i,
    wrongLabel: () => 'on morning',
    fixLabel: () => 'in the morning',
    replaceWith: 'in the morning',
    message: () => 'Use "in the morning" instead of "on morning".',
  },
  {
    regex: /\bin\s+morning\b/i,
    wrongLabel: () => 'in morning',
    fixLabel: () => 'in the morning',
    replaceWith: 'in the morning',
    message: () => 'Add "the": say "in the morning".',
  },
  {
    regex: /\bon\s+afternoon\b/i,
    wrongLabel: () => 'on afternoon',
    fixLabel: () => 'in the afternoon',
    replaceWith: 'in the afternoon',
    message: () => 'Use "in the afternoon" instead of "on afternoon".',
  },
  {
    regex: /\bin\s+afternoon\b/i,
    wrongLabel: () => 'in afternoon',
    fixLabel: () => 'in the afternoon',
    replaceWith: 'in the afternoon',
    message: () => 'Add "the": say "in the afternoon".',
  },
  {
    regex: /\bon\s+evening\b/i,
    wrongLabel: () => 'on evening',
    fixLabel: () => 'in the evening',
    replaceWith: 'in the evening',
    message: () => 'Use "in the evening" instead of "on evening".',
  },
  {
    regex: /\bin\s+evening\b/i,
    wrongLabel: () => 'in evening',
    fixLabel: () => 'in the evening',
    replaceWith: 'in the evening',
    message: () => 'Add "the": say "in the evening".',
  },
  {
    regex: /\bat\s+(?:the\s+)?morning\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: () => 'in the morning',
    replaceWith: 'in the morning',
    message: () => 'Use "in the morning" instead of "at morning".',
  },
  {
    regex: /\bat\s+(?:the\s+)?afternoon\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: () => 'in the afternoon',
    replaceWith: 'in the afternoon',
    message: () => 'Use "in the afternoon" instead of "at afternoon".',
  },
  {
    regex: /\bat\s+(?:the\s+)?evening\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: () => 'in the evening',
    replaceWith: 'in the evening',
    message: () => 'Use "in the evening" instead of "at evening".',
  },
  {
    regex: /\bin\s+(?:the\s+)?weekend\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: () => 'on the weekend',
    replaceWith: 'on the weekend',
    message: () => 'Use "on the weekend" (or "at the weekend") instead of "in weekend".',
  },
  {
    regex: /\b(in|on|at)\s+(yesterday|today|tomorrow|last\s+night)\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: (m) => m[2].toLowerCase(),
    replaceWith: (m) => m[2],
    message: (m) => `Drop "${m[1]}" before "${m[2]}".`,
  },
  {
    regex: /\bin\s+every\s+(day|morning|night|week|month|year)\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: (m) => `every ${m[1].toLowerCase()}`,
    replaceWith: (m) => `every ${m[1]}`,
    message: (m) => `Drop "in" before "every ${m[1]}".`,
  },
  {
    regex: /\bevery\s+days\b/i,
    wrongLabel: () => 'every days',
    fixLabel: () => 'every day',
    replaceWith: 'every day',
    message: () => 'Use singular "every day" after "every".',
  },
  {
    regex: /\ball\s+the\s+(day|night|morning|week|year)\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: (m) => `all ${m[1].toLowerCase()}`,
    replaceWith: (m) => `all ${m[1]}`,
    message: (m) => `Drop "the": say "all ${m[1]}".`,
  },
  {
    regex: /\bfor\s+long\s+time\b/i,
    wrongLabel: () => 'for long time',
    fixLabel: () => 'for a long time',
    replaceWith: 'for a long time',
    message: () => 'Add "a": say "for a long time".',
  },
  {
    regex: /\b(before|after)\s+breakfast\s+time\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: (m) => `${m[1].toLowerCase()} breakfast`,
    replaceWith: (m) => `${m[1]} breakfast`,
    message: (m) => `Simplify to "${m[1]} breakfast".`,
  },
  {
    regex: /\bsince\s+(\d+|two|three|four|five|six|many|several)\s+(minute|hour|day|week|month|year)s?\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: (m) => `for ${m[1]} ${m[2]}s`,
    replaceWith: (m) => `for ${m[1]} ${m[2]}s`,
    message: () => 'Use "for" (not "since") with a duration of time.',
  },
  {
    regex: /\b(go|come|get|return|drive|walk)\s+to\s+home\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: (m) => `${m[1].toLowerCase()} home`,
    replaceWith: (m) => `${m[1]} home`,
    message: (m) => `Drop "to" before "home": say "${m[1]} home".`,
  },
  {
    regex: /\b(at|in)\s+the\s+home\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: () => 'at home',
    replaceWith: 'at home',
    message: () => 'Use "at home" instead of "in/at the home".',
  },

  // --- Verb + Preposition Traps ---
  {
    regex: /\bdiscuss\s+about\b/i,
    wrongLabel: () => 'discuss about',
    fixLabel: () => 'discuss',
    replaceWith: 'discuss',
    message: () => '"Discuss" does not take "about".',
  },
  {
    regex: /\bmarried\s+with\b/i,
    wrongLabel: () => 'married with',
    fixLabel: () => 'married to',
    replaceWith: 'married to',
    message: () => 'Use "married to" instead of "married with".',
  },
  {
    regex: /\bdepend(s|ed|ing)?\s+(of|from)\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: (m) => `depend${m[1] || ''} on`,
    replaceWith: (m) => `depend${m[1] || ''} on`,
    message: () => 'Use "depend on" instead of "depend of/from".',
  },
  {
    regex: /\bexplain\s+(me|him|her|us|them)\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: (m) => `explain to ${m[1].toLowerCase()}`,
    replaceWith: (m) => `explain to ${m[1]}`,
    message: (m) => `Add "to": say "explain to ${m[1]}".`,
  },
  {
    regex: /\btell\s+to\s+(me|him|her|us|them|you)\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: (m) => `tell ${m[1].toLowerCase()}`,
    replaceWith: (m) => `tell ${m[1]}`,
    message: (m) => `Drop "to": say "tell ${m[1]}".`,
  },
  {
    regex: /\bask\s+to\s+(me|him|her|us|them|someone|anyone|people)\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: (m) => `ask ${m[1].toLowerCase()}`,
    replaceWith: (m) => `ask ${m[1]}`,
    message: (m) => `Drop "to": say "ask ${m[1]}".`,
  },
  {
    regex: /\banswer\s+to\s+(my|the|this|that|a)\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: (m) => `answer ${m[1].toLowerCase()}`,
    replaceWith: (m) => `answer ${m[1]}`,
    message: () => '"Answer" (verb) does not take "to".',
  },
  {
    regex: /\barrive\s+to\b/i,
    wrongLabel: () => 'arrive to',
    fixLabel: () => 'arrive at',
    replaceWith: 'arrive at',
    message: () => 'Use "arrive at" (place) or "arrive in" (city/country).',
  },
  {
    regex: /\blisten\s+(?!to\b)(music|songs?|podcasts?|radio|news|me|him|her|them|it)\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: (m) => `listen to ${m[1].toLowerCase()}`,
    replaceWith: (m) => `listen to ${m[1]}`,
    message: (m) => `Add "to": say "listen to ${m[1]}".`,
  },
  {
    regex: /\bwait\s+(?!for\b)(me|you|him|her|us|them|the|a|an)\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: (m) => `wait for ${m[1].toLowerCase()}`,
    replaceWith: (m) => `wait for ${m[1]}`,
    message: (m) => `Add "for": say "wait for ${m[1]}".`,
  },
  {
    regex: /\blook\s+(?!at\b|for\b|like\b|up\b|after\b|forward\b|out\b)(your|the|this|that|my)\s+(phone|screen|clock|watch)\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: (m) => `look at ${m[1].toLowerCase()} ${m[2].toLowerCase()}`,
    replaceWith: (m) => `look at ${m[1]} ${m[2]}`,
    message: (m) => `Add "at": say "look at ${m[1]} ${m[2]}".`,
  },
  {
    regex: /\benter\s+into\s+the\b/i,
    wrongLabel: () => 'enter into the',
    fixLabel: () => 'enter the',
    replaceWith: 'enter the',
    message: () => 'Drop "into" for physical places: say "enter the...".',
  },
  {
    regex: /\breturn\s+back\b/i,
    wrongLabel: () => 'return back',
    fixLabel: () => 'return',
    replaceWith: 'return',
    message: () => 'Drop "back" — "return" already means go back.',
  },
  {
    regex: /\brepeat\s+again\b/i,
    wrongLabel: () => 'repeat again',
    fixLabel: () => 'repeat',
    replaceWith: 'repeat',
    message: () => 'Drop "again" — "repeat" already means say again.',
  },
  {
    regex: /\bspend\s+(time|money)\s+for\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: (m) => `spend ${m[1].toLowerCase()} on`,
    replaceWith: (m) => `spend ${m[1]} on`,
    message: (m) => `Use "spend ${m[1]} on" instead of "for".`,
  },
  {
    regex: /\bcongratulations?\s+for\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: () => 'congratulations on',
    replaceWith: 'congratulations on',
    message: () => 'Use "congratulations on" instead of "for".',
  },

  // --- Adjective + Preposition Traps ---
  {
    regex: /\bgood\s+in\s+(speaking|writing|reading|listening|english|math|sports|cooking|managing|time|planning|studying)\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: (m) => `good at ${m[1].toLowerCase()}`,
    replaceWith: (m) => `good at ${m[1]}`,
    message: (m) => `Use "good at ${m[1]}" instead of "good in".`,
  },
  {
    regex: /\binterested\s+on\b/i,
    wrongLabel: () => 'interested on',
    fixLabel: () => 'interested in',
    replaceWith: 'interested in',
    message: () => 'Use "interested in" instead of "interested on".',
  },
  {
    regex: /\bafraid\s+from\b/i,
    wrongLabel: () => 'afraid from',
    fixLabel: () => 'afraid of',
    replaceWith: 'afraid of',
    message: () => 'Use "afraid of" instead of "afraid from".',
  },
  {
    regex: /\bsimilar\s+with\b/i,
    wrongLabel: () => 'similar with',
    fixLabel: () => 'similar to',
    replaceWith: 'similar to',
    message: () => 'Use "similar to" instead of "similar with".',
  },
  {
    regex: /\bangry\s+to\b/i,
    wrongLabel: () => 'angry to',
    fixLabel: () => 'angry with',
    replaceWith: 'angry with',
    message: () => 'Use "angry with" (a person) or "angry about" (a thing).',
  },
  {
    regex: /\bdifferent\s+of\b/i,
    wrongLabel: () => 'different of',
    fixLabel: () => 'different from',
    replaceWith: 'different from',
    message: () => 'Use "different from" instead of "different of".',
  },
  {
    regex: /\bborn\s+on\s+(19|20)\d{2}\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: (m) => `born in ${m[0].slice(-4)}`,
    replaceWith: (m) => `born in ${m[0].slice(-4)}`,
    message: () => 'Use "in" before a year (e.g. "born in 1998").',
  },

  // --- Quantifier, Double-Comparative & Uncountable Traps ---
  {
    regex: /\bmore\s+(better|easier|faster|slower|bigger|smaller|older|younger|harder|cheaper|nicer|happier|worse)\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: (m) => m[1].toLowerCase(),
    replaceWith: (m) => m[1],
    message: (m) => `Drop "more" — "${m[1]}" is already comparative.`,
  },
  {
    regex: /\bmuch\s+people\b/i,
    wrongLabel: () => 'much people',
    fixLabel: () => 'many people',
    replaceWith: 'many people',
    message: () => 'Use "many people" (countable), not "much people".',
  },
  {
    regex: /\binformations\b/i,
    wrongLabel: () => 'informations',
    fixLabel: () => 'information',
    replaceWith: 'information',
    message: () => '"Information" is uncountable (no "-s").',
  },
  {
    regex: /\badvices\b/i,
    wrongLabel: () => 'advices',
    fixLabel: () => 'advice',
    replaceWith: 'advice',
    message: () => '"Advice" is uncountable (no "-s").',
  },
  {
    regex: /\bequipments\b/i,
    wrongLabel: () => 'equipments',
    fixLabel: () => 'equipment',
    replaceWith: 'equipment',
    message: () => '"Equipment" is uncountable (no "-s").',
  },
  {
    regex: /\bhomeworks\b/i,
    wrongLabel: () => 'homeworks',
    fixLabel: () => 'homework',
    replaceWith: 'homework',
    message: () => '"Homework" is uncountable (no "-s").',
  },
  {
    regex: /\bchildrens\b/i,
    wrongLabel: () => 'childrens',
    fixLabel: () => 'children',
    replaceWith: 'children',
    message: () => '"Children" is already plural (no "-s").',
  },
  {
    regex: /\bpeoples\b/i,
    wrongLabel: () => 'peoples',
    fixLabel: () => 'people',
    replaceWith: 'people',
    message: () => 'Use "people" (no "-s").',
  },
  {
    regex: /\bprefer\s+([a-z]+)\s+than\s+([a-z]+)\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: (m) => `prefer ${m[1].toLowerCase()} to ${m[2].toLowerCase()}`,
    replaceWith: (m) => `prefer ${m[1]} to ${m[2]}`,
    message: () => 'Use "prefer X to Y" instead of "prefer X than Y".',
  },
  {
    regex: /\bmake\s+(a\s+)?(question)\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: () => 'ask a question',
    replaceWith: 'ask a question',
    message: () => 'Natural phrasing is "ask a question", not "make a question".',
  },
  {
    regex: /\bmake\s+(homework)\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: () => 'do homework',
    replaceWith: 'do homework',
    message: () => 'Use "do homework" instead of "make homework".',
  },
  {
    regex: /\bdo\s+a\s+mistake\b/i,
    wrongLabel: () => 'do a mistake',
    fixLabel: () => 'make a mistake',
    replaceWith: 'make a mistake',
    message: () => 'Use "make a mistake" instead of "do a mistake".',
  },
  {
    regex: /\btake\s+(a\s+)?sport\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: () => 'do sport',
    replaceWith: 'do sport',
    message: () => 'Use "play sports" or "do sport" instead of "take sport".',
  },
  // Classifier preposition: "what/which (type|kind|sort) <noun>" missing "of"
  {
    regex: /\b(what|which)\s+(type|kind|sort)\s+(?!of\b|do\b|does\b|did\b|is\b|are\b|was\b|were\b|can\b|could\b|will\b|would\b|should\b)([a-z]+)\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: (m) => `${m[1].toLowerCase()} ${m[2].toLowerCase()} of ${m[3].toLowerCase()}`,
    replaceWith: (m) => `${m[1]} ${m[2]} of ${m[3]}`,
    message: (m) => `Add "of": ${m[1][0].toUpperCase() + m[1].slice(1)} ${m[2]} of ${m[3]}...`,
  },
  // Interrogative extra article: "what the time do you sleep?" -> "what time do you sleep?"
  {
    regex: /\b(what|which)\s+the\s+(time|type|kind|sort|color|colour|size|price|day|date|age|name|weather|season|food|drink|movie|book|song|game|sport|country|city|language|job|place|reason|hour|number)\b(?=\s+(?:do|does|did|is|are|was|were|will|would|can|could|should|have|has|had|you|he|she|we|they)\b|[?!.,]|$)/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: (m) => `${m[1].toLowerCase()} ${m[2].toLowerCase()}`,
    replaceWith: (m) => `${m[1]} ${m[2]}`,
    message: (m) => `Drop "the": say "${m[1][0].toUpperCase() + m[1].slice(1)} ${m[2]}..."`,
    penalty: 16,
  },
  // Article & determiner rules (Revision 25C)
  {
    regex: /\bin\s+future\b/i,
    wrongLabel: () => 'in future',
    fixLabel: () => 'in the future',
    replaceWith: 'in the future',
    message: () => 'Add "the": say "in the future".',
  },
  {
    regex: /\b(go|goes|went|going|walk|drive|run)\s+to\s+(park|beach|gym|library|airport|cinema|supermarket|market|bank|hospital|mall|station)\b/i,
    wrongLabel: (m) => m[0].toLowerCase(),
    fixLabel: (m) => `${m[1].toLowerCase()} to the ${m[2].toLowerCase()}`,
    replaceWith: (m) => `${m[1]} to the ${m[2]}`,
    message: (m) => `Add "the": say "${m[1].toLowerCase()} to the ${m[2].toLowerCase()}".`,
  },
  {
    regex: /\ba\s+(?!(?:uni(?:versity|form|que|ted|t)|use(?:r|ful|less|d)|usual|european|one|once)\b)(hour|honest|honor|heir|[aeiou][a-z]{1,})\b/i,
    wrongLabel: (m) => `a ${m[1].toLowerCase()}`,
    fixLabel: (m) => `an ${m[1].toLowerCase()}`,
    replaceWith: (m) => `an ${m[1]}`,
    message: (m) => `Use "an" before vowel sound: "an ${m[1].toLowerCase()}".`,
  },
];

export interface CollocationAuditOutput {
  issues: CollocationIssue[];
  upgradedText: string;
}

export function auditCollocations(text: string): CollocationAuditOutput {
  const issues: CollocationIssue[] = [];
  let upgradedText = String(text || '');
  const seenWrong = new Set<string>();

  for (const rule of COLLOCATION_RULES) {
    const m = rule.regex.exec(upgradedText);
    if (!m) continue;
    const wrong = rule.wrongLabel(m);
    if (seenWrong.has(wrong)) continue;
    seenWrong.add(wrong);
    const fix = rule.fixLabel(m);
    issues.push({
      wrong,
      fix,
      message: rule.message(m),
      penalty: rule.penalty ?? 10,
    });
    const replacement = typeof rule.replaceWith === 'function' ? rule.replaceWith(m) : rule.replaceWith;
    upgradedText = upgradedText.replace(rule.regex, replacement);
  }

  return { issues, upgradedText };
}
