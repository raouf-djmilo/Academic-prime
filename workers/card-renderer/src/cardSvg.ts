// Crisp 800x420 SVG Card Generator for Cloudflare Worker (@resvg/resvg-wasm)
// Supports real circular-clipped Telegram avatars with automatic gradient initials fallback.

const AVATAR_GRADIENTS: ReadonlyArray<readonly [string, string]> = [
  ['#0EA5E9', '#0284C7'],
  ['#10B981', '#059669'],
  ['#6366F1', '#4F46E5'],
  ['#F59E0B', '#D97706'],
  ['#EC4899', '#DB2777'],
  ['#14B8A6', '#0D9488'],
];

export function escapeXml(input: unknown): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getInitials(name: string): string {
  const clean = String(name || 'P').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase() || 'P';
}

function pickPalette(seed: string): readonly [string, string] {
  const s = String(seed || '0');
  let h = 0;
  for (let i = 0; i < s.length; i += 1) {
    h = (h * 31 + s.charCodeAt(i)) >>> 0;
  }
  return AVATAR_GRADIENTS[h % AVATAR_GRADIENTS.length];
}

function truncateText(text: string, maxLen = 18): string {
  const clean = String(text || '').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(1, maxLen - 1)).trim()}...`;
}

export interface RoomCardInput {
  roomCode: string;
  gameTitle: string;
  skillLabel: string;
  hostName: string;
  hostRank: string;
  hostTokens: number;
  hostSeed: string;
  hostAvatarDataUri?: string | null;
  opponentName?: string;
  opponentRank?: string;
  opponentSeed?: string;
  opponentAvatarDataUri?: string | null;
  rewardTokens?: number;
}

export function buildRoomCardSvg(input: RoomCardInput): string {
  const code = escapeXml(String(input.roomCode || 'ROOM').toUpperCase().slice(0, 10));
  const title = escapeXml(truncateText(input.gameTitle || 'Premium Academic Match', 26));
  const skill = escapeXml(truncateText(input.skillLabel || 'Language Arena', 24));
  const hName = escapeXml(truncateText(input.hostName || 'Host Player', 16));
  const hRank = escapeXml(
    `${input.hostRank || 'Bronze'} · ${Math.max(0, Number(input.hostTokens || 0))} Tokens`
  );
  const hasOpp = Boolean(String(input.opponentName || '').trim());
  const oName = hasOpp ? escapeXml(truncateText(input.opponentName || '', 16)) : 'Open Seat';
  const oSub = hasOpp ? escapeXml(input.opponentRank || 'Ready') : 'Tap Join Room';
  const reward = escapeXml(`+${Math.max(0, Number(input.rewardTokens || 30))} Tokens`);

  const [hC1, hC2] = pickPalette(input.hostSeed || input.hostName || 'host');
  const [oC1, oC2] = pickPalette(input.opponentSeed || input.opponentName || code);
  const hInit = escapeXml(getInitials(input.hostName || 'H'));
  const oInit = hasOpp ? escapeXml(getInitials(input.opponentName || 'P')) : '+';

  const hostAvatarMarkup = input.hostAvatarDataUri
    ? `<circle cx="216" cy="206" r="58" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="2"/>
  <image href="${input.hostAvatarDataUri}" x="162" y="152" width="108" height="108" clip-path="url(#hostClip)" preserveAspectRatio="xMidYMid slice"/>
  <circle cx="216" cy="206" r="54" fill="none" stroke="#FFFFFF" stroke-width="4"/>
  <circle cx="256" cy="246" r="11" fill="#10B981" stroke="#FFFFFF" stroke-width="3.5"/>`
    : `<circle cx="216" cy="206" r="56" fill="url(#hGrad)" stroke="#FFFFFF" stroke-width="5"/>
  <text x="216" y="219" text-anchor="middle" font-family="Inter, sans-serif" font-size="36" font-weight="800" fill="#FFFFFF">${hInit}</text>
  <circle cx="256" cy="246" r="11" fill="#10B981" stroke="#FFFFFF" stroke-width="3.5"/>`;

  const oppAvatarMarkup = hasOpp
    ? input.opponentAvatarDataUri
      ? `<circle cx="584" cy="206" r="58" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="2"/>
  <image href="${input.opponentAvatarDataUri}" x="530" y="152" width="108" height="108" clip-path="url(#oppClip)" preserveAspectRatio="xMidYMid slice"/>
  <circle cx="584" cy="206" r="54" fill="none" stroke="#FFFFFF" stroke-width="4"/>
  <circle cx="624" cy="246" r="11" fill="#10B981" stroke="#FFFFFF" stroke-width="3.5"/>`
      : `<circle cx="584" cy="206" r="56" fill="url(#oGrad)" stroke="#FFFFFF" stroke-width="5"/>
  <text x="584" y="219" text-anchor="middle" font-family="Inter, sans-serif" font-size="36" font-weight="800" fill="#FFFFFF">${oInit}</text>
  <circle cx="624" cy="246" r="11" fill="#10B981" stroke="#FFFFFF" stroke-width="3.5"/>`
    : `<circle cx="584" cy="206" r="54" fill="#F0F9FF" stroke="#38BDF8" stroke-width="3.5" stroke-dasharray="10 8"/>
  <text x="584" y="220" text-anchor="middle" font-family="Inter, sans-serif" font-size="44" font-weight="700" fill="#0284C7">+</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="420" viewBox="0 0 800 420" fill="none">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="800" y2="420" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#E0F2FE"/>
      <stop offset="50%" stop-color="#F8FAFC"/>
      <stop offset="100%" stop-color="#DBEAFE"/>
    </linearGradient>
    <linearGradient id="hGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${hC1}"/>
      <stop offset="100%" stop-color="${hC2}"/>
    </linearGradient>
    <linearGradient id="oGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${oC1}"/>
      <stop offset="100%" stop-color="${oC2}"/>
    </linearGradient>
    <clipPath id="hostClip"><circle cx="216" cy="206" r="54"/></clipPath>
    <clipPath id="oppClip"><circle cx="584" cy="206" r="54"/></clipPath>
  </defs>

  <rect width="800" height="420" fill="url(#bg)"/>

  <g fill="#0EA5E9" fill-opacity="0.14">
    <circle cx="38" cy="36" r="3"/><circle cx="72" cy="36" r="3"/><circle cx="728" cy="36" r="3"/><circle cx="762" cy="36" r="3"/>
    <circle cx="38" cy="384" r="3"/><circle cx="72" cy="384" r="3"/><circle cx="728" cy="384" r="3"/><circle cx="762" cy="384" r="3"/>
  </g>

  <!-- Tactile card lip + surface -->
  <rect x="44" y="40" width="712" height="352" rx="34" fill="#CBD5E1"/>
  <rect x="44" y="32" width="712" height="352" rx="34" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="2"/>

  <!-- Header row -->
  <rect x="76" y="60" width="170" height="34" rx="17" fill="#E0F2FE" stroke="#BAE6FD" stroke-width="1.5"/>
  <text x="161" y="82" text-anchor="middle" font-family="Inter, sans-serif" font-size="13" font-weight="800" fill="#0369A1">${skill}</text>

  <text x="400" y="84" text-anchor="middle" font-family="Inter, sans-serif" font-size="22" font-weight="800" fill="#0F172A">${title}</text>

  <rect x="572" y="56" width="152" height="42" rx="21" fill="#0F172A"/>
  <text x="648" y="83" text-anchor="middle" font-family="Inter, sans-serif" font-size="18" font-weight="800" letter-spacing="2" fill="#FFFFFF">${code}</text>

  <line x1="76" y1="116" x2="724" y2="116" stroke="#F1F5F9" stroke-width="2"/>

  <!-- Host Seat -->
  ${hostAvatarMarkup}
  <text x="216" y="294" text-anchor="middle" font-family="Inter, sans-serif" font-size="22" font-weight="800" fill="#0F172A">${hName}</text>
  <text x="216" y="318" text-anchor="middle" font-family="Inter, sans-serif" font-size="14" font-weight="700" fill="#64748B">${hRank}</text>

  <!-- VS Badge -->
  <circle cx="400" cy="206" r="34" fill="#F1F5F9" stroke="#CBD5E1" stroke-width="2"/>
  <text x="400" y="214" text-anchor="middle" font-family="Inter, sans-serif" font-size="20" font-weight="800" fill="#334155">VS</text>

  <!-- Opponent Seat -->
  ${oppAvatarMarkup}
  <text x="584" y="294" text-anchor="middle" font-family="Inter, sans-serif" font-size="22" font-weight="800" fill="${hasOpp ? '#0F172A' : '#0284C7'}">${oName}</text>
  <text x="584" y="318" text-anchor="middle" font-family="Inter, sans-serif" font-size="14" font-weight="700" fill="#64748B">${oSub}</text>

  <!-- Footer bar -->
  <rect x="76" y="336" width="648" height="34" rx="17" fill="#F8FAFC" stroke="#E2E8F0" stroke-width="1.5"/>
  <text x="102" y="358" font-family="Inter, sans-serif" font-size="13" font-weight="800" fill="#0284C7">Premium Academic · Live Voice Arena</text>
  <text x="698" y="358" text-anchor="end" font-family="Inter, sans-serif" font-size="13" font-weight="800" fill="#B45309">Reward: ${reward}</text>
</svg>`;
}

export interface FriendCardInput {
  fromName: string;
  username?: string;
  rankTier?: string;
  tokens?: number;
  userSeed?: string;
  avatarDataUri?: string | null;
}

export function buildFriendCardSvg(input: FriendCardInput): string {
  const name = escapeXml(truncateText(input.fromName || 'Player', 22));
  const handle = input.username
    ? escapeXml(`@${String(input.username).replace(/^@+/, '').slice(0, 22)}`)
    : 'Premium Academic Player';
  const stats = escapeXml(
    `${input.rankTier || 'Bronze'} Tier · ${Math.max(0, Number(input.tokens || 0))} Tokens`
  );
  const [c1, c2] = pickPalette(input.userSeed || input.fromName || 'user');
  const init = escapeXml(getInitials(input.fromName || 'P'));

  const avatarMarkup = input.avatarDataUri
    ? `<circle cx="400" cy="178" r="58" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="2"/>
  <image href="${input.avatarDataUri}" x="346" y="124" width="108" height="108" clip-path="url(#frClip)" preserveAspectRatio="xMidYMid slice"/>
  <circle cx="400" cy="178" r="54" fill="none" stroke="#FFFFFF" stroke-width="4"/>`
    : `<circle cx="400" cy="178" r="56" fill="url(#av)" stroke="#FFFFFF" stroke-width="5"/>
  <text x="400" y="191" text-anchor="middle" font-family="Inter, sans-serif" font-size="36" font-weight="800" fill="#FFFFFF">${init}</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="420" viewBox="0 0 800 420" fill="none">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="800" y2="420" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#DCFCE7"/>
      <stop offset="55%" stop-color="#F8FAFC"/>
      <stop offset="100%" stop-color="#E0F2FE"/>
    </linearGradient>
    <linearGradient id="av" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${c1}"/>
      <stop offset="100%" stop-color="${c2}"/>
    </linearGradient>
    <clipPath id="frClip"><circle cx="400" cy="178" r="54"/></clipPath>
  </defs>

  <rect width="800" height="420" fill="url(#bg)"/>
  <rect x="64" y="48" width="672" height="336" rx="34" fill="#CBD5E1"/>
  <rect x="64" y="40" width="672" height="336" rx="34" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="2"/>

  <rect x="272" y="68" width="256" height="34" rx="17" fill="#DCFCE7" stroke="#86EFAC" stroke-width="1.5"/>
  <text x="400" y="90" text-anchor="middle" font-family="Inter, sans-serif" font-size="13" font-weight="800" fill="#15803D">PROFILE &amp; FRIEND INVITE</text>

  ${avatarMarkup}

  <text x="400" y="268" text-anchor="middle" font-family="Inter, sans-serif" font-size="28" font-weight="800" fill="#0F172A">${name}</text>
  <text x="400" y="296" text-anchor="middle" font-family="Inter, sans-serif" font-size="16" font-weight="700" fill="#0284C7">${handle}</text>
  <text x="400" y="328" text-anchor="middle" font-family="Inter, sans-serif" font-size="14" font-weight="800" fill="#64748B">${stats}</text>
  <text x="400" y="358" text-anchor="middle" font-family="Inter, sans-serif" font-size="13" font-weight="700" fill="#475569">Premium Academic · Tap View Profile &amp; Add Friend</text>
</svg>`;
}
