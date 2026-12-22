// Structured 4-Section Guidebook Content for Units 1–12 (Core Rule, Avoid vs Use, Quick Check).
// Model Phrases pull directly from unit.guidebookVocab so there is zero duplicated text.

export interface GuidebookUnitExtra {
  examTimeCue: string;
  coreBullets: [string, string, string];
  avoidVsUse: {
    avoid: string;
    use: string;
    note: string;
  };
  quickCheck: {
    prompt: string;
    options: [string, string, string];
    correctAnswer: string;
    explanation: string;
  };
}

export const GUIDEBOOK_EXTRAS: Record<string, GuidebookUnitExtra> = {
  'unit-1': {
    examTimeCue: 'Listening P1 • Reading 18m',
    coreBullets: [
      'Track standard fares first, then lock in discounted or revised prices.',
      'In TFNG, match who, when, and quantifiers (all vs registered residents).',
      'Upgrade "big traffic" to collocations like "alleviate congestion".',
    ],
    avoidVsUse: {
      avoid: 'Many people drive cars and this makes big traffic.',
      use: 'Private vehicle dependency creates severe peak-hour congestion.',
      note: 'Replace vague words with academic noun phrases.',
    },
    quickCheck: {
      prompt: 'Which phrase matches IELTS Band 7+ transit writing?',
      options: ['make traffic smaller', 'alleviate traffic congestion', 'stop big cars fast'],
      correctAnswer: 'alleviate traffic congestion',
      explanation: 'Alleviate + congestion is a high-scoring natural collocation.',
    },
  },
  'unit-2': {
    examTimeCue: 'Listening P3 • Reading 20m',
    coreBullets: [
      'Note which speaker proposes an idea versus who changes or accepts it.',
      'For Matching Headings, read the paragraph core claim, not one example.',
      'Distinguish passive familiarity from active spaced retrieval.',
    ],
    avoidVsUse: {
      avoid: 'Re-reading books many times is good for memory.',
      use: 'Spaced active recall doubles long-term knowledge retention.',
      note: 'Use precise cognitive verbs and measurable claims.',
    },
    quickCheck: {
      prompt: 'When choosing a paragraph heading, prioritise:',
      options: ['One small statistic', 'The central main idea', 'The longest sentence'],
      correctAnswer: 'The central main idea',
      explanation: 'Headings summarise the entire paragraph purpose, not a detail.',
    },
  },
  'unit-3': {
    examTimeCue: 'Listening P1 • Summary 1w',
    coreBullets: [
      'Watch price/deposit corrections after "actually" or "sorry".',
      'Copy exact word forms from the passage for ONE WORD ONLY gaps.',
      'Remember hyphenated words like "part-time" count as one IELTS word.',
    ],
    avoidVsUse: {
      avoid: 'Working from home is nice because no bus.',
      use: 'Hybrid schedules enhance flexibility by eliminating lengthy commutes.',
      note: 'Avoid conversational fragments in Academic Writing.',
    },
    quickCheck: {
      prompt: 'How many IELTS words is "part-time"?',
      options: ['One word', 'Two words', 'Invalid hyphen'],
      correctAnswer: 'One word',
      explanation: 'Cambridge counts hyphenated compounds as a single word.',
    },
  },
  'unit-4': {
    examTimeCue: 'Listening P3 • YNNG 20m',
    coreBullets: [
      'Listen for the real obstacle after dismissing an assumed problem.',
      'In YNNG, check the writer stance specifically—not general facts.',
      'Use hedged balance ("While digital tools aid speed, print aids focus").',
    ],
    avoidVsUse: {
      avoid: 'Laptops are bad so schools should stop all of them.',
      use: 'Banning laptops outright ignores the efficiency of searchable citations.',
      note: 'Avoid extreme absolutes; state balanced academic nuance.',
    },
    quickCheck: {
      prompt: 'YNNG differs from TFNG because it tests:',
      options: ['Dates only', 'The writer’s views or claims', 'Word spelling'],
      correctAnswer: 'The writer’s views or claims',
      explanation: 'YNNG checks agreement with the author’s opinion or claim.',
    },
  },
  'unit-5': {
    examTimeCue: 'Listening P4 • Cause/Effect',
    coreBullets: [
      'Use lecture signposts ("Turning now to", "However") to track shifts.',
      'Separate percentages from degrees Celsius when answering figures.',
      'Link cause and effect explicitly with "consequently" or "resulting in".',
    ],
    avoidVsUse: {
      avoid: 'Cities put concrete everywhere so water made floods.',
      use: 'Impermeable concrete accelerated runoff, intensifying seasonal flooding.',
      note: 'Connect mechanisms with precise verbs like "accelerated".',
    },
    quickCheck: {
      prompt: 'Which signpost introduces a warning or contrast?',
      options: ['Firstly', 'Turning now to', 'However'],
      correctAnswer: 'However',
      explanation: '"However" signals a limitation, warning, or opposing point.',
    },
  },
  'unit-6': {
    examTimeCue: 'Listening P3 • Paraphrase',
    coreBullets: [
      'Catch speaker tone words ("sceptical", "tiny sample") right away.',
      'Scan for synonyms rather than identical words ("sedentary" = inactive).',
      'Always evaluate study sample size before accepting conclusions.',
    ],
    avoidVsUse: {
      avoid: 'People who sit a lot get sick more easily.',
      use: 'Sedentary lifestyles significantly elevate long-term health risks.',
      note: 'Prefer concise academic adjectives over multi-word clauses.',
    },
    quickCheck: {
      prompt: 'Which word paraphrases "physically inactive daily routine"?',
      options: ['sedentary', 'preventative', 'temporary'],
      correctAnswer: 'sedentary',
      explanation: '"Sedentary" describes spending long hours seated or inactive.',
    },
  },
  'unit-7': {
    examTimeCue: 'Listening Map • Sentence <=2w',
    coreBullets: [
      'Start every map route from the named entrance and compass North.',
      'Trace sequentially: left/right, past landmark, behind/opposite.',
      'Check sentence grammar and word cap (<= 2 words) after filling gaps.',
    ],
    avoidVsUse: {
      avoid: 'They fixed old buildings instead of breaking them down.',
      use: 'Adaptive reuse preserves heritage architecture while diverting landfill waste.',
      note: 'Nominalisation lifts Task 2 cohesion and lexical score.',
    },
    quickCheck: {
      prompt: 'Entering Main Gate facing North, "west" is on your:',
      options: ['Left', 'Right', 'Behind'],
      correctAnswer: 'Left',
      explanation: 'When facing North, West lies directly to your left.',
    },
  },
  'unit-8': {
    examTimeCue: 'Listening P4 • Locating Info',
    coreBullets: [
      'Follow process markers ("First", "Immediately after", "Finally").',
      'Reject warnings ("never plastic bottles") as trap distractors.',
      'In Locating Info, scan paragraphs for examples, risks, or policies.',
    ],
    avoidVsUse: {
      avoid: 'Investors only want fast money so labs suffer.',
      use: 'Short-term profit horizons risk starving foundational empirical research.',
      note: 'Replace informal phrasing with measured academic register.',
    },
    quickCheck: {
      prompt: 'Which connector marks the concluding stage of a process?',
      options: ['First', 'Finally', 'Meanwhile'],
      correctAnswer: 'Finally',
      explanation: '"Finally" signals the last step in a flowchart or lecture.',
    },
  },
  'unit-9': {
    examTimeCue: 'Listening P3 • Inference',
    coreBullets: [
      'Match each episode/item carefully to the right speaker comment.',
      'Watch closing conditions ("provided that...") to gauge writer tone.',
      'Use contrast connectors like "whereas" for direct comparisons.',
    ],
    avoidVsUse: {
      avoid: 'People like reading movie words so small films grew.',
      use: 'Accurate subtitling opened global audiences to regional storytelling.',
      note: 'Keep phrasing concise and domain-specific.',
    },
    quickCheck: {
      prompt: 'Positive praise plus a "provided that" condition indicates:',
      options: ['Complete hostility', 'Cautious optimism', 'Indifference'],
      correctAnswer: 'Cautious optimism',
      explanation: 'Qualified positivity is the hallmark of cautious optimism.',
    },
  },
  'unit-10': {
    examTimeCue: 'Listening P1 • Fact/Opinion',
    coreBullets: [
      'Separate last year’s baseline column from this year’s updated column.',
      'Facts cite verifiable records; opinions use evaluative labels ("ideal").',
      'Check measurement units (tonnes, percent, thousand) every time.',
    ],
    avoidVsUse: {
      avoid: 'The chart shows numbers went up a bit and down.',
      use: 'Northern port volume climbed by 13,000 tonnes while rail dipped.',
      note: 'Quote exact magnitudes and clear comparative verbs.',
    },
    quickCheck: {
      prompt: '"This policy is an ideal blueprint for growth" is:',
      options: ['A fact', 'An opinion', 'A statistic'],
      correctAnswer: 'An opinion',
      explanation: '"Ideal blueprint" is a subjective value judgement.',
    },
  },
  'unit-11': {
    examTimeCue: 'Listening P1 • Short Ans <=3w',
    coreBullets: [
      'Wait through hesitations ("sorry, hang on!") for the final slot.',
      'Contrast free inclusions against paid extras clearly.',
      'Drop extra leading articles ("the") unless required by word limit.',
    ],
    avoidVsUse: {
      avoid: 'Too many tourists break water things and make rents big.',
      use: 'Unchecked visitor volume strains freshwater supply and raises rents.',
      note: 'Tighten verbs ("strains", "raises") for Band 7+ precision.',
    },
    quickCheck: {
      prompt: 'When a speaker says "sorry, hang on", you should:',
      options: ['Lock the first answer', 'Wait for the correction', 'Skip the question'],
      correctAnswer: 'Wait for the correction',
      explanation: 'Self-correction pivots always replace the earlier decoy.',
    },
  },
  'unit-12': {
    examTimeCue: 'Listening P4 • Para Match',
    coreBullets: [
      'Listen after "Nevertheless" for the speaker’s balanced main finding.',
      'Separate total study length from post-programme years.',
      'Match paragraph themes by function: services, trust, or impact.',
    ],
    avoidVsUse: {
      avoid: 'Libraries are not only books but good places to sit.',
      use: 'Municipal libraries function as vital pillars of social cohesion.',
      note: 'Use institutional nouns and cohesive framing.',
    },
    quickCheck: {
      prompt: 'Which marker introduces a balanced main conclusion?',
      options: ['Nevertheless', 'First of all', 'For instance'],
      correctAnswer: 'Nevertheless',
      explanation: '"Nevertheless" pivots from limits to the central finding.',
    },
  },
};
