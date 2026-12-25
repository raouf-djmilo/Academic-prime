// Build-Time Only 500-Topic Adaptive Curriculum Source (Phase C — ZERO React bundle bloat!)
// Compiled into public/packs/vox-en-v3.pack (IndexedDB) + tgcloud/lib/topicIndex500.js (<= 10 KB).
// Preserves ALL 44 original VOX_TOPIC_DECK IDs verbatim as the first 44 entries.
import { VOX_TOPIC_DECK } from '../../src/games/cartridges/vox-duel/topicDeck';

export const TOPIC_DOMAINS = [
  'Daily Life',
  'Food & Dining',
  'Travel & Cities',
  'Work & Careers',
  'Education & Exams',
  'Tech & AI',
  'Health & Sports',
  'Nature & Climate',
  'Culture & Media',
  'Society & Future',
] as const;

export type TopicDomain = (typeof TOPIC_DOMAINS)[number];
export type CefrLevel = 'A2' | 'B1' | 'B2' | 'C1';

export interface Topic500Entry {
  id: string;
  title: string;
  category: TopicDomain;
  catIdx: number;
  promptHint: string;
  cefr: CefrLevel;
  beta: number;
  hlrFocus: string[];
  anchors: string[];
}

const DOMAIN_HINTS: Record<TopicDomain, string> = {
  'Daily Life': 'Ask about everyday habits, routines, or personal preferences.',
  'Food & Dining': 'Ask about tastes, meals, cooking habits, or favorite places to eat.',
  'Travel & Cities': 'Ask about journeys, local places, transport, or travel choices.',
  'Work & Careers': 'Ask about roles, skills, teamwork, finances, or career goals.',
  'Education & Exams': 'Ask about study methods, teachers, learning goals, or exam prep.',
  'Tech & AI': 'Ask about digital habits, apps, privacy, or modern technology.',
  'Health & Sports': 'Ask about wellness, exercise routines, recovery, or nutrition.',
  'Nature & Climate': 'Ask about outdoors, weather, wildlife, or eco-friendly habits.',
  'Culture & Media': 'Ask about arts, stories, entertainment, traditions, or creativity.',
  'Society & Future': 'Ask about community life, fairness, policy, or future trends.',
};

const HLR_BY_CEFR: Record<CefrLevel, string[][]> = {
  A2: [
    ['spelling', 'missing_article'],
    ['pos_verb_slot', 'question_format'],
    ['collocation', 'incomplete_sentence'],
  ],
  B1: [
    ['tense_echo', 'collocation'],
    ['pos_verb_slot', 'word_order'],
    ['missing_article', 'pace_fluency'],
  ],
  B2: [
    ['word_order', 'tense_echo'],
    ['collocation', 'spoken_insertions'],
    ['incomplete_sentence', 'pace_fluency'],
  ],
  C1: [
    ['word_order', 'collocation'],
    ['pace_fluency', 'tense_echo'],
    ['spoken_insertions', 'word_order'],
  ],
};

// Map old 8 categories cleanly into the 10 Phase C domains
function mapOldCategory(oldCat: string, id: string): TopicDomain {
  if (id === 'coffee-shop' || id === 'grocery-market' || id === 'cooking-dinner' || id === 'healthy-food' || id === 'drinking-water') {
    return 'Food & Dining';
  }
  if (oldCat === 'Daily Life' || oldCat === 'Routines') return 'Daily Life';
  if (oldCat === 'Nature') return 'Nature & Climate';
  if (oldCat === 'Tech') return 'Tech & AI';
  if (oldCat === 'Travel') return 'Travel & Cities';
  if (oldCat === 'Work') return 'Work & Careers';
  if (oldCat === 'Education') return 'Education & Exams';
  if (oldCat === 'Health') return 'Health & Sports';
  return 'Daily Life';
}

function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// Curated unique extra titles per domain so EVERY domain totals EXACTLY 50 topics!
const EXTRA_TITLES_BY_DOMAIN: Record<TopicDomain, Array<[string, string]>> = {
  'Daily Life': [
    ['Doing Laundry', 'laundry clothes washing dryer detergent'],
    ['Home Repairs', 'repair tools fix wall leak paint'],
    ['Paying Bills', 'bills utility electricity rent bank'],
    ['Borrowing Items', 'borrow lend neighbor return promise'],
    ['Living Alone', 'alone apartment independence quiet freedom'],
    ['Sharing a Flat', 'flatmate roommate rent chores kitchen'],
    ['Moving House', 'moving boxes truck packing furniture'],
    ['Keeping a Diary', 'diary journal notebook writing memory'],
    ['Making Phone Calls', 'phone call voice talk voicemail'],
    ['Waiting in Lines', 'queue line wait patience counter'],
    ['Choosing Gifts', 'gift present birthday wrapping surprise'],
    ['Hosting Guests', 'guest host welcome dinner tea'],
    ['Fixing Your Bed', 'bed sheets pillow blanket tidy'],
    ['Decluttering Closets', 'closet clothes donate minimal shelf'],
    ['Checking the Mail', 'mail letter parcel delivery post'],
    ['Using Alarms', 'alarm wake snooze clock morning'],
    ['Rainy Afternoons', 'rain cozy window book indoor'],
    ['Evening Walks', 'walk sunset street breeze calm'],
    ['Family Dinners', 'family table conversation together home'],
    ['Weekend Chores', 'chores vacuum mop dishes weekend'],
    ['Quiet Mornings', 'morning silence sunlight coffee routine'],
    ['Personal Style', 'clothes fashion outfit jacket shoes'],
    ['Buying Clothes', 'shopping store fitting size price'],
    ['Wearing Watches', 'watch wrist time analog classic'],
    ['Losing Your Keys', 'keys lock door search pocket'],
    ['Charging Devices', 'charger cable battery outlet power'],
    ['Planning Errands', 'errands checklist bank post store'],
    ['Keeping Plants', 'plants water pot balcony soil'],
    ['Balcony Gardens', 'balcony herbs pot sunlight garden'],
    ['Neighborhood Noise', 'noise traffic music walls sleep'],
    ['Street Lighting', 'lights lamp night safe street'],
    ['Local Bakeries', 'bakery bread pastry smell oven'],
    ['Public Libraries', 'library quiet desk books borrow'],
    ['Community Centers', 'center club meeting events locals'],
    ['Helping Elderly Neighbors', 'elderly help groceries kindness care'],
    ['Digital Calendars', 'calendar schedule reminders dates sync'],
    ['Paper Planners', 'planner notebook pen tasks goals'],
    ['Habit Tracking', 'habit streak daily progress goal'],
    ['Evening Wind Down', 'evening relax dim screen tea'],
    ['Sunday Prep', 'sunday meals clothes week plan'],
    ['Minimalist Living', 'minimal simple clutter value calm'],
    ['Work Life Balance', 'balance hours rest family stress'],
  ],
  'Food & Dining': [
    ['Street Food', 'street stall snack spice local'],
    ['Breakfast Habits', 'breakfast eggs toast juice morning'],
    ['Fast Food Chains', 'burger fries drive quick combo'],
    ['Vegetarian Meals', 'vegetarian plant beans salad tofu'],
    ['Vegan Alternatives', 'vegan dairy plant oat milk'],
    ['Spicy Dishes', 'spicy chili pepper hot flavor'],
    ['Sweet Desserts', 'dessert cake chocolate sugar pastry'],
    ['Ice Cream Flavors', 'ice cream scoop cone summer'],
    ['Bakery Bread', 'bread crust flour sourdough fresh'],
    ['Fresh Fruit Markets', 'fruit apple berry mango ripe'],
    ['Soup on Cold Days', 'soup bowl warm broth winter'],
    ['Traditional Dishes', 'traditional recipe heritage culture spice'],
    ['Ordering Delivery', 'delivery app rider takeaway order'],
    ['Tipping Waiters', 'tip waiter service bill polite'],
    ['Eating With Hands', 'hands culture polite fork spoon'],
    ['Cooking From Scratch', 'scratch fresh herbs chop pan'],
    ['Meal Prepping', 'prep containers fridge batch week'],
    ['Late Night Snacks', 'snack midnight chips popcorn fridge'],
    ['Picnic Lunches', 'picnic blanket park sandwich basket'],
    ['Seafood Restaurants', 'seafood fish shrimp grill lemon'],
    ['Pizza Toppings', 'pizza cheese crust tomato basil'],
    ['Pasta Sauces', 'pasta sauce tomato garlic olive'],
    ['Rice Variations', 'rice grain steam fried bowl'],
    ['Tea Ceremonies', 'tea leaf kettle pour calm'],
    ['Herbal Infusions', 'mint chamomile ginger herbal cup'],
    ['Energy Drinks', 'energy sugar caffeine can tired'],
    ['Smoothie Bowls', 'smoothie blender berry banana oats'],
    ['Food Allergies', 'allergy nuts gluten label safe'],
    ['Reading Nutrition Labels', 'label calories sugar sodium fat'],
    ['Reducing Food Waste', 'waste leftovers compost fridge expire'],
    ['Farmers Markets', 'farmers organic local honey eggs'],
    ['Restaurant Reviews', 'review rating stars service menu'],
    ['Fine Dining', 'dining course chef reservation wine'],
    ['Buffet Meals', 'buffet plate choice unlimited eat'],
    ['Cafeteria Food', 'cafeteria lunch tray student work'],
    ['Kitchen Gadgets', 'blender airfryer toaster knife pan'],
    ['Baking Bread at Home', 'bake yeast dough oven rise'],
    ['Sharing Plates', 'share tapas friends table dish'],
    ['School Lunchboxes', 'lunchbox sandwich apple bottle kid'],
    ['Dining Alone', 'solo table quiet restaurant book'],
    ['Seasonal Ingredients', 'seasonal harvest fresh autumn summer'],
    ['Coffee Roasting', 'roast bean aroma dark grind'],
    ['Culinary Tourism', 'culinary travel taste dish local'],
    ['Plant Based Meat', 'plant meat burger texture future'],
    ['Food Safety Rules', 'safety wash fridge temperature raw'],
  ],
  'Travel & Cities': [
    ['Train Journeys', 'train rail station seat window'],
    ['Subway Systems', 'metro subway underground map pass'],
    ['Cycling Lanes', 'bike bicycle lane helmet traffic'],
    ['Walking Tours', 'walk guide history streets photos'],
    ['City Architecture', 'building bridge tower glass stone'],
    ['Historic Old Towns', 'historic cobblestone alley castle square'],
    ['Night Markets', 'night market lights stalls crowd'],
    ['Traffic Congestion', 'traffic jam rush hour commute'],
    ['Ride Sharing Apps', 'taxi uber driver ride fare'],
    ['Rental Cars', 'rental car drive insurance road'],
    ['Budget Airlines', 'budget flight baggage seat cheap'],
    ['Window vs Aisle Seat', 'window aisle seat legroom flight'],
    ['Jet Lag Recovery', 'jetlag sleep timezone flight water'],
    ['Passport Control', 'passport border stamp queue customs'],
    ['Travel Insurance', 'insurance medical delay lost cover'],
    ['Hostel Dorms', 'hostel bunk backpacker social cheap'],
    ['Boutique Hotels', 'boutique hotel lobby decor comfort'],
    ['Camping Outdoors', 'camp tent sleeping fire stars'],
    ['Solo Backpacking', 'solo backpack map hostel freedom'],
    ['Family Vacations', 'family resort pool kids trip'],
    ['Beach Resorts', 'beach resort pool sand towel'],
    ['Mountain Cabins', 'cabin wood fireplace view snow'],
    ['Coastal Towns', 'coast harbor boat fish breeze'],
    ['Desert Safaris', 'desert dune camel sunset heat'],
    ['National Parks', 'park trail ranger wildlife map'],
    ['Souvenir Shopping', 'souvenir magnet gift craft market'],
    ['Travel Photography', 'camera lens sunset portrait frame'],
    ['Learning Local Phrases', 'phrase hello thanks polite language'],
    ['Getting Lost Abroad', 'lost map directions ask phone'],
    ['Currency Exchange', 'currency cash card rate fee'],
    ['Local Street Maps', 'map route compass offline gps'],
    ['Tourist Traps', 'tourist overpriced crowd line fake'],
    ['Overcrowded Destinations', 'crowded tourism limit residents respect'],
    ['Urban Green Spaces', 'green park trees shade bench'],
    ['Skyscrapers', 'skyscraper floor elevator view skyline'],
    ['Riverfront Promenades', 'river promenade walk bridge evening'],
    ['Weekend Getaways', 'getaway short drive bag break'],
    ['Cultural Shock', 'culture surprise custom adapt learn'],
    ['Slow Travel', 'slow stay month local neighborhood'],
    ['High Speed Rail', 'bullet rail speed network green'],
    ['Smart City Sensors', 'smart sensor lights parking data'],
    ['Pedestrian Plazas', 'pedestrian square cafe walk quiet'],
    ['Coastal Erosion Cities', 'coastal sea flood defense city'],
    ['Sustainable Tourism', 'sustainable eco local impact respect'],
  ],
  'Work & Careers': [
    ['Office Politics', 'office gossip promotion credit team'],
    ['Salary Negotiation', 'salary raise offer pay value'],
    ['First Day at Work', 'first day nervous desk welcome'],
    ['Working Overtime', 'overtime late hours tired burnout'],
    ['Flexible Hours', 'flexible schedule start early remote'],
    ['Four Day Work Week', 'four day week rest productivity'],
    ['Freelance Clients', 'freelance client invoice contract deadline'],
    ['Side Hustles', 'side hustle extra income evening'],
    ['Starting a Business', 'startup founder risk plan launch'],
    ['Pitching Investors', 'pitch investor slide funding market'],
    ['Networking Events', 'network business card chat contact'],
    ['Writing a Resume', 'resume cv skills format job'],
    ['Video Interviews', 'video zoom camera interview light'],
    ['Workplace Mentors', 'mentor advice guidance career grow'],
    ['Annual Performance Reviews', 'review feedback goals rating raise'],
    ['Public Speaking at Work', 'speaking slide audience voice stage'],
    ['Managing Difficult Bosses', 'boss manager feedback boundary calm'],
    ['Delegation Skills', 'delegate trust task team lead'],
    ['Leading Meetings', 'meeting agenda notes time focus'],
    ['Email Etiquette', 'email subject reply tone clear'],
    ['Office Dress Codes', 'suit casual dress code uniform'],
    ['Commuting Stress', 'commute train car radio tired'],
    ['Coworking Spaces', 'coworking desk wifi coffee community'],
    ['Career Changes', 'switch career retrain skills courage'],
    ['Retiring Early', 'retire savings invest freedom plan'],
    ['Emergency Savings', 'savings fund bank emergency safe'],
    ['Credit Card Debt', 'debt credit interest bill payoff'],
    ['Investing Basics', 'invest stocks index long risk'],
    ['Cryptocurrency Volatility', 'crypto bitcoin price wallet risk'],
    ['Inflation and Prices', 'inflation prices cost wages living'],
    ['Renting vs Buying', 'rent mortgage house equity move'],
    ['Tax Filing', 'tax form income deduction deadline'],
    ['Workplace Burnout', 'burnout exhaustion break mental rest'],
    ['Job Security', 'security layoff contract demand skill'],
    ['Automated Warehouses', 'automation robot warehouse speed job'],
    ['Cross Cultural Teams', 'global timezone culture language team'],
    ['Startup Failures', 'failure lesson pivot risk startup'],
    ['Corporate Ethics', 'ethics honesty profit worker law'],
    ['Universal Basic Income', 'income basic welfare policy work'],
    ['Gig Economy Rights', 'gig driver delivery wage rights'],
    ['Hybrid Work Policies', 'hybrid office home schedule culture'],
    ['Executive Decision Making', 'decision risk data strategy lead'],
    ['Economic Inequality', 'inequality gap income policy tax'],
    ['Pay Transparency', 'transparency salary publish fair gap'],
    ['Skills Over Degrees', 'skills portfolio degree hiring talent'],
  ],
  'Education & Exams': [
    ['Group Projects', 'group team slide grade conflict'],
    ['Homework Load', 'homework evening desk stress balance'],
    ['School Uniforms', 'uniform rule dress equal school'],
    ['Gap Years', 'gap year travel volunteer break'],
    ['Studying Abroad', 'abroad campus visa culture friend'],
    ['Boarding Schools', 'boarding dorm campus discipline home'],
    ['Homeschooling', 'home parent flexible social learn'],
    ['Note Taking Methods', 'notes summary mindmap review ink'],
    ['Flashcard Apps', 'flashcard memory repeat quiz card'],
    ['Memorization vs Understanding', 'memorize understand concept deep exam'],
    ['Early Morning Classes', 'class morning lecture awake coffee'],
    ['University Dorms', 'dorm roommate campus hall noisy'],
    ['Scholarships', 'scholarship grant tuition essay merit'],
    ['Student Loans', 'loan debt tuition interest repay'],
    ['Tutoring Peers', 'tutor teach explain help peer'],
    ['Science Labs', 'lab experiment goggles beaker report'],
    ['History Lessons', 'history date event source lesson'],
    ['Art Classes', 'art paint draw canvas creative'],
    ['Physical Education', 'sports track fitness class team'],
    ['Coding Bootcamps', 'code bootcamp project career fast'],
    ['Self Directed Learning', 'self discipline book course video'],
    ['Reading Textbooks', 'textbook chapter highlight exam page'],
    ['Academic Writing', 'essay thesis citation draft clear'],
    ['Oral Presentations', 'present slide eye voice nerve'],
    ['Multiple Choice Tests', 'choice guess trick time bubble'],
    ['Open Book Exams', 'open book notes apply time'],
    ['Cheating Consequences', 'cheat trust penalty ethics fair'],
    ['Standardized Testing', 'test score college stress measure'],
    ['Lifelong Learning', 'lifelong adapt age curious skill'],
    ['Vocational Training', 'trade electrician mechanic craft job'],
    ['Adult Night Classes', 'night adult work study certificate'],
    ['Digital Whiteboards', 'board screen tablet classroom tech'],
    ['AI Tutors', 'ai tutor hint adaptive quiz'],
    ['Language Immersion', 'immersion speak native travel daily'],
    ['Bilingual Childhoods', 'bilingual two languages brain family'],
    ['Pronunciation Practice', 'pronounce sound accent listen repeat'],
    ['Critical Thinking', 'logic bias evidence question reason'],
    ['Early Childhood Play', 'child play blocks social grow'],
    ['Class Size Effects', 'class small attention teacher desk'],
    ['Free University Debate', 'tuition free tax university access'],
    ['Research Ethics', 'research data consent truth peer'],
    ['Peer Review Systems', 'peer journal critique study valid'],
    ['Global Literacy Gaps', 'literacy rural school access book'],
    ['Dropout Prevention', 'support mentor school finish hope'],
    ['Education Technology Equity', 'laptop internet divide school fair'],
  ],
  'Tech & AI': [
    ['Screen Time Limits', 'screen hours limit phone break'],
    ['Podcast Apps', 'podcast listen commute host show'],
    ['Cloud Storage', 'cloud backup drive photos sync'],
    ['Password Managers', 'password vault login secure key'],
    ['Two Factor Security', 'security code sms auth safe'],
    ['Smart Home Devices', 'smart speaker light voice home'],
    ['Wearable Trackers', 'watch steps heart sleep band'],
    ['Electric Cars', 'electric battery charge quiet range'],
    ['Autonomous Taxis', 'autonomous sensor drive safety map'],
    ['Drone Deliveries', 'drone sky parcel flight noise'],
    ['Virtual Reality Headsets', 'vr headset immersion game world'],
    ['Augmented Reality Maps', 'ar overlay street phone guide'],
    ['E Readers vs Paper', 'kindle screen paper eye battery'],
    ['Streaming Subscriptions', 'stream movie fee cancel catalog'],
    ['Algorithm Recommendations', 'algorithm feed bubble click watch'],
    ['Notification Fatigue', 'notification buzz mute focus calm'],
    ['Dark Mode Design', 'dark screen battery eye night'],
    ['Voice Assistants', 'voice command timer music error'],
    ['Machine Translation', 'translate app language nuance error'],
    ['Chatbots in Support', 'chatbot ticket wait human solve'],
    ['Remote Collaboration Tools', 'slack zoom board chat screen'],
    ['Open Source Software', 'open source code community free'],
    ['Data Backups', 'backup hard drive lost recover'],
    ['Phone Repairability', 'repair battery screen waste right'],
    ['Planned Obsolescence', 'upgrade slow battery waste buy'],
    ['Biometric Logins', 'fingerprint face unlock privacy fast'],
    ['Cashless Payments', 'tap card wallet qr cash'],
    ['Smart Agriculture', 'sensor soil drone water crop'],
    ['Telemedicine Consults', 'doctor video remote health rural'],
    ['Cyberbullying Moderation', 'bully block report safe youth'],
    ['Deepfake Videos', 'deepfake fake face truth detect'],
    ['AI Generated Art', 'ai art style copyright artist'],
    ['Facial Recognition', 'face camera police privacy ban'],
    ['Digital Nomads', 'nomad laptop visa beach wifi'],
    ['Internet Shutdowns', 'internet outage work news access'],
    ['Satellite Broadband', 'satellite rural orbit signal web'],
    ['Quantum Computing', 'quantum qubit encryption science future'],
    ['Brain Computer Interfaces', 'brain chip signal medical risk'],
    ['Algorithmic Bias', 'bias data fair hiring model'],
    ['Right to Be Forgotten', 'delete data privacy law web'],
    ['Tech Monopoly Power', 'monopoly market data regulation big'],
    ['Autonomous Weapons Ethics', 'weapon drone ethics ban war'],
    ['AI Hallucinations', 'hallucinate fact source verify error'],
    ['Digital Sovereignty', 'sovereignty cloud law server nation'],
  ],
  'Health & Sports': [
    ['Morning Stretching', 'stretch muscle morning flexibility wake'],
    ['Walking Ten Thousand Steps', 'steps walk daily phone park'],
    ['Running Outdoors', 'run jog shoes pace road'],
    ['Swimming Laps', 'swim pool breath stroke water'],
    ['Cycling Fitness', 'bike ride hill sweat legs'],
    ['Home Workouts', 'home mat bodyweight pushup video'],
    ['Yoga Breathing', 'yoga breath calm mat posture'],
    ['Weight Training', 'weights strength lift gym rest'],
    ['Team Football Matches', 'football team goal match fan'],
    ['Basketball Courts', 'basketball hoop dribble court game'],
    ['Tennis Rallies', 'tennis racket serve net court'],
    ['Badminton Fun', 'badminton net shuttle fast court'],
    ['Hiking Trails', 'hike trail boot view summit'],
    ['Martial Arts Discipline', 'martial karate focus respect belt'],
    ['Sleep Apnea', 'sleep snore breath tired clinic'],
    ['Afternoon Power Naps', 'nap short rest energy sofa'],
    ['Posture at Desks', 'posture back chair neck screen'],
    ['Eye Strain Breaks', 'eye screen blink 20 break'],
    ['Dental Checkups', 'dentist teeth brush floss check'],
    ['First Aid Basics', 'first aid bandage burn calm'],
    ['Blood Donation', 'blood donate hospital save life'],
    ['Mental Health Stigma', 'mental talk therapy open care'],
    ['Meditation Apps', 'meditate calm breath timer mind'],
    ['Journaling Emotions', 'journal feeling mood calm clear'],
    ['Caffeine Sensitivity', 'caffeine heart sleep jitter tea'],
    ['Intermittent Fasting', 'fasting meal window hunger energy'],
    ['Sugar Cravings', 'sugar sweet craving fruit habit'],
    ['Preventive Screenings', 'screen check early doctor health'],
    ['Sportsmanship Rules', 'fair respect shake win lose'],
    ['Esports vs Traditional Sports', 'esports game athlete reflex team'],
    ['Olympic Spirit', 'olympic medal country train record'],
    ['Recovery Ice Baths', 'ice bath recovery cold muscle'],
    ['Youth Sports Pressure', 'youth coach pressure fun burn'],
    ['Athletic Doping Bans', 'doping drug fair test ban'],
    ['Healthcare Waiting Times', 'hospital queue wait urgent care'],
    ['Public vs Private Clinics', 'clinic public private cost quality'],
    ['Vaccine Hesitancy', 'vaccine trust science rumor health'],
    ['Antibiotic Resistance', 'antibiotic bacteria overuse medicine risk'],
    ['Wearable Health Alerts', 'heart alert watch doctor risk'],
    ['Longevity Science', 'longevity aging diet sleep gene'],
    ['Urban Mental Wellness', 'city park noise stress calm'],
    ['Workplace Ergonomics', 'ergonomic desk stand chair wrist'],
    ['Paralympic Accessibility', 'paralympic adapt sport equal hero'],
    ['Telehealth Equality', 'telehealth rural clinic phone access'],
    ['Sugar Tax Policies', 'sugar tax soda health law'],
    ['Seasonal Flu Habits', 'flu vaccine wash mask fever winter'],
    ['Outdoor Sports Clubs', 'club community pitch team friend league'],
  ],
  'Nature & Climate': [
    ['Recycling at Home', 'recycle bin plastic paper glass'],
    ['Composting Scraps', 'compost soil peel garden organic'],
    ['Reusable Water Bottles', 'bottle refill plastic save carry'],
    ['Solar Panels on Roofs', 'solar roof sun power bill'],
    ['Wind Turbines', 'wind turbine blade clean energy'],
    ['Flood Risks', 'flood rain drain street damage'],
    ['Wildfire Smoke', 'fire smoke air forest heat'],
    ['Heat Waves in Cities', 'heatwave shade ac water night'],
    ['Drought Water Limits', 'drought dry river save crop'],
    ['Coral Reef Bleaching', 'coral reef ocean warm fish'],
    ['Plastic Pollution', 'plastic ocean turtle waste ban'],
    ['Air Quality Indexes', 'air smog mask lungs city'],
    ['Deforestation Rates', 'forest cut trees rain habitat'],
    ['Tree Planting Drives', 'plant tree sapling shade community'],
    ['Protecting Bees', 'bee flower pollen honey crop'],
    ['Bird Watching', 'bird binoculars park song quiet'],
    ['Stray Animal Care', 'stray shelter adopt feed vet'],
    ['National Wildlife Reserves', 'reserve lion protect ranger safari'],
    ['Organic Farming', 'organic farm pesticide soil crop'],
    ['Vertical City Farms', 'vertical led farm city fresh'],
    ['Desalination Plants', 'water salt ocean drink plant'],
    ['Geothermal Heating', 'heat earth underground clean pipe'],
    ['Nuclear Energy Debate', 'nuclear waste power safe carbon'],
    ['Carbon Footprints', 'carbon travel meat flight measure'],
    ['Fast Fashion Waste', 'fashion cheap cloth landfill dye'],
    ['Repair Cafes', 'repair sew fix waste community'],
    ['Rainwater Harvesting', 'rain tank garden roof save'],
    ['Glacier Melting', 'glacier ice sea melt mountain'],
    ['Migrating Birds', 'migrate season wing south north'],
    ['Volcanic Landscapes', 'volcano lava ash fertile island'],
    ['Desertification', 'desert dry land wind farm'],
    ['Wetland Conservation', 'wetland marsh frog filter flood'],
    ['Microplastics in Food', 'microplastic fish water tiny risk'],
    ['E Waste Recycling', 'ewaste battery metal circuit recycle'],
    ['Green Building Standards', 'building insulate roof solar green'],
    ['Urban Heat Islands', 'asphalt tree shade heat city'],
    ['Light Pollution', 'stars night sky lamp dark'],
    ['Noise Pollution Underwater', 'ship whale sound ocean sonar'],
    ['Seed Banks', 'seed vault future crop cold'],
    ['Carbon Offsetting Claims', 'offset tree greenwash honest flight'],
    ['Biodiversity Loss', 'species extinct habitat balance wild'],
    ['Ocean Current Shifts', 'current sea climate rain weather'],
    ['Circular Economy Models', 'circular reuse lease waste design'],
    ['Climate Migration', 'migration flood storm border home'],
  ],
  'Culture & Media': [
    ['Reading Fiction Novels', 'novel fiction story plot page'],
    ['Listening to Audiobooks', 'audiobook voice drive listen story'],
    ['Movie Theaters', 'cinema screen popcorn dark film'],
    ['Independent Films', 'indie film festival story art'],
    ['Documentary Series', 'documentary truth learn history nature'],
    ['Live Concerts', 'concert band stage crowd loud'],
    ['Local Museums', 'museum painting artifact quiet tour'],
    ['Street Art Murals', 'mural paint wall city artist'],
    ['Traditional Festivals', 'festival music dance food crowd'],
    ['Wedding Traditions', 'wedding family music dress feast'],
    ['Holiday Gift Giving', 'holiday gift wrap tree dinner'],
    ['Storytelling Around Fires', 'story fire night legend voice'],
    ['Board Game Nights', 'board dice strategy friend laugh'],
    ['Photography Exhibits', 'photo gallery light black frame'],
    ['Learning an Instrument', 'guitar piano practice chord note'],
    ['Singing in Choirs', 'choir voice harmony group song'],
    ['Theater Performances', 'theater stage actor play live'],
    ['Stand Up Comedy', 'comedy joke laugh club stage'],
    ['Comic Books', 'comic panel hero ink story'],
    ['Anime Storytelling', 'anime japan art plot fan'],
    ['Fashion Trends', 'fashion runway style trend old'],
    ['Vintage Thrift Stores', 'vintage thrift jacket retro cheap'],
    ['Folk Music Revival', 'folk guitar heritage song local'],
    ['Language Slang Evolution', 'slang youth meme word fast'],
    ['Public Statues Debate', 'statue history monument remove keep'],
    ['Preserving Endangered Languages', 'language rare elder teach record'],
    ['Cultural Appropriation', 'culture respect borrow origin honor'],
    ['Museum Loot Return', 'artifact museum return origin law'],
    ['Celebrity Privacy', 'celebrity camera fame private tabloid'],
    ['Influencer Marketing', 'influencer sponsor product trust ad'],
    ['Reality TV Appeal', 'reality drama show view script'],
    ['News Trust Decline', 'news fake trust journalist check'],
    ['Citizen Journalism', 'citizen phone video report news'],
    ['Public Broadcasting Funding', 'broadcast public tax neutral news'],
    ['Cancel Culture Debate', 'cancel apology error account online'],
    ['Book Censorship', 'ban book library school free'],
    ['Translation Challenges', 'translate idiom poem meaning lose'],
    ['Local Craftsmanship', 'craft pottery wood carpet hand'],
    ['Architectural Heritage', 'heritage restore old brick wall'],
    ['Digital Art NFTs', 'digital art token owner hype'],
    ['Music Algorithm Homogeneity', 'music algorithm same pop chart'],
    ['Film Remakes vs Originals', 'remake sequel original studio idea'],
    ['Global Cuisine Fusion', 'fusion dish mix spice chef'],
    ['Cultural Diplomacy', 'diplomacy art film exchange peace'],
    ['Slow Journalism', 'journalism deep long check truth'],
    ['Documentary Bias', 'bias edit angle frame film'],
    ['Oral History Archives', 'oral voice archive elder memory'],
    ['Poetry in Modern Life', 'poem rhythm short feeling verse'],
    ['Festival Tourism Impact', 'festival crowd noise local money'],
    ['Creative Ownership Laws', 'copyright law creator remix fair'],
  ],
  'Society & Future': [
    ['Helping Strangers', 'stranger help kindness smile street'],
    ['Neighborhood Volunteering', 'volunteer clean park meal time'],
    ['Charity Donations', 'charity donate trust cause poor'],
    ['Public Safety Cameras', 'camera cctv crime privacy street'],
    ['Youth Curfews', 'curfew teen night safe law'],
    ['Voting Participation', 'vote election duty youth poll'],
    ['Local Town Halls', 'townhall mayor issue road vote'],
    ['Civic Education', 'civic rights law vote school'],
    ['Generational Differences', 'generation old young values work'],
    ['Aging Populations', 'aging pension care nurse birth'],
    ['Housing Affordability', 'housing rent price wage city'],
    ['Homelessness Solutions', 'homeless shelter job support care'],
    ['Public Transport Subsidies', 'bus train cheap tax car'],
    ['Gender Equality at Work', 'gender equal pay leader fair'],
    ['Parental Leave Policies', 'parent leave baby family work'],
    ['Childcare Costs', 'childcare nursery parent cost work'],
    ['Urban Loneliness', 'lonely city neighbor app talk'],
    ['Digital Citizenship', 'online respect law fact kind'],
    ['Freedom of Speech Limits', 'speech free harm hate law'],
    ['Online Disinformation', 'disinfo rumor check media truth'],
    ['Consumer Debt Culture', 'debt buy now pay later'],
    ['Advertising to Children', 'ad child toy sugar ban'],
    ['Plastic Bag Bans', 'bag plastic store cloth law'],
    ['Local News Survival', 'local paper town trust dead'],
    ['Data Ownership Rights', 'data own sell consent platform'],
    ['Space Exploration Funding', 'space mars rocket cost science'],
    ['Colonizing Other Planets', 'planet colony air dome future'],
    ['Asteroid Mining', 'asteroid metal space law rich'],
    ['Global Supply Chains', 'supply ship port delay price'],
    ['Food Security Planning', 'food grain farm import safe'],
    ['Water Sharing Treaties', 'water river border treaty peace'],
    ['Smart Border Controls', 'border biometric passport queue safe'],
    ['Refugee Integration', 'refugee language job home school'],
    ['Remote Rural Revitalization', 'rural internet home town revive'],
    ['Mega City Growth', 'megacity crowd water train slum'],
    ['Biotech Gene Editing', 'gene crispr cure ethics risk'],
    ['Lab Grown Organs', 'organ lab transplant save ethics'],
    ['Surveillance Capitalism', 'track data profit ad privacy'],
    ['Intergenerational Justice', 'future debt climate youth fair'],
    ['Digital Identity Passports', 'id digital wallet secure track'],
    ['Post Work Society', 'automation leisure purpose basic tax'],
    ['Algorithmic Governance', 'algorithm court policy bias law'],
    ['Space Debris Cleanup', 'debris orbit satellite crash clean'],
    ['Global Health Readiness', 'pandemic vaccine supply coop alert'],
    ['Ethical AI Treaties', 'treaty ai nation safety ban'],
    ['Civic Trust Rebuilding', 'trust law honest leader open'],
    ['Public Space Privatization', 'park mall public citizen access'],
    ['Longevity Inequality', 'lifespan rich health gap ethics'],
    ['Future of Democracy', 'democracy vote digital media truth'],
    ['Human Connection in 2050', 'future touch talk family screen'],
  ],
};

// Distribute CEFR levels precisely: 125 A2, 150 B1, 140 B2, 85 C1 (= 500!)
const CEFR_QUOTA: Array<{ level: CefrLevel; count: number; minBeta: number; maxBeta: number }> = [
  { level: 'A2', count: 125, minBeta: -0.6, maxBeta: -0.3 },
  { level: 'B1', count: 150, minBeta: -0.2, maxBeta: 0.2 },
  { level: 'B2', count: 140, minBeta: 0.3, maxBeta: 0.7 },
  { level: 'C1', count: 85, minBeta: 0.8, maxBeta: 1.2 },
];

export function buildTopics500(): Topic500Entry[] {
  const usedIds = new Set<string>();
  const usedTitles = new Set<string>();
  const domainCounts = new Map<TopicDomain, number>();
  for (const d of TOPIC_DOMAINS) domainCounts.set(d, 0);

  const rawEntries: Array<{
    id: string;
    title: string;
    category: TopicDomain;
    promptHint: string;
    anchors: string[];
  }> = [];

  // 1) Preserve ALL 44 original VOX_TOPIC_DECK entries verbatim first
  for (const t of VOX_TOPIC_DECK) {
    const category = mapOldCategory(t.category, t.id);
    rawEntries.push({
      id: t.id,
      title: t.title,
      category,
      promptHint: t.hint,
      anchors: [
        t.title,
        ...t.conceptGraph.core,
        ...t.conceptGraph.actions.slice(0, 6),
        ...t.conceptGraph.objects.slice(0, 6),
      ],
    });
    usedIds.add(t.id);
    usedTitles.add(t.title.toLowerCase());
    domainCounts.set(category, (domainCounts.get(category) || 0) + 1);
  }

  // 2) Fill each domain up to EXACTLY 50 unique topics
  for (const domain of TOPIC_DOMAINS) {
    const extras = EXTRA_TITLES_BY_DOMAIN[domain];
    for (const [title, kw] of extras) {
      if ((domainCounts.get(domain) || 0) >= 50) break;
      const slug = slugify(title);
      if (usedIds.has(slug) || usedTitles.has(title.toLowerCase())) continue;
      rawEntries.push({
        id: slug,
        title,
        category: domain,
        promptHint: DOMAIN_HINTS[domain],
        anchors: [title, domain, ...kw.split(/\s+/)],
      });
      usedIds.add(slug);
      usedTitles.add(title.toLowerCase());
      domainCounts.set(domain, (domainCounts.get(domain) || 0) + 1);
    }
  }

  if (rawEntries.length !== 500) {
    const summary = TOPIC_DOMAINS.map((d) => `${d}=${domainCounts.get(d)}`).join(', ');
    throw new Error(`Expected 500 topics, got ${rawEntries.length}. Domain counts: ${summary}`);
  }

  // 3) Assign CEFR + Birdbrain beta_r + HLR focus deterministically across all 500
  // Interleave difficulty across each domain (earlier topics lean A2/B1, later B2/C1)
  const levelPool: Array<{ cefr: CefrLevel; beta: number }> = [];
  for (const q of CEFR_QUOTA) {
    for (let i = 0; i < q.count; i += 1) {
      const frac = q.count > 1 ? i / (q.count - 1) : 0.5;
      const beta = Number((q.minBeta + frac * (q.maxBeta - q.minBeta)).toFixed(2));
      levelPool.push({ cefr: q.level, beta });
    }
  }

  return rawEntries.map((entry, idx) => {
    // Original 44 entries keep accessible A2/B1 slots; domain order naturally climbs to C1
    const lp = levelPool[idx];
    const focusOpts = HLR_BY_CEFR[lp.cefr];
    return {
      id: entry.id,
      title: entry.title,
      category: entry.category,
      catIdx: TOPIC_DOMAINS.indexOf(entry.category),
      promptHint: entry.promptHint,
      cefr: lp.cefr,
      beta: lp.beta,
      hlrFocus: focusOpts[idx % focusOpts.length],
      anchors: entry.anchors,
    };
  });
}
