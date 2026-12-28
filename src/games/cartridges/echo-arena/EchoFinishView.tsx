// EchoArena Final Podium View (390×844 · RoomLobbyView hairline 1px style · ZERO 3D · ZERO backdrop-blur · ZERO emojis)
// Block 1: Title + ranked standings using EchoProfileBannerRow (#1..#4 ONLY in Squad, clean banner in Solo)
// Block 2: Horizontal divide-x reward strip (aligned Coins | XP | Bonus) + structured FOCUS NEXT pill
// Block 3: Inline Save X focus words right beneath Rewards (eliminates dead gap) + clean Done | Play Again bar
import React, { useMemo, useState } from 'react';
import { BookmarkPlus, Check, PlayCircle, RotateCcw, Sparkles, Trophy } from 'lucide-react';
import { haptics } from '../../../services/tgServerless';
import { readTicketWalletCache } from '../../../services/ticketClient';
import { isLiveAdsConfigured, runRewardedAdWaterfall } from '../../../services/adWaterfall';
import { EchoProfileBannerRow } from './EchoProfileBannerRow';
import type { EchoPlayerState, EchoSettlementOutcome } from './types';

interface EchoFinishViewProps {
  players: EchoPlayerState[];
  currentUserId: string;
  matchId?: string;
  totalRounds: number;
  isSoloMode: boolean;
  settlement: EchoSettlementOutcome | null;
  settling: boolean;
  axesAvg: { words: number; stress: number; rhythm: number };
  gradedRounds: number;
  missedWords: string[];
  coachWrapUp?: { summary: string; drillTip: string } | null;
  onSaveMissedWords: (words: string[]) => number;
  onCoinsDoubled?: (addedCoins: number, totalCoins?: number) => void;
  onRetrySettlement?: () => void;
  onRematch?: () => void;
  onExit: () => void;
}

export function EchoFinishView({
  players,
  currentUserId,
  matchId,
  totalRounds,
  isSoloMode,
  settlement,
  settling,
  axesAvg,
  gradedRounds,
  missedWords,
  coachWrapUp = null,
  onSaveMissedWords,
  onCoinsDoubled,
  onRetrySettlement,
  onRematch,
  onExit,
}: EchoFinishViewProps) {
  const [savedWords, setSavedWords] = useState(false);
  const [doubling, setDoubling] = useState(false);
  const [doubledCoins, setDoubledCoins] = useState(0);
  const [doubleNotice, setDoubleNotice] = useState<string | null>(null);
  const walletCache = useMemo(() => readTicketWalletCache(), [doubledCoins]);
  const walletSnap = walletCache.wallet;
  const adsMode = walletCache.adsMode || 'off';
  const showDoubleCoinsBtn = Boolean(
    isLiveAdsConfigured(adsMode) &&
      !walletSnap.isPro &&
      walletSnap.adsRemainingToday > 0 &&
      walletSnap.adCooldownSecLeft <= 0 &&
      matchId &&
      settlement?.ok &&
      settlement.tokensAwarded > 0 &&
      doubledCoins === 0
  );

  const handleWatchAdDoubleCoins = async () => {
    if (doubling || !matchId || !settlement?.tokensAwarded) return;
    haptics.tap('medium');
    setDoubling(true);
    setDoubleNotice(null);
    try {
      const res = await runRewardedAdWaterfall({
        userId: currentUserId,
        rewardType: 'double_coins',
        matchId,
        adsMode,
        isAcademicPro: walletSnap.isPro,
      });
      if (res.ok && res.coinsAdded) {
        haptics.success();
        setDoubledCoins(res.coinsAdded);
        setDoubleNotice(`+${res.coinsAdded} Bonus Coins added!`);
        onCoinsDoubled?.(res.coinsAdded, res.totalCoins);
      } else {
        setDoubleNotice(res.message);
      }
    } finally {
      setDoubling(false);
    }
  };

  const ranked = useMemo(() => {
    const source = isSoloMode
      ? players.filter((p) => p.userId === currentUserId)
      : players;
    const list = [...source].map((p) => {
      const denom = Math.max(1, p.gradedCount || 0);
      const wordAcc = p.gradedCount && p.wordAccSum !== undefined ? Math.round(p.wordAccSum / denom) : 0;
      return { p, wordAcc };
    });
    list.sort((a, b) => {
      if (b.p.totalScore !== a.p.totalScore) return b.p.totalScore - a.p.totalScore;
      if (b.wordAcc !== a.wordAcc) return b.wordAcc - a.wordAcc;
      return a.p.displayName.localeCompare(b.p.displayName);
    });
    let prevScore = -1;
    let prevAcc = -1;
    let prevRank = 1;
    return list.map((item, idx) => {
      const rank =
        idx > 0 && item.p.totalScore === prevScore && item.wordAcc === prevAcc ? prevRank : idx + 1;
      prevScore = item.p.totalScore;
      prevAcc = item.wordAcc;
      prevRank = rank;
      return { ...item, rank };
    });
  }, [players, isSoloMode, currentUserId]);

  const showRankBadges = !isSoloMode && ranked.length >= 2;
  const myRow = ranked.find((r) => r.p.userId === currentUserId);
  const iWon = showRankBadges && myRow?.rank === 1;
  const uniqueMissed = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of missedWords) {
      const clean = raw.toLowerCase().replace(/[^a-z'-]/g, '').trim();
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      out.push(clean);
      if (out.length >= 8) break;
    }
    return out;
  }, [missedWords]);

  const guidanceLine = useMemo(() => {
    if (settlement?.guidanceMessage) return settlement.guidanceMessage;
    if (gradedRounds <= 0) return 'Speak clearly after the tone to unlock feedback.';
    if (axesAvg.words >= 80 && axesAvg.stress >= 80 && axesAvg.rhythm >= 80) {
      return 'Strong pronunciation — ready for Pro!';
    }
    const items = [
      { label: 'Words', val: axesAvg.words },
      { label: 'Stress', val: axesAvg.stress },
      { label: 'Rhythm', val: axesAvg.rhythm },
    ].sort((a, b) => a.val - b.val);
    return `Focus next: ${items[0].label}`;
  }, [settlement?.guidanceMessage, gradedRounds, axesAvg]);

  const focusSkillMatch = guidanceLine.match(/^Focus next:\s*(.+)$/i);
  const focusSkillPill = focusSkillMatch ? focusSkillMatch[1].trim() : null;

  const handleSaveWords = () => {
    if (savedWords || uniqueMissed.length === 0) return;
    onSaveMissedWords(uniqueMissed);
    setSavedWords(true);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
      <div className="flex-1 min-h-0 overflow-y-auto space-y-3 pr-0.5">
        {/* Block 1: Result Header + Framed Banner Standings */}
        <section className="rounded-3xl bg-white border border-slate-200/80 p-3.5 space-y-3 overflow-visible">
          <div className="text-center space-y-1">
            <div className="w-11 h-11 rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] mx-auto flex items-center justify-center">
              <Trophy className="w-5 h-5 text-[#D97706]" strokeWidth={2} />
            </div>
            <h2 className="text-[19px] font-bold text-[#0F172A] tracking-tight">
              {isSoloMode ? 'Session Complete' : iWon ? 'First Place' : 'Match Complete'}
            </h2>
            <p className="text-[11.5px] font-medium text-[#64748B] num-tabular">
              {totalRounds} {totalRounds === 1 ? 'round' : 'rounds'} completed
            </p>
          </div>

          <div className="space-y-2 overflow-visible">
            {ranked.map(({ p, rank }) => {
              const isMe = p.userId === currentUserId;
              const avg = totalRounds > 0 ? Math.round(p.totalScore / totalRounds) : 0;
              return (
                <EchoProfileBannerRow
                  key={p.userId}
                  player={p}
                  isMe={isMe}
                  compact={false}
                  title={isMe ? 'You' : p.displayName.split(' ')[0]}
                  subLabel={`Avg ${avg} pts / round`}
                  leading={
                    showRankBadges ? (
                      rank === 1 ? (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#FFFBEB] border border-[#FDE68A] text-[#B45309] text-[10px] font-bold num-tabular">
                          #1
                        </span>
                      ) : (
                        <span className="w-6 text-center text-[11.5px] font-bold num-tabular">
                          #{rank}
                        </span>
                      )
                    ) : undefined
                  }
                  trailing={
                    <span className="inline-flex items-baseline gap-0.5 px-2.5 py-1 rounded-full bg-white/95 border border-slate-200/80 text-[13.5px] font-bold text-[#0F172A] num-tabular">
                      <span>{p.totalScore}</span>
                      <span className="text-[9.5px] font-medium text-[#64748B]">pts</span>
                    </span>
                  }
                />
              );
            })}
          </div>
        </section>

        {/* Block 2: Horizontal Reward Strip (equal vertical alignment) + Structured FOCUS NEXT */}
        <section className="rounded-3xl bg-white border border-slate-200/80 overflow-hidden">
          <div className="grid grid-cols-3 divide-x divide-slate-200/80 py-3 text-center">
            <div className="px-2">
              <div className="h-7 flex items-center justify-center">
                <p className="text-[15.5px] font-bold text-[#0F172A] num-tabular leading-none">
                  {settling
                    ? '...'
                    : settlement
                    ? `+${settlement.tokensAwarded + doubledCoins}`
                    : '--'}
                </p>
              </div>
              <p className="text-[10.5px] font-medium text-[#64748B] mt-0.5">Coins</p>
            </div>
            <div className="px-2">
              <div className="h-7 flex items-center justify-center">
                <p className="text-[15.5px] font-bold text-[#0F172A] num-tabular leading-none">
                  {settling ? '...' : settlement ? `+${settlement.xpAwarded}` : '--'}
                </p>
              </div>
              <p className="text-[10.5px] font-medium text-[#64748B] mt-0.5">XP</p>
            </div>
            <div className="px-2 min-w-0">
              <div className="h-7 flex items-center justify-center">
                <p
                  className={`text-[12px] font-bold leading-tight truncate ${
                    settlement && !settlement.ok ? 'text-[#B91C1C]' : 'text-[#0F766E]'
                  }`}
                >
                  {settling ? 'Settling...' : settlement?.bonusLabel || (isSoloMode ? 'Solo' : 'Standard')}
                </p>
              </div>
              <p className="text-[10.5px] font-medium text-[#64748B] mt-0.5">
                {settlement && !settlement.ok ? 'Error' : 'Bonus'}
              </p>
            </div>
          </div>
          <div className="border-t border-slate-100 px-4 py-2.5 bg-[#F8FAFC] flex flex-col items-center gap-2">
            {focusSkillPill ? (
              <div className="inline-flex items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                  Focus Next
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200/80 text-[11.5px] font-semibold text-[#0F766E]">
                  {focusSkillPill}
                </span>
              </div>
            ) : (
              <p className="text-[12px] font-medium text-[#334155] text-center">{guidanceLine}</p>
            )}
            {settlement && !settlement.ok && !settling && onRetrySettlement && (
              <button
                type="button"
                onClick={onRetrySettlement}
                className="h-8 px-3.5 rounded-full bg-white border border-[#FCA5A5] text-[#B91C1C] text-[11.5px] font-semibold inline-flex items-center gap-1.5 active:scale-[0.98] transition-transform"
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={2.2} />
                <span>Retry Settlement</span>
              </button>
            )}
          </div>
        </section>

        {/* Match-End Coach Wrap-Up (tiny text summary) */}
        {coachWrapUp?.summary && (
          <section className="rounded-2xl bg-white border border-slate-200/80 px-3.5 py-2.5 space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-[#0F766E]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Coach Wrap-Up</span>
            </div>
            <p className="text-[12px] font-semibold text-[#0F172A] leading-snug">
              {coachWrapUp.summary}
            </p>
            {coachWrapUp.drillTip && (
              <p className="text-[11px] font-medium text-[#64748B] leading-snug">
                {coachWrapUp.drillTip}
              </p>
            )}
          </section>
        )}

        {/* Optional Non-Intrusive Opt-In 2x Match Coins Rewarded Ad */}
        {showDoubleCoinsBtn && (
          <button
            type="button"
            disabled={doubling}
            onClick={handleWatchAdDoubleCoins}
            className="w-full h-11 rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] text-[12.5px] font-black inline-flex items-center justify-center gap-2 transition-transform active:scale-[0.98]"
          >
            <PlayCircle className="w-4 h-4 text-[#D97706]" strokeWidth={2.2} />
            <span>
              {doubling
                ? 'Loading Ad...'
                : `Watch Ad for 2x Match Coins (+${settlement?.tokensAwarded || 0})`}
            </span>
          </button>
        )}
        {doubleNotice && (
          <p className="text-center text-[11.5px] font-bold text-[#0F766E]">{doubleNotice}</p>
        )}

        {/* Inline Save Focus Words right beneath summary (closes dead center gap) */}
        {uniqueMissed.length > 0 && (
          <button
            type="button"
            disabled={savedWords}
            onClick={handleSaveWords}
            className={`w-full h-11 rounded-2xl border text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition-transform active:scale-[0.98] ${
              savedWords
                ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                : 'bg-teal-50/60 border-teal-200 text-[#0F766E]'
            }`}
          >
            {savedWords ? (
              <>
                <Check className="w-4 h-4" strokeWidth={2.2} />
                <span>Saved to Vocabulary</span>
              </>
            ) : (
              <>
                <BookmarkPlus className="w-4 h-4" strokeWidth={2} />
                <span>Save {uniqueMissed.length} focus words</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Pinned Clean Bottom Action Bar: Done | Play Again ONLY */}
      <section className="shrink-0 sticky bottom-0 pt-1 pb-[calc(env(safe-area-inset-bottom)+8px)]">
        <div className={`grid gap-2.5 ${onRematch ? 'grid-cols-2' : 'grid-cols-1'}`}>
          <button
            type="button"
            onClick={onExit}
            className="h-11 rounded-2xl bg-white border border-slate-200/80 text-[#334155] text-[13px] font-semibold active:scale-[0.98] transition-transform"
          >
            Done
          </button>
          {onRematch && (
            <button
              type="button"
              onClick={onRematch}
              className="h-11 rounded-2xl bg-[#0F8B7D] hover:bg-[#0D7A6D] text-white text-[13px] font-bold uppercase tracking-wide inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
            >
              <RotateCcw className="w-4 h-4" strokeWidth={2.2} />
              <span>Play Again</span>
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
