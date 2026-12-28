/**
 * EchoArena Batch Audio Generator (72 M4A clips: 36 US + 36 UK)
 *
 * Implements all iOS/AirPods & Audio-Only engineering safeguards:
 *  - Dual TTS engines:
 *      --engine edge-tts (Microsoft Neural: 4 US + 4 UK voices, $0, rate +0% R1-R3 / +6% R4-R6)
 *      --engine gemini   (Gemini TTS via v1beta, --model customizable for /echo/v2/ upgrades)
 *  - Keeps 150ms clean silence at start AND 150ms at end (never trims to 0.00s)
 *  - Deterministic RMS+Peak linear gain normalization (target -18 dB mean, -1.5 dB peak ceiling)
 *    — avoids ffmpeg EBU R128 loudnorm failure on short <3s clips
 *  - Encodes AAC 48kbps Mono M4A with mandatory -movflags +faststart
 *  - Optional L5 ambient noise bed (-23 dB relative to speech, measured AFTER low-pass < 1.5 kHz,
 *    with deterministic per-clip -ss offset and 200ms fade in/out) — also runnable offline via --mix-ambient-only
 *  - Automated QC Gate (duration 1.5s–6.8s, size >= 6 KB, mean volume -30 dB to -10 dB)
 *  - Incremental Split Manifest flush after EVERY clip + immediate stop on daily 429 + --resume:
 *      clips-public.json  -> Client-safe, ZERO sentence text, relative audioPath only
 *      clips-private.json -> Server-only (EchoRoomDO & workers/vox-audit)
 *
 * Usage:
 *   npx tsx scripts/generate_echo_clips.ts --engine edge-tts --force
 *   npx tsx scripts/generate_echo_clips.ts --engine edge-tts --resume
 *   npx tsx scripts/generate_echo_clips.ts --mix-ambient-only --ambient-bed scripts/assets/cafe_no_speech.wav
 *   npx tsx scripts/generate_echo_clips.ts --engine gemini --model gemini-3.8-flash-lite-tts --resume
 *   npx tsx scripts/generate_echo_clips.ts --dry-run
 */

import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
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
type Engine = 'edge-tts' | 'gemini';

interface PublicClipEntry {
  clipId: string;
  sentenceId: string;
  /** Relative path resolved against VITE_ECHO_AUDIO_BASE_URL at runtime (e.g. "echo/v1/s01-us.m4a"). */
  audioPath: string;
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
  engine?: Engine;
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

const GEMINI_US_VOICES = ['Kore', 'Puck', 'Fenrir', 'Zephyr'];
const GEMINI_UK_VOICES = ['Charon', 'Kore', 'Zephyr', 'Puck'];

const EDGE_US_VOICES = [
  'en-US-AndrewNeural',
  'en-US-AvaNeural',
  'en-US-GuyNeural',
  'en-US-AriaNeural',
];
const EDGE_UK_VOICES = [
  'en-GB-RyanNeural',
  'en-GB-SoniaNeural',
  'en-GB-ThomasNeural',
  'en-GB-LibbyNeural',
];

const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash-lite-tts';

interface NormalizeResult {
  ambientMixed: boolean;
  ambientOffsetSec?: number;
  bedGainDb?: number;
}

function parseArgs() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const force = args.includes('--force');
  const resume = args.includes('--resume');
  const mixAmbientOnly = args.includes('--mix-ambient-only');

  const engineIdx = args.indexOf('--engine');
  const rawEngine = engineIdx >= 0 && args[engineIdx + 1] ? args[engineIdx + 1].trim().toLowerCase() : 'gemini';
  if (rawEngine !== 'gemini' && rawEngine !== 'edge-tts') {
    throw new Error(`Unsupported --engine "${rawEngine}". Use "edge-tts" or "gemini".`);
  }
  const engine: Engine = rawEngine;

  const modelIdx = args.indexOf('--model');
  const model = modelIdx >= 0 && args[modelIdx + 1] ? args[modelIdx + 1].trim() : DEFAULT_GEMINI_MODEL;

  const delayIdx = args.indexOf('--delay-ms');
  const parsedDelay = delayIdx >= 0 && args[delayIdx + 1] ? Number.parseInt(args[delayIdx + 1], 10) : NaN;
  const delayMs = Number.isFinite(parsedDelay) && parsedDelay >= 0 ? parsedDelay : engine === 'edge-tts' ? 500 : 22000;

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
  const hasDeprecatedR2Base = args.includes('--r2-base');
  if (hasDeprecatedR2Base) {
    console.warn('Note: --r2-base is deprecated; clips-public.json now stores relative audioPath values only.');
  }
  if (force && resume) {
    console.warn('Note: --force overrides --resume; existing clips will be regenerated.');
  }
  return { dryRun, force, resume, mixAmbientOnly, engine, model, delayMs, onlyIds, ambientBed };
}

function loadEnvKeyIfMissing(key: string): string | null {
  if (process.env[key]?.trim()) {
    return 'process.env';
  }
  for (const filename of ['.env.local', '.env']) {
    const filePath = resolve(process.cwd(), filename);
    if (!existsSync(filePath)) continue;
    const raw = readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(trimmed);
      if (!match || match[1] !== key) continue;
      let val = match[2].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      } else {
        val = val.replace(/\s+#.*$/, '').trim();
      }
      if (val) {
        process.env[key] = val;
        return filename;
      }
    }
  }
  return null;
}

function createAudioClient(): GoogleGenAI {
  const source = loadEnvKeyIfMissing('GEMINI_API_KEY');
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('Missing GEMINI_API_KEY (set it in your shell env or in .env.local / .env).');
  }
  if (source && source !== 'process.env') {
    console.log(`Loaded GEMINI_API_KEY from ${source}`);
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

async function synthesizeWithGeminiToWav(
  audioAi: GoogleGenAI,
  model: string,
  text: string,
  accent: Accent,
  voice: string,
  level: number,
  wavPath: string
): Promise<void> {
  const interaction = await audioAi.interactions.create({
    model,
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

async function synthesizeWithEdgeTts(
  text: string,
  voice: string,
  level: number,
  mp3Path: string
): Promise<void> {
  const rate = level <= 3 ? '+0%' : '+6%';
  await execFileAsync('python', [
    '-m',
    'edge_tts',
    '--voice',
    voice,
    `--rate=${rate}`,
    '--text',
    text,
    '--write-media',
    mp3Path,
  ]);
}

function isDailyQuotaError(msg: string): boolean {
  return /\b429\b/.test(msg) && /per day|RPD|daily/i.test(msg);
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

async function measureVolumeStats(
  filePath: string,
  preFilter?: string,
  opts?: { streamLoop?: boolean; startSec?: number; durationSec?: number }
): Promise<VolumeStats> {
  const args = ['-hide_banner'];
  if (opts?.streamLoop) {
    args.push('-stream_loop', '-1');
  }
  if (opts?.startSec && opts.startSec > 0) {
    args.push('-ss', opts.startSec.toFixed(3));
  }
  args.push('-i', filePath);
  if (opts?.durationSec && opts.durationSec > 0) {
    args.push('-t', opts.durationSec.toFixed(3));
  }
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

function computeAmbientOffsetSec(
  sentenceId: string,
  accent: Accent,
  bedDurationSec: number,
  clipDurationSec: number
): number {
  if (!Number.isFinite(bedDurationSec) || bedDurationSec <= clipDurationSec + 0.5) {
    return 0;
  }
  const numMatch = /(\d+)/.exec(sentenceId);
  const sentenceNum = numMatch ? Number.parseInt(numMatch[1], 10) : 0;
  const usableRange = bedDurationSec - clipDurationSec - 0.5;
  const raw = sentenceNum * 5.7 + (accent === 'UK' ? 2.3 : 0);
  return Number((raw % usableRange).toFixed(2));
}

async function normalizeWavToM4a(
  inputWav: string,
  outputM4a: string,
  ambientBed: string | null,
  mixAmbient: boolean,
  sentenceId: string,
  accent: Accent
): Promise<NormalizeResult> {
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
    const tmpSpeech = `${inputWav}.norm.wav`;
    try {
      await execFileAsync('ffmpeg', [
        '-y',
        '-hide_banner',
        '-i',
        inputWav,
        '-af',
        speechFilter,
        '-ar',
        '24000',
        '-ac',
        '1',
        tmpSpeech,
      ]);
      const dur = await probeDurationSec(tmpSpeech);
      const bedDurationSec = await probeDurationSec(ambientBed);
      const offsetSec = computeAmbientOffsetSec(sentenceId, accent, bedDurationSec, dur);
      const speechStats = await measureVolumeStats(tmpSpeech);
      // Measure bed loudness AFTER lowpass=f=1500 on the exact offset slice so level is strictly -23 dB relative to speech.
      const bedStats = await measureVolumeStats(ambientBed, 'lowpass=f=1500', {
        streamLoop: true,
        startSec: offsetSec,
        durationSec: dur,
      });
      const desiredBedDb = speechStats.meanDb - 23; // within -22 to -24 dB relative to speech
      const rawBedGainDb = bedStats.meanDb <= -80 ? 0 : desiredBedDb - bedStats.meanDb;
      if (bedStats.meanDb <= -80) {
        console.warn(`Ambient slice for ${sentenceId}-${accent.toLowerCase()} @ ${offsetSec.toFixed(2)}s is near-silent (${bedStats.meanDb.toFixed(1)} dB); skipping gain boost.`);
      }
      const bedGainDb = Math.max(-40, Math.min(18, rawBedGainDb));
      const fadeOutStart = Math.max(0.2, dur - 0.2);

      const filterComplex =
        `[1:a]atrim=0:${dur.toFixed(3)},asetpts=PTS-STARTPTS,lowpass=f=1500,volume=${bedGainDb.toFixed(2)}dB,` +
        `afade=t=in:st=0:d=0.2,afade=t=out:st=${fadeOutStart.toFixed(3)}:d=0.2[bed];` +
        `[0:a][bed]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.84:level=disabled[out]`;

      await execFileAsync('ffmpeg', [
        '-y',
        '-hide_banner',
        '-i',
        tmpSpeech,
        '-stream_loop',
        '-1',
        '-ss',
        offsetSec.toFixed(3),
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
      return { ambientMixed: true, ambientOffsetSec: offsetSec, bedGainDb };
    } finally {
      try {
        if (existsSync(tmpSpeech)) unlinkSync(tmpSpeech);
      } catch {
        // ignore cleanup error
      }
    }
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
  return { ambientMixed: false };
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

function sortManifestClips<T extends { sentenceId: string; accent: Accent }>(clips: T[]): T[] {
  const num = (id: string) => {
    const m = /(\d+)/.exec(id);
    return m ? Number.parseInt(m[1], 10) : 0;
  };
  return [...clips].sort((a, b) => {
    const d = num(a.sentenceId) - num(b.sentenceId);
    if (d !== 0) return d;
    if (a.accent === b.accent) return 0;
    return a.accent === 'US' ? -1 : 1;
  });
}

function readExistingManifest<T>(filePath: string): T[] {
  if (!existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as { clips?: unknown };
    return Array.isArray(parsed.clips) ? (parsed.clips as T[]) : [];
  } catch {
    return [];
  }
}

function toPublicEntry(raw: Partial<PublicClipEntry> & { clipId: string; r2Key?: string; audioUrl?: string }): PublicClipEntry {
  const derivedPath =
    raw.audioPath ||
    raw.r2Key ||
    (raw.audioUrl ? raw.audioUrl.replace(/^https?:\/\/[^/]+\/+/, '') : `echo/${VERSION}/${raw.clipId}.m4a`);
  return {
    clipId: raw.clipId,
    sentenceId: String(raw.sentenceId || ''),
    audioPath: derivedPath.replace(/^\/+/, ''),
    accent: raw.accent === 'UK' ? 'UK' : 'US',
    level: (raw.level || 1) as 1 | 2 | 3 | 4 | 5 | 6,
    durationSec: Number(raw.durationSec || 0),
    sizeBytes: Number(raw.sizeBytes || 0),
    ambient: Boolean(raw.ambient),
  };
}

function writeSplitManifests(
  publicClips: PublicClipEntry[],
  privateClips: PrivateClipEntry[],
  mergeWithExisting: boolean
) {
  mkdirSync(OUT_DIR, { recursive: true });
  const pubPath = join(OUT_DIR, 'clips-public.json');
  const privPath = join(OUT_DIR, 'clips-private.json');

  const pubMap = new Map<string, PublicClipEntry>();
  const privMap = new Map<string, PrivateClipEntry>();

  if (mergeWithExisting) {
    for (const existing of readExistingManifest<PublicClipEntry & { r2Key?: string; audioUrl?: string }>(pubPath)) {
      if (existing?.clipId) pubMap.set(existing.clipId, toPublicEntry(existing));
    }
    for (const existing of readExistingManifest<PrivateClipEntry & { audioUrl?: string }>(privPath)) {
      if (!existing?.clipId) continue;
      const pub = toPublicEntry(existing);
      privMap.set(existing.clipId, {
        ...existing,
        ...pub,
        r2Key: existing.r2Key || pub.audioPath,
      });
    }
  }

  for (const clip of publicClips) pubMap.set(clip.clipId, toPublicEntry(clip));
  for (const clip of privateClips) {
    const pub = toPublicEntry(clip);
    privMap.set(clip.clipId, {
      ...clip,
      ...pub,
      r2Key: clip.r2Key || pub.audioPath,
    });
  }

  const finalPub = sortManifestClips(Array.from(pubMap.values()));
  const finalPriv = sortManifestClips(Array.from(privMap.values()));

  writeFileSync(
    pubPath,
    JSON.stringify({ version: VERSION, basePath: BASE_PATH, count: finalPub.length, clips: finalPub }, null, 2) + '\n',
    'utf8'
  );
  writeFileSync(
    privPath,
    JSON.stringify({ version: VERSION, basePath: BASE_PATH, count: finalPriv.length, clips: finalPriv }, null, 2) + '\n',
    'utf8'
  );
}

async function mixAmbientIntoExistingClip(
  cleanM4a: string,
  outputM4a: string,
  ambientBed: string,
  sentenceId: string,
  accent: Accent
): Promise<NormalizeResult> {
  const dur = await probeDurationSec(cleanM4a);
  const bedDurationSec = await probeDurationSec(ambientBed);
  const offsetSec = computeAmbientOffsetSec(sentenceId, accent, bedDurationSec, dur);
  const speechStats = await measureVolumeStats(cleanM4a);
  const bedStats = await measureVolumeStats(ambientBed, 'lowpass=f=1500', {
    streamLoop: true,
    startSec: offsetSec,
    durationSec: dur,
  });
  const desiredBedDb = speechStats.meanDb - 23;
  const rawBedGainDb = bedStats.meanDb <= -80 ? 0 : desiredBedDb - bedStats.meanDb;
  if (bedStats.meanDb <= -80) {
    console.warn(`Ambient slice for ${sentenceId}-${accent.toLowerCase()} @ ${offsetSec.toFixed(2)}s is near-silent (${bedStats.meanDb.toFixed(1)} dB); skipping gain boost.`);
  }
  const bedGainDb = Math.max(-40, Math.min(18, rawBedGainDb));
  const fadeOutStart = Math.max(0.2, dur - 0.2);

  const filterComplex =
    `[1:a]atrim=0:${dur.toFixed(3)},asetpts=PTS-STARTPTS,lowpass=f=1500,volume=${bedGainDb.toFixed(2)}dB,` +
    `afade=t=in:st=0:d=0.2,afade=t=out:st=${fadeOutStart.toFixed(3)}:d=0.2[bed];` +
    `[0:a][bed]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.84:level=disabled[out]`;

  await execFileAsync('ffmpeg', [
    '-y',
    '-hide_banner',
    '-i',
    cleanM4a,
    '-stream_loop',
    '-1',
    '-ss',
    offsetSec.toFixed(3),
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
  return { ambientMixed: true, ambientOffsetSec: offsetSec, bedGainDb };
}

async function main() {
  const { dryRun, force, resume, mixAmbientOnly, engine, model, delayMs, onlyIds, ambientBed } = parseArgs();
  if (ambientBed && !existsSync(ambientBed)) {
    throw new Error(`Ambient bed file not found: ${ambientBed}`);
  }
  if (mixAmbientOnly && !ambientBed) {
    throw new Error('--mix-ambient-only requires --ambient-bed <path/to/cafe_no_speech.wav>.');
  }

  const shouldMergeManifests = Boolean(onlyIds || resume || mixAmbientOnly);
  const sentences = JSON.parse(readFileSync(SENTENCES_FILE, 'utf8')) as SentenceSpec[];
  mkdirSync(OUT_DIR, { recursive: true });
  mkdirSync(TMP_DIR, { recursive: true });

  const jobs: Array<{ spec: SentenceSpec; accent: Accent; voice: string; clipId: string; r2Key: string }> = [];
  sentences.forEach((spec, idx) => {
    for (const accent of ['US', 'UK'] as const) {
      const clipId = `${spec.sentenceId}-${accent.toLowerCase()}`;
      if (onlyIds && !onlyIds.has(clipId)) continue;
      if (mixAmbientOnly && !spec.ambient) continue;
      const voicePool =
        engine === 'edge-tts'
          ? accent === 'US'
            ? EDGE_US_VOICES
            : EDGE_UK_VOICES
          : accent === 'US'
            ? GEMINI_US_VOICES
            : GEMINI_UK_VOICES;
      jobs.push({
        spec,
        accent,
        voice: voicePool[idx % voicePool.length],
        clipId,
        r2Key: `echo/${VERSION}/${clipId}.m4a`,
      });
    }
  });

  console.log(
    `EchoArena batch plan: ${jobs.length} clips (engine=${engine}${engine === 'gemini' ? `/${model}` : ''}, delayMs=${delayMs}, dryRun=${dryRun}, resume=${resume}, force=${force}, mixAmbientOnly=${mixAmbientOnly}, merge=${shouldMergeManifests}, ambientBed=${ambientBed ? 'on' : 'off'})`
  );

  if (dryRun) {
    const publicClips: PublicClipEntry[] = jobs.map((j) => ({
      clipId: j.clipId,
      sentenceId: j.spec.sentenceId,
      audioPath: j.r2Key,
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
      engine,
    }));
    writeSplitManifests(publicClips, privateClips, shouldMergeManifests);
    console.log(`Dry-run split manifests written to ${OUT_DIR}`);
    return;
  }

  const existingPrivMap = new Map<string, PrivateClipEntry>();
  for (const existing of readExistingManifest<PrivateClipEntry>(join(OUT_DIR, 'clips-private.json'))) {
    if (existing?.clipId) existingPrivMap.set(existing.clipId, existing);
  }

  if (mixAmbientOnly && ambientBed) {
    let okCount = 0;
    let skipped = 0;
    let failed = 0;
    for (const job of jobs) {
      const outFile = join(OUT_DIR, `${job.clipId}.m4a`);
      const tmpMixed = join(TMP_DIR, `${job.clipId}.mixed.m4a`);
      const prevEntry = existingPrivMap.get(job.clipId);
      if (!existsSync(outFile)) {
        console.warn(`MISSING ${job.clipId} (${outFile}) — generate clean clip first.`);
        failed += 1;
        continue;
      }
      if (!force && prevEntry?.ambient) {
        console.log(`SKIP ${job.clipId} (already mixed with ambient; pass --force to re-mix)`);
        skipped += 1;
        continue;
      }
      try {
        const mixResult = await mixAmbientIntoExistingClip(outFile, tmpMixed, ambientBed, job.spec.sentenceId, job.accent);
        const qc = await qcCheckClip(tmpMixed);
        if (!qc.ok) {
          console.warn(`QC FAIL ${job.clipId} (ambient mix): ${qc.reason}`);
          failed += 1;
          continue;
        }
        renameSync(tmpMixed, outFile);
        const pub: PublicClipEntry = {
          clipId: job.clipId,
          sentenceId: job.spec.sentenceId,
          audioPath: job.r2Key,
          accent: job.accent,
          level: job.spec.level,
          durationSec: qc.durationSec,
          sizeBytes: qc.sizeBytes,
          ambient: true,
        };
        const priv: PrivateClipEntry = {
          ...pub,
          r2Key: job.r2Key,
          text: job.spec.text,
          hardWords: job.spec.hardWords,
          targetPhonemes: job.spec.targetPhonemes,
          topic: job.spec.topic,
          voice: prevEntry?.voice || job.voice,
          engine: prevEntry?.engine || engine,
        };
        writeSplitManifests([pub], [priv], true);
        console.log(
          `OK ${job.clipId} · ${qc.durationSec}s · ${Math.round(qc.sizeBytes / 1024)}KB · mean ${qc.meanDb.toFixed(1)}dB · peak ${qc.maxDb.toFixed(1)}dB · ambient @ ${(mixResult.ambientOffsetSec ?? 0).toFixed(2)}s (gain ${(mixResult.bedGainDb ?? 0).toFixed(1)}dB)`
        );
        okCount += 1;
      } catch (err) {
        console.error(`ERR ${job.clipId} (ambient mix): ${err instanceof Error ? err.message : String(err)}`);
        failed += 1;
      } finally {
        try {
          if (existsSync(tmpMixed)) unlinkSync(tmpMixed);
        } catch {
          // ignore
        }
      }
    }
    console.log(`Ambient mix done: ${okCount} mixed, ${skipped} skipped, ${failed} failed.`);
    if (failed > 0) process.exitCode = 1;
    return;
  }

  const audioAi = engine === 'gemini' ? createAudioClient() : null;
  let passedCount = 0;
  let failed = 0;
  let quotaStopped = false;
  let firstWrite = true;

  for (let i = 0; i < jobs.length; i += 1) {
    const job = jobs[i];
    const outFile = join(OUT_DIR, `${job.clipId}.m4a`);
    const tmpAudio = join(TMP_DIR, `${job.clipId}.${engine === 'edge-tts' ? 'mp3' : 'wav'}`);
    const desiredAmbient = Boolean(job.spec.ambient && ambientBed);

    if (resume && !force && existsSync(outFile)) {
      const prevEntry = existingPrivMap.get(job.clipId);
      const ambientMatches = Boolean(prevEntry) && Boolean(prevEntry?.ambient) === desiredAmbient;
      const engineMatches = Boolean(prevEntry) && prevEntry?.engine === engine;
      if (ambientMatches && engineMatches) {
        const existingQc = await qcCheckClip(outFile);
        if (existingQc.ok) {
          const pub: PublicClipEntry = {
            clipId: job.clipId,
            sentenceId: job.spec.sentenceId,
            audioPath: job.r2Key,
            accent: job.accent,
            level: job.spec.level,
            durationSec: existingQc.durationSec,
            sizeBytes: existingQc.sizeBytes,
            ambient: desiredAmbient,
          };
          const priv: PrivateClipEntry = {
            ...pub,
            r2Key: job.r2Key,
            text: job.spec.text,
            hardWords: job.spec.hardWords,
            targetPhonemes: job.spec.targetPhonemes,
            topic: job.spec.topic,
            voice: prevEntry?.voice || job.voice,
            engine: prevEntry?.engine || engine,
          };
          writeSplitManifests([pub], [priv], shouldMergeManifests || !firstWrite);
          firstWrite = false;
          passedCount += 1;
          console.log(
            `SKIP ${job.clipId} (resume OK: ${existingQc.durationSec}s, ${Math.round(existingQc.sizeBytes / 1024)}KB, ambient=${desiredAmbient})`
          );
          continue;
        }
      } else {
        const reason = !prevEntry
          ? 'untracked file'
          : Boolean(prevEntry.ambient) !== desiredAmbient
            ? `ambient ${Boolean(prevEntry.ambient)} -> ${desiredAmbient}`
            : `engine ${prevEntry.engine || 'unknown'} -> ${engine}`;
        console.log(`REGEN ${job.clipId} (${reason})`);
      }
    }

    let success = false;
    let activeVoice = job.voice;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        if (engine === 'edge-tts') {
          if (attempt === 2) {
            const pool = job.accent === 'US' ? EDGE_US_VOICES : EDGE_UK_VOICES;
            activeVoice = pool[(pool.indexOf(job.voice) + 1) % pool.length];
            console.log(`RETRY ${job.clipId} with fallback voice ${activeVoice}`);
          } else if (attempt === 3) {
            activeVoice = job.accent === 'US' ? 'en-US-BrianNeural' : 'en-GB-OliverNeural';
            console.log(`RETRY ${job.clipId} with fallback voice ${activeVoice}`);
          }
          await synthesizeWithEdgeTts(job.spec.text, activeVoice, job.spec.level, tmpAudio);
        } else {
          await synthesizeWithGeminiToWav(audioAi!, model, job.spec.text, job.accent, job.voice, job.spec.level, tmpAudio);
        }
        const mixResult = await normalizeWavToM4a(
          tmpAudio,
          outFile,
          ambientBed,
          Boolean(job.spec.ambient),
          job.spec.sentenceId,
          job.accent
        );
        const qc = await qcCheckClip(outFile);
        if (!qc.ok) {
          console.warn(`QC FAIL ${job.clipId} (attempt ${attempt}/3): ${qc.reason}`);
          continue;
        }
        const pub: PublicClipEntry = {
          clipId: job.clipId,
          sentenceId: job.spec.sentenceId,
          audioPath: job.r2Key,
          accent: job.accent,
          level: job.spec.level,
          durationSec: qc.durationSec,
          sizeBytes: qc.sizeBytes,
          ambient: mixResult.ambientMixed,
        };
        const priv: PrivateClipEntry = {
          ...pub,
          r2Key: job.r2Key,
          text: job.spec.text,
          hardWords: job.spec.hardWords,
          targetPhonemes: job.spec.targetPhonemes,
          topic: job.spec.topic,
          voice: activeVoice,
          engine,
        };
        // Flush manifests immediately after every successful clip so Ctrl+C / 429 never loses progress.
        writeSplitManifests([pub], [priv], shouldMergeManifests || !firstWrite);
        firstWrite = false;
        passedCount += 1;

        const rateTag = engine === 'edge-tts' ? ` · ${job.spec.level <= 3 ? '+0%' : '+6%'}` : '';
        const ambientTag = mixResult.ambientMixed
          ? ` · ambient @ ${(mixResult.ambientOffsetSec ?? 0).toFixed(2)}s (gain ${(mixResult.bedGainDb ?? 0).toFixed(1)}dB)`
          : '';
        console.log(
          `OK ${job.clipId} [${activeVoice}${rateTag}] · ${qc.durationSec}s · ${Math.round(qc.sizeBytes / 1024)}KB · mean ${qc.meanDb.toFixed(1)}dB · peak ${qc.maxDb.toFixed(1)}dB${ambientTag}`
        );
        success = true;
        break;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (isDailyQuotaError(msg)) {
          console.error(`DAILY QUOTA HIT at ${job.clipId}: ${msg}`);
          console.error('Stopping immediately so progress stays saved; re-run with --resume after reset (or use --engine edge-tts).');
          quotaStopped = true;
          break;
        }
        console.warn(`ERR ${job.clipId} (attempt ${attempt}/3): ${msg}`);
        await new Promise((r) => setTimeout(r, 500 * attempt));
      } finally {
        try {
          if (existsSync(tmpAudio)) unlinkSync(tmpAudio);
        } catch {
          // ignore
        }
      }
    }

    if (quotaStopped) {
      failed += 1;
      break;
    }
    if (!success) {
      failed += 1;
      console.error(`FAILED ${job.clipId} after 3 attempts.`);
    }
    if (delayMs > 0 && i < jobs.length - 1) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }

  console.log(`Done: ${passedCount} passed QC, ${failed} failed${quotaStopped ? ' (stopped on daily 429)' : ''}. Manifests written to ${OUT_DIR}`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
