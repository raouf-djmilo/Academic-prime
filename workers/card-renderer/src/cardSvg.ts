// Crisp 800x420 SVG Card Generator for Cloudflare Worker (@resvg/resvg-wasm)
// Supports real circular-clipped Telegram avatars with automatic gradient initials fallback,
// plus 5 Discord-style themes & 4 avatar frames mirrored from src/games/core/cardThemes.ts (Revision 29).

// Revision 30.6 — per-crown placement geometry.
// Flame crowns (neon_dragon_blaze) use an exact-fit 800x280 mantle at (0,0) covering top + corners + side wrap.
// Garland crowns (royal_gold_crest) perch over the top edge at (44,-18,712,187).
export interface CrownPlacement {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function crownYForTheme(themeId?: string): number {
  return themeId === 'neon_dragon_blaze' ? 0 : -18;
}

export function crownPlacementForTheme(themeId?: string): CrownPlacement {
  if (themeId === 'neon_dragon_blaze') {
    return { x: 0, y: 0, w: 800, h: 280 };
  }
  return { x: 44, y: -18, w: 712, h: 187 };
}

// Raised-Cosine 7-stop ramp for seam-free ambient nameplate blending (0 ms CPU, zero SVG blur filters).
const RAISED_COSINE_STEPS = [
  { t: 0.0, w: 1.0 },
  { t: 0.16, w: 0.94 },
  { t: 0.33, w: 0.75 },
  { t: 0.5, w: 0.5 },
  { t: 0.67, w: 0.25 },
  { t: 0.84, w: 0.06 },
  { t: 1.0, w: 0.0 },
] as const;

function buildRaisedCosineStops(
  colorHex: string,
  startPct: number,
  endPct: number,
  reverse = false,
  peakOpacity = 1
): string {
  const c = escapeXml(colorHex);
  return RAISED_COSINE_STEPS.map(({ t, w }) => {
    const offset = startPct + (endPct - startPct) * t;
    const op = (reverse ? 1 - w : w) * peakOpacity;
    return `<stop offset="${offset.toFixed(1)}%" stop-color="${c}" stop-opacity="${op.toFixed(2)}"/>`;
  }).join('');
}

interface CardFusionParams {
  prefix: string;
  theme: ThemeSpec;
  hasCrown: boolean;
  panelX: number;
  panelTop: number;
  panelW: number;
  panelH: number;
  footerX: number;
  footerY: number;
  footerW: number;
}

// Revision 30.6 — 3-Layer Physical Card-Skin Fusion (<linearGradient> / <radialGradient> only, 0 ms CPU):
// 1) Back Aura behind the top edge  2) Lit Rim Gradient Stroke (0.72 -> 0.10)  3) Top Ambient Spill (0.18 -> 0 at 32%)
// Plus seamless 4-sided Raised-Cosine ambient Nameplate mask (zero sharp pill/rect border).
function buildCardFusionDefs(p: CardFusionParams): string {
  const { prefix, theme, hasCrown, panelX, panelTop, panelW, panelH, footerY } = p;
  const isLit = theme.isDark || hasCrown;
  const auraPeak = theme.isDark ? (hasCrown ? 0.42 : 0.28) : 0.16;
  const auraMid = theme.isDark ? (hasCrown ? 0.22 : 0.12) : 0.07;
  const rimTop = isLit ? (hasCrown ? 0.72 : 0.56) : 0.42;
  const rimMid = isLit ? (hasCrown ? 0.34 : 0.26) : 0.22;
  const rimBot = isLit ? 0.1 : 0.18;
  const rimBotColor = isLit ? theme.accentPrimary : theme.borderColor;
  const spillTop = isLit ? 0.18 : 0.08;
  const spillMid = isLit ? 0.07 : 0.03;
  const sideSpillPeak = isLit ? (hasCrown ? 0.14 : 0.06) : 0.04;
  const surface = escapeXml(theme.cardSurface);
  const accent1 = escapeXml(theme.accentPrimary);
  const accent2 = escapeXml(theme.accentSecondary);
  const npX = panelX + 4;
  const npW = panelW - 8;
  const npY = footerY - 12;
  const npH = 58;
  const verticalFadeId = prefix === 'rm' ? 'footerFadeV' : 'frFadeV';

  return `<radialGradient id="${prefix}BackAura" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${accent1}" stop-opacity="${auraPeak.toFixed(2)}"/>
      <stop offset="40%" stop-color="${accent2}" stop-opacity="${auraMid.toFixed(2)}"/>
      <stop offset="74%" stop-color="${accent1}" stop-opacity="${(auraMid * 0.32).toFixed(2)}"/>
      <stop offset="100%" stop-color="${accent2}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="${prefix}LitRim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${accent1}" stop-opacity="${rimTop.toFixed(2)}"/>
      <stop offset="22%" stop-color="${accent1}" stop-opacity="${(rimTop * 0.78).toFixed(2)}"/>
      <stop offset="45%" stop-color="${accent2}" stop-opacity="${rimMid.toFixed(2)}"/>
      <stop offset="76%" stop-color="${escapeXml(rimBotColor)}" stop-opacity="${(rimBot * 1.4).toFixed(2)}"/>
      <stop offset="100%" stop-color="${escapeXml(rimBotColor)}" stop-opacity="${rimBot.toFixed(2)}"/>
    </linearGradient>
    <linearGradient id="${prefix}TopSpill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${accent1}" stop-opacity="${spillTop.toFixed(2)}"/>
      <stop offset="32%" stop-color="${accent1}" stop-opacity="${spillMid.toFixed(2)}"/>
      <stop offset="68%" stop-color="${accent2}" stop-opacity="${(spillMid * 0.36).toFixed(2)}"/>
      <stop offset="94%" stop-color="${accent2}" stop-opacity="0"/>
      <stop offset="100%" stop-color="${accent2}" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="${prefix}SideSpill" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${accent1}" stop-opacity="${sideSpillPeak.toFixed(2)}"/>
      <stop offset="55%" stop-color="${accent2}" stop-opacity="${(sideSpillPeak * 0.38).toFixed(2)}"/>
      <stop offset="100%" stop-color="${accent2}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="${prefix}FadeL" x1="0" y1="0" x2="1" y2="0">
      ${buildRaisedCosineStops(surface, 0, 38)}
    </linearGradient>
    <linearGradient id="${prefix}FadeR" x1="0" y1="0" x2="1" y2="0">
      ${buildRaisedCosineStops(surface, 74, 100, true)}
    </linearGradient>
    <linearGradient id="${verticalFadeId}" x1="0" y1="0" x2="0" y2="1">
      ${buildRaisedCosineStops(surface, 0, 36)}
      ${buildRaisedCosineStops(surface, 72, 100, true)}
    </linearGradient>
    <clipPath id="${prefix}PanelClip"><rect x="${panelX}" y="${panelTop}" width="${panelW}" height="${panelH}" rx="30"/></clipPath>
    <clipPath id="${prefix}NpClip"><rect x="${npX}" y="${npY}" width="${npW}" height="${npH}"/></clipPath>`;
}

function buildCardSurfaceFusionLayers(p: CardFusionParams, hasArtBackdrop: boolean): string {
  const { prefix, theme, hasCrown, panelX, panelTop, panelW, panelH } = p;
  const spillH = Math.round(panelH * 0.34);
  const auraCy = panelTop + (hasCrown ? 14 : 26);
  return `<!-- Layer 1.5: Soft Back Aura tying skin into backdrop (0 ms CPU) -->
  <ellipse cx="400" cy="${auraCy}" rx="${hasCrown ? 404 : 380}" ry="${hasCrown ? 116 : 96}" fill="url(#${prefix}BackAura)"/>

  <!-- Layer 2: Card Surface + Top Ambient Spill + Side Shoulder Bounce -->
  <rect x="${panelX}" y="${panelTop + 7}" width="${panelW}" height="${panelH}" rx="30" fill="#000000" fill-opacity="0.34"/>
  <rect x="${panelX}" y="${panelTop}" width="${panelW}" height="${panelH}" rx="30" fill="${escapeXml(theme.cardSurface)}" fill-opacity="${hasArtBackdrop ? '0.95' : '1'}"/>
  <g clip-path="url(#${prefix}PanelClip)">
    <rect x="${panelX}" y="${panelTop}" width="${panelW}" height="${spillH}" fill="url(#${prefix}TopSpill)"/>
    <ellipse cx="${panelX + 10}" cy="${panelTop + 56}" rx="128" ry="96" fill="url(#${prefix}SideSpill)"/>
    <ellipse cx="${panelX + panelW - 10}" cy="${panelTop + 56}" rx="128" ry="96" fill="url(#${prefix}SideSpill)"/>
  </g>
  <rect x="${panelX}" y="${panelTop}" width="${panelW}" height="${panelH}" rx="30" fill="none" stroke="url(#${prefix}LitRim)" stroke-width="1.5"/>`;
}

function buildAmbientNameplateMarkup(
  prefix: string,
  nameplateUri: string,
  panelX: number,
  panelW: number,
  footerY: number,
  isDark: boolean
): string {
  const npX = panelX + 4;
  const npW = panelW - 8;
  const npY = footerY - 12;
  const npH = 58;
  const verticalFadeId = prefix === 'rm' ? 'footerFadeV' : 'frFadeV';
  return `<g clip-path="url(#${prefix}PanelClip)">
    <g clip-path="url(#${prefix}NpClip)">
      <image href="${nameplateUri}" x="${npX}" y="${npY}" width="${npW}" height="${npH}" opacity="${isDark ? '0.86' : '0.90'}" preserveAspectRatio="xMidYMid slice"/>
      <rect x="${npX}" y="${npY}" width="${npW}" height="${npH}" fill="url(#${prefix}FadeL)"/>
      <rect x="${npX}" y="${npY}" width="${npW}" height="${npH}" fill="url(#${prefix}FadeR)"/>
      <rect x="${npX}" y="${npY}" width="${npW}" height="${npH}" fill="url(#${verticalFadeId})"/>
    </g>
  </g>`;
}

// WCAG 2.1 Auto-Contrast helper (ensures CR >= 7.0 readability on any light/dark card theme)
function hexToLinearChannel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(hex: string): number {
  const clean = String(hex || '#111827').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((ch) => ch + ch).join('') : clean.padEnd(6, '0').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return 0.2126 * hexToLinearChannel(r) + 0.7152 * hexToLinearChannel(g) + 0.0722 * hexToLinearChannel(b);
}

export function wcagContrastRatio(hexA: string, hexB: string): number {
  const la = relativeLuminance(hexA);
  const lb = relativeLuminance(hexB);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export function ensureHighContrastText(bgHex: string, preferredHex: string, minRatio = 7.0): string {
  if (wcagContrastRatio(bgHex, preferredHex) >= minRatio) return preferredHex;
  const darkCr = wcagContrastRatio(bgHex, '#0F172A');
  const lightCr = wcagContrastRatio(bgHex, '#FFFFFF');
  return lightCr >= darkCr ? '#FFFFFF' : '#0F172A';
}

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
  neon_dragon_blaze: {
    id: 'neon_dragon_blaze',
    bgGradient: ['#0D071A', '#180B2E', '#2A0F3B'],
    cardSurface: '#130B24',
    cardLip: '#080412',
    borderColor: '#3B1E66',
    accentPrimary: '#F472B6',
    accentSecondary: '#C084FC',
    textPrimary: '#FDF4FF',
    textMuted: '#E9D5FF',
    pillBg: '#271447',
    pillBorder: '#6B21A8',
    pillText: '#FBCFE8',
    footerBg: '#130B24',
    footerText: '#FDF4FF',
    rewardText: '#F472B6',
    vsBg: '#271447',
    vsBorder: '#9333EA',
    vsText: '#F5D0FE',
    divider: '#2E1854',
    codeBg: '#EC4899',
    codeText: '#FFFFFF',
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
  hostBand?: number;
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
  crownY?: number;
  crownPlacement?: CrownPlacement;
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
  const title = escapeXml(truncateText(input.gameTitle || 'VoxDuel', 22));
  const skill = escapeXml(truncateText(input.skillLabel || 'Live Voice · 500 Topics', 28));
  const hName = escapeXml(truncateText(input.hostName || 'Host Player', 16));
  const bandTxt =
    Number.isFinite(input.hostBand) && Number(input.hostBand) > 0
      ? ` · Band ~${Number(input.hostBand).toFixed(1)}`
      : '';
  const hRank = escapeXml(`${input.hostRank || 'Bronze'}${bandTxt}`);
  const hasOpp = Boolean(String(input.opponentName || '').trim());
  const oName = hasOpp ? escapeXml(truncateText(input.opponentName || '', 16)) : 'Open Seat';
  const oSub = hasOpp ? escapeXml(input.opponentRank || 'Ready') : 'Tap to Join';
  const reward = escapeXml(`+${Math.max(0, Number(input.rewardTokens || 30))} Coins`);

  const [hC1, hC2] = pickPalette(input.hostSeed || input.hostName || 'host');
  const [oC1, oC2] = pickPalette(input.opponentSeed || input.opponentName || code);
  const hInit = escapeXml(getInitials(input.hostName || 'H'));
  const oInit = hasOpp ? escapeXml(getInitials(input.opponentName || 'P')) : '+';

  // Revision 30.3 Zero Corner-Collision & Zero <feDropShadow> (pre-baked contact shadow in PNG!)
  const panelX = hasCrown ? 64 : 44;
  const panelW = hasCrown ? 672 : 712;
  const panelTop = hasCrown ? 52 : 32;
  const panelH = hasCrown ? 344 : 352;
  const titleY = hasCrown ? 124 : 80;
  const pillY = hasCrown ? 134 : 92;
  const seatY = hasCrown ? 230 : 206;
  const hostDecoMarkup = hasDeco
    ? `<image href="${layers!.avatarDeco}" x="152" y="${seatY - 68}" width="136" height="136" preserveAspectRatio="xMidYMid meet"/>`
    : '';

  // Revision 30.4 — Zero Online Dot on static JPEG + Raised-Cosine bilateral fade + WCAG CR >= 7.0
  const hostAvatarMarkup = input.hostAvatarDataUri
    ? `<circle cx="220" cy="${seatY}" r="${hasDeco ? 44 : 58}" fill="${escapeXml(frame.outer)}" fill-opacity="0.2"/>
  <circle cx="220" cy="${seatY}" r="43" fill="${escapeXml(theme.cardSurface)}"/>
  <image href="${input.hostAvatarDataUri}" x="177" y="${seatY - 43}" width="86" height="86" clip-path="url(#hostClip)" preserveAspectRatio="xMidYMid slice"/>
  ${hostDecoMarkup}`
    : `<circle cx="220" cy="${seatY}" r="43" fill="url(#hGrad)"/>
  <text x="220" y="${seatY + 11}" text-anchor="middle" font-family="Inter, sans-serif" font-size="30" font-weight="800" fill="#FFFFFF">${hInit}</text>
  ${hostDecoMarkup}`;

  const oppAvatarMarkup = hasOpp
    ? input.opponentAvatarDataUri
      ? `<circle cx="580" cy="${seatY}" r="44" fill="${escapeXml(theme.cardSurface)}" stroke="${escapeXml(theme.vsBorder)}" stroke-width="2"/>
  <image href="${input.opponentAvatarDataUri}" x="537" y="${seatY - 43}" width="86" height="86" clip-path="url(#oppClip)" preserveAspectRatio="xMidYMid slice"/>`
      : `<circle cx="580" cy="${seatY}" r="43" fill="url(#oGrad)"/>
  <text x="580" y="${seatY + 11}" text-anchor="middle" font-family="Inter, sans-serif" font-size="30" font-weight="800" fill="#FFFFFF">${oInit}</text>`
    : `<circle cx="580" cy="${seatY}" r="42" fill="${escapeXml(theme.pillBg)}" stroke="${escapeXml(theme.accentPrimary)}" stroke-width="2.5" stroke-dasharray="9 7"/>
  <text x="580" y="${seatY + 12}" text-anchor="middle" font-family="Inter, sans-serif" font-size="36" font-weight="700" fill="${escapeXml(theme.accentPrimary)}">+</text>`;

  const footerY = hasCrown ? 344 : 334;
  const footerX = hasCrown ? 92 : 76;
  const footerW = hasCrown ? 616 : 648;
  const fusion: CardFusionParams = {
    prefix: 'rm',
    theme,
    hasCrown,
    panelX,
    panelTop,
    panelW,
    panelH,
    footerX,
    footerY,
    footerW,
  };
  const footerBgMarkup = hasNameplate
    ? buildAmbientNameplateMarkup('rm', layers!.nameplate!, panelX, panelW, footerY, theme.isDark)
    : `<rect x="${footerX}" y="${footerY}" width="${footerW}" height="36" rx="18" fill="${escapeXml(theme.footerBg)}" stroke="${escapeXml(theme.borderColor)}" stroke-width="1"/>`;

  const roomCrownPlace = input.crownPlacement || { x: 44, y: input.crownY ?? -18, w: 712, h: 187 };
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
    ${buildCardFusionDefs(fusion)}
    <clipPath id="hostClip"><circle cx="220" cy="${seatY}" r="43"/></clipPath>
    <clipPath id="oppClip"><circle cx="580" cy="${seatY}" r="43"/></clipPath>
  </defs>

  ${
    hasArtBackdrop
      ? `<image href="${layers!.cardBackdrop}" x="0" y="0" width="800" height="420" preserveAspectRatio="xMidYMid slice"/>`
      : `<rect width="800" height="420" fill="url(#bg)"/>
  ${renderPatternMarkup(theme)}`
  }

  ${buildCardSurfaceFusionLayers(fusion, hasArtBackdrop)}

  <!-- Centered Safe-Zone Header (zero pills in top-left/top-right droop corners!) -->
  <text x="400" y="${titleY}" text-anchor="middle" font-family="Inter, sans-serif" font-size="23" font-weight="800" fill="${escapeXml(theme.textPrimary)}">${title}</text>
  <rect x="278" y="${pillY}" width="244" height="26" rx="13" fill="${escapeXml(theme.pillBg)}"/>
  <text x="400" y="${pillY + 17}" text-anchor="middle" font-family="Inter, sans-serif" font-size="11.5" font-weight="800" fill="${escapeXml(theme.pillText)}">${skill}</text>

  ${hostAvatarMarkup}
  <text x="220" y="${seatY + 84}" text-anchor="middle" font-family="Inter, sans-serif" font-size="20" font-weight="800" fill="${escapeXml(theme.textPrimary)}">${hName}</text>
  <text x="220" y="${seatY + 102}" text-anchor="middle" font-family="Inter, sans-serif" font-size="12.5" font-weight="700" fill="${escapeXml(theme.textMuted)}">${hRank}</text>

  <circle cx="400" cy="${seatY}" r="28" fill="${escapeXml(theme.vsBg)}" stroke="${escapeXml(theme.vsBorder)}" stroke-width="1.5"/>
  <text x="400" y="${seatY + 6}" text-anchor="middle" font-family="Inter, sans-serif" font-size="17" font-weight="800" fill="${escapeXml(theme.vsText)}">VS</text>

  ${oppAvatarMarkup}
  <text x="580" y="${seatY + 84}" text-anchor="middle" font-family="Inter, sans-serif" font-size="20" font-weight="800" fill="${hasOpp ? escapeXml(theme.textPrimary) : escapeXml(theme.accentPrimary)}">${oName}</text>
  <text x="580" y="${seatY + 102}" text-anchor="middle" font-family="Inter, sans-serif" font-size="12.5" font-weight="700" fill="${escapeXml(theme.textMuted)}">${oSub}</text>

  ${footerBgMarkup}
  <text x="${footerX + 20}" y="${footerY + 23}" font-family="Inter, sans-serif" font-size="12.5" font-weight="800" letter-spacing="1.2" fill="${escapeXml(theme.footerText)}">ROOM ${code}</text>
  <text x="${footerX + footerW - 20}" y="${footerY + 23}" text-anchor="end" font-family="Inter, sans-serif" font-size="12.5" font-weight="800" fill="${escapeXml(theme.rewardText)}">${reward}</text>

  ${hasCrown ? `<image href="${layers!.cardCrown}" x="${roomCrownPlace.x}" y="${roomCrownPlace.y}" width="${roomCrownPlace.w}" height="${roomCrownPlace.h}" preserveAspectRatio="xMidYMin meet"/>` : ''}
</svg>`;
}

export interface FriendCardInput {
  fromName: string;
  username?: string;
  rankTier?: string;
  tokens?: number;
  arcadeXp?: number;
  estimatedBand?: number;
  userSeed?: string;
  avatarDataUri?: string | null;
  theme?: string;
  frame?: string;
  bundleLayers?: BundleLayerUris;
  crownY?: number;
  crownPlacement?: CrownPlacement;
}

export function buildFriendCardSvg(input: FriendCardInput): string {
  const theme = resolveTheme(input.theme);
  const frame = resolveFrame(input.frame, theme);
  const layers = input.bundleLayers;
  const hasArtBackdrop = Boolean(layers?.cardBackdrop);
  const hasCrown = Boolean(layers?.cardCrown);
  const hasDeco = Boolean(layers?.avatarDeco);
  const hasNameplate = Boolean(layers?.nameplate);

  const name = escapeXml(truncateText(input.fromName || 'Player', 18));
  const handle = input.username
    ? escapeXml(`@${String(input.username).replace(/^@+/, '').slice(0, 22)}`)
    : 'Premium Academic Player';
  const rankLabel = escapeXml(String(input.rankTier || 'Bronze').toUpperCase());
  const bandChip =
    Number.isFinite(input.estimatedBand) && Number(input.estimatedBand) > 0
      ? `Band ~${Number(input.estimatedBand).toFixed(1)}`
      : `${input.rankTier || 'Bronze'} Tier`;
  const coinsChip = `${Math.max(0, Number(input.tokens || 0))} Coins`;
  const xpChip = `${Math.max(0, Number(input.arcadeXp || 0))} XP`;
  const [c1, c2] = pickPalette(input.userSeed || input.fromName || 'user');
  const init = escapeXml(getInitials(input.fromName || 'P'));

  // Revision 30.3 Horizontal Player ID Layout (balanced, zero dead margins, zero theme name waste!)
  const panelX = hasCrown ? 64 : 44;
  const panelW = hasCrown ? 672 : 712;
  const panelTop = hasCrown ? 52 : 34;
  const panelH = hasCrown ? 344 : 352;
  const badgeY = hasCrown ? 114 : 64;
  const avX = 224;
  const avY = hasCrown ? 236 : 206;
  const decoMarkup = hasDeco
    ? `<image href="${layers!.avatarDeco}" x="${avX - 74}" y="${avY - 74}" width="148" height="148" preserveAspectRatio="xMidYMid meet"/>`
    : '';

  const avatarMarkup = input.avatarDataUri
    ? `<circle cx="${avX}" cy="${avY}" r="${hasDeco ? 46 : 58}" fill="${escapeXml(frame.outer)}" fill-opacity="0.22"/>
  <circle cx="${avX}" cy="${avY}" r="45" fill="${escapeXml(theme.cardSurface)}"/>
  <image href="${input.avatarDataUri}" x="${avX - 45}" y="${avY - 45}" width="90" height="90" clip-path="url(#frClip)" preserveAspectRatio="xMidYMid slice"/>
  ${decoMarkup}`
    : `<circle cx="${avX}" cy="${avY}" r="45" fill="url(#av)"/>
  <text x="${avX}" y="${avY + 12}" text-anchor="middle" font-family="Inter, sans-serif" font-size="31" font-weight="800" fill="#FFFFFF">${init}</text>
  ${decoMarkup}`;

  const footerX = hasCrown ? 92 : 76;
  const footerW = hasCrown ? 616 : 648;
  const footerY = hasCrown ? 344 : 334;
  const fusion: CardFusionParams = {
    prefix: 'fr',
    theme,
    hasCrown,
    panelX,
    panelTop,
    panelW,
    panelH,
    footerX,
    footerY,
    footerW,
  };
  const frCrownPlace = input.crownPlacement || { x: 44, y: input.crownY ?? -18, w: 712, h: 187 };
  const footerBar = hasNameplate
    ? `${buildAmbientNameplateMarkup('fr', layers!.nameplate!, panelX, panelW, footerY, theme.isDark)}
  <text x="${footerX + 20}" y="${footerY + 23}" font-family="Inter, sans-serif" font-size="12" font-weight="800" fill="${escapeXml(theme.footerText)}">Tap to view profile &amp; challenge on VoxDuel</text>
  <text x="${footerX + footerW - 20}" y="${footerY + 23}" text-anchor="end" font-family="Inter, sans-serif" font-size="12" font-weight="800" fill="${escapeXml(theme.rewardText)}">Add Friend</text>`
    : `<rect x="${footerX}" y="${footerY}" width="${footerW}" height="36" rx="18" fill="${escapeXml(theme.footerBg)}" stroke="${escapeXml(theme.borderColor)}" stroke-width="1"/>
  <text x="400" y="${footerY + 23}" text-anchor="middle" font-family="Inter, sans-serif" font-size="12.5" font-weight="800" fill="${escapeXml(theme.footerText)}">Tap to view profile &amp; challenge on VoxDuel</text>`;

  const roomCrownPlace = input.crownPlacement || { x: 44, y: input.crownY ?? -18, w: 712, h: 187 };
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
    ${buildCardFusionDefs(fusion)}
    <clipPath id="frClip"><circle cx="${avX}" cy="${avY}" r="45"/></clipPath>
  </defs>

  ${
    hasArtBackdrop
      ? `<image href="${layers!.cardBackdrop}" x="0" y="0" width="800" height="420" preserveAspectRatio="xMidYMid slice"/>`
      : `<rect width="800" height="420" fill="url(#bg)"/>
  ${renderPatternMarkup(theme)}`
  }
  ${buildCardSurfaceFusionLayers(fusion, hasArtBackdrop)}

  <rect x="266" y="${badgeY}" width="268" height="26" rx="13" fill="${escapeXml(theme.pillBg)}"/>
  <text x="400" y="${badgeY + 17}" text-anchor="middle" font-family="Inter, sans-serif" font-size="11" font-weight="800" fill="${escapeXml(theme.pillText)}">PROFILE INVITE · ${rankLabel}</text>

  ${avatarMarkup}

  <text x="328" y="${avY - 14}" text-anchor="start" font-family="Inter, sans-serif" font-size="30" font-weight="800" fill="${escapeXml(theme.textPrimary)}">${name}</text>
  <text x="328" y="${avY + 11}" text-anchor="start" font-family="Inter, sans-serif" font-size="15.5" font-weight="700" fill="${escapeXml(theme.accentPrimary)}">${handle}</text>

  <rect x="328" y="${avY + 26}" width="104" height="28" rx="10" fill="${escapeXml(theme.pillBg)}"/>
  <text x="380" y="${avY + 44}" text-anchor="middle" font-family="Inter, sans-serif" font-size="11.5" font-weight="800" fill="${escapeXml(theme.textPrimary)}">${escapeXml(bandChip)}</text>

  <rect x="440" y="${avY + 26}" width="102" height="28" rx="10" fill="${escapeXml(theme.pillBg)}"/>
  <text x="491" y="${avY + 44}" text-anchor="middle" font-family="Inter, sans-serif" font-size="11.5" font-weight="800" fill="${escapeXml(theme.rewardText)}">${escapeXml(coinsChip)}</text>

  <rect x="550" y="${avY + 26}" width="92" height="28" rx="10" fill="${escapeXml(theme.pillBg)}"/>
  <text x="596" y="${avY + 44}" text-anchor="middle" font-family="Inter, sans-serif" font-size="11.5" font-weight="800" fill="${escapeXml(theme.textMuted)}">${escapeXml(xpChip)}</text>

  ${footerBar}

  ${hasCrown ? `<image href="${layers!.cardCrown}" x="${frCrownPlace.x}" y="${frCrownPlace.y}" width="${frCrownPlace.w}" height="${frCrownPlace.h}" preserveAspectRatio="xMidYMin meet"/>` : ''}
</svg>`;
}
