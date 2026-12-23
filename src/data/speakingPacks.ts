// 12-Unit 3-Step IELTS Speaking Arena Packs (Revision 15).
// Matches every unit's exact Home card technique (Part 1, Part 2 Cue Card, Part 3).
// Audio prompts + Band 7.5-8.0 models are served via lazy examiner_u{1..12}.mp3
// (en-GB-OliverNeural, 32 kbps mono 24 kHz, preload="none", zero speechSynthesis).

export type SpeakingPartType = 'Part 1' | 'Part 2' | 'Part 3';

export type SpeakingTrapType =
  | 'too_short'
  | 'excessive_pauses'
  | 'low_volume';

export interface SpeakingStructureMcq {
  id: string;
  prompt: string;
  options: string[];
  correctAnswer: string;
  hint: string; // Never leaks exact answer!
  proofNote: string;
}

export interface SpeakingClinicPack {
  unitId: string;
  unitNumber: number;
  part: SpeakingPartType;
  badgeLabel: string;
  question: string;
  cueBullets?: string[]; // Part 2 prompt card bullets
  minActiveSec: number; // Real VAD active speech target
  targetRangeLabel: string;
  contentKeywords: string[]; // Used ONLY if optional browser transcript exists
  step1_upgrade: SpeakingStructureMcq;
  step2_lexis: string[]; // 4 clickable target chips (Tier-1 neural audio if available!)
  modelAnswer: string;
}

export const SPEAKING_PACKS: Record<string, SpeakingClinicPack> = {
  'unit-1': {
    unitId: 'unit-1',
    unitNumber: 1,
    part: 'Part 1',
    badgeLabel: 'PART 1 • ROUTINE',
    question: 'How do you usually travel around your city, and why?',
    minActiveSec: 8,
    targetRangeLabel: '8s–45s',
    contentKeywords: ['bus', 'tram', 'train', 'metro', 'walk', 'drive', 'car', 'bike', 'traffic', 'commute', 'city', 'reliable'],
    step1_upgrade: {
      id: 'u1-s1',
      prompt: 'Choose the strongest Band 7+ Part 1 opening reply:',
      options: [
        'For the most part, I take the metro to bypass rush-hour congestion reliably.',
        'Every morning I usually take the local bus directly to my university campus.',
        'Travel in my city feels fairly mixed, sometimes quick and sometimes quite slow.',
        'I really dislike daily city traffic because there are far too many private cars.',
      ],
      correctAnswer:
        'For the most part, I take the metro to bypass rush-hour congestion reliably.',
      hint: 'Pick the answer that adds a natural opener, a clear reason, and topic-specific vocabulary.',
      proofNote: 'Natural opener ("For the most part") + direct reason (congestion, reliably).',
    },
    step2_lexis: ['commute', 'congestion', 'reliable', 'transit'],
    modelAnswer:
      'For the most part, I rely on public transit, especially the bus and tram network, because it saves me from dealing with heavy congestion during rush hour. Although cycling can be quicker in good weather, the train is far more reliable when I need to arrive on time for morning classes.',
  },
  'unit-2': {
    unitId: 'unit-2',
    unitNumber: 2,
    part: 'Part 2',
    badgeLabel: 'PART 2 • CUE CARD',
    question: 'Describe a memorable learning experience or class that helped you grow.',
    cueBullets: [
      'What the class or topic was',
      'Who taught or guided you',
      'What activity made it memorable',
      'Why it changed how you learn',
    ],
    minActiveSec: 12,
    targetRangeLabel: '1:00–2:00',
    contentKeywords: ['class', 'teacher', 'course', 'study', 'learn', 'memory', 'exam', 'feedback', 'quiz', 'university', 'school', 'skill'],
    step1_upgrade: {
      id: 'u2-s1',
      prompt: 'Which opener best launches a structured Part 2 story?',
      options: [
        'A learning experience that genuinely stayed with me was a compact research seminar I joined during my second year.',
        'I want to talk about my English class from high school because it was good.',
        'Studying is very important for students who want a nice job later.',
        'My favourite teacher was nice and explained lessons very clearly.',
      ],
      correctAnswer:
        'A learning experience that genuinely stayed with me was a compact research seminar I joined during my second year.',
      hint: 'Strong Part 2 openers frame the specific memory immediately without generic filler.',
      proofNote: 'Names the exact seminar and sets clear timeline context right away.',
    },
    step2_lexis: ['retention', 'recall', 'curriculum', 'curiosity'],
    modelAnswer:
      'A learning experience that genuinely stayed with me was a compact research seminar I joined during my second year. Instead of passive lectures, our tutor used short weekly quizzes that strengthened active recall and retention. That approach completely reshaped how I prepare for exams today.',
  },
  'unit-3': {
    unitId: 'unit-3',
    unitNumber: 3,
    part: 'Part 1',
    badgeLabel: 'PART 1 • WORK & ROUTINE',
    question: 'Would you prefer a fully remote job or a hybrid office schedule? Why?',
    minActiveSec: 8,
    targetRangeLabel: '8s–45s',
    contentKeywords: ['remote', 'hybrid', 'office', 'home', 'work', 'team', 'commute', 'flexible', 'schedule', 'focus', 'colleagues'],
    step1_upgrade: {
      id: 'u3-s1',
      prompt: 'Pick the clearest balanced Band 7+ reply:',
      options: [
        'Personally, I would lean toward a hybrid setup since it protects deep focus at home while keeping team collaboration alive.',
        'Hybrid is better because I like working at home and also in an office.',
        'Remote work is good because you can sleep more in the morning.',
        'Some companies use remote schedules now after the last few years.',
      ],
      correctAnswer:
        'Personally, I would lean toward a hybrid setup since it protects deep focus at home while keeping team collaboration alive.',
      hint: 'Choose the reply that clearly names a preference and contrasts both environments.',
      proofNote: 'Uses "lean toward" and contrasts deep focus vs team collaboration cleanly.',
    },
    step2_lexis: ['hybrid', 'flexibility', 'collaboration', 'mentorship'],
    modelAnswer:
      'Personally, I would lean toward a hybrid schedule. Working from home a couple of days gives me flexibility and quiet time for demanding tasks, yet spending anchor days in the office keeps spontaneous collaboration and informal mentorship alive with experienced colleagues.',
  },
  'unit-4': {
    unitId: 'unit-4',
    unitNumber: 4,
    part: 'Part 3',
    badgeLabel: 'PART 3 • FUTURE TECH',
    question: 'How might digital classrooms change the role of teachers over the next decade?',
    minActiveSec: 10,
    targetRangeLabel: '15s–60s',
    contentKeywords: ['teacher', 'digital', 'classroom', 'technology', 'student', 'online', 'tool', 'mentor', 'feedback', 'future', 'laptop'],
    step1_upgrade: {
      id: 'u4-s1',
      prompt: 'Choose the strongest analytical Part 3 opener:',
      options: [
        'Rather than replacing educators, digital platforms are likely to shift teachers toward mentoring and targeted feedback.',
        'Teachers will still work in schools because kids need someone to watch them.',
        'I use a laptop every day in my classes to read my PDF files.',
        'Technology is changing everything very fast in every country today.',
      ],
      correctAnswer:
        'Rather than replacing educators, digital platforms are likely to shift teachers toward mentoring and targeted feedback.',
      hint: 'Part 3 favors abstract, hedged predictions rather than personal anecdotes.',
      proofNote: 'Abstract hedged claim contrasting replacement vs shifting to mentorship.',
    },
    step2_lexis: ['concentration', 'searchable', 'innovation', 'pedagogical'],
    modelAnswer:
      'Rather than replacing teachers outright, digital tools are likely to shift their focus from delivering routine lectures to guiding deeper inquiry. When content becomes easily searchable online, educators can devote far more classroom time to discussion, mentoring, and targeted feedback.',
  },
  'unit-5': {
    unitId: 'unit-5',
    unitNumber: 5,
    part: 'Part 2',
    badgeLabel: 'PART 2 • NATURAL PLACE',
    question: 'Describe a natural place near your home that helps you relax.',
    cueBullets: [
      'Where this natural place is',
      'What scenery you notice there',
      'How often you visit it',
      'Why it helps you unwind',
    ],
    minActiveSec: 12,
    targetRangeLabel: '1:00–2:00',
    contentKeywords: ['park', 'river', 'sea', 'coast', 'tree', 'nature', 'lake', 'walk', 'quiet', 'air', 'green', 'relax'],
    step1_upgrade: {
      id: 'u5-s1',
      prompt: 'Pick the most vivid Part 2 description:',
      options: [
        'One peaceful spot I regularly escape to is a coastal marsh trail lined with tall reeds and shaded timber benches.',
        'There is a nice green park near my house with some trees and grass.',
        'I go outside every weekend because nature makes me feel happy.',
        'Cities need more parks so people can breathe clean fresh air.',
      ],
      correctAnswer:
        'One peaceful spot I regularly escape to is a coastal marsh trail lined with tall reeds and shaded timber benches.',
      hint: 'Select concrete sensory detail over generic adjectives like "nice" or "happy".',
      proofNote: 'Specific setting (coastal marsh trail) with crisp visual imagery.',
    },
    step2_lexis: ['coastal', 'freshwater', 'mitigate', 'sustainable'],
    modelAnswer:
      'One peaceful spot I regularly escape to is a small coastal park just twenty minutes from my neighbourhood. Walking along the shaded footpath beside calm water immediately eases daily stress, and it is encouraging to see how the wetlands also help mitigate winter flooding naturally.',
  },
  'unit-6': {
    unitId: 'unit-6',
    unitNumber: 6,
    part: 'Part 1',
    badgeLabel: 'PART 1 • DAILY HABITS',
    question: 'What do you do to stay active during a busy study week?',
    minActiveSec: 8,
    targetRangeLabel: '8s–45s',
    contentKeywords: ['walk', 'run', 'gym', 'sport', 'exercise', 'cycle', 'bike', 'active', 'health', 'routine', 'busy', 'park'],
    step1_upgrade: {
      id: 'u6-s1',
      prompt: 'Choose the strongest extended Part 1 response:',
      options: [
        'To counter long sedentary hours at my desk, I squeeze in brisk thirty-minute walks between afternoon study blocks.',
        'I try to go to the gym sometimes when I finish my homework.',
        'Walking is good for health so I like walking outside.',
        'Usually I am very busy so I just sit and study.',
      ],
      correctAnswer:
        'To counter long sedentary hours at my desk, I squeeze in brisk thirty-minute walks between afternoon study blocks.',
      hint: 'Connect your habit directly to why you need it during a study week.',
      proofNote: 'Links problem (sedentary hours) to realistic routine (brisk walks).',
    },
    step2_lexis: ['sedentary', 'preventative', 'participation', 'habitual'],
    modelAnswer:
      'To counter long sedentary hours at my desk, I try to squeeze in brisk thirty-minute walks right after dinner. It requires zero equipment or expensive gym fees, yet that small habitual break clears my mind and noticeably improves my sleep during exam weeks.',
  },
  'unit-7': {
    unitId: 'unit-7',
    unitNumber: 7,
    part: 'Part 2',
    badgeLabel: 'PART 2 • IDEAL HOME',
    question: 'Describe your ideal home and the neighbourhood where it would sit.',
    cueBullets: [
      'What style of building it would be',
      'What the surrounding area looks like',
      'Which local amenities matter most',
      'Why this setup suits your lifestyle',
    ],
    minActiveSec: 12,
    targetRangeLabel: '1:00–2:00',
    contentKeywords: ['home', 'house', 'apartment', 'room', 'building', 'street', 'neighbourhood', 'park', 'quiet', 'city', 'light', 'library'],
    step1_upgrade: {
      id: 'u7-s1',
      prompt: 'Which opener sounds most authentic and Band 7.5+?',
      options: [
        'Ideally, I would live in a renovated brick apartment overlooking a pedestrian street with trees and small cafes.',
        'My dream house is a very big white villa with a swimming pool.',
        'I like quiet neighbourhoods that have good shops and nice buses.',
        'Homes in big cities are very expensive for young people right now.',
      ],
      correctAnswer:
        'Ideally, I would live in a renovated brick apartment overlooking a pedestrian street with trees and small cafes.',
      hint: 'Look for architectural precision and realistic neighbourhood atmosphere.',
      proofNote: 'Specific building style (renovated brick) + urban quality (pedestrian street).',
    },
    step2_lexis: ['renovate', 'neighbourhood', 'pedestrian', 'residential'],
    modelAnswer:
      'Ideally, I would live in a renovated brick apartment tucked inside a calm residential neighbourhood. Having sunlit rooms, a quiet study corner, and safe pedestrian paths to a nearby library would suit my daily routine far better than a noisy glass tower.',
  },
  'unit-8': {
    unitId: 'unit-8',
    unitNumber: 8,
    part: 'Part 3',
    badgeLabel: 'PART 3 • FUNDING',
    question: 'Should governments fund space exploration even when urgent problems remain on Earth?',
    minActiveSec: 10,
    targetRangeLabel: '15s–60s',
    contentKeywords: ['government', 'space', 'science', 'research', 'fund', 'money', 'earth', 'problem', 'technology', 'health', 'benefit'],
    step1_upgrade: {
      id: 'u8-s1',
      prompt: 'Pick the strongest balanced Part 3 thesis:',
      options: [
        'While immediate social challenges deserve priority, basic space research often yields foundational technologies that benefit Earth long term.',
        'Space rockets are cool but food and hospitals cost less money.',
        'I think astronauts should keep flying to Mars because it is exciting.',
        'Governments always spend too much money on big projects.',
      ],
      correctAnswer:
        'While immediate social challenges deserve priority, basic space research often yields foundational technologies that benefit Earth long term.',
      hint: 'A top Part 3 response weighs short-term needs against long-term scientific returns.',
      proofNote: 'Balances urgent social priority against indirect spin-off breakthroughs.',
    },
    step2_lexis: ['foundational', 'breakthrough', 'allocate', 'endowment'],
    modelAnswer:
      'While urgent needs like healthcare naturally deserve the largest share of budgets, I believe governments should still allocate modest funding to foundational research. History shows that breakthroughs in satellite navigation and clean energy often originate from curiosity-driven science rather than short-term commercial plans.',
  },
  'unit-9': {
    unitId: 'unit-9',
    unitNumber: 9,
    part: 'Part 2',
    badgeLabel: 'PART 2 • BOOK OR FILM',
    question: 'Describe a book or documentary that changed how you view a topic.',
    cueBullets: [
      'What the title and topic were',
      'When and where you watched or read it',
      'What core idea surprised you',
      'How it shifted your perspective',
    ],
    minActiveSec: 12,
    targetRangeLabel: '1:00–2:00',
    contentKeywords: ['book', 'film', 'movie', 'documentary', 'story', 'watch', 'read', 'idea', 'view', 'learn', 'culture', 'change'],
    step1_upgrade: {
      id: 'u9-s1',
      prompt: 'Pick the strongest Part 2 introduction:',
      options: [
        'One documentary that reshaped my thinking was an independent film exploring how local languages survive online.',
        'I watched a very good movie on my laptop last Friday night.',
        'Reading books is great because you learn many new English words.',
        'Documentaries are usually more serious than funny action films.',
      ],
      correctAnswer:
        'One documentary that reshaped my thinking was an independent film exploring how local languages survive online.',
      hint: 'State the genre and compelling theme clearly in the very first sentence.',
      proofNote: 'Names specific media (independent film) and clear theme immediately.',
    },
    step2_lexis: ['storytelling', 'nuanced', 'subtitling', 'authentic'],
    modelAnswer:
      'One documentary that reshaped my thinking was an independent film exploring how small filmmakers reach global audiences through careful subtitling. Its authentic storytelling and nuanced portrayal of local culture convinced me that digital platforms need not flatten cultural diversity.',
  },
  'unit-10': {
    unitId: 'unit-10',
    unitNumber: 10,
    part: 'Part 3',
    badgeLabel: 'PART 3 • CONSUMERISM',
    question: 'Why do people sometimes buy more things than they genuinely need?',
    minActiveSec: 10,
    targetRangeLabel: '15s–60s',
    contentKeywords: ['buy', 'shop', 'price', 'online', 'ad', 'brand', 'need', 'money', 'habit', 'sale', 'discount', 'social'],
    step1_upgrade: {
      id: 'u10-s1',
      prompt: 'Select the most insightful Part 3 answer:',
      options: [
        'A combination of frictionless online checkouts and targeted marketing nudges consumers toward impulsive purchases rather than deliberate needs.',
        'People like going shopping at malls on weekends with their friends.',
        'Sometimes shoes look really nice so people buy them quickly.',
        'Advertising is everywhere on TV and people spend money.',
      ],
      correctAnswer:
        'A combination of frictionless online checkouts and targeted marketing nudges consumers toward impulsive purchases rather than deliberate needs.',
      hint: 'Look for systemic psychological and commercial drivers.',
      proofNote: 'Explains two concrete drivers (frictionless checkout + targeted nudges).',
    },
    step2_lexis: ['incentive', 'nudge', 'commercial', 'prosperity'],
    modelAnswer:
      'A major factor is the way modern platforms pair targeted marketing with instant one-tap checkouts. When discounts feel urgent and shipping looks effortless, psychological nudges often override rational budgeting, pushing people to buy items that add little lasting value.',
  },
  'unit-11': {
    unitId: 'unit-11',
    unitNumber: 11,
    part: 'Part 2',
    badgeLabel: 'PART 2 • MEMORABLE TRIP',
    question: 'Describe a memorable trip where you learned something about local culture.',
    cueBullets: [
      'Where you travelled and when',
      'Who accompanied you',
      'What cultural detail stood out',
      'Why you remember it fondly',
    ],
    minActiveSec: 12,
    targetRangeLabel: '1:00–2:00',
    contentKeywords: ['trip', 'travel', 'city', 'town', 'visit', 'culture', 'food', 'local', 'history', 'museum', 'people', 'season'],
    step1_upgrade: {
      id: 'u11-s1',
      prompt: 'Pick the clearest Part 2 scene-setter:',
      options: [
        'A trip that stands out vividly was an autumn visit to a coastal heritage town where residents ran evening craft markets.',
        'Last summer I went to a nice beach city with my family.',
        'Travelling helps you see new places and eat delicious food.',
        'I enjoyed my holiday because the weather was sunny and warm.',
      ],
      correctAnswer:
        'A trip that stands out vividly was an autumn visit to a coastal heritage town where residents ran evening craft markets.',
      hint: 'Include season, setting, and a memorable local cultural detail.',
      proofNote: 'Precise timing (autumn), place (coastal heritage town), and cultural hook.',
    },
    step2_lexis: ['heritage', 'traveller', 'upkeep', 'seasonal'],
    modelAnswer:
      'A trip that stands out vividly was a quieter autumn visit to a historic coastal town. Chatting with local artisans showed me how modest seasonal entry fees directly supported heritage upkeep, turning ordinary visitors into respectful guests rather than passing crowds.',
  },
  'unit-12': {
    unitId: 'unit-12',
    unitNumber: 12,
    part: 'Part 3',
    badgeLabel: 'PART 3 • SOCIAL CHANGE',
    question: 'How can neighbourhoods encourage different generations to interact more often?',
    minActiveSec: 10,
    targetRangeLabel: '15s–60s',
    contentKeywords: ['community', 'library', 'park', 'young', 'old', 'neighbour', 'generation', 'talk', 'event', 'share', 'space', 'volunteer'],
    step1_upgrade: {
      id: 'u12-s1',
      prompt: 'Choose the strongest policy-oriented Part 3 response:',
      options: [
        'Investing in free shared venues like libraries and community workshops lowers financial barriers and naturally sparks cross-generational dialogue.',
        'Young people should talk to grandparents more often during family dinners.',
        'Neighbourhoods are quieter now because everyone uses smartphones indoors.',
        'Cities could make some nice festivals for everybody to enjoy.',
      ],
      correctAnswer:
        'Investing in free shared venues like libraries and community workshops lowers financial barriers and naturally sparks cross-generational dialogue.',
      hint: 'Focus on concrete civic infrastructure that creates repeated casual contact.',
      proofNote: 'Actionable civic solution (free shared venues) + clear social outcome.',
    },
    step2_lexis: ['cohesion', 'isolation', 'accessible', 'spontaneous'],
    modelAnswer:
      'Investing in accessible shared spaces like public libraries and community workshops is one of the most effective solutions. When venues stay free and welcoming to everyone, they create natural opportunities for spontaneous conversations between teenagers and retirees, cutting social isolation and building lasting cohesion.',
  },
};
