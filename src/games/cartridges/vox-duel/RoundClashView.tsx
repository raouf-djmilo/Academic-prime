// High-Craft Light Liquid Glass Round Clash Winner Screen (Revision 26 Step 4)
// Shown identically to both players for 5s (or until Continue) between 1v1 rounds.
// Zero emojis — thin Lucide icons only.
import React, { useMemo } from 'react';
import { m, useReducedMotion } from 'framer-motion';
import { ArrowRight, Clock, Crown, Mic, PenLine, Scale } from 'lucide-react';
import { PlayerAvatar } from '../../ui/PlayerAvatar';
import { resolveRoundClashWinner } from './lockstepFsm';
import type { GameParticipant } from '../../core/types';
import type { VoxRoundScore } from './types';

interface RoundClashViewProps {
  round: number;
  totalRounds: number;
  topicTitle: string;
  roundScore: VoxRoundScore;
  asker: GameParticipant | null;
  answerer: GameParticipant | null;
  currentUserId: string;
  myTotal: number;
  oppTotal: number;
  oppName: string;
  countdownSec: number | null;
  continueLabel: string;
  onContinue: () => void;
}

export function RoundClashView({
  round,
  totalRounds,
  topicTitle,
  roundScore,
  asker,
  answerer,
  currentUserId,
  myTotal,
  oppTotal,
  oppName,
  countdownSec,
  continueLabel,
  onContinue,
}: RoundClashViewProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());

  const outcome = useMemo(
    () => resolveRoundClashWinner(roundScore),
    [roundScore]
  );

  const askerWon = !outcome.isTie && outcome.winnerUserId === roundScore.askerUserId;
  const answererWon = !outcome.isTie && outcome.winnerUserId === roundScore.answererUserId;

  const winnerDisplayName = useMemo(() => {
    if (outcome.isTie) return null;
    if (outcome.winnerUserId === currentUserId) return 'You';
    if (outcome.winnerUserId === asker?.userId) return asker?.displayName || 'Opponent';
    if (outcome.winnerUserId === answerer?.userId) return answerer?.displayName || 'Opponent';
    return 'Opponent';
  }, [outcome, currentUserId, asker, answerer]);

  const headline = outcome.isTie
    ? `Round ${round} Tied`
    : winnerDisplayName === 'You'
    ? `You Take Round ${round}`
    : `${winnerDisplayName} Takes Round ${round}`;

  const oppShort = (oppName || 'Opponent').trim().split(/\s+/)[0] || 'Opp';

  return (
    <section className="flex flex-col gap-3 pt-2 pb-2">
      <m.div
        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 10 }}
        animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
        exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: -8 }}
        transition={
          prefersReducedMotion
            ? { duration: 0.2 }
            : { type: 'spring', stiffness: 380, damping: 28 }
        }
        className="rounded-[28px] bg-white/92 backdrop-blur-xl border border-slate-900/10 shadow-[0_18px_48px_rgba(15,23,42,0.08)] p-4 space-y-4 text-center"
      >
        {/* Header Badge */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-center gap-1.5 flex-wrap">
            <span className="h-6 px-2.5 rounded-full bg-[#E0F2FE] border border-[#7DD3FC] text-[#0369A1] text-[10px] font-black uppercase tracking-widest inline-flex items-center num-tabular">
              Round {round} of {totalRounds} Complete
            </span>
            {typeof countdownSec === 'number' && countdownSec > 0 && (
              <span className="h-6 px-2 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[#475569] text-[10px] font-black inline-flex items-center gap-1 num-tabular">
                <Clock className="w-3 h-3" />
                <span>{countdownSec}s</span>
              </span>
            )}
          </div>
          <p className="text-[11px] font-bold text-[#64748B] truncate">{topicTitle}</p>
          <div className="flex items-center justify-center gap-2 pt-0.5">
            {outcome.isTie ? (
              <Scale className="w-5 h-5 text-[#0284C7]" strokeWidth={2.2} />
            ) : (
              <Crown className="w-5 h-5 text-[#D97706]" strokeWidth={2.2} />
            )}
            <h2 className="text-[21px] font-black text-[#0F172A] leading-tight">
              {headline}
            </h2>
          </div>
        </div>

        {/* Dual Player Round Score Cards */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-stretch gap-2">
          <m.div
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: -12 }}
            animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, x: 0 }}
            transition={{ delay: 0.08, type: 'spring', stiffness: 360, damping: 28 }}
            className={`rounded-2xl p-3 flex flex-col items-center justify-between gap-1.5 border ${
              askerWon
                ? 'bg-[#F0F9FF] border-[#38BDF8] shadow-[0_8px_22px_rgba(14,165,233,0.16)]'
                : 'bg-[#F8FAFC] border-[#E2E8F0]'
            }`}
          >
            <div className="relative">
              <PlayerAvatar
                userId={asker?.userId || roundScore.askerUserId}
                displayName={asker?.displayName || 'Asker'}
                avatarUrl={asker?.avatarUrl || asker?.photoUrl}
                isOnline={true}
                presenceStatus="in_room"
                size="md"
                showPresenceDot={false}
              />
              {askerWon && (
                <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#FFFBEB] border border-[#FCD34D] flex items-center justify-center text-[#D97706]">
                  <Crown className="w-3 h-3" strokeWidth={2.4} />
                </span>
              )}
            </div>
            <div className="min-w-0 w-full space-y-0.5">
              <p className="text-[11px] font-black text-[#0F172A] truncate">
                {roundScore.askerUserId === currentUserId
                  ? 'You'
                  : asker?.displayName || 'Friend'}
              </p>
              <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider text-[#0284C7]">
                <PenLine className="w-2.5 h-2.5" strokeWidth={2.4} />
                <span>Asker</span>
              </span>
            </div>
            <p className="text-2xl font-black text-[#0284C7] num-tabular leading-none">
              {roundScore.askerScore}
              <span className="text-[10px] font-extrabold text-[#64748B] ml-0.5">pts</span>
            </p>
          </m.div>

          <div className="flex items-center justify-center">
            <span className="w-7 h-7 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center text-[9.5px] font-black text-[#64748B]">
              VS
            </span>
          </div>

          <m.div
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 12 }}
            animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, x: 0 }}
            transition={{ delay: 0.08, type: 'spring', stiffness: 360, damping: 28 }}
            className={`rounded-2xl p-3 flex flex-col items-center justify-between gap-1.5 border ${
              answererWon
                ? 'bg-[#F0FDF4] border-[#34D399] shadow-[0_8px_22px_rgba(16,185,129,0.16)]'
                : 'bg-[#F8FAFC] border-[#E2E8F0]'
            }`}
          >
            <div className="relative">
              <PlayerAvatar
                userId={answerer?.userId || roundScore.answererUserId}
                displayName={answerer?.displayName || 'Answerer'}
                avatarUrl={answerer?.avatarUrl || answerer?.photoUrl}
                isOnline={true}
                presenceStatus="in_room"
                size="md"
                showPresenceDot={false}
              />
              {answererWon && (
                <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#FFFBEB] border border-[#FCD34D] flex items-center justify-center text-[#D97706]">
                  <Crown className="w-3 h-3" strokeWidth={2.4} />
                </span>
              )}
            </div>
            <div className="min-w-0 w-full space-y-0.5">
              <p className="text-[11px] font-black text-[#0F172A] truncate">
                {roundScore.answererUserId === currentUserId
                  ? 'You'
                  : answerer?.displayName || 'Friend'}
              </p>
              <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider text-[#059669]">
                <Mic className="w-2.5 h-2.5" strokeWidth={2.4} />
                <span>Answerer</span>
              </span>
            </div>
            <p className="text-2xl font-black text-[#059669] num-tabular leading-none">
              {roundScore.answererScore}
              <span className="text-[10px] font-extrabold text-[#64748B] ml-0.5">pts</span>
            </p>
          </m.div>
        </div>

        {/* Cumulative Match Total Strip */}
        <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-3.5 py-2 flex items-center justify-between gap-2 num-tabular">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[10px] font-black uppercase text-[#0284C7]">You</span>
            <span className="text-sm font-black text-[#0F172A]">{myTotal}</span>
          </div>
          <span className="text-[9.5px] font-black uppercase tracking-wider text-[#94A3B8]">
            Match Total
          </span>
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-sm font-black text-[#0F172A]">{oppTotal}</span>
            <span className="text-[10px] font-black uppercase text-[#059669] truncate">
              {oppShort}
            </span>
          </div>
        </div>
      </m.div>

      <button
        type="button"
        onClick={onContinue}
        className="tactile-25d tactile-25d-interactive w-full h-12 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-sm font-black inline-flex items-center justify-center gap-1.5"
        style={{ ['--lip-color' as string]: '#0284C7' }}
      >
        <span>
          {typeof countdownSec === 'number' && countdownSec > 0
            ? `${continueLabel} (${countdownSec}s)`
            : continueLabel}
        </span>
        <ArrowRight className="w-4 h-4" strokeWidth={2.4} />
      </button>
    </section>
  );
}
