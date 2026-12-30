// Pure Ticket Economy, Room Tier Enforcement, Stars Catalog & HMAC Audit Pass Module
// Zero SDK / DOM / Node imports — runs identically in tgcloud V8 isolate, Workers, and Node tests.
import { hmacSha256Hex } from './inviteCards.js';
import { utcDayKey } from './echoEconomy.js';
import { normalizeTopicDomain } from './topicIndex300.js';

export const TICKET_ECONOMY = {
  DAILY_SILVER_REFILL: 5,
  MAX_SILVER_BONUS: 50,
  DAILY_GUEST_FREE_CAP: 10,
  DAILY_AD_REWARD_CAP: 5,
  DAILY_DOUBLE_REWARDS_CAP: 4, // dedicated daily cap for 2x Coins & SP ads
  AD_COOLDOWN_MS: 3 * 60 * 1000, // 3 minutes between rewarded ads (anti-IVT protection)
  AUDIT_PASS_TTL_MS: 25 * 60 * 1000, // 25 minutes per match
  PRO_DURATION_MS: 30 * 24 * 60 * 60 * 1000, // 30 days
  PRO_COINS_MULTIPLIER: 1.5,
  PRO_DAILY_GOLD_LIMIT: 5, // Non-stacking daily PRO Golden tickets (resets midnight UTC)
  PRO_DAILY_SILVER_LIMIT: 10, // Non-stacking daily PRO Silver tickets (resets midnight UTC)
  PRO_ONE_TIME_COINS_BONUS: 10000, // One-time Coins grant upon PRO activation
  STREAK_FREEZE_MAX: 2,
  FREE_TASTE_STREAK_STEP: 5, // 5-day streak -> +1 Free Golden Ticket
  FREE_TASTE_FRIENDS_STEP: 2, // 2 active invited friends -> +1 Free Golden Ticket
  DOUBLE_COINS_WINDOW_MS: 10 * 60 * 1000, // 10 minutes after match settlement
  LOBBY_GUEST_AFK_MS: 90 * 1000, // 90 seconds unready AFK auto-eviction in lobby
  JOIN_FAIL_LIMIT_PER_MIN: 5, // max 5 failed room code join attempts/min per user
};

export const DOUBLE_COINS_WINDOW_MS = TICKET_ECONOMY.DOUBLE_COINS_WINDOW_MS;
export const LOBBY_GUEST_AFK_MS = TICKET_ECONOMY.LOBBY_GUEST_AFK_MS;
export const JOIN_FAIL_LIMIT_PER_MIN = TICKET_ECONOMY.JOIN_FAIL_LIMIT_PER_MIN;

// Server-controlled Ad Kill-Switch modes (defaults strictly to 'off' until publisher approval)
export const AD_MODES = ['off', 'waterfall', 'adsgram', 'monetag'];

export function normalizeAdMode(raw) {
  const clean = String(raw ?? 'off').trim().toLowerCase();
  return AD_MODES.includes(clean) ? clean : 'off';
}

export function isValidAdModeInput(raw) {
  const clean = String(raw ?? '').trim().toLowerCase();
  return AD_MODES.includes(clean);
}

/**
 * Sanitizes Partner / Cross-Promo tasks read from tgcloud KV ('config:partner_tasks').
 * Strictly allows https:// URLs only, clamps rewardSilver to 1..5, and caps list at 20 items.
 */
export function normalizePartnerTasks(rawList) {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object') continue;
    const id = String(raw.id || '')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 40);
    const title = String(raw.title || '').trim().slice(0, 48);
    const subtitle = String(raw.subtitle || '').trim().slice(0, 80);
    const url = String(raw.url || '').trim().slice(0, 240);
    if (!id || !title || !url || seen.has(id)) continue;
    if (!/^https:\/\/[^\s]+$/i.test(url)) continue;
    seen.add(id);
    const rewardRaw = Number(raw.rewardSilver);
    const rewardSilver = Number.isFinite(rewardRaw)
      ? Math.max(1, Math.min(5, Math.round(rewardRaw)))
      : 1;
    out.push({
      id,
      title,
      subtitle,
      url,
      rewardSilver,
      enabled: Boolean(raw.enabled),
    });
    if (out.length >= 20) break;
  }
  return out;
}

export function getActivePartnerTasks(rawList) {
  return normalizePartnerTasks(rawList).filter((t) => t.enabled);
}

export const ROOM_TIERS = {
  SILVER: 'silver',
  GOLD: 'gold',
};

export const ROOM_TIER_LIMITS = {
  silver: {
    'echo-arena': {
      maxPlayers: 2,
      maxRounds: 3,
      defaultRounds: 3,
      allowedRounds: [1, 2, 3],
      allowedDifficulties: ['normal'],
      allowedAccents: ['mixed'],
    },
    'vox-duel': {
      maxPlayers: 2,
      maxRounds: 3,
      defaultRounds: 2,
      allowedRounds: [1, 2, 3],
      allowedPaceModes: ['classic'],
      allowedLadderModes: ['relaxed', 'standard'],
      allowCustomIdea: false,
    },
  },
  gold: {
    'echo-arena': {
      maxPlayers: 4,
      maxRounds: 6,
      defaultRounds: 4,
      allowedRounds: [1, 2, 3, 4, 5, 6],
      allowedDifficulties: ['normal', 'pro'],
      allowedAccents: ['mixed', 'US', 'UK'],
    },
    'vox-duel': {
      maxPlayers: 2,
      maxRounds: 6,
      defaultRounds: 4,
      allowedRounds: [1, 2, 3, 4, 6],
      allowedPaceModes: ['classic', 'blitz'],
      allowedLadderModes: ['relaxed', 'standard', 'pro'],
      allowCustomIdea: true,
    },
  },
};

export const STARS_CATALOG = {
  academic_pro_30d: {
    sku: 'academic_pro_30d',
    title: 'PRO · 30d',
    description: '5 Gold/day · 10 Silver/day · 10k Coins · 1.5x · Ad-Free',
    starsPrice: 1190,
    goldenTickets: 0,
    proDays: 30,
    proCoinsBonus: TICKET_ECONOMY.PRO_ONE_TIME_COINS_BONUS,
    proDailyGold: TICKET_ECONOMY.PRO_DAILY_GOLD_LIMIT,
    proDailySilver: TICKET_ECONOMY.PRO_DAILY_SILVER_LIMIT,
    streakFreezes: 0,
    badge: 'VIP',
  },
  golden_5: {
    sku: 'golden_5',
    title: '5 Golden Tickets',
    description: '4P Squad · 6 Rounds',
    starsPrice: 49,
    goldenTickets: 5,
    proDays: 0,
    streakFreezes: 0,
    badge: '',
  },
  golden_15: {
    sku: 'golden_15',
    title: '15 Golden Tickets',
    description: 'All accents & squads',
    starsPrice: 129,
    goldenTickets: 15,
    proDays: 0,
    streakFreezes: 0,
    badge: 'Popular',
  },
  golden_35: {
    sku: 'golden_35',
    title: '35 Golden Tickets',
    description: 'Full squad pack',
    starsPrice: 269,
    goldenTickets: 35,
    proDays: 0,
    streakFreezes: 0,
    badge: '',
  },
  golden_79: {
    sku: 'golden_79',
    title: '79 Golden Tickets',
    description: 'Tournament host pack',
    starsPrice: 549,
    goldenTickets: 79,
    proDays: 0,
    streakFreezes: 0,
    badge: '',
  },
  golden_109: {
    sku: 'golden_109',
    title: '109 Golden Tickets',
    description: 'Lowest cost per ticket',
    starsPrice: 699,
    goldenTickets: 109,
    proDays: 0,
    streakFreezes: 0,
    badge: 'Best Value',
  },
  streak_freeze: {
    sku: 'streak_freeze',
    title: 'Streak Freeze',
    description: 'Saves 1 missed day',
    starsPrice: 50,
    goldenTickets: 0,
    proDays: 0,
    streakFreezes: 1,
    badge: 'Shield',
  },
};

export const COINS_CATALOG = {
  coins_gold_2: {
    sku: 'coins_gold_2',
    title: '2 Golden Tickets',
    description: 'Exchange earned Coins',
    coinsPrice: 999,
    goldenTickets: 2,
    badge: '',
  },
  coins_gold_6: {
    sku: 'coins_gold_6',
    title: '6 Golden Tickets',
    description: 'Save 7% vs 2-pack',
    coinsPrice: 2790,
    goldenTickets: 6,
    badge: 'Save 7%',
  },
};

export const COINS_CATALOG_LIST = Object.values(COINS_CATALOG);

export function evaluateStreakFreezePurchaseGuard(currentFreezes, item) {
  if (!item || Number(item.streakFreezes || 0) <= 0) return { ok: true };
  const held = Math.max(0, Number(currentFreezes || 0));
  if (held >= TICKET_ECONOMY.STREAK_FREEZE_MAX) {
    return {
      ok: false,
      errorCode: 'FREEZE_FULL',
      error: `Streak Freeze inventory is already full (${TICKET_ECONOMY.STREAK_FREEZE_MAX}/${TICKET_ECONOMY.STREAK_FREEZE_MAX}).`,
    };
  }
  return { ok: true };
}

// Backward-compatible legacy SKU lookup strictly for pending pre_checkout / fulfillment / refund webhooks
export const LEGACY_STARS_SKUS = {
  gold_pack_3: {
    sku: 'gold_pack_3',
    title: '3 Golden Tickets',
    description: 'Open 3 Golden Rooms.',
    starsPrice: 35,
    goldenTickets: 3,
    proDays: 0,
    streakFreezes: 0,
  },
  golden_3: {
    sku: 'golden_3',
    title: '3 Golden Tickets',
    description: 'Open 3 Golden Rooms.',
    starsPrice: 35,
    goldenTickets: 3,
    proDays: 0,
    streakFreezes: 0,
  },
  gold_pack_10: {
    sku: 'gold_pack_10',
    title: '10 Golden Tickets',
    description: 'Open 10 Golden Rooms.',
    starsPrice: 99,
    goldenTickets: 10,
    proDays: 0,
    streakFreezes: 0,
  },
  golden_10: {
    sku: 'golden_10',
    title: '10 Golden Tickets',
    description: 'Open 10 Golden Rooms.',
    starsPrice: 99,
    goldenTickets: 10,
    proDays: 0,
    streakFreezes: 0,
  },
  streak_freeze_1: {
    sku: 'streak_freeze_1',
    title: 'Streak Freeze',
    description: 'Protects 1 missed day.',
    starsPrice: 50,
    goldenTickets: 0,
    proDays: 0,
    streakFreezes: 1,
  },
};

export function resolveStarsSku(skuRaw) {
  const key = String(skuRaw || '').trim();
  return STARS_CATALOG[key] || LEGACY_STARS_SKUS[key] || null;
}

export const STARS_CATALOG_LIST = Object.values(STARS_CATALOG);

export function normalizeRoomTier(raw) {
  return String(raw || '').trim().toLowerCase() === 'gold' ? 'gold' : 'silver';
}

export function getRoomTierLimits(gameId, roomTier = 'silver') {
  const tier = normalizeRoomTier(roomTier);
  const gid = String(gameId || '').trim() === 'echo-arena' ? 'echo-arena' : 'vox-duel';
  return ROOM_TIER_LIMITS[tier][gid];
}

export function getMaxSeatsForGameAndTier(gameId, roomTier = 'silver') {
  const gid = String(gameId || '').trim();
  if (gid !== 'echo-arena') return 2;
  return normalizeRoomTier(roomTier) === 'gold' ? 4 : 2;
}

/**
 * Strictly clamps any EchoArena or VoxDuel room config to its paid roomTier limits.
 * Guarantees a Silver room can NEVER exceed 2P / 3R / Normal / Mixed (Echo) or 3R / Classic / Standard (Vox).
 */
export function enforceConfigForRoomTier(gameId, rawConfig = {}, roomTier = 'silver') {
  const tier = normalizeRoomTier(roomTier);
  const src = rawConfig && typeof rawConfig === 'object' ? rawConfig : {};
  const gid = String(gameId || '').trim();

  if (gid === 'echo-arena') {
    const limits = ROOM_TIER_LIMITS[tier]['echo-arena'];
    const rawR = Math.round(Number(src.totalRounds));
    const totalRounds = Number.isFinite(rawR)
      ? Math.max(1, Math.min(limits.maxRounds, rawR))
      : limits.defaultRounds;
    const difficulty =
      tier === 'gold' && src.difficulty === 'pro' ? 'pro' : 'normal';
    const accentFilter =
      tier === 'gold' && (src.accentFilter === 'US' || src.accentFilter === 'UK')
        ? src.accentFilter
        : 'mixed';
    const displayMode =
      src.displayMode === 'scripted' || src.displayMode === 'blind'
        ? src.displayMode
        : 'progressive';
    return {
      totalRounds,
      difficulty,
      displayMode,
      accentFilter,
      roomTier: tier,
      maxSeats: limits.maxPlayers,
    };
  }

  if (gid === 'vox-duel') {
    const limits = ROOM_TIER_LIMITS[tier]['vox-duel'];
    const rawR = Math.round(Number(src.totalRounds));
    const totalRounds = Number.isFinite(rawR)
      ? Math.max(1, Math.min(limits.maxRounds, rawR))
      : limits.defaultRounds;
    const roleMode = src.roleMode === 'random' ? 'random' : 'one_by_one';
    const paceMode = tier === 'gold' && src.paceMode === 'blitz' ? 'blitz' : 'classic';
    const ladderMode =
      tier === 'gold' && src.ladderMode === 'pro'
        ? 'pro'
        : src.ladderMode === 'relaxed'
        ? 'relaxed'
        : 'standard';
    const customIdea =
      tier === 'gold' && typeof src.customIdea === 'string'
        ? src.customIdea.trim().replace(/\s+/g, ' ').slice(0, 80)
        : '';
    return {
      totalRounds,
      roleMode,
      paceMode,
      ladderMode,
      topicCategory: normalizeTopicDomain(src.topicCategory),
      customIdea,
      roomTier: tier,
      maxSeats: limits.maxPlayers,
    };
  }

  return {
    ...src,
    roomTier: tier,
    maxSeats: 2,
  };
}

/**
 * Pure daily-refill & rolling-counter normalization (no side effects).
 */
export function normalizeWalletSnapshot(row, nowMs = Date.now()) {
  const today = utcDayKey(nowMs);
  const src = row && typeof row === 'object' ? row : {};

  const needsSilverRefill = String(src.silverRefillDate || '') !== today;
  const silverFreeDaily = needsSilverRefill
    ? TICKET_ECONOMY.DAILY_SILVER_REFILL
    : Math.max(0, Math.min(TICKET_ECONOMY.DAILY_SILVER_REFILL, Number(src.silverFreeDaily ?? 0)));
  const silverBonus = Math.max(0, Math.min(TICKET_ECONOMY.MAX_SILVER_BONUS, Number(src.silverBonus || 0)));
  const goldenTickets = Math.max(0, Number(src.goldenTickets || 0));
  const proExpiresAt = Math.max(0, Number(src.proExpiresAt || 0));
  const isPro = proExpiresAt > nowMs;
  const proDaysLeft = isPro ? Math.max(1, Math.ceil((proExpiresAt - nowMs) / (24 * 60 * 60 * 1000))) : 0;

  const guestJoinsCount =
    String(src.guestJoinsDate || '') === today ? Math.max(0, Number(src.guestJoinsCount || 0)) : 0;
  const adsWatchedCount =
    String(src.adsWatchedDate || '') === today ? Math.max(0, Number(src.adsWatchedCount || 0)) : 0;
  const lastAdRewardAt = Math.max(0, Number(src.lastAdRewardAt || 0));
  const adCooldownMsLeft =
    lastAdRewardAt > 0 ? Math.max(0, TICKET_ECONOMY.AD_COOLDOWN_MS - (nowMs - lastAdRewardAt)) : 0;
  const doubleRewardsToday = Math.max(0, Number(src.doubleRewardsToday || 0));
  const doubleRewardsMax = TICKET_ECONOMY.DAILY_DOUBLE_REWARDS_CAP || 4;
  const doubleRewardsRemaining = Math.max(0, doubleRewardsMax - doubleRewardsToday);

  let dailyTasks = {};
  if (String(src.dailyTasksDate || '') === today) {
    try {
      const parsed = typeof src.dailyTasksJson === 'string' ? JSON.parse(src.dailyTasksJson) : src.dailyTasksJson;
      if (parsed && typeof parsed === 'object') dailyTasks = parsed;
    } catch {
      dailyTasks = {};
    }
  }

  let tasteMilestones = { streakClaimedCycle: 0, friendsClaimedCycle: 0 };
  try {
    const parsed =
      typeof src.tasteMilestonesJson === 'string'
        ? JSON.parse(src.tasteMilestonesJson)
        : src.tasteMilestonesJson;
    if (parsed && typeof parsed === 'object') {
      tasteMilestones = {
        streakClaimedCycle: Math.max(0, Number(parsed.streakClaimedCycle || 0)),
        friendsClaimedCycle: Math.max(0, Number(parsed.friendsClaimedCycle || 0)),
      };
    }
  } catch {
    // default
  }

  const silverTotal = silverFreeDaily + silverBonus;
  const adsRemainingToday = Math.max(0, TICKET_ECONOMY.DAILY_AD_REWARD_CAP - adsWatchedCount);
  const proDailyGoldUsed = Math.max(0, Number(src.proDailyGoldUsed || 0));
  const proDailySilverUsed = Math.max(0, Number(src.proDailySilverUsed || 0));
  const proDailyGoldRemaining = isPro
    ? Math.max(0, TICKET_ECONOMY.PRO_DAILY_GOLD_LIMIT - proDailyGoldUsed)
    : 0;
  const proDailySilverRemaining = isPro
    ? Math.max(0, TICKET_ECONOMY.PRO_DAILY_SILVER_LIMIT - proDailySilverUsed)
    : 0;

  return {
    today,
    needsWrite:
      needsSilverRefill ||
      String(src.guestJoinsDate || '') !== today ||
      String(src.adsWatchedDate || '') !== today ||
      String(src.dailyTasksDate || '') !== today,
    silverFreeDaily,
    silverBonus,
    silverTotal,
    dailySilverMax: TICKET_ECONOMY.DAILY_SILVER_REFILL,
    goldenTickets,
    proExpiresAt,
    isPro,
    proDaysLeft,
    proDailyGoldUsed,
    proDailyGoldMax: TICKET_ECONOMY.PRO_DAILY_GOLD_LIMIT,
    proDailyGoldRemaining,
    proDailySilverUsed,
    proDailySilverMax: TICKET_ECONOMY.PRO_DAILY_SILVER_LIMIT,
    proDailySilverRemaining,
    guestJoinsCount,
    guestJoinsMax: TICKET_ECONOMY.DAILY_GUEST_FREE_CAP,
    guestJoinsRemaining: Math.max(0, TICKET_ECONOMY.DAILY_GUEST_FREE_CAP - guestJoinsCount),
    adsWatchedCount,
    adsDailyMax: TICKET_ECONOMY.DAILY_AD_REWARD_CAP,
    adsRemainingToday,
    lastAdRewardAt,
    adCooldownSecLeft: Math.ceil(adCooldownMsLeft / 1000),
    canWatchRewardedAd: !isPro && adsRemainingToday > 0 && adCooldownMsLeft === 0,
    doubleRewardsToday,
    doubleRewardsMax,
    doubleRewardsRemaining,
    dailyTasks: {
      solo_round: Boolean(dailyTasks.solo_round),
      invite_friend: Boolean(dailyTasks.invite_friend),
    },
    tasteMilestones,
  };
}

/**
 * Pure debit decision for spending 1 ticket:
 * - Standard users: spends free daily Silver before bonus Silver; Gold spends goldenTickets.
 * - PRO users (non-stacking daily allowance):
 *   * Gold rooms consume 1 of 5 daily PRO Golden tickets first, then fall back to purchased goldenTickets.
 *   * Silver rooms consume 1 of 10 daily PRO Silver tickets first, then fall back to silverFreeDaily/silverBonus.
 */
export function evaluateHostTicketDebit(walletSnap, requestedTier = 'silver') {
  const tier = normalizeRoomTier(requestedTier);
  if (walletSnap.isPro) {
    if (tier === 'gold') {
      if (Number(walletSnap.proDailyGoldRemaining || 0) > 0) {
        return {
          ok: true,
          effectiveTier: 'gold',
          silverFreeDelta: 0,
          silverBonusDelta: 0,
          goldenDelta: 0,
          proDailyKind: 'pro_daily_gold',
          usedPro: true,
        };
      }
      if (walletSnap.goldenTickets >= 1) {
        return {
          ok: true,
          effectiveTier: 'gold',
          silverFreeDelta: 0,
          silverBonusDelta: 0,
          goldenDelta: -1,
          proDailyKind: null,
          usedPro: false,
        };
      }
      return {
        ok: false,
        errorCode: 'PRO_DAILY_GOLD_LIMIT',
        error: `Daily PRO limit reached (${TICKET_ECONOMY.PRO_DAILY_GOLD_LIMIT}/${TICKET_ECONOMY.PRO_DAILY_GOLD_LIMIT} Golden today). Buy a pack to keep hosting.`,
      };
    }

    // Silver room for PRO: use 1 of 10 daily PRO Silver first
    if (Number(walletSnap.proDailySilverRemaining || 0) > 0) {
      return {
        ok: true,
        effectiveTier: 'gold', // PRO enjoys full engine quality inside daily allowance
        silverFreeDelta: 0,
        silverBonusDelta: 0,
        goldenDelta: 0,
        proDailyKind: 'pro_daily_silver',
        usedPro: true,
      };
    }
    if (walletSnap.silverFreeDaily >= 1) {
      return {
        ok: true,
        effectiveTier: 'silver',
        silverFreeDelta: -1,
        silverBonusDelta: 0,
        goldenDelta: 0,
        proDailyKind: null,
        usedPro: false,
      };
    }
    if (walletSnap.silverBonus >= 1) {
      return {
        ok: true,
        effectiveTier: 'silver',
        silverFreeDelta: 0,
        silverBonusDelta: -1,
        goldenDelta: 0,
        proDailyKind: null,
        usedPro: false,
      };
    }
    return {
      ok: false,
      errorCode: 'PRO_DAILY_SILVER_LIMIT',
      error: `Daily PRO Silver limit reached (${TICKET_ECONOMY.PRO_DAILY_SILVER_LIMIT}/${TICKET_ECONOMY.PRO_DAILY_SILVER_LIMIT} today).`,
    };
  }
  if (tier === 'gold') {
    if (walletSnap.goldenTickets < 1) {
      return {
        ok: false,
        errorCode: 'NO_GOLDEN_TICKETS',
        error: 'You need a Golden Ticket to start a Golden room.',
      };
    }
    return {
      ok: true,
      effectiveTier: 'gold',
      silverFreeDelta: 0,
      silverBonusDelta: 0,
      goldenDelta: -1,
      usedPro: false,
    };
  }
  // Silver tier
  if (walletSnap.silverFreeDaily >= 1) {
    return {
      ok: true,
      effectiveTier: 'silver',
      silverFreeDelta: -1,
      silverBonusDelta: 0,
      goldenDelta: 0,
      usedPro: false,
    };
  }
  if (walletSnap.silverBonus >= 1) {
    return {
      ok: true,
      effectiveTier: 'silver',
      silverFreeDelta: 0,
      silverBonusDelta: -1,
      goldenDelta: 0,
      usedPro: false,
    };
  }
  return {
    ok: false,
    errorCode: 'NO_SILVER_TICKETS',
    error: 'Out of Silver Tickets — watch a quick ad or switch to a Golden Ticket.',
  };
}

export function evaluateAdEligibility(walletSnap, nowMs = Date.now()) {
  if (walletSnap.adsWatchedCount >= TICKET_ECONOMY.DAILY_AD_REWARD_CAP) {
    return {
      ok: false,
      errorCode: 'AD_DAILY_CAP',
      error: `Daily ad reward limit reached (${TICKET_ECONOMY.DAILY_AD_REWARD_CAP}/${TICKET_ECONOMY.DAILY_AD_REWARD_CAP}). Come back tomorrow!`,
      cooldownSecLeft: 0,
    };
  }
  const elapsed = walletSnap.lastAdRewardAt > 0 ? nowMs - walletSnap.lastAdRewardAt : TICKET_ECONOMY.AD_COOLDOWN_MS;
  if (elapsed < TICKET_ECONOMY.AD_COOLDOWN_MS) {
    const cooldownSecLeft = Math.ceil((TICKET_ECONOMY.AD_COOLDOWN_MS - elapsed) / 1000);
    return {
      ok: false,
      errorCode: 'AD_COOLDOWN',
      error: `Please wait ${cooldownSecLeft}s before watching another rewarded ad.`,
      cooldownSecLeft,
    };
  }
  return { ok: true, cooldownSecLeft: 0 };
}

export function computeFreeTasteProgress({ streakDays = 0, friendsCount = 0, tasteMilestones = {} } = {}) {
  const streakClaimed = Math.max(0, Number(tasteMilestones.streakClaimedCycle || 0));
  const friendsClaimed = Math.max(0, Number(tasteMilestones.friendsClaimedCycle || 0));
  const streakTarget = (streakClaimed + 1) * TICKET_ECONOMY.FREE_TASTE_STREAK_STEP;
  const friendsTarget = (friendsClaimed + 1) * TICKET_ECONOMY.FREE_TASTE_FRIENDS_STEP;
  const sDays = Math.max(0, Number(streakDays || 0));
  const fCount = Math.max(0, Number(friendsCount || 0));

  return {
    streak5: {
      current: sDays,
      target: streakTarget,
      claimedCount: streakClaimed,
      claimable: sDays >= streakTarget,
      nextCycle: streakClaimed + 1,
    },
    friends2: {
      current: fCount,
      target: friendsTarget,
      claimedCount: friendsClaimed,
      claimable: fCount >= friendsTarget,
      nextCycle: friendsClaimed + 1,
    },
  };
}

// ============================================================================
// CRYPTOGRAPHIC HMAC-SHA256 AUDIT PASS (tgcloud <-> workers/vox-audit & voice-hub)
// Prevents clients from ever forging roomTier='gold', maxRounds=6, or maxPlayers=4!
// ============================================================================

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function canonicalAuditPassMessage(p) {
  const allowed = Array.isArray(p.allowedUsers)
    ? Array.from(new Set(p.allowedUsers.map((u) => String(u || '').trim()).filter(Boolean))).sort().join(',')
    : '';
  return [
    'ap1',
    String(p.roomCode || '').toUpperCase(),
    String(p.gameId || ''),
    normalizeRoomTier(p.tier),
    Math.max(1, Math.min(6, Math.round(Number(p.maxRounds || 3)))),
    String(p.hostUserId || ''),
    allowed,
    Math.round(Number(p.exp || 0)),
  ].join('|');
}

export function signAuditPass(payload, secret) {
  if (!secret || String(secret).trim().length < 16) return null;
  const allowedUsers = Array.from(
    new Set((payload.allowedUsers || []).map((u) => String(u || '').trim()).filter(Boolean))
  ).sort();
  const body = {
    v: 1,
    roomCode: String(payload.roomCode || '').toUpperCase(),
    gameId: String(payload.gameId || ''),
    tier: normalizeRoomTier(payload.tier),
    maxRounds: Math.max(1, Math.min(6, Math.round(Number(payload.maxRounds || 3)))),
    hostUserId: String(payload.hostUserId || ''),
    allowedUsers,
    exp: Math.round(Number(payload.exp || Date.now() + TICKET_ECONOMY.AUDIT_PASS_TTL_MS)),
  };
  const sig = hmacSha256Hex(canonicalAuditPassMessage(body), String(secret).trim());
  return { ...body, sig };
}

export function verifyAuditPassLocal(pass, secret, expectedUserId, expectedRoomCode, expectedRound = 1, nowMs = Date.now()) {
  if (!pass || typeof pass !== 'object' || !secret) {
    return { ok: false, tier: 'silver', reason: 'missing_pass_or_secret' };
  }
  const exp = Number(pass.exp || 0);
  if (!Number.isFinite(exp) || exp <= nowMs || exp > nowMs + TICKET_ECONOMY.AUDIT_PASS_TTL_MS + 120_000) {
    return { ok: false, tier: 'silver', reason: 'expired' };
  }
  if (expectedRoomCode && String(pass.roomCode || '').toUpperCase() !== String(expectedRoomCode).toUpperCase()) {
    return { ok: false, tier: 'silver', reason: 'room_mismatch' };
  }
  const uidStr = String(expectedUserId || '').trim();
  const allowed = Array.isArray(pass.allowedUsers) ? pass.allowedUsers.map(String) : [];
  if (uidStr && allowed.length > 0 && !allowed.includes(uidStr)) {
    return { ok: false, tier: 'silver', reason: 'user_not_allowed' };
  }
  const maxRounds = Math.max(1, Math.min(6, Math.round(Number(pass.maxRounds || 3))));
  if (Number(expectedRound || 1) > maxRounds) {
    return { ok: false, tier: 'silver', reason: 'round_exceeds_pass' };
  }
  const expectedSig = hmacSha256Hex(canonicalAuditPassMessage(pass), String(secret).trim());
  const providedSig = String(pass.sig || '').trim().toLowerCase();
  if (!timingSafeEqualStr(providedSig, expectedSig)) {
    return { ok: false, tier: 'silver', reason: 'sig_mismatch' };
  }
  return {
    ok: true,
    tier: normalizeRoomTier(pass.tier),
    maxRounds,
    gameId: String(pass.gameId || ''),
  };
}

// ============================================================================
// v41.1 RED-TEAM HARDENING PURE HELPERS (Anti-Farm, Auto-Refund, Lobby AFK, 2x Coins Window)
// ============================================================================

/**
 * Counts only real active friends who completed at least 1 round/match/lesson
 * (blocks 0-activity farm accounts from unlocking Free Golden Tickets).
 * @param {Array<Record<string, any>>} [friendActivities]
 */
export function countActiveQualifiedFriends(friendActivities = []) {
  if (!Array.isArray(friendActivities)) return 0;
  let count = 0;
  for (const f of friendActivities) {
    if (!f || typeof f !== 'object') continue;
    const rounds = Math.max(0, Number(f.roundsPlayed || 0));
    const matches = Math.max(0, Number(f.matchesPlayed || 0));
    const solo = Math.max(0, Number(f.soloSessions || 0));
    const wld =
      Math.max(0, Number(f.wins || 0)) +
      Math.max(0, Number(f.losses || 0)) +
      Math.max(0, Number(f.draws || 0));
    const friendMatches = Math.max(0, Number(f.friendMatchesPlayed || 0));
    const lessons = Math.max(0, Number(f.lessonsCompleted || 0));
    if (rounds >= 1 || matches >= 1 || solo >= 1 || wld >= 1 || friendMatches >= 1 || lessons >= 1) {
      count += 1;
    }
  }
  return count;
}

/**
 * Lobby seat-squatting / AFK check: evicts unready non-host guests after 90s in lobby.
 * @param {Record<string, any>} [opts]
 */
export function isLobbyGuestAfk(opts = {}) {
  const {
    role = 'guest',
    participantStatus = 'joined',
    joinedAt = 0,
    unreadyAt = 0,
    configUpdatedAt = 0,
    roomCreatedAt = 0,
    nowMs = Date.now(),
  } = opts || {};
  if (role === 'host') return false;
  if (participantStatus === 'ready' || participantStatus === 'submitted') return false;
  const anchor = Math.max(
    Number(joinedAt || 0),
    Number(unreadyAt || 0),
    Number(configUpdatedAt || 0),
    Number(roomCreatedAt || 0)
  );
  if (anchor <= 0) return false;
  return nowMs - anchor > LOBBY_GUEST_AFK_MS;
}

/**
 * Checks whether a 2x Match Coins rewarded ad offer is still within its 10-minute window.
 */
export function isDoubleCoinsWindowOpen(settledAtMs, nowMs = Date.now()) {
  const ts = Number(settledAtMs || 0);
  if (!Number.isFinite(ts) || ts <= 0) return false;
  const age = nowMs - ts;
  return age >= -60_000 && age <= DOUBLE_COINS_WINDOW_MS;
}

/**
 * Pure Auto-Refund Guard decision: refunds the Host's debited Silver/Golden ticket
 * ONLY when a paid match was started and closed/failed with 0 graded rounds.
 * @param {Record<string, any>} [opts]
 */
export function evaluateAutoRefundEligibility(opts = {}) {
  const {
    ticketDebit = null,
    hasSettledMatch = false,
    participants = [],
    matchState = null,
    echoGradedRounds = 0,
  } = opts || {};
  if (!ticketDebit || !ticketDebit.debited || ticketDebit.usedPro) {
    return { eligible: false, reason: 'no_ticket_debited' };
  }
  if (hasSettledMatch) {
    return { eligible: false, reason: 'match_already_settled' };
  }
  if (Number(echoGradedRounds || 0) > 0) {
    return { eligible: false, reason: 'echo_rounds_graded' };
  }
  if (Array.isArray(participants)) {
    for (const p of participants) {
      if (!p) continue;
      if (p.status === 'submitted' || Number(p.score || 0) > 0) {
        return { eligible: false, reason: 'participant_already_scored' };
      }
    }
  }
  if (matchState && typeof matchState === 'object') {
    if (matchState.phase === 'MATCH_FINISH') {
      return { eligible: false, reason: 'match_finished' };
    }
    if (Array.isArray(matchState.history) && matchState.history.length > 0) {
      return { eligible: false, reason: 'match_history_present' };
    }
    if (matchState.scores && typeof matchState.scores === 'object') {
      const anyScore = Object.values(matchState.scores).some((v) => Number(v || 0) > 0);
      if (anyScore) {
        return { eligible: false, reason: 'match_scores_present' };
      }
    }
    if (
      Number(matchState.round || 1) > 1 ||
      matchState.askerAudit ||
      matchState.answererAudit
    ) {
      return { eligible: false, reason: 'round_already_graded' };
    }
  }
  return {
    eligible: true,
    reason: 'zero_graded_rounds',
    tier: normalizeRoomTier(ticketDebit.tier),
    silverFreeRestore: Math.max(0, Math.abs(Number(ticketDebit.silverFreeDelta || 0))),
    silverBonusRestore: Math.max(0, Math.abs(Number(ticketDebit.silverBonusDelta || 0))),
    goldenRestore: Math.max(0, Math.abs(Number(ticketDebit.goldenDelta || 0))),
  };
}
