"""
Generates short 3-voice studio audition MP3s inside scripts/audition/ (gitignored)
comparing available UK/Irish neural voices at 48 kbps mono 24 kHz:
  - en-GB-HollieNeural
  - en-GB-OliverNeural
  - en-IE-EmilyNeural
(Note: en-GB-SoniaNeural / en-GB-RyanNeural are not exposed by edge-tts 7.4.2.)

Each audition plays 4 words: subtle, infrastructure, predominantly, markedly
in NORMAL (rate=-6%) followed by SYLLABLE-ADAPTED SLOW (-28% / -24% / -20%),
using 280 ms digital silence gutters, -50 dBFS detection, 45/90 ms pads,
linear active-RMS -16.5 dBFS + soft tanh limiter -1.5 dBFS, and Raised-Cosine
15ms/35ms windowing.
"""

from __future__ import annotations

import asyncio
import math
import re
import struct
import subprocess
import tempfile
import wave
from pathlib import Path

import edge_tts

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "scripts" / "audition"
SAMPLE_RATE = 24000
BITRATE = "48k"
GUTTER_MS = 280
BETWEEN_PAIR_MS = 380
BETWEEN_WORD_MS = 620
WORDS = ["subtle", "infrastructure", "predominantly", "markedly"]
VOICES = [
    ("01_hollie_gb_48k.mp3", "en-GB-HollieNeural"),
    ("02_oliver_gb_48k.mp3", "en-GB-OliverNeural"),
    ("03_emily_ie_48k.mp3", "en-IE-EmilyNeural"),
]


def db_to_amp(db: float) -> float:
    return 10.0 ** (db / 20.0)


def count_syllables(word: str) -> int:
    clean = re.sub(r"[^a-z]", "", word.lower())
    if not clean:
        return 1
    if len(clean) <= 3:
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


def trim_and_cosine_fade(samples: list[int]) -> list[int]:
    win = int(SAMPLE_RATE * 0.005)
    thresh = db_to_amp(-50.0)
    inv = 1.0 / 32768.0
    active = []
    for i in range(0, len(samples), win):
        c = samples[i : i + win]
        if c and math.sqrt(sum((s * inv) ** 2 for s in c) / len(c)) >= thresh:
            active.append(i // win)
    if not active:
        return samples
    s_idx = max(0, active[0] * win - int(SAMPLE_RATE * 0.045))
    e_idx = min(len(samples), (active[-1] + 1) * win + int(SAMPLE_RATE * 0.090))
    sliced = samples[s_idx:e_idx]

    # Raised-Cosine windowing: 15 ms fade-in, 35 ms fade-out
    fin = min(len(sliced) // 3, int(SAMPLE_RATE * 0.015))
    fout = min(len(sliced) // 3, int(SAMPLE_RATE * 0.035))
    out = list(sliced)
    for n in range(fin):
        g = 0.5 * (1.0 - math.cos(math.pi * n / max(1, fin)))
        out[n] = int(round(out[n] * g))
    for n in range(fout):
        g = 0.5 * (1.0 - math.cos(math.pi * n / max(1, fout)))
        out[len(out) - 1 - n] = int(round(out[len(out) - 1 - n] * g))
    return out


def normalize_constant(samples: list[int]) -> list[int]:
    win = int(SAMPLE_RATE * 0.010)
    thresh = db_to_amp(-38.0)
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
    gain = db_to_amp(-16.5) / math.sqrt(sq_sum / cnt)
    limit = db_to_amp(-1.5)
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


async def synth(word: str, voice: str, rate: str, out_mp3: Path) -> None:
    await edge_tts.Communicate(text=f"{word}.", voice=voice, rate=rate).save(str(out_mp3))


def mp3_to_wav(src: Path, dst: Path) -> None:
    subprocess.check_call(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-ac", "1", "-ar", str(SAMPLE_RATE), "-sample_fmt", "s16", str(dst)]
    )


def wav_to_mp3(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    subprocess.check_call(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-ac", "1", "-ar", str(SAMPLE_RATE), "-b:a", BITRATE, "-codec:a", "libmp3lame", "-write_xing", "1", str(dst)]
    )


async def build_voice(fname: str, voice: str, td: Path) -> None:
    master: list[int] = [0] * int(SAMPLE_RATE * GUTTER_MS / 1000)
    pair_gap = [0] * int(SAMPLE_RATE * BETWEEN_PAIR_MS / 1000)
    word_gap = [0] * int(SAMPLE_RATE * BETWEEN_WORD_MS / 1000)

    for w in WORDS:
        sr = slow_rate_bucket(w)
        nm, nw = td / f"{voice}_{w}_n.mp3", td / f"{voice}_{w}_n.wav"
        sm, sw = td / f"{voice}_{w}_s.mp3", td / f"{voice}_{w}_s.wav"
        await synth(w, voice, "-6%", nm)
        await synth(w, voice, sr, sm)
        mp3_to_wav(nm, nw)
        mp3_to_wav(sm, sw)
        master.extend(trim_and_cosine_fade(read_wav(nw)))
        master.extend(pair_gap)
        master.extend(trim_and_cosine_fade(read_wav(sw)))
        master.extend(word_gap)

    mw = td / f"{voice}_master.wav"
    write_wav(mw, normalize_constant(master))
    out_mp3 = OUT_DIR / fname
    wav_to_mp3(mw, out_mp3)
    kb = out_mp3.stat().st_size / 1024.0
    print(f"OK {fname} ({voice}, 48k, 4 words normal+slow): {kb:.1f} KB")


async def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as td:
        tdir = Path(td)
        for fname, voice in VOICES:
            await build_voice(fname, voice, tdir)


if __name__ == "__main__":
    asyncio.run(main())
