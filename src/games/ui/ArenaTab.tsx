// Luminous Slate Apple x Gemini ArenaTab (v41.2 — Unified Minimal Style, Zero Neon, Zero 3D)
// - Removes duplicated ticket strip (Tickets live cleanly inside TopHud)
// - Simple line Lucide icons (strokeWidth=1.75) in calm neutral tones across VoxDuel & EchoArena
// - Flat hairline 1px cards & buttons with light tactile press (active:scale-[0.98])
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
      <section className="rounded-3xl bg-white border border-slate-200/90 p-5 space-y-4">
        {/* Identity Header */}
        <div className="flex items-start gap-3.5">
          <VoxDuelEmblem className="w-14 h-14 shrink-0" />
          <div className="min-w-0 flex-1 space-y-1.5 pt-0.5">
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <h2 className="text-[21px] font-semibold text-[#0F172A] tracking-[-0.02em] leading-none">
                {voxDuelGame.title}
              </h2>
              <span className="px-2.5 py-1 rounded-full bg-slate-50 border border-slate-200/80 text-[10.5px] font-semibold text-slate-600 whitespace-nowrap shrink-0 num-tabular leading-none">
                150 Ideas · 20 Challenges
              </span>
            </div>
            <p className="text-[12px] font-medium text-slate-500 leading-tight">
              Multi-Round Voice Challenge
            </p>
          </div>
        </div>

        {/* Calm 2-Line Description */}
        <p className="text-[13.5px] font-normal text-slate-600 leading-relaxed">
          Fast-paced 1v1 voice battles built on speed, difficulty &amp; multi-round pressure to
          boost thinking, vocabulary, reading, writing &amp; speaking.
        </p>

        {/* Quiet 2x2 Feature Grid — Unified Simple Line Icons */}
        <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 pt-1 border-t border-slate-100">
          {FEATURES.map(({ label, Icon }) => (
            <div
              key={label}
              className="flex items-center gap-2 text-[12.5px] font-medium text-slate-700 pt-1.5"
            >
              <Icon className="w-4 h-4 shrink-0 text-slate-500" strokeWidth={1.75} />
              <span className="truncate">{label}</span>
            </div>
          ))}
        </div>

        {/* Clean Flat Hairline CTAs (Create 1v1 Room | Ghost Duel) */}
        <div className="space-y-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            disabled={busyAction}
            onClick={() => onLaunchGame(voxDuelGame)}
            className="w-full h-12 rounded-2xl bg-[#0F172A] hover:bg-slate-800 border border-[#0F172A] text-white text-[13.5px] font-bold uppercase tracking-wide inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-50"
          >
            <Play className="w-4 h-4" strokeWidth={1.75} />
            <span>Create 1v1 Room</span>
          </button>

          <button
            type="button"
            disabled={busyAction}
            onClick={onOpenGhostPicker}
            className="w-full h-11 rounded-2xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[13px] font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-50"
          >
            <Ghost className="w-4 h-4 text-slate-500" strokeWidth={1.75} />
            <span>Ghost Duel · Challenge Friends&apos; Tapes</span>
          </button>
        </div>
      </section>

      {echoArenaGame && (
        <section className="rounded-3xl bg-white border border-slate-200/90 p-5 space-y-4">
          <div className="flex items-start gap-3.5">
            <div className="w-14 h-14 rounded-2xl bg-teal-50/60 border border-teal-200/70 flex items-center justify-center text-[#0F8B7D] shrink-0">
              <Headphones className="w-6 h-6" strokeWidth={1.75} />
            </div>
            <div className="min-w-0 flex-1 space-y-1.5 pt-0.5">
              <div className="flex items-baseline justify-between gap-2 flex-wrap">
                <h2 className="text-[21px] font-semibold text-[#0F172A] tracking-[-0.02em] leading-none">
                  {echoArenaGame.title}
                </h2>
                <span className="px-2.5 py-1 rounded-full bg-teal-50/60 border border-teal-200/70 text-[10.5px] font-semibold text-[#0F766E] num-tabular whitespace-nowrap shrink-0 leading-none">
                  100% Audio-Only · 72 Clips
                </span>
              </div>
              <p className="text-[12px] font-medium text-[#0F8B7D] leading-tight">
                Simultaneous Pronunciation Arena
              </p>
            </div>
          </div>

          <p className="text-[13.5px] font-normal text-slate-600 leading-relaxed">
            Shadow native English together with 2 to 4 players in real time — zero waiting turns,
            zero echo, and instant 4-axis pronunciation scoring.
          </p>

          <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 pt-1 border-t border-slate-100">
            {ECHO_FEATURES.map(({ label, Icon }) => (
              <div
                key={label}
                className="flex items-center gap-2 text-[12.5px] font-medium text-slate-700 pt-1.5"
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
              className="w-full h-12 rounded-2xl bg-[#0F8B7D] hover:bg-[#0D7A6D] border border-[#0F8B7D] text-white text-[13.5px] font-bold uppercase tracking-wide inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-50"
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
