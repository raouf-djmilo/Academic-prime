// Verification Suite for VoxDuel v2.7 — Ladder-Aware Scoring, /tts-question, Capped Reason & Privacy-Safe Results
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeDeterministicAuditScore,
  computeFluencyScore,
  getLadderScoringThresholds,
  normalizeAuditPayload,
} from '../workers/vox-audit/src/gemini';
import {
  TTS_MAX_CHARS,
  TTS_MODEL,
  buildTtsCacheKey,
  sanitizeTtsQuestionText,
} from '../workers/vox-audit/src/tts';
import {
  buildVerdictCriteriaChips,
  computeRoundWinningEdge,
  formatCappedReasonLabel,
} from '../src/games/cartridges/vox-duel/roundInsights';
import { redactMatchStateForViewer } from '../tgcloud/lib/matchStateFsm.js';
import type { AskerAuditResult, VoxRoundScore } from '../src/games/cartridges/vox-duel/types';

const ROOT = process.cwd();

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function main() {
  // (1) Ladder-aware deterministic scoring & backward compatibility with omitted roomLadder === 'standard'
  const stdDefault = getLadderScoringThresholds(undefined);
  const stdExplicit = getLadderScoringThresholds('standard');
  const relaxed = getLadderScoringThresholds('relaxed');
  const pro = getLadderScoringThresholds('pro');
  assert.deepEqual(stdDefault, stdExplicit, 'Default thresholds MUST match standard');
  assert.ok(relaxed.errorDensityCap > stdExplicit.errorDensityCap, 'Relaxed must allow higher error density than Standard');
  assert.ok(pro.errorDensityCap < stdExplicit.errorDensityCap, 'Pro must be stricter on error density than Standard');
  assert.equal(relaxed.textOnlyMaxOverall, 50);
  assert.equal(stdExplicit.textOnlyMaxOverall, 45);
  assert.equal(pro.textOnlyMaxOverall, 42);

  // Fluency band calibration at 100 WPM
  assert.equal(computeFluencyScore(100, true, 0, 'relaxed'), 100, '100 WPM is ideal inside Relaxed (90-145)');
  assert.equal(computeFluencyScore(100, true, 0, 'standard'), 85, '100 WPM is near-band in Standard (110-155)');
  assert.equal(computeFluencyScore(100, true, 0), 85, 'Omitted ladder defaults to Standard fluency');

  // Error density boundary: 2 errors in 5 words = 0.40
  const detRelaxed = computeDeterministicAuditScore({
    role: 'asker',
    roomLadder: 'relaxed',
    wr: 72,
    sp: 80,
    tp: 80,
    qa: 0,
    wpm: 120,
    hasAudio: true,
    transcript: 'Why do people enjoy travelling',
    ql: 3,
    errorCount: 2,
    wordCount: 5,
  });
  const detStandard = computeDeterministicAuditScore({
    role: 'asker',
    roomLadder: 'standard',
    wr: 72,
    sp: 80,
    tp: 80,
    qa: 0,
    wpm: 120,
    hasAudio: true,
    transcript: 'Why do people enjoy travelling',
    ql: 3,
    errorCount: 2,
    wordCount: 5,
  });
  assert.notEqual(detRelaxed.cappedReason, 'error_density', 'Relaxed (0.48 cap) must NOT cap 0.40 error density');
  assert.equal(detStandard.cappedReason, 'error_density', 'Standard (0.40 cap) MUST cap 0.40 error density');
  assert.ok(detRelaxed.overall > detStandard.overall, 'Relaxed must score higher than Standard at 0.40 density');

  // Pro stricter check: 1 error in 3 words = 0.333
  const detStd3 = computeDeterministicAuditScore({
    role: 'answerer',
    roomLadder: 'standard',
    wr: 78,
    sp: 80,
    tp: 80,
    qa: 80,
    wpm: 130,
    hasAudio: true,
    transcript: 'Yes I enjoy it',
    ql: 3,
    errorCount: 1,
    wordCount: 3,
  });
  const detPro3 = computeDeterministicAuditScore({
    role: 'answerer',
    roomLadder: 'pro',
    wr: 78,
    sp: 80,
    tp: 80,
    qa: 80,
    wpm: 130,
    hasAudio: true,
    transcript: 'Yes I enjoy it',
    ql: 3,
    errorCount: 1,
    wordCount: 3,
  });
  assert.notEqual(detStd3.cappedReason, 'error_density');
  assert.equal(detPro3.cappedReason, 'error_density', 'Pro (0.32 cap) MUST cap 0.333 error density');

  // (2) normalizeAuditPayload surfaces cr + fl (no_audio handled explicitly)
  const normNoAudio = normalizeAuditPayload(
    { wr: 90, sp: 0, tp: 88, qa: 0, vm: 0, ql: 3, pw: [], fx: [], up: '', tr: '', nt: 'Strong question.', nc: 'praise', er: [] },
    false,
    { role: 'asker', roomLadder: 'standard', writtenText: 'Why do people enjoy working remotely?' }
  );
  assert.equal(normNoAudio.cr, 'no_audio');
  assert.equal(normNoAudio.fl, 0);
  assert.equal(normNoAudio.sc, 45);
  assert.match(formatCappedReasonLabel('no_audio', 'standard') || '', /Max 45/);
  assert.match(formatCappedReasonLabel('no_audio', 'relaxed') || '', /Max 50/);
  assert.match(formatCappedReasonLabel('ql_closed', 'pro') || '', /72/);

  // (3) /tts-question sanitizer, 240-char cap, cache key & worker privacy/auth checks
  const cleanRes = sanitizeTtsQuestionText('<b>Why</b> do you like https://evil.test coffee?\n\t');
  assert.equal(cleanRes.ok, true);
  assert.equal(cleanRes.text, 'Why do you like coffee?');
  const tooLong = sanitizeTtsQuestionText('a '.repeat(TTS_MAX_CHARS));
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.reason, 'too_long');
  const k1 = buildTtsCacheKey(TTS_MODEL, 'Why do you travel?');
  const k2 = buildTtsCacheKey(TTS_MODEL, '  why do you travel?  ');
  assert.equal(k1, k2, 'TTS cache key must normalize casing & whitespace');
  assert.ok(k1.startsWith('tts-q:v2|'));

  const workerIdx = stripComments(fs.readFileSync(path.join(ROOT, 'workers/vox-audit/src/index.ts'), 'utf8'));
  assert.ok(workerIdx.includes("url.pathname === '/tts-question'"), 'Worker must expose /tts-question');
  assert.ok(workerIdx.includes('sanitizeTtsQuestionText(body.text)'), 'Worker TTS must read raw body.text only');
  assert.ok(workerIdx.includes('checkTtsMissRate'), 'Worker TTS must rate-limit cache misses');
  assert.ok(workerIdx.includes('TTS_CACHE_TTL_SEC'), 'Worker TTS must cache 24h on Edge');
  assert.ok(workerIdx.includes("DEFAULT_GEMINI_MODEL") && !workerIdx.includes('gemini-2.5'), 'Keep Gemini model untouched');

  // Verify index.tsx sends strictly raw locked question (NEVER suggestedUpgrade / correctedText)
  const voxIdx = stripComments(fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/index.tsx'), 'utf8'));
  assert.ok(!voxIdx.includes('const lockedQ = verdict.writing.suggestedUpgrade'), 'index.tsx MUST NOT leak suggestedUpgrade into lockedQ');
  assert.ok(voxIdx.includes('fetchQuestionTtsArrayBuffer'), 'index.tsx must prefetch Clear Voice ArrayBuffer');
  assert.ok(voxIdx.includes('questionAudioBytes={questionAudioBytes}'), 'index.tsx must wire questionAudioBytes into AnswererStageView');

  // (4) Verdict diagnostic chips & privacy redaction (cr stripped for opponent)
  const sampleAsker = {
    overallScore: 75,
    topic: { score: 86, coreHits: [], contextHits: [], contentWordCount: 5, depthRatio: 0.8, onTopic: true },
    gate: { passed: true, reason: null, wordCount: 5, questionKind: 'yes_no', hasQuestionSyntax: true, hasTrailingQuestionMark: true, entropy: 3, duplicateRatio: 0 },
    writing: { score: 84, grammarScore: 84, spellingScore: 100, mechanicsScore: 100, typeTokenRatio: 1, grammarIssues: [], issues: [], misspelledWords: [], spellingFixes: [], collocationFixes: [], correctedTokens: [], correctedText: '', suggestedFix: null, suggestedUpgrade: null },
    voiceMatchPct: 90,
    alignments: [],
    wordDiffs: [],
    crossModalRepairs: [],
    acoustic: { score: 82, wpm: 125, paceScore: 90, fluencyScore: 90, voicedRatio: 0.85, clarityScore: 82, pausePenalty: 0, prosody: { score: 80, startF0Hz: 0, endF0Hz: 0, pitchVarianceRatio: 0, risingEnding: false, label: 'Natural' }, paceLabel: 'Natural & Confident', paceHint: '' },
    speechMode: 'gemini_audio',
    timeBonus: 0,
    transcriptUsed: 'Did you enjoy working remotely',
    feedbackItems: [],
    tip: '',
    qualityLevel: 2,
    cappedReason: 'ql_closed',
    turnSkills: { failedSkills: [], passedSkills: [] },
  } satisfies AskerAuditResult;

  const chips = buildVerdictCriteriaChips('asker', sampleAsker);
  assert.equal(chips.length, 3);
  assert.equal(chips[0].value, 'Strong');
  assert.equal(chips[1].value, 'Closed Y/N');
  assert.equal(chips[2].value, 'On Angle');

  const redacted = redactMatchStateForViewer(
    {
      seq: 2,
      roundIndex: 0,
      phase: 'ASKER_RESULT',
      askerId: '100',
      answererId: '200',
      askerTurn: { role: 'asker', overallScore: 75, writeScore: 84, speakScore: 82, auditJson: sampleAsker },
      answererTurn: null,
    },
    '200'
  );
  assert.equal((redacted as { askerTurn?: { auditJson?: { cappedReason?: unknown } } }).askerTurn?.auditJson?.cappedReason, null);

  // (5) Winning Edge + legacy compatibility (missing wr/sp/tp/fl hides 4-axis strip)
  const modernRound: VoxRoundScore = {
    round: 1,
    topicTitle: 'Remote Work',
    askerUserId: '100',
    answererUserId: '200',
    askerScore: 88,
    answererScore: 72,
    askerWriteScore: 86,
    askerSpeakScore: 92,
    askerTaskScore: 90,
    askerFluencyScore: 85,
    answererWriteScore: 84,
    answererSpeakScore: 70,
    answererTaskScore: 72,
    answererFluencyScore: 80,
    questionText: 'Why do teams prefer flexible hours?',
    answerText: 'Because they balance work and family better.',
  };
  const edgeModern = computeRoundWinningEdge(modernRound, '100');
  assert.equal(edgeModern.hasAxisBreakdown, true);
  assert.match(edgeModern.edgeSummary, /\+16 pt edge from Speaking & Task focus/);

  const legacyRound: VoxRoundScore = {
    round: 1,
    topicTitle: 'Legacy Topic',
    askerUserId: '100',
    answererUserId: '200',
    askerScore: 80,
    answererScore: 70,
    questionText: 'Old Q',
    answerText: 'Old A',
  };
  const edgeLegacy = computeRoundWinningEdge(legacyRound, '100');
  assert.equal(edgeLegacy.hasAxisBreakdown, false, 'Legacy rounds without wr/sp/tp/fl MUST hide 4-axis strip');
  assert.equal(edgeLegacy.edgeSummary, '+10 pt round edge');

  // (6) Zero banned technical/AI buzzwords in UI strings
  const uiFiles = [
    'src/games/cartridges/vox-duel/AnswererStageView.tsx',
    'src/games/cartridges/vox-duel/RoundVerdictView.tsx',
    'src/games/cartridges/vox-duel/RoundClashView.tsx',
    'src/games/cartridges/vox-duel/roundInsights.ts',
  ];
  for (const rel of uiFiles) {
    const code = stripComments(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
    assert.ok(!/Clear Voice.*\b(TTS|Neural|Aura|Melo|AI|Gemini)\b/i.test(code), `Banned label near Clear Voice in ${rel}`);
    assert.ok(!/backdrop-blur|backdropFilter/.test(code), `Zero backdrop-blur in ${rel}`);
  }
  const ansCode = stripComments(fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/AnswererStageView.tsx'), 'utf8'));
  assert.ok(ansCode.includes('Clear Voice'), 'AnswererStageView must show Clear Voice badge when audio ready');
  assert.ok(ansCode.includes('preservesPitch = true'), 'AnswererStageView must preserve pitch at 0.8x speed');

  console.log('VOXDUEL_V2_7_PASS ladderCaps=ok crNoAudio=ok ttsGuard240=ok rawPrivacy=ok winningEdge=ok legacyHidden=ok');
}

main();
