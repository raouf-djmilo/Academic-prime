// Courses Hub (v44.4 — Reels focus mode, header-free top, 3-way Explore sub-switcher & lazy Media/Reels)
// - 3-tab liquid-glass-bar: Explore | My Courses | Words (N)
// - Flat tactile surfaces (no blur filters, no neon borders, no emojis); Blue Sky (#0EA5E9 -> #0284C7) Stars buttons
import React, { Suspense, lazy, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Clock,
  Layers,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { SrsCard, UnitModule } from '../types/ielts';
import { haptics } from '../services/tgServerless';
import {
  buildClientCourseRecommendations,
  fetchCourseBundles,
  fetchCoursesCatalog,
  purchaseBundleWithStars,
  saveCourseReferral,
  type CourseBundleItem,
  type CourseCoverTone,
  type CourseSummary,
} from '../services/coursesClient';
import {
  canConsumeDeepLink,
  type PendingDeepLink,
} from '../games/core/deepLinkRouter';
import { HudCoinIcon } from './icons/HudMetricIcons';
import { TelegramStarIcon } from './icons/TelegramStarIcon';
import { VocabSrs } from './VocabSrs';

const CourseDetailSheet = lazy(() =>
  import('./CourseDetailSheet').then((m) => ({ default: m.CourseDetailSheet }))
);
const TeachOnAcademicSheet = lazy(() =>
  import('./TeachOnAcademicSheet').then((m) => ({ default: m.TeachOnAcademicSheet }))
);
const MediaLibraryView = lazy(() =>
  import('./MediaLibraryView').then((m) => ({ default: m.MediaLibraryView }))
);
const AcademicReelsView = lazy(() =>
  import('./AcademicReelsView').then((m) => ({ default: m.AcademicReelsView }))
);

function AcademicReelsSkeleton() {
  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2" aria-label="Loading academic reels">
      <div className="h-[42px] shrink-0 rounded-full bg-slate-200 animate-pulse" />
      <div className="flex-1 min-h-0 w-full rounded-[24px] bg-white border border-slate-200 animate-pulse" />
    </div>
  );
}

function MediaLibrarySkeleton() {
  return (
    <div className="space-y-2.5" aria-label="Loading free media">
      <div className="h-10 w-full rounded-2xl bg-white border border-slate-200 animate-pulse" />
      <div className="h-28 w-full rounded-2xl bg-white border border-slate-200 animate-pulse" />
      <div className="h-28 w-full rounded-2xl bg-white border border-slate-200 animate-pulse" />
    </div>
  );
}

function CourseDetailSkeleton() {
  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-900/40 flex items-end sm:items-center justify-center p-0 sm:p-4"
      aria-label="Loading course"
    >
      <div className="w-full max-w-lg rounded-t-[28px] sm:rounded-[28px] bg-[#F8FAFC] border border-slate-200 p-4 space-y-3">
        <div className="h-5 w-2/3 rounded-lg bg-slate-200 animate-pulse" />
        <div className="h-20 w-full rounded-2xl bg-white border border-slate-200 animate-pulse" />
        <div className="h-12 w-full rounded-2xl bg-white border border-slate-200 animate-pulse" />
        <div className="h-12 w-full rounded-2xl bg-white border border-slate-200 animate-pulse" />
      </div>
    </div>
  );
}

type HubTab = 'explore' | 'my' | 'words';
type CourseFilter = 'all' | 'free' | 'coins' | 'pro' | 'ielts' | 'speaking' | 'writing' | 'vocab';

interface CoursesHubProps {
  cards: SrsCard[];
  units?: UnitModule[];
  isPro: boolean;
  coins: number;
  openFreeMediaNonce?: number;
  pendingCourseDeepLink?: PendingDeepLink | null;
  authReady?: boolean;
  splashDone?: boolean;
  consumedDeepLinks?: ReadonlySet<string>;
  onConsumeDeepLink?: (key: string) => void;
  onRateCard: (cardId: string, rating: 'again' | 'good' | 'easy') => void;
  onSaveToSrs?: (entry: UnitModule['guidebookVocab'][number]) => void;
  onExploreLearn?: () => void;
  onCoinsChange?: (nextCoins: number) => void;
  onXpEarned?: (xpDelta: number) => void;
  onSyncCourseVocab?: (cards: SrsCard[]) => number;
}

const FILTER_PILLS: { id: CourseFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'free', label: 'Free' },
  { id: 'coins', label: 'Coins' },
  { id: 'pro', label: 'PRO' },
  { id: 'ielts', label: 'IELTS' },
  { id: 'speaking', label: 'Speaking' },
  { id: 'writing', label: 'Writing' },
  { id: 'vocab', label: 'Vocab' },
];

const TONE_BADGE_MAP: Record<CourseCoverTone, string> = {
  sky: 'bg-sky-50 border-sky-200 text-[#0284C7]',
  emerald: 'bg-emerald-50 border-emerald-200 text-emerald-700',
  amber: 'bg-amber-50 border-amber-200 text-amber-700',
  slate: 'bg-slate-100 border-slate-200 text-slate-700',
  indigo: 'bg-indigo-50 border-indigo-200 text-indigo-700',
};

const BLUE_SKY_PILL_STYLE: React.CSSProperties = {
  background: 'linear-gradient(135deg, #0EA5E9 0%, #0284C7 100%)',
  borderColor: '#0284C7',
  color: '#FFFFFF',
  boxShadow: '0 2px 8px rgba(2, 132, 199, 0.22)',
  ['--lip-color' as string]: '#0369A1',
};

export function CoursesHub({
  cards,
  units = [],
  isPro,
  coins,
  openFreeMediaNonce = 0,
  pendingCourseDeepLink = null,
  authReady = true,
  splashDone = true,
  consumedDeepLinks,
  onConsumeDeepLink,
  onRateCard,
  onSaveToSrs,
  onExploreLearn,
  onCoinsChange,
  onXpEarned,
  onSyncCourseVocab,
}: CoursesHubProps) {
  const [tab, setTab] = useState<HubTab>('explore');
  const [exploreSub, setExploreSub] = useState<'courses' | 'media' | 'reels'>('courses');
  const [prevExploreSub, setPrevExploreSub] = useState<'courses' | 'media'>('courses');
  const isReelsFocus = tab === 'explore' && exploreSub === 'reels';

  useEffect(() => {
    if (openFreeMediaNonce > 0) {
      setTab('explore');
      setPrevExploreSub('media');
      setExploreSub('media');
    }
  }, [openFreeMediaNonce]);

  // Lock outer body scroll in Reels focus mode so headers never slide behind TopHud
  useEffect(() => {
    if (!isReelsFocus) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.scrollTo(0, 0);
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isReelsFocus]);
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [bundles, setBundles] = useState<CourseBundleItem[]>([]);
  const [catalogPro, setCatalogPro] = useState(isPro);
  const [catalogCoins, setCatalogCoins] = useState(coins);
  const [loading, setLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [filter, setFilter] = useState<CourseFilter>('all');
  const [selected, setSelected] = useState<{
    courseId: string;
    lessonId?: string | null;
    lessonIndex?: number | null;
  } | null>(null);
  const [teachOpen, setTeachOpen] = useState(false);
  const [busyBundleId, setBusyBundleId] = useState<string | null>(null);
  const [bundleNotice, setBundleNotice] = useState<{ text: string; tone: 'teal' | 'amber' } | null>(null);

  const dueCount = useMemo(
    () => cards.filter((c) => c.dueAt <= Date.now()).length,
    [cards]
  );

  const effectivePro = catalogPro || isPro;
  const effectiveCoins = Math.max(0, Number.isFinite(coins) ? coins : catalogCoins);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setCatalogError(null);
    try {
      const [res, bList] = await Promise.all([
        fetchCoursesCatalog(isPro, coins),
        fetchCourseBundles(),
      ]);
      if (res.ok) {
        setCourses(res.courses || []);
        setBundles(bList || []);
        setCatalogPro(res.isPro);
        setCatalogCoins(res.coinsBalance);
        if (typeof res.coinsBalance === 'number') onCoinsChange?.(res.coinsBalance);
      } else {
        setCatalogError(res.error || 'Could not load courses.');
      }
    } finally {
      setLoading(false);
    }
  }, [isPro, coins, onCoinsChange]);

  useEffect(() => {
    loadCatalog();
  }, [isPro]);

  // Deterministic startapp deep-link consumption for c_<slug> and c_<slug>_l_<lessonIndex>
  useEffect(() => {
    if (!pendingCourseDeepLink || loading || courses.length === 0) return;
    if (
      !canConsumeDeepLink({
        intent: pendingCourseDeepLink,
        authReady,
        splashDone,
        targetMounted: true,
        consumedKeys: consumedDeepLinks || new Set(),
      })
    ) {
      return;
    }
    const target = courses.find(
      (c) =>
        c.slug.toLowerCase() === pendingCourseDeepLink.value.toLowerCase() ||
        c.courseId.toLowerCase() === pendingCourseDeepLink.value.toLowerCase()
    );
    onConsumeDeepLink?.(pendingCourseDeepLink.key);
    if (target) {
      if (pendingCourseDeepLink.refUserId) {
        saveCourseReferral(target.slug, pendingCourseDeepLink.refUserId);
      }
      setTab('explore');
      setSelected({
        courseId: target.courseId,
        lessonIndex: pendingCourseDeepLink.lessonIndex ?? null,
      });
    }
  }, [pendingCourseDeepLink, loading, courses, authReady, splashDone, consumedDeepLinks, onConsumeDeepLink]);

  const myCourses = useMemo(
    () => courses.filter((c) => c.owned || c.completedLessons > 0),
    [courses]
  );

  const recommendations = useMemo(
    () => buildClientCourseRecommendations(courses, 3),
    [courses]
  );

  const filteredCourses = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return courses.filter((c) => {
      if (filter === 'free' && c.accessType !== 'free') return false;
      if (filter === 'coins' && c.accessType !== 'coins') return false;
      if (filter === 'pro' && c.accessType !== 'standard' && c.accessType !== 'signature') return false;
      if (
        (filter === 'ielts' || filter === 'speaking' || filter === 'writing' || filter === 'vocab') &&
        c.category !== filter &&
        !c.tags.some((t) => t.toLowerCase() === filter)
      ) {
        return false;
      }
      if (!q) return true;
      if (c.searchKey) return c.searchKey.includes(q);
      return (
        c.title.toLowerCase().includes(q) ||
        c.subtitle.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.level.toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [courses, deferredQuery, filter]);

  const showingRecommendations =
    !loading && !catalogError && !deferredQuery.trim() && filter === 'all' && recommendations.length > 0;
  const topContinueCourseId =
    showingRecommendations && recommendations[0]?.reason === 'continue'
      ? recommendations[0].course.courseId
      : null;
  const exploreListCourses = useMemo(() => {
    if (!showingRecommendations || filteredCourses.length < 4) return filteredCourses;
    const hideId =
      topContinueCourseId ||
      (recommendations[0]?.course.courseId === filteredCourses[0]?.courseId
        ? recommendations[0].course.courseId
        : null);
    return hideId ? filteredCourses.filter((c) => c.courseId !== hideId) : filteredCourses;
  }, [showingRecommendations, filteredCourses, topContinueCourseId, recommendations]);

  const activeIdx = tab === 'explore' ? 0 : tab === 'my' ? 1 : 2;

  return (
    <div
      className={
        isReelsFocus
          ? 'fixed inset-x-0 bottom-0 top-[calc(66px+env(safe-area-inset-top,0px))] z-20 max-w-lg mx-auto px-3 pt-1.5 flex flex-col overflow-hidden bg-[#F2F4F8]'
          : tab === 'words'
          ? 'max-w-lg mx-auto px-4 pt-4 scroll-mt-20 space-y-2.5'
          : 'max-w-lg mx-auto px-4 pt-5 scroll-mt-20 pb-nav-safe space-y-3'
      }
      style={
        isReelsFocus
          ? {
              paddingBottom:
                'calc(80px + var(--pa-mini-player-offset, 0px) + env(safe-area-inset-bottom, 0px))',
            }
          : undefined
      }
    >
      {/* 3-Tab Liquid Glass Segmented Switcher (hidden during Reels focus mode) */}
      {!isReelsFocus && (
      <div
        role="tablist"
        aria-label="Courses sections"
        className="liquid-glass-bar w-full grid grid-cols-3 p-1"
        style={{ ['--active-idx' as string]: activeIdx }}
      >
        <div
          aria-hidden="true"
          className="liquid-glass-lens pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/3)] z-[1]"
          style={{ transform: `translateX(${activeIdx * 100}%)` }}
        />
        {(
          [
            { id: 'explore', label: 'Explore' },
            { id: 'my', label: 'My Courses' },
            { id: 'words', label: `Words (${dueCount})` },
          ] as const
        ).map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                haptics.select();
                setTab(item.id);
              }}
              className={`relative z-10 h-8 rounded-full text-[11.5px] sm:text-[12px] flex items-center justify-center whitespace-nowrap liquid-glass-press-subtle num-tabular ${
                active ? 'font-extrabold text-[#0F172A]' : 'font-bold text-slate-500'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>
      )}

      {/* ================= TAB 1: EXPLORE ================= */}
      {tab === 'explore' && (
        <div className={isReelsFocus ? 'flex-1 min-h-0 flex flex-col' : 'space-y-2.5'}>
          {/* Lightweight 3-way Sub-Switcher (hidden during Reels focus mode) */}
          {!isReelsFocus && (
          <div
            role="tablist"
            aria-label="Explore content type"
            className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-200/70 border border-slate-200/90"
          >
            {(
              [
                { id: 'courses', label: 'Courses' },
                { id: 'media', label: 'Free Media' },
                { id: 'reels', label: 'Reels' },
              ] as const
            ).map((sub) => {
              const active = exploreSub === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    haptics.select();
                    if (sub.id === 'reels' && exploreSub !== 'reels') {
                      setPrevExploreSub(exploreSub);
                    } else if (sub.id !== 'reels') {
                      setPrevExploreSub(sub.id);
                    }
                    setExploreSub(sub.id);
                  }}
                  className={`h-8 rounded-xl text-[11.5px] whitespace-nowrap transition-colors outline-none focus:outline-none focus-visible:outline-none ${
                    active
                      ? 'bg-white text-[#0F172A] font-black shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                      : 'text-slate-600 font-bold'
                  }`}
                >
                  {sub.label}
                </button>
              );
            })}
          </div>
          )}

          {exploreSub === 'media' ? (
            <Suspense fallback={<MediaLibrarySkeleton />}>
              <MediaLibraryView />
            </Suspense>
          ) : exploreSub === 'reels' ? (
            <Suspense fallback={<AcademicReelsSkeleton />}>
              <AcademicReelsView
                cards={cards}
                onBack={() => setExploreSub(prevExploreSub)}
                onSaveToSrs={onSaveToSrs}
                onOpenCourseSlug={(slug) => {
                  const target = courses.find(
                    (c) => c.slug.toLowerCase() === slug.toLowerCase()
                  );
                  if (target) {
                    setExploreSub('courses');
                    setSelected({ courseId: target.courseId });
                  } else {
                    setExploreSub('courses');
                  }
                }}
                onOpenFreeMedia={() => {
                  setPrevExploreSub('media');
                  setExploreSub('media');
                }}
              />
            </Suspense>
          ) : (
            <>
          {/* Instant Search */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search IELTS, speaking, writing, vocab..."
              className="w-full h-10 pl-9 pr-9 rounded-2xl bg-white border border-[#CBD5E1] text-[12px] font-bold text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Horizontal Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 px-0.5">
            {FILTER_PILLS.map((pill) => {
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
                </button>
              );
            })}
          </div>

          {/* Horizontal Deterministic Recommendations Strip (Zero AI, shown on clean Explore) */}
          {showingRecommendations && (
            <div className="space-y-1.5">
              <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500 px-0.5">
                Recommended for you
              </p>
              <div className="flex items-stretch gap-2 overflow-x-auto no-scrollbar pt-0.5 pb-1.5 px-0.5">
                {recommendations.map(({ course, reason }) => {
                  const badge =
                    reason === 'continue'
                      ? { label: 'Continue', cls: 'bg-sky-50 border-sky-200 text-[#0284C7]' }
                      : reason === 'free_pro'
                      ? {
                          label: course.accessType === 'free' ? 'Free Start' : 'PRO Free',
                          cls: 'bg-emerald-50 border-emerald-200 text-emerald-700',
                        }
                      : { label: 'Discover', cls: 'bg-amber-50 border-amber-200 text-amber-700' };
                  const recPct =
                    course.lessonCount > 0
                      ? Math.round((course.completedLessons / course.lessonCount) * 100)
                      : 0;
                  return (
                    <button
                      key={`rec-${course.courseId}`}
                      type="button"
                      onClick={() => {
                        haptics.tap('light');
                        setSelected({
                          courseId: course.courseId,
                          lessonId: reason === 'continue' ? course.nextLessonId : null,
                        });
                      }}
                      className="w-[200px] shrink-0 text-left tactile-25d tactile-25d-interactive rounded-2xl bg-white p-2.5 flex flex-col justify-between gap-1.5 outline-none focus:outline-none focus-visible:outline-none"
                      style={{ ['--lip-color' as string]: '#CBD5E1' }}
                    >
                      <div className="flex items-center justify-between gap-1.5 w-full">
                        <span
                          className={`px-1.5 py-0.5 rounded-full border text-[9px] font-extrabold leading-none shrink-0 ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                        {reason === 'continue' ? (
                          <span className="text-[9.5px] font-extrabold text-[#0284C7] num-tabular shrink-0">
                            {recPct}%
                          </span>
                        ) : reason === 'discover' ? (
                          course.owned ? (
                            <span className="px-1.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9px] font-extrabold leading-none shrink-0">
                              {course.accessSource === 'pro' ? 'PRO' : 'Owned'}
                            </span>
                          ) : course.accessType === 'free' ? (
                            <span className="px-1.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9px] font-extrabold leading-none shrink-0">
                              Free
                            </span>
                          ) : course.accessType === 'coins' ? (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[#0F172A] text-[9px] font-extrabold leading-none num-tabular shrink-0">
                              <HudCoinIcon size={11} />
                              <span>{course.pricing.priceCoins.toLocaleString()}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-[#0284C7] text-[9px] font-extrabold leading-none num-tabular shrink-0">
                              <TelegramStarIcon size={11} />
                              <span>{course.pricing.priceStars}</span>
                              {course.pricing.discountPct > 0 && (
                                <span className="text-emerald-700">-{course.pricing.discountPct}%</span>
                              )}
                            </span>
                          )
                        ) : null}
                      </div>
                      <p className="text-[12px] font-black text-[#0F172A] leading-snug line-clamp-2">
                        {course.title}
                      </p>
                      <span className="text-[10px] font-bold text-slate-500 num-tabular">
                        {course.lessonCount} lessons · {course.vocabCount}w
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Compact KV Bundles Strip (strictly hidden when courses:bundles_json is empty) */}
          {!loading && !catalogError && !deferredQuery.trim() && filter === 'all' && bundles.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500 px-0.5">
                Course Bundles
              </p>
              {bundleNotice && (
                <div
                  className={`rounded-xl px-3 py-1.5 text-[11.5px] font-bold border ${
                    bundleNotice.tone === 'teal'
                      ? 'bg-teal-50 border-teal-200 text-[#0F766E]'
                      : 'bg-[#FEFCE8] border-[#EAB308]/40 text-[#854D0E]'
                  }`}
                >
                  {bundleNotice.text}
                </div>
              )}
              <div className="space-y-2">
                {bundles.map((bundle) => {
                  const up = bundle.userPricing;
                  const canBuy = up ? up.purchasable : true;
                  const price = up ? up.priceStars : bundle.priceStars;
                  const base = up ? up.baseRemainingStars : bundle.baseTotalStars;
                  const disc = up ? up.discountPct : bundle.discountPct;
                  const isBusy = busyBundleId === bundle.bundleId;
                  return (
                    <div
                      key={bundle.bundleId}
                      className="tactile-25d rounded-2xl bg-white p-3 flex items-center justify-between gap-2.5 cv-auto"
                      style={{ ['--lip-color' as string]: '#CBD5E1' }}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[13px] font-black text-[#0F172A] truncate">
                            {bundle.title}
                          </span>
                          {canBuy && disc > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9px] font-extrabold leading-none">
                              -{disc}%
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-medium text-slate-500 truncate">
                          {up?.reason === 'already_owned_or_pro'
                            ? 'All included courses already unlocked'
                            : up?.reason === 'prorated'
                            ? `Prorated for ${up.remainingCourseIds.length} remaining course(s)`
                            : bundle.description || `${bundle.courseIds.length} courses included`}
                        </p>
                      </div>
                      {canBuy ? (
                        <button
                          type="button"
                          disabled={busyBundleId !== null}
                          onClick={async () => {
                            haptics.tap('medium');
                            setBusyBundleId(bundle.bundleId);
                            setBundleNotice(null);
                            try {
                              const res = await purchaseBundleWithStars(bundle.bundleId);
                              if (res.ok) {
                                haptics.success();
                                setBundleNotice({ text: 'Bundle unlocked! Reloading courses...', tone: 'teal' });
                                await loadCatalog();
                              } else if (res.status !== 'cancelled') {
                                setBundleNotice({
                                  text: res.error || 'Could not complete bundle checkout.',
                                  tone: 'amber',
                                });
                              }
                            } finally {
                              setBusyBundleId(null);
                            }
                          }}
                          className="h-8 px-2.5 rounded-xl border text-[11.5px] font-extrabold inline-flex items-center gap-1 shrink-0 num-tabular disabled:opacity-60"
                          style={BLUE_SKY_PILL_STYLE}
                        >
                          <TelegramStarIcon size={15} />
                          {base > price && (
                            <span className="text-[10px] line-through opacity-75">{base}</span>
                          )}
                          <span>{isBusy ? '...' : price}</span>
                        </button>
                      ) : (
                        <span className="h-8 px-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10.5px] font-black inline-flex items-center shrink-0">
                          Included
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Catalog Cards */}
          {loading ? (
            <div className="tactile-25d rounded-2xl bg-white p-6 text-center text-xs font-bold text-slate-500">
              Loading micro-courses...
            </div>
          ) : catalogError ? (
            <div className="tactile-25d rounded-2xl bg-white p-5 text-center space-y-2">
              <p className="text-xs font-bold text-slate-600">{catalogError}</p>
              <button
                type="button"
                onClick={loadCatalog}
                className="px-3.5 py-1.5 rounded-xl bg-[#0284C7] text-white text-xs font-black"
              >
                Retry
              </button>
            </div>
          ) : filteredCourses.length === 0 ? (
            <div className="tactile-25d rounded-2xl bg-white p-6 text-center text-xs font-bold text-slate-500">
              No courses match your search or filter.
            </div>
          ) : (
            <div className="space-y-2.5">
              {showingRecommendations && (
                <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500 px-0.5 pt-0.5">
                  {exploreListCourses.length < filteredCourses.length ? 'More courses' : 'All courses'}
                </p>
              )}
              {exploreListCourses.map((course) => {
                const toneCls = TONE_BADGE_MAP[course.coverTone] || TONE_BADGE_MAP.sky;
                const progressPct =
                  course.lessonCount > 0
                    ? Math.round((course.completedLessons / course.lessonCount) * 100)
                    : 0;
                return (
                  <button
                    key={course.courseId}
                    type="button"
                    onClick={() => {
                      haptics.tap('light');
                      setSelected({ courseId: course.courseId });
                    }}
                    className="w-full text-left tactile-25d tactile-25d-interactive rounded-2xl bg-white p-3.5 space-y-2.5 cv-auto"
                    style={{ ['--lip-color' as string]: '#CBD5E1' }}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0 space-y-1 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`px-2 py-0.5 rounded-full border text-[9.5px] font-extrabold uppercase leading-none ${toneCls}`}
                          >
                            {course.category}
                          </span>
                          <span className="px-1.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-[9.5px] font-extrabold leading-none">
                            {course.level}
                          </span>
                          {course.accessType === 'signature' && (
                            <span className="px-1.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700 text-[9.5px] font-extrabold leading-none">
                              Signature
                            </span>
                          )}
                        </div>
                        <h2 className="text-[14.5px] font-black text-[#0F172A] leading-snug">
                          {course.title}
                        </h2>
                        <p className="text-[11.5px] font-medium text-slate-500 leading-snug line-clamp-2">
                          {course.subtitle}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                      <div className="flex items-center gap-2.5 text-[10.5px] font-bold text-slate-500 num-tabular min-w-0">
                        <span className="inline-flex items-center gap-1 shrink-0">
                          <Layers className="w-3.5 h-3.5 text-slate-400" />
                          {course.lessonCount}
                        </span>
                        <span className="inline-flex items-center gap-1 shrink-0">
                          <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                          {course.vocabCount}w
                        </span>
                        <span className="inline-flex items-center gap-1 shrink-0">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          {course.estMinutes}m
                        </span>
                      </div>

                      {course.owned ? (
                        <span className="h-8 px-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-black inline-flex items-center gap-1 shrink-0 num-tabular">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>
                            {course.accessSource === 'pro'
                              ? 'PRO'
                              : progressPct > 0
                              ? `${progressPct}%`
                              : 'Owned'}
                          </span>
                        </span>
                      ) : course.accessType === 'free' ? (
                        <span className="h-8 px-3 rounded-xl bg-[#58CC02] border border-[#46A302] text-white text-[11.5px] font-black inline-flex items-center shrink-0">
                          Free
                        </span>
                      ) : course.accessType === 'coins' ? (
                        <span className="h-8 px-2.5 rounded-xl bg-white border border-[#CBD5E1] text-[#0F172A] text-[11.5px] font-extrabold inline-flex items-center gap-1 shrink-0 num-tabular">
                          <HudCoinIcon size={15} />
                          <span>{course.pricing.priceCoins.toLocaleString()}</span>
                        </span>
                      ) : (
                        <span
                          className="h-8 px-2.5 rounded-xl border text-[11.5px] font-extrabold inline-flex items-center gap-1 shrink-0 num-tabular"
                          style={BLUE_SKY_PILL_STYLE}
                        >
                          <TelegramStarIcon size={15} />
                          {course.pricing.discountPct > 0 && (
                            <span className="text-[10px] line-through opacity-75">
                              {course.pricing.basePriceStars}
                            </span>
                          )}
                          <span>{course.pricing.priceStars}</span>
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
          {/* Subtle Creator Program Entry */}
          <div className="pt-2 text-center">
            <button
              type="button"
              onClick={() => {
                haptics.tap('light');
                setTeachOpen(true);
              }}
              className="text-[11.5px] font-bold text-slate-500 hover:text-[#0284C7] underline underline-offset-4"
            >
              Teach on Academic · Submit a course
            </button>
          </div>
            </>
          )}
        </div>
      )}

      {/* ================= TAB 2: MY COURSES ================= */}
      {tab === 'my' && (
        <div className="space-y-2.5">
          {myCourses.length === 0 ? (
            <div className="tactile-25d rounded-2xl bg-white p-6 text-center space-y-2.5">
              <div className="w-11 h-11 rounded-2xl bg-sky-50 border border-sky-200 text-[#0284C7] flex items-center justify-center mx-auto">
                <BookOpen className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h2 className="text-[14.5px] font-black text-[#0F172A]">No courses yet</h2>
                <p className="text-[11.5px] font-medium text-slate-500 max-w-xs mx-auto leading-relaxed">
                  Enroll in a free blueprint or unlock a pack in Explore. Every course syncs its vocabulary straight to Words FSRS.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  haptics.tap('light');
                  setTab('explore');
                }}
                className="tactile-25d tactile-25d-interactive h-9 px-4 rounded-xl text-[12px] font-black"
                style={BLUE_SKY_PILL_STYLE}
              >
                Browse Explore
              </button>
            </div>
          ) : (
            myCourses.map((course) => {
              const pct =
                course.lessonCount > 0
                  ? Math.round((course.completedLessons / course.lessonCount) * 100)
                  : 0;
              return (
                <div
                  key={course.courseId}
                  className="tactile-25d rounded-2xl bg-white p-3.5 space-y-2.5 cv-auto"
                  style={{ ['--lip-color' as string]: '#CBD5E1' }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                        {course.category} · {course.level}
                        {course.accessSource === 'pro' ? ' · PRO' : ''}
                      </p>
                      <h2 className="text-[14px] font-black text-[#0F172A] leading-snug truncate">
                        {course.title}
                      </h2>
                    </div>
                    <span className="text-[11px] font-black text-[#0284C7] num-tabular shrink-0">
                      {course.completedLessons}/{course.lessonCount} lessons
                    </span>
                  </div>

                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#0284C7] transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      haptics.tap('light');
                      setSelected({
                        courseId: course.courseId,
                        lessonId: course.nextLessonId,
                      });
                    }}
                    className="w-full tactile-25d tactile-25d-interactive h-9 rounded-xl text-[12px] font-black flex items-center justify-center"
                    style={BLUE_SKY_PILL_STYLE}
                  >
                    {pct >= 100 ? 'Review Course' : 'Continue Learning'}
                  </button>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ================= TAB 3: WORDS (N) — FULL FSRS + BROWSE ================= */}
      {tab === 'words' && (
        <VocabSrs
          embedded
          cards={cards}
          units={units}
          onRateCard={onRateCard}
          onSaveToSrs={onSaveToSrs}
          onExploreLearn={onExploreLearn}
        />
      )}

      {selected && (
        <Suspense fallback={<CourseDetailSkeleton />}>
          <CourseDetailSheet
            courseId={selected.courseId}
            initialLessonId={selected.lessonId}
            initialLessonIndex={selected.lessonIndex}
            isPro={effectivePro}
            coins={effectiveCoins}
            onClose={() => setSelected(null)}
            onCatalogMutated={loadCatalog}
            onCoinsChange={onCoinsChange}
            onXpEarned={onXpEarned}
            onSyncCourseVocab={onSyncCourseVocab}
          />
        </Suspense>
      )}
      {teachOpen && (
        <Suspense fallback={null}>
          <TeachOnAcademicSheet onClose={() => setTeachOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}
