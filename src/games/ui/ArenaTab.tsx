// GamesHub ArenaTab (v41.3 — 100% Home Tab LearnHub Tactile 2.5D Card & Button Parity)
// - Same rounded-[20px] tactile-25d surface + soft 3px bottom lip as Home Tab (LearnHub.tsx)
// - Same tactile-25d tactile-25d-interactive button physics with calm non-neon palette
// - Simple neutral line icons (strokeWidth=1.75), ZERO emojis, ZERO backdrop-blur
import React, { useMemo } from 'react';
import { BookOpen, EyeOff, Flame, Ghost, Headphones, Mic, PenLine, Play, Users, Volume2 } from 'lucide-react';
import { GAME_REGISTRY, getGameManifest } from '../core/registry';
import { VoxDuelEmblem } from './VoxDuelEmblem';
import type { GameManifest } from '../core/types';

interface ArenaTabProps {
  busyAction: boolean;
  onLaunchGame: (game: GameManifest) => void;
  onOpenGhostPicker: () => void;
}

const FEATURES = [
  { label: 'Live 1v1 Voice', Icon: Mic },
  { label: '5-Tier Challenges', Icon: Flame },
  { label: 'Vocab & Writing', Icon: PenLine },
  { label: 'Reading & Speaking', Icon: BookOpen },
] as const;

const ECHO_FEATURES = [
  { label: '2–4 Sync Players', Icon: Users },
  { label: 'US & UK Accents', Icon: Headphones },
  { label: '100% Audio-Only', Icon: EyeOff },
  { label: '4-Axis Scoring', Icon: Volume2 },
] as const;

export function ArenaTab({
  busyAction,
  onLaunchGame,
  onOpenGhostPicker,
}: ArenaTabProps) {
  const voxDuelGame = useMemo(
    () => getGameManifest('vox-duel') || GAME_REGISTRY.find((g) => Boolean(g.loader)) || GAME_REGISTRY[0],
    []
  );
  const echoArenaGame = useMemo(() => getGameManifest('echo-arena'), []);

  return (
    <div className="space-y-3 pb-4">
      <section
        className="tactile-25d rounded-[20px] bg-white p-4 sm:p-5 space-y-3.5"
        style={{ borderColor: '#E2E8F0', ['--lip-color' as string]: '#CBD5E1' }}
      >
        {/* Identity Header */}
        <div className="flex items-start gap-3.5">
          <VoxDuelEmblem className="w-13 h-13 shrink-0" />
          <div className="min-w-0 flex-1 space-y-1 pt-0.5">
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <h2 className="text-[20px] font-black text-[#0F172A] tracking-[-0.02em] leading-none">
                {voxDuelGame.title}
              </h2>
              <span className="px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200/80 text-[10px] font-extrabold text-slate-600 whitespace-nowrap shrink-0 num-tabular leading-none">
                150 Ideas · 20 Challenges
              </span>
            </div>
            <p className="text-[12px] font-bold text-[#64748B] leading-tight">
              Multi-Round Voice Challenge
            </p>
          </div>
        </div>

        {/* Calm 2-Line Description */}
        <p className="text-[13px] font-semibold text-[#475569] leading-relaxed">
          Fast-paced 1v1 voice battles built on speed, difficulty &amp; multi-round pressure to
          boost thinking, vocabulary, reading, writing &amp; speaking.
        </p>

        {/* Quiet 2x2 Feature Grid — Unified Simple Line Icons */}
        <div className="grid grid-cols-2 gap-x-3 gap-y-2 pt-1 border-t border-slate-100">
          {FEATURES.map(({ label, Icon }) => (
            <div
              key={label}
              className="flex items-center gap-2 text-[12px] font-bold text-slate-700 pt-1"
            >
              <Icon className="w-4 h-4 shrink-0 text-slate-500" strokeWidth={1.75} />
              <span className="truncate">{label}</span>
            </div>
          ))}
        </div>

        {/* Home-Matched Soft Tactile 2.5D CTAs */}
        <div className="space-y-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            disabled={busyAction}
            onClick={() => onLaunchGame(voxDuelGame)}
            className="tactile-25d tactile-25d-interactive w-full h-[46px] rounded-2xl bg-[#1E293B] border-[#0F172A] text-white text-[13.5px] font-black uppercase tracking-wide inline-flex items-center justify-center gap-2 disabled:opacity-50"
            style={{ ['--lip-color' as string]: '#0F172A' }}
          >
            <Play className="w-4 h-4" strokeWidth={1.75} />
            <span>Create 1v1 Room</span>
          </button>

          <button
            type="button"
            disabled={busyAction}
            onClick={onOpenGhostPicker}
            className="tactile-25d tactile-25d-interactive w-full h-[44px] rounded-2xl bg-white border-[#CBD5E1] text-slate-700 text-[12.5px] font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-50"
            style={{ ['--lip-color' as string]: '#CBD5E1' }}
          >
            <Ghost className="w-4 h-4 text-slate-500" strokeWidth={1.75} />
            <span>Ghost Duel · Challenge Friends&apos; Tapes</span>
          </button>
        </div>
      </section>

      {echoArenaGame && (
        <section
          className="tactile-25d rounded-[20px] bg-white p-4 sm:p-5 space-y-3.5"
          style={{ borderColor: '#E2E8F0', ['--lip-color' as string]: '#CBD5E1' }}
        >
          <div className="flex items-start gap-3.5">
            <div className="w-13 h-13 rounded-2xl bg-teal-50/70 border border-teal-200/80 flex items-center justify-center text-[#0F8B7D] shrink-0">
              <Headphones className="w-6 h-6" strokeWidth={1.75} />
            </div>
            <div className="min-w-0 flex-1 space-y-1 pt-0.5">
              <div className="flex items-baseline justify-between gap-2 flex-wrap">
                <h2 className="text-[20px] font-black text-[#0F172A] tracking-[-0.02em] leading-none">
                  {echoArenaGame.title}
                </h2>
                <span className="px-2.5 py-1 rounded-full bg-teal-50/70 border border-teal-200/80 text-[10px] font-extrabold text-[#0F766E] num-tabular whitespace-nowrap shrink-0 leading-none">
                  100% Audio-Only · 72 Clips
                </span>
              </div>
              <p className="text-[12px] font-bold text-[#0F8B7D] leading-tight">
                Simultaneous Pronunciation Arena
              </p>
            </div>
          </div>

          <p className="text-[13px] font-semibold text-[#475569] leading-relaxed">
            Shadow native English together with 2 to 4 players in real time — zero waiting turns,
            zero echo, and instant 4-axis pronunciation scoring.
          </p>

          <div className="grid grid-cols-2 gap-x-3 gap-y-2 pt-1 border-t border-slate-100">
            {ECHO_FEATURES.map(({ label, Icon }) => (
              <div
                key={label}
                className="flex items-center gap-2 text-[12px] font-bold text-slate-700 pt-1"
              >
                <Icon className="w-4 h-4 shrink-0 text-slate-500" strokeWidth={1.75} />
                <span className="truncate">{label}</span>
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={busyAction}
              onClick={() => onLaunchGame(echoArenaGame)}
              className="tactile-25d tactile-25d-interactive w-full h-[46px] rounded-2xl bg-[#0F8B7D] border-[#0B6B60] text-white text-[13.5px] font-black uppercase tracking-wide inline-flex items-center justify-center gap-2 disabled:opacity-50"
              style={{ ['--lip-color' as string]: '#0B6B60' }}
            >
              <Play className="w-4 h-4" strokeWidth={1.75} />
              <span>Open EchoArena Room</span>
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
