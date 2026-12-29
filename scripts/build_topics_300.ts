// Vox Duel v2 — Academic 300-Topic Schema Map Builder (10 Domains x 30 Topics = 300)
// - Strictly partitioned into 30 cells: 10 Domains x 3 Ladders (relaxed / standard / pro) x 10 Topics each
// - Preserves ALL 44 legacy VOX_TOPIC_IDS verbatim for seamless backward compatibility
// - Enforces automated QA gates:
//     * Exactly 300 unique IDs & unique titles
//     * Exact 10 topics per (domain, ladder) cell
//     * angle.length <= 58 chars, zero emojis
//     * powerWord & helperWords strictly disjoint from tabooWords
//     * IRT beta strictly inside ladder window
// - Emits:
//     1) public/packs/topics-300.json (client lazy pack, 0 KB boot bundle impact)
//     2) tgcloud/lib/topicIndex300.js (compact O(1) V8-isolate server index)
//     3) tgcloud/lib/topicIndex150.js & topicIndex500.js (backward-compat re-exports)
import fs from 'node:fs';
import path from 'node:path';

export const TOPIC_DOMAINS_300 = [
  'Daily Life',
  'Work & Career',
  'Education & Study',
  'Tech & AI',
  'Travel & Culture',
  'Health & Mind',
  'Society & Ethics',
  'Money & Choices',
  'Nature & Climate',
  'Arts & Media',
] as const;

export type VoxDomainV2 = (typeof TOPIC_DOMAINS_300)[number];
export type VoxLadderV2 = 'relaxed' | 'standard' | 'pro';
export type VoxCefrV2 = 'A2' | 'B1' | 'B2' | 'C1';
export type VoxCognitiveTask = 'preference' | 'habit' | 'compare' | 'reason' | 'tradeoff' | 'policy';

// Tuple format for compact, zero-duplication authoring:
// [id, title, angle (<=58 chars), powerWord, secondHelper, taboo1, taboo2, starterCue]
type RawTopicTuple = readonly [
  id: string,
  title: string,
  angle: string,
  powerWord: string,
  secondHelper: string,
  taboo1: string,
  taboo2: string,
  starterCue: string,
];

const HLR_CYCLE: ReadonlyArray<readonly [string, string]> = [
  ['spelling', 'missing_article'],
  ['pos_verb_slot', 'question_format'],
  ['collocation', 'incomplete_sentence'],
  ['tense_echo', 'word_order'],
  ['pace_fluency', 'spoken_insertions'],
];

const LEGACY_44_IDS = [
  'barber-shop', 'coffee-shop', 'grocery-market', 'neighborhood', 'weekend-plans', 'cooking-dinner',
  'forests', 'ocean-beaches', 'weather-seasons', 'mountains', 'city-parks', 'pets-animals',
  'smartphones', 'social-media', 'online-shopping', 'video-games', 'music-streaming', 'cyber-privacy',
  'airports-flights', 'public-transport', 'hotels-stay', 'road-trips', 'packing-suitcase', 'visiting-new-city',
  'morning-routine', 'night-sleep', 'cleaning-home', 'time-management', 'saving-money',
  'remote-work', 'job-interviews', 'teamwork', 'dream-career', 'customer-service',
  'learning-english', 'exam-stress', 'libraries', 'favorite-teacher', 'online-courses',
  'gym-exercise', 'healthy-food', 'doctor-clinic', 'stress-relief', 'drinking-water',
] as const;

const LADDER_BETAS: Record<VoxLadderV2, readonly number[]> = {
  relaxed: [-0.65, -0.6, -0.55, -0.5, -0.45, -0.4, -0.35, -0.3, -0.25, -0.2],
  standard: [-0.1, -0.05, 0.0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35],
  pro: [0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.85, 0.95],
};

const BANK: Record<VoxDomainV2, Record<VoxLadderV2, readonly RawTopicTuple[]>> = {
  // =========================================================================
  // 0. DAILY LIFE (30)
  // =========================================================================
  'Daily Life': {
    relaxed: [
      ['coffee-shop', 'Coffee Shop', 'Studying in lively cafes vs. quiet rooms at home.', 'atmosphere', 'focus', 'coffee', 'drink', 'Why do you prefer studying in...'],
      ['barber-shop', 'Barber Shop', 'Paying for a skilled barber vs. quick cheap trims.', 'grooming', 'patient', 'hair', 'cut', 'How often do you choose quality...'],
      ['grocery-market', 'Grocery Market', 'Local street markets vs. big air-conditioned stores.', 'fresh', 'produce', 'buy', 'food', 'What do you usually check before...'],
      ['neighborhood', 'Your Neighborhood', 'Living on a lively street vs. a quiet block.', 'peaceful', 'community', 'live', 'nice', 'What makes a neighborhood feel...'],
      ['weekend-plans', 'Weekend Plans', 'Planning every weekend hour vs. keeping days free.', 'spontaneous', 'relax', 'weekend', 'fun', 'How do you like to spend...'],
      ['cooking-dinner', 'Cooking Dinner', 'Homemade meals at home vs. ordering quick takeout.', 'homemade', 'convenient', 'cook', 'eat', 'Which dish do you enjoy making...'],
      ['morning-routine', 'Morning Routine', 'Waking up early and calm vs. rushing out late.', 'consistent', 'energy', 'morning', 'early', 'Which morning habit sets your...'],
      ['night-sleep', 'Sleep & Bedtime', 'Phones right before bed vs. screen-free bedrooms.', 'quality', 'restful', 'sleep', 'bed', 'How does screen time affect your...'],
      ['cleaning-home', 'Cleaning & Chores', 'Tidying a little daily vs. one big weekly clean.', 'organized', 'schedule', 'clean', 'room', 'Which habit keeps a home...'],
      ['family-dinners', 'Family Dinners', 'Shared phone-free dinners vs. eating separately.', 'tradition', 'connect', 'family', 'dinner', 'How do shared meals change the...'],
    ],
    standard: [
      ['time-management', 'Time Management', 'Paper to-do lists vs. digital reminder apps.', 'priority', 'deadline', 'time', 'busy', 'How do you decide which task...'],
      ['living-alone', 'Living Alone', 'Solo independence vs. splitting rent with roommates.', 'independent', 'privacy', 'alone', 'house', 'What is the hardest part of...'],
      ['minimalist-home', 'Owning Less', 'Keeping only essentials vs. holding onto keepsakes.', 'clutter', 'essential', 'keep', 'thing', 'Would daily life feel calmer if...'],
      ['local-bakery', 'Local Bakeries', 'Warm daily bakery loaves vs. weekly packaged bread.', 'artisan', 'flavor', 'bread', 'shop', 'Why do people still wait for...'],
      ['night-owl', 'Early vs Night Owls', 'Late-night creativity vs. sharp sunrise focus.', 'productive', 'rhythm', 'night', 'day', 'When does your mind solve hard...'],
      ['gift-giving', 'Choosing Gifts', 'Giving cash envelopes vs. picking personal gifts.', 'thoughtful', 'practical', 'gift', 'give', 'Which type of present leaves a...'],
      ['weekend-chores', 'Sharing Chores', 'Strict chore checklists vs. informal teamwork.', 'fairness', 'expectation', 'help', 'work', 'What usually causes tension when...'],
      ['rainy-days', 'Rainy Afternoons', 'Cozy reading indoors vs. running errands anyway.', 'cozy', 'mood', 'rain', 'home', 'How does gloomy weather shift your...'],
      ['cooking-vs-baking', 'Everyday Recipes', 'Following exact steps vs. improvising freely.', 'experiment', 'ingredient', 'recipe', 'make', 'What happens when you improvise...'],
      ['commute-habits', 'Daily Commute', 'Turning commute time into study vs. pure rest.', 'commute', 'unwind', 'bus', 'way', 'How should people use their daily...'],
    ],
    pro: [
      ['micro-apartments', 'Micro Apartments', 'Compact downtown flats vs. spacious suburban homes.', 'density', 'livable', 'small', 'flat', 'Should cities prioritize compact housing over...'],
      ['slow-living', 'Slow Living Movement', 'Deliberately slowing down vs. chasing peak output.', 'deliberate', 'burnout', 'slow', 'fast', 'What social pressures make slowing down...'],
      ['multi-gen-homes', 'Multigenerational Homes', 'Three generations under one roof vs. solo households.', 'support', 'autonomy', 'parent', 'old', 'How do shared family homes reshape...'],
      ['smart-home-reliance', 'Automated Homes', 'Hands-free home sensors vs. manual daily control.', 'seamless', 'fragile', 'smart', 'home', 'When does home automation reduce rather than...'],
      ['third-places', 'Vanishing Third Places', 'Free community hangouts vs. pay-to-stay venues.', 'belonging', 'civic', 'place', 'cafe', 'What happens to communities when free...'],
      ['food-delivery-shift', 'Delivery App Culture', 'Instant doorstep meals vs. losing cooking skills.', 'dependency', 'convenience', 'order', 'food', 'How are delivery platforms reshaping modern...'],
      ['hyper-scheduling', 'Over-Scheduled Lives', 'Optimizing every minute vs. leaving boredom space.', 'margin', 'creativity', 'plan', 'calendar', 'Why might unstructured boredom matter for...'],
      ['neighbor-trust', 'Modern Neighbor Trust', 'Knowing every neighbor vs. polite urban anonymity.', 'reciprocity', 'trust', 'neighbor', 'street', 'Why has everyday trust between neighbors...'],
      ['subscription-living', 'Renting Everything', 'Subscribing to cars and furniture vs. ownership.', 'ownership', 'flexibility', 'rent', 'buy', 'What are the long-term risks of...'],
      ['habit-architecture', 'Designing Habits', 'Shaping your environment vs. relying on willpower.', 'willpower', 'friction', 'habit', 'change', 'Why does environment design often outperform...'],
    ],
  },

  // =========================================================================
  // 1. WORK & CAREER (30)
  // =========================================================================
  'Work & Career': {
    relaxed: [
      ['remote-work', 'Remote Work', 'Working from home vs. sitting together in an office.', 'flexible', 'focus', 'work', 'home', 'Do you feel more focused working...'],
      ['job-interviews', 'Job Interviews', 'Preparing clear stories vs. feeling nervous live.', 'confident', 'prepare', 'job', 'boss', 'What question makes candidates feel...'],
      ['teamwork', 'Teamwork', 'Solving tasks in a group vs. working solo.', 'cooperate', 'share', 'team', 'people', 'What makes a group project run...'],
      ['dream-career', 'Dream Career', 'Chasing personal passion vs. high starting salary.', 'passion', 'stable', 'dream', 'money', 'If money were not a worry...'],
      ['customer-service', 'Customer Service', 'Polite human support vs. fast automated menus.', 'polite', 'helpful', 'service', 'wait', 'How do you usually react when...'],
      ['first-job', 'First Job Lessons', 'Part-time entry jobs vs. waiting for internships.', 'experience', 'practical', 'first', 'pay', 'What practical lesson did a first...'],
      ['office-dress', 'Office Dress Codes', 'Formal suits for respect vs. casual daily comfort.', 'comfort', 'formal', 'clothes', 'wear', 'Does dressing formally change how...'],
      ['work-friends', 'Workplace Friends', 'Close friends at work vs. keeping clear boundaries.', 'rapport', 'boundary', 'friend', 'office', 'Should coworkers stay strictly formal or...'],
      ['morning-meetings', 'Team Meetings', 'Short daily stand-ups vs. long weekly meetings.', 'brief', 'update', 'meet', 'talk', 'When do workplace meetings feel truly...'],
      ['desk-setup', 'Workspace Setup', 'Minimal clean desks vs. cozy personalized spaces.', 'tidy', 'ergonomic', 'desk', 'chair', 'How does your workspace affect your...'],
    ],
    standard: [
      ['side-hustles', 'Side Hustles', 'Monetizing a hobby vs. keeping hobbies for joy.', 'income', 'pressure', 'hobby', 'money', 'What happens to joy when hobbies...'],
      ['work-deadlines', 'Tight Deadlines', 'Strict time pressure vs. generous quality timelines.', 'momentum', 'quality', 'fast', 'finish', 'Do tight deadlines sharpen or hurt...'],
      ['mentorship', 'Finding a Mentor', 'One experienced mentor vs. fast online tutorials.', 'guidance', 'perspective', 'learn', 'advice', 'What advice can only an experienced...'],
      ['career-feedback', 'Honest Feedback', 'Blunt direct critiques vs. gentle encouraging notes.', 'constructive', 'growth', 'tell', 'wrong', 'Which feedback style helps employees improve...'],
      ['freelance-life', 'Freelance Freedom', 'Picking your own hours vs. steady monthly pay.', 'autonomy', 'uncertain', 'free', 'boss', 'Who thrives most under independent freelance...'],
      ['company-culture', 'Company Culture', 'Warm supportive teams vs. prestigious brand names.', 'belonging', 'prestige', 'good', 'place', 'Why do workers leave high-paying jobs...'],
      ['work-travel', 'Business Travel', 'Flying to meet clients vs. saving time on video.', 'rapport', 'exhausting', 'trip', 'fly', 'When is an in-person client visit...'],
      ['job-hopping', 'Switching Jobs', 'Changing roles every two years vs. staying loyal.', 'loyalty', 'advancement', 'stay', 'leave', 'Does switching companies often signal ambition...'],
      ['overtime-culture', 'Working Overtime', 'Staying late to impress vs. logging off on time.', 'boundaries', 'output', 'late', 'hour', 'Why do some offices confuse long...'],
      ['internship-value', 'Paid Internships', 'Unpaid experience roles vs. fair entry wages.', 'fairness', 'entry', 'free', 'work', 'Should unpaid internships still be allowed...'],
    ],
    pro: [
      ['four-day-week', 'Four-Day Work Week', 'Compressing output into four days vs. five-day pace.', 'efficiency', 'burnout', 'day', 'week', 'Could a four-day week raise output...'],
      ['skills-vs-degrees', 'Skills vs Degrees', 'Portfolio assessments vs. university degree gates.', 'credential', 'portfolio', 'degree', 'skill', 'In which fields should practical proof...'],
      ['career-switch', 'Mid-Career Pivot', 'Starting fresh after 35 vs. deepening one specialty.', 'transition', 'reinvent', 'change', 'old', 'What makes a mid-career pivot worth...'],
      ['pay-transparency', 'Salary Transparency', 'Publishing internal pay bands vs. private offers.', 'equity', 'morale', 'salary', 'hide', 'How would open salary bands reshape...'],
      ['ai-hiring-bias', 'Algorithmic Hiring', 'Automated CV screening vs. human recruiter judgment.', 'screening', 'fairness', 'resume', 'pick', 'What hidden risks emerge when software...'],
      ['right-to-disconnect', 'Right to Disconnect', 'Banning after-hours emails vs. global flexibility.', 'recovery', 'availability', 'email', 'night', 'Should labor laws ban work messages...'],
      ['gig-economy-safety', 'Gig Economy Ethics', 'Flexible app work vs. missing health and pensions.', 'precarious', 'protection', 'driver', 'app', 'How should societies protect gig workers...'],
      ['flat-management', 'Flat Hierarchies', 'Boss-free self-managed teams vs. clear leadership.', 'accountable', 'hierarchy', 'manager', 'lead', 'Where do flat boss-free organizations tend...'],
      ['founder-burnout', 'Startup Hustle Myth', 'Relentless startup grind vs. sustainable pacing.', 'sustainable', 'ambition', 'hard', 'startup', 'Why does hustle culture often damage...'],
      ['global-remote-pay', 'Location-Based Pay', 'Equal global salaries vs. local cost-of-living pay.', 'parity', 'remote', 'country', 'wage', 'Should remote firms pay identical salaries...'],
    ],
  },

  // =========================================================================
  // 2. EDUCATION & STUDY (30)
  // =========================================================================
  'Education & Study': {
    relaxed: [
      ['learning-english', 'Learning English', 'Speaking daily with mistakes vs. silent grammar study.', 'fluency', 'confidence', 'english', 'learn', 'Why do learners often hesitate before...'],
      ['exam-stress', 'Exams & Revision', 'Short daily review vs. cramming the night before.', 'retention', 'calm', 'test', 'study', 'Which revision habit lowers exam stress...'],
      ['libraries', 'Libraries & Reading', 'Quiet paper reading vs. fast e-book searching.', 'concentration', 'silence', 'book', 'read', 'What makes a library easier for...'],
      ['favorite-teacher', 'A Great Teacher', 'Strict high standards vs. warm curious mentoring.', 'inspire', 'patience', 'teacher', 'class', 'What quality made your favorite teacher...'],
      ['online-courses', 'Online Classes', 'Flexible recorded lessons vs. live class schedules.', 'discipline', 'flexible', 'online', 'video', 'What helps learners finish an online...'],
      ['homework-load', 'Homework Load', 'Daily practice sheets vs. free evenings for rest.', 'balance', 'practice', 'school', 'home', 'How much homework genuinely helps students...'],
      ['study-music', 'Studying With Music', 'Instrumental playlists vs. complete silent focus.', 'background', 'distract', 'music', 'quiet', 'Does soft music help or distract...'],
      ['handwritten-notes', 'Paper vs Typed Notes', 'Writing notes by hand vs. typing fast on laptops.', 'memory', 'capture', 'write', 'pen', 'Which note-taking method helps you recall...'],
      ['study-partners', 'Study Buddies', 'Reviewing with a partner vs. quiet solo sessions.', 'accountable', 'review', 'friend', 'alone', 'When does studying with a friend...'],
      ['school-trips', 'School Field Trips', 'Real-world visits vs. extra classroom review hours.', 'memorable', 'curious', 'trip', 'visit', 'Why do students remember field trips...'],
    ],
    standard: [
      ['gap-years', 'Taking a Gap Year', 'Working a year before college vs. enrolling right away.', 'maturity', 'direction', 'year', 'school', 'Who benefits most from pausing studies...'],
      ['school-uniforms', 'School Uniforms', 'Uniforms for equality vs. clothing self-expression.', 'equality', 'identity', 'wear', 'school', 'Do uniforms genuinely help students focus...'],
      ['public-speaking', 'Oral Presentations', 'Grading live talks vs. only grading written essays.', 'audience', 'rehearse', 'speak', 'front', 'How can shy students build poise...'],
      ['group-projects', 'Group Assignments', 'Shared group marks vs. individual effort grades.', 'contribution', 'fair', 'group', 'grade', 'How should teachers grade unequal effort...'],
      ['lifelong-learning', 'Learning New Skills', 'Picking up a fresh skill yearly after graduation.', 'curiosity', 'adaptable', 'new', 'learn', 'Why do many adults stop learning...'],
      ['language-immersion', 'Language Immersion', 'Learning via movies and chats vs. formal textbooks.', 'immersion', 'context', 'word', 'speak', 'How effectively can everyday media replace...'],
      ['coding-in-school', 'Coding at School', 'Teaching basic programming vs. focusing on core arts.', 'logical', 'literacy', 'code', 'math', 'Should basic coding be mandatory alongside...'],
      ['financial-literacy', 'Money Skills in School', 'Teaching taxes and budgets vs. pure theory subjects.', 'practical', 'budget', 'money', 'class', 'Which real-life skill is most missing...'],
      ['tutoring-pressure', 'Private Tutoring', 'Extra paid tutors vs. improving public classrooms.', 'advantage', 'rely', 'tutor', 'extra', 'Does heavy private tutoring widen gaps...'],
      ['late-school-starts', 'Later School Starts', 'Starting high school at 9 AM vs. early 7:30 bells.', 'alertness', 'schedule', 'early', 'sleep', 'How would later start times affect...'],
    ],
    pro: [
      ['open-book-exams', 'Open-Book Exams', 'Testing reasoning with notes vs. timed rote memory.', 'reasoning', 'memorize', 'note', 'exam', 'Which exam format better reflects real-world...'],
      ['study-abroad', 'Studying Abroad', 'Facing culture shock abroad vs. local support networks.', 'adapt', 'opportunity', 'country', 'study', 'Which challenge teaches exchange students the...'],
      ['free-university', 'Free University', 'Tax-funded degrees vs. funding vocational trades.', 'tuition', 'taxpayer', 'free', 'college', 'Who benefits most when higher education...'],
      ['standardized-tests', 'Standardized Testing', 'Uniform national exams vs. holistic school portfolios.', 'benchmark', 'narrow', 'score', 'test', 'Do standardized tests measure potential or...'],
      ['ai-plagiarism', 'AI in Classrooms', 'Integrating AI research tools vs. protecting originality.', 'integrity', 'critical', 'cheat', 'ai', 'How should universities redesign assessments around...'],
      ['grade-inflation', 'Grade Inflation', 'High marks for confidence vs. honest strict grading.', 'rigor', 'signal', 'grade', 'high', 'What happens to motivation when top...'],
      ['stem-vs-humanities', 'STEM vs Humanities', 'Funding tech majors vs. preserving philosophy and arts.', 'empathy', 'innovation', 'science', 'art', 'Why might shrinking humanities programs weaken...'],
      ['micro-credentials', 'Short Certifications', 'Focused 6-month certificates vs. 4-year degrees.', 'modular', 'depth', 'short', 'degree', 'Can modular skill badges truly replace...'],
      ['homeschool-debate', 'Homeschooling Trade-offs', 'Tailored home pacing vs. diverse peer socialization.', 'socialize', 'tailored', 'home', 'school', 'What strengths and blind spots define...'],
      ['academic-burnout', 'Student Performance Pressure', 'Elite rankings culture vs. curiosity-driven learning.', 'wellbeing', 'ambition', 'stress', 'rank', 'At what point does academic competition...'],
    ],
  },

  // =========================================================================
  // 3. TECH & AI (30)
  // =========================================================================
  'Tech & AI': {
    relaxed: [
      ['smartphones', 'Smartphones', 'Setting daily phone limits vs. using apps freely.', 'distraction', 'screen', 'phone', 'use', 'How often do you check notifications...'],
      ['social-media', 'Social Media', 'Short feeds hurting focus vs. discovering new ideas.', 'attention', 'scroll', 'video', 'post', 'Do short-form feeds help or hurt...'],
      ['online-shopping', 'Online Shopping', 'Fast doorstep delivery vs. trying items in stores.', 'review', 'return', 'buy', 'shop', 'What makes you trust or doubt...'],
      ['cloud-backups', 'Cloud Photos', 'Saving thousands of files vs. printing real albums.', 'storage', 'memory', 'photo', 'save', 'How many digital photos do people...'],
      ['tech-free-day', 'Offline Sundays', 'Unplugging one full day weekly to reset the mind.', 'recharge', 'unplug', 'internet', 'off', 'What would you miss first during...'],
      ['voice-notes', 'Voice Notes vs Text', 'Quick spoken voice messages vs. scannable texts.', 'clarity', 'convenient', 'voice', 'text', 'When do long voice notes feel...'],
      ['smart-watches', 'Smart Watches', 'Tracking daily steps vs. trusting how you feel.', 'metric', 'habit', 'watch', 'step', 'Do fitness watches motivate people or...'],
      ['phone-battery', 'Always Connected', 'Carrying power banks everywhere vs. unplugging early.', 'battery', 'reachable', 'charge', 'phone', 'Why do people panic when their...'],
      ['e-readers', 'E-Readers vs Paper', 'Carrying 100 books lightly vs. turning real pages.', 'portable', 'texture', 'book', 'screen', 'Which reading format keeps your eyes...'],
      ['typing-vs-voice', 'Voice Typing', 'Dictating messages aloud vs. typing silently fast.', 'accurate', 'handsfree', 'type', 'speak', 'Where does voice dictation beat manual...'],
    ],
    standard: [
      ['cyber-privacy', 'Passwords & Privacy', 'Free convenient apps vs. paying for strong privacy.', 'privacy', 'permission', 'data', 'safe', 'How much privacy are users willing...'],
      ['ai-tutors', 'AI Tutors', 'Instant 24/7 AI answers vs. human teacher empathy.', 'personalized', 'accuracy', 'ai', 'smart', 'Which part of learning still needs...'],
      ['voice-assistants', 'Smart Speakers', 'Voice-controlled homes vs. always-listening mics.', 'convenience', 'record', 'voice', 'ask', 'Where do smart home devices cross...'],
      ['drone-delivery', 'Drone Deliveries', 'Five-minute sky drops vs. noisy crowded skies.', 'logistics', 'noise', 'fly', 'fast', 'Would faster deliveries outweigh noisier skies...'],
      ['phone-repair', 'Repairing Old Tech', 'Repairing phones for five years vs. yearly upgrades.', 'repair', 'durable', 'new', 'old', 'Why do companies discourage repairing older...'],
      ['translation-apps', 'Instant Translation', 'Live translation earbuds vs. learning real languages.', 'nuance', 'culture', 'word', 'speak', 'What gets lost when software translates...'],
      ['notification-detox', 'Notification Fatigue', 'Muting non-urgent alerts vs. staying instantly reachable.', 'urgent', 'calm', 'app', 'stop', 'How quickly does focus improve after...'],
      ['vr-learning', 'Virtual Reality', 'Exploring history in VR vs. traveling physically.', 'immersive', 'experience', 'real', 'see', 'Which experiences become unforgettable inside virtual...'],
      ['chatbots', 'AI Support Chatbots', 'Fast automated replies vs. complex human problems.', 'resolve', 'frustrating', 'bot', 'answer', 'At what moment should chatbots hand...'],
      ['kids-tablets', 'Kids & Screens', 'Delaying phones until 14 vs. guided early access.', 'supervision', 'boundary', 'kid', 'phone', 'At what age should parents introduce...'],
    ],
    pro: [
      ['ai-art', 'AI Art & Copyright', 'Instant generated images vs. protecting human artists.', 'original', 'copyright', 'art', 'picture', 'Should AI-generated artwork require clear labels...'],
      ['driverless-cars', 'Self-Driving Cars', 'Autonomous city fleets vs. keeping human drivers.', 'liability', 'decision', 'car', 'drive', 'What proof would convince citizens to...'],
      ['deepfake-news', 'Deepfake Media', 'Cloned voices and fake clips eroding public trust.', 'verify', 'authentic', 'fake', 'real', 'How can ordinary readers verify whether...'],
      ['algorithm-echo', 'Recommendation Feeds', 'Personalized comfort feeds vs. diverse viewpoints.', 'bubble', 'perspective', 'show', 'like', 'How do ranking algorithms quietly narrow...'],
      ['digital-nomads', 'Digital Nomads', 'Borderless remote life vs. local housing pressure.', 'belonging', 'timezone', 'travel', 'work', 'How do digital nomads impact local...'],
      ['biometric-id', 'Biometric Identity', 'Face scans for speed vs. irreversible privacy loss.', 'consent', 'security', 'face', 'scan', 'Should public spaces allow facial recognition...'],
      ['open-source-ai', 'Open vs Closed AI', 'Open model weights for innovation vs. misuse risks.', 'transparent', 'safeguard', 'open', 'model', 'Do open AI models accelerate safety...'],
      ['right-to-be-forgotten', 'Digital Permanence', 'Erasing old online mistakes vs. preserving records.', 'archive', 'reputation', 'delete', 'past', 'Should people hold a legal right...'],
      ['tech-monopolies', 'Big Tech Power', 'Seamless unified ecosystems vs. healthy competition.', 'monopoly', 'innovate', 'big', 'company', 'When does a tech platform become...'],
      ['brain-interfaces', 'Neural Interfaces', 'Medical mind-link breakthroughs vs. mental privacy.', 'ethics', 'cognitive', 'brain', 'chip', 'What boundaries should govern brain-computer tech...'],
    ],
  },

  // =========================================================================
  // 4. TRAVEL & CULTURE (30)
  // =========================================================================
  'Travel & Culture': {
    relaxed: [
      ['airports-flights', 'Airports & Flights', 'Arriving three hours early vs. cutting boarding close.', 'boarding', 'delay', 'plane', 'wait', 'What part of flying tests your...'],
      ['public-transport', 'Public Transport', 'Fast rush-hour trains vs. calm walks or bike rides.', 'commute', 'reliable', 'bus', 'train', 'How reliable is daily transit in...'],
      ['hotels-stay', 'Hotels & Stays', 'Quiet private hotels vs. lively social hostels.', 'comfort', 'location', 'hotel', 'room', 'Do you value location or comfort...'],
      ['road-trips', 'Road Trips', 'Scenic highway drives vs. fast direct flights.', 'scenic', 'journey', 'car', 'drive', 'What makes a long road trip...'],
      ['packing-suitcase', 'Packing a Suitcase', 'One light backpack vs. checking a full suitcase.', 'essential', 'luggage', 'bag', 'pack', 'Which item do you always regret...'],
      ['visiting-new-city', 'Visiting a New City', 'Famous landmarks vs. wandering quiet side streets.', 'landmark', 'explore', 'city', 'see', 'How do you uncover hidden spots...'],
      ['street-food', 'Street Food Culture', 'Bold cheap street stalls vs. familiar restaurants.', 'local', 'hygiene', 'food', 'eat', 'What clues show a street stall...'],
      ['window-vs-aisle', 'Window vs Aisle', 'Leaning by the window vs. easy aisle legroom.', 'aisle', 'view', 'seat', 'plane', 'Which seat matters most on an...'],
      ['local-phrases', 'Speaking Local Words', 'Learning 20 polite local words vs. using English.', 'respect', 'greeting', 'word', 'speak', 'How do locals react when visitors...'],
      ['staycations', 'Exploring Your Hometown', 'Weekend staycation at home vs. booking flights.', 'discover', 'affordable', 'home', 'trip', 'Which spot in your hometown have...'],
    ],
    standard: [
      ['solo-travel', 'Solo Travel', 'Complete solo freedom vs. sharing trips with friends.', 'freedom', 'confident', 'alone', 'trip', 'Which destination feels safest for first...'],
      ['slow-travel', 'Slow Travel', 'Two weeks in one town vs. five countries in ten days.', 'immerse', 'pace', 'fast', 'place', 'Why do rushed multi-city tours leave...'],
      ['traditional-festivals', 'Local Festivals', 'Preserving old rituals vs. modernizing for crowds.', 'heritage', 'celebrate', 'party', 'old', 'Which traditions survive best across modern...'],
      ['museums', 'Modern Museums', 'Interactive digital exhibits vs. quiet original halls.', 'exhibit', 'curious', 'old', 'see', 'What turns a museum visit from...'],
      ['souvenirs', 'Meaningful Souvenirs', 'Local crafts and spices vs. fridge magnets.', 'handmade', 'keepsake', 'buy', 'gift', 'Which travel keepsake stays useful years...'],
      ['train-vs-plane', 'Trains vs Short Flights', 'City-center high-speed rail vs. budget short flights.', 'carbon', 'scenery', 'train', 'plane', 'When would you choose rail over...'],
      ['cuisine-fusion', 'Fusion Cooking', 'Blending two cuisines vs. keeping classic recipes pure.', 'authentic', 'creative', 'food', 'mix', 'Does mixing cuisines enrich or dilute...'],
      ['architecture', 'Old vs Modern Skylines', 'Restoring historic stone vs. bold glass towers.', 'skyline', 'restore', 'old', 'new', 'Should cities protect old buildings even...'],
      ['hospitality-customs', 'Hosting Guests', 'Formal generous hosting vs. relaxed casual visits.', 'warmth', 'etiquette', 'guest', 'house', 'How do hospitality norms differ between...'],
      ['travel-vlogs', 'Travel Influencers', 'Discovering hidden gems vs. spoiling quiet towns.', 'crowded', 'curated', 'video', 'spot', 'Do viral travel posts help or...'],
    ],
    pro: [
      ['mass-tourism', 'Overcrowded Cities', 'Capping daily visitor tickets vs. open tourism income.', 'heritage', 'resident', 'tourist', 'many', 'How can famous cities protect locals...'],
      ['culture-shock', 'Culture Shock', 'Adapting to unfamiliar customs, timing, and norms.', 'custom', 'resilient', 'new', 'strange', 'Which subtle cultural norm surprises newcomers...'],
      ['slang-evolution', 'Changing Language', 'Online slang enriching speech vs. formal clarity.', 'slang', 'formal', 'word', 'new', 'Should schools teach differences between online...'],
      ['vanishing-languages', 'Endangered Languages', 'Funding minority tongues vs. one global language.', 'preserve', 'identity', 'speak', 'die', 'What does humanity lose whenever a...'],
      ['museum-repatriation', 'Returning Artifacts', 'Returning historic treasures vs. global access hubs.', 'ownership', 'diplomacy', 'museum', 'take', 'Should major museums return historic artifacts...'],
      ['eco-tourism-myth', 'Eco-Tourism Reality', 'Genuine conservation lodges vs. greenwashed resorts.', 'genuine', 'footprint', 'green', 'hotel', 'How can travelers tell authentic eco-tourism...'],
      ['cultural-homogenization', 'Globalized Cities', 'Identical global malls vs. distinct local character.', 'uniform', 'character', 'brand', 'city', 'Are global retail chains erasing what...'],
      ['visa-mobility', 'Passport Mobility', 'Borderless talent exchange vs. national controls.', 'mobility', 'barrier', 'visa', 'border', 'How does unequal passport access shape...'],
      ['dark-tourism', 'Memorial Tourism', 'Visiting historic tragedies to learn vs. disrespect.', 'solemn', 'respectful', 'photo', 'sad', 'Where is the ethical line when...'],
      ['urban-gentrification', 'Short-Term Rentals', 'Tourist rental profits vs. rising local housing costs.', 'displace', 'regulate', 'rent', 'local', 'Should historic cities restrict short-term vacation...'],
    ],
  },

  // =========================================================================
  // 5. HEALTH & MIND (30)
  // =========================================================================
  'Health & Mind': {
    relaxed: [
      ['gym-exercise', 'Gym & Exercise', 'Lifting weights indoors vs. outdoor walking and sports.', 'stamina', 'consistent', 'gym', 'run', 'Which workout habit feels easiest to...'],
      ['healthy-food', 'Healthy Eating', 'Cutting added sugar vs. allowing weekend treats.', 'balanced', 'nutrition', 'sugar', 'food', 'Why do super strict diets often...'],
      ['doctor-clinic', 'Doctor & Clinic', 'Annual health check-ups vs. visiting only when sick.', 'preventive', 'symptom', 'sick', 'doctor', 'What stops people from scheduling regular...'],
      ['stress-relief', 'Handling Stress', 'Short daily walks and breathing vs. long weekends off.', 'unwind', 'calm', 'stress', 'relax', 'What simple habit helps you calm...'],
      ['drinking-water', 'Hydration & Energy', 'Carrying a water bottle vs. relying on coffee all day.', 'hydrate', 'refill', 'water', 'drink', 'Do you notice a difference when...'],
      ['power-naps', 'Afternoon Naps', '20-minute recharge naps vs. pushing until bedtime.', 'refresh', 'groggy', 'nap', 'sleep', 'Do short afternoon naps boost or...'],
      ['walking-steps', 'Daily Walking', 'Hitting 8,000 daily steps vs. intense gym bursts.', 'steady', 'posture', 'walk', 'step', 'How does a daily walk clear...'],
      ['team-sports', 'Team Sports', 'Social leagues with friends vs. solo running.', 'camaraderie', 'active', 'sport', 'play', 'What keeps adults playing recreational team...'],
      ['home-workouts', 'Home Workouts', 'Living-room routines vs. paying for gym memberships.', 'routine', 'space', 'home', 'gym', 'What makes home exercise harder to...'],
      ['eye-strain', 'Screen Eye Care', 'Taking 20-minute eye breaks vs. staring for hours.', 'strain', 'blink', 'eye', 'screen', 'How do you protect your eyes...'],
    ],
    standard: [
      ['desk-posture', 'Sitting All Day', 'Standing desks and breaks vs. eight hours seated.', 'mobility', 'stretch', 'sit', 'chair', 'How can office workers undo hours...'],
      ['meal-prep', 'Weekly Meal Prep', 'Cooking Sunday batches vs. choosing meals fresh daily.', 'portion', 'convenient', 'cook', 'box', 'Does weekly meal prep save more...'],
      ['sleep-debt', 'Weekend Catch-Up', 'Sleeping late on weekends vs. fixed wake-up times.', 'circadian', 'consistent', 'sleep', 'late', 'Can extra weekend sleep truly fix...'],
      ['journaling', 'Daily Journaling', 'Writing worries down vs. talking them out aloud.', 'clarity', 'reflect', 'write', 'feel', 'How does putting thoughts on paper...'],
      ['energy-drinks', 'Caffeine & Energy', 'Quick energy cans vs. natural sleep and hydration.', 'jittery', 'reliance', 'drink', 'tired', 'Why have energy drinks become so...'],
      ['habit-building', 'Building Good Habits', 'Tiny two-minute starts vs. bold overnight resolutions.', 'momentum', 'sustainable', 'habit', 'start', 'Why do small daily habits beat...'],
      ['martial-arts', 'Discipline Sports', 'Focus and self-control vs. pure cardio fitness.', 'discipline', 'resilience', 'fight', 'sport', 'What mental benefits separate martial arts...'],
      ['outdoor-fitness', 'Outdoor Training', 'Fresh sunlight parks vs. climate-controlled gyms.', 'sunlight', 'weather', 'outside', 'run', 'How does outdoor exercise affect mood...'],
      ['late-snacks', 'Late-Night Eating', 'Light evening snacks vs. fasting after 8 PM.', 'digestion', 'craving', 'eat', 'night', 'What usually triggers late-night snacking habits...'],
      ['breathing-calm', 'Mindful Breathing', 'Two-minute breath resets vs. scrolling to distract.', 'grounded', 'focus', 'breath', 'calm', 'Why is intentional breathing often overlooked...'],
    ],
    pro: [
      ['mental-stigma', 'Mental Health Openness', 'Open workplace support vs. lingering quiet stigma.', 'empathy', 'stigma', 'mental', 'hide', 'What changes are still needed to...'],
      ['sugar-tax', 'Public Sugar Taxes', 'Taxing sugary drinks vs. voluntary label education.', 'policy', 'incentive', 'sugar', 'tax', 'Do taxes on sugary drinks meaningfully...'],
      ['longevity-trends', 'Longevity Biohacking', 'Expensive anti-aging routines vs. basic sleep and diet.', 'evidence', 'lifespan', 'live', 'long', 'Does longevity culture focus too much...'],
      ['youth-sports', 'Youth Sports Pressure', 'Early specialization vs. playful multi-sport growth.', 'burnout', 'develop', 'kid', 'win', 'When does intense youth training harm...'],
      ['telemedicine', 'Digital Healthcare', 'Fast video doctor visits vs. hands-on clinical exams.', 'access', 'diagnose', 'doctor', 'video', 'Which medical needs fit telemedicine well...'],
      ['ultra-processed', 'Ultra-Processed Foods', 'Cheap shelf-stable meals vs. long-term public health.', 'labeling', 'affordable', 'junk', 'food', 'Should governments regulate ultra-processed food marketing...'],
      ['wearable-anxiety', 'Health Data Anxiety', 'Constant biometric scores vs. obsessive self-monitoring.', 'obsession', 'baseline', 'score', 'track', 'When does constant health tracking create...'],
      ['preventive-funding', 'Prevention vs Cure', 'Funding wellness programs vs. hospital treatment budgets.', 'allocate', 'outcomes', 'money', 'sick', 'Why do healthcare systems still spend...'],
      ['sleep-economy', 'The Sleep Industry', 'High-tech sleep gadgets vs. fixing overwork culture.', 'root', 'rest', 'gadget', 'bed', 'Are sleep gadgets treating symptoms while...'],
      ['loneliness-health', 'Loneliness as Health Risk', 'Treating social isolation like a major health factor.', 'isolation', 'connection', 'lonely', 'health', 'How should cities address chronic loneliness...'],
    ],
  },

  // =========================================================================
  // 6. SOCIETY & ETHICS (30)
  // =========================================================================
  'Society & Ethics': {
    relaxed: [
      ['volunteering', 'Community Volunteering', 'Helping neighbors voluntarily vs. required school hours.', 'volunteer', 'kindness', 'help', 'free', 'What kind of local project would...'],
      ['noise-headphones', 'Headphones in Public', 'Personal audio space vs. missing casual chats.', 'polite', 'bubble', 'music', 'people', 'When is wearing headphones in public...'],
      ['tipping-culture', 'Tipping Waiters', 'Rewarding great service vs. clear full menu prices.', 'gratuity', 'wage', 'tip', 'pay', 'Should restaurants include service fees directly...'],
      ['local-business', 'Small Shops vs Chains', 'Supporting family shops vs. predictable big chains.', 'character', 'independent', 'shop', 'big', 'What does a town lose when...'],
      ['noise-rules', 'City Noise Limits', 'Quiet rules after 10 PM vs. lively late-night cafes.', 'resident', 'balance', 'loud', 'night', 'How should neighborhoods balance nightlife against...'],
      ['public-manners', 'Everyday Politeness', 'Holding doors and greeting vs. rushing silently.', 'courtesy', 'warmth', 'nice', 'rude', 'Which small polite gesture matters most...'],
      ['library-future', 'Modern Libraries', 'Community studios and hubs vs. silent book rooms.', 'resource', 'community', 'book', 'quiet', 'Which modern tools belong inside a...'],
      ['celebrity-privacy', 'Celebrity Privacy', 'Normal family privacy vs. constant public cameras.', 'boundary', 'media', 'famous', 'photo', 'Where should journalists stop following public...'],
      ['generation-gap', 'Generational Values', 'Comparing grandparents habits with young adults today.', 'generation', 'perspective', 'old', 'young', 'Which value changed fastest between parents...'],
      ['queue-etiquette', 'Waiting in Line', 'Patient fair queues vs. paid fast-track lanes.', 'fairness', 'patient', 'wait', 'line', 'Should public venues allow paid line-skipping...'],
    ],
    standard: [
      ['fast-fashion', 'Fast Fashion', 'Cheap seasonal outfits vs. durable timeless clothes.', 'durable', 'sustainable', 'clothes', 'cheap', 'What drives shoppers toward disposable seasonal...'],
      ['influencer-ads', 'Influencer Culture', 'Honest creator reviews vs. hidden sponsored deals.', 'authentic', 'sponsored', 'buy', 'famous', 'How can audiences tell genuine reviews...'],
      ['news-fatigue', 'Following the News', 'Checking headlines hourly vs. limiting news for peace.', 'informed', 'headline', 'news', 'bad', 'When does staying updated turn into...'],
      ['housing-cost', 'Renting vs Buying', 'Buying early with debt vs. renting with flexibility.', 'mortgage', 'flexibility', 'house', 'buy', 'Why do younger generations delay buying...'],
      ['recycling-habits', 'Waste Responsibility', 'Blaming shoppers vs. regulating big packaging firms.', 'corporate', 'recycle', 'trash', 'clean', 'Whose choices create the largest cut...'],
      ['charitable-giving', 'Public vs Quiet Charity', 'Filming charity to inspire vs. giving anonymously.', 'humble', 'inspire', 'give', 'money', 'Does filming charitable acts help or...'],
      ['dress-expression', 'Personal Style Norms', 'Judging first impressions vs. welcoming bold styles.', 'expression', 'judgment', 'look', 'wear', 'How much do first impressions still...'],
      ['online-civility', 'Online Comment Culture', 'Real-name accountability vs. anonymous free speech.', 'civil', 'anonymous', 'comment', 'mean', 'Would removing anonymity improve online debates...'],
      ['elder-care', 'Caring for Elders', 'Family home care vs. specialized senior communities.', 'dignity', 'support', 'old', 'care', 'How should modern families balance careers...'],
      ['pet-friendly-cities', 'Pets in Public Spaces', 'Welcoming pets in cafes vs. allergy-free zones.', 'considerate', 'shared', 'dog', 'cafe', 'Where should cities draw boundaries for...'],
    ],
    pro: [
      ['public-cameras', 'Security Cameras', 'Street surveillance for safety vs. walking privately.', 'surveillance', 'trust', 'camera', 'safe', 'Where should cities balance safety against...'],
      ['city-cars', 'Car-Free Centers', 'Closing downtowns to cars vs. shop delivery access.', 'pedestrian', 'emission', 'car', 'city', 'How do local businesses adapt when...'],
      ['space-budget', 'Space Exploration', 'Funding Mars missions vs. solving urgent Earth crises.', 'research', 'priority', 'space', 'money', 'What tangible breakthroughs justify funding deep...'],
      ['urban-loneliness', 'Lonely Big Cities', 'Surrounded by millions yet knowing fewer neighbors.', 'isolated', 'belonging', 'lonely', 'friend', 'Why can dense modern cities feel...'],
      ['sports-salaries', 'Athlete Salaries', 'Pro athletes earning millions vs. teachers and nurses.', 'revenue', 'value', 'sport', 'money', 'Why does society reward entertainment so...'],
      ['voting-age', 'Youth Civic Voice', 'Involving teenagers in local town council decisions.', 'civic', 'impact', 'young', 'rule', 'Which city policies affect teenagers enough...'],
      ['public-transport-free', 'Free Public Transit', 'Zero-fare buses to cut traffic vs. ticket-funded upgrades.', 'subsidy', 'congestion', 'bus', 'free', 'Would zero-fare transit actually convince drivers...'],
      ['success-definition', 'Defining Success', 'Measuring life by peace and time vs. status and wealth.', 'fulfillment', 'ambition', 'rich', 'happy', 'How has society shifted its definition...'],
      ['civic-data-ethics', 'Smart City Tracking', 'Traffic optimization data vs. citizen movement tracking.', 'consent', 'governance', 'track', 'city', 'What safeguards should govern municipal sensor...'],
      ['meritocracy-debate', 'Luck vs Hard Work', 'How much success stems from effort vs. starting luck.', 'opportunity', 'merit', 'luck', 'work', 'Why do successful people often underestimate...'],
    ],
  },

  // =========================================================================
  // 7. MONEY & CHOICES (30)
  // =========================================================================
  'Money & Choices': {
    relaxed: [
      ['saving-money', 'Saving Money', 'Strict savings goals vs. enjoying small daily treats.', 'expense', 'balance', 'money', 'save', 'Where do you draw the line...'],
      ['cash-vs-card', 'Cash vs Card', 'Physical cash to feel spending vs. tapping a card.', 'track', 'convenience', 'pay', 'card', 'Which payment method helps people notice...'],
      ['smart-budgeting', 'Impulse Buying', 'Waiting 48 hours vs. enjoying spontaneous purchases.', 'impulse', 'regret', 'buy', 'cheap', 'How often do you pause before...'],
      ['secondhand-finds', 'Buying Secondhand', 'Saving with thrift finds vs. buying brand new.', 'bargain', 'reuse', 'used', 'new', 'Which items are smartest to buy...'],
      ['coffee-budget', 'Small Daily Treats', 'Cutting daily cafe cups vs. enjoying affordable joy.', 'habit', 'treat', 'coffee', 'spend', 'Do small daily treats truly ruin...'],
      ['splitting-bills', 'Splitting Dinner Bills', 'Dividing evenly vs. paying only for your own plate.', 'fairness', 'awkward', 'bill', 'pay', 'What is the smoothest way to...'],
      ['sales-discounts', 'Seasonal Sales', 'Buying only what you planned vs. chasing 50% off.', 'discount', 'tempting', 'sale', 'cheap', 'How do big seasonal sales trick...'],
      ['allowance-kids', 'Kids & Allowances', 'Earning pocket money via chores vs. fixed weekly sums.', 'responsible', 'earn', 'kid', 'money', 'How early should children manage their...'],
      ['quality-shoes', 'Paying for Quality', 'One durable costly item vs. three cheap replacements.', 'durable', 'value', 'cost', 'cheap', 'Which everyday product is always worth...'],
      ['borrowing-friends', 'Lending to Friends', 'Helping a close friend vs. risking awkward tension.', 'trust', 'repay', 'lend', 'friend', 'What rule protects friendships whenever money...'],
    ],
    standard: [
      ['open-source', 'Free vs Paid Apps', 'Free ad-supported tools vs. clean paid subscriptions.', 'subscription', 'reliable', 'free', 'pay', 'When is a monthly software fee...'],
      ['emergency-fund', 'Emergency Savings', 'Holding six months of cash vs. investing right away.', 'cushion', 'security', 'save', 'bank', 'How much emergency cash lets someone...'],
      ['brand-prestige', 'Logo Value', 'Paying extra for logos vs. quiet unbranded quality.', 'prestige', 'craft', 'brand', 'price', 'Why do logos still influence buyers...'],
      ['experience-vs-things', 'Trips vs Gadgets', 'Spending on travel memories vs. lasting objects.', 'lasting', 'memory', 'buy', 'trip', 'Which purchase brings happiness that lasts...'],
      ['subscription-creep', 'Subscription Fatigue', 'Dozens of tiny monthly fees vs. one-time purchases.', 'recurring', 'audit', 'month', 'pay', 'How do recurring subscriptions quietly drain...'],
      ['negotiating-price', 'Price Negotiation', 'Bargaining at local markets vs. fixed price tags.', 'bargain', 'respect', 'price', 'ask', 'When does negotiating feel fair rather...'],
      ['credit-cards', 'Credit Card Habits', 'Earning cashback safely vs. falling into debt traps.', 'discipline', 'interest', 'card', 'debt', 'Who should avoid credit cards altogether...'],
      ['ethical-spending', 'Voting With Wallets', 'Paying more for ethical goods vs. tight budgets.', 'ethical', 'afford', 'buy', 'fair', 'How realistic is ethical shopping on...'],
      ['early-investing', 'Starting Small Early', 'Tiny consistent investments vs. waiting for big income.', 'compound', 'patient', 'rich', 'invest', 'Why does starting early matter more...'],
      ['car-ownership-cost', 'Owning a Car', 'Freedom of your own car vs. fuel, repair, and parking.', 'upkeep', 'commute', 'car', 'cost', 'At what point does owning a...'],
    ],
    pro: [
      ['cashless-society', 'Cashless Societies', 'Instant digital payments vs. excluding unbanked people.', 'inclusion', 'resilience', 'cash', 'bank', 'What risks emerge if a country...'],
      ['buy-now-pay-later', 'Installment Traps', 'Zero-interest split payments vs. hidden overspending.', 'debt', 'transparent', 'pay', 'later', 'Should split-payment apps face stricter consumer...'],
      ['universal-income', 'Basic Income Debate', 'Guaranteed monthly floors vs. targeted job programs.', 'incentive', 'safety', 'free', 'income', 'How might a universal basic income...'],
      ['luxury-inequality', 'Status Consumption', 'Social media luxury displays vs. financial reality.', 'aspiration', 'pressure', 'rich', 'show', 'How does online luxury display distort...'],
      ['housing-as-asset', 'Homes as Investments', 'Treating housing as wealth vs. shelter for families.', 'speculate', 'afford', 'house', 'price', 'What happens when cities treat homes...'],
      ['retire-early-fire', 'Retiring at 40', 'Extreme frugality for early freedom vs. balanced youth.', 'frugal', 'tradeoff', 'retire', 'save', 'What sacrifices does extreme early retirement...'],
      ['dynamic-pricing', 'Surge Pricing Ethics', 'Real-time demand pricing vs. fair predictable fares.', 'demand', 'predictable', 'price', 'high', 'When does dynamic surge pricing cross...'],
      ['crypto-regulation', 'Digital Currencies', 'Decentralized finance innovation vs. consumer protection.', 'volatile', 'oversight', 'coin', 'money', 'How can regulators protect citizens without...'],
      ['inheritance-fairness', 'Generational Wealth', 'Passing family assets freely vs. equal starting lines.', 'mobility', 'legacy', 'rich', 'parent', 'How does inherited wealth shape fairness...'],
      ['attention-economy', 'Free Platforms Cost', 'Paying with your attention vs. paying upfront in cash.', 'attention', 'monetize', 'free', 'ad', 'Are users better served by ad-free...'],
    ],
  },

  // =========================================================================
  // 8. NATURE & CLIMATE (30)
  // =========================================================================
  'Nature & Climate': {
    relaxed: [
      ['forests', 'Forests', 'Guided nature trails vs. quiet independent forest walks.', 'wildlife', 'preserve', 'tree', 'walk', 'Why do dense forests restore calm...'],
      ['ocean-beaches', 'Ocean & Beaches', 'Lively resort beaches vs. wild empty coastlines.', 'coast', 'peaceful', 'beach', 'sea', 'What ruins a relaxing afternoon beside...'],
      ['weather-seasons', 'Weather & Seasons', 'Year-round warm sun vs. four distinct seasons.', 'climate', 'season', 'hot', 'cold', 'How does changing weather shape your...'],
      ['mountains', 'Mountains', 'Challenging hikes for views vs. easy cable car rides.', 'summit', 'effort', 'high', 'walk', 'Does physical effort make a mountain...'],
      ['city-parks', 'City Parks', 'Free green parks vs. turning land into shops and lots.', 'outdoor', 'benefit', 'park', 'tree', 'Why should crowded cities protect public...'],
      ['pets-animals', 'Pets & Animals', 'Raising pets in apartments vs. waiting for a garden.', 'companion', 'responsible', 'dog', 'cat', 'What responsibility surprises first-time pet...'],
      ['camping-nature', 'Camping Outdoors', 'Sleeping in a simple tent vs. cozy glamping cabins.', 'wilderness', 'comfort', 'tent', 'sleep', 'How much comfort are you willing...'],
      ['plastic-bans', 'Plastic Bag Bans', 'Charging for bags vs. redesigning factory packaging.', 'reusable', 'policy', 'plastic', 'bag', 'Do small bag fees truly reduce...'],
      ['home-plants', 'Indoor Plants', 'Bringing greenery indoors vs. keeping rooms clutter-free.', 'nurture', 'calm', 'plant', 'green', 'Why do indoor plants change how...'],
      ['stargazing', 'Night Skies', 'Escaping city light pollution to see real stars.', 'horizon', 'wonder', 'star', 'dark', 'When was the last time you...'],
    ],
    standard: [
      ['solar-energy', 'Renewable Power', 'Rooftop home solar panels vs. large regional wind farms.', 'renewable', 'affordable', 'sun', 'power', 'What still stops ordinary families from...'],
      ['urban-trees', 'Cooling Hot Cities', 'Planting shade streets vs. adding more air conditioning.', 'canopy', 'shade', 'hot', 'tree', 'How much cooler can shade trees...'],
      ['food-waste', 'Cutting Food Waste', 'Buying imperfect produce vs. strict supermarket looks.', 'spoilage', 'conscious', 'food', 'throw', 'Why do households waste so much...'],
      ['water-scarcity', 'Saving Fresh Water', 'Smart home water habits vs. industrial conservation.', 'conserve', 'shortage', 'water', 'save', 'Which daily habits waste the most...'],
      ['zoos-sanctuaries', 'Modern Zoos', 'Conservation breeding vs. keeping wild animals caged.', 'habitat', 'ethical', 'zoo', 'animal', 'Can modern zoos justify keeping large...'],
      ['electric-vehicles', 'Electric Cars', 'Zero tailpipe emissions vs. battery mining impacts.', 'charging', 'transition', 'car', 'green', 'What still makes buyers hesitate before...'],
      ['fast-delivery-carbon', 'Next-Day Shipping', 'Overnight shipping speed vs. greener grouped delivery.', 'emissions', 'consolidate', 'ship', 'fast', 'Would shoppers wait three extra days...'],
      ['community-gardens', 'Urban Gardening', 'Growing vegetables on rooftops vs. rural mega-farms.', 'harvest', 'local', 'grow', 'farm', 'What benefits do neighborhood gardens bring...'],
      ['wildlife-corridors', 'Protecting Wildlife', 'Building animal bridges vs. cheaper straight highways.', 'migration', 'coexist', 'road', 'animal', 'How should planners protect wildlife near...'],
      ['paper-vs-digital', 'Paperless Myth', 'Cutting paper waste vs. server energy footprints.', 'footprint', 'hidden', 'paper', 'screen', 'Is going fully digital always greener...'],
    ],
    pro: [
      ['carbon-pricing', 'Carbon Taxes', 'Pricing industrial emissions vs. subsidizing clean tech.', 'incentive', 'transition', 'tax', 'carbon', 'Which policy cuts national emissions faster...'],
      ['nuclear-energy', 'Nuclear Power Debate', 'Reliable zero-carbon baseload vs. long-term waste fears.', 'reliable', 'disposal', 'nuclear', 'safe', 'Should clean energy plans include modern...'],
      ['climate-migration', 'Climate Relocation', 'Rebuilding coastal towns vs. planned inland moves.', 'resilient', 'relocate', 'coast', 'flood', 'How should nations prepare for rising...'],
      ['geoengineering', 'Climate Engineering', 'Bold tech interventions vs. unknown ecosystem risks.', 'caution', 'irreversible', 'fix', 'earth', 'Should scientists ever intervene directly in...'],
      ['rewilding-land', 'Rewilding Ecosystems', 'Returning farmland to wild nature vs. local food output.', 'restore', 'biodiversity', 'wild', 'farm', 'How can countries balance rewilding goals...'],
      ['greenwashing-ads', 'Corporate Greenwashing', 'Strict eco-claim audits vs. voluntary brand pledges.', 'accountable', 'mislead', 'green', 'brand', 'How can regulators stop companies from...'],
      ['desalination-tradeoff', 'Ocean Desalination', 'Unlimited drinking water vs. marine brine discharge.', 'brine', 'scarcity', 'sea', 'water', 'When do arid regions justify energy-heavy...'],
      ['fashion-circularity', 'Circular Textiles', 'Mandating garment repairability vs. cheap global supply.', 'circular', 'durable', 'cloth', 'waste', 'What policies could make clothing truly...'],
      ['meat-alternatives', 'Plant-Based Shift', 'Lab-grown and plant proteins vs. culinary heritage.', 'protein', 'tradition', 'meat', 'eat', 'What would convince traditional diners to...'],
      ['intergenerational-climate', 'Climate Equity', 'Rich nations funding clean grids in developing regions.', 'solidarity', 'historical', 'fair', 'global', 'How should climate transition costs be...'],
    ],
  },

  // =========================================================================
  // 9. ARTS & MEDIA (30)
  // =========================================================================
  'Arts & Media': {
    relaxed: [
      ['video-games', 'Video Games', 'Multiplayer team skills vs. losing hours from hobbies.', 'strategy', 'balance', 'game', 'play', 'Can team video games teach useful...'],
      ['music-streaming', 'Music & Podcasts', 'Audio on every commute vs. quiet brain thinking time.', 'melody', 'focus', 'music', 'listen', 'When does background audio help or...'],
      ['book-vs-movie', 'Books vs Adaptations', 'Reading the novel first vs. watching the faster film.', 'imagination', 'adaptation', 'book', 'movie', 'Why do film versions rarely satisfy...'],
      ['cinema-vs-home', 'Cinema vs Streaming', 'Big dark theater screens vs. cozy couch streaming.', 'immersive', 'cozy', 'film', 'home', 'What still pulls audiences into movie...'],
      ['live-concerts', 'Live Concerts', 'Raw live crowd energy vs. crisp studio recordings.', 'acoustic', 'electric', 'song', 'crowd', 'Are expensive concert tickets worth the...'],
      ['short-videos', 'Short-Form Clips', 'Quick 30-second laughs vs. deep 20-minute stories.', 'attention', 'digest', 'short', 'watch', 'Which video length actually leaves you...'],
      ['phone-photography', 'Everyday Photography', 'Capturing every moment vs. living fully in the present.', 'present', 'capture', 'photo', 'phone', 'Does taking constant photos preserve or...'],
      ['board-games', 'Board Games Night', 'Face-to-face tabletop fun vs. online multiplayer lobbies.', 'tactile', 'laughter', 'game', 'table', 'Why are classic board games making...'],
      ['favorite-genre', 'Story Genres', 'Comforting familiar stories vs. unpredictable twists.', 'suspense', 'comfort', 'story', 'like', 'Why do people rewatch favorite shows...'],
      ['drawing-hobbies', 'Creative Hobbies', 'Making art badly for joy vs. chasing perfection.', 'expressive', 'playful', 'draw', 'good', 'Why do adults stop making art...'],
    ],
    standard: [
      ['binge-watching', 'Binge vs Weekly Shows', 'Dropping whole seasons vs. shared weekly episodes.', 'anticipation', 'pacing', 'watch', 'show', 'Does releasing episodes weekly build stronger...'],
      ['spoiler-culture', 'Spoiler Etiquette', 'How long after release before open online spoilers?', 'courtesy', 'reveal', 'spoil', 'plot', 'How long should fans wait before...'],
      ['podcast-trust', 'Podcast Authority', 'Long casual talks vs. fact-checked journalism.', 'credibility', 'nuance', 'talk', 'host', 'Why do listeners trust casual podcast...'],
      ['esports-athletes', 'Competitive Esports', 'Recognizing esports as real sport vs. physical athletics.', 'reflexes', 'discipline', 'game', 'sport', 'Does competitive gaming belong alongside traditional...'],
      ['remake-fatigue', 'Movie Remakes', 'Safe nostalgia sequels vs. risky original scripts.', 'nostalgia', 'original', 'old', 'movie', 'Why do studios keep remaking classics...'],
      ['subtitles-dubbing', 'Subtitles vs Dubbing', 'Hearing original voices vs. relaxed dubbed audio.', 'authentic', 'tone', 'read', 'voice', 'Which way of watching foreign films...'],
      ['street-art', 'Street Art & Murals', 'Vibrant public murals vs. unauthorized graffiti.', 'vibrant', 'permission', 'wall', 'paint', 'When does street art elevate a...'],
      ['creator-burnout', 'Content Creator Life', 'Chasing weekly uploads vs. protecting mental energy.', 'consistency', 'pressure', 'post', 'video', 'Why do successful online creators burn...'],
      ['audiobooks', 'Audiobooks vs Reading', 'Listening during chores vs. deep visual page focus.', 'absorb', 'multitask', 'book', 'listen', 'Does listening to an audiobook count...'],
      ['local-cinema', 'Supporting Indie Films', 'Small local stories vs. giant global blockbusters.', 'perspective', 'budget', 'film', 'big', 'What do viewers gain from independent...'],
    ],
    pro: [
      ['streaming-economics', 'Streaming Royalties', 'Unlimited listener access vs. fair pay for small artists.', 'royalty', 'sustainable', 'music', 'pay', 'Has streaming made music careers harder...'],
      ['public-arts-funding', 'Funding the Arts', 'Taxpayer art grants vs. pure market-driven culture.', 'subsidize', 'cultural', 'art', 'money', 'Should public budgets still fund museums...'],
      ['journalism-paywalls', 'News Paywalls', 'Paid quality reporting vs. free viral misinformation.', 'credible', 'access', 'news', 'pay', 'What happens to democracy when quality...'],
      ['algorithm-taste', 'Algorithmic Taste', 'Safe data-driven hits vs. weird bold artistic risks.', 'formulaic', 'serendipity', 'feed', 'art', 'Are recommendation engines making modern culture...'],
      ['cancel-vs-critique', 'Art vs the Artist', 'Separating a work from its creator vs. boycotting.', 'separate', 'accountable', 'artist', 'work', 'Can audiences fairly appreciate a classic...'],
      ['archive-ownership', 'Digital Media Ownership', 'Buying digital licenses vs. permanent physical copies.', 'license', 'preserve', 'own', 'buy', 'What risks arise when streaming platforms...'],
      ['satire-boundaries', 'Limits of Satire', 'Sharp comedy challenging power vs. public harm.', 'provoke', 'responsibility', 'joke', 'funny', 'Where should free artistic satire draw...'],
      ['synthetic-actors', 'Digital Likeness Rights', 'AI voice clones in film vs. protecting actor consent.', 'consent', 'likeness', 'actor', 'ai', 'Should studios be allowed to recreate...'],
      ['attention-fragmentation', 'Deep Reading Decline', 'Skimming feeds daily vs. sustaining long-form focus.', 'immersion', 'fragmented', 'read', 'short', 'How does constant skimming reshape our...'],
      ['cultural-soft-power', 'Media Soft Power', 'Exporting films and music to shape global respect.', 'influence', 'diplomacy', 'culture', 'world', 'How effectively do films and music...'],
    ],
  },
};

function resolveCefr(ladder: VoxLadderV2, idx: number): VoxCefrV2 {
  if (ladder === 'relaxed') return idx >= 8 ? 'B1' : 'A2';
  if (ladder === 'standard') return 'B1';
  return idx >= 7 ? 'C1' : 'B2';
}

function resolveCognitiveTask(ladder: VoxLadderV2, idx: number): VoxCognitiveTask {
  if (ladder === 'relaxed') return idx % 2 === 0 ? 'preference' : 'habit';
  if (ladder === 'standard') return idx % 2 === 0 ? 'compare' : 'reason';
  return idx % 2 === 0 ? 'tradeoff' : 'policy';
}

const EMOJI_RE = /\p{Extended_Pictographic}/u;

interface CompiledTopicNodeV2 {
  id: string;
  domainIdx: number;
  domain: VoxDomainV2;
  ladder: VoxLadderV2;
  cefr: VoxCefrV2;
  beta: number;
  title: string;
  angle: string;
  cognitiveTask: VoxCognitiveTask;
  powerWord: string;
  helperWords: [string, string];
  tabooWords: [string, string];
  starterCue: string;
  hlrFocus: [string, string];
}

function compileAndValidate(): CompiledTopicNodeV2[] {
  const out: CompiledTopicNodeV2[] = [];
  const seenIds = new Set<string>();
  const seenTitles = new Set<string>();
  const ladders: VoxLadderV2[] = ['relaxed', 'standard', 'pro'];
  const errors: string[] = [];

  TOPIC_DOMAINS_300.forEach((domain, domainIdx) => {
    const domainBlock = BANK[domain];
    if (!domainBlock) {
      errors.push(`Missing domain block: ${domain}`);
      return;
    }
    let domainCount = 0;

    for (const ladder of ladders) {
      const list = domainBlock[ladder];
      if (!list || list.length !== 10) {
        errors.push(`Cell (${domain}, ${ladder}) must have exactly 10 topics, got ${list?.length ?? 0}`);
        continue;
      }

      list.forEach((tuple, idx) => {
        const [id, title, angle, powerWord, secondHelper, taboo1, taboo2, starterCue] = tuple;
        const beta = LADDER_BETAS[ladder][idx];
        const cefr = resolveCefr(ladder, idx);
        const cognitiveTask = resolveCognitiveTask(ladder, idx);
        const [h1, h2] = HLR_CYCLE[(domainIdx * 3 + idx) % HLR_CYCLE.length];

        if (!id || !/^[a-z0-9-]+$/.test(id)) errors.push(`Invalid id: ${id}`);
        if (seenIds.has(id)) errors.push(`Duplicate id: ${id}`);
        seenIds.add(id);

        const titleKey = title.trim().toLowerCase();
        if (!title.trim() || title.length > 36) errors.push(`Bad title (${id}): "${title}"`);
        if (seenTitles.has(titleKey)) errors.push(`Duplicate title: "${title}"`);
        seenTitles.add(titleKey);

        if (angle.length < 14 || angle.length > 58) {
          errors.push(`Angle length out of [14,58] for ${id}: (${angle.length}) "${angle}"`);
        }
        const allText = `${title} ${angle} ${powerWord} ${secondHelper} ${taboo1} ${taboo2} ${starterCue}`;
        if (EMOJI_RE.test(allText)) errors.push(`Emoji detected in topic ${id}`);

        const pw = powerWord.trim().toLowerCase();
        const hw2 = secondHelper.trim().toLowerCase();
        const tb1 = taboo1.trim().toLowerCase();
        const tb2 = taboo2.trim().toLowerCase();

        if (!/^[a-z]{3,}$/.test(pw)) errors.push(`Invalid powerWord (${id}): "${pw}"`);
        if (!/^[a-z]{3,}$/.test(hw2)) errors.push(`Invalid secondHelper (${id}): "${hw2}"`);
        if (!/^[a-z]{2,}$/.test(tb1) || !/^[a-z]{2,}$/.test(tb2)) errors.push(`Invalid tabooWords (${id})`);
        if (pw === hw2) errors.push(`helperWords duplicate (${id}): ${pw}`);
        if (tb1 === tb2) errors.push(`tabooWords duplicate (${id}): ${tb1}`);
        if (pw === tb1 || pw === tb2) errors.push(`powerWord collides with tabooWords (${id}): ${pw}`);
        if (hw2 === tb1 || hw2 === tb2) errors.push(`secondHelper collides with tabooWords (${id}): ${hw2}`);
        for (const tb of [tb1, tb2]) {
          if (tb.length >= 4 && (pw.startsWith(tb) || tb.startsWith(pw))) {
            errors.push(`powerWord stem collides with taboo (${id}): ${pw} ~ ${tb}`);
          }
          if (tb.length >= 4 && (hw2.startsWith(tb) || tb.startsWith(hw2))) {
            errors.push(`secondHelper stem collides with taboo (${id}): ${hw2} ~ ${tb}`);
          }
        }

        if (ladder === 'relaxed' && (beta < -0.7 || beta > -0.15)) errors.push(`Beta out of relaxed range (${id}): ${beta}`);
        if (ladder === 'standard' && (beta < -0.1 || beta > 0.35)) errors.push(`Beta out of standard range (${id}): ${beta}`);
        if (ladder === 'pro' && (beta < 0.4 || beta > 0.95)) errors.push(`Beta out of pro range (${id}): ${beta}`);

        out.push({
          id,
          domainIdx,
          domain,
          ladder,
          cefr,
          beta,
          title,
          angle,
          cognitiveTask,
          powerWord: pw,
          helperWords: [pw, hw2],
          tabooWords: [tb1, tb2],
          starterCue,
          hlrFocus: [h1, h2],
        });
        domainCount += 1;
      });
    }

    if (domainCount !== 30) {
      errors.push(`Domain ${domain} must have 30 topics, got ${domainCount}`);
    }
  });

  if (out.length !== 300) {
    errors.push(`Total topics must be 300, got ${out.length}`);
  }
  for (const oldId of LEGACY_44_IDS) {
    if (!seenIds.has(oldId)) {
      errors.push(`Missing preserved legacy VOX_TOPIC_ID: ${oldId}`);
    }
  }

  if (errors.length > 0) {
    console.error(`Topic 300 validation FAILED (${errors.length} errors):`);
    for (const e of errors.slice(0, 40)) console.error(`  - ${e}`);
    process.exit(1);
  }

  return out;
}

function main() {
  const topics = compileAndValidate();
  const root = process.cwd();

  // 1) Write public/packs/topics-300.json
  const outJsonPath = path.join(root, 'public/packs/topics-300.json');
  fs.mkdirSync(path.dirname(outJsonPath), { recursive: true });
  const jsonStr = JSON.stringify(topics);
  fs.writeFileSync(outJsonPath, jsonStr, 'utf8');
  const jsonKb = (Buffer.byteLength(jsonStr, 'utf8') / 1024).toFixed(1);

  // 2) Write tgcloud/lib/topicIndex300.js (ultra-compact O(1) V8 isolate index)
  // Format per item: "id:domainIdx:ladderIdx:betaTimes100"
  const ladderToIdx: Record<VoxLadderV2, number> = { relaxed: 0, standard: 1, pro: 2 };
  const rawIndexStr = topics
    .map((t) => `${t.id}:${t.domainIdx}:${ladderToIdx[t.ladder]}:${Math.round(t.beta * 100)}`)
    .join(',');

  const serverIndexJs = `// Auto-generated by scripts/build_topics_300.ts (Vox Duel v2 — 300 Academic Topics Schema Map)
// 10 Domains x 3 Ladders (relaxed/standard/pro) x 10 Topics per cell = 300 Topics
export const TOPIC_DOMAINS_300 = ${JSON.stringify(TOPIC_DOMAINS_300)};
export const TOPIC_LADDERS_300 = ['relaxed', 'standard', 'pro'];

export const LEGACY_DOMAIN_MAP = {
  'all': 'all',
  'Daily Life': 'Daily Life',
  'Routines': 'Daily Life',
  'Work & Study': 'Work & Career',
  'Work & Career': 'Work & Career',
  'Work & Careers': 'Work & Career',
  'Work': 'Work & Career',
  'Education & Study': 'Education & Study',
  'Education & Exams': 'Education & Study',
  'Education': 'Education & Study',
  'Tech & AI': 'Tech & AI',
  'Tech': 'Tech & AI',
  'Travel & Culture': 'Travel & Culture',
  'Travel & Cities': 'Travel & Culture',
  'Travel': 'Travel & Culture',
  'Health & Mind': 'Health & Mind',
  'Health & Habits': 'Health & Mind',
  'Health & Sports': 'Health & Mind',
  'Health': 'Health & Mind',
  'Society & Ethics': 'Society & Ethics',
  'Society & Debate': 'Society & Ethics',
  'Society & Future': 'Society & Ethics',
  'Money & Choices': 'Money & Choices',
  'Nature & Climate': 'Nature & Climate',
  'Nature': 'Nature & Climate',
  'Arts & Media': 'Arts & Media',
  'Culture & Media': 'Arts & Media',
  'Food & Dining': 'Daily Life',
};

export function normalizeTopicDomain(raw) {
  const key = String(raw || '').trim();
  if (!key || key.toLowerCase() === 'all') return 'all';
  return LEGACY_DOMAIN_MAP[key] || 'all';
}

export function resolveDomainIndex(raw) {
  const norm = normalizeTopicDomain(raw);
  if (norm === 'all') return -1;
  return TOPIC_DOMAINS_300.indexOf(norm);
}

const RAW_INDEX = ${JSON.stringify(rawIndexStr)};
export const TOPIC_INDEX_300 = RAW_INDEX.split(',').map((item) => {
  const [id, c, l, b] = item.split(':');
  const catIdx = Number(c);
  const ladderIdx = Number(l);
  return {
    id,
    catIdx,
    domainIdx: catIdx,
    ladderIdx,
    ladder: TOPIC_LADDERS_300[ladderIdx] || 'standard',
    beta: Number(b) / 100,
  };
});

// O(1) 2D Schema Map: BY_DOMAIN_LADDER[domainIdx][ladderIdx] -> Array<TopicIndexRow> (10 topics each)
export const BY_DOMAIN_LADDER = Array.from({ length: TOPIC_DOMAINS_300.length }, () => [[], [], []]);
export const BY_LADDER = [[], [], []];
export const TOPIC_META_MAP = new Map();
export const TOPIC_BETA_MAP = new Map();

for (const row of TOPIC_INDEX_300) {
  BY_DOMAIN_LADDER[row.domainIdx][row.ladderIdx].push(row);
  BY_LADDER[row.ladderIdx].push(row);
  TOPIC_META_MAP.set(row.id, row);
  TOPIC_BETA_MAP.set(row.id, row.beta);
}

export function getTopicBeta(topicId) {
  return TOPIC_BETA_MAP.get(String(topicId || '')) ?? 0;
}

export function getTopicMeta(topicId) {
  return TOPIC_META_MAP.get(String(topicId || '')) || null;
}

export function getPartitionPool(domainRaw = 'all', ladderRaw = 'standard') {
  const ladderIdx = ladderRaw === 'relaxed' ? 0 : ladderRaw === 'pro' ? 2 : 1;
  const dIdx = resolveDomainIndex(domainRaw);
  if (dIdx >= 0 && BY_DOMAIN_LADDER[dIdx]?.[ladderIdx]?.length) {
    return BY_DOMAIN_LADDER[dIdx][ladderIdx];
  }
  return BY_LADDER[ladderIdx] || TOPIC_INDEX_300;
}
`;

  const outServerPath = path.join(root, 'tgcloud/lib/topicIndex300.js');
  fs.writeFileSync(outServerPath, serverIndexJs, 'utf8');
  const serverKb = (Buffer.byteLength(serverIndexJs, 'utf8') / 1024).toFixed(1);

  // 3) Backward-compat re-exports in topicIndex150.js & topicIndex500.js
  const compat150 = `// Backward-compatible re-export backed by Vox Duel v2 300-Topic Schema Map
export {
  TOPIC_DOMAINS_300 as TOPIC_DOMAINS_150,
  TOPIC_INDEX_300 as TOPIC_INDEX_150,
  TOPIC_DOMAINS_300,
  TOPIC_INDEX_300,
  TOPIC_META_MAP,
  TOPIC_BETA_MAP,
  BY_DOMAIN_LADDER,
  BY_LADDER,
  LEGACY_DOMAIN_MAP,
  normalizeTopicDomain,
  resolveDomainIndex,
  getPartitionPool,
  getTopicMeta,
  getTopicBeta,
} from './topicIndex300.js';
`;
  const compat500 = `// Compatibility re-export for legacy callers (backed by Vox Duel v2 300-Topic Schema Map)
export {
  TOPIC_DOMAINS_300 as TOPIC_DOMAINS_500,
  TOPIC_INDEX_300 as TOPIC_INDEX_500,
  TOPIC_BETA_MAP,
  getTopicBeta,
  getTopicMeta,
} from './topicIndex300.js';
`;
  fs.writeFileSync(path.join(root, 'tgcloud/lib/topicIndex150.js'), compat150, 'utf8');
  fs.writeFileSync(path.join(root, 'tgcloud/lib/topicIndex500.js'), compat500, 'utf8');

  // Verify max angle length & distribution summary
  const maxAngle = Math.max(...topics.map((t) => t.angle.length));
  console.log(
    `OK built 300 academic topics (10 domains x 3 ladders x 10 each) | maxAngle=${maxAngle}/58 | topics-300.json=${jsonKb} KB | topicIndex300.js=${serverKb} KB`
  );
}

main();
