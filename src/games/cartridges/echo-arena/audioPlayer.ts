// EchoArena 100% Audio-Only Persistent Player (Cloudflare R2 M4A ONLY — ZERO Web Speech API fallback)
// iOS WKWebView & AirPods safeguards:
//  - Single persistent <audio> element unlocked on Ready / Start gesture with subtle Sound Check Chime
//  - Strict switch sequence: pause() -> switch src -> load() -> play() (old Blob URL revoked AFTER switch)
//  - Preload cache for N+1 clip during PODIUM + explicit retry on fetch/decode failure
//  - Hard Audio Reset (400ms) helper after stopping MediaRecorder tracks
import type { EchoClip } from './types';

export interface EchoAudioError {
  clipId: string;
  message: string;
  code?: 'AUTOPLAY_BLOCKED' | 'LOAD_FAILED';
}

const DEFAULT_R2_BASE = 'https://pub-78fd6723510e4bebb2d8ba1fd714fe6f.r2.dev';

// Persistent singleton <audio> element reused across Native Clip & Hear #1 on iOS
let sharedAudioEl: HTMLAudioElement | null = null;
let currentBlobUrl: string | null = null;
let activeProgressTimer: number | null = null;
let activePlaySeq = 0;

// In-memory Blob cache keyed by clipId (prefetched during PRELOAD & N+1 during PODIUM)
const preloadedBlobs = new Map<string, Blob>();

function getDefaultR2Base(): string {
  const raw = (import.meta.env?.VITE_ECHO_AUDIO_BASE_URL as string | undefined) || DEFAULT_R2_BASE;
  return raw.trim().replace(/\/+$/, '');
}

function getSharedAudio(): HTMLAudioElement {
  if (!sharedAudioEl) {
    const el = new Audio();
    el.preload = 'auto';
    el.setAttribute('playsinline', 'true');
    el.setAttribute('webkit-playsinline', 'true');
    sharedAudioEl = el;
  }
  return sharedAudioEl;
}

function clearTimers(): void {
  if (activeProgressTimer !== null) {
    window.clearInterval(activeProgressTimer);
    activeProgressTimer = null;
  }
}

function swapAndPlaySrc(
  nextSrc: string,
  nextBlobUrlToTrack: string | null,
  opts: {
    durationFallbackSec: number;
    playbackRate?: number;
    onProgress?: (pct: number) => void;
    onEnded?: () => void;
    onError?: (code?: 'AUTOPLAY_BLOCKED' | 'LOAD_FAILED') => void;
  }
): void {
  const el = getSharedAudio();
  const prevBlobUrl = currentBlobUrl;
  const seq = ++activePlaySeq;

  clearTimers();
  try {
    el.pause();
  } catch {
    // ignore
  }

  // Strict iOS order: pause -> switch src -> load -> play, THEN revoke previous Blob URL
  el.onended = null;
  el.onerror = null;
  el.src = nextSrc;
  el.playbackRate = opts.playbackRate || 1.0;
  currentBlobUrl = nextBlobUrlToTrack;
  try {
    el.load();
  } catch {
    // ignore
  }

  if (prevBlobUrl && prevBlobUrl !== nextBlobUrlToTrack) {
    try {
      URL.revokeObjectURL(prevBlobUrl);
    } catch {
      // ignore
    }
  }

  el.onended = () => {
    if (seq !== activePlaySeq) return;
    clearTimers();
    opts.onProgress?.(100);
    opts.onEnded?.();
  };
  el.onerror = () => {
    if (seq !== activePlaySeq) return;
    clearTimers();
    opts.onError?.('LOAD_FAILED');
  };

  activeProgressTimer = window.setInterval(() => {
    if (seq !== activePlaySeq) {
      clearTimers();
      return;
    }
    const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : opts.durationFallbackSec || 3.2;
    const pct = Math.min(100, Math.round((el.currentTime / dur) * 100));
    opts.onProgress?.(pct);
  }, 80);

  el.play().catch((err: unknown) => {
    if (seq !== activePlaySeq) return;
    clearTimers();
    const errName =
      err instanceof Error
        ? err.name
        : err && typeof err === 'object' && 'name' in err
        ? String((err as { name?: unknown }).name || '')
        : '';
    const errMsg =
      err instanceof Error
        ? err.message
        : err && typeof err === 'object' && 'message' in err
        ? String((err as { message?: unknown }).message || '')
        : '';
    const blocked =
      errName === 'NotAllowedError' || /not\s*allowed|user.*gesture|user.*interact/i.test(errMsg);
    opts.onError?.(blocked ? 'AUTOPLAY_BLOCKED' : 'LOAD_FAILED');
  });
}

/**
 * Generates a tiny clean 140ms PCM WAV chime (A5 soft pluck) to unlock the persistent <audio>
 * element inside the user's Ready / Play Solo tap gesture on iOS Safari.
 */
function buildUnlockChimeDataUrl(): string {
  const sampleRate = 16000;
  const len = Math.floor(sampleRate * 0.14);
  const buffer = new ArrayBuffer(44 + len * 2);
  const view = new DataView(buffer);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + len * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, len * 2, true);

  for (let i = 0; i < len; i += 1) {
    const t = i / sampleRate;
    const env = Math.sin(Math.PI * (i / len)) * Math.exp(-t * 14);
    const s = Math.sin(2 * Math.PI * 660 * t) * 0.08 * env;
    view.setInt16(44 + i * 2, Math.round(s * 32767), true);
  }
  let bin = '';
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.byteLength; i += 1) bin += String.fromCharCode(bytes[i]);
  return `data:audio/wav;base64,${btoa(bin)}`;
}

let cachedChimeUrl: string | null = null;

/** Unlocks the singleton <audio> element on user gesture with a soft sound check chime. */
export function unlockEchoAudioWithChime(): void {
  try {
    if (!cachedChimeUrl) cachedChimeUrl = buildUnlockChimeDataUrl();
    const el = getSharedAudio();
    const prev = currentBlobUrl;
    el.pause();
    el.onended = null;
    el.onerror = null;
    el.src = cachedChimeUrl;
    currentBlobUrl = null;
    el.load();
    if (prev) {
      try {
        URL.revokeObjectURL(prev);
      } catch {
        // ignore
      }
    }
    el.play().catch(() => {});
  } catch {
    // ignore unlock failure in headless environments
  }
}

export async function fetchEchoClipBlob(
  clip: EchoClip,
  explicitR2Base?: string,
  timeoutMs = 5000
): Promise<Blob> {
  const cached = preloadedBlobs.get(clip.id);
  if (cached && cached.size > 1024) return cached;

  const r2Base = (explicitR2Base || getDefaultR2Base()).replace(/\/+$/, '');
  const url = `${r2Base}/${clip.r2Key.replace(/^\/+/, '')}`;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { signal: controller.signal, cache: 'force-cache' });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const blob = await resp.blob();
    if (blob.size < 1024) {
      throw new Error('Clip payload empty');
    }
    preloadedBlobs.set(clip.id, blob);
    return blob;
  } finally {
    window.clearTimeout(timer);
  }
}

export function hasPreloadedEchoClip(clipId: string): boolean {
  const b = preloadedBlobs.get(clipId);
  return Boolean(b && b.size > 1024);
}

/** Prefetch N+1 clip silently during PODIUM without throwing. */
export function prefetchEchoClipSilent(clip: EchoClip | undefined, explicitR2Base?: string): void {
  if (!clip || hasPreloadedEchoClip(clip.id)) return;
  fetchEchoClipBlob(clip, explicitR2Base, 6000).catch(() => {});
}

/** Plays a preloaded (or fetched) R2 clip through the persistent singleton <audio> element. */
export async function playEchoClip(
  clip: EchoClip,
  opts: {
    r2BaseUrl?: string;
    onProgress?: (pct: number) => void;
    onEnded?: () => void;
    onError?: (err: EchoAudioError) => void;
  }
): Promise<boolean> {
  try {
    const blob = await fetchEchoClipBlob(clip, opts.r2BaseUrl);
    const objectUrl = URL.createObjectURL(blob);
    swapAndPlaySrc(objectUrl, objectUrl, {
      durationFallbackSec: clip.refDurationSec,
      playbackRate: clip.playbackRate || 1.0,
      onProgress: opts.onProgress,
      onEnded: opts.onEnded,
      onError: (code) =>
        opts.onError?.({
          clipId: clip.id,
          code: code || 'LOAD_FAILED',
          message:
            code === 'AUTOPLAY_BLOCKED'
              ? 'Tap below to play audio.'
              : 'Audio failed to load — Tap Retry',
        }),
    });
    return true;
  } catch {
    opts.onError?.({
      clipId: clip.id,
      message: 'Audio failed to load — Tap Retry',
    });
    return false;
  }
}

/** Checks if the listener's <audio> element supports playing the #1 winner clip MIME type. */
export function canPlayEchoMime(mimeType: string | undefined): boolean {
  if (!mimeType) return false;
  const base = mimeType.split(';')[0].trim().toLowerCase();
  if (!base.startsWith('audio/')) return false;
  try {
    const el = getSharedAudio();
    const res = el.canPlayType(base);
    return res === 'probably' || res === 'maybe';
  } catch {
    return false;
  }
}

/** Plays #1 winner data URL through the SAME persistent <audio> element (iOS speaker-route safe). */
export function playReplayDataUrl(dataUrl: string, onEnded?: () => void): () => void {
  const mySeq = activePlaySeq + 1;
  swapAndPlaySrc(dataUrl, null, {
    durationFallbackSec: 4,
    onEnded,
    onError: onEnded,
  });
  return () => {
    if (activePlaySeq === mySeq) {
      stopAllEchoAudio();
    }
  };
}

/** Plays the player's own local Blob (0 KB network) through the SAME persistent <audio> element. */
export function playLocalAudioBlob(blob: Blob, onEnded?: () => void): () => void {
  const objectUrl = URL.createObjectURL(blob);
  const mySeq = activePlaySeq + 1;
  swapAndPlaySrc(objectUrl, objectUrl, {
    durationFallbackSec: 4,
    onEnded,
    onError: onEnded,
  });
  return () => {
    if (activePlaySeq === mySeq) {
      stopAllEchoAudio();
    }
  };
}

export function stopAllEchoAudio(): void {
  activePlaySeq += 1;
  clearTimers();
  if (!sharedAudioEl) return;
  try {
    sharedAudioEl.onended = null;
    sharedAudioEl.onerror = null;
    sharedAudioEl.pause();
    sharedAudioEl.currentTime = 0;
  } catch {
    // ignore
  }
}

export function clearEchoAudioCache(): void {
  stopAllEchoAudio();
  preloadedBlobs.clear();
  if (currentBlobUrl) {
    try {
      URL.revokeObjectURL(currentBlobUrl);
    } catch {
      // ignore
    }
    currentBlobUrl = null;
  }
}

/** Hard Audio Reset wait (400ms) after releasing MediaRecorder tracks on iOS. */
export function waitHardAudioReset(ms = 400): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
