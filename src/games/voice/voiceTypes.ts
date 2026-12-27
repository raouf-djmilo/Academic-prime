// Pure Types for Continuous Lobby-to-Game WebRTC Voice Chat (Revision 20A)

export type VoiceMode = 'muted' | 'open' | 'ptt';

export type VoiceConnectionState =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'permission_denied'
  | 'unsupported'
  | 'error';

export type VoiceSignalType = 'ready' | 'offer' | 'answer' | 'ice' | 'leave';

export interface VoiceSignalPacket {
  signalId?: string;
  roomCode: string;
  senderUserId: string;
  targetUserId: string;
  signalType: VoiceSignalType;
  data: Record<string, unknown>;
  createdAt?: number;
}

export interface PeerVoiceSnapshot {
  userId: string;
  energy: number; // EWMA normalized [0..1]
  isSpeaking: boolean;
  connected: boolean;
}

export interface VoiceIceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface VoiceDiagnostics {
  iceState: string;
  pcState: string;
  signalOk: boolean;
  signalError: string | null;
  candidatesSent: number;
  candidatesReceived: number;
  offersSent: number;
  offersReceived: number;
  hasRelayCandidate: boolean;
  hasTurnConfigured: boolean;
  lastSignalAt: number | null;
  transportState?: string;
  audioCtxState?: string;
  audioPaused?: boolean;
  txBytes?: number;
  rxBytes?: number;
  txDir?: string;
  txCount?: number;
  speakerRoute?: 'html_audio' | 'web_audio';
  lastError?: string | null;
}

export interface VoiceStatusBadgeInfo {
  visible: boolean;
  tone: 'info' | 'warning' | 'error';
  label: string;
  detail?: string;
  canRetry?: boolean;
}

export interface VoiceSessionSnapshot {
  connectionState: VoiceConnectionState;
  mode: VoiceMode;
  speakerMuted: boolean;
  pttPressed: boolean;
  micAutoPaused?: boolean;
  voiceIdlePaused?: boolean;
  localEnergy: number;
  localSpeaking: boolean;
  remotePeers: Record<string, PeerVoiceSnapshot>;
  peerConnectedCount: number;
  rttMs: number | null;
  jitterMs: number;
  audioDuckGain: number;
  errorHint: string | null;
  signalingMode: 'go_ws' | 'edge_ws' | 'tgcloud_relay' | 'local';
  diagnostics: VoiceDiagnostics;
}

