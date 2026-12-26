// Modular Card Theme, Avatar Frame & 3-Slot Mix & Match Registry (Revision 30.4)
// Zero bundled images in tgcloud/dist or Worker JS — all art assets served from Cloudflare R2
// via immutable Edge-cached GET /assets/:themeId/:file.
// All themes are Free Launch now (pricing.freeLaunch = true) with Telegram Stars metadata ready.

export const CARD_ASSET_CDN_BASE = 'https://premium-academic-card-renderer.a7flowdzd.workers.dev/assets';

export const DEFAULT_PROFILE_THEME = 'frost_glass';
export const DEFAULT_ROOM_THEME = 'frost_glass';
export const DEFAULT_AVATAR_FRAME = 'clean_ring';

export const CARD_ASSET_VERSION = '306';

export function buildThemeAssetUrls(themeId) {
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

export const CARD_THEMES = [
  {
    id: 'royal_gold_crest',
    name: 'Royal Gold Crest',
    target: 'both',
    rarity: 'legendary',
    isLimited: true,
    hasArtBundle: true,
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
    isLimited: true,
    hasArtBundle: true,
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

export const DEFAULT_OWNED_THEMES = CARD_THEMES.map((t) => t.id);

export const ART_THEME_IDS = new Set(CARD_THEMES.filter((t) => t.hasArtBundle).map((t) => t.id));

/**
 * Mix & Match palette rule (Revision 30.5): text/pill colors take their identity from the card crown
 * (then backdrop) so a Royal crown + Neon ring never produces clashing yellow-on-pink chips.
 */
export function pickPaletteTheme(slots, fallbackThemeId) {
  const s = slots || {};
  for (const id of [s.cardCrown, s.backdrop]) {
    if (ART_THEME_IDS.has(String(id || ''))) return String(id);
  }
  return fallbackThemeId || DEFAULT_PROFILE_THEME;
}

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

function normalizeSlotValue(val, fallbackThemeId) {
  if (val === 'none' || val === 'off' || val === '') return val === '' ? '' : 'none';
  if (typeof val === 'string' && ART_THEME_IDS.has(val)) return val;
  if (fallbackThemeId && ART_THEME_IDS.has(fallbackThemeId)) return fallbackThemeId;
  return 'none';
}

/**
 * Normalizes the flexible card_slots_json column with full backward compatibility
 * to profile_card_theme / room_card_theme / avatar_frame.
 */
export function normalizeCardSlots(raw, fallbackThemeId = DEFAULT_PROFILE_THEME) {
  let obj = {};
  if (raw && typeof raw === 'object') {
    obj = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') obj = parsed;
    } catch {
      obj = {};
    }
  }
  const fb = ART_THEME_IDS.has(String(fallbackThemeId || '')) ? String(fallbackThemeId) : 'none';
  return {
    avatarDeco: obj.avatarDeco !== undefined ? normalizeSlotValue(obj.avatarDeco, fb) : fb,
    nameplate: obj.nameplate !== undefined ? normalizeSlotValue(obj.nameplate, fb) : fb,
    cardCrown: obj.cardCrown !== undefined ? normalizeSlotValue(obj.cardCrown, fb) : fb,
    backdrop: obj.backdrop !== undefined ? normalizeSlotValue(obj.backdrop, fb) : fb,
  };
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
  const set = new Set();
  for (const t of CARD_THEMES) {
    if (t.pricing?.freeLaunch || t.unlock?.type === 'free') {
      set.add(t.id);
    }
  }
  for (const id of list) {
    if (CARD_THEME_MAP.has(String(id))) set.add(String(id));
  }
  return Array.from(set);
}

/**
 * Pure unlock & balance guard (Free Launch aware + Telegram Stars ready).
 * @param {{ themeId: string; currentCoins?: number; ownedThemes?: string | string[] }} params
 */
export function evaluateThemePurchase({ themeId, currentCoins = 0, ownedThemes = [] }) {
  const theme = CARD_THEME_MAP.get(String(themeId || ''));
  if (!theme) return { ok: false, errorCode: 'THEME_NOT_FOUND', error: 'Theme not found.' };
  const owned = normalizeOwnedThemes(ownedThemes);
  if (theme.pricing?.freeLaunch || owned.includes(theme.id)) {
    return {
      ok: true,
      alreadyOwned: true,
      costCoins: 0,
      remainingCoins: Math.max(0, Number(currentCoins || 0)),
      ownedThemes: owned.includes(theme.id) ? owned : [...owned, theme.id],
    };
  }
  const cost = Number(theme.unlock?.costCoins || 0);
  if (theme.unlock?.type === 'free' || cost <= 0) {
    return {
      ok: true,
      alreadyOwned: false,
      costCoins: 0,
      remainingCoins: Math.max(0, Number(currentCoins || 0)),
      ownedThemes: [...owned, theme.id],
    };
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
