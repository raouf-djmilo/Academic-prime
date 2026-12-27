# EchoArena Audio Bank (`/echo/v1/`) — Generation & R2 Upload Guide

This directory prepares the **72 real M4A clips** (`36 US + 36 UK`, `AAC 48kbps Mono`, `+faststart`, `150ms` head/tail silence, `2-pass linear loudnorm -16 LUFS`) and **Split Manifests** (`clips-public.json` with **zero sentence text** + `clips-private.json` server-only).

> Keep `Web Speech API` fallback active in the app until all 72 clips pass `200 OK + CORS` checks on Cloudflare R2.

## Prerequisites
- `ffmpeg` and `ffprobe` installed locally
- `GEMINI_API_KEY` set in your shell
- (Optional for Level 5) A royalty-free natural background bed **without intelligible speech** (e.g. distant cafe hum / soft room tone `.wav`)

## 1. Dry-run split manifests (0 API cost)
```bash
npx tsx scripts/generate_echo_clips.ts --dry-run --r2-base https://YOUR_R2_PUBLIC_DOMAIN
```
Confirm:
- `scripts/out/echo/v1/clips-public.json` contains **no** `text`, `hardWords`, or `targetPhonemes` fields.
- `scripts/out/echo/v1/clips-private.json` contains the full reference text and target phonemes for `EchoRoomDO` and `workers/vox-audit`.

## 2. Audition 3 clips on iPhone BEFORE generating all 72
```bash
GEMINI_API_KEY=... npx tsx scripts/generate_echo_clips.ts \
  --only s01-us,s01-uk,s27-us \
  --r2-base https://YOUR_R2_PUBLIC_DOMAIN
```
Check on iPhone / AirPods:
- First syllable is not clipped (`150ms` head pad).
- Final `-ed` / `-s` consonants are crisp (`150ms` tail pad).
- Loudness feels balanced and natural.

## 3. Generate all 72 clips
```bash
GEMINI_API_KEY=... npx tsx scripts/generate_echo_clips.ts \
  --ambient-bed ./assets/cafe_no_speech.wav \
  --r2-base https://YOUR_R2_PUBLIC_DOMAIN
```
Without `--ambient-bed`, Level 5 clips are generated clean (never white noise).

## 4. Upload to Cloudflare R2 (`/echo/v1/`) + Apply CORS
```bash
# Apply CORS so iOS WKWebView fetch() inside PRELOAD Ack succeeds
npx wrangler r2 bucket cors put YOUR_BUCKET_NAME --file scripts/echo_r2_cors.json

# Upload M4A files with immutable cache headers
for f in scripts/out/echo/v1/*.m4a; do
  name=$(basename "$f")
  npx wrangler r2 object put "YOUR_BUCKET_NAME/echo/v1/$name" \
    --file "$f" \
    --content-type "audio/mp4" \
    --cache-control "public, max-age=31536000, immutable"
done

# Upload ONLY clips-public.json to public R2 (NEVER upload clips-private.json to public bucket!)
npx wrangler r2 object put "YOUR_BUCKET_NAME/echo/v1/clips-public.json" \
  --file "scripts/out/echo/v1/clips-public.json" \
  --content-type "application/json" \
  --cache-control "public, max-age=300"
```

## 5. Verify `200 OK + CORS` before Step 2 cutover
```bash
curl -I -H "Origin: https://web.telegram.org" \
  https://YOUR_R2_PUBLIC_DOMAIN/echo/v1/s01-us.m4a
```
Confirm:
- `HTTP/2 200`
- `content-type: audio/mp4`
- `access-control-allow-origin` header present
- `cache-control: public, max-age=31536000, immutable`

Once verified, keep `clips-private.json` strictly server-side (bundled into `workers/voice-hub` & `workers/vox-audit`), then switch the client to `100% Audio-Only` (`R2-Only`, removing `Web Speech API` fallback).
