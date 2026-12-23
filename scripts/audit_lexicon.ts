// Automated IELTS Tiered Lexicon & Dual-Speed Studio Audio Audit (Revision 14.5):
// - Enforces TWO separate metrics:
//     1) TapCoverage >= 98% across non-proper content tokens (Tier 1 + Tier 2)
//     2) UnderlineDensity in [12%, 20%] across all 16 Reading passages (Tier 1 ONLY!)
// - Validates lexicon_uk_tier1.mp3 (+ optional slow sprite when rebuilt) SHA-256 & zero overlaps
// - Validates zero robotic speechSynthesis fallback in playWord / WordTapPopover
// - Validates zero empty fields, defSimpleEn <= 8w, exampleEn <= 12w, Arabic RTL, zero emojis

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import tier1Raw from '../src/data/lexicon_tier1.json';
import tier2Raw from '../src/data/lexicon_tier2.json';
import lexManifestRaw from '../src/data/lexiconAudioManifest.json';
import { READING_PACKS } from '../src/data/readingPacks';
import { READING_EXAM_PASSAGES } from '../src/data/readingExamPassages';
import { GUIDEBOOK_EXTRAS } from '../src/data/guidebookContent';
import { UNIT_MODULES } from '../src/data/ieltsCurriculum';
import { allowGloss, buildSpoilerSet, LexiconEntry, lookupLexiconEntry } from '../src/lib/lexiconEngine';

const ROOT = process.cwd();

const STOP = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'if', 'then', 'than', 'that', 'this', 'these', 'those',
  'to', 'of', 'in', 'on', 'at', 'for', 'from', 'by', 'with', 'as', 'is', 'are', 'was', 'were',
  'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did', 'can', 'could', 'will',
  'would', 'shall', 'should', 'may', 'might', 'must', 'it', 'its', 'they', 'them', 'their',
  'we', 'us', 'our', 'you', 'your', 'he', 'him', 'his', 'she', 'her', 'i', 'me', 'my', 'not',
  'no', 'nor', 'so', 'yet', 'also', 'both', 'each', 'all', 'any', 'some', 'more', 'most', 'many',
  'much', 'such', 'only', 'own', 'same', 'very', 'too', 'just', 'even', 'still', 'already',
  'into', 'onto', 'over', 'under', 'between', 'among', 'through', 'before', 'after', 'while',
  'when', 'where', 'who', 'whom', 'whose', 'which', 'what', 'how', 'why', 'there', 'here',
  'about', 'above', 'below', 'up', 'down', 'out', 'off', 'back', 'one', 'two', 'three', 'four',
  'five', 'six', 'seven', 'eight', 'nine', 'ten', 'twelve', 'fifteen', 'twenty', 'thirty',
  'forty', 'fifty', 'sixty', 'eighty', 'per', 'now', 'often', 'always', 'never', 'sometimes',
  'less', 'least', 'other', 'another', 'every', 'well', 'whether', 'though', 'although',
  'until', 'since', 'because', 'either', 'neither', 'yes', 'true', 'false', 'given',
]);
const PROPER = new Set([
  'tallinn', 'european', 'stockholm', 'hollywood', 'gps', 'mrna', 'ielts', 'friday', 'fridays',
  'july', 'august', 'band', 'uk', 'london', 'cambridge', 'oxford', 'britain', 'british',
  'english', 'october', 'november', 'december', 'january', 'march', 'april', 'june', 'september',
  'monday', 'tuesday', 'wednesday', 'thursday', 'saturday', 'sunday',
]);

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

  // Verify NO robotic speechSynthesis inside WordTapPopover or guideAudioPlayer.playWord*
  const popoverSrc = fs.readFileSync(path.join(ROOT, 'src/components/WordTapPopover.tsx'), 'utf8');
  assert.ok(!/speechSynthesis|speakText/.test(popoverSrc), 'WordTapPopover must NOT call speechSynthesis/speakText');
  const guideSrc = fs.readFileSync(path.join(ROOT, 'src/lib/guideAudioPlayer.ts'), 'utf8');
  const smartIdx = guideSrc.indexOf('public async playWordSmart');
  const playIdx = guideSrc.indexOf('public async play(');
  const wordSlice = guideSrc.slice(smartIdx, playIdx > smartIdx ? playIdx : guideSrc.length);
  assert.ok(!/speechSynthesis|speakText/.test(wordSlice), 'guideAudioPlayer.playWordSmart must NOT fall back to speechSynthesis');

  // Metric 1: TapCoverage >= 98% across ALL non-proper content tokens (Tier 1 + Tier 2)
  const merged = buildMerged();
  const texts: string[] = [];
  for (const p of Object.values(READING_PACKS)) texts.push(...p.paragraphs);
  for (const p of Object.values(READING_EXAM_PASSAGES)) texts.push(...p.paragraphs);
  for (const g of Object.values(GUIDEBOOK_EXTRAS)) texts.push(g.avoidVsUse.avoid, g.avoidVsUse.use);
  for (const u of UNIT_MODULES) for (const v of u.guidebookVocab) texts.push(v.word, v.example);

  let contentTotal = 0;
  let contentCovered = 0;
  const missing = new Map<string, number>();
  for (const t of texts) {
    for (const raw of t.match(/[A-Za-z]{2,}/g) || []) {
      const low = raw.toLowerCase();
      if (low.length <= 2 || STOP.has(low) || PROPER.has(low)) continue;
      contentTotal += 1;
      if (lookupLexiconEntry(low, merged)) contentCovered += 1;
      else missing.set(low, (missing.get(low) || 0) + 1);
    }
  }
  const tapCoveragePct = (contentCovered / Math.max(1, contentTotal)) * 100;

  // Metric 2: UnderlineDensity in [12%, 20%] across ALL 16 Reading passages (Tier 1 ONLY!)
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

  console.log(
    `LEXICON_AUDIT: tier1=${t1Entries.length} (audio=${clips.length}, ${lexManifestRaw.sizeKb} KB, hash=${actualHash}) | tier2=${t2Entries.length} | TapCoverage=${tapCoveragePct.toFixed(1)}% (${contentCovered}/${contentTotal}) | UnderlineDensity=${densityPct.toFixed(1)}% (${underlinedWords}/${totalWords}) | NO_ROBOT_PLAY=OK`
  );
  if (missing.size > 0) {
    console.log('MISSING:', Array.from(missing.entries()).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([w, c]) => `${w}(${c})`).join(', '));
  }
  assert.ok(tapCoveragePct >= 98, `TapCoverage ${tapCoveragePct.toFixed(1)}% < 98% gate!`);
  assert.ok(densityPct >= 12 && densityPct <= 20, `UnderlineDensity ${densityPct.toFixed(1)}% outside [12%, 20%]!`);

  // Spoiler checks
  let spoilerChecks = 0;
  for (const [uid, pack] of Object.entries(READING_PACKS)) {
    for (const q of pack.questions) {
      if (q.type === 'gap_fill') {
        const spoilerSet = buildSpoilerSet(q, merged);
        for (const w of q.correctAnswer.match(/[A-Za-z]{3,}/g) || []) {
          if (lookupLexiconEntry(w, merged)) {
            assert.equal(allowGloss(w, 'practice', spoilerSet, merged), 'ipa_only', `Spoiler leak ${uid} ${q.id} "${w}"`);
            spoilerChecks += 1;
          }
        }
      }
    }
  }
  // Verify u1-r1 blocks "abolish" during Q1 practice, allows in Q2/Q3 & review
  const u1r1 = READING_PACKS['unit-1'].questions[0];
  const u1r2 = READING_PACKS['unit-1'].questions[1];
  assert.equal(allowGloss('abolish', 'practice', buildSpoilerSet(u1r1, merged), merged), 'ipa_only', 'u1-r1 must block abolish');
  assert.equal(allowGloss('abolish', 'practice', buildSpoilerSet(u1r2, merged), merged), 'full', 'u1-r2 must allow abolish');
  assert.equal(allowGloss('abolish', 'review', buildSpoilerSet(u1r1, merged), merged), 'full', 'review must allow abolish');

  // Verify slow sprite manifest when generated
  if (lexManifestRaw.slowAudioUrl && lexManifestRaw.slowHash) {
    const slowPath = path.join(ROOT, 'public', lexManifestRaw.slowAudioUrl.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(slowPath), `Missing slow sprite: ${slowPath}`);
    const sHash = crypto.createHash('sha256').update(fs.readFileSync(slowPath)).digest('hex').slice(0, 8);
    assert.equal(lexManifestRaw.slowHash, sHash, 'slowHash mismatch');
    const sClips = Object.entries((lexManifestRaw.slowClips || {}) as unknown as Record<string, [number, number]>).sort(
      (a, b) => a[1][0] - b[1][0]
    );
    assert.equal(sClips.length, t1Entries.length, 'slowClips must cover all Tier-1 words');
    for (let i = 0; i < sClips.length; i++) {
      assert.ok(sClips[i][1][1] > sClips[i][1][0], `Empty slow clip ${sClips[i][0]}`);
      if (i > 0) assert.ok(sClips[i][1][0] >= sClips[i - 1][1][1], `Slow overlap near ${sClips[i][0]}`);
    }
    console.log(`PASS slow sprite: ${sClips.length} words, ${lexManifestRaw.slowSizeKb} KB, hash=${sHash}`);
  }
  console.log(`PASS spoiler_checks=${spoilerChecks} (incl. u1-r1 abolish)`);
}

main();
