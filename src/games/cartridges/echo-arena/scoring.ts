// EchoArena 4-Axis Pronunciation Scoring Engine & Zero-Token Anti-Cheat Gate
// Formula: Word Accuracy 35% + Phoneme Clarity 30% + Stress & Intonation 20% + Rhythm & Pace 15%
import { getTelegramWebApp } from '../../../services/tgServerless';
import { pickAudioUploadExt, resolveVoxAuditBaseUrl, VOX_MAX_AUDIO_BYTES } from '../vox-duel/auditContract';
import {
  ECHO_MIN_VOICED_MS,
  type EchoAuditResult,
  type EchoAxisScores,
  type EchoClip,
} from './types';

function clampPct(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function computeEchoOverallScore(axes: EchoAxisScores): number {
  return clampPct(
    axes.wordAccuracy * 0.35 +
      axes.phonemeClarity * 0.3 +
      axes.stressIntonation * 0.2 +
      axes.rhythmPace * 0.15
  );
}

/**
 * Deterministic rhythm score comparing player's spoken duration against the native reference clip.
 */
export function computeRhythmScore(spokenSec: number, refDurationSec: number): number {
  if (!Number.isFinite(spokenSec) || spokenSec <= 0.3 || !Number.isFinite(refDurationSec) || refDurationSec <= 0.5) {
    return 0;
  }
  const ratio = spokenSec / refDurationSec;
  if (ratio >= 0.8 && ratio <= 1.25) return 96;
  if (ratio >= 0.68 && ratio <= 1.45) return 82;
  if (ratio >= 0.55 && ratio <= 1.7) return 66;
  if (ratio >= 0.4 && ratio <= 2.0) return 48;
  return 28;
}

export function buildMissedResult(
  reason = 'No audio submitted before the timer ended.',
  opts?: { tooQuiet?: boolean; durationSec?: number; voicedMs?: number }
): EchoAuditResult {
  return {
    overall: 0,
    axes: {
      wordAccuracy: 0,
      phonemeClarity: 0,
      stressIntonation: 0,
      rhythmPace: 0,
    },
    transcript: '',
    missedWords: [],
    phonemeNote: reason,
    engine: opts?.tooQuiet ? 'local-gate' : 'missed',
    axesGraded: false,
    tooQuiet: Boolean(opts?.tooQuiet),
    durationSec: opts?.durationSec ?? 0,
    voicedMs: opts?.voicedMs ?? 0,
  };
}

/**
 * Submits a player's short audio clip (15–25 KB) to Cloudflare Worker `mode="echo"`
 * (gemini-3.5-flash-lite, thinkingLevel="minimal", maxOutputTokens=110).
 * Applies 0-token silence/noise anti-cheat BEFORE network upload.
 */
export async function auditEchoAttempt(params: {
  clip: EchoClip;
  audioBlob: Blob | null;
  audioMimeType?: string;
  durationSec: number;
  voicedMs: number;
  roomCode?: string;
  roundIndex?: number;
}): Promise<EchoAuditResult> {
  const { clip, audioBlob, durationSec, voicedMs } = params;

  // Anti-cheat gate: reject silence/noise (< 400ms voiced) at 0 tokens
  if (!audioBlob || audioBlob.size < 1024 || voicedMs < ECHO_MIN_VOICED_MS || durationSec < 0.45) {
    return buildMissedResult(
      'Too quiet or too short — speak clearly after the tone.',
      { tooQuiet: true, durationSec, voicedMs }
    );
  }

  if (audioBlob.size > VOX_MAX_AUDIO_BYTES) {
    return buildMissedResult('Clip exceeded size limit — record only the prompt.', {
      durationSec,
      voicedMs,
    });
  }

  const baseUrl = resolveVoxAuditBaseUrl();
  if (!baseUrl) {
    // Service unavailable: never expose env var names or mix local rhythm with ungraded axes
    return {
      overall: 0,
      axes: {
        wordAccuracy: 0,
        phonemeClarity: 0,
        stressIntonation: 0,
        rhythmPace: 0,
      },
      transcript: '',
      missedWords: [],
      phonemeNote: 'Pronunciation grading is unavailable right now.',
      engine: 'unavailable',
      axesGraded: false,
      durationSec,
      voicedMs,
    };
  }

  const form = new FormData();
  form.set('mode', 'echo');
  form.set('targetText', clip.text);
  form.set('refDurationSec', clip.refDurationSec.toFixed(2));
  form.set('accent', clip.accent);
  form.set('hardWords', clip.hardWords.join(','));
  form.set('targetPhonemes', clip.targetPhonemes.join(','));
  form.set('durationSec', Math.min(10, Math.max(0.45, durationSec)).toFixed(2));
  form.set('voicedMs', String(Math.round(voicedMs)));
  if (params.roomCode) form.set('roomCode', params.roomCode);
  if (params.roundIndex) form.set('round', String(params.roundIndex));

  const ext = pickAudioUploadExt(params.audioMimeType || audioBlob.type || '');
  form.set('audioMime', params.audioMimeType || audioBlob.type || 'audio/webm');
  form.set('audio', audioBlob, `echo.${ext}`);

  const headers: Record<string, string> = {};
  const initData = getTelegramWebApp()?.initData || '';
  if (initData) headers['X-Telegram-Init-Data'] = initData;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 7500);
  try {
    const resp = await fetch(`${baseUrl}/audit-turn`, {
      method: 'POST',
      headers,
      body: form,
      signal: controller.signal,
    });
    if (!resp.ok) {
      return buildMissedResult('Grading server busy — result counted as missed.', {
        durationSec,
        voicedMs,
      });
    }
    const json = (await resp.json()) as {
      ok?: boolean;
      tr?: string;
      wa?: number;
      pc?: number;
      si?: number;
      rp?: number;
      pw?: string[];
      nt?: string;
      nonEnglish?: boolean;
    };
    if (!json.ok) {
      return buildMissedResult('Could not evaluate clip — please try the next round.', {
        durationSec,
        voicedMs,
      });
    }

    const transcript = String(json.tr || '').trim();
    const lowerTr = transcript.toLowerCase();
    const nonEnglish = Boolean(json.nonEnglish) || lowerTr.includes('[non-english]');
    const isNoise = lowerTr.includes('[noise]') || lowerTr.includes('[unclear]');

    if (nonEnglish) {
      return {
        overall: 0,
        axes: { wordAccuracy: 0, phonemeClarity: 0, stressIntonation: 0, rhythmPace: 0 },
        transcript,
        missedWords: clip.hardWords.slice(0, 3),
        phonemeNote: 'Please speak the English prompt aloud.',
        engine: 'gemini-3.5-flash-lite',
        axesGraded: false,
        nonEnglish: true,
        durationSec,
        voicedMs,
      };
    }

    if (isNoise) {
      return {
        overall: 0,
        axes: { wordAccuracy: 0, phonemeClarity: 0, stressIntonation: 0, rhythmPace: 0 },
        transcript,
        missedWords: [],
        phonemeNote: 'No clear English speech detected.',
        engine: 'gemini-3.5-flash-lite',
        axesGraded: false,
        tooQuiet: true,
        durationSec,
        voicedMs,
      };
    }

    const serverRhythm = Number(json.rp);
    const localRhythm = computeRhythmScore(durationSec, clip.refDurationSec);
    const axes: EchoAxisScores = {
      wordAccuracy: clampPct(json.wa),
      phonemeClarity: clampPct(json.pc),
      stressIntonation: clampPct(json.si),
      rhythmPace: Number.isFinite(serverRhythm) && serverRhythm > 0
        ? clampPct(serverRhythm * 0.65 + localRhythm * 0.35)
        : localRhythm,
    };

    const missedWords = Array.isArray(json.pw)
      ? json.pw
          .map((w) => String(w || '').toLowerCase().replace(/[^a-z'-]/g, '').trim())
          .filter(Boolean)
          .slice(0, 4)
      : [];

    return {
      overall: computeEchoOverallScore(axes),
      axes,
      transcript,
      missedWords,
      phonemeNote: String(json.nt || '').trim() || 'Clear pronunciation attempt.',
      engine: 'gemini-3.5-flash-lite',
      axesGraded: true,
      durationSec,
      voicedMs,
    };
  } catch {
    return buildMissedResult('Network timeout during audit — continue next round.', {
      durationSec,
      voicedMs,
    });
  } finally {
    window.clearTimeout(timer);
  }
}
