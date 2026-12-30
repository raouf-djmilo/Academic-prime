// Verification Suite for VoxDuel v2.9.3 — Persistent <audio playsinline> + Aura container=none,
// Zero-Point Blank/Empty Turns (Client + FSM + Settlement), Clean Verdict Empty State
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
// @ts-ignore shared pure JS module
import { applyMatchAction, createInitialMatchState } from '../tgcloud/lib/matchStateFsm.js';
import { isValidMp3Bytes } from '../workers/vox-audit/src/tts';
import { runZeroTokenPreGate, type TurnAuditRequest } from '../src/games/cartridges/vox-duel/auditContract';
import { buildVerdictCriteriaChips, formatCappedReasonLabel } from '../src/games/cartridges/vox-duel/roundInsights';

const ROOT = process.cwd();

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function makeReq(role: 'asker' | 'answerer', writtenText: string): TurnAuditRequest {
  return {
    contractVersion: '1.0',
    lang: 'en',
    role,
    topic: {
      id: 'coffee-shop',
      title: 'Coffee Habits',
      category: 'Daily Life',
      hint: 'Talk about coffee',
      exampleStarter: 'Why do you enjoy coffee?',
      conceptGraph: { core: ['coffee'], actions: ['drink'], objects: ['cup'] },
    },
    writtenText,
    spokenText: '',
    audioBlob: null,
    acoustics: {
      durationSec: 0,
      activeSpeechSec: 0,
      voicedSec: 0,
      longPauseCount: 0,
      pauseRatio: 1,
      avgRmsDbfs: -65,
      peakRms: 0,
      estimatedSyllables: 0,
      pitchF0Samples: [],
    },
    writeRemainingSec: 0,
    writeTotalSec: 45,
  };
}

async function main() {
  // ── 1. Worker @cf/deepgram/aura-2-en container=none + MP3 Magic Check ─
  const ttsSrc = stripComments(fs.readFileSync(path.join(ROOT, 'workers/vox-audit/src/tts.ts'), 'utf8'));
  assert.ok(ttsSrc.includes("container: 'none'"), 'tts.ts must pass container: none for aura-2-en MP3');
  assert.ok(ttsSrc.includes('isValidMp3Bytes'), 'tts.ts must validate MP3 magic bytes before Edge caching');

  const validId3 = new Uint8Array(512);
  validId3[0] = 0x49; validId3[1] = 0x44; validId3[2] = 0x33; // "ID3"
  assert.equal(isValidMp3Bytes(validId3), true);

  const validFrame = new Uint8Array(512);
  validFrame[0] = 0xff; validFrame[1] = 0xfb;
  assert.equal(isValidMp3Bytes(validFrame), true);

  const invalidJson = new Uint8Array(512);
  invalidJson[0] = 0x7b; invalidJson[1] = 0x22; // '{"'
  assert.equal(isValidMp3Bytes(invalidJson), false, 'JSON error payload must NOT pass MP3 check');

  // ── 2. Persistent <audio playsinline> Primary Player + Retry Voice ────
  const ansSrc = stripComments(
    fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/AnswererStageView.tsx'), 'utf8')
  );
  assert.ok(ansSrc.includes("el.setAttribute('playsinline', 'true')"), 'AnswererStageView must set playsinline');
  assert.ok(ansSrc.includes("el.setAttribute('webkit-playsinline', 'true')"), 'AnswererStageView must set webkit-playsinline');
  assert.ok(ansSrc.includes('el.preservesPitch = true'), 'AnswererStageView must preserve pitch at 0.8x');
  assert.ok(ansSrc.includes('playViaWebAudioFallback'), 'AnswererStageView must keep Web Audio as secondary fallback');
  assert.ok(ansSrc.includes('Retry Voice'), 'AnswererStageView must expose Retry Voice when TTS failed');

  const auditSrc = stripComments(
    fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/auditContract.ts'), 'utf8')
  );
  assert.ok(auditSrc.includes('8000'), 'TTS fetch timeout must allow 8s for aura-2-en cold start');

  // ── 3. Blank / Empty / Too-Short / Idk Turns MUST Score 0 Points ──────
  for (const role of ['asker', 'answerer'] as const) {
    const empty = runZeroTokenPreGate(makeReq(role, ''));
    assert.ok(empty, `${role} blank turn must hit pre-gate`);
    assert.equal(empty.overallScore, 0, `${role} blank turn MUST score 0`);
    assert.equal(empty.writeScore, 0, `${role} blank writeScore MUST be 0`);
    assert.equal(empty.speakScore, 0, `${role} blank speakScore MUST be 0`);
    assert.equal(empty.timedOut, true, `${role} blank turn MUST set timedOut=true`);
    assert.equal(
      role === 'asker' ? empty.rawAskerAudit?.cappedReason : empty.rawAnswerAudit?.cappedReason,
      'empty_turn',
      `${role} blank turn MUST tag cappedReason=empty_turn`
    );

    const shortTxt = runZeroTokenPreGate(makeReq(role, 'hi'));
    assert.ok(shortTxt);
    assert.equal(shortTxt.overallScore, 0, `${role} <3 words MUST score 0`);

    const idk = runZeroTokenPreGate(makeReq(role, role === 'answerer' ? 'idk' : 'asdfg'));
    assert.ok(idk);
    assert.equal(idk.overallScore, 0, `${role} idk/gibberish MUST score 0`);
  }

  // Server-authoritative FSM must crush spoofed 18 pts on an empty turn down to 0
  const manifest = {
    totalRounds: 1,
    schedule: [{ askerUserId: '101', answererUserId: '202', topicId: 'coffee-shop', challengeId: 'clean_classic', challengeTier: 1 }],
  };
  const init = createInitialMatchState({ manifest, seats: ['101', '202'], nowMs: 1000 });
  const askerTurn = applyMatchAction({ state: init, manifest, action: 'advance_phase', callerId: '101', participantIds: ['101', '202'], nowMs: 9000 });
  const spoofedEmpty = applyMatchAction({
    state: askerTurn.state,
    manifest,
    action: 'submit_turn',
    callerId: '101',
    participantIds: ['101', '202'],
    payload: {
      role: 'asker',
      turn: {
        role: 'asker',
        overallScore: 18,
        writeScore: 18,
        speakScore: 0,
        voiceMatchPct: 0,
        wpm: 0,
        writtenText: '',
        transcript: '',
      },
    },
    nowMs: 15000,
  });
  assert.equal(spoofedEmpty.state.askerTurn.overallScore, 0, 'FSM must force blank asker turn to 0');
  assert.equal(spoofedEmpty.state.askerTurn.timedOut, true, 'FSM must mark blank asker turn timedOut=true');

  // Settlement must give 0 Coins & 0 SP when match is completely blank/zero
  const settleSrc = stripComments(fs.readFileSync(path.join(ROOT, 'tgcloud/lib/matchSettlement.js'), 'utf8'));
  assert.ok(settleSrc.includes('isAllEmptyOrSabotage'), 'Settlement must zero Coins AND SP when all turns are empty/sabotage');
  assert.ok(settleSrc.includes('bothBlank = p1Total <= 0 && p2Total <= 0'), 'Settlement must zero both players on 0 vs 0 blank match');

  // ── 4. Verdict Empty State & Concise Non-Technical Copy ───────────────
  assert.equal(formatCappedReasonLabel('empty_turn'), 'No response submitted · 0 pts');
  const emptyAskerAudit = runZeroTokenPreGate(makeReq('asker', ''))!.rawAskerAudit!;
  assert.deepEqual(buildVerdictCriteriaChips('asker', emptyAskerAudit), [], 'Empty turn must not show misleading criteria chips');

  const verdictSrc = stripComments(
    fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/RoundVerdictView.tsx'), 'utf8')
  );
  assert.ok(verdictSrc.includes('No Response'), 'RoundVerdictView must display No Response for empty turns');
  assert.ok(verdictSrc.includes('No Question') && verdictSrc.includes('No Answer'));
  assert.ok(!verdictSrc.includes('Private by default — only scores show unless you share.'));
  assert.ok(!verdictSrc.includes('Read the suggested line aloud to reinforce it.'));

  console.log('verify_v293_tts_and_empty_turns: PASS (mp3Magic=ok, playsinline=ok, emptyTurn=0pts+0coins+0sp, verdictClean=ok)');
}

main();
