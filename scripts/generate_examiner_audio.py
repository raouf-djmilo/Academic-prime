"""
Offline Per-Unit Speaking Examiner & Model Audio Sprite Generator (Revision 15).

Builds 12 compact lazy-loaded MP3 sprites:
  public/audio/speaking/examiner_u{1..12}.mp3  (32 kbps mono 24 kHz, en-GB-OliverNeural)
and exact post-decode measured manifest:
  src/data/examinerAudioManifest.json

Each unit sprite packs 2 clean clips:
  - prompt (Examiner question)
  - model  (Band 7.5-8.0 model response)
Zero robotic window.speechSynthesis fallback!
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
SCRIPTS_JSON = ROOT / "scripts" / "examiner_scripts.json"
OUT_DIR = ROOT / "public" / "audio" / "speaking"
OUT_MANIFEST = ROOT / "src" / "data" / "examinerAudioManifest.json"

VOICE = "en-GB-OliverNeural"
RATE = "-4%"
SAMPLE_RATE = 24000
BITRATE = "32k"

GUTTER_MS = 220
SHARD_HEAD_KEEP_MS = 35
SHARD_TAIL_KEEP_MS = 55
TRIM_THRESH_DB = -52.0
DETECT_THRESH_DB = -48.0
FINAL_HEAD_PAD_MS = 30
FINAL_TAIL_PAD_MS = 55
ACTIVE_FRAME_DB = -38.0
TARGET_ACTIVE_RMS_DB = -16.5
PEAK_LIMIT_DB = -1.5


def db_to_amp(db: float) -> float:
    return 10.0 ** (db / 20.0)


def read_wav(p: Path) -> list[int]:
    with wave.open(str(p), "rb") as wf:
        raw = wf.readframes(wf.getnframes())
    return list(struct.unpack(f"<{len(raw) // 2}h", raw))


def write_wav(p: Path, samples: list[int]) -> None:
    clamped = [max(-32768, min(32767, int(s))) for s in samples]
    with wave.open(str(p), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(struct.pack(f"<{len(clamped)}h", *clamped))


def window_rms(samples: list[int], win: int) -> list[float]:
    inv = 1.0 / 32768.0
    out = []
    for i in range(0, len(samples), win):
        c = samples[i : i + win]
        if not c:
            break
        out.append(math.sqrt(sum((s * inv) ** 2 for s in c) / len(c)))
    return out


def trim_pcm(samples: list[int]) -> list[int]:
    win = int(SAMPLE_RATE * 0.005)
    thresh = db_to_amp(TRIM_THRESH_DB)
    rms = window_rms(samples, win)
    active = [i for i, r in enumerate(rms) if r >= thresh]
    if not active:
        return samples
    s_idx = max(0, active[0] * win - int(SAMPLE_RATE * SHARD_HEAD_KEEP_MS / 1000))
    e_idx = min(len(samples), (active[-1] + 1) * win + int(SAMPLE_RATE * SHARD_TAIL_KEEP_MS / 1000))
    return samples[s_idx:e_idx]


def apply_gain(samples: list[int]) -> list[int]:
    win = int(SAMPLE_RATE * 0.010)
    thresh = db_to_amp(ACTIVE_FRAME_DB)
    inv = 1.0 / 32768.0
    sq_sum = 0.0
    cnt = 0
    for i in range(0, len(samples), win):
        c = samples[i : i + win]
        if not c:
            break
        sq = sum((s * inv) ** 2 for s in c)
        if math.sqrt(sq / len(c)) >= thresh:
            sq_sum += sq
            cnt += len(c)
    if cnt == 0:
        return samples
    gain = db_to_amp(TARGET_ACTIVE_RMS_DB) / math.sqrt(sq_sum / cnt)
    limit = db_to_amp(PEAK_LIMIT_DB)
    knee = limit * 0.80
    span = max(1e-6, limit - knee)
    out = []
    for s in samples:
        x = s * inv * gain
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
            await asyncio.sleep(1.0 * (attempt + 1))
    raise RuntimeError(f"TTS failed for {text[:32]!r}: {last_err}")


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
    rms = window_rms(decoded, win)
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
        active = [w for w in range(lo // win, min(len(rms), (hi + win - 1) // win)) if rms[w] >= thresh]
        if active:
            fs = max(lo, active[0] * win - head_pad)
            fe = min(hi, (active[-1] + 1) * win + tail_pad)
        else:
            fs, fe = max(lo, rs + delay), min(hi, re + delay)
        prev_end = fe
        clips[key] = [int(round(fs * 1000.0 / SAMPLE_RATE)), int(round(fe * 1000.0 / SAMPLE_RATE))]
    return clips


async def build_unit(unit_id: str, items: dict[str, str], tmp_dir: Path) -> dict:
    num = int(unit_id.split("-")[1])
    out_name = f"examiner_u{num}.mp3"
    out_mp3 = OUT_DIR / out_name
    gutter = [0] * int(SAMPLE_RATE * GUTTER_MS / 1000)
    ordered = ["prompt", "model"]
    pcm_by_key: dict[str, list[int]] = {}
    for k in ordered:
        mp = tmp_dir / f"{unit_id}_{k}.mp3"
        wp = tmp_dir / f"{unit_id}_{k}.wav"
        await synth(items[k], mp)
        mp3_to_wav(mp, wp)
        pcm_by_key[k] = trim_pcm(read_wav(wp))

    master: list[int] = list(gutter)
    expected: list[tuple[str, int, int]] = []
    for k in ordered:
        s = len(master)
        master.extend(pcm_by_key[k])
        expected.append((k, s, len(master)))
        master.extend(gutter)

    mw = tmp_dir / f"{unit_id}_master.wav"
    write_wav(mw, apply_gain(master))
    wav_to_mp3(mw, out_mp3)

    b = out_mp3.read_bytes()
    h8 = hashlib.sha256(b).hexdigest()[:8]
    size_kb = round(len(b) / 1024.0, 1)

    dw = tmp_dir / f"{unit_id}_decoded.wav"
    mp3_to_wav(out_mp3, dw)
    decoded = read_wav(dw)
    clips = measure_offsets(decoded, expected)
    for k in ordered:
        assert clips[k][1] > clips[k][0], f"{unit_id}:{k} empty"
    assert clips["model"][0] >= clips["prompt"][1], f"{unit_id} overlap"

    return {
        "audioUrl": f"./audio/speaking/{out_name}",
        "spriteHash": h8,
        "totalSec": round(len(decoded) / float(SAMPLE_RATE), 2),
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
        tdir = Path(td)
        for uid in sorted(data.keys(), key=lambda x: int(x.split("-")[1])):
            info = await build_unit(uid, data[uid], tdir)
            manifest[uid] = info
            print(f"OK {uid}: {info['sizeKb']} KB ({info['totalSec']}s, hash={info['spriteHash']})", flush=True)
    OUT_MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    total_kb = round(sum(v["sizeKb"] for v in manifest.values()), 1)
    print(f"Examiner manifest saved: {len(manifest)} units, {total_kb} KB total")


if __name__ == "__main__":
    asyncio.run(main())
