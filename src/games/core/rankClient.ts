// Rank v1 Client with lightweight 45s in-memory SWR cache per scope (zero extra bundle bloat)
import { callServerlessEndpoint, isTelegramServerlessLive } from '../../services/tgServerless';
import { computeRankTier } from './roomClient';
import type { RankTier } from './types';

export type LeaderboardScope = 'global' | 'friends';

export interface PublicRankEntry {
  rank: number;
  isMe: boolean;
  displayName: string;
  photoUrl: string;
  avatarFrame: string;
  avatarDeco: string | null;
  profileCardTheme?: string;
  cardSlots?: {
    avatarDeco?: string;
    nameplate?: string;
    cardCrown?: string;
    backdrop?: string;
  };
  rankTier: RankTier;
  sp: number;
  wins: number;
  avgAccuracy: number;
}

export interface MyRankEntry extends Omit<PublicRankEntry, 'rank'> {
  rank: number | null;
  unranked: boolean;
  estimatedBand: number | null;
}

export interface RankDivisionDef {
  id: RankTier;
  minSp: number;
  maxSp: number | null;
}

export interface LeaderboardPayload {
  ok: boolean;
  seasonLabel: string;
  ladderTitle: string;
  scope: LeaderboardScope;
  totalRanked: number;
  activeFriendsCount?: number;
  myEntry: MyRankEntry;
  topEntries: PublicRankEntry[];
  divisions: RankDivisionDef[];
  updatedAt: number;
}

export const RANK_DIVISIONS: RankDivisionDef[] = [
  { id: 'Bronze', minSp: 0, maxSp: 299 },
  { id: 'Silver', minSp: 300, maxSp: 899 },
  { id: 'Gold', minSp: 900, maxSp: 1999 },
  { id: 'Platinum', minSp: 2000, maxSp: 3999 },
  { id: 'Diamond', minSp: 4000, maxSp: null },
];

const SWR_TTL_MS = 45 * 1000;
const memoryCache = new Map<LeaderboardScope, { data: LeaderboardPayload; cachedAt: number }>();

export function readCachedLeaderboard(scope: LeaderboardScope): LeaderboardPayload | null {
  const hit = memoryCache.get(scope);
  if (!hit) return null;
  if (Date.now() - hit.cachedAt > SWR_TTL_MS * 3) return null;
  return hit.data;
}

export function isLeaderboardCacheFresh(scope: LeaderboardScope): boolean {
  const hit = memoryCache.get(scope);
  if (!hit) return false;
  return Date.now() - hit.cachedAt <= SWR_TTL_MS;
}

export function clearLeaderboardCache(): void {
  memoryCache.clear();
}

export async function fetchLeaderboard(
  scope: LeaderboardScope,
  fallbackUser: {
    displayName: string;
    photoUrl?: string;
    avatarDeco?: string;
    profileCardTheme?: string;
    cardSlots?: PublicRankEntry['cardSlots'];
    sp?: number;
  },
  opts?: { force?: boolean }
): Promise<{ ok: boolean; data: LeaderboardPayload | null; error?: string }> {
  if (!opts?.force && isLeaderboardCacheFresh(scope)) {
    const cached = memoryCache.get(scope);
    if (cached) return { ok: true, data: cached.data };
  }

  if (!isTelegramServerlessLive()) {
    const sp = Math.max(0, Math.round(Number(fallbackUser.sp || 0)));
    const preview: LeaderboardPayload = {
      ok: true,
      seasonLabel: 'Founders Season',
      ladderTitle: 'Arena Ladder',
      scope,
      totalRanked: sp > 0 ? 1 : 0,
      activeFriendsCount: 0,
      myEntry: {
        rank: sp > 0 ? 1 : null,
        isMe: true,
        unranked: sp <= 0,
        displayName: fallbackUser.displayName || 'Scholar',
        photoUrl: fallbackUser.photoUrl || '',
        avatarFrame: 'clean_ring',
        avatarDeco: fallbackUser.avatarDeco || null,
        profileCardTheme: fallbackUser.profileCardTheme || 'frost_glass',
        cardSlots: fallbackUser.cardSlots,
        rankTier: computeRankTier(sp),
        sp,
        wins: 0,
        avgAccuracy: 0,
        estimatedBand: null,
      },
      topEntries:
        sp > 0
          ? [
              {
                rank: 1,
                isMe: true,
                displayName: fallbackUser.displayName || 'Scholar',
                photoUrl: fallbackUser.photoUrl || '',
                avatarFrame: 'clean_ring',
                avatarDeco: fallbackUser.avatarDeco || null,
                profileCardTheme: fallbackUser.profileCardTheme || 'frost_glass',
                cardSlots: fallbackUser.cardSlots,
                rankTier: computeRankTier(sp),
                sp,
                wins: 0,
                avgAccuracy: 0,
              },
            ]
          : [],
      divisions: RANK_DIVISIONS,
      updatedAt: Date.now(),
    };
    memoryCache.set(scope, { data: preview, cachedAt: Date.now() });
    return { ok: true, data: preview };
  }

  const res = await callServerlessEndpoint<LeaderboardPayload>('getLeaderboard', { scope });
  if (res.source === 'tgcloud' && res.ok && res.data?.ok) {
    memoryCache.set(scope, { data: res.data, cachedAt: Date.now() });
    return { ok: true, data: res.data };
  }

  return {
    ok: false,
    data: readCachedLeaderboard(scope),
    error: res.error || 'Could not load standings right now.',
  };
}
