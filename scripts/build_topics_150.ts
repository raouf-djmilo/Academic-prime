// Builds the curated 150 Discussion Ideas bank (Revision 33)
// - 6 academic domains x 25 vivid, unique, non-generic debate/discussion ideas = 150 topics
// - Preserves ALL 44 original VOX_TOPIC_IDS verbatim for GhostDuel & HLR compatibility
// - Writes public/packs/topics-150.json AND syncs tgcloud/lib/topicIndex150.js (+ topicIndex500.js re-export)
import fs from 'node:fs';
import path from 'node:path';

export interface IdeaSeed {
  id: string;
  title: string;
  category:
    | 'Daily Life'
    | 'Work & Study'
    | 'Tech & AI'
    | 'Society & Debate'
    | 'Travel & Culture'
    | 'Health & Habits';
  cefr: 'A2' | 'B1' | 'B2';
  ideaPrompt: string;
  tabooWords: [string, string];
  targetWords: [string, string];
  starter: string;
}

const HLR_CYCLE = [
  ['spelling', 'missing_article'],
  ['pos_verb_slot', 'question_format'],
  ['collocation', 'incomplete_sentence'],
  ['tense_echo', 'word_order'],
  ['pace_fluency', 'spoken_insertions'],
];

const CATEGORIES = [
  'Daily Life',
  'Work & Study',
  'Tech & AI',
  'Society & Debate',
  'Travel & Culture',
  'Health & Habits',
] as const;

const TOPICS_150: IdeaSeed[] = [
  // ===================== 1. Daily Life (25) =====================
  { id: 'coffee-shop', title: 'Coffee Shop', category: 'Daily Life', cefr: 'A2', ideaPrompt: 'Studying in noisy cafes vs. working in a quiet room at home.', tabooWords: ['coffee', 'good'], targetWords: ['atmosphere', 'focus'], starter: 'Why do some people prefer studying...' },
  { id: 'barber-shop', title: 'Barber Shop', category: 'Daily Life', cefr: 'A2', ideaPrompt: 'Paying extra for a skilled barber vs. keeping haircuts quick and cheap.', tabooWords: ['hair', 'cut'], targetWords: ['grooming', 'patient'], starter: 'How often do you choose quality...' },
  { id: 'grocery-market', title: 'Grocery Market', category: 'Daily Life', cefr: 'A2', ideaPrompt: 'Shopping at local street markets vs. big air-conditioned supermarkets.', tabooWords: ['buy', 'food'], targetWords: ['budget', 'fresh'], starter: 'What usually helps you compare prices...' },
  { id: 'neighborhood', title: 'Your Neighborhood', category: 'Daily Life', cefr: 'A2', ideaPrompt: 'Living in a lively busy street vs. a quiet residential neighborhood.', tabooWords: ['live', 'nice'], targetWords: ['community', 'peaceful'], starter: 'What makes a street feel truly...' },
  { id: 'weekend-plans', title: 'Weekend Plans', category: 'Daily Life', cefr: 'A2', ideaPrompt: 'Scheduling every weekend hour vs. keeping free days completely unplanned.', tabooWords: ['weekend', 'fun'], targetWords: ['relax', 'spontaneous'], starter: 'Do you prefer planning every outing...' },
  { id: 'cooking-dinner', title: 'Cooking Dinner', category: 'Daily Life', cefr: 'A2', ideaPrompt: 'Cooking simple meals at home vs. ordering takeout after a long day.', tabooWords: ['cook', 'eat'], targetWords: ['homemade', 'convenient'], starter: 'What determines whether you prepare dinner...' },
  { id: 'morning-routine', title: 'Morning Routine', category: 'Daily Life', cefr: 'A2', ideaPrompt: 'Waking up early for calm habits vs. sleeping late and rushing out.', tabooWords: ['morning', 'early'], targetWords: ['productive', 'consistent'], starter: 'Which small habit sets the tone...' },
  { id: 'night-sleep', title: 'Sleep & Bedtime', category: 'Daily Life', cefr: 'A2', ideaPrompt: 'Checking your phone right before sleep vs. keeping screens outside the bedroom.', tabooWords: ['sleep', 'bed'], targetWords: ['quality', 'routine'], starter: 'How does screen time affect your...' },
  { id: 'cleaning-home', title: 'Cleaning & Chores', category: 'Daily Life', cefr: 'A2', ideaPrompt: 'Tidying a little every day vs. saving all housework for one day.', tabooWords: ['clean', 'room'], targetWords: ['organized', 'schedule'], starter: 'Which approach keeps a living space...' },
  { id: 'time-management', title: 'Time Management', category: 'Daily Life', cefr: 'B1', ideaPrompt: 'Writing paper to-do lists vs. relying on digital reminder apps all day.', tabooWords: ['time', 'busy'], targetWords: ['priority', 'deadline'], starter: 'How do you decide which task...' },
  { id: 'saving-money', title: 'Saving Money', category: 'Daily Life', cefr: 'B1', ideaPrompt: 'Saving strictly for future goals vs. enjoying small daily treats now.', tabooWords: ['money', 'save'], targetWords: ['expense', 'balance'], starter: 'Where do you draw the line...' },
  { id: 'weather-seasons', title: 'Weather & Seasons', category: 'Daily Life', cefr: 'A2', ideaPrompt: 'Living with warm summer sun all year vs. experiencing four changing seasons.', tabooWords: ['hot', 'cold'], targetWords: ['climate', 'season'], starter: 'How does changing weather shape your...' },
  { id: 'pets-animals', title: 'Pets & Animals', category: 'Daily Life', cefr: 'A2', ideaPrompt: 'Raising pets in small city apartments vs. waiting until having a garden.', tabooWords: ['dog', 'cat'], targetWords: ['responsibility', 'companion'], starter: 'What responsibility surprises first-time pet...' },
  { id: 'city-parks', title: 'City Parks', category: 'Daily Life', cefr: 'A2', ideaPrompt: 'Building more free green parks vs. turning land into shops and parking.', tabooWords: ['park', 'tree'], targetWords: ['outdoor', 'benefit'], starter: 'Why should crowded cities protect public...' },
  { id: 'living-alone', title: 'Living Alone', category: 'Daily Life', cefr: 'B1', ideaPrompt: 'Gaining independence by living alone vs. saving money with roommates or family.', tabooWords: ['alone', 'house'], targetWords: ['independent', 'privacy'], starter: 'What is the hardest part about...' },
  { id: 'family-dinners', title: 'Family Dinners', category: 'Daily Life', cefr: 'A2', ideaPrompt: 'Eating dinner together with no phones vs. everyone eating on their own schedule.', tabooWords: ['family', 'dinner'], targetWords: ['tradition', 'connect'], starter: 'How do shared meals change the...' },
  { id: 'minimalist-home', title: 'Owning Less', category: 'Daily Life', cefr: 'B1', ideaPrompt: 'Keeping only essential belongings vs. holding onto souvenirs and extra items.', tabooWords: ['keep', 'thing'], targetWords: ['clutter', 'essential'], starter: 'Would your daily life feel calmer...' },
  { id: 'local-bakery', title: 'Local Bakeries', category: 'Daily Life', cefr: 'A2', ideaPrompt: 'Buying warm bread daily from a bakery vs. stocking packaged loaves for a week.', tabooWords: ['bread', 'fresh'], targetWords: ['aroma', 'neighborhood'], starter: 'Why do people still line up...' },
  { id: 'night-owl', title: 'Early Birds vs Night Owls', category: 'Daily Life', cefr: 'B1', ideaPrompt: 'Peak creativity late at night vs. sharper energy right after sunrise.', tabooWords: ['night', 'day'], targetWords: ['energy', 'creative'], starter: 'When does your mind solve problems...' },
  { id: 'gift-giving', title: 'Choosing Gifts', category: 'Daily Life', cefr: 'B1', ideaPrompt: 'Gifting cash or gift cards vs. spending hours picking a personal present.', tabooWords: ['gift', 'give'], targetWords: ['thoughtful', 'practical'], starter: 'Which type of present leaves a...' },
  { id: 'cooking-vs-baking', title: 'Everyday Recipes', category: 'Daily Life', cefr: 'A2', ideaPrompt: 'Following exact recipes step by step vs. improvising freely with whatever is left.', tabooWords: ['recipe', 'make'], targetWords: ['ingredient', 'experiment'], starter: 'What happens when you change ingredients...' },
  { id: 'smart-budgeting', title: 'Impulse Buying', category: 'Daily Life', cefr: 'B1', ideaPrompt: 'Waiting 48 hours before buying non-essentials vs. enjoying spontaneous purchases.', tabooWords: ['buy', 'cheap'], targetWords: ['impulse', 'regret'], starter: 'How often do you wait before...' },
  { id: 'rainy-days', title: 'Rainy Afternoons', category: 'Daily Life', cefr: 'A2', ideaPrompt: 'Staying cozy indoors with a book vs. still going outside for errands in the rain.', tabooWords: ['rain', 'home'], targetWords: ['mood', 'cozy'], starter: 'How does rainy weather usually alter...' },
  { id: 'cash-vs-card', title: 'Cash vs Card', category: 'Daily Life', cefr: 'B1', ideaPrompt: 'Paying with physical cash to track spending vs. tapping a card everywhere.', tabooWords: ['pay', 'card'], targetWords: ['track', 'convenience'], starter: 'Which payment method helps people notice...' },
  { id: 'weekend-chores', title: 'Sharing Chores', category: 'Daily Life', cefr: 'B1', ideaPrompt: 'Splitting chores by strict checklist vs. helping whenever something looks messy.', tabooWords: ['help', 'work'], targetWords: ['fairness', 'expectation'], starter: 'What usually causes disagreements when households...' },

  // ===================== 2. Work & Study (25) =====================
  { id: 'remote-work', title: 'Remote Work', category: 'Work & Study', cefr: 'B1', ideaPrompt: 'Working full-time from home vs. commuting to an office for real teamwork.', tabooWords: ['work', 'home'], targetWords: ['collaboration', 'flexibility'], starter: 'How does working remotely change team...' },
  { id: 'job-interviews', title: 'Job Interviews', category: 'Work & Study', cefr: 'B1', ideaPrompt: 'Hiring candidates for soft skills vs. focusing strictly on degrees and test scores.', tabooWords: ['job', 'get'], targetWords: ['confidence', 'experience'], starter: 'Which quality impresses hiring managers most...' },
  { id: 'teamwork', title: 'Teamwork', category: 'Work & Study', cefr: 'B1', ideaPrompt: 'Finishing hard projects with a diverse group vs. working solo at full speed.', tabooWords: ['team', 'people'], targetWords: ['delegate', 'compromise'], starter: 'When does solo work actually outperform...' },
  { id: 'dream-career', title: 'Dream Career', category: 'Work & Study', cefr: 'B1', ideaPrompt: 'Choosing a passion with lower pay vs. picking a stable high-salary career.', tabooWords: ['money', 'dream'], targetWords: ['stability', 'passion'], starter: 'How should young adults weigh salary...' },
  { id: 'customer-service', title: 'Customer Service', category: 'Work & Study', cefr: 'B1', ideaPrompt: 'Human support agents who show empathy vs. instant automated reply menus.', tabooWords: ['help', 'wait'], targetWords: ['empathy', 'complaint'], starter: 'What separates truly memorable service from...' },
  { id: 'learning-english', title: 'Learning English', category: 'Work & Study', cefr: 'A2', ideaPrompt: 'Practicing speaking with mistakes every day vs. memorizing grammar rules silently.', tabooWords: ['english', 'learn'], targetWords: ['fluency', 'confidence'], starter: 'Why do learners often hesitate before...' },
  { id: 'exam-stress', title: 'Exams & Revision', category: 'Work & Study', cefr: 'A2', ideaPrompt: 'Short daily spaced review vs. cramming all night before a major exam.', tabooWords: ['test', 'study'], targetWords: ['retention', 'pressure'], starter: 'Which revision habit lowers anxiety right...' },
  { id: 'libraries', title: 'Libraries & Reading', category: 'Work & Study', cefr: 'A2', ideaPrompt: 'Reading printed paper books for focus vs. searching fast inside e-books.', tabooWords: ['book', 'read'], targetWords: ['concentration', 'silence'], starter: 'What makes a library easier for...' },
  { id: 'favorite-teacher', title: 'A Great Teacher', category: 'Work & Study', cefr: 'A2', ideaPrompt: 'Strict teachers who demand high results vs. warm mentors who encourage curiosity.', tabooWords: ['teacher', 'class'], targetWords: ['inspire', 'feedback'], starter: 'Which teaching style stays with students...' },
  { id: 'online-courses', title: 'Online Classes', category: 'Work & Study', cefr: 'B1', ideaPrompt: 'Flexible recorded courses vs. live classrooms that keep you accountable.', tabooWords: ['online', 'video'], targetWords: ['discipline', 'interaction'], starter: 'What helps self-learners actually finish an...' },
  { id: 'four-day-week', title: 'Four-Day Work Week', category: 'Work & Study', cefr: 'B2', ideaPrompt: 'Compressing five days of output into four days with a three-day weekend.', tabooWords: ['work', 'day'], targetWords: ['burnout', 'efficiency'], starter: 'Could a shorter workweek raise overall...' },
  { id: 'gap-years', title: 'Taking a Gap Year', category: 'Work & Study', cefr: 'B1', ideaPrompt: 'Working or traveling for one year after high school vs. starting university right away.', tabooWords: ['year', 'school'], targetWords: ['maturity', 'direction'], starter: 'Who benefits most from pausing studies...' },
  { id: 'side-hustles', title: 'Side Hustles', category: 'Work & Study', cefr: 'B1', ideaPrompt: 'Turning a personal hobby into extra income vs. keeping hobbies purely for joy.', tabooWords: ['hobby', 'money'], targetWords: ['income', 'pressure'], starter: 'What happens to joy when hobbies...' },
  { id: 'homework-load', title: 'Homework Load', category: 'Work & Study', cefr: 'A2', ideaPrompt: 'Assigning daily homework vs. leaving evenings free for sports, rest, and family.', tabooWords: ['school', 'home'], targetWords: ['practice', 'balance'], starter: 'How much homework actually deepens understanding...' },
  { id: 'school-uniforms', title: 'School Uniforms', category: 'Work & Study', cefr: 'B1', ideaPrompt: 'Uniforms to reduce peer pressure vs. letting students express identity through clothes.', tabooWords: ['wear', 'school'], targetWords: ['equality', 'identity'], starter: 'Do uniforms genuinely help students focus...' },
  { id: 'skills-vs-degrees', title: 'Skills vs Degrees', category: 'Work & Study', cefr: 'B2', ideaPrompt: 'Hiring from portfolios and practical tests vs. requiring a university diploma.', tabooWords: ['degree', 'skill'], targetWords: ['portfolio', 'credential'], starter: 'In which careers does hands-on proof...' },
  { id: 'public-speaking', title: 'Oral Presentations', category: 'Work & Study', cefr: 'B1', ideaPrompt: 'Grading students on live talks vs. only evaluating written essays.', tabooWords: ['speak', 'front'], targetWords: ['audience', 'rehearse'], starter: 'How can shy students build poise...' },
  { id: 'open-book-exams', title: 'Open-Book Exams', category: 'Work & Study', cefr: 'B2', ideaPrompt: 'Testing critical thinking with notes allowed vs. testing pure memory under pressure.', tabooWords: ['note', 'exam'], targetWords: ['reasoning', 'memorize'], starter: 'Which exam format better mirrors real-world...' },
  { id: 'group-projects', title: 'Group Assignments', category: 'Work & Study', cefr: 'B1', ideaPrompt: 'Giving everyone in a group the same grade vs. grading each member individually.', tabooWords: ['group', 'grade'], targetWords: ['contribution', 'accountable'], starter: 'How should teachers handle unequal effort...' },
  { id: 'mentorship', title: 'Finding a Mentor', category: 'Work & Study', cefr: 'B1', ideaPrompt: 'Learning slowly from one experienced mentor vs. exploring fast via online tutorials.', tabooWords: ['learn', 'advice'], targetWords: ['guidance', 'perspective'], starter: 'What kind of advice can only...' },
  { id: 'work-deadlines', title: 'Tight Deadlines', category: 'Work & Study', cefr: 'B1', ideaPrompt: 'Tight deadlines that spark sharp focus vs. generous timelines that allow perfection.', tabooWords: ['fast', 'finish'], targetWords: ['quality', 'momentum'], starter: 'Do strict time limits sharpen or...' },
  { id: 'study-abroad', title: 'Studying Abroad', category: 'Work & Study', cefr: 'B2', ideaPrompt: 'Facing culture shock abroad for growth vs. staying near family support and saving.', tabooWords: ['country', 'study'], targetWords: ['adapt', 'opportunity'], starter: 'Which challenge teaches abroad students the...' },
  { id: 'office-dress', title: 'Office Dress Codes', category: 'Work & Study', cefr: 'B1', ideaPrompt: 'Formal suits that signal respect vs. casual outfits that boost daily comfort.', tabooWords: ['clothes', 'office'], targetWords: ['professional', 'comfort'], starter: 'Does dressing formally change how people...' },
  { id: 'career-switch', title: 'Changing Careers', category: 'Work & Study', cefr: 'B2', ideaPrompt: 'Starting over in a new industry after 30 vs. mastering one field deeply.', tabooWords: ['change', 'old'], targetWords: ['transition', 'growth'], starter: 'What makes a mid-career pivot worth...' },
  { id: 'lifelong-learning', title: 'Learning New Skills', category: 'Work & Study', cefr: 'B1', ideaPrompt: 'Studying one completely new skill every year after graduating school.', tabooWords: ['new', 'learn'], targetWords: ['curiosity', 'adaptable'], starter: 'Why do many adults stop practicing...' },

  // ===================== 3. Tech & AI (25) =====================
  { id: 'smartphones', title: 'Smartphones', category: 'Tech & AI', cefr: 'A2', ideaPrompt: 'Setting strict daily phone limits vs. relying freely on apps for everything.', tabooWords: ['phone', 'use'], targetWords: ['distraction', 'screen'], starter: 'How often do you check notifications...' },
  { id: 'social-media', title: 'Social Media', category: 'Tech & AI', cefr: 'A2', ideaPrompt: 'Short video feeds hurting deep attention vs. helping people discover new ideas fast.', tabooWords: ['video', 'post'], targetWords: ['attention', 'algorithm'], starter: 'Are short-form feeds shrinking students deep...' },
  { id: 'online-shopping', title: 'Online Shopping', category: 'Tech & AI', cefr: 'A2', ideaPrompt: 'Ordering clothes with fast delivery vs. trying items physically inside local stores.', tabooWords: ['buy', 'shop'], targetWords: ['review', 'return'], starter: 'What makes you trust or doubt...' },
  { id: 'video-games', title: 'Video Games', category: 'Tech & AI', cefr: 'A2', ideaPrompt: 'Multiplayer games building teamwork skills vs. stealing hours from real-life hobbies.', tabooWords: ['game', 'play'], targetWords: ['strategy', 'balance'], starter: 'Can competitive games actually teach useful...' },
  { id: 'music-streaming', title: 'Music & Podcasts', category: 'Tech & AI', cefr: 'A2', ideaPrompt: 'Listening to podcasts on every commute vs. giving the brain quiet thinking time.', tabooWords: ['music', 'listen'], targetWords: ['background', 'focus'], starter: 'When does constant audio help or...' },
  { id: 'cyber-privacy', title: 'Passwords & Privacy', category: 'Tech & AI', cefr: 'B1', ideaPrompt: 'Trading personal data for free convenient apps vs. paying for private services.', tabooWords: ['data', 'safe'], targetWords: ['privacy', 'permission'], starter: 'How much privacy are users willing...' },
  { id: 'ai-tutors', title: 'AI Tutors', category: 'Tech & AI', cefr: 'B1', ideaPrompt: 'Studying with instant AI tutors vs. waiting for feedback from a human teacher.', tabooWords: ['ai', 'smart'], targetWords: ['personalized', 'accuracy'], starter: 'Which part of learning still requires...' },
  { id: 'ai-art', title: 'AI Art & Creativity', category: 'Tech & AI', cefr: 'B2', ideaPrompt: 'Tools generating images in seconds vs. protecting the value of human artists.', tabooWords: ['art', 'picture'], targetWords: ['original', 'copyright'], starter: 'Should AI-generated artwork be labeled clearly...' },
  { id: 'driverless-cars', title: 'Self-Driving Cars', category: 'Tech & AI', cefr: 'B2', ideaPrompt: 'Trusting autonomous taxis in crowded streets vs. keeping human drivers in control.', tabooWords: ['car', 'drive'], targetWords: ['safety', 'decision'], starter: 'What evidence would convince citizens to...' },
  { id: 'voice-assistants', title: 'Voice Assistants', category: 'Tech & AI', cefr: 'B1', ideaPrompt: 'Smart speakers running daily homes vs. worries about always-listening microphones.', tabooWords: ['voice', 'ask'], targetWords: ['convenient', 'record'], starter: 'Where do smart home devices cross...' },
  { id: 'drone-delivery', title: 'Drone Deliveries', category: 'Tech & AI', cefr: 'B1', ideaPrompt: 'Five-minute sky deliveries vs. noisy crowded skies above quiet neighborhoods.', tabooWords: ['fly', 'fast'], targetWords: ['noise', 'logistics'], starter: 'Would faster package drops outweigh noisier...' },
  { id: 'deepfake-news', title: 'Deepfake Media', category: 'Tech & AI', cefr: 'B2', ideaPrompt: 'Spotting fake videos and cloned voices online before trusting news clips.', tabooWords: ['fake', 'real'], targetWords: ['verify', 'trust'], starter: 'How can ordinary readers verify whether...' },
  { id: 'phone-repair', title: 'Repairing Old Tech', category: 'Tech & AI', cefr: 'B1', ideaPrompt: 'Keeping one phone for five years by repairing parts vs. upgrading every year.', tabooWords: ['new', 'old'], targetWords: ['repair', 'waste'], starter: 'Why do manufacturers discourage repairing older...' },
  { id: 'translation-apps', title: 'Instant Translation', category: 'Tech & AI', cefr: 'B1', ideaPrompt: 'Relying on live translation earbuds vs. investing years to learn foreign languages.', tabooWords: ['word', 'speak'], targetWords: ['nuance', 'culture'], starter: 'What gets lost when software translates...' },
  { id: 'remote-chat', title: 'Async vs Live Calls', category: 'Tech & AI', cefr: 'B1', ideaPrompt: 'Sending short voice notes and texts vs. jumping straight onto a live video call.', tabooWords: ['call', 'talk'], targetWords: ['interrupt', 'clarity'], starter: 'Which messages deserve an immediate call...' },
  { id: 'notification-detox', title: 'Notification Fatigue', category: 'Tech & AI', cefr: 'B1', ideaPrompt: 'Silencing all non-urgent app alerts vs. staying reachable every minute of the day.', tabooWords: ['app', 'stop'], targetWords: ['urgent', 'calm'], starter: 'How quickly did your focus change...' },
  { id: 'vr-learning', title: 'Virtual Reality', category: 'Tech & AI', cefr: 'B1', ideaPrompt: 'Visiting history and space inside VR headsets vs. traveling physically in real life.', tabooWords: ['real', 'see'], targetWords: ['immersive', 'experience'], starter: 'Which lessons become unforgettable inside virtual...' },
  { id: 'open-source', title: 'Free vs Paid Apps', category: 'Tech & AI', cefr: 'B1', ideaPrompt: 'Supporting community-built free tools vs. paying monthly subscriptions for polished apps.', tabooWords: ['free', 'pay'], targetWords: ['subscription', 'reliable'], starter: 'When is a monthly software subscription...' },
  { id: 'digital-nomads', title: 'Digital Nomads', category: 'Tech & AI', cefr: 'B2', ideaPrompt: 'Laptop workers moving cities every month vs. staying rooted in one strong community.', tabooWords: ['travel', 'work'], targetWords: ['belonging', 'timezone'], starter: 'Does constant relocation affect deep friendships...' },
  { id: 'wearable-trackers', title: 'Smart Watches', category: 'Tech & AI', cefr: 'B1', ideaPrompt: 'Tracking steps and heart rate constantly vs. trusting how your body naturally feels.', tabooWords: ['watch', 'health'], targetWords: ['metric', 'obsession'], starter: 'Can health numbers ever make people...' },
  { id: 'cloud-backups', title: 'Cloud Photos', category: 'Tech & AI', cefr: 'A2', ideaPrompt: 'Storing thousands of rarely opened photos vs. printing favorite memories in albums.', tabooWords: ['photo', 'save'], targetWords: ['memory', 'storage'], starter: 'How many digital photos do people...' },
  { id: 'chatbots', title: 'AI Support Chatbots', category: 'Tech & AI', cefr: 'B1', ideaPrompt: 'Fast automated answers for simple questions vs. frustration with complex problems.', tabooWords: ['bot', 'answer'], targetWords: ['frustrating', 'resolve'], starter: 'At what moment should software hand...' },
  { id: 'algorithm-echo', title: 'Recommendation Feeds', category: 'Tech & AI', cefr: 'B2', ideaPrompt: 'Feeds showing only what you already like vs. exposing users to opposing views.', tabooWords: ['show', 'like'], targetWords: ['bubble', 'perspective'], starter: 'How do smart feeds quietly shape...' },
  { id: 'kids-tablets', title: 'Kids & Screens', category: 'Tech & AI', cefr: 'B1', ideaPrompt: 'Delaying smartphones for kids until age 14 vs. teaching safe tech use early.', tabooWords: ['kid', 'phone'], targetWords: ['supervision', 'boundary'], starter: 'At what age should parents introduce...' },
  { id: 'tech-free-day', title: 'Offline Sundays', category: 'Tech & AI', cefr: 'A2', ideaPrompt: 'Unplugging from the internet for 24 hours every week to recharge mentally.', tabooWords: ['internet', 'off'], targetWords: ['recharge', 'habit'], starter: 'What would you miss first during...' },

  // ===================== 4. Society & Debate (25) =====================
  { id: 'public-cameras', title: 'Security Cameras', category: 'Society & Debate', cefr: 'B2', ideaPrompt: 'More street cameras to deter crime vs. protecting citizens right to walk privately.', tabooWords: ['camera', 'safe'], targetWords: ['surveillance', 'trust'], starter: 'Where should cities balance safety against...' },
  { id: 'free-university', title: 'Free University', category: 'Society & Debate', cefr: 'B2', ideaPrompt: 'Making university tuition completely free vs. funding trade skills and apprenticeships.', tabooWords: ['free', 'school'], targetWords: ['tuition', 'taxpayer'], starter: 'Who benefits most when higher education...' },
  { id: 'housing-cost', title: 'Renting vs Buying', category: 'Society & Debate', cefr: 'B1', ideaPrompt: 'Buying a home early with long debt vs. renting flexibly without repair bills.', tabooWords: ['house', 'buy'], targetWords: ['mortgage', 'flexibility'], starter: 'Why do younger generations delay buying...' },
  { id: 'fast-fashion', title: 'Fast Fashion', category: 'Society & Debate', cefr: 'B1', ideaPrompt: 'Cheap trendy clothes replaced each season vs. durable timeless outfits costing more.', tabooWords: ['clothes', 'cheap'], targetWords: ['durable', 'sustainable'], starter: 'What drives shoppers toward disposable seasonal...' },
  { id: 'plastic-bans', title: 'Plastic Bag Bans', category: 'Society & Debate', cefr: 'A2', ideaPrompt: 'Charging for bags and straws vs. encouraging factories to redesign packaging.', tabooWords: ['plastic', 'bag'], targetWords: ['reusable', 'policy'], starter: 'Do small consumer fees really reduce...' },
  { id: 'volunteering', title: 'Community Volunteering', category: 'Society & Debate', cefr: 'B1', ideaPrompt: 'Mandatory community service hours for students vs. keeping charity work purely voluntary.', tabooWords: ['help', 'free'], targetWords: ['volunteer', 'empathy'], starter: 'Does requiring service build or weaken...' },
  { id: 'city-cars', title: 'Car-Free Centers', category: 'Society & Debate', cefr: 'B2', ideaPrompt: 'Closing historic downtowns to private cars vs. keeping access for shops and families.', tabooWords: ['car', 'city'], targetWords: ['pedestrian', 'emission'], starter: 'How do local businesses react when...' },
  { id: 'influencer-ads', title: 'Influencer Culture', category: 'Society & Debate', cefr: 'B1', ideaPrompt: 'Trusting product reviews from online creators vs. questioning hidden sponsorship deals.', tabooWords: ['buy', 'famous'], targetWords: ['sponsored', 'authentic'], starter: 'How can audiences tell genuine advice...' },
  { id: 'news-fatigue', title: 'Following the News', category: 'Society & Debate', cefr: 'B1', ideaPrompt: 'Checking headlines every hour to stay informed vs. limiting news for peace of mind.', tabooWords: ['news', 'bad'], targetWords: ['headline', 'informed'], starter: 'When does staying updated turn into...' },
  { id: 'celebrity-privacy', title: 'Celebrity Privacy', category: 'Society & Debate', cefr: 'B1', ideaPrompt: 'Public figures expecting normal family privacy vs. fame coming with constant cameras.', tabooWords: ['famous', 'photo'], targetWords: ['boundary', 'media'], starter: 'Where should journalists stop following famous...' },
  { id: 'space-budget', title: 'Space Exploration', category: 'Society & Debate', cefr: 'B2', ideaPrompt: 'Spending billions exploring Mars vs. investing every cent solving problems on Earth.', tabooWords: ['space', 'money'], targetWords: ['research', 'priority'], starter: 'What practical inventions justify funding deep...' },
  { id: 'generation-gap', title: 'Generational Values', category: 'Society & Debate', cefr: 'B1', ideaPrompt: 'How grandparents view stability and hard work compared with younger generations.', tabooWords: ['old', 'young'], targetWords: ['generation', 'perspective'], starter: 'Which value changed fastest between parents...' },
  { id: 'urban-loneliness', title: 'Lonely Big Cities', category: 'Society & Debate', cefr: 'B2', ideaPrompt: 'Living surrounded by millions online yet knowing fewer neighbors in real life.', tabooWords: ['lonely', 'friend'], targetWords: ['isolated', 'belonging'], starter: 'Why can dense modern cities feel...' },
  { id: 'library-future', title: 'Future of Libraries', category: 'Society & Debate', cefr: 'B1', ideaPrompt: 'Reinventing libraries as maker-spaces and studios vs. quiet book-only sanctuaries.', tabooWords: ['book', 'quiet'], targetWords: ['resource', 'community'], starter: 'Which modern tools belong inside a...' },
  { id: 'recycling-habits', title: 'Recycling Responsibility', category: 'Society & Debate', cefr: 'B1', ideaPrompt: 'Blaming individual shoppers for waste vs. holding big packaging companies responsible.', tabooWords: ['trash', 'clean'], targetWords: ['recycle', 'corporate'], starter: 'Whose habits create the largest reduction...' },
  { id: 'tipping-culture', title: 'Tipping Waiters', category: 'Society & Debate', cefr: 'B1', ideaPrompt: 'Optional tips rewarding great service vs. paying fair full salaries upfront.', tabooWords: ['tip', 'pay'], targetWords: ['gratuity', 'wage'], starter: 'Should restaurants include service charges directly...' },
  { id: 'sports-salaries', title: 'Athlete Salaries', category: 'Society & Debate', cefr: 'B2', ideaPrompt: 'Top footballers earning millions vs. teachers, nurses, and scientists earning modestly.', tabooWords: ['sport', 'money'], targetWords: ['revenue', 'value'], starter: 'Why does society reward entertainment so...' },
  { id: 'voting-age', title: 'Youth Civic Voice', category: 'Society & Debate', cefr: 'B2', ideaPrompt: 'Encouraging teenagers to join local town decisions before reaching adulthood.', tabooWords: ['young', 'rule'], targetWords: ['civic', 'impact'], starter: 'Which city decisions affect teenagers more...' },
  { id: 'noise-rules', title: 'City Noise Limits', category: 'Society & Debate', cefr: 'B1', ideaPrompt: 'Strict quiet hours after 10 PM vs. lively late-night cafes and street music.', tabooWords: ['loud', 'night'], targetWords: ['resident', 'regulation'], starter: 'How should neighborhoods balance nightlife against...' },
  { id: 'solar-energy', title: 'Renewable Power', category: 'Society & Debate', cefr: 'B1', ideaPrompt: 'Subsidizing rooftop solar panels for homes vs. investing in giant wind farms.', tabooWords: ['sun', 'power'], targetWords: ['renewable', 'affordable'], starter: 'What still stops ordinary families from...' },
  { id: 'local-business', title: 'Small Shops vs Chains', category: 'Society & Debate', cefr: 'B1', ideaPrompt: 'Supporting independent family shops vs. enjoying predictable global chain stores.', tabooWords: ['shop', 'big'], targetWords: ['independent', 'character'], starter: 'What does a town lose when...' },
  { id: 'public-transport-free', title: 'Free Public Transit', category: 'Society & Debate', cefr: 'B2', ideaPrompt: 'Making city buses and trains free to cut traffic vs. funding upgrades via tickets.', tabooWords: ['bus', 'free'], targetWords: ['subsidy', 'congestion'], starter: 'Would zero-fare buses actually convince drivers...' },
  { id: 'book-vs-movie', title: 'Books vs Adaptations', category: 'Society & Debate', cefr: 'A2', ideaPrompt: 'Reading the original novel first vs. enjoying the faster cinema version.', tabooWords: ['book', 'movie'], targetWords: ['imagination', 'adaptation'], starter: 'Why do film versions rarely satisfy...' },
  { id: 'noise-headphones', title: 'Headphones in Public', category: 'Society & Debate', cefr: 'B1', ideaPrompt: 'Wearing earbuds everywhere for personal space vs. losing spontaneous chats with people.', tabooWords: ['music', 'people'], targetWords: ['bubble', 'polite'], starter: 'When is wearing headphones in public...' },
  { id: 'success-definition', title: 'Defining Success', category: 'Society & Debate', cefr: 'B2', ideaPrompt: 'Measuring success by free time and peace vs. wealth, titles, and recognition.', tabooWords: ['rich', 'happy'], targetWords: ['fulfillment', 'ambition'], starter: 'How has your personal definition of...' },

  // ===================== 5. Travel & Culture (25) =====================
  { id: 'airports-flights', title: 'Airports & Flights', category: 'Travel & Culture', cefr: 'A2', ideaPrompt: 'Arriving three hours early at the airport vs. cutting boarding time close.', tabooWords: ['plane', 'wait'], targetWords: ['boarding', 'delay'], starter: 'What part of flying tests your...' },
  { id: 'public-transport', title: 'Public Transport', category: 'Travel & Culture', cefr: 'A2', ideaPrompt: 'Fast crowded rush-hour trains vs. slower comfortable walks or bike rides.', tabooWords: ['bus', 'train'], targetWords: ['commute', 'reliable'], starter: 'How reliable is daily transit inside...' },
  { id: 'hotels-stay', title: 'Hotels & Stays', category: 'Travel & Culture', cefr: 'A2', ideaPrompt: 'Booking quiet private hotels vs. lively budget hostels to meet travelers.', tabooWords: ['hotel', 'room'], targetWords: ['comfort', 'location'], starter: 'Do you value location or comfort...' },
  { id: 'road-trips', title: 'Road Trips', category: 'Travel & Culture', cefr: 'A2', ideaPrompt: 'Slow scenic highway drives with stops vs. flying directly to maximize destination time.', tabooWords: ['car', 'drive'], targetWords: ['scenic', 'journey'], starter: 'What makes a long drive feel...' },
  { id: 'packing-suitcase', title: 'Packing a Suitcase', category: 'Travel & Culture', cefr: 'A2', ideaPrompt: 'Traveling light with one backpack vs. checking a full bag for every outfit.', tabooWords: ['bag', 'pack'], targetWords: ['essential', 'luggage'], starter: 'Which item do you always regret...' },
  { id: 'visiting-new-city', title: 'Visiting a New City', category: 'Travel & Culture', cefr: 'A2', ideaPrompt: 'Checking off famous landmarks vs. wandering quiet side streets like a local.', tabooWords: ['city', 'see'], targetWords: ['landmark', 'authentic'], starter: 'How do you uncover hidden spots...' },
  { id: 'forests', title: 'Forests', category: 'Travel & Culture', cefr: 'A2', ideaPrompt: 'Guided nature trails for safety vs. exploring quiet forest paths independently.', tabooWords: ['tree', 'walk'], targetWords: ['wildlife', 'preserve'], starter: 'Why do dense forests restore calm...' },
  { id: 'ocean-beaches', title: 'Ocean & Beaches', category: 'Travel & Culture', cefr: 'A2', ideaPrompt: 'Energetic resort beaches with music vs. wild empty coastlines for pure quiet.', tabooWords: ['beach', 'sea'], targetWords: ['coast', 'peaceful'], starter: 'What ruins a relaxing afternoon beside...' },
  { id: 'mountains', title: 'Mountains', category: 'Travel & Culture', cefr: 'A2', ideaPrompt: 'Challenging mountain hikes for the view vs. taking an easy cable car straight up.', tabooWords: ['high', 'walk'], targetWords: ['summit', 'effort'], starter: 'Does physical effort make a view...' },
  { id: 'solo-travel', title: 'Solo Travel', category: 'Travel & Culture', cefr: 'B1', ideaPrompt: 'Discovering freedom while traveling alone vs. sharing memories with close friends.', tabooWords: ['alone', 'trip'], targetWords: ['freedom', 'lonely'], starter: 'Which destination feels safest for someone...' },
  { id: 'street-food', title: 'Street Food Culture', category: 'Travel & Culture', cefr: 'A2', ideaPrompt: 'Trying bold cheap street stalls vs. sticking to familiar sit-down restaurants.', tabooWords: ['food', 'eat'], targetWords: ['local', 'hygiene'], starter: 'What clues show a street stall...' },
  { id: 'mass-tourism', title: 'Overcrowded Cities', category: 'Travel & Culture', cefr: 'B2', ideaPrompt: 'Limiting daily tourist tickets to protect historic towns vs. welcoming all visitors.', tabooWords: ['tourist', 'many'], targetWords: ['crowded', 'heritage'], starter: 'How can famous cities protect locals...' },
  { id: 'slow-travel', title: 'Slow Travel', category: 'Travel & Culture', cefr: 'B1', ideaPrompt: 'Staying two weeks in one town vs. rushing through five countries in ten days.', tabooWords: ['fast', 'place'], targetWords: ['immerse', 'pace'], starter: 'Why do fast multi-city tours leave...' },
  { id: 'window-vs-aisle', title: 'Window vs Aisle', category: 'Travel & Culture', cefr: 'A2', ideaPrompt: 'Choosing window views and leaning space vs. easy aisle access for long flights.', tabooWords: ['seat', 'plane'], targetWords: ['aisle', 'view'], starter: 'Which seat matters most on an...' },
  { id: 'local-phrases', title: 'Speaking Local Words', category: 'Travel & Culture', cefr: 'A2', ideaPrompt: 'Learning 20 polite local phrases before arriving vs. relying on English everywhere.', tabooWords: ['word', 'speak'], targetWords: ['respect', 'greeting'], starter: 'How do locals react when visitors...' },
  { id: 'traditional-festivals', title: 'Local Festivals', category: 'Travel & Culture', cefr: 'B1', ideaPrompt: 'Preserving old cultural festivals faithfully vs. modernizing them for younger crowds.', tabooWords: ['party', 'old'], targetWords: ['heritage', 'celebrate'], starter: 'Which traditions survive best across modern...' },
  { id: 'museums', title: 'Modern Museums', category: 'Travel & Culture', cefr: 'B1', ideaPrompt: 'Interactive digital exhibits vs. quiet rooms filled with original historical artifacts.', tabooWords: ['old', 'see'], targetWords: ['exhibit', 'curious'], starter: 'What turns a museum visit from...' },
  { id: 'culture-shock', title: 'Culture Shock', category: 'Travel & Culture', cefr: 'B2', ideaPrompt: 'Adapting quickly to unfamiliar meal times, greetings, and daily customs abroad.', tabooWords: ['new', 'strange'], targetWords: ['custom', 'adapt'], starter: 'Which small cultural habit surprises newcomers...' },
  { id: 'souvenirs', title: 'Meaningful Souvenirs', category: 'Travel & Culture', cefr: 'A2', ideaPrompt: 'Collecting local spices and crafts vs. buying fridge magnets and keychains.', tabooWords: ['buy', 'gift'], targetWords: ['handmade', 'memory'], starter: 'Which travel keepsake actually stays useful...' },
  { id: 'camping-nature', title: 'Camping Outdoors', category: 'Travel & Culture', cefr: 'A2', ideaPrompt: 'Sleeping under stars in a tent vs. glamping with comfortable beds and Wi-Fi.', tabooWords: ['tent', 'sleep'], targetWords: ['wilderness', 'comfort'], starter: 'How much comfort are you willing...' },
  { id: 'train-vs-plane', title: 'Trains vs Short Flights', category: 'Travel & Culture', cefr: 'B1', ideaPrompt: 'Comfortable city-to-city high-speed rail vs. cheaper short-haul airplanes.', tabooWords: ['train', 'plane'], targetWords: ['carbon', 'scenery'], starter: 'When would you choose rail over...' },
  { id: 'slang-evolution', title: 'Changing Language', category: 'Travel & Culture', cefr: 'B2', ideaPrompt: 'Internet slang enriching everyday speech vs. weakening clear formal writing.', tabooWords: ['word', 'new'], targetWords: ['slang', 'formal'], starter: 'Should schools teach differences between online...' },
  { id: 'staycations', title: 'Exploring Your Hometown', category: 'Travel & Culture', cefr: 'A2', ideaPrompt: 'Playing tourist inside your own city for a weekend instead of booking flights.', tabooWords: ['home', 'trip'], targetWords: ['discover', 'affordable'], starter: 'Which place inside your hometown have...' },
  { id: 'cuisine-fusion', title: 'Fusion Cooking', category: 'Travel & Culture', cefr: 'B1', ideaPrompt: 'Blending two traditional cuisines into new dishes vs. keeping classic recipes pure.', tabooWords: ['food', 'mix'], targetWords: ['authentic', 'creative'], starter: 'Does mixing cuisines enrich or dilute...' },
  { id: 'architecture', title: 'Old vs Modern Buildings', category: 'Travel & Culture', cefr: 'B1', ideaPrompt: 'Restoring historic stone facades vs. constructing bold glass skyscrapers.', tabooWords: ['old', 'new'], targetWords: ['heritage', 'skyline'], starter: 'Should cities protect old buildings even...' },

  // ===================== 6. Health & Habits (25) =====================
  { id: 'gym-exercise', title: 'Gym & Exercise', category: 'Health & Habits', cefr: 'A2', ideaPrompt: 'Training with weights inside a gym vs. staying fit through outdoor walking and sports.', tabooWords: ['gym', 'run'], targetWords: ['consistent', 'stamina'], starter: 'Which workout habit feels easiest to...' },
  { id: 'healthy-food', title: 'Healthy Eating', category: 'Health & Habits', cefr: 'A2', ideaPrompt: 'Cutting added sugar strictly vs. allowing small weekend treats without guilt.', tabooWords: ['sugar', 'food'], targetWords: ['balanced', 'nutrition'], starter: 'Why do super strict diets often...' },
  { id: 'doctor-clinic', title: 'Doctor & Clinic', category: 'Health & Habits', cefr: 'A2', ideaPrompt: 'Annual preventive check-ups while healthy vs. visiting clinics only when sick.', tabooWords: ['sick', 'doctor'], targetWords: ['preventive', 'symptom'], starter: 'What stops people from scheduling regular...' },
  { id: 'stress-relief', title: 'Handling Stress', category: 'Health & Habits', cefr: 'A2', ideaPrompt: 'Active outlets like sports and walks vs. quiet rest like reading or breathing.', tabooWords: ['stress', 'bad'], targetWords: ['unwind', 'pressure'], starter: 'How do you recognize early signs...' },
  { id: 'drinking-water', title: 'Hydration & Energy', category: 'Health & Habits', cefr: 'A2', ideaPrompt: 'Carrying a reusable water bottle vs. grabbing caffeine whenever energy dips.', tabooWords: ['water', 'drink'], targetWords: ['hydration', 'fatigue'], starter: 'What changes first when you stay...' },
  { id: 'power-naps', title: 'Afternoon Naps', category: 'Health & Habits', cefr: 'A2', ideaPrompt: 'Quick 20-minute recharge naps vs. pushing straight through afternoon tiredness.', tabooWords: ['sleep', 'tired'], targetWords: ['refresh', 'alert'], starter: 'Do short afternoon naps sharpen or...' },
  { id: 'walking-steps', title: 'Daily Walking Goal', category: 'Health & Habits', cefr: 'A2', ideaPrompt: 'Chasing 10,000 tracked steps vs. simply walking whenever you enjoy the weather.', tabooWords: ['walk', 'step'], targetWords: ['target', 'habit'], starter: 'Does hitting a daily step number...' },
  { id: 'desk-posture', title: 'Posture & Breaks', category: 'Health & Habits', cefr: 'B1', ideaPrompt: 'Standing every hour while studying vs. staying seated for deep unbroken focus.', tabooWords: ['sit', 'back'], targetWords: ['posture', 'stretch'], starter: 'How do you remind yourself to...' },
  { id: 'team-sports', title: 'Team vs Solo Sports', category: 'Health & Habits', cefr: 'A2', ideaPrompt: 'Motivation from teammates in football vs. total control in swimming or jogging.', tabooWords: ['play', 'win'], targetWords: ['teamwork', 'discipline'], starter: 'Which sport format keeps beginners coming...' },
  { id: 'meal-prep', title: 'Weekly Meal Prep', category: 'Health & Habits', cefr: 'B1', ideaPrompt: 'Cooking five lunches on Sunday vs. enjoying fresh varied meals cooked daily.', tabooWords: ['cook', 'week'], targetWords: ['prepare', 'variety'], starter: 'Does meal prepping save stress or...' },
  { id: 'fasting', title: 'Skipping Breakfast', category: 'Health & Habits', cefr: 'B1', ideaPrompt: 'Eating a hearty morning meal vs. waiting until midday to eat the first meal.', tabooWords: ['eat', 'morning'], targetWords: ['appetite', 'routine'], starter: 'How does meal timing affect morning...' },
  { id: 'mental-stigma', title: 'Mental Wellness', category: 'Health & Habits', cefr: 'B2', ideaPrompt: 'Treating mental health days as seriously as physical sick days at work and school.', tabooWords: ['mind', 'sad'], targetWords: ['recovery', 'support'], starter: 'Why is rest for emotional fatigue...' },
  { id: 'journaling', title: 'Writing a Journal', category: 'Health & Habits', cefr: 'B1', ideaPrompt: 'Writing messy honest thoughts daily vs. talking problems out with a friend.', tabooWords: ['write', 'feel'], targetWords: ['reflect', 'clarity'], starter: 'How does putting worries onto paper...' },
  { id: 'energy-drinks', title: 'Energy Drinks', category: 'Health & Habits', cefr: 'B1', ideaPrompt: 'Short energy boosts before exams vs. long-term crashes in sleep and heart rate.', tabooWords: ['drink', 'fast'], targetWords: ['caffeine', 'crash'], starter: 'Should supermarkets limit selling high-caffeine drinks...' },
  { id: 'eye-strain', title: 'Resting Your Eyes', category: 'Health & Habits', cefr: 'A2', ideaPrompt: 'Using dark mode and blue-light filters vs. actually looking away from screens.', tabooWords: ['eye', 'screen'], targetWords: ['strain', 'interval'], starter: 'Which screen break habit works best...' },
  { id: 'martial-arts', title: 'Martial Arts Focus', category: 'Health & Habits', cefr: 'B1', ideaPrompt: 'Respect, calm breathing, and discipline taught inside martial arts vs. pure fitness.', tabooWords: ['fight', 'strong'], targetWords: ['discipline', 'respect'], starter: 'What mental strength do students gain...' },
  { id: 'sugar-tax', title: 'Taxing Sugary Drinks', category: 'Health & Habits', cefr: 'B2', ideaPrompt: 'Raising soda prices to improve public health vs. protecting personal consumer choice.', tabooWords: ['tax', 'sweet'], targetWords: ['policy', 'obesity'], starter: 'Do higher prices genuinely shift buying...' },
  { id: 'home-workouts', title: 'Home vs Studio', category: 'Health & Habits', cefr: 'A2', ideaPrompt: 'Free bodyweight routines in the bedroom vs. paying for structured group classes.', tabooWords: ['home', 'money'], targetWords: ['equipment', 'motivate'], starter: 'What helps people stay consistent without...' },
  { id: 'late-snacks', title: 'Late-Night Eating', category: 'Health & Habits', cefr: 'A2', ideaPrompt: 'Closing the kitchen two hours before bed vs. enjoying a quick study snack at midnight.', tabooWords: ['night', 'eat'], targetWords: ['digestion', 'craving'], starter: 'What usually triggers late-night cravings during...' },
  { id: 'outdoor-fitness', title: 'Outdoor Training', category: 'Health & Habits', cefr: 'A2', ideaPrompt: 'Running through sunlight and fresh air vs. climate-controlled treadmill workouts.', tabooWords: ['run', 'outside'], targetWords: ['scenery', 'weather'], starter: 'How does natural scenery affect workout...' },
  { id: 'youth-sports', title: 'Youth Competition', category: 'Health & Habits', cefr: 'B2', ideaPrompt: 'Teaching kids to chase trophies early vs. keeping youth sports purely playful.', tabooWords: ['kid', 'win'], targetWords: ['pressure', 'sportsmanship'], starter: 'When does healthy competition become too...' },
  { id: 'esports-health', title: 'Esports Athletes', category: 'Health & Habits', cefr: 'B1', ideaPrompt: 'Comparing reflex training and fatigue in pro gaming to traditional sports.', tabooWords: ['game', 'sport'], targetWords: ['stamina', 'reflex'], starter: 'Do professional esports players qualify as...' },
  { id: 'sleep-debt', title: 'Catching Up on Sleep', category: 'Health & Habits', cefr: 'B1', ideaPrompt: 'Sleeping extra hours on weekends vs. keeping one steady wake-up time all week.', tabooWords: ['sleep', 'late'], targetWords: ['schedule', 'recovery'], starter: 'Does weekend sleeping truly repair weekday...' },
  { id: 'breathing-calm', title: 'Breathing Habits', category: 'Health & Habits', cefr: 'A2', ideaPrompt: 'Taking five slow breaths before big talks vs. rushing in on adrenaline.', tabooWords: ['calm', 'fast'], targetWords: ['nervous', 'steady'], starter: 'Which quick trick calms shaky nerves...' },
  { id: 'habit-building', title: '21-Day Habits', category: 'Health & Habits', cefr: 'B1', ideaPrompt: 'Starting tiny with two minutes a day vs. attempting dramatic overnight life resets.', tabooWords: ['start', 'day'], targetWords: ['tiny', 'momentum'], starter: 'Why do tiny daily promises usually...' },
];

// Verify exact count & unique IDs/titles at build time
const idSet = new Set<string>();
const titleSet = new Set<string>();
for (const t of TOPICS_150) {
  if (idSet.has(t.id)) throw new Error(`Duplicate topic id: ${t.id}`);
  if (titleSet.has(t.title.toLowerCase())) throw new Error(`Duplicate topic title: ${t.title}`);
  idSet.add(t.id);
  titleSet.add(t.title.toLowerCase());
}
if (TOPICS_150.length !== 150) {
  throw new Error(`Expected exactly 150 topics, got ${TOPICS_150.length}`);
}

const ROOT = process.cwd();
const OUT_JSON = path.join(ROOT, 'public/packs/topics-150.json');
const OUT_INDEX_150 = path.join(ROOT, 'tgcloud/lib/topicIndex150.js');
const OUT_INDEX_500 = path.join(ROOT, 'tgcloud/lib/topicIndex500.js');

const rows = TOPICS_150.map((t, idx) => {
  const beta = t.cefr === 'A2' ? -0.4 + (idx % 3) * 0.1 : t.cefr === 'B1' ? 0.0 + (idx % 3) * 0.1 : 0.4 + (idx % 3) * 0.1;
  return {
    id: t.id,
    title: t.title,
    category: t.category,
    cefr: t.cefr,
    beta: Number(beta.toFixed(2)),
    hlrFocus: HLR_CYCLE[idx % HLR_CYCLE.length],
    ideaPrompt: t.ideaPrompt,
    tabooWords: t.tabooWords,
    targetWords: t.targetWords,
    starter: t.starter,
  };
});

fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
fs.writeFileSync(OUT_JSON, JSON.stringify(rows), 'utf8');

const rawIndex = rows
  .map((r) => `${r.id}:${CATEGORIES.indexOf(r.category)}:${Math.round(r.beta * 10)}`)
  .join(',');

const index150Src = `// Auto-generated by scripts/build_topics_150.ts (Revision 33 — 150 Discussion Ideas micro index)
export const TOPIC_DOMAINS_150 = ${JSON.stringify(CATEGORIES)};
const RAW_INDEX = ${JSON.stringify(rawIndex)};
export const TOPIC_INDEX_150 = RAW_INDEX.split(',').map((item) => {
  const [id, c, b] = item.split(':');
  return { id, catIdx: Number(c), beta: Number(b) / 10 };
});
export const TOPIC_BETA_MAP = new Map(TOPIC_INDEX_150.map((t) => [t.id, t.beta]));
export function getTopicBeta(topicId) {
  return TOPIC_BETA_MAP.get(String(topicId || '')) ?? 0;
}
`;

const index500CompatSrc = `// Compatibility re-export for legacy callers (Revision 33 backed by 150 Discussion Ideas)
export {
  TOPIC_DOMAINS_150 as TOPIC_DOMAINS_500,
  TOPIC_INDEX_150 as TOPIC_INDEX_500,
  TOPIC_BETA_MAP,
  getTopicBeta,
} from './topicIndex150.js';
`;

fs.writeFileSync(OUT_INDEX_150, index150Src, 'utf8');
fs.writeFileSync(OUT_INDEX_500, index500CompatSrc, 'utf8');

const sizeKb = (Buffer.byteLength(JSON.stringify(rows), 'utf8') / 1024).toFixed(1);
const idxKb = (Buffer.byteLength(index150Src, 'utf8') / 1024).toFixed(1);
console.log(`TOPICS_150_BUILT count=${rows.length} sizeKB=${sizeKb} indexKB=${idxKb}`);
