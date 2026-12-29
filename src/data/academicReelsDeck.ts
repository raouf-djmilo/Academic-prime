// Academic Reels Curated Deck & Deterministic Mixer (v44.2)
// - Loaded strictly inside lazy AcademicReelsView chunk (0 bytes in index.js / CoursesHub)
// - Interleaves original Band 5 -> Band 8 cards, Quick Quizzes, and live Free External media
// - Zero AI cost, zero scraping, zero http:// URLs, zero full transcripts
import type {
  MediaAudioEpisode,
  MediaIndexPayload,
  MediaVideoItem,
} from '../types/mediaLibrary';

export type ReelFilter = 'mix' | 'band8' | 'quiz' | 'audio' | 'video';

export interface ReelVocabPayload {
  word: string;
  pos: string;
  ipa: string;
  bandLevel: string;
  meaningEn: string;
  meaningAr: string;
  example: string;
  collocation: string;
}

export interface BandUpgradeReelSlide {
  id: string;
  kind: 'band_upgrade';
  skill: 'writing' | 'speaking' | 'listening' | 'vocab';
  courseSlug: string;
  courseTitle: string;
  hook: string;
  weak: string;
  strong: string;
  why: string;
  vocab: ReelVocabPayload;
}

export interface QuizReelSlide {
  id: string;
  kind: 'quiz';
  skill: 'writing' | 'speaking' | 'listening' | 'vocab';
  courseSlug: string;
  courseTitle: string;
  prompt: string;
  options: [string, string, string];
  correctIndex: number;
  explanation: string;
  vocab?: ReelVocabPayload;
}

export interface AudioReelSlide {
  id: string;
  kind: 'audio';
  episode: MediaAudioEpisode;
  isFree: true;
  isExternal: true;
}

export interface VideoReelSlide {
  id: string;
  kind: 'video';
  video: MediaVideoItem;
  isFree: true;
  isExternal: true;
}

export type AcademicReelSlide =
  | BandUpgradeReelSlide
  | QuizReelSlide
  | AudioReelSlide
  | VideoReelSlide;

export const INTERNAL_COURSE_SLUGS = [
  'ielts-task2-blueprint',
  'speaking-fluency-pack',
  'ielts-listening-traps-pro',
  'ielts-band8-masterclass',
] as const;

export const BAND_UPGRADE_REELS: BandUpgradeReelSlide[] = [
  {
    id: 'b8-task2-thesis',
    kind: 'band_upgrade',
    skill: 'writing',
    courseSlug: 'ielts-task2-blueprint',
    courseTitle: 'IELTS Task 2 Essay Blueprint',
    hook: 'Make your essay position unmistakable in sentence two.',
    weak: 'Technology has good things and bad things for students.',
    strong: 'While digital tools broaden access to knowledge, unchecked screen time substantially undermines deep concentration.',
    why: 'Replaces vague wording ("good/bad things") with a precise concessive clause and academic collocation.',
    vocab: {
      word: 'undermine',
      pos: 'verb',
      ipa: '/ˌʌn.dəˈmaɪn/',
      bandLevel: 'Band 7.5',
      meaningEn: 'To gradually weaken or reduce the effectiveness of something.',
      meaningAr: 'يُضعِف أو يقوّض تدريجياً',
      example: 'Frequent notifications can undermine sustained academic reading.',
      collocation: 'undermine concentration',
    },
  },
  {
    id: 'b8-speaking-buytime',
    kind: 'band_upgrade',
    skill: 'speaking',
    courseSlug: 'speaking-fluency-pack',
    courseTitle: 'Speaking Part 2 Fluency Pack',
    hook: 'Replace silence with a natural framing phrase in Part 3.',
    weak: 'Umm... I think maybe cities will change... I do not know.',
    strong: 'That is a nuanced issue; looking ahead, I would anticipate far greener transit networks reshaping daily commutes.',
    why: 'Buys thinking time naturally while signaling lexical range and future speculation.',
    vocab: {
      word: 'nuanced',
      pos: 'adj',
      ipa: '/ˈnjuː.ɑːnst/',
      bandLevel: 'Band 8.0',
      meaningEn: 'Showing subtle distinctions or careful balance rather than simple extremes.',
      meaningAr: 'دقيق ومتوازن بتفاصيل متعدّدة',
      example: 'Examiners reward nuanced responses that acknowledge trade-offs.',
      collocation: 'a nuanced issue',
    },
  },
  {
    id: 'b8-writing-cause',
    kind: 'band_upgrade',
    skill: 'writing',
    courseSlug: 'ielts-task2-blueprint',
    courseTitle: 'IELTS Task 2 Essay Blueprint',
    hook: 'Upgrade repetitive "because of" in body paragraphs.',
    weak: 'Traffic is very bad because of too many people buying cars.',
    strong: 'Chronic urban congestion largely stems from a rapid surge in private vehicle ownership.',
    why: 'Shifts informal phrasing into crisp noun-phrase nominalization favored by Band 8 descriptors.',
    vocab: {
      word: 'congestion',
      pos: 'noun',
      ipa: '/kənˈdʒes.tʃən/',
      bandLevel: 'Band 7.0',
      meaningEn: 'Extreme crowding or blockage of roads or transport systems.',
      meaningAr: 'ازدحام مروري شديد',
      example: 'Subsidized rail passes help ease peak-hour congestion.',
      collocation: 'chronic urban congestion',
    },
  },
  {
    id: 'b8-listening-signpost',
    kind: 'band_upgrade',
    skill: 'listening',
    courseSlug: 'ielts-listening-traps-pro',
    courseTitle: 'IELTS Listening Traps Pro',
    hook: 'Catch the speaker correction trap before writing your answer.',
    weak: 'First heard: "Room 204" — wrote it immediately and stopped listening.',
    strong: 'Wait past "actually / rather / we had to switch to..." — write only the final confirmed room.',
    why: 'Section 1 and Section 2 routinely introduce a distractor before pivoting with a contrast marker.',
    vocab: {
      word: 'pivot',
      pos: 'verb',
      ipa: '/ˈpɪv.ət/',
      bandLevel: 'Band 7.5',
      meaningEn: 'To shift direction or change to a new point during a talk.',
      meaningAr: 'يتحوّل إلى نقطة أو اتجاه آخر',
      example: 'Speakers often pivot with "however" right before the real answer.',
      collocation: 'pivot to a new detail',
    },
  },
  {
    id: 'b8-speaking-habit',
    kind: 'band_upgrade',
    skill: 'speaking',
    courseSlug: 'speaking-fluency-pack',
    courseTitle: 'Speaking Part 2 Fluency Pack',
    hook: 'Stop saying "always" or "very often" in Part 1.',
    weak: 'I very often read books before I go to sleep.',
    strong: 'I have a habit of unwinding with a few chapters of non-fiction before bed.',
    why: 'Adds natural aspect ("have a habit of") and a high-value phrasal verb ("unwind").',
    vocab: {
      word: 'unwind',
      pos: 'verb',
      ipa: '/ʌnˈwaɪnd/',
      bandLevel: 'Band 7.0',
      meaningEn: 'To relax after a demanding period of work or study.',
      meaningAr: 'يسترخي بعد تعب أو دراسة',
      example: 'A short evening walk helps me unwind after long revisions.',
      collocation: 'unwind after work',
    },
  },
  {
    id: 'b8-masterclass-hedge',
    kind: 'band_upgrade',
    skill: 'writing',
    courseSlug: 'ielts-band8-masterclass',
    courseTitle: 'IELTS Band 8 Masterclass',
    hook: 'Hedge absolute claims so your argument sounds academic.',
    weak: 'Remote work destroys teamwork in every company.',
    strong: 'Remote arrangements can occasionally erode spontaneous collaboration unless teams establish clear rituals.',
    why: 'Academic writing avoids sweeping absolutes and pairs modal hedging with precise verbs.',
    vocab: {
      word: 'erode',
      pos: 'verb',
      ipa: '/ɪˈrəʊd/',
      bandLevel: 'Band 8.0',
      meaningEn: 'To gradually diminish trust, quality, or capability over time.',
      meaningAr: 'يتآكل أو يتراجع تدريجياً',
      example: 'Unclear feedback loops can erode learner motivation.',
      collocation: 'erode collaboration',
    },
  },
  {
    id: 'b8-writing-example',
    kind: 'band_upgrade',
    skill: 'writing',
    courseSlug: 'ielts-task2-blueprint',
    courseTitle: 'IELTS Task 2 Essay Blueprint',
    hook: 'Make Task 2 examples concrete instead of hypothetical.',
    weak: 'For example, a survey showed 90% of people like parks.',
    strong: 'In densely built cities such as Tokyo, pocket parks measurably relieve heat stress and encourage daily walking.',
    why: 'Specific, plausible illustrations beat invented percentages every time in Task Response.',
    vocab: {
      word: 'measurably',
      pos: 'adv',
      ipa: '/ˈmeʒ.ər.ə.bli/',
      bandLevel: 'Band 8.0',
      meaningEn: 'To an extent that can be clearly observed or assessed.',
      meaningAr: 'بشكل ملموس وقابل للقياس',
      example: 'Spaced repetition measurably improves long-term recall.',
      collocation: 'measurably improve',
    },
  },
  {
    id: 'b8-listening-paraphrase',
    kind: 'band_upgrade',
    skill: 'listening',
    courseSlug: 'ielts-listening-traps-pro',
    courseTitle: 'IELTS Listening Traps Pro',
    hook: 'Expect synonyms, never exact words, in Section 3.',
    weak: 'Scanning audio only for the printed word "expensive".',
    strong: 'Listening for paraphrases: "costly", "exceeds our budget", or "out of our price range".',
    why: 'Section 3 multiple-choice questions intentionally mask correct answers through lexical paraphrasing.',
    vocab: {
      word: 'prohibitive',
      pos: 'adj',
      ipa: '/prəˈhɪb.ɪ.tɪv/',
      bandLevel: 'Band 8.0',
      meaningEn: 'So expensive or restrictive that it prevents people from buying or participating.',
      meaningAr: 'مرتفع التكلفة إلى حدّ المنع',
      example: 'Housing costs remain prohibitive for many first-time graduates.',
      collocation: 'prohibitive cost',
    },
  },
  {
    id: 'b8-speaking-place',
    kind: 'band_upgrade',
    skill: 'speaking',
    courseSlug: 'speaking-fluency-pack',
    courseTitle: 'Speaking Part 2 Fluency Pack',
    hook: 'Paint atmosphere instead of calling a place "nice".',
    weak: 'The library is a very nice and quiet place to study.',
    strong: 'The reading hall has a calm, sunlit atmosphere that immediately pulls you into focused study.',
    why: 'Sensory modifiers lift Fluency and Lexical Resource without sounding memorized.',
    vocab: {
      word: 'serene',
      pos: 'adj',
      ipa: '/səˈriːn/',
      bandLevel: 'Band 7.5',
      meaningEn: 'Calm, peaceful, and undisturbed.',
      meaningAr: 'هادئ ومريح للأعصاب',
      example: 'Early mornings offer a serene window for deep writing practice.',
      collocation: 'a serene atmosphere',
    },
  },
  {
    id: 'b8-masterclass-cohesion',
    kind: 'band_upgrade',
    skill: 'writing',
    courseSlug: 'ielts-band8-masterclass',
    courseTitle: 'IELTS Band 8 Masterclass',
    hook: 'Drop mechanical "Firstly / Secondly / Moreover" at every start.',
    weak: 'Moreover, schools need labs. Furthermore, teachers need training.',
    strong: 'Beyond laboratory funding, sustained teacher training determines whether new equipment actually raises scores.',
    why: 'Referencing previous ideas lexically reads effortlessly compared to stacked linker words.',
    vocab: {
      word: 'sustained',
      pos: 'adj',
      ipa: '/səˈsteɪnd/',
      bandLevel: 'Band 7.5',
      meaningEn: 'Continuing steadily over a long period of time.',
      meaningAr: 'مستمر ومُثابَر عليه',
      example: 'Band 8 gains rely on sustained daily speaking practice.',
      collocation: 'sustained progress',
    },
  },
];

export const QUICK_QUIZ_REELS: QuizReelSlide[] = [
  {
    id: 'qz-task2-wordcount',
    kind: 'quiz',
    skill: 'writing',
    courseSlug: 'ielts-task2-blueprint',
    courseTitle: 'IELTS Task 2 Essay Blueprint',
    prompt: 'Which opener best replaces "Nowadays, many people think..." in Task 2?',
    options: [
      'A growing number of commentators contend that...',
      'Today, lots of guys believe that...',
      'In this essay I will write about people thinking...',
    ],
    correctIndex: 0,
    explanation: 'Formal stance verbs ("contend that") elevate register immediately without sounding scripted.',
    vocab: {
      word: 'contend',
      pos: 'verb',
      ipa: '/kənˈtend/',
      bandLevel: 'Band 8.0',
      meaningEn: 'To assert or argue a position formally.',
      meaningAr: 'يجادل أو يؤكّد رأياً بأسلوب رسمي',
      example: 'Educators contend that feedback timing matters more than volume.',
      collocation: 'commentators contend that',
    },
  },
  {
    id: 'qz-listening-numbers',
    kind: 'quiz',
    skill: 'listening',
    courseSlug: 'ielts-listening-traps-pro',
    courseTitle: 'IELTS Listening Traps Pro',
    prompt: 'A speaker says: "We booked Tuesday... wait, the venue is closed Tuesday, so Wednesday works." What do you write?',
    options: ['Tuesday', 'Tuesday / Wednesday', 'Wednesday'],
    correctIndex: 2,
    explanation: 'Always record only the final corrected booking; writing both loses the mark.',
  },
  {
    id: 'qz-speaking-extend',
    kind: 'quiz',
    skill: 'speaking',
    courseSlug: 'speaking-fluency-pack',
    courseTitle: 'Speaking Part 2 Fluency Pack',
    prompt: 'In Speaking Part 1, "Do you enjoy cooking?" — which structure scores higher?',
    options: [
      'Yes, I like cooking. It is good.',
      'Fairly well — I enjoy quick weekday meals, though I leave elaborate dishes for weekends.',
      'Yes, cooking is a very important activity for all human beings.',
    ],
    correctIndex: 1,
    explanation: 'A natural 2-clause contrast sounds authentic and demonstrates flexible grammar.',
  },
  {
    id: 'qz-collocation-impact',
    kind: 'quiz',
    skill: 'vocab',
    courseSlug: 'ielts-band8-masterclass',
    courseTitle: 'IELTS Band 8 Masterclass',
    prompt: 'Choose the most accurate academic collocation:',
    options: [
      'make a strong impact on',
      'do a big impact to',
      'build a heavy impact for',
    ],
    correctIndex: 0,
    explanation: '"Impact" pairs naturally with "have/make ... on".',
    vocab: {
      word: 'profound',
      pos: 'adj',
      ipa: '/prəˈfaʊnd/',
      bandLevel: 'Band 8.0',
      meaningEn: 'Very deep, significant, or far-reaching.',
      meaningAr: 'عميق وبالغ الأثر',
      example: 'Early reading habits have a profound impact on vocabulary.',
      collocation: 'a profound impact on',
    },
  },
  {
    id: 'qz-writing-cohesion',
    kind: 'quiz',
    skill: 'writing',
    courseSlug: 'ielts-band8-masterclass',
    courseTitle: 'IELTS Band 8 Masterclass',
    prompt: 'When is a Task 2 conclusion strongest?',
    options: [
      'When it introduces a brand-new third argument',
      'When it paraphrases your thesis and sums up main pillars',
      'When it copies the introduction word for word',
    ],
    correctIndex: 1,
    explanation: 'Never introduce new claims in the conclusion; restate your position cleanly in fresh phrasing.',
  },
  {
    id: 'qz-listening-plural',
    kind: 'quiz',
    skill: 'listening',
    courseSlug: 'ielts-listening-traps-pro',
    courseTitle: 'IELTS Listening Traps Pro',
    prompt: 'Prompt reads: "Bring your ____ to registration." Audio says "bring your passports." What is graded correct?',
    options: ['passport', 'passports', 'passport or passports'],
    correctIndex: 1,
    explanation: 'Singular/plural mismatches cost easy marks in gap-fill Listening questions.',
  },
];

const YOUTUBE_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

function isSafeHttps(raw?: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:') return false;
    if (u.username || u.password) return false;
    if (u.port && u.port !== '443') return false;
    const h = u.hostname.toLowerCase();
    if (
      h === 'localhost' ||
      h.endsWith('.local') ||
      h.endsWith('.internal') ||
      h === '127.0.0.1' ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Pure deterministic mixer building Academic Reels without AI or duplicate adjacent kinds/IDs.
 */
export function buildAcademicReelsDeck(
  mediaIndex: MediaIndexPayload | null,
  filter: ReelFilter = 'mix'
): AcademicReelSlide[] {
  const safeAudioSlides: AudioReelSlide[] = (mediaIndex?.audioEpisodes || [])
    .filter((ep) => ep && ep.kind === 'audio' && isSafeHttps(ep.directAudioUrl))
    .slice(0, 16)
    .map((ep) => ({
      id: `aud-${ep.id}`,
      kind: 'audio' as const,
      episode: {
        ...ep,
        summary: String(ep.summary || '').slice(0, 280),
        isFree: true,
        isExternal: true,
      },
      isFree: true,
      isExternal: true,
    }));

  const safeVideoSlides: VideoReelSlide[] = (mediaIndex?.videoItems || [])
    .filter((v) => v && v.kind === 'video' && YOUTUBE_ID_RE.test(String(v.videoId || '')))
    .slice(0, 16)
    .map((v) => ({
      id: `vid-${v.id}`,
      kind: 'video' as const,
      video: {
        ...v,
        summary: String(v.summary || '').slice(0, 280),
        sourceUrl: isSafeHttps(v.sourceUrl) ? v.sourceUrl : `https://www.youtube.com/watch?v=${v.videoId}`,
        isFree: true,
        isExternal: true,
      },
      isFree: true,
      isExternal: true,
    }));

  if (filter === 'band8') return [...BAND_UPGRADE_REELS];
  if (filter === 'quiz') return [...QUICK_QUIZ_REELS];
  if (filter === 'audio') return safeAudioSlides;
  if (filter === 'video') return safeVideoSlides;

  // Deterministic round-robin interleaving across all 4 queues so adjacent slides never repeat kind or id
  const queues: AcademicReelSlide[][] = [
    [...BAND_UPGRADE_REELS],
    safeAudioSlides,
    [...QUICK_QUIZ_REELS],
    safeVideoSlides,
  ].filter((q) => q.length > 0);

  const mixed: AcademicReelSlide[] = [];
  const seenIds = new Set<string>();
  let progress = true;
  let round = 0;

  while (progress) {
    progress = false;
    for (let qi = 0; qi < queues.length; qi += 1) {
      const q = queues[qi];
      if (round >= q.length) continue;
      progress = true;
      const item = q[round];
      if (seenIds.has(item.id)) continue;
      const prev = mixed[mixed.length - 1];
      if (prev && prev.kind === item.kind) continue;
      seenIds.add(item.id);
      mixed.push(item);
    }
    round += 1;
  }

  return mixed;
}
