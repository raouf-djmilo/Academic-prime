"""
Offline Dual-Speed Studio Tier-1 Word Audio Sprite Generator (Revision 14.5).

Synthesizes all ~230 curated IELTS/AWL Tier-1 lemmas from src/data/lexicon_tier1.json
into TWO separate lazy-loaded MP3 sprites:
  1. public/audio/guide/lexicon_uk_tier1.mp3       (48 kbps mono 24 kHz, rate="-6%")
  2. public/audio/guide/lexicon_uk_tier1_slow.mp3  (40 kbps mono 24 kHz, syllable-adapted -28%/-24%/-20%)
and exact post-decode measured offset manifest:
  src/data/lexiconAudioManifest.json (independent spriteHash + slowHash)

Studio DSP physics:
  - 280 ms digital silence gutters in raw PCM WAV (prevents MP3 frame bleed)
  - Constant linear active-RMS gain (-16.5 dBFS) + soft tanh limiter (-1.5 dBFS)
  - Post-decode -50 dBFS onset/offset detection (preserves s/t/d/k/f/th)
  - Asymmetric safety pads: 45 ms pre-roll / 90 ms post-roll
  - Raised-Cosine fade applied cleanly at playback time (15 ms in / 35 ms out)
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import math
import re
import struct
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

import edge_tts

ROOT = Path(__file__).resolve().parent.parent
TIER1_JSON = ROOT / "src" / "data" / "lexicon_tier1.json"
OUT_NORMAL_MP3 = ROOT / "public" / "audio" / "guide" / "lexicon_uk_tier1.mp3"
OUT_SLOW_MP3 = ROOT / "public" / "audio" / "guide" / "lexicon_uk_tier1_slow.mp3"
OUT_MANIFEST = ROOT / "src" / "data" / "lexiconAudioManifest.json"

DEFAULT_VOICE = "en-GB-HollieNeural"
SAMPLE_RATE = 24000
NORMAL_RATE = "-6%"
NORMAL_BITRATE = "48k"
SLOW_BITRATE = "40k"

GUTTER_MS = 280
SHARD_HEAD_KEEP_MS = 50
SHARD_TAIL_KEEP_MS = 95
TRIM_THRESH_DB = -54.0
DETECT_THRESH_DB = -50.0
FINAL_HEAD_PAD_MS = 45
FINAL_TAIL_PAD_MS = 90
ACTIVE_FRAME_DB = -38.0
TARGET_ACTIVE_RMS_DB = -16.5
PEAK_LIMIT_DB = -1.5


def db_to_amp(db: float) -> float:
    return 10.0 ** (db / 20.0)


def count_syllables(word: str) -> int:
    clean = re.sub(r"[^a-z]", "", word.lower())
    if not clean or len(clean) <= 3:
        return 1
    stripped = re.sub(r"(?:[^laeiouy]es|ed|[^laeiouy]e)$", "", clean)
    stripped = re.sub(r"^y", "", stripped)
    groups = re.findall(r"[aeiouy]{1,2}", stripped)
    return max(1, len(groups))


def slow_rate_bucket(word: str) -> str:
    s = count_syllables(word)
    if s <= 2:
        return "-28%"
    if s == 3:
        return "-24%"
    return "-20%"


def read_wav_mono_int16(path: Path) -> list[int]:
    with wave.open(str(path), "rb") as wf:
        raw = wf.readframes(wf.getnframes())
    return list(struct.unpack(f"<{len(raw) // 2}h", raw))


def write_wav_mono_int16(path: Path, samples: list[int]) -> None:
    clamped = [max(-32768, min(32767, int(s))) for s in samples]
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(struct.pack(f"<{len(clamped)}h", *clamped))


def window_rms_list(samples: list[int], win_samples: int) -> list[float]:
    inv = 1.0 / 32768.0
    out = []
    for i in range(0, len(samples), win_samples):
        chunk = samples[i : i + win_samples]
        if not chunk:
            break
        out.append(math.sqrt(sum((s * inv) ** 2 for s in chunk) / len(chunk)))
    return out


def trim_shard_pcm(samples: list[int]) -> list[int]:
    win = int(SAMPLE_RATE * 0.005)
    thresh = db_to_amp(TRIM_THRESH_DB)
    rms = window_rms_list(samples, win)
    active = [i for i, r in enumerate(rms) if r >= thresh]
    if not active:
        return samples
    s_idx = max(0, active[0] * win - int(SAMPLE_RATE * SHARD_HEAD_KEEP_MS / 1000))
    e_idx = min(len(samples), (active[-1] + 1) * win + int(SAMPLE_RATE * SHARD_TAIL_KEEP_MS / 1000))
    return samples[s_idx:e_idx]


def apply_constant_gain_and_soft_limit(samples: list[int]) -> list[int]:
    win = int(SAMPLE_RATE * 0.010)
    thresh = db_to_amp(ACTIVE_FRAME_DB)
    inv = 1.0 / 32768.0
    active_sq = 0.0
    active_cnt = 0
    for i in range(0, len(samples), win):
        chunk = samples[i : i + win]
        if not chunk:
            break
        sq = sum((s * inv) ** 2 for s in chunk)
        if math.sqrt(sq / len(chunk)) >= thresh:
            active_sq += sq
            active_cnt += len(chunk)
    if active_cnt == 0:
        return samples
    gain = db_to_amp(TARGET_ACTIVE_RMS_DB) / math.sqrt(active_sq / active_cnt)
    peak_limit = db_to_amp(PEAK_LIMIT_DB)
    knee = peak_limit * 0.80
    span = max(1e-6, peak_limit - knee)
    out = []
    for s in samples:
        x = s * inv * gain
        ax = abs(x)
        if ax > knee:
            x = math.copysign(knee + span * math.tanh((ax - knee) / span), x)
        out.append(max(-32768, min(32767, int(round(x * 32767.0)))))
    return out


async def synth(word: str, voice: str, rate: str, out_mp3: Path) -> None:
    last_err = None
    for attempt in range(4):
        try:
            await edge_tts.Communicate(text=f"{word}.", voice=voice, rate=rate).save(str(out_mp3))
            return
        except Exception as err:
            last_err = err
            await asyncio.sleep(1.0 * (attempt + 1))
    raise RuntimeError(f"TTS failed for {word!r} ({rate}): {last_err}")


def mp3_to_wav(src: Path, dst: Path) -> None:
    subprocess.check_call(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-ac", "1", "-ar", str(SAMPLE_RATE), "-sample_fmt", "s16", str(dst)]
    )


def wav_to_mp3(src: Path, dst: Path, bitrate: str) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    subprocess.check_call(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-ac", "1", "-ar", str(SAMPLE_RATE), "-b:a", bitrate, "-codec:a", "libmp3lame", "-write_xing", "1", str(dst)]
    )


def measure_offsets(decoded: list[int], expected: list[tuple[str, int, int]]) -> dict[str, list[int]]:
    win = int(SAMPLE_RATE * 0.005)
    thresh = db_to_amp(DETECT_THRESH_DB)
    rms = window_rms_list(decoded, win)

    _, first_s, first_e = expected[0]
    delay = 0
    for wi in range(min(len(rms), (first_e + int(SAMPLE_RATE * 0.14)) // win)):
        if rms[wi] >= thresh:
            delta = wi * win - (first_s + int(SAMPLE_RATE * SHARD_HEAD_KEEP_MS / 1000))
            if -int(SAMPLE_RATE * 0.05) <= delta <= int(SAMPLE_RATE * 0.12):
                delay = delta
            break

    gutter_half = int(SAMPLE_RATE * (GUTTER_MS / 2.0) / 1000)
    head_pad = int(SAMPLE_RATE * FINAL_HEAD_PAD_MS / 1000)
    tail_pad = int(SAMPLE_RATE * FINAL_TAIL_PAD_MS / 1000)
    n = len(decoded)
    clips: dict[str, list[int]] = {}
    prev_end = 0
    for idx, (key, rs, re) in enumerate(expected):
        lo = 0 if idx == 0 else max(prev_end, rs + delay - gutter_half)
        hi = n if idx == len(expected) - 1 else min(n, re + delay + gutter_half)
        wi_lo = lo // win
        wi_hi = min(len(rms), (hi + win - 1) // win)
        active = [w for w in range(wi_lo, wi_hi) if rms[w] >= thresh]
        if active:
            fs = max(lo, active[0] * win - head_pad)
            fe = min(hi, (active[-1] + 1) * win + tail_pad)
        else:
            fs, fe = max(lo, rs + delay), min(hi, re + delay)
        if fe <= fs + int(SAMPLE_RATE * 0.08):
            fe = min(hi, fs + int(SAMPLE_RATE * 0.16))
        prev_end = fe
        clips[key] = [int(round(fs * 1000.0 / SAMPLE_RATE)), int(round(fe * 1000.0 / SAMPLE_RATE))]
    return clips


async def build_sprite(
    words: list[str],
    voice: str,
    bitrate: str,
    out_mp3: Path,
    slow_mode: bool,
    tmp_dir: Path,
) -> dict:
    tag = "slow" if slow_mode else "norm"
    gutter = [0] * int(SAMPLE_RATE * GUTTER_MS / 1000)
    pcm_by_word: dict[str, list[int]] = {}
    sem = asyncio.Semaphore(6)
    done = 0

    async def worker(w: str) -> None:
        nonlocal done
        async with sem:
            rate = slow_rate_bucket(w) if slow_mode else NORMAL_RATE
            mp = tmp_dir / f"{tag}_{w}.mp3"
            wp = tmp_dir / f"{tag}_{w}.wav"
            await synth(w, voice, rate, mp)
            mp3_to_wav(mp, wp)
            pcm_by_word[w] = trim_shard_pcm(read_wav_mono_int16(wp))
            done += 1
            if done % 50 == 0 or done == len(words):
                print(f"  [{tag}] {done}/{len(words)}", flush=True)

    await asyncio.gather(*(worker(w) for w in words))

    master: list[int] = list(gutter)
    expected: list[tuple[str, int, int]] = []
    for w in words:
        pcm = pcm_by_word[w]
        s = len(master)
        master.extend(pcm)
        expected.append((w, s, len(master)))
        master.extend(gutter)

    mw = tmp_dir / f"{tag}_master.wav"
    write_wav_mono_int16(mw, apply_constant_gain_and_soft_limit(master))
    wav_to_mp3(mw, out_mp3, bitrate)

    mp3_bytes = out_mp3.read_bytes()
    h8 = hashlib.sha256(mp3_bytes).hexdigest()[:8]
    size_kb = round(len(mp3_bytes) / 1024.0, 1)

    dw = tmp_dir / f"{tag}_decoded.wav"
    mp3_to_wav(out_mp3, dw)
    decoded = read_wav_mono_int16(dw)
    total_sec = round(len(decoded) / float(SAMPLE_RATE), 2)
    clips = measure_offsets(decoded, expected)

    prev_end = -1
    for w in words:
        s_ms, e_ms = clips[w]
        assert e_ms > s_ms, f"{tag}:{w} empty clip"
        assert s_ms >= prev_end, f"{tag}:{w} overlap"
        prev_end = e_ms

    return {"hash": h8, "sizeKb": size_kb, "totalSec": total_sec, "clips": clips}


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--voice", default=DEFAULT_VOICE)
    args = parser.parse_args()

    if not TIER1_JSON.exists():
        print(f"Missing {TIER1_JSON}", file=sys.stderr)
        sys.exit(1)
    tier1 = json.loads(TIER1_JSON.read_text(encoding="utf-8"))
    words = sorted(tier1.keys())

    print(f"Building DUAL studio sprites ({len(words)} words, voice={args.voice})...", flush=True)
    with tempfile.TemporaryDirectory() as td:
        tdir = Path(td)
        normal_info = await build_sprite(words, args.voice, NORMAL_BITRATE, OUT_NORMAL_MP3, False, tdir)
        slow_info = await build_sprite(words, args.voice, SLOW_BITRATE, OUT_SLOW_MP3, True, tdir)

    manifest = {
        "audioUrl": "./audio/guide/lexicon_uk_tier1.mp3",
        "spriteHash": normal_info["hash"],
        "slowAudioUrl": "./audio/guide/lexicon_uk_tier1_slow.mp3",
        "slowHash": slow_info["hash"],
        "voice": args.voice,
        "bitrate": NORMAL_BITRATE,
        "slowBitrate": SLOW_BITRATE,
        "sampleRate": SAMPLE_RATE,
        "totalSec": normal_info["totalSec"],
        "slowTotalSec": slow_info["totalSec"],
        "sizeKb": normal_info["sizeKb"],
        "slowSizeKb": slow_info["sizeKb"],
        "wordCount": len(words),
        "clips": normal_info["clips"],
        "slowClips": slow_info["clips"],
    }
    OUT_MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"OK NORMAL: {normal_info['sizeKb']} KB ({normal_info['totalSec']}s, hash={normal_info['hash']})")
    print(f"OK SLOW:   {slow_info['sizeKb']} KB ({slow_info['totalSec']}s, hash={slow_info['hash']})")


if __name__ == "__main__":
    asyncio.run(main())
