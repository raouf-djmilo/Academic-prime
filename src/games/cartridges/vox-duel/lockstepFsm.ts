// Pure Lockstep Single-Writer Turn-Authority FSM for VoxDuel 1v1 (Revision 26 Step 4)
// Guarantees that at ANY millisecond in a 1v1 match, AT MOST ONE player can edit/record.
// Zero React/DOM dependencies — safely tested in Node via scripts/verify_phase_a.ts.
import type { VoxPhase, VoxRoundScore } from './types';

export const VERDICT_HOLD_MS = 60_000;
export const ROUND_CLASH_MS = 5000;
export const WATCHER_TIMEOUT_GRACE_MS = 4000;

export interface LockstepStateSnapshot {
  matchEpoch: number;
  round: number;
  phase: VoxPhase;
  activeUserId: string | null;
  topicId: string;
  askerUserId: string;
  answererUserId: string;
  questionText?: string;
  answerText?: string;
  roundStartedAt?: number;
  phaseEndsAt: number;
  askerScore?: number;
  answererScore?: number;
  updatedBy?: string;
  updatedAt?: number;
}

export function resolveActiveUserId(
  phase: VoxPhase,
  askerUserId: string,
  answererUserId: string
): string | null {
  switch (phase) {
    case 'ASKER_WRITE':
    case 'ASKER_SPEAK':
    case 'ASKER_AUDIT':
    case 'ASKER_VERDICT':
      return askerUserId;
    case 'ANSWERER_WRITE':
    case 'ANSWERER_SPEAK':
    case 'ANSWERER_AUDIT':
    case 'ANSWERER_VERDICT':
      return answererUserId;
    case 'COIN_FLIP':
    case 'ROLE_SWAP':
    case 'TOPIC_REVEAL':
    case 'ROUND_CLASH':
    case 'MATCH_SUMMARY':
    default:
      return null;
  }
}

export function isInteractiveInputPhase(phase: VoxPhase): boolean {
  return (
    phase === 'ASKER_WRITE' ||
    phase === 'ASKER_SPEAK' ||
    phase === 'ANSWERER_WRITE' ||
    phase === 'ANSWERER_SPEAK'
  );
}

/**
 * Single-writer edit gate: returns true ONLY for the single activeUserId
 * during an interactive WRITE or SPEAK phase.
 */
export function canUserEditPhase(
  currentUserId: string,
  activeUserId: string | null,
  phase: VoxPhase
): boolean {
  if (!isInteractiveInputPhase(phase)) return false;
  if (!currentUserId || !activeUserId) return false;
  return currentUserId === activeUserId;
}

/**
 * Strict monotonic epoch guard to reject stale or out-of-order sync packets.
 */
export function shouldAcceptEpochPacket(
  currentEpoch: number,
  incomingEpoch: number | undefined
): boolean {
  if (typeof incomingEpoch !== 'number' || !Number.isFinite(incomingEpoch)) return true;
  if (incomingEpoch < currentEpoch) return false;
  return true;
}

/**
 * Deterministic phase advancement table across all 8 lockstep stages.
 */
export function getNextLockstepPhase(
  phase: VoxPhase,
  round: number,
  totalRounds: number,
  isSolo: boolean
): VoxPhase {
  switch (phase) {
    case 'COIN_FLIP':
    case 'ROLE_SWAP':
    case 'TOPIC_REVEAL':
      return 'ASKER_WRITE';
    case 'ASKER_WRITE':
      return 'ASKER_SPEAK';
    case 'ASKER_SPEAK':
      return 'ASKER_AUDIT';
    case 'ASKER_AUDIT':
      return 'ASKER_VERDICT';
    case 'ASKER_VERDICT':
      return 'ANSWERER_WRITE';
    case 'ANSWERER_WRITE':
      return 'ANSWERER_SPEAK';
    case 'ANSWERER_SPEAK':
      return 'ANSWERER_AUDIT';
    case 'ANSWERER_AUDIT':
      return 'ANSWERER_VERDICT';
    case 'ANSWERER_VERDICT':
      return isSolo ? 'MATCH_SUMMARY' : 'ROUND_CLASH';
    case 'ROUND_CLASH':
      return round >= totalRounds ? 'MATCH_SUMMARY' : 'ROLE_SWAP';
    case 'MATCH_SUMMARY':
    default:
      return 'MATCH_SUMMARY';
  }
}

/**
 * Computes the winner of a single round for RoundClashView and Rounds Won counts.
 */
export function resolveRoundClashWinner(roundScore: Pick<
  VoxRoundScore,
  'askerUserId' | 'answererUserId' | 'askerScore' | 'answererScore'
>): {
  winnerUserId: string | null;
  isTie: boolean;
  margin: number;
} {
  const a = Math.round(Number(roundScore.askerScore || 0));
  const b = Math.round(Number(roundScore.answererScore || 0));
  if (a === b) {
    return { winnerUserId: null, isTie: true, margin: 0 };
  }
  return {
    winnerUserId: a > b ? roundScore.askerUserId : roundScore.answererUserId,
    isTie: false,
    margin: Math.abs(a - b),
  };
}
