// Isolated VoxDuel Cartridge — Revision 26
// - Owner Match Config: totalRounds (1|2|4|6), roleMode (one_by_one|random), paceMode (classic|blitz)
// - Lazy Framer Motion (LazyMotion + domAnimation + reducedMotion="user")
// - 6 High-Craft Liquid Glass Screens: RoundIntroView (3D flip + Topic Reel), AskerStageView,
//   AnswererStageView, WatcherStageView, RoundVerdictView, MatchFinishView
// - Atomic Idempotent Match Settlement via settleGameMatch() -> live profile refresh
// - Strict hardware mic cleanup on stop, phase exit, and unmount
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, LazyMotion, MotionConfig, domAnimation } from 'framer-motion';
import type { GameCartridgeProps, MatchSettlementResult, ServerMatchState } from '../../core/types';
import {
  advanceGameTurnOnTimeout,
  declineRematchOffer,
  getGameRoom,
  sendMatchAction,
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
import { auditTurnAsync, fetchQuestionTtsArrayBuffer, type TaskSpec } from './auditContract';
import { buildOpponentSummaryVerdict } from './verdictPrivacy';
import { extractTurnSkillSignals } from './shadowClient';
import { containsUnsafeText } from './safety';
import { isNonSpeechTranscript, tokenizeWords } from './textUtils';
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
  getManifestChallengeId,
  getManifestTopicId,
  type MatchManifest,
} from './roleEngine';
import { getChallengeById, pickChallengeSchedule } from './challengeMatrix';
import { pushRecentId, readRecentIds } from './challengeEngine';
import {
  buildCustomTopicCard,
  clearEphemeralTopics,
  getCanonicalBackupQuestion,
  getTopicById,
  loadTopics300Lazy,
  pickRoundTopic,
  registerEphemeralTopics,
} from './topicDeck';
import {
  isCapturedAudioValid,
} from './voiceCapture';
import {
  createVoxRecorderEngine,
  type VoxRecorderEngine,
} from './voxRecorderEngine';
import type {
  AcousticMetricsInput,
  AnswerAuditResult,
  AskerAuditResult,
  QuestionQualityTag,
  QuestionSourceKind,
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
  const {
    cloneLocalMicTrack,
    setListeningClipActive,
    suspendLocalMicForCapture,
    resumeLocalMicAfterCapture,
  } = useVoiceSession();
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
  const askerSpeakTotalSec = paceDurations.askerSpeakSec;
  const answererSpeakTotalSec = paceDurations.answererSpeakSec;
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

  // Hydrate room-scoped ephemeral custom debate nodes immediately (0 zombie topics in global catalog)
  const customTopicsKey = matchManifest?.customTopics?.map((c) => c.id).join(',') || '';
  const lastRegisteredCustomKeyRef = useRef<string>('');
  if (customTopicsKey !== lastRegisteredCustomKeyRef.current) {
    lastRegisteredCustomKeyRef.current = customTopicsKey;
    registerEphemeralTopics(matchManifest?.customTopics);
  }

  const [round, setRound] = useState<number>(1);
  const [phase, setPhase] = useState<VoxPhase>('COIN_FLIP');
  const [topic, setTopic] = useState<TopicCard>(() => {
    const manifestTopicId = getManifestTopicId(
      sdk.room.config?.manifest as MatchManifest | undefined,
      1
    );
    const manifestTopic = manifestTopicId ? getTopicById(manifestTopicId) : undefined;
    if (manifestTopic) return manifestTopic;
    if (matchConfig.customIdea && matchConfig.customIdea.length >= 6) {
      return buildCustomTopicCard(matchConfig.customIdea, matchConfig.ladderMode || 'standard');
    }
    return pickRoundTopic(sdk.room.seed, 0, matchConfig.topicCategory, matchConfig.ladderMode || 'standard');
  });
  const soloChallengeSchedule = useMemo(
    () =>
      pickChallengeSchedule({
        seed: sdk.room.seed,
        totalRounds: effectiveTotalRounds,
        ladderMode: matchConfig.ladderMode || 'standard',
        excludeChallengeIds: isSolo ? readRecentIds('challenges') : [],
      }),
    [sdk.room.seed, effectiveTotalRounds, matchConfig.ladderMode, isSolo]
  );
  const activeChallenge = useMemo(() => {
    const manifestChId = getManifestChallengeId(matchManifest, round);
    if (manifestChId) return getChallengeById(manifestChId);
    return soloChallengeSchedule[Math.max(0, round - 1)]?.challenge || null;
  }, [matchManifest, round, soloChallengeSchedule]);
  const [phaseEndsAt, setPhaseEndsAt] = useState<number>(() => Date.now() + ROUND_INTRO_MS);
  const [timeLeftSec, setTimeLeftSec] = useState<number>(writeTotalSec);

  const [questionText, setQuestionText] = useState('');
  const [askerOriginalText, setAskerOriginalText] = useState('');
  const [answerText, setAnswerText] = useState('');
  const [isLocked, setIsLocked] = useState(false);
  const [pasteWarning, setPasteWarning] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isStartingMic, setIsStartingMic] = useState(false);
  const [silenceAlert, setSilenceAlert] = useState(false);
  const [recordElapsedSec, setRecordElapsedSec] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const [shadowActive, setShadowActive] = useState(false);
  const shadowActiveRef = useRef(false);
  shadowActiveRef.current = shadowActive;
  const startingRecordRef = useRef(false);
  const recordStartedAtRef = useRef(0);
  const askerOriginalTextRef = useRef('');
  askerOriginalTextRef.current = askerOriginalText;

  const [askerAudit, setAskerAudit] = useState<AskerAuditResult | null>(null);
  const [answerAudit, setAnswerAudit] = useState<AnswerAuditResult | null>(null);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditErrorCode, setAuditErrorCode] = useState<string | null>(null);
  const [roundScores, setRoundScores] = useState<VoxRoundScore[]>([]);
  const [serverMatchState, setServerMatchState] = useState<ServerMatchState | null>(
    () => (!isSolo && sdk.room.matchState?.seq ? sdk.room.matchState : null)
  );
  const localSeqRef = useRef<number>(
    !isSolo && sdk.room.matchState?.seq ? Number(sdk.room.matchState.seq) : 0
  );
  const serverEndsAtRef = useRef<number>(
    !isSolo && sdk.room.matchState?.phaseEndsAt ? Number(sdk.room.matchState.phaseEndsAt) : Date.now() + ROUND_INTRO_MS
  );
  const autoAdvanceSentSeqRef = useRef<number>(-1);
  const serverPhaseRef = useRef<string>(
    !isSolo && sdk.room.matchState?.phase ? sdk.room.matchState.phase : 'ROUND_INTRO'
  );
  const [settlement, setSettlement] = useState<MatchSettlementResult | null>(null);
  const [settling, setSettling] = useState(false);
  const [verdictCountdownSec, setVerdictCountdownSec] = useState<number | null>(null);
  const [questionAudioBytes, setQuestionAudioBytes] = useState<ArrayBuffer | null>(null);
  const [questionAudioStatus, setQuestionAudioStatus] = useState<
    'idle' | 'loading' | 'ready' | 'fallback'
  >('idle');
  const [ttsRetryNonce, setTtsRetryNonce] = useState(0);
  const [privacyBusy, setPrivacyBusy] = useState(false);
  const [rematchOffer, setRematchOffer] = useState<{
    roomCode: string;
    byUserId: string;
    byName?: string;
    expiresAt?: number;
  } | null>(() => sdk.room.rematchOffer || null);
  const [rematchDeclinedBy, setRematchDeclinedBy] = useState<string | null>(
    () => sdk.room.rematchDeclinedBy || null
  );
  const [rematchBusy, setRematchBusy] = useState(false);
  const effectiveRoomTier: 'silver' | 'gold' =
    sdk.room.config?.roomTier === 'gold' ||
    (sdk.room.config?.auditPass &&
      typeof sdk.room.config.auditPass === 'object' &&
      (sdk.room.config.auditPass as { tier?: string }).tier === 'gold')
      ? 'gold'
      : 'silver';
  const [roundQuestionSource, setRoundQuestionSource] = useState<QuestionSourceKind>('player');
  const roundQuestionSourceRef = useRef<QuestionSourceKind>('player');
  roundQuestionSourceRef.current = roundQuestionSource;
  const [roundQuestionQuality, setRoundQuestionQuality] = useState<QuestionQualityTag>('valid');
  const roundQuestionQualityRef = useRef<QuestionQualityTag>('valid');
  roundQuestionQualityRef.current = roundQuestionQuality;
  const [roundBackupQuestion, setRoundBackupQuestion] = useState('');
  const roundBackupQuestionRef = useRef('');
  roundBackupQuestionRef.current = roundBackupQuestion;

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
  const isMyAskerTurnRef = useRef(isMyAskerTurn);
  isMyAskerTurnRef.current = isMyAskerTurn;

  const isAnswererPhase =
    phase === 'ANSWERER_WRITE' ||
    phase === 'ANSWERER_SPEAK' ||
    phase === 'ANSWERER_AUDIT' ||
    phase === 'ANSWERER_VERDICT';

  const speakTotalSec = isAnswererPhase ? answererSpeakTotalSec : askerSpeakTotalSec;

  const draftKey = useCallback(
    (rNum: number, role: 'asker' | 'answerer') =>
      `pa_vox_draft_${sdk.room.roomCode}_r${rNum}_${role}`,
    [sdk.room.roomCode]
  );

  const clearDraft = useCallback(
    (rNum: number, role: 'asker' | 'answerer') => {
      try {
        window.sessionStorage?.removeItem(draftKey(rNum, role));
      } catch {
        // ignore storage restrictions
      }
    },
    [draftKey]
  );

  const readDraft = useCallback(
    (rNum: number, role: 'asker' | 'answerer'): string => {
      try {
        return window.sessionStorage?.getItem(draftKey(rNum, role)) || '';
      } catch {
        return '';
      }
    },
    [draftKey]
  );

  const writeDraft = useCallback(
    (rNum: number, role: 'asker' | 'answerer', text: string) => {
      try {
        if (!text) window.sessionStorage?.removeItem(draftKey(rNum, role));
        else window.sessionStorage?.setItem(draftKey(rNum, role), text);
      } catch {
        // ignore storage restrictions
      }
    },
    [draftKey]
  );

  const lockInFlightRef = useRef(false);
  const auditInFlightRef = useRef(false);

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
  const recorderRef = useRef<VoxRecorderEngine | null>(null);
  if (!recorderRef.current) {
    recorderRef.current = createVoxRecorderEngine();
  }
  const sdkRef = useRef(sdk);
  sdkRef.current = sdk;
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

  const getLocalLiveLevel = useCallback(() => recorderRef.current?.getLiveLevel() ?? 0, []);
  const getRemoteLiveLevel = useCallback(() => remoteLevelRef.current, []);

  const activeQuestionSource: QuestionSourceKind =
    !isSolo && serverMatchState?.questionSource === 'backup'
      ? 'backup'
      : roundQuestionSource;
  const activeQuestionQuality: QuestionQualityTag =
    !isSolo && serverMatchState?.questionQuality
      ? serverMatchState.questionQuality
      : roundQuestionQuality;

  // Strict v2.4/v2.8 privacy: expose ONLY the safe raw locked question (or backup Topic Question if replaced)
  const questionForAnswerer = useMemo(() => {
    if (!isSolo && serverMatchState?.lockedQuestion) return serverMatchState.lockedQuestion;
    if (roundQuestionSource === 'backup' && roundBackupQuestion) return roundBackupQuestion;
    return askerOriginalText || questionText;
  }, [
    isSolo,
    serverMatchState?.lockedQuestion,
    roundQuestionSource,
    roundBackupQuestion,
    askerOriginalText,
    questionText,
  ]);

  // Pre-fetch Clear Voice MP3 bytes for Web Audio API strictly AFTER valid/backup resolution
  useEffect(() => {
    const hasResolvedQuestion =
      phase === 'ANSWERER_WRITE' ||
      phase === 'ANSWERER_SPEAK' ||
      (phase === 'ASKER_VERDICT' && Boolean(askerAudit || serverMatchState?.lockedQuestion));
    const safeText = questionForAnswerer ? questionForAnswerer.trim() : '';
    const shouldPreload =
      hasResolvedQuestion && safeText.length >= 3 && !containsUnsafeText(safeText);
    if (!shouldPreload) {
      setQuestionAudioBytes(null);
      setQuestionAudioStatus('idle');
      return;
    }
    const ctrl = new AbortController();
    setQuestionAudioBytes(null);
    setQuestionAudioStatus('loading');
    fetchQuestionTtsArrayBuffer(safeText, {
      roomCode: sdk.room.roomCode,
      round,
      auditPass: sdk.room.config?.auditPass,
      signal: ctrl.signal,
    }).then((res) => {
      if (ctrl.signal.aborted) return;
      if (res.ok && res.bytes) {
        setQuestionAudioBytes(res.bytes);
        setQuestionAudioStatus('ready');
      } else {
        setQuestionAudioBytes(null);
        setQuestionAudioStatus('fallback');
      }
    });
    return () => {
      ctrl.abort();
    };
  }, [
    phase,
    questionForAnswerer,
    askerAudit,
    serverMatchState?.lockedQuestion,
    sdk.room.roomCode,
    sdk.room.config?.auditPass,
    round,
    ttsRetryNonce,
  ]);

  const recordRoundSnapshot = useCallback(
    (finalAnswerAudit: AnswerAuditResult | null, ansText: string) => {
      const aAudit = askerAuditRef.current;
      const qSource: QuestionSourceKind =
        !isSolo && serverMatchState?.questionSource === 'backup'
          ? 'backup'
          : roundQuestionSourceRef.current;
      const safeBackupQ = roundBackupQuestionRef.current || serverMatchState?.lockedQuestion || '';
      const rawQuestionText =
        qSource === 'backup' && safeBackupQ
          ? safeBackupQ
          : askerOriginalTextRef.current || serverMatchState?.lockedQuestion || questionTextRef.current;
      const askerUnsafe = Boolean(aAudit?.unsafe);
      const answererUnsafe = Boolean(finalAnswerAudit?.unsafe);
      const askerNonSpeech = aAudit?.cappedReason === 'non_speech';
      const answererNonSpeech = finalAnswerAudit?.cappedReason === 'non_speech';
      const askerTimedOut =
        !aAudit || Boolean(aAudit.timedOut) || Boolean(serverMatchState?.askerTurn?.timedOut);
      const answererTimedOut =
        !finalAnswerAudit ||
        Boolean(finalAnswerAudit.timedOut) ||
        Boolean(serverMatchState?.answererTurn?.timedOut);
      const askerLowTask = aAudit?.topic?.score !== undefined && aAudit.topic.score < 30;
      const ansLowTask =
        finalAnswerAudit?.qaMatchScore !== undefined && finalAnswerAudit.qaMatchScore < 30;
      const voidForIrt = Boolean(
        askerTimedOut ||
          answererTimedOut ||
          askerNonSpeech ||
          answererNonSpeech ||
          askerUnsafe ||
          answererUnsafe ||
          (askerLowTask && ansLowTask)
      );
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
        askerWriteScore: aAudit?.writing.score,
        askerSpeakScore: aAudit?.acoustic.score,
        askerTaskScore: aAudit?.topic.score,
        askerFluencyScore: aAudit?.acoustic.fluencyScore,
        answererWriteScore: finalAnswerAudit?.writing.score,
        answererSpeakScore: finalAnswerAudit?.acoustic.score,
        answererTaskScore: finalAnswerAudit?.qaMatchScore,
        answererFluencyScore: finalAnswerAudit?.acoustic.fluencyScore,
        askerWpm: aAudit?.acoustic.wpm ?? 0,
        answererWpm: finalAnswerAudit?.acoustic.wpm ?? 0,
        askerSkills: aAudit?.turnSkills,
        answererSkills: finalAnswerAudit?.turnSkills,
        challengeId: activeChallenge?.id,
        challengeTier: activeChallenge?.tier,
        challengeClearedCount:
          (aAudit?.challengeOutcome?.cleared ? 1 : 0) +
          (finalAnswerAudit?.challengeOutcome?.cleared ? 1 : 0),
        challengeCoinMultiplier: Math.max(
          aAudit?.challengeOutcome?.coinMultiplier ?? 1.0,
          finalAnswerAudit?.challengeOutcome?.coinMultiplier ?? 1.0
        ),
        askerChallengeMult: aAudit?.challengeOutcome?.coinMultiplier ?? 1.0,
        answererChallengeMult: finalAnswerAudit?.challengeOutcome?.coinMultiplier ?? 1.0,
        askerTimedOut,
        answererTimedOut,
        askerSpeechMode: aAudit?.speechMode,
        answererSpeechMode: finalAnswerAudit?.speechMode,
        askerNonSpeech,
        answererNonSpeech,
        askerUnsafe,
        answererUnsafe,
        questionSource: qSource,
        voidForIrt,
        questionText: rawQuestionText,
        answerText: answererUnsafe ? '' : ansText,
      };
      setRoundScores((prev) => {
        const filtered = prev.filter((r) => r.round !== round);
        return [...filtered, snap].sort((a, b) => a.round - b.round);
      });
    },
    [
      round,
      topic.id,
      topic.title,
      activeAskerId,
      activeAnswererId,
      activeChallenge,
      isSolo,
      serverMatchState?.lockedQuestion,
      serverMatchState?.questionSource,
      serverMatchState?.askerTurn?.timedOut,
      serverMatchState?.answererTurn?.timedOut,
    ]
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
          setAnswerText('');
          setAskerAudit(null);
          setAnswerAudit(null);
          setRoundQuestionSource('player');
          setRoundQuestionQuality('valid');
          setRoundBackupQuestion('');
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
        if (isRecordingRef.current) return;
        setIsRecording(packet.recording);
        remoteLevelRef.current = packet.recording ? packet.liveLevel : 0;
        setRecordElapsedSec(packet.elapsedSec);
      } else if (packet.t === 'vox_verdict') {
        remoteLevelRef.current = 0;
        setIsRecording(false);
        if (!isMyAskerTurnRef.current) setQuestionText(packet.questionText);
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
      } else if (packet.t === 'vox_privacy') {
        // Authoritative refresh from server — NEVER accept unverified private feedback over P2P
        getGameRoom(sdk.room.roomCode)
          .then((res) => {
            if (res.room?.matchState && res.room.matchState.seq >= localSeqRef.current) {
              applyServerMatchStateRef.current?.(res.room.matchState, { force: true });
            }
          })
          .catch(() => {});
      }
    },
    [recordRoundSnapshot, sdk.room.roomCode]
  );

  const { sendPacket, sendTypingThrottled, isLiveChannelOpen } = useVoxLiveSync(handleIncomingPacket);
  const applyServerMatchStateRef = useRef<
    ((ms: ServerMatchState | null | undefined, opts?: { force?: boolean }) => void) | null
  >(null);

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

  const applyServerMatchState = useCallback(
    (ms: ServerMatchState | null | undefined, opts?: { force?: boolean }) => {
      if (!ms || !ms.seq) return;
      if (!opts?.force && ms.seq < localSeqRef.current) return;
      const isNewSeq = ms.seq > localSeqRef.current;
      const prevRoundIdx = serverMatchState?.roundIndex;
      const prevPaused = Boolean(serverMatchState?.paused);
      localSeqRef.current = ms.seq;
      serverPhaseRef.current = ms.phase;
      if (ms.phaseEndsAt > 0) {
        serverEndsAtRef.current = ms.phaseEndsAt;
        if (prevPaused && !ms.paused) {
          setPhaseEndsAt(ms.phaseEndsAt);
        }
      }
      setServerMatchState(ms);

      const roundNum = Math.max(1, Number(ms.roundIndex || 0) + 1);
      if (roundNum !== roundRef.current) {
        setRound(roundNum);
        setQuestionText(ms.lockedQuestion || '');
        setAnswerText('');
        setAskerAudit(null);
        setAnswerAudit(null);
        setRoundQuestionSource(ms.questionSource === 'backup' ? 'backup' : 'player');
        setRoundQuestionQuality(
          ms.questionQuality === 'backup' || ms.questionQuality === 'weak'
            ? ms.questionQuality
            : 'valid'
        );
        setRoundBackupQuestion(ms.questionSource === 'backup' ? ms.lockedQuestion || '' : '');
        setIsLocked(false);
        setIsRecording(false);
        remoteLevelRef.current = 0;
        setRecordElapsedSec(0);
        setSilenceAlert(false);
        setMicError(null);
      } else {
        if (ms.questionSource === 'backup') {
          setRoundQuestionSource('backup');
          roundQuestionSourceRef.current = 'backup';
          if (ms.lockedQuestion) {
            setRoundBackupQuestion(ms.lockedQuestion);
            roundBackupQuestionRef.current = ms.lockedQuestion;
          }
        }
        if (ms.questionQuality) {
          setRoundQuestionQuality(ms.questionQuality);
          roundQuestionQualityRef.current = ms.questionQuality;
        }
      }

      if (ms.topicId) {
        const matchedTopic = getTopicById(ms.topicId);
        if (matchedTopic) setTopic(matchedTopic);
      }

      const amAsker = String(ms.askerId) === String(sdk.currentUser.telegramId);
      const amAnswerer = String(ms.answererId) === String(sdk.currentUser.telegramId);

      // Keep the Asker's ORIGINAL writtenText for Inline Diff (the x) + Model Question + Practice (+5 XP)!
      // Use ms.lockedQuestion strictly for the Answerer / watcher display.
      if (ms.askerTurn?.writtenText) {
        askerOriginalTextRef.current = ms.askerTurn.writtenText;
        setAskerOriginalText(ms.askerTurn.writtenText);
        if (amAsker) {
          setQuestionText(ms.askerTurn.writtenText);
        }
      } else if (ms.lockedQuestion && !amAsker) {
        setQuestionText(ms.lockedQuestion);
      } else if (ms.phase === 'ROUND_INTRO' && prevRoundIdx !== undefined && ms.roundIndex !== prevRoundIdx) {
        askerOriginalTextRef.current = '';
        setAskerOriginalText('');
        setQuestionText('');
        setRoundQuestionSource('player');
        roundQuestionSourceRef.current = 'player';
        setRoundQuestionQuality('valid');
        roundQuestionQualityRef.current = 'valid';
        setRoundBackupQuestion('');
        roundBackupQuestionRef.current = '';
      }

      if (Array.isArray(ms.roundHistory) && ms.roundHistory.length > 0) {
        setRoundScores(ms.roundHistory as unknown as VoxRoundScore[]);
      }

      if (ms.askerTurn?.auditJson) {
        const hydratedAsker = ms.askerTurn.auditJson as unknown as AskerAuditResult;
        askerAuditRef.current = hydratedAsker;
        setAskerAudit(hydratedAsker);
      }
      if (ms.answererTurn?.auditJson) {
        const hydratedAns = ms.answererTurn.auditJson as unknown as AnswerAuditResult;
        answerAuditRef.current = hydratedAns;
        setAnswerAudit(hydratedAns);
      }

      const currLocalPhase = phaseRef.current;

      if (ms.phase === 'ROUND_INTRO') {
        setPhase(roundNum === 1 ? 'COIN_FLIP' : 'ROLE_SWAP');
        if (ms.phaseEndsAt > 0) setPhaseEndsAt(ms.phaseEndsAt);
      } else if (ms.phase === 'ASKER_TURN') {
        if (amAsker) {
          if (
            currLocalPhase !== 'ASKER_WRITE' &&
            currLocalPhase !== 'ASKER_SPEAK' &&
            currLocalPhase !== 'ASKER_AUDIT'
          ) {
            writeStartedAtRef.current = Date.now();
            lastInputLenRef.current = 0;
            setTimeLeftSec(writeTotalSec);
            setPhaseEndsAt(Date.now() + writeTotalSec * 1000);
            setPhase('ASKER_WRITE');
            setIsLocked(false);
          }
        } else {
          const sub = ms.askerSubStep === 'speak' ? 'ASKER_SPEAK' : ms.askerSubStep === 'audit' ? 'ASKER_AUDIT' : 'ASKER_WRITE';
          setPhase(sub);
          setIsLocked(sub !== 'ASKER_WRITE');
        }
      } else if (ms.phase === 'ASKER_RESULT') {
        remoteLevelRef.current = 0;
        setIsRecording(false);
        setIsLocked(true);
        setPhase('ASKER_VERDICT');
        if (ms.phaseEndsAt > 0) setPhaseEndsAt(ms.phaseEndsAt);
      } else if (ms.phase === 'ANSWERER_TURN') {
        if (amAnswerer) {
          if (
            currLocalPhase !== 'ANSWERER_WRITE' &&
            currLocalPhase !== 'ANSWERER_SPEAK' &&
            currLocalPhase !== 'ANSWERER_AUDIT'
          ) {
            writeStartedAtRef.current = Date.now();
            lastInputLenRef.current = 0;
            setAnswerText('');
            setTimeLeftSec(writeTotalSec);
            setPhaseEndsAt(Date.now() + writeTotalSec * 1000);
            setPhase('ANSWERER_WRITE');
            setIsLocked(false);
            setRecordElapsedSec(0);
          }
        } else {
          const sub = ms.answererSubStep === 'speak' ? 'ANSWERER_SPEAK' : ms.answererSubStep === 'audit' ? 'ANSWERER_AUDIT' : 'ANSWERER_WRITE';
          setPhase(sub);
          setIsLocked(sub !== 'ANSWERER_WRITE');
        }
      } else if (ms.phase === 'ANSWERER_RESULT') {
        remoteLevelRef.current = 0;
        setIsRecording(false);
        setIsLocked(true);
        setPhase('ANSWERER_VERDICT');
        if (ms.phaseEndsAt > 0) setPhaseEndsAt(ms.phaseEndsAt);
      } else if (ms.phase === 'ROUND_SUMMARY') {
        remoteLevelRef.current = 0;
        setIsRecording(false);
        setPhase('ROUND_CLASH');
        if (ms.phaseEndsAt > 0) setPhaseEndsAt(ms.phaseEndsAt);
      } else if (ms.phase === 'MATCH_FINISH') {
        remoteLevelRef.current = 0;
        setIsRecording(false);
        setPhase('MATCH_SUMMARY');
        setPhaseEndsAt(0);
      }

      if (isNewSeq && ms.phase === 'ROUND_INTRO') {
        autoAdvanceSentSeqRef.current = -1;
      }
    },
    [sdk.currentUser.telegramId, writeTotalSec, serverMatchState?.roundIndex]
  );

  // Hydrate initial Server MatchState immediately on mount (non-blocking)
  useEffect(() => {
    applyServerMatchStateRef.current = applyServerMatchState;
  }, [applyServerMatchState]);

  useEffect(() => {
    if (!isSolo && sdk.room.matchState?.seq && localSeqRef.current <= Number(sdk.room.matchState.seq)) {
      applyServerMatchState(sdk.room.matchState, { force: true });
    }
  }, [isSolo, sdk.room.matchState, applyServerMatchState]);

  const handleToggleTurnPrivacy = useCallback(
    async (role: 'asker' | 'answerer', nextShared: boolean) => {
      if (isSolo || privacyBusy) return;
      setPrivacyBusy(true);
      try {
        const res = await sendMatchAction({
          roomCode: sdk.room.roomCode,
          action: 'set_turn_privacy',
          role,
          shared: nextShared,
        });
        if (res.ok && res.matchState) {
          applyServerMatchState(res.matchState, { force: true });
          sendPacket({
            t: 'vox_privacy',
            round: roundRef.current,
            role,
            shared: nextShared,
            ts: Date.now(),
          });
        }
      } finally {
        setPrivacyBusy(false);
      }
    },
    [isSolo, privacyBusy, sdk.room.roomCode, applyServerMatchState, sendPacket]
  );

  // Gentle rematch offer polling strictly while sitting on MATCH_SUMMARY
  useEffect(() => {
    if (isSolo || phase !== 'MATCH_SUMMARY') return;
    let active = true;
    const pollOffer = async () => {
      if (!active || document.visibilityState !== 'visible') return;
      try {
        const res = await getGameRoom(sdk.room.roomCode);
        if (!active || !res.room) return;
        setRematchOffer(res.room.rematchOffer || null);
        setRematchDeclinedBy(res.room.rematchDeclinedBy || null);
      } catch {
        // ignore transient network blip
      }
    };
    const timer = window.setInterval(pollOffer, 3500);
    pollOffer();
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isSolo, phase, sdk.room.roomCode]);

  // Server-Authoritative Snapshot Polling Loop (100% independent of WebRTC DataChannel!)
  useEffect(() => {
    if (isSolo || phase === 'MATCH_SUMMARY') return;
    let active = true;
    let inFlight = false;
    let timerId: number | null = null;
    const scheduleNext = () => {
      if (!active) return;
      const delayMs = isLiveChannelOpen() ? 4500 : 2400;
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
        if (!active) return;
        if (
          res.errorCode === 'ROOM_CLOSED' ||
          res.errorCode === 'PLAYER_KICKED' ||
          res.errorCode === 'ROOM_NOT_FOUND' ||
          res.room?.status === 'closed'
        ) {
          window.dispatchEvent(
            new CustomEvent('pa_room_closed', {
              detail: {
                code: sdk.room.roomCode,
                reason: res.error || 'The host closed this room.',
              },
            })
          );
          return;
        }
        if (!res.room) return;
        if (res.room.matchState?.seq) {
          applyServerMatchState(res.room.matchState);
          return;
        }
        // Backwards-compatible fallback for legacy rooms without matchState
        const remote = res.room.config?.liveTurnState as LockstepStateSnapshot | undefined;
        if (!remote || remote.matchEpoch <= matchEpochRef.current) return;
        if (isRecordingRef.current && remote.phase === phaseRef.current) return;
        matchEpochRef.current = remote.matchEpoch;
        if (remote.round && remote.round !== roundRef.current) setRound(remote.round);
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
  }, [isSolo, isLiveChannelOpen, phase, sdk.room.roomCode, applyServerMatchState]);

  // Lazy-load 300 Academic Topics Schema Map once on mount (0 KB boot bundle)
  // and immediately hydrate the manifest's exact TopicNodeV2 once loaded (prevents direct-join race).
  useEffect(() => {
    let cancelled = false;
    loadTopics300Lazy()
      .then(() => {
        if (cancelled) return;
        const mId = getManifestTopicId(matchManifest, roundRef.current);
        const manifestHit = mId ? getTopicById(mId) : undefined;
        if (manifestHit) {
          setTopic(manifestHit);
          return;
        }
        if (matchConfig.customIdea && matchConfig.customIdea.length >= 6) return;
        const hydrated =
          getTopicById(topic.id) ||
          pickRoundTopic(
            sdk.room.seed,
            Math.max(0, roundRef.current - 1),
            matchConfig.topicCategory,
            matchConfig.ladderMode || 'standard'
          );
        if (hydrated) setTopic(hydrated);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [matchConfig.customIdea, matchConfig.topicCategory, matchConfig.ladderMode, matchManifest, sdk.room.seed]);

  // Restore in-progress draft text on accidental refresh during active write phases
  useEffect(() => {
    if (phase === 'ASKER_WRITE' && isMyAskerTurn && !questionTextRef.current) {
      const saved = readDraft(round, 'asker');
      if (saved) setQuestionText(saved);
    } else if (phase === 'ANSWERER_WRITE' && isMyAnswererTurn && !answerTextRef.current) {
      const saved = readDraft(round, 'answerer');
      if (saved) setAnswerText(saved);
    }
    if (phase !== 'ASKER_WRITE' && phase !== 'ANSWERER_WRITE') {
      lockInFlightRef.current = false;
    }
  }, [phase, round, isMyAskerTurn, isMyAnswererTurn, readDraft]);

  // Reset stage scroll smoothly on phase transition (prevents cropped topic headers in 2 Speak / 3 Results!)
  useEffect(() => {
    window.dispatchEvent(new Event('pa_stage_scroll_top'));
  }, [phase]);

  // Strict UNMOUNT-ONLY hardware mic cleanup (Rev 56):
  // NEVER re-run on sdk/isSolo/callback reference changes — that previously killed live 1v1 recording
  // and froze the UI at "RECORDING · 0.0S / 12S"!
  useEffect(() => {
    const releaseMic = () => {
      recorderRef.current?.cancel('unmount');
      recordStartedAtRef.current = 0;
      remoteLevelRef.current = 0;
      isRecordingRef.current = false;
      setIsRecording(false);
      setIsStartingMic(false);
    };
    sdkRef.current.registerCleanup(releaseMic);
    return () => {
      releaseMic();
      clearEphemeralTopics();
    };
  }, []);

  const runAskerAudit = useCallback(
    async (
      finalTranscript: string,
      metrics: AcousticMetricsInput,
      audioBlob: Blob | null = null,
      audioMimeType = ''
    ) => {
      if (auditInFlightRef.current) return;
      auditInFlightRef.current = true;
      setAuditError(null);
      setAuditErrorCode(null);
      pendingAuditRef.current = {
        role: 'asker',
        audioBlob,
        audioMimeType,
        transcript: finalTranscript,
        metrics,
      };
      try {
        totalActiveMsRef.current += Math.round(Math.max(0, metrics.durationSec) * 1000);
        const startedAt = Date.now();
        const res = await auditTurnAsync({
          contractVersion: '1.0',
          lang: 'en',
          role: 'asker',
          topic,
          roomLadder: matchConfig.ladderMode || 'standard',
          roomTier: effectiveRoomTier,
          challenge: activeChallenge,
          taskSpec: activeTaskSpecRef.current,
          writtenText: questionTextRef.current,
          spokenText: finalTranscript,
          audioBlob,
          audioMimeType,
          roomCode: sdk.room.roomCode,
          round,
          auditPass: sdk.room.config?.auditPass,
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
        clearDraft(round, 'asker');
        const turnSkills = extractTurnSkillSignals(res);
        const origWritten = (askerOriginalTextRef.current || questionTextRef.current).trim().replace(/\s+/g, ' ');
        const isUnsafe = Boolean(res.rawAskerAudit.unsafe || containsUnsafeText(origWritten));
        const isNonSpeech =
          res.rawAskerAudit.cappedReason === 'non_speech' ||
          (res.rawAskerAudit.speechMode !== 'text_only' &&
            isNonSpeechTranscript(res.rawAskerAudit.transcriptUsed));
        const shouldReplace = Boolean(
          isUnsafe ||
            res.rawAskerAudit.topic.score < 30 ||
            !res.rawAskerAudit.gate.passed ||
            isNonSpeech
        );
        const qSource: QuestionSourceKind = shouldReplace ? 'backup' : 'player';
        const qQuality: QuestionQualityTag = shouldReplace
          ? 'backup'
          : res.rawAskerAudit.topic.score < 40
          ? 'weak'
          : 'valid';
        const lockedQ = shouldReplace
          ? getCanonicalBackupQuestion(topic, matchConfig.ladderMode || 'standard')
          : origWritten;
        setRoundQuestionSource(qSource);
        roundQuestionSourceRef.current = qSource;
        setRoundQuestionQuality(qQuality);
        roundQuestionQualityRef.current = qQuality;
        setRoundBackupQuestion(shouldReplace ? lockedQ : '');
        roundBackupQuestionRef.current = shouldReplace ? lockedQ : '';

        const verdict: AskerAuditResult = {
          ...res.rawAskerAudit,
          timedOut: Boolean(res.timedOut || res.rawAskerAudit.timedOut) || undefined,
          unsafe: isUnsafe || undefined,
          questionReplaced: shouldReplace || undefined,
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
          // Strict v2.4/v2.8 privacy: share ONLY safe raw locked question or neutral Topic Question backup
          sendPacket({
            t: 'vox_verdict',
            round,
            questionText: lockedQ,
            verdict: buildOpponentSummaryVerdict(verdict),
            ts: Date.now(),
          });
          if (localSeqRef.current > 0) {
            sendMatchAction({
              roomCode: sdk.room.roomCode,
              action: 'submit_turn',
              expectedSeq: localSeqRef.current,
              role: 'asker',
              lockedQuestion: lockedQ,
              questionSource: qSource,
              questionQuality: qQuality,
              turn: {
                role: 'asker',
                timedOut: Boolean(verdict.timedOut),
                overallScore: verdict.overallScore,
                writeScore: verdict.writing.score,
                speakScore: verdict.acoustic.score,
                topicScore: verdict.topic.score,
                voiceMatchPct: verdict.voiceMatchPct,
                wpm: verdict.acoustic.wpm,
                qualityLevel: verdict.qualityLevel || 2,
                transcript: verdict.transcriptUsed || '',
                suggestedUpgrade: verdict.writing.suggestedUpgrade || '',
                writtenText: isUnsafe ? '' : origWritten,
                note: verdict.tip || '',
                audit: verdict as unknown as Record<string, unknown>,
              },
            })
              .then((msRes) => {
                if (msRes.ok && msRes.matchState) applyServerMatchState(msRes.matchState);
              })
              .catch(() => {});
          } else {
            syncGameTurnState({
              roomCode: sdk.room.roomCode,
              matchEpoch: nextEpoch,
              round,
              phase: 'ASKER_VERDICT',
              activeUserId: activeAskerId,
              topicId: topic.id,
              askerUserId: activeAskerId,
              answererUserId: activeAnswererId,
              questionText: lockedQ,
              phaseEndsAt: holdEndsAt,
              askerScore: verdict.overallScore,
            }).catch(() => {});
          }
        }
        sdk.audio.playTone(verdict.overallScore >= 70 ? 660 : 390, 110);
      } finally {
        auditInFlightRef.current = false;
      }
    },
    [topic, matchConfig.ladderMode, activeChallenge, writeTotalSec, isSolo, sendPacket, round, sdk.audio, sdk.room.roomCode, sdk.room.config?.auditPass, activeAskerId, activeAnswererId, applyServerMatchState, clearDraft]
  );

  const runAnswererAudit = useCallback(
    async (
      finalTranscript: string,
      metrics: AcousticMetricsInput,
      audioBlob: Blob | null = null,
      audioMimeType = ''
    ) => {
      if (auditInFlightRef.current) return;
      auditInFlightRef.current = true;
      setAuditError(null);
      setAuditErrorCode(null);
      pendingAuditRef.current = {
        role: 'answerer',
        audioBlob,
        audioMimeType,
        transcript: finalTranscript,
        metrics,
      };
      try {
        totalActiveMsRef.current += Math.round(Math.max(0, metrics.durationSec) * 1000);
        const startedAt = Date.now();
        const res = await auditTurnAsync({
          contractVersion: '1.0',
          lang: 'en',
          role: 'answerer',
          topic,
          roomLadder: matchConfig.ladderMode || 'standard',
          roomTier: effectiveRoomTier,
          challenge: activeChallenge,
          taskSpec: activeTaskSpecRef.current,
          questionContext: questionForAnswerer,
          questionQuality: activeQuestionQuality,
          writtenText: answerTextRef.current,
          spokenText: finalTranscript,
          audioBlob,
          audioMimeType,
          roomCode: sdk.room.roomCode,
          round,
          auditPass: sdk.room.config?.auditPass,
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
        clearDraft(round, 'answerer');
        const turnSkills = extractTurnSkillSignals(res);
        const verdict: AnswerAuditResult = {
          ...res.rawAnswerAudit,
          timedOut: Boolean(res.timedOut || res.rawAnswerAudit.timedOut) || undefined,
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
            answerText: '',
            verdict: buildOpponentSummaryVerdict(verdict),
            ts: Date.now(),
          });
          if (localSeqRef.current > 0) {
            sendMatchAction({
              roomCode: sdk.room.roomCode,
              action: 'submit_turn',
              expectedSeq: localSeqRef.current,
              role: 'answerer',
              turn: {
                role: 'answerer',
                timedOut: Boolean(verdict.timedOut),
                overallScore: verdict.overallScore,
                writeScore: verdict.writing.score,
                speakScore: verdict.acoustic.score,
                qaMatchScore: verdict.qaMatchScore,
                voiceMatchPct: verdict.voiceMatchPct,
                wpm: verdict.acoustic.wpm,
                qualityLevel: verdict.qualityLevel || 2,
                transcript: verdict.transcriptUsed || '',
                suggestedUpgrade: verdict.writing.suggestedUpgrade || '',
                writtenText: verdict.unsafe ? '' : answerTextRef.current,
                note: verdict.tip || '',
                audit: verdict as unknown as Record<string, unknown>,
              },
            })
              .then((msRes) => {
                if (msRes.ok && msRes.matchState) applyServerMatchState(msRes.matchState);
              })
              .catch(() => {});
          } else {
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
        }
        sdk.audio.playTone(verdict.overallScore >= 70 ? 680 : 400, 110);
      } finally {
        auditInFlightRef.current = false;
      }
    },
    [topic, matchConfig.ladderMode, activeChallenge, questionForAnswerer, activeQuestionQuality, writeTotalSec, isSolo, sendPacket, round, recordRoundSnapshot, sdk.audio, sdk.room.roomCode, sdk.room.config?.auditPass, activeAskerId, activeAnswererId, applyServerMatchState, clearDraft]
  );

  const flashPasteWarning = useCallback((msg: string) => {
    setPasteWarning(msg);
    window.setTimeout(() => setPasteWarning(null), 2600);
  }, []);

  const lockActiveWrite = useCallback(() => {
    if (lockInFlightRef.current) return;
    lockInFlightRef.current = true;
    const role: 'asker' | 'answerer' = phase === 'ANSWERER_WRITE' ? 'answerer' : 'asker';
    const currentText = role === 'answerer' ? answerTextRef.current : questionTextRef.current;
    const words = tokenizeWords(currentText);
    const normalizedQ = words.join(' ');
    if (role === 'asker' && words.length >= 3 && previousQuestionsRef.current.has(normalizedQ)) {
      lockInFlightRef.current = false;
      flashPasteWarning('Write a new question instead of repeating an earlier round.');
      return;
    }
    if (role === 'asker') {
      askerOriginalTextRef.current = currentText;
      setAskerOriginalText(currentText);
      if (normalizedQ) previousQuestionsRef.current.add(normalizedQ);
    }
    writeRemainingOnLockRef.current = Math.max(0, (phaseEndsAt - Date.now()) / 1000);
    if (writeStartedAtRef.current !== null) {
      totalActiveMsRef.current += Math.max(0, Date.now() - writeStartedAtRef.current);
    }
    setIsLocked(true);
    setRecordElapsedSec(0);
    setSilenceAlert(false);
    setMicError(null);
    clearDraft(round, role);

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

    const nextSpeakSec = role === 'answerer' ? answererSpeakTotalSec : askerSpeakTotalSec;
    const speakEnds = Date.now() + nextSpeakSec * 1000;
    setTimeLeftSec(nextSpeakSec);
    broadcastPhase(role === 'asker' ? 'ASKER_SPEAK' : 'ANSWERER_SPEAK', speakEnds, {
      q: questionTextRef.current,
      a: answerTextRef.current,
    });
    if (!isSolo && localSeqRef.current > 0) {
      sendMatchAction({
        roomCode: sdk.room.roomCode,
        action: 'set_sub_step',
        subStep: 'speak',
      }).catch(() => {});
    }
    sdk.audio.playTone(540, 80);
  }, [
    phase,
    phaseEndsAt,
    askerSpeakTotalSec,
    answererSpeakTotalSec,
    isSolo,
    sendTypingThrottled,
    round,
    clearDraft,
    runAskerAudit,
    runAnswererAudit,
    broadcastPhase,
    flashPasteWarning,
    sdk.audio,
  ]);

  const handleSkipSpeakTextOnly = useCallback(() => {
    const role: 'asker' | 'answerer' = phase === 'ANSWERER_SPEAK' ? 'answerer' : 'asker';
    const auditPhase: VoxPhase = role === 'asker' ? 'ASKER_AUDIT' : 'ANSWERER_AUDIT';
    recordStartedAtRef.current = 0;
    isRecordingRef.current = false;
    recorderRef.current?.cancel('skip_text_only');
    setIsRecording(false);
    setIsStartingMic(false);
    setSilenceAlert(false);
    setMicError(null);
    setRecordElapsedSec(0);
    if (!isSolo) {
      setListeningClipActive(false);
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
    broadcastPhase(auditPhase, Date.now() + 8500, {
      q: questionTextRef.current,
      a: answerTextRef.current,
    });
    if (role === 'asker') runAskerAudit('', EMPTY_ACOUSTIC);
    else runAnswererAudit('', EMPTY_ACOUSTIC);
  }, [phase, isSolo, setListeningClipActive, sendPacket, round, broadcastPhase, runAskerAudit, runAnswererAudit]);

  const stopAndScoreRecording = useCallback(async (forceTextFallbackOnEmpty = false) => {
    const role: 'asker' | 'answerer' = phase === 'ANSWERER_SPEAK' ? 'answerer' : 'asker';
    const auditPhase: VoxPhase = role === 'asker' ? 'ASKER_AUDIT' : 'ANSWERER_AUDIT';
    const engine = recorderRef.current;
    recordStartedAtRef.current = 0;
    if (!engine || !engine.isRecording()) {
      isRecordingRef.current = false;
      setIsRecording(false);
      setIsStartingMic(false);
      setSilenceAlert(false);
      if (!isSolo) {
        setListeningClipActive(false);
      }
      broadcastPhase(auditPhase, Date.now() + 8500, {
        q: questionTextRef.current,
        a: answerTextRef.current,
      });
      if (role === 'asker') runAskerAudit('', EMPTY_ACOUSTIC);
      else runAnswererAudit('', EMPTY_ACOUSTIC);
      return;
    }
    isRecordingRef.current = false;
    setIsRecording(false);
    setSilenceAlert(false);
    const captured = await engine.stop();
    if (!captured) {
      if (forceTextFallbackOnEmpty) {
        handleSkipSpeakTextOnly();
        return;
      }
      setMicError('No audio captured — tap to record again. (REC_EMPTY)');
      setRecordElapsedSec(0);
      return;
    }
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
      if (forceTextFallbackOnEmpty) {
        handleSkipSpeakTextOnly();
        return;
      }
      setMicError(audioGate.reason || 'No voice captured — tap to record again. (REC_EMPTY)');
      setRecordElapsedSec(0);
      return;
    }
    // Immediately show EvaluationLoadingCard (zero white flash!)
    broadcastPhase(auditPhase, Date.now() + 8500, {
      q: questionTextRef.current,
      a: answerTextRef.current,
    });
    if (role === 'asker') runAskerAudit(captured.transcript, captured.metrics, captured.audioBlob, captured.audioMimeType);
    else runAnswererAudit(captured.transcript, captured.metrics, captured.audioBlob, captured.audioMimeType);
  }, [
    phase,
    runAskerAudit,
    runAnswererAudit,
    handleSkipSpeakTextOnly,
    setListeningClipActive,
    broadcastPhase,
    isSolo,
    sendPacket,
    round,
  ]);

  const handleCancelRecord = useCallback(() => {
    const role: 'asker' | 'answerer' = phase === 'ANSWERER_SPEAK' ? 'answerer' : 'asker';
    recordStartedAtRef.current = 0;
    isRecordingRef.current = false;
    recorderRef.current?.cancel('user_retake');
    setIsRecording(false);
    setIsStartingMic(false);
    setSilenceAlert(false);
    setRecordElapsedSec(0);
    setMicError(null);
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
  }, [phase, isSolo, sendPacket, round]);

  const handleShadowActiveChange = useCallback(
    (active: boolean) => {
      setShadowActive(active);
      if (active && !isSolo && localSeqRef.current > 0) {
        sendMatchAction({
          roomCode: sdk.room.roomCode,
          action: 'extend_result_hold',
          expectedSeq: localSeqRef.current,
        })
          .then((res) => {
            if (res.ok && res.matchState) applyServerMatchState(res.matchState);
          })
          .catch(() => {});
      } else if (!active) {
        setPhaseEndsAt((prev) => Math.max(prev, Date.now() + 5000));
      }
    },
    [isSolo, sdk.room.roomCode, applyServerMatchState]
  );

  const startAnswererTurn = useCallback(() => {
    if (!isSolo && localSeqRef.current > 0) {
      sendMatchAction({
        roomCode: sdk.room.roomCode,
        action: 'ready_result',
        roundIndex: round - 1,
        stage: 'ASKER_RESULT',
        expectedSeq: localSeqRef.current,
      })
        .then((res) => {
          if (res.ok && res.matchState) applyServerMatchState(res.matchState);
        })
        .catch(() => {});
      sdk.audio.playTone(580, 90);
      return;
    }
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
  }, [isSolo, sdk.room.roomCode, applyServerMatchState, writeTotalSec, broadcastPhase, questionForAnswerer, sdk.audio]);

  const handleAfterAnswererVerdict = useCallback(() => {
    if (isSolo) {
      broadcastPhase('MATCH_SUMMARY', 0);
      return;
    }
    if (localSeqRef.current > 0) {
      if (activeChallenge?.id) pushRecentId('challenges', activeChallenge.id);
      pushRecentId('topics', topic.id);
      sendMatchAction({
        roomCode: sdk.room.roomCode,
        action: 'ready_result',
        roundIndex: round - 1,
        stage: 'ANSWERER_RESULT',
        expectedSeq: localSeqRef.current,
      })
        .then((res) => {
          if (res.ok && res.matchState) applyServerMatchState(res.matchState);
        })
        .catch(() => {});
      sdk.audio.playTone(620, 100);
      return;
    }
    const aAudit = askerAuditRef.current;
    const ansAudit = answerAuditRef.current;
    const qSource: QuestionSourceKind =
      !isSolo && serverMatchState?.questionSource === 'backup'
        ? 'backup'
        : roundQuestionSourceRef.current;
    const safeBackupQ = roundBackupQuestionRef.current || serverMatchState?.lockedQuestion || '';
    const rawQ = (
      qSource === 'backup' && safeBackupQ
        ? safeBackupQ
        : askerOriginalTextRef.current || serverMatchState?.lockedQuestion || questionTextRef.current
    )
      .trim()
      .replace(/\s+/g, ' ');
    const askerUnsafe = Boolean(aAudit?.unsafe);
    const answererUnsafe = Boolean(ansAudit?.unsafe);
    const askerNonSpeech = aAudit?.cappedReason === 'non_speech';
    const answererNonSpeech = ansAudit?.cappedReason === 'non_speech';
    const askerTimedOut = !aAudit;
    const answererTimedOut = !ansAudit;
    const askerLowTask = aAudit?.topic?.score !== undefined && aAudit.topic.score < 30;
    const ansLowTask = ansAudit?.qaMatchScore !== undefined && ansAudit.qaMatchScore < 30;
    const voidForIrt = Boolean(
      askerTimedOut ||
        answererTimedOut ||
        askerNonSpeech ||
        answererNonSpeech ||
        askerUnsafe ||
        answererUnsafe ||
        (askerLowTask && ansLowTask)
    );
    if (activeChallenge?.id) pushRecentId('challenges', activeChallenge.id);
    pushRecentId('topics', topic.id);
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
      askerWriteScore: aAudit?.writing.score,
      askerSpeakScore: aAudit?.acoustic.score,
      askerTaskScore: aAudit?.topic.score,
      askerFluencyScore: aAudit?.acoustic.fluencyScore,
      answererWriteScore: ansAudit?.writing.score,
      answererSpeakScore: ansAudit?.acoustic.score,
      answererTaskScore: ansAudit?.qaMatchScore,
      answererFluencyScore: ansAudit?.acoustic.fluencyScore,
      askerWpm: aAudit?.acoustic.wpm ?? 0,
      answererWpm: ansAudit?.acoustic.wpm ?? 0,
      askerSkills: aAudit?.turnSkills,
      answererSkills: ansAudit?.turnSkills,
      challengeId: activeChallenge?.id,
      challengeTier: activeChallenge?.tier,
      challengeClearedCount:
        (aAudit?.challengeOutcome?.cleared ? 1 : 0) +
        (ansAudit?.challengeOutcome?.cleared ? 1 : 0),
      challengeCoinMultiplier: Math.max(
        aAudit?.challengeOutcome?.coinMultiplier ?? 1.0,
        ansAudit?.challengeOutcome?.coinMultiplier ?? 1.0
      ),
      askerChallengeMult: aAudit?.challengeOutcome?.coinMultiplier ?? 1.0,
      answererChallengeMult: ansAudit?.challengeOutcome?.coinMultiplier ?? 1.0,
      askerTimedOut,
      answererTimedOut,
      askerSpeechMode: aAudit?.speechMode,
      answererSpeechMode: ansAudit?.speechMode,
      askerNonSpeech,
      answererNonSpeech,
      askerUnsafe,
      answererUnsafe,
      questionSource: qSource,
      voidForIrt,
      questionText: rawQ,
      answerText: answererUnsafe ? '' : answerTextRef.current,
    };
    setRoundScores((prev) => {
      const filtered = prev.filter((r) => r.round !== round);
      return [...filtered, snap].sort((a, b) => a.round - b.round);
    });
    broadcastPhase('ROUND_CLASH', Date.now() + ROUND_CLASH_MS, {
      q: rawQ,
      a: answerTextRef.current,
      roundScore: snap,
    });
    sdk.audio.playTone(620, 100);
  }, [isSolo, round, topic.id, topic.title, activeAskerId, activeAnswererId, activeChallenge, broadcastPhase, sdk.audio]);

  const handleContinueFromRoundClash = useCallback(() => {
    if (isSolo) {
      broadcastPhase('MATCH_SUMMARY', 0);
      return;
    }
    if (localSeqRef.current > 0) {
      sendMatchAction({
        roomCode: sdk.room.roomCode,
        action: 'ready_next_round',
        roundIndex: round - 1,
        expectedSeq: localSeqRef.current,
      })
        .then((res) => {
          if (res.ok && res.matchState) applyServerMatchState(res.matchState);
        })
        .catch(() => {});
      sdk.audio.playTone(620, 100);
      return;
    }
    if (round >= effectiveTotalRounds) {
      broadcastPhase('MATCH_SUMMARY', 0);
      return;
    }
    const nextRoundNum = round + 1;
    const manifestTopicId = getManifestTopicId(matchManifest, nextRoundNum);
    const nextTopic =
      (matchConfig.customIdea && matchConfig.customIdea.length >= 6
        ? buildCustomTopicCard(matchConfig.customIdea, matchConfig.ladderMode || 'standard')
        : null) ||
      (manifestTopicId && getTopicById(manifestTopicId)) ||
      pickRoundTopic(
        sdk.room.seed,
        nextRoundNum - 1,
        matchConfig.topicCategory,
        matchConfig.ladderMode || 'standard'
      );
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

  // Stable refs so the timer NEVER resets on re-render, poll, or sdk.audio changes!
  const timerCallbacksRef = useRef({
    lockActiveWrite,
    stopAndScoreRecording,
    startAnswererTurn,
    handleAfterAnswererVerdict,
    handleContinueFromRoundClash,
    broadcastPhase,
    applyServerMatchState,
    playTone: sdk.audio.playTone,
    isMyAskerTurn,
    isMyAnswererTurn,
    isActiveActor,
    writeTotalSec,
    roomCode: sdk.room.roomCode,
  });
  timerCallbacksRef.current = {
    lockActiveWrite,
    stopAndScoreRecording,
    startAnswererTurn,
    handleAfterAnswererVerdict,
    handleContinueFromRoundClash,
    broadcastPhase,
    applyServerMatchState,
    playTone: sdk.audio.playTone,
    isMyAskerTurn,
    isMyAnswererTurn,
    isActiveActor,
    writeTotalSec,
    roomCode: sdk.room.roomCode,
  };
  const phaseEndsAtRef = useRef(phaseEndsAt);
  phaseEndsAtRef.current = phaseEndsAt;

  // Deterministic phase countdown (250ms UI tick, stable deps -> ZERO timer reset freeze!)
  useEffect(() => {
    if (phase === 'MATCH_SUMMARY') return;
    const timer = window.setInterval(() => {
      const cb = timerCallbacksRef.current;
      // Rev 48 Tranche 2: freeze countdown completely while match is paused
      if (!isSolo && serverMatchState?.paused) return;
      const now = Date.now();
      const targetEndsAt =
        !isSolo &&
        (phase === 'COIN_FLIP' ||
          phase === 'ROLE_SWAP' ||
          phase === 'TOPIC_REVEAL' ||
          phase === 'ASKER_VERDICT' ||
          phase === 'ANSWERER_VERDICT' ||
          phase === 'ROUND_CLASH') &&
        serverEndsAtRef.current > 0
          ? serverEndsAtRef.current
          : phaseEndsAtRef.current;
      const remainingMs = targetEndsAt - now;
      const remainingSec = Math.max(0, remainingMs / 1000);

      if (
        phase === 'ASKER_WRITE' ||
        phase === 'ASKER_SPEAK' ||
        phase === 'ANSWERER_WRITE' ||
        phase === 'ANSWERER_SPEAK'
      ) {
        // Gate React state update to integer-second boundary (~75% fewer full-tree re-renders!)
        const nextIntSec = Math.ceil(remainingSec);
        setTimeLeftSec((prev) => (Math.ceil(prev) === nextIntSec ? prev : nextIntSec));
      }

      // Belt-and-suspenders recording elapsed clock (never stalls at 0.0S on iOS WebKit!)
      if (
        (phase === 'ASKER_SPEAK' || phase === 'ANSWERER_SPEAK') &&
        isRecordingRef.current &&
        recordStartedAtRef.current > 0
      ) {
        const rawElapsed = Math.min(speakTotalSec, Math.max(0, (now - recordStartedAtRef.current) / 1000));
        const elapsedStep = Math.round(rawElapsed * 5) / 5;
        setRecordElapsedSec((prev) => (elapsedStep > prev ? elapsedStep : prev));
      }

      if (
        phase === 'ASKER_VERDICT' ||
        phase === 'ANSWERER_VERDICT' ||
        phase === 'ROUND_CLASH'
      ) {
        if ((phase === 'ASKER_VERDICT' || phase === 'ANSWERER_VERDICT') && shadowActiveRef.current) {
          setVerdictCountdownSec(null);
          return;
        }
        setVerdictCountdownSec(isSolo ? null : Math.max(0, Math.ceil(remainingMs / 1000)));
      } else {
        setVerdictCountdownSec(null);
      }

      if (remainingMs > 0) return;

      // SERVER-AUTHORITATIVE 1v1 TRANSITIONS (ROUND_INTRO, ASKER_RESULT, ANSWERER_RESULT, ROUND_SUMMARY)
      if (!isSolo && localSeqRef.current > 0) {
        if (
          phase === 'COIN_FLIP' ||
          phase === 'ROLE_SWAP' ||
          phase === 'TOPIC_REVEAL' ||
          phase === 'ASKER_VERDICT' ||
          phase === 'ANSWERER_VERDICT' ||
          phase === 'ROUND_CLASH'
        ) {
          if (autoAdvanceSentSeqRef.current === localSeqRef.current) return;
          autoAdvanceSentSeqRef.current = localSeqRef.current;
          sendMatchAction({
            roomCode: cb.roomCode,
            action: 'advance_phase',
            expectedSeq: localSeqRef.current,
          })
            .then((res) => {
              if (res.ok && res.matchState) {
                cb.applyServerMatchState(res.matchState);
              } else {
                window.setTimeout(() => {
                  if (autoAdvanceSentSeqRef.current === localSeqRef.current) {
                    autoAdvanceSentSeqRef.current = -1;
                  }
                }, 1500);
              }
            })
            .catch(() => {
              autoAdvanceSentSeqRef.current = -1;
            });
          return;
        }
      }

      const epochKey = matchEpochRef.current;
      if (handledAutoEpochRef.current === epochKey && !isSolo) return;

      if ((phase === 'COIN_FLIP' || phase === 'ROLE_SWAP' || phase === 'TOPIC_REVEAL') && cb.isMyAskerTurn) {
        handledAutoEpochRef.current = epochKey;
        writeStartedAtRef.current = now;
        lastInputLenRef.current = 0;
        setTimeLeftSec(cb.writeTotalSec);
        cb.broadcastPhase('ASKER_WRITE', now + cb.writeTotalSec * 1000);
        cb.playTone(520, 90);
      } else if ((phase === 'ASKER_WRITE' || phase === 'ANSWERER_WRITE') && cb.isActiveActor) {
        handledAutoEpochRef.current = epochKey;
        cb.lockActiveWrite();
      } else if ((phase === 'ASKER_SPEAK' || phase === 'ANSWERER_SPEAK') && cb.isActiveActor) {
        handledAutoEpochRef.current = epochKey;
        cb.stopAndScoreRecording(true);
      } else if (!isSolo && phase === 'ASKER_VERDICT' && cb.isMyAskerTurn) {
        handledAutoEpochRef.current = epochKey;
        cb.startAnswererTurn();
      } else if (!isSolo && phase === 'ANSWERER_VERDICT' && cb.isMyAnswererTurn) {
        handledAutoEpochRef.current = epochKey;
        cb.handleAfterAnswererVerdict();
      } else if (!isSolo && phase === 'ROUND_CLASH') {
        handledAutoEpochRef.current = epochKey;
        cb.handleContinueFromRoundClash();
      } else if (
        !isSolo &&
        !cb.isActiveActor &&
        (phase === 'ASKER_WRITE' ||
          phase === 'ASKER_SPEAK' ||
          phase === 'ANSWERER_WRITE' ||
          phase === 'ANSWERER_SPEAK') &&
        now > phaseEndsAtRef.current + WATCHER_TIMEOUT_GRACE_MS
      ) {
        handledAutoEpochRef.current = epochKey;
        advanceGameTurnOnTimeout({
          roomCode: cb.roomCode,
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
            }
          })
          .catch(() => {});
      }
    }, 250);

    return () => window.clearInterval(timer);
  }, [phase, isSolo]);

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
      writeDraft(round, role, capped);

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
    [flashPasteWarning, isSolo, sendTypingThrottled, round, writeDraft]
  );

  const handleToggleRecord = useCallback(async () => {
    const engine = recorderRef.current;
    if (!engine) return;
    if (isRecording || engine.isRecording()) {
      await stopAndScoreRecording();
      return;
    }
    if (startingRecordRef.current || engine.isStarting()) return;
    startingRecordRef.current = true;
    const role: 'asker' | 'answerer' = phase === 'ANSWERER_SPEAK' ? 'answerer' : 'asker';
    const startedPhase = phase;
    setMicError(null);
    setSilenceAlert(false);
    setRecordElapsedSec(0);
    recordStartedAtRef.current = 0;

    try {
      // Stop any active TTS before capturing hardware mic (matches EchoArena stopAudioSafely)
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          const wasSpeaking = Boolean(window.speechSynthesis.speaking || window.speechSynthesis.pending);
          window.speechSynthesis.cancel();
          if (wasSpeaking) {
            // Brief iOS AVAudioSession handoff pause so mic route opens cleanly
            await new Promise((r) => window.setTimeout(r, 180));
          }
        } catch {
          // ignore WebKit TTS cancel error
        }
      }
      const started = await engine.start({
        isSolo,
        preferMp4: true,
        preferCleanFreshMic: true,
        maxDurationSec: speakTotalSec,
        cloneLocalMicTrack,
        setListeningClipActive,
        suspendLocalMicForCapture,
        resumeLocalMicAfterCapture,
        onError: (msg) => {
          setMicError(msg);
        },
        onStateChange: (snap) => {
          isRecordingRef.current = snap.isRecording;
          setIsStartingMic(snap.isStarting);
          setIsRecording(snap.isRecording);
          setSilenceAlert(snap.silenceAlert);
          if (snap.isRecording) {
            setRecordElapsedSec((prev) => (snap.elapsedSec >= prev ? snap.elapsedSec : prev));
          } else if (snap.phase === 'idle') {
            recordStartedAtRef.current = 0;
            if (snap.elapsedSec === 0) setRecordElapsedSec(0);
          }
          if (snap.error) setMicError(snap.error);
        },
        onTick: (snap) => {
          if (!isSolo && snap.isRecording) {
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
      if (!started) {
        recordStartedAtRef.current = 0;
        isRecordingRef.current = false;
        setIsRecording(false);
        return;
      }
      if (phaseRef.current !== startedPhase) {
        engine.cancel('phase_changed');
        recordStartedAtRef.current = 0;
        isRecordingRef.current = false;
        setIsRecording(false);
        return;
      }
      recordStartedAtRef.current = Date.now();
      isRecordingRef.current = true;
      setIsRecording(true);
    } finally {
      startingRecordRef.current = false;
      setIsStartingMic(engine.isStarting());
    }
  }, [
    isRecording,
    stopAndScoreRecording,
    phase,
    cloneLocalMicTrack,
    setListeningClipActive,
    suspendLocalMicForCapture,
    resumeLocalMicAfterCapture,
    speakTotalSec,
    isSolo,
    sendPacket,
    round,
  ]);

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
    clearDraft(round, 'asker');
    clearDraft(round, 'answerer');
    recorderRef.current?.cancel('match_summary');
    recordStartedAtRef.current = 0;
    isRecordingRef.current = false;
    setIsRecording(false);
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
    ? 'View Final Results'
    : `Ready for Round ${round + 1}`;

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
          ladderMode={matchConfig.ladderMode || 'standard'}
          isSolo={isSolo}
          topic={topic}
          topicCategory={matchConfig.topicCategory}
          customPreviewTitles={
            matchManifest?.customPreviewTitles ||
            matchManifest?.customTopics?.map((c) => String(c.title || '')).filter(Boolean) ||
            null
          }
          challenge={activeChallenge}
          currentUserId={sdk.currentUser.telegramId}
          myParticipant={myParticipant}
          opponent={opponent}
          asker={askerParticipant}
          answerer={answererParticipant}
          isMyAskerTurn={isMyAskerTurn}
          scoreboard={scoreboard}
          phaseEndsAt={!isSolo && serverMatchState?.phase === 'ROUND_INTRO' ? serverMatchState.phaseEndsAt : phaseEndsAt}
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
      const isFinalRound = isSolo || round >= effectiveTotalRounds;
      const readyIds = serverMatchState?.readyUserIds || [];
      const nextRoundNum = round + 1;
      const nextChId = !isFinalRound ? getManifestChallengeId(matchManifest, nextRoundNum) : null;
      const nextCh = nextChId ? getChallengeById(nextChId) : null;
      const nextAskerId = !isFinalRound ? getAskerForRound(nextRoundNum) : null;
      const nextAskerName =
        nextAskerId === sdk.currentUser.telegramId
          ? 'You'
          : sdk.room.participants.find((p) => p.userId === nextAskerId)?.displayName ||
            opponent?.displayName ||
            'Opponent';
      return (
        <RoundClashView
          key={`clash-r${round}`}
          round={round}
          totalRounds={effectiveTotalRounds}
          ladderMode={matchConfig.ladderMode || 'standard'}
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
          readyCount={readyIds.length}
          iAmReady={readyIds.includes(sdk.currentUser.telegramId)}
          isFinalRound={isFinalRound}
          nextRoundPreview={
            !isFinalRound
              ? {
                  round: nextRoundNum,
                  tier: nextCh?.tier || Math.min(5, nextRoundNum),
                  challengeTitle: nextCh?.title,
                  nextAskerName,
                }
              : null
          }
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
          rematchOffer={rematchOffer}
          rematchDeclinedBy={rematchDeclinedBy}
          rematchBusy={rematchBusy}
          onProfilePatched={(patch) => {
            setSettlement((prev) => {
              if (!prev?.gameProfile) return prev;
              const nextProfile = {
                ...prev.gameProfile,
                ...(patch.tokens !== undefined ? { tokens: patch.tokens } : {}),
                ...(patch.arcadeXp !== undefined ? { arcadeXp: patch.arcadeXp } : {}),
                ...(patch.rankTier ? { rankTier: patch.rankTier as typeof prev.gameProfile.rankTier } : {}),
              };
              sdk.onProfileUpdated?.(nextProfile);
              return { ...prev, gameProfile: nextProfile };
            });
          }}
          onRematchSameRules={() => {
            if (rematchBusy) return;
            setRematchBusy(true);
            setRematchDeclinedBy(null);
            if (sdk.onRematchSameRules) sdk.onRematchSameRules();
            else sdk.onExit();
            window.setTimeout(() => setRematchBusy(false), 2500);
          }}
          onDeclineRematch={
            !isSolo && rematchOffer?.roomCode
              ? async () => {
                  setRematchBusy(true);
                  try {
                    await declineRematchOffer({
                      oldRoomCode: sdk.room.roomCode,
                      roomCode: rematchOffer.roomCode,
                    });
                    setRematchOffer(null);
                  } finally {
                    setRematchBusy(false);
                  }
                }
              : undefined
          }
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
            ladderMode={matchConfig.ladderMode || 'standard'}
            scoreboard={scoreboard}
            phase={phase}
            topic={topic}
            challenge={activeChallenge}
            questionToAnswer={questionForAnswerer}
            questionAudioBytes={questionAudioBytes}
            questionAudioStatus={questionAudioStatus}
            onRetryQuestionAudio={() => setTtsRetryNonce((n) => n + 1)}
            onAudioPlaybackChange={(playing) => setListeningClipActive(playing)}
            questionIsTopicBackup={activeQuestionSource === 'backup'}
            askerLabel={isSolo ? 'Your Question' : askerParticipant?.displayName || 'Friend'}
            askerUserId={askerParticipant?.userId || sdk.currentUser.telegramId}
            askerAvatarUrl={askerParticipant?.avatarUrl}
            timeLeftSec={timeLeftSec}
            writeTotalSec={writeTotalSec}
            speakTotalSec={speakTotalSec}
            answerText={answerText}
            pasteWarning={pasteWarning}
            isRecording={isRecording}
            isStartingMic={isStartingMic}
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
            verdictReadyCount={
              !isSolo && serverMatchState?.phase === 'ANSWERER_RESULT'
                ? (serverMatchState.readyUserIds || []).length
                : 0
            }
            verdictIAmReady={
              !isSolo &&
              serverMatchState?.phase === 'ANSWERER_RESULT' &&
              (serverMatchState.readyUserIds || []).includes(sdk.currentUser.telegramId)
            }
            shareBreakdown={Boolean(serverMatchState?.answererTurn?.shareBreakdown)}
            privacyBusy={privacyBusy}
            onToggleSharePrivacy={
              !isSolo ? (nextShared) => handleToggleTurnPrivacy('answerer', nextShared) : undefined
            }
            onShadowActiveChange={handleShadowActiveChange}
            shadowRecovery={{
              enabled: true,
              cloneLocalMicTrack: isSolo ? undefined : cloneLocalMicTrack,
              prepareMic: isSolo ? undefined : suspendLocalMicForCapture,
              releaseMic: isSolo ? undefined : resumeLocalMicAfterCapture,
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
            onSkipSpeakTextOnly={handleSkipSpeakTextOnly}
            onCompleteTurn={handleAfterAnswererVerdict}
          />
        );
      }

      return (
        <WatcherStageView
          round={round}
          totalRounds={effectiveTotalRounds}
          ladderMode={matchConfig.ladderMode || 'standard'}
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
          sharedByOwner={Boolean(
            phase === 'ANSWERER_VERDICT'
              ? serverMatchState?.answererTurn?.sharedByOwner
              : serverMatchState?.askerTurn?.sharedByOwner
          )}
          ownerWrittenText={
            phase === 'ANSWERER_VERDICT'
              ? serverMatchState?.answererTurn?.sharedByOwner
                ? serverMatchState.answererTurn.writtenText || ''
                : ''
              : serverMatchState?.askerTurn?.sharedByOwner
              ? serverMatchState.askerTurn.writtenText || ''
              : ''
          }
          continueLabel="Continue"
          transitionCountdownSec={verdictCountdownSec}
          verdictReadyCount={
            !isSolo && serverMatchState?.phase === 'ANSWERER_RESULT'
              ? (serverMatchState.readyUserIds || []).length
              : 0
          }
          verdictIAmReady={
            !isSolo &&
            serverMatchState?.phase === 'ANSWERER_RESULT' &&
            (serverMatchState.readyUserIds || []).includes(sdk.currentUser.telegramId)
          }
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
          ladderMode={matchConfig.ladderMode || 'standard'}
          scoreboard={scoreboard}
          phase={phase}
          topic={topic}
          challenge={activeChallenge}
          timeLeftSec={timeLeftSec}
          writeTotalSec={writeTotalSec}
          speakTotalSec={speakTotalSec}
          questionText={
            phase === 'ASKER_VERDICT' && askerOriginalText ? askerOriginalText : questionText
          }
          pasteWarning={pasteWarning}
          isRecording={isRecording}
          isStartingMic={isStartingMic}
          silenceAlert={silenceAlert}
          recordElapsedSec={recordElapsedSec}
          getLiveLevel={getLocalLiveLevel}
          micError={micError}
          auditResult={askerAudit}
          auditError={auditError}
          auditErrorCode={auditErrorCode}
          onRetryAudit={retryPendingAudit}
          opponentName={opponent?.displayName || null}
          completeLabel={
            isSolo
              ? 'Answer Your Question'
              : `Pass to ${answererParticipant?.displayName || opponent?.displayName || 'Opponent'}`
          }
          transitionCountdownSec={verdictCountdownSec}
          verdictReadyCount={
            !isSolo && serverMatchState?.phase === 'ASKER_RESULT'
              ? (serverMatchState.readyUserIds || []).length
              : 0
          }
          verdictIAmReady={
            !isSolo &&
            serverMatchState?.phase === 'ASKER_RESULT' &&
            (serverMatchState.readyUserIds || []).includes(sdk.currentUser.telegramId)
          }
          shareBreakdown={Boolean(serverMatchState?.askerTurn?.shareBreakdown)}
          privacyBusy={privacyBusy}
          onToggleSharePrivacy={
            !isSolo ? (nextShared) => handleToggleTurnPrivacy('asker', nextShared) : undefined
          }
          onShadowActiveChange={handleShadowActiveChange}
          shadowRecovery={{
            enabled: true,
            cloneLocalMicTrack: isSolo ? undefined : cloneLocalMicTrack,
            prepareMic: isSolo ? undefined : suspendLocalMicForCapture,
            releaseMic: isSolo ? undefined : resumeLocalMicAfterCapture,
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
          onSkipSpeakTextOnly={handleSkipSpeakTextOnly}
          onCompleteTurn={startAnswererTurn}
        />
      );
    }

    return (
      <WatcherStageView
        round={round}
        totalRounds={effectiveTotalRounds}
        ladderMode={matchConfig.ladderMode || 'standard'}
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
        sharedByOwner={Boolean(serverMatchState?.askerTurn?.sharedByOwner)}
        ownerWrittenText={
          serverMatchState?.askerTurn?.sharedByOwner
            ? serverMatchState.askerTurn.writtenText || ''
            : ''
        }
        transitionCountdownSec={verdictCountdownSec}
        verdictReadyCount={
          !isSolo && serverMatchState?.phase === 'ASKER_RESULT'
            ? (serverMatchState.readyUserIds || []).length
            : 0
        }
        verdictIAmReady={
          !isSolo &&
          serverMatchState?.phase === 'ASKER_RESULT' &&
          (serverMatchState.readyUserIds || []).includes(sdk.currentUser.telegramId)
        }
        onAcknowledgeContinue={startAnswererTurn}
      />
    );
  };

  const isMatchPaused = Boolean(!isSolo && serverMatchState?.paused);
  const canResumeNow = sdk.room.participants.length >= 2;

  return (
    <LazyMotion features={domAnimation}>
      <MotionConfig reducedMotion="user">
        {isMatchPaused ? (
          <div className="flex-1 flex items-center justify-center py-8 px-2">
            <div className="w-full max-w-[340px] rounded-[28px] bg-white border border-[#E2E8F0] shadow-[0_18px_46px_rgba(15,23,42,0.10)] p-5 text-center space-y-3.5">
              <div className="mx-auto w-11 h-11 rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] flex items-center justify-center text-[#B45309] font-black text-sm">
                II
              </div>
              <div className="space-y-1">
                <h2 className="text-[16px] font-black text-[#0F172A] tracking-tight">
                  Match Paused
                </h2>
                <p className="text-[12px] font-medium text-[#64748B] leading-relaxed">
                  {serverMatchState?.pausedByName || 'Your opponent'} left the room. The round timer is frozen until they return.
                </p>
              </div>
              {canResumeNow ? (
                <button
                  type="button"
                  onClick={() => {
                    sendMatchAction({
                      roomCode: sdk.room.roomCode,
                      action: 'resume_match',
                    })
                      .then((res) => {
                        if (res.ok && res.matchState) applyServerMatchState(res.matchState, { force: true });
                      })
                      .catch(() => {});
                  }}
                  className="tactile-25d tactile-25d-interactive w-full h-11 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-[13px] font-black"
                  style={{ ['--lip-color' as string]: '#0284C7' }}
                >
                  Resume Match
                </button>
              ) : (
                <p className="text-[11px] font-bold text-[#94A3B8] pt-0.5">
                  Waiting for opponent to rejoin — or tap × to close the room.
                </p>
              )}
            </div>
          </div>
        ) : (
          <AnimatePresence mode="wait">{renderContent()}</AnimatePresence>
        )}
      </MotionConfig>
    </LazyMotion>
  );
}
