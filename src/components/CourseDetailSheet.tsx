// Course Detail Sheet & Interactive Micro-Lesson Reader (v43.5.2)
// - Clean Apple/iOS flat tactile surfaces (no blur filters, no neon borders, no emojis)
// - Blue Sky Stars button (#0EA5E9 -> #0284C7), Coins pack button, Free/PRO unlock
// - Interactive reading blocks + optional safe https:// video link + MCQ quiz + FSRS vocab sync
import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  ExternalLink,
  Lock,
  Mic,
  Play,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import type { SrsCard } from '../types/ielts';
import { haptics } from '../services/tgServerless';
import {
  completeCourseLesson,
  enrollFreeCourse,
  fetchCourseDetail,
  fetchCourseLesson,
  getSafeAudioUrl,
  getVideoEmbedInfo,
  openSafeVideoUrl,
  purchaseCourseWithCoins,
  purchaseCourseWithStars,
  readCourseReferral,
  trackCourseEvent,
  type CourseLessonDetail,
  type CourseLessonSyllabusItem,
  type CourseSummary,
} from '../services/coursesClient';
import { getBrowserTimeZone } from '../lib/streakClient';
import { getActiveUserPrefs } from '../lib/userPrefs';
import { HudCoinIcon } from './icons/HudMetricIcons';
import { TelegramStarIcon } from './icons/TelegramStarIcon';

interface CourseDetailSheetProps {
  courseId: string;
  initialLessonId?: string | null;
  initialLessonIndex?: number | null;
  isPro: boolean;
  coins: number;
  onClose: () => void;
  onCatalogMutated: () => void;
  onCoinsChange?: (nextCoins: number) => void;
  onXpEarned?: (xpDelta: number) => void;
  onSyncCourseVocab?: (cards: SrsCard[]) => number;
}

const BLUE_SKY_BTN_STYLE: React.CSSProperties = {
  background: 'linear-gradient(135deg, #0EA5E9 0%, #0284C7 100%)',
  borderColor: '#0284C7',
  color: '#FFFFFF',
  boxShadow: '0 2px 8px rgba(2, 132, 199, 0.22)',
  ['--lip-color' as string]: '#0369A1',
};

export function CourseDetailSheet({
  courseId,
  initialLessonId = null,
  initialLessonIndex = null,
  isPro,
  coins,
  onClose,
  onCatalogMutated,
  onCoinsChange,
  onXpEarned,
  onSyncCourseVocab,
}: CourseDetailSheetProps) {
  const [loading, setLoading] = useState(true);
  const [course, setCourse] = useState<CourseSummary | null>(null);
  const [lessons, setLessons] = useState<CourseLessonSyllabusItem[]>([]);
  const [activeLesson, setActiveLesson] = useState<CourseLessonDetail | null>(null);
  const [lessonLoading, setLessonLoading] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: 'teal' | 'amber' } | null>(null);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [videoActivated, setVideoActivated] = useState(false);
  const [audioActivated, setAudioActivated] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [didAutoOpen, setDidAutoOpen] = useState(false);

  const showArabic = getActiveUserPrefs().glossLang !== 'en';

  const flashNotice = (text: string, tone: 'teal' | 'amber' = 'teal') => {
    setNotice({ text, tone });
    window.setTimeout(() => setNotice(null), 4000);
  };

  const loadDetail = async () => {
    setLoading(true);
    try {
      const res = await fetchCourseDetail(courseId, isPro, coins);
      if (res.ok && res.course) {
        setCourse(res.course);
        setLessons(res.lessons || []);
        if (typeof res.coinsBalance === 'number') onCoinsChange?.(res.coinsBalance);
      } else {
        flashNotice(res.error || 'Could not load course details.', 'amber');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    trackCourseEvent(courseId, 'view');
    loadDetail();
  }, [courseId, isPro]);

  const openLesson = async (lessonId: string, lessonVersion?: number) => {
    setLessonLoading(true);
    setQuizAnswers({});
    setVideoActivated(false);
    setAudioActivated(false);
    try {
      const res = await fetchCourseLesson(courseId, lessonId, isPro, lessonVersion);
      if (res.ok && res.lesson) {
        setActiveLesson(res.lesson);
      } else {
        flashNotice(res.error || 'Unlock this course to open this lesson.', 'amber');
      }
    } finally {
      setLessonLoading(false);
    }
  };

  useEffect(() => {
    if (!loading && !didAutoOpen && lessons.length > 0 && (initialLessonId || initialLessonIndex)) {
      const target = initialLessonId
        ? lessons.find((l) => l.lessonId === initialLessonId)
        : lessons.find((l) => l.sortOrder === initialLessonIndex);
      setDidAutoOpen(true);
      if (target) {
        if (target.unlocked) {
          openLesson(target.lessonId, target.lessonVersion);
        } else {
          flashNotice(
            `Lesson ${target.sortOrder} is locked — unlock this course to continue.`,
            'amber'
          );
        }
      }
    }
  }, [loading, didAutoOpen, initialLessonId, initialLessonIndex, lessons]);

  const handleUnlockCourse = async () => {
    if (!course || busyAction) return;
    haptics.tap('medium');
    setBusyAction(true);
    try {
      if (course.accessType === 'free' || (course.accessType === 'standard' && isPro)) {
        const res = await enrollFreeCourse(course.courseId, isPro);
        if (res.ok) {
          const synced = onSyncCourseVocab?.(res.syncedVocabCards) ?? res.addedVocabCount;
          haptics.success();
          flashNotice(
            synced > 0 ? `Unlocked! +${synced} words synced to Words FSRS.` : 'Course unlocked!',
            'teal'
          );
          await loadDetail();
          onCatalogMutated();
        } else {
          flashNotice(res.error || 'Could not enroll.', 'amber');
        }
        return;
      }

      if (course.accessType === 'coins') {
        trackCourseEvent(course.courseId, 'buy_click');
        const res = await purchaseCourseWithCoins(course.courseId);
        if (typeof res.coinsBalance === 'number') onCoinsChange?.(res.coinsBalance);
        if (res.ok) {
          const synced = onSyncCourseVocab?.(res.syncedVocabCards) ?? res.addedVocabCount;
          haptics.success();
          flashNotice(
            synced > 0 ? `Unlocked with Coins! +${synced} words added to Words.` : 'Unlocked with Coins!',
            'teal'
          );
          await loadDetail();
          onCatalogMutated();
        } else {
          flashNotice(res.error || 'Coins purchase could not be completed.', 'amber');
        }
        return;
      }

      trackCourseEvent(course.courseId, 'buy_click');
      const refId = readCourseReferral(course.slug);
      const res = await purchaseCourseWithStars(course.courseId, refId || undefined);
      if (res.ok) {
        const synced = onSyncCourseVocab?.(res.syncedVocabCards) ?? res.addedVocabCount;
        haptics.success();
        flashNotice(
          res.unlockedByPro
            ? 'Unlocked via PRO · 30d!'
            : synced > 0
            ? `Payment confirmed! +${synced} words syncing to Words FSRS.`
            : 'Payment confirmed! Course unlocked.',
          'teal'
        );
        await loadDetail();
        onCatalogMutated();
      } else if (res.status !== 'cancelled') {
        flashNotice(res.error || 'Checkout could not be completed.', 'amber');
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleCompleteLesson = async () => {
    if (!activeLesson || !course || busyAction) return;
    const quiz = activeLesson.content?.quiz || [];
    let scorePct = 100;
    if (quiz.length > 0) {
      const correct = quiz.filter((q) => quizAnswers[q.id] === q.correctIndex).length;
      scorePct = Math.round((correct / quiz.length) * 100);
    }

    haptics.tap('medium');
    setBusyAction(true);
    try {
      const res = await completeCourseLesson({
        courseId: course.courseId,
        lessonId: activeLesson.lessonId,
        quizScorePct: scorePct,
        timezone: getBrowserTimeZone(),
      });
      if (res.ok) {
        haptics.success();
        const localAdded = onSyncCourseVocab?.(res.syncedVocabCards) ?? res.addedVocabCount;
        if (res.xpEarned > 0) onXpEarned?.(res.xpEarned);
        const parts: string[] = ['Lesson completed!'];
        if (res.xpEarned > 0) parts.push(`+${res.xpEarned} XP`);
        if (localAdded > 0) parts.push(`+${localAdded} words added to FSRS`);
        flashNotice(parts.join(' · '), 'teal');
        setActiveLesson((prev) => (prev ? { ...prev, completed: true, quizScorePct: scorePct } : null));
        await loadDetail();
        onCatalogMutated();
      } else {
        flashNotice(res.error || 'Could not save lesson progress.', 'amber');
      }
    } finally {
      setBusyAction(false);
    }
  };

  const quizQuestions = activeLesson?.content?.quiz || [];
  const allQuizAnswered =
    quizQuestions.length === 0 || quizQuestions.every((q) => quizAnswers[q.id] !== undefined);
  const videoEmbed = activeLesson?.videoUrl ? getVideoEmbedInfo(activeLesson.videoUrl) : null;
  const safeAudioUrl = getSafeAudioUrl(activeLesson?.content?.audioUrl);
  const progressPct =
    course && course.lessonCount > 0
      ? Math.round((course.completedLessons / course.lessonCount) * 100)
      : 0;
  const primaryLessonTarget =
    course && course.owned && lessons.length > 0
      ? course.completedLessons >= course.lessonCount && course.lessonCount > 0
        ? lessons.find((l) => l.unlocked) || null
        : lessons.find((l) => l.unlocked && !l.completed) ||
          lessons.find((l) => l.unlocked) ||
          null
      : null;
  const primaryLessonCtaLabel =
    primaryLessonTarget && course
      ? course.completedLessons >= course.lessonCount && course.lessonCount > 0
        ? `Review Lesson ${primaryLessonTarget.sortOrder}`
        : course.completedLessons > 0
        ? `Continue Lesson ${primaryLessonTarget.sortOrder}`
        : `Start Lesson ${primaryLessonTarget.sortOrder}`
      : 'Start Lesson 1';

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-900/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={activeLesson ? activeLesson.title : course?.title || 'Course details'}
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[92vh] bg-[#F8FAFC] rounded-t-[28px] sm:rounded-[28px] border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div className="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {activeLesson && (
              <button
                type="button"
                onClick={() => {
                  haptics.tap('light');
                  setActiveLesson(null);
                }}
                aria-label="Back to syllabus"
                className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center shrink-0 active:scale-95"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="min-w-0">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#0284C7] truncate">
                {activeLesson
                  ? `Lesson ${activeLesson.sortOrder} · ${activeLesson.estMinutes} min`
                  : course
                  ? `${course.category.toUpperCase()} · ${course.level}`
                  : 'COURSE'}
              </p>
              <h2 className="text-[15px] font-black text-[#0F172A] truncate leading-tight">
                {activeLesson ? activeLesson.title : course?.title || 'Loading...'}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              onClose();
            }}
            aria-label="Close course"
            className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 text-slate-600 flex items-center justify-center shrink-0 active:scale-95"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Notice Banner */}
        {notice && (
          <div
            className={`mx-4 mt-3 rounded-2xl px-3.5 py-2 text-[12px] font-semibold border shrink-0 ${
              notice.tone === 'teal'
                ? 'bg-teal-50 border-teal-200 text-[#0F766E]'
                : 'bg-[#FEFCE8] border-[#EAB308]/40 text-[#854D0E]'
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 py-3.5 pb-[calc(32px+env(safe-area-inset-bottom,0px))] space-y-3">
          {loading || lessonLoading ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center text-xs font-bold text-slate-500">
              Loading lesson content...
            </div>
          ) : activeLesson ? (
            /* ================= INTERACTIVE MICRO-LESSON READER ================= */
            <div className="space-y-3">
              {videoEmbed && (
                <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
                  {videoActivated && videoEmbed.embedUrl ? (
                    <div className="aspect-video w-full bg-slate-950">
                      <iframe
                        src={videoEmbed.embedUrl}
                        title={activeLesson.title}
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
                        window.dispatchEvent(new Event('pa_podcast_pause'));
                        if (videoEmbed.embedUrl) {
                          setVideoActivated(true);
                        } else {
                          openSafeVideoUrl(videoEmbed.safeUrl);
                        }
                      }}
                      className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left active:bg-slate-50"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-[#E0F2FE] border border-[#BAE6FD] text-[#0284C7] flex items-center justify-center shrink-0">
                          <Play className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[12.5px] font-black text-[#0F172A] truncate">
                            Play Optional Video ({videoEmbed.hostLabel})
                          </p>
                          <p className="text-[11px] font-medium text-slate-500 truncate">
                            {videoEmbed.embedUrl ? 'Loads only when you tap Play' : 'Opens safely in external viewer'}
                          </p>
                        </div>
                      </div>
                      <ExternalLink className="w-4 h-4 text-slate-400 shrink-0" />
                    </button>
                  )}
                  {videoActivated && (
                    <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px] font-semibold text-slate-500">
                      <span>Playing from {videoEmbed.hostLabel}</span>
                      <button
                        type="button"
                        onClick={() => openSafeVideoUrl(videoEmbed.safeUrl)}
                        className="text-[#0284C7] font-bold inline-flex items-center gap-1"
                      >
                        <span>Open external</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Optional Click-to-Load Lesson Audio (0 bytes before tap; synchronous play inside iOS gesture) */}
              {safeAudioUrl && (
                <div className="rounded-2xl bg-white border border-slate-200 px-3.5 py-2.5">
                  <audio
                    ref={audioRef}
                    controls
                    preload="none"
                    className={audioActivated ? 'w-full h-9' : 'hidden'}
                  />
                  {!audioActivated && (
                    <button
                      type="button"
                      onClick={() => {
                        haptics.tap('light');
                        window.dispatchEvent(new Event('pa_podcast_pause'));
                        const el = audioRef.current;
                        setAudioActivated(true);
                        if (el) {
                          el.src = safeAudioUrl;
                          el.load();
                          el.play().catch(() => {
                            // If WebView blocks playback, visible native controls let the learner tap Play once
                          });
                        }
                      }}
                      className="w-full flex items-center justify-between gap-2 text-left"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-sky-50 border border-sky-200 text-[#0284C7] flex items-center justify-center shrink-0">
                          <Volume2 className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[12px] font-black text-[#0F172A] truncate">
                            Load &amp; Play Audio
                          </p>
                          <p className="text-[10.5px] font-medium text-slate-500 truncate">
                            Tap once to stream (zero preload until tapped)
                          </p>
                        </div>
                      </div>
                      <Play className="w-4 h-4 text-[#0284C7] shrink-0" />
                    </button>
                  )}
                </div>
              )}

              {/* Content Blocks (backward compatible + hook / rule / contrast / speaking_prompt) */}
              <div className="space-y-2.5">
                {(activeLesson.content?.blocks || []).map((block, idx) => {
                  if (block.kind === 'heading') {
                    return (
                      <h3 key={idx} className="text-[15px] font-black text-[#0F172A] pt-1">
                        {block.text}
                      </h3>
                    );
                  }
                  if (block.kind === 'hook') {
                    return (
                      <div
                        key={idx}
                        className="rounded-2xl bg-sky-50/75 border border-sky-200 border-l-4 border-l-[#0284C7] px-3.5 py-2.5 space-y-1"
                      >
                        {block.label && (
                          <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#0284C7]">
                            {block.label}
                          </p>
                        )}
                        <p className="text-[13px] font-normal text-[#0F172A] leading-relaxed">
                          {block.text}
                        </p>
                      </div>
                    );
                  }
                  if (block.kind === 'rule') {
                    return (
                      <div
                        key={idx}
                        className="rounded-2xl bg-slate-100/80 border border-slate-300 px-3.5 py-2.5 space-y-1"
                      >
                        <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-600">
                          {block.label || 'Key Rule'}
                        </p>
                        <p className="text-[13px] font-normal text-[#0F172A] leading-relaxed">
                          {block.text}
                        </p>
                      </div>
                    );
                  }
                  if (block.kind === 'contrast' && block.weak && block.strong) {
                    return (
                      <div
                        key={idx}
                        className="rounded-2xl bg-white border border-slate-200 p-3 space-y-2"
                      >
                        {block.label && (
                          <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                            {block.label}
                          </p>
                        )}
                        <div className="rounded-xl bg-rose-50/80 border border-rose-200 px-2.5 py-2">
                          <p className="text-[9.5px] font-extrabold uppercase tracking-wider text-rose-700">
                            Weak (Band 5)
                          </p>
                          <p className="text-[12.5px] font-normal text-rose-950 leading-relaxed mt-0.5">
                            {block.weak}
                          </p>
                        </div>
                        <div className="rounded-xl bg-emerald-50/80 border border-emerald-200 px-2.5 py-2">
                          <p className="text-[9.5px] font-extrabold uppercase tracking-wider text-emerald-700">
                            Strong (Band 8)
                          </p>
                          <p className="text-[12.5px] font-normal text-emerald-950 leading-relaxed mt-0.5">
                            {block.strong}
                          </p>
                        </div>
                      </div>
                    );
                  }
                  if (block.kind === 'speaking_prompt') {
                    return (
                      <div
                        key={idx}
                        className="rounded-2xl bg-amber-50/75 border border-amber-200 px-3.5 py-3 space-y-1"
                      >
                        <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-800">
                          <Mic className="w-3.5 h-3.5" />
                          <span>{block.label || 'Speaking Prompt'}</span>
                        </div>
                        <p className="text-[13px] font-normal text-amber-950 leading-relaxed">
                          {block.text}
                        </p>
                      </div>
                    );
                  }
                  if (block.kind === 'example' || block.kind === 'contrast') {
                    return (
                      <div
                        key={idx}
                        className="rounded-2xl bg-white border border-sky-200 px-3.5 py-3 space-y-1"
                      >
                        {block.label && (
                          <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#0284C7]">
                            {block.label}
                          </p>
                        )}
                        <p className="text-[12.5px] font-normal text-[#334155] whitespace-pre-line leading-relaxed">
                          {block.text}
                        </p>
                      </div>
                    );
                  }
                  if (block.kind === 'tip') {
                    return (
                      <div
                        key={idx}
                        className="rounded-2xl bg-emerald-50/70 border border-emerald-200 px-3.5 py-2.5 space-y-1"
                      >
                        {block.label && (
                          <p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700">
                            {block.label}
                          </p>
                        )}
                        <p className="text-[12.5px] font-normal text-emerald-950 leading-relaxed">
                          {block.text}
                        </p>
                      </div>
                    );
                  }
                  return (
                    <p key={idx} className="text-[13px] font-normal text-[#334155] leading-relaxed">
                      {block.text}
                    </p>
                  );
                })}
              </div>

              {/* Interactive Micro-Quiz */}
              {quizQuestions.length > 0 && (
                <div className="space-y-2.5 pt-2 border-t border-slate-200">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                    Quick Check
                  </p>
                  {quizQuestions.map((q) => {
                    const picked = quizAnswers[q.id];
                    const answered = picked !== undefined;
                    return (
                      <div
                        key={q.id}
                        className="rounded-2xl bg-white border border-slate-200 p-3.5 space-y-2"
                      >
                        <p className="text-[12.5px] font-extrabold text-[#0F172A] leading-snug">
                          {q.prompt}
                        </p>
                        <div className="space-y-1.5">
                          {q.options.map((opt, optIdx) => {
                            const isPicked = picked === optIdx;
                            const isCorrect = optIdx === q.correctIndex;
                            let cls =
                              'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100';
                            if (answered) {
                              if (isCorrect) {
                                cls = 'bg-emerald-50 border-emerald-400 text-emerald-900';
                              } else if (isPicked && !isCorrect) {
                                cls = 'bg-rose-50 border-rose-400 text-rose-900';
                              } else {
                                cls = 'bg-slate-50 border-slate-200 text-slate-400';
                              }
                            }
                            return (
                              <button
                                key={optIdx}
                                type="button"
                                onClick={() => {
                                  haptics.select();
                                  setQuizAnswers((prev) => ({ ...prev, [q.id]: optIdx }));
                                }}
                                className={`w-full text-left px-3 py-2 rounded-xl border text-[12px] font-bold transition-colors ${cls}`}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                        {answered && q.explanation && (
                          <p className="text-[12px] font-normal text-[#334155] bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 leading-relaxed">
                            {q.explanation}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Lesson Vocabulary Synced to Words FSRS */}
              {activeLesson.vocab?.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-200">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                      Words Sent to FSRS ({activeLesson.vocab.length})
                    </p>
                    <BookOpen className="w-3.5 h-3.5 text-[#0284C7]" />
                  </div>
                  <div className="grid grid-cols-1 gap-1.5">
                    {activeLesson.vocab.map((v) => (
                      <div
                        key={v.word}
                        className="rounded-xl bg-white border border-slate-200 px-3 py-2 flex items-start justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[12.5px] font-black text-[#0F172A]">{v.word}</span>
                            {v.ipa && (
                              <span className="text-[10.5px] font-bold text-slate-400">{v.ipa}</span>
                            )}
                          </div>
                          <p className="text-[11.5px] font-normal text-[#334155] leading-snug">
                            {v.meaningEn}
                          </p>
                          {showArabic && v.meaningAr && (
                            <p dir="rtl" className="text-[11px] font-bold text-[#0284C7] font-arabic">
                              {v.meaningAr}
                            </p>
                          )}
                        </div>
                        <span className="text-[9.5px] font-extrabold text-slate-500 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded-full shrink-0">
                          {v.bandLevel}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Complete Lesson CTA */}
              <div className="pt-2 pb-1">
                <button
                  type="button"
                  disabled={busyAction || !allQuizAnswered}
                  onClick={handleCompleteLesson}
                  className="w-full tactile-25d tactile-25d-interactive h-11 rounded-2xl text-[13px] font-black flex items-center justify-center gap-1.5 disabled:opacity-55"
                  style={
                    activeLesson.completed
                      ? {
                          backgroundColor: '#DCFCE7',
                          borderColor: '#86EFAC',
                          color: '#15803D',
                          ['--lip-color' as string]: '#4ADE80',
                        }
                      : BLUE_SKY_BTN_STYLE
                  }
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {busyAction
                      ? 'Saving...'
                      : activeLesson.completed
                      ? 'Completed · Sync Words Again'
                      : allQuizAnswered
                      ? 'Complete Lesson & Sync Words'
                      : 'Answer Quick Check to Finish'}
                  </span>
                </button>
              </div>
            </div>
          ) : course ? (
            /* ================= COURSE OVERVIEW & SYLLABUS ================= */
            <div className="space-y-3">
              <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2.5">
                <p className="text-[13px] font-normal text-[#334155] leading-relaxed">
                  {course.description || course.subtitle}
                </p>
                <div className="flex items-center gap-3 text-[11px] font-bold text-slate-500 flex-wrap">
                  <span className="inline-flex items-center gap-1">
                    <BookOpen className="w-3.5 h-3.5 text-[#0284C7]" />
                    {course.lessonCount} lessons
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                    {course.vocabCount} FSRS words
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    {course.estMinutes} min
                  </span>
                </div>

                {course.owned && course.lessonCount > 0 && (
                  <div className="space-y-2.5 pt-1">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10.5px] font-extrabold text-slate-600 num-tabular">
                        <span>Progress</span>
                        <span>
                          {course.completedLessons} / {course.lessonCount} ({progressPct}%)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#0284C7] transition-all duration-300"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    </div>
                    {primaryLessonTarget && (
                      <button
                        type="button"
                        onClick={() => {
                          haptics.tap('light');
                          openLesson(primaryLessonTarget.lessonId, primaryLessonTarget.lessonVersion);
                        }}
                        className="w-full tactile-25d tactile-25d-interactive h-10 rounded-xl text-[12.5px] font-black flex items-center justify-center gap-1.5"
                        style={BLUE_SKY_BTN_STYLE}
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>{primaryLessonCtaLabel}</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Unlock Action */}
                {!course.owned ? (
                  <div className="pt-1">
                    {course.accessType === 'free' ? (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={handleUnlockCourse}
                        className="w-full tactile-25d tactile-25d-interactive h-10 rounded-xl text-[12.5px] font-black flex items-center justify-center gap-1.5"
                        style={{
                          backgroundColor: '#58CC02',
                          borderColor: '#46A302',
                          color: '#FFFFFF',
                          ['--lip-color' as string]: '#3F8E02',
                        }}
                      >
                        {busyAction ? 'Enrolling...' : 'Enroll Free & Sync Words'}
                      </button>
                    ) : course.accessType === 'coins' ? (
                      <button
                        type="button"
                        disabled={busyAction || coins < course.pricing.priceCoins}
                        onClick={handleUnlockCourse}
                        className={`w-full h-10 rounded-xl text-[12.5px] font-black flex items-center justify-center gap-1.5 ${
                          coins >= course.pricing.priceCoins
                            ? 'tactile-25d tactile-25d-interactive bg-white border-[#CBD5E1] text-[#0F172A]'
                            : 'bg-slate-100 border border-slate-200 text-slate-400 cursor-not-allowed'
                        }`}
                      >
                        <HudCoinIcon size={17} />
                        <span className="num-tabular">
                          {busyAction
                            ? 'Unlocking...'
                            : coins >= course.pricing.priceCoins
                            ? `Unlock for ${course.pricing.priceCoins.toLocaleString()} Coins`
                            : `Need ${course.pricing.priceCoins.toLocaleString()} Coins`}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={handleUnlockCourse}
                        className="w-full tactile-25d tactile-25d-interactive h-10 rounded-xl text-[12.5px] font-black flex items-center justify-center gap-1.5 disabled:opacity-60"
                        style={BLUE_SKY_BTN_STYLE}
                      >
                        <TelegramStarIcon size={18} />
                        <span className="num-tabular">
                          {busyAction
                            ? 'Starting checkout...'
                            : course.pricing.discountPct > 0
                            ? `Unlock for ${course.pricing.priceStars} Stars (-${course.pricing.discountPct}% PRO)`
                            : `Unlock for ${course.pricing.priceStars} Stars`}
                        </span>
                      </button>
                    )}
                    {course.accessType === 'coins' && isPro && (
                      <p className="text-[10.5px] font-semibold text-slate-500 text-center mt-1.5">
                        Vocab packs use earned Coins (including your 10,000 Coins PRO bonus).
                      </p>
                    )}
                  </div>
                ) : course.accessSource === 'pro' ? (
                  <p className="text-[11px] font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-1.5 text-center">
                    Included with your active PRO · 30d membership
                  </p>
                ) : null}
              </div>

              {/* Syllabus */}
              <div className="space-y-2">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 px-0.5">
                  Lessons
                </p>
                {lessons.map((l) => (
                  <button
                    key={l.lessonId}
                    type="button"
                    disabled={!l.unlocked}
                    onClick={() => {
                      haptics.tap('light');
                      openLesson(l.lessonId, l.lessonVersion);
                    }}
                    className={`w-full rounded-2xl px-3.5 py-2.5 border text-left flex items-center justify-between gap-2.5 transition-colors ${
                      l.unlocked
                        ? 'tactile-25d tactile-25d-interactive bg-white border-slate-200'
                        : 'bg-slate-100/80 border-slate-200 opacity-75 cursor-not-allowed'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 text-[11px] font-black num-tabular ${
                          l.completed
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                            : l.unlocked
                            ? 'bg-sky-50 border-sky-200 text-[#0284C7]'
                            : 'bg-slate-200 border-slate-300 text-slate-500'
                        }`}
                      >
                        {l.completed ? (
                          <CheckCircle2 className="w-4 h-4" />
                        ) : l.unlocked ? (
                          l.sortOrder
                        ) : (
                          <Lock className="w-3.5 h-3.5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-[12.5px] font-extrabold text-[#0F172A] truncate">
                            {l.title}
                          </p>
                          {!course.owned && l.unlocked && (
                            <span className="px-1.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9px] font-extrabold leading-none">
                              Free Preview
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-normal text-slate-500 truncate">
                          {l.summary}
                        </p>
                      </div>
                    </div>
                    <span className="text-[10.5px] font-bold text-slate-400 shrink-0 num-tabular">
                      {l.estMinutes}m
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
