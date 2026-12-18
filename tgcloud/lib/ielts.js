// Shared Library module for Telegram Serverless Handlers, Endpoints, and Tasks

export const COHESIVE_DEVICES = [
  'however', 'furthermore', 'moreover', 'consequently', 'therefore',
  'on the other hand', 'in addition', 'nevertheless', 'although', 'despite',
  'as a result', 'for instance', 'in contrast', 'meanwhile', 'primarily',
  'undoubtedly', 'significantly', 'whereas', 'thus',
];

export const ACADEMIC_LEXIS = [
  'infrastructure', 'commute', 'congestion', 'sustainable', 'mitigate',
  'ubiquitous', 'efficient', 'implement', 'allocate', 'incentive',
  'urbanization', 'emissions', 'transition', 'accessibility', 'reliable',
  'predominantly', 'substantial', 'fundamental', 'empirical', 'innovation',
  'viability', 'disparity', 'enhance', 'prioritize', 'comprehensive',
  'affordable', 'convenient', 'environmentally', 'initiative', 'transform',
  'alleviate', 'deteriorate', 'proliferate', 'constraint', 'inevitable',
];

export function roundBand(value) {
  return Math.round(value * 2) / 2;
}

export function evaluateSpeakingRuleBased({ transcript = '', durationSec = 30, silentSec = 4 }) {
  const lower = transcript.toLowerCase();
  const clean = lower.replace(/[^a-z0-9'\s-]/g, ' ').trim();
  const words = clean ? clean.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const wpm = Math.round((wordCount / Math.max(1, durationSec)) * 60);
  const pauseRatio = Math.min(100, Math.round((silentSec / Math.max(1, durationSec)) * 100));

  const cohesiveHits = COHESIVE_DEVICES.filter((c) => new RegExp(`\\b${c}\\b`, 'i').test(clean));
  const lexisHits = ACADEMIC_LEXIS.filter((w) => new RegExp(`\\b${w}\\b`, 'i').test(clean));
  const uniqueRatioPercent = wordCount > 0 ? Math.round((new Set(words).size / wordCount) * 100) : 0;

  let band = 5.0;
  if (pauseRatio < 25 && wpm >= 110) band += 1.0;
  else if (wordCount >= 25) band += 0.5;
  if (cohesiveHits.length >= 1) band += 0.5;
  if (cohesiveHits.length >= 2) band += 0.5;
  if (lexisHits.length >= 1) band += 0.5;
  if (lexisHits.length >= 2) band += 0.5;
  if (uniqueRatioPercent >= 65 && wordCount >= 30) band += 0.5;

  return {
    wordCount,
    wpm,
    pauseRatio,
    uniqueRatioPercent,
    cohesiveHits,
    lexisHits,
    estimatedBand: Math.min(8.5, Math.max(4.5, roundBand(band))),
  };
}
