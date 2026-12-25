// 100% Local Web Audio DSP + SpeechRecognition Capture for VoxDuel (Revision 25A.1)
// - ZERO network upload, ZERO Cloudflare AI, ZERO audio blob buffering.
// - Adaptive 50ms RMS/VAD with leading/trailing silence trimming -> accurate activeSpeechSec & WPM.
// - Internal pause continuity (>650ms), syllable nuclei counter, & Autocorrelation F0 pitch contour.
// - Exposes getLiveLevel() for zero-setState 120 FPS transform:scaleY DOM-ref waveform.
// - Strict hardware teardown: stops cloned/owned mic tracks & STT immediately on stop/cancel/unmount.
import { dedupeSpeechTranscript, estimatePitchF0Hz } from './speechScoring';
import { dedupeOverlapStutter } from './dpAlign';
import type { AcousticMetricsInput } from './types';

export interface VoiceCaptureSnapshot {
  isRecording: boolean;
  elapsedSec: number;
  liveLevel: number; // 0..1
  liveTranscript: string;
  sttSupported: boolean;
}

export interface VoiceCaptureResult {
  transcript: string;
  metrics: AcousticMetricsInput;
  usedClonedTrack: boolean;
}

export interface VoiceCaptureController {
  getLiveLevel: () => number;
  stop: () => Promise<VoiceCaptureResult>;
  cancel: () => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}
interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export async function startVoxVoiceCapture(params: {
  cloneLocalMicTrack: () => MediaStreamTrack | null;
  onTick: (snap: VoiceCaptureSnapshot) => void;
  maxDurationSec?: number;
}): Promise<VoiceCaptureController> {
  const { cloneLocalMicTrack, onTick, maxDurationSec = 18 } = params;

  let stream: MediaStream | null = null;
  let ownedTracks: MediaStreamTrack[] = [];
  let usedClonedTrack = false;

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

  const startedAt = Date.now();
  let audioCtx: AudioContext | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let bandpassNode: BiquadFilterNode | null = null;
  let analyser: AnalyserNode | null = null;
  let floatBuf: Float32Array<ArrayBuffer> | null = null;
  let byteBuf: Uint8Array<ArrayBuffer> | null = null;
  let sampleRate = 48000;

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx && stream) {
      audioCtx = new AudioCtx();
      sampleRate = audioCtx.sampleRate || 48000;
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      sourceNode = audioCtx.createMediaStreamSource(stream);
      // Light 300-3000Hz voice-band filter improves syllable nuclei & VAD on noisy mobile mics
      bandpassNode = audioCtx.createBiquadFilter();
      bandpassNode.type = 'bandpass';
      bandpassNode.frequency.value = 1100;
      bandpassNode.Q.value = 0.65;
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.15;
      sourceNode.connect(bandpassNode);
      bandpassNode.connect(analyser);
      floatBuf = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
      byteBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    }
  } catch {
    audioCtx = null;
    analyser = null;
  }

  // Live on-device SpeechRecognition (works on iOS Safari & Chrome)
  const SpeechCtor = getSpeechRecognitionCtor();
  let recognition: SpeechRecognitionLike | null = null;
  let finalTranscript = '';
  let interimTranscript = '';
  const sttSupported = Boolean(SpeechCtor);

  if (SpeechCtor) {
    try {
      recognition = new SpeechCtor();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'en-US';
      recognition.onresult = (ev) => {
        let nextFinal = '';
        let nextInterim = '';
        const startIdx = Math.max(0, Number.isFinite(ev.resultIndex) ? ev.resultIndex : 0);
        // Rebuild cleanly: keep confirmed final prefix & append only non-overlapping segments
        for (let i = 0; i < ev.results.length; i += 1) {
          const item = ev.results[i];
          const text = String(item?.[0]?.transcript || '').trim();
          if (!text) continue;
          if (item.isFinal) {
            nextFinal += (nextFinal ? ' ' : '') + text;
          } else if (i >= startIdx) {
            nextInterim += (nextInterim ? ' ' : '') + text;
          }
        }
        finalTranscript = dedupeSpeechTranscript(nextFinal);
        interimTranscript = dedupeSpeechTranscript(nextInterim);
      };
      recognition.onerror = () => {
        // graceful fallback to Acoustic Mode if STT drops
      };
      recognition.start();
    } catch {
      recognition = null;
    }
  }

  const SAMPLE_MS = 50;
  const LONG_PAUSE_FRAMES = 13; // 650ms internal silence threshold
  const rmsFrames: number[] = [];
  const pitchF0Samples: number[] = [];
  let peakRms = 0;
  let prevRms = 0;
  let risingPeak = false;
  let estimatedSyllables = 0;
  let liveLevel = 0;
  let lastTickEmit = 0;
  let tickCount = 0;
  let finished = false;

  const timer = window.setInterval(() => {
    if (finished) return;
    tickCount += 1;
    const elapsedSec = Math.min(maxDurationSec, (Date.now() - startedAt) / 1000);
    let rms = 0;

    if (analyser && floatBuf) {
      analyser.getFloatTimeDomainData(floatBuf);
      let sum = 0;
      for (let i = 0; i < floatBuf.length; i += 1) {
        sum += floatBuf[i] * floatBuf[i];
      }
      rms = Math.sqrt(sum / floatBuf.length);

      // Sample F0 pitch contour every ~150ms on clear voiced frames
      if (tickCount % 3 === 0 && rms >= 0.014 && pitchF0Samples.length < 60) {
        const f0 = estimatePitchF0Hz(floatBuf, sampleRate);
        if (f0 !== null) pitchF0Samples.push(f0);
      }
    } else if (analyser && byteBuf) {
      analyser.getByteTimeDomainData(byteBuf);
      let sum = 0;
      for (let i = 0; i < byteBuf.length; i += 1) {
        const n = (byteBuf[i] - 128) / 128;
        sum += n * n;
      }
      rms = Math.sqrt(sum / byteBuf.length);
    }

    rmsFrames.push(rms);
    if (rms > peakRms) peakRms = rms;

    // Simple syllable nuclei peak detector
    const sylFloor = Math.max(0.012, peakRms * 0.28);
    if (rms > prevRms && rms > sylFloor) {
      risingPeak = true;
    } else if (risingPeak && rms < prevRms * 0.86) {
      estimatedSyllables += 1;
      risingPeak = false;
    }
    prevRms = rms;

    // Smooth perceptual gain for live 120 FPS waveform bars
    const target = Math.min(1, Math.pow(Math.min(1, rms * 14), 0.72));
    liveLevel = target > liveLevel ? liveLevel * 0.35 + target * 0.65 : liveLevel * 0.8 + target * 0.2;

    const now = Date.now();
    if (now - lastTickEmit >= 120) {
      lastTickEmit = now;
      onTick({
        isRecording: true,
        elapsedSec,
        liveLevel,
        liveTranscript: dedupeSpeechTranscript(`${finalTranscript} ${interimTranscript}`),
        sttSupported,
      });
    }
  }, SAMPLE_MS);

  const cleanupHardware = () => {
    window.clearInterval(timer);
    liveLevel = 0;

    if (recognition) {
      const rec = recognition;
      recognition = null;
      rec.onresult = null;
      rec.onerror = null;
      try {
        rec.stop();
      } catch {
        try {
          rec.abort?.();
        } catch {
          // ignore
        }
      }
    }

    try {
      sourceNode?.disconnect();
      bandpassNode?.disconnect();
    } catch {
      // ignore
    }
    sourceNode = null;
    bandpassNode = null;
    analyser = null;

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

    if (audioCtx) {
      const ctx = audioCtx;
      audioCtx = null;
      ctx.close().catch(() => {});
    }
  };

  const computeFinalMetrics = (durationSec: number): AcousticMetricsInput => {
    if (rmsFrames.length === 0) {
      return {
        durationSec: Number(durationSec.toFixed(2)),
        activeSpeechSec: 0,
        voicedSec: 0,
        longPauseCount: 0,
        pauseRatio: 1,
        avgRmsDbfs: -65,
        peakRms: 0,
        estimatedSyllables: 0,
        pitchF0Samples: [],
      };
    }

    // Adaptive noise floor (lower threshold so quiet iOS mics never get falsely zeroed!)
    const sorted = rmsFrames.slice().sort((a, b) => a - b);
    const noiseFloor = sorted[Math.floor(sorted.length * 0.15)] || 0;
    const vadThreshold = Math.max(0.008, Math.min(0.022, Math.max(noiseFloor * 2.1, peakRms * 0.2)));

    let firstIdx = -1;
    let lastIdx = -1;
    let voicedFrames = 0;

    for (let i = 0; i < rmsFrames.length; i += 1) {
      if (rmsFrames[i] >= vadThreshold) {
        voicedFrames += 1;
        if (firstIdx === -1) firstIdx = i;
        lastIdx = i;
      }
    }

    const frameSec = SAMPLE_MS / 1000;
    const voicedSec = voicedFrames * frameSec;
    const activeSpeechSec =
      firstIdx !== -1 && lastIdx >= firstIdx ? (lastIdx - firstIdx + 1) * frameSec : 0;

    let internalSilentFrames = 0;
    let currentSilence = 0;
    let longPauseCount = 0;
    if (firstIdx !== -1 && lastIdx > firstIdx) {
      for (let i = firstIdx; i <= lastIdx; i += 1) {
        if (rmsFrames[i] < vadThreshold) {
          internalSilentFrames += 1;
          currentSilence += 1;
          if (currentSilence === LONG_PAUSE_FRAMES) longPauseCount += 1;
        } else {
          currentSilence = 0;
        }
      }
    }
    const spanFrames = firstIdx !== -1 ? Math.max(1, lastIdx - firstIdx + 1) : 1;
    const pauseRatio = Math.min(1, internalSilentFrames / spanFrames);

    const avgRms = rmsFrames.reduce((a, b) => a + b, 0) / rmsFrames.length;
    const avgRmsDbfs = avgRms > 0.0001 ? 20 * Math.log10(avgRms) : -65;

    return {
      durationSec: Number(durationSec.toFixed(2)),
      activeSpeechSec: Number(activeSpeechSec.toFixed(2)),
      voicedSec: Number(voicedSec.toFixed(2)),
      longPauseCount,
      pauseRatio: Number(pauseRatio.toFixed(2)),
      avgRmsDbfs: Number(avgRmsDbfs.toFixed(1)),
      peakRms: Number(peakRms.toFixed(4)),
      estimatedSyllables,
      pitchF0Samples,
    };
  };

  const stop = async (): Promise<VoiceCaptureResult> => {
    if (finished) {
      return {
        transcript: `${finalTranscript} ${interimTranscript}`.trim(),
        metrics: computeFinalMetrics(0),
        usedClonedTrack,
      };
    }
    finished = true;
    const durationSec = Math.max(0.1, (Date.now() - startedAt) / 1000);
    // Give iOS WebKit STT 350ms flush drain to emit the trailing final word before teardown
    if (recognition) {
      try {
        recognition.stop();
      } catch {
        // ignore
      }
      await new Promise((r) => window.setTimeout(r, 350));
    }
    const transcript = dedupeOverlapStutter(
      dedupeSpeechTranscript(`${finalTranscript} ${interimTranscript}`)
    );
    cleanupHardware();

    const metrics = computeFinalMetrics(durationSec);
    onTick({
      isRecording: false,
      elapsedSec: durationSec,
      liveLevel: 0,
      liveTranscript: transcript,
      sttSupported,
    });

    return { transcript, metrics, usedClonedTrack };
  };

  const cancel = () => {
    if (finished) return;
    finished = true;
    cleanupHardware();
  };

  return {
    getLiveLevel: () => liveLevel,
    stop,
    cancel,
  };
}
