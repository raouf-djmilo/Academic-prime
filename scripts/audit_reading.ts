// Full Architectural Audit for IELTS Reading Lab (Units 1–12, Core + Bonus + VocabSpots).
// Enforces:
// 1. Exact technique alignment per unit (U1 TFNG, U2 Headings, U3 Summary 1w, U4 YNNG,
//    U5 Cause/Effect, U6 Paraphrase, U7 Sentence <=2w, U8 Locating Info, U9 Tone/Inference,
//    U10 Fact vs Opinion, U11 Short Answer <=3w, U12 Paragraph Match)
// 2. Verbatim evidence.quote exists inside paragraphs[paraId] (normalized whitespace/case)
// 3. Chronological order (A <= B <= C) on sequential units (U1, U3, U4, U5, U7, U11)
//    while permitting non-sequential order on U2, U8, U12
// 4. Zero duplicate testedFactKey across Core + Bonus per unit
// 5. Zero answer leaks inside hint (for gap_fill)
// 6. Every NOT GIVEN item has non-empty nearestPara + missingDetailNote
// 7. Every vocabSpot.word exists in passage, EN def <= 8 words, non-empty Arabic gloss

import assert from 'node:assert/strict';
import { UNIT_MODULES } from '../src/data/ieltsCurriculum';
import { READING_EXAM_PASSAGES } from '../src/data/readingExamPassages';
import { countIeltsWords } from '../src/lib/listeningGrader';
import { computeFleschKincaid } from '../src/lib/readingAnalytics';
import type { ReadingLesson, ReadingQuestion } from '../src/types/ielts';

const SEQUENTIAL_UNITS = new Set(['unit-1', 'unit-3', 'unit-4', 'unit-5', 'unit-7', 'unit-11']);
const PARA_ORDER: Record<'A' | 'B' | 'C' | 'D' | 'E', number> = { A: 0, B: 1, C: 2, D: 3, E: 4 };

const EXPECTED_CORE_TYPE: Record<string, ReadingQuestion['type']> = {
  'unit-1': 'tfng',
  'unit-2': 'mcq',
  'unit-3': 'gap_fill',
  'unit-4': 'ynng',
  'unit-5': 'mcq',
  'unit-6': 'mcq',
  'unit-7': 'gap_fill',
  'unit-8': 'paragraph_pick',
  'unit-9': 'mcq',
  'unit-10': 'fact_opinion',
  'unit-11': 'gap_fill',
  'unit-12': 'paragraph_pick',
};

const MAX_WORDS_BY_LIMIT: Record<string, number> = {
  'ONE WORD ONLY': 1,
  'ONE NUMBER ONLY': 1,
  'NO MORE THAN TWO WORDS': 2,
  'NO MORE THAN THREE WORDS': 3,
};

const SPOILER_LABEL_RE = /\(ng\)|not\s+given|missing\s+(info|detail|claim)|true\s+vs\s+false|\bflip\b/i;

function normWs(str: string): string {
  return str.toLowerCase().replace(/\s+/g, ' ').trim();
}

let errors = 0;
let totalCore = 0;
let totalBonus = 0;
let totalVocab = 0;

function err(msg: string) {
  errors += 1;
  console.error(`ERROR: ${msg}`);
}

for (const unit of UNIT_MODULES) {
  const r = unit.reading;
  const paras = r.labeledParagraphs || [];
  if (paras.length !== 3) err(`${unit.id}: expected 3 labeled paragraphs, got ${paras.length}`);

  const paraMap = new Map<string, string>();
  for (const p of paras) paraMap.set(p.label, p.text);
  const fullTextNorm = normWs(paras.map((p) => p.text).join(' '));

  const seenFacts = new Set<string>();
  const expectedType = EXPECTED_CORE_TYPE[unit.id];

  // Check Core chronological order & technique match
  let prevParaOrder = -1;
  for (const q of r.questions) {
    totalCore += 1;
    if (expectedType && q.type !== expectedType) {
      err(`${unit.id} core ${q.id}: expected type ${expectedType}, got ${q.type}`);
    }
    if (!q.trapType) err(`${unit.id} core ${q.id}: missing trapType`);
    if (!q.testedFactKey) err(`${unit.id} core ${q.id}: missing testedFactKey`);
    else if (seenFacts.has(q.testedFactKey)) {
      err(`${unit.id} core ${q.id}: duplicate testedFactKey "${q.testedFactKey}"`);
    } else {
      seenFacts.add(q.testedFactKey);
    }

    if (SEQUENTIAL_UNITS.has(unit.id) && q.evidence?.paragraph) {
      const ord = PARA_ORDER[q.evidence.paragraph];
      if (ord < prevParaOrder) {
        err(`${unit.id} core ${q.id}: non-chronological para ${q.evidence.paragraph} after idx ${prevParaOrder}`);
      }
      prevParaOrder = ord;
    }

    validateQuestion(unit.id, 'core', q, paraMap);
  }

  // Check Bonus uniqueness & validity
  const bonus = r.bonusQuestions || [];
  if (bonus.length < 3) err(`${unit.id}: expected >=3 bonus reading questions, got ${bonus.length}`);
  for (const q of bonus) {
    totalBonus += 1;
    if (!q.trapType) err(`${unit.id} bonus ${q.id}: missing trapType`);
    if (!q.testedFactKey) err(`${unit.id} bonus ${q.id}: missing testedFactKey`);
    else if (seenFacts.has(q.testedFactKey)) {
      err(`${unit.id} bonus ${q.id}: duplicate testedFactKey "${q.testedFactKey}"`);
    } else {
      seenFacts.add(q.testedFactKey);
    }
    validateQuestion(unit.id, 'bonus', q, paraMap);
  }

  // Check vocabSpots
  const spots = r.vocabSpots || [];
  if (spots.length < 2) err(`${unit.id}: expected >=2 vocabSpots, got ${spots.length}`);
  for (const spot of spots) {
    totalVocab += 1;
    if (!fullTextNorm.includes(normWs(spot.word))) {
      err(`${unit.id} vocabSpot "${spot.word}": not found verbatim in passage`);
    }
    const enWords = spot.meaningEn.trim().split(/\s+/).filter(Boolean).length;
    if (enWords > 8) {
      err(`${unit.id} vocabSpot "${spot.word}": EN def too long (${enWords} words > 8): "${spot.meaningEn}"`);
    }
    if (!spot.meaningAr || !/[\u0600-\u06FF]/.test(spot.meaningAr)) {
      err(`${unit.id} vocabSpot "${spot.word}": missing RTL Arabic gloss`);
    }
  }
}

function checkFocusSpoiler(unitId: string, setLabel: string, q: ReadingQuestion) {
  if (q.focusLabel && SPOILER_LABEL_RE.test(q.focusLabel)) {
    err(`${unitId} ${setLabel} ${q.id}: focusLabel "${q.focusLabel}" leaks the answer type!`);
  }
}

function validateQuestion(
  unitId: string,
  setLabel: string,
  q: ReadingQuestion,
  paraMap: Map<string, string>
) {
  const isNG = q.correctAnswer === 'NOT GIVEN';

  if (q.type !== 'gap_fill') {
    if (!q.options || q.options.length < 2) {
      err(`${unitId} ${setLabel} ${q.id}: insufficient options`);
    } else {
      if (!q.options.includes(q.correctAnswer)) {
        err(`${unitId} ${setLabel} ${q.id}: correctAnswer "${q.correctAnswer}" missing from options`);
      }
      if (new Set(q.options).size !== q.options.length) {
        err(`${unitId} ${setLabel} ${q.id}: duplicate options`);
      }
    }
  } else {
    if (q.wordLimit && MAX_WORDS_BY_LIMIT[q.wordLimit] !== undefined) {
      const wc = countIeltsWords(q.correctAnswer);
      if (wc > MAX_WORDS_BY_LIMIT[q.wordLimit]) {
        err(`${unitId} ${setLabel} ${q.id}: answer "${q.correctAnswer}" has ${wc} words > ${q.wordLimit}`);
      }
    }
    if (q.hint && q.correctAnswer.length >= 4 && q.hint.toLowerCase().includes(q.correctAnswer.toLowerCase())) {
      err(`${unitId} ${setLabel} ${q.id}: hint leaks correctAnswer "${q.correctAnswer}"`);
    }
  }

  if (isNG) {
    if (!q.nearestPara) err(`${unitId} ${setLabel} ${q.id}: NOT GIVEN missing nearestPara`);
    if (!q.missingDetailNote || q.missingDetailNote.trim().length < 10) {
      err(`${unitId} ${setLabel} ${q.id}: NOT GIVEN missing missingDetailNote`);
    }
  } else {
    const pLabel = q.evidence?.paragraph;
    const quote = q.evidence?.quote;
    if (!pLabel || !quote) {
      err(`${unitId} ${setLabel} ${q.id}: non-NG question missing evidence.paragraph or evidence.quote`);
    } else {
      const pText = paraMap.get(pLabel) || '';
      if (!normWs(pText).includes(normWs(quote))) {
        err(`${unitId} ${setLabel} ${q.id}: evidence quote NOT found verbatim in Para ${pLabel}: "${quote}"`);
      }
    }
  }

  if (!q.explanation || q.explanation.trim().length < 10) {
    err(`${unitId} ${setLabel} ${q.id}: missing explanation`);
  }
  checkFocusSpoiler(unitId, setLabel, q);
}

// Audit lazy-loaded Passage B (Exam Long A–E, U1–U4) + FKGL readability printout
let totalExamLong = 0;
for (const [unitId, longReading] of Object.entries(READING_EXAM_PASSAGES)) {
  const paras = longReading.labeledParagraphs || [];
  if (paras.length !== 5) err(`${unitId} PassageB: expected 5 paragraphs (A–E), got ${paras.length}`);
  const paraMap = new Map<string, string>();
  for (const p of paras) paraMap.set(p.label, p.text);
  const fullText = paras.map((p) => p.text).join(' ');
  const fkShort = computeFleschKincaid(
    (UNIT_MODULES.find((u) => u.id === unitId)?.reading.paragraphs || []).join(' ')
  );
  const fkLong = computeFleschKincaid(fullText);
  const seen = new Set<string>();
  for (const q of longReading.questions) {
    totalExamLong += 1;
    if (q.testedFactKey) {
      if (seen.has(q.testedFactKey)) err(`${unitId} PassageB ${q.id}: duplicate testedFactKey`);
      seen.add(q.testedFactKey);
    }
    validateQuestion(unitId, 'passageB', q, paraMap);
  }
  console.log(`FKGL ${unitId}: PassageA=${fkShort} | PassageB=${fkLong} (${longReading.wordCount}w, ${longReading.questions.length} Qs)`);
}

console.log(
  `READING AUDIT COMPLETE: ${UNIT_MODULES.length} units | core=${totalCore} | bonus=${totalBonus} | vocab=${totalVocab} | passageB=${totalExamLong} | errors=${errors}`
);
assert.equal(errors, 0, `Reading audit failed with ${errors} error(s)`);
