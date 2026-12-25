// Dynamic VS Room & Friend Request Card Generator + Pure-JS HMAC-SHA256 URL Signer (Revision 22.5)
// Pure zero-dependency JS (NO 'sdk' or 'node:crypto' imports) so it runs identically in:
// - tgcloud V8 isolate
// - Node.js verification scripts
// - Express / Edge runtimes
// Escapes ALL XML characters strictly to prevent SVG/XSS injection.

const AVATAR_GRADIENTS = [
  ['#0EA5E9', '#0284C7'],
  ['#10B981', '#059669'],
  ['#6366F1', '#4F46E5'],
  ['#F59E0B', '#D97706'],
  ['#EC4899', '#DB2777'],
  ['#14B8A6', '#0D9488'],
];

const AVATAR_PARAM_KEYS = new Set(['hostAvatarUrl', 'opponentAvatarUrl', 'avatarUrl']);
const ALLOWED_TELESCOPE_RE = /^cdn[1-9]\d?\.telesco\.pe$/i;
const ALLOWED_TELEGRAM_CDN_RE = /^cdn[1-9]\d?\.telegram-cdn\.org$/i;

// FIPS 180-4 SHA-256 constants
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function utf8Bytes(str) {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(String(str));
  }
  const s = unescape(encodeURIComponent(String(str)));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i += 1) out[i] = s.charCodeAt(i);
  return out;
}

function sha256Bytes(msg) {
  const len = msg.length;
  const bitLenHi = Math.floor((len * 8) / 0x100000000);
  const bitLenLo = (len * 8) >>> 0;
  const paddedLen = ((len + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(paddedLen);
  buf.set(msg);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(paddedLen - 8, bitLenHi, false);
  dv.setUint32(paddedLen - 4, bitLenLo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = dv.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 =
        ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^
        ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^
        (w[i - 15] >>> 3);
      const s1 =
        ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^
        ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^
        (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const digest = new Uint8Array(32);
  const outDv = new DataView(digest.buffer);
  outDv.setUint32(0, h0, false);
  outDv.setUint32(4, h1, false);
  outDv.setUint32(8, h2, false);
  outDv.setUint32(12, h3, false);
  outDv.setUint32(16, h4, false);
  outDv.setUint32(20, h5, false);
  outDv.setUint32(24, h6, false);
  outDv.setUint32(28, h7, false);
  return digest;
}

const B64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function bytesToBase64Url(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < bytes.length;
    const has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out += B64URL_ALPHABET[(n >>> 18) & 63];
    out += B64URL_ALPHABET[(n >>> 12) & 63];
    if (has1) out += B64URL_ALPHABET[(n >>> 6) & 63];
    if (has2) out += B64URL_ALPHABET[n & 63];
  }
  return out;
}

function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hmacSha256Bytes(message, secret) {
  let keyBytes = utf8Bytes(secret);
  if (keyBytes.length > 64) {
    keyBytes = sha256Bytes(keyBytes);
  }
  const keyBlock = new Uint8Array(64);
  keyBlock.set(keyBytes);

  const oPad = new Uint8Array(64);
  const iPad = new Uint8Array(64);
  for (let i = 0; i < 64; i += 1) {
    oPad[i] = keyBlock[i] ^ 0x5c;
    iPad[i] = keyBlock[i] ^ 0x36;
  }

  const msgBytes = utf8Bytes(message);
  const inner = new Uint8Array(64 + msgBytes.length);
  inner.set(iPad, 0);
  inner.set(msgBytes, 64);
  const innerHash = sha256Bytes(inner);

  const outer = new Uint8Array(64 + 32);
  outer.set(oPad, 0);
  outer.set(innerHash, 64);
  return sha256Bytes(outer);
}

/**
 * Pure-JS RFC 2104 HMAC-SHA256 returning unpadded Base64URL string.
 * Matches Web Crypto HMAC-SHA256 and Node crypto.createHmac('sha256', secret) bit-for-bit.
 */
export function hmacSha256Base64Url(message, secret) {
  return bytesToBase64Url(hmacSha256Bytes(message, secret));
}

/**
 * Pure-JS RFC 2104 HMAC-SHA256 returning lowercase hex digest.
 * Used for signing requests to services/audit-engine (Rust Axum).
 */
export function hmacSha256Hex(message, secret) {
  return bytesToHex(hmacSha256Bytes(message, secret));
}

const HTTPS_URL_RE = /^https:\/\/([^\/:?#@]+)(\/[^\s#]*)?$/i;

export function isAllowedTelegramAvatarUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 512) return false;
  const match = HTTPS_URL_RE.exec(trimmed);
  if (!match) return false;
  const host = match[1].toLowerCase();
  const pathAndQuery = match[2] || '/';
  const pathname = pathAndQuery.split('?')[0];
  if (pathname.includes('..')) return false;
  if (host === 't.me') {
    return pathname.startsWith('/i/userpic/');
  }
  return ALLOWED_TELESCOPE_RE.test(host) || ALLOWED_TELEGRAM_CDN_RE.test(host);
}

export function buildCanonicalCardSignPayload(pathname, entries) {
  const normalizedPath = pathname === '/card.jpeg' ? '/card.jpg' : pathname;
  const sorted = entries
    .filter(([k]) => k !== 'sig')
    .slice()
    .sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1));
  const qs = sorted.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  return `${normalizedPath}?${qs}`;
}

export function escapeXml(input) {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getInitials(name) {
  const clean = String(name || 'P').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase() || 'P';
}

function pickPalette(seed) {
  const s = String(seed || '0');
  let h = 0;
  for (let i = 0; i < s.length; i += 1) {
    h = (h * 31 + s.charCodeAt(i)) >>> 0;
  }
  return AVATAR_GRADIENTS[h % AVATAR_GRADIENTS.length];
}

function truncateText(text, maxLen = 18) {
  const clean = String(text || '').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(1, maxLen - 1)).trim()}...`;
}

/**
 * Generates an 800x420 crisp Apple-style VS Room Preview SVG.
 */
export function buildVsRoomCardSvg({
  roomCode = 'ROOM',
  gameTitle = 'VoxDuel',
  skillLabel = 'Live Voice · 500 Topics',
  hostName = 'Host Player',
  hostRank = 'Bronze',
  hostTokens = 0,
  hostSeed = 'host',
  opponentName = '',
  opponentRank = '',
  opponentSeed = 'opp',
  rewardTokens = 30,
  bgStart = '#F0F9FF',
  bgMid = '#F8FAFC',
  bgEnd = '#E0F2FE',
  cardSurface = '#FFFFFF',
  borderColor = '#E2E8F0',
  accentColor = '#0EA5E9',
  textColor = '#0F172A',
  mutedColor = '#64748B',
  frameColor = '#FFFFFF',
} = {}) {
  const code = escapeXml(String(roomCode).toUpperCase().slice(0, 10));
  const title = escapeXml(truncateText(gameTitle, 28));
  const skill = escapeXml(truncateText(skillLabel, 26));
  const hName = escapeXml(truncateText(hostName, 16));
  const hRank = escapeXml(`${hostRank || 'Bronze'} · ${Math.max(0, Number(hostTokens || 0))} Coins`);
  const hasOpp = Boolean(String(opponentName || '').trim());
  const oName = hasOpp ? escapeXml(truncateText(opponentName, 16)) : 'Open Seat';
  const oSub = hasOpp ? escapeXml(opponentRank || 'Ready') : 'Tap Join Room';
  const reward = escapeXml(`+${Math.max(0, Number(rewardTokens || 30))} Coins`);

  const [hC1, hC2] = pickPalette(hostSeed || hostName);
  const [oC1, oC2] = pickPalette(opponentSeed || opponentName || roomCode);
  const hInit = escapeXml(getInitials(hostName));
  const oInit = hasOpp ? escapeXml(getInitials(opponentName)) : '+';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="420" viewBox="0 0 800 420" fill="none">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="800" y2="420" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${escapeXml(bgStart)}"/>
      <stop offset="55%" stop-color="${escapeXml(bgMid)}"/>
      <stop offset="100%" stop-color="${escapeXml(bgEnd)}"/>
    </linearGradient>
    <linearGradient id="hGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${hC1}"/>
      <stop offset="100%" stop-color="${hC2}"/>
    </linearGradient>
    <linearGradient id="oGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${oC1}"/>
      <stop offset="100%" stop-color="${oC2}"/>
    </linearGradient>
    <filter id="cardShadow" x="28" y="24" width="744" height="376" filterUnits="userSpaceOnUse">
      <feDropShadow dx="0" dy="10" stdDeviation="16" flood-color="#0F172A" flood-opacity="0.14"/>
    </filter>
  </defs>

  <rect width="800" height="420" fill="url(#bg)"/>

  <g fill="${escapeXml(accentColor)}" fill-opacity="0.11">
    <circle cx="48" cy="48" r="2.5"/><circle cx="96" cy="48" r="2.5"/><circle cx="704" cy="48" r="2.5"/><circle cx="752" cy="48" r="2.5"/>
    <circle cx="48" cy="372" r="2.5"/><circle cx="96" cy="372" r="2.5"/><circle cx="704" cy="372" r="2.5"/><circle cx="752" cy="372" r="2.5"/>
  </g>

  <g filter="url(#cardShadow)">
    <rect x="44" y="34" width="712" height="352" rx="34" fill="${escapeXml(cardSurface)}" stroke="${escapeXml(borderColor)}" stroke-width="2.2"/>
  </g>

  <rect x="76" y="62" width="176" height="34" rx="17" fill="#E0F2FE" stroke="#BAE6FD" stroke-width="1.5"/>
  <text x="164" y="84" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="13" font-weight="800" fill="#0369A1">${skill}</text>

  <text x="400" y="85" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="22" font-weight="900" fill="${escapeXml(textColor)}">${title}</text>

  <rect x="572" y="58" width="152" height="42" rx="21" fill="#0F172A"/>
  <text x="648" y="85" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="18" font-weight="900" letter-spacing="2" fill="#FFFFFF">${code}</text>

  <line x1="76" y1="118" x2="724" y2="118" stroke="${escapeXml(borderColor)}" stroke-opacity="0.45" stroke-width="2"/>

  <circle cx="216" cy="206" r="56" fill="url(#hGrad)" stroke="${escapeXml(frameColor)}" stroke-width="5"/>
  <text x="216" y="220" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="36" font-weight="900" fill="#FFFFFF">${hInit}</text>
  <circle cx="256" cy="246" r="11" fill="#10B981" stroke="${escapeXml(cardSurface)}" stroke-width="3.5"/>
  <text x="216" y="294" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="22" font-weight="900" fill="${escapeXml(textColor)}">${hName}</text>
  <text x="216" y="318" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="14" font-weight="700" fill="${escapeXml(mutedColor)}">${hRank}</text>

  <circle cx="400" cy="206" r="34" fill="#F1F5F9" stroke="#CBD5E1" stroke-width="2"/>
  <text x="400" y="214" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="20" font-weight="900" fill="#334155">VS</text>

  ${
    hasOpp
      ? `<circle cx="584" cy="206" r="56" fill="url(#oGrad)" stroke="${escapeXml(frameColor)}" stroke-width="5"/>
  <text x="584" y="220" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="36" font-weight="900" fill="#FFFFFF">${oInit}</text>
  <circle cx="624" cy="246" r="11" fill="#10B981" stroke="${escapeXml(cardSurface)}" stroke-width="3.5"/>`
      : `<circle cx="584" cy="206" r="54" fill="#F0F9FF" stroke="${escapeXml(accentColor)}" stroke-width="3.5" stroke-dasharray="10 8"/>
  <text x="584" y="220" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="44" font-weight="700" fill="${escapeXml(accentColor)}">+</text>`
  }
  <text x="584" y="294" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="22" font-weight="900" fill="${hasOpp ? escapeXml(textColor) : escapeXml(accentColor)}">${oName}</text>
  <text x="584" y="318" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="14" font-weight="700" fill="${escapeXml(mutedColor)}">${oSub}</text>

  <rect x="76" y="338" width="648" height="32" rx="16" fill="#F8FAFC" fill-opacity="0.16" stroke="${escapeXml(borderColor)}" stroke-width="1"/>
  <text x="102" y="359" font-family="Inter, Arial, sans-serif" font-size="13" font-weight="800" fill="${escapeXml(accentColor)}">Premium Academic · Live Voice Arena</text>
  <text x="698" y="359" text-anchor="end" font-family="Inter, Arial, sans-serif" font-size="13" font-weight="800" fill="#D97706">Reward: ${reward}</text>
</svg>`;
}

/**
 * Generates an 800x420 crisp Friend Request Preview SVG.
 */
export function buildFriendRequestCardSvg({
  fromName = 'Player',
  username = '',
  rankTier = 'Bronze',
  tokens = 0,
  userSeed = 'user',
} = {}) {
  const name = escapeXml(truncateText(fromName, 22));
  const handle = username
    ? escapeXml(`@${String(username).replace(/^@+/, '').slice(0, 22)}`)
    : 'Premium Academic Player';
  const stats = escapeXml(`${rankTier || 'Bronze'} Tier · ${Math.max(0, Number(tokens || 0))} Coins`);
  const [c1, c2] = pickPalette(userSeed || fromName);
  const init = escapeXml(getInitials(fromName));

  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="420" viewBox="0 0 800 420" fill="none">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="800" y2="420" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#ECFDF5"/>
      <stop offset="55%" stop-color="#F8FAFC"/>
      <stop offset="100%" stop-color="#E0F2FE"/>
    </linearGradient>
    <linearGradient id="av" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${c1}"/>
      <stop offset="100%" stop-color="${c2}"/>
    </linearGradient>
  </defs>
  <rect width="800" height="420" fill="url(#bg)"/>
  <rect x="64" y="42" width="672" height="336" rx="34" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="2"/>
  <rect x="302" y="72" width="196" height="34" rx="17" fill="#E0F2FE" stroke="#BAE6FD" stroke-width="1.5"/>
  <text x="400" y="94" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="13" font-weight="800" fill="#0369A1">FRIEND REQUEST</text>
  <circle cx="400" cy="178" r="56" fill="url(#av)" stroke="#FFFFFF" stroke-width="5"/>
  <text x="400" y="192" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="36" font-weight="900" fill="#FFFFFF">${init}</text>
  <text x="400" y="268" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="28" font-weight="900" fill="#0F172A">${name}</text>
  <text x="400" y="296" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="16" font-weight="700" fill="#0284C7">${handle}</text>
  <text x="400" y="328" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="14" font-weight="800" fill="#64748B">${stats}</text>
  <text x="400" y="358" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="13" font-weight="700" fill="#475569">Premium Academic · Accept or Decline below</text>
</svg>`;
}

/**
 * Builds an HMAC-SHA256 signed card image URL backed by the Cloudflare Worker (@resvg/resvg-wasm).
 * - Defaults to `/card.jpg` (required by Telegram InlineQueryResultPhoto & savePreparedInlineMessage; also supported by sendPhoto).
 * - Preserves full allowlisted Telegram avatar URLs (up to 320 chars) and strips non-Telegram URLs.
 * - Buckets `exp` to 6-hour windows so repeated requests hit Cloudflare Edge Cache.
 * - Fails closed (returns null) when CARD_RENDER_BASE_URL or CARD_RENDER_SECRET is not configured.
 */
export function buildExternalCardImageUrl(type, params = {}, env = {}, options = {}) {
  const base = String(env.CARD_RENDER_BASE_URL || '').trim().replace(/\/+$/, '');
  const secret = String(env.CARD_RENDER_SECRET || '').trim();
  if (!base || !/^https:\/\//i.test(base)) return null;
  if (!secret || secret.length < 16) return null;

  const format = options.format === 'png' ? 'png' : 'jpg';
  const pathname = format === 'png' ? '/card.png' : '/card.jpg';
  const nowSec = Number.isFinite(options.nowSec)
    ? Math.floor(options.nowSec)
    : Math.floor(Date.now() / 1000);
  const ttlSec = Number.isFinite(options.ttlSec) ? Math.max(60, Math.floor(options.ttlSec)) : 86400;
  // Bucket expiry to 6-hour boundary for high Cloudflare Edge Cache hit ratio
  const expSec = Math.ceil((nowSec + ttlSec) / 21600) * 21600;

  const entries = [
    ['type', String(type || 'room').trim().toLowerCase()],
    ['exp', String(expSec)],
  ];

  for (const [k, rawVal] of Object.entries(params || {})) {
    if (rawVal === undefined || rawVal === null) continue;
    const strVal = String(rawVal).trim();
    if (!strVal) continue;
    if (AVATAR_PARAM_KEYS.has(k)) {
      if (isAllowedTelegramAvatarUrl(strVal)) {
        entries.push([k, strVal.slice(0, 320)]);
      }
      continue;
    }
    entries.push([k, strVal.slice(0, 80)]);
  }

  const canonical = buildCanonicalCardSignPayload(pathname, entries);
  const sig = hmacSha256Base64Url(canonical, secret);

  const queryParts = [];
  for (const [k, v] of entries) {
    queryParts.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
  }
  queryParts.push(`sig=${encodeURIComponent(sig)}`);
  return `${base}${pathname}?${queryParts.join('&')}`;
}
