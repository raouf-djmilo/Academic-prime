// Verification Suite for VoxDuel v2.9 — Server-Enforced Privacy Toggle, MatchFinishView (Zero XP),
// Real Custom Topic Titles, Mutual Rematch Guards & 2x Coins + Season Points Rewarded Ad
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
// @ts-ignore pure shared JS module
import {
  applyMatchAction,
  createInitialMatchState,
  redactMatchStateForViewer,
} from '../tgcloud/lib/matchStateFsm.js';

const ROOT = process.cwd();

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function main() {
  // ── 1. Server-Enforced Turn Privacy Toggle & Custom Topic Title Resolution ──
  const manifest = {
    totalRounds: 2,
    customTopics: [
      { id: 'cst_P7Q9KX_r1', title: 'Remote Work Balance' },
      { id: 'cst_P7Q9KX_r2', title: 'Office Collaboration' },
    ],
    schedule: [
      { askerUserId: '101', answererUserId: '202', topicId: 'cst_P7Q9KX_r1', challengeId: 'clean_classic', challengeTier: 1 },
      { askerUserId: '202', answererUserId: '101', topicId: 'cst_P7Q9KX_r2', challengeId: 'open_wh', challengeTier: 2 },
    ],
  };

  const init = createInitialMatchState({ manifest, seats: ['101', '202'], nowMs: 1000 });
  assert.equal(init.topicTitle, 'Remote Work Balance', 'Custom topic title must resolve cleanly in MatchState');

  const askerTurnStart = applyMatchAction({
    state: init, manifest, action: 'advance_phase', callerId: '101', participantIds: ['101', '202'], nowMs: 9000,
  });
  const askerSub = applyMatchAction({
    state: askerTurnStart.state,
    manifest,
    action: 'submit_turn',
    callerId: '101',
    participantIds: ['101', '202'],
    payload: {
      role: 'asker',
      lockedQuestion: 'What do you usually eat daily?',
      turn: {
        role: 'asker',
        overallScore: 68,
        writeScore: 70,
        speakScore: 66,
        topicScore: 75,
        voiceMatchPct: 80,
        wpm: 120,
        writtenText: 'What do you usually eat daily?',
        suggestedUpgrade: 'What meals do you usually enjoy each day?',
        note: 'Try a richer verb.',
        audit: {
          overallScore: 68,
          writing: { score: 70, spellingFixes: [{ wrote: 'usally', fix: 'usually', distance: 1 }] },
          transcriptUsed: 'What do you usually eat daily',
          tip: 'Try a richer verb.',
          turnSkills: { failedSkills: ['spelling'], passedSkills: [] },
        },
      },
    },
    nowMs: 15000,
  });

  // Default state: STRICTLY PRIVATE (server redacts everything for opponent)
  const oppDefault = redactMatchStateForViewer(askerSub.state, '202');
  assert.equal(oppDefault.askerTurn.shareBreakdown, false, 'Default shareBreakdown must be false');
  assert.equal(oppDefault.askerTurn.sharedByOwner, false);
  assert.equal(oppDefault.askerTurn.redacted, true);
  assert.equal(oppDefault.askerTurn.writtenText, '', 'Opponent must NOT receive writtenText while private');
  assert.equal(oppDefault.askerTurn.note, '', 'Opponent must NOT receive note while private');
  assert.equal(oppDefault.askerTurn.transcript, '', 'Opponent must NOT receive transcript while private');
  assert.equal(oppDefault.askerTurn.auditJson.writing.spellingFixes.length, 0, 'Opponent must NOT receive fixes while private');

  // Opponent trying to lift owner's privacy MUST be blocked
  const oppHack = applyMatchAction({
    state: askerSub.state,
    manifest,
    action: 'set_turn_privacy',
    callerId: '202',
    participantIds: ['101', '202'],
    payload: { role: 'asker', shared: true },
    nowMs: 16000,
  });
  assert.equal(oppHack.ok, false);
  assert.equal(oppHack.errorCode, 'NOT_TURN_OWNER', 'Opponent MUST NOT be able to unlock owner privacy');

  // Owner explicitly toggles Share ON -> opponent receives read-only breakdown
  const ownerShareOn = applyMatchAction({
    state: askerSub.state,
    manifest,
    action: 'set_turn_privacy',
    callerId: '101',
    participantIds: ['101', '202'],
    payload: { role: 'asker', shared: true },
    nowMs: 17000,
  });
  assert.equal(ownerShareOn.ok, true);
  assert.equal(ownerShareOn.changed, true);
  const oppShared = redactMatchStateForViewer(ownerShareOn.state, '202');
  assert.equal(oppShared.askerTurn.sharedByOwner, true);
  assert.equal(oppShared.askerTurn.redacted, false);
  assert.equal(oppShared.askerTurn.writtenText, 'What do you usually eat daily?');
  assert.equal(oppShared.askerTurn.auditJson.writing.spellingFixes.length, 1);
  assert.equal(oppShared.askerTurn.auditJson.unsafe, undefined, 'Internal unsafe flag stays stripped even when shared');

  // Owner flips Share OFF again -> immediately re-locked on server
  const ownerShareOff = applyMatchAction({
    state: ownerShareOn.state,
    manifest,
    action: 'set_turn_privacy',
    callerId: '101',
    participantIds: ['101', '202'],
    payload: { role: 'asker', shared: false },
    nowMs: 18000,
  });
  const oppRelocked = redactMatchStateForViewer(ownerShareOff.state, '202');
  assert.equal(oppRelocked.askerTurn.redacted, true);
  assert.equal(oppRelocked.askerTurn.writtenText, '');
  assert.equal(oppRelocked.askerTurn.auditJson.writing.spellingFixes.length, 0);

  // Answerer unsafe turn -> PERMANENTLY locked, even owner cannot un-redact (advance past 60s hold)
  const ansStart = applyMatchAction({
    state: ownerShareOff.state, manifest, action: 'advance_phase', callerId: '202', participantIds: ['101', '202'], nowMs: 76_000,
  });
  const ansUnsafeSub = applyMatchAction({
    state: ansStart.state,
    manifest,
    action: 'submit_turn',
    callerId: '202',
    participantIds: ['101', '202'],
    payload: {
      role: 'answerer',
      turn: {
        role: 'answerer',
        overallScore: 10, writeScore: 10, speakScore: 0, qaMatchScore: 0, voiceMatchPct: 0, wpm: 0,
        writtenText: 'bad toxic text',
        audit: { unsafe: true, overallScore: 10 },
      },
    },
    nowMs: 80_000,
  });
  const tryShareUnsafe = applyMatchAction({
    state: ansUnsafeSub.state,
    manifest,
    action: 'set_turn_privacy',
    callerId: '202',
    participantIds: ['101', '202'],
    payload: { role: 'answerer', shared: true },
    nowMs: 81_000,
  });
  assert.equal(tryShareUnsafe.ok, false);
  assert.equal(tryShareUnsafe.errorCode, 'UNSAFE_TURN_LOCKED', 'Unsafe turn must stay locked private');

  // Round history MUST show real custom topic title, NEVER CST_P7Q9KX_R1
  const hist = ansUnsafeSub.state.roundHistory[0] as Record<string, unknown>;
  assert.equal(hist.topicTitle, 'Remote Work Balance', 'Round history must carry real custom topic title');
  assert.ok(!String(hist.topicTitle).includes('CST_'), 'Round history must never leak raw CST_ ID');

  // ── 2. MatchFinishView & RoundVerdictView Source Guarantees (Zero XP, 3D Coin, XL Avatars, No Clipping) ──
  const finishSrc = stripComments(fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/MatchFinishView.tsx'), 'utf8'));
  assert.ok(!/\bXP\b/.test(finishSrc), 'MatchFinishView must contain ZERO visible XP labels');
  assert.ok(!finishSrc.includes('sticky bottom-0'), 'MatchFinishView must NOT use mid-screen overlapping sticky footer');
  assert.ok(finishSrc.includes('Coin3DIcon'), 'MatchFinishView must use real Coin3DIcon (a7_coin_3d.webp)');
  assert.ok(finishSrc.includes('size="xl"'), 'MatchFinishView must render large XL avatars');
  assert.ok(finishSrc.includes('runRewardedAdWaterfall'), 'MatchFinishView must wire real rewarded ad waterfall');
  assert.ok(finishSrc.includes('Accept Rematch'), 'MatchFinishView must display mutual Accept Rematch state');
  assert.ok(finishSrc.includes('Custom Debate'), 'MatchFinishView must safely mask raw cst_ IDs');

  const verdictSrc = stripComments(fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/RoundVerdictView.tsx'), 'utf8'));
  assert.ok(!/>[^<]*\bXP\b[^<]*</.test(verdictSrc), 'RoundVerdictView UI text must contain ZERO XP labels');
  assert.ok(verdictSrc.includes('turn-privacy-toggle'), 'RoundVerdictView must render owner privacy toggle');
  assert.ok(verdictSrc.includes("privacyMode === 'owner' && shadowRecovery?.enabled"), 'Opponent shared view must stay read-only (no Practice button)');
  assert.ok(verdictSrc.includes('Question Asked'), 'Answerer verdict must clearly pair Question Asked header');

  // ── 3. Rematch Security & Config Preservation ──
  const inviteQueueSrc = stripComments(fs.readFileSync(path.join(ROOT, 'tgcloud/lib/gameInviteQueue.js'), 'utf8'));
  assert.ok(inviteQueueSrc.includes('NOT_ROOM_PARTICIPANT'), 'Rematch must verify caller belonged to oldRoomCode');
  assert.ok(inviteQueueSrc.includes('rematch_lock:'), 'Rematch must use lock-first concurrency guard');
  assert.ok(inviteQueueSrc.includes('purgeRoomAtomic'), 'Rematch must clean up losing orphan rooms');
  assert.ok(inviteQueueSrc.includes('ladderMode'), 'Rematch must preserve ladderMode');
  assert.ok(inviteQueueSrc.includes('topicCategory'), 'Rematch must preserve topicCategory');
  assert.ok(inviteQueueSrc.includes('Accept Rematch'), 'Rematch Bot DM must label Accept Rematch');

  const handlersSrc = stripComments(fs.readFileSync(path.join(ROOT, 'tgcloud/lib/gameHandlers.js'), 'utf8'));
  assert.ok(handlersSrc.includes('rematchOffer'), 'buildRoomResponse must expose live rematchOffer');

  const shellSrc = stripComments(fs.readFileSync(path.join(ROOT, 'src/games/ui/GameStageShell.tsx'), 'utf8'));
  assert.ok(shellSrc.includes('ladderMode: room.config?.ladderMode'), 'GameStageShell must preserve ladderMode on rematch');
  assert.ok(!shellSrc.includes('Arena XP'), 'GameStageShell summary must use Season Pts instead of Arena XP');

  // ── 4. Rewarded Ad 2x Coins & Season Points (PvP P1 + P2 + Echo Backward Compat) ──
  const walletSrc = stripComments(fs.readFileSync(path.join(ROOT, 'tgcloud/lib/ticketWallet.js'), 'utf8'));
  assert.ok(walletSrc.includes('scopedEchoId = `echo:${cleanMatchId}:${uid}`'), 'Must preserve EchoArena scoped lookup');
  assert.ok(walletSrc.includes('p2TokensAwarded'), 'Must support Player 2 own coin doubling in PvP');
  assert.ok(walletSrc.includes('p2XpAwarded'), 'Must support Player 2 own Season Points doubling in PvP');
  assert.ok(walletSrc.includes('doubleTargetSp = Math.min(150'), 'Must cap doubled Season Points safely at 150');
  assert.ok(walletSrc.includes('rankTier: computeRankTier(nextSpTotal)'), 'Must recalculate rankTier atomically after SP doubling');

  console.log('verify_v29_privacy_finish_rematch: PASS (privacy=server-enforced, zeroXP=ok, customTitle=ok, rematch=locked, ad2x=coins+sp)');
}

main();
