// Pure Server-Authoritative 8-State 1v1 MatchState FSM (Revision 36)
// Zero SDK imports, zero dynamic imports, zero DOM — shared by tgcloud & Node 3-round simulations.
// States:
//   LOBBY_READY -> ROUND_INTRO -> ASKER_TURN -> ASKER_RESULT
//               -> ANSWERER_TURN -> ANSWERER_RESULT -> ROUND_SUMMARY -> (next ROUND_INTRO | MATCH_FINISH)
// Zero-Deadlock Guarantee: every timed phase carries a hard server phaseEndsAt;
// maybeAutoAdvanceMatchState() advances stalled states atomically on every poll or action.

export const MATCH_PHASES = [
  'LOBBY_READY',
  'ROUND_INTRO',
  'ASKER_TURN',
  'ASKER_RESULT',
  'ANSWERER_TURN',
  'ANSWERER_RESULT',
  'ROUND_SUMMARY',
  'MATCH_FINISH',
];

export const FSM_TIMING = {
  ROUND_INTRO_MS: 7500,
  TURN_GRACE_MS: 24000,
  RESULT_HOLD_MS: 60_000,
  RESULT_EXTEND_MS: 20_000,
  RESULT_MAX_HOLD_MS: 90_000,
  ROUND_SUMMARY_MS: 12000,
  FINAL_SUMMARY_MS: 4000,
};

function getRoundScheduleEntry(manifest, roundIndex) {
  const sched = Array.isArray(manifest?.schedule) ? manifest.schedule : [];
  if (sched.length === 0) return null;
  const idx = Math.max(0, Math.min(sched.length - 1, Math.round(Number(roundIndex || 0))));
  return sched[idx] || null;
}

function resolveManifestTopicTitle(manifest, topicId, entry) {
  if (entry && typeof entry.topicTitle === 'string' && entry.topicTitle.trim()) {
    return entry.topicTitle.trim();
  }
  const tid = String(topicId || entry?.topicId || '').trim();
  if (tid && Array.isArray(manifest?.customTopics)) {
    const matched = manifest.customTopics.find((c) => c && String(c.id || '') === tid);
    if (matched && typeof matched.title === 'string' && matched.title.trim()) {
      return matched.title.trim();
    }
  }
  if (/^cst[_-]/i.test(tid)) return 'Custom Debate';
  return tid
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function getTurnDeadlineMs(manifest, roundIndex, role) {
  const entry = getRoundScheduleEntry(manifest, roundIndex);
  const half = role === 'answerer' ? entry?.halfTurns?.[1] : entry?.halfTurns?.[0];
  const writeSec = Math.max(15, Number(half?.writeSec || 45));
  const speakSec = Math.max(10, Number(half?.speakSec || (role === 'answerer' ? 25 : 20)));
  return (writeSec + speakSec) * 1000 + FSM_TIMING.TURN_GRACE_MS;
}

function makeTimeoutTurn(role, nowMs) {
  return {
    role,
    timedOut: true,
    overallScore: 0,
    writeScore: 0,
    speakScore: 0,
    voiceMatchPct: 0,
    wpm: 0,
    note: 'Turn timed out.',
    updatedAt: nowMs,
  };
}

function sanitizeCompactTurn(raw, role, nowMs) {
  if (!raw || typeof raw !== 'object') return makeTimeoutTurn(role, nowMs);
  const clamp = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 0;
  };
  const writtenText = typeof raw.writtenText === 'string' ? raw.writtenText.slice(0, 280) : '';
  const transcript = typeof raw.transcript === 'string' ? raw.transcript.slice(0, 260) : '';
  const wpm = Math.max(0, Math.min(260, Math.round(Number(raw.wpm || 0))));
  const isEmptyTurn = !writtenText.trim() && !transcript.trim() && wpm <= 0;
  if (isEmptyTurn && !raw.audit?.unsafe) {
    return {
      role,
      timedOut: true,
      overallScore: 0,
      writeScore: 0,
      speakScore: 0,
      topicScore: 0,
      qaMatchScore: 0,
      voiceMatchPct: 0,
      wpm: 0,
      qualityLevel: 1,
      transcript: '',
      suggestedUpgrade: '',
      writtenText: '',
      note: 'No response submitted.',
      shareBreakdown: false,
      auditJson:
        raw.audit && typeof raw.audit === 'object'
          ? {
              ...raw.audit,
              overallScore: 0,
              timedOut: true,
              cappedReason: 'empty_turn',
              voiceMatchPct: 0,
              writing: raw.audit.writing ? { ...raw.audit.writing, score: 0 } : undefined,
              topic: raw.audit.topic ? { ...raw.audit.topic, score: 0, onTopic: false } : undefined,
              acoustic: raw.audit.acoustic ? { ...raw.audit.acoustic, score: 0, wpm: 0 } : undefined,
              ...(role === 'answerer' ? { qaMatchScore: 0 } : {}),
            }
          : null,
      updatedAt: nowMs,
    };
  }
  return {
    role,
    timedOut: Boolean(raw.timedOut),
    overallScore: clamp(raw.overallScore),
    writeScore: clamp(raw.writeScore),
    speakScore: clamp(raw.speakScore),
    topicScore: clamp(raw.topicScore),
    qaMatchScore: clamp(raw.qaMatchScore),
    voiceMatchPct: clamp(raw.voiceMatchPct),
    wpm,
    qualityLevel: [1, 2, 3, 4].includes(Number(raw.qualityLevel)) ? Number(raw.qualityLevel) : 2,
    transcript,
    suggestedUpgrade: typeof raw.suggestedUpgrade === 'string' ? raw.suggestedUpgrade.slice(0, 260) : '',
    writtenText,
    note: typeof raw.note === 'string' ? raw.note.slice(0, 140) : '',
    shareBreakdown: raw.shareBreakdown === true,
    auditJson: raw.audit && typeof raw.audit === 'object' ? raw.audit : null,
    updatedAt: nowMs,
  };
}

function buildRoundHistoryEntry(state, nowMs) {
  const rNum = state.roundIndex + 1;
  const askerScore = Math.max(0, Math.min(100, Math.round(Number(state.askerTurn?.overallScore || 0))));
  const answererScore = Math.max(0, Math.min(100, Math.round(Number(state.answererTurn?.overallScore || 0))));
  const askerAcc = state.askerTurn
    ? Math.round((Number(state.askerTurn.writeScore || 0) + Number(state.askerTurn.voiceMatchPct || 0)) / 2)
    : 0;
  const answererAcc = state.answererTurn
    ? Math.round((Number(state.answererTurn.writeScore || 0) + Number(state.answererTurn.voiceMatchPct || 0)) / 2)
    : 0;
  const aAudit = state.askerTurn?.auditJson || null;
  const ansAudit = state.answererTurn?.auditJson || null;
  const chCleared =
    (aAudit?.challengeOutcome?.cleared ? 1 : 0) +
    (ansAudit?.challengeOutcome?.cleared ? 1 : 0);
  const chMult = Math.max(
    1.0,
    Number(aAudit?.challengeOutcome?.coinMultiplier || 1.0),
    Number(ansAudit?.challengeOutcome?.coinMultiplier || 1.0)
  );
  const askerFluency = Number.isFinite(Number(aAudit?.acoustic?.fluencyScore))
    ? Math.max(0, Math.min(100, Math.round(Number(aAudit.acoustic.fluencyScore))))
    : undefined;
  const answererFluency = Number.isFinite(Number(ansAudit?.acoustic?.fluencyScore))
    ? Math.max(0, Math.min(100, Math.round(Number(ansAudit.acoustic.fluencyScore))))
    : undefined;
  const askerTask = aAudit?.topic?.score !== undefined
    ? Math.max(0, Math.min(100, Math.round(Number(aAudit.topic.score))))
    : state.askerTurn?.topicScore !== undefined
    ? Math.max(0, Math.min(100, Math.round(Number(state.askerTurn.topicScore))))
    : undefined;
  const answererTask = ansAudit?.qaMatchScore !== undefined
    ? Math.max(0, Math.min(100, Math.round(Number(ansAudit.qaMatchScore))))
    : state.answererTurn?.qaMatchScore !== undefined
    ? Math.max(0, Math.min(100, Math.round(Number(state.answererTurn.qaMatchScore))))
    : undefined;
  const askerChMult = Math.max(1.0, Math.min(1.75, Number(aAudit?.challengeOutcome?.coinMultiplier || 1.0)));
  const ansChMult = Math.max(1.0, Math.min(1.75, Number(ansAudit?.challengeOutcome?.coinMultiplier || 1.0)));
  const askerNonSpeech = aAudit?.cappedReason === 'non_speech';
  const ansNonSpeech = ansAudit?.cappedReason === 'non_speech';
  const askerUnsafe = Boolean(aAudit?.unsafe);
  const ansUnsafe = Boolean(ansAudit?.unsafe);
  const askerLowTask = aAudit?.topic?.score !== undefined && Number(aAudit.topic.score) < 30;
  const ansLowTask = ansAudit?.qaMatchScore !== undefined && Number(ansAudit.qaMatchScore) < 30;
  const voidForIrt = Boolean(
    state.askerTurn?.timedOut ||
      state.answererTurn?.timedOut ||
      askerNonSpeech ||
      ansNonSpeech ||
      askerUnsafe ||
      ansUnsafe ||
      (askerLowTask && ansLowTask)
  );
  const questionSource = state.questionSource === 'backup' ? 'backup' : 'player';
  return {
    round: rNum,
    roundIndex: state.roundIndex,
    topicId: state.topicId || '',
    topicTitle: (() => {
      const rawTitle = String(state.topicTitle || '').trim();
      if (rawTitle && !/^cst[_-]/i.test(rawTitle)) return rawTitle;
      const tid = String(state.topicId || '').trim();
      if (/^cst[_-]/i.test(tid)) return 'Custom Debate';
      return tid.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).trim() || 'Discussion';
    })(),
    challengeId: state.challengeId || '',
    challengeTier: Number(state.challengeTier || 1),
    challengeClearedCount: chCleared,
    challengeCoinMultiplier: chMult,
    askerChallengeMult: askerChMult,
    answererChallengeMult: ansChMult,
    askerTimedOut: Boolean(state.askerTurn?.timedOut),
    answererTimedOut: Boolean(state.answererTurn?.timedOut),
    askerSpeechMode: aAudit?.speechMode,
    answererSpeechMode: ansAudit?.speechMode,
    askerNonSpeech,
    answererNonSpeech: ansNonSpeech,
    askerUnsafe,
    answererUnsafe: ansUnsafe,
    questionSource,
    voidForIrt,
    askerUserId: String(state.askerId || ''),
    answererUserId: String(state.answererId || ''),
    askerScore,
    answererScore,
    askerAccuracy: askerAcc,
    answererAccuracy: answererAcc,
    askerWriteScore: state.askerTurn ? Math.max(0, Math.min(100, Math.round(Number(state.askerTurn.writeScore || 0)))) : undefined,
    askerSpeakScore: state.askerTurn ? Math.max(0, Math.min(100, Math.round(Number(state.askerTurn.speakScore || 0)))) : undefined,
    askerTaskScore: askerTask,
    askerFluencyScore: askerFluency,
    answererWriteScore: state.answererTurn ? Math.max(0, Math.min(100, Math.round(Number(state.answererTurn.writeScore || 0)))) : undefined,
    answererSpeakScore: state.answererTurn ? Math.max(0, Math.min(100, Math.round(Number(state.answererTurn.speakScore || 0)))) : undefined,
    answererTaskScore: answererTask,
    answererFluencyScore: answererFluency,
    askerWpm: Number(state.askerTurn?.wpm || 0),
    answererWpm: Number(state.answererTurn?.wpm || 0),
    askerSkills: aAudit?.turnSkills || undefined,
    answererSkills: ansAudit?.turnSkills || undefined,
    // When replaced by topic backup question, Q&A Recap MUST show backupQuestion (never raw toxic/nonsense text!)
    questionText:
      questionSource === 'backup'
        ? String(state.lockedQuestion || '').slice(0, 260)
        : String(state.askerTurn?.writtenText || state.lockedQuestion || '').slice(0, 260),
    answerText: ansUnsafe ? '' : String(state.answererTurn?.writtenText || '').slice(0, 280),
    completedAt: nowMs,
  };
}

function upsertRoundHistory(history, entry) {
  const arr = Array.isArray(history) ? history.filter((r) => Number(r.round) !== Number(entry.round)) : [];
  arr.push(entry);
  arr.sort((a, b) => Number(a.round) - Number(b.round));
  return arr;
}

export function isValidMatchState(raw) {
  return Boolean(raw && typeof raw === 'object' && typeof raw.phase === 'string' && Number(raw.seq) >= 1);
}

/**
 * Creates the authoritative initial MatchState when Host starts a 1v1 match.
 * @param {{ manifest: any; seats?: Array<string | number>; totalRounds?: number; nowMs?: number }} opts
 */
export function createInitialMatchState({ manifest, seats = [], totalRounds, nowMs = Date.now() }) {
  const safeTotal = Math.max(
    1,
    Math.min(6, Math.round(Number(manifest?.totalRounds || totalRounds || 1)))
  );
  const first = getRoundScheduleEntry(manifest, 0);
  const askerId = String(first?.askerUserId || seats[0] || '');
  const answererId = String(first?.answererUserId || seats[1] || seats[0] || '');
  return {
    seq: 1,
    roundIndex: 0,
    totalRounds: safeTotal,
    phase: 'ROUND_INTRO',
    phaseStartedAt: nowMs,
    phaseEndsAt: nowMs + FSM_TIMING.ROUND_INTRO_MS,
    askerId,
    answererId,
    topicId: String(first?.topicId || ''),
    topicTitle: resolveManifestTopicTitle(manifest, first?.topicId, first),
    challengeId: String(first?.challengeId || ''),
    challengeTier: Number(first?.challengeTier || 1),
    lockedQuestion: '',
    askerTurn: null,
    answererTurn: null,
    askerSubStep: 'write',
    answererSubStep: 'write',
    resultExtended: false,
    readyUserIds: [],
    roundHistory: [],
    updatedAt: nowMs,
  };
}

function advanceOneTimedStep(state, manifest, nowMs) {
  const seq = Number(state.seq || 0) + 1;
  const totalRounds = Math.max(1, Number(state.totalRounds || manifest?.totalRounds || 1));
  const isLastRound = state.roundIndex + 1 >= totalRounds;

  switch (state.phase) {
    case 'ROUND_INTRO':
      return {
        ...state,
        seq,
        phase: 'ASKER_TURN',
        askerSubStep: 'write',
        readyUserIds: [],
        phaseStartedAt: nowMs,
        phaseEndsAt: nowMs + getTurnDeadlineMs(manifest, state.roundIndex, 'asker'),
        updatedAt: nowMs,
      };

    case 'ASKER_TURN': {
      const fallbackTurn = state.askerTurn || makeTimeoutTurn('asker', nowMs);
      const lockedQ = state.lockedQuestion || 'What do you think about this topic?';
      return {
        ...state,
        seq,
        phase: 'ASKER_RESULT',
        lockedQuestion: lockedQ,
        askerTurn: fallbackTurn,
        resultExtended: false,
        phaseStartedAt: nowMs,
        phaseEndsAt: nowMs + FSM_TIMING.RESULT_HOLD_MS,
        updatedAt: nowMs,
      };
    }

    case 'ASKER_RESULT':
      return {
        ...state,
        seq,
        phase: 'ANSWERER_TURN',
        answererSubStep: 'write',
        readyUserIds: [],
        resultExtended: false,
        phaseStartedAt: nowMs,
        phaseEndsAt: nowMs + getTurnDeadlineMs(manifest, state.roundIndex, 'answerer'),
        updatedAt: nowMs,
      };

    case 'ANSWERER_TURN': {
      const fallbackTurn = state.answererTurn || makeTimeoutTurn('answerer', nowMs);
      const withAns = { ...state, answererTurn: fallbackTurn };
      const entry = buildRoundHistoryEntry(withAns, nowMs);
      return {
        ...withAns,
        seq,
        phase: 'ANSWERER_RESULT',
        roundHistory: upsertRoundHistory(state.roundHistory, entry),
        resultExtended: false,
        phaseStartedAt: nowMs,
        phaseEndsAt: nowMs + FSM_TIMING.RESULT_HOLD_MS,
        updatedAt: nowMs,
      };
    }

    case 'ANSWERER_RESULT':
      return {
        ...state,
        seq,
        phase: 'ROUND_SUMMARY',
        readyUserIds: [],
        resultExtended: false,
        phaseStartedAt: nowMs,
        phaseEndsAt: nowMs + (isLastRound ? FSM_TIMING.FINAL_SUMMARY_MS : FSM_TIMING.ROUND_SUMMARY_MS),
        updatedAt: nowMs,
      };

    case 'ROUND_SUMMARY': {
      if (isLastRound) {
        return {
          ...state,
          seq,
          phase: 'MATCH_FINISH',
          readyUserIds: [],
          resultExtended: false,
          phaseStartedAt: nowMs,
          phaseEndsAt: 0,
          updatedAt: nowMs,
        };
      }
      const nextIdx = state.roundIndex + 1;
      const nextSched = getRoundScheduleEntry(manifest, nextIdx);
      const nextAsker = String(nextSched?.askerUserId || state.answererId || state.askerId);
      const nextAnswerer = String(nextSched?.answererUserId || state.askerId || state.answererId);
      return {
        ...state,
        seq,
        roundIndex: nextIdx,
        phase: 'ROUND_INTRO',
        askerId: nextAsker,
        answererId: nextAnswerer,
        topicId: String(nextSched?.topicId || state.topicId || ''),
        topicTitle: resolveManifestTopicTitle(manifest, nextSched?.topicId || state.topicId, nextSched),
        challengeId: String(nextSched?.challengeId || ''),
        challengeTier: Number(nextSched?.challengeTier || Math.min(5, nextIdx + 1)),
        lockedQuestion: '',
        questionSource: 'player',
        questionQuality: 'valid',
        askerTurn: null,
        answererTurn: null,
        askerSubStep: 'write',
        answererSubStep: 'write',
        readyUserIds: [],
        resultExtended: false,
        phaseStartedAt: nowMs,
        phaseEndsAt: nowMs + FSM_TIMING.ROUND_INTRO_MS,
        updatedAt: nowMs,
      };
    }

    case 'MATCH_FINISH':
    default:
      return state;
  }
}

/**
 * Server Auto-Advance on Poll:
 * If current state has a hard phaseEndsAt and nowMs >= phaseEndsAt, advances atomically.
 * Bounded loop guarantees zero infinite loops and converges even after long disconnects.
 */
export function maybeAutoAdvanceMatchState(state, manifest, nowMs = Date.now()) {
  if (!isValidMatchState(state)) return { state, advanced: false };
  // Rev 48 Tranche 2: timers freeze completely while a match is paused (e.g. opponent left)
  if (state.paused === true) {
    return { state, advanced: false };
  }
  if (state.phase === 'LOBBY_READY' || state.phase === 'MATCH_FINISH') {
    return { state, advanced: false };
  }
  let curr = state;
  let advanced = false;
  let guard = 0;
  while (
    guard < 4 &&
    curr.phase !== 'MATCH_FINISH' &&
    curr.phase !== 'LOBBY_READY' &&
    Number(curr.phaseEndsAt || 0) > 0 &&
    nowMs >= Number(curr.phaseEndsAt)
  ) {
    curr = advanceOneTimedStep(curr, manifest, nowMs);
    advanced = true;
    guard += 1;
  }
  return { state: curr, advanced };
}

/**
 * Applies a deterministic, idempotent client action onto MatchState.
 * @param {{ state: any; manifest: any; action: string; payload?: Record<string, any>; callerId: string | number; participantIds?: Array<string | number>; nowMs?: number }} opts
 */
export function applyMatchAction({
  state,
  manifest,
  action,
  payload = {},
  callerId,
  participantIds = [],
  nowMs = Date.now(),
}) {
  if (!isValidMatchState(state)) {
    return { ok: false, changed: false, errorCode: 'NO_MATCH_STATE', error: 'Match has not started.' };
  }

  const caller = String(callerId || '');
  const allowedSet = new Set(
    [...participantIds, state.askerId, state.answererId].map((x) => String(x)).filter(Boolean)
  );
  if (!allowedSet.has(caller)) {
    return { ok: false, changed: false, errorCode: 'NOT_IN_ROOM', error: 'Not a room participant.' };
  }

  // Always auto-advance expired states first so stale timers never block valid taps
  const auto = maybeAutoAdvanceMatchState(state, manifest, nowMs);
  const curr = auto.state;
  const expectedSeq = payload.expectedSeq !== undefined ? Number(payload.expectedSeq) : undefined;
  const isStaleSeq = Number.isFinite(expectedSeq) && expectedSeq < curr.seq;

  if (curr.phase === 'MATCH_FINISH') {
    return { ok: true, changed: auto.advanced, idempotent: true, state: curr };
  }

  switch (action) {
    case 'submit_turn': {
      const role = payload.role === 'answerer' ? 'answerer' : 'asker';
      if (role === 'asker') {
        if (curr.phase !== 'ASKER_TURN') {
          return { ok: true, changed: auto.advanced, idempotent: true, state: curr };
        }
        if (caller !== String(curr.askerId)) {
          return { ok: false, changed: auto.advanced, errorCode: 'NOT_ACTIVE_ACTOR', error: 'Only the Asker can submit this question.', state: curr };
        }
        const compactTurn = sanitizeCompactTurn(payload.turn, 'asker', nowMs);
        const turnIsUnsafe = Boolean(compactTurn.auditJson?.unsafe);
        const rawQ = String(
          payload.lockedQuestion || (turnIsUnsafe ? '' : compactTurn.writtenText) || ''
        )
          .trim()
          .slice(0, 260);
        const qSource = payload.questionSource === 'backup' || (turnIsUnsafe && !payload.lockedQuestion) ? 'backup' : 'player';
        const qQuality =
          qSource === 'backup' || payload.questionQuality === 'backup'
            ? 'backup'
            : payload.questionQuality === 'weak'
            ? 'weak'
            : 'valid';
        const next = {
          ...curr,
          seq: curr.seq + 1,
          phase: 'ASKER_RESULT',
          lockedQuestion: rawQ || 'What do you think about this topic?',
          questionSource: qSource,
          questionQuality: qQuality,
          askerTurn: compactTurn,
          resultExtended: false,
          phaseStartedAt: nowMs,
          phaseEndsAt: nowMs + FSM_TIMING.RESULT_HOLD_MS,
          updatedAt: nowMs,
        };
        return { ok: true, changed: true, idempotent: false, state: next };
      }

      // answerer submit
      if (curr.phase !== 'ANSWERER_TURN') {
        return { ok: true, changed: auto.advanced, idempotent: true, state: curr };
      }
      if (caller !== String(curr.answererId)) {
        return { ok: false, changed: auto.advanced, errorCode: 'NOT_ACTIVE_ACTOR', error: 'Only the Answerer can submit this answer.', state: curr };
      }
      const compactTurn = sanitizeCompactTurn(payload.turn, 'answerer', nowMs);
      const withAns = { ...curr, answererTurn: compactTurn };
      const entry = buildRoundHistoryEntry(withAns, nowMs);
      const next = {
        ...withAns,
        seq: curr.seq + 1,
        phase: 'ANSWERER_RESULT',
        roundHistory: upsertRoundHistory(curr.roundHistory, entry),
        resultExtended: false,
        phaseStartedAt: nowMs,
        phaseEndsAt: nowMs + FSM_TIMING.RESULT_HOLD_MS,
        updatedAt: nowMs,
      };
      return { ok: true, changed: true, idempotent: false, state: next };
    }

    case 'advance_phase': {
      // Idempotent guard: stale expectedSeq safely returns current authoritative state
      if (isStaleSeq) {
        return { ok: true, changed: auto.advanced, idempotent: true, state: curr };
      }
      // During active writing/speaking turns, only timer expiry can force-advance via advance_phase
      if (curr.phase === 'ASKER_TURN' || curr.phase === 'ANSWERER_TURN') {
        return { ok: true, changed: auto.advanced, idempotent: true, state: curr };
      }
      // During ROUND_INTRO, advance_phase only transitions once deadline passed (use ready_next_round for fast-start)
      if (curr.phase === 'ROUND_INTRO' && nowMs < Number(curr.phaseEndsAt || 0)) {
        return { ok: true, changed: auto.advanced, idempotent: true, state: curr };
      }
      // During ASKER_RESULT / ANSWERER_RESULT, require BOTH players ready (or 60s timer expiry)
      if (
        (curr.phase === 'ASKER_RESULT' || curr.phase === 'ANSWERER_RESULT') &&
        nowMs < Number(curr.phaseEndsAt || 0) &&
        (Array.isArray(curr.readyUserIds) ? curr.readyUserIds.length : 0) < 2
      ) {
        return { ok: true, changed: auto.advanced, idempotent: true, state: curr };
      }
      // During multi-round ROUND_SUMMARY, require both players ready (or timer expiry)
      const isLastRound = curr.roundIndex + 1 >= Number(curr.totalRounds || 1);
      if (curr.phase === 'ROUND_SUMMARY' && !isLastRound && nowMs < Number(curr.phaseEndsAt || 0)) {
        return { ok: true, changed: auto.advanced, idempotent: true, state: curr };
      }
      const next = advanceOneTimedStep(curr, manifest, nowMs);
      return { ok: true, changed: true, idempotent: false, state: next };
    }

    case 'ready_result':
    case 'ready_next_round': {
      const isResultStage = curr.phase === 'ASKER_RESULT' || curr.phase === 'ANSWERER_RESULT';
      if (
        curr.phase !== 'ROUND_SUMMARY' &&
        curr.phase !== 'ROUND_INTRO' &&
        !isResultStage
      ) {
        return { ok: true, changed: auto.advanced, idempotent: true, state: curr };
      }
      if (
        payload.roundIndex !== undefined &&
        Number(payload.roundIndex) !== curr.roundIndex
      ) {
        return { ok: true, changed: auto.advanced, idempotent: true, state: curr };
      }
      if (
        typeof payload.stage === 'string' &&
        payload.stage &&
        payload.stage !== curr.phase
      ) {
        return { ok: true, changed: auto.advanced, idempotent: true, state: curr };
      }
      const isLastRound = curr.roundIndex + 1 >= Number(curr.totalRounds || 1);
      const readySet = new Set(Array.isArray(curr.readyUserIds) ? curr.readyUserIds.map(String) : []);
      readySet.add(caller);
      const readyUserIds = Array.from(readySet);

      // Final round View Final Results jumps straight to MATCH_FINISH on tap
      if (curr.phase === 'ROUND_SUMMARY' && isLastRound) {
        const next = advanceOneTimedStep(curr, manifest, nowMs);
        return { ok: true, changed: true, idempotent: false, state: next };
      }

      if (readyUserIds.length >= 2) {
        const next = advanceOneTimedStep({ ...curr, readyUserIds }, manifest, nowMs);
        return { ok: true, changed: true, idempotent: false, state: next };
      }

      const changedReady = readyUserIds.length !== (curr.readyUserIds || []).length;
      if (!changedReady) {
        return { ok: true, changed: auto.advanced, idempotent: true, state: curr };
      }
      const next = {
        ...curr,
        seq: curr.seq + 1,
        readyUserIds,
        updatedAt: nowMs,
      };
      return { ok: true, changed: true, idempotent: false, state: next };
    }

    case 'extend_result_hold': {
      if (curr.phase !== 'ASKER_RESULT' && curr.phase !== 'ANSWERER_RESULT') {
        return { ok: true, changed: auto.advanced, idempotent: true, state: curr };
      }
      if (curr.resultExtended) {
        return { ok: true, changed: auto.advanced, idempotent: true, state: curr };
      }
      const maxEndsAt = Number(curr.phaseStartedAt || nowMs) + FSM_TIMING.RESULT_MAX_HOLD_MS;
      const nextEndsAt = Math.min(maxEndsAt, Number(curr.phaseEndsAt || nowMs) + FSM_TIMING.RESULT_EXTEND_MS);
      const next = {
        ...curr,
        seq: curr.seq + 1,
        resultExtended: true,
        phaseEndsAt: Math.max(Number(curr.phaseEndsAt || 0), nextEndsAt),
        updatedAt: nowMs,
      };
      return { ok: true, changed: true, idempotent: false, state: next };
    }

    case 'set_sub_step': {
      const sub = payload.subStep === 'speak' || payload.subStep === 'audit' ? payload.subStep : 'write';
      if (curr.phase === 'ASKER_TURN' && caller === String(curr.askerId)) {
        if (curr.askerSubStep === sub) return { ok: true, changed: auto.advanced, idempotent: true, state: curr };
        return {
          ok: true,
          changed: true,
          idempotent: false,
          state: { ...curr, seq: curr.seq + 1, askerSubStep: sub, updatedAt: nowMs },
        };
      }
      if (curr.phase === 'ANSWERER_TURN' && caller === String(curr.answererId)) {
        if (curr.answererSubStep === sub) return { ok: true, changed: auto.advanced, idempotent: true, state: curr };
        return {
          ok: true,
          changed: true,
          idempotent: false,
          state: { ...curr, seq: curr.seq + 1, answererSubStep: sub, updatedAt: nowMs },
        };
      }
      return { ok: true, changed: auto.advanced, idempotent: true, state: curr };
    }

    case 'set_turn_privacy': {
      const role = payload.role === 'answerer' ? 'answerer' : 'asker';
      const targetTurn = role === 'answerer' ? curr.answererTurn : curr.askerTurn;
      const ownerId = role === 'answerer' ? String(curr.answererId || '') : String(curr.askerId || '');
      if (caller !== ownerId) {
        return {
          ok: false,
          changed: auto.advanced,
          errorCode: 'NOT_TURN_OWNER',
          error: 'Only the turn owner can change breakdown privacy.',
          state: curr,
        };
      }
      if (!targetTurn || typeof targetTurn !== 'object') {
        return { ok: true, changed: auto.advanced, idempotent: true, state: curr };
      }
      const allowedPhase =
        role === 'asker'
          ? curr.phase === 'ASKER_RESULT' || curr.phase === 'ROUND_SUMMARY' || curr.phase === 'ANSWERER_TURN' || curr.phase === 'ANSWERER_RESULT'
          : curr.phase === 'ANSWERER_RESULT' || curr.phase === 'ROUND_SUMMARY';
      if (!allowedPhase) {
        return { ok: true, changed: auto.advanced, idempotent: true, state: curr };
      }
      const nextShared = payload.shared === true;
      // Safety invariant: NEVER allow un-redacting unsafe/flagged content
      if (nextShared && targetTurn.auditJson?.unsafe === true) {
        return {
          ok: false,
          changed: auto.advanced,
          errorCode: 'UNSAFE_TURN_LOCKED',
          error: 'This turn stays private automatically.',
          state: curr,
        };
      }
      if (Boolean(targetTurn.shareBreakdown) === nextShared) {
        return { ok: true, changed: auto.advanced, idempotent: true, state: curr };
      }
      const updatedTurn = { ...targetTurn, shareBreakdown: nextShared, updatedAt: nowMs };
      const next = {
        ...curr,
        seq: curr.seq + 1,
        askerTurn: role === 'asker' ? updatedTurn : curr.askerTurn,
        answererTurn: role === 'answerer' ? updatedTurn : curr.answererTurn,
        updatedAt: nowMs,
      };
      return { ok: true, changed: true, idempotent: false, state: next };
    }

    case 'pause_match': {
      if (curr.paused === true) {
        return { ok: true, changed: auto.advanced, idempotent: true, state: curr };
      }
      if (curr.phase === 'LOBBY_READY' || curr.phase === 'MATCH_FINISH') {
        return { ok: true, changed: auto.advanced, idempotent: true, state: curr };
      }
      const remainingMs =
        Number(curr.phaseEndsAt || 0) > 0
          ? Math.max(0, Number(curr.phaseEndsAt) - nowMs)
          : 0;
      const next = {
        ...curr,
        seq: curr.seq + 1,
        paused: true,
        pausedByUserId: caller,
        pausedByName: String(payload.name || 'Opponent').slice(0, 48),
        pausedAt: nowMs,
        pauseRemainingMs: remainingMs,
        phaseEndsAt: 0,
        updatedAt: nowMs,
      };
      return { ok: true, changed: true, idempotent: false, state: next };
    }

    case 'resume_match': {
      if (!curr.paused) {
        return { ok: true, changed: auto.advanced, idempotent: true, state: curr };
      }
      const savedMs = Number(curr.pauseRemainingMs || 0);
      const nextEndsAt =
        curr.phase === 'MATCH_FINISH'
          ? 0
          : savedMs > 0
          ? nowMs + savedMs
          : nowMs + FSM_TIMING.RESULT_HOLD_MS;
      const next = {
        ...curr,
        seq: curr.seq + 1,
        paused: false,
        pausedByUserId: null,
        pausedByName: null,
        pausedAt: 0,
        pauseRemainingMs: 0,
        phaseEndsAt: nextEndsAt,
        updatedAt: nowMs,
      };
      return { ok: true, changed: true, idempotent: false, state: next };
    }

    default:
      return { ok: false, changed: auto.advanced, errorCode: 'UNKNOWN_ACTION', error: `Unknown match action: ${action}`, state: curr };
  }
}

/**
 * Pure server-side redaction for opponent feedback privacy (VoxDuel v2.4).
 * Strips ALL private errors, spelling/grammar fixes, transcript, suggested upgrades,
 * coaching notes, and writtenText whenever viewerUserId !== turn owner.
 * Numeric scores, qualityLevel, WPM, and challenge cleared status remain visible.
 */
export function redactTurnForOpponent(turn) {
  if (!turn || typeof turn !== 'object') return null;
  const audit = turn.auditJson && typeof turn.auditJson === 'object' ? turn.auditJson : null;
  const ownerExplicitlyShared = turn.shareBreakdown === true && audit?.unsafe !== true;

  // Owner explicitly lifted privacy on the server: reveal read-only breakdown (still strip internal safety flags)
  if (ownerExplicitlyShared) {
    const safeAudit = audit
      ? {
          ...audit,
          unsafe: undefined,
          questionReplaced: undefined,
          sharedByOwner: true,
        }
      : null;
    return {
      ...turn,
      shareBreakdown: true,
      sharedByOwner: true,
      redacted: false,
      auditJson: safeAudit,
    };
  }

  const writeScore = Number(audit?.writing?.score ?? turn.writeScore ?? 0);
  const redactedAudit = audit
    ? {
        ...audit,
        writing: {
          score: writeScore,
          grammarScore: writeScore,
          spellingScore: writeScore,
          mechanicsScore: writeScore,
          typeTokenRatio: 0,
          grammarIssues: [],
          issues: [],
          misspelledWords: [],
          spellingFixes: [],
          collocationFixes: [],
          correctedTokens: [],
          correctedText: '',
          suggestedFix: null,
          suggestedUpgrade: null,
        },
        transcriptUsed: '',
        pronunciationWords: [],
        alignments: [],
        wordDiffs: [],
        extraSpokenWords: [],
        feedbackItems: [],
        tip: '',
        cappedReason: null,
        unsafe: undefined,
        questionReplaced: undefined,
        sharedByOwner: false,
        turnSkills: { failedSkills: [], passedSkills: [] },
        challengeOutcome: audit.challengeOutcome
          ? {
              id: audit.challengeOutcome.id,
              tier: audit.challengeOutcome.tier,
              title: audit.challengeOutcome.title,
              cleared: Boolean(audit.challengeOutcome.cleared),
              note: '',
              bonusPts: Number(audit.challengeOutcome.bonusPts || 0),
              coinMultiplier: Number(audit.challengeOutcome.coinMultiplier || 1),
            }
          : undefined,
        ...(audit.qaNote !== undefined ? { qaNote: '' } : {}),
        ...(audit.crossModalRepairs !== undefined ? { crossModalRepairs: [] } : {}),
        ...(audit.gate ? { gate: { ...audit.gate, reason: null } } : {}),
      }
    : null;

  return {
    role: turn.role,
    timedOut: Boolean(turn.timedOut),
    overallScore: Number(turn.overallScore || 0),
    writeScore: Number(turn.writeScore || 0),
    speakScore: Number(turn.speakScore || 0),
    topicScore: Number(turn.topicScore || 0),
    qaMatchScore: Number(turn.qaMatchScore || 0),
    voiceMatchPct: Number(turn.voiceMatchPct || 0),
    wpm: Number(turn.wpm || 0),
    qualityLevel: turn.qualityLevel,
    transcript: '',
    suggestedUpgrade: '',
    writtenText: '',
    note: '',
    shareBreakdown: false,
    sharedByOwner: false,
    redacted: true,
    auditJson: redactedAudit,
    updatedAt: turn.updatedAt,
  };
}

export function redactMatchStateForViewer(state, viewerUserId) {
  if (!isValidMatchState(state)) return state;
  const viewer = String(viewerUserId || '');
  if (!viewer) return state;
  const isAskerOwner = viewer === String(state.askerId || '');
  const isAnswererOwner = viewer === String(state.answererId || '');
  if (isAskerOwner && isAnswererOwner) return state;
  return {
    ...state,
    askerTurn: isAskerOwner ? state.askerTurn : redactTurnForOpponent(state.askerTurn),
    answererTurn: isAnswererOwner ? state.answererTurn : redactTurnForOpponent(state.answererTurn),
  };
}
