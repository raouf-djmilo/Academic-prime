// Modular Discord-Style Card Theme & Avatar Frame Registry (Revision 29)
// Pure zero-dependency JS — single source of truth shared across tgcloud & tests.
// Adding a new theme = appending one CardThemeSpec object below!

export const DEFAULT_PROFILE_THEME = 'frost_glass';
export const DEFAULT_ROOM_THEME = 'frost_glass';
export const DEFAULT_AVATAR_FRAME = 'clean_ring';
export const DEFAULT_OWNED_THEMES = ['frost_glass', 'sky_aurora', 'emerald_pulse'];

export const CARD_THEMES = [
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

export const AVATAR_FRAMES = [
  { id: 'clean_ring', name: 'Clean Ring', ringColor: '#E2E8F0', glowColor: 'rgba(148,163,184,0.2)' },
  { id: 'sky_halo', name: 'Sky Halo', ringColor: '#0EA5E9', glowColor: 'rgba(14,165,233,0.38)' },
  { id: 'emerald_pulse', name: 'Emerald', ringColor: '#10B981', glowColor: 'rgba(16,185,129,0.40)' },
  { id: 'gold_crest', name: 'Gold Crest', ringColor: '#F59E0B', glowColor: 'rgba(245,158,11,0.48)' },
];

export const CARD_THEME_MAP = new Map(CARD_THEMES.map((t) => [t.id, t]));
export const AVATAR_FRAME_MAP = new Map(AVATAR_FRAMES.map((f) => [f.id, f]));

export function getCardThemeById(themeId) {
  return CARD_THEME_MAP.get(String(themeId || '')) || CARD_THEME_MAP.get(DEFAULT_PROFILE_THEME) || CARD_THEMES[0];
}

export function getAvatarFrameById(frameId) {
  return AVATAR_FRAME_MAP.get(String(frameId || '')) || AVATAR_FRAMES[0];
}

export function normalizeOwnedThemes(raw) {
  let list = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string') {
    try {
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  }
  const set = new Set(DEFAULT_OWNED_THEMES);
  for (const id of list) {
    if (CARD_THEME_MAP.has(String(id))) set.add(String(id));
  }
  return Array.from(set);
}

/**
 * Pure unlock & balance guard (used by userCustomization endpoint & unit tests).
 * @param {{ themeId: string; currentCoins?: number; ownedThemes?: string | string[] }} params
 */
export function evaluateThemePurchase({ themeId, currentCoins = 0, ownedThemes = [] }) {
  const theme = CARD_THEME_MAP.get(String(themeId || ''));
  if (!theme) return { ok: false, errorCode: 'THEME_NOT_FOUND', error: 'Theme not found.' };
  const owned = normalizeOwnedThemes(ownedThemes);
  if (owned.includes(theme.id)) {
    return { ok: true, alreadyOwned: true, costCoins: 0, remainingCoins: Number(currentCoins || 0), ownedThemes: owned };
  }
  const cost = Number(theme.unlock?.costCoins || 0);
  if (theme.unlock?.type === 'free' || cost <= 0) {
    return { ok: true, alreadyOwned: false, costCoins: 0, remainingCoins: Number(currentCoins || 0), ownedThemes: [...owned, theme.id] };
  }
  const bal = Math.max(0, Number(currentCoins || 0));
  if (bal < cost) {
    return {
      ok: false,
      errorCode: 'INSUFFICIENT_COINS',
      error: `Need ${cost} Coins (you have ${bal}).`,
      costCoins: cost,
      remainingCoins: bal,
    };
  }
  return {
    ok: true,
    alreadyOwned: false,
    costCoins: cost,
    remainingCoins: bal - cost,
    ownedThemes: [...owned, theme.id],
  };
}
