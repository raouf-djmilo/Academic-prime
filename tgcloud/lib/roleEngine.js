// Pure Server-Seeded Role Assignment Engine & MatchManifest (Revision 26.2 + Phase C Flow Zone)
// Zero SDK imports, zero dynamic imports, zero DOM — shared by tgcloud & verify_phase_a.ts.
import { TOPIC_DOMAINS_150, TOPIC_INDEX_150, getTopicBeta } from './topicIndex150.js';
import { pickChallengeSchedule } from './challengeMatrix.js';

export const DEFAULT_RANDOM_STRATEGY = 'balanced_bag';
export const TIMEOUT_GRACE_MS = 2500;
export const VERDICT_HOLD_MS = 12000;
export const ROUND_CLASH_MS = 5000;
export const ROUND_INTRO_MS = 2600;

export const VOX_TOPIC_IDS = [
  'barber-shop',
  'coffee-shop',
  'grocery-market',
  'neighborhood',
  'weekend-plans',
  'cooking-dinner',
  'forests',
  'ocean-beaches',
  'weather-seasons',
  'mountains',
  'city-parks',
  'pets-animals',
  'smartphones',
  'social-media',
  'online-shopping',
  'video-games',
  'music-streaming',
  'cyber-privacy',
  'airports-flights',
  'public-transport',
  'hotels-stay',
  'road-trips',
  'packing-suitcase',
  'visiting-new-city',
  'morning-routine',
  'night-sleep',
  'cleaning-home',
  'time-management',
  'saving-money',
  'remote-work',
  'job-interviews',
  'teamwork',
  'dream-career',
  'customer-service',
  'learning-english',
  'exam-stress',
  'libraries',
  'favorite-teacher',
  'online-courses',
  'gym-exercise',
  'healthy-food',
  'doctor-clinic',
  'stress-relief',
  'drinking-water',
];

export function createMulberry32(seed) {
  let s = (Number(seed) >>> 0) || 1;
  return function next() {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle(items, seed) {
  const arr = items.slice();
  const rng = createMulberry32(seed);
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function computeMaxStreak(indices) {
  let best = 0;
  let curr = 0;
  let prev = null;
  for (let i = 0; i < indices.length; i += 1) {
    if (indices[i] === prev) {
      curr += 1;
    } else {
      prev = indices[i];
      curr = 1;
    }
    if (curr > best) best = curr;
  }
  return best;
}

export function generateRoleSequence({
  seed,
  totalRounds,
  roleMode = 'one_by_one',
  randomStrategy = DEFAULT_RANDOM_STRATEGY,
}) {
  const n = Math.max(1, Number(totalRounds || 2));
  const rng = createMulberry32(seed ^ 0x9e3779b9);

  if (roleMode !== 'random') {
    const s0 = rng() < 0.5 ? 0 : 1;
    const seq = [];
    for (let r = 1; r <= n; r += 1) {
      seq.push({
        askerIdx: (s0 + r - 1) % 2,
        reason: r === 1 ? 'opening_draw' : 'alternation_swap',
      });
    }
    return seq;
  }

  // Single-round random is always a fair 50/50 draw
  if (n === 1) {
    return [{ askerIdx: rng() < 0.5 ? 0 : 1, reason: 'opening_draw' }];
  }

  if (randomStrategy === 'pure') {
    const seq = [];
    for (let r = 1; r <= n; r += 1) {
      const rRng = createMulberry32((seed ^ Math.imul(r, 0x9e3779b9)) >>> 0);
      seq.push({
        askerIdx: rRng() < 0.5 ? 0 : 1,
        reason: r === 1 ? 'opening_draw' : 'balanced_random',
      });
    }
    return seq;
  }

  if (randomStrategy === 'guarded_streak') {
    const seq = [];
    let prev = null;
    let streak = 0;
    for (let r = 1; r <= n; r += 1) {
      const rRng = createMulberry32((seed ^ Math.imul(r, 0x9e3779b9)) >>> 0);
      let askerIdx;
      let reason;
      if (prev === null) {
        askerIdx = rRng() < 0.5 ? 0 : 1;
        reason = 'opening_draw';
        streak = 1;
      } else if (streak >= 2) {
        askerIdx = 1 - prev;
        reason = 'streak_guard_flip';
        streak = 1;
      } else {
        askerIdx = rRng() < 0.4 ? prev : 1 - prev;
        reason = 'balanced_random';
        streak = askerIdx === prev ? streak + 1 : 1;
      }
      prev = askerIdx;
      seq.push({ askerIdx, reason });
    }
    return seq;
  }

  // Official Default: Balanced Bag (50/50 exact split + Fisher-Yates + maxStreak <= 2)
  const half = Math.floor(n / 2);
  const baseBag = [];
  for (let i = 0; i < half; i += 1) baseBag.push(0);
  for (let i = 0; i < half; i += 1) baseBag.push(1);
  if (baseBag.length < n) {
    baseBag.push(rng() < 0.5 ? 0 : 1);
  }

  let bag = baseBag;
  for (let attempt = 0; attempt < 32; attempt += 1) {
    const candidate = seededShuffle(baseBag, (seed + attempt * 7919) >>> 0);
    if (computeMaxStreak(candidate) <= 2) {
      bag = candidate;
      break;
    }
  }

  // Fallback alternating repair if somehow still >2 streak
  if (computeMaxStreak(bag) > 2) {
    bag = baseBag.map((_, idx) => idx % 2);
  }

  return bag.map((askerIdx, i) => {
    let reason = 'balanced_random';
    if (i === 0) {
      reason = 'opening_draw';
    } else if (i >= 2 && bag[i - 1] === bag[i - 2] && askerIdx !== bag[i - 1]) {
      reason = 'streak_guard_flip';
    }
    return { askerIdx, reason };
  });
}

export function getPaceTimingSpec(paceMode) {
  if (paceMode === 'blitz') {
    return { writeSec: 30, askerSpeakSec: 15, answererSpeakSec: 15 };
  }
  return { writeSec: 45, askerSpeakSec: 20, answererSpeakSec: 25 };
}

/**
 * @param {{ seed: number; count?: number; avgTheta?: number | null; category?: string; customTopicIds?: string[] | null }} opts
 */
export function pickFlowZoneTopics({
  seed,
  count = 2,
  avgTheta = null,
  category = 'all',
  customTopicIds = null,
}) {
  if (Array.isArray(customTopicIds) && customTopicIds.length > 0 && customTopicIds !== VOX_TOPIC_IDS) {
    return seededShuffle(customTopicIds, seed ^ 0x517cc1b7).slice(0, Math.max(1, count));
  }

  let pool = TOPIC_INDEX_150;
  if (category && category !== 'all') {
    const catIdx = TOPIC_DOMAINS_150.indexOf(category);
    if (catIdx >= 0) {
      const filtered = pool.filter((t) => t.catIdx === catIdx);
      if (filtered.length >= Math.max(1, count)) pool = filtered;
    }
  }

  const n = Math.max(1, Number(count || 2));
  if (avgTheta === null || !Number.isFinite(Number(avgTheta))) {
    return seededShuffle(pool.map((t) => t.id), seed ^ 0x517cc1b7).slice(0, n);
  }

  const theta = Number(avgTheta);
  const inZone = pool.filter((t) => t.beta >= theta - 0.6 && t.beta <= theta + 0.7);
  const outZone = pool.filter((t) => !(t.beta >= theta - 0.6 && t.beta <= theta + 0.7));
  const zoneShuffled = seededShuffle(inZone.length >= n ? inZone : pool, seed ^ 0x517cc1b7);
  const varietyShuffled = seededShuffle(outZone, seed ^ 0x2c1b3c6d);

  // 80% flow-zone, 20% variety
  const chosen = [];
  const used = new Set();
  const rng = createMulberry32(seed ^ 0x3b9aca07);
  let zi = 0;
  let vi = 0;
  for (let i = 0; i < n; i += 1) {
    const takeVariety = varietyShuffled.length > 0 && rng() < 0.2 && vi < varietyShuffled.length;
    let pick = takeVariety ? varietyShuffled[vi++] : zoneShuffled[zi++];
    if (!pick || used.has(pick.id)) {
      pick = zoneShuffled.find((t) => !used.has(t.id)) || varietyShuffled.find((t) => !used.has(t.id));
    }
    if (pick) {
      used.add(pick.id);
      chosen.push(pick.id);
    }
  }
  return chosen;
}

export function buildMatchManifest({
  matchId = '',
  roomCode,
  seed,
  seats,
  totalRounds = 2,
  roleMode = 'one_by_one',
  randomStrategy = DEFAULT_RANDOM_STRATEGY,
  paceMode = 'classic',
  ladderMode = 'standard',
  customIdea = '',
  topicIds = VOX_TOPIC_IDS,
  avgTheta = null,
  topicCategory = 'all',
  createdAt = Date.now(),
}) {
  const safeSeats = [String(seats[0]), String(seats[1])];
  const n = Math.max(1, Number(totalRounds || 2));
  const cleanSeed = (Math.abs(Math.floor(Number(seed || 1))) >>> 0) || 1;
  const strategy =
    randomStrategy === 'guarded_streak' || randomStrategy === 'pure'
      ? randomStrategy
      : DEFAULT_RANDOM_STRATEGY;
  const cleanLadder = ladderMode === 'relaxed' || ladderMode === 'pro' ? ladderMode : 'standard';
  const cleanCustomIdea = typeof customIdea === 'string' ? customIdea.trim().replace(/\s+/g, ' ').slice(0, 80) : '';
  const timing = getPaceTimingSpec(paceMode);
  const selectedTopics = pickFlowZoneTopics({
    seed: cleanSeed,
    count: n,
    avgTheta,
    category: topicCategory,
    customTopicIds: topicIds,
  });
  const roleSeq = generateRoleSequence({
    seed: cleanSeed,
    totalRounds: n,
    roleMode,
    randomStrategy: strategy,
  });
  const challengeSeq = pickChallengeSchedule({
    seed: cleanSeed,
    totalRounds: n,
    ladderMode: cleanLadder,
  });

  const schedule = [];
  for (let r = 1; r <= n; r += 1) {
    const roleEntry = roleSeq[r - 1];
    const chEntry = challengeSeq[r - 1] || { challengeId: 'clean_classic', challengeTier: 1, coinMultiplier: 1.0 };
    const askerUserId = safeSeats[roleEntry.askerIdx];
    const answererUserId = safeSeats[1 - roleEntry.askerIdx];
    const topicId = selectedTopics[(r - 1) % selectedTopics.length];
    schedule.push({
      roundIndex: r,
      topicId,
      topicBeta: getTopicBeta(topicId),
      challengeId: chEntry.challengeId,
      challengeTier: chEntry.challengeTier,
      coinMultiplier: chEntry.coinMultiplier,
      askerUserId,
      answererUserId,
      reason: roleEntry.reason,
      halfTurns: [
        {
          half: 1,
          role: 'asker',
          actorId: askerUserId,
          viewerId: answererUserId,
          writeSec: timing.writeSec,
          speakSec: timing.askerSpeakSec,
        },
        {
          half: 2,
          role: 'answerer',
          actorId: answererUserId,
          viewerId: askerUserId,
          writeSec: timing.writeSec,
          speakSec: timing.answererSpeakSec,
        },
      ],
    });
  }

  return {
    matchId: matchId || `mm_${roomCode}_${cleanSeed}`,
    roomCode: String(roomCode || ''),
    seed: cleanSeed,
    seats: safeSeats,
    totalRounds: n,
    roleMode: roleMode === 'random' ? 'random' : 'one_by_one',
    randomStrategy: strategy,
    paceMode: paceMode === 'blitz' ? 'blitz' : 'classic',
    ladderMode: cleanLadder,
    customIdea: cleanCustomIdea,
    schedule,
    createdAt,
  };
}

export function createInitialTurnCursor(manifest, nowMs = Date.now()) {
  const firstRound = manifest?.schedule?.[0];
  return {
    matchEpoch: 1,
    roundIndex: 1,
    halfTurn: 1,
    phase: 'COIN_FLIP',
    activeActorId: null,
    viewerId: firstRound ? firstRound.answererUserId : null,
    phaseStartedAt: nowMs,
    phaseEndsAt: nowMs + ROUND_INTRO_MS,
  };
}

export function resolvePhaseActor(manifest, roundIndex, phase) {
  const entry = manifest?.schedule?.[Math.max(0, Number(roundIndex || 1) - 1)];
  if (!entry) return { activeActorId: null, viewerId: null };
  if (
    phase === 'ASKER_WRITE' ||
    phase === 'ASKER_SPEAK' ||
    phase === 'ASKER_AUDIT' ||
    phase === 'ASKER_VERDICT'
  ) {
    return { activeActorId: entry.askerUserId, viewerId: entry.answererUserId };
  }
  if (
    phase === 'ANSWERER_WRITE' ||
    phase === 'ANSWERER_SPEAK' ||
    phase === 'ANSWERER_AUDIT' ||
    phase === 'ANSWERER_VERDICT'
  ) {
    return { activeActorId: entry.answererUserId, viewerId: entry.askerUserId };
  }
  return { activeActorId: null, viewerId: null };
}

/**
 * Pure monotonic cursor transition table across all lockstep phases.
 */
export function nextCursor(manifest, cursor, nowMs = Date.now()) {
  const r = Math.max(1, Number(cursor?.roundIndex || 1));
  const total = Math.max(1, Number(manifest?.totalRounds || 2));
  const entry = manifest?.schedule?.[Math.min(total - 1, r - 1)];
  const askTiming = entry?.halfTurns?.[0] || { writeSec: 45, speakSec: 20 };
  const ansTiming = entry?.halfTurns?.[1] || { writeSec: 45, speakSec: 25 };
  const nextEpoch = Math.max(1, Number(cursor?.matchEpoch || 0)) + 1;

  const mk = (phase, nextRound, halfTurn, durationMs) => {
    const actors = resolvePhaseActor(manifest, nextRound, phase);
    return {
      matchEpoch: nextEpoch,
      roundIndex: nextRound,
      halfTurn,
      phase,
      activeActorId: actors.activeActorId,
      viewerId: actors.viewerId,
      phaseStartedAt: nowMs,
      phaseEndsAt: durationMs > 0 ? nowMs + durationMs : 0,
    };
  };

  switch (cursor?.phase) {
    case 'COIN_FLIP':
    case 'ROLE_SWAP':
    case 'TOPIC_REVEAL':
      return mk('ASKER_WRITE', r, 1, askTiming.writeSec * 1000);
    case 'ASKER_WRITE':
      return mk('ASKER_SPEAK', r, 1, askTiming.speakSec * 1000);
    case 'ASKER_SPEAK':
    case 'ASKER_AUDIT':
      return mk('ASKER_VERDICT', r, 1, VERDICT_HOLD_MS);
    case 'ASKER_VERDICT':
      return mk('ANSWERER_WRITE', r, 2, ansTiming.writeSec * 1000);
    case 'ANSWERER_WRITE':
      return mk('ANSWERER_SPEAK', r, 2, ansTiming.speakSec * 1000);
    case 'ANSWERER_SPEAK':
    case 'ANSWERER_AUDIT':
      return mk('ANSWERER_VERDICT', r, 2, VERDICT_HOLD_MS);
    case 'ANSWERER_VERDICT':
      return mk('ROUND_CLASH', r, 2, ROUND_CLASH_MS);
    case 'ROUND_CLASH':
      if (r >= total) {
        return mk('MATCH_SUMMARY', r, 2, 0);
      }
      return mk('ROLE_SWAP', r + 1, 1, ROUND_INTRO_MS);
    case 'MATCH_SUMMARY':
    default:
      return {
        ...cursor,
        phase: 'MATCH_SUMMARY',
        activeActorId: null,
        viewerId: null,
        phaseEndsAt: 0,
      };
  }
}

/**
 * Server Authority Gate: validates caller identity and monotonic matchEpoch.
 */
export function validateTurnSyncAuthority({
  manifest,
  prevState,
  incomingEpoch,
  incomingPhase,
  incomingRound,
  callerId,
}) {
  const caller = String(callerId || '');
  const prevEpoch = Math.max(0, Number(prevState?.matchEpoch || 0));
  const nextEpoch = Math.max(0, Math.round(Number(incomingEpoch || 0)));

  // Idempotent retry of the exact same (epoch, phase)
  if (
    prevState &&
    nextEpoch === prevEpoch &&
    String(prevState.phase || '') === String(incomingPhase || '')
  ) {
    return { ok: true, idempotent: true };
  }

  // Reject stale / regressed epoch
  if (nextEpoch < prevEpoch || (nextEpoch === prevEpoch && prevEpoch > 0)) {
    return { ok: false, errorCode: 'STALE_EPOCH', error: 'Stale turn epoch rejected.' };
  }

  // Enforce activeActorId authority when a MatchManifest is active
  if (manifest && prevState && prevState.phase) {
    const prevActors = resolvePhaseActor(manifest, prevState.round || prevState.roundIndex || 1, prevState.phase);
    const prevActive = prevState.activeUserId || prevState.activeActorId || prevActors.activeActorId;
    if (prevActive && String(prevActive) !== caller) {
      return {
        ok: false,
        errorCode: 'NOT_ACTIVE_ACTOR',
        error: 'Only the active turn actor can advance this phase.',
      };
    }
  } else if (manifest && incomingRound && incomingPhase) {
    const incomingActors = resolvePhaseActor(manifest, incomingRound, incomingPhase);
    if (
      incomingActors.activeActorId &&
      (incomingPhase === 'ASKER_WRITE' ||
        incomingPhase === 'ASKER_SPEAK' ||
        incomingPhase === 'ANSWERER_WRITE' ||
        incomingPhase === 'ANSWERER_SPEAK') &&
      String(incomingActors.activeActorId) !== caller
    ) {
      return {
        ok: false,
        errorCode: 'NOT_ACTIVE_ACTOR',
        error: 'Only the active turn actor can write this phase.',
      };
    }
  }

  return { ok: true, idempotent: false };
}

/**
 * Validates whether a waiting viewer can authoritatively force-advance a stalled turn.
 * @param {{ cursor: any, callerId: any, participantIds?: Array<string | number>, serverNowMs?: number, graceMs?: number }} opts
 */
export function canAdvanceOnTimeout({
  cursor,
  callerId,
  participantIds = [],
  serverNowMs = Date.now(),
  graceMs = TIMEOUT_GRACE_MS,
}) {
  const caller = String(callerId || '');
  const memberSet = new Set(participantIds.map((id) => String(id)));
  if (!memberSet.has(caller)) {
    return { ok: false, errorCode: 'NOT_IN_ROOM', error: 'Caller is not a room participant.' };
  }
  if (!cursor || cursor.phase === 'MATCH_SUMMARY') {
    return { ok: false, errorCode: 'MATCH_FINISHED', error: 'Match is already finished.' };
  }
  const endsAt = Number(cursor.phaseEndsAt || 0);
  if (endsAt <= 0 || serverNowMs < endsAt + graceMs) {
    return {
      ok: false,
      errorCode: 'TIMEOUT_NOT_REACHED',
      error: 'Active player still has time remaining.',
    };
  }
  return { ok: true };
}
