// Bidirectional Telegram Bot <-> Courses Hub Engine (v43.2)
// - /courses reads courses:catalog_json snapshot from KV directly (0 SQL JOINs) & edits in place
// - /quiz sends 1 interactive MCQ using compact numeric callback_data (cq:<numId>:<l>:<q>:<o> <= 64 bytes)
// - sendCourseNudges targets only incomplete courses idle 48h+, <=2/week, Mute in KV, 403 auto-suppression
import { api, db, kv } from 'sdk';
import { and, eq, sql } from 'sdk/db';
import {
  COURSE_NUDGE_BATCH_SIZE,
  COURSE_QUIZ_XP,
  buildCourseFilterCallback,
  buildCourseQuizCallback,
  canAccessCourseLesson,
  evaluateNudgeEligibility,
  filterCoursesSnapshot,
  formatCourseStartParam,
  isAdminUser,
  isMessageNotModifiedError,
  parseCourseQuizCallback,
  parseSubmissionModerationCallback,
} from './courseEngine.js';
import {
  KV_BOT_UNREACHABLE_KEY,
  KV_NUDGE_LOG_KEY,
  KV_NUDGE_PREFS_KEY,
  kvGetObj,
  recordCourseNudgeSent,
  resolveCourseAdminTgId,
  safeSendCourseBotMessage,
  setCourseNudgeMuted,
} from './courseNotify.js';
import { buildWebAppUrl, escapeHtml } from './botUx.js';
import {
  courseEnrollments,
  courseLessons,
  courseProgress,
  courseSubmissions,
  courses,
  economyLedger,
  ticketWallets,
  users,
} from '../schema.js';

const KV_CATALOG_JSON_KEY = 'courses:catalog_json';

function safeJson(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

async function readKvCatalogItems() {
  try {
    const snap = await kv.get(KV_CATALOG_JSON_KEY);
    if (snap && typeof snap === 'object' && Array.isArray(snap.items)) {
      return snap.items;
    }
  } catch {
    // fallback below
  }
  return [];
}

function buildFilterKeyboard(activeFilter = 'all') {
  const filters = [
    { key: 'all', label: 'All' },
    { key: 'free', label: 'Free' },
    { key: 'coins', label: 'Coins' },
    { key: 'pro', label: 'PRO' },
  ];
  return filters.map((f) => ({
    text: activeFilter === f.key ? `[${f.label}]` : f.label,
    callback_data: buildCourseFilterCallback(f.key),
  }));
}

export async function renderCoursesCatalogCard(filterKey = 'all') {
  const cleanFilter = ['all', 'free', 'coins', 'pro'].includes(String(filterKey || '').toLowerCase())
    ? String(filterKey).toLowerCase()
    : 'all';
  const allItems = await readKvCatalogItems();
  const items = filterCoursesSnapshot(allItems, cleanFilter);

  const header = `<b>Academic Micro-Courses</b> · Filter: <b>${escapeHtml(cleanFilter.toUpperCase())}</b>`;
  if (items.length === 0) {
    return {
      text: `${header}\n\nNo published courses match this filter yet.`,
      reply_markup: {
        inline_keyboard: [
          buildFilterKeyboard(cleanFilter),
          [{ text: 'Open Courses in App', web_app: { url: buildWebAppUrl('c_ielts-task2-blueprint') } }],
        ],
      },
    };
  }

  const lines = [header, ''];
  const courseButtons = [];
  for (const item of items.slice(0, 6)) {
    const priceLabel =
      item.accessType === 'free'
        ? 'Free'
        : item.accessType === 'coins'
        ? `${Number(item.priceCoins || 0)} Coins`
        : item.accessType === 'signature'
        ? `${Number(item.priceStars || 0)} Stars (PRO -40%)`
        : `${Number(item.priceStars || 0)} Stars (PRO Free)`;
    lines.push(
      `• <b>${escapeHtml(item.title)}</b> (${escapeHtml(item.level)}) — ${escapeHtml(priceLabel)}`
    );
    courseButtons.push([
      {
        text: `Open: ${String(item.title).slice(0, 28)}`,
        web_app: { url: buildWebAppUrl(formatCourseStartParam(item.slug)) },
      },
    ]);
  }

  lines.push('', 'Every completed lesson syncs its vocabulary straight to Words FSRS.');

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        buildFilterKeyboard(cleanFilter),
        ...courseButtons,
        [{ text: 'Quick Course Quiz', callback_data: 'cq:start' }],
      ],
    },
  };
}

export async function handleCoursesCommand(chatId) {
  const card = await renderCoursesCatalogCard('all');
  await api.sendMessage({
    chat_id: chatId,
    text: card.text,
    parse_mode: 'HTML',
    reply_markup: card.reply_markup,
  });
}

export async function handleCoursesFilterCallback(callbackQuery, filterKey) {
  const chatId = callbackQuery.message?.chat?.id ?? callbackQuery.from.id;
  const messageId = callbackQuery.message?.message_id ?? 0;
  const card = await renderCoursesCatalogCard(filterKey);

  try {
    await api.answerCallbackQuery({ callback_query_id: callbackQuery.id });
  } catch {
    // ignore expired callback
  }

  if (!messageId) {
    await api.sendMessage({ chat_id: chatId, text: card.text, parse_mode: 'HTML', reply_markup: card.reply_markup });
    return;
  }

  try {
    await api.editMessageText({
      chat_id: chatId,
      message_id: messageId,
      text: card.text,
      parse_mode: 'HTML',
      reply_markup: card.reply_markup,
    });
  } catch (err) {
    if (!isMessageNotModifiedError(err)) {
      // Quietly ignore uneditable message errors
    }
  }
}

async function resolveUserActivePro(userId, nowMs = Date.now()) {
  const w = await db
    .select()
    .from(ticketWallets)
    .where(eq(ticketWallets.userId, Number(userId)))
    .get()
    .catch(() => null);
  return Number(w?.proExpiresAt || 0) > nowMs;
}

export async function sendCourseMicroQuiz(chatId, userId, nowMs = Date.now()) {
  const uid = Number(userId);
  const [snapItems, enrollRows, isPro] = await Promise.all([
    readKvCatalogItems(),
    db
      .select()
      .from(courseEnrollments)
      .where(and(eq(courseEnrollments.userId, uid), eq(courseEnrollments.status, 'active')))
      .all()
      .catch(() => []),
    resolveUserActivePro(uid, nowMs),
  ]);

  const enrolledSet = new Set((enrollRows || []).map((e) => e.courseId));
  const candidateMeta =
    snapItems.find((i) => enrolledSet.has(i.courseId)) ||
    snapItems.find((i) => i.accessType === 'free') ||
    snapItems[0];

  if (!candidateMeta) {
    await api.sendMessage({
      chat_id: chatId,
      text: 'No courses available for a quiz yet. Open /courses to browse.',
    });
    return;
  }

  const courseRow = await db
    .select()
    .from(courses)
    .where(eq(courses.courseId, candidateMeta.courseId))
    .get();
  if (!courseRow) {
    await api.sendMessage({ chat_id: chatId, text: 'Could not load quiz right now. Try /courses.' });
    return;
  }

  const lessonRows = await db
    .select()
    .from(courseLessons)
    .where(eq(courseLessons.courseId, courseRow.courseId))
    .all();
  const hasActiveEnrollment = enrolledSet.has(courseRow.courseId);
  const sortedLessons = (lessonRows || []).sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder));

  let chosenLesson = null;
  let chosenQuiz = null;
  let qIdx = 0;

  for (const l of sortedLessons) {
    if (!canAccessCourseLesson({ course: courseRow, lesson: l, hasActiveEnrollment, isPro })) {
      continue;
    }
    const content = safeJson(l.contentJson, { quiz: [] });
    if (Array.isArray(content.quiz) && content.quiz.length > 0) {
      chosenLesson = l;
      qIdx = Math.floor(Math.random() * content.quiz.length);
      chosenQuiz = content.quiz[qIdx];
      break;
    }
  }

  if (!chosenLesson || !chosenQuiz) {
    await api.sendMessage({
      chat_id: chatId,
      text: 'Open a course in the Mini App to unlock quiz questions.',
      reply_markup: {
        inline_keyboard: [
          [{ text: 'Open Courses', web_app: { url: buildWebAppUrl(formatCourseStartParam(courseRow.slug)) } }],
        ],
      },
    });
    return;
  }

  const numId = Number(candidateMeta.numId || 1);
  const optionButtons = chosenQuiz.options.map((opt, optIdx) => [
    {
      text: String(opt).slice(0, 56),
      callback_data: buildCourseQuizCallback(numId, chosenLesson.sortOrder, qIdx, optIdx),
    },
  ]);

  await api.sendMessage({
    chat_id: chatId,
    text: [
      `<b>Course Quiz</b> · ${escapeHtml(courseRow.title)} (L${chosenLesson.sortOrder})`,
      '',
      escapeHtml(chosenQuiz.prompt),
    ].join('\n'),
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: optionButtons },
  });
}

export async function handleCourseQuizAnswerCallback(callbackQuery) {
  const data = String(callbackQuery.data || '');
  const chatId = callbackQuery.message?.chat?.id ?? callbackQuery.from.id;
  const messageId = callbackQuery.message?.message_id ?? 0;
  const userId = Number(callbackQuery.from.id);
  const nowMs = Date.now();

  if (data === 'cq:start') {
    try {
      await api.answerCallbackQuery({ callback_query_id: callbackQuery.id, text: 'Loading quiz...' });
    } catch {
      // ignore
    }
    await sendCourseMicroQuiz(chatId, userId, nowMs);
    return;
  }

  const parsed = parseCourseQuizCallback(data);
  if (!parsed) {
    try {
      await api.answerCallbackQuery({ callback_query_id: callbackQuery.id, text: 'Quiz expired.' });
    } catch {
      // ignore
    }
    return;
  }

  const snapItems = await readKvCatalogItems();
  const meta = snapItems.find((i) => Number(i.numId) === parsed.numId);
  if (!meta) {
    try {
      await api.answerCallbackQuery({ callback_query_id: callbackQuery.id, text: 'Course unavailable.' });
    } catch {
      // ignore
    }
    return;
  }

  const [courseRow, lessonRows, enrollRow, isPro] = await Promise.all([
    db.select().from(courses).where(eq(courses.courseId, meta.courseId)).get(),
    db.select().from(courseLessons).where(eq(courseLessons.courseId, meta.courseId)).all(),
    db
      .select()
      .from(courseEnrollments)
      .where(eq(courseEnrollments.enrollmentId, `${userId}:${meta.courseId}`))
      .get(),
    resolveUserActivePro(userId, nowMs),
  ]);

  const lesson = (lessonRows || []).find((l) => Number(l.sortOrder) === parsed.lessonOrder);
  const hasActiveEnrollment = Boolean(enrollRow && enrollRow.status === 'active');
  if (
    !courseRow ||
    !lesson ||
    !canAccessCourseLesson({ course: courseRow, lesson, hasActiveEnrollment, isPro })
  ) {
    try {
      await api.answerCallbackQuery({
        callback_query_id: callbackQuery.id,
        text: 'Unlock this course to answer this quiz.',
        show_alert: true,
      });
    } catch {
      // ignore
    }
    return;
  }

  const content = safeJson(lesson.contentJson, { quiz: [] });
  const quiz = Array.isArray(content.quiz) ? content.quiz[parsed.qIdx] : null;
  if (!quiz || !Array.isArray(quiz.options) || parsed.optIdx >= quiz.options.length) {
    try {
      await api.answerCallbackQuery({ callback_query_id: callbackQuery.id, text: 'Question changed.' });
    } catch {
      // ignore
    }
    return;
  }

  const isCorrect = parsed.optIdx === Number(quiz.correctIndex);
  const txId = `course_quiz:${userId}:${meta.courseId}:${parsed.lessonOrder}:${parsed.qIdx}`;
  let xpAwarded = 0;

  // Idempotent XP guard backed by economy_ledger PRIMARY KEY
  if (isCorrect) {
    const res = await db
      .insert(economyLedger)
      .values({
        txId: txId.slice(0, 128),
        userId,
        kind: 'course_quiz_xp',
        silverDelta: 0,
        goldenDelta: 0,
        coinsDelta: 0,
        starsAmount: 0,
        metaJson: JSON.stringify({ courseId: meta.courseId, lessonOrder: parsed.lessonOrder }),
        createdAt: nowMs,
      })
      .onConflictDoNothing({ target: economyLedger.txId })
      .run()
      .catch(() => null);

    const firstAward =
      res && typeof res.rowsAffected === 'number'
        ? res.rowsAffected > 0
        : Boolean(
            await db
              .select()
              .from(economyLedger)
              .where(eq(economyLedger.txId, txId.slice(0, 128)))
              .get()
              .then((r) => r && Number(r.createdAt) === nowMs)
          );

    if (firstAward) {
      xpAwarded = COURSE_QUIZ_XP;
      await db
        .update(users)
        .set({ xp: sql`${users.xp} + ${xpAwarded}`, lastSeenAt: nowMs })
        .where(eq(users.telegramId, userId))
        .run();
    }
  }

  try {
    await api.answerCallbackQuery({
      callback_query_id: callbackQuery.id,
      text: isCorrect
        ? xpAwarded > 0
          ? `Correct! +${xpAwarded} XP`
          : 'Correct! (XP already earned)'
        : 'Not quite — check the explanation.',
    });
  } catch {
    // ignore
  }

  const resultText = [
    isCorrect
      ? `<b>${xpAwarded > 0 ? `Correct! +${xpAwarded} XP` : 'Correct!'}</b> · ${escapeHtml(courseRow.title)}`
      : `<b>Review Tip</b> · ${escapeHtml(courseRow.title)}`,
    '',
    escapeHtml(quiz.prompt),
    `Best answer: <b>${escapeHtml(quiz.options[quiz.correctIndex])}</b>`,
    quiz.explanation ? `\n${escapeHtml(quiz.explanation)}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const startParam = formatCourseStartParam(courseRow.slug, lesson.sortOrder);
  const replyMarkup = {
    inline_keyboard: [
      [
        { text: 'Open Lesson', web_app: { url: buildWebAppUrl(startParam) } },
        { text: 'Another Quiz', callback_data: 'cq:start' },
      ],
    ],
  };

  if (messageId) {
    try {
      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text: resultText,
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
      });
    } catch (err) {
      if (!isMessageNotModifiedError(err)) {
        // ignore
      }
    }
  }
}

export async function handleCourseNudgePrefCallback(callbackQuery, muted) {
  const userId = callbackQuery.from.id;
  const chatId = callbackQuery.message?.chat?.id ?? userId;
  const messageId = callbackQuery.message?.message_id ?? 0;
  await setCourseNudgeMuted(userId, muted, Date.now());
  try {
    await api.answerCallbackQuery({
      callback_query_id: callbackQuery.id,
      text: muted ? 'Course reminders muted.' : 'Course reminders resumed.',
    });
  } catch {
    // ignore
  }
  if (messageId) {
    try {
      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text: muted
          ? 'Course reminders are now muted. You can reopen any course anytime via /courses.'
          : 'Course reminders resumed.',
        reply_markup: {
          inline_keyboard: [
            [{ text: muted ? 'Resume Reminders' : 'Mute Reminders', callback_data: muted ? 'cn:on' : 'cn:mute' }],
          ],
        },
      });
    } catch (err) {
      if (!isMessageNotModifiedError(err)) {
        // ignore
      }
    }
  }
}

/**
 * Low-cost smart course nudge task:
 * - Targets ONLY users with an active incomplete course idle >= 48h
 * - Cap 2 nudges/week, respects KV Mute & skips courses:bot_unreachable
 * - Batches ~25 sends at a time and records 403 Forbidden automatically
 */
export async function runSendCourseNudgesTask({
  dryRun = true,
  batchSize = COURSE_NUDGE_BATCH_SIZE,
  nowMs = Date.now(),
} = {}) {
  const safeBatch = Math.max(1, Math.min(25, Math.round(Number(batchSize || COURSE_NUDGE_BATCH_SIZE))));
  const [snapItems, enrollRows, progressRows, prefs, unreachable, weeklyLog] = await Promise.all([
    readKvCatalogItems(),
    db.select().from(courseEnrollments).where(eq(courseEnrollments.status, 'active')).all(),
    db.select().from(courseProgress).all(),
    kvGetObj(KV_NUDGE_PREFS_KEY),
    kvGetObj(KV_BOT_UNREACHABLE_KEY),
    kvGetObj(KV_NUDGE_LOG_KEY),
  ]);

  const metaById = new Map(snapItems.map((i) => [i.courseId, i]));
  const progByUserCourse = new Map();
  for (const p of progressRows || []) {
    const key = `${p.userId}:${p.courseId}`;
    const entry = progByUserCourse.get(key) || { completedIds: new Set(), lastAt: 0 };
    if (Number(p.completed) === 1) entry.completedIds.add(p.lessonId);
    entry.lastAt = Math.max(entry.lastAt, Number(p.updatedAt || p.completedAt || 0));
    progByUserCourse.set(key, entry);
  }

  const candidateByUser = new Map();
  for (const e of enrollRows || []) {
    const meta = metaById.get(e.courseId);
    if (!meta || !Array.isArray(meta.lessonIds) || meta.lessonIds.length === 0) continue;
    const prog = progByUserCourse.get(`${e.userId}:${e.courseId}`) || {
      completedIds: new Set(),
      lastAt: 0,
    };
    const nextLessonIdx = meta.lessonIds.findIndex((id) => !prog.completedIds.has(id));
    if (nextLessonIdx === -1) continue; // completed
    const lastActivityAt = Math.max(Number(e.updatedAt || e.unlockedAt || 0), prog.lastAt);
    const uid = String(e.userId);
    if (!candidateByUser.has(uid)) {
      candidateByUser.set(uid, {
        userId: Number(e.userId),
        meta,
        nextLessonOrder: nextLessonIdx + 1,
        completedCount: prog.completedIds.size,
        lastActivityAt,
      });
    }
  }

  const unreachableSet = new Set(Object.keys(unreachable));
  const eligible = [];
  let skipped = 0;

  for (const [uid, cand] of candidateByUser.entries()) {
    const check = evaluateNudgeEligibility({
      userId: uid,
      hasIncompleteCourse: true,
      lastActivityAt: cand.lastActivityAt,
      nowMs,
      prefs,
      unreachableSet,
      weeklyLog,
    });
    if (check.eligible) {
      eligible.push(cand);
    } else {
      skipped += 1;
    }
  }

  const batch = eligible.slice(0, safeBatch);
  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      eligibleTotal: eligible.length,
      batchCount: batch.length,
      skipped,
      preview: batch.map((b) => ({
        userId: b.userId,
        courseId: b.meta.courseId,
        nextLessonOrder: b.nextLessonOrder,
      })),
    };
  }

  let sent = 0;
  let forbidden = 0;
  let failed = 0;
  for (const item of batch) {
    const startParam = formatCourseStartParam(item.meta.slug, item.nextLessonOrder);
    const res = await safeSendCourseBotMessage(
      item.userId,
      {
        text: [
          `<b>Continue ${escapeHtml(item.meta.title)}</b>`,
          '',
          `Progress: ${item.completedCount}/${item.meta.lessonIds.length} lessons · Next: Lesson ${item.nextLessonOrder}`,
          'Jump back in for 5 minutes and sync your next batch of FSRS words.',
        ].join('\n'),
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: `Open Lesson ${item.nextLessonOrder}`, web_app: { url: buildWebAppUrl(startParam) } }],
            [{ text: 'Mute Course Reminders', callback_data: 'cn:mute' }],
          ],
        },
      },
      nowMs
    );
    if (res.ok) {
      sent += 1;
      await recordCourseNudgeSent(item.userId, nowMs);
    } else if (res.forbidden) {
      forbidden += 1;
    } else {
      failed += 1;
    }
  }

  return {
    ok: true,
    dryRun: false,
    eligibleTotal: eligible.length,
    batchCount: batch.length,
    sent,
    forbidden,
    failed,
    skipped,
  };
}

/**
 * Admin-only bot moderation for creator course submissions (cs:ok:<id> / cs:no:<id>).
 * Strictly verifies callbackQuery.from.id === ADMIN_TG_ID (fails closed if unset).
 * Never auto-publishes into `courses` — marks pending -> approved | rejected for curation.
 */
export async function handleCourseSubmissionModeration(callbackQuery, ctx = {}) {
  const parsed = parseSubmissionModerationCallback(callbackQuery?.data);
  if (!parsed) return;
  const adminTgId = await resolveCourseAdminTgId(ctx);
  if (!isAdminUser(callbackQuery?.from?.id, adminTgId)) {
    try {
      await api.answerCallbackQuery({
        callback_query_id: callbackQuery.id,
        text: 'Admin only.',
        show_alert: true,
      });
    } catch {
      // ignore
    }
    return;
  }

  const chatId = callbackQuery.message?.chat?.id ?? callbackQuery.from.id;
  const messageId = callbackQuery.message?.message_id ?? 0;
  const nowMs = Date.now();
  const nextStatus = parsed.action === 'approve' ? 'approved' : 'rejected';

  const row = await db
    .select()
    .from(courseSubmissions)
    .where(eq(courseSubmissions.submissionId, parsed.submissionId))
    .get();
  if (!row) {
    try {
      await api.answerCallbackQuery({
        callback_query_id: callbackQuery.id,
        text: 'Submission not found.',
      });
    } catch {
      // ignore
    }
    return;
  }

  await db
    .update(courseSubmissions)
    .set({
      status: nextStatus,
      reviewedBy: Number(callbackQuery.from.id),
      reviewedAt: nowMs,
    })
    .where(eq(courseSubmissions.submissionId, parsed.submissionId))
    .run();

  try {
    await api.answerCallbackQuery({
      callback_query_id: callbackQuery.id,
      text: `Marked as ${nextStatus}.`,
    });
  } catch {
    // ignore
  }

  if (messageId) {
    try {
      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text: [
          `<b>Submission ${nextStatus.toUpperCase()}</b>`,
          '',
          `Title: <b>${escapeHtml(row.title)}</b>`,
          `ID: <code>${escapeHtml(row.submissionId)}</code>`,
          nextStatus === 'approved'
            ? 'Publish curated JSON anytime via tasks/upsertCourse.'
            : 'Proposal closed without publishing.',
        ].join('\n'),
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [] },
      });
    } catch (err) {
      if (!isMessageNotModifiedError(err)) {
        // ignore
      }
    }
  }
}
