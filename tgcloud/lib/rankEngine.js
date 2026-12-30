// Rank v1 Leaderboard Engine (Zero-Migration, Founders Season / Arena Ladder)
// - Reads existing game_profiles, users, and user_friends (no schema.js migration)
// - Filters active accounts only: arcadeXp > 0 && (matchesPlayed > 0 || soloSessions > 0)
// - Stable deterministic tie-breaker: sp DESC -> wins DESC -> avgAccuracy DESC -> userId ASC
// - Strict privacy projection: ZERO tokens, telegramId, username, email, hlrMemoryJson,
//   estimatedBand, skillTheta, or stranger userId in topEntries
// - Reconciles fresh myEntry (rank:me:{uid}, TTL 25s, invalidated on settlement) with cached Top 50 (TTL 90s)
import { cache, db } from 'sdk';
import { eq, gt, or } from 'sdk/db';
import { requireAuthUser } from './profileSync.js';
import { computeRankTier } from './gameUtils.js';
import { CARD_THEME_MAP, buildThemeAssetUrls, normalizeCardSlots } from './cardThemes.js';
import { gameProfiles, userFriends, users } from '../schema.js';

export const RANK_SEASON_LABEL = 'Founders Season';
export const RANK_LADDER_TITLE = 'Arena Ladder';
export const LEADERBOARD_LIMIT = 50;
export const GLOBAL_CACHE_KEY = 'rank:leaderboard:global:v2';
export const GLOBAL_CACHE_TTL_SEC = 90;
export const ME_CACHE_PREFIX = 'rank:me:';
export const ME_CACHE_TTL_SEC = 25;

export const RANK_TIERS = [
  { id: 'Bronze', minSp: 0, maxSp: 299 },
  { id: 'Silver', minSp: 300, maxSp: 899 },
  { id: 'Gold', minSp: 900, maxSp: 1999 },
  { id: 'Platinum', minSp: 2000, maxSp: 3999 },
  { id: 'Diamond', minSp: 4000, maxSp: null },
];

export function isEligibleRankedProfile(row) {
  if (!row || typeof row !== 'object') return false;
  const sp = Number(row.arcadeXp || 0);
  const matches = Number(row.matchesPlayed || 0);
  const solo = Number(row.soloSessions || 0);
  return sp > 0 && (matches > 0 || solo > 0);
}

export function compareRankedProfiles(a, b) {
  const spDiff = Number(b.arcadeXp || 0) - Number(a.arcadeXp || 0);
  if (spDiff !== 0) return spDiff;
  const winDiff = Number(b.wins || 0) - Number(a.wins || 0);
  if (winDiff !== 0) return winDiff;
  const accDiff = Math.round(Number(b.avgAccuracy || 0)) - Math.round(Number(a.avgAccuracy || 0));
  if (accDiff !== 0) return accDiff;
  return Number(a.userId || 0) - Number(b.userId || 0);
}

function formatPublicDisplayName(userRow) {
  const first = String(userRow?.firstName || '').trim().replace(/\s+/g, ' ');
  const last = String(userRow?.lastName || '').trim();
  if (!first) return 'Scholar';
  const shortLast = last ? ` ${last[0].toUpperCase()}.` : '';
  return `${first.slice(0, 22)}${shortLast}`;
}

function resolveAvatarDecoUrl(profileRow) {
  if (!profileRow) return null;
  const themeId = String(profileRow.profileCardTheme || 'frost_glass');
  const slots = normalizeCardSlots(profileRow.cardSlotsJson, themeId);
  const decoId = slots?.avatarDeco;
  if (!decoId || decoId === 'none' || !CARD_THEME_MAP.has(decoId)) return null;
  const theme = CARD_THEME_MAP.get(decoId);
  if (!theme?.hasArtBundle) return null;
  return buildThemeAssetUrls(decoId).avatarDeco;
}

export function projectPublicRankEntry(profileRow, userRow, rank, isMe) {
  const sp = Math.max(0, Math.round(Number(profileRow?.arcadeXp || 0)));
  const profileCardTheme = String(profileRow?.profileCardTheme || 'frost_glass');
  const cardSlots = normalizeCardSlots(profileRow?.cardSlotsJson, profileCardTheme);
  return {
    rank,
    isMe: Boolean(isMe),
    displayName: formatPublicDisplayName(userRow),
    photoUrl: String(userRow?.photoUrl || ''),
    avatarFrame: String(profileRow?.avatarFrame || 'clean_ring'),
    avatarDeco: resolveAvatarDecoUrl(profileRow),
    profileCardTheme,
    cardSlots,
    rankTier: computeRankTier(sp),
    sp,
    wins: Math.max(0, Math.round(Number(profileRow?.wins || 0))),
    avgAccuracy: Math.max(0, Math.min(100, Math.round(Number(profileRow?.avgAccuracy || 0)))),
  };
}

export function buildMyRankEntry(profileRow, userRow, rank) {
  const base = projectPublicRankEntry(profileRow, userRow, rank, true);
  const rawBand = Number(profileRow?.estimatedBand);
  const hasPlayed = Number(profileRow?.matchesPlayed || 0) > 0 || Number(profileRow?.soloSessions || 0) > 0;
  return {
    ...base,
    rank: Number.isFinite(rank) && rank > 0 ? rank : null,
    unranked: !isEligibleRankedProfile(profileRow),
    estimatedBand: hasPlayed && Number.isFinite(rawBand) && rawBand > 0 ? Number(rawBand.toFixed(1)) : null,
  };
}

export async function invalidateRankCacheForUser(userId, cacheClient = cache) {
  const uid = Number(userId || 0);
  if (!uid || !cacheClient?.delete) return;
  await cacheClient.delete(`${ME_CACHE_PREFIX}${uid}`).catch(() => {});
}

function stripInternalKey(row) {
  const {
    rank,
    isMe,
    displayName,
    photoUrl,
    avatarFrame,
    avatarDeco,
    profileCardTheme,
    cardSlots,
    rankTier,
    sp,
    wins,
    avgAccuracy,
  } = row;
  return {
    rank,
    isMe: Boolean(isMe),
    displayName,
    photoUrl,
    avatarFrame,
    avatarDeco,
    profileCardTheme,
    cardSlots,
    rankTier,
    sp,
    wins,
    avgAccuracy,
  };
}

async function computeFreshMyEntry(dbClient, sortedAll, userMap, uid) {
  const uidNum = Number(uid);
  const idx = sortedAll.findIndex((p) => Number(p.userId) === uidNum);
  const liveProfile =
    idx >= 0
      ? sortedAll[idx]
      : await dbClient.select().from(gameProfiles).where(eq(gameProfiles.userId, uidNum)).get().catch(() => null);
  const liveUser =
    userMap.get(uidNum) ||
    (await dbClient.select().from(users).where(eq(users.telegramId, uidNum)).get().catch(() => null));
  const rank = idx >= 0 ? idx + 1 : null;
  return {
    uidNum,
    entry: buildMyRankEntry(liveProfile, liveUser, rank),
  };
}

export async function buildLeaderboardResponse({
  dbClient = db,
  cacheClient = cache,
  userId,
  scope = 'global',
  limit = LEADERBOARD_LIMIT,
  nowMs = Date.now(),
}) {
  const uid = Number(userId || 0);
  const uidStr = String(uid);
  const normalizedScope = scope === 'friends' ? 'friends' : 'global';
  const safeLimit = Math.max(1, Math.min(LEADERBOARD_LIMIT, Math.round(Number(limit || LEADERBOARD_LIMIT))));

  // Load confirmed mutual friends (user_friends has no status column; userId < friendId)
  let friendIds = new Set();
  if (normalizedScope === 'friends') {
    const fRows = await dbClient
      .select()
      .from(userFriends)
      .where(or(eq(userFriends.userId, uid), eq(userFriends.friendId, uid)))
      .all()
      .catch(() => []);
    for (const fr of fRows || []) {
      const other = Number(fr.userId) === uid ? Number(fr.friendId) : Number(fr.userId);
      if (other > 0 && other !== uid) friendIds.add(other);
    }
  }

  // Try cached Global Top 50 + cached rank:me:{uid}
  const meCacheKey = `${ME_CACHE_PREFIX}${uid}`;
  if (normalizedScope === 'global') {
    const [cachedGlobal, cachedMe] = await Promise.all([
      cacheClient?.get ? cacheClient.get(GLOBAL_CACHE_KEY).catch(() => null) : null,
      cacheClient?.get ? cacheClient.get(meCacheKey).catch(() => null) : null,
    ]);
    if (
      cachedGlobal &&
      Array.isArray(cachedGlobal.rows) &&
      cachedMe &&
      typeof cachedMe === 'object' &&
      cachedMe.isMe === true
    ) {
      const topEntries = cachedGlobal.rows.slice(0, safeLimit).map((r) => {
        const isMe = String(r._uidKey || '') === uidStr;
        if (isMe) {
          return stripInternalKey({
            ...r,
            rank: cachedMe.rank ?? r.rank,
            isMe: true,
            sp: cachedMe.sp,
            wins: cachedMe.wins,
            avgAccuracy: cachedMe.avgAccuracy,
            rankTier: cachedMe.rankTier,
          });
        }
        return stripInternalKey({ ...r, isMe: false });
      });
      return {
        ok: true,
        seasonLabel: RANK_SEASON_LABEL,
        ladderTitle: RANK_LADDER_TITLE,
        scope: 'global',
        totalRanked: Number(cachedGlobal.totalRanked || topEntries.length),
        myEntry: cachedMe,
        topEntries,
        divisions: RANK_TIERS,
        updatedAt: Number(cachedGlobal.updatedAt || nowMs),
      };
    }
  }

  // Fetch active profiles (arcadeXp > 0) and matching users
  const rawProfiles = await dbClient
    .select()
    .from(gameProfiles)
    .where(gt(gameProfiles.arcadeXp, 0))
    .all()
    .catch(() => []);
  const eligible = (rawProfiles || []).filter(isEligibleRankedProfile).sort(compareRankedProfiles);

  const rawUsers = await dbClient.select().from(users).all().catch(() => []);
  const userMap = new Map();
  for (const u of rawUsers || []) {
    userMap.set(Number(u.telegramId), u);
  }

  if (normalizedScope === 'friends') {
    const friendsOnlyEligible = eligible.filter((p) => {
      const id = Number(p.userId);
      return id === uid || friendIds.has(id);
    });
    const topEntries = friendsOnlyEligible.slice(0, safeLimit).map((p, idx) =>
      projectPublicRankEntry(p, userMap.get(Number(p.userId)), idx + 1, Number(p.userId) === uid)
    );
    const { entry: myEntry } = await computeFreshMyEntry(dbClient, friendsOnlyEligible, userMap, uid);
    const activeFriendsCount = friendsOnlyEligible.filter((p) => Number(p.userId) !== uid).length;
    return {
      ok: true,
      seasonLabel: RANK_SEASON_LABEL,
      ladderTitle: RANK_LADDER_TITLE,
      scope: 'friends',
      totalRanked: friendsOnlyEligible.length,
      activeFriendsCount,
      myEntry,
      topEntries,
      divisions: RANK_TIERS,
      updatedAt: nowMs,
    };
  }

  // Global Top 50 internal cached format keeps _uidKey ONLY inside server cache (stripped before returning!)
  const internalTopRows = eligible.slice(0, LEADERBOARD_LIMIT).map((p, idx) => ({
    ...projectPublicRankEntry(p, userMap.get(Number(p.userId)), idx + 1, false),
    _uidKey: String(p.userId),
  }));
  const { entry: myEntry } = await computeFreshMyEntry(dbClient, eligible, userMap, uid);

  await Promise.all([
    cacheClient?.set
      ? cacheClient
          .set(
            GLOBAL_CACHE_KEY,
            { rows: internalTopRows, totalRanked: eligible.length, updatedAt: nowMs },
            { ttl: GLOBAL_CACHE_TTL_SEC }
          )
          .catch(() => {})
      : null,
    cacheClient?.set
      ? cacheClient.set(meCacheKey, myEntry, { ttl: ME_CACHE_TTL_SEC }).catch(() => {})
      : null,
  ]);

  // Reconcile myEntry live values into topEntries if caller is inside Top 50
  const topEntries = internalTopRows.slice(0, safeLimit).map((r) => {
    const isMe = String(r._uidKey || '') === uidStr;
    if (isMe) {
      return stripInternalKey({
        ...r,
        rank: myEntry.rank ?? r.rank,
        isMe: true,
        sp: myEntry.sp,
        wins: myEntry.wins,
        avgAccuracy: myEntry.avgAccuracy,
        rankTier: myEntry.rankTier,
      });
    }
    return stripInternalKey({ ...r, isMe: false });
  });

  return {
    ok: true,
    seasonLabel: RANK_SEASON_LABEL,
    ladderTitle: RANK_LADDER_TITLE,
    scope: 'global',
    totalRanked: eligible.length,
    myEntry,
    topEntries,
    divisions: RANK_TIERS,
    updatedAt: nowMs,
  };
}

export async function handleGetLeaderboard(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const scope = payload?.scope === 'friends' ? 'friends' : 'global';
  return buildLeaderboardResponse({
    dbClient: db,
    cacheClient: cache,
    userId: auth.telegramId,
    scope,
    limit: LEADERBOARD_LIMIT,
    nowMs: Date.now(),
  });
}
