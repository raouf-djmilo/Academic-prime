// Unified Academic Video Player (v44.5 — Dual Engine: Official YT.Player API + Native HTTPS <video>)
// - Renders clean custom control bar strictly BELOW the aspect-video frame (zero overlays hiding YouTube branding)
// - Lazy-loads YouTube IFrame Player API only after user taps Play; zero preload before tap
// - Polls currentTime every 250ms ONLY during PLAYING; calls player.destroy() immediately on unmount/scroll away
// - Zero blur filters, zero neon/glow, official APIs and HTTPS streams only
import React, { useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { haptics } from '../services/tgServerless';
import { isSafeMediaHttpsUrl } from '../services/mediaLibraryClient';
import { requestGlobalAudioPause } from '../services/globalAudioPlayer';
import {
  YT_PLAYER_STATE,
  loadYouTubeIframeApi,
  type YTPlayerInstance,
} from '../services/youtubeIframeApi';

const YOUTUBE_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const PLAYBACK_RATES = [1, 1.25, 1.5] as const;

export type AcademicVideoSource =
  | {
      kind: 'youtube';
      videoId: string;
      posterUrl?: string;
      title: string;
      durationHintSec?: number;
      sourceUrl?: string;
    }
  | {
      kind: 'native';
      srcUrl: string;
      posterUrl?: string;
      title: string;
      durationHintSec?: number;
      captionsUrl?: string;
      sourceUrl?: string;
    };

export interface AcademicVideoPlayerProps {
  source: AcademicVideoSource;
  active: boolean;
  onActivate: () => void;
  onEnded?: () => void;
  onProgress?: (currentSec: number, durationSec: number) => void;
  maxFrameHeightClass?: string;
  className?: string;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Strips raw http(s) links from external descriptions so card copy stays crisp. */
export function stripRawUrls(raw: string): string {
  return String(raw || '')
    .replace(/https?:\/\/[^\s)>"']+/gi, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s|·\-–—:,]+|[\s|·\-–—:,]+$/g, '')
    .trim();
}

/** Removes raw URLs and external emoji pictographs from YouTube/RSS titles & summaries. */
export function sanitizeVideoText(raw: string): string {
  return stripRawUrls(raw)
    .replace(/(?:\p{Extended_Pictographic}|\uFE0F|\u200D|\u20E3)/gu, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s|·\-–—:]+|[\s|·\-–—:]+$/g, '')
    .trim();
}

function openExternalSafe(url?: string): void {
  if (!url || !isSafeMediaHttpsUrl(url)) return;
  try {
    const tg = (window as unknown as { Telegram?: { WebApp?: { openLink?: (u: string) => void } } })
      .Telegram?.WebApp;
    if (tg?.openLink) {
      tg.openLink(url);
      return;
    }
  } catch {
    // Fallback
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function AcademicVideoPlayer({
  source,
  active,
  onActivate,
  onEnded,
  onProgress,
  maxFrameHeightClass = '',
  className = '',
}: AcademicVideoPlayerProps) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(Math.max(0, source.durationHintSec || 0));
  const [rateIdx, setRateIdx] = useState(0);
  const [muted, setMuted] = useState(false);
  const [captionsOn, setCaptionsOn] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const nativeVideoRef = useRef<HTMLVideoElement | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const seekingRef = useRef(false);
  const onEndedRef = useRef(onEnded);
  const onProgressRef = useRef(onProgress);
  onEndedRef.current = onEnded;
  onProgressRef.current = onProgress;

  const isValidYoutube = source.kind === 'youtube' && YOUTUBE_ID_RE.test(source.videoId.trim());
  const isValidNative = source.kind === 'native' && isSafeMediaHttpsUrl(source.srcUrl);
  const isValidSource = isValidYoutube || isValidNative;
  const safeCaptionsUrl =
    source.kind === 'native' && source.captionsUrl && isSafeMediaHttpsUrl(source.captionsUrl)
      ? source.captionsUrl
      : '';
  const safeExternalUrl =
    source.sourceUrl && isSafeMediaHttpsUrl(source.sourceUrl)
      ? source.sourceUrl
      : isValidYoutube
      ? `https://www.youtube.com/watch?v=${encodeURIComponent(source.videoId.trim())}`
      : undefined;

  const posterUrl =
    source.posterUrl && isSafeMediaHttpsUrl(source.posterUrl)
      ? source.posterUrl
      : isValidYoutube
      ? `https://i.ytimg.com/vi/${encodeURIComponent(source.videoId.trim())}/hqdefault.jpg`
      : '';

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  // Start 250ms polling strictly while YouTube player is PLAYING; stop immediately on pause/end/unmount
  useEffect(() => {
    if (!active || source.kind !== 'youtube' || !isPlaying) {
      stopPolling();
      return;
    }
    const tick = () => {
      const p = ytPlayerRef.current;
      if (!p || seekingRef.current) return;
      try {
        const cur = Number(p.getCurrentTime()) || 0;
        const dur = Number(p.getDuration()) || 0;
        setCurrentTime(cur);
        if (dur > 0) setDuration(dur);
        onProgressRef.current?.(cur, dur);
      } catch {
        // Ignore transient teardown calls
      }
    };
    tick();
    pollTimerRef.current = window.setInterval(tick, 250);
    return stopPolling;
  }, [active, source.kind, isPlaying]);

  // Mount & destroy official YT.Player lifecycle
  useEffect(() => {
    if (!active || source.kind !== 'youtube') {
      stopPolling();
      setIsPlaying(false);
      setReady(false);
      setErrorMsg(null);
      return;
    }
    if (!isValidYoutube) {
      setErrorMsg('Invalid video reference');
      return;
    }

    let cancelled = false;
    setReady(false);
    setErrorMsg(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(Math.max(0, source.durationHintSec || 0));
    setRateIdx(0);
    setMuted(false);

    requestGlobalAudioPause();

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !ytHostRef.current) return;
        const player = new YT.Player(ytHostRef.current, {
          width: '100%',
          height: '100%',
          videoId: source.videoId.trim(),
          playerVars: {
            autoplay: 1,
            controls: 0,
            playsinline: 1,
            rel: 0,
            fs: 0,
            iv_load_policy: 3,
            disablekb: 1,
            enablejsapi: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (ev) => {
              if (cancelled) {
                try {
                  ev.target.destroy();
                } catch {
                  // Ignore
                }
                return;
              }
              ytPlayerRef.current = ev.target;
              setReady(true);
              try {
                const d = Number(ev.target.getDuration()) || 0;
                if (d > 0) setDuration(d);
              } catch {
                // Ignore
              }
            },
            onStateChange: (ev) => {
              if (cancelled) return;
              if (ev.data === YT_PLAYER_STATE.PLAYING) {
                setIsPlaying(true);
                try {
                  const d = Number(ev.target.getDuration()) || 0;
                  if (d > 0) setDuration(d);
                } catch {
                  // Ignore
                }
              } else if (ev.data === YT_PLAYER_STATE.PAUSED) {
                setIsPlaying(false);
                stopPolling();
              } else if (ev.data === YT_PLAYER_STATE.ENDED) {
                setIsPlaying(false);
                stopPolling();
                onEndedRef.current?.();
              }
            },
            onError: () => {
              if (cancelled) return;
              setIsPlaying(false);
              stopPolling();
              setErrorMsg('Could not play inside WebView');
            },
          },
        });
        ytPlayerRef.current = player;
      })
      .catch(() => {
        if (!cancelled) setErrorMsg('Could not load YouTube player');
      });

    return () => {
      cancelled = true;
      stopPolling();
      const p = ytPlayerRef.current;
      ytPlayerRef.current = null;
      if (p) {
        try {
          p.destroy();
        } catch {
          // Ignore teardown errors if DOM detached
        }
      }
    };
  }, [active, source.kind, source.kind === 'youtube' ? source.videoId : '', retryToken, isValidYoutube]);

  // Toggle captions track for native <video>
  useEffect(() => {
    if (source.kind !== 'native' || !nativeVideoRef.current) return;
    const tracks = nativeVideoRef.current.textTracks;
    for (let i = 0; i < tracks.length; i += 1) {
      tracks[i].mode = captionsOn ? 'showing' : 'hidden';
    }
  }, [captionsOn, source.kind, ready]);

  // Pause global podcast audio whenever native video activates
  useEffect(() => {
    if (active && source.kind === 'native' && isValidNative) {
      setErrorMsg(null);
      setReady(false);
      setCurrentTime(0);
      setDuration(Math.max(0, source.durationHintSec || 0));
      setRateIdx(0);
      setMuted(false);
      requestGlobalAudioPause();
    }
  }, [active, source.kind, isValidNative]);

  const handleTogglePlay = () => {
    haptics.tap('light');
    if (source.kind === 'youtube') {
      const p = ytPlayerRef.current;
      if (!p) return;
      try {
        if (isPlaying) {
          p.pauseVideo();
        } else {
          requestGlobalAudioPause();
          p.playVideo();
        }
      } catch {
        // Ignore
      }
    } else if (nativeVideoRef.current) {
      const v = nativeVideoRef.current;
      if (v.paused) {
        requestGlobalAudioPause();
        v.play().catch(() => setErrorMsg('Tap Play again to start video'));
      } else {
        v.pause();
      }
    }
  };

  const handleSeek = (nextSec: number) => {
    const clamped = Math.max(0, duration > 0 ? Math.min(duration, nextSec) : nextSec);
    setCurrentTime(clamped);
    if (source.kind === 'youtube') {
      try {
        ytPlayerRef.current?.seekTo(clamped, true);
      } catch {
        // Ignore
      }
    } else if (nativeVideoRef.current) {
      nativeVideoRef.current.currentTime = clamped;
    }
  };

  const handleSkip = (deltaSec: number) => {
    haptics.tap('light');
    handleSeek(currentTime + deltaSec);
  };

  const handleCycleSpeed = () => {
    haptics.select();
    const nextIdx = (rateIdx + 1) % PLAYBACK_RATES.length;
    const nextRate = PLAYBACK_RATES[nextIdx];
    setRateIdx(nextIdx);
    if (source.kind === 'youtube') {
      try {
        ytPlayerRef.current?.setPlaybackRate(nextRate);
      } catch {
        // Ignore
      }
    } else if (nativeVideoRef.current) {
      nativeVideoRef.current.playbackRate = nextRate;
    }
  };

  const handleToggleMute = () => {
    haptics.select();
    const nextMuted = !muted;
    setMuted(nextMuted);
    if (source.kind === 'youtube') {
      try {
        if (nextMuted) ytPlayerRef.current?.mute();
        else ytPlayerRef.current?.unMute();
      } catch {
        // Ignore
      }
    } else if (nativeVideoRef.current) {
      nativeVideoRef.current.muted = nextMuted;
    }
  };

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const activeRate = PLAYBACK_RATES[rateIdx];

  if (!active || !isValidSource) {
    return (
      <button
        type="button"
        onClick={() => {
          if (!isValidSource) return;
          haptics.tap('light');
          requestGlobalAudioPause();
          onActivate();
        }}
        aria-label={`Play video: ${source.title}`}
        className={`relative rounded-2xl overflow-hidden bg-slate-900 aspect-video w-full border border-slate-200 mx-auto flex items-center justify-center group ${maxFrameHeightClass} ${className}`}
      >
        {posterUrl && !thumbFailed ? (
          <img
            src={posterUrl}
            alt={source.title}
            loading="lazy"
            decoding="async"
            onError={() => setThumbFailed(true)}
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 bg-slate-100 flex items-center justify-center text-slate-400">
            <Video className="w-10 h-10" />
          </div>
        )}
        <span aria-hidden="true" className="absolute inset-0 bg-slate-950/20" />
        <span
          className="relative z-10 w-12 h-12 rounded-full text-white shadow-md flex items-center justify-center group-active:scale-95 transition-transform"
          style={{ background: 'linear-gradient(135deg, #0EA5E9 0%, #0284C7 100%)' }}
        >
          <Play className="w-5 h-5 fill-current ml-0.5" />
        </span>
        {duration > 0 && (
          <span className="absolute bottom-2 right-2 z-10 px-1.5 py-0.5 rounded-md bg-slate-950/80 text-white text-[10px] font-extrabold num-tabular leading-none">
            {formatClock(duration)}
          </span>
        )}
      </button>
    );
  }

  return (
    <div className={`w-full space-y-1.5 ${className}`}>
      {/* Video Frame */}
      <div
        className={`relative rounded-2xl overflow-hidden bg-slate-950 aspect-video w-full border border-slate-300 mx-auto ${maxFrameHeightClass}`}
      >
        {source.kind === 'youtube' ? (
          <div ref={ytHostRef} className="w-full h-full" />
        ) : (
          <video
            ref={nativeVideoRef}
            src={source.srcUrl}
            poster={posterUrl || undefined}
            playsInline
            preload="metadata"
            controls={false}
            autoPlay
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              setReady(true);
              if (Number.isFinite(v.duration) && v.duration > 0) setDuration(v.duration);
            }}
            onTimeUpdate={(e) => {
              if (seekingRef.current) return;
              const v = e.currentTarget;
              setCurrentTime(v.currentTime || 0);
              if (Number.isFinite(v.duration) && v.duration > 0) {
                setDuration(v.duration);
                onProgressRef.current?.(v.currentTime || 0, v.duration);
              }
            }}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onEnded={() => {
              setIsPlaying(false);
              onEndedRef.current?.();
            }}
            onError={() => {
              setIsPlaying(false);
              setErrorMsg('Could not load video stream');
            }}
            className="w-full h-full object-cover"
          >
            {safeCaptionsUrl && <track kind="captions" src={safeCaptionsUrl} label="English" />}
          </video>
        )}
      </div>

      {/* Custom Control Bar strictly BELOW the video frame (never hides YouTube branding or captions) */}
      <div className="rounded-xl bg-slate-100/95 border border-slate-200 px-2.5 py-2 space-y-1.5">
        {errorMsg ? (
          <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-700">
            <span className="truncate">{errorMsg}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setRetryToken((t) => t + 1)}
                className="h-7 px-2.5 rounded-lg bg-white border border-slate-300 text-[#0284C7] text-[10.5px] font-extrabold"
              >
                Retry
              </button>
              {safeExternalUrl && (
                <button
                  type="button"
                  onClick={() => openExternalSafe(safeExternalUrl)}
                  className="h-7 px-2.5 rounded-lg bg-[#0284C7] text-white text-[10.5px] font-extrabold inline-flex items-center gap-1"
                >
                  <span>Open</span>
                  <ExternalLink className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Row 1: Interactive Timeline + tabular clock */}
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={0}
                max={Math.max(1, duration)}
                step={0.25}
                value={Math.min(currentTime, Math.max(1, duration))}
                aria-label="Video timeline"
                onPointerDown={() => {
                  seekingRef.current = true;
                }}
                onPointerUp={() => {
                  seekingRef.current = false;
                }}
                onChange={(e) => handleSeek(Number(e.target.value))}
                className="flex-1 h-1.5 rounded-full appearance-none cursor-pointer accent-[#0284C7] outline-none focus:outline-none"
                style={{
                  background: `linear-gradient(to right, #0EA5E9 0%, #0284C7 ${progressPct}%, #CBD5E1 ${progressPct}%, #CBD5E1 100%)`,
                }}
              />
              <span className="text-[10px] font-extrabold text-slate-600 num-tabular shrink-0 min-w-[64px] text-right">
                {formatClock(currentTime)} / {formatClock(duration)}
              </span>
            </div>

            {/* Row 2: Compact Controls fitting comfortably on 375px */}
            <div className="flex items-center justify-between gap-1">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={!ready && source.kind === 'youtube'}
                  onClick={handleTogglePlay}
                  aria-label={isPlaying ? 'Pause video' : 'Play video'}
                  className="h-8 w-9 rounded-lg text-white flex items-center justify-center shrink-0 active:scale-95 transition-transform disabled:opacity-60"
                  style={{ background: 'linear-gradient(135deg, #0EA5E9 0%, #0284C7 100%)' }}
                >
                  {isPlaying ? (
                    <Pause className="w-3.5 h-3.5 fill-current" />
                  ) : (
                    <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => handleSkip(-10)}
                  aria-label="Rewind 10 seconds"
                  className="h-8 px-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-[10px] font-extrabold inline-flex items-center gap-0.5 active:scale-95 transition-transform num-tabular"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>10s</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSkip(10)}
                  aria-label="Forward 10 seconds"
                  className="h-8 px-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-[10px] font-extrabold inline-flex items-center gap-0.5 active:scale-95 transition-transform num-tabular"
                >
                  <span>10s</span>
                  <RotateCw className="w-3 h-3" />
                </button>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleCycleSpeed}
                  aria-label="Change playback speed"
                  className="h-8 px-2 rounded-lg bg-white border border-slate-200 text-[#0284C7] text-[10.5px] font-extrabold num-tabular active:scale-95 transition-transform"
                >
                  {activeRate}x
                </button>

                {safeCaptionsUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      haptics.select();
                      setCaptionsOn((v) => !v);
                    }}
                    aria-label="Toggle captions"
                    className={`h-8 px-2 rounded-lg border text-[10px] font-extrabold active:scale-95 transition-transform ${
                      captionsOn
                        ? 'bg-[#0284C7] border-[#0284C7] text-white'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    CC
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleToggleMute}
                  aria-label={muted ? 'Unmute video' : 'Mute video'}
                  className="h-8 w-8 rounded-lg bg-white border border-slate-200 text-slate-700 flex items-center justify-center active:scale-95 transition-transform"
                >
                  {muted ? (
                    <VolumeX className="w-3.5 h-3.5 text-rose-600" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5" />
                  )}
                </button>

                {safeExternalUrl && (
                  <button
                    type="button"
                    onClick={() => openExternalSafe(safeExternalUrl)}
                    aria-label="Open on YouTube"
                    title="Open on YouTube"
                    className="h-8 w-8 rounded-lg bg-white border border-slate-200 text-[#0284C7] flex items-center justify-center active:scale-95 transition-transform"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
