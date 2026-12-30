// Precision Cylindrical-Drum Round Intro Lobby (VoxDuel v2.5)
// - Fixed [You, Opponent] spatial order matching VoiceGlassDock (zero "Where am I?" confusion)
// - 3 distinct deterministic role animations derived from roomSeed + round (ZERO Math.random()):
//     * Fair Draw (1R or 1-by-1 R1): Spotlight Ping-Pong (~0.9s)
//     * 1-by-1 Swap (R2+): Curved Lane Arcs on role pills (-14px / +14px) + 180deg swap spin
//     * Random Draw (2R+): Fast Slot Shuffle (~1.1s, 5-6 decelerating hops) + 360deg Shuffle spin
// - True 2D Cylindrical Drum projection via Framer Motion useMotionValue + useTransform
//   (y = R*sin(d*step), scaleY = cos(d*step), opacity = cos^1.8 — zero rotateX WKWebView glitches!)
// - Strict Custom Idea isolation: spins ONLY room customPreviewTitles (or direct Reveal Lock on 1 title)
// - ZERO GeminiStarIcon, ZERO rainbow confetti, ZERO fake "Bonus" on x1.00, ZERO backdrop-blur, ZERO emojis
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { animate, m, useMotionValue, useReducedMotion, useTransform, type MotionValue } from 'framer-motion';
import {
  ArrowLeftRight,
  ArrowRight,
  BookOpen,
  Clock,
  Flame,
  Mic,
  PenLine,
  Scale,
  Shuffle,
  Target,
  Trophy,
} from 'lucide-react';
import { haptics } from '../../../services/tgServerless';
import { resolveEffectiveBundleAssets } from '../../core/cardThemes';
import { PlayerAvatar } from '../../ui/PlayerAvatar';
import { buildRoleDrawSequence, pickTopicReelCandidates } from './matchConfig';
import { TIER_META, type ChallengeSpec, type ChallengeTier } from './challengeMatrix';
import type { GameParticipant, VoxLadderMode, VoxPaceMode, VoxRoleMode } from '../../core/types';
import type { TopicCard } from './types';

export const ROUND_INTRO_MS = 7500;
export const ROUND_INTRO_REDUCED_MS = 1800;

const REEL_ITEM_HEIGHT = 44;
const REEL_WINDOW_HEIGHT = 112;
const REEL_PAD_Y = (REEL_WINDOW_HEIGHT - REEL_ITEM_HEIGHT) / 2;
const DRUM_RADIUS = 54;
const DRUM_ANGLE_STEP = 0.58; // radians between neighboring drum slots
const REEL_MASK_IMAGE =
  'linear-gradient(to bottom, transparent 0%, black 26%, black 74%, transparent 100%)';

const OUTDOOR_TRAVEL_IDS = new Set([
  'forests',
  'ocean-beaches',
  'mountains',
  'camping-nature',
]);

const LADDER_BADGE_LABELS: Record<VoxLadderMode, string> = {
  relaxed: 'RELAXED',
  standard: 'STANDARD',
  pro: 'PRO',
};

const SHORT_CHALLENGE_GOALS: Record<string, string> = {
  clean_classic: 'Goal: 75%+ clarity & steady pace',
  open_wh: 'Start with What, Why, How, Where, or When',
  personal_angle: 'Include a personal angle (you / I / my)',
  everyday_habit: 'Use usually, often, always, or every day',
  past_memory: 'Use Past Simple (did / was / were)',
  future_plan: 'Use Future tense (will / going to)',
  give_reason: 'Explain clearly using why / because',
  add_example: 'Support with an example (for example / like)',
  taboo_single: 'Avoid the forbidden word naturally',
  taboo_double: 'Avoid both forbidden words naturally',
  power_word: 'Include the target power word naturally',
  compare_two: 'Compare two choices clearly',
  advice_mode: 'Give or ask for clear advice (should)',
  hypothetical_if: 'Use conditional framing (if / would)',
  two_sides: 'Balance two sides (although / however)',
  cause_effect: 'Link a clear cause to its effect',
  boss_past_taboo: 'Past Simple while avoiding taboo words',
  boss_future_power: 'Future tense with the target power word',
  boss_if_reason: 'Use if/would and explain why',
  boss_precision_sprint: 'Hit 80%+ clarity at steady pace',
};

function resolveTopicDomainLabel(topic: TopicCard): string {
  if (topic.isCustomIdea) return 'Custom Idea';
  if (topic.category === 'Travel & Culture' && OUTDOOR_TRAVEL_IDS.has(topic.id)) {
    return 'Travel & Nature';
  }
  return topic.domain || topic.category;
}

function renderChallengeTierIcon(tier: ChallengeTier) {
  switch (tier) {
    case 2:
      return <Clock className="w-4 h-4 text-[#0284C7]" strokeWidth={2} />;
    case 3:
      return <BookOpen className="w-4 h-4 text-[#059669]" strokeWidth={2} />;
    case 4:
      return <Scale className="w-4 h-4 text-[#4F46E5]" strokeWidth={2} />;
    case 5:
      return <Trophy className="w-4 h-4 text-[#B45309]" strokeWidth={2} />;
    default:
      return <Target className="w-4 h-4 text-[#0284C7]" strokeWidth={2} />;
  }
}

interface DrumSlotProps {
  title: string;
  index: number;
  progress: MotionValue<number>;
}

const DrumSlotItem = React.memo(function DrumSlotItem({ title, index, progress }: DrumSlotProps) {
  const y = useTransform(progress, (curr) => {
    const rad = (index - curr) * DRUM_ANGLE_STEP;
    if (Math.abs(rad) >= Math.PI * 0.54) {
      return rad > 0 ? DRUM_RADIUS : -DRUM_RADIUS;
    }
    return DRUM_RADIUS * Math.sin(rad);
  });
  const scaleY = useTransform(progress, (curr) => {
    const rad = (index - curr) * DRUM_ANGLE_STEP;
    if (Math.abs(rad) >= Math.PI * 0.5) return 0;
    return Math.max(0.05, Math.cos(rad));
  });
  const opacity = useTransform(progress, (curr) => {
    const rad = (index - curr) * DRUM_ANGLE_STEP;
    if (Math.abs(rad) >= Math.PI * 0.5) return 0;
    return Math.max(0, Math.pow(Math.max(0, Math.cos(rad)), 1.8));
  });

  return (
    <m.div
      style={{ y, scaleY, opacity, height: REEL_ITEM_HEIGHT, top: REEL_PAD_Y }}
      className="absolute left-0 right-0 flex items-center justify-center text-[17px] font-black text-[#0F172A] tracking-[-0.02em] truncate px-6 pointer-events-none select-none"
    >
      {title}
    </m.div>
  );
});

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
  customPreviewTitles?: string[] | null;
  challenge?: ChallengeSpec | null;
  currentUserId?: string;
  myParticipant?: GameParticipant | null;
  opponent?: GameParticipant | null;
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

function FixedAvatarSeat({
  participant,
  fallbackId,
  fallbackName,
  isSelf,
  spotlight,
  decoUrl,
  isAskerAssigned,
}: {
  participant: GameParticipant | null;
  fallbackId: string;
  fallbackName: string;
  isSelf: boolean;
  spotlight: boolean;
  decoUrl?: string;
  isAskerAssigned: boolean;
}) {
  const name = participant?.displayName || fallbackName;
  const ringClass = spotlight
    ? 'ring-[3px] ring-[#0EA5E9] shadow-[0_0_0_5px_rgba(14,165,233,0.16)] scale-[1.05]'
    : isAskerAssigned
    ? 'ring-2 ring-[#38BDF8]/80'
    : 'ring-2 ring-[#10B981]/60';

  return (
    <div className="flex flex-col items-center min-w-0">
      <div
        className={`relative flex items-center justify-center rounded-full transition-transform duration-150 ${
          decoUrl ? 'w-16 h-16' : `w-14 h-14 my-1 p-0.5 ${ringClass}`
        } ${decoUrl && spotlight ? 'scale-[1.05]' : ''}`}
      >
        {decoUrl && spotlight && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -inset-1 rounded-full border-2 border-[#0EA5E9]"
          />
        )}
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
      <div className="mt-0.5 flex items-center justify-center gap-1 max-w-full">
        <p className="text-[12.5px] font-black text-[#0F172A] truncate leading-tight">
          {name}
        </p>
        {isSelf && (
          <span className="px-1.5 py-0.5 rounded bg-[#EFF6FF] text-[8.5px] font-black uppercase tracking-[0.04em] text-[#0284C7] leading-none shrink-0">
            YOU
          </span>
        )}
      </div>
    </div>
  );
}

function RoleBadgePill({
  role,
}: {
  role: 'asker' | 'answerer';
}) {
  const isAsker = role === 'asker';
  return (
    <div
      className={`w-full max-w-[118px] mx-auto rounded-xl px-2 py-1 border border-b-2 flex flex-col items-center ${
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
        <span>{isAsker ? 'Asker' : 'Answerer'}</span>
      </span>
      <span className="text-[9px] font-bold opacity-80 leading-tight mt-0.5">
        {isAsker ? 'Writes Question' : 'Replies Live'}
      </span>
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
  customPreviewTitles = null,
  challenge = null,
  currentUserId,
  myParticipant,
  opponent,
  asker,
  answerer,
  isMyAskerTurn,
  scoreboard = null,
  phaseEndsAt = null,
  onSkip,
}: RoundIntroViewProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());

  const endsAtRef = useRef<number>(
    phaseEndsAt && phaseEndsAt > 0 ? phaseEndsAt : Date.now() + ROUND_INTRO_MS
  );
  if (phaseEndsAt && phaseEndsAt > 0 && Math.abs(phaseEndsAt - endsAtRef.current) > 400) {
    endsAtRef.current = phaseEndsAt;
  }
  const initialRemainingMs = Math.max(0, endsAtRef.current - Date.now());
  const skipAnimation = prefersReducedMotion || (phaseEndsAt !== null && initialRemainingMs < 1500);

  const [roleSettled, setRoleSettled] = useState<boolean>(isSolo || skipAnimation);
  const [spotlightSide, setSpotlightSide] = useState<0 | 1 | null>(null);
  const [reelSettled, setReelSettled] = useState<boolean>(skipAnimation);
  const [ringGlowActive, setRingGlowActive] = useState<boolean>(false);
  const [remainingMs, setRemainingMs] = useState<number>(initialRemainingMs);

  // Fixed spatial order matching VoiceGlassDock: [You (left), Opponent (right)]
  const leftParticipant = myParticipant || (isMyAskerTurn ? asker : answerer);
  const rightParticipant = opponent || (isMyAskerTurn ? answerer : asker);
  const leftIsSelf = Boolean(
    isSolo || !currentUserId || leftParticipant?.userId === currentUserId || myParticipant
  );
  const leftIsAsker = isSolo || isMyAskerTurn;
  const targetAskerSide: 0 | 1 = leftIsAsker ? 0 : 1;

  const isSwapArc = !isSolo && roleMode === 'one_by_one' && round >= 2;
  const isRandomShuffle = !isSolo && totalRounds > 1 && roleMode === 'random';

  // Deterministic role badge label: Fair Draw for 1R (no swap possible)
  const roleBadgeLabel = isSolo
    ? 'Solo Training'
    : totalRounds === 1
    ? 'Fair Draw'
    : roleMode === 'random'
    ? 'Random Draw'
    : round === 1
    ? 'Fair Draw'
    : '1-by-1 Swap';

  // Strict Custom Idea reel isolation: never pulls Weekend Plans / topics-300 entries
  const reelTopics = useMemo(() => {
    const candidates = pickTopicReelCandidates(
      roomSeed,
      Math.max(0, round - 1),
      7,
      topic,
      topicCategory,
      ladderMode,
      customPreviewTitles
    );
    if (candidates.length <= 1) return [topic];
    const warmPass = candidates.slice(0, candidates.length - 1);
    return [...warmPass, ...candidates];
  }, [roomSeed, round, topic, topicCategory, ladderMode, customPreviewTitles]);

  const isRevealLockOnly = reelTopics.length <= 1;
  const finalDrumIndex = Math.max(0, reelTopics.length - 1);
  const drumProgress = useMotionValue<number>(skipAnimation || isRevealLockOnly ? finalDrumIndex : 0);

  // Countdown tick synced to server phaseEndsAt
  useEffect(() => {
    const tick = () => setRemainingMs(Math.max(0, endsAtRef.current - Date.now()));
    tick();
    const id = window.setInterval(tick, 200);
    return () => window.clearInterval(id);
  }, [round]);

  // Orchestrate Role Draw -> Cylindrical Drum Spin -> Lock Glow (zero AudioContext!)
  useEffect(() => {
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    if (skipAnimation || hidden) {
      drumProgress.set(finalDrumIndex);
      setRoleSettled(true);
      setSpotlightSide(null);
      setReelSettled(true);
      return;
    }

    setRoleSettled(isSolo);
    setSpotlightSide(null);
    setReelSettled(false);
    setRingGlowActive(false);
    drumProgress.set(0);

    const timers: number[] = [];
    let activeAnim: ReturnType<typeof animate> | null = null;
    let roleDoneAtMs = 150;

    // Step 1: Role animation (3 distinct deterministic modes)
    if (!isSolo) {
      if (isSwapArc) {
        // Curved Lane Arcs run via Framer Motion for ~620ms
        roleDoneAtMs = 740;
        timers.push(
          window.setTimeout(() => {
            setRoleSettled(true);
            haptics.tap('light');
          }, roleDoneAtMs)
        );
      } else {
        const mode: 'fair' | 'random' = isRandomShuffle ? 'random' : 'fair';
        const seq = buildRoleDrawSequence(roomSeed, Math.max(0, round - 1), targetAskerSide, mode);
        let t = 80;
        seq.forEach((side, idx) => {
          const stepDelay =
            mode === 'random'
              ? 110 + idx * 32
              : 140 + idx * 45;
          timers.push(
            window.setTimeout(() => {
              setSpotlightSide(side);
              if (idx === seq.length - 1) {
                haptics.tap(mode === 'random' ? 'medium' : 'light');
              } else {
                haptics.tap('light');
              }
            }, t)
          );
          t += stepDelay;
        });
        roleDoneAtMs = t + 140;
        timers.push(
          window.setTimeout(() => {
            setSpotlightSide(null);
            setRoleSettled(true);
          }, roleDoneAtMs)
        );
      }
    }

    // Step 2: Topic Drum projection spin (or direct Reveal Lock on single Custom Idea title)
    const drumStartMs = roleDoneAtMs + 60;
    if (isRevealLockOnly) {
      timers.push(
        window.setTimeout(() => {
          drumProgress.set(finalDrumIndex);
          setReelSettled(true);
          setRingGlowActive(true);
          haptics.success();
          timers.push(window.setTimeout(() => setRingGlowActive(false), 900));
        }, drumStartMs + 280)
      );
    } else {
      const spinDurSec = 1.95;
      timers.push(
        window.setTimeout(() => {
          // Decelerating tactile ticks for the last 3 slots
          timers.push(window.setTimeout(() => haptics.tap('light'), 1050));
          timers.push(window.setTimeout(() => haptics.tap('light'), 1380));
          timers.push(window.setTimeout(() => haptics.tap('light'), 1690));

          activeAnim = animate(drumProgress, finalDrumIndex + 0.08, {
            duration: spinDurSec,
            ease: [0.12, 0.92, 0.2, 1.0],
            onComplete: () => {
              activeAnim = animate(drumProgress, finalDrumIndex, {
                duration: 0.22,
                ease: 'easeOut',
                onComplete: () => {
                  setReelSettled(true);
                  setRingGlowActive(true);
                  haptics.success();
                  timers.push(window.setTimeout(() => setRingGlowActive(false), 950));
                },
              });
            },
          });
        }, drumStartMs)
      );
    }

    return () => {
      activeAnim?.stop();
      for (const id of timers) window.clearTimeout(id);
    };
  }, [round, topic.id, isSolo, isSwapArc, isRandomShuffle, isRevealLockOnly, finalDrumIndex, roomSeed, targetAskerSide, skipAnimation]);

  const countdownSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const progressPct = Math.max(0, Math.min(100, (remainingMs / ROUND_INTRO_MS) * 100));
  const showMiniScoreboard = !isSolo && round >= 2 && Boolean(scoreboard);
  const domainLabel = resolveTopicDomainLabel(topic);
  const ladderLabel = LADDER_BADGE_LABELS[topic.ladder || ladderMode || 'standard'];

  const leftDeco = resolveEffectiveBundleAssets(
    leftParticipant?.profileCardTheme,
    leftParticipant?.cardSlots
  )?.avatarDeco;
  const rightDeco = resolveEffectiveBundleAssets(
    rightParticipant?.profileCardTheme,
    rightParticipant?.cardSlots
  )?.avatarDeco;

  const statusLine = !roleSettled
    ? 'Assigning roles...'
    : !reelSettled
    ? 'Locking round focus...'
    : countdownSec > 0
    ? `Starting Round ${round} in ${countdownSec}s`
    : `Entering Round ${round}...`;

  const challengeGoalText = challenge
    ? SHORT_CHALLENGE_GOALS[challenge.id] || challenge.askerRule
    : '';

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
              {isRandomShuffle ? (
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
              : !roleSettled
              ? 'Assigning This Round'
              : isMyAskerTurn
              ? 'You Ask This Round'
              : `${asker?.displayName || 'Opponent'} Asks First`}
          </h2>
        </div>

        {/* Fixed Spatial Matchup Card ([You Left, Opponent Right] — matches VoiceGlassDock!) */}
        {!isSolo && (
          <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 py-2.5 space-y-2">
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <FixedAvatarSeat
                participant={leftParticipant}
                fallbackId="self"
                fallbackName="You"
                isSelf={leftIsSelf}
                spotlight={spotlightSide === 0}
                decoUrl={leftDeco}
                isAskerAssigned={leftIsAsker}
              />

              <m.div
                key={`center-icon-${round}-${isRandomShuffle ? 'rand' : isSwapArc ? 'swap' : 'fair'}`}
                initial={skipAnimation ? { rotate: 0 } : { rotate: 0 }}
                animate={
                  skipAnimation
                    ? { rotate: 0 }
                    : isRandomShuffle
                    ? { rotate: 360 }
                    : isSwapArc
                    ? { rotate: 180 }
                    : { scale: [1, 1.08, 1] }
                }
                transition={
                  isRandomShuffle
                    ? { duration: 0.95, ease: [0.16, 1, 0.3, 1] }
                    : isSwapArc
                    ? { delay: 0.08, duration: 0.56, ease: [0.22, 1, 0.36, 1] }
                    : { duration: 0.5 }
                }
                className="w-8 h-8 rounded-full bg-white border border-[#E2E8F0] flex items-center justify-center text-[#0284C7] shrink-0"
              >
                {isRandomShuffle ? (
                  <Shuffle className="w-3.5 h-3.5" strokeWidth={2.2} />
                ) : (
                  <ArrowLeftRight className="w-3.5 h-3.5" strokeWidth={2.2} />
                )}
              </m.div>

              <FixedAvatarSeat
                participant={rightParticipant}
                fallbackId="opponent"
                fallbackName="Opponent"
                isSelf={false}
                spotlight={spotlightSide === 1}
                decoUrl={rightDeco}
                isAskerAssigned={!leftIsAsker}
              />
            </div>

            {/* Role Badges Row — Curved Lane Arcs on 1-by-1 Swap (zero collision!), Staggered Reveal on Draw */}
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 min-h-[38px]">
              <m.div
                initial={
                  skipAnimation
                    ? { opacity: 1, x: 0, y: 0 }
                    : isSwapArc
                    ? { x: '112%', y: 0, opacity: 0.7 }
                    : { opacity: 0, y: 6 }
                }
                animate={
                  skipAnimation
                    ? { opacity: 1, x: 0, y: 0 }
                    : isSwapArc
                    ? { x: '0%', y: [0, -14, 0], opacity: 1 }
                    : roleSettled
                    ? { opacity: 1, y: 0 }
                    : { opacity: 0.28, y: 2 }
                }
                transition={
                  isSwapArc
                    ? { delay: 0.1, duration: 0.58, ease: [0.22, 1, 0.36, 1] }
                    : { duration: 0.24, ease: 'easeOut' }
                }
                style={{ willChange: reelSettled ? 'auto' : 'transform, opacity' }}
              >
                <RoleBadgePill role={leftIsAsker ? 'asker' : 'answerer'} />
              </m.div>

              <div className="w-8 shrink-0" aria-hidden="true" />

              <m.div
                initial={
                  skipAnimation
                    ? { opacity: 1, x: 0, y: 0 }
                    : isSwapArc
                    ? { x: '-112%', y: 0, opacity: 0.7 }
                    : { opacity: 0, y: 6 }
                }
                animate={
                  skipAnimation
                    ? { opacity: 1, x: 0, y: 0 }
                    : isSwapArc
                    ? { x: '0%', y: [0, 14, 0], opacity: 1 }
                    : roleSettled
                    ? { opacity: 1, y: 0 }
                    : { opacity: 0.28, y: 2 }
                }
                transition={
                  isSwapArc
                    ? { delay: 0.1, duration: 0.58, ease: [0.22, 1, 0.36, 1] }
                    : { delay: roleSettled ? 0.08 : 0, duration: 0.24, ease: 'easeOut' }
                }
                style={{ willChange: reelSettled ? 'auto' : 'transform, opacity' }}
              >
                <RoleBadgePill role={leftIsAsker ? 'answerer' : 'asker'} />
              </m.div>
            </div>
          </div>
        )}

        {/* Unified Domain · Ladder Header + 2D Cylindrical Drum Viewport */}
        <div className="relative pt-0.5 space-y-2">
          <div className="flex items-center justify-center gap-1.5">
            <span className="text-[10px] font-black uppercase tracking-[0.06em] text-[#0284C7]">
              {domainLabel} · {ladderLabel}
            </span>
          </div>

          <div
            className={`relative overflow-hidden mx-auto w-full rounded-2xl bg-[#F8FAFC] border transition-all duration-300 ${
              ringGlowActive
                ? 'border-[#0EA5E9] shadow-[0_0_0_3px_rgba(14,165,233,0.16)]'
                : 'border-[#E2E8F0]'
            }`}
            style={{ height: REEL_WINDOW_HEIGHT }}
          >
            {/* Center Lens Frame */}
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute left-3 right-3 rounded-xl bg-white border transition-colors duration-300 z-[1] ${
                reelSettled || skipAnimation
                  ? 'border-[#0EA5E9] shadow-[0_3px_12px_rgba(14,165,233,0.14)]'
                  : 'border-[#E2E8F0]'
              }`}
              style={{ top: REEL_PAD_Y, height: REEL_ITEM_HEIGHT }}
            />

            {/* Two delicate side lock pointer notches (5px) */}
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 z-[3] w-0 h-0 border-y-[5px] border-y-transparent border-l-[6px] transition-colors duration-300 ${
                reelSettled || skipAnimation ? 'border-l-[#0EA5E9]' : 'border-l-[#CBD5E1]'
              }`}
            />
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 z-[3] w-0 h-0 border-y-[5px] border-y-transparent border-r-[6px] transition-colors duration-300 ${
                reelSettled || skipAnimation ? 'border-r-[#0EA5E9]' : 'border-r-[#CBD5E1]'
              }`}
            />

            {/* Cylindrical 2D Drum Slot Projection (Zero rotateX WKWebView artifacts!) */}
            <div
              className="relative z-[2] w-full h-full overflow-hidden"
              style={{
                maskImage: skipAnimation || isRevealLockOnly ? undefined : REEL_MASK_IMAGE,
                WebkitMaskImage: skipAnimation || isRevealLockOnly ? undefined : REEL_MASK_IMAGE,
              }}
            >
              {isRevealLockOnly || skipAnimation ? (
                <m.div
                  initial={skipAnimation ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                  className="flex items-center justify-center text-[17px] font-black text-[#0F172A] tracking-[-0.02em] truncate px-6"
                  style={{ height: REEL_ITEM_HEIGHT, marginTop: REEL_PAD_Y }}
                >
                  {topic.title}
                </m.div>
              ) : (
                reelTopics.map((item, idx) => (
                  <DrumSlotItem
                    key={`${item.id}-${idx}`}
                    title={item.title}
                    index={idx}
                    progress={drumProgress}
                  />
                ))
              )}
            </div>
          </div>

          {/* Reserved fixed-height angle line (Zero Layout Shift on drum settle, NO duplicate status copy!) */}
          <div className="min-h-[20px] flex items-center justify-center px-2">
            <m.p
              initial={false}
              animate={{ opacity: reelSettled || skipAnimation ? 1 : 0, y: reelSettled || skipAnimation ? 0 : 4 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              className="text-[12px] font-medium text-[#475569] leading-snug line-clamp-1"
            >
              {topic.angle || topic.ideaPrompt || topic.hint}
            </m.p>
          </div>

          {/* Clean Tier Challenge Strip (Lucide icon by tier, honest Standard vs xN Coins) */}
          {challenge && (
            <div className="w-full rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2 flex items-center justify-between gap-2 text-left">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-white border border-[#E2E8F0] shadow-[0_1px_4px_rgba(15,23,42,0.04)] flex items-center justify-center shrink-0">
                  {renderChallengeTierIcon(challenge.tier)}
                </span>
                <div className="min-w-0">
                  <p className="text-[9.5px] font-extrabold uppercase tracking-[0.05em] text-[#0284C7] leading-none">
                    Tier {challenge.tier} · {TIER_META[challenge.tier].name}
                  </p>
                  <p className="text-[12.5px] font-black text-[#0F172A] truncate leading-tight mt-0.5">
                    {challenge.title}
                  </p>
                  {challengeGoalText && (
                    <p className="text-[10.5px] font-medium text-[#64748B] truncate leading-tight mt-0.5">
                      {challengeGoalText}
                    </p>
                  )}
                </div>
              </div>
              {challenge.coinMultiplier > 1 ? (
                <span className="px-2 py-0.5 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[10px] font-black text-[#047857] shrink-0 num-tabular whitespace-nowrap">
                  x{challenge.coinMultiplier.toFixed(2)} Coins
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full bg-white border border-[#E2E8F0] text-[10px] font-bold text-[#64748B] shrink-0 whitespace-nowrap">
                  Standard
                </span>
              )}
            </div>
          )}
        </div>

        {/* Single Unified Server-Synced Status & Progress Bar */}
        <div className="space-y-1.5 pt-0.5">
          <div className="flex items-center justify-between text-[11px] font-extrabold text-[#475569] num-tabular">
            <span className="text-[#0284C7]">{statusLine}</span>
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
