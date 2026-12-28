// EchoArena Core Types — Simultaneous 2–4 Player 100% Audio-Only Shadowing Arena
// Shared by UI, client socket bridge, scoring engine, and zero-text public clip manifest.

export type EchoPhase =
  | 'PRELOAD'
  | 'LISTEN'
  | 'SPEAK'
  | 'AUDIT'
  | 'PODIUM'
  | 'FINISH';

export type EchoAccent = 'US' | 'UK';

export type EchoDifficulty = 'normal' | 'pro';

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

export type EchoPlayerActivity = 'listening_again' | 'recording' | 'grading' | 'submitted';

/** Strictly client-safe metadata (ZERO sentence text, ZERO hardWords, ZERO IPA). */
export interface EchoClip {
  id: string;
  sentenceId: string;
  level: 1 | 2 | 3 | 4 | 5 | 6;
  accent: EchoAccent;
  refDurationSec: number;
  sizeBytes: number;
  ambient: boolean;
  playbackRate: number;
  r2Key: string;
}

export interface EchoWordTip {
  word: string;
  tip: string; // <= 5 words, simple English, zero IPA
}

export interface EchoMatchConfig {
  totalRounds: EchoTotalRounds;
  difficulty: EchoDifficulty;
  displayMode: EchoDisplayMode;
  accentFilter: 'mixed' | EchoAccent;
  r2BaseUrl?: string;
}

export interface EchoAxisScores {
  wordAccuracy: number; // 35% (deterministic LCS)
  phonemeClarity: number; // 30% (Gemini)
  stressIntonation: number; // 20% (Gemini)
  rhythmPace: number; // 15% (deterministic ratio)
}

export type EchoErrorCategory = 'ending' | 'consonant' | 'vowel' | 'stress' | 'listening';
export type EchoBand = 'native_like' | 'clear' | 'understandable' | 'needs_clarity' | 'missed';

export interface EchoAlignedWord {
  target: string;
  spoken: string;
  status: 'exact' | 'near_miss' | 'missed' | 'extra';
  errorType?: EchoErrorCategory;
  tip?: string;
}

export interface EchoAuditResult {
  overall: number; // 0..100 weighted total
  axes: EchoAxisScores;
  contentGate?: number;
  band?: EchoBand;
  bandLabel?: string;
  alignment?: EchoAlignedWord[];
  topErrorCategory?: EchoErrorCategory | null;
  coachSummary?: string;
  referenceText?: string;
  transcript: string;
  heardText?: string;
  detectedLang?: string;
  asrEngine?: 'whisper' | 'gemini-blind' | 'local-gate';
  rejectReason?: 'no_speech' | 'non_english' | 'off_topic';
  missedWords: string[];
  wordTips: EchoWordTip[];
  phonemeNote: string;
  engine: 'gemini-3.5-flash-lite' | 'local-gate' | 'missed' | 'unavailable';
  axesGraded?: boolean;
  nonEnglish?: boolean;
  tooQuiet?: boolean;
  replayUsed?: boolean;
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
  wordTips?: EchoWordTip[];
  phonemeNote: string;
  transcript: string;
  heardText?: string;
  detectedLang?: string;
  asrEngine?: 'whisper' | 'gemini-blind' | 'local-gate';
  rejectReason?: 'no_speech' | 'non_english' | 'off_topic';
  band?: EchoBand;
  bandLabel?: string;
  alignment?: EchoAlignedWord[];
  topErrorCategory?: EchoErrorCategory | null;
  coachSummary?: string;
  rank: number; // 1..4
  replayUsed?: boolean;
  clipMime?: string;
  clipDataUrl?: string;
}

export interface EchoSettlementTicket {
  matchId: string;
  userId: string;
  rank: number;
  playerCount: number;
  roundsCompleted: number;
  totalRounds: number;
  difficulty: EchoDifficulty;
  avgScore: number;
  avgWordAcc: number;
  avgStress: number;
  avgRhythm: number;
  exp: number;
  sig: string;
}

export interface EchoSettlementOutcome {
  ok: boolean;
  alreadySettled?: boolean;
  tokensAwarded: number;
  xpAwarded: number;
  bonusLabel: string;
  guidanceMessage?: string;
  blockedReason?: string | null;
  errorCode?: string | null;
}

export interface EchoPlayerState {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  decorationUrl?: string;
  nameplateUrl?: string;
  profileCardTheme?: string;
  cardSlots?: {
    avatarDeco?: string;
    nameplate?: string;
    cardCrown?: string;
    backdrop?: string;
  };
  liveStatus: EchoPlayerLiveStatus;
  activity?: EchoPlayerActivity;
  preloadReady?: boolean;
  totalScore: number;
  roundScores: number[];
  lastRoundScore: number | null;
  roundsCompleted?: number;
  wordAccSum?: number;
  stressSum?: number;
  rhythmSum?: number;
  gradedCount?: number;
  connected: boolean;
}

export const ECHO_PHASE_DURATIONS_MS = {
  PRELOAD: 5000, // 5.0s Sync Barrier so all players start LISTEN together
  FOCUS_NORMAL: 5000, // 5 -> 4 -> 3 -> 2 -> 1 breathing focus countdown before audio in Normal
  FOCUS_PRO: 3000, // 3 -> 2 -> 1 crisp focus countdown before audio in Pro
  LISTEN_BREATH_GAP: 1200, // Calm 1.2s pause after native clip finishes before Your Turn
  LISTEN_GAP: 600,
  GUARD_GAP: 400, // Hard Audio Reset 400ms before mic opens / after stopping recorder
  REPLAY_GAP: 400, // 400ms separation after Listen Again / 1x Replay before mic opens
  SPEAK_MIN: 6000,
  SPEAK_MAX: 12000, // Local recording cap: Normal 8..12s, Pro 6..10s (under vox-audit 14s max)
  PHASE_SPEAK_NORMAL_MIN: 20000,
  PHASE_SPEAK_NORMAL_MAX: 32000, // Normal Squad window: >=20s scaling up with clip duration
  PHASE_SPEAK_PRO_MIN: 14000,
  PHASE_SPEAK_PRO_MAX: 22000, // Pro Squad window: calculated ~10s prep + recording
  AUDIT_MAX: 15000, // 15s covers Whisper cold start + Gemini audit for 2-4P Squad without false Missed
  PODIUM: 22000, // 22s comfortable Squad review & Round MVP window (Solo has no forced timer)
} as const;

export const ECHO_MAX_PLAYERS = 4;
export const ECHO_ALLOWED_ROUNDS: EchoTotalRounds[] = [1, 2, 3, 4, 5, 6];
export const ECHO_MIN_VOICED_MS = 400;
