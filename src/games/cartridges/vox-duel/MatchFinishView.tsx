// Luminous Slate Apple x Gemini Match Finish View (Revision 58)
// - Full avatarDeco skin parity (w-16 h-16 safe zones) matching RoundIntroView, RoundClashView & VoiceGlassDock
// - Authentic 4-point GeminiStarIcon + tactile 2.5D safe-area footer CTAs (Rematch & Back to Arena)
// - 3 flat white hairline sheets (#FFFFFF, 1px #E2E8F0, divide-x / divide-y — zero nested bordered boxes!)
// - Decisive outcome header (Victory / Draw / {Name} Wins) + clean Ghost icon badge & deduped name
// - Unambiguous 3-column stat strip + richer academic Round Breakdown (Accuracy, WPM, Asker/Answerer scores)
import React, { useMemo } from 'react';
import { m, useReducedMotion } from 'framer-motion';
import {
  ArrowUpRight,
  Award,
  Coins,
  Crown,
  Flame,
  Ghost,
  Home,
  RotateCcw,
  Target,
  Trophy,
} from 'lucide-react';
import { resolveEffectiveBundleAssets } from '../../core/cardThemes';
import { computeRankProgress } from '../../core/roomClient';
import { PlayerAvatar } from '../../ui/PlayerAvatar';
import type { GameParticipant, GameProfile, MatchSettlementResult, VoxDuelMatchConfig } from '../../core/types';
import type { VoxRoundScore } from './types';

function GeminiStarIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12 2.2C12.55 7.45 16.55 11.45 21.8 12C16.55 12.55 12.55 16.55 12 21.8C11.45 16.55 7.45 12.55 2.2 12C7.45 11.45 11.45 7.45 12 2.2Z" />
    </svg>
  );
}

interface MatchFinishViewProps {
  isSolo: boolean;
  isGhost?: boolean;
  challengeTotalTurns?: number;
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

function cleanOpponentDisplayName(rawName: string | undefined, isGhost: boolean): string {
  const base = String(rawName || (isGhost ? 'Academy Ghost' : 'Friend'))
    .replace(/\s*\(ghost\)\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!base) return isGhost ? 'Academy Ghost' : 'Friend';
  if (isGhost && !/\bghost\b/i.test(base)) return `${base} Ghost`;
  return base;
}

function cleanTopicLabel(rawTopic: string | undefined): string {
  return String(rawTopic || 'Discussion')
    .replace(/\s*\(vs\s+ghost\)\s*/gi, '')
    .trim();
}

export function MatchFinishView({
  isSolo,
  isGhost = false,
  challengeTotalTurns,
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
  roundScores,
  config,
  settlement,
  settling,
  onRematchSameRules,
  onBackToArena,
}: MatchFinishViewProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const isGhostMatch = isGhost || /\bghost\b/i.test(String(opponent?.displayName || ''));
  const oppName = cleanOpponentDisplayName(opponent?.displayName, isGhostMatch);

  const isWin = !isSolo && myTotal > oppTotal;
  const isDraw = !isSolo && myTotal === oppTotal;
  const totalRoundsCount = Math.max(1, roundScores.length || config.totalRounds || 1);

  const shortWinnerName = oppName.length > 18 ? `${oppName.split(' ')[0]} Wins` : `${oppName} Wins`;
  const headerTitle = isSolo
    ? 'Practice Complete'
    : isWin
    ? 'Victory'
    : isDraw
    ? 'Draw'
    : shortWinnerName;

  const profile: GameProfile | undefined = settlement?.gameProfile;
  const rankProgress = computeRankProgress(profile?.arcadeXp ?? 0);
  const tokensAwarded = settlement?.tokensAwarded ?? 0;
  const xpAwarded = settlement?.xpAwarded ?? 0;
  const maxSoloScore = Math.max(200, totalRoundsCount * 200);
  const estBand = settlement?.estimatedBand ?? profile?.estimatedBand ?? 5.0;
  const prevBand = settlement?.prevBand ?? estBand;
  const bandImproved = (settlement?.bandDelta ?? 0) > 0 && estBand > prevBand;
  const weakestSkill = profile?.weakestSkill || null;

  // Deterministic challenge fraction: numerator NEVER exceeds denominator!
  const computedChTotal =
    typeof challengeTotalTurns === 'number'
      ? Math.max(0, challengeTotalTurns)
      : roundScores.filter((r) => Boolean(r.challengeId)).length *
        (isSolo || isGhostMatch ? 2 : 1);
  const rawChCleared = roundScores.reduce(
    (sum, r) => sum + Math.max(0, Number(r.challengeClearedCount || 0)),
    0
  );
  const chCleared = computedChTotal > 0 ? Math.min(rawChCleared, computedChTotal) : 0;

  const oppAvatarUrl = opponent?.avatarUrl || opponent?.photoUrl;
  const showGhostIconAvatar = isGhostMatch && !(oppAvatarUrl && oppAvatarUrl.trim());
  const myDeco = useMemo(
    () =>
      myParticipant
        ? resolveEffectiveBundleAssets(myParticipant.profileCardTheme, myParticipant.cardSlots)?.avatarDeco
        : undefined,
    [myParticipant]
  );
  const oppDeco = useMemo(
    () =>
      opponent && !showGhostIconAvatar
        ? resolveEffectiveBundleAssets(opponent.profileCardTheme, opponent.cardSlots)?.avatarDeco
        : undefined,
    [opponent, showGhostIconAvatar]
  );
  const anySkinned = Boolean(myDeco || oppDeco);

  const rulesLabel = isSolo
    ? `${totalRoundsCount}R · Solo · ${config.paceMode === 'blitz' ? 'Blitz' : 'Classic'}`
    : isGhostMatch
    ? `${totalRoundsCount}R · ${config.paceMode === 'blitz' ? 'Blitz' : 'Classic'}`
    : `${totalRoundsCount}R · ${config.roleMode === 'random' ? 'Random' : '1-by-1 Swap'} · ${
        config.paceMode === 'blitz' ? 'Blitz' : 'Classic'
      }`;

  return (
    <div className="flex flex-col flex-1 gap-3 pt-1">
      <div className="flex flex-col gap-3 flex-1 pb-2">
        {/* SHEET 1: Hero Outcome Card */}
        <m.section
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
          animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          className="rounded-3xl bg-white border border-[#E2E8F0] overflow-hidden text-center"
        >
          <div className="px-5 pt-5 pb-4 space-y-4">
            <div className="space-y-1.5">
              <div
                className={`w-11 h-11 rounded-2xl mx-auto flex items-center justify-center ${
                  isWin
                    ? 'bg-[#ECFDF5] text-[#059669]'
                    : isDraw
                    ? 'bg-[#EFF6FF] text-[#4F46E5]'
                    : 'bg-[#F8FAFC] text-[#475569]'
                }`}
              >
                {isWin ? (
                  <Crown className="w-5 h-5" strokeWidth={1.8} />
                ) : isGhostMatch && !isDraw ? (
                  <Ghost className="w-5 h-5 text-[#0284C7]" strokeWidth={1.8} />
                ) : (
                  <Trophy className="w-5 h-5" strokeWidth={1.8} />
                )}
              </div>
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#64748B]">
                {rulesLabel}
              </p>
              <h2
                className={`text-[24px] font-semibold tracking-[-0.02em] leading-tight ${
                  isWin ? 'text-[#059669]' : isDraw ? 'text-[#4F46E5]' : 'text-[#0F172A]'
                }`}
              >
                {headerTitle}
              </h2>
            </div>

            {isSolo ? (
              <div className="border-t border-[#E2E8F0] pt-4 grid grid-cols-3 divide-x divide-[#E2E8F0] num-tabular">
                <div className="px-2">
                  <p className="text-[10px] font-medium uppercase text-[#64748B]">Score</p>
                  <p className="text-[18px] font-semibold text-[#0F172A]">
                    {myTotal}
                    <span className="text-[11px] font-normal text-[#94A3B8]">/{maxSoloScore}</span>
                  </p>
                </div>
                <div className="px-2">
                  <p className="text-[10px] font-medium uppercase text-[#64748B]">Accuracy</p>
                  <p className="text-[18px] font-semibold text-[#059669]">{myAvgAccuracy}%</p>
                </div>
                <div className="px-2">
                  <p className="text-[10px] font-medium uppercase text-[#64748B]">Avg Pace</p>
                  <p className="text-[18px] font-semibold text-[#0284C7]">
                    {myAvgWpm}
                    <span className="text-[10px] font-normal text-[#64748B] ml-0.5">WPM</span>
                  </p>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl bg-[#F8FAFC] px-3 py-3.5 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                <div className="flex flex-col items-center min-w-0">
                  <div
                    className={`flex items-center justify-center overflow-visible ${
                      anySkinned ? 'w-16 h-16' : 'w-14 h-14'
                    }`}
                  >
                    <PlayerAvatar
                      userId={myParticipant?.userId || currentUserId}
                      displayName={myParticipant?.displayName || 'You'}
                      avatarUrl={myParticipant?.avatarUrl || myParticipant?.photoUrl}
                      decorationUrl={myDeco}
                      isOnline={true}
                      presenceStatus="in_room"
                      size="md"
                      showPresenceDot={false}
                    />
                  </div>
                  <p className="text-[12.5px] font-black text-[#0F172A] truncate w-full mt-1">You</p>
                  <p className="mt-1 text-[28px] font-black text-[#0284C7] num-tabular leading-none">
                    {myTotal}
                  </p>
                  {isWin && (
                    <span className="mt-1 inline-flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-[0.04em] text-[#B45309]">
                      <Crown className="w-3 h-3 text-[#D97706]" strokeWidth={2.2} />
                      <span>Winner</span>
                    </span>
                  )}
                </div>

                <div className="w-7 h-7 rounded-full bg-white border border-[#E2E8F0] flex items-center justify-center text-[9.5px] font-black text-[#64748B] shrink-0">
                  VS
                </div>

                <div className="flex flex-col items-center min-w-0">
                  <div
                    className={`flex items-center justify-center overflow-visible ${
                      anySkinned ? 'w-16 h-16' : 'w-14 h-14'
                    }`}
                  >
                    {showGhostIconAvatar ? (
                      <div className="w-11 h-11 rounded-full bg-[#EFF6FF] border border-[#DBEAFE] flex items-center justify-center text-[#0284C7] shrink-0">
                        <Ghost className="w-5 h-5" strokeWidth={1.8} />
                      </div>
                    ) : (
                      <PlayerAvatar
                        userId={opponent?.userId || 'opponent'}
                        displayName={oppName}
                        avatarUrl={oppAvatarUrl}
                        decorationUrl={oppDeco}
                        isOnline={true}
                        presenceStatus="in_room"
                        size="md"
                        showPresenceDot={false}
                      />
                    )}
                  </div>
                  <p className="text-[12.5px] font-black text-[#0F172A] truncate w-full mt-1">
                    {oppName}
                  </p>
                  <p className="mt-1 text-[28px] font-black text-[#059669] num-tabular leading-none">
                    {oppTotal}
                  </p>
                  {!isWin && !isDraw && (
                    <span className="mt-1 inline-flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-[0.04em] text-[#B45309]">
                      <Crown className="w-3 h-3 text-[#D97706]" strokeWidth={2.2} />
                      <span>Winner</span>
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Flat Hairline 3-Column Stat Strip (clear You-first labels, ZERO ambiguous slashes!) */}
          {!isSolo && (
            <div className="border-t border-[#E2E8F0] grid grid-cols-3 divide-x divide-[#E2E8F0] num-tabular">
              <div className="py-3 px-2 flex flex-col items-center gap-0.5">
                <p className="text-[9.5px] font-medium uppercase tracking-[0.03em] text-[#64748B]">
                  Your Accuracy
                </p>
                <p className="text-[14.5px] font-semibold text-[#0F172A] leading-tight">
                  {myAvgAccuracy}%
                </p>
                <p className="text-[10px] font-normal text-[#94A3B8] leading-none">
                  Opp {oppAvgAccuracy}%
                </p>
              </div>
              <div className="py-3 px-2 flex flex-col items-center gap-0.5">
                <p className="text-[9.5px] font-medium uppercase tracking-[0.03em] text-[#64748B]">
                  Avg Pace
                </p>
                <p className="text-[14.5px] font-semibold text-[#0F172A] leading-tight">
                  {myAvgWpm > 0 ? `${myAvgWpm}` : '--'}
                  {myAvgWpm > 0 && (
                    <span className="text-[9.5px] font-normal text-[#64748B] ml-0.5">WPM</span>
                  )}
                </p>
                <p className="text-[10px] font-normal text-[#94A3B8] leading-none">
                  {oppAvgWpm > 0 && oppAvgWpm !== myAvgWpm ? `Opp ${oppAvgWpm}` : 'Steady'}
                </p>
              </div>
              <div className="py-3 px-2 flex flex-col items-center gap-0.5">
                <p className="text-[9.5px] font-medium uppercase tracking-[0.03em] text-[#64748B]">
                  Rounds Won
                </p>
                <p className="text-[14.5px] font-semibold text-[#0F172A] leading-tight">
                  {myRoundsWon} / {totalRoundsCount}
                </p>
                <p className="text-[10px] font-normal text-[#94A3B8] leading-none">
                  {isWin ? 'Won' : isDraw ? 'Tied' : 'Opponent led'}
                </p>
              </div>
            </div>
          )}
        </m.section>

        {/* SHEET 2: Rewards & Next Focus Card (ZERO duplicate Est. Band badge!) */}
        <m.section
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
          animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
          transition={{ delay: 0.06, duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          className="rounded-3xl bg-white border border-[#E2E8F0] p-5 space-y-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
              <GeminiStarIcon className="w-3.5 h-3.5 text-[#0284C7]" />
              <span>{isSolo ? 'Practice Rewards' : 'Match Rewards'}</span>
            </div>
            {settling ? (
              <span className="text-[11px] font-normal text-[#94A3B8]">Saving...</span>
            ) : bandImproved ? (
              <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#059669] num-tabular">
                <span>
                  Band {prevBand.toFixed(1)} to {estBand.toFixed(1)}
                </span>
                <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={2.2} />
              </span>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-2.5 num-tabular">
            <div className="rounded-2xl bg-[#FFFBEB] px-3.5 py-2.5 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#92400E]">
                <Coins className="w-4 h-4 text-[#D97706]" strokeWidth={1.8} />
                <span>Coins</span>
              </span>
              <span className="text-[16px] font-semibold text-[#B45309]">+{tokensAwarded}</span>
            </div>
            <div className="rounded-2xl bg-[#EFF6FF] px-3.5 py-2.5 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#0369A1]">
                <Award className="w-4 h-4 text-[#0284C7]" strokeWidth={1.8} />
                <span>XP</span>
              </span>
              <span className="text-[16px] font-semibold text-[#0369A1]">+{xpAwarded}</span>
            </div>
          </div>

          {/* Rank Progress Bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="font-semibold text-[#0F172A]">{rankProgress.tier}</span>
              <span className="font-normal text-[#64748B] num-tabular">
                {rankProgress.nextTier
                  ? `${profile?.arcadeXp ?? 0} / ${rankProgress.ceilXp} XP to ${rankProgress.nextTier}`
                  : `${profile?.arcadeXp ?? 0} XP · Max Tier`}
              </span>
            </div>
            <div className="h-[5px] rounded-full bg-[#E2E8F0] overflow-hidden">
              <m.div
                className="h-full rounded-full bg-[#0284C7]"
                initial={{ width: 0 }}
                animate={{ width: `${Math.max(4, rankProgress.pct)}%` }}
                transition={{ duration: 0.72, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-normal text-[#64748B] num-tabular pt-0.5">
              <span>
                {isSolo
                  ? `Solo Sessions: ${Math.max(1, profile?.soloSessions ?? 1)}`
                  : isGhostMatch
                  ? `Rounds Played: ${Math.max(1, profile?.roundsPlayed ?? 1)}`
                  : `Matches Played: ${Math.max(1, profile?.matchesPlayed ?? 1)}`}
              </span>
              {!isSolo && !isGhostMatch ? (
                <span className="inline-flex items-center gap-1 text-[#B45309] font-medium">
                  <Flame className="w-3.5 h-3.5" strokeWidth={1.9} />
                  <span>Streak: {profile?.winStreak ?? 0}</span>
                </span>
              ) : (
                <span className="text-[#94A3B8]">
                  {isGhostMatch ? 'Sparring Mode' : 'Training Mode'}
                </span>
              )}
            </div>
          </div>

          {/* Calm Gemini Focus Guidance */}
          {weakestSkill && (
            <div className="pt-3 border-t border-[#E2E8F0] space-y-1">
              <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#0F172A]">
                <Target className="w-3.5 h-3.5 text-[#0284C7] shrink-0" strokeWidth={1.9} />
                <span>
                  Focus Next: <strong className="font-semibold">{weakestSkill.label}</strong>
                </span>
              </div>
              {weakestSkill.tip && (
                <p className="text-[12px] font-normal text-[#64748B] leading-snug">
                  {weakestSkill.tip}
                </p>
              )}
            </div>
          )}
        </m.section>

        {/* SHEET 3: Round-by-Round Breakdown */}
        <m.section
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
          animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
          transition={{ delay: 0.12, duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          className="rounded-3xl bg-white border border-[#E2E8F0] overflow-hidden"
        >
          <div className="px-5 pt-4 pb-3 flex items-center justify-between gap-2">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
              Round Breakdown
            </p>
            {computedChTotal > 0 && (
              <span className="rounded-full bg-[#ECFDF5] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#047857] num-tabular">
                Challenges: {chCleared} / {computedChTotal}
              </span>
            )}
          </div>
          <div className="divide-y divide-[#E2E8F0] border-t border-[#E2E8F0]">
            {roundScores.map((rs) => {
              const rsChCleared = Math.max(0, Number(rs.challengeClearedCount || 0));
              const hasMetrics = Boolean(rs.askerAccuracy || rs.answererAccuracy || rs.askerWpm || rs.answererWpm);
              return (
                <div
                  key={rs.round}
                  className="px-5 py-3 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-[10.5px] font-bold uppercase tracking-[0.03em] text-[#0284C7]">
                        R{rs.round}
                        {rs.challengeTier ? ` · T${rs.challengeTier}` : ''} ·{' '}
                        {cleanTopicLabel(rs.topicTitle)}
                      </p>
                      {rs.challengeId && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold leading-none ${
                            rsChCleared > 0
                              ? 'bg-[#ECFDF5] text-[#047857]'
                              : 'bg-[#FFFBEB] text-[#B45309]'
                          }`}
                        >
                          {rsChCleared > 0 ? `${rsChCleared} cleared` : 'Missed'}
                        </span>
                      )}
                    </div>
                    <p className="text-[12.5px] font-medium text-[#334155] truncate">
                      &ldquo;{rs.questionText || '...'}&rdquo;
                    </p>
                    {hasMetrics && (
                      <p className="text-[10.5px] font-medium text-[#64748B] num-tabular">
                        Asker {rs.askerAccuracy ?? 0}% · {rs.askerWpm || '--'} WPM
                        <span className="text-[#CBD5E1] mx-1.5">|</span>
                        Answerer {rs.answererAccuracy ?? 0}% · {rs.answererWpm || '--'} WPM
                      </p>
                    )}
                  </div>
                  <div className="text-right shrink-0 num-tabular text-[11.5px] font-bold leading-tight space-y-0.5 pt-0.5">
                    <p className="text-[#0284C7]">Ask {rs.askerScore}</p>
                    <p className="text-[#059669]">Ans {rs.answererScore}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </m.section>
      </div>

      {/* Sticky Safe-Area Footer — Tactile 2.5D Lip CTAs (ZERO iPhone bottom clipping, ZERO backdrop-blur!) */}
      <footer className="sticky bottom-0 -mx-4 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+16px)] bg-[#F8FAFC] border-t border-[#E2E8F0] grid grid-cols-2 gap-2.5 shrink-0">
        <button
          type="button"
          onClick={onRematchSameRules}
          className="tactile-25d tactile-25d-interactive h-[48px] rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-[14px] font-black inline-flex items-center justify-center gap-1.5"
          style={{ ['--lip-color' as string]: '#0284C7' }}
        >
          <RotateCcw className="w-4 h-4" strokeWidth={2.2} />
          <span>Rematch</span>
        </button>
        <button
          type="button"
          onClick={onBackToArena}
          className="tactile-25d tactile-25d-interactive h-[48px] rounded-2xl bg-white border-[#CBD5E1] text-[#0F172A] text-[14px] font-black inline-flex items-center justify-center gap-1.5"
          style={{ ['--lip-color' as string]: '#CBD5E1' }}
        >
          <Home className="w-4 h-4 text-[#475569]" strokeWidth={2} />
          <span>Back to Arena</span>
        </button>
      </footer>
    </div>
  );
}
