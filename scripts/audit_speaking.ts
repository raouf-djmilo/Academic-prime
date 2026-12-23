// Automated 12-Unit Speaking Arena & Examiner Audio Audit (Revision 15).

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { SPEAKING_PACKS } from '../src/data/speakingPacks';
import manifestRaw from '../src/data/examinerAudioManifest.json';

const ROOT = process.cwd();
const emojiRe = /\p{Extended_Pictographic}/gu;

function main() {
  let count = 0;
  for (let u = 1; u <= 12; u++) {
    const uid = `unit-${u}`;
    const pack = SPEAKING_PACKS[uid];
    assert.ok(pack, `Missing speaking pack: ${uid}`);
    assert.equal(pack.step1_upgrade.options.length, 4);
    assert.equal(new Set(pack.step1_upgrade.options).size, 4);
    assert.ok(pack.step1_upgrade.options.includes(pack.step1_upgrade.correctAnswer));
    assert.ok(!pack.step1_upgrade.hint.toLowerCase().includes(pack.step1_upgrade.correctAnswer.slice(0, 22).toLowerCase()));
    assert.equal(pack.step2_lexis.length, 4);
    assert.ok(pack.modelAnswer.split(/\s+/).length >= 25);
    assert.ok(!emojiRe.test(JSON.stringify(pack)), `Emoji found in ${uid}`);

    const entry = (manifestRaw as unknown as Record<string, { audioUrl: string; spriteHash: string; clips: { prompt: [number, number]; model: [number, number] } }>)[uid];
    assert.ok(entry, `Missing examiner audio manifest for ${uid}`);
    const filePath = path.join(ROOT, 'public', entry.audioUrl.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(filePath), `Missing examiner MP3: ${filePath}`);
    const h8 = crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex').slice(0, 8);
    assert.equal(entry.spriteHash, h8, `Hash mismatch for ${uid}`);
    assert.ok(entry.clips.prompt[1] > entry.clips.prompt[0]);
    assert.ok(entry.clips.model[1] > entry.clips.model[0]);
    assert.ok(entry.clips.model[0] >= entry.clips.prompt[1]);
    count += 1;
  }

  // Ensure Simulate mic is NOT exposed inside executable SpeakingArenaView.tsx code
  const viewCode = fs
    .readFileSync(path.join(ROOT, 'src/components/SpeakingArenaView.tsx'), 'utf8')
    .replace(/\/\/.*$/gm, '')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
  assert.ok(!/Simulate mic|Demo Mic|speechSynthesis/i.test(viewCode), 'SpeakingArenaView must NOT contain Simulate mic or speechSynthesis');

  console.log(`SPEAKING_AUDIT: ${count} units | examiner_sprites=12 | errors=0`);
}

main();
