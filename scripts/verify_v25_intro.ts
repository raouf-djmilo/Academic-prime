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
  // v2.6 sequential pacing & ladder hiding inside RoundIntroView
  assert.ok(introCode.includes('ROUND_INTRO_MS = 7500'), 'ROUND_INTRO_MS must remain 7500ms');
  assert.ok(introCode.includes('initialRemainingMs < 800'), 'skipAnimation clock-skew threshold must be 800ms');
  assert.ok(introCode.includes('spinDurSec = 2.65'), 'Drum spin duration must be 2.65s');
  assert.ok(introCode.includes('[0.22, 1, 0.36, 1]'), 'Drum easing must use gentle [0.22, 1, 0.36, 1] curve');
  assert.ok(!introCode.includes('LADDER_BADGE_LABELS') && !introCode.includes('ladderLabel'), 'RoundIntroView must hide ladder badge');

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

  // (d) v2.6 Custom Debate Idea typing, Space preservation, 96-char cap & zero redundant saves
  const lobbyCode = stripComments(
    fs.readFileSync(path.join(ROOT, 'src/games/ui/RoomLobbyView.tsx'), 'utf8')
  );
  const inputIdx = lobbyCode.indexOf('enterKeyHint="done"');
  assert.ok(inputIdx > 0, 'RoomLobbyView custom idea input must set enterKeyHint="done"');
  const inputBlock = lobbyCode.slice(inputIdx, inputIdx + 2200);
  const onChangeIdx = inputBlock.indexOf('onChange=');
  const placeholderIdx = inputBlock.indexOf('placeholder=');
  assert.ok(onChangeIdx > 0 && placeholderIdx > onChangeIdx, 'RoomLobbyView custom idea input must define onChange handler');
  const onChangeBody = inputBlock.slice(onChangeIdx, placeholderIdx);
  assert.ok(!onChangeBody.includes('.trim()'), 'customIdea onChange MUST NOT call .trim() (swallows trailing Space)');
  assert.ok(!onChangeBody.includes('.replace('), 'customIdea onChange MUST NOT collapse spaces with .replace()');
  assert.ok(lobbyCode.includes('value={ideaDraft}'), 'customIdea input must bind to local ideaDraft state');
  assert.ok(lobbyCode.includes('text-[16px]'), 'customIdea input must use >=16px font to prevent iOS WKWebView zoom');
  assert.ok(lobbyCode.includes('onPointerDown='), 'Recent ideas must prevent blur race via onPointerDown');
  assert.ok(lobbyCode.includes('nextNorm === lastSentIdeaNormRef.current'), 'RoomLobbyView must skip no-op customIdea updates');
  assert.ok(lobbyCode.includes('}, 1300)'), 'RoomLobbyView customIdea debounce must be calm (~1300ms)');
  assert.ok(lobbyCode.includes('handleStartMatchClick'), 'RoomLobbyView Start Match must flush ideaDraft before starting');
  assert.ok(lobbyCode.includes('{customIdeaWordCount}/12 words'), 'RoomLobbyView must render live word counter from ideaDraft');

  const shellCode = stripComments(
    fs.readFileSync(path.join(ROOT, 'src/games/ui/GameStageShell.tsx'), 'utf8')
  );
  assert.ok(shellCode.includes('nextNormIdea === prevNormIdea'), 'GameStageShell must skip redundant customIdea saves');
  assert.ok(shellCode.includes('configInFlightRef'), 'GameStageShell must track in-flight config writes across polling & Start Match');
  assert.ok(shellCode.includes('if (!silent) haptics.tap'), 'Silent customIdea autosave must not fire haptics per save');

  const roomClientCode = stripComments(
    fs.readFileSync(path.join(ROOT, 'src/games/core/roomClient.ts'), 'utf8')
  );
  const customLine = roomClientCode.match(/const customIdea = .*;/);
  assert.ok(customLine && customLine[0].includes('.slice(0, 96)'), 'roomClient.ts must align customIdea cap to 96 chars');
  assert.ok(!customLine[0].includes('.slice(0, 80)'), 'roomClient.ts must NOT truncate customIdea at 80 chars');

  const handlersCode = stripComments(
    fs.readFileSync(path.join(ROOT, 'tgcloud/lib/gameHandlers.js'), 'utf8')
  );
  assert.ok(
    handlersCode.includes("String(existingCfg.customIdea || '').trim().replace(/\\s+/g, ' ').slice(0, 96) !== normalized.customIdea"),
    'gameHandlers.js must compare normalized existingCfg.customIdea against normalized.customIdea'
  );

  // (e) v2.6 Ladder hidden in active play, Topic enlarged, Ladder shown in ALL 3 results views
  const askerCode = stripComments(
    fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/AskerStageView.tsx'), 'utf8')
  );
  const answererCode = stripComments(
    fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/AnswererStageView.tsx'), 'utf8')
  );
  const watcherCode = stripComments(
    fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/WatcherStageView.tsx'), 'utf8')
  );
  const verdictCode = stripComments(
    fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/RoundVerdictView.tsx'), 'utf8')
  );
  const clashCode = stripComments(
    fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/RoundClashView.tsx'), 'utf8')
  );
  const finishCode = stripComments(
    fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/MatchFinishView.tsx'), 'utf8')
  );

  assert.ok(!askerCode.includes('LADDER_LABELS'), 'AskerStageView must NOT display ladder in Write/Speak');
  assert.ok(askerCode.includes("text-[24px]") && askerCode.includes("text-[22px]"), 'AskerStageView must enlarge Topic title (24px Write / 22px Speak)');
  assert.ok(askerCode.includes('ladderMode={resolvedLadder}'), 'AskerStageView must forward ladderMode to RoundVerdictView');
  assert.ok(answererCode.includes('ladderMode={resolvedLadder}'), 'AnswererStageView must forward ladderMode to RoundVerdictView');
  assert.ok(!answererCode.includes('LADDER_LABELS'), 'AnswererStageView must NOT display ladder in Write/Speak');
  assert.ok(watcherCode.includes('ladderMode={ladderMode}'), 'WatcherStageView must forward ladderMode to RoundVerdictView');
  assert.ok(verdictCode.includes('ladderMode &&'), 'RoundVerdictView must render ladder pill in Results');
  assert.ok(clashCode.includes('ladderMode &&'), 'RoundClashView must render ladder pill in Round Summary');
  assert.ok(finishCode.includes('config.ladderMode') && finishCode.includes('${ladderLabel}'), 'MatchFinishView must show ladder in rulesLabel');

  console.log('VOXDUEL_V2_5_INTRO_PASS customIsolation=ok revealLock1R=ok drumProjection=ok roleDrawDet=ok zeroFakeBonus=ok');
  console.log('VOXDUEL_V2_6_PASS introSeq=ok customIdeaDraft96=ok zeroNoopBump=ok ladderResultsOnly=ok topicEnlarged=ok');
}

main();
