// 12-Unit Structured IELTS Writing Clinic Packs (Revision 14).
// - 5 Task 1 Units with compact inline SVG / table visual specs (U1, U6, U7, U8, U10)
// - 7 Task 2 Units (U2 Opinion, U3 Adv/Disadv, U4 Discussion, U5 Problem/Solution,
//   U9 Two-Part, U11 Pos/Neg, U12 Balanced Hedging)
// Zero Unicode emojis; every Task 1 keyword/number aligns strictly with visual data.

export type WritingTaskType = 'task1' | 'task2';

export type WritingTrapType =
  | 'overview_missing'
  | 'low_cohesion'
  | 'weak_lexis'
  | 'basic_grammar'
  | 'data_omission';

export interface WritingMcqStep {
  id: string;
  eyebrow: string;
  prompt: string;
  baselineLabel?: string;
  baselineText?: string;
  options: string[];
  correctAnswer: string;
  hint: string; // Never leaks the answer!
  proofNote: string;
  trapType: WritingTrapType;
}

export interface BarChartVisual {
  kind: 'bar';
  title: string;
  unit: string;
  labels: [string, string];
  series: { category: string; v1: number; v2: number }[];
}

export interface PiePairVisual {
  kind: 'pie_pair';
  title: string;
  leftTitle: string;
  rightTitle: string;
  slices: { label: string; color: string; v1: number; v2: number }[];
}

export interface MapPairVisual {
  kind: 'map_pair';
  title: string;
  beforeYear: string;
  afterYear: string;
  beforeZones: { id: string; label: string; x: number; y: number; w: number; h: number; fill: string }[];
  afterZones: { id: string; label: string; x: number; y: number; w: number; h: number; fill: string }[];
}

export interface ProcessVisual {
  kind: 'process';
  title: string;
  stages: { step: number; label: string; sub: string }[];
}

export interface DataTableVisual {
  kind: 'table';
  title: string;
  headers: string[];
  rows: string[][];
}

export type Task1VisualSpec =
  | BarChartVisual
  | PiePairVisual
  | MapPairVisual
  | ProcessVisual
  | DataTableVisual;

export interface WritingClinicPack {
  unitId: string;
  unitNumber: number;
  taskType: WritingTaskType;
  badgeLabel: string;
  examMinutes: 20 | 40;
  visual?: Task1VisualSpec;
  step1_plan: WritingMcqStep;
  step2_upgrade: WritingMcqStep;
  step3_write: {
    prompt: string;
    defaultMinWords: number;
    examMinWords: number;
    requiredKeywords: string[];
    targetLexis: string[];
    band8Model: string;
    highlightedPhrases: string[];
  };
}

export const WRITING_PACKS: Record<string, WritingClinicPack> = {
  'unit-1': {
    unitId: 'unit-1',
    unitNumber: 1,
    taskType: 'task1',
    badgeLabel: 'TASK 1 • BAR CHART',
    examMinutes: 20,
    visual: {
      kind: 'bar',
      title: 'Commuter Mode Share (2015 vs 2025)',
      unit: '%',
      labels: ['2015', '2025'],
      series: [
        { category: 'Car', v1: 58, v2: 36 },
        { category: 'Bus/Rail', v1: 28, v2: 46 },
        { category: 'Cycling', v1: 14, v2: 18 },
      ],
    },
    step1_plan: {
      id: 'u1-w1',
      eyebrow: 'STEP 1 • OVERVIEW',
      prompt: 'Which sentence makes the strongest Band 7+ Overview for this chart?',
      options: [
        'Overall, private car use fell sharply over the decade, whereas public transit overtook it as the dominant commuting mode.',
        'Car commuting was 58% in 2015 and then it dropped to 36% in 2025 while buses were 28%.',
        'I think cities should definitely spend more tax money on bicycles because cars pollute the air.',
        'The bar chart has six colorful bars showing three different transport categories in two years.',
      ],
      correctAnswer:
        'Overall, private car use fell sharply over the decade, whereas public transit overtook it as the dominant commuting mode.',
      hint: 'A top Overview summarizes the main trend direction without listing raw percentages or personal opinions.',
      proofNote: 'Names the shift (car down, transit dominant) without raw figures or opinions.',
      trapType: 'overview_missing',
    },
    step2_upgrade: {
      id: 'u1-w2',
      eyebrow: 'STEP 2 • BAND UPGRADE',
      prompt: 'Upgrade this Band 5.0 sentence to natural academic data comparison:',
      baselineLabel: 'Band 5.0 Baseline',
      baselineText: 'Cars went down a lot from 58% to 36% and buses went up from 28% to 46%.',
      options: [
        'Driving declined markedly from 58% to 36%, while bus and rail share surged from 28% to 46%.',
        'Cars got really smaller at 36% and the bus stuff became much bigger at 46%.',
        'In 2015 cars were 58% and buses were 28% and in 2025 cars changed and buses changed.',
        'Private cars dropped completely to zero while every commuter started taking buses daily.',
      ],
      correctAnswer:
        'Driving declined markedly from 58% to 36%, while bus and rail share surged from 28% to 46%.',
      hint: 'Look for precise trend verbs paired with a clear contrast linker.',
      proofNote: 'Pairs exact figures with strong academic verbs (declined markedly, surged) and while.',
      trapType: 'weak_lexis',
    },
    step3_write: {
      prompt:
        'Summarize the main shifts in commuter mode share between 2015 and 2025. Include an overall trend and exact figures.',
      defaultMinWords: 45,
      examMinWords: 150,
      requiredKeywords: ['overall', '58', '36', '46'],
      targetLexis: ['overall', 'whereas', 'declined markedly', 'overtook', 'surged', 'share', 'modestly'],
      band8Model:
        'Overall, private car reliance declined markedly over the decade, whereas public transit overtook driving as the main commuting choice. In 2015, cars accounted for 58% of trips, compared with 28% for bus and rail and 14% for cycling. By 2025, however, car share dropped to 36%, while public transport surged to 46%. Cycling also edged up modestly to 18%, reflecting a clear shift toward cleaner mobility.',
      highlightedPhrases: ['declined markedly', 'whereas', 'overtook', 'surged to 46%', 'modestly'],
    },
  },

  'unit-2': {
    unitId: 'unit-2',
    unitNumber: 2,
    taskType: 'task2',
    badgeLabel: 'TASK 2 • OPINION',
    examMinutes: 40,
    step1_plan: {
      id: 'u2-w1',
      eyebrow: 'STEP 1 • THESIS',
      prompt: 'Prompt: Should universities prioritize job skills over theory? Pick the clearest thesis:',
      options: [
        'While foundational theory remains valuable, universities should place greater emphasis on applied skills to prepare graduates for shifting labour markets.',
        'There are many good things about theory and also many good things about practical job training today.',
        'In this essay I will write about universities, students, jobs, salaries, and modern books.',
        'Theory is boring and useless for everyone so every degree should stop teaching it immediately.',
      ],
      correctAnswer:
        'While foundational theory remains valuable, universities should place greater emphasis on applied skills to prepare graduates for shifting labour markets.',
      hint: 'A strong Opinion thesis states a clear position while conceding nuance in a subordinate clause.',
      proofNote: 'Concedes theory briefly, then declares a clear stance using precise lexis.',
      trapType: 'overview_missing',
    },
    step2_upgrade: {
      id: 'u2-w2',
      eyebrow: 'STEP 2 • BAND UPGRADE',
      prompt: 'Upgrade this vague claim about graduate employability:',
      baselineLabel: 'Band 5.0 Baseline',
      baselineText: 'Students need good job skills because theory alone does not help them get jobs fast.',
      options: [
        'Consequently, embedding practical projects inside curricula equips undergraduates to transition smoothly into employment.',
        'So students get jobs faster when teachers stop reading old books in very long classes.',
        'A lot of people think practical stuff is nice because companies want good workers.',
        'Jobs are important and students should study hard to make big money later.',
      ],
      correctAnswer:
        'Consequently, embedding practical projects inside curricula equips undergraduates to transition smoothly into employment.',
      hint: 'Choose the sentence with academic register, a clear result connector, and specific nouns.',
      proofNote: 'Replaces vague words (good/stuff/get) with embedding, curricula, and transition.',
      trapType: 'weak_lexis',
    },
    step3_write: {
      prompt:
        'Do you agree or disagree that universities should prioritize practical career skills over theoretical study? State your position and support it.',
      defaultMinWords: 50,
      examMinWords: 250,
      requiredKeywords: ['universities', 'skills', 'theory'],
      targetLexis: ['whereas', 'consequently', 'curricula', 'undergraduates', 'foundational', 'employability', 'furthermore'],
      band8Model:
        'While foundational theory teaches students how to evaluate evidence, universities should give equal weight to applied career skills. Whereas abstract frameworks endure across decades, employers increasingly expect graduates to solve real problems on day one. Consequently, integrating lab work and industry placements into modern curricula boosts employability without undermining academic depth. Furthermore, combining both approaches produces adaptable thinkers ready for rapid technological change.',
      highlightedPhrases: ['foundational theory', 'Whereas', 'Consequently', 'curricula', 'employability'],
    },
  },

  'unit-3': {
    unitId: 'unit-3',
    unitNumber: 3,
    taskType: 'task2',
    badgeLabel: 'TASK 2 • ADV / DISADV',
    examMinutes: 40,
    step1_plan: {
      id: 'u3-w1',
      eyebrow: 'STEP 1 • THESIS',
      prompt: 'Prompt: Do advantages of remote work outweigh disadvantages? Select the best thesis:',
      options: [
        'Although remote work reduces informal mentorship, its substantial gains in flexibility and reduced commuting generally outweigh that drawback.',
        'Remote working happens at home with a laptop and many companies started doing it recently.',
        'In this paragraph I am going to list every advantage and disadvantage about working from home.',
        'Everyone in the world loves staying home because offices are always bad for workers.',
      ],
      correctAnswer:
        'Although remote work reduces informal mentorship, its substantial gains in flexibility and reduced commuting generally outweigh that drawback.',
      hint: 'Explicitly weigh one drawback against the benefits using a clear judgment verb.',
      proofNote: 'Signals balance (informal mentorship) and directly answers "outweigh".',
      trapType: 'overview_missing',
    },
    step2_upgrade: {
      id: 'u3-w2',
      eyebrow: 'STEP 2 • BAND UPGRADE',
      prompt: 'Upgrade this weak sentence about office collaboration:',
      baselineLabel: 'Band 5.0 Baseline',
      baselineText: 'Working at home is bad for new people because they cannot talk to bosses.',
      options: [
        'Nevertheless, newly hired graduates may struggle to absorb subtle teamwork norms without regular in-person contact.',
        'Home workers feel very bad and lonely when nobody talks to them on the phone.',
        'New workers do not like sitting alone in small rooms all day long.',
        'Bosses get angry when people miss office talks and stay home instead.',
      ],
      correctAnswer:
        'Nevertheless, newly hired graduates may struggle to absorb subtle teamwork norms without regular in-person contact.',
      hint: 'Use cautious hedging language and precise workplace vocabulary.',
      proofNote: 'Uses hedging (may struggle) and natural phrasing (informal/subtle norms).',
      trapType: 'weak_lexis',
    },
    step3_write: {
      prompt:
        'Explain whether the advantages of remote working outweigh its disadvantages for modern employees and firms.',
      defaultMinWords: 50,
      examMinWords: 250,
      requiredKeywords: ['remote', 'outweigh'],
      targetLexis: ['although', 'nevertheless', 'flexibility', 'commuting', 'mentorship', 'productivity', 'outweigh'],
      band8Model:
        'Although working remotely can weaken informal mentorship, its benefits in daily flexibility and saved commuting time generally outweigh that cost. Eliminating rush-hour travel gives staff extra rest and protects uninterrupted focus for demanding tasks. Nevertheless, junior employees still benefit from scheduled anchor days to observe senior colleagues firsthand. Overall, a structured hybrid model preserves high productivity without sacrificing genuine team cohesion.',
      highlightedPhrases: ['Although', 'flexibility', 'outweigh', 'Nevertheless', 'productivity'],
    },
  },

  'unit-4': {
    unitId: 'unit-4',
    unitNumber: 4,
    taskType: 'task2',
    badgeLabel: 'TASK 2 • DISCUSSION',
    examMinutes: 40,
    step1_plan: {
      id: 'u4-w1',
      eyebrow: 'STEP 1 • THESIS',
      prompt: 'Prompt: Some say digital tools weaken focus; others say they aid study. Discuss both views and give your opinion:',
      options: [
        'While constant notifications can fragment concentration, digital platforms enhance learning substantially when paired with structured study habits.',
        'Both sides have interesting points and technology is everywhere in our lives right now.',
        'Computers are definitely evil because nobody reads paper books in libraries anymore.',
        'I will talk about mobile phones first and then write about students and exams.',
      ],
      correctAnswer:
        'While constant notifications can fragment concentration, digital platforms enhance learning substantially when paired with structured study habits.',
      hint: 'Acknowledge both sides fairly AND reveal your own clear position in one sentence.',
      proofNote: 'Covers View A (distraction), View B (enhancement), and states a nuanced stance.',
      trapType: 'overview_missing',
    },
    step2_upgrade: {
      id: 'u4-w2',
      eyebrow: 'STEP 2 • BAND UPGRADE',
      prompt: 'Upgrade this simple point about classroom laptops:',
      baselineLabel: 'Band 5.0 Baseline',
      baselineText: 'Banning laptops is bad because students need them to find notes very fast.',
      options: [
        'However, banning devices outright overlooks their efficiency for searchable notes and rapid academic referencing.',
        'Laptops are very good tools so schools should let kids play on them all class.',
        'Students get annoyed if teachers take away laptops during long university lectures.',
        'Paper notes are slow and boring compared to fast shiny modern screens.',
      ],
      correctAnswer:
        'However, banning devices outright overlooks their efficiency for searchable notes and rapid academic referencing.',
      hint: 'Focus on measured academic phrasing rather than emotional reactions.',
      proofNote: 'Strong academic phrasing (banning outright, overlooks, searchable notes).',
      trapType: 'low_cohesion',
    },
    step3_write: {
      prompt:
        'Discuss both views on whether digital devices harm concentration or strengthen academic research, and state your opinion.',
      defaultMinWords: 50,
      examMinWords: 250,
      requiredKeywords: ['digital', 'concentration'],
      targetLexis: ['whereas', 'however', 'concentration', 'searchable', 'outright', 'substantially', 'balanced'],
      band8Model:
        'Whereas critics warn that constant phone alerts erode deep concentration, digital tools can strengthen academic research when managed wisely. Unstructured scrolling clearly pulls learners away from sustained reading and reflection. However, banning laptops outright sacrifices searchable archives and efficient referencing across thousands of papers. In my view, teaching a balanced digital discipline prepares students far better than enforcing strict prohibition.',
      highlightedPhrases: ['Whereas', 'concentration', 'However', 'outright', 'balanced'],
    },
  },

  'unit-5': {
    unitId: 'unit-5',
    unitNumber: 5,
    taskType: 'task2',
    badgeLabel: 'TASK 2 • PROBLEM / SOLUTION',
    examMinutes: 40,
    step1_plan: {
      id: 'u5-w1',
      eyebrow: 'STEP 1 • THESIS',
      prompt: 'Prompt: Urban flooding is worsening. State the core cause and practical solution:',
      options: [
        'Replacing absorbent soil with impermeable concrete intensifies urban runoff, yet restoring coastal wetlands offers a sustainable long-term remedy.',
        'Cities have a lot of rain water every winter and floods damage many roads.',
        'This essay explains why rain falls from clouds and mentions several green trees.',
        'Governments must immediately stop all rainstorms using very expensive big machines.',
      ],
      correctAnswer:
        'Replacing absorbent soil with impermeable concrete intensifies urban runoff, yet restoring coastal wetlands offers a sustainable long-term remedy.',
      hint: 'Link one concrete cause directly to one realistic ecological or policy solution.',
      proofNote: 'Pairs specific cause (impermeable concrete/runoff) with clear remedy (wetlands).',
      trapType: 'overview_missing',
    },
    step2_upgrade: {
      id: 'u5-w2',
      eyebrow: 'STEP 2 • BAND UPGRADE',
      prompt: 'Upgrade this basic cause-and-effect sentence:',
      baselineLabel: 'Band 5.0 Baseline',
      baselineText: 'Wetlands are good because they soak up water and stop bad city floods.',
      options: [
        'Consequently, restored tidal marshes act as natural sponges that mitigate seasonal flooding before it reaches homes.',
        'Wetlands help towns stay dry because water goes into grass instead of big streets.',
        'Plants make nice green spaces and also keep heavy rain away from people.',
        'Cities should build more parks since water is very scary in wintertime.',
      ],
      correctAnswer:
        'Consequently, restored tidal marshes act as natural sponges that mitigate seasonal flooding before it reaches homes.',
      hint: 'Look for a cohesive linker plus precise environmental verbs.',
      proofNote: 'Uses Consequently, tidal marshes, and mitigate seasonal flooding.',
      trapType: 'weak_lexis',
    },
    step3_write: {
      prompt:
        'Outline why modern cities face severe winter flooding and propose one effective long-term solution.',
      defaultMinWords: 50,
      examMinWords: 250,
      requiredKeywords: ['flooding', 'solution'],
      targetLexis: ['consequently', 'impermeable', 'runoff', 'wetlands', 'mitigate', 'sustainable', 'whereas'],
      band8Model:
        'Rapid urban paving has turned absorbent coastal ground into impermeable concrete, causing severe winter flooding across low-lying streets. Whereas narrow street drains quickly overflow during heavy storms, restored tidal wetlands provide a sustainable solution. Acting like natural sponges, marshes absorb excess runoff and filter pollutants before water reaches the sea. Consequently, investing in ecological barriers lowers emergency pumping costs over decades.',
      highlightedPhrases: ['impermeable concrete', 'Whereas', 'wetlands', 'runoff', 'Consequently'],
    },
  },

  'unit-6': {
    unitId: 'unit-6',
    unitNumber: 6,
    taskType: 'task1',
    badgeLabel: 'TASK 1 • PIE CHARTS',
    examMinutes: 20,
    visual: {
      kind: 'pie_pair',
      title: 'Adult Weekly Physical Activity Share',
      leftTitle: '2014',
      rightTitle: '2024',
      slices: [
        { label: 'Walking', color: '#10B981', v1: 35, v2: 50 },
        { label: 'Cycling', color: '#0EA5E9', v1: 20, v2: 30 },
        { label: 'Gym', color: '#A855F7', v1: 45, v2: 20 },
      ],
    },
    step1_plan: {
      id: 'u6-w1',
      eyebrow: 'STEP 1 • OVERVIEW',
      prompt: 'Which Overview best summarizes both pie charts from 2014 to 2024?',
      options: [
        'Overall, outdoor activity grew markedly over the decade, with walking and cycling replacing indoor gym workouts as the dominant shares.',
        'Walking was 35% in 2014 and 50% in 2024 while cycling was 20% and 30%.',
        'People hate expensive gyms because outdoor parks look much prettier in sunny cities.',
        'Two round charts use green, blue, and purple slices to display exercise options.',
      ],
      correctAnswer:
        'Overall, outdoor activity grew markedly over the decade, with walking and cycling replacing indoor gym workouts as the dominant shares.',
      hint: 'Group related categories (outdoor vs indoor) to capture the overarching pattern.',
      proofNote: 'Groups walking+cycling vs gym to articulate the big structural flip.',
      trapType: 'overview_missing',
    },
    step2_upgrade: {
      id: 'u6-w2',
      eyebrow: 'STEP 2 • BAND UPGRADE',
      prompt: 'Upgrade this sentence describing the gym share drop:',
      baselineLabel: 'Band 5.0 Baseline',
      baselineText: 'Gym went down from 45% to 20% while walking went up to 50%.',
      options: [
        'Gym participation fell by more than half from 45% to 20%, whereas walking climbed to exactly half of total activity.',
        'Gym became tiny at 20% and walking became really huge at 50% in 2024.',
        'In 2014 gyms were 45% and in 2024 gyms changed to 20% instead.',
        'Adults completely abandoned indoor fitness clubs and only cycled to work daily.',
      ],
      correctAnswer:
        'Gym participation fell by more than half from 45% to 20%, whereas walking climbed to exactly half of total activity.',
      hint: 'Convert raw numbers into exact proportional expressions alongside precise figures.',
      proofNote: 'Combines exact ratios ("more than half", "exactly half") with accurate figures.',
      trapType: 'data_omission',
    },
    step3_write: {
      prompt:
        'Compare changes in adult weekly activity across walking, cycling, and gym workouts between 2014 and 2024.',
      defaultMinWords: 45,
      examMinWords: 150,
      requiredKeywords: ['overall', '50', '20', '30'],
      targetLexis: ['overall', 'whereas', 'participation', 'proportion', 'doubled', 'predominantly', 'declined'],
      band8Model:
        'Overall, adults shifted predominantly toward free outdoor exercise between 2014 and 2024. Whereas gym workouts represented the largest proportion in 2014 at 45%, participation fell sharply to 20% ten years later. In contrast, walking climbed from 35% to 50%, becoming half of all weekly activity, while cycling rose steadily from 20% to 30%. Together, outdoor options grew from 55% to 80%.',
      highlightedPhrases: ['predominantly', 'Whereas', 'proportion', 'In contrast', '50%'],
    },
  },

  'unit-7': {
    unitId: 'unit-7',
    unitNumber: 7,
    taskType: 'task1',
    badgeLabel: 'TASK 1 • MAP PAIR',
    examMinutes: 20,
    visual: {
      kind: 'map_pair',
      title: 'Riverside Town Centre Redevelopment',
      beforeYear: '2005',
      afterYear: '2025',
      beforeZones: [
        { id: 'b1', label: 'Factory', x: 8, y: 12, w: 62, h: 36, fill: '#E2E8F0' },
        { id: 'b2', label: 'Car Park', x: 76, y: 12, w: 56, h: 36, fill: '#CBD5E1' },
        { id: 'b3', label: 'Main Road', x: 8, y: 54, w: 124, h: 12, fill: '#94A3B8' },
        { id: 'b4', label: 'River', x: 8, y: 72, w: 124, h: 20, fill: '#BAE6FD' },
      ],
      afterZones: [
        { id: 'a1', label: 'Loft Studios', x: 8, y: 12, w: 62, h: 36, fill: '#EDE9FE' },
        { id: 'a2', label: 'Green Park', x: 76, y: 12, w: 56, h: 36, fill: '#BBF7D0' },
        { id: 'a3', label: 'Footpath', x: 8, y: 54, w: 124, h: 12, fill: '#D1FAE5' },
        { id: 'a4', label: 'River', x: 8, y: 72, w: 124, h: 20, fill: '#BAE6FD' },
      ],
    },
    step1_plan: {
      id: 'u7-w1',
      eyebrow: 'STEP 1 • OVERVIEW',
      prompt: 'Choose the strongest Overview summarizing the town centre transformation:',
      options: [
        'Overall, the riverside zone was transformed from an industrial vehicle-heavy site into a residential and green pedestrian area.',
        'There was a factory on the left and a car park on the right near a blue river.',
        'Demolishing old factories is always better than letting dirty cars stay near rivers.',
        'Both maps show four rectangular boxes placed above the river line.',
      ],
      correctAnswer:
        'Overall, the riverside zone was transformed from an industrial vehicle-heavy site into a residential and green pedestrian area.',
      hint: 'Describe the overall change in land function (industrial -> residential/green).',
      proofNote: 'Captures functional shift cleanly using passive voice (was transformed).',
      trapType: 'overview_missing',
    },
    step2_upgrade: {
      id: 'u7-w2',
      eyebrow: 'STEP 2 • BAND UPGRADE',
      prompt: 'Upgrade this spatial description using passive change verbs:',
      baselineLabel: 'Band 5.0 Baseline',
      baselineText: 'They changed the factory to studios and put a park where the car park was.',
      options: [
        'The former factory was converted into loft studios, while the adjacent car park was replaced by a green park.',
        'People fixed up the factory nicely and planted green trees next to the river.',
        'A park is now on the right side and some rooms are in the old building.',
        'Everything disappeared except the river which stayed in the exact same spot.',
      ],
      correctAnswer:
        'The former factory was converted into loft studios, while the adjacent car park was replaced by a green park.',
      hint: 'Avoid "they" — use formal passive constructions with spatial links.',
      proofNote: 'Accurate passive map verbs: was converted into, adjacent, was replaced by.',
      trapType: 'basic_grammar',
    },
    step3_write: {
      prompt:
        'Summarize the major changes to the riverside town centre between 2005 and 2025, covering both zones and the riverside path.',
      defaultMinWords: 45,
      examMinWords: 150,
      requiredKeywords: ['overall', 'factory', 'park'],
      targetLexis: ['overall', 'converted', 'replaced', 'adjacent', 'pedestrian', 'transformed', 'whereas'],
      band8Model:
        'Overall, the riverside centre was transformed from an industrial district into a greener pedestrian neighbourhood between 2005 and 2025. To the west, the former factory was converted into loft studios, preserving its footprint while changing its use. Adjacent to it, the surface car park was replaced by a public green park. Furthermore, the main road running along the river was converted into a calm footpath.',
      highlightedPhrases: ['was transformed', 'was converted into', 'Adjacent', 'was replaced by', 'footpath'],
    },
  },

  'unit-8': {
    unitId: 'unit-8',
    unitNumber: 8,
    taskType: 'task1',
    badgeLabel: 'TASK 1 • PROCESS',
    examMinutes: 20,
    visual: {
      kind: 'process',
      title: 'Plastic Bottle Recycling Cycle',
      stages: [
        { step: 1, label: 'Collect', sub: 'Sort bins' },
        { step: 2, label: 'Shred', sub: 'Small flakes' },
        { step: 3, label: 'Wash', sub: 'Clean resin' },
        { step: 4, label: 'Melt', sub: 'Form pellets' },
        { step: 5, label: 'Mould', sub: 'New bottles' },
      ],
    },
    step1_plan: {
      id: 'u8-w1',
      eyebrow: 'STEP 1 • OVERVIEW',
      prompt: 'Pick the clearest Overview for this 5-stage recycling process:',
      options: [
        'Overall, the recycling process comprises five linear stages, transforming discarded bottles into clean pellets and ultimately new containers.',
        'First people collect plastic bottles and then step two shreds them and step three washes.',
        'Recycling plastic is very good for nature and governments should punish littering.',
        'The diagram shows five small boxes connected by little arrows from left to right.',
      ],
      correctAnswer:
        'Overall, the recycling process comprises five linear stages, transforming discarded bottles into clean pellets and ultimately new containers.',
      hint: 'State the total number of stages plus the starting input and final output.',
      proofNote: 'Names stage count (5), start material (discarded bottles), and end product.',
      trapType: 'overview_missing',
    },
    step2_upgrade: {
      id: 'u8-w2',
      eyebrow: 'STEP 2 • BAND UPGRADE',
      prompt: 'Upgrade this active, repetitive process sentence into passive academic sequence:',
      baselineLabel: 'Band 5.0 Baseline',
      baselineText: 'Workers wash the flakes and then they melt them into tiny pellets.',
      options: [
        'Once thoroughly washed, the clean flakes are melted and formed into uniform pellets.',
        'The clean water makes the flakes nice before hot machines cook the plastic.',
        'Next, you put wet pieces into fire and they turn into round shapes.',
        'People wash everything again and then wait until new bottles come out.',
      ],
      correctAnswer:
        'Once thoroughly washed, the clean flakes are melted and formed into uniform pellets.',
      hint: 'Use a sequencing clause paired with present-simple passive verbs.',
      proofNote: 'Clean process syntax: Once thoroughly washed + are melted and formed.',
      trapType: 'basic_grammar',
    },
    step3_write: {
      prompt:
        'Describe the five-stage process used to recycle plastic bottles, highlighting sequence and passive voice.',
      defaultMinWords: 45,
      examMinWords: 150,
      requiredKeywords: ['overall', 'collect', 'melt'],
      targetLexis: ['overall', 'subsequently', 'shredded', 'washed', 'melted', 'moulded', 'stages'],
      band8Model:
        'Overall, plastic bottle recycling comprises five sequential stages, converting used containers into brand-new bottles. Initially, discarded bottles are collected and sorted before being shredded into small flakes. Subsequently, the flakes are washed thoroughly to remove impurities and leave clean resin. In the next stage, this resin is melted into uniform pellets. Finally, the pellets are moulded into new bottles ready for reuse.',
      highlightedPhrases: ['five sequential stages', 'are collected', 'Subsequently', 'are washed', 'are moulded'],
    },
  },

  'unit-9': {
    unitId: 'unit-9',
    unitNumber: 9,
    taskType: 'task2',
    badgeLabel: 'TASK 2 • TWO-PART ESSAY',
    examMinutes: 40,
    step1_plan: {
      id: 'u9-w1',
      eyebrow: 'STEP 1 • THESIS',
      prompt: 'Prompt: Why do short videos dominate media, and is this positive or negative? Best thesis:',
      options: [
        'Algorithmic feeds and busy routines explain the rise of short videos, and overall this trend is negative when it replaces deep reading.',
        'Short videos are very popular everywhere on phones and people watch lots of them daily.',
        'I like watching funny short clips before bed because they make me feel relaxed.',
        'Long movies are boring now whereas short clips have nice music and fast editing.',
      ],
      correctAnswer:
        'Algorithmic feeds and busy routines explain the rise of short videos, and overall this trend is negative when it replaces deep reading.',
      hint: 'A two-part essay thesis MUST answer BOTH questions clearly in one sentence.',
      proofNote: 'Directly states the cause (feeds/routines) AND the evaluation (negative impact).',
      trapType: 'overview_missing',
    },
    step2_upgrade: {
      id: 'u9-w2',
      eyebrow: 'STEP 2 • BAND UPGRADE',
      prompt: 'Upgrade this sentence explaining cultural nuance loss:',
      baselineLabel: 'Band 5.0 Baseline',
      baselineText: 'Fast videos give people less time to understand deep stories from other countries.',
      options: [
        'Consequently, compressed clips may flatten nuanced storytelling even while broadening global audience reach.',
        'People skip long films now because they feel lazy and want fast jokes.',
        'Other countries make good movies but nobody sees them on small phones.',
        'Short videos never show real culture and only ruin young peoples brains.',
      ],
      correctAnswer:
        'Consequently, compressed clips may flatten nuanced storytelling even while broadening global audience reach.',
      hint: 'Aim for measured tone combining media vocabulary with concession.',
      proofNote: 'Pairs nuance (may flatten nuanced storytelling) with concession (even while).',
      trapType: 'weak_lexis',
    },
    step3_write: {
      prompt:
        'Explain why short-form videos dominate modern media consumption and state whether you view this trend as positive or negative.',
      defaultMinWords: 50,
      examMinWords: 250,
      requiredKeywords: ['videos', 'trend'],
      targetLexis: ['consequently', 'nuanced', 'storytelling', 'audience', 'whereas', 'attention', 'overall'],
      band8Model:
        'Busy daily schedules and algorithmic mobile feeds largely explain why short videos now dominate media consumption. Whereas quick clips broaden access to independent creators and diverse global voices, they also encourage rapid skimming. Consequently, when bite-sized media crowds out long documentaries or careful reading, nuanced storytelling tends to suffer. Overall, the trend appears mixed, yet leaning negative unless viewers intentionally protect deeper media habits.',
      highlightedPhrases: ['Whereas', 'Consequently', 'nuanced storytelling', 'Overall', 'intentionally'],
    },
  },

  'unit-10': {
    unitId: 'unit-10',
    unitNumber: 10,
    taskType: 'task1',
    badgeLabel: 'TASK 1 • DATA TABLE',
    examMinutes: 20,
    visual: {
      kind: 'table',
      title: 'Regional Sales Share by Channel (%)',
      headers: ['Channel', '2019', '2021', '2024'],
      rows: [
        ['E-commerce', '15%', '32%', '48%'],
        ['Retail Stores', '55%', '46%', '38%'],
        ['Print Catalogues', '30%', '22%', '14%'],
      ],
    },
    step1_plan: {
      id: 'u10-w1',
      eyebrow: 'STEP 1 • OVERVIEW',
      prompt: 'Which Overview best captures the table trend from 2019 to 2024?',
      options: [
        'Overall, e-commerce more than tripled its share to lead sales by 2024, whereas retail stores and print catalogues declined steadily.',
        'E-commerce was 15% in 2019, 32% in 2021, and 48% in 2024 while print was 30%.',
        'Online shopping is definitely better than buying books from old paper catalogues.',
        'The table contains three horizontal rows and four vertical columns of numbers.',
      ],
      correctAnswer:
        'Overall, e-commerce more than tripled its share to lead sales by 2024, whereas retail stores and print catalogues declined steadily.',
      hint: 'Summarize the winner, the losers, and the scale of growth without listing every cell.',
      proofNote: 'Highlights e-commerce tripling vs both traditional channels falling.',
      trapType: 'overview_missing',
    },
    step2_upgrade: {
      id: 'u10-w2',
      eyebrow: 'STEP 2 • BAND UPGRADE',
      prompt: 'Upgrade this basic description of print catalogue sales:',
      baselineLabel: 'Band 5.0 Baseline',
      baselineText: 'Print went down from 30% in 2019 to 14% in 2024 and stores went down too.',
      options: [
        'Print catalogues contracted sharply from 30% to 14%, mirroring a more modest decline in retail stores from 55% to 38%.',
        'Print sales dropped big time and stores also lost lots of money every year.',
        'In 2019 print was 30% and stores were 55% before both became lower.',
        'Shops stopped selling goods while catalogues completely vanished by 2021.',
      ],
      correctAnswer:
        'Print catalogues contracted sharply from 30% to 14%, mirroring a more modest decline in retail stores from 55% to 38%.',
      hint: 'Compare the steepness of both declines using contrasting modifiers.',
      proofNote: 'Contrasts sharply vs modest decline while citing exact table figures.',
      trapType: 'data_omission',
    },
    step3_write: {
      prompt:
        'Summarize changes in regional sales share across e-commerce, retail stores, and print catalogues from 2019 to 2024.',
      defaultMinWords: 45,
      examMinWords: 150,
      requiredKeywords: ['overall', '15', '48', '14'],
      targetLexis: ['overall', 'whereas', 'tripled', 'contracted', 'steadily', 'modest', 'share'],
      band8Model:
        'Overall, e-commerce expanded rapidly to dominate sales by 2024, whereas traditional channels fell steadily. Starting at just 15% in 2019, online share rose to 32% in 2021 and more than tripled to 48% by 2024. In contrast, print catalogues contracted sharply from 30% to 14%. Retail stores also slipped from 55% to 38%, representing a more modest yet consistent decline across the five years.',
      highlightedPhrases: ['whereas', 'tripled to 48%', 'In contrast', 'contracted sharply', 'modest'],
    },
  },

  'unit-11': {
    unitId: 'unit-11',
    unitNumber: 11,
    taskType: 'task2',
    badgeLabel: 'TASK 2 • POS / NEG',
    examMinutes: 40,
    step1_plan: {
      id: 'u11-w1',
      eyebrow: 'STEP 1 • THESIS',
      prompt: 'Prompt: Rapid international tourism growth — positive or negative development?',
      options: [
        'Although unchecked mass tourism strains local infrastructure, well-regulated travel delivers a net positive effect by funding heritage upkeep.',
        'Many tourists fly to nice beaches and old towns during hot summer holidays.',
        'Tourism has some good parts and some bad parts that I will explain below.',
        'All foreign tourists destroy cities and should stay inside their home countries.',
      ],
      correctAnswer:
        'Although unchecked mass tourism strains local infrastructure, well-regulated travel delivers a net positive effect by funding heritage upkeep.',
      hint: 'Take a conditional, reasoned stance rather than an extreme absolute claim.',
      proofNote: 'Concedes strain (unchecked mass tourism) and endorses regulated tourism.',
      trapType: 'overview_missing',
    },
    step2_upgrade: {
      id: 'u11-w2',
      eyebrow: 'STEP 2 • BAND UPGRADE',
      prompt: 'Upgrade this sentence about managing visitor caps:',
      baselineLabel: 'Band 5.0 Baseline',
      baselineText: 'Cities can put limits on tickets and use extra money to fix old walls.',
      options: [
        'By capping peak ferry tickets, authorities can channel modest entry fees directly into historic restoration.',
        'Officials tell people not to come in summer and take cash to paint old streets.',
        'Limiting crowds makes towns quiet and helps keep nice buildings clean.',
        'If prices go very high only rich visitors will ever see the island.',
      ],
      correctAnswer:
        'By capping peak ferry tickets, authorities can channel modest entry fees directly into historic restoration.',
      hint: 'Use precise policy verbs like capping and channel with formal nouns.',
      proofNote: 'Strong academic phrasing: capping peak tickets, channel fees, restoration.',
      trapType: 'weak_lexis',
    },
    step3_write: {
      prompt:
        'Evaluate whether rapid growth in international tourism is a positive or negative development for historic destinations.',
      defaultMinWords: 50,
      examMinWords: 250,
      requiredKeywords: ['tourism', 'heritage'],
      targetLexis: ['although', 'unchecked', 'infrastructure', 'channel', 'restoration', 'heritage', 'sustainable'],
      band8Model:
        'Although unchecked tourism strains island pipes and local housing, regulated travel remains a positive development overall. When authorities cap peak arrivals and encourage quieter spring or autumn visits, local residents enjoy less congestion. Furthermore, modest entry fees can be channelled directly into heritage restoration and footpath upkeep. Consequently, thoughtful management turns visitor demand into sustainable funding for fragile historic quarters.',
      highlightedPhrases: ['unchecked', 'heritage', 'restoration', 'Consequently', 'sustainable'],
    },
  },

  'unit-12': {
    unitId: 'unit-12',
    unitNumber: 12,
    taskType: 'task2',
    badgeLabel: 'TASK 2 • HEDGED ARGUMENT',
    examMinutes: 40,
    step1_plan: {
      id: 'u12-w1',
      eyebrow: 'STEP 1 • THESIS',
      prompt: 'Prompt: Should public libraries remain funded despite digital archives? Best hedged thesis:',
      options: [
        'While online archives expand access efficiently, public libraries appear indispensable as free third places that strengthen civic cohesion.',
        'Books are old now so everyone only reads stuff on their smartphones anyway.',
        'Libraries have chairs and computers and librarians help people find books.',
        'Closing every library tomorrow would definitely solve all city money troubles.',
      ],
      correctAnswer:
        'While online archives expand access efficiently, public libraries appear indispensable as free third places that strengthen civic cohesion.',
      hint: 'Use cautious academic hedging (appear, tend to) alongside a strong civic argument.',
      proofNote: 'Balances digital gains with hedged claim (appear indispensable, cohesion).',
      trapType: 'overview_missing',
    },
    step2_upgrade: {
      id: 'u12-w2',
      eyebrow: 'STEP 2 • BAND UPGRADE',
      prompt: 'Upgrade this blunt sentence on library cuts:',
      baselineLabel: 'Band 5.0 Baseline',
      baselineText: 'Cutting library money hurts poor students who do not have quiet home desks.',
      options: [
        'Consequently, funding cuts tend to disadvantage lower-income residents disproportionately by removing essential quiet workspaces.',
        'Poor people feel really sad when town bosses close down free study rooms.',
        'Students need quiet places so libraries must always stay open late every night.',
        'Without libraries nobody could ever learn to read or use fast internet.',
      ],
      correctAnswer:
        'Consequently, funding cuts tend to disadvantage lower-income residents disproportionately by removing essential quiet workspaces.',
      hint: 'Look for cautious hedging (tend to) plus an equity-focused adverb.',
      proofNote: 'Combines hedging (tend to) with disproportionately and quiet workspaces.',
      trapType: 'weak_lexis',
    },
    step3_write: {
      prompt:
        'Present a balanced, hedged argument on why cities should continue funding public libraries in the digital era.',
      defaultMinWords: 50,
      examMinWords: 250,
      requiredKeywords: ['libraries', 'digital'],
      targetLexis: ['while', 'consequently', 'cohesion', 'disproportionately', 'workspace', 'accessible', 'whereas'],
      band8Model:
        'While digital archives make academic texts widely accessible, physical libraries tend to remain essential civic hubs. Beyond lending books, they provide free internet terminals and calm workspaces that encourage interaction among teenagers and retirees alike. Consequently, budget reductions disproportionately affect lower-income families lacking private study rooms at home. Protecting shared libraries therefore strengthens social cohesion far more than purely digital tools ever could.',
      highlightedPhrases: ['tend to remain', 'workspaces', 'Consequently', 'disproportionately', 'cohesion'],
    },
  },
};

export const WRITING_TASK1_UNIT_IDS = ['unit-1', 'unit-6', 'unit-7', 'unit-8', 'unit-10'] as const;
