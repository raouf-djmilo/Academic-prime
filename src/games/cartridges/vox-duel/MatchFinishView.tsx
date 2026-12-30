// Luminous Slate Studio Match Finish View (VoxDuel v2.9)
// - Larger crisp avatars (size="xl" w-16 h-16, w-20 h-20 safe frame when skinned)
// - ZERO XP labels anywhere: Coins (real 3D a7_coin_3d.webp) + Season Points (SP) + SP Rank Progress Bar
// - Resolves real custom debate titles (NEVER leaks raw internal IDs like CST_P7Q9KX_R1)
// - Non-clipping bottom action stack above VoiceGlassDock:
//   1) Optional 2x Coins Rewarded Video button (Coins ONLY for Rank fairness, S2S verified, 10m window, max 4/day, non-PRO only)
//   2) Mutual Rematch CTA (Default / Waiting / Accept Rematch + Decline from opponent)
//   3) Back to Arena CTA
// - Pure Lucide + Coin3DIcon (ZERO emojis, ZERO backdrop-blur, ZERO banned AI/dev words)
import React, { useEffect, useMemo, useState } from 'react';
import { m, useReducedMotion } from 'framer-motion';
import {
  ArrowUpRight,
  CheckCircle2,
  Crown,
  Flame,
  Home,
  Play,
  RotateCcw,
  Target,
  Trophy,
} from 'lucide-react';
import { Coin3DIcon } from '../../../components/GameHudIcons';
import { isLiveAdsConfigured, runRewardedAdWaterfall } from '../../../services/adWaterfall';
import { readTicketWalletCache } from '../../../services/ticketClient';
import { resolveEffectiveBundleAssets } from '../../core/cardThemes';
import { computeRankProgress } from '../../core/roomClient';
import { PlayerAvatar } from '../../ui/PlayerAvatar';
import { formatSkillLabel } from './textUtils';
import { getTopicById } from './topicDeck';
import type { GameParticipant, GameProfile, MatchSettlementResult, VoxDuelMatchConfig } from '../../core/types';
import type { VoxRoundScore } from './types';

interface MatchFinishViewProps {
  isSolo: boolean;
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
  rematchOffer?: { roomCode: string; byUserId: string; byName?: string; expiresAt?: number } | null;
  rematchDeclinedBy?: string | null;
  rematchBusy?: boolean;
  onProfilePatched?: (patch: { tokens?: number; arcadeXp?: number; rankTier?: string }) => void;
  onRematchSameRules: () => void;
  onDeclineRematch?: () => void;
  onBackToArena: () => void;
}

function cleanOpponentDisplayName(rawName: string | undefined): string {
  const base = String(rawName || 'Friend')
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return base || 'Friend';
}

function resolveRoundTopicLabel(rs: VoxRoundScore): string {
  if (rs.topicId) {
    const matched = getTopicById(rs.topicId);
    if (matched?.title) return matched.title;
  }
  const raw = String(rs.topicTitle || '').trim();
  if (raw && !/^cst[_-]/i.test(raw)) return raw;
  if (rs.topicId && /^cst[_-]/i.test(rs.topicId)) return 'Custom Debate';
  return 'Discussion';
}

const MATCH_SKILL_TIPS: Record<string, string> = {
  spelling: 'Double-check common vowel and double-letter spellings before locking.',
  pos_verb_slot: 'Verify every clause has a clear subject and matching verb form.',
  missing_article: 'Check "a / an / the" before singular countable nouns.',
  collocation: 'Pair words in natural English phrases instead of direct translations.',
  word_order: 'Keep question order clear: Wh- + auxiliary + subject + main verb.',
  tense_echo: 'Match the question tense (past, present, or future) in your answer.',
  question_format: 'Start open questions with What, Why, How, Where, or When.',
  incomplete_sentence: 'Write a fuller sentence with a clear idea and supporting detail.',
  spoken_insertions: 'Read aloud smoothly matching the exact words you wrote.',
  pace_fluency: 'Aim for a calm, steady speaking rhythm with fewer long pauses.',
};

function resolveMatchFocusSkill(
  roundScores: VoxRoundScore[],
  currentUserId: string,
  profileWeakest: { label: string; tip?: string } | null
): { heading: string; label: string; tip: string } | null {
  const uid = String(currentUserId || '');
  const counts = new Map<string, number>();
  let playedAnswerer = false;
  let playedAsker = false;
  for (const rs of roundScores) {
    if (String(rs.askerUserId) === uid) {
      playedAsker = true;
      for (const s of rs.askerSkills?.failedSkills || []) {
        counts.set(s, (counts.get(s) || 0) + 1);
      }
    }
    if (String(rs.answererUserId) === uid) {
      playedAnswerer = true;
      for (const s of rs.answererSkills?.failedSkills || []) {
        counts.set(s, (counts.get(s) || 0) + 1);
      }
    }
  }
  let topSkill = '';
  let topCount = 0;
  for (const [skill, cnt] of counts.entries()) {
    if (cnt > topCount) {
      topSkill = skill;
      topCount = cnt;
    }
  }
  if (topSkill) {
    return {
      heading: 'Focus Next',
      label: formatSkillLabel(topSkill),
      tip: MATCH_SKILL_TIPS[topSkill] || 'Practice this skill on your next round.',
    };
  }
  if (!profileWeakest) return null;
  if (playedAsker && !playedAnswerer && /tense/i.test(profileWeakest.label)) {
    return {
      heading: 'Next Practice Focus',
      label: 'Open Questions',
      tip: 'Ask clear open questions starting with What, Why, or How.',
    };
  }
  return {
    heading: 'Next Practice Focus',
    label: profileWeakest.label,
    tip: profileWeakest.tip || '',
  };
}

export function MatchFinishView({
  isSolo,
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
  rematchOffer = null,
  rematchDeclinedBy = null,
  rematchBusy = false,
  onProfilePatched,
  onRematchSameRules,
  onDeclineRematch,
  onBackToArena,
}: MatchFinishViewProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const oppName = cleanOpponentDisplayName(opponent?.displayName);

  const [adBusy, setAdBusy] = useState(false);
  const [adMsg, setAdMsg] = useState<string | null>(null);
  const [doubledCoinsBonus, setDoubledCoinsBonus] = useState(0);
  const [adsDoubled, setAdsDoubled] = useState(false);
  const [windowNow, setWindowNow] = useState(() => Date.now());

  useEffect(() => {
    const t = window.setInterval(() => setWindowNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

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
  const baseCoinsAwarded = settlement?.tokensAwarded ?? 0;
  const baseSeasonPtsAwarded = settlement?.xpAwarded ?? 0;
  const totalCoinsEarned = baseCoinsAwarded + doubledCoinsBonus;
  const totalSeasonPtsEarned = baseSeasonPtsAwarded;

  const currentSeasonPts = Math.max(0, profile?.arcadeXp ?? 0);
  const rankProgress = computeRankProgress(currentSeasonPts);
  const maxSoloScore = Math.max(200, totalRoundsCount * 200);
  const estBand = settlement?.estimatedBand ?? profile?.estimatedBand ?? 5.0;
  const prevBand = settlement?.prevBand ?? estBand;
  const bandImproved = (settlement?.bandDelta ?? 0) > 0 && estBand > prevBand;
  const focusSkill = useMemo(
    () => resolveMatchFocusSkill(roundScores, currentUserId, profile?.weakestSkill || null),
    [roundScores, currentUserId, profile?.weakestSkill]
  );

  const zeroCoinReason = useMemo(() => {
    if (baseCoinsAwarded > 0) return null;
    const uid = String(currentUserId || '');
    const myTimedOut = roundScores.some(
      (r) =>
        (String(r.askerUserId) === uid && r.askerTimedOut) ||
        (String(r.answererUserId) === uid && r.answererTimedOut)
    );
    if (myTimedOut) return 'Timed out turn';
    const myNoVoice = roundScores.some(
      (r) =>
        (String(r.askerUserId) === uid && (!r.askerWpm || r.askerWpm <= 0 || r.askerNonSpeech)) ||
        (String(r.answererUserId) === uid && (!r.answererWpm || r.answererWpm <= 0 || r.answererNonSpeech))
    );
    if (myNoVoice) return 'No voice turn';
    return 'Low round score';
  }, [baseCoinsAwarded, currentUserId, roundScores]);

  const cachedWallet = readTicketWalletCache();
  const isPro = Boolean(cachedWallet?.wallet?.isPro);
  const adsEnabled = isLiveAdsConfigured(cachedWallet?.adsMode);
  const matchIdForDouble = settlement?.matchId || '';
  const withinDoubleWindow = Boolean(
    settlement?.settledAt && windowNow - settlement.settledAt <= 10 * 60 * 1000
  );
  const eligibleDoubleCoins = Math.min(50, Math.max(0, baseCoinsAwarded));
  const doubleRewardsRemaining = cachedWallet?.wallet?.doubleRewardsRemaining ?? 4;
  // Rank fairness (v2.9.2): 2x video doubles Coins ONLY; hide when baseCoins <= 0 or daily 4/4 cap hit!
  const showDoubleButton = Boolean(
    !isSolo &&
      !settling &&
      !isPro &&
      adsEnabled &&
      matchIdForDouble &&
      withinDoubleWindow &&
      eligibleDoubleCoins > 0 &&
      doubleRewardsRemaining > 0
  );

  const handleWatchDoubleAd = async () => {
    if (adBusy || adsDoubled || !matchIdForDouble) return;
    setAdBusy(true);
    setAdMsg(null);
    try {
      const res = await runRewardedAdWaterfall({
        userId: currentUserId,
        rewardType: 'double_coins',
        matchId: matchIdForDouble,
        adsMode: cachedWallet?.adsMode,
        isAcademicPro: isPro,
      });
      if (res.ok) {
        const addedCoins = Number(res.coinsAdded || eligibleDoubleCoins);
        setDoubledCoinsBonus(addedCoins);
        setAdsDoubled(true);
        setAdMsg(res.message);
        onProfilePatched?.({
          tokens: res.totalCoins,
        });
      } else {
        setAdMsg(res.message || 'No video available right now.');
      }
    } finally {
      setAdBusy(false);
    }
  };

  const oppOfferedRematch = Boolean(
    rematchOffer?.roomCode &&
      rematchOffer.byUserId &&
      rematchOffer.byUserId !== String(currentUserId)
  );
  const iOfferedRematch = Boolean(
    rematchOffer?.roomCode &&
      rematchOffer.byUserId === String(currentUserId)
  );

  // Deterministic challenge fraction: numerator NEVER exceeds denominator!
  const computedChTotal =
    typeof challengeTotalTurns === 'number'
      ? Math.max(0, challengeTotalTurns)
      : roundScores.filter((r) => Boolean(r.challengeId)).length * (isSolo ? 2 : 1);
  const rawChCleared = roundScores.reduce(
    (sum, r) => sum + Math.max(0, Number(r.challengeClearedCount || 0)),
    0
  );
  const chCleared = computedChTotal > 0 ? Math.min(rawChCleared, computedChTotal) : 0;

  const oppAvatarUrl = opponent?.avatarUrl || opponent?.photoUrl;
  const myDeco = useMemo(
    () =>
      myParticipant
        ? resolveEffectiveBundleAssets(myParticipant.profileCardTheme, myParticipant.cardSlots)?.avatarDeco
        : undefined,
    [myParticipant]
  );
  const oppDeco = useMemo(
    () =>
      opponent
        ? resolveEffectiveBundleAssets(opponent.profileCardTheme, opponent.cardSlots)?.avatarDeco
        : undefined,
    [opponent]
  );
  const anySkinned = Boolean(myDeco || oppDeco);

  const ladderLabel =
    config.ladderMode === 'pro'
      ? 'Pro'
      : config.ladderMode === 'relaxed'
        ? 'Relaxed'
        : 'Standard';
  const rulesLabel = isSolo
    ? `${totalRoundsCount}R · Solo · ${config.paceMode === 'blitz' ? 'Blitz' : 'Classic'} · ${ladderLabel}`
    : `${totalRoundsCount}R · ${config.roleMode === 'random' ? 'Random' : '1-by-1 Swap'} · ${config.paceMode === 'blitz' ? 'Blitz' : 'Classic'
    } · ${ladderLabel}`;

  return (
    <div className="flex flex-col flex-1 gap-3 pt-1 pb-[calc(env(safe-area-inset-bottom)+24px)]">
      {/* SHEET 1: Hero Outcome Card with Larger Avatars */}
      <m.section
        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
        animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="rounded-3xl bg-white border border-[#E2E8F0] overflow-hidden text-center"
      >
        <div className="px-5 pt-5 pb-4 space-y-4">
          <div className="space-y-1.5">
            <div
              className={`w-12 h-12 rounded-2xl mx-auto flex items-center justify-center ${
                isWin
                  ? 'bg-[#ECFDF5] text-[#059669]'
                  : isDraw
                  ? 'bg-[#EFF6FF] text-[#4F46E5]'
                  : 'bg-[#F8FAFC] text-[#475569]'
              }`}
            >
              {isWin ? (
                <Crown className="w-6 h-6" strokeWidth={1.9} />
              ) : (
                <Trophy className="w-6 h-6" strokeWidth={1.9} />
              )}
            </div>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#64748B]">
              {rulesLabel}
            </p>
            <h2
              className={`text-[26px] font-black tracking-[-0.02em] leading-tight ${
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
                <p className="text-[19px] font-bold text-[#0F172A]">
                  {myTotal}
                  <span className="text-[11px] font-normal text-[#94A3B8]">/{maxSoloScore}</span>
                </p>
              </div>
              <div className="px-2">
                <p className="text-[10px] font-medium uppercase text-[#64748B]">Accuracy</p>
                <p className="text-[19px] font-bold text-[#059669]">{myAvgAccuracy}%</p>
              </div>
              <div className="px-2">
                <p className="text-[10px] font-medium uppercase text-[#64748B]">Avg Pace</p>
                <p className="text-[19px] font-bold text-[#0284C7]">
                  {myAvgWpm}
                  <span className="text-[10px] font-normal text-[#64748B] ml-0.5">WPM</span>
                </p>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl bg-[#F8FAFC] px-3 py-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <div className="flex flex-col items-center min-w-0">
                <div
                  className={`flex items-center justify-center overflow-visible ${
                    anySkinned ? 'w-20 h-20' : 'w-[72px] h-[72px]'
                  }`}
                >
                  <PlayerAvatar
                    userId={myParticipant?.userId || currentUserId}
                    displayName={myParticipant?.displayName || 'You'}
                    avatarUrl={myParticipant?.avatarUrl || myParticipant?.photoUrl}
                    decorationUrl={myDeco}
                    isOnline={true}
                    presenceStatus="in_room"
                    size="xl"
                    showPresenceDot={false}
                  />
                </div>
                <p className="text-[13px] font-black text-[#0F172A] truncate w-full mt-2">You</p>
                <p className="mt-1 text-[30px] font-black text-[#0284C7] num-tabular leading-none">
                  {myTotal}
                </p>
                {isWin && (
                  <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.04em] text-[#B45309]">
                    <Crown className="w-3 h-3 text-[#D97706]" strokeWidth={2.2} />
                    <span>Winner</span>
                  </span>
                )}
              </div>

              <div className="w-8 h-8 rounded-full bg-white border border-[#E2E8F0] flex items-center justify-center text-[10px] font-black text-[#64748B] shrink-0">
                VS
              </div>

              <div className="flex flex-col items-center min-w-0">
                <div
                  className={`flex items-center justify-center overflow-visible ${
                    anySkinned ? 'w-20 h-20' : 'w-[72px] h-[72px]'
                  }`}
                >
                  <PlayerAvatar
                    userId={opponent?.userId || 'opponent'}
                    displayName={oppName}
                    avatarUrl={oppAvatarUrl}
                    decorationUrl={oppDeco}
                    isOnline={true}
                    presenceStatus="in_room"
                    size="xl"
                    showPresenceDot={false}
                  />
                </div>
                <p className="text-[13px] font-black text-[#0F172A] truncate w-full mt-2">
                  {oppName}
                </p>
                <p className="mt-1 text-[30px] font-black text-[#059669] num-tabular leading-none">
                  {oppTotal}
                </p>
                {!isWin && !isDraw && (
                  <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.04em] text-[#B45309]">
                    <Crown className="w-3 h-3 text-[#D97706]" strokeWidth={2.2} />
                    <span>Winner</span>
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Flat Hairline 3-Column Stat Strip */}
        {!isSolo && (
          <div className="border-t border-[#E2E8F0] grid grid-cols-3 divide-x divide-[#E2E8F0] num-tabular">
            <div className="py-3 px-2 flex flex-col items-center gap-0.5">
              <p className="text-[9.5px] font-medium uppercase tracking-[0.03em] text-[#64748B]">
                Your Accuracy
              </p>
              <p className="text-[15px] font-bold text-[#0F172A] leading-tight">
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
              <p className="text-[15px] font-bold text-[#0F172A] leading-tight">
                {myAvgWpm > 0 ? `${myAvgWpm}` : '--'}
                {myAvgWpm > 0 && (
                  <span className="text-[9.5px] font-normal text-[#64748B] ml-0.5">WPM</span>
                )}
              </p>
              <p className="text-[10px] font-normal text-[#94A3B8] leading-none whitespace-nowrap">
                {oppAvgWpm > 0 && oppAvgWpm !== myAvgWpm ? `Opp ${oppAvgWpm} WPM` : 'Steady'}
              </p>
            </div>
            <div className="py-3 px-2 flex flex-col items-center gap-0.5">
              <p className="text-[9.5px] font-medium uppercase tracking-[0.03em] text-[#64748B]">
                Rounds Won
              </p>
              <p className="text-[15px] font-bold text-[#0F172A] leading-tight">
                {myRoundsWon} / {totalRoundsCount}
              </p>
              <p className="text-[10px] font-normal text-[#94A3B8] leading-none">
                {isWin ? 'Won' : isDraw ? 'Tied' : 'Opponent led'}
              </p>
            </div>
          </div>
        )}
      </m.section>

      {/* SHEET 2: Rewards (Coins with 3D image icon + Season Points — ZERO XP!) */}
      <m.section
        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
        animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
        transition={{ delay: 0.06, duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="rounded-3xl bg-white border border-[#E2E8F0] p-5 space-y-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
            <Trophy className="w-3.5 h-3.5 text-[#059669]" strokeWidth={2} />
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
          <div className="rounded-2xl bg-[#FFFBEB] border border-[#FEF3C7] px-3 py-3 text-center space-y-1">
            <div className="flex items-center justify-center gap-1.5">
              <Coin3DIcon size={24} />
              <span className="text-[10.5px] font-bold uppercase tracking-[0.04em] text-[#92400E]">
                Coins
              </span>
            </div>
            <p className="text-[20px] font-black text-[#B45309] leading-none">
              +{totalCoinsEarned}
            </p>
            {adsDoubled && doubledCoinsBonus > 0 ? (
              <p className="text-[10px] font-bold text-[#059669]">Doubled (+{doubledCoinsBonus})</p>
            ) : (
              <p className="text-[10px] font-medium text-[#92400E]/75">
                {profile?.tokens !== undefined ? `Balance: ${profile.tokens + doubledCoinsBonus}` : 'Earned'}
                {zeroCoinReason ? ` · ${zeroCoinReason}` : ''}
              </p>
            )}
          </div>

          <div className="rounded-2xl bg-[#ECFDF5] border border-[#D1FAE5] px-3 py-3 text-center space-y-1">
            <div className="flex items-center justify-center gap-1.5">
              <span className="w-6 h-6 rounded-full bg-white border border-[#A7F3D0] inline-flex items-center justify-center shrink-0">
                <Trophy className="w-3.5 h-3.5 text-[#059669]" strokeWidth={2.2} />
              </span>
              <span className="text-[10.5px] font-bold uppercase tracking-[0.04em] text-[#047857]">
                Season Pts
              </span>
            </div>
            <p className="text-[20px] font-black text-[#047857] leading-none">
              +{totalSeasonPtsEarned}
            </p>
            <p className="text-[10px] font-medium text-[#047857]/80">
              Total: {currentSeasonPts} SP
            </p>
          </div>
        </div>

        {/* Season Rank Progress Bar (strictly SP — ZERO XP!) */}
        <div className="space-y-1.5 pt-0.5">
          <div className="flex items-center justify-between text-[11.5px]">
            <span className="font-bold text-[#0F172A]">{rankProgress.tier} Rank</span>
            <span className="font-medium text-[#64748B] num-tabular">
              {rankProgress.nextTier
                ? `${currentSeasonPts} / ${rankProgress.ceilXp} SP to ${rankProgress.nextTier}`
                : `${currentSeasonPts} SP · Top Rank`}
            </span>
          </div>
          <div className="h-[6px] rounded-full bg-[#E2E8F0] overflow-hidden">
            <m.div
              className="h-full rounded-full bg-[#059669]"
              initial={{ width: 0 }}
              animate={{ width: `${Math.max(4, rankProgress.pct)}%` }}
              transition={{ duration: 0.72, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-normal text-[#64748B] num-tabular pt-0.5">
            <span>
              {isSolo
                ? `Solo Sessions: ${Math.max(1, profile?.soloSessions ?? 1)}`
                : `Matches Played: ${Math.max(1, profile?.matchesPlayed ?? 1)}`}
            </span>
            {!isSolo ? (
              <span className="inline-flex items-center gap-1 text-[#B45309] font-semibold">
                <Flame className="w-3.5 h-3.5" strokeWidth={1.9} />
                <span>Streak: {profile?.winStreak ?? 0}</span>
              </span>
            ) : (
              <span className="text-[#94A3B8]">Training Mode</span>
            )}
          </div>
        </div>

        {/* Focus Next Skill Guidance (match-role-aware!) */}
        {focusSkill && (
          <div className="pt-3 border-t border-[#E2E8F0] space-y-1">
            <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#0F172A]">
              <Target className="w-3.5 h-3.5 text-[#0284C7] shrink-0" strokeWidth={1.9} />
              <span>
                {focusSkill.heading}: <strong className="font-semibold">{focusSkill.label}</strong>
              </span>
            </div>
            {focusSkill.tip && (
              <p className="text-[12px] font-normal text-[#64748B] leading-snug">
                {focusSkill.tip}
              </p>
            )}
          </div>
        )}
      </m.section>

      {/* SHEET 3: Round-by-Round Breakdown (Clean Human Topic Titles — zero internal IDs!) */}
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
            const hasMetrics = Boolean(
              rs.askerAccuracy || rs.answererAccuracy || rs.askerWpm || rs.answererWpm
            );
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
                      {resolveRoundTopicLabel(rs)}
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
                    {rs.questionSource === 'backup' && (
                      <span className="rounded-full bg-[#F1F5F9] px-1.5 py-0.5 text-[9px] font-semibold text-[#475569] leading-none">
                        Topic Question
                      </span>
                    )}
                    {rs.askerTimedOut || rs.answererTimedOut ? (
                      <span className="rounded-full bg-[#FFF1F2] px-1.5 py-0.5 text-[9px] font-semibold text-[#BE123C] leading-none">
                        Timed Out
                      </span>
                    ) : (!rs.askerWpm || rs.askerWpm <= 0 || rs.askerNonSpeech || !rs.answererWpm || rs.answererWpm <= 0 || rs.answererNonSpeech) ? (
                      <span className="rounded-full bg-[#F8FAFC] border border-[#E2E8F0] px-1.5 py-0.5 text-[9px] font-semibold text-[#64748B] leading-none">
                        No Voice
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[12.5px] font-medium text-[#334155] truncate">
                    &ldquo;{rs.questionText || '...'}&rdquo;
                  </p>
                  {hasMetrics && (
                    <p className="text-[10.5px] font-medium text-[#64748B] num-tabular flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <span className="whitespace-nowrap">
                        Ask {rs.askerAccuracy ?? 0}% · {rs.askerWpm && rs.askerWpm > 0 ? `${rs.askerWpm} WPM` : '--'}
                      </span>
                      <span className="text-[#CBD5E1]">|</span>
                      <span className="whitespace-nowrap">
                        Ans {rs.answererAccuracy ?? 0}% · {rs.answererWpm && rs.answererWpm > 0 ? `${rs.answererWpm} WPM` : '--'}
                      </span>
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

      {/* Bottom Action Stack — flows naturally BELOW content (zero mid-screen clipping!) */}
      <div className="space-y-2.5 pt-1">
        {oppOfferedRematch && (
          <div className="rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] px-4 py-2.5 flex items-center justify-between gap-2">
            <span className="text-[12px] font-bold text-[#047857] truncate">
              {rematchOffer?.byName || oppName} wants a rematch!
            </span>
            {onDeclineRematch ? (
              <button
                type="button"
                disabled={rematchBusy}
                onClick={onDeclineRematch}
                className="shrink-0 h-7 px-2.5 rounded-full bg-white border border-[#CBD5E1] text-[10.5px] font-bold text-[#475569] active:scale-95 disabled:opacity-50"
              >
                Decline
              </button>
            ) : (
              <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-[#059669]">
                Ready
              </span>
            )}
          </div>
        )}

        {!oppOfferedRematch && rematchDeclinedBy && (
          <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-4 py-2 text-center">
            <span className="text-[11.5px] font-semibold text-[#64748B]">
              {rematchDeclinedBy} declined the rematch.
            </span>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={rematchBusy}
            onClick={onRematchSameRules}
            className={`tactile-25d tactile-25d-interactive h-[50px] rounded-2xl text-white text-[13.5px] font-black inline-flex items-center justify-center gap-1.5 disabled:opacity-65 ${
              oppOfferedRematch
                ? 'bg-[#22C55E] border-[#16A34A]'
                : 'bg-[#0EA5E9] border-[#0284C7]'
            }`}
            style={{
              ['--lip-color' as string]: oppOfferedRematch ? '#16A34A' : '#0284C7',
            }}
          >
            <RotateCcw className="w-4 h-4 shrink-0" strokeWidth={2.2} />
            <span className="truncate">
              {rematchBusy
                ? 'Starting...'
                : oppOfferedRematch
                ? 'Accept Rematch'
                : iOfferedRematch
                ? 'Waiting...'
                : 'Rematch'}
            </span>
          </button>
          <button
            type="button"
            onClick={onBackToArena}
            className="tactile-25d tactile-25d-interactive h-[50px] rounded-2xl bg-white border-[#CBD5E1] text-[#0F172A] text-[13.5px] font-black inline-flex items-center justify-center gap-1.5"
            style={{ ['--lip-color' as string]: '#CBD5E1' }}
          >
            <Home className="w-4 h-4 text-[#475569] shrink-0" strokeWidth={2} />
            <span>Back to Arena</span>
          </button>
        </div>

        {/* Rewarded Ad: 2x Coins ONLY at the very bottom (never doubles SP!) */}
        {showDoubleButton && (
          <div className="space-y-1.5">
            {adsDoubled ? (
              <div className="h-[46px] rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] px-4 flex items-center justify-center gap-2 text-[13px] font-bold text-[#047857]">
                <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={2.2} />
                <span>Coins Doubled!</span>
              </div>
            ) : (
              <button
                type="button"
                disabled={adBusy}
                onClick={handleWatchDoubleAd}
                className="tactile-25d tactile-25d-interactive w-full h-[48px] rounded-2xl bg-[#F59E0B] border-[#D97706] text-white text-[13px] font-black inline-flex items-center justify-center gap-2 disabled:opacity-65"
                style={{ ['--lip-color' as string]: '#D97706' }}
              >
                <Play className="w-4 h-4 fill-current shrink-0" strokeWidth={1.8} />
                <Coin3DIcon size={18} />
                <span className="truncate">
                  {adBusy
                    ? 'Opening video...'
                    : `Watch Video · 2x Coins (+${eligibleDoubleCoins} Coins)`}
                </span>
              </button>
            )}
            {adMsg && (
              <p className="text-center text-[11px] font-medium text-[#64748B]">{adMsg}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
