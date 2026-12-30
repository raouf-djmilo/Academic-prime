// Pure Multi-Engine Game Platform Types (Revision 19B — zero React JSX except lazy component type)
import type { ComponentType } from 'react';
import type { UnitModule } from '../../types/ielts';

export type GameSkillTag = 'L' | 'R' | 'W' | 'S';
export type GameEngineType = 'react-2d' | 'three-3d' | 'rust-wasm';
export type GameNetworkMode = 'async-tgcloud' | 'realtime-go' | 'solo';
export type GameLifecycleStatus = 'live' | 'sandbox' | 'coming_soon';
export type GameRoomStatus = 'waiting' | 'active' | 'finished' | 'closed' | 'expired';
export type GameParticipantRole = 'host' | 'guest';
export type GameParticipantStatus = 'invited' | 'joined' | 'ready' | 'submitted';
export type InviteChannel = 'in_app' | 'bot_dm';
export type InviteStatus = 'pending' | 'accepted' | 'declined' | 'expired';

export type RankTier = 'Bronze' | 'Silver' | 'Gold' | 'Platinum' | 'Diamond' | 'Master';
export type PresenceStatus = 'online' | 'in_room' | 'away' | 'offline';

export interface PlayerIdentityCard {
  userId: string;
  displayName: string;
  username?: string;
  avatarUrl?: string;
  arcadeXp: number;
  tokens: number;
  rankTier: RankTier;
  wins: number;
  losses: number;
  isOnline: boolean;
  presenceStatus?: PresenceStatus;
}

export interface GamePlayerIdentity {
  telegramId: string;
  displayName: string;
  username?: string;
  photoUrl?: string;
}

export interface GameParticipant {
  userId: string;
  displayName: string;
  username?: string;
  photoUrl?: string;
  avatarUrl?: string;
  arcadeXp?: number;
  tokens?: number;
  rankTier?: RankTier;
  wins?: number;
  losses?: number;
  isOnline?: boolean;
  presenceStatus?: PresenceStatus;
  lastSeenAt?: number;
  profileCardTheme?: string;
  cardSlots?: {
    avatarDeco?: string;
    nameplate?: string;
    cardCrown?: string;
    backdrop?: string;
  };
  role: GameParticipantRole;
  status: GameParticipantStatus;
  score: number;
  timeMs: number;
  accuracyPct: number;
  payload: Record<string, unknown>;
  readyConfigVersion?: number;
  submittedAt: number | null;
}

export type ServerMatchPhase =
  | 'LOBBY_READY'
  | 'ROUND_INTRO'
  | 'ASKER_TURN'
  | 'ASKER_RESULT'
  | 'ANSWERER_TURN'
  | 'ANSWERER_RESULT'
  | 'ROUND_SUMMARY'
  | 'MATCH_FINISH';

export interface ServerMatchTurnSummary {
  role: 'asker' | 'answerer';
  timedOut?: boolean;
  overallScore: number;
  writeScore: number;
  speakScore: number;
  topicScore?: number;
  qaMatchScore?: number;
  voiceMatchPct: number;
  wpm: number;
  qualityLevel?: number;
  transcript?: string;
  suggestedUpgrade?: string;
  writtenText?: string;
  note?: string;
  shareBreakdown?: boolean;
  sharedByOwner?: boolean;
  auditJson?: Record<string, unknown> | null;
  updatedAt?: number;
}

export interface ServerMatchState {
  seq: number;
  roundIndex: number;
  totalRounds: number;
  phase: ServerMatchPhase;
  phaseStartedAt: number;
  phaseEndsAt: number;
  askerId: string;
  answererId: string;
  topicId: string;
  challengeId: string;
  challengeTier: number;
  lockedQuestion: string;
  questionSource?: 'player' | 'backup';
  questionQuality?: 'valid' | 'weak' | 'backup';
  askerTurn: ServerMatchTurnSummary | null;
  answererTurn: ServerMatchTurnSummary | null;
  askerSubStep?: 'write' | 'speak' | 'audit';
  answererSubStep?: 'write' | 'speak' | 'audit';
  resultExtended?: boolean;
  readyUserIds: string[];
  roundHistory: Array<Record<string, unknown>>;
  paused?: boolean;
  pausedByUserId?: string | null;
  pausedByName?: string | null;
  pausedAt?: number;
  pauseRemainingMs?: number;
  updatedAt: number;
}

export interface GameRoomRecord {
  roomCode: string;
  gameId: string;
  hostUserId: string;
  networkMode: 'async' | 'realtime';
  status: GameRoomStatus;
  hostDisconnected?: boolean;
  seed: number;
  config: Record<string, unknown>;
  matchState?: ServerMatchState | null;
  rematchOffer?: {
    roomCode: string;
    byUserId: string;
    byName?: string;
    expiresAt?: number;
  } | null;
  rematchDeclinedBy?: string | null;
  realtimeEndpoint: string | null;
  expiresAt: number;
  createdAt: number;
  participants: GameParticipant[];
  inviteUrl: string;
}

export interface FriendPresence {
  telegramId: string;
  displayName: string;
  username?: string;
  photoUrl?: string;
  avatarUrl?: string;
  source: 'invite_link' | 'match' | 'username' | 'friend_request';
  matchesPlayed: number;
  lastPlayedAt: number;
  createdAt: number;
  arcadeXp: number;
  tokens: number;
  rankTier: RankTier;
  wins?: number;
  losses?: number;
  lastSeenAt: number;
  isOnline: boolean;
  presenceStatus?: PresenceStatus;
  inRoomCode?: string | null;
  profileCardTheme?: string;
  roomCardTheme?: string;
  avatarFrame?: string;
  cardSlots?: {
    avatarDeco?: string;
    nameplate?: string;
    cardCrown?: string;
    backdrop?: string;
  };
}

export interface FriendRequestPeer {
  userId: string;
  displayName: string;
  username?: string;
  avatarUrl?: string;
  arcadeXp: number;
  tokens: number;
  rankTier: RankTier;
  profileCardTheme?: string;
  avatarFrame?: string;
  cardSlots?: {
    avatarDeco?: string;
    nameplate?: string;
    cardCrown?: string;
    backdrop?: string;
  };
}

export interface FriendRequestItem {
  requestId: string;
  direction: 'incoming' | 'outgoing';
  status: 'pending' | 'accepted' | 'declined';
  createdAt: number;
  peer: FriendRequestPeer;
}

export type FriendRelationshipState =
  | 'self'
  | 'none'
  | 'pending_in'
  | 'pending_out'
  | 'friends'
  | 'declined_cooldown';

export interface PublicPlayerProfile {
  userId: string;
  displayName: string;
  username?: string;
  avatarUrl?: string;
  rankTier: RankTier;
  tokens: number;
  arcadeXp: number;
  wins: number;
  losses: number;
  bestWinStreak: number;
  estimatedBand?: number;
  memberSince: number;
  isOnline: boolean;
  presenceStatus?: PresenceStatus;
  inRoomCode?: string | null;
  relationship: FriendRelationshipState;
  requestId?: string | null;
  cooldownUntil?: number | null;
  materialized?: boolean;
  profileCardTheme?: string;
  avatarFrame?: string;
  cardSlots?: {
    avatarDeco?: string;
    nameplate?: string;
    cardCrown?: string;
    backdrop?: string;
  };
}

export interface FriendSearchResult extends PublicPlayerProfile {
  score?: number;
}

export interface GameInvite {
  inviteId: string;
  roomCode: string;
  gameId: string;
  isRematch?: boolean;
  oldRoomCode?: string;
  hostUserId: string;
  hostDisplayName: string;
  hostUsername?: string;
  hostPhotoUrl?: string;
  hostAvatarUrl?: string;
  hostArcadeXp?: number;
  hostTokens?: number;
  hostRankTier?: RankTier;
  hostCardTheme?: string;
  hostAvatarFrame?: string;
  hostCardSlots?: {
    avatarDeco?: string;
    nameplate?: string;
    cardCrown?: string;
    backdrop?: string;
  };
  targetUserId: string;
  channel: InviteChannel;
  status: InviteStatus;
  ackedAt: number | null;
  expiresAt: number;
  createdAt: number;
}

export type VoxTotalRounds = 1 | 2 | 3 | 4 | 6;
export type VoxRoleMode = 'one_by_one' | 'random';
export type VoxPaceMode = 'classic' | 'blitz';
export type VoxLadderMode = 'relaxed' | 'standard' | 'pro';

export type VoxTopicCategory =
  | 'all'
  | 'Daily Life'
  | 'Work & Career'
  | 'Education & Study'
  | 'Tech & AI'
  | 'Travel & Culture'
  | 'Health & Mind'
  | 'Society & Ethics'
  | 'Money & Choices'
  | 'Nature & Climate'
  | 'Arts & Media';

export interface VoxDuelMatchConfig {
  totalRounds: VoxTotalRounds;
  roleMode: VoxRoleMode;
  paceMode: VoxPaceMode;
  ladderMode?: VoxLadderMode;
  topicCategory?: VoxTopicCategory;
  customIdea?: string;
  roomTier?: 'silver' | 'gold';
  configVersion?: number;
  updatedAt?: number;
  configUpdatedAt?: number;
  configUpdatedBy?: string;
}

export interface MatchRoundPayload {
  round: number;
  topicId?: string;
  topicTitle: string;
  askerUserId: string;
  answererUserId: string;
  askerScore: number;
  answererScore: number;
  askerAccuracy?: number;
  answererAccuracy?: number;
  askerWpm?: number;
  answererWpm?: number;
  askerSkills?: { failedSkills: string[]; passedSkills: string[] };
  answererSkills?: { failedSkills: string[]; passedSkills: string[] };
  challengeId?: string;
  challengeTier?: number;
  challengeClearedCount?: number;
  challengeCoinMultiplier?: number;
  questionText: string;
  answerText: string;
}

export interface WeakestSkillInfo {
  skillKey: string;
  label: string;
  tip: string;
  pRecall: number;
  halfLifeHours: number;
  rightCount: number;
  wrongCount: number;
}

export interface GhostTapePayload {
  topicId: string;
  paceMode: VoxPaceMode;
  asker: {
    questionClean: string;
    writeMs: number;
    speakMs: number;
    score: number;
    wpm: number;
    typingCurve: number[];
  };
  answerer: {
    answerClean: string;
    writeMs: number;
    speakMs: number;
    score: number;
    wpm: number;
  };
}

export interface GhostTapeRecord {
  tapeId: string;
  ownerUserId: string;
  ownerDisplayName: string;
  ownerUsername?: string;
  ownerAvatarUrl?: string;
  ownerEstimatedBand: number;
  isBuiltIn?: boolean;
  topicId: string;
  topicTitle: string;
  paceMode: VoxPaceMode;
  askerScore: number;
  answererScore: number;
  totalScore: number;
  createdAt: number;
  payload: GhostTapePayload;
}

export interface GhostDuelSettlementResult {
  ok: boolean;
  alreadySettled?: boolean;
  outcome: 'win' | 'loss' | 'draw';
  myTotal: number;
  ghostTotal: number;
  tokensAwarded: number;
  xpAwarded: number;
  capped?: boolean;
  dailyRemaining?: number;
  prevBand?: number;
  estimatedBand?: number;
  bandDelta?: number;
  gameProfile?: GameProfile;
  error?: string;
}

export interface MatchSettlementResult {
  ok: boolean;
  alreadySettled?: boolean;
  soloMode?: boolean;
  matchId?: string;
  roomCode: string;
  winnerUserId?: string | null;
  player1Id?: string;
  player2Id?: string;
  player1Total?: number;
  player2Total?: number;
  tokensAwarded: number;
  xpAwarded: number;
  p1TokensAwarded?: number;
  p2TokensAwarded?: number;
  p1XpAwarded?: number;
  p2XpAwarded?: number;
  prevBand?: number;
  estimatedBand?: number;
  bandDelta?: number;
  roundsCount?: number;
  settledAt?: number;
  gameProfile?: GameProfile;
  error?: string;
}

export interface GameProfile {
  arcadeXp: number;
  tokens: number;
  rankTier: RankTier;
  wins: number;
  losses: number;
  draws: number;
  winStreak: number;
  bestWinStreak: number;
  matchesPlayed?: number;
  soloSessions?: number;
  roundsPlayed?: number;
  avgAccuracy?: number;
  avgWpm?: number;
  skillTheta?: number;
  estimatedBand?: number;
  weakestSkill?: WeakestSkillInfo | null;
  perGameRatings: Record<string, number>;
  updatedAt: number;
}

export interface GameMatchSummary {
  score: number;
  timeMs: number;
  accuracyPct: number;
  missedWords?: string[];
  details?: Record<string, unknown>;
  soloMode?: boolean;
}

export interface GameAudioBridge {
  stopAll: () => void;
  playTone: (frequencyHz: number, durationMs?: number) => void;
  isMicSupported: () => boolean;
}

export interface GameLexiconBridge {
  saveWordsToSrs: (lemmas: string[]) => number;
  findUnitVocab: (lemma: string) => UnitModule['guidebookVocab'][number] | null;
}

export interface GameRealtimeSocket {
  send: (event: string, payload?: Record<string, unknown>) => void;
  on: (event: string, cb: (payload: unknown) => void) => () => void;
  close: () => void;
}

export interface GameTransportBridge {
  mode: GameNetworkMode;
  roomCode: string;
  submitResult: (summary: GameMatchSummary) => Promise<{
    ok: boolean;
    room?: GameRoomRecord;
    winnerUserId?: string | null;
    gameProfile?: GameProfile;
  }>;
  refreshRoom: () => Promise<GameRoomRecord | null>;
  connectRealtime?: (endpoint: string) => Promise<GameRealtimeSocket>;
}

export interface GameHostSDK {
  currentUser: GamePlayerIdentity;
  room: GameRoomRecord;
  audio: GameAudioBridge;
  lexicon: GameLexiconBridge;
  transport: GameTransportBridge;
  onComplete: (summary: GameMatchSummary) => Promise<void>;
  onProfileUpdated?: (profile: GameProfile) => void;
  onRematchSameRules?: () => void;
  onExit: () => void;
  registerCleanup: (fn: () => void) => void;
}

export interface GameCartridgeProps {
  sdk: GameHostSDK;
}

export type GameCartridgeComponent = ComponentType<GameCartridgeProps>;

export interface GameManifest {
  id: string;
  title: string;
  tagline: string;
  purpose: string;
  skills: GameSkillTag[];
  engine: GameEngineType;
  networkMode: GameNetworkMode;
  status: GameLifecycleStatus;
  minPlayers: number;
  maxPlayers: number;
  estimatedSec: number;
  assetBudgetMb: number;
  accentColor: string;
  accentLip: string;
  accentBg: string;
  iconImageUrl?: string;
  loader?: () => Promise<{ default: GameCartridgeComponent }>;
}
