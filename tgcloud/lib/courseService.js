// Server-Side Micro-Courses Service (tgcloud/lib/courseService.js)
// Enforces access policies, server-computed pricing (PRO free on standard, -40% on signature,
// Coins packs strictly paid even for PRO), atomic Coins debit, Stars checkout/fulfillment/refund,
// safe Admin upsert, and duplicate-free FSRS sync into srs_vocab.
import { api, db, EndpointError, kv } from 'sdk';
import { and, eq, gte, sql } from 'sdk/db';
import { requireAuthUser } from './profileSync.js';
import { recordStreakActivity } from './streakEngine.js';
import {
  COURSE_LESSON_XP,
  SEED_COURSES,
  buildBundleSku,
  buildCatalogSnapshotMeta,
  buildCourseSku,
  bumpConversionCounterMap,
  canAccessCourseLesson,
  computeBundleEffectivePrice,
  computeCourseEffectivePrice,
  computeReferralReport,
  dedupeVocabEntries,
  evaluateCatalogSeedDecision,
  evaluateSubmissionRateLimit,
  evaluateUserBundlePricing,
  isBundleSku,
  isCourseOwnedForUser,
  isCourseSku,
  normalizeBundleList,
  normalizeCoursePayload,
  parseBundleIdFromSku,
  parseCourseIdFromSku,
  sanitizeConversionEvent,
  sanitizeCourseReferral,
  sanitizeSubmissionPayload,
} from './courseEngine.js';
import {
  courseEnrollments,
  courseLessons,
  courseProgress,
  courseSubmissions,
  courses,
  economyLedger,
  gameProfiles,
  srsVocab,
  starOrders,
  ticketWallets,
  users,
} from '../schema.js';
import {
  KV_SUB_RATE_KEY,
  kvGetObj,
  kvSetObj,
  readPendingBundleOrderMeta,
  readPendingOrderRef,
  savePendingBundleOrderMeta,
  savePendingOrderRef,
  sendAdminSubmissionNotice,
  sendLesson1ReceiptIfEligible,
} from './courseNotify.js';

function safeJson(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function randomHex4() {
  return Math.floor(Math.random() * 0xffff)
    .toString(16)
    .padStart(4, '0');
}

function affectedRowCount(res) {
  if (res && typeof res.rowsAffected === 'number') return res.rowsAffected;
  if (res && typeof res.changes === 'number') return res.changes;
  return null;
}

async function claimLedgerKeyOnce(dbClient, entry) {
  const txId = String(entry.txId).slice(0, 128);
  const res = await dbClient
    .insert(economyLedger)
    .values({
      txId,
      userId: Number(entry.userId),
      kind: String(entry.kind || 'unknown').slice(0, 40),
      silverDelta: Math.round(Number(entry.silverDelta || 0)),
      goldenDelta: Math.round(Number(entry.goldenDelta || 0)),
      coinsDelta: Math.round(Number(entry.coinsDelta || 0)),
      starsAmount: Math.round(Number(entry.starsAmount || 0)),
      metaJson: JSON.stringify(entry.meta || {}),
      createdAt: Number(entry.createdAt || Date.now()),
    })
    .onConflictDoNothing({ target: economyLedger.txId })
    .run();

  if (res && typeof res.rowsAffected === 'number') {
    return res.rowsAffected > 0;
  }
  const row = await dbClient
    .select()
    .from(economyLedger)
    .where(eq(economyLedger.txId, txId))
    .get();
  return Boolean(row && Number(row.createdAt) === Number(entry.createdAt));
}

async function isUserProActive(dbClient, userId, nowMs = Date.now()) {
  const row = await dbClient
    .select()
    .from(ticketWallets)
    .where(eq(ticketWallets.userId, Number(userId)))
    .get()
    .catch(() => null);
  return Number(row?.proExpiresAt || 0) > nowMs;
}

async function ensureGameProfileExists(dbClient, userId, nowMs = Date.now()) {
  await dbClient
    .insert(gameProfiles)
    .values({ userId: Number(userId), updatedAt: nowMs })
    .onConflictDoNothing({ target: gameProfiles.userId })
    .run();
}

async function getCoinsBalance(dbClient, userId) {
  const gp = await dbClient
    .select()
    .from(gameProfiles)
    .where(eq(gameProfiles.userId, Number(userId)))
    .get()
    .catch(() => null);
  return Math.max(0, Number(gp?.tokens || 0));
}

const KV_SEEDED_KEY = 'courses:seeded_v1';
const KV_CATALOG_VERSION_KEY = 'courses:catalog_version';
const KV_CATALOG_JSON_KEY = 'courses:catalog_json';
const KV_METRICS_KEY = 'courses:metrics_daily';
const KV_BUNDLES_JSON_KEY = 'courses:bundles_json';

export async function saveCourseBundlesConfig(dbClient, rawBundles = [], nowMs = Date.now()) {
  const snapshot = await loadCatalogSnapshot(dbClient, nowMs);
  const normalized = normalizeBundleList(rawBundles, snapshot.items || []);
  await kvSetSafe(KV_BUNDLES_JSON_KEY, { updatedAt: nowMs, bundles: normalized });
  return { ok: true, count: normalized.length, bundles: normalized };
}

export async function getCourseReferralReport(dbClient, nowMs = Date.now()) {
  const rows = await dbClient.select().from(economyLedger).all().catch(() => []);
  return computeReferralReport(rows || [], nowMs);
}

export async function loadCourseBundlesForUser(dbClient, userId = 0, isPro = false) {
  const stored = await kvGetSafe(KV_BUNDLES_JSON_KEY);
  const raw =
    stored && typeof stored === 'object' && Array.isArray(stored.bundles) ? stored.bundles : [];
  const enabled = raw.filter((b) => b && b.enabled !== false);
  if (enabled.length === 0) return [];

  const snapshot = await loadCatalogSnapshot(dbClient);
  const catalogById = new Map((snapshot.items || []).map((c) => [c.courseId, c]));
  let ownedCourseIds = new Set();
  if (Number(userId || 0) > 0) {
    const enrollRows = await dbClient
      .select()
      .from(courseEnrollments)
      .where(and(eq(courseEnrollments.userId, Number(userId)), eq(courseEnrollments.status, 'active')))
      .all()
      .catch(() => []);
    ownedCourseIds = new Set((enrollRows || []).map((e) => e.courseId));
  }

  return enabled.map((b) => ({
    ...b,
    pricing: computeBundleEffectivePrice(b, isPro),
    userPricing: evaluateUserBundlePricing(b, { ownedCourseIds, isPro, catalogById }),
  }));
}

function utcDayKeyLocal(ms = Date.now()) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
    d.getUTCDate()
  ).padStart(2, '0')}`;
}

async function kvGetSafe(key) {
  try {
    return await kv.get(key);
  } catch {
    return null;
  }
}

async function kvSetSafe(key, value) {
  try {
    await kv.set(key, value);
    return true;
  } catch {
    return false;
  }
}

export async function recordCourseMetric(courseId, eventName, nowMs = Date.now()) {
  const ev = sanitizeConversionEvent(eventName);
  if (!ev || !courseId) return false;
  const cur = await kvGetSafe(KV_METRICS_KEY);
  const next = bumpConversionCounterMap(cur, courseId, ev, utcDayKeyLocal(nowMs));
  return kvSetSafe(KV_METRICS_KEY, next);
}

export async function getCourseMetricsSummary() {
  return (await kvGetSafe(KV_METRICS_KEY)) || {};
}

export async function rebuildAndSaveCatalogSnapshot(dbClient, nowMs = Date.now()) {
  const [courseRows, allLessons, prevVersionRaw, prevSnapshot] = await Promise.all([
    dbClient.select().from(courses).where(eq(courses.status, 'published')).all(),
    dbClient.select().from(courseLessons).all(),
    kvGetSafe(KV_CATALOG_VERSION_KEY),
    kvGetSafe(KV_CATALOG_JSON_KEY),
  ]);

  const prevNumIdMap = new Map();
  if (prevSnapshot && typeof prevSnapshot === 'object' && Array.isArray(prevSnapshot.items)) {
    for (const item of prevSnapshot.items) {
      if (item && item.courseId && Number(item.numId) >= 1) {
        prevNumIdMap.set(item.courseId, Number(item.numId));
      }
    }
  }

  const lessonsByCourse = new Map();
  for (const l of allLessons || []) {
    const list = lessonsByCourse.get(l.courseId) || [];
    list.push({ lessonId: l.lessonId, sortOrder: l.sortOrder });
    lessonsByCourse.set(l.courseId, list);
  }

  const items = buildCatalogSnapshotMeta(courseRows || [], lessonsByCourse, prevNumIdMap);
  const prevVersion = Number(
    prevVersionRaw && typeof prevVersionRaw === 'object' ? prevVersionRaw.version : prevVersionRaw
  );
  const nextVersion = Number.isFinite(prevVersion) && prevVersion >= 1 ? Math.floor(prevVersion) + 1 : 1;

  const snapshot = {
    version: nextVersion,
    updatedAt: nowMs,
    items,
  };

  await Promise.all([
    kvSetSafe(KV_CATALOG_JSON_KEY, snapshot),
    kvSetSafe(KV_CATALOG_VERSION_KEY, { version: nextVersion, updatedAt: nowMs }),
  ]);

  return snapshot;
}

async function loadCatalogSnapshot(dbClient, nowMs = Date.now()) {
  const cached = await kvGetSafe(KV_CATALOG_JSON_KEY);
  if (
    cached &&
    typeof cached === 'object' &&
    Array.isArray(cached.items) &&
    Number(cached.version || 0) >= 1
  ) {
    return cached;
  }
  return rebuildAndSaveCatalogSnapshot(dbClient, nowMs);
}

export async function upsertCourseRecord(dbClient, rawCourse, nowMs = Date.now()) {
  const { course, lessons } = normalizeCoursePayload(rawCourse, nowMs);
  const existing = await dbClient
    .select()
    .from(courses)
    .where(eq(courses.courseId, course.courseId))
    .get();

  if (existing) {
    await dbClient
      .update(courses)
      .set({
        slug: course.slug,
        title: course.title,
        subtitle: course.subtitle,
        description: course.description,
        category: course.category,
        level: course.level,
        accessType: course.accessType,
        priceStars: course.priceStars,
        priceCoins: course.priceCoins,
        lessonCount: course.lessonCount,
        vocabCount: course.vocabCount,
        estMinutes: course.estMinutes,
        tagsJson: course.tagsJson,
        coverTone: course.coverTone,
        status: course.status,
        sortOrder: course.sortOrder,
        updatedAt: nowMs,
      })
      .where(eq(courses.courseId, course.courseId))
      .run();
  } else {
    await dbClient.insert(courses).values(course).run();
  }

  for (const lesson of lessons) {
    const existingLesson = await dbClient
      .select()
      .from(courseLessons)
      .where(eq(courseLessons.lessonId, lesson.lessonId))
      .get();

    if (existingLesson) {
      await dbClient
        .update(courseLessons)
        .set({
          courseId: lesson.courseId,
          sortOrder: lesson.sortOrder,
          title: lesson.title,
          summary: lesson.summary,
          estMinutes: lesson.estMinutes,
          isFreePreview: lesson.isFreePreview,
          videoUrl: lesson.videoUrl,
          contentJson: lesson.contentJson,
          vocabJson: lesson.vocabJson,
          updatedAt: nowMs,
        })
        .where(eq(courseLessons.lessonId, lesson.lessonId))
        .run();
    } else {
      await dbClient
        .insert(courseLessons)
        .values(lesson)
        .onConflictDoNothing({ target: courseLessons.lessonId })
        .run();
    }
  }

  const snapshot = await rebuildAndSaveCatalogSnapshot(dbClient, nowMs);

  return {
    ok: true,
    courseId: course.courseId,
    status: course.status,
    accessType: course.accessType,
    lessonCount: course.lessonCount,
    vocabCount: course.vocabCount,
    catalogVersion: snapshot.version,
  };
}

export async function setCourseVisibility(dbClient, courseIdRaw, status, nowMs = Date.now()) {
  const courseId = String(courseIdRaw || '').trim().toLowerCase();
  if (!courseId) throw new Error('courseId is required');
  const existing = await dbClient
    .select()
    .from(courses)
    .where(eq(courses.courseId, courseId))
    .get();
  if (!existing) throw new Error(`Course not found: ${courseId}`);
  const nextStatus = status === 'hidden' ? 'hidden' : status === 'draft' ? 'draft' : 'published';
  await dbClient
    .update(courses)
    .set({ status: nextStatus, updatedAt: nowMs })
    .where(eq(courses.courseId, courseId))
    .run();
  const snapshot = await rebuildAndSaveCatalogSnapshot(dbClient, nowMs);
  return { ok: true, courseId, status: nextStatus, catalogVersion: snapshot.version };
}

export async function seedDefaultCourses(dbClient, nowMs = Date.now()) {
  const results = [];
  for (const item of SEED_COURSES) {
    results.push(await upsertCourseRecord(dbClient, item, nowMs));
  }
  await kvSetSafe(KV_SEEDED_KEY, { seeded: true, at: nowMs });
  const snapshot = await rebuildAndSaveCatalogSnapshot(dbClient, nowMs);
  return {
    ok: true,
    seededCount: results.length,
    catalogVersion: snapshot.version,
    courses: results,
  };
}

export async function ensureSeedCoursesIfEmpty(dbClient, nowMs = Date.now()) {
  const seedFlag = await kvGetSafe(KV_SEEDED_KEY);
  if (seedFlag && (seedFlag === true || seedFlag.seeded === true)) {
    return false;
  }
  const existing = await dbClient.select().from(courses).get().catch(() => null);
  const shouldSeed = evaluateCatalogSeedDecision({
    hasSeedFlag: Boolean(seedFlag && (seedFlag === true || seedFlag.seeded === true)),
    hasAnyCourseRow: Boolean(existing),
  });
  if (!shouldSeed) {
    await kvSetSafe(KV_SEEDED_KEY, { seeded: true, at: nowMs });
    return false;
  }
  await seedDefaultCourses(dbClient, nowMs);
  return true;
}

/**
 * Duplicate-free sync of course/lesson vocabulary into srs_vocab (FSRS engine).
 * Returns newly inserted SRS card objects so the Mini App updates its local state immediately.
 */
export async function syncVocabEntriesToSrs(dbClient, userId, vocabEntries = [], nowMs = Date.now()) {
  const uid = Number(userId);
  if (!Array.isArray(vocabEntries) || vocabEntries.length === 0) {
    return { addedCount: 0, cards: [] };
  }

  const existingRows = await dbClient
    .select()
    .from(srsVocab)
    .where(eq(srsVocab.telegramId, uid))
    .all()
    .catch(() => []);
  const existingLower = new Set(
    (existingRows || []).map((r) => String(r.word || '').trim().toLowerCase())
  );

  const fresh = dedupeVocabEntries(vocabEntries, existingLower);
  const addedCards = [];

  for (let i = 0; i < fresh.length; i += 1) {
    const entry = fresh[i];
    const card = {
      id: `srs-c-${nowMs.toString(36)}-${i}-${entry.word.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12)}`,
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
      dueAt: nowMs - 1000,
    };

    try {
      const ins = await dbClient
        .insert(srsVocab)
        .values({
          telegramId: uid,
          word: entry.word,
          cardJson: JSON.stringify(card),
          intervalDays: 0,
          easeFactor: 2.5,
          reps: 0,
          dueAt: nowMs - 1000,
        })
        .onConflictDoNothing()
        .run();
      const changed = affectedRowCount(ins);
      if (changed === null || changed > 0) {
        addedCards.push(card);
      }
    } catch {
      // Skip duplicate race safely
    }
  }

  return { addedCount: addedCards.length, cards: addedCards };
}

async function collectCourseAllVocab(dbClient, courseId) {
  const rows = await dbClient
    .select()
    .from(courseLessons)
    .where(eq(courseLessons.courseId, String(courseId)))
    .all();
  const sorted = (rows || []).sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder));
  const combined = [];
  for (const r of sorted) {
    const arr = safeJson(r.vocabJson, []);
    if (Array.isArray(arr)) combined.push(...arr);
  }
  return combined;
}

async function upsertActiveEnrollment(
  dbClient,
  {
    userId,
    courseId,
    source,
    pricePaidStars = 0,
    pricePaidCoins = 0,
    orderId = null,
    telegramChargeId = null,
  },
  nowMs = Date.now()
) {
  const uid = Number(userId);
  const cid = String(courseId);
  const enrollmentId = `${uid}:${cid}`;
  const existing = await dbClient
    .select()
    .from(courseEnrollments)
    .where(eq(courseEnrollments.enrollmentId, enrollmentId))
    .get();

  if (existing) {
    await dbClient
      .update(courseEnrollments)
      .set({
        source,
        status: 'active',
        pricePaidStars,
        pricePaidCoins,
        orderId,
        telegramChargeId,
        unlockedAt: nowMs,
        revokedAt: null,
        updatedAt: nowMs,
      })
      .where(eq(courseEnrollments.enrollmentId, enrollmentId))
      .run();
  } else {
    await dbClient
      .insert(courseEnrollments)
      .values({
        enrollmentId,
        userId: uid,
        courseId: cid,
        source,
        status: 'active',
        pricePaidStars,
        pricePaidCoins,
        orderId,
        telegramChargeId,
        unlockedAt: nowMs,
        revokedAt: null,
        updatedAt: nowMs,
      })
      .run();
  }
}

// ============================================================================
// STARS CHECKOUT HOOKS (Reused by ticketWallet.js -> pre_checkout_query & message.js)
// ============================================================================

export async function validateCourseStarsPreCheckout(dbClient, order, payerId) {
  if (!isCourseSku(order?.sku)) {
    return { ok: false, errorMessage: 'Invalid course SKU.' };
  }
  const courseId = parseCourseIdFromSku(order.sku);
  const course = await dbClient
    .select()
    .from(courses)
    .where(eq(courses.courseId, courseId))
    .get();
  if (!course || course.status !== 'published') {
    return { ok: false, errorMessage: 'This course is no longer available.' };
  }
  if (course.accessType !== 'standard' && course.accessType !== 'signature') {
    return { ok: false, errorMessage: 'This course is not sold for Telegram Stars.' };
  }
  const enroll = await dbClient
    .select()
    .from(courseEnrollments)
    .where(eq(courseEnrollments.enrollmentId, `${Number(payerId)}:${courseId}`))
    .get();
  if (enroll && enroll.status === 'active') {
    return { ok: false, errorMessage: 'You already own this course.' };
  }
  return {
    ok: true,
    item: {
      sku: order.sku,
      title: course.title,
      courseId,
      isCourse: true,
      goldenTickets: 0,
      proDays: 0,
      streakFreezes: 0,
    },
  };
}

export async function fulfillCourseStarsOrderAtomic(
  dbClient,
  { order, userId, telegramChargeId, providerChargeId = '', totalAmount = 0 },
  nowMs = Date.now()
) {
  const courseId = parseCourseIdFromSku(order.sku);
  const course = await dbClient
    .select()
    .from(courses)
    .where(eq(courses.courseId, courseId))
    .get();
  if (!course) return { ok: false, reason: 'course_not_found' };

  const paidStars = Number(totalAmount || order.starsPrice || 0);
  if (paidStars !== Number(order.starsPrice)) {
    return { ok: false, reason: 'course_price_mismatch' };
  }

  const uid = Number(order.userId || userId);
  const referrerId = await readPendingOrderRef(order.orderId);
  const safeReferrer = sanitizeCourseReferral({ referrerId, buyerId: uid });
  const txId = `stars:${telegramChargeId}`;
  const firstClaim = await claimLedgerKeyOnce(dbClient, {
    txId,
    userId: uid,
    kind: 'course_purchase',
    starsAmount: paidStars,
    meta: {
      orderId: order.orderId,
      courseId,
      chargeId: telegramChargeId,
      ...(safeReferrer ? { referrerId: safeReferrer } : {}),
    },
    createdAt: nowMs,
  });

  if (!firstClaim) {
    return {
      ok: true,
      alreadyFulfilled: true,
      isCourse: true,
      courseId,
      courseTitle: course.title,
      sku: order.sku,
      item: { sku: order.sku, title: course.title, isCourse: true, courseId },
    };
  }

  await upsertActiveEnrollment(
    dbClient,
    {
      userId: uid,
      courseId,
      source: 'stars',
      pricePaidStars: paidStars,
      orderId: order.orderId,
      telegramChargeId,
    },
    nowMs
  );

  const allVocab = await collectCourseAllVocab(dbClient, courseId);
  const srsSync = await syncVocabEntriesToSrs(dbClient, uid, allVocab, nowMs);

  await dbClient
    .update(starOrders)
    .set({
      status: 'fulfilled',
      telegramChargeId,
      providerChargeId: String(providerChargeId || ''),
      fulfilledAt: nowMs,
    })
    .where(eq(starOrders.orderId, order.orderId))
    .run();

  await recordCourseMetric(courseId, 'purchased', nowMs);

  return {
    ok: true,
    alreadyFulfilled: false,
    isCourse: true,
    courseId,
    courseTitle: course.title,
    vocabAdded: srsSync.addedCount,
    sku: order.sku,
    item: {
      sku: order.sku,
      title: course.title,
      isCourse: true,
      courseId,
      vocabAdded: srsSync.addedCount,
    },
  };
}

export async function revokeCourseStarsOrderAtomic(
  dbClient,
  { order, userId, telegramChargeId, totalAmount = 0 },
  nowMs = Date.now()
) {
  const courseId = parseCourseIdFromSku(order.sku);
  const uid = Number(order.userId || userId);
  const txId = `stars_refund:${telegramChargeId}`;

  const firstRefund = await claimLedgerKeyOnce(dbClient, {
    txId,
    userId: uid,
    kind: 'course_refund',
    starsAmount: -Math.abs(Number(totalAmount || order.starsPrice || 0)),
    meta: { orderId: order.orderId, courseId, chargeId: telegramChargeId },
    createdAt: nowMs,
  });

  if (!firstRefund) {
    return { ok: true, alreadyRefunded: true, isCourse: true, courseId, sku: order.sku };
  }

  const enrollmentId = `${uid}:${courseId}`;
  await dbClient
    .update(courseEnrollments)
    .set({
      status: 'revoked',
      revokedAt: nowMs,
      updatedAt: nowMs,
    })
    .where(eq(courseEnrollments.enrollmentId, enrollmentId))
    .run();

  await dbClient
    .update(starOrders)
    .set({ status: 'refunded' })
    .where(eq(starOrders.orderId, order.orderId))
    .run();

  return {
    ok: true,
    alreadyRefunded: false,
    isCourse: true,
    courseId,
    sku: order.sku,
  };
}

// ============================================================================
// MULTI-COURSE BUNDLE CHECKOUT, FULFILLMENT & FULL REVOCATION (bundle:<id>)
// ============================================================================

export async function validateBundleStarsPreCheckout(dbClient, order) {
  if (!isBundleSku(order?.sku)) {
    return { ok: false, errorMessage: 'Invalid bundle SKU.' };
  }
  const bundleId = parseBundleIdFromSku(order.sku);
  const meta = await readPendingBundleOrderMeta(order.orderId);
  if (!meta || !Array.isArray(meta.courseIds) || meta.courseIds.length === 0) {
    return { ok: false, errorMessage: 'Bundle order expired. Please start checkout again.' };
  }
  const stored = await kvGetSafe(KV_BUNDLES_JSON_KEY);
  const list =
    stored && typeof stored === 'object' && Array.isArray(stored.bundles) ? stored.bundles : [];
  const bundle = list.find((b) => b && b.bundleId === bundleId && b.enabled !== false);
  if (!bundle) {
    return { ok: false, errorMessage: 'This bundle is no longer available.' };
  }
  return {
    ok: true,
    item: {
      sku: order.sku,
      title: bundle.title || meta.bundleTitle || 'Course Bundle',
      bundleId,
      isBundle: true,
      courseIds: meta.courseIds,
      goldenTickets: 0,
      proDays: 0,
      streakFreezes: 0,
    },
  };
}

export async function fulfillBundleStarsOrderAtomic(
  dbClient,
  { order, userId, telegramChargeId, providerChargeId = '', totalAmount = 0 },
  nowMs = Date.now()
) {
  const bundleId = parseBundleIdFromSku(order.sku);
  const meta = await readPendingBundleOrderMeta(order.orderId);
  const courseIds = meta && Array.isArray(meta.courseIds) ? meta.courseIds : [];
  if (courseIds.length === 0) {
    return { ok: false, reason: 'bundle_meta_missing' };
  }

  const paidStars = Number(totalAmount || order.starsPrice || 0);
  if (paidStars !== Number(order.starsPrice)) {
    return { ok: false, reason: 'bundle_price_mismatch' };
  }

  const uid = Number(order.userId || userId);
  const safeReferrer = sanitizeCourseReferral({ referrerId: meta?.referrerId || '', buyerId: uid });
  const txId = `stars:${telegramChargeId}`;
  const firstClaim = await claimLedgerKeyOnce(dbClient, {
    txId,
    userId: uid,
    kind: 'bundle_purchase',
    starsAmount: paidStars,
    meta: {
      orderId: order.orderId,
      bundleId,
      courseIds,
      chargeId: telegramChargeId,
      ...(safeReferrer ? { referrerId: safeReferrer } : {}),
    },
    createdAt: nowMs,
  });

  if (!firstClaim) {
    return {
      ok: true,
      alreadyFulfilled: true,
      isBundle: true,
      bundleId,
      bundleTitle: meta?.bundleTitle || 'Course Bundle',
      courseIds,
      sku: order.sku,
      item: { sku: order.sku, title: meta?.bundleTitle || 'Course Bundle', isBundle: true, bundleId },
    };
  }

  const perCourseShare = Math.max(0, Math.round(paidStars / courseIds.length));
  let allVocab = [];
  for (const cid of courseIds) {
    await upsertActiveEnrollment(
      dbClient,
      {
        userId: uid,
        courseId: cid,
        source: 'stars',
        pricePaidStars: perCourseShare,
        orderId: order.orderId,
        telegramChargeId,
      },
      nowMs
    );
    const cv = await collectCourseAllVocab(dbClient, cid);
    if (cv.length > 0) allVocab = allVocab.concat(cv);
    await recordCourseMetric(cid, 'purchased', nowMs);
  }

  const srsSync = await syncVocabEntriesToSrs(dbClient, uid, allVocab, nowMs);

  await dbClient
    .update(starOrders)
    .set({
      status: 'fulfilled',
      telegramChargeId,
      providerChargeId: String(providerChargeId || ''),
      fulfilledAt: nowMs,
    })
    .where(eq(starOrders.orderId, order.orderId))
    .run();

  return {
    ok: true,
    alreadyFulfilled: false,
    isBundle: true,
    bundleId,
    bundleTitle: meta?.bundleTitle || 'Course Bundle',
    courseIds,
    unlockedCount: courseIds.length,
    vocabAdded: srsSync.addedCount,
    sku: order.sku,
    item: {
      sku: order.sku,
      title: meta?.bundleTitle || 'Course Bundle',
      isBundle: true,
      bundleId,
      unlockedCount: courseIds.length,
      vocabAdded: srsSync.addedCount,
    },
  };
}

export async function revokeBundleStarsOrderAtomic(
  dbClient,
  { order, userId, telegramChargeId, totalAmount = 0 },
  nowMs = Date.now()
) {
  const bundleId = parseBundleIdFromSku(order.sku);
  const meta = await readPendingBundleOrderMeta(order.orderId);
  const courseIds = meta && Array.isArray(meta.courseIds) ? meta.courseIds : [];
  const uid = Number(order.userId || userId);
  const txId = `stars_refund:${telegramChargeId}`;

  const firstRefund = await claimLedgerKeyOnce(dbClient, {
    txId,
    userId: uid,
    kind: 'bundle_refund',
    starsAmount: -Math.abs(Number(totalAmount || order.starsPrice || 0)),
    meta: { orderId: order.orderId, bundleId, courseIds, chargeId: telegramChargeId },
    createdAt: nowMs,
  });

  if (!firstRefund) {
    return { ok: true, alreadyRefunded: true, isBundle: true, bundleId, courseIds, sku: order.sku };
  }

  for (const cid of courseIds) {
    const enrollmentId = `${uid}:${cid}`;
    const existing = await dbClient
      .select()
      .from(courseEnrollments)
      .where(eq(courseEnrollments.enrollmentId, enrollmentId))
      .get();
    // Only revoke enrollments granted by THIS bundle order / charge
    if (
      existing &&
      (!existing.orderId || existing.orderId === order.orderId || existing.telegramChargeId === telegramChargeId)
    ) {
      await dbClient
        .update(courseEnrollments)
        .set({
          status: 'revoked',
          revokedAt: nowMs,
          updatedAt: nowMs,
        })
        .where(eq(courseEnrollments.enrollmentId, enrollmentId))
        .run();
    }
  }

  await dbClient
    .update(starOrders)
    .set({ status: 'refunded' })
    .where(eq(starOrders.orderId, order.orderId))
    .run();

  return {
    ok: true,
    alreadyRefunded: false,
    isBundle: true,
    bundleId,
    courseIds,
    revokedCount: courseIds.length,
    sku: order.sku,
  };
}

// ============================================================================
// PUBLIC MINI APP ENDPOINT HANDLER (/api/coursesApi)
// ============================================================================

function formatCourseSummary(courseRow, { isPro, enrollRow, progressRows, lessonRows }) {
  const hasActiveEnrollment = Boolean(enrollRow && enrollRow.status === 'active');
  const pricing = computeCourseEffectivePrice(courseRow, isPro);
  const ownership = isCourseOwnedForUser({ course: courseRow, hasActiveEnrollment, isPro });

  const sortedLessons = (lessonRows || []).sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder));
  const completedSet = new Set(
    (progressRows || []).filter((p) => Number(p.completed) === 1).map((p) => p.lessonId)
  );
  const completedCount = sortedLessons.filter((l) => completedSet.has(l.lessonId)).length;
  const nextLesson = sortedLessons.find((l) => !completedSet.has(l.lessonId)) || sortedLessons[0] || null;

  return {
    courseId: courseRow.courseId,
    slug: courseRow.slug,
    title: courseRow.title,
    subtitle: courseRow.subtitle,
    description: courseRow.description,
    category: courseRow.category,
    level: courseRow.level,
    accessType: courseRow.accessType,
    pricing,
    owned: ownership.owned,
    accessSource: ownership.source,
    lessonCount: sortedLessons.length || Number(courseRow.lessonCount || 0),
    completedLessons: completedCount,
    nextLessonId: nextLesson ? nextLesson.lessonId : null,
    vocabCount: Number(courseRow.vocabCount || 0),
    estMinutes: Number(courseRow.estMinutes || 15),
    tags: safeJson(courseRow.tagsJson, []),
    coverTone: courseRow.coverTone,
    sortOrder: Number(courseRow.sortOrder || 100),
  };
}

export async function handleCoursesRequest(ctx, input = {}) {
  const auth = requireAuthUser(ctx);
  const uid = auth.telegramId;
  const nowMs = Date.now();
  const action = String(input.action || 'catalog').trim().toLowerCase();

  await ensureSeedCoursesIfEmpty(db, nowMs);
  const [isPro, coinsBalance] = await Promise.all([
    isUserProActive(db, uid, nowMs),
    getCoinsBalance(db, uid),
  ]);

  if (action === 'track') {
    const ev = sanitizeConversionEvent(input.event);
    const cid = String(input.courseId || '').trim().toLowerCase();
    if (!ev || !cid) {
      return { ok: false, errorCode: 'INVALID_METRIC' };
    }
    await recordCourseMetric(cid, ev, nowMs);
    return { ok: true };
  }

  if (action === 'bundles') {
    const bundles = await loadCourseBundlesForUser(db, uid, isPro);
    return { ok: true, isPro, bundles };
  }

  if (action === 'create_bundle_stars_invoice') {
    const bundleId = String(input.bundleId || '').trim().toLowerCase();
    if (!bundleId) {
      throw new EndpointError('Missing bundleId.', { code: 'MISSING_BUNDLE_ID' });
    }
    const bundles = await loadCourseBundlesForUser(db, uid, isPro);
    const bundle = bundles.find((b) => b.bundleId === bundleId);
    if (!bundle) {
      throw new EndpointError('Bundle not found.', { code: 'BUNDLE_NOT_FOUND' });
    }
    if (!bundle.userPricing?.purchasable || bundle.userPricing.remainingCourseIds.length === 0) {
      throw new EndpointError('All courses in this bundle are already unlocked.', {
        code: 'BUNDLE_ALREADY_OWNED',
      });
    }

    const starsPrice = Math.max(1, Math.round(Number(bundle.userPricing.priceStars)));
    const remainingIds = bundle.userPricing.remainingCourseIds;
    const sku = buildBundleSku(bundleId);
    const orderId = `bn_${uid}_${bundleId.slice(0, 20)}_${nowMs.toString(36)}_${randomHex4()}`.slice(0, 96);
    const safeReferrer = sanitizeCourseReferral({ referrerId: input.referrerId, buyerId: uid });

    await db
      .insert(starOrders)
      .values({
        orderId,
        userId: uid,
        sku,
        starsPrice,
        status: 'pending',
        telegramChargeId: null,
        providerChargeId: null,
        createdAt: nowMs,
        fulfilledAt: null,
      })
      .run();

    await savePendingBundleOrderMeta(
      orderId,
      {
        bundleId,
        bundleTitle: bundle.title,
        courseIds: remainingIds,
        referrerId: safeReferrer,
      },
      nowMs
    );

    const invoiceUrl = await api.createInvoiceLink({
      title: bundle.title.slice(0, 32),
      description: `Unlocks ${remainingIds.length} micro-course(s) permanently + FSRS vocab`.slice(0, 255),
      payload: orderId,
      provider_token: '',
      currency: 'XTR',
      prices: [{ label: bundle.title.slice(0, 32), amount: starsPrice }],
    });

    return {
      ok: true,
      orderId,
      sku,
      starsPrice,
      remainingCourseIds: remainingIds,
      invoiceUrl,
    };
  }

  if (action === 'submit_course') {
    const rateMap = await kvGetObj(KV_SUB_RATE_KEY);
    const rateCheck = evaluateSubmissionRateLimit(rateMap[String(uid)], nowMs);
    if (!rateCheck.ok) {
      const hoursLeft = Math.max(1, Math.ceil(rateCheck.retryAfterMs / (60 * 60 * 1000)));
      return {
        ok: false,
        errorCode: 'SUBMISSION_RATE_LIMIT',
        error: `Please wait ~${hoursLeft}h before submitting another course proposal.`,
      };
    }

    let clean;
    try {
      clean = sanitizeSubmissionPayload(input);
    } catch (err) {
      throw new EndpointError(err instanceof Error ? err.message : 'Invalid submission.', {
        code: 'INVALID_SUBMISSION',
      });
    }

    const submissionId = `s${nowMs.toString(36)}${randomHex4()}`.slice(0, 20);
    const submission = {
      submissionId,
      creatorUserId: uid,
      creatorName: String(auth.firstName || 'Learner').slice(0, 64),
      title: clean.title,
      level: clean.level,
      category: clean.category,
      sampleLessonSummary: clean.sampleLessonSummary,
      proposedPriceStars: clean.proposedPriceStars,
      status: 'pending',
      reviewNote: '',
      reviewedBy: null,
      createdAt: nowMs,
      reviewedAt: null,
    };

    await db.insert(courseSubmissions).values(submission).run();
    rateMap[String(uid)] = nowMs;
    await kvSetObj(KV_SUB_RATE_KEY, rateMap);

    // Notify ADMIN_TG_ID in bot chat (never blocks or auto-publishes)
    await sendAdminSubmissionNotice(submission, ctx, nowMs).catch(() => {});

    return {
      ok: true,
      submissionId,
      status: 'pending',
    };
  }

  if (action === 'catalog') {
    const [snapshot, enrollRows, progressRows] = await Promise.all([
      loadCatalogSnapshot(db, nowMs),
      db
        .select()
        .from(courseEnrollments)
        .where(and(eq(courseEnrollments.userId, uid), eq(courseEnrollments.status, 'active')))
        .all(),
      db.select().from(courseProgress).where(eq(courseProgress.userId, uid)).all(),
    ]);

    const catalogVersion = Number(snapshot.version || 1);
    const clientVersion = Number(input.clientVersion || 0);
    const enrollByCourse = new Map((enrollRows || []).map((e) => [e.courseId, e]));
    const progByCourse = new Map();
    for (const p of progressRows || []) {
      if (Number(p.completed) !== 1) continue;
      const set = progByCourse.get(p.courseId) || new Set();
      set.add(p.lessonId);
      progByCourse.set(p.courseId, set);
    }

    const computeUserOverlay = (meta) => {
      const enrollRow = enrollByCourse.get(meta.courseId);
      const hasActiveEnrollment = Boolean(enrollRow && enrollRow.status === 'active');
      const pricing = computeCourseEffectivePrice(meta, isPro);
      const ownership = isCourseOwnedForUser({ course: meta, hasActiveEnrollment, isPro });
      const completedSet = progByCourse.get(meta.courseId) || new Set();
      const ids = Array.isArray(meta.lessonIds) ? meta.lessonIds : [];
      const completedLessons = ids.filter((id) => completedSet.has(id)).length;
      const nextLessonId = ids.find((id) => !completedSet.has(id)) || ids[0] || null;
      return {
        pricing,
        owned: ownership.owned,
        accessSource: ownership.source,
        completedLessons,
        nextLessonId,
      };
    };

    if (clientVersion > 0 && clientVersion === catalogVersion) {
      const userState = {};
      for (const meta of snapshot.items || []) {
        userState[meta.courseId] = computeUserOverlay(meta);
      }
      return {
        ok: true,
        unchanged: true,
        catalogVersion,
        isPro,
        coinsBalance,
        userState,
      };
    }

    const items = (snapshot.items || []).map((meta) => ({
      courseId: meta.courseId,
      slug: meta.slug,
      title: meta.title,
      subtitle: meta.subtitle,
      description: meta.description,
      category: meta.category,
      level: meta.level,
      accessType: meta.accessType,
      lessonCount: meta.lessonCount,
      vocabCount: meta.vocabCount,
      estMinutes: meta.estMinutes,
      tags: meta.tags,
      coverTone: meta.coverTone,
      sortOrder: meta.sortOrder,
      searchKey: meta.searchKey,
      ...computeUserOverlay(meta),
    }));

    return {
      ok: true,
      unchanged: false,
      catalogVersion,
      isPro,
      coinsBalance,
      courses: items,
    };
  }

  const courseId = String(input.courseId || '').trim().toLowerCase();
  if (!courseId) {
    throw new EndpointError('Missing courseId.', { code: 'MISSING_COURSE_ID' });
  }

  const course = await db.select().from(courses).where(eq(courses.courseId, courseId)).get();
  if (!course || course.status !== 'published') {
    throw new EndpointError('Course not found.', { code: 'COURSE_NOT_FOUND' });
  }

  const [enrollRow, lessonRows, progressRows] = await Promise.all([
    db
      .select()
      .from(courseEnrollments)
      .where(eq(courseEnrollments.enrollmentId, `${uid}:${courseId}`))
      .get(),
    db.select().from(courseLessons).where(eq(courseLessons.courseId, courseId)).all(),
    db
      .select()
      .from(courseProgress)
      .where(and(eq(courseProgress.userId, uid), eq(courseProgress.courseId, courseId)))
      .all(),
  ]);
  const hasActiveEnrollment = Boolean(enrollRow && enrollRow.status === 'active');

  if (action === 'detail') {
    const summary = formatCourseSummary(course, { isPro, enrollRow, progressRows, lessonRows });
    const progMap = new Map((progressRows || []).map((p) => [p.lessonId, p]));
    const syllabus = (lessonRows || [])
      .sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder))
      .map((l) => {
        const unlocked = canAccessCourseLesson({
          course,
          lesson: l,
          hasActiveEnrollment,
          isPro,
        });
        const p = progMap.get(l.lessonId);
        const vocabArr = safeJson(l.vocabJson, []);
        return {
          lessonId: l.lessonId,
          courseId: l.courseId,
          sortOrder: Number(l.sortOrder),
          title: l.title,
          summary: l.summary,
          estMinutes: Number(l.estMinutes || 5),
          isFreePreview: Boolean(Number(l.isFreePreview || 0)),
          hasVideo: Boolean(l.videoUrl),
          vocabCount: Array.isArray(vocabArr) ? vocabArr.length : 0,
          unlocked,
          completed: Boolean(p && Number(p.completed) === 1),
          quizScorePct: p ? Number(p.quizScorePct || 0) : null,
          lessonVersion: Number(l.updatedAt || 1),
        };
      });

    return { ok: true, isPro, coinsBalance, course: summary, lessons: syllabus };
  }

  if (action === 'lesson') {
    const lessonId = String(input.lessonId || '').trim().toLowerCase();
    const lesson = (lessonRows || []).find((l) => l.lessonId === lessonId);
    if (!lesson) {
      throw new EndpointError('Lesson not found.', { code: 'LESSON_NOT_FOUND' });
    }
    if (!canAccessCourseLesson({ course, lesson, hasActiveEnrollment, isPro })) {
      throw new EndpointError('Unlock this course to access this lesson.', {
        code: 'LESSON_LOCKED',
      });
    }
    const p = (progressRows || []).find((r) => r.lessonId === lessonId);
    return {
      ok: true,
      courseId,
      lesson: {
        lessonId: lesson.lessonId,
        courseId: lesson.courseId,
        sortOrder: Number(lesson.sortOrder),
        title: lesson.title,
        summary: lesson.summary,
        estMinutes: Number(lesson.estMinutes || 5),
        isFreePreview: Boolean(Number(lesson.isFreePreview || 0)),
        videoUrl: lesson.videoUrl || '',
        content: safeJson(lesson.contentJson, { blocks: [], quiz: [] }),
        vocab: safeJson(lesson.vocabJson, []),
        completed: Boolean(p && Number(p.completed) === 1),
        quizScorePct: p ? Number(p.quizScorePct || 0) : null,
        lessonVersion: Number(lesson.updatedAt || 1),
      },
    };
  }

  if (action === 'enroll_free') {
    const ownership = isCourseOwnedForUser({ course, hasActiveEnrollment, isPro });
    if (course.accessType !== 'free' && ownership.source !== 'pro' && !hasActiveEnrollment) {
      throw new EndpointError('This course requires purchase to unlock.', {
        code: 'PAYMENT_REQUIRED',
      });
    }
    const source = hasActiveEnrollment ? enrollRow.source : course.accessType === 'free' ? 'free' : 'pro';
    await upsertActiveEnrollment(db, { userId: uid, courseId, source }, nowMs);
    const allVocab = await collectCourseAllVocab(db, courseId);
    const srsSync = await syncVocabEntriesToSrs(db, uid, allVocab, nowMs);
    return {
      ok: true,
      courseId,
      accessSource: source,
      addedVocabCount: srsSync.addedCount,
      syncedVocabCards: srsSync.cards,
    };
  }

  if (action === 'buy_with_coins') {
    if (course.accessType !== 'coins') {
      throw new EndpointError('This course is not sold for Coins.', { code: 'NOT_COINS_COURSE' });
    }
    if (hasActiveEnrollment) {
      return { ok: true, alreadyOwned: true, courseId, coinsBalance, addedVocabCount: 0, syncedVocabCards: [] };
    }
    const priceCoins = Math.max(0, Math.round(Number(course.priceCoins || 0)));
    if (priceCoins <= 0) {
      throw new EndpointError('Invalid course price.', { code: 'INVALID_PRICE' });
    }

    await ensureGameProfileExists(db, uid, nowMs);
    const beforeCoins = await getCoinsBalance(db, uid);
    const txId = `course_coins:${uid}:${courseId}`;
    const isNew = await claimLedgerKeyOnce(db, {
      txId,
      userId: uid,
      kind: 'course_coins_purchase',
      coinsDelta: -priceCoins,
      meta: { courseId, priceCoins },
      createdAt: nowMs,
    });

    if (!isNew) {
      await upsertActiveEnrollment(
        db,
        { userId: uid, courseId, source: 'coins', pricePaidCoins: priceCoins },
        nowMs
      );
      const afterCoins = await getCoinsBalance(db, uid);
      return { ok: true, alreadyOwned: true, courseId, coinsBalance: afterCoins, addedVocabCount: 0, syncedVocabCards: [] };
    }

    const debitRes = await db
      .update(gameProfiles)
      .set({
        tokens: sql`${gameProfiles.tokens} - ${priceCoins}`,
        updatedAt: nowMs,
      })
      .where(and(eq(gameProfiles.userId, uid), gte(gameProfiles.tokens, priceCoins)))
      .run();

    let changed = affectedRowCount(debitRes);
    if (changed === null) {
      const checkCoins = await getCoinsBalance(db, uid);
      changed = beforeCoins >= priceCoins && checkCoins < beforeCoins ? 1 : 0;
    }

    if (changed <= 0) {
      await db.delete(economyLedger).where(eq(economyLedger.txId, txId)).run().catch(() => {});
      return {
        ok: false,
        errorCode: 'INSUFFICIENT_COINS',
        error: `Not enough Coins (need ${priceCoins.toLocaleString()}).`,
        coinsBalance: await getCoinsBalance(db, uid),
      };
    }

    await upsertActiveEnrollment(
      db,
      { userId: uid, courseId, source: 'coins', pricePaidCoins: priceCoins },
      nowMs
    );
    const allVocab = await collectCourseAllVocab(db, courseId);
    const srsSync = await syncVocabEntriesToSrs(db, uid, allVocab, nowMs);
    await recordCourseMetric(courseId, 'purchased', nowMs);
    const afterCoins = await getCoinsBalance(db, uid);

    return {
      ok: true,
      courseId,
      coinsSpent: priceCoins,
      coinsBalance: afterCoins,
      addedVocabCount: srsSync.addedCount,
      syncedVocabCards: srsSync.cards,
    };
  }

  if (action === 'create_stars_invoice') {
    if (course.accessType !== 'standard' && course.accessType !== 'signature') {
      throw new EndpointError('This course is not sold for Telegram Stars.', {
        code: 'NOT_STARS_COURSE',
      });
    }
    if (hasActiveEnrollment) {
      return { ok: true, alreadyOwned: true, courseId };
    }

    const pricing = computeCourseEffectivePrice(course, isPro);
    if (pricing.unlockedByPro) {
      await upsertActiveEnrollment(db, { userId: uid, courseId, source: 'pro' }, nowMs);
      const allVocab = await collectCourseAllVocab(db, courseId);
      const srsSync = await syncVocabEntriesToSrs(db, uid, allVocab, nowMs);
      return {
        ok: true,
        unlockedByPro: true,
        courseId,
        addedVocabCount: srsSync.addedCount,
        syncedVocabCards: srsSync.cards,
      };
    }

    const starsPrice = pricing.priceStars;
    const sku = buildCourseSku(courseId);
    const orderId = `cr_${uid}_${courseId.slice(0, 24)}_${nowMs.toString(36)}_${randomHex4()}`.slice(0, 96);
    const safeReferrer = sanitizeCourseReferral({ referrerId: input.referrerId, buyerId: uid });
    await db
      .insert(starOrders)
      .values({
        orderId,
        userId: uid,
        sku,
        starsPrice,
        status: 'pending',
        telegramChargeId: null,
        providerChargeId: null,
        createdAt: nowMs,
        fulfilledAt: null,
      })
      .run();

    if (safeReferrer) {
      await savePendingOrderRef(orderId, safeReferrer, nowMs);
    }

    const descSuffix =
      pricing.discountPct > 0
        ? ` (PRO -${pricing.discountPct}% discount)`
        : ' — Permanent unlock + FSRS vocab';
    const invoiceUrl = await api.createInvoiceLink({
      title: course.title.slice(0, 32),
      description: `${course.subtitle || course.title}${descSuffix}`.slice(0, 255),
      payload: orderId,
      provider_token: '',
      currency: 'XTR',
      prices: [{ label: course.title.slice(0, 32), amount: starsPrice }],
    });

    return {
      ok: true,
      orderId,
      sku,
      starsPrice,
      basePriceStars: pricing.basePriceStars,
      discountPct: pricing.discountPct,
      invoiceUrl,
    };
  }

  if (action === 'complete_lesson') {
    const lessonId = String(input.lessonId || '').trim().toLowerCase();
    const lesson = (lessonRows || []).find((l) => l.lessonId === lessonId);
    if (!lesson) {
      throw new EndpointError('Lesson not found.', { code: 'LESSON_NOT_FOUND' });
    }
    if (!canAccessCourseLesson({ course, lesson, hasActiveEnrollment, isPro })) {
      throw new EndpointError('Unlock this course to complete this lesson.', {
        code: 'LESSON_LOCKED',
      });
    }

    const quizScorePct = Math.max(0, Math.min(100, Math.round(Number(input.quizScorePct ?? 100))));
    const progressId = `${uid}:${lessonId}`;
    const existingProg = await db
      .select()
      .from(courseProgress)
      .where(eq(courseProgress.progressId, progressId))
      .get();

    const firstCompletion = !existingProg;
    if (existingProg) {
      await db
        .update(courseProgress)
        .set({
          completed: 1,
          quizScorePct: Math.max(Number(existingProg.quizScorePct || 0), quizScorePct),
          updatedAt: nowMs,
        })
        .where(eq(courseProgress.progressId, progressId))
        .run();
    } else {
      await db
        .insert(courseProgress)
        .values({
          progressId,
          userId: uid,
          courseId,
          lessonId,
          completed: 1,
          quizScorePct,
          completedAt: nowMs,
          updatedAt: nowMs,
        })
        .run();
    }

    const lessonVocab = safeJson(lesson.vocabJson, []);
    const srsSync = await syncVocabEntriesToSrs(db, uid, lessonVocab, nowMs);

    let xpEarned = 0;
    let streak = null;
    if (firstCompletion) {
      xpEarned = COURSE_LESSON_XP;
      await db
        .update(users)
        .set({ xp: sql`${users.xp} + ${xpEarned}`, lastSeenAt: nowMs })
        .where(eq(users.telegramId, uid))
        .run();
      streak = await recordStreakActivity(uid, xpEarned, {
        timezone: input.timezone,
        nowMs,
      }).catch(() => null);
      if (Number(lesson.sortOrder) === 1) {
        await recordCourseMetric(courseId, 'lesson1_done', nowMs);
        await sendLesson1ReceiptIfEligible({
          userId: uid,
          course,
          xpEarned,
          vocabAdded: srsSync.addedCount,
          nowMs,
        }).catch(() => {});
      }
    }

    const freshProgress = await db
      .select()
      .from(courseProgress)
      .where(and(eq(courseProgress.userId, uid), eq(courseProgress.courseId, courseId)))
      .all();
    const completedCount = (freshProgress || []).filter((p) => Number(p.completed) === 1).length;

    return {
      ok: true,
      courseId,
      lessonId,
      firstCompletion,
      xpEarned,
      streak,
      addedVocabCount: srsSync.addedCount,
      syncedVocabCards: srsSync.cards,
      completedLessons: completedCount,
      lessonCount: (lessonRows || []).length,
    };
  }

  throw new EndpointError('Unknown courses action.', { code: 'INVALID_ACTION' });
}
