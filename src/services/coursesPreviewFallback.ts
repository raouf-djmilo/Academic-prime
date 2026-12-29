// Lazy Browser-Preview Fallback for Micro-Courses (loaded ONLY outside Telegram WebApp via dynamic import)
// Keeps SEED_COURSES lesson JSON completely out of the production CoursesHub chunk!
import {
  SEED_COURSES,
  buildCourseSearchKey,
  canAccessCourseLesson,
  computeCourseEffectivePrice,
  dedupeVocabEntries,
  isCourseOwnedForUser,
  sanitizeVideoUrl,
} from '../../tgcloud/lib/courseEngine.js';
import type { SrsCard } from '../types/ielts';
import type {
  CatalogResult,
  CourseAccessType,
  CourseCategory,
  CourseCompleteResult,
  CourseCoverTone,
  CourseDetailResult,
  CourseLessonDetail,
  CourseLevel,
  CoursePricing,
  CourseSummary,
  CourseUnlockResult,
  CourseVocabEntry,
  LessonBlock,
  LessonQuizQuestion,
} from './coursesClient';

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

function buildPreviewSummary(
  seed: (typeof SEED_COURSES)[number],
  isPro: boolean,
  store: LocalPreviewStore
): CourseSummary {
  const enrolledSource = store.enrolled[seed.courseId];
  const hasActiveEnrollment = Boolean(enrolledSource);
  const pricing = computeCourseEffectivePrice(seed, isPro) as CoursePricing;
  const ownership = isCourseOwnedForUser({ course: seed, hasActiveEnrollment, isPro });
  const compMap = store.completed[seed.courseId] || {};
  const completedLessons = seed.lessons.filter((l) => compMap[l.lessonId] !== undefined).length;
  const nextLesson =
    seed.lessons.find((l) => compMap[l.lessonId] === undefined) || seed.lessons[0] || null;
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
    searchKey: buildCourseSearchKey(seed),
  };
}

export function previewCatalog(fallbackIsPro: boolean, fallbackCoins: number): CatalogResult {
  const store = readPreviewStore();
  return {
    ok: true,
    isPro: fallbackIsPro,
    coinsBalance: fallbackCoins,
    courses: SEED_COURSES.map((s) => buildPreviewSummary(s, fallbackIsPro, store)),
  };
}

export function previewCourseDetail(
  courseId: string,
  fallbackIsPro: boolean,
  fallbackCoins: number
): CourseDetailResult {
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
      lessonVersion: 1,
    })),
  };
}

export function previewCourseLesson(
  courseId: string,
  lessonId: string,
  fallbackIsPro: boolean
): { ok: boolean; lesson?: CourseLessonDetail; error?: string; errorCode?: string } {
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
    return {
      ok: false,
      error: 'Unlock this course to access this lesson.',
      errorCode: 'LESSON_LOCKED',
    };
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
      lessonVersion: 1,
    },
  };
}

export function previewEnrollFree(courseId: string, fallbackIsPro: boolean): CourseUnlockResult {
  const seed = SEED_COURSES.find((c) => c.courseId === courseId);
  if (!seed) {
    return { ok: false, status: 'failed', addedVocabCount: 0, syncedVocabCards: [], error: 'Course not found.' };
  }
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

export function previewCompleteLesson(
  courseId: string,
  lessonId: string,
  quizScorePct: number
): CourseCompleteResult {
  const seed = SEED_COURSES.find((c) => c.courseId === courseId);
  const lesson = seed?.lessons.find((l) => l.lessonId === lessonId);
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
  const compMap = store.completed[courseId] || {};
  const firstCompletion = compMap[lessonId] === undefined;
  compMap[lessonId] = Math.max(compMap[lessonId] ?? 0, Math.round(quizScorePct));
  store.completed[courseId] = compMap;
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
