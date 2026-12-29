// Global Singleton Audio Podcast Controller (v44.1 — MP3 HTTPS audio ONLY)
// - Lives outside MediaLibraryView so playback persists across Courses / Words FSRS / Learn / Profile
// - Strictly rejects http://, private/loopback hosts, and non-audio (YouTube video) items
// - Single-shot saved-position seek guard per track load (never re-seeks on buffering)
// - Integrates mediaProgressStore (4.8s throttle + force=true on pause/close/ended/pagehide/visibilitychange)
// - Optional MediaSession API wrapped in try/catch; responds to window 'pa_podcast_pause' event
import { getMediaProgressStore, getMediaResumeSeconds, type MediaProgressStoreAdapter } from './mediaProgressStore';
import type { MediaAudioEpisode } from '../types/mediaLibrary';

export type PlaybackRate = 1 | 1.25 | 1.5;
export const PLAYBACK_RATES: readonly PlaybackRate[] = [1, 1.25, 1.5];
export const MINI_PLAYER_OFFSET_PX = '66px';
export const MINI_PLAYER_CSS_VAR = '--pa-mini-player-offset';
export const PAUSE_EVENT_NAME = 'pa_podcast_pause';
export const VISIBILITY_EVENT_NAME = 'pa_podcast_visibility';

export interface GlobalAudioTrack {
  id: string;
  kind: 'audio';
  title: string;
  showTitle: string;
  directAudioUrl: string;
  durationSec: number;
  sourceUrl?: string;
}

export interface GlobalAudioSnapshot {
  activeTrack: GlobalAudioTrack | null;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  playbackRate: PlaybackRate;
  error: string | null;
  isVisible: boolean;
}

const INITIAL_SNAPSHOT: GlobalAudioSnapshot = {
  activeTrack: null,
  isPlaying: false,
  isBuffering: false,
  currentTime: 0,
  duration: 0,
  playbackRate: 1,
  error: null,
  isVisible: false,
};

export interface AudioElementLike {
  src: string;
  preload: string;
  currentTime: number;
  duration: number;
  playbackRate: number;
  paused: boolean;
  load(): void;
  play(): Promise<void>;
  pause(): void;
  addEventListener(type: string, listener: EventListener): void;
  removeEventListener(type: string, listener: EventListener): void;
}

/**
 * Strict HTTPS audio URL guard (rejects http://, credentials, non-443 ports, and private hosts).
 */
export function isSafeGlobalAudioUrl(raw: string | null | undefined): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1200) return false;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:') return false;
    if (u.username || u.password) return false;
    if (u.port && u.port !== '443') return false;
    const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !h ||
      h === 'localhost' ||
      h.endsWith('.local') ||
      h.endsWith('.internal') ||
      h === '127.0.0.1' ||
      h === '::1' ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^169\.254\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function episodeToAudioTrack(ep: MediaAudioEpisode): GlobalAudioTrack | null {
  if (!ep || ep.kind !== 'audio') return null;
  if (!isSafeGlobalAudioUrl(ep.directAudioUrl)) return null;
  return {
    id: ep.id,
    kind: 'audio',
    title: ep.title,
    showTitle: ep.showTitle,
    directAudioUrl: ep.directAudioUrl,
    durationSec: Math.max(0, Math.floor(ep.durationSec || 0)),
    ...(ep.sourceUrl ? { sourceUrl: ep.sourceUrl } : {}),
  };
}

/**
 * Zero-dependency helper to pause any running podcast without importing the full player into index.js.
 */
export function requestGlobalAudioPause(): void {
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(PAUSE_EVENT_NAME));
    }
  } catch {
    // Ignore SSR/test environments
  }
}

export interface GlobalAudioController {
  getSnapshot(): GlobalAudioSnapshot;
  subscribe(listener: () => void): () => void;
  playTrack(track: unknown, options?: { resumeSec?: number }): boolean;
  togglePlay(): void;
  pause(reason?: string): void;
  skipSeconds(deltaSec?: number): void;
  setPlaybackRate(rate: PlaybackRate): void;
  cyclePlaybackRate(): PlaybackRate;
  close(): void;
  dispose(): void;
}

export function createGlobalAudioController(options?: {
  createAudio?: () => AudioElementLike | null;
  progressStore?: MediaProgressStoreAdapter;
  setCssOffset?: (value: string) => void;
  onVisibilityChange?: (visible: boolean, trackId?: string) => void;
}): GlobalAudioController {
  const progressStore = options?.progressStore ?? getMediaProgressStore();
  const setCssOffset =
    options?.setCssOffset ??
    ((value: string) => {
      try {
        if (typeof document !== 'undefined' && document.documentElement?.style) {
          document.documentElement.style.setProperty(MINI_PLAYER_CSS_VAR, value);
        }
      } catch {
        // Ignore DOM errors
      }
    });

  const emitVisibility =
    options?.onVisibilityChange ??
    ((visible: boolean, trackId?: string) => {
      try {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent(VISIBILITY_EVENT_NAME, { detail: { visible, trackId } })
          );
        }
      } catch {
        // Ignore event errors
      }
    });

  let state: GlobalAudioSnapshot = { ...INITIAL_SNAPSHOT };
  const listeners = new Set<() => void>();
  let audio: AudioElementLike | null = null;
  let loadGen = 0;
  let seekAppliedForGen = -1;
  let pendingResumeSec = 0;
  let lastNotifiedVisible = false;
  let lifecycleBound = false;

  const notify = () => {
    listeners.forEach((fn) => fn());
    if (state.isVisible !== lastNotifiedVisible) {
      lastNotifiedVisible = state.isVisible;
      setCssOffset(state.isVisible ? MINI_PLAYER_OFFSET_PX : '0px');
      emitVisibility(state.isVisible, state.activeTrack?.id);
    }
  };

  const patch = (next: Partial<GlobalAudioSnapshot>) => {
    state = { ...state, ...next };
    notify();
  };

  const saveNow = (force: boolean) => {
    const tr = state.activeTrack;
    if (!tr) return;
    const pos = audio ? Math.max(0, Number(audio.currentTime) || 0) : state.currentTime;
    const dur =
      audio && Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : state.duration || tr.durationSec || 0;
    progressStore.saveProgress(
      {
        itemId: tr.id,
        kind: 'audio',
        title: tr.title,
        collectionTitle: tr.showTitle,
        positionSec: pos,
        durationSec: dur,
      },
      force
    );
  };

  const syncMediaSession = () => {
    try {
      if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
      const ms = (navigator as Navigator & { mediaSession?: MediaSession }).mediaSession;
      if (!ms) return;
      const tr = state.activeTrack;
      if (!tr) {
        ms.metadata = null;
        return;
      }
      if (typeof MediaMetadata !== 'undefined') {
        ms.metadata = new MediaMetadata({
          title: tr.title,
          artist: tr.showTitle,
          album: 'Premium Academic · Free Media',
        });
      }
      ms.setActionHandler('play', () => {
        if (state.activeTrack) togglePlay();
      });
      ms.setActionHandler('pause', () => pause('media-session'));
      ms.setActionHandler('seekbackward', () => skipSeconds(-15));
      ms.setActionHandler('seekforward', () => skipSeconds(15));
    } catch {
      // MediaSession is optional on older WebViews
    }
  };

  const onLoadedMetadata = () => {
    if (!audio || !state.activeTrack) return;
    const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : state.activeTrack.durationSec || 0;
    // Apply saved-position seek STRICTLY ONCE per track load (never repeats on buffering)
    if (seekAppliedForGen !== loadGen) {
      seekAppliedForGen = loadGen;
      if (pendingResumeSec > 0 && (dur <= 0 || pendingResumeSec < dur - 5)) {
        try {
          audio.currentTime = pendingResumeSec;
        } catch {
          // Ignore seek errors on streaming servers without range support
        }
      }
    }
    patch({
      duration: dur,
      currentTime: Math.max(0, Number(audio.currentTime) || pendingResumeSec || 0),
      isBuffering: false,
    });
  };

  const onTimeUpdate = () => {
    if (!audio || !state.activeTrack) return;
    const pos = Math.max(0, Number(audio.currentTime) || 0);
    const dur =
      Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : state.duration || state.activeTrack.durationSec || 0;
    saveNow(false);
    patch({ currentTime: pos, duration: dur });
  };

  const onPlay = () => patch({ isPlaying: true, isBuffering: false, error: null });
  const onPause = () => {
    saveNow(true);
    patch({ isPlaying: false, isBuffering: false });
  };
  const onWaiting = () => {
    if (state.isPlaying) patch({ isBuffering: true });
  };
  const onCanPlay = () => {
    if (state.isBuffering) patch({ isBuffering: false });
  };
  const onEnded = () => {
    saveNow(true);
    patch({ isPlaying: false, isBuffering: false, currentTime: state.duration });
  };
  const onError = () => {
    saveNow(true);
    patch({
      isPlaying: false,
      isBuffering: false,
      error: 'Could not stream this audio episode.',
    });
  };

  const onExternalPauseEvent = () => {
    if (state.isPlaying || (audio && !audio.paused)) {
      pause('external-interrupt');
    }
  };

  const onPageHide = () => {
    if (state.activeTrack) saveNow(true);
  };

  const onVisibilityChange = () => {
    try {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden' && state.activeTrack) {
        saveNow(true);
      }
    } catch {
      // Ignore
    }
  };

  const ensureLifecycle = () => {
    if (lifecycleBound) return;
    lifecycleBound = true;
    try {
      if (typeof window !== 'undefined') {
        window.addEventListener(PAUSE_EVENT_NAME, onExternalPauseEvent);
        window.addEventListener('pagehide', onPageHide);
      }
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', onVisibilityChange);
      }
    } catch {
      // Ignore in non-browser tests
    }
  };

  const ensureAudio = (): AudioElementLike | null => {
    ensureLifecycle();
    if (audio) return audio;
    const created = options?.createAudio
      ? options.createAudio()
      : typeof Audio !== 'undefined'
      ? (new Audio() as unknown as AudioElementLike)
      : null;
    if (!created) return null;
    created.preload = 'none';
    created.playbackRate = state.playbackRate;
    created.addEventListener('loadedmetadata', onLoadedMetadata);
    created.addEventListener('timeupdate', onTimeUpdate);
    created.addEventListener('play', onPlay);
    created.addEventListener('pause', onPause);
    created.addEventListener('waiting', onWaiting);
    created.addEventListener('canplay', onCanPlay);
    created.addEventListener('ended', onEnded);
    created.addEventListener('error', onError);
    audio = created;
    return audio;
  };

  const pause = (_reason?: string) => {
    if (!state.activeTrack) return;
    try {
      audio?.pause();
    } catch {
      // Ignore pause errors
    }
    saveNow(true);
    patch({ isPlaying: false, isBuffering: false });
  };

  const togglePlay = () => {
    const tr = state.activeTrack;
    if (!tr) return;
    const el = ensureAudio();
    if (!el) return;
    if (state.isPlaying || !el.paused) {
      pause('toggle');
      return;
    }
    patch({ isBuffering: true, error: null });
    el.play()
      .then(() => {
        patch({ isPlaying: true, isBuffering: false, error: null });
      })
      .catch(() => {
        patch({
          isPlaying: false,
          isBuffering: false,
          error: 'Tap Play again to resume audio.',
        });
      });
  };

  const playTrack = (rawTrack: unknown, playOptions?: { resumeSec?: number }): boolean => {
    if (!rawTrack || typeof rawTrack !== 'object') return false;
    const candidate = rawTrack as Record<string, unknown>;
    // Strictly allow ONLY kind === 'audio' with safe HTTPS directAudioUrl (never video / http)
    if (candidate.kind !== 'audio') return false;
    const url = typeof candidate.directAudioUrl === 'string' ? candidate.directAudioUrl.trim() : '';
    if (!isSafeGlobalAudioUrl(url)) return false;

    const track: GlobalAudioTrack = {
      id: String(candidate.id || '').trim(),
      kind: 'audio',
      title: String(candidate.title || 'Podcast Episode').trim(),
      showTitle: String(candidate.showTitle || 'Podcast').trim(),
      directAudioUrl: url,
      durationSec: Math.max(0, Math.floor(Number(candidate.durationSec) || 0)),
      ...(typeof candidate.sourceUrl === 'string' ? { sourceUrl: candidate.sourceUrl } : {}),
    };
    if (!track.id) return false;

    const el = ensureAudio();
    if (!el) return false;

    if (state.activeTrack && state.activeTrack.id === track.id) {
      togglePlay();
      return true;
    }

    // Force-save previous track progress before switching episodes
    if (state.activeTrack) {
      saveNow(true);
    }

    const savedRec = progressStore.getProgress(track.id);
    const resume =
      typeof playOptions?.resumeSec === 'number'
        ? Math.max(0, Math.floor(playOptions.resumeSec))
        : getMediaResumeSeconds(savedRec);

    loadGen += 1;
    seekAppliedForGen = -1;
    pendingResumeSec = resume;

    el.src = track.directAudioUrl;
    el.preload = 'none';
    el.playbackRate = state.playbackRate;
    el.load();

    patch({
      activeTrack: track,
      isVisible: true,
      isPlaying: false,
      isBuffering: true,
      currentTime: resume,
      duration: track.durationSec,
      error: null,
    });
    syncMediaSession();

    // Call play() synchronously inside user tap gesture for iOS WebView friendliness
    el.play()
      .then(() => {
        patch({ isPlaying: true, isBuffering: false, error: null });
      })
      .catch(() => {
        patch({
          isPlaying: false,
          isBuffering: false,
          error: 'Tap Play to start audio stream.',
        });
      });
    return true;
  };

  const skipSeconds = (deltaSec = 15) => {
    if (!audio || !state.activeTrack) return;
    const maxDur =
      Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : state.duration || state.activeTrack.durationSec || 0;
    const base = Math.max(0, Number(audio.currentTime) || state.currentTime || 0);
    const target = maxDur > 0 ? Math.min(maxDur, Math.max(0, base + deltaSec)) : Math.max(0, base + deltaSec);
    try {
      audio.currentTime = target;
    } catch {
      // Ignore seek errors
    }
    patch({ currentTime: target });
    saveNow(true);
  };

  const setPlaybackRate = (rate: PlaybackRate) => {
    const safeRate: PlaybackRate = PLAYBACK_RATES.includes(rate) ? rate : 1;
    if (audio) audio.playbackRate = safeRate;
    patch({ playbackRate: safeRate });
  };

  const cyclePlaybackRate = (): PlaybackRate => {
    const idx = PLAYBACK_RATES.indexOf(state.playbackRate);
    const next = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
    setPlaybackRate(next);
    return next;
  };

  const close = () => {
    if (state.activeTrack) {
      saveNow(true);
    }
    try {
      audio?.pause();
    } catch {
      // Ignore
    }
    pendingResumeSec = 0;
    patch({
      activeTrack: null,
      isPlaying: false,
      isBuffering: false,
      currentTime: 0,
      duration: 0,
      error: null,
      isVisible: false,
    });
    syncMediaSession();
  };

  const dispose = () => {
    close();
    if (audio) {
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('canplay', onCanPlay);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
      audio = null;
    }
    if (lifecycleBound) {
      lifecycleBound = false;
      try {
        if (typeof window !== 'undefined') {
          window.removeEventListener(PAUSE_EVENT_NAME, onExternalPauseEvent);
          window.removeEventListener('pagehide', onPageHide);
        }
        if (typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', onVisibilityChange);
        }
      } catch {
        // Ignore
      }
    }
    listeners.clear();
  };

  return {
    getSnapshot: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    playTrack,
    togglePlay,
    pause,
    skipSeconds,
    setPlaybackRate,
    cyclePlaybackRate,
    close,
    dispose,
  };
}

let singleton: GlobalAudioController | null = null;

export function getGlobalAudioPlayer(): GlobalAudioController {
  if (!singleton) {
    singleton = createGlobalAudioController();
  }
  return singleton;
}
