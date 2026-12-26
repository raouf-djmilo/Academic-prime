// HMAC-SHA256 URL Verification & Strict Telegram-Only SSRF Avatar Guard
// - Constant-time signature verification via Web Crypto SHA-256 + timingSafeEqual
// - Strict allowlist of Telegram avatar CDN hostnames (blocks SSRF, private IPs, arbitrary redirects)
// - Bounded streaming read (256 KB max) + JPEG/PNG magic byte verification

const MAX_AVATAR_BYTES = 262_144; // 256 KB hard cap
const AVATAR_TIMEOUT_MS = 900; // fast fail -> initials fallback so Telegram never times out
const MAX_REDIRECT_HOPS = 2;

const ALLOWED_TELESCOPE_RE = /^cdn[1-9]\d?\.telesco\.pe$/i;
const ALLOWED_TELEGRAM_CDN_RE = /^cdn[1-9]\d?\.telegram-cdn\.org$/i;

export function buildCanonicalSignPayload(pathname: string, searchParams: URLSearchParams): string {
  const normalizedPath = pathname === '/card.jpeg' ? '/card.jpg' : pathname;
  const entries: Array<[string, string]> = [];
  for (const [k, v] of searchParams.entries()) {
    if (k === 'sig') continue;
    entries.push([k, v]);
  }
  entries.sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1));
  const qs = entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  return `${normalizedPath}?${qs}`;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export async function computeHmacSha256Base64Url(message: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return bytesToBase64Url(new Uint8Array(sigBuf));
}

async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const subtle = crypto.subtle as SubtleCrypto & {
    timingSafeEqual?: (a: ArrayBuffer | ArrayBufferView, b: ArrayBuffer | ArrayBufferView) => boolean;
  };
  if (typeof subtle.timingSafeEqual === 'function') {
    return subtle.timingSafeEqual(hashA, hashB);
  }
  const viewA = new Uint8Array(hashA);
  const viewB = new Uint8Array(hashB);
  let diff = viewA.length ^ viewB.length;
  for (let i = 0; i < viewA.length; i += 1) {
    diff |= viewA[i] ^ viewB[i];
  }
  return diff === 0;
}

export async function verifySignedCardRequest(
  url: URL,
  secret: string,
  nowSec: number = Math.floor(Date.now() / 1000)
): Promise<{ ok: boolean; reason?: string }> {
  if (!secret || secret.length < 16) {
    return { ok: false, reason: 'secret_unconfigured' };
  }

  const providedSig = (url.searchParams.get('sig') || '').trim();
  if (!providedSig || providedSig.length < 32 || providedSig.length > 128) {
    return { ok: false, reason: 'missing_signature' };
  }

  const expRaw = url.searchParams.get('exp');
  if (expRaw !== null && expRaw.trim() !== '') {
    const expSec = Number(expRaw);
    if (!Number.isFinite(expSec) || expSec < nowSec) {
      return { ok: false, reason: 'signature_expired' };
    }
  }

  const canonical = buildCanonicalSignPayload(url.pathname, url.searchParams);
  const expectedSig = await computeHmacSha256Base64Url(canonical, secret);
  const matched = await constantTimeEqual(providedSig, expectedSig);
  return matched ? { ok: true } : { ok: false, reason: 'invalid_signature' };
}

/**
 * Strict Telegram-only avatar allowlist (SSRF protection).
 * Allows ONLY:
 * - https://t.me/i/userpic/...
 * - https://cdn<N>.telesco.pe/...
 * - https://cdn<N>.telegram-cdn.org/...
 */
export function isAllowedTelegramAvatarUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 512) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port !== '') return false;

  const host = parsed.hostname.toLowerCase();
  if (host === 't.me') {
    return parsed.pathname.startsWith('/i/userpic/') && !parsed.pathname.includes('..');
  }
  if (ALLOWED_TELESCOPE_RE.test(host) || ALLOWED_TELEGRAM_CDN_RE.test(host)) {
    return !parsed.pathname.includes('..');
  }
  return false;
}

function detectImageMime(bytes: Uint8Array): 'image/jpeg' | 'image/png' | null {
  if (bytes.length < 12) return null;
  // JPEG magic: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG magic: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  return null;
}

async function readBoundedBytes(response: Response, maxBytes: number): Promise<Uint8Array | null> {
  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > maxBytes) return null;
  if (!response.body) return null;

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Fetches an allowlisted Telegram avatar with manual redirect re-validation,
 * 1.5s timeout, 256 KB hard cap, and JPEG/PNG magic-byte verification.
 * Returns a data URI ready to embed inside SVG <image href="..."/> or null on fallback.
 */
export async function fetchTelegramAvatarDataUri(rawUrl: string): Promise<string | null> {
  if (!isAllowedTelegramAvatarUrl(rawUrl)) return null;

  let currentUrl = rawUrl.trim();
  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
    if (!isAllowedTelegramAvatarUrl(currentUrl)) return null;

    let res: Response;
    try {
      res = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(AVATAR_TIMEOUT_MS),
        headers: {
          Accept: 'image/jpeg, image/png',
          'User-Agent': 'PremiumAcademicCardRenderer/1.0',
        },
      });
    } catch {
      return null;
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) return null;
      try {
        currentUrl = new URL(location, currentUrl).toString();
      } catch {
        return null;
      }
      continue;
    }

    if (!res.ok) return null;

    const bytes = await readBoundedBytes(res, MAX_AVATAR_BYTES);
    if (!bytes) return null;

    const mime = detectImageMime(bytes);
    if (!mime) return null;

    return `data:${mime};base64,${bytesToBase64(bytes)}`;
  }

  return null;
}
