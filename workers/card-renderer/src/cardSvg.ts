// Crisp 800x420 SVG Card Generator for Cloudflare Worker (@resvg/resvg-wasm)
// Supports real circular-clipped Telegram avatars with automatic gradient initials fallback,
// plus 5 Discord-style themes & 4 avatar frames mirrored from src/games/core/cardThemes.ts (Revision 29).

const AVATAR_GRADIENTS: ReadonlyArray<readonly [string, string]> = [
  ['#0EA5E9', '#0284C7'],
  ['#10B981', '#059669'],
  ['#6366F1', '#4F46E5'],
  ['#F59E0B', '#D97706'],
  ['#EC4899', '#DB2777'],
  ['#14B8A6', '#0D9488'],
];

interface ThemeSpec {
  id: string;
  bgGradient: [string, string, string];
  cardSurface: string;
  cardLip: string;
  borderColor: string;
  accentPrimary: string;
  accentSecondary: string;
  textPrimary: string;
  textMuted: string;
  pillBg: string;
  pillBorder: string;
  pillText: string;
  footerBg: string;
  footerText: string;
  rewardText: string;
  vsBg: string;
  vsBorder: string;
  vsText: string;
  divider: string;
  codeBg: string;
  codeText: string;
  pattern: 'dots' | 'grid' | 'aurora' | 'diagonal_waves' | 'hex_mesh';
  isDark: boolean;
}

const THEMES: Record<string, ThemeSpec> = {
  royal_gold_crest: {
    id: 'royal_gold_crest',
    bgGradient: ['#11131A', '#171A23', '#241B16'],
    cardSurface: '#181A22',
    cardLip: '#0B0D12',
    borderColor: '#2A2D3A',
    accentPrimary: '#FBBF24',
    accentSecondary: '#FDE68A',
    textPrimary: '#FFFBEB',
    textMuted: '#CBD5E1',
    pillBg: '#232633',
    pillBorder: '#343848',
    pillText: '#FDE68A',
    footerBg: '#12151E',
    footerText: '#F8FAFC',
    rewardText: '#FBBF24',
    vsBg: '#232633',
    vsBorder: '#3A3F52',
    vsText: '#FEF3C7',
    divider: '#2B2F3E',
    codeBg: '#F59E0B',
    codeText: '#11131A',
    pattern: 'aurora',
    isDark: true,
  },
  frost_glass: {
    id: 'frost_glass',
    bgGradient: ['#F0F9FF', '#F8FAFC', '#E0F2FE'],
    cardSurface: '#FFFFFF',
    cardLip: '#CBD5E1',
    borderColor: '#BAE6FD',
    accentPrimary: '#0EA5E9',
    accentSecondary: '#10B981',
    textPrimary: '#0F172A',
    textMuted: '#64748B',
    pillBg: '#E0F2FE',
    pillBorder: '#BAE6FD',
    pillText: '#0369A1',
    footerBg: '#F8FAFC',
    footerText: '#0284C7',
    rewardText: '#B45309',
    vsBg: '#F1F5F9',
    vsBorder: '#CBD5E1',
    vsText: '#334155',
    divider: '#F1F5F9',
    codeBg: '#0F172A',
    codeText: '#FFFFFF',
    pattern: 'dots',
    isDark: false,
  },
  sky_aurora: {
    id: 'sky_aurora',
    bgGradient: ['#E0F2FE', '#EEF2FF', '#F5F3FF'],
    cardSurface: '#FFFFFF',
    cardLip: '#C7D2FE',
    borderColor: '#A5B4FC',
    accentPrimary: '#4F46E5',
    accentSecondary: '#0EA5E9',
    textPrimary: '#0F172A',
    textMuted: '#6366F1',
    pillBg: '#EEF2FF',
    pillBorder: '#C7D2FE',
    pillText: '#4338CA',
    footerBg: '#F5F3FF',
    footerText: '#4F46E5',
    rewardText: '#B45309',
    vsBg: '#EEF2FF',
    vsBorder: '#A5B4FC',
    vsText: '#3730A3',
    divider: '#E0E7FF',
    codeBg: '#312E81',
    codeText: '#FFFFFF',
    pattern: 'aurora',
    isDark: false,
  },
  emerald_pulse: {
    id: 'emerald_pulse',
    bgGradient: ['#ECFDF5', '#F0FDFA', '#E0F2FE'],
    cardSurface: '#FFFFFF',
    cardLip: '#A7F3D0',
    borderColor: '#6EE7B7',
    accentPrimary: '#059669',
    accentSecondary: '#0D9488',
    textPrimary: '#064E3B',
    textMuted: '#047857',
    pillBg: '#DCFCE7',
    pillBorder: '#86EFAC',
    pillText: '#15803D',
    footerBg: '#ECFDF5',
    footerText: '#059669',
    rewardText: '#B45309',
    vsBg: '#ECFDF5',
    vsBorder: '#6EE7B7',
    vsText: '#065F46',
    divider: '#D1FAE5',
    codeBg: '#064E3B',
    codeText: '#FFFFFF',
    pattern: 'diagonal_waves',
    isDark: false,
  },
  royal_obsidian: {
    id: 'royal_obsidian',
    bgGradient: ['#0F172A', '#1E293B', '#0B1120'],
    cardSurface: '#111827',
    cardLip: '#020617',
    borderColor: '#F59E0B',
    accentPrimary: '#FBBF24',
    accentSecondary: '#38BDF8',
    textPrimary: '#F8FAFC',
    textMuted: '#CBD5E1',
    pillBg: '#1E293B',
    pillBorder: '#F59E0B',
    pillText: '#FCD34D',
    footerBg: '#0F172A',
    footerText: '#38BDF8',
    rewardText: '#FBBF24',
    vsBg: '#1E293B',
    vsBorder: '#F59E0B',
    vsText: '#FDE68A',
    divider: '#1F2937',
    codeBg: '#F59E0B',
    codeText: '#0F172A',
    pattern: 'grid',
    isDark: true,
  },
  crimson_volt: {
    id: 'crimson_volt',
    bgGradient: ['#1E1B4B', '#4C1D95', '#881337'],
    cardSurface: '#111827',
    cardLip: '#090D16',
    borderColor: '#FB7185',
    accentPrimary: '#38BDF8',
    accentSecondary: '#FB7185',
    textPrimary: '#FFFFFF',
    textMuted: '#E2E8F0',
    pillBg: '#2E1065',
    pillBorder: '#FB7185',
    pillText: '#FDA4AF',
    footerBg: '#1E1B4B',
    footerText: '#7DD3FC',
    rewardText: '#FDE047',
    vsBg: '#2E1065',
    vsBorder: '#38BDF8',
    vsText: '#FFFFFF',
    divider: '#374151',
    codeBg: '#FB7185',
    codeText: '#FFFFFF',
    pattern: 'hex_mesh',
    isDark: true,
  },
};

const FRAME_COLORS: Record<string, { ring: string; outer: string; width: number }> = {
  clean_ring: { ring: '#FFFFFF', outer: '#E2E8F0', width: 4 },
  sky_halo: { ring: '#0EA5E9', outer: '#7DD3FC', width: 5 },
  emerald_pulse: { ring: '#10B981', outer: '#6EE7B7', width: 5 },
  gold_crest: { ring: '#F59E0B', outer: '#FDE68A', width: 5.5 },
};

function resolveTheme(themeId?: string): ThemeSpec {
  const key = String(themeId || '').trim().toLowerCase();
  return THEMES[key] || THEMES.frost_glass;
}

function resolveFrame(frameId?: string, theme?: ThemeSpec): { ring: string; outer: string; width: number } {
  const key = String(frameId || '').trim().toLowerCase();
  if (FRAME_COLORS[key]) return FRAME_COLORS[key];
  return theme?.isDark ? FRAME_COLORS.gold_crest : FRAME_COLORS.clean_ring;
}

function renderPatternMarkup(theme: ThemeSpec): string {
  const c = escapeXml(theme.accentPrimary);
  const c2 = escapeXml(theme.accentSecondary);
  if (theme.pattern === 'grid') {
    return `<g stroke="${c}" stroke-opacity="0.11" stroke-width="1">
    <line x1="0" y1="84" x2="800" y2="84"/><line x1="0" y1="168" x2="800" y2="168"/>
    <line x1="0" y1="252" x2="800" y2="252"/><line x1="0" y1="336" x2="800" y2="336"/>
    <line x1="160" y1="0" x2="160" y2="420"/><line x1="320" y1="0" x2="320" y2="420"/>
    <line x1="480" y1="0" x2="480" y2="420"/><line x1="640" y1="0" x2="640" y2="420"/>
  </g>`;
  }
  if (theme.pattern === 'aurora') {
    return `<g opacity="0.24">
    <ellipse cx="140" cy="40" rx="260" ry="120" fill="${c}"/>
    <ellipse cx="670" cy="390" rx="280" ry="130" fill="${c2}"/>
  </g>`;
  }
  if (theme.pattern === 'diagonal_waves') {
    return `<g stroke="${c}" stroke-opacity="0.12" stroke-width="18" fill="none">
    <path d="M-40 120 Q 180 20, 400 110 T 840 70"/>
    <path d="M-40 360 Q 220 260, 440 350 T 840 310"/>
  </g>`;
  }
  if (theme.pattern === 'hex_mesh') {
    return `<g opacity="0.22">
    <circle cx="110" cy="50" r="140" fill="${c2}"/>
    <circle cx="710" cy="370" r="160" fill="${c}"/>
  </g>
  <g stroke="#FFFFFF" stroke-opacity="0.08" stroke-width="1">
    <line x1="0" y1="70" x2="800" y2="70"/><line x1="0" y1="350" x2="800" y2="350"/>
  </g>`;
  }
  return `<g fill="${c}" fill-opacity="0.14">
    <circle cx="38" cy="36" r="3"/><circle cx="72" cy="36" r="3"/><circle cx="728" cy="36" r="3"/><circle cx="762" cy="36" r="3"/>
    <circle cx="38" cy="384" r="3"/><circle cx="72" cy="384" r="3"/><circle cx="728" cy="384" r="3"/><circle cx="762" cy="384" r="3"/>
  </g>`;
}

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

export interface BundleLayerUris {
  avatarDeco?: string;
  nameplate?: string;
  cardBackdrop?: string;
  cardCrown?: string;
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
  theme?: string;
  frame?: string;
  bundleLayers?: BundleLayerUris;
}

export function buildRoomCardSvg(input: RoomCardInput): string {
  const theme = resolveTheme(input.theme);
  const frame = resolveFrame(input.frame, theme);
  const layers = input.bundleLayers;
  const hasArtBackdrop = Boolean(layers?.cardBackdrop);
  const hasCrown = Boolean(layers?.cardCrown);
  const hasDeco = Boolean(layers?.avatarDeco);
  const hasNameplate = Boolean(layers?.nameplate);

  const code = escapeXml(String(input.roomCode || 'ROOM').toUpperCase().slice(0, 10));
  const title = escapeXml(truncateText(input.gameTitle || 'VoxDuel', 26));
  const skill = escapeXml(truncateText(input.skillLabel || 'Live Voice · 500 Topics', 26));
  const hName = escapeXml(truncateText(input.hostName || 'Host Player', 16));
  const hRank = escapeXml(
    `${input.hostRank || 'Bronze'} · ${Math.max(0, Number(input.hostTokens || 0))} Coins`
  );
  const hasOpp = Boolean(String(input.opponentName || '').trim());
  const oName = hasOpp ? escapeXml(truncateText(input.opponentName || '', 16)) : 'Open Seat';
  const oSub = hasOpp ? escapeXml(input.opponentRank || 'Ready') : 'Tap Join Room';
  const reward = escapeXml(`+${Math.max(0, Number(input.rewardTokens || 30))} Coins`);

  const [hC1, hC2] = pickPalette(input.hostSeed || input.hostName || 'host');
  const [oC1, oC2] = pickPalette(input.opponentSeed || input.opponentName || code);
  const hInit = escapeXml(getInitials(input.hostName || 'H'));
  const oInit = hasOpp ? escapeXml(getInitials(input.opponentName || 'P')) : '+';

  // Discord-Grade Borderless Top-Perch Layout (NO_SQUASH + Contact Shadow + Zero 1px Gold Wireframe Box)
  const panelX = hasCrown ? 64 : 44;
  const panelW = hasCrown ? 672 : 712;
  const panelTop = hasCrown ? 48 : 32;
  const panelH = hasCrown ? 348 : 352;
  const headerY = hasCrown ? 120 : 60;
  const dividerY = hasCrown ? 162 : 116;
  const seatY = hasCrown ? 240 : 206;
  const hostDecoMarkup = hasDeco
    ? `<image href="${layers!.avatarDeco}" x="142" y="${seatY - 74}" width="148" height="148" filter="url(#contactShadow)" preserveAspectRatio="xMidYMid meet"/>`
    : '';

  const hostAvatarMarkup = input.hostAvatarDataUri
    ? `<circle cx="216" cy="${seatY}" r="${hasDeco ? 46 : 61}" fill="${escapeXml(frame.outer)}" fill-opacity="0.22"/>
  <circle cx="216" cy="${seatY}" r="45" fill="${escapeXml(theme.cardSurface)}"/>
  <image href="${input.hostAvatarDataUri}" x="171" y="${seatY - 45}" width="90" height="90" clip-path="url(#hostClip)" preserveAspectRatio="xMidYMid slice"/>
  ${hostDecoMarkup}
  <circle cx="253" cy="${seatY + 34}" r="10.5" fill="#10B981" stroke="${escapeXml(theme.cardSurface)}" stroke-width="3"/>`
    : `<circle cx="216" cy="${seatY}" r="45" fill="url(#hGrad)"/>
  <text x="216" y="${seatY + 12}" text-anchor="middle" font-family="Inter, sans-serif" font-size="31" font-weight="800" fill="#FFFFFF">${hInit}</text>
  ${hostDecoMarkup}
  <circle cx="253" cy="${seatY + 34}" r="10.5" fill="#10B981" stroke="${escapeXml(theme.cardSurface)}" stroke-width="3"/>`;

  const oppAvatarMarkup = hasOpp
    ? input.opponentAvatarDataUri
      ? `<circle cx="584" cy="${seatY}" r="46" fill="${escapeXml(theme.cardSurface)}" stroke="${escapeXml(theme.vsBorder)}" stroke-width="2"/>
  <image href="${input.opponentAvatarDataUri}" x="539" y="${seatY - 45}" width="90" height="90" clip-path="url(#oppClip)" preserveAspectRatio="xMidYMid slice"/>
  <circle cx="621" cy="${seatY + 34}" r="10.5" fill="#10B981" stroke="${escapeXml(theme.cardSurface)}" stroke-width="3"/>`
      : `<circle cx="584" cy="${seatY}" r="45" fill="url(#oGrad)"/>
  <text x="584" y="${seatY + 12}" text-anchor="middle" font-family="Inter, sans-serif" font-size="31" font-weight="800" fill="#FFFFFF">${oInit}</text>
  <circle cx="621" cy="${seatY + 34}" r="10.5" fill="#10B981" stroke="${escapeXml(theme.cardSurface)}" stroke-width="3"/>`
    : `<circle cx="584" cy="${seatY}" r="44" fill="${escapeXml(theme.pillBg)}" stroke="${escapeXml(theme.accentPrimary)}" stroke-width="2.5" stroke-dasharray="9 7"/>
  <text x="584" y="${seatY + 12}" text-anchor="middle" font-family="Inter, sans-serif" font-size="38" font-weight="700" fill="${escapeXml(theme.accentPrimary)}">+</text>`;

  const footerY = hasCrown ? 348 : 336;
  const footerX = hasCrown ? 92 : 76;
  const footerW = hasCrown ? 616 : 648;
  // BORDERLESS Nameplate footer bar (zero 1px gold wireframe box!)
  const footerBgMarkup = hasNameplate
    ? `<image href="${layers!.nameplate}" x="${footerX}" y="${footerY}" width="${footerW}" height="34" clip-path="url(#footerClip)" preserveAspectRatio="xMidYMid slice"/>`
    : `<rect x="${footerX}" y="${footerY}" width="${footerW}" height="34" rx="17" fill="${escapeXml(theme.footerBg)}" stroke="${escapeXml(theme.borderColor)}" stroke-width="1"/>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="420" viewBox="0 0 800 420" fill="none">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="800" y2="420" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${escapeXml(theme.bgGradient[0])}"/>
      <stop offset="50%" stop-color="${escapeXml(theme.bgGradient[1])}"/>
      <stop offset="100%" stop-color="${escapeXml(theme.bgGradient[2])}"/>
    </linearGradient>
    <linearGradient id="hGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${hC1}"/>
      <stop offset="100%" stop-color="${hC2}"/>
    </linearGradient>
    <linearGradient id="oGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${oC1}"/>
      <stop offset="100%" stop-color="${oC2}"/>
    </linearGradient>
    <filter id="contactShadow" x="-12%" y="-12%" width="124%" height="140%">
      <feDropShadow dx="0" dy="8" stdDeviation="8" flood-color="#000000" flood-opacity="0.72"/>
    </filter>
    <clipPath id="hostClip"><circle cx="216" cy="${seatY}" r="45"/></clipPath>
    <clipPath id="oppClip"><circle cx="584" cy="${seatY}" r="45"/></clipPath>
    <clipPath id="footerClip"><rect x="${footerX}" y="${footerY}" width="${footerW}" height="34" rx="17"/></clipPath>
  </defs>

  <!-- Layer 0: Velvety Backdrop -->
  ${
    hasArtBackdrop
      ? `<image href="${layers!.cardBackdrop}" x="0" y="0" width="800" height="420" preserveAspectRatio="xMidYMid slice"/>`
      : `<rect width="800" height="420" fill="url(#bg)"/>
  ${renderPatternMarkup(theme)}`
  }

  <!-- Layer 1: Borderless Matte Dark Card Surface (no 1px yellow wireframe box!) -->
  <rect x="${panelX}" y="${panelTop + 8}" width="${panelW}" height="${panelH}" rx="30" fill="#000000" fill-opacity="0.48"/>
  <rect x="${panelX}" y="${panelTop}" width="${panelW}" height="${panelH}" rx="30" fill="${escapeXml(theme.cardSurface)}" fill-opacity="${hasArtBackdrop ? '0.94' : '1'}"${hasCrown ? '' : ` stroke="${escapeXml(theme.borderColor)}" stroke-width="1.8"`}/>

  <!-- Header row (Safe Zone Y: 120..152, clear below top garland bow & bell!) -->
  <rect x="${hasCrown ? 128 : 76}" y="${headerY}" width="172" height="32" rx="16" fill="${escapeXml(theme.pillBg)}"/>
  <text x="${hasCrown ? 214 : 162}" y="${headerY + 21}" text-anchor="middle" font-family="Inter, sans-serif" font-size="11.5" font-weight="800" fill="${escapeXml(theme.pillText)}">${skill}</text>

  <text x="404" y="${headerY + 23}" text-anchor="middle" font-family="Inter, sans-serif" font-size="22" font-weight="800" fill="${escapeXml(theme.textPrimary)}">${title}</text>

  <rect x="${hasCrown ? 548 : 572}" y="${headerY - 2}" width="140" height="36" rx="18" fill="${escapeXml(theme.codeBg)}"/>
  <text x="${hasCrown ? 618 : 642}" y="${headerY + 22}" text-anchor="middle" font-family="Inter, sans-serif" font-size="16.5" font-weight="800" letter-spacing="2" fill="${escapeXml(theme.codeText)}">${code}</text>

  <line x1="${footerX}" y1="${dividerY}" x2="${footerX + footerW}" y2="${dividerY}" stroke="${escapeXml(theme.divider)}" stroke-opacity="0.55" stroke-width="1"/>

  <!-- Host Seat + Asymmetric 2.5D Avatar Decoration -->
  ${hostAvatarMarkup}
  <text x="216" y="${seatY + 80}" text-anchor="middle" font-family="Inter, sans-serif" font-size="21" font-weight="800" fill="${escapeXml(theme.textPrimary)}">${hName}</text>
  <text x="216" y="${seatY + 99}" text-anchor="middle" font-family="Inter, sans-serif" font-size="13" font-weight="700" fill="${escapeXml(theme.textMuted)}">${hRank}</text>

  <!-- VS Badge -->
  <circle cx="400" cy="${seatY}" r="30" fill="${escapeXml(theme.vsBg)}" stroke="${escapeXml(theme.vsBorder)}" stroke-width="1.5"/>
  <text x="400" y="${seatY + 7}" text-anchor="middle" font-family="Inter, sans-serif" font-size="18" font-weight="800" fill="${escapeXml(theme.vsText)}">VS</text>

  <!-- Opponent Seat -->
  ${oppAvatarMarkup}
  <text x="584" y="${seatY + 80}" text-anchor="middle" font-family="Inter, sans-serif" font-size="21" font-weight="800" fill="${hasOpp ? escapeXml(theme.textPrimary) : escapeXml(theme.accentPrimary)}">${oName}</text>
  <text x="584" y="${seatY + 99}" text-anchor="middle" font-family="Inter, sans-serif" font-size="13" font-weight="700" fill="${escapeXml(theme.textMuted)}">${oSub}</text>

  <!-- Layer 3: Borderless Nameplate Footer Bar -->
  ${footerBgMarkup}
  <text x="${footerX + 20}" y="${footerY + 22}" font-family="Inter, sans-serif" font-size="12" font-weight="800" fill="${escapeXml(theme.footerText)}">Premium Academic · Live Voice</text>
  <text x="${footerX + footerW - 20}" y="${footerY + 22}" text-anchor="end" font-family="Inter, sans-serif" font-size="12" font-weight="800" fill="${escapeXml(theme.rewardText)}">Reward: ${reward}</text>

  <!-- Layer 4: Chunky 2.5D Top Crown Garland (NO_SQUASH + Contact Drop Shadow!) -->
  ${hasCrown ? `<image href="${layers!.cardCrown}" x="44" y="-18" width="712" height="187" filter="url(#contactShadow)" preserveAspectRatio="xMidYMin meet"/>` : ''}
</svg>`;
}

export interface FriendCardInput {
  fromName: string;
  username?: string;
  rankTier?: string;
  tokens?: number;
  userSeed?: string;
  avatarDataUri?: string | null;
  theme?: string;
  frame?: string;
  bundleLayers?: BundleLayerUris;
}

export function buildFriendCardSvg(input: FriendCardInput): string {
  const theme = resolveTheme(input.theme);
  const frame = resolveFrame(input.frame, theme);
  const layers = input.bundleLayers;
  const hasArtBackdrop = Boolean(layers?.cardBackdrop);
  const hasCrown = Boolean(layers?.cardCrown);
  const hasDeco = Boolean(layers?.avatarDeco);
  const hasNameplate = Boolean(layers?.nameplate);

  const name = escapeXml(truncateText(input.fromName || 'Player', 22));
  const handle = input.username
    ? escapeXml(`@${String(input.username).replace(/^@+/, '').slice(0, 22)}`)
    : 'Premium Academic Player';
  const stats = escapeXml(
    `${input.rankTier || 'Bronze'} Tier · ${Math.max(0, Number(input.tokens || 0))} Coins`
  );
  const [c1, c2] = pickPalette(input.userSeed || input.fromName || 'user');
  const init = escapeXml(getInitials(input.fromName || 'P'));

  // Discord-Grade Borderless Top-Perch Layout for Profile Card
  const panelTop = hasCrown ? 48 : 40;
  const panelH = hasCrown ? 348 : 336;
  const badgeY = hasCrown ? 118 : 68;
  const avY = hasCrown ? 216 : 178;
  const decoMarkup = hasDeco
    ? `<image href="${layers!.avatarDeco}" x="326" y="${avY - 74}" width="148" height="148" filter="url(#frShadow)" preserveAspectRatio="xMidYMid meet"/>`
    : '';

  const avatarMarkup = input.avatarDataUri
    ? `<circle cx="400" cy="${avY}" r="${hasDeco ? 46 : 61}" fill="${escapeXml(frame.outer)}" fill-opacity="0.22"/>
  <circle cx="400" cy="${avY}" r="45" fill="${escapeXml(theme.cardSurface)}"/>
  <image href="${input.avatarDataUri}" x="355" y="${avY - 45}" width="90" height="90" clip-path="url(#frClip)" preserveAspectRatio="xMidYMid slice"/>
  ${decoMarkup}`
    : `<circle cx="400" cy="${avY}" r="45" fill="url(#av)"/>
  <text x="400" y="${avY + 12}" text-anchor="middle" font-family="Inter, sans-serif" font-size="31" font-weight="800" fill="#FFFFFF">${init}</text>
  ${decoMarkup}`;

  const footerBar = hasNameplate
    ? `<image href="${layers!.nameplate}" x="96" y="348" width="608" height="34" clip-path="url(#frFooterClip)" preserveAspectRatio="xMidYMid slice"/>
  <text x="120" y="370" text-anchor="start" font-family="Inter, sans-serif" font-size="12" font-weight="800" fill="${escapeXml(theme.footerText)}">Premium Academic</text>
  <text x="680" y="370" text-anchor="end" font-family="Inter, sans-serif" font-size="11.5" font-weight="800" fill="${escapeXml(theme.rewardText)}">View Profile</text>`
    : `<text x="400" y="358" text-anchor="middle" font-family="Inter, sans-serif" font-size="13" font-weight="700" fill="${escapeXml(theme.textMuted)}">Premium Academic · Tap View Profile &amp; Add Friend</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="420" viewBox="0 0 800 420" fill="none">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="800" y2="420" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${escapeXml(theme.bgGradient[0])}"/>
      <stop offset="55%" stop-color="${escapeXml(theme.bgGradient[1])}"/>
      <stop offset="100%" stop-color="${escapeXml(theme.bgGradient[2])}"/>
    </linearGradient>
    <linearGradient id="av" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${c1}"/>
      <stop offset="100%" stop-color="${c2}"/>
    </linearGradient>
    <filter id="frShadow" x="-12%" y="-12%" width="124%" height="140%">
      <feDropShadow dx="0" dy="8" stdDeviation="8" flood-color="#000000" flood-opacity="0.72"/>
    </filter>
    <clipPath id="frClip"><circle cx="400" cy="${avY}" r="45"/></clipPath>
    <clipPath id="frFooterClip"><rect x="96" y="348" width="608" height="34" rx="17"/></clipPath>
  </defs>

  ${
    hasArtBackdrop
      ? `<image href="${layers!.cardBackdrop}" x="0" y="0" width="800" height="420" preserveAspectRatio="xMidYMid slice"/>`
      : `<rect width="800" height="420" fill="url(#bg)"/>
  ${renderPatternMarkup(theme)}`
  }
  <rect x="64" y="${panelTop + 8}" width="672" height="${panelH}" rx="30" fill="#000000" fill-opacity="0.48"/>
  <rect x="64" y="${panelTop}" width="672" height="${panelH}" rx="30" fill="${escapeXml(theme.cardSurface)}" fill-opacity="${hasArtBackdrop ? '0.94' : '1'}"${hasCrown ? '' : ` stroke="${escapeXml(theme.borderColor)}" stroke-width="1.8"`}/>

  <rect x="278" y="${badgeY}" width="244" height="28" rx="14" fill="${escapeXml(theme.pillBg)}"/>
  <text x="400" y="${badgeY + 18}" text-anchor="middle" font-family="Inter, sans-serif" font-size="11" font-weight="800" fill="${escapeXml(theme.pillText)}">PROFILE &amp; FRIEND INVITE</text>

  ${avatarMarkup}

  <text x="400" y="${avY + 86}" text-anchor="middle" font-family="Inter, sans-serif" font-size="24" font-weight="800" fill="${escapeXml(theme.textPrimary)}">${name}</text>
  <text x="400" y="${avY + 105}" text-anchor="middle" font-family="Inter, sans-serif" font-size="14" font-weight="700" fill="${escapeXml(theme.accentPrimary)}">${handle}</text>
  <text x="400" y="${avY + 123}" text-anchor="middle" font-family="Inter, sans-serif" font-size="12" font-weight="800" fill="${escapeXml(theme.textMuted)}">${stats}</text>
  ${footerBar}

  ${hasCrown ? `<image href="${layers!.cardCrown}" x="44" y="-18" width="712" height="187" filter="url(#frShadow)" preserveAspectRatio="xMidYMin meet"/>` : ''}
</svg>`;
}
