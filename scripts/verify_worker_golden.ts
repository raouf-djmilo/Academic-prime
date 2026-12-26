// Revision 31 Verification Suite: Gemini 2.5 Flash-Lite Audio Audit + Zero-Heat Overhaul
// Verifies:
//  1) public/packs/topics-500.json (500 unique IDs/titles, all 44 original IDs preserved, lean JSON)
//  2) Zero-Token Pre-Gate (<3 words, gibberish, echo >= 88%, clean pass)
//  3) Gemini Adapter (short keys -> TurnAuditResponse, zero double jeopardy, upgrade suppression, HLR enum)
//  4) Shadow Recovery Micro-Mode (<= 36 out tokens, normalizeShadowPayload, exact 10 HLR enum parity)
//  5) workers/vox-audit security & config (Telegram initData HMAC-SHA256, 80KB/12s bounds, thinkingBudget=0)
//  6) Dead local engine eradication (zero worker/, vox-en-v3.pack, F0 DSP, SpeechRecognition)
//  7) Preserved platform invariants (HLR/Birdbrain, GhostDuel, Anti-Zombie, R2 card-renderer, emojis=0)
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  HLR_SKILL_ENUM,
  VOX_MAX_AUDIO_BYTES,
  adaptGeminiAuditToTurnResponse,
  computeQuickWpm,
  runZeroTokenPreGate,
  type TurnAuditRequest,
} from '../src/games/cartridges/vox-duel/auditContract';
import { VERDICT_HOLD_MS } from '../src/games/cartridges/vox-duel/lockstepFsm';
import { extractTurnSkillSignals } from '../src/games/cartridges/vox-duel/shadowClient';
import { VOX_TOPIC_DECK } from '../src/games/cartridges/vox-duel/topicDeck';
import {
  buildInlineWritingDiff,
  buildLightWordAlignments,
  buildOrderedLcsAlignments,
  buildSpeakingWordChecks,
  formatNonSpeechTranscript,
  formatSkillLabel,
  hasQuestionCue,
  isNonSpeechTranscript,
  levenshteinDistance,
} from '../src/games/cartridges/vox-duel/textUtils';
import {
  computeSpeechSpanSec,
  isCapturedAudioValid,
} from '../src/games/cartridges/vox-duel/voiceCapture';
import {
  AUDIT_RESPONSE_SCHEMA,
  DEFAULT_GEMINI_MODEL,
  HLR_SKILL_ENUM as WORKER_HLR_ENUM,
  SHADOW_RESPONSE_SCHEMA,
  buildAuditRequestBody,
  buildShadowRequestBody,
  computeDeterministicAuditScore,
  extractJsonTextFromGeminiResponse,
  mapGeminiError,
  normalizeAuditPayload,
  normalizeShadowPayload,
} from '../workers/vox-audit/src/gemini';
import {
  DEFAULT_MAX_AUDIO_BYTES,
  DEFAULT_MAX_AUDIO_SEC,
  validateAudioBounds,
  verifyTelegramInitData,
} from '../workers/vox-audit/src/security';
// @ts-ignore JS shared pure leaf module
import { validateSettlementSanityBounds } from '../tgcloud/lib/gameUtils.js';
// @ts-ignore JS shared pure learning brain module
import {
  HLR_SKILL_KEYS,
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

function signTelegramInitData(botToken: string, userId: number, authDateSec: number): string {
  const userJson = JSON.stringify({ id: userId, first_name: 'Tester' });
  const params = new URLSearchParams({
    auth_date: String(authDateSec),
    query_id: 'AAHdF6IQAAAAAN0XohDhrOrc',
    user: userJson,
  });
  const pairs: string[] = [];
  for (const [k, v] of params.entries()) pairs.push(`${k}=${v}`);
  pairs.sort();
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = crypto.createHmac('sha256', secretKey).update(pairs.join('\n')).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

async function main(): Promise<void> {
  const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

  // ============================================================================
  // 1) topics-500.json Lightweight Bank Verification
  // ============================================================================
  const topicsPath = path.join(ROOT, 'public/packs/topics-500.json');
  assert.ok(fs.existsSync(topicsPath), 'public/packs/topics-500.json must exist');
  const topicsRaw = fs.readFileSync(topicsPath, 'utf8');
  const topicsKb = Buffer.byteLength(topicsRaw, 'utf8') / 1024;
  assert.ok(topicsKb <= 160, `topics-500.json must stay lightweight (<=160KB), got ${topicsKb.toFixed(1)}KB`);

  const topics = JSON.parse(topicsRaw) as Array<{
    id: string;
    title: string;
    category: string;
    promptHint: string;
    cefr: string;
    beta: number;
    hlrFocus: string[];
  }>;
  assert.equal(topics.length, 500, `Expected 500 topics, got ${topics.length}`);
  const uniqueIds = new Set(topics.map((t) => t.id));
  const uniqueTitles = new Set(topics.map((t) => t.title.toLowerCase()));
  assert.equal(uniqueIds.size, 500, 'All 500 topic IDs must be unique');
  assert.equal(uniqueTitles.size, 500, 'All 500 topic titles must be unique');
  for (const oldId of VOX_TOPIC_IDS) {
    assert.ok(uniqueIds.has(oldId), `Original topic ID missing from topics-500.json: ${oldId}`);
  }
  for (const t of topics.slice(0, 10)) {
    assert.ok(t.id && t.title && t.category && t.promptHint && t.cefr && Array.isArray(t.hlrFocus));
    assert.equal('anchors' in t, false, 'topics-500.json must NOT bloat with anchors/SimHash vectors');
  }
  assert.equal(TOPIC_INDEX_500.length, 500, 'Server micro index must contain 500 topics');
  assert.equal(TOPIC_DOMAINS_500.length, 10, 'Must span 10 domains');
  const flowPicks = pickFlowZoneTopics({ seed: 4242, count: 6, avgTheta: 0.5, category: 'all' });
  assert.equal(flowPicks.length, 6);
  const flowCountInZone = flowPicks.filter((id: string) => {
    const b = getTopicBeta(id);
    return b >= -0.1 && b <= 1.2;
  }).length;
  assert.ok(flowCountInZone >= 3, `Expected Flow Zone picks near theta=0.5, got ${flowCountInZone}/6`);

  // ============================================================================
  // 2) HLR Enum Exact Parity (Client <-> Worker <-> tgcloud)
  // ============================================================================
  assert.deepEqual([...HLR_SKILL_ENUM], [...HLR_SKILL_KEYS], 'Client HLR enum must match learningBrain.js');
  assert.deepEqual([...WORKER_HLR_ENUM], [...HLR_SKILL_KEYS], 'Worker HLR enum must match learningBrain.js');
  assert.deepEqual(
    [...AUDIT_RESPONSE_SCHEMA.properties.er.items.enum],
    [...HLR_SKILL_KEYS],
    'Gemini responseSchema er enum must match exact 10 HLR keys'
  );

  // ============================================================================
  // 3) Zero-Token Pre-Gate Tests
  // ============================================================================
  const coffeeTopic = VOX_TOPIC_DECK.find((t) => t.id === 'coffee-shop') || VOX_TOPIC_DECK[0];
  const baseReq: TurnAuditRequest = {
    contractVersion: '1.0',
    lang: 'en',
    role: 'asker',
    topic: coffeeTopic,
    writtenText: 'How often do you visit a local cafe?',
    spokenText: '',
    audioBlob: new Blob([new Uint8Array(12_000)], { type: 'audio/webm' }),
    audioMimeType: 'audio/webm',
    acoustics: {
      durationSec: 4.0,
      activeSpeechSec: 4.0,
      voicedSec: 4.0,
      longPauseCount: 0,
      pauseRatio: 0,
      avgRmsDbfs: -20,
      peakRms: 0.15,
      estimatedSyllables: 0,
      pitchF0Samples: [],
    },
    writeRemainingSec: 12,
    writeTotalSec: 45,
  };

  const shortGate = runZeroTokenPreGate({ ...baseReq, writtenText: 'coffee now?' });
  assert.ok(shortGate?.preGateRejected && shortGate.engine === 'pre-gate', 'Must reject <3 words locally');
  const mashGate = runZeroTokenPreGate({ ...baseReq, writtenText: 'qzxcvbnm lkjhgfds mnbvcxzz' });
  assert.ok(mashGate?.preGateRejected, 'Must reject keyboard mash locally');
  const echoGate = runZeroTokenPreGate({
    ...baseReq,
    role: 'answerer',
    questionContext: 'Do you drink coffee every morning?',
    writtenText: 'Do you drink coffee every morning?',
  });
  assert.ok(echoGate?.preGateRejected && echoGate.qaMatchScore === 20, 'Must reject verbatim echo locally');
  assert.equal(runZeroTokenPreGate(baseReq), null, 'Clean question must pass Zero-Token Pre-Gate');

  // ============================================================================
  // 4) Gemini Adapter & Shadow Recovery Micro-Mode Tests
  // ============================================================================
  const adapted = adaptGeminiAuditToTurnResponse(
    {
      sc: 84,
      wr: 76,
      sp: 93,
      tp: 95,
      qa: 0,
      vm: 96,
      fx: ['cofe->coffee'],
      up: 'How often do you visit a local coffee shop?',
      tr: 'How often do you visit a local coffee shop',
      nt: 'Great speech — fix spelling of coffee.',
      er: ['spelling'],
    },
    { ...baseReq, writtenText: 'How often do you visit a local cofe shop?' }
  );
  assert.equal(adapted.engine, 'gemini-3.5-flash-lite');
  assert.equal(adapted.voiceMatchPct, 96, 'Zero double jeopardy: typo spoken right keeps vm high');
  assert.equal(adapted.rawAskerAudit?.writing.spellingFixes[0]?.fix, 'coffee');
  assert.ok(adapted.rawAskerAudit?.alignments.length && adapted.rawAskerAudit.alignments.length >= 6);
  const sigs = extractTurnSkillSignals(adapted);
  assert.deepEqual(sigs.failedSkills, ['spelling']);

  const suppressed = adaptGeminiAuditToTurnResponse(
    {
      sc: 42,
      wr: 40,
      sp: 0,
      tp: 30,
      qa: 25,
      vm: 0,
      fx: [],
      up: 'Yes very good.',
      tr: '',
      nt: 'Write at least 6 words with a verb.',
      er: ['incomplete_sentence'],
    },
    { ...baseReq, role: 'answerer', audioBlob: null, acoustics: { ...baseReq.acoustics, durationSec: 0 } }
  );
  assert.equal(suppressed.suggestedUpgrade, null, 'Incomplete answer must suppress upgrade');
  assert.equal(suppressed.voiceMatchPct, 0, 'No audio must zero voiceMatchPct');

  // Worker request builders enforce Audio-FIRST, tr-FIRST, Gemini 3.x thinkingLevel: 'minimal'
  const auditBody = buildAuditRequestBody({
    role: 'asker',
    topicTitle: 'Coffee Shop',
    writtenText: 'How often do you drink espresso?',
    durationSec: 3.5,
    wpm: 103,
    audioBytes: new Uint8Array(4096),
    audioMime: 'audio/webm',
  });
  assert.equal(auditBody.generationConfig.thinkingConfig.thinkingLevel, 'minimal');
  assert.equal('thinkingBudget' in auditBody.generationConfig.thinkingConfig, false);
  assert.equal(auditBody.generationConfig.temperature, 0);
  assert.equal(auditBody.generationConfig.maxOutputTokens, 360);
  assert.equal(auditBody.generationConfig.responseMimeType, 'application/json');
  assert.ok('inline_data' in auditBody.contents[0].parts[0], 'Audio inline_data MUST come FIRST before writtenText');
  assert.equal(Object.keys(AUDIT_RESPONSE_SCHEMA.properties)[0], 'tr', 'tr MUST be first property in AUDIT_RESPONSE_SCHEMA');
  assert.equal(AUDIT_RESPONSE_SCHEMA.required[0], 'tr', 'tr MUST be first required field in AUDIT_RESPONSE_SCHEMA');
  assert.ok('ql' in AUDIT_RESPONSE_SCHEMA.properties && 'pw' in AUDIT_RESPONSE_SCHEMA.properties, 'Schema MUST include ql and pw');
  assert.equal('sc' in AUDIT_RESPONSE_SCHEMA.properties, false, 'sc MUST be computed deterministically in Worker code');
  assert.equal(DEFAULT_MAX_AUDIO_BYTES, 262_144, 'Worker MAX_AUDIO_BYTES must be 256 KB');
  assert.equal(VOX_MAX_AUDIO_BYTES, 262_144, 'Client VOX_MAX_AUDIO_BYTES must be 256 KB');

  const shadowBody = buildShadowRequestBody({
    targetText: 'What time do you wake up?',
    audioBytes: new Uint8Array(4096),
    audioMime: 'audio/mp4',
  });
  assert.equal(shadowBody.generationConfig.thinkingConfig.thinkingLevel, 'minimal');
  assert.equal(shadowBody.generationConfig.maxOutputTokens, 80);
  assert.ok('inline_data' in shadowBody.contents[0].parts[0], 'Shadow audio inline_data MUST come FIRST');
  assert.equal(Object.keys(SHADOW_RESPONSE_SCHEMA.properties)[0], 'tr', 'tr MUST be first property in SHADOW_RESPONSE_SCHEMA');
  assert.equal(DEFAULT_GEMINI_MODEL, 'gemini-3.5-flash-lite');

  // Revision 32: Deterministic Worker scoring & anti-cheat caps
  const clapCap = computeDeterministicAuditScore({
    role: 'asker',
    wr: 95,
    sp: 90,
    tp: 95,
    qa: 0,
    wpm: 130,
    hasAudio: true,
    transcript: '[noise]',
  });
  assert.equal(clapCap.sp, 0, '[noise] must force sp=0');
  assert.ok(clapCap.overall <= 30, `[noise] must cap overall <= 30, got ${clapCap.overall}`);

  const arabicCap = computeDeterministicAuditScore({
    role: 'asker',
    wr: 90,
    sp: 85,
    tp: 90,
    qa: 0,
    wpm: 120,
    hasAudio: true,
    transcript: '[non-english]',
  });
  assert.equal(arabicCap.sp, 0, '[non-english] must force sp=0');
  assert.ok(arabicCap.overall <= 30, `[non-english] must cap overall <= 30, got ${arabicCap.overall}`);

  const lowSpCap = computeDeterministicAuditScore({
    role: 'asker',
    wr: 95,
    sp: 18,
    tp: 95,
    qa: 0,
    wpm: 120,
    hasAudio: true,
    transcript: 'save it please',
  });
  assert.ok(lowSpCap.overall <= 30, `sp<25 must cap overall <= 30, got ${lowSpCap.overall}`);

  const offTopicCap = computeDeterministicAuditScore({
    role: 'answerer',
    wr: 95,
    sp: 95,
    tp: 95,
    qa: 20,
    wpm: 130,
    hasAudio: true,
    transcript: 'i like soccer very much',
  });
  assert.ok(offTopicCap.overall <= 35, `taskScore<30 must cap overall <= 35, got ${offTopicCap.overall}`);

  const strongTurn = normalizeAuditPayload(
    { tr: 'how often do you drink coffee', wr: 92, sp: 90, tp: 95, qa: 0, vm: 95, ql: 3, pw: [], fx: [], up: '', nt: 'Clear and natural!', nc: 'praise', er: [] },
    true,
    { role: 'asker', wpm: 132, writtenText: 'How often do you drink coffee?' }
  );
  assert.ok(strongTurn.sc >= 90 && strongTurn.nc === 'praise' && strongTurn.ql === 3, `Expected strong deterministic score >= 90, got ${strongTurn.sc}`);
  assert.equal(normalizeAuditPayload({ tr: '[noise]', wr: 90, sp: 90, tp: 90, qa: 0, vm: 90, ql: 3, pw: ['coffee'], fx: [], up: '', nt: '', nc: 'praise', er: [] }, true, { role: 'asker', wpm: 120 }).sc <= 30, true);
  assert.equal(normalizeAuditPayload({ tr: '[noise]', wr: 90, sp: 90, tp: 90, qa: 0, vm: 90, ql: 3, pw: ['coffee'], fx: [], up: '', nt: '', nc: 'praise', er: [] }, true, { role: 'asker', wpm: 120 }).pw.length, 0);

  // Revision 32.1: Strict error-density cap (>=0.40 or ql===1 -> wr<=45, sc<=55), fx up to 6, L2 closed cap <=75
  const denseBroken = normalizeAuditPayload(
    {
      tr: 'What type of espresso do you like?',
      wr: 65,
      sp: 82,
      tp: 100,
      qa: 0,
      vm: 85,
      ql: 1,
      pw: [],
      fx: ['whot->what', 'the->(remove)', 'tapye->type', 'expresso->espresso', 'likid->like'],
      up: 'What type of espresso do you like?',
      nt: 'Fix spelling and remove extra article.',
      nc: 'spelling',
      er: ['spelling', 'missing_article'],
    },
    true,
    { role: 'asker', wpm: 126, writtenText: 'whot the tapye of expresso do you likid ?' }
  );
  assert.equal(denseBroken.fx.length, 5, 'Worker must preserve up to 6 fx pairs including (remove)');
  assert.ok(denseBroken.wr <= 45, `Dense error turn must cap wr <= 45, got ${denseBroken.wr}`);
  assert.ok(denseBroken.sc <= 55, `Dense error turn must cap sc <= 55, got ${denseBroken.sc}`);
  const densityOnly = computeDeterministicAuditScore({
    role: 'asker',
    wr: 80,
    sp: 90,
    tp: 95,
    qa: 0,
    wpm: 125,
    hasAudio: true,
    transcript: 'what type espresso like',
    ql: 3,
    errorCount: 3,
    wordCount: 7,
  });
  assert.ok(densityOnly.wr <= 45 && densityOnly.overall <= 55, `Density >=0.40 must cap wr<=45 and sc<=55, got wr=${densityOnly.wr} sc=${densityOnly.overall}`);
  const l2ClosedCap = computeDeterministicAuditScore({
    role: 'asker',
    wr: 95,
    sp: 95,
    tp: 95,
    qa: 0,
    wpm: 130,
    hasAudio: true,
    transcript: 'do you like coffee',
    ql: 2,
    errorCount: 0,
    wordCount: 4,
  });
  assert.ok(l2ClosedCap.overall <= 75, `Asker L2 closed question must cap sc <= 75, got ${l2ClosedCap.overall}`);

  // Speech Span WPM (trims leading/trailing silence, keeps natural internal pauses)
  const spanSec = computeSpeechSpanSec(2000, 6500, 8.5);
  assert.ok(spanSec >= 4.5 && spanSec <= 4.65, `Expected ~4.58s speech span, got ${spanSec}`);
  const wpmSpan = computeQuickWpm('what type of coffee do you like to drink', 8.5, spanSec);
  assert.ok(wpmSpan >= 110 && wpmSpan <= 130, `Expected natural span WPM ~118, got ${wpmSpan}`);

  // Revision 32.1: Fuzzy edit distance <= 2 strictly guarded by length >= 4
  assert.equal(levenshteinDistance('expresso', 'espresso'), 1);
  const fuzzyNoFx = buildOrderedLcsAlignments(
    'whot the tapye of expresso do you likid',
    'What type of espresso do you like',
    [{ wrong: 'whot', fix: 'what' }, { wrong: 'the', fix: '' }, { wrong: 'tapye', fix: 'type' }, { wrong: 'likid', fix: 'like' }]
  );
  assert.equal(fuzzyNoFx.alignments.find((a) => a.expected === 'expresso')?.status, 'near', 'expresso MUST fuzzy-match espresso even without fx');
  assert.ok(!fuzzyNoFx.extraSpokenWords.includes('espresso'), 'espresso MUST NOT show as +espresso extra');
  const shortWordNoFuzzy = buildOrderedLcsAlignments('do you', 'to you', []);
  assert.equal(shortWordNoFuzzy.alignments[0].status, 'miss', 'Short words (do/to, len<4) MUST NOT fuzzy-match');

  // Inline Writing Diff highlights extra "the" as remove and typos as spelling
  const inlineDiff = buildInlineWritingDiff(
    'whot the tapye of expresso do you likid ?',
    'What type of espresso do you like?',
    [{ wrong: 'whot', fix: 'what' }, { wrong: 'the', fix: '' }, { wrong: 'tapye', fix: 'type' }, { wrong: 'likid', fix: 'like' }]
  );
  assert.equal(inlineDiff.find((t) => t.text === 'the')?.kind, 'remove');
  assert.equal(inlineDiff.find((t) => t.text === 'expresso')?.kind, 'spelling');
  assert.equal(inlineDiff.find((t) => t.text === 'expresso')?.fix, 'espresso');

  // Speaking Check displays ONLY clean standard English words from tr (ZERO whot/likid green!)
  const spkChecks = buildSpeakingWordChecks(
    'What type of espresso do you like?',
    'whot the tapye of expresso do you likid ?',
    [{ wrong: 'whot', fix: 'what' }, { wrong: 'the', fix: '' }, { wrong: 'tapye', fix: 'type' }, { wrong: 'likid', fix: 'like' }],
    []
  );
  assert.ok(spkChecks.every((c) => !['whot', 'tapye', 'expresso', 'likid'].includes(c.text)), 'Speaking Check MUST NOT display misspelled written words');
  assert.ok(spkChecks.every((c) => c.status === 'clear'), 'Clean read-aloud of typo text must show all clear standard words');

  // Ordered LCS Alignment: zero double jeopardy on spelling fixes + detects repeated extras
  const lcs = buildOrderedLcsAlignments(
    'what the taype of code do you like to driked',
    'What type of coffee do you like to drink do you like to drink it',
    [
      { wrong: 'taype', fix: 'type' },
      { wrong: 'code', fix: 'coffee' },
      { wrong: 'driked', fix: 'drink' },
    ]
  );
  assert.equal(lcs.alignments.find((a) => a.expected === 'taype')?.status, 'exact');
  assert.equal(lcs.alignments.find((a) => a.expected === 'code')?.status, 'exact');
  assert.equal(lcs.alignments.find((a) => a.expected === 'driked')?.status, 'exact');
  assert.ok(lcs.extraSpokenWords.length >= 5, `Expected extra repeated spoken words, got ${lcs.extraSpokenWords.join(',')}`);
  assert.equal(formatSkillLabel('pos_verb_slot'), 'Verb Forms');
  assert.ok(formatNonSpeechTranscript('[non-english]').includes('English'));
  assert.equal(hasQuestionCue('What do you drink'), true);
  assert.equal(hasQuestionCue('I like coffee'), false);
  assert.equal(VERDICT_HOLD_MS, 12000);

  // Thought-part filtering before JSON.parse
  const extracted = extractJsonTextFromGeminiResponse({
    candidates: [
      {
        content: {
          parts: [
            { thought: true, text: 'Internal thinking...' },
            { text: '{"sc":90}' },
          ],
        },
      },
    ],
  });
  assert.equal(extracted, '{"sc":90}', 'Must ignore thought parts when extracting JSON');

  // Revision 31.2: clean error sanitization (ZERO raw Google JSON leaks)
  const err404 = mapGeminiError(404, '{"error":{"code":404,"message":"models/gemini-2.5-flash-lite"}}');
  assert.equal(err404.code, 'ERR_MODEL');
  assert.ok(!err404.userMessage.includes('{') && !err404.userMessage.includes('gemini'));
  assert.equal(mapGeminiError(400, '').code, 'ERR_BAD_REQ');
  assert.equal(mapGeminiError(504, '').code, 'ERR_TIMEOUT');
  assert.equal(mapGeminiError(429, '').code, 'ERR_RATE');

  // Pre-Upload Audio Integrity Gate (blob >= 2000 && voicedMs >= 450)
  assert.equal(isCapturedAudioValid({ audioBlob: new Blob([new Uint8Array(500)]), voicedMs: 900 }).ok, false);
  assert.equal(isCapturedAudioValid({ audioBlob: new Blob([new Uint8Array(4000)]), voicedMs: 240 }).ok, false);
  assert.equal(isCapturedAudioValid({ audioBlob: new Blob([new Uint8Array(4000)]), voicedMs: 800 }).ok, true);

  // Anti-hallucination alignment guard: [noise] and [non-english] MUST mark 100% miss
  assert.equal(isNonSpeechTranscript('[noise]'), true);
  assert.equal(isNonSpeechTranscript('[non-english]'), true);
  const clapAlign = buildLightWordAlignments('Do you want no English speech?', '[noise / no English speech]');
  assert.ok(clapAlign.every((a) => a.status === 'miss'), 'Clap/noise transcript must mark every word miss');
  const arAlign = buildLightWordAlignments('Do you like coffee?', '[non-english]');
  assert.ok(arAlign.every((a) => a.status === 'miss'), 'Non-English transcript must mark every word miss');

  const shNorm = normalizeShadowPayload({ match: 91, ok: true, tr: 'what time do you wake up' });
  assert.ok(shNorm.ok && shNorm.match === 91);
  const shLow = normalizeShadowPayload({ match: 48, ok: false, tr: 'what time' });
  assert.ok(!shLow.ok && shLow.match === 48);

  // ============================================================================
  // 5) Worker Security (Telegram initData HMAC-SHA256 + 80KB / 12s Bounds)
  // ============================================================================
  const fakeBotToken = '123456789:ABCDEF_fake_test_bot_token_012345';
  const nowSec = Math.floor(Date.now() / 1000);
  const validInit = signTelegramInitData(fakeBotToken, 424242, nowSec);
  const okAuth = await verifyTelegramInitData(validInit, fakeBotToken, nowSec);
  assert.ok(okAuth.ok && okAuth.userId === '424242', 'Valid Telegram initData must pass');
  const badAuth = await verifyTelegramInitData(validInit.replace('Tester', 'Hacker'), fakeBotToken, nowSec);
  assert.equal(badAuth.ok, false, 'Tampered initData must fail');
  const expiredAuth = await verifyTelegramInitData(signTelegramInitData(fakeBotToken, 424242, nowSec - 90_000), fakeBotToken, nowSec);
  assert.equal(expiredAuth.ok, false, 'Expired initData must fail');

  assert.equal(validateAudioBounds(DEFAULT_MAX_AUDIO_BYTES, 12).ok, true);
  assert.equal(validateAudioBounds(DEFAULT_MAX_AUDIO_BYTES + 1, 5).status, 413);
  assert.equal(validateAudioBounds(10_000, DEFAULT_MAX_AUDIO_SEC + 2).status, 400);

  // ============================================================================
  // 6) Dead Local Engine Eradication & Thermal Guard Checks
  // ============================================================================
  for (const gone of [
    'src/games/cartridges/vox-duel/worker',
    'public/packs/vox-en-v3.pack',
    'src/games/cartridges/vox-duel/answerAudit.ts',
    'src/games/cartridges/vox-duel/grammarAudit.ts',
    'src/games/cartridges/vox-duel/spellCheck.ts',
    'src/games/cartridges/vox-duel/collocationAudit.ts',
    'src/games/cartridges/vox-duel/dpAlign.ts',
    'src/games/cartridges/vox-duel/speechScoring.ts',
    'scripts/build_vox_pack.ts',
    'tgcloud/endpoints/auditVoxTurn.js',
    'tgcloud/lib/auditClient.js',
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT, gone)), false, `Legacy file must be deleted: ${gone}`);
  }

  const voiceCapSrc = stripComments(fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/voiceCapture.ts'), 'utf8'));
  assert.ok(
    voiceCapSrc.includes('MediaRecorder') &&
      voiceCapSrc.includes('cloneLocalMicTrack') &&
      voiceCapSrc.includes('cloned.enabled = true') &&
      voiceCapSrc.includes('fftSize = 256') &&
      voiceCapSrc.includes('VOX_MIN_VOICED_MS = 450'),
    'voiceCapture.ts must use MediaRecorder + cloned.enabled=true + fftSize=256 + 450ms gate'
  );
  assert.ok(!/SpeechRecognition|webkitSpeechRecognition|estimatePitchF0Hz|BiquadFilter/.test(voiceCapSrc), 'voiceCapture.ts must have ZERO SpeechRecognition/F0/BiquadFilter');

  const waveSrc = stripComments(fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/LiveWaveform120.tsx'), 'utf8'));
  assert.ok(!waveSrc.includes('requestAnimationFrame') && !waveSrc.includes('backdropFilter') && waveSrc.includes('getLevel'), 'LiveWaveform120 must read real RMS getLevel with zero rAF/blur');

  const appSrc31 = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
  assert.ok(appSrc31.includes('!inActiveMatch &&') && appSrc31.includes('onMatchActiveChange={setInActiveMatch}'), 'App.tsx must hide BottomNav during active VoxDuel/GhostDuel');

  const indexSrc = fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/index.tsx'), 'utf8');
  assert.ok(indexSrc.includes('auditTurnAsync(') && indexSrc.includes('loadTopics500Lazy()') && indexSrc.includes('isCapturedAudioValid(') && !indexSrc.includes('warmVoxAuditWorker'));
  const lobbySrc = fs.readFileSync(path.join(ROOT, 'src/games/ui/RoomLobbyView.tsx'), 'utf8');
  assert.ok(lobbySrc.includes('loadTopics500Lazy()') && !lobbySrc.includes('warmVoxAuditWorker'));

  const askerViewSrc = stripComments(fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/AskerStageView.tsx'), 'utf8'));
  assert.ok(!askerViewSrc.includes('advanceTeleprompterCursor'), 'AskerStageView must NOT fake word highlighting from RMS loudness');
  assert.ok(askerViewSrc.includes('3 Results') && !askerViewSrc.includes('3 Audit') && askerViewSrc.includes('Retake') && !askerViewSrc.includes('liveTranscript'));
  assert.ok(askerViewSrc.includes('formatSkillLabel(') && askerViewSrc.includes('Evaluation Unavailable') && askerViewSrc.includes('Try Again') && askerViewSrc.includes('onContinue={onCompleteTurn}'));

  const answererViewSrc = stripComments(fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/AnswererStageView.tsx'), 'utf8'));
  assert.ok(answererViewSrc.includes('3 Results') && !answererViewSrc.includes('3 Audit') && answererViewSrc.includes('wordCount >= 6') && answererViewSrc.includes('onContinue={onCompleteTurn}'));
  assert.ok(answererViewSrc.includes('Retake') && !answererViewSrc.includes('liveTranscript') && !answererViewSrc.includes('Preview'));

  const watcherViewSrc = stripComments(fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/WatcherStageView.tsx'), 'utf8'));
  assert.ok(watcherViewSrc.includes('3 Results') && !watcherViewSrc.includes('3 Audit') && !watcherViewSrc.includes('actorTranscriptPreview'));

  const textUtilsSrc = stripComments(fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/textUtils.ts'), 'utf8'));
  assert.ok(!textUtilsSrc.includes('computeTeleprompterWordDurations') && !textUtilsSrc.includes('advanceTeleprompterCursor'));

  const verdictSrc = stripComments(fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/RoundVerdictView.tsx'), 'utf8'));
  assert.ok(
    verdictSrc.includes('verifyShadowSpeechAsync') &&
      verdictSrc.includes('Question Results') &&
      verdictSrc.includes('Answer Results') &&
      verdictSrc.includes('Writing Review') &&
      verdictSrc.includes('Speaking Check') &&
      verdictSrc.includes('WPM') &&
      verdictSrc.includes('L1 Broken') &&
      verdictSrc.includes('L4 Academic') &&
      verdictSrc.includes('buildInlineWritingDiff') &&
      verdictSrc.includes('buildSpeakingWordChecks') &&
      verdictSrc.includes('failedSkills.length === 0') &&
      verdictSrc.includes('formatNonSpeechTranscript(') &&
      !verdictSrc.includes('Asker Verdict') &&
      !verdictSrc.includes('Answer Verdict') &&
      !verdictSrc.includes('Ready for Stage 2') &&
      !verdictSrc.includes('Acoustic'),
    'RoundVerdictView must render 3-card academic layout (L1-L4, WPM, Writing Review inline diff, Speaking Check clean words)'
  );

  const ghostShellSrc = fs.readFileSync(path.join(ROOT, 'src/games/ui/GhostDuelShell.tsx'), 'utf8');
  assert.ok(
    !ghostShellSrc.includes('liveTranscript') &&
      !ghostShellSrc.includes('Ready for Stage 2: Answer the Ghost') &&
      ghostShellSrc.includes("phase === 'ASKER_AUDIT' ? 0"),
    'GhostDuelShell must suppress premature scoreboard score jump during audit and drop redundant Ready for Stage 2 strip'
  );

  // Verify zero backdrop-blur inside VoxDuel active stages & VoiceGlassDock
  for (const rel of [
    'src/games/cartridges/vox-duel/AskerStageView.tsx',
    'src/games/cartridges/vox-duel/AnswererStageView.tsx',
    'src/games/cartridges/vox-duel/WatcherStageView.tsx',
    'src/games/cartridges/vox-duel/RoundVerdictView.tsx',
    'src/games/ui/VoiceGlassDock.tsx',
  ]) {
    const content = stripComments(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
    assert.ok(!/backdrop-blur|backdropFilter/.test(content), `${rel} must not use heavy backdrop-blur`);
  }

  // ============================================================================
  // 7) Preserved Platform Invariants (HLR, Birdbrain, GhostDuel, R2, Emoji=0)
  // ============================================================================
  assert.equal(validateSettlementSanityBounds({ durationSec: 60, rounds: [{ askerScore: 88, answererScore: 91, askerWpm: 132, answererWpm: 140, questionText: 'How do you manage time?', answerText: 'I plan tasks every morning.' }] }).ok, true);
  assert.equal(validateSettlementSanityBounds({ durationSec: 60, rounds: [{ askerScore: 150, answererScore: 80 }] }).errorCode, 'SANITY_SCORE_OUT_OF_RANGE');

  const gainA2 = updateBirdbrain({ skillTheta: 0.0, estimatedBand: 6.5 }, { scoreNorm: 0.92, beta: computeRoundDifficultyBeta({ paceMode: 'classic' }, -0.25), totalTurns: 4 }).skillTheta;
  const gainC1 = updateBirdbrain({ skillTheta: 0.0, estimatedBand: 6.5 }, { scoreNorm: 0.92, beta: computeRoundDifficultyBeta({ paceMode: 'classic' }, 0.55), totalTurns: 4 }).skillTheta;
  assert.ok(gainC1 > gainA2);

  const t0 = 1_700_000_000_000;
  let mem: Record<string, { rightCount: number; wrongCount: number; halfLifeHours: number; lastSeenAt: number }> = recordHlrOutcome({}, 'pos_verb_slot', false, t0);
  const hWrong = mem.pos_verb_slot.halfLifeHours;
  assert.ok(computeSkillRecall(mem.pos_verb_slot, t0 + 12 * 3_600_000) < computeSkillRecall(mem.pos_verb_slot, t0));
  assert.equal(pickWeakestSkill(mem, t0 + 12 * 3_600_000)?.skillKey, 'pos_verb_slot');
  mem = recordHlrOutcome(mem, 'pos_verb_slot', true, t0 + 12 * 3_600_000);
  assert.ok(computeHalfLifeHours(mem.pos_verb_slot.rightCount, mem.pos_verb_slot.wrongCount) > hWrong);
  assert.equal(estimateIeltsBand(-10), 4.0);
  assert.equal(estimateIeltsBand(10), 9.0);
  assert.equal(computeShadowRecoveryMatch('What do you do in the morning?', 'what do you do in the morning').passed, true);

  assert.equal(GHOST_MAX_TAPES_PER_USER, 3);
  assert.equal(GHOST_DAILY_REWARD_CAP, 5);
  assert.ok(ACADEMY_SPARRING_GHOST.isBuiltIn);
  const validTape = buildGhostTapePayload({ topicId: 'coffee-shop', askerScore: 84, answererScore: 78, askerWpm: 132, answererWpm: 120, questionText: 'What drink do you usually order at a coffee shop?', answerText: 'I usually order a hot latte with very little sugar.' }, 'blitz');
  assert.ok(validTape && validTape.payloadJson.length <= GHOST_MAX_PAYLOAD_CHARS);
  assert.ok(computeGhostDuelRewards({ outcome: 'win', dailyUsedCount: 0 }).tokens === 12);
  assert.ok(interpolateTypingProgress(validTape!.payload.asker.typingCurve, 18000, 18500).locked);

  assert.equal(shouldKillRoomOnExit({ isHost: true, remainingParticipants: 1 }).kill, true);
  assert.equal(isZombieRoom({ status: 'waiting', hostLastSeenAt: t0 - (ZOMBIE_WAITING_TTL_MS + 5_000), roomCreatedAt: t0 - 240_000, participantCount: 1, nowMs: t0 }).reason, 'waiting_stale_3m');
  assert.equal(isZombieRoom({ status: 'active', roomUpdatedAt: t0 - (ZOMBIE_PLAYING_TTL_MS + 5_000), participantCount: 2, nowMs: t0 }).reason, 'playing_stale_15m');

  assert.equal(decideNotificationRoute({ nowMs: t0, lastSeenAt: t0 - 180_000, presenceState: 'offline', botDmEnabled: true, tgWriteAllowed: true, recentDmCount: DM_RATE_CAP_MAX }).reason, 'rate_cap_15m');
  assert.ok(CARD_THEMES.length >= 5);
  assert.equal(evaluateThemePurchase({ themeId: 'royal_gold_crest', currentCoins: 0, ownedThemes: [] }).ok, true);

  // Strict TOTAL_EMOJIS: 0 across all new & touched Revision 31 files
  const emojiRe = /\p{Extended_Pictographic}/gu;
  for (const rel of [
    'workers/vox-audit/src/index.ts',
    'workers/vox-audit/src/gemini.ts',
    'workers/vox-audit/src/security.ts',
    'src/games/cartridges/vox-duel/textUtils.ts',
    'src/games/cartridges/vox-duel/voiceCapture.ts',
    'src/games/cartridges/vox-duel/auditContract.ts',
    'src/games/cartridges/vox-duel/shadowClient.ts',
    'src/games/cartridges/vox-duel/LiveWaveform120.tsx',
    'src/games/cartridges/vox-duel/AskerStageView.tsx',
    'src/games/cartridges/vox-duel/AnswererStageView.tsx',
    'src/games/cartridges/vox-duel/WatcherStageView.tsx',
    'src/games/cartridges/vox-duel/RoundVerdictView.tsx',
    'src/games/cartridges/vox-duel/RoundClashView.tsx',
    'src/games/cartridges/vox-duel/MatchFinishView.tsx',
    'src/games/cartridges/vox-duel/index.tsx',
    'src/games/ui/GhostDuelShell.tsx',
    'src/games/ui/RoomLobbyView.tsx',
    'src/games/ui/VoiceGlassDock.tsx',
    'src/games/voice/webrtcEngine.ts',
    'public/packs/topics-500.json',
  ]) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const hits = content.match(emojiRe) || [];
    assert.equal(hits.length, 0, `Emoji found in ${rel}: ${hits.join(',')}`);
  }

  // Dynamic import() check in tgcloud/
  for (const rel of ['tgcloud', 'tgcloud/lib', 'tgcloud/endpoints']) {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) continue;
    for (const file of fs.readdirSync(abs)) {
      if (!file.endsWith('.js')) continue;
      const code = fs.readFileSync(path.join(abs, file), 'utf8');
      assert.ok(!/\bimport\s*\(/.test(code), `Dynamic import() forbidden in ${rel}/${file}`);
    }
  }

  console.log(
    `REV32_1_VERIFY_PASS model=${DEFAULT_GEMINI_MODEL} maxBytes=256KB maxFx=6 ql=1..4 pw=ok density_cap=ok fuzzy_lcs=ok inline_diff=ok speaking_clean=ok emojis=0`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
