// Deterministic English Question Grammar Parser & Writing Auditor (Revision 25A.1)
// 100% local TypeScript (<2 ms runtime, zero AI APIs).
// Catches:
//  - Overlapping auxiliaries/copulas ("What time is it you sleep...?", "Do you are...?")
//  - Missing auxiliary ("Why you sleep late?", "What time you wake up?")
//  - Wrong verb form after do/does/did/can/should ("Did you slept?", "Does she goes?")
//  - Tense-Time Concordance ("last night" / "yesterday" / "ago" with present is/do/does/are)
//  - Subject-Auxiliary Agreement ("Does you...", "Do he...", "Is you...")
//  - Mechanics, capitalization, duplicates & spelling typos
import { auditCollocations } from './collocationAudit';
import { spellCheckText } from './spellCheck';
import type {
  CollocationIssue,
  GrammarIssue,
  QuestionGateResult,
  SpellingFix,
  WritingAuditResult,
} from './types';

const WH_WORDS = new Set(['what', 'when', 'where', 'who', 'whom', 'whose', 'which', 'why', 'how']);
const AUX_DO = new Set(['do', 'does', 'did']);
const AUX_BE = new Set(['am', 'is', 'are', 'was', 'were']);
const AUX_HAVE = new Set(['have', 'has', 'had']);
const AUX_MODAL = new Set(['can', 'could', 'will', 'would', 'shall', 'should', 'may', 'might', 'must']);
const ALL_AUX = new Set([...AUX_DO, ...AUX_BE, ...AUX_HAVE, ...AUX_MODAL]);

const PLURAL_SUBJECTS = new Set(['you', 'we', 'they', 'people', 'friends', 'students', 'kids', 'children']);
const SINGULAR_3P = new Set(['he', 'she', 'it', 'everyone', 'someone', 'nobody', 'everybody']);

const PAST_TIME_RE =
  /\b(last\s+(night|week|month|year|weekend|summer|winter|morning|friday|monday|tuesday|wednesday|thursday|saturday|sunday)|yesterday|earlier\s+today|two\s+days\s+ago|a\s+(day|week|month|year)\s+ago|\bago\b)\b/i;

const HABIT_TIME_RE = /\b(usually|always|every\s+(day|morning|night|week|weekend)|often|normally|sometimes|rarely)\b/i;

const IRREGULAR_PAST_TO_BASE: Record<string, string> = {
  slept: 'sleep',
  went: 'go',
  ate: 'eat',
  drank: 'drink',
  woke: 'wake',
  bought: 'buy',
  brought: 'bring',
  thought: 'think',
  took: 'take',
  made: 'make',
  came: 'come',
  saw: 'see',
  got: 'get',
  gave: 'give',
  knew: 'know',
  spoke: 'speak',
  wrote: 'write',
  ran: 'run',
  swam: 'swim',
  left: 'leave',
  spent: 'spend',
  built: 'build',
  chose: 'choose',
  felt: 'feel',
  found: 'find',
  heard: 'hear',
  kept: 'keep',
  lost: 'lose',
  met: 'meet',
  paid: 'pay',
  said: 'say',
  sent: 'send',
  sat: 'sit',
  stood: 'stand',
  taught: 'teach',
  told: 'tell',
  wore: 'wear',
  won: 'win',
  did: 'do',
  had: 'have',
  was: 'be',
  were: 'be',
};

// Curated Noun/Adjective -> Base Verb confusion traps (Revision 25A.3)
export const NOUN_TO_VERB_TRAP: Record<string, string> = {
  manager: 'manage',
  management: 'manage',
  teacher: 'teach',
  writer: 'write',
  speaker: 'speak',
  reader: 'read',
  listener: 'listen',
  worker: 'work',
  player: 'play',
  learner: 'learn',
  driver: 'drive',
  buyer: 'buy',
  builder: 'build',
  planner: 'plan',
  organizer: 'organize',
  organization: 'organize',
  helper: 'help',
  leader: 'lead',
  maker: 'make',
  creator: 'create',
  creation: 'create',
  actor: 'act',
  visitor: 'visit',
  decision: 'decide',
  education: 'educate',
  preparation: 'prepare',
  celebration: 'celebrate',
  communication: 'communicate',
  explanation: 'explain',
  description: 'describe',
  suggestion: 'suggest',
  discussion: 'discuss',
  collection: 'collect',
  protection: 'protect',
  direction: 'direct',
  information: 'inform',
  improvement: 'improve',
  development: 'develop',
  movement: 'move',
  agreement: 'agree',
  payment: 'pay',
  enjoyment: 'enjoy',
  achievement: 'achieve',
  choice: 'choose',
  advice: 'advise',
  success: 'succeed',
  loss: 'lose',
  speech: 'speak',
  growth: 'grow',
  happiness: 'be happy',
  laziness: 'be lazy',
  tiredness: 'feel tired',
  quietness: 'stay quiet',
  responsibility: 'take responsibility',
  ability: 'be able to',
  activity: 'stay active',
  baker: 'bake',
  runner: 'run',
  singer: 'sing',
  dancer: 'dance',
  swimmer: 'swim',
  cooker: 'cook',
  cleaner: 'clean',
  traveler: 'travel',
  traveller: 'travel',
  trainer: 'train',
  sleeper: 'sleep',
  owner: 'own',
  user: 'use',
  winner: 'win',
  loser: 'lose',
  speakerer: 'speak',
};

const SAFE_ER_OR_VERBS = new Set([
  'prefer', 'offer', 'enter', 'order', 'cover', 'discover', 'remember', 'consider', 'deliver',
  'matter', 'wonder', 'bother', 'answer', 'water', 'mirror', 'honor', 'favor', 'color', 'monitor',
  'tutor', 'gather', 'suffer', 'differ', 'whisper', 'filter', 'transfer', 'render', 'trigger',
  'master', 'lower', 'power', 'shower', 'register', 'recover', 'wander', 'encounter', 'refer',
  'defer', 'confer', 'alter', 'foster', 'hinder', 'linger', 'scatter', 'shatter', 'shelter',
  'never', 'ever', 'over', 'after', 'under', 'either', 'neither', 'better', 'other', 'another',
  'together', 'whether', 'further', 'rather', 'later', 'faster', 'sooner', 'harder', 'longer',
  'shorter', 'stronger', 'closer', 'safer', 'older', 'younger', 'bigger', 'smaller', 'easier',
  'cheer', 'clear', 'fear', 'hear', 'near', 'wear', 'tear', 'swear', 'bear', 'appear', 'disappear',
  'steer', 'volunteer', 'pioneer', 'cheer', 'her', 'their', 'our', 'your', 'for', 'or', 'nor',
]);

const SUFFIX_NOUN_VERB_RE = /(?:tion|sion|ment|ness|ity)$/;
const AGENT_NOUN_RE = /^[a-z]{4,}(?:er|or)$/;

const COMMON_MISSPELLINGS: Record<string, string> = {
  recieve: 'receive',
  beleive: 'believe',
  teh: 'the',
  becuase: 'because',
  beacuse: 'because',
  wich: 'which',
  woudl: 'would',
  shoudl: 'should',
  coudl: 'could',
  diferent: 'different',
  diffrent: 'different',
  definately: 'definitely',
  definitly: 'definitely',
  enviroment: 'environment',
  govement: 'government',
  langauge: 'language',
  englsih: 'english',
  freind: 'friend',
  peopel: 'people',
  poeple: 'people',
  thier: 'their',
  yuor: 'your',
  tommorow: 'tomorrow',
  tomorow: 'tomorrow',
  usualy: 'usually',
  alway: 'always',
  neccessary: 'necessary',
  occured: 'occurred',
  seperate: 'separate',
  untill: 'until',
  writting: 'writing',
  speeking: 'speaking',
  listning: 'listening',
  resturant: 'restaurant',
  restaraunt: 'restaurant',
  bussiness: 'business',
  busines: 'business',
  importent: 'important',
  favortie: 'favorite',
  intresting: 'interesting',
  studing: 'studying',
  slep: 'sleep',
  slpe: 'sleep',
  braber: 'barber',
  barbur: 'barber',
  forst: 'forest',
  mornig: 'morning',
  yestarday: 'yesterday',
  yesturday: 'yesterday',
  todya: 'today',
  tonite: 'tonight',
  befor: 'before',
  evry: 'every',
  evryday: 'every day',
  arround: 'around',
  wichout: 'without',
  whn: 'when',
  wat: 'what',
  hw: 'how',
  wen: 'when',
  dnt: "don't",
  havent: "haven't",
  doesnt: "doesn't",
  didnt: "didn't",
  cant: "can't",
  wont: "won't",
};

const CONTRACTIONS: Array<[RegExp, string]> = [
  [/\bcan't\b/g, 'cannot'],
  [/\bwon't\b/g, 'will not'],
  [/\bdon't\b/g, 'do not'],
  [/\bdoesn't\b/g, 'does not'],
  [/\bdidn't\b/g, 'did not'],
  [/\bisn't\b/g, 'is not'],
  [/\baren't\b/g, 'are not'],
  [/\bwasn't\b/g, 'was not'],
  [/\bweren't\b/g, 'were not'],
  [/\bhaven't\b/g, 'have not'],
  [/\bhasn't\b/g, 'has not'],
  [/\bhadn't\b/g, 'had not'],
  [/\bwouldn't\b/g, 'would not'],
  [/\bcouldn't\b/g, 'could not'],
  [/\bshouldn't\b/g, 'should not'],
  [/\bwhat's\b/g, 'what is'],
  [/\bwhere's\b/g, 'where is'],
  [/\bwho's\b/g, 'who is'],
  [/\bwhen's\b/g, 'when is'],
  [/\bwhy's\b/g, 'why is'],
  [/\bhow's\b/g, 'how is'],
  [/\bit's\b/g, 'it is'],
  [/\bthat's\b/g, 'that is'],
  [/\bthere's\b/g, 'there is'],
  [/\byou're\b/g, 'you are'],
  [/\bwe're\b/g, 'we are'],
  [/\bthey're\b/g, 'they are'],
  [/\bi'm\b/g, 'i am'],
  [/\bi've\b/g, 'i have'],
  [/\byou've\b/g, 'you have'],
  [/\bi'll\b/g, 'i will'],
  [/\byou'll\b/g, 'you will'],
];

const NUMBER_WORDS: Record<string, string> = {
  zero: '0',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  ten: '10',
  eleven: '11',
  twelve: '12',
  thirteen: '13',
  fourteen: '14',
  fifteen: '15',
  sixteen: '16',
  seventeen: '17',
  eighteen: '18',
  nineteen: '19',
  twenty: '20',
  thirty: '30',
  forty: '40',
  fifty: '50',
  sixty: '60',
  seventy: '70',
  eighty: '80',
  ninety: '90',
  hundred: '100',
};

const LIKELY_SUBJECT_PRONOUNS = new Set(['i', 'you', 'he', 'she', 'it', 'we', 'they']);
const LIKELY_BASE_VERBS = new Set([
  'sleep', 'wake', 'go', 'come', 'eat', 'drink', 'work', 'study', 'read', 'write', 'speak', 'talk',
  'listen', 'play', 'watch', 'walk', 'run', 'drive', 'ride', 'buy', 'cook', 'make', 'take', 'get',
  'have', 'do', 'want', 'need', 'like', 'love', 'hate', 'prefer', 'feel', 'think', 'know', 'live',
  'stay', 'visit', 'travel', 'use', 'open', 'close', 'start', 'finish', 'stop', 'spend', 'save',
  'choose', 'call', 'meet', 'check', 'clean', 'wash', 'brush', 'try', 'learn', 'find', 'keep',
  'bring', 'forget', 'remember', 'enjoy', 'relax', 'rest', 'train', 'exercise', 'wear', 'pay',
  'leave', 'arrive', 'plan', 'book', 'order', 'help', 'share', 'give', 'tell', 'ask', 'say',
]);

const ING_TO_BASE_VERB: Record<string, string> = {
  doing: 'do',
  going: 'go',
  being: 'be',
  having: 'have',
  making: 'make',
  taking: 'take',
  coming: 'come',
  living: 'live',
  giving: 'give',
  using: 'use',
  writing: 'write',
  driving: 'drive',
  waking: 'wake',
  baking: 'bake',
  moving: 'move',
  leaving: 'leave',
  saving: 'save',
  loving: 'love',
  hating: 'hate',
  choosing: 'choose',
  losing: 'lose',
  creating: 'create',
  organizing: 'organize',
  managing: 'manage',
  preparing: 'prepare',
  sharing: 'share',
  caring: 'care',
  staring: 'stare',
  smiling: 'smile',
  improving: 'improve',
  practicing: 'practice',
  exercising: 'exercise',
  sleeping: 'sleep',
  working: 'work',
  eating: 'eat',
  drinking: 'drink',
  playing: 'play',
  studying: 'study',
  reading: 'read',
  speaking: 'speak',
  listening: 'listen',
  watching: 'watch',
  walking: 'walk',
  talking: 'talk',
  looking: 'look',
  calling: 'call',
  cooking: 'cook',
  cleaning: 'clean',
  buying: 'buy',
  trying: 'try',
  running: 'run',
  swimming: 'swim',
  sitting: 'sit',
  getting: 'get',
  putting: 'put',
  stopping: 'stop',
  planning: 'plan',
  shopping: 'shop',
  chatting: 'chat',
  traveling: 'travel',
  travelling: 'travel',
  beginning: 'begin',
  forgetting: 'forget',
  spending: 'spend',
  starting: 'start',
  finishing: 'finish',
  staying: 'stay',
  visiting: 'visit',
  learning: 'learn',
  feeling: 'feel',
  thinking: 'think',
  knowing: 'know',
  finding: 'find',
  keeping: 'keep',
  waiting: 'wait',
  wearing: 'wear',
  paying: 'pay',
  helping: 'help',
  telling: 'tell',
  asking: 'ask',
  saying: 'say',
  meeting: 'meet',
  checking: 'check',
  training: 'train',
  enjoying: 'enjoy',
  relaxing: 'relax',
  resting: 'rest',
  washing: 'wash',
  brushing: 'brush',
  opening: 'open',
  closing: 'close',
  booking: 'book',
  ordering: 'order',
  seeing: 'see',
  dying: 'die',
  lying: 'lie',
  tying: 'tie',
  riding: 'ride',
  arriving: 'arrive',
  deciding: 'decide',
  changing: 'change',
  focusing: 'focus',
  explaining: 'explain',
  describing: 'describe',
  discussing: 'discuss',
  teaching: 'teach',
  building: 'build',
  catching: 'catch',
  holding: 'hold',
  carrying: 'carry',
  picking: 'pick',
  entering: 'enter',
  sending: 'send',
  standing: 'stand',
  hearing: 'hear',
  turning: 'turn',
  becoming: 'become',
  hoping: 'hope',
  wanting: 'want',
  needing: 'need',
  liking: 'like',
};

const SAFE_ING_WORDS = new Set([
  'bring', 'sing', 'ring', 'cling', 'fling', 'sling', 'sting', 'swing', 'wring', 'spring',
  'string', 'king', 'wing', 'ping', 'ding', 'thing', 'nothing', 'something', 'anything',
  'everything', 'morning', 'evening', 'during', 'ceiling', 'sibling', 'wedding', 'pudding',
  'warning', 'meaning', 'boring', 'interesting', 'exciting', 'amazing', 'tiring', 'confusing',
  'surprising', 'worrying', 'annoying', 'challenging', 'disappointing', 'embarrassing',
  'frustrating', 'fascinating', 'frightening', 'missing', 'following', 'remaining', 'including',
  'regarding',
]);

function resolveIngBaseVerb(word: string): string | null {
  const w = word.toLowerCase();
  if (SAFE_ING_WORDS.has(w)) return null;
  if (w in ING_TO_BASE_VERB) return ING_TO_BASE_VERB[w];
  if (w.length < 5 || !w.endsWith('ing')) return null;
  const stem = w.slice(0, -3);
  if (LIKELY_BASE_VERBS.has(stem)) return stem;
  if (LIKELY_BASE_VERBS.has(stem + 'e')) return stem + 'e';
  if (
    stem.length >= 4 &&
    stem[stem.length - 1] === stem[stem.length - 2] &&
    LIKELY_BASE_VERBS.has(stem.slice(0, -1))
  ) {
    return stem.slice(0, -1);
  }
  return null;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function normalizeText(raw: string): string {
  let text = String(raw || '')
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[^a-z0-9'\s-]/g, ' ')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  for (const [re, replacement] of CONTRACTIONS) {
    text = text.replace(re, replacement);
  }

  return text
    .replace(/'/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .map((tok) => NUMBER_WORDS[tok] ?? tok)
    .join(' ');
}

export function tokenizeWords(raw: string): string[] {
  const norm = normalizeText(raw);
  return norm ? norm.split(' ').filter(Boolean) : [];
}

export function shannonEntropy(raw: string): number {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  if (!cleaned.length) return 0;
  const counts = new Map<string, number>();
  for (const ch of cleaned) counts.set(ch, (counts.get(ch) || 0) + 1);
  let h = 0;
  for (const c of counts.values()) {
    const p = c / cleaned.length;
    h -= p * Math.log2(p);
  }
  return Number(h.toFixed(3));
}

export function evaluateQuestionGate(rawQuestion: string): QuestionGateResult {
  const trimmed = String(rawQuestion || '').trim();
  const words = tokenizeWords(trimmed);
  const wordCount = words.length;
  const hasTrailingQuestionMark = trimmed.endsWith('?');
  const first = words[0] || '';

  let questionKind: QuestionGateResult['questionKind'] = 'invalid';
  if (WH_WORDS.has(first)) questionKind = 'wh';
  else if (ALL_AUX.has(first)) questionKind = 'yes_no';
  else if (words.slice(0, 3).some((w) => WH_WORDS.has(w))) questionKind = 'wh';

  const hasQuestionSyntax = questionKind !== 'invalid';
  const entropy = shannonEntropy(trimmed);
  const duplicateRatio =
    wordCount > 0 ? Number((1 - new Set(words).size / wordCount).toFixed(3)) : 0;
  const mashWords = words.filter((w) => w.length >= 6 && !/[aeiouy0-9]/.test(w));

  if (wordCount < 5) {
    return {
      passed: false,
      reason: 'Write at least 5 words to form a complete question.',
      wordCount,
      questionKind,
      hasQuestionSyntax,
      hasTrailingQuestionMark,
      entropy,
      duplicateRatio,
    };
  }
  if (wordCount > 26) {
    return {
      passed: false,
      reason: 'Keep your question concise (26 words or fewer).',
      wordCount,
      questionKind,
      hasQuestionSyntax,
      hasTrailingQuestionMark,
      entropy,
      duplicateRatio,
    };
  }
  if (entropy < 2.2) {
    return {
      passed: false,
      reason: 'Your text looks repetitive. Write a natural question.',
      wordCount,
      questionKind,
      hasQuestionSyntax,
      hasTrailingQuestionMark,
      entropy,
      duplicateRatio,
    };
  }
  if (duplicateRatio > 0.35) {
    return {
      passed: false,
      reason: 'Too many repeated words in the question.',
      wordCount,
      questionKind,
      hasQuestionSyntax,
      hasTrailingQuestionMark,
      entropy,
      duplicateRatio,
    };
  }
  if (mashWords.length > 0) {
    return {
      passed: false,
      reason: 'Remove random letters and ask a real English question.',
      wordCount,
      questionKind,
      hasQuestionSyntax,
      hasTrailingQuestionMark,
      entropy,
      duplicateRatio,
    };
  }
  if (!hasQuestionSyntax) {
    return {
      passed: false,
      reason: 'Start with a question word (What, How, Why, Do, Did, Can, etc.).',
      wordCount,
      questionKind,
      hasQuestionSyntax,
      hasTrailingQuestionMark,
      entropy,
      duplicateRatio,
    };
  }

  return {
    passed: true,
    reason: null,
    wordCount,
    questionKind,
    hasQuestionSyntax,
    hasTrailingQuestionMark,
    entropy,
    duplicateRatio,
  };
}

function findAuxIndex(words: string[]): number {
  const maxSearch = Math.min(words.length, 5);
  for (let i = 0; i < maxSearch; i += 1) {
    if (ALL_AUX.has(words[i])) return i;
  }
  return -1;
}

function buildSuggestedFix(raw: string, words: string[], issues: GrammarIssue[]): string | null {
  if (issues.length === 0) return null;
  let fixed = raw.trim().replace(/\s+\?/g, '?');
  if (!fixed.endsWith('?')) fixed += '?';
  if (/^[a-z]/.test(fixed)) fixed = fixed[0].toUpperCase() + fixed.slice(1);

  const hasPastCue = PAST_TIME_RE.test(raw);
  const auxOverlap = issues.some((i) => i.code === 'aux_overlap');
  const tenseMismatch = issues.some((i) => i.code === 'tense_mismatch');

  // Targeted smart rewrite for the classic "What time is it you sleep last night?" pattern
  if (/^what\s+time\s+is\s+it\s+you\s+sleep\b/i.test(raw)) {
    return hasPastCue
      ? 'What time did you go to sleep last night?'
      : 'What time do you usually go to sleep?';
  }
  if ((auxOverlap || tenseMismatch) && hasPastCue) {
    const rewritten = fixed
      .replace(/\bis\s+it\s+(you|he|she|we|they)\b/i, 'did $1')
      .replace(/\b(do|does)\s+(you|he|she|we|they|i)\b/i, 'did $2')
      .replace(/\b(are|is)\s+(you|he|she|we|they)\s+([a-z]+)/i, (m, _aux, subj, v) =>
        LIKELY_BASE_VERBS.has(v.toLowerCase()) ? `did ${subj} ${v}` : m
      );
    if (rewritten.toLowerCase() !== fixed.toLowerCase()) return rewritten;
  }
  if (words.length >= 2 && /^(what|why|how|where|when)\s+you\b/i.test(fixed)) {
    const aux = hasPastCue ? 'did' : 'do';
    return fixed.replace(/^(what|why|how|where|when)\s+(you)\b/i, `$1 ${aux} $2`);
  }
  if (issues.some((i) => i.code === 'missing_subject')) {
    const rewritten = fixed.replace(
      /^(do|does|did|can|could|will|would|should)\s+([a-z]+)\b/i,
      '$1 you $2'
    );
    if (rewritten.toLowerCase() !== fixed.toLowerCase()) return rewritten;
  }
  const firstWithSuggestion = issues.find((i) => i.suggestion)?.suggestion;
  return firstWithSuggestion || null;
}

export function evaluateWritingAudit(
  rawQuestion: string,
  gate: QuestionGateResult,
  priorityTopicWords?: Iterable<string>
): WritingAuditResult {
  const trimmed = String(rawQuestion || '').trim();
  const spellRes = spellCheckText(trimmed, priorityTopicWords);
  const correctedText = spellRes.correctedText || trimmed;
  const correctedTokens = spellRes.correctedTokens;
  const spellingFixes: SpellingFix[] = spellRes.spellingFixes;

  const words = tokenizeWords(correctedText);
  const lower = correctedText.toLowerCase();

  const grammarIssues: GrammarIssue[] = [];
  const misspelled = new Set<string>(spellingFixes.map((f) => f.wrote));

  // 1) Mechanics
  let mechanics = 100;
  if (trimmed.length > 0 && !/^[A-Z]/.test(trimmed)) {
    mechanics -= 10;
    grammarIssues.push({
      code: 'mechanics',
      message: 'Start your question with a capital letter.',
      penalty: 10,
    });
  }
  if (!gate.hasTrailingQuestionMark) {
    mechanics -= 14;
    grammarIssues.push({
      code: 'mechanics',
      message: 'End your question with a question mark (?).',
      penalty: 14,
    });
  }
  if (/\s+\?/.test(trimmed)) {
    mechanics -= 6;
    grammarIssues.push({
      code: 'mechanics',
      message: 'Remove the extra space before the question mark.',
      penalty: 6,
    });
  }
  if (/\bi\b/.test(trimmed)) {
    mechanics -= 10;
    grammarIssues.push({
      code: 'mechanics',
      message: 'Always capitalize the pronoun "I".',
      penalty: 10,
    });
  }

  // 2) Fuzzy Spellcheck (dictionary + 44 topic deck vocab + Damerau-Levenshtein maxDist=2)
  const rawTokens = trimmed
    .replace(/[?!.,;:"]/g, '')
    .split(/\s+/)
    .filter(Boolean);
  for (const tok of rawTokens) {
    const clean = tok.toLowerCase().replace(/[^a-z']/g, '');
    if (clean.length >= 6 && !/[aeiouy]/.test(clean)) {
      misspelled.add(clean);
    }
  }
  const typoCount = Math.max(spellingFixes.length, misspelled.size);
  const spellingScore = clamp(100 - typoCount * 16, 15, 100);
  if (spellingFixes.length > 0) {
    const summaryPairs = spellingFixes
      .slice(0, 4)
      .map((f) => `${f.wrote} -> ${f.fix}`)
      .join(' · ');
    grammarIssues.push({
      code: 'spelling',
      message: `Spelling: ${summaryPairs}`,
      penalty: Math.min(48, spellingFixes.length * 16),
      suggestion: summaryPairs,
    });
  } else if (misspelled.size > 0) {
    grammarIssues.push({
      code: 'spelling',
      message: `Check spelling: ${Array.from(misspelled).slice(0, 2).join(', ')}.`,
      penalty: 16,
    });
  }

  // 3) Strict Question Grammar Parser
  let grammar = 100;
  const pushGrammar = (issue: GrammarIssue) => {
    grammar -= issue.penalty;
    grammarIssues.push(issue);
  };

  // 3a) Repeated adjacent words
  for (let i = 1; i < words.length; i += 1) {
    if (words[i] === words[i - 1]) {
      pushGrammar({
        code: 'duplicate_word',
        message: `Remove repeated word "${words[i]}".`,
        penalty: 15,
      });
      break;
    }
  }

  // 3b) Overlapping auxiliary / copula + subject + bare verb ("is it you sleep", "do you are", "are you go")
  const hasIsItYouVerb = /\b(is|was)\s+it\s+(you|we|they|he|she|i)\s+([a-z]+)\b/i.exec(lower);
  const hasDoYouBe = /\b(do|does|did)\s+(you|we|they|he|she|it|i)\s+(are|is|am|was|were)\b/i.exec(lower);
  const hasBeSubjBareVerb = /\b(am|is|are|was|were)\s+(you|we|they|he|she|i)\s+([a-z]+)\b/i.exec(lower);

  let caughtAuxOverlap = false;
  if (hasIsItYouVerb) {
    caughtAuxOverlap = true;
    const subj = hasIsItYouVerb[2];
    const verb = hasIsItYouVerb[3];
    const past = PAST_TIME_RE.test(lower);
    pushGrammar({
      code: 'aux_overlap',
      message: `Extra "is it" before "${subj} ${verb}". Use "${past ? 'did' : 'do'} ${subj} ${verb}".`,
      penalty: 32,
      suggestion: `Use "${past ? 'did' : 'do'} ${subj} ${verb}" instead of "is it ${subj} ${verb}".`,
    });
  } else if (hasDoYouBe) {
    caughtAuxOverlap = true;
    pushGrammar({
      code: 'aux_overlap',
      message: `Do not mix "${hasDoYouBe[1]}" with "${hasDoYouBe[3]}" here.`,
      penalty: 30,
    });
  } else if (hasBeSubjBareVerb) {
    const auxBe = hasBeSubjBareVerb[1];
    const subj = hasBeSubjBareVerb[2];
    const nextW = hasBeSubjBareVerb[3];
    // Flag "are you go / is he sleep" when verb is bare base form (not -ing, not adj/prep/noun)
    if (
      LIKELY_BASE_VERBS.has(nextW) &&
      !nextW.endsWith('ing') &&
      !nextW.endsWith('ed')
    ) {
      caughtAuxOverlap = true;
      const replacement = auxBe === 'was' || auxBe === 'were' || PAST_TIME_RE.test(lower) ? 'did' : subj === 'he' || subj === 'she' ? 'does' : 'do';
      pushGrammar({
        code: 'aux_overlap',
        message: `Use "${replacement} ${subj} ${nextW}" instead of "${auxBe} ${subj} ${nextW}".`,
        penalty: 28,
      });
    }
  }

  // 3c) Tense-Time Concordance ("last night" / "yesterday" / "ago" with present tense)
  const hasPastCue = PAST_TIME_RE.test(lower);
  const pastCueMatch = PAST_TIME_RE.exec(lower)?.[0] || 'last night';
  const auxIdx = findAuxIndex(words);
  const leadAux = auxIdx >= 0 ? words[auxIdx] : null;
  const hasPastAuxOrVerb =
    /\b(did|was|were|had|could|would|should)\b/.test(lower) ||
    words.some((w) => w in IRREGULAR_PAST_TO_BASE || (w.length > 4 && w.endsWith('ed')));

  if (hasPastCue && !hasPastAuxOrVerb) {
    pushGrammar({
      code: 'tense_mismatch',
      message: `Use past tense ("did" / "was" / "were") with "${pastCueMatch}".`,
      penalty: 24,
      suggestion: `Change present verb/auxiliary to past ("did") to match "${pastCueMatch}".`,
    });
  } else if (hasPastCue && leadAux && (leadAux === 'is' || leadAux === 'are' || leadAux === 'do' || leadAux === 'does')) {
    pushGrammar({
      code: 'tense_mismatch',
      message: `Tense mismatch: "${leadAux}" is present, but "${pastCueMatch}" is past. Use "did".`,
      penalty: 24,
    });
  }

  // Habit cue with past auxiliary warning ("usually" + "did")
  if (HABIT_TIME_RE.test(lower) && !hasPastCue && leadAux === 'did') {
    pushGrammar({
      code: 'tense_mismatch',
      message: 'For daily habits ("usually/often"), prefer present "do/does" instead of "did".',
      penalty: 12,
    });
  }

  // 3d) Wrong verb form + POS Verb-Slot Noun/Adjective Trap after do/does/did/modal
  const doSubjVerb = /\b(do|does|did|can|could|will|would|should|may|might|must)\s+(you|i|we|they|he|she|it|people)\s+([a-z]+)\b/i.exec(lower);
  let posTrapFix: { wrote: string; fix: string } | null = null;
  if (doSubjVerb) {
    const aux = doSubjVerb[1].toLowerCase();
    const subj = doSubjVerb[2].toLowerCase();
    const verb = doSubjVerb[3].toLowerCase();

    if (verb in NOUN_TO_VERB_TRAP) {
      const baseVerb = NOUN_TO_VERB_TRAP[verb];
      posTrapFix = { wrote: verb, fix: baseVerb };
      pushGrammar({
        code: 'pos_verb_slot',
        message: `Use base verb "${baseVerb}" instead of noun "${verb}" after "${aux} ${subj}".`,
        penalty: 22,
        suggestion: `${verb} -> ${baseVerb}`,
      });
    } else if (resolveIngBaseVerb(verb)) {
      const baseVerb = resolveIngBaseVerb(verb)!;
      posTrapFix = { wrote: verb, fix: baseVerb };
      pushGrammar({
        code: 'pos_verb_slot',
        message: `Use base verb "${baseVerb}" instead of "${verb}" after "${aux} ${subj}".`,
        penalty: 22,
        suggestion: `${verb} -> ${baseVerb}`,
      });
    } else if (verb in IRREGULAR_PAST_TO_BASE) {
      pushGrammar({
        code: 'bad_verb_form',
        message: `After "${aux}", use the base verb "${IRREGULAR_PAST_TO_BASE[verb]}" instead of "${verb}".`,
        penalty: 20,
      });
    } else if ((aux === 'does' || aux === 'did') && verb.length > 4 && verb.endsWith('ed') && !['bed', 'red', 'fed'].includes(verb)) {
      pushGrammar({
        code: 'bad_verb_form',
        message: `After "${aux} ${subj}", use the base verb (drop "-ed" from "${verb}").`,
        penalty: 18,
      });
    } else if (aux === 'does' && LIKELY_BASE_VERBS.has(verb.replace(/(es|s)$/, '')) && /(s|es)$/.test(verb) && !['has', 'was', 'is', 'does'].includes(verb)) {
      pushGrammar({
        code: 'bad_verb_form',
        message: `After "does ${subj}", use the base verb without "-s".`,
        penalty: 18,
      });
    } else if (
      SUFFIX_NOUN_VERB_RE.test(verb) ||
      (AGENT_NOUN_RE.test(verb) && !SAFE_ER_OR_VERBS.has(verb) && !verb.endsWith('ter') && !verb.endsWith('der'))
    ) {
      pushGrammar({
        code: 'pos_verb_slot',
        message: `"${verb}" looks like a noun — use a base verb after "${aux} ${subj}".`,
        penalty: 22,
      });
    }
  }

  // 3e) Subject-Auxiliary Agreement
  if (/^(?:(?:what|why|how|where|when)(?:\s+[a-z]+)?\s+)?does\s+(you|they|we|people)\b/.test(lower)) {
    pushGrammar({
      code: 'subject_aux',
      message: 'Use "do" instead of "does" with you/we/they/people.',
      penalty: 20,
    });
  }
  if (/^(?:(?:what|why|how|where|when)(?:\s+[a-z]+)?\s+)?do\s+(he|she|it|your friend|everyone)\b/.test(lower)) {
    pushGrammar({
      code: 'subject_aux',
      message: 'Use "does" with he/she/it.',
      penalty: 20,
    });
  }
  if (/^(?:(?:what|why|how|where|when)(?:\s+[a-z]+)?\s+)?is\s+(you|they|we|people)\b/.test(lower)) {
    pushGrammar({
      code: 'subject_aux',
      message: 'Use "are" instead of "is" with you/we/they.',
      penalty: 20,
    });
  }
  if (/^(?:(?:what|why|how|where|when)(?:\s+[a-z]+)?\s+)?are\s+(he|she|it)\b/.test(lower)) {
    pushGrammar({
      code: 'subject_aux',
      message: 'Use "is" instead of "are" with he/she/it.',
      penalty: 20,
    });
  }

  // 3f) Missing auxiliary after Wh-word (+ optional noun): "Why you sleep late?" / "What time you wake up?"
  if (!caughtAuxOverlap && gate.questionKind === 'wh' && words.length >= 4) {
    const first = words[0];
    const second = words[1];
    const third = words[2];
    const fourth = words[3];
    const missingDirect =
      first !== 'who' &&
      LIKELY_SUBJECT_PRONOUNS.has(second) &&
      !ALL_AUX.has(second) &&
      !second.endsWith('s');
    const missingAfterNoun =
      (first === 'what' || first === 'which' || first === 'how') &&
      !ALL_AUX.has(second) &&
      !LIKELY_SUBJECT_PRONOUNS.has(second) &&
      LIKELY_SUBJECT_PRONOUNS.has(third) &&
      Boolean(fourth) &&
      !ALL_AUX.has(third);

    if (missingDirect) {
      pushGrammar({
        code: 'missing_aux',
        message: `Add "${hasPastCue ? 'did' : 'do'}" after "${first}" (e.g. "${first} ${hasPastCue ? 'did' : 'do'} ${second}...").`,
        penalty: 22,
      });
    } else if (missingAfterNoun) {
      pushGrammar({
        code: 'missing_aux',
        message: `Add "${hasPastCue ? 'did' : 'do'}" before "${third}" (e.g. "${first} ${second} ${hasPastCue ? 'did' : 'do'} ${third}...").`,
        penalty: 22,
      });
    }
  }

  // 3f-2) Missing subject pronoun after leading auxiliary ("Do like to park...?", "Can help me...?")
  if (words.length >= 3 && (AUX_DO.has(words[0]) || AUX_MODAL.has(words[0]))) {
    const auxLead = words[0];
    const second = words[1];
    if (
      !LIKELY_SUBJECT_PRONOUNS.has(second) &&
      !['not', 'people', 'everyone', 'anyone', 'someone', 'friends', 'students', 'kids', 'children', 'there', 'this', 'that', 'these', 'those', 'your', 'my', 'our', 'their', 'his', 'her', 'the', 'a', 'an'].includes(second) &&
      (LIKELY_BASE_VERBS.has(second) || second in NOUN_TO_VERB_TRAP)
    ) {
      pushGrammar({
        code: 'missing_subject',
        message: `Add "you" after "${auxLead}" (e.g. "${auxLead[0].toUpperCase() + auxLead.slice(1)} you ${second}...").`,
        penalty: 20,
        suggestion: `${auxLead} ${second} -> ${auxLead} you ${second}`,
      });
    }
  }

  if (!gate.hasQuestionSyntax) {
    pushGrammar({
      code: 'syntax',
      message: 'Frame your sentence as a direct question.',
      penalty: 25,
    });
  }

  // 3g) Collocation, Preposition & Article Engine (~55 real learner errors, includes "what type coffee" -> add "of")
  const collocationRes = auditCollocations(correctedText);
  const collocationFixes: CollocationIssue[] = collocationRes.issues;
  for (const cf of collocationFixes) {
    const isMissingOf = /\b(what|which)\s+(type|kind|sort)\s+/i.test(cf.wrong);
    const isExtraArticle = /\b(what|which)\s+the\s+/i.test(cf.wrong);
    pushGrammar({
      code: isExtraArticle ? 'extra_article' : isMissingOf ? 'missing_preposition' : 'collocation',
      message: cf.message,
      penalty: cf.penalty,
      suggestion: `${cf.wrong} -> ${cf.fix}`,
    });
  }

  // Double-aux density penalty ("What time is it you...")
  const earlyAuxCount = words.slice(0, 6).filter((w) => ALL_AUX.has(w)).length;
  if (earlyAuxCount >= 2 && !caughtAuxOverlap && !/\b(do|does|did)\s+you\s+have\s+to\b/.test(lower) && !/\bwould\s+you\s+have\b/.test(lower)) {
    pushGrammar({
      code: 'aux_overlap',
      message: 'Too many helper verbs together — simplify the question structure.',
      penalty: 16,
    });
  }

  // 4) Honesty Cap Formula (Revision 25A.3)
  // S_write = clamp(100 - 22*E_pos - 16*E_grammar - 12*E_spell - 10*E_colloc - 8*E_punct, 0, 100)
  const ePos = grammarIssues.filter((i) => i.code === 'pos_verb_slot').length;
  const eGrammar = grammarIssues.filter(
    (i) =>
      i.code === 'aux_overlap' ||
      i.code === 'tense_mismatch' ||
      i.code === 'missing_aux' ||
      i.code === 'missing_subject' ||
      i.code === 'extra_article' ||
      i.code === 'bad_verb_form' ||
      i.code === 'subject_aux' ||
      i.code === 'duplicate_word' ||
      i.code === 'syntax'
  ).length;
  const eSpell = typoCount;
  const eColloc = collocationFixes.length;
  const ePunct = grammarIssues.filter((i) => i.code === 'mechanics').length;
  const eTotal = ePos + eGrammar + eSpell + eColloc + ePunct;

  const grammarScore = Math.round(clamp(grammar, 15, 100));
  const mechanicsScore = Math.round(clamp(mechanics, 20, 100));
  const uniqueCount = new Set(words).size;
  const typeTokenRatio = words.length > 0 ? Number((uniqueCount / words.length).toFixed(2)) : 0;

  let rawScore =
    100 - 22 * ePos - 16 * eGrammar - 12 * eSpell - 10 * eColloc - 8 * ePunct;
  if (eGrammar >= 2) {
    rawScore = Math.min(rawScore, grammarScore + 12);
  }
  if (typeTokenRatio < 0.6) rawScore -= 6;
  // Integrity Cap Law: ANY error strictly prevents 100% and caps WRITE <= 88%
  if (eTotal > 0) {
    rawScore = Math.min(rawScore, 88);
  }
  const score = Math.round(clamp(rawScore, 10, 100));

  // 5) Build crisp 1-line Suggested Upgrade sentence
  let upgraded = collocationRes.upgradedText || correctedText;
  if (posTrapFix) {
    upgraded = upgraded.replace(
      new RegExp(`\\b${posTrapFix.wrote}\\b`, 'i'),
      posTrapFix.fix
    );
  }
  const smartRewrite = buildSuggestedFix(upgraded, words, grammarIssues);
  if (smartRewrite && /\?$/.test(smartRewrite) && smartRewrite.split(/\s+/).length >= 4 && !smartRewrite.includes('->')) {
    upgraded = smartRewrite;
  } else {
    upgraded = upgraded.trim().replace(/\s+\?/g, '?');
    if (upgraded && !upgraded.endsWith('?')) upgraded += '?';
    if (upgraded && /^[a-z]/.test(upgraded)) upgraded = upgraded[0].toUpperCase() + upgraded.slice(1);
  }

  const normalizedOrig = trimmed.replace(/\s+/g, ' ').trim();
  const suggestedUpgrade =
    eTotal > 0 && upgraded && upgraded.toLowerCase() !== normalizedOrig.toLowerCase()
      ? upgraded
      : eTotal > 0 && smartRewrite && smartRewrite.includes('?')
      ? smartRewrite
      : null;

  const suggestedFix = suggestedUpgrade || smartRewrite || null;

  return {
    score,
    grammarScore,
    spellingScore: Math.round(spellingScore),
    mechanicsScore,
    typeTokenRatio,
    grammarIssues,
    issues: grammarIssues.map((i) => i.message),
    misspelledWords: Array.from(misspelled),
    spellingFixes,
    collocationFixes,
    correctedTokens,
    correctedText,
    suggestedFix,
    suggestedUpgrade,
  };
}
