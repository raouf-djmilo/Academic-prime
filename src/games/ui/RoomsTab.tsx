// RoomsTab (Revision 49 — Tranche 3: Special Room Bars + Duolingo Tactile Buttons + Future roomBarSkin Slot)
// - Exact Home-tab Duolingo tactile 2.5D lip buttons (.tactile-25d / --lip-color)
// - Plug-in roomBarSkin slot (reads optional roomBarSkin || equipped nameplate; zero Theme Shop changes yet!)
// - Clear status pills (Waiting 1/2 · In Match 2/2 Full · Paused) + Host/Player role tag
// - High-contrast scrim over skinned room bars so codes & 1/2 counters stay razor sharp
import React, { useState } from 'react';
import { DoorOpen, Pause, Play, RefreshCw, Users, X } from 'lucide-react';
import { haptics } from '../../services/tgServerless';
import { resolveEffectiveBundleAssets } from '../core/cardThemes';
import { normalizeRoomCode, type OpenRoomListingItem } from '../core/roomClient';
import { RoomKeyEmblem } from './GameIcons';
import { PlayerAvatar } from './PlayerAvatar';
import type { GameRoomRecord } from '../core/types';

interface RoomsTabProps {
  currentUserId?: string;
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
  currentUserId = '',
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
  const openFriendsCount = friendOpenRooms.filter(
    (f) => !(f.isFull || f.playersCount >= (f.gameId === 'echo-arena' ? 4 : 2))
  ).length;

  return (
    <div className="space-y-3.5 pb-4">
      {/* Single-Row Room Code Join Bar w/ Duolingo Tactile Join Button */}
      <form
        onSubmit={handleJoinSubmit}
        className="rounded-[20px] bg-white border border-[#E2E8F0] shadow-[0_4px_14px_rgba(15,23,42,0.04)] p-1.5 flex items-center gap-2"
      >
        <div className="relative flex-1 min-w-0">
          <RoomKeyEmblem className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={joinInput}
            onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
            placeholder="Enter room code..."
            maxLength={12}
            className="w-full h-10 pl-9 pr-3 rounded-[14px] bg-[#F8FAFC] border border-transparent focus:border-[#7DD3FC] focus:bg-white outline-none text-xs font-black text-[#0F172A] placeholder:text-[#94A3B8] placeholder:font-bold tracking-wider transition-colors"
          />
        </div>
        <button
          type="submit"
          disabled={busyAction}
          className="tactile-25d tactile-25d-interactive h-10 px-4 rounded-[14px] bg-[#0EA5E9] border-[#0284C7] text-white text-xs font-black uppercase tracking-wide shrink-0"
          style={{ ['--lip-color' as string]: '#0284C7' }}
        >
          Join
        </button>
      </form>

      {/* Section Header + Manual Refresh */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#64748B]">
            Live Rooms
          </p>
          {openFriendsCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[9.5px] font-black text-[#047857] num-tabular">
              {openFriendsCount} Open
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            haptics.tap('light');
            onRefresh();
          }}
          className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#0284C7] active:scale-95"
        >
          <RefreshCw className={`w-3 h-3 ${loadingRooms ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Your Active Room — Special Signature Room Bar (supports future roomBarSkin slot) */}
      {myOpenRoom && (() => {
        const isHost = Boolean(currentUserId && myOpenRoom.hostUserId === currentUserId);
        const isPaused = Boolean(myOpenRoom.matchState?.paused);
        const count = myOpenRoom.participants.length;
        const statusLabel = isPaused
          ? 'Paused'
          : myOpenRoom.status === 'waiting'
          ? 'Waiting'
          : 'In Match';
        const isEcho = myOpenRoom.gameId === 'echo-arena';
        const maxSeats = isEcho ? 4 : 2;
        return (
          <section className="space-y-1.5">
            <p className={`text-[10px] font-extrabold uppercase tracking-wider px-1 ${isEcho ? 'text-[#0F766E]' : 'text-[#0284C7]'}`}>
              Your Active Room
            </p>
            <div className={`rounded-[20px] bg-white p-3 flex items-center justify-between gap-2.5 ${isEcho ? 'border border-[#5EEAD4] shadow-[0_6px_18px_rgba(13,148,136,0.12)]' : 'border border-[#7DD3FC] shadow-[0_6px_18px_rgba(14,165,233,0.12)]'}`}>
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[13px] font-black text-[#0F172A] leading-none">
                    {isEcho ? 'EchoArena' : 'VoxDuel'}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-black tracking-wider num-tabular leading-none ${isEcho ? 'bg-[#F0FDFA] border border-[#99F6E4] text-[#0F766E]' : 'bg-[#F0F9FF] border border-[#BAE6FD] text-[#0284C7]'}`}>
                    {myOpenRoom.roomCode}
                  </span>
                  <span className="px-1.5 py-0.5 rounded-full bg-[#F1F5F9] text-[9.5px] font-extrabold text-[#475569] leading-none">
                    {isHost ? 'Host' : 'Player'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#64748B] num-tabular">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-black leading-none border ${
                      isPaused
                        ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                        : myOpenRoom.status === 'waiting'
                        ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
                        : 'bg-[#F0F9FF] border-[#BAE6FD] text-[#0369A1]'
                    }`}
                  >
                    {isPaused && <Pause className="w-2.5 h-2.5" strokeWidth={2.8} />}
                    <span>{statusLabel}</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Users className="w-3 h-3" />
                    {count}/{maxSeats}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    haptics.tap('medium');
                    onOpenRoom(myOpenRoom);
                  }}
                  className="tactile-25d tactile-25d-interactive h-9 px-3.5 rounded-[14px] bg-[#0EA5E9] border-[#0284C7] text-white text-[11px] font-black uppercase tracking-wide"
                  style={{ ['--lip-color' as string]: '#0284C7' }}
                >
                  Re-enter
                </button>
                <button
                  type="button"
                  aria-label={`${isHost ? 'Close' : 'Leave'} room ${myOpenRoom.roomCode}`}
                  onClick={() => onCloseRoom(myOpenRoom)}
                  className="tactile-25d tactile-25d-interactive w-9 h-9 rounded-[14px] bg-white border-[#FECACA] text-[#DC2626] flex items-center justify-center"
                  style={{ ['--lip-color' as string]: '#FCA5A5' }}
                >
                  <X className="w-3.5 h-3.5" strokeWidth={2.7} />
                </button>
              </div>
            </div>
          </section>
        );
      })()}

      {/* Friends' Open Rooms — Special Bar Cards w/ plug-in roomBarSkin slot (Theme Shop ready!) */}
      {friendOpenRooms.length > 0 && (
        <section className="space-y-2">
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#059669] px-1">
            Friends&apos; Rooms ({friendOpenRooms.length})
          </p>
          {friendOpenRooms.map((item) => {
            const rAssets = resolveEffectiveBundleAssets(item.hostCardTheme, item.hostCardSlots);
            // Plug-in future Theme Shop Room Bar Skin (falls back seamlessly to equipped nameplate)
            const roomBarSkinUrl = item.hostCardSlots?.roomBarSkin || rAssets?.nameplate;
            const hasSkin = Boolean(roomBarSkinUrl);
            const isEcho = item.gameId === 'echo-arena';
            const maxSeats = isEcho ? 4 : 2;
            const isRoomFull = Boolean(item.isFull || item.playersCount >= maxSeats);
            const isPaused = Boolean(item.room?.matchState?.paused);
            return (
              <div
                key={item.roomCode}
                className={`relative overflow-hidden rounded-[20px] p-3 flex items-center justify-between gap-2.5 ${
                  hasSkin
                    ? 'bg-[#12151E] shadow-[0_6px_18px_rgba(12,14,22,0.20)]'
                    : 'bg-white border border-[#E2E8F0] shadow-[0_4px_12px_rgba(15,23,42,0.04)]'
                }`}
              >
                {hasSkin && roomBarSkinUrl && (
                  <>
                    <img
                      src={roomBarSkinUrl}
                      alt=""
                      aria-hidden="true"
                      className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none"
                    />
                    <span
                      aria-hidden="true"
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        background:
                          'linear-gradient(90deg, rgba(15,23,42,0.88) 0%, rgba(15,23,42,0.62) 60%, rgba(15,23,42,0.28) 100%)',
                      }}
                    />
                  </>
                )}
                <div className="relative z-10 flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 shrink-0 flex items-center justify-center">
                    <PlayerAvatar
                      userId={item.hostUserId}
                      displayName={item.hostDisplayName}
                      avatarUrl={item.hostAvatarUrl}
                      decorationUrl={rAssets?.avatarDeco}
                      isOnline={true}
                      presenceStatus="in_room"
                      size="sm"
                    />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p
                        className={`text-[12.5px] font-black truncate leading-none ${
                          hasSkin ? 'text-[#FFFBEB]' : 'text-[#0F172A]'
                        }`}
                      >
                        {item.hostDisplayName}
                      </p>
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-black tracking-wider num-tabular leading-none shrink-0 ${
                          hasSkin
                            ? 'bg-black/40 border border-white/20 text-[#FBBF24]'
                            : 'bg-[#F1F5F9] border border-[#E2E8F0] text-[#0284C7]'
                        }`}
                      >
                        {item.roomCode}
                      </span>
                    </div>
                    <div
                      className={`flex items-center gap-1.5 text-[10.5px] font-bold num-tabular ${
                        hasSkin ? 'text-white/90' : 'text-[#64748B]'
                      }`}
                    >
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[9px] font-black leading-none border shrink-0 ${
                          isPaused
                            ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                            : isRoomFull
                            ? hasSkin
                              ? 'bg-white/15 border-white/25 text-white'
                              : 'bg-[#F1F5F9] border-[#CBD5E1] text-[#475569]'
                            : 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
                        }`}
                      >
                        {isPaused ? 'Paused' : isRoomFull ? 'In Match' : 'Open'}
                      </span>
                      <span className="truncate">
                        {isEcho
                          ? `EchoArena · ${item.room?.config?.totalRounds || 4}R · ${item.playersCount}/${maxSeats}`
                          : `${item.totalRounds}R · ${item.roleMode === 'random' ? 'Random' : '1-by-1'} · ${item.paceMode === 'blitz' ? 'Blitz' : 'Classic'} · ${item.playersCount}/${maxSeats}`}
                      </span>
                    </div>
                  </div>
                </div>
                {isRoomFull ? (
                  <span
                    className={`relative z-10 h-9 px-3 rounded-[14px] text-[10.5px] font-black uppercase tracking-wide inline-flex items-center shrink-0 border ${
                      hasSkin
                        ? 'bg-white/15 border-white/25 text-white/90'
                        : 'bg-[#F1F5F9] border-[#E2E8F0] text-[#64748B]'
                    }`}
                  >
                    Full
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => onJoinCode(item.roomCode)}
                    className="relative z-10 tactile-25d tactile-25d-interactive h-9 px-4 rounded-[14px] bg-[#22C55E] border-[#16A34A] text-white text-[11px] font-black uppercase tracking-wide shrink-0"
                    style={{ ['--lip-color' as string]: '#16A34A' }}
                  >
                    Join
                  </button>
                )}
              </div>
            );
          })}
        </section>
      )}

      {/* Clean Empty State w/ Duolingo Tactile Create Button */}
      {!hasAny && !loadingRooms && (
        <section className="rounded-[24px] bg-white border border-[#E2E8F0] p-6 text-center space-y-3.5 shadow-[0_4px_14px_rgba(15,23,42,0.04)]">
          <div className="w-12 h-12 rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] mx-auto flex items-center justify-center">
            <DoorOpen className="w-5.5 h-5.5 text-[#0284C7]" strokeWidth={2} />
          </div>
          <div className="space-y-1">
            <h3 className="text-[15px] font-black text-[#0F172A]">No open rooms right now</h3>
            <p className="text-[11.5px] font-medium text-[#64748B] leading-relaxed">
              Create a live 1v1 VoxDuel room or ask a friend to share their room code.
            </p>
          </div>
          <button
            type="button"
            disabled={busyAction}
            onClick={onCreateRoom}
            className="tactile-25d tactile-25d-interactive h-11 px-6 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-xs font-black uppercase tracking-wide inline-flex items-center gap-1.5"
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
