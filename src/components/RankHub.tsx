// Rank v1.2 — Founders Season / Arena Ladder (Matches Home tab soft light Duolingo theme!)
// - Fixed 3-cup selector bar: Friends (left) · Global (center) · Divisions (right) — zero rotation!
// - Uses exact Home .tactile-25d surfaces (crisp 1px border + soft 3px lip, zero heavy dark blocks!)
// - Bright light pastel colors only (Sky #1CB0F6, Green #58CC02, Gold #FFC800, Purple #CE82FF)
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
  {
    badgeBg: string;
    badgeBorder: string;
    badgeText: string;
    barBg: string;
    cardBg: string;
    cardBorder: string;
    cardLip: string;
    accentText: string;
    tagline: string;
  }
> = {
  Bronze: {
    badgeBg: '#FFF7ED',
    badgeBorder: '#FED7AA',
    badgeText: '#C2410C',
    barBg: '#F5A642',
    cardBg: '#FFFBF5',
    cardBorder: '#FED7AA',
    cardLip: '#FDBA74',
    accentText: '#C2410C',
    tagline: 'Entry division for every challenger.',
  },
  Silver: {
    badgeBg: '#F1F5F9',
    badgeBorder: '#CBD5E1',
    badgeText: '#475569',
    barBg: '#94A3B8',
    cardBg: '#F8FAFC',
    cardBorder: '#CBD5E1',
    cardLip: '#CBD5E1',
    accentText: '#475569',
    tagline: 'Consistent match play and clear voice.',
  },
  Gold: {
    badgeBg: '#FFFBEB',
    badgeBorder: '#FDE68A',
    badgeText: '#B45309',
    barBg: '#FFC800',
    cardBg: '#FFFDF0',
    cardBorder: '#FDE68A',
    cardLip: '#F5B400',
    accentText: '#B45309',
    tagline: 'Strong questions and confident answers.',
  },
  Platinum: {
    badgeBg: '#ECFEFF',
    badgeBorder: '#A5F3FC',
    badgeText: '#0E7490',
    barBg: '#22D3EE',
    cardBg: '#F2FEFF',
    cardBorder: '#A5F3FC',
    cardLip: '#67E8F9',
    accentText: '#0E7490',
    tagline: 'Sharp control across live Arena rounds.',
  },
  Diamond: {
    badgeBg: '#F0FAFF',
    badgeBorder: '#7DD3FC',
    badgeText: '#0284C7',
    barBg: '#1CB0F6',
    cardBg: '#F0FAFF',
    cardBorder: '#7DD3FC',
    cardLip: '#38BDF8',
    accentText: '#0284C7',
    tagline: 'Top Arena standing on Founders Season.',
  },
};

function formatDivisionRange(minSp: number, maxSp: number | null): string {
  if (maxSp === null) return `${minSp.toLocaleString()}+ SP`;
  return `${minSp.toLocaleString()}–${maxSp.toLocaleString()} SP`;
}

function SoftProgressBar({
  pct,
  color,
  reducedMotion,
}: {
  pct: number;
  color: string;
  reducedMotion: boolean;
}) {
  const clamped = Math.max(6, Math.min(100, Math.round(pct)));
  return (
    <div className="h-3.5 w-full rounded-full bg-[#EDF1F5] overflow-hidden p-[2px]">
      <m.div
        initial={{ width: reducedMotion ? `${clamped}%` : '6%' }}
        animate={{ width: `${clamped}%` }}
        transition={
          reducedMotion
            ? { duration: 0.1 }
            : { type: 'spring', stiffness: 170, damping: 24 }
        }
        className="relative h-full rounded-full"
        style={{ backgroundColor: color }}
      >
        <span
          aria-hidden="true"
          className="absolute top-[2px] left-1.5 right-1.5 h-[3px] rounded-full bg-white/50 pointer-events-none"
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
    const bg = isFirst ? '#FFFDF0' : isSecond ? '#F8FAFC' : '#FFFBF5';
    const border = isFirst ? '#FDE68A' : isSecond ? '#CBD5E1' : '#FED7AA';
    const lip = isFirst ? '#F5B400' : isSecond ? '#CBD5E1' : '#FDBA74';
    const medalBg = isFirst ? '#FEF3C7' : isSecond ? '#E2E8F0' : '#FFEDD5';
    const medalText = isFirst ? '#B45309' : isSecond ? '#475569' : '#C2410C';

    return (
      <div
        key={`podium-${position}`}
        className={`tactile-25d min-w-0 rounded-[20px] px-2 flex flex-col items-center text-center ${
          isFirst ? 'pt-3.5 pb-3 -mt-2' : 'pt-2.5 pb-2.5 mt-2'
        } ${entry.isMe ? 'ring-2 ring-[#1CB0F6]/40' : ''}`}
        style={{
          backgroundColor: bg,
          borderColor: border,
          ['--lip-color' as string]: lip,
        }}
      >
        <div
          className="mb-1.5 px-2 py-0.5 rounded-full text-[10px] font-black inline-flex items-center gap-0.5 num-tabular"
          style={{ backgroundColor: medalBg, color: medalText }}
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
        <p className="mt-1.5 w-full min-w-0 truncate text-[11.5px] font-extrabold text-[#3C3C3C]">
          {entry.isMe ? 'You' : entry.displayName}
        </p>
        <p className="mt-0.5 text-[11.5px] font-black text-[#1899D6] num-tabular whitespace-nowrap">
          {entry.sp.toLocaleString()} SP
        </p>
        <p className="text-[9.5px] font-bold text-[#777777] truncate w-full">
          {entry.rankTier}
        </p>
      </div>
    );
  };

  const renderMyRankCard = () => (
    <section
      className="tactile-25d rounded-[22px] p-4 space-y-3"
      style={{ ['--lip-color' as string]: '#DCE4EC' }}
    >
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
              <span
                className="px-2 py-0.5 rounded-full border text-[10.5px] font-extrabold leading-none"
                style={{
                  backgroundColor: myTierStyle.badgeBg,
                  borderColor: myTierStyle.badgeBorder,
                  color: myTierStyle.badgeText,
                }}
              >
                {myTier}
              </span>
              <span className="text-[11px] font-bold text-[#777777] num-tabular">
                {isUnranked ? 'Unranked' : myRank ? `#${myRank}` : 'Unranked'}
              </span>
            </div>
            <p className="text-[21px] font-black text-[#3C3C3C] leading-none num-tabular">
              {mySp.toLocaleString()}{' '}
              <span className="text-[12px] font-black text-[#58CC02]">SP</span>
            </p>
          </div>
        </div>

        {myBand !== null && (
          <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 py-1.5 text-center shrink-0">
            <p className="text-[9px] font-extrabold uppercase tracking-[0.04em] text-[#777777]">
              Est. Band
            </p>
            <p className="text-[14px] font-black text-[#3C3C3C] num-tabular leading-tight">
              {myBand.toFixed(1)}
            </p>
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <SoftProgressBar
          pct={progress.pct}
          color={myTierStyle.barBg}
          reducedMotion={prefersReducedMotion}
        />
        <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-[#777777] num-tabular">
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
    <div className="space-y-3">
      {renderMyRankCard()}

      {error && (
        <div
          className="tactile-25d rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12px] font-bold text-[#B45309]"
          style={{
            backgroundColor: '#FFFBEB',
            borderColor: '#FDE68A',
            ['--lip-color' as string]: '#FCD34D',
          }}
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => loadScope(scope, true)}
            className="px-2.5 py-1 rounded-full bg-white border border-[#FDE68A] text-[11px] font-extrabold shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      <section
        className="tactile-25d rounded-[22px] p-4 space-y-3.5"
        style={{ ['--lip-color' as string]: '#DCE4EC' }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-[10.5px] font-extrabold uppercase tracking-[0.06em] text-[#777777]">
            <Shield className="w-3.5 h-3.5 text-[#1CB0F6]" strokeWidth={2.2} />
            <span>{scope === 'friends' ? 'Friends Standings' : 'Global Top 50'}</span>
          </div>
          {data && data.scope === scope && (
            <span className="text-[10.5px] font-bold text-[#94A3B8] num-tabular">
              {data.totalRanked} active
            </span>
          )}
        </div>

        {loading && entries.length === 0 ? (
          <div className="space-y-2 py-1">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-12 rounded-2xl bg-[#F8FAFC] border border-[#F1F5F9]" />
            ))}
          </div>
        ) : scope === 'friends' && (data?.activeFriendsCount ?? 0) === 0 ? (
          <div className="py-6 text-center space-y-3">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-[#F0FAFF] border border-[#BAE6FD] flex items-center justify-center text-[#1CB0F6]">
              <Users className="w-6 h-6" strokeWidth={2} />
            </div>
            <div className="space-y-1 max-w-xs mx-auto">
              <p className="text-[14.5px] font-black text-[#3C3C3C]">No active friends yet</p>
              <p className="text-[12.5px] font-medium text-[#777777] leading-relaxed">
                Challenge a friend in VoxDuel or EchoArena to compare Season Points side by side.
              </p>
            </div>
            {onOpenGames && (
              <button
                type="button"
                onClick={onOpenGames}
                className="tactile-25d tactile-25d-interactive h-10 px-6 rounded-2xl bg-[#1CB0F6] border-[#1899D6] text-white text-[12.5px] font-black inline-flex items-center gap-1.5"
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
          <div className="py-6 text-center space-y-3">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] flex items-center justify-center text-[#E5A400]">
              <Trophy className="w-6 h-6" strokeWidth={2} />
            </div>
            <div className="space-y-1 max-w-xs mx-auto">
              <p className="text-[14.5px] font-black text-[#3C3C3C]">Standings are open</p>
              <p className="text-[12.5px] font-medium text-[#777777]">
                Complete your first match to claim a spot on the Founders Season ladder.
              </p>
            </div>
            {onOpenGames && (
              <button
                type="button"
                onClick={onOpenGames}
                className="tactile-25d tactile-25d-interactive h-10 px-6 rounded-2xl text-white text-[12.5px] font-black inline-flex items-center gap-1.5"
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
          <>
            {/* Fixed soft Top 3 Podium (#2 left, #1 center, #3 right) */}
            {podiumEntries.length > 0 && (
              <div className="grid grid-cols-3 items-end gap-2 pt-2">
                {renderPodiumSlot(podiumEntries[1], 2)}
                {renderPodiumSlot(podiumEntries[0], 1)}
                {renderPodiumSlot(podiumEntries[2], 3)}
              </div>
            )}

            {/* Clean flat-airy rows #4 -> #50 matching Home aesthetic */}
            {restEntries.length > 0 && (
              <div className="divide-y divide-[#F1F5F9] border-t border-[#E2E8F0]">
                {restEntries.map((entry) => (
                  <div
                    key={`row-${entry.rank}`}
                    className={`py-2.5 px-2.5 flex items-center justify-between gap-2.5 rounded-xl ${
                      entry.isMe ? 'bg-[#F0FAFF] ring-1 ring-[#BAE6FD]' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="w-6 text-center text-[12px] font-black text-[#94A3B8] num-tabular shrink-0">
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
                        <p className="text-[13px] font-extrabold text-[#3C3C3C] truncate">
                          {entry.isMe ? 'You' : entry.displayName}
                        </p>
                        <p className="text-[10.5px] font-bold text-[#777777] num-tabular">
                          {entry.rankTier} · {entry.wins}W
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0 num-tabular">
                      <p className="text-[13px] font-black text-[#3C3C3C]">
                        {entry.sp.toLocaleString()}
                      </p>
                      <p className="text-[9.5px] font-black text-[#58CC02]">SP</p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Pinned My Rank Bar when ranked outside Top 50 */}
            {showPinnedMyRow && data?.myEntry && (
              <div className="pt-2 border-t border-[#E2E8F0]">
                <div className="rounded-2xl bg-[#F0FAFF] border border-[#BAE6FD] px-3 py-2.5 flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-[12px] font-black text-[#1899D6] num-tabular shrink-0">
                      #{data.myEntry.rank}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13px] font-extrabold text-[#3C3C3C] truncate">You</p>
                      <p className="text-[10.5px] font-bold text-[#64748B] num-tabular">
                        {data.myEntry.rankTier} · {data.myEntry.wins}W
                      </p>
                    </div>
                  </div>
                  <p className="text-[13px] font-black text-[#1899D6] num-tabular shrink-0">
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
    <section className="space-y-2.5">
      <div
        className="tactile-25d rounded-[22px] p-4 space-y-1"
        style={{ ['--lip-color' as string]: '#DCE4EC' }}
      >
        <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.06em] text-[#777777]">
          <Award className="w-4 h-4 text-[#CE82FF]" strokeWidth={2.2} />
          <span>Arena Divisions</span>
        </div>
        <p className="text-[12.5px] font-medium text-[#777777]">
          Climb through five soft divisions with Season Points from live matches.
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
              className="tactile-25d rounded-[20px] p-3.5 space-y-2.5"
              style={{
                backgroundColor: isCurrent ? style.cardBg : '#FFFFFF',
                borderColor: isCurrent ? style.cardBorder : '#E2E8F0',
                ['--lip-color' as string]: isCurrent ? style.cardLip : '#E2E8F0',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: style.badgeBg,
                      borderColor: style.badgeBorder,
                      color: style.badgeText,
                    }}
                  >
                    {div.id === 'Diamond' ? (
                      <Crown className="w-4 h-4" strokeWidth={2.2} />
                    ) : isCleared ? (
                      <CheckCircle2 className="w-4 h-4 text-[#58CC02]" strokeWidth={2.3} />
                    ) : (
                      <Shield className="w-4 h-4" strokeWidth={2.1} />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h2 className="text-[14.5px] font-black text-[#3C3C3C] leading-tight">
                        {div.id}
                      </h2>
                      {isCurrent && (
                        <span
                          className="px-2 py-0.5 rounded-full text-white text-[9.5px] font-black uppercase tracking-wide leading-none"
                          style={{ backgroundColor: '#1CB0F6' }}
                        >
                          Current
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-semibold text-[#777777] truncate">
                      {style.tagline}
                    </p>
                  </div>
                </div>
                <span
                  className="text-[11px] font-black num-tabular whitespace-nowrap shrink-0"
                  style={{ color: style.accentText }}
                >
                  {formatDivisionRange(div.minSp, div.maxSp)}
                </span>
              </div>

              {isCurrent && (
                <div className="space-y-1 pt-0.5">
                  <SoftProgressBar
                    pct={progress.pct}
                    color={style.barBg}
                    reducedMotion={prefersReducedMotion}
                  />
                  <div className="flex items-center justify-between text-[11px] font-bold text-[#777777] num-tabular">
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
    <div className="max-w-lg mx-auto px-4 pt-4 pb-28 space-y-3.5">
      {/* Clean Light Header matching Home */}
      <header className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="eyebrow-track text-[#1CB0F6]">
            {data?.seasonLabel || 'Founders Season'}
          </p>
          <h1 className="text-[22px] font-black text-[#3C3C3C] tracking-[-0.02em] leading-tight">
            {data?.ladderTitle || 'Arena Ladder'}
          </h1>
        </div>
        {activeTab !== 'divisions' && (
          <button
            type="button"
            onClick={() => loadScope(activeTab, true)}
            aria-label="Refresh standings"
            className="tactile-25d tactile-25d-interactive w-9 h-9 rounded-full flex items-center justify-center text-[#64748B] shrink-0"
            style={{ ['--lip-color' as string]: '#DCE4EC' }}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} strokeWidth={2.2} />
          </button>
        )}
      </header>

      {/* Fixed 3-Cup Selector Bar (Friends · Global · Divisions) */}
      <TrophyTriangleCarousel
        activeTab={activeTab}
        onChangeTab={handleTabChange}
        rankTier={myTier}
        isUnranked={isUnranked}
      />

      {/* Smooth directional content swap */}
      <AnimatePresence mode="wait" initial={false}>
        <m.div
          key={activeTab}
          initial={
            prefersReducedMotion
              ? { opacity: 0 }
              : { opacity: 0, x: direction * 12 }
          }
          animate={{ opacity: 1, x: 0 }}
          exit={
            prefersReducedMotion
              ? { opacity: 0 }
              : { opacity: 0, x: direction * -12 }
          }
          transition={{ duration: prefersReducedMotion ? 0.1 : 0.16, ease: [0.22, 1, 0.36, 1] }}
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
