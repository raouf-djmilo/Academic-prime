"""
Offline Multi-Speaker IELTS Listening Audio Generator
Generates crisp mono 24kHz 32kbps MP3 files + exact per-segment timestamp JSON manifest
using verified edge-tts Neural Voices (UK, AU, CA, US) and FFmpeg.

Usage:
  npx tsx -e "import { LISTENING_PACKS } from './src/data/listeningPacks'; console.log(JSON.stringify(LISTENING_PACKS))" > scripts/listening_scripts.json
  python scripts/generate_listening_audio.py
  python scripts/generate_listening_audio.py unit-1
"""

import asyncio
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import edge_tts

ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_JSON = ROOT / "scripts" / "listening_scripts.json"
OUT_AUDIO_DIR = ROOT / "public" / "audio" / "listening"
OUT_MANIFEST = ROOT / "src" / "data" / "listeningAudioManifest.json"

PAUSE_SEC = 0.38
SAMPLE_RATE = 24000
BITRATE = "32k"

# Verified live edge-tts voice pairs (checked via `python -m edge_tts --list-voices`)
VOICE_MAP = {
    # (accentCode, speaker_slot_0, speaker_slot_1)
    "UK": ("en-GB-OliverNeural", "en-GB-HollieNeural"),
    "AU": ("en-AU-WilliamMultilingualNeural", "en-AU-NatashaNeural"),
    "CA": ("en-CA-LiamNeural", "en-CA-ClaraNeural"),
    "US": ("en-US-AndrewNeural", "en-US-AvaNeural"),
}

FEMALE_NAMES = {"student", "clara", "maya", "lina", "nina", "visitor", "assistant", "caller"}


def pick_voice(accent_code: str, speaker: str, speaker_order: list[str]) -> str:
    male_voice, female_voice = VOICE_MAP.get(accent_code, VOICE_MAP["UK"])
    lower = speaker.strip().lower()
    if lower in FEMALE_NAMES:
        return female_voice
    if lower in {"clerk", "host", "omar", "tom", "ben", "sam", "manager", "lecturer", "guide", "engineer", "speaker"}:
        return male_voice
    idx = speaker_order.index(speaker) if speaker in speaker_order else 0
    return male_voice if idx % 2 == 0 else female_voice


def probe_duration(path: Path) -> float:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        text=True,
    ).strip()
    return float(out)


async def synth_turn(text: str, voice: str, out_mp3: Path) -> None:
    last_err = None
    for attempt in range(4):
        try:
            communicate = edge_tts.Communicate(text=text, voice=voice, rate="-2%")
            await communicate.save(str(out_mp3))
            return
        except Exception as err:
            last_err = err
            await asyncio.sleep(1.5 * (attempt + 1))
    raise last_err


def make_silence_wav(duration_sec: float, out_wav: Path) -> None:
    subprocess.check_call(
        [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-f",
            "lavfi",
            "-i",
            f"anullsrc=r={SAMPLE_RATE}:cl=mono",
            "-t",
            f"{duration_sec:.3f}",
            str(out_wav),
        ]
    )


def convert_to_wav(in_mp3: Path, out_wav: Path) -> None:
    subprocess.check_call(
        [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-i",
            str(in_mp3),
            "-ac",
            "1",
            "-ar",
            str(SAMPLE_RATE),
            str(out_wav),
        ]
    )


async def build_unit_audio(unit_id: str, lesson: dict, tmp_dir: Path) -> dict:
    accent_code = lesson.get("accentCode", "UK")
    transcript = lesson.get("transcript", [])
    speaker_order: list[str] = []
    for seg in transcript:
        if seg["speaker"] not in speaker_order:
            speaker_order.append(seg["speaker"])

    silence_wav = tmp_dir / "silence.wav"
    make_silence_wav(PAUSE_SEC, silence_wav)

    concat_list: list[Path] = []
    segments_meta = []
    voices_used = []
    cursor = 0.0

    for idx, seg in enumerate(transcript):
        voice = pick_voice(accent_code, seg["speaker"], speaker_order)
        if voice not in voices_used:
            voices_used.append(voice)

        turn_mp3 = tmp_dir / f"{unit_id}_{idx}.mp3"
        turn_wav = tmp_dir / f"{unit_id}_{idx}.wav"
        await synth_turn(seg["line"], voice, turn_mp3)
        convert_to_wav(turn_mp3, turn_wav)
        dur = probe_duration(turn_wav)

        start_sec = round(cursor, 2)
        end_sec = round(cursor + dur, 2)
        segments_meta.append(
            {
                "speaker": seg["speaker"],
                "voice": voice,
                "startSec": start_sec,
                "endSec": end_sec,
            }
        )
        concat_list.append(turn_wav)
        cursor += dur

        if idx < len(transcript) - 1:
            concat_list.append(silence_wav)
            cursor += PAUSE_SEC

    list_file = tmp_dir / f"{unit_id}_concat.txt"
    with list_file.open("w", encoding="utf-8") as f:
        for p in concat_list:
            safe = str(p).replace("\\", "/")
            f.write(f"file '{safe}'\n")

    OUT_AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    num = int(unit_id.split("-")[1])
    out_filename = f"unit-{num:02d}.mp3"
    final_mp3 = OUT_AUDIO_DIR / out_filename

    subprocess.check_call(
        [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(list_file),
            "-ac",
            "1",
            "-ar",
            str(SAMPLE_RATE),
            "-b:a",
            BITRATE,
            "-codec:a",
            "libmp3lame",
            str(final_mp3),
        ]
    )

    total_sec = round(probe_duration(final_mp3), 2)
    size_kb = round(final_mp3.stat().st_size / 1024, 1)

    return {
        "audioUrl": f"./audio/listening/{out_filename}",
        "totalSec": total_sec,
        "sizeKb": size_kb,
        "accentCode": accent_code,
        "voices": voices_used,
        "segments": segments_meta,
    }


async def main() -> None:
    if not SCRIPTS_JSON.exists():
        print(f"Missing {SCRIPTS_JSON}. Export LISTENING_PACKS JSON first.", file=sys.stderr)
        sys.exit(1)

    packs = json.loads(SCRIPTS_JSON.read_text(encoding="utf-8"))
    filter_ids = set(sys.argv[1:])

    manifest = {}
    if OUT_MANIFEST.exists():
        try:
            manifest = json.loads(OUT_MANIFEST.read_text(encoding="utf-8"))
        except Exception:
            manifest = {}

    with tempfile.TemporaryDirectory() as td:
        tmp_dir = Path(td)
        for unit_id in sorted(packs.keys(), key=lambda k: int(k.split("-")[1])):
            if filter_ids and unit_id not in filter_ids:
                continue
            info = await build_unit_audio(unit_id, packs[unit_id], tmp_dir)
            manifest[unit_id] = info
            OUT_MANIFEST.parent.mkdir(parents=True, exist_ok=True)
            OUT_MANIFEST.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
            print(
                f"OK {unit_id}: {info['audioUrl']} | {info['totalSec']}s | "
                f"{info['sizeKb']} KB | voices={','.join(info['voices'])}",
                flush=True,
            )

    OUT_MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    OUT_MANIFEST.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    total_kb = round(sum(v.get("sizeKb", 0) for v in manifest.values()), 1)
    print(f"Manifest saved: {OUT_MANIFEST} ({len(manifest)} units, {total_kb} KB total)")


if __name__ == "__main__":
    asyncio.run(main())
