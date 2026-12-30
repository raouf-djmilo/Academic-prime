// Zero-Heat Dual-Path MediaRecorder + PCM WAV Fallback Audio Capture (Revision 55)
// - ZERO SpeechRecognition (fixes iOS WKWebView conflict & empty/stuttering transcripts)
// - Dual-Path 1v1 safety: uses a synchronously pre-cloned live WebRTC track first (0ms start,
//   preserves iOS User Activation gesture, ZERO AVAudioSession teardown), then falls back to
//   fresh getUserMedia() if needed; attaches a bounded ScriptProcessorNode PCM tap on the same
//   single capture AudioContext so audio/wav (<=245KB mono 16-bit PCM) succeeds even if
//   MediaRecorder throws, stalls at 0.0S, or emits 0 bytes on iOS WKWebView!
// - Suspended-AudioContext guard & Pre-Upload Audio Integrity Gate (>=2000B, >=450ms voiced).
import type { AcousticMetricsInput } from './types';

export const VOX_MAX_RECORD_SEC = 12;
export const VOX_TARGET_BITRATE_BPS = 20_000;
export const VOX_VAD_SAMPLE_MS = 80;
export const VOX_RMS_SPEECH_THRESHOLD = 0.015;
export const VOX_SILENCE_ALERT_MS = 2500;
export const VOX_MIN_AUDIO_BYTES = 2000;
export const VOX_MIN_VOICED_MS = 450;
export const VOX_MIC_START_TIMEOUT_MS = 3500;
export const VOX_WAV_MAX_BYTES = 245_000; // Safely under Worker 262_144 B cap

export type MicErrorCode =
  | 'MIC_DENIED'
  | 'MIC_BUSY'
  | 'MIC_TIMEOUT'
  | 'MIC_UNAVAILABLE'
  | 'REC_NOT_RECORDING'
  | 'REC_EMPTY';

export function createMicError(code: MicErrorCode, message: string): Error & { code: MicErrorCode } {
  const err = new Error(`${message} (${code})`) as Error & { code: MicErrorCode };
  err.code = code;
  return err;
}

export function formatMicError(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err && 'message' in err && typeof err.message === 'string') {
    return err.message;
  }
  const name = err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Allow microphone access in Telegram settings. (MIC_DENIED)';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
    return 'Microphone is busy — tap to retry. (MIC_BUSY)';
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'Could not start microphone — tap to retry. (MIC_BUSY)';
}

function getUserMediaWithTimeout(constraints: MediaStreamConstraints, timeoutMs: number): Promise<MediaStream> {
  return new Promise<MediaStream>((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(createMicError('MIC_TIMEOUT', 'Microphone timed out — tap to retry.'));
    }, timeoutMs);
    navigator.mediaDevices.getUserMedia(constraints).then(
      (stream) => {
        if (settled) {
          for (const t of stream.getTracks()) {
            try {
              t.stop();
            } catch {
              // ignore
            }
          }
          return;
        }
        settled = true;
        window.clearTimeout(timer);
        resolve(stream);
      },
      (err) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export interface VoiceCaptureSnapshot {
  isRecording: boolean;
  elapsedSec: number;
  liveLevel: number;
  isSpeaking: boolean;
  voicedMs: number;
  silenceMs: number;
  silenceAlert: boolean;
  liveTranscript: string;
  sttSupported: boolean;
}

export interface VoiceCaptureResult {
  audioBlob: Blob | null;
  audioMimeType: string;
  durationSec: number;
  speechSpanSec: number;
  voicedMs: number;
  transcript: string;
  metrics: AcousticMetricsInput;
  usedClonedTrack: boolean;
  captureBackend?: 'media_recorder' | 'pcm_wav';
  capturePath?: 'clone' | 'fresh';
  pcmMaxAbs?: number;
  noiseFloorRms?: number;
  snrDb?: number;
  sawAnySampleDelta?: boolean;
}

export interface EncodedWavResult {
  blob: Blob;
  sampleRate: number;
  durationSec: number;
  byteSize: number;
  maxAbs: number;
}

/**
 * Picks an ASR-clear mono sample rate that keeps 16-bit PCM WAV strictly <= VOX_WAV_MAX_BYTES (245 KB),
 * safely under the Worker's 262,144-byte cap even for a full 12s speaking turn.
 */
export function selectWavTargetSampleRate(durationSec: number, inputSampleRate: number): number {
  const safeInput = Math.max(8000, Math.round(inputSampleRate || 16000));
  const dur = Math.max(0.1, durationSec || 0.1);
  const candidates = [16000, 12000, 9600, 8000];
  for (const rate of candidates) {
    if (rate > safeInput) continue;
    const estBytes = 44 + Math.ceil(dur * rate) * 2;
    if (estBytes <= VOX_WAV_MAX_BYTES) return rate;
  }
  return Math.min(8000, safeInput);
}

/**
 * Encodes Float32 PCM chunks into a standards-compliant 16-bit mono RIFF/WAVE Blob
 * with boxcar anti-aliasing downsampling. Zero external dependencies (Node-testable).
 */
export function encodePcm16Wav(
  chunks: Float32Array[],
  inputSampleRate: number,
  explicitTargetRate?: number
): EncodedWavResult {
  let totalIn = 0;
  for (const c of chunks) totalIn += c.length;
  const safeInRate = Math.max(8000, Math.round(inputSampleRate || 16000));
  if (totalIn === 0) {
    const emptyHeader = new ArrayBuffer(44);
    return {
      blob: new Blob([emptyHeader], { type: 'audio/wav' }),
      sampleRate: safeInRate,
      durationSec: 0,
      byteSize: 44,
      maxAbs: 0,
    };
  }

  const merged = new Float32Array(totalIn);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }

  const durationSec = totalIn / safeInRate;
  const targetRate = explicitTargetRate
    ? Math.max(8000, Math.min(safeInRate, Math.round(explicitTargetRate)))
    : selectWavTargetSampleRate(durationSec, safeInRate);
  const ratio = safeInRate / targetRate;
  const outLen = Math.max(1, Math.floor(totalIn / ratio));
  const dataBytes = outLen * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (pos: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(pos + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt chunk length
  view.setUint16(20, 1, true); // PCM linear quantization
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  let maxAbs = 0;
  for (let i = 0; i < outLen; i += 1) {
    let sample = 0;
    if (ratio <= 1.0001) {
      sample = merged[Math.min(totalIn - 1, i)];
    } else {
      const start = Math.floor(i * ratio);
      const end = Math.min(totalIn, Math.max(start + 1, Math.ceil((i + 1) * ratio)));
      let sum = 0;
      for (let j = start; j < end; j += 1) {
        sum += merged[j];
      }
      sample = sum / (end - start);
    }
    const clamped = Math.max(-1, Math.min(1, sample));
    const abs = Math.abs(clamped);
    if (abs > maxAbs) maxAbs = abs;
    const pcm16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(44 + i * 2, pcm16, true);
  }

  return {
    blob: new Blob([buffer], { type: 'audio/wav' }),
    sampleRate: targetRate,
    durationSec: Number(durationSec.toFixed(2)),
    byteSize: 44 + dataBytes,
    maxAbs,
  };
}

export interface VoiceCaptureController {
  getLiveLevel: () => number;
  getElapsedSec: () => number;
  isSpeakingNow: () => boolean;
  stop: () => Promise<VoiceCaptureResult>;
  cancel: () => void;
}

function isIosOrWebKit(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && 'ontouchend' in document);
}

export function pickSupportedAudioMime(preferMp4 = false): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return preferMp4 || isIosOrWebKit() ? 'audio/mp4' : 'audio/webm';
  }
  const candidates =
    preferMp4 || isIosOrWebKit()
      ? ['audio/mp4', 'audio/aac', 'audio/webm;codecs=opus', 'audio/webm']
      : ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // ignore unsupported probe
    }
  }
  return preferMp4 || isIosOrWebKit() ? 'audio/mp4' : 'audio/webm';
}

export function isCapturedAudioValid(result: {
  audioBlob: Blob | null;
  voicedMs?: number;
  metrics?: AcousticMetricsInput;
}): { ok: boolean; reason: string | null; code?: MicErrorCode } {
  const bytes = result.audioBlob?.size ?? 0;
  const voiced = Number(result.voicedMs ?? (result.metrics?.voicedSec ?? 0) * 1000);
  if (bytes === 0) {
    return {
      ok: false,
      code: 'REC_EMPTY',
      reason: 'No audio captured — tap to record again. (REC_EMPTY)',
    };
  }
  if (bytes < VOX_MIN_AUDIO_BYTES || voiced < VOX_MIN_VOICED_MS) {
    return {
      ok: false,
      code: 'REC_EMPTY',
      reason: 'No voice captured — speak louder and try again. (REC_EMPTY)',
    };
  }
  return { ok: true, reason: null };
}

export function computeSpeechSpanSec(
  firstVoicedAt: number | null,
  lastVoicedAt: number | null,
  durationSec: number
): number {
  if (firstVoicedAt === null || lastVoicedAt === null || lastVoicedAt < firstVoicedAt) {
    return 0;
  }
  const rawSpanSec = (lastVoicedAt - firstVoicedAt + VOX_VAD_SAMPLE_MS) / 1000;
  return Number(Math.max(0, Math.min(Math.max(0.5, durationSec), rawSpanSec)).toFixed(2));
}

export interface AdaptiveSpeechMetrics {
  noiseFloorRms: number;
  snrDb: number;
  voicedMs: number;
  speechSpanSec: number;
}

/**
 * Estimates room noise floor (15th percentile RMS), trims leading/trailing silence above
 * max(VOX_RMS_SPEECH_THRESHOLD, noiseFloor * 2.4), and returns SNR dB + trimmed speechSpanSec.
 */
export function computeAdaptiveSpeechBounds(
  samples: Array<{ t: number; rms: number; dtMs: number }>,
  durationSec: number
): AdaptiveSpeechMetrics {
  if (!samples || samples.length === 0) {
    return { noiseFloorRms: 0, snrDb: 0, voicedMs: 0, speechSpanSec: 0 };
  }
  const sortedRms = samples.map((s) => Math.max(0, s.rms)).sort((a, b) => a - b);
  const p15Idx = Math.min(sortedRms.length - 1, Math.floor(sortedRms.length * 0.15));
  const noiseFloorRms = Math.max(0.002, Math.min(0.06, sortedRms[p15Idx] || 0.002));
  const threshold = Math.max(VOX_RMS_SPEECH_THRESHOLD, noiseFloorRms * 2.4);

  let firstVoicedAt: number | null = null;
  let lastVoicedAt: number | null = null;
  let voicedMs = 0;
  let voicedSum = 0;
  let voicedCount = 0;

  for (const s of samples) {
    if (s.rms >= threshold) {
      if (firstVoicedAt === null) firstVoicedAt = s.t;
      lastVoicedAt = s.t;
      voicedMs += Math.max(10, s.dtMs);
      voicedSum += s.rms;
      voicedCount += 1;
    }
  }

  const avgSpeechRms = voicedCount > 0 ? voicedSum / voicedCount : 0;
  const snrDb =
    avgSpeechRms > 0
      ? Number(Math.max(0, 20 * Math.log10(avgSpeechRms / Math.max(0.001, noiseFloorRms))).toFixed(1))
      : 0;
  const speechSpanSec = computeSpeechSpanSec(firstVoicedAt, lastVoicedAt, durationSec);

  return {
    noiseFloorRms: Number(noiseFloorRms.toFixed(4)),
    snrDb,
    voicedMs: Math.round(voicedMs),
    speechSpanSec,
  };
}

function buildLightAcousticMetrics(
  durationSec: number,
  speechSpanSec: number,
  voicedMs: number,
  byteSize: number,
  extras?: {
    longPauseCount?: number;
    avgRmsDbfs?: number;
    peakRms?: number;
  }
): AcousticMetricsInput {
  const safeDur = Number(Math.max(0, durationSec).toFixed(2));
  const safeSpan = Number(Math.max(0, speechSpanSec).toFixed(2));
  const safeVoicedSec = Number(Math.max(0, voicedMs / 1000).toFixed(2));
  const hasAudio = safeDur >= 0.45 && byteSize >= VOX_MIN_AUDIO_BYTES && voicedMs >= VOX_MIN_VOICED_MS;
  const rawPeak = extras?.peakRms ?? (hasAudio ? 0.15 : 0);
  const rawDbfs = extras?.avgRmsDbfs ?? (hasAudio ? -20 : -65);
  return {
    durationSec: safeDur,
    activeSpeechSec: hasAudio ? (safeSpan >= 0.5 ? safeSpan : safeDur) : 0,
    voicedSec: safeVoicedSec,
    longPauseCount: hasAudio ? Math.max(0, Math.round(extras?.longPauseCount ?? 0)) : 0,
    pauseRatio:
      safeSpan > 0
        ? Number(Math.max(0, Math.min(1, 1 - safeVoicedSec / safeSpan)).toFixed(2))
        : 1,
    avgRmsDbfs: Number(Math.max(-65, Math.min(-3, rawDbfs)).toFixed(1)),
    peakRms: Number(Math.max(0, Math.min(1, rawPeak)).toFixed(3)),
    estimatedSyllables: 0,
    pitchF0Samples: [],
  };
}

export async function startVoxVoiceCapture(params: {
  cloneLocalMicTrack: () => MediaStreamTrack | null;
  preClonedTrack?: MediaStreamTrack | null;
  enablePcmFallback?: boolean;
  onTick: (snap: VoiceCaptureSnapshot) => void;
  onError?: (message: string) => void;
  preferFreshMic?: boolean;
  preferMp4?: boolean;
  maxDurationSec?: number;
  hardMaxDurationSec?: number;
}): Promise<VoiceCaptureController> {
  const {
    cloneLocalMicTrack,
    preClonedTrack = null,
    enablePcmFallback = true,
    onTick,
    onError,
    preferFreshMic = false,
    preferMp4 = false,
  } = params;
  const maxCap = params.hardMaxDurationSec ?? VOX_MAX_RECORD_SEC;
  const maxDurationSec = Math.min(maxCap, Math.max(2, params.maxDurationSec ?? VOX_MAX_RECORD_SEC));

  let stream: MediaStream | null = null;
  let ownedTracks: MediaStreamTrack[] = [];
  let usedClonedTrack = false;
  let capturePath: 'clone' | 'fresh' = 'fresh';

  const acquireFreshStream = async (): Promise<MediaStream> => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw createMicError('MIC_UNAVAILABLE', 'Microphone is unavailable in this browser.');
    }
    try {
      return await getUserMediaWithTimeout(
        {
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
          video: false,
        },
        VOX_MIC_START_TIMEOUT_MS
      );
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'MIC_TIMEOUT') {
        throw err;
      }
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        throw createMicError('MIC_DENIED', 'Allow microphone access in Telegram settings.');
      }
      // Fallback for older iOS WebKit rejecting advanced constraints
      try {
        return await getUserMediaWithTimeout({ audio: true, video: false }, VOX_MIC_START_TIMEOUT_MS);
      } catch (fallbackErr) {
        throw new Error(formatMicError(fallbackErr));
      }
    }
  };

  // Path 1 (0ms Instant, Zero Gesture Loss): use pre-cloned live WebRTC track captured synchronously
  // inside the tap gesture before P2P TX mute — skips a second getUserMedia() and keeps call alive!
  if (preClonedTrack) {
    if (preClonedTrack.readyState === 'live' && !preClonedTrack.muted) {
      preClonedTrack.enabled = true;
      stream = new MediaStream([preClonedTrack]);
      ownedTracks = [preClonedTrack];
      usedClonedTrack = true;
      capturePath = 'clone';
    } else {
      try {
        preClonedTrack.stop();
      } catch {
        // ignore
      }
    }
  }
  if (!stream && !preferFreshMic && !isIosOrWebKit()) {
    const cloned = cloneLocalMicTrack();
    if (cloned && cloned.readyState === 'live' && !cloned.muted && cloned.enabled) {
      stream = new MediaStream([cloned]);
      ownedTracks = [cloned];
      usedClonedTrack = true;
      capturePath = 'clone';
    } else if (cloned) {
      try {
        cloned.stop();
      } catch {
        // ignore
      }
    }
  }
  if (!stream) {
    stream = await acquireFreshStream();
    ownedTracks = stream.getTracks();
    for (const track of ownedTracks) {
      track.enabled = true;
    }
    capturePath = 'fresh';
  }

  // 2) Single capture AudioContext: AnalyserNode(fftSize=256) + bounded ScriptProcessorNode PCM WAV tap
  // (outputs pure silence via zeroGain=0 so zero feedback; guarantees audio/wav even if MediaRecorder stalls!)
  let finished = false;
  let audioCtx: AudioContext | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let analyser: AnalyserNode | null = null;
  let timeBuf: Uint8Array<ArrayBuffer> | null = null;
  let processorNode: ScriptProcessorNode | null = null;
  let zeroGainNode: GainNode | null = null;
  let pcmProcessorActive = false;
  let pcmSampleRate = 48000;
  let pcmSamplesCollected = 0;
  let pcmMaxSamples = 48000 * (maxDurationSec + 1);
  const pcmChunks: Float32Array[] = [];
  let pcmMaxAbs = 0;
  let pcmLatestRms = 0;
  let pcmVoicedMs = 0;
  let pcmVoicedRmsSum = 0;
  let pcmVoicedFrames = 0;
  let pcmPeakRms = 0;
  let pcmLongPauseCount = 0;
  let pcmCurrentSilenceMs = 0;
  let pcmPauseCounted = false;
  let pcmFirstVoicedAt: number | null = null;
  let pcmLastVoicedAt: number | null = null;
  let sawAnyPcmData = false;
  const pcmRmsSamples: Array<{ t: number; rms: number; dtMs: number }> = [];
  const analyserRmsSamples: Array<{ t: number; rms: number; dtMs: number }> = [];

  try {
    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtxCtor && stream) {
      audioCtx = new AudioCtxCtor();
      if ((audioCtx.state as string) !== 'running' && (audioCtx.state as string) !== 'closed') {
        audioCtx.resume().catch(() => {});
      }
      pcmSampleRate = Math.max(8000, Math.round(audioCtx.sampleRate || 48000));
      pcmMaxSamples = Math.ceil(pcmSampleRate * (maxDurationSec + 0.5));
      sourceNode = audioCtx.createMediaStreamSource(stream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.25;
      sourceNode.connect(analyser);
      timeBuf = new Uint8Array(new ArrayBuffer(analyser.fftSize));

      if (enablePcmFallback && typeof audioCtx.createScriptProcessor === 'function') {
        const proc = audioCtx.createScriptProcessor(2048, 1, 1);
        const zeroGain = audioCtx.createGain();
        zeroGain.gain.value = 0;
        proc.onaudioprocess = (ev) => {
          if (finished) return;
          const ch0 = ev.inputBuffer.getChannelData(0);
          const len = ch0.length;
          if (!len) return;
          sawAnyPcmData = true;
          let sum = 0;
          let localMax = 0;
          for (let i = 0; i < len; i += 1) {
            const v = ch0[i];
            sum += v * v;
            const a = v < 0 ? -v : v;
            if (a > localMax) localMax = a;
          }
          const rms = Math.sqrt(sum / len);
          const bufMs = (len / pcmSampleRate) * 1000;
          const sampleNowMs = Date.now();
          if (pcmRmsSamples.length < 320) {
            pcmRmsSamples.push({ t: sampleNowMs, rms, dtMs: bufMs });
          }
          pcmLatestRms = rms;
          if (localMax > pcmMaxAbs) pcmMaxAbs = localMax;
          if (rms > pcmPeakRms) pcmPeakRms = rms;
          if (rms >= VOX_RMS_SPEECH_THRESHOLD) {
            const nowMs = Date.now();
            if (pcmFirstVoicedAt === null) pcmFirstVoicedAt = nowMs;
            pcmLastVoicedAt = nowMs;
            pcmVoicedMs += bufMs;
            pcmVoicedRmsSum += rms;
            pcmVoicedFrames += 1;
            pcmCurrentSilenceMs = 0;
            pcmPauseCounted = false;
          } else if (pcmFirstVoicedAt !== null) {
            pcmCurrentSilenceMs += bufMs;
            if (pcmCurrentSilenceMs >= 850 && !pcmPauseCounted) {
              pcmLongPauseCount += 1;
              pcmPauseCounted = true;
            }
          }
          if (pcmSamplesCollected < pcmMaxSamples) {
            const remain = pcmMaxSamples - pcmSamplesCollected;
            const copy = remain < len ? ch0.slice(0, remain) : new Float32Array(ch0);
            pcmChunks.push(copy);
            pcmSamplesCollected += copy.length;
          }
        };
        sourceNode.connect(proc);
        proc.connect(zeroGain);
        zeroGain.connect(audioCtx.destination);
        processorNode = proc;
        zeroGainNode = zeroGain;
        pcmProcessorActive = true;
      }
    }
  } catch {
    audioCtx = null;
    analyser = null;
    timeBuf = null;
    processorNode = null;
    zeroGainNode = null;
    pcmProcessorActive = false;
  }

  const preferredMime = pickSupportedAudioMime(preferMp4);
  let captureBackend: 'media_recorder' | 'pcm_wav' = 'media_recorder';
  let recorder: MediaRecorder | null = null;
  const chunks: Blob[] = [];
  let resolveStop: ((blob: Blob | null) => void) | null = null;
  let recorderErrored = false;

  if (typeof MediaRecorder !== 'undefined') {
    try {
      recorder = new MediaRecorder(stream, {
        mimeType: preferredMime,
        audioBitsPerSecond: VOX_TARGET_BITRATE_BPS,
      });
    } catch {
      // iOS WKWebView fallback: keep preferred container MIME without explicit bitrate constraint
      try {
        recorder = new MediaRecorder(stream, { mimeType: preferredMime });
      } catch {
        try {
          recorder = new MediaRecorder(stream, { audioBitsPerSecond: VOX_TARGET_BITRATE_BPS });
        } catch {
          try {
            recorder = new MediaRecorder(stream);
          } catch {
            recorder = null;
          }
        }
      }
    }
  }

  if (recorder) {
    const activeRec = recorder;
    activeRec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    activeRec.onstop = () => {
      const actualMime = activeRec.mimeType || preferredMime || 'audio/webm';
      const blob = chunks.length > 0 ? new Blob(chunks, { type: actualMime }) : null;
      if (resolveStop) {
        const fn = resolveStop;
        resolveStop = null;
        fn(blob);
      }
    };
    activeRec.onerror = () => {
      recorderErrored = true;
      if (!pcmProcessorActive) {
        onError?.('Recording interrupted — tap to record again.');
      }
      if (resolveStop) {
        const fn = resolveStop;
        resolveStop = null;
        fn(null);
      }
    };
  }

  let liveLevel = 0;
  let isSpeaking = false;
  let voicedMs = 0;
  let silenceMs = 0;
  let firstVoicedAt: number | null = null;
  let lastVoicedAt: number | null = null;
  let lastEmitMs = 0;
  let lastSpeakingEmitted = false;
  let lastAlertEmitted = false;
  let analyserFailed = false;
  let sawAnySampleDelta = false;

  const cleanupHardware = () => {
    liveLevel = 0;
    isSpeaking = false;
    try {
      if (processorNode) processorNode.onaudioprocess = null;
      processorNode?.disconnect();
    } catch {
      // ignore
    }
    try {
      zeroGainNode?.disconnect();
    } catch {
      // ignore
    }
    try {
      sourceNode?.disconnect();
    } catch {
      // ignore
    }
    processorNode = null;
    zeroGainNode = null;
    sourceNode = null;
    analyser = null;
    timeBuf = null;
    pcmChunks.length = 0;

    if (audioCtx) {
      const ctxToClose = audioCtx;
      audioCtx = null;
      ctxToClose.close().catch(() => {});
    }

    for (const track of ownedTracks) {
      try {
        track.enabled = false;
        track.stop();
      } catch {
        // ignore
      }
    }
    ownedTracks = [];
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.enabled = false;
          track.stop();
        } catch {
          // ignore
        }
      }
      stream = null;
    }
  };

  // Critical iOS WKWebView fix: audio/mp4 & audio/aac MUST start without timeslice.
  // If MediaRecorder is missing, throws, or refuses to enter 'recording', seamlessly drop to PCM WAV!
  const useSingleContainer =
    isIosOrWebKit() ||
    preferredMime.toLowerCase().includes('mp4') ||
    preferredMime.toLowerCase().includes('aac');
  if (recorder) {
    try {
      if (useSingleContainer) recorder.start();
      else recorder.start(400);
    } catch {
      recorder = null;
    }
  }

  if (recorder && recorder.state !== 'recording') {
    const activeRec = recorder;
    const getRecState = (): RecordingState => activeRec.state;
    const startedOk = await new Promise<boolean>((resolve) => {
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        window.clearTimeout(waitTimer);
        resolve(ok);
      };
      const waitTimer = window.setTimeout(() => finish(getRecState() === 'recording'), 300);
      const prevOnStart = activeRec.onstart;
      activeRec.onstart = (ev) => {
        if (typeof prevOnStart === 'function') prevOnStart.call(activeRec, ev);
        finish(true);
      };
    });
    if (!startedOk || recorderErrored || getRecState() !== 'recording') {
      try {
        if (activeRec.state !== 'inactive') activeRec.stop();
      } catch {
        // ignore
      }
      recorder = null;
      chunks.length = 0;
    }
  }

  if (!recorder) {
    if (pcmProcessorActive && audioCtx) {
      captureBackend = 'pcm_wav';
      recorderErrored = false;
    } else {
      cleanupHardware();
      throw createMicError('REC_NOT_RECORDING', 'Recorder failed to start — tap to retry.');
    }
  }

  const startedAt = Date.now();

  // Single 80ms (~12 FPS) loop: elapsedSec ALWAYS ticks first; prefers real PCM RMS over AnalyserNode!
  const timer = window.setInterval(() => {
    if (finished) return;
    const now = Date.now();
    const elapsedSec = Math.min(maxDurationSec, Math.max(0, (now - startedAt) / 1000));

    const pcmHealthy = sawAnyPcmData && pcmMaxAbs > 0.0005;
    let rms = 0;
    if (pcmHealthy) {
      rms = pcmLatestRms;
    } else if (analyser && timeBuf && !analyserFailed) {
      try {
        if (audioCtx && (audioCtx.state as string) !== 'running' && (audioCtx.state as string) !== 'closed') {
          audioCtx.resume().catch(() => {});
        }
        analyser.getByteTimeDomainData(timeBuf);
        let sum = 0;
        for (let i = 0; i < timeBuf.length; i += 1) {
          const delta = timeBuf[i] - 128;
          if (delta > 1 || delta < -1) sawAnySampleDelta = true;
          const n = delta / 128;
          sum += n * n;
        }
        rms = Math.sqrt(sum / timeBuf.length);
      } catch {
        analyserFailed = true;
        rms = 0;
      }
    }

    const meterHealthy =
      pcmHealthy ||
      Boolean(analyser && !analyserFailed && (!audioCtx || audioCtx.state === 'running') && sawAnySampleDelta);

    if (meterHealthy) {
      const targetLevel = Math.min(1, Math.pow(Math.min(1, rms * 10.5), 0.78));
      liveLevel =
        targetLevel > liveLevel
          ? liveLevel * 0.25 + targetLevel * 0.75
          : liveLevel * 0.65 + targetLevel * 0.35;

      isSpeaking = rms >= VOX_RMS_SPEECH_THRESHOLD;
      if (analyserRmsSamples.length < 250 && !pcmHealthy) {
        analyserRmsSamples.push({ t: now, rms, dtMs: VOX_VAD_SAMPLE_MS });
      }
      if (isSpeaking) {
        if (!pcmHealthy) {
          if (firstVoicedAt === null) firstVoicedAt = now;
          lastVoicedAt = now;
          voicedMs += VOX_VAD_SAMPLE_MS;
        }
        silenceMs = 0;
      } else {
        silenceMs += VOX_VAD_SAMPLE_MS;
      }
    } else if (elapsedSec < 1.0) {
      // Subtle low shimmer while WebKit AudioContext initializes — never impersonates live speech
      liveLevel = 0.08 + 0.03 * Math.abs(Math.sin(elapsedSec * 3.5));
      isSpeaking = false;
      silenceMs = 0;
    } else {
      // Stop fake animation if no real audio samples arrived after 1.0s so dead mic is obvious
      liveLevel = 0.02;
      isSpeaking = false;
      silenceMs += VOX_VAD_SAMPLE_MS;
    }

    const silenceAlert =
      (meterHealthy && silenceMs >= VOX_SILENCE_ALERT_MS) ||
      (!meterHealthy && elapsedSec >= 1.5);
    const shownVoicedMs = pcmHealthy ? Math.round(pcmVoicedMs) : voicedMs;

    // Throttle React setState to ~150ms OR immediately on speaking/alert flip so timer always moves smoothly
    if (
      now - lastEmitMs >= 150 ||
      isSpeaking !== lastSpeakingEmitted ||
      silenceAlert !== lastAlertEmitted
    ) {
      lastEmitMs = now;
      lastSpeakingEmitted = isSpeaking;
      lastAlertEmitted = silenceAlert;
      onTick({
        isRecording: true,
        elapsedSec,
        liveLevel,
        isSpeaking,
        voicedMs: shownVoicedMs,
        silenceMs,
        silenceAlert,
        liveTranscript: '',
        sttSupported: false,
      });
    }
  }, VOX_VAD_SAMPLE_MS);

  const stop = async (): Promise<VoiceCaptureResult> => {
    if (finished) {
      return {
        audioBlob: null,
        audioMimeType: preferredMime,
        durationSec: 0,
        speechSpanSec: 0,
        voicedMs: 0,
        transcript: '',
        metrics: buildLightAcousticMetrics(0, 0, 0, 0),
        usedClonedTrack,
        captureBackend,
        capturePath,
        pcmMaxAbs,
      };
    }
    finished = true;
    window.clearInterval(timer);
    const durationSec = Math.min(maxDurationSec, Math.max(0.1, (Date.now() - startedAt) / 1000));
    const ctxStateBeforeClose = audioCtx?.state || 'none';

    let blob: Blob | null = null;
    if (captureBackend === 'media_recorder' && recorder) {
      const activeRec = recorder;
      if (activeRec.state !== 'inactive') {
        blob = await new Promise<Blob | null>((resolve) => {
          const safetyTimer = window.setTimeout(() => {
            if (resolveStop) {
              resolveStop = null;
              const actualMime = activeRec.mimeType || preferredMime || 'audio/webm';
              resolve(chunks.length > 0 ? new Blob(chunks, { type: actualMime }) : null);
            }
          }, 1500);
          resolveStop = (b) => {
            window.clearTimeout(safetyTimer);
            resolve(b);
          };
          try {
            if (typeof activeRec.requestData === 'function' && activeRec.state === 'recording') {
              try {
                activeRec.requestData();
              } catch {
                // ignore unsupported requestData
              }
            }
            activeRec.stop();
          } catch {
            window.clearTimeout(safetyTimer);
            resolveStop = null;
            resolve(chunks.length > 0 ? new Blob(chunks, { type: preferredMime }) : null);
          }
        });
      } else if (chunks.length > 0) {
        blob = new Blob(chunks, { type: activeRec.mimeType || preferredMime });
      }
    }

    // Seamless Dual-Path WAV Safety Net: if MediaRecorder produced 0/tiny bytes or errored,
    // encode the already-captured raw PCM buffer into <=245KB mono 16-bit audio/wav!
    let finalMime = blob?.type || recorder?.mimeType || preferredMime;
    const pcmHealthy = sawAnyPcmData && pcmMaxAbs > 0.0005;
    if (
      (captureBackend === 'pcm_wav' || recorderErrored || !blob || blob.size < VOX_MIN_AUDIO_BYTES) &&
      pcmChunks.length > 0 &&
      pcmMaxAbs > 0.0005
    ) {
      const wav = encodePcm16Wav(pcmChunks, pcmSampleRate);
      blob = wav.blob;
      finalMime = 'audio/wav';
      captureBackend = 'pcm_wav';
      recorderErrored = false;
    }

    const blobSize = blob?.size || 0;
    const analyserUnreliable =
      !analyser ||
      analyserFailed ||
      ctxStateBeforeClose !== 'running' ||
      (!sawAnySampleDelta && blobSize >= 3500 && durationSec >= 0.55);

    const adaptiveSamples = pcmHealthy ? pcmRmsSamples : sawAnySampleDelta ? analyserRmsSamples : [];
    const adaptive = adaptiveSamples.length >= 3
      ? computeAdaptiveSpeechBounds(adaptiveSamples, durationSec)
      : null;

    const finalVoicedMs = pcmHealthy
      ? Math.round(adaptive ? adaptive.voicedMs : pcmVoicedMs)
      : recorderErrored
      ? 0
      : analyserUnreliable
      ? blobSize >= VOX_MIN_AUDIO_BYTES && durationSec >= 0.5
        ? Math.round(durationSec * 1000)
        : 0
      : adaptive
      ? adaptive.voicedMs
      : voicedMs;

    const speechSpanSec = pcmHealthy
      ? adaptive && adaptive.speechSpanSec > 0
        ? adaptive.speechSpanSec
        : computeSpeechSpanSec(pcmFirstVoicedAt, pcmLastVoicedAt, durationSec)
      : analyserUnreliable
      ? Number(durationSec.toFixed(2))
      : adaptive && adaptive.speechSpanSec > 0
      ? adaptive.speechSpanSec
      : computeSpeechSpanSec(firstVoicedAt, lastVoicedAt, durationSec);

    const anyLiveSampleDelta = Boolean(pcmHealthy || sawAnySampleDelta);

    const finalPcmMaxAbs = pcmMaxAbs;
    const avgVoicedRms = pcmVoicedFrames > 0 ? pcmVoicedRmsSum / pcmVoicedFrames : 0;
    const computedDbfs = avgVoicedRms > 0.0005 ? 20 * Math.log10(avgVoicedRms) : -65;
    // Ignore trailing silence counted after the last spoken word when reporting hesitation pauses
    const internalLongPauses =
      pcmPauseCounted && pcmLongPauseCount > 0 ? pcmLongPauseCount - 1 : pcmLongPauseCount;
    cleanupHardware();
    const metrics = buildLightAcousticMetrics(
      durationSec,
      speechSpanSec,
      finalVoicedMs,
      blobSize,
      pcmHealthy
        ? {
            longPauseCount: internalLongPauses,
            avgRmsDbfs: computedDbfs,
            peakRms: pcmPeakRms,
          }
        : undefined
    );

    onTick({
      isRecording: false,
      elapsedSec: durationSec,
      liveLevel: 0,
      isSpeaking: false,
      voicedMs: finalVoicedMs,
      silenceMs: 0,
      silenceAlert: false,
      liveTranscript: '',
      sttSupported: false,
    });

    return {
      audioBlob: blob,
      audioMimeType: finalMime,
      durationSec,
      speechSpanSec,
      voicedMs: finalVoicedMs,
      transcript: '',
      metrics,
      usedClonedTrack,
      captureBackend,
      capturePath,
      pcmMaxAbs: finalPcmMaxAbs,
      noiseFloorRms: adaptive?.noiseFloorRms,
      snrDb: adaptive?.snrDb,
      sawAnySampleDelta: anyLiveSampleDelta,
    };
  };

  const cancel = () => {
    if (finished) return;
    finished = true;
    window.clearInterval(timer);
    resolveStop = null;
    chunks.length = 0;
    try {
      if (recorder && recorder.state !== 'inactive') recorder.stop();
    } catch {
      // ignore
    }
    cleanupHardware();
    onTick({
      isRecording: false,
      elapsedSec: 0,
      liveLevel: 0,
      isSpeaking: false,
      voicedMs: 0,
      silenceMs: 0,
      silenceAlert: false,
      liveTranscript: '',
      sttSupported: false,
    });
  };

  return {
    getLiveLevel: () => liveLevel,
    getElapsedSec: () => Math.min(maxDurationSec, Math.max(0, (Date.now() - startedAt) / 1000)),
    isSpeakingNow: () => isSpeaking,
    stop,
    cancel,
  };
}
