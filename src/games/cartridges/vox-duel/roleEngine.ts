// Client TypeScript Types & Deterministic Role Engine (Revision 26.2)
// Mirrors tgcloud/lib/roleEngine.js with full static typing for VoxDuel.
import type { VoxLadderMode, VoxPaceMode, VoxRoleMode, VoxTotalRounds } from '../../core/types';
import type { TopicCard, VoxPhase } from './types';

export type RandomStrategy = 'balanced_bag' | 'guarded_streak' | 'pure';

export type RoleAssignmentReason =
  | 'opening_draw'
  | 'alternation_swap'
  | 'balanced_random'
  | 'streak_guard_flip';

export interface HalfTurnSpec {
  half: 1 | 2;
  role: 'asker' | 'answerer';
  actorId: string;
  viewerId: string;
  writeSec: number;
  speakSec: number;
}

export interface RoundAssignment {
  roundIndex: number;
  topicId: string;
  topicBeta?: number;
  challengeId?: string;
  challengeTier?: number;
  coinMultiplier?: number;
  askerUserId: string;
  answererUserId: string;
  reason: RoleAssignmentReason;
  halfTurns: [HalfTurnSpec, HalfTurnSpec];
}

export interface MatchManifest {
  matchId: string;
  roomCode: string;
  seed: number;
  seats: [string, string];
  totalRounds: VoxTotalRounds;
  roleMode: VoxRoleMode;
  randomStrategy: RandomStrategy;
  paceMode: VoxPaceMode;
  ladderMode?: VoxLadderMode;
  topicCategory?: string;
  customIdea?: string;
  customTopics?: Partial<TopicCard>[];
  customPreviewTitles?: string[];
  schedule: RoundAssignment[];
  createdAt: number;
}

export interface TurnCursor {
  matchEpoch: number;
  roundIndex: number;
  halfTurn: 1 | 2;
  phase: VoxPhase;
  activeActorId: string | null;
  viewerId: string | null;
  phaseStartedAt: number;
  phaseEndsAt: number;
}

export function getManifestRound(
  manifest: MatchManifest | null | undefined,
  roundIndex: number
): RoundAssignment | null {
  if (!manifest?.schedule?.length) return null;
  const idx = Math.max(0, Math.min(manifest.schedule.length - 1, Math.round(roundIndex) - 1));
  return manifest.schedule[idx] || null;
}

export function getManifestAskerId(
  manifest: MatchManifest | null | undefined,
  roundIndex: number
): string | null {
  return getManifestRound(manifest, roundIndex)?.askerUserId || null;
}

export function getManifestTopicId(
  manifest: MatchManifest | null | undefined,
  roundIndex: number
): string | null {
  return getManifestRound(manifest, roundIndex)?.topicId || null;
}

export function getManifestChallengeId(
  manifest: MatchManifest | null | undefined,
  roundIndex: number
): string | null {
  return getManifestRound(manifest, roundIndex)?.challengeId || null;
}
