// Academic Reels Vertical Learning Feed (v44.4 — True Focus Mode, Full-Width Cards & Real YT Thumbnails)
// - Single compact top bar (<- Back + filter pills); true flexbox height filling between header and BottomNav/MiniPlayer
// - Scroll-snap vertical feed with zero inner card scrollbars, hidden outer scrollbar & floating zero-CLS toast
// - Full-width card layout with integrated bottom action bar; zero side circular rail
// - Strictly one active YouTube Lite Video Facade iframe via IntersectionObserver (threshold: [0.65])
// - Strips emojis from external YouTube/RSS titles & summaries at display time; zero Stars/Coins on Free External media
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Headphones,
  Pause,
  Play,
  Plus,
  Share2,
  Video,
} from 'lucide-react';
import type { SrsCard, UnitModule } from '../types/ielts';
import type { MediaIndexPayload, MediaProgressRecord } from '../types/mediaLibrary';
import { haptics } from '../services/tgServerless';
import {
  buildYoutubeNoCookieEmbedUrl,
  fetchMediaLibraryIndex,
  isSafeMediaHttpsUrl,
} from '../services/mediaLibraryClient';
import {
  episodeToAudioTrack,
  getGlobalAudioPlayer,
  requestGlobalAudioPause,
} from '../services/globalAudioPlayer';
import { getMediaProgressStore, getMediaResumeSeconds } from '../services/mediaProgressStore';
import {
  buildAcademicReelsDeck,
  type AcademicReelSlide,
  type ReelFilter,
  type ReelVocabPayload,
} from '../data/academicReelsDeck';

const REEL_FILTERS: { id: ReelFilter; label: string }[] = [
  { id: 'mix', label: 'Mix' },
  { id: 'band8', label: 'Band 8' },
  { id: 'quiz', label: 'Quiz' },
  { id: 'audio', label: 'Audio' },
  { id: 'video', label: 'Video' },
];

const BOT_PLAY_URL = 'https://t.me/premium_academic_bot/play';
const OPTION_LETTERS = ['A', 'B', 'C'] as const;

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Strips emoji pictographs, ZWJ joiners, and variation selectors from external YouTube/RSS text. */
export function stripExternalEmojis(raw: string): string {
  return String(raw || '')
    .replace(/(?:\p{Extended_Pictographic}|\uFE0F|\u200D|\u20E3)/gu, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s|·\-–—:]+|[\s|·\-–—:]+$/g, '')
    .trim();
}

function buildYoutubeThumbUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId.trim())}/hqdefault.jpg`;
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

function shareReelLink(url: string, text: string, onCopied: () => void): void {
  try {
    const tg = (
      window as unknown as {
        Telegram?: { WebApp?: { openTelegramLink?: (u: string) => void } };
      }
    ).Telegram?.WebApp;
    if (tg?.openTelegramLink && url.startsWith('https://t.me/')) {
      const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
      tg.openTelegramLink(shareUrl);
      return;
    }
  } catch {
    // Fall back to clipboard
  }
  try {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).then(onCopied).catch(onCopied);
      return;
    }
  } catch {
    // Silent fallback
  }
  onCopied();
}

interface AcademicReelsViewProps {
  cards: SrsCard[];
  onBack: () => void;
  onSaveToSrs?: (entry: UnitModule['guidebookVocab'][number]) => void;
  onOpenCourseSlug: (slug: string) => void;
  onOpenFreeMedia: () => void;
}

export function AcademicReelsView({
  cards,
  onBack,
  onSaveToSrs,
  onOpenCourseSlug,
  onOpenFreeMedia,
}: AcademicReelsViewProps) {
  const store = useMemo(() => getMediaProgressStore(), []);
  const audioPlayer = useMemo(() => getGlobalAudioPlayer(), []);
  const playerSnap = useSyncExternalStore(
    audioPlayer.subscribe,
    audioPlayer.getSnapshot,
    audioPlayer.getSnapshot
  );

  const [mediaIndex, setMediaIndex] = useState<MediaIndexPayload | null>(null);
  const [filter, setFilter] = useState<ReelFilter>('mix');
  const [activeSlideId, setActiveSlideId] = useState<string | null>(null);
  const [playingVideoSlideId, setPlayingVideoSlideId] = useState<string | null>(null);
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, MediaProgressRecord>>({});
  const [toast, setToast] = useState<string | null>(null);

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<Map<string, HTMLElement>>(new Map());
  const toastTimerRef = useRef<number | null>(null);

  const flashToast = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 1800);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let active = true;
    store.hydrate().then((snap) => {
      if (!active) return;
      setSavedIds(snap.savedIds);
      setProgressMap(snap.progress);
    });
    fetchMediaLibraryIndex({ forceRefresh: false })
      .then((res) => {
        if (!active) return;
        setMediaIndex(res.index);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [store]);

  const slides = useMemo(() => buildAcademicReelsDeck(mediaIndex, filter), [mediaIndex, filter]);

  const savedMediaSet = useMemo(() => new Set(savedIds), [savedIds]);
  const savedWordsSet = useMemo(
    () => new Set(cards.map((c) => c.word.trim().toLowerCase())),
    [cards]
  );

  // Reset scroll position and unmount any active video iframe when filter changes
  useEffect(() => {
    setPlayingVideoSlideId(null);
    setActiveSlideId(slides[0]?.id || null);
    if (scrollerRef.current) scrollerRef.current.scrollTop = 0;
  }, [filter, slides.length]);

  // Single-active-player observer: unmount YouTube iframe immediately when scrolled away (<0.65)
  useEffect(() => {
    const root = scrollerRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.65) {
            const id = (entry.target as HTMLElement).dataset.reelId || null;
            if (id) {
              setActiveSlideId(id);
              setPlayingVideoSlideId((cur) => (cur && cur !== id ? null : cur));
            }
          }
        }
      },
      { root, threshold: [0.65] }
    );
    slideRefs.current.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [slides]);

  const handleAddVocab = (vocab?: ReelVocabPayload) => {
    if (!vocab || !onSaveToSrs) return;
    const key = vocab.word.trim().toLowerCase();
    if (savedWordsSet.has(key)) {
      flashToast('Already in Words FSRS');
      return;
    }
    haptics.success();
    onSaveToSrs({
      word: vocab.word,
      pos: vocab.pos,
      ipa: vocab.ipa,
      bandLevel: vocab.bandLevel,
      meaningEn: vocab.meaningEn,
      meaningAr: vocab.meaningAr,
      example: vocab.example,
      collocation: vocab.collocation,
    });
    flashToast(`Added "${vocab.word}" to Words FSRS`);
  };

  const handleToggleMediaSave = (mediaId: string) => {
    haptics.select();
    const next = store.toggleSaved(mediaId);
    setSavedIds(next);
    flashToast(next.includes(mediaId) ? 'Saved to Free Media' : 'Removed from Saved');
  };

  const renderSlide = (slide: AcademicReelSlide, idx: number) => {
    const isMedia = slide.kind === 'audio' || slide.kind === 'video';
    const mediaId =
      slide.kind === 'audio' ? slide.episode.id : slide.kind === 'video' ? slide.video.id : '';
    const vocab =
      slide.kind === 'band_upgrade' ? slide.vocab : slide.kind === 'quiz' ? slide.vocab : undefined;
    const wordAdded = vocab ? savedWordsSet.has(vocab.word.trim().toLowerCase()) : false;
    const mediaSaved = isMedia ? savedMediaSet.has(mediaId) : false;

    const cleanTitle =
      slide.kind === 'audio'
        ? stripExternalEmojis(slide.episode.title)
        : slide.kind === 'video'
        ? stripExternalEmojis(slide.video.title)
        : '';

    const shareUrl =
      slide.kind === 'band_upgrade' || slide.kind === 'quiz'
        ? `${BOT_PLAY_URL}?startapp=c_${encodeURIComponent(slide.courseSlug)}`
        : slide.kind === 'audio'
        ? slide.episode.sourceUrl || BOT_PLAY_URL
        : slide.video.sourceUrl || BOT_PLAY_URL;

    const shareText =
      slide.kind === 'band_upgrade'
        ? `${slide.vocab.word} (${slide.vocab.bandLevel}) — ${slide.strong}`
        : slide.kind === 'quiz'
        ? `Quick IELTS check: ${slide.prompt}`
        : cleanTitle;

    return (
      <article
        key={slide.id}
        data-reel-id={slide.id}
        ref={(el) => {
          if (el) slideRefs.current.set(slide.id, el);
          else slideRefs.current.delete(slide.id);
        }}
        className="snap-start snap-always h-full w-full shrink-0 py-1 flex flex-col overflow-hidden"
      >
        {/* Full-width single-frame card (zero inner scrolling, zero side button rail) */}
        <div className="flex-1 min-h-0 w-full rounded-[24px] bg-white border border-slate-200 shadow-[0_3px_0_#CBD5E1] p-3.5 flex flex-col overflow-hidden">
          {/* Card Header Badges */}
          <div className="flex items-center justify-between gap-2 shrink-0 mb-2.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`px-2 py-0.5 rounded-full border text-[9.5px] font-extrabold uppercase leading-none shrink-0 ${
                  slide.kind === 'band_upgrade'
                    ? 'bg-sky-50 border-sky-200 text-[#0284C7]'
                    : slide.kind === 'quiz'
                    ? 'bg-amber-50 border-amber-200 text-amber-800'
                    : slide.kind === 'audio'
                    ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                    : 'bg-slate-100 border-slate-200 text-slate-700'
                }`}
              >
                {slide.kind === 'band_upgrade'
                  ? `Band 5 -> 8 · ${slide.skill}`
                  : slide.kind === 'quiz'
                  ? `Quick Quiz · ${slide.skill}`
                  : slide.kind === 'audio'
                  ? 'Podcast · Audio'
                  : 'Playlist · Video'}
              </span>
              {isMedia && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9.5px] font-extrabold leading-none shrink-0">
                  Free · External
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {idx === 0 && slides.length > 1 && (
                <span className="inline-flex items-center gap-0.5 text-[9.5px] font-bold text-slate-400">
                  <span>Swipe</span>
                  <ChevronDown className="w-3 h-3" />
                </span>
              )}
              <span className="text-[10px] font-bold text-slate-400 num-tabular">
                {idx + 1}/{slides.length}
              </span>
            </div>
          </div>

          {/* Card Body — vertically centered & strictly bounded inside flex-1 */}
          <div className="flex-1 min-h-0 flex flex-col justify-center gap-2 overflow-hidden">
            {slide.kind === 'band_upgrade' && (
              <>
                <h3 className="text-[14.5px] font-black text-[#0F172A] leading-snug line-clamp-2">
                  {slide.hook}
                </h3>

                <div className="rounded-xl bg-rose-50/85 border border-rose-200 px-3 py-1.5 space-y-0.5">
                  <p className="text-[9px] font-extrabold uppercase tracking-wider text-rose-700">
                    Weak (Band 5)
                  </p>
                  <p className="text-[12px] font-normal text-rose-950 leading-snug line-clamp-2">
                    {slide.weak}
                  </p>
                </div>

                <div className="rounded-xl bg-emerald-50/85 border border-emerald-200 px-3 py-1.5 space-y-0.5">
                  <p className="text-[9px] font-extrabold uppercase tracking-wider text-emerald-700">
                    Strong (Band 8)
                  </p>
                  <p className="text-[12px] font-normal text-emerald-950 leading-snug line-clamp-3">
                    {slide.strong}
                  </p>
                </div>

                <p className="text-[11.5px] font-normal text-[#334155] leading-snug line-clamp-2">
                  {slide.why}
                </p>

                <div className="rounded-xl bg-sky-50/75 border border-sky-200 px-2.5 py-1.5 flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[12.5px] font-black text-[#0F172A] truncate">
                        {slide.vocab.word}
                      </span>
                      <span className="px-1.5 py-0.5 rounded-full bg-white border border-sky-200 text-[#0284C7] text-[9px] font-extrabold leading-none shrink-0">
                        {slide.vocab.bandLevel}
                      </span>
                    </div>
                    <p className="text-[10.5px] font-normal text-[#334155] truncate">
                      {slide.vocab.meaningEn}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAddVocab(slide.vocab)}
                    aria-label={wordAdded ? 'Added to Words FSRS' : `Add ${slide.vocab.word} to Words FSRS`}
                    className={`h-7 px-2.5 rounded-lg border text-[10.5px] font-extrabold inline-flex items-center gap-1 shrink-0 outline-none focus:outline-none focus-visible:outline-none ${
                      wordAdded
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                        : 'bg-white border-sky-300 text-[#0284C7]'
                    }`}
                  >
                    {wordAdded ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                    <span>{wordAdded ? 'Added' : 'FSRS'}</span>
                  </button>
                </div>
              </>
            )}

            {slide.kind === 'quiz' && (() => {
              const picked = quizAnswers[slide.id];
              const answered = picked !== undefined;
              return (
                <>
                  <h3 className="text-[14px] font-black text-[#0F172A] leading-snug line-clamp-3">
                    {slide.prompt}
                  </h3>
                  <div className="space-y-1.5">
                    {slide.options.map((opt, optIdx) => {
                      const isPicked = picked === optIdx;
                      const isCorrect = optIdx === slide.correctIndex;
                      let cls = 'bg-slate-50 border-slate-200 text-slate-800';
                      if (answered) {
                        if (isCorrect) cls = 'bg-emerald-50 border-emerald-400 text-emerald-950';
                        else if (isPicked) cls = 'bg-rose-50 border-rose-400 text-rose-950';
                        else cls = 'bg-slate-50 border-slate-200 text-slate-400';
                      }
                      return (
                        <button
                          key={optIdx}
                          type="button"
                          onClick={() => {
                            if (isCorrect) haptics.success();
                            else haptics.error();
                            setQuizAnswers((prev) => ({ ...prev, [slide.id]: optIdx }));
                          }}
                          className={`w-full text-left rounded-xl border py-2.5 px-3 text-[12px] font-semibold leading-snug flex items-start gap-2 transition-colors outline-none focus:outline-none focus-visible:outline-none ${cls}`}
                        >
                          <span className="font-black opacity-65 shrink-0">
                            {OPTION_LETTERS[optIdx]}.
                          </span>
                          <span className="min-w-0 flex-1">{opt}</span>
                        </button>
                      );
                    })}
                  </div>
                  {answered && (
                    <p className="text-[11.5px] font-normal text-[#334155] bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 leading-snug line-clamp-2">
                      {slide.explanation}
                    </p>
                  )}
                </>
              );
            })()}

            {slide.kind === 'audio' && (() => {
              const ep = slide.episode;
              const isCurrent = playerSnap.activeTrack?.id === ep.id;
              const isPlaying = isCurrent && playerSnap.isPlaying;
              const resumeSec = getMediaResumeSeconds(progressMap[ep.id]);
              const shownTime = isCurrent ? playerSnap.currentTime : resumeSec;
              const liveDur = isCurrent && playerSnap.duration > 0 ? playerSnap.duration : ep.durationSec;
              const pct = liveDur > 0 ? Math.min(100, Math.max(0, (shownTime / liveDur) * 100)) : 0;
              const cleanShow = stripExternalEmojis(ep.showTitle);
              const cleanSummary = stripExternalEmojis(ep.summary);
              const durLabel = isCurrent
                ? `${formatClock(shownTime)} / ${formatClock(liveDur)}`
                : ep.durationSec > 0
                ? `~${formatClock(ep.durationSec)}`
                : '';

              return (
                <>
                  <div className="flex items-center gap-3">
                    <div className="w-[52px] h-[52px] rounded-2xl bg-sky-50 border border-sky-200 text-[#0284C7] flex items-center justify-center shrink-0">
                      <Headphones className="w-6 h-6" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 truncate">
                        {cleanShow}
                      </p>
                      <h3 className="text-[14px] font-black text-[#0F172A] leading-snug line-clamp-2">
                        {cleanTitle}
                      </h3>
                    </div>
                  </div>

                  {cleanSummary && (
                    <p className="text-[12px] font-normal text-[#334155] leading-relaxed line-clamp-3">
                      {cleanSummary}
                    </p>
                  )}

                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        haptics.tap('light');
                        setPlayingVideoSlideId(null);
                        const track = episodeToAudioTrack(ep);
                        if (track) audioPlayer.playTrack(track, { resumeSec });
                      }}
                      className="w-full h-10 px-3 rounded-xl text-white text-[12px] font-black inline-flex items-center justify-between gap-2 active:scale-[0.99] transition-transform"
                      style={{
                        background: 'linear-gradient(135deg, #0EA5E9 0%, #0284C7 100%)',
                      }}
                    >
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        {isPlaying ? (
                          <Pause className="w-3.5 h-3.5 fill-current shrink-0" />
                        ) : (
                          <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                        )}
                        <span className="truncate">
                          {isPlaying
                            ? 'Playing in Mini-Player'
                            : resumeSec >= 5
                            ? `Resume ${formatClock(resumeSec)}`
                            : 'Play Podcast'}
                        </span>
                      </span>
                      {durLabel && (
                        <span className="text-[10.5px] font-extrabold opacity-90 num-tabular min-w-[46px] text-right shrink-0">
                          {durLabel}
                        </span>
                      )}
                    </button>
                    {liveDur > 0 && shownTime > 0 && (
                      <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#0284C7] transition-[width] duration-200"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    )}
                  </div>

                  {ep.sourceUrl && (
                    <button
                      type="button"
                      onClick={() => openExternalSafe(ep.sourceUrl)}
                      className="self-start text-[11px] font-bold text-[#0284C7] inline-flex items-center gap-1"
                    >
                      <span>Official Source</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  )}
                </>
              );
            })()}

            {slide.kind === 'video' && (() => {
              const vid = slide.video;
              const embedUrl = buildYoutubeNoCookieEmbedUrl(vid.videoId);
              const isPlayingHere =
                playingVideoSlideId === slide.id && activeSlideId === slide.id && Boolean(embedUrl);
              const cleanPlaylist = stripExternalEmojis(vid.playlistTitle);
              const cleanSummary = stripExternalEmojis(vid.summary);
              const thumbBroken = Boolean(brokenThumbs[vid.videoId]);

              return (
                <>
                  <div className="space-y-0.5">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 truncate">
                      {cleanPlaylist}
                    </p>
                    <h3 className="text-[13.5px] font-black text-[#0F172A] leading-snug line-clamp-2">
                      {cleanTitle}
                    </h3>
                  </div>

                  {isPlayingHere && embedUrl ? (
                    <div className="rounded-2xl overflow-hidden bg-slate-950 aspect-video max-h-[210px] w-full border border-slate-300 mx-auto">
                      <iframe
                        src={embedUrl}
                        title={cleanTitle}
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
                        requestGlobalAudioPause();
                        setPlayingVideoSlideId(slide.id);
                      }}
                      aria-label={`Play video: ${cleanTitle}`}
                      className="relative rounded-2xl overflow-hidden bg-slate-900 aspect-video max-h-[210px] w-full border border-slate-200 mx-auto flex items-center justify-center group"
                    >
                      {!thumbBroken ? (
                        <img
                          src={buildYoutubeThumbUrl(vid.videoId)}
                          alt={cleanTitle}
                          loading="lazy"
                          decoding="async"
                          onError={() =>
                            setBrokenThumbs((prev) => ({ ...prev, [vid.videoId]: true }))
                          }
                          className="absolute inset-0 w-full h-full object-cover"
                        />
                      ) : (
                        <div className="absolute inset-0 bg-slate-100 flex items-center justify-center text-slate-400">
                          <Video className="w-10 h-10" />
                        </div>
                      )}
                      <span
                        aria-hidden="true"
                        className="absolute inset-0 bg-slate-950/25"
                      />
                      <span className="relative z-10 w-12 h-12 rounded-full bg-white text-[#0284C7] shadow-md flex items-center justify-center group-active:scale-95 transition-transform">
                        <Play className="w-5 h-5 fill-current ml-0.5" />
                      </span>
                      {vid.durationSec > 0 && (
                        <span className="absolute bottom-2 right-2 z-10 px-1.5 py-0.5 rounded-md bg-slate-950/80 text-white text-[10px] font-extrabold num-tabular leading-none">
                          {formatClock(vid.durationSec)}
                        </span>
                      )}
                    </button>
                  )}

                  {cleanSummary && (
                    <p className="text-[11.5px] font-normal text-[#334155] leading-snug line-clamp-2">
                      {cleanSummary}
                    </p>
                  )}
                </>
              );
            })()}
          </div>

          {/* Integrated Bottom Action Bar inside Card (zero overlap with BottomNav or GlobalMiniPlayer) */}
          <div className="mt-auto pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                haptics.tap('light');
                if (slide.kind === 'band_upgrade' || slide.kind === 'quiz') {
                  onOpenCourseSlug(slide.courseSlug);
                } else {
                  onOpenFreeMedia();
                }
              }}
              className="h-8 px-3 rounded-xl bg-sky-50 border border-sky-200 text-[#0284C7] text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 active:scale-95 transition-transform outline-none focus:outline-none focus-visible:outline-none"
            >
              <span>
                {slide.kind === 'band_upgrade' || slide.kind === 'quiz'
                  ? 'Open Course'
                  : 'All Episodes'}
              </span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              {slide.kind === 'quiz' && vocab && (
                <button
                  type="button"
                  onClick={() => handleAddVocab(vocab)}
                  aria-label={wordAdded ? 'Added to Words FSRS' : `Add ${vocab.word} to Words FSRS`}
                  className={`h-8 px-2.5 rounded-xl border text-[11px] font-extrabold inline-flex items-center gap-1 outline-none focus:outline-none focus-visible:outline-none ${
                    wordAdded
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                      : 'bg-slate-50 border-slate-200 text-[#0284C7]'
                  }`}
                >
                  {wordAdded ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>{wordAdded ? 'Added' : 'FSRS'}</span>
                </button>
              )}

              {isMedia && (
                <button
                  type="button"
                  onClick={() => handleToggleMediaSave(mediaId)}
                  aria-label={mediaSaved ? 'Remove saved item' : 'Save media item'}
                  className={`h-8 px-2.5 rounded-xl border text-[11px] font-extrabold inline-flex items-center gap-1 outline-none focus:outline-none focus-visible:outline-none ${
                    mediaSaved
                      ? 'bg-amber-50 border-amber-300 text-amber-700'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  <Bookmark className={`w-3.5 h-3.5 ${mediaSaved ? 'fill-current' : ''}`} />
                  <span>{mediaSaved ? 'Saved' : 'Save'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  haptics.tap('light');
                  shareReelLink(shareUrl, shareText, () => flashToast('Link copied'));
                }}
                aria-label="Share reel"
                className="w-8 h-8 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 flex items-center justify-center active:scale-95 transition-transform outline-none focus:outline-none focus-visible:outline-none"
              >
                <Share2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-1.5 overflow-hidden">
      {/* Single Compact Top Bar (~42px): Back button + inline filter pills */}
      <div className="h-[42px] shrink-0 flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            haptics.tap('light');
            setPlayingVideoSlideId(null);
            onBack();
          }}
          aria-label="Back to Courses"
          className="w-8 h-8 rounded-full bg-white border border-slate-200 text-[#0F172A] shadow-[0_1px_0_#CBD5E1] flex items-center justify-center shrink-0 active:scale-95 transition-transform outline-none focus:outline-none focus-visible:outline-none"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>

        <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
          {REEL_FILTERS.map((f) => {
            const active = filter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  haptics.select();
                  setFilter(f.id);
                }}
                className={`h-7 px-2.5 rounded-full text-[11px] font-black border shrink-0 transition-colors outline-none focus:outline-none focus-visible:outline-none ${
                  active
                    ? 'bg-[#0284C7] border-[#0284C7] text-white'
                    : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Flex Viewport Scroller + Floating Zero-CLS Toast */}
      <div className="relative flex-1 min-h-0">
        {toast && (
          <div className="pointer-events-none absolute top-2 inset-x-3 z-30 flex justify-center">
            <div className="rounded-full bg-emerald-600 text-white px-3 py-1.5 text-[11px] font-extrabold shadow-md inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{toast}</span>
            </div>
          </div>
        )}

        {slides.length === 0 ? (
          <div className="h-full rounded-[24px] bg-white border border-slate-200 p-6 flex items-center justify-center text-center text-xs font-bold text-slate-500">
            No reels available for this filter yet.
          </div>
        ) : (
          <div
            ref={scrollerRef}
            className="h-full overflow-y-auto snap-y snap-mandatory no-scrollbar"
          >
            {slides.map((slide, idx) => renderSlide(slide, idx))}
          </div>
        )}
      </div>
    </div>
  );
}
