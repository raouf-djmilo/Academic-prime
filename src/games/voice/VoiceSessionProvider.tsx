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
}

const VoiceSessionContext = createContext<VoiceSessionContextValue>({
  snapshot: INITIAL_SNAPSHOT,
  peerCount: 0,
  setMode: async () => {},
  setPttPressed: () => {},
  toggleSpeakerMuted: () => {},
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
  const peerIdsKey = peerUserIds.slice().sort().join(',');

  useEffect(() => {
    const engine = new WebRtcVoiceEngine({
      roomCode,
      currentUserId,
      onSnapshot: setSnapshot,
    });
    engineRef.current = engine;

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        engine.setPttPressed(false);
        if (engine.getSnapshot().mode === 'open') {
          engine.setMode('muted');
        }
      }
      engine.syncVisibility();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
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
    (listener: VoiceFrameListener) =>
      engineRef.current ? engineRef.current.subscribeVoiceFrames(listener) : () => {},
    [roomCode, currentUserId]
  );
  const sendDataMessage = useCallback(
    (payload: Record<string, unknown>) => engineRef.current?.sendDataMessage(payload) || false,
    []
  );
  const subscribeDataMessages = useCallback(
    (listener: VoiceDataListener) =>
      engineRef.current ? engineRef.current.subscribeDataMessages(listener) : () => {},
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

  const value = useMemo<VoiceSessionContextValue>(
    () => ({
      snapshot,
      peerCount: peerUserIds.length,
      setMode,
      setPttPressed,
      toggleSpeakerMuted,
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
    }),
    [
      snapshot,
      peerUserIds.length,
      setMode,
      setPttPressed,
      toggleSpeakerMuted,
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
    ]
  );

  return <VoiceSessionContext.Provider value={value}>{children}</VoiceSessionContext.Provider>;
}

export function useVoiceSession(): VoiceSessionContextValue {
  return useContext(VoiceSessionContext);
}
