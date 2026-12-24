// Continuous Lobby-to-Game Voice Session Provider (Revision 20C)
// Auto-connects receive-only WebRTC link when 2+ players share a room so listeners hear immediately.
// Exposes zero-rerender 120 FPS voice frame subscription alongside discrete session state.
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { WebRtcVoiceEngine, type VoiceFrameListener } from './webrtcEngine';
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
};

interface VoiceSessionContextValue {
  snapshot: VoiceSessionSnapshot;
  setMode: (mode: VoiceMode) => Promise<void>;
  setPttPressed: (pressed: boolean) => void;
  toggleSpeakerMuted: () => void;
  unlockAudio: () => void;
  setListeningClipActive: (active: boolean) => void;
  isUserSpeaking: (userId: string) => boolean;
  getUserEnergy: (userId: string) => number;
  getLocalMicLevel: () => number;
  getRemoteSpeakerLevel: () => number;
  getPeerLevel: (userId: string) => number;
  subscribeVoiceFrames: (listener: VoiceFrameListener) => () => void;
}

const VoiceSessionContext = createContext<VoiceSessionContextValue>({
  snapshot: INITIAL_SNAPSHOT,
  setMode: async () => {},
  setPttPressed: () => {},
  toggleSpeakerMuted: () => {},
  unlockAudio: () => {},
  setListeningClipActive: () => {},
  isUserSpeaking: () => false,
  getUserEnergy: () => 0,
  getLocalMicLevel: () => 0,
  getRemoteSpeakerLevel: () => 0,
  getPeerLevel: () => 0,
  subscribeVoiceFrames: () => () => {},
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

  // Auto-connect receive-only signaling whenever a peer is present in the room!
  useEffect(() => {
    if (engineRef.current && peerUserIds.length > 0) {
      engineRef.current.ensureSignaling(peerUserIds).catch(() => {});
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

  const value = useMemo<VoiceSessionContextValue>(
    () => ({
      snapshot,
      setMode,
      setPttPressed,
      toggleSpeakerMuted,
      unlockAudio,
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
    }),
    [
      snapshot,
      setMode,
      setPttPressed,
      toggleSpeakerMuted,
      unlockAudio,
      setListeningClipActive,
      currentUserId,
      getLocalMicLevel,
      getRemoteSpeakerLevel,
      getPeerLevel,
      subscribeVoiceFrames,
    ]
  );

  return <VoiceSessionContext.Provider value={value}>{children}</VoiceSessionContext.Provider>;
}

export function useVoiceSession(): VoiceSessionContextValue {
  return useContext(VoiceSessionContext);
}
