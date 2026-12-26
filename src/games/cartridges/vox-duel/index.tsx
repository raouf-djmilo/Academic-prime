// Isolated VoxDuel Cartridge — Revision 26
// - Owner Match Config: totalRounds (1|2|4|6), roleMode (one_by_one|random), paceMode (classic|blitz)
// - Lazy Framer Motion (LazyMotion + domAnimation + reducedMotion="user")
// - 6 High-Craft Liquid Glass Screens: RoundIntroView (3D flip + Topic Reel), AskerStageView,
//   AnswererStageView, WatcherStageView, RoundVerdictView, MatchFinishView
// - Atomic Idempotent Match Settlement via settleGameMatch() -> live profile refresh
// - Strict hardware mic cleanup on stop, phase exit, and unmount
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, LazyMotion, MotionConfig, domAnimation } from 'framer-motion';
import type { GameCartridgeProps, MatchSettlementResult } from '../../core/types';
import {
  advanceGameTurnOnTimeout,
  getGameRoom,
  settleGameMatch,
  submitShadowRecovery,
  syncGameTurnState,
} from '../../core/roomClient';
import { useVoiceSession } from '../../voice/VoiceSessionProvider';
import { AnswererStageView } from './AnswererStageView';
import { AskerStageView } from './AskerStageView';
import { MatchFinishView } from './MatchFinishView';
import { RoundClashView } from './RoundClashView';
import { ROUND_INTRO_MS, RoundIntroView } from './RoundIntroView';
import { WatcherStageView } from './WatcherStageView';
import { auditTurnAsync, type TaskSpec } from './auditContract';
import { extractTurnSkillSignals } from './shadowClient';
import { tokenizeWords } from './textUtils';
import { useVoxLiveSync } from './liveSyncBridge';
import {
  ROUND_CLASH_MS,
  VERDICT_HOLD_MS,
  WATCHER_TIMEOUT_GRACE_MS,
  canUserEditPhase,
  resolveActiveUserId,
  resolveRoundClashWinner,
  shouldAcceptEpochPacket,
  type LockstepStateSnapshot,
} from './lockstepFsm';
import {
  getPaceDurations,
  normalizeVoxMatchConfig,
  resolveRoundAskerUserId,
} from './matchConfig';
import {
  getManifestAskerId,
  getManifestTopicId,
  type MatchManifest,
} from './roleEngine';
import { getTopicById, loadTopics500Lazy, pickRoundTopic } from './topicDeck';
import {
  isCapturedAudioValid,
  startVoxVoiceCapture,
  type VoiceCaptureController,
} from './voiceCapture';
import type {
  AcousticMetricsInput,
  AnswerAuditResult,
  AskerAuditResult,
  TopicCard,
  VoxPhase,
  VoxRoundScore,
  VoxSyncPacket,
} from './types';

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

export default function VoxDuelCartridge({ sdk }: GameCartridgeProps) {
  const { cloneLocalMicTrack, setListeningClipActive } = useVoiceSession();
  const participantIds = useMemo(
    () => sdk.room.participants.map((p) => p.userId),
    [sdk.room.participants]
  );
  const isSolo = participantIds.length <= 1;

  const matchConfig = useMemo(
    () => normalizeVoxMatchConfig(sdk.room.config),
    [sdk.room.config]
  );
  const paceDurations = useMemo(
    () => getPaceDurations(matchConfig.paceMode),
    [matchConfig.paceMode]
  );
  const writeTotalSec = paceDurations.writeSec;
  const speakTotalSec = paceDurations.speakSec;
  const effectiveTotalRounds =
    isSolo && !sdk.room.config?.soloConfigured ? 1 : matchConfig.totalRounds;

  const myParticipant = useMemo(
    () => sdk.room.participants.find((p) => p.userId === sdk.currentUser.telegramId) || null,
    [sdk.room.participants, sdk.currentUser.telegramId]
  );
  const opponent = useMemo(
    () => sdk.room.participants.find((p) => p.userId !== sdk.currentUser.telegramId) || null,
    [sdk.room.participants, sdk.currentUser.telegramId]
  );
  const otherId = opponent?.userId || sdk.currentUser.telegramId;

  const matchManifest = useMemo(
    () => (sdk.room.config?.manifest as MatchManifest | undefined) || null,
    [sdk.room.config?.manifest]
  );

  const [round, setRound] = useState<number>(1);
  const [phase, setPhase] = useState<VoxPhase>('COIN_FLIP');
  const [topic, setTopic] = useState<TopicCard>(() => {
    const manifestTopicId = getManifestTopicId(
      sdk.room.config?.manifest as MatchManifest | undefined,
      1
    );
    return (manifestTopicId && getTopicById(manifestTopicId)) || pickRoundTopic(sdk.room.seed, 0);
  });
  const [phaseEndsAt, setPhaseEndsAt] = useState<number>(() => Date.now() + ROUND_INTRO_MS);
  const [timeLeftSec, setTimeLeftSec] = useState<number>(writeTotalSec);

  const [questionText, setQuestionText] = useState('');
  const [answerText, setAnswerText] = useState('');
  const [isLocked, setIsLocked] = useState(false);
  const [pasteWarning, setPasteWarning] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [silenceAlert, setSilenceAlert] = useState(false);
  const [recordElapsedSec, setRecordElapsedSec] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const [shadowActive, setShadowActive] = useState(false);
  const shadowActiveRef = useRef(false);
  shadowActiveRef.current = shadowActive;

  const [askerAudit, setAskerAudit] = useState<AskerAuditResult | null>(null);
  const [answerAudit, setAnswerAudit] = useState<AnswerAuditResult | null>(null);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditErrorCode, setAuditErrorCode] = useState<string | null>(null);
  const [roundScores, setRoundScores] = useState<VoxRoundScore[]>([]);
  const [settlement, setSettlement] = useState<MatchSettlementResult | null>(null);
  const [settling, setSettling] = useState(false);
  const [verdictCountdownSec, setVerdictCountdownSec] = useState<number | null>(null);

  const getAskerForRound = useCallback(
    (rNum: number) => {
      if (isSolo) return sdk.currentUser.telegramId;
      const fromManifest = getManifestAskerId(matchManifest, rNum);
      if (fromManifest) return fromManifest;
      return resolveRoundAskerUserId(sdk.room.seed, rNum, participantIds, matchConfig.roleMode);
    },
    [isSolo, sdk.currentUser.telegramId, matchManifest, sdk.room.seed, participantIds, matchConfig.roleMode]
  );

  const activeAskerId = getAskerForRound(round);
  const activeAnswererId = isSolo
    ? sdk.currentUser.telegramId
    : activeAskerId === sdk.currentUser.telegramId
    ? otherId
    : sdk.currentUser.telegramId;

  const isMyAskerTurn = isSolo || sdk.currentUser.telegramId === activeAskerId;
  const isMyAnswererTurn = isSolo || sdk.currentUser.telegramId === activeAnswererId;

  const isAnswererPhase =
    phase === 'ANSWERER_WRITE' ||
    phase === 'ANSWERER_SPEAK' ||
    phase === 'ANSWERER_AUDIT' ||
    phase === 'ANSWERER_VERDICT';

  const isActiveActor = isAnswererPhase ? isMyAnswererTurn : isMyAskerTurn;
  const activeUserId = useMemo(
    () => resolveActiveUserId(phase, activeAskerId, activeAnswererId),
    [phase, activeAskerId, activeAnswererId]
  );
  const canEditNow = useMemo(
    () => isSolo || canUserEditPhase(sdk.currentUser.telegramId, activeUserId, phase),
    [isSolo, sdk.currentUser.telegramId, activeUserId, phase]
  );

  const askerParticipant = useMemo(
    () => sdk.room.participants.find((p) => p.userId === activeAskerId) || null,
    [sdk.room.participants, activeAskerId]
  );
  const answererParticipant = useMemo(
    () => sdk.room.participants.find((p) => p.userId === activeAnswererId) || null,
    [sdk.room.participants, activeAnswererId]
  );

  // Active execution timers
  const matchStartedAtRef = useRef(Date.now());
  const writeStartedAtRef = useRef<number | null>(null);
  const totalActiveMsRef = useRef(0);
  const writeRemainingOnLockRef = useRef(0);

  const lastInputTsRef = useRef(Date.now());
  const lastInputLenRef = useRef(0);
  const captureRef = useRef<VoiceCaptureController | null>(null);
  const pendingAuditRef = useRef<{
    role: 'asker' | 'answerer';
    audioBlob: Blob | null;
    audioMimeType: string;
    transcript: string;
    metrics: AcousticMetricsInput;
  } | null>(null);
  const remoteLevelRef = useRef(0);
  const questionTextRef = useRef('');
  questionTextRef.current = questionText;
  const answerTextRef = useRef('');
  answerTextRef.current = answerText;
  const askerAuditRef = useRef<AskerAuditResult | null>(null);
  askerAuditRef.current = askerAudit;
  const previousQuestionsRef = useRef<Set<string>>(new Set());
  const activeTaskSpecRef = useRef<TaskSpec | undefined>(undefined);
  const settleStartedRef = useRef(false);
  const initialLiveState = sdk.room.config?.liveTurnState as Partial<LockstepStateSnapshot> | undefined;
  const matchEpochRef = useRef<number>(
    Math.max(1, Number(initialLiveState?.matchEpoch || 1))
  );
  const handledAutoEpochRef = useRef<number>(0);
  const roundRef = useRef(round);
  roundRef.current = round;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const isRecordingRef = useRef(isRecording);
  isRecordingRef.current = isRecording;
  const answerAuditRef = useRef<AnswerAuditResult | null>(null);
  answerAuditRef.current = answerAudit;

  const getLocalLiveLevel = useCallback(() => captureRef.current?.getLiveLevel() ?? 0, []);
  const getRemoteLiveLevel = useCallback(() => remoteLevelRef.current, []);

  const questionForAnswerer = useMemo(() => {
    if (askerAudit?.writing.suggestedUpgrade) return askerAudit.writing.suggestedUpgrade;
    if (askerAudit?.writing.correctedText) return askerAudit.writing.correctedText;
    return questionText;
  }, [askerAudit, questionText]);

  const recordRoundSnapshot = useCallback(
    (finalAnswerAudit: AnswerAuditResult | null, ansText: string) => {
      const aAudit = askerAuditRef.current;
      const cleanQuestionText =
        aAudit?.writing.suggestedUpgrade ||
        aAudit?.writing.correctedText ||
        questionTextRef.current;
      const snap: VoxRoundScore = {
        round,
        topicId: topic.id,
        topicTitle: topic.title,
        askerUserId: activeAskerId,
        answererUserId: activeAnswererId,
        askerScore: aAudit?.overallScore ?? 0,
        answererScore: finalAnswerAudit?.overallScore ?? 0,
        askerAccuracy: aAudit ? Math.round((aAudit.writing.score + aAudit.voiceMatchPct) / 2) : 0,
        answererAccuracy: finalAnswerAudit
          ? Math.round((finalAnswerAudit.writing.score + finalAnswerAudit.voiceMatchPct) / 2)
          : 0,
        askerWpm: aAudit?.acoustic.wpm ?? 0,
        answererWpm: finalAnswerAudit?.acoustic.wpm ?? 0,
        askerSkills: aAudit?.turnSkills,
        answererSkills: finalAnswerAudit?.turnSkills,
        questionText: cleanQuestionText,
        answerText: ansText,
      };
      setRoundScores((prev) => {
        const filtered = prev.filter((r) => r.round !== round);
        return [...filtered, snap].sort((a, b) => a.round - b.round);
      });
    },
    [round, topic.id, topic.title, activeAskerId, activeAnswererId]
  );

  const handleIncomingPacket = useCallback(
    (_fromUserId: string, packet: VoxSyncPacket) => {
      if (packet.t === 'vox_phase') {
        if (!shouldAcceptEpochPacket(matchEpochRef.current, packet.matchEpoch)) {
          return;
        }
        if (typeof packet.matchEpoch === 'number' && packet.matchEpoch > matchEpochRef.current) {
          matchEpochRef.current = packet.matchEpoch;
        }
        if (packet.round !== roundRef.current) {
          setRound(packet.round);
          setQuestionText(packet.questionText || '');
          setAnswerText(packet.answerText || '');
          setAskerAudit(null);
          setAnswerAudit(null);
          setIsLocked(false);
          setIsRecording(false);
          remoteLevelRef.current = 0;
        }
        const matchedTopic = getTopicById(packet.topicId);
        if (matchedTopic) setTopic(matchedTopic);
        setPhase(packet.phase);
        if (
          (packet.phase === 'COIN_FLIP' ||
            packet.phase === 'ROLE_SWAP' ||
            packet.phase === 'TOPIC_REVEAL') &&
          packet.roundStartedAt &&
          packet.roundStartedAt > 0
        ) {
          // Ensure late-arriving guest sync packets never steal writing seconds
          setPhaseEndsAt(packet.roundStartedAt + ROUND_INTRO_MS);
        } else if (packet.phaseEndsAt > 0) {
          setPhaseEndsAt(packet.phaseEndsAt);
        }
        if (typeof packet.questionText === 'string') setQuestionText(packet.questionText);
        if (typeof packet.answerText === 'string') setAnswerText(packet.answerText);
        if (packet.roundScore) {
          const rs = packet.roundScore;
          setRoundScores((prev) => {
            const filtered = prev.filter((r) => r.round !== rs.round);
            return [...filtered, rs].sort((a, b) => a.round - b.round);
          });
        }
        if (
          packet.phase === 'ASKER_SPEAK' ||
          packet.phase === 'ASKER_AUDIT' ||
          packet.phase === 'ANSWERER_SPEAK' ||
          packet.phase === 'ANSWERER_AUDIT'
        ) {
          setIsLocked(true);
        } else if (packet.phase === 'ANSWERER_WRITE' || packet.phase === 'ASKER_WRITE') {
          setIsLocked(false);
          setRecordElapsedSec(0);
        }
      } else if (packet.t === 'vox_typing') {
        if (packet.role === 'answerer') setAnswerText(packet.text);
        else setQuestionText(packet.text);
        setIsLocked(packet.locked);
      } else if (packet.t === 'vox_speak') {
        setIsRecording(packet.recording);
        remoteLevelRef.current = packet.recording ? packet.liveLevel : 0;
        setRecordElapsedSec(packet.elapsedSec);
      } else if (packet.t === 'vox_verdict') {
        remoteLevelRef.current = 0;
        setIsRecording(false);
        setQuestionText(packet.questionText);
        setAskerAudit(packet.verdict);
        setPhaseEndsAt(Date.now() + VERDICT_HOLD_MS);
        setPhase('ASKER_VERDICT');
      } else if (packet.t === 'vox_answer_verdict') {
        remoteLevelRef.current = 0;
        setIsRecording(false);
        setAnswerText(packet.answerText);
        setAnswerAudit(packet.verdict);
        recordRoundSnapshot(packet.verdict, packet.answerText);
        setPhaseEndsAt(Date.now() + VERDICT_HOLD_MS);
        setPhase('ANSWERER_VERDICT');
      }
    },
    [recordRoundSnapshot]
  );

  const { sendPacket, sendTypingThrottled, isLiveChannelOpen } = useVoxLiveSync(handleIncomingPacket);

  const broadcastPhase = useCallback(
    (
      nextPhase: VoxPhase,
      nextEndsAt: number,
      opts?: {
        nextRound?: number;
        nextTopic?: TopicCard;
        q?: string;
        a?: string;
        roundStartedAt?: number;
        roundScore?: VoxRoundScore | null;
      }
    ) => {
      const rNum = opts?.nextRound ?? roundRef.current;
      const tCard = opts?.nextTopic ?? topic;
      const nextAskerId = getAskerForRound(rNum);
      const nextAnswererId = isSolo
        ? sdk.currentUser.telegramId
        : nextAskerId === sdk.currentUser.telegramId
        ? otherId
        : sdk.currentUser.telegramId;
      const nextActiveUserId = resolveActiveUserId(nextPhase, nextAskerId, nextAnswererId);
      const nextEpoch = matchEpochRef.current + 1;
      matchEpochRef.current = nextEpoch;

      if (opts?.nextRound !== undefined) setRound(opts.nextRound);
      if (opts?.nextTopic) setTopic(opts.nextTopic);
      setPhase(nextPhase);
      setPhaseEndsAt(nextEndsAt);
      if (!isSolo) {
        sendPacket({
          t: 'vox_phase',
          round: rNum,
          phase: nextPhase,
          topicId: tCard.id,
          askerUserId: nextAskerId,
          answererUserId: nextAnswererId,
          activeUserId: nextActiveUserId,
          matchEpoch: nextEpoch,
          questionText: opts?.q,
          answerText: opts?.a,
          roundStartedAt: opts?.roundStartedAt,
          phaseEndsAt: nextEndsAt,
          roundScore: opts?.roundScore ?? null,
          ts: Date.now(),
        });
        // Dual-plane backup: persist monotonic state snapshot to tgcloud in parallel
        syncGameTurnState({
          roomCode: sdk.room.roomCode,
          matchEpoch: nextEpoch,
          round: rNum,
          phase: nextPhase,
          activeUserId: nextActiveUserId,
          topicId: tCard.id,
          askerUserId: nextAskerId,
          answererUserId: nextAnswererId,
          questionText: opts?.q ?? questionTextRef.current,
          answerText: opts?.a ?? answerTextRef.current,
          roundStartedAt: opts?.roundStartedAt,
          phaseEndsAt: nextEndsAt,
          askerScore: askerAuditRef.current?.overallScore ?? null,
          answererScore: answerAuditRef.current?.overallScore ?? null,
        }).catch(() => {});
      }
    },
    [topic, isSolo, sendPacket, getAskerForRound, sdk.currentUser.telegramId, sdk.room.roomCode, otherId]
  );

  // Dual-Plane Recovery & Fallback Polling (catches refresh mid-match or dropped DataChannel)
  useEffect(() => {
    if (isSolo || phase === 'MATCH_SUMMARY') return;
    let active = true;
    let inFlight = false;
    let timerId: number | null = null;
    const scheduleNext = () => {
      if (!active) return;
      const delayMs = isLiveChannelOpen() ? 6000 : 2500;
      timerId = window.setTimeout(() => {
        syncFromServer();
      }, delayMs);
    };
    const syncFromServer = async () => {
      if (!active || inFlight) return;
      if (document.visibilityState !== 'visible') {
        scheduleNext();
        return;
      }
      inFlight = true;
      try {
        const res = await getGameRoom(sdk.room.roomCode);
        if (!active || !res.room?.config?.liveTurnState) return;
        const remote = res.room.config.liveTurnState as LockstepStateSnapshot;
        if (remote.matchEpoch <= matchEpochRef.current) return;
        if (isRecordingRef.current && remote.phase === phaseRef.current) return;
        matchEpochRef.current = remote.matchEpoch;
        if (remote.round && remote.round !== roundRef.current) {
          setRound(remote.round);
        }
        const matchedTopic = getTopicById(remote.topicId);
        if (matchedTopic) setTopic(matchedTopic);
        if (typeof remote.questionText === 'string') setQuestionText(remote.questionText);
        if (typeof remote.answerText === 'string') setAnswerText(remote.answerText);
        if (remote.phaseEndsAt > 0) setPhaseEndsAt(remote.phaseEndsAt);
        setPhase(remote.phase);
      } finally {
        inFlight = false;
        scheduleNext();
      }
    };
    syncFromServer();
    return () => {
      active = false;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [isSolo, isLiveChannelOpen, phase, sdk.room.roomCode]);

  // Lazy-load lightweight 500-topic JSON bank once on mount (zero Worker, zero 80k dict)
  useEffect(() => {
    loadTopics500Lazy().catch(() => {});
  }, []);

  // Strict hardware mic cleanup on unmount
  useEffect(() => {
    const releaseMic = () => {
      captureRef.current?.cancel();
      captureRef.current = null;
      remoteLevelRef.current = 0;
      setListeningClipActive(false);
    };
    sdk.registerCleanup(releaseMic);
    return releaseMic;
  }, [sdk, setListeningClipActive]);

  const runAskerAudit = useCallback(
    async (
      finalTranscript: string,
      metrics: AcousticMetricsInput,
      audioBlob: Blob | null = null,
      audioMimeType = ''
    ) => {
      setAuditError(null);
      setAuditErrorCode(null);
      pendingAuditRef.current = {
        role: 'asker',
        audioBlob,
        audioMimeType,
        transcript: finalTranscript,
        metrics,
      };
      totalActiveMsRef.current += Math.round(Math.max(0, metrics.durationSec) * 1000);
      const res = await auditTurnAsync({
        contractVersion: '1.0',
        lang: 'en',
        role: 'asker',
        topic,
        taskSpec: activeTaskSpecRef.current,
        writtenText: questionTextRef.current,
        spokenText: finalTranscript,
        audioBlob,
        audioMimeType,
        roomCode: sdk.room.roomCode,
        round,
        acoustics: metrics,
        writeRemainingSec: writeRemainingOnLockRef.current,
        writeTotalSec,
      });
      if (!res.ok || res.networkError || !res.rawAskerAudit) {
        setAuditError(res.errorMessage || 'Grading service temporarily unavailable — tap Retry.');
        setAuditErrorCode(res.errorCode || 'ERR_NET');
        return;
      }
      pendingAuditRef.current = null;
      const turnSkills = extractTurnSkillSignals(res);
      const verdict: AskerAuditResult = {
        ...res.rawAskerAudit,
        engine: res.engine,
        coherenceProbability: res.coherenceProbability,
        turnSkills,
      };
      const holdEndsAt = Date.now() + VERDICT_HOLD_MS;
      const nextEpoch = matchEpochRef.current + 1;
      matchEpochRef.current = nextEpoch;
      askerAuditRef.current = verdict;
      setAskerAudit(verdict);
      setPhaseEndsAt(holdEndsAt);
      setPhase('ASKER_VERDICT');
      if (!isSolo) {
        sendPacket({
          t: 'vox_verdict',
          round,
          questionText: questionTextRef.current,
          verdict,
          ts: Date.now(),
        });
        syncGameTurnState({
          roomCode: sdk.room.roomCode,
          matchEpoch: nextEpoch,
          round,
          phase: 'ASKER_VERDICT',
          activeUserId: activeAskerId,
          topicId: topic.id,
          askerUserId: activeAskerId,
          answererUserId: activeAnswererId,
          questionText: verdict.writing.suggestedUpgrade || verdict.writing.correctedText || questionTextRef.current,
          phaseEndsAt: holdEndsAt,
          askerScore: verdict.overallScore,
        }).catch(() => {});
      }
      sdk.audio.playTone(verdict.overallScore >= 70 ? 660 : 390, 110);
    },
    [topic, writeTotalSec, isSolo, sendPacket, round, sdk.audio, sdk.room.roomCode, activeAskerId, activeAnswererId]
  );

  const runAnswererAudit = useCallback(
    async (
      finalTranscript: string,
      metrics: AcousticMetricsInput,
      audioBlob: Blob | null = null,
      audioMimeType = ''
    ) => {
      setAuditError(null);
      setAuditErrorCode(null);
      pendingAuditRef.current = {
        role: 'answerer',
        audioBlob,
        audioMimeType,
        transcript: finalTranscript,
        metrics,
      };
      totalActiveMsRef.current += Math.round(Math.max(0, metrics.durationSec) * 1000);
      const res = await auditTurnAsync({
        contractVersion: '1.0',
        lang: 'en',
        role: 'answerer',
        topic,
        taskSpec: activeTaskSpecRef.current,
        questionContext: questionForAnswerer,
        writtenText: answerTextRef.current,
        spokenText: finalTranscript,
        audioBlob,
        audioMimeType,
        roomCode: sdk.room.roomCode,
        round,
        acoustics: metrics,
        writeRemainingSec: writeRemainingOnLockRef.current,
        writeTotalSec,
      });
      if (!res.ok || res.networkError || !res.rawAnswerAudit) {
        setAuditError(res.errorMessage || 'Grading service temporarily unavailable — tap Retry.');
        setAuditErrorCode(res.errorCode || 'ERR_NET');
        return;
      }
      pendingAuditRef.current = null;
      const turnSkills = extractTurnSkillSignals(res);
      const verdict: AnswerAuditResult = {
        ...res.rawAnswerAudit,
        engine: res.engine,
        coherenceProbability: res.coherenceProbability,
        turnSkills,
      };
      const holdEndsAt = Date.now() + VERDICT_HOLD_MS;
      const nextEpoch = matchEpochRef.current + 1;
      matchEpochRef.current = nextEpoch;
      answerAuditRef.current = verdict;
      setAnswerAudit(verdict);
      recordRoundSnapshot(verdict, answerTextRef.current);
      setPhaseEndsAt(holdEndsAt);
      setPhase('ANSWERER_VERDICT');
      if (!isSolo) {
        sendPacket({
          t: 'vox_answer_verdict',
          round,
          answerText: answerTextRef.current,
          verdict,
          ts: Date.now(),
        });
        syncGameTurnState({
          roomCode: sdk.room.roomCode,
          matchEpoch: nextEpoch,
          round,
          phase: 'ANSWERER_VERDICT',
          activeUserId: activeAnswererId,
          topicId: topic.id,
          askerUserId: activeAskerId,
          answererUserId: activeAnswererId,
          questionText: questionForAnswerer,
          answerText: answerTextRef.current,
          phaseEndsAt: holdEndsAt,
          askerScore: askerAuditRef.current?.overallScore ?? 0,
          answererScore: verdict.overallScore,
        }).catch(() => {});
      }
      sdk.audio.playTone(verdict.overallScore >= 70 ? 680 : 400, 110);
    },
    [topic, questionForAnswerer, writeTotalSec, isSolo, sendPacket, round, recordRoundSnapshot, sdk.audio, sdk.room.roomCode, activeAskerId, activeAnswererId]
  );

  const flashPasteWarning = useCallback((msg: string) => {
    setPasteWarning(msg);
    window.setTimeout(() => setPasteWarning(null), 2600);
  }, []);

  const lockActiveWrite = useCallback(() => {
    const role: 'asker' | 'answerer' = phase === 'ANSWERER_WRITE' ? 'answerer' : 'asker';
    const currentText = role === 'answerer' ? answerTextRef.current : questionTextRef.current;
    const words = tokenizeWords(currentText);
    const normalizedQ = words.join(' ');
    if (role === 'asker' && words.length >= 3 && previousQuestionsRef.current.has(normalizedQ)) {
      flashPasteWarning('Write a new question instead of repeating an earlier round.');
      return;
    }
    if (role === 'asker' && normalizedQ) {
      previousQuestionsRef.current.add(normalizedQ);
    }
    writeRemainingOnLockRef.current = Math.max(0, (phaseEndsAt - Date.now()) / 1000);
    if (writeStartedAtRef.current !== null) {
      totalActiveMsRef.current += Math.max(0, Date.now() - writeStartedAtRef.current);
    }
    setIsLocked(true);
    setRecordElapsedSec(0);
    setSilenceAlert(false);
    setMicError(null);

    if (!isSolo) {
      sendTypingThrottled({
        t: 'vox_typing',
        round,
        role,
        text: currentText,
        wordCount: words.length,
        locked: true,
        ts: Date.now(),
      });
    }

    if (words.length < 3) {
      if (role === 'asker') runAskerAudit('', EMPTY_ACOUSTIC);
      else runAnswererAudit('', EMPTY_ACOUSTIC);
      return;
    }

    const speakEnds = Date.now() + speakTotalSec * 1000;
    setTimeLeftSec(speakTotalSec);
    broadcastPhase(role === 'asker' ? 'ASKER_SPEAK' : 'ANSWERER_SPEAK', speakEnds, {
      q: questionTextRef.current,
      a: answerTextRef.current,
    });
    sdk.audio.playTone(540, 80);
  }, [
    phase,
    phaseEndsAt,
    speakTotalSec,
    isSolo,
    sendTypingThrottled,
    round,
    runAskerAudit,
    runAnswererAudit,
    broadcastPhase,
    flashPasteWarning,
    sdk.audio,
  ]);

  const stopAndScoreRecording = useCallback(async () => {
    const role: 'asker' | 'answerer' = phase === 'ANSWERER_SPEAK' ? 'answerer' : 'asker';
    const ctrl = captureRef.current;
    if (!ctrl) {
      if (role === 'asker') runAskerAudit('', EMPTY_ACOUSTIC);
      else runAnswererAudit('', EMPTY_ACOUSTIC);
      return;
    }
    captureRef.current = null;
    setIsRecording(false);
    setSilenceAlert(false);
    setListeningClipActive(false);
    const captured = await ctrl.stop();
    if (!isSolo) {
      sendPacket({
        t: 'vox_speak',
        round,
        role,
        recording: false,
        previewTranscript: '',
        liveLevel: 0,
        elapsedSec: captured.metrics.durationSec,
        ts: Date.now(),
      });
    }
    // Pre-Upload Audio Integrity Gate (0 tokens on silent or too-short clip!)
    const audioGate = isCapturedAudioValid(captured);
    if (!audioGate.ok) {
      setMicError(audioGate.reason || 'No voice captured — tap to record again.');
      setRecordElapsedSec(0);
      return;
    }
    broadcastPhase(
      role === 'asker' ? 'ASKER_AUDIT' : 'ANSWERER_AUDIT',
      Date.now() + 8500,
      { q: questionTextRef.current, a: answerTextRef.current }
    );
    if (role === 'asker') runAskerAudit(captured.transcript, captured.metrics, captured.audioBlob, captured.audioMimeType);
    else runAnswererAudit(captured.transcript, captured.metrics, captured.audioBlob, captured.audioMimeType);
  }, [
    phase,
    runAskerAudit,
    runAnswererAudit,
    setListeningClipActive,
    broadcastPhase,
    isSolo,
    sendPacket,
    round,
  ]);

  const handleCancelRecord = useCallback(() => {
    const role: 'asker' | 'answerer' = phase === 'ANSWERER_SPEAK' ? 'answerer' : 'asker';
    const ctrl = captureRef.current;
    captureRef.current = null;
    ctrl?.cancel();
    setIsRecording(false);
    setSilenceAlert(false);
    setRecordElapsedSec(0);
    setMicError(null);
    setListeningClipActive(false);
    if (!isSolo) {
      sendPacket({
        t: 'vox_speak',
        round,
        role,
        recording: false,
        previewTranscript: '',
        liveLevel: 0,
        elapsedSec: 0,
        ts: Date.now(),
      });
    }
  }, [phase, setListeningClipActive, isSolo, sendPacket, round]);

  const handleShadowActiveChange = useCallback((active: boolean) => {
    setShadowActive(active);
    if (!active) {
      setPhaseEndsAt((prev) => Math.max(prev, Date.now() + 5000));
    }
  }, []);

  const startAnswererTurn = useCallback(() => {
    writeStartedAtRef.current = Date.now();
    lastInputLenRef.current = 0;
    setAnswerText('');
    setAnswerAudit(null);
    setIsLocked(false);
    setRecordElapsedSec(0);
    setSilenceAlert(false);
    setMicError(null);
    setTimeLeftSec(writeTotalSec);
    broadcastPhase('ANSWERER_WRITE', Date.now() + writeTotalSec * 1000, {
      q: questionForAnswerer,
      a: '',
    });
    sdk.audio.playTone(580, 90);
  }, [writeTotalSec, broadcastPhase, questionForAnswerer, sdk.audio]);

  const handleAfterAnswererVerdict = useCallback(() => {
    if (isSolo) {
      broadcastPhase('MATCH_SUMMARY', 0);
      return;
    }
    const aAudit = askerAuditRef.current;
    const ansAudit = answerAuditRef.current;
    const cleanQ =
      aAudit?.writing.suggestedUpgrade ||
      aAudit?.writing.correctedText ||
      questionTextRef.current;
    const snap: VoxRoundScore = {
      round,
      topicId: topic.id,
      topicTitle: topic.title,
      askerUserId: activeAskerId,
      answererUserId: activeAnswererId,
      askerScore: aAudit?.overallScore ?? 0,
      answererScore: ansAudit?.overallScore ?? 0,
      askerAccuracy: aAudit ? Math.round((aAudit.writing.score + aAudit.voiceMatchPct) / 2) : 0,
      answererAccuracy: ansAudit ? Math.round((ansAudit.writing.score + ansAudit.voiceMatchPct) / 2) : 0,
      askerWpm: aAudit?.acoustic.wpm ?? 0,
      answererWpm: ansAudit?.acoustic.wpm ?? 0,
      askerSkills: aAudit?.turnSkills,
      answererSkills: ansAudit?.turnSkills,
      questionText: cleanQ,
      answerText: answerTextRef.current,
    };
    setRoundScores((prev) => {
      const filtered = prev.filter((r) => r.round !== round);
      return [...filtered, snap].sort((a, b) => a.round - b.round);
    });
    broadcastPhase('ROUND_CLASH', Date.now() + ROUND_CLASH_MS, {
      q: cleanQ,
      a: answerTextRef.current,
      roundScore: snap,
    });
    sdk.audio.playTone(620, 100);
  }, [isSolo, round, topic.id, topic.title, activeAskerId, activeAnswererId, broadcastPhase, sdk.audio]);

  const handleContinueFromRoundClash = useCallback(() => {
    if (isSolo || round >= effectiveTotalRounds) {
      broadcastPhase('MATCH_SUMMARY', 0);
      return;
    }
    const nextRoundNum = round + 1;
    const manifestTopicId = getManifestTopicId(matchManifest, nextRoundNum);
    const nextTopic =
      (manifestTopicId && getTopicById(manifestTopicId)) ||
      pickRoundTopic(sdk.room.seed, nextRoundNum - 1);
    setQuestionText('');
    setAnswerText('');
    setAskerAudit(null);
    setAnswerAudit(null);
    setIsLocked(false);
    setRecordElapsedSec(0);
    setSilenceAlert(false);
    const roundStartedAt = Date.now();
    broadcastPhase('ROLE_SWAP', roundStartedAt + ROUND_INTRO_MS, {
      nextRound: nextRoundNum,
      nextTopic,
      q: '',
      a: '',
      roundStartedAt,
    });
    sdk.audio.playTone(620, 100);
  }, [isSolo, round, effectiveTotalRounds, sdk.room.seed, broadcastPhase, sdk.audio]);

  const retryPendingAudit = useCallback(() => {
    const pending = pendingAuditRef.current;
    if (!pending) return;
    if (pending.role === 'asker') {
      runAskerAudit(pending.transcript, pending.metrics, pending.audioBlob, pending.audioMimeType);
    } else {
      runAnswererAudit(pending.transcript, pending.metrics, pending.audioBlob, pending.audioMimeType);
    }
  }, [runAskerAudit, runAnswererAudit]);

  // Deterministic phase countdown (500ms thermal-safe tick, halted on MATCH_SUMMARY)
  useEffect(() => {
    if (phase === 'MATCH_SUMMARY') return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      const remainingMs = phaseEndsAt - now;
      const remainingSec = Math.max(0, remainingMs / 1000);
      if (
        phase === 'ASKER_WRITE' ||
        phase === 'ASKER_SPEAK' ||
        phase === 'ANSWERER_WRITE' ||
        phase === 'ANSWERER_SPEAK'
      ) {
        setTimeLeftSec(remainingSec);
      }

      if (phase === 'ASKER_VERDICT' || phase === 'ANSWERER_VERDICT' || phase === 'ROUND_CLASH') {
        if ((phase === 'ASKER_VERDICT' || phase === 'ANSWERER_VERDICT') && shadowActiveRef.current) {
          setVerdictCountdownSec(null);
          return;
        }
        setVerdictCountdownSec(isSolo ? null : Math.max(0, Math.ceil(remainingMs / 1000)));
      } else {
        setVerdictCountdownSec(null);
      }

      if (remainingMs > 0) return;

      // Prevent duplicate firing for the same matchEpoch
      const epochKey = matchEpochRef.current;
      if (handledAutoEpochRef.current === epochKey && !isSolo) return;

      if ((phase === 'COIN_FLIP' || phase === 'ROLE_SWAP' || phase === 'TOPIC_REVEAL') && isMyAskerTurn) {
        handledAutoEpochRef.current = epochKey;
        writeStartedAtRef.current = now;
        lastInputLenRef.current = 0;
        setTimeLeftSec(writeTotalSec);
        broadcastPhase('ASKER_WRITE', now + writeTotalSec * 1000);
        sdk.audio.playTone(520, 90);
      } else if ((phase === 'ASKER_WRITE' || phase === 'ANSWERER_WRITE') && isActiveActor) {
        handledAutoEpochRef.current = epochKey;
        lockActiveWrite();
      } else if ((phase === 'ASKER_SPEAK' || phase === 'ANSWERER_SPEAK') && isActiveActor) {
        handledAutoEpochRef.current = epochKey;
        stopAndScoreRecording();
      } else if (!isSolo && phase === 'ASKER_VERDICT' && isMyAskerTurn) {
        handledAutoEpochRef.current = epochKey;
        startAnswererTurn();
      } else if (!isSolo && phase === 'ANSWERER_VERDICT' && isMyAnswererTurn) {
        handledAutoEpochRef.current = epochKey;
        handleAfterAnswererVerdict();
      } else if (!isSolo && phase === 'ROUND_CLASH') {
        handledAutoEpochRef.current = epochKey;
        handleContinueFromRoundClash();
      } else if (
        !isSolo &&
        !isActiveActor &&
        (phase === 'ASKER_WRITE' ||
          phase === 'ASKER_SPEAK' ||
          phase === 'ANSWERER_WRITE' ||
          phase === 'ANSWERER_SPEAK') &&
        now > phaseEndsAt + WATCHER_TIMEOUT_GRACE_MS
      ) {
        // Anti-freeze guard: disconnected active actor timed out — ask server to advance authoritatively
        handledAutoEpochRef.current = epochKey;
        advanceGameTurnOnTimeout({
          roomCode: sdk.room.roomCode,
          expectedEpoch: epochKey,
        })
          .then((res) => {
            if (res.ok && res.liveTurnState) {
              const remote = res.liveTurnState as unknown as LockstepStateSnapshot;
              if (remote.matchEpoch > matchEpochRef.current) {
                matchEpochRef.current = remote.matchEpoch;
                setPhaseEndsAt(remote.phaseEndsAt);
                setPhase(remote.phase);
              }
              return;
            }
            if (phase === 'ASKER_WRITE' || phase === 'ASKER_SPEAK') startAnswererTurn();
            else handleAfterAnswererVerdict();
          })
          .catch(() => {
            if (phase === 'ASKER_WRITE' || phase === 'ASKER_SPEAK') startAnswererTurn();
            else handleAfterAnswererVerdict();
          });
      }
    }, 500);

    return () => window.clearInterval(timer);
  }, [
    phase,
    phaseEndsAt,
    writeTotalSec,
    isSolo,
    isMyAskerTurn,
    isMyAnswererTurn,
    isActiveActor,
    broadcastPhase,
    lockActiveWrite,
    stopAndScoreRecording,
    startAnswererTurn,
    handleAfterAnswererVerdict,
    handleContinueFromRoundClash,
    sdk.audio,
  ]);

  const handleTextChange = useCallback(
    (role: 'asker' | 'answerer', nextText: string) => {
      const now = Date.now();
      const deltaLen = nextText.length - lastInputLenRef.current;
      const elapsedMs = now - lastInputTsRef.current;
      lastInputTsRef.current = now;

      if (deltaLen > 12 && elapsedMs < 120) {
        flashPasteWarning('Type your own response — pasting is disabled.');
        return;
      }

      const capped = nextText.slice(0, role === 'answerer' ? 280 : 220);
      lastInputLenRef.current = capped.length;
      if (role === 'answerer') setAnswerText(capped);
      else setQuestionText(capped);

      if (!isSolo) {
        sendTypingThrottled({
          t: 'vox_typing',
          round,
          role,
          text: capped,
          wordCount: tokenizeWords(capped).length,
          locked: false,
          ts: now,
        });
      }
    },
    [flashPasteWarning, isSolo, sendTypingThrottled, round]
  );

  const handleToggleRecord = useCallback(async () => {
    if (isRecording) {
      await stopAndScoreRecording();
      return;
    }
    const role: 'asker' | 'answerer' = phase === 'ANSWERER_SPEAK' ? 'answerer' : 'asker';
    setMicError(null);
    setSilenceAlert(false);
    setRecordElapsedSec(0);
    try {
      const ctrl = await startVoxVoiceCapture({
        cloneLocalMicTrack,
        maxDurationSec: speakTotalSec,
        onTick: (snap) => {
          setRecordElapsedSec(snap.elapsedSec);
          setSilenceAlert(snap.silenceAlert);
          if (!isSolo) {
            sendPacket({
              t: 'vox_speak',
              round,
              role,
              recording: true,
              previewTranscript: '',
              liveLevel: snap.liveLevel,
              elapsedSec: snap.elapsedSec,
              ts: Date.now(),
            });
          }
        },
      });
      captureRef.current = ctrl;
      setIsRecording(true);
    } catch (err) {
      setMicError(
        err instanceof Error ? err.message : 'Allow microphone access to record your voice.'
      );
    }
  }, [isRecording, stopAndScoreRecording, phase, cloneLocalMicTrack, speakTotalSec, isSolo, sendPacket, round]);

  const skipRoundIntro = useCallback(() => {
    if (!isSolo) return;
    writeStartedAtRef.current = Date.now();
    lastInputLenRef.current = 0;
    setTimeLeftSec(writeTotalSec);
    broadcastPhase('ASKER_WRITE', Date.now() + writeTotalSec * 1000);
    sdk.audio.playTone(520, 80);
  }, [isSolo, writeTotalSec, broadcastPhase, sdk.audio]);

  // Compute live & final comparison stats
  const matchStats = useMemo(() => {
    let myPts = 0;
    let oppPts = 0;
    let myAccSum = 0;
    let myAccCnt = 0;
    let oppAccSum = 0;
    let oppAccCnt = 0;
    let myWpmSum = 0;
    let myWpmCnt = 0;
    let oppWpmSum = 0;
    let oppWpmCnt = 0;
    let myRoundsWon = 0;
    let oppRoundsWon = 0;

    for (const rs of roundScores) {
      if (isSolo) {
        myPts += rs.askerScore + rs.answererScore;
        if (rs.askerAccuracy && rs.askerAccuracy > 0) {
          myAccSum += rs.askerAccuracy;
          myAccCnt += 1;
        }
        if (rs.answererAccuracy && rs.answererAccuracy > 0) {
          myAccSum += rs.answererAccuracy;
          myAccCnt += 1;
        }
        if (rs.askerWpm && rs.askerWpm > 0) {
          myWpmSum += rs.askerWpm;
          myWpmCnt += 1;
        }
        if (rs.answererWpm && rs.answererWpm > 0) {
          myWpmSum += rs.answererWpm;
          myWpmCnt += 1;
        }
      } else {
        const clash = resolveRoundClashWinner(rs);
        if (!clash.isTie && clash.winnerUserId === sdk.currentUser.telegramId) {
          myRoundsWon += 1;
        } else if (!clash.isTie && clash.winnerUserId !== null) {
          oppRoundsWon += 1;
        }

        if (rs.askerUserId === sdk.currentUser.telegramId) {
          myPts += rs.askerScore;
          if (rs.askerAccuracy && rs.askerAccuracy > 0) {
            myAccSum += rs.askerAccuracy;
            myAccCnt += 1;
          }
          if (rs.askerWpm && rs.askerWpm > 0) {
            myWpmSum += rs.askerWpm;
            myWpmCnt += 1;
          }
        } else {
          oppPts += rs.askerScore;
          if (rs.askerAccuracy && rs.askerAccuracy > 0) {
            oppAccSum += rs.askerAccuracy;
            oppAccCnt += 1;
          }
          if (rs.askerWpm && rs.askerWpm > 0) {
            oppWpmSum += rs.askerWpm;
            oppWpmCnt += 1;
          }
        }

        if (rs.answererUserId === sdk.currentUser.telegramId) {
          myPts += rs.answererScore;
          if (rs.answererAccuracy && rs.answererAccuracy > 0) {
            myAccSum += rs.answererAccuracy;
            myAccCnt += 1;
          }
          if (rs.answererWpm && rs.answererWpm > 0) {
            myWpmSum += rs.answererWpm;
            myWpmCnt += 1;
          }
        } else {
          oppPts += rs.answererScore;
          if (rs.answererAccuracy && rs.answererAccuracy > 0) {
            oppAccSum += rs.answererAccuracy;
            oppAccCnt += 1;
          }
          if (rs.answererWpm && rs.answererWpm > 0) {
            oppWpmSum += rs.answererWpm;
            oppWpmCnt += 1;
          }
        }
      }
    }

    // Add in-progress Asker score live before Answerer finishes
    const inProgressRound = roundScores.some((r) => r.round === round);
    if (!inProgressRound && askerAudit && phase !== 'MATCH_SUMMARY') {
      if (isSolo || activeAskerId === sdk.currentUser.telegramId) {
        myPts += askerAudit.overallScore;
      } else {
        oppPts += askerAudit.overallScore;
      }
    }

    return {
      myPts,
      oppPts,
      myAvgAccuracy: myAccCnt > 0 ? Math.round(myAccSum / myAccCnt) : 0,
      oppAvgAccuracy: oppAccCnt > 0 ? Math.round(oppAccSum / oppAccCnt) : 0,
      myAvgWpm: myWpmCnt > 0 ? Math.round(myWpmSum / myWpmCnt) : 0,
      oppAvgWpm: oppWpmCnt > 0 ? Math.round(oppWpmSum / oppWpmCnt) : 0,
      myRoundsWon,
      oppRoundsWon,
    };
  }, [roundScores, isSolo, sdk.currentUser.telegramId, round, askerAudit, phase, activeAskerId]);

  const scoreboard = useMemo(
    () =>
      isSolo
        ? null
        : {
            myLabel: 'You',
            myTotal: matchStats.myPts,
            oppLabel: opponent?.displayName || 'Friend',
            oppTotal: matchStats.oppPts,
          },
    [isSolo, matchStats.myPts, matchStats.oppPts, opponent?.displayName]
  );

  // Automatic Atomic Idempotent Match Settlement on entering MATCH_SUMMARY
  useEffect(() => {
    if (phase !== 'MATCH_SUMMARY' || settleStartedRef.current) return;
    settleStartedRef.current = true;
    captureRef.current?.cancel();
    captureRef.current = null;
    setListeningClipActive(false);
    setSettling(true);

    const p1Id = sdk.currentUser.telegramId;
    const p2Id = opponent?.userId || sdk.currentUser.telegramId;
    const durationSec = Math.max(1, Math.round((Date.now() - matchStartedAtRef.current) / 1000));

    settleGameMatch({
      roomCode: sdk.room.roomCode,
      gameId: 'vox-duel',
      currentUserId: sdk.currentUser.telegramId,
      player1Id: p1Id,
      player2Id: p2Id,
      player1Total: matchStats.myPts,
      player2Total: isSolo ? 0 : matchStats.oppPts,
      config: isSolo ? { ...matchConfig, totalRounds: effectiveTotalRounds } : matchConfig,
      rounds: roundScores,
      durationSec,
      soloMode: isSolo,
    })
      .then((res) => {
        setSettlement(res);
        if (res.gameProfile) {
          sdk.onProfileUpdated?.(res.gameProfile);
        }
      })
      .finally(() => {
        setSettling(false);
      });
  }, [
    phase,
    sdk,
    opponent?.userId,
    matchStats.myPts,
    matchStats.oppPts,
    matchConfig,
    roundScores,
    isSolo,
    setListeningClipActive,
  ]);

  const nextStepLabel = isSolo
    ? 'View Practice Score'
    : round >= effectiveTotalRounds
    ? 'View Match Result'
    : matchConfig.roleMode === 'random'
    ? `Next Draw · Round ${round + 1}`
    : `Swap Roles · Round ${round + 1}`;

  const renderContent = () => {
    if (phase === 'COIN_FLIP' || phase === 'ROLE_SWAP' || phase === 'TOPIC_REVEAL') {
      return (
        <RoundIntroView
          key={`intro-r${round}`}
          roomSeed={sdk.room.seed}
          round={round}
          totalRounds={effectiveTotalRounds}
          roleMode={matchConfig.roleMode}
          paceMode={matchConfig.paceMode}
          isSolo={isSolo}
          topic={topic}
          asker={askerParticipant}
          answerer={answererParticipant}
          isMyAskerTurn={isMyAskerTurn}
          scoreboard={scoreboard}
          onSkip={isSolo ? skipRoundIntro : undefined}
        />
      );
    }

    if (phase === 'ROUND_CLASH') {
      const currentSnap: VoxRoundScore = roundScores.find((r) => r.round === round) || {
        round,
        topicId: topic.id,
        topicTitle: topic.title,
        askerUserId: activeAskerId,
        answererUserId: activeAnswererId,
        askerScore: askerAudit?.overallScore ?? 0,
        answererScore: answerAudit?.overallScore ?? 0,
        questionText: questionForAnswerer,
        answerText,
      };
      return (
        <RoundClashView
          key={`clash-r${round}`}
          round={round}
          totalRounds={effectiveTotalRounds}
          topicTitle={topic.title}
          roundScore={currentSnap}
          asker={askerParticipant}
          answerer={answererParticipant}
          currentUserId={sdk.currentUser.telegramId}
          myTotal={matchStats.myPts}
          oppTotal={matchStats.oppPts}
          oppName={opponent?.displayName || 'Friend'}
          countdownSec={verdictCountdownSec}
          continueLabel={nextStepLabel}
          onContinue={handleContinueFromRoundClash}
        />
      );
    }

    if (phase === 'MATCH_SUMMARY') {
      return (
        <MatchFinishView
          isSolo={isSolo}
          currentUserId={sdk.currentUser.telegramId}
          myParticipant={myParticipant}
          opponent={opponent}
          myTotal={matchStats.myPts}
          oppTotal={matchStats.oppPts}
          myAvgAccuracy={matchStats.myAvgAccuracy}
          oppAvgAccuracy={matchStats.oppAvgAccuracy}
          myAvgWpm={matchStats.myAvgWpm}
          oppAvgWpm={matchStats.oppAvgWpm}
          myRoundsWon={matchStats.myRoundsWon}
          oppRoundsWon={matchStats.oppRoundsWon}
          roundScores={roundScores}
          config={matchConfig}
          settlement={settlement}
          settling={settling}
          onRematchSameRules={() => {
            if (sdk.onRematchSameRules) sdk.onRematchSameRules();
            else sdk.onExit();
          }}
          onBackToArena={() => sdk.onExit()}
        />
      );
    }

    if (isAnswererPhase) {
      const canShowAnswererStage =
        isSolo ||
        (isMyAnswererTurn &&
          (canEditNow || phase === 'ANSWERER_AUDIT' || phase === 'ANSWERER_VERDICT'));
      if (canShowAnswererStage) {
        return (
          <AnswererStageView
            round={round}
            totalRounds={effectiveTotalRounds}
            scoreboard={scoreboard}
            phase={phase}
            topic={topic}
            questionToAnswer={questionForAnswerer}
            askerLabel={isSolo ? 'Your Question' : askerParticipant?.displayName || 'Friend'}
            askerUserId={askerParticipant?.userId || sdk.currentUser.telegramId}
            askerAvatarUrl={askerParticipant?.avatarUrl}
            timeLeftSec={timeLeftSec}
            writeTotalSec={writeTotalSec}
            speakTotalSec={speakTotalSec}
            answerText={answerText}
            pasteWarning={pasteWarning}
            isRecording={isRecording}
            silenceAlert={silenceAlert}
            recordElapsedSec={recordElapsedSec}
            getLiveLevel={getLocalLiveLevel}
            micError={micError}
            auditResult={answerAudit}
            auditError={auditError}
            auditErrorCode={auditErrorCode}
            onRetryAudit={retryPendingAudit}
            watcherName={isSolo ? null : askerParticipant?.displayName || null}
            completeLabel={isSolo ? 'View Practice Score' : 'Continue'}
            transitionCountdownSec={verdictCountdownSec}
            onShadowActiveChange={handleShadowActiveChange}
            shadowRecovery={{
              enabled: true,
              cloneLocalMicTrack,
              onRecover: async (payload) => {
                const res = await submitShadowRecovery({
                  roomCode: sdk.room.roomCode,
                  round,
                  role: 'answerer',
                  expectedText: payload.expectedText,
                  spokenText: payload.spokenText,
                  skills: payload.skills,
                });
                if (res.gameProfile) sdk.onProfileUpdated?.(res.gameProfile);
                return res;
              },
            }}
            onChangeAnswer={(next) => handleTextChange('answerer', next)}
            onPasteBlocked={() => flashPasteWarning('Pasting is disabled — type your own answer.')}
            onLockAnswer={lockActiveWrite}
            onToggleRecord={handleToggleRecord}
            onCancelRecord={handleCancelRecord}
            onCompleteTurn={handleAfterAnswererVerdict}
          />
        );
      }

      return (
        <WatcherStageView
          round={round}
          totalRounds={effectiveTotalRounds}
          scoreboard={scoreboard}
          phase={phase}
          topic={topic}
          actorName={answererParticipant?.displayName || opponent?.displayName || 'Opponent'}
          actorRole="answerer"
          questionContext={questionForAnswerer}
          timeLeftSec={timeLeftSec}
          liveText={answerText}
          isLocked={isLocked}
          actorRecording={isRecording}
          getActorLiveLevel={getRemoteLiveLevel}
          askerVerdict={askerAudit}
          answerVerdict={answerAudit}
          continueLabel="Continue"
          transitionCountdownSec={verdictCountdownSec}
          onAcknowledgeContinue={handleAfterAnswererVerdict}
        />
      );
    }

    const canShowAskerStage =
      isSolo ||
      (isMyAskerTurn &&
        (canEditNow || phase === 'ASKER_AUDIT' || phase === 'ASKER_VERDICT'));
    if (canShowAskerStage) {
      return (
        <AskerStageView
          round={round}
          totalRounds={effectiveTotalRounds}
          scoreboard={scoreboard}
          phase={phase}
          topic={topic}
          timeLeftSec={timeLeftSec}
          writeTotalSec={writeTotalSec}
          speakTotalSec={speakTotalSec}
          questionText={questionText}
          pasteWarning={pasteWarning}
          isRecording={isRecording}
          silenceAlert={silenceAlert}
          recordElapsedSec={recordElapsedSec}
          getLiveLevel={getLocalLiveLevel}
          micError={micError}
          auditResult={askerAudit}
          auditError={auditError}
          auditErrorCode={auditErrorCode}
          onRetryAudit={retryPendingAudit}
          opponentName={opponent?.displayName || null}
          completeLabel={isSolo ? 'Answer Your Question' : 'Continue'}
          transitionCountdownSec={verdictCountdownSec}
          onShadowActiveChange={handleShadowActiveChange}
          shadowRecovery={{
            enabled: true,
            cloneLocalMicTrack,
            onRecover: async (payload) => {
              const res = await submitShadowRecovery({
                roomCode: sdk.room.roomCode,
                round,
                role: 'asker',
                expectedText: payload.expectedText,
                spokenText: payload.spokenText,
                skills: payload.skills,
              });
              if (res.gameProfile) sdk.onProfileUpdated?.(res.gameProfile);
              return res;
            },
          }}
          onChangeQuestion={(next) => handleTextChange('asker', next)}
          onPasteBlocked={() => flashPasteWarning('Pasting is disabled — type your own question.')}
          onLockQuestion={lockActiveWrite}
          onToggleRecord={handleToggleRecord}
          onCancelRecord={handleCancelRecord}
          onCompleteTurn={startAnswererTurn}
        />
      );
    }

    return (
      <WatcherStageView
        round={round}
        totalRounds={effectiveTotalRounds}
        scoreboard={scoreboard}
        phase={phase}
        topic={topic}
        actorName={askerParticipant?.displayName || opponent?.displayName || 'Opponent'}
        actorRole="asker"
        timeLeftSec={timeLeftSec}
        liveText={questionText}
        isLocked={isLocked}
        actorRecording={isRecording}
        getActorLiveLevel={getRemoteLiveLevel}
        askerVerdict={askerAudit}
        answerVerdict={answerAudit}
        transitionCountdownSec={verdictCountdownSec}
        onAcknowledgeContinue={startAnswererTurn}
      />
    );
  };

  return (
    <LazyMotion features={domAnimation}>
      <MotionConfig reducedMotion="user">
        <AnimatePresence mode="wait">{renderContent()}</AnimatePresence>
      </MotionConfig>
    </LazyMotion>
  );
}
