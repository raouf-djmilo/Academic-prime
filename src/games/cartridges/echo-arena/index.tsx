// EchoArena Cartridge — Simultaneous 2–4 Player Pronunciation & Shadowing Arena
// Zero WebRTC Mesh: strict AVAudioSession separation (LISTEN -> 300ms gap -> SPEAK).
// Real multiplayer via EchoRoomDO WebSocket when VITE_VOICE_HUB_URL is configured; clean Solo Practice for 1 player.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createVoxRecorderEngine, type VoxRecorderEngine } from '../vox-duel/voxRecorderEngine';
import { resolveEffectiveBundleAssets } from '../../core/cardThemes';
import { playReplayDataUrl, preloadEchoClip, stopAllEchoAudio, type PreloadedEchoAudio } from './audioPlayer';
import { ECHO_CLIP_BANK, isRoundBlind, normalizeEchoMatchConfig, pickRoundClips } from './clipBank';
import { connectEchoRoomSocket, resolveEchoWsBaseUrl, type EchoRoomClient, type EchoServerState } from './echoSocket';
import { EchoFinishView } from './EchoFinishView';
import { EchoStageView } from './EchoStageView';
import { PlayerStrip } from './PlayerStrip';
import { auditEchoAttempt, buildMissedResult } from './scoring';
import {
  ECHO_PHASE_DURATIONS_MS,
  type EchoClip,
  type EchoPhase,
  type EchoPlayerLiveStatus,
  type EchoPlayerState,
  type EchoRoundPlayerResult,
} from './types';
import type { GameCartridgeProps } from '../../core/types';

function computeListenMs(clip: EchoClip): number {
  const est = Math.round((clip.refDurationSec + 1.8) * 1000);
  return Math.max(ECHO_PHASE_DURATIONS_MS.LISTEN_MIN, Math.min(ECHO_PHASE_DURATIONS_MS.LISTEN_MAX, est));
}

function computeSpeakMs(clip: EchoClip): number {
  const est = Math.round((clip.refDurationSec + 4.2) * 1000);
  return Math.max(ECHO_PHASE_DURATIONS_MS.SPEAK_MIN, Math.min(ECHO_PHASE_DURATIONS_MS.SPEAK_MAX, est));
}

function blobToSmallDataUrl(blob: Blob): Promise<string | undefined> {
  if (blob.size > 28_000) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      resolve(typeof reader.result === 'string' && reader.result.length < 38_000 ? reader.result : undefined);
    };
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(blob);
  });
}

export default function EchoArenaCartridge({ sdk }: GameCartridgeProps) {
  const matchConfig = useMemo(() => normalizeEchoMatchConfig(sdk.room.config), [sdk.room.config]);
  const roundClips = useMemo(
    () => pickRoundClips(sdk.room.seed, matchConfig.totalRounds, matchConfig.accentFilter),
    [sdk.room.seed, matchConfig.totalRounds, matchConfig.accentFilter]
  );

  const isMultiplayer = useMemo(
    () => sdk.room.participants.length >= 2 && Boolean(resolveEchoWsBaseUrl()),
    [sdk.room.participants.length]
  );

  const buildInitialPlayers = useCallback((): EchoPlayerState[] => {
    const list: EchoPlayerState[] = sdk.room.participants.map((p) => {
      const assets = resolveEffectiveBundleAssets(p.profileCardTheme, p.cardSlots);
      return {
        userId: p.userId,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl || p.photoUrl,
        decorationUrl: assets?.avatarDeco,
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
  const [phaseEndsAt, setPhaseEndsAt] = useState(() => Date.now() + ECHO_PHASE_DURATIONS_MS.PRELOAD);
  const [secondsLeft, setSecondsLeft] = useState(2);
  const [players, setPlayers] = useState<EchoPlayerState[]>(buildInitialPlayers);
  const [roundResults, setRoundResults] = useState<EchoRoundPlayerResult[]>([]);
  const [missedWordsLog, setMissedWordsLog] = useState<string[]>([]);

  const [listenProgressPct, setListenProgressPct] = useState(0);
  const [isGuardGap, setIsGuardGap] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingElapsedSec, setRecordingElapsedSec] = useState(0);
  const [liveLevel, setLiveLevel] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const [topClipAvailable, setTopClipAvailable] = useState(false);
  const [playingTopClip, setPlayingTopClip] = useState(false);

  const serverOffsetRef = useRef(0);
  const socketRef = useRef<EchoRoomClient | null>(null);
  const recorderRef = useRef<VoxRecorderEngine | null>(null);
  const preloadedAudioRef = useRef<PreloadedEchoAudio | null>(null);
  const guardTimerRef = useRef<number | null>(null);
  const soloTimerRef = useRef<number | null>(null);
  const replayStopRef = useRef<(() => void) | null>(null);
  const topClipUrlRef = useRef<string | null>(null);
  const startedRoundRef = useRef<string>('');
  const submittedRoundRef = useRef<number>(0);
  const activeClipRef = useRef<EchoClip>(roundClips[0] || ECHO_CLIP_BANK[0]);
  const roundIndexRef = useRef(1);
  const phaseRef = useRef<EchoPhase>('PRELOAD');
  const completedSettledRef = useRef(false);

  if (!recorderRef.current) {
    recorderRef.current = createVoxRecorderEngine();
  }

  const currentClip: EchoClip =
    roundClips[Math.max(0, Math.min(roundClips.length - 1, roundIndex - 1))] || ECHO_CLIP_BANK[0];
  activeClipRef.current = currentClip;
  roundIndexRef.current = roundIndex;
  phaseRef.current = phase;
  const blindRound = isRoundBlind(roundIndex, matchConfig.displayMode);
  const maxSpeakSec = Math.round(computeSpeakMs(currentClip) / 1000);

  const clearPhaseTimers = useCallback(() => {
    if (guardTimerRef.current !== null) {
      window.clearTimeout(guardTimerRef.current);
      guardTimerRef.current = null;
    }
    if (soloTimerRef.current !== null) {
      window.clearTimeout(soloTimerRef.current);
      soloTimerRef.current = null;
    }
  }, []);

  const stopAudioSafely = useCallback(() => {
    preloadedAudioRef.current?.stop();
    replayStopRef.current?.();
    replayStopRef.current = null;
    setPlayingTopClip(false);
    stopAllEchoAudio();
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    const cleanup = () => {
      clearPhaseTimers();
      stopAudioSafely();
      preloadedAudioRef.current?.dispose();
      preloadedAudioRef.current = null;
      recorderRef.current?.cancel('unmount');
      socketRef.current?.close();
      socketRef.current = null;
    };
    sdk.registerCleanup(cleanup);
    return cleanup;
  }, [clearPhaseTimers, stopAudioSafely, sdk]);

  // Countdown tick synced to authoritative serverOffsetMs (disabled in Solo PODIUM)
  useEffect(() => {
    if (phase === 'FINISH' || (phase === 'PODIUM' && !isMultiplayer)) {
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

  // Start recording with ZERO WebRTC clone (strictly isolated AVAudioSession)
  const beginRecording = useCallback(async () => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.isRecording() || recorder.isStarting()) return;
    setMicError(null);
    const clip = activeClipRef.current;
    const maxSec = Math.round(computeSpeakMs(clip) / 1000);

    const started = await recorder.start({
      isSolo: true, // Always fresh mic for EchoArena — zero WebRTC mesh!
      maxDurationSec: maxSec,
      cloneLocalMicTrack: () => null,
      setListeningClipActive: () => {},
      suspendLocalMicForCapture: async () => {},
      resumeLocalMicAfterCapture: async () => {},
      onStateChange: (snap) => {
        setIsRecording(snap.isRecording);
        setRecordingElapsedSec(snap.elapsedSec);
        setLiveLevel(snap.liveLevel);
        if (snap.error) setMicError(snap.error);
      },
      onError: (msg) => setMicError(msg),
    });

    if (started && isMultiplayer) {
      socketRef.current?.sendStatus('speaking');
    }
  }, [isMultiplayer]);

  const submitCapturedAudio = useCallback(
    async (explicitResult?: ReturnType<typeof buildMissedResult>) => {
      const rIdx = roundIndexRef.current;
      if (submittedRoundRef.current === rIdx) return;
      submittedRoundRef.current = rIdx;
      clearPhaseTimers();
      setIsGuardGap(false);

      const clip = activeClipRef.current;
      const recorder = recorderRef.current;
      let captured = null;
      if (!explicitResult && recorder && (recorder.isRecording() || recorder.isStarting())) {
        captured = await recorder.stop();
      }
      setIsRecording(false);
      setLiveLevel(0);

      if (!isMultiplayer) {
        setPhase('AUDIT');
        setPhaseEndsAt(Date.now() + 2500);
      } else {
        socketRef.current?.sendStatus('auditing');
      }

      setPlayers((prev) =>
        prev.map((p) =>
          p.userId === sdk.currentUser.telegramId ? { ...p, liveStatus: 'auditing' } : p
        )
      );

      const result =
        explicitResult ||
        (await auditEchoAttempt({
          clip,
          audioBlob: captured?.audioBlob ?? null,
          audioMimeType: captured?.audioMimeType,
          durationSec: captured?.durationSec ?? 0,
          voicedMs: captured?.voicedMs ?? 0,
          roomCode: sdk.room.roomCode,
          roundIndex: rIdx,
        }));

      if (result.missedWords.length > 0) {
        setMissedWordsLog((prev) => [...prev, ...result.missedWords]);
      }

      const clipDataUrl =
        captured?.audioBlob && result.overall > 0
          ? await blobToSmallDataUrl(captured.audioBlob)
          : undefined;
      if (clipDataUrl) topClipUrlRef.current = clipDataUrl;

      if (isMultiplayer) {
        socketRef.current?.submitRound({ roundIndex: rIdx, result, clipDataUrl });
        return;
      }

      // Solo Practice: move straight to PODIUM with real scored result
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
        phonemeNote: result.phonemeNote,
        transcript: result.transcript,
        rank: 1,
        clipDataUrl,
      };
      setRoundResults([myEntry]);
      setTopClipAvailable(Boolean(clipDataUrl));
      setPlayers((prev) =>
        prev.map((p) =>
          p.userId === sdk.currentUser.telegramId
            ? {
                ...p,
                liveStatus: myEntry.status,
                lastRoundScore: myEntry.score,
                totalScore: p.totalScore + myEntry.score,
                roundScores: [...p.roundScores, myEntry.score],
              }
            : p
        )
      );
      setPhase('PODIUM');
      setPhaseEndsAt(Date.now() + ECHO_PHASE_DURATIONS_MS.PODIUM);
    },
    [clearPhaseTimers, isMultiplayer, sdk.currentUser, sdk.room.roomCode]
  );

  // Trigger phase side effects (PRELOAD -> LISTEN -> 300ms gap -> SPEAK)
  const enterPhaseEffects = useCallback(
    (nextPhase: EchoPhase, nextRound: number) => {
      const key = `${nextRound}:${nextPhase}`;
      if (startedRoundRef.current === key) return;
      startedRoundRef.current = key;
      const clip = roundClips[Math.max(0, Math.min(roundClips.length - 1, nextRound - 1))] || ECHO_CLIP_BANK[0];

      if (nextPhase === 'PRELOAD') {
        clearPhaseTimers();
        stopAudioSafely();
        recorderRef.current?.cancel('preload');
        setIsRecording(false);
        setMicError(null);
        setListenProgressPct(0);
        setIsGuardGap(false);
        setRoundResults([]);
        setTopClipAvailable(false);
        topClipUrlRef.current = null;
        submittedRoundRef.current = 0;

        preloadedAudioRef.current?.dispose();
        preloadedAudioRef.current = null;
        preloadEchoClip(clip, matchConfig.r2BaseUrl).then((audio) => {
          preloadedAudioRef.current = audio;
        });

        if (!isMultiplayer) {
          setPhaseEndsAt(Date.now() + ECHO_PHASE_DURATIONS_MS.PRELOAD);
          soloTimerRef.current = window.setTimeout(() => {
            setPhase('LISTEN');
          }, ECHO_PHASE_DURATIONS_MS.PRELOAD);
        }
      } else if (nextPhase === 'LISTEN') {
        clearPhaseTimers();
        setListenProgressPct(0);
        setIsGuardGap(false);
        const listenMs = computeListenMs(clip);
        const playNow = () => {
          preloadedAudioRef.current?.play(undefined, (pct) => setListenProgressPct(pct));
        };
        if (preloadedAudioRef.current?.clipId === clip.id) {
          playNow();
        } else {
          preloadEchoClip(clip, matchConfig.r2BaseUrl).then((audio) => {
            preloadedAudioRef.current = audio;
            if (phaseRef.current === 'LISTEN') audio.play(undefined, (pct) => setListenProgressPct(pct));
          });
        }
        if (!isMultiplayer) {
          setPhaseEndsAt(Date.now() + listenMs);
          soloTimerRef.current = window.setTimeout(() => {
            setPhase('SPEAK');
          }, listenMs);
        }
      } else if (nextPhase === 'SPEAK') {
        clearPhaseTimers();
        // Strict AVAudioSession separation: stop playback FIRST, wait 300ms, then open mic
        stopAudioSafely();
        setIsGuardGap(true);
        const speakMs = computeSpeakMs(clip);
        guardTimerRef.current = window.setTimeout(() => {
          setIsGuardGap(false);
          beginRecording();
        }, ECHO_PHASE_DURATIONS_MS.GUARD_GAP);
        if (!isMultiplayer) {
          setPhaseEndsAt(Date.now() + speakMs);
          soloTimerRef.current = window.setTimeout(() => {
            submitCapturedAudio();
          }, speakMs);
        }
      } else if (nextPhase === 'AUDIT') {
        // Ensure recorder stops cleanly when server advances SPEAK -> AUDIT
        if (submittedRoundRef.current !== nextRound) {
          submitCapturedAudio();
        }
      } else if (nextPhase === 'PODIUM') {
        clearPhaseTimers();
        setIsRecording(false);
        if (!isMultiplayer) {
          const podiumMs = ECHO_PHASE_DURATIONS_MS.PODIUM;
          setPhaseEndsAt(Date.now() + podiumMs);
        }
      } else if (nextPhase === 'FINISH') {
        clearPhaseTimers();
        stopAudioSafely();
        recorderRef.current?.cancel('finish');
      }
    },
    [beginRecording, clearPhaseTimers, isMultiplayer, matchConfig.r2BaseUrl, roundClips, stopAudioSafely, submitCapturedAudio]
  );

  // Connect to EchoRoomDO WebSocket in multiplayer rooms
  useEffect(() => {
    if (!isMultiplayer) return;
    const isHost = sdk.currentUser.telegramId === sdk.room.hostUserId;
    const client = connectEchoRoomSocket({
      roomCode: sdk.room.roomCode,
      userId: sdk.currentUser.telegramId,
      displayName: sdk.currentUser.displayName,
      avatarUrl: sdk.currentUser.photoUrl,
      handlers: {
        onState: (serverState: EchoServerState, offsetMs: number) => {
          serverOffsetRef.current = offsetMs;
          if (serverState.phase === 'LOBBY' && isHost) {
            client?.startMatch({
              clipIds: roundClips.map((c) => c.id),
              totalRounds: matchConfig.totalRounds,
              displayMode: matchConfig.displayMode,
            });
            return;
          }
          if (serverState.phase !== 'LOBBY') {
            setPhase(serverState.phase);
            setRoundIndex(serverState.roundIndex);
            setTotalRounds(serverState.totalRounds);
            setPhaseEndsAt(serverState.phaseEndsAt);
            setPlayers(serverState.players);
            setRoundResults(serverState.roundResults);
            setTopClipAvailable(Boolean(serverState.topClipAvailable));
            enterPhaseEffects(serverState.phase, serverState.roundIndex);
          }
        },
        onPlayerStatus: (uid, status, lastScore) => {
          setPlayers((prev) =>
            prev.map((p) =>
              p.userId === uid
                ? {
                    ...p,
                    liveStatus: status,
                    ...(lastScore !== undefined ? { lastRoundScore: lastScore } : {}),
                  }
                : p
            )
          );
        },
        onTopClip: (_rIdx, dataUrl) => {
          topClipUrlRef.current = dataUrl;
          setPlayingTopClip(true);
          replayStopRef.current?.();
          replayStopRef.current = playReplayDataUrl(dataUrl, () => setPlayingTopClip(false));
        },
      },
    });
    socketRef.current = client;
    return () => {
      client?.close();
      socketRef.current = null;
    };
  }, [isMultiplayer, sdk.currentUser, sdk.room.hostUserId, sdk.room.roomCode, roundClips, matchConfig.totalRounds, matchConfig.displayMode, enterPhaseEffects]);

  // Run Solo Practice state machine effects cleanly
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

  const handlePlayTopClip = () => {
    if (playingTopClip) {
      replayStopRef.current?.();
      setPlayingTopClip(false);
      return;
    }
    if (topClipUrlRef.current) {
      setPlayingTopClip(true);
      replayStopRef.current = playReplayDataUrl(topClipUrlRef.current, () =>
        setPlayingTopClip(false)
      );
      return;
    }
    socketRef.current?.requestTopClip();
  };

  const handleFinishSession = useCallback(async () => {
    if (completedSettledRef.current) {
      sdk.onExit();
      return;
    }
    completedSettledRef.current = true;
    const me = players.find((p) => p.userId === sdk.currentUser.telegramId);
    const avgScore = totalRounds > 0 && me ? Math.round(me.totalScore / totalRounds) : 0;
    await sdk.onComplete({
      score: me?.totalScore ?? 0,
      timeMs: totalRounds * 15_000,
      accuracyPct: avgScore,
      missedWords: Array.from(new Set(missedWordsLog)).slice(0, 8),
      soloMode: !isMultiplayer,
    });
  }, [sdk, players, totalRounds, missedWordsLog, isMultiplayer]);

  if (phase === 'FINISH') {
    return (
      <div className="flex-1 flex flex-col gap-3 pb-4">
        <EchoFinishView
          players={players}
          currentUserId={sdk.currentUser.telegramId}
          totalRounds={totalRounds}
          missedWords={missedWordsLog}
          onSaveMissedWords={(words) => sdk.lexicon.saveWordsToSrs(words)}
          onRematch={sdk.onRematchSameRules}
          onExit={handleFinishSession}
        />
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col gap-2.5 pb-4">
      <PlayerStrip players={players} currentUserId={sdk.currentUser.telegramId} />

      <EchoStageView
        phase={phase}
        roundIndex={roundIndex}
        totalRounds={totalRounds}
        clip={currentClip}
        blindRound={blindRound}
        secondsLeft={secondsLeft}
        listenProgressPct={listenProgressPct}
        isGuardGap={isGuardGap}
        isRecording={isRecording}
        recordingElapsedSec={recordingElapsedSec}
        maxSpeakSec={maxSpeakSec}
        liveLevel={liveLevel}
        micError={micError}
        roundResults={roundResults}
        currentUserId={sdk.currentUser.telegramId}
        topClipAvailable={topClipAvailable}
        playingTopClip={playingTopClip}
        onStopSpeakingEarly={() => submitCapturedAudio()}
        onStartManualSpeak={() => beginRecording()}
        onPlayTopClip={handlePlayTopClip}
        onNextRoundNow={handleNextSoloRound}
        isSoloMode={!isMultiplayer}
      />
    </div>
  );
}
