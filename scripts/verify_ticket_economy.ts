// Comprehensive Automated Verification Suite for Revision 41:
// - Silver & Golden Ticket Economy, Daily Refill, Host-Pays/Guest-Free & PRO Unlimited
// - Room Tier Config Enforcement (EchoArena & VoxDuel)
// - Cross-Runtime HMAC-SHA256 auditPass Parity (tgcloud pure-JS signer <-> Cloudflare Worker Web Crypto verifier)
// - Silent Tiered Engine (0 Gemini calls on Silver + Smart Bypass on Perfect Gold)
// - Ad Cooldown (3 min) & Daily Cap (5/day) + Free Taste Loop Milestones
import assert from 'node:assert/strict';
import {
  STARS_CATALOG,
  TICKET_ECONOMY,
  computeFreeTasteProgress,
  enforceConfigForRoomTier,
  evaluateAdEligibility,
  evaluateHostTicketDebit,
  getMaxSeatsForGameAndTier,
  normalizeWalletSnapshot,
  signAuditPass,
  verifyAuditPassLocal,
} from '../tgcloud/lib/ticketEconomy.js';
import {
  checkGeminiAudioBudget,
  verifySignedAuditPass,
} from '../workers/vox-audit/src/security.ts';
import {
  runGeminiShadowArenaAudit,
} from '../workers/vox-audit/src/gemini.ts';
import {
  FALLBACK_TX_BUCKET_MS,
  derivePostbackTxId,
} from '../workers/voice-hub/src/adPostbackUtils.ts';

async function main() {
  const now = Date.UTC(2026, 11, 28, 12, 0, 0);

  // 1. Daily Silver Refill & Bonus Separation
  const freshSnap = normalizeWalletSnapshot(
    {
      silverFreeDaily: 0,
      silverBonus: 3,
      silverRefillDate: '2026-12-27',
      goldenTickets: 2,
      proExpiresAt: 0,
      guestJoinsDate: '2026-12-27',
      guestJoinsCount: 10,
      adsWatchedDate: '2026-12-27',
      adsWatchedCount: 5,
      lastAdRewardAt: now - 400_000,
    },
    now
  );
  assert.equal(freshSnap.silverFreeDaily, 5, 'New UTC day must refill free daily Silver to 5');
  assert.equal(freshSnap.silverBonus, 3, 'Bonus Silver tickets must survive daily refill');
  assert.equal(freshSnap.silverTotal, 8, 'Total Silver = 5 free + 3 bonus');
  assert.equal(freshSnap.guestJoinsCount, 0, 'Guest daily cap resets on new UTC day');
  assert.equal(freshSnap.adsWatchedCount, 0, 'Daily ad count resets on new UTC day');
  assert.equal(freshSnap.canWatchRewardedAd, true);

  // 2. Host Ticket Debit Priority & PRO Unlimited
  const debitFree = evaluateHostTicketDebit(freshSnap, 'silver');
  assert.equal(debitFree.ok, true);
  assert.equal(debitFree.silverFreeDelta, -1, 'Must spend free daily Silver before bonus Silver');
  assert.equal(debitFree.silverBonusDelta, 0);

  const bonusOnlySnap = normalizeWalletSnapshot(
    { silverFreeDaily: 0, silverBonus: 2, silverRefillDate: freshSnap.today, goldenTickets: 0 },
    now
  );
  const debitBonus = evaluateHostTicketDebit(bonusOnlySnap, 'silver');
  assert.equal(debitBonus.ok, true);
  assert.equal(debitBonus.silverBonusDelta, -1, 'Spends bonus Silver when daily free is 0');

  const emptySnap = normalizeWalletSnapshot(
    { silverFreeDaily: 0, silverBonus: 0, silverRefillDate: freshSnap.today, goldenTickets: 0 },
    now
  );
  const debitEmpty = evaluateHostTicketDebit(emptySnap, 'silver');
  assert.equal(debitEmpty.ok, false);
  assert.equal(debitEmpty.errorCode, 'NO_SILVER_TICKETS');

  const debitNoGold = evaluateHostTicketDebit(emptySnap, 'gold');
  assert.equal(debitNoGold.ok, false);
  assert.equal(debitNoGold.errorCode, 'NO_GOLDEN_TICKETS');

  const proSnap = normalizeWalletSnapshot(
    {
      silverFreeDaily: 0,
      silverBonus: 0,
      silverRefillDate: freshSnap.today,
      goldenTickets: 0,
      proExpiresAt: now + 86_400_000,
    },
    now
  );
  const debitPro = evaluateHostTicketDebit(proSnap, 'gold');
  assert.equal(debitPro.ok, true);
  assert.equal(debitPro.effectiveTier, 'gold');
  assert.equal(debitPro.goldenDelta, 0, 'Academic PRO pays 0 Golden Tickets');
  assert.equal(debitPro.usedPro, true);

  // 3. Room Tier Limits (EchoArena & VoxDuel)
  const clampedEchoSilver = enforceConfigForRoomTier(
    'echo-arena',
    { totalRounds: 6, difficulty: 'pro', accentFilter: 'UK' },
    'silver'
  );
  assert.equal(clampedEchoSilver.totalRounds, 3, 'Silver EchoArena max 3 rounds');
  assert.equal(clampedEchoSilver.difficulty, 'normal', 'Silver EchoArena locked to Normal');
  assert.equal(clampedEchoSilver.accentFilter, 'mixed', 'Silver EchoArena locked to Mixed');
  assert.equal(clampedEchoSilver.maxSeats, 2, 'Silver EchoArena max 2 seats');
  assert.equal(getMaxSeatsForGameAndTier('echo-arena', 'silver'), 2);
  assert.equal(getMaxSeatsForGameAndTier('echo-arena', 'gold'), 4);

  const goldEcho = enforceConfigForRoomTier(
    'echo-arena',
    { totalRounds: 6, difficulty: 'pro', accentFilter: 'UK' },
    'gold'
  );
  assert.equal(goldEcho.totalRounds, 6);
  assert.equal(goldEcho.difficulty, 'pro');
  assert.equal(goldEcho.accentFilter, 'UK');
  assert.equal(goldEcho.maxSeats, 4);

  const clampedVoxSilver = enforceConfigForRoomTier(
    'vox-duel',
    { totalRounds: 6, paceMode: 'blitz', ladderMode: 'pro', customIdea: 'AI ethics debate' },
    'silver'
  );
  assert.equal(clampedVoxSilver.totalRounds, 3);
  assert.equal(clampedVoxSilver.paceMode, 'classic');
  assert.equal(clampedVoxSilver.ladderMode, 'standard');
  assert.equal(clampedVoxSilver.customIdea, '');

  const goldVox = enforceConfigForRoomTier(
    'vox-duel',
    { totalRounds: 6, paceMode: 'blitz', ladderMode: 'pro', customIdea: 'AI ethics debate' },
    'gold'
  );
  assert.equal(goldVox.totalRounds, 6);
  assert.equal(goldVox.paceMode, 'blitz');
  assert.equal(goldVox.ladderMode, 'pro');
  assert.equal(goldVox.customIdea, 'AI ethics debate');

  // 4. Cross-Runtime HMAC-SHA256 auditPass Parity (tgcloud pure-JS <-> Worker Web Crypto)
  const secret = 'test_super_secret_64_hex_0123456789abcdef0123456789abcdef';
  const goldPass = signAuditPass(
    {
      roomCode: 'A7K9P2',
      gameId: 'echo-arena',
      tier: 'gold',
      maxRounds: 6,
      hostUserId: '1001',
      allowedUsers: ['1001', '1002', '1003', '1004'],
      exp: now + 15 * 60_000,
    },
    secret
  );
  assert.ok(goldPass && goldPass.sig.length === 64);

  // Local tgcloud verifier accepts
  const localOk = verifyAuditPassLocal(goldPass, secret, '1003', 'A7K9P2', 6, now);
  assert.equal(localOk.ok, true);
  assert.equal(localOk.tier, 'gold');

  // Cloudflare Worker Web Crypto verifier MUST accept the exact same pure-JS signature!
  const workerOk = await verifySignedAuditPass({
    rawPass: JSON.stringify(goldPass),
    secret,
    expectedUserId: '1003',
    expectedRoomCode: 'A7K9P2',
    expectedRound: 6,
    expectedGameId: 'echo-arena',
    nowMs: now,
  });
  assert.equal(workerOk.ok, true, `Worker rejected tgcloud HMAC: ${workerOk.reason}`);
  assert.equal(workerOk.tier, 'gold');

  // Anti-Cheat Tampering Tests
  const silverPass = signAuditPass(
    {
      roomCode: 'S1L2V3',
      gameId: 'echo-arena',
      tier: 'silver',
      maxRounds: 3,
      hostUserId: '1001',
      allowedUsers: ['1001', '1002'],
      exp: now + 15 * 60_000,
    },
    secret
  );
  const forgedGold = { ...silverPass, tier: 'gold' };
  const forgedCheck = await verifySignedAuditPass({
    rawPass: JSON.stringify(forgedGold),
    secret,
    expectedUserId: '1001',
    expectedRoomCode: 'S1L2V3',
    expectedRound: 1,
    nowMs: now,
  });
  assert.equal(forgedCheck.ok, false);
  assert.equal(forgedCheck.tier, 'silver', 'Tampered Silver->Gold pass MUST fall back to silver');

  const strangerCheck = await verifySignedAuditPass({
    rawPass: JSON.stringify(goldPass),
    secret,
    expectedUserId: '99999',
    expectedRoomCode: 'A7K9P2',
    expectedRound: 1,
    nowMs: now,
  });
  assert.equal(strangerCheck.ok, false);
  assert.equal(strangerCheck.tier, 'silver', 'Stranger cannot reuse another room Gold pass');

  const roundOverflow = await verifySignedAuditPass({
    rawPass: JSON.stringify(silverPass),
    secret,
    expectedUserId: '1001',
    expectedRoomCode: 'S1L2V3',
    expectedRound: 4,
    nowMs: now,
  });
  assert.equal(roundOverflow.ok, false);
  assert.equal(roundOverflow.reason, 'round_exceeds_pass');

  const missingCheck = await verifySignedAuditPass({
    rawPass: null,
    secret,
    expectedUserId: '1001',
    expectedRoomCode: 'A7K9P2',
    expectedRound: 1,
    nowMs: now,
  });
  assert.equal(missingCheck.ok, false);
  assert.equal(missingCheck.tier, 'silver');

  // 5. Silent Tiered Engine & Smart Bypass (ZERO Gemini Calls Verified!)
  const origFetch = globalThis.fetch;
  let geminiCallCount = 0;
  globalThis.fetch = (async () => {
    geminiCallCount += 1;
    throw new Error('Gemini should NOT have been called on Silver or Gold Smart Bypass!');
  }) as typeof fetch;

  try {
    const fakeAudio = new Uint8Array(4096).fill(42);
    // 5a. Silver EchoArena with an error ("packed" -> "packs"): MUST run 100% on Whisper + Needleman-Wunsch (0 Gemini calls!)
    const silverAudit = await runGeminiShadowArenaAudit({
      ai: {
        run: async () => ({
          text: 'She packs her bags before dawn.',
          transcription_info: { language: 'en' },
          segments: [{ no_speech_prob: 0.05 }],
        }),
      },
      engineTier: 'silver',
      apiKey: 'DUMMY_KEY',
      targetText: 'She packed her bags before dawn.',
      refDurationSec: 3.0,
      spokenDurationSec: 3.1,
      accent: 'US',
      audioBytes: fakeAudio,
      audioMime: 'audio/mp4',
    });
    assert.equal(silverAudit.ok, true);
    assert.equal(silverAudit.enginePath, 'silver_whisper');
    assert.equal(geminiCallCount, 0, 'Silver EchoArena MUST spend 0 Gemini tokens');
    assert.equal(silverAudit.result?.axesGraded, true);
    assert.ok((silverAudit.result?.alignment.length || 0) >= 6);
    assert.ok(silverAudit.result?.pw.includes('packed'), 'Deterministic alignment detects packed -> packs');
    assert.ok(!/whisper|gemini|silver|free engine/i.test(silverAudit.result?.coachSummary || ''));

    // 5b. Gold EchoArena Perfect Match (Words == 100% && Rhythm >= 88): Smart Bypass (0 Gemini calls!)
    const goldBypass = await runGeminiShadowArenaAudit({
      ai: {
        run: async () => ({
          text: 'She packed her bags before dawn.',
          transcription_info: { language: 'en' },
          segments: [{ no_speech_prob: 0.02 }],
        }),
      },
      engineTier: 'gold',
      apiKey: 'DUMMY_KEY',
      targetText: 'She packed her bags before dawn.',
      refDurationSec: 3.0,
      spokenDurationSec: 3.0,
      accent: 'US',
      audioBytes: fakeAudio,
      audioMime: 'audio/mp4',
    });
    assert.equal(goldBypass.ok, true);
    assert.equal(goldBypass.enginePath, 'gold_smart_bypass');
    assert.equal(geminiCallCount, 0, 'Gold Smart Bypass on perfect speech MUST spend 0 Gemini tokens');
    assert.ok((goldBypass.result?.overall || 0) >= 95, `Expected Native-Like >=95, got ${goldBypass.result?.overall}`);
    assert.equal(goldBypass.result?.band, 'native_like');
  } finally {
    globalThis.fetch = origFetch;
  }

  // 6. Ad Cooldown (3 min) & Daily Cap (5/day) + Free Taste Loop + Stars Catalog
  const coolingSnap = normalizeWalletSnapshot(
    {
      silverFreeDaily: 0,
      silverRefillDate: freshSnap.today,
      adsWatchedDate: freshSnap.today,
      adsWatchedCount: 2,
      lastAdRewardAt: now - 60_000, // only 1 min ago
    },
    now
  );
  const coolCheck = evaluateAdEligibility(coolingSnap, now);
  assert.equal(coolCheck.ok, false);
  assert.equal(coolCheck.errorCode, 'AD_COOLDOWN');
  assert.equal(coolCheck.cooldownSecLeft, 120);

  const cappedSnap = normalizeWalletSnapshot(
    {
      silverFreeDaily: 0,
      silverRefillDate: freshSnap.today,
      adsWatchedDate: freshSnap.today,
      adsWatchedCount: 5,
      lastAdRewardAt: now - 600_000,
    },
    now
  );
  const capCheck = evaluateAdEligibility(cappedSnap, now);
  assert.equal(capCheck.ok, false);
  assert.equal(capCheck.errorCode, 'AD_DAILY_CAP');

  const taste = computeFreeTasteProgress({
    streakDays: 5,
    friendsCount: 2,
    tasteMilestones: { streakClaimedCycle: 0, friendsClaimedCycle: 0 },
  });
  assert.equal(taste.streak5.claimable, true);
  assert.equal(taste.friends2.claimable, true);

  // Stars Catalog Prices Match Agreed Starter Pricing
  assert.equal(STARS_CATALOG.gold_pack_3.starsPrice, 35);
  assert.equal(STARS_CATALOG.gold_pack_10.starsPrice, 99);
  assert.equal(STARS_CATALOG.academic_pro_30d.starsPrice, 199);
  assert.equal(STARS_CATALOG.streak_freeze_1.starsPrice, 50);

  // Circuit breaker sanity
  for (let i = 0; i < 48; i += 1) {
    assert.equal(checkGeminiAudioBudget('cb_user', now + i), true);
  }
  assert.equal(checkGeminiAudioBudget('cb_user', now + 100), false, 'Circuit breaker trips after 48/hr');

  // 7. Trap #1 Verification: Adsgram tx_id fallback (2-min dedupe window < 3-min cooldown) + explicit tx preservation
  const baseBucketStart = Math.floor(now / FALLBACK_TX_BUCKET_MS) * FALLBACK_TX_BUCKET_MS + 5_000;
  const agTx1 = derivePostbackTxId('', 'adsgram', '12345', baseBucketStart);
  const agTxRetry = derivePostbackTxId('', 'adsgram', '12345', baseBucketStart + 45_000);
  const agTxAfterCooldown = derivePostbackTxId('', 'adsgram', '12345', baseBucketStart + TICKET_ECONOMY.AD_COOLDOWN_MS);
  assert.equal(agTx1, agTxRetry, 'Adsgram retry within 2-min window must deduplicate to same txId');
  assert.notEqual(agTx1, agTxAfterCooldown, 'Second Adsgram ad after 3-min cooldown MUST get a brand-new txId');
  assert.equal(
    derivePostbackTxId('mt_ymid_9988', 'monetag', '12345', baseBucketStart),
    'mt_ymid_9988',
    'Explicit provider tx/ymid must be preserved verbatim'
  );

  console.log('ALL TICKET ECONOMY, HMAC SECURITY, SILENT ENGINE & AD PROTECTION TESTS PASSED!');
}

main().catch((err) => {
  console.error('VERIFICATION FAILED:', err);
  process.exit(1);
});
