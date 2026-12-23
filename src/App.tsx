import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { DEFAULT_USER_STATE, DEMO_USER_STATE, UNIT_MODULES } from './data/ieltsCurriculum';
import {
  ListeningTrapType,
  PeerSpeakingSubmission,
  ReadingTrapType,
  SkillId,
  SrsCard,
  TabId,
  UnitModule,
  UserProgressState,
} from './types/ielts';
import {
  bootstrapTelegramProfile,
  callServerlessEndpoint,
  flushPendingProfileSync,
  isDemoPreviewEnabled,
  loadUserStateLocal,
  roundIeltsBand,
  saveUserStateLocal,
  scheduleDebouncedProfileSync,
  scheduleSrsCard,
} from './services/tgServerless';
import {
  initTelegramNative,
  installVisibilityFreeze,
  useTelegramBackButton,
} from './lib/telegramNative';
import {
  applyClientStreakXp,
  computeStreakFlameState,
  getBrowserTimeZone,
} from './lib/streakClient';
import { recordTrapAttemptInMeta } from './lib/trapAnalytics';
import { recordReadingTrapInMeta } from './lib/readingAnalytics';
import { recordWritingTrapInMeta } from './lib/writingGrader';
import { recordSpeakingTrapInMeta } from './lib/speakingAcousticEngine';
import type { WritingTrapType } from './data/writingPacks';
import type { SpeakingTrapType } from './data/speakingPacks';
import {
  ListeningAbilityState,
  getCalibratedListeningBand,
  readListeningAbility,
} from './lib/proceduralListening';
import { TopHud } from './components/TopHud';
import { BottomNav } from './components/BottomNav';
import { LearnHub } from './components/LearnHub';
import type { LessonCompletionResult } from './components/LessonModal';
import { LazyErrorBoundary, LazyLoadingFallback } from './components/LazyErrorBoundary';
import { ConfettiBurst } from './components/TactileIcons';

const LessonModal = lazy(() =>
  import('./components/LessonModal').then((m) => ({ default: m.LessonModal }))
);
const SpeakClub = lazy(() =>
  import('./components/SpeakClub').then((m) => ({ default: m.SpeakClub }))
);
const VocabSrs = lazy(() =>
  import('./components/VocabSrs').then((m) => ({ default: m.VocabSrs }))
);
const BandRadar = lazy(() =>
  import('./components/BandRadar').then((m) => ({ default: m.BandRadar }))
);
const ProfileHub = lazy(() =>
  import('./components/ProfileHub').then((m) => ({ default: m.ProfileHub }))
);
const StreakSheet = lazy(() =>
  import('./components/StreakSheet').then((m) => ({ default: m.StreakSheet }))
);

export default function App() {
  const initialSeed = isDemoPreviewEnabled() ? DEMO_USER_STATE : DEFAULT_USER_STATE;
  const [user, setUser] = useState<UserProgressState>(() => loadUserStateLocal(initialSeed));
  const [activeTab, setActiveTab] = useState<TabId>('learn');
  const [selectedUnitId, setSelectedUnitId] = useState<string>(UNIT_MODULES[0].id);
  const [activeLesson, setActiveLesson] = useState<{
    unit: UnitModule;
    mode: SkillId | 'checkpoint';
    initialListeningMode?: 'core' | 'bonus' | 'dictation' | 'infinite';
    initialReadingMode?: 'core' | 'bonus' | 'vocab' | 'passage_review';
  } | null>(null);
  const [confettiBurst, setConfettiBurst] = useState(false);
  const [streakOpen, setStreakOpen] = useState(false);
  const [justIgnited, setJustIgnited] = useState(false);
  const skipFirstSyncRef = useRef(true);

  useTelegramBackButton(Boolean(activeLesson), () => setActiveLesson(null));

  useEffect(() => {
    initTelegramNative();
    const cleanupFreeze = installVisibilityFreeze(() => {
      window.speechSynthesis?.cancel();
      flushPendingProfileSync();
    });

    let cancelled = false;
    bootstrapTelegramProfile(loadUserStateLocal(initialSeed))
      .then((res) => {
        if (!cancelled && res.synced) {
          setUser(res.state);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      cleanupFreeze();
    };
  }, []);

  useEffect(() => {
    saveUserStateLocal(user);
    if (skipFirstSyncRef.current) {
      skipFirstSyncRef.current = false;
      return;
    }
    scheduleDebouncedProfileSync(user, (syncedAt) => {
      setUser((prev) =>
        prev.lastSyncedAt === syncedAt
          ? prev
          : { ...prev, lastSyncedAt: syncedAt, syncSource: 'tgcloud' }
      );
    });
  }, [
    user.xp,
    user.currentBand,
    user.targetBand,
    user.streakDays,
    user.longestStreak,
    user.streakFreezes,
    user.dailyXpGoal,
    user.todayXp,
    user.lastCompletedDate,
    user.streakHistory,
    user.frozenDates,
    user.reminderEnabled,
    user.reminderHour,
    user.mutedUntilTs,
    user.nativeLang,
    user.targetTrack,
    user.skillBands,
    user.completedSkillsByUnit,
    user.completedCheckpoints,
    user.srsCards,
    user.meta,
  ]);

  const triggerCelebration = () => {
    setConfettiBurst(true);
    window.setTimeout(() => setConfettiBurst(false), 1200);
  };

  const triggerIgnition = () => {
    setJustIgnited(true);
    window.setTimeout(() => setJustIgnited(false), 680);
  };

  const computeOverallBand = (bands: UserProgressState['skillBands']): number | null => {
    const scored = [bands.listening, bands.reading, bands.writing, bands.speaking].filter((v) => v > 0);
    if (scored.length === 0) return null;
    const sum = scored.reduce((a, b) => a + b, 0);
    return roundIeltsBand(sum / scored.length);
  };

  const handleLessonComplete = (result: LessonCompletionResult, openNextSkillId?: SkillId) => {
    setUser((prev) => {
      const nextSkillsByUnit = { ...prev.completedSkillsByUnit };
      const unitMap = { ...(nextSkillsByUnit[result.unitId] || { listening: 0, reading: 0, writing: 0, speaking: 0 }) };

      const nextSkillBands = { ...prev.skillBands };
      const nextCheckpoints = { ...prev.completedCheckpoints };

      if (result.mode === 'checkpoint') {
        if (result.scorePercent >= 60) {
          nextCheckpoints[result.unitId] = true;
        }
      } else {
        const prevPct = Math.max(0, Number(unitMap[result.mode] || 0));
        const wasAlreadyDone = prevPct >= 100;
        const requiresScoreGate =
          result.mode === 'listening' || result.mode === 'reading' || result.mode === 'writing';
        const passedGate = !requiresScoreGate || result.scorePercent >= 60;

        // Honest Home mastery guard: never stamp 100% Done on a < 60% first attempt!
        if (wasAlreadyDone || passedGate) {
          unitMap[result.mode] = 100;
        } else {
          unitMap[result.mode] = Math.max(prevPct, Math.max(10, result.scorePercent));
        }
        nextSkillsByUnit[result.unitId] = unitMap;

        // Prevent fake +0.5 inflation from replaying the same memorized unit.
        // Listening band stays anchored to calibrated IRT-lite theta_L once unlocked.
        if (result.mode === 'listening') {
          const calibrated = getCalibratedListeningBand(readListeningAbility(prev.meta));
          if (calibrated !== null) {
            nextSkillBands.listening = calibrated;
          } else if (!wasAlreadyDone && passedGate) {
            const earned = result.scorePercent >= 85 ? 6.5 : result.scorePercent >= 65 ? 6.0 : 5.5;
            const prevSkillBand = nextSkillBands.listening || 0;
            nextSkillBands.listening =
              prevSkillBand > 0
                ? roundIeltsBand((prevSkillBand + earned) / 2)
                : earned;
          }
        } else if (!wasAlreadyDone && passedGate) {
          const earned = result.scorePercent >= 85 ? 6.5 : result.scorePercent >= 65 ? 6.0 : 5.5;
          const prevSkillBand = nextSkillBands[result.mode] || 0;
          nextSkillBands[result.mode] =
            prevSkillBand > 0
              ? Math.min(9.0, roundIeltsBand((prevSkillBand + earned) / 2))
              : earned;
        }
      }

      const avgBand = computeOverallBand(nextSkillBands);
      const nextBand = avgBand;

      const { patch: streakPatch, justIgnited: ignited } = applyClientStreakXp(
        prev,
        result.xpEarned,
        true
      );
      if (ignited) window.setTimeout(() => triggerIgnition(), 120);

      return {
        ...prev,
        ...streakPatch,
        xp: prev.xp + result.xpEarned,
        currentBand: nextBand,
        skillBands: nextSkillBands,
        completedSkillsByUnit: nextSkillsByUnit,
        completedCheckpoints: nextCheckpoints,
      };
    });

    callServerlessEndpoint('recordLessonProgress', {
      unitId: result.unitId,
      mode: result.mode,
      scorePercent: result.scorePercent,
      xpEarned: result.xpEarned,
      timezone: user.timezone || getBrowserTimeZone(),
    }).catch(() => {});

    if (openNextSkillId) {
      const targetUnit = UNIT_MODULES.find((u) => u.id === result.unitId);
      if (targetUnit) {
        setActiveLesson({ unit: targetUnit, mode: openNextSkillId });
        triggerCelebration();
        return;
      }
    }
    setActiveLesson(null);
    triggerCelebration();
  };

  const handleRateSrs = (cardId: string, rating: 'again' | 'good' | 'easy') => {
    const xpDelta = rating === 'again' ? 2 : 5;
    setUser((prev) => {
      const { patch: streakPatch, justIgnited: ignited } = applyClientStreakXp(prev, xpDelta);
      if (ignited) window.setTimeout(() => triggerIgnition(), 80);
      return {
        ...prev,
        ...streakPatch,
        xp: prev.xp + xpDelta,
        srsCards: prev.srsCards.map((c) => (c.id === cardId ? scheduleSrsCard(c, rating) : c)),
      };
    });
    callServerlessEndpoint('reviewSrsCard', {
      cardId,
      rating,
      timezone: user.timezone || getBrowserTimeZone(),
    }).catch(() => {});
  };

  const handleSaveToSrs = (entry: UnitModule['guidebookVocab'][number]) => {
    const normalized = entry.word.trim().toLowerCase();
    const newCard: SrsCard = {
      id: `srs-${Date.now()}`,
      word: entry.word,
      ipa: entry.ipa,
      bandLevel: entry.bandLevel,
      meaningEn: entry.meaningEn,
      meaningAr: entry.meaningAr,
      example: entry.example,
      collocations: [entry.collocation],
      intervalDays: 0,
      easeFactor: 2.5,
      reps: 0,
      dueAt: Date.now() - 1000,
    };
    setUser((prev) => {
      const exists = prev.srsCards.some((c) => c.word.trim().toLowerCase() === normalized);
      if (exists) return prev;
      const { patch: streakPatch, justIgnited: ignited } = applyClientStreakXp(prev, 5);
      if (ignited) window.setTimeout(() => triggerIgnition(), 80);
      return {
        ...prev,
        ...streakPatch,
        xp: prev.xp + 5,
        srsCards: [newCard, ...prev.srsCards],
      };
    });
    callServerlessEndpoint('saveSrsWord', {
      word: entry.word,
      card: newCard,
      timezone: user.timezone || getBrowserTimeZone(),
    }).catch(() => {});
  };

  const handlePublishPeerSubmission = (sub: PeerSpeakingSubmission) => {
    setUser((prev) => {
      const { patch: streakPatch, justIgnited: ignited } = applyClientStreakXp(prev, 25);
      if (ignited) window.setTimeout(() => triggerIgnition(), 80);
      return {
        ...prev,
        ...streakPatch,
        xp: prev.xp + 25,
        peerSubmissions: [sub, ...prev.peerSubmissions],
      };
    });
    callServerlessEndpoint('publishSpeakingPeer', {
      topic: sub.topic,
      prompt: sub.prompt,
      durationSec: sub.durationSec,
      wpm: sub.wpm,
      pauseRatio: sub.pauseRatio,
      snippet: sub.transcriptSnippet,
      timezone: user.timezone || getBrowserTimeZone(),
    }).catch(() => {});
    triggerCelebration();
  };

  const handleSubmitPeerRating = (submissionId: string, score: number) => {
    setUser((prev) => {
      const { patch: streakPatch, justIgnited: ignited } = applyClientStreakXp(prev, 15);
      if (ignited) window.setTimeout(() => triggerIgnition(), 80);
      return {
        ...prev,
        ...streakPatch,
        xp: prev.xp + 15,
        peerSubmissions: prev.peerSubmissions.map((s) =>
          s.id === submissionId
            ? {
                ...s,
                ratingsCount: s.ratingsCount + 1,
                avgScore: roundIeltsBand((s.avgScore * s.ratingsCount + score) / (s.ratingsCount + 1)),
              }
            : s
        ),
      };
    });
    callServerlessEndpoint('submitPeerReview', {
      submissionId,
      score,
      timezone: user.timezone || getBrowserTimeZone(),
    }).catch(() => {});
  };

  const handleSpeakingPracticeDone = (estimatedBand: number) => {
    setUser((prev) => {
      const nextSpeaking = Math.max(prev.skillBands.speaking || 0, estimatedBand);
      const nextSkills = { ...prev.skillBands, speaking: nextSpeaking };
      const overall = computeOverallBand(nextSkills);
      const { patch: streakPatch, justIgnited: ignited } = applyClientStreakXp(prev, 15);
      if (ignited) window.setTimeout(() => triggerIgnition(), 80);
      return {
        ...prev,
        ...streakPatch,
        skillBands: nextSkills,
        currentBand: overall,
      };
    });
  };

  const handleRecordListeningTrap = (trapType: ListeningTrapType, isCorrect: boolean) => {
    setUser((prev) => ({
      ...prev,
      meta: recordTrapAttemptInMeta(prev.meta, trapType, isCorrect),
    }));
  };

  const handleRecordReadingTrap = (trapType: ReadingTrapType, isCorrect: boolean) => {
    setUser((prev) => ({
      ...prev,
      meta: recordReadingTrapInMeta(prev.meta, trapType, isCorrect),
    }));
  };

  const handleRecordWritingTrap = (trapType: WritingTrapType, isCorrect: boolean) => {
    setUser((prev) => ({
      ...prev,
      meta: recordWritingTrapInMeta(prev.meta, trapType, isCorrect),
    }));
  };

  const handleRecordSpeakingTrap = (trapType: SpeakingTrapType, isCorrect: boolean) => {
    setUser((prev) => ({
      ...prev,
      meta: recordSpeakingTrapInMeta(prev.meta, trapType, isCorrect),
    }));
  };

  const handleBonusXpEarned = (xpDelta: number, key: string) => {
    if (xpDelta <= 0 || !key) return;
    setUser((prev) => {
      const baseMeta = prev.meta && typeof prev.meta === 'object' ? prev.meta : {};
      const seen = Array.isArray(baseMeta.bonusHits)
        ? (baseMeta.bonusHits as string[])
        : [];
      if (seen.includes(key)) return prev;
      const nextSeen = [...seen, key].slice(-120);
      const { patch: streakPatch, justIgnited: ignited } = applyClientStreakXp(prev, xpDelta);
      if (ignited) window.setTimeout(() => triggerIgnition(), 80);
      return {
        ...prev,
        ...streakPatch,
        xp: prev.xp + xpDelta,
        meta: {
          ...baseMeta,
          bonusHits: nextSeen,
        },
      };
    });
  };

  const handleInfiniteSprintComplete = (patch: {
    ability: ListeningAbilityState;
    metaPatch: Record<string, unknown>;
    xpEarned: number;
    calibratedBand: number | null;
  }) => {
    setUser((prev) => {
      const baseMeta = prev.meta && typeof prev.meta === 'object' ? prev.meta : {};
      const nextMeta = {
        ...baseMeta,
        ...patch.metaPatch,
        listeningAbility: patch.ability,
      };
      const nextSkillBands = { ...prev.skillBands };
      // Only let adaptive theta_L update visible Listening band after minimum fresh attempts
      if (patch.calibratedBand !== null) {
        nextSkillBands.listening = patch.calibratedBand;
      }
      const nextOverall = computeOverallBand(nextSkillBands);
      const xpDelta = Math.max(0, patch.xpEarned);
      const { patch: streakPatch, justIgnited: ignited } =
        xpDelta > 0
          ? applyClientStreakXp(prev, xpDelta)
          : { patch: {}, justIgnited: false };
      if (ignited) window.setTimeout(() => triggerIgnition(), 80);

      return {
        ...prev,
        ...streakPatch,
        xp: prev.xp + xpDelta,
        skillBands: nextSkillBands,
        currentBand: nextOverall,
        meta: nextMeta,
      };
    });
  };

  const dueVocabCount = user.srsCards.filter((c) => c.dueAt <= Date.now()).length;
  const flameState = computeStreakFlameState(user);

  return (
    <div className="min-h-screen canvas-dots flex flex-col">
      <ConfettiBurst active={confettiBurst} />

      <TopHud
        user={user}
        flameState={flameState}
        justIgnited={justIgnited}
        onOpenBandRadar={() => setActiveTab('radar')}
        onOpenProfile={() => setActiveTab('profile')}
        onOpenStreak={() => setStreakOpen(true)}
      />

      <main className="flex-1">
        {activeTab === 'learn' && (
          <LearnHub
            units={UNIT_MODULES}
            selectedUnitId={selectedUnitId}
            onSelectUnit={setSelectedUnitId}
            user={user}
            onStartSkill={(unit, skill) => setActiveLesson({ unit, mode: skill })}
            onStartCheckpoint={(unit) => setActiveLesson({ unit, mode: 'checkpoint' })}
            onSaveToSrs={handleSaveToSrs}
          />
        )}

        {activeTab === 'speak' && (
          <LazyErrorBoundary>
            <Suspense fallback={<LazyLoadingFallback />}>
              <SpeakClub
                user={user}
                onPublishPeerSubmission={handlePublishPeerSubmission}
                onSubmitPeerRating={handleSubmitPeerRating}
                onSpeakingPracticeDone={handleSpeakingPracticeDone}
              />
            </Suspense>
          </LazyErrorBoundary>
        )}

        {activeTab === 'vocab' && (
          <LazyErrorBoundary>
            <Suspense fallback={<LazyLoadingFallback />}>
              <VocabSrs
                cards={user.srsCards}
                onRateCard={handleRateSrs}
                onExploreLearn={() => setActiveTab('learn')}
              />
            </Suspense>
          </LazyErrorBoundary>
        )}

        {activeTab === 'radar' && (
          <LazyErrorBoundary>
            <Suspense fallback={<LazyLoadingFallback />}>
              <BandRadar
                user={user}
                onPracticeListeningTrap={(unitId) => {
                  const target = UNIT_MODULES.find((u) => u.id === unitId) || UNIT_MODULES[0];
                  setSelectedUnitId(target.id);
                  setActiveLesson({
                    unit: target,
                    mode: 'listening',
                    initialListeningMode: 'bonus',
                  });
                }}
                onPracticeReadingTrap={(unitId) => {
                  const target = UNIT_MODULES.find((u) => u.id === unitId) || UNIT_MODULES[0];
                  setSelectedUnitId(target.id);
                  setActiveLesson({
                    unit: target,
                    mode: 'reading',
                    initialReadingMode: 'bonus',
                  });
                }}
                onPracticeWritingTrap={(unitId) => {
                  const target = UNIT_MODULES.find((u) => u.id === unitId) || UNIT_MODULES[0];
                  setSelectedUnitId(target.id);
                  setActiveLesson({
                    unit: target,
                    mode: 'writing',
                  });
                }}
                onPracticeSpeakingTrap={(unitId) => {
                  const target = UNIT_MODULES.find((u) => u.id === unitId) || UNIT_MODULES[0];
                  setSelectedUnitId(target.id);
                  setActiveLesson({
                    unit: target,
                    mode: 'speaking',
                  });
                }}
              />
            </Suspense>
          </LazyErrorBoundary>
        )}

        {activeTab === 'profile' && (
          <LazyErrorBoundary>
            <Suspense fallback={<LazyLoadingFallback />}>
              <ProfileHub
                user={user}
                onUpdateSettings={(patch) => setUser((prev) => ({ ...prev, ...patch }))}
                onRunPlacementBoost={(calibratedBand) => {
                  setUser((prev) => {
                    const hasEarned = (skill: SkillId) =>
                      prev.skillBands[skill] > 0 ||
                      Object.values(prev.completedSkillsByUnit).some((u) => (u?.[skill] || 0) > 0);
                    const nextBands: UserProgressState['skillBands'] = {
                      listening: hasEarned('listening') ? prev.skillBands.listening : calibratedBand,
                      reading: hasEarned('reading') ? prev.skillBands.reading : calibratedBand,
                      writing: hasEarned('writing') ? prev.skillBands.writing : Math.max(5.0, calibratedBand - 0.5),
                      speaking: hasEarned('speaking') ? prev.skillBands.speaking : calibratedBand,
                    };
                    return {
                      ...prev,
                      skillBands: nextBands,
                      currentBand: computeOverallBand(nextBands),
                    };
                  });
                  triggerCelebration();
                }}
              />
            </Suspense>
          </LazyErrorBoundary>
        )}
      </main>

      <BottomNav activeTab={activeTab} onSelectTab={setActiveTab} dueVocabCount={dueVocabCount} />

      {streakOpen && (
        <LazyErrorBoundary>
          <Suspense fallback={<LazyLoadingFallback variant="overlay" />}>
            <StreakSheet
              open={streakOpen}
              user={user}
              flameState={flameState}
              justIgnited={justIgnited}
              onClose={() => setStreakOpen(false)}
              onUpdateSettings={(patch) =>
                setUser((prev) => ({
                  ...prev,
                  ...patch,
                  timezone: patch.timezone || prev.timezone || getBrowserTimeZone(),
                }))
              }
            />
          </Suspense>
        </LazyErrorBoundary>
      )}

      {activeLesson && (() => {
        const order: SkillId[] = ['listening', 'reading', 'writing', 'speaking'];
        const labels: Record<SkillId, string> = {
          listening: 'Listening Studio',
          reading: 'Reading Lab',
          writing: 'Writing Clinic',
          speaking: 'Speaking Arena',
        };
        const uMap = user.completedSkillsByUnit[activeLesson.unit.id] || {
          listening: 0,
          reading: 0,
          writing: 0,
          speaking: 0,
        };
        const doneCount = order.filter((s) => (uMap[s] || 0) >= 100).length;
        const nextId = order.find((s) => s !== activeLesson.mode && (uMap[s] || 0) < 100);
        return (
          <LazyErrorBoundary>
            <Suspense fallback={<LazyLoadingFallback variant="overlay" />}>
              <LessonModal
                key={`${activeLesson.unit.id}-${activeLesson.mode}-${activeLesson.initialListeningMode || activeLesson.initialReadingMode || 'core'}`}
                unit={activeLesson.unit}
                mode={activeLesson.mode}
                initialListeningMode={activeLesson.initialListeningMode}
                initialReadingMode={activeLesson.initialReadingMode}
                completedSkillsCount={doneCount}
                nextSkill={nextId ? { id: nextId, label: labels[nextId] } : null}
                srsCards={user.srsCards}
                earnedBonusKeys={
                  Array.isArray(user.meta?.bonusHits) ? (user.meta.bonusHits as string[]) : []
                }
                telegramId={user.telegramUserId || 'local-learner'}
                userMeta={user.meta}
                alreadyMastered={Boolean(
                  activeLesson.mode !== 'checkpoint' && (uMap[activeLesson.mode] || 0) >= 100
                )}
                onRecordTrap={handleRecordListeningTrap}
                onRecordReadingTrap={handleRecordReadingTrap}
                onRecordWritingTrap={handleRecordWritingTrap}
                onRecordSpeakingTrap={handleRecordSpeakingTrap}
                onBonusXpEarned={handleBonusXpEarned}
                onInfiniteSprintComplete={handleInfiniteSprintComplete}
                onSaveToSrs={handleSaveToSrs}
                onClose={() => setActiveLesson(null)}
                onComplete={handleLessonComplete}
              />
            </Suspense>
          </LazyErrorBoundary>
        );
      })()}
    </div>
  );
}
