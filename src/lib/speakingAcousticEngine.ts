// Zero-AI Deterministic Acoustic Fluency & VAD Engine (Revision 15).
// Runs 100% locally on Web Audio AnalyserNode frames — fixes the wild 660 WPM bug
// and prevents gaming 8s of silent microphone recording.

import type { SpeakingTrapType } from '../data/speakingPacks';

export interface SpeakingAcousticMetrics {
  totalSec: number;
  activeSpeechSec: number;
  pauseRatio: number; // share of total time inside gaps > 0.6s
  longPauseCount: number; // distinct gaps > 1.5s
  energyStability: 'Good' | 'Quiet' | 'Uneven';
  estPaceLabel: 'Too short' | 'Slow' | 'Steady' | 'Fast';
  estPaceRate: number | null; // clamped inside [60, 210] est. syll/min-eq, null if <4s active
  noiseFloor: number;
  meanVoicedRms: number;
  weakestTrap: SpeakingTrapType | null;
}

export interface SpeakingTrapStat {
  attempts: number;
  misses: number;
}

export type SpeakingTrapsMap = Partial<Record<SpeakingTrapType, SpeakingTrapStat>>;

export interface WeakestSpeakingTrapSummary {
  trapType: SpeakingTrapType;
  label: string;
  attempts: number;
  misses: number;
  smoothedRisk: number;
  recommendedUnitId: string;
}

export const SPEAKING_TRAP_LABELS: Record<SpeakingTrapType, string> = {
  too_short: 'Response length (active speech)',
  excessive_pauses: 'Reducing long pauses (>1.5s)',
  low_volume: 'Voice projection & clarity',
};

export const SPEAKING_TRAP_PREFERRED_UNITS: Record<SpeakingTrapType, string> = {
  too_short: 'unit-2',
  excessive_pauses: 'unit-1',
  low_volume: 'unit-3',
};

/**
 * Pure frame-based VAD + fluency analyzer (testable outside browser!).
 * Assumes uniform frame interval (default 100 ms = 0.1 s).
 */
export function analyzeAcousticFrames(
  rmsFrames: number[],
  frameIntervalSec = 0.1,
  minActiveSecRequired = 8
): SpeakingAcousticMetrics {
  if (!rmsFrames.length) {
    return {
      totalSec: 0,
      activeSpeechSec: 0,
      pauseRatio: 0,
      longPauseCount: 0,
      energyStability: 'Quiet',
      estPaceLabel: 'Too short',
      estPaceRate: null,
      noiseFloor: 0,
      meanVoicedRms: 0,
      weakestTrap: 'too_short',
    };
  }

  // Adaptive noise floor calibration over first ~300 ms (or lowest 20% fallback)
  const calCount = Math.min(rmsFrames.length, Math.max(1, Math.round(0.3 / frameIntervalSec)));
  const firstWindow = rmsFrames.slice(0, calCount);
  const sortedAll = rmsFrames.slice().sort((a, b) => a - b);
  const lowPctFloor = sortedAll[Math.floor(sortedAll.length * 0.2)] || 0;
  const initMean = firstWindow.reduce((s, v) => s + v, 0) / firstWindow.length;
  const noiseFloor = Math.min(initMean, Math.max(lowPctFloor, 0.004));
  const vadThreshold = Math.max(noiseFloor * 2.4, 0.018);

  let activeCount = 0;
  let voicedRmsSum = 0;
  const voicedVals: number[] = [];

  let silentRunFrames = 0;
  let pauseAccumSec = 0;
  let longPauseCount = 0;
  let longPauseTriggered = false;
  let burstTransitions = 0;
  let prevVoiced = false;

  for (let i = 0; i < rmsFrames.length; i++) {
    const r = Math.max(0, rmsFrames[i]);
    const isVoiced = r > vadThreshold;
    if (isVoiced) {
      activeCount += 1;
      voicedRmsSum += r;
      voicedVals.push(r);
      if (!prevVoiced) burstTransitions += 1;
      if (silentRunFrames * frameIntervalSec > 0.6) {
        pauseAccumSec += silentRunFrames * frameIntervalSec;
      }
      silentRunFrames = 0;
      longPauseTriggered = false;
    } else {
      silentRunFrames += 1;
      if (activeCount > 0 && silentRunFrames * frameIntervalSec > 1.5 && !longPauseTriggered) {
        longPauseCount += 1;
        longPauseTriggered = true;
      }
    }
    prevVoiced = isVoiced;
  }

  const totalSec = Number((rmsFrames.length * frameIntervalSec).toFixed(1));
  const activeSpeechSec = Number((activeCount * frameIntervalSec).toFixed(1));
  const pauseRatio = totalSec > 0 ? Math.min(1, Number((pauseAccumSec / totalSec).toFixed(2))) : 0;
  const meanVoicedRms = voicedVals.length ? voicedRmsSum / voicedVals.length : 0;

  // Energy stability via coefficient of variation across voiced frames
  let energyStability: 'Good' | 'Quiet' | 'Uneven' = 'Good';
  if (activeSpeechSec < 1 || meanVoicedRms < 0.024) {
    energyStability = 'Quiet';
  } else {
    const variance =
      voicedVals.reduce((s, v) => s + (v - meanVoicedRms) ** 2, 0) / voicedVals.length;
    const cv = Math.sqrt(variance) / meanVoicedRms;
    energyStability = cv > 0.72 ? 'Uneven' : 'Good';
  }

  // Smooth clamped estimated pace (NO spiky 660 WPM!). Computed ONLY once active >= 4s.
  let estPaceRate: number | null = null;
  let estPaceLabel: 'Too short' | 'Slow' | 'Steady' | 'Fast' = 'Too short';
  if (activeSpeechSec >= 4) {
    // Combine voiced energy transitions into a damped syllable-burst estimate clamped to [60, 210]
    const rawRate = (burstTransitions / activeSpeechSec) * 60 * 1.45;
    estPaceRate = Math.round(Math.max(60, Math.min(210, rawRate)));
    estPaceLabel = estPaceRate < 95 ? 'Slow' : estPaceRate <= 165 ? 'Steady' : 'Fast';
  }

  let weakestTrap: SpeakingTrapType | null = null;
  if (activeSpeechSec < minActiveSecRequired * 0.75) {
    weakestTrap = 'too_short';
  } else if (longPauseCount >= 2 || pauseRatio > 0.4) {
    weakestTrap = 'excessive_pauses';
  } else if (energyStability === 'Quiet') {
    weakestTrap = 'low_volume';
  }

  return {
    totalSec,
    activeSpeechSec,
    pauseRatio,
    longPauseCount,
    energyStability,
    estPaceLabel,
    estPaceRate,
    noiseFloor: Number(noiseFloor.toFixed(4)),
    meanVoicedRms: Number(meanVoicedRms.toFixed(4)),
    weakestTrap,
  };
}

/**
 * Optional soft guard when browser supplies a transcript (never penalizes empty iOS WKWebView text!).
 */
export function isLikelyOffTopicGreeting(
  transcript: string,
  contentKeywords: string[]
): boolean {
  const clean = transcript.trim().toLowerCase();
  if (!clean) return false;
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length < 5) return false;
  const hasKeyword = contentKeywords.some((kw) => clean.includes(kw.toLowerCase()));
  const greetingOnly = /\b(hello|hi|hey|assalamu|salaam|how are you|fine and you|guys|test|testing|mic check)\b/i.test(clean);
  return greetingOnly && !hasKeyword;
}

export function readSpeakingTraps(meta?: Record<string, unknown>): SpeakingTrapsMap {
  if (!meta || typeof meta !== 'object') return {};
  const raw = meta.speakingTraps;
  if (!raw || typeof raw !== 'object') return {};
  return raw as SpeakingTrapsMap;
}

export function recordSpeakingTrapInMeta(
  meta: Record<string, unknown> | undefined,
  trapType: SpeakingTrapType,
  isCorrect: boolean
): Record<string, unknown> {
  const baseMeta = meta && typeof meta === 'object' ? meta : {};
  const currentMap = readSpeakingTraps(baseMeta);
  const prev = currentMap[trapType] || { attempts: 0, misses: 0 };
  return {
    ...baseMeta,
    speakingTraps: {
      ...currentMap,
      [trapType]: {
        attempts: Math.max(0, Number(prev.attempts || 0)) + 1,
        misses: Math.max(0, Number(prev.misses || 0)) + (isCorrect ? 0 : 1),
      },
    },
  };
}

/** Beta(1, 3) smoothed trap risk: (misses + 1) / (attempts + 4). */
export function getWeakestSpeakingTrap(
  meta?: Record<string, unknown>
): WeakestSpeakingTrapSummary | null {
  const map = readSpeakingTraps(meta);
  let best: WeakestSpeakingTrapSummary | null = null;
  (Object.keys(SPEAKING_TRAP_LABELS) as SpeakingTrapType[]).forEach((trapType) => {
    const stat = map[trapType];
    if (!stat) return;
    const attempts = Math.max(0, Number(stat.attempts || 0));
    const misses = Math.max(0, Number(stat.misses || 0));
    if (attempts < 2 || misses < 1) return;
    const smoothedRisk = (misses + 1) / (attempts + 4);
    const candidate: WeakestSpeakingTrapSummary = {
      trapType,
      label: SPEAKING_TRAP_LABELS[trapType],
      attempts,
      misses,
      smoothedRisk,
      recommendedUnitId: SPEAKING_TRAP_PREFERRED_UNITS[trapType],
    };
    if (
      !best ||
      candidate.smoothedRisk > best.smoothedRisk ||
      (candidate.smoothedRisk === best.smoothedRisk && candidate.misses > best.misses)
    ) {
      best = candidate;
    }
  });
  return best;
}
