// Verification Suite for VoxDuel v2.4 — Reviewing UX, SpoilerDotVeil & Owner/Opponent Privacy Redaction
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { redactMatchStateForViewer } from '../tgcloud/lib/matchStateFsm.js';
import { buildOpponentSummaryVerdict } from '../src/games/cartridges/vox-duel/verdictPrivacy';
import type { AskerAuditResult } from '../src/games/cartridges/vox-duel/types';

const ROOT = process.cwd();

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function main() {
  // (a) SpoilerDotVeil & WatcherStageView privacy wiring (zero private text in DOM)
  const veilSrc = stripComments(
    fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/SpoilerDotVeil.tsx'), 'utf8')
  );
  assert.ok(veilSrc.includes('Private feedback'), 'SpoilerDotVeil must display quiet Private feedback badge');
  assert.ok(!/backdrop-blur|backdropFilter/.test(veilSrc), 'SpoilerDotVeil must have ZERO backdrop-blur');
  assert.ok(!/\bchildren\b|secretText|errorText/.test(veilSrc), 'SpoilerDotVeil must NOT accept hidden text props');

  const watcherSrc = stripComments(
    fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/WatcherStageView.tsx'), 'utf8')
  );
  assert.ok(
    watcherSrc.includes('privacyMode="opponent"') &&
      (watcherSrc.includes('writtenText=""') ||
        watcherSrc.includes("writtenText={sharedByOwner ? ownerWrittenText : ''}")),
    'WatcherStageView must pass privacyMode="opponent" and empty writtenText unless owner explicitly shared'
  );
  assert.ok(!watcherSrc.includes('GeminiStarIcon'), 'WatcherStageView must remove GeminiStarIcon');

  const verdictSrc = stripComments(
    fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/RoundVerdictView.tsx'), 'utf8')
  );
  assert.ok(
    verdictSrc.includes("privacyMode === 'opponent'") &&
      verdictSrc.includes('<SpoilerDotVeil') &&
      !verdictSrc.includes('GeminiStarIcon') &&
      !verdictSrc.includes('Model Question') &&
      !verdictSrc.includes('Model Answer') &&
      !/backdrop-blur|backdropFilter/.test(verdictSrc),
    'RoundVerdictView must gate Sections 2 & 3 behind SpoilerDotVeil for opponent and remove AI/model labels'
  );

  // (b) ReviewingStageCard copy & style compliance (zero banned AI/dev words, zero blur, zero Sparkles)
  const revSrc = stripComments(
    fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/ReviewingStageCard.tsx'), 'utf8')
  );
  const bannedRx = /\b(AI|LLM|Gemini|Worker|engine|model|prompt|vibe|bot|scorecard)\b/i;
  assert.ok(!bannedRx.test(revSrc), 'ReviewingStageCard must contain ZERO banned AI/dev terms');
  assert.ok(!/Sparkles|backdrop-blur|backdropFilter|eval-shimmer-bar/.test(revSrc), 'ReviewingStageCard must omit Sparkles, blur, and gray skeleton box');
  assert.ok(
    revSrc.includes('Reviewing Your Question') &&
      revSrc.includes('Reviewing Your Answer') &&
      revSrc.includes('Processing spoken delivery') &&
      revSrc.includes('Assessing clarity & phrasing') &&
      revSrc.includes('Assessing relevance & depth') &&
      revSrc.includes('Calculating round score') &&
      revSrc.includes('Taking a moment longer — almost ready'),
    'ReviewingStageCard must render exact calm academic copy'
  );

  // (c) Runtime redaction parity: Owner vs Opponent (server MatchState + P2P DataChannel helper)
  const sampleAskerAudit: AskerAuditResult = {
    overallScore: 78,
    qualityLevel: 3,
    topic: { score: 85, coreHits: ['work'], contextHits: [], contentWordCount: 7, depthRatio: 0.5, onTopic: true },
    writing: {
      score: 72,
      grammarScore: 70,
      spellingScore: 75,
      mechanicsScore: 80,
      typeTokenRatio: 0.8,
      grammarIssues: [{ code: 'missing_aux', message: 'Use did here', suggestion: 'you->did you', penalty: 8 }],
      issues: ['Missing auxiliary'],
      misspelledWords: ['unvrsty'],
      spellingFixes: [{ wrote: 'unvrsty', fix: 'university', distance: 2 }],
      collocationFixes: [],
      correctedTokens: ['did', 'you', 'visit'],
      correctedText: 'Why did you go to the university last night?',
      suggestedFix: 'Why did you go to the university last night?',
      suggestedUpgrade: 'Why were you at the university last night?',
    },
    voiceMatchPct: 84,
    alignments: [{ expected: 'university', spoken: 'unvrsty', status: 'near', similarity: 0.7 }],
    wordDiffs: [{ wrote: 'unvrsty', said: 'university', kind: 'swap' }],
    extraSpokenWords: ['uh'],
    pronunciationWords: ['university'],
    acoustic: {
      score: 82,
      wpm: 128,
      paceScore: 88,
      fluencyScore: 84,
      voicedRatio: 0.86,
      clarityScore: 82,
      pausePenalty: 0,
      longPauseCount: 0,
      prosody: { score: 80, startF0Hz: 0, endF0Hz: 0, pitchVarianceRatio: 0, risingEnding: false, label: 'Natural' },
      paceLabel: 'Natural & Confident',
      paceHint: 'Target band',
    },
    speechMode: 'text_only',
    timeBonus: 0,
    transcriptUsed: 'Why you in the unvrsty last night?',
    feedbackItems: [{ kind: 'grammar', title: 'Spelling', detail: 'Check spelling of university.' }],
    tip: 'Fix auxiliary verb and spelling.',
    turnSkills: { failedSkills: ['spelling'], passedSkills: [] },
    challengeOutcome: {
      id: 'past_memory',
      tier: 2,
      title: 'Past Memory',
      cleared: false,
      note: 'Use Past Simple.',
      bonusPts: 0,
      coinMultiplier: 1,
    },
    gate: {
      passed: true,
      reason: 'Small typo.',
      wordCount: 7,
      questionKind: 'wh',
      hasQuestionSyntax: true,
      hasTrailingQuestionMark: true,
      entropy: 0.8,
      duplicateRatio: 0,
    },
    crossModalRepairs: [],
  };

  const p2pRedacted = buildOpponentSummaryVerdict(sampleAskerAudit);
  assert.equal(p2pRedacted.overallScore, 78);
  assert.equal(p2pRedacted.writing.score, 72);
  assert.equal(p2pRedacted.acoustic.score, 82);
  assert.equal(p2pRedacted.acoustic.wpm, 128);
  assert.equal(p2pRedacted.transcriptUsed, '');
  assert.equal(p2pRedacted.tip, '');
  assert.equal(p2pRedacted.writing.suggestedUpgrade, null);
  assert.equal(p2pRedacted.writing.spellingFixes.length, 0);
  assert.equal(p2pRedacted.writing.grammarIssues.length, 0);
  assert.equal(p2pRedacted.feedbackItems.length, 0);
  assert.equal(p2pRedacted.pronunciationWords?.length, 0);
  assert.equal(p2pRedacted.challengeOutcome?.note, '');

  const rawState = {
    seq: 4,
    phase: 'ASKER_RESULT',
    askerId: '100',
    answererId: '200',
    askerTurn: {
      role: 'asker',
      overallScore: 78,
      writeScore: 72,
      speakScore: 82,
      topicScore: 85,
      voiceMatchPct: 84,
      wpm: 128,
      qualityLevel: 3,
      transcript: 'Why you in the unvrsty last night?',
      suggestedUpgrade: 'Why were you at the university last night?',
      writtenText: 'Why you in the unvrsty last night?',
      note: 'Fix auxiliary verb.',
      auditJson: sampleAskerAudit,
    },
    answererTurn: null,
  };

  const ownerView = redactMatchStateForViewer(rawState, '100');
  assert.equal(ownerView.askerTurn.writtenText, 'Why you in the unvrsty last night?', 'Owner MUST keep full text');
  assert.equal(ownerView.askerTurn.auditJson.writing.spellingFixes.length, 1, 'Owner MUST keep spelling fixes');

  const oppView = redactMatchStateForViewer(rawState, '200');
  assert.equal(oppView.askerTurn.redacted, true, 'Opponent turn MUST be flagged redacted');
  assert.equal(oppView.askerTurn.overallScore, 78, 'Opponent MUST still see overall score');
  assert.equal(oppView.askerTurn.writeScore, 72, 'Opponent MUST still see writing score');
  assert.equal(oppView.askerTurn.speakScore, 82, 'Opponent MUST still see speaking score');
  assert.equal(oppView.askerTurn.wpm, 128, 'Opponent MUST still see WPM');
  assert.equal(oppView.askerTurn.writtenText, '', 'Opponent MUST NOT receive writtenText');
  assert.equal(oppView.askerTurn.transcript, '', 'Opponent MUST NOT receive transcript');
  assert.equal(oppView.askerTurn.suggestedUpgrade, '', 'Opponent MUST NOT receive suggestedUpgrade');
  assert.equal(oppView.askerTurn.note, '', 'Opponent MUST NOT receive coaching note');
  assert.equal(oppView.askerTurn.auditJson.writing.spellingFixes.length, 0);
  assert.equal(oppView.askerTurn.auditJson.writing.suggestedUpgrade, null);
  assert.equal(oppView.askerTurn.auditJson.feedbackItems.length, 0);

  // (d) Custom pack cp_day quota audit (only increments on real Gemini generation)
  const ghSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/lib/gameHandlers.js'), 'utf8');
  assert.ok(
    ghSrc.includes("cacheStatus !== 'HIT' && data.source === 'gemini'") &&
      ghSrc.includes('VOX_AUDIT_URL') &&
      ghSrc.includes('X-Internal-Pack-Secret'),
    'gameHandlers.js must only increment cp_day on uncached Gemini success'
  );
  const workerIdxSrc = fs.readFileSync(path.join(ROOT, 'workers/vox-audit/src/index.ts'), 'utf8');
  assert.ok(
    workerIdxSrc.includes("if (out.source !== 'gemini')"),
    'workers/vox-audit must refund miss rate limit slot if Gemini fails / falls back'
  );

  console.log('VOXDUEL_V2_4_PRIVACY_PASS veil=ok reviewingCard=ok ownerVsOpponent=ok quotaAudit=ok');
}

main();
