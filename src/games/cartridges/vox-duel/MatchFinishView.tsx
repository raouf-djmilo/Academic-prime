// High-Craft Liquid Glass Match Finish View (Revision 26)
// - Victory / Draw / Practice Complete header with thin Lucide Crown + avatars
// - Dual comparison card (total score, avg accuracy, avg WPM, rounds won)
// - Round-by-Round Breakdown table
// - Animated Rewards & Progression card (+Tokens, +Arcade XP, Rank progress bar, Matches, Streak)
// - Strictly 2 CTAs: "Rematch (Same Rules)" and "Back to Arena" — zero emojis.
import React from 'react';
import { m } from 'framer-motion';
import { ArrowUpRight, Award, Coins, Crown, Flame, Home, RotateCcw, Sparkles, Target, Trophy } from 'lucide-react';
import { computeRankProgress } from '../../core/roomClient';
import { PlayerAvatar } from '../../ui/PlayerAvatar';
import type { GameParticipant, GameProfile, MatchSettlementResult, VoxDuelMatchConfig } from '../../core/types';
import type { VoxRoundScore } from './types';

interface MatchFinishViewProps {
  isSolo: boolean;
  currentUserId: string;
  myParticipant: GameParticipant | null;
  opponent: GameParticipant | null;
  myTotal: number;
  oppTotal: number;
  myAvgAccuracy: number;
  oppAvgAccuracy: number;
  myAvgWpm: number;
  oppAvgWpm: number;
  myRoundsWon: number;
  oppRoundsWon: number;
  roundScores: VoxRoundScore[];
  config: VoxDuelMatchConfig;
  settlement: MatchSettlementResult | null;
  settling: boolean;
  onRematchSameRules: () => void;
  onBackToArena: () => void;
}

export function MatchFinishView({
  isSolo,
  currentUserId,
  myParticipant,
  opponent,
  myTotal,
  oppTotal,
  myAvgAccuracy,
  oppAvgAccuracy,
  myAvgWpm,
  oppAvgWpm,
  myRoundsWon,
  oppRoundsWon,
  roundScores,
  config,
  settlement,
  settling,
  onRematchSameRules,
  onBackToArena,
}: MatchFinishViewProps) {
  const isWin = !isSolo && myTotal > oppTotal;
  const isDraw = !isSolo && myTotal === oppTotal;

  const headerTitle = isSolo
    ? 'Practice Complete'
    : isWin
    ? 'Victory'
    : isDraw
    ? 'Draw Match'
    : 'Match Complete';

  const profile: GameProfile | undefined = settlement?.gameProfile;
  const rankProgress = computeRankProgress(profile?.arcadeXp ?? 0);
  const tokensAwarded = settlement?.tokensAwarded ?? 0;
  const xpAwarded = settlement?.xpAwarded ?? 0;
  const maxSoloScore = Math.max(200, roundScores.length * 200);
  const estBand = settlement?.estimatedBand ?? profile?.estimatedBand ?? 5.0;
  const prevBand = settlement?.prevBand ?? estBand;
  const bandImproved = (settlement?.bandDelta ?? 0) > 0 && estBand > prevBand;
  const weakestSkill = profile?.weakestSkill || null;

  return (
    <section className="flex flex-col gap-3 pt-1 pb-4">
      {/* Header + Avatars */}
      <m.div
        initial={{ opacity: 0, y: 12, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 360, damping: 28 }}
        className="rounded-3xl bg-white/92 backdrop-blur-xl border border-slate-900/10 shadow-[0_14px_38px_rgba(15,23,42,0.07)] p-4 space-y-3.5 text-center"
      >
        <div className="space-y-1">
          <div
            className={`w-12 h-12 rounded-2xl border mx-auto flex items-center justify-center ${
              isWin
                ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#D97706]'
                : isDraw
                ? 'bg-[#F0F9FF] border-[#BAE6FD] text-[#0284C7]'
                : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#475569]'
            }`}
          >
            {isWin ? (
              <Crown className="w-6 h-6" strokeWidth={1.9} />
            ) : (
              <Trophy className="w-6 h-6" strokeWidth={1.9} />
            )}
          </div>
          <p className="text-[10px] font-black uppercase tracking-widest text-[#64748B]">
            {isSolo
              ? `${Math.max(1, roundScores.length)}R · Solo Practice`
              : `${config.totalRounds}R · ${
                  config.roleMode === 'random' ? 'Random Draw' : '1-by-1 Swap'
                }`}{' '}
            · {config.paceMode === 'blitz' ? 'Blitz +15%' : 'Classic'}
          </p>
          <h2 className="text-[22px] font-black text-[#0F172A] leading-tight">{headerTitle}</h2>
        </div>

        {/* Dual Score Comparison */}
        {isSolo ? (
          <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3 grid grid-cols-3 gap-2 num-tabular">
            <div>
              <p className="text-[9px] font-extrabold uppercase text-[#64748B]">Score</p>
              <p className="text-lg font-black text-[#0F172A]">
                {myTotal}
                <span className="text-[10px] text-[#64748B]">/{maxSoloScore}</span>
              </p>
            </div>
            <div>
              <p className="text-[9px] font-extrabold uppercase text-[#64748B]">Accuracy</p>
              <p className="text-lg font-black text-[#15803D]">{myAvgAccuracy}%</p>
            </div>
            <div>
              <p className="text-[9px] font-extrabold uppercase text-[#64748B]">Avg WPM</p>
              <p className="text-lg font-black text-[#0284C7]">{myAvgWpm}</p>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3 space-y-2.5">
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <div className="flex flex-col items-center gap-1 min-w-0">
                <PlayerAvatar
                  userId={myParticipant?.userId || currentUserId}
                  displayName={myParticipant?.displayName || 'You'}
                  avatarUrl={myParticipant?.avatarUrl || myParticipant?.photoUrl}
                  isOnline={true}
                  presenceStatus="in_room"
                  size="sm"
                  showPresenceDot={false}
                />
                <p className="text-[11px] font-black text-[#0F172A] truncate w-full">You</p>
                <p className="text-xl font-black text-[#0284C7] num-tabular leading-none">
                  {myTotal}
                </p>
              </div>
              <span className="text-[10px] font-black uppercase tracking-widest text-[#94A3B8]">
                VS
              </span>
              <div className="flex flex-col items-center gap-1 min-w-0">
                <PlayerAvatar
                  userId={opponent?.userId || 'opponent'}
                  displayName={opponent?.displayName || 'Friend'}
                  avatarUrl={opponent?.avatarUrl || opponent?.photoUrl}
                  isOnline={true}
                  presenceStatus="in_room"
                  size="sm"
                  showPresenceDot={false}
                />
                <p className="text-[11px] font-black text-[#0F172A] truncate w-full">
                  {opponent?.displayName || 'Friend'}
                </p>
                <p className="text-xl font-black text-[#059669] num-tabular leading-none">
                  {oppTotal}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-[#E2E8F0] text-[11px] font-black num-tabular">
              <div className="space-y-0.5">
                <p className="text-[8.5px] font-extrabold uppercase text-[#64748B]">Accuracy</p>
                <p className="text-[#0F172A]">
                  {myAvgAccuracy}% / {oppAvgAccuracy}%
                </p>
              </div>
              <div className="space-y-0.5">
                <p className="text-[8.5px] font-extrabold uppercase text-[#64748B]">Avg WPM</p>
                <p className="text-[#0F172A]">
                  {myAvgWpm} / {oppAvgWpm}
                </p>
              </div>
              <div className="space-y-0.5">
                <p className="text-[8.5px] font-extrabold uppercase text-[#64748B]">Rounds Won</p>
                <p className="text-[#0F172A]">
                  {myRoundsWon} / {oppRoundsWon}
                </p>
              </div>
            </div>
          </div>
        )}
      </m.div>

      {/* Rewards & Progression Card */}
      <m.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.1, type: 'spring', stiffness: 360, damping: 28 }}
        className="rounded-3xl bg-white/92 backdrop-blur-xl border border-slate-900/10 shadow-[0_10px_28px_rgba(15,23,42,0.05)] p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-[#0F172A]">
            <Sparkles className="w-3.5 h-3.5 text-[#D97706]" strokeWidth={2.2} />
            <span>{isSolo ? 'Practice Rewards' : 'Match Rewards'}</span>
          </div>
          {settling && (
            <span className="text-[10px] font-bold text-[#64748B]">Saving...</span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 num-tabular">
          <div className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] px-3 py-2 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#92400E]">
              <Coins className="w-4 h-4 text-[#D97706]" strokeWidth={2} />
              <span>Coins</span>
            </span>
            <span className="text-base font-black text-[#B45309]">+{tokensAwarded}</span>
          </div>
          <div className="rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] px-3 py-2 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#0369A1]">
              <Award className="w-4 h-4 text-[#0284C7]" strokeWidth={2} />
              <span>Arcade XP</span>
            </span>
            <span className="text-base font-black text-[#0369A1]">+{xpAwarded}</span>
          </div>
        </div>

        {/* Rank Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[10.5px] font-black">
            <span className="text-[#0F172A]">{rankProgress.tier}</span>
            <span className="text-[#64748B] num-tabular">
              {rankProgress.nextTier
                ? `${profile?.arcadeXp ?? 0} / ${rankProgress.ceilXp} XP to ${rankProgress.nextTier}`
                : `${profile?.arcadeXp ?? 0} XP · Max Tier`}
            </span>
          </div>
          <div className="h-2 rounded-full bg-[#E2E8F0] overflow-hidden">
            <m.div
              className="h-full rounded-full bg-[#0EA5E9]"
              initial={{ width: 0 }}
              animate={{ width: `${Math.max(4, rankProgress.pct)}%` }}
              transition={{ duration: 0.85, delay: 0.18, ease: [0.16, 1, 0.3, 1] }}
            />
          </div>
          <div className="flex items-center justify-between text-[10px] font-bold text-[#64748B] num-tabular">
            <span>
              {isSolo
                ? `Solo Sessions: ${profile?.soloSessions ?? 1}`
                : `Matches Played: ${profile?.matchesPlayed ?? 1}`}
            </span>
            {!isSolo && (
              <span className="inline-flex items-center gap-1 text-[#B45309] font-extrabold">
                <Flame className="w-3 h-3" strokeWidth={2.2} />
                <span>Streak: {profile?.winStreak ?? 0}</span>
              </span>
            )}
          </div>

          <div className="pt-2 border-t border-[#E2E8F0] flex items-center justify-between gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#F0F9FF] border border-[#BAE6FD] px-2.5 py-0.5 text-[10.5px] font-black text-[#0369A1] num-tabular">
              <span>Est. Band {bandImproved ? `${prevBand.toFixed(1)} -> ${estBand.toFixed(1)}` : estBand.toFixed(1)}</span>
              {bandImproved && <ArrowUpRight className="w-3 h-3 text-[#059669]" strokeWidth={2.5} />}
            </span>
            {weakestSkill && (
              <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-[#475569] min-w-0 truncate">
                <Target className="w-3 h-3 text-[#0284C7] shrink-0" strokeWidth={2.2} />
                <span className="truncate">
                  Focus Next: <strong className="text-[#0F172A]">{weakestSkill.label}</strong>
                </span>
              </span>
            )}
          </div>
          {weakestSkill?.tip && (
            <p className="text-[10.5px] font-semibold text-[#64748B] leading-snug">
              {weakestSkill.tip}
            </p>
          )}
        </div>
      </m.div>

      {/* Round-by-Round Breakdown Table */}
      <m.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.18, type: 'spring', stiffness: 360, damping: 28 }}
        className="rounded-3xl bg-white/92 backdrop-blur-xl border border-slate-900/10 shadow-[0_10px_28px_rgba(15,23,42,0.05)] p-3.5 space-y-2"
      >
        <p className="text-[10px] font-black uppercase tracking-wider text-[#64748B] px-1">
          Round-by-Round Breakdown
        </p>
        <div className="space-y-1.5">
          {roundScores.map((rs) => (
            <div
              key={rs.round}
              className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-wider text-[#0284C7]">
                  R{rs.round} · {rs.topicTitle}
                </p>
                <p className="text-[11.5px] font-bold text-[#334155] truncate">
                  &ldquo;{rs.questionText || '...'}&rdquo;
                </p>
              </div>
              <div className="text-right shrink-0 num-tabular">
                <p className="text-[11px] font-black text-[#0284C7]">Q: {rs.askerScore}</p>
                <p className="text-[11px] font-black text-[#059669]">A: {rs.answererScore}</p>
              </div>
            </div>
          ))}
        </div>
      </m.div>

      {/* Exactly 2 CTAs */}
      <div className="grid grid-cols-2 gap-2.5 pt-0.5">
        <button
          type="button"
          onClick={onRematchSameRules}
          className="tactile-25d tactile-25d-interactive h-12 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-xs font-black inline-flex items-center justify-center gap-1.5"
          style={{ ['--lip-color' as string]: '#0284C7' }}
        >
          <RotateCcw className="w-4 h-4" strokeWidth={2.3} />
          <span>Rematch (Same Rules)</span>
        </button>
        <button
          type="button"
          onClick={onBackToArena}
          className="tactile-25d tactile-25d-interactive h-12 rounded-2xl bg-white border-[#CBD5E1] text-[#0F172A] text-xs font-black inline-flex items-center justify-center gap-1.5"
          style={{ ['--lip-color' as string]: '#CBD5E1' }}
        >
          <Home className="w-4 h-4" strokeWidth={2.2} />
          <span>Back to Arena</span>
        </button>
      </div>
    </section>
  );
}
