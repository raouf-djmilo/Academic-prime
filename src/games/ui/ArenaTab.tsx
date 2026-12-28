// Luminous Slate Apple × Gemini ArenaTab (Revision 35)
// - Flat #FFFFFF hairline showcase card (ZERO backdrop-blur-xl, ZERO 4 colorful boxed pills, ZERO emojis)
// - Updates stale "500 Topics" badge to "150 Ideas · 20 Challenges"
// - Keeps strictly 2 balanced CTAs: Create 1v1 Room | Ghost Duel
import React, { useMemo } from 'react';
import { BookOpen, Crown, EyeOff, Flame, Ghost, Headphones, Mic, PenLine, Play, Plus, Ticket, Users, Volume2 } from 'lucide-react';
import { GAME_REGISTRY, getGameManifest } from '../core/registry';
import { VoxDuelEmblem } from './VoxDuelEmblem';
import type { GameManifest } from '../core/types';
import type { TicketWalletSnapshot } from '../../services/ticketClient';

interface ArenaTabProps {
  busyAction: boolean;
  ticketWallet?: TicketWalletSnapshot;
  onOpenTicketShop?: () => void;
  onLaunchGame: (game: GameManifest) => void;
  onOpenGhostPicker: () => void;
}

const FEATURES = [
  { label: 'Live 1v1 Voice', Icon: Mic, color: 'text-[#0284C7]' },
  { label: '5-Tier Challenges', Icon: Flame, color: 'text-[#4F46E5]' },
  { label: 'Vocab & Writing', Icon: PenLine, color: 'text-[#059669]' },
  { label: 'Reading & Speaking', Icon: BookOpen, color: 'text-[#475569]' },
] as const;

const ECHO_FEATURES = [
  { label: '2–4 Sync Players', Icon: Users, color: 'text-[#0D9488]' },
  { label: 'US & UK Accents', Icon: Headphones, color: 'text-[#0284C7]' },
  { label: '100% Audio-Only', Icon: EyeOff, color: 'text-[#475569]' },
  { label: '4-Axis Scoring', Icon: Volume2, color: 'text-[#0F766E]' },
] as const;

export function ArenaTab({
  busyAction,
  ticketWallet,
  onOpenTicketShop,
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
      {/* Compact Arena Tickets Strip (Silver | Golden | Shop) */}
      {ticketWallet && onOpenTicketShop && (
        <button
          type="button"
          onClick={onOpenTicketShop}
          className="w-full rounded-2xl bg-white border border-[#E2E8F0] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left active:scale-[0.99] transition-transform"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="inline-flex items-center gap-1.5">
              <Ticket className="w-4 h-4 text-[#64748B] shrink-0" strokeWidth={2.2} />
              <span className="text-[12px] font-black text-[#0F172A] num-tabular">
                {ticketWallet.isPro ? '∞' : `${ticketWallet.silverTotal}`}
              </span>
              <span className="text-[11px] font-semibold text-[#64748B]">Silver</span>
            </div>
            <span className="w-px h-4 bg-[#E2E8F0]" aria-hidden="true" />
            <div className="inline-flex items-center gap-1.5">
              <Crown className="w-4 h-4 text-[#D97706] shrink-0" strokeWidth={2.2} />
              <span className="text-[12px] font-black text-[#92400E] num-tabular">
                {ticketWallet.isPro ? `PRO · ${ticketWallet.proDaysLeft}d` : ticketWallet.goldenTickets}
              </span>
              {!ticketWallet.isPro && (
                <span className="text-[11px] font-semibold text-[#B45309]">Golden</span>
              )}
            </div>
          </div>
          <span className="h-7 px-2.5 rounded-full bg-[#FFFBEB] border border-[#FDE68A] text-[11px] font-black text-[#B45309] inline-flex items-center gap-1 shrink-0">
            <Plus className="w-3 h-3" strokeWidth={2.6} />
            <span>Tickets</span>
          </span>
        </button>
      )}
      <section className="rounded-3xl bg-white border border-[#E2E8F0] p-5 space-y-4">
        {/* Identity Header */}
        <div className="flex items-start gap-3.5">
          <VoxDuelEmblem className="w-14 h-14 shrink-0" />
          <div className="min-w-0 flex-1 space-y-1.5 pt-0.5">
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <h2 className="text-[22px] font-semibold text-[#0F172A] tracking-[-0.02em] leading-none">
                {voxDuelGame.title}
              </h2>
              <span className="px-2.5 py-1 rounded-full bg-[#EFF6FF] text-[10.5px] font-semibold text-[#0369A1] whitespace-nowrap shrink-0 num-tabular leading-none">
                150 Ideas · 20 Challenges
              </span>
            </div>
            <p className="text-[12px] font-medium text-[#0284C7] leading-tight">
              Multi-Round Voice Challenge
            </p>
          </div>
        </div>

        {/* Calm 2-Line Description */}
        <p className="text-[13.5px] font-normal text-[#475569] leading-relaxed">
          Fast-paced 1v1 voice battles built on speed, difficulty &amp; multi-round pressure to
          boost thinking, vocabulary, reading, writing &amp; speaking.
        </p>

        {/* Quiet 2x2 Feature Grid (no 4 colorful nested boxes!) */}
        <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 pt-1 border-t border-[#F1F5F9]">
          {FEATURES.map(({ label, Icon, color }) => (
            <div
              key={label}
              className="flex items-center gap-2 text-[12.5px] font-medium text-[#334155] pt-1.5"
            >
              <Icon className={`w-4 h-4 shrink-0 ${color}`} strokeWidth={1.8} />
              <span className="truncate">{label}</span>
            </div>
          ))}
        </div>

        {/* Strictly 2 Tactile 2.5D CTAs (Create 1v1 Room | Ghost Duel) */}
        <div className="space-y-2.5 pt-2 border-t border-[#E2E8F0]">
          <button
            type="button"
            disabled={busyAction}
            onClick={() => onLaunchGame(voxDuelGame)}
            className="tactile-25d tactile-25d-interactive w-full h-[48px] rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-[14px] font-black uppercase tracking-wide inline-flex items-center justify-center gap-2"
            style={{ ['--lip-color' as string]: '#0284C7' }}
          >
            <Play className="w-4 h-4 fill-current" strokeWidth={1.8} />
            <span>Create 1v1 Room</span>
          </button>

          <button
            type="button"
            disabled={busyAction}
            onClick={onOpenGhostPicker}
            className="tactile-25d tactile-25d-interactive w-full h-[46px] rounded-2xl bg-white border-[#CBD5E1] text-[#047857] text-[13px] font-black inline-flex items-center justify-center gap-2"
            style={{ ['--lip-color' as string]: '#CBD5E1' }}
          >
            <Ghost className="w-4 h-4 text-[#059669]" strokeWidth={2} />
            <span>Ghost Duel · Challenge Friends&apos; Tapes</span>
          </button>
        </div>
      </section>

      {echoArenaGame && (
        <section className="rounded-3xl bg-white border border-[#E2E8F0] p-5 space-y-4">
          <div className="flex items-start gap-3.5">
            <div className="w-14 h-14 rounded-2xl bg-[#F0FDFA] border border-[#CCFBF1] flex items-center justify-center text-[#0D9488] shrink-0">
              <Headphones className="w-7 h-7" strokeWidth={2} />
            </div>
            <div className="min-w-0 flex-1 space-y-1.5 pt-0.5">
              <div className="flex items-baseline justify-between gap-2 flex-wrap">
                <h2 className="text-[22px] font-semibold text-[#0F172A] tracking-[-0.02em] leading-none">
                  {echoArenaGame.title}
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-[#F0FDFA] border border-[#99F6E4] text-[10.5px] font-semibold text-[#0F766E] num-tabular whitespace-nowrap shrink-0">
                  100% Audio-Only · 72 Clips
                </span>
              </div>
              <p className="text-[12px] font-medium text-[#0D9488] leading-tight">
                Simultaneous Pronunciation Arena
              </p>
            </div>
          </div>

          <p className="text-[13.5px] font-normal text-[#475569] leading-relaxed">
            Shadow native English together with 2 to 4 players in real time — zero waiting turns,
            zero echo, and instant 4-axis pronunciation scoring.
          </p>

          <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 pt-1 border-t border-[#F1F5F9]">
            {ECHO_FEATURES.map(({ label, Icon, color }) => (
              <div
                key={label}
                className="flex items-center gap-2 text-[12.5px] font-medium text-[#334155] pt-1.5"
              >
                <Icon className={`w-4 h-4 shrink-0 ${color}`} strokeWidth={1.8} />
                <span className="truncate">{label}</span>
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-[#E2E8F0]">
            <button
              type="button"
              disabled={busyAction}
              onClick={() => onLaunchGame(echoArenaGame)}
              className="tactile-25d tactile-25d-interactive w-full h-[48px] rounded-2xl bg-[#0D9488] border-[#0F766E] text-white text-[14px] font-black uppercase tracking-wide inline-flex items-center justify-center gap-2"
              style={{ ['--lip-color' as string]: '#0F766E' }}
            >
              <Play className="w-4 h-4 fill-current" strokeWidth={1.8} />
              <span>Open EchoArena Room</span>
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
