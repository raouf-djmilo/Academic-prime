import { UnitModule } from '../../types/ielts';

/**
 * Units 2 & 3 matching the authentic 12-Unit IELTS Core Curriculum:
 * - Unit 2: Education & University Life
 * - Unit 3: Work, Careers & Remote Life
 */
export const EDU_WORK_UNITS: UnitModule[] = [
  {
    id: 'unit-2',
    number: 2,
    icon: '',
    categoryLabel: 'Academic Life',
    title: 'Education & University Life',
    subtitle: 'Seminars, headings & opinions',
    themeColor: '#58CC02',
    themeLip: '#46A302',
    examSkills: {
      listening: 'Part 3 Dialogue',
      reading: 'Matching Headings',
      writing: 'Opinion Essay',
      speaking: 'Part 2 Study Memory',
    },
    guidebookGrammarTitle: 'Complex Concession Clauses (Although / Despite)',
    guidebookGrammarRule:
      'Support nuanced opinions with concession: "Although online lectures boost flexibility, campus seminars remain crucial for debate." / "Despite the tuition fees, postgraduate research pays off long-term."',
    guidebookDistractors: [
      'Matching Headings: Pick the main idea of the WHOLE paragraph, never a single example mentioned in one sentence.',
      'Part 3 Dialogues: Track who agrees or disagrees with whom — the tutor’s opinion often overrides a student’s initial guess.',
    ],
    guidebookConnectors: ['Although', 'Despite', 'Furthermore', 'In my view', 'As a result'],
    guidebookVocab: [
      {
        word: 'Curriculum',
        ipa: '/kəˈrɪk.jʊ.ləm/',
        pos: 'noun',
        bandLevel: 'AWL Core',
        meaningAr: 'المنهج الدراسي',
        meaningEn: 'The subjects and content taught inside a course or school.',
        collocation: 'comprehensive curriculum',
        example: 'Universities are updating the curriculum to emphasise practical research skills.',
      },
      {
        word: 'Retention',
        ipa: '/rɪˈten.ʃən/',
        pos: 'noun',
        bandLevel: 'AWL Core',
        meaningAr: 'الاحتفاظ بالمعلومات في الذاكرة',
        meaningEn: 'The ability to remember and recall learned material.',
        collocation: 'long-term retention',
        example: 'Spaced repetition substantially improves long-term vocabulary retention.',
      },
      {
        word: 'Accessible',
        ipa: '/əkˈses.ə.bəl/',
        pos: 'adj',
        bandLevel: 'AWL Core',
        meaningAr: 'سهل الوصول ومتاح للجميع',
        meaningEn: 'Easy to reach, use, or afford.',
        collocation: 'accessible higher education',
        example: 'Digital libraries make peer-reviewed journals accessible to remote learners.',
      },
    ],
    listening: {
      title: 'Section 3: Seminar Presentation Planning',
      accentLabel: 'British English (UK)',
      accentLang: 'en-GB',
      telegramFileKey: 'tg_audio_unit2_sec3_edu',
      context: 'Two students agree on the best revision strategy before their final psychology seminar.',
      transcript: [
        { speaker: 'Omar', line: 'I planned to re-read the entire textbook twice the night before our seminar.' },
        { speaker: 'Clara', line: 'Actually, our tutor warned that passive reading fades fast. She suggested testing ourselves with brief flashcards over five days instead.' },
        { speaker: 'Omar', line: 'Good point—let’s switch to daily active recall quizzes starting Monday.' },
      ],
      questions: [
        {
          id: 'u2-l1',
          type: 'mcq',
          prompt: 'Which revision method do the students finally agree to use?',
          options: [
            'Re-reading the whole textbook twice',
            'Daily active recall quizzes',
            'Watching recorded lectures nonstop',
            'Skipping seminar preparation',
          ],
          correctAnswer: 'Daily active recall quizzes',
          hint: 'Listen to what Omar agrees to switch to after Clara quotes the tutor.',
          explanation: 'Re-reading is Omar’s initial decoy; both agree on daily active recall quizzes.',
          distractorTrap: {
            decoy: 'Re-read the entire textbook twice',
            trueValue: 'Daily active recall quizzes',
            transcriptDecoyPhrase: 're-read the entire textbook twice',
            transcriptAnswerPhrase: 'daily active recall quizzes',
          },
        },
      ],
    },
    reading: {
      title: 'Why Spaced Retrieval Outperforms Cramming',
      sourceLabel: 'IELTS Academic Reading · 125 words',
      wordCount: 125,
      paragraphs: [
        'For decades, students relied on late-night cramming before exams because rereading familiar notes creates an illusion of mastery. However, longitudinal classroom trials show that short, spaced review sessions double long-term retention over six weeks.',
        'Rather than eliminating lectures, forward-looking faculties combine brief concept explanations with low-stakes retrieval quizzes at the end of every week.',
      ],
      questions: [
        {
          id: 'u2-r1',
          type: 'tfng',
          prompt: 'What is the best heading for Paragraph 1?',
          options: [
            'The Illusion of Cramming vs Evidence for Spaced Review',
            'Why Tuition Fees Are Rising Globally',
            'How to Build Larger Lecture Halls',
          ],
          correctAnswer: 'The Illusion of Cramming vs Evidence for Spaced Review',
          evidenceQuote: 'rereading familiar notes creates an illusion of mastery... spaced review sessions double long-term retention',
          explanation: 'Matching headings capture the full contrast between cramming and spaced retrieval.',
        },
      ],
    },
    writing: {
      id: 'u2-w1',
      taskType: 'Task 2',
      prompt: 'Opinion Essay: Should universities prioritize practical job skills over pure academic theory?',
      weakSentence: 'Universities should teach job skills because jobs are important. Theory is sometimes boring.',
      targetConnectors: ['Although', 'Despite', 'In my view', 'Furthermore'],
      targetAcademicWords: ['curriculum', 'retention', 'accessible', 'enhance', 'comprehensive'],
      band8Model:
        'Although foundational theory remains essential for analytical thinking, modern curricula should integrate practical placements. In my view, blending empirical research with real projects enhances graduate readiness and produces comprehensive career preparation.',
      minWords: 28,
      checklist: [
        'Write at least 28 words',
        'Include a clear opinion marker (In my view) + concession (Although/Despite)',
        'Use 2+ academic education words',
      ],
    },
    speaking: [
      {
        id: 'u2-s1',
        part: 'Part 2',
        question: 'Describe a memorable learning experience or class that helped you grow.',
        band8Sample:
          'One course that genuinely shaped my thinking was a university research seminar. Although the curriculum felt demanding at first, collaborative feedback substantially boosted my confidence and retention.',
        keyPhrases: ['curriculum', 'demanding', 'substantially', 'retention'],
        targetWpm: [115, 150],
      },
    ],
    checkpointQuestions: [
      {
        id: 'u2-cp1',
        skill: 'reading',
        prompt: 'What is the golden rule for IELTS Matching Headings?',
        options: [
          'Summarize the paragraph’s overall main idea, not one minor example',
          'Pick the heading that repeats a single rare word',
          'Only read the very last word of each paragraph',
        ],
        correctAnswer: 'Summarize the paragraph’s overall main idea, not one minor example',
        explanation: 'Headings test macro-comprehension of the entire paragraph.',
      },
      {
        id: 'u2-cp2',
        skill: 'writing',
        prompt: 'Which structure is grammatically accurate?',
        options: [
          'Despite the demanding curriculum, students performed well.',
          'Despite the curriculum was demanding, students performed well.',
          'Although the demanding curriculum, students performed well.',
        ],
        correctAnswer: 'Despite the demanding curriculum, students performed well.',
        explanation: '"Despite" takes a noun phrase; "Although" takes a full clause.',
      },
    ],
  },
  {
    id: 'unit-3',
    number: 3,
    icon: '',
    categoryLabel: 'Career & Work',
    title: 'Work, Careers & Remote Life',
    subtitle: 'Notes, summaries & hybrid work',
    themeColor: '#CE82FF',
    themeLip: '#A55EEA',
    examSkills: {
      listening: 'Note Completion',
      reading: 'Summary Completion',
      writing: 'Adv / Disadv Essay',
      speaking: 'Part 1 Work & Routine',
    },
    guidebookGrammarTitle: 'Weighing Advantages vs Disadvantages Objectively',
    guidebookGrammarRule:
      'Use parallel comparison clauses: "On the one hand, hybrid work eliminates exhausting commutes; on the other hand, prolonged isolation can erode team mentorship."',
    guidebookDistractors: [
      'Note Completion: Match the exact grammatical form (singular noun vs plural noun) before writing the answer.',
      'Paraphrase Alert: Summary completion prompts rephrase sentences from the passage—search by meaning.',
    ],
    guidebookConnectors: ['On the one hand', 'On the other hand', 'Nevertheless', 'Consequently', 'Similarly'],
    guidebookVocab: [
      {
        word: 'Flexibility',
        ipa: '/ˌflek.səˈbɪl.ə.ti/',
        pos: 'noun',
        bandLevel: 'AWL Core',
        meaningAr: 'المرونة في العمل أو الجدول',
        meaningEn: 'Ability to adapt schedules or locations easily.',
        collocation: 'workplace flexibility',
        example: 'Workplace flexibility improves retention among experienced staff.',
      },
      {
        word: 'Productivity',
        ipa: '/ˌprɒd.ʌkˈtɪv.ə.ti/',
        pos: 'noun',
        bandLevel: 'AWL Core',
        meaningAr: 'الإنتاجية وكفاءة الإنجاز',
        meaningEn: 'The rate at which useful work is completed.',
        collocation: 'boost team productivity',
        example: 'Clear goals boost team productivity during remote sprints.',
      },
      {
        word: 'Disparity',
        ipa: '/dɪˈspær.ə.ti/',
        pos: 'noun',
        bandLevel: 'AWL Core',
        meaningAr: 'فجوة أو تفاوت',
        meaningEn: 'A noticeable imbalance or gap between groups.',
        collocation: 'wage disparity',
        example: 'Remote opportunities can reduce regional wage disparity over time.',
      },
    ],
    listening: {
      title: 'Section 1: Co-Working Desk Membership Form',
      accentLabel: 'Australian English (AU)',
      accentLang: 'en-AU',
      telegramFileKey: 'tg_audio_unit3_sec1_work',
      context: 'A freelancer fills in membership details over the phone.',
      transcript: [
        { speaker: 'Host', line: 'Our quiet-zone desk is £140 per month, or £115 if you only need weekday mornings until 1 PM.' },
        { speaker: 'Caller', line: 'Weekday mornings work perfectly—please put me down for the £115 plan starting next Monday.' },
      ],
      questions: [
        {
          id: 'u3-l1',
          type: 'mcq',
          prompt: 'Which monthly membership fee will the caller pay?',
          options: ['£140', '£115', '£150', '£95'],
          correctAnswer: '£115',
          hint: 'Confirm the plan the caller actually selects.',
          explanation: '£140 is the full quiet-zone option; the caller selects the £115 weekday morning plan.',
        },
      ],
    },
    reading: {
      title: 'Hybrid Schedules in Modern Workplaces',
      sourceLabel: 'IELTS Academic Reading · 120 words',
      wordCount: 120,
      paragraphs: [
        'Post-pandemic workplace surveys show that employees value hybrid flexibility because cutting daily commuting frees up hours for rest and family. At the same time, managers notice that junior staff often learn informal problem-solving faster during in-person collaboration.',
      ],
      questions: [
        {
          id: 'u3-r1',
          type: 'tfng',
          prompt: 'In-person collaboration remains helpful for mentoring junior employees.',
          options: ['TRUE', 'FALSE', 'NOT GIVEN'],
          correctAnswer: 'TRUE',
          evidenceQuote: 'junior staff often learn informal problem-solving faster during in-person collaboration.',
          explanation: 'Matches the passage directly.',
        },
      ],
    },
    writing: {
      id: 'u3-w1',
      taskType: 'Task 2',
      prompt: 'Evaluate the advantages and disadvantages of remote working for modern companies.',
      weakSentence: 'Working from home is good because no traffic. It is bad because people feel alone.',
      targetConnectors: ['On the one hand', 'On the other hand', 'Consequently', 'Nevertheless'],
      targetAcademicWords: ['flexibility', 'productivity', 'commute', 'disparity', 'efficient'],
      band8Model:
        'On the one hand, remote work grants employees remarkable flexibility and eliminates exhausting daily commutes, often boosting focused productivity. On the other hand, reduced face-to-face contact may hinder mentorship; nevertheless, balanced hybrid schedules offer an efficient compromise.',
      minWords: 28,
      checklist: [
        'Present both advantages and disadvantages',
        'Use 2+ contrast/balance connectors',
        'Include 2+ academic workplace terms',
      ],
    },
    speaking: [
      {
        id: 'u3-s1',
        part: 'Part 1',
        question: 'Would you prefer a fully remote job or a hybrid office schedule? Why?',
        band8Sample:
          'I prefer a hybrid schedule because it combines the flexibility of home study with genuine team collaboration. Eliminating half my weekly commute saves energy and lifts my overall productivity.',
        keyPhrases: ['hybrid', 'flexibility', 'commute', 'productivity'],
        targetWpm: [115, 150],
      },
    ],
    checkpointQuestions: [
      {
        id: 'u3-cp1',
        skill: 'listening',
        prompt: 'What should you always check before writing a Note Completion answer?',
        options: [
          'Exact word limit and grammatical form (singular/plural/noun/number)',
          'Whether it rhymes with the previous word',
          'Always capitalize every single letter',
        ],
        correctAnswer: 'Exact word limit and grammatical form (singular/plural/noun/number)',
        explanation: 'Exceeding the word limit or missing a plural -s loses the entire mark.',
      },
    ],
  },
];
