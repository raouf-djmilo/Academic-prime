// EchoArena Preloadable Audio Player (R2 MP3/AAC + Web Speech API Fallback)
// Guarantees strict AVAudioSession separation: stopAll() completes cleanly before the 300ms mic guard gap.
import type { EchoClip } from './types';

export interface PreloadedEchoAudio {
  clipId: string;
  source: 'r2' | 'tts';
  play: (onEnded?: () => void, onProgress?: (pct: number) => void) => void;
  stop: () => void;
  dispose: () => void;
}

function getDefaultR2Base(): string {
  const raw = (import.meta.env?.VITE_ECHO_AUDIO_BASE_URL as string | undefined) || '';
  return raw.trim().replace(/\/+$/, '');
}

function pickEnglishVoice(accent: 'US' | 'UK'): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  const targetLang = accent === 'UK' ? 'en-gb' : 'en-us';
  const exact = voices.find((v) => v.lang.toLowerCase().replace('_', '-') === targetLang);
  if (exact) return exact;
  const prefix = voices.find((v) => v.lang.toLowerCase().startsWith(accent === 'UK' ? 'en-gb' : 'en-us'));
  if (prefix) return prefix;
  return voices.find((v) => v.lang.toLowerCase().startsWith('en')) || null;
}

/**
 * Preloads a clip into memory during the 2-second PRELOAD phase.
 * Falls back cleanly to browser Web Speech API when R2 clips are not hosted yet.
 */
export async function preloadEchoClip(
  clip: EchoClip,
  explicitR2Base?: string
): Promise<PreloadedEchoAudio> {
  const r2Base = (explicitR2Base || getDefaultR2Base()).replace(/\/+$/, '');

  // 1) Try Cloudflare R2 MP3/AAC clip first (zero live TTS cost, iOS Safari compatible)
  if (r2Base) {
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 1600);
      const url = `${r2Base}/${clip.r2Key}`;
      const resp = await fetch(url, { signal: controller.signal, cache: 'force-cache' });
      window.clearTimeout(timeout);
      if (resp.ok) {
        const blob = await resp.blob();
        const objectUrl = URL.createObjectURL(blob);
        const audio = new Audio();
        audio.preload = 'auto';
        audio.src = objectUrl;
        audio.setAttribute('playsinline', 'true');
        audio.playbackRate = clip.playbackRate || 1.0;

        let progressTimer: number | null = null;
        const clearTimer = () => {
          if (progressTimer !== null) {
            window.clearInterval(progressTimer);
            progressTimer = null;
          }
        };

        return {
          clipId: clip.id,
          source: 'r2',
          play: (onEnded, onProgress) => {
            clearTimer();
            audio.currentTime = 0;
            audio.playbackRate = clip.playbackRate || 1.0;
            audio.onended = () => {
              clearTimer();
              onProgress?.(100);
              onEnded?.();
            };
            audio.onerror = () => {
              clearTimer();
              onEnded?.();
            };
            progressTimer = window.setInterval(() => {
              const dur = audio.duration || clip.refDurationSec || 3.5;
              const pct = Math.min(100, Math.round((audio.currentTime / dur) * 100));
              onProgress?.(pct);
            }, 80);
            audio.play().catch(() => {
              clearTimer();
              onEnded?.();
            });
          },
          stop: () => {
            clearTimer();
            try {
              audio.pause();
              audio.currentTime = 0;
            } catch {
              // ignore
            }
          },
          dispose: () => {
            clearTimer();
            try {
              audio.pause();
              audio.src = '';
              audio.load();
            } catch {
              // ignore
            }
            URL.revokeObjectURL(objectUrl);
          },
        };
      }
    } catch {
      // Fall through silently to browser speech synthesis
    }
  }

  // 2) Graceful fallback: Web Speech API (instant, zero cost, US/UK voice selection)
  let progressTimer: number | null = null;
  let active = false;
  const clearTimer = () => {
    if (progressTimer !== null) {
      window.clearInterval(progressTimer);
      progressTimer = null;
    }
  };

  return {
    clipId: clip.id,
    source: 'tts',
    play: (onEnded, onProgress) => {
      clearTimer();
      active = true;
      const expectedMs = Math.max(1800, clip.refDurationSec * 1000);
      const startedAt = Date.now();
      progressTimer = window.setInterval(() => {
        if (!active) {
          clearTimer();
          return;
        }
        const pct = Math.min(99, Math.round(((Date.now() - startedAt) / expectedMs) * 100));
        onProgress?.(pct);
      }, 90);

      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        globalThis.setTimeout(() => {
          if (!active) return;
          active = false;
          clearTimer();
          onProgress?.(100);
          onEnded?.();
        }, expectedMs);
        return;
      }

      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(clip.text);
        utter.lang = clip.accent === 'UK' ? 'en-GB' : 'en-US';
        utter.rate = clip.playbackRate || 1.0;
        const voice = pickEnglishVoice(clip.accent);
        if (voice) utter.voice = voice;

        const finish = () => {
          if (!active) return;
          active = false;
          clearTimer();
          onProgress?.(100);
          onEnded?.();
        };

        utter.onend = finish;
        utter.onerror = finish;
        window.speechSynthesis.speak(utter);

        // Hard safety timeout so iOS Safari never hangs if speechSynthesis swallows onend
        window.setTimeout(finish, expectedMs + 2200);
      } catch {
        active = false;
        clearTimer();
        onEnded?.();
      }
    },
    stop: () => {
      active = false;
      clearTimer();
      try {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
        }
      } catch {
        // ignore
      }
    },
    dispose: () => {
      active = false;
      clearTimer();
      try {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
        }
      } catch {
        // ignore
      }
    },
  };
}

export function stopAllEchoAudio(): void {
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // ignore
  }
}

/**
 * Plays a short in-memory audio data URL (used for Step 2's #1 Best Clip replay hook in PODIUM).
 */
export function playReplayDataUrl(dataUrl: string, onEnded?: () => void): () => void {
  const audio = new Audio(dataUrl);
  audio.setAttribute('playsinline', 'true');
  audio.onended = () => onEnded?.();
  audio.onerror = () => onEnded?.();
  audio.play().catch(() => onEnded?.());
  return () => {
    try {
      audio.pause();
      audio.src = '';
    } catch {
      // ignore
    }
  };
}
