// Automated verification suite for Enhanced Phase A:
// - Audio sprite manifest integrity + SHA-256 spriteHash match + zero overlaps
// - Mulberry32 determinism, 200 unique surnames, Fisher-Yates A-D balance
// - Exact RMS-normalized SNR gain equation
// - Canonical listeningGrader checks (price, phone, postcode, date, UK/US text, map pin)
// - Procedural sprint generation across all 12 units (incl. Unit 7 map_pin)
// - IRT-lite update, memory attenuation, and freshAttempts >= 10 band gate
// - CRDT-lite semantic metaMerge (Math.max traps, bounded LRU union, LWW ability, proto guard)
// - Zero Unicode emojis across all Phase A files

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import manifestRaw from '../src/data/audioSpriteManifest.json';
import { computeNoiseGain, getSpriteUrl } from '../src/lib/audioSpriteEngine';
import {
  canonicalizeDate,
  canonicalizePhone,
  canonicalizePrice,
  countIeltsWords,
  gradeListeningAnswer,
  isListeningAnswerCorrect,
  isPlausibleEnglishWord,
} from '../src/lib/listeningGrader';
import { computeDynamicXp, resolvePaceTag } from '../src/components/LessonFinishView';
import { previewSrsIntervals, scheduleSrsCard } from '../src/services/tgServerless';
import { isChunkLoadError } from '../src/components/LazyErrorBoundary';
import { formatAlertCount, normalizeMistakeTagLabel } from '../src/components/BandRadar';
import { getBandCalibrationStatus, patchUserPrefsInMeta, readUserPrefs } from '../src/lib/userPrefs';
import { pickPrimaryActionSkill, resolveSkillMasteryState } from '../src/components/LearnHub';
import { classifyWordStatus } from '../src/components/VocabSrs';
import { resolveSplashRemainingMs, shouldShowAppSplash } from '../src/components/AppSplash';
import { DEFAULT_USER_STATE } from '../src/data/ieltsCurriculum';
import { LISTENING_PACKS } from '../src/data/listeningPacks';
import {
  computeFleschKincaid,
  computeReadingPace,
  getOrderedReadingOptions,
  getWeakestReadingTrap,
  guessingCorrectedAccuracy,
  recordReadingTrapInMeta,
} from '../src/lib/readingAnalytics';
import { READING_PACKS } from '../src/data/readingPacks';
import guideManifestRaw from '../src/data/guideAudioManifest.json';
import tier1Raw from '../src/data/lexicon_tier1.json';
import tier2Raw from '../src/data/lexicon_tier2.json';
import { WRITING_PACKS } from '../src/data/writingPacks';
import {
  getWeakestWritingTrap,
  gradeWritingDraft,
  recordWritingTrapInMeta,
} from '../src/lib/writingGrader';
import {
  analyzeAcousticFrames,
  getWeakestSpeakingTrap,
  isLikelyOffTopicGreeting,
  recordSpeakingTrapInMeta,
} from '../src/lib/speakingAcousticEngine';
import {
  LexiconEntry,
  allowGloss,
  buildSpoilerSet,
  computeAlphaSlow,
  computeLookupEta,
  computePopoverGeometry,
  computeRaisedCosineGain,
  getDacWakeLeadInSec,
  getSlowRateBucket,
  isExamValid,
  normalizeLemma,
  resolveTapMode,
} from '../src/lib/lexiconEngine';

const TEST_LEXICON: Record<string, LexiconEntry> = (() => {
  const out: Record<string, LexiconEntry> = {};
  for (const [k, v] of Object.entries(tier2Raw as Record<string, Omit<LexiconEntry, 'tier'>>)) {
    out[k] = { ...v, tier: 2 };
  }
  for (const [k, v] of Object.entries(tier1Raw as Record<string, Omit<LexiconEntry, 'tier'>>)) {
    out[k] = { ...v, tier: 1 };
  }
  return out;
})();
import {
  FRESH_ATTEMPTS_FOR_BAND_GATE,
  INITIAL_LISTENING_ABILITY,
  SURNAME_POOL,
  createMulberry32,
  generateInfiniteSprint,
  getCalibratedListeningBand,
  hashSeedString,
  recordLruInMeta,
  seededShuffle,
  selectAcousticProfile,
  updateListeningAbility,
} from '../src/lib/proceduralListening';
// @ts-ignore JS shared server module
import { mergeUserMeta, SEEN_ITEMS_LIMIT, SEEN_SURNAMES_LIMIT } from '../tgcloud/lib/metaMerge.js';
import { PRESENCE_TTL_MS, isUserOnline } from '../src/games/core/presenceEngine';
import {
  buildIdempotencyKey,
  consumeInviteToken,
  createTokenBucket,
  isInviteExpired,
} from '../src/games/core/inviteClient';
import {
  buildFriendInviteUrl,
  buildRoomInviteUrl,
  computeRankTier,
  normalizePlayerIdentity,
  parseFriendStartParam,
  parseRoomStartParam,
} from '../src/games/core/roomClient';
import {
  ROUND_CLASH_MS,
  VERDICT_HOLD_MS,
  canUserEditPhase,
  getNextLockstepPhase,
  resolveActiveUserId,
  resolveRoundClashWinner,
  shouldAcceptEpochPacket,
} from '../src/games/cartridges/vox-duel/lockstepFsm';
// @ts-ignore JS shared server module
import {
  TIMEOUT_GRACE_MS,
  buildMatchManifest,
  canAdvanceOnTimeout,
  computeMaxStreak,
  createInitialTurnCursor,
  nextCursor,
  validateTurnSyncAuthority,
} from '../tgcloud/lib/roleEngine.js';
import { formatPlayerRange } from '../src/games/core/registry';
import {
  computeEwmaVoiceEnergy,
  computeSpeakerArcStates,
  estimateOpusBandwidthKbps,
  getDuckingGain,
  isVoiceSpeaking,
  normalizeDbLoudness,
  resolveVoiceDiagnosticBadge,
  shouldAutoMuteForListening,
  stepAttackRelease,
  tuneOpusSdp,
  updateRfc3550Jitter,
} from '../src/games/voice/voiceMath';
// @ts-ignore JS shared server module
import {
  buildCanonicalCardSignPayload,
  buildExternalCardImageUrl,
  buildFriendRequestCardSvg,
  buildVsRoomCardSvg,
  hmacSha256Base64Url,
  isAllowedTelegramAvatarUrl,
} from '../tgcloud/lib/inviteCards.js';
import { buildRoomPreviewSvgDataUri } from '../src/games/core/vsCard';
import {
  canConsumeDeepLink,
  extractRawStartParam,
  parsePendingDeepLink,
} from '../src/games/core/deepLinkRouter';
// @ts-ignore JS shared server module
import {
  DECLINE_COOLDOWN_MS,
  projectPublicPlayerProfile,
  resolveFriendRelationshipState,
} from '../tgcloud/lib/friendFsm.js';
// @ts-ignore JS shared server module
import {
  FRIEND_SEARCH_MAX_RESULTS,
  FRIEND_SEARCH_RATE_LIMIT_PER_MIN,
  isValidTelegramUsername,
  levenshteinDistance,
  normalizeSearchQuery,
  rankFriendSearchResults,
  scoreFriendSearchCandidate,
} from '../tgcloud/lib/friendSearch.js';
// @ts-ignore JS shared server module
import {
  computeIncrementalMean,
  computeMatchRewards,
  computePaceMultiplier,
  computeRoundsMultiplier,
  evaluateMatchOutcome,
  IDLE_ROOM_TTL_MS,
  isRoomIdleExpired,
  normalizeVoxMatchConfig,
} from '../tgcloud/lib/gameUtils.js';
import { computeRankProgress } from '../src/games/core/roomClient';
import {
  buildMatchSchedule,
  estimateMatchDurationMinutes,
  formatScheduleSummary,
  getPaceDurations,
  pickTopicReelCandidates,
  resolveRoundAskerUserId,
} from '../src/games/cartridges/vox-duel/matchConfig';
// @ts-ignore JS shared server module
import {
  AUTO_UNREADY_GRACE_MS,
  HOST_DISCONNECTED_MS,
  isHostDisconnected,
  PRESENCE_TTL_AWAY_MS,
  PRESENCE_TTL_DEFAULT_MS,
  PRESENCE_TTL_ROOM_MS,
  resolvePresenceStatus,
  shouldAutoUnreadyGuest,
} from '../tgcloud/lib/presenceFsm.js';
import {
  VOX_TOPIC_DECK,
  drawSeededTopicDeck,
  getTopicById,
  pickFirstAskerUserId,
  pickRoundTopic,
} from '../src/games/cartridges/vox-duel/topicDeck';
import {
  evaluateQuestionGate,
  evaluateWritingAudit,
  shannonEntropy,
} from '../src/games/cartridges/vox-duel/grammarAudit';
import {
  alignSpokenWords,
  classifyPaceBand,
  computeAcousticScore,
  computeAskerAudit,
  computeComplexClauseBonus,
  computeGaussianPaceScore,
  computeKaraokeHitIndices,
  computeSmoothTopicFactor,
  dedupeSpeechTranscript,
  phoneticKey,
  scoreTopicRelevance,
} from '../src/games/cartridges/vox-duel/speechScoring';
import { spellCheckText } from '../src/games/cartridges/vox-duel/spellCheck';
import { auditTurn } from '../src/games/cartridges/vox-duel/auditContract';
import {
  computeAnswerAudit,
  computeAnswerNoveltyRatio,
  evaluateQuestionAnswerMatch,
} from '../src/games/cartridges/vox-duel/answerAudit';
import { extractAnswerTurnContext } from '../src/games/cartridges/vox-duel/answerIntent';
import { auditCollocations } from '../src/games/cartridges/vox-duel/collocationAudit';
import { getGameManifest } from '../src/games/core/registry';

const ROOT = process.cwd();

function testSpriteManifest(): void {
  const mp3Path = path.join(ROOT, 'public/audio/listening/sprite_uk_a.mp3');
  assert.ok(fs.existsSync(mp3Path), 'sprite_uk_a.mp3 must exist');
  const bytes = fs.readFileSync(mp3Path);
  const actualHash = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 8);
  assert.equal(manifestRaw.spriteHash, actualHash, 'spriteHash must match SHA-256[:8]');
  assert.ok(getSpriteUrl().includes(`?v=${actualHash}`), 'Sprite URL must include ?v=<hash>');
  assert.ok(manifestRaw.speechRms > 0 && manifestRaw.speechRms < 1, 'speechRms must be normalized in (0,1)');

  const entries = Object.entries(manifestRaw.shards as unknown as Record<string, [number, number]>);
  assert.ok(entries.length >= 120, `Expected >=120 shards, got ${entries.length}`);

  const sorted = entries.map(([k, [s, e]]) => ({ k, s, e })).sort((a, b) => a.s - b.s);
  for (let i = 0; i < sorted.length; i++) {
    assert.ok(sorted[i].e > sorted[i].s, `Shard ${sorted[i].k} must have positive duration`);
    if (i > 0) {
      assert.ok(
        sorted[i].s >= sorted[i - 1].e,
        `Overlap between ${sorted[i - 1].k} (${sorted[i - 1].e}) and ${sorted[i].k} (${sorted[i].s})`
      );
    }
  }

  // Ensure every surname letter a..z is present
  for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
    assert.ok(ch in manifestRaw.shards, `Missing letter shard: ${ch}`);
  }
  console.log(
    `PASS sprite manifest: ${entries.length} shards, ${manifestRaw.sizeKb} KB, hash=${actualHash}, speechRms=${manifestRaw.speechRms}`
  );
}

function testPrngAndDistribution(): void {
  assert.equal(SURNAME_POOL.length, 200, 'SURNAME_POOL must contain exactly 200 surnames');
  assert.equal(new Set(SURNAME_POOL.map((s) => s.toLowerCase())).size, 200, 'All 200 surnames must be unique');
  for (const s of SURNAME_POOL) {
    assert.match(s, /^[A-Za-z]+$/, `Surname ${s} must be pure A-Z`);
  }

  const r1 = createMulberry32(hashSeedString('tg-123:unit-1:1'));
  const r2 = createMulberry32(hashSeedString('tg-123:unit-1:1'));
  const r3 = createMulberry32(hashSeedString('tg-123:unit-1:2'));
  assert.equal(r1(), r2(), 'Mulberry32 must be deterministic for same seed');
  assert.notEqual(r1(), r3(), 'Different seeds must produce different sequences');

  // Verify balanced Fisher-Yates slot placement for the target option across 2,000 draws
  const counts = [0, 0, 0, 0];
  const distRng = createMulberry32(424242);
  for (let i = 0; i < 2000; i++) {
    const shuffled = seededShuffle(['TARGET', 'D1', 'D2', 'D3'], distRng);
    counts[shuffled.indexOf('TARGET')] += 1;
  }
  for (let i = 0; i < 4; i++) {
    const pct = counts[i] / 2000;
    assert.ok(pct > 0.21 && pct < 0.29, `Option slot ${i} skewed: ${(pct * 100).toFixed(1)}%`);
  }
  console.log(`PASS PRNG & Fisher-Yates balance: [${counts.map((c) => `${((c / 2000) * 100).toFixed(1)}%`).join(', ')}]`);
}

function testSnrMath(): void {
  const gEqual24 = computeNoiseGain(0.1, 0.1, 24);
  const gEqual15 = computeNoiseGain(0.1, 0.1, 15);
  const gEqual10 = computeNoiseGain(0.1, 0.1, 10);
  assert.ok(Math.abs(gEqual24 - Math.pow(10, -24 / 20)) < 1e-6);
  assert.ok(Math.abs(gEqual15 - Math.pow(10, -15 / 20)) < 1e-6);
  assert.ok(Math.abs(gEqual10 - Math.pow(10, -10 / 20)) < 1e-6);

  // Unequal RMS test: speech=-18 dBFS (~0.125), noise=-6 dBFS (~0.5) => must scale down by 0.25x
  const gScaled = computeNoiseGain(0.125, 0.5, 15);
  const expected = 0.25 * Math.pow(10, -15 / 20);
  assert.ok(Math.abs(gScaled - expected) < 1e-6, 'SNR must normalize by RMS_speech / RMS_noise');
  assert.equal(computeNoiseGain(0, 0.1, 15), 0);
  console.log(`PASS RMS-normalized SNR math: +24dB=${gEqual24.toFixed(4)}, +15dB=${gEqual15.toFixed(4)}, unequal=${gScaled.toFixed(4)}`);
}

function testListeningGrader(): void {
  assert.equal(canonicalizePrice('£68'), '68');
  assert.equal(canonicalizePrice('68 pounds'), '68');
  assert.equal(canonicalizePrice('fifty pounds'), '50');
  assert.ok(isListeningAnswerCorrect({ correctAnswer: '£68', gradeKind: 'price' }, '68 pounds'));
  assert.ok(isListeningAnswerCorrect({ correctAnswer: '£50', gradeKind: 'price' }, 'fifty'));
  assert.ok(!isListeningAnswerCorrect({ correctAnswer: '£50', gradeKind: 'price' }, '15'));

  assert.equal(canonicalizePhone('07449 201'), '07449201');
  assert.ok(isListeningAnswerCorrect({ correctAnswer: '07449 201', gradeKind: 'phone' }, '07449201'));
  assert.ok(isListeningAnswerCorrect({ correctAnswer: '07440 901', gradeKind: 'phone' }, 'oh 7440 901'));

  assert.ok(isListeningAnswerCorrect({ correctAnswer: 'SW14 8BT', gradeKind: 'postcode' }, 'sw148bt'));

  assert.equal(canonicalizeDate('October 15th'), '10-15');
  assert.equal(canonicalizeDate('15 October'), '10-15');
  assert.equal(canonicalizeDate('Oct 15'), '10-15');
  assert.equal(canonicalizeDate('the fifteenth of October'), '10-15');
  assert.equal(canonicalizeDate('15/10'), '10-15');
  assert.ok(isListeningAnswerCorrect({ correctAnswer: 'October 15th', gradeKind: 'date' }, '15 oct'));
  assert.ok(isListeningAnswerCorrect({ correctAnswer: 'centre', gradeKind: 'text' }, 'center'));
  assert.ok(isListeningAnswerCorrect({ correctAnswer: 'B', gradeKind: 'map_pin' }, 'b'));

  // Advanced IELTS grader rules (generalized phonotactics — zero word allowlist!)
  assert.equal(isPlausibleEnglishWord('lsjfjafljdf'), false, 'Keyboard gibberish must be rejected');
  assert.equal(isPlausibleEnglishWord('qzxcvbnm'), false, 'Random consonant string must be rejected');
  assert.equal(isPlausibleEnglishWord('strengths'), true, 'strengths must pass phonotactics');
  assert.equal(isPlausibleEnglishWord('twelfths'), true, 'twelfths must pass phonotactics');
  assert.equal(isPlausibleEnglishWord('rhythms'), true, 'rhythms must pass phonotactics');
  assert.equal(isPlausibleEnglishWord('lengths'), true, 'lengths must pass phonotactics');
  assert.equal(isPlausibleEnglishWord('sixths'), true, 'sixths must pass phonotactics');
  assert.equal(isPlausibleEnglishWord('nymphs'), true, 'nymphs must pass phonotactics');
  assert.equal(isPlausibleEnglishWord('depths'), true, 'depths must pass phonotactics');
  assert.equal(isPlausibleEnglishWord('widths'), true, 'widths must pass phonotactics');

  // Verify Unit 1 Q2 date trap bug is fixed
  const u1q2 = LISTENING_PACKS['unit-1'].questions.find((q) => q.id === 'u1-l2');
  assert.ok(u1q2 && !/october|twelfth/i.test(u1q2.distractorTrap?.decoy || ''), 'u1-l2 must not carry date decoy');

  // Dynamic XP & Honest Mastery pace gate checks
  assert.equal(computeDynamicXp({ accuracyPercent: 100, examMode: false }).total, 25);
  assert.equal(computeDynamicXp({ accuracyPercent: 100, examMode: true }).total, 35);
  assert.equal(computeDynamicXp({ accuracyPercent: 100, examMode: true, isRepeatMastery: true }).total, 5);
  assert.equal(resolvePaceTag(18, 56), 'Quick Recall');
  assert.equal(resolvePaceTag(60, 56), 'Exam Pace');
  assert.equal(resolvePaceTag(180, 56), 'Deep Study');
  const gib = gradeListeningAnswer({ correctAnswer: 'Marchant', gradeKind: 'text' }, 'lsjfjafljdf');
  assert.equal(gib.verdict, 'gibberish');

  assert.equal(countIeltsWords('part-time'), 1, 'Hyphenated word counts as 1 IELTS word');
  assert.equal(countIeltsWords('old clock tower'), 3);

  const artWarn = gradeListeningAnswer({ correctAnswer: 'month', gradeKind: 'text', wordLimit: 'ONE WORD ONLY' }, 'the month');
  assert.equal(artWarn.verdict, 'article_warning');
  assert.equal(artWarn.burnAttempt, false, 'Extra article must NOT burn an attempt');

  const teenTy1 = gradeListeningAnswer({ correctAnswer: '£50', gradeKind: 'price' }, '15');
  assert.equal(teenTy1.verdict, 'wrong', '15 vs 50 must NEVER be near_miss');
  const teenTy2 = gradeListeningAnswer({ correctAnswer: 'fifteen', gradeKind: 'text' }, 'fifty');
  assert.equal(teenTy2.verdict, 'wrong', 'fifteen vs fifty must NEVER be near_miss');

  const pluralErr = gradeListeningAnswer({ correctAnswer: 'month', gradeKind: 'text' }, 'months');
  assert.equal(pluralErr.verdict, 'plural_mismatch', 'month vs months must flag plural_mismatch');

  const closeSpell = gradeListeningAnswer({ correctAnswer: 'projector', gradeKind: 'text' }, 'projecter');
  assert.equal(closeSpell.verdict, 'near_miss', 'Ordinary 1-letter typo flags near_miss');

  console.log('PASS listeningGrader canonical + advanced rules (bigram/hyphen/article/teen-ty/plural)');
}

function testProceduralSprintsAndIrt(): void {
  const shards = manifestRaw.shards as unknown as Record<string, [number, number]>;
  let unit7MapCount = 0;

  for (let u = 1; u <= 12; u++) {
    const unitId = `unit-${u}`;
    const sprint = generateInfiniteSprint({
      telegramId: 'tg-999',
      unitId,
      sessionIndex: 1,
      count: 5,
    });
    assert.equal(sprint.length, 5, `${unitId} must generate 5 drills`);
    for (const q of sprint) {
      for (const tok of q.tokens) {
        assert.ok(tok.shard in shards, `Missing shard ${tok.shard} used in ${q.id}`);
      }
      if (q.inputKind === 'mcq') {
        assert.equal(q.options?.length, 4, `MCQ ${q.id} must have 4 options`);
        assert.ok(q.options?.includes(q.correctAnswer), `MCQ ${q.id} options must include answer`);
        assert.equal(new Set(q.options).size, 4, `MCQ ${q.id} options must be unique`);
      }
      if (unitId === 'unit-7' && q.family === 'map_direction') unit7MapCount += 1;
    }
  }
  assert.ok(unit7MapCount >= 2, `Unit 7 must prioritize map_direction drills (got ${unit7MapCount})`);

  // Verify revised date uses natural "i_meant -> on_the -> ordinal",
  // and phone (11 digits, no booking_ref) vs booking_ref (alphanumeric) are separated
  let sawDateWithOnThe = false;
  let sawPhone11 = false;
  let sawBookingRef = false;
  for (let s = 1; s <= 25; s++) {
    const items = generateInfiniteSprint({ telegramId: 'check', unitId: 'unit-1', sessionIndex: s, count: 5 });
    for (const q of items) {
      if (q.family === 'revised_date') {
        const seq = q.tokens.map((t) => t.shard);
        const im = seq.indexOf('i_meant');
        if (im !== -1 && seq[im + 1] === 'on_the') sawDateWithOnThe = true;
      }
      if (q.gradeKind === 'phone') {
        assert.ok(!q.tokens.some((t) => t.shard === 'booking_ref'), 'Phone must NOT say booking_ref');
        assert.equal(canonicalizePhone(q.correctAnswer).length, 11, 'UK phone must be 11 digits');
        sawPhone11 = true;
      }
      if (q.gradeKind === 'code') {
        assert.ok(q.tokens.some((t) => t.shard === 'booking_ref'), 'Alphanumeric booking ref uses booking_ref shard');
        sawBookingRef = true;
      }
    }
  }
  assert.ok(sawDateWithOnThe, 'Revised date must include "on_the" after "i_meant"');
  assert.ok(sawPhone11, 'Must generate 11-digit UK phone drills');
  assert.ok(sawBookingRef, 'Must generate alphanumeric booking ref drills');

  // IRT-lite checks: fresh update vs repeated static skip + band gate
  let ab = { ...INITIAL_LISTENING_ABILITY };
  assert.equal(getCalibratedListeningBand(ab), null, 'Band must stay gated before 10 fresh items');

  const afterFreshRight = updateListeningAbility(ab, {
    difficultyB: 5.5,
    acousticStress: 0,
    isCorrectFirstTry: true,
    seenCount: 0,
    isProceduralFresh: true,
    nowMs: 1000,
  });
  assert.ok(afterFreshRight.theta > ab.theta && afterFreshRight.freshAttempts === 1);

  const afterRepeatStatic = updateListeningAbility(afterFreshRight, {
    difficultyB: 5.5,
    acousticStress: 0,
    isCorrectFirstTry: true,
    seenCount: 2,
    isProceduralFresh: false,
    nowMs: 2000,
  });
  assert.equal(afterRepeatStatic.theta, afterFreshRight.theta, 'Repeated static items must NOT inflate theta');
  assert.equal(afterRepeatStatic.freshAttempts, afterFreshRight.freshAttempts);

  for (let i = 0; i < FRESH_ATTEMPTS_FOR_BAND_GATE; i++) {
    ab = updateListeningAbility(ab, {
      difficultyB: 5.5,
      acousticStress: 0.1,
      isCorrectFirstTry: true,
      seenCount: 0,
      isProceduralFresh: true,
      nowMs: 3000 + i,
    });
  }
  const unlocked = getCalibratedListeningBand(ab);
  assert.ok(unlocked !== null && unlocked >= 5.5 && unlocked <= 9.0, 'Band unlocks after 10 fresh attempts');

  const lowProf = selectAcousticProfile(5.2, 'auto');
  const midProf = selectAcousticProfile(6.2, 'auto');
  const highProf = selectAcousticProfile(7.6, 'auto');
  assert.ok(lowProf.playbackRate >= 0.96 && lowProf.playbackRate <= 1.05);
  assert.ok(highProf.playbackRate >= 0.96 && highProf.playbackRate <= 1.05);
  assert.ok(lowProf.gapScale > midProf.gapScale && midProf.gapScale > highProf.gapScale);

  const meta = recordLruInMeta({}, 'price:unit-1:15:50', 'abbott', 1234);
  assert.equal((meta.seenItems as Record<string, number>)['price:unit-1:15:50'], 1234);
  assert.equal((meta.seenSurnames as Record<string, number>)['abbott'], 1234);

  console.log(`PASS procedural sprints (all 12 units, Unit 7 maps=${unit7MapCount}), IRT gate & gap pacing`);
}

function testSemanticMetaMerge(): void {
  const prevSeen: Record<string, number> = {};
  const nextSeen: Record<string, number> = {};
  for (let i = 0; i < 45; i++) prevSeen[`old-${i}`] = 100 + i;
  for (let i = 0; i < 45; i++) nextSeen[`new-${i}`] = 500 + i;

  const prevSurnames: Record<string, number> = {};
  const nextSurnames: Record<string, number> = {};
  for (let i = 0; i < 150; i++) prevSurnames[`a-${i}`] = 100 + i;
  for (let i = 0; i < 150; i++) nextSurnames[`b-${i}`] = 500 + i;

  const merged = mergeUserMeta(
    {
      listeningTraps: {
        price_number: { attempts: 8, misses: 3 },
        spelling: { attempts: 5, misses: 1 },
      },
      readingTraps: {
        tfng_ng_confusion: { attempts: 5, misses: 2 },
      },
      seenItems: prevSeen,
      seenSurnames: prevSurnames,
      listeningAbility: { theta: 6.4, freshAttempts: 12, updatedAt: 2000 },
      bonusHits: ['u1-b1', 'u1-b2'],
    },
    JSON.parse(
      JSON.stringify({
        listeningTraps: {
          price_number: { attempts: 4, misses: 5 },
          map_direction: { attempts: 2, misses: 1 },
        },
        readingTraps: {
          tfng_ng_confusion: { attempts: 3, misses: 4 },
          qualifier_flip: { attempts: 2, misses: 1 },
        },
        seenItems: nextSeen,
        seenSurnames: nextSurnames,
        listeningAbility: { theta: 5.9, freshAttempts: 4, updatedAt: 1000 },
        bonusHits: ['u1-b2', 'u1-b3'],
        __proto__: { polluted: true },
      })
    )
  );

  // Math.max per counter (listeningTraps + readingTraps)
  assert.deepEqual(merged.listeningTraps.price_number, { attempts: 8, misses: 5 });
  assert.deepEqual(merged.readingTraps.tfng_ng_confusion, { attempts: 5, misses: 4 });
  assert.deepEqual(merged.readingTraps.qualifier_flip, { attempts: 2, misses: 1 });
  assert.deepEqual(merged.listeningTraps.spelling, { attempts: 5, misses: 1 });
  assert.deepEqual(merged.listeningTraps.map_direction, { attempts: 2, misses: 1 });
  // Bounded LRU caps
  assert.equal(Object.keys(merged.seenItems).length, SEEN_ITEMS_LIMIT);
  assert.ok('new-44' in merged.seenItems && !('old-0' in merged.seenItems));
  assert.equal(Object.keys(merged.seenSurnames).length, SEEN_SURNAMES_LIMIT);
  // LWW by updatedAt (2000 > 1000) + future-clock clamp by serverNowMs
  assert.equal(merged.listeningAbility.theta, 6.4);
  assert.equal(merged.listeningAbility.updatedAt, 2000);

  const clamped = mergeUserMeta(
    { listeningAbility: { theta: 6.2, freshAttempts: 11, updatedAt: 5000 } },
    { listeningAbility: { theta: 8.5, freshAttempts: 2, updatedAt: 999999999 } },
    6000
  );
  assert.equal(clamped.listeningAbility.updatedAt, 6000, 'Future clock updatedAt must be clamped to server now');

  // Set union for bonusHits
  assert.deepEqual(merged.bonusHits, ['u1-b1', 'u1-b2', 'u1-b3']);
  // No prototype pollution
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  console.log('PASS CRDT-lite metaMerge (Math.max traps, LRU cap, LWW + future-clock clamp, proto guard)');
}

function testReadingLabRules(): void {
  // Dual-factor WPM pace gate (minSecPerQ >= 8 & WPM <= 420, Deep Read < 65 WPM)
  const fast1 = computeReadingPace(178, 18, 3);
  assert.equal(fast1.isQuickRecall, true);
  assert.equal(fast1.paceTag, 'Quick Recall');
  const fast2 = computeReadingPace(400, 30, 3); // 800 WPM > 420
  assert.equal(fast2.isQuickRecall, true);
  const normal = computeReadingPace(178, 90, 3); // ~119 WPM
  assert.equal(normal.isQuickRecall, false);
  assert.equal(normal.paceTag, 'Exam Pace');
  const deep = computeReadingPace(178, 200, 3); // ~53 WPM
  assert.equal(deep.paceTag, 'Deep Study');

  // FKGL & guessing-corrected accuracy (TFNG k=3: 1/3 -> 0, 2/3 -> 0.5, 3/3 -> 1.0)
  const fk = computeFleschKincaid(READING_PACKS['unit-1'].paragraphs.join(' '));
  assert.ok(fk >= 8 && fk <= 20, `Expected academic FKGL in [8,20], got ${fk}`);
  assert.equal(guessingCorrectedAccuracy(1, 2, 3, 3), 0);
  assert.equal(guessingCorrectedAccuracy(2, 1, 3, 3), 0.5);
  assert.equal(guessingCorrectedAccuracy(3, 0, 3, 3), 1);

  // Verify focusLabel spoiler guard across Core
  for (const [uid, pack] of Object.entries(READING_PACKS)) {
    for (const q of pack.questions) {
      assert.ok(
        !/\(ng\)|missing\s+(info|detail|claim)|true\s+vs\s+false|\bflip\b/i.test(q.focusLabel || ''),
        `Spoiler focusLabel in ${uid} ${q.id}: ${q.focusLabel}`
      );
    }
  }

  // Guidebook MP3 sprites integrity & SHA-256 verification
  const gEntries = Object.entries(
    guideManifestRaw as unknown as Record<
      string,
      { audioUrl: string; spriteHash: string; clips: Record<string, [number, number]> }
    >
  );
  assert.equal(gEntries.length, 12, 'Guidebook audio manifest must cover all 12 units');
  for (const [uid, entry] of gEntries) {
    const filePath = path.join(ROOT, 'public', entry.audioUrl.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(filePath), `Missing guide MP3: ${filePath}`);
    const h8 = crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex').slice(0, 8);
    assert.equal(entry.spriteHash, h8, `Hash mismatch for ${uid} guide sprite`);
    const clips = Object.entries(entry.clips).sort((a, b) => a[1][0] - b[1][0]);
    assert.ok(clips.length >= 5, `${uid} must contain avoid/use + vocab clips`);
    for (let i = 0; i < clips.length; i++) {
      assert.ok(clips[i][1][1] > clips[i][1][0], `Invalid bounds ${uid} ${clips[i][0]}`);
      if (i > 0) assert.ok(clips[i][1][0] >= clips[i - 1][1][1], `Overlap in ${uid} guide sprite`);
    }
  }

  // TFNG/YNNG MUST stay official fixed order; MCQ shuffles deterministically
  const tfngQ = READING_PACKS['unit-1'].questions[0];
  assert.deepEqual(getOrderedReadingOptions(tfngQ, 'seed-1'), ['TRUE', 'FALSE', 'NOT GIVEN']);
  const mcqQ = READING_PACKS['unit-2'].questions[0];
  assert.deepEqual(getOrderedReadingOptions(mcqQ, 'seed-abc'), getOrderedReadingOptions(mcqQ, 'seed-abc'));
  assert.equal(getOrderedReadingOptions(mcqQ, 'seed-abc').length, 4);

  // Beta(1,3) readingTraps weakest selection
  let meta = recordReadingTrapInMeta({}, 'qualifier_flip', false);
  meta = recordReadingTrapInMeta(meta, 'qualifier_flip', false);
  meta = recordReadingTrapInMeta(meta, 'paraphrase_miss', true);
  meta = recordReadingTrapInMeta(meta, 'paraphrase_miss', false);
  const weakest = getWeakestReadingTrap(meta);
  assert.ok(weakest && weakest.trapType === 'qualifier_flip');
  assert.ok(Math.abs(weakest.smoothedRisk - (2 + 1) / (2 + 4)) < 1e-6);

  console.log(`PASS Reading Lab + Guidebook (FKGL U1=${fk}, 12 guide sprites verified, spoiler guard, Beta(1,3))`);
}

function testLexiconEngine(): void {
  // Deterministic lexicon-guided lemmatization (Tier-1 + Tier-2 + general suffixes)
  assert.equal(normalizeLemma('commuters', TEST_LEXICON), 'commuter');
  assert.equal(normalizeLemma('outweighs', TEST_LEXICON), 'outweigh');
  assert.equal(normalizeLemma('abolished', TEST_LEXICON), 'abolish');
  assert.equal(normalizeLemma('buses', TEST_LEXICON), 'bus');
  assert.equal(normalizeLemma('studies', TEST_LEXICON), 'study');
  assert.equal(normalizeLemma('grew', TEST_LEXICON), 'grow');
  assert.equal(normalizeLemma('quizzes', TEST_LEXICON), 'quiz');
  assert.equal(normalizeLemma('curricula', TEST_LEXICON), 'curriculum');

  // Formal AllowGloss policy
  const u1q1 = READING_PACKS['unit-1'].questions[0];
  const u1Spoiler = buildSpoilerSet(u1q1, TEST_LEXICON);
  assert.equal(allowGloss('congestion', 'review', u1Spoiler, TEST_LEXICON), 'full');
  assert.equal(allowGloss('congestion', 'guide', u1Spoiler, TEST_LEXICON), 'full');
  assert.equal(allowGloss('congestion', 'transcript', u1Spoiler, TEST_LEXICON), 'full');
  assert.equal(allowGloss('congestion', 'vocab_intro', u1Spoiler, TEST_LEXICON), 'full');
  assert.equal(allowGloss('congestion', 'exam_sim', u1Spoiler, TEST_LEXICON), 'locked');
  assert.equal(allowGloss('zzzznotaword', 'review', u1Spoiler, TEST_LEXICON), 'locked');

  const u3Gap = READING_PACKS['unit-3'].questions.find((q) => q.type === 'gap_fill')!;
  const u3Spoiler = buildSpoilerSet(u3Gap, TEST_LEXICON);
  const gapToken = (u3Gap.correctAnswer.match(/[A-Za-z]{3,}/) || [''])[0];
  assert.ok(gapToken.length >= 3);
  assert.equal(allowGloss(gapToken, 'practice', u3Spoiler, TEST_LEXICON), 'ipa_only');
  assert.equal(allowGloss('wetlands', 'practice', u3Spoiler, TEST_LEXICON), 'full');

  // Lookup Budget penalty eta(k)
  assert.equal(computeLookupEta(0), 1.0);
  assert.equal(computeLookupEta(1), 1.0);
  assert.equal(computeLookupEta(2), 1.0);
  assert.equal(computeLookupEta(3), 0.9);
  assert.equal(computeLookupEta(4), 0.8);
  assert.equal(computeLookupEta(5), 0.7);
  assert.equal(computeLookupEta(6), 0.65);
  assert.equal(computeLookupEta(10), 0.65);

  // Exam Integrity Law
  assert.equal(isExamValid({ examMode: true, totalLookups: 0, hintPeeks: 0, paceOk: true }), true);
  assert.equal(isExamValid({ examMode: false, totalLookups: 0, hintPeeks: 0, paceOk: true }), false);
  assert.equal(isExamValid({ examMode: true, totalLookups: 1, hintPeeks: 0, paceOk: true }), false);
  assert.equal(isExamValid({ examMode: true, totalLookups: 0, hintPeeks: 1, paceOk: true }), false);
  assert.equal(isExamValid({ examMode: true, totalLookups: 0, hintPeeks: 0, paceOk: false }), false);

  // Decoupled popover + caret clamp geometry (left edge "Boxes", right edge, flip above)
  const leftEdge = computePopoverGeometry({
    anchorLeft: 14,
    anchorRight: 58,
    anchorTop: 180,
    anchorBottom: 202,
    vpWidth: 360,
    vpHeight: 740,
    bubbleWidth: 268,
    bubbleHeight: 146,
  });
  assert.equal(leftEdge.boxLeft, 12);
  assert.ok(leftEdge.arrowLeft >= 22 && leftEdge.arrowLeft <= 36, `Caret should track left anchor: ${leftEdge.arrowLeft}`);
  assert.equal(leftEdge.placement, 'below');

  const rightEdge = computePopoverGeometry({
    anchorLeft: 300,
    anchorRight: 348,
    anchorTop: 220,
    anchorBottom: 242,
    vpWidth: 360,
    vpHeight: 740,
    bubbleWidth: 268,
    bubbleHeight: 146,
  });
  assert.equal(rightEdge.boxLeft + rightEdge.bubbleWidth, 348);
  assert.ok(rightEdge.arrowLeft >= 230 && rightEdge.arrowLeft <= 246, `Caret should track right anchor: ${rightEdge.arrowLeft}`);

  const bottomFlip = computePopoverGeometry({
    anchorLeft: 120,
    anchorRight: 180,
    anchorTop: 560,
    anchorBottom: 584,
    vpWidth: 360,
    vpHeight: 740,
    bubbleWidth: 268,
    bubbleHeight: 146,
    bottomSafe: 92,
  });
  assert.equal(bottomFlip.placement, 'above');
  assert.ok(bottomFlip.boxTop < 560);

  // 2-Tap (Normal <-> Slow) state machine, alpha_slow, Raised-Cosine, DAC wake lead-in
  assert.equal(computeAlphaSlow('stop'), 0.70);
  assert.equal(computeAlphaSlow('subtle'), 0.74);
  assert.equal(computeAlphaSlow('markedly'), 0.78);
  assert.equal(computeAlphaSlow('infrastructure'), 0.80);
  assert.equal(getSlowRateBucket('subtle'), '-28%');
  assert.equal(getSlowRateBucket('markedly'), '-24%');
  assert.equal(getSlowRateBucket('infrastructure'), '-20%');

  const t0 = resolveTapMode({ lastLemma: null, lastMode: 'normal', lastTapMs: 0 }, 'subtle', 1000);
  assert.equal(t0.play, true);
  assert.equal(t0.mode, 'normal');
  const debounced = resolveTapMode(t0.nextState, 'subtle', 1050);
  assert.equal(debounced.play, false, 'Must debounce double event within 120ms');
  const t1 = resolveTapMode(t0.nextState, 'subtle', 1800);
  assert.equal(t1.play, true);
  assert.equal(t1.mode, 'slow', 'Second tap within 6s switches to slow');
  const t2 = resolveTapMode(t1.nextState, 'subtle', 2900);
  assert.equal(t2.mode, 'normal', 'Third tap alternates back to normal');
  const diffWord = resolveTapMode(t1.nextState, 'transit', 2200);
  assert.equal(diffWord.mode, 'normal', 'Different word resets to normal');
  const expired = resolveTapMode(t0.nextState, 'subtle', 9000);
  assert.equal(expired.mode, 'normal', 'Tap after 6s window resets to normal');

  assert.ok(Math.abs(computeRaisedCosineGain(0, 100) - 0) < 1e-6);
  assert.ok(Math.abs(computeRaisedCosineGain(50, 100) - 0.5) < 1e-6);
  assert.ok(Math.abs(computeRaisedCosineGain(100, 100) - 1) < 1e-6);
  assert.equal(getDacWakeLeadInSec(3000, false), 0.11);
  assert.equal(getDacWakeLeadInSec(200, true), 0.11);
  assert.equal(getDacWakeLeadInSec(300, false), 0.02);

  console.log('PASS Lexicon Engine (lemma, AllowGloss, eta_lookup, 2-Tap slow, Raised-Cosine, DAC wake)');
}

function testWritingClinic(): void {
  const u1 = WRITING_PACKS['unit-1'];

  // Incomplete word-count guard
  const tooShort = gradeWritingDraft('Overall cars dropped.', u1, false);
  assert.equal(tooShort.readyToScore, false);
  assert.equal(tooShort.overallBand, null);

  // Anti-gibberish guard (50 words of random keyboard mash)
  const gib = gradeWritingDraft(
    Array(50).fill('qzxcvbnmlk').join(' ') + '. ' + Array(10).fill('sdfghjklp').join(' ') + '.',
    u1,
    false
  );
  assert.equal(gib.readyToScore, false);
  assert.equal(gib.overallBand, null);

  // Strong Band 7.5+ draft hits Task 1 numbers, connectors, lexis, zero weak hits
  const strong = gradeWritingDraft(u1.step3_write.band8Model, u1, false);
  assert.equal(strong.readyToScore, true);
  assert.ok(strong.overallBand !== null && strong.overallBand >= 7.0, `Expected >=7.0, got ${strong.overallBand}`);
  assert.equal(strong.missingKeywords.length, 0);
  assert.ok(strong.connectorsFound.includes('overall') && strong.connectorsFound.includes('whereas'));

  // Weak Band 5 draft triggers weakHits swaps & mechanic issue
  const weakDraft =
    'cars went down very much and buses are good things in cities today. i think people get nice big buses and make good trips every single day because cars are bad. the the bus share was 46 and cars were 36 in 2025 while before it was 58 in 2015';
  const weakRep = gradeWritingDraft(weakDraft, u1, false);
  assert.equal(weakRep.readyToScore, true);
  assert.ok(weakRep.weakHits.some((w) => w.word === 'very'));
  assert.ok(weakRep.weakHits.some((w) => w.word === 'good'));
  assert.ok(weakRep.mechanicIssues.length >= 2, 'Must flag duplicate word + lowercase i + missing capital/period');
  assert.ok(weakRep.segments.some((s) => s.kind === 'weak'));

  // writingTraps CRDT-lite Math.max merge
  const merged = mergeUserMeta(
    { writingTraps: { weak_lexis: { attempts: 6, misses: 2 }, overview_missing: { attempts: 3, misses: 1 } } },
    { writingTraps: { weak_lexis: { attempts: 4, misses: 4 }, data_omission: { attempts: 2, misses: 1 } } }
  );
  assert.deepEqual(merged.writingTraps.weak_lexis, { attempts: 6, misses: 4 });
  assert.deepEqual(merged.writingTraps.data_omission, { attempts: 2, misses: 1 });
  assert.deepEqual(merged.writingTraps.overview_missing, { attempts: 3, misses: 1 });

  // Beta(1,3) weakest Writing trap
  let wm = recordWritingTrapInMeta({}, 'data_omission', false);
  wm = recordWritingTrapInMeta(wm, 'data_omission', false);
  wm = recordWritingTrapInMeta(wm, 'low_cohesion', true);
  wm = recordWritingTrapInMeta(wm, 'low_cohesion', false);
  const weakWriting = getWeakestWritingTrap(wm);
  assert.ok(weakWriting && weakWriting.trapType === 'data_omission');

  console.log(`PASS Writing Clinic (anti-gibberish, strong=${strong.overallBand}, weak=${weakRep.overallBand}, writingTraps merge, Beta(1,3))`);
}

function testSpeakingArena(): void {
  // Silent mic rejection: 10s of near-zero noise MUST yield 0s active speech
  const silent = Array(100).fill(0.004);
  const silentRes = analyzeAcousticFrames(silent, 0.1, 8);
  assert.equal(silentRes.activeSpeechSec, 0);
  assert.equal(silentRes.estPaceLabel, 'Too short');
  assert.equal(silentRes.weakestTrap, 'too_short');

  // Realistic speech burst pattern with 1 long pause (1.8s)
  const speech: number[] = [];
  for (let i = 0; i < 120; i++) {
    if (i >= 40 && i < 58) speech.push(0.005); // 1.8s pause
    else if (i % 4 === 3) speech.push(0.01); // short inter-word gap
    else speech.push(0.08 + (i % 3) * 0.01);
  }
  const speechRes = analyzeAcousticFrames(speech, 0.1, 8);
  assert.ok(speechRes.activeSpeechSec >= 6.5);
  assert.equal(speechRes.longPauseCount, 1);
  assert.ok(speechRes.estPaceRate !== null && speechRes.estPaceRate >= 60 && speechRes.estPaceRate <= 210);
  assert.equal(speechRes.energyStability, 'Good');

  // Off-topic greeting guard (never penalizes empty iOS transcript!)
  assert.equal(isLikelyOffTopicGreeting('', ['bus', 'transit']), false);
  assert.equal(isLikelyOffTopicGreeting('Assalamualaikum hi guys how are you fine and you', ['bus', 'transit']), true);
  assert.equal(isLikelyOffTopicGreeting('Hi I usually take the bus to university every morning', ['bus', 'transit']), false);

  // speakingTraps CRDT-lite Math.max merge + Beta(1,3)
  const merged = mergeUserMeta(
    { speakingTraps: { excessive_pauses: { attempts: 5, misses: 2 }, too_short: { attempts: 3, misses: 1 } } },
    { speakingTraps: { excessive_pauses: { attempts: 4, misses: 4 }, low_volume: { attempts: 2, misses: 1 } } }
  );
  assert.deepEqual(merged.speakingTraps.excessive_pauses, { attempts: 5, misses: 4 });
  assert.deepEqual(merged.speakingTraps.low_volume, { attempts: 2, misses: 1 });
  let sm = recordSpeakingTrapInMeta({}, 'low_volume', false);
  sm = recordSpeakingTrapInMeta(sm, 'low_volume', false);
  const weakS = getWeakestSpeakingTrap(sm);
  assert.ok(weakS && weakS.trapType === 'low_volume');

  console.log(`PASS Speaking Arena (VAD silent rejection, longPause=${speechRes.longPauseCount}, clamped pace=${speechRes.estPaceRate}, speakingTraps merge)`);
}

function testZeroEmojis(): void {
  const files = [
    'src/lib/listeningGrader.ts',
    'src/lib/audioSpriteEngine.ts',
    'src/lib/proceduralListening.ts',
    'src/lib/readingAnalytics.ts',
    'src/lib/lexiconEngine.ts',
    'src/lib/lexiconLoader.ts',
    'src/lib/writingGrader.ts',
    'src/lib/speakingAcousticEngine.ts',
    'src/lib/examinerAudioPlayer.ts',
    'src/data/writingPacks.ts',
    'src/data/speakingPacks.ts',
    'src/data/checkpointPacks.ts',
    'src/lib/userPrefs.ts',
    'src/games/core/types.ts',
    'src/games/core/registry.ts',
    'src/games/core/presenceEngine.ts',
    'src/games/core/inviteClient.ts',
    'src/games/core/roomClient.ts',
    'src/games/core/deepLinkRouter.ts',
    'src/games/core/vsCard.ts',
    'src/games/core/seededRng.ts',
    'src/games/ui/GamesHub.tsx',
    'src/games/ui/ArenaTab.tsx',
    'src/games/ui/FriendsTab.tsx',
    'src/games/ui/PlayerProfileModal.tsx',
    'src/games/ui/GameIcons.tsx',
    'src/games/ui/PlayerAvatar.tsx',
    'src/games/ui/ReactiveVoiceIcons.tsx',
    'src/games/ui/VoiceGlassDock.tsx',
    'src/games/ui/InviteGlassModal.tsx',
    'src/games/ui/RoomLobbyView.tsx',
    'src/games/ui/GameStageShell.tsx',
    'src/games/voice/voiceTypes.ts',
    'src/games/voice/voiceMath.ts',
    'src/games/voice/voiceSignaling.ts',
    'src/games/voice/webrtcEngine.ts',
    'src/games/voice/VoiceSessionProvider.tsx',
    'src/games/cartridges/arch-ping/manifest.ts',
    'src/games/cartridges/arch-ping/index.tsx',
    'src/games/cartridges/vox-duel/types.ts',
    'src/games/cartridges/vox-duel/manifest.ts',
    'src/games/cartridges/vox-duel/topicDeck.ts',
    'src/games/cartridges/vox-duel/grammarAudit.ts',
    'src/games/cartridges/vox-duel/collocationAudit.ts',
    'src/games/cartridges/vox-duel/spellCheck.ts',
    'src/games/cartridges/vox-duel/speechScoring.ts',
    'src/games/cartridges/vox-duel/voiceCapture.ts',
    'src/games/cartridges/vox-duel/liveSyncBridge.ts',
    'src/games/cartridges/vox-duel/LiveWaveform120.tsx',
    'src/games/cartridges/vox-duel/AskerStageView.tsx',
    'src/games/cartridges/vox-duel/AnswererStageView.tsx',
    'src/games/cartridges/vox-duel/matchConfig.ts',
    'src/games/cartridges/vox-duel/RoundIntroView.tsx',
    'src/games/cartridges/vox-duel/RoundClashView.tsx',
    'src/games/cartridges/vox-duel/RoundVerdictView.tsx',
    'src/games/cartridges/vox-duel/lockstepFsm.ts',
    'src/games/cartridges/vox-duel/roleEngine.ts',
    'src/games/cartridges/vox-duel/MatchFinishView.tsx',
    'src/games/cartridges/vox-duel/answerAudit.ts',
    'src/games/cartridges/vox-duel/answerIntent.ts',
    'src/games/cartridges/vox-duel/auditContract.ts',
    'src/games/cartridges/vox-duel/WatcherStageView.tsx',
    'src/games/cartridges/vox-duel/index.tsx',
    'src/games/ui/RoomsTab.tsx',
    'src/games/ui/GhostDuelShell.tsx',
    'src/components/GameHudIcons.tsx',
    'src/components/VocabSrs.tsx',
    'src/components/ProfileHub.tsx',
    'src/components/BottomNav.tsx',
    'src/components/AppSplash.tsx',
    'src/components/SectionOpener.tsx',
    'src/components/LazyErrorBoundary.tsx',
    'tgcloud/endpoints/resetProfile.js',
    'src/components/Task1Visuals.tsx',
    'src/components/WritingClinicView.tsx',
    'src/components/SpeakingArenaView.tsx',
    'src/components/WordTapPopover.tsx',
    'src/data/lexicon_tier1.json',
    'src/data/lexicon_tier2.json',
    'src/components/InfiniteDrillPanel.tsx',
    'src/components/LessonFinishView.tsx',
    'src/components/BlindDictationPanel.tsx',
    'src/components/GuidebookSheet.tsx',
    'src/lib/guideAudioPlayer.ts',
    'src/data/guidebookContent.ts',
    'src/data/readingExamPassages.ts',
    'src/components/ReadingLabView.tsx',
    'src/components/ReadingSubModes.tsx',
    'src/components/BandRadar.tsx',
    'src/components/LearnHub.tsx',
    'src/components/TopHud.tsx',
    'src/components/StreakFlame3D.tsx',
    'src/components/Icons3D.tsx',
    'src/components/LessonModal.tsx',
    'src/App.tsx',
    'src/data/readingBonusPacks.ts',
    'tgcloud/lib/metaMerge.js',
    'tgcloud/lib/profileSync.js',
  ];
  const emojiRegex = /\p{Extended_Pictographic}/gu;
  let total = 0;
  for (const rel of files) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const matches = content.match(emojiRegex) || [];
    if (matches.length > 0) {
      throw new Error(`Emoji found in ${rel}: ${matches.join(' ')}`);
    }
    total += matches.length;
  }
  console.log(`PASS TOTAL_EMOJIS: ${total}`);
}

function testRevision16Integrity(): void {
  // 1) Pure SRS interval preview matches scheduleSrsCard exactly
  const baseCard = {
    id: 'test-srs',
    word: 'mitigate',
    ipa: '/ˈmɪt.ɪ.ɡeɪt/',
    bandLevel: 'Band 7.5',
    meaningEn: 'make less severe',
    meaningAr: 'يخفف',
    example: 'Trees mitigate urban heat.',
    collocations: ['mitigate risk'],
    intervalDays: 0,
    easeFactor: 2.5,
    reps: 0,
    dueAt: 0,
  };
  const p0 = previewSrsIntervals(baseCard);
  assert.equal(p0.again, scheduleSrsCard(baseCard, 'again').intervalDays);
  assert.equal(p0.good, scheduleSrsCard(baseCard, 'good').intervalDays);
  assert.equal(p0.easy, scheduleSrsCard(baseCard, 'easy').intervalDays);
  assert.equal(p0.good, 1);
  assert.equal(p0.easy, 3);
  const rep1 = scheduleSrsCard(baseCard, 'good');
  const p1 = previewSrsIntervals(rep1);
  assert.equal(p1.good, 3);
  assert.ok(p1.easy > p1.good, `Expected Easy (${p1.easy}d) > Good (${p1.good}d) on rep 1`);
  const againCard = scheduleSrsCard(rep1, 'again');
  assert.ok(againCard.dueAt <= Date.now(), 'Again rating must keep card due immediately');

  // 1b) BandRadar singular/plural & VAD pause threshold label polish (Rev 17.1)
  assert.equal(formatAlertCount(1), '1 alert');
  assert.equal(formatAlertCount(2), '2 alerts');
  assert.equal(normalizeMistakeTagLabel('Speaking Pauses > 2s'), 'Speaking Pauses > 1.5s');

  // 2) metaMerge merges mistakeTags with Math.max + blocks __proto__
  const merged = mergeUserMeta(
    { mistakeTags: { 'Distractor traps': 3, Spelling: 1 } },
    JSON.parse('{"mistakeTags":{"Distractor traps":2,"Spelling":5,"__proto__":99}}')
  ) as { mistakeTags: Record<string, number> };
  assert.equal(merged.mistakeTags['Distractor traps'], 3);
  assert.equal(merged.mistakeTags['Spelling'], 5);
  assert.equal(Object.prototype.hasOwnProperty.call(merged.mistakeTags, '__proto__'), false);

  // 3) Legacy PracticeHub & SpeakClub fully retired; VocabSrs uses neural guideAudioPlayer
  assert.equal(fs.existsSync(path.join(ROOT, 'src/components/SpeakClub.tsx')), false, 'Legacy SpeakClub.tsx must be retired');
  assert.equal(fs.existsSync(path.join(ROOT, 'src/components/PracticeHub.tsx')), false, 'Legacy PracticeHub.tsx must be retired');
  const stripComments = (src: string) =>
    src.replace(/\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');

  const vocabCode = stripComments(fs.readFileSync(path.join(ROOT, 'src/components/VocabSrs.tsx'), 'utf8'));
  assert.ok(!/\bspeakText\b/.test(vocabCode), 'VocabSrs must NOT call speakText');
  assert.ok(/guideAudioPlayer/.test(vocabCode), 'VocabSrs must use guideAudioPlayer for neural audio');

  // 4) ProfileHub zero fluff & meta.prefs LWW merge + future-clock clamp (Rev 18A)
  const profileCode = stripComments(fs.readFileSync(path.join(ROOT, 'src/components/ProfileHub.tsx'), 'utf8'));
  assert.ok(!/Quick Baseline Check|Study Help & Quick FAQ|TCF FR|DELE ES/i.test(profileCode), 'ProfileHub must have zero legacy fluff/Soon cards');

  const serverNow = 1_700_000_000_000;
  const prefsMerged = mergeUserMeta(
    { prefs: { audioSpeed: 1.0, glossLang: 'en_ar', hapticsEnabled: true, updatedAt: serverNow - 5000 } },
    { prefs: { audioSpeed: 0.85, glossLang: 'en', defaultPracticeMode: 'exam', hapticsEnabled: false, examDate: '2027-03-15', updatedAt: serverNow + 999_999 } },
    serverNow
  ) as { prefs: { audioSpeed: number; glossLang: string; defaultPracticeMode: string; hapticsEnabled: boolean; examDate: string; updatedAt: number } };
  assert.equal(prefsMerged.prefs.audioSpeed, 0.85);
  assert.equal(prefsMerged.prefs.glossLang, 'en');
  assert.equal(prefsMerged.prefs.defaultPracticeMode, 'exam');
  assert.equal(prefsMerged.prefs.hapticsEnabled, false);
  assert.equal(prefsMerged.prefs.examDate, '2027-03-15');
  assert.equal(prefsMerged.prefs.updatedAt, serverNow, 'Future prefs.updatedAt must be clamped to serverNow');

  const patchedMeta = patchUserPrefsInMeta({}, { glossLang: 'en', audioSpeed: 0.85 }, 12345);
  assert.equal(readUserPrefs(patchedMeta).glossLang, 'en');
  assert.equal(readUserPrefs(patchedMeta).audioSpeed, 0.85);

  // 4b) Band Calibration Gate (Rev 18A)
  const uncal = getBandCalibrationStatus({
    ...DEFAULT_USER_STATE,
    currentBand: 6.5,
    completedSkillsByUnit: { 'unit-1': { listening: 100, reading: 0, writing: 0, speaking: 0 } },
    meta: {},
  });
  assert.equal(uncal.calibrated, false, 'Under 10 fresh items must stay Calibrating');
  assert.equal(uncal.label, 'Calibrating');

  const cal = getBandCalibrationStatus({
    ...DEFAULT_USER_STATE,
    currentBand: 6.5,
    completedSkillsByUnit: { 'unit-1': { listening: 100, reading: 100, writing: 100, speaking: 100 } },
    meta: { listeningAbility: { theta: 6.5, freshAttempts: 12, updatedAt: 1000 } },
  });
  assert.equal(cal.calibrated, true);
  assert.equal(cal.label, '~6.5');

  // 4c) resetProfile endpoint confirmation guard
  const resetSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/endpoints/resetProfile.js'), 'utf8');
  assert.ok(/RESET_ALL_PROGRESS/.test(resetSrc) && /requireAuthUser/.test(resetSrc), 'resetProfile must enforce auth + confirmation token');

  // 5) CSS layer check for .tactile-25d
  const cssCode = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');
  assert.ok(/@layer components\s*\{[\s\S]*\.tactile-25d\s*\{/.test(cssCode), '.tactile-25d must live inside @layer components');

  // 6) ChunkLoadError detection helper (Revision 17 Telegram WebView guard)
  assert.equal(isChunkLoadError(new Error('Failed to fetch dynamically imported module: https://app/assets/x.js')), true);
  assert.equal(isChunkLoadError(new Error('Importing a module script failed.')), true);
  assert.equal(isChunkLoadError(Object.assign(new Error('Loading chunk 42 failed.'), { name: 'ChunkLoadError' })), true);
  assert.equal(isChunkLoadError(new Error('Random render error')), false);

  // 7) Revision 18B: 4-State Mastery, Continue-before-START, Words Status, AppSplash timing/session guard
  assert.equal(resolveSkillMasteryState(0), 'not_started');
  assert.equal(resolveSkillMasteryState(40), 'in_progress');
  assert.equal(resolveSkillMasteryState(67), 'passed');
  assert.equal(resolveSkillMasteryState(80), 'mastered');
  assert.equal(resolveSkillMasteryState(100), 'mastered');

  const prioContinue = pickPrimaryActionSkill({ listening: 100, reading: 72, writing: 40, speaking: 0 });
  assert.deepEqual(prioContinue, { skillId: 'writing', action: 'continue' });
  const prioStart = pickPrimaryActionSkill({ listening: 100, reading: 72, writing: 0, speaking: 0 });
  assert.deepEqual(prioStart, { skillId: 'writing', action: 'start' });
  const prioNone = pickPrimaryActionSkill({ listening: 100, reading: 72, writing: 85, speaking: 65 });
  assert.deepEqual(prioNone, { skillId: null, action: null });

  const nowMs = 1_700_000_000_000;
  assert.equal(classifyWordStatus(undefined, nowMs), 'new');
  assert.equal(classifyWordStatus({ ...baseCard, reps: 0, intervalDays: 0, dueAt: nowMs - 500 }, nowMs), 'due');
  assert.equal(classifyWordStatus({ ...baseCard, reps: 1, intervalDays: 2, dueAt: nowMs + 86_400_000 }, nowMs), 'learning');
  assert.equal(classifyWordStatus({ ...baseCard, reps: 3, intervalDays: 7, dueAt: nowMs + 86_400_000 }, nowMs), 'mastered');

  assert.equal(shouldShowAppSplash({ getItem: () => null }), true);
  assert.equal(shouldShowAppSplash({ getItem: () => '1' }), false);
  assert.equal(resolveSplashRemainingMs(100, true), 420);
  assert.equal(resolveSplashRemainingMs(600, true), 0);
  assert.equal(resolveSplashRemainingMs(850, false), 0);
  assert.equal(resolveSplashRemainingMs(200, false), 600);

  console.log('PASS Revision 16/17/18A/18B integrity (4-state Mastery, Continue priority, Words status, AppSplash guard, prefs LWW)');
}

function testRevision19BGamePlatform(): void {
  const now = 1_700_000_100_000;
  // Presence TTL updated in Rev 24 to 24s (general lists)
  assert.equal(PRESENCE_TTL_MS, 24_000);
  assert.equal(isUserOnline(now - 5_000, now), true);
  assert.equal(isUserOnline(now - 24_000, now), true);
  assert.equal(isUserOnline(now - 24_001, now), false);
  assert.equal(isUserOnline(0, now), false);

  // Token Bucket anti-spam: burst=3, refill=1/5s
  let bucket = createTokenBucket(now);
  const t1 = consumeInviteToken(bucket, now);
  const t2 = consumeInviteToken(t1.nextState, now);
  const t3 = consumeInviteToken(t2.nextState, now);
  const t4 = consumeInviteToken(t3.nextState, now);
  assert.equal(t1.allowed, true);
  assert.equal(t2.allowed, true);
  assert.equal(t3.allowed, true);
  assert.equal(t4.allowed, false);
  assert.ok(t4.retryAfterMs >= 4900 && t4.retryAfterMs <= 5000);
  const t5 = consumeInviteToken(t4.nextState, now + 5_000);
  assert.equal(t5.allowed, true, '1 token must refill after 5 seconds');

  // Idempotency key deterministic per (host, target, room)
  assert.equal(
    buildIdempotencyKey('101', '202', 'a7k9p2'),
    '101:202:A7K9P2'
  );

  // Expiry guard
  assert.equal(isInviteExpired({ status: 'pending', expiresAt: now + 1000 }, now), false);
  assert.equal(isInviteExpired({ status: 'pending', expiresAt: now - 1 }, now), true);
  assert.equal(isInviteExpired({ status: 'declined', expiresAt: now + 1000 }, now), true);

  console.log('PASS Revision 19B Game Platform (TTL=22s, Token Bucket, Idempotency, Expiry Guard)');
}

function testRevision20AIdentityAndVoice(): void {
  // Rank tier thresholds (Revision 26: Bronze < 300, Silver < 900, Gold < 2000, Platinum < 4000, Diamond >= 4000)
  assert.equal(computeRankTier(0), 'Bronze');
  assert.equal(computeRankTier(299), 'Bronze');
  assert.equal(computeRankTier(300), 'Silver');
  assert.equal(computeRankTier(899), 'Silver');
  assert.equal(computeRankTier(900), 'Gold');
  assert.equal(computeRankTier(1999), 'Gold');
  assert.equal(computeRankTier(2000), 'Platinum');
  assert.equal(computeRankTier(3999), 'Platinum');
  assert.equal(computeRankTier(4000), 'Diamond');
  assert.equal(computeRankTier(9000), 'Diamond');

  // Unified PlayerIdentityCard normalization fallback
  const card = normalizePlayerIdentity({
    telegramId: '777',
    displayName: '   ',
    photoUrl: 'https://t.me/i/userpic/320/test.jpg',
    arcadeXp: 950,
    tokens: 90,
  });
  assert.equal(card.userId, '777');
  assert.equal(card.displayName, 'Player');
  assert.equal(card.avatarUrl, 'https://t.me/i/userpic/320/test.jpg');
  assert.equal(card.rankTier, 'Gold');
  assert.equal(card.tokens, 90);

  // EWMA voice energy: E_t = 0.75 * E_{t-1} + 0.25 * RMS_t
  assert.ok(Math.abs(computeEwmaVoiceEnergy(0.2, 0.6) - 0.3) < 1e-9);
  assert.equal(computeEwmaVoiceEnergy(-5, 9), 0.25);

  // Hysteresis speaking detector
  assert.equal(isVoiceSpeaking(0.07, false), true);
  assert.equal(isVoiceSpeaking(0.05, false), false);
  assert.equal(isVoiceSpeaking(0.05, true), true);
  assert.equal(isVoiceSpeaking(0.03, true), false);

  // RFC 3550 jitter estimator + clamp
  assert.equal(updateRfc3550Jitter(0, 16), 1);
  assert.ok(updateRfc3550Jitter(499, 10000) <= 500);

  // Mobile Opus DTX bandwidth estimator
  const dtxLow = estimateOpusBandwidthKbps({ dtxEnabled: true, speakingRatio: 0.4 });
  const dtxOff = estimateOpusBandwidthKbps({ dtxEnabled: false, speakingRatio: 0.4 });
  assert.ok(dtxLow < dtxOff && dtxLow <= 12 && dtxOff === 24);

  // AudioArbiter ducking + IELTS listening auto-mute
  assert.equal(getDuckingGain(true), 0.25);
  assert.equal(getDuckingGain(false), 1.0);
  assert.equal(shouldAutoMuteForListening(true), true);
  assert.equal(shouldAutoMuteForListening(false), false);

  // Opus SDP tuning appends FEC, DTX, maxaveragebitrate=24000
  const sdp = 'v=0\r\na=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10;useinbandfec=0\r\n';
  const tuned = tuneOpusSdp(sdp, 24_000);
  assert.ok(tuned.includes('useinbandfec=1') && tuned.includes('usedtx=1') && tuned.includes('maxaveragebitrate=24000'));

  // Revision 20B — Perceptual dB loudness [-52 dBFS, -12 dBFS] -> [0, 1]
  assert.equal(normalizeDbLoudness(0), 0);
  assert.equal(normalizeDbLoudness(Math.pow(10, -52 / 20)), 0);
  assert.equal(normalizeDbLoudness(Math.pow(10, -60 / 20)), 0);
  assert.ok(Math.abs(normalizeDbLoudness(Math.pow(10, -32 / 20)) - 0.5) < 1e-6);
  assert.equal(normalizeDbLoudness(Math.pow(10, -12 / 20)), 1);
  assert.equal(normalizeDbLoudness(0.9), 1);

  // Asymmetric Attack/Release envelope (0.45 attack vs 0.14 release)
  const attacked = stepAttackRelease(0, 1, 0.45, 0.14);
  const released = stepAttackRelease(1, 0, 0.45, 0.14);
  assert.ok(Math.abs(attacked - 0.45) < 1e-9);
  assert.ok(Math.abs(released - 0.86) < 1e-9);
  assert.ok(attacked > 1 - released, 'Attack must snap faster than release');

  // 3-Arc Speaker Wave Simulator states (0 / 1 / 2 / 3)
  assert.equal(computeSpeakerArcStates(0.05, false).activeCount, 0);
  assert.equal(computeSpeakerArcStates(0.9, true).activeCount, 0);
  assert.equal(computeSpeakerArcStates(0.2, false).activeCount, 1);
  assert.equal(computeSpeakerArcStates(0.5, false).activeCount, 2);
  assert.equal(computeSpeakerArcStates(0.8, false).activeCount, 3);

  // Player range formatting (no "2-2 players" ever!)
  assert.equal(formatPlayerRange(2, 2), '1v1');
  assert.equal(formatPlayerRange(4, 4), '4 players');
  assert.equal(formatPlayerRange(1, 2), '1–2 players');
  assert.equal(formatPlayerRange(2, 4), '2–4 players');

  // Revision 20C — Native Telegram Mini App deep links (never raw website URLs!)
  const roomUrl = buildRoomInviteUrl('umd6yf');
  assert.equal(roomUrl, 'https://t.me/premium_academic_bot?startapp=room_UMD6YF');
  assert.ok(!roomUrl.includes('tgcloud.ai'), 'Shareable invite URL must NEVER be raw tgcloud.ai');
  const friendUrl = buildFriendInviteUrl('123456789');
  assert.equal(friendUrl, 'https://t.me/premium_academic_bot?startapp=friend_123456789');
  assert.equal(parseRoomStartParam('room_UMD6YF'), 'UMD6YF');
  assert.equal(parseRoomStartParam('friend_123456789'), null);
  assert.equal(parseFriendStartParam('friend_123456789'), '123456789');
  assert.equal(parseFriendStartParam('room_UMD6YF'), null);

  console.log('PASS Revision 20A/20B/20C Identity, Deep Links & Reactive Voice Math');
}

function testRevision21VoiceCardsAndSeparation(): void {
  // 1) Compact audio diagnostic badge visibility rules
  assert.equal(
    resolveVoiceDiagnosticBadge({
      connectionState: 'connected',
      signalingMode: 'tgcloud_relay',
      peerCount: 1,
      peerConnectedCount: 1,
      iceState: 'connected',
      signalOk: true,
      signalError: null,
      hasTurnConfigured: false,
    }).visible,
    false,
    'Badge must hide cleanly once audio is linked'
  );
  assert.equal(
    resolveVoiceDiagnosticBadge({
      connectionState: 'connecting',
      signalingMode: 'tgcloud_relay',
      peerCount: 1,
      peerConnectedCount: 0,
      iceState: 'checking',
      signalOk: true,
      signalError: null,
      hasTurnConfigured: false,
    }).label,
    'Linking audio...'
  );
  assert.equal(
    resolveVoiceDiagnosticBadge({
      connectionState: 'reconnecting',
      signalingMode: 'tgcloud_relay',
      peerCount: 1,
      peerConnectedCount: 0,
      iceState: 'failed',
      signalOk: true,
      signalError: null,
      hasTurnConfigured: false,
    }).label,
    'Relay needed'
  );
  assert.equal(
    resolveVoiceDiagnosticBadge({
      connectionState: 'connecting',
      signalingMode: 'tgcloud_relay',
      peerCount: 1,
      peerConnectedCount: 0,
      iceState: 'new',
      signalOk: false,
      signalError: 'Signal endpoint unreachable',
      hasTurnConfigured: false,
    }).label,
    'Signal offline'
  );

  // 2) Dynamic VS Room & Friend Request SVG cards escape XML strictly
  const vsSvg = buildVsRoomCardSvg({
    roomCode: 'L9PD7F',
    gameTitle: 'Vocab <Sprint>',
    hostName: 'Raouf & Friend',
    opponentName: '',
    rewardTokens: 30,
  });
  assert.ok(vsSvg.includes('L9PD7F') && vsSvg.includes('Open Seat'));
  assert.ok(vsSvg.includes('Vocab &lt;Sprint&gt;') && vsSvg.includes('Raouf &amp; Friend'));
  assert.ok(!vsSvg.includes('<Sprint>'), 'SVG must escape raw angle brackets');

  const frSvg = buildFriendRequestCardSvg({
    fromName: 'Sara "IELTS"',
    username: 'sara_dev',
    rankTier: 'Gold',
    tokens: 120,
  });
  assert.ok(frSvg.includes('FRIEND REQUEST') && frSvg.includes('@sara_dev'));
  assert.ok(frSvg.includes('Sara &quot;IELTS&quot;'));

  const previewUri = buildRoomPreviewSvgDataUri({
    roomCode: 'AB12CD',
    gameTitle: 'Vocab Sprint',
    hostName: 'Raouf',
  });
  assert.ok(previewUri.startsWith('data:image/svg+xml;charset=utf-8,'));

  // 3) Strict separation: room join must NOT silently call upsertFriendship
  const ghSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/lib/gameHandlers.js'), 'utf8');
  assert.ok(!ghSrc.includes("upsertFriendship(roomRow.hostUserId"), 'Room join must NOT auto-add friends');
  assert.ok(!ghSrc.includes("upsertFriendship(a.userId, b.userId"), 'Match end must NOT auto-add friends');

  console.log('PASS Revision 21 Voice Diagnostics, TURN Config, Dynamic VS SVG Cards & Strict Separation');
}

function testRevision22LobbyAndNotifications(): void {
  const ghSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/lib/gameHandlers.js'), 'utf8');
  assert.ok(ghSrc.includes('export async function handleSetRoomReady'), 'Missing handleSetRoomReady');
  assert.ok(ghSrc.includes('export async function handleStartGameRoom'), 'Missing handleStartGameRoom');
  assert.ok(ghSrc.includes("Only the room host can start the match."), 'Host-only start guard required');
  assert.ok(ghSrc.includes("Wait for your opponent to tap Ready first."), 'Guest ready gate required');
  assert.ok(!ghSrc.includes('🏁') && !ghSrc.includes('⚡'), 'Zero emojis in gameHandlers DM notifications');

  const invSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/lib/gameInviteQueue.js'), 'utf8');
  assert.ok(invSrc.includes('getRuntimeEnv(ctx)'), 'gameInviteQueue must forward runtime env');
  assert.ok(invSrc.includes('deliveryStatus'), 'sendGameInvite must report deliveryStatus');
  assert.ok(invSrc.includes('incomingFriendRequests'), 'pollGameInvites must return pending friend requests');
  assert.ok(invSrc.includes('hostAvatarUrl'), 'Bot DM card params must include hostAvatarUrl');

  const frSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/lib/friendRequests.js'), 'utf8');
  assert.ok(frSrc.includes('getRuntimeEnv(ctx)'), 'friendRequests must forward runtime env');
  assert.ok(frSrc.includes('dmSent'), 'sendFriendRequest must return dmSent');

  const iqSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/handlers/inline_query.js'), 'utf8');
  const scSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/lib/shareCards.js'), 'utf8');
  assert.ok(
    iqSrc.includes('buildRoomInlineCard') &&
      scSrc.includes('hostAvatarUrl') &&
      scSrc.includes('opponentAvatarUrl'),
    'inline_query/shareCards must pass avatar URLs'
  );

  const lobbySrc = fs.readFileSync(path.join(ROOT, 'src/games/ui/RoomLobbyView.tsx'), 'utf8');
  assert.ok(lobbySrc.includes('items-start'), 'VS grid must use items-start so avatars align horizontally');
  assert.ok(lobbySrc.includes('I Am Ready') && lobbySrc.includes('Start Match'), 'Must differentiate Guest Ready vs Host Start');

  assert.ok(fs.existsSync(path.join(ROOT, 'tgcloud/endpoints/setRoomReady.js')), 'Missing setRoomReady endpoint');
  assert.ok(fs.existsSync(path.join(ROOT, 'tgcloud/endpoints/startGameRoom.js')), 'Missing startGameRoom endpoint');

  console.log('PASS Revision 22 Host/Guest Lobby, Unified Notifications, Env Forwarding & Avatar Cards');
}

function testRevision225EdgeCardsAndPreparedShare(): void {
  // 1) Pure-JS HMAC-SHA256 matches Node crypto.createHmac('sha256') bit-for-bit (short & >64-byte secrets)
  const shortSecret = 'super-secret-card-key-1234567890';
  const longSecret = 'a'.repeat(80) + '-long-hmac-secret-key';
  for (const secret of [shortSecret, longSecret]) {
    const payload = '/card.jpg?exp=1800000000&hostName=Raouf&roomCode=L9PD7F&type=room';
    const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    assert.equal(hmacSha256Base64Url(payload, secret), expected, 'Pure-JS HMAC must match node:crypto');
  }

  // 2) Signed external card URLs fail closed without URL or secret, preserve >80-char Telegram avatars, and strip SSRF URLs
  assert.equal(
    buildExternalCardImageUrl('room', { roomCode: 'L9PD7F' }, { CARD_RENDER_BASE_URL: 'https://cards.example.workers.dev' }),
    null,
    'Must fail closed when CARD_RENDER_SECRET is missing'
  );
  const longTgAvatar =
    'https://t.me/i/userpic/320/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789.jpg';
  assert.ok(longTgAvatar.length > 95);
  assert.equal(isAllowedTelegramAvatarUrl(longTgAvatar), true);
  assert.equal(isAllowedTelegramAvatarUrl('https://evil.example/avatar.jpg'), false);

  const signedUrl = buildExternalCardImageUrl(
    'room',
    {
      roomCode: 'L9PD7F',
      hostName: 'Raouf',
      hostAvatarUrl: longTgAvatar,
      opponentAvatarUrl: 'https://169.254.169.254/latest/meta-data/',
    },
    {
      CARD_RENDER_BASE_URL: 'https://cards.example.workers.dev/',
      CARD_RENDER_SECRET: shortSecret,
    },
    { format: 'jpg', nowSec: 1_750_000_000 }
  );
  assert.ok(signedUrl && signedUrl.startsWith('https://cards.example.workers.dev/card.jpg?'));
  const parsed = new URL(signedUrl!);
  assert.equal(parsed.searchParams.get('hostAvatarUrl'), longTgAvatar, 'Must preserve full Telegram avatar URL');
  assert.equal(parsed.searchParams.get('opponentAvatarUrl'), null, 'Must strip non-Telegram SSRF avatar URL');
  const canonical = buildCanonicalCardSignPayload(parsed.pathname, Array.from(parsed.searchParams.entries()));
  const expectedSig = crypto.createHmac('sha256', shortSecret).update(canonical).digest('base64url');
  assert.equal(parsed.searchParams.get('sig'), expectedSig, 'Signed URL sig must verify against canonical payload');

  // 3) Bot API 8.0 savePreparedInlineMessage + Telegram.WebApp.shareMessage wiring
  assert.ok(fs.existsSync(path.join(ROOT, 'tgcloud/endpoints/prepareShareCard.js')), 'Missing prepareShareCard endpoint');
  assert.ok(fs.existsSync(path.join(ROOT, 'tgcloud/lib/shareCards.js')), 'Missing shareCards module');
  assert.ok(fs.existsSync(path.join(ROOT, 'tgcloud/lib/cardConfig.js')), 'Missing cardConfig module');
  assert.ok(fs.existsSync(path.join(ROOT, 'tgcloud/tasks/setCardRenderer.js')), 'Missing setCardRenderer admin task');
  const shareCardsSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/lib/shareCards.js'), 'utf8');
  assert.ok(shareCardsSrc.includes('api.savePreparedInlineMessage'), 'Must call Bot API savePreparedInlineMessage');

  const tgServSrc = fs.readFileSync(path.join(ROOT, 'src/services/tgServerless.ts'), 'utf8');
  assert.ok(tgServSrc.includes('shareMessage?:'), 'TelegramWebApp type must declare shareMessage');
  const roomClientSrc = fs.readFileSync(path.join(ROOT, 'src/games/core/roomClient.ts'), 'utf8');
  assert.ok(
    roomClientSrc.includes('prepareAndShareTelegramRoomInvite') &&
      roomClientSrc.includes('prepareAndShareTelegramFriendLink'),
    'roomClient must export Bot API 8.0 prepared share helpers'
  );

  // 4) Cloudflare Worker card-renderer artifacts present
  assert.ok(fs.existsSync(path.join(ROOT, 'workers/card-renderer/wrangler.jsonc')), 'Missing Worker wrangler.jsonc');
  assert.ok(fs.existsSync(path.join(ROOT, 'workers/card-renderer/src/index.ts')), 'Missing Worker entrypoint');
  assert.ok(fs.existsSync(path.join(ROOT, 'workers/card-renderer/src/security.ts')), 'Missing Worker HMAC/SSRF security module');

  // 5) Zero user-facing legacy BandQuest brand strings across app & bot files
  const brandAuditFiles = [
    'index.html',
    'metadata.json',
    'src/games/core/roomClient.ts',
    'src/games/ui/GameStageShell.tsx',
    'src/games/ui/FriendsTab.tsx',
    'tgcloud/lib/botUx.js',
    'tgcloud/lib/inviteCards.js',
    'tgcloud/lib/shareCards.js',
    'tgcloud/lib/friendRequests.js',
    'tgcloud/handlers/inline_query.js',
    'tgcloud/handlers/message.js',
    'tgcloud/handlers/callback_query.js',
    'tgcloud/tasks/daily.js',
  ];
  for (const rel of brandAuditFiles) {
    const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    // Ignore internal localStorage compatibility keys (bandquest_*)
    const scrubbed = raw.replace(/bandquest_[a-z0-9_]+/g, '');
    assert.ok(!/bandquest/i.test(scrubbed), `Legacy BandQuest brand string found in ${rel}`);
  }

  console.log('PASS Revision 22.5 Edge Card Renderer (HMAC + SSRF), Prepared Inline Share & Premium Academic Branding');
}

function testRevision226ShareIsolationAndV8SafeCards(): void {
  // 1) inviteCards.js must NEVER use URL or URLSearchParams (absent in tgcloud V8 isolate)
  const icSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/lib/inviteCards.js'), 'utf8');
  assert.ok(!/\bnew\s+URL\s*\(/.test(icSrc), 'inviteCards.js must not call new URL()');
  assert.ok(!/\bnew\s+URLSearchParams\s*\(/.test(icSrc), 'inviteCards.js must not call new URLSearchParams()');

  // 2) Strict Room vs Friend button separation & zero IELTS Arena in share cards
  const scSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/lib/shareCards.js'), 'utf8');
  assert.ok(scSrc.includes('Join Room · ${code}'), 'Room card must use Join Room CTA');
  assert.ok(scSrc.includes('View Profile & Add Friend'), 'Friend card must use View Profile & Add Friend CTA');
  assert.ok(!/text:\s*['"]Open Bot['"]/.test(scSrc), 'Share cards must not include redundant Open Bot button');
  assert.ok(!scSrc.includes('IELTS Arena'), 'Share cards must use multilingual Premium Academic branding');

  const iqSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/handlers/inline_query.js'), 'utf8');
  assert.ok(!iqSrc.includes('IELTS Arena'), 'inline_query must not restrict Premium Academic to IELTS Arena');

  const workerSvgSrc = fs.readFileSync(path.join(ROOT, 'workers/card-renderer/src/cardSvg.ts'), 'utf8');
  assert.ok(!workerSvgSrc.includes('IELTS Arena'), 'Worker cardSvg must not hardcode IELTS Arena');

  // 3) Frontend stays inside Mini App when Telegram.WebApp.shareMessage is available
  const rcSrc = fs.readFileSync(path.join(ROOT, 'src/games/core/roomClient.ts'), 'utf8');
  assert.ok(rcSrc.includes("typeof tg?.shareMessage === 'function'"), 'Must check shareMessage function directly');
  assert.ok(rcSrc.includes('telegram_prepared_failed'), 'Must not fall back to switchInlineQuery when shareMessage exists');

  const ghUiSrc = fs.readFileSync(path.join(ROOT, 'src/games/ui/GamesHub.tsx'), 'utf8');
  assert.ok(ghUiSrc.includes('prepareAndShareTelegramRoomInvite'), 'GamesHub must use prepareAndShareTelegramRoomInvite');

  console.log('PASS Revision 22.6 V8-safe URL signing, Stay-in-App shareMessage, Room/Friend CTA Separation & Multilingual Cards');
}

function testRevision23APublicProfileAndDeepLinkQueue(): void {
  // 1) Multi-source Telegram start_param extraction
  assert.equal(
    extractRawStartParam({ initDataUnsafeStartParam: 'friend_8299630774' }),
    'friend_8299630774'
  );
  assert.equal(
    extractRawStartParam({ initDataRaw: 'query_id=1&start_param=room_PY6PKL&auth_date=1' }),
    'room_PY6PKL'
  );
  assert.equal(
    extractRawStartParam({ search: '?tgWebAppStartParam=friend_5551234' }),
    'friend_5551234'
  );
  assert.equal(
    extractRawStartParam({
      hash: '#tgWebAppData=user%3D1%26start_param%3Dfriend_999111&tgWebAppVersion=8.0',
    }),
    'friend_999111'
  );

  // 2) Deterministic Deep-Link Consumption Gate: AuthReady && SplashDone && TargetMounted && !Consumed
  const intent = parsePendingDeepLink('friend_8299630774');
  assert.ok(intent && intent.kind === 'friend' && intent.value === '8299630774');
  const consumed = new Set<string>();
  assert.equal(
    canConsumeDeepLink({ intent, authReady: false, splashDone: true, targetMounted: true, consumedKeys: consumed }),
    false
  );
  assert.equal(
    canConsumeDeepLink({ intent, authReady: true, splashDone: false, targetMounted: true, consumedKeys: consumed }),
    false
  );
  assert.equal(
    canConsumeDeepLink({ intent, authReady: true, splashDone: true, targetMounted: false, consumedKeys: consumed }),
    false
  );
  assert.equal(
    canConsumeDeepLink({ intent, authReady: true, splashDone: true, targetMounted: true, consumedKeys: consumed }),
    true
  );
  consumed.add(intent!.key);
  assert.equal(
    canConsumeDeepLink({ intent, authReady: true, splashDone: true, targetMounted: true, consumedKeys: consumed }),
    false,
    'Consumed deep link must never re-fire'
  );

  // 3) 6-state Friend FSM + 24h Decline Cooldown + Lazy Materialization eligibility
  const now = 1_750_000_000_000;
  assert.equal(
    resolveFriendRelationshipState({ viewerId: 10, targetId: 10, nowMs: now }).relationship,
    'self'
  );
  assert.equal(
    resolveFriendRelationshipState({ viewerId: 10, targetId: 20, isFriend: true, nowMs: now }).relationship,
    'friends'
  );
  const penIn = resolveFriendRelationshipState({
    viewerId: 10,
    targetId: 20,
    incomingRow: { requestId: 'fr_1', status: 'pending', createdAt: now },
    nowMs: now,
  });
  assert.equal(penIn.relationship, 'pending_in');
  assert.equal(penIn.canMaterializeFromCard, false);

  const penOut = resolveFriendRelationshipState({
    viewerId: 10,
    targetId: 20,
    outgoingRow: { requestId: 'fr_2', status: 'pending', createdAt: now },
    nowMs: now,
  });
  assert.equal(penOut.relationship, 'pending_out');
  assert.equal(penOut.canMaterializeFromCard, false);

  const cooled = resolveFriendRelationshipState({
    viewerId: 10,
    targetId: 20,
    incomingRow: {
      requestId: 'fr_3',
      status: 'declined',
      respondedAt: now - (DECLINE_COOLDOWN_MS - 60_000),
    },
    nowMs: now,
  });
  assert.equal(cooled.relationship, 'declined_cooldown');
  assert.equal(cooled.canMaterializeFromCard, false, 'Must block auto-materialization during 24h cooldown');

  const expiredCooldown = resolveFriendRelationshipState({
    viewerId: 10,
    targetId: 20,
    incomingRow: {
      requestId: 'fr_3',
      status: 'declined',
      respondedAt: now - (DECLINE_COOLDOWN_MS + 60_000),
    },
    nowMs: now,
  });
  assert.equal(expiredCooldown.relationship, 'none');
  assert.equal(expiredCooldown.canMaterializeFromCard, true, 'Must allow materialization after 24h cooldown');

  // 4) Strict Public Projection Only (zero leakage of private learning/account fields)
  const projected = projectPublicPlayerProfile(
    {
      telegramId: 20,
      firstName: 'A7',
      lastName: '',
      username: 'Raoufa7',
      photoUrl: 'https://t.me/i/userpic/320/test.jpg',
      currentBand: 7.5,
      timezone: 'Africa/Algiers',
      reminderHour: 20,
      metaJson: '{"secret":1}',
      createdAt: 1_740_000_000_000,
    },
    { userId: 20, rankTier: 'Gold', tokens: 120, arcadeXp: 510, wins: 8, losses: 2, bestWinStreak: 4 },
    { isOnline: true, inRoomCode: null }
  ) as Record<string, unknown>;
  assert.equal(projected.displayName, 'A7');
  assert.equal(projected.rankTier, 'Gold');
  assert.equal('currentBand' in projected, false, 'Public profile must NEVER expose IELTS band');
  assert.equal('timezone' in projected, false, 'Public profile must NEVER expose timezone');
  assert.equal('metaJson' in projected, false, 'Public profile must NEVER expose metaJson');

  // 5) New endpoints & UI components present + idempotency guard
  assert.ok(fs.existsSync(path.join(ROOT, 'tgcloud/endpoints/inspectFriendProfile.js')));
  assert.ok(fs.existsSync(path.join(ROOT, 'tgcloud/endpoints/cancelFriendRequest.js')));
  assert.ok(fs.existsSync(path.join(ROOT, 'tgcloud/endpoints/removeFriend.js')));
  assert.ok(fs.existsSync(path.join(ROOT, 'src/games/ui/PlayerProfileModal.tsx')));
  const frSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/lib/friendRequests.js'), 'utf8');
  assert.ok(
    frSrc.includes('handleInspectFriendProfile') &&
      frSrc.includes('onConflictDoNothing') &&
      frSrc.includes('handleCancelFriendRequest') &&
      frSrc.includes('handleRemoveFriend'),
    'friendRequests.js must implement idempotent inspectFriendProfile, cancel & remove'
  );

  // 6) Zero dynamic import() anywhere in tgcloud/ (unsupported in tgcloud V8 isolate)
  const walkTgcloud = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walkTgcloud(full));
      else if (entry.name.endsWith('.js')) out.push(full);
    }
    return out;
  };
  for (const jsFile of walkTgcloud(path.join(ROOT, 'tgcloud'))) {
    const src = fs.readFileSync(jsFile, 'utf8');
    assert.ok(!/\bimport\s*\(/.test(src), `Unsupported dynamic import() in ${jsFile}`);
  }

  console.log('PASS Revision 23A Deterministic Deep-Link Queue, 6-State Friend FSM, 24h Cooldown & Public Projection');
}

function testRevision23BRoomLifecycleAndHybridSearch(): void {
  const now = 1_750_000_000_000;

  // 1) Idle waiting room 15-minute TTL
  assert.equal(IDLE_ROOM_TTL_MS, 15 * 60 * 1000);
  assert.equal(
    isRoomIdleExpired({ status: 'waiting', createdAt: now - 10 * 60_000, expiresAt: now + 3_600_000 }, now),
    false
  );
  assert.equal(
    isRoomIdleExpired({ status: 'waiting', createdAt: now - 16 * 60_000, expiresAt: now + 3_600_000 }, now),
    true,
    'Waiting room idle > 15m must expire'
  );
  assert.equal(
    isRoomIdleExpired({ status: 'active', createdAt: now - 20 * 60_000, expiresAt: now + 3_600_000 }, now),
    false,
    'Active room within 24h TTL must not idle-expire'
  );

  // 2) Turn-Based Fairness: never settle Victory before BOTH distinct participants submit
  const oneSubmitted = evaluateMatchOutcome(
    [
      { userId: '1', status: 'submitted', score: 250, timeMs: 18000 },
      { userId: '2', status: 'joined', score: 0, timeMs: 0 },
    ],
    '1'
  );
  assert.equal(oneSubmitted.settled, false);
  assert.equal(oneSubmitted.winnerUserId, null);
  assert.equal(oneSubmitted.viewerOutcome, 'waiting');

  const bothSubmitted = evaluateMatchOutcome(
    [
      { userId: '1', status: 'submitted', score: 250, timeMs: 18000 },
      { userId: '2', status: 'submitted', score: 250, timeMs: 14000 },
    ],
    '2'
  );
  assert.equal(bothSubmitted.settled, true);
  assert.equal(bothSubmitted.winnerUserId, '2', 'Faster timeMs breaks score tie');
  assert.equal(bothSubmitted.viewerOutcome, 'win');

  // 3) Hybrid Friend Search Ranking Equation + Rate Limit Constant
  assert.equal(FRIEND_SEARCH_RATE_LIMIT_PER_MIN, 20);
  assert.equal(FRIEND_SEARCH_MAX_RESULTS, 8);
  assert.equal(normalizeSearchQuery('  @@RaoufA7 '), 'raoufa7');
  assert.equal(isValidTelegramUsername('raoufa7'), true);
  assert.equal(isValidTelegramUsername('ab'), false);
  assert.equal(isValidTelegramUsername('bad-handle!'), false);
  assert.equal(levenshteinDistance('raouf', 'raoufa7'), 2);

  const sExact = scoreFriendSearchCandidate({
    username: 'raoufa7',
    query: 'raoufa7',
    lastSeenAt: now - 1000,
    nowMs: now,
  });
  const sPrefix = scoreFriendSearchCandidate({
    username: 'raoufa7_pro',
    query: 'raoufa7',
    lastSeenAt: now - 1000,
    nowMs: now,
  });
  const sFuzzy = scoreFriendSearchCandidate({
    username: 'xraoufa8',
    query: 'raoufa7',
    lastSeenAt: now - 1000,
    nowMs: now,
  });
  assert.ok(sExact > sPrefix && sPrefix > sFuzzy, `Expected exact (${sExact}) > prefix (${sPrefix}) > fuzzy (${sFuzzy})`);

  const ranked = rankFriendSearchResults(
    [
      { username: 'xraoufa8', displayName: 'Fuzzy', lastSeenAt: now },
      { username: 'raoufa7_pro', displayName: 'Prefix', lastSeenAt: now },
      { username: 'raoufa7', displayName: 'Exact', lastSeenAt: now },
      { username: 'unrelated_user', displayName: 'Other', lastSeenAt: now },
    ],
    '@raoufa7',
    now
  );
  assert.equal(ranked.length, 3);
  assert.equal(ranked[0].username, 'raoufa7');
  assert.equal(ranked[1].username, 'raoufa7_pro');

  // 4) Backend Host Close, Presence Clear, Join Idempotency, Zero Open Bot DM, Search Endpoint
  const ghSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/lib/gameHandlers.js'), 'utf8');
  assert.ok(ghSrc.includes('clearPresenceForRoom'), 'Must clear user_presence.in_room_code on close/finish/expire');
  assert.ok(ghSrc.includes('expirePendingInvitesForRoom'), 'Must expire pending game_invites on close/expire');
  assert.ok(ghSrc.includes("status: 'closed'"), 'Host close must set room status to closed');
  assert.ok(ghSrc.includes('notif:join:'), 'Join DM must be guarded by idempotency key');
  assert.ok(!/text:\s*['"]Open Bot['"]/.test(ghSrc), 'Direct Bot DM must not include redundant Open Bot button');

  assert.ok(fs.existsSync(path.join(ROOT, 'tgcloud/endpoints/searchGameFriends.js')));
  const frSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/lib/friendRequests.js'), 'utf8');
  assert.ok(
    frSrc.includes('handleSearchGameFriends') &&
      frSrc.includes('rl:fsearch:') &&
      frSrc.includes('external_telegram_user'),
    'friendRequests.js must implement rate-limited hybrid search'
  );

  // 5) Frontend real avatar in InviteGlassModal + Turn-Based Fairness + Host Close termination
  const igmSrc = fs.readFileSync(path.join(ROOT, 'src/games/ui/InviteGlassModal.tsx'), 'utf8');
  assert.ok(!igmSrc.includes('buildRoomPreviewSvgDataUri'), 'InviteGlassModal must use native React VS card with real PlayerAvatar');
  const shellSrc = fs.readFileSync(path.join(ROOT, 'src/games/ui/GameStageShell.tsx'), 'utf8');
  assert.ok(shellSrc.includes('Host closed the room.') && shellSrc.includes('Round Submitted'), 'GameStageShell must enforce host close exit & turn-based fairness');

  console.log('PASS Revision 23B Room Lifecycle FSM, Host Close, Idle 15m TTL, Turn-Based Fairness & Hybrid Search');
}

function testRevision24PresenceFsmAndLobbyPolish(): void {
  const now = 1_750_000_000_000;

  // 1) 4-State Presence FSM (online | in_room | away | offline)
  assert.equal(PRESENCE_TTL_ROOM_MS, 10_000);
  assert.equal(PRESENCE_TTL_AWAY_MS, 25_000);
  assert.equal(PRESENCE_TTL_DEFAULT_MS, 24_000);

  assert.equal(
    resolvePresenceStatus({ rawState: 'online', lastSeenAt: now - 3_000, inRoomCode: null, serverNowMs: now }),
    'online'
  );
  assert.equal(
    resolvePresenceStatus({ rawState: 'online', lastSeenAt: now - 5_000, inRoomCode: 'TEJ9AH', serverNowMs: now }),
    'in_room'
  );
  assert.equal(
    resolvePresenceStatus({ rawState: 'online', lastSeenAt: now - 11_000, inRoomCode: 'TEJ9AH', serverNowMs: now }),
    'offline',
    'In-room TTL is strictly 10s'
  );
  assert.equal(
    resolvePresenceStatus({ rawState: 'away', lastSeenAt: now - 15_000, inRoomCode: 'TEJ9AH', serverNowMs: now }),
    'away',
    'Away keeps 25s grace window'
  );
  assert.equal(
    resolvePresenceStatus({ rawState: 'away', lastSeenAt: now - 26_000, inRoomCode: null, serverNowMs: now }),
    'offline'
  );
  assert.equal(
    resolvePresenceStatus({ rawState: 'offline', lastSeenAt: now, inRoomCode: 'TEJ9AH', serverNowMs: now }),
    'offline',
    'Explicit beacon leave forces immediate offline'
  );

  // 2) Auto-Unready Guard (guest Ready -> away/offline > 8s reverts to Not Ready)
  assert.equal(AUTO_UNREADY_GRACE_MS, 8_000);
  assert.equal(
    shouldAutoUnreadyGuest({ role: 'host', participantStatus: 'ready', presenceState: 'offline', lastSeenAt: now - 60_000, serverNowMs: now }),
    false
  );
  assert.equal(
    shouldAutoUnreadyGuest({ role: 'guest', participantStatus: 'ready', presenceState: 'away', lastSeenAt: now - 5_000, serverNowMs: now }),
    false
  );
  assert.equal(
    shouldAutoUnreadyGuest({ role: 'guest', participantStatus: 'ready', presenceState: 'away', lastSeenAt: now - 9_000, serverNowMs: now }),
    true
  );
  assert.equal(
    shouldAutoUnreadyGuest({ role: 'guest', participantStatus: 'ready', presenceState: 'offline', lastSeenAt: now - 1_000, serverNowMs: now }),
    true
  );

  // 3) Host Abandon Guard (> 45s offline in waiting lobby)
  assert.equal(HOST_DISCONNECTED_MS, 45_000);
  assert.equal(
    isHostDisconnected({ roomStatus: 'waiting', presenceState: 'offline', lastSeenAt: now - 10_000, serverNowMs: now }),
    false
  );
  assert.equal(
    isHostDisconnected({ roomStatus: 'waiting', presenceState: 'offline', lastSeenAt: now - 46_000, serverNowMs: now }),
    true
  );
  assert.equal(
    isHostDisconnected({ roomStatus: 'active', presenceState: 'offline', lastSeenAt: now - 60_000, serverNowMs: now }),
    false
  );

  // 4) Backend leave endpoint + schema column + active-room invite suppression
  assert.ok(fs.existsSync(path.join(ROOT, 'tgcloud/endpoints/presenceLeave.js')));
  const schemaSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/schema.js'), 'utf8');
  assert.ok(schemaSrc.includes("presenceState: text('presence_state')"), 'userPresence must persist presence_state');

  const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
  assert.ok(appSrc.includes('inv.roomCode.toUpperCase() !== activeCode'), 'App must suppress InviteGlassModal for activeRoomCode');

  const shellSrc = fs.readFileSync(path.join(ROOT, 'src/games/ui/GameStageShell.tsx'), 'utf8');
  assert.ok(!shellSrc.includes('buildRoomPreviewSvgDataUri'), 'Invite to Room sheet must use real PlayerAvatars, not SVG initials');
  assert.ok(shellSrc.includes('currCount >= maxPlayers'), 'Invite to Room sheet must auto-close once opponent joins');

  const lobbySrc = fs.readFileSync(path.join(ROOT, 'src/games/ui/RoomLobbyView.tsx'), 'utf8');
  assert.ok(lobbySrc.includes("'Listening'") && lobbySrc.includes('hostDisconnected'), 'RoomLobbyView must display Listening & hostDisconnected guard');

  console.log('PASS Revision 24 4-State Presence FSM, Auto-Unready (8s), Host Guard (45s), Invite Suppression & Lobby Polish');
}

function testRevision25AVoxDuel(): void {
  // 1) Registry & lazy manifest + ZERO Cloudflare speech-audit worker
  const manifest = getGameManifest('vox-duel');
  assert.ok(manifest && manifest.status === 'live' && typeof manifest.loader === 'function', 'VoxDuel must be live in GAME_REGISTRY with lazy loader');
  assert.equal(manifest.title, 'VoxDuel');
  assert.equal(fs.existsSync(path.join(ROOT, 'workers/speech-audit')), false, 'workers/speech-audit must be deleted (100% local engine)');

  // 2) Topic deck & deterministic seeded draw
  assert.ok(VOX_TOPIC_DECK.length >= 40, `Expected >=40 topics, got ${VOX_TOPIC_DECK.length}`);
  const d1 = drawSeededTopicDeck(4242);
  const d2 = drawSeededTopicDeck(4242);
  assert.deepEqual(d1.slice(0, 5).map((t) => t.id), d2.slice(0, 5).map((t) => t.id), 'Seeded topic draw must be deterministic');
  assert.notEqual(pickRoundTopic(4242, 0).id, pickRoundTopic(4242, 1).id, 'Sequential rounds must not repeat topic');
  assert.equal(pickFirstAskerUserId(777, ['99', '12']), pickFirstAskerUserId(777, ['12', '99']), 'Coin flip must ignore participant order');

  // 3) Stage 1 Question Gate
  const validGate = evaluateQuestionGate('How often do you visit your local barber shop?');
  assert.equal(validGate.passed, true);
  assert.equal(evaluateQuestionGate('barber haircut now?').passed, false, 'Too few words must fail');
  assert.equal(evaluateQuestionGate('I like visiting the barber shop every Friday afternoon.').passed, false, 'Statement must fail Question Gate');
  assert.equal(evaluateQuestionGate('what what what what what what?').passed, false, 'Repeated spam must fail');
  assert.ok(shannonEntropy('aaaaaaaaaa') < 0.1 && shannonEntropy('How often do you visit?') > 3);

  // 4) Strict Grammar Parser — EXACT regression test from live iPhone screenshots!
  const badQ = 'What time is it you sleep last night?';
  const badGate = evaluateQuestionGate(badQ);
  const badWrite = evaluateWritingAudit(badQ, badGate);
  assert.ok(badWrite.score <= 65, `Expected bad question WRITE <=65%, got ${badWrite.score}%`);
  assert.ok(badWrite.grammarIssues.some((i) => i.code === 'aux_overlap'), 'Must catch aux_overlap "is it you sleep"');
  assert.ok(badWrite.grammarIssues.some((i) => i.code === 'tense_mismatch'), 'Must catch tense_mismatch with "last night"');
  assert.ok(badWrite.suggestedFix && /did you go to sleep last night/i.test(badWrite.suggestedFix), 'Must suggest corrected past-tense question');

  const sleepTopic = getTopicById('night-sleep')!;
  const goodQ = 'What time did you go to sleep last night?';
  const goodGate = evaluateQuestionGate(goodQ);
  const goodWrite = evaluateWritingAudit(goodQ, goodGate);
  const goodTopic = scoreTopicRelevance(goodQ, sleepTopic);
  assert.ok(goodWrite.score >= 90, `Expected good question WRITE >=90%, got ${goodWrite.score}%`);
  assert.ok(goodTopic.score >= 90, `Expected good question TOPIC >=90%, got ${goodTopic.score}%`);

  // 5) Shallow 1-word topic vs off-topic
  const shallowTopic = scoreTopicRelevance('Do you sleep?', sleepTopic);
  assert.ok(shallowTopic.score < goodTopic.score && shallowTopic.score <= 78, `Shallow question (${shallowTopic.score}) must score below rich question (${goodTopic.score})`);
  const barber = getTopicById('barber-shop')!;
  assert.equal(scoreTopicRelevance('When did you buy that spaceship rocket yesterday?', barber).onTopic, false);

  // 6) 3-Tier Alignment + WordDiffs + Live Karaoke Highlight
  assert.equal(phoneticKey('phone'), phoneticKey('fone'));
  const liveDiff = alignSpokenWords(badQ, 'What time do you sleep last night');
  assert.ok(liveDiff.wordDiffs.some((d) => /is it/i.test(d.wrote) && /do/i.test(d.said || '')), 'Must surface Wrote "is it" -> Said "do" diff');
  const karaokeHits = computeKaraokeHitIndices(goodQ, 'What time did');
  assert.ok(karaokeHits.has(0) && karaokeHits.has(1) && karaokeHits.has(2) && !karaokeHits.has(5));

  // 7) Guaranteed numeric PACE (WPM) even with low iOS mic RMS when STT captured words!
  assert.equal(computeGaussianPaceScore(128, 128, 42), 100);
  const quietPhoneAudit = computeAskerAudit({
    questionText: badQ,
    topic: sleepTopic,
    spokenTranscript: 'What time do you sleep last night',
    acousticMetrics: {
      durationSec: 7.8,
      activeSpeechSec: 0,
      voicedSec: 0.2,
      longPauseCount: 0,
      pauseRatio: 0.1,
      avgRmsDbfs: -54,
      peakRms: 0.006,
      estimatedSyllables: 6,
      pitchF0Samples: [140, 148, 155, 168],
    },
    writeRemainingSec: 12,
  });
  assert.ok(quietPhoneAudit.acoustic.wpm > 0, `PACE WPM must NEVER be 0/-- when words were spoken (got ${quietPhoneAudit.acoustic.wpm})`);
  assert.ok(!/hold closer to your mic/i.test(quietPhoneAudit.tip), 'Must NEVER show misleading mic tip when STT captured speech');
  assert.ok(quietPhoneAudit.feedbackItems.some((f) => f.kind === 'grammar'), 'Feedback must prioritize grammar error');

  // 8) Revision 25A.2 Fuzzy Spellcheck + Missing "of" + Topic Recovery + STT Dedup
  const coffeeTopic = getTopicById('coffee-shop')!;
  const coffeePriorityWords = [
    ...coffeeTopic.conceptGraph.core,
    ...coffeeTopic.conceptGraph.actions,
    ...coffeeTopic.conceptGraph.objects,
  ];
  const coffeeTypoQ = 'What taype cofe do you like in the morninge?';
  const coffeeSpell = spellCheckText(coffeeTypoQ, coffeePriorityWords);
  assert.ok(
    coffeeSpell.spellingFixes.length >= 3 &&
      coffeeSpell.spellingFixes.some((f) => f.wrote === 'taype' && f.fix === 'type') &&
      coffeeSpell.spellingFixes.some((f) => f.wrote === 'cofe' && f.fix === 'coffee') &&
      coffeeSpell.spellingFixes.some((f) => f.wrote === 'morninge' && f.fix === 'morning'),
    `Expected 3 spelling fixes (taype->type, cofe->coffee, morninge->morning), got ${JSON.stringify(coffeeSpell.spellingFixes)}`
  );

  const coffeeTypoGate = evaluateQuestionGate(coffeeTypoQ);
  const coffeeTypoWrite = evaluateWritingAudit(coffeeTypoQ, coffeeTypoGate, coffeePriorityWords);
  const coffeeTypoTopic = scoreTopicRelevance(
    coffeeTypoQ,
    coffeeTopic,
    coffeeTypoWrite.correctedTokens,
    coffeeTypoWrite.spellingFixes
  );
  assert.ok(
    coffeeTypoWrite.grammarIssues.some((i) => i.code === 'missing_preposition'),
    'Must flag missing_preposition ("Add \\"of\\"") on "What taype cofe..."'
  );
  assert.ok(coffeeTypoWrite.score <= 65, `Expected coffee typo WRITE <=65%, got ${coffeeTypoWrite.score}%`);
  assert.ok(coffeeTypoTopic.score >= 70, `Expected coffee typo TOPIC >=70%, got ${coffeeTypoTopic.score}%`);

  const coffeeCleanQ = 'What type of coffee do you like in the morning?';
  const coffeeCleanWrite = evaluateWritingAudit(coffeeCleanQ, evaluateQuestionGate(coffeeCleanQ), coffeePriorityWords);
  const coffeeCleanTopic = scoreTopicRelevance(
    coffeeCleanQ,
    coffeeTopic,
    coffeeCleanWrite.correctedTokens,
    coffeeCleanWrite.spellingFixes
  );
  assert.ok(coffeeCleanWrite.score >= 92, `Expected clean coffee WRITE >=92%, got ${coffeeCleanWrite.score}%`);
  assert.ok(coffeeCleanTopic.score >= 85, `Expected clean coffee TOPIC >=85%, got ${coffeeCleanTopic.score}%`);

  assert.equal(
    dedupeSpeechTranscript('What what the type of coffee coffee do you like in the morning'),
    'What the type of coffee do you like in the morning'
  );

  // 9) Revision 25A.2 Hard-Delete Room Purge + Strict Solo Separation
  const purgeSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/lib/gameRoomPurge.js'), 'utf8');
  assert.ok(
    purgeSrc.includes('export async function purgeRoomAtomic') &&
      purgeSrc.includes('voiceSignals') &&
      purgeSrc.includes('gameInvites') &&
      purgeSrc.includes('gameParticipants') &&
      purgeSrc.includes('gameRooms') &&
      purgeSrc.includes('inRoomCode: null'),
    'gameRoomPurge.js must hard-delete all room tables and clear userPresence.inRoomCode'
  );
  assert.ok(fs.existsSync(path.join(ROOT, 'tgcloud/endpoints/leaveGameRoom.js')));

  // Revision 28 replaced SoloStageShell with zero-WebRTC GhostDuelShell
  const ghostSrc = fs.readFileSync(path.join(ROOT, 'src/games/ui/GhostDuelShell.tsx'), 'utf8');
  const ghostCode = ghostSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.ok(!ghostCode.includes('createGameRoom'), 'GhostDuelShell must NEVER create a backend room');
  assert.ok(!ghostCode.includes('VoiceGlassDock'), 'GhostDuelShell must NEVER mount VoiceGlassDock');

  // 10) Revision 25A.3 Deep Linguistic Audit v3 (POS Verb-Slot + Collocations + Cross-Modal Repair + Honest Pace + Pure Light Liquid Glass)
  const tmTopic = getTopicById('time-management')!;
  const tmBadQ = 'How do you manager your time after morning?';
  const tmBadAudit = computeAskerAudit({
    questionText: tmBadQ,
    topic: tmTopic,
    spokenTranscript: 'How do you manage your time after morning',
    acousticMetrics: {
      durationSec: 5.7,
      activeSpeechSec: 5.7,
      voicedSec: 4.1,
      longPauseCount: 0,
      pauseRatio: 0.12,
      avgRmsDbfs: -28,
      peakRms: 0.18,
      estimatedSyllables: 11,
      pitchF0Samples: [132, 145, 152, 160],
    },
    writeRemainingSec: 16,
  });
  assert.ok(
    tmBadAudit.writing.grammarIssues.some((i) => i.code === 'pos_verb_slot'),
    'Must detect pos_verb_slot ("manager -> manage") after "do you"'
  );
  assert.ok(
    tmBadAudit.writing.collocationFixes.some((c) => /after morning/i.test(c.wrong)),
    'Must detect collocation error "after morning"'
  );
  assert.ok(tmBadAudit.writing.score <= 70, `Expected bad time-mgmt WRITE <=70%, got ${tmBadAudit.writing.score}%`);
  assert.ok(tmBadAudit.overallScore < 90, `Expected honest overall score (<90), got ${tmBadAudit.overallScore}`);
  assert.ok(
    tmBadAudit.writing.suggestedUpgrade &&
      /manage your time in the morning/i.test(tmBadAudit.writing.suggestedUpgrade),
    `Expected suggestedUpgrade to fix both errors, got ${tmBadAudit.writing.suggestedUpgrade}`
  );
  assert.ok(
    tmBadAudit.crossModalRepairs.some((r) => r.wrote === 'manager' && r.spoke === 'manage'),
    'Must detect cross-modal repair (wrote "manager" / spoke "manage")'
  );
  assert.ok(
    !tmBadAudit.feedbackItems.some((f) => /clean grammar/i.test(f.detail)),
    'Must NEVER claim "Clean grammar" when errors exist'
  );

  const tmCleanQ = 'How do you manage your time in the morning?';
  const tmCleanAudit = computeAskerAudit({
    questionText: tmCleanQ,
    topic: tmTopic,
    spokenTranscript: 'How do you manage your time in the morning',
    acousticMetrics: {
      durationSec: 4.0,
      activeSpeechSec: 4.0,
      voicedSec: 3.3,
      longPauseCount: 0,
      pauseRatio: 0.08,
      avgRmsDbfs: -24,
      peakRms: 0.22,
      estimatedSyllables: 11,
      pitchF0Samples: [130, 148, 155, 165],
    },
    writeRemainingSec: 20,
  });
  assert.ok(tmCleanAudit.writing.score >= 95, `Expected clean time-mgmt WRITE >=95%, got ${tmCleanAudit.writing.score}%`);
  assert.ok(tmCleanAudit.topic.score >= 85, `Expected clean time-mgmt TOPIC >=85%, got ${tmCleanAudit.topic.score}%`);

  assert.equal(classifyPaceBand(84).paceLabel, 'Slow');
  assert.equal(classifyPaceBand(98).paceLabel, 'Steady');
  assert.equal(classifyPaceBand(125).paceLabel, 'Natural & Confident');
  assert.equal(classifyPaceBand(175).paceLabel, 'Fast');

  const dockSrc = fs.readFileSync(path.join(ROOT, 'src/games/ui/VoiceGlassDock.tsx'), 'utf8');
  assert.ok(!dockSrc.includes('bg-[#0F172A]'), 'VoiceGlassDock must have zero dark-mode solid black circle buttons');
  assert.ok(dockSrc.includes('rgba(255, 255, 255, 0.78)'), 'VoiceGlassDock must use light frosted Liquid Glass shell');

  const shellSoloSrc = fs.readFileSync(path.join(ROOT, 'src/games/ui/GameStageShell.tsx'), 'utf8');
  assert.ok(shellSoloSrc.includes('!isSoloPractice &&') && shellSoloSrc.includes('isSoloPractice ?'), 'GameStageShell must hide VoiceGlassDock and room code in Solo Training');

  // 11) WebRTC DataChannel & mic clone intact
  const rtcSrc = fs.readFileSync(path.join(ROOT, 'src/games/voice/webrtcEngine.ts'), 'utf8');
  assert.ok(rtcSrc.includes('vox-sync') && rtcSrc.includes('cloneLocalMicTrack'), 'WebRtcVoiceEngine must stay intact');

  console.log(`PASS Revision 25A.3 VoxDuel Engine v3 (tmBadWrite=${tmBadAudit.writing.score}%, tmBadScore=${tmBadAudit.overallScore}, tmCleanWrite=${tmCleanAudit.writing.score}%, tmCleanTopic=${tmCleanAudit.topic.score}%, upgrade="${tmBadAudit.writing.suggestedUpgrade}")`);
}

function testRevision25BAnswererAndContract(): void {
  const coffeeTopic = getTopicById('coffee-shop')!;
  const sleepTopic = getTopicById('night-sleep')!;
  const tmTopic = getTopicById('time-management')!;

  // 1) Question <-> Answer semantic match & anti-echo guard
  const goodMatch = evaluateQuestionAnswerMatch(
    'Why do you drink coffee in the morning?',
    'Because it helps me wake up and focus at work.'
  );
  assert.ok(goodMatch.score >= 80, `Expected good Q-A match >=80, got ${goodMatch.score}`);

  const badMatch = evaluateQuestionAnswerMatch(
    'When do you go to sleep?',
    'Coffee is very delicious every day.'
  );
  assert.ok(badMatch.score < 55, `Expected mismatched Q-A <55, got ${badMatch.score}`);

  const echoMatch = evaluateQuestionAnswerMatch(
    'How do you manage your time?',
    'How do you manage your time?'
  );
  assert.ok(echoMatch.score <= 30, `Expected anti-echo Q-A <=30, got ${echoMatch.score}`);

  const sampleAcoustics = {
    durationSec: 4.5,
    activeSpeechSec: 4.2,
    voicedSec: 3.4,
    longPauseCount: 0,
    pauseRatio: 0.08,
    avgRmsDbfs: -25,
    peakRms: 0.2,
    estimatedSyllables: 12,
    pitchF0Samples: [130, 145, 158, 165],
  };

  // 2) Unified TurnAuditContract — Asker task constraint check
  const pastPass = auditTurn({
    contractVersion: '1.0',
    lang: 'en',
    role: 'asker',
    topic: sleepTopic,
    taskSpec: { kind: 'tense_past', label: 'Past Simple' },
    writtenText: 'What time did you go to sleep last night?',
    spokenText: 'What time did you go to sleep last night',
    acoustics: sampleAcoustics,
    writeRemainingSec: 18,
    writeTotalSec: 45,
  });
  assert.equal(pastPass.contractVersion, '1.0');
  assert.equal(pastPass.engine, 'local-v3');
  assert.equal(pastPass.role, 'asker');
  assert.equal(pastPass.taskPassed, true, 'Past Simple question must pass tense_past constraint');

  const pastFail = auditTurn({
    contractVersion: '1.0',
    lang: 'en',
    role: 'asker',
    topic: sleepTopic,
    taskSpec: { kind: 'tense_past', label: 'Past Simple' },
    writtenText: 'What time do you sleep every day?',
    spokenText: 'What time do you sleep every day',
    acoustics: sampleAcoustics,
    writeRemainingSec: 18,
    writeTotalSec: 45,
  });
  assert.equal(pastFail.taskPassed, false, 'Present habit question must fail tense_past constraint');

  // 3) Unified TurnAuditContract — Answerer clean & flawed audits
  const ansClean = auditTurn({
    contractVersion: '1.0',
    lang: 'en',
    role: 'answerer',
    topic: coffeeTopic,
    questionContext: 'Why do you drink coffee in the morning?',
    writtenText: 'Because it helps me wake up and focus at work.',
    spokenText: 'Because it helps me wake up and focus at work',
    acoustics: sampleAcoustics,
    writeRemainingSec: 20,
    writeTotalSec: 45,
  });
  assert.equal(ansClean.contractVersion, '1.0');
  assert.equal(ansClean.engine, 'local-v3');
  assert.equal(ansClean.role, 'answerer');
  assert.ok((ansClean.qaMatchScore ?? 0) >= 80, `Expected clean answer Q-Match >=80, got ${ansClean.qaMatchScore}`);
  assert.ok(ansClean.writeScore >= 90, `Expected clean answer Write >=90, got ${ansClean.writeScore}`);

  const ansFlawed = auditTurn({
    contractVersion: '1.0',
    lang: 'en',
    role: 'answerer',
    topic: tmTopic,
    questionContext: 'How do you manage your time?',
    writtenText: 'I usually manager my time after morning.',
    spokenText: 'I usually manage my time after morning',
    acoustics: sampleAcoustics,
    writeRemainingSec: 12,
    writeTotalSec: 45,
  });
  assert.ok(
    ansFlawed.fixes.some((f) => f.category === 'grammar' || f.category === 'collocation'),
    `Expected flawed answer to surface grammar/collocation fix, got ${JSON.stringify(ansFlawed.fixes)}`
  );
  assert.ok(ansFlawed.writeScore <= 80, `Expected flawed answer Honesty Cap WRITE <=80, got ${ansFlawed.writeScore}`);

  // 4) Live Sync + 2-Round Role Swap wiring checks
  const bridgeSrc = fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/liveSyncBridge.ts'), 'utf8');
  assert.ok(bridgeSrc.includes('vox_answer_verdict'), 'liveSyncBridge must relay vox_answer_verdict');

  const idxSrc = fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/index.tsx'), 'utf8');
  assert.ok(
    (idxSrc.includes('auditTurn(') || idxSrc.includes('auditTurnAsync(')) &&
      idxSrc.includes('ROLE_SWAP') &&
      idxSrc.includes('MATCH_SUMMARY'),
    'VoxDuel index.tsx must route through auditTurn()/auditTurnAsync() and implement ROLE_SWAP + MATCH_SUMMARY'
  );
  assert.ok(
    !idxSrc.includes('firstAskerId === sdk.currentUser.telegramId\n    ? otherId\n    : firstAskerId'),
    'Round 2 secondAskerId must swap properly when opponent asks first'
  );

  // 5) Revision 25B.1 Regression Tests from live iPhone screenshots
  // 5a) WER Insertions + extra "the" ("What the time do you sleep?" vs spoken "What's the time do you sleep morning yesterday")
  const werExtraAudit = computeAskerAudit({
    questionText: 'What the time do you sleep?',
    topic: sleepTopic,
    spokenTranscript: "What's the time do you sleep morning yesterday",
    acousticMetrics: {
      durationSec: 5.5,
      activeSpeechSec: 5.5,
      voicedSec: 4.1,
      longPauseCount: 0,
      pauseRatio: 0.1,
      avgRmsDbfs: -25,
      peakRms: 0.2,
      estimatedSyllables: 12,
      pitchF0Samples: [130, 145, 155, 165],
    },
    writeRemainingSec: 20,
  });
  assert.ok(werExtraAudit.voiceMatchPct <= 60, `Expected WER match <=60% with extra words, got ${werExtraAudit.voiceMatchPct}%`);
  assert.ok(
    (werExtraAudit.extraSpokenWords || []).includes('morning') &&
      (werExtraAudit.extraSpokenWords || []).includes('yesterday'),
    `Expected extraSpokenWords to flag morning & yesterday, got ${JSON.stringify(werExtraAudit.extraSpokenWords)}`
  );
  assert.ok(
    werExtraAudit.writing.grammarIssues.some((i) => i.code === 'extra_article'),
    'Must flag extra_article on "What the time do you sleep?"'
  );
  assert.ok(werExtraAudit.writing.score <= 88, `Expected WRITE <=88% on "What the time", got ${werExtraAudit.writing.score}%`);
  assert.equal(werExtraAudit.writing.suggestedUpgrade, 'What time do you sleep?');
  assert.ok(
    werExtraAudit.feedbackItems.some((f) => /extra words/i.test(f.title)),
    `Expected Extra Words Spoken feedback card, got ${JSON.stringify(werExtraAudit.feedbackItems)}`
  );

  // Clean control: "What is the time right now?" must NOT trigger extra_article
  const cleanWhatIs = evaluateWritingAudit('What is the time right now?', evaluateQuestionGate('What is the time right now?'));
  assert.ok(!cleanWhatIs.grammarIssues.some((i) => i.code === 'extra_article'), '"What is the time right now?" must NOT trigger extra_article');

  // 5b) "Do you want some cokis?" on Grocery Market -> cookies (not cakes), higher topic, zero duplicate spelling card
  const groceryTopic = getTopicById('grocery-market')!;
  const cookiesAudit = computeAskerAudit({
    questionText: 'Do you want some cokis?',
    topic: groceryTopic,
    spokenTranscript: 'Do you want some cookies',
    acousticMetrics: sampleAcoustics,
    writeRemainingSec: 25,
  });
  assert.ok(
    cookiesAudit.writing.spellingFixes.some((f) => f.wrote === 'cokis' && f.fix === 'cookies'),
    `Expected cokis -> cookies, got ${JSON.stringify(cookiesAudit.writing.spellingFixes)}`
  );
  assert.ok(
    cookiesAudit.topic.score >= 30 &&
      (cookiesAudit.topic.contextHits.includes('cookie') || cookiesAudit.topic.contextHits.includes('cooky')),
    `Expected Grocery Market to recognize cookies (>=30% vs old 11%), got ${cookiesAudit.topic.score}% / ${JSON.stringify(cookiesAudit.topic.contextHits)}`
  );
  const fullGroceryTopic = scoreTopicRelevance('Do you buy fresh cookies at the grocery market?', groceryTopic);
  assert.ok(fullGroceryTopic.score >= 85, `Expected full grocery question >=85%, got ${fullGroceryTopic.score}%`);
  assert.ok(
    !cookiesAudit.feedbackItems.some((f) => f.title === 'Grammar Fix' && /^Spelling:/i.test(f.detail)),
    `Must NOT duplicate spelling fix inside Grammar Fix card: ${JSON.stringify(cookiesAudit.feedbackItems)}`
  );

  // 5c) Revision 25B.2: Spell-first pipeline order ("Howe do you work in the examan?")
  const examsTopic = getTopicById('exam-stress')!;
  const howeAudit = computeAskerAudit({
    questionText: 'Howe do you work in the examan?',
    topic: examsTopic,
    spokenTranscript: 'How do you work in the examine',
    acousticMetrics: sampleAcoustics,
    writeRemainingSec: 20,
  });
  assert.equal(howeAudit.gate.passed, true, 'Spell-repaired "Howe" -> "How" MUST pass Question Gate');
  assert.ok(
    !howeAudit.feedbackItems.some((f) => /fix question format/i.test(f.title)),
    `Must NOT emit false Fix Question Format after spelling repair: ${JSON.stringify(howeAudit.feedbackItems)}`
  );
  assert.ok(howeAudit.overallScore >= 24 && howeAudit.overallScore > 15, `Expected score without 0.25x gate penalty (old=15), got ${howeAudit.overallScore}`);
  const howeWithContext = computeAskerAudit({
    questionText: 'Howe do you study for the examan?',
    topic: examsTopic,
    spokenTranscript: 'How do you study for the exams',
    acousticMetrics: sampleAcoustics,
    writeRemainingSec: 20,
  });
  assert.equal(howeWithContext.gate.passed, true);
  assert.ok(howeWithContext.overallScore >= 65, `Expected spell-repaired on-topic Howe question >=65, got ${howeWithContext.overallScore}`);

  // 5d) Revision 25B.2: "hood" stays valid (never corrupted to "hold") + "Do like to park..." catches missing_subject
  const hoodAudit = evaluateWritingAudit('Do like to park in city hood?', evaluateQuestionGate('Do like to park in city hood?'));
  assert.ok(
    !hoodAudit.spellingFixes.some((f) => f.wrote === 'hood'),
    `Valid English word "hood" must NOT be corrupted to "hold": ${JSON.stringify(hoodAudit.spellingFixes)}`
  );
  assert.ok(
    hoodAudit.grammarIssues.some((i) => i.code === 'missing_subject'),
    `Must catch missing_subject on "Do like to park...": ${JSON.stringify(hoodAudit.grammarIssues)}`
  );
  assert.ok(hoodAudit.score <= 84, `Expected WRITE <=84% with missing_subject, got ${hoodAudit.score}%`);
  assert.ok(
    hoodAudit.suggestedUpgrade && /^Do you like to park in city hood\?/i.test(hoodAudit.suggestedUpgrade),
    `Expected suggestedUpgrade to insert "you", got ${hoodAudit.suggestedUpgrade}`
  );

  // 5e) Duplicate TOPIC_REVEAL title impossible — routed exclusively to RoundIntroView
  assert.ok(
    idxSrc.includes("phase === 'TOPIC_REVEAL'") && idxSrc.includes('<RoundIntroView'),
    'VoxDuel index.tsx must route TOPIC_REVEAL exclusively to RoundIntroView'
  );

  console.log(`PASS Revision 25B/25B.1/25B.2 (goodMatch=${goodMatch.score}, werExtraMatch=${werExtraAudit.voiceMatchPct}%, whatTheWrite=${werExtraAudit.writing.score}%, howeScore=${howeAudit.overallScore}, hoodWrite=${hoodAudit.score}%)`);
}

function testRevision25C(): void {
  // 1) Split-Wave 14-bar VoiceGlassDock (left P1, center dot, right P2, resting dots, full-duplex)
  const dockSrc = fs.readFileSync(path.join(ROOT, 'src/games/ui/VoiceGlassDock.tsx'), 'utf8');
  assert.ok(
    dockSrc.includes('LEFT_INDICES = [0, 1, 2, 3, 4, 5, 6]') &&
      dockSrc.includes('RIGHT_INDICES = [7, 8, 9, 10, 11, 12, 13]') &&
      dockSrc.includes('data-wave-side="left"') &&
      dockSrc.includes('data-wave-side="right"') &&
      dockSrc.includes('REST_SCALE_Y = 0.16') &&
      dockSrc.includes('REST_OPACITY = 0.22'),
    'VoiceGlassDock must implement 14-bar directional Split-Wave with resting dots'
  );

  // 2) Smooth Sigmoid Topic Gate (no sharp 50% cliff!)
  const f11 = computeSmoothTopicFactor(11);
  const f49 = computeSmoothTopicFactor(49);
  const f90 = computeSmoothTopicFactor(90);
  assert.ok(f11 <= 0.35, `Off-topic 11% must stay low (<=0.35), got ${f11}`);
  assert.ok(f49 >= 0.70 && f49 <= 0.80, `Borderline 49% must be smooth (~0.74), got ${f49}`);
  assert.ok(f90 >= 0.95, `On-topic 90% must be high (>=0.95), got ${f90}`);

  // 3) Article & determiner audit rules
  const artFuture = auditCollocations('I want to travel in future.');
  assert.ok(artFuture.issues.some((i) => i.wrong === 'in future' && i.fix === 'in the future'));
  const artPark = auditCollocations('We usually go to park on weekends.');
  assert.ok(artPark.issues.some((i) => i.wrong === 'go to park' && i.fix === 'go to the park'));
  const artExam = auditCollocations('It was a exam about history.');
  assert.ok(artExam.issues.some((i) => i.wrong === 'a exam' && i.fix === 'an exam'));
  const artUniOk = auditCollocations('She attends a university near here.');
  assert.ok(!artUniOk.issues.some((i) => i.wrong === 'a university'), 'Must NOT flag "a university"');
  const artOneOk = auditCollocations('He has a one way ticket.');
  assert.ok(!artOneOk.issues.some((i) => i.wrong === 'a one'), 'Must NOT flag "a one"');

  // 4) Complex-clause depth bonus
  assert.ok(computeComplexClauseBonus('How do you stay calm before an important exam?') >= 4);
  assert.equal(computeComplexClauseBonus('How are you today?'), 0);

  // 5) answerIntent.ts extractor
  const ctxTime = extractAnswerTurnContext('What time did you go to sleep last night?');
  assert.equal(ctxTime.expectedIntent, 'TIME');
  assert.equal(ctxTime.expectedTense, 'past');
  assert.ok(/Time/i.test(ctxTime.hintPillLabel) && /Past/i.test(ctxTime.hintPillLabel));

  const ctxChoice = extractAnswerTurnContext('Do you prefer tea or coffee in the morning?');
  assert.equal(ctxChoice.expectedIntent, 'CHOICE');
  assert.deepEqual(ctxChoice.choiceOptions, ['tea', 'coffee']);

  const ctxFuture = extractAnswerTurnContext('Where will you travel next summer?');
  assert.equal(ctxFuture.expectedIntent, 'PLACE');
  assert.equal(ctxFuture.expectedTense, 'future');

  // 6) Answerer 5-Gate Pipeline: terse YES_NO, Echo Penalty, declarative check, Tense Echo Rule
  const sleepTopic = getTopicById('night-sleep')!;
  const coffeeTopic = getTopicById('coffee-shop')!;
  const sampleAcoustics = {
    durationSec: 4.5,
    activeSpeechSec: 4.2,
    voicedSec: 3.4,
    longPauseCount: 0,
    pauseRatio: 0.08,
    avgRmsDbfs: -25,
    peakRms: 0.2,
    estimatedSyllables: 12,
    pitchF0Samples: [130, 145, 158, 165],
  };

  const terseYesNo = evaluateQuestionAnswerMatch('Do you drink coffee every morning?', 'Yes I do.');
  assert.ok(terseYesNo.score <= 48, `Terse YES_NO must be rejected/low (<=48), got ${terseYesNo.score}`);

  const choiceHit = evaluateQuestionAnswerMatch('Do you prefer tea or coffee in the morning?', 'I usually prefer tea because it feels lighter.');
  assert.ok(choiceHit.score >= 80, `Choice answer naming option must score >=80, got ${choiceHit.score}`);

  const echoRatio = computeAnswerNoveltyRatio('How do you manage your morning time?', 'How do you manage your morning time?');
  assert.ok(echoRatio < 0.35, `Verbatim echo novelty ratio must be <0.35, got ${echoRatio}`);

  const qFormErr = computeAnswerAudit({
    questionText: 'What time did you sleep last night?',
    answerText: 'Do I sleep at ten o clock?',
    topic: sleepTopic,
    spokenTranscript: 'Do I sleep at ten o clock',
    acousticMetrics: sampleAcoustics,
    writeRemainingSec: 15,
  });
  assert.equal(qFormErr.isQuestionError, true, 'Answer ending in "?" or inverted must flag isQuestionError');
  assert.ok(qFormErr.overallScore <= 55, `Question-form answer must be capped, got ${qFormErr.overallScore}`);

  const tenseErr = computeAnswerAudit({
    questionText: 'What time did you go to sleep last night?',
    answerText: 'I usually go to sleep at midnight every day.',
    topic: sleepTopic,
    spokenTranscript: 'I usually go to sleep at midnight every day',
    acousticMetrics: sampleAcoustics,
    writeRemainingSec: 15,
  });
  assert.equal(tenseErr.tenseMismatch, true, 'Present answer to past question must flag tenseMismatch');
  assert.ok(tenseErr.writing.grammarIssues.some((i) => i.code === 'tense_mismatch'));

  const tenseOk = computeAnswerAudit({
    questionText: 'What time did you go to sleep last night?',
    answerText: 'I went to sleep around eleven last night because I was tired.',
    topic: sleepTopic,
    spokenTranscript: 'I went to sleep around eleven last night because I was tired',
    acousticMetrics: sampleAcoustics,
    writeRemainingSec: 20,
  });
  assert.equal(tenseOk.tenseMismatch, false);
  assert.ok(tenseOk.overallScore >= 85, `Clean past answer should score >=85, got ${tenseOk.overallScore}`);

  // 7) AnswererStageView upgrades (avatar, hint pill, TTS button, 6-35 counter, +word extra chips via RoundVerdictView)
  const ansViewSrc = fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/AnswererStageView.tsx'), 'utf8');
  const verdictViewSrc = fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/RoundVerdictView.tsx'), 'utf8');
  assert.ok(
    ansViewSrc.includes('PlayerAvatar') &&
      ansViewSrc.includes('hintPillLabel') &&
      ansViewSrc.includes('speechSynthesis') &&
      ansViewSrc.includes('6–35') &&
      verdictViewSrc.includes('extraSpokenWords'),
    'AnswererStageView + RoundVerdictView must include PlayerAvatar, hintPillLabel, TTS button, 6-35 counter, and +word extra chips'
  );

  // 8) Anti-paste tightened & duplicate question blocked in index.tsx
  const idxSrc = fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/index.tsx'), 'utf8');
  assert.ok(idxSrc.includes('deltaLen > 12') && idxSrc.includes('previousQuestionsRef'));

  // Quick sanity check on coffeeTopic unused lint guard
  assert.ok(coffeeTopic.id === 'coffee-shop');

  console.log(`PASS Revision 25C (sigmoid 11%=${f11}, 49%=${f49}, 90%=${f90}, tenseOk=${tenseOk.overallScore}, echoRatio=${echoRatio})`);
}

function testRevision26(): void {
  // 1) Owner Match Config normalization
  assert.deepEqual(normalizeVoxMatchConfig({}), {
    totalRounds: 2,
    roleMode: 'one_by_one',
    paceMode: 'classic',
  });
  assert.deepEqual(
    normalizeVoxMatchConfig({ totalRounds: 6, roleMode: 'random', paceMode: 'blitz' }),
    { totalRounds: 6, roleMode: 'random', paceMode: 'blitz' }
  );
  assert.equal(normalizeVoxMatchConfig({ totalRounds: 99 }).totalRounds, 2);

  // 2) Pace durations
  assert.equal(getPaceDurations('classic').writeSec, 45);
  assert.equal(getPaceDurations('classic').speakSec, 20);
  assert.equal(getPaceDurations('blitz').writeSec, 30);
  assert.equal(getPaceDurations('blitz').speakSec, 15);
  assert.equal(getPaceDurations('blitz').xpMultiplier, 1.15);

  // 3) Deterministic Role Modes: one_by_one alternates strictly; random matches regardless of array order
  const seed = 133742;
  const r1 = resolveRoundAskerUserId(seed, 1, ['200', '100'], 'one_by_one');
  const r2 = resolveRoundAskerUserId(seed, 2, ['100', '200'], 'one_by_one');
  const r3 = resolveRoundAskerUserId(seed, 3, ['200', '100'], 'one_by_one');
  const r4 = resolveRoundAskerUserId(seed, 4, ['100', '200'], 'one_by_one');
  assert.notEqual(r1, r2, 'one_by_one must alternate between Round 1 and Round 2');
  assert.equal(r1, r3, 'one_by_one must repeat Round 1 asker on Round 3');
  assert.equal(r2, r4, 'one_by_one must repeat Round 2 asker on Round 4');

  const randA = [1, 2, 3, 4, 5, 6].map((r) =>
    resolveRoundAskerUserId(seed, r, ['100', '200'], 'random')
  );
  const randB = [1, 2, 3, 4, 5, 6].map((r) =>
    resolveRoundAskerUserId(seed, r, ['200', '100'], 'random')
  );
  assert.deepEqual(randA, randB, 'random role draws must be identical across both peers');

  // 4) Topic Reel returns 3 unique cards ending on real round topic
  const reel = pickTopicReelCandidates(seed, 0);
  assert.equal(reel.length, 3);
  assert.equal(new Set(reel.map((t) => t.id)).size, 3, 'Topic reel must contain 3 distinct topics');

  // 5) Settlement Reward Scaling Math (M_rounds, M_pace, Win/Draw/Loss, Solo)
  assert.equal(computeRoundsMultiplier(1), 0.8);
  assert.equal(computeRoundsMultiplier(2), 1.0);
  assert.equal(computeRoundsMultiplier(4), 1.3);
  assert.equal(computeRoundsMultiplier(6), 1.6);
  assert.equal(computePaceMultiplier('classic'), 1.0);
  assert.equal(computePaceMultiplier('blitz'), 1.15);

  const winClassic2 = computeMatchRewards({
    outcome: 'win',
    avgRoundScore: 80,
    totalRounds: 2,
    paceMode: 'classic',
  });
  assert.equal(winClassic2.tokens, 45); // 25 + 20 = 45
  assert.equal(winClassic2.xp, 100); // 60 + 40 = 100

  const winBlitz6 = computeMatchRewards({
    outcome: 'win',
    avgRoundScore: 80,
    totalRounds: 6,
    paceMode: 'blitz',
  });
  assert.equal(winBlitz6.tokens, Math.round(45 * 1.6 * 1.15));
  assert.equal(winBlitz6.xp, Math.round(100 * 1.6 * 1.15));

  const soloPractice = computeMatchRewards({
    outcome: 'win',
    avgRoundScore: 80,
    totalRounds: 2,
    paceMode: 'classic',
    isSolo: true,
  });
  assert.ok(soloPractice.tokens >= 0 && soloPractice.tokens <= 5, 'Solo tokens must stay capped 0..5');
  assert.ok(soloPractice.xp >= 5 && soloPractice.xp < winClassic2.xp * 0.35, 'Solo XP must be light practice reward');

  // 6) Incremental Mean & Rank Progress
  assert.equal(computeIncrementalMean(0, 0, 80), 80);
  assert.equal(computeIncrementalMean(80, 1, 100), 90);
  assert.equal(computeIncrementalMean(90, 2, 60), 80);
  assert.equal(computeRankProgress(150).tier, 'Bronze');
  assert.equal(computeRankProgress(150).pct, 50);
  assert.equal(computeRankProgress(4000).tier, 'Diamond');
  assert.equal(computeRankProgress(4000).pct, 100);

  // 7) Backend & Frontend structural checks (zero dynamic import in tgcloud, atomic UNIQUE lock, host auth, LazyMotion)
  const settleSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/lib/matchSettlement.js'), 'utf8');
  assert.ok(
    settleSrc.includes('onConflictDoNothing({ target: gameMatchHistory.roomCode })') &&
      settleSrc.includes('alreadySettled: true') &&
      settleSrc.includes('soloSessions') &&
      settleSrc.includes('gameMatchRounds'),
    'matchSettlement.js must enforce UNIQUE(room_code) idempotency lock and persist rounds + solo separation'
  );

  const handlersSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/lib/gameHandlers.js'), 'utf8');
  assert.ok(
    handlersSrc.includes('handleUpdateRoomConfig') &&
      handlersSrc.includes('FORBIDDEN_NOT_HOST') &&
      handlersSrc.includes('guestUnreadied'),
    'gameHandlers.js must enforce host-only updateRoomConfig and auto-unready guest on rule change'
  );

  const tgDirs = ['tgcloud', 'tgcloud/lib', 'tgcloud/endpoints'];
  for (const rel of tgDirs) {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) continue;
    for (const file of fs.readdirSync(abs)) {
      if (!file.endsWith('.js')) continue;
      const code = fs.readFileSync(path.join(abs, file), 'utf8');
      assert.ok(!/\bimport\s*\(/.test(code), `Dynamic import() forbidden in ${rel}/${file}`);
    }
  }

  const voxIdx = fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/index.tsx'), 'utf8');
  assert.ok(
    voxIdx.includes('LazyMotion') &&
      voxIdx.includes('domAnimation') &&
      voxIdx.includes('reducedMotion="user"') &&
      voxIdx.includes('settleGameMatch') &&
      voxIdx.includes('MatchFinishView') &&
      voxIdx.includes('RoundIntroView'),
    'VoxDuel index.tsx must wrap with LazyMotion + reducedMotion and wire RoundIntroView, MatchFinishView, and settleGameMatch'
  );

  const finishSrc = fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/MatchFinishView.tsx'), 'utf8');
  assert.ok(
    finishSrc.includes('Rematch (Same Rules)') &&
      finishSrc.includes('Back to Arena') &&
      finishSrc.includes('Round-by-Round Breakdown') &&
      finishSrc.includes('Solo Practice'),
    'MatchFinishView must show breakdown table, Solo Practice badge, and strictly 2 CTAs (Rematch (Same Rules), Back to Arena)'
  );

  console.log(
    `PASS Revision 26 (rounds=${winBlitz6.xp}xp/${winBlitz6.tokens}t blitz-6R, solo=${soloPractice.xp}xp/${soloPractice.tokens}t, randDeterministic=true, zeroDynamicImport=true)`
  );
}

function testRevision26Step1(): void {
  // 1) Role-specific speaking durations (Classic: 20s Asker / 25s Answerer; Blitz: 15s / 15s)
  const classicDur = getPaceDurations('classic');
  const blitzDur = getPaceDurations('blitz');
  assert.equal(classicDur.writeSec, 45);
  assert.equal(classicDur.askerSpeakSec, 20);
  assert.equal(classicDur.answererSpeakSec, 25);
  assert.equal(blitzDur.writeSec, 30);
  assert.equal(blitzDur.askerSpeakSec, 15);
  assert.equal(blitzDur.answererSpeakSec, 15);

  // 2) Match duration estimates & live summary string
  assert.equal(estimateMatchDurationMinutes(1, 'classic'), 1.5);
  assert.equal(estimateMatchDurationMinutes(2, 'classic'), 3);
  assert.equal(estimateMatchDurationMinutes(4, 'classic'), 6);
  assert.equal(estimateMatchDurationMinutes(6, 'classic'), 9);
  assert.equal(
    formatScheduleSummary({ totalRounds: 4, paceMode: 'classic' }),
    '4 Rounds · 4 Questions + 4 Answers · ~6 min'
  );
  assert.equal(
    formatScheduleSummary({ totalRounds: 1, paceMode: 'classic' }),
    '1 Round · 1 Question + 1 Answer · ~1.5 min'
  );

  // 3) Deterministic Match Schedule (zero repeats across 6 rounds, identical across peers, fresh seed differs)
  const s1 = buildMatchSchedule({
    roomSeed: 909101,
    hostUserId: '100',
    guestUserId: '200',
    config: { totalRounds: 6, roleMode: 'one_by_one', paceMode: 'classic' },
  });
  const s2 = buildMatchSchedule({
    roomSeed: 909101,
    hostUserId: '100',
    guestUserId: '200',
    config: { totalRounds: 6, roleMode: 'one_by_one', paceMode: 'classic' },
  });
  const sNewSeed = buildMatchSchedule({
    roomSeed: 909102,
    hostUserId: '100',
    guestUserId: '200',
    config: { totalRounds: 6, roleMode: 'one_by_one', paceMode: 'classic' },
  });
  assert.equal(s1.length, 6);
  assert.equal(new Set(s1.map((r) => r.topic.id)).size, 6, 'Topics must NEVER repeat across 6 rounds');
  assert.deepEqual(
    s1.map((r) => `${r.round}:${r.topic.id}:${r.askerUserId}:${r.answererUserId}`),
    s2.map((r) => `${r.round}:${r.topic.id}:${r.askerUserId}:${r.answererUserId}`),
    'Match schedule must be 100% identical across both peers'
  );
  assert.notDeepEqual(
    s1.map((r) => r.topic.id),
    sNewSeed.map((r) => r.topic.id),
    'Rematch seed must produce a fresh topic order'
  );
  for (let i = 1; i < s1.length; i += 1) {
    assert.notEqual(s1[i].askerUserId, s1[i - 1].askerUserId, 'one_by_one must alternate every round');
  }
  const sRandA = buildMatchSchedule({
    roomSeed: 444555,
    hostUserId: '100',
    guestUserId: '200',
    config: { totalRounds: 6, roleMode: 'random', paceMode: 'blitz' },
  });
  const sRandB = buildMatchSchedule({
    roomSeed: 444555,
    hostUserId: '100',
    guestUserId: '200',
    config: { totalRounds: 6, roleMode: 'random', paceMode: 'blitz' },
  });
  assert.deepEqual(
    sRandA.map((r) => `${r.round}:${r.topic.id}:${r.askerUserId}`),
    sRandB.map((r) => `${r.round}:${r.topic.id}:${r.askerUserId}`),
    'random role schedule must match deterministically'
  );

  // 4) Backend configVersion lock & readyConfigVersion schema column
  const schemaSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/schema.js'), 'utf8');
  assert.ok(schemaSrc.includes('readyConfigVersion'), 'schema.js must add readyConfigVersion column');
  assert.ok(schemaSrc.includes('ready_config_version'), 'schema.js must map ready_config_version');

  const handlersSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/lib/gameHandlers.js'), 'utf8');
  assert.ok(
    handlersSrc.includes('CONFIG_CHANGED_WAIT_READY') &&
      handlersSrc.includes('readyConfigVersion: 0') &&
      handlersSrc.includes('readyConfigVersion: nextReadyConfigVersion') &&
      handlersSrc.includes('matchAlreadyStarted'),
    'gameHandlers.js must enforce configVersion lock and allow lobby edits before match phase starts'
  );

  // 5) Frontend 220ms debounce + rollback + lobby sky-glow + Solo quick picker
  const shellSrc = fs.readFileSync(path.join(ROOT, 'src/games/ui/GameStageShell.tsx'), 'utf8');
  assert.ok(
    shellSrc.includes('220') &&
      shellSrc.includes('lastConfirmedRoomConfigRef') &&
      shellSrc.includes('changedConfigFields') &&
      shellSrc.includes('1200'),
    'GameStageShell must debounce host config updates by 220ms, roll back on error, and flash changed rows 1.2s'
  );

  const lobbySrc = fs.readFileSync(path.join(ROOT, 'src/games/ui/RoomLobbyView.tsx'), 'utf8');
  assert.ok(
    lobbySrc.includes('Confirm Ready (Updated Rules)') &&
      lobbySrc.includes('formatScheduleSummary') &&
      lobbySrc.includes('Start Match'),
    'RoomLobbyView must render dynamic summary, Start Match · N Rounds, and Confirm Ready (Updated Rules)'
  );

  // Revision 28: SoloStageShell removed; verify 3-tab RoomsTab & VoxDuel Hero exist instead
  const roomsTabSrc = fs.readFileSync(path.join(ROOT, 'src/games/ui/RoomsTab.tsx'), 'utf8');
  assert.ok(
    roomsTabSrc.includes('Enter room code...') && roomsTabSrc.includes('Re-enter'),
    'RoomsTab must provide Room Code Join & Re-enter for active room'
  );

  console.log(
    `PASS Revision 26 Step 1 (6R unique=true, classicSpeak=20/25s, configVersionLock=true, debounce=220ms, rev28RoomsTab=true)`
  );
}

function testRevision26Step2(): void {
  // 1) 4-topic deterministic reel for Step 2 (backward-compatible default stays 3)
  const seed = 909101;
  const reel4 = pickTopicReelCandidates(seed, 0, 4);
  assert.equal(reel4.length, 4, 'Step 2 topic reel must return 4 topics');
  assert.equal(new Set(reel4.map((t) => t.id)).size, 4, 'All 4 reel topics must be distinct');

  // 2) RoundIntroView 2.6s choreography, 3D Flip, Swap Arc, 56px masked reel, haptic, Solo-only Skip, reduced motion
  const introSrc = fs.readFileSync(
    path.join(ROOT, 'src/games/cartridges/vox-duel/RoundIntroView.tsx'),
    'utf8'
  );
  assert.ok(
    introSrc.includes('ROUND_INTRO_MS = 2600') &&
      introSrc.includes('REEL_ITEM_HEIGHT = 56') &&
      introSrc.includes('maskImage') &&
      introSrc.includes('useReducedMotion') &&
      introSrc.includes('perspective: 1000') &&
      introSrc.includes('rotateY: 720') &&
      introSrc.includes('isSwapArc') &&
      introSrc.includes('isSolo && onSkip') &&
      introSrc.includes("haptics.tap('medium')") &&
      introSrc.includes('pickTopicReelCandidates(roomSeed, Math.max(0, round - 1), 4)'),
    'RoundIntroView must implement Step 2 2.6s choreography, 4-topic 56px masked reel, 3D flip, swap arc, haptic, Solo-only skip, and reduced motion'
  );

  // 3) Sync & AnimatePresence handoff in VoxDuel index.tsx
  const voxIdx = fs.readFileSync(
    path.join(ROOT, 'src/games/cartridges/vox-duel/index.tsx'),
    'utf8'
  );
  assert.ok(
    voxIdx.includes('AnimatePresence') &&
      voxIdx.includes('roundStartedAt') &&
      voxIdx.includes('skipRoundIntro') &&
      voxIdx.includes('onSkip={isSolo ? skipRoundIntro : undefined}') &&
      voxIdx.includes('ROUND_INTRO_MS'),
    'VoxDuel index.tsx must sync roundStartedAt, wrap renderContent in AnimatePresence, and restrict Skip to Solo'
  );

  // 4) Step 1 Light Liquid Glass active pill unification (no dark #0F172A active pills)
  const lobbySrc = fs.readFileSync(path.join(ROOT, 'src/games/ui/RoomLobbyView.tsx'), 'utf8');
  const arenaSrc = fs.readFileSync(path.join(ROOT, 'src/games/ui/ArenaTab.tsx'), 'utf8');
  assert.ok(
    !lobbySrc.includes('bg-[#0F172A] text-white') &&
      lobbySrc.includes('bg-[#E0F2FE]') &&
      lobbySrc.includes('bg-[#DCFCE7]'),
    'RoomLobbyView must use Light Liquid Glass sky/emerald active pills instead of dark #0F172A'
  );
  const arenaCodeOnly = arenaSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.ok(
    !arenaCodeOnly.includes('Solo Practice') && arenaCodeOnly.includes('Ghost Duel'),
    'ArenaTab must replace Solo Practice with Ghost Duel'
  );

  // 5) Zero-emoji check on RoundIntroView & ArenaTab
  const emojiRe = /\p{Extended_Pictographic}/u;
  assert.equal(emojiRe.test(introSrc), false, 'RoundIntroView must contain zero emojis');
  assert.equal(emojiRe.test(arenaSrc), false, 'ArenaTab must contain zero emojis');

  console.log(
    'PASS Revision 26 Step 2 (2600ms=true, reel4=unique, flip+swapArc=true, roundStartedAt=true, soloSkipOnly=true, glassPills=true)'
  );
}

function testRevision26Step3(): void {
  const sampleAcoustics = {
    durationSec: 4.5,
    activeSpeechSec: 4.2,
    voicedSec: 3.4,
    longPauseCount: 0,
    pauseRatio: 0.08,
    avgRmsDbfs: -25,
    peakRms: 0.2,
    estimatedSyllables: 12,
    pitchF0Samples: [130, 145, 158, 165],
  };

  // 1) Aux + Subject + V-ing + spelling typos live screenshot regression
  const morningTopic = getTopicById('morning-routine')!;
  const doingAudit = computeAskerAudit({
    questionText: 'What do you doing in the morining after cofe?',
    topic: morningTopic,
    spokenTranscript: 'What do you do in the morning after coffee',
    acousticMetrics: sampleAcoustics,
    writeRemainingSec: 18,
  });
  assert.ok(
    doingAudit.writing.grammarIssues.some(
      (i) => i.code === 'pos_verb_slot' && i.suggestion === 'doing -> do'
    ),
    `Must catch "doing -> do" after "do you": ${JSON.stringify(doingAudit.writing.grammarIssues)}`
  );
  assert.ok(
    doingAudit.writing.spellingFixes.some((f) => f.wrote === 'morining' && f.fix === 'morning'),
    `Must catch "morining -> morning": ${JSON.stringify(doingAudit.writing.spellingFixes)}`
  );
  assert.ok(
    doingAudit.writing.spellingFixes.some((f) => f.wrote === 'cofe' && f.fix === 'coffee'),
    `Must catch "cofe -> coffee": ${JSON.stringify(doingAudit.writing.spellingFixes)}`
  );
  assert.equal(
    doingAudit.writing.suggestedUpgrade,
    'What do you do in the morning after coffee?',
    `Expected clean upgraded question, got "${doingAudit.writing.suggestedUpgrade}"`
  );
  assert.ok(
    doingAudit.writing.score <= 65,
    `Expected WRITE <= 65%, got ${doingAudit.writing.score}%`
  );

  // Additional Aux + Subject + V-ing cases & false-positive safety guard
  const goingWrite = evaluateWritingAudit('Did you going yesterday?', evaluateQuestionGate('Did you going yesterday?'));
  assert.ok(
    goingWrite.grammarIssues.some((i) => i.code === 'pos_verb_slot' && i.suggestion === 'going -> go'),
    'Must catch "going -> go" after "Did you"'
  );
  const bringWrite = evaluateWritingAudit('Do you bring your laptop every day?', evaluateQuestionGate('Do you bring your laptop every day?'));
  assert.ok(
    !bringWrite.grammarIssues.some((i) => i.code === 'pos_verb_slot'),
    'Must NOT falsely flag valid verb "bring"'
  );

  // 2) Truncated / incomplete Answerer guard live screenshot regression
  const truncAudit = computeAnswerAudit({
    questionText: 'What do you do in the morning after coffee?',
    answerText: 'Nothing in the m',
    topic: morningTopic,
    spokenTranscript: 'Nothing in the',
    acousticMetrics: {
      ...sampleAcoustics,
      durationSec: 2.0,
      activeSpeechSec: 1.8,
    },
    writeRemainingSec: 0,
  });
  assert.ok(
    truncAudit.writing.score <= 50,
    `Truncated answer "Nothing in the m" must cap WRITE <= 50%, got ${truncAudit.writing.score}%`
  );
  assert.ok(
    truncAudit.writing.grammarIssues.some((i) => i.code === 'incomplete_answer') &&
      truncAudit.feedbackItems.some((f) => /incomplete answer/i.test(f.title)),
    `Truncated answer must show explicit Incomplete Answer warning: ${JSON.stringify(truncAudit.feedbackItems)}`
  );
  assert.equal(
    truncAudit.writing.suggestedUpgrade,
    null,
    'Truncated answer must NOT emit a broken suggestedUpgrade'
  );

  // 3) Calibrated PACE labels
  assert.equal(classifyPaceBand(84).paceLabel, 'Slow');
  assert.equal(classifyPaceBand(100).paceLabel, 'Steady');
  assert.equal(classifyPaceBand(130).paceLabel, 'Natural & Confident');
  assert.equal(classifyPaceBand(156).paceLabel, 'Brisk');
  assert.equal(classifyPaceBand(170).paceLabel, 'Brisk');
  assert.equal(classifyPaceBand(175).paceLabel, 'Fast');

  // 4) UI structural integrity (Scoreboard pill, AnimatePresence, reduced motion, clean verdict, WebRTC intact)
  const askerView = fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/AskerStageView.tsx'), 'utf8');
  const answererView = fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/AnswererStageView.tsx'), 'utf8');
  const watcherView = fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/WatcherStageView.tsx'), 'utf8');
  const verdictView = fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/RoundVerdictView.tsx'), 'utf8');
  const rtcSrc = fs.readFileSync(path.join(ROOT, 'src/games/voice/webrtcEngine.ts'), 'utf8');

  for (const [name, src] of [
    ['AskerStageView', askerView],
    ['AnswererStageView', answererView],
    ['WatcherStageView', watcherView],
  ] as const) {
    assert.ok(
      src.includes('AnimatePresence') && src.includes('useReducedMotion') && src.includes('You {scoreboard.myTotal}'),
      `${name} must use AnimatePresence, useReducedMotion, and unified Live Scoreboard Pill`
    );
  }
  assert.ok(
    watcherView.includes('RoundVerdictView') &&
      verdictView.includes('isIncompleteAnswer') &&
      verdictView.includes('transitionCountdownSec') &&
      verdictView.includes('#10B981') &&
      verdictView.includes('#E11D48'),
    'WatcherStageView and RoundVerdictView must share unified verdict ring tiers, incomplete guard, and 1v1 countdown'
  );
  assert.ok(
    rtcSrc.includes('vox-sync') && rtcSrc.includes('cloneLocalMicTrack'),
    'WebRTC voice core must remain intact'
  );

  console.log(
    `PASS Revision 26 Step 3 (doing->do+upgrade="${doingAudit.writing.suggestedUpgrade}", doingWrite=${doingAudit.writing.score}%, truncWrite=${truncAudit.writing.score}%, 156wpm=Brisk, 130wpm=Natural)`
  );
}

function testRevision26Step4(): void {
  // 1) Strict single-writer lockstep invariants across ALL 8 stages
  const p1 = '1001';
  const p2 = '2002';
  const stages = [
    'COIN_FLIP',
    'ASKER_WRITE',
    'ASKER_SPEAK',
    'ASKER_AUDIT',
    'ASKER_VERDICT',
    'ANSWERER_WRITE',
    'ANSWERER_SPEAK',
    'ANSWERER_AUDIT',
    'ANSWERER_VERDICT',
    'ROUND_CLASH',
    'ROLE_SWAP',
    'MATCH_SUMMARY',
  ] as const;

  for (const ph of stages) {
    const active = resolveActiveUserId(ph, p1, p2);
    const p1Edit = canUserEditPhase(p1, active, ph);
    const p2Edit = canUserEditPhase(p2, active, ph);
    assert.ok(!(p1Edit && p2Edit), `Single-writer violation in phase ${ph}: both players editable!`);

    if (ph === 'ASKER_WRITE' || ph === 'ASKER_SPEAK') {
      assert.equal(active, p1);
      assert.equal(p1Edit, true);
      assert.equal(p2Edit, false);
    } else if (ph === 'ANSWERER_WRITE' || ph === 'ANSWERER_SPEAK') {
      assert.equal(active, p2);
      assert.equal(p1Edit, false);
      assert.equal(p2Edit, true);
    } else {
      assert.equal(p1Edit, false, `Non-interactive phase ${ph} must block p1 edits`);
      assert.equal(p2Edit, false, `Non-interactive phase ${ph} must block p2 edits`);
    }
  }

  // Full deterministic FSM transition cycle (2-round 1v1 + Solo)
  assert.equal(getNextLockstepPhase('COIN_FLIP', 1, 2, false), 'ASKER_WRITE');
  assert.equal(getNextLockstepPhase('ASKER_WRITE', 1, 2, false), 'ASKER_SPEAK');
  assert.equal(getNextLockstepPhase('ASKER_SPEAK', 1, 2, false), 'ASKER_AUDIT');
  assert.equal(getNextLockstepPhase('ASKER_AUDIT', 1, 2, false), 'ASKER_VERDICT');
  assert.equal(getNextLockstepPhase('ASKER_VERDICT', 1, 2, false), 'ANSWERER_WRITE');
  assert.equal(getNextLockstepPhase('ANSWERER_WRITE', 1, 2, false), 'ANSWERER_SPEAK');
  assert.equal(getNextLockstepPhase('ANSWERER_SPEAK', 1, 2, false), 'ANSWERER_AUDIT');
  assert.equal(getNextLockstepPhase('ANSWERER_AUDIT', 1, 2, false), 'ANSWERER_VERDICT');
  assert.equal(getNextLockstepPhase('ANSWERER_VERDICT', 1, 2, false), 'ROUND_CLASH');
  assert.equal(getNextLockstepPhase('ROUND_CLASH', 1, 2, false), 'ROLE_SWAP');
  assert.equal(getNextLockstepPhase('ROUND_CLASH', 2, 2, false), 'MATCH_SUMMARY');
  assert.equal(getNextLockstepPhase('ANSWERER_VERDICT', 1, 1, true), 'MATCH_SUMMARY');

  // Monotonic epoch guard rejects stale packets
  assert.equal(shouldAcceptEpochPacket(5, 4), false);
  assert.equal(shouldAcceptEpochPacket(5, 5), true);
  assert.equal(shouldAcceptEpochPacket(5, 6), true);

  // Timings match spec
  assert.equal(VERDICT_HOLD_MS, 6000);
  assert.equal(ROUND_CLASH_MS, 5000);

  // 2) Round Clash winner math (Asker wins, Answerer wins, Tie)
  assert.deepEqual(
    resolveRoundClashWinner({ askerUserId: p1, answererUserId: p2, askerScore: 86, answererScore: 91 }),
    { winnerUserId: p2, isTie: false, margin: 5 }
  );
  assert.deepEqual(
    resolveRoundClashWinner({ askerUserId: p1, answererUserId: p2, askerScore: 92, answererScore: 74 }),
    { winnerUserId: p1, isTie: false, margin: 18 }
  );
  assert.deepEqual(
    resolveRoundClashWinner({ askerUserId: p1, answererUserId: p2, askerScore: 80, answererScore: 80 }),
    { winnerUserId: null, isTie: true, margin: 0 }
  );

  // 3) Dual-Plane Sync endpoint + MatchFinishView + Settlement Idempotency + Zero Dynamic Import
  assert.equal(fs.existsSync(path.join(ROOT, 'tgcloud/endpoints/syncTurnState.js')), true);
  const handlersSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/lib/gameHandlers.js'), 'utf8');
  assert.ok(
    handlersSrc.includes('handleSyncTurnState') &&
      handlersSrc.includes('liveTurnState') &&
      handlersSrc.includes('validateTurnSyncAuthority'),
    'gameHandlers.js must persist liveTurnState with monotonic matchEpoch guard via validateTurnSyncAuthority'
  );

  const settleSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/lib/matchSettlement.js'), 'utf8');
  assert.ok(
    settleSrc.includes('onConflictDoNothing({ target: gameMatchHistory.roomCode })') &&
      settleSrc.includes('alreadySettled: true') &&
      settleSrc.includes('matchesPlayed') &&
      settleSrc.includes('gameMatchRounds') &&
      settleSrc.includes('wins: nextWins'),
    'matchSettlement.js must enforce idempotent UNIQUE(room_code) lock and update wins, matchesPlayed, and gameMatchRounds'
  );

  const idxSrc = fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/index.tsx'), 'utf8');
  assert.ok(
    idxSrc.includes('RoundClashView') &&
      idxSrc.includes('canUserEditPhase') &&
      idxSrc.includes('syncGameTurnState') &&
      idxSrc.includes('WATCHER_TIMEOUT_GRACE_MS') &&
      idxSrc.includes('resolveRoundClashWinner'),
    'VoxDuel index.tsx must enforce single-writer lockstep, dual-plane sync, anti-freeze timeout, and RoundClashView'
  );

  const finishSrc = fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/MatchFinishView.tsx'), 'utf8');
  assert.ok(
    finishSrc.includes('Rounds Won') &&
      finishSrc.includes('Rematch (Same Rules)') &&
      finishSrc.includes('Matches Played'),
    'MatchFinishView must show Rounds Won, Matches Played, and Rematch (Same Rules)'
  );

  console.log(
    'PASS Revision 26 Step 4 (lockstepSingleWriter=true, dualPlaneSync=true, roundClash=5s, verdictHold=6s, settleIdempotent=true)'
  );
}

function testRevision262RoleEngineAndAuthority(): void {
  // 1) Balanced Bag: exact 50/50 split & maxStreak <= 2 across 100 seeds for 2, 4, 6 rounds
  for (const totalRounds of [2, 4, 6] as const) {
    for (let s = 1; s <= 100; s += 1) {
      const m = buildMatchManifest({
        roomCode: 'TST123',
        seed: s * 997 + totalRounds,
        seats: ['100', '200'],
        totalRounds,
        roleMode: 'random',
        randomStrategy: 'balanced_bag',
        paceMode: 'classic',
      });
      assert.equal(m.randomStrategy, 'balanced_bag');
      assert.equal(m.schedule.length, totalRounds);
      assert.equal(
        new Set(m.schedule.map((r: { topicId: string }) => r.topicId)).size,
        totalRounds,
        'All topics must be unique in MatchManifest'
      );
      const askers = m.schedule.map((r: { askerUserId: string }) => r.askerUserId);
      const p0Count = askers.filter((id: string) => id === '100').length;
      const p1Count = askers.filter((id: string) => id === '200').length;
      assert.equal(p0Count, totalRounds / 2, `Balanced Bag ${totalRounds}R must give p0 exactly ${totalRounds / 2}`);
      assert.equal(p1Count, totalRounds / 2, `Balanced Bag ${totalRounds}R must give p1 exactly ${totalRounds / 2}`);
      assert.ok(
        computeMaxStreak(askers) <= 2,
        `Balanced Bag ${totalRounds}R violated maxStreak <= 2: ${JSON.stringify(askers)}`
      );
    }
  }

  // 2) One-by-One alternation + Guarded Streak strategy check
  const mSeq = buildMatchManifest({
    roomCode: 'SEQ123',
    seed: 777123,
    seats: ['10', '20'],
    totalRounds: 6,
    roleMode: 'one_by_one',
    paceMode: 'blitz',
  });
  assert.equal(mSeq.schedule[0].reason, 'opening_draw');
  assert.equal(mSeq.schedule[1].reason, 'alternation_swap');
  assert.equal(mSeq.schedule[0].halfTurns[0].writeSec, 30);
  assert.equal(mSeq.schedule[0].halfTurns[0].speakSec, 15);
  assert.equal(mSeq.schedule[0].halfTurns[1].speakSec, 15);
  for (let i = 1; i < mSeq.schedule.length; i += 1) {
    assert.notEqual(mSeq.schedule[i].askerUserId, mSeq.schedule[i - 1].askerUserId);
  }

  for (let s = 1; s <= 50; s += 1) {
    const mGuard = buildMatchManifest({
      roomCode: 'GRD123',
      seed: s * 313,
      seats: ['10', '20'],
      totalRounds: 6,
      roleMode: 'random',
      randomStrategy: 'guarded_streak',
    });
    const askers = mGuard.schedule.map((r: { askerUserId: string }) => r.askerUserId);
    assert.ok(computeMaxStreak(askers) <= 2, 'Guarded Streak must never exceed 2 consecutive');
  }

  // 3) Server Authority Gate (rejects NOT_ACTIVE_ACTOR, rejects STALE_EPOCH, allows idempotency)
  const r1Asker = mSeq.schedule[0].askerUserId;
  const r1Answerer = mSeq.schedule[0].answererUserId;
  const cur0 = createInitialTurnCursor(mSeq, 1000);
  const curWrite = nextCursor(mSeq, cur0, 3600);
  assert.equal(curWrite.phase, 'ASKER_WRITE');
  assert.equal(curWrite.activeActorId, r1Asker);

  const rejectNonActor = validateTurnSyncAuthority({
    manifest: mSeq,
    prevState: { matchEpoch: curWrite.matchEpoch, phase: curWrite.phase, round: 1, activeUserId: r1Asker },
    incomingEpoch: curWrite.matchEpoch + 1,
    incomingPhase: 'ASKER_SPEAK',
    incomingRound: 1,
    callerId: r1Answerer,
  });
  assert.equal(rejectNonActor.ok, false);
  assert.equal(rejectNonActor.errorCode, 'NOT_ACTIVE_ACTOR');

  const rejectStale = validateTurnSyncAuthority({
    manifest: mSeq,
    prevState: { matchEpoch: 5, phase: 'ASKER_SPEAK', round: 1, activeUserId: r1Asker },
    incomingEpoch: 4,
    incomingPhase: 'ASKER_WRITE',
    incomingRound: 1,
    callerId: r1Asker,
  });
  assert.equal(rejectStale.ok, false);
  assert.equal(rejectStale.errorCode, 'STALE_EPOCH');

  const allowIdem = validateTurnSyncAuthority({
    manifest: mSeq,
    prevState: { matchEpoch: 5, phase: 'ASKER_SPEAK', round: 1, activeUserId: r1Asker },
    incomingEpoch: 5,
    incomingPhase: 'ASKER_SPEAK',
    incomingRound: 1,
    callerId: r1Asker,
  });
  assert.equal(allowIdem.ok, true);
  assert.equal(allowIdem.idempotent, true);

  // 4) advanceOnTimeout checks (2500ms grace, participant guard)
  assert.equal(TIMEOUT_GRACE_MS, 2500);
  assert.equal(
    canAdvanceOnTimeout({
      cursor: curWrite,
      callerId: r1Answerer,
      participantIds: ['10', '20'],
      serverNowMs: curWrite.phaseEndsAt + 1000,
    }).errorCode,
    'TIMEOUT_NOT_REACHED'
  );
  assert.equal(
    canAdvanceOnTimeout({
      cursor: curWrite,
      callerId: r1Answerer,
      participantIds: ['10', '20'],
      serverNowMs: curWrite.phaseEndsAt + 2500,
    }).ok,
    true
  );
  assert.equal(
    canAdvanceOnTimeout({
      cursor: curWrite,
      callerId: '999',
      participantIds: ['10', '20'],
      serverNowMs: curWrite.phaseEndsAt + 5000,
    }).errorCode,
    'NOT_IN_ROOM'
  );

  // 5) Endpoints + Rematch double-tap cache guard + auto-invite + zero dynamic imports
  assert.equal(fs.existsSync(path.join(ROOT, 'tgcloud/endpoints/advanceOnTimeout.js')), true);
  assert.equal(fs.existsSync(path.join(ROOT, 'tgcloud/endpoints/rematchRoom.js')), true);
  const invQueueSrc = fs.readFileSync(path.join(ROOT, 'tgcloud/lib/gameInviteQueue.js'), 'utf8');
  assert.ok(
    invQueueSrc.includes('export async function handleRematchRoom') &&
      invQueueSrc.includes('rematch:') &&
      invQueueSrc.includes('cache.add(') &&
      invQueueSrc.includes('handleSendGameInvite') &&
      invQueueSrc.includes("'vox-duel': 'VoxDuel'"),
    'gameInviteQueue.js must implement atomic rematchRoom with cache race guard and auto-invite'
  );

  const hubsSrc = fs.readFileSync(path.join(ROOT, 'src/games/ui/GamesHub.tsx'), 'utf8');
  assert.ok(hubsSrc.includes('rematchGameRoom'), 'GamesHub must invoke rematchGameRoom');

  const tgDirs = ['tgcloud', 'tgcloud/lib', 'tgcloud/endpoints'];
  for (const rel of tgDirs) {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) continue;
    for (const file of fs.readdirSync(abs)) {
      if (!file.endsWith('.js')) continue;
      const code = fs.readFileSync(path.join(abs, file), 'utf8');
      assert.ok(!/\bimport\s*\(/.test(code), `Dynamic import() forbidden in ${rel}/${file}`);
    }
  }

  console.log(
    'PASS Revision 26.2 (balancedBag50_50=100seeds, maxStreak<=2, oneByOne=det, authorityGate=strict, timeoutGrace=2500ms, rematchRaceGuard=true)'
  );
}

testSpriteManifest();
testPrngAndDistribution();
testSnrMath();
testListeningGrader();
testProceduralSprintsAndIrt();
testSemanticMetaMerge();
testReadingLabRules();
testLexiconEngine();
testWritingClinic();
testSpeakingArena();
testRevision16Integrity();
testRevision19BGamePlatform();
testRevision20AIdentityAndVoice();
testRevision21VoiceCardsAndSeparation();
testRevision22LobbyAndNotifications();
testRevision225EdgeCardsAndPreparedShare();
testRevision226ShareIsolationAndV8SafeCards();
testRevision23APublicProfileAndDeepLinkQueue();
testRevision23BRoomLifecycleAndHybridSearch();
testRevision24PresenceFsmAndLobbyPolish();
testRevision25AVoxDuel();
testRevision25BAnswererAndContract();
testRevision25C();
testRevision26();
testRevision26Step1();
testRevision26Step2();
testRevision26Step3();
testRevision26Step4();
testRevision262RoleEngineAndAuthority();
testZeroEmojis();
console.log('ALL PHASE A + REV 19B + REV 20A + REV 21 + REV 22 + REV 22.5 + REV 22.6 + REV 23A + REV 23B + REV 24 + REV 25A.3 + REV 25B + REV 25C + REV 26 + STEP 1..4 + REV 26.2 VERIFICATION CHECKS PASSED');
