// Micro-Courses Client (v43.2 — Dynamic preview split removes SEED_COURSES from Telegram production chunk)
// Server-authoritative inside Telegram Mini App via /api/coursesApi + native Telegram Stars checkout.
import {
  buildCourseVideoEmbedInfo,
  getCourseVideoHostLabel,
  sanitizeCourseAudioUrl,
  sanitizeCourseVideoUrl,
} from '../lib/courseUrlHelpers';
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
export type CourseConversionEvent = 'view' | 'lesson1_done' | 'buy_click' | 'purchased';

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
  searchKey?: string;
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
  lessonVersion?: number;
}

export interface LessonBlock {
  kind:
    | 'heading'
    | 'paragraph'
    | 'example'
    | 'tip'
    | 'hook'
    | 'rule'
    | 'contrast'
    | 'speaking_prompt';
  label?: string;
  weak?: string;
  strong?: string;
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
    audioUrl?: string;
  };
  vocab: CourseVocabEntry[];
  completed: boolean;
  quizScorePct: number | null;
  lessonVersion?: number;
}

export interface CatalogResult {
  ok: boolean;
  unchanged?: boolean;
  catalogVersion?: number;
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

export interface VideoEmbedInfo {
  provider: 'youtube' | 'vimeo' | 'stream' | 'link';
  hostLabel: string;
  safeUrl: string;
  embedUrl: string;
}

const CATALOG_CACHE_KEY = 'courses_catalog_cache_v43_1';
const LESSON_CACHE_INDEX_KEY = 'course_lesson_cache_idx_v1';
const LESSON_CACHE_PREFIX = 'course_lesson_cache:';
const REF_ATTR_KEY = 'courses_ref_attr_v1';
const REF_ATTR_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_LESSON_CACHE_ENTRIES = 15;

export function saveCourseReferral(
  courseSlug: string,
  referrerId: string,
  currentUserId?: string | number
): void {
  const slug = String(courseSlug || '').trim().toLowerCase();
  const ref = String(referrerId || '').trim();
  const buyer = String(currentUserId ?? '').trim();
  if (!slug || !/^\d{3,15}$/.test(ref) || (buyer && ref === buyer)) return;
  try {
    const raw = localStorage.getItem(REF_ATTR_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, { referrerId: string; at: number }>) : {};
    map[slug] = { referrerId: ref, at: Date.now() };
    localStorage.setItem(REF_ATTR_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function readCourseReferral(courseSlug: string): string {
  const slug = String(courseSlug || '').trim().toLowerCase();
  if (!slug) return '';
  try {
    const raw = localStorage.getItem(REF_ATTR_KEY);
    if (!raw) return '';
    const map = JSON.parse(raw) as Record<string, { referrerId: string; at: number }>;
    const entry = map[slug];
    if (!entry || !entry.referrerId) return '';
    if (Date.now() - Number(entry.at || 0) > REF_ATTR_TTL_MS) return '';
    return String(entry.referrerId);
  } catch {
    return '';
  }
}

export interface CourseBundleItem {
  bundleId: string;
  title: string;
  description: string;
  courseIds: string[];
  baseTotalStars: number;
  discountPct: number;
  priceStars: number;
  userPricing?: {
    purchasable: boolean;
    reason: 'full' | 'prorated' | 'already_owned_or_pro';
    remainingCourseIds: string[];
    baseRemainingStars: number;
    discountPct: number;
    priceStars: number;
  };
}

export async function fetchCourseBundles(): Promise<CourseBundleItem[]> {
  if (!isTelegramServerlessLive()) return [];
  const res = await callServerlessEndpoint<{ ok?: boolean; bundles?: CourseBundleItem[] }>(
    'coursesApi',
    { action: 'bundles' }
  );
  if (res.ok && res.data?.ok && Array.isArray(res.data.bundles)) {
    return res.data.bundles;
  }
  return [];
}

export async function purchaseBundleWithStars(
  bundleId: string,
  referrerId?: string
): Promise<CourseUnlockResult> {
  if (!isTelegramServerlessLive()) {
    return {
      ok: false,
      status: 'unsupported',
      addedVocabCount: 0,
      syncedVocabCards: [],
      error: 'Bundle checkout is available inside the Telegram Mini App.',
    };
  }
  const inv = await callServerlessEndpoint<{
    ok?: boolean;
    invoiceUrl?: string;
    remainingCourseIds?: string[];
    error?: string;
  }>('coursesApi', {
    action: 'create_bundle_stars_invoice',
    bundleId,
    ...(referrerId ? { referrerId } : {}),
  });
  if (!inv.ok || !inv.data?.ok || !inv.data.invoiceUrl) {
    return {
      ok: false,
      status: 'failed',
      addedVocabCount: 0,
      syncedVocabCards: [],
      error: inv.data?.error || inv.error || 'Could not start bundle checkout.',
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
  const targets = inv.data.remainingCourseIds || [];
  const delays = [250, 500, 800, 1100, 1400];
  for (let i = 0; i < delays.length; i += 1) {
    await new Promise((r) => setTimeout(r, delays[i]));
    const cat = await fetchCoursesCatalog(false, 0);
    if (cat.ok && targets.length > 0 && targets.every((id) => cat.courses.some((c) => c.courseId === id && c.owned))) {
      return { ok: true, status: 'paid', addedVocabCount: 0, syncedVocabCards: [] };
    }
  }
  return { ok: true, status: 'paid', addedVocabCount: 0, syncedVocabCards: [] };
}

export async function submitCourseProposal(payload: {
  title: string;
  level: CourseLevel;
  category: CourseCategory;
  sampleLessonSummary: string;
  proposedPriceStars: number;
}): Promise<{ ok: boolean; submissionId?: string; error?: string }> {
  if (!isTelegramServerlessLive()) {
    return { ok: true, submissionId: 'preview-sub-1' };
  }
  const res = await callServerlessEndpoint<{
    ok?: boolean;
    submissionId?: string;
    error?: string;
  }>('coursesApi', {
    action: 'submit_course',
    ...payload,
  });
  return {
    ok: Boolean(res.ok && res.data?.ok),
    submissionId: res.data?.submissionId,
    error: res.data?.error || res.error,
  };
}

export function recordLessonCacheLru(
  existingKeys: string[],
  nextKey: string,
  maxEntries: number = MAX_LESSON_CACHE_ENTRIES
): { kept: string[]; evicted: string[] } {
  const deduped = existingKeys.filter((k) => k && k !== nextKey);
  deduped.push(nextKey);
  const evicted: string[] = [];
  while (deduped.length > maxEntries) {
    const oldest = deduped.shift();
    if (oldest) evicted.push(oldest);
  }
  return { kept: deduped, evicted };
}

function buildLessonCacheKey(courseId: string, lessonId: string, lessonVersion: number): string {
  return `${LESSON_CACHE_PREFIX}${courseId}:${lessonId}:${lessonVersion}`;
}

function readCachedLesson(
  courseId: string,
  lessonId: string,
  lessonVersion?: number
): CourseLessonDetail | null {
  if (!lessonVersion || lessonVersion <= 0) return null;
  try {
    const key = buildLessonCacheKey(courseId, lessonId, lessonVersion);
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CourseLessonDetail;
    if (parsed && parsed.lessonId === lessonId && parsed.courseId === courseId) {
      const idxRaw = localStorage.getItem(LESSON_CACHE_INDEX_KEY);
      const idx = idxRaw ? (JSON.parse(idxRaw) as string[]) : [];
      const { kept } = recordLessonCacheLru(Array.isArray(idx) ? idx : [], key, MAX_LESSON_CACHE_ENTRIES);
      localStorage.setItem(LESSON_CACHE_INDEX_KEY, JSON.stringify(kept));
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCachedLesson(lesson: CourseLessonDetail): void {
  const version = Number(lesson.lessonVersion || 0);
  if (version <= 0) return;
  try {
    const key = buildLessonCacheKey(lesson.courseId, lesson.lessonId, version);
    localStorage.setItem(key, JSON.stringify(lesson));
    const idxRaw = localStorage.getItem(LESSON_CACHE_INDEX_KEY);
    const idx = idxRaw ? (JSON.parse(idxRaw) as string[]) : [];
    const { kept, evicted } = recordLessonCacheLru(
      Array.isArray(idx) ? idx : [],
      key,
      MAX_LESSON_CACHE_ENTRIES
    );
    for (const oldKey of evicted) {
      localStorage.removeItem(oldKey);
    }
    localStorage.setItem(LESSON_CACHE_INDEX_KEY, JSON.stringify(kept));
  } catch {
    // ignore quota / private mode errors
  }
}

interface CatalogCachePayload {
  catalogVersion: number;
  items: CourseSummary[];
}

function readCatalogCache(): CatalogCachePayload | null {
  try {
    const raw = localStorage.getItem(CATALOG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CatalogCachePayload;
    if (parsed && Number(parsed.catalogVersion) >= 1 && Array.isArray(parsed.items)) {
      return parsed;
    }
  } catch {
    // ignore
  }
  return null;
}

function writeCatalogCache(catalogVersion: number, items: CourseSummary[]): void {
  if (!catalogVersion || catalogVersion <= 0) return;
  try {
    localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify({ catalogVersion, items }));
  } catch {
    // ignore
  }
}

export interface CourseRecommendationItem {
  course: CourseSummary;
  reason: 'continue' | 'free_pro' | 'discover';
}

export function buildClientCourseRecommendations(
  courses: CourseSummary[],
  limit = 3
): CourseRecommendationItem[] {
  const used = new Set<string>();
  const out: CourseRecommendationItem[] = [];
  const push = (course: CourseSummary | undefined, reason: CourseRecommendationItem['reason']) => {
    if (!course || used.has(course.courseId) || out.length >= limit) return;
    used.add(course.courseId);
    out.push({ course, reason });
  };

  const cont = courses
    .filter((c) => c.owned && c.lessonCount > 0 && c.completedLessons < c.lessonCount)
    .sort((a, b) => b.completedLessons - a.completedLessons)[0];
  push(cont, 'continue');

  const freePro = courses.find(
    (c) =>
      !used.has(c.courseId) &&
      c.completedLessons === 0 &&
      (c.accessType === 'free' || c.accessSource === 'pro' || c.pricing.unlockedByPro)
  );
  push(freePro, 'free_pro');

  const discover =
    courses.find(
      (c) =>
        !used.has(c.courseId) &&
        !c.owned &&
        (c.accessType === 'coins' || c.accessType === 'signature')
    ) ||
    courses.find((c) => !used.has(c.courseId) && !c.owned && c.accessType === 'standard');
  push(discover, 'discover');

  return out;
}

export function getSafeAudioUrl(url?: string): string {
  return sanitizeCourseAudioUrl(url || '');
}

export function getSafeVideoLabel(url: string): string {
  return getCourseVideoHostLabel(url);
}

export function getVideoEmbedInfo(url: string): VideoEmbedInfo | null {
  return buildCourseVideoEmbedInfo(url);
}

export function openSafeVideoUrl(url: string): void {
  const safe = sanitizeCourseVideoUrl(url);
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

export function trackCourseEvent(courseId: string, event: CourseConversionEvent): void {
  if (!isTelegramServerlessLive() || !courseId) return;
  callServerlessEndpoint('coursesApi', { action: 'track', courseId, event }).catch(() => {});
}

interface CatalogServerResponse {
  ok?: boolean;
  unchanged?: boolean;
  catalogVersion?: number;
  isPro?: boolean;
  coinsBalance?: number;
  courses?: CourseSummary[];
  userState?: Record<
    string,
    {
      pricing: CoursePricing;
      owned: boolean;
      accessSource: 'enrollment' | 'pro' | 'none';
      completedLessons: number;
      nextLessonId: string | null;
    }
  >;
  error?: string;
}

export async function fetchCoursesCatalog(
  fallbackIsPro: boolean,
  fallbackCoins: number
): Promise<CatalogResult> {
  if (isTelegramServerlessLive()) {
    const cached = readCatalogCache();
    const res = await callServerlessEndpoint<CatalogServerResponse>('coursesApi', {
      action: 'catalog',
      clientVersion: cached?.catalogVersion || 0,
    });

    if (res.ok && res.data?.ok) {
      if (res.data.unchanged && cached && res.data.userState) {
        const merged = cached.items.map((item) => {
          const ov = res.data!.userState![item.courseId];
          return ov ? { ...item, ...ov } : item;
        });
        return {
          ok: true,
          unchanged: true,
          catalogVersion: res.data.catalogVersion || cached.catalogVersion,
          isPro: Boolean(res.data.isPro),
          coinsBalance: Number(res.data.coinsBalance ?? fallbackCoins),
          courses: merged,
        };
      }
      if (Array.isArray(res.data.courses)) {
        const ver = Number(res.data.catalogVersion || 1);
        writeCatalogCache(ver, res.data.courses);
        return {
          ok: true,
          unchanged: false,
          catalogVersion: ver,
          isPro: Boolean(res.data.isPro),
          coinsBalance: Number(res.data.coinsBalance ?? fallbackCoins),
          courses: res.data.courses,
        };
      }
    }
    if (res.source === 'tgcloud' && !res.ok) {
      return {
        ok: false,
        isPro: fallbackIsPro,
        coinsBalance: fallbackCoins,
        courses: cached?.items || [],
        error: res.error || 'Could not load courses.',
      };
    }
  }

  const preview = await import('./coursesPreviewFallback');
  return preview.previewCatalog(fallbackIsPro, fallbackCoins);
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

  const preview = await import('./coursesPreviewFallback');
  return preview.previewCourseDetail(courseId, fallbackIsPro, fallbackCoins);
}

export async function fetchCourseLesson(
  courseId: string,
  lessonId: string,
  fallbackIsPro: boolean,
  lessonVersion?: number
): Promise<{
  ok: boolean;
  fromCache?: boolean;
  lesson?: CourseLessonDetail;
  error?: string;
  errorCode?: string;
}> {
  if (isTelegramServerlessLive()) {
    const cached = readCachedLesson(courseId, lessonId, lessonVersion);
    if (cached) {
      return { ok: true, fromCache: true, lesson: cached };
    }
    const res = await callServerlessEndpoint<{ ok: boolean; lesson?: CourseLessonDetail; error?: string }>(
      'coursesApi',
      { action: 'lesson', courseId, lessonId }
    );
    if (res.ok && res.data?.ok && res.data.lesson) {
      writeCachedLesson(res.data.lesson);
      return { ok: true, fromCache: false, lesson: res.data.lesson };
    }
    return {
      ok: false,
      error: res.data?.error || res.error || 'Could not open lesson.',
      errorCode: res.errorCode,
    };
  }

  const preview = await import('./coursesPreviewFallback');
  return preview.previewCourseLesson(courseId, lessonId, fallbackIsPro);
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

  const preview = await import('./coursesPreviewFallback');
  return preview.previewEnrollFree(courseId, fallbackIsPro);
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

export async function purchaseCourseWithStars(
  courseId: string,
  referrerId?: string
): Promise<CourseUnlockResult> {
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
  }>('coursesApi', {
    action: 'create_stars_invoice',
    courseId,
    ...(referrerId ? { referrerId } : {}),
  });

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

  const preview = await import('./coursesPreviewFallback');
  return preview.previewCompleteLesson(params.courseId, params.lessonId, params.quizScorePct);
}
