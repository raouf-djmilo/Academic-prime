// Micro-Courses Client (src/services/coursesClient.ts)
// Server-authoritative inside Telegram Mini App via /api/coursesApi + native Telegram Stars checkout.
// Clean local-preview fallback when opened in a regular browser outside Telegram.
import {
  SEED_COURSES,
  canAccessCourseLesson,
  computeCourseEffectivePrice,
  dedupeVocabEntries,
  extractVideoHostLabel,
  isCourseOwnedForUser,
  sanitizeVideoUrl,
} from '../../tgcloud/lib/courseEngine.js';
import type { SrsCard } from '../types/ielts';
import {
  callServerlessEndpoint,
  getTelegramWebApp,
  isTelegramServerlessLive,
  openTelegramInvoice,
} from './tgServerless';

export type CourseAccessType = 'free' | 'standard' | 'signature' | 'coins';
export type CourseCategory = 'ielts' | 'speaking' | 'writing' | 'vocab';
export type CourseLevel = 'A2' | 'B1' | 'B2' | 'C1';
export type CourseCoverTone = 'sky' | 'emerald' | 'amber' | 'slate' | 'indigo';

export interface CoursePricing {
  accessType: CourseAccessType;
  basePriceStars: number;
  priceStars: number;
  discountPct: number;
  priceCoins: number;
  unlockedByPro: boolean;
}

export interface CourseSummary {
  courseId: string;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  category: CourseCategory;
  level: CourseLevel;
  accessType: CourseAccessType;
  pricing: CoursePricing;
  owned: boolean;
  accessSource: 'enrollment' | 'pro' | 'none';
  lessonCount: number;
  completedLessons: number;
  nextLessonId: string | null;
  vocabCount: number;
  estMinutes: number;
  tags: string[];
  coverTone: CourseCoverTone;
  sortOrder: number;
}

export interface CourseLessonSyllabusItem {
  lessonId: string;
  courseId: string;
  sortOrder: number;
  title: string;
  summary: string;
  estMinutes: number;
  isFreePreview: boolean;
  hasVideo: boolean;
  vocabCount: number;
  unlocked: boolean;
  completed: boolean;
  quizScorePct: number | null;
}

export interface LessonBlock {
  kind: 'heading' | 'paragraph' | 'example' | 'tip';
  label?: string;
  text: string;
}

export interface LessonQuizQuestion {
  id: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface CourseVocabEntry {
  word: string;
  ipa: string;
  bandLevel: string;
  meaningEn: string;
  meaningAr: string;
  example: string;
  collocations: string[];
}

export interface CourseLessonDetail {
  lessonId: string;
  courseId: string;
  sortOrder: number;
  title: string;
  summary: string;
  estMinutes: number;
  isFreePreview: boolean;
  videoUrl: string;
  content: {
    blocks: LessonBlock[];
    quiz: LessonQuizQuestion[];
  };
  vocab: CourseVocabEntry[];
  completed: boolean;
  quizScorePct: number | null;
}

export interface CatalogResult {
  ok: boolean;
  isPro: boolean;
  coinsBalance: number;
  courses: CourseSummary[];
  error?: string;
}

export interface CourseDetailResult {
  ok: boolean;
  isPro: boolean;
  coinsBalance: number;
  course?: CourseSummary;
  lessons: CourseLessonSyllabusItem[];
  error?: string;
}

export interface CourseUnlockResult {
  ok: boolean;
  status?: 'unlocked' | 'paid' | 'cancelled' | 'failed' | 'pending' | 'unsupported';
  unlockedByPro?: boolean;
  coinsBalance?: number;
  addedVocabCount: number;
  syncedVocabCards: SrsCard[];
  error?: string;
}

export interface CourseCompleteResult {
  ok: boolean;
  firstCompletion: boolean;
  xpEarned: number;
  addedVocabCount: number;
  syncedVocabCards: SrsCard[];
  completedLessons: number;
  lessonCount: number;
  error?: string;
}

const PREVIEW_STATE_KEY = 'pa_courses_preview_v43';

interface LocalPreviewStore {
  enrolled: Record<string, 'free' | 'coins' | 'stars' | 'pro'>;
  completed: Record<string, Record<string, number>>;
}

function readPreviewStore(): LocalPreviewStore {
  try {
    const raw = localStorage.getItem(PREVIEW_STATE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<LocalPreviewStore>;
      return {
        enrolled: p.enrolled || {},
        completed: p.completed || {},
      };
    }
  } catch {
    // ignore
  }
  return { enrolled: {}, completed: {} };
}

function writePreviewStore(store: LocalPreviewStore): void {
  try {
    localStorage.setItem(PREVIEW_STATE_KEY, JSON.stringify(store));
  } catch {
    // ignore
  }
}

function toSrsCardsPreview(vocab: CourseVocabEntry[]): SrsCard[] {
  const now = Date.now();
  return dedupeVocabEntries(vocab).map((entry, idx) => ({
    id: `srs-prev-${now.toString(36)}-${idx}-${entry.word.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12)}`,
    word: entry.word,
    ipa: entry.ipa,
    bandLevel: entry.bandLevel,
    meaningEn: entry.meaningEn,
    meaningAr: entry.meaningAr,
    example: entry.example,
    collocations: entry.collocations || [],
    intervalDays: 0,
    easeFactor: 2.5,
    reps: 0,
    dueAt: now - 1000,
  }));
}

function buildPreviewSummary(seed: (typeof SEED_COURSES)[number], isPro: boolean, store: LocalPreviewStore): CourseSummary {
  const enrolledSource = store.enrolled[seed.courseId];
  const hasActiveEnrollment = Boolean(enrolledSource);
  const pricing = computeCourseEffectivePrice(seed, isPro) as CoursePricing;
  const ownership = isCourseOwnedForUser({ course: seed, hasActiveEnrollment, isPro });
  const compMap = store.completed[seed.courseId] || {};
  const completedLessons = seed.lessons.filter((l) => compMap[l.lessonId] !== undefined).length;
  const nextLesson = seed.lessons.find((l) => compMap[l.lessonId] === undefined) || seed.lessons[0] || null;
  const uniqueVocab = new Set<string>();
  for (const l of seed.lessons) {
    for (const v of l.vocab || []) uniqueVocab.add(v.word.toLowerCase());
  }
  const estMinutes = seed.lessons.reduce((sum, l) => sum + l.estMinutes, 0);

  return {
    courseId: seed.courseId,
    slug: seed.slug,
    title: seed.title,
    subtitle: seed.subtitle,
    description: seed.description,
    category: seed.category as CourseCategory,
    level: seed.level as CourseLevel,
    accessType: seed.accessType as CourseAccessType,
    pricing,
    owned: ownership.owned,
    accessSource: ownership.source as 'enrollment' | 'pro' | 'none',
    lessonCount: seed.lessons.length,
    completedLessons,
    nextLessonId: nextLesson?.lessonId || null,
    vocabCount: uniqueVocab.size,
    estMinutes,
    tags: seed.tags,
    coverTone: seed.coverTone as CourseCoverTone,
    sortOrder: seed.sortOrder,
  };
}

export function getSafeVideoLabel(url: string): string {
  return extractVideoHostLabel(url);
}

export function openSafeVideoUrl(url: string): void {
  const safe = sanitizeVideoUrl(url);
  if (!safe) return;
  const tg = getTelegramWebApp();
  if (tg?.openLink) {
    try {
      tg.openLink(safe);
      return;
    } catch {
      // fall through
    }
  }
  window.open(safe, '_blank', 'noopener,noreferrer');
}

export async function fetchCoursesCatalog(fallbackIsPro: boolean, fallbackCoins: number): Promise<CatalogResult> {
  if (isTelegramServerlessLive()) {
    const res = await callServerlessEndpoint<CatalogResult>('coursesApi', { action: 'catalog' });
    if (res.ok && res.data?.ok && Array.isArray(res.data.courses)) {
      return res.data;
    }
    if (res.source === 'tgcloud' && !res.ok) {
      return {
        ok: false,
        isPro: fallbackIsPro,
        coinsBalance: fallbackCoins,
        courses: [],
        error: res.error || 'Could not load courses.',
      };
    }
  }

  const store = readPreviewStore();
  return {
    ok: true,
    isPro: fallbackIsPro,
    coinsBalance: fallbackCoins,
    courses: SEED_COURSES.map((s) => buildPreviewSummary(s, fallbackIsPro, store)),
  };
}

export async function fetchCourseDetail(
  courseId: string,
  fallbackIsPro: boolean,
  fallbackCoins: number
): Promise<CourseDetailResult> {
  if (isTelegramServerlessLive()) {
    const res = await callServerlessEndpoint<CourseDetailResult>('coursesApi', {
      action: 'detail',
      courseId,
    });
    if (res.ok && res.data?.ok && res.data.course) {
      return res.data;
    }
    if (res.source === 'tgcloud' && !res.ok) {
      return {
        ok: false,
        isPro: fallbackIsPro,
        coinsBalance: fallbackCoins,
        lessons: [],
        error: res.error || 'Could not load course details.',
      };
    }
  }

  const seed = SEED_COURSES.find((c) => c.courseId === courseId);
  if (!seed) {
    return {
      ok: false,
      isPro: fallbackIsPro,
      coinsBalance: fallbackCoins,
      lessons: [],
      error: 'Course not found.',
    };
  }
  const store = readPreviewStore();
  const hasActiveEnrollment = Boolean(store.enrolled[courseId]);
  const compMap = store.completed[courseId] || {};
  return {
    ok: true,
    isPro: fallbackIsPro,
    coinsBalance: fallbackCoins,
    course: buildPreviewSummary(seed, fallbackIsPro, store),
    lessons: seed.lessons.map((l) => ({
      lessonId: l.lessonId,
      courseId: seed.courseId,
      sortOrder: l.sortOrder,
      title: l.title,
      summary: l.summary,
      estMinutes: l.estMinutes,
      isFreePreview: Boolean(l.isFreePreview),
      hasVideo: Boolean(sanitizeVideoUrl(l.videoUrl)),
      vocabCount: (l.vocab || []).length,
      unlocked: canAccessCourseLesson({
        course: seed,
        lesson: l,
        hasActiveEnrollment,
        isPro: fallbackIsPro,
      }),
      completed: compMap[l.lessonId] !== undefined,
      quizScorePct: compMap[l.lessonId] ?? null,
    })),
  };
}

export async function fetchCourseLesson(
  courseId: string,
  lessonId: string,
  fallbackIsPro: boolean
): Promise<{ ok: boolean; lesson?: CourseLessonDetail; error?: string; errorCode?: string }> {
  if (isTelegramServerlessLive()) {
    const res = await callServerlessEndpoint<{ ok: boolean; lesson?: CourseLessonDetail; error?: string }>(
      'coursesApi',
      { action: 'lesson', courseId, lessonId }
    );
    if (res.ok && res.data?.ok && res.data.lesson) {
      return { ok: true, lesson: res.data.lesson };
    }
    return {
      ok: false,
      error: res.data?.error || res.error || 'Could not open lesson.',
      errorCode: res.errorCode,
    };
  }

  const seed = SEED_COURSES.find((c) => c.courseId === courseId);
  const lesson = seed?.lessons.find((l) => l.lessonId === lessonId);
  if (!seed || !lesson) return { ok: false, error: 'Lesson not found.' };
  const store = readPreviewStore();
  if (
    !canAccessCourseLesson({
      course: seed,
      lesson,
      hasActiveEnrollment: Boolean(store.enrolled[courseId]),
      isPro: fallbackIsPro,
    })
  ) {
    return { ok: false, error: 'Unlock this course to access this lesson.', errorCode: 'LESSON_LOCKED' };
  }
  const compMap = store.completed[courseId] || {};
  return {
    ok: true,
    lesson: {
      lessonId: lesson.lessonId,
      courseId: seed.courseId,
      sortOrder: lesson.sortOrder,
      title: lesson.title,
      summary: lesson.summary,
      estMinutes: lesson.estMinutes,
      isFreePreview: Boolean(lesson.isFreePreview),
      videoUrl: sanitizeVideoUrl(lesson.videoUrl),
      content: lesson.content as { blocks: LessonBlock[]; quiz: LessonQuizQuestion[] },
      vocab: lesson.vocab as CourseVocabEntry[],
      completed: compMap[lesson.lessonId] !== undefined,
      quizScorePct: compMap[lesson.lessonId] ?? null,
    },
  };
}

export async function enrollFreeCourse(courseId: string, fallbackIsPro: boolean): Promise<CourseUnlockResult> {
  if (isTelegramServerlessLive()) {
    const res = await callServerlessEndpoint<{
      ok: boolean;
      addedVocabCount?: number;
      syncedVocabCards?: SrsCard[];
      error?: string;
    }>('coursesApi', { action: 'enroll_free', courseId });
    return {
      ok: Boolean(res.ok && res.data?.ok),
      status: res.ok && res.data?.ok ? 'unlocked' : 'failed',
      addedVocabCount: Number(res.data?.addedVocabCount || 0),
      syncedVocabCards: Array.isArray(res.data?.syncedVocabCards) ? res.data.syncedVocabCards : [],
      error: res.data?.error || res.error,
    };
  }

  const seed = SEED_COURSES.find((c) => c.courseId === courseId);
  if (!seed) return { ok: false, status: 'failed', addedVocabCount: 0, syncedVocabCards: [], error: 'Course not found.' };
  if (seed.accessType !== 'free' && !(seed.accessType === 'standard' && fallbackIsPro)) {
    return { ok: false, status: 'failed', addedVocabCount: 0, syncedVocabCards: [], error: 'Purchase required.' };
  }
  const store = readPreviewStore();
  store.enrolled[courseId] = seed.accessType === 'free' ? 'free' : 'pro';
  writePreviewStore(store);
  const cards = toSrsCardsPreview(seed.lessons.flatMap((l) => l.vocab as CourseVocabEntry[]));
  return {
    ok: true,
    status: 'unlocked',
    unlockedByPro: seed.accessType === 'standard' && fallbackIsPro,
    addedVocabCount: cards.length,
    syncedVocabCards: cards,
  };
}

export async function purchaseCourseWithCoins(courseId: string): Promise<CourseUnlockResult> {
  if (!isTelegramServerlessLive()) {
    return {
      ok: false,
      status: 'unsupported',
      addedVocabCount: 0,
      syncedVocabCards: [],
      error: 'Coins checkout is available inside the Telegram Mini App.',
    };
  }
  const res = await callServerlessEndpoint<{
    ok: boolean;
    coinsBalance?: number;
    addedVocabCount?: number;
    syncedVocabCards?: SrsCard[];
    error?: string;
  }>('coursesApi', { action: 'buy_with_coins', courseId });
  return {
    ok: Boolean(res.ok && res.data?.ok),
    status: res.ok && res.data?.ok ? 'unlocked' : 'failed',
    coinsBalance: typeof res.data?.coinsBalance === 'number' ? res.data.coinsBalance : undefined,
    addedVocabCount: Number(res.data?.addedVocabCount || 0),
    syncedVocabCards: Array.isArray(res.data?.syncedVocabCards) ? res.data.syncedVocabCards : [],
    error: res.data?.error || res.error,
  };
}

export async function purchaseCourseWithStars(courseId: string): Promise<CourseUnlockResult> {
  if (!isTelegramServerlessLive()) {
    return {
      ok: false,
      status: 'unsupported',
      addedVocabCount: 0,
      syncedVocabCards: [],
      error: 'Telegram Stars checkout is available inside the Telegram Mini App.',
    };
  }

  const inv = await callServerlessEndpoint<{
    ok: boolean;
    unlockedByPro?: boolean;
    alreadyOwned?: boolean;
    invoiceUrl?: string;
    addedVocabCount?: number;
    syncedVocabCards?: SrsCard[];
    error?: string;
  }>('coursesApi', { action: 'create_stars_invoice', courseId });

  if (!inv.ok || !inv.data?.ok) {
    return {
      ok: false,
      status: 'failed',
      addedVocabCount: 0,
      syncedVocabCards: [],
      error: inv.data?.error || inv.error || 'Could not start checkout.',
    };
  }

  if (inv.data.unlockedByPro || inv.data.alreadyOwned) {
    return {
      ok: true,
      status: 'unlocked',
      unlockedByPro: Boolean(inv.data.unlockedByPro),
      addedVocabCount: Number(inv.data.addedVocabCount || 0),
      syncedVocabCards: Array.isArray(inv.data.syncedVocabCards) ? inv.data.syncedVocabCards : [],
    };
  }

  if (!inv.data.invoiceUrl) {
    return {
      ok: false,
      status: 'failed',
      addedVocabCount: 0,
      syncedVocabCards: [],
      error: 'Missing invoice link.',
    };
  }

  const status = await openTelegramInvoice(inv.data.invoiceUrl);
  if (status !== 'paid') {
    return {
      ok: false,
      status,
      addedVocabCount: 0,
      syncedVocabCards: [],
      error: status === 'cancelled' ? 'Checkout cancelled.' : 'Payment was not completed.',
    };
  }

  // Poll briefly so webhook fulfillment lands and unlocks course + FSRS vocab immediately
  const delays = [200, 450, 750, 1000, 1200];
  for (let i = 0; i < delays.length; i += 1) {
    await new Promise((r) => setTimeout(r, delays[i]));
    const detail = await fetchCourseDetail(courseId, false, 0);
    if (detail.ok && detail.course?.owned) {
      return {
        ok: true,
        status: 'paid',
        addedVocabCount: detail.course.vocabCount,
        syncedVocabCards: [],
      };
    }
  }

  return {
    ok: true,
    status: 'paid',
    addedVocabCount: 0,
    syncedVocabCards: [],
  };
}

export async function completeCourseLesson(params: {
  courseId: string;
  lessonId: string;
  quizScorePct: number;
  timezone?: string;
}): Promise<CourseCompleteResult> {
  if (isTelegramServerlessLive()) {
    const res = await callServerlessEndpoint<CourseCompleteResult>('coursesApi', {
      action: 'complete_lesson',
      courseId: params.courseId,
      lessonId: params.lessonId,
      quizScorePct: params.quizScorePct,
      timezone: params.timezone,
    });
    if (res.ok && res.data?.ok) {
      return res.data;
    }
    return {
      ok: false,
      firstCompletion: false,
      xpEarned: 0,
      addedVocabCount: 0,
      syncedVocabCards: [],
      completedLessons: 0,
      lessonCount: 0,
      error: res.data?.error || res.error || 'Could not save progress.',
    };
  }

  const seed = SEED_COURSES.find((c) => c.courseId === params.courseId);
  const lesson = seed?.lessons.find((l) => l.lessonId === params.lessonId);
  if (!seed || !lesson) {
    return {
      ok: false,
      firstCompletion: false,
      xpEarned: 0,
      addedVocabCount: 0,
      syncedVocabCards: [],
      completedLessons: 0,
      lessonCount: 0,
      error: 'Lesson not found.',
    };
  }

  const store = readPreviewStore();
  const compMap = store.completed[params.courseId] || {};
  const firstCompletion = compMap[params.lessonId] === undefined;
  compMap[params.lessonId] = Math.max(compMap[params.lessonId] ?? 0, Math.round(params.quizScorePct));
  store.completed[params.courseId] = compMap;
  writePreviewStore(store);

  const cards = toSrsCardsPreview(lesson.vocab as CourseVocabEntry[]);
  return {
    ok: true,
    firstCompletion,
    xpEarned: firstCompletion ? 15 : 0,
    addedVocabCount: cards.length,
    syncedVocabCards: cards,
    completedLessons: Object.keys(compMap).length,
    lessonCount: seed.lessons.length,
  };
}
