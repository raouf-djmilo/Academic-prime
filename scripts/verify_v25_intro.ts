// Verification Suite for VoxDuel v2.5 — Cylindrical Drum, Custom Idea Isolation & Deterministic Role Draws
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildRoleDrawSequence,
  pickTopicReelCandidates,
} from '../src/games/cartridges/vox-duel/matchConfig';
import type { TopicCard } from '../src/games/cartridges/vox-duel/types';
import { registerPackTopics, VOX_TOPIC_DECK } from '../src/games/cartridges/vox-duel/topicDeck';

const ROOT = process.cwd();

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function main() {
  // Load 300-topic bank into memory to prove ZERO leakage into Custom Idea reels!
  const rows300 = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/packs/topics-300.json'), 'utf8'));
  registerPackTopics(rows300);
  const catalogTitles = new Set<string>([
    ...rows300.map((r: { title: string }) => r.title.toLowerCase()),
    ...VOX_TOPIC_DECK.map((t) => t.title.toLowerCase()),
  ]);

  const customTopic1R: TopicCard = {
    id: 'cst_TEST1R_r1',
    domain: 'Custom',
    category: 'Custom',
    ladder: 'standard',
    title: 'Eating Out Basics',
    hint: 'Your personal view on eating out daily.',
    angle: 'Your personal view on eating out daily.',
    ideaPrompt: 'Your personal view on eating out daily.',
    exampleStarter: 'How often do you eat out?',
    isCustomIdea: true,
    conceptGraph: { core: ['eating'], actions: ['eat'], objects: ['food'] },
  };

  // (a1) 1R Custom Idea with NO preview titles -> returns ONLY [target] (direct Reveal Lock, ZERO Weekend Plans!)
  const reelSingle = pickTopicReelCandidates(9911, 0, 7, customTopic1R, 'all', 'standard', null);
  assert.equal(reelSingle.length, 1, '1R Custom Idea without preview titles must return [target] for Reveal Lock');
  assert.equal(reelSingle[0].title, 'Eating Out Basics');

  // (a2) 1R Custom Idea WITH 6 preview titles -> spins ONLY those custom titles & lands on target
  const customPreviews = [
    'Eating Out Basics',
    'Why Eating Out',
    'Eating Out Benefits',
    'Eating Out Risks',
    'Fairness in Eating',
    'Future of Dining',
  ];
  const reelCustom6 = pickTopicReelCandidates(9911, 0, 7, customTopic1R, 'all', 'standard', customPreviews);
  assert.equal(reelCustom6.length, 6, '1R Custom Idea with 6 preview titles must spin all 6 custom angles');
  assert.equal(reelCustom6[reelCustom6.length - 1].title, 'Eating Out Basics', 'Reel must land on round target');
  const allowedLower = new Set(customPreviews.map((t) => t.toLowerCase()));
  for (const item of reelCustom6) {
    assert.ok(allowedLower.has(item.title.toLowerCase()), `Unexpected leaked title in Custom reel: ${item.title}`);
    assert.ok(!catalogTitles.has(item.title.toLowerCase()), `Global 300-topic leaked into Custom reel: ${item.title}`);
  }

  // (b) RoundIntroView v2.5 copy & hygiene audit
  const introCode = stripComments(
    fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/RoundIntroView.tsx'), 'utf8')
  );
  assert.ok(!introCode.includes('GeminiStarIcon'), 'RoundIntroView must remove GeminiStarIcon');
  assert.ok(!introCode.includes('Spinning Custom Idea carousel'), 'RoundIntroView must remove clunky carousel copy');
  assert.ok(!introCode.includes('pa-confetti-piece'), 'RoundIntroView must remove rainbow confetti burst');
  assert.ok(!/>\s*Bonus\s*</.test(introCode), 'RoundIntroView must NOT show misleading Bonus pill on x1.00');
  assert.ok(introCode.includes('Standard'), 'RoundIntroView must show neutral Standard pill on x1.00');
  assert.ok(introCode.includes('Coins'), 'RoundIntroView must show explicit Coins unit on >1.00');
  assert.ok(introCode.includes('Fair Draw'), 'RoundIntroView must show Fair Draw on 1R');
  assert.ok(introCode.includes('YOU'), 'RoundIntroView must mark left avatar seat with YOU');
  assert.ok(introCode.includes('useMotionValue') && introCode.includes('useTransform'), 'RoundIntroView must project 2D drum via MotionValue');
  assert.ok(!/backdrop-blur|backdropFilter/.test(introCode), 'RoundIntroView must have ZERO backdrop-blur');
  assert.ok(!/Math\.random/.test(introCode), 'RoundIntroView must NOT use Math.random()');

  // (c) Deterministic role draw sequences across identical seeds
  for (const mode of ['fair', 'random'] as const) {
    for (const target of [0, 1] as const) {
      const s1 = buildRoleDrawSequence(54321, 0, target, mode);
      const s2 = buildRoleDrawSequence(54321, 0, target, mode);
      assert.deepEqual(s1, s2, `buildRoleDrawSequence(${mode}) must be 100% deterministic`);
      assert.equal(s1[s1.length - 1], target, `Sequence must always lock on server targetSide=${target}`);
      assert.ok(s1.length >= 4 && s1.length <= 6);
    }
  }

  console.log('VOXDUEL_V2_5_INTRO_PASS customIsolation=ok revealLock1R=ok drumProjection=ok roleDrawDet=ok zeroFakeBonus=ok');
}

main();
