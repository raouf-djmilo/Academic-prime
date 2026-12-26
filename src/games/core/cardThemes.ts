// Client Mirror of Modular Card Theme, Avatar Frame & 3-Slot Mix & Match Registry (Revision 30.4)
// Zero bundled art inside dist/ -> all art assets served from Cloudflare R2 via immutable Edge Cache.
// Free Launch (all themes unlocked now) + future Telegram Stars pricing structure ready.

export const CARD_ASSET_CDN_BASE = 'https://premium-academic-card-renderer.a7flowdzd.workers.dev/assets';

export interface CardBundleAssets {
  avatarDeco: string;
  nameplate: string;
  cardBackdrop: string;
  cardCrown: string;
  bundleThumb: string;
}

export interface CardSlotsConfig {
  avatarDeco: string; // art themeId | 'none'
  nameplate: string; // art themeId | 'none'
  cardCrown: string; // art themeId | 'none'
  backdrop: string; // art themeId | 'none'
}

export interface ThemeStarsPricing {
  currency: 'stars';
  starsPrice: number;
  plannedStars: number;
  freeLaunch: boolean;
}

export interface CardThemeSpec {
  id: string;
  name: string;
  target: 'both' | 'profile' | 'room';
  rarity: 'starter' | 'rare' | 'epic' | 'legendary';
  hasArtBundle?: boolean;
  isLimited?: boolean;
  unlock: { type: 'free' | 'coins' | 'rank'; costCoins: number; minTier?: string };
  pricing: ThemeStarsPricing;
  palette: {
    bgGradient: [string, string, string];
    cardSurface: string;
    borderGlow: string;
    accentPrimary: string;
    accentSecondary: string;
    textPrimary: string;
    textMuted: string;
  };
  pattern: 'none' | 'dots' | 'grid' | 'aurora' | 'diagonal_waves' | 'hex_mesh';
  avatarFrame: 'clean_ring' | 'sky_halo' | 'emerald_pulse' | 'gold_crest' | 'prism_orbit';
  badgeStyle: 'pill_glass' | 'neon_outline' | 'royal_ribbon';
  assets?: CardBundleAssets;
}

export interface AvatarFrameSpec {
  id: string;
  name: string;
  ringColor: string;
  glowColor: string;
}

export interface UserCustomizationState {
  botDmEnabled: boolean;
  tgWriteAllowed: boolean;
  dmPrefs: {
    room_invites: boolean;
    friend_requests: boolean;
    ghost_beaten: boolean;
  };
  profileCardTheme: string;
  roomCardTheme: string;
  avatarFrame: string;
  cardSlots: CardSlotsConfig;
  ownedThemes: string[];
  coins: number;
}

export const CARD_ASSET_VERSION = '306';

export function buildThemeAssetUrls(themeId: string): CardBundleAssets {
  const base = `${CARD_ASSET_CDN_BASE}/${themeId}`;
  const v = `?v=${CARD_ASSET_VERSION}`;
  return {
    avatarDeco: `${base}/avatar_deco.png${v}`,
    nameplate: `${base}/nameplate.png${v}`,
    cardBackdrop: `${base}/card_backdrop.jpg${v}`,
    cardCrown: `${base}/card_crown.png${v}`,
    bundleThumb: `${base}/bundle_thumb.jpg${v}`,
  };
}

export const CARD_THEMES: CardThemeSpec[] = [
  {
    id: 'royal_gold_crest',
    name: 'Royal Gold Crest',
    target: 'both',
    rarity: 'legendary',
    hasArtBundle: true,
    isLimited: true,
    unlock: { type: 'free', costCoins: 0 },
    pricing: { currency: 'stars', starsPrice: 0, plannedStars: 75, freeLaunch: true },
    palette: {
      bgGradient: ['#11131A', '#171A23', '#241B16'],
      cardSurface: '#181A22',
      borderGlow: 'rgba(255,255,255,0.08)',
      accentPrimary: '#FBBF24',
      accentSecondary: '#E11D48',
      textPrimary: '#FFFBEB',
      textMuted: '#CBD5E1',
    },
    pattern: 'aurora',
    avatarFrame: 'gold_crest',
    badgeStyle: 'royal_ribbon',
    assets: buildThemeAssetUrls('royal_gold_crest'),
  },
  {
    id: 'neon_dragon_blaze',
    name: 'Neon Dragon Blaze',
    target: 'both',
    rarity: 'legendary',
    hasArtBundle: true,
    isLimited: true,
    unlock: { type: 'free', costCoins: 0 },
    pricing: { currency: 'stars', starsPrice: 0, plannedStars: 75, freeLaunch: true },
    palette: {
      bgGradient: ['#0D071A', '#180B2E', '#2A0F3B'],
      cardSurface: '#130B24',
      borderGlow: 'rgba(244,114,182,0.22)',
      accentPrimary: '#F472B6',
      accentSecondary: '#C084FC',
      textPrimary: '#FDF4FF',
      textMuted: '#E9D5FF',
    },
    pattern: 'aurora',
    avatarFrame: 'gold_crest',
    badgeStyle: 'neon_outline',
    assets: buildThemeAssetUrls('neon_dragon_blaze'),
  },
  {
    id: 'frost_glass',
    name: 'Frost Glass',
    target: 'both',
    rarity: 'starter',
    unlock: { type: 'free', costCoins: 0 },
    pricing: { currency: 'stars', starsPrice: 0, plannedStars: 0, freeLaunch: true },
    palette: {
      bgGradient: ['#F0F9FF', '#F8FAFC', '#E0F2FE'],
      cardSurface: '#FFFFFF',
      borderGlow: '#BAE6FD',
      accentPrimary: '#0EA5E9',
      accentSecondary: '#10B981',
      textPrimary: '#0F172A',
      textMuted: '#64748B',
    },
    pattern: 'dots',
    avatarFrame: 'clean_ring',
    badgeStyle: 'pill_glass',
  },
  {
    id: 'sky_aurora',
    name: 'Sky Aurora',
    target: 'both',
    rarity: 'starter',
    unlock: { type: 'free', costCoins: 0 },
    pricing: { currency: 'stars', starsPrice: 0, plannedStars: 0, freeLaunch: true },
    palette: {
      bgGradient: ['#E0F2FE', '#EEF2FF', '#F5F3FF'],
      cardSurface: '#FFFFFF',
      borderGlow: '#A5B4FC',
      accentPrimary: '#4F46E5',
      accentSecondary: '#0EA5E9',
      textPrimary: '#0F172A',
      textMuted: '#6366F1',
    },
    pattern: 'aurora',
    avatarFrame: 'sky_halo',
    badgeStyle: 'pill_glass',
  },
  {
    id: 'emerald_pulse',
    name: 'Emerald Pulse',
    target: 'both',
    rarity: 'starter',
    unlock: { type: 'free', costCoins: 0 },
    pricing: { currency: 'stars', starsPrice: 0, plannedStars: 0, freeLaunch: true },
    palette: {
      bgGradient: ['#ECFDF5', '#F0FDFA', '#E0F2FE'],
      cardSurface: '#FFFFFF',
      borderGlow: '#6EE7B7',
      accentPrimary: '#059669',
      accentSecondary: '#0D9488',
      textPrimary: '#064E3B',
      textMuted: '#047857',
    },
    pattern: 'diagonal_waves',
    avatarFrame: 'emerald_pulse',
    badgeStyle: 'pill_glass',
  },
  {
    id: 'royal_obsidian',
    name: 'Royal Obsidian',
    target: 'both',
    rarity: 'epic',
    unlock: { type: 'free', costCoins: 0 },
    pricing: { currency: 'stars', starsPrice: 0, plannedStars: 35, freeLaunch: true },
    palette: {
      bgGradient: ['#0F172A', '#1E293B', '#0B1120'],
      cardSurface: '#111827',
      borderGlow: '#F59E0B',
      accentPrimary: '#FBBF24',
      accentSecondary: '#38BDF8',
      textPrimary: '#F8FAFC',
      textMuted: '#CBD5E1',
    },
    pattern: 'grid',
    avatarFrame: 'gold_crest',
    badgeStyle: 'royal_ribbon',
  },
  {
    id: 'crimson_volt',
    name: 'Crimson Volt',
    target: 'both',
    rarity: 'legendary',
    unlock: { type: 'free', costCoins: 0 },
    pricing: { currency: 'stars', starsPrice: 0, plannedStars: 50, freeLaunch: true },
    palette: {
      bgGradient: ['#1E1B4B', '#4C1D95', '#881337'],
      cardSurface: '#111827',
      borderGlow: '#FB7185',
      accentPrimary: '#38BDF8',
      accentSecondary: '#FB7185',
      textPrimary: '#FFFFFF',
      textMuted: '#E2E8F0',
    },
    pattern: 'hex_mesh',
    avatarFrame: 'gold_crest',
    badgeStyle: 'neon_outline',
  },
];

export const ART_BUNDLE_THEMES = CARD_THEMES.filter((t) => t.hasArtBundle && t.assets);

export const AVATAR_FRAMES: AvatarFrameSpec[] = [
  { id: 'clean_ring', name: 'Clean Ring', ringColor: '#CBD5E1', glowColor: 'rgba(148,163,184,0.22)' },
  { id: 'sky_halo', name: 'Sky Halo', ringColor: '#0EA5E9', glowColor: 'rgba(14,165,233,0.40)' },
  { id: 'emerald_pulse', name: 'Emerald', ringColor: '#10B981', glowColor: 'rgba(16,185,129,0.42)' },
  { id: 'gold_crest', name: 'Gold Crest', ringColor: '#F59E0B', glowColor: 'rgba(245,158,11,0.48)' },
];

export function getCardThemeById(themeId?: string): CardThemeSpec {
  return (
    CARD_THEMES.find((t) => t.id === themeId) ||
    CARD_THEMES.find((t) => t.id === 'frost_glass') ||
    CARD_THEMES[0]
  );
}

export function getBundleAssets(themeId?: string): CardBundleAssets | null {
  return getCardThemeById(themeId).assets || null;
}

/**
 * Mix & Match palette rule (Revision 30.5): text/pill colors follow the card crown, then the backdrop,
 * so a Royal crown + Neon ring never mixes yellow chips onto a pink card.
 */
export function resolvePaletteThemeId(fallbackThemeId?: string, slots?: Partial<CardSlotsConfig>): string {
  for (const id of [slots?.cardCrown, slots?.backdrop]) {
    if (id && id !== 'none' && getCardThemeById(id).hasArtBundle) return id;
  }
  return fallbackThemeId || 'frost_glass';
}

export function resolveEffectiveBundleAssets(
  fallbackThemeId?: string,
  slots?: Partial<CardSlotsConfig>
): Partial<CardBundleAssets> {
  const fb = getCardThemeById(fallbackThemeId).hasArtBundle ? fallbackThemeId! : 'none';
  const pick = (slotVal: string | undefined, fileKey: keyof CardBundleAssets): string | undefined => {
    const id = slotVal !== undefined ? slotVal : fb;
    if (!id || id === 'none' || id === 'off') return undefined;
    return getBundleAssets(id)?.[fileKey];
  };
  return {
    avatarDeco: pick(slots?.avatarDeco, 'avatarDeco'),
    nameplate: pick(slots?.nameplate, 'nameplate'),
    cardCrown: pick(slots?.cardCrown, 'cardCrown'),
    cardBackdrop: pick(slots?.backdrop, 'cardBackdrop'),
    bundleThumb: pick(slots?.backdrop || slots?.cardCrown, 'bundleThumb'),
  };
}

export function getAvatarFrameById(frameId?: string): AvatarFrameSpec {
  return AVATAR_FRAMES.find((f) => f.id === frameId) || AVATAR_FRAMES[0];
}

export function isDarkTheme(theme: CardThemeSpec): boolean {
  return (
    theme.palette.textPrimary === '#FFFFFF' ||
    theme.palette.textPrimary === '#F8FAFC' ||
    theme.palette.textPrimary === '#FFFBEB' ||
    theme.palette.textPrimary === '#FDF4FF'
  );
}
