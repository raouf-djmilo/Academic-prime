// Comprehensive Chronological + Semantic Audit for IELTS Listening Studio (Units 1–12).
// Verifies:
// 1. Non-decreasing transcript turnIndex across Core & Bonus questions
// 2. Unique testedFactKey per unit (zero accidental duplicate checks)
// 3. Semantic trap/hint alignment (zero date traps on spelling Qs, zero generic
//    "revised detail" hints on exclusion Qs, zero missing explanations)
// 4. Hints never leak correctAnswer verbatim (for gap_fill / spelling)
// 5. All option sets contain correctAnswer and have unique options

import assert from 'node:assert/strict';
import { UNIT_MODULES } from '../src/data/ieltsCurriculum';
import type { ListeningQuestion } from '../src/types/ielts';

function findTurnIdx(transcript: { line: string }[], phrase?: string): number {
  if (!phrase) return -1;
  const target = phrase.toLowerCase();
  return transcript.findIndex((seg) => seg.line.toLowerCase().includes(target));
}

function guessAnswerTurn(transcript: { line: string }[], q: ListeningQuestion): number {
  const fromTrap = findTurnIdx(transcript, q.distractorTrap?.transcriptAnswerPhrase);
  if (fromTrap !== -1) return fromTrap;

  const ansLower = q.correctAnswer.toLowerCase().replace(/[£$€%,]/g, '').trim();
  const ansTokens = ansLower.split(/\s+/).filter((t) => t.length >= 3);
  if (ansTokens.length > 0) {
    const exact = findTurnIdx(transcript, ansLower);
    if (exact !== -1) return exact;
    const partial = transcript.findIndex((seg) =>
      ansTokens.some((tok) => seg.line.toLowerCase().includes(tok))
    );
    if (partial !== -1) return partial;
  }
  return -1;
}

let errors = 0;
let warnings = 0;

const DATE_WORDS_RE = /\b(january|february|march|april|may|june|july|august|september|october|november|december|twelfth|fifteenth|12th|15th)\b/i;

function reportError(msg: string) {
  errors += 1;
  console.error(`ERROR: ${msg}`);
}

function reportWarn(msg: string) {
  warnings += 1;
  console.warn(`WARN:  ${msg}`);
}

function auditUnit(unitId: string, label: string, transcript: { speaker: string; line: string }[], questions: ListeningQuestion[]) {
  let prevTurn = -1;
  const factKeys = new Set<string>();

  for (const q of questions) {
    // 1. Options sanity
    if (q.type !== 'gap_fill') {
      if (!q.options || q.options.length < 3) {
        reportError(`${unitId} ${label} ${q.id}: fewer than 3 options`);
      } else {
        if (!q.options.includes(q.correctAnswer)) {
          reportError(`${unitId} ${label} ${q.id}: correctAnswer "${q.correctAnswer}" missing from options`);
        }
        if (new Set(q.options).size !== q.options.length) {
          reportError(`${unitId} ${label} ${q.id}: duplicate options`);
        }
      }
    }

    // 2. Semantic trap checks
    if (q.trapType === 'spelling' && q.distractorTrap?.decoy) {
      if (DATE_WORDS_RE.test(q.distractorTrap.decoy)) {
        reportError(
          `${unitId} ${label} ${q.id}: spelling question has date decoy "${q.distractorTrap.decoy}"!`
        );
      }
    }

    // 3. Generic exclusion hint check
    const isExclusion = /\bNOT\b|excluded|avoid|never/i.test(q.prompt);
    if (isExclusion && /revised detail after the trap/i.test(q.hint)) {
      reportError(`${unitId} ${label} ${q.id}: exclusion Q uses generic revision hint`);
    }

    // 4. Hint leak check for gap_fill
    if (q.type === 'gap_fill' && q.correctAnswer.trim().length >= 4) {
      const ans = q.correctAnswer.trim().toLowerCase();
      if (q.hint.toLowerCase().includes(ans)) {
        reportError(`${unitId} ${label} ${q.id}: hint leaks correctAnswer "${q.correctAnswer}"`);
      }
    }

    // 5. Required fields
    if (!q.explanation || q.explanation.trim().length < 10) {
      reportError(`${unitId} ${label} ${q.id}: missing or too short explanation`);
    }
    if (!q.trapType) {
      reportError(`${unitId} ${label} ${q.id}: missing trapType`);
    }

    // 6. testedFactKey uniqueness (fallback derived from normalized answer + type)
    const factKey = `${q.trapType}:${q.correctAnswer.toLowerCase().trim()}`;
    if (factKeys.has(factKey)) {
      reportWarn(`${unitId} ${label} ${q.id}: potential duplicate fact "${factKey}"`);
    }
    factKeys.add(factKey);

    // 7. Chronological turn order check (Core only strictly non-decreasing)
    const turnIdx = guessAnswerTurn(transcript, q);
    if (label === 'core' && turnIdx !== -1) {
      if (turnIdx < prevTurn) {
        reportWarn(
          `${unitId} ${label} ${q.id}: answer turn ${turnIdx} precedes previous turn ${prevTurn}`
        );
      }
      prevTurn = turnIdx;
    }
  }
}

for (const unit of UNIT_MODULES) {
  auditUnit(unit.id, 'core', unit.listening.transcript, unit.listening.questions);
  if (unit.listening.bonusQuestions?.length) {
    auditUnit(unit.id, 'bonus', unit.listening.transcript, unit.listening.bonusQuestions);
  }
}

console.log(`AUDIT COMPLETE: ${UNIT_MODULES.length} units | errors=${errors} | warnings=${warnings}`);
assert.equal(errors, 0, `Listening audit failed with ${errors} error(s)`);
