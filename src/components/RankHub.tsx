// Rank v1.1 — Founders Season / Arena Ladder (Tactile Duolingo-inspired Material UI)
// - 3-Trophy Triangle Carousel: Friends (left) <-> Global (center) <-> Divisions (right)
// - Safe 2D Framer Motion projection (LazyMotion scoped inside lazy chunk, ZERO index.js bloat)
// - Tactile thick progress bar (h-4, sunken track, darker bottom lip, crisp glossy white top sheen)
// - Strictly SP-based (ZERO XP, ZERO Master, ZERO backdrop-blur, ZERO emojis, ZERO dev/AI copy)
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, LazyMotion, MotionConfig, domAnimation, m, useReducedMotion } from 'framer-motion';
import {
  Award,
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
    sp?: number;
  };
  onOpenGames?: () => void;
}

const TIER_STYLES: Record<
  RankTier,
  { badge: string; barFill: string; barLip: string; card: string; accentText: string; tagline: string }
> = {
  Bronze: {
    badge: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]',
    barFill: 'bg-[#F59E0B]',
    barLip: 'border-[#B45309]',
    card: 'bg-[#FFFBEB] border-[#FCD34D] text-[#92400E]',
    accentText: 'text-[#B45309]',
    tagline: 'Entry division for every challenger.',
  },
  Silver: {
    badge: 'bg-[#F1F5F9] text-[#334155] border-[#CBD5E1]',
    barFill: 'bg-[#64748B]',
    barLip: 'border-[#475569]',
    card: 'bg-[#F8FAFC] border-[#CBD5E1] text-[#334155]',
    accentText: 'text-[#475569]',
    tagline: 'Consistent match play and clear voice.',
  },
  Gold: {
    badge: 'bg-[#FFFBEB] text-[#A16207] border-[#FCD34D]',
    barFill: 'bg-[#FFC800]',
    barLip: 'border-[#D97706]',
    card: 'bg-[#FEFCE8] border-[#FACC15] text-[#A16207]',
    accentText: 'text-[#A16207]',
    tagline: 'Strong questions and confident answers.',
  },
  Platinum: {
    badge: 'bg-[#ECFEFF] text-[#0E7490] border-[#A5F3FC]',
    barFill: 'bg-[#06B6D4]',
    barLip: 'border-[#0E7490]',
    card: 'bg-[#ECFEFF] border-[#67E8F9] text-[#0E7490]',
    accentText: 'text-[#0E7490]',
    tagline: 'Sharp control across live Arena rounds.',
  },
  Diamond: {
    badge: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#93C5FD]',
    barFill: 'bg-[#2563EB]',
    barLip: 'border-[#1E40AF]',
    card: 'bg-[#EFF6FF] border-[#60A5FA] text-[#1D4ED8]',
    accentText: 'text-[#1D4ED8]',
    tagline: 'Top Arena standing on Founders Season.',
  },
};

function formatDivisionRange(minSp: number, maxSp: number | null): string {
  if (maxSp === null) return `${minSp.toLocaleString()}+ SP`;
  return `${minSp.toLocaleString()}–${maxSp.toLocaleString()} SP`;
}

function TactileProgressBar({
  pct,
  tier,
  reducedMotion,
}: {
  pct: number;
  tier: RankTier;
  reducedMotion: boolean;
}) {
  const style = TIER_STYLES[tier];
  const clamped = Math.max(8, Math.min(100, Math.round(pct)));
  return (
    <div className="relative h-[18px] w-full rounded-full bg-[#E2E8F0] border-2 border-[#CBD5E1] overflow-hidden p-[1px]">
      <m.div
        initial={{ width: reducedMotion ? `${clamped}%` : '8%' }}
        animate={{ width: `${clamped}%` }}
        transition={
          reducedMotion
            ? { duration: 0.1 }
            : { type: 'spring', stiffness: 160, damping: 22 }
        }
        className={`relative h-full rounded-full border-b-[3px] ${style.barFill} ${style.barLip}`}
      >
        <span
          aria-hidden="true"
          className="absolute top-[2px] left-2 right-2 h-[4px] rounded-full bg-white/45 pointer-events-none"
        />
      </m.div>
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
      sp: Number(currentUser?.sp || 0),
    }),
    [currentUser?.displayName, currentUser?.photoUrl, currentUser?.avatarDeco, currentUser?.sp]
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
  const myTierStyle = TIER_STYLES[myTier];
  const progress = computeRankProgress(mySp);
  const myRank = data?.myEntry?.rank ?? null;
  const isUnranked = data ? data.myEntry.unranked : mySp <= 0;
  const myBand = data?.myEntry?.estimatedBand ?? null;
  const remainingSp = progress.nextTier ? Math.max(0, progress.ceilXp - mySp) : 0;

  const entries = data?.topEntries || [];
  const podiumEntries = entries.slice(0, 3);
  const restEntries = entries.slice(3);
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

  const renderPodiumSlot = (entry: PublicRankEntry | undefined, position: 1 | 2 | 3) => {
    if (!entry) return <div className="min-w-0" />;
    const isFirst = position === 1;
    const isSecond = position === 2;
    const pedestalCls = isFirst
      ? 'bg-[#FFFBEB] border-[#FCD34D] border-b-[#F59E0B] pt-4 pb-3 -mt-2'
      : isSecond
      ? 'bg-[#F8FAFC] border-[#CBD5E1] border-b-[#94A3B8] pt-3 pb-2.5 mt-2'
      : 'bg-[#FFF7ED] border-[#FDBA74] border-b-[#EA580C]/70 pt-3 pb-2.5 mt-2';
    const medalCls = isFirst
      ? 'bg-[#FEF3C7] text-[#B45309] border-[#FCD34D]'
      : isSecond
      ? 'bg-[#E2E8F0] text-[#334155] border-[#CBD5E1]'
      : 'bg-[#FFEDD5] text-[#C2410C] border-[#FDBA74]';

    return (
      <div
        key={`podium-${position}`}
        className={`min-w-0 rounded-2xl border-2 border-b-[4px] px-2 flex flex-col items-center text-center ${pedestalCls} ${
          entry.isMe ? 'ring-2 ring-[#0EA5E9]/45' : ''
        }`}
      >
        <div
          className={`mb-1.5 px-2 py-0.5 rounded-full border text-[10px] font-black inline-flex items-center gap-0.5 num-tabular ${medalCls}`}
        >
          {isFirst && <Crown className="w-2.5 h-2.5" strokeWidth={2.4} />}
          <span>#{position}</span>
        </div>
        <div className="flex items-center justify-center w-14 h-14 overflow-visible">
          <PlayerAvatar
            userId={entry.isMe ? currentUser?.telegramId || 'me' : `slot-${position}`}
            displayName={entry.displayName}
            avatarUrl={entry.photoUrl || undefined}
            decorationUrl={entry.avatarDeco || undefined}
            isOnline={false}
            size={isFirst ? 'md' : 'sm'}
            showPresenceDot={false}
          />
        </div>
        <p className="mt-1.5 w-full min-w-0 truncate text-[11.5px] font-extrabold text-[#0F172A]">
          {entry.isMe ? 'You' : entry.displayName}
        </p>
        <p className="mt-0.5 text-[11.5px] font-black text-[#0284C7] num-tabular whitespace-nowrap">
          {entry.sp.toLocaleString()} SP
        </p>
        <p className="text-[9.5px] font-semibold text-[#64748B] truncate w-full">
          {entry.rankTier}
        </p>
      </div>
    );
  };

  const renderMyRankCard = () => (
    <section className="rounded-3xl bg-white border-2 border-[#E2E8F0] border-b-[4px] border-b-[#CBD5E1] p-4 space-y-3.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-14 h-14 flex items-center justify-center shrink-0 overflow-visible">
            <PlayerAvatar
              userId={currentUser?.telegramId || 'me'}
              displayName={data?.myEntry?.displayName || fallbackUser.displayName}
              avatarUrl={data?.myEntry?.photoUrl || fallbackUser.photoUrl}
              decorationUrl={data?.myEntry?.avatarDeco || fallbackUser.avatarDeco}
              isOnline={false}
              size="md"
              showPresenceDot={false}
            />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className={`px-2 py-0.5 rounded-full border-2 text-[10.5px] font-black leading-none ${myTierStyle.badge}`}>
                {myTier}
              </span>
              <span className="text-[11px] font-extrabold text-[#64748B] num-tabular">
                {isUnranked ? 'Unranked' : myRank ? `#${myRank}` : 'Unranked'}
              </span>
            </div>
            <p className="text-[22px] font-black text-[#0F172A] leading-none num-tabular">
              {mySp.toLocaleString()}{' '}
              <span className="text-[12.5px] font-black text-[#059669]">SP</span>
            </p>
          </div>
        </div>

        {myBand !== null && (
          <div className="rounded-2xl bg-[#F8FAFC] border-2 border-[#E2E8F0] px-2.5 py-1.5 text-center shrink-0">
            <p className="text-[9px] font-extrabold uppercase tracking-[0.04em] text-[#64748B]">
              Est. Band
            </p>
            <p className="text-[14px] font-black text-[#0F172A] num-tabular leading-tight">
              {myBand.toFixed(1)}
            </p>
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <TactileProgressBar pct={progress.pct} tier={myTier} reducedMotion={prefersReducedMotion} />
        <div className="flex items-center justify-between gap-2 text-[11.5px] font-bold text-[#64748B] num-tabular">
          <span className="min-w-0 truncate">
            {isUnranked
              ? 'Play VoxDuel or EchoArena to enter the ladder.'
              : progress.nextTier
              ? `${mySp.toLocaleString()} / ${progress.ceilXp.toLocaleString()} SP`
              : `${mySp.toLocaleString()} SP · Top Division`}
          </span>
          {!isUnranked && (
            <span className="shrink-0 text-[#475569]">
              {progress.nextTier ? `${remainingSp.toLocaleString()} SP to ${progress.nextTier}` : `${data?.myEntry?.wins ?? 0}W`}
            </span>
          )}
        </div>
      </div>
    </section>
  );

  const renderStandingsPanel = (scope: LeaderboardScope) => (
    <div className="space-y-3.5">
      {renderMyRankCard()}

      {error && (
        <div className="rounded-2xl bg-[#FFFBEB] border-2 border-[#FDE68A] border-b-[4px] border-b-[#F59E0B] px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12px] font-bold text-[#92400E]">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => loadScope(scope, true)}
            className="px-3 py-1 rounded-full bg-white border-2 border-[#FDE68A] text-[11px] font-black shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      <section className="rounded-3xl bg-white border-2 border-[#E2E8F0] border-b-[4px] border-b-[#CBD5E1] p-4 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-[10.5px] font-black uppercase tracking-[0.06em] text-[#64748B]">
            <Shield className="w-3.5 h-3.5 text-[#0284C7]" strokeWidth={2.2} />
            <span>{scope === 'friends' ? 'Friends Standings' : 'Global Top 50'}</span>
          </div>
          {data && data.scope === scope && (
            <span className="text-[10.5px] font-bold text-[#94A3B8] num-tabular">
              {data.totalRanked} active
            </span>
          )}
        </div>

        {loading && entries.length === 0 ? (
          <div className="space-y-2.5 py-1">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-14 rounded-2xl bg-[#F8FAFC] border-2 border-[#F1F5F9]" />
            ))}
          </div>
        ) : scope === 'friends' && (data?.activeFriendsCount ?? 0) === 0 ? (
          <div className="py-6 text-center space-y-3">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-[#F0F9FF] border-2 border-[#BAE6FD] border-b-[4px] border-b-[#7DD3FC] flex items-center justify-center text-[#0284C7]">
              <Users className="w-6 h-6" strokeWidth={2} />
            </div>
            <div className="space-y-1 max-w-xs mx-auto">
              <p className="text-[15px] font-black text-[#0F172A]">No active friends yet</p>
              <p className="text-[12.5px] font-medium text-[#64748B] leading-relaxed">
                Challenge a friend in VoxDuel or EchoArena to compare Season Points side by side.
              </p>
            </div>
            {onOpenGames && (
              <button
                type="button"
                onClick={onOpenGames}
                className="tactile-25d tactile-25d-interactive h-11 px-6 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-[13px] font-black inline-flex items-center gap-1.5"
                style={{ ['--lip-color' as string]: '#0284C7' }}
              >
                <Gamepad2 className="w-4 h-4" strokeWidth={2.2} />
                <span>Go to Arena</span>
              </button>
            )}
          </div>
        ) : entries.length === 0 ? (
          <div className="py-6 text-center space-y-3">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-[#FFFBEB] border-2 border-[#FDE68A] border-b-[4px] border-b-[#F59E0B] flex items-center justify-center text-[#A16207]">
              <Trophy className="w-6 h-6" strokeWidth={2} />
            </div>
            <div className="space-y-1 max-w-xs mx-auto">
              <p className="text-[15px] font-black text-[#0F172A]">Standings are open</p>
              <p className="text-[12.5px] font-medium text-[#64748B]">
                Complete your first match to claim a spot on the Founders Season ladder.
              </p>
            </div>
            {onOpenGames && (
              <button
                type="button"
                onClick={onOpenGames}
                className="tactile-25d tactile-25d-interactive h-11 px-6 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-[13px] font-black inline-flex items-center gap-1.5"
                style={{ ['--lip-color' as string]: '#0284C7' }}
              >
                <Gamepad2 className="w-4 h-4" strokeWidth={2.2} />
                <span>Go to Arena</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Balanced Top 3 Podium (#2 left, #1 center elevated, #3 right) */}
            {podiumEntries.length > 0 && (
              <div className="grid grid-cols-3 items-end gap-2 pt-2">
                {renderPodiumSlot(podiumEntries[1], 2)}
                {renderPodiumSlot(podiumEntries[0], 1)}
                {renderPodiumSlot(podiumEntries[2], 3)}
              </div>
            )}

            {/* Tactile Rows #4 -> #50 */}
            {restEntries.length > 0 && (
              <div className="space-y-2 pt-1">
                {restEntries.map((entry) => (
                  <div
                    key={`row-${entry.rank}`}
                    className={`py-2.5 px-3 flex items-center justify-between gap-2.5 rounded-2xl border-2 border-b-[4px] ${
                      entry.isMe
                        ? 'bg-[#F0F9FF] border-[#7DD3FC] border-b-[#0284C7]'
                        : 'bg-white border-[#E2E8F0] border-b-[#CBD5E1]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="w-6 text-center text-[12px] font-black text-[#64748B] num-tabular shrink-0">
                        {entry.rank}
                      </span>
                      <div className="shrink-0">
                        <PlayerAvatar
                          userId={entry.isMe ? currentUser?.telegramId || 'me' : `row-${entry.rank}`}
                          displayName={entry.displayName}
                          avatarUrl={entry.photoUrl || undefined}
                          decorationUrl={entry.avatarDeco || undefined}
                          isOnline={false}
                          size="sm"
                          showPresenceDot={false}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-extrabold text-[#0F172A] truncate">
                          {entry.isMe ? 'You' : entry.displayName}
                        </p>
                        <p className="text-[10.5px] font-bold text-[#64748B] num-tabular">
                          {entry.rankTier} · {entry.wins}W
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0 num-tabular">
                      <p className="text-[13px] font-black text-[#0F172A]">
                        {entry.sp.toLocaleString()}
                      </p>
                      <p className="text-[9.5px] font-black text-[#059669]">SP</p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Pinned My Rank Bar when ranked outside Top 50 */}
            {showPinnedMyRow && data?.myEntry && (
              <div className="pt-2 border-t-2 border-[#F1F5F9]">
                <div className="rounded-2xl bg-[#F0F9FF] border-2 border-[#7DD3FC] border-b-[4px] border-b-[#0284C7] px-3 py-2.5 flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-[12px] font-black text-[#0284C7] num-tabular shrink-0">
                      #{data.myEntry.rank}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13px] font-extrabold text-[#0F172A] truncate">You</p>
                      <p className="text-[10.5px] font-bold text-[#475569] num-tabular">
                        {data.myEntry.rankTier} · {data.myEntry.wins}W
                      </p>
                    </div>
                  </div>
                  <p className="text-[13px] font-black text-[#0284C7] num-tabular shrink-0">
                    {data.myEntry.sp.toLocaleString()} SP
                  </p>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );

  const renderDivisionsPanel = () => (
    <section className="space-y-3">
      <div className="rounded-3xl bg-white border-2 border-[#E2E8F0] border-b-[4px] border-b-[#CBD5E1] p-4 space-y-1.5">
        <div className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-[0.06em] text-[#475569]">
          <Award className="w-4 h-4 text-[#A16207]" strokeWidth={2.2} />
          <span>Arena Divisions</span>
        </div>
        <p className="text-[12.5px] font-medium text-[#64748B]">
          Climb through five divisions using Season Points earned in live matches.
        </p>
      </div>

      <div className="space-y-2.5">
        {orderedDivisions.map((div) => {
          const style = TIER_STYLES[div.id];
          const isCurrent = div.id === myTier;
          const isCleared = mySp >= div.minSp && div.minSp < myTierMinSp;
          return (
            <div
              key={div.id}
              className={`rounded-3xl border-2 border-b-[4px] p-4 space-y-2.5 ${style.card} ${
                isCurrent ? 'ring-2 ring-[#0EA5E9]/45' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-8 h-8 rounded-xl bg-white border-2 flex items-center justify-center shrink-0 ${
                      isCurrent ? 'border-[#0EA5E9]' : 'border-[#E2E8F0]'
                    }`}
                  >
                    {div.id === 'Diamond' ? (
                      <Crown className={`w-4 h-4 ${style.accentText}`} strokeWidth={2.2} />
                    ) : isCleared ? (
                      <CheckCircle2 className="w-4 h-4 text-[#059669]" strokeWidth={2.3} />
                    ) : (
                      <Shield className={`w-4 h-4 ${style.accentText}`} strokeWidth={2.1} />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h2 className="text-[15px] font-black text-[#0F172A] leading-tight">
                        {div.id}
                      </h2>
                      {isCurrent && (
                        <span className="px-2 py-0.5 rounded-full bg-[#0EA5E9] text-white text-[9.5px] font-black uppercase tracking-wide leading-none">
                          Current
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-semibold text-[#475569] truncate">
                      {style.tagline}
                    </p>
                  </div>
                </div>
                <span className={`text-[11.5px] font-black num-tabular whitespace-nowrap shrink-0 ${style.accentText}`}>
                  {formatDivisionRange(div.minSp, div.maxSp)}
                </span>
              </div>

              {isCurrent && (
                <div className="space-y-1 pt-0.5">
                  <TactileProgressBar
                    pct={progress.pct}
                    tier={myTier}
                    reducedMotion={prefersReducedMotion}
                  />
                  <div className="flex items-center justify-between text-[11px] font-bold text-[#475569] num-tabular">
                    <span>
                      {progress.nextTier
                        ? `${mySp.toLocaleString()} / ${progress.ceilXp.toLocaleString()} SP`
                        : `${mySp.toLocaleString()} SP · Top Division`}
                    </span>
                    {progress.nextTier && (
                      <span>{remainingSp.toLocaleString()} SP to {progress.nextTier}</span>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );

  return (
    <div className="max-w-lg mx-auto px-4 pt-4 pb-28 space-y-3">
      {/* Compact Header */}
      <header className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10.5px] font-black uppercase tracking-[0.08em] text-[#0284C7]">
            {data?.seasonLabel || 'Founders Season'}
          </p>
          <h1 className="text-[24px] font-black text-[#0F172A] tracking-[-0.025em] leading-tight">
            {data?.ladderTitle || 'Arena Ladder'}
          </h1>
        </div>
        {activeTab !== 'divisions' && (
          <button
            type="button"
            onClick={() => loadScope(activeTab, true)}
            aria-label="Refresh standings"
            className="w-9 h-9 rounded-full bg-white border-2 border-[#E2E8F0] border-b-[3px] border-b-[#CBD5E1] flex items-center justify-center text-[#475569] active:scale-95 shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} strokeWidth={2.2} />
          </button>
        )}
      </header>

      {/* 3-Trophy Triangle Carousel (Friends <-> Global <-> Divisions) */}
      <TrophyTriangleCarousel
        activeTab={activeTab}
        onChangeTab={handleTabChange}
        rankTier={myTier}
        isUnranked={isUnranked}
      />

      {/* Active Section Panel with Directional Slide Transition */}
      <AnimatePresence mode="wait" initial={false}>
        <m.div
          key={activeTab}
          initial={
            prefersReducedMotion
              ? { opacity: 0 }
              : { opacity: 0, x: direction * 18 }
          }
          animate={{ opacity: 1, x: 0 }}
          exit={
            prefersReducedMotion
              ? { opacity: 0 }
              : { opacity: 0, x: direction * -18 }
          }
          transition={{ duration: prefersReducedMotion ? 0.1 : 0.18, ease: [0.22, 1, 0.36, 1] }}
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
