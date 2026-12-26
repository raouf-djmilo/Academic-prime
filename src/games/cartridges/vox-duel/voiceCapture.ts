// Zero-Heat MediaRecorder + Ultra-Light RMS VAD Audio Capture (Revision 32)
// - ZERO SpeechRecognition (fixes iOS WKWebView conflict & empty/stuttering transcripts)
// - ZERO F0 pitch estimation, ZERO BiquadFilter, ZERO 120Hz rAF
// - Temporary AnalyserNode(fftSize=256) sampled every 80ms (~12 FPS, <0.1% CPU) ONLY while recording
//   * Powers real live waveform bars (moves only with actual mic energy)
//   * Triggers immediate Silence Alert after 2.5s of rms < 0.015
//   * Tracks firstVoicedAt/lastVoicedAt for accurate Speech Span WPM (trims leading/trailing silence ONLY)
// - Critical iOS 1v1 rule: clones live WebRTC track & forces clonedTrack.enabled = true on clone only;
//   stops cloned track & closes temporary AudioContext immediately on stop/cancel.
// - Pre-Upload Audio Integrity Gate: requires blob >= 2000 bytes AND voicedMs >= 450ms.
import type { AcousticMetricsInput } from './types';

export const VOX_MAX_RECORD_SEC = 12;
export const VOX_TARGET_BITRATE_BPS = 20_000;
export const VOX_VAD_SAMPLE_MS = 80;
export const VOX_RMS_SPEECH_THRESHOLD = 0.015;
export const VOX_SILENCE_ALERT_MS = 2500;
export const VOX_MIN_AUDIO_BYTES = 2000;
export const VOX_MIN_VOICED_MS = 450;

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
}

export interface VoiceCaptureController {
  getLiveLevel: () => number;
  isSpeakingNow: () => boolean;
  stop: () => Promise<VoiceCaptureResult>;
  cancel: () => void;
}

function isIosOrWebKit(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && 'ontouchend' in document);
}

export function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return isIosOrWebKit() ? 'audio/mp4' : 'audio/webm';
  }
  const candidates = isIosOrWebKit()
    ? ['audio/mp4', 'audio/aac', 'audio/webm;codecs=opus', 'audio/webm']
    : ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // ignore unsupported probe
    }
  }
  return isIosOrWebKit() ? 'audio/mp4' : 'audio/webm';
}

export function isCapturedAudioValid(result: {
  audioBlob: Blob | null;
  voicedMs?: number;
  metrics?: AcousticMetricsInput;
}): { ok: boolean; reason: string | null } {
  const bytes = result.audioBlob?.size ?? 0;
  const voiced = Number(result.voicedMs ?? (result.metrics?.voicedSec ?? 0) * 1000);
  if (bytes < VOX_MIN_AUDIO_BYTES || voiced < VOX_MIN_VOICED_MS) {
    return {
      ok: false,
      reason: 'No voice captured — tap to record again.',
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

function buildLightAcousticMetrics(
  durationSec: number,
  speechSpanSec: number,
  voicedMs: number,
  byteSize: number
): AcousticMetricsInput {
  const safeDur = Number(Math.max(0, durationSec).toFixed(2));
  const safeSpan = Number(Math.max(0, speechSpanSec).toFixed(2));
  const safeVoicedSec = Number(Math.max(0, voicedMs / 1000).toFixed(2));
  const hasAudio = safeDur >= 0.45 && byteSize >= VOX_MIN_AUDIO_BYTES && voicedMs >= VOX_MIN_VOICED_MS;
  return {
    durationSec: safeDur,
    activeSpeechSec: hasAudio ? (safeSpan >= 0.5 ? safeSpan : safeDur) : 0,
    voicedSec: safeVoicedSec,
    longPauseCount: 0,
    pauseRatio:
      safeSpan > 0
        ? Number(Math.max(0, Math.min(1, 1 - safeVoicedSec / safeSpan)).toFixed(2))
        : 1,
    avgRmsDbfs: hasAudio ? -20 : -65,
    peakRms: hasAudio ? 0.15 : 0,
    estimatedSyllables: 0,
    pitchF0Samples: [],
  };
}

export async function startVoxVoiceCapture(params: {
  cloneLocalMicTrack: () => MediaStreamTrack | null;
  onTick: (snap: VoiceCaptureSnapshot) => void;
  maxDurationSec?: number;
}): Promise<VoiceCaptureController> {
  const { cloneLocalMicTrack, onTick } = params;
  const maxDurationSec = Math.min(
    VOX_MAX_RECORD_SEC,
    Math.max(2, params.maxDurationSec ?? VOX_MAX_RECORD_SEC)
  );

  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Audio recording is unavailable on this device.');
  }

  let stream: MediaStream | null = null;
  let ownedTracks: MediaStreamTrack[] = [];
  let usedClonedTrack = false;

  // 1) In 1v1 with an active WebRTC mic track, ALWAYS clone it & force enabled=true on clone only
  const cloned = cloneLocalMicTrack();
  if (cloned) {
    cloned.enabled = true;
    stream = new MediaStream([cloned]);
    ownedTracks = [cloned];
    usedClonedTrack = true;
  } else if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
      video: false,
    });
    ownedTracks = stream.getTracks();
  } else {
    throw new Error('Microphone is unavailable in this browser.');
  }

  // 2) Ultra-light temporary AnalyserNode(fftSize=256) strictly for 80ms RMS VAD (zero F0, zero filter)
  let audioCtx: AudioContext | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let analyser: AnalyserNode | null = null;
  let timeBuf: Uint8Array<ArrayBuffer> | null = null;
  try {
    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtxCtor && stream) {
      audioCtx = new AudioCtxCtor();
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      sourceNode = audioCtx.createMediaStreamSource(stream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.25;
      sourceNode.connect(analyser);
      timeBuf = new Uint8Array(new ArrayBuffer(analyser.fftSize));
    }
  } catch {
    audioCtx = null;
    analyser = null;
    timeBuf = null;
  }

  const preferredMime = pickSupportedAudioMime();
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, {
      mimeType: preferredMime,
      audioBitsPerSecond: VOX_TARGET_BITRATE_BPS,
    });
  } catch {
    try {
      recorder = new MediaRecorder(stream, { audioBitsPerSecond: VOX_TARGET_BITRATE_BPS });
    } catch {
      recorder = new MediaRecorder(stream);
    }
  }

  const chunks: Blob[] = [];
  let resolveStop: ((blob: Blob | null) => void) | null = null;
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };
  recorder.onstop = () => {
    const actualMime = recorder.mimeType || preferredMime || 'audio/webm';
    const blob = chunks.length > 0 ? new Blob(chunks, { type: actualMime }) : null;
    if (resolveStop) {
      const fn = resolveStop;
      resolveStop = null;
      fn(blob);
    }
  };
  recorder.onerror = () => {
    if (resolveStop) {
      const fn = resolveStop;
      resolveStop = null;
      fn(null);
    }
  };

  const startedAt = Date.now();
  let finished = false;
  let liveLevel = 0;
  let isSpeaking = false;
  let voicedMs = 0;
  let silenceMs = 0;
  let firstVoicedAt: number | null = null;
  let lastVoicedAt: number | null = null;
  let lastEmitMs = 0;
  let lastSpeakingEmitted = false;
  let lastAlertEmitted = false;

  const cleanupHardware = () => {
    liveLevel = 0;
    isSpeaking = false;
    try {
      sourceNode?.disconnect();
    } catch {
      // ignore
    }
    sourceNode = null;
    analyser = null;
    timeBuf = null;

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

  // Start MediaRecorder with 400ms slices so iOS Safari flushes chunks reliably
  recorder.start(400);

  // Single 80ms (~12 FPS) RMS VAD loop: drives real waveform via ref + throttled React state
  const timer = window.setInterval(() => {
    if (finished) return;
    const now = Date.now();
    const elapsedSec = Math.min(maxDurationSec, (now - startedAt) / 1000);

    let rms = 0;
    if (analyser && timeBuf) {
      analyser.getByteTimeDomainData(timeBuf);
      let sum = 0;
      for (let i = 0; i < timeBuf.length; i += 1) {
        const n = (timeBuf[i] - 128) / 128;
        sum += n * n;
      }
      rms = Math.sqrt(sum / timeBuf.length);
    }

    const targetLevel = Math.min(1, Math.pow(Math.min(1, rms * 10.5), 0.78));
    liveLevel =
      targetLevel > liveLevel ? liveLevel * 0.25 + targetLevel * 0.75 : liveLevel * 0.65 + targetLevel * 0.35;

    isSpeaking = rms >= VOX_RMS_SPEECH_THRESHOLD;
    if (isSpeaking) {
      if (firstVoicedAt === null) firstVoicedAt = now;
      lastVoicedAt = now;
      voicedMs += VOX_VAD_SAMPLE_MS;
      silenceMs = 0;
    } else {
      silenceMs += VOX_VAD_SAMPLE_MS;
    }
    const silenceAlert = silenceMs >= VOX_SILENCE_ALERT_MS;

    // Throttle React setState to ~240ms OR immediately on speaking/alert flip
    if (
      now - lastEmitMs >= 240 ||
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
        voicedMs,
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
      };
    }
    finished = true;
    window.clearInterval(timer);
    const durationSec = Math.min(maxDurationSec, Math.max(0.1, (Date.now() - startedAt) / 1000));

    let blob: Blob | null = null;
    if (recorder.state !== 'inactive') {
      blob = await new Promise<Blob | null>((resolve) => {
        const safetyTimer = window.setTimeout(() => {
          if (resolveStop) {
            resolveStop = null;
            const actualMime = recorder.mimeType || preferredMime || 'audio/webm';
            resolve(chunks.length > 0 ? new Blob(chunks, { type: actualMime }) : null);
          }
        }, 1200);
        resolveStop = (b) => {
          window.clearTimeout(safetyTimer);
          resolve(b);
        };
        try {
          recorder.stop();
        } catch {
          window.clearTimeout(safetyTimer);
          resolveStop = null;
          resolve(chunks.length > 0 ? new Blob(chunks, { type: preferredMime }) : null);
        }
      });
    } else if (chunks.length > 0) {
      blob = new Blob(chunks, { type: recorder.mimeType || preferredMime });
    }

    const finalVoicedMs = analyser ? voicedMs : Math.round(durationSec * 1000);
    const speechSpanSec = analyser
      ? computeSpeechSpanSec(firstVoicedAt, lastVoicedAt, durationSec)
      : Number(durationSec.toFixed(2));
    cleanupHardware();
    const audioMimeType = blob?.type || recorder.mimeType || preferredMime;
    const metrics = buildLightAcousticMetrics(durationSec, speechSpanSec, finalVoicedMs, blob?.size || 0);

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
      audioMimeType,
      durationSec,
      speechSpanSec,
      voicedMs: finalVoicedMs,
      transcript: '',
      metrics,
      usedClonedTrack,
    };
  };

  const cancel = () => {
    if (finished) return;
    finished = true;
    window.clearInterval(timer);
    resolveStop = null;
    chunks.length = 0;
    try {
      if (recorder.state !== 'inactive') recorder.stop();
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
    isSpeakingNow: () => isSpeaking,
    stop,
    cancel,
  };
}
