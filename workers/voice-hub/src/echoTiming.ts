// Pure zero-dependency EchoArena pacing helpers (safe to import in Node tests and Cloudflare Workers).

export type EchoTimingDifficulty = 'normal' | 'pro';

export const LISTEN_BREATH_GAP_MS = 1200;

export function computeFocusCountdownMs(difficulty: EchoTimingDifficulty): number {
  return difficulty === 'pro' ? 3000 : 5000;
}

export function computeListenMsFromDuration(
  durSec: number,
  difficulty: EchoTimingDifficulty
): number {
  const safeDur = Number.isFinite(durSec) && durSec > 0 ? durSec : 3.2;
  // Focus countdown (5s Normal / 3s Pro) + 1x natural clip playback + 1.2s breathing pause before SPEAK
  return computeFocusCountdownMs(difficulty) + Math.max(2000, Math.round(safeDur * 1000)) + LISTEN_BREATH_GAP_MS;
}

export function computeSpeakMsFromDuration(
  durSec: number,
  difficulty: EchoTimingDifficulty = 'normal'
): number {
  const safeDur = Number.isFinite(durSec) && durSec > 0 ? durSec : 3.2;
  if (difficulty === 'pro') {
    // Pro: calculated window with ~10s thinking/prep buffer + recording (Early Submit short-circuits)
    return Math.max(14_000, Math.min(22_000, Math.ceil(safeDur * 2.0 + 10) * 1000));
  }
  // Normal: relaxed >= 20s minimum scaling upward with clip length (Early Submit short-circuits)
  return Math.max(20_000, Math.min(32_000, Math.ceil(safeDur * 3.0 + 14) * 1000));
}
