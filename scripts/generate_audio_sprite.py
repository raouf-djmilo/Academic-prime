"""
Offline Atomic Audio Sprite Generator for Listening Studio Infinite Drills.

Builds ONE single crisp mono 24kHz 32kbps MP3 Audio Sprite:
  public/audio/listening/sprite_uk_a.mp3
and exact post-encode measured manifest:
  src/data/audioSpriteManifest.json

Hardening guarantees:
1. Concatenate raw PCM WAV shards with pure digital silence gutters (180 ms).
2. Normalize with constant linear active-RMS gain (no pumping!) to -18 dBFS
   active speech RMS + peak limiter at -1.5 dBFS (and optional loudnorm check),
   then encode ONCE to MP3 32 kbps mono 24 kHz (libmp3lame).
3. Decode the FINAL MP3 back to raw PCM, detect exact shard boundaries with a
   LOW energy threshold (-46 dBFS) + safety pads (25 ms head, 40 ms tail) clamped
   inside the silence gutter so weak fricatives/plosives (f, s, th, t, k, p)
   are NEVER clipped.
4. Measure RMS_speech strictly across ACTIVE frames (ignoring silence) so Web
   Audio SNR mixing math is exact.
5. Embed SHA-256 `spriteHash` (first 8 hex chars) for cache-busting `?v=<hash8>`
   on Telegram iOS WKWebView.
6. Emit 4 stitched audition MP3s rendered FROM THE FINAL DECODED SPRITE using
   the exact same 10 ms fade-in/out & cadence pauses as audioSpriteEngine.ts.

Usage:
  python scripts/generate_audio_sprite.py
  python scripts/generate_audio_sprite.py --audition-dir scripts/audition
"""

from __future__ import annotations

import argparse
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
OUT_MP3 = ROOT / "public" / "audio" / "listening" / "sprite_uk_a.mp3"
OUT_MANIFEST = ROOT / "src" / "data" / "audioSpriteManifest.json"

VOICE = "en-GB-OliverNeural"
RATE = "-2%"
SAMPLE_RATE = 24000
BITRATE = "32k"

GUTTER_MS = 180          # Pure digital silence between shards in raw WAV
SHARD_HEAD_KEEP_MS = 30  # Pre-trim safety pad per individual shard
SHARD_TAIL_KEEP_MS = 45  # Post-trim safety pad per individual shard
TRIM_THRESH_DB = -52.0   # Gentle trim threshold for raw TTS shard silence
DETECT_THRESH_DB = -46.0 # Low detection threshold on decoded final MP3
FINAL_HEAD_PAD_MS = 25   # Safety lead before detected onset (protects f/s/th/t/k/p)
FINAL_TAIL_PAD_MS = 40   # Safety trail after detected offset
ACTIVE_FRAME_DB = -38.0  # Threshold for active-speech RMS calculation
TARGET_ACTIVE_RMS_DB = -16.5  # Loud, clear mobile speech RMS (~-16 LUFS equivalent)
PEAK_LIMIT_DB = -1.5

# (key, TTS prompt text) — tuned so en-GB-OliverNeural reads each shard crisply
# as a standalone natural British utterance.
LETTERS: list[tuple[str, str]] = [
    ("a", "A."), ("b", "B."), ("c", "C."), ("d", "D."), ("e", "E."),
    ("f", "F."), ("g", "G."), ("h", "H."), ("i", "I."), ("j", "J."),
    ("k", "K."), ("l", "L."), ("m", "M."), ("n", "N."), ("o", "O."),
    ("p", "P."), ("q", "Q."), ("r", "R."), ("s", "S."), ("t", "T."),
    ("u", "U."), ("v", "V."), ("w", "W."), ("x", "X."), ("y", "Y."),
    ("z", "zed."),
]

DIGITS_HELPERS: list[tuple[str, str]] = [
    ("0", "zero."), ("1", "one."), ("2", "two."), ("3", "three."), ("4", "four."),
    ("5", "five."), ("6", "six."), ("7", "seven."), ("8", "eight."), ("9", "nine."),
    ("oh", "oh."), ("double", "double"), ("triple", "triple"),
]

TEENS_TYS: list[tuple[str, str]] = [
    ("13", "thirteen."), ("14", "fourteen."), ("15", "fifteen."),
    ("16", "sixteen."), ("17", "seventeen."), ("18", "eighteen."), ("19", "nineteen."),
    ("20", "twenty."), ("30", "thirty."), ("40", "forty."), ("50", "fifty."),
    ("60", "sixty."), ("70", "seventy."), ("80", "eighty."), ("90", "ninety."),
    ("hundred", "hundred."), ("thousand", "thousand."), ("and", "and"),
]

ORDINALS: list[tuple[str, str]] = [
    ("1st", "first."), ("2nd", "second."), ("3rd", "third."), ("4th", "fourth."),
    ("5th", "fifth."), ("6th", "sixth."), ("7th", "seventh."), ("8th", "eighth."),
    ("9th", "ninth."), ("10th", "tenth."), ("11th", "eleventh."), ("12th", "twelfth."),
    ("13th", "thirteenth."), ("14th", "fourteenth."), ("15th", "fifteenth."),
    ("16th", "sixteenth."), ("17th", "seventeenth."), ("18th", "eighteenth."),
    ("19th", "nineteenth."), ("20th", "twentieth."), ("30th", "thirtieth."),
]

MONTHS: list[tuple[str, str]] = [
    ("january", "January."), ("february", "February."), ("march", "March."),
    ("april", "April."), ("may", "May."), ("june", "June."),
    ("july", "July."), ("august", "August."), ("september", "September."),
    ("october", "October."), ("november", "November."), ("december", "December."),
]

CONNECTORS: list[tuple[str, str]] = [
    ("pounds", "pounds."),
    ("dollars", "dollars."),
    ("euros", "euros."),
    ("percent", "percent."),
    ("actually", "actually,"),
    ("sorry", "sorry,"),
    ("i_meant", "I meant"),
    ("not", "not"),
    ("am", "A.M."),
    ("pm", "P.M."),
    ("on_the", "on the"),
    ("of", "of"),
    ("the_price_is", "the price is"),
    ("postcode", "the postcode is"),
    ("booking_ref", "the booking reference is"),
    ("extension", "extension"),
    ("room", "room"),
    ("platform", "platform"),
]

# Unit 7 Harbour Park interactive map directional chunks (natural British prosody)
MAP_SHARDS: list[tuple[str, str]] = [
    ("main_gate", "from the main gate,"),
    ("head_north", "head north"),
    ("go_straight", "continue straight"),
    ("past_the", "past the"),
    ("stone_fountain", "stone fountain,"),
    ("turn_east", "turn east toward the"),
    ("turn_west", "turn west toward the"),
    ("river_path", "river path."),
    ("on_your_left", "immediately on your left."),
    ("on_your_right", "immediately on your right."),
    ("behind_the", "directly behind the"),
    ("opposite_the", "opposite the"),
    ("ticket_office", "ticket office,"),
    ("car_park", "southern car park."),
    ("far_east_corner", "at the far eastern corner."),
    ("northwest_lawn", "on the northwest lawn."),
]

ALL_SHARDS: list[tuple[str, str]] = (
    LETTERS + DIGITS_HELPERS + TEENS_TYS + ORDINALS + MONTHS + CONNECTORS + MAP_SHARDS
)


def db_to_amp(db: float) -> float:
    return 10.0 ** (db / 20.0)


def read_wav_mono_int16(path: Path) -> list[int]:
    with wave.open(str(path), "rb") as wf:
        assert wf.getnchannels() == 1, f"Expected mono WAV: {path}"
        assert wf.getsampwidth() == 2, f"Expected 16-bit PCM WAV: {path}"
        assert wf.getframerate() == SAMPLE_RATE, f"Expected {SAMPLE_RATE} Hz: {path}"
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
    res = []
    n = len(samples)
    inv_scale = 1.0 / 32768.0
    for start in range(0, n, win_samples):
        chunk = samples[start : start + win_samples]
        if not chunk:
            break
        sq = sum((s * inv_scale) ** 2 for s in chunk)
        res.append(math.sqrt(sq / len(chunk)))
    return res


def trim_shard_pcm(samples: list[int]) -> list[int]:
    if not samples:
        return samples
    win = int(SAMPLE_RATE * 0.005)  # 5 ms window
    thresh = db_to_amp(TRIM_THRESH_DB)
    rms_vals = window_rms_list(samples, win)
    active = [i for i, r in enumerate(rms_vals) if r >= thresh]
    if not active:
        return samples
    head_pad = int(SAMPLE_RATE * SHARD_HEAD_KEEP_MS / 1000)
    tail_pad = int(SAMPLE_RATE * SHARD_TAIL_KEEP_MS / 1000)
    s_idx = max(0, active[0] * win - head_pad)
    e_idx = min(len(samples), (active[-1] + 1) * win + tail_pad)
    return samples[s_idx:e_idx]


def compute_active_rms(samples: list[int], thresh_db: float = ACTIVE_FRAME_DB) -> float:
    win = int(SAMPLE_RATE * 0.010)  # 10 ms frame
    thresh = db_to_amp(thresh_db)
    inv_scale = 1.0 / 32768.0
    active_sq = 0.0
    active_count = 0
    for start in range(0, len(samples), win):
        chunk = samples[start : start + win]
        if not chunk:
            break
        sq = sum((s * inv_scale) ** 2 for s in chunk)
        rms = math.sqrt(sq / len(chunk))
        if rms >= thresh:
            active_sq += sq
            active_count += len(chunk)
    if active_count == 0:
        return 0.0
    return math.sqrt(active_sq / active_count)


def apply_constant_gain_and_soft_limit(samples: list[int]) -> list[int]:
    """
    Normalize sprite using ONE constant linear gain matched to active speech RMS
    so every shard preserves natural relative dynamics without pumping.
    Applies soft knee limiting above -1.5 dBFS.
    """
    active_rms = compute_active_rms(samples, ACTIVE_FRAME_DB)
    if active_rms <= 1e-6:
        return samples
    target_rms = db_to_amp(TARGET_ACTIVE_RMS_DB)
    gain = target_rms / active_rms
    peak_limit = db_to_amp(PEAK_LIMIT_DB)
    knee_start = peak_limit * 0.80
    out: list[int] = []
    inv_scale = 1.0 / 32768.0
    for s in samples:
        x = s * inv_scale * gain
        ax = abs(x)
        if ax > knee_start:
            # Smooth soft saturation above knee_start, asymptotic to peak_limit
            excess = ax - knee_start
            span = max(1e-6, peak_limit - knee_start)
            compressed = knee_start + span * math.tanh(excess / span)
            x = math.copysign(compressed, x)
        out.append(max(-32768, min(32767, int(round(x * 32767.0)))))
    return out


async def synth_shard(text: str, out_mp3: Path) -> None:
    last_err = None
    for attempt in range(5):
        try:
            communicate = edge_tts.Communicate(text=text, voice=VOICE, rate=RATE)
            await communicate.save(str(out_mp3))
            return
        except Exception as err:
            last_err = err
            await asyncio.sleep(1.2 * (attempt + 1))
    raise RuntimeError(f"Failed TTS for {text!r}: {last_err}")


def mp3_to_wav(in_mp3: Path, out_wav: Path) -> None:
    subprocess.check_call(
        [
            "ffmpeg", "-y", "-loglevel", "error",
            "-i", str(in_mp3),
            "-ac", "1", "-ar", str(SAMPLE_RATE),
            "-sample_fmt", "s16",
            str(out_wav),
        ]
    )


def wav_to_mp3(in_wav: Path, out_mp3: Path) -> None:
    out_mp3.parent.mkdir(parents=True, exist_ok=True)
    subprocess.check_call(
        [
            "ffmpeg", "-y", "-loglevel", "error",
            "-i", str(in_wav),
            "-ac", "1", "-ar", str(SAMPLE_RATE),
            "-b:a", BITRATE,
            "-codec:a", "libmp3lame",
            "-write_xing", "1",
            str(out_mp3),
        ]
    )


def measure_final_offsets(
    decoded_samples: list[int],
    expected_windows: list[tuple[str, int, int]],
) -> dict[str, list[int]]:
    """
    Detect exact [startMs, endMs] per shard from the DECODED final MP3.
    First measures global encoder delay from the very first active onset,
    then locates exact active bounds inside each shard's expected gutter window
    at a low -46 dBFS threshold, applying 25 ms head + 40 ms tail safety pads.
    """
    win = int(SAMPLE_RATE * 0.005)  # 5 ms resolution
    thresh = db_to_amp(DETECT_THRESH_DB)
    rms_vals = window_rms_list(decoded_samples, win)

    # Estimate global MP3 encoder delay from first shard onset
    first_key, first_s, first_e = expected_windows[0]
    search_end_win = min(len(rms_vals), (first_e + int(SAMPLE_RATE * 0.12)) // win)
    global_delay_samples = 0
    for wi in range(search_end_win):
        if rms_vals[wi] >= thresh:
            detected_first = wi * win
            # Raw shard starts after SHARD_HEAD_KEEP_MS inside first_s
            approx_raw_onset = first_s + int(SAMPLE_RATE * SHARD_HEAD_KEEP_MS / 1000)
            delta = detected_first - approx_raw_onset
            # Only trust small realistic MP3 encoder delays (-40 ms .. +100 ms)
            if -int(SAMPLE_RATE * 0.04) <= delta <= int(SAMPLE_RATE * 0.10):
                global_delay_samples = delta
            break

    gutter_half = int(SAMPLE_RATE * (GUTTER_MS / 2.0) / 1000)
    head_pad = int(SAMPLE_RATE * FINAL_HEAD_PAD_MS / 1000)
    tail_pad = int(SAMPLE_RATE * FINAL_TAIL_PAD_MS / 1000)
    n_samples = len(decoded_samples)

    manifest_shards: dict[str, list[int]] = {}
    prev_end_sample = 0

    for idx, (key, raw_s, raw_e) in enumerate(expected_windows):
        shifted_s = max(0, raw_s + global_delay_samples)
        shifted_e = min(n_samples, raw_e + global_delay_samples)
        # Bound search window strictly to midpoint of neighboring gutters
        bound_lo = max(prev_end_sample, shifted_s - gutter_half)
        bound_hi = min(n_samples, shifted_e + gutter_half)
        if idx == 0:
            bound_lo = 0
        if idx == len(expected_windows) - 1:
            bound_hi = n_samples

        wi_lo = bound_lo // win
        wi_hi = min(len(rms_vals), (bound_hi + win - 1) // win)
        active = [wi for wi in range(wi_lo, wi_hi) if rms_vals[wi] >= thresh]

        if active:
            final_s = max(bound_lo, active[0] * win - head_pad)
            final_e = min(bound_hi, (active[-1] + 1) * win + tail_pad)
        else:
            # Fallback to shifted raw window if ultra-quiet
            final_s = shifted_s
            final_e = shifted_e

        if final_e <= final_s + int(SAMPLE_RATE * 0.05):
            final_e = min(bound_hi, final_s + int(SAMPLE_RATE * 0.12))

        prev_end_sample = final_e
        start_ms = int(round(final_s * 1000.0 / SAMPLE_RATE))
        end_ms = int(round(final_e * 1000.0 / SAMPLE_RATE))
        manifest_shards[key] = [start_ms, end_ms]

    return manifest_shards


def render_audition_clip(
    decoded_samples: list[int],
    shards: dict[str, list[int]],
    sequence: list[tuple[str, int]],
    out_mp3: Path,
    tmp_dir: Path,
) -> None:
    """Stitch tokens directly from the DECODED final MP3 using 10 ms fades."""
    fade_len = int(SAMPLE_RATE * 0.010)
    assembled: list[int] = []
    for key, pause_after_ms in sequence:
        if key not in shards:
            raise KeyError(f"Missing shard for audition: {key}")
        s_ms, e_ms = shards[key]
        s_idx = max(0, int(round(s_ms * SAMPLE_RATE / 1000.0)))
        e_idx = min(len(decoded_samples), int(round(e_ms * SAMPLE_RATE / 1000.0)))
        chunk = list(decoded_samples[s_idx:e_idx])
        fl = min(fade_len, len(chunk) // 4)
        for i in range(fl):
            gain = i / float(fl)
            chunk[i] = int(round(chunk[i] * gain))
            chunk[-(i + 1)] = int(round(chunk[-(i + 1)] * gain))
        assembled.extend(chunk)
        if pause_after_ms > 0:
            assembled.extend([0] * int(round(pause_after_ms * SAMPLE_RATE / 1000.0)))

    wav_path = tmp_dir / f"{out_mp3.stem}.wav"
    write_wav_mono_int16(wav_path, assembled)
    wav_to_mp3(wav_path, out_mp3)


async def build_sprite(audition_dir: Path | None) -> None:
    print(f"Synthesizing {len(ALL_SHARDS)} shards using {VOICE} (rate={RATE})...", flush=True)
    gutter_samples = [0] * int(SAMPLE_RATE * GUTTER_MS / 1000)

    with tempfile.TemporaryDirectory() as td:
        tmp_dir = Path(td)
        sem = asyncio.Semaphore(4)
        shard_pcm: dict[str, list[int]] = {}

        async def worker(idx: int, key: str, text: str) -> None:
            async with sem:
                mp3_p = tmp_dir / f"s_{idx:03d}_{key}.mp3"
                wav_p = tmp_dir / f"s_{idx:03d}_{key}.wav"
                await synth_shard(text, mp3_p)
                mp3_to_wav(mp3_p, wav_p)
                raw = read_wav_mono_int16(wav_p)
                shard_pcm[key] = trim_shard_pcm(raw)

        await asyncio.gather(
            *(worker(i, k, t) for i, (k, t) in enumerate(ALL_SHARDS))
        )

        # Concatenate raw PCM WAV with pure digital silence gutters
        master_pcm: list[int] = list(gutter_samples)  # Leading safety gutter
        expected_windows: list[tuple[str, int, int]] = []
        for idx, (key, _) in enumerate(ALL_SHARDS):
            pcm = shard_pcm[key]
            start_samp = len(master_pcm)
            master_pcm.extend(pcm)
            end_samp = len(master_pcm)
            expected_windows.append((key, start_samp, end_samp))
            master_pcm.extend(gutter_samples)

        # Constant linear normalization to target active speech RMS + soft peak limit
        norm_pcm = apply_constant_gain_and_soft_limit(master_pcm)
        master_wav = tmp_dir / "sprite_master.wav"
        write_wav_mono_int16(master_wav, norm_pcm)

        # Encode ONCE to final MP3
        wav_to_mp3(master_wav, OUT_MP3)

        # Compute SHA-256 hash8 for WKWebView cache busting
        mp3_bytes = OUT_MP3.read_bytes()
        sprite_hash = hashlib.sha256(mp3_bytes).hexdigest()[:8]
        size_kb = round(len(mp3_bytes) / 1024.0, 1)

        # Decode FINAL MP3 back to raw PCM for exact offset measurement & active RMS
        decoded_wav = tmp_dir / "sprite_decoded.wav"
        mp3_to_wav(OUT_MP3, decoded_wav)
        decoded_samples = read_wav_mono_int16(decoded_wav)
        total_sec = round(len(decoded_samples) / float(SAMPLE_RATE), 2)

        shards_map = measure_final_offsets(decoded_samples, expected_windows)
        speech_rms = round(compute_active_rms(decoded_samples, ACTIVE_FRAME_DB), 5)

        # Strict sanity checks (zero overlaps, positive durations, all keys present)
        prev_end = -1
        for key, _ in ALL_SHARDS:
            s_ms, e_ms = shards_map[key]
            assert e_ms > s_ms, f"Bad duration for {key}: {s_ms}..{e_ms}"
            assert s_ms >= prev_end, f"Overlap at {key}: {s_ms} < {prev_end}"
            prev_end = e_ms

        manifest = {
            "version": 1,
            "voice": VOICE,
            "accentCode": "UK",
            "audioUrl": "./audio/listening/sprite_uk_a.mp3",
            "spriteHash": sprite_hash,
            "sampleRate": SAMPLE_RATE,
            "bitrate": BITRATE,
            "totalSec": total_sec,
            "sizeKb": size_kb,
            "shardCount": len(shards_map),
            "speechRms": speech_rms,
            "shards": shards_map,
        }
        OUT_MANIFEST.parent.mkdir(parents=True, exist_ok=True)
        OUT_MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

        print(
            f"OK sprite: {OUT_MP3} | {total_sec}s | {size_kb} KB | "
            f"shards={len(shards_map)} | hash={sprite_hash} | speechRms={speech_rms}",
            flush=True,
        )

        # Render 4 stitched audition clips from the FINAL decoded sprite
        if audition_dir is not None:
            audition_dir.mkdir(parents=True, exist_ok=True)
            auditions = [
                (
                    "01_fifteen_vs_fifty.mp3",
                    [
                        ("the_price_is", 60),
                        ("15", 45),
                        ("pounds", 360),
                        ("actually", 120),
                        ("sorry", 100),
                        ("i_meant", 80),
                        ("50", 45),
                        ("pounds", 180),
                    ],
                ),
                (
                    "02_october_fifteenth.mp3",
                    [
                        ("on_the", 50),
                        ("12th", 45),
                        ("of", 45),
                        ("october", 360),
                        ("actually", 120),
                        ("sorry", 100),
                        ("i_meant", 80),
                        ("15th", 45),
                        ("of", 45),
                        ("october", 180),
                    ],
                ),
                (
                    "03_postcode_phone.mp3",
                    [
                        ("postcode", 110),
                        ("s", 85), ("w", 85), ("1", 85), ("4", 290),
                        ("8", 85), ("b", 85), ("t", 340),
                        ("booking_ref", 110),
                        ("0", 85), ("7", 260), ("double", 55), ("4", 85),
                        ("9", 85), ("oh", 180),
                    ],
                ),
                (
                    "04_unit7_directions.mp3",
                    [
                        ("main_gate", 120),
                        ("head_north", 90),
                        ("go_straight", 90),
                        ("past_the", 40),
                        ("stone_fountain", 150),
                        ("turn_east", 50),
                        ("river_path", 140),
                        ("far_east_corner", 180),
                    ],
                ),
            ]
            for filename, seq in auditions:
                out_p = audition_dir / filename
                render_audition_clip(decoded_samples, shards_map, seq, out_p, tmp_dir)
                kb = round(out_p.stat().st_size / 1024.0, 1)
                print(f"AUDITION {out_p} ({kb} KB)", flush=True)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--audition-dir",
        type=Path,
        default=ROOT / "scripts" / "audition",
        help="Directory to write 4 stitched ear-check MP3 files",
    )
    args = parser.parse_args()
    asyncio.run(build_sprite(args.audition_dir))


if __name__ == "__main__":
    main()
