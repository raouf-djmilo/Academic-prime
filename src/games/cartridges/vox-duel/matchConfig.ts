// Pure Deterministic Match Config, Role Draw, Schedule & Topic Reel Helpers (Revision 26 Step 1)
// Zero React JSX, zero emojis.
import { createSeededRng, seededShuffle } from '../../core/seededRng';
import type {
  VoxDuelMatchConfig,
  VoxLadderMode,
  VoxPaceMode,
  VoxRoleMode,
  VoxTopicCategory,
  VoxTotalRounds,
} from '../../core/types';
import {
  getActiveTopicPool,
  normalizeTopicDomain,
  pickFirstAskerUserId,
  pickRoundTopic,
} from './topicDeck';
import type { TopicCard } from './types';

export const ALLOWED_VOX_ROUNDS: VoxTotalRounds[] = [1, 2, 3, 4, 6];
export const ALLOWED_SOLO_ROUNDS: VoxTotalRounds[] = [1, 2, 3];
export const TOPIC_CATEGORY_OPTIONS: Array<{ id: VoxTopicCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'Daily Life', label: 'Daily' },
  { id: 'Work & Career', label: 'Work' },
  { id: 'Education & Study', label: 'Study' },
  { id: 'Tech & AI', label: 'Tech' },
  { id: 'Travel & Culture', label: 'Travel' },
  { id: 'Health & Mind', label: 'Health' },
  { id: 'Society & Ethics', label: 'Society' },
  { id: 'Money & Choices', label: 'Money' },
  { id: 'Nature & Climate', label: 'Nature' },
  { id: 'Arts & Media', label: 'Media' },
];

const VALID_TOPIC_CATEGORIES = new Set<string>(TOPIC_CATEGORY_OPTIONS.map((c) => c.id));

export interface MatchScheduleRound {
  round: number; // 1-indexed (1 Round = 1 Ask + 1 Answer)
  topic: TopicCard;
  askerUserId: string;
  answererUserId: string;
}

export function normalizeVoxMatchConfig(
  raw?: Partial<Record<string, unknown>> | null
): VoxDuelMatchConfig {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rNum = Number(src.totalRounds);
  const totalRounds: VoxTotalRounds =
    rNum === 1 || rNum === 2 || rNum === 3 || rNum === 4 || rNum === 6 ? rNum : 2;
  const roleMode: VoxRoleMode = src.roleMode === 'random' ? 'random' : 'one_by_one';
  const paceMode: VoxPaceMode = src.paceMode === 'blitz' ? 'blitz' : 'classic';
  const ladderMode: VoxLadderMode =
    src.ladderMode === 'relaxed' || src.ladderMode === 'pro' ? src.ladderMode : 'standard';
  const rawCat = normalizeTopicDomain(String(src.topicCategory || 'all'));
  const topicCategory: VoxTopicCategory = VALID_TOPIC_CATEGORIES.has(rawCat)
    ? (rawCat as VoxTopicCategory)
    : 'all';
  const customIdea =
    typeof src.customIdea === 'string'
      ? src.customIdea.trim().replace(/\s+/g, ' ').slice(0, 96)
      : '';
  const updatedAt = Number(src.updatedAt || src.configUpdatedAt || 0);
  return {
    totalRounds,
    roleMode,
    paceMode,
    ladderMode,
    topicCategory,
    customIdea,
    configVersion: Math.max(1, Number(src.configVersion || 1)),
    updatedAt,
    configUpdatedAt: updatedAt,
    configUpdatedBy: typeof src.configUpdatedBy === 'string' ? src.configUpdatedBy : '',
  };
}

export function getPaceDurations(paceMode: VoxPaceMode): {
  writeSec: number;
  speakSec: number;
  askerSpeakSec: number;
  answererSpeakSec: number;
  xpMultiplier: number;
  label: string;
} {
  if (paceMode === 'blitz') {
    return {
      writeSec: 30,
      speakSec: 15,
      askerSpeakSec: 15,
      answererSpeakSec: 15,
      xpMultiplier: 1.15,
      label: 'Blitz 30/15s',
    };
  }
  return {
    writeSec: 45,
    speakSec: 20,
    askerSpeakSec: 20,
    answererSpeakSec: 25,
    xpMultiplier: 1.0,
    label: 'Classic 45/20s',
  };
}

export function estimateMatchDurationMinutes(
  totalRounds: VoxTotalRounds | number,
  paceMode: VoxPaceMode
): number {
  const rounds = Math.max(1, Math.floor(Number(totalRounds || 2)));
  const perRoundMin = paceMode === 'blitz' ? 1.0 : 1.5;
  return Number((rounds * perRoundMin).toFixed(1));
}

export function formatScheduleSummary(
  config: Pick<VoxDuelMatchConfig, 'totalRounds' | 'paceMode'>,
  opts?: { compact?: boolean }
): string {
  const n = config.totalRounds;
  const mins = estimateMatchDurationMinutes(n, config.paceMode);
  const minsText = Number.isInteger(mins) ? `${mins}` : mins.toFixed(1);
  if (opts?.compact) {
    return `${n}R · ~${minsText} min`;
  }
  const rLabel = n === 1 ? '1 Round' : `${n} Rounds`;
  const qLabel = n === 1 ? '1 Question' : `${n} Questions`;
  const aLabel = n === 1 ? '1 Answer' : `${n} Answers`;
  return `${rLabel} · ${qLabel} + ${aLabel} · ~${minsText} min`;
}

function sortParticipantIds(ids: string[]): string[] {
  return Array.from(new Set(ids.filter(Boolean))).sort((a, b) => {
    const na = Number(a);
    const nb = Number(b);
    if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

/**
 * Resolves the active Asker for a given 1-indexed round:
 * - 'one_by_one': deterministic seeded draw for Round 1, then strictly alternates each round.
 * - 'random': independent deterministic seeded draw per round using PRNG(roomSeed ^ (r * 0x9E3779B9)).
 */
export function resolveRoundAskerUserId(
  roomSeed: number,
  round: number,
  participantIds: string[],
  roleMode: VoxRoleMode
): string {
  const sorted = sortParticipantIds(participantIds);
  if (sorted.length === 0) return '';
  if (sorted.length === 1) return sorted[0];

  const r = Math.max(1, Math.floor(round));
  if (roleMode === 'random') {
    const mix = ((roomSeed >>> 0) ^ Math.imul(r, 0x9e3779b9)) >>> 0;
    const rng = createSeededRng(mix);
    return sorted[rng() < 0.5 ? 0 : 1];
  }

  const first = pickFirstAskerUserId(roomSeed, sorted);
  const firstIdx = Math.max(0, sorted.indexOf(first));
  const targetIdx = (firstIdx + (r - 1)) % 2;
  return sorted[targetIdx];
}

/**
 * Builds the canonical, deterministic match schedule identical across both peers.
 * - P1 = hostUserId, P2 = guestUserId (solo falls back to hostUserId for both seats).
 * - Uses Fisher-Yates shuffle seeded with (roomSeed ^ 0x517CC1B7) so topics never repeat across 1-6 rounds.
 */
export function buildMatchSchedule(params: {
  roomSeed: number;
  hostUserId: string;
  guestUserId?: string;
  config: Pick<VoxDuelMatchConfig, 'totalRounds' | 'roleMode' | 'paceMode'>;
}): MatchScheduleRound[] {
  const { roomSeed, hostUserId, guestUserId, config } = params;
  const p1 = String(hostUserId || '');
  const p2 = guestUserId && String(guestUserId) !== p1 ? String(guestUserId) : '';
  const isSolo = !p2;
  const participants = isSolo ? [p1] : [p1, p2];

  const deckRng = createSeededRng(((roomSeed >>> 0) ^ 0x517cc1b7) >>> 0);
  const shuffledDeck = seededShuffle(getActiveTopicPool(), deckRng);

  const count = Math.max(1, Math.min(shuffledDeck.length, Math.floor(config.totalRounds || 2)));
  const schedule: MatchScheduleRound[] = [];

  for (let i = 0; i < count; i += 1) {
    const roundNum = i + 1;
    const topic = shuffledDeck[i];
    const askerUserId = isSolo
      ? p1
      : resolveRoundAskerUserId(roomSeed, roundNum, participants, config.roleMode);
    const answererUserId = isSolo ? p1 : askerUserId === p1 ? p2 : p1;
    schedule.push({
      round: roundNum,
      topic,
      askerUserId,
      answererUserId,
    });
  }

  return schedule;
}

/**
 * Deterministic Spotlight Ping-Pong / Random Shuffle jump sequence (0 = Left/You, 1 = Right/Opponent).
 * Always derived from roomSeed + roundIndex (ZERO Math.random()) and guaranteed to end on targetSide.
 */
export function buildRoleDrawSequence(
  roomSeed: number,
  roundIndex: number,
  targetSide: 0 | 1,
  mode: 'fair' | 'random'
): Array<0 | 1> {
  const rng = createSeededRng(((roomSeed >>> 0) ^ Math.imul(roundIndex + 1, 0x27d4eb2d)) >>> 0);
  const hops = mode === 'random' ? 5 + (rng() < 0.5 ? 1 : 0) : 4;
  const startSide: 0 | 1 = rng() < 0.5 ? 0 : 1;
  const seq: Array<0 | 1> = [];
  for (let i = 0; i < hops - 1; i += 1) {
    seq.push(((startSide + i) % 2) as 0 | 1);
  }
  if (seq.length > 0 && seq[seq.length - 1] === targetSide) {
    seq[seq.length - 1] = (1 - targetSide) as 0 | 1;
  }
  seq.push(targetSide);
  return seq;
}

/**
 * Picks distinct TopicCards for the Topic Reel drum animation,
 * always landing deterministically on `targetTopic`.
 * - When `targetTopic.isCustomIdea === true`, strictly spins ONLY the room's own
 *   custom debate titles (`customPreviewTitles`) and NEVER leaks topics-300 entries.
 * - If only 1 unique custom title exists, returns `[targetTopic]` (direct Reveal Lock).
 */
export function pickTopicReelCandidates(
  roomSeed: number,
  roundIndex: number,
  count = 3,
  targetTopic?: TopicCard | null,
  category?: string,
  ladder?: VoxLadderMode,
  customPreviewTitles?: string[] | null
): TopicCard[] {
  const effectiveLadder = ladder || targetTopic?.ladder;
  const target = targetTopic || pickRoundTopic(roomSeed, roundIndex, category, effectiveLadder);

  if (target.isCustomIdea) {
    const seen = new Set<string>([target.title.trim().toLowerCase()]);
    const altTitles: string[] = [];
    for (const raw of customPreviewTitles || []) {
      const t = String(raw || '').trim();
      const key = t.toLowerCase();
      if (!t || seen.has(key)) continue;
      seen.add(key);
      altTitles.push(t);
    }
    if (altTitles.length === 0) {
      return [target];
    }
    const rng = createSeededRng(((roomSeed >>> 0) ^ Math.imul(roundIndex + 1, 0x85ebca6b)) >>> 0);
    const shuffled = seededShuffle(altTitles, rng);
    const decoys: TopicCard[] = shuffled.slice(0, Math.max(0, Math.floor(count) - 1)).map((title, idx) => ({
      ...target,
      id: `${target.id}-preview-${idx}`,
      title,
    }));
    return [...decoys, target];
  }

  const rng = createSeededRng(((roomSeed >>> 0) ^ Math.imul(roundIndex + 1, 0x85ebca6b)) >>> 0);
  const activePool = getActiveTopicPool(category, effectiveLadder);
  const targetDomain = normalizeTopicDomain(target.domain || target.category);
  const sameCatPool =
    targetDomain !== 'all' && (!category || category === 'all')
      ? activePool.filter(
          (t) => t.id !== target.id && normalizeTopicDomain(t.domain || t.category) === targetDomain
        )
      : [];
  const pool =
    sameCatPool.length >= count - 1
      ? sameCatPool
      : activePool.filter((t) => t.id !== target.id);
  const decoyTarget = Math.max(0, Math.min(pool.length, Math.floor(count) - 1));
  const decoys: TopicCard[] = [];
  const used = new Set<string>([target.id]);

  while (decoys.length < decoyTarget && pool.length > 0) {
    const pick = pool[Math.floor(rng() * pool.length)];
    if (!used.has(pick.id)) {
      used.add(pick.id);
      decoys.push(pick);
    }
  }
  return [...decoys, target];
}
