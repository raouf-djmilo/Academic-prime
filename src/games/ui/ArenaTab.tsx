// ArenaTab (Revision 20A) — Clean player-facing Games hub with Invite Card,
// Active Rooms (real avatars + Close/Leave), and custom dual-tone Games catalog.
import React, { useMemo, useState } from 'react';
import { Clock, Play, Users, X } from 'lucide-react';
import { haptics } from '../../services/tgServerless';
import {
  GAME_REGISTRY,
  SKILL_FILTER_GROUPS,
  formatDurationLabel,
  formatModeLabel,
  formatPlayerRange,
  formatSkillBadgeLabel,
  getGameManifest,
} from '../core/registry';
import { normalizeRoomCode } from '../core/roomClient';
import { GameCategoryEmblem, InvitePlaneEmblem, RoomKeyEmblem } from './GameIcons';
import { PlayerAvatar } from './PlayerAvatar';
import type { GameManifest, GameRoomRecord } from '../core/types';

interface ArenaTabProps {
  rooms: GameRoomRecord[];
  currentUserId: string;
  busyAction: boolean;
  onQuickInvite: () => void;
  onLaunchGame: (game: GameManifest) => void;
  onLaunchSolo: (game: GameManifest) => void;
  onJoinCode: (code: string) => void;
  onOpenRoom: (room: GameRoomRecord) => void;
  onCloseRoom: (room: GameRoomRecord) => void;
  onNotice: (msg: string) => void;
}

export function ArenaTab({
  rooms,
  currentUserId,
  busyAction,
  onQuickInvite,
  onLaunchGame,
  onLaunchSolo,
  onJoinCode,
  onOpenRoom,
  onCloseRoom,
  onNotice,
}: ArenaTabProps) {
  const [skillFilter, setSkillFilter] =
    useState<(typeof SKILL_FILTER_GROUPS)[number]['id']>('all');
  const [joinInput, setJoinInput] = useState('');
  const [showAllRooms, setShowAllRooms] = useState(false);

  const filteredGames = useMemo(() => {
    const group = SKILL_FILTER_GROUPS.find((g) => g.id === skillFilter) || SKILL_FILTER_GROUPS[0];
    return GAME_REGISTRY.filter(group.match);
  }, [skillFilter]);

  const activeRooms = rooms.filter((r) => r.status === 'waiting' || r.status === 'active');
  const visibleRooms = showAllRooms ? activeRooms : activeRooms.slice(0, 2);
  const hiddenRoomCount = Math.max(0, activeRooms.length - 2);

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

  return (
    <div className="space-y-4 pb-6">
      {/* Unified Invite & Join Card */}
      <section
        className="tactile-25d rounded-3xl p-4 space-y-3"
        style={{
          backgroundColor: '#F0F9FF',
          borderColor: '#BAE6FD',
          ['--lip-color' as string]: '#7DD3FC',
        }}
      >
        <div className="flex items-start gap-3">
          <InvitePlaneEmblem className="w-10 h-10 shrink-0" />
          <div className="space-y-0.5 min-w-0">
            <h2 className="text-[16px] font-black text-[#0F172A] leading-tight">
              Play with Friends
            </h2>
            <p className="text-xs font-bold text-[#475569] leading-snug">
              Send a quick match link to any Telegram friend, or enter a room code to join theirs.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={busyAction}
          onClick={onQuickInvite}
          className="tactile-25d tactile-25d-interactive w-full h-11 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-sm font-black inline-flex items-center justify-center gap-2"
          style={{ ['--lip-color' as string]: '#0284C7' }}
        >
          <span>Invite Friend on Telegram</span>
        </button>

        <form onSubmit={handleJoinSubmit} className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <RoomKeyEmblem className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={joinInput}
              onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
              placeholder="Room code"
              maxLength={12}
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-[#BAE6FD] focus:border-[#0284C7] outline-none text-xs font-black text-[#0F172A] placeholder:text-[#94A3B8] placeholder:font-bold tracking-wider"
            />
          </div>
          <button
            type="submit"
            disabled={busyAction}
            className="tactile-25d tactile-25d-interactive h-10 px-4 rounded-xl bg-white border-[#CBD5E1] text-[#0369A1] text-xs font-black shrink-0"
            style={{ ['--lip-color' as string]: '#CBD5E1' }}
          >
            Join
          </button>
        </form>
      </section>

      {/* Active Rooms capped at 2 visible rows so Games stay above the fold */}
      {activeRooms.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2 px-1">
            <p className="eyebrow-track text-[#64748B]">Open Rooms ({activeRooms.length})</p>
            {hiddenRoomCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  haptics.select();
                  setShowAllRooms((v) => !v);
                }}
                className="text-[11px] font-extrabold text-[#0284C7]"
              >
                {showAllRooms ? 'Show less' : `Show ${hiddenRoomCount} more`}
              </button>
            )}
          </div>
          <div className="space-y-2">
            {visibleRooms.map((r) => {
              const meta = getGameManifest(r.gameId);
              const leadPlayer = r.participants[0];
              const myRow = r.participants.find((p) => p.userId === currentUserId);
              const statusLabel =
                myRow?.status === 'submitted'
                  ? 'Submitted · Waiting'
                  : r.status === 'waiting'
                  ? 'Waiting for opponent'
                  : 'Ready to play';
              return (
                <div
                  key={r.roomCode}
                  className="tactile-25d rounded-2xl bg-white px-3 py-2.5 flex items-center justify-between gap-2.5"
                >
                  <button
                    type="button"
                    onClick={() => {
                      haptics.tap('light');
                      onOpenRoom(r);
                    }}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                  >
                    {leadPlayer ? (
                      <PlayerAvatar
                        userId={leadPlayer.userId}
                        displayName={leadPlayer.displayName}
                        avatarUrl={leadPlayer.avatarUrl || leadPlayer.photoUrl}
                        isOnline={Boolean(leadPlayer.isOnline)}
                        size="sm"
                      />
                    ) : null}
                    <div className="min-w-0">
                      <p className="text-xs font-black text-[#0F172A] truncate">
                        {meta?.title || 'Match Room'} ·{' '}
                        <span className="num-tabular text-[#0284C7]">{r.roomCode}</span>
                      </p>
                      <p className="text-[11px] font-bold text-[#64748B] truncate">
                        {leadPlayer ? leadPlayer.displayName : 'Open seat'} · {statusLabel}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        haptics.tap('light');
                        onOpenRoom(r);
                      }}
                      className="tactile-25d tactile-25d-interactive h-8 px-3 rounded-xl bg-[#0EA5E9] border-[#0284C7] text-white text-[11px] font-black"
                      style={{ ['--lip-color' as string]: '#0284C7' }}
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      aria-label={`Close room ${r.roomCode}`}
                      onClick={() => onCloseRoom(r)}
                      className="w-8 h-8 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-[#64748B] hover:text-[#DC2626] hover:border-[#FECACA] flex items-center justify-center transition-colors"
                    >
                      <X className="w-3.5 h-3.5" strokeWidth={2.5} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Clean Player-Facing Games Grid */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 px-1">
          <p className="eyebrow-track text-[#64748B]">Games</p>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {SKILL_FILTER_GROUPS.map((g) => {
            const active = skillFilter === g.id;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => {
                  haptics.select();
                  setSkillFilter(g.id);
                }}
                className={`h-8 px-3.5 rounded-full text-[11px] font-extrabold whitespace-nowrap border transition-colors shrink-0 ${
                  active
                    ? 'bg-[#0F172A] text-white border-[#0F172A]'
                    : 'bg-white text-[#475569] border-[#E2E8F0]'
                }`}
              >
                {g.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-3">
          {filteredGames.map((game) => {
            const isPlayable = Boolean(game.loader);
            return (
              <div
                key={game.id}
                className="tactile-25d rounded-3xl p-4 space-y-3"
                style={{
                  backgroundColor: isPlayable ? game.accentBg : '#FFFFFF',
                  borderColor: isPlayable ? game.accentColor : '#E2E8F0',
                  ['--lip-color' as string]: isPlayable ? game.accentLip : '#CBD5E1',
                }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <GameCategoryEmblem game={game} className="w-11 h-11 shrink-0" />
                    <div className="min-w-0 space-y-0.5">
                      <h3 className="text-[15px] font-black text-[#0F172A] truncate leading-tight">
                        {game.title}
                      </h3>
                      <p className="text-[11px] font-extrabold text-[#0284C7] leading-tight">
                        {formatSkillBadgeLabel(game.skills)}
                      </p>
                      <p className="text-xs font-bold text-[#475569] leading-snug pt-0.5">
                        {game.tagline}
                      </p>
                    </div>
                  </div>

                  {isPlayable ? (
                    <div className="flex flex-col gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => onLaunchGame(game)}
                        className="tactile-25d tactile-25d-interactive h-9 px-3.5 rounded-xl bg-[#0EA5E9] border-[#0284C7] text-white text-xs font-black inline-flex items-center justify-center gap-1"
                        style={{ ['--lip-color' as string]: '#0284C7' }}
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>1v1 Room</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => onLaunchSolo(game)}
                        className="h-7 px-3 rounded-xl bg-white border border-[#CBD5E1] text-[#334155] text-[10.5px] font-extrabold inline-flex items-center justify-center hover:border-[#0EA5E9] hover:text-[#0284C7] transition-colors"
                      >
                        Solo
                      </button>
                    </div>
                  ) : (
                    <span className="px-2.5 py-1 rounded-full bg-[#F1F5F9] border border-[#E2E8F0] text-[10px] font-extrabold text-[#64748B] whitespace-nowrap shrink-0">
                      Soon
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-[#64748B] pt-2 border-t border-black/5">
                  <span className="inline-flex items-center gap-1">
                    <Users className="w-3.5 h-3.5" />
                    {formatPlayerRange(game.minPlayers, game.maxPlayers)}
                  </span>
                  <span>{formatModeLabel(game.networkMode)}</span>
                  <span className="inline-flex items-center gap-1 num-tabular">
                    <Clock className="w-3.5 h-3.5" />
                    {formatDurationLabel(game.estimatedSec)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
