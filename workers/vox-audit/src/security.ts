// Security, Auth, CORS, Cost Guard & Digest Utilities for VoxDuel Audit Worker (Revision 31)
// - Mandatory Telegram WebApp initData HMAC-SHA256 verification (Web Crypto, constant-time)
// - Strict origin allowlist matching tgcloud.ai, *.tgcloud.ai, web.telegram.org, localhost
// - Hard audio limits (<= 80 KB, <= 12s) + per-user sliding-window rate cap
// - SHA-256 content digest for 0-token Edge Cache deduplication

export const DEFAULT_MAX_AUDIO_BYTES = 262_144; // 256 KB (safe for long iOS/Chrome Answerer recordings)
export const DEFAULT_MAX_AUDIO_SEC = 12;
export const INIT_DATA_MAX_AGE_SEC = 86_400; // 24h open Mini App session tolerance
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 24;

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/aac',
  'audio/ogg',
  'audio/wav',
  'audio/x-m4a',
  'video/mp4',
]);

export function normalizeAudioMime(rawMime: string): string {
  const base = String(rawMime || '')
    .toLowerCase()
    .split(';')[0]
    .trim();
  if (base === 'video/mp4' || base === 'audio/x-m4a') return 'audio/mp4';
  if (base === 'audio/mp3') return 'audio/mpeg';
  return ALLOWED_AUDIO_MIMES.has(base) ? base : 'audio/webm';
}

export function isAllowedAudioMime(rawMime: string): boolean {
  if (!rawMime) return false;
  const base = String(rawMime).toLowerCase().split(';')[0].trim();
  return ALLOWED_AUDIO_MIMES.has(base);
}

export function parseAllowedOrigins(raw: string | undefined): string[] {
  return String(
    raw || 'https://tgcloud.ai,https://*.tgcloud.ai,https://web.telegram.org,http://localhost:3000,http://127.0.0.1:3000'
  )
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function resolveCorsOrigin(originHeader: string | null, allowedRaw: string | undefined): string | null {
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
      const suffix = pat.slice('https://*'.length); // e.g. ".tgcloud.ai"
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
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Telegram-Init-Data',
    'Access-Control-Expose-Headers': 'Server-Timing, X-Audit-Timing, X-Audit-Cache, X-Audit-Ms, X-Audio-Cache',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (allowedOrigin) {
    headers['Access-Control-Allow-Origin'] = allowedOrigin;
  }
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
  const subtle = crypto.subtle as SubtleCrypto & {
    timingSafeEqual?: (x: ArrayBuffer | ArrayBufferView, y: ArrayBuffer | ArrayBufferView) => boolean;
  };
  if (typeof subtle.timingSafeEqual === 'function') {
    return subtle.timingSafeEqual(ha, hb);
  }
  const va = new Uint8Array(ha);
  const vb = new Uint8Array(hb);
  let diff = va.length ^ vb.length;
  for (let i = 0; i < va.length; i += 1) {
    diff |= va[i] ^ vb[i];
  }
  return diff === 0;
}

export async function sha256Hex(parts: Array<string | Uint8Array>): Promise<string> {
  const enc = new TextEncoder();
  const chunks = parts.map((p) => (typeof p === 'string' ? enc.encode(p) : p));
  let total = 0;
  for (const c of chunks) total += c.byteLength + 1;
  const buf = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    buf.set(c, offset);
    offset += c.byteLength;
    buf[offset] = 0x1f; // unit separator avoids concatenation ambiguity
    offset += 1;
  }
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return bytesToHex(new Uint8Array(digest));
}

export interface InitDataVerifyResult {
  ok: boolean;
  userId?: string;
  reason?: string;
}

/**
 * Verifies Telegram Mini App initData per official specification:
 *   secret_key = HMAC_SHA256(key="WebAppData", message=botToken)
 *   hash       = hex(HMAC_SHA256(key=secret_key, message=sorted(k=v joined by '\n')))
 */
export async function verifyTelegramInitData(
  initDataRaw: string,
  botToken: string,
  nowSec: number = Math.floor(Date.now() / 1000)
): Promise<InitDataVerifyResult> {
  if (!botToken || botToken.length < 10) {
    return { ok: false, reason: 'bot_token_unconfigured' };
  }
  const trimmed = String(initDataRaw || '').trim();
  if (!trimmed || trimmed.length > 8192) {
    return { ok: false, reason: 'missing_init_data' };
  }

  const params = new URLSearchParams(trimmed);
  const providedHash = (params.get('hash') || '').trim();
  if (!/^[a-f0-9]{64}$/i.test(providedHash)) {
    return { ok: false, reason: 'missing_or_invalid_hash' };
  }

  const authDateRaw = params.get('auth_date');
  const authDate = Number(authDateRaw || 0);
  if (!Number.isFinite(authDate) || authDate <= 0 || nowSec - authDate > INIT_DATA_MAX_AGE_SEC) {
    return { ok: false, reason: 'init_data_expired' };
  }

  const pairs: string[] = [];
  for (const [key, val] of params.entries()) {
    if (key === 'hash') continue;
    pairs.push(`${key}=${val}`);
  }
  pairs.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const dataCheckString = pairs.join('\n');

  const enc = new TextEncoder();
  const webAppKey = await crypto.subtle.importKey(
    'raw',
    enc.encode('WebAppData'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const secretKeyBytes = await crypto.subtle.sign('HMAC', webAppKey, enc.encode(botToken));
  const hmacKey = await crypto.subtle.importKey(
    'raw',
    secretKeyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBytes = await crypto.subtle.sign('HMAC', hmacKey, enc.encode(dataCheckString));
  const expectedHash = bytesToHex(new Uint8Array(sigBytes));

  const valid = await constantTimeEqualHex(providedHash, expectedHash);
  if (!valid) {
    return { ok: false, reason: 'signature_mismatch' };
  }

  let userId = '';
  const userJson = params.get('user');
  if (userJson) {
    try {
      const parsed = JSON.parse(userJson) as { id?: number | string };
      if (parsed?.id !== undefined) userId = String(parsed.id);
    } catch {
      return { ok: false, reason: 'invalid_user_json' };
    }
  }
  if (!userId) {
    return { ok: false, reason: 'missing_user_id' };
  }

  return { ok: true, userId };
}

export function validateAudioBounds(
  byteLength: number,
  durationSec: number,
  maxBytes: number = DEFAULT_MAX_AUDIO_BYTES,
  maxSec: number = DEFAULT_MAX_AUDIO_SEC
): { ok: boolean; status?: number; reason?: string } {
  if (!Number.isFinite(durationSec) || durationSec < 0) {
    return { ok: false, status: 400, reason: 'invalid_duration' };
  }
  if (durationSec > maxSec + 0.5) {
    return { ok: false, status: 400, reason: `audio_too_long_max_${maxSec}s` };
  }
  if (byteLength > maxBytes) {
    return { ok: false, status: 413, reason: `audio_too_large_max_${maxBytes}_bytes` };
  }
  return { ok: true };
}

// Lightweight per-isolate sliding-window rate guard (prevents spamming Gemini credits)
const userBuckets = new Map<string, number[]>();

export function checkPerUserRateLimit(userId: string, nowMs: number = Date.now()): boolean {
  const key = userId || 'anon';
  const prev = userBuckets.get(key) || [];
  const cutoff = nowMs - RATE_WINDOW_MS;
  const recent = prev.filter((ts) => ts > cutoff);
  if (recent.length >= RATE_MAX_REQUESTS) {
    userBuckets.set(key, recent);
    return false;
  }
  recent.push(nowMs);
  userBuckets.set(key, recent);
  if (userBuckets.size > 2000) {
    for (const [k, arr] of userBuckets.entries()) {
      if (arr.length === 0 || arr[arr.length - 1] <= cutoff) {
        userBuckets.delete(k);
      }
    }
  }
  return true;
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

// ============================================================================
// CRYPTOGRAPHIC HMAC-SHA256 AUDIT PASS VERIFIER & GEMINI AUDIO CIRCUIT BREAKER
// Strictly prevents clients from ever spoofing Gold tier or draining Gemini Audio.
// ============================================================================

export type SilentEngineTier = 'silver' | 'gold';

export interface SignedAuditPass {
  v?: number;
  roomCode?: string;
  gameId?: string;
  tier?: string;
  maxRounds?: number;
  hostUserId?: string;
  allowedUsers?: string[];
  exp?: number;
  sig?: string;
}

export function resolveAuditSigningSecret(env: {
  AUDIT_SIGNING_SECRET?: string;
  ECHO_SETTLE_SECRET?: string;
  TELEGRAM_BOT_TOKEN?: string;
}): string {
  const direct = String(env.AUDIT_SIGNING_SECRET || '').trim();
  if (direct) return direct;
  const settle = String(env.ECHO_SETTLE_SECRET || '').trim();
  if (settle) return settle;
  const bot = String(env.TELEGRAM_BOT_TOKEN || '').trim();
  if (bot) return `echo-settle-v1:${bot}`;
  return '';
}

function canonicalAuditPassMessage(p: SignedAuditPass): string {
  const allowed = Array.isArray(p.allowedUsers)
    ? Array.from(new Set(p.allowedUsers.map((u) => String(u || '').trim()).filter(Boolean)))
        .sort()
        .join(',')
    : '';
  const tier = String(p.tier || '').trim().toLowerCase() === 'gold' ? 'gold' : 'silver';
  return [
    'ap1',
    String(p.roomCode || '').toUpperCase(),
    String(p.gameId || ''),
    tier,
    Math.max(1, Math.min(6, Math.round(Number(p.maxRounds || 3)))),
    String(p.hostUserId || ''),
    allowed,
    Math.round(Number(p.exp || 0)),
  ].join('|');
}

export async function verifySignedAuditPass(params: {
  rawPass: string | null;
  secret: string;
  expectedUserId: string;
  expectedRoomCode?: string;
  expectedRound?: number;
  expectedGameId?: string;
  nowMs?: number;
}): Promise<{ ok: boolean; tier: SilentEngineTier; maxRounds: number; allowedUsersCount?: number; reason?: string }> {
  const nowMs = params.nowMs ?? Date.now();
  const raw = String(params.rawPass || '').trim();
  if (!raw || !params.secret || params.secret.length < 16) {
    return { ok: false, tier: 'silver', maxRounds: 3, reason: 'missing_pass_or_secret' };
  }
  let pass: SignedAuditPass;
  try {
    pass = JSON.parse(raw) as SignedAuditPass;
  } catch {
    return { ok: false, tier: 'silver', maxRounds: 3, reason: 'malformed_json' };
  }
  if (!pass || typeof pass !== 'object') {
    return { ok: false, tier: 'silver', maxRounds: 3, reason: 'invalid_object' };
  }
  const exp = Number(pass.exp || 0);
  if (!Number.isFinite(exp) || exp <= nowMs || exp > nowMs + 28 * 60_000) {
    return { ok: false, tier: 'silver', maxRounds: 3, reason: 'pass_expired' };
  }
  if (
    params.expectedRoomCode &&
    String(pass.roomCode || '').toUpperCase() !== String(params.expectedRoomCode).toUpperCase()
  ) {
    return { ok: false, tier: 'silver', maxRounds: 3, reason: 'room_mismatch' };
  }
  if (
    params.expectedGameId &&
    String(pass.gameId || '') &&
    String(pass.gameId || '') !== params.expectedGameId
  ) {
    return { ok: false, tier: 'silver', maxRounds: 3, reason: 'game_mismatch' };
  }
  const allowed = Array.isArray(pass.allowedUsers) ? pass.allowedUsers.map(String) : [];
  if (params.expectedUserId && (allowed.length === 0 || !allowed.includes(String(params.expectedUserId)))) {
    return { ok: false, tier: 'silver', maxRounds: 3, reason: 'user_not_authorized' };
  }
  const maxRounds = Math.max(1, Math.min(6, Math.round(Number(pass.maxRounds || 3))));
  if (params.expectedRound && Number(params.expectedRound) > maxRounds) {
    return { ok: false, tier: 'silver', maxRounds, reason: 'round_exceeds_pass' };
  }

  const providedSig = String(pass.sig || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(providedSig)) {
    return { ok: false, tier: 'silver', maxRounds: 3, reason: 'invalid_sig_format' };
  }

  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(params.secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(canonicalAuditPassMessage(pass)));
  const expectedSig = bytesToHex(new Uint8Array(sigBuf));
  const valid = await constantTimeEqualHex(providedSig, expectedSig);
  if (!valid) {
    return { ok: false, tier: 'silver', maxRounds: 3, reason: 'signature_mismatch' };
  }

  const tier: SilentEngineTier = String(pass.tier || '').toLowerCase() === 'gold' ? 'gold' : 'silver';
  return { ok: true, tier, maxRounds, allowedUsersCount: allowed.length };
}

// Emergency per-user Gemini Audio circuit breaker (48 multimodal audio calls / rolling hour)
const GEMINI_AUDIO_WINDOW_MS = 60 * 60_000;
const GEMINI_AUDIO_HOURLY_CAP = 48;
const geminiAudioBuckets = new Map<string, number[]>();

export function checkGeminiAudioBudget(userId: string, nowMs: number = Date.now()): boolean {
  const key = userId || 'anon';
  const prev = geminiAudioBuckets.get(key) || [];
  const cutoff = nowMs - GEMINI_AUDIO_WINDOW_MS;
  const recent = prev.filter((ts) => ts > cutoff);
  if (recent.length >= GEMINI_AUDIO_HOURLY_CAP) {
    geminiAudioBuckets.set(key, recent);
    return false;
  }
  recent.push(nowMs);
  geminiAudioBuckets.set(key, recent);
  if (geminiAudioBuckets.size > 2000) {
    for (const [k, arr] of geminiAudioBuckets.entries()) {
      if (arr.length === 0 || arr[arr.length - 1] <= cutoff) {
        geminiAudioBuckets.delete(k);
      }
    }
  }
  return true;
}

// Silent Per-User Free / Solo Anti-Drain Quota (v41.1 Red-Team Hardening)
// Prevents bots or scripts from burning Workers AI Whisper / free quota via unlimited Solo Free loops:
// - 20 Solo free rounds / rolling 24h
// - 30 Total free (Silver + Guest + Solo) rounds / rolling 24h
// - 25 Free rounds / rolling hour
export const FREE_SOLO_DAILY_CAP = 20;
export const FREE_TOTAL_DAILY_CAP = 30;
export const FREE_HOURLY_CAP = 25;
const FREE_DAY_WINDOW_MS = 24 * 60 * 60_000;
const FREE_HOUR_WINDOW_MS = 60 * 60_000;

interface FreeAuditEntry {
  ts: number;
  solo: boolean;
}

const freeAuditBuckets = new Map<string, FreeAuditEntry[]>();

export function checkFreeAuditQuota(
  userId: string,
  isSolo: boolean,
  nowMs: number = Date.now()
): {
  ok: boolean;
  reason?: 'solo_daily_cap' | 'free_daily_cap' | 'free_hourly_cap';
  remainingDaily: number;
} {
  const key = userId || 'anon';
  const dayCutoff = nowMs - FREE_DAY_WINDOW_MS;
  const hourCutoff = nowMs - FREE_HOUR_WINDOW_MS;
  const recent = (freeAuditBuckets.get(key) || []).filter((e) => e.ts > dayCutoff);

  const hourlyCount = recent.filter((e) => e.ts > hourCutoff).length;
  if (hourlyCount >= FREE_HOURLY_CAP) {
    freeAuditBuckets.set(key, recent);
    return {
      ok: false,
      reason: 'free_hourly_cap',
      remainingDaily: Math.max(0, FREE_TOTAL_DAILY_CAP - recent.length),
    };
  }

  if (recent.length >= FREE_TOTAL_DAILY_CAP) {
    freeAuditBuckets.set(key, recent);
    return { ok: false, reason: 'free_daily_cap', remainingDaily: 0 };
  }

  if (isSolo) {
    const soloCount = recent.filter((e) => e.solo).length;
    if (soloCount >= FREE_SOLO_DAILY_CAP) {
      freeAuditBuckets.set(key, recent);
      return {
        ok: false,
        reason: 'solo_daily_cap',
        remainingDaily: Math.max(0, FREE_TOTAL_DAILY_CAP - recent.length),
      };
    }
  }

  recent.push({ ts: nowMs, solo: isSolo });
  freeAuditBuckets.set(key, recent);
  if (freeAuditBuckets.size > 3000) {
    for (const [k, arr] of freeAuditBuckets.entries()) {
      if (arr.length === 0 || arr[arr.length - 1].ts <= dayCutoff) {
        freeAuditBuckets.delete(k);
      }
    }
  }
  return {
    ok: true,
    remainingDaily: Math.max(0, FREE_TOTAL_DAILY_CAP - recent.length),
  };
}
