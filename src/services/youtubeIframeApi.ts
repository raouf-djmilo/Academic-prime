// Lazy Official YouTube IFrame Player API Loader (v44.5)
// - Loads https://www.youtube.com/iframe_api ONLY on the user's first video play tap
// - Zero static <script> in index.html; zero preload on app boot or Reels open
// - Single shared Promise with timeout/error cleanup so retries work cleanly
export const YOUTUBE_IFRAME_API_SRC = 'https://www.youtube.com/iframe_api';
const API_LOAD_TIMEOUT_MS = 8500;

export const YT_PLAYER_STATE = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
} as const;

export interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setPlaybackRate: (rate: number) => void;
  getPlaybackRate: () => number;
  getCurrentTime: () => number;
  getDuration: () => number;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  getPlayerState: () => number;
  destroy: () => void;
}

export interface YTPlayerOptions {
  width?: string | number;
  height?: string | number;
  videoId: string;
  playerVars?: Record<string, string | number>;
  events?: {
    onReady?: (event: { target: YTPlayerInstance }) => void;
    onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
    onError?: (event: { data: number }) => void;
  };
}

export interface YTNamespace {
  Player: new (element: HTMLElement | string, options: YTPlayerOptions) => YTPlayerInstance;
  PlayerState?: typeof YT_PLAYER_STATE;
}

type YTWindow = Window & {
  YT?: YTNamespace;
  onYouTubeIframeAPIReady?: () => void;
};

let inflightPromise: Promise<YTNamespace> | null = null;

function getYTWindow(): YTWindow {
  return window as YTWindow;
}

export function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('YouTube API requires a browser environment'));
  }

  const w = getYTWindow();
  if (w.YT && typeof w.YT.Player === 'function') {
    return Promise.resolve(w.YT);
  }

  if (inflightPromise) return inflightPromise;

  inflightPromise = new Promise<YTNamespace>((resolve, reject) => {
    let settled = false;
    let scriptEl: HTMLScriptElement | null = document.querySelector(
      `script[src="${YOUTUBE_IFRAME_API_SRC}"]`
    );

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      inflightPromise = null;
      if (scriptEl && !w.YT?.Player) scriptEl.remove();
      reject(new Error('YouTube IFrame API timed out'));
    }, API_LOAD_TIMEOUT_MS);

    const finishOk = () => {
      if (settled) return;
      const yt = getYTWindow().YT;
      if (yt && typeof yt.Player === 'function') {
        settled = true;
        window.clearTimeout(timer);
        resolve(yt);
      }
    };

    const prevReady = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => {
      try {
        if (typeof prevReady === 'function') prevReady();
      } catch {
        // Ignore unrelated listener failures
      }
      finishOk();
    };

    if (!scriptEl) {
      scriptEl = document.createElement('script');
      scriptEl.src = YOUTUBE_IFRAME_API_SRC;
      scriptEl.async = true;
      scriptEl.defer = true;
      scriptEl.onerror = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        inflightPromise = null;
        scriptEl?.remove();
        reject(new Error('Failed to load YouTube IFrame API'));
      };
      document.head.appendChild(scriptEl);
    }

    // Safety check in case script finished before callback wiring
    if (w.YT && typeof w.YT.Player === 'function') {
      finishOk();
    }
  });

  return inflightPromise;
}
