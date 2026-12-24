// Room Waiting Lobby View (Revision 22)
// - Level-aligned 2-seat VS Face-Off Card (fixes vertical avatar offset)
// - Strict Host / Guest Lobby Authority:
//   * Host starts the match (enabled once Guest is Ready; or Practice Solo when alone)
//   * Guest toggles Ready / Not Ready only (never starts the room)
// - Balanced role badges (HOST / READY / WAITING) + server-synced Friend Request button
import React, { useEffect, useRef } from 'react';
import { Check, Clock, Mic, Play, Plus, Trophy, UserPlus } from 'lucide-react';
import { formatDurationLabel, formatModeLabel } from '../core/registry';
import { participantToIdentity } from '../core/roomClient';
import { useVoiceSession } from '../voice/VoiceSessionProvider';
import { TokenCoinEmblem } from './GameIcons';
import { PlayerAvatar, type PlayerAvatarProps } from './PlayerAvatar';
import type { GameManifest, GamePlayerIdentity, GameRoomRecord } from '../core/types';

function LiveVoiceAvatar(props: Omit<PlayerAvatarProps, 'ringRef' | 'haloRef'>) {
  const ringRef = useRef<HTMLSpanElement | null>(null);
  const haloRef = useRef<HTMLSpanElement | null>(null);
  const { getPeerLevel, subscribeVoiceFrames } = useVoiceSession();

  useEffect(() => {
    return subscribeVoiceFrames(() => {
      const level = getPeerLevel(props.userId);
      const active = level >= 0.08;
      if (ringRef.current) {
        ringRef.current.style.opacity = active ? Math.min(1, 0.35 + level * 0.75).toFixed(2) : '0';
        ringRef.current.style.transform = `scale(${(1 + level * 0.16).toFixed(3)})`;
      }
      if (haloRef.current) {
        haloRef.current.style.opacity = active ? (level * 0.42).toFixed(2) : '0';
        haloRef.current.style.transform = `scale(${(1.06 + level * 0.24).toFixed(3)})`;
      }
    });
  }, [props.userId, getPeerLevel, subscribeVoiceFrames]);

  return <PlayerAvatar {...props} ringRef={ringRef} haloRef={haloRef} />;
}

interface RoomLobbyViewProps {
  room: GameRoomRecord;
  manifest?: GameManifest;
  currentUser: GamePlayerIdentity;
  hasPlayableCartridge: boolean;
  shareHint: string | null;
  busyLobbyAction?: boolean;
  opponentFriendState?: 'friends' | 'sent' | 'incoming' | 'none';
  onInspectPlayer?: (userId: string) => void;
  onAddFriend?: (userId: string) => void;
  onAcceptIncomingFriend?: (userId: string) => void;
  onInvite: () => void;
  onToggleReady: (nextReady: boolean) => void;
  onStart: (soloMode?: boolean) => void;
  onHostCloseRoom?: () => void;
}

export function RoomLobbyView({
  room,
  manifest,
  currentUser,
  hasPlayableCartridge,
  shareHint,
  busyLobbyAction = false,
  opponentFriendState = 'friends',
  onInspectPlayer,
  onAddFriend,
  onAcceptIncomingFriend,
  onInvite,
  onToggleReady,
  onStart,
  onHostCloseRoom,
}: RoomLobbyViewProps) {
  const { snapshot } = useVoiceSession();
  const hostP =
    room.participants.find((p) => p.role === 'host') ||
    room.participants.find((p) => p.userId === room.hostUserId) ||
    room.participants[0] ||
    null;
  const oppP =
    room.participants.find((p) => hostP && p.userId !== hostP.userId) || null;

  const hostCard = hostP ? participantToIdentity(hostP) : null;
  const oppCard = oppP ? participantToIdentity(oppP) : null;

  const isHost = currentUser.telegramId === room.hostUserId;
  const myParticipant = room.participants.find((p) => p.userId === currentUser.telegramId);
  const isGuestReady = oppP?.status === 'ready' || oppP?.status === 'submitted';
  const amIReady = myParticipant?.status === 'ready';

  const isMicOff = snapshot.mode === 'muted';
  const hasLinkedAudio = snapshot.peerConnectedCount > 0;
  const voiceModeLabel =
    snapshot.connectionState === 'reconnecting'
      ? 'Reconnecting'
      : snapshot.mode === 'open'
      ? 'Open Mic'
      : snapshot.mode === 'ptt'
      ? 'PTT'
      : hasLinkedAudio
      ? 'Listening'
      : 'Voice Off';

  const oppPresenceStatus =
    oppP?.presenceStatus || (oppCard?.isOnline ? 'online' : 'offline');
  const oppPresenceNotice =
    snapshot.connectionState === 'reconnecting' && oppCard
      ? 'Reconnecting...'
      : oppPresenceStatus === 'away'
      ? 'Away · Minimized'
      : oppPresenceStatus === 'offline' && oppCard
      ? 'Disconnected'
      : null;

  const bannerTitle = !oppCard
    ? 'Waiting for Opponent'
    : room.hostDisconnected && !isHost
    ? 'Host Disconnected'
    : isGuestReady
    ? 'Both Players Ready'
    : isHost
    ? `Waiting for ${oppCard.displayName}`
    : 'Tap Ready When Set';

  return (
    <div className="flex-1 flex flex-col justify-between gap-2 pb-20">
      <div className="space-y-2.5">
        {/* Match Banner (compact for mobile viewport clearance) */}
        <section
          className="tactile-25d rounded-3xl px-4 py-2.5 text-center space-y-0.5"
          style={{
            backgroundColor: manifest?.accentBg || '#F0F9FF',
            borderColor: manifest?.accentColor || '#0EA5E9',
            ['--lip-color' as string]: manifest?.accentLip || '#0284C7',
          }}
        >
          <p
            className="text-[10px] font-extrabold uppercase tracking-wider"
            style={{ color: manifest?.accentLip || '#0284C7' }}
          >
            {manifest ? formatModeLabel(manifest.networkMode) : 'Turn-Based'} · Room {room.roomCode}
          </p>
          <h2 className="text-[17px] font-black text-[#0F172A] leading-tight">{bannerTitle}</h2>
          <p className="text-[11px] font-bold text-[#475569] leading-snug max-w-sm mx-auto line-clamp-2">
            {manifest?.purpose ||
              'Invite a friend from Telegram to play together in real time.'}
          </p>
        </section>

        {/* 2-Seat Face-Off Card (items-start guarantees identical avatar baseline on both sides) */}
        <section className="tactile-25d rounded-3xl bg-white p-3.5">
          <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-2">
            {/* Host Seat */}
            <div className="flex flex-col items-center text-center gap-1 min-w-0">
              {hostCard ? (
                <>
                  <LiveVoiceAvatar
                    userId={hostCard.userId}
                    displayName={hostCard.displayName}
                    avatarUrl={hostCard.avatarUrl}
                    isOnline={true}
                    presenceStatus={hostP?.presenceStatus || 'in_room'}
                    size="lg"
                  />
                  <p className="text-xs font-black text-[#0F172A] truncate w-full mt-1">
                    {hostCard.displayName}
                    {hostCard.userId === currentUser.telegramId ? ' (You)' : ''}
                  </p>
                  <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[10px] font-black text-[#334155]">
                    <span>{hostCard.rankTier}</span>
                    <span className="text-[#CBD5E1]">·</span>
                    <span className="inline-flex items-center gap-0.5 num-tabular">
                      <TokenCoinEmblem className="w-3.5 h-3.5" />
                      {hostCard.tokens}
                    </span>
                  </div>
                  <span className="mt-0.5 inline-flex items-center h-6 px-2.5 rounded-full bg-[#F0F9FF] border border-[#BAE6FD] text-[10px] font-extrabold text-[#0369A1]">
                    Room Host
                  </span>
                </>
              ) : null}
            </div>

            {/* Center VS Badge aligned to avatar center */}
            <div className="mt-3.5 w-9 h-9 rounded-full bg-[#F1F5F9] border border-[#E2E8F0] flex items-center justify-center text-[10.5px] font-black text-[#475569] shrink-0">
              VS
            </div>

            {/* Opponent Seat or Interactive + Invite Slot */}
            <div className="flex flex-col items-center text-center gap-1 min-w-0">
              {oppCard ? (
                <>
                  <button
                    type="button"
                    onClick={() => onInspectPlayer?.(oppCard.userId)}
                    className="flex flex-col items-center text-center gap-1 min-w-0 w-full group"
                    aria-label={`View ${oppCard.displayName} profile`}
                  >
                    <LiveVoiceAvatar
                      userId={oppCard.userId}
                      displayName={oppCard.displayName}
                      avatarUrl={oppCard.avatarUrl}
                      isOnline={oppCard.isOnline}
                      presenceStatus={oppPresenceStatus}
                      size="lg"
                    />
                    <p className="text-xs font-black text-[#0F172A] group-hover:text-[#0284C7] truncate w-full mt-1 transition-colors">
                      {oppCard.displayName}
                      {oppCard.userId === currentUser.telegramId ? ' (You)' : ''}
                    </p>
                  </button>
                  <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[10px] font-black text-[#334155]">
                    <span>{oppCard.rankTier}</span>
                    <span className="text-[#CBD5E1]">·</span>
                    <span className="inline-flex items-center gap-0.5 num-tabular">
                      <TokenCoinEmblem className="w-3.5 h-3.5" />
                      {oppCard.tokens}
                    </span>
                  </div>

                  {/* Live presence notice (Away / Disconnected / Reconnecting) */}
                  {oppPresenceNotice && (
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[9.5px] font-extrabold ${
                        oppPresenceStatus === 'away'
                          ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                          : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                      }`}
                    >
                      {oppPresenceNotice}
                    </span>
                  )}

                  {/* Guest Ready Pill */}
                  <span
                    className={`mt-0.5 inline-flex items-center gap-1 h-6 px-2.5 rounded-full border text-[10px] font-extrabold ${
                      isGuestReady
                        ? 'bg-[#DCFCE7] border-[#86EFAC] text-[#15803D]'
                        : 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                    }`}
                  >
                    {isGuestReady && <Check className="w-3 h-3" strokeWidth={2.8} />}
                    <span>{isGuestReady ? 'Ready' : 'Not Ready'}</span>
                  </span>

                  {/* Optional explicit Friend Request button (strictly separated from room) */}
                  {oppCard.userId !== currentUser.telegramId &&
                    opponentFriendState !== 'friends' && (
                      <button
                        type="button"
                        disabled={opponentFriendState === 'sent'}
                        onClick={() => {
                          if (opponentFriendState === 'incoming' && onAcceptIncomingFriend) {
                            onAcceptIncomingFriend(oppCard.userId);
                          } else if (opponentFriendState === 'none' && onAddFriend) {
                            onAddFriend(oppCard.userId);
                          }
                        }}
                        className={`mt-0.5 h-6 px-2.5 rounded-full text-[10px] font-extrabold border inline-flex items-center gap-1 transition-colors ${
                          opponentFriendState === 'sent'
                            ? 'bg-[#DCFCE7] border-[#86EFAC] text-[#15803D]'
                            : opponentFriendState === 'incoming'
                            ? 'bg-[#0EA5E9] border-[#0284C7] text-white'
                            : 'bg-[#F8FAFC] border-[#CBD5E1] text-[#0369A1] hover:bg-[#F0F9FF]'
                        }`}
                      >
                        {opponentFriendState === 'sent' ? (
                          <Check className="w-2.5 h-2.5" strokeWidth={2.8} />
                        ) : (
                          <UserPlus className="w-2.5 h-2.5" />
                        )}
                        <span>
                          {opponentFriendState === 'sent'
                            ? 'Request Sent'
                            : opponentFriendState === 'incoming'
                            ? 'Accept Friend'
                            : 'Add Friend'}
                        </span>
                      </button>
                    )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={onInvite}
                  className="group flex flex-col items-center gap-1 w-full"
                >
                  <div className="w-14 h-14 rounded-full border-2 border-dashed border-[#7DD3FC] bg-[#F0F9FF] group-hover:bg-[#E0F2FE] flex items-center justify-center text-[#0284C7] transition-colors">
                    <Plus className="w-6 h-6" strokeWidth={2.4} />
                  </div>
                  <span className="text-xs font-black text-[#0284C7] mt-1">
                    Invite Friend
                  </span>
                  <span className="text-[10px] font-bold text-[#64748B]">
                    Send VS card
                  </span>
                </button>
              )}
            </div>
          </div>

          {shareHint && (
            <p className="text-[11px] font-extrabold text-[#0369A1] text-center mt-2.5 pt-2 border-t border-[#E2E8F0]">
              {shareHint}
            </p>
          )}
        </section>

        {/* Compact Match Info Strip */}
        <section className="grid grid-cols-3 gap-2">
          <div className="tactile-25d rounded-2xl bg-white px-2 py-2 text-center space-y-0.5 min-w-0">
            <p className="text-[9px] font-extrabold uppercase tracking-wider text-[#64748B] inline-flex items-center justify-center gap-0.5 whitespace-nowrap">
              <Clock className="w-3 h-3 shrink-0" />
              Round
            </p>
            <p className="text-[11.5px] font-black text-[#0F172A] num-tabular whitespace-nowrap">
              4 Qs · {manifest ? formatDurationLabel(manifest.estimatedSec) : '30s'}
            </p>
          </div>
          <div className="tactile-25d rounded-2xl bg-white px-2 py-2 text-center space-y-0.5 min-w-0">
            <p className="text-[9px] font-extrabold uppercase tracking-wider text-[#64748B] inline-flex items-center justify-center gap-0.5 whitespace-nowrap">
              <Trophy className="w-3 h-3 text-[#D97706] shrink-0" />
              Reward
            </p>
            <p className="text-[11.5px] font-black text-[#B45309] num-tabular whitespace-nowrap">
              +30 Tokens
            </p>
          </div>
          <div className="tactile-25d rounded-2xl bg-white px-2 py-2 text-center space-y-0.5 min-w-0">
            <p className="text-[9px] font-extrabold uppercase tracking-wider text-[#64748B] inline-flex items-center justify-center gap-0.5 whitespace-nowrap">
              <Mic className="w-3 h-3 text-[#0284C7] shrink-0" />
              Voice
            </p>
            <p className="text-[11.5px] font-black text-[#0F172A] truncate whitespace-nowrap">
              {voiceModeLabel}
            </p>
          </div>
        </section>

        {/* Host disconnected warning for Guest */}
        {!isHost && room.hostDisconnected && (
          <div className="rounded-2xl bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 text-center text-[11px] font-extrabold text-[#B91C1C]">
            Host appears disconnected — you can close this room anytime using the X button above.
          </div>
        )}

        {/* Voice Check Tip when mic is off (compact single-line) */}
        {isMicOff && (
          <div className="rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] px-3 py-1.5 flex items-center gap-2">
            <div className="w-5 h-5 rounded-full bg-white border border-[#BAE6FD] flex items-center justify-center text-[#0284C7] shrink-0">
              <Mic className="w-3 h-3" strokeWidth={2.3} />
            </div>
            <p className="text-[11px] font-bold text-[#0369A1] leading-snug truncate">
              {hasLinkedAudio
                ? 'Audio linked — listening live. Tap Mic below to talk.'
                : 'Tap Mic below to talk live while waiting.'}
            </p>
          </div>
        )}
      </div>

      {/* Host-only Start vs Guest Ready / Not Ready CTA */}
      <div className="pt-1 pb-1 space-y-2">
        {!hasPlayableCartridge ? (
          <div className="tactile-25d rounded-2xl bg-white p-4 text-center text-xs font-bold text-[#64748B]">
            This game is coming soon.
          </div>
        ) : isHost ? (
          !oppCard ? (
            <>
              <button
                type="button"
                onClick={onInvite}
                className="tactile-25d tactile-25d-interactive w-full h-11 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-sm font-black inline-flex items-center justify-center gap-2"
                style={{ ['--lip-color' as string]: '#0284C7' }}
              >
                <Plus className="w-4 h-4" strokeWidth={2.6} />
                <span>Invite Friend</span>
              </button>
              <button
                type="button"
                disabled={busyLobbyAction}
                onClick={() => onStart(true)}
                className="w-full h-9 rounded-xl text-xs font-extrabold text-[#475569] hover:text-[#0F172A] transition-colors"
              >
                Practice Solo While Waiting
              </button>
              {onHostCloseRoom && (
                <button
                  type="button"
                  disabled={busyLobbyAction}
                  onClick={onHostCloseRoom}
                  className="w-full h-8 rounded-xl text-[11px] font-bold text-[#64748B] hover:text-[#DC2626] transition-colors"
                >
                  Close Room
                </button>
              )}
            </>
          ) : (
            <div className="space-y-1.5">
              <button
                type="button"
                disabled={!isGuestReady || busyLobbyAction}
                onClick={() => onStart(false)}
                className={`tactile-25d w-full h-11 rounded-2xl text-sm font-black inline-flex items-center justify-center gap-2 transition-colors ${
                  isGuestReady
                    ? 'tactile-25d-interactive bg-[#0EA5E9] border-[#0284C7] text-white'
                    : 'bg-[#E2E8F0] border-[#CBD5E1] text-[#64748B] cursor-not-allowed'
                }`}
                style={{ ['--lip-color' as string]: isGuestReady ? '#0284C7' : '#CBD5E1' }}
              >
                <Play className="w-4 h-4 fill-current" />
                <span>
                  {busyLobbyAction
                    ? 'Starting...'
                    : isGuestReady
                    ? 'Start Match'
                    : `Waiting for ${oppCard.displayName} to Ready`}
                </span>
              </button>
              {onHostCloseRoom && (
                <button
                  type="button"
                  disabled={busyLobbyAction}
                  onClick={onHostCloseRoom}
                  className="w-full h-8 rounded-xl text-[11px] font-bold text-[#64748B] hover:text-[#DC2626] transition-colors"
                >
                  Close Room
                </button>
              )}
            </div>
          )
        ) : (
          <div className="space-y-1.5">
            <button
              type="button"
              disabled={busyLobbyAction}
              onClick={() => onToggleReady(!amIReady)}
              className={`tactile-25d tactile-25d-interactive w-full h-11 rounded-2xl text-sm font-black inline-flex items-center justify-center gap-2 transition-colors ${
                amIReady
                  ? 'bg-[#10B981] border-[#059669] text-white'
                  : 'bg-[#0EA5E9] border-[#0284C7] text-white'
              }`}
              style={{ ['--lip-color' as string]: amIReady ? '#059669' : '#0284C7' }}
            >
              <Check className="w-4 h-4" strokeWidth={2.8} />
              <span>
                {busyLobbyAction ? 'Updating...' : amIReady ? 'Ready (Tap to Cancel)' : 'I Am Ready'}
              </span>
            </button>
            <p className="text-[11px] font-bold text-[#64748B] text-center">
              {amIReady
                ? `Waiting for ${hostCard?.displayName || 'Host'} to start the match...`
                : 'Toggle Ready so the host can start the match.'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
