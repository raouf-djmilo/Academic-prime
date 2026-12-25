// Client Mirror of Discord-Style Modular Card Theme & Avatar Frame Registry (Revision 29)
// Matches tgcloud/lib/cardThemes.js 1:1 for 120 FPS live preview in Profile Settings Studio & InviteGlassModal.

export interface CardBundleAssets {
  avatarDeco: string;
  nameplate: string;
  cardBackdrop: string;
  cardCrown: string;
  bundleThumb: string;
}

export interface CardThemeSpec {
  id: string;
  name: string;
  target: 'both' | 'profile' | 'room';
  rarity: 'starter' | 'rare' | 'epic' | 'legendary';
  bundleType?: '3pc' | 'palette';
  isLimited?: boolean;
  unlock: { type: 'free' | 'coins' | 'rank'; costCoins: number; minTier?: string };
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
  ownedThemes: string[];
  coins: number;
}

export const CARD_THEMES: CardThemeSpec[] = [
  {
    id: 'royal_gold_crest',
    name: 'Royal Gold Crest',
    target: 'both',
    rarity: 'legendary',
    bundleType: '3pc',
    isLimited: true,
    unlock: { type: 'coins', costCoins: 75 },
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
    assets: {
      avatarDeco: '/card-themes/royal_gold_crest/avatar_deco.png',
      nameplate: '/card-themes/royal_gold_crest/nameplate.png',
      cardBackdrop: '/card-themes/royal_gold_crest/card_backdrop.jpg',
      cardCrown: '/card-themes/royal_gold_crest/card_crown.png',
      bundleThumb: '/card-themes/royal_gold_crest/bundle_thumb.jpg',
    },
  },
  {
    id: 'frost_glass',
    name: 'Frost Glass',
    target: 'both',
    rarity: 'starter',
    unlock: { type: 'free', costCoins: 0 },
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
    unlock: { type: 'coins', costCoins: 35 },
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
    unlock: { type: 'coins', costCoins: 50 },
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

export function getAvatarFrameById(frameId?: string): AvatarFrameSpec {
  return AVATAR_FRAMES.find((f) => f.id === frameId) || AVATAR_FRAMES[0];
}

export function isDarkTheme(theme: CardThemeSpec): boolean {
  return (
    theme.palette.textPrimary === '#FFFFFF' ||
    theme.palette.textPrimary === '#F8FAFC' ||
    theme.palette.textPrimary === '#FFFBEB'
  );
}
