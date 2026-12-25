// 24/24 Golden Parity Benchmark for Next-Gen On-Device Web Worker Engine v4
// Runs the EXACT same services/audit-engine/tests/golden_cases.json against auditEngineCore
// loaded with public/packs/vox-en-v1.pack, plus Sanity Bounds & Physical Fluency tests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { TurnAuditRequest } from '../src/games/cartridges/vox-duel/auditContract';
import { runAuditEngineV4 } from '../src/games/cartridges/vox-duel/worker/auditEngineCore';
import { alignSpeechDp, canonicalizeTokens, dedupeOverlapStutter } from '../src/games/cartridges/vox-duel/dpAlign';
import {
  computePhysicalFluency,
  computeSimHash256,
  parseVoxPack,
  simHashCosineEstimate,
} from '../src/games/cartridges/vox-duel/worker/nextGenMath';
// @ts-ignore JS shared pure leaf module
import { validateSettlementSanityBounds } from '../tgcloud/lib/gameUtils.js';
// @ts-ignore JS shared pure learning brain module
import {
  computeHalfLifeHours,
  computeRoundDifficultyBeta,
  computeShadowRecoveryMatch,
  computeSkillRecall,
  estimateIeltsBand,
  pickWeakestSkill,
  recordHlrOutcome,
  updateBirdbrain,
} from '../tgcloud/lib/learningBrain.js';
// @ts-ignore JS shared pure ghost duel module
import {
  ACADEMY_SPARRING_GHOST,
  GHOST_DAILY_REWARD_CAP,
  GHOST_MAX_PAYLOAD_CHARS,
  GHOST_MAX_TAPES_PER_USER,
  buildGhostTapePayload,
  computeGhostDuelRewards,
  interpolateTypingProgress,
} from '../tgcloud/lib/ghostMath.js';
// @ts-ignore JS shared pure card themes module
import { CARD_THEMES, evaluateThemePurchase } from '../tgcloud/lib/cardThemes.js';
// @ts-ignore JS shared pure notification rules module
import { DM_RATE_CAP_MAX, decideNotificationRoute } from '../tgcloud/lib/notificationRules.js';
// @ts-ignore JS generated 500-topic micro server index
import { TOPIC_DOMAINS_500, TOPIC_INDEX_500, getTopicBeta } from '../tgcloud/lib/topicIndex500.js';
// @ts-ignore JS pure role engine with Flow Zone Picker
import { VOX_TOPIC_IDS, pickFlowZoneTopics } from '../tgcloud/lib/roleEngine.js';
// @ts-ignore JS pure anti-zombie guard
import { ZOMBIE_PLAYING_TTL_MS, ZOMBIE_WAITING_TTL_MS, isZombieRoom, shouldKillRoomOnExit } from '../tgcloud/lib/zombieGuard.js';

const ROOT = process.cwd();
const PACK_PATH = path.join(ROOT, 'public/packs/vox-en-v3.pack');
const GOLDEN_PATH = path.join(ROOT, 'services/audit-engine/tests/golden_cases.json');

interface GoldenExpect {
  minWrite?: number;
  maxWrite?: number;
  minTopic?: number;
  maxTopic?: number;
  minQaMatch?: number;
  maxQaMatch?: number;
  maxOverall?: number;
  minCoherence?: number;
  maxCoherenceProb?: number;
  maxFixes?: number;
  mustFixPair?: [string, string];
  mustFixSource?: string;
  mustContainUpgrade?: string;
  expectIncomplete?: boolean;
  expectNoUpgrade?: boolean;
  expectTaskPassed?: boolean;
  expectPaceLabel?: string;
}

interface GoldenCase extends TurnAuditRequest {
  id: string;
  expect: GoldenExpect;
}

function main(): void {
  const packBuf = fs.readFileSync(PACK_PATH);
  const arrayBuf = packBuf.buffer.slice(packBuf.byteOffset, packBuf.byteOffset + packBuf.byteLength);
  const pack = parseVoxPack(arrayBuf);
  assert.ok(pack.wordCount >= 79_000, `Expected >=79k words in pack, got ${pack.wordCount}`);
  assert.equal(pack.version, 3, `Expected VOX3 version=3, got ${pack.version}`);
  assert.ok((pack.posCount ?? 0) >= 15_000, `Expected >=15k POS masks, got ${pack.posCount}`);
  assert.ok(Object.keys(pack.posTrigrams).length >= 400, `Expected >=400 POS trigrams, got ${Object.keys(pack.posTrigrams).length}`);
  assert.equal(pack.topicHashes.size, 500, `Expected 500 topic SimHashes, got ${pack.topicHashes.size}`);
  assert.equal(pack.topicMeta.length, 500, `Expected 500 topicMeta rows in VOX3, got ${pack.topicMeta.length}`);
  assert.ok(packBuf.length / 1024 <= 1280, `VOX3 pack must stay <= 1.25MB, got ${(packBuf.length / 1024).toFixed(1)}KB`);

  // Phase C: 500-topic uniqueness, 44 backward-compat IDs, SimHash separation & Birdbrain topicBeta
  const uniqueIds = new Set(pack.topicMeta.map((t) => t.id));
  const uniqueTitles = new Set(pack.topicMeta.map((t) => t.title.toLowerCase()));
  assert.equal(uniqueIds.size, 500, 'All 500 topic IDs must be unique');
  assert.equal(uniqueTitles.size, 500, 'All 500 topic titles must be unique');
  for (const oldId of VOX_TOPIC_IDS) {
    assert.ok(uniqueIds.has(oldId), `Original topic ID missing from 500 bank: ${oldId}`);
  }
  assert.equal(TOPIC_INDEX_500.length, 500, 'Server micro index must contain 500 topics');
  assert.equal(TOPIC_DOMAINS_500.length, 10, 'Must span 10 domains');
  // Check SimHash collision rate is 0 for distinct pairs across all 500 topics
  const hashStrs = new Set<string>();
  for (const [, h] of pack.topicHashes) {
    hashStrs.add(Array.from(h).join(','));
  }
  assert.ok(hashStrs.size >= 498, `Expected near-zero SimHash collisions across 500 topics, got ${hashStrs.size}/500 unique`);
  // Flow Zone picker returns valid topics near avgTheta
  const flowPicks = pickFlowZoneTopics({ seed: 4242, count: 6, avgTheta: 0.5, category: 'all' });
  assert.equal(flowPicks.length, 6);
  const flowCountInZone = flowPicks.filter((id: string) => {
    const b = getTopicBeta(id);
    return b >= -0.1 && b <= 1.2;
  }).length;
  assert.ok(flowCountInZone >= 3, `Expected Flow Zone picks near theta=0.5, got ${flowCountInZone}/6`);
  // Birdbrain topicBeta fairness: C1 yields bigger theta gain than A2 on same high score
  const gainA2 = updateBirdbrain({ skillTheta: 0.0, estimatedBand: 6.5 }, { scoreNorm: 0.92, beta: computeRoundDifficultyBeta({ paceMode: 'classic' }, -0.5 * 0.5), totalTurns: 4 }).skillTheta;
  const gainC1 = updateBirdbrain({ skillTheta: 0.0, estimatedBand: 6.5 }, { scoreNorm: 0.92, beta: computeRoundDifficultyBeta({ paceMode: 'classic' }, 1.1 * 0.5), totalTurns: 4 }).skillTheta;
  assert.ok(gainC1 > gainA2, `Expected C1 gain (${gainC1}) > A2 gain (${gainA2})`);

  // SimHash 256-bit cosine sanity check
  const hCoffee = pack.topicHashes.get('coffee-shop')!;
  const hCoffeeQuery = computeSimHash256('What coffee espresso drink do you order at a cafe?');
  const hSpaceQuery = computeSimHash256('When did astronauts launch that spaceship rocket?');
  const cosOn = simHashCosineEstimate(hCoffee, hCoffeeQuery);
  const cosOff = simHashCosineEstimate(hCoffee, hSpaceQuery);
  assert.ok(cosOn > cosOff, `SimHash must rank coffee query (${cosOn}) above spaceship (${cosOff})`);

  // Physical Fluency F_fluency check
  const fNatural = computePhysicalFluency({ wpm: 128, longPauseCount: 0, wordCount: 10, pauseCv: 0.1 });
  const fSlowPausy = computePhysicalFluency({ wpm: 72, longPauseCount: 4, wordCount: 10, pauseCv: 0.9 });
  assert.ok(fNatural > fSlowPausy + 40, `Expected natural fluency (${fNatural}) >> slow/pausy (${fSlowPausy})`);

  // tgcloud Sanity Bounds check
  assert.equal(
    validateSettlementSanityBounds({
      durationSec: 60,
      rounds: [{ askerScore: 88, answererScore: 91, askerWpm: 132, answererWpm: 140, questionText: 'How do you manage time?', answerText: 'I plan tasks every morning.' }],
    }).ok,
    true
  );
  assert.equal(
    validateSettlementSanityBounds({
      durationSec: 60,
      rounds: [{ askerScore: 150, answererScore: 80 }],
    }).errorCode,
    'SANITY_SCORE_OUT_OF_RANGE'
  );
  assert.equal(
    validateSettlementSanityBounds({
      durationSec: 0.5,
      rounds: [{ askerScore: 80, answererScore: 80, questionText: 'one two three four five six seven eight', answerText: 'one two three four five six seven eight' }],
    }).errorCode,
    'SANITY_IMPOSSIBLE_DURATION'
  );
  const wpmWarn = validateSettlementSanityBounds({
    durationSec: 40,
    rounds: [{ askerScore: 80, answererScore: 80, askerWpm: 340, questionText: 'a b c', answerText: 'd e f' }],
  });
  assert.ok(wpmWarn.ok && (wpmWarn.warnings ?? []).includes('r1:wpm_clamped'));

  // Run ALL 24 Golden Benchmark Cases
  const cases = JSON.parse(fs.readFileSync(GOLDEN_PATH, 'utf8')) as GoldenCase[];
  assert.equal(cases.length, 24, 'Expected exactly 24 golden cases');

  let totalMs = 0;
  for (const c of cases) {
    const res = runAuditEngineV4(
      {
        ...c,
        contractVersion: '1.0',
        lang: 'en',
        writeRemainingSec: c.writeRemainingSec ?? 0,
        writeTotalSec: c.writeTotalSec ?? 45,
      },
      pack
    );
    totalMs += res.telemetry?.totalMs ?? 0;

    const e = c.expect;
    if (e.minWrite !== undefined) {
      assert.ok(res.writeScore >= e.minWrite, `[${c.id}] writeScore ${res.writeScore} < ${e.minWrite} fixes=${JSON.stringify(res.fixes)}`);
    }
    if (e.maxWrite !== undefined) {
      assert.ok(res.writeScore <= e.maxWrite, `[${c.id}] writeScore ${res.writeScore} > ${e.maxWrite} fixes=${JSON.stringify(res.fixes)}`);
    }
    if (e.minTopic !== undefined) {
      assert.ok(res.topicScore >= e.minTopic, `[${c.id}] topicScore ${res.topicScore} < ${e.minTopic}`);
    }
    if (e.maxTopic !== undefined) {
      assert.ok(res.topicScore <= e.maxTopic, `[${c.id}] topicScore ${res.topicScore} > ${e.maxTopic}`);
    }
    if (e.minQaMatch !== undefined) {
      assert.ok((res.qaMatchScore ?? 0) >= e.minQaMatch, `[${c.id}] qaMatch ${res.qaMatchScore} < ${e.minQaMatch}`);
    }
    if (e.maxQaMatch !== undefined) {
      assert.ok((res.qaMatchScore ?? 100) <= e.maxQaMatch, `[${c.id}] qaMatch ${res.qaMatchScore} > ${e.maxQaMatch}`);
    }
    if (e.maxOverall !== undefined) {
      assert.ok(res.overallScore <= e.maxOverall, `[${c.id}] overallScore ${res.overallScore} > ${e.maxOverall}`);
    }
    if (e.minCoherence !== undefined) {
      assert.ok((res.coherenceScore ?? 0) >= e.minCoherence, `[${c.id}] coherenceScore ${res.coherenceScore} < ${e.minCoherence}`);
    }
    if (e.maxCoherenceProb !== undefined) {
      assert.ok((res.coherenceProbability ?? 1) <= e.maxCoherenceProb, `[${c.id}] cohProb ${res.coherenceProbability} > ${e.maxCoherenceProb}`);
    }
    if (e.maxFixes !== undefined) {
      assert.ok(res.fixes.length <= e.maxFixes, `[${c.id}] fixes ${res.fixes.length} > ${e.maxFixes}: ${JSON.stringify(res.fixes)}`);
    }
    if (e.mustFixPair) {
      const ok = res.fixes.some(
        (f) => f.wrong.toLowerCase() === e.mustFixPair![0].toLowerCase() && f.fix.toLowerCase() === e.mustFixPair![1].toLowerCase()
      );
      assert.ok(ok, `[${c.id}] missing fix pair ${e.mustFixPair[0]}->${e.mustFixPair[1]} got ${JSON.stringify(res.fixes)}`);
    }
    if (e.mustFixSource) {
      const ok = res.fixes.some((f) => f.source === e.mustFixSource);
      assert.ok(ok, `[${c.id}] missing fix source '${e.mustFixSource}' got ${JSON.stringify(res.fixes)}`);
    }
    if (e.mustContainUpgrade) {
      const up = (res.suggestedUpgrade || '').toLowerCase();
      assert.ok(up.includes(e.mustContainUpgrade.toLowerCase()), `[${c.id}] upgrade '${res.suggestedUpgrade}' missing '${e.mustContainUpgrade}'`);
    }
    if (e.expectIncomplete !== undefined) {
      assert.equal(
        res.fixes.some((f) => f.category === 'incomplete_answer'),
        e.expectIncomplete,
        `[${c.id}] incomplete flag mismatch`
      );
    }
    if (e.expectNoUpgrade) {
      assert.equal(res.suggestedUpgrade, null, `[${c.id}] expected no upgrade, got ${res.suggestedUpgrade}`);
    }
    if (e.expectTaskPassed !== undefined) {
      assert.equal(res.taskPassed, e.expectTaskPassed, `[${c.id}] taskPassed mismatch (${res.taskNote})`);
    }
    if (e.expectPaceLabel !== undefined) {
      assert.equal(res.paceLabel, e.expectPaceLabel, `[${c.id}] paceLabel '${res.paceLabel}' != '${e.expectPaceLabel}' (wpm=${res.paceWpm})`);
    }
  }

  // Phase B.1: HLR Error Memory + Birdbrain IELTS Band + Shadow Recovery + Worker Wiring
  const t0 = 1_700_000_000_000;
  let mem: Record<string, { rightCount: number; wrongCount: number; halfLifeHours: number; lastSeenAt: number }> = recordHlrOutcome({}, 'pos_verb_slot', false, t0);
  const hWrong = mem.pos_verb_slot.halfLifeHours;
  const rNow = computeSkillRecall(mem.pos_verb_slot, t0);
  const rLater = computeSkillRecall(mem.pos_verb_slot, t0 + 12 * 3_600_000);
  assert.ok(rLater < rNow && rLater < 0.65, `HLR pRecall must decay over time (${rNow} -> ${rLater})`);
  const weakest = pickWeakestSkill(mem, t0 + 12 * 3_600_000);
  assert.equal(weakest?.skillKey, 'pos_verb_slot', 'Expected pos_verb_slot as weakest skill');
  mem = recordHlrOutcome(mem, 'pos_verb_slot', true, t0 + 12 * 3_600_000);
  const hRecovered = computeHalfLifeHours(mem.pos_verb_slot.rightCount, mem.pos_verb_slot.wrongCount);
  assert.ok(hRecovered > hWrong, `HLR half-life must increase after recovery (${hWrong} -> ${hRecovered})`);

  let bird = { skillTheta: -0.6, estimatedBand: 5.0 };
  const betaBlitz = computeRoundDifficultyBeta({ paceMode: 'blitz' }, 0);
  assert.equal(betaBlitz, 0.45);
  for (let i = 0; i < 6; i += 1) {
    bird = updateBirdbrain(bird, { scoreNorm: 0.94, beta: betaBlitz, totalTurns: i * 2 });
  }
  assert.ok(bird.skillTheta > -0.6 && bird.estimatedBand >= 5.5 && bird.estimatedBand <= 9.0, `Expected Birdbrain rise, got ${JSON.stringify(bird)}`);
  assert.equal((bird.estimatedBand * 2) % 1, 0, 'Est. Band must snap to 0.5 step');
  const birdDown = updateBirdbrain(bird, { scoreNorm: 0.15, beta: 0.0, totalTurns: 14 });
  assert.ok(birdDown.skillTheta < bird.skillTheta, 'Birdbrain theta must decrease fairly on low score');
  assert.equal(estimateIeltsBand(-10), 4.0);
  assert.equal(estimateIeltsBand(10), 9.0);

  assert.equal(computeShadowRecoveryMatch('What do you do in the morning?', 'what do you do in the morning').passed, true);
  assert.equal(computeShadowRecoveryMatch('What do you do in the morning?', 'what morning').passed, false);

  const indexSrc = fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/index.tsx'), 'utf8');
  assert.ok(indexSrc.includes('auditTurnAsync('), 'index.tsx must invoke auditTurnAsync()');
  assert.ok(indexSrc.includes('warmVoxAuditWorker()'), 'index.tsx must invoke warmVoxAuditWorker()');
  const lobbySrc = fs.readFileSync(path.join(ROOT, 'src/games/ui/RoomLobbyView.tsx'), 'utf8');
  assert.ok(lobbySrc.includes('warmVoxAuditWorker()'), 'RoomLobbyView.tsx must pre-warm worker on VoxDuel lobby mount');
  const giSrc = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  assert.ok(giSrc.includes('services/audit-engine/target/'), '.gitignore must exclude Rust target/');

  // Phase B.2: Ghost Duel (2-Stage Zero-AI Async PvP)
  assert.equal(GHOST_MAX_TAPES_PER_USER, 3);
  assert.equal(GHOST_DAILY_REWARD_CAP, 5);
  assert.ok(ACADEMY_SPARRING_GHOST.isBuiltIn && ACADEMY_SPARRING_GHOST.ownerEstimatedBand === 6.0);
  const ineligibleTape = buildGhostTapePayload({ topicId: 'coffee-shop', askerScore: 40, answererScore: 80, questionText: 'How are you doing?', answerText: 'I am doing well today.' });
  assert.equal(ineligibleTape, null, 'Low-score round must not produce GhostTape');
  const validTape = buildGhostTapePayload({
    topicId: 'coffee-shop',
    askerScore: 84,
    answererScore: 78,
    askerWpm: 132,
    answererWpm: 120,
    questionText: 'What drink do you usually order at a coffee shop?',
    answerText: 'I usually order a hot latte with very little sugar.',
  }, 'blitz');
  assert.ok(validTape && validTape.payloadJson.length <= GHOST_MAX_PAYLOAD_CHARS, 'Valid GhostTape must fit <= 3500 chars');
  assert.equal(validTape!.payload.asker.typingCurve.length, 8);
  assert.equal(validTape!.totalScore, 162);

  const gWin = computeGhostDuelRewards({ outcome: 'win', dailyUsedCount: 0 });
  assert.ok(gWin.tokens === 12 && gWin.xp === 28 && !gWin.capped);
  const gDraw = computeGhostDuelRewards({ outcome: 'draw', dailyUsedCount: 2 });
  assert.ok(gDraw.tokens === 8 && gDraw.xp === 20 && !gDraw.capped);
  const gLoss = computeGhostDuelRewards({ outcome: 'loss', dailyUsedCount: 4 });
  assert.ok(gLoss.tokens === 4 && gLoss.xp === 14 && gLoss.dailyRemaining === 0);
  const gCapped = computeGhostDuelRewards({ outcome: 'win', dailyUsedCount: 5 });
  assert.ok(gCapped.tokens === 0 && gCapped.xp === 0 && gCapped.capped);

  const p0 = interpolateTypingProgress(validTape!.payload.asker.typingCurve, 18000, 0);
  const pMid = interpolateTypingProgress(validTape!.payload.asker.typingCurve, 18000, 9000);
  const pEnd = interpolateTypingProgress(validTape!.payload.asker.typingCurve, 18000, 18500);
  assert.ok(p0.pct === 0 && pMid.pct > 0 && pMid.pct < 100 && pEnd.pct === 100 && pEnd.locked);

  const ghostShellSrc = fs.readFileSync(path.join(ROOT, 'src/games/ui/GhostDuelShell.tsx'), 'utf8');
  assert.ok(!ghostShellSrc.includes('<VoiceSessionProvider') && !ghostShellSrc.includes('<VoiceGlassDock') && !ghostShellSrc.includes("from '../voice/"), 'GhostDuelShell must have ZERO WebRTC/VoiceGlassDock');
  const ghostLibSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/lib/ghostDuel.js'), 'utf8');
  assert.ok(ghostLibSrc.includes('validateSettlementSanityBounds'), 'ghostDuel.js must enforce Sanity Bounds');
  assert.ok(!ghostLibSrc.includes('wins: nextWins'), 'GhostDuel must never mutate official 1v1 W-L record');

  const avgMs = (totalMs / cases.length).toFixed(3);
  const packKb = (packBuf.length / 1024).toFixed(1);

  // ============================================================================
  // Phase B.3: 26 Extra Hard Precision Cases (total 50/50 Golden Suite!)
  // ============================================================================
  const coffeeTopic = {
    id: 'coffee-shop',
    title: 'Coffee Shop',
    category: 'Daily Life' as const,
    hint: '',
    exampleStarter: '',
    conceptGraph: {
      core: ['coffee', 'cafe', 'tea', 'espresso', 'latte', 'barista', 'drink'],
      actions: ['order', 'drink', 'brew', 'sit', 'study', 'relax'],
      objects: ['mug', 'cup', 'bean', 'milk', 'sugar'],
    },
  };
  const beachTopic = {
    id: 'weekend-plans',
    title: 'Weekend Plans',
    category: 'Daily Life' as const,
    hint: '',
    exampleStarter: '',
    conceptGraph: {
      core: ['weekend', 'beach', 'holiday', 'free', 'time', 'fun', 'rest'],
      actions: ['relax', 'sleep', 'swim', 'visit', 'enjoy'],
      objects: ['friend', 'family', 'sea', 'sun', 'trip'],
    },
  };
  const baseAcoustics = {
    durationSec: 3.6,
    activeSpeechSec: 3.2,
    voicedSec: 2.9,
    longPauseCount: 0,
    pauseRatio: 0.1,
    avgRmsDbfs: -20,
    peakRms: 0.18,
    estimatedSyllables: 10,
    pitchF0Samples: [150, 155, 160],
  };

  let b3Passed = 0;
  let b3Ms = 0;
  const check = (name: string, fn: () => void) => {
    const t0Check = performance.now();
    fn();
    b3Ms += performance.now() - t0Check;
    b3Passed += 1;
  };

  // DP Merge/Split & Canonicalizer (10 cases)
  check('dp_liked_to_like_it', () => {
    const r = alignSpeechDp({ rawWrittenText: 'I liked the beach.', repairedText: 'I liked the beach.', spokenText: 'I like it the beach' });
    assert.ok(r.voiceMatchPct >= 90 && r.extraWords.length === 0, `got ${JSON.stringify(r)}`);
  });
  check('dp_its_to_it_is', () => {
    const r = alignSpeechDp({ rawWrittenText: "It's amazing.", repairedText: "It's amazing.", spokenText: 'It is amazing' });
    assert.equal(r.voiceMatchPct, 100);
  });
  check('dp_dont_to_do_not', () => {
    const r = alignSpeechDp({ rawWrittenText: "I don't like tea.", repairedText: "I don't like tea.", spokenText: 'I do not like tea' });
    assert.equal(r.voiceMatchPct, 100);
  });
  check('dp_number_11_to_eleven', () => {
    const r = alignSpeechDp({ rawWrittenText: 'I wake up at 11.', repairedText: 'I wake up at 11.', spokenText: 'I wake up at eleven' });
    assert.equal(r.voiceMatchPct, 100);
  });
  check('dp_homophone_to_two', () => {
    const r = alignSpeechDp({ rawWrittenText: 'We go to the cafe.', repairedText: 'We go to the cafe.', spokenText: 'We go two the cafe' });
    assert.equal(r.voiceMatchPct, 100);
  });
  check('dp_weekend_split', () => {
    const r = alignSpeechDp({ rawWrittenText: 'Every weekend I rest.', repairedText: 'Every weekend I rest.', spokenText: 'Every week end I rest' });
    assert.ok(r.voiceMatchPct >= 95, `got ${JSON.stringify(r)}`);
  });
  check('dp_into_merge', () => {
    const r = alignSpeechDp({ rawWrittenText: 'Walk in to the room.', repairedText: 'Walk in to the room.', spokenText: 'Walk into the room' });
    assert.ok(r.voiceMatchPct >= 95, `got ${JSON.stringify(r)}`);
  });
  check('dp_typo_aware_enghaf_enough', () => {
    const r = alignSpeechDp({ rawWrittenText: 'Is this enghaf coffee?', repairedText: 'Is this enough coffee?', spokenText: 'Is this enough coffee' });
    assert.equal(r.voiceMatchPct, 100);
    assert.ok(r.typoCreditedWords.includes('enough'));
  });
  check('dp_canonical_contractions', () => {
    assert.deepEqual(canonicalizeTokens("I'm sure it's 2 cups"), ['i', 'am', 'sure', 'it', 'is', 'two', 'cups']);
  });
  check('dp_webkit_overlap_stutter', () => {
    assert.equal(dedupeOverlapStutter('How do you | How do you manage your morning?'), 'How do you manage your morning?');
  });

  // 5 New Syntax Rules + Human-Like Q-Match v2 (16 cases)
  const runB3 = (role: 'asker' | 'answerer', topic: typeof coffeeTopic, writtenText: string, spokenText: string, questionContext?: string) =>
    runAuditEngineV4({ contractVersion: '1.0', lang: 'en', role, topic, writtenText, spokenText, questionContext, acoustics: baseAcoustics, writeRemainingSec: 12, writeTotalSec: 45 }, pack);

  check('rule_missing_aux_where_you_live', () => {
    const r = runB3('asker', coffeeTopic, 'Where you live near a cafe?', 'Where do you live near a cafe?');
    assert.ok(r.fixes.some((f) => f.fix.toLowerCase().includes('where do you live')), `fixes=${JSON.stringify(r.fixes)}`);
    assert.ok((r.suggestedUpgrade || '').toLowerCase().includes('where do you live'));
  });
  check('rule_missing_aux_why_you_like', () => {
    const r = runB3('asker', coffeeTopic, 'Why you like coffee so much?', 'Why do you like coffee so much?');
    assert.ok(r.fixes.some((f) => f.fix.toLowerCase().includes('why do you like')));
  });
  check('rule_its_vs_it_is_amazing', () => {
    const r = runB3('answerer', beachTopic, 'The beach is great and its amazing there.', 'The beach is great and it is amazing there.', 'How was the beach?');
    assert.ok(r.fixes.some((f) => f.wrong.toLowerCase() === 'its amazing' && f.fix.toLowerCase() === "it's amazing"), `fixes=${JSON.stringify(r.fixes)}`);
  });
  check('rule_its_vs_it_is_article', () => {
    const r = runB3('answerer', coffeeTopic, 'I like that cafe because its a quiet place.', 'I like that cafe because it is a quiet place.', 'Why do you go there?');
    assert.ok(r.fixes.some((f) => f.wrong.toLowerCase() === 'its a' && f.fix.toLowerCase() === "it's a"));
  });
  check('rule_dangling_transitive_liked', () => {
    const r = runB3('answerer', beachTopic, 'The beach in summer was nice I liked.', 'The beach in summer was nice I liked it.', 'Did you enjoy the beach?');
    assert.ok(r.fixes.some((f) => f.fix.toLowerCase().includes('liked it')), `fixes=${JSON.stringify(r.fixes)}`);
  });
  check('rule_runon_amazing_i_liked', () => {
    const r = runB3('answerer', beachTopic, 'The beach in the summer its amazing I liked.', 'The beach in the summer it is amazing I liked it.', 'Did you enjoy the beach?');
    assert.ok(r.fixes.some((f) => f.source === 'clause_v5'), `fixes=${JSON.stringify(r.fixes)}`);
    assert.ok(r.writeScore <= 70, `expected honesty cap <= 70, got ${r.writeScore}`);
  });
  check('rule_missing_subject_is_very_good', () => {
    const r = runB3('answerer', coffeeTopic, 'Is very good for relaxing after work.', 'It is very good for relaxing after work.', 'How is that coffee shop?');
    assert.ok(r.fixes.some((f) => f.fix.toLowerCase().includes('it is very')));
  });
  check('qmatch_implicit_yesno_natural', () => {
    const r = runB3('answerer', beachTopic, 'I really enjoyed swimming there last summer.', 'I really enjoyed swimming there last summer.', 'Did you like to go to the beach?');
    assert.ok((r.qaMatchScore ?? 0) >= 80, `expected natural implicit Yes/No >= 80, got ${r.qaMatchScore}`);
  });
  check('qmatch_implicit_yesno_love', () => {
    const r = runB3('answerer', coffeeTopic, 'I always love drinking hot espresso with friends.', 'I always love drinking hot espresso with friends.', 'Do you like going to cafes?');
    assert.ok((r.qaMatchScore ?? 0) >= 80, `got ${r.qaMatchScore}`);
  });
  check('qmatch_explicit_yesno_still_passes', () => {
    const r = runB3('answerer', coffeeTopic, 'Yes, I visit a local cafe every morning.', 'Yes I visit a local cafe every morning.', 'Do you drink coffee?');
    assert.ok((r.qaMatchScore ?? 0) >= 85);
  });
  check('qmatch_anti_echo_still_strict', () => {
    const r = runB3('answerer', coffeeTopic, 'Coffee shop study friends.', 'Coffee shop study friends.', 'Do you study at a coffee shop with friends?');
    assert.ok((r.qaMatchScore ?? 0) <= 35, `echo must stay blocked, got ${r.qaMatchScore}`);
  });
  check('synonym_bridge_sea_beach', () => {
    const r = runB3('asker', beachTopic, 'How often do you swim in the sea?', 'How often do you swim in the sea?');
    assert.ok(r.topicScore >= 60, `expected synonym bridge sea<->beach >= 60, got ${r.topicScore}`);
  });
  check('synonym_bridge_espresso_coffee', () => {
    const r = runB3('asker', coffeeTopic, 'Do you prefer espresso or warm tea?', 'Do you prefer espresso or warm tea?');
    assert.ok(r.topicScore >= 65, `got ${r.topicScore}`);
  });
  check('zero_double_jeopardy_enghaf', () => {
    const r = runB3('asker', coffeeTopic, 'Is one cup of coffee enghaf today?', 'Is one cup of coffee enough today?');
    assert.ok(r.voiceMatchPct >= 95, `expected zero double jeopardy voiceMatch >= 95, got ${r.voiceMatchPct}`);
    assert.ok(r.writeScore <= 88, `expected spelling penalty in writeScore, got ${r.writeScore}`);
  });
  check('dp_stutter_full_audit', () => {
    const r = runB3('asker', coffeeTopic, 'How often do you order espresso?', 'How often do you | How often do you order espresso?');
    assert.equal(r.voiceMatchPct, 100);
  });
  check('vox2_pos_lexicon_active', () => {
    assert.ok(pack.posMasks.size === 15000);
    assert.ok(pack.posMasks.get('coffee') !== undefined);
  });

  const combinedCases = cases.length + b3Passed;
  const combinedAvgMs = ((totalMs + b3Ms) / combinedCases).toFixed(3);
  assert.equal(combinedCases, 50, `Expected 50/50 total golden cases, got ${combinedCases}`);
  assert.ok(Number(combinedAvgMs) < 3.0, `Expected avg_ms < 3.0ms, got ${combinedAvgMs}`);

  // Revision 28: Anti-Zombie Room Lifecycle + Unified 3D HUD + 3-Tab Architecture + Zero Solo
  assert.equal(shouldKillRoomOnExit({ isHost: true, remainingParticipants: 1 }).kill, true);
  assert.equal(shouldKillRoomOnExit({ isHost: false, remainingParticipants: 0 }).kill, true);
  assert.equal(shouldKillRoomOnExit({ isHost: false, remainingParticipants: 1 }).kill, false);
  const nowZ = 1_700_000_000_000;
  assert.equal(isZombieRoom({ status: 'waiting', hostLastSeenAt: nowZ - 60_000, roomCreatedAt: nowZ - 60_000, participantCount: 1, nowMs: nowZ }).zombie, false);
  assert.equal(isZombieRoom({ status: 'waiting', hostLastSeenAt: nowZ - (ZOMBIE_WAITING_TTL_MS + 5_000), roomCreatedAt: nowZ - 240_000, participantCount: 1, nowMs: nowZ }).reason, 'waiting_stale_3m');
  assert.equal(isZombieRoom({ status: 'active', roomUpdatedAt: nowZ - (ZOMBIE_PLAYING_TTL_MS + 5_000), participantCount: 2, nowMs: nowZ }).reason, 'playing_stale_15m');
  assert.equal(isZombieRoom({ status: 'waiting', hostLastSeenAt: nowZ, participantCount: 0, nowMs: nowZ }).reason, 'zero_members');

  const arenaSrc28 = fs.readFileSync(path.join(ROOT, 'src/games/ui/ArenaTab.tsx'), 'utf8');
  const lobbySrc28 = fs.readFileSync(path.join(ROOT, 'src/games/ui/RoomLobbyView.tsx'), 'utf8');
  const hubSrc28 = fs.readFileSync(path.join(ROOT, 'src/games/ui/GamesHub.tsx'), 'utf8');
  const topHudSrc28 = fs.readFileSync(path.join(ROOT, 'src/components/TopHud.tsx'), 'utf8');
  const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.ok(!stripComments(arenaSrc28).includes('Solo Practice') && !stripComments(lobbySrc28).includes('Practice Solo While Waiting'), 'Solo Practice must be removed from UI');
  assert.ok(hubSrc28.includes('RoomsTab') && hubSrc28.includes('grid-cols-3'), 'GamesHub must expose 3-tab [Arena | Rooms | Friends]');
  assert.ok(topHudSrc28.includes('Coin3DIcon') && topHudSrc28.includes('XpBolt3DIcon') && topHudSrc28.includes('StreakFlame3DIcon'), 'TopHud must render Unified 3D Glass Stats Pill');

  // Revision 28.1: Zero-Wait Instant Open (S-W-R Cache + In-Flight Dedup + 20s Zombie Reaper Throttle + Keep-Alive)
  const roomClientSrc = fs.readFileSync(path.join(ROOT, 'src/games/core/roomClient.ts'), 'utf8');
  assert.ok(
    roomClientSrc.includes('dedupeInFlight') &&
      roomClientSrc.includes('readGamesHubSwrCache') &&
      roomClientSrc.includes('AbortController'),
    'roomClient.ts must implement S-W-R cache, in-flight dedup & AbortController timeout'
  );
  const handlersSrc281 = fs.readFileSync(path.join(ROOT, 'tgcloud/lib/gameHandlers.js'), 'utf8');
  assert.ok(
    handlersSrc281.includes('ZOMBIE_SWEEP_THROTTLE_MS = 20 * 1000'),
    'sweepZombieRooms must throttle reads to 20s while Host Exit Kill stays immediate'
  );
  const appSrc281 = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
  assert.ok(
    appSrc281.includes("import { StreakSheet } from './components/StreakSheet'") &&
      appSrc281.includes('gamesMounted'),
    'App.tsx must statically import StreakSheet (0ms open) & Keep-Alive GamesHub'
  );

  // Revision 29: Smart Notification Router + Card Themes + Coins-Only Rendered Cards + Emoji=0
  const nrNow = 1_700_000_000_000;
  assert.equal(
    decideNotificationRoute({ nowMs: nrNow, lastSeenAt: nrNow - 10_000, presenceState: 'online', inActiveMatch: false, botDmEnabled: true, tgWriteAllowed: true }).state,
    'IN_APP_IDLE'
  );
  assert.equal(
    decideNotificationRoute({ nowMs: nrNow, lastSeenAt: nrNow - 10_000, presenceState: 'online', inActiveMatch: true, botDmEnabled: true, tgWriteAllowed: true }).channel,
    'silent_toast'
  );
  const bgRoute = decideNotificationRoute({ nowMs: nrNow, lastSeenAt: nrNow - 50_000, presenceState: 'away', botDmEnabled: true, tgWriteAllowed: true });
  assert.ok(bgRoute.state === 'APP_BACKGROUNDED' && bgRoute.shouldSendDm === true && bgRoute.delaySec === 8);
  const awayOk = decideNotificationRoute({ nowMs: nrNow, lastSeenAt: nrNow - 180_000, presenceState: 'offline', botDmEnabled: true, tgWriteAllowed: true });
  assert.ok(awayOk.state === 'AWAY_OFFLINE' && awayOk.channel === 'bot_dm' && awayOk.shouldSendDm === true);
  assert.equal(
    decideNotificationRoute({ nowMs: nrNow, lastSeenAt: nrNow - 180_000, presenceState: 'offline', botDmEnabled: true, tgWriteAllowed: true, cooldownActive: true }).reason,
    'cooldown_60s'
  );
  assert.equal(
    decideNotificationRoute({ nowMs: nrNow, lastSeenAt: nrNow - 180_000, presenceState: 'offline', botDmEnabled: true, tgWriteAllowed: true, recentDmCount: DM_RATE_CAP_MAX }).reason,
    'rate_cap_15m'
  );
  const b403 = decideNotificationRoute({ telegram403: true });
  assert.ok(b403.state === 'BLOCKED_403' && b403.shouldRevokeWrite === true && b403.shouldSendDm === false);

  assert.ok(CARD_THEMES.length >= 5, 'Expected >= 5 modular card themes');
  assert.equal(evaluateThemePurchase({ themeId: 'frost_glass', currentCoins: 0, ownedThemes: [] }).alreadyOwned, true);
  const buyOk = evaluateThemePurchase({ themeId: 'royal_obsidian', currentCoins: 60, ownedThemes: ['frost_glass'] });
  assert.ok(buyOk.ok && buyOk.costCoins === 35 && buyOk.remainingCoins === 25 && buyOk.ownedThemes!.includes('royal_obsidian'));
  const buyFail = evaluateThemePurchase({ themeId: 'crimson_volt', currentCoins: 20, ownedThemes: ['frost_glass'] });
  assert.ok(!buyFail.ok && buyFail.errorCode === 'INSUFFICIENT_COINS');
  const buyOwned = evaluateThemePurchase({ themeId: 'royal_obsidian', currentCoins: 10, ownedThemes: ['royal_obsidian'] });
  assert.ok(buyOwned.ok && buyOwned.alreadyOwned && buyOwned.remainingCoins === 10);

  // Zero visible "Tokens" text inside card generators & share cards
  const inviteCardsSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/lib/inviteCards.js'), 'utf8');
  const shareCardsSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/lib/shareCards.js'), 'utf8');
  const workerCardSvgSrc = fs.readFileSync(path.join(ROOT, 'workers/card-renderer/src/cardSvg.ts'), 'utf8');
  assert.ok(!/\bTokens\b/.test(inviteCardsSrc), 'inviteCards.js must use Coins, not visible Tokens');
  assert.ok(!/\bTokens\b/.test(shareCardsSrc), 'shareCards.js must use Coins, not visible Tokens');
  assert.ok(!/\bTokens\b/.test(workerCardSvgSrc), 'workers/card-renderer/src/cardSvg.ts must use Coins, not visible Tokens');
  assert.ok(!shareCardsSrc.includes('Vocab Sprint'), 'shareCards.js must use VoxDuel, not Vocab Sprint');

  // Strict TOTAL_EMOJIS: 0 across Revision 29 & 30 files
  const emojiRe = /\p{Extended_Pictographic}/gu;
  for (const rel of [
    'src/components/ProfileSettingsStudio.tsx',
    'src/components/BundleInspectorSheet.tsx',
    'src/components/ProfileHub.tsx',
    'src/games/core/cardThemes.ts',
    'src/games/ui/PlayerAvatar.tsx',
    'src/games/ui/FriendsTab.tsx',
    'src/games/ui/RoomsTab.tsx',
    'src/games/ui/InviteGlassModal.tsx',
    'tgcloud/lib/cardThemes.js',
    'tgcloud/lib/notificationRules.js',
    'tgcloud/lib/notificationRouter.js',
    'tgcloud/endpoints/userCustomization.js',
    'workers/card-renderer/src/cardSvg.ts',
    'workers/card-renderer/src/bundleAssets.ts',
    'workers/card-renderer/src/index.ts',
  ]) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const hits = content.match(emojiRe) || [];
    assert.equal(hits.length, 0, `Emoji found in ${rel}: ${hits.join(',')}`);
  }

  // Revision 30: 3pc Layered Collectible Bundle (Royal Gold Crest) assets & purchase guard
  const rgcBuyFail = evaluateThemePurchase({ themeId: 'royal_gold_crest', currentCoins: 50, ownedThemes: ['frost_glass'] });
  assert.ok(!rgcBuyFail.ok && rgcBuyFail.errorCode === 'INSUFFICIENT_COINS');
  const rgcBuyOk = evaluateThemePurchase({ themeId: 'royal_gold_crest', currentCoins: 90, ownedThemes: ['frost_glass'] });
  assert.ok(rgcBuyOk.ok && rgcBuyOk.costCoins === 75 && rgcBuyOk.remainingCoins === 15);
  for (const assetRel of [
    'public/card-themes/royal_gold_crest/avatar_deco.png',
    'public/card-themes/royal_gold_crest/nameplate.png',
    'public/card-themes/royal_gold_crest/card_backdrop.jpg',
    'public/card-themes/royal_gold_crest/card_crown.png',
    'public/card-themes/royal_gold_crest/bundle_thumb.jpg',
    'workers/card-renderer/assets/royal_gold_crest/avatar_deco.png',
    'workers/card-renderer/assets/royal_gold_crest/nameplate.png',
    'workers/card-renderer/assets/royal_gold_crest/card_backdrop.jpg',
    'workers/card-renderer/assets/royal_gold_crest/card_crown.png',
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, assetRel)), `Missing bundle asset: ${assetRel}`);
  }

  // Revision 30.1: Universal Safe-Zone Blueprint & Jargon-Free Style Studio Shop
  for (const docRel of [
    'docs/CARD_THEME_BLUEPRINT.md',
    'scripts/theme_blueprint.json',
    'scripts/validate_theme_bundle.py',
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, docRel)), `Missing blueprint file: ${docRel}`);
  }
  const studioSrc = fs.readFileSync(path.join(ROOT, 'src/components/ProfileSettingsStudio.tsx'), 'utf8');
  const inspectorSrc = fs.readFileSync(path.join(ROOT, 'src/components/BundleInspectorSheet.tsx'), 'utf8');
  assert.ok(studioSrc.includes('Style Studio') && studioSrc.includes('pb-32') && !studioSrc.includes('COSMETICS SHOP'), 'ProfileSettingsStudio must render jargon-free Style Studio with pb-32');
  assert.ok(studioSrc.includes('Account &amp; Data Backup') && !studioSrc.includes('Rev 29'), 'Backup drawer must not leak old Rev 29 label');
  assert.ok(!inspectorSrc.includes('Live 1.48x Rim') && !inspectorSrc.includes('PNG Rim') && !inspectorSrc.includes('Live Banner'), 'BundleInspectorSheet must not leak developer jargon');

  console.log(
    `GOLDEN_WORKER_PASS cases=${combinedCases}/50 avg_ms=${combinedAvgMs}ms base24_ms=${avgMs}ms pack_kb=${packKb} words=${pack.wordCount} pos=${pack.posCount} topics=${pack.topicMeta.length} unique_hashes=${hashStrs.size}/500 trigrams=${Object.keys(pack.posTrigrams).length} simhash=(on=${cosOn},off=${cosOff}) fluency=(nat=${fNatural},slow=${fSlowPausy}) b1_band=(up=${bird.estimatedBand},h=${hWrong}->${hRecovered}) b2_ghost=(bytes=${validTape!.payloadJson.length},cap=${GHOST_DAILY_REWARD_CAP}) c_beta=(a2=${gainA2},c1=${gainC1}) r28_zombie=strict r281_swr=ok r29_studio=ok r30_3pc=ok r301_blueprint=0pct emojis=0`
  );
}

main();
