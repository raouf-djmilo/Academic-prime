// Minimal security & ICE config helpers for Cloudflare Voice Hub Worker (Revision 39)
// Zero external dependencies; Web Crypto HMAC-SHA256 for optional Telegram initData auth.

export function normalizeRoomCode(raw: string | null | undefined): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
}

export function normalizeUserId(raw: string | null | undefined): string {
  return String(raw || '')
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 48);
}

export function parseAllowedOrigins(raw: string | undefined): string[] {
  return String(
    raw ||
      'https://tgcloud.ai,https://*.tgcloud.ai,https://web.telegram.org,http://localhost:3000,http://127.0.0.1:3000'
  )
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function resolveCorsOrigin(
  originHeader: string | null,
  allowedRaw: string | undefined
): string | null {
  if (!originHeader) return null;
  let parsed: URL;
  try {
    parsed = new URL(originHeader);
  } catch {
    return null;
  }
  const normalized = `${parsed.protocol}//${parsed.host}`.toLowerCase();
  const host = parsed.hostname.toLowerCase();
  const patterns = parseAllowedOrigins(allowedRaw);
  for (const pat of patterns) {
    if (pat === normalized) return originHeader;
    if (pat.startsWith('https://*.') && parsed.protocol === 'https:') {
      const suffix = pat.slice('https://*'.length);
      if (host.endsWith(suffix) && host.length > suffix.length) {
        return originHeader;
      }
    }
    if (
      (pat === 'http://localhost:3000' || pat === 'http://127.0.0.1:3000') &&
      parsed.protocol === 'http:' &&
      (host === 'localhost' || host === '127.0.0.1')
    ) {
      return originHeader;
    }
  }
  return null;
}

export function buildCorsHeaders(allowedOrigin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Telegram-Init-Data, Range',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (allowedOrigin) headers['Access-Control-Allow-Origin'] = allowedOrigin;
  return headers;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

async function constantTimeEqualHex(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a.toLowerCase())),
    crypto.subtle.digest('SHA-256', enc.encode(b.toLowerCase())),
  ]);
  const va = new Uint8Array(ha);
  const vb = new Uint8Array(hb);
  let diff = va.length ^ vb.length;
  for (let i = 0; i < va.length; i += 1) diff |= va[i] ^ vb[i];
  return diff === 0;
}

export async function verifyTelegramInitData(
  initDataRaw: string,
  botToken: string,
  maxAgeSec = 7 * 86_400
): Promise<{ ok: boolean; userId?: string; reason?: string }> {
  const trimmed = String(initDataRaw || '').trim();
  if (!trimmed || trimmed.length > 8192) return { ok: false, reason: 'missing_init_data' };
  const params = new URLSearchParams(trimmed);
  const providedHash = (params.get('hash') || '').trim();
  if (!/^[a-f0-9]{64}$/i.test(providedHash)) return { ok: false, reason: 'invalid_hash' };
  const authDate = Number(params.get('auth_date') || 0);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(authDate) || authDate <= 0 || nowSec - authDate > maxAgeSec) {
    return { ok: false, reason: 'expired' };
  }
  const pairs: string[] = [];
  for (const [k, v] of params.entries()) {
    if (k !== 'hash') pairs.push(`${k}=${v}`);
  }
  pairs.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const enc = new TextEncoder();
  const webAppKey = await crypto.subtle.importKey(
    'raw',
    enc.encode('WebAppData'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const secretBytes = await crypto.subtle.sign('HMAC', webAppKey, enc.encode(botToken));
  const hmacKey = await crypto.subtle.importKey(
    'raw',
    secretBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = bytesToHex(new Uint8Array(await crypto.subtle.sign('HMAC', hmacKey, enc.encode(pairs.join('\n')))));
  if (!(await constantTimeEqualHex(providedHash, sig))) {
    return { ok: false, reason: 'signature_mismatch' };
  }
  try {
    const user = JSON.parse(params.get('user') || '{}') as { id?: number | string };
    if (user?.id !== undefined) return { ok: true, userId: String(user.id) };
  } catch {
    return { ok: false, reason: 'invalid_user' };
  }
  return { ok: false, reason: 'missing_user' };
}

export interface IceServerEntry {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export function buildStunServers(rawStunUrls?: string): IceServerEntry[] {
  const list = String(
    rawStunUrls || 'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302'
  )
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);
  return list.map((urls) => ({ urls }));
}

export function hasTurnEntry(servers: IceServerEntry[]): boolean {
  return servers.some((s) =>
    (Array.isArray(s.urls) ? s.urls : [s.urls]).some((u) => /^turns?:/i.test(String(u)))
  );
}
