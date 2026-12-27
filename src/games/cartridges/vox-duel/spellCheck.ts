// 100% Local Fuzzy Spell Checker for VoxDuel (Revision 25A.2)
// Lazy-loaded inside the vox-duel chunk (~10 KB gzipped), zero network/AI APIs.
// Uses Damerau-Levenshtein (maxDist = 2) + phonetic tie-breaking + all 44 topic deck vocab.
import { VOX_TOPIC_DECK } from './topicDeck';
import type { SpellingFix } from './types';

// High-frequency everyday English lexicon covering conversation, IELTS, routines, travel, tech, food, time.
const CORE_WORDS_RAW = `
a able about above abroad accept access accident accommodate accompany accomplish according account accurate achieve across act action active activity actor actually add addition additional address adjust admire admit adopt adult advance advantage adventure advice advise affect afford afraid after afternoon again against age agency agenda agent aggressive ago agree agreement ahead aid aim air airline airport alarm album alcohol alive all allow almost alone along already also alter alternative although always amazing ambition ambitious among amount analysis analyze ancient and anger angry animal announce announcement annual another answer anxiety anxious any anybody anyhow anyone anything anyway anywhere apart apartment apologize app apparent apparently appeal appear appearance apple application apply appoint appointment appreciate approach appropriate approval approve approximately area argue argument arise arm army around arrange arrangement arrest arrival arrive art article artist artistic as ashamed aside ask asleep aspect assess assessment assign assignment assist assistance assistant associate association assume assumption assure at atmosphere attach attack attempt attend attention attitude attract attraction attractive audience author authority auto automatic autumn available average avoid awake award aware awareness away awesome awful
baby back background backward bacteria bad badly bag bake balance ball ban banana band bank bar barber bargain barrier base baseball basic basically basis basket basketball bath bathroom battery battle be beach bean bear beard beat beautiful beauty because become bed bedroom beef beer before begin beginning behalf behave behavior behind belief believe bell belong below belt bench bend beneath benefit beside besides best bet better between beyond bicycle big bike bill billion bind biology bird birth birthday bit bite bitter black blade blame blank blanket blind block blog blonde blood blow blue board boat body boil bold bomb bond bone bonus book boost boot border boring born borrow boss both bother bottle bottom bound boundary bowl box boy boyfriend brain branch brand brave bread break breakfast breast breath breathe bridge brief briefly bright brilliant bring broad broadcast broken brother brown brush bubble bucket budget build building bullet bunch burden burn burst bury bus business busy but butter button buy buyer by
cabin cabinet cable cafe caffeine cake calculate calendar call calm camera camp campaign campus can cancel cancer candidate candy cap capability capable capacity capital captain capture car carbon card care career careful carefully carpet carrier carry cart case cash cast castle casual cat catalog catch category cause ceiling celebrate celebration cell center central century ceremony certain certainly chain chair challenge champion chance change channel chapter character characteristic charity chart chase chat cheap cheat check checkout cheese chef chemical chemistry chest chicken chief child childhood children chip chocolate choice choose chop church cigarette cinema circle circuit circumstance citizen city civil claim clap classic classroom clean clear clearly clerk clever click client cliff climate climb clinic clock close closely closet cloth clothes clothing cloud club clue coach coal coast coat code coffee coin cold collapse collar colleague collect collection college color column comb combine come comfort comfortable command comment commercial commission commit commitment committee common commonly communicate communication community commute company compare comparison compete competition competitive competitor complain complaint complete completely complex complicated component compose computer concentrate concentration concept concern concerned concert conclude conclusion condition conduct conference confidence confident confirm conflict confuse confused confusing connect connection conscious consequence conservative consider considerable consideration consist consistent constant constantly construct construction consult consumer contact contain container contemporary content contest context continue continuous contract contrast contribute contribution control convenient convention conversation convert convince cook cookie cooking cool cooperate cooperation copy core corner correct correction cost costume cottage cotton couch could council count counter country countryside county couple courage course court cousin cover cow crack craft crash crazy cream create creation creative creature credit crew crime criminal crisis crisp critic critical criticism crop cross crowd crowded crucial cruel crush cry cultural culture cup cupboard curious currency current currently curtain curve cushion custom customer cut cute cycle
dad daily damage damp dance dancer danger dangerous dare dark darkness data date daughter dawn day dead deadline deal dear death debate debt decade decay decide decision deck declare decline decorate decrease deep deeply deer defeat defend defender defense define definitely definition degree delay delicate delicious delight deliver delivery demand democracy democratic demonstrate dense dentist deny depart department depend dependent deposit depress depressed depression depth derive describe description desert deserve design designer desk desperate despite dessert destroy destruction detail detailed detect determine develop development device devote diagram dialogue diary dictionary die diet differ difference different differently difficult difficulty dig digital dignity dinner direct direction directly director dirt dirty disagree disappear disappointed disappointing disaster discipline discount discover discovery discuss discussion disease dish disk dismiss display dispute distance distant distinct distinguish distribute district disturb dive diverse diversity divide division dizzy do doctor document dog dollar domain domestic donate donor door double doubt down downstairs downtown dozen draft drag drama dramatic draw drawer drawing dream dress drill drink drive driver drop drown drug drum drunk dry duck due dull dump during dust dusty duty dying
each eager ear early earn earth ease easily east eastern easy eat eco economic economics economy edge edit edition editor educate education educational effect effective effectively efficiency efficient effort egg eight eighteen eighth eighty either elaborate elbow elder elderly electric electrical electricity electronic element elephant elevator eliminate else email embarrassed embarrassing embarrass event emerge emergency emotion emotional emphasis emphasize empire employ employee employer employment empty enable encounter encourage end ending enemy energy engage engine engineer engineering enhance enjoy enormous enough ensure enter enterprise entertain entertainment enthusiasm entire entirely entrance entry envelope environment environmental envy episode equal equally equation equip equipment era error escape especially essay essential essentially establish estate estimate etc ethical ethnic evaluate even evening eventually ever every everybody everyday everyone everything everywhere evidence evil evolution exact exactly exam examine example exceed excellent except exception exchange excite excited exciting excuse execute exercise exhaust exhibit exist existence exit expand expect expectation expensive experience experiment expert explain explanation explicit explode explore export expose express expression extend extension extent external extra extraordinary extreme extremely eye eyebrow
face facility fact factor factory fade fail failure fair fairly faith fall false fame familiar family famous fan fancy fantastic far fare farm farmer fashion fast fat fate father fault favor favorite fear feather feature february fee feed feedback feel feeling fellow female fence festival fetch fever few fiber fiction field fifteen fifth fifty fight fighter figure file fill film filter final finally finance financial find finding fine finger finish fire firm firmly first fish fishing fit fitness five fix fixed flag flame flash flat flavor flaw flee fleet flesh flexible flight float flood floor flour flow flower flu fluent fluid flush fly focus fog fold folk follow follower following fond food fool foolish foot football for forbid force forecast forehead foreign foreigner forest forever forget forgive fork form formal format former formula forth fortunate fortune forty forum forward fossil foster found foundation founder four fourteen fourth fox frame framework frank free freedom freeze french frequent frequently fresh friday friend friendly friendship frighten from front frozen fruit frustrate frustrating fuel fulfill full fully fun function fund fundamental funny fur furniture further furthermore future
gadget gain gallery game gang gap garage garden garlic gas gate gather gauge gaze gear gender gene general generally generate generation generous genius gentle gentleman genuine geography geometry gesture get ghost giant gift gifted giggle girl girlfriend give glad glance glass global globe glove glow glue go goal goat god gold golden golf good goodbye goods goose gorgeous govern government governor grab grab grab grab graceful grade gradual gradually graduate grain gram grand grandfather grandmother grant grape graph grasp grass grateful grave gravity gray great greatly greed greedy green greet grief grill grin grip grocery groom ground group grow growth guarantee guard guess guest guidance guide guidebook guideline guilt guilty guitar gun guy gym
habit habitat hair haircut half hall hallway hand handful handle handsome hang happen happily happy harbor hard hardly hardware harm harmful harmless harmony harsh harvest hat hate have hazard he head headache headline health healthy heap hear hearing heart heat heater heaven heavily heavy heel height helicopter hello help helpful helpless hence her herb here hero hesitate hidden hide high highlight highly highway hike hiking hill him himself hint hip hire his historian historic historical history hit hobby hockey hold hole holiday hollow holy home homemade homework honest honestly honey honor hook hope hopeful hopefully horizon horizontal hormone horn horrible horror horse hospital host hostage hostel hot hotel hour hourly house household housing how however huge human humble humor hundred hunger hungry hunt hurry hurt husband hut hybrid
icon idea ideal ideally identical identify identity idiot if ignore ill illegal illness illustrate image imagination imagine immediate immediately immense immune impact implement implication imply import importance important importantly impose impossible impress impression impressive improve improvement in inch incident include including income incorporate increase incredible indeed independent index indicate individual indoor industrial industry inevitably infant infect infection inflation influence inform informal information ingredient inhabit inherent initial initially initiative inject injure injury ink inner innocent innovation input inquire inquiry insect insert inside insight insist inspect inspire install instance instant instead instinct institute institution instruction instrument insult insurance integrate intellectual intelligence intelligent intend intense intensity intention interact interaction interest interested interesting interface interior internal international internet interpret interpretation interrupt interval interview into introduce introduction invent invention invest investigate investigation investment investor invisible invite involve iron irony island isolate issue it item its itself
jacket jail jam january jar jaw jazz jeans jelly jet jewel jewelry job jog join joint joke journal journalist journey joy judge judgment juice juicy july jump june jungle junior junk jury just justice justify
keen keep keeper kettle key keyboard kick kid kidney kill killer kilometer kind kindly kindness king kingdom kiss kit kitchen kite kitten knee kneel knife knit knock knot know knowledge
lab label labor laboratory lack ladder lady lake lamb lamp land landing landscape lane language lap laptop large largely laser last late lately later latin laugh laughter launch laundry law lawn lawyer lay layer lazy lead leader leadership leading leaf league leak lean leap learn learner learning leather leave lecture left leg legal legend leisure lemon lend length lens less lesson let letter level liberal liberty library license lid lie life lifestyle lift light lightly lightning like likely limit limitation limited line link lion lip liquid list listen listener literally literature little live lively liver living load loan local locate location lock lodge logic logical lonely long look loop loose lose loss lost lot loud loudly love lovely lover low lower loyal luck lucky luggage lunch lung luxury
machine mad magazine magic magical magnetic mail main mainly maintain maintenance major majority make maker male mall mammal man manage management manager manner manual manufacture many map marble march margin marine mark market marketing marriage married marry mask mass massive master mat match mate material math matter mature maximum may maybe mayor me meal mean meaning meaningful means meanwhile measure meat mechanic mechanical medal media medical medicine medium meet meeting melody melt member membership memory mental mentally mention mentor menu merchant mercy mere merely merit mess message messy metal meter method metric microphone middle midnight might mild mile military milk mill million mind mine mineral minimal minimum minister minor minority minute miracle mirror miserable misery miss missile mission mistake mix mixture mobile mode model moderate modern modest modify module moist moisture moment monday money monitor monkey monster month monthly mood moon moral more moreover morning mortgage most mostly mother motion motivate motivation motor motorcycle mount mountain mouse mouth move movement movie much mud mug multiple multiply muscle museum music musical musician must mutual my myself mystery myth
nail naive naked name narrow nasty nation national native natural naturally nature navigate near nearby nearly neat necessary necessity neck need needle negative neglect negotiate neighbor neighborhood neither nerve nervous nest net network neutral never nevertheless new newly news newspaper next nice night nine nineteen ninety nitrogen no nobody nod noise noisy none nonetheless noodle noon nor normal normally north northern nose not notable note notebook nothing notice notification notion noun novel november now nowhere nuclear number numerous nurse nut nutrition
oak obey object objective obligation observe obtain obvious obviously occasion occasional occupy occur ocean october odd odds of off offend offer office officer official often oh oil ok okay old olive olympic omit on once one onion online only onto open opening operate operation opinion opponent opportunity oppose opposite option or orange orbit orchestra order ordinary organ organic organization organize origin original originally other otherwise ought our ourselves out outcome outdoor outer outfit outline output outside outstanding oval oven over overall overcome overflow overhead overlap overlook overnight overseas owe own owner oxygen
pace pack package packet pad page pain painful paint painter painting pair palace pale palm pan panel panic pants paper paragraph parallel parcel parent park parking parliament part partial participate particular partly partner partnership party pass passage passenger passion passive passport past pasta paste pat patch path patience patient pattern pause pay payment peace peaceful peak peanut pear pearl peel peer pen penalty pencil pepper per perceive percent percentage perception perfect perfectly perform performance perhaps period permanent permission permit person personal personality personally persuade pest pet petrol pharmacy phase phenomenon philosophy phone photo photograph phrase physical physics piano pick picnic picture pie piece pier pig pile pill pillow pilot pin pine pink pint pipe pitch pity pizza place plain plan plane planet plank plant plastic plate platform play player playground playing pleasant please pleasure plenty plot plug plus pocket podcast poem poet poetry point poison polar pole police policy polish polite political politics politician poll pollute pollution pond pool poor pop popular population porch port portable portfolio portion portrait pose position positive possess possession possibility possible possibly post postal pot potato potential potentially pottery pound pour poverty powder power powerful practical practice praise pray prayer preach precious precise precisely predict prefer preference pregnant prejudice premier premium prepare prescription presence present preserve president press pressure presumably pretend pretty prevent previous previously price pride priest primary prime primitive prince princess principal principle print printer prior priority prison prisoner privacy private prize pro probable probably problem procedure proceed process produce producer product production profession professional professor profile profit profound program progress prohibit project prominent promise promote prompt pronounce pronunciation proof proper properly property proportion proposal propose prospect prosper protect protection protein protest proud prove provide province provision psychology pub public publication publish pull pulse pump punch punish punishment pupil puppy purchase pure purely purple purpose purse pursue push put puzzle
qualification qualify quality quantity quarter queen query quest question quick quickly quiet quietly quit quite quiz quote
rabbit race racial racing rack radar radial radical radio rage rail railroad railway rain rainbow raise rally ranch random range rank rapid rapidly rare rarely rat rate rather ratio raw razor reach react reaction read reader reading ready real realistic reality realize really rear reason reasonable recall receipt receive recent recently reception recipe recognize recommend recommendation record recording recover recovery recycle red reduce reduction refer reference reflect reflection reform refrigerator refuse regard region regional register regret regular regularly regulate reject relate relation relationship relative relax release relevant reliable relief relieve religion religious rely remain remark remarkable remember remind reminder remote remove rent repair repeat replace reply report reporter represent republic reputation request require requirement rescue research researcher resemble reservation reserve resident resign resist resistance resolve resort resource respect respond response responsibility responsible rest restaurant restore restrict result resume retail retain retire retreat return reveal revenue reverse review revise revision revolution reward rhythm rice rich rid ride rider ridge ridiculous right rigid ring riot rip rise risk risky rival river road roast rob robot rock rocket role roll romantic roof room root rope rose rot rough roughly round route routine row royal rub rubber rude rug ruin rule ruler rumor run runner rural rush rust
sad sadly safe safety sail sailor salad salary sale salmon salt salty same sample sand sandwich satellite satisfaction satisfy saturday sauce sausage save saving say scale scan scandal scare scared scary scenario scene scenery schedule scheme scholar scholarship school science scientific scientist scissors scoop scope score scramble scratch scream screen screw script scroll scrub sea seal search season seat second secondary secret secretary section sector secure security see seed seek seem segment seize seldom select selection self sell seller senate send senior sense sensitive sentence separate separately sequence series serious seriously servant serve service session set setting settle settlement seven seventeen seventy several severe sew shade shadow shake shall shallow shame shape share sharp sharply shatter shave she shed sheep sheet shelf shell shelter shield shift shine shiny shirt shock shoe shoot shop shopping shore short shortly shot should shoulder shout shove show shower shrink shut shy sick side sidewalk sigh sight sign signal signature significant silence silent silk silly silver similar similarly simple simply simplicity simplify sin since sincere sing singer single sink sip sir sister sit site situation six sixteen sixty size ski skill skilled skin skip skirt skull sky slam slap slave sleep sleepy slice slide slight slightly slim slip slope slow slowly small smart smash smell smile smoke smooth smoothly snake snap sneak sneeze snow so soap soccer social society sock soda sofa soft softly software soil solar soldier sole solid solution solve some somebody somehow someone something sometimes somewhat somewhere son song soon sophisticated sore sorry sort soul sound soup sour source south southern space spare spark speak speaker special specialist species specific specifically speech speed spell spelling spend sphere spice spicy spider spill spin spine spirit spiritual spite splash split spoil spoken sponsor spoon sport spot spray spread spring spy square squeeze squirrel stab stable stadium staff stage stain stair stake stale stamp stand standard star stare start starve state statement static station statistics status stay steady steal steam steel steep steer stem step stick sticky stiff still sting stir stock stomach stone stop storage store storm story stove straight strain strange stranger strap strategy straw stream street strength strengthen stress stretch strict strictly strike string strip stripe stroke strong strongly structure struggle stubborn stuck student studio study stuff stumble stupid style subject submit subscribe substitute subtle subtract suburb subway succeed success successful such suck sudden suddenly suffer sufficient sugar suggest suggestion suit suitable suitcase sum summary summer summit sun sunday sunlight sunny sunset sunshine super superb superior supermarket supervision supply support supporter suppose sure surely surface surge surf surgeon surgery surprise surprised surprising surround survey survive survivor suspect suspend sustain swallow swan swap sweat sweater sweep sweet swell swift swim swing switch sword syllable symbol sympathy symptom system
table tablet tackle tactic tall tale talent talk tall tank tap tape target task taste tasty tax taxi tea teach teacher team teamwork tear technical technique technology teenager telephone telescope television tell temperature temple temporary tempt temptation ten tend tendency tender tennis tense tension tent term terminal terrible terrified territory terror test text textbook than thank thankful thanks that the theater theft their them theme themselves then theory therapy there therefore thermal these thick thief thin thing think third thirst thirsty thirteen thirty this thorough though thought thousand thread threat threaten three thrill throat throne through throughout throw thumb thunder thursday tick ticket tide tidy tie tiger tight tightly tile till tilt time timer timeline tiny tip tire tired tissue title to toast tobacco today toe together toilet token tolerate tomato tomorrow ton tone tongue tonight too tool tooth toothbrush top topic torch torture toss total totally touch tough tour tourism tourist toward towards towel tower town toxic toy trace track trade tradition traditional traffic tragedy trail train trainer training tram transfer transform transition translate transmit transport trap trash travel tray treasure treat treatment tree tremendous trend trial tribe trick trigger trim trip triumph troop tropical trouble truck true truly trust truth try tub tube tuesday tune tunnel turkey turn turtle tutor twelve twenty twice twin twist two type typical typically
ugly ulster unauthorized uncle under underline understand understanding undertake undo unemployed unemployment unfair unfortunate unfortunately uniform union unique unit unite universe university unknown unless unlike unlikely unlock unlucky unpack until unusual up update upgrade upload upon upper upset upstairs urban urge urgent us usage use used useful useless user usual usually utility utilize vacation valid valley valuable value van vanish variable variety various vary vast vegetable vehicle vendor venture verb verbal verify version vertical very vessel vest vet via vibrant vice victim victory video view viewer village vine vinegar violate violent violet virtual virtue virus visible vision visit visitor visual vital vitamin vivid vocabulary vocal voice volcano volume voluntary volunteer vote voter vowel voyage
wage waist wait waiter waitress wake walk wall wallet wander want war ward warm warmth warn warning wash washing washed out waste watch water waterproof wave way we weak weakness wealth wealthy weapon wear weather web website wedding wednesday week weekend weekly weigh weight weird welcome welfare well west western wet whale what whatever wheat wheel when whenever where whereas wherever whether which while whip whisper whistle white who whoever whole whom whose why wide widely width wife wild wildlife will willing win wind window wine wing winner winter wipe wire wisdom wise wish wit witch with withdraw within without witness wolf woman women wonderful wood wooden wool word work worker workout workflow working world worry worse worst worth worthy would wound wrap wreck wrench wrist write writer writing written wrong
yard yawn year yesterday yet yield you young your yourself youth zone
`;

// Build dictionary lazily once inside the vox-duel chunk
let _dictCache: Set<string> | null = null;
let _topicWordSet: Set<string> | null = null;
let _byLenAndFirst: Map<string, string[]> | null = null;

function phoneticMini(raw: string): string {
  let w = raw.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return '';
  w = w
    .replace(/ph/g, 'f')
    .replace(/gh/g, '')
    .replace(/ck/g, 'k')
    .replace(/sh|ch/g, 'x')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/z/g, 's')
    .replace(/v/g, 'f')
    .replace(/q/g, 'k')
    .replace(/(.)\1+/g, '$1');
  return w.length > 2 ? (w[0] + w.slice(1).replace(/[aeiouy]/g, '')).slice(0, 5) : w;
}

function getDictionary(): {
  dict: Set<string>;
  topicWords: Set<string>;
  buckets: Map<string, string[]>;
} {
  if (_dictCache && _topicWordSet && _byLenAndFirst) {
    return { dict: _dictCache, topicWords: _topicWordSet, buckets: _byLenAndFirst };
  }
  const dict = new Set<string>();
  const topicWords = new Set<string>();
  const buckets = new Map<string, string[]>();

  const pushWord = (raw: string, isTopic = false) => {
    const w = raw.toLowerCase().replace(/[^a-z]/g, '');
    if (!w || w.length < 2) return;
    if (isTopic) topicWords.add(w);
    if (dict.has(w)) return;
    dict.add(w);
    const key = `${w[0]}:${w.length}`;
    const arr = buckets.get(key);
    if (arr) arr.push(w);
    else buckets.set(key, [w]);
  };

  // Single-letter valid English words
  dict.add('a');
  dict.add('i');

  for (const w of CORE_WORDS_RAW.split(/\s+/)) {
    if (w) pushWord(w, false);
  }

  // Add common morphological variants so valid inflections are NEVER flagged as typos
  const baseSnapshot = Array.from(dict);
  for (const w of baseSnapshot) {
    if (w.length < 3) continue;
    pushWord(w + 's');
    if (/(s|x|z|ch|sh|o)$/.test(w)) pushWord(w + 'es');
    if (w.endsWith('y') && !/[aeiou]y$/.test(w)) {
      const stem = w.slice(0, -1);
      pushWord(stem + 'ies');
      pushWord(stem + 'ied');
      pushWord(stem + 'ier');
      pushWord(stem + 'iest');
    }
    if (w.endsWith('e')) {
      pushWord(w + 'd');
      pushWord(w + 'r');
      pushWord(w + 'st');
      pushWord(w.slice(0, -1) + 'ing');
    } else {
      pushWord(w + 'ed');
      pushWord(w + 'ing');
      pushWord(w + 'er');
      pushWord(w + 'est');
    }
    pushWord(w + 'ly');
  }

  // High-frequency contractions without apostrophe & irregulars
  const extras = [
    'am', 'are', 'is', 'was', 'were', 'been', 'being',
    'did', 'does', 'done', 'doing', 'had', 'has', 'having',
    'went', 'gone', 'going', 'slept', 'woke', 'woken', 'drank', 'drunk',
    'ate', 'eaten', 'bought', 'brought', 'thought', 'took', 'taken',
    'made', 'came', 'saw', 'seen', 'got', 'gotten', 'gave', 'given',
    'knew', 'known', 'spoke', 'spoken', 'wrote', 'written', 'ran', 'swam',
    'left', 'spent', 'built', 'chose', 'chosen', 'felt', 'found', 'heard',
    'kept', 'lost', 'met', 'paid', 'said', 'sent', 'sat', 'stood',
    'taught', 'told', 'wore', 'worn', 'won', 'best', 'better', 'worse', 'worst',
    'children', 'people', 'men', 'women', 'feet', 'teeth', 'mice',
    'favourite', 'colour', 'centre', 'programme', 'travelling', 'cancelled',
    'barista', 'espresso', 'latte', 'wifi', 'ebook', 'ebooks', 'smartphone', 'smartphones',
    'podcast', 'podcasts', 'playlist', 'playlists', 'headphones', 'earbuds', 'subway',
    'commute', 'checkup', 'workout', 'workouts', 'treadmill', 'laptop', 'online',
    'weekend', 'weekends', 'homework', 'sidewalk', 'guidebook', 'sunbathe', 'overpacking',
    'toothbrush', 'suitcase', 'suitcases', 'passport', 'passports', 'bakery', 'grocery',
    'hood', 'hoods', 'neighbourhood', 'parking', 'parked', 'exam', 'exams', 'quiz', 'quizzes',
    'cookie', 'cookies', 'biscuit', 'biscuits', 'snack', 'snacks', 'grocery', 'groceries',
    'grocer', 'supermarket', 'supermarkets', 'bakery', 'bakeries', 'checkout', 'barber', 'barbers',
    'haircut', 'haircuts', 'salon', 'salons', 'bedtime', 'nap', 'naps', 'insomnia', 'dream', 'dreams',
  ];
  for (const w of extras) pushWord(w, false);

  // Add EVERY word & title token from all 44 VoxDuel topic decks
  for (const topic of VOX_TOPIC_DECK) {
    for (const part of topic.title.split(/\s+/)) pushWord(part, true);
    for (const w of topic.conceptGraph.core) pushWord(w, true);
    for (const w of topic.conceptGraph.actions) pushWord(w, true);
    for (const w of topic.conceptGraph.objects) pushWord(w, true);
  }

  _dictCache = dict;
  _topicWordSet = topicWords;
  _byLenAndFirst = buckets;
  return { dict, topicWords, buckets };
}

/**
 * Damerau-Levenshtein distance (treats adjacent transpositions as cost 1).
 */
export function damerauLevenshtein(a: string, b: string): number {
  const s = a.toLowerCase();
  const t = b.toLowerCase();
  const m = s.length;
  const n = t.length;
  if (s === t) return 0;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;

  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && s[i - 1] === t[j - 2] && s[i - 2] === t[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + cost);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

// Explicit high-frequency learner typo overrides (for instant, unambiguous correction)
const EXPLICIT_TYPO_MAP: Record<string, string> = {
  taype: 'type',
  tyep: 'type',
  tipe: 'type',
  cofe: 'coffee',
  coffe: 'coffee',
  cofee: 'coffee',
  coffie: 'coffee',
  cokis: 'cookies',
  coki: 'cookie',
  cookis: 'cookies',
  cooky: 'cookie',
  biscit: 'biscuit',
  biscits: 'biscuits',
  morninge: 'morning',
  mornig: 'morning',
  mornng: 'morning',
  teh: 'the',
  freind: 'friend',
  peopel: 'people',
  poeple: 'people',
  becuase: 'because',
  beacuse: 'because',
  recieve: 'receive',
  beleive: 'believe',
  diferent: 'different',
  diffrent: 'different',
  definately: 'definitely',
  enviroment: 'environment',
  langauge: 'language',
  englsih: 'english',
  tommorow: 'tomorrow',
  tomorow: 'tomorrow',
  yestarday: 'yesterday',
  yesturday: 'yesterday',
  resturant: 'restaurant',
  restaraunt: 'restaurant',
  favortie: 'favorite',
  intresting: 'interesting',
  studing: 'studying',
  writting: 'writing',
  speeking: 'speaking',
  listning: 'listening',
  braber: 'barber',
  barbur: 'barber',
  forst: 'forest',
  slep: 'sleep',
  slpe: 'sleep',
  usualy: 'usually',
  alway: 'always',
  evry: 'every',
  befor: 'before',
  arround: 'around',
  todya: 'today',
  tonite: 'tonight',
  thier: 'their',
  yuor: 'your',
  woudl: 'would',
  shoudl: 'should',
  coudl: 'could',
  wich: 'which',
  wat: 'what',
  wen: 'when',
  whn: 'when',
  hw: 'how',
  dnt: "don't",
  havent: "haven't",
  doesnt: "doesn't",
  didnt: "didn't",
  cant: "can't",
  wont: "won't",
};

export interface SpellCheckResult {
  correctedText: string;
  correctedTokens: string[];
  spellingFixes: SpellingFix[];
}

export function findBestSpellSuggestion(
  word: string,
  priorityWords?: ReadonlySet<string>
): SpellingFix | null {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '');
  if (clean.length < 3) return null;

  if (EXPLICIT_TYPO_MAP[clean]) {
    const fix = EXPLICIT_TYPO_MAP[clean];
    return { wrote: clean, fix, distance: damerauLevenshtein(clean, fix) };
  }

  const { dict, topicWords, buckets } = getDictionary();
  if (dict.has(clean)) return null;

  const targetPhon = phoneticMini(clean);
  const maxDist = clean.length <= 4 ? 2 : 2;
  let bestWord: string | null = null;
  let bestScore = Infinity;
  let bestDist = 99;

  // 1) Check round's active topic words FIRST (e.g. cofe -> coffee on Coffee Shop)
  if (priorityWords && priorityWords.size > 0) {
    for (const cand of priorityWords) {
      if (Math.abs(cand.length - clean.length) > maxDist) continue;
      const dist = damerauLevenshtein(clean, cand);
      if (dist > maxDist || dist === 0) continue;
      const phonBonus = phoneticMini(cand) === targetPhon ? -0.65 : 0;
      const firstBonus = cand[0] === clean[0] ? -0.25 : 0;
      const rank = dist - 0.8 + phonBonus + firstBonus;
      if (rank < bestScore) {
        bestScore = rank;
        bestWord = cand;
        bestDist = dist;
      }
    }
  }

  // 2) Search same-initial length buckets within +-2 chars
  const firstChar = clean[0];
  for (let len = Math.max(2, clean.length - 2); len <= clean.length + 2; len += 1) {
    const list = buckets.get(`${firstChar}:${len}`);
    if (!list) continue;
    for (const cand of list) {
      const dist = damerauLevenshtein(clean, cand);
      if (dist > maxDist || dist === 0) continue;
      if (clean.length <= 4 && dist === 2 && phoneticMini(cand) !== targetPhon) continue;
      const phonBonus = phoneticMini(cand) === targetPhon ? -0.5 : 0;
      const topicBonus = topicWords.has(cand) ? -0.15 : 0;
      const rank = dist + phonBonus + topicBonus;
      if (rank < bestScore) {
        bestScore = rank;
        bestWord = cand;
        bestDist = dist;
      }
    }
  }

  if (!bestWord || bestDist > maxDist) return null;
  return { wrote: clean, fix: bestWord, distance: bestDist };
}

/**
 * Checks every word in a question against the local dictionary + round topic words.
 * Returns corrected tokens/text and readable spellingFixes[] without modifying user input UI.
 */
export function spellCheckText(
  rawText: string,
  priorityTopicWords?: Iterable<string>
): SpellCheckResult {
  const prioritySet = priorityTopicWords
    ? new Set(Array.from(priorityTopicWords, (w) => w.toLowerCase().replace(/[^a-z]/g, '')).filter(Boolean))
    : undefined;

  const rawTokens = String(rawText || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const spellingFixes: SpellingFix[] = [];
  const correctedParts: string[] = [];
  const correctedTokens: string[] = [];
  const seenWrote = new Set<string>();

  for (const tok of rawTokens) {
    const match = /^([^a-zA-Z0-9']*)([a-zA-Z']+)([^a-zA-Z0-9']*)$/.exec(tok);
    if (!match) {
      correctedParts.push(tok);
      continue;
    }
    const [, prefix, core, suffix] = match;
    if (/^\d+$/.test(core) || core.includes("'")) {
      correctedParts.push(tok);
      correctedTokens.push(core.toLowerCase());
      continue;
    }

    const fixObj = findBestSpellSuggestion(core, prioritySet);
    if (fixObj && fixObj.fix !== core.toLowerCase()) {
      if (!seenWrote.has(fixObj.wrote)) {
        seenWrote.add(fixObj.wrote);
        spellingFixes.push(fixObj);
      }
      const cased =
        /^[A-Z]/.test(core) && fixObj.fix.length > 0
          ? fixObj.fix[0].toUpperCase() + fixObj.fix.slice(1)
          : fixObj.fix;
      correctedParts.push(`${prefix}${cased}${suffix}`);
      correctedTokens.push(fixObj.fix.toLowerCase());
    } else {
      correctedParts.push(tok);
      correctedTokens.push(core.toLowerCase());
    }
  }

  return {
    correctedText: correctedParts.join(' '),
    correctedTokens,
    spellingFixes,
  };
}
