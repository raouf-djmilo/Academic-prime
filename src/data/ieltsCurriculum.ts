import {
  PeerSpeakingSubmission,
  ShadowingSentence,
  SpeakingCueCard,
  SrsCard,
  UnitModule,
  UserProgressState,
} from '../types/ielts';
import { EDU_WORK_UNITS } from './units/eduWorkUnits';
import { EXTENDED_UNITS } from './units/extendedUnits';
import { LISTENING_PACKS } from './listeningPacks';
import {
  CORE_LISTENING_META,
  LISTENING_BONUS_PACKS,
  LISTENING_DICTATION_PACKS,
} from './listeningBonusPacks';
import listeningManifestRaw from './listeningAudioManifest.json';
import { READING_PACKS } from './readingPacks';
import { CORE_READING_META, READING_BONUS_PACKS } from './readingBonusPacks';

type ManifestSegments = Record<
  string,
  { segments?: { startSec: number; endSec: number }[] }
>;
const MANIFEST_SEGMENTS = listeningManifestRaw as ManifestSegments;

const UNIT_ONE: UnitModule[] = [
  {
    id: 'unit-1',
    number: 1,
    icon: '',
    categoryLabel: 'Urban Life',
    title: 'Urban Mobility & Transport',
    subtitle: 'Commuting, tickets & transit',
    themeColor: '#1CB0F6',
    themeLip: '#1899D6',
    examSkills: {
      listening: 'Price & Number Traps',
      reading: 'TFNG Basics',
      writing: 'Task 1 Intro',
      speaking: 'Part 1 Routine',
    },
    guidebookGrammarTitle: 'Comparative Structures & Prepositions of Transit',
    guidebookGrammarRule:
      'In IELTS Part 1 & Writing Task 1, use "far more efficient than", "considerably cheaper", and accurate prepositions: "on the underground", "by tram", "commute to work".',
    guidebookDistractors: [
      'Price Revisions: Speakers often quote the full fare (£94) before revealing a student discount (£68).',
      'Service Exceptions: Phrases like "except for" or "excluded" at the end of a sentence eliminate one option.',
    ],
    guidebookConnectors: ['Consequently', 'Furthermore', 'On the other hand', 'Whereas', 'In addition'],
    guidebookVocab: [
      {
        word: 'Congestion',
        ipa: '/kənˈdʒes.tʃən/',
        pos: 'noun',
        bandLevel: 'Band 7.0',
        meaningAr: 'ازدحام مروري شديد',
        meaningEn: 'Extreme crowding of vehicles on roads.',
        collocation: 'alleviate traffic congestion',
        example: 'Dedicated bus lanes significantly alleviate peak-hour traffic congestion.',
      },
      {
        word: 'Commute',
        ipa: '/kəˈmjuːt/',
        pos: 'verb / noun',
        bandLevel: 'Band 6.5',
        meaningAr: 'التنقل اليومي للعمل أو الدراسة',
        meaningEn: 'Travel regularly between home and work or university.',
        collocation: 'daily commute',
        example: 'Over 60% of residents commute to the city centre by rail.',
      },
      {
        word: 'Infrastructure',
        ipa: '/ˈɪn.frə.strʌk.tʃər/',
        pos: 'noun',
        bandLevel: 'Band 7.5',
        meaningAr: 'البنية التحتية (طرق، سكك، محطات)',
        meaningEn: 'Basic physical systems needed for a city or country to run.',
        collocation: 'invest in transport infrastructure',
        example: 'Modernising railway infrastructure encourages drivers to abandon private cars.',
      },
      {
        word: 'Reliable',
        ipa: '/rɪˈlaɪ.ə.bəl/',
        pos: 'adj',
        bandLevel: 'Band 6.5',
        meaningAr: 'موثوق ومنتظم المواعيد',
        meaningEn: 'Consistently punctual and dependable.',
        collocation: 'a reliable metro network',
        example: 'Punctual departure times make the tram a reliable alternative.',
      },
    ],
    listening: {
      title: 'Section 1: Central Station Travel Pass',
      accentLabel: 'British English (UK)',
      accentLang: 'en-GB',
      telegramFileKey: 'tg_audio_unit1_sec1_pass',
      context: 'A university student asks a station clerk about a monthly travel card and off-peak discounts.',
      transcript: [
        {
          speaker: 'Clerk',
          line: 'Good morning, Central Transport Desk. How can I help you today?',
        },
        {
          speaker: 'Student',
          line: 'Hi! I just started my postgraduate course and I need an affordable monthly travel pass for Zones 1 to 3.',
        },
        {
          speaker: 'Clerk',
          line: 'Certainly. With a valid student ID, the standard monthly card drops from 94 pounds to 68 pounds.',
        },
        {
          speaker: 'Student',
          line: 'That sounds great. Does it cover both the underground trains and night buses?',
        },
        {
          speaker: 'Clerk',
          line: 'Yes, it includes unlimited tram and metro rides, plus all night buses. Just remember the Express Airport Shuttle is excluded.',
        },
      ],
      questions: [
        {
          id: 'u1-l1',
          type: 'mcq',
          prompt: 'How much does the student pay per month after the discount?',
          options: ['£94', '£68', '£78', '£64'],
          correctAnswer: '£68',
          hint: 'Listen carefully for the reduced price with a student ID.',
          explanation: 'The clerk quotes the full standard fare (£94) first as a distractor, then confirms £68 after the student discount.',
          distractorTrap: {
            decoy: '£94 full fare',
            trueValue: '£68 student discount',
            transcriptDecoyPhrase: '94 pounds',
            transcriptAnswerPhrase: '68 pounds',
          },
        },
        {
          id: 'u1-l2',
          type: 'mcq',
          prompt: 'Which service is NOT included in the travel pass?',
          options: ['Underground trains', 'Tram rides', 'Night buses', 'Express Airport Shuttle'],
          correctAnswer: 'Express Airport Shuttle',
          hint: 'Watch out for the distractor at the end of the clerk’s reply.',
          explanation: 'IELTS Section 1 loves end-of-sentence exceptions: tram, metro, and night buses are included, but Express Airport Shuttle is excluded.',
          distractorTrap: {
            decoy: 'Unlimited tram, metro & night buses',
            trueValue: 'Express Airport Shuttle (excluded)',
            transcriptDecoyPhrase: 'unlimited tram and metro rides, plus all night buses',
            transcriptAnswerPhrase: 'Express Airport Shuttle is excluded',
          },
        },
      ],
    },
    reading: {
      title: 'Why Free Public Transit Changes City Habits',
      sourceLabel: 'IELTS Academic Reading · 145 words',
      wordCount: 145,
      paragraphs: [
        'In 2013, Tallinn became the first European capital to abolish fares on its entire municipal bus and tram network for registered residents. City planners initially expected a dramatic decline in private car ownership, yet early data revealed a more nuanced outcome.',
        'Within the first two years, public transit ridership increased by 14%, largely because pedestrians began taking short bus trips instead of walking. Private vehicle journeys dropped by only 5%, demonstrating that price alone rarely persuades committed motorists to switch.',
        'However, when Tallinn combined free fares with dedicated bus lanes and real-time digital timetables, commuter satisfaction rose sharply. Transport economists now conclude that punctuality and reliable infrastructure outweigh ticket subsidies when transforming urban mobility.',
      ],
      questions: [
        {
          id: 'u1-r1',
          type: 'tfng',
          prompt: 'Tallinn eliminated public transit fees for all tourists visiting the city in 2013.',
          options: ['TRUE', 'FALSE', 'NOT GIVEN'],
          correctAnswer: 'FALSE',
          evidenceQuote: 'abolish fares on its entire municipal bus and tram network for registered residents.',
          explanation: 'The passage specifies "for registered residents", contradicting "all tourists".',
        },
        {
          id: 'u1-r2',
          type: 'tfng',
          prompt: 'Ticket prices are less decisive than service reliability for changing commuter habits.',
          options: ['TRUE', 'FALSE', 'NOT GIVEN'],
          correctAnswer: 'TRUE',
          evidenceQuote: 'punctuality and reliable infrastructure outweigh ticket subsidies when transforming urban mobility.',
          explanation: '"Outweigh ticket subsidies" directly matches "less decisive than service reliability".',
        },
      ],
    },
    writing: {
      id: 'u1-w1',
      taskType: 'Task 2',
      prompt:
        'Upgrade this Band 5.0 response into a cohesive Band 7.5+ paragraph explaining why cities should invest in public transport.',
      weakSentence:
        'Many people drive cars every day and this makes big traffic. Governments must make more buses and trains so people stop driving cars and the air gets better.',
      targetConnectors: ['Consequently', 'Furthermore', 'However', 'Therefore'],
      targetAcademicWords: ['infrastructure', 'congestion', 'commute', 'sustainable', 'emissions'],
      band8Model:
        'Private vehicle dependency has generated severe traffic congestion across major cities. Consequently, governments should invest in reliable railway infrastructure so residents can commute comfortably. Furthermore, expanding electric bus fleets offers a sustainable solution that substantially reduces carbon emissions.',
      minWords: 28,
      checklist: [
        'Write at least 28 words',
        'Include 1+ cohesive connector (e.g. Consequently, Furthermore)',
        'Use 2+ academic words (infrastructure, congestion, commute, sustainable)',
        'Write 2 or more well-punctuated sentences',
      ],
    },
    speaking: [
      {
        id: 'u1-s1',
        part: 'Part 1',
        question: 'How do you usually travel around your city, and why?',
        band8Sample:
          'I predominantly rely on the tram network to commute to university because it is far more reliable than driving during rush hour, and it helps me avoid severe traffic congestion.',
        keyPhrases: ['predominantly', 'commute', 'reliable', 'congestion'],
        targetWpm: [115, 150],
      },
    ],
    checkpointQuestions: [
      {
        id: 'u1-cp1',
        skill: 'listening',
        prompt: 'What is a classic IELTS Section 1 trap when listening for prices or times?',
        options: [
          'The speaker corrects or narrows down the price right after mentioning the standard fee',
          'Prices are always spoken twice slowly',
          'Discounts are never tested in Section 1',
        ],
        correctAnswer: 'The speaker corrects or narrows down the price right after mentioning the standard fee',
        explanation: 'IELTS speakers frequently state a general figure first, then qualify it with a discount or exception.',
      },
      {
        id: 'u1-cp2',
        skill: 'reading',
        prompt: 'Choose the best Band 7.5 academic collocation: "Dedicated lanes help ____ traffic congestion."',
        options: ['alleviate', 'make smaller', 'do away', 'drop down'],
        correctAnswer: 'alleviate',
        explanation: '"Alleviate traffic congestion" is a high-scoring natural academic collocation.',
      },
      {
        id: 'u1-cp3',
        skill: 'writing',
        prompt: 'Which sentence uses a Band 8 cohesive transition properly?',
        options: [
          'Bus fares were removed; consequently, short-distance ridership rose by 14%.',
          'Bus fares were removed and so also ridership went up.',
          'Because bus fares were removed, so ridership rose.',
        ],
        correctAnswer: 'Bus fares were removed; consequently, short-distance ridership rose by 14%.',
        explanation: 'Avoid double conjunctions ("Because ... so") and use a semicolon before conjunctive adverbs like "consequently".',
      },
    ],
  },
];

export const UNIT_MODULES: UnitModule[] = [
  ...UNIT_ONE,
  ...EDU_WORK_UNITS,
  ...EXTENDED_UNITS,
].map((unit) => {
  const baseListening = LISTENING_PACKS[unit.id] || unit.listening;
  const segs = MANIFEST_SEGMENTS[unit.id]?.segments || [];
  const withTimings = (q: typeof baseListening.questions[number]) => {
    const seg = typeof q.turnIndex === 'number' ? segs[q.turnIndex] : undefined;
    return seg
      ? { ...q, proofStartSec: seg.startSec, proofEndSec: seg.endSec }
      : q;
  };
  return {
    ...unit,
    listening: {
      ...baseListening,
      questions: baseListening.questions.map((q) => {
        const meta = CORE_LISTENING_META[q.id];
        return withTimings(
          meta
            ? {
                ...q,
                trapType: meta.trapType,
                focusCue: meta.focusCue,
                turnIndex: meta.turnIndex,
                testedFactKey: meta.testedFactKey,
                proofQuote: meta.proofQuote,
              }
            : q
        );
      }),
      bonusQuestions: (LISTENING_BONUS_PACKS[unit.id] || []).map(withTimings),
      dictationItems: LISTENING_DICTATION_PACKS[unit.id] || [],
    },
    reading: (() => {
      const baseReading = READING_PACKS[unit.id] || unit.reading;
      return {
        ...baseReading,
        questions: baseReading.questions.map((q) => {
          const meta = CORE_READING_META[q.id];
          return meta
            ? {
                ...q,
                trapType: meta.trapType,
                testedFactKey: meta.testedFactKey,
                nearestPara: q.nearestPara || meta.nearestPara,
                missingDetailNote: q.missingDetailNote || meta.missingDetailNote,
                contrastPair: q.contrastPair || meta.contrastPair,
              }
            : q;
        }),
        bonusQuestions: READING_BONUS_PACKS[unit.id] || [],
      };
    })(),
  };
});

export const INITIAL_SRS_CARDS: SrsCard[] = [
  {
    id: 'srs-1',
    word: 'Mitigate',
    ipa: '/ˈmɪt.ɪ.ɡeɪt/',
    bandLevel: 'Band 8.0',
    meaningEn: 'To make something harmful, unpleasant, or bad less severe or serious.',
    meaningAr: 'يخفف من حدة أو ضرر مشكلة',
    example: 'Expanding urban tree canopies helps mitigate extreme summer heat.',
    collocations: ['mitigate risks', 'mitigate congestion', 'mitigate climate impact'],
    intervalDays: 0,
    easeFactor: 2.5,
    reps: 0,
    dueAt: Date.now() - 1000,
  },
  {
    id: 'srs-2',
    word: 'Ubiquitous',
    ipa: '/juːˈbɪk.wɪ.təs/',
    bandLevel: 'Band 8.5',
    meaningEn: 'Seeming to be everywhere or in several places at the same time.',
    meaningAr: 'واسع الانتشار / موجود في كل مكان',
    example: 'Contactless transit cards have become ubiquitous in major capitals.',
    collocations: ['ubiquitous technology', 'become ubiquitous'],
    intervalDays: 0,
    easeFactor: 2.5,
    reps: 0,
    dueAt: Date.now() - 1000,
  },
  {
    id: 'srs-3',
    word: 'Alleviate',
    ipa: '/əˈliː.vi.eɪt/',
    bandLevel: 'Band 7.5',
    meaningEn: 'To make pain, stress, or a severe problem less intense.',
    meaningAr: 'يخفف / يقلل من حدة الأزمة',
    example: 'Dedicated cycling lanes alleviate peak-hour pressure on metro lines.',
    collocations: ['alleviate traffic', 'alleviate poverty', 'alleviate pressure'],
    intervalDays: 0,
    easeFactor: 2.5,
    reps: 0,
    dueAt: Date.now() - 1000,
  },
  {
    id: 'srs-4',
    word: 'Empirical',
    ipa: '/ɪmˈpɪr.ɪ.kəl/',
    bandLevel: 'Band 8.0',
    meaningEn: 'Based on real observation and experiment rather than pure theory.',
    meaningAr: 'تجريبي ومبني على أدلة واقعية',
    example: 'City planners relied on empirical ridership data before expanding tram routes.',
    collocations: ['empirical evidence', 'empirical research', 'empirical study'],
    intervalDays: 1,
    easeFactor: 2.5,
    reps: 1,
    dueAt: Date.now() - 500,
  },
  {
    id: 'srs-5',
    word: 'Infrastructure',
    ipa: '/ˈɪn.frə.strʌk.tʃər/',
    bandLevel: 'Band 7.5',
    meaningEn: 'Core physical structures and facilities (roads, power, railways) supporting society.',
    meaningAr: 'البنية التحتية',
    example: 'Reliable rail infrastructure is essential for sustainable suburban growth.',
    collocations: ['transport infrastructure', 'invest in infrastructure'],
    intervalDays: 1,
    easeFactor: 2.5,
    reps: 1,
    dueAt: Date.now() - 500,
  },
  {
    id: 'srs-6',
    word: 'Substantial',
    ipa: '/səbˈstæn.ʃəl/',
    bandLevel: 'Band 7.5',
    meaningEn: 'Large in amount, value, or importance.',
    meaningAr: 'كبير / جوهري / ملموس',
    example: 'There was a substantial increase in train commuters between 2019 and 2024.',
    collocations: ['substantial increase', 'substantial investment'],
    intervalDays: 2,
    easeFactor: 2.6,
    reps: 2,
    dueAt: Date.now() + 86400000,
  },
];

export const SPEAKING_CUE_CARDS: SpeakingCueCard[] = [
  {
    id: 'cue-p1',
    part: 'Part 1',
    topic: 'Daily Commute & Neighbourhood',
    bandTarget: 'Band 7.5',
    prompt: 'How do you usually travel to work or university, and has it changed recently?',
    bullets: [
      'Mention your main mode of transport clearly',
      'Give one reason related to punctuality or cost',
      'Compare how you travelled a few years ago',
    ],
    targetKeywords: ['commute', 'reliable', 'congestion', 'predominantly'],
    band8ModelText:
      'I predominantly commute by tram because the schedule is remarkably reliable during peak hours. Until recently I relied on buses, however severe traffic congestion made my morning journey unpredictable.',
    powerCollocations: ['predominantly commute', 'remarkably reliable', 'peak hours', 'severe congestion'],
  },
  {
    id: 'cue-p2-1',
    part: 'Part 2',
    topic: 'A Memorable Public Transport Journey',
    bandTarget: 'Band 7.5',
    prompt: 'Describe a memorable journey you made using public transport.',
    bullets: [
      'Where you were travelling and why',
      'What type of transport you used',
      'What made the journey stand out to you',
    ],
    targetKeywords: ['infrastructure', 'reliable', 'consequently', 'commute'],
    band8ModelText:
      'One journey that genuinely stands out took place last autumn when I travelled across northern Italy by high-speed rail. Although I initially worried about missing a tight connection, the railway infrastructure was remarkably reliable. Consequently, I arrived ahead of schedule and enjoyed panoramic mountain scenery throughout the commute.',
    powerCollocations: ['genuinely stands out', 'remarkably reliable', 'consequently', 'panoramic scenery'],
  },
  {
    id: 'cue-p2-2',
    part: 'Part 2',
    topic: 'An Eco-Friendly Habit in Your City',
    bandTarget: 'Band 8.0',
    prompt: 'Describe an environmentally friendly project or habit you have seen in your area.',
    bullets: [
      'What the project or habit is',
      'How local residents participate in it',
      'What impact it has had on the neighbourhood',
    ],
    targetKeywords: ['sustainable', 'incentive', 'urbanization', 'emissions'],
    band8ModelText:
      'A sustainable initiative I really admire is our municipality’s bike-sharing scheme combined with solar charging docks. Furthermore, students receive discounted annual passes as an incentive to leave cars at home. Despite rapid urbanization, this programme has noticeably reduced local congestion and emissions.',
    powerCollocations: ['sustainable initiative', 'financial incentive', 'despite rapid urbanization', 'curb emissions'],
  },
  {
    id: 'cue-p3',
    part: 'Part 3',
    topic: 'Free Public Transit Policy',
    bandTarget: 'Band 8.5',
    prompt: 'Do you think making public transport completely free is realistic for major cities?',
    bullets: [
      'Weigh ticket subsidies against service reliability',
      'Consider infrastructure maintenance costs',
      'Give a balanced conclusion using hedging',
    ],
    targetKeywords: ['infrastructure', 'mitigate', 'substantial', 'empirical'],
    band8ModelText:
      'While abolishing fares appears attractive on the surface, empirical studies suggest that punctuality and reliable infrastructure matter far more to drivers. Consequently, cities might mitigate congestion more effectively by reinvesting ticket revenue into faster electric rail lines.',
    powerCollocations: ['empirical studies suggest', 'reinvesting revenue', 'mitigate congestion', 'consequently'],
  },
];

export const SHADOWING_SENTENCES: ShadowingSentence[] = [
  {
    id: 'sh-1',
    topicTag: 'Transport',
    accent: 'en-GB',
    accentLabel: 'British (UK)',
    bandLabel: 'Band 8.0 Fluency',
    text: 'Dedicated bus lanes significantly alleviate peak-hour congestion in dense city centres.',
    stressedDisplay: 'al-LE-vi-ate · con-GES-tion',
    focusFeature: 'Linking & crisp primary stress on "al-LE-vi-ate"',
    stressWords: ['bus lanes', 'significantly', 'alleviate', 'congestion'],
  },
  {
    id: 'sh-2',
    topicTag: 'Urban Policy',
    accent: 'en-AU',
    accentLabel: 'Australian (AU)',
    bandLabel: 'Band 8.0 Cohesion',
    text: 'Although rooftop gardens require upfront capital, they substantially lower summer cooling bills.',
    stressedDisplay: 'sub-STAN-tial-ly · UP-front',
    focusFeature: 'Rising tone on "Although...", falling pitch on "bills"',
    stressWords: ['Although', 'upfront capital', 'substantially', 'cooling bills'],
  },
  {
    id: 'sh-3',
    topicTag: 'Research',
    accent: 'en-US',
    accentLabel: 'American (US)',
    bandLabel: 'Band 8.5 Academic',
    text: 'Empirical evidence suggests that spaced retrieval strengthens long-term vocabulary recall.',
    stressedDisplay: 'em-PIR-i-cal · re-TRIE-val',
    focusFeature: 'Clear /t/ & /d/ endings + steady 130 WPM pacing',
    stressWords: ['Empirical', 'suggests', 'spaced retrieval', 'long-term'],
  },
  {
    id: 'sh-4',
    topicTag: 'Infrastructure',
    accent: 'en-GB',
    accentLabel: 'British (UK)',
    bandLabel: 'Band 8.5 Lexis',
    text: 'Modernizing railway infrastructure encourages daily commuters to abandon private vehicles.',
    stressedDisplay: 'in-fra-STRUC-ture · com-MU-ters',
    focusFeature: 'Smooth syllable rhythm in "in-fra-STRUC-ture"',
    stressWords: ['Modernizing', 'infrastructure', 'commuters', 'private'],
  },
  {
    id: 'sh-5',
    topicTag: 'Technology',
    accent: 'en-US',
    accentLabel: 'American (US)',
    bandLabel: 'Band 8.5 Precision',
    text: 'Contactless transit cards have become virtually ubiquitous across sustainable metropolitan networks.',
    stressedDisplay: 'u-BIQ-ui-tous · sus-TAIN-a-ble',
    focusFeature: 'Clean articulation on multi-syllable academic adjectives',
    stressWords: ['Contactless', 'ubiquitous', 'sustainable', 'metropolitan'],
  },
];

export const INITIAL_PEER_SUBMISSIONS: PeerSpeakingSubmission[] = [
  {
    id: 'peer-1',
    alias: 'Anonymous Learner',
    topic: 'Public Transport Journey',
    prompt: 'Describe a memorable journey you made using public transport.',
    bandTarget: 'Target 7.0',
    durationSec: 54,
    wpm: 128,
    pauseRatio: 14,
    transcriptSnippet:
      'Last summer I commuted daily by tram to my internship. Although the mornings were crowded, the service remained punctual and far more affordable than taxis.',
    ratingsCount: 4,
    avgScore: 7.0,
  },
  {
    id: 'peer-2',
    alias: 'Anonymous Learner',
    topic: 'Eco-Friendly City Habit',
    prompt: 'Describe an environmentally friendly project or habit you have seen in your area.',
    bandTarget: 'Target 7.5',
    durationSec: 62,
    wpm: 136,
    pauseRatio: 11,
    transcriptSnippet:
      'Our neighbourhood recently introduced permeable pavements and urban tree corridors. Consequently, summer heatwaves feel noticeably milder and rainwater drains efficiently.',
    ratingsCount: 6,
    avgScore: 7.5,
  },
  {
    id: 'peer-3',
    alias: 'Anonymous Learner',
    topic: 'Free Public Transit Policy',
    prompt: 'Do you think making public transport completely free is realistic for major cities?',
    bandTarget: 'Target 8.0',
    durationSec: 48,
    wpm: 132,
    pauseRatio: 10,
    transcriptSnippet:
      'Empirical studies indicate that reliability matters more than free fares. Therefore, reinvesting subsidies into electric rail infrastructure yields stronger results.',
    ratingsCount: 3,
    avgScore: 7.5,
  },
];

/**
 * Strict Real-User Clean Zero State (used for every new Telegram user).
 * Zero fake Band, zero fake XP, zero fake completed lessons, zero due SRS badges.
 */
export const DEFAULT_USER_STATE: UserProgressState = {
  telegramUserId: '',
  displayName: 'Learner',
  avatarEmoji: '',
  nativeLang: 'ar',
  targetTrack: 'en-ielts',
  currentBand: null,
  targetBand: 7.5,
  streakDays: 0,
  longestStreak: 0,
  streakFreezes: 1,
  dailyXpGoal: 20,
  todayXp: 0,
  todayXpDate: '',
  lastCompletedDate: '',
  streakHistory: [],
  frozenDates: [],
  reminderEnabled: true,
  reminderHour: 19,
  mutedUntilTs: 0,
  xp: 0,
  skillBands: {
    listening: 0,
    reading: 0,
    writing: 0,
    speaking: 0,
  },
  completedSkillsByUnit: {},
  unlockedCheckpoints: {},
  completedCheckpoints: {},
  mistakeTags: {},
  srsCards: [],
  peerSubmissions: INITIAL_PEER_SUBMISSIONS,
  lastActiveDate: '',
};

/**
 * Optional pre-populated Demo State — ONLY loaded when explicitly passed ?demo=1 outside Telegram.
 */
export const DEMO_USER_STATE: UserProgressState = {
  telegramUserId: 'demo-tg-user',
  displayName: 'Demo Learner',
  avatarEmoji: '',
  nativeLang: 'ar',
  targetTrack: 'en-ielts',
  currentBand: 6.0,
  targetBand: 7.5,
  streakDays: 5,
  longestStreak: 7,
  streakFreezes: 1,
  dailyXpGoal: 20,
  todayXp: 20,
  todayXpDate: new Date().toISOString().slice(0, 10),
  lastCompletedDate: new Date().toISOString().slice(0, 10),
  streakHistory: [
    new Date(Date.now() - 4 * 86400000).toISOString().slice(0, 10),
    new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10),
    new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10),
    new Date(Date.now() - 1 * 86400000).toISOString().slice(0, 10),
    new Date().toISOString().slice(0, 10),
  ],
  frozenDates: [],
  reminderEnabled: true,
  reminderHour: 19,
  mutedUntilTs: 0,
  xp: 180,
  skillBands: {
    listening: 6.0,
    reading: 6.0,
    writing: 5.5,
    speaking: 6.0,
  },
  completedSkillsByUnit: {
    'unit-1': {
      listening: 100,
      reading: 100,
      writing: 0,
      speaking: 0,
    },
  },
  unlockedCheckpoints: {},
  completedCheckpoints: {},
  mistakeTags: {
    'Section 1 Distractors': 2,
    'TFNG Evidence Scanning': 1,
  },
  srsCards: INITIAL_SRS_CARDS,
  peerSubmissions: INITIAL_PEER_SUBMISSIONS,
  lastActiveDate: new Date().toISOString().slice(0, 10),
};