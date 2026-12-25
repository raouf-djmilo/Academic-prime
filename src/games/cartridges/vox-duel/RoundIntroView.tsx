// Deterministic 2.6s Round Intro Choreography @ 120 FPS (Revision 26 Step 2)
// - 0.0s -> 0.4s: Header Drop-In (Round badge + Rule tag + Mini scoreboard from Round 2+)
// - 0.4s -> 1.3s: 3D Flip Role Card (Random / Round 1) OR Curved Swap Arc (1-by-1 Round 2+)
// - 1.3s -> 2.4s: 4-Topic Clipped Masked Vertical Reel (56px window, same roomSeed)
// - 2.4s -> 2.6s: Smooth AnimatePresence exit into AskerStageView / WatcherStageView
// - GPU-only transforms/opacity via LazyMotion `m`, useReducedMotion() 1.3s cross-fade, zero emojis.
import React, { useEffect, useMemo } from 'react';
import { m, useReducedMotion } from 'framer-motion';
import { ArrowLeftRight, ArrowRight, Flame, Mic, PenLine, Shuffle } from 'lucide-react';
import { haptics } from '../../../services/tgServerless';
import { PlayerAvatar } from '../../ui/PlayerAvatar';
import { pickTopicReelCandidates } from './matchConfig';
import type { GameParticipant, VoxPaceMode, VoxRoleMode } from '../../core/types';
import type { TopicCard } from './types';

export const ROUND_INTRO_MS = 2600;
export const ROUND_INTRO_REDUCED_MS = 1300;
const REEL_ITEM_HEIGHT = 56;
const REEL_MASK_IMAGE =
  'linear-gradient(to bottom, transparent 0%, black 22%, black 78%, transparent 100%)';

interface RoundIntroViewProps {
  roomSeed: number;
  round: number;
  totalRounds: number;
  roleMode: VoxRoleMode;
  paceMode: VoxPaceMode;
  isSolo: boolean;
  topic: TopicCard;
  asker: GameParticipant | null;
  answerer: GameParticipant | null;
  isMyAskerTurn: boolean;
  scoreboard?: {
    myLabel: string;
    myTotal: number;
    oppLabel: string;
    oppTotal: number;
  } | null;
  onSkip?: () => void;
}

export function RoundIntroView({
  roomSeed,
  round,
  totalRounds,
  roleMode,
  paceMode,
  isSolo,
  topic,
  asker,
  answerer,
  isMyAskerTurn,
  scoreboard = null,
  onSkip,
}: RoundIntroViewProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());

  // 4 distinct deterministic topics from the shared roomSeed, always landing on `topic`
  const reelTopics = useMemo(() => {
    const candidates = pickTopicReelCandidates(roomSeed, Math.max(0, round - 1), 4);
    if (candidates.length === 0) return [topic];
    const decoys = candidates.filter((c) => c.id !== topic.id).slice(0, 3);
    return [...decoys, topic];
  }, [roomSeed, round, topic]);

  const finalOffsetY = -((reelTopics.length - 1) * REEL_ITEM_HEIGHT);
  const isSwapArc = !isSolo && roleMode === 'one_by_one' && round >= 2;
  const roleBadgeLabel = isSolo
    ? 'Solo Training'
    : roleMode === 'random'
    ? 'Random Draw'
    : round === 1
    ? '1-by-1 First Draw'
    : '1-by-1 Swap';

  // Fire single medium haptic beat when the Role Reveal settles (1.25s)
  useEffect(() => {
    if (prefersReducedMotion || isSolo) return;
    const timer = window.setTimeout(() => {
      haptics.tap('medium');
    }, 1250);
    return () => window.clearTimeout(timer);
  }, [prefersReducedMotion, isSolo, round]);

  const showMiniScoreboard = !isSolo && round >= 2 && Boolean(scoreboard);

  return (
    <section
      className="flex flex-col items-center justify-center pt-3 pb-3"
      style={{ perspective: 1000 }}
    >
      <m.div
        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 10 }}
        animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: -8 }}
        transition={
          prefersReducedMotion
            ? { duration: 0.35, ease: 'easeOut' }
            : { type: 'spring', stiffness: 380, damping: 30 }
        }
        className="w-full rounded-[28px] bg-white/92 backdrop-blur-xl border border-slate-900/10 shadow-[0_18px_48px_rgba(15,23,42,0.08)] p-4 sm:p-5 space-y-4 text-center"
      >
        {/* Phase 1 (0.0s -> 0.4s): Header Drop-In + Optional Mini Scoreboard */}
        <m.div
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={
            prefersReducedMotion
              ? { duration: 0.25 }
              : { type: 'spring', stiffness: 380, damping: 30 }
          }
          className="space-y-2"
        >
          <div className="flex items-center justify-center gap-1.5 flex-wrap">
            <span className="h-6 px-2.5 rounded-full bg-[#E0F2FE] border border-[#7DD3FC] text-[#0369A1] text-[10px] font-black uppercase tracking-widest inline-flex items-center num-tabular">
              Round {round} of {totalRounds}
            </span>
            <span className="h-6 px-2.5 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[#334155] text-[10px] font-black inline-flex items-center gap-1">
              {roleMode === 'random' ? (
                <Shuffle className="w-3 h-3 text-[#0284C7]" strokeWidth={2.3} />
              ) : (
                <ArrowLeftRight className="w-3 h-3 text-[#0284C7]" strokeWidth={2.3} />
              )}
              <span>{roleBadgeLabel}</span>
            </span>
            {paceMode === 'blitz' && (
              <span className="h-6 px-2.5 rounded-full bg-[#DCFCE7] border border-[#86EFAC] text-[#15803D] text-[10px] font-black inline-flex items-center gap-1">
                <Flame className="w-3 h-3" strokeWidth={2.3} />
                <span>Blitz +15%</span>
              </span>
            )}
          </div>

          {showMiniScoreboard && scoreboard && (
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[11px] font-black num-tabular">
              <span className="text-[#0369A1]">
                {scoreboard.myLabel} {scoreboard.myTotal}
              </span>
              <span className="text-[#CBD5E1]">·</span>
              <span className="text-[#475569]">
                {scoreboard.oppLabel} {scoreboard.oppTotal}
              </span>
            </div>
          )}

          <h2 className="text-[21px] font-black text-[#0F172A] leading-tight">
            {isSolo
              ? 'Ask, Then Answer'
              : isMyAskerTurn
              ? 'You Ask This Round'
              : `${asker?.displayName || 'Opponent'} Asks First`}
          </h2>
        </m.div>

        {/* Phase 2 (0.4s -> 1.3s): 3D Flip Role Card (Random / R1) OR Curved Swap Arc (1-by-1 R2+) */}
        {!isSolo && (
          <div className="relative px-0.5" style={{ perspective: 1000 }}>
            {prefersReducedMotion ? (
              <m.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.35, delay: 0.15 }}
                className="grid grid-cols-[1fr_auto_1fr] items-center gap-2"
              >
                <div className="rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] p-2.5 flex flex-col items-center gap-1 min-w-0">
                  <PlayerAvatar
                    userId={asker?.userId || 'asker'}
                    displayName={asker?.displayName || 'Asker'}
                    avatarUrl={asker?.avatarUrl || asker?.photoUrl}
                    isOnline={true}
                    presenceStatus="in_room"
                    size="md"
                    showPresenceDot={false}
                  />
                  <p className="text-[11px] font-black text-[#0F172A] truncate w-full">
                    {asker?.displayName || 'Asker'}
                  </p>
                  <span className="inline-flex items-center gap-1 text-[9.5px] font-black uppercase tracking-wider text-[#0284C7]">
                    <PenLine className="w-2.5 h-2.5" strokeWidth={2.5} />
                    <span>Asker</span>
                  </span>
                </div>
                <div className="w-8 h-8 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center text-[#475569] shrink-0">
                  <ArrowLeftRight className="w-3.5 h-3.5" strokeWidth={2.4} />
                </div>
                <div className="rounded-2xl bg-[#F0FDF4] border border-[#BBF7D0] p-2.5 flex flex-col items-center gap-1 min-w-0">
                  <PlayerAvatar
                    userId={answerer?.userId || 'answerer'}
                    displayName={answerer?.displayName || 'Answerer'}
                    avatarUrl={answerer?.avatarUrl || answerer?.photoUrl}
                    isOnline={true}
                    presenceStatus="in_room"
                    size="md"
                    showPresenceDot={false}
                  />
                  <p className="text-[11px] font-black text-[#0F172A] truncate w-full">
                    {answerer?.displayName || 'Answerer'}
                  </p>
                  <span className="inline-flex items-center gap-1 text-[9.5px] font-black uppercase tracking-wider text-[#059669]">
                    <Mic className="w-2.5 h-2.5" strokeWidth={2.5} />
                    <span>Answerer</span>
                  </span>
                </div>
              </m.div>
            ) : isSwapArc ? (
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                {/* Incoming Asker arcs right -> left over the top */}
                <m.div
                  initial={{ x: '115%', y: 0, scale: 0.94, opacity: 0.85 }}
                  animate={{ x: '0%', y: [0, -18, 0], scale: [0.94, 1.04, 1], opacity: 1 }}
                  transition={{ delay: 0.4, duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
                  className="rounded-2xl bg-[#F0F9FF] border border-[#7DD3FC] shadow-[0_6px_18px_rgba(14,165,233,0.18)] p-2.5 flex flex-col items-center gap-1 min-w-0"
                  style={{ willChange: 'transform, opacity' }}
                >
                  <div className="rounded-full p-0.5 ring-2 ring-[#38BDF8]/70 shadow-[0_0_12px_rgba(56,189,248,0.35)]">
                    <PlayerAvatar
                      userId={asker?.userId || 'asker'}
                      displayName={asker?.displayName || 'Asker'}
                      avatarUrl={asker?.avatarUrl || asker?.photoUrl}
                      isOnline={true}
                      presenceStatus="in_room"
                      size="md"
                      showPresenceDot={false}
                    />
                  </div>
                  <p className="text-[11px] font-black text-[#0F172A] truncate w-full">
                    {asker?.displayName || 'Asker'}
                  </p>
                  <span className="inline-flex items-center gap-1 text-[9.5px] font-black uppercase tracking-wider text-[#0284C7]">
                    <PenLine className="w-2.5 h-2.5" strokeWidth={2.5} />
                    <span>Asker</span>
                  </span>
                </m.div>

                <m.div
                  initial={{ rotate: 0, scale: 0.9 }}
                  animate={{ rotate: 180, scale: [0.9, 1.12, 1] }}
                  transition={{ delay: 0.45, duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
                  className="w-8 h-8 rounded-full bg-[#E0F2FE] border border-[#7DD3FC] flex items-center justify-center text-[#0369A1] shrink-0"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" strokeWidth={2.4} />
                </m.div>

                {/* Incoming Answerer arcs left -> right under the bottom */}
                <m.div
                  initial={{ x: '-115%', y: 0, scale: 0.94, opacity: 0.85 }}
                  animate={{ x: '0%', y: [0, 18, 0], scale: [0.94, 1.04, 1], opacity: 1 }}
                  transition={{ delay: 0.4, duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
                  className="rounded-2xl bg-[#F0FDF4] border border-[#86EFAC] shadow-[0_6px_18px_rgba(16,185,129,0.16)] p-2.5 flex flex-col items-center gap-1 min-w-0"
                  style={{ willChange: 'transform, opacity' }}
                >
                  <div className="rounded-full p-0.5 ring-2 ring-[#10B981]/65 shadow-[0_0_12px_rgba(16,185,129,0.3)]">
                    <PlayerAvatar
                      userId={answerer?.userId || 'answerer'}
                      displayName={answerer?.displayName || 'Answerer'}
                      avatarUrl={answerer?.avatarUrl || answerer?.photoUrl}
                      isOnline={true}
                      presenceStatus="in_room"
                      size="md"
                      showPresenceDot={false}
                    />
                  </div>
                  <p className="text-[11px] font-black text-[#0F172A] truncate w-full">
                    {answerer?.displayName || 'Answerer'}
                  </p>
                  <span className="inline-flex items-center gap-1 text-[9.5px] font-black uppercase tracking-wider text-[#059669]">
                    <Mic className="w-2.5 h-2.5" strokeWidth={2.5} />
                    <span>Answerer</span>
                  </span>
                </m.div>
              </div>
            ) : (
              /* 3D Glass Flip Card (2 decelerating spins settling on Asker left / Answerer right) */
              <m.div
                initial={{ rotateY: 720, scale: 0.92, opacity: 0.4 }}
                animate={{ rotateY: 0, scale: 1, opacity: 1 }}
                transition={{ delay: 0.4, duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
                className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-3xl bg-white/80 border border-[#BAE6FD]/80 p-2 shadow-[0_8px_24px_rgba(14,165,233,0.10)]"
                style={{ transformStyle: 'preserve-3d', willChange: 'transform, opacity' }}
              >
                <div className="rounded-2xl bg-[#F0F9FF] border border-[#7DD3FC] p-2.5 flex flex-col items-center gap-1 min-w-0">
                  <div className="rounded-full p-0.5 ring-2 ring-[#38BDF8]/75 shadow-[0_0_12px_rgba(56,189,248,0.35)]">
                    <PlayerAvatar
                      userId={asker?.userId || 'asker'}
                      displayName={asker?.displayName || 'Asker'}
                      avatarUrl={asker?.avatarUrl || asker?.photoUrl}
                      isOnline={true}
                      presenceStatus="in_room"
                      size="md"
                      showPresenceDot={false}
                    />
                  </div>
                  <p className="text-[11px] font-black text-[#0F172A] truncate w-full">
                    {asker?.displayName || 'Asker'}
                  </p>
                  <span className="inline-flex items-center gap-1 text-[9.5px] font-black uppercase tracking-wider text-[#0284C7]">
                    <PenLine className="w-2.5 h-2.5" strokeWidth={2.5} />
                    <span>Asker</span>
                  </span>
                </div>

                <div className="w-8 h-8 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center text-[#475569] shrink-0">
                  <ArrowLeftRight className="w-3.5 h-3.5" strokeWidth={2.4} />
                </div>

                <div className="rounded-2xl bg-[#F0FDF4] border border-[#86EFAC] p-2.5 flex flex-col items-center gap-1 min-w-0">
                  <div className="rounded-full p-0.5 ring-2 ring-[#10B981]/65 shadow-[0_0_12px_rgba(16,185,129,0.3)]">
                    <PlayerAvatar
                      userId={answerer?.userId || 'answerer'}
                      displayName={answerer?.displayName || 'Answerer'}
                      avatarUrl={answerer?.avatarUrl || answerer?.photoUrl}
                      isOnline={true}
                      presenceStatus="in_room"
                      size="md"
                      showPresenceDot={false}
                    />
                  </div>
                  <p className="text-[11px] font-black text-[#0F172A] truncate w-full">
                    {answerer?.displayName || 'Answerer'}
                  </p>
                  <span className="inline-flex items-center gap-1 text-[9.5px] font-black uppercase tracking-wider text-[#059669]">
                    <Mic className="w-2.5 h-2.5" strokeWidth={2.5} />
                    <span>Answerer</span>
                  </span>
                </div>
              </m.div>
            )}
          </div>
        )}

        {/* Phase 3 (1.3s -> 2.4s): 4-Topic Masked Vertical Reel (56px height) */}
        <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-3.5 py-3 space-y-2">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#E0F2FE]/70 border border-[#BAE6FD] text-[9.5px] font-black uppercase tracking-widest text-[#0369A1]">
            <span>{topic.category}</span>
          </div>

          <div
            className="relative overflow-hidden mx-auto w-full"
            style={{
              height: REEL_ITEM_HEIGHT,
              maskImage: prefersReducedMotion ? undefined : REEL_MASK_IMAGE,
              WebkitMaskImage: prefersReducedMotion ? undefined : REEL_MASK_IMAGE,
            }}
          >
            {prefersReducedMotion ? (
              <m.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.4, delay: 0.35 }}
                className="flex items-center justify-center text-[22px] font-black text-[#0F172A] tracking-tight truncate px-2"
                style={{ height: REEL_ITEM_HEIGHT }}
              >
                {topic.title}
              </m.div>
            ) : (
              <m.div
                initial={{ y: 0 }}
                animate={{ y: finalOffsetY }}
                transition={{ duration: 1.05, delay: 1.3, ease: [0.16, 1, 0.3, 1] }}
                className="flex flex-col"
                style={{ willChange: 'transform' }}
              >
                {reelTopics.map((item, idx) => (
                  <div
                    key={`${item.id}-${idx}`}
                    className="flex items-center justify-center text-[22px] font-black text-[#0F172A] tracking-tight truncate px-2"
                    style={{ height: REEL_ITEM_HEIGHT }}
                  >
                    {item.title}
                  </div>
                ))}
              </m.div>
            )}
          </div>

          <m.p
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: prefersReducedMotion ? 0.45 : 2.05, duration: 0.3 }}
            className="text-[11.5px] font-semibold text-[#475569] leading-snug line-clamp-2"
          >
            {topic.hint}
          </m.p>
        </div>

        {/* Smart Skip button: SOLO TRAINING ONLY (hidden in 1v1 matches for exact peer sync) */}
        {isSolo && onSkip && (
          <div className="pt-0.5 flex justify-end">
            <button
              type="button"
              onClick={() => {
                haptics.tap('light');
                onSkip();
              }}
              className="h-8 px-3 rounded-full bg-[#F8FAFC] border border-[#CBD5E1] text-[11px] font-black text-[#475569] hover:text-[#0369A1] hover:border-[#7DD3FC] inline-flex items-center gap-1 transition-colors"
            >
              <span>Skip</span>
              <ArrowRight className="w-3.5 h-3.5" strokeWidth={2.4} />
            </button>
          </div>
        )}
      </m.div>
    </section>
  );
}
