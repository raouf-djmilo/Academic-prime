// Room Waiting Lobby View (Revision 20B)
// Balanced full-height layout eliminating the dead white gap above VoiceGlassDock:
// - Match Banner + 2-Seat VS Face-Off Card (120 FPS live speaking rings)
// - Compact Match Info Strip (Rounds · Duration · Token Reward · Voice mode)
// - Friendly Voice Check tip when mic is muted
// - Anchored Play Now / Start Match CTA above the floating VoiceGlassDock
import React, { useEffect, useRef } from 'react';
import { Clock, Mic, Play, Plus, Trophy } from 'lucide-react';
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
  opponentIsFriend?: boolean;
  friendRequestSent?: boolean;
  onAddFriend?: (userId: string) => void;
  onInvite: () => void;
  onStart: () => void;
}

export function RoomLobbyView({
  room,
  manifest,
  currentUser,
  hasPlayableCartridge,
  shareHint,
  opponentIsFriend = true,
  friendRequestSent = false,
  onAddFriend,
  onInvite,
  onStart,
}: RoomLobbyViewProps) {
  const { snapshot } = useVoiceSession();
  const hostP =
    room.participants.find((p) => p.role === 'host') || room.participants[0] || null;
  const oppP =
    room.participants.find((p) => hostP && p.userId !== hostP.userId) || null;

  const hostCard = hostP ? participantToIdentity(hostP) : null;
  const oppCard = oppP ? participantToIdentity(oppP) : null;

  const isMicOff = snapshot.mode === 'muted';
  const voiceModeLabel =
    snapshot.mode === 'open'
      ? 'Open Mic'
      : snapshot.mode === 'ptt'
      ? 'Push-to-Talk'
      : 'Voice Off';

  return (
    <div className="flex-1 flex flex-col justify-between gap-3">
      <div className="space-y-3">
        {/* Match Banner */}
        <section
          className="tactile-25d rounded-3xl px-4 py-3 text-center space-y-1"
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
          <h2 className="text-lg font-black text-[#0F172A] leading-tight">
            {oppCard ? 'Both Players Ready' : 'Waiting for Opponent'}
          </h2>
          <p className="text-[11.5px] font-bold text-[#475569] leading-snug max-w-sm mx-auto">
            {manifest?.purpose ||
              'Invite a friend from Telegram to play together in real time.'}
          </p>
        </section>

        {/* 2-Seat Face-Off Card (liveVoiceSync drives 120 FPS rings via DOM refs!) */}
        <section className="tactile-25d rounded-3xl bg-white p-4">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            {/* Host Seat */}
            <div className="flex flex-col items-center text-center gap-1 min-w-0">
              {hostCard ? (
                <>
                  <LiveVoiceAvatar
                    userId={hostCard.userId}
                    displayName={hostCard.displayName}
                    avatarUrl={hostCard.avatarUrl}
                    isOnline={true}
                    size="xl"
                  />
                  <p className="text-xs font-black text-[#0F172A] truncate w-full mt-0.5">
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
                </>
              ) : null}
            </div>

            {/* Center VS Badge */}
            <div className="w-9 h-9 rounded-full bg-[#F1F5F9] border border-[#E2E8F0] flex items-center justify-center text-[10.5px] font-black text-[#475569] shrink-0">
              VS
            </div>

            {/* Opponent Seat or Interactive + Invite Slot */}
            <div className="flex flex-col items-center text-center gap-1 min-w-0">
              {oppCard ? (
                <>
                  <LiveVoiceAvatar
                    userId={oppCard.userId}
                    displayName={oppCard.displayName}
                    avatarUrl={oppCard.avatarUrl}
                    isOnline={oppCard.isOnline}
                    size="xl"
                  />
                  <p className="text-xs font-black text-[#0F172A] truncate w-full mt-0.5">
                    {oppCard.displayName}
                    {oppCard.userId === currentUser.telegramId ? ' (You)' : ''}
                  </p>
                  <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[10px] font-black text-[#334155]">
                    <span>{oppCard.rankTier}</span>
                    <span className="text-[#CBD5E1]">·</span>
                    <span className="inline-flex items-center gap-0.5 num-tabular">
                      <TokenCoinEmblem className="w-3.5 h-3.5" />
                      {oppCard.tokens}
                    </span>
                  </div>
                  {!opponentIsFriend && onAddFriend && oppCard.userId !== currentUser.telegramId && (
                    <button
                      type="button"
                      disabled={friendRequestSent}
                      onClick={() => onAddFriend(oppCard.userId)}
                      className={`mt-1 h-6 px-2.5 rounded-full text-[10px] font-extrabold border transition-colors ${
                        friendRequestSent
                          ? 'bg-[#DCFCE7] border-[#86EFAC] text-[#15803D]'
                          : 'bg-[#F0F9FF] border-[#7DD3FC] text-[#0284C7] hover:bg-[#E0F2FE]'
                      }`}
                    >
                      {friendRequestSent ? 'Request Sent' : 'Add Friend'}
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={onInvite}
                  className="group flex flex-col items-center gap-1 w-full py-0.5"
                >
                  <div className="w-16 h-16 rounded-full border-2 border-dashed border-[#7DD3FC] bg-[#F0F9FF] group-hover:bg-[#E0F2FE] flex items-center justify-center text-[#0284C7] transition-colors">
                    <Plus className="w-7 h-7" strokeWidth={2.4} />
                  </div>
                  <span className="text-xs font-black text-[#0284C7] mt-0.5">
                    Invite Friend
                  </span>
                  <span className="text-[10px] font-bold text-[#64748B]">In-app or Telegram</span>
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

        {/* Voice Check Tip when mic is off */}
        {isMicOff && (
          <div className="rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] px-3 py-2 flex items-center gap-2">
            <div className="w-6 h-6 rounded-full bg-white border border-[#BAE6FD] flex items-center justify-center text-[#0284C7] shrink-0">
              <Mic className="w-3 h-3" strokeWidth={2.3} />
            </div>
            <p className="text-[11px] font-bold text-[#0369A1] leading-snug">
              {snapshot.peerConnectedCount > 0
                ? 'Audio linked — you can listen now. Tap Mic below to talk.'
                : 'Tap Mic below to talk live while waiting and playing.'}
            </p>
          </div>
        )}
      </div>

      {/* Anchored Primary CTA */}
      <div className="pt-1 pb-1">
        {hasPlayableCartridge ? (
          <button
            type="button"
            onClick={onStart}
            className="tactile-25d tactile-25d-interactive w-full h-11 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-sm font-black inline-flex items-center justify-center gap-2"
            style={{ ['--lip-color' as string]: '#0284C7' }}
          >
            <Play className="w-4 h-4 fill-current" />
            <span>{oppCard ? 'Start Match' : 'Play Now'}</span>
          </button>
        ) : (
          <div className="tactile-25d rounded-2xl bg-white p-4 text-center text-xs font-bold text-[#64748B]">
            This game is coming soon.
          </div>
        )}
      </div>
    </div>
  );
}
