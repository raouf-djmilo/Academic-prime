// Academic Reels Vertical Learning Feed (v44.3 — Adjusted height clearance after Courses header removal)
// - Scroll-snap vertical feed mixing Band 5->8 cards, Quick Quizzes, and Free External audio/video
// - Strictly one active YouTube Lite Video Facade iframe via IntersectionObserver (threshold 0.65); unmounts on scroll away
// - Audio slides reuse singleton globalAudioPlayer (MP3 HTTPS only) and pause automatically on video play
// - Flat clean surfaces (no blur filters, no neon borders, no emojis); zero Stars/Coins buttons on Free External media
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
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
import type { MediaCacheTier, MediaIndexPayload, MediaProgressRecord } from '../types/mediaLibrary';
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

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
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
  onSaveToSrs?: (entry: UnitModule['guidebookVocab'][number]) => void;
  onOpenCourseSlug: (slug: string) => void;
  onOpenFreeMedia: () => void;
}

export function AcademicReelsView({
  cards,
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
  const [tier, setTier] = useState<MediaCacheTier>('FALLBACK');
  const [filter, setFilter] = useState<ReelFilter>('mix');
  const [activeSlideId, setActiveSlideId] = useState<string | null>(null);
  const [playingVideoSlideId, setPlayingVideoSlideId] = useState<string | null>(null);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, MediaProgressRecord>>({});
  const [toast, setToast] = useState<string | null>(null);

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<Map<string, HTMLElement>>(new Map());

  const flashToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2000);
  };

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
        setTier(res.tier);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [store]);

  const slides = useMemo(
    () => buildAcademicReelsDeck(mediaIndex, filter),
    [mediaIndex, filter]
  );

  const savedMediaSet = useMemo(() => new Set(savedIds), [savedIds]);
  const savedWordsSet = useMemo(
    () => new Set(cards.map((c) => c.word.trim().toLowerCase())),
    [cards]
  );

  // Reset scroll position and unmount any video iframe when filter changes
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

  const activeIdx = Math.max(
    0,
    slides.findIndex((s) => s.id === activeSlideId)
  );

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

  const renderSlide = (slide: AcademicReelSlide) => {
    const isMedia = slide.kind === 'audio' || slide.kind === 'video';
    const mediaId =
      slide.kind === 'audio' ? slide.episode.id : slide.kind === 'video' ? slide.video.id : '';
    const vocab =
      slide.kind === 'band_upgrade' ? slide.vocab : slide.kind === 'quiz' ? slide.vocab : undefined;
    const wordAdded = vocab ? savedWordsSet.has(vocab.word.trim().toLowerCase()) : false;
    const mediaSaved = isMedia ? savedMediaSet.has(mediaId) : false;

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
        : slide.kind === 'audio'
        ? slide.episode.title
        : slide.video.title;

    return (
      <article
        key={slide.id}
        data-reel-id={slide.id}
        ref={(el) => {
          if (el) slideRefs.current.set(slide.id, el);
          else slideRefs.current.delete(slide.id);
        }}
        className="snap-start snap-always h-full shrink-0 p-3 flex items-stretch gap-2.5"
      >
        {/* Main Reel Card Body */}
        <div className="flex-1 min-w-0 rounded-[24px] bg-white border border-slate-200 shadow-[0_3px_0_#CBD5E1] p-4 flex flex-col justify-between gap-2.5 overflow-y-auto">
          {/* Card Header Badges */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span
                className={`px-2 py-0.5 rounded-full border text-[9.5px] font-extrabold uppercase leading-none ${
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
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9.5px] font-extrabold leading-none">
                  Free · External
                </span>
              )}
            </div>
            <span className="text-[10px] font-bold text-slate-400 num-tabular shrink-0">
              {slides.findIndex((s) => s.id === slide.id) + 1}/{slides.length}
            </span>
          </div>

          {/* Slide Content by Kind */}
          {slide.kind === 'band_upgrade' && (
            <div className="space-y-2.5 my-auto">
              <h3 className="text-[15px] font-black text-[#0F172A] leading-snug">
                {slide.hook}
              </h3>

              <div className="rounded-2xl bg-rose-50/85 border border-rose-200 px-3 py-2 space-y-0.5">
                <p className="text-[9.5px] font-extrabold uppercase tracking-wider text-rose-700">
                  Weak (Band 5)
                </p>
                <p className="text-[12.5px] font-normal text-rose-950 leading-relaxed">
                  {slide.weak}
                </p>
              </div>

              <div className="rounded-2xl bg-emerald-50/85 border border-emerald-200 px-3 py-2 space-y-0.5">
                <p className="text-[9.5px] font-extrabold uppercase tracking-wider text-emerald-700">
                  Strong (Band 8)
                </p>
                <p className="text-[12.5px] font-normal text-emerald-950 leading-relaxed">
                  {slide.strong}
                </p>
              </div>

              <p className="text-[12px] font-normal text-[#334155] leading-relaxed">
                {slide.why}
              </p>

              <div className="rounded-xl bg-sky-50/75 border border-sky-200 px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[12.5px] font-black text-[#0F172A] truncate">
                    {slide.vocab.word}{' '}
                    <span className="text-[10.5px] font-semibold text-slate-500">
                      {slide.vocab.ipa}
                    </span>
                  </p>
                  <p className="text-[11px] font-normal text-[#334155] truncate">
                    {slide.vocab.meaningEn}
                  </p>
                </div>
                <span className="px-1.5 py-0.5 rounded-full bg-white border border-sky-200 text-[#0284C7] text-[9px] font-extrabold shrink-0">
                  {slide.vocab.bandLevel}
                </span>
              </div>
            </div>
          )}

          {slide.kind === 'quiz' && (() => {
            const picked = quizAnswers[slide.id];
            const answered = picked !== undefined;
            return (
              <div className="space-y-2.5 my-auto">
                <h3 className="text-[14.5px] font-black text-[#0F172A] leading-snug">
                  {slide.prompt}
                </h3>
                <div className="space-y-1.5">
                  {slide.options.map((opt, idx) => {
                    const isPicked = picked === idx;
                    const isCorrect = idx === slide.correctIndex;
                    let cls = 'bg-slate-50 border-slate-200 text-slate-800';
                    if (answered) {
                      if (isCorrect) cls = 'bg-emerald-50 border-emerald-400 text-emerald-950';
                      else if (isPicked) cls = 'bg-rose-50 border-rose-400 text-rose-950';
                      else cls = 'bg-slate-50 border-slate-200 text-slate-400';
                    }
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          if (isCorrect) haptics.success();
                          else haptics.error();
                          setQuizAnswers((prev) => ({ ...prev, [slide.id]: idx }));
                        }}
                        className={`w-full text-left rounded-xl border px-3 py-2 text-[12px] font-semibold leading-snug transition-colors ${cls}`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
                {answered && (
                  <p className="text-[12px] font-normal text-[#334155] bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 leading-relaxed">
                    {slide.explanation}
                  </p>
                )}
              </div>
            );
          })()}

          {slide.kind === 'audio' && (() => {
            const ep = slide.episode;
            const isCurrent = playerSnap.activeTrack?.id === ep.id;
            const isPlaying = isCurrent && playerSnap.isPlaying;
            const resumeSec = getMediaResumeSeconds(progressMap[ep.id]);
            const shownTime = isCurrent ? playerSnap.currentTime : resumeSec;
            const dur = isCurrent && playerSnap.duration > 0 ? playerSnap.duration : ep.durationSec;
            const pct = dur > 0 ? Math.min(100, Math.max(0, (shownTime / dur) * 100)) : 0;

            return (
              <div className="space-y-3 my-auto">
                <div className="w-11 h-11 rounded-2xl bg-sky-50 border border-sky-200 text-[#0284C7] flex items-center justify-center">
                  <Headphones className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500">
                    {ep.showTitle}
                  </p>
                  <h3 className="text-[15px] font-black text-[#0F172A] leading-snug">
                    {ep.title}
                  </h3>
                  {ep.summary && (
                    <p className="text-[12px] font-normal text-[#334155] leading-relaxed line-clamp-4">
                      {ep.summary}
                    </p>
                  )}
                </div>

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
                    <span className="inline-flex items-center gap-1.5">
                      {isPlaying ? (
                        <Pause className="w-3.5 h-3.5 fill-current" />
                      ) : (
                        <Play className="w-3.5 h-3.5 fill-current" />
                      )}
                      <span>
                        {isPlaying
                          ? 'Playing in Mini-Player'
                          : resumeSec >= 5
                          ? `Resume from ${formatClock(resumeSec)}`
                          : 'Play Podcast'}
                      </span>
                    </span>
                    {dur > 0 && (
                      <span className="text-[10.5px] font-extrabold opacity-90 num-tabular">
                        {formatClock(shownTime)} / {formatClock(dur)}
                      </span>
                    )}
                  </button>
                  {dur > 0 && shownTime > 0 && (
                    <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#0284C7]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  )}
                </div>

                {ep.sourceUrl && (
                  <button
                    type="button"
                    onClick={() => openExternalSafe(ep.sourceUrl)}
                    className="text-[11px] font-bold text-[#0284C7] inline-flex items-center gap-1"
                  >
                    <span>Official Source</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })()}

          {slide.kind === 'video' && (() => {
            const vid = slide.video;
            const embedUrl = buildYoutubeNoCookieEmbedUrl(vid.videoId);
            const isPlayingHere =
              playingVideoSlideId === slide.id && activeSlideId === slide.id && Boolean(embedUrl);

            return (
              <div className="space-y-2.5 my-auto">
                <div className="space-y-0.5">
                  <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500">
                    {vid.playlistTitle}
                  </p>
                  <h3 className="text-[14.5px] font-black text-[#0F172A] leading-snug line-clamp-2">
                    {vid.title}
                  </h3>
                </div>

                {isPlayingHere && embedUrl ? (
                  <div className="rounded-2xl overflow-hidden bg-slate-950 aspect-video w-full border border-slate-300">
                    <iframe
                      src={embedUrl}
                      title={vid.title}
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
                    className="w-full rounded-2xl bg-slate-50 border border-slate-200 px-3.5 py-5 flex flex-col items-center justify-center gap-1.5 text-center active:bg-slate-100"
                  >
                    <span className="w-11 h-11 rounded-2xl bg-sky-50 border border-sky-200 text-[#0284C7] flex items-center justify-center">
                      <Play className="w-5 h-5 fill-current ml-0.5" />
                    </span>
                    <span className="text-[12.5px] font-black text-[#0F172A]">Tap to Play Video</span>
                    <span className="text-[10.5px] font-normal text-slate-500">
                      Lite facade · unmounts on scroll
                    </span>
                  </button>
                )}

                {vid.summary && (
                  <p className="text-[11.5px] font-normal text-[#334155] leading-relaxed line-clamp-2">
                    {vid.summary}
                  </p>
                )}
              </div>
            );
          })()}

          {/* Footer link cue */}
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 text-[10.5px] font-semibold text-slate-500">
            <span className="truncate">
              {slide.kind === 'band_upgrade' || slide.kind === 'quiz'
                ? slide.courseTitle
                : 'Tap Open for full library'}
            </span>
            {activeIdx < slides.length - 1 && (
              <span className="inline-flex items-center gap-0.5 shrink-0 text-slate-400">
                <span>Swipe</span>
                <ChevronDown className="w-3 h-3" />
              </span>
            )}
          </div>
        </div>

        {/* Right Vertical Action Rail (Clean Lucide icons, zero emoji/blur) */}
        <div className="w-[50px] shrink-0 flex flex-col items-center justify-end gap-2.5 pb-1">
          {!isMedia && vocab && (
            <button
              type="button"
              onClick={() => handleAddVocab(vocab)}
              aria-label={wordAdded ? 'Added to Words FSRS' : `Add ${vocab.word} to Words FSRS`}
              className="flex flex-col items-center gap-1 outline-none focus:outline-none focus-visible:outline-none"
            >
              <span
                className={`w-10 h-10 rounded-full border flex items-center justify-center shadow-[0_2px_0_#CBD5E1] ${
                  wordAdded
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                    : 'bg-white border-slate-200 text-[#0284C7]'
                }`}
              >
                {wordAdded ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              </span>
              <span className="text-[9.5px] font-extrabold text-slate-600 leading-none">
                {wordAdded ? 'Added' : '+ FSRS'}
              </span>
            </button>
          )}

          {isMedia && (
            <button
              type="button"
              onClick={() => handleToggleMediaSave(mediaId)}
              aria-label={mediaSaved ? 'Remove saved item' : 'Save media item'}
              className="flex flex-col items-center gap-1 outline-none focus:outline-none focus-visible:outline-none"
            >
              <span
                className={`w-10 h-10 rounded-full border flex items-center justify-center shadow-[0_2px_0_#CBD5E1] ${
                  mediaSaved
                    ? 'bg-amber-50 border-amber-300 text-amber-700'
                    : 'bg-white border-slate-200 text-slate-700'
                }`}
              >
                <Bookmark className={`w-4 h-4 ${mediaSaved ? 'fill-current' : ''}`} />
              </span>
              <span className="text-[9.5px] font-extrabold text-slate-600 leading-none">
                {mediaSaved ? 'Saved' : 'Save'}
              </span>
            </button>
          )}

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
            aria-label={isMedia ? 'Open Free Media library' : 'Open linked course'}
            className="flex flex-col items-center gap-1 outline-none focus:outline-none focus-visible:outline-none"
          >
            <span className="w-10 h-10 rounded-full bg-white border border-slate-200 text-[#0284C7] flex items-center justify-center shadow-[0_2px_0_#CBD5E1]">
              {isMedia ? (
                slide.kind === 'audio' ? (
                  <Headphones className="w-4 h-4" />
                ) : (
                  <Video className="w-4 h-4" />
                )
              ) : (
                <ArrowUpRight className="w-4 h-4" />
              )}
            </span>
            <span className="text-[9.5px] font-extrabold text-slate-600 leading-none">Open</span>
          </button>

          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              shareReelLink(shareUrl, shareText, () => flashToast('Link copied'));
            }}
            aria-label="Share reel"
            className="flex flex-col items-center gap-1 outline-none focus:outline-none focus-visible:outline-none"
          >
            <span className="w-10 h-10 rounded-full bg-white border border-slate-200 text-slate-700 flex items-center justify-center shadow-[0_2px_0_#CBD5E1]">
              <Share2 className="w-4 h-4" />
            </span>
            <span className="text-[9.5px] font-extrabold text-slate-600 leading-none">Share</span>
          </button>
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-2 pb-1">
      {/* Filter Pills + Status */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 px-0.5">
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
        {tier !== 'R2_FRESH' && (
          <span className="text-[9.5px] font-bold text-slate-500 shrink-0">
            {tier === 'R2_STALE' ? 'Cached' : 'Starter'}
          </span>
        )}
      </div>

      {toast && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-[11px] font-bold text-emerald-800 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Vertical Scroll-Snap Reels Deck (clears BottomNav + optional GlobalMiniPlayer) */}
      {slides.length === 0 ? (
        <div className="tactile-25d rounded-2xl bg-white p-6 text-center text-xs font-bold text-slate-500">
          No reels available for this filter yet.
        </div>
      ) : (
        <div
          ref={scrollerRef}
          className="h-[calc(100svh-264px-var(--pa-mini-player-offset,0px)-env(safe-area-inset-bottom,0px))] min-h-[340px] max-h-[580px] overflow-y-auto snap-y snap-mandatory no-scrollbar rounded-[28px] bg-slate-200/55 border border-slate-200/90"
        >
          {slides.map(renderSlide)}
        </div>
      )}
    </div>
  );
}
