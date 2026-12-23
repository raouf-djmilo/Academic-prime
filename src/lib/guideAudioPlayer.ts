// Centralized Guidebook + Dual-Speed Studio Word Audio Player & AudioArbiter (Revision 14.5).
// Guarantees zero overlapping playback across Guidebook MP3 sprites,
// Web Audio procedural sprite engine, and Studio Tier-1 dual-speed word sprites.
//
// Studio Word Playback Physics:
// - Normal sprite (48 kbps mono 24 kHz, rate="-6%") loaded lazily on first word play
// - Slow sprite (40 kbps mono 24 kHz, syllable-adapted -28%/-24%/-20%) fetched lazily
//   ONLY on the first slow tap (0 B on boot!)
// - Raised-Cosine windowing: g(n) = 0.5 * (1 - cos(pi * n / N)), 15 ms in / 35 ms out
// - iOS WKWebView DAC Cold-Wake lead-in: 110 ms when idle > 2s or suspended, else 20 ms
// - Zero robotic speechSynthesis fallback in playWord / playWordSmart!

import guideManifestRaw from '../data/guideAudioManifest.json';
import lexManifestRaw from '../data/lexiconAudioManifest.json';
import { audioSpriteEngine } from './audioSpriteEngine';
import { speakText } from '../services/tgServerless';
import {
  TapModeState,
  WordPlaySpeedMode,
  computeRaisedCosineGain,
  getDacWakeLeadInSec,
  resolveTapMode,
} from './lexiconEngine';

export type GuideClipPlayState = 'idle' | 'loading' | 'playing';

export interface GuideAudioUnitEntry {
  audioUrl: string;
  spriteHash: string;
  totalSec: number;
  sizeKb: number;
  voice: string;
  clips: Record<string, [number, number]>;
}

interface LexiconAudioManifest {
  audioUrl: string;
  spriteHash: string;
  slowAudioUrl?: string;
  slowHash?: string;
  clips: Record<string, [number, number]>;
  slowClips?: Record<string, [number, number]>;
}

export interface PlayerSnapshot {
  key: string | null;
  state: GuideClipPlayState;
  wordMode: WordPlaySpeedMode;
  loadingSlow: boolean;
}

const GUIDE_MANIFEST = guideManifestRaw as unknown as Record<string, GuideAudioUnitEntry>;
const LEXICON_MANIFEST = lexManifestRaw as unknown as LexiconAudioManifest;

type Listener = (info: PlayerSnapshot) => void;

function buildCosineCurve(samples: number, fadeIn: boolean): Float32Array<ArrayBuffer> {
  const arr = new Float32Array(new ArrayBuffer(samples * 4));
  for (let i = 0; i < samples; i++) {
    const g = computeRaisedCosineGain(fadeIn ? i : samples - 1 - i, samples - 1);
    arr[i] = Math.max(0.0001, g);
  }
  return arr;
}

class GuideAudioPlayer {
  private audioEl: HTMLAudioElement | null = null;
  private loadedUnitId: string | null = null;
  private pollId: number | null = null;

  // Web Audio studio buffer state for Tier-1 normal & slow sprites
  private wordCtx: AudioContext | null = null;
  private normalBuffer: AudioBuffer | null = null;
  private slowBuffer: AudioBuffer | null = null;
  private normalFetchPromise: Promise<AudioBuffer> | null = null;
  private slowFetchPromise: Promise<AudioBuffer> | null = null;
  private activeWordSource: AudioBufferSourceNode | null = null;
  private activeWordGain: GainNode | null = null;
  private wordEndTimer: number | null = null;
  private lastWordEndMs = 0;

  // 2-Tap state machine
  private tapState: TapModeState = { lastLemma: null, lastMode: 'normal', lastTapMs: 0 };

  private activeKey: string | null = null;
  private activeState: GuideClipPlayState = 'idle';
  private activeWordMode: WordPlaySpeedMode = 'normal';
  private loadingSlow = false;
  private token = 0;
  private listeners = new Set<Listener>();

  public subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    fn({
      key: this.activeKey,
      state: this.activeState,
      wordMode: this.activeWordMode,
      loadingSlow: this.loadingSlow,
    });
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit(
    key: string | null,
    state: GuideClipPlayState,
    wordMode: WordPlaySpeedMode = this.activeWordMode,
    loadingSlow = false
  ): void {
    this.activeKey = key;
    this.activeState = state;
    this.activeWordMode = wordMode;
    this.loadingSlow = loadingSlow;
    this.listeners.forEach((fn) => fn({ key, state, wordMode, loadingSlow }));
  }

  private ensureWordContext(): { ctx: AudioContext; wasSuspended: boolean } {
    let wasSuspended = false;
    if (!this.wordCtx || this.wordCtx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.wordCtx = new AudioCtx();
      wasSuspended = true;
    } else if (this.wordCtx.state === 'suspended') {
      wasSuspended = true;
    }
    return { ctx: this.wordCtx, wasSuspended };
  }

  /** AudioArbiter: cancels any competing playback before starting a new clip. */
  public stop(): void {
    this.token += 1;
    if (this.pollId !== null) {
      window.clearInterval(this.pollId);
      this.pollId = null;
    }
    if (this.wordEndTimer !== null) {
      window.clearTimeout(this.wordEndTimer);
      this.wordEndTimer = null;
    }
    try {
      audioSpriteEngine.stop();
    } catch {
      // ignore
    }
    if (this.activeWordSource) {
      try {
        this.activeWordSource.stop();
      } catch {
        // already stopped
      }
      try {
        this.activeWordSource.disconnect();
      } catch {
        // ignore
      }
      this.activeWordSource = null;
    }
    if (this.activeWordGain) {
      try {
        this.activeWordGain.disconnect();
      } catch {
        // ignore
      }
      this.activeWordGain = null;
    }
    if (this.audioEl && !this.audioEl.paused) {
      this.audioEl.pause();
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (this.activeState !== 'idle' || this.activeKey !== null || this.loadingSlow) {
      this.emit(null, 'idle', this.activeWordMode, false);
    }
  }

  public dispose(): void {
    this.stop();
    if (this.audioEl) {
      this.audioEl.src = '';
      this.audioEl = null;
    }
    if (this.wordCtx) {
      this.wordCtx.close().catch(() => {});
      this.wordCtx = null;
    }
    this.normalBuffer = null;
    this.slowBuffer = null;
    this.normalFetchPromise = null;
    this.slowFetchPromise = null;
    this.loadedUnitId = null;
  }

  public hasWordAudio(lemma: string): boolean {
    const key = lemma.trim().toLowerCase();
    return Boolean(key && LEXICON_MANIFEST.clips && LEXICON_MANIFEST.clips[key]);
  }

  public hasSlowWordAudio(lemma: string): boolean {
    const key = lemma.trim().toLowerCase();
    return Boolean(
      key &&
        LEXICON_MANIFEST.slowAudioUrl &&
        LEXICON_MANIFEST.slowHash &&
        LEXICON_MANIFEST.slowClips?.[key]
    );
  }

  public getLastWordMode(lemma: string): WordPlaySpeedMode {
    const clean = lemma.trim().toLowerCase();
    if (
      this.tapState.lastLemma === clean &&
      Date.now() - this.tapState.lastTapMs <= 6000
    ) {
      return this.tapState.lastMode;
    }
    return 'normal';
  }

  private async loadSpriteBuffer(kind: WordPlaySpeedMode, ctx: AudioContext): Promise<AudioBuffer> {
    if (kind === 'normal' && this.normalBuffer) return this.normalBuffer;
    if (kind === 'slow' && this.slowBuffer) return this.slowBuffer;

    const existing = kind === 'normal' ? this.normalFetchPromise : this.slowFetchPromise;
    if (existing) return existing;

    const url =
      kind === 'slow' && LEXICON_MANIFEST.slowAudioUrl && LEXICON_MANIFEST.slowHash
        ? `${LEXICON_MANIFEST.slowAudioUrl}?v=${LEXICON_MANIFEST.slowHash}`
        : `${LEXICON_MANIFEST.audioUrl}?v=${LEXICON_MANIFEST.spriteHash}`;

    const promise = fetch(url, { cache: 'default' })
      .then((res) => {
        if (!res.ok) throw new Error(`Word sprite fetch failed (${res.status})`);
        return res.arrayBuffer();
      })
      .then((arr) => ctx.decodeAudioData(arr))
      .then((buf) => {
        if (kind === 'normal') {
          this.normalBuffer = buf;
          this.normalFetchPromise = null;
        } else {
          this.slowBuffer = buf;
          this.slowFetchPromise = null;
        }
        return buf;
      })
      .catch((err) => {
        if (kind === 'normal') this.normalFetchPromise = null;
        else this.slowFetchPromise = null;
        throw err;
      });

    if (kind === 'normal') this.normalFetchPromise = promise;
    else this.slowFetchPromise = promise;
    return promise;
  }

  /**
   * Duolingo 2-Tap neural word playback:
   * - Tap 1 -> normal (rate -6%, 48 kbps)
   * - Tap 2 (same word within 6s) -> slow (native neural slow sprite, 40 kbps lazy)
   * - Applies Raised-Cosine fade (15 ms in / 35 ms out) + iOS DAC wake lead-in (110 ms cold / 20 ms warm).
   * - Zero robotic speechSynthesis fallback!
   */
  public async playWordSmart(lemma: string, forcedMode?: WordPlaySpeedMode): Promise<WordPlaySpeedMode> {
    const clean = lemma.trim().toLowerCase();
    if (!clean || !this.hasWordAudio(clean)) return 'normal';

    const nowMs = Date.now();
    let mode: WordPlaySpeedMode = 'normal';
    if (forcedMode) {
      mode = forcedMode === 'slow' && this.hasSlowWordAudio(clean) ? 'slow' : 'normal';
      this.tapState = { lastLemma: clean, lastMode: mode, lastTapMs: nowMs };
    } else {
      const resolved = resolveTapMode(this.tapState, clean, nowMs);
      if (!resolved.play) return resolved.mode;
      mode = resolved.mode === 'slow' && this.hasSlowWordAudio(clean) ? 'slow' : 'normal';
      this.tapState = { ...resolved.nextState, lastMode: mode };
    }

    await this.playWordInternal(clean, mode);
    return mode;
  }

  public async playWord(lemma: string): Promise<void> {
    await this.playWordSmart(lemma);
  }

  private async playWordInternal(clean: string, mode: WordPlaySpeedMode): Promise<void> {
    const bounds =
      mode === 'slow'
        ? LEXICON_MANIFEST.slowClips?.[clean]
        : LEXICON_MANIFEST.clips?.[clean];
    if (!bounds) return;

    const fullKey = `word:${clean}`;
    this.stop();
    const myToken = this.token;
    const isSlowFetch = mode === 'slow' && !this.slowBuffer;
    this.emit(fullKey, 'loading', mode, isSlowFetch);

    try {
      try {
        const nav = navigator as Navigator & { audioSession?: { type?: string } };
        if (nav.audioSession && nav.audioSession.type !== 'playback') {
          nav.audioSession.type = 'playback';
        }
      } catch {
        // ignore older iOS
      }

      const { ctx, wasSuspended } = this.ensureWordContext();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      if (myToken !== this.token) return;

      const buf = await this.loadSpriteBuffer(mode, ctx);
      if (myToken !== this.token) return;

      const [startMs, endMs] = bounds;
      const offsetSec = Math.max(0, startMs / 1000);
      const durSec = Math.max(0.12, Math.min(buf.duration - offsetSec, (endMs - startMs) / 1000));

      const idleMs = Date.now() - this.lastWordEndMs;
      const leadInSec = getDacWakeLeadInSec(idleMs, wasSuspended);
      const startAt = ctx.currentTime + leadInSec;

      const src = ctx.createBufferSource();
      src.buffer = buf;

      const gain = ctx.createGain();
      const fadeInSec = Math.min(0.015, durSec * 0.25);
      const fadeOutSec = Math.min(0.035, durSec * 0.3);

      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.setValueCurveAtTime(buildCosineCurve(16, true), startAt, fadeInSec);
      const fadeOutStart = Math.max(startAt + fadeInSec, startAt + durSec - fadeOutSec);
      gain.gain.setValueAtTime(1.0, fadeOutStart);
      gain.gain.setValueCurveAtTime(buildCosineCurve(24, false), fadeOutStart, fadeOutSec);

      src.connect(gain);
      gain.connect(ctx.destination);

      this.activeWordSource = src;
      this.activeWordGain = gain;
      this.emit(fullKey, 'playing', mode, false);

      src.start(startAt, offsetSec, durSec);
      this.wordEndTimer = window.setTimeout(() => {
        if (myToken === this.token) {
          this.lastWordEndMs = Date.now();
          this.stop();
        }
      }, Math.ceil((leadInSec + durSec + 0.06) * 1000));
    } catch {
      if (myToken === this.token) {
        this.emit(null, 'idle', mode, false);
      }
    }
  }

  public async play(
    unitId: string,
    clipKey: string,
    fallbackText: string,
    speed: 0.85 | 1.0 = 1.0
  ): Promise<void> {
    const fullKey = `${unitId}:${clipKey}`;
    if (this.activeKey === fullKey && (this.activeState === 'playing' || this.activeState === 'loading')) {
      this.stop();
      return;
    }

    this.stop();
    const myToken = this.token;
    this.emit(fullKey, 'loading', this.activeWordMode, false);

    const entry = GUIDE_MANIFEST[unitId];
    const bounds = entry?.clips?.[clipKey];

    if (entry && bounds) {
      try {
        const versionedUrl = `${entry.audioUrl}?v=${entry.spriteHash}`;
        if (!this.audioEl) {
          const el = new Audio();
          el.preload = 'none';
          el.setAttribute('playsinline', 'true');
          this.audioEl = el;
        }
        const el = this.audioEl;
        if (this.loadedUnitId !== unitId) {
          el.src = versionedUrl;
          this.loadedUnitId = unitId;
          el.load();
        }
        try {
          const pitchEl = el as HTMLAudioElement & {
            preservesPitch?: boolean;
            mozPreservesPitch?: boolean;
            webkitPreservesPitch?: boolean;
          };
          pitchEl.preservesPitch = true;
          pitchEl.mozPreservesPitch = true;
          pitchEl.webkitPreservesPitch = true;
        } catch {
          // ignore
        }
        el.playbackRate = speed;

        const [startMs, endMs] = bounds;
        const startSec = Math.max(0, startMs / 1000);
        const endSec = Math.max(startSec + 0.1, endMs / 1000);

        if (el.readyState < 1) {
          await new Promise<void>((resolve, reject) => {
            const onReady = () => {
              cleanup();
              resolve();
            };
            const onErr = () => {
              cleanup();
              reject(new Error('Guide MP3 load error'));
            };
            const timer = window.setTimeout(() => {
              cleanup();
              reject(new Error('Guide MP3 load timeout'));
            }, 6000);
            const cleanup = () => {
              window.clearTimeout(timer);
              el.removeEventListener('loadedmetadata', onReady);
              el.removeEventListener('canplay', onReady);
              el.removeEventListener('error', onErr);
            };
            el.addEventListener('loadedmetadata', onReady);
            el.addEventListener('canplay', onReady);
            el.addEventListener('error', onErr);
          });
        }
        if (myToken !== this.token) return;

        el.currentTime = startSec;
        this.emit(fullKey, 'playing', this.activeWordMode, false);

        this.pollId = window.setInterval(() => {
          if (myToken !== this.token || !this.audioEl || document.hidden) {
            if (myToken === this.token) this.stop();
            return;
          }
          if (this.audioEl.currentTime >= endSec - 0.02 || this.audioEl.ended) {
            this.stop();
          }
        }, 60);

        await el.play();
        return;
      } catch {
        if (myToken !== this.token) return;
      }
    }

    if (myToken !== this.token) return;
    this.emit(fullKey, 'playing', this.activeWordMode, false);
    await speakText(fallbackText, 'en-GB', speed === 0.85 ? 0.82 : 0.94);
    if (myToken === this.token) {
      this.emit(null, 'idle', this.activeWordMode, false);
    }
  }
}

export const guideAudioPlayer = new GuideAudioPlayer();
