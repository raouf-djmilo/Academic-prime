// Room Waiting Lobby View (Revision 26 Step 1)
// - Level-aligned 2-seat VS Face-Off Card (fixes vertical avatar offset)
// - Tight 390x844 VoxDuel layout above the ~60px floating Liquid Glass dock (zero forced scroll)
// - Strict Host / Guest Lobby Authority:
//   * Host edits Match Setup (Rounds / Roles / Pace) & starts the match
//   * Guest sees live read-only badges w/ 1.2s sky-glow flash on updates & Confirm Ready (Updated Rules)
import React, { useEffect, useRef } from 'react';
import {
  ArrowLeftRight,
  Check,
  Clock,
  Flame,
  Mic,
  Play,
  Plus,
  Shuffle,
  SlidersHorizontal,
  Trophy,
  UserPlus,
} from 'lucide-react';
import { formatDurationLabel, formatModeLabel } from '../core/registry';
import { resolveEffectiveBundleAssets } from '../core/cardThemes';
import { participantToIdentity } from '../core/roomClient';
import { useVoiceSession } from '../voice/VoiceSessionProvider';
import {
  ALLOWED_VOX_ROUNDS,
  TOPIC_CATEGORY_OPTIONS,
  formatScheduleSummary,
  normalizeVoxMatchConfig,
} from '../cartridges/vox-duel/matchConfig';
import { loadTopics150Lazy } from '../cartridges/vox-duel/topicDeck';
import { TokenCoinEmblem } from './GameIcons';
import { PlayerAvatar, type PlayerAvatarProps } from './PlayerAvatar';
import type {
  GameManifest,
  GamePlayerIdentity,
  GameRoomRecord,
  VoxLadderMode,
  VoxPaceMode,
  VoxRoleMode,
  VoxTopicCategory,
  VoxTotalRounds,
} from '../core/types';

function LiveVoiceAvatar(props: Omit<PlayerAvatarProps, 'ringRef' | 'haloRef'>) {
  const ringRef = useRef<HTMLSpanElement | null>(null);
  const haloRef = useRef<HTMLSpanElement | null>(null);
  const { getPeerLevel, subscribeVoiceFrames } = useVoiceSession();

  useEffect(() => {
    const hasSkin = Boolean(props.decorationUrl);
    return subscribeVoiceFrames(() => {
      const level = getPeerLevel(props.userId);
      const active = level >= 0.04;
      if (ringRef.current) {
        ringRef.current.style.opacity = active ? Math.min(1, hasSkin ? 0.55 + level * 0.45 : 0.65 + level * 0.35).toFixed(2) : '0';
        ringRef.current.style.transform = active ? (hasSkin ? 'scale(1.04)' : 'scale(1.08)') : 'scale(1)';
      }
      if (haloRef.current) {
        haloRef.current.style.opacity = active ? (hasSkin ? 0.12 + level * 0.18 : 0.14 + level * 0.2).toFixed(2) : '0';
        haloRef.current.style.transform = active ? (hasSkin ? 'scale(1.05)' : 'scale(1.16)') : 'scale(1)';
      }
    });
  }, [props.userId, props.decorationUrl, getPeerLevel, subscribeVoiceFrames]);

  return <PlayerAvatar {...props} ringRef={ringRef} haloRef={haloRef} />;
}

interface RoomLobbyViewProps {
  room: GameRoomRecord;
  manifest?: GameManifest;
  currentUser: GamePlayerIdentity;
  hasPlayableCartridge: boolean;
  shareHint: string | null;
  busyLobbyAction?: boolean;
  configNotice?: string | null;
  changedConfigFields?: Array<'totalRounds' | 'roleMode' | 'paceMode' | 'ladderMode' | 'topicCategory' | 'customIdea'>;
  guestNeedsReconfirm?: boolean;
  opponentFriendState?: 'friends' | 'sent' | 'incoming' | 'none';
  onInspectPlayer?: (userId: string) => void;
  onAddFriend?: (userId: string) => void;
  onAcceptIncomingFriend?: (userId: string) => void;
  onUpdateConfig?: (patch: {
    totalRounds?: VoxTotalRounds;
    roleMode?: VoxRoleMode;
    paceMode?: VoxPaceMode;
    ladderMode?: VoxLadderMode;
    topicCategory?: VoxTopicCategory;
    customIdea?: string;
  }) => void;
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
  configNotice = null,
  changedConfigFields = [],
  guestNeedsReconfirm = false,
  opponentFriendState = 'friends',
  onInspectPlayer,
  onAddFriend,
  onAcceptIncomingFriend,
  onUpdateConfig,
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
  const oppP = room.participants.find((p) => hostP && p.userId !== hostP.userId) || null;

  const hostCard = hostP ? participantToIdentity(hostP) : null;
  const oppCard = oppP ? participantToIdentity(oppP) : null;
  const hostAssets = hostP
    ? resolveEffectiveBundleAssets(hostP.profileCardTheme, hostP.cardSlots)
    : null;
  const oppAssets = oppP
    ? resolveEffectiveBundleAssets(oppP.profileCardTheme, oppP.cardSlots)
    : null;
  const anyAvatarDeco = Boolean(hostAssets?.avatarDeco || oppAssets?.avatarDeco);

  const isHost = currentUser.telegramId === room.hostUserId;
  const myParticipant = room.participants.find((p) => p.userId === currentUser.telegramId);
  const isVoxDuel = room.gameId === 'vox-duel';

  useEffect(() => {
    if (isVoxDuel) {
      loadTopics150Lazy().catch(() => {});
    }
  }, [isVoxDuel]);
  const matchConfig = normalizeVoxMatchConfig(room.config);
  const currentConfigVersion = Math.max(1, Number(matchConfig.configVersion || 1));
  const isGuestReady =
    oppP?.status === 'submitted' ||
    (oppP?.status === 'ready' &&
      (!isVoxDuel ||
        !oppP.readyConfigVersion ||
        Number(oppP.readyConfigVersion) === currentConfigVersion));
  const amIReady = myParticipant?.status === 'ready';

  const mRoundsPreview =
    matchConfig.totalRounds <= 1
      ? 0.8
      : Math.min(1.6, 1 + 0.15 * (matchConfig.totalRounds - 2));
  const mPacePreview = matchConfig.paceMode === 'blitz' ? 1.15 : 1.0;
  const estWinTokens = Math.round(45 * mRoundsPreview * mPacePreview);
  const scheduleSummary = formatScheduleSummary(matchConfig);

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

  const oppPresenceStatus = oppP?.presenceStatus || (oppCard?.isOnline ? 'online' : 'offline');
  const oppPresenceNotice =
    oppPresenceStatus === 'away'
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

  const isRowChanged = (
    field: 'totalRounds' | 'roleMode' | 'paceMode' | 'ladderMode' | 'topicCategory' | 'customIdea'
  ) => changedConfigFields.includes(field);

  const roundsWord = matchConfig.totalRounds === 1 ? 'Round' : 'Rounds';
  const rowHighlightClass = (
    field: 'totalRounds' | 'roleMode' | 'paceMode' | 'ladderMode' | 'topicCategory' | 'customIdea'
  ) =>
    isRowChanged(field)
      ? 'bg-[#F0F9FF] ring-2 ring-[#38BDF8]/70 shadow-[0_0_16px_rgba(56,189,248,0.28)]'
      : '';

  return (
    <div className="flex-1 flex flex-col justify-between gap-2 pb-20">
      <div className="space-y-2.5">
        {/* Non-VoxDuel Match Banner (hidden inside VoxDuel for tight 390x844 viewport budget) */}
        {!isVoxDuel && (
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
              {manifest?.purpose || 'Invite a friend from Telegram to play together in real time.'}
            </p>
          </section>
        )}

        {/* Compact 2-Seat VS Face-Off Card (Luminous Slate hairline sheet) */}
        <section className={`rounded-3xl bg-white border border-[#E2E8F0] ${isVoxDuel ? 'px-4 py-3' : 'p-4'}`}>
          {isVoxDuel && (
            <div className="flex items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-[#F1F5F9]">
              <p className="text-[12.5px] font-semibold text-[#0F172A] truncate">{bannerTitle}</p>
              <span className="text-[11px] font-semibold text-[#B45309] inline-flex items-center gap-1 num-tabular shrink-0">
                <Trophy className="w-3.5 h-3.5 text-[#D97706]" strokeWidth={1.9} />+{estWinTokens} Coins
              </span>
            </div>
          )}

          <div
            className={`grid grid-cols-[1fr_auto_1fr] items-start gap-2 ${
              anyAvatarDeco ? 'pt-1.5 pb-0.5' : ''
            }`}
          >
            {/* Host Seat */}
            <div className="flex flex-col items-center text-center gap-1 min-w-0">
              {hostCard ? (
                <>
                  <LiveVoiceAvatar
                    userId={hostCard.userId}
                    displayName={hostCard.displayName}
                    avatarUrl={hostCard.avatarUrl}
                    decorationUrl={hostAssets?.avatarDeco}
                    isOnline={true}
                    presenceStatus={hostP?.presenceStatus || 'in_room'}
                    size={isVoxDuel ? 'md' : 'lg'}
                  />
                  <p
                    className={`text-xs font-black text-[#0F172A] truncate w-full ${
                      anyAvatarDeco ? 'mt-2' : 'mt-0.5'
                    }`}
                  >
                    {hostCard.displayName}
                    {hostCard.userId === currentUser.telegramId ? ' (You)' : ''}
                  </p>
                  {!isVoxDuel && (
                    <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[10px] font-black text-[#334155]">
                      <span>{hostCard.rankTier}</span>
                      <span className="text-[#CBD5E1]">·</span>
                      <span className="inline-flex items-center gap-0.5 num-tabular">
                        <TokenCoinEmblem className="w-3.5 h-3.5" />
                        {hostCard.tokens}
                      </span>
                    </div>
                  )}
                  <span className="inline-flex items-center h-5 px-2 rounded-full bg-[#F0F9FF] border border-[#BAE6FD] text-[9.5px] font-extrabold text-[#0369A1]">
                    Room Host
                  </span>
                </>
              ) : null}
            </div>

            {/* Center VS Badge aligned with avatar center */}
            <div
              className={`${
                isVoxDuel ? 'mt-2 w-8 h-8 text-[10px]' : 'mt-3.5 w-9 h-9 text-[10.5px]'
              } rounded-full bg-[#F1F5F9] border border-[#E2E8F0] flex items-center justify-center font-black text-[#475569] shrink-0`}
            >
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
                      decorationUrl={oppAssets?.avatarDeco}
                      isOnline={oppCard.isOnline}
                      presenceStatus={oppPresenceStatus}
                      size={isVoxDuel ? 'md' : 'lg'}
                    />
                    <p
                      className={`text-xs font-black text-[#0F172A] group-hover:text-[#0284C7] truncate w-full transition-colors ${
                        anyAvatarDeco ? 'mt-2' : 'mt-0.5'
                      }`}
                    >
                      {oppCard.displayName}
                      {oppCard.userId === currentUser.telegramId ? ' (You)' : ''}
                    </p>
                  </button>

                  {!isVoxDuel && (
                    <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[10px] font-black text-[#334155]">
                      <span>{oppCard.rankTier}</span>
                      <span className="text-[#CBD5E1]">·</span>
                      <span className="inline-flex items-center gap-0.5 num-tabular">
                        <TokenCoinEmblem className="w-3.5 h-3.5" />
                        {oppCard.tokens}
                      </span>
                    </div>
                  )}

                  {oppPresenceNotice && (
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[9px] font-extrabold ${
                        oppPresenceStatus === 'away'
                          ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                          : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                      }`}
                    >
                      {oppPresenceNotice}
                    </span>
                  )}

                  <span
                    className={`inline-flex items-center gap-1 h-5 px-2 rounded-full border text-[9.5px] font-extrabold ${
                      isGuestReady
                        ? 'bg-[#DCFCE7] border-[#86EFAC] text-[#15803D]'
                        : 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                    }`}
                  >
                    {isGuestReady && <Check className="w-2.5 h-2.5" strokeWidth={2.8} />}
                    <span>{isGuestReady ? 'Ready' : 'Not Ready'}</span>
                  </span>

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
                        className={`h-5 px-2 rounded-full text-[9.5px] font-extrabold border inline-flex items-center gap-1 transition-colors ${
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
                  <div
                    className={`${
                      isVoxDuel ? 'w-11 h-11' : 'w-14 h-14'
                    } rounded-full border-2 border-dashed border-[#7DD3FC] bg-[#F0F9FF] group-hover:bg-[#E0F2FE] flex items-center justify-center text-[#0284C7] transition-colors`}
                  >
                    <Plus className={isVoxDuel ? 'w-5 h-5' : 'w-6 h-6'} strokeWidth={2.4} />
                  </div>
                  <span className="text-xs font-black text-[#0284C7] mt-0.5">Invite Friend</span>
                  <span className="text-[9.5px] font-bold text-[#64748B]">Send VS card</span>
                </button>
              )}
            </div>
          </div>

          {shareHint && (
            <p className="text-[10.5px] font-extrabold text-[#0369A1] text-center mt-2 pt-1.5 border-t border-[#E2E8F0]">
              {shareHint}
            </p>
          )}
        </section>

        {/* Guest Soft Toast above Setup Card when host updates rules */}
        {isVoxDuel && configNotice && !isHost && (
          <div className="rounded-2xl bg-[#F0F9FF] border border-[#7DD3FC] px-3 py-1.5 text-[10.5px] font-extrabold text-[#0369A1] text-center shadow-[0_4px_14px_rgba(14,165,233,0.14)]">
            {configNotice}
          </div>
        )}

        {/* Match Setup Controls (Luminous Slate flat hairline card w/ clean divide-y rows) */}
        {isVoxDuel && (
          <section className="rounded-3xl bg-white border border-[#E2E8F0] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#0F172A]">
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#0284C7]" strokeWidth={1.9} />
                <span>Match Setup</span>
              </div>
              <span className="text-[11px] font-normal text-[#64748B] truncate">
                {isHost ? 'Host controls' : `Set by ${hostCard?.displayName || 'Host'}`}
              </span>
            </div>

            <div className="space-y-1.5">
              {/* Rounds Row */}
              <div
                className={`flex items-center justify-between gap-2 rounded-2xl px-1.5 py-1 transition-all duration-300 ${rowHighlightClass(
                  'totalRounds'
                )}`}
              >
                <span className="text-[11px] font-extrabold text-[#475569] shrink-0">Rounds</span>
                {isHost ? (
                  <div className="inline-flex items-center gap-1 p-0.5 rounded-full bg-[#F1F5F9] border border-[#E2E8F0]">
                    {ALLOWED_VOX_ROUNDS.map((r) => {
                      const active = matchConfig.totalRounds === r;
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => onUpdateConfig?.({ totalRounds: r })}
                          className={`min-w-[34px] h-7 px-2 rounded-full text-[11px] font-black num-tabular border transition-all ${
                            active
                              ? 'bg-[#E0F2FE] text-[#0369A1] border-[#7DD3FC] shadow-[0_2px_8px_rgba(14,165,233,0.16)]'
                              : 'border-transparent text-[#475569] hover:text-[#0F172A]'
                          }`}
                        >
                          {r}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <span className="h-7 px-3 rounded-full bg-[#F0F9FF] border border-[#BAE6FD] text-[11px] font-black text-[#0369A1] inline-flex items-center num-tabular">
                    {matchConfig.totalRounds} {roundsWord}
                  </span>
                )}
              </div>

              {/* Roles Row */}
              <div
                className={`flex items-center justify-between gap-2 rounded-2xl px-1.5 py-1 transition-all duration-300 ${rowHighlightClass(
                  'roleMode'
                )}`}
              >
                <span className="text-[11px] font-extrabold text-[#475569] shrink-0">Roles</span>
                {isHost ? (
                  <div className="inline-flex items-center gap-1 p-0.5 rounded-full bg-[#F1F5F9] border border-[#E2E8F0]">
                    {(
                      [
                        { id: 'one_by_one', label: '1-by-1 Swap' },
                        { id: 'random', label: 'Random' },
                      ] as const
                    ).map((opt) => {
                      const active = matchConfig.roleMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateConfig?.({ roleMode: opt.id })}
                          className={`h-7 px-2.5 rounded-full text-[10.5px] font-black inline-flex items-center gap-1 border transition-all ${
                            active
                              ? 'bg-[#E0F2FE] text-[#0369A1] border-[#7DD3FC] shadow-[0_2px_8px_rgba(14,165,233,0.16)]'
                              : 'border-transparent text-[#475569] hover:text-[#0F172A]'
                          }`}
                        >
                          {opt.id === 'one_by_one' ? (
                            <ArrowLeftRight className="w-3 h-3" strokeWidth={2.2} />
                          ) : (
                            <Shuffle className="w-3 h-3" strokeWidth={2.2} />
                          )}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <span className="h-7 px-3 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[11px] font-black text-[#0F172A] inline-flex items-center gap-1">
                    {matchConfig.roleMode === 'one_by_one' ? (
                      <ArrowLeftRight className="w-3 h-3 text-[#0284C7]" strokeWidth={2.2} />
                    ) : (
                      <Shuffle className="w-3 h-3 text-[#0284C7]" strokeWidth={2.2} />
                    )}
                    <span>
                      {matchConfig.roleMode === 'one_by_one' ? '1-by-1 Swap' : 'Random'}
                    </span>
                  </span>
                )}
              </div>

              {/* Pace Row */}
              <div
                className={`flex items-center justify-between gap-2 rounded-2xl px-1.5 py-1 transition-all duration-300 ${rowHighlightClass(
                  'paceMode'
                )}`}
              >
                <span className="text-[11px] font-extrabold text-[#475569] shrink-0">Pace</span>
                {isHost ? (
                  <div className="inline-flex items-center gap-1 p-0.5 rounded-full bg-[#F1F5F9] border border-[#E2E8F0]">
                    {(
                      [
                        { id: 'classic', label: 'Classic 45s' },
                        { id: 'blitz', label: 'Blitz +15%' },
                      ] as const
                    ).map((opt) => {
                      const active = matchConfig.paceMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateConfig?.({ paceMode: opt.id })}
                          className={`h-7 px-2.5 rounded-full text-[10.5px] font-black inline-flex items-center gap-1 border transition-all ${
                            active
                              ? opt.id === 'blitz'
                                ? 'bg-[#DCFCE7] text-[#15803D] border-[#86EFAC] shadow-[0_2px_8px_rgba(16,185,129,0.16)]'
                                : 'bg-[#E0F2FE] text-[#0369A1] border-[#7DD3FC] shadow-[0_2px_8px_rgba(14,165,233,0.16)]'
                              : 'border-transparent text-[#475569] hover:text-[#0F172A]'
                          }`}
                        >
                          {opt.id === 'blitz' ? (
                            <Flame className="w-3 h-3" strokeWidth={2.2} />
                          ) : (
                            <Clock className="w-3 h-3" strokeWidth={2.2} />
                          )}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <span
                    className={`h-7 px-3 rounded-full border text-[11px] font-black inline-flex items-center gap-1 ${
                      matchConfig.paceMode === 'blitz'
                        ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                        : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#0F172A]'
                    }`}
                  >
                    {matchConfig.paceMode === 'blitz' ? (
                      <Flame className="w-3 h-3" strokeWidth={2.2} />
                    ) : (
                      <Clock className="w-3 h-3" strokeWidth={2.2} />
                    )}
                    <span>
                      {matchConfig.paceMode === 'blitz' ? 'Blitz +15%' : 'Classic 45s'}
                    </span>
                  </span>
                )}
              </div>
            </div>

            {/* Ladder Row (5-Tier Progressive Difficulty) */}
            <div
              className={`flex items-center justify-between gap-2 rounded-2xl px-1.5 py-1 transition-all duration-300 ${rowHighlightClass(
                'ladderMode'
              )}`}
            >
              <span className="text-[11px] font-extrabold text-[#475569] shrink-0">Ladder</span>
              {isHost ? (
                <div className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-[#F1F5F9] border border-[#E2E8F0]">
                  {(
                    [
                      { id: 'relaxed', label: 'Relaxed' },
                      { id: 'standard', label: 'Standard' },
                      { id: 'pro', label: 'Pro' },
                    ] as const
                  ).map((opt) => {
                    const active = (matchConfig.ladderMode || 'standard') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdateConfig?.({ ladderMode: opt.id })}
                        className={`h-7 px-2 rounded-full text-[10px] font-black border transition-all ${
                          active
                            ? 'bg-[#E0F2FE] text-[#0369A1] border-[#7DD3FC] shadow-[0_2px_8px_rgba(14,165,233,0.16)]'
                            : 'border-transparent text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <span className="h-7 px-3 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[10.5px] font-black text-[#0F172A] inline-flex items-center capitalize">
                  {matchConfig.ladderMode || 'standard'}
                </span>
              )}
            </div>

            {/* Topics Domain Row (150 Ideas across 6 domains + All) */}
            <div
              className={`rounded-2xl px-1.5 py-1 space-y-1 transition-all duration-300 ${rowHighlightClass(
                'topicCategory'
              )}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold text-[#475569] shrink-0">Topics</span>
                {!isHost && (
                  <span className="h-6 px-2.5 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[10.5px] font-bold text-[#0F172A] inline-flex items-center">
                    {TOPIC_CATEGORY_OPTIONS.find((c) => c.id === (matchConfig.topicCategory || 'all'))?.label || 'All'}
                  </span>
                )}
              </div>
              {isHost && (
                <div className="flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar">
                  {TOPIC_CATEGORY_OPTIONS.map((opt) => {
                    const active = (matchConfig.topicCategory || 'all') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdateConfig?.({ topicCategory: opt.id })}
                        className={`h-7 px-2.5 rounded-full text-[10.5px] font-semibold whitespace-nowrap shrink-0 border transition-colors ${
                          active
                            ? 'bg-[#EFF6FF] text-[#0369A1] border-[#7DD3FC]'
                            : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Optional Custom Idea (0 extra AI tokens) */}
            {isHost ? (
              <input
                type="text"
                maxLength={80}
                value={matchConfig.customIdea || ''}
                onChange={(e) => onUpdateConfig?.({ customIdea: e.target.value })}
                placeholder="Optional custom debate idea (3-12 words)..."
                className="w-full h-9 rounded-2xl border border-[#E2E8F0] focus:border-[#0284C7] focus:outline-none bg-[#F8FAFC] px-3 text-[12px] font-medium text-[#0F172A] placeholder:text-[#94A3B8]"
              />
            ) : matchConfig.customIdea ? (
              <p className="rounded-2xl bg-[#EFF6FF] px-3 py-1.5 text-[11px] font-medium text-[#0369A1] truncate">
                Idea: {matchConfig.customIdea}
              </p>
            ) : null}

            {/* 1-Line Live Schedule Summary */}
            <div className="pt-1.5 border-t border-[#F1F5F9] flex items-center justify-between gap-2 text-[10.5px] min-w-0">
              <span className="font-extrabold text-[#334155] num-tabular truncate min-w-0 flex-1">
                {scheduleSummary} · {matchConfig.ladderMode === 'pro' ? 'Pro T2-T5' : matchConfig.ladderMode === 'relaxed' ? 'Relaxed T1-T3' : 'Ladder T1-T5'}
              </span>
              <span className="font-bold text-[#64748B] shrink-0 whitespace-nowrap">{voiceModeLabel}</span>
            </div>
          </section>
        )}

        {/* Non-VoxDuel Compact Match Info Strip (hidden inside VoxDuel lobby) */}
        {!isVoxDuel && (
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
                Win Est.
              </p>
              <p className="text-[11.5px] font-black text-[#B45309] num-tabular whitespace-nowrap">
                +30 Coins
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
        )}

        {/* Host disconnected warning for Guest */}
        {!isHost && room.hostDisconnected && (
          <div className="rounded-2xl bg-[#FEF2F2] border border-[#FECACA] px-3 py-1.5 text-center text-[10.5px] font-extrabold text-[#B91C1C]">
            Host appears disconnected — you can close this room anytime using the X button above.
          </div>
        )}

        {/* Compact Voice Check Tip when mic is off */}
        {isMicOff && (
          <div className="rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] px-3 py-1.5 flex items-center gap-2">
            <div className="w-5 h-5 rounded-full bg-white border border-[#BAE6FD] flex items-center justify-center text-[#0284C7] shrink-0">
              <Mic className="w-3 h-3" strokeWidth={2.3} />
            </div>
            <p className="text-[10.5px] font-bold text-[#0369A1] leading-snug truncate">
              {hasLinkedAudio
                ? 'Audio linked — listening live. Tap Mic below to talk.'
                : 'Tap Mic below to talk live while waiting.'}
            </p>
          </div>
        )}
      </div>

      {/* Host-only Start vs Guest Ready / Not Ready CTA */}
      <div className="pt-1 pb-1 space-y-1.5">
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
                className="tactile-25d tactile-25d-interactive w-full h-12 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-[14px] font-black uppercase tracking-wide inline-flex items-center justify-center gap-2"
                style={{ ['--lip-color' as string]: '#0284C7' }}
              >
                <Plus className="w-4 h-4" strokeWidth={2.4} />
                <span>Invite Friend</span>
              </button>
              {onHostCloseRoom && (
                <button
                  type="button"
                  disabled={busyLobbyAction}
                  onClick={onHostCloseRoom}
                  className="w-full h-8 rounded-xl text-[11.5px] font-bold text-[#64748B] hover:text-[#DC2626] transition-colors"
                >
                  Close Room
                </button>
              )}
            </>
          ) : (
            <div className="space-y-1">
              <button
                type="button"
                disabled={!isGuestReady || busyLobbyAction}
                onClick={() => onStart(false)}
                className={`w-full h-12 rounded-2xl text-[14px] font-black uppercase tracking-wide inline-flex items-center justify-center gap-2 transition-colors ${
                  isGuestReady
                    ? 'tactile-25d tactile-25d-interactive bg-[#0EA5E9] border-[#0284C7] text-white'
                    : 'bg-[#E2E8F0] text-[#64748B] cursor-not-allowed'
                }`}
                style={isGuestReady ? { ['--lip-color' as string]: '#0284C7' } : undefined}
              >
                <Play className="w-4 h-4 fill-current" />
                <span>
                  {busyLobbyAction
                    ? 'Starting...'
                    : isGuestReady
                    ? isVoxDuel
                      ? `Start Match · ${matchConfig.totalRounds} ${roundsWord}`
                      : 'Start Match'
                    : `Waiting for ${oppCard.displayName} to Ready...`}
                </span>
              </button>
              {onHostCloseRoom && (
                <button
                  type="button"
                  disabled={busyLobbyAction}
                  onClick={onHostCloseRoom}
                  className="w-full h-7 rounded-xl text-[11px] font-bold text-[#64748B] hover:text-[#DC2626] transition-colors"
                >
                  Close Room
                </button>
              )}
            </div>
          )
        ) : (
          <div className="space-y-1">
            <button
              type="button"
              disabled={busyLobbyAction}
              onClick={() => onToggleReady(!amIReady)}
              className={`tactile-25d tactile-25d-interactive w-full h-12 rounded-2xl text-[14px] font-black uppercase tracking-wide inline-flex items-center justify-center gap-2 transition-colors ${
                amIReady
                  ? 'bg-[#22C55E] border-[#16A34A] text-white'
                  : 'bg-[#0EA5E9] border-[#0284C7] text-white'
              }`}
              style={{ ['--lip-color' as string]: amIReady ? '#16A34A' : '#0284C7' }}
            >
              <Check className="w-4 h-4" strokeWidth={2.8} />
              <span>
                {busyLobbyAction
                  ? 'Updating...'
                  : amIReady
                  ? 'Ready (Tap to Cancel)'
                  : guestNeedsReconfirm
                  ? 'Confirm Ready (Updated Rules)'
                  : 'I Am Ready'}
              </span>
            </button>
            <p className="text-[10.5px] font-bold text-[#64748B] text-center">
              {amIReady
                ? `Waiting for ${hostCard?.displayName || 'Host'} to start the match...`
                : guestNeedsReconfirm
                ? 'Review the updated rules above and tap Ready to confirm.'
                : 'Toggle Ready so the host can start the match.'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
