// Rank v1.3 — Bare Mascot Cups, Minimal Cool Timeline & Equipped Banner List Bars
// - Friends (custom purple lion cup) · Global (custom golden camel cup) · Divisions (open bare vector)
// - Slim cool flat progress line (NO 3D lip, NO loud colors, minimal SP text!)
// - Global Top 50 & Friends render as stacked horizontal banner bars using EACH player's equipped skin/backdrop
// - Strictly SP-based (ZERO XP, ZERO Master, ZERO backdrop-blur, ZERO emojis, ZERO dev/AI copy)
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, LazyMotion, MotionConfig, domAnimation, m, useReducedMotion } from 'framer-motion';
import {
  CheckCircle2,
  Crown,
  Gamepad2,
  RefreshCw,
  Shield,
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
  getCardThemeById,
  isDarkTheme,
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

const SOFT_DIV_COLORS: Record<RankTier, { badgeBg: string; badgeText: string; bar: string; tagline: string }> = {
  Bronze: { badgeBg: '#FEF3C7', badgeText: '#92400E', bar: '#F59E0B', tagline: 'Starting division.' },
  Silver: { badgeBg: '#F1F5F9', badgeText: '#475569', bar: '#94A3B8', tagline: 'Steady live matches.' },
  Gold: { badgeBg: '#FEF9C3', badgeText: '#A16207', bar: '#EAB308', tagline: 'Strong speaking & Q&A.' },
  Platinum: { badgeBg: '#E0F2FE', badgeText: '#0369A1', bar: '#38BDF8', tagline: 'Consistent Arena play.' },
  Diamond: { badgeBg: '#EFF6FF', badgeText: '#1D4ED8', bar: '#60A5FA', tagline: 'Top Founders standing.' },
};

function formatDivisionRange(minSp: number, maxSp: number | null): string {
  if (maxSp === null) return `${minSp.toLocaleString()}+ SP`;
  return `${minSp.toLocaleString()}–${maxSp.toLocaleString()} SP`;
}

function SimpleTimelineBar({ pct, reducedMotion }: { pct: number; reducedMotion: boolean }) {
  const clamped = Math.max(4, Math.min(100, Math.round(pct)));
  return (
    <div className="h-[6px] w-full rounded-full bg-[#E9EEF5] overflow-hidden">
      <m.div
        initial={{ width: reducedMotion ? `${clamped}%` : '4%' }}
        animate={{ width: `${clamped}%` }}
        transition={reducedMotion ? { duration: 0.1 } : { duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="h-full rounded-full bg-[#60A5FA]"
      />
    </div>
  );
}

function PlayerSkinBannerBar({
  entry,
  currentUserId,
}: {
  entry: PublicRankEntry;
  currentUserId: string;
}) {
  const effThemeId = resolvePaletteThemeId(entry.profileCardTheme, entry.cardSlots);
  const theme = getCardThemeById(effThemeId);
  const assets = resolveEffectiveBundleAssets(entry.profileCardTheme, entry.cardSlots);
  const hasBackdrop = Boolean(assets?.cardBackdrop);
  const isCustomDark = isDarkTheme(theme);
  const isDefaultLight = !hasBackdrop && !isCustomDark;

  const isTop1 = entry.rank === 1;
  const isTop2 = entry.rank === 2;
  const isTop3 = entry.rank === 3;

  const rankBadgeStyle = isTop1
    ? 'bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]'
    : isTop2
    ? 'bg-[#F1F5F9] text-[#334155] border-[#CBD5E1]'
    : isTop3
    ? 'bg-[#FFEDD5] text-[#C2410C] border-[#FED7AA]'
    : isCustomDark || hasBackdrop
    ? 'bg-slate-900/55 text-white border-white/25'
    : 'bg-[#F8FAFC] text-[#64748B] border-[#E2E8F0]';

  const primaryText = isCustomDark || hasBackdrop ? 'text-white' : 'text-[#3C3C3C]';
  const secondaryText = isCustomDark || hasBackdrop ? 'text-white/80' : 'text-[#64748B]';
  const spColor = isCustomDark || hasBackdrop ? 'text-white' : 'text-[#0284C7]';
  const spUnitColor = isCustomDark || hasBackdrop ? 'text-white/75' : 'text-[#64748B]';

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border px-3 py-2.5 flex items-center justify-between gap-2.5 ${
        entry.isMe ? 'ring-2 ring-[#38BDF8]/65 border-[#7DD3FC]' : isDefaultLight ? 'border-[#E2E8F0]' : 'border-white/20'
      }`}
      style={{
        background: isDefaultLight
          ? entry.isMe
            ? '#F0F9FF'
            : '#FFFFFF'
          : `linear-gradient(125deg, ${theme.palette.bgGradient[0]} 0%, ${theme.palette.bgGradient[1]} 55%, ${theme.palette.bgGradient[2]} 100%)`,
      }}
    >
      {/* Equipped Skin Banner Artwork */}
      {hasBackdrop && assets?.cardBackdrop && (
        <>
          <img
            src={assets.cardBackdrop}
            alt=""
            loading="lazy"
            className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'linear-gradient(90deg, rgba(15,23,42,0.72) 0%, rgba(15,23,42,0.42) 55%, rgba(15,23,42,0.68) 100%)',
            }}
          />
        </>
      )}

      {/* Left: Rank + Avatar (with deco) + Name & Division */}
      <div className="relative z-10 flex items-center gap-2.5 min-w-0 flex-1">
        <span
          className={`min-w-[30px] h-7 px-1.5 rounded-full border text-[11px] font-black inline-flex items-center justify-center gap-0.5 num-tabular shrink-0 ${rankBadgeStyle}`}
        >
          {isTop1 && <Crown className="w-2.5 h-2.5" strokeWidth={2.5} />}
          <span>{entry.rank <= 3 ? `#${entry.rank}` : entry.rank}</span>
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
          <p className={`text-[13.5px] font-extrabold truncate leading-tight ${primaryText}`}>
            {entry.isMe ? 'You' : entry.displayName}
          </p>
          <p className={`text-[10.5px] font-semibold truncate num-tabular leading-tight mt-0.5 ${secondaryText}`}>
            {entry.rankTier} · {entry.wins}W
          </p>
        </div>
      </div>

      {/* Right: SP readout */}
      <div className="relative z-10 text-right shrink-0 num-tabular">
        <p className={`text-[14px] font-black leading-none ${spColor}`}>
          {entry.sp.toLocaleString()}
        </p>
        <p className={`text-[9px] font-bold tracking-wider uppercase leading-none mt-0.5 ${spUnitColor}`}>
          SP
        </p>
      </div>
    </div>
  );
}

function RankHubInner({ currentUser, onOpenGames }: RankHubProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const [activeTab, setActiveTab] = useState<RankTrophyKind>('global');
  const [direction, setDirection] = useState<-1 | 1>(1);
  const [data, setData] = useState<LeaderboardPayload | null>(() => readCachedLeaderboard('global'));
  const [loading, setLoading] = useState<boolean>(() => !readCachedLeaderboard('global'));
  const [error, setError] = useState<string | null>(null);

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
        setData(cached);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError(null);
      const res = await fetchLeaderboard(targetScope, fallbackUser, { force });
      if (res.data) setData(res.data);
      if (!res.ok) setError(res.error || 'Could not load standings right now.');
      setLoading(false);
    },
    [fallbackUser]
  );

  useEffect(() => {
    if (activeTab === 'divisions') return;
    loadScope(activeTab, false);
  }, [activeTab, loadScope]);

  const handleTabChange = (next: RankTrophyKind, dir: -1 | 1) => {
    setDirection(dir);
    setActiveTab(next);
  };

  const mySp = data?.myEntry?.sp ?? Math.max(0, Math.round(Number(currentUser?.sp || 0)));
  const myTier: RankTier = data?.myEntry?.rankTier || computeRankTier(mySp);
  const progress = computeRankProgress(mySp);
  const myRank = data?.myEntry?.rank ?? null;
  const isUnranked = data ? data.myEntry.unranked : mySp <= 0;
  const myBand = data?.myEntry?.estimatedBand ?? null;

  const entries = data?.topEntries || [];
  const myEntryInTop50 = entries.some((e) => e.isMe);
  const showPinnedMyRow = Boolean(!isUnranked && myRank && myRank > 50 && !myEntryInTop50);

  const orderedDivisions = useMemo(() => {
    const list = data?.divisions || RANK_DIVISIONS;
    return [...list].sort((a, b) => b.minSp - a.minSp);
  }, [data?.divisions]);

  const myTierMinSp = useMemo(() => {
    const list = data?.divisions || RANK_DIVISIONS;
    return list.find((d) => d.id === myTier)?.minSp ?? 0;
  }, [data?.divisions, myTier]);

  const renderSimpleTimeline = () => (
    <div className="px-1 space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-[11.5px] num-tabular">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-extrabold text-[#3C3C3C]">{myTier}</span>
          {!isUnranked && myRank && (
            <span className="text-[#94A3B8] font-bold">· #{myRank}</span>
          )}
          {myBand !== null && (
            <span className="text-[#64748B] font-semibold">· Band {myBand.toFixed(1)}</span>
          )}
        </div>
        <span className="font-bold text-[#64748B] shrink-0">
          {progress.nextTier
            ? `${mySp.toLocaleString()} / ${progress.ceilXp.toLocaleString()} SP`
            : `${mySp.toLocaleString()} SP`}
        </span>
      </div>
      <SimpleTimelineBar pct={progress.pct} reducedMotion={prefersReducedMotion} />
    </div>
  );

  const renderStandingsPanel = (scope: LeaderboardScope) => (
    <div className="space-y-3.5">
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

      <div className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <span className="text-[10.5px] font-bold uppercase tracking-[0.06em] text-[#94A3B8]">
            {scope === 'friends' ? 'Friends' : 'Global Top 50'}
          </span>
          {data && data.scope === scope && (
            <span className="text-[10.5px] font-semibold text-[#94A3B8] num-tabular">
              {data.totalRanked} active
            </span>
          )}
        </div>

        {loading && entries.length === 0 ? (
          <div className="space-y-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-[58px] rounded-2xl bg-white border border-[#E2E8F0]" />
            ))}
          </div>
        ) : scope === 'friends' && (data?.activeFriendsCount ?? 0) === 0 ? (
          <div className="rounded-3xl bg-white border border-[#E2E8F0] px-5 py-7 text-center space-y-3">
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
          <div className="rounded-3xl bg-white border border-[#E2E8F0] px-5 py-7 text-center space-y-3">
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
          <div className="space-y-2">
            {entries.map((entry) => (
              <PlayerSkinBannerBar
                key={`bar-${scope}-${entry.rank}`}
                entry={entry}
                currentUserId={currentUser?.telegramId || 'me'}
              />
            ))}

            {showPinnedMyRow && data?.myEntry && (
              <div className="pt-1">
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

  const renderDivisionsPanel = () => (
    <div className="space-y-3">
      {renderSimpleTimeline()}

      <div className="space-y-2">
        {orderedDivisions.map((div) => {
          const st = SOFT_DIV_COLORS[div.id];
          const isCurrent = div.id === myTier;
          const isCleared = mySp >= div.minSp && div.minSp < myTierMinSp;
          return (
            <div
              key={div.id}
              className={`rounded-2xl border px-3.5 py-3 flex items-center justify-between gap-2.5 ${
                isCurrent ? 'bg-[#F0F9FF] border-[#BAE6FD]' : 'bg-white border-[#E2E8F0]'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                  style={{ backgroundColor: st.badgeBg, color: st.badgeText }}
                >
                  {div.id === 'Diamond' ? (
                    <Crown className="w-4 h-4" strokeWidth={2.2} />
                  ) : isCleared ? (
                    <CheckCircle2 className="w-4 h-4 text-[#10B981]" strokeWidth={2.2} />
                  ) : (
                    <Shield className="w-4 h-4" strokeWidth={2.1} />
                  )}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[13.5px] font-extrabold text-[#3C3C3C]">{div.id}</span>
                    {isCurrent && (
                      <span className="px-1.5 py-0.5 rounded-full bg-[#38BDF8] text-white text-[9px] font-black uppercase leading-none">
                        Now
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] font-medium text-[#777777] truncate">{st.tagline}</p>
                </div>
              </div>
              <span className="text-[11px] font-bold text-[#64748B] num-tabular whitespace-nowrap shrink-0">
                {formatDivisionRange(div.minSp, div.maxSp)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="max-w-lg mx-auto px-4 pt-3 pb-28 space-y-3">
      {/* Minimal Header */}
      <header className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-[#60A5FA]">
            {data?.seasonLabel || 'Founders Season'}
          </p>
          <h1 className="text-[21px] font-black text-[#3C3C3C] tracking-[-0.02em] leading-tight">
            {data?.ladderTitle || 'Arena Ladder'}
          </h1>
        </div>
        {activeTab !== 'divisions' && (
          <button
            type="button"
            onClick={() => loadScope(activeTab, true)}
            aria-label="Refresh standings"
            className="w-8 h-8 rounded-full bg-white border border-[#E2E8F0] flex items-center justify-center text-[#64748B] active:scale-95 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} strokeWidth={2.2} />
          </button>
        )}
      </header>

      {/* Bare Fixed 3-Cup Selector (ONLY cup images + label text!) */}
      <TrophyTriangleCarousel
        activeTab={activeTab}
        onChangeTab={handleTabChange}
        rankTier={myTier}
        isUnranked={isUnranked}
      />

      {/* Active Section Content */}
      <AnimatePresence mode="wait" initial={false}>
        <m.div
          key={activeTab}
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: direction * 10 }}
          animate={{ opacity: 1, x: 0 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: direction * -10 }}
          transition={{ duration: prefersReducedMotion ? 0.1 : 0.15, ease: [0.22, 1, 0.36, 1] }}
        >
          {activeTab === 'divisions'
            ? renderDivisionsPanel()
            : renderStandingsPanel(activeTab)}
        </m.div>
      </AnimatePresence>
    </div>
  );
}

export function RankHub(props: RankHubProps) {
  return (
    <LazyMotion features={domAnimation}>
      <MotionConfig reducedMotion="user">
        <RankHubInner {...props} />
      </MotionConfig>
    </LazyMotion>
  );
}
