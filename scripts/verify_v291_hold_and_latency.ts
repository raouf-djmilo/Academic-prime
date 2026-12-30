// Verification Suite for VoxDuel v2.9.1 — 60s Hold, Mutual Continue (1/2 -> 2/2),
// Timeout Alignment, Server-Timing, Answerer Criteria Honesty, Focus Next & 2x Cap
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
// @ts-ignore shared pure JS module
import {
  FSM_TIMING,
  applyMatchAction,
  createInitialMatchState,
  maybeAutoAdvanceMatchState,
} from '../tgcloud/lib/matchStateFsm.js';
// @ts-ignore shared pure JS module
import { TICKET_ECONOMY } from '../tgcloud/lib/ticketEconomy.js';
import { VERDICT_HOLD_MS } from '../src/games/cartridges/vox-duel/lockstepFsm';
import {
  VOX_AUDIT_TIMEOUT_GOLD_MS,
  VOX_AUDIT_TIMEOUT_MS,
  VOX_AUDIT_TIMEOUT_SILVER_MS,
  resolveAuditTimeoutMs,
} from '../src/games/cartridges/vox-duel/auditContract';
import { GEMINI_TIMEOUT_MS } from '../workers/vox-audit/src/gemini';
import { buildVerdictCriteriaChips } from '../src/games/cartridges/vox-duel/roundInsights';
import type { AnswerAuditResult } from '../src/games/cartridges/vox-duel/types';

const ROOT = process.cwd();

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function makeMinimalAnswerAudit(overrides: Partial<AnswerAuditResult> = {}): AnswerAuditResult {
  return {
    overallScore: 55,
    qaMatchScore: 68,
    qaTypeLabel: 'Direct',
    qaNote: 'Clear reply.',
    topic: { score: 70, coreHits: [], contextHits: [], contentWordCount: 8, depthRatio: 1, onTopic: true },
    writing: {
      score: 48,
      grammarScore: 48,
      spellingScore: 90,
      mechanicsScore: 90,
      typeTokenRatio: 0.9,
      grammarIssues: [],
      issues: [],
      misspelledWords: [],
      spellingFixes: [],
      collocationFixes: [],
      correctedTokens: [],
      correctedText: 'I usually split bills.',
      suggestedFix: null,
      suggestedUpgrade: null,
    },
    voiceMatchPct: 80,
    alignments: [],
    wordDiffs: [],
    acoustic: {
      score: 70, wpm: 108, paceScore: 100, fluencyScore: 95, voicedRatio: 0.9,
      clarityScore: 70, pausePenalty: 0,
      prosody: { score: 75, startF0Hz: 180, endF0Hz: 200, pitchVarianceRatio: 0.2, risingEnding: false, label: 'Natural' },
      paceLabel: 'Natural & Confident', paceHint: 'Ideal pace',
    },
    speechMode: 'gemini_audio',
    timeBonus: 0,
    transcriptUsed: 'I usually split bills',
    feedbackItems: [],
    tip: '',
    qualityLevel: 2,
    tenseMismatch: false,
    turnSkills: { failedSkills: ['missing_article'], passedSkills: [] },
    ...overrides,
  };
}

function main() {
  // ── 1. Unified 60s Result Hold + Mutual Continue (1/2 -> 2/2) ──────────
  assert.equal(FSM_TIMING.RESULT_HOLD_MS, 60_000, 'Server RESULT_HOLD_MS must be 60s');
  assert.equal(VERDICT_HOLD_MS, 60_000, 'Client VERDICT_HOLD_MS must match server 60s');

  const manifest = {
    totalRounds: 1,
    schedule: [{ askerUserId: '101', answererUserId: '202', topicId: 'coffee-shop', challengeId: 'clean_classic', challengeTier: 1 }],
  };
  const init = createInitialMatchState({ manifest, seats: ['101', '202'], nowMs: 1000 });
  const toAsker = applyMatchAction({ state: init, manifest, action: 'advance_phase', callerId: '101', participantIds: ['101', '202'], nowMs: 9000 });
  const askerDone = applyMatchAction({
    state: toAsker.state, manifest, action: 'submit_turn', callerId: '101', participantIds: ['101', '202'],
    payload: { role: 'asker', lockedQuestion: 'Why do you like cafes?', turn: { role: 'asker', overallScore: 75, writeScore: 75, speakScore: 75, voiceMatchPct: 80, wpm: 120, writtenText: 'Why do you like cafes?' } },
    nowMs: 15_000,
  });
  assert.equal(askerDone.state.phase, 'ASKER_RESULT');
  const resultDeadline = askerDone.state.phaseEndsAt;
  assert.equal(resultDeadline, 15_000 + 60_000, 'ASKER_RESULT deadline must be +60s');

  // Single advance_phase tap MUST NOT pull opponent out before 60s
  const singleAdvance = applyMatchAction({
    state: askerDone.state, manifest, action: 'advance_phase', callerId: '101', participantIds: ['101', '202'], nowMs: 20_000,
  });
  assert.equal(singleAdvance.state.phase, 'ASKER_RESULT', 'Single advance_phase must NOT skip 60s hold');

  // Wrong stage click rejected cleanly (idempotent)
  const staleStage = applyMatchAction({
    state: askerDone.state, manifest, action: 'ready_result', callerId: '101', participantIds: ['101', '202'],
    payload: { roundIndex: 0, stage: 'ANSWERER_RESULT' },
    nowMs: 20_500,
  });
  assert.equal(staleStage.idempotent, true);
  assert.equal((staleStage.state.readyUserIds || []).length, 0);

  // Wrong roundIndex click rejected cleanly
  const staleRound = applyMatchAction({
    state: askerDone.state, manifest, action: 'ready_result', callerId: '101', participantIds: ['101', '202'],
    payload: { roundIndex: 1, stage: 'ASKER_RESULT' },
    nowMs: 20_600,
  });
  assert.equal(staleRound.idempotent, true);

  // Player 1 presses Continue -> 1/2 (stays on ASKER_RESULT)
  const p1Ready = applyMatchAction({
    state: askerDone.state, manifest, action: 'ready_result', callerId: '101', participantIds: ['101', '202'],
    payload: { roundIndex: 0, stage: 'ASKER_RESULT' },
    nowMs: 21_000,
  });
  assert.equal(p1Ready.state.phase, 'ASKER_RESULT', '1/2 ready must stay on ASKER_RESULT');
  assert.deepEqual(p1Ready.state.readyUserIds, ['101']);
  assert.equal(p1Ready.state.phaseEndsAt, resultDeadline, '1/2 ready must not alter phaseEndsAt');

  // set_turn_privacy MUST preserve phaseEndsAt and readyUserIds
  const afterPrivacy = applyMatchAction({
    state: p1Ready.state, manifest, action: 'set_turn_privacy', callerId: '101', participantIds: ['101', '202'],
    payload: { role: 'asker', shared: true },
    nowMs: 22_000,
  });
  assert.equal(afterPrivacy.state.phaseEndsAt, resultDeadline, 'set_turn_privacy must preserve phaseEndsAt');
  assert.deepEqual(afterPrivacy.state.readyUserIds, ['101'], 'set_turn_privacy must preserve readyUserIds');

  // Player 2 presses Continue -> 2/2 advances IMMEDIATELY
  const p2Ready = applyMatchAction({
    state: afterPrivacy.state, manifest, action: 'ready_result', callerId: '202', participantIds: ['101', '202'],
    payload: { roundIndex: 0, stage: 'ASKER_RESULT' },
    nowMs: 23_000,
  });
  assert.equal(p2Ready.state.phase, 'ANSWERER_TURN', '2/2 ready must advance immediately');

  // Timeout at +60s bypasses 2/2 automatically
  const timeoutRes = maybeAutoAdvanceMatchState(p1Ready.state, manifest, resultDeadline);
  assert.equal(timeoutRes.advanced, true);
  assert.equal(timeoutRes.state.phase, 'ANSWERER_TURN', '60s timeout must auto-advance past 1/2');

  // ── 2. Timeout Alignment, Zero 380ms Wait & Server-Timing ─────────────
  assert.ok(VOX_AUDIT_TIMEOUT_MS > GEMINI_TIMEOUT_MS, `Client timeout (${VOX_AUDIT_TIMEOUT_MS}) must exceed Worker timeout (${GEMINI_TIMEOUT_MS})`);
  assert.equal(VOX_AUDIT_TIMEOUT_GOLD_MS, 9500);
  assert.equal(VOX_AUDIT_TIMEOUT_SILVER_MS, 13500);
  assert.equal(resolveAuditTimeoutMs('gold'), 9500);
  assert.equal(resolveAuditTimeoutMs('silver'), 13500);
  assert.equal(GEMINI_TIMEOUT_MS, 7000);

  const indexSrc = stripComments(fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/index.tsx'), 'utf8'));
  assert.ok(!indexSrc.includes('elapsed < 380'), 'Artificial 380ms delay must be removed from index.tsx');
  assert.ok(indexSrc.includes("action: 'ready_result'"), 'index.tsx must send ready_result for ASKER_RESULT / ANSWERER_RESULT');
  assert.ok(indexSrc.includes('preferCleanFreshMic: true'), 'index.tsx must keep preferCleanFreshMic: true');

  const auditContractSrc = stripComments(fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/auditContract.ts'), 'utf8'));
  assert.ok(auditContractSrc.includes('if (timedOut)'), 'postAuditForm must not retry after AbortError timeout');
  assert.ok(auditContractSrc.includes('server-timing'), 'auditContract must read Server-Timing header via console.debug');

  const workerIdxSrc = stripComments(fs.readFileSync(path.join(ROOT, 'workers/vox-audit/src/index.ts'), 'utf8'));
  assert.ok(workerIdxSrc.includes("'Server-Timing': serverTiming"), 'Worker must emit Server-Timing header');
  assert.ok(workerIdxSrc.includes("'X-Audit-Timing': xTiming"), 'Worker must emit X-Audit-Timing header');
  assert.ok(workerIdxSrc.includes('authMs') && workerIdxSrc.includes('whisperMs') && workerIdxSrc.includes('geminiMs'));

  const secSrc = fs.readFileSync(path.join(ROOT, 'workers/vox-audit/src/security.ts'), 'utf8');
  assert.ok(secSrc.includes('Server-Timing') && secSrc.includes('X-Audit-Timing'), 'CORS must expose timing headers');

  const captureSrc = stripComments(fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/voiceCapture.ts'), 'utf8'));
  assert.ok(captureSrc.includes('new MediaRecorder(stream, { mimeType: preferredMime })'), 'voiceCapture must keep preferredMime fallback without bitrate');

  // ── 3. Answerer Criteria Honesty & Role-Aware Focus Next ──────────────
  const lowWrNoTense = buildVerdictCriteriaChips('answerer', makeMinimalAnswerAudit({ writing: { ...makeMinimalAnswerAudit().writing, score: 48 }, tenseMismatch: false }));
  assert.equal(lowWrNoTense[1].label, 'Accuracy', 'wr<55 without tense error must NOT say Tense Match: Check');
  assert.notEqual(lowWrNoTense[1].value, 'Check');

  const realTenseErr = buildVerdictCriteriaChips('answerer', makeMinimalAnswerAudit({ tenseMismatch: true }));
  assert.equal(realTenseErr[1].label, 'Tense Match');
  assert.equal(realTenseErr[1].value, 'Mismatch');

  // ── 4. MatchFinishView Cleanup + 2x Daily Cap ──────────────────────────
  const finishSrc = stripComments(fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/MatchFinishView.tsx'), 'utf8'));
  assert.ok(finishSrc.includes('eligibleDoubleCoins > 0'), 'Watch Video 2x button must hide when baseCoins <= 0');
  assert.ok(finishSrc.includes('Opp ${oppAvgWpm} WPM'), 'AVG PACE opponent sublabel must include WPM unit');
  assert.ok(finishSrc.includes('whitespace-nowrap'), 'ROUND BREAKDOWN metrics must prevent WPM orphan wrap');
  assert.ok(finishSrc.includes('resolveMatchFocusSkill'), 'MatchFinishView must derive Focus Next from actual match turns first');
  assert.ok(finishSrc.includes('No voice turn') && finishSrc.includes('Topic Question') && finishSrc.includes('Timed Out'));

  assert.equal(TICKET_ECONOMY.DAILY_DOUBLE_REWARDS_CAP, 4, 'Dedicated daily 2x rewards cap must be 4');
  const walletSrc = stripComments(fs.readFileSync(path.join(ROOT, 'tgcloud/lib/ticketWallet.js'), 'utf8'));
  assert.ok(walletSrc.includes('DOUBLE_DAILY_CAP'), 'ticketWallet must enforce DOUBLE_DAILY_CAP');

  console.log('verify_v291_hold_and_latency: PASS (60s=ok, ready1of2=ok, timeouts=9500>7000, timing=ok, criteria=ok, ad2xCap=4)');
}

main();
