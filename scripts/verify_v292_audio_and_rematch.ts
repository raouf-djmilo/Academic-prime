// Verification Suite for VoxDuel v2.9.2 — Web Audio Clear Voice, Dynamic Silver/Gold Timeouts,
// Coins-Only 2x Ad (Rank Fairness), Decline Rematch & Zombie Rematch Room Cleanup
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
// @ts-ignore pure shared JS module
import { TICKET_ECONOMY, normalizeWalletSnapshot } from '../tgcloud/lib/ticketEconomy.js';
import {
  VOX_AUDIT_TIMEOUT_GOLD_MS,
  VOX_AUDIT_TIMEOUT_SILVER_MS,
  resolveAuditTimeoutMs,
} from '../src/games/cartridges/vox-duel/auditContract';

const ROOT = process.cwd();

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function main() {
  // ── 1. Web Audio API Clear Voice & Fallback Integrity ────────────────
  const answererSrc = stripComments(
    fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/AnswererStageView.tsx'), 'utf8')
  );
  assert.ok(answererSrc.includes('AudioContext'), 'AnswererStageView must use Web Audio API AudioContext');
  assert.ok(answererSrc.includes('decodeAudioData'), 'AnswererStageView must decode MP3 ArrayBuffer');
  assert.ok(answererSrc.includes('createBufferSource'), 'AnswererStageView must play via AudioBufferSourceNode');
  assert.ok(answererSrc.includes('createGain'), 'AnswererStageView must route via GainNode');
  assert.ok(answererSrc.includes('pendingPlayModeRef'), 'AnswererStageView must queue Listen taps during Loading...');
  assert.ok(answererSrc.includes("'Loading...'"), 'AnswererStageView must show Loading... while waiting for Clear Voice');
  assert.ok(answererSrc.includes("'Clear Voice'"), 'AnswererStageView must show Clear Voice badge when ready');
  assert.ok(answererSrc.includes("'Fallback Voice'"), 'AnswererStageView must show Fallback Voice only on failure');
  assert.ok(answererSrc.includes('onAudioPlaybackChange'), 'AnswererStageView must notify parent to duck WebRTC audio');
  // Ensure zero banned tech words appear in UI strings
  for (const banned of ['Neural', 'Aura', 'Melo', 'Whisper', 'Gemini', 'LLM']) {
    const re = new RegExp(`['">][^'"<]*\\b${banned}\\b[^'"<]*['"<]`, 'i');
    assert.ok(!re.test(answererSrc), `AnswererStageView UI must not mention banned word: ${banned}`);
  }

  const auditSrc = stripComments(
    fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/auditContract.ts'), 'utf8')
  );
  assert.ok(auditSrc.includes('fetchQuestionTtsArrayBuffer'), 'auditContract must expose fetchQuestionTtsArrayBuffer');
  assert.ok(auditSrc.includes('[tts-question]'), 'auditContract must debug-log /tts-question 403/503 failures');
  assert.ok(auditSrc.includes('fetchQuestionTtsBlobUrl'), 'auditContract must keep fetchQuestionTtsBlobUrl compat export');

  const indexSrc = stripComments(
    fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/index.tsx'), 'utf8')
  );
  assert.ok(indexSrc.includes('fetchQuestionTtsArrayBuffer'), 'index.tsx must preload Clear Voice bytes via ArrayBuffer');
  assert.ok(indexSrc.includes('setListeningClipActive(playing)'), 'index.tsx must wire WebRTC ducking on question playback');
  assert.ok(indexSrc.includes('setTimeout(r, 180)'), 'index.tsx must use 180ms iOS AVAudioSession handoff pause');
  assert.ok(indexSrc.includes('roomTier: effectiveRoomTier'), 'index.tsx must pass roomTier into auditTurnAsync');
  assert.ok(indexSrc.includes('onDeclineRematch'), 'index.tsx must wire onDeclineRematch to MatchFinishView');

  // ── 2. Dynamic Silver (13.5s) / Gold (9.5s) Audit Timeouts ───────────
  assert.equal(VOX_AUDIT_TIMEOUT_SILVER_MS, 13_500, 'Silver 2-hop timeout must cover Whisper(5.5s)+Gemini(7s)');
  assert.equal(VOX_AUDIT_TIMEOUT_GOLD_MS, 9_500, 'Gold 1-hop timeout must stay at 9.5s');
  assert.ok(VOX_AUDIT_TIMEOUT_SILVER_MS >= 12_500, 'Silver timeout must be >= 12500ms');
  assert.equal(resolveAuditTimeoutMs('silver'), 13_500);
  assert.equal(resolveAuditTimeoutMs('gold'), 9_500);
  assert.equal(resolveAuditTimeoutMs(undefined), 9_500);

  // ── 3. Coins-Only 2x Ad (Rank Fairness) & Daily 4/4 Cap Snapshot ─────
  const snapFresh = normalizeWalletSnapshot({ doubleRewardsToday: 0 }, Date.now());
  assert.equal(snapFresh.doubleRewardsToday, 0);
  assert.equal(snapFresh.doubleRewardsMax, TICKET_ECONOMY.DAILY_DOUBLE_REWARDS_CAP);
  assert.equal(snapFresh.doubleRewardsRemaining, 4);

  const snapCapped = normalizeWalletSnapshot({ doubleRewardsToday: 4 }, Date.now());
  assert.equal(snapCapped.doubleRewardsRemaining, 0, 'Remaining 2x rewards must clamp to 0 at 4/4');

  const finishSrc = stripComments(
    fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/MatchFinishView.tsx'), 'utf8')
  );
  assert.ok(!finishSrc.includes('doubledSpBonus'), 'MatchFinishView must NOT double Season Points (SP)');
  assert.ok(!finishSrc.includes('seasonPtsAdded'), 'MatchFinishView must NOT consume seasonPtsAdded');
  assert.ok(finishSrc.includes('Watch Video · 2x Coins'), 'MatchFinishView CTA must say 2x Coins only');
  assert.ok(finishSrc.includes('doubleRewardsRemaining > 0'), 'MatchFinishView must hide 2x button at 4/4 cap');
  assert.ok(finishSrc.includes('Decline'), 'MatchFinishView must render Decline button beside Accept Rematch');
  assert.ok(finishSrc.includes('rematchDeclinedBy'), 'MatchFinishView must show calm rematch declined note');

  const adSrc = stripComments(fs.readFileSync(path.join(ROOT, 'src/services/adWaterfall.ts'), 'utf8'));
  assert.ok(!adSrc.includes('SP added'), 'adWaterfall message must NOT advertise SP doubling');

  // ── 4. Rematch Invite Distinction, Decline Endpoint & Zombie Cleanup ─
  const modalSrc = stripComments(
    fs.readFileSync(path.join(ROOT, 'src/games/ui/InviteGlassModal.tsx'), 'utf8')
  );
  assert.ok(modalSrc.includes('invite.isRematch'), 'InviteGlassModal must distinguish rematch invites');
  assert.ok(modalSrc.includes('Rematch Invite'), 'InviteGlassModal must show Rematch Invite badge');
  assert.ok(modalSrc.includes('wants a rematch'), 'InviteGlassModal must show rematch text');
  assert.ok(modalSrc.includes('Accept Rematch'), 'InviteGlassModal must show Accept Rematch CTA');

  const appSrc = stripComments(fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8'));
  assert.ok(appSrc.includes('declineRematchOffer'), 'App.tsx must call declineRematchOffer when declining rematch modal');

  const hubSrc = stripComments(fs.readFileSync(path.join(ROOT, 'src/games/ui/GamesHub.tsx'), 'utf8'));
  assert.ok(hubSrc.includes('Rematch expired or closed'), 'GamesHub must show calm expired rematch message');

  const endpointSrc = stripComments(fs.readFileSync(path.join(ROOT, 'tgcloud/endpoints/rematchRoom.js'), 'utf8'));
  assert.ok(endpointSrc.includes("input.action === 'decline'"), 'rematchRoom endpoint must route action=decline');

  const queueSrc = stripComments(fs.readFileSync(path.join(ROOT, 'tgcloud/lib/gameInviteQueue.js'), 'utf8'));
  assert.ok(queueSrc.includes('export async function handleDeclineRematch'), 'gameInviteQueue must export handleDeclineRematch');
  assert.ok(queueSrc.includes('invite_rematch:'), 'gameInviteQueue must persist isRematch metadata for in-app modal');
  assert.ok(queueSrc.includes('rematch_from:'), 'gameInviteQueue must track rematch_from for cleanup');
  assert.ok(queueSrc.includes('rematch_declined:'), 'gameInviteQueue must broadcast rematch_declined notice');
  assert.ok(queueSrc.includes('sweepZombieRooms(now)'), 'handleRematchRoom must run throttled sweepZombieRooms');
  assert.ok(queueSrc.includes('purgeRoomAtomic(db, newRoomCode'), 'Rematch race cleanup must pass (db, newRoomCode) properly');

  const purgeSrc = stripComments(fs.readFileSync(path.join(ROOT, 'tgcloud/lib/gameRoomPurge.js'), 'utf8'));
  assert.ok(purgeSrc.includes("cache.delete(`rematch:${oldRematchCode}`)"), 'purgeRoomAtomic must clear rematch:{oldRoomCode} banner');

  const handlersSrc = stripComments(fs.readFileSync(path.join(ROOT, 'tgcloud/lib/gameHandlers.js'), 'utf8'));
  assert.ok(handlersSrc.includes('ZOMBIE_SWEEP_THROTTLE_MS = 45 * 1000'), 'sweepZombieRooms must stay throttled to 45s');
  assert.ok(handlersSrc.includes('ZOMBIE_SWEEP_BATCH_CAP = 20'), 'sweepZombieRooms batch cap must be 20');
  assert.ok(handlersSrc.includes('REMATCH_OFFLINE_SWEEP_MS = 60 * 1000'), 'sweepZombieRooms must sweep 0/2 offline rematch rooms after 60s');
  assert.ok(handlersSrc.includes('rematchDeclinedBy'), 'buildRoomResponse must expose rematchDeclinedBy');

  console.log('verify_v292_audio_and_rematch: PASS (webAudio=ok, timeouts=13500/9500, ad2x=coinsOnly+cap4, rematch=decline+purge+sweep60s)');
}

main();
