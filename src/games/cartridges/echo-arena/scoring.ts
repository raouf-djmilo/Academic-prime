// EchoArena Hybrid Pronunciation Scoring Engine (`mode="shadow-arena"`)
// Sends active speechSpanSec (trimmed of leading/trailing silence) for fair Rhythm scoring,
// includes 1 automatic retry on 429/5xx/timeout (fits inside AUDIT_MAX = 12s),
// and always preserves referenceText so The Reveal stays visible even on transient errors.
import { getTelegramWebApp } from '../../../services/tgServerless';
import { pickAudioUploadExt, resolveVoxAuditBaseUrl, VOX_MAX_AUDIO_BYTES } from '../vox-duel/auditContract';
import {
  ECHO_MIN_VOICED_MS,
  type EchoAlignedWord,
  type EchoAuditResult,
  type EchoAxisScores,
  type EchoBand,
  type EchoClip,
  type EchoErrorCategory,
  type EchoWordTip,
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

/** Token-level LCS matcher returning matched word indices on reference sentence (for tri-color Reveal). */
export function computeRevealWordStates(
  referenceText: string,
  transcript: string,
  pwWords: string[]
): Array<{ raw: string; clean: string; state: 'matched' | 'missing' | 'amber' }> {
  const norm = (w: string) =>
    w
      .toLowerCase()
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[^a-z0-9'-]/g, '')
      .replace(/'/g, '')
      .trim();

  const refRaw = referenceText.trim().split(/\s+/).filter(Boolean);
  const refNorm = refRaw.map(norm);
  const trNorm = transcript
    .trim()
    .split(/\s+/)
    .map(norm)
    .filter(Boolean);
  const pwSet = new Set(pwWords.map(norm).filter(Boolean));

  const n = refNorm.length;
  const m = trNorm.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      if (refNorm[i] && refNorm[i] === trNorm[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
      else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const matched = new Array<boolean>(n).fill(false);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (refNorm[i] && refNorm[i] === trNorm[j]) {
      matched[i] = true;
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i += 1;
    } else {
      j += 1;
    }
  }

  return refRaw.map((raw, idx) => {
    const clean = norm(raw);
    if (pwSet.has(clean)) return { raw, clean, state: 'amber' as const };
    if (matched[idx]) return { raw, clean, state: 'matched' as const };
    return { raw, clean, state: 'missing' as const };
  });
}

export function buildMissedResult(
  reason = 'No audio submitted before the timer ended.',
  opts?: {
    tooQuiet?: boolean;
    durationSec?: number;
    voicedMs?: number;
    replayUsed?: boolean;
    referenceText?: string;
    heardText?: string;
    detectedLang?: string;
    asrEngine?: 'whisper' | 'gemini-blind' | 'local-gate';
    rejectReason?: 'no_speech' | 'non_english' | 'off_topic';
  }
): EchoAuditResult {
  return {
    overall: 0,
    axes: {
      wordAccuracy: 0,
      phonemeClarity: 0,
      stressIntonation: 0,
      rhythmPace: 0,
    },
    referenceText: opts?.referenceText,
    transcript: opts?.heardText || '',
    heardText: opts?.heardText,
    detectedLang: opts?.detectedLang,
    asrEngine: opts?.asrEngine,
    rejectReason: opts?.rejectReason,
    missedWords: [],
    wordTips: [],
    phonemeNote: reason,
    engine: opts?.tooQuiet ? 'local-gate' : 'missed',
    axesGraded: false,
    tooQuiet: Boolean(opts?.tooQuiet),
    replayUsed: Boolean(opts?.replayUsed),
    durationSec: opts?.durationSec ?? 0,
    voicedMs: opts?.voicedMs ?? 0,
  };
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

export async function auditEchoAttempt(params: {
  clip: EchoClip;
  audioBlob: Blob | null;
  audioMimeType?: string;
  durationSec: number;
  speechSpanSec?: number;
  voicedMs: number;
  snrDb?: number;
  sawAnySampleDelta?: boolean;
  roomCode?: string;
  roundIndex?: number;
  replayUsed?: boolean;
  auditPass?: unknown;
  isSolo?: boolean;
}): Promise<EchoAuditResult> {
  const { clip, audioBlob, durationSec, speechSpanSec, voicedMs, snrDb, sawAnySampleDelta, replayUsed = false } = params;
  // Use active speechSpanSec (trimmed of leading/trailing silence) so Rhythm is accurate!
  const effectiveSpokenSec =
    Number.isFinite(speechSpanSec) && (speechSpanSec as number) >= 0.45
      ? Math.min(durationSec > 0 ? durationSec : 14, speechSpanSec as number)
      : durationSec;

  // Hard empty/corrupt blob check (unconditional)
  if (!audioBlob || audioBlob.size < 1024 || durationSec < 0.45) {
    return buildMissedResult(
      'No clear speech heard — check your microphone.',
      {
        tooQuiet: true,
        durationSec: effectiveSpokenSec,
        voicedMs,
        replayUsed,
        asrEngine: 'local-gate',
        rejectReason: 'no_speech',
      }
    );
  }

  // Adaptive SNR & silence gate (0-token) ONLY when iOS/browser AnalyserNode delivered real live samples!
  // If sawAnySampleDelta === false (suspended iOS AnalyserNode), forward to Whisper Layer 2 instead of blocking.
  const meterVerified = sawAnySampleDelta === true;
  if (
    meterVerified &&
    (voicedMs < Math.min(350, ECHO_MIN_VOICED_MS) ||
      (typeof snrDb === 'number' && Number.isFinite(snrDb) && snrDb < 6))
  ) {
    return buildMissedResult(
      'No clear speech heard — check your mic.',
      {
        tooQuiet: true,
        durationSec: effectiveSpokenSec,
        voicedMs,
        replayUsed,
        asrEngine: 'local-gate',
        rejectReason: 'no_speech',
      }
    );
  }

  if (audioBlob.size > VOX_MAX_AUDIO_BYTES) {
    return buildMissedResult('Clip exceeded size limit — record only the prompt.', {
      durationSec: effectiveSpokenSec,
      voicedMs,
      replayUsed,
    });
  }

  const baseUrl = resolveVoxAuditBaseUrl();
  if (!baseUrl) {
    return {
      overall: 0,
      axes: { wordAccuracy: 0, phonemeClarity: 0, stressIntonation: 0, rhythmPace: 0 },
      transcript: '',
      missedWords: [],
      wordTips: [],
      phonemeNote: 'Pronunciation grading is unavailable right now.',
      engine: 'unavailable',
      axesGraded: false,
      replayUsed,
      durationSec: effectiveSpokenSec,
      voicedMs,
    };
  }

  const buildForm = () => {
    const form = new FormData();
    form.set('mode', 'shadow-arena');
    form.set('clipId', clip.id);
    form.set('durationSec', Math.min(14, Math.max(0.45, effectiveSpokenSec)).toFixed(2));
    form.set('totalDurationSec', Math.min(14, Math.max(0.45, durationSec)).toFixed(2));
    form.set('voicedMs', String(Math.round(voicedMs)));
    if (sawAnySampleDelta !== undefined) {
      form.set('sawAnySampleDelta', sawAnySampleDelta ? '1' : '0');
    }
    if (typeof snrDb === 'number' && Number.isFinite(snrDb)) {
      form.set('snrDb', snrDb.toFixed(1));
    }
    if (params.roomCode) form.set('roomCode', params.roomCode);
    if (params.roundIndex) form.set('round', String(params.roundIndex));
    if (params.isSolo) form.set('isSolo', '1');
    if (params.auditPass && typeof params.auditPass === 'object') {
      form.set('auditPass', JSON.stringify(params.auditPass));
    }
    const mime = params.audioMimeType || audioBlob.type || 'audio/mp4';
    const ext = pickAudioUploadExt(mime);
    form.set('audioMime', mime);
    form.set('audio', audioBlob, `echo.${ext}`);
    return form;
  };

  const headers: Record<string, string> = {};
  const initData = getTelegramWebApp()?.initData || '';
  if (initData) headers['X-Telegram-Init-Data'] = initData;

  let lastReferenceText: string | undefined;
  let lastReason = 'Grading unavailable — continue next round.';

  // Attempt 1: 10s (absorbs Whisper GPU cold start); Attempt 2 retry: 6.5s on 429/5xx/timeout (fits inside AUDIT_MAX = 15s)
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const controller = new AbortController();
    const timeoutMs = attempt === 1 ? 10_000 : 6_500;
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(`${baseUrl}/audit-turn`, {
        method: 'POST',
        headers,
        body: buildForm(),
        signal: controller.signal,
      });

      type EchoServerJson = {
        ok?: boolean;
        code?: string;
        error?: string;
        axesGraded?: boolean;
        referenceText?: string;
        tr?: string;
        heardText?: string;
        detectedLang?: string;
        asrEngine?: 'whisper' | 'gemini-blind' | 'local-gate';
        rejectReason?: 'no_speech' | 'non_english' | 'off_topic';
        wa?: number;
        pc?: number;
        si?: number;
        rp?: number;
        contentGate?: number;
        overall?: number;
        band?: EchoBand;
        bandLabel?: string;
        alignment?: EchoAlignedWord[];
        topErrorCategory?: EchoErrorCategory | null;
        coachSummary?: string;
        pw?: string[];
        wordTips?: EchoWordTip[];
        nt?: string;
        nonEnglish?: boolean;
      };
      let json: EchoServerJson | null = null;
      try {
        json = (await resp.json()) as EchoServerJson;
      } catch {
        json = null;
      }
      if (typeof json?.referenceText === 'string' && json.referenceText) {
        lastReferenceText = json.referenceText;
      }

      if (!resp.ok) {
        const tag = json?.code ? `${resp.status} ${json.code}` : `HTTP ${resp.status}`;
        lastReason = `Grading unavailable (${tag}) — try next round.`;
        if (attempt === 1 && isRetryableStatus(resp.status)) {
          await new Promise((r) => setTimeout(r, 350));
          continue;
        }
        return buildMissedResult(lastReason, {
          durationSec: effectiveSpokenSec,
          voicedMs,
          replayUsed,
          referenceText: lastReferenceText,
        });
      }

      if (!json?.ok) {
        lastReason = json?.code
          ? `Could not grade (${json.code}) — try next round.`
          : 'Could not evaluate clip — try next round.';
        return buildMissedResult(lastReason, {
          durationSec: effectiveSpokenSec,
          voicedMs,
          replayUsed,
          referenceText: lastReferenceText,
        });
      }

      const transcript = String(json.heardText ?? json.tr ?? '').trim();
      const referenceText = lastReferenceText;
      const detectedLang = typeof json.detectedLang === 'string' ? json.detectedLang : undefined;
      const asrEngine = json.asrEngine;
      const rejectReason = json.rejectReason;

      if (json.axesGraded === false) {
        return {
          overall: 0,
          axes: { wordAccuracy: 0, phonemeClarity: 0, stressIntonation: 0, rhythmPace: 0 },
          referenceText,
          transcript,
          heardText: transcript,
          detectedLang,
          asrEngine,
          rejectReason,
          missedWords: [],
          wordTips: [],
          phonemeNote: String(json.nt || '').trim() || 'No clear English speech detected.',
          engine: 'gemini-3.5-flash-lite',
          axesGraded: false,
          nonEnglish: Boolean(json.nonEnglish || rejectReason === 'non_english'),
          tooQuiet: rejectReason === 'no_speech',
          replayUsed,
          durationSec: effectiveSpokenSec,
          voicedMs,
        };
      }

      const axes: EchoAxisScores = {
        wordAccuracy: clampPct(json.wa),
        phonemeClarity: clampPct(json.pc),
        stressIntonation: clampPct(json.si),
        rhythmPace: clampPct(json.rp),
      };
      const rawOverall = Number.isFinite(Number(json.overall)) ? clampPct(json.overall) : computeEchoOverallScore(axes);
      const overall = Math.max(0, rawOverall - (replayUsed ? 5 : 0));

      const missedWords = Array.isArray(json.pw)
        ? json.pw
            .map((w) => String(w || '').toLowerCase().replace(/[^a-z'-]/g, '').trim())
            .filter(Boolean)
            .slice(0, 3)
        : [];

      const wordTips: EchoWordTip[] = Array.isArray(json.wordTips)
        ? json.wordTips
            .filter((t): t is EchoWordTip => Boolean(t && typeof t.word === 'string' && typeof t.tip === 'string'))
            .slice(0, 3)
        : [];

      return {
        overall,
        axes,
        contentGate: typeof json.contentGate === 'number' ? json.contentGate : undefined,
        band: json.band,
        bandLabel: typeof json.bandLabel === 'string' ? json.bandLabel : undefined,
        alignment: Array.isArray(json.alignment) ? json.alignment : undefined,
        topErrorCategory: json.topErrorCategory ?? null,
        coachSummary: typeof json.coachSummary === 'string' ? json.coachSummary : undefined,
        referenceText,
        transcript,
        heardText: transcript,
        detectedLang,
        asrEngine,
        missedWords,
        wordTips,
        phonemeNote: String(json.coachSummary || json.nt || '').trim() || 'Clear pronunciation attempt.',
        engine: 'gemini-3.5-flash-lite',
        axesGraded: true,
        replayUsed,
        durationSec: effectiveSpokenSec,
        voicedMs,
      };
    } catch {
      lastReason = 'Network timeout during audit — continue next round.';
      if (attempt === 1) {
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
      return buildMissedResult(lastReason, {
        durationSec: effectiveSpokenSec,
        voicedMs,
        replayUsed,
        referenceText: lastReferenceText,
      });
    } finally {
      window.clearTimeout(timer);
    }
  }

  return buildMissedResult(lastReason, {
    durationSec: effectiveSpokenSec,
    voicedMs,
    replayUsed,
    referenceText: lastReferenceText,
  });
}
