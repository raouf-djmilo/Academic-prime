// Luminous Slate Apple x Gemini Round Summary & Next-Round Ready Gate (Revision 58)
// - Full avatarDeco skin parity (w-16 h-16 safe zone) — zero crown/skin overlap!
// - Academic round comparison strip (Accuracy, Pace WPM, Challenge status) explaining WHY the score won
// - Fixes "You asks next" -> "You ask next", removes duplicate 5s timer clutter
// - Clean Lucide icons + tactile 2.5D lip CTA buttons (zero AI/dev branding)
// - ZERO backdrop-blur, ZERO rAF, ZERO emojis, safe-area bottom padding.
import React, { useMemo, useState } from 'react';
import { m, useReducedMotion } from 'framer-motion';
import { ArrowRight, Award, Check, ChevronDown, ChevronUp, Crown, Mic, PenLine, Scale } from 'lucide-react';
import { resolveEffectiveBundleAssets } from '../../core/cardThemes';
import { PlayerAvatar } from '../../ui/PlayerAvatar';
import { resolveRoundClashWinner } from './lockstepFsm';
import { computeRoundWinningEdge } from './roundInsights';
import type { GameParticipant, VoxLadderMode } from '../../core/types';
import type { VoxRoundScore } from './types';

// Round summary view uses Lucide icons only (zero AI/dev branding).

interface RoundClashViewProps {
  round: number;
  totalRounds: number;
  ladderMode?: VoxLadderMode;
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
  readyCount?: number;
  iAmReady?: boolean;
  isFinalRound?: boolean;
  nextRoundPreview?: {
    round: number;
    tier: number;
    challengeTitle?: string;
    nextAskerName: string;
  } | null;
  onContinue: () => void;
}

export function RoundClashView({
  round,
  totalRounds,
  ladderMode,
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
  readyCount = 0,
  iAmReady = false,
  isFinalRound = false,
  nextRoundPreview = null,
  onContinue,
}: RoundClashViewProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const [recapOpen, setRecapOpen] = useState(false);

  const outcome = useMemo(() => resolveRoundClashWinner(roundScore), [roundScore]);
  const winningEdge = useMemo(
    () => computeRoundWinningEdge(roundScore, currentUserId),
    [roundScore, currentUserId]
  );
  const askerWon = !outcome.isTie && outcome.winnerUserId === roundScore.askerUserId;
  const answererWon = !outcome.isTie && outcome.winnerUserId === roundScore.answererUserId;

  const askerDeco = useMemo(
    () =>
      asker
        ? resolveEffectiveBundleAssets(asker.profileCardTheme, asker.cardSlots)?.avatarDeco
        : undefined,
    [asker]
  );
  const answererDeco = useMemo(
    () =>
      answerer
        ? resolveEffectiveBundleAssets(answerer.profileCardTheme, answerer.cardSlots)?.avatarDeco
        : undefined,
    [answerer]
  );
  const anySkinned = Boolean(askerDeco || answererDeco);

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

  const iAmAsker = String(roundScore.askerUserId) === String(currentUserId);
  const mySeatP = iAmAsker ? asker : answerer;
  const oppSeatP = iAmAsker ? answerer : asker;
  const mySeatDeco = iAmAsker ? askerDeco : answererDeco;
  const oppSeatDeco = iAmAsker ? answererDeco : askerDeco;
  const mySeatScore = iAmAsker ? roundScore.askerScore : roundScore.answererScore;
  const oppSeatScore = iAmAsker ? roundScore.answererScore : roundScore.askerScore;
  const mySeatWon = iAmAsker ? askerWon : answererWon;
  const oppSeatWon = iAmAsker ? answererWon : askerWon;
  const oppShort = (oppName || 'Opponent').trim().split(/\s+/)[0] || 'Opp';
  const hasRawRecap = Boolean(roundScore.questionText?.trim() || roundScore.answerText?.trim());
  const nextAskerLine = nextRoundPreview
    ? nextRoundPreview.nextAskerName === 'You'
      ? 'You ask next'
      : `${nextRoundPreview.nextAskerName} asks next`
    : '';

  const hasAcademicStats =
    Boolean(roundScore.askerAccuracy || roundScore.answererAccuracy || roundScore.askerWpm || roundScore.answererWpm);
  const hasChallengeMeta = Boolean(roundScore.challengeId);
  const chClearedCount = Math.min(2, Math.max(0, Number(roundScore.challengeClearedCount || 0)));
  const myAcc = iAmAsker ? roundScore.askerAccuracy ?? 0 : roundScore.answererAccuracy ?? 0;
  const oppAcc = iAmAsker ? roundScore.answererAccuracy ?? 0 : roundScore.askerAccuracy ?? 0;
  const myWpm = iAmAsker ? roundScore.askerWpm || 0 : roundScore.answererWpm || 0;
  const oppWpm = iAmAsker ? roundScore.answererWpm || 0 : roundScore.askerWpm || 0;

  return (
    <section className="flex flex-col gap-3 pt-2 pb-[calc(env(safe-area-inset-bottom)+14px)]">
      <m.div
        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.985, y: 8 }}
        animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
        exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
        transition={
          prefersReducedMotion
            ? { duration: 0.16 }
            : { type: 'spring', stiffness: 380, damping: 30 }
        }
        className="rounded-[28px] bg-white border border-[#E2E8F0] shadow-[0_8px_28px_rgba(15,23,42,0.05)] overflow-hidden text-center"
      >
        <div className="px-5 pt-5 pb-4 space-y-4">
          {/* Header Badge & Topic */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-center gap-1.5 flex-wrap">
              <span className="h-6 px-3 rounded-full bg-[#0F172A] text-white text-[10px] font-bold uppercase tracking-[0.06em] inline-flex items-center num-tabular">
                Round {round} of {totalRounds} Complete
              </span>
              {ladderMode && (
                <span className="h-6 px-2.5 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[#475569] text-[10px] font-semibold inline-flex items-center">
                  {ladderMode === 'pro' ? 'Pro' : ladderMode === 'relaxed' ? 'Relaxed' : 'Standard'}
                </span>
              )}
              {!isFinalRound && (
                <span
                  className={`h-6 px-2.5 rounded-full text-[10.5px] font-bold inline-flex items-center gap-1 border num-tabular ${
                    readyCount >= 2
                      ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
                      : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#475569]'
                  }`}
                >
                  {readyCount >= 1 && <Check className="w-3 h-3 text-[#059669]" strokeWidth={2.5} />}
                  <span>{Math.min(2, readyCount)}/2 Ready</span>
                </span>
              )}
            </div>
            <p className="text-[12px] font-medium text-[#64748B] truncate pt-0.5">{topicTitle}</p>
            {(roundScore.questionSource === 'backup' ||
              roundScore.askerTimedOut ||
              roundScore.answererTimedOut ||
              roundScore.askerSpeechMode === 'text_only' ||
              roundScore.answererSpeechMode === 'text_only') && (
              <div className="flex items-center justify-center gap-1.5 flex-wrap pt-0.5">
                {roundScore.questionSource === 'backup' && (
                  <span className="px-2 py-0.5 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[10px] font-semibold text-[#475569]">
                    Topic Question
                  </span>
                )}
                {(roundScore.askerTimedOut || roundScore.answererTimedOut) && (
                  <span className="px-2 py-0.5 rounded-full bg-[#FFFBEB] border border-[#FDE68A] text-[10px] font-semibold text-[#92400E]">
                    Timed Out
                  </span>
                )}
                {(roundScore.askerSpeechMode === 'text_only' || roundScore.answererSpeechMode === 'text_only') && (
                  <span className="px-2 py-0.5 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[10px] font-semibold text-[#64748B]">
                    No Voice
                  </span>
                )}
              </div>
            )}
            <div className="flex items-center justify-center gap-2 pt-0.5">
              {outcome.isTie ? (
                <Scale className="w-5 h-5 text-[#0284C7]" strokeWidth={2} />
              ) : (
                <Crown className="w-5 h-5 text-[#D97706]" strokeWidth={2} />
              )}
              <h2 className="text-[22px] font-black text-[#0F172A] tracking-[-0.02em] leading-tight">
                {headline}
              </h2>
            </div>
          </div>

          {/* Dual Avatar Score Stage — fixed [YOU left | Opponent right], generous w-16 h-16 safe zones */}
          <div className="rounded-2xl bg-[#F8FAFC] px-3 py-3.5 space-y-2.5">
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              {/* YOU Slot (always Left) */}
              <div className="flex flex-col items-center min-w-0">
                <div
                  className={`flex items-center justify-center overflow-visible ${
                    anySkinned ? 'w-16 h-16' : 'w-14 h-14'
                  }`}
                >
                  <PlayerAvatar
                    userId={mySeatP?.userId || currentUserId}
                    displayName={mySeatP?.displayName || 'You'}
                    avatarUrl={mySeatP?.avatarUrl || mySeatP?.photoUrl}
                    decorationUrl={mySeatDeco}
                    isOnline={true}
                    presenceStatus="in_room"
                    size="md"
                    showPresenceDot={false}
                  />
                </div>
                <div className="mt-1 flex items-center justify-center gap-1 max-w-full">
                  <p className="text-[12.5px] font-black text-[#0F172A] truncate">You</p>
                  <span className="px-1.5 py-0.5 rounded bg-[#EFF6FF] text-[8.5px] font-black uppercase text-[#0284C7] leading-none shrink-0">
                    YOU
                  </span>
                </div>
                <span
                  className={`mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[9.5px] font-bold uppercase tracking-[0.04em] ${
                    iAmAsker
                      ? 'bg-[#EFF6FF] border-[#BAE6FD] text-[#0369A1]'
                      : 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
                  }`}
                >
                  {iAmAsker ? <PenLine className="w-2.5 h-2.5" strokeWidth={2.2} /> : <Mic className="w-2.5 h-2.5" strokeWidth={2.2} />}
                  <span>{iAmAsker ? 'Asker' : 'Answerer'}</span>
                </span>
                <p className="mt-1.5 text-[28px] font-black text-[#0284C7] num-tabular leading-none">
                  {mySeatScore}
                </p>
                {mySeatWon && (
                  <span className="mt-1 inline-flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-[0.04em] text-[#B45309]">
                    <Crown className="w-3 h-3 text-[#D97706]" strokeWidth={2.2} />
                    <span>Winner</span>
                  </span>
                )}
              </div>

              <div className="w-7 h-7 rounded-full bg-white border border-[#E2E8F0] flex items-center justify-center text-[9.5px] font-black text-[#64748B] shrink-0">
                VS
              </div>

              {/* Opponent Slot (always Right) */}
              <div className="flex flex-col items-center min-w-0">
                <div
                  className={`flex items-center justify-center overflow-visible ${
                    anySkinned ? 'w-16 h-16' : 'w-14 h-14'
                  }`}
                >
                  <PlayerAvatar
                    userId={oppSeatP?.userId || (iAmAsker ? roundScore.answererUserId : roundScore.askerUserId)}
                    displayName={oppSeatP?.displayName || oppName}
                    avatarUrl={oppSeatP?.avatarUrl || oppSeatP?.photoUrl}
                    decorationUrl={oppSeatDeco}
                    isOnline={true}
                    presenceStatus="in_room"
                    size="md"
                    showPresenceDot={false}
                  />
                </div>
                <p className="text-[12.5px] font-black text-[#0F172A] truncate max-w-full mt-1">
                  {oppSeatP?.displayName || oppShort}
                </p>
                <span
                  className={`mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[9.5px] font-bold uppercase tracking-[0.04em] ${
                    !iAmAsker
                      ? 'bg-[#EFF6FF] border-[#BAE6FD] text-[#0369A1]'
                      : 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
                  }`}
                >
                  {!iAmAsker ? <PenLine className="w-2.5 h-2.5" strokeWidth={2.2} /> : <Mic className="w-2.5 h-2.5" strokeWidth={2.2} />}
                  <span>{!iAmAsker ? 'Asker' : 'Answerer'}</span>
                </span>
                <p className="mt-1.5 text-[28px] font-black text-[#059669] num-tabular leading-none">
                  {oppSeatScore}
                </p>
                {oppSeatWon && (
                  <span className="mt-1 inline-flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-[0.04em] text-[#B45309]">
                    <Crown className="w-3 h-3 text-[#D97706]" strokeWidth={2.2} />
                    <span>Winner</span>
                  </span>
                )}
              </div>
            </div>

            {/* Deterministic Winning Edge Pill */}
            <p className="text-[11px] font-semibold text-[#334155] bg-white border border-[#E2E8F0] rounded-full px-3 py-1 inline-block">
              {winningEdge.edgeSummary}
            </p>
          </div>
        </div>

        {/* 4-Axis Visual Comparison (hidden cleanly for legacy rounds without wr/sp/tp/fl!) */}
        {winningEdge.hasAxisBreakdown && (
          <div className="border-t border-[#E2E8F0] px-5 py-3 space-y-2 text-left num-tabular">
            <div className="flex items-center justify-between text-[9.5px] font-bold uppercase tracking-[0.04em] text-[#64748B]">
              <span className="text-[#0284C7]">You</span>
              <span>Axis Comparison</span>
              <span className="text-[#059669]">{oppShort}</span>
            </div>
            {winningEdge.axes.map((axis) => (
              <div key={axis.label} className="grid grid-cols-[30px_1fr_auto_1fr_30px] items-center gap-2">
                <span className="text-[11px] font-bold text-[#0284C7] text-left">{axis.myVal}</span>
                <div className="h-1.5 rounded-full bg-[#EFF6FF] overflow-hidden flex justify-end">
                  <div
                    className="h-full rounded-full bg-[#0284C7]"
                    style={{ width: `${Math.max(4, Math.min(100, axis.myVal))}%` }}
                  />
                </div>
                <span className="text-[10px] font-semibold text-[#475569] w-14 text-center">
                  {axis.label}
                </span>
                <div className="h-1.5 rounded-full bg-[#ECFDF5] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#059669]"
                    style={{ width: `${Math.max(4, Math.min(100, axis.oppVal))}%` }}
                  />
                </div>
                <span className="text-[11px] font-bold text-[#059669] text-right">{axis.oppVal}</span>
              </div>
            ))}
          </div>
        )}

        {/* Academic Breakdown Hairline Strip (Accuracy / Pace WPM / Challenge) */}
        {(hasAcademicStats || hasChallengeMeta) && (
          <div className="border-t border-[#E2E8F0] grid grid-cols-3 divide-x divide-[#E2E8F0] num-tabular">
            <div className="py-2.5 px-2 flex flex-col items-center gap-0.5">
              <p className="text-[9.5px] font-semibold uppercase tracking-[0.03em] text-[#64748B]">
                Accuracy
              </p>
              <p className="text-[12px] font-bold text-[#0F172A] leading-tight">
                <span className="text-[#0284C7]">{myAcc}%</span>
                <span className="text-[#CBD5E1] mx-1">·</span>
                <span className="text-[#059669]">{oppAcc}%</span>
              </p>
            </div>
            <div className="py-2.5 px-2 flex flex-col items-center gap-0.5">
              <p className="text-[9.5px] font-semibold uppercase tracking-[0.03em] text-[#64748B]">
                Pace (WPM)
              </p>
              <p className="text-[12px] font-bold text-[#0F172A] leading-tight">
                <span className="text-[#0284C7]">{myWpm || '--'}</span>
                <span className="text-[#CBD5E1] mx-1">·</span>
                <span className="text-[#059669]">{oppWpm || '--'}</span>
              </p>
            </div>
            <div className="py-2.5 px-2 flex flex-col items-center gap-0.5">
              <p className="text-[9.5px] font-semibold uppercase tracking-[0.03em] text-[#64748B]">
                Challenge
              </p>
              <p
                className={`text-[12px] font-bold leading-tight ${
                  chClearedCount > 0 ? 'text-[#059669]' : 'text-[#64748B]'
                }`}
              >
                {hasChallengeMeta ? `${chClearedCount} / 2 Cleared` : '--'}
              </p>
            </div>
          </div>
        )}

        {/* Strict Privacy Q&A Recap (collapsible, raw text ONLY — zero fixes, zero opponent transcripts!) */}
        {hasRawRecap && (
          <div className="border-t border-[#E2E8F0] text-left">
            <button
              type="button"
              onClick={() => setRecapOpen((prev) => !prev)}
              className="w-full px-5 py-2.5 flex items-center justify-between gap-2 text-[11px] font-semibold text-[#475569] hover:bg-[#F8FAFC] transition-colors"
            >
              <span>Q&amp;A Recap</span>
              {recapOpen ? (
                <ChevronUp className="w-3.5 h-3.5 text-[#94A3B8]" strokeWidth={2} />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#94A3B8]" strokeWidth={2} />
              )}
            </button>
            {recapOpen && (
              <div className="px-5 pb-3.5 space-y-2 text-[12px] leading-snug">
                {roundScore.questionText?.trim() && (
                  <p className="text-[#0F172A]">
                    <span className="font-bold text-[#0284C7] mr-1">Q:</span>
                    <span>&ldquo;{roundScore.questionText.trim()}&rdquo;</span>
                  </p>
                )}
                {roundScore.answerText?.trim() && (
                  <p className="text-[#334155]">
                    <span className="font-bold text-[#059669] mr-1">A:</span>
                    <span>&ldquo;{roundScore.answerText.trim()}&rdquo;</span>
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Hairline Cumulative Match Total Strip */}
        <div className="border-t border-[#E2E8F0] px-5 py-3 flex items-center justify-between gap-2 num-tabular">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[10.5px] font-bold uppercase text-[#0284C7]">You</span>
            <span className="text-[16px] font-black text-[#0F172A]">{myTotal}</span>
          </div>
          <span className="text-[10px] font-semibold uppercase tracking-[0.05em] text-[#94A3B8]">
            Match Total
          </span>
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[16px] font-black text-[#0F172A]">{oppTotal}</span>
            <span className="text-[10.5px] font-bold uppercase text-[#059669] truncate">
              {oppShort}
            </span>
          </div>
        </div>

        {/* Next Round Preview Strip (multi-round only — single clean countdown lives in CTA below!) */}
        {!isFinalRound && nextRoundPreview && (
          <div className="border-t border-[#E2E8F0] bg-[#F8FAFC] px-5 py-3 flex items-center justify-between gap-2.5 text-left">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-full bg-[#EFF6FF] border border-[#DBEAFE] flex items-center justify-center shrink-0">
                <Award className="w-3.5 h-3.5 text-[#0284C7]" strokeWidth={2} />
              </div>
              <div className="min-w-0">
                <p className="text-[11.5px] font-bold text-[#0F172A] truncate">
                  Next: Round {nextRoundPreview.round} · Tier {nextRoundPreview.tier}
                  {nextRoundPreview.challengeTitle ? ` · ${nextRoundPreview.challengeTitle}` : ''}
                </p>
                <p className="text-[11px] font-medium text-[#64748B] truncate">{nextAskerLine}</p>
              </div>
            </div>
            <span className="h-6 px-2.5 rounded-full bg-white border border-[#E2E8F0] text-[10px] font-bold text-[#0369A1] inline-flex items-center shrink-0">
              Up Next
            </span>
          </div>
        )}
      </m.div>

      {/* Primary Gate CTA — Tactile 2.5D Lip Button */}
      <button
        type="button"
        disabled={!isFinalRound && iAmReady}
        onClick={onContinue}
        className={`w-full h-[50px] rounded-2xl text-[14px] font-black tracking-wide inline-flex items-center justify-center gap-2 transition-colors ${
          !isFinalRound && iAmReady
            ? 'bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0] cursor-default'
            : 'tactile-25d tactile-25d-interactive bg-[#0EA5E9] border-[#0284C7] text-white'
        }`}
        style={
          !isFinalRound && iAmReady
            ? undefined
            : { ['--lip-color' as string]: '#0284C7' }
        }
      >
        {!isFinalRound && iAmReady ? (
          <>
            <Check className="w-4 h-4" strokeWidth={2.5} />
            <span>
              Waiting for Opponent ({Math.min(2, readyCount)}/2)
              {typeof countdownSec === 'number' && countdownSec > 0 ? ` · ${countdownSec}s` : ''}
            </span>
          </>
        ) : (
          <>
            <span>
              {isFinalRound && typeof countdownSec === 'number' && countdownSec > 0
                ? `${continueLabel} (${countdownSec}s)`
                : !isFinalRound && typeof countdownSec === 'number' && countdownSec > 0
                ? `${continueLabel} · Auto ${countdownSec}s`
                : continueLabel}
            </span>
            <ArrowRight className="w-4 h-4" strokeWidth={2.2} />
          </>
        )}
      </button>
    </section>
  );
}
