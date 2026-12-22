// Automated IELTS Tiered Lexicon & Neural Audio Audit (Revision 12.5):
// - Validates structured JSON files: src/data/lexicon_tier1.json & lexicon_tier2.json
// - Validates the 15% Visual Rule: Tier-1 dotted underline density across Reading passages
// - Validates lexicon_uk_tier1.mp3 integrity + SHA-256 spriteHash + zero clip overlaps
// - Validates zero empty fields, defSimpleEn <= 8w, exampleEn <= 12w, Arabic RTL chars,
//   zero Unicode emojis, zero robotic speechSynthesis fallback in playWord / WordTapPopover,
//   and buildSpoilerSet -> 'ipa_only'.

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import tier1Raw from '../src/data/lexicon_tier1.json';
import tier2Raw from '../src/data/lexicon_tier2.json';
import lexManifestRaw from '../src/data/lexiconAudioManifest.json';
import { READING_PACKS } from '../src/data/readingPacks';
import { READING_EXAM_PASSAGES } from '../src/data/readingExamPassages';
import { allowGloss, buildSpoilerSet, LexiconEntry, lookupLexiconEntry } from '../src/lib/lexiconEngine';

const ROOT = process.cwd();

function buildMerged(): Record<string, LexiconEntry> {
  const out: Record<string, LexiconEntry> = {};
  for (const [k, v] of Object.entries(tier2Raw as Record<string, Omit<LexiconEntry, 'tier'>>)) {
    out[k] = { ...v, tier: 2 };
  }
  for (const [k, v] of Object.entries(tier1Raw as Record<string, Omit<LexiconEntry, 'tier'>>)) {
    out[k] = { ...v, tier: 1 };
  }
  return out;
}

function main() {
  const t1Entries = Object.values(tier1Raw as Record<string, LexiconEntry>);
  const t2Entries = Object.values(tier2Raw as Record<string, LexiconEntry>);
  assert.ok(t1Entries.length >= 200 && t1Entries.length <= 260, `Tier-1 count out of range: ${t1Entries.length}`);

  const arabicRe = /[\u0600-\u06FF]/;
  const emojiRe = /\p{Extended_Pictographic}/gu;
  let errs = 0;

  for (const e of t1Entries) {
    const defW = e.defSimpleEn.trim().split(/\s+/).filter(Boolean).length;
    const exW = (e.exampleEn || '').trim().split(/\s+/).filter(Boolean).length;
    if (!e.lemma || !e.pos || !e.ipa || !e.defSimpleEn || !e.exampleEn || !e.glossAr) {
      console.error(`TIER1 EMPTY FIELD: ${e.lemma}`);
      errs += 1;
    }
    if (defW > 8 || exW > 12) {
      console.error(`TIER1 TOO LONG: ${e.lemma} (def=${defW}w, ex=${exW}w)`);
      errs += 1;
    }
    if (!arabicRe.test(e.glossAr)) {
      console.error(`TIER1 NO ARABIC: ${e.lemma}`);
      errs += 1;
    }
    if (emojiRe.test(`${e.defSimpleEn} ${e.exampleEn || ''} ${e.glossAr}`)) {
      console.error(`TIER1 EMOJI: ${e.lemma}`);
      errs += 1;
    }
  }
  for (const e of t2Entries) {
    if (e.lemma in (tier1Raw as Record<string, unknown>)) {
      console.error(`DUPLICATE ACROSS TIERS: ${e.lemma}`);
      errs += 1;
    }
    if (!e.lemma || !e.pos || !e.ipa || !e.defSimpleEn || !e.glossAr || !arabicRe.test(e.glossAr)) {
      console.error(`TIER2 INVALID: ${e.lemma}`);
      errs += 1;
    }
  }
  assert.equal(errs, 0, `Lexicon JSON validation failed with ${errs} errors`);

  // Verify real neural MP3 sprite matches every Tier-1 word
  const mp3Path = path.join(ROOT, 'public', lexManifestRaw.audioUrl.replace(/^\.\//, ''));
  assert.ok(fs.existsSync(mp3Path), `Missing lexicon sprite: ${mp3Path}`);
  const actualHash = crypto.createHash('sha256').update(fs.readFileSync(mp3Path)).digest('hex').slice(0, 8);
  assert.equal(lexManifestRaw.spriteHash, actualHash, 'lexicon spriteHash mismatch');

  const clips = Object.entries(lexManifestRaw.clips as unknown as Record<string, [number, number]>).sort(
    (a, b) => a[1][0] - b[1][0]
  );
  for (let i = 0; i < clips.length; i++) {
    assert.ok(clips[i][1][1] > clips[i][1][0], `Empty clip for ${clips[i][0]}`);
    if (i > 0) assert.ok(clips[i][1][0] >= clips[i - 1][1][1], `Overlap near ${clips[i][0]}`);
  }
  for (const e of t1Entries) {
    assert.ok(e.lemma in lexManifestRaw.clips, `Missing neural audio clip for Tier-1 word: ${e.lemma}`);
  }

  // Verify NO robotic speechSynthesis inside WordTapPopover or guideAudioPlayer.playWord
  const popoverSrc = fs.readFileSync(path.join(ROOT, 'src/components/WordTapPopover.tsx'), 'utf8');
  assert.ok(!/speechSynthesis|speakText/.test(popoverSrc), 'WordTapPopover must NOT call speechSynthesis/speakText');
  const guideSrc = fs.readFileSync(path.join(ROOT, 'src/lib/guideAudioPlayer.ts'), 'utf8');
  const playWordSlice = guideSrc.slice(guideSrc.indexOf('public async playWord'));
  assert.ok(!/speechSynthesis|speakText/.test(playWordSlice), 'guideAudioPlayer.playWord must NOT fall back to speechSynthesis');

  // Verify 15% Visual Rule (Tier-1 underline density across ALL 16 Reading passages)
  const merged = buildMerged();
  let totalWords = 0;
  let underlinedWords = 0;
  const passages = [...Object.values(READING_PACKS), ...Object.values(READING_EXAM_PASSAGES)];
  for (const p of passages) {
    const words = p.paragraphs.join(' ').match(/[A-Za-z]+/g) || [];
    totalWords += words.length;
    for (const w of words) {
      const hit = lookupLexiconEntry(w, merged);
      if (hit?.tier === 1) underlinedWords += 1;
    }
  }
  const densityPct = (underlinedWords / Math.max(1, totalWords)) * 100;
  assert.ok(
    densityPct >= 10 && densityPct <= 24,
    `Tier-1 underline density ${densityPct.toFixed(1)}% outside 10%-24% calm reading target`
  );

  // Spoiler protection check on real Reading gap_fill questions
  let spoilerChecks = 0;
  for (const [uid, pack] of Object.entries(READING_PACKS)) {
    for (const q of pack.questions) {
      if (q.type === 'gap_fill') {
        const spoilerSet = buildSpoilerSet(q, merged);
        for (const w of q.correctAnswer.match(/[A-Za-z]{3,}/g) || []) {
          if (lookupLexiconEntry(w, merged)) {
            const access = allowGloss(w, 'practice', spoilerSet, merged);
            assert.equal(access, 'ipa_only', `Spoiler leak in ${uid} ${q.id} word "${w}"`);
            spoilerChecks += 1;
          }
        }
      }
    }
  }

  console.log(
    `LEXICON_AUDIT: tier1=${t1Entries.length} (audio=${clips.length}, ${lexManifestRaw.sizeKb} KB, hash=${actualHash}) | tier2=${t2Entries.length} | underline_density=${densityPct.toFixed(1)}% (${underlinedWords}/${totalWords}) | spoiler_checks=${spoilerChecks} | NO_ROBOT_PLAY=OK`
  );
}

main();
