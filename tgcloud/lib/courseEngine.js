// Pure Micro-Courses Pricing, Access Control, Video URL Sanitization, FSRS Dedupe & Seed Data
// Zero SDK / DOM / Node imports — runs identically in tgcloud V8 isolate and Node verification scripts.

export const COURSE_PRO_SIGNATURE_DISCOUNT_PCT = 40;
export const COURSE_LESSON_XP = 15;
export const COURSE_QUIZ_XP = 5;
export const COURSE_SKU_PREFIX = 'course:';
export const BUNDLE_SKU_PREFIX = 'bundle:';

export function buildBundleSku(bundleId) {
  return `${BUNDLE_SKU_PREFIX}${String(bundleId || '').trim().toLowerCase()}`;
}

export function isBundleSku(sku) {
  return String(sku || '').trim().startsWith(BUNDLE_SKU_PREFIX);
}

export function parseBundleIdFromSku(sku) {
  const clean = String(sku || '').trim();
  if (!clean.startsWith(BUNDLE_SKU_PREFIX)) return '';
  return clean.slice(BUNDLE_SKU_PREFIX.length).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
}
export const MAX_LESSON_CONTENT_BYTES = 16 * 1024; // 16 KB max serialized JSON per lesson
export const MAX_LESSON_VOCAB_COUNT = 20; // max 20 vocab items per lesson
export const CONVERSION_EVENTS = ['view', 'lesson1_done', 'buy_click', 'purchased'];
export const MAX_METRIC_DAYS_RETAINED = 35;
export const CALLBACK_DATA_MAX_BYTES = 64;
export const COURSE_NUDGE_MIN_IDLE_MS = 48 * 60 * 60 * 1000; // 48 hours
export const COURSE_NUDGE_WEEKLY_CAP = 2;
export const COURSE_NUDGE_BATCH_SIZE = 25;
export const COURSE_NUDGE_WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export const INLINE_CACHE_TIME_SEC = 300;
export const INLINE_MAX_RESULTS = 8;
export const SUBMISSION_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 1 submission per 24h per user
export const REFERRAL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000; // 7-day attribution window
export const REFERRAL_HOLD_DAYS = 28;
export const REFERRAL_HOLD_MS = REFERRAL_HOLD_DAYS * 24 * 60 * 60 * 1000;

/**
 * Pure referral payout aggregator (0 extra tables):
 * Reads economy_ledger course_purchase & course_refund rows, deducts refunded orders automatically,
 * and splits net Stars into pending_hold (<28 days) vs eligible (>=28 days).
 */
export function computeReferralReport(ledgerRows = [], nowMs = Date.now(), holdDays = REFERRAL_HOLD_DAYS) {
  const holdMs = Math.max(1, Number(holdDays || REFERRAL_HOLD_DAYS)) * 24 * 60 * 60 * 1000;
  const refundedOrderIds = new Set();
  const refundedChargeIds = new Set();

  const parseMeta = (raw) => {
    try {
      return typeof raw === 'string' ? JSON.parse(raw || '{}') : raw && typeof raw === 'object' ? raw : {};
    } catch {
      return {};
    }
  };

  for (const row of ledgerRows || []) {
    if (!row || (row.kind !== 'course_refund' && row.kind !== 'bundle_refund')) continue;
    const meta = parseMeta(row.metaJson);
    if (meta.orderId) refundedOrderIds.add(String(meta.orderId));
    if (meta.chargeId) refundedChargeIds.add(String(meta.chargeId));
  }

  const byReferrer = {};
  for (const row of ledgerRows || []) {
    if (!row || (row.kind !== 'course_purchase' && row.kind !== 'bundle_purchase')) continue;
    const meta = parseMeta(row.metaJson);
    const refId = String(meta.referrerId || '').trim();
    if (!refId || !/^\d{3,15}$/.test(refId)) continue;

    const stars = Math.max(0, Math.round(Number(row.starsAmount || 0)));
    const isRefunded =
      (meta.orderId && refundedOrderIds.has(String(meta.orderId))) ||
      (meta.chargeId && refundedChargeIds.has(String(meta.chargeId)));

    if (!byReferrer[refId]) {
      byReferrer[refId] = {
        referrerId: refId,
        grossOrders: 0,
        refundedOrders: 0,
        netOrders: 0,
        grossStars: 0,
        refundedStars: 0,
        pendingHoldStars: 0,
        eligibleStars: 0,
      };
    }

    const bucket = byReferrer[refId];
    bucket.grossOrders += 1;
    bucket.grossStars += stars;

    if (isRefunded) {
      bucket.refundedOrders += 1;
      bucket.refundedStars += stars;
    } else {
      bucket.netOrders += 1;
      const ageMs = nowMs - Math.max(0, Number(row.createdAt || 0));
      if (ageMs >= holdMs) bucket.eligibleStars += stars;
      else bucket.pendingHoldStars += stars;
    }
  }

  return {
    holdDays: Math.max(1, Number(holdDays || REFERRAL_HOLD_DAYS)),
    generatedAt: nowMs,
    referrers: Object.values(byReferrer).sort((a, b) => b.eligibleStars + b.pendingHoldStars - (a.eligibleStars + a.pendingHoldStars)),
  };
}

/**
 * Excludes courses the user already owns AND standard courses free to active PRO members.
 * Prevents double-paying or charging PRO members for included standard courses.
 */
export function evaluateUserBundlePricing(
  bundle,
  { ownedCourseIds = new Set(), isPro = false, catalogById = new Map() } = {}
) {
  const owned = ownedCourseIds instanceof Set ? ownedCourseIds : new Set(ownedCourseIds || []);
  const ids = Array.isArray(bundle?.courseIds) ? bundle.courseIds : [];
  const remainingCourseIds = [];
  let baseRemainingStars = 0;

  for (const cid of ids) {
    if (owned.has(cid)) continue;
    const meta = catalogById instanceof Map ? catalogById.get(cid) : catalogById?.[cid];
    if (!meta) continue;
    if (meta.accessType === 'free') continue;
    const eff = computeCourseEffectivePrice(meta, isPro);
    if (eff.unlockedByPro || eff.priceStars <= 0) continue;
    remainingCourseIds.push(cid);
    baseRemainingStars += eff.priceStars;
  }

  if (remainingCourseIds.length === 0 || baseRemainingStars <= 0) {
    return {
      purchasable: false,
      reason: 'already_owned_or_pro',
      remainingCourseIds: [],
      baseRemainingStars: 0,
      discountPct: 0,
      priceStars: 0,
    };
  }

  // Apply bundle discount when >= 2 paid courses remain; if only 1 remains, charge its single effective price
  const rawDiscount = Math.max(0, Math.min(60, Math.round(Number(bundle?.discountPct || 20))));
  const appliedDiscountPct = remainingCourseIds.length >= 2 ? rawDiscount : 0;
  const priceStars = Math.max(1, Math.round((baseRemainingStars * (100 - appliedDiscountPct)) / 100));

  return {
    purchasable: true,
    reason: remainingCourseIds.length < ids.length ? 'prorated' : 'full',
    remainingCourseIds,
    baseRemainingStars,
    discountPct: appliedDiscountPct,
    priceStars,
  };
}

export function isAdminUser(actorId, adminTgId) {
  const actor = String(actorId ?? '').trim();
  const admin = String(adminTgId ?? '').trim();
  if (!actor || !admin || !/^\d{3,15}$/.test(admin)) return false;
  return actor === admin;
}

export function buildSubmissionModerationCallback(action, submissionId) {
  const prefix = action === 'approve' ? 'cs:ok:' : 'cs:no:';
  const cleanId = String(submissionId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
  if (!cleanId) throw new Error('submissionId is required');
  return assertValidCallbackData(`${prefix}${cleanId}`);
}

export function parseSubmissionModerationCallback(data) {
  const m = String(data || '').match(/^cs:(ok|no):([a-zA-Z0-9_-]{4,24})$/);
  if (!m) return null;
  return {
    action: m[1] === 'ok' ? 'approve' : 'reject',
    submissionId: m[2],
  };
}

export function evaluateSubmissionRateLimit(lastSubmittedAtMs, nowMs = Date.now()) {
  const last = Number(lastSubmittedAtMs || 0);
  if (!Number.isFinite(last) || last <= 0) return { ok: true, retryAfterMs: 0 };
  const elapsed = nowMs - last;
  if (elapsed < SUBMISSION_COOLDOWN_MS) {
    return { ok: false, retryAfterMs: SUBMISSION_COOLDOWN_MS - elapsed };
  }
  return { ok: true, retryAfterMs: 0 };
}

export function sanitizeSubmissionPayload(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Submission payload is required.');
  const title = stripHtmlTags(raw.title || '', 96);
  if (title.length < 5) throw new Error('Course title must be at least 5 characters.');
  const sampleLessonSummary = stripHtmlTags(raw.sampleLessonSummary || '', 600);
  if (sampleLessonSummary.length < 20) {
    throw new Error('Sample lesson summary must be at least 20 characters.');
  }
  const priceRaw = Math.round(Number(raw.proposedPriceStars || 149));
  const proposedPriceStars = Number.isFinite(priceRaw)
    ? Math.max(49, Math.min(2999, priceRaw))
    : 149;
  return {
    title,
    level: normalizeLevel(raw.level),
    category: normalizeCategory(raw.category),
    sampleLessonSummary,
    proposedPriceStars,
  };
}

export function sanitizeCourseReferral({ referrerId, buyerId } = {}) {
  const ref = String(referrerId ?? '').trim();
  const buyer = String(buyerId ?? '').trim();
  if (!ref || !/^\d{3,15}$/.test(ref)) return '';
  if (buyer && ref === buyer) return ''; // block self-referral
  return ref;
}

export function normalizeBundleList(rawBundles, catalogItems = []) {
  if (!Array.isArray(rawBundles)) return [];
  const catalogMap = new Map(
    (catalogItems || []).filter((c) => c && c.courseId).map((c) => [c.courseId, c])
  );
  const seen = new Set();
  const out = [];
  for (const b of rawBundles) {
    if (!b || typeof b !== 'object') continue;
    const bundleId = String(b.bundleId || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '')
      .slice(0, 48);
    const title = stripHtmlTags(b.title || '', 96);
    if (!bundleId || !title || seen.has(bundleId)) continue;
    const courseIds = Array.isArray(b.courseIds)
      ? Array.from(new Set(b.courseIds.map((id) => String(id || '').trim().toLowerCase()))).filter(
          (id) => catalogMap.has(id)
        )
      : [];
    if (courseIds.length < 2 || courseIds.length > 5) continue;
    const baseTotalStars = courseIds.reduce((sum, id) => {
      const c = catalogMap.get(id);
      return sum + Math.max(0, Math.round(Number(c?.priceStars || 0)));
    }, 0);
    if (baseTotalStars <= 0) continue;
    const discountPct = Math.max(5, Math.min(60, Math.round(Number(b.discountPct || 20))));
    const priceStars = Math.max(1, Math.round((baseTotalStars * (100 - discountPct)) / 100));
    seen.add(bundleId);
    out.push({
      bundleId,
      title,
      description: stripHtmlTags(b.description || '', 220),
      courseIds,
      baseTotalStars,
      discountPct,
      priceStars,
      enabled: b.enabled !== false,
    });
    if (out.length >= 10) break;
  }
  return out;
}

export function computeBundleEffectivePrice(bundle, isPro = false) {
  const baseTotal = Math.max(0, Math.round(Number(bundle?.baseTotalStars || 0)));
  const bundlePrice = Math.max(1, Math.round(Number(bundle?.priceStars || baseTotal)));
  if (!isPro) {
    return { baseTotalStars: baseTotal, priceStars: bundlePrice, proExtraDiscountPct: 0 };
  }
  // Active PRO members receive an extra 15% off Stars bundles (server-computed only)
  const proPrice = Math.max(1, Math.round(bundlePrice * 0.85));
  return { baseTotalStars: baseTotal, priceStars: proPrice, proExtraDiscountPct: 15 };
}

const TRUSTED_AUDIO_EXACT_HOSTS = new Set([
  'cdn.premiumacademic.app',
  'assets.premiumacademic.app',
  'storage.googleapis.com',
]);

export function sanitizeAudioUrl(raw) {
  const str = String(raw ?? '').trim().slice(0, 320);
  if (!str) return '';
  let parsed;
  try {
    parsed = new URL(str);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'https:') return '';
  if (parsed.username || parsed.password) return '';
  const host = parsed.hostname.toLowerCase();
  const allowedHost =
    TRUSTED_AUDIO_EXACT_HOSTS.has(host) ||
    host.endsWith('.r2.dev') ||
    host.endsWith('.cloudflarestorage.com') ||
    host.endsWith('.workers.dev') ||
    host.endsWith('.tgcloud.ai');
  if (!allowedHost) return '';
  return parsed.toString();
}

export function searchCatalogSnapshotForInline(items = [], query = '', limit = INLINE_MAX_RESULTS) {
  const max = Math.max(1, Math.min(10, Math.round(Number(limit || INLINE_MAX_RESULTS))));
  const rawQ = String(query || '').trim().toLowerCase();
  const list = Array.isArray(items) ? items.filter((i) => i && i.courseId && i.title) : [];
  if (!rawQ) {
    return list
      .slice()
      .sort((a, b) => Number(a.sortOrder || 100) - Number(b.sortOrder || 100))
      .slice(0, max);
  }
  const tokens = rawQ.split(/\s+/).filter(Boolean);
  const scored = [];
  for (const item of list) {
    const titleLower = String(item.title || '').toLowerCase();
    const haystack = String(
      item.searchKey ||
        `${item.title || ''} ${item.subtitle || ''} ${item.category || ''} ${item.level || ''} ${(item.tags || []).join(' ')}`
    ).toLowerCase();
    if (!tokens.every((t) => haystack.includes(t))) continue;
    let rank = 0;
    if (titleLower.startsWith(rawQ)) rank += 30;
    else if (titleLower.includes(rawQ)) rank += 15;
    scored.push({ item, rank });
  }
  return scored
    .sort((a, b) => b.rank - a.rank || Number(a.item.sortOrder || 100) - Number(b.item.sortOrder || 100))
    .slice(0, max)
    .map((s) => s.item);
}

/**
 * Pure deterministic recommender (Zero AI cost, Zero extra SQL):
 * (a) Most progressed incomplete owned course ("continue")
 * (b) Unstarted free or PRO-included course ("free_pro")
 * (c) Unowned coins / signature / paid course for discovery ("discover")
 */
export function buildCourseRecommendations(courses = [], limit = 3) {
  const list = Array.isArray(courses) ? courses.filter((c) => c && c.courseId) : [];
  const used = new Set();
  const out = [];

  const pushPick = (course, reason) => {
    if (!course || used.has(course.courseId) || out.length >= limit) return;
    used.add(course.courseId);
    out.push({ course, reason });
  };

  // (a) Continue incomplete owned course (preferring in-progress > 0 completed)
  const continueCandidates = list
    .filter((c) => c.owned && Number(c.lessonCount || 0) > 0 && Number(c.completedLessons || 0) < Number(c.lessonCount || 0))
    .sort((a, b) => Number(b.completedLessons || 0) - Number(a.completedLessons || 0));
  if (continueCandidates[0]) pushPick(continueCandidates[0], 'continue');

  // (b) Unstarted Free or PRO-included course
  const freeOrPro = list.find(
    (c) =>
      !used.has(c.courseId) &&
      Number(c.completedLessons || 0) === 0 &&
      (c.accessType === 'free' || c.accessSource === 'pro' || Boolean(c.pricing?.unlockedByPro))
  );
  if (freeOrPro) pushPick(freeOrPro, 'free_pro');

  // (c) Unowned Coins or Signature (fallback any unowned paid)
  const discover =
    list.find(
      (c) =>
        !used.has(c.courseId) &&
        !c.owned &&
        (c.accessType === 'coins' || c.accessType === 'signature')
    ) ||
    list.find((c) => !used.has(c.courseId) && !c.owned && c.accessType === 'standard');
  if (discover) pushPick(discover, 'discover');

  return out;
}

export function assertValidCallbackData(data) {
  const s = String(data ?? '');
  const bytes = utf8ByteLength(s);
  if (!s || bytes > CALLBACK_DATA_MAX_BYTES) {
    throw new Error(`Invalid callback_data (${bytes} bytes, max ${CALLBACK_DATA_MAX_BYTES}): ${s}`);
  }
  return s;
}

export function formatCourseStartParam(slug, lessonOrder = 0) {
  const cleanSlug = String(slug || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 40);
  if (!cleanSlug) return '';
  const idx = Math.round(Number(lessonOrder || 0));
  if (idx >= 1 && idx <= 99) return `c_${cleanSlug}_l_${idx}`;
  return `c_${cleanSlug}`;
}

/**
 * Safely parses startapp params for Courses:
 * - c_<slug>
 * - c_<slug>_l_<lessonIndex>
 * - reserves optional referral suffix _r_<uid> without errors
 */
export function parseCourseStartParam(rawInput) {
  const raw = String(rawInput || '').trim();
  if (!raw || !/^c_/i.test(raw)) return null;
  const m = raw.match(/^c_([a-z0-9][a-z0-9-]{1,60})(?:_l_([1-9]\d?))?(?:_r_(\d{1,15}))?$/i);
  if (!m) return null;
  const slug = m[1].toLowerCase();
  const lessonIndex = m[2] ? Math.max(1, Math.min(99, Number(m[2]))) : undefined;
  const refUserId = m[3] || undefined;
  return { slug, lessonIndex, refUserId, raw };
}

export function buildCourseFilterCallback(filterKey = 'all') {
  const clean = ['all', 'free', 'coins', 'pro'].includes(String(filterKey || '').toLowerCase())
    ? String(filterKey).toLowerCase()
    : 'all';
  return assertValidCallbackData(`cc:f:${clean}`);
}

export function buildCourseQuizCallback(numId, lessonOrder, qIdx, optIdx) {
  const n = Math.max(1, Math.round(Number(numId || 1)));
  const l = Math.max(1, Math.round(Number(lessonOrder || 1)));
  const q = Math.max(0, Math.round(Number(qIdx || 0)));
  const o = Math.max(0, Math.round(Number(optIdx || 0)));
  return assertValidCallbackData(`cq:${n}:${l}:${q}:${o}`);
}

export function parseCourseQuizCallback(data) {
  const m = String(data || '').match(/^cq:(\d{1,6}):(\d{1,3}):(\d{1,2}):(\d{1,2})$/);
  if (!m) return null;
  return {
    numId: Number(m[1]),
    lessonOrder: Number(m[2]),
    qIdx: Number(m[3]),
    optIdx: Number(m[4]),
  };
}

export function filterCoursesSnapshot(items = [], filterKey = 'all') {
  const f = String(filterKey || 'all').trim().toLowerCase();
  return (items || []).filter((item) => {
    if (f === 'free') return item.accessType === 'free';
    if (f === 'coins') return item.accessType === 'coins';
    if (f === 'pro') return item.accessType === 'standard' || item.accessType === 'signature';
    return true;
  });
}

export function isMessageNotModifiedError(err) {
  const msg = String(err?.message || err?.description || err || '').toLowerCase();
  return msg.includes('message is not modified');
}

export function isTelegramForbiddenError(err) {
  const code = Number(err?.error_code || err?.code || err?.status || 0);
  const msg = String(err?.message || err?.description || err || '').toLowerCase();
  return (
    code === 403 ||
    msg.includes('403') ||
    msg.includes('forbidden') ||
    msg.includes('bot was blocked') ||
    msg.includes('user is deactivated') ||
    msg.includes('chat not found')
  );
}

export function evaluateNudgeEligibility(params = {}) {
  const {
    userId = '',
    hasIncompleteCourse = false,
    lastActivityAt = 0,
    nowMs = Date.now(),
    prefs = {},
    unreachableSet = new Set(),
    weeklyLog = {},
  } = /** @type {Record<string, any>} */ (params);
  const uid = String(userId || '').trim();
  if (!uid) return { eligible: false, reason: 'missing_user' };
  if (!hasIncompleteCourse) return { eligible: false, reason: 'no_incomplete_course' };
  if (unreachableSet instanceof Set ? unreachableSet.has(uid) : Boolean(unreachableSet?.[uid])) {
    return { eligible: false, reason: 'bot_unreachable' };
  }
  if (prefs && prefs[uid] && prefs[uid].muted) {
    return { eligible: false, reason: 'muted' };
  }
  const idleMs = nowMs - Math.max(0, Number(lastActivityAt || 0));
  if (Number(lastActivityAt || 0) <= 0 || idleMs < COURSE_NUDGE_MIN_IDLE_MS) {
    return { eligible: false, reason: 'recently_active' };
  }
  const rawTimestamps = Array.isArray(weeklyLog?.[uid]) ? weeklyLog[uid] : [];
  const recentCount = rawTimestamps.filter((ts) => nowMs - Number(ts || 0) < COURSE_NUDGE_WEEK_MS).length;
  if (recentCount >= COURSE_NUDGE_WEEKLY_CAP) {
    return { eligible: false, reason: 'weekly_cap_reached' };
  }
  return { eligible: true, reason: 'ok', recentCount };
}

export function utf8ByteLength(str) {
  const s = String(str ?? '');
  let bytes = 0;
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

export function buildCourseSearchKey(course) {
  const tags = Array.isArray(course?.tags) ? course.tags : [];
  return [
    course?.title || '',
    course?.subtitle || '',
    course?.description || '',
    course?.category || '',
    course?.level || '',
    course?.accessType || '',
    ...tags,
  ]
    .join(' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function evaluateCatalogSeedDecision({ hasSeedFlag = false, hasAnyCourseRow = false } = {}) {
  if (hasSeedFlag) return false;
  if (hasAnyCourseRow) return false;
  return true;
}

export function buildCatalogSnapshotMeta(
  courseRows = [],
  lessonsByCourse = new Map(),
  prevNumIdMap = new Map()
) {
  const prevMap =
    prevNumIdMap instanceof Map ? prevNumIdMap : new Map(Object.entries(prevNumIdMap || {}));
  let maxNumId = 0;
  for (const val of prevMap.values()) {
    const n = Math.floor(Number(val || 0));
    if (Number.isFinite(n) && n > maxNumId) maxNumId = n;
  }

  const sorted = (courseRows || [])
    .filter((c) => c && c.status === 'published')
    .sort((a, b) => Number(a.sortOrder || 100) - Number(b.sortOrder || 100));

  return sorted.map((c) => {
    const existingNum = Math.floor(Number(prevMap.get(c.courseId) || 0));
    let numId;
    if (Number.isFinite(existingNum) && existingNum >= 1) {
      numId = existingNum;
    } else {
      maxNumId += 1;
      numId = maxNumId;
    }
    let tags = [];
    try {
      tags =
        typeof c.tagsJson === 'string'
          ? JSON.parse(c.tagsJson || '[]')
          : Array.isArray(c.tags)
          ? c.tags
          : [];
    } catch {
      tags = [];
    }
    const lessonList = (lessonsByCourse.get(c.courseId) || [])
      .slice()
      .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));
    const lessonIds = lessonList.map((l) => String(l.lessonId));
    const meta = {
      numId,
      courseId: c.courseId,
      slug: c.slug,
        title: c.title,
        subtitle: c.subtitle || '',
        description: c.description || '',
        category: c.category,
        level: c.level,
        accessType: c.accessType,
        priceStars: Math.max(0, Math.round(Number(c.priceStars || 0))),
        priceCoins: Math.max(0, Math.round(Number(c.priceCoins || 0))),
        lessonCount: lessonIds.length || Number(c.lessonCount || 0),
        lessonIds,
        vocabCount: Number(c.vocabCount || 0),
        estMinutes: Number(c.estMinutes || 15),
        tags,
        coverTone: c.coverTone || 'sky',
        sortOrder: Number(c.sortOrder || 100),
        updatedAt: Number(c.updatedAt || 0),
      };
      return {
        ...meta,
        searchKey: buildCourseSearchKey(meta),
      };
    });
}

export function sanitizeConversionEvent(raw) {
  const clean = String(raw || '').trim().toLowerCase();
  return CONVERSION_EVENTS.includes(clean) ? clean : '';
}

export function bumpConversionCounterMap(prevMap, courseId, eventName, dayKey) {
  const ev = sanitizeConversionEvent(eventName);
  const cid = String(courseId || '').trim().toLowerCase().slice(0, 60);
  const day = String(dayKey || '').trim().slice(0, 10);
  if (!ev || !cid || !day) return prevMap && typeof prevMap === 'object' ? prevMap : {};
  const next = {};
  if (prevMap && typeof prevMap === 'object') {
    for (const [k, v] of Object.entries(prevMap)) {
      if (v && typeof v === 'object') next[k] = v;
    }
  }
  const dayBucket = next[day] ? { ...next[day] } : {};
  const courseBucket = dayBucket[cid]
    ? { ...dayBucket[cid] }
    : { view: 0, lesson1_done: 0, buy_click: 0, purchased: 0 };
  courseBucket[ev] = Math.max(0, Number(courseBucket[ev] || 0)) + 1;
  dayBucket[cid] = courseBucket;
  next[day] = dayBucket;

  // Prune old days so KV stays compact
  const keys = Object.keys(next).sort();
  while (keys.length > MAX_METRIC_DAYS_RETAINED) {
    const oldest = keys.shift();
    if (oldest) delete next[oldest];
  }
  return next;
}

export function buildVideoEmbedInfo(rawUrl) {
  const safeUrl = sanitizeVideoUrl(rawUrl);
  if (!safeUrl) return null;
  let parsed;
  try {
    parsed = new URL(safeUrl);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  const hostLabel = extractVideoHostLabel(safeUrl);

  // YouTube -> youtube-nocookie embed
  if (host === 'youtu.be') {
    const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
    if (/^[a-zA-Z0-9_-]{6,20}$/.test(id)) {
      return {
        provider: 'youtube',
        hostLabel,
        safeUrl,
        embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`,
      };
    }
  }
  if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
    const vParam = parsed.searchParams.get('v') || '';
    const embedMatch = parsed.pathname.match(/\/embed\/([a-zA-Z0-9_-]{6,20})/);
    const id = embedMatch ? embedMatch[1] : vParam;
    if (/^[a-zA-Z0-9_-]{6,20}$/.test(id)) {
      return {
        provider: 'youtube',
        hostLabel,
        safeUrl,
        embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`,
      };
    }
  }

  // Vimeo -> player.vimeo.com embed
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const vm = parsed.pathname.match(/\/(?:video\/)?(\d{4,16})/);
    if (vm) {
      return {
        provider: 'vimeo',
        hostLabel,
        safeUrl,
        embedUrl: `https://player.vimeo.com/video/${vm[1]}`,
      };
    }
  }

  // Cloudflare Stream
  if (host === 'iframe.videodelivery.net' || host.endsWith('.cloudflarestream.com')) {
    return {
      provider: 'stream',
      hostLabel,
      safeUrl,
      embedUrl: safeUrl,
    };
  }

  return { provider: 'link', hostLabel, safeUrl, embedUrl: '' };
}

export const COURSE_ACCESS_TYPES = ['free', 'standard', 'signature', 'coins'];
export const COURSE_CATEGORIES = ['ielts', 'speaking', 'writing', 'vocab'];
export const COURSE_LEVELS = ['A2', 'B1', 'B2', 'C1'];
export const COURSE_STATUSES = ['draft', 'published', 'hidden'];
export const COURSE_COVER_TONES = ['sky', 'emerald', 'amber', 'slate', 'indigo'];

const TRUSTED_VIDEO_EXACT_HOSTS = new Set([
  'www.youtube.com',
  'youtube.com',
  'youtu.be',
  'www.youtube-nocookie.com',
  'youtube-nocookie.com',
  'vimeo.com',
  'player.vimeo.com',
  'iframe.videodelivery.net',
]);

export function buildCourseSku(courseId) {
  return `${COURSE_SKU_PREFIX}${String(courseId || '').trim()}`;
}

export function isCourseSku(sku) {
  return String(sku || '').trim().startsWith(COURSE_SKU_PREFIX);
}

export function parseCourseIdFromSku(sku) {
  const clean = String(sku || '').trim();
  if (!clean.startsWith(COURSE_SKU_PREFIX)) return '';
  return clean.slice(COURSE_SKU_PREFIX.length).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

export function stripHtmlTags(raw, maxLen = 4000) {
  return String(raw ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, maxLen);
}

/**
 * Accepts strictly https:// URLs from trusted video hosts without userinfo/credentials.
 * Rejects javascript:, data:, http://, unknown domains, and malformed URLs.
 */
export function sanitizeVideoUrl(raw) {
  const str = String(raw ?? '').trim().slice(0, 320);
  if (!str) return '';
  let parsed;
  try {
    parsed = new URL(str);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'https:') return '';
  if (parsed.username || parsed.password) return '';
  const host = parsed.hostname.toLowerCase();
  const allowed =
    TRUSTED_VIDEO_EXACT_HOSTS.has(host) ||
    host.endsWith('.cloudflarestream.com');
  if (!allowed) return '';
  return parsed.toString();
}

export function extractVideoHostLabel(rawUrl) {
  const safe = sanitizeVideoUrl(rawUrl);
  if (!safe) return '';
  try {
    const h = new URL(safe).hostname.toLowerCase().replace(/^www\./, '');
    if (h.includes('youtube') || h === 'youtu.be') return 'YouTube';
    if (h.includes('vimeo')) return 'Vimeo';
    if (h.includes('cloudflarestream') || h.includes('videodelivery')) return 'Stream';
    return h;
  } catch {
    return '';
  }
}

export function normalizeAccessType(raw) {
  const clean = String(raw || 'free').trim().toLowerCase();
  return COURSE_ACCESS_TYPES.includes(clean) ? clean : 'free';
}

export function normalizeCategory(raw) {
  const clean = String(raw || 'ielts').trim().toLowerCase();
  return COURSE_CATEGORIES.includes(clean) ? clean : 'ielts';
}

export function normalizeLevel(raw) {
  const clean = String(raw || 'B2').trim().toUpperCase();
  return COURSE_LEVELS.includes(clean) ? clean : 'B2';
}

export function normalizeCourseStatus(raw) {
  const clean = String(raw || 'published').trim().toLowerCase();
  return COURSE_STATUSES.includes(clean) ? clean : 'published';
}

export function normalizeCoverTone(raw) {
  const clean = String(raw || 'sky').trim().toLowerCase();
  return COURSE_COVER_TONES.includes(clean) ? clean : 'sky';
}

/**
 * Pure server-side pricing formula:
 * - free: 0 Stars / 0 Coins
 * - standard: 0 Stars for active PRO (included), else full basePriceStars
 * - signature: 40% off basePriceStars for active PRO, else full basePriceStars
 * - coins: ALWAYS paid in Coins even for active PRO (preserves 10,000 Coins bonus value)
 */
export function computeCourseEffectivePrice(course, isPro = false) {
  const accessType = normalizeAccessType(course?.accessType);
  const basePriceStars = Math.max(0, Math.round(Number(course?.priceStars || 0)));
  const basePriceCoins = Math.max(0, Math.round(Number(course?.priceCoins || 0)));
  const proActive = Boolean(isPro);

  if (accessType === 'free') {
    return {
      accessType: 'free',
      basePriceStars: 0,
      priceStars: 0,
      discountPct: 0,
      priceCoins: 0,
      unlockedByPro: false,
    };
  }
  if (accessType === 'coins') {
    return {
      accessType: 'coins',
      basePriceStars: 0,
      priceStars: 0,
      discountPct: 0,
      priceCoins: basePriceCoins,
      unlockedByPro: false,
    };
  }
  if (accessType === 'standard') {
    return {
      accessType: 'standard',
      basePriceStars,
      priceStars: proActive ? 0 : basePriceStars,
      discountPct: proActive ? 100 : 0,
      priceCoins: 0,
      unlockedByPro: proActive,
    };
  }
  const discounted = proActive
    ? Math.max(1, Math.round((basePriceStars * (100 - COURSE_PRO_SIGNATURE_DISCOUNT_PCT)) / 100))
    : basePriceStars;
  return {
    accessType: 'signature',
    basePriceStars,
    priceStars: discounted,
    discountPct: proActive ? COURSE_PRO_SIGNATURE_DISCOUNT_PCT : 0,
    priceCoins: 0,
    unlockedByPro: false,
  };
}

export function isCourseOwnedForUser({ course, hasActiveEnrollment = false, isPro = false }) {
  const accessType = normalizeAccessType(course?.accessType);
  if (hasActiveEnrollment) return { owned: true, source: 'enrollment' };
  if (accessType === 'standard' && Boolean(isPro)) return { owned: true, source: 'pro' };
  return { owned: false, source: 'none' };
}

export function canAccessCourseLesson({
  course,
  lesson,
  hasActiveEnrollment = false,
  isPro = false,
}) {
  if (!course || !lesson) return false;
  const accessType = normalizeAccessType(course.accessType);
  if (accessType === 'free') return true;
  if (hasActiveEnrollment) return true;
  if (accessType === 'standard' && Boolean(isPro)) return true;
  if (Boolean(Number(lesson.isFreePreview || 0))) return true;
  if ((accessType === 'standard' || accessType === 'signature') && Number(lesson.sortOrder) === 1) {
    return true;
  }
  return false;
}

export function normalizeVocabEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const word = stripHtmlTags(raw.word, 64);
  if (!word) return null;
  const meaningEn = stripHtmlTags(raw.meaningEn || raw.meaning_en || '', 220);
  if (!meaningEn) return null;
  const meaningAr = stripHtmlTags(raw.meaningAr || raw.meaning_ar || '', 220);
  const ipa = stripHtmlTags(raw.ipa || '', 64);
  const bandLevel = stripHtmlTags(raw.bandLevel || raw.band_level || 'Band 7.0', 24);
  const example = stripHtmlTags(raw.example || '', 280);
  const collocations = Array.isArray(raw.collocations)
    ? raw.collocations.map((c) => stripHtmlTags(c, 80)).filter(Boolean).slice(0, 4)
    : raw.collocation
    ? [stripHtmlTags(raw.collocation, 80)].filter(Boolean)
    : [];
  return { word, ipa, bandLevel, meaningEn, meaningAr, example, collocations };
}

export function dedupeVocabEntries(entries = [], existingWordsLowerSet = new Set()) {
  const seen = new Set(
    Array.from(existingWordsLowerSet || []).map((w) => String(w || '').trim().toLowerCase())
  );
  const fresh = [];
  for (const raw of entries || []) {
    const clean = normalizeVocabEntry(raw);
    if (!clean) continue;
    const key = clean.word.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    fresh.push(clean);
  }
  return fresh;
}

export function sanitizeLessonContent(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const allowedKinds = [
    'heading',
    'paragraph',
    'example',
    'tip',
    'hook',
    'rule',
    'contrast',
    'speaking_prompt',
  ];
  const blocks = Array.isArray(src.blocks)
    ? src.blocks
        .map((b) => {
          if (!b || typeof b !== 'object') return null;
          const kind = allowedKinds.includes(String(b.kind || ''))
            ? String(b.kind)
            : 'paragraph';
          const text = stripHtmlTags(b.text || '', 1200);
          const label = stripHtmlTags(b.label || '', 60);
          const weak = kind === 'contrast' ? stripHtmlTags(b.weak || '', 400) : '';
          const strong = kind === 'contrast' ? stripHtmlTags(b.strong || '', 400) : '';
          if (kind === 'contrast' && weak && strong) {
            return {
              kind,
              ...(label ? { label } : {}),
              weak,
              strong,
              text: text || `${weak} -> ${strong}`,
            };
          }
          if (!text) return null;
          return label ? { kind, label, text } : { kind, text };
        })
        .filter(Boolean)
        .slice(0, 24)
    : [];

  const quiz = Array.isArray(src.quiz)
    ? src.quiz
        .map((q, idx) => {
          if (!q || typeof q !== 'object') return null;
          const prompt = stripHtmlTags(q.prompt || '', 320);
          const options = Array.isArray(q.options)
            ? q.options.map((o) => stripHtmlTags(o, 180)).filter(Boolean).slice(0, 4)
            : [];
          if (!prompt || options.length < 2) return null;
          const rawIdx = Math.round(Number(q.correctIndex ?? 0));
          const correctIndex = Math.max(0, Math.min(options.length - 1, Number.isFinite(rawIdx) ? rawIdx : 0));
          const explanation = stripHtmlTags(q.explanation || '', 320);
          return {
            id: stripHtmlTags(q.id || `q${idx + 1}`, 32) || `q${idx + 1}`,
            prompt,
            options,
            correctIndex,
            explanation,
          };
        })
        .filter(Boolean)
        .slice(0, 10)
    : [];

  const audioUrl = sanitizeAudioUrl(src.audioUrl || '');
  return audioUrl ? { blocks, quiz, audioUrl } : { blocks, quiz };
}

export function normalizeCoursePayload(raw, nowMs = Date.now()) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Course object is required');
  }
  const courseId = String(raw.courseId || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 60);
  if (!courseId) throw new Error('courseId is required (a-z, 0-9, -, _)');

  const slug =
    String(raw.slug || courseId)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '-')
      .replace(/-+/g, '-')
      .slice(0, 72) || courseId;
  const title = stripHtmlTags(raw.title || '', 120);
  if (!title) throw new Error('Course title is required');

  const accessType = normalizeAccessType(raw.accessType);
  const priceStars =
    accessType === 'standard' || accessType === 'signature'
      ? Math.max(1, Math.min(50000, Math.round(Number(raw.priceStars || 0))))
      : 0;
  const priceCoins =
    accessType === 'coins'
      ? Math.max(50, Math.min(500000, Math.round(Number(raw.priceCoins || 0))))
      : 0;

  const rawLessons = Array.isArray(raw.lessons) ? raw.lessons : [];
  const lessons = rawLessons
    .map((l, i) => {
      if (!l || typeof l !== 'object') return null;
      const sortOrder = Math.max(1, Math.round(Number(l.sortOrder ?? i + 1)));
      const lessonId =
        String(l.lessonId || `${courseId}-l${sortOrder}`)
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_-]/g, '')
          .slice(0, 72) || `${courseId}-l${sortOrder}`;
      const lTitle = stripHtmlTags(l.title || `Lesson ${sortOrder}`, 120);
      const summary = stripHtmlTags(l.summary || '', 220);
      const estMinutes = Math.max(1, Math.min(120, Math.round(Number(l.estMinutes || 5))));
      const isFreePreview =
        accessType === 'free' || Number(l.isFreePreview) === 1 || l.isFreePreview === true ? 1 : 0;
      const videoUrl = sanitizeVideoUrl(l.videoUrl || '');
      const content = sanitizeLessonContent(l.content || { blocks: l.blocks, quiz: l.quiz });
      const rawVocab = Array.isArray(l.vocab) ? l.vocab : [];
      if (rawVocab.length > MAX_LESSON_VOCAB_COUNT) {
        throw new Error(
          `Lesson "${lTitle}" (${lessonId}) has ${rawVocab.length} vocab entries (max ${MAX_LESSON_VOCAB_COUNT}).`
        );
      }
      const contentJson = JSON.stringify(content);
      const contentBytes = utf8ByteLength(contentJson);
      if (contentBytes > MAX_LESSON_CONTENT_BYTES) {
        throw new Error(
          `Lesson "${lTitle}" (${lessonId}) content is ${contentBytes} bytes (max ${MAX_LESSON_CONTENT_BYTES} bytes / 16 KB).`
        );
      }
      const vocab = dedupeVocabEntries(rawVocab);
      return {
        lessonId,
        courseId,
        sortOrder,
        title: lTitle,
        summary,
        estMinutes,
        isFreePreview,
        videoUrl,
        contentJson,
        vocabJson: JSON.stringify(vocab),
        updatedAt: nowMs,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const uniqueVocabSet = new Set();
  for (const l of lessons) {
    try {
      const arr = JSON.parse(l.vocabJson || '[]');
      for (const v of arr) uniqueVocabSet.add(String(v.word || '').toLowerCase());
    } catch {
      // ignore
    }
  }

  const totalEstMinutes =
    lessons.length > 0
      ? lessons.reduce((sum, l) => sum + l.estMinutes, 0)
      : Math.max(5, Math.round(Number(raw.estMinutes || 15)));

  const tags = Array.isArray(raw.tags)
    ? Array.from(new Set(raw.tags.map((t) => stripHtmlTags(t, 28)).filter(Boolean))).slice(0, 8)
    : [];

  return {
    course: {
      courseId,
      slug,
      title,
      subtitle: stripHtmlTags(raw.subtitle || '', 160),
      description: stripHtmlTags(raw.description || '', 800),
      category: normalizeCategory(raw.category),
      level: normalizeLevel(raw.level),
      accessType,
      priceStars,
      priceCoins,
      lessonCount:
        lessons.length > 0 ? lessons.length : Math.max(0, Math.round(Number(raw.lessonCount || 0))),
      vocabCount:
        uniqueVocabSet.size > 0
          ? uniqueVocabSet.size
          : Math.max(0, Math.round(Number(raw.vocabCount || 0))),
      estMinutes: totalEstMinutes,
      tagsJson: JSON.stringify(tags),
      coverTone: normalizeCoverTone(raw.coverTone),
      status: normalizeCourseStatus(raw.status),
      sortOrder: Math.max(1, Math.round(Number(raw.sortOrder ?? 100))),
      updatedAt: nowMs,
      createdAt: Number(raw.createdAt || nowMs),
    },
    lessons,
  };
}

// 3 High-Quality Starter Micro-Courses (Phase 1 — zero emojis, ready for tgcloud & local preview)
export const SEED_COURSES = [
  {
    courseId: 'ielts-task2-blueprint',
    slug: 'ielts-task2-blueprint',
    title: 'IELTS Task 2 Essay Blueprint',
    subtitle: 'Clear 4-paragraph structure for Band 7+ essays',
    description:
      'Build thesis statements, topic sentences, and cohesive conclusions in three focused micro-lessons. Every completed lesson pushes academic collocations straight into your Words FSRS queue.',
    category: 'writing',
    level: 'B2',
    accessType: 'free',
    priceStars: 0,
    priceCoins: 0,
    coverTone: 'emerald',
    tags: ['Writing', 'Task 2', 'Free', 'Structure'],
    status: 'published',
    sortOrder: 10,
    lessons: [
      {
        lessonId: 'ielts-task2-blueprint-l1',
        sortOrder: 1,
        title: 'Thesis & Position Clarity',
        summary: 'Answer every part of the prompt in your final introduction sentence.',
        estMinutes: 5,
        isFreePreview: 1,
        videoUrl: '',
        content: {
          blocks: [
            {
              kind: 'hook',
              label: 'Band Gap Alert',
              text: 'Most essays drop Task Response below 7 in the very first paragraph by repeating the prompt with zero opinion.',
            },
            {
              kind: 'rule',
              label: 'Core Rule',
              text: 'Answer the exact question asked in the final sentence of your introduction and name the two reasons you will develop.',
            },
            {
              kind: 'contrast',
              label: 'Thesis Upgrade',
              weak: 'This essay will discuss both views and give my opinion.',
              strong:
                'Although remote work increases flexibility, hybrid schedules remain more sustainable because they protect mentorship and long-term productivity.',
            },
            {
              kind: 'tip',
              label: 'Quick Check',
              text: 'Before writing Body 1, confirm your thesis names both your stance and the two core reasons.',
            },
          ],
          quiz: [
            {
              id: 'q1',
              prompt: 'What makes a Task 2 thesis statement Band 7+ ready?',
              options: [
                'Promising to give an opinion only in the conclusion',
                'Stating a clear position and previewing core reasons',
                'Copying the prompt wording verbatim with no stance',
              ],
              correctIndex: 1,
              explanation:
                'A clear position stated upfront guides the reader and satisfies Task Response descriptors immediately.',
            },
          ],
        },
        vocab: [
          {
            word: 'sustainable',
            ipa: '/səˈsteɪ.nə.bəl/',
            bandLevel: 'Band 7.0',
            meaningEn: 'Able to continue over time without causing harm or depletion',
            meaningAr: 'مستدام',
            example: 'Hybrid schedules are often more sustainable for growing teams.',
            collocations: ['sustainable growth', 'sustainable model'],
          },
          {
            word: 'mentorship',
            ipa: '/ˈmen.tɔː.ʃɪp/',
            bandLevel: 'Band 7.5',
            meaningEn: 'Guidance provided by an experienced colleague or teacher',
            meaningAr: 'توجيه وإرشاد مهني',
            example: 'Junior staff rely heavily on in-person mentorship during onboarding.',
            collocations: ['peer mentorship', 'informal mentorship'],
          },
          {
            word: 'stance',
            ipa: '/stæns/',
            bandLevel: 'Band 7.0',
            meaningEn: 'A clear opinion or attitude toward a specific issue',
            meaningAr: 'موقف أو رأي واضح',
            example: 'State your stance directly in the opening paragraph.',
            collocations: ['adopt a stance', 'consistent stance'],
          },
        ],
      },
      {
        lessonId: 'ielts-task2-blueprint-l2',
        sortOrder: 2,
        title: 'PEEL Body Paragraphs',
        summary: 'Stop listing ideas and build one deeply developed argument per paragraph.',
        estMinutes: 6,
        isFreePreview: 1,
        videoUrl: '',
        content: {
          blocks: [
            { kind: 'heading', text: 'One Claim, Four Steps' },
            {
              kind: 'paragraph',
              text: 'Strong IELTS paragraphs avoid bullet-point chains. Use Point -> Explain -> Example -> Link so every body paragraph explores a single cause-and-effect line deeply.',
            },
            {
              kind: 'example',
              label: 'Developing an Argument',
              text: 'Point: Public transit reduces urban congestion. Explain: Fewer private cars shorten commute times and lower emissions. Example: Cities that expand rail corridors often record measurable drops in peak-hour delays. Link: Consequently, infrastructure spending yields both economic and environmental gains.',
            },
          ],
          quiz: [
            {
              id: 'q1',
              prompt: 'In PEEL, what follows a topic sentence (Point)?',
              options: [
                'A second unrelated advantage',
                'A direct explanation of why or how the point works',
                'A concluding restatement of the whole essay',
              ],
              correctIndex: 1,
              explanation:
                'Explaining the mechanism turns an undeveloped claim into Band 7+ argument extension.',
            },
          ],
        },
        vocab: [
          {
            word: 'consequently',
            ipa: '/ˈkɒn.sɪ.kwənt.li/',
            bandLevel: 'Band 7.0',
            meaningEn: 'As a direct result of what was just mentioned',
            meaningAr: 'ونتيجةً لذلك',
            example: 'Commute times fell; consequently, worker satisfaction rose.',
            collocations: ['consequently lead to'],
          },
          {
            word: 'congestion',
            ipa: '/kənˈdʒes.tʃən/',
            bandLevel: 'Band 7.0',
            meaningEn: 'Overcrowding that blocks movement, especially traffic',
            meaningAr: 'ازدحام مروري',
            example: 'Targeted rail investment eased peak-hour congestion.',
            collocations: ['traffic congestion', 'severe congestion'],
          },
          {
            word: 'yield',
            ipa: '/jiːld/',
            bandLevel: 'Band 7.5',
            meaningEn: 'To produce or provide a positive result, gain, or effect',
            meaningAr: 'يحقق أو يثمر عن',
            example: 'Early education programs yield substantial long-term returns.',
            collocations: ['yield results', 'yield gains'],
          },
        ],
      },
      {
        lessonId: 'ielts-task2-blueprint-l3',
        sortOrder: 3,
        title: 'Synthesizing the Conclusion',
        summary: 'Close sharply in 2 sentences without introducing new evidence.',
        estMinutes: 4,
        isFreePreview: 1,
        videoUrl: '',
        content: {
          blocks: [
            { kind: 'heading', text: 'Two Crisp Sentences Beat a Repeat' },
            {
              kind: 'paragraph',
              text: 'Do not copy your introduction word-for-word and never introduce fresh statistics at the end. Paraphrase your thesis once, then summarize the decisive trade-off.',
            },
            {
              kind: 'tip',
              label: 'Time Discipline',
              text: 'Leave at least 3 minutes for proofing subject-verb agreement, articles, and singular/plural endings.',
            },
          ],
          quiz: [
            {
              id: 'q1',
              prompt: 'Which element should NEVER appear in an IELTS Task 2 conclusion?',
              options: [
                'A paraphrased restatement of your position',
                'A brand-new argument with fresh evidence',
                'A brief synthesis of your two main reasons',
              ],
              correctIndex: 1,
              explanation:
                'New arguments belong in body paragraphs where you have room to explain and support them.',
            },
          ],
        },
        vocab: [
          {
            word: 'synthesis',
            ipa: '/ˈsɪn.θə.sɪs/',
            bandLevel: 'Band 8.0',
            meaningEn: 'Combining separate ideas into a coherent whole',
            meaningAr: 'دمج وتكامل الأفكار',
            example: 'The final paragraph offers a tight synthesis of both arguments.',
            collocations: ['brief synthesis', 'coherent synthesis'],
          },
          {
            word: 'decisive',
            ipa: '/dɪˈsaɪ.sɪv/',
            bandLevel: 'Band 7.5',
            meaningEn: 'Conclusive and determining the final outcome',
            meaningAr: 'حاسم',
            example: 'Long-term affordability proved the decisive factor.',
            collocations: ['decisive factor', 'decisive role'],
          },
          {
            word: 'trade-off',
            ipa: '/ˈtreɪd.ɒf/',
            bandLevel: 'Band 7.5',
            meaningEn: 'A balance achieved between two competing advantages',
            meaningAr: 'موازنة بين خيارين متنافسين',
            example: 'Every policy involves a trade-off between cost and speed.',
            collocations: ['clear trade-off', 'necessary trade-off'],
          },
        ],
      },
    ],
  },
  {
    courseId: 'speaking-fluency-pack',
    slug: 'speaking-fluency-pack',
    title: 'Speaking Part 2 Fluency Pack',
    subtitle: 'Natural signposts & idiomatic phrases to fill 2 minutes smoothly',
    description:
      'A focused Coins vocabulary pack with 12 natural Band 7.5+ speaking expressions, pause-fillers, and story openers. Unlocks permanently with Coins (not included in PRO) and syncs every phrase to Words FSRS.',
    category: 'speaking',
    level: 'B2',
    accessType: 'coins',
    priceStars: 0,
    priceCoins: 350,
    coverTone: 'amber',
    tags: ['Speaking', 'Part 2', 'Vocab Pack', 'Coins'],
    status: 'published',
    sortOrder: 20,
    lessons: [
      {
        lessonId: 'speaking-fluency-pack-l1',
        sortOrder: 1,
        title: 'Story Openers That Buy Thinking Time',
        summary: 'Start Part 2 naturally without robotic memorized lines.',
        estMinutes: 4,
        isFreePreview: 1,
        videoUrl: '',
        content: {
          blocks: [
            {
              kind: 'hook',
              label: 'Avoid Scripted Openers',
              text: 'Examiners instantly spot memorized lines like "Today I would like to talk about".',
            },
            {
              kind: 'rule',
              label: 'Natural Anchor Strategy',
              text: 'Start with a natural framing phrase that sets context and earns one extra second of thinking time.',
            },
            {
              kind: 'contrast',
              label: 'Part 2 Opening',
              weak: 'Today I would like to talk about a good trip I had last year.',
              strong:
                'One memory that immediately springs to mind is a quiet coastal trip that became a real turning point.',
            },
            {
              kind: 'speaking_prompt',
              label: '60-Second Drill',
              text: 'Describe a turning point in your studies or career using at least two openers from this lesson.',
            },
          ],
          quiz: [
            {
              id: 'q1',
              prompt: 'Why is "One memory that springs to mind is..." better than a scripted opener?',
              options: [
                'It uses natural collocation and avoids robotic pacing',
                'It lets you skip answering the cue card prompts',
                'It counts as grammar complexity even without details',
              ],
              correctIndex: 0,
              explanation:
                'Natural phrasing boosts Lexical Resource and Fluency without triggering memorized-speech penalties.',
            },
          ],
        },
        vocab: [
          {
            word: 'spring to mind',
            ipa: '/sprɪŋ tə maɪnd/',
            bandLevel: 'Band 7.5',
            meaningEn: 'To occur to you immediately when thinking of a topic',
            meaningAr: 'يتبادر إلى الذهن فوراً',
            example: 'A quiet seaside cafe immediately springs to mind.',
            collocations: ['immediately springs to mind'],
          },
          {
            word: 'turning point',
            ipa: '/ˈtɜː.nɪŋ pɔɪnt/',
            bandLevel: 'Band 7.0',
            meaningEn: 'A moment when a decisive positive or lasting change begins',
            meaningAr: 'نقطة تحوّل',
            example: 'Moving abroad became a real turning point for my confidence.',
            collocations: ['major turning point', 'career turning point'],
          },
          {
            word: 'put into context',
            ipa: '/pʊt ˈɪn.tu ˈkɒn.tekst/',
            bandLevel: 'Band 7.5',
            meaningEn: 'To provide background information so listeners understand clearly',
            meaningAr: 'يضع الأمر في سياقه',
            example: 'To put this into context, I had never spoken English outside class.',
            collocations: ['put things into context'],
          },
          {
            word: 'vivid',
            ipa: '/ˈvɪv.ɪd/',
            bandLevel: 'Band 7.0',
            meaningEn: 'Producing very clear, detailed mental images',
            meaningAr: 'حيّ وواضح في الذاكرة',
            example: 'I still have a vivid memory of that morning.',
            collocations: ['vivid memory', 'vivid description'],
          },
        ],
      },
      {
        lessonId: 'speaking-fluency-pack-l2',
        sortOrder: 2,
        title: 'Keeping Momentum Without "Uhm"',
        summary: 'Bridge sub-points cleanly with reflective speaking transitions.',
        estMinutes: 5,
        isFreePreview: 0,
        videoUrl: '',
        content: {
          blocks: [
            { kind: 'heading', text: 'Smooth Mid-Story Bridges' },
            {
              kind: 'paragraph',
              text: 'When you finish describing what happened, shift immediately to how you felt and what stood out using natural discourse markers.',
            },
            {
              kind: 'example',
              label: 'Momentum Builders',
              text: 'Use "What struck me most was...", "Looking back, I realize...", and "That really drove home the importance of..." to glide past the 90-second mark.',
            },
          ],
          quiz: [
            {
              id: 'q1',
              prompt: 'Which phrase naturally transitions from an event to your personal reflection?',
              options: [
                'Looking back, I realize...',
                'Firstly, in conclusion...',
                'Moreover, the table shows...',
              ],
              correctIndex: 0,
              explanation:
                '"Looking back, I realize..." fits spoken storytelling and unlocks complex past-to-present grammar.',
            },
          ],
        },
        vocab: [
          {
            word: 'momentum',
            ipa: '/məˈmen.təm/',
            bandLevel: 'Band 7.5',
            meaningEn: 'Continuous forward energy or flow in speech or progress',
            meaningAr: 'زخم واستمرارية',
            example: 'Short signposts help you keep momentum past one minute.',
            collocations: ['keep momentum', 'build momentum'],
          },
          {
            word: 'stand out',
            ipa: '/stænd aʊt/',
            bandLevel: 'Band 7.0',
            meaningEn: 'To be noticeably better or more memorable than others',
            meaningAr: 'يبرز ويتميّز',
            example: 'What stood out most was her calm voice under pressure.',
            collocations: ['stand out clearly'],
          },
          {
            word: 'drive home',
            ipa: '/draɪv həʊm/',
            bandLevel: 'Band 8.0',
            meaningEn: 'To make an idea completely clear and unforgettable',
            meaningAr: 'يرسّخ الفكرة بوضوح',
            example: 'That mistake drove home the value of planning ahead.',
            collocations: ['drive home the message'],
          },
          {
            word: 'in hindsight',
            ipa: '/ɪn ˈhaɪnd.saɪt/',
            bandLevel: 'Band 8.0',
            meaningEn: 'Understanding a past event more clearly after it has happened',
            meaningAr: 'عند النظر إلى الوراء',
            example: 'In hindsight, asking for feedback earlier saved weeks.',
            collocations: ['with hindsight', 'in hindsight'],
          },
        ],
      },
      {
        lessonId: 'speaking-fluency-pack-l3',
        sortOrder: 3,
        title: 'Landing a Memorable Takeaway',
        summary: 'Finish strong when the examiner gives you the final 15 seconds.',
        estMinutes: 4,
        isFreePreview: 0,
        videoUrl: '',
        content: {
          blocks: [
            { kind: 'heading', text: 'Close With Impact, Not "That Is All"' },
            {
              kind: 'paragraph',
              text: 'Avoid abruptly trailing off. Wrap up by naming a lasting lesson or explaining how the experience still shapes your habits today.',
            },
          ],
          quiz: [
            {
              id: 'q1',
              prompt: 'What is the cleanest way to finish a Part 2 answer?',
              options: [
                'Stop talking abruptly after listing facts',
                'Link the story to a lasting lesson or present habit',
                'Repeat the opening sentence verbatim',
              ],
              correctIndex: 1,
              explanation:
                'Linking past events to present impact gives your speech narrative closure and richer tense range.',
            },
          ],
        },
        vocab: [
          {
            word: 'lasting impression',
            ipa: '/ˈlɑː.stɪŋ ɪmˈpreʃ.ən/',
            bandLevel: 'Band 7.5',
            meaningEn: 'A strong memory or effect that stays with you for years',
            meaningAr: 'انطباع دائم',
            example: 'The mentor left a lasting impression on our entire cohort.',
            collocations: ['leave a lasting impression'],
          },
          {
            word: 'takeaway',
            ipa: '/ˈteɪk.ə.weɪ/',
            bandLevel: 'Band 7.5',
            meaningEn: 'The key lesson or message gained from an experience',
            meaningAr: 'الخلاصة أو الدرس المستفاد',
            example: 'My biggest takeaway was that steady habits beat cramming.',
            collocations: ['key takeaway', 'main takeaway'],
          },
          {
            word: 'perspective',
            ipa: '/pəˈspek.tɪv/',
            bandLevel: 'Band 7.5',
            meaningEn: 'A particular way of viewing or evaluating an experience',
            meaningAr: 'منظور أو زاوية رؤية',
            example: 'Volunteering gave me a completely new perspective on teamwork.',
            collocations: ['broaden perspective', 'fresh perspective'],
          },
          {
            word: 'reshape',
            ipa: '/ˌriːˈʃeɪp/',
            bandLevel: 'Band 7.5',
            meaningEn: 'To change the form, direction, or priorities of something',
            meaningAr: 'يعيد تشكيل',
            example: 'That summer reshaped how I prepare for oral exams.',
            collocations: ['reshape habits', 'reshape priorities'],
          },
        ],
      },
    ],
  },
  {
    courseId: 'ielts-listening-traps-pro',
    slug: 'ielts-listening-traps-pro',
    title: 'Listening Traps: Band 6 to 7.5',
    subtitle: 'Spot self-corrections, paraphrase swaps, and number decoys fast',
    description:
      'Master the four distractors responsible for most dropped marks in IELTS Listening Sections 1 to 4. Lesson 1 is free to try; unlock all lessons with Telegram Stars or free with active PRO 30d.',
    category: 'ielts',
    level: 'B2',
    accessType: 'standard',
    priceStars: 149,
    priceCoins: 0,
    coverTone: 'sky',
    tags: ['IELTS', 'Listening', 'PRO', 'Traps'],
    status: 'published',
    sortOrder: 30,
    lessons: [
      {
        lessonId: 'ielts-listening-traps-pro-l1',
        sortOrder: 1,
        title: 'Self-Correction Signals (Free Preview)',
        summary: 'Catch mid-sentence reversals before locking in a decoy date or price.',
        estMinutes: 5,
        isFreePreview: 1,
        videoUrl: '',
        content: {
          blocks: [
            {
              kind: 'hook',
              label: 'Section 1 Decoy Warning',
              text: 'Never lock in the very first price, date, or postcode spoken in Section 1.',
            },
            {
              kind: 'rule',
              label: 'Track Pivot Words',
              text: 'Listen specifically for "actually", "wait no", "sorry I meant", and "that changed to" before finalizing your blank.',
            },
            {
              kind: 'contrast',
              label: 'Audio Trap Check',
              weak: 'Writing 45 pounds the second you hear the number.',
              strong: 'Waiting through the pivot ("wait, that was the winter rate") and recording 52 pounds.',
            },
          ],
          quiz: [
            {
              id: 'q1',
              prompt:
                'When you hear "45 pounds, wait sorry, 52 pounds this term", what should you write?',
              options: ['45', '52', '45/52'],
              correctIndex: 1,
              explanation:
                'Pivot phrases like "wait sorry" cancel the first decoy value and replace it with the true answer.',
            },
          ],
        },
        vocab: [
          {
            word: 'pivot',
            ipa: '/ˈpɪv.ət/',
            bandLevel: 'Band 7.5',
            meaningEn: 'To turn or shift suddenly from one point or value to another',
            meaningAr: 'يتحوّل فجأة إلى اتجاه آخر',
            example: 'Listen closely for the moment the speaker pivots to a correction.',
            collocations: ['pivot cue', 'quick pivot'],
          },
          {
            word: 'decoy',
            ipa: '/ˈdiː.kɔɪ/',
            bandLevel: 'Band 7.5',
            meaningEn: 'A misleading option designed to distract listeners from the true answer',
            meaningAr: 'مشتّت أو طعم خادع',
            example: 'Exam designers plant an early decoy before revealing the fee.',
            collocations: ['decoy value', 'obvious decoy'],
          },
          {
            word: 'amend',
            ipa: '/əˈmend/',
            bandLevel: 'Band 7.5',
            meaningEn: 'To change or update a detail, booking, or statement slightly',
            meaningAr: 'يعدّل أو يصحّح',
            example: 'She called reception to amend the arrival date.',
            collocations: ['amend a booking', 'amend details'],
          },
        ],
      },
      {
        lessonId: 'ielts-listening-traps-pro-l2',
        sortOrder: 2,
        title: 'Paraphrase Bridges in Section 3',
        summary: 'Map question wording to natural academic synonyms on the fly.',
        estMinutes: 6,
        isFreePreview: 0,
        videoUrl: '',
        content: {
          blocks: [
            { kind: 'heading', text: 'Expect Synonyms, Not Exact Echoes' },
            {
              kind: 'paragraph',
              text: 'Section 3 rarely repeats the printed MCQ phrase word for word. During the 30-second preview window, underline verbs and qualifiers and predict one simple synonym for each.',
            },
            {
              kind: 'example',
              label: 'Bridge Mapping',
              text: '"reduce waste" -> "cut down on excess"\n"unreliable data" -> "flawed survey results"\n"delayed launch" -> "pushed back the release"',
            },
          ],
          quiz: [
            {
              id: 'q1',
              prompt: 'Which audio phrase matches the printed option "funding constraints"?',
              options: ['abundant grants', 'tight budget limits', 'flexible scheduling'],
              correctIndex: 1,
              explanation: '"Tight budget limits" directly paraphrases "funding constraints".',
            },
          ],
        },
        vocab: [
          {
            word: 'constraint',
            ipa: '/kənˈstreɪnt/',
            bandLevel: 'Band 7.5',
            meaningEn: 'A limitation or restriction affecting a plan or budget',
            meaningAr: 'قيد أو محدودية',
            example: 'Time constraints forced the team to narrow the survey.',
            collocations: ['budget constraint', 'time constraint'],
          },
          {
            word: 'flawed',
            ipa: '/flɔːd/',
            bandLevel: 'Band 7.5',
            meaningEn: 'Containing a serious mistake or weakness',
            meaningAr: 'معيب أو غير دقيق',
            example: 'The original methodology was flawed due to small sample size.',
            collocations: ['flawed assumption', 'flawed data'],
          },
          {
            word: 'push back',
            ipa: '/pʊʃ bæk/',
            bandLevel: 'Band 7.0',
            meaningEn: 'To delay or move a scheduled date further into the future',
            meaningAr: 'يؤجّل موعداً',
            example: 'They pushed back the presentation until Friday.',
            collocations: ['push back a deadline'],
          },
        ],
      },
      {
        lessonId: 'ielts-listening-traps-pro-l3',
        sortOrder: 3,
        title: 'Qualifier & Exclusion Filters',
        summary: 'Eliminate "all", "only", "except", and negative-prefix traps.',
        estMinutes: 5,
        isFreePreview: 0,
        videoUrl: '',
        content: {
          blocks: [
            { kind: 'heading', text: 'Tiny Words Flip the Meaning' },
            {
              kind: 'paragraph',
              text: 'Qualifiers like "barely", "rarely", "hardly", and "except" invert truth values. Two speakers may discuss three features and casually reject two before endorsing the last one.',
            },
          ],
          quiz: [
            {
              id: 'q1',
              prompt: 'If a speaker says "Everyone is eligible except part-time fellows", who is excluded?',
              options: ['Full-time students', 'Part-time fellows', 'All applicants'],
              correctIndex: 1,
              explanation: '"Except" signals exclusion—track the noun immediately following it.',
            },
          ],
        },
        vocab: [
          {
            word: 'eligible',
            ipa: '/ˈel.ɪ.dʒə.bəl/',
            bandLevel: 'Band 7.0',
            meaningEn: 'Meeting the rules or conditions required to qualify',
            meaningAr: 'مؤهّل أو مستحق',
            example: 'Only second-year learners are eligible for the workshop.',
            collocations: ['eligible candidate', 'fully eligible'],
          },
          {
            word: 'exclusion',
            ipa: '/ɪkˈskluː.ʒən/',
            bandLevel: 'Band 7.5',
            meaningEn: 'The act of leaving someone or something out of a group',
            meaningAr: 'استبعاد أو استثناء',
            example: 'Note any exclusion clause mentioned near the end.',
            collocations: ['with the exclusion of'],
          },
          {
            word: 'endorse',
            ipa: '/ɪnˈdɔːs/',
            bandLevel: 'Band 8.0',
            meaningEn: 'To formally support or agree with a proposal or option',
            meaningAr: 'يؤيّد أو يعتمد',
            example: 'Both tutors eventually endorsed the field-study proposal.',
            collocations: ['strongly endorse'],
          },
        ],
      },
      {
        lessonId: 'ielts-listening-traps-pro-l4',
        sortOrder: 4,
        title: 'Section 4 Signpost Tracking',
        summary: 'Stay locked onto academic lectures even when one answer slips past.',
        estMinutes: 5,
        isFreePreview: 0,
        videoUrl: '',
        content: {
          blocks: [
            { kind: 'heading', text: 'Recover Instantly Without Losing Two Marks' },
            {
              kind: 'paragraph',
              text: 'Section 4 never pauses mid-lecture. Anchor your eyes to the next bullet heading so you hear lecture signposts like "Turning next to...", "Another drawback...", and "To sum up...".',
            },
          ],
          quiz: [
            {
              id: 'q1',
              prompt: 'If you miss question 34 in Section 4, what is the smartest next move?',
              options: [
                'Keep replaying 34 in your head until the pause',
                'Jump immediately to the signpost keywords for 35',
                'Leave the rest of Section 4 blank',
              ],
              correctIndex: 1,
              explanation:
                'Resetting to question 35 stops a single missed blank from cascading into multiple errors.',
            },
          ],
        },
        vocab: [
          {
            word: 'drawback',
            ipa: '/ˈdrɔː.bæk/',
            bandLevel: 'Band 7.0',
            meaningEn: 'A disadvantage or negative feature of an idea or system',
            meaningAr: 'عيب أو نقطة ضعف',
            example: 'High installation cost remains the main drawback.',
            collocations: ['major drawback', 'potential drawback'],
          },
          {
            word: 'cascade',
            ipa: '/kæˈskeɪd/',
            bandLevel: 'Band 8.0',
            meaningEn: 'To trigger a chain of similar follow-on events or errors',
            meaningAr: 'يتتابع على شكل سلسلة',
            example: 'One missed cue should never cascade into three lost answers.',
            collocations: ['cascade effect'],
          },
          {
            word: 'signpost',
            ipa: '/ˈsaɪn.pəʊst/',
            bandLevel: 'Band 7.5',
            meaningEn: 'A transition word or phrase marking the next section of a lecture',
            meaningAr: 'عبارة دلالية لترتيب الأفكار',
            example: 'Lecturers rely on clear signposts to guide note-taking.',
            collocations: ['verbal signpost'],
          },
        ],
      },
    ],
  },
  {
    courseId: 'ielts-band8-masterclass',
    slug: 'ielts-band8-masterclass',
    title: 'Band 8 Academic Masterclass',
    subtitle: 'High-precision cohesion, nuance & Part 3 reasoning (Signature)',
    description:
      'Our flagship Signature micro-course covering hedging, nominalization, and Band 8 Part 3 argumentation. Lesson 1 is free to preview; active PRO 30d members receive an automatic 40% discount (server-calculated).',
    category: 'ielts',
    level: 'C1',
    accessType: 'signature',
    priceStars: 399,
    priceCoins: 0,
    coverTone: 'indigo',
    tags: ['IELTS', 'C1', 'Signature', 'Band 8', 'Writing', 'Speaking'],
    status: 'published',
    sortOrder: 40,
    lessons: [
      {
        lessonId: 'ielts-band8-masterclass-l1',
        sortOrder: 1,
        title: 'Academic Hedging & Nuance (Free Preview)',
        summary: 'Replace absolute claims with defensible C1 academic precision.',
        estMinutes: 6,
        isFreePreview: 1,
        videoUrl: '',
        content: {
          blocks: [
            {
              kind: 'hook',
              label: 'Why Band 6 Essays Sound Overconfident',
              text: 'Sweeping claims like "always", "proves", and "everyone agrees" weaken your argument in both Writing and Speaking Part 3.',
            },
            {
              kind: 'rule',
              label: 'The Hedging Formula',
              text: 'Pair modal caution ("tend to", "may") or qualifiers ("largely", "to a considerable extent") with concrete evidence.',
            },
            {
              kind: 'contrast',
              label: 'Claim Precision',
              weak: 'Online learning always destroys student motivation everywhere.',
              strong:
                'Unstructured online courses tend to erode motivation among learners who lack consistent peer accountability.',
            },
            {
              kind: 'speaking_prompt',
              label: 'Part 3 Challenge',
              text: 'In 45 seconds, explain whether technology improves education using at least two hedging phrases.',
            },
          ],
          quiz: [
            {
              id: 'q1',
              prompt: 'Which revision demonstrates Band 8 academic hedging?',
              options: [
                'Remote work completely ruins company culture.',
                'Remote work can weaken informal mentorship unless teams schedule intentional touchpoints.',
                'Nobody likes working from home for long.',
              ],
              correctIndex: 1,
              explanation: '"Can weaken ... unless" expresses nuanced cause-and-condition reasoning rather than absolutism.',
            },
          ],
        },
        vocab: [
          {
            word: 'erode',
            ipa: '/ɪˈrəʊd/',
            bandLevel: 'Band 8.0',
            meaningEn: 'To gradually weaken or reduce confidence, trust, or quality',
            meaningAr: 'يُضعف تدريجياً',
            example: 'Chronic ambiguity can erode learner confidence.',
            collocations: ['erode trust', 'erode motivation'],
          },
          {
            word: 'accountability',
            ipa: '/əˌkaʊn.təˈbɪl.ə.ti/',
            bandLevel: 'Band 8.0',
            meaningEn: 'Responsibility for outcomes and following through on commitments',
            meaningAr: 'المساءلة والالتزام بالنتائج',
            example: 'Small study cohorts raise weekly accountability.',
            collocations: ['peer accountability', 'clear accountability'],
          },
          {
            word: 'nuanced',
            ipa: '/ˈnjuː.ɑːnst/',
            bandLevel: 'Band 8.5',
            meaningEn: 'Showing subtle distinctions rather than simplistic extremes',
            meaningAr: 'دقيق ومتوازن',
            example: 'Examiners reward nuanced positions supported by mechanisms.',
            collocations: ['nuanced view', 'nuanced analysis'],
          },
        ],
      },
      {
        lessonId: 'ielts-band8-masterclass-l2',
        sortOrder: 2,
        title: 'Nominalization for Dense Clarity',
        summary: 'Convert wordy clauses into sleek academic noun phrases.',
        estMinutes: 6,
        isFreePreview: 0,
        videoUrl: '',
        content: {
          blocks: [
            {
              kind: 'rule',
              label: 'Clause -> Noun Phrase',
              text: 'Turning key verbs into nouns lets you link cause and consequence in one crisp Band 8 sentence instead of chaining "because... so...".',
            },
            {
              kind: 'contrast',
              label: 'Style Upgrade',
              weak: 'Because the population grew fast, cities got too crowded.',
              strong: 'Rapid population growth intensified urban strain across major transit corridors.',
            },
          ],
          quiz: [
            {
              id: 'q1',
              prompt: 'Which sentence uses effective academic nominalization?',
              options: [
                'People adopted solar fast, so bills went down.',
                'Widespread solar adoption reduced long-term municipal energy costs.',
                'When people used solar, money was saved.',
              ],
              correctIndex: 1,
              explanation: '"Widespread solar adoption" packs the entire action into one formal subject phrase.',
            },
          ],
        },
        vocab: [
          {
            word: 'adoption',
            ipa: '/əˈdɒp.ʃən/',
            bandLevel: 'Band 7.5',
            meaningEn: 'The act of starting to use a new method, policy, or technology',
            meaningAr: 'تبنّي أو اعتماد',
            example: 'Early adoption of renewable grids lowered emissions.',
            collocations: ['widespread adoption', 'rapid adoption'],
          },
          {
            word: 'municipal',
            ipa: '/mjuːˈnɪs.ɪ.pəl/',
            bandLevel: 'Band 8.0',
            meaningEn: 'Relating to a city or local town government',
            meaningAr: 'بلدي أو خاص بإدارة المدينة',
            example: 'Municipal budgets rarely absorb abrupt infrastructure spikes.',
            collocations: ['municipal budget', 'municipal services'],
          },
        ],
      },
      {
        lessonId: 'ielts-band8-masterclass-l3',
        sortOrder: 3,
        title: 'Counter-Argument & Concession',
        summary: 'Acknowledge the opposing side in one sentence before dismantling it.',
        estMinutes: 5,
        isFreePreview: 0,
        videoUrl: '',
        content: {
          blocks: [
            {
              kind: 'rule',
              label: 'Concede -> Rebut',
              text: 'Strong arguments never ignore critics. Grant the narrow truth inside the opposing view, then show why your thesis outweighs it.',
            },
            {
              kind: 'example',
              label: 'Model Pattern',
              text: 'While critics rightly highlight upfront tuition costs, targeted scholarships offset that barrier and generate substantial civic returns.',
            },
          ],
          quiz: [
            {
              id: 'q1',
              prompt: 'Why does a short concession boost Band 8 Task Response?',
              options: [
                'It proves you changed your mind mid-essay',
                'It demonstrates critical balance without weakening your main stance',
                'It lets you skip writing a conclusion',
              ],
              correctIndex: 1,
              explanation: 'A controlled concession shows intellectual depth while keeping your thesis decisive.',
            },
          ],
        },
        vocab: [
          {
            word: 'offset',
            ipa: '/ˈɒf.set/',
            bandLevel: 'Band 8.0',
            meaningEn: 'To balance or counteract a cost, loss, or negative effect',
            meaningAr: 'يعوّض أو يوازن',
            example: 'Long-term savings offset the initial installation fee.',
            collocations: ['offset costs', 'offset emissions'],
          },
          {
            word: 'civic',
            ipa: '/ˈsɪv.ɪk/',
            bandLevel: 'Band 8.0',
            meaningEn: 'Relating to citizens and public life within a community',
            meaningAr: 'مدني أو مجتمعي',
            example: 'Higher literacy fosters stronger civic participation.',
            collocations: ['civic engagement', 'civic returns'],
          },
        ],
      },
    ],
  },
];
