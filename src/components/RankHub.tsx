// Rank v1.4 — Big Bare Mascot Cups, Smooth Zero-Jank Tabs, Light Home-Style Skin Bars & Top 10 -> 15
// - Zero Framer Motion (pure lightweight CSS opacity transition -> silky 60fps switching)
// - Zero header clutter (Arena Ladder / Founders Season text removed so the 3 cups own the top)
// - STRICT light Home-tab .tactile-25d button theme (ZERO dark mode, ZERO black/deep overlays)
// - Each player's equipped banner/skin displays softly on the right side like Rooms/Friends bars
// - Plain special rank numbers (NO circle, NO pill, NO hashtag prefix)
// - Shows first 10 entries with a clean "Show more" button expanding up to Top 15
// - Strictly SP-based (ZERO XP, ZERO Master, ZERO backdrop-blur, ZERO emojis, ZERO dev/AI copy)
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Gamepad2,
  Lock,
  RefreshCw,
  Trophy,
  Users,
} from 'lucide-react';
import {
  RANK_DIVISIONS,
  fetchLeaderboard,
  readCachedLeaderboard,
  type LeaderboardPayload,
  type LeaderboardScope,
  type PublicRankEntry,
} from '../games/core/rankClient';
import {
  resolveEffectiveBundleAssets,
  resolvePaletteThemeId,
  type CardSlotsConfig,
} from '../games/core/cardThemes';
import { computeRankProgress, computeRankTier } from '../games/core/roomClient';
import { PlayerAvatar } from '../games/ui/PlayerAvatar';
import { TrophyTriangleCarousel } from './rank/TrophyTriangleCarousel';
import type { RankTrophyKind } from './rank/RankTrophyIcon';
import type { RankTier } from '../games/core/types';

export interface RankHubProps {
  currentUser?: {
    telegramId: string;
    displayName: string;
    photoUrl?: string;
    avatarDeco?: string;
    profileCardTheme?: string;
    cardSlots?: Partial<CardSlotsConfig>;
    sp?: number;
  };
  onOpenGames?: () => void;
}

const INITIAL_VISIBLE = 10;
const MAX_VISIBLE = 15;

interface LightBarStyle {
  surface: string;
  border: string;
  lip: string;
  spText: string;
}

// Strict light Home-tab palette mapping for EVERY card theme (no dark/black/deep cards allowed)
const LIGHT_SKIN_STYLES: Record<string, LightBarStyle> = {
  royal_gold_crest: {
    surface: '#FFFDF5',
    border: '#FCD34D',
    lip: '#F59E0B',
    spText: '#B45309',
  },
  neon_dragon_blaze: {
    surface: '#FDFAFF',
    border: '#E9D5FF',
    lip: '#C084FC',
    spText: '#7C3AED',
  },
  royal_obsidian: {
    surface: '#F8FAFC',
    border: '#CBD5E1',
    lip: '#94A3B8',
    spText: '#475569',
  },
  crimson_volt: {
    surface: '#FFF8F9',
    border: '#FECDD3',
    lip: '#FB7185',
    spText: '#BE123C',
  },
  sky_aurora: {
    surface: '#F4FAFF',
    border: '#BAE6FD',
    lip: '#38BDF8',
    spText: '#0284C7',
  },
  emerald_pulse: {
    surface: '#F2FDF8',
    border: '#A7F3D0',
    lip: '#34D399',
    spText: '#047857',
  },
  frost_glass: {
    surface: '#FFFFFF',
    border: '#E2E8F0',
    lip: '#CBD5E1',
    spText: '#0284C7',
  },
};

interface DivisionMeta {
  level: number;
  emblemSrc: string;
  goldTicketSrc: string;
  silverTicketSrc: string;
  goldTickets: number;
  silverTickets: number;
  coins: number;
  coinsShort: string;
  tagline: string;
  detail: string;
}

const COIN_ICON_SRC = './icons/a7_coin_3d.webp?v=418';

// Exact progression: modest Gold tickets in Bronze/Silver/Gold, jump to 35 at Platinum, 50 at Diamond
const DIVISION_META: Record<RankTier, DivisionMeta> = {
  Bronze: {
    level: 1,
    emblemSrc: './icons/rank/div_bronze.webp',
    goldTicketSrc: './icons/tickets/ticket_gold_1.webp',
    silverTicketSrc: './icons/tickets/ticket_silver_5.webp',
    goldTickets: 1,
    silverTickets: 8,
    coins: 2000,
    coinsShort: '2K',
    tagline: 'Starting division.',
    detail: 'Begin your Arena climb by completing ranked VoxDuel or EchoArena matches to earn steady starter rewards.',
  },
  Silver: {
    level: 2,
    emblemSrc: './icons/rank/div_silver.webp',
    goldTicketSrc: './icons/tickets/ticket_gold_5.webp',
    silverTicketSrc: './icons/tickets/ticket_silver_15.webp',
    goldTickets: 3,
    silverTickets: 18,
    coins: 6000,
    coinsShort: '6K',
    tagline: 'Steady live matches.',
    detail: 'Stay consistent across weekly matches to unlock a larger Silver Ticket pack and triple your coin payout.',
  },
  Gold: {
    level: 3,
    emblemSrc: './icons/rank/div_gold.webp',
    goldTicketSrc: './icons/tickets/ticket_gold_5.webp',
    silverTicketSrc: './icons/tickets/ticket_silver_35.webp',
    goldTickets: 8,
    silverTickets: 35,
    coins: 18000,
    coinsShort: '18K',
    tagline: 'Strong speaking & Q&A.',
    detail: 'Sharp answers and balanced speaking pace unlock a richer coin bank and a generous stack of Silver Tickets.',
  },
  Platinum: {
    level: 4,
    emblemSrc: './icons/rank/div_platinum.webp',
    goldTicketSrc: './icons/tickets/ticket_gold_35.webp',
    silverTicketSrc: './icons/tickets/ticket_silver_35.webp',
    goldTickets: 35,
    silverTickets: 60,
    coins: 45000,
    coinsShort: '45K',
    tagline: 'Consistent Arena play.',
    detail: 'The major Gold Ticket tier begins here with 35 Gold Tickets alongside 60 Silver Tickets and 45,000 Coins.',
  },
  Diamond: {
    level: 5,
    emblemSrc: './icons/rank/div_diamond.webp',
    goldTicketSrc: './icons/tickets/ticket_gold_35.webp',
    silverTicketSrc: './icons/tickets/ticket_silver_35.webp',
    goldTickets: 50,
    silverTickets: 100,
    coins: 100000,
    coinsShort: '100K',
    tagline: 'Top Founders standing.',
    detail: 'The highest Arena division. Unlock the grand bundle of 50 Gold Tickets, 100 Silver Tickets, and 100,000 Coins.',
  },
};

function formatDivisionRange(minSp: number, maxSp: number | null): string {
  if (maxSp === null) return `${minSp.toLocaleString()}+ SP`;
  return `${minSp.toLocaleString()}–${maxSp.toLocaleString()} SP`;
}

function getRankNumberStyle(rank: number): { color: string; sizeClass: string } {
  if (rank === 1) return { color: '#D97706', sizeClass: 'text-[19px]' };
  if (rank === 2) return { color: '#64748B', sizeClass: 'text-[17.5px]' };
  if (rank === 3) return { color: '#C2672C', sizeClass: 'text-[17.5px]' };
  return { color: '#94A3B8', sizeClass: 'text-[15px]' };
}

const SimpleTimelineBar = React.memo(function SimpleTimelineBar({ pct }: { pct: number }) {
  const clamped = Math.max(4, Math.min(100, Math.round(pct)));
  return (
    <div className="h-[6px] w-full rounded-full bg-[#E9EEF5] overflow-hidden">
      <div
        className="h-full rounded-full bg-[#60A5FA]"
        style={{
          width: `${clamped}%`,
          transition: 'width 260ms ease-out',
        }}
      />
    </div>
  );
});

const PlayerSkinBannerBar = React.memo(function PlayerSkinBannerBar({
  entry,
  currentUserId,
}: {
  entry: PublicRankEntry;
  currentUserId: string;
}) {
  const effThemeId = resolvePaletteThemeId(entry.profileCardTheme, entry.cardSlots);
  const assets = resolveEffectiveBundleAssets(entry.profileCardTheme, entry.cardSlots);
  const bannerUrl = assets?.nameplate || assets?.cardBackdrop;
  const hasBanner = Boolean(bannerUrl);
  const isDefaultLight = effThemeId === 'frost_glass' && !hasBanner;
  const themeStyle = LIGHT_SKIN_STYLES[effThemeId] || LIGHT_SKIN_STYLES.frost_glass;

  const surface = entry.isMe && isDefaultLight ? '#F0F9FF' : themeStyle.surface;
  const borderColor = entry.isMe ? '#7DD3FC' : themeStyle.border;
  const lipColor = entry.isMe ? '#38BDF8' : themeStyle.lip;
  const rankNum = getRankNumberStyle(entry.rank);

  return (
    <div
      className="tactile-25d relative overflow-hidden rounded-2xl px-3 py-2.5 flex items-center justify-between gap-2.5"
      style={{
        backgroundColor: surface,
        borderColor,
        ['--lip-color' as string]: lipColor,
      }}
    >
      {/* Equipped Skin Banner Artwork — softly masked on right side so the bar stays bright & light */}
      {hasBanner && bannerUrl && (
        <img
          src={bannerUrl}
          alt=""
          loading="lazy"
          decoding="async"
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none"
          style={{
            opacity: 0.72,
            maskImage:
              'linear-gradient(90deg, transparent 22%, rgba(0,0,0,0.48) 54%, rgba(0,0,0,0.86) 100%)',
            WebkitMaskImage:
              'linear-gradient(90deg, transparent 22%, rgba(0,0,0,0.48) 54%, rgba(0,0,0,0.86) 100%)',
          }}
        />
      )}

      {/* Left: Plain special number + Avatar (with deco) + Name & Division */}
      <div className="relative z-10 flex items-center gap-2.5 min-w-0 flex-1">
        <span
          aria-label={`Rank ${entry.rank}`}
          className={`w-7 text-center font-black num-tabular leading-none tracking-tight shrink-0 ${rankNum.sizeClass}`}
          style={{ color: rankNum.color }}
        >
          {entry.rank > 0 ? entry.rank : '—'}
        </span>

        <div className="shrink-0 overflow-visible">
          <PlayerAvatar
            userId={entry.isMe ? currentUserId : `row-${entry.rank}`}
            displayName={entry.displayName}
            avatarUrl={entry.photoUrl || undefined}
            decorationUrl={assets?.avatarDeco || entry.avatarDeco || undefined}
            isOnline={false}
            size="sm"
            showPresenceDot={false}
          />
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-extrabold truncate leading-tight text-[#3C3C3C]">
            {entry.isMe ? 'You' : entry.displayName}
          </p>
          <p className="text-[10.5px] font-semibold truncate num-tabular leading-tight mt-0.5 text-[#777777]">
            {entry.rankTier} · {entry.wins}W
          </p>
        </div>
      </div>

      {/* Right: Crisp SP readout (light pill backing only when skin banner art sits behind it) */}
      <div
        className={`relative z-10 text-right shrink-0 num-tabular ${
          hasBanner ? 'bg-white/90 border border-white rounded-xl px-2 py-1' : ''
        }`}
      >
        <p className="text-[14px] font-black leading-none" style={{ color: themeStyle.spText }}>
          {entry.sp.toLocaleString()}
        </p>
        <p className="text-[9px] font-bold tracking-wider uppercase leading-none mt-0.5 text-[#64748B]">
          SP
        </p>
      </div>
    </div>
  );
});

export function RankHub({ currentUser, onOpenGames }: RankHubProps) {
  const [activeTab, setActiveTab] = useState<RankTrophyKind>('global');
  const [scopeData, setScopeData] = useState<Partial<Record<LeaderboardScope, LeaderboardPayload>>>(() => {
    const initial = readCachedLeaderboard('global');
    const friendsInitial = readCachedLeaderboard('friends');
    const seed: Partial<Record<LeaderboardScope, LeaderboardPayload>> = {};
    if (initial) seed.global = initial;
    if (friendsInitial) seed.friends = friendsInitial;
    return seed;
  });
  const [loadingScope, setLoadingScope] = useState<Partial<Record<LeaderboardScope, boolean>>>(() => ({
    global: !readCachedLeaderboard('global'),
    friends: !readCachedLeaderboard('friends'),
  }));
  const [errorScope, setErrorScope] = useState<Partial<Record<LeaderboardScope, string | null>>>({});
  const [visibleCounts, setVisibleCounts] = useState<Record<LeaderboardScope, number>>({
    global: INITIAL_VISIBLE,
    friends: INITIAL_VISIBLE,
  });
  const [expandedDiv, setExpandedDiv] = useState<RankTier | null>(null);

  const fallbackUser = useMemo(
    () => ({
      displayName: currentUser?.displayName || 'Scholar',
      photoUrl: currentUser?.photoUrl,
      avatarDeco: currentUser?.avatarDeco,
      profileCardTheme: currentUser?.profileCardTheme,
      cardSlots: currentUser?.cardSlots,
      sp: Number(currentUser?.sp || 0),
    }),
    [
      currentUser?.displayName,
      currentUser?.photoUrl,
      currentUser?.avatarDeco,
      currentUser?.profileCardTheme,
      currentUser?.cardSlots,
      currentUser?.sp,
    ]
  );

  const loadScope = useCallback(
    async (targetScope: LeaderboardScope, force = false) => {
      const cached = readCachedLeaderboard(targetScope);
      if (cached) {
        setScopeData((prev) => ({ ...prev, [targetScope]: cached }));
        setLoadingScope((prev) => ({ ...prev, [targetScope]: false }));
      } else {
        setLoadingScope((prev) => ({ ...prev, [targetScope]: true }));
      }
      setErrorScope((prev) => ({ ...prev, [targetScope]: null }));

      const res = await fetchLeaderboard(targetScope, fallbackUser, { force });
      if (res.data) {
        setScopeData((prev) => ({ ...prev, [targetScope]: res.data! }));
      }
      if (!res.ok) {
        setErrorScope((prev) => ({
          ...prev,
          [targetScope]: res.error || 'Could not load standings right now.',
        }));
      }
      setLoadingScope((prev) => ({ ...prev, [targetScope]: false }));
    },
    [fallbackUser]
  );

  useEffect(() => {
    if (activeTab === 'divisions') return;
    loadScope(activeTab, false);
  }, [activeTab, loadScope]);

  const handleTabChange = useCallback((next: RankTrophyKind) => {
    if (next !== 'divisions') {
      const cached = readCachedLeaderboard(next);
      if (cached) {
        setScopeData((prev) => (prev[next] === cached ? prev : { ...prev, [next]: cached }));
        setLoadingScope((prev) => (prev[next] ? { ...prev, [next]: false } : prev));
      }
    }
    setActiveTab(next);
  }, []);

  const currentScope: LeaderboardScope = activeTab === 'friends' ? 'friends' : 'global';
  const activeData = scopeData[currentScope] || null;

  const mySp = activeData?.myEntry?.sp ?? Math.max(0, Math.round(Number(currentUser?.sp || 0)));
  const myTier: RankTier = activeData?.myEntry?.rankTier || computeRankTier(mySp);
  const progress = computeRankProgress(mySp);
  const myRank = activeData?.myEntry?.rank ?? null;
  const isUnranked = activeData ? activeData.myEntry.unranked : mySp <= 0;
  const myBand = activeData?.myEntry?.estimatedBand ?? null;

  const orderedDivisions = useMemo(() => {
    const list = activeData?.divisions || RANK_DIVISIONS;
    return [...list].sort((a, b) => a.minSp - b.minSp);
  }, [activeData?.divisions]);

  const myTierMinSp = useMemo(() => {
    const list = activeData?.divisions || RANK_DIVISIONS;
    return list.find((d) => d.id === myTier)?.minSp ?? 0;
  }, [activeData?.divisions, myTier]);

  const renderSimpleTimeline = () => (
    <div className="px-1 space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-[11.5px] num-tabular">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-extrabold text-[#3C3C3C]">{myTier}</span>
          {!isUnranked && myRank && (
            <span className="text-[#94A3B8] font-bold">· {myRank}</span>
          )}
          {myBand !== null && (
            <span className="text-[#777777] font-semibold">· Band {myBand.toFixed(1)}</span>
          )}
        </div>
        <span className="font-bold text-[#777777] shrink-0">
          {progress.nextTier
            ? `${mySp.toLocaleString()} / ${progress.ceilXp.toLocaleString()} SP`
            : `${mySp.toLocaleString()} SP`}
        </span>
      </div>
      <SimpleTimelineBar pct={progress.pct} />
    </div>
  );

  const renderStandingsPanel = (scope: LeaderboardScope) => {
    const data = scopeData[scope] || null;
    const loading = Boolean(loadingScope[scope]);
    const error = errorScope[scope] || null;
    const entries = data?.topEntries || [];
    const visibleCount = Math.min(visibleCounts[scope] || INITIAL_VISIBLE, MAX_VISIBLE);
    const visibleEntries = entries.slice(0, visibleCount);
    const canShowMore = entries.length > visibleCount && visibleCount < MAX_VISIBLE;
    const myEntryInVisible = visibleEntries.some((e) => e.isMe);
    const showPinnedMyRow = Boolean(!isUnranked && myRank && !myEntryInVisible && data?.myEntry);

    return (
      <div className="space-y-3">
        {renderSimpleTimeline()}

        {error && (
          <div className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] px-3.5 py-2 flex items-center justify-between gap-2 text-[12px] font-semibold text-[#92400E]">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => loadScope(scope, true)}
              className="px-2.5 py-1 rounded-full bg-white border border-[#FDE68A] text-[11px] font-bold shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        <div className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-extrabold uppercase tracking-[0.06em] text-[#94A3B8]">
              {scope === 'friends' ? 'Friends' : `Global Top ${visibleCount}`}
            </span>
            <div className="flex items-center gap-2">
              {data && (
                <span className="text-[10.5px] font-semibold text-[#94A3B8] num-tabular">
                  {data.totalRanked} active
                </span>
              )}
              <button
                type="button"
                onClick={() => loadScope(scope, true)}
                aria-label="Refresh standings"
                className="w-7 h-7 rounded-full bg-white border border-[#E2E8F0] flex items-center justify-center text-[#64748B] active:scale-95 shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} strokeWidth={2.2} />
              </button>
            </div>
          </div>

          {loading && entries.length === 0 ? (
            <div className="space-y-2.5">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="tactile-25d h-[60px] rounded-2xl bg-white border-[#E2E8F0]" />
              ))}
            </div>
          ) : scope === 'friends' && (data?.activeFriendsCount ?? 0) === 0 ? (
            <div className="tactile-25d rounded-3xl bg-white px-5 py-7 text-center space-y-3">
              <div className="mx-auto w-11 h-11 rounded-2xl bg-[#F3E8FF] flex items-center justify-center text-[#7C3AED]">
                <Users className="w-5 h-5" strokeWidth={2} />
              </div>
              <div className="space-y-1 max-w-xs mx-auto">
                <p className="text-[14px] font-extrabold text-[#3C3C3C]">No active friends yet</p>
                <p className="text-[12px] font-medium text-[#777777]">
                  Play a match with a friend to appear here.
                </p>
              </div>
              {onOpenGames && (
                <button
                  type="button"
                  onClick={onOpenGames}
                  className="tactile-25d tactile-25d-interactive h-10 px-5 rounded-2xl text-white text-[12.5px] font-black inline-flex items-center gap-1.5"
                  style={{
                    backgroundColor: '#1CB0F6',
                    borderColor: '#1899D6',
                    ['--lip-color' as string]: '#1899D6',
                  }}
                >
                  <Gamepad2 className="w-4 h-4" strokeWidth={2.2} />
                  <span>Go to Arena</span>
                </button>
              )}
            </div>
          ) : entries.length === 0 ? (
            <div className="tactile-25d rounded-3xl bg-white px-5 py-7 text-center space-y-3">
              <div className="mx-auto w-11 h-11 rounded-2xl bg-[#FEF3C7] flex items-center justify-center text-[#B45309]">
                <Trophy className="w-5 h-5" strokeWidth={2} />
              </div>
              <div className="space-y-1 max-w-xs mx-auto">
                <p className="text-[14px] font-extrabold text-[#3C3C3C]">Standings are open</p>
                <p className="text-[12px] font-medium text-[#777777]">
                  Play VoxDuel or EchoArena to enter the ladder.
                </p>
              </div>
              {onOpenGames && (
                <button
                  type="button"
                  onClick={onOpenGames}
                  className="tactile-25d tactile-25d-interactive h-10 px-5 rounded-2xl text-white text-[12.5px] font-black inline-flex items-center gap-1.5"
                  style={{
                    backgroundColor: '#1CB0F6',
                    borderColor: '#1899D6',
                    ['--lip-color' as string]: '#1899D6',
                  }}
                >
                  <Gamepad2 className="w-4 h-4" strokeWidth={2.2} />
                  <span>Go to Arena</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {visibleEntries.map((entry) => (
                <PlayerSkinBannerBar
                  key={`bar-${scope}-${entry.rank}`}
                  entry={entry}
                  currentUserId={currentUser?.telegramId || 'me'}
                />
              ))}

              {canShowMore && (
                <button
                  type="button"
                  onClick={() =>
                    setVisibleCounts((prev) => ({ ...prev, [scope]: MAX_VISIBLE }))
                  }
                  className="tactile-25d tactile-25d-interactive w-full h-10 rounded-2xl bg-white text-[12.5px] font-extrabold text-[#1CB0F6] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  style={{
                    borderColor: '#BAE6FD',
                    ['--lip-color' as string]: '#7DD3FC',
                  }}
                >
                  <span>Show more (Top {Math.min(entries.length, MAX_VISIBLE)})</span>
                  <ChevronDown className="w-4 h-4" strokeWidth={2.5} />
                </button>
              )}

              {showPinnedMyRow && data?.myEntry && (
                <div className="pt-1.5 space-y-1.5">
                  <p className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[#94A3B8] px-1">
                    Your standing
                  </p>
                  <PlayerSkinBannerBar
                    entry={{ ...data.myEntry, rank: data.myEntry.rank || 0 }}
                    currentUserId={currentUser?.telegramId || 'me'}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderDivisionsPanel = () => (
    <div className="space-y-3">
      {renderSimpleTimeline()}

      <div className="flex flex-col">
        {orderedDivisions.map((div, idx) => {
          const meta = DIVISION_META[div.id];
          const isCurrent = div.id === myTier;
          const isCleared = mySp >= div.minSp && div.minSp < myTierMinSp;
          const isLocked = !isCurrent && !isCleared;
          const isExpanded = expandedDiv === div.id;
          const isFirst = idx === 0;
          const isLast = idx === orderedDivisions.length - 1;
          const spRemaining = Math.max(0, div.minSp - mySp);

          // In-division live progress line (for current bar) or overall completion
          const nextCeiling = div.maxSp !== null ? div.maxSp + 1 : null;
          const spToComplete = nextCeiling !== null ? Math.max(0, nextCeiling - mySp) : spRemaining;
          const spanPct = isCleared
            ? 100
            : isCurrent
            ? nextCeiling !== null
              ? Math.max(4, Math.min(99, Math.round(((mySp - div.minSp) / Math.max(1, nextCeiling - div.minSp)) * 100)))
              : 100
            : 0;
          const pctToUnlock = !isLocked
            ? 100
            : div.minSp > 0
            ? Math.max(2, Math.min(99, Math.round((mySp / div.minSp) * 100)))
            : 100;

          return (
            <div key={div.id} className="flex items-stretch gap-2.5">
              {/* Connected Architectural Vertical Progress Spine */}
              <div className="w-4 flex flex-col items-center shrink-0" aria-hidden="true">
                <div
                  className="w-[3px] flex-1 min-h-[18px]"
                  style={{
                    backgroundColor: isFirst
                      ? 'transparent'
                      : isCleared || isCurrent
                      ? '#58CC02'
                      : '#E2E8F0',
                  }}
                />
                <span
                  className="rounded-full shrink-0 flex items-center justify-center"
                  style={{
                    width: isCurrent ? 14 : 10,
                    height: isCurrent ? 14 : 10,
                    backgroundColor: isCleared
                      ? '#58CC02'
                      : isCurrent
                      ? '#FFFFFF'
                      : '#E2E8F0',
                    border: isCurrent ? '3px solid #60A5FA' : 'none',
                  }}
                />
                <div
                  className="w-[3px] flex-1 min-h-[18px]"
                  style={{
                    backgroundColor: isLast
                      ? 'transparent'
                      : isCleared
                      ? '#58CC02'
                      : '#E2E8F0',
                  }}
                />
              </div>

              {/* Division Bar Card — neutral light surface, zero neon borders */}
              <div
                className={`tactile-25d flex-1 min-w-0 rounded-3xl overflow-hidden ${
                  isLast ? '' : 'mb-2.5'
                }`}
                style={{
                  backgroundColor: isLocked ? '#F8FAFC' : '#FFFFFF',
                  borderColor: isCurrent ? '#93C5FD' : '#E2E8F0',
                  ['--lip-color' as string]: isCurrent
                    ? '#60A5FA'
                    : isLocked
                    ? '#E2E8F0'
                    : '#CBD5E1',
                }}
              >
                {/* Main Bar Row */}
                <div className="px-3 py-3 flex items-center gap-3">
                  {/* Bare Division Emblem — ALWAYS crisp, clear & full-color (no blur/grayscale when locked) */}
                  <img
                    src={meta.emblemSrc}
                    alt={`${div.id} Level ${meta.level}`}
                    decoding="async"
                    draggable={false}
                    className="w-[68px] h-[68px] sm:w-[74px] sm:h-[74px] object-contain shrink-0 pointer-events-none select-none"
                  />

                  {/* Right Column: Title + View more text, Bare enlarged reward icons, Live progress line */}
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`text-[15.5px] font-black leading-tight ${
                              isLocked ? 'text-[#64748B]' : 'text-[#3C3C3C]'
                            }`}
                          >
                            {div.id}
                          </span>
                          {isCleared && (
                            <CheckCircle2
                              className="w-4 h-4 text-[#58CC02] shrink-0"
                              strokeWidth={2.4}
                              aria-label="Reached"
                            />
                          )}
                          {isCurrent && (
                            <span className="text-[10.5px] font-extrabold text-[#0284C7] leading-none">
                              Current
                            </span>
                          )}
                          {isLocked && (
                            <Lock
                              className="w-3.5 h-3.5 text-[#94A3B8] shrink-0"
                              strokeWidth={2.3}
                              aria-label="Locked"
                            />
                          )}
                        </div>
                        <p className="text-[11px] font-semibold text-[#94A3B8] num-tabular leading-tight mt-0.5">
                          {formatDivisionRange(div.minSp, div.maxSp)}
                        </p>
                      </div>

                      {/* Pure text View more toggle — ZERO box, ZERO border, ZERO background */}
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => setExpandedDiv((prev) => (prev === div.id ? null : div.id))}
                        className={`bg-transparent border-0 p-0 text-[11px] font-bold inline-flex items-center gap-0.5 shrink-0 cursor-pointer touch-manipulation ${
                          isExpanded ? 'text-[#0284C7]' : 'text-[#64748B]'
                        }`}
                      >
                        <span>{isExpanded ? 'Less' : 'View more'}</span>
                        <ChevronDown
                          className="w-3.5 h-3.5"
                          strokeWidth={2.4}
                          style={{
                            transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                            transition: 'transform 140ms ease-out',
                          }}
                        />
                      </button>
                    </div>

                    {/* Bare Enlarged Reward Icons — ALWAYS vivid & clear (no blur/fade/borders) */}
                    <div className="flex items-center gap-3.5 num-tabular">
                      <span className="inline-flex items-center gap-1">
                        <img
                          src={meta.goldTicketSrc}
                          alt="Gold Tickets"
                          decoding="async"
                          draggable={false}
                          className="w-[24px] h-[24px] object-contain shrink-0 pointer-events-none select-none"
                        />
                        <span
                          className={`text-[13px] font-black leading-none ${
                            isLocked ? 'text-[#64748B]' : 'text-[#3C3C3C]'
                          }`}
                        >
                          {meta.goldTickets}
                        </span>
                      </span>

                      <span className="inline-flex items-center gap-1">
                        <img
                          src={meta.silverTicketSrc}
                          alt="Silver Tickets"
                          decoding="async"
                          draggable={false}
                          className="w-[24px] h-[24px] object-contain shrink-0 pointer-events-none select-none"
                        />
                        <span
                          className={`text-[13px] font-black leading-none ${
                            isLocked ? 'text-[#64748B]' : 'text-[#3C3C3C]'
                          }`}
                        >
                          {meta.silverTickets}
                        </span>
                      </span>

                      <span className="inline-flex items-center gap-1">
                        <img
                          src={COIN_ICON_SRC}
                          alt="Coins"
                          decoding="async"
                          draggable={false}
                          className="w-[22px] h-[22px] object-contain shrink-0 pointer-events-none select-none"
                        />
                        <span
                          className={`text-[13px] font-black leading-none ${
                            isLocked ? 'text-[#64748B]' : 'text-[#3C3C3C]'
                          }`}
                        >
                          {meta.coinsShort}
                        </span>
                      </span>
                    </div>

                    {/* Bar Status Progress Line */}
                    <div className="space-y-1">
                      <div className="h-[5px] w-full rounded-full bg-[#E9EEF5] overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${spanPct}%`,
                            backgroundColor: isCleared ? '#58CC02' : '#60A5FA',
                            transition: 'width 260ms ease-out',
                          }}
                        />
                      </div>
                      {isCurrent && (
                        <p className="text-[10px] font-bold text-[#64748B] num-tabular leading-none">
                          {nextCeiling !== null
                            ? `${mySp.toLocaleString()} / ${nextCeiling.toLocaleString()} SP · ${spToComplete.toLocaleString()} to complete`
                            : `${mySp.toLocaleString()} SP · Top tier`}
                        </p>
                      )}
                      {isLocked && (
                        <p className="text-[10px] font-semibold text-[#94A3B8] num-tabular leading-none">
                          Locked · Complete level to claim
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Expandable Tier Details & Bare Full Reward Icons (ZERO colored borders/boxes) */}
                {isExpanded && (
                  <div className="rank-panel-in border-t border-[#E2E8F0] bg-[#FAFBFD] px-3.5 py-3.5 space-y-3">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-bold num-tabular">
                        <span className="text-[#3C3C3C]">Level {meta.level} Rewards</span>
                        <span className={isCleared ? 'text-[#58CC02]' : isCurrent ? 'text-[#0284C7]' : 'text-[#94A3B8]'}>
                          {isCleared
                            ? 'Completed · Ready'
                            : isCurrent
                            ? nextCeiling !== null
                              ? `${spToComplete.toLocaleString()} SP to complete`
                              : 'Top tier active'
                            : `Locked · ${spToComplete.toLocaleString()} SP to complete`}
                        </span>
                      </div>
                      <div className="h-[5px] w-full rounded-full bg-[#E9EEF5] overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${isLocked ? pctToUnlock : spanPct}%`,
                            backgroundColor: isCleared ? '#58CC02' : isCurrent ? '#60A5FA' : '#CBD5E1',
                            transition: 'width 240ms ease-out',
                          }}
                        />
                      </div>
                      <p className="text-[11.5px] font-medium text-[#64748B] leading-snug">
                        {meta.detail}
                      </p>
                    </div>

                    {/* 3-Column Bare Large Reward Icons */}
                    <div className="grid grid-cols-3 gap-2 pt-1 num-tabular">
                      <div className="flex flex-col items-center text-center gap-1">
                        <img
                          src={meta.goldTicketSrc}
                          alt=""
                          aria-hidden="true"
                          decoding="async"
                          draggable={false}
                          className="w-12 h-12 object-contain pointer-events-none select-none"
                        />
                        <span className="text-[14.5px] font-black text-[#3C3C3C] leading-none">
                          {meta.goldTickets.toLocaleString()}
                        </span>
                        <span className="text-[10px] font-semibold text-[#777777] leading-tight">
                          {meta.goldTickets === 1 ? 'Gold Ticket' : 'Gold Tickets'}
                        </span>
                      </div>

                      <div className="flex flex-col items-center text-center gap-1">
                        <img
                          src={meta.silverTicketSrc}
                          alt=""
                          aria-hidden="true"
                          decoding="async"
                          draggable={false}
                          className="w-12 h-12 object-contain pointer-events-none select-none"
                        />
                        <span className="text-[14.5px] font-black text-[#3C3C3C] leading-none">
                          {meta.silverTickets.toLocaleString()}
                        </span>
                        <span className="text-[10px] font-semibold text-[#777777] leading-tight">
                          Silver Tickets
                        </span>
                      </div>

                      <div className="flex flex-col items-center text-center gap-1">
                        <img
                          src={COIN_ICON_SRC}
                          alt=""
                          aria-hidden="true"
                          decoding="async"
                          draggable={false}
                          className="w-12 h-12 object-contain pointer-events-none select-none"
                        />
                        <span className="text-[14.5px] font-black text-[#3C3C3C] leading-none">
                          {meta.coins.toLocaleString()}
                        </span>
                        <span className="text-[10px] font-semibold text-[#777777] leading-tight">
                          Coins
                        </span>
                      </div>
                    </div>

                    <p className="text-[10.5px] font-semibold text-[#94A3B8] text-center leading-tight">
                      Complete Level {meta.level} to earn these rewards · Payout opens at milestone release.
                    </p>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="max-w-lg mx-auto px-4 pt-2 pb-28 space-y-3">
      {/* Big Bare Fixed 3-Cup Selector (no header text clutter above!) */}
      <TrophyTriangleCarousel activeTab={activeTab} onChangeTab={handleTabChange} />

      {/* Active Section Content — silky lightweight CSS opacity fade only */}
      <div key={activeTab} className="rank-panel-in">
        {activeTab === 'divisions'
          ? renderDivisionsPanel()
          : renderStandingsPanel(activeTab)}
      </div>
    </div>
  );
}
