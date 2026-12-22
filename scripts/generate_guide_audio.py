"""
Offline Per-Unit Guidebook Audio Sprite Generator.

Builds 12 ultra-compact lazy-loaded MP3 sprites:
  public/audio/guide/guide_u{1..12}.mp3   (32 kbps mono 24 kHz)
and exact post-encode measured manifest:
  src/data/guideAudioManifest.json

Each unit sprite packs:
  - avoid   (Band 5 trap sentence from guidebookContent.ts)
  - use     (Band 7+ upgraded sentence from guidebookContent.ts)
  - vocab-0..N  (AWL word + example sentence from guidebookVocab)

Same DSP hardening as generate_audio_sprite.py:
  - 180 ms pure digital silence gutters in raw PCM WAV
  - Constant linear active-RMS gain (-16.5 dBFS) + soft tanh limiter (-1.5 dBFS)
  - Single libmp3lame encode -> decode -> -46 dBFS onset/offset detection
    with 25 ms head & 40 ms tail safety pads
  - SHA-256 `spriteHash` (first 8 hex chars) for WKWebView cache busting
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import math
import struct
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

import edge_tts

ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_JSON = ROOT / "scripts" / "guide_scripts.json"
OUT_DIR = ROOT / "public" / "audio" / "guide"
OUT_MANIFEST = ROOT / "src" / "data" / "guideAudioManifest.json"

VOICE = "en-GB-HollieNeural"
RATE = "-3%"
SAMPLE_RATE = 24000
BITRATE = "32k"

GUTTER_MS = 180
SHARD_HEAD_KEEP_MS = 28
SHARD_TAIL_KEEP_MS = 40
TRIM_THRESH_DB = -52.0
DETECT_THRESH_DB = -46.0
FINAL_HEAD_PAD_MS = 25
FINAL_TAIL_PAD_MS = 40
ACTIVE_FRAME_DB = -38.0
TARGET_ACTIVE_RMS_DB = -16.5
PEAK_LIMIT_DB = -1.5


def db_to_amp(db: float) -> float:
    return 10.0 ** (db / 20.0)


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
    inv_scale = 1.0 / 32768.0
    out = []
    for i in range(0, len(samples), win_samples):
        chunk = samples[i : i + win_samples]
        if not chunk:
            break
        sq = sum((s * inv_scale) ** 2 for s in chunk)
        out.append(math.sqrt(sq / len(chunk)))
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
    inv_scale = 1.0 / 32768.0
    active_sq = 0.0
    active_cnt = 0
    for i in range(0, len(samples), win):
        chunk = samples[i : i + win]
        if not chunk:
            break
        sq = sum((s * inv_scale) ** 2 for s in chunk)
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
        x = s * inv_scale * gain
        ax = abs(x)
        if ax > knee:
            x = math.copysign(knee + span * math.tanh((ax - knee) / span), x)
        out.append(max(-32768, min(32767, int(round(x * 32767.0)))))
    return out


async def synth(text: str, out_mp3: Path) -> None:
    last_err = None
    for attempt in range(4):
        try:
            await edge_tts.Communicate(text=text, voice=VOICE, rate=RATE).save(str(out_mp3))
            return
        except Exception as err:
            last_err = err
            await asyncio.sleep(1.2 * (attempt + 1))
    raise RuntimeError(f"TTS failed for {text!r}: {last_err}")


def mp3_to_wav(src: Path, dst: Path) -> None:
    subprocess.check_call(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-ac", "1", "-ar", str(SAMPLE_RATE), "-sample_fmt", "s16", str(dst)]
    )


def wav_to_mp3(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    subprocess.check_call(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-ac", "1", "-ar", str(SAMPLE_RATE), "-b:a", BITRATE, "-codec:a", "libmp3lame", "-write_xing", "1", str(dst)]
    )


def measure_offsets(decoded: list[int], expected: list[tuple[str, int, int]]) -> dict[str, list[int]]:
    win = int(SAMPLE_RATE * 0.005)
    thresh = db_to_amp(DETECT_THRESH_DB)
    rms = window_rms_list(decoded, win)

    first_key, first_s, first_e = expected[0]
    delay = 0
    for wi in range(min(len(rms), (first_e + int(SAMPLE_RATE * 0.12)) // win)):
        if rms[wi] >= thresh:
            delta = wi * win - (first_s + int(SAMPLE_RATE * SHARD_HEAD_KEEP_MS / 1000))
            if -int(SAMPLE_RATE * 0.04) <= delta <= int(SAMPLE_RATE * 0.10):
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
        if fe <= fs + int(SAMPLE_RATE * 0.06):
            fe = min(hi, fs + int(SAMPLE_RATE * 0.12))
        prev_end = fe
        clips[key] = [int(round(fs * 1000.0 / SAMPLE_RATE)), int(round(fe * 1000.0 / SAMPLE_RATE))]
    return clips


async def build_unit(unit_id: str, items: list[dict], tmp_dir: Path) -> dict:
    num = int(unit_id.split("-")[1])
    out_name = f"guide_u{num}.mp3"
    out_mp3 = OUT_DIR / out_name
    gutter = [0] * int(SAMPLE_RATE * GUTTER_MS / 1000)

    pcm_by_key: dict[str, list[int]] = {}
    sem = asyncio.Semaphore(4)

    async def worker(i: int, key: str, text: str) -> None:
        async with sem:
            mp = tmp_dir / f"{unit_id}_{i}.mp3"
            wp = tmp_dir / f"{unit_id}_{i}.wav"
            await synth(text, mp)
            mp3_to_wav(mp, wp)
            pcm_by_key[key] = trim_shard_pcm(read_wav_mono_int16(wp))

    await asyncio.gather(*(worker(i, it["key"], it["text"]) for i, it in enumerate(items)))

    master: list[int] = list(gutter)
    expected: list[tuple[str, int, int]] = []
    for it in items:
        key = it["key"]
        pcm = pcm_by_key[key]
        s = len(master)
        master.extend(pcm)
        expected.append((key, s, len(master)))
        master.extend(gutter)

    norm_pcm = apply_constant_gain_and_soft_limit(master)
    mw = tmp_dir / f"{unit_id}_master.wav"
    write_wav_mono_int16(mw, norm_pcm)
    wav_to_mp3(mw, out_mp3)

    mp3_bytes = out_mp3.read_bytes()
    h8 = hashlib.sha256(mp3_bytes).hexdigest()[:8]
    size_kb = round(len(mp3_bytes) / 1024.0, 1)

    dw = tmp_dir / f"{unit_id}_decoded.wav"
    mp3_to_wav(out_mp3, dw)
    decoded = read_wav_mono_int16(dw)
    total_sec = round(len(decoded) / float(SAMPLE_RATE), 2)
    clips = measure_offsets(decoded, expected)

    prev_end = -1
    for it in items:
        s_ms, e_ms = clips[it["key"]]
        assert e_ms > s_ms, f"{unit_id} {it['key']}: empty clip"
        assert s_ms >= prev_end, f"{unit_id} {it['key']}: overlap"
        prev_end = e_ms

    return {
        "audioUrl": f"./audio/guide/{out_name}",
        "spriteHash": h8,
        "totalSec": total_sec,
        "sizeKb": size_kb,
        "voice": VOICE,
        "clips": clips,
    }


async def main() -> None:
    if not SCRIPTS_JSON.exists():
        print(f"Missing {SCRIPTS_JSON}", file=sys.stderr)
        sys.exit(1)
    data = json.loads(SCRIPTS_JSON.read_text(encoding="utf-8"))
    manifest = {}
    with tempfile.TemporaryDirectory() as td:
        tmp_dir = Path(td)
        for unit_id in sorted(data.keys(), key=lambda k: int(k.split("-")[1])):
            info = await build_unit(unit_id, data[unit_id], tmp_dir)
            manifest[unit_id] = info
            print(f"OK {unit_id}: {info['audioUrl']} | {info['totalSec']}s | {info['sizeKb']} KB | hash={info['spriteHash']} | clips={len(info['clips'])}", flush=True)

    OUT_MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    OUT_MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    total_kb = round(sum(v["sizeKb"] for v in manifest.values()), 1)
    print(f"Guide manifest saved: {OUT_MANIFEST} ({len(manifest)} units, {total_kb} KB total)")


if __name__ == "__main__":
    asyncio.run(main())
