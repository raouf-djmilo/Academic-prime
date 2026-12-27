// Continuous Lobby-to-Game Voice Session Provider (Revision 21)
// Auto-connects receive-only WebRTC link when 2+ players share a room, supports dynamic TURN,
// and exposes retryConnection + live diagnostics for the compact status badge.
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  WebRtcVoiceEngine,
  type VoiceDataListener,
  type VoiceFrameListener,
} from './webrtcEngine';
import type { VoiceMode, VoiceSessionSnapshot } from './voiceTypes';

const INITIAL_SNAPSHOT: VoiceSessionSnapshot = {
  connectionState: 'idle',
  mode: 'muted',
  speakerMuted: false,
  pttPressed: false,
  micAutoPaused: false,
  localEnergy: 0,
  localSpeaking: false,
  remotePeers: {},
  peerConnectedCount: 0,
  rttMs: null,
  jitterMs: 0,
  audioDuckGain: 1,
  errorHint: null,
  signalingMode: 'local',
  diagnostics: {
    iceState: 'new',
    pcState: 'new',
    signalOk: true,
    signalError: null,
    candidatesSent: 0,
    candidatesReceived: 0,
    offersSent: 0,
    offersReceived: 0,
    hasRelayCandidate: false,
    hasTurnConfigured: false,
    lastSignalAt: null,
  },
};

interface VoiceSessionContextValue {
  snapshot: VoiceSessionSnapshot;
  peerCount: number;
  setMode: (mode: VoiceMode) => Promise<void>;
  setPttPressed: (pressed: boolean) => void;
  toggleSpeakerMuted: () => void;
  toggleSpeakerOutputRoute: () => void;
  unlockAudio: () => void;
  retryConnection: () => Promise<void>;
  setListeningClipActive: (active: boolean) => void;
  isUserSpeaking: (userId: string) => boolean;
  getUserEnergy: (userId: string) => number;
  getLocalMicLevel: () => number;
  getRemoteSpeakerLevel: () => number;
  getPeerLevel: (userId: string) => number;
  subscribeVoiceFrames: (listener: VoiceFrameListener) => () => void;
  sendDataMessage: (payload: Record<string, unknown>) => boolean;
  subscribeDataMessages: (listener: VoiceDataListener) => () => void;
  isDataChannelOpen: () => boolean;
  cloneLocalMicTrack: () => MediaStreamTrack | null;
  suspendLocalMicForCapture: () => Promise<void>;
  resumeLocalMicAfterCapture: () => Promise<void>;
}

const VoiceSessionContext = createContext<VoiceSessionContextValue>({
  snapshot: INITIAL_SNAPSHOT,
  peerCount: 0,
  setMode: async () => {},
  setPttPressed: () => {},
  toggleSpeakerMuted: () => {},
  toggleSpeakerOutputRoute: () => {},
  unlockAudio: () => {},
  retryConnection: async () => {},
  setListeningClipActive: () => {},
  isUserSpeaking: () => false,
  getUserEnergy: () => 0,
  getLocalMicLevel: () => 0,
  getRemoteSpeakerLevel: () => 0,
  getPeerLevel: () => 0,
  subscribeVoiceFrames: () => () => {},
  sendDataMessage: () => false,
  subscribeDataMessages: () => () => {},
  isDataChannelOpen: () => false,
  cloneLocalMicTrack: () => null,
  suspendLocalMicForCapture: async () => {},
  resumeLocalMicAfterCapture: async () => {},
});

interface VoiceSessionProviderProps {
  roomCode: string;
  currentUserId: string;
  peerUserIds: string[];
  children: React.ReactNode;
}

export function VoiceSessionProvider({
  roomCode,
  currentUserId,
  peerUserIds,
  children,
}: VoiceSessionProviderProps) {
  const [snapshot, setSnapshot] = useState<VoiceSessionSnapshot>(INITIAL_SNAPSHOT);
  const engineRef = useRef<WebRtcVoiceEngine | null>(null);
  // Queue listeners registered by child effects (e.g. VoiceGlassDock for Guest!) before engine mounts
  const pendingFrameListenersRef = useRef<Set<VoiceFrameListener>>(new Set());
  const pendingDataListenersRef = useRef<Set<VoiceDataListener>>(new Set());
  const peerIdsKey = peerUserIds.slice().sort().join(',');

  useEffect(() => {
    const engine = new WebRtcVoiceEngine({
      roomCode,
      currentUserId,
      onSnapshot: setSnapshot,
    });
    engineRef.current = engine;

    const frameUnsubs: Array<() => void> = [];
    for (const listener of pendingFrameListenersRef.current) {
      frameUnsubs.push(engine.subscribeVoiceFrames(listener));
    }
    const dataUnsubs: Array<() => void> = [];
    for (const listener of pendingDataListenersRef.current) {
      dataUnsubs.push(engine.subscribeDataMessages(listener));
    }

    let hideMuteTimer: number | null = null;
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        engine.setPttPressed(false);
        if (hideMuteTimer !== null) window.clearTimeout(hideMuteTimer);
        // 1.5s grace avoids silently muting Player 2 on brief notification/Control Center glances
        hideMuteTimer = window.setTimeout(() => {
          hideMuteTimer = null;
          if (document.visibilityState === 'hidden' && engine.getSnapshot().mode === 'open') {
            engine.setMode('muted');
            engine.markMicAutoPaused(true);
          }
        }, 1500);
      } else if (hideMuteTimer !== null) {
        window.clearTimeout(hideMuteTimer);
        hideMuteTimer = null;
      }
      engine.syncVisibility();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      if (hideMuteTimer !== null) window.clearTimeout(hideMuteTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
      for (const u of frameUnsubs) u();
      for (const u of dataUnsubs) u();
      engine.dispose();
      engineRef.current = null;
      setSnapshot(INITIAL_SNAPSHOT);
    };
  }, [roomCode, currentUserId]);

  useEffect(() => {
    if (engineRef.current) {
      if (peerUserIds.length > 0) {
        engineRef.current.ensureSignaling(peerUserIds).catch(() => {});
      } else {
        engineRef.current.syncPeers([]).catch(() => {});
      }
    }
  }, [peerIdsKey, roomCode, currentUserId]);

  const setMode = useCallback(
    async (mode: VoiceMode) => {
      await engineRef.current?.setMode(mode, peerUserIds);
    },
    [peerIdsKey]
  );

  const setPttPressed = useCallback((pressed: boolean) => {
    engineRef.current?.setPttPressed(pressed);
  }, []);

  const toggleSpeakerMuted = useCallback(() => {
    engineRef.current?.toggleSpeakerMuted();
  }, []);

  const toggleSpeakerOutputRoute = useCallback(() => {
    engineRef.current?.toggleSpeakerOutputRoute();
  }, []);

  const unlockAudio = useCallback(() => {
    engineRef.current?.unlockAudio();
  }, []);

  const retryConnection = useCallback(async () => {
    await engineRef.current?.retryConnection();
  }, []);

  const setListeningClipActive = useCallback((active: boolean) => {
    engineRef.current?.setListeningClipActive(active);
  }, []);

  const getLocalMicLevel = useCallback(() => engineRef.current?.getLocalMicLevel() || 0, []);
  const getRemoteSpeakerLevel = useCallback(
    () => engineRef.current?.getRemoteSpeakerLevel() || 0,
    []
  );
  const getPeerLevel = useCallback(
    (userId: string) => engineRef.current?.getPeerLevel(userId) || 0,
    []
  );
  const subscribeVoiceFrames = useCallback(
    (listener: VoiceFrameListener) => {
      if (engineRef.current) {
        return engineRef.current.subscribeVoiceFrames(listener);
      }
      pendingFrameListenersRef.current.add(listener);
      return () => {
        pendingFrameListenersRef.current.delete(listener);
      };
    },
    [roomCode, currentUserId]
  );
  const sendDataMessage = useCallback(
    (payload: Record<string, unknown>) => engineRef.current?.sendDataMessage(payload) || false,
    []
  );
  const subscribeDataMessages = useCallback(
    (listener: VoiceDataListener) => {
      if (engineRef.current) {
        return engineRef.current.subscribeDataMessages(listener);
      }
      pendingDataListenersRef.current.add(listener);
      return () => {
        pendingDataListenersRef.current.delete(listener);
      };
    },
    [roomCode, currentUserId]
  );
  const isDataChannelOpen = useCallback(
    () => engineRef.current?.isDataChannelOpen() || false,
    []
  );
  const cloneLocalMicTrack = useCallback(
    () => engineRef.current?.cloneLocalMicTrack() || null,
    []
  );
  const suspendLocalMicForCapture = useCallback(
    async () => {
      await engineRef.current?.suspendLocalMicForCapture();
    },
    []
  );
  const resumeLocalMicAfterCapture = useCallback(
    async () => {
      await engineRef.current?.resumeLocalMicAfterCapture();
    },
    []
  );

  const value = useMemo<VoiceSessionContextValue>(
    () => ({
      snapshot,
      peerCount: peerUserIds.length,
      setMode,
      setPttPressed,
      toggleSpeakerMuted,
      toggleSpeakerOutputRoute,
      unlockAudio,
      retryConnection,
      setListeningClipActive,
      isUserSpeaking: (userId: string) =>
        userId === currentUserId
          ? snapshot.localSpeaking
          : Boolean(snapshot.remotePeers[userId]?.isSpeaking),
      getUserEnergy: (userId: string) =>
        userId === currentUserId
          ? engineRef.current?.getLocalMicLevel() || 0
          : engineRef.current?.getPeerLevel(userId) || 0,
      getLocalMicLevel,
      getRemoteSpeakerLevel,
      getPeerLevel,
      subscribeVoiceFrames,
      sendDataMessage,
      subscribeDataMessages,
      isDataChannelOpen,
      cloneLocalMicTrack,
      suspendLocalMicForCapture,
      resumeLocalMicAfterCapture,
    }),
    [
      snapshot,
      peerUserIds.length,
      setMode,
      setPttPressed,
      toggleSpeakerMuted,
      toggleSpeakerOutputRoute,
      unlockAudio,
      retryConnection,
      setListeningClipActive,
      currentUserId,
      getLocalMicLevel,
      getRemoteSpeakerLevel,
      getPeerLevel,
      subscribeVoiceFrames,
      sendDataMessage,
      subscribeDataMessages,
      isDataChannelOpen,
      cloneLocalMicTrack,
      suspendLocalMicForCapture,
      resumeLocalMicAfterCapture,
    ]
  );

  return <VoiceSessionContext.Provider value={value}>{children}</VoiceSessionContext.Provider>;
}

export function useVoiceSession(): VoiceSessionContextValue {
  return useContext(VoiceSessionContext);
}
