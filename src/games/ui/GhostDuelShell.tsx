// Isolated Ghost Duel Shell (Phase B.2 — 2-Stage Zero-AI Async PvP)
// - ZERO WebRTC, ZERO VoiceGlassDock, ZERO room creation
// - Stage 1: Same-Topic Ghost Race w/ GhostPaceRibbon (typingCurve replay, zero spoiler)
// - Stage 2: Answer Ghost's Real Question (Pinned Question + TTS + auditTurnAsync v4 Worker)
// - Stage 3: Reuses MatchFinishView (You vs {Name}'s Ghost) w/ 5/day cap & Est. Band update
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, LazyMotion, MotionConfig, domAnimation } from 'framer-motion';
import { Ghost, X } from 'lucide-react';
import { useTelegramBackButton } from '../../lib/telegramNative';
import { settleGhostDuel, submitShadowRecovery } from '../core/roomClient';
import { AnswererStageView } from '../cartridges/vox-duel/AnswererStageView';
import { AskerStageView } from '../cartridges/vox-duel/AskerStageView';
import { GhostPaceRibbon } from '../cartridges/vox-duel/GhostPaceRibbon';
import { MatchFinishView } from '../cartridges/vox-duel/MatchFinishView';
import { auditTurnAsync, warmVoxAuditWorker } from '../cartridges/vox-duel/auditContract';
import { tokenizeWords } from '../cartridges/vox-duel/grammarAudit';
import { getPaceDurations } from '../cartridges/vox-duel/matchConfig';
import { extractTurnSkillSignals } from '../cartridges/vox-duel/shadowClient';
import { getTopicById, pickRoundTopic } from '../cartridges/vox-duel/topicDeck';
import { startVoxVoiceCapture, type VoiceCaptureController } from '../cartridges/vox-duel/voiceCapture';
import type {
  GamePlayerIdentity,
  GameProfile,
  GhostTapeRecord,
  MatchSettlementResult,
} from '../core/types';
import type {
  AcousticMetricsInput,
  AnswerAuditResult,
  AskerAuditResult,
  VoxPhase,
  VoxRoundScore,
} from '../cartridges/vox-duel/types';

const EMPTY_ACOUSTIC: AcousticMetricsInput = {
  durationSec: 0,
  activeSpeechSec: 0,
  voicedSec: 0,
  longPauseCount: 0,
  pauseRatio: 1,
  avgRmsDbfs: -65,
  peakRms: 0,
  estimatedSyllables: 0,
  pitchF0Samples: [],
};

interface GhostDuelShellProps {
  ghost: GhostTapeRecord;
  currentUser: GamePlayerIdentity;
  onProfileUpdated?: (profile: GameProfile) => void;
  onRematchGhost: () => void;
  onClose: () => void;
}

export function GhostDuelShell({
  ghost,
  currentUser,
  onProfileUpdated,
  onRematchGhost,
  onClose,
}: GhostDuelShellProps) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useTelegramBackButton(true, () => onCloseRef.current());

  const topic = useMemo(
    () => getTopicById(ghost.topicId) || pickRoundTopic(1337, 0),
    [ghost.topicId]
  );
  const paceDurations = useMemo(
    () => getPaceDurations(ghost.paceMode),
    [ghost.paceMode]
  );
  const writeTotalSec = paceDurations.writeSec;
  const speakTotalSec = paceDurations.speakSec;

  const [phase, setPhase] = useState<VoxPhase>('ASKER_WRITE');
  const [questionText, setQuestionText] = useState('');
  const [answerText, setAnswerText] = useState('');
  const [timeLeftSec, setTimeLeftSec] = useState(writeTotalSec);
  const [phaseStartedAt, setPhaseStartedAt] = useState(() => Date.now());
  const [phaseEndsAt, setPhaseEndsAt] = useState(() => Date.now() + writeTotalSec * 1000);
  const [pasteWarning, setPasteWarning] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordElapsedSec, setRecordElapsedSec] = useState(0);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [micError, setMicError] = useState<string | null>(null);

  const [askerAudit, setAskerAudit] = useState<AskerAuditResult | null>(null);
  const [answerAudit, setAnswerAudit] = useState<AnswerAuditResult | null>(null);
  const [settlement, setSettlement] = useState<MatchSettlementResult | null>(null);
  const [settling, setSettling] = useState(false);

  const attemptIdRef = useRef(`gd_${ghost.tapeId}_${Date.now()}`);
  const matchStartedAtRef = useRef(Date.now());
  const writeRemainingRef = useRef(writeTotalSec);
  const captureRef = useRef<VoiceCaptureController | null>(null);
  const questionRef = useRef('');
  questionRef.current = questionText;
  const answerRef = useRef('');
  answerRef.current = answerText;
  const askerAuditRef = useRef<AskerAuditResult | null>(null);
  askerAuditRef.current = askerAudit;
  const settleStartedRef = useRef(false);

  const getLiveLevel = useCallback(() => captureRef.current?.getLiveLevel() ?? 0, []);

  // Pre-warm On-Device Web Worker v4 + strict mic cleanup on unmount
  useEffect(() => {
    warmVoxAuditWorker();
    return () => {
      captureRef.current?.cancel();
      captureRef.current = null;
    };
  }, []);

  const flashPasteWarning = useCallback((msg: string) => {
    setPasteWarning(msg);
    window.setTimeout(() => setPasteWarning(null), 2400);
  }, []);

  const runAskerAudit = useCallback(
    async (transcript: string, metrics: AcousticMetricsInput) => {
      setPhase('ASKER_AUDIT');
      const res = await auditTurnAsync({
        contractVersion: '1.0',
        lang: 'en',
        role: 'asker',
        topic,
        writtenText: questionRef.current,
        spokenText: transcript,
        acoustics: metrics,
        writeRemainingSec: writeRemainingRef.current,
        writeTotalSec,
      });
      const turnSkills = extractTurnSkillSignals(res);
      const verdict: AskerAuditResult = {
        ...res.rawAskerAudit!,
        engine: res.engine,
        coherenceProbability: res.coherenceProbability,
        turnSkills,
      };
      askerAuditRef.current = verdict;
      setAskerAudit(verdict);
      setPhase('ASKER_VERDICT');
    },
    [topic, writeTotalSec]
  );

  const runAnswererAudit = useCallback(
    async (transcript: string, metrics: AcousticMetricsInput) => {
      setPhase('ANSWERER_AUDIT');
      const res = await auditTurnAsync({
        contractVersion: '1.0',
        lang: 'en',
        role: 'answerer',
        topic,
        questionContext: ghost.payload.asker.questionClean,
        writtenText: answerRef.current,
        spokenText: transcript,
        acoustics: metrics,
        writeRemainingSec: writeRemainingRef.current,
        writeTotalSec,
      });
      const turnSkills = extractTurnSkillSignals(res);
      const verdict: AnswerAuditResult = {
        ...res.rawAnswerAudit!,
        engine: res.engine,
        coherenceProbability: res.coherenceProbability,
        turnSkills,
      };
      setAnswerAudit(verdict);
      setPhase('ANSWERER_VERDICT');
    },
    [topic, ghost.payload.asker.questionClean, writeTotalSec]
  );

  const lockActiveWrite = useCallback(() => {
    const isAsker = phase === 'ASKER_WRITE';
    const text = isAsker ? questionRef.current : answerRef.current;
    writeRemainingRef.current = Math.max(0, Math.ceil((phaseEndsAt - Date.now()) / 1000));
    const words = tokenizeWords(text);
    if (words.length < 3) {
      if (isAsker) runAskerAudit('', EMPTY_ACOUSTIC);
      else runAnswererAudit('', EMPTY_ACOUSTIC);
      return;
    }
    setLiveTranscript('');
    setRecordElapsedSec(0);
    setMicError(null);
    setTimeLeftSec(speakTotalSec);
    setPhaseStartedAt(Date.now());
    setPhaseEndsAt(Date.now() + speakTotalSec * 1000);
    setPhase(isAsker ? 'ASKER_SPEAK' : 'ANSWERER_SPEAK');
  }, [phase, phaseEndsAt, speakTotalSec, runAskerAudit, runAnswererAudit]);

  const stopAndScore = useCallback(async () => {
    const isAsker = phase === 'ASKER_SPEAK';
    const ctrl = captureRef.current;
    if (!ctrl) {
      if (isAsker) runAskerAudit(liveTranscript, EMPTY_ACOUSTIC);
      else runAnswererAudit(liveTranscript, EMPTY_ACOUSTIC);
      return;
    }
    captureRef.current = null;
    setIsRecording(false);
    const captured = await ctrl.stop();
    if (isAsker) runAskerAudit(captured.transcript, captured.metrics);
    else runAnswererAudit(captured.transcript, captured.metrics);
  }, [phase, liveTranscript, runAskerAudit, runAnswererAudit]);

  const handleToggleRecord = useCallback(async () => {
    if (isRecording) {
      await stopAndScore();
      return;
    }
    setMicError(null);
    setLiveTranscript('');
    setRecordElapsedSec(0);
    setIsRecording(true);
    try {
      const ctrl = await startVoxVoiceCapture({
        maxDurationSec: speakTotalSec,
        cloneLocalMicTrack: () => null,
        onTick: (snap) => {
          setRecordElapsedSec(snap.elapsedSec);
          setLiveTranscript(snap.liveTranscript);
        },
      });
      captureRef.current = ctrl;
    } catch {
      setIsRecording(false);
      setMicError('Microphone unavailable — scoring text only.');
    }
  }, [isRecording, speakTotalSec, stopAndScore]);

  // Countdown timer for write/speak stages
  useEffect(() => {
    if (
      phase !== 'ASKER_WRITE' &&
      phase !== 'ASKER_SPEAK' &&
      phase !== 'ANSWERER_WRITE' &&
      phase !== 'ANSWERER_SPEAK'
    ) {
      return;
    }
    const id = window.setInterval(() => {
      const rem = Math.max(0, Math.ceil((phaseEndsAt - Date.now()) / 1000));
      setTimeLeftSec(rem);
      if (rem <= 0) {
        window.clearInterval(id);
        if (phase === 'ASKER_WRITE' || phase === 'ANSWERER_WRITE') lockActiveWrite();
        else stopAndScore();
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [phase, phaseEndsAt, lockActiveWrite, stopAndScore]);

  const startStage2Answer = useCallback(() => {
    setAnswerText('');
    setAnswerAudit(null);
    setLiveTranscript('');
    setRecordElapsedSec(0);
    setMicError(null);
    setTimeLeftSec(writeTotalSec);
    setPhaseStartedAt(Date.now());
    setPhaseEndsAt(Date.now() + writeTotalSec * 1000);
    setPhase('ANSWERER_WRITE');
  }, [writeTotalSec]);

  // Settle Ghost Duel on entering MATCH_SUMMARY
  useEffect(() => {
    if (phase !== 'MATCH_SUMMARY' || settleStartedRef.current) return;
    settleStartedRef.current = true;
    captureRef.current?.cancel();
    captureRef.current = null;
    setSettling(true);

    const durationSec = Math.max(5, Math.round((Date.now() - matchStartedAtRef.current) / 1000));
    settleGhostDuel({
      tapeId: ghost.tapeId,
      attemptId: attemptIdRef.current,
      paceMode: ghost.paceMode,
      durationSec,
      myAskerScore: askerAudit?.overallScore ?? 0,
      myAnswererScore: answerAudit?.overallScore ?? 0,
      myAskerWpm: askerAudit?.acoustic.wpm ?? 0,
      myAnswererWpm: answerAudit?.acoustic.wpm ?? 0,
      myQuestionText: questionText,
      myAnswerText: answerText,
      ghostTotalScore: ghost.totalScore,
      askerSkills: askerAudit?.turnSkills,
      answererSkills: answerAudit?.turnSkills,
    })
      .then((res) => {
        if (res.gameProfile) onProfileUpdated?.(res.gameProfile);
        setSettlement({
          ok: res.ok,
          alreadySettled: res.alreadySettled,
          soloMode: false,
          roomCode: `GHOST`,
          tokensAwarded: res.tokensAwarded,
          xpAwarded: res.xpAwarded,
          prevBand: res.prevBand,
          estimatedBand: res.estimatedBand,
          bandDelta: res.bandDelta,
          gameProfile: res.gameProfile,
        });
      })
      .finally(() => setSettling(false));
  }, [phase, ghost, askerAudit, answerAudit, questionText, answerText, onProfileUpdated]);

  const myTotal = (askerAudit?.overallScore ?? 0) + (answerAudit?.overallScore ?? 0);
  const ghostRunningTotal =
    phase === 'ASKER_VERDICT'
      ? ghost.askerScore
      : phase === 'ANSWERER_VERDICT' || phase === 'MATCH_SUMMARY'
      ? ghost.totalScore
      : ghost.askerScore;

  const scoreboard = useMemo(
    () => ({
      myLabel: 'You',
      myTotal,
      oppLabel: `${ghost.ownerDisplayName.split(' ')[0]} Ghost`,
      oppTotal: ghostRunningTotal,
    }),
    [myTotal, ghost.ownerDisplayName, ghostRunningTotal]
  );

  const roundScores: VoxRoundScore[] = [
    {
      round: 1,
      topicId: topic.id,
      topicTitle: `${topic.title} (vs Ghost)`,
      askerUserId: currentUser.telegramId,
      answererUserId: ghost.ownerUserId,
      askerScore: askerAudit?.overallScore ?? 0,
      answererScore: answerAudit?.overallScore ?? 0,
      questionText: askerAudit?.writing.suggestedUpgrade || questionText,
      answerText,
    },
  ];

  const myParticipant = {
    userId: currentUser.telegramId,
    displayName: currentUser.displayName,
    avatarUrl: currentUser.photoUrl,
    role: 'host' as const,
    status: 'joined' as const,
    score: myTotal,
    timeMs: 0,
    accuracyPct: 0,
    payload: {},
    submittedAt: null,
  };
  const ghostParticipant = {
    userId: ghost.ownerUserId,
    displayName: `${ghost.ownerDisplayName} (Ghost)`,
    avatarUrl: ghost.ownerAvatarUrl,
    role: 'guest' as const,
    status: 'submitted' as const,
    score: ghost.totalScore,
    timeMs: 0,
    accuracyPct: 0,
    payload: {},
    submittedAt: ghost.createdAt,
  };

  return (
    <div className="fixed inset-0 z-40 bg-[#F8FAFC] flex flex-col">
      {/* Compact Header (ZERO VoiceGlassDock) */}
      <header className="px-3.5 pt-2.5 pb-2 bg-white/90 backdrop-blur-xl border-b border-slate-900/8 flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={onClose}
          className="w-8 h-8 rounded-full bg-[#F1F5F9] border border-[#E2E8F0] flex items-center justify-center text-[#334155]"
          aria-label="Exit Ghost Duel"
        >
          <X className="w-4 h-4" />
        </button>
        <div className="text-center min-w-0">
          <p className="text-xs font-black text-[#0F172A] truncate inline-flex items-center gap-1">
            <Ghost className="w-3.5 h-3.5 text-[#0284C7]" />
            <span>Ghost Duel · {ghost.ownerDisplayName}</span>
          </p>
          <p className="text-[10px] font-bold text-[#64748B]">
            {phase.startsWith('ASKER')
              ? 'Stage 1/2 · Same-Topic Race'
              : phase.startsWith('ANSWERER')
              ? 'Stage 2/2 · Answer Ghost Question'
              : 'Duel Complete'}
          </p>
        </div>
        <span className="px-2 py-0.5 rounded-full bg-[#F0F9FF] border border-[#BAE6FD] text-[9.5px] font-black text-[#0369A1] shrink-0">
          Band {Number(ghost.ownerEstimatedBand || 6.0).toFixed(1)}
        </span>
      </header>

      <main className="flex-1 overflow-y-auto px-3.5 py-2.5 max-w-md w-full mx-auto space-y-2.5">
        {phase === 'ASKER_WRITE' && (
          <GhostPaceRibbon
            ghostName={ghost.ownerDisplayName.split(' ')[0]}
            typingCurve={ghost.payload.asker.typingCurve}
            writeMs={ghost.payload.asker.writeMs}
            targetScore={ghost.askerScore}
            startedAt={phaseStartedAt}
          />
        )}

        <LazyMotion features={domAnimation}>
          <MotionConfig reducedMotion="user">
            <AnimatePresence mode="wait">
              {phase === 'MATCH_SUMMARY' ? (
                <MatchFinishView
                  key="ghost-finish"
                  isSolo={false}
                  currentUserId={currentUser.telegramId}
                  myParticipant={myParticipant}
                  opponent={ghostParticipant}
                  myTotal={myTotal}
                  oppTotal={ghost.totalScore}
                  myAvgAccuracy={
                    askerAudit && answerAudit
                      ? Math.round((askerAudit.writing.score + answerAudit.writing.score) / 2)
                      : 0
                  }
                  oppAvgAccuracy={Math.round((ghost.askerScore + ghost.answererScore) / 2)}
                  myAvgWpm={
                    askerAudit && answerAudit
                      ? Math.round((askerAudit.acoustic.wpm + answerAudit.acoustic.wpm) / 2)
                      : 0
                  }
                  oppAvgWpm={Math.round(
                    (ghost.payload.asker.wpm + ghost.payload.answerer.wpm) / 2
                  )}
                  myRoundsWon={myTotal > ghost.totalScore ? 1 : 0}
                  oppRoundsWon={myTotal < ghost.totalScore ? 1 : 0}
                  roundScores={roundScores}
                  config={{ totalRounds: 1, roleMode: 'one_by_one', paceMode: ghost.paceMode }}
                  settlement={settlement}
                  settling={settling}
                  onRematchSameRules={onRematchGhost}
                  onBackToArena={onClose}
                />
              ) : phase.startsWith('ASKER') ? (
                <AskerStageView
                  key="ghost-asker"
                  round={1}
                  totalRounds={1}
                  scoreboard={scoreboard}
                  phase={phase}
                  topic={topic}
                  timeLeftSec={timeLeftSec}
                  writeTotalSec={writeTotalSec}
                  speakTotalSec={speakTotalSec}
                  questionText={questionText}
                  pasteWarning={pasteWarning}
                  isRecording={isRecording}
                  recordElapsedSec={recordElapsedSec}
                  getLiveLevel={getLiveLevel}
                  liveTranscript={liveTranscript}
                  micError={micError}
                  auditResult={askerAudit}
                  opponentName={`${ghost.ownerDisplayName}'s Ghost`}
                  completeLabel="Stage 2: Answer Ghost's Question"
                  shadowRecovery={{
                    enabled: true,
                    onRecover: async (payload) => {
                      const res = await submitShadowRecovery({
                        roomCode: `GHOST_${ghost.tapeId.slice(-8)}`,
                        round: 1,
                        role: 'asker',
                        expectedText: payload.expectedText,
                        spokenText: payload.spokenText,
                        skills: payload.skills,
                      });
                      if (res.gameProfile) onProfileUpdated?.(res.gameProfile);
                      return res;
                    },
                  }}
                  onChangeQuestion={setQuestionText}
                  onPasteBlocked={() => flashPasteWarning('Pasting is disabled — type your own question.')}
                  onLockQuestion={lockActiveWrite}
                  onToggleRecord={handleToggleRecord}
                  onCompleteTurn={startStage2Answer}
                />
              ) : (
                <AnswererStageView
                  key="ghost-answerer"
                  round={1}
                  totalRounds={1}
                  scoreboard={scoreboard}
                  phase={phase}
                  topic={topic}
                  questionToAnswer={ghost.payload.asker.questionClean}
                  askerLabel={`${ghost.ownerDisplayName}'s Ghost`}
                  askerUserId={ghost.ownerUserId}
                  askerAvatarUrl={ghost.ownerAvatarUrl}
                  timeLeftSec={timeLeftSec}
                  writeTotalSec={writeTotalSec}
                  speakTotalSec={speakTotalSec}
                  answerText={answerText}
                  pasteWarning={pasteWarning}
                  isRecording={isRecording}
                  recordElapsedSec={recordElapsedSec}
                  getLiveLevel={getLiveLevel}
                  liveTranscript={liveTranscript}
                  micError={micError}
                  auditResult={answerAudit}
                  watcherName={null}
                  completeLabel="View Ghost Duel Result"
                  shadowRecovery={{
                    enabled: true,
                    onRecover: async (payload) => {
                      const res = await submitShadowRecovery({
                        roomCode: `GHOST_${ghost.tapeId.slice(-8)}`,
                        round: 1,
                        role: 'answerer',
                        expectedText: payload.expectedText,
                        spokenText: payload.spokenText,
                        skills: payload.skills,
                      });
                      if (res.gameProfile) onProfileUpdated?.(res.gameProfile);
                      return res;
                    },
                  }}
                  onChangeAnswer={setAnswerText}
                  onPasteBlocked={() => flashPasteWarning('Pasting is disabled — type your own answer.')}
                  onLockAnswer={lockActiveWrite}
                  onToggleRecord={handleToggleRecord}
                  onCompleteTurn={() => setPhase('MATCH_SUMMARY')}
                />
              )}
            </AnimatePresence>
          </MotionConfig>
        </LazyMotion>
      </main>
    </div>
  );
}
