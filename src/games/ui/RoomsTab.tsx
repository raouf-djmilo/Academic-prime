// RoomsTab (Revision 28) — Dedicated Middle Tab for Open Rooms & Room Code Join
// - Single-row "Enter room code... + Join" bar at the top (moved out of ArenaTab)
// - Your Active Room card w/ Re-enter & Close Room (Host Exit Kill)
// - Friends' Open Rooms list w/ live settings & 1-tap Join
// - Clean empty state w/ quick "Create 1v1 Room" CTA
import React, { useState } from 'react';
import { DoorOpen, Play, RefreshCw, Users, X } from 'lucide-react';
import { haptics } from '../../services/tgServerless';
import { resolveEffectiveBundleAssets } from '../core/cardThemes';
import { normalizeRoomCode, type OpenRoomListingItem } from '../core/roomClient';
import { RoomKeyEmblem } from './GameIcons';
import { PlayerAvatar } from './PlayerAvatar';
import type { GameRoomRecord } from '../core/types';

interface RoomsTabProps {
  myOpenRoom: GameRoomRecord | null;
  friendOpenRooms: OpenRoomListingItem[];
  loadingRooms: boolean;
  busyAction: boolean;
  onRefresh: () => void;
  onJoinCode: (code: string) => void;
  onOpenRoom: (room: GameRoomRecord) => void;
  onCloseRoom: (room: GameRoomRecord) => void;
  onCreateRoom: () => void;
  onNotice: (msg: string) => void;
}

export function RoomsTab({
  myOpenRoom,
  friendOpenRooms,
  loadingRooms,
  busyAction,
  onRefresh,
  onJoinCode,
  onOpenRoom,
  onCloseRoom,
  onCreateRoom,
  onNotice,
}: RoomsTabProps) {
  const [joinInput, setJoinInput] = useState('');

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeRoomCode(joinInput);
    if (cleaned.length < 4) {
      onNotice('Enter a valid room code.');
      return;
    }
    setJoinInput('');
    onJoinCode(cleaned);
  };

  const hasAny = Boolean(myOpenRoom) || friendOpenRooms.length > 0;

  return (
    <div className="space-y-3 pb-4">
      {/* Single-Row Room Code Join Bar */}
      <form
        onSubmit={handleJoinSubmit}
        className="rounded-2xl bg-white/90 backdrop-blur-xl border border-slate-900/10 shadow-[0_6px_20px_rgba(15,23,42,0.05)] p-1.5 flex items-center gap-2"
      >
        <div className="relative flex-1 min-w-0">
          <RoomKeyEmblem className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={joinInput}
            onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
            placeholder="Enter room code..."
            maxLength={12}
            className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#F8FAFC] border border-transparent focus:border-[#7DD3FC] focus:bg-white outline-none text-xs font-black text-[#0F172A] placeholder:text-[#94A3B8] placeholder:font-bold tracking-wider transition-colors"
          />
        </div>
        <button
          type="submit"
          disabled={busyAction}
          className="tactile-25d tactile-25d-interactive h-9 px-4 rounded-xl bg-[#F0F9FF] border-[#BAE6FD] text-[#0369A1] text-xs font-black shrink-0"
          style={{ ['--lip-color' as string]: '#BAE6FD' }}
        >
          Join
        </button>
      </form>

      {/* Section Header + Manual Refresh */}
      <div className="flex items-center justify-between px-1">
        <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#64748B]">
          Live Rooms
        </p>
        <button
          type="button"
          onClick={() => {
            haptics.tap('light');
            onRefresh();
          }}
          className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#0284C7]"
        >
          <RefreshCw className={`w-3 h-3 ${loadingRooms ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Your Active Room */}
      {myOpenRoom && (
        <section className="space-y-1.5">
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#0284C7] px-1">
            Your Active Room
          </p>
          <div className="rounded-2xl bg-[#F0F9FF]/90 border border-[#7DD3FC] p-3 flex items-center justify-between gap-2.5 shadow-[0_6px_20px_rgba(14,165,233,0.10)]">
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs font-black text-[#0F172A] truncate">
                VoxDuel · <span className="num-tabular text-[#0284C7]">{myOpenRoom.roomCode}</span>
              </p>
              <p className="text-[11px] font-bold text-[#475569] truncate">
                {myOpenRoom.status === 'waiting'
                  ? 'Waiting for opponent'
                  : 'Match in progress'}{' '}
                · {myOpenRoom.participants.length}/2
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  haptics.tap('light');
                  onOpenRoom(myOpenRoom);
                }}
                className="tactile-25d tactile-25d-interactive h-8 px-3 rounded-xl bg-[#0EA5E9] border-[#0284C7] text-white text-[11px] font-black"
                style={{ ['--lip-color' as string]: '#0284C7' }}
              >
                Re-enter
              </button>
              <button
                type="button"
                aria-label={`Close room ${myOpenRoom.roomCode}`}
                onClick={() => onCloseRoom(myOpenRoom)}
                className="w-8 h-8 rounded-xl bg-white border border-[#FECACA] text-[#DC2626] flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" strokeWidth={2.5} />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Friends' Open Rooms */}
      {friendOpenRooms.length > 0 && (
        <section className="space-y-2">
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#059669] px-1">
            Friends&apos; Open Rooms ({friendOpenRooms.length})
          </p>
          {friendOpenRooms.map((item) => {
            const rAssets = resolveEffectiveBundleAssets(item.hostCardTheme, item.hostCardSlots);
            const hasNp = Boolean(rAssets?.nameplate);
            return (
              <div
                key={item.roomCode}
                className={`relative overflow-hidden rounded-2xl p-3 flex items-center justify-between gap-2.5 ${
                  hasNp
                    ? 'bg-[#12151E] shadow-[0_8px_22px_rgba(12,14,22,0.28)]'
                    : 'bg-white/92 backdrop-blur-xl border border-slate-900/10 shadow-[0_4px_14px_rgba(15,23,42,0.04)]'
                }`}
              >
                {hasNp && rAssets?.nameplate && (
                  <img
                    src={rAssets.nameplate}
                    alt=""
                    aria-hidden="true"
                    className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none"
                  />
                )}
                <div className="relative z-10 flex items-center gap-2.5 min-w-0">
                  <PlayerAvatar
                    userId={item.hostUserId}
                    displayName={item.hostDisplayName}
                    avatarUrl={item.hostAvatarUrl}
                    decorationUrl={rAssets?.avatarDeco}
                    isOnline={true}
                    presenceStatus="in_room"
                    size="sm"
                  />
                  <div className="min-w-0 space-y-0.5">
                    <p
                      className={`text-xs font-black truncate ${
                        hasNp ? 'text-[#FFFBEB]' : 'text-[#0F172A]'
                      }`}
                    >
                      {item.hostDisplayName} ·{' '}
                      <span className={`num-tabular ${hasNp ? 'text-[#FBBF24]' : 'text-[#0284C7]'}`}>
                        {item.roomCode}
                      </span>
                    </p>
                    <p
                      className={`text-[10.5px] font-bold truncate num-tabular ${
                        hasNp ? 'text-[#FDE68A]/90' : 'text-[#64748B]'
                      }`}
                    >
                      {item.totalRounds}R · {item.roleMode === 'random' ? 'Random' : '1-by-1'} ·{' '}
                      {item.paceMode === 'blitz' ? 'Blitz' : 'Classic'} ·{' '}
                      <Users className="w-3 h-3 inline -mt-0.5" /> {item.playersCount}/2
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => onJoinCode(item.roomCode)}
                  className="relative z-10 tactile-25d tactile-25d-interactive h-8 px-3.5 rounded-xl bg-[#10B981] border-[#059669] text-white text-[11px] font-black shrink-0"
                  style={{ ['--lip-color' as string]: '#059669' }}
                >
                  Join
                </button>
              </div>
            );
          })}
        </section>
      )}

      {/* Clean Empty State */}
      {!hasAny && !loadingRooms && (
        <section className="rounded-3xl bg-white/90 backdrop-blur-xl border border-slate-900/10 p-6 text-center space-y-3 shadow-[0_8px_24px_rgba(15,23,42,0.05)]">
          <div className="w-11 h-11 rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] mx-auto flex items-center justify-center">
            <DoorOpen className="w-5 h-5 text-[#0284C7]" strokeWidth={2} />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-black text-[#0F172A]">No open rooms right now</h3>
            <p className="text-[11.5px] font-bold text-[#64748B]">
              Create a live 1v1 VoxDuel room or ask a friend to share their room code.
            </p>
          </div>
          <button
            type="button"
            disabled={busyAction}
            onClick={onCreateRoom}
            className="tactile-25d tactile-25d-interactive h-10 px-5 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-xs font-black inline-flex items-center gap-1.5"
            style={{ ['--lip-color' as string]: '#0284C7' }}
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Create 1v1 Room</span>
          </button>
        </section>
      )}
    </div>
  );
}
