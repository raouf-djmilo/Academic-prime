// Shared Library module for Telegram Serverless Handlers, Endpoints, and Tasks

export const COHESIVE_DEVICES = [
  'however', 'furthermore', 'moreover', 'consequently', 'therefore',
  'on the other hand', 'in addition', 'nevertheless', 'although', 'despite',
];

export const ACADEMIC_LEXIS = [
  'infrastructure', 'commute', 'congestion', 'sustainable', 'mitigate',
  'ubiquitous', 'efficient', 'implement', 'incentive', 'urbanization', 'empirical',
];

export function roundBand(value) {
  return Math.round(value * 2) / 2;
}

export function evaluateSpeakingRuleBased({ transcript = '', durationSec = 30, silentSec = 4 }) {
  const words = transcript.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const wpm = Math.round((words.length / Math.max(1, durationSec)) * 60);
  const pauseRatio = Math.min(100, Math.round((silentSec / Math.max(1, durationSec)) * 100));

  const cohesiveHits = COHESIVE_DEVICES.filter((c) => transcript.toLowerCase().includes(c));
  const lexisHits = ACADEMIC_LEXIS.filter((w) => transcript.toLowerCase().includes(w));

  let band = 5.0;
  if (pauseRatio < 25 && wpm >= 110) band += 1.0;
  if (cohesiveHits.length >= 2) band += 0.5;
  if (lexisHits.length >= 2) band += 1.0;

  return {
    wpm,
    pauseRatio,
    cohesiveHits,
    lexisHits,
    estimatedBand: Math.min(8.5, Math.max(4.5, roundBand(band))),
  };
}
