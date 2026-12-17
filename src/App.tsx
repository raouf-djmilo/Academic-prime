import React, { useEffect, useRef, useState } from 'react';
import { DEFAULT_USER_STATE, UNIT_MODULES } from './data/ieltsCurriculum';
import { PeerSpeakingSubmission, SkillId, SrsCard, TabId, UnitModule, UserProgressState } from './types/ielts';
import {
  bootstrapTelegramProfile,
  callServerlessEndpoint,
  flushPendingProfileSync,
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
import { TopHud } from './components/TopHud';
import { BottomNav } from './components/BottomNav';
import { LearnHub } from './components/LearnHub';
import { LessonCompletionResult, LessonModal } from './components/LessonModal';
import { SpeakClub } from './components/SpeakClub';
import { VocabSrs } from './components/VocabSrs';
import { BandRadar } from './components/BandRadar';
import { ProfileHub } from './components/ProfileHub';
import { ConfettiBurst } from './components/TactileIcons';

export default function App() {
  const [user, setUser] = useState<UserProgressState>(() => loadUserStateLocal(DEFAULT_USER_STATE));
  const [activeTab, setActiveTab] = useState<TabId>('learn');
  const [selectedUnitId, setSelectedUnitId] = useState<string>(UNIT_MODULES[0].id);
  const [activeLesson, setActiveLesson] = useState<{ unit: UnitModule; mode: SkillId | 'checkpoint' } | null>(null);
  const [confettiBurst, setConfettiBurst] = useState(false);
  const skipFirstSyncRef = useRef(true);

  useTelegramBackButton(Boolean(activeLesson), () => setActiveLesson(null));

  useEffect(() => {
    initTelegramNative();
    const cleanupFreeze = installVisibilityFreeze(() => {
      window.speechSynthesis?.cancel();
      flushPendingProfileSync();
    });

    let cancelled = false;
    bootstrapTelegramProfile(loadUserStateLocal(DEFAULT_USER_STATE))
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
    user.energyBolts,
    user.nativeLang,
    user.targetTrack,
    user.skillBands,
    user.completedSkillsByUnit,
    user.completedCheckpoints,
    user.srsCards,
  ]);

  const triggerCelebration = () => {
    setConfettiBurst(true);
    window.setTimeout(() => setConfettiBurst(false), 1200);
  };

  const handleLessonComplete = (result: LessonCompletionResult) => {
    setUser((prev) => {
      const nextSkillsByUnit = { ...prev.completedSkillsByUnit };
      const unitMap = { ...(nextSkillsByUnit[result.unitId] || { listening: 0, reading: 0, writing: 0, speaking: 0 }) };

      const nextSkillBands = { ...prev.skillBands };
      const nextCheckpoints = { ...prev.completedCheckpoints };

      if (result.mode === 'checkpoint') {
        nextCheckpoints[result.unitId] = true;
      } else {
        unitMap[result.mode] = 100;
        nextSkillsByUnit[result.unitId] = unitMap;
        nextSkillBands[result.mode] = Math.min(9.0, roundIeltsBand(nextSkillBands[result.mode] + 0.5));
      }

      const avgBand = roundIeltsBand(
        (nextSkillBands.listening +
          nextSkillBands.reading +
          nextSkillBands.writing +
          nextSkillBands.speaking) /
          4
      );

      const nextBand =
        result.mode === 'checkpoint'
          ? Math.min(9.0, Math.max(avgBand, roundIeltsBand(prev.currentBand + 0.5)))
          : Math.max(prev.currentBand, avgBand);

      return {
        ...prev,
        xp: prev.xp + result.xpEarned,
        energyBolts: prev.energyBolts + (result.mode === 'checkpoint' ? 10 : 2),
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
    }).catch(() => {});

    setActiveLesson(null);
    triggerCelebration();
  };

  const handleRateSrs = (cardId: string, rating: 'again' | 'good' | 'easy') => {
    setUser((prev) => ({
      ...prev,
      xp: prev.xp + (rating === 'again' ? 2 : 5),
      srsCards: prev.srsCards.map((c) => (c.id === cardId ? scheduleSrsCard(c, rating) : c)),
    }));
    callServerlessEndpoint('reviewSrsCard', { cardId, rating }).catch(() => {});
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
      return {
        ...prev,
        xp: prev.xp + 5,
        srsCards: [newCard, ...prev.srsCards],
      };
    });
    callServerlessEndpoint('saveSrsWord', { word: entry.word, card: newCard }).catch(() => {});
  };

  const handlePublishPeerSubmission = (sub: PeerSpeakingSubmission, boltCost: number) => {
    setUser((prev) => ({
      ...prev,
      energyBolts: Math.max(0, prev.energyBolts - boltCost),
      xp: prev.xp + 25,
      peerSubmissions: [sub, ...prev.peerSubmissions],
    }));
    callServerlessEndpoint('publishSpeakingPeer', {
      topic: sub.topic,
      prompt: sub.prompt,
      durationSec: sub.durationSec,
      wpm: sub.wpm,
      pauseRatio: sub.pauseRatio,
      snippet: sub.transcriptSnippet,
      boltCost,
    }).catch(() => {});
    triggerCelebration();
  };

  const handleSubmitPeerRating = (submissionId: string, score: number) => {
    setUser((prev) => ({
      ...prev,
      energyBolts: prev.energyBolts + 3,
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
    }));
    callServerlessEndpoint('submitPeerReview', { submissionId, score }).catch(() => {});
  };

  const handleSpeakingPracticeDone = (estimatedBand: number) => {
    setUser((prev) => {
      const nextSpeaking = Math.max(prev.skillBands.speaking, estimatedBand);
      const nextSkills = { ...prev.skillBands, speaking: nextSpeaking };
      const overall = roundIeltsBand(
        (nextSkills.listening + nextSkills.reading + nextSkills.writing + nextSkills.speaking) / 4
      );
      return {
        ...prev,
        skillBands: nextSkills,
        currentBand: Math.max(prev.currentBand, overall),
      };
    });
  };

  const dueVocabCount = user.srsCards.filter((c) => c.dueAt <= Date.now()).length;

  return (
    <div className="min-h-screen canvas-dots flex flex-col">
      <ConfettiBurst active={confettiBurst} />

      <TopHud
        user={user}
        onOpenBandRadar={() => setActiveTab('radar')}
        onOpenProfile={() => setActiveTab('profile')}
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
          <SpeakClub
            user={user}
            onPublishPeerSubmission={handlePublishPeerSubmission}
            onSubmitPeerRating={handleSubmitPeerRating}
            onSpeakingPracticeDone={handleSpeakingPracticeDone}
          />
        )}

        {activeTab === 'vocab' && <VocabSrs cards={user.srsCards} onRateCard={handleRateSrs} />}

        {activeTab === 'radar' && <BandRadar user={user} />}

        {activeTab === 'profile' && (
          <ProfileHub
            user={user}
            onUpdateSettings={(patch) => setUser((prev) => ({ ...prev, ...patch }))}
            onRunPlacementBoost={(calibratedBand) => {
              setUser((prev) => ({
                ...prev,
                currentBand: calibratedBand,
                skillBands: {
                  listening: calibratedBand,
                  reading: calibratedBand,
                  writing: Math.max(5.0, calibratedBand - 0.5),
                  speaking: calibratedBand,
                },
              }));
              triggerCelebration();
            }}
          />
        )}
      </main>

      <BottomNav activeTab={activeTab} onSelectTab={setActiveTab} dueVocabCount={dueVocabCount} />

      {activeLesson && (
        <LessonModal
          unit={activeLesson.unit}
          mode={activeLesson.mode}
          onClose={() => setActiveLesson(null)}
          onComplete={handleLessonComplete}
        />
      )}
    </div>
  );
}
