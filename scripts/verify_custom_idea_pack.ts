// Verification Suite for VoxDuel v2.3 — Custom Debate Idea Architecture
// Covers:
//   (a) Debate Arc slice map for 1R/2R/3R/4R/6R with zero repeated angles
//   (b) Deterministic 0ms fallback + stem-collision repair across relaxed/standard/pro
//   (c) Safety/quality rejection (safe: false) & canonical Edge Cache key stability
//   (d) customIdeaHistory ring buffer (dedupe, useCount, max 20 cap, substring filter, delete/clear)
//   (e) Zero contamination of global topics-300.json / topicIndex300.js (0 zombie topics)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEBATE_ARC_SLICE_MAP,
  buildCustomPackCacheKey,
  buildDeterministicCustomPack,
  hasWordStemCollision,
  normalizeGeminiCustomPack,
  repairCustomRoundWords,
  sanitizeCustomIdea,
} from '../workers/vox-audit/src/customPack';
import {
  buildDeterministicCustomPack as buildServerFallbackPack,
  sliceCustomPackRounds,
  stampEphemeralRoomNodes,
} from '../tgcloud/lib/customIdeaPack.js';
import { buildMatchManifest } from '../tgcloud/lib/roleEngine.js';
import { TOPIC_INDEX_300 } from '../tgcloud/lib/topicIndex300.js';
import {
  CUSTOM_IDEA_HISTORY_MAX,
  clearCustomIdeaHistory,
  filterCustomIdeaHistory,
  readCustomIdeaHistory,
  recordCustomIdeaHistory,
  removeCustomIdeaHistoryItem,
  type StorageLike,
} from '../src/games/cartridges/vox-duel/customIdeaHistory';
import {
  clearEphemeralTopics,
  getTopicById,
  registerEphemeralTopics,
} from '../src/games/cartridges/vox-duel/topicDeck';

const ROOT = process.cwd();

function makeMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function main() {
  // (a) Slice map for 1R / 2R / 3R / 4R / 6R + zero repeated angles
  assert.deepEqual(DEBATE_ARC_SLICE_MAP[1], [0]);
  assert.deepEqual(DEBATE_ARC_SLICE_MAP[2], [0, 3]);
  assert.deepEqual(DEBATE_ARC_SLICE_MAP[3], [0, 2, 5]);
  assert.deepEqual(DEBATE_ARC_SLICE_MAP[4], [0, 2, 3, 5]);
  assert.deepEqual(DEBATE_ARC_SLICE_MAP[6], [0, 1, 2, 3, 4, 5]);

  const workerPack = buildDeterministicCustomPack({
    idea: 'AI replacing junior developer jobs',
    ladder: 'standard',
    domainHint: 'Work & Career',
  });
  assert.equal(workerPack.safe, true);
  assert.equal(workerPack.source, 'fallback');
  assert.equal(workerPack.rounds.length, 6);
  assert.equal(new Set(workerPack.rounds.map((r) => r.title)).size, 6, 'All 6 titles must be unique');
  assert.equal(new Set(workerPack.rounds.map((r) => r.angle)).size, 6, 'All 6 angles must be unique');
  for (let i = 1; i < workerPack.rounds.length; i += 1) {
    assert.ok(workerPack.rounds[i].beta > workerPack.rounds[i - 1].beta, 'Beta must escalate monotonically R1->R6');
  }

  for (const n of [1, 2, 3, 4, 6] as const) {
    const sliced = sliceCustomPackRounds(workerPack.rounds, n) as typeof workerPack.rounds;
    assert.equal(sliced.length, n, `Expected ${n} rounds for ${n}R`);
    assert.equal(new Set(sliced.map((r) => r.title)).size, n, `${n}R titles must never repeat`);
    if (n === 2) {
      assert.equal(sliced[0].roundSlot, 1);
      assert.equal(sliced[1].roundSlot, 4);
    }
    if (n === 3) {
      assert.equal(sliced[0].roundSlot, 1);
      assert.equal(sliced[1].roundSlot, 3);
      assert.equal(sliced[2].roundSlot, 6);
    }
    if (n === 4) {
      assert.deepEqual(
        sliced.map((r) => r.roundSlot),
        [1, 3, 4, 6]
      );
    }
  }

  // (b) Fallback parity + stem collision repair across all 3 ladders
  for (const ladder of ['relaxed', 'standard', 'pro'] as const) {
    const fb = buildDeterministicCustomPack({ idea: 'Remote work versus office teamwork', ladder });
    const srvFb = buildServerFallbackPack({ idea: 'Remote work versus office teamwork', ladder });
    assert.equal(fb.rounds.length, 6);
    assert.equal(srvFb.rounds.length, 6);
    for (const r of fb.rounds) {
      assert.ok(r.angle.length <= 58, `Angle too long (${r.angle.length}): ${r.angle}`);
      assert.ok(r.starterCue.length <= 65, `Starter too long (${r.starterCue.length})`);
      for (const tb of r.tabooWords) {
        assert.equal(hasWordStemCollision(r.powerWord, tb), false, `powerWord collision: ${r.powerWord} ~ ${tb}`);
        assert.equal(hasWordStemCollision(r.helperWords[0], tb), false, `helper0 collision: ${r.helperWords[0]} ~ ${tb}`);
        assert.equal(hasWordStemCollision(r.helperWords[1], tb), false, `helper1 collision: ${r.helperWords[1]} ~ ${tb}`);
      }
    }
  }

  const repaired = repairCustomRoundWords({
    powerWord: 'friends',
    tabooWords: ['friend', 'friendly'],
    helperWords: ['friendly', 'helpful'],
    ladder: 'standard',
    slotIndex: 0,
  });
  for (const tb of repaired.tabooWords) {
    assert.equal(hasWordStemCollision(repaired.powerWord, tb), false, 'Repair must eliminate powerWord stem collision');
    assert.equal(hasWordStemCollision(repaired.helperWords[0], tb), false, 'Repair must eliminate helper0 stem collision');
    assert.equal(hasWordStemCollision(repaired.helperWords[1], tb), false, 'Repair must eliminate helper1 stem collision');
  }
  assert.equal(hasWordStemCollision(repaired.tabooWords[0], repaired.tabooWords[1]), false, 'Taboo pair must not collide');

  // (c) Safety/quality rejection & canonical cache key
  assert.equal(sanitizeCustomIdea('short').ok, false);
  assert.equal(sanitizeCustomIdea('short').reason, 'too_vague');
  assert.equal(sanitizeCustomIdea('asdfgh zxcvbn qwert').ok, false);
  assert.equal(sanitizeCustomIdea('asdfgh zxcvbn qwert').reason, 'gibberish');
  assert.equal(sanitizeCustomIdea('explicit porn debate topic').ok, false);
  assert.equal(sanitizeCustomIdea('explicit porn debate topic').reason, 'unsafe');
  const unsafeRes = buildDeterministicCustomPack({ idea: 'explicit porn debate topic', ladder: 'standard' });
  assert.equal(unsafeRes.safe, false);
  assert.equal(unsafeRes.rounds.length, 0);

  const geminiReject = normalizeGeminiCustomPack(
    { safe: false, reason: 'unsafe', rounds: [] },
    { idea: 'some bad debate idea', ladder: 'pro' }
  );
  assert.equal(geminiReject?.safe, false);
  assert.equal(geminiReject?.source, 'gemini');
  assert.equal(geminiReject?.reason, 'unsafe');

  const keyA = buildCustomPackCacheKey('standard', 'Remote work vs office teamwork');
  const keyB = buildCustomPackCacheKey('standard', '  remote work vs   office teamwork\n');
  const keyPro = buildCustomPackCacheKey('pro', 'remote work vs office teamwork');
  assert.equal(keyA, 'custom-pack:v1|standard|remote work vs office teamwork');
  assert.equal(keyA, keyB, 'Cache key must normalize casing & whitespace');
  assert.notEqual(keyA, keyPro, 'Cache key must partition by ladder');

  // Room-scoped ephemeral stamping & MatchManifest wiring
  const stamped4 = stampEphemeralRoomNodes({
    rounds: workerPack.rounds,
    roomCode: 'AB12CD',
    totalRounds: 4,
    domainHint: 'Work & Career',
    ladder: 'standard',
  }) as Array<{ id: string; title: string; domain: string; category: string }>;
  assert.equal(stamped4.length, 4);
  assert.deepEqual(
    stamped4.map((n) => n.id),
    ['cst_AB12CD_r1', 'cst_AB12CD_r2', 'cst_AB12CD_r3', 'cst_AB12CD_r4']
  );
  assert.equal(stamped4[0].domain, 'Custom');
  assert.equal(stamped4[0].category, 'Custom · Work & Career');

  const manifest = buildMatchManifest({
    roomCode: 'AB12CD',
    seed: 12345,
    seats: ['100', '200'],
    totalRounds: 4,
    ladderMode: 'standard',
    customIdea: 'AI replacing junior developer jobs',
    customTopics: stamped4 as unknown as null,
  });
  assert.equal(manifest.topicCategory, 'Custom');
  assert.equal(manifest.customTopics?.length, 4);
  assert.deepEqual(
    manifest.schedule.map((s) => s.topicId),
    ['cst_AB12CD_r1', 'cst_AB12CD_r2', 'cst_AB12CD_r3', 'cst_AB12CD_r4']
  );

  // Ephemeral hydration stays isolated from global topics
  registerEphemeralTopics(manifest.customTopics);
  assert.equal(getTopicById('cst_AB12CD_r2')?.title, stamped4[1].title);
  clearEphemeralTopics();
  assert.equal(getTopicById('cst_AB12CD_r2'), undefined, 'clearEphemeralTopics must remove room nodes cleanly');

  // (d) customIdeaHistory ring buffer tests
  const mem = makeMemoryStorage();
  recordCustomIdeaHistory('Remote work vs office teamwork', 'standard', mem, 1000);
  recordCustomIdeaHistory('REMOTE work vs office teamwork', 'pro', mem, 2000);
  let hist = readCustomIdeaHistory(mem);
  assert.equal(hist.length, 1, 'Case-insensitive duplicate must merge');
  assert.equal(hist[0].useCount, 2);
  assert.equal(hist[0].lastLadder, 'pro');

  for (let i = 1; i <= 25; i += 1) {
    recordCustomIdeaHistory(`Debate topic number ${i} here`, 'relaxed', mem, 3000 + i);
  }
  hist = readCustomIdeaHistory(mem);
  assert.equal(hist.length, CUSTOM_IDEA_HISTORY_MAX, 'History must cap strictly at 20');
  assert.equal(hist[0].text, 'Debate topic number 25 here');

  const subHits = filterCustomIdeaHistory(hist, 'NUMBER 2', 5);
  assert.equal(subHits.length, 5);
  assert.ok(subHits.every((x) => x.norm.includes('number 2')));

  hist = removeCustomIdeaHistoryItem('Debate topic number 25 here', mem);
  assert.equal(hist.length, 19);
  assert.ok(!hist.some((x) => x.text === 'Debate topic number 25 here'));

  hist = clearCustomIdeaHistory(mem);
  assert.equal(hist.length, 0);

  // (e) Global 300-topic catalog untouched (0 zombie topics)
  const topics300Raw = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'public/packs/topics-300.json'), 'utf8')
  ) as Array<{ id: string; domain: string }>;
  assert.equal(topics300Raw.length, 300, 'topics-300.json must remain strictly 300 nodes');
  assert.ok(topics300Raw.every((t) => !t.id.startsWith('cst_') && t.domain !== 'Custom'));
  assert.equal(TOPIC_INDEX_300.length, 300, 'topicIndex300.js must remain strictly 300 nodes');
  assert.ok(TOPIC_INDEX_300.every((t) => !t.id.startsWith('cst_')));

  console.log('CUSTOM_IDEA_V2_3_VERIFY_PASS arcs=ok fallback=ok stemRepair=ok safety=ok cacheKey=ok history=ok zeroZombies=ok');
}

main();
