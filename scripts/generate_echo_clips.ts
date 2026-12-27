/**
 * EchoArena Batch Audio Generator (72 M4A clips: 36 US + 36 UK)
 *
 * Implements all iOS/AirPods & Audio-Only engineering safeguards:
 *  - Gemini TTS (gemini-3.8-flash-lite-tts via v1beta audioAi client)
 *  - Keeps 150ms clean silence at start AND 150ms at end (never trims to 0.00s)
 *  - Deterministic RMS+Peak linear gain normalization (target -18 dB mean, -1.5 dB peak ceiling)
 *    — avoids ffmpeg EBU R128 loudnorm failure on short <3s clips
 *  - Encodes AAC 48kbps Mono M4A with mandatory -movflags +faststart
 *  - Optional L5 ambient noise bed (-23 dB relative to speech, low-pass < 1.5 kHz, fade 200ms)
 *  - Automated QC Gate (duration 1.5s–6.8s, size >= 6 KB, mean volume -30 dB to -10 dB)
 *  - Split Manifest output:
 *      clips-public.json  -> Client-safe, ZERO sentence text
 *      clips-private.json -> Server-only (EchoRoomDO & workers/vox-audit)
 *
 * Usage:
 *   GEMINI_API_KEY=... npx tsx scripts/generate_echo_clips.ts --only s01-us,s01-uk,s27-us
 *   GEMINI_API_KEY=... npx tsx scripts/generate_echo_clips.ts --ambient-bed path/to/cafe_no_speech.wav
 *   npx tsx scripts/generate_echo_clips.ts --dry-run
 */

import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { GoogleGenAI } from '@google/genai';

const execFileAsync = promisify(execFile);

interface SentenceSpec {
  sentenceId: string;
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
  hardWords: string[];
  targetPhonemes: string[];
  topic: string;
  ambient: boolean;
}

type Accent = 'US' | 'UK';

interface PublicClipEntry {
  clipId: string;
  sentenceId: string;
  audioUrl: string;
  accent: Accent;
  level: 1 | 2 | 3 | 4 | 5 | 6;
  durationSec: number;
  sizeBytes: number;
  ambient: boolean;
}

interface PrivateClipEntry extends PublicClipEntry {
  r2Key: string;
  text: string;
  hardWords: string[];
  targetPhonemes: string[];
  topic: string;
  voice: string;
}

interface VolumeStats {
  meanDb: number;
  maxDb: number;
}

const VERSION = 'v1';
const BASE_PATH = `/echo/${VERSION}`;
const OUT_DIR = resolve(process.cwd(), 'scripts/out/echo', VERSION);
const TMP_DIR = join(OUT_DIR, '_tmp');
const SENTENCES_FILE = resolve(process.cwd(), 'scripts/echo_sentences_36.json');

const US_VOICES = ['Kore', 'Puck', 'Fenrir', 'Zephyr'];
const UK_VOICES = ['Charon', 'Kore', 'Zephyr', 'Puck'];

function parseArgs() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const force = args.includes('--force');
  const onlyIdx = args.indexOf('--only');
  const onlyIds =
    onlyIdx >= 0 && args[onlyIdx + 1]
      ? new Set(
          args[onlyIdx + 1]
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        )
      : null;
  const ambientIdx = args.indexOf('--ambient-bed');
  const ambientBed = ambientIdx >= 0 && args[ambientIdx + 1] ? resolve(args[ambientIdx + 1]) : null;
  const r2BaseIdx = args.indexOf('--r2-base');
  const r2Base =
    r2BaseIdx >= 0 && args[r2BaseIdx + 1]
      ? args[r2BaseIdx + 1].trim().replace(/\/+$/, '')
      : (process.env.VITE_ECHO_AUDIO_BASE_URL || 'https://cdn.example.com').replace(/\/+$/, '');
  return { dryRun, force, onlyIds, ambientBed, r2Base };
}

function createAudioClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Missing GEMINI_API_KEY environment variable.');
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function buildStylePrompt(level: number, accent: Accent): string {
  const accentLabel =
    accent === 'UK' ? 'Natural modern British English (RP/Southern UK)' : 'Natural General American English';
  if (level <= 2) {
    return `${accentLabel}. Crisp, friendly studio speaker. Clear final -ed and -s consonants. Relaxed conversational pace.`;
  }
  if (level <= 4) {
    return `${accentLabel}. Natural connected speech with smooth linking and authentic sentence stress. Normal everyday pace.`;
  }
  if (level === 5) {
    return `${accentLabel}. Confident, clear real-world speaker at brisk natural pace. Distinct consonants.`;
  }
  return `${accentLabel}. Expressive, fluent native speaker with strong intonation and lively natural pace.`;
}

async function synthesizeToWav(
  audioAi: GoogleGenAI,
  text: string,
  accent: Accent,
  voice: string,
  level: number,
  wavPath: string
): Promise<void> {
  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.8-flash-lite-tts',
    input: [
      {
        type: 'text',
        text,
        annotations: [
          {
            type: 'speech_metadata',
            style: buildStylePrompt(level, accent),
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          language: accent === 'UK' ? 'en-GB' : 'en-US',
          voice,
        },
      ],
    },
    store: false,
  });

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('Gemini TTS returned no output_audio data.');
  }
  writeFileSync(wavPath, Buffer.from(audio.data, 'base64'));
}

async function probeDurationSec(filePath: string): Promise<number> {
  const { stdout } = await execFileAsync('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'default=noprint_wrappers=1:nokey=1',
    filePath,
  ]);
  const val = Number.parseFloat(stdout.trim());
  return Number.isFinite(val) ? val : 0;
}

async function measureMeanVolumeDb(filePath: string): Promise<number> {
  const { stderr } = await execFileAsync('ffmpeg', [
    '-hide_banner',
    '-i',
    filePath,
    '-af',
    'volumedetect',
    '-f',
    'null',
    '-',
  ]);
  const match = /mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/.exec(stderr);
  return match ? Number.parseFloat(match[1]) : -99;
}

async function measureVolumeStats(filePath: string, preFilter?: string): Promise<VolumeStats> {
  const args = ['-hide_banner', '-i', filePath];
  if (preFilter) {
    args.push('-af', `${preFilter},volumedetect`);
  } else {
    args.push('-af', 'volumedetect');
  }
  args.push('-f', 'null', '-');
  const { stderr } = await execFileAsync('ffmpeg', args);
  const meanMatch = /mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/.exec(stderr);
  const maxMatch = /max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/.exec(stderr);
  return {
    meanDb: meanMatch ? Number.parseFloat(meanMatch[1]) : -99,
    maxDb: maxMatch ? Number.parseFloat(maxMatch[1]) : -99,
  };
}

async function normalizeWavToM4a(
  inputWav: string,
  outputM4a: string,
  ambientBed: string | null,
  mixAmbient: boolean
): Promise<void> {
  // Step 1: Gentle edge trim (keeps buffer), then ALWAYS pad 150ms head + 150ms tail for iOS/AirPods wake-up.
  const trimFilter =
    'silenceremove=start_periods=1:start_silence=0.10:start_threshold=-50dB,' +
    'areverse,silenceremove=start_periods=1:start_silence=0.10:start_threshold=-50dB,areverse';
  const paddedFilter = `${trimFilter},adelay=150|150,apad=pad_dur=0.15`;

  // Step 2: Measure trimmed speech loudness (exact RMS & peak — reliable on <3s clips).
  const stats = await measureVolumeStats(inputWav, trimFilter);
  const targetMeanDb = -18.0;
  const maxPeakDb = -1.5;
  const rawGainDb = Math.min(targetMeanDb - stats.meanDb, maxPeakDb - stats.maxDb);
  const gainDb = Math.max(-12, Math.min(12, rawGainDb));

  // Step 3: Apply linear gain + soft -1.5 dB ceiling limiter (preserves -s / -ed transients without clipping).
  const speechFilter = `${paddedFilter},volume=${gainDb.toFixed(2)}dB,alimiter=limit=0.84:level=disabled`;

  if (mixAmbient && ambientBed && existsSync(ambientBed)) {
    // Measure speech duration & RMS so ambient bed sits strictly -23 dB below speech, low-passed < 1.5 kHz.
    const tmpSpeech = `${inputWav}.norm.wav`;
    await execFileAsync('ffmpeg', ['-y', '-hide_banner', '-i', inputWav, '-af', speechFilter, '-ar', '24000', '-ac', '1', tmpSpeech]);
    const dur = await probeDurationSec(tmpSpeech);
    const speechDb = await measureMeanVolumeDb(tmpSpeech);
    const bedDb = await measureMeanVolumeDb(ambientBed);
    const desiredBedDb = speechDb - 23; // within -22 to -24 dB relative to speech
    const gainDb = Math.max(-40, Math.min(6, desiredBedDb - bedDb));
    const fadeOutStart = Math.max(0.2, dur - 0.2);

    const filterComplex =
      `[1:a]lowpass=f=1500,volume=${gainDb.toFixed(1)}dB,` +
      `afade=t=in:st=0:d=0.2,afade=t=out:st=${fadeOutStart.toFixed(3)}:d=0.2,atrim=0:${dur.toFixed(3)}[bed];` +
      `[0:a][bed]amix=inputs=2:duration=first:normalize=0[out]`;

    await execFileAsync('ffmpeg', [
      '-y',
      '-hide_banner',
      '-i',
      tmpSpeech,
      '-stream_loop',
      '-1',
      '-i',
      ambientBed,
      '-filter_complex',
      filterComplex,
      '-map',
      '[out]',
      '-ac',
      '1',
      '-ar',
      '24000',
      '-c:a',
      'aac',
      '-b:a',
      '48k',
      '-movflags',
      '+faststart',
      outputM4a,
    ]);
    try {
      unlinkSync(tmpSpeech);
    } catch {
      // ignore cleanup error
    }
    return;
  }

  // Encode exact normalized speech -> AAC 48kbps Mono M4A + faststart
  await execFileAsync('ffmpeg', [
    '-y',
    '-hide_banner',
    '-i',
    inputWav,
    '-af',
    speechFilter,
    '-ac',
    '1',
    '-ar',
    '24000',
    '-c:a',
    'aac',
    '-b:a',
    '48k',
    '-movflags',
    '+faststart',
    outputM4a,
  ]);
}

async function qcCheckClip(m4aPath: string): Promise<{ ok: boolean; durationSec: number; sizeBytes: number; meanDb: number; maxDb: number; reason?: string }> {
  const sizeBytes = statSync(m4aPath).size;
  const durationSec = await probeDurationSec(m4aPath);
  const { meanDb, maxDb } = await measureVolumeStats(m4aPath);

  if (sizeBytes < 6144) {
    return { ok: false, durationSec, sizeBytes, meanDb, maxDb, reason: `size too small (${sizeBytes}B)` };
  }
  if (durationSec < 1.5 || durationSec > 6.8) {
    return { ok: false, durationSec, sizeBytes, meanDb, maxDb, reason: `duration out of bounds (${durationSec.toFixed(2)}s)` };
  }
  if (meanDb < -30) {
    return { ok: false, durationSec, sizeBytes, meanDb, maxDb, reason: `audio too quiet (${meanDb.toFixed(1)} dB mean)` };
  }
  if (meanDb > -10 || maxDb > -0.2) {
    return { ok: false, durationSec, sizeBytes, meanDb, maxDb, reason: `audio too hot (mean ${meanDb.toFixed(1)} dB, peak ${maxDb.toFixed(1)} dB)` };
  }
  return { ok: true, durationSec: Number(durationSec.toFixed(2)), sizeBytes, meanDb, maxDb };
}

function writeSplitManifests(publicClips: PublicClipEntry[], privateClips: PrivateClipEntry[]) {
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(
    join(OUT_DIR, 'clips-public.json'),
    JSON.stringify({ version: VERSION, basePath: BASE_PATH, count: publicClips.length, clips: publicClips }, null, 2) + '\n',
    'utf8'
  );
  writeFileSync(
    join(OUT_DIR, 'clips-private.json'),
    JSON.stringify({ version: VERSION, basePath: BASE_PATH, count: privateClips.length, clips: privateClips }, null, 2) + '\n',
    'utf8'
  );
}

async function main() {
  const { dryRun, force, onlyIds, ambientBed, r2Base } = parseArgs();
  const sentences = JSON.parse(readFileSync(SENTENCES_FILE, 'utf8')) as SentenceSpec[];
  mkdirSync(OUT_DIR, { recursive: true });
  mkdirSync(TMP_DIR, { recursive: true });

  const jobs: Array<{ spec: SentenceSpec; accent: Accent; voice: string; clipId: string; r2Key: string }> = [];
  sentences.forEach((spec, idx) => {
    for (const accent of ['US', 'UK'] as const) {
      const clipId = `${spec.sentenceId}-${accent.toLowerCase()}`;
      if (onlyIds && !onlyIds.has(clipId)) continue;
      const voicePool = accent === 'US' ? US_VOICES : UK_VOICES;
      jobs.push({
        spec,
        accent,
        voice: voicePool[idx % voicePool.length],
        clipId,
        r2Key: `echo/${VERSION}/${clipId}.m4a`,
      });
    }
  });

  console.log(`EchoArena batch plan: ${jobs.length} clips (dryRun=${dryRun}, ambientBed=${ambientBed ? 'on' : 'off'})`);

  if (dryRun) {
    const publicClips: PublicClipEntry[] = jobs.map((j) => ({
      clipId: j.clipId,
      sentenceId: j.spec.sentenceId,
      audioUrl: `${r2Base}/${j.r2Key}`,
      accent: j.accent,
      level: j.spec.level,
      durationSec: j.spec.level <= 2 ? 2.8 : j.spec.level <= 4 ? 3.8 : 4.8,
      sizeBytes: 20480,
      ambient: Boolean(j.spec.ambient && ambientBed),
    }));
    const privateClips: PrivateClipEntry[] = jobs.map((j, i) => ({
      ...publicClips[i],
      r2Key: j.r2Key,
      text: j.spec.text,
      hardWords: j.spec.hardWords,
      targetPhonemes: j.spec.targetPhonemes,
      topic: j.spec.topic,
      voice: j.voice,
    }));
    writeSplitManifests(publicClips, privateClips);
    console.log(`Dry-run split manifests written to ${OUT_DIR}`);
    return;
  }

  const audioAi = createAudioClient();
  const publicClips: PublicClipEntry[] = [];
  const privateClips: PrivateClipEntry[] = [];
  let failed = 0;

  for (const job of jobs) {
    const outFile = join(OUT_DIR, `${job.clipId}.m4a`);
    const tmpWav = join(TMP_DIR, `${job.clipId}.wav`);

    if (!force && existsSync(outFile)) {
      const existingQc = await qcCheckClip(outFile);
      if (existingQc.ok) {
        console.log(`SKIP ${job.clipId} (cached OK: ${existingQc.durationSec}s, ${existingQc.sizeBytes}B)`);
        const pub: PublicClipEntry = {
          clipId: job.clipId,
          sentenceId: job.spec.sentenceId,
          audioUrl: `${r2Base}/${job.r2Key}`,
          accent: job.accent,
          level: job.spec.level,
          durationSec: existingQc.durationSec,
          sizeBytes: existingQc.sizeBytes,
          ambient: Boolean(job.spec.ambient && ambientBed),
        };
        publicClips.push(pub);
        privateClips.push({
          ...pub,
          r2Key: job.r2Key,
          text: job.spec.text,
          hardWords: job.spec.hardWords,
          targetPhonemes: job.spec.targetPhonemes,
          topic: job.spec.topic,
          voice: job.voice,
        });
        continue;
      }
    }

    let success = false;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        await synthesizeToWav(audioAi, job.spec.text, job.accent, job.voice, job.spec.level, tmpWav);
        await normalizeWavToM4a(tmpWav, outFile, ambientBed, Boolean(job.spec.ambient));
        const qc = await qcCheckClip(outFile);
        if (!qc.ok) {
          console.warn(`QC FAIL ${job.clipId} (attempt ${attempt}/3): ${qc.reason}`);
          continue;
        }
        const pub: PublicClipEntry = {
          clipId: job.clipId,
          sentenceId: job.spec.sentenceId,
          audioUrl: `${r2Base}/${job.r2Key}`,
          accent: job.accent,
          level: job.spec.level,
          durationSec: qc.durationSec,
          sizeBytes: qc.sizeBytes,
          ambient: Boolean(job.spec.ambient && ambientBed),
        };
        publicClips.push(pub);
        privateClips.push({
          ...pub,
          r2Key: job.r2Key,
          text: job.spec.text,
          hardWords: job.spec.hardWords,
          targetPhonemes: job.spec.targetPhonemes,
          topic: job.spec.topic,
          voice: job.voice,
        });
        console.log(`OK ${job.clipId} · ${qc.durationSec}s · ${Math.round(qc.sizeBytes / 1024)}KB · mean ${qc.meanDb.toFixed(1)}dB · peak ${qc.maxDb.toFixed(1)}dB`);
        success = true;
        break;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`ERR ${job.clipId} (attempt ${attempt}/3): ${msg}`);
        await new Promise((r) => setTimeout(r, 400 * attempt));
      } finally {
        try {
          if (existsSync(tmpWav)) unlinkSync(tmpWav);
        } catch {
          // ignore
        }
      }
    }
    if (!success) {
      failed += 1;
      console.error(`FAILED ${job.clipId} after 3 attempts.`);
    }
  }

  writeSplitManifests(publicClips, privateClips);
  console.log(`Done: ${publicClips.length} passed QC, ${failed} failed. Manifests written to ${OUT_DIR}`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
