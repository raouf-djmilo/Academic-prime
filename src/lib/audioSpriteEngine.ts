// Leak-proof Web Audio Sprite + Acoustic DSP Engine (iOS WKWebView safe).
//
// Physics & reliability invariants:
// 1. Lazy single-voice decode: sprite MP3 is fetched with `?v=<spriteHash>`
//    cache-busting ONLY when the user launches an Infinite Drill.
// 2. Single reused AudioContext across the whole drill session; closed ONLY on
//    dispose() (modal exit) or visibilitychange (background).
// 3. Zero pitch distortion pacing: playbackRate clamped strictly to [0.96, 1.05],
//    while `gapScale` adjusts inter-token cadence naturally.
// 4. Exact RMS-normalized SNR mixing:
//      g_noise = (RMS_speech / RMS_noise) * 10^(-SNR_dB / 20)
//    with 4s crossfaded pink-noise buffer, 200 ms fade-in/out, and a
//    DynamicsCompressorNode soft limiter guarding peak output.
// 5. Feedforward-only Hall early reflection (45 ms delay + 2.8 kHz lowpass tap,
//    zero feedback loop).

import manifestRaw from '../data/audioSpriteManifest.json';

export type AcousticChannelMode = 'studio' | 'phone' | 'hall';
export type NoisePreset = 'clean' | 'cafe' | 'station';

export interface SpriteToken {
  shard: string;
  pauseAfterMs?: number;
}

export interface SpriteManifest {
  version: number;
  voice: string;
  accentCode: string;
  audioUrl: string;
  spriteHash: string;
  sampleRate: number;
  bitrate: string;
  totalSec: number;
  sizeKb: number;
  shardCount: number;
  speechRms: number;
  shards: Record<string, [number, number]>;
}

export interface SpritePlayOptions {
  channel?: AcousticChannelMode;
  noisePreset?: NoisePreset;
  snrDb?: number;
  playbackRate?: number; // clamped to [0.96, 1.05] to avoid pitch distortion
  gapScale?: number; // scales inter-token silence pauses [0.65, 1.45]
  onEnded?: () => void;
}

export const SPRITE_MANIFEST = manifestRaw as unknown as SpriteManifest;

export const NOISE_PRESET_SNR_DB: Record<NoisePreset, number> = {
  clean: 24,
  cafe: 15,
  station: 10,
};

/**
 * Exact RMS-normalized SNR gain equation.
 * Both RMS_speech (active frames only) and RMS_noise must be > 0.
 */
export function computeNoiseGain(speechRms: number, noiseRms: number, snrDb: number): number {
  if (!Number.isFinite(speechRms) || !Number.isFinite(noiseRms) || speechRms <= 0 || noiseRms <= 0) {
    return 0;
  }
  const linearRatio = Math.pow(10, -snrDb / 20);
  return Math.min(0.85, (speechRms / noiseRms) * linearRatio);
}

export function getSpriteUrl(manifest: SpriteManifest = SPRITE_MANIFEST): string {
  const sep = manifest.audioUrl.includes('?') ? '&' : '?';
  return `${manifest.audioUrl}${sep}v=${manifest.spriteHash}`;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function configureIosAudioSession(): void {
  try {
    const nav = navigator as Navigator & { audioSession?: { type?: string } };
    if (nav.audioSession && nav.audioSession.type !== 'playback') {
      nav.audioSession.type = 'playback';
    }
  } catch {
    // Older iOS / non-WebKit engines ignore audioSession safely
  }
}

/**
 * Builds a 4-second looping pink noise AudioBuffer using Paul Kellet's filter
 * with a 250 ms equal-power crossfade at the seam, and returns its exact RMS.
 */
function buildPinkNoiseBuffer(ctx: AudioContext): { buffer: AudioBuffer; rms: number } {
  const sr = ctx.sampleRate;
  const durationSec = 4;
  const fadeSamples = Math.min(Math.floor(sr * 0.25), Math.floor((sr * durationSec) / 4));
  const totalLen = sr * durationSec + fadeSamples;
  const temp = new Float32Array(totalLen);

  // Deterministic LCG so noise timbre is reproducible across devices
  let seed = 0x51a7b3c9;
  const nextWhite = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < totalLen; i++) {
    const white = nextWhite();
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    temp[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
    b6 = white * 0.115926;
  }

  const loopLen = sr * durationSec;
  const buffer = ctx.createBuffer(1, loopLen, sr);
  const out = buffer.getChannelData(0);

  let sumSq = 0;
  for (let i = 0; i < loopLen; i++) {
    let sample = temp[i];
    if (i < fadeSamples) {
      const t = i / fadeSamples;
      const tail = temp[loopLen + i];
      sample = sample * Math.sin(t * Math.PI * 0.5) + tail * Math.cos(t * Math.PI * 0.5);
    }
    out[i] = sample;
    sumSq += sample * sample;
  }

  return { buffer, rms: Math.sqrt(sumSq / loopLen) };
}

class AudioSpriteEngine {
  private ctx: AudioContext | null = null;
  private spriteBuffer: AudioBuffer | null = null;
  private loadPromise: Promise<AudioBuffer> | null = null;
  private noiseCache: { buffer: AudioBuffer; rms: number } | null = null;
  private activeSources: AudioScheduledSourceNode[] = [];
  private activeNodes: AudioNode[] = [];
  private endTimerId: number | null = null;
  private activeNoiseGain: GainNode | null = null;
  private playbackToken = 0;

  private ensureContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.noiseCache = null;
    }
    return this.ctx;
  }

  public isReady(): boolean {
    return Boolean(this.spriteBuffer);
  }

  /**
   * Ensures AudioContext is resumed inside a user gesture and the versioned
   * MP3 sprite is fetched + decoded once per active session.
   */
  public async preload(): Promise<void> {
    configureIosAudioSession();
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (this.spriteBuffer) return;
    if (!this.loadPromise) {
      const url = getSpriteUrl(SPRITE_MANIFEST);
      this.loadPromise = fetch(url, { cache: 'default' })
        .then((res) => {
          if (!res.ok) throw new Error(`Sprite fetch failed (${res.status})`);
          return res.arrayBuffer();
        })
        .then((arr) => ctx.decodeAudioData(arr))
        .then((decoded) => {
          this.spriteBuffer = decoded;
          this.loadPromise = null;
          return decoded;
        })
        .catch((err) => {
          this.loadPromise = null;
          throw err;
        });
    }
    await this.loadPromise;
  }

  /**
   * Stops any currently playing utterance cleanly while keeping AudioContext
   * alive for reuse across the session.
   */
  public stop(): void {
    this.playbackToken += 1;
    if (this.endTimerId !== null) {
      window.clearTimeout(this.endTimerId);
      this.endTimerId = null;
    }
    const ctx = this.ctx;
    if (this.activeNoiseGain && ctx && ctx.state === 'running') {
      try {
        const now = ctx.currentTime;
        this.activeNoiseGain.gain.cancelScheduledValues(now);
        this.activeNoiseGain.gain.setValueAtTime(this.activeNoiseGain.gain.value, now);
        this.activeNoiseGain.gain.linearRampToValueAtTime(0.0001, now + 0.08);
      } catch {
        // ignore
      }
    }
    this.activeNoiseGain = null;

    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
      try {
        src.disconnect();
      } catch {
        // ignore
      }
    }
    for (const node of this.activeNodes) {
      try {
        node.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeSources = [];
    this.activeNodes = [];
  }

  /**
   * Full cleanup on modal exit or visibilitychange(hidden): releases decoded
   * AudioBuffer RAM and closes AudioContext.
   */
  public dispose(): void {
    this.stop();
    this.spriteBuffer = null;
    this.loadPromise = null;
    this.noiseCache = null;
    if (this.ctx) {
      const closing = this.ctx;
      this.ctx = null;
      closing.close().catch(() => {});
    }
  }

  public async playSequence(tokens: SpriteToken[], opts: SpritePlayOptions = {}): Promise<void> {
    if (!tokens.length) return;
    this.stop();
    const myToken = this.playbackToken;

    await this.preload();
    if (myToken !== this.playbackToken) return;

    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (myToken !== this.playbackToken || !this.spriteBuffer) return;

    const spriteBuf = this.spriteBuffer;
    const rate = clamp(opts.playbackRate ?? 1.0, 0.96, 1.05);
    const gapScale = clamp(opts.gapScale ?? 1.0, 0.65, 1.45);
    const channel: AcousticChannelMode = opts.channel ?? 'studio';
    const snrDb = opts.snrDb ?? NOISE_PRESET_SNR_DB[opts.noisePreset ?? 'clean'];

    // Master output limiter (prevents clipping on mobile speakers)
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.12;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.96;
    limiter.connect(masterGain);
    masterGain.connect(ctx.destination);
    this.activeNodes.push(limiter, masterGain);

    // Speech bus -> Acoustic Channel DSP
    const speechBus = ctx.createGain();
    speechBus.gain.value = 1.0;
    this.activeNodes.push(speechBus);

    if (channel === 'phone') {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 300;
      hp.Q.value = 0.707;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3400;
      lp.Q.value = 0.707;
      // Mild +2 dB compensation after band-limiting phone speech
      const makeup = ctx.createGain();
      makeup.gain.value = 1.24;
      speechBus.connect(hp);
      hp.connect(lp);
      lp.connect(makeup);
      makeup.connect(limiter);
      this.activeNodes.push(hp, lp, makeup);
    } else if (channel === 'hall') {
      // Feedforward single early-reflection tap (zero feedback instability)
      const dry = ctx.createGain();
      dry.gain.value = 0.95;
      const delay = ctx.createDelay(0.15);
      delay.delayTime.value = 0.045;
      const damp = ctx.createBiquadFilter();
      damp.type = 'lowpass';
      damp.frequency.value = 2800;
      damp.Q.value = 0.7;
      const wet = ctx.createGain();
      wet.gain.value = 0.12;

      speechBus.connect(dry);
      dry.connect(limiter);
      speechBus.connect(delay);
      delay.connect(damp);
      damp.connect(wet);
      wet.connect(limiter);
      this.activeNodes.push(dry, delay, damp, wet);
    } else {
      speechBus.connect(limiter);
    }

    const noiseLeadSec = 0.22;
    const noiseTailSec = 0.24;
    let cursor = ctx.currentTime + 0.06 + noiseLeadSec;
    const firstSpeechStart = cursor;

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      const bounds = SPRITE_MANIFEST.shards[tok.shard];
      if (!bounds) continue;
      const [startMs, endMs] = bounds;
      const offsetSec = Math.max(0, startMs / 1000);
      const durSec = Math.max(0.04, (endMs - startMs) / 1000);
      const playedDur = durSec / rate;

      const src = ctx.createBufferSource();
      src.buffer = spriteBuf;
      src.playbackRate.value = rate;

      const fadeGain = ctx.createGain();
      const fadeSec = Math.min(0.012, Math.max(0.004, playedDur * 0.18));
      fadeGain.gain.setValueAtTime(0.0001, cursor);
      fadeGain.gain.linearRampToValueAtTime(1.0, cursor + fadeSec);
      fadeGain.gain.setValueAtTime(1.0, Math.max(cursor + fadeSec, cursor + playedDur - fadeSec));
      fadeGain.gain.linearRampToValueAtTime(0.0001, cursor + playedDur);

      src.connect(fadeGain);
      fadeGain.connect(speechBus);
      src.start(cursor, offsetSec, durSec);
      src.stop(cursor + playedDur + 0.01);

      this.activeSources.push(src);
      this.activeNodes.push(fadeGain);

      const basePauseMs = tok.pauseAfterMs ?? 75;
      const scaledPauseSec = (basePauseMs * gapScale) / 1000;
      cursor += playedDur + (i < tokens.length - 1 ? scaledPauseSec : 0);
    }

    const speechEnd = cursor;
    const noiseStart = Math.max(ctx.currentTime + 0.02, firstSpeechStart - noiseLeadSec);
    const noiseEnd = speechEnd + noiseTailSec;

    // RMS-normalized looping pink-noise bed with smooth 200 ms fade-in / 220 ms fade-out
    if (!this.noiseCache) {
      this.noiseCache = buildPinkNoiseBuffer(ctx);
    }
    const targetNoiseGain = computeNoiseGain(
      SPRITE_MANIFEST.speechRms,
      this.noiseCache.rms,
      snrDb
    );
    if (targetNoiseGain > 0.0005) {
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = this.noiseCache.buffer;
      noiseSrc.loop = true;

      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.0001, noiseStart);
      noiseGain.gain.linearRampToValueAtTime(targetNoiseGain, noiseStart + 0.20);
      noiseGain.gain.setValueAtTime(targetNoiseGain, Math.max(noiseStart + 0.21, speechEnd));
      noiseGain.gain.linearRampToValueAtTime(0.0001, noiseEnd);

      noiseSrc.connect(noiseGain);
      noiseGain.connect(limiter);
      noiseSrc.start(noiseStart);
      noiseSrc.stop(noiseEnd + 0.03);

      this.activeNoiseGain = noiseGain;
      this.activeSources.push(noiseSrc);
      this.activeNodes.push(noiseGain);
    }

    const totalWaitMs = Math.max(120, Math.ceil((noiseEnd - ctx.currentTime) * 1000) + 40);
    this.endTimerId = window.setTimeout(() => {
      if (myToken !== this.playbackToken) return;
      this.stop();
      opts.onEnded?.();
    }, totalWaitMs);
  }
}

export const audioSpriteEngine = new AudioSpriteEngine();
