// Automated 12-Unit Checkpoint Mock Balance & Integrity Audit (Revision 16).

import assert from 'node:assert/strict';
import { CHECKPOINT_PACKS } from '../src/data/checkpointPacks';
import type { SkillId } from '../src/types/ielts';

const REQUIRED_SKILLS: SkillId[] = ['listening', 'reading', 'writing', 'speaking'];
const emojiRe = /\p{Extended_Pictographic}/gu;

function main() {
  let total = 0;
  const skillTotals: Record<SkillId, number> = { listening: 0, reading: 0, writing: 0, speaking: 0 };

  for (let u = 1; u <= 12; u++) {
    const uid = `unit-${u}`;
    const qs = CHECKPOINT_PACKS[uid];
    assert.ok(qs, `Missing checkpoint pack: ${uid}`);
    assert.equal(qs.length, 4, `${uid} must have exactly 4 checkpoint questions`);

    const skillsSeen = new Set<SkillId>();
    for (const q of qs) {
      assert.ok(REQUIRED_SKILLS.includes(q.skill), `Invalid skill in ${q.id}`);
      skillsSeen.add(q.skill);
      skillTotals[q.skill] += 1;

      assert.ok(q.options.length >= 3 && q.options.length <= 4, `${q.id} options out of range`);
      assert.equal(new Set(q.options).size, q.options.length, `${q.id} has duplicate options`);
      assert.ok(q.options.includes(q.correctAnswer), `${q.id} correctAnswer missing from options`);
      assert.ok(q.hint && q.hint.trim().length >= 12, `${q.id} missing descriptive hint`);
      assert.ok(q.explanation && q.explanation.trim().length >= 15, `${q.id} missing explanation`);

      // Zero verbatim answer leak in hint (for answers >= 10 chars)
      if (q.correctAnswer.length >= 10) {
        assert.ok(
          !q.hint.toLowerCase().includes(q.correctAnswer.slice(0, 14).toLowerCase()),
          `${q.id} hint leaks answer!`
        );
      }

      assert.ok(!emojiRe.test(JSON.stringify(q)), `Emoji found in ${q.id}`);
      total += 1;
    }

    assert.equal(skillsSeen.size, 4, `${uid} must cover all 4 skills (L/R/W/S)`);
  }

  assert.equal(total, 48, `Expected 48 total checkpoint questions, got ${total}`);
  assert.equal(skillTotals.listening, 12);
  assert.equal(skillTotals.reading, 12);
  assert.equal(skillTotals.writing, 12);
  assert.equal(skillTotals.speaking, 12);

  console.log(`CHECKPOINT_AUDIT: 12 units | total=${total} | L=${skillTotals.listening} R=${skillTotals.reading} W=${skillTotals.writing} S=${skillTotals.speaking} | errors=0`);
}

main();
