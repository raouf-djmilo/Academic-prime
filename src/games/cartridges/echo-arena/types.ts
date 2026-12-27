// EchoArena Core Types — Simultaneous 2–4 Player Shadowing & Pronunciation Arena
// Shared by UI, client socket bridge, scoring engine, and clip bank.

export type EchoPhase =
  | 'PRELOAD'
  | 'LISTEN'
  | 'SPEAK'
  | 'AUDIT'
  | 'PODIUM'
  | 'FINISH';

export type EchoAccent = 'US' | 'UK';

export type EchoDisplayMode = 'progressive' | 'scripted' | 'blind';

export type EchoTotalRounds = 1 | 2 | 3 | 4 | 5 | 6;

export type EchoPlayerLiveStatus =
  | 'waiting'
  | 'preloading'
  | 'listening'
  | 'speaking'
  | 'uploading'
  | 'auditing'
  | 'done'
  | 'missed';

export interface EchoClip {
  id: string;
  level: 1 | 2 | 3 | 4 | 5 | 6;
  accent: EchoAccent;
  text: string;
  hardWords: string[];
  targetPhonemes: string[];
  refDurationSec: number;
  playbackRate: number;
  topic: string;
  r2Key: string;
}

export interface EchoMatchConfig {
  totalRounds: EchoTotalRounds;
  displayMode: EchoDisplayMode;
  accentFilter: 'mixed' | EchoAccent;
  r2BaseUrl?: string;
}

export interface EchoAxisScores {
  wordAccuracy: number; // 35%
  phonemeClarity: number; // 30%
  stressIntonation: number; // 20%
  rhythmPace: number; // 15%
}

export interface EchoAuditResult {
  overall: number; // 0..100 weighted total
  axes: EchoAxisScores;
  transcript: string;
  missedWords: string[];
  phonemeNote: string;
  engine: 'gemini-3.5-flash-lite' | 'local-gate' | 'missed' | 'unavailable';
  axesGraded?: boolean;
  nonEnglish?: boolean;
  tooQuiet?: boolean;
  durationSec: number;
  voicedMs: number;
}

export interface EchoRoundPlayerResult {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  status: 'done' | 'missed';
  score: number;
  axes: EchoAxisScores;
  axesGraded?: boolean;
  missedWords: string[];
  phonemeNote: string;
  transcript: string;
  rank: number; // 1..4
  clipDataUrl?: string; // Optional short in-memory #1 clip replay (Step 2 hook)
}

export interface EchoPlayerState {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  decorationUrl?: string;
  liveStatus: EchoPlayerLiveStatus;
  totalScore: number;
  roundScores: number[];
  lastRoundScore: number | null;
  connected: boolean;
}

export interface EchoRoomSnapshot {
  roomCode: string;
  roundIndex: number; // 1..totalRounds
  totalRounds: number;
  phase: EchoPhase;
  phaseStartedAt: number;
  phaseEndsAt: number;
  serverTime: number;
  clip: EchoClip;
  blindRound: boolean;
  players: EchoPlayerState[];
  roundResults: EchoRoundPlayerResult[];
  topClipAvailable?: boolean;
}

export const ECHO_PHASE_DURATIONS_MS = {
  PRELOAD: 2000,
  LISTEN_MIN: 5000,
  LISTEN_MAX: 7000,
  GUARD_GAP: 300, // Strict AVAudioSession separation before mic opens
  SPEAK_MIN: 7000,
  SPEAK_MAX: 10000,
  AUDIT_MAX: 7000, // Atomic gate cap while waiting for parallel grades
  PODIUM: 14000,
} as const;

export const ECHO_MAX_PLAYERS = 4;
export const ECHO_ALLOWED_ROUNDS: EchoTotalRounds[] = [1, 2, 3, 4, 5, 6];
export const ECHO_MIN_VOICED_MS = 400;
