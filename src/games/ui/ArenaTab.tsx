// ArenaTab (Revision 28) — Pure Hero Showcase for VoxDuel (NO Room Code bar, NO Solo Practice)
// - Room Code & Live Rooms moved to dedicated middle RoomsTab
// - Solo Practice removed completely (Ghost Duel serves as smarter async solo PvP)
// - Rich 2-line pitch, 2x2 Light Liquid Glass capability grid, and 2 balanced CTAs
import React, { useMemo } from 'react';
import { BookOpen, Flame, Ghost, Mic, PenLine, Play } from 'lucide-react';
import { GAME_REGISTRY, getGameManifest } from '../core/registry';
import { VoxDuelEmblem } from './VoxDuelEmblem';
import type { GameManifest } from '../core/types';

interface ArenaTabProps {
  busyAction: boolean;
  onLaunchGame: (game: GameManifest) => void;
  onOpenGhostPicker: () => void;
}

export function ArenaTab({
  busyAction,
  onLaunchGame,
  onOpenGhostPicker,
}: ArenaTabProps) {
  const voxDuelGame = useMemo(
    () => getGameManifest('vox-duel') || GAME_REGISTRY.find((g) => Boolean(g.loader)) || GAME_REGISTRY[0],
    []
  );

  return (
    <div className="space-y-3 pb-4">
      <section className="rounded-3xl bg-white/92 backdrop-blur-xl border border-slate-900/10 shadow-[0_14px_36px_rgba(14,165,233,0.10)] p-4 space-y-4">
        {/* Identity Header */}
        <div className="flex items-start gap-3.5">
          <VoxDuelEmblem className="w-16 h-16 shrink-0" />
          <div className="min-w-0 flex-1 space-y-1 pt-0.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[21px] font-black text-[#0F172A] tracking-tight leading-none truncate">
                {voxDuelGame.title}
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-[#F0F9FF] border border-[#BAE6FD] text-[10px] font-black text-[#0369A1] whitespace-nowrap shrink-0 num-tabular">
                500 Topics
              </span>
            </div>
            <p className="text-[11px] font-extrabold text-[#0284C7] leading-tight">
              Multi-Round Voice Challenge
            </p>
          </div>
        </div>

        {/* Focused 2-Line Description */}
        <p className="text-[12.5px] font-bold text-[#475569] leading-relaxed">
          Fast-paced 1v1 voice battles built on speed, difficulty &amp; multi-round pressure to
          boost fast thinking, vocabulary, reading, writing &amp; speaking.
        </p>

        {/* Clean 2x2 Capability Grid */}
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD]/80 px-2.5 py-2 flex items-center gap-2 text-[11px] font-extrabold text-[#0369A1]">
            <Mic className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
            <span className="truncate">Live 1v1 Voice Chat</span>
          </div>
          <div className="rounded-2xl bg-[#FFF7ED] border border-[#FED7AA]/90 px-2.5 py-2 flex items-center gap-2 text-[11px] font-extrabold text-[#C2410C]">
            <Flame className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
            <span className="truncate">Speed &amp; Difficulty</span>
          </div>
          <div className="rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0]/80 px-2.5 py-2 flex items-center gap-2 text-[11px] font-extrabold text-[#047857]">
            <PenLine className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
            <span className="truncate">Vocab &amp; Writing</span>
          </div>
          <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 py-2 flex items-center gap-2 text-[11px] font-extrabold text-[#334155]">
            <BookOpen className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
            <span className="truncate">Reading &amp; Speaking</span>
          </div>
        </div>

        {/* Strictly 2 Balanced CTAs (Create 1v1 Room | Ghost Duel) */}
        <div className="space-y-2.5 pt-0.5">
          <button
            type="button"
            disabled={busyAction}
            onClick={() => onLaunchGame(voxDuelGame)}
            className="tactile-25d tactile-25d-interactive w-full h-12 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-sm font-black inline-flex items-center justify-center gap-2 shadow-[0_10px_24px_rgba(14,165,233,0.28)]"
            style={{ ['--lip-color' as string]: '#0284C7' }}
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Create 1v1 Room</span>
          </button>

          <button
            type="button"
            disabled={busyAction}
            onClick={onOpenGhostPicker}
            className="tactile-25d tactile-25d-interactive w-full h-11 rounded-2xl bg-[#ECFDF5]/85 border-[#A7F3D0] text-[#047857] text-xs font-black inline-flex items-center justify-center gap-2"
            style={{ ['--lip-color' as string]: '#A7F3D0' }}
          >
            <Ghost className="w-4 h-4 text-[#059669]" strokeWidth={2.2} />
            <span>Ghost Duel · Challenge Friends&apos; Tapes</span>
          </button>
        </div>
      </section>
    </div>
  );
}
