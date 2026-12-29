// Free Media Library View (v44.1 — Connected to singleton globalAudioPlayer for MP3 Podcasts)
// - Strict audio/video separation: MP3 Podcasts -> Global Mini-Player; YouTube -> Lite Video Facade
// - Zero Stars/Coins purchase buttons; every external item clearly marked "Free · External"
// - Flat tactile surfaces (no blur filters, no neon borders, no emojis); local IndexedDB progress
import React, { useCallback, useDeferredValue, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  Bookmark,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Headphones,
  Pause,
  Play,
  RefreshCw,
  Search,
  Video,
  X,
} from 'lucide-react';
import { haptics } from '../services/tgServerless';
import {
  episodeToAudioTrack,
  getGlobalAudioPlayer,
  type GlobalAudioSnapshot,
} from '../services/globalAudioPlayer';
import {
  buildYoutubeNoCookieEmbedUrl,
  fetchMediaLibraryIndex,
  isSafeMediaHttpsUrl,
} from '../services/mediaLibraryClient';
import {
  getContinueListeningItems,
  getMediaProgressStore,
  getMediaResumeSeconds,
} from '../services/mediaProgressStore';
import type {
  MediaAudioEpisode,
  MediaCacheTier,
  MediaIndexPayload,
  MediaProgressRecord,
  MediaVideoItem,
} from '../types/mediaLibrary';

type MediaFilter = 'all' | 'audio' | 'video' | 'saved';

const MEDIA_FILTERS: { id: MediaFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'audio', label: 'Audio' },
  { id: 'video', label: 'Video' },
  { id: 'saved', label: 'Saved' },
];

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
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
    // Fallback to browser open
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

interface AudioEpisodeRowProps {
  episode: MediaAudioEpisode;
  progress: MediaProgressRecord | null;
  playerSnap: GlobalAudioSnapshot;
  saved: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  onToggleSave: () => void;
  onMarkDone: () => void;
  onPlayGlobal: () => void;
}

function AudioEpisodeRow({
  episode,
  progress,
  playerSnap,
  saved,
  expanded,
  onToggleExpand,
  onToggleSave,
  onMarkDone,
  onPlayGlobal,
}: AudioEpisodeRowProps) {
  const resumeSec = getMediaResumeSeconds(progress);
  const track = episodeToAudioTrack(episode);
  const hasPlayableAudio = Boolean(track);
  const isCurrent = playerSnap.activeTrack?.id === episode.id;
  const isPlayingCurrent = isCurrent && playerSnap.isPlaying;
  const shownTime = isCurrent ? playerSnap.currentTime : resumeSec;
  const shownDur = isCurrent && playerSnap.duration > 0 ? playerSnap.duration : episode.durationSec;
  const pct = shownDur > 0 ? Math.min(100, Math.max(0, (shownTime / shownDur) * 100)) : 0;

  return (
    <div className="rounded-xl bg-slate-50/90 border border-slate-200 p-2.5 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            haptics.tap('light');
            onToggleExpand();
          }}
          className="text-left min-w-0 flex-1 space-y-0.5 outline-none focus:outline-none focus-visible:outline-none"
        >
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[12px] font-extrabold text-[#0F172A] leading-snug">
              {episode.title}
            </span>
            {progress?.completed && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9px] font-extrabold leading-none">
                <CheckCircle2 className="w-2.5 h-2.5" />
                Done
              </span>
            )}
            {!progress?.completed && resumeSec >= 5 && (
              <span className="px-1.5 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-[#0284C7] text-[9px] font-extrabold leading-none num-tabular">
                {formatClock(resumeSec)}
              </span>
            )}
          </div>
          {episode.durationSec > 0 && (
            <p className="text-[10.5px] font-semibold text-slate-500 num-tabular">
              {formatClock(episode.durationSec)}
            </p>
          )}
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              haptics.select();
              onToggleSave();
            }}
            aria-label={saved ? 'Remove saved episode' : 'Save episode'}
            className={`w-7 h-7 rounded-lg border flex items-center justify-center outline-none focus:outline-none focus-visible:outline-none ${
              saved
                ? 'bg-amber-50 border-amber-300 text-amber-700'
                : 'bg-white border-slate-200 text-slate-500'
            }`}
          >
            <Bookmark className={`w-3.5 h-3.5 ${saved ? 'fill-current' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              onToggleExpand();
            }}
            aria-label={expanded ? 'Collapse episode' : 'Open episode'}
            className="w-7 h-7 rounded-lg bg-white border border-slate-200 text-slate-600 flex items-center justify-center outline-none focus:outline-none focus-visible:outline-none"
          >
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="space-y-2 pt-1 border-t border-slate-200/80">
          {episode.summary && (
            <p className="text-[12px] font-normal text-[#334155] leading-relaxed">
              {episode.summary}
            </p>
          )}

          {hasPlayableAudio ? (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  haptics.tap('light');
                  onPlayGlobal();
                }}
                className="w-full h-9 px-3 rounded-xl text-white text-[11.5px] font-black inline-flex items-center justify-between gap-2 active:scale-[0.99] transition-transform"
                style={{
                  background: isCurrent
                    ? 'linear-gradient(135deg, #0284C7 0%, #0369A1 100%)'
                    : 'linear-gradient(135deg, #0EA5E9 0%, #0284C7 100%)',
                }}
              >
                <span className="inline-flex items-center gap-1.5">
                  {isPlayingCurrent ? (
                    <Pause className="w-3.5 h-3.5 fill-current" />
                  ) : (
                    <Play className="w-3.5 h-3.5 fill-current" />
                  )}
                  <span>
                    {isPlayingCurrent
                      ? 'Playing in Mini-Player'
                      : isCurrent
                      ? 'Resume Episode'
                      : resumeSec >= 5
                      ? `Resume from ${formatClock(resumeSec)}`
                      : 'Play Episode'}
                  </span>
                </span>
                {shownDur > 0 && (
                  <span className="text-[10.5px] font-extrabold opacity-90 num-tabular">
                    {formatClock(shownTime)} / {formatClock(shownDur)}
                  </span>
                )}
              </button>
              {shownTime > 0 && shownDur > 0 && (
                <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#0284C7] transition-[width] duration-200"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => openExternalSafe(episode.sourceUrl)}
              className="w-full h-9 rounded-xl bg-white border border-slate-200 text-[#0284C7] text-[11.5px] font-extrabold inline-flex items-center justify-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open Official Podcast Feed</span>
            </button>
          )}

          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              {episode.sourceUrl && (
                <button
                  type="button"
                  onClick={() => openExternalSafe(episode.sourceUrl)}
                  className="text-[10.5px] font-bold text-[#0284C7] inline-flex items-center gap-1"
                >
                  <span>Source</span>
                  <ExternalLink className="w-3 h-3" />
                </button>
              )}
              {episode.transcriptUrl && (
                <button
                  type="button"
                  onClick={() => openExternalSafe(episode.transcriptUrl)}
                  className="text-[10.5px] font-bold text-slate-600 inline-flex items-center gap-1"
                >
                  <span>Official Transcript</span>
                  <ExternalLink className="w-3 h-3" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                haptics.success();
                onMarkDone();
              }}
              className={`h-7 px-2.5 rounded-lg border text-[10.5px] font-extrabold inline-flex items-center gap-1 ${
                progress?.completed
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-white border-slate-200 text-slate-700'
              }`}
            >
              <CheckCircle2 className="w-3 h-3" />
              <span>{progress?.completed ? 'Completed' : 'Mark Done'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface VideoItemRowProps {
  video: MediaVideoItem;
  index: number;
  progress: MediaProgressRecord | null;
  saved: boolean;
  isActivePlayer: boolean;
  onActivatePlayer: () => void;
  onToggleSave: () => void;
  onMarkDone: () => void;
}

function VideoItemRow({
  video,
  index,
  progress,
  saved,
  isActivePlayer,
  onActivatePlayer,
  onToggleSave,
  onMarkDone,
}: VideoItemRowProps) {
  const embedUrl = buildYoutubeNoCookieEmbedUrl(video.videoId);

  return (
    <div className="rounded-xl bg-slate-50/90 border border-slate-200 p-2.5 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[10px] font-black text-slate-500 num-tabular">#{index + 1}</span>
            <span className="text-[12px] font-extrabold text-[#0F172A] leading-snug">
              {video.title}
            </span>
            {progress?.completed && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9px] font-extrabold leading-none">
                <CheckCircle2 className="w-2.5 h-2.5" />
                Done
              </span>
            )}
          </div>
          {video.summary && (
            <p className="text-[11.5px] font-normal text-[#334155] leading-relaxed">
              {video.summary}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            haptics.select();
            onToggleSave();
          }}
          aria-label={saved ? 'Remove saved video' : 'Save video'}
          className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 outline-none focus:outline-none focus-visible:outline-none ${
            saved
              ? 'bg-amber-50 border-amber-300 text-amber-700'
              : 'bg-white border-slate-200 text-slate-500'
          }`}
        >
          <Bookmark className={`w-3.5 h-3.5 ${saved ? 'fill-current' : ''}`} />
        </button>
      </div>

      {/* Lite Video Facade: strictly one active youtube-nocookie iframe across the whole library */}
      {isActivePlayer && embedUrl ? (
        <div className="rounded-xl overflow-hidden bg-slate-950 aspect-video w-full border border-slate-300">
          <iframe
            src={embedUrl}
            title={video.title}
            loading="lazy"
            sandbox="allow-scripts allow-same-origin allow-presentation"
            referrerPolicy="strict-origin-when-cross-origin"
            allow="encrypted-media; picture-in-picture"
            allowFullScreen
            className="w-full h-full border-0"
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            haptics.tap('light');
            onActivatePlayer();
          }}
          className="w-full rounded-xl bg-white border border-slate-200 px-3 py-2 flex items-center justify-between gap-2 text-left active:bg-slate-50"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-sky-50 border border-sky-200 text-[#0284C7] flex items-center justify-center shrink-0">
              <Play className="w-3.5 h-3.5 fill-current" />
            </span>
            <div className="min-w-0">
              <p className="text-[11.5px] font-black text-[#0F172A] truncate">Play Video</p>
              <p className="text-[10px] font-medium text-slate-500 truncate">
                Tap to load YouTube (no preload)
              </p>
            </div>
          </div>
          {video.durationSec > 0 && (
            <span className="text-[10.5px] font-bold text-slate-500 num-tabular shrink-0">
              {formatClock(video.durationSec)}
            </span>
          )}
        </button>
      )}

      <div className="flex items-center justify-between gap-2 flex-wrap">
        {video.sourceUrl && (
          <button
            type="button"
            onClick={() => openExternalSafe(video.sourceUrl)}
            className="text-[10.5px] font-bold text-[#0284C7] inline-flex items-center gap-1"
          >
            <span>Open on YouTube</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            haptics.success();
            onMarkDone();
          }}
          className={`h-7 px-2.5 rounded-lg border text-[10.5px] font-extrabold inline-flex items-center gap-1 ml-auto ${
            progress?.completed
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : 'bg-white border-slate-200 text-slate-700'
          }`}
        >
          <CheckCircle2 className="w-3 h-3" />
          <span>{progress?.completed ? 'Completed' : 'Mark Done'}</span>
        </button>
      </div>
    </div>
  );
}

export function MediaLibraryView() {
  const store = useMemo(() => getMediaProgressStore(), []);
  const audioPlayer = useMemo(() => getGlobalAudioPlayer(), []);
  const playerSnap = useSyncExternalStore(
    audioPlayer.subscribe,
    audioPlayer.getSnapshot,
    audioPlayer.getSnapshot
  );
  const [index, setIndex] = useState<MediaIndexPayload | null>(null);
  const [tier, setTier] = useState<MediaCacheTier>('FALLBACK');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [filter, setFilter] = useState<MediaFilter>('all');
  const [progressMap, setProgressMap] = useState<Record<string, MediaProgressRecord>>({});
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [expandedEpisodeId, setExpandedEpisodeId] = useState<string | null>(null);
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);

  const loadIndex = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await fetchMediaLibraryIndex({ forceRefresh });
      setIndex(res.index);
      setTier(res.tier);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    store.hydrate().then((snap) => {
      if (!active) return;
      setProgressMap(snap.progress);
      setSavedIds(snap.savedIds);
    });
    loadIndex(false);
    return () => {
      active = false;
    };
  }, [store, loadIndex]);

  const savedSet = useMemo(() => new Set(savedIds), [savedIds]);
  const continueItems = useMemo(() => getContinueListeningItems(progressMap, 6), [progressMap]);

  const handleToggleSave = (itemId: string) => {
    const next = store.toggleSaved(itemId);
    setSavedIds(next);
  };

  // Refresh local progress view when global player pauses/closes/advances
  useEffect(() => {
    setProgressMap(store.getAllProgress());
  }, [store, playerSnap.isPlaying, playerSnap.isVisible, playerSnap.activeTrack?.id]);

  const handlePlayAudioGlobal = (ep: MediaAudioEpisode) => {
    const track = episodeToAudioTrack(ep);
    if (!track) return;
    setActiveVideoId(null); // Stop any open YouTube iframe when switching to podcast audio
    const ok = audioPlayer.playTrack(track, {
      resumeSec: getMediaResumeSeconds(progressMap[ep.id]),
    });
    if (ok) {
      setProgressMap(store.getAllProgress());
    }
  };

  const handleMarkDone = (item: MediaAudioEpisode | MediaVideoItem) => {
    const rec = store.markCompleted(item.id, {
      itemId: item.id,
      kind: item.kind,
      title: item.title,
      collectionTitle: item.kind === 'audio' ? item.showTitle : item.playlistTitle,
      durationSec: item.durationSec,
    });
    if (rec) setProgressMap((prev) => ({ ...prev, [rec.itemId]: rec }));
  };

  const handleActivateVideo = (video: MediaVideoItem) => {
    audioPlayer.pause('youtube-video');
    setActiveVideoId(video.id);
    const res = store.saveProgress(
      {
        itemId: video.id,
        kind: 'video',
        title: video.title,
        collectionTitle: video.playlistTitle,
        positionSec: progressMap[video.id]?.positionSec || 0,
        durationSec: video.durationSec,
      },
      true
    );
    if (res.wrote && res.record) {
      setProgressMap((prev) => ({ ...prev, [res.record!.itemId]: res.record! }));
    }
  };

  const q = deferredQuery.trim().toLowerCase();

  const filteredShows = useMemo(() => {
    if (!index || filter === 'video') return [];
    return index.shows
      .map((show) => {
        const eps = index.audioEpisodes.filter((ep) => {
          if (ep.showId !== show.id) return false;
          if (filter === 'saved' && !savedSet.has(ep.id)) return false;
          if (!q) return true;
          return (
            show.title.toLowerCase().includes(q) ||
            show.publisher.toLowerCase().includes(q) ||
            ep.title.toLowerCase().includes(q) ||
            ep.summary.toLowerCase().includes(q)
          );
        });
        return { show, episodes: eps };
      })
      .filter((entry) => entry.episodes.length > 0);
  }, [index, filter, q, savedSet]);

  const filteredPlaylists = useMemo(() => {
    if (!index || filter === 'audio') return [];
    return index.playlists
      .map((playlist) => {
        const vids = index.videoItems.filter((v) => {
          if (v.playlistId !== playlist.id) return false;
          if (filter === 'saved' && !savedSet.has(v.id)) return false;
          if (!q) return true;
          return (
            playlist.title.toLowerCase().includes(q) ||
            playlist.publisher.toLowerCase().includes(q) ||
            v.title.toLowerCase().includes(q) ||
            v.summary.toLowerCase().includes(q)
          );
        });
        return { playlist, videos: vids };
      })
      .filter((entry) => entry.videos.length > 0);
  }, [index, filter, q, savedSet]);

  const hasAnyResult = filteredShows.length > 0 || filteredPlaylists.length > 0;

  return (
    <div className="space-y-3 pb-4">
      {/* Cache tier notice + manual refresh */}
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9.5px] font-extrabold leading-none">
            Free · External
          </span>
          {tier === 'R2_STALE' && (
            <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700 text-[9.5px] font-extrabold leading-none">
              Cached · Offline
            </span>
          )}
          {tier === 'FALLBACK' && (
            <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-[9.5px] font-extrabold leading-none">
              Starter Sample
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            haptics.tap('light');
            loadIndex(true);
          }}
          disabled={refreshing}
          className="text-[10.5px] font-bold text-[#0284C7] inline-flex items-center gap-1 disabled:opacity-50"
        >
          <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search podcasts, playlists, topics..."
          className="w-full h-10 pl-9 pr-9 rounded-2xl bg-white border border-[#CBD5E1] text-[12px] font-bold text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear media search"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 px-0.5">
        {MEDIA_FILTERS.map((pill) => {
          const active = filter === pill.id;
          return (
            <button
              key={pill.id}
              type="button"
              onClick={() => {
                haptics.select();
                setFilter(pill.id);
              }}
              className={`h-7 px-3 rounded-full text-[11px] font-black border shrink-0 transition-colors outline-none focus:outline-none focus-visible:outline-none ${
                active
                  ? 'bg-[#0284C7] border-[#0284C7] text-white'
                  : 'bg-white border-slate-200 text-slate-600'
              }`}
            >
              {pill.label}
              {pill.id === 'saved' && savedIds.length > 0 ? ` (${savedIds.length})` : ''}
            </button>
          );
        })}
      </div>

      {/* Continue Listening Strip */}
      {!loading && !q && filter === 'all' && continueItems.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500 px-0.5">
            Continue Listening
          </p>
          <div className="flex items-stretch gap-2 overflow-x-auto no-scrollbar pt-0.5 pb-1.5 px-0.5">
            {continueItems.map((rec) => (
              <button
                key={`cont-${rec.itemId}`}
                type="button"
                onClick={() => {
                  haptics.tap('light');
                  if (rec.kind === 'audio') {
                    setExpandedEpisodeId(rec.itemId);
                    setFilter('audio');
                  } else {
                    setActiveVideoId(rec.itemId);
                    setFilter('video');
                  }
                }}
                className="w-[196px] shrink-0 text-left tactile-25d tactile-25d-interactive rounded-2xl bg-white p-2.5 space-y-1 outline-none focus:outline-none focus-visible:outline-none"
                style={{ ['--lip-color' as string]: '#CBD5E1' }}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="px-1.5 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-[#0284C7] text-[9px] font-extrabold leading-none">
                    {rec.kind === 'audio' ? 'Audio' : 'Video'}
                  </span>
                  <span className="text-[9.5px] font-extrabold text-slate-500 num-tabular">
                    {rec.kind === 'audio' ? formatClock(rec.positionSec) : 'Resume'}
                  </span>
                </div>
                <p className="text-[11.5px] font-black text-[#0F172A] leading-snug line-clamp-2">
                  {rec.title}
                </p>
                <p className="text-[10px] font-medium text-slate-500 truncate">
                  {rec.collectionTitle}
                </p>
              </button>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <div className="tactile-25d rounded-2xl bg-white p-6 text-center text-xs font-bold text-slate-500">
          Loading free media library...
        </div>
      ) : !hasAnyResult ? (
        <div className="tactile-25d rounded-2xl bg-white p-6 text-center text-xs font-bold text-slate-500">
          {filter === 'saved'
            ? 'No saved episodes or videos yet. Tap the bookmark icon on any item.'
            : 'No podcasts or playlists match your filter.'}
        </div>
      ) : (
        <div className="space-y-3">
          {/* Audio Podcasts Section */}
          {filteredShows.length > 0 && (
            <div className="space-y-2.5">
              <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500 px-0.5 flex items-center gap-1.5">
                <Headphones className="w-3.5 h-3.5 text-[#0284C7]" />
                <span>Podcasts (Audio)</span>
              </p>
              {filteredShows.map(({ show, episodes }) => (
                <div
                  key={show.id}
                  className="tactile-25d rounded-2xl bg-white p-3.5 space-y-2.5 cv-auto"
                  style={{ ['--lip-color' as string]: '#CBD5E1' }}
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="px-2 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-[#0284C7] text-[9.5px] font-extrabold uppercase leading-none">
                          {show.category}
                        </span>
                        <span className="px-1.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-[9.5px] font-extrabold leading-none">
                          {show.level}
                        </span>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9.5px] font-extrabold leading-none">
                        Free · External
                      </span>
                    </div>
                    <h3 className="text-[14.5px] font-black text-[#0F172A] leading-snug">
                      {show.title}
                    </h3>
                    <p className="text-[10.5px] font-semibold text-slate-500">{show.publisher}</p>
                    <p className="text-[12px] font-normal text-[#334155] leading-relaxed">
                      {show.summary}
                    </p>
                  </div>

                  <div className="space-y-2">
                    {episodes.map((ep) => (
                      <AudioEpisodeRow
                        key={ep.id}
                        episode={ep}
                        progress={progressMap[ep.id] || null}
                        playerSnap={playerSnap}
                        saved={savedSet.has(ep.id)}
                        expanded={expandedEpisodeId === ep.id || episodes.length === 1}
                        onToggleExpand={() =>
                          setExpandedEpisodeId((cur) => (cur === ep.id ? null : ep.id))
                        }
                        onToggleSave={() => handleToggleSave(ep.id)}
                        onMarkDone={() => handleMarkDone(ep)}
                        onPlayGlobal={() => handlePlayAudioGlobal(ep)}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Video Playlists Section */}
          {filteredPlaylists.length > 0 && (
            <div className="space-y-2.5">
              <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500 px-0.5 flex items-center gap-1.5">
                <Video className="w-3.5 h-3.5 text-[#0284C7]" />
                <span>Video Playlists (Lite Facade)</span>
              </p>
              {filteredPlaylists.map(({ playlist, videos }) => (
                <div
                  key={playlist.id}
                  className="tactile-25d rounded-2xl bg-white p-3.5 space-y-2.5 cv-auto"
                  style={{ ['--lip-color' as string]: '#CBD5E1' }}
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-[9.5px] font-extrabold uppercase leading-none">
                          Playlist
                        </span>
                        <span className="px-1.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-[9.5px] font-extrabold leading-none">
                          {playlist.level}
                        </span>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9.5px] font-extrabold leading-none">
                        Free · External
                      </span>
                    </div>
                    <h3 className="text-[14.5px] font-black text-[#0F172A] leading-snug">
                      {playlist.title}
                    </h3>
                    <p className="text-[10.5px] font-semibold text-slate-500">{playlist.publisher}</p>
                    <p className="text-[12px] font-normal text-[#334155] leading-relaxed">
                      {playlist.summary}
                    </p>
                  </div>

                  <div className="space-y-2">
                    {videos.map((vid, idx) => (
                      <VideoItemRow
                        key={vid.id}
                        video={vid}
                        index={idx}
                        progress={progressMap[vid.id] || null}
                        saved={savedSet.has(vid.id)}
                        isActivePlayer={activeVideoId === vid.id}
                        onActivatePlayer={() => handleActivateVideo(vid)}
                        onToggleSave={() => handleToggleSave(vid.id)}
                        onMarkDone={() => handleMarkDone(vid)}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
