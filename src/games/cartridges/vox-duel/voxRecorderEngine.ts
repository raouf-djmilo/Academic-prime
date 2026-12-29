// Decoupled, React-Immune Audio Recording Engine for VoxDuel (Revision 56)
// - Lives strictly OUTSIDE React render cycles & sdk identity churn (never killed by parent re-renders!)
// - Explicit 4-state FSM: idle -> starting -> recording -> stopping -> idle
// - Owns its own monotonic 100ms elapsed clock (Date.now() - startedAt) so UI NEVER freezes at 0.0S!
// - Dual-Path Zero-Gesture-Loss capture: pre-cloned live WebRTC track first (0ms, call stays up),
//   immediate getUserMedia() if lobby mic was off, and one-shot MIC_BUSY suspend/resume retry.
// - Atomic cancel(reason): always resets phase='idle', isRecording=false, elapsedSec=0, liveLevel=0
//   so the UI can NEVER display a fake "RECORDING 0.0S / 12S" state on cancelled hardware.
import {
  formatMicError,
  startVoxVoiceCapture,
  type VoiceCaptureController,
  type VoiceCaptureResult,
  type VoiceCaptureSnapshot,
} from './voiceCapture';

export type RecorderEnginePhase = 'idle' | 'starting' | 'recording' | 'stopping';

export interface RecorderEngineSnapshot {
  phase: RecorderEnginePhase;
  isRecording: boolean;
  isStarting: boolean;
  elapsedSec: number;
  liveLevel: number;
  silenceAlert: boolean;
  error: string | null;
  captureBackend: 'media_recorder' | 'pcm_wav' | null;
  capturePath: 'clone' | 'fresh' | null;
  lastCancelReason: string | null;
}

export interface RecorderStartOptions {
  isSolo: boolean;
  maxDurationSec: number;
  hardMaxDurationSec?: number;
  preferMp4?: boolean;
  preferCleanFreshMic?: boolean;
  cloneLocalMicTrack: () => MediaStreamTrack | null;
  setListeningClipActive: (active: boolean) => void;
  suspendLocalMicForCapture: () => Promise<void>;
  resumeLocalMicAfterCapture: () => Promise<void>;
  onTick?: (snap: VoiceCaptureSnapshot) => void;
  onStateChange?: (snap: RecorderEngineSnapshot) => void;
  onError?: (message: string) => void;
}

export interface VoxRecorderEngine {
  getSnapshot: () => RecorderEngineSnapshot;
  getLiveLevel: () => number;
  isRecording: () => boolean;
  isStarting: () => boolean;
  start: (opts: RecorderStartOptions) => Promise<boolean>;
  stop: () => Promise<VoiceCaptureResult | null>;
  cancel: (reason?: string) => void;
}

function getErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    return String((err as { code?: unknown }).code || '');
  }
  return '';
}

// Sticky device latch: if a cloned WebRTC track yields dead/silent bytes once,
// always use the clean EchoArena-style suspend + fresh getUserMedia() path afterwards.
let deviceNeedsCleanFreshMic = false;

export function createVoxRecorderEngine(): VoxRecorderEngine {
  let phase: RecorderEnginePhase = 'idle';
  let controller: VoiceCaptureController | null = null;
  let startedAtMs = 0;
  let maxDurationSec = 12;
  let elapsedSec = 0;
  let liveLevel = 0;
  let silenceAlert = false;
  let error: string | null = null;
  let captureBackend: 'media_recorder' | 'pcm_wav' | null = null;
  let capturePath: 'clone' | 'fresh' | null = null;
  let lastCancelReason: string | null = null;
  let sessionId = 0;
  let clockTimer: number | null = null;
  let suspendedWebRtc = false;
  let activeIsSolo = true;
  let setClipActiveFn: ((active: boolean) => void) | null = null;
  let resumeWebRtcFn: (() => Promise<void>) | null = null;
  let stateChangeFn: ((snap: RecorderEngineSnapshot) => void) | null = null;

  const getSnapshot = (): RecorderEngineSnapshot => ({
    phase,
    isRecording: phase === 'recording',
    isStarting: phase === 'starting',
    elapsedSec,
    liveLevel,
    silenceAlert,
    error,
    captureBackend,
    capturePath,
    lastCancelReason,
  });

  const emitState = () => {
    stateChangeFn?.(getSnapshot());
  };

  const stopClock = () => {
    if (clockTimer !== null) {
      window.clearInterval(clockTimer);
      clockTimer = null;
    }
  };

  const restoreWebRtcIfNeeded = () => {
    if (!activeIsSolo) {
      setClipActiveFn?.(false);
      if (suspendedWebRtc) {
        suspendedWebRtc = false;
        resumeWebRtcFn?.().catch(() => {});
      }
    }
  };

  const startClock = (mySessionId: number) => {
    stopClock();
    clockTimer = window.setInterval(() => {
      if (mySessionId !== sessionId || phase !== 'recording' || startedAtMs <= 0) {
        stopClock();
        return;
      }
      const nextElapsed = Math.min(maxDurationSec, Math.max(0, (Date.now() - startedAtMs) / 1000));
      if (nextElapsed >= elapsedSec) {
        elapsedSec = nextElapsed;
      }
      if (controller) {
        liveLevel = controller.getLiveLevel();
      }
      emitState();
    }, 100);
  };

  const start = async (opts: RecorderStartOptions): Promise<boolean> => {
    if (phase === 'starting' || phase === 'recording' || phase === 'stopping') {
      return false;
    }
    sessionId += 1;
    const mySession = sessionId;
    phase = 'starting';
    startedAtMs = 0;
    maxDurationSec = Math.max(2, opts.maxDurationSec || 12);
    elapsedSec = 0;
    liveLevel = 0;
    silenceAlert = false;
    error = null;
    captureBackend = null;
    capturePath = null;
    lastCancelReason = null;
    suspendedWebRtc = false;
    activeIsSolo = opts.isSolo;
    setClipActiveFn = opts.setListeningClipActive;
    resumeWebRtcFn = opts.resumeLocalMicAfterCapture;
    stateChangeFn = opts.onStateChange || null;
    emitState();

    const useCleanFreshMic =
      !opts.isSolo && Boolean(opts.preferCleanFreshMic || deviceNeedsCleanFreshMic);

    // Dual-Path Capture:
    // - EchoArena-style clean path (VoxDuel 1v1 default): suspend WebRTC mic & sharedCtx
    //   first so iOS AVAudioSession hands MediaRecorder a clean, uncontended input route.
    // - Legacy clone path: only used when caller explicitly opts out of clean fresh mic.
    const preClonedTrack =
      !opts.isSolo && !useCleanFreshMic ? opts.cloneLocalMicTrack() : null;
    if (!opts.isSolo) {
      opts.setListeningClipActive(true);
    }
    if (preClonedTrack) {
      preClonedTrack.enabled = true;
    }

    const canUseClone = Boolean(
      !useCleanFreshMic &&
        preClonedTrack &&
        preClonedTrack.readyState === 'live' &&
        preClonedTrack.enabled &&
        !preClonedTrack.muted
    );

    const attempt = (track: MediaStreamTrack | null, fresh: boolean) =>
      startVoxVoiceCapture({
        cloneLocalMicTrack: () => null,
        preClonedTrack: track,
        preferFreshMic: fresh,
        preferMp4: opts.preferMp4 ?? true,
        enablePcmFallback: true,
        maxDurationSec,
        hardMaxDurationSec: opts.hardMaxDurationSec,
        onError: (msg) => {
          if (mySession !== sessionId) return;
          error = msg;
          opts.onError?.(msg);
          emitState();
        },
        onTick: (snap) => {
          if (mySession !== sessionId) return;
          if (snap.isRecording) {
            if (snap.elapsedSec >= elapsedSec) elapsedSec = snap.elapsedSec;
            liveLevel = snap.liveLevel;
            silenceAlert = snap.silenceAlert;
          } else {
            liveLevel = 0;
            silenceAlert = false;
          }
          opts.onTick?.(snap);
          if (phase === 'recording') {
            emitState();
          }
        },
      });

    try {
      let ctrl: VoiceCaptureController;
      if (useCleanFreshMic) {
        suspendedWebRtc = true;
        capturePath = 'fresh';
        await opts.suspendLocalMicForCapture().catch(() => {});
        if (mySession !== sessionId || phase !== 'starting') {
          restoreWebRtcIfNeeded();
          return false;
        }
        ctrl = await attempt(null, true);
      } else {
        try {
          capturePath = canUseClone ? 'clone' : 'fresh';
          ctrl = await attempt(canUseClone ? preClonedTrack : null, !canUseClone);
        } catch (firstErr) {
          if (mySession !== sessionId) return false;
          const code = getErrorCode(firstErr);
          const shouldRetryWithSuspend =
            !opts.isSolo &&
            code !== 'MIC_DENIED' &&
            (canUseClone ||
              code === 'MIC_BUSY' ||
              code === 'MIC_TIMEOUT' ||
              code === 'REC_NOT_RECORDING');
          if (!shouldRetryWithSuspend) throw firstErr;
          deviceNeedsCleanFreshMic = true;
          suspendedWebRtc = true;
          capturePath = 'fresh';
          await opts.suspendLocalMicForCapture().catch(() => {});
          if (mySession !== sessionId) {
            restoreWebRtcIfNeeded();
            return false;
          }
          ctrl = await attempt(null, true);
        }
      }

      // If caller cancelled while mic was starting, tear down cleanly immediately!
      if (mySession !== sessionId || phase !== 'starting') {
        ctrl.cancel();
        restoreWebRtcIfNeeded();
        return false;
      }

      controller = ctrl;
      startedAtMs = Date.now();
      phase = 'recording';
      startClock(mySession);
      emitState();
      return true;
    } catch (err) {
      if (mySession !== sessionId) return false;
      stopClock();
      controller = null;
      startedAtMs = 0;
      elapsedSec = 0;
      liveLevel = 0;
      silenceAlert = false;
      phase = 'idle';
      error = formatMicError(err);
      restoreWebRtcIfNeeded();
      opts.onError?.(error);
      emitState();
      return false;
    }
  };

  const stop = async (): Promise<VoiceCaptureResult | null> => {
    const activeCtrl = controller;
    if (!activeCtrl || phase === 'idle' || phase === 'stopping') {
      return null;
    }
    sessionId += 1;
    phase = 'stopping';
    stopClock();
    controller = null;
    startedAtMs = 0;
    liveLevel = 0;
    silenceAlert = false;
    emitState();

    let result: VoiceCaptureResult | null = null;
    try {
      result = await activeCtrl.stop();
      if (result) {
        captureBackend = result.captureBackend || null;
        capturePath = result.capturePath || capturePath;
        if (
          !activeIsSolo &&
          capturePath === 'clone' &&
          ((result.audioBlob?.size ?? 0) === 0 ||
            !result.sawAnySampleDelta ||
            (result.pcmMaxAbs ?? 0) <= 0.0005)
        ) {
          deviceNeedsCleanFreshMic = true;
        }
      }
    } finally {
      if (suspendedWebRtc) {
        // Brief iOS AVAudioSession settle wait (matching EchoArena) before re-attaching WebRTC
        await new Promise<void>((resolve) => {
          window.setTimeout(resolve, 250);
        });
      }
      restoreWebRtcIfNeeded();
      phase = 'idle';
      elapsedSec = result?.metrics.durationSec ?? 0;
      emitState();
    }
    return result;
  };

  const cancel = (reason = 'user_cancel') => {
    sessionId += 1;
    stopClock();
    const activeCtrl = controller;
    controller = null;
    startedAtMs = 0;
    elapsedSec = 0;
    liveLevel = 0;
    silenceAlert = false;
    lastCancelReason = reason;
    phase = 'idle';
    if (activeCtrl) {
      try {
        activeCtrl.cancel();
      } catch {
        // ignore cancel error
      }
    }
    restoreWebRtcIfNeeded();
    emitState();
  };

  return {
    getSnapshot,
    getLiveLevel: () => (phase === 'recording' ? controller?.getLiveLevel() ?? liveLevel : 0),
    isRecording: () => phase === 'recording',
    isStarting: () => phase === 'starting',
    start,
    stop,
    cancel,
  };
}
