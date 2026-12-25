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
import { settleGameMatch } from '../../core/roomClient';
import { useVoiceSession } from '../../voice/VoiceSessionProvider';
import { AnswererStageView } from './AnswererStageView';
import { AskerStageView } from './AskerStageView';
import { MatchFinishView } from './MatchFinishView';
import { ROUND_INTRO_MS, RoundIntroView } from './RoundIntroView';
import { WatcherStageView } from './WatcherStageView';
import { auditTurn, type TaskSpec } from './auditContract';
import { tokenizeWords } from './grammarAudit';
import { useVoxLiveSync } from './liveSyncBridge';
import {
  getPaceDurations,
  normalizeVoxMatchConfig,
  resolveRoundAskerUserId,
} from './matchConfig';
import { getTopicById, pickRoundTopic } from './topicDeck';
import { startVoxVoiceCapture, type VoiceCaptureController } from './voiceCapture';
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

  const [round, setRound] = useState<number>(1);
  const [phase, setPhase] = useState<VoxPhase>('COIN_FLIP');
  const [topic, setTopic] = useState<TopicCard>(() => pickRoundTopic(sdk.room.seed, 0));
  const [phaseEndsAt, setPhaseEndsAt] = useState<number>(() => Date.now() + ROUND_INTRO_MS);
  const [timeLeftSec, setTimeLeftSec] = useState<number>(writeTotalSec);

  const [questionText, setQuestionText] = useState('');
  const [answerText, setAnswerText] = useState('');
  const [isLocked, setIsLocked] = useState(false);
  const [pasteWarning, setPasteWarning] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordElapsedSec, setRecordElapsedSec] = useState(0);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [micError, setMicError] = useState<string | null>(null);

  const [askerAudit, setAskerAudit] = useState<AskerAuditResult | null>(null);
  const [answerAudit, setAnswerAudit] = useState<AnswerAuditResult | null>(null);
  const [roundScores, setRoundScores] = useState<VoxRoundScore[]>([]);
  const [settlement, setSettlement] = useState<MatchSettlementResult | null>(null);
  const [settling, setSettling] = useState(false);

  const getAskerForRound = useCallback(
    (rNum: number) =>
      isSolo
        ? sdk.currentUser.telegramId
        : resolveRoundAskerUserId(sdk.room.seed, rNum, participantIds, matchConfig.roleMode),
    [isSolo, sdk.currentUser.telegramId, sdk.room.seed, participantIds, matchConfig.roleMode]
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
        questionText: questionTextRef.current,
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
        if (packet.round !== round) {
          setRound(packet.round);
          setQuestionText(packet.questionText || '');
          setAnswerText(packet.answerText || '');
          setAskerAudit(null);
          setAnswerAudit(null);
          setLiveTranscript('');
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
        if (
          packet.phase === 'ASKER_SPEAK' ||
          packet.phase === 'ASKER_AUDIT' ||
          packet.phase === 'ANSWERER_SPEAK' ||
          packet.phase === 'ANSWERER_AUDIT'
        ) {
          setIsLocked(true);
        } else if (packet.phase === 'ANSWERER_WRITE' || packet.phase === 'ASKER_WRITE') {
          setIsLocked(false);
          setLiveTranscript('');
          setRecordElapsedSec(0);
        }
      } else if (packet.t === 'vox_typing') {
        if (packet.role === 'answerer') setAnswerText(packet.text);
        else setQuestionText(packet.text);
        setIsLocked(packet.locked);
      } else if (packet.t === 'vox_speak') {
        setIsRecording(packet.recording);
        remoteLevelRef.current = packet.recording ? packet.liveLevel : 0;
        setLiveTranscript(packet.previewTranscript);
        setRecordElapsedSec(packet.elapsedSec);
      } else if (packet.t === 'vox_verdict') {
        remoteLevelRef.current = 0;
        setIsRecording(false);
        setQuestionText(packet.questionText);
        setAskerAudit(packet.verdict);
        setPhase('ASKER_VERDICT');
      } else if (packet.t === 'vox_answer_verdict') {
        remoteLevelRef.current = 0;
        setIsRecording(false);
        setAnswerText(packet.answerText);
        setAnswerAudit(packet.verdict);
        recordRoundSnapshot(packet.verdict, packet.answerText);
        setPhase('ANSWERER_VERDICT');
      }
    },
    [round, recordRoundSnapshot]
  );

  const { sendPacket, sendTypingThrottled } = useVoxLiveSync(handleIncomingPacket);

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
      }
    ) => {
      const rNum = opts?.nextRound ?? round;
      const tCard = opts?.nextTopic ?? topic;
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
          askerUserId: getAskerForRound(rNum),
          questionText: opts?.q,
          answerText: opts?.a,
          roundStartedAt: opts?.roundStartedAt,
          phaseEndsAt: nextEndsAt,
          ts: Date.now(),
        });
      }
    },
    [round, topic, isSolo, sendPacket, getAskerForRound]
  );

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
    (finalTranscript: string, metrics: AcousticMetricsInput) => {
      totalActiveMsRef.current += Math.round(Math.max(0, metrics.durationSec) * 1000);
      const res = auditTurn({
        contractVersion: '1.0',
        lang: 'en',
        role: 'asker',
        topic,
        taskSpec: activeTaskSpecRef.current,
        writtenText: questionTextRef.current,
        spokenText: finalTranscript,
        acoustics: metrics,
        writeRemainingSec: writeRemainingOnLockRef.current,
        writeTotalSec,
      });
      const verdict = res.rawAskerAudit!;
      setAskerAudit(verdict);
      setPhase('ASKER_VERDICT');
      if (!isSolo) {
        sendPacket({
          t: 'vox_verdict',
          round,
          questionText: questionTextRef.current,
          verdict,
          ts: Date.now(),
        });
      }
      sdk.audio.playTone(verdict.overallScore >= 70 ? 660 : 390, 110);
    },
    [topic, writeTotalSec, isSolo, sendPacket, round, sdk.audio]
  );

  const runAnswererAudit = useCallback(
    (finalTranscript: string, metrics: AcousticMetricsInput) => {
      totalActiveMsRef.current += Math.round(Math.max(0, metrics.durationSec) * 1000);
      const res = auditTurn({
        contractVersion: '1.0',
        lang: 'en',
        role: 'answerer',
        topic,
        taskSpec: activeTaskSpecRef.current,
        questionContext: questionForAnswerer,
        writtenText: answerTextRef.current,
        spokenText: finalTranscript,
        acoustics: metrics,
        writeRemainingSec: writeRemainingOnLockRef.current,
        writeTotalSec,
      });
      const verdict = res.rawAnswerAudit!;
      setAnswerAudit(verdict);
      recordRoundSnapshot(verdict, answerTextRef.current);
      setPhase('ANSWERER_VERDICT');
      if (!isSolo) {
        sendPacket({
          t: 'vox_answer_verdict',
          round,
          answerText: answerTextRef.current,
          verdict,
          ts: Date.now(),
        });
      }
      sdk.audio.playTone(verdict.overallScore >= 70 ? 680 : 400, 110);
    },
    [topic, questionForAnswerer, writeTotalSec, isSolo, sendPacket, round, recordRoundSnapshot, sdk.audio]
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
    setLiveTranscript('');
    setRecordElapsedSec(0);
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
      if (role === 'asker') runAskerAudit(liveTranscript, EMPTY_ACOUSTIC);
      else runAnswererAudit(liveTranscript, EMPTY_ACOUSTIC);
      return;
    }
    captureRef.current = null;
    setIsRecording(false);
    setListeningClipActive(false);
    broadcastPhase(
      role === 'asker' ? 'ASKER_AUDIT' : 'ANSWERER_AUDIT',
      Date.now() + 1500,
      { q: questionTextRef.current, a: answerTextRef.current }
    );
    const captured = await ctrl.stop();
    if (!isSolo) {
      sendPacket({
        t: 'vox_speak',
        round,
        role,
        recording: false,
        previewTranscript: captured.transcript,
        liveLevel: 0,
        elapsedSec: captured.metrics.durationSec,
        ts: Date.now(),
      });
    }
    if (role === 'asker') runAskerAudit(captured.transcript, captured.metrics);
    else runAnswererAudit(captured.transcript, captured.metrics);
  }, [
    phase,
    runAskerAudit,
    runAnswererAudit,
    liveTranscript,
    setListeningClipActive,
    broadcastPhase,
    isSolo,
    sendPacket,
    round,
  ]);

  // Deterministic phase countdown loop
  useEffect(() => {
    const timer = window.setInterval(() => {
      const remainingMs = phaseEndsAt - Date.now();
      const remainingSec = Math.max(0, remainingMs / 1000);
      if (
        phase === 'ASKER_WRITE' ||
        phase === 'ASKER_SPEAK' ||
        phase === 'ANSWERER_WRITE' ||
        phase === 'ANSWERER_SPEAK'
      ) {
        setTimeLeftSec(remainingSec);
      }

      if (remainingMs > 0) return;

      if ((phase === 'COIN_FLIP' || phase === 'ROLE_SWAP' || phase === 'TOPIC_REVEAL') && isMyAskerTurn) {
        writeStartedAtRef.current = Date.now();
        lastInputLenRef.current = 0;
        setTimeLeftSec(writeTotalSec);
        broadcastPhase('ASKER_WRITE', Date.now() + writeTotalSec * 1000);
        sdk.audio.playTone(520, 90);
      } else if ((phase === 'ASKER_WRITE' || phase === 'ANSWERER_WRITE') && isActiveActor) {
        lockActiveWrite();
      } else if ((phase === 'ASKER_SPEAK' || phase === 'ANSWERER_SPEAK') && isActiveActor) {
        stopAndScoreRecording();
      }
    }, 150);

    return () => window.clearInterval(timer);
  }, [
    phase,
    phaseEndsAt,
    writeTotalSec,
    isMyAskerTurn,
    isActiveActor,
    broadcastPhase,
    lockActiveWrite,
    stopAndScoreRecording,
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
    setLiveTranscript('');
    setRecordElapsedSec(0);
    try {
      const ctrl = await startVoxVoiceCapture({
        cloneLocalMicTrack,
        maxDurationSec: speakTotalSec,
        onTick: (snap) => {
          setRecordElapsedSec(snap.elapsedSec);
          setLiveTranscript(snap.liveTranscript);
          if (!isSolo) {
            sendPacket({
              t: 'vox_speak',
              round,
              role,
              recording: true,
              previewTranscript: snap.liveTranscript,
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

  const startAnswererTurn = useCallback(() => {
    writeStartedAtRef.current = Date.now();
    lastInputLenRef.current = 0;
    setAnswerText('');
    setAnswerAudit(null);
    setIsLocked(false);
    setLiveTranscript('');
    setRecordElapsedSec(0);
    setMicError(null);
    setTimeLeftSec(writeTotalSec);
    broadcastPhase('ANSWERER_WRITE', Date.now() + writeTotalSec * 1000, {
      q: questionForAnswerer,
      a: '',
    });
    sdk.audio.playTone(580, 90);
  }, [writeTotalSec, broadcastPhase, questionForAnswerer, sdk.audio]);

  const handleAfterAnswererVerdict = useCallback(() => {
    if (isSolo || round >= effectiveTotalRounds) {
      broadcastPhase('MATCH_SUMMARY', 0);
      return;
    }
    const nextRoundNum = round + 1;
    const nextTopic = pickRoundTopic(sdk.room.seed, nextRoundNum - 1);
    setQuestionText('');
    setAnswerText('');
    setAskerAudit(null);
    setAnswerAudit(null);
    setIsLocked(false);
    setLiveTranscript('');
    setRecordElapsedSec(0);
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
          if (rs.askerScore > rs.answererScore) myRoundsWon += 1;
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
          if (rs.askerScore > rs.answererScore) oppRoundsWon += 1;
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
          if (rs.answererScore > rs.askerScore) myRoundsWon += 1;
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
          if (rs.answererScore > rs.askerScore) oppRoundsWon += 1;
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
      if (isMyAnswererTurn) {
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
            recordElapsedSec={recordElapsedSec}
            getLiveLevel={getLocalLiveLevel}
            liveTranscript={liveTranscript}
            micError={micError}
            auditResult={answerAudit}
            watcherName={isSolo ? null : askerParticipant?.displayName || null}
            completeLabel={nextStepLabel}
            onChangeAnswer={(next) => handleTextChange('answerer', next)}
            onPasteBlocked={() => flashPasteWarning('Pasting is disabled — type your own answer.')}
            onLockAnswer={lockActiveWrite}
            onToggleRecord={handleToggleRecord}
            onCompleteTurn={handleAfterAnswererVerdict}
          />
        );
      }

      return (
        <WatcherStageView
          round={round}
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
          actorTranscriptPreview={liveTranscript}
          askerVerdict={askerAudit}
          answerVerdict={answerAudit}
          continueLabel={nextStepLabel}
          onAcknowledgeContinue={handleAfterAnswererVerdict}
        />
      );
    }

    if (isMyAskerTurn) {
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
          recordElapsedSec={recordElapsedSec}
          getLiveLevel={getLocalLiveLevel}
          liveTranscript={liveTranscript}
          micError={micError}
          auditResult={askerAudit}
          opponentName={opponent?.displayName || null}
          completeLabel={isSolo ? 'Answer Your Question' : 'Pass to Answerer'}
          onChangeQuestion={(next) => handleTextChange('asker', next)}
          onPasteBlocked={() => flashPasteWarning('Pasting is disabled — type your own question.')}
          onLockQuestion={lockActiveWrite}
          onToggleRecord={handleToggleRecord}
          onCompleteTurn={startAnswererTurn}
        />
      );
    }

    return (
      <WatcherStageView
        round={round}
        phase={phase}
        topic={topic}
        actorName={askerParticipant?.displayName || opponent?.displayName || 'Opponent'}
        actorRole="asker"
        timeLeftSec={timeLeftSec}
        liveText={questionText}
        isLocked={isLocked}
        actorRecording={isRecording}
        getActorLiveLevel={getRemoteLiveLevel}
        actorTranscriptPreview={liveTranscript}
        askerVerdict={askerAudit}
        answerVerdict={answerAudit}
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
