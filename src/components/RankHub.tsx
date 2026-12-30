// Rank v1 — Luminous Slate Founders Season / Arena Ladder
// - Strictly SP-based competitive standings (Global Top 50 + Friends)
// - Separate private Est. Band readout on your own card only (never mixed into ranking)
// - Zero backdrop-blur, zero emojis (Lucide icons only), zero XP labels, zero dev/AI copy
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  ChevronDown,
  ChevronUp,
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

const TIER_STYLES: Record<RankTier, { badge: string; bar: string; card: string }> = {
  Bronze: {
    badge: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]',
    bar: 'bg-[#D97706]',
    card: 'bg-[#FEF3C7]/45 border-[#FDE68A] text-[#92400E]',
  },
  Silver: {
    badge: 'bg-[#F1F5F9] text-[#334155] border-[#CBD5E1]',
    bar: 'bg-[#64748B]',
    card: 'bg-[#F1F5F9] border-[#CBD5E1] text-[#334155]',
  },
  Gold: {
    badge: 'bg-[#FFFBEB] text-[#A16207] border-[#FCD34D]',
    bar: 'bg-[#F59E0B]',
    card: 'bg-[#FFFBEB] border-[#FCD34D] text-[#A16207]',
  },
  Platinum: {
    badge: 'bg-[#ECFEFF] text-[#0E7490] border-[#A5F3FC]',
    bar: 'bg-[#0891B2]',
    card: 'bg-[#ECFEFF] border-[#A5F3FC] text-[#0E7490]',
  },
  Diamond: {
    badge: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#93C5FD]',
    bar: 'bg-[#2563EB]',
    card: 'bg-[#EFF6FF] border-[#93C5FD] text-[#1D4ED8]',
  },
};

function formatDivisionRange(minSp: number, maxSp: number | null): string {
  if (maxSp === null) return `${minSp.toLocaleString()}+ SP`;
  return `${minSp.toLocaleString()}–${maxSp.toLocaleString()} SP`;
}

export function RankHub({ currentUser, onOpenGames }: RankHubProps) {
  const [scope, setScope] = useState<LeaderboardScope>('global');
  const [data, setData] = useState<LeaderboardPayload | null>(() => readCachedLeaderboard('global'));
  const [loading, setLoading] = useState<boolean>(() => !readCachedLeaderboard('global'));
  const [error, setError] = useState<string | null>(null);
  const [divisionsOpen, setDivisionsOpen] = useState(false);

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
    loadScope(scope, false);
  }, [scope, loadScope]);

  const mySp = data?.myEntry?.sp ?? Math.max(0, Math.round(Number(currentUser?.sp || 0)));
  const myTier: RankTier = data?.myEntry?.rankTier || computeRankTier(mySp);
  const myTierStyle = TIER_STYLES[myTier];
  const progress = computeRankProgress(mySp);
  const myRank = data?.myEntry?.rank ?? null;
  const isUnranked = data ? data.myEntry.unranked : mySp <= 0;
  const myBand = data?.myEntry?.estimatedBand ?? null;

  const entries = data?.topEntries || [];
  const podiumEntries = entries.slice(0, 3);
  const restEntries = entries.slice(3);
  const myEntryInTop50 = entries.some((e) => e.isMe);
  const showPinnedMyRow = Boolean(!isUnranked && myRank && myRank > 50 && !myEntryInTop50);

  const renderPodiumSlot = (entry: PublicRankEntry | undefined, position: 1 | 2 | 3) => {
    if (!entry) return <div className="min-w-0" />;
    const isFirst = position === 1;
    const isSecond = position === 2;
    const pedestalCls = isFirst
      ? 'bg-[#FFFBEB] border-[#FCD34D] pt-4 pb-3 -mt-2'
      : isSecond
      ? 'bg-[#F8FAFC] border-[#CBD5E1] pt-3 pb-2.5 mt-2'
      : 'bg-[#FFF7ED]/70 border-[#FED7AA] pt-3 pb-2.5 mt-2';
    const medalCls = isFirst
      ? 'bg-[#FEF3C7] text-[#B45309] border-[#FCD34D]'
      : isSecond
      ? 'bg-[#E2E8F0] text-[#334155] border-[#CBD5E1]'
      : 'bg-[#FFEDD5] text-[#C2410C] border-[#FDBA74]';

    return (
      <div
        key={`podium-${position}`}
        className={`min-w-0 rounded-2xl border px-2 flex flex-col items-center text-center transition-colors ${pedestalCls} ${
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

  return (
    <div className="max-w-lg mx-auto px-4 pt-4 pb-28 space-y-3.5">
      {/* Header */}
      <header className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-[#0284C7]">
            {data?.seasonLabel || 'Founders Season'}
          </p>
          <h1 className="text-[24px] font-black text-[#0F172A] tracking-[-0.025em] leading-tight">
            {data?.ladderTitle || 'Arena Ladder'}
          </h1>
        </div>
        <button
          type="button"
          onClick={() => loadScope(scope, true)}
          aria-label="Refresh standings"
          className="w-9 h-9 rounded-full bg-white border border-[#E2E8F0] flex items-center justify-center text-[#475569] active:scale-95 shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} strokeWidth={2} />
        </button>
      </header>

      {/* Your Standing Card */}
      <section className="rounded-3xl bg-white border border-[#E2E8F0] p-4 space-y-3.5 shadow-[0_4px_16px_rgba(15,23,42,0.03)]">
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
                <span className={`px-2 py-0.5 rounded-full border text-[10.5px] font-extrabold leading-none ${myTierStyle.badge}`}>
                  {myTier}
                </span>
                <span className="text-[11px] font-bold text-[#64748B] num-tabular">
                  {isUnranked ? 'Unranked' : myRank ? `#${myRank}` : 'Unranked'}
                </span>
              </div>
              <p className="text-[20px] font-black text-[#0F172A] leading-none num-tabular">
                {mySp.toLocaleString()}{' '}
                <span className="text-[12px] font-bold text-[#059669]">SP</span>
              </p>
            </div>
          </div>

          {myBand !== null && (
            <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 py-1.5 text-center shrink-0">
              <p className="text-[9px] font-bold uppercase tracking-[0.04em] text-[#64748B]">
                Est. Band
              </p>
              <p className="text-[14px] font-black text-[#0F172A] num-tabular leading-tight">
                {myBand.toFixed(1)}
              </p>
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="h-[7px] rounded-full bg-[#E2E8F0] overflow-hidden">
            <div
              className={`h-full rounded-full transition-[width] duration-500 ${myTierStyle.bar}`}
              style={{ width: `${Math.max(4, progress.pct)}%` }}
            />
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[#64748B] num-tabular">
            <span>
              {isUnranked
                ? 'Play VoxDuel or EchoArena to enter the ladder.'
                : progress.nextTier
                ? `${mySp.toLocaleString()} / ${progress.ceilXp.toLocaleString()} SP to ${progress.nextTier}`
                : `${mySp.toLocaleString()} SP · Top Division`}
            </span>
            {!isUnranked && (
              <span className="shrink-0 font-semibold text-[#475569]">
                {data?.myEntry?.wins ?? 0}W
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Global | Friends Switcher */}
      <div
        role="tablist"
        aria-label="Standings scope"
        className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-[#F1F5F9] border border-[#E2E8F0]"
      >
        {(
          [
            { id: 'global' as const, label: 'Global', icon: Trophy },
            { id: 'friends' as const, label: 'Friends', icon: Users },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = scope === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setScope(tab.id)}
              className={`h-9 rounded-xl text-[12.5px] font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors ${
                active
                  ? 'bg-white text-[#0F172A] shadow-[0_1px_4px_rgba(15,23,42,0.08)]'
                  : 'text-[#64748B] hover:text-[#334155]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" strokeWidth={2.2} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Error Notice */}
      {error && (
        <div className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12px] font-semibold text-[#92400E]">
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

      {/* Leaderboard Surface */}
      <section className="rounded-3xl bg-white border border-[#E2E8F0] p-4 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.06em] text-[#64748B]">
            <Shield className="w-3.5 h-3.5 text-[#0284C7]" strokeWidth={2} />
            <span>{scope === 'friends' ? 'Friends Standings' : 'Global Top 50'}</span>
          </div>
          {data && (
            <span className="text-[10.5px] font-semibold text-[#94A3B8] num-tabular">
              {data.totalRanked} active
            </span>
          )}
        </div>

        {loading && entries.length === 0 ? (
          <div className="space-y-2.5 py-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-12 rounded-2xl bg-[#F8FAFC] border border-[#F1F5F9]" />
            ))}
          </div>
        ) : scope === 'friends' && (data?.activeFriendsCount ?? 0) === 0 ? (
          <div className="py-6 text-center space-y-3">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] flex items-center justify-center text-[#0284C7]">
              <Users className="w-6 h-6" strokeWidth={1.9} />
            </div>
            <div className="space-y-1 max-w-xs mx-auto">
              <p className="text-[14px] font-extrabold text-[#0F172A]">No active friends yet</p>
              <p className="text-[12px] font-medium text-[#64748B] leading-relaxed">
                Challenge a friend in VoxDuel or EchoArena to compare your Season Points side by side.
              </p>
            </div>
            {onOpenGames && (
              <button
                type="button"
                onClick={onOpenGames}
                className="tactile-25d tactile-25d-interactive h-10 px-5 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-[12.5px] font-black inline-flex items-center gap-1.5"
                style={{ ['--lip-color' as string]: '#0284C7' }}
              >
                <Gamepad2 className="w-4 h-4" strokeWidth={2.2} />
                <span>Go to Arena</span>
              </button>
            )}
          </div>
        ) : entries.length === 0 ? (
          <div className="py-6 text-center space-y-3">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] flex items-center justify-center text-[#A16207]">
              <Trophy className="w-6 h-6" strokeWidth={1.9} />
            </div>
            <div className="space-y-1 max-w-xs mx-auto">
              <p className="text-[14px] font-extrabold text-[#0F172A]">Standings are open</p>
              <p className="text-[12px] font-medium text-[#64748B]">
                Complete your first match to claim a spot on the Founders Season ladder.
              </p>
            </div>
            {onOpenGames && (
              <button
                type="button"
                onClick={onOpenGames}
                className="tactile-25d tactile-25d-interactive h-10 px-5 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-[12.5px] font-black inline-flex items-center gap-1.5"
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

            {/* Rows #4 -> #50 */}
            {restEntries.length > 0 && (
              <div className="divide-y divide-[#F1F5F9] border-t border-[#E2E8F0]">
                {restEntries.map((entry) => (
                  <div
                    key={`row-${entry.rank}`}
                    className={`py-2.5 px-2 flex items-center justify-between gap-2.5 rounded-xl ${
                      entry.isMe ? 'bg-[#F0F9FF] ring-1 ring-[#BAE6FD]' : ''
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
                        <p className="text-[10.5px] font-semibold text-[#64748B] num-tabular">
                          {entry.rankTier} · {entry.wins}W
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0 num-tabular">
                      <p className="text-[13px] font-black text-[#0F172A]">
                        {entry.sp.toLocaleString()}
                      </p>
                      <p className="text-[9.5px] font-bold text-[#059669]">SP</p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Pinned My Rank Bar when ranked outside Top 50 */}
            {showPinnedMyRow && data?.myEntry && (
              <div className="pt-2 border-t border-[#E2E8F0]">
                <div className="rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] px-3 py-2.5 flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-[12px] font-black text-[#0284C7] num-tabular shrink-0">
                      #{data.myEntry.rank}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13px] font-extrabold text-[#0F172A] truncate">You</p>
                      <p className="text-[10.5px] font-semibold text-[#475569] num-tabular">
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

      {/* Collapsible Arena Divisions (SP Only) */}
      <section className="rounded-3xl bg-white border border-[#E2E8F0] overflow-hidden">
        <button
          type="button"
          onClick={() => setDivisionsOpen((prev) => !prev)}
          aria-expanded={divisionsOpen}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-2 text-left"
        >
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[#475569]">
            <Award className="w-3.5 h-3.5 text-[#A16207]" strokeWidth={2} />
            <span>Arena Divisions</span>
          </span>
          {divisionsOpen ? (
            <ChevronUp className="w-4 h-4 text-[#64748B]" strokeWidth={2} />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#64748B]" strokeWidth={2} />
          )}
        </button>

        {divisionsOpen && (
          <div className="px-4 pb-4 grid grid-cols-2 gap-2 border-t border-[#F1F5F9] pt-3">
            {(data?.divisions || RANK_DIVISIONS).map((div) => (
              <div
                key={div.id}
                className={`rounded-2xl border px-3 py-2 flex items-center justify-between gap-2 ${
                  TIER_STYLES[div.id].card
                } ${div.id === myTier ? 'ring-2 ring-[#0EA5E9]/40' : ''}`}
              >
                <span className="text-[12px] font-extrabold">{div.id}</span>
                <span className="text-[10px] font-bold opacity-85 num-tabular whitespace-nowrap">
                  {formatDivisionRange(div.minSp, div.maxSp)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
