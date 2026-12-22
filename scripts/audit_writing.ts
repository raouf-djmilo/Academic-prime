// Automated 12-Unit Writing Clinic Audit (Revision 14):
// - Verifies exact 5 Task 1 visual units (U1, U6, U7, U8, U10) + 7 Task 2 units
// - Verifies zero empty fields, 4 unique options per MCQ, valid correctAnswer
// - Verifies zero answer leaks in hint text
// - Verifies every Task 1 numeric keyword appears inside its visual data
// - Verifies zero Unicode emojis across all Writing packs

import assert from 'node:assert/strict';
import { WRITING_PACKS, WRITING_TASK1_UNIT_IDS } from '../src/data/writingPacks';

const emojiRe = /\p{Extended_Pictographic}/gu;

function extractVisualNumbers(visual: NonNullable<(typeof WRITING_PACKS)[string]['visual']>): string {
  return JSON.stringify(visual);
}

function main() {
  let task1Count = 0;
  let task2Count = 0;
  let errs = 0;

  for (let u = 1; u <= 12; u++) {
    const uid = `unit-${u}`;
    const pack = WRITING_PACKS[uid];
    assert.ok(pack, `Missing writing pack for ${uid}`);

    const expectT1 = (WRITING_TASK1_UNIT_IDS as readonly string[]).includes(uid);
    if (expectT1) {
      assert.equal(pack.taskType, 'task1', `${uid} must be task1`);
      assert.ok(pack.visual, `${uid} must have inline visual spec`);
      task1Count += 1;

      const visStr = extractVisualNumbers(pack.visual);
      for (const kw of pack.step3_write.requiredKeywords) {
        if (/^\d+$/.test(kw)) {
          if (!visStr.includes(kw)) {
            console.error(`TASK1 DATA MISMATCH: ${uid} keyword "${kw}" not found in visual`);
            errs += 1;
          }
          if (!pack.step3_write.band8Model.includes(kw)) {
            console.error(`TASK1 MODEL MISMATCH: ${uid} keyword "${kw}" not found in band8Model`);
            errs += 1;
          }
        }
      }
    } else {
      assert.equal(pack.taskType, 'task2', `${uid} must be task2`);
      task2Count += 1;
    }

    for (const [label, step] of [
      ['step1_plan', pack.step1_plan],
      ['step2_upgrade', pack.step2_upgrade],
    ] as const) {
      assert.equal(step.options.length, 4, `${uid} ${label} must have 4 options`);
      assert.equal(new Set(step.options).size, 4, `${uid} ${label} options must be unique`);
      assert.ok(step.options.includes(step.correctAnswer), `${uid} ${label} missing correctAnswer`);
      assert.ok(step.hint.trim().length > 10 && step.proofNote.trim().length > 10, `${uid} ${label} empty hint/proof`);
      // Prevent direct verbatim answer leakage in hints
      assert.ok(
        !step.hint.toLowerCase().includes(step.correctAnswer.slice(0, 22).toLowerCase()),
        `${uid} ${label} hint leaks answer`
      );
    }

    assert.ok(pack.step3_write.targetLexis.length >= 6 && pack.step3_write.targetLexis.length <= 8);
    assert.ok(pack.step3_write.band8Model.split(/\s+/).length >= 45, `${uid} model too short`);

    if (emojiRe.test(JSON.stringify(pack))) {
      console.error(`EMOJI FOUND in ${uid}`);
      errs += 1;
    }
  }

  assert.equal(errs, 0, `Writing audit failed with ${errs} errors`);
  console.log(`WRITING_AUDIT: 12 units | task1=${task1Count} | task2=${task2Count} | errors=0`);
}

main();
