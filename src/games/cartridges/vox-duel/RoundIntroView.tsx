// Precision Casino-Carousel Round Intro Lobby (Revision 53)
// - 7.5s server-synced lobby window (~2.85s smooth reel spin + ~4.65s reading/thinking time!)
// - Pure-GPU pop settle + simple 14-piece paper confetti burst drifting gently down (0 canvas, 0 rAF, auto-clears!)
// - Bigger md (44px) avatars w/ full avatarDeco skin parity + prominent ASKER / ANSWERER role widgets
// - Clean Google Gemini-style 4-point star icon replacing Sparkles in the Challenge bar
// - ZERO AudioContext ticks, ZERO backdrop-blur, ZERO emojis; decelerating Telegram Haptics only.
import React, { useEffect, useMemo } from 'react';
import { m, useReducedMotion } from 'framer-motion';
import { ArrowLeftRight, ArrowRight, Flame, Mic, PenLine, Shuffle } from 'lucide-react';
import { haptics } from '../../../services/tgServerless';
import { resolveEffectiveBundleAssets } from '../../core/cardThemes';
import { PlayerAvatar } from '../../ui/PlayerAvatar';
import { pickTopicReelCandidates } from './matchConfig';
import { TIER_META, type ChallengeSpec } from './challengeMatrix';
import type { GameParticipant, VoxLadderMode, VoxPaceMode, VoxRoleMode } from '../../core/types';
import type { TopicCard } from './types';

export const ROUND_INTRO_MS = 7500;
export const ROUND_INTRO_REDUCED_MS = 1800;
const REEL_ITEM_HEIGHT = 44;
const REEL_WINDOW_HEIGHT = 112; // Generous 2.55x drum window for graceful fading neighbors
const REEL_PAD_Y = (REEL_WINDOW_HEIGHT - REEL_ITEM_HEIGHT) / 2;
const REEL_MASK_IMAGE =
  'linear-gradient(to bottom, transparent 0%, black 26%, black 74%, transparent 100%)';

const OUTDOOR_TRAVEL_IDS = new Set([
  'forests',
  'ocean-beaches',
  'mountains',
  'camping-nature',
]);

// Deterministic lightweight paper confetti pieces (zero Math.random during render!)
const CONFETTI_PIECES: Array<{
  w: number;
  h: number;
  color: string;
  x1: string;
  x2: string;
  delay: string;
  dur: string;
}> = [
  { w: 6, h: 10, color: '#0EA5E9', x1: '-92px', x2: '-128px', delay: '0ms', dur: '1.55s' },
  { w: 5, h: 9, color: '#6366F1', x1: '-70px', x2: '-98px', delay: '40ms', dur: '1.65s' },
  { w: 6, h: 6, color: '#10B981', x1: '-52px', x2: '-74px', delay: '15ms', dur: '1.48s' },
  { w: 5, h: 11, color: '#F59E0B', x1: '-34px', x2: '-56px', delay: '60ms', dur: '1.70s' },
  { w: 6, h: 8, color: '#38BDF8', x1: '-18px', x2: '-32px', delay: '25ms', dur: '1.52s' },
  { w: 5, h: 10, color: '#EC4899', x1: '-4px', x2: '-14px', delay: '75ms', dur: '1.62s' },
  { w: 6, h: 9, color: '#14B8A6', x1: '10px', x2: '20px', delay: '10ms', dur: '1.56s' },
  { w: 5, h: 6, color: '#8B5CF6', x1: '26px', x2: '44px', delay: '50ms', dur: '1.68s' },
  { w: 6, h: 10, color: '#F59E0B', x1: '42px', x2: '68px', delay: '30ms', dur: '1.50s' },
  { w: 5, h: 9, color: '#0EA5E9', x1: '60px', x2: '88px', delay: '65ms', dur: '1.72s' },
  { w: 6, h: 7, color: '#10B981', x1: '78px', x2: '112px', delay: '20ms', dur: '1.58s' },
  { w: 5, h: 10, color: '#6366F1', x1: '96px', x2: '132px', delay: '55ms', dur: '1.66s' },
  { w: 5, h: 5, color: '#F97316', x1: '-12px', x2: '-4px', delay: '95ms', dur: '1.46s' },
  { w: 6, h: 6, color: '#0284C7', x1: '16px', x2: '28px', delay: '85ms', dur: '1.60s' },
];

function resolveTopicDomainLabel(topic: TopicCard): string {
  if (topic.isCustomIdea) return 'Custom Idea';
  if (topic.category === 'Travel & Culture' && OUTDOOR_TRAVEL_IDS.has(topic.id)) {
    return 'Travel & Nature';
  }
  return topic.domain || topic.category;
}

/** Authentic clean geometric Google Gemini-style 4-point star icon */
function GeminiStarIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="paGeminiStarGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#0EA5E9" />
          <stop offset="55%" stopColor="#3B82F6" />
          <stop offset="100%" stopColor="#6366F1" />
        </linearGradient>
      </defs>
      <path
        fill="url(#paGeminiStarGrad)"
        d="M12 2C12.45 7.55 16.45 11.55 22 12C16.45 12.45 12.45 16.45 12 22C11.55 16.45 7.55 12.45 2 12C7.55 11.55 11.55 7.55 12 2Z"
      />
    </svg>
  );
}

interface RoundIntroViewProps {
  roomSeed: number;
  round: number;
  totalRounds: number;
  roleMode: VoxRoleMode;
  paceMode: VoxPaceMode;
  ladderMode?: VoxLadderMode;
  isSolo: boolean;
  topic: TopicCard;
  topicCategory?: string;
  challenge?: ChallengeSpec | null;
  asker: GameParticipant | null;
  answerer: GameParticipant | null;
  isMyAskerTurn: boolean;
  scoreboard?: {
    myLabel: string;
    myTotal: number;
    oppLabel: string;
    oppTotal: number;
  } | null;
  phaseEndsAt?: number | null;
  onSkip?: () => void;
}

function IntroAvatarSeat({
  participant,
  fallbackId,
  fallbackName,
  roleLabel,
  roleHint,
  roleTone,
  decoUrl,
}: {
  participant: GameParticipant | null;
  fallbackId: string;
  fallbackName: string;
  roleLabel: 'Asker' | 'Answerer';
  roleHint: string;
  roleTone: 'sky' | 'emerald';
  decoUrl?: string;
}) {
  const name = participant?.displayName || fallbackName;
  const isAsker = roleTone === 'sky';
  return (
    <div className="flex flex-col items-center min-w-0">
      <div
        className={`flex items-center justify-center ${
          decoUrl
            ? 'w-16 h-16'
            : `w-14 h-14 my-1 rounded-full p-0.5 ring-2 ${isAsker ? 'ring-[#38BDF8]/70' : 'ring-[#10B981]/65'}`
        }`}
      >
        <PlayerAvatar
          userId={participant?.userId || fallbackId}
          displayName={name}
          avatarUrl={participant?.avatarUrl || participant?.photoUrl}
          decorationUrl={decoUrl}
          isOnline={true}
          presenceStatus="in_room"
          size="md"
          showPresenceDot={false}
        />
      </div>
      <p className="text-[12.5px] font-black text-[#0F172A] truncate w-full leading-tight mt-0.5">
        {name}
      </p>
      {/* Prominent clear role widget so both players immediately know who asks & who answers */}
      <div
        className={`mt-1.5 w-full max-w-[118px] rounded-xl px-2 py-1 border border-b-2 flex flex-col items-center ${
          isAsker
            ? 'bg-[#F0F9FF] border-[#BAE6FD] border-b-[#38BDF8] text-[#0369A1]'
            : 'bg-[#ECFDF5] border-[#A7F3D0] border-b-[#34D399] text-[#047857]'
        }`}
      >
        <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-[0.05em] leading-none">
          {isAsker ? (
            <PenLine className="w-3 h-3" strokeWidth={2.4} />
          ) : (
            <Mic className="w-3 h-3" strokeWidth={2.4} />
          )}
          <span>{roleLabel}</span>
        </span>
        <span className="text-[9px] font-bold opacity-80 leading-tight mt-0.5">
          {roleHint}
        </span>
      </div>
    </div>
  );
}

export function RoundIntroView({
  roomSeed,
  round,
  totalRounds,
  roleMode,
  paceMode,
  ladderMode = 'standard',
  isSolo,
  topic,
  topicCategory = 'all',
  challenge = null,
  asker,
  answerer,
  isMyAskerTurn,
  scoreboard = null,
  phaseEndsAt = null,
  onSkip,
}: RoundIntroViewProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const [reelSettled, setReelSettled] = React.useState(false);
  const [showConfetti, setShowConfetti] = React.useState(false);
  const endsAtRef = React.useRef<number>(
    phaseEndsAt && phaseEndsAt > 0 ? phaseEndsAt : Date.now() + ROUND_INTRO_MS
  );
  if (phaseEndsAt && phaseEndsAt > 0 && Math.abs(phaseEndsAt - endsAtRef.current) > 400) {
    endsAtRef.current = phaseEndsAt;
  }
  const [remainingMs, setRemainingMs] = React.useState<number>(() =>
    Math.max(0, endsAtRef.current - Date.now())
  );

  useEffect(() => {
    setReelSettled(false);
    setShowConfetti(false);
  }, [round, topic.id]);

  // Auto-unmount paper confetti DOM nodes once drift animation finishes (zero leftover layers)
  useEffect(() => {
    if (!showConfetti) return;
    const t = window.setTimeout(() => setShowConfetti(false), 1850);
    return () => window.clearTimeout(t);
  }, [showConfetti]);

  useEffect(() => {
    const tick = () => {
      setRemainingMs(Math.max(0, endsAtRef.current - Date.now()));
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [round]);

  const countdownSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const progressPct = Math.max(0, Math.min(100, (remainingMs / ROUND_INTRO_MS) * 100));

  // Build smooth 13-slot casino carousel reel from the exact (domain, ladder) partition
  const reelTopics = useMemo(() => {
    const candidates = pickTopicReelCandidates(
      roomSeed,
      Math.max(0, round - 1),
      7,
      topic,
      topicCategory,
      ladderMode
    );
    if (candidates.length <= 1) return [topic];
    const warmPass = candidates.slice(0, candidates.length - 1);
    return [...warmPass, ...candidates];
  }, [roomSeed, round, topic, topicCategory, ladderMode]);

  const finalOffsetY = -((reelTopics.length - 1) * REEL_ITEM_HEIGHT);
  const isSwapArc = !isSolo && roleMode === 'one_by_one' && round >= 2;
  const roleBadgeLabel = isSolo
    ? 'Solo Training'
    : roleMode === 'random'
    ? 'Random Draw'
    : round === 1
    ? '1-by-1 Draw'
    : '1-by-1 Swap';

  const askerDeco = resolveEffectiveBundleAssets(
    asker?.profileCardTheme,
    asker?.cardSlots
  )?.avatarDeco;
  const answererDeco = resolveEffectiveBundleAssets(
    answerer?.profileCardTheme,
    answerer?.cardSlots
  )?.avatarDeco;

  // Decelerating Telegram Haptics (ZERO AudioContext -> 0% AVAudioSession/WebRTC risk on iOS!)
  useEffect(() => {
    if (prefersReducedMotion) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const schedule: Array<[number, 'light' | 'medium']> = [
      [850, 'light'],
      [1350, 'light'],
      [1820, 'light'],
      [2300, 'light'],
      [2860, 'medium'],
    ];
    const timers = schedule.map(([delayMs, style]) =>
      window.setTimeout(() => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        haptics.tap(style);
      }, delayMs)
    );
    return () => {
      for (const id of timers) window.clearTimeout(id);
    };
  }, [prefersReducedMotion, round]);

  const showMiniScoreboard = !isSolo && round >= 2 && Boolean(scoreboard);
  const domainLabel = resolveTopicDomainLabel(topic);

  return (
    <section
      className="flex flex-col items-center justify-center pt-1 pb-2"
      style={{ perspective: 1000 }}
    >
      <m.div
        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.985, y: 6 }}
        animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.98, y: -6 }}
        transition={
          prefersReducedMotion
            ? { duration: 0.2, ease: 'easeOut' }
            : { type: 'spring', stiffness: 420, damping: 34 }
        }
        className="relative overflow-hidden w-full rounded-[26px] bg-white border border-[#E2E8F0] shadow-[0_8px_24px_rgba(15,23,42,0.05)] px-4 py-4 space-y-3 text-center"
      >
        {/* Header Pills & Role Lead */}
        <div className="space-y-2">
          <div className="flex items-center justify-center gap-1.5 flex-wrap">
            <span className="h-6 px-2.5 rounded-full bg-[#0F172A] text-white text-[10px] font-black uppercase tracking-[0.06em] inline-flex items-center num-tabular">
              Round {round} of {totalRounds}
            </span>
            <span className="h-6 px-2.5 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[#475569] text-[10px] font-extrabold inline-flex items-center gap-1">
              {roleMode === 'random' ? (
                <Shuffle className="w-2.5 h-2.5 text-[#0284C7]" strokeWidth={2.4} />
              ) : (
                <ArrowLeftRight className="w-2.5 h-2.5 text-[#0284C7]" strokeWidth={2.4} />
              )}
              <span>{roleBadgeLabel}</span>
            </span>
            {paceMode === 'blitz' && (
              <span className="h-6 px-2.5 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[#047857] text-[10px] font-extrabold inline-flex items-center gap-0.5">
                <Flame className="w-2.5 h-2.5" strokeWidth={2.4} />
                <span>Blitz</span>
              </span>
            )}
          </div>

          {showMiniScoreboard && scoreboard && (
            <div className="inline-flex items-center gap-2 px-3 py-0.5 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[10.5px] font-extrabold num-tabular">
              <span className="text-[#0284C7]">
                {scoreboard.myLabel} {scoreboard.myTotal}
              </span>
              <span className="text-[#CBD5E1]">·</span>
              <span className="text-[#475569]">
                {scoreboard.oppLabel} {scoreboard.oppTotal}
              </span>
            </div>
          )}

          <h2 className="text-[19px] font-black text-[#0F172A] tracking-[-0.02em] leading-tight">
            {isSolo
              ? 'Ask, Then Answer'
              : isMyAskerTurn
              ? 'You Ask This Round'
              : `${asker?.displayName || 'Opponent'} Asks First`}
          </h2>
        </div>

        {/* Bigger Role Matchup Card w/ md (44px) Skinned Avatars & Clear Role Widgets */}
        {!isSolo && (
          <div className="relative" style={{ perspective: 1000 }}>
            {prefersReducedMotion ? (
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 py-2.5">
                <IntroAvatarSeat
                  participant={asker}
                  fallbackId="asker"
                  fallbackName="Asker"
                  roleLabel="Asker"
                  roleHint="Writes Question"
                  roleTone="sky"
                  decoUrl={askerDeco}
                />
                <div className="w-8 h-8 rounded-full bg-white border border-[#E2E8F0] flex items-center justify-center text-[#64748B] shrink-0">
                  <ArrowLeftRight className="w-3.5 h-3.5" strokeWidth={2.2} />
                </div>
                <IntroAvatarSeat
                  participant={answerer}
                  fallbackId="answerer"
                  fallbackName="Answerer"
                  roleLabel="Answerer"
                  roleHint="Replies Live"
                  roleTone="emerald"
                  decoUrl={answererDeco}
                />
              </div>
            ) : isSwapArc ? (
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 py-2.5">
                <m.div
                  initial={{ x: '110%', opacity: 0.7 }}
                  animate={{ x: '0%', y: [0, -8, 0], opacity: 1 }}
                  transition={{ delay: 0.14, duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                  style={{ willChange: reelSettled ? 'auto' : 'transform, opacity' }}
                >
                  <IntroAvatarSeat
                    participant={asker}
                    fallbackId="asker"
                    fallbackName="Asker"
                    roleLabel="Asker"
                    roleHint="Writes Question"
                    roleTone="sky"
                    decoUrl={askerDeco}
                  />
                </m.div>

                <m.div
                  initial={{ rotate: 0 }}
                  animate={{ rotate: 180 }}
                  transition={{ delay: 0.14, duration: 0.56, ease: [0.22, 1, 0.36, 1] }}
                  className="w-8 h-8 rounded-full bg-white border border-[#E2E8F0] flex items-center justify-center text-[#0284C7] shrink-0"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" strokeWidth={2.2} />
                </m.div>

                <m.div
                  initial={{ x: '-110%', opacity: 0.7 }}
                  animate={{ x: '0%', y: [0, 8, 0], opacity: 1 }}
                  transition={{ delay: 0.14, duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                  style={{ willChange: reelSettled ? 'auto' : 'transform, opacity' }}
                >
                  <IntroAvatarSeat
                    participant={answerer}
                    fallbackId="answerer"
                    fallbackName="Answerer"
                    roleLabel="Answerer"
                    roleHint="Replies Live"
                    roleTone="emerald"
                    decoUrl={answererDeco}
                  />
                </m.div>
              </div>
            ) : (
              <m.div
                initial={{ rotateY: 360, scale: 0.96, opacity: 0.6 }}
                animate={{ rotateY: 0, scale: 1, opacity: 1 }}
                transition={{ delay: 0.08, duration: 0.58, ease: [0.16, 1, 0.3, 1] }}
                className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 py-2.5"
                style={{ transformStyle: 'preserve-3d', willChange: reelSettled ? 'auto' : 'transform, opacity' }}
              >
                <IntroAvatarSeat
                  participant={asker}
                  fallbackId="asker"
                  fallbackName="Asker"
                  roleLabel="Asker"
                  roleHint="Writes Question"
                  roleTone="sky"
                  decoUrl={askerDeco}
                />
                <div className="w-8 h-8 rounded-full bg-white border border-[#E2E8F0] flex items-center justify-center text-[#64748B] shrink-0">
                  <ArrowLeftRight className="w-3.5 h-3.5" strokeWidth={2.2} />
                </div>
                <IntroAvatarSeat
                  participant={answerer}
                  fallbackId="answerer"
                  fallbackName="Answerer"
                  roleLabel="Answerer"
                  roleHint="Replies Live"
                  roleTone="emerald"
                  decoUrl={answererDeco}
                />
              </m.div>
            )}
          </div>
        )}

        {/* Casino Carousel Topic Draw + Pop Settle + Paper Confetti Burst */}
        <div className="relative pt-1 space-y-2">
          <div className="flex items-center justify-center gap-1.5">
            <span className="text-[10px] font-black uppercase tracking-[0.06em] text-[#0284C7]">
              {domainLabel}
            </span>
            {topic.cefr && (
              <span className="px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[9.5px] font-extrabold text-[#475569] leading-none">
                {topic.cefr}
              </span>
            )}
          </div>

          <div className="relative">
            {/* Pure-CSS drifting celebration paper confetti (auto-unmounts after 1.85s) */}
            {showConfetti && !prefersReducedMotion && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-0 right-0 top-1/2 z-30 h-0 overflow-visible"
              >
                {CONFETTI_PIECES.map((c, idx) => (
                  <span
                    key={idx}
                    className="pa-confetti-piece"
                    style={{
                      width: c.w,
                      height: c.h,
                      backgroundColor: c.color,
                      ['--cf-x1' as string]: c.x1,
                      ['--cf-x2' as string]: c.x2,
                      ['--cf-delay' as string]: c.delay,
                      ['--cf-dur' as string]: c.dur,
                    }}
                  />
                ))}
              </div>
            )}

            <div
              className={`relative overflow-hidden mx-auto w-full rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] ${
                reelSettled && !prefersReducedMotion ? 'pa-pop-settle' : ''
              }`}
              style={{ height: REEL_WINDOW_HEIGHT }}
            >
              {/* Center lock frame */}
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute left-2.5 right-2.5 rounded-xl bg-white border transition-colors duration-300 z-[1] ${
                  reelSettled || prefersReducedMotion
                    ? 'border-[#0EA5E9] shadow-[0_3px_12px_rgba(14,165,233,0.16)]'
                    : 'border-[#E2E8F0]'
                }`}
                style={{ top: REEL_PAD_Y, height: REEL_ITEM_HEIGHT }}
              />

              <div
                className="relative z-[2] w-full h-full overflow-hidden"
                style={{
                  maskImage: prefersReducedMotion ? undefined : REEL_MASK_IMAGE,
                  WebkitMaskImage: prefersReducedMotion ? undefined : REEL_MASK_IMAGE,
                }}
              >
                {prefersReducedMotion ? (
                  <div
                    className="flex items-center justify-center text-[18px] font-black text-[#0F172A] tracking-[-0.02em] truncate px-5"
                    style={{ height: REEL_ITEM_HEIGHT, marginTop: REEL_PAD_Y }}
                  >
                    {topic.title}
                  </div>
                ) : (
                  <m.div
                    initial={{ y: REEL_PAD_Y }}
                    animate={{ y: REEL_PAD_Y + finalOffsetY }}
                    transition={{
                      delay: 0.4,
                      duration: 2.45,
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    onAnimationComplete={() => {
                      setReelSettled(true);
                      setShowConfetti(true);
                      haptics.success();
                    }}
                    className="flex flex-col"
                    style={{ willChange: reelSettled ? 'auto' : 'transform' }}
                  >
                    {reelTopics.map((item, idx) => (
                      <div
                        key={`${item.id}-${idx}`}
                        className="flex items-center justify-center text-[18px] font-black text-[#0F172A] tracking-[-0.02em] truncate px-5"
                        style={{ height: REEL_ITEM_HEIGHT }}
                      >
                        {item.title}
                      </div>
                    ))}
                  </m.div>
                )}
              </div>
            </div>
          </div>

          {/* Continuous prompt slot (never leaves a blank awkward gap!) */}
          <p className="min-h-[34px] text-[12px] font-medium text-[#475569] leading-snug line-clamp-2 px-1 flex items-center justify-center">
            {reelSettled || prefersReducedMotion
              ? topic.angle || topic.ideaPrompt || topic.hint
              : `Spinning ${domainLabel} carousel...`}
          </p>

          {/* Clean Structured Challenge Strip w/ Google Gemini-style 4-point star icon */}
          {challenge && (
            <div className="w-full rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2 flex items-center justify-between gap-2 text-left">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-white border border-[#E2E8F0] shadow-[0_1px_4px_rgba(15,23,42,0.04)] flex items-center justify-center shrink-0">
                  <GeminiStarIcon className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-[9.5px] font-extrabold uppercase tracking-[0.05em] text-[#0284C7] leading-none">
                    Tier {challenge.tier} · {TIER_META[challenge.tier].name}
                  </p>
                  <p className="text-[12.5px] font-black text-[#0F172A] truncate leading-tight mt-0.5">
                    {challenge.title}
                  </p>
                </div>
              </div>
              {challenge.coinMultiplier > 1 ? (
                <span className="px-2 py-0.5 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[10.5px] font-black text-[#047857] shrink-0 num-tabular">
                  x{challenge.coinMultiplier.toFixed(2)}
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full bg-white border border-[#E2E8F0] text-[10px] font-extrabold text-[#64748B] shrink-0">
                  Bonus
                </span>
              )}
            </div>
          )}
        </div>

        {/* Clean Server-Synced 7.5s Lobby Progress Bar */}
        <div className="space-y-1.5 pt-0.5">
          <div className="flex items-center justify-between text-[11px] font-extrabold text-[#475569] num-tabular">
            <span className="text-[#0284C7]">
              {!reelSettled && !prefersReducedMotion
                ? `Selecting topic for Round ${round}...`
                : countdownSec > 0
                ? `Starting Round ${round} in ${countdownSec}s`
                : `Entering Round ${round}...`}
            </span>
            <span className="text-[#64748B]">{countdownSec}s</span>
          </div>
          <div className="h-2 rounded-full bg-[#F1F5F9] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#0EA5E9] transition-[width] duration-200 ease-linear"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {isSolo && onSkip && (
          <div className="pt-0.5 flex justify-end">
            <button
              type="button"
              onClick={() => {
                haptics.tap('light');
                onSkip();
              }}
              className="tactile-25d tactile-25d-interactive h-9 px-4 rounded-xl bg-white border-[#CBD5E1] text-[11.5px] font-black uppercase tracking-wide text-[#0369A1] inline-flex items-center gap-1"
              style={{ ['--lip-color' as string]: '#CBD5E1' }}
            >
              <span>Skip</span>
              <ArrowRight className="w-3.5 h-3.5" strokeWidth={2.5} />
            </button>
          </div>
        )}
      </m.div>
    </section>
  );
}
