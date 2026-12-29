// Comprehensive Automated Verification Suite for Revision 41:
// - Silver & Golden Ticket Economy, Daily Refill, Host-Pays/Guest-Free & PRO Unlimited
// - Room Tier Config Enforcement (EchoArena & VoxDuel)
// - Cross-Runtime HMAC-SHA256 auditPass Parity (tgcloud pure-JS signer <-> Cloudflare Worker Web Crypto verifier)
// - Silent Tiered Engine (0 Gemini calls on Silver + Smart Bypass on Perfect Gold)
// - Ad Cooldown (3 min) & Daily Cap (5/day) + Free Taste Loop Milestones
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  AD_MODES,
  COINS_CATALOG,
  DOUBLE_COINS_WINDOW_MS,
  LOBBY_GUEST_AFK_MS,
  STARS_CATALOG,
  TICKET_ECONOMY,
  computeFreeTasteProgress,
  countActiveQualifiedFriends,
  enforceConfigForRoomTier,
  evaluateAdEligibility,
  evaluateAutoRefundEligibility,
  evaluateHostTicketDebit,
  evaluateStreakFreezePurchaseGuard,
  getActivePartnerTasks,
  getMaxSeatsForGameAndTier,
  isDoubleCoinsWindowOpen,
  isLobbyGuestAfk,
  isValidAdModeInput,
  normalizeAdMode,
  normalizePartnerTasks,
  normalizeWalletSnapshot,
  resolveStarsSku,
  signAuditPass,
  verifyAuditPassLocal,
} from '../tgcloud/lib/ticketEconomy.js';
import {
  FREE_HOURLY_CAP,
  FREE_SOLO_DAILY_CAP,
  FREE_TOTAL_DAILY_CAP,
  checkFreeAuditQuota,
  checkGeminiAudioBudget,
  verifySignedAuditPass,
} from '../workers/vox-audit/src/security.ts';
import {
  runGeminiMatchSummary,
  runGeminiShadowArenaAudit,
} from '../workers/vox-audit/src/gemini.ts';
import {
  AD_POSTBACK_COOLDOWN_MS,
  FALLBACK_TX_BUCKET_MS,
  derivePostbackTxId,
  isWithinPostbackCooldown,
} from '../workers/voice-hub/src/adPostbackUtils.ts';
import {
  AD_CIRCUIT_BREAKER_MS,
  AD_SDK_LOAD_TIMEOUT_MS,
  applyCircuitBreakerClear,
  applyCircuitBreakerNoFill,
  getWaterfallCandidates,
  isNetworkCoolingDown,
} from '../src/services/adWaterfall.ts';
import {
  CALLBACK_DATA_MAX_BYTES,
  COURSE_NUDGE_MIN_IDLE_MS,
  COURSE_PRO_SIGNATURE_DISCOUNT_PCT,
  INLINE_CACHE_TIME_SEC,
  INLINE_MAX_RESULTS,
  MAX_LESSON_CONTENT_BYTES,
  MAX_LESSON_VOCAB_COUNT,
  SEED_COURSES,
  SUBMISSION_COOLDOWN_MS,
  assertValidCallbackData,
  buildBundleSku,
  buildCatalogSnapshotMeta,
  buildCourseFilterCallback,
  buildCourseQuizCallback,
  buildCourseRecommendations,
  buildCourseSku,
  buildSubmissionModerationCallback,
  buildVideoEmbedInfo,
  bumpConversionCounterMap,
  canAccessCourseLesson,
  computeBundleEffectivePrice,
  computeCourseEffectivePrice,
  computeReferralReport,
  dedupeVocabEntries,
  evaluateCatalogSeedDecision,
  evaluateNudgeEligibility,
  evaluateSubmissionRateLimit,
  evaluateUserBundlePricing,
  filterCoursesSnapshot,
  formatCourseStartParam,
  isAdminUser,
  isBundleSku,
  isCourseOwnedForUser,
  isCourseSku,
  isMessageNotModifiedError,
  isTelegramForbiddenError,
  normalizeBundleList,
  normalizeCoursePayload,
  parseBundleIdFromSku,
  parseCourseIdFromSku,
  parseCourseQuizCallback,
  parseCourseStartParam,
  parseSubmissionModerationCallback,
  sanitizeAudioUrl,
  sanitizeCourseReferral,
  sanitizeLessonContent,
  sanitizeSubmissionPayload,
  sanitizeVideoUrl,
  searchCatalogSnapshotForInline,
} from '../tgcloud/lib/courseEngine.js';
import {
  MAX_LESSON_CACHE_ENTRIES,
  recordLessonCacheLru,
} from '../src/services/coursesClient.ts';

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
      proDailyGoldUsed: 0,
      proDailySilverUsed: 0,
    },
    now
  );
  assert.equal(proSnap.proDailyGoldRemaining, 5);
  assert.equal(proSnap.proDailySilverRemaining, 10);
  const debitPro = evaluateHostTicketDebit(proSnap, 'gold');
  assert.equal(debitPro.ok, true);
  assert.equal(debitPro.effectiveTier, 'gold');
  assert.equal(debitPro.goldenDelta, 0, 'PRO within 5/day allowance pays 0 purchased Golden Tickets');
  assert.equal(debitPro.proDailyKind, 'pro_daily_gold');
  assert.equal(debitPro.usedPro, true);

  const proGoldExhaustedWithPurchased = normalizeWalletSnapshot(
    {
      silverFreeDaily: 0,
      silverBonus: 0,
      silverRefillDate: freshSnap.today,
      goldenTickets: 2,
      proExpiresAt: now + 86_400_000,
      proDailyGoldUsed: 5,
      proDailySilverUsed: 0,
    },
    now
  );
  const debitProFallback = evaluateHostTicketDebit(proGoldExhaustedWithPurchased, 'gold');
  assert.equal(debitProFallback.ok, true);
  assert.equal(debitProFallback.goldenDelta, -1, 'After 5 daily PRO Gold used, falls back to purchased goldenTickets');
  assert.equal(debitProFallback.usedPro, false);

  const proGoldBothEmpty = normalizeWalletSnapshot(
    {
      silverFreeDaily: 0,
      silverBonus: 0,
      silverRefillDate: freshSnap.today,
      goldenTickets: 0,
      proExpiresAt: now + 86_400_000,
      proDailyGoldUsed: 5,
      proDailySilverUsed: 10,
    },
    now
  );
  assert.equal(evaluateHostTicketDebit(proGoldBothEmpty, 'gold').errorCode, 'PRO_DAILY_GOLD_LIMIT');
  assert.equal(evaluateHostTicketDebit(proGoldBothEmpty, 'silver').errorCode, 'PRO_DAILY_SILVER_LIMIT');

  const proSilverWithinCap = normalizeWalletSnapshot(
    {
      silverFreeDaily: 0,
      silverBonus: 0,
      silverRefillDate: freshSnap.today,
      goldenTickets: 0,
      proExpiresAt: now + 86_400_000,
      proDailyGoldUsed: 5,
      proDailySilverUsed: 9,
    },
    now
  );
  const debitProSilver = evaluateHostTicketDebit(proSilverWithinCap, 'silver');
  assert.equal(debitProSilver.ok, true);
  assert.equal(debitProSilver.proDailyKind, 'pro_daily_silver');
  assert.equal(debitProSilver.usedPro, true);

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

  // Stars Catalog Prices Match v42.2 Commercial Anchoring (1190 / 49 / 129 / 269 / 549 / 699 / 50) + Legacy Compat
  assert.equal(STARS_CATALOG.academic_pro_30d.starsPrice, 1190);
  assert.equal(STARS_CATALOG.academic_pro_30d.proCoinsBonus, 10000);
  assert.equal(STARS_CATALOG.academic_pro_30d.proDailyGold, 5);
  assert.equal(STARS_CATALOG.academic_pro_30d.proDailySilver, 10);
  assert.equal(STARS_CATALOG.golden_5.starsPrice, 49);
  assert.equal(STARS_CATALOG.golden_5.goldenTickets, 5);
  assert.equal(STARS_CATALOG.golden_15.starsPrice, 129);
  assert.equal(STARS_CATALOG.golden_15.goldenTickets, 15);
  assert.equal(STARS_CATALOG.golden_35.starsPrice, 269);
  assert.equal(STARS_CATALOG.golden_35.goldenTickets, 35);
  assert.equal(STARS_CATALOG.golden_79.starsPrice, 549);
  assert.equal(STARS_CATALOG.golden_79.goldenTickets, 79);
  assert.equal(STARS_CATALOG.golden_109.starsPrice, 699);
  assert.equal(STARS_CATALOG.golden_109.goldenTickets, 109);
  assert.equal(STARS_CATALOG.streak_freeze.starsPrice, 50);
  assert.equal(resolveStarsSku('gold_pack_3')?.goldenTickets, 3, 'Legacy gold_pack_3 stays resolvable for pending invoices');
  assert.equal(resolveStarsSku('gold_pack_10')?.goldenTickets, 10, 'Legacy gold_pack_10 stays resolvable for pending invoices');
  assert.equal(resolveStarsSku('streak_freeze_1')?.streakFreezes, 1, 'Legacy streak_freeze_1 stays resolvable');

  // v42.2 Coins -> Golden Ticket Packs & Streak Freeze 2/2 Guard
  assert.equal(COINS_CATALOG.coins_gold_2.coinsPrice, 999);
  assert.equal(COINS_CATALOG.coins_gold_2.goldenTickets, 2);
  assert.equal(COINS_CATALOG.coins_gold_6.coinsPrice, 2790);
  assert.equal(COINS_CATALOG.coins_gold_6.goldenTickets, 6);
  const savingsPct = Math.round((1 - COINS_CATALOG.coins_gold_6.coinsPrice / (COINS_CATALOG.coins_gold_2.coinsPrice * 3)) * 100);
  assert.equal(savingsPct, 7, '6-pack Coins exchange offers ~7% savings vs 3x 2-pack');

  assert.equal(evaluateStreakFreezePurchaseGuard(0, STARS_CATALOG.streak_freeze).ok, true);
  assert.equal(evaluateStreakFreezePurchaseGuard(1, STARS_CATALOG.streak_freeze).ok, true);
  const freezeBlocked = evaluateStreakFreezePurchaseGuard(2, STARS_CATALOG.streak_freeze);
  assert.equal(freezeBlocked.ok, false);
  assert.equal(freezeBlocked.errorCode, 'FREEZE_FULL');

  // v42.2 100% network Ad-Free check: index.html must NOT statically load sad.adsgram.ai
  const indexHtml = fs.readFileSync('index.html', 'utf8');
  assert.equal(/sad\.adsgram\.ai/i.test(indexHtml), false, 'index.html must not statically preload AdsGram SDK');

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

  // 8. v41.1 Red-Team: AdLedgerDO 180s Barrier across 2-min Bucket Boundary (1:59 -> 2:01)
  const bucketBoundary = Math.floor(now / FALLBACK_TX_BUCKET_MS) * FALLBACK_TX_BUCKET_MS + FALLBACK_TX_BUCKET_MS;
  const tAt1m59 = bucketBoundary - 1_000;
  const tAt2m01 = bucketBoundary + 1_000;
  const txBeforeBoundary = derivePostbackTxId('', 'adsgram', '55501', tAt1m59);
  const txAfterBoundary = derivePostbackTxId('', 'adsgram', '55501', tAt2m01);
  assert.notEqual(txBeforeBoundary, txAfterBoundary, '2-min buckets differ across 1:59 -> 2:01');
  assert.equal(
    isWithinPostbackCooldown(tAt1m59, tAt2m01),
    true,
    'AdLedgerDO 180s cooldown MUST block retry 2s later across bucket boundary'
  );
  assert.equal(
    isWithinPostbackCooldown(tAt1m59, tAt1m59 + AD_POSTBACK_COOLDOWN_MS - 1_000),
    true,
    'Still blocked at 179s'
  );
  assert.equal(
    isWithinPostbackCooldown(tAt1m59, tAt1m59 + AD_POSTBACK_COOLDOWN_MS + 1_000),
    false,
    'Allowed after 181s'
  );

  // 9. v41.1 Red-Team: Auto-Refund Guard (0 graded rounds vs played/settled rooms)
  const goldDebit = {
    debited: true,
    usedPro: false,
    tier: 'gold',
    silverFreeDelta: 0,
    silverBonusDelta: 0,
    goldenDelta: -1,
  };
  const refundZero = evaluateAutoRefundEligibility({
    ticketDebit: goldDebit,
    hasSettledMatch: false,
    participants: [{ status: 'ready', score: 0 }],
    matchState: { round: 1, phase: 'ASKER_TURN', history: [], scores: {} },
    echoGradedRounds: 0,
  });
  assert.equal(refundZero.eligible, true, '0 graded rounds MUST trigger Host Auto-Refund');
  assert.equal(refundZero.goldenRestore, 1);

  const refundBlockedEcho = evaluateAutoRefundEligibility({
    ticketDebit: goldDebit,
    hasSettledMatch: false,
    participants: [],
    echoGradedRounds: 1,
  });
  assert.equal(refundBlockedEcho.eligible, false, 'EchoArena with >=1 graded round MUST NOT refund');
  assert.equal(refundBlockedEcho.reason, 'echo_rounds_graded');

  const refundBlockedSettled = evaluateAutoRefundEligibility({
    ticketDebit: goldDebit,
    hasSettledMatch: true,
  });
  assert.equal(refundBlockedSettled.eligible, false);
  assert.equal(refundBlockedSettled.reason, 'match_already_settled');

  const refundBlockedVox = evaluateAutoRefundEligibility({
    ticketDebit: { debited: true, usedPro: false, tier: 'silver', silverFreeDelta: -1, silverBonusDelta: 0, goldenDelta: 0 },
    hasSettledMatch: false,
    matchState: { round: 1, phase: 'ANSWERER_TURN', askerAudit: { overallScore: 80 } },
  });
  assert.equal(refundBlockedVox.eligible, false, 'VoxDuel with graded asker turn MUST NOT refund');

  const refundProNoop = evaluateAutoRefundEligibility({
    ticketDebit: { debited: false, usedPro: true, tier: 'gold', silverFreeDelta: 0, silverBonusDelta: 0, goldenDelta: 0 },
  });
  assert.equal(refundProNoop.eligible, false);

  // 10. v41.1 Red-Team: Solo Free Quota (20 Solo/day, 30 Total/day, 25/hr) + 0-Token 1-Round Solo Summary
  const soloUser = 'v41_1_solo_quota_user';
  // Spread 20 Solo calls across 2 hours (10 at t0, 10 at t0 + 70m) so hourly cap (25) isn't tripped first
  for (let i = 0; i < 10; i += 1) {
    assert.equal(checkFreeAuditQuota(soloUser, true, now + i * 1000).ok, true);
  }
  for (let i = 0; i < 10; i += 1) {
    assert.equal(checkFreeAuditQuota(soloUser, true, now + 70 * 60_000 + i * 1000).ok, true);
  }
  const solo21 = checkFreeAuditQuota(soloUser, true, now + 71 * 60_000);
  assert.equal(solo21.ok, false, `Solo round #${FREE_SOLO_DAILY_CAP + 1} MUST be blocked`);
  assert.equal(solo21.reason, 'solo_daily_cap');

  // Same user can still play up to 10 non-solo guest/silver rounds (total 30/day)
  for (let i = 0; i < 10; i += 1) {
    assert.equal(checkFreeAuditQuota(soloUser, false, now + 72 * 60_000 + i * 1000).ok, true);
  }
  const total31 = checkFreeAuditQuota(soloUser, false, now + 73 * 60_000);
  assert.equal(total31.ok, false, `Free round #${FREE_TOTAL_DAILY_CAP + 1} MUST be blocked`);
  assert.equal(total31.reason, 'free_daily_cap');

  // Hourly burst cap (25/hr)
  const burstUser = 'v41_1_burst_user';
  for (let i = 0; i < FREE_HOURLY_CAP; i += 1) {
    assert.equal(checkFreeAuditQuota(burstUser, false, now + i * 500).ok, true);
  }
  const burst26 = checkFreeAuditQuota(burstUser, false, now + 30_000);
  assert.equal(burst26.ok, false);
  assert.equal(burst26.reason, 'free_hourly_cap');

  // 1-Round Solo Summary MUST spend 0 Gemini tokens (fetch throws if called)
  const origFetch2 = globalThis.fetch;
  let summaryGeminiCalls = 0;
  globalThis.fetch = (async () => {
    summaryGeminiCalls += 1;
    throw new Error('Gemini Text must NOT be called for 1-round Solo summary!');
  }) as typeof fetch;
  try {
    const detSum = await runGeminiMatchSummary({
      apiKey: 'DUMMY_KEY',
      gameId: 'echo-arena',
      avgScore: 82,
      weakestAxis: 'Rhythm',
      missedWords: ['packed'],
      roundsCount: 1,
      isSolo: true,
    });
    assert.equal(detSum.ok, true);
    assert.equal(detSum.deterministic, true);
    assert.equal(summaryGeminiCalls, 0, '1-round Solo summary MUST spend 0 Gemini tokens');
  } finally {
    globalThis.fetch = origFetch2;
  }

  // 11. v41.1 Red-Team: Active Friends Anti-Farming + Lobby 90s AFK + 2x Coins 10-Min Expiry
  const activeFriends = countActiveQualifiedFriends([
    { roundsPlayed: 0, matchesPlayed: 0, soloSessions: 0, wins: 0, losses: 0, draws: 0, lessonsCompleted: 0 }, // dummy farm account
    { roundsPlayed: 0, matchesPlayed: 0, soloSessions: 0, wins: 0, losses: 0, draws: 0, lessonsCompleted: 0 }, // dummy farm account
    { roundsPlayed: 1, matchesPlayed: 0, soloSessions: 0 }, // real player
    { roundsPlayed: 0, lessonsCompleted: 1 }, // real learner
  ]);
  assert.equal(activeFriends, 2, 'Zero-activity farm accounts MUST NOT count toward Free Golden Ticket');

  assert.equal(
    isLobbyGuestAfk({ role: 'host', participantStatus: 'joined', joinedAt: now - 300_000, nowMs: now }),
    false,
    'Host is never AFK-evicted'
  );
  assert.equal(
    isLobbyGuestAfk({ role: 'guest', participantStatus: 'ready', joinedAt: now - 300_000, nowMs: now }),
    false,
    'Ready guest is never AFK-evicted'
  );
  assert.equal(
    isLobbyGuestAfk({ role: 'guest', participantStatus: 'joined', joinedAt: now - 45_000, nowMs: now }),
    false,
    'Unready guest < 90s is not evicted'
  );
  assert.equal(
    isLobbyGuestAfk({ role: 'guest', participantStatus: 'joined', joinedAt: now - LOBBY_GUEST_AFK_MS - 5_000, nowMs: now }),
    true,
    'Unready guest > 90s MUST be evicted'
  );
  assert.equal(
    isLobbyGuestAfk({
      role: 'guest',
      participantStatus: 'joined',
      joinedAt: now - 150_000,
      configUpdatedAt: now - 20_000,
      nowMs: now,
    }),
    false,
    'Recent host rule change resets guest 90s Ready grace clock'
  );

  assert.equal(isDoubleCoinsWindowOpen(now - 5 * 60_000, now), true, '2x Coins valid within 10 min');
  assert.equal(isDoubleCoinsWindowOpen(now - DOUBLE_COINS_WINDOW_MS - 5_000, now), false, '2x Coins expired after 10 min');

  // 14. v41.7 Server Kill-Switch (adsMode) & Partner Tasks Sanitization
  assert.deepEqual(AD_MODES, ['off', 'waterfall', 'adsgram', 'monetag']);
  assert.equal(normalizeAdMode(undefined), 'off', 'adsMode must default strictly to off');
  assert.equal(normalizeAdMode(''), 'off');
  assert.equal(normalizeAdMode('invalid_mode'), 'off');
  assert.equal(normalizeAdMode('WATERFALL'), 'waterfall');
  assert.equal(normalizeAdMode('adsgram'), 'adsgram');
  assert.equal(normalizeAdMode('monetag'), 'monetag');
  assert.equal(isValidAdModeInput('off'), true);
  assert.equal(isValidAdModeInput('bogus'), false);

  const sanitizedPartners = normalizePartnerTasks([
    {
      id: 'ielts_ch',
      title: 'IELTS Daily',
      subtitle: 'Trusted study channel',
      url: 'https://t.me/premium_academic_bot',
      rewardSilver: 99,
      enabled: true,
    },
    {
      id: 'ielts_ch',
      title: 'Duplicate ID',
      url: 'https://t.me/dup',
      rewardSilver: 1,
      enabled: true,
    },
    {
      id: 'bad_js',
      title: 'Malicious',
      url: 'javascript:alert(1)',
      rewardSilver: 1,
      enabled: true,
    },
    {
      id: 'bad_http',
      title: 'Insecure',
      url: 'http://example.com',
      rewardSilver: 1,
      enabled: true,
    },
    {
      id: 'paused_partner',
      title: 'Paused Sponsor',
      subtitle: 'Hidden while disabled',
      url: 'https://t.me/example',
      rewardSilver: 0,
      enabled: false,
    },
  ]);
  assert.equal(sanitizedPartners.length, 2, 'Rejects duplicates, javascript:, and http:// URLs');
  assert.equal(sanitizedPartners[0].rewardSilver, 5, 'Clamps rewardSilver max to 5');
  assert.equal(sanitizedPartners[1].rewardSilver, 1, 'Clamps rewardSilver min to 1');
  const activePartners = getActivePartnerTasks(sanitizedPartners);
  assert.equal(activePartners.length, 1, 'getActivePartnerTasks hides disabled tasks');
  assert.equal(activePartners[0].id, 'ielts_ch');
  assert.deepEqual(getActivePartnerTasks([]), [], 'Empty partner list returns []');

  // 15. v41.8 Adaptive 12-min Circuit-Breaker & Strict AdsGram-First Waterfall Ordering
  assert.equal(AD_SDK_LOAD_TIMEOUT_MS, 4000, 'SDK load timeout separated at 4s');
  assert.equal(AD_CIRCUIT_BREAKER_MS, 12 * 60 * 1000, 'Circuit breaker cooldown must be 12 minutes');
  assert.deepEqual(
    getWaterfallCandidates('waterfall', true, true, {}, now),
    ['adsgram', 'monetag'],
    'AdsGram MUST always run before Monetag when healthy'
  );
  assert.deepEqual(
    getWaterfallCandidates('adsgram', true, true, {}, now),
    ['adsgram'],
    'adsgram mode must never include Monetag'
  );
  assert.deepEqual(
    getWaterfallCandidates('monetag', true, true, {}, now),
    ['monetag'],
    'monetag mode must never include AdsGram'
  );
  assert.deepEqual(
    getWaterfallCandidates('off', true, true, {}, now),
    [],
    'off mode must return zero candidates'
  );

  const cbAgDown = applyCircuitBreakerNoFill({}, 'adsgram', now);
  assert.equal(isNetworkCoolingDown(cbAgDown, 'adsgram', now + 60_000), true);
  assert.equal(isNetworkCoolingDown(cbAgDown, 'monetag', now + 60_000), false, 'Independent per-network CB');
  assert.deepEqual(
    getWaterfallCandidates('waterfall', true, true, cbAgDown, now + 60_000),
    ['monetag'],
    'Skips cooling-down AdsGram in 0ms and falls straight to Monetag'
  );
  assert.equal(
    isNetworkCoolingDown(cbAgDown, 'adsgram', now + AD_CIRCUIT_BREAKER_MS + 1),
    false,
    'Circuit breaker expires after 12 minutes'
  );
  assert.deepEqual(
    getWaterfallCandidates('waterfall', true, true, cbAgDown, now + AD_CIRCUIT_BREAKER_MS + 1),
    ['adsgram', 'monetag'],
    'AdsGram returns to primary slot once 12-min cooldown expires'
  );

  const cbBothDown = applyCircuitBreakerNoFill(cbAgDown, 'monetag', now);
  assert.deepEqual(
    getWaterfallCandidates('waterfall', true, true, cbBothDown, now + 60_000),
    [],
    'Both networks cooling down returns [] cleanly without popup spam'
  );
  const cbAgRecovered = applyCircuitBreakerClear(cbBothDown, 'adsgram');
  assert.deepEqual(
    getWaterfallCandidates('waterfall', true, true, cbAgRecovered, now + 60_000),
    ['adsgram'],
    'Clearing AdsGram cooldown restores it immediately'
  );

  console.log('ALL v42.2 TICKET ECONOMY, PRO HERO, COINS EXCHANGE, FREEZE GUARD, CIRCUIT-BREAKER, KILL-SWITCH, PARTNER TASKS, RED-TEAM HARDENING, HMAC, SILENT ENGINE & AD PROTECTION TESTS PASSED!');

  // 16. v43.0 Micro-Courses: Pricing, Access Guards, -40% PRO Signature, Coins Paid for PRO, FSRS Dedupe, Refund & Video Sanitizer
  assert.equal(COURSE_PRO_SIGNATURE_DISCOUNT_PCT, 40, 'PRO signature discount must be 40%');
  assert.equal(SEED_COURSES.length, 4, 'v43.4 seeds 4 starter courses covering free/coins/standard/signature');
  const freeSeed = SEED_COURSES.find((c) => c.accessType === 'free');
  const coinsSeed = SEED_COURSES.find((c) => c.accessType === 'coins');
  const stdSeed = SEED_COURSES.find((c) => c.accessType === 'standard');
  const sigSeed = SEED_COURSES.find((c) => c.accessType === 'signature');
  assert.ok(freeSeed && coinsSeed && stdSeed && sigSeed, 'Seeds include free, coins, standard, and signature courses');
  assert.equal(coinsSeed.priceCoins, 350, 'Starter Coins pack priced at 350 Coins');
  assert.equal(stdSeed.priceStars, 149, 'Starter Standard course priced at 149 Stars');
  assert.equal(stdSeed.lessons[0].isFreePreview, 1, 'Standard course lesson 1 must be free preview');
  assert.equal(stdSeed.lessons[1].isFreePreview, 0, 'Standard course lesson 2 must be locked');

  // SKU parsing
  assert.equal(isCourseSku(buildCourseSku('ielts-listening-traps-pro')), true);
  assert.equal(parseCourseIdFromSku('course:ielts-listening-traps-pro'), 'ielts-listening-traps-pro');
  assert.equal(isCourseSku('golden_5'), false);

  // Server-computed pricing
  const freeP = computeCourseEffectivePrice({ accessType: 'free', priceStars: 99, priceCoins: 99 }, false);
  assert.equal(freeP.priceStars, 0);
  assert.equal(freeP.priceCoins, 0);

  const stdNonPro = computeCourseEffectivePrice({ accessType: 'standard', priceStars: 149 }, false);
  assert.equal(stdNonPro.priceStars, 149);
  assert.equal(stdNonPro.unlockedByPro, false);

  const stdPro = computeCourseEffectivePrice({ accessType: 'standard', priceStars: 149 }, true);
  assert.equal(stdPro.priceStars, 0, 'Standard course is FREE for active PRO');
  assert.equal(stdPro.unlockedByPro, true);
  assert.equal(stdPro.discountPct, 100);

  const sigNonPro = computeCourseEffectivePrice({ accessType: 'signature', priceStars: 500 }, false);
  assert.equal(sigNonPro.priceStars, 500);
  assert.equal(sigNonPro.discountPct, 0);

  const sigPro = computeCourseEffectivePrice({ accessType: 'signature', priceStars: 500 }, true);
  assert.equal(sigPro.priceStars, 300, 'Signature course gets exact 40% PRO discount (500 -> 300)');
  assert.equal(sigPro.discountPct, 40);
  assert.equal(sigPro.unlockedByPro, false);

  const coinsNonPro = computeCourseEffectivePrice({ accessType: 'coins', priceCoins: 350 }, false);
  const coinsPro = computeCourseEffectivePrice({ accessType: 'coins', priceCoins: 350 }, true);
  assert.equal(coinsNonPro.priceCoins, 350);
  assert.equal(coinsPro.priceCoins, 350, 'Coins packs MUST stay paid even for active PRO');
  assert.equal(coinsPro.unlockedByPro, false);

  // Access control enforcement
  assert.equal(
    canAccessCourseLesson({ course: freeSeed, lesson: freeSeed.lessons[2], hasActiveEnrollment: false, isPro: false }),
    true
  );
  assert.equal(
    canAccessCourseLesson({ course: stdSeed, lesson: stdSeed.lessons[0], hasActiveEnrollment: false, isPro: false }),
    true,
    'Lesson 1 free preview open to non-owners'
  );
  assert.equal(
    canAccessCourseLesson({ course: stdSeed, lesson: stdSeed.lessons[1], hasActiveEnrollment: false, isPro: false }),
    false,
    'Lesson 2 locked for non-owners'
  );
  assert.equal(
    canAccessCourseLesson({ course: stdSeed, lesson: stdSeed.lessons[1], hasActiveEnrollment: false, isPro: true }),
    true,
    'PRO unlocks standard lessons'
  );
  const sigCourse = { accessType: 'signature', priceStars: 499 };
  assert.equal(
    canAccessCourseLesson({ course: sigCourse, lesson: { sortOrder: 1, isFreePreview: 0 }, hasActiveEnrollment: false, isPro: false }),
    true,
    'Signature lesson 1 preview allowed'
  );
  assert.equal(
    canAccessCourseLesson({ course: sigCourse, lesson: { sortOrder: 2, isFreePreview: 0 }, hasActiveEnrollment: false, isPro: true }),
    false,
    'PRO alone does NOT unlock signature lesson 2 without purchase'
  );
  assert.equal(
    canAccessCourseLesson({ course: sigCourse, lesson: { sortOrder: 2, isFreePreview: 0 }, hasActiveEnrollment: true, isPro: false }),
    true,
    'Purchased enrollment unlocks signature lesson 2'
  );
  assert.equal(
    canAccessCourseLesson({ course: coinsSeed, lesson: coinsSeed.lessons[1], hasActiveEnrollment: false, isPro: true }),
    false,
    'PRO alone does NOT unlock Coins pack lesson 2'
  );
  assert.equal(
    isCourseOwnedForUser({ course: coinsSeed, hasActiveEnrollment: false, isPro: true }).owned,
    false,
    'PRO does not own Coins pack automatically'
  );
  assert.equal(
    isCourseOwnedForUser({ course: stdSeed, hasActiveEnrollment: false, isPro: true }).source,
    'pro'
  );

  // Trusted video URL sanitization
  assert.equal(sanitizeVideoUrl('https://youtu.be/dQw4w9WgXcQ').startsWith('https://youtu.be/'), true);
  assert.equal(sanitizeVideoUrl('https://www.youtube-nocookie.com/embed/abc123').includes('youtube-nocookie.com'), true);
  assert.equal(sanitizeVideoUrl('https://customer-demo.cloudflarestream.com/abc/iframe').includes('cloudflarestream.com'), true);
  assert.equal(sanitizeVideoUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeVideoUrl('http://youtu.be/abc'), '');
  assert.equal(sanitizeVideoUrl('https://evil.example/video.mp4'), '');
  assert.equal(sanitizeVideoUrl('https://user:pass@youtu.be/abc'), '');

  // FSRS case-insensitive dedupe
  const deduped = dedupeVocabEntries(
    [
      { word: 'Sustainable', meaningEn: 'Able to last', meaningAr: 'مستدام' },
      { word: 'PIVOT', meaningEn: 'Turn or shift' },
      { word: 'pivot', meaningEn: 'Duplicate inside batch' },
      { word: 'decoy', meaningEn: 'Misleading option' },
    ],
    new Set(['sustainable'])
  );
  assert.equal(deduped.length, 2, 'Deduplicates both existing srs_vocab words and in-batch dupes');
  assert.deepEqual(
    deduped.map((d) => d.word),
    ['PIVOT', 'decoy']
  );

  // Payload normalization strips HTML tags and sanitizes videoUrl
  const normalized = normalizeCoursePayload({
    courseId: 'Test_Course-1',
    title: '<b>Clean Title</b>',
    accessType: 'signature',
    priceStars: 399,
    lessons: [
      {
        title: '<script>x</script>Intro',
        videoUrl: 'https://evil.example/bad',
        content: {
          blocks: [{ kind: 'paragraph', text: '<img src=x>Hello world' }],
          quiz: [{ prompt: 'Q?', options: ['A', 'B'], correctIndex: 5 }],
        },
        vocab: [{ word: 'cohesion', meaningEn: 'Logical flow' }, { word: 'Cohesion', meaningEn: 'Dup' }],
      },
    ],
  });
  assert.equal(normalized.course.courseId, 'test_course-1');
  assert.equal(normalized.course.title, 'Clean Title');
  assert.equal(normalized.lessons[0].videoUrl, '');
  assert.equal(normalized.course.vocabCount, 1);
  const parsedContent = JSON.parse(normalized.lessons[0].contentJson);
  assert.equal(parsedContent.blocks[0].text, 'Hello world');
  assert.equal(parsedContent.quiz[0].correctIndex, 1, 'Clamps quiz correctIndex safely');

  // PRO confirmation copy & Stars/Coins/Refund contract checks
  const messageJs = fs.readFileSync('tgcloud/handlers/message.js', 'utf8');
  assert.equal(/Unlimited Golden Rooms/i.test(messageJs), false, 'Stale PRO copy removed from message.js');
  assert.equal(
    messageJs.includes('5 Gold/day · 10 Silver/day · 10,000 Coins · 1.5x · Ad-Free'),
    true,
    'PRO confirmation copy matches ticketEconomy.js'
  );
  assert.equal(messageJs.includes('refundRes.isCourse'), true, 'Refund handler reports course revocation');

  const courseServiceJs = fs.readFileSync('tgcloud/lib/courseService.js', 'utf8');
  assert.equal(courseServiceJs.includes("kind: 'course_coins_purchase'"), true);
  assert.equal(courseServiceJs.includes('gte(gameProfiles.tokens, priceCoins)'), true, 'Atomic conditional Coins debit');
  assert.equal(courseServiceJs.includes("status: 'revoked'"), true, 'Revokes course enrollment on Stars refund');
  assert.equal(courseServiceJs.includes("code: 'LESSON_LOCKED'"), true, 'Locks unpaid lesson payloads server-side');

  console.log('ALL v43.0 MICRO-COURSES TESTS PASSED!');

  // 17. v43.1 Performance & Resource Guard: Seed Flag, KV Snapshot, 16KB/20-Vocab Limits, Video Facade, Metrics & LRU
  assert.equal(evaluateCatalogSeedDecision({ hasSeedFlag: true, hasAnyCourseRow: false }), false, 'Must NOT reseed when courses:seeded_v1 is set even if table empty/hidden');
  assert.equal(evaluateCatalogSeedDecision({ hasSeedFlag: false, hasAnyCourseRow: true }), false, 'Must NOT reseed when rows already exist');
  assert.equal(evaluateCatalogSeedDecision({ hasSeedFlag: false, hasAnyCourseRow: false }), true, 'Seeds only on fresh empty DB with no seed flag');

  const snapMeta = buildCatalogSnapshotMeta(
    [
      {
        courseId: 'pub-1',
        slug: 'pub-1',
        title: 'Academic Paraphrasing',
        subtitle: 'Boost Band 7',
        description: 'Fast drills',
        category: 'writing',
        level: 'B2',
        accessType: 'standard',
        priceStars: 149,
        priceCoins: 0,
        vocabCount: 6,
        estMinutes: 12,
        tagsJson: '["IELTS","Writing"]',
        status: 'published',
        sortOrder: 1,
        updatedAt: 1000,
      },
      {
        courseId: 'hid-1',
        slug: 'hid-1',
        title: 'Hidden Draft',
        status: 'hidden',
        sortOrder: 2,
      },
    ],
    new Map([['pub-1', [{ lessonId: 'pub-1-l2', sortOrder: 2 }, { lessonId: 'pub-1-l1', sortOrder: 1 }]]])
  );
  assert.equal(snapMeta.length, 1, 'Snapshot excludes hidden/draft courses');
  assert.deepEqual(snapMeta[0].lessonIds, ['pub-1-l1', 'pub-1-l2'], 'Lesson IDs ordered');
  assert.equal(snapMeta[0].searchKey.includes('academic paraphrasing'), true, 'Pre-indexed lowercase searchKey present');
  assert.equal('contentJson' in snapMeta[0], false, 'Snapshot excludes lesson bodies');
  assert.equal('quiz' in snapMeta[0], false, 'Snapshot excludes quiz answers');

  // 16 KB content limit & 20 vocab/lesson limit in upsertCourse/normalizeCoursePayload
  assert.equal(MAX_LESSON_CONTENT_BYTES, 16 * 1024);
  assert.equal(MAX_LESSON_VOCAB_COUNT, 20);
  const hugeBlocks = Array.from({ length: 18 }, (_, i) => ({ kind: 'paragraph', text: `p${i}_` + 'x'.repeat(1000) }));
  assert.throws(
    () =>
      normalizeCoursePayload({
        courseId: 'too-big',
        title: 'Oversized',
        lessons: [{ title: 'Heavy', content: { blocks: hugeBlocks, quiz: [] } }],
      }),
    /16 KB/i,
    'Rejects lesson content > 16 KB'
  );
  const tooManyVocab = Array.from({ length: 21 }, (_, i) => ({ word: `term${i}`, meaningEn: `Def ${i}` }));
  assert.throws(
    () =>
      normalizeCoursePayload({
        courseId: 'too-many-vocab',
        title: 'Crowded',
        lessons: [{ title: 'Vocab Overflow', vocab: tooManyVocab }],
      }),
    /20/,
    'Rejects lesson with > 20 vocab items'
  );

  // Lite Video Facade embed info
  const ytEmbed = buildVideoEmbedInfo('https://youtu.be/dQw4w9WgXcQ');
  assert.equal(ytEmbed?.embedUrl, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1');
  const vmEmbed = buildVideoEmbedInfo('https://vimeo.com/123456789');
  assert.equal(vmEmbed?.embedUrl, 'https://player.vimeo.com/video/123456789');
  assert.equal(buildVideoEmbedInfo('javascript:alert(1)'), null);
  assert.equal(buildVideoEmbedInfo('https://evil.example/embed/123'), null);

  // Conversion metrics aggregation & retention pruning
  let mMap: Record<string, any> = {};
  mMap = bumpConversionCounterMap(mMap, 'ielts-task2-blueprint', 'view', '2026-12-29');
  mMap = bumpConversionCounterMap(mMap, 'ielts-task2-blueprint', 'lesson1_done', '2026-12-29');
  mMap = bumpConversionCounterMap(mMap, 'ielts-task2-blueprint', 'buy_click', '2026-12-29');
  mMap = bumpConversionCounterMap(mMap, 'ielts-task2-blueprint', 'purchased', '2026-12-29');
  mMap = bumpConversionCounterMap(mMap, 'ielts-task2-blueprint', 'bogus_event', '2026-12-29');
  assert.equal(mMap['2026-12-29']['ielts-task2-blueprint'].view, 1);
  assert.equal(mMap['2026-12-29']['ielts-task2-blueprint'].purchased, 1);
  for (let d = 1; d <= 40; d += 1) {
    mMap = bumpConversionCounterMap(mMap, 'c1', 'view', `2026-01-${String(d).padStart(2, '0')}`);
  }
  assert.ok(Object.keys(mMap).length <= 35, 'Retains at most 35 days of KV metrics');

  // LRU 15-lesson eviction
  assert.equal(MAX_LESSON_CACHE_ENTRIES, 15);
  let lruKeys: string[] = [];
  for (let i = 1; i <= 17; i += 1) {
    const res = recordLessonCacheLru(lruKeys, `course_lesson_cache:c1:l${i}:1`);
    lruKeys = res.kept;
    if (i === 16) assert.deepEqual(res.evicted, ['course_lesson_cache:c1:l1:1']);
    if (i === 17) assert.deepEqual(res.evicted, ['course_lesson_cache:c1:l2:1']);
  }
  assert.equal(lruKeys.length, 15);
  assert.equal(lruKeys.includes('course_lesson_cache:c1:l1:1'), false);

  // Server contract checks: unchanged:true, KV keys, detail omits contentJson, lazy video iframe
  assert.equal(courseServiceJs.includes("const KV_SEEDED_KEY = 'courses:seeded_v1'"), true);
  assert.equal(courseServiceJs.includes("const KV_CATALOG_VERSION_KEY = 'courses:catalog_version'"), true);
  assert.equal(courseServiceJs.includes("const KV_CATALOG_JSON_KEY = 'courses:catalog_json'"), true);
  assert.equal(courseServiceJs.includes('unchanged: true'), true);
  const detailBlock = courseServiceJs.slice(
    courseServiceJs.indexOf("if (action === 'detail')"),
    courseServiceJs.indexOf("if (action === 'lesson')")
  );
  assert.equal(detailBlock.includes('contentJson'), false, 'detail response never leaks lesson bodies');
  assert.equal(detailBlock.includes('quiz:'), false, 'detail response never leaks quiz answers');

  const sheetTsx = fs.readFileSync('src/components/CourseDetailSheet.tsx', 'utf8');
  assert.equal(sheetTsx.includes('videoActivated && videoEmbed.embedUrl'), true, 'iframe mounts strictly on Play click');
  assert.equal(sheetTsx.includes('backdrop-blur'), false);

  console.log('ALL v43.1 PERFORMANCE, KV SNAPSHOT, VALIDATOR, VIDEO FACADE & LRU TESTS PASSED!');

  // 18. v43.2 Bot Integration, startapp Deep Links, 64-byte callback_data, Quiz XP Guard & Smart Nudges
  assert.deepEqual(parseCourseStartParam('c_ielts-task2-blueprint'), {
    slug: 'ielts-task2-blueprint',
    lessonIndex: undefined,
    refUserId: undefined,
    raw: 'c_ielts-task2-blueprint',
  });
  assert.deepEqual(parseCourseStartParam('c_ielts-listening-traps-pro_l_2'), {
    slug: 'ielts-listening-traps-pro',
    lessonIndex: 2,
    refUserId: undefined,
    raw: 'c_ielts-listening-traps-pro_l_2',
  });
  const refDeep = parseCourseStartParam('c_ielts-task2-blueprint_l_1_r_123456');
  assert.equal(refDeep?.slug, 'ielts-task2-blueprint');
  assert.equal(refDeep?.lessonIndex, 1);
  assert.equal(refDeep?.refUserId, '123456', 'Reserves optional future referral suffix cleanly');
  assert.equal(parseCourseStartParam('c_bad!slug'), null);
  assert.equal(parseCourseStartParam('c_foo_l_0'), null);
  assert.equal(formatCourseStartParam('ielts-task2-blueprint', 2), 'c_ielts-task2-blueprint_l_2');

  // 64-byte callback_data limits
  assert.equal(CALLBACK_DATA_MAX_BYTES, 64);
  for (const fk of ['all', 'free', 'coins', 'pro']) {
    const cb = buildCourseFilterCallback(fk);
    assert.ok(Buffer.byteLength(cb, 'utf8') <= 64, `Filter callback <= 64 bytes: ${cb}`);
  }
  const qCb = buildCourseQuizCallback(42, 12, 3, 2);
  assert.equal(qCb, 'cq:42:12:3:2');
  assert.ok(Buffer.byteLength(qCb, 'utf8') <= 64);
  assert.deepEqual(parseCourseQuizCallback(qCb), { numId: 42, lessonOrder: 12, qIdx: 3, optIdx: 2 });
  assert.equal(parseCourseQuizCallback('cq:slug-too-long:1:0:1'), null, 'Rejects non-numeric slug callback_data');
  assert.throws(() => assertValidCallbackData('x'.repeat(65)), /64/);

  // KV snapshot filter
  const fakeSnap = [
    { courseId: 'a', accessType: 'free' },
    { courseId: 'b', accessType: 'coins' },
    { courseId: 'c', accessType: 'standard' },
    { courseId: 'd', accessType: 'signature' },
  ];
  assert.equal(filterCoursesSnapshot(fakeSnap, 'all').length, 4);
  assert.equal(filterCoursesSnapshot(fakeSnap, 'free').length, 1);
  assert.equal(filterCoursesSnapshot(fakeSnap, 'coins').length, 1);
  assert.equal(filterCoursesSnapshot(fakeSnap, 'pro').length, 2);

  // Error classifiers
  assert.equal(isMessageNotModifiedError(new Error('Bad Request: message is not modified')), true);
  assert.equal(isMessageNotModifiedError(new Error('Network timeout')), false);
  assert.equal(isTelegramForbiddenError({ error_code: 403, message: 'Forbidden: bot was blocked by the user' }), true);
  assert.equal(isTelegramForbiddenError(new Error('500 internal error')), false);

  // Smart Nudge eligibility rules (48h+ idle, <=2/week, Mute, 403 unreachable, incomplete)
  const oldIdle = now - COURSE_NUDGE_MIN_IDLE_MS - 10_000;
  assert.equal(
    evaluateNudgeEligibility({ userId: '1', hasIncompleteCourse: true, lastActivityAt: oldIdle, nowMs: now }).eligible,
    true
  );
  assert.equal(
    evaluateNudgeEligibility({ userId: '1', hasIncompleteCourse: false, lastActivityAt: oldIdle, nowMs: now }).reason,
    'no_incomplete_course'
  );
  assert.equal(
    evaluateNudgeEligibility({ userId: '1', hasIncompleteCourse: true, lastActivityAt: now - 3600_000, nowMs: now }).reason,
    'recently_active'
  );
  assert.equal(
    evaluateNudgeEligibility({
      userId: '1',
      hasIncompleteCourse: true,
      lastActivityAt: oldIdle,
      nowMs: now,
      prefs: { '1': { muted: true } },
    }).reason,
    'muted'
  );
  assert.equal(
    evaluateNudgeEligibility({
      userId: '1',
      hasIncompleteCourse: true,
      lastActivityAt: oldIdle,
      nowMs: now,
      unreachableSet: new Set(['1']),
    }).reason,
    'bot_unreachable'
  );
  assert.equal(
    evaluateNudgeEligibility({
      userId: '1',
      hasIncompleteCourse: true,
      lastActivityAt: oldIdle,
      nowMs: now,
      weeklyLog: { '1': [now - 86_400_000, now - 2 * 86_400_000] },
    }).reason,
    'weekly_cap_reached'
  );

  // Contract checks: dynamic preview split, idempotent quiz XP, safe dryRun default, KV keys
  const coursesClientTs = fs.readFileSync('src/services/coursesClient.ts', 'utf8');
  assert.equal(/import\s*\{[^}]*SEED_COURSES/.test(coursesClientTs), false, 'coursesClient must not statically import SEED_COURSES');
  assert.equal(coursesClientTs.includes("import('./coursesPreviewFallback')"), true, 'Uses dynamic import for preview fallback');

  const courseBotJs = fs.readFileSync('tgcloud/lib/courseBot.js', 'utf8');
  assert.equal(courseBotJs.includes("kind: 'course_quiz_xp'"), true, 'Idempotent quiz XP in economy_ledger');
  assert.equal(courseBotJs.includes('isMessageNotModifiedError'), true);
  assert.equal(courseBotJs.includes('KV_BOT_UNREACHABLE_KEY'), true);

  const nudgeTaskJs = fs.readFileSync('tgcloud/tasks/sendCourseNudges.js', 'utf8');
  assert.equal(nudgeTaskJs.includes('input.dryRun === false ? false : true'), true, 'sendCourseNudges defaults safely to dryRun: true');

  const courseNotifyJs = fs.readFileSync('tgcloud/lib/courseNotify.js', 'utf8');
  assert.equal(courseNotifyJs.includes("courses:bot_unreachable"), true);
  assert.equal(courseNotifyJs.includes("courses:nudge_prefs"), true);

  console.log('ALL v43.2 BOT INTEGRATION, DEEP LINKS, CALLBACK SAFETY, QUIZ XP & NUDGE TESTS PASSED!');

  // 19. v43.3 Inline Mode (KV + 300s Cache), Deterministic Recs, Rich Lesson Blocks & Click-to-Load Audio
  assert.equal(INLINE_CACHE_TIME_SEC, 300);
  assert.equal(INLINE_MAX_RESULTS, 8);
  const inlinePool = Array.from({ length: 12 }, (_, i) => ({
    courseId: `c${i + 1}`,
    slug: `course-${i + 1}`,
    title: i === 2 ? 'IELTS Speaking Mastery' : `Academic Course ${i + 1}`,
    searchKey: i === 2 ? 'ielts speaking mastery fluency b2' : `academic course ${i + 1} writing b2`,
    sortOrder: i + 1,
  }));
  assert.equal(searchCatalogSnapshotForInline(inlinePool, '').length, 8, 'Empty inline query returns max 8 items');
  const hitSpeaking = searchCatalogSnapshotForInline(inlinePool, 'speaking fluency');
  assert.equal(hitSpeaking.length, 1);
  assert.equal(hitSpeaking[0].courseId, 'c3');
  assert.deepEqual(searchCatalogSnapshotForInline(inlinePool, 'nonexistent_xyz'), []);

  const inlineHandlerJs = fs.readFileSync('tgcloud/handlers/inline_query.js', 'utf8');
  assert.equal(inlineHandlerJs.includes('buildRoomInlineCard'), true, 'Preserves room inline card');
  assert.equal(inlineHandlerJs.includes('buildFriendInlineCard'), true, 'Preserves friend inline card');
  assert.equal(inlineHandlerJs.includes('INLINE_CACHE_TIME_SEC'), true, 'Uses 300s shared cache for course inline results');
  assert.equal(inlineHandlerJs.includes('courses:catalog_json'), true, 'Reads KV snapshot directly');

  // Deterministic recommendations (zero AI, zero dupes, max 3)
  const recs = buildCourseRecommendations([
    { courseId: 'c_prog', owned: true, lessonCount: 4, completedLessons: 2, accessType: 'standard', pricing: { unlockedByPro: false } },
    { courseId: 'c_free', owned: false, lessonCount: 3, completedLessons: 0, accessType: 'free', pricing: { unlockedByPro: false } },
    { courseId: 'c_coins', owned: false, lessonCount: 3, completedLessons: 0, accessType: 'coins', pricing: { unlockedByPro: false } },
    { courseId: 'c_done', owned: true, lessonCount: 3, completedLessons: 3, accessType: 'free', pricing: { unlockedByPro: false } },
  ]);
  assert.equal(recs.length, 3);
  assert.deepEqual(
    recs.map((r) => [r.course.courseId, r.reason]),
    [
      ['c_prog', 'continue'],
      ['c_free', 'free_pro'],
      ['c_coins', 'discover'],
    ]
  );
  assert.equal(new Set(recs.map((r) => r.course.courseId)).size, 3, 'No duplicate recommendations');

  // Rich structured blocks + backward compat + audioUrl sanitization
  const richContent = sanitizeLessonContent({
    audioUrl: 'https://demo-bucket.r2.dev/courses/v1/l1.mp3',
    blocks: [
      { kind: 'hook', label: 'Hook', text: '<b>Stop</b> repeating the prompt.' },
      { kind: 'rule', text: 'Always state your stance upfront.' },
      { kind: 'contrast', label: 'Band 5 vs Band 8', weak: '<i>Big problem</i>', strong: 'Severe structural challenge' },
      { kind: 'speaking_prompt', text: 'Describe a turning point for 2 minutes.' },
      { kind: 'paragraph', text: 'Legacy block stays compatible.' },
    ],
    quiz: [],
  });
  assert.equal(richContent.blocks.length, 5);
  assert.equal(richContent.blocks[0].text, 'Stop repeating the prompt.');
  assert.equal(richContent.blocks[2].weak, 'Big problem');
  assert.equal(richContent.blocks[2].strong, 'Severe structural challenge');
  assert.equal(richContent.audioUrl, 'https://demo-bucket.r2.dev/courses/v1/l1.mp3');

  assert.equal(sanitizeAudioUrl('https://premium-academic.r2.dev/courses/v1/a.mp3').startsWith('https://'), true);
  assert.equal(sanitizeAudioUrl('https://voice.workers.dev/clip.opus').startsWith('https://'), true);
  assert.equal(sanitizeAudioUrl('https://evil.example/a.mp3'), '');
  assert.equal(sanitizeAudioUrl('http://premium-academic.r2.dev/a.mp3'), '');
  assert.equal(sanitizeAudioUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeAudioUrl('https://user:pass@premium-academic.r2.dev/a.mp3'), '');

  const rejectedAudioContent = sanitizeLessonContent({
    audioUrl: 'https://evil.example/hack.mp3',
    blocks: [{ kind: 'paragraph', text: 'Hi' }],
  });
  assert.equal('audioUrl' in rejectedAudioContent, false, 'Untrusted audioUrl stripped from lesson content');

  const sheetAudioCheck = fs.readFileSync('src/components/CourseDetailSheet.tsx', 'utf8');
  assert.equal(sheetAudioCheck.includes('el.src = safeAudioUrl'), true, 'Sets src synchronously on tap');
  assert.equal(sheetAudioCheck.includes('preload="none"'), true, 'Audio uses preload=none');

  console.log('ALL v43.3 INLINE MODE, RECS, RICH BLOCKS & CLICK-TO-LOAD AUDIO TESTS PASSED!');

  // 20. v43.4 Signature 40% PRO, Creator Moderation (ADMIN_TG_ID), Rate Limit, Referral Self-Block, KV Bundles & saveData Prefetch
  const sigSeedPro = computeCourseEffectivePrice(sigSeed, true);
  assert.equal(sigSeed.priceStars, 399);
  assert.equal(sigSeedPro.priceStars, 239, 'Signature 399 Stars with 40% PRO discount = 239 Stars');
  assert.equal(sigSeedPro.discountPct, 40);
  assert.equal(sigSeedPro.unlockedByPro, false);

  // Admin moderation check fails closed when unset & rejects non-admin
  assert.equal(isAdminUser('999999', ''), false, 'Fails closed if ADMIN_TG_ID unset');
  assert.equal(isAdminUser('111111', '999999'), false, 'Rejects non-admin callback tap');
  assert.equal(isAdminUser('999999', '999999'), true, 'Accepts exact ADMIN_TG_ID');

  // Moderation callback_data <= 64 bytes
  const okCb = buildSubmissionModerationCallback('approve', 'sm9x8k2ab12cd');
  const noCb = buildSubmissionModerationCallback('reject', 'sm9x8k2ab12cd');
  assert.ok(Buffer.byteLength(okCb, 'utf8') <= 64 && Buffer.byteLength(noCb, 'utf8') <= 64);
  assert.deepEqual(parseSubmissionModerationCallback(okCb), { action: 'approve', submissionId: 'sm9x8k2ab12cd' });
  assert.deepEqual(parseSubmissionModerationCallback(noCb), { action: 'reject', submissionId: 'sm9x8k2ab12cd' });
  assert.equal(parseSubmissionModerationCallback('cs:ok:x'), null);

  // 24h submission rate limit & sanitization
  assert.equal(evaluateSubmissionRateLimit(0, now).ok, true);
  assert.equal(evaluateSubmissionRateLimit(now - 3600_000, now).ok, false, 'Blocks duplicate submission within 24h');
  assert.equal(evaluateSubmissionRateLimit(now - SUBMISSION_COOLDOWN_MS - 1000, now).ok, true, 'Allows submission after 24h');
  const cleanSub = sanitizeSubmissionPayload({
    title: '<b>IELTS Band 8 Cohesion</b>',
    level: 'C1',
    category: 'writing',
    sampleLessonSummary: '<i>Full lesson 1 outline covering thesis precision and contrast pairs.</i>',
    proposedPriceStars: 99999,
  });
  assert.equal(cleanSub.title, 'IELTS Band 8 Cohesion');
  assert.equal(cleanSub.proposedPriceStars, 2999, 'Clamps max proposed Stars price');
  assert.throws(() => sanitizeSubmissionPayload({ title: 'Hi', sampleLessonSummary: 'Too short' }));

  // Referral attribution blocks self-referral & invalid values
  assert.equal(sanitizeCourseReferral({ referrerId: '555123', buyerId: '555123' }), '', 'Blocks self-referral');
  assert.equal(sanitizeCourseReferral({ referrerId: 'abc', buyerId: '123456' }), '', 'Rejects non-numeric referrer');
  assert.equal(sanitizeCourseReferral({ referrerId: '777888', buyerId: '123456' }), '777888');

  // KV Bundles server-side pricing
  const bundles = normalizeBundleList(
    [
      {
        bundleId: 'ielts-combo',
        title: 'Listening + Band 8 Bundle',
        courseIds: ['ielts-listening-traps-pro', 'ielts-band8-masterclass', 'nonexistent'],
        discountPct: 20,
      },
      {
        bundleId: 'single-only',
        title: 'Invalid 1-course bundle',
        courseIds: ['ielts-listening-traps-pro'],
      },
    ],
    [
      { courseId: 'ielts-listening-traps-pro', priceStars: 149 },
      { courseId: 'ielts-band8-masterclass', priceStars: 399 },
    ]
  );
  assert.equal(bundles.length, 1, 'Skips 1-course bundle and unknown IDs');
  assert.equal(bundles[0].baseTotalStars, 548);
  assert.equal(bundles[0].priceStars, 438, '20% off 548 = 438 Stars');
  const bundlePro = computeBundleEffectivePrice(bundles[0], true);
  assert.equal(bundlePro.priceStars, 372, 'PRO gets extra 15% off bundle (438 * 0.85 = 372)');

  // Contract checks: schema, admin gate, KV bundles, saveData idle prefetch
  const schemaJs = fs.readFileSync('tgcloud/schema.js', 'utf8');
  assert.equal(schemaJs.includes("'course_submissions'"), true);
  assert.equal(courseBotJs.includes('isAdminUser(callbackQuery?.from?.id, adminTgId)'), true);
  assert.equal(courseServiceJs.includes("const KV_BUNDLES_JSON_KEY = 'courses:bundles_json'"), true);
  const appTsx = fs.readFileSync('src/App.tsx', 'utf8');
  assert.equal(appTsx.includes('saveData'), true, 'Respects navigator.connection.saveData before idle prefetch');
  assert.equal(appTsx.includes('requestIdleCallback'), true);

  console.log('ALL v43.4 SIGNATURE SHOWCASE, CREATOR MODERATION, REFERRAL, BUNDLES & PREFETCH TESTS PASSED!');

  // 21. v43.5 Stable numId, Referral Report (28d hold + refund deduction), Prorated Bundle Guards & 1-Tap Audio
  const stableSnap = buildCatalogSnapshotMeta(
    [
      { courseId: 'brand-new', slug: 'brand-new', title: 'New Top Course', status: 'published', sortOrder: 1 },
      { courseId: 'ielts-task2-blueprint', slug: 'ielts-task2-blueprint', title: 'Task 2', status: 'published', sortOrder: 10 },
      { courseId: 'speaking-fluency-pack', slug: 'speaking-fluency-pack', title: 'Speaking', status: 'published', sortOrder: 20 },
    ],
    new Map(),
    new Map([
      ['ielts-task2-blueprint', 1],
      ['speaking-fluency-pack', 2],
    ])
  );
  const numMap = new Map(stableSnap.map((s) => [s.courseId, s.numId]));
  assert.equal(numMap.get('ielts-task2-blueprint'), 1, 'Existing course keeps numId=1 even when lower sortOrder course inserted');
  assert.equal(numMap.get('speaking-fluency-pack'), 2, 'Existing course keeps numId=2');
  assert.equal(numMap.get('brand-new'), 3, 'New course receives max+1 without shifting existing numIds');

  // Referral report: deducts refunded_payment automatically & splits <28d pendingHold vs >=28d eligible
  const dayMs = 24 * 60 * 60 * 1000;
  const rep = computeReferralReport(
    [
      {
        kind: 'course_purchase',
        starsAmount: 149,
        createdAt: now - 35 * dayMs, // >= 28d -> eligible
        metaJson: JSON.stringify({ orderId: 'o1', chargeId: 'ch1', referrerId: '888001' }),
      },
      {
        kind: 'course_purchase',
        starsAmount: 399,
        createdAt: now - 10 * dayMs, // < 28d -> pending_hold
        metaJson: JSON.stringify({ orderId: 'o2', chargeId: 'ch2', referrerId: '888001' }),
      },
      {
        kind: 'course_purchase',
        starsAmount: 239,
        createdAt: now - 40 * dayMs, // refunded -> excluded from eligible & pending
        metaJson: JSON.stringify({ orderId: 'o3', chargeId: 'ch3', referrerId: '888001' }),
      },
      {
        kind: 'course_refund',
        starsAmount: -239,
        createdAt: now - 30 * dayMs,
        metaJson: JSON.stringify({ orderId: 'o3', chargeId: 'ch3' }),
      },
    ],
    now,
    28
  );
  assert.equal(rep.referrers.length, 1);
  assert.equal(rep.referrers[0].grossOrders, 3);
  assert.equal(rep.referrers[0].refundedOrders, 1);
  assert.equal(rep.referrers[0].netOrders, 2);
  assert.equal(rep.referrers[0].eligibleStars, 149);
  assert.equal(rep.referrers[0].pendingHoldStars, 399);
  assert.equal(rep.referrers[0].refundedStars, 239);

  // Bundle protection against double-paying & charging PRO for free standard courses
  const bCatalog = new Map([
    ['std-1', { courseId: 'std-1', accessType: 'standard', priceStars: 149 }],
    ['sig-1', { courseId: 'sig-1', accessType: 'signature', priceStars: 399 }],
  ]);
  const testBundle = { bundleId: 'combo', courseIds: ['std-1', 'sig-1'], discountPct: 20 };
  const bFull = evaluateUserBundlePricing(testBundle, { ownedCourseIds: new Set(), isPro: false, catalogById: bCatalog });
  assert.equal(bFull.purchasable, true);
  assert.equal(bFull.reason, 'full');
  assert.equal(bFull.priceStars, 438); // (149 + 399) * 0.8 = 438.4 -> 438

  const bPro = evaluateUserBundlePricing(testBundle, { ownedCourseIds: new Set(), isPro: true, catalogById: bCatalog });
  assert.equal(bPro.purchasable, true);
  assert.equal(bPro.reason, 'prorated', 'Excludes standard course free to PRO');
  assert.deepEqual(bPro.remainingCourseIds, ['sig-1']);
  assert.equal(bPro.priceStars, 239, 'Only charges PRO 40% discounted signature price (239)');

  const bAllOwned = evaluateUserBundlePricing(testBundle, { ownedCourseIds: new Set(['sig-1']), isPro: true, catalogById: bCatalog });
  assert.equal(bAllOwned.purchasable, false);
  assert.equal(bAllOwned.reason, 'already_owned_or_pro');

  // Contract checks
  const upsertTaskJs = fs.readFileSync('tgcloud/tasks/upsertCourse.js', 'utf8');
  assert.equal(upsertTaskJs.includes("action === 'referral_report'"), true);
  const hubTsx = fs.readFileSync('src/components/CoursesHub.tsx', 'utf8');
  assert.equal(hubTsx.includes('bundles.length > 0'), true);
  const detailAudioRef = fs.readFileSync('src/components/CourseDetailSheet.tsx', 'utf8');
  assert.equal(detailAudioRef.includes('el.play()'), true, 'Synchronous 1-tap play inside user gesture');

  // v43.5.1 Bundle SKU fulfillment, refund revocation & bundle referral report
  assert.equal(isBundleSku(buildBundleSku('ielts-combo')), true);
  assert.equal(parseBundleIdFromSku('bundle:ielts-combo'), 'ielts-combo');
  assert.equal(isBundleSku('course:ielts-combo'), false);

  const ticketWalletJs = fs.readFileSync('tgcloud/lib/ticketWallet.js', 'utf8');
  assert.equal(ticketWalletJs.includes('validateBundleStarsPreCheckout'), true);
  assert.equal(ticketWalletJs.includes('fulfillBundleStarsOrderAtomic'), true);
  assert.equal(ticketWalletJs.includes('revokeBundleStarsOrderAtomic'), true);

  const bundleRefRep = computeReferralReport(
    [
      {
        kind: 'bundle_purchase',
        starsAmount: 438,
        createdAt: now - 30 * dayMs,
        metaJson: JSON.stringify({ orderId: 'bn1', chargeId: 'bch1', referrerId: '999001' }),
      },
      {
        kind: 'bundle_refund',
        starsAmount: -438,
        createdAt: now - 20 * dayMs,
        metaJson: JSON.stringify({ orderId: 'bn1', chargeId: 'bch1' }),
      },
    ],
    now,
    28
  );
  assert.equal(bundleRefRep.referrers[0].refundedOrders, 1);
  assert.equal(bundleRefRep.referrers[0].eligibleStars, 0);

  console.log('ALL v43.5 + v43.5.1 STABLE NUMID, REFERRAL REPORT, BUNDLE FULFILLMENT/REFUND & IOS 1-TAP AUDIO TESTS PASSED!');
}

main().catch((err) => {
  console.error('VERIFICATION FAILED:', err);
  process.exit(1);
});
