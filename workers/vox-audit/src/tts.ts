// Studio Question Audio Endpoint Helpers (VoxDuel v2.7)
// - Uses existing Cloudflare Workers AI binding (`@cf/deepgram/aura-2-en`)
// - Strict privacy: accepts raw locked question text ONLY (never rewrites/fixes)
// - Sanitizes HTML, URLs, control chars, newlines, emojis; enforces <= 240 chars
// - Deterministic 24h Edge Cache key: tts-q:v1|<modelId>|<normalizedLowerText>
import type { WorkersAiBinding } from './env';
import { containsUnsafeText } from './safety';

export const TTS_MODEL = '@cf/deepgram/aura-2-en';
export const TTS_SPEAKER = 'luna';
export const TTS_MAX_CHARS = 240;
export const TTS_CACHE_TTL_SEC = 86_400; // 24h

export function sanitizeTtsQuestionText(raw: unknown): {
  ok: boolean;
  text: string;
  reason?: 'empty' | 'too_long' | 'unsafe';
} {
  const input = String(raw ?? '');
  const cleaned = input
    .replace(/<[^>]*>/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/[\r\n\t\x00-\x1f\x7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || !/[a-z0-9]/i.test(cleaned)) {
    return { ok: false, text: '', reason: 'empty' };
  }
  if (cleaned.length > TTS_MAX_CHARS) {
    return { ok: false, text: cleaned.slice(0, TTS_MAX_CHARS), reason: 'too_long' };
  }
  if (containsUnsafeText(cleaned)) {
    return { ok: false, text: '', reason: 'unsafe' };
  }
  return { ok: true, text: cleaned };
}

export function buildTtsCacheKey(modelId: string, normalizedText: string): string {
  const safeModel = String(modelId || TTS_MODEL).trim().toLowerCase();
  const safeText = String(normalizedText || '').trim().replace(/\s+/g, ' ').toLowerCase();
  return `tts-q:v2|${safeModel}|${safeText}`;
}

export function isValidMp3Bytes(bytes: Uint8Array | null | undefined): boolean {
  if (!bytes || bytes.byteLength <= 256) return false;
  // ID3v2 header ("ID3")
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return true;
  // MPEG audio frame sync (11 set bits: 0xFF 0xE0+)
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return true;
  return false;
}

export async function synthesizeQuestionSpeech(
  ai: WorkersAiBinding,
  text: string,
  modelId: string = TTS_MODEL
): Promise<Uint8Array | null> {
  const resp = await ai.run(
    modelId,
    {
      text,
      speaker: TTS_SPEAKER,
      encoding: 'mp3',
      container: 'none',
    },
    { returnRawResponse: true }
  );

  let bytes: Uint8Array | null = null;
  if (resp instanceof Response) {
    if (!resp.ok) return null;
    bytes = new Uint8Array(await resp.arrayBuffer());
  } else if (resp instanceof ReadableStream) {
    bytes = new Uint8Array(await new Response(resp).arrayBuffer());
  } else if (resp instanceof ArrayBuffer) {
    bytes = new Uint8Array(resp);
  } else if (resp instanceof Uint8Array) {
    bytes = resp;
  } else if (resp && typeof resp === 'object' && 'audio' in resp && typeof (resp as { audio: unknown }).audio === 'string') {
    const b64 = String((resp as { audio: string }).audio).replace(/^data:audio\/\w+;base64,/, '');
    const bin = atob(b64);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  }

  return isValidMp3Bytes(bytes) ? bytes : null;
}
