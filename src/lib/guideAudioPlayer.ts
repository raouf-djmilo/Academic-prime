// Centralized Guidebook Audio Player + AudioArbiter.
// Guarantees zero overlapping playback across Guidebook MP3 sprites,
// Web Audio procedural sprite engine, and hardened SpeechSynthesis fallback.

import guideManifestRaw from '../data/guideAudioManifest.json';
import lexManifestRaw from '../data/lexiconAudioManifest.json';
import { audioSpriteEngine } from './audioSpriteEngine';
import { speakText } from '../services/tgServerless';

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
  clips: Record<string, [number, number]>;
}

const GUIDE_MANIFEST = guideManifestRaw as unknown as Record<string, GuideAudioUnitEntry>;
const LEXICON_MANIFEST = lexManifestRaw as unknown as LexiconAudioManifest;

type Listener = (info: { key: string | null; state: GuideClipPlayState }) => void;

class GuideAudioPlayer {
  private audioEl: HTMLAudioElement | null = null;
  private wordAudioEl: HTMLAudioElement | null = null;
  private loadedUnitId: string | null = null;
  private loadedLexicon = false;
  private pollId: number | null = null;
  private activeKey: string | null = null;
  private activeState: GuideClipPlayState = 'idle';
  private token = 0;
  private listeners = new Set<Listener>();

  public subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    fn({ key: this.activeKey, state: this.activeState });
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit(key: string | null, state: GuideClipPlayState): void {
    this.activeKey = key;
    this.activeState = state;
    this.listeners.forEach((fn) => fn({ key, state }));
  }

  /** AudioArbiter: cancels any competing playback before starting a new clip. */
  public stop(): void {
    this.token += 1;
    if (this.pollId !== null) {
      window.clearInterval(this.pollId);
      this.pollId = null;
    }
    try {
      audioSpriteEngine.stop();
    } catch {
      // ignore
    }
    if (this.audioEl && !this.audioEl.paused) {
      this.audioEl.pause();
    }
    if (this.wordAudioEl && !this.wordAudioEl.paused) {
      this.wordAudioEl.pause();
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (this.activeState !== 'idle' || this.activeKey !== null) {
      this.emit(null, 'idle');
    }
  }

  public dispose(): void {
    this.stop();
    if (this.audioEl) {
      this.audioEl.src = '';
      this.audioEl = null;
    }
    if (this.wordAudioEl) {
      this.wordAudioEl.src = '';
      this.wordAudioEl = null;
    }
    this.loadedUnitId = null;
    this.loadedLexicon = false;
  }

  public hasWordAudio(lemma: string): boolean {
    const key = lemma.trim().toLowerCase();
    return Boolean(key && LEXICON_MANIFEST.clips && LEXICON_MANIFEST.clips[key]);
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
    this.emit(fullKey, 'loading');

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
        this.emit(fullKey, 'playing');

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
        // Fall through cleanly to hardened SpeechSynthesis fallback
      }
    }

    if (myToken !== this.token) return;
    this.emit(fullKey, 'playing');
    await speakText(fallbackText, 'en-GB', speed === 0.85 ? 0.82 : 0.94);
    if (myToken === this.token) {
      this.emit(null, 'idle');
    }
  }

  /**
   * AudioArbiter neural-only word playback from lexicon_uk_tier1.mp3?v=<hash>.
   * NEVER falls back to robotic window.speechSynthesis — silence beats a robot voice!
   */
  public async playWord(lemma: string): Promise<void> {
    const clean = lemma.trim().toLowerCase();
    const bounds = LEXICON_MANIFEST.clips?.[clean];
    if (!clean || !bounds) return;

    const fullKey = `word:${clean}`;
    if (this.activeKey === fullKey && (this.activeState === 'playing' || this.activeState === 'loading')) {
      this.stop();
      return;
    }

    this.stop();
    const myToken = this.token;
    this.emit(fullKey, 'loading');

    try {
      const versionedUrl = `${LEXICON_MANIFEST.audioUrl}?v=${LEXICON_MANIFEST.spriteHash}`;
      if (!this.wordAudioEl) {
        const el = new Audio();
        el.preload = 'none';
        el.setAttribute('playsinline', 'true');
        this.wordAudioEl = el;
      }
      const el = this.wordAudioEl;
      if (!this.loadedLexicon) {
        el.src = versionedUrl;
        this.loadedLexicon = true;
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
      el.playbackRate = 1.0;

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
            reject(new Error('Lexicon MP3 load error'));
          };
          const timer = window.setTimeout(() => {
            cleanup();
            reject(new Error('Lexicon MP3 load timeout'));
          }, 7000);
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
      this.emit(fullKey, 'playing');

      this.pollId = window.setInterval(() => {
        if (myToken !== this.token || !this.wordAudioEl || document.hidden) {
          if (myToken === this.token) this.stop();
          return;
        }
        if (this.wordAudioEl.currentTime >= endSec - 0.015 || this.wordAudioEl.ended) {
          this.stop();
        }
      }, 45);

      await el.play();
    } catch {
      if (myToken === this.token) {
        this.emit(null, 'idle');
      }
    }
  }
}

export const guideAudioPlayer = new GuideAudioPlayer();
