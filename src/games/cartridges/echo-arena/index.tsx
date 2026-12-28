// EchoArena Cartridge — 100% Audio-Only 2–4 Player Pronunciation & Shadowing Arena
// Hardened after real 2-player video audit:
//  - NEVER silently falls back to Solo when participants >= 2
//  - Decouples local maxRecordSec (4-9s) from EchoRoomDO phaseSpeakMs (11-16s)
//  - 1x auto-play in LISTEN; user controls Listen Again (2/2) / 1x Replay (-5 pts) / Tap to Speak
//  - Safe VAD auto-stop: 1.8s silence after >=1.0s voiced + sawAnySampleDelta guard
//  - Live RMS waveform bars via DOM refs (zero 60fps setState churn)
//  - Sends active speechSpanSec to shadow-arena for accurate Rhythm scoring
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createVoxRecorderEngine, type VoxRecorderEngine } from '../vox-duel/voxRecorderEngine';
import { resolveEffectiveBundleAssets } from '../../core/cardThemes';
import { settleEchoMatch } from '../../core/roomClient';
import { fetchMatchCoachSummary } from '../../../services/ticketClient';
import {
  canPlayEchoMime,
  clearEchoAudioCache,
  fetchEchoClipBlob,
  hasPreloadedEchoClip,
  playEchoClip,
  playLocalAudioBlob,
  prefetchEchoClipSilent,
  stopAllEchoAudio,
  unlockEchoAudioWithChime,
  waitHardAudioReset,
} from './audioPlayer';
import {
  ECHO_CLIP_BANK,
  getEchoClipById,
  normalizeEchoMatchConfig,
  pickRoundClips,
} from './clipBank';
import {
  connectEchoRoomSocket,
  fetchEchoWinnerClipBlob,
  uploadEchoCandidateClip,
  type EchoRoomClient,
  type EchoServerState,
} from './echoSocket';
import { EchoFinishView } from './EchoFinishView';
import { EchoStageView } from './EchoStageView';
import { PlayerStrip } from './PlayerStrip';
import { auditEchoAttempt, buildMissedResult } from './scoring';
import {
  ECHO_PHASE_DURATIONS_MS,
  type EchoAlignedWord,
  type EchoBand,
  type EchoClip,
  type EchoDifficulty,
  type EchoErrorCategory,
  type EchoPhase,
  type EchoPlayerState,
  type EchoRoundPlayerResult,
  type EchoSettlementOutcome,
  type EchoSettlementTicket,
} from './types';
import type { GameCartridgeProps } from '../../core/types';

/** Comfortable local recording ceiling: Normal 8..12s (scales with clip), Pro 6..10s. */
function computeMaxRecordSec(clip: EchoClip, difficulty: EchoDifficulty): number {
  if (difficulty === 'pro') {
    return Math.max(6, Math.min(10, Math.ceil(clip.refDurationSec * 1.6 + 2.5)));
  }
  return Math.max(8, Math.min(12, Math.ceil(clip.refDurationSec * 2.0 + 4)));
}

function getFocusCountdownMs(difficulty: EchoDifficulty): number {
  return difficulty === 'pro'
    ? ECHO_PHASE_DURATIONS_MS.FOCUS_PRO
    : ECHO_PHASE_DURATIONS_MS.FOCUS_NORMAL;
}

const RMS_BAR_WEIGHTS = [0.45, 0.72, 0.92, 0.65, 1.0, 0.82, 0.96, 0.68, 0.88, 0.56, 0.78, 0.5];

export default function EchoArenaCartridge({ sdk }: GameCartridgeProps) {
  const matchConfig = useMemo(() => normalizeEchoMatchConfig(sdk.room.config), [sdk.room.config]);
  const initialRoundClips = useMemo(
    () => pickRoundClips(sdk.room.seed, matchConfig.totalRounds, matchConfig.accentFilter),
    [sdk.room.seed, matchConfig.totalRounds, matchConfig.accentFilter]
  );

  // NEVER gate multiplayer on env vars — explicit soloPractice=false + 2+ participants ALWAYS runs on EchoRoomDO!
  const isMultiplayer =
    sdk.room.config?.soloPractice !== true && sdk.room.participants.length >= 2;
  const expectedPlayerIds = useMemo(
    () => sdk.room.participants.map((p) => p.userId).filter(Boolean),
    [sdk.room.participants]
  );

  const participantSkinsMap = useMemo(() => {
    const map = new Map<
      string,
      Pick<
        EchoPlayerState,
        'avatarUrl' | 'decorationUrl' | 'nameplateUrl' | 'profileCardTheme' | 'cardSlots'
      >
    >();
    for (const p of sdk.room.participants) {
      if (!p.userId) continue;
      const assets = resolveEffectiveBundleAssets(p.profileCardTheme, p.cardSlots);
      map.set(p.userId, {
        avatarUrl: p.avatarUrl || p.photoUrl,
        decorationUrl: assets?.avatarDeco,
        nameplateUrl: assets?.nameplate,
        profileCardTheme: p.profileCardTheme,
        cardSlots: p.cardSlots,
      });
    }
    return map;
  }, [sdk.room.participants]);

  const participantSkinsRef = useRef(participantSkinsMap);
  participantSkinsRef.current = participantSkinsMap;

  const mergePlayersWithSkins = useCallback((list: EchoPlayerState[]): EchoPlayerState[] => {
    const map = participantSkinsRef.current;
    return list.map((p) => {
      const skin = map.get(p.userId);
      if (!skin) return p;
      return {
        ...p,
        avatarUrl: p.avatarUrl || skin.avatarUrl,
        decorationUrl: skin.decorationUrl || p.decorationUrl,
        nameplateUrl: skin.nameplateUrl || p.nameplateUrl,
        profileCardTheme: skin.profileCardTheme || p.profileCardTheme,
        cardSlots: skin.cardSlots || p.cardSlots,
      };
    });
  }, []);

  const buildInitialPlayers = useCallback((): EchoPlayerState[] => {
    const list: EchoPlayerState[] = sdk.room.participants.map((p) => {
      const assets = resolveEffectiveBundleAssets(p.profileCardTheme, p.cardSlots);
      return {
        userId: p.userId,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl || p.photoUrl,
        decorationUrl: assets?.avatarDeco,
        nameplateUrl: assets?.nameplate,
        profileCardTheme: p.profileCardTheme,
        cardSlots: p.cardSlots,
        liveStatus: 'preloading',
        totalScore: 0,
        roundScores: [],
        lastRoundScore: null,
        connected: p.isOnline !== false,
      };
    });
    if (list.length === 0) {
      list.push({
        userId: sdk.currentUser.telegramId,
        displayName: sdk.currentUser.displayName,
        avatarUrl: sdk.currentUser.photoUrl,
        liveStatus: 'preloading',
        totalScore: 0,
        roundScores: [],
        lastRoundScore: null,
        connected: true,
      });
    }
    return list;
  }, [sdk.room.participants, sdk.currentUser]);

  const [phase, setPhase] = useState<EchoPhase>('PRELOAD');
  const [roundIndex, setRoundIndex] = useState(1);
  const [totalRounds, setTotalRounds] = useState<number>(matchConfig.totalRounds);
  const [difficulty, setDifficulty] = useState<EchoDifficulty>(matchConfig.difficulty);
  const [activeClipIds, setActiveClipIds] = useState<string[]>(() => initialRoundClips.map((c) => c.id));
  const [phaseEndsAt, setPhaseEndsAt] = useState(() => Date.now() + ECHO_PHASE_DURATIONS_MS.PRELOAD);
  const [secondsLeft, setSecondsLeft] = useState(3);
  const [players, setPlayers] = useState<EchoPlayerState[]>(buildInitialPlayers);
  useEffect(() => {
    setPlayers((prev) => mergePlayersWithSkins(prev));
  }, [participantSkinsMap, mergePlayersWithSkins]);
  const [roundResults, setRoundResults] = useState<EchoRoundPlayerResult[]>([]);
  const [referenceText, setReferenceText] = useState<string | null>(null);
  const [missedWordsLog, setMissedWordsLog] = useState<string[]>([]);
  const [gradedCount, setGradedCount] = useState(0);
  const [totalActiveCount, setTotalActiveCount] = useState(Math.max(1, sdk.room.participants.length));
  const [preloadAckIds, setPreloadAckIds] = useState<string[]>([]);
  const [localClipReady, setLocalClipReady] = useState(false);
  const [mySubmittedCurrentRound, setMySubmittedCurrentRound] = useState(false);
  const [podiumReadyIds, setPodiumReadyIds] = useState<string[]>([]);
  const [socketConnected, setSocketConnected] = useState(!isMultiplayer);
  const [hasEverConnected, setHasEverConnected] = useState(!isMultiplayer);
  const [connectGraceExpired, setConnectGraceExpired] = useState(false);
  const [socketErrorCode, setSocketErrorCode] = useState<string | null>(null);
  const [waitingForPlayers, setWaitingForPlayers] = useState<{
    connected: number;
    expected: number;
  } | null>(null);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [matchId, setMatchId] = useState<string>(() => `${sdk.room.roomCode}-${Date.now().toString(36)}`);
  const [settlementTicket, setSettlementTicket] = useState<EchoSettlementTicket | null>(null);
  const [settlementOutcome, setSettlementOutcome] = useState<EchoSettlementOutcome | null>(null);
  const [settling, setSettling] = useState(false);
  const [coachWrapUp, setCoachWrapUp] = useState<{ summary: string; drillTip: string } | null>(null);
  const [myAxesSums, setMyAxesSums] = useState({ words: 0, stress: 0, rhythm: 0, gradedRounds: 0 });

  const [listenProgressPct, setListenProgressPct] = useState(0);
  const [focusCountdownSec, setFocusCountdownSec] = useState(0);
  const [focusCountdownTotalSec, setFocusCountdownTotalSec] = useState(5);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [isGuardGap, setIsGuardGap] = useState(false);
  const [isReplaying, setIsReplaying] = useState(false);
  const [freeListenUsed, setFreeListenUsed] = useState(false);
  const [replayUsed, setReplayUsed] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isStartingMic, setIsStartingMic] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [recordingElapsedSec, setRecordingElapsedSec] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const [topClipAvailable, setTopClipAvailable] = useState(false);
  const [topClipMime, setTopClipMime] = useState<string | undefined>(undefined);
  const [winnerClipUserId, setWinnerClipUserId] = useState<string | undefined>(undefined);
  const [winnerClipToken, setWinnerClipToken] = useState<string | undefined>(undefined);
  const [playingNative, setPlayingNative] = useState(false);
  const [playingMyVoice, setPlayingMyVoice] = useState(false);
  const [playingTopClip, setPlayingTopClip] = useState(false);
  const [myVoiceAvailable, setMyVoiceAvailable] = useState(false);
  const [myLastAudit, setMyLastAudit] = useState<{
    heardText?: string;
    detectedLang?: string;
    asrEngine?: 'whisper' | 'gemini-blind' | 'local-gate';
    rejectReason?: 'no_speech' | 'non_english' | 'off_topic';
    phonemeNote?: string;
    band?: EchoBand;
    bandLabel?: string;
    alignment?: EchoAlignedWord[];
    topErrorCategory?: EchoErrorCategory | null;
    coachSummary?: string;
  } | null>(null);

  const serverOffsetRef = useRef(0);
  const socketRef = useRef<EchoRoomClient | null>(null);
  const recorderRef = useRef<VoxRecorderEngine | null>(null);
  const rmsBarRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const guardTimerRef = useRef<number | null>(null);
  const soloTimerRef = useRef<number | null>(null);
  const focusTimerRef = useRef<number | null>(null);
  const focusIntervalRef = useRef<number | null>(null);
  const listenAudioStartsAtRef = useRef<number>(0);
  const replayStopRef = useRef<(() => void) | null>(null);
  const myVoiceBlobRef = useRef<Blob | null>(null);
  const winnerClipBlobRef = useRef<Blob | null>(null);
  const startedRoundRef = useRef<string>('');
  const submittedRoundRef = useRef<number>(0);
  const replayUsedRef = useRef<boolean>(false);
  const freeListenUsedRef = useRef<boolean>(false);
  const roundIndexRef = useRef(1);
  const phaseRef = useRef<EchoPhase>('PRELOAD');
  const difficultyRef = useRef<EchoDifficulty>(matchConfig.difficulty);
  const completedSettledRef = useRef(false);
  const topClipMimeRef = useRef<string | undefined>(undefined);

  // Safe VAD auto-stop state (1.8s silence after >=1.0s voiced + sawAnySampleDelta guard)
  const vadPrevLevelRef = useRef(0);
  const vadSawDeltaRef = useRef(false);
  const vadVoicedMsRef = useRef(0);
  const vadLastLoudAtRef = useRef(0);
  const vadLastTickAtRef = useRef(0);
  const submitFnRef = useRef<() => void>(() => {});
  const sentStartRef = useRef(false);
  const enterPhaseEffectsRef = useRef<(nextPhase: EchoPhase, nextRound: number, clipOverride?: EchoClip) => void>(() => {});
  const startPayloadRef = useRef({
    hostUserId: sdk.room.hostUserId,
    isHost: sdk.currentUser.telegramId === sdk.room.hostUserId,
    displayName: sdk.currentUser.displayName,
    photoUrl: sdk.currentUser.photoUrl,
    clipIds: initialRoundClips.map((c) => c.id),
    totalRounds: matchConfig.totalRounds,
    difficulty: matchConfig.difficulty,
    expectedPlayerIds,
    auditPass: sdk.room.config?.auditPass,
  });
  startPayloadRef.current = {
    hostUserId: sdk.room.hostUserId,
    isHost: sdk.currentUser.telegramId === sdk.room.hostUserId,
    displayName: sdk.currentUser.displayName,
    photoUrl: sdk.currentUser.photoUrl,
    clipIds: initialRoundClips.map((c) => c.id),
    totalRounds: matchConfig.totalRounds,
    difficulty: matchConfig.difficulty,
    expectedPlayerIds,
    auditPass: sdk.room.config?.auditPass,
  };

  if (!recorderRef.current) {
    recorderRef.current = createVoxRecorderEngine();
  }

  const resolvedClips = useMemo(() => {
    const mapped = activeClipIds.map((id) => getEchoClipById(id)).filter((c): c is EchoClip => Boolean(c));
    return mapped.length > 0 ? mapped : initialRoundClips;
  }, [activeClipIds, initialRoundClips]);

  const currentClip: EchoClip =
    resolvedClips[Math.max(0, Math.min(resolvedClips.length - 1, roundIndex - 1))] || ECHO_CLIP_BANK[0];
  const nextClip: EchoClip | undefined = resolvedClips[roundIndex];
  const activeClipRef = useRef<EchoClip>(currentClip);
  activeClipRef.current = currentClip;
  roundIndexRef.current = roundIndex;
  phaseRef.current = phase;
  difficultyRef.current = difficulty;
  topClipMimeRef.current = topClipMime;

  const maxRecordSec = computeMaxRecordSec(currentClip, difficulty);
  const canPlayTopClip = canPlayEchoMime(topClipMime);
  const freeListenAgainAvailable = difficulty === 'normal' && roundIndex <= 2 && !freeListenUsed;
  const penaltyReplayAvailable = difficulty === 'normal' && roundIndex >= 3 && !replayUsed;

  const paintRmsBars = useCallback((level: number) => {
    const norm = Math.max(0, Math.min(1, level * 4.2));
    for (let i = 0; i < RMS_BAR_WEIGHTS.length; i += 1) {
      const el = rmsBarRefs.current[i];
      if (!el) continue;
      // Clamped inside h-14 (56px) RMS box with generous top/bottom padding (max 38px)
      const h = Math.round(6 + norm * 32 * RMS_BAR_WEIGHTS[i]);
      el.style.height = `${h}px`;
      el.style.opacity = norm > 0.05 ? String((0.55 + 0.45 * norm).toFixed(2)) : '0.4';
    }
  }, []);

  const clearPhaseTimers = useCallback(() => {
    if (guardTimerRef.current !== null) {
      window.clearTimeout(guardTimerRef.current);
      guardTimerRef.current = null;
    }
    if (soloTimerRef.current !== null) {
      window.clearTimeout(soloTimerRef.current);
      soloTimerRef.current = null;
    }
    if (focusTimerRef.current !== null) {
      window.clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }
    if (focusIntervalRef.current !== null) {
      window.clearInterval(focusIntervalRef.current);
      focusIntervalRef.current = null;
    }
  }, []);

  const stopAudioSafely = useCallback(() => {
    replayStopRef.current?.();
    replayStopRef.current = null;
    setPlayingNative(false);
    setPlayingMyVoice(false);
    setPlayingTopClip(false);
    stopAllEchoAudio();
  }, []);

  useEffect(() => {
    unlockEchoAudioWithChime();
    const cleanup = () => {
      clearPhaseTimers();
      stopAudioSafely();
      myVoiceBlobRef.current = null;
      clearEchoAudioCache();
      recorderRef.current?.cancel('unmount');
      socketRef.current?.close();
      socketRef.current = null;
    };
    sdk.registerCleanup(cleanup);
    return cleanup;
  }, [clearPhaseTimers, stopAudioSafely, sdk]);

  useEffect(() => {
    if (phase === 'FINISH' || (!isMultiplayer && (phase === 'PODIUM' || phase === 'SPEAK'))) {
      setSecondsLeft(0);
      return;
    }
    const tick = () => {
      const serverNow = Date.now() + serverOffsetRef.current;
      const rem = Math.max(0, (phaseEndsAt - serverNow) / 1000);
      setSecondsLeft(rem);
    };
    tick();
    const id = window.setInterval(tick, 120);
    return () => window.clearInterval(id);
  }, [phase, phaseEndsAt, isMultiplayer]);

  const submitCapturedAudio = useCallback(
    async (explicitResult?: ReturnType<typeof buildMissedResult>) => {
      const rIdx = roundIndexRef.current;
      if (submittedRoundRef.current === rIdx) return;
      submittedRoundRef.current = rIdx;
      clearPhaseTimers();
      stopAudioSafely();
      setIsGuardGap(false);
      setIsReplaying(false);
      setIsSubmitting(true);

      const clip = activeClipRef.current;
      const recorder = recorderRef.current;
      let captured = null;
      if (!explicitResult && recorder && (recorder.isRecording() || recorder.isStarting())) {
        captured = await recorder.stop();
        // Hard Audio Reset (400ms) after releasing MediaRecorder tracks on iOS
        await waitHardAudioReset(ECHO_PHASE_DURATIONS_MS.GUARD_GAP);
      }
      setIsRecording(false);
      setIsStartingMic(false);
      paintRmsBars(0);

      if (!isMultiplayer) {
        setPhase('AUDIT');
        setGradedCount(0);
        setTotalActiveCount(1);
        setPhaseEndsAt(Date.now() + ECHO_PHASE_DURATIONS_MS.AUDIT_MAX);
      } else {
        socketRef.current?.sendStatus('auditing');
        socketRef.current?.sendActivity('grading');
      }

      setPlayers((prev) =>
        prev.map((p) =>
          p.userId === sdk.currentUser.telegramId
            ? { ...p, liveStatus: 'auditing', activity: 'grading' }
            : p
        )
      );

      const result =
        explicitResult ||
        (await auditEchoAttempt({
          clip,
          audioBlob: captured?.audioBlob ?? null,
          audioMimeType: captured?.audioMimeType,
          durationSec: captured?.durationSec ?? 0,
          speechSpanSec: captured?.speechSpanSec ?? 0,
          voicedMs: captured?.voicedMs ?? 0,
          snrDb: captured?.snrDb,
          sawAnySampleDelta: captured?.sawAnySampleDelta,
          roomCode: sdk.room.roomCode,
          roundIndex: rIdx,
          replayUsed: replayUsedRef.current,
          auditPass: startPayloadRef.current.auditPass,
          isSolo: !isMultiplayer,
        }));

      if (captured?.audioBlob && captured.audioBlob.size >= 1024) {
        myVoiceBlobRef.current = captured.audioBlob;
        setMyVoiceAvailable(true);
      } else {
        myVoiceBlobRef.current = null;
        setMyVoiceAvailable(false);
      }
      setMyLastAudit({
        heardText: result.heardText ?? result.transcript,
        detectedLang: result.detectedLang,
        asrEngine: result.asrEngine,
        rejectReason: result.rejectReason,
        phonemeNote: result.phonemeNote,
        band: result.band,
        bandLabel: result.bandLabel,
        alignment: result.alignment,
        topErrorCategory: result.topErrorCategory,
        coachSummary: result.coachSummary,
      });

      if (result.referenceText) {
        setReferenceText(result.referenceText);
      }
      if (result.axesGraded === true && result.missedWords.length > 0) {
        setMissedWordsLog((prev) => [...prev, ...result.missedWords]);
      }
      if (result.axesGraded === true) {
        setMyAxesSums((prev) => ({
          words: prev.words + result.axes.wordAccuracy,
          stress: prev.stress + result.axes.stressIntonation,
          rhythm: prev.rhythm + result.axes.rhythmPace,
          gradedRounds: prev.gradedRounds + 1,
        }));
      }

      setIsSubmitting(false);

      const clipMime = captured?.audioMimeType || captured?.audioBlob?.type || 'audio/mp4';
      if (
        isMultiplayer &&
        captured?.audioBlob &&
        captured.audioBlob.size >= 1024 &&
        captured.audioBlob.size <= 180 * 1024 &&
        result.axesGraded !== false &&
        result.overall > 0
      ) {
        try {
          await uploadEchoCandidateClip({
            roomCode: sdk.room.roomCode,
            roundIndex: rIdx,
            userId: sdk.currentUser.telegramId,
            blob: captured.audioBlob,
            mimeType: clipMime,
            timeoutMs: 2500,
          });
        } catch {
          // Never delay or block echo_submit if binary clip upload fails on weak mobile networks
        }
      }

      if (isMultiplayer) {
        setMySubmittedCurrentRound(true);
        setPlayers((prev) =>
          prev.map((p) =>
            p.userId === sdk.currentUser.telegramId ? { ...p, activity: 'submitted' } : p
          )
        );
        socketRef.current?.sendActivity('submitted');
        socketRef.current?.submitRound({ roundIndex: rIdx, result, clipMime });
        return;
      }

      const isUngraded = result.axesGraded === false;
      const myEntry: EchoRoundPlayerResult = {
        userId: sdk.currentUser.telegramId,
        displayName: sdk.currentUser.displayName,
        avatarUrl: sdk.currentUser.photoUrl,
        status: result.engine === 'missed' || isUngraded ? 'missed' : 'done',
        score: isUngraded ? 0 : result.overall,
        axes: result.axes,
        axesGraded: result.axesGraded,
        missedWords: result.missedWords,
        wordTips: result.wordTips,
        phonemeNote: result.phonemeNote,
        transcript: result.transcript,
        heardText: result.heardText ?? result.transcript,
        detectedLang: result.detectedLang,
        asrEngine: result.asrEngine,
        rejectReason: result.rejectReason,
        band: result.band,
        bandLabel: result.bandLabel,
        alignment: result.alignment,
        topErrorCategory: result.topErrorCategory,
        coachSummary: result.coachSummary,
        replayUsed: replayUsedRef.current,
        rank: 1,
      };
      setRoundResults([myEntry]);
      setTopClipAvailable(false);
      setPlayers((prev) =>
        prev.map((p) =>
          p.userId === sdk.currentUser.telegramId
            ? {
                ...p,
                liveStatus: myEntry.status,
                activity: undefined,
                lastRoundScore: myEntry.score,
                totalScore: p.totalScore + myEntry.score,
                roundScores: [...p.roundScores, myEntry.score],
              }
            : p
        )
      );
      setPhase('PODIUM');
      setPhaseEndsAt(0);
    },
    [clearPhaseTimers, stopAudioSafely, paintRmsBars, isMultiplayer, sdk.currentUser, sdk.room.roomCode]
  );
  submitFnRef.current = () => {
    submitCapturedAudio();
  };

  // Manual Tap-to-Speak preserves real iOS WKWebView User Activation gesture for getUserMedia()
  const beginRecording = useCallback(async () => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.isRecording() || recorder.isStarting() || isSubmitting || isReplaying) return;
    stopAudioSafely();
    setMicError(null);
    setIsGuardGap(false);
    setIsStartingMic(true);

    const now = Date.now();
    vadPrevLevelRef.current = 0;
    vadSawDeltaRef.current = false;
    vadVoicedMsRef.current = 0;
    vadLastLoudAtRef.current = now;
    vadLastTickAtRef.current = now;

    const clip = activeClipRef.current;
    const recCapSec = computeMaxRecordSec(clip, difficultyRef.current);

    const started = await recorder.start({
      isSolo: true, // Zero WebRTC mesh
      preferMp4: true, // Prefer audio/mp4 across iOS & supported browsers
      maxDurationSec: recCapSec,
      hardMaxDurationSec: ECHO_PHASE_DURATIONS_MS.SPEAK_MAX / 1000,
      cloneLocalMicTrack: () => null,
      setListeningClipActive: () => {},
      suspendLocalMicForCapture: async () => {},
      resumeLocalMicAfterCapture: async () => {},
      onTick: (snap) => {
        const t = Date.now();
        const dt = Math.max(0, Math.min(250, t - vadLastTickAtRef.current));
        vadLastTickAtRef.current = t;
        paintRmsBars(snap.liveLevel);
        if (Math.abs(snap.liveLevel - vadPrevLevelRef.current) > 0.002) {
          vadSawDeltaRef.current = true;
        }
        vadPrevLevelRef.current = snap.liveLevel;
        if (snap.liveLevel >= 0.032) {
          vadVoicedMsRef.current += dt;
          vadLastLoudAtRef.current = t;
        }
        // Safe VAD auto-stop: ONLY when RMS samples actually flowed on iOS, >=1.0s voiced, and >=1.8s silence
        if (
          vadSawDeltaRef.current &&
          vadVoicedMsRef.current >= 1000 &&
          t - vadLastLoudAtRef.current >= 1800 &&
          submittedRoundRef.current !== roundIndexRef.current
        ) {
          submitFnRef.current();
        }
      },
      onStateChange: (snap) => {
        setIsStartingMic(snap.isStarting);
        setIsRecording(snap.isRecording);
        setRecordingElapsedSec(snap.elapsedSec);
        paintRmsBars(snap.liveLevel);
        if (snap.error) setMicError(snap.error);
        // Auto-submit cleanly once local maxRecordSec ceiling stops the recorder
        if (
          snap.phase === 'idle' &&
          !snap.error &&
          snap.elapsedSec >= recCapSec - 0.15 &&
          submittedRoundRef.current !== roundIndexRef.current
        ) {
          submitFnRef.current();
        }
      },
      onError: (msg) => {
        setIsStartingMic(false);
        setMicError(msg);
      },
    });

    setIsStartingMic(false);
    if (started) {
      if (isMultiplayer) {
        socketRef.current?.sendStatus('speaking');
        socketRef.current?.sendActivity('recording');
      }
      setPlayers((prev) =>
        prev.map((p) =>
          p.userId === sdk.currentUser.telegramId
            ? { ...p, liveStatus: 'speaking', activity: 'recording' }
            : p
        )
      );
    }
  }, [isMultiplayer, isSubmitting, isReplaying, paintRmsBars, stopAudioSafely]);

  const runListenOnce = useCallback(
    (clip: EchoClip, onComplete?: () => void) => {
      setAudioError(null);
      setAutoplayBlocked(false);
      setListenProgressPct(0);
      playEchoClip(clip, {
        r2BaseUrl: matchConfig.r2BaseUrl,
        onProgress: (pct) => setListenProgressPct(pct),
        onError: (err) => {
          if (err.code === 'AUTOPLAY_BLOCKED') {
            setAutoplayBlocked(true);
            setAudioError(null);
          } else {
            setAutoplayBlocked(false);
            setAudioError(err.message);
          }
        },
        onEnded: () => {
          setAutoplayBlocked(false);
          onComplete?.();
        },
      });
    },
    [matchConfig.r2BaseUrl]
  );

  const handleRetryAudio = useCallback(() => {
    const clip = activeClipRef.current;
    setAudioError(null);
    setAutoplayBlocked(false);
    if (phaseRef.current === 'LISTEN') {
      runListenOnce(clip, () => {
        if (!isMultiplayer && phaseRef.current === 'LISTEN') setPhase('SPEAK');
      });
    } else {
      fetchEchoClipBlob(clip, matchConfig.r2BaseUrl)
        .then(() => {
          setAudioError(null);
          if (isMultiplayer) socketRef.current?.sendPreloadAck();
          else setPhase('LISTEN');
        })
        .catch(() => setAudioError('Audio failed to load — Tap Retry'));
    }
  }, [isMultiplayer, matchConfig.r2BaseUrl, runListenOnce]);

  const playSecondaryClipInSpeak = useCallback(() => {
    if (phaseRef.current !== 'SPEAK' || isSubmitting || isReplaying) return;
    if (recorderRef.current?.isRecording() || recorderRef.current?.isStarting()) return;
    setIsReplaying(true);
    setMicError(null);
    if (isMultiplayer) {
      socketRef.current?.sendActivity('listening_again');
      setPlayers((prev) =>
        prev.map((p) =>
          p.userId === sdk.currentUser.telegramId ? { ...p, activity: 'listening_again' } : p
        )
      );
    }
    const clip = activeClipRef.current;
    playEchoClip(clip, {
      r2BaseUrl: matchConfig.r2BaseUrl,
      onError: () => {
        setIsReplaying(false);
        setAudioError('Audio failed to load — Tap Retry');
      },
      onEnded: () => {
        setIsReplaying(false);
        setIsGuardGap(true);
        guardTimerRef.current = window.setTimeout(() => {
          setIsGuardGap(false);
        }, ECHO_PHASE_DURATIONS_MS.REPLAY_GAP);
      },
    });
  }, [isSubmitting, isReplaying, matchConfig.r2BaseUrl]);

  // Free Listen Again (2/2) for Normal R1–R2 (no penalty, user taps Speak when ready)
  const handleListenAgainFree = useCallback(() => {
    if (freeListenUsedRef.current || difficultyRef.current !== 'normal' || roundIndexRef.current > 2) return;
    freeListenUsedRef.current = true;
    setFreeListenUsed(true);
    playSecondaryClipInSpeak();
  }, [playSecondaryClipInSpeak]);

  // 1x Replay (-5 pts) for Normal R3–R6 strictly before mic opens
  const handleTriggerPenaltyReplay = useCallback(() => {
    if (replayUsedRef.current || difficultyRef.current !== 'normal' || roundIndexRef.current < 3) return;
    replayUsedRef.current = true;
    setReplayUsed(true);
    playSecondaryClipInSpeak();
  }, [playSecondaryClipInSpeak]);

  const enterPhaseEffects = useCallback(
    (nextPhase: EchoPhase, nextRound: number, clipOverride?: EchoClip) => {
      const key = `${nextRound}:${nextPhase}`;
      if (startedRoundRef.current === key) return;
      startedRoundRef.current = key;
      const clip =
        clipOverride ||
        resolvedClips[Math.max(0, Math.min(resolvedClips.length - 1, nextRound - 1))] ||
        ECHO_CLIP_BANK[0];

      if (nextPhase === 'PRELOAD') {
        clearPhaseTimers();
        stopAudioSafely();
        recorderRef.current?.cancel('preload');
        setIsRecording(false);
        setIsStartingMic(false);
        setIsSubmitting(false);
        setIsReplaying(false);
        setFreeListenUsed(false);
        freeListenUsedRef.current = false;
        setReplayUsed(false);
        replayUsedRef.current = false;
        setMicError(null);
        setAudioError(null);
        setListenProgressPct(0);
        setIsGuardGap(false);
        setRoundResults([]);
        setReferenceText(null);
        setPodiumReadyIds([]);
        setTopClipAvailable(false);
        setTopClipMime(undefined);
        setWinnerClipUserId(undefined);
        setWinnerClipToken(undefined);
        winnerClipBlobRef.current = null;
        myVoiceBlobRef.current = null;
        setMyVoiceAvailable(false);
        setMyLastAudit(null);
        setLocalClipReady(false);
        setMySubmittedCurrentRound(false);
        setPreloadAckIds([]);
        submittedRoundRef.current = 0;

        fetchEchoClipBlob(clip, matchConfig.r2BaseUrl)
          .then(() => {
            setAudioError(null);
            setLocalClipReady(true);
            if (isMultiplayer) {
              setPreloadAckIds((prev) =>
                prev.includes(sdk.currentUser.telegramId) ? prev : [...prev, sdk.currentUser.telegramId]
              );
              socketRef.current?.sendPreloadAck();
            } else {
              soloTimerRef.current = window.setTimeout(() => setPhase('LISTEN'), 550);
            }
          })
          .catch(() => {
            setAudioError('Audio failed to load — Tap Retry');
          });

        if (!isMultiplayer) {
          setPhaseEndsAt(Date.now() + ECHO_PHASE_DURATIONS_MS.PRELOAD);
          setPlayers((prev) =>
            prev.map((p) =>
              p.userId === sdk.currentUser.telegramId
                ? { ...p, liveStatus: 'preloading', activity: undefined }
                : p
            )
          );
        }
      } else if (nextPhase === 'LISTEN') {
        clearPhaseTimers();
        setIsGuardGap(false);
        setAutoplayBlocked(false);
        setWaitingForPlayers(null);
        setListenProgressPct(0);
        if (!hasPreloadedEchoClip(clip.id)) {
          fetchEchoClipBlob(clip, matchConfig.r2BaseUrl).catch(() => {});
        }
        const focusTotalMs = getFocusCountdownMs(difficultyRef.current);
        const focusTotalSec = Math.round(focusTotalMs / 1000);
        const serverNow = Date.now() + serverOffsetRef.current;
        const targetStartMs = isMultiplayer && listenAudioStartsAtRef.current > 0
          ? listenAudioStartsAtRef.current
          : serverNow + focusTotalMs;
        const delayMs = Math.max(0, targetStartMs - serverNow);
        const clipPlayMs = Math.max(2000, Math.round(clip.refDurationSec * 1000));
        const breathMs = ECHO_PHASE_DURATIONS_MS.LISTEN_BREATH_GAP;

        if (!isMultiplayer) {
          setPhaseEndsAt(Date.now() + delayMs + clipPlayMs + breathMs);
          setPlayers((prev) =>
            prev.map((p) =>
              p.userId === sdk.currentUser.telegramId
                ? { ...p, liveStatus: 'listening', activity: undefined }
                : p
            )
          );
        }

        const startPlaybackNow = () => {
          setFocusCountdownSec(0);
          if (focusIntervalRef.current !== null) {
            window.clearInterval(focusIntervalRef.current);
            focusIntervalRef.current = null;
          }
          if (phaseRef.current !== 'LISTEN') return;
          // Always auto-play 1x ONLY; Normal R1-R2 users control Listen Again (2/2) manually inside SPEAK!
          runListenOnce(clip, () => {
            if (!isMultiplayer && phaseRef.current === 'LISTEN') {
              soloTimerRef.current = window.setTimeout(() => {
                if (phaseRef.current === 'LISTEN') setPhase('SPEAK');
              }, breathMs);
            }
          });
          if (!isMultiplayer) {
            const safetyTimerMs = clipPlayMs + breathMs + 1800;
            if (soloTimerRef.current !== null) window.clearTimeout(soloTimerRef.current);
            soloTimerRef.current = window.setTimeout(() => {
              if (phaseRef.current === 'LISTEN') setPhase('SPEAK');
            }, safetyTimerMs);
          }
        };

        if (delayMs >= 250) {
          setFocusCountdownTotalSec(focusTotalSec);
          setFocusCountdownSec(Math.max(1, Math.ceil(delayMs / 1000)));
          focusIntervalRef.current = window.setInterval(() => {
            const remMs = targetStartMs - (Date.now() + serverOffsetRef.current);
            const remSec = Math.max(0, Math.ceil(remMs / 1000));
            setFocusCountdownSec(remSec);
            if (remMs <= 0 && focusIntervalRef.current !== null) {
              window.clearInterval(focusIntervalRef.current);
              focusIntervalRef.current = null;
            }
          }, 120);
          focusTimerRef.current = window.setTimeout(startPlaybackNow, delayMs);
        } else {
          setFocusCountdownSec(0);
          startPlaybackNow();
        }
      } else if (nextPhase === 'SPEAK') {
        clearPhaseTimers();
        stopAudioSafely();
        setFocusCountdownSec(0);
        setIsGuardGap(false);
        setAutoplayBlocked(false);
        setWaitingForPlayers(null);
        // Late-joining guests cache the active clip immediately so Replay / Native Clip stay instant
        if (!hasPreloadedEchoClip(clip.id)) {
          fetchEchoClipBlob(clip, matchConfig.r2BaseUrl).catch(() => {});
        }
        // Do NOT auto-start microphone — wait for explicit Tap to Speak (iOS gesture + Listen Again control)
        // Solo mode has NO forced timeout in Your Turn; only maxRecordSec runs once recording starts.
        if (!isMultiplayer) {
          setPhaseEndsAt(0);
          setPlayers((prev) =>
            prev.map((p) =>
              p.userId === sdk.currentUser.telegramId
                ? { ...p, liveStatus: 'waiting', activity: undefined }
                : p
            )
          );
        }
      } else if (nextPhase === 'AUDIT') {
        if (submittedRoundRef.current !== nextRound) {
          submitCapturedAudio();
        }
      } else if (nextPhase === 'PODIUM') {
        clearPhaseTimers();
        setIsRecording(false);
        setIsStartingMic(false);
        setIsSubmitting(false);
        prefetchEchoClipSilent(nextClip, matchConfig.r2BaseUrl);
      } else if (nextPhase === 'FINISH') {
        clearPhaseTimers();
        stopAudioSafely();
        myVoiceBlobRef.current = null;
        setMyVoiceAvailable(false);
        winnerClipBlobRef.current = null;
        setWinnerClipToken(undefined);
        recorderRef.current?.cancel('finish');
      }
    },
    [clearPhaseTimers, isMultiplayer, matchConfig.r2BaseUrl, nextClip, resolvedClips, runListenOnce, stopAudioSafely, submitCapturedAudio]
  );

  enterPhaseEffectsRef.current = enterPhaseEffects;

  // Connect to EchoRoomDO WebSocket ONCE per match (refs prevent reconnect churn between rounds!)
  useEffect(() => {
    if (!isMultiplayer) return;
    setConnectGraceExpired(false);
    const graceTimer = window.setTimeout(() => setConnectGraceExpired(true), 2500);
    const init = startPayloadRef.current;
    const client = connectEchoRoomSocket({
      roomCode: sdk.room.roomCode,
      userId: sdk.currentUser.telegramId,
      displayName: init.displayName,
      avatarUrl: init.photoUrl,
      hostUserId: init.hostUserId,
      expectedPlayerIds: init.expectedPlayerIds,
      handlers: {
        onConnectionChange: (conn) => {
          setSocketConnected(conn);
          if (conn) {
            setHasEverConnected(true);
            setSocketErrorCode(null);
            sentStartRef.current = false;
          }
        },
        onCloseReason: (code) => {
          if (code > 0 && code !== 1000) setSocketErrorCode(String(code));
          else if (code === 0) setSocketErrorCode('NET');
        },
        onState: (serverState: EchoServerState, offsetMs: number) => {
          serverOffsetRef.current = offsetMs;
          if (serverState.phase === 'LOBBY') {
            if (serverState.players?.length) {
              setPlayers(mergePlayersWithSkins(serverState.players));
            }
            if (serverState.waitingForPlayers) {
              setWaitingForPlayers({
                connected: Number(serverState.connectedCount || 1),
                expected: Number(serverState.expectedCount || startPayloadRef.current.expectedPlayerIds.length || 2),
              });
              if (serverState.pendingStartDeadlineAt) {
                setPhaseEndsAt(serverState.pendingStartDeadlineAt);
              }
            } else {
              setWaitingForPlayers(null);
              if (startPayloadRef.current.isHost && !sentStartRef.current) {
                sentStartRef.current = true;
                const sp = startPayloadRef.current;
                client?.startMatch({
                  clipIds: sp.clipIds,
                  totalRounds: sp.totalRounds,
                  difficulty: sp.difficulty,
                  hostUserId: sp.hostUserId,
                  expectedPlayerIds: sp.expectedPlayerIds,
                  auditPass: sp.auditPass,
                });
              }
            }
            return;
          }
          setWaitingForPlayers(null);
          if (serverState.matchId) setMatchId(serverState.matchId);
          if (serverState.settlementTicket) setSettlementTicket(serverState.settlementTicket);
          if (serverState.clipIds.length > 0) setActiveClipIds(serverState.clipIds);
          setDifficulty(serverState.difficulty || 'normal');
          if (serverState.phase === 'LISTEN' && typeof serverState.listenAudioStartsAt === 'number') {
            listenAudioStartsAtRef.current = serverState.listenAudioStartsAt;
          } else {
            listenAudioStartsAtRef.current = 0;
          }
          setPhase(serverState.phase);
          setRoundIndex(serverState.roundIndex);
          setTotalRounds(serverState.totalRounds);
          setPhaseEndsAt(serverState.phaseEndsAt);
          setPlayers(mergePlayersWithSkins(serverState.players));
          setRoundResults(serverState.roundResults);
          if (Array.isArray(serverState.preloadAckIds)) {
            setPreloadAckIds(serverState.preloadAckIds);
          }
          setPodiumReadyIds(serverState.podiumReadyIds || []);
          if (serverState.referenceText) setReferenceText(serverState.referenceText);
          if (typeof serverState.gradedCount === 'number') setGradedCount(serverState.gradedCount);
          if (typeof serverState.totalActiveCount === 'number') setTotalActiveCount(serverState.totalActiveCount);
          setTopClipAvailable(Boolean(serverState.winnerClipReady ?? serverState.topClipAvailable));
          setTopClipMime(serverState.winnerClipMime || serverState.topClipMime);
          setWinnerClipUserId(serverState.winnerClipUserId);
          setWinnerClipToken(serverState.winnerClipToken);
          const sClip = getEchoClipById(serverState.clipId);
          enterPhaseEffectsRef.current(serverState.phase, serverState.roundIndex, sClip);
        },
        onPlayerStatus: (uid, status, lastScore, meta) => {
          if (typeof meta?.gradedCount === 'number') setGradedCount(meta.gradedCount);
          if (typeof meta?.totalActiveCount === 'number') setTotalActiveCount(meta.totalActiveCount);
          setPlayers((prev) =>
            prev.map((p) =>
              p.userId === uid
                ? {
                    ...p,
                    liveStatus: status,
                    ...(meta?.activity ? { activity: meta.activity } : {}),
                    ...(lastScore !== undefined ? { lastRoundScore: lastScore } : {}),
                  }
                : p
            )
          );
        },
        onActivity: (uid, activity, liveStatus) => {
          setPlayers((prev) =>
            prev.map((p) =>
              p.userId === uid
                ? {
                    ...p,
                    activity,
                    ...(liveStatus ? { liveStatus } : {}),
                  }
                : p
            )
          );
        },
        onPodiumReady: (ids) => setPodiumReadyIds(ids),
        onTopClip: () => {
          // Deprecated Base64 WS handler (v40.6 uses HTTP GET /echo-clip Lazy Binary Pull)
        },
      },
    });
    socketRef.current = client;
    return () => {
      window.clearTimeout(graceTimer);
      client?.close();
      socketRef.current = null;
    };
  }, [isMultiplayer, sdk.room.roomCode, sdk.currentUser.telegramId]);

  useEffect(() => {
    if (isMultiplayer) return;
    enterPhaseEffects(phase, roundIndex);
  }, [isMultiplayer, phase, roundIndex, enterPhaseEffects]);

  const handleNextSoloRound = () => {
    stopAudioSafely();
    if (roundIndex < totalRounds) {
      setRoundIndex((r) => r + 1);
      setPhase('PRELOAD');
    } else {
      setPhase('FINISH');
    }
  };

  const handlePlayNativeClip = () => {
    if (playingNative) {
      stopAudioSafely();
      return;
    }
    stopAudioSafely();
    setPlayingNative(true);
    playEchoClip(currentClip, {
      r2BaseUrl: matchConfig.r2BaseUrl,
      onEnded: () => setPlayingNative(false),
      onError: () => setPlayingNative(false),
    });
  };

  const handlePlayMyVoice = () => {
    const blob = myVoiceBlobRef.current;
    if (!blob) return;
    if (playingMyVoice) {
      stopAudioSafely();
      return;
    }
    stopAudioSafely();
    setPlayingMyVoice(true);
    replayStopRef.current = playLocalAudioBlob(blob, () => setPlayingMyVoice(false));
  };

  const handlePlayTopClip = () => {
    if (!isMultiplayer || !canPlayTopClip) return;
    if (winnerClipUserId && winnerClipUserId === sdk.currentUser.telegramId) return;
    if (playingTopClip) {
      stopAudioSafely();
      return;
    }
    stopAudioSafely();
    if (winnerClipBlobRef.current) {
      setPlayingTopClip(true);
      replayStopRef.current = playLocalAudioBlob(winnerClipBlobRef.current, () => setPlayingTopClip(false));
      return;
    }
    if (!winnerClipToken) return;
    setPlayingTopClip(true);
    fetchEchoWinnerClipBlob({
      roomCode: sdk.room.roomCode,
      roundIndex: roundIndexRef.current,
      token: winnerClipToken,
      userId: sdk.currentUser.telegramId,
    }).then((blob) => {
      if (!blob) {
        setPlayingTopClip(false);
        return;
      }
      winnerClipBlobRef.current = blob;
      replayStopRef.current = playLocalAudioBlob(blob, () => setPlayingTopClip(false));
    });
  };

  const executeSettlement = useCallback(async () => {
    setSettling(true);
    try {
      const me = players.find((p) => p.userId === sdk.currentUser.telegramId);
      // Divide by gradedRounds (not totalRounds) so 502/503/missed rounds never block valid rewards
      const avgScore =
        myAxesSums.gradedRounds > 0 && me
          ? Math.round(me.totalScore / myAxesSums.gradedRounds)
          : 0;
      const denom = Math.max(1, myAxesSums.gradedRounds);
      const res = await settleEchoMatch(
        isMultiplayer && settlementTicket
          ? { soloMode: false, ticket: settlementTicket }
          : {
              soloMode: true,
              matchId,
              roundsCompleted: myAxesSums.gradedRounds,
              totalRounds,
              difficulty,
              avgScore,
              avgWordAcc: myAxesSums.gradedRounds > 0 ? Math.round(myAxesSums.words / denom) : 0,
              avgStress: myAxesSums.gradedRounds > 0 ? Math.round(myAxesSums.stress / denom) : 0,
              avgRhythm: myAxesSums.gradedRounds > 0 ? Math.round(myAxesSums.rhythm / denom) : 0,
            }
      );
      setSettlementOutcome({
        ok: res.ok,
        alreadySettled: res.alreadySettled,
        tokensAwarded: res.tokensAwarded,
        xpAwarded: res.xpAwarded,
        bonusLabel: res.bonusLabel,
        guidanceMessage: res.guidanceMessage,
        blockedReason: res.blockedReason,
        errorCode: res.errorCode,
      });
      if (res.gameProfile) {
        sdk.onProfileUpdated?.(res.gameProfile);
      }
    } catch {
      setSettlementOutcome({
        ok: false,
        tokensAwarded: 0,
        xpAwarded: 0,
        bonusLabel: 'Sync NET',
        blockedReason: 'network',
        errorCode: 'NET',
      });
    } finally {
      setSettling(false);
    }
  }, [isMultiplayer, settlementTicket, players, sdk, totalRounds, matchId, difficulty, myAxesSums]);

  // Auto-settle ONCE on FINISH (0–600ms random jitter avoids SQLITE_BUSY for 4P Squad)
  useEffect(() => {
    if (phase !== 'FINISH' || completedSettledRef.current) return;
    if (isMultiplayer && !settlementTicket) return;
    completedSettledRef.current = true;
    const jitterMs = Math.floor(Math.random() * 600);
    const timer = window.setTimeout(() => {
      executeSettlement();
    }, jitterMs);
    return () => window.clearTimeout(timer);
  }, [phase, isMultiplayer, settlementTicket, executeSettlement]);

  // Match-End Tiny Text-Only Coach Wrap-Up (~150 tokens, ZERO audio)
  useEffect(() => {
    if (phase !== 'FINISH' || myAxesSums.gradedRounds <= 0) return;
    let cancelled = false;
    const me = players.find((p) => p.userId === sdk.currentUser.telegramId);
    const avgScore = me ? Math.round(me.totalScore / Math.max(1, myAxesSums.gradedRounds)) : 0;
    const denom = Math.max(1, myAxesSums.gradedRounds);
    const axesList = [
      { label: 'Words', val: Math.round(myAxesSums.words / denom) },
      { label: 'Stress', val: Math.round(myAxesSums.stress / denom) },
      { label: 'Rhythm', val: Math.round(myAxesSums.rhythm / denom) },
    ].sort((a, b) => a.val - b.val);
    fetchMatchCoachSummary({
      gameId: 'echo-arena',
      avgScore,
      weakestAxis: axesList[0]?.label,
      missedWords: missedWordsLog,
      topErrorCategory: myLastAudit?.topErrorCategory || null,
      roundsCount: totalRounds,
      isSolo: !isMultiplayer,
    }).then((res) => {
      if (!cancelled && res) setCoachWrapUp(res);
    });
    return () => {
      cancelled = true;
    };
  }, [phase]);

  const handleRetrySettlement = useCallback(() => {
    if (settling) return;
    if (isMultiplayer && !settlementTicket) return;
    executeSettlement();
  }, [settling, isMultiplayer, settlementTicket, executeSettlement]);

  const handleFinishExit = useCallback(() => {
    stopAudioSafely();
    sdk.onExit();
  }, [sdk, stopAudioSafely]);

  const handleRematch = useCallback(() => {
    stopAudioSafely();
    if (isMultiplayer) {
      socketRef.current?.sendRematchSeat();
    }
    sdk.onRematchSameRules?.();
  }, [isMultiplayer, sdk, stopAudioSafely]);

  if (phase === 'FINISH') {
    const denom = Math.max(1, myAxesSums.gradedRounds);
    const axesAvg = {
      words: myAxesSums.gradedRounds > 0 ? Math.round(myAxesSums.words / denom) : 0,
      stress: myAxesSums.gradedRounds > 0 ? Math.round(myAxesSums.stress / denom) : 0,
      rhythm: myAxesSums.gradedRounds > 0 ? Math.round(myAxesSums.rhythm / denom) : 0,
    };
    return (
      <div className="flex-1 min-h-0 flex flex-col gap-2">
        <EchoFinishView
          players={players}
          currentUserId={sdk.currentUser.telegramId}
          matchId={settlementTicket?.matchId || matchId}
          totalRounds={totalRounds}
          isSoloMode={!isMultiplayer}
          settlement={settlementOutcome}
          settling={settling}
          axesAvg={axesAvg}
          gradedRounds={myAxesSums.gradedRounds}
          missedWords={missedWordsLog}
          coachWrapUp={coachWrapUp}
          onSaveMissedWords={(words) => sdk.lexicon.saveWordsToSrs(words)}
          onRetrySettlement={handleRetrySettlement}
          onRematch={sdk.onRematchSameRules ? handleRematch : undefined}
          onExit={handleFinishExit}
        />
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2">
      <PlayerStrip players={players} currentUserId={sdk.currentUser.telegramId} />

      <EchoStageView
        phase={phase}
        roundIndex={roundIndex}
        totalRounds={totalRounds}
        clip={currentClip}
        difficulty={difficulty}
        secondsLeft={secondsLeft}
        listenProgressPct={listenProgressPct}
        focusCountdownSec={focusCountdownSec}
        focusCountdownTotalSec={focusCountdownTotalSec}
        audioError={audioError}
        autoplayBlocked={autoplayBlocked}
        waitingForPlayers={waitingForPlayers}
        socketConnected={socketConnected}
        isInitialConnecting={!hasEverConnected && !connectGraceExpired && !socketErrorCode}
        socketErrorCode={socketErrorCode}
        isGuardGap={isGuardGap}
        isRecording={isRecording}
        isStartingMic={isStartingMic}
        isSubmitting={isSubmitting}
        recordingElapsedSec={recordingElapsedSec}
        maxRecordSec={maxRecordSec}
        micError={micError}
        freeListenAgainAvailable={freeListenAgainAvailable}
        penaltyReplayAvailable={penaltyReplayAvailable}
        replayUsed={replayUsed}
        isReplaying={isReplaying}
        rmsBarRefs={rmsBarRefs}
        players={players}
        preloadAckIds={preloadAckIds}
        localClipReady={localClipReady}
        mySubmittedCurrentRound={mySubmittedCurrentRound}
        gradedCount={gradedCount}
        totalActiveCount={totalActiveCount}
        referenceText={referenceText}
        roundResults={roundResults}
        currentUserId={sdk.currentUser.telegramId}
        podiumReadyIds={podiumReadyIds}
        topClipAvailable={topClipAvailable}
        winnerClipUserId={winnerClipUserId}
        canPlayTopClip={canPlayTopClip}
        playingNative={playingNative}
        myVoiceAvailable={myVoiceAvailable}
        playingMyVoice={playingMyVoice}
        playingTopClip={playingTopClip}
        myLastAudit={myLastAudit}
        onRetryAudio={handleRetryAudio}
        onListenAgainFree={handleListenAgainFree}
        onTriggerPenaltyReplay={handleTriggerPenaltyReplay}
        onStopSpeakingEarly={() => submitCapturedAudio()}
        onTapToSpeak={() => beginRecording()}
        onPlayNativeClip={handlePlayNativeClip}
        onPlayMyVoice={handlePlayMyVoice}
        onPlayTopClip={handlePlayTopClip}
        onPodiumReady={() => socketRef.current?.sendPodiumReady()}
        onNextRoundNow={handleNextSoloRound}
        isSoloMode={!isMultiplayer}
      />
    </div>
  );
}
