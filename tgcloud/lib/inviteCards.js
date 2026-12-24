// Dynamic VS Room & Friend Request SVG Card Generator (Revision 21)
// Pure zero-dependency JS so it runs anywhere (tgcloud serverless, Node/Express, or ported 1:1 to Go/Rust resvg).
// Escapes ALL XML characters strictly to prevent SVG/XSS injection.

const AVATAR_GRADIENTS = [
  ['#0EA5E9', '#0284C7'],
  ['#10B981', '#059669'],
  ['#6366F1', '#4F46E5'],
  ['#F59E0B', '#D97706'],
  ['#EC4899', '#DB2777'],
  ['#14B8A6', '#0D9488'],
];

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
 * Ready to serve as image/svg+xml OR pass directly into a Rust/Go resvg / PNG renderer.
 */
export function buildVsRoomCardSvg({
  roomCode = 'ROOM',
  gameTitle = 'BandQuest Match',
  skillLabel = 'IELTS Arena',
  hostName = 'Host Player',
  hostRank = 'Bronze',
  hostTokens = 0,
  hostSeed = 'host',
  opponentName = '',
  opponentRank = '',
  opponentSeed = 'opp',
  rewardTokens = 30,
} = {}) {
  const code = escapeXml(String(roomCode).toUpperCase().slice(0, 10));
  const title = escapeXml(truncateText(gameTitle, 28));
  const skill = escapeXml(truncateText(skillLabel, 26));
  const hName = escapeXml(truncateText(hostName, 16));
  const hRank = escapeXml(`${hostRank || 'Bronze'} · ${Math.max(0, Number(hostTokens || 0))} Tokens`);
  const hasOpp = Boolean(String(opponentName || '').trim());
  const oName = hasOpp ? escapeXml(truncateText(opponentName, 16)) : 'Open Seat';
  const oSub = hasOpp ? escapeXml(opponentRank || 'Ready') : 'Tap Join Room';
  const reward = escapeXml(`+${Math.max(0, Number(rewardTokens || 30))} Tokens`);

  const [hC1, hC2] = pickPalette(hostSeed || hostName);
  const [oC1, oC2] = pickPalette(opponentSeed || opponentName || roomCode);
  const hInit = escapeXml(getInitials(hostName));
  const oInit = hasOpp ? escapeXml(getInitials(opponentName)) : '+';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="420" viewBox="0 0 800 420" fill="none">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="800" y2="420" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#F0F9FF"/>
      <stop offset="55%" stop-color="#F8FAFC"/>
      <stop offset="100%" stop-color="#E0F2FE"/>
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
      <feDropShadow dx="0" dy="10" stdDeviation="16" flood-color="#0F172A" flood-opacity="0.10"/>
    </filter>
  </defs>

  <rect width="800" height="420" fill="url(#bg)"/>

  <!-- Subtle dot matrix -->
  <g fill="#0EA5E9" fill-opacity="0.09">
    <circle cx="48" cy="48" r="2.5"/><circle cx="96" cy="48" r="2.5"/><circle cx="704" cy="48" r="2.5"/><circle cx="752" cy="48" r="2.5"/>
    <circle cx="48" cy="372" r="2.5"/><circle cx="96" cy="372" r="2.5"/><circle cx="704" cy="372" r="2.5"/><circle cx="752" cy="372" r="2.5"/>
  </g>

  <!-- Main card -->
  <g filter="url(#cardShadow)">
    <rect x="44" y="34" width="712" height="352" rx="34" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="2"/>
  </g>

  <!-- Top header bar -->
  <rect x="76" y="62" width="166" height="34" rx="17" fill="#E0F2FE" stroke="#BAE6FD" stroke-width="1.5"/>
  <text x="159" y="84" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="13" font-weight="800" fill="#0369A1">${skill}</text>

  <text x="400" y="85" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="22" font-weight="900" fill="#0F172A">${title}</text>

  <!-- Room code pill -->
  <rect x="572" y="58" width="152" height="42" rx="21" fill="#0F172A"/>
  <text x="648" y="85" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="18" font-weight="900" letter-spacing="2" fill="#FFFFFF">${code}</text>

  <!-- Divider -->
  <line x1="76" y1="118" x2="724" y2="118" stroke="#F1F5F9" stroke-width="2"/>

  <!-- Host Seat -->
  <circle cx="216" cy="206" r="56" fill="url(#hGrad)" stroke="#FFFFFF" stroke-width="5"/>
  <text x="216" y="220" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="36" font-weight="900" fill="#FFFFFF">${hInit}</text>
  <circle cx="256" cy="246" r="11" fill="#10B981" stroke="#FFFFFF" stroke-width="3.5"/>
  <text x="216" y="294" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="22" font-weight="900" fill="#0F172A">${hName}</text>
  <text x="216" y="318" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="14" font-weight="700" fill="#64748B">${hRank}</text>

  <!-- VS Badge -->
  <circle cx="400" cy="206" r="34" fill="#F1F5F9" stroke="#CBD5E1" stroke-width="2"/>
  <text x="400" y="214" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="20" font-weight="900" fill="#334155">VS</text>

  <!-- Opponent Seat -->
  ${
    hasOpp
      ? `<circle cx="584" cy="206" r="56" fill="url(#oGrad)" stroke="#FFFFFF" stroke-width="5"/>
  <text x="584" y="220" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="36" font-weight="900" fill="#FFFFFF">${oInit}</text>
  <circle cx="624" cy="246" r="11" fill="#10B981" stroke="#FFFFFF" stroke-width="3.5"/>`
      : `<circle cx="584" cy="206" r="54" fill="#F0F9FF" stroke="#38BDF8" stroke-width="3.5" stroke-dasharray="10 8"/>
  <text x="584" y="220" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="44" font-weight="700" fill="#0284C7">+</text>`
  }
  <text x="584" y="294" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="22" font-weight="900" fill="${hasOpp ? '#0F172A' : '#0284C7'}">${oName}</text>
  <text x="584" y="318" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="14" font-weight="700" fill="#64748B">${oSub}</text>

  <!-- Footer bar -->
  <rect x="76" y="338" width="648" height="32" rx="16" fill="#F8FAFC" stroke="#E2E8F0" stroke-width="1"/>
  <text x="102" y="359" font-family="Inter, Arial, sans-serif" font-size="13" font-weight="800" fill="#0284C7">Live Voice Inside Telegram Mini App</text>
  <text x="698" y="359" text-anchor="end" font-family="Inter, Arial, sans-serif" font-size="13" font-weight="800" fill="#B45309">Reward: ${reward}</text>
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
  const handle = username ? escapeXml(`@${String(username).replace(/^@+/, '').slice(0, 22)}`) : 'BandQuest Player';
  const stats = escapeXml(`${rankTier || 'Bronze'} Tier · ${Math.max(0, Number(tokens || 0))} Tokens`);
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
  <text x="400" y="358" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="13" font-weight="700" fill="#475569">Accept or Decline inside Telegram below</text>
</svg>`;
}

/**
 * Resolves an optional PNG card URL backed by CARD_RENDER_BASE_URL (e.g., fast Rust/Go resvg or Edge PNG service).
 * Returns null when not configured so Telegram Bot gracefully uses rich HTML + inline buttons.
 */
export function buildExternalCardImageUrl(type, params = {}, env = {}) {
  const base = String(env.CARD_RENDER_BASE_URL || '').trim().replace(/\/+$/, '');
  if (!base || !/^https:\/\//i.test(base)) return null;
  const qs = new URLSearchParams();
  qs.set('type', type);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      qs.set(k, String(v).slice(0, 80));
    }
  }
  return `${base}/card.png?${qs.toString()}`;
}
