// Seeded Procedural IELTS Listening Engine (Zero AI, Zero Extra Servers).
//
// Provides:
// - Mulberry32 deterministic PRNG seeded from (telegramId, unitId, sessionIndex)
// - 200 unique authentic IELTS surnames (no duplicates in bounded LRU window)
// - 5 drill families coupled to unit-specific slot skins (unit-1 .. unit-12),
//   including interactive Unit 7 Harbour Park map drills bound to ListeningMapSvg
// - Dynamic Distractor Matrix + balanced Fisher-Yates A-D shuffling
// - Honest IRT-lite ability tracking (theta_L in [4.0, 9.0], K = 0.20, memory
//   attenuation, and freshAttempts >= 10 gate before affecting displayed Band)

import { ListeningTrapType } from '../types/ielts';
import type {
  AcousticChannelMode,
  NoisePreset,
  SpriteToken,
} from './audioSpriteEngine';
import type { ListeningGradeKind } from './listeningGrader';

export type DrillFamily =
  | 'spelling_surname'
  | 'teen_ty_price'
  | 'phone_postcode'
  | 'revised_date'
  | 'map_direction';

export type AcousticOverride = 'auto' | AcousticChannelMode;

export interface ListeningAbilityState {
  theta: number; // [4.0, 9.0], initial 5.5
  freshAttempts: number;
  updatedAt: number;
}

export interface AdaptiveAcousticProfile {
  channel: AcousticChannelMode;
  noisePreset: NoisePreset;
  snrDb: number;
  playbackRate: number; // clamped [0.96, 1.05]
  gapScale: number; // [0.65, 1.45] — natural pacing without pitch shift
  label: string;
}

export interface ProceduralDrillQuestion {
  id: string;
  family: DrillFamily;
  unitId: string;
  trapType: ListeningTrapType;
  focusCue: string;
  prompt: string;
  inputKind: 'mcq' | 'gap_fill' | 'map_pin';
  gradeKind: ListeningGradeKind;
  options?: string[];
  correctAnswer: string;
  acceptedAnswers?: string[];
  placeholder?: string;
  wordLimit?: string;
  hint: string;
  explanation: string;
  decoyValue?: string;
  difficultyB: number; // IRT item difficulty in [4.5, 8.2]
  tokens: SpriteToken[];
  surnameKey?: string;
  lruKey: string;
}

export const INITIAL_LISTENING_ABILITY: ListeningAbilityState = {
  theta: 5.5,
  freshAttempts: 0,
  updatedAt: 0,
};

export const FRESH_ATTEMPTS_FOR_BAND_GATE = 10;
export const SEEN_ITEMS_LIMIT = 60;
export const SEEN_SURNAMES_LIMIT = 200;

/** 200 unique authentic IELTS Part 1 surnames (strictly A-Z letters). */
export const SURNAME_POOL: readonly string[] = [
  'Abbott', 'Adams', 'Aldridge', 'Allen', 'Andrews', 'Archer', 'Armstrong', 'Arnold', 'Ashworth', 'Atkins',
  'Bailey', 'Baker', 'Baldwin', 'Barker', 'Barlow', 'Barnes', 'Barnett', 'Barrett', 'Barton', 'Bates',
  'Baxter', 'Bennett', 'Benson', 'Bentley', 'Bishop', 'Blackwood', 'Blake', 'Bolton', 'Booth', 'Bradley',
  'Bradshaw', 'Brennan', 'Briggs', 'Brooks', 'Browne', 'Bryant', 'Buckley', 'Burgess', 'Burke', 'Burns',
  'Burton', 'Butler', 'Byrne', 'Caldwell', 'Cameron', 'Campbell', 'Carr', 'Carroll', 'Carter', 'Chambers',
  'Chapman', 'Charlton', 'Clarke', 'Clayton', 'Clements', 'Clifford', 'Cole', 'Coleman', 'Collins', 'Connor',
  'Cooper', 'Corbett', 'Crawford', 'Cross', 'Curtis', 'Dalton', 'Daniels', 'Davidson', 'Davies', 'Dawson',
  'Delaney', 'Dixon', 'Dobson', 'Doherty', 'Douglas', 'Doyle', 'Duncan', 'Dunn', 'Edwards', 'Elliott',
  'Ellis', 'Evans', 'Farrell', 'Ferguson', 'Finch', 'Fisher', 'Fleming', 'Fletcher', 'Forbes', 'Ford',
  'Foster', 'Fowler', 'Fox', 'Francis', 'Franklin', 'Fraser', 'Freeman', 'Frost', 'Gallagher', 'Gardner',
  'Garrett', 'George', 'Gibson', 'Gilbert', 'Gill', 'Glover', 'Goddard', 'Goodwin', 'Gordon', 'Graham',
  'Grant', 'Graves', 'Gray', 'Green', 'Greenwood', 'Gregory', 'Griffin', 'Griffiths', 'Guest', 'Hall',
  'Hamilton', 'Hammond', 'Hancock', 'Hanson', 'Harding', 'Hardy', 'Hargreaves', 'Harper', 'Harris', 'Harrison',
  'Hartley', 'Harvey', 'Hawkins', 'Hayes', 'Hayward', 'Henderson', 'Henry', 'Herbert', 'Hewitt', 'Hicks',
  'Higgins', 'Hill', 'Hilton', 'Hobson', 'Hodgson', 'Holden', 'Holland', 'Holloway', 'Holmes', 'Hopkins',
  'Horton', 'Houghton', 'Howard', 'Howell', 'Hudson', 'Hughes', 'Humphrey', 'Hunt', 'Hunter', 'Hurst',
  'Ingram', 'Ireland', 'Jackson', 'Jacobs', 'James', 'Jarvis', 'Jeffries', 'Jenkins', 'Jennings', 'Johnson',
  'Johnston', 'Jones', 'Jordan', 'Joyce', 'Kaye', 'Kelly', 'Kemp', 'Kennedy', 'Kent', 'Kerr',
  'King', 'Kirby', 'Kirk', 'Knight', 'Knowles', 'Lambert', 'Lancaster', 'Lane', 'Lang', 'Lawrence',
  'Lawson', 'Leach', 'Lee', 'Lewis', 'Lindsay', 'Little', 'Lloyd', 'Logan', 'Long', 'Lowe',
];

const MONTHS: ReadonlyArray<{ key: string; label: string; days: number }> = [
  { key: 'january', label: 'January', days: 31 },
  { key: 'february', label: 'February', days: 28 },
  { key: 'march', label: 'March', days: 31 },
  { key: 'april', label: 'April', days: 30 },
  { key: 'may', label: 'May', days: 31 },
  { key: 'june', label: 'June', days: 30 },
  { key: 'july', label: 'July', days: 31 },
  { key: 'august', label: 'August', days: 31 },
  { key: 'september', label: 'September', days: 30 },
  { key: 'october', label: 'October', days: 31 },
  { key: 'november', label: 'November', days: 30 },
  { key: 'december', label: 'December', days: 31 },
];

const TEEN_TY_PAIRS: ReadonlyArray<{ teen: number; ty: number; diff: number }> = [
  { teen: 13, ty: 30, diff: 5.5 },
  { teen: 14, ty: 40, diff: 5.6 },
  { teen: 15, ty: 50, diff: 5.4 },
  { teen: 16, ty: 60, diff: 5.7 },
  { teen: 17, ty: 70, diff: 5.8 },
  { teen: 18, ty: 80, diff: 5.9 },
  { teen: 19, ty: 90, diff: 6.0 },
];

const POSTCODE_AREAS = ['SW', 'NW', 'SE', 'EC', 'BR', 'OX', 'CB', 'RG', 'LS', 'EH', 'BS', 'KT'];

interface UnitDrillProfile {
  contextLabel: string;
  currency: 'pounds' | 'dollars' | 'euros';
  currencySymbol: string;
  personRole: string;
  priceSubject: string;
  dateSubject: string;
  preferMap: boolean;
}

const UNIT_DRILL_PROFILES: Record<string, UnitDrillProfile> = {
  'unit-1': { contextLabel: 'Rail Pass Desk', currency: 'pounds', currencySymbol: '£', personRole: 'Student', priceSubject: 'monthly travel pass', dateSubject: 'pass activation', preferMap: false },
  'unit-2': { contextLabel: 'Seminar Office', currency: 'pounds', currencySymbol: '£', personRole: 'Candidate', priceSubject: 'lab booklet fee', dateSubject: 'seminar reschedule', preferMap: false },
  'unit-3': { contextLabel: 'Co-Working Desk', currency: 'dollars', currencySymbol: '$', personRole: 'Member', priceSubject: 'quiet-zone pass', dateSubject: 'membership start', preferMap: false },
  'unit-4': { contextLabel: 'Campus IT Desk', currency: 'pounds', currencySymbol: '£', personRole: 'User', priceSubject: 'annual software license', dateSubject: 'offline rollout', preferMap: false },
  'unit-5': { contextLabel: 'City Parks Survey', currency: 'euros', currencySymbol: '€', personRole: 'Volunteer', priceSubject: 'tree sapling grant', dateSubject: 'planting day', preferMap: false },
  'unit-6': { contextLabel: 'Sleep Study Lab', currency: 'dollars', currencySymbol: '$', personRole: 'Participant', priceSubject: 'study stipend', dateSubject: 'follow-up check', preferMap: false },
  'unit-7': { contextLabel: 'Harbour Park Map', currency: 'pounds', currencySymbol: '£', personRole: 'Visitor', priceSubject: 'park cycle hire', dateSubject: 'guided walk', preferMap: true },
  'unit-8': { contextLabel: 'Water Testing Lab', currency: 'pounds', currencySymbol: '£', personRole: 'Technician', priceSubject: 'sample kit fee', dateSubject: 'lab collection', preferMap: false },
  'unit-9': { contextLabel: 'Film Archive Desk', currency: 'euros', currencySymbol: '€', personRole: 'Curator', priceSubject: 'screening ticket', dateSubject: 'archive premiere', preferMap: false },
  'unit-10': { contextLabel: 'Port Freight Desk', currency: 'dollars', currencySymbol: '$', personRole: 'Dispatcher', priceSubject: 'dock handling fee', dateSubject: 'shipment release', preferMap: false },
  'unit-11': { contextLabel: 'Heritage Tour Desk', currency: 'dollars', currencySymbol: '$', personRole: 'Guest', priceSubject: 'walking tour ticket', dateSubject: 'confirmed tour', preferMap: false },
  'unit-12': { contextLabel: 'Civic Council Desk', currency: 'pounds', currencySymbol: '£', personRole: 'Mentor', priceSubject: 'workshop deposit', dateSubject: 'orientation session', preferMap: false },
};

const DEFAULT_PROFILE: UnitDrillProfile = UNIT_DRILL_PROFILES['unit-1'];

function getUnitProfile(unitId: string): UnitDrillProfile {
  return UNIT_DRILL_PROFILES[unitId] || DEFAULT_PROFILE;
}

/** Deterministic string -> 32-bit unsigned FNV-1a hash. */
export function hashSeedString(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Seeded deterministic PRNG (Mulberry32). Returns floats in [0, 1). */
export function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seeded Fisher-Yates shuffle (does not mutate input). */
export function seededShuffle<T>(items: readonly T[], rng: () => number): T[] {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function pick<T>(items: readonly T[], rng: () => number): T {
  return items[Math.floor(rng() * items.length)];
}

function ordinalSuffix(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`;
  switch (day % 10) {
    case 1: return `${day}st`;
    case 2: return `${day}nd`;
    case 3: return `${day}rd`;
    default: return `${day}th`;
  }
}

function dayToSpriteShards(day: number): string[] {
  if (day >= 1 && day <= 19) return [`${day}${ordinalSuffix(day).slice(-2)}`];
  if (day === 20) return ['20th'];
  if (day === 30) return ['30th'];
  if (day > 20 && day < 30) return ['20', `${day - 20}${ordinalSuffix(day - 20).slice(-2)}`];
  if (day === 31) return ['30', '1st'];
  return ['15th'];
}

export function readListeningAbility(meta?: Record<string, unknown>): ListeningAbilityState {
  const raw = meta?.listeningAbility;
  if (!raw || typeof raw !== 'object') return { ...INITIAL_LISTENING_ABILITY };
  const obj = raw as Record<string, unknown>;
  const thetaRaw = Number(obj.theta);
  const theta = Number.isFinite(thetaRaw)
    ? Math.min(9.0, Math.max(4.0, Math.round(thetaRaw * 100) / 100))
    : 5.5;
  const freshAttempts = Math.max(0, Math.floor(Number(obj.freshAttempts || 0)));
  const updatedAt = Math.max(0, Math.floor(Number(obj.updatedAt || 0)));
  return { theta, freshAttempts, updatedAt };
}

/**
 * IRT-lite probability of answering correctly given listener ability theta_L,
 * item difficulty b_q, and acoustic stress offset delta_ac.
 */
export function predictCorrectProb(
  theta: number,
  difficultyB: number,
  acousticStress = 0,
  discrimination = 1.0
): number {
  const z = discrimination * (theta - difficultyB - acousticStress);
  return 1 / (1 + Math.exp(-z));
}

export function getAcousticStressOffset(channel: AcousticChannelMode, snrDb: number): number {
  let stress = 0;
  if (channel === 'phone') stress += 0.25;
  if (channel === 'hall') stress += 0.35;
  if (snrDb <= 12) stress += 0.35;
  else if (snrDb <= 17) stress += 0.15;
  return stress;
}

/**
 * Computes calm, adaptive DSP parameters from theta_L and optional user override.
 * Note: playbackRate stays strictly inside [0.96, 1.05] to prevent pitch shift;
 * real listening pace pressure comes from gapScale!
 */
export function selectAcousticProfile(
  theta: number,
  override: AcousticOverride = 'auto'
): AdaptiveAcousticProfile {
  let base: AdaptiveAcousticProfile;
  if (theta < 5.8) {
    base = {
      channel: 'studio',
      noisePreset: 'clean',
      snrDb: 24,
      playbackRate: 0.98,
      gapScale: 1.22,
      label: 'Studio • Quiet',
    };
  } else if (theta <= 6.8) {
    base = {
      channel: 'phone',
      noisePreset: 'cafe',
      snrDb: 15,
      playbackRate: 1.0,
      gapScale: 1.0,
      label: 'Phone • Cafe',
    };
  } else {
    base = {
      channel: theta >= 7.5 ? 'hall' : 'phone',
      noisePreset: 'station',
      snrDb: 10,
      playbackRate: 1.04,
      gapScale: 0.78,
      label: theta >= 7.5 ? 'Hall • Station' : 'Phone • Station',
    };
  }

  if (override !== 'auto') {
    return {
      ...base,
      channel: override,
      label: `${override[0].toUpperCase()}${override.slice(1)} • ${
        base.noisePreset === 'clean' ? 'Quiet' : base.noisePreset === 'cafe' ? 'Cafe' : 'Station'
      }`,
    };
  }
  return base;
}

/**
 * Updates listener theta_L using Elo/IRT logistic step with memory attenuation.
 * Repeated items (`seenCount > 0`) are attenuated by alpha = 1 / (1 + seenCount)
 * and never increment `freshAttempts` (so Band calibration stays honest).
 */
export function updateListeningAbility(
  prev: ListeningAbilityState,
  opts: {
    difficultyB: number;
    acousticStress: number;
    isCorrectFirstTry: boolean;
    seenCount: number;
    isProceduralFresh: boolean;
    nowMs?: number;
  }
): ListeningAbilityState {
  const nowMs = opts.nowMs ?? Date.now();
  // Do not inflate theta_L from re-answering memorized static items
  if (!opts.isProceduralFresh && opts.seenCount > 0) {
    return prev;
  }
  const alpha = 1 / (1 + Math.max(0, opts.seenCount));
  const K = 0.20 * alpha;
  const expected = predictCorrectProb(prev.theta, opts.difficultyB, opts.acousticStress);
  const actual = opts.isCorrectFirstTry ? 1 : 0;
  const nextTheta = Math.min(9.0, Math.max(4.0, prev.theta + K * (actual - expected)));
  return {
    theta: Math.round(nextTheta * 100) / 100,
    freshAttempts: prev.freshAttempts + (opts.seenCount === 0 ? 1 : 0),
    updatedAt: nowMs,
  };
}

export function roundHalfBand(val: number): number {
  return Math.round(val * 2) / 2;
}

export function getCalibratedListeningBand(ability: ListeningAbilityState): number | null {
  if (ability.freshAttempts < FRESH_ATTEMPTS_FOR_BAND_GATE) return null;
  return Math.min(9.0, Math.max(4.0, roundHalfBand(ability.theta)));
}

export function readLruMap(meta: Record<string, unknown> | undefined, key: string): Record<string, number> {
  const raw = meta?.[key];
  const out: Record<string, number> = {};
  if (Array.isArray(raw)) {
    raw.forEach((v, idx) => {
      if (typeof v === 'string' && v) out[v] = idx + 1;
    });
  } else if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (k && Number.isFinite(Number(v))) out[k] = Number(v);
    }
  }
  return out;
}

export function recordLruInMeta(
  meta: Record<string, unknown> | undefined,
  seenItemKey: string,
  surnameKey?: string,
  nowMs = Date.now()
): Record<string, unknown> {
  const base = meta && typeof meta === 'object' ? { ...meta } : {};

  const trim = (map: Record<string, number>, limit: number): Record<string, number> => {
    const entries = Object.entries(map)
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit);
    const res: Record<string, number> = {};
    for (const [k, ts] of entries) res[k] = Math.floor(ts);
    return res;
  };

  const nextItems = readLruMap(base, 'seenItems');
  nextItems[seenItemKey] = nowMs;
  base.seenItems = trim(nextItems, SEEN_ITEMS_LIMIT);

  if (surnameKey) {
    const nextSurnames = readLruMap(base, 'seenSurnames');
    nextSurnames[surnameKey] = nowMs;
    base.seenSurnames = trim(nextSurnames, SEEN_SURNAMES_LIMIT);
  }
  return base;
}

function buildSpellingDrill(
  unitId: string,
  profile: UnitDrillProfile,
  idx: number,
  rng: () => number,
  seenSurnames: Record<string, number>
): ProceduralDrillQuestion {
  const unseen = SURNAME_POOL.filter((s) => !seenSurnames[s.toLowerCase()]);
  const pool = unseen.length > 0 ? unseen : SURNAME_POOL;
  const surname = pick(pool, rng);
  const letters = surname.toLowerCase().split('');
  const tokens: SpriteToken[] = [
    { shard: 'booking_ref', pauseAfterMs: 120 },
    ...letters.map((ch, i) => ({
      shard: ch,
      pauseAfterMs: i === letters.length - 1 ? 160 : i === Math.floor(letters.length / 2) - 1 ? 260 : 88,
    })),
  ];
  const difficultyB = surname.length >= 9 ? 6.4 : surname.length >= 7 ? 5.8 : 5.2;

  return {
    id: `proc-spell-${unitId}-${idx}-${surname.toLowerCase()}`,
    family: 'spelling_surname',
    unitId,
    trapType: 'spelling',
    focusCue: 'Spelled surname',
    prompt: `${profile.contextLabel}: Type the ${profile.personRole.toLowerCase()} surname spelled aloud.`,
    inputKind: 'gap_fill',
    gradeKind: 'text',
    correctAnswer: surname,
    acceptedAnswers: [surname.toLowerCase()],
    wordLimit: 'ONE WORD ONLY',
    placeholder: 'Type the exact surname...',
    hint: 'Catch each letter group — double letters or silent endings matter.',
    explanation: `Spelled letter by letter: ${surname.toUpperCase().split('').join('-')}.`,
    difficultyB,
    tokens,
    surnameKey: surname.toLowerCase(),
    lruKey: `spell:${surname.toLowerCase()}`,
  };
}

function buildTeenTyPriceDrill(
  unitId: string,
  profile: UnitDrillProfile,
  idx: number,
  rng: () => number
): ProceduralDrillQuestion {
  const pair = pick(TEEN_TY_PAIRS, rng);
  const confirmTy = rng() >= 0.5;
  const decoyNum = confirmTy ? pair.teen : pair.ty;
  const trueNum = confirmTy ? pair.ty : pair.teen;
  const sym = profile.currencySymbol;

  const candidates = [
    trueNum,
    decoyNum,
    confirmTy ? pair.ty + 10 : pair.teen + 2,
    trueNum + (rng() >= 0.5 ? 10 : -10),
    trueNum + 5,
    trueNum + 8,
  ].filter((n) => n > 0);
  const rawOptions = Array.from(new Set(candidates)).map((n) => `${sym}${n}`);
  let filler = trueNum + 4;
  while (rawOptions.length < 4) {
    const candidate = `${sym}${filler}`;
    if (!rawOptions.includes(candidate)) rawOptions.push(candidate);
    filler += 3;
  }
  const options = seededShuffle(rawOptions.slice(0, 4), rng);

  const tokens: SpriteToken[] = [
    { shard: 'the_price_is', pauseAfterMs: 65 },
    { shard: String(decoyNum), pauseAfterMs: 45 },
    { shard: profile.currency, pauseAfterMs: 360 },
    { shard: 'actually', pauseAfterMs: 110 },
    { shard: 'sorry', pauseAfterMs: 95 },
    { shard: 'i_meant', pauseAfterMs: 75 },
    { shard: String(trueNum), pauseAfterMs: 45 },
    { shard: profile.currency, pauseAfterMs: 180 },
  ];

  return {
    id: `proc-price-${unitId}-${idx}-${decoyNum}-${trueNum}`,
    family: 'teen_ty_price',
    unitId,
    trapType: 'price_number',
    focusCue: `${pair.teen} vs ${pair.ty}`,
    prompt: `${profile.contextLabel}: What is the confirmed ${profile.priceSubject} price?`,
    inputKind: 'mcq',
    gradeKind: 'price',
    options,
    correctAnswer: `${sym}${trueNum}`,
    decoyValue: `${sym}${decoyNum}`,
    hint: 'Wait for "actually, sorry, I meant" before locking in your answer.',
    explanation: `Decoy ${sym}${decoyNum} was corrected to ${sym}${trueNum} ${profile.currency}.`,
    difficultyB: pair.diff + (confirmTy ? 0.1 : 0.25),
    tokens,
    lruKey: `price:${unitId}:${decoyNum}:${trueNum}`,
  };
}

function buildPhoneOrPostcodeDrill(
  unitId: string,
  profile: UnitDrillProfile,
  idx: number,
  rng: () => number
): ProceduralDrillQuestion {
  const modeRoll = rng();

  if (modeRoll < 0.34) {
    // 1) UK Postcode (alphanumeric outward + inward)
    const area = pick(POSTCODE_AREAS, rng);
    const d1 = String(1 + Math.floor(rng() * 8));
    const d2 = String(Math.floor(rng() * 10));
    const d3 = String(1 + Math.floor(rng() * 9));
    const alpha = 'ABDEFGHJLNPRSTUWXYZ';
    const c1 = alpha[Math.floor(rng() * alpha.length)];
    const c2 = alpha[Math.floor(rng() * alpha.length)];
    const answer = `${area}${d1}${d2} ${d3}${c1}${c2}`;
    const tokens: SpriteToken[] = [
      { shard: 'postcode', pauseAfterMs: 120 },
      { shard: area[0].toLowerCase(), pauseAfterMs: 75 },
      { shard: area[1].toLowerCase(), pauseAfterMs: 75 },
      { shard: d1, pauseAfterMs: 75 },
      { shard: d2, pauseAfterMs: 290 },
      { shard: d3, pauseAfterMs: 75 },
      { shard: c1.toLowerCase(), pauseAfterMs: 75 },
      { shard: c2.toLowerCase(), pauseAfterMs: 180 },
    ];
    return {
      id: `proc-post-${unitId}-${idx}-${area}${d1}${d2}${d3}${c1}${c2}`,
      family: 'phone_postcode',
      unitId,
      trapType: 'spelling',
      focusCue: 'Postcode format',
      prompt: `${profile.contextLabel}: Type the exact postcode dictated.`,
      inputKind: 'gap_fill',
      gradeKind: 'postcode',
      correctAnswer: answer,
      acceptedAnswers: [answer.replace(/\s+/g, '')],
      wordLimit: 'CODE',
      placeholder: 'e.g. SW14 8BT',
      hint: 'Listen in two groups: outward code, brief pause, inward code.',
      explanation: `Confirmed postcode: ${answer}.`,
      difficultyB: 6.2,
      tokens,
      lruKey: `post:${answer.replace(/\s+/g, '')}`,
    };
  }

  if (modeRoll < 0.67) {
    // 2) Alphanumeric Booking Reference (6 chars: e.g. M7K 2P9)
    const letters = 'ABCDEFGHJKLMNPRSTUVWXYZ';
    const l1 = letters[Math.floor(rng() * letters.length)];
    const n1 = String(1 + Math.floor(rng() * 9));
    const l2 = letters[Math.floor(rng() * letters.length)];
    const n2 = String(1 + Math.floor(rng() * 9));
    const l3 = letters[Math.floor(rng() * letters.length)];
    const n3 = String(Math.floor(rng() * 10));
    const code = `${l1}${n1}${l2} ${n2}${l3}${n3}`;
    const tokens: SpriteToken[] = [
      { shard: 'booking_ref', pauseAfterMs: 120 },
      { shard: l1.toLowerCase(), pauseAfterMs: 75 },
      { shard: n1, pauseAfterMs: 75 },
      { shard: l2.toLowerCase(), pauseAfterMs: 280 },
      { shard: n2, pauseAfterMs: 75 },
      { shard: l3.toLowerCase(), pauseAfterMs: 75 },
      { shard: n3 === '0' && rng() >= 0.4 ? 'oh' : n3, pauseAfterMs: 180 },
    ];
    return {
      id: `proc-ref-${unitId}-${idx}-${l1}${n1}${l2}${n2}${l3}${n3}`,
      family: 'phone_postcode',
      unitId,
      trapType: 'spelling',
      focusCue: 'Booking ref',
      prompt: `${profile.contextLabel}: Enter the alphanumeric booking reference.`,
      inputKind: 'gap_fill',
      gradeKind: 'code',
      correctAnswer: code,
      acceptedAnswers: [code.replace(/\s+/g, '')],
      wordLimit: 'CODE',
      placeholder: 'e.g. M7K 2P9',
      hint: 'Mix of letters and digits in two groups of three.',
      explanation: `Confirmed booking reference: ${code}.`,
      difficultyB: 6.3,
      tokens,
      lruKey: `ref:${code.replace(/\s+/g, '')}`,
    };
  }

  // 3) Realistic UK Mobile Phone Number: 07 + 9 digits = 11 digits
  // (No misleading "booking reference" carrier prefix!)
  const tokens: SpriteToken[] = [
    { shard: '0', pauseAfterMs: 75 },
    { shard: '7', pauseAfterMs: 75 },
  ];
  const tail: string[] = [];
  const useDouble = rng() >= 0.3;
  const dupPos = useDouble ? Math.floor(rng() * 8) : -1;
  let i = 0;
  while (i < 9) {
    if (i === dupPos) {
      const d = String(1 + Math.floor(rng() * 9));
      tail.push(d, d);
      const pauseAfter = i + 2 === 3 || i + 2 === 6 ? 260 : 78;
      tokens.push({ shard: 'double', pauseAfterMs: 55 }, { shard: d, pauseAfterMs: pauseAfter });
      i += 2;
    } else {
      const d = String(Math.floor(rng() * 10));
      tail.push(d);
      const shard = d === '0' && rng() >= 0.35 ? 'oh' : d;
      const pauseAfter = i === 2 || i === 5 ? 260 : 78;
      tokens.push({ shard, pauseAfterMs: pauseAfter });
      i += 1;
    }
  }
  const full = '07' + tail.join('');
  const formatted = `${full.slice(0, 5)} ${full.slice(5, 8)} ${full.slice(8)}`;
  return {
    id: `proc-phone-${unitId}-${idx}-${full}`,
    family: 'phone_postcode',
    unitId,
    trapType: 'price_number',
    focusCue: 'UK phone number',
    prompt: `${profile.contextLabel}: Enter the 11-digit UK phone number dictated.`,
    inputKind: 'gap_fill',
    gradeKind: 'phone',
    correctAnswer: formatted,
    acceptedAnswers: [full],
    wordLimit: 'DIGITS ONLY',
    placeholder: 'e.g. 07449 201 835',
    hint: 'Listen in three groups — watch for "double" and "oh" (zero).',
    explanation: `Confirmed phone number: ${formatted}.`,
    difficultyB: useDouble ? 6.2 : 5.8,
    tokens,
    lruKey: `phone:${full}`,
  };
}

function buildRevisedDateDrill(
  unitId: string,
  profile: UnitDrillProfile,
  idx: number,
  rng: () => number
): ProceduralDrillQuestion {
  const month = pick(MONTHS, rng);
  const altMonth = pick(MONTHS.filter((m) => m.key !== month.key), rng);
  const candidateDays = [2, 3, 5, 8, 12, 13, 14, 15, 16, 17, 18, 19, 20, 22, 25, 30].filter(
    (d) => d <= month.days
  );
  const decoyDay = pick(candidateDays, rng);
  const otherDays = candidateDays.filter((d) => d !== decoyDay);
  const trueDay = pick(otherDays, rng);

  const correctLabel = `${month.label} ${ordinalSuffix(trueDay)}`;
  const decoyLabel = `${month.label} ${ordinalSuffix(decoyDay)}`;
  const wrongMonthLabel = `${altMonth.label} ${ordinalSuffix(trueDay)}`;
  const nearbyDay = trueDay + 1 <= month.days && trueDay + 1 !== decoyDay ? trueDay + 1 : Math.max(1, trueDay - 1);
  const nearbyLabel = `${month.label} ${ordinalSuffix(nearbyDay)}`;

  const optsSet = new Set([correctLabel, decoyLabel, wrongMonthLabel, nearbyLabel]);
  let bump = 4;
  while (optsSet.size < 4) {
    const d = Math.min(month.days, Math.max(1, ((trueDay + bump) % month.days) + 1));
    optsSet.add(`${month.label} ${ordinalSuffix(d)}`);
    bump += 3;
  }
  const options = seededShuffle(Array.from(optsSet).slice(0, 4), rng);

  const tokens: SpriteToken[] = [
    { shard: 'on_the', pauseAfterMs: 45 },
    ...dayToSpriteShards(decoyDay).map((s) => ({ shard: s, pauseAfterMs: 40 })),
    { shard: 'of', pauseAfterMs: 40 },
    { shard: month.key, pauseAfterMs: 360 },
    { shard: 'actually', pauseAfterMs: 110 },
    { shard: 'sorry', pauseAfterMs: 95 },
    { shard: 'i_meant', pauseAfterMs: 45 },
    { shard: 'on_the', pauseAfterMs: 45 },
    ...dayToSpriteShards(trueDay).map((s) => ({ shard: s, pauseAfterMs: 40 })),
    { shard: 'of', pauseAfterMs: 40 },
    { shard: month.key, pauseAfterMs: 180 },
  ];

  return {
    id: `proc-date-${unitId}-${idx}-${month.key}-${decoyDay}-${trueDay}`,
    family: 'revised_date',
    unitId,
    trapType: 'self_correction',
    focusCue: 'Revised date',
    prompt: `${profile.contextLabel}: Which ${profile.dateSubject} date is finally confirmed?`,
    inputKind: 'mcq',
    gradeKind: 'date',
    options,
    correctAnswer: correctLabel,
    decoyValue: decoyLabel,
    hint: 'The first date is withdrawn — listen after the correction pivot.',
    explanation: `Replaced ${decoyLabel} with ${correctLabel}.`,
    difficultyB: trueDay >= 13 && trueDay <= 19 ? 6.1 : 5.6,
    tokens,
    lruKey: `date:${month.key}:${decoyDay}:${trueDay}`,
  };
}

const MAP_LANDMARKS = [
  'covered bike rack',
  'information kiosk',
  'new café',
  'repair workshop',
  'first-aid post',
  'botanical pavilion',
  'audio booth',
  'viewing deck',
];

const MAP_ROUTES: ReadonlyArray<{
  pin: 'A' | 'B' | 'C' | 'D';
  directTokens: SpriteToken[];
  decoyTokens: SpriteToken[];
  explanation: string;
}> = [
  {
    pin: 'A',
    directTokens: [
      { shard: 'main_gate', pauseAfterMs: 110 },
      { shard: 'head_north', pauseAfterMs: 85 },
      { shard: 'on_your_left', pauseAfterMs: 160 },
    ],
    decoyTokens: [
      { shard: 'main_gate', pauseAfterMs: 110 },
      { shard: 'head_north', pauseAfterMs: 70 },
      { shard: 'on_your_right', pauseAfterMs: 320 },
      { shard: 'actually', pauseAfterMs: 100 },
      { shard: 'sorry', pauseAfterMs: 85 },
      { shard: 'i_meant', pauseAfterMs: 70 },
      { shard: 'on_your_left', pauseAfterMs: 160 },
    ],
    explanation: 'Entering Main Gate heading north, immediately on your left is Pin A.',
  },
  {
    pin: 'B',
    directTokens: [
      { shard: 'main_gate', pauseAfterMs: 110 },
      { shard: 'head_north', pauseAfterMs: 80 },
      { shard: 'go_straight', pauseAfterMs: 80 },
      { shard: 'past_the', pauseAfterMs: 35 },
      { shard: 'stone_fountain', pauseAfterMs: 140 },
      { shard: 'turn_east', pauseAfterMs: 45 },
      { shard: 'river_path', pauseAfterMs: 120 },
      { shard: 'far_east_corner', pauseAfterMs: 160 },
    ],
    decoyTokens: [
      { shard: 'northwest_lawn', pauseAfterMs: 320 },
      { shard: 'actually', pauseAfterMs: 100 },
      { shard: 'sorry', pauseAfterMs: 85 },
      { shard: 'i_meant', pauseAfterMs: 70 },
      { shard: 'past_the', pauseAfterMs: 35 },
      { shard: 'stone_fountain', pauseAfterMs: 120 },
      { shard: 'turn_east', pauseAfterMs: 45 },
      { shard: 'river_path', pauseAfterMs: 120 },
      { shard: 'far_east_corner', pauseAfterMs: 160 },
    ],
    explanation: 'Past the Stone Fountain, east along the River Path to the far eastern corner is Pin B.',
  },
  {
    pin: 'C',
    directTokens: [
      { shard: 'main_gate', pauseAfterMs: 110 },
      { shard: 'head_north', pauseAfterMs: 85 },
      { shard: 'behind_the', pauseAfterMs: 35 },
      { shard: 'ticket_office', pauseAfterMs: 120 },
      { shard: 'car_park', pauseAfterMs: 160 },
    ],
    decoyTokens: [
      { shard: 'on_your_left', pauseAfterMs: 320 },
      { shard: 'actually', pauseAfterMs: 100 },
      { shard: 'sorry', pauseAfterMs: 85 },
      { shard: 'i_meant', pauseAfterMs: 70 },
      { shard: 'behind_the', pauseAfterMs: 35 },
      { shard: 'ticket_office', pauseAfterMs: 120 },
      { shard: 'car_park', pauseAfterMs: 160 },
    ],
    explanation: 'Directly behind the Ticket Office near the Southern Car Park is Pin C.',
  },
  {
    pin: 'D',
    directTokens: [
      { shard: 'main_gate', pauseAfterMs: 110 },
      { shard: 'head_north', pauseAfterMs: 80 },
      { shard: 'go_straight', pauseAfterMs: 80 },
      { shard: 'past_the', pauseAfterMs: 35 },
      { shard: 'stone_fountain', pauseAfterMs: 140 },
      { shard: 'turn_west', pauseAfterMs: 45 },
      { shard: 'northwest_lawn', pauseAfterMs: 160 },
    ],
    decoyTokens: [
      { shard: 'turn_east', pauseAfterMs: 45 },
      { shard: 'river_path', pauseAfterMs: 320 },
      { shard: 'actually', pauseAfterMs: 100 },
      { shard: 'sorry', pauseAfterMs: 85 },
      { shard: 'i_meant', pauseAfterMs: 70 },
      { shard: 'turn_west', pauseAfterMs: 45 },
      { shard: 'northwest_lawn', pauseAfterMs: 160 },
    ],
    explanation: 'Past the Stone Fountain turning west onto the northwest lawn leads to Pin D.',
  },
];

function buildMapDirectionDrill(
  unitId: string,
  idx: number,
  rng: () => number
): ProceduralDrillQuestion {
  const route = pick(MAP_ROUTES, rng);
  const landmark = pick(MAP_LANDMARKS, rng);
  const useDecoy = rng() >= 0.45;
  return {
    id: `proc-map-${unitId}-${idx}-${route.pin}-${useDecoy ? 'd' : 's'}`,
    family: 'map_direction',
    unitId,
    trapType: 'map_direction',
    focusCue: useDecoy ? 'Revised route' : 'Tap map pin',
    prompt: `Harbour Park Map: Tap the pin matching the location of the ${landmark}.`,
    inputKind: 'map_pin',
    gradeKind: 'map_pin',
    options: ['A', 'B', 'C', 'D'],
    correctAnswer: route.pin,
    hint: 'Trace from Main Gate heading north — listen for left/right and east/west.',
    explanation: route.explanation,
    difficultyB: useDecoy ? 6.6 : 5.7,
    tokens: useDecoy ? route.decoyTokens : route.directTokens,
    lruKey: `map:${route.pin}:${useDecoy ? 'd' : 's'}:${landmark}`,
  };
}

export function generateInfiniteSprint(opts: {
  telegramId: string;
  unitId: string;
  sessionIndex: number;
  count?: number;
  meta?: Record<string, unknown>;
}): ProceduralDrillQuestion[] {
  const count = opts.count ?? 5;
  const seed = hashSeedString(`${opts.telegramId || 'anon'}:${opts.unitId}:${opts.sessionIndex}`);
  const rng = createMulberry32(seed);
  const profile = getUnitProfile(opts.unitId);
  const seenSurnames = readLruMap(opts.meta, 'seenSurnames');

  const sequence: DrillFamily[] = profile.preferMap
    ? ['map_direction', 'teen_ty_price', 'map_direction', 'revised_date', 'spelling_surname']
    : ['teen_ty_price', 'spelling_surname', 'revised_date', 'phone_postcode', 'map_direction'];

  const families = seededShuffle(sequence, rng).slice(0, count);
  const localSeenSurnames: Record<string, number> = { ...seenSurnames };

  return families.map((family, idx) => {
    switch (family) {
      case 'spelling_surname': {
        const q = buildSpellingDrill(opts.unitId, profile, idx, rng, localSeenSurnames);
        if (q.surnameKey) localSeenSurnames[q.surnameKey] = Date.now();
        return q;
      }
      case 'teen_ty_price':
        return buildTeenTyPriceDrill(opts.unitId, profile, idx, rng);
      case 'phone_postcode':
        return buildPhoneOrPostcodeDrill(opts.unitId, profile, idx, rng);
      case 'revised_date':
        return buildRevisedDateDrill(opts.unitId, profile, idx, rng);
      case 'map_direction':
        return buildMapDirectionDrill(opts.unitId, idx, rng);
    }
  });
}
