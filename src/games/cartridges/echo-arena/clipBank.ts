// EchoArena Initial Audio Bank — 36 Studio-Ready Shadowing Clips (6 Levels × 6 Clips)
// Pre-addressed for Cloudflare R2 (echo-clips/<id>.mp3, ~18KB AAC/MP3 per clip).
// Includes graceful client Web Speech API fallback when R2 base URL is not yet uploaded.
import type { EchoAccent, EchoClip, EchoDisplayMode, EchoMatchConfig } from './types';

export const ECHO_CLIP_BANK: EchoClip[] = [
  // ── Level 1 · Foundational Clarity (short rhythm, th, -s endings) ──
  {
    id: 'l1_us_01',
    level: 1,
    accent: 'US',
    text: 'I think this Thursday works really well for me.',
    hardWords: ['think', 'Thursday', 'really'],
    targetPhonemes: ['θ /th/', 'ð /th/', 'r'],
    refDurationSec: 3.0,
    playbackRate: 0.96,
    topic: 'Scheduling',
    r2Key: 'echo-clips/l1_us_01.mp3',
  },
  {
    id: 'l1_uk_02',
    level: 1,
    accent: 'UK',
    text: 'Please leave the three green tickets by the door.',
    hardWords: ['leave', 'three', 'tickets'],
    targetPhonemes: ['iː /ee/', 'θ /th/', '-s ending'],
    refDurationSec: 3.1,
    playbackRate: 0.96,
    topic: 'Travel',
    r2Key: 'echo-clips/l1_uk_02.mp3',
  },
  {
    id: 'l1_us_03',
    level: 1,
    accent: 'US',
    text: 'She packed her bags and caught the morning train.',
    hardWords: ['packed', 'bags', 'caught'],
    targetPhonemes: ['-ed /t/', '-s /z/', 'ɔː'],
    refDurationSec: 3.0,
    playbackRate: 0.98,
    topic: 'Daily Life',
    r2Key: 'echo-clips/l1_us_03.mp3',
  },
  {
    id: 'l1_uk_04',
    level: 1,
    accent: 'UK',
    text: 'Could I have a quick glass of cold water, please?',
    hardWords: ['glass', 'water', 'please'],
    targetPhonemes: ['ɑː', 't clarity', 'linking'],
    refDurationSec: 2.9,
    playbackRate: 0.96,
    topic: 'Dining',
    r2Key: 'echo-clips/l1_uk_04.mp3',
  },
  {
    id: 'l1_us_05',
    level: 1,
    accent: 'US',
    text: 'We watched the small ship sail past the beach.',
    hardWords: ['watched', 'ship', 'beach'],
    targetPhonemes: ['ɪ vs iː', '-ed /t/', 'tʃ'],
    refDurationSec: 3.1,
    playbackRate: 0.96,
    topic: 'Nature',
    r2Key: 'echo-clips/l1_us_05.mp3',
  },
  {
    id: 'l1_uk_06',
    level: 1,
    accent: 'UK',
    text: 'My brother always checks his emails before lunch.',
    hardWords: ['brother', 'checks', 'emails'],
    targetPhonemes: ['ð /th/', '-s endings', 'stress'],
    refDurationSec: 3.2,
    playbackRate: 0.96,
    topic: 'Work',
    r2Key: 'echo-clips/l1_uk_06.mp3',
  },

  // ── Level 2 · Everyday Connected Speech (-ed, minimal pairs, silent letters) ──
  {
    id: 'l2_us_01',
    level: 2,
    accent: 'US',
    text: 'I honestly doubt he remembered to lock the office door.',
    hardWords: ['honestly', 'doubt', 'remembered'],
    targetPhonemes: ['silent h/b', '-ed /d/', 'sentence stress'],
    refDurationSec: 3.5,
    playbackRate: 1.0,
    topic: 'Work',
    r2Key: 'echo-clips/l2_us_01.mp3',
  },
  {
    id: 'l2_uk_02',
    level: 2,
    accent: 'UK',
    text: 'We climbed the steep path to enjoy the quiet view.',
    hardWords: ['climbed', 'path', 'quiet'],
    targetPhonemes: ['silent b', 'θ /th/', 'diphthong'],
    refDurationSec: 3.4,
    playbackRate: 1.0,
    topic: 'Travel',
    r2Key: 'echo-clips/l2_uk_02.mp3',
  },
  {
    id: 'l2_us_03',
    level: 2,
    accent: 'US',
    text: 'Fresh sheep wool feels softer than cheap cotton shirts.',
    hardWords: ['sheep', 'cheap', 'cotton'],
    targetPhonemes: ['iː vs ɪ', 'ʃ vs tʃ', 'word stress'],
    refDurationSec: 3.5,
    playbackRate: 1.0,
    topic: 'Shopping',
    r2Key: 'echo-clips/l2_us_03.mp3',
  },
  {
    id: 'l2_uk_04',
    level: 2,
    accent: 'UK',
    text: 'They decided to postpone the meeting until Wednesday afternoon.',
    hardWords: ['decided', 'postpone', 'Wednesday'],
    targetPhonemes: ['-ed /ɪd/', 'silent d', 'stress'],
    refDurationSec: 3.8,
    playbackRate: 1.0,
    topic: 'Work',
    r2Key: 'echo-clips/l2_uk_04.mp3',
  },
  {
    id: 'l2_us_05',
    level: 2,
    accent: 'US',
    text: 'Right after dinner, she folded the laundry and read.',
    hardWords: ['after', 'folded', 'laundry'],
    targetPhonemes: ['r / f', '-ed /ɪd/', 'linking'],
    refDurationSec: 3.4,
    playbackRate: 1.0,
    topic: 'Daily Life',
    r2Key: 'echo-clips/l2_us_05.mp3',
  },
  {
    id: 'l2_uk_06',
    level: 2,
    accent: 'UK',
    text: 'It helps to write down three clear goals every week.',
    hardWords: ['helps', 'write', 'goals'],
    targetPhonemes: ['silent w', 'θ /th/', '-s endings'],
    refDurationSec: 3.4,
    playbackRate: 1.0,
    topic: 'Habits',
    r2Key: 'echo-clips/l2_uk_06.mp3',
  },

  // ── Level 3 · Intonation & Stress Patterns (clauses, contrast, pauses) ──
  {
    id: 'l3_us_01',
    level: 3,
    accent: 'US',
    text: 'Although the weather turned windy, everyone stayed cheerful outside.',
    hardWords: ['Although', 'weather', 'cheerful'],
    targetPhonemes: ['ð /th/', 'rising-falling tone', 'r'],
    refDurationSec: 3.9,
    playbackRate: 1.02,
    topic: 'Lifestyle',
    r2Key: 'echo-clips/l3_us_01.mp3',
  },
  {
    id: 'l3_uk_02',
    level: 3,
    accent: 'UK',
    text: 'Have you noticed how comfortable these leather shoes feel now?',
    hardWords: ['noticed', 'comfortable', 'leather'],
    targetPhonemes: ['schwa reduction', 'ð /th/', 'question rise'],
    refDurationSec: 3.8,
    playbackRate: 1.02,
    topic: 'Shopping',
    r2Key: 'echo-clips/l3_uk_02.mp3',
  },
  {
    id: 'l3_us_03',
    level: 3,
    accent: 'US',
    text: 'Actually, I prefer recording short notes rather than typing.',
    hardWords: ['Actually', 'prefer', 'rather'],
    targetPhonemes: ['word stress', 'ð /th/', 'rhythm'],
    refDurationSec: 3.9,
    playbackRate: 1.02,
    topic: 'Tech',
    r2Key: 'echo-clips/l3_us_03.mp3',
  },
  {
    id: 'l3_uk_04',
    level: 3,
    accent: 'UK',
    text: 'That narrow street leads straight to the historic library.',
    hardWords: ['narrow', 'straight', 'library'],
    targetPhonemes: ['r cluster', 'silent gh', 'stress'],
    refDurationSec: 3.7,
    playbackRate: 1.02,
    topic: 'City',
    r2Key: 'echo-clips/l3_uk_04.mp3',
  },
  {
    id: 'l3_us_05',
    level: 3,
    accent: 'US',
    text: 'The chef measured the spices carefully before adding fresh garlic.',
    hardWords: ['measured', 'spices', 'carefully'],
    targetPhonemes: ['ʒ /s/', '-ed /d/', 'stress'],
    refDurationSec: 4.1,
    playbackRate: 1.02,
    topic: 'Food',
    r2Key: 'echo-clips/l3_us_05.mp3',
  },
  {
    id: 'l3_uk_06',
    level: 3,
    accent: 'UK',
    text: 'Instead of rushing through traffic, why not walk there together?',
    hardWords: ['Instead', 'through', 'together'],
    targetPhonemes: ['θ /th/', 'ð /th/', 'intonation'],
    refDurationSec: 3.9,
    playbackRate: 1.02,
    topic: 'City',
    r2Key: 'echo-clips/l3_uk_06.mp3',
  },

  // ── Level 4 · Blind Shadowing Transition (fast natural phrasing) ──
  {
    id: 'l4_us_01',
    level: 4,
    accent: 'US',
    text: 'Speaking clearly matters much more than memorizing difficult vocabulary.',
    hardWords: ['clearly', 'memorizing', 'vocabulary'],
    targetPhonemes: ['syllable stress', 'v / b', 'rhythm'],
    refDurationSec: 4.2,
    playbackRate: 1.06,
    topic: 'Learning',
    r2Key: 'echo-clips/l4_us_01.mp3',
  },
  {
    id: 'l4_uk_02',
    level: 4,
    accent: 'UK',
    text: 'Surprisingly, the new schedule saved our team nearly three hours.',
    hardWords: ['Surprisingly', 'schedule', 'nearly'],
    targetPhonemes: ['UK /ʃedjuːl/', 'θ /th/', 'linking'],
    refDurationSec: 4.1,
    playbackRate: 1.06,
    topic: 'Work',
    r2Key: 'echo-clips/l4_uk_02.mp3',
  },
  {
    id: 'l4_us_03',
    level: 4,
    accent: 'US',
    text: 'If you practice rhythm every morning, your confidence grows quickly.',
    hardWords: ['practice', 'rhythm', 'confidence'],
    targetPhonemes: ['ð / θ', 'stress timing', 'vowels'],
    refDurationSec: 4.0,
    playbackRate: 1.06,
    topic: 'Habits',
    r2Key: 'echo-clips/l4_us_03.mp3',
  },
  {
    id: 'l4_uk_04',
    level: 4,
    accent: 'UK',
    text: 'Modern architecture blends natural sunlight with durable recycled materials.',
    hardWords: ['architecture', 'durable', 'recycled'],
    targetPhonemes: ['k / tʃ', 'stress', '-ed ending'],
    refDurationSec: 4.4,
    playbackRate: 1.05,
    topic: 'Design',
    r2Key: 'echo-clips/l4_uk_04.mp3',
  },
  {
    id: 'l4_us_05',
    level: 4,
    accent: 'US',
    text: 'We ought to verify the receipt before requesting a refund.',
    hardWords: ['ought', 'verify', 'receipt'],
    targetPhonemes: ['silent p/gh', 'v / f', 'stress'],
    refDurationSec: 3.9,
    playbackRate: 1.06,
    topic: 'Shopping',
    r2Key: 'echo-clips/l4_us_05.mp3',
  },
  {
    id: 'l4_uk_06',
    level: 4,
    accent: 'UK',
    text: 'Even brief breaks between study blocks strengthen long-term memory.',
    hardWords: ['brief', 'strengthen', 'long-term'],
    targetPhonemes: ['b / f', 'ŋθ cluster', 'rhythm'],
    refDurationSec: 4.2,
    playbackRate: 1.05,
    topic: 'Learning',
    r2Key: 'echo-clips/l4_uk_06.mp3',
  },

  // ── Level 5 · Native Flow & Contrastive Stress ──
  {
    id: 'l5_us_01',
    level: 5,
    accent: 'US',
    text: 'What impressed the audience most was her calm, deliberate pacing.',
    hardWords: ['impressed', 'audience', 'deliberate'],
    targetPhonemes: ['-ed /t/', 'schwa', 'pitch drop'],
    refDurationSec: 4.1,
    playbackRate: 1.08,
    topic: 'Speaking',
    r2Key: 'echo-clips/l5_us_01.mp3',
  },
  {
    id: 'l5_uk_02',
    level: 5,
    accent: 'UK',
    text: 'Remote collaboration thrives whenever everyone shares concise written updates.',
    hardWords: ['collaboration', 'thrives', 'concise'],
    targetPhonemes: ['θr cluster', 'v / z', 'stress'],
    refDurationSec: 4.5,
    playbackRate: 1.08,
    topic: 'Work',
    r2Key: 'echo-clips/l5_uk_02.mp3',
  },
  {
    id: 'l5_us_03',
    level: 5,
    accent: 'US',
    text: 'Consumers increasingly favor repaired devices over constantly buying new ones.',
    hardWords: ['increasingly', 'repaired', 'constantly'],
    targetPhonemes: ['stress', '-ed /d/', 'consonant clusters'],
    refDurationSec: 4.6,
    playbackRate: 1.08,
    topic: 'Society',
    r2Key: 'echo-clips/l5_us_03.mp3',
  },
  {
    id: 'l5_uk_04',
    level: 5,
    accent: 'UK',
    text: 'Throughout the entire exhibition, visitors debated technology and privacy.',
    hardWords: ['Throughout', 'exhibition', 'privacy'],
    targetPhonemes: ['θr / ð', 'silent h', 'UK vowel'],
    refDurationSec: 4.4,
    playbackRate: 1.08,
    topic: 'Tech',
    r2Key: 'echo-clips/l5_uk_04.mp3',
  },
  {
    id: 'l5_us_05',
    level: 5,
    accent: 'US',
    text: 'Rather than ignoring subtle feedback, top athletes study every detail.',
    hardWords: ['subtle', 'athletes', 'detail'],
    targetPhonemes: ['silent b', 'θ / l', 'stress'],
    refDurationSec: 4.4,
    playbackRate: 1.08,
    topic: 'Sports',
    r2Key: 'echo-clips/l5_us_05.mp3',
  },
  {
    id: 'l5_uk_06',
    level: 5,
    accent: 'UK',
    text: 'Maintaining steady curiosity turns challenging projects into genuine breakthroughs.',
    hardWords: ['curiosity', 'challenging', 'breakthroughs'],
    targetPhonemes: ['tʃ / dʒ', 'θr cluster', 'intonation'],
    refDurationSec: 4.5,
    playbackRate: 1.08,
    topic: 'Growth',
    r2Key: 'echo-clips/l5_uk_06.mp3',
  },

  // ── Level 6 · Championship Fast Native Shadowing ──
  {
    id: 'l6_us_01',
    level: 6,
    accent: 'US',
    text: 'Remarkable fluency emerges when accuracy, breath control, and rhythm align effortlessly.',
    hardWords: ['Remarkable', 'emerges', 'effortlessly'],
    targetPhonemes: ['r / l', 'stress timing', 'linking'],
    refDurationSec: 4.8,
    playbackRate: 1.12,
    topic: 'Mastery',
    r2Key: 'echo-clips/l6_us_01.mp3',
  },
  {
    id: 'l6_uk_02',
    level: 6,
    accent: 'UK',
    text: 'Without thorough preparation, even brilliant arguments can sound slightly unconvincing.',
    hardWords: ['thorough', 'brilliant', 'unconvincing'],
    targetPhonemes: ['θ / r', 'UK schwa', 'intonation'],
    refDurationSec: 4.7,
    playbackRate: 1.12,
    topic: 'Debate',
    r2Key: 'echo-clips/l6_uk_02.mp3',
  },
  {
    id: 'l6_us_03',
    level: 6,
    accent: 'US',
    text: 'Listening analytically to native intonation sharpens both comprehension and spoken clarity.',
    hardWords: ['analytically', 'intonation', 'comprehension'],
    targetPhonemes: ['secondary stress', 'θ / ð', 'fast pace'],
    refDurationSec: 4.9,
    playbackRate: 1.12,
    topic: 'Learning',
    r2Key: 'echo-clips/l6_us_03.mp3',
  },
  {
    id: 'l6_uk_04',
    level: 6,
    accent: 'UK',
    text: 'Urban planners prioritize walkable neighborhoods that strengthen everyday community resilience.',
    hardWords: ['prioritize', 'neighborhoods', 'resilience'],
    targetPhonemes: ['stress shift', 'z / s', 'linking'],
    refDurationSec: 4.8,
    playbackRate: 1.12,
    topic: 'Society',
    r2Key: 'echo-clips/l6_uk_04.mp3',
  },
  {
    id: 'l6_us_05',
    level: 6,
    accent: 'US',
    text: 'Every hesitation fades faster once you trust your ear and keep moving.',
    hardWords: ['hesitation', 'fades', 'moving'],
    targetPhonemes: ['z / s', 'rhythm flow', 'pitch'],
    refDurationSec: 4.2,
    playbackRate: 1.14,
    topic: 'Mastery',
    r2Key: 'echo-clips/l6_us_05.mp3',
  },
  {
    id: 'l6_uk_06',
    level: 6,
    accent: 'UK',
    text: 'Consistent daily shadowing transforms hesitant speakers into articulate, confident storytellers.',
    hardWords: ['Consistent', 'articulate', 'storytellers'],
    targetPhonemes: ['cluster clarity', 'stress', 'pace'],
    refDurationSec: 4.9,
    playbackRate: 1.12,
    topic: 'Speaking',
    r2Key: 'echo-clips/l6_uk_06.mp3',
  },
];

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministically picks 1..6 progressive clips (level 1 -> level 6) from the 36-clip bank
 * using the room seed so all 4 players ALWAYS hear the exact same sequence.
 */
export function pickRoundClips(
  seed: number,
  totalRounds: number,
  accentFilter: EchoMatchConfig['accentFilter'] = 'mixed'
): EchoClip[] {
  const count = Math.max(1, Math.min(6, Math.round(totalRounds || 4)));
  const rng = mulberry32(seed || 1337);
  const picked: EchoClip[] = [];

  for (let i = 0; i < count; i += 1) {
    const targetLevel = Math.min(6, Math.max(1, Math.round(1 + (i * 5) / Math.max(1, count - 1)))) as
      | 1
      | 2
      | 3
      | 4
      | 5
      | 6;
    let candidates = ECHO_CLIP_BANK.filter((c) => c.level === targetLevel);
    if (accentFilter === 'US' || accentFilter === 'UK') {
      const filtered = candidates.filter((c) => c.accent === accentFilter);
      if (filtered.length > 0) candidates = filtered;
    }
    const idx = Math.floor(rng() * candidates.length) % candidates.length;
    picked.push(candidates[idx]);
  }
  return picked;
}

/**
 * Determines whether a round runs in Blind Audio mode (no text shown during LISTEN/SPEAK).
 * Progressive mode: R1–R3 scripted with hard-word highlights, R4–R6 blind shadowing.
 */
export function isRoundBlind(
  roundIndex: number,
  displayMode: EchoDisplayMode = 'progressive'
): boolean {
  if (displayMode === 'scripted') return false;
  if (displayMode === 'blind') return true;
  return roundIndex >= 4;
}

export function normalizeEchoMatchConfig(raw: Record<string, unknown> = {}): EchoMatchConfig {
  const r = Math.round(Number(raw.totalRounds || 4));
  const totalRounds = (Math.max(1, Math.min(6, Number.isFinite(r) ? r : 4)) as EchoMatchConfig['totalRounds']);
  const dm = raw.displayMode;
  const displayMode: EchoDisplayMode =
    dm === 'scripted' || dm === 'blind' ? dm : 'progressive';
  const af = raw.accentFilter;
  const accentFilter: 'mixed' | EchoAccent =
    af === 'US' || af === 'UK' ? af : 'mixed';
  const r2BaseUrl =
    typeof raw.r2BaseUrl === 'string' && raw.r2BaseUrl.trim()
      ? raw.r2BaseUrl.trim().replace(/\/+$/, '')
      : undefined;
  return { totalRounds, displayMode, accentFilter, r2BaseUrl };
}
