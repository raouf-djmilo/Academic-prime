// Centralized Speaking Examiner & Model Audio Player (Revision 15).
// Uses lazy-loaded public/audio/speaking/examiner_u{1..12}.mp3?v=<hash>
// via our shared AudioArbiter (cancels Guidebook, Lexicon, and Listening sprites).
// ZERO robotic window.speechSynthesis fallback!

import examinerManifestRaw from '../data/examinerAudioManifest.json';
import { guideAudioPlayer } from './guideAudioPlayer';
import { audioSpriteEngine } from './audioSpriteEngine';

interface ExaminerUnitEntry {
  audioUrl: string;
  spriteHash: string;
  totalSec: number;
  sizeKb: number;
  voice: string;
  clips: Record<'prompt' | 'model', [number, number]>;
}

const MANIFEST = examinerManifestRaw as unknown as Record<string, ExaminerUnitEntry>;

type Listener = (state: { key: string | null; status: 'idle' | 'loading' | 'playing' }) => void;

class ExaminerAudioPlayer {
  private audioEl: HTMLAudioElement | null = null;
  private loadedUnitId: string | null = null;
  private pollId: number | null = null;
  private activeKey: string | null = null;
  private activeStatus: 'idle' | 'loading' | 'playing' = 'idle';
  private token = 0;
  private listeners = new Set<Listener>();

  public subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    fn({ key: this.activeKey, status: this.activeStatus });
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit(key: string | null, status: 'idle' | 'loading' | 'playing'): void {
    this.activeKey = key;
    this.activeStatus = status;
    this.listeners.forEach((fn) => fn({ key, status }));
  }

  public hasClip(unitId: string, clip: 'prompt' | 'model'): boolean {
    return Boolean(MANIFEST[unitId]?.clips?.[clip]);
  }

  public stop(): void {
    this.token += 1;
    if (this.pollId !== null) {
      window.clearInterval(this.pollId);
      this.pollId = null;
    }
    if (this.audioEl && !this.audioEl.paused) {
      this.audioEl.pause();
    }
    if (this.activeKey !== null || this.activeStatus !== 'idle') {
      this.emit(null, 'idle');
    }
  }

  public dispose(): void {
    this.stop();
    if (this.audioEl) {
      this.audioEl.src = '';
      this.audioEl = null;
    }
    this.loadedUnitId = null;
  }

  public async play(
    unitId: string,
    clip: 'prompt' | 'model',
    speed: 0.85 | 1.0 = 1.0
  ): Promise<void> {
    const entry = MANIFEST[unitId];
    const bounds = entry?.clips?.[clip];
    if (!entry || !bounds) return;

    const fullKey = `${unitId}:${clip}`;
    if (this.activeKey === fullKey && (this.activeStatus === 'playing' || this.activeStatus === 'loading')) {
      this.stop();
      return;
    }

    // AudioArbiter: cancel competing playback cleanly
    try {
      guideAudioPlayer.stop();
      audioSpriteEngine.stop();
    } catch {
      // ignore
    }
    this.stop();
    const myToken = this.token;
    this.emit(fullKey, 'loading');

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
        const pEl = el as HTMLAudioElement & {
          preservesPitch?: boolean;
          mozPreservesPitch?: boolean;
          webkitPreservesPitch?: boolean;
        };
        pEl.preservesPitch = true;
        pEl.mozPreservesPitch = true;
        pEl.webkitPreservesPitch = true;
      } catch {
        // ignore
      }
      el.playbackRate = speed;

      const [startMs, endMs] = bounds;
      const startSec = Math.max(0, startMs / 1000);
      const endSec = Math.max(startSec + 0.1, endMs / 1000);

      if (el.readyState < 1) {
        await new Promise<void>((resolve, reject) => {
          const onReady = () => { cleanup(); resolve(); };
          const onErr = () => { cleanup(); reject(new Error('Examiner load error')); };
          const timer = window.setTimeout(() => { cleanup(); reject(new Error('Examiner timeout')); }, 7000);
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
      }, 55);
      await el.play();
    } catch {
      if (myToken === this.token) this.emit(null, 'idle');
    }
  }
}

export const examinerAudioPlayer = new ExaminerAudioPlayer();
