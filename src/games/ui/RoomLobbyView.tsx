// Room Waiting Lobby View (Revision 26 Step 1)
// - Level-aligned 2-seat VS Face-Off Card (fixes vertical avatar offset)
// - Tight 390x844 VoxDuel layout above the ~60px floating Liquid Glass dock (zero forced scroll)
// - Strict Host / Guest Lobby Authority:
//   * Host edits Match Setup (Rounds / Roles / Pace) & starts the match
//   * Guest sees live read-only badges w/ 1.2s sky-glow flash on updates & Confirm Ready (Updated Rules)
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Clock,
  Flame,
  History,
  Lock,
  Mic,
  Play,
  Plus,
  Shuffle,
  SlidersHorizontal,
  Trophy,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import { TicketIcon } from '../../components/icons/TicketIcon';
import type { RoomTier, TicketWalletSnapshot } from '../../services/ticketClient';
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
import {
  clearCustomIdeaHistory,
  countCustomIdeaWords,
  filterCustomIdeaHistory,
  readCustomIdeaHistory,
  removeCustomIdeaHistoryItem,
  type CustomIdeaHistoryItem,
} from '../cartridges/vox-duel/customIdeaHistory';
import { loadTopics300Lazy } from '../cartridges/vox-duel/topicDeck';
import { resolveVoxAuditBaseUrl } from '../cartridges/vox-duel/auditContract';
import { normalizeEchoMatchConfig } from '../cartridges/echo-arena/clipBank';
import { ECHO_ALLOWED_ROUNDS } from '../cartridges/echo-arena/types';
import type { EchoDifficulty, EchoDisplayMode, EchoTotalRounds } from '../cartridges/echo-arena/types';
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

type LobbyConfigField =
  | 'totalRounds'
  | 'roleMode'
  | 'paceMode'
  | 'ladderMode'
  | 'topicCategory'
  | 'customIdea'
  | 'difficulty'
  | 'displayMode'
  | 'accentFilter';

interface RoomLobbyViewProps {
  room: GameRoomRecord;
  manifest?: GameManifest;
  currentUser: GamePlayerIdentity;
  ticketWallet?: TicketWalletSnapshot;
  hasPlayableCartridge: boolean;
  shareHint: string | null;
  busyLobbyAction?: boolean;
  configNotice?: string | null;
  changedConfigFields?: LobbyConfigField[];
  guestNeedsReconfirm?: boolean;
  opponentFriendState?: 'friends' | 'sent' | 'incoming' | 'none';
  onRequireGoldWall?: (reason?: string) => void;
  onInspectPlayer?: (userId: string) => void;
  onKickPlayer?: (userId: string, displayName: string) => void;
  onAddFriend?: (userId: string) => void;
  onAcceptIncomingFriend?: (userId: string) => void;
  onUpdateConfig?: (
    patch: {
      roomTier?: RoomTier;
      totalRounds?: VoxTotalRounds | EchoTotalRounds;
      roleMode?: VoxRoleMode;
      paceMode?: VoxPaceMode;
      ladderMode?: VoxLadderMode;
      topicCategory?: VoxTopicCategory;
      customIdea?: string;
      difficulty?: EchoDifficulty;
      displayMode?: EchoDisplayMode;
      accentFilter?: 'mixed' | 'US' | 'UK';
    },
    opts?: { silent?: boolean; flush?: boolean }
  ) => void | Promise<boolean | void>;
  onInvite: () => void;
  onToggleReady: (nextReady: boolean) => void;
  onStart: (soloMode?: boolean) => void;
  onHostCloseRoom?: () => void;
}

export function RoomLobbyView({
  room,
  manifest,
  currentUser,
  ticketWallet,
  hasPlayableCartridge,
  shareHint,
  busyLobbyAction = false,
  configNotice = null,
  changedConfigFields = [],
  guestNeedsReconfirm = false,
  opponentFriendState = 'friends',
  onRequireGoldWall,
  onInspectPlayer,
  onKickPlayer,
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
  const isEchoArena = room.gameId === 'echo-arena';

  useEffect(() => {
    if (isVoxDuel) {
      loadTopics300Lazy().catch(() => { });
    }
    if (isEchoArena) {
      // Fire-and-forget warm-up ping to wake Cloudflare Worker before Round 1 audio audit
      const auditBase = resolveVoxAuditBaseUrl();
      if (auditBase) {
        fetch(`${auditBase}/health`, { method: 'GET', cache: 'no-store' }).catch(() => { });
      }
    }
  }, [isVoxDuel, isEchoArena]);
  const matchConfig = normalizeVoxMatchConfig(room.config);
  const echoConfig = normalizeEchoMatchConfig(room.config);
  const roomTier: RoomTier = String(room.config?.roomTier || '').toLowerCase() === 'gold' ? 'gold' : 'silver';
  const isGoldRoom = roomTier === 'gold';
  const isSoloOnlyRoom = Boolean(room.config?.soloOnly);
  const echoMaxSeats = isSoloOnlyRoom ? 1 : isGoldRoom ? 4 : 2;
  const hostCanUseGold = Boolean(ticketWallet?.isPro || (ticketWallet?.goldenTickets ?? 0) >= 1);
  const soloEchoRounds = ticketWallet?.isPro
    ? echoConfig.totalRounds
    : Math.min(3, echoConfig.totalRounds);
  const soloEchoRoundsWord = soloEchoRounds === 1 ? 'Round' : 'Rounds';
  const startMatchCostLabel = ticketWallet?.isPro
    ? 'PRO · UNLIMITED'
    : isGoldRoom
      ? '1 GOLDEN'
      : '1 SILVER';

  const tryGoldAction = (
    goldPatch: Parameters<NonNullable<RoomLobbyViewProps['onUpdateConfig']>>[0],
    reason: string
  ) => {
    if (isGoldRoom) {
      onUpdateConfig?.(goldPatch);
      return;
    }
    if (hostCanUseGold) {
      onUpdateConfig?.({ ...goldPatch, roomTier: 'gold' });
      return;
    }
    onRequireGoldWall?.(reason);
  };
  const currentConfigVersion = Math.max(1, Number(room.config?.configVersion || matchConfig.configVersion || 1));
  const echoGuests = room.participants.filter((p) => !hostP || p.userId !== hostP.userId).slice(0, 3);
  const isPlayerReady = (p: (typeof room.participants)[number] | null) =>
    Boolean(
      p &&
      (p.status === 'submitted' ||
        (p.status === 'ready' &&
          ((!isVoxDuel && !isEchoArena) ||
            !p.readyConfigVersion ||
            Number(p.readyConfigVersion) === currentConfigVersion)))
    );
  const isGuestReady = isEchoArena
    ? echoGuests.length > 0 && echoGuests.every((g) => isPlayerReady(g))
    : isPlayerReady(oppP);
  const echoNotReadyCount = echoGuests.filter((g) => !isPlayerReady(g)).length;
  const amIReady = myParticipant?.status === 'ready';

  const mRoundsPreview =
    matchConfig.totalRounds <= 1
      ? 0.8
      : Math.min(1.6, 1 + 0.15 * (matchConfig.totalRounds - 2));
  const mPacePreview = matchConfig.paceMode === 'blitz' ? 1.15 : 1.0;
  const estWinTokens = Math.round(45 * mRoundsPreview * mPacePreview);
  const scheduleSummary = formatScheduleSummary(matchConfig, { compact: true });
  const lobbyLadderTag =
    matchConfig.ladderMode === 'pro'
      ? 'Pro'
      : matchConfig.ladderMode === 'relaxed'
        ? 'Relaxed'
        : 'Standard';
  const normalizeIdeaForServer = (raw: string) =>
    String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 96);

  const serverCustomIdea = String(room.config?.customIdea ?? '');
  const [ideaDraft, setIdeaDraft] = useState<string>(() => serverCustomIdea);
  const ideaDraftRef = useRef<string>(serverCustomIdea);
  const isIdeaFocusedRef = useRef<boolean>(false);
  const ideaDirtyRef = useRef<boolean>(false);
  const lastSentIdeaNormRef = useRef<string>(normalizeIdeaForServer(serverCustomIdea));
  const ideaDebounceTimerRef = useRef<number | null>(null);
  const ideaInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setIdeaDraft(serverCustomIdea);
    ideaDraftRef.current = serverCustomIdea;
    ideaDirtyRef.current = false;
    lastSentIdeaNormRef.current = normalizeIdeaForServer(serverCustomIdea);
  }, [room.roomCode]);

  // Never let background polling or server echoes overwrite local draft while typing/dirty
  useEffect(() => {
    if (isIdeaFocusedRef.current || ideaDirtyRef.current) return;
    setIdeaDraft(serverCustomIdea);
    ideaDraftRef.current = serverCustomIdea;
    lastSentIdeaNormRef.current = normalizeIdeaForServer(serverCustomIdea);
  }, [serverCustomIdea]);

  useEffect(() => {
    return () => {
      if (ideaDebounceTimerRef.current !== null) {
        window.clearTimeout(ideaDebounceTimerRef.current);
      }
    };
  }, []);

  const commitIdeaDraft = async (rawText: string, flush = false) => {
    if (ideaDebounceTimerRef.current !== null) {
      window.clearTimeout(ideaDebounceTimerRef.current);
      ideaDebounceTimerRef.current = null;
    }
    const nextNorm = normalizeIdeaForServer(rawText);
    ideaDirtyRef.current = false;
    if (nextNorm === lastSentIdeaNormRef.current) {
      if (flush) {
        await onUpdateConfig?.({}, { silent: true, flush: true });
      }
      return;
    }
    lastSentIdeaNormRef.current = nextNorm;
    await onUpdateConfig?.({ customIdea: nextNorm }, { silent: true, flush });
  };

  const handleStartMatchClick = async (soloMode?: boolean) => {
    if (isVoxDuel && isHost && isGoldRoom) {
      await commitIdeaDraft(ideaDraftRef.current, true);
    }
    onStart(soloMode);
  };

  const customIdeaText = isHost && isVoxDuel && isGoldRoom ? ideaDraft : String(matchConfig.customIdea || '');
  const customIdeaWordCount = countCustomIdeaWords(customIdeaText);
  const isCustomIdeaActive = customIdeaWordCount >= 3;
  const [ideaDropdownOpen, setIdeaDropdownOpen] = useState(false);
  const [ideaHistory, setIdeaHistory] = useState<CustomIdeaHistoryItem[]>(() =>
    readCustomIdeaHistory()
  );
  useEffect(() => {
    if (ideaDropdownOpen) {
      setIdeaHistory(readCustomIdeaHistory());
    }
  }, [ideaDropdownOpen]);
  const filteredIdeaHistory = useMemo(
    () => filterCustomIdeaHistory(ideaHistory, ideaDraft, 5),
    [ideaHistory, ideaDraft]
  );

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

  const bannerTitle = isEchoArena
    ? echoGuests.length === 0
      ? 'Ready for Solo or Squad'
      : isGuestReady
        ? `All ${echoGuests.length + 1} Players Ready`
        : isHost
          ? `Waiting for ${echoNotReadyCount} Player${echoNotReadyCount === 1 ? '' : 's'}`
          : 'Tap Ready When Set'
    : !oppCard
      ? 'Waiting for Opponent'
      : room.hostDisconnected && !isHost
        ? 'Host Disconnected'
        : isGuestReady
          ? 'Both Players Ready'
          : isHost
            ? `Waiting for ${oppCard.displayName}`
            : 'Tap Ready When Set';

  const isRowChanged = (field: LobbyConfigField) => changedConfigFields.includes(field);

  const roundsWord = (isEchoArena ? echoConfig.totalRounds : matchConfig.totalRounds) === 1 ? 'Round' : 'Rounds';
  const rowHighlightClass = (field: LobbyConfigField) =>
    isRowChanged(field)
      ? isEchoArena
        ? 'bg-[#F0FDFA] ring-2 ring-[#2DD4BF]/70 shadow-[0_0_16px_rgba(13,148,136,0.22)]'
        : 'bg-[#F0F9FF] ring-2 ring-[#38BDF8]/70 shadow-[0_0_16px_rgba(56,189,248,0.28)]'
      : '';

  return (
    <div className="flex-1 flex flex-col justify-between gap-2 pb-20">
      <div className="space-y-2.5">
        {/* Non-VoxDuel / Non-EchoArena Match Banner */}
        {!isVoxDuel && !isEchoArena && (
          <section className="rounded-3xl bg-white border border-slate-200 px-4 py-2.5 text-center space-y-0.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {manifest ? formatModeLabel(manifest.networkMode) : 'Turn-Based'} · Room {room.roomCode}
            </p>
            <h2 className="text-[17px] font-bold text-[#0F172A] leading-tight">{bannerTitle}</h2>
            <p className="text-[11px] font-normal text-slate-500 leading-snug max-w-sm mx-auto line-clamp-2">
              {manifest?.purpose || 'Invite a friend from Telegram to play together in real time.'}
            </p>
          </section>
        )}

        {/* EchoArena 2×2 4-Seat Sync Lobby Card (Silver: 2P | Gold: 4P Squad) */}
        {isEchoArena && (
          <section className="rounded-3xl bg-white border border-[#E2E8F0] px-4 py-3 space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#F1F5F9]">
              <p className="text-[12.5px] font-semibold text-[#0F172A] truncate">{bannerTitle}</p>
              <div className="inline-flex items-center gap-1.5 shrink-0">
                {!isHost && (
                  <span className="px-2 py-0.5 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[10px] font-extrabold text-[#047857]">
                    Free Entry
                  </span>
                )}
                <span className="text-[11px] font-semibold text-[#0F766E] num-tabular">
                  {room.participants.length}/{echoMaxSeats} Seated
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {[0, 1, 2, 3].map((seatIdx) => {
                const seatP = seatIdx === 0 ? hostP : echoGuests[seatIdx - 1] || null;
                const seatLockedSilver = !seatP && !isGoldRoom && seatIdx >= 2;
                if (seatLockedSilver) {
                  return (
                    <button
                      key={`locked-${seatIdx}`}
                      type="button"
                      onClick={() => {
                        if (isHost) {
                          tryGoldAction(
                            { roomTier: 'gold' },
                            'Use a Golden Ticket to open 4-player Squad rooms. Your friends join free!'
                          );
                        }
                      }}
                      className="min-h-[82px] rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 hover:bg-slate-100/70 p-2.5 flex flex-col items-center justify-center gap-1 text-center transition-colors"
                    >
                      <div className="w-8 h-8 rounded-full bg-white border border-slate-200 flex items-center justify-center text-slate-400">
                        <Lock className="w-3.5 h-3.5" strokeWidth={1.75} />
                      </div>
                      <span className="text-[10.5px] font-semibold text-slate-400">
                        {isHost ? 'Golden · 4P Squad' : 'Golden Seat'}
                      </span>
                    </button>
                  );
                }
                if (!seatP) {
                  return (
                    <button
                      key={`empty-${seatIdx}`}
                      type="button"
                      onClick={onInvite}
                      className="min-h-[82px] rounded-2xl border border-dashed border-teal-200 bg-teal-50/40 hover:bg-teal-50/80 p-2.5 flex flex-col items-center justify-center gap-1 transition-colors"
                    >
                      <div className="w-8 h-8 rounded-full bg-white border border-teal-200 flex items-center justify-center text-[#0F8B7D]">
                        <Plus className="w-4 h-4" strokeWidth={1.75} />
                      </div>
                      <span className="text-[11px] font-semibold text-[#0F766E]">Invite Player</span>
                    </button>
                  );
                }
                const card = participantToIdentity(seatP);
                const assets = resolveEffectiveBundleAssets(seatP.profileCardTheme, seatP.cardSlots);
                const seatIsHost = seatIdx === 0;
                const seatReady = isPlayerReady(seatP);
                const seatPresence = seatP.presenceStatus || (card.isOnline ? 'online' : 'offline');
                const canKickSeat = Boolean(
                  isHost && !seatIsHost && seatP.userId !== currentUser.telegramId && onKickPlayer
                );
                return (
                  <div
                    key={seatP.userId}
                    className={`relative min-h-[82px] rounded-2xl border p-2.5 flex items-center gap-2 transition-colors ${seatIsHost
                        ? 'bg-[#F0FDFA] border-[#99F6E4]'
                        : seatReady
                          ? 'bg-[#F0FDF4] border-[#BBF7D0]'
                          : 'bg-[#F8FAFC] border-[#E2E8F0]'
                      }`}
                  >
                    <button
                      type="button"
                      onClick={() => onInspectPlayer?.(seatP.userId)}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                    >
                      <PlayerAvatar
                        userId={card.userId}
                        displayName={card.displayName}
                        avatarUrl={card.avatarUrl}
                        decorationUrl={assets?.avatarDeco}
                        isOnline={seatIsHost ? true : card.isOnline}
                        presenceStatus={seatPresence}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-[11.5px] font-black text-[#0F172A] truncate leading-tight">
                          {card.displayName}
                          {card.userId === currentUser.telegramId ? ' (You)' : ''}
                        </p>
                        <p
                          className={`text-[10px] font-bold leading-tight ${seatIsHost
                              ? 'text-[#0F766E]'
                              : seatReady
                                ? 'text-[#15803D]'
                                : 'text-[#B45309]'
                            }`}
                        >
                          {seatIsHost
                            ? 'Host'
                            : seatReady
                              ? 'Ready'
                              : seatPresence === 'away'
                                ? 'Away'
                                : 'Not Ready'}
                        </p>
                      </div>
                    </button>
                    {canKickSeat && (
                      <button
                        type="button"
                        disabled={busyLobbyAction}
                        onClick={() => onKickPlayer?.(seatP.userId, card.displayName)}
                        className="w-7 h-7 rounded-full bg-white border border-[#E2E8F0] text-[#64748B] hover:text-[#DC2626] hover:border-[#FECACA] flex items-center justify-center shrink-0 active:scale-95 transition-colors"
                        aria-label={`Remove ${card.displayName}`}
                        title={`Remove ${card.displayName}`}
                      >
                        <UserX className="w-3.5 h-3.5" strokeWidth={1.75} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {shareHint && (
              <p className="text-[10.5px] font-extrabold text-[#0F766E] text-center pt-1.5 border-t border-[#F1F5F9]">
                {shareHint}
              </p>
            )}
          </section>
        )}

        {/* Compact 2-Seat VS Face-Off Card (non-EchoArena) */}
        {!isEchoArena && (
          <section className={`rounded-3xl bg-white border border-[#E2E8F0] ${isVoxDuel ? 'px-4 py-3' : 'p-4'}`}>
            {isVoxDuel && (
              <div className="flex items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-slate-100">
                <p className="text-[12.5px] font-semibold text-[#0F172A] truncate">{bannerTitle}</p>
                <span className="text-[11px] font-semibold text-[#A16207] inline-flex items-center gap-1 num-tabular shrink-0">
                  <Trophy className="w-3.5 h-3.5 text-[#A16207]" strokeWidth={1.75} />+{estWinTokens} Coins
                </span>
              </div>
            )}

            <div
              className={`grid grid-cols-[1fr_auto_1fr] items-start gap-2 ${anyAvatarDeco ? 'pt-1.5 pb-0.5' : ''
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
                      className={`text-xs font-black text-[#0F172A] truncate w-full ${anyAvatarDeco ? 'mt-2' : 'mt-0.5'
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
                    <span className="inline-flex items-center h-5 px-2 rounded-full bg-slate-100 border border-slate-200 text-[9.5px] font-semibold text-slate-600">
                      Room Host
                    </span>
                  </>
                ) : null}
              </div>

              {/* Center VS Badge aligned with avatar center */}
              <div
                className={`${isVoxDuel ? 'mt-2 w-8 h-8 text-[10px]' : 'mt-3.5 w-9 h-9 text-[10.5px]'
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
                        className={`text-xs font-black text-[#0F172A] group-hover:text-[#0284C7] truncate w-full transition-colors ${anyAvatarDeco ? 'mt-2' : 'mt-0.5'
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
                        className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[9px] font-extrabold ${oppPresenceStatus === 'away'
                            ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                            : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                          }`}
                      >
                        {oppPresenceNotice}
                      </span>
                    )}

                    <span
                      className={`inline-flex items-center gap-1 h-5 px-2 rounded-full border text-[9.5px] font-extrabold ${isGuestReady
                          ? 'bg-[#DCFCE7] border-[#86EFAC] text-[#15803D]'
                          : 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                        }`}
                    >
                      {isGuestReady && <Check className="w-2.5 h-2.5" strokeWidth={2.8} />}
                      <span>{isGuestReady ? 'Ready' : 'Not Ready'}</span>
                    </span>

                    {isHost && oppCard.userId !== currentUser.telegramId && onKickPlayer && (
                      <button
                        type="button"
                        disabled={busyLobbyAction}
                        onClick={() => onKickPlayer(oppCard.userId, oppCard.displayName)}
                        className="h-5 px-2 rounded-full bg-white border border-[#E2E8F0] text-[#64748B] hover:text-[#DC2626] hover:border-[#FECACA] text-[9.5px] font-bold inline-flex items-center gap-1 transition-colors"
                        aria-label={`Remove ${oppCard.displayName}`}
                      >
                        <UserX className="w-2.5 h-2.5" strokeWidth={1.75} />
                        <span>Remove</span>
                      </button>
                    )}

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
                          className={`h-5 px-2 rounded-full text-[9.5px] font-semibold border inline-flex items-center gap-1 transition-colors ${opponentFriendState === 'sent'
                              ? 'bg-teal-50/70 border-teal-200 text-[#0F766E]'
                              : opponentFriendState === 'incoming'
                                ? 'bg-[#0F8B7D] border-[#0F8B7D] text-white'
                                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                        >
                          {opponentFriendState === 'sent' ? (
                            <Check className="w-2.5 h-2.5" strokeWidth={1.75} />
                          ) : (
                            <UserPlus className="w-2.5 h-2.5" strokeWidth={1.75} />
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
                      className={`${isVoxDuel ? 'w-11 h-11' : 'w-14 h-14'
                        } rounded-full border border-dashed border-slate-300 bg-slate-50 group-hover:bg-teal-50/60 group-hover:border-teal-300 flex items-center justify-center text-slate-500 group-hover:text-[#0F8B7D] transition-colors`}
                    >
                      <Plus className={isVoxDuel ? 'w-5 h-5' : 'w-6 h-6'} strokeWidth={1.75} />
                    </div>
                    <span className="text-xs font-semibold text-slate-700 mt-0.5">Invite Friend</span>
                    <span className="text-[9.5px] font-medium text-slate-500">Send VS card</span>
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
        )}

        {/* Guest Soft Toast above Setup Card when host updates rules */}
        {(isVoxDuel || isEchoArena) && configNotice && !isHost && (
          <div
            className={`rounded-2xl px-3 py-1.5 text-[10.5px] font-extrabold text-center border ${isEchoArena
                ? 'bg-[#F0FDFA] border-[#5EEAD4] text-[#0F766E]'
                : 'bg-[#F0F9FF] border-[#7DD3FC] text-[#0369A1] shadow-[0_4px_14px_rgba(14,165,233,0.14)]'
              }`}
          >
            {configNotice}
          </div>
        )}

        {/* Silver vs Golden Room Ticket Pass Bar (Host switches tier · Guests ride Free) */}
        {(isVoxDuel || isEchoArena) && (
          <section className="rounded-2xl bg-white border border-slate-200 p-1.5">
            {isHost ? (
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdateConfig?.({ roomTier: 'silver' })}
                  className={`h-9 px-2.5 rounded-xl border text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all ${!isGoldRoom
                      ? 'bg-slate-100 border-slate-300/80 text-slate-900'
                      : 'bg-white border-transparent text-slate-500 hover:text-slate-700'
                    }`}
                >
                  <TicketIcon variant="silver" size={20} />
                  <span>Silver</span>
                  <span className="text-[10.5px] font-medium text-slate-500 num-tabular">
                    ({ticketWallet?.isPro ? '∞' : ticketWallet?.silverTotal ?? 5})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (isGoldRoom) return;
                    tryGoldAction(
                      { roomTier: 'gold' },
                      isEchoArena
                        ? 'Golden Ticket unlocks 4P Squad, up to 6 rounds, Pro x1.25, and US/UK accents.'
                        : 'Golden Ticket unlocks up to 6 rounds, Blitz mode, Pro Ladder, and Custom Ideas.'
                    );
                  }}
                  className={`h-9 px-2.5 rounded-xl border text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all ${isGoldRoom
                      ? 'bg-amber-50/40 border-amber-300/80 text-amber-800'
                      : 'bg-white border-transparent text-slate-500 hover:text-slate-700'
                    }`}
                >
                  <TicketIcon variant="gold" size={20} />
                  <span>Golden</span>
                  <span
                    className={`text-[10.5px] font-medium num-tabular ${isGoldRoom ? 'text-[#A16207]' : 'text-slate-400'
                      }`}
                  >
                    ({ticketWallet?.isPro ? 'PRO' : ticketWallet?.goldenTickets ?? 0})
                  </span>
                </button>
              </div>
            ) : (
              <div className="px-2 py-1 flex items-center justify-between gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                  {isGoldRoom ? (
                    <>
                      <TicketIcon variant="gold" size={20} />
                      <span className="text-amber-800">Golden Room</span>
                    </>
                  ) : (
                    <>
                      <TicketIcon variant="silver" size={20} />
                      <span>Silver Room</span>
                    </>
                  )}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-teal-50/70 border border-teal-200/80 text-[10px] font-semibold text-[#0F766E]">
                  Free Guest Entry
                </span>
              </div>
            )}
          </section>
        )}

        {/* EchoArena Match Setup Controls */}
        {isEchoArena && (
          <section className="rounded-3xl bg-white border border-slate-200 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#0F172A]">
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" strokeWidth={1.75} />
                <span>Match Setup</span>
              </div>
              <span className="text-[11px] font-normal text-slate-500 truncate">
                {isHost ? (isGoldRoom ? 'Golden · Full Access' : 'Silver · 2P · 3R Max') : `Set by ${hostCard?.displayName || 'Host'}`}
              </span>
            </div>

            <div className="space-y-2">
              {/* Rounds Row (1–3 Silver, 1–6 Golden) */}
              <div
                className={`flex items-center justify-between gap-2 rounded-2xl px-1.5 py-1 transition-all duration-300 ${rowHighlightClass(
                  'totalRounds'
                )}`}
              >
                <span className="text-[11px] font-semibold text-slate-600 shrink-0">Rounds</span>
                {isHost ? (
                  <div className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-slate-100 border border-slate-200">
                    {ECHO_ALLOWED_ROUNDS.map((r) => {
                      const active = echoConfig.totalRounds === r;
                      const goldLocked = !isGoldRoom && r > 3;
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => {
                            if (goldLocked) {
                              tryGoldAction(
                                { totalRounds: r },
                                '4 to 6 rounds require a Golden Ticket (Guests still join free!).'
                              );
                            } else {
                              onUpdateConfig?.({ totalRounds: r });
                            }
                          }}
                          className={`min-w-[30px] h-7 px-1.5 rounded-full text-[11px] font-semibold num-tabular border inline-flex items-center justify-center gap-0.5 transition-all ${active
                              ? 'bg-[#CCFBF1] text-[#0F766E] border-[#5EEAD4]'
                              : goldLocked
                                ? 'border-transparent text-slate-400 hover:text-slate-600'
                                : 'border-transparent text-slate-600 hover:text-slate-900'
                            }`}
                        >
                          <span>{r}</span>
                          {goldLocked && <Lock className="w-3 h-3 text-slate-400" strokeWidth={1.75} />}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <span className="h-7 px-3 rounded-full bg-teal-50/70 border border-teal-200 text-[11px] font-semibold text-[#0F766E] inline-flex items-center num-tabular">
                    {echoConfig.totalRounds} {roundsWord}
                  </span>
                )}
              </div>

              {/* Difficulty Row (Normal / Pro Golden-only) */}
              <div
                className={`flex items-center justify-between gap-2 rounded-2xl px-1.5 py-1 transition-all duration-300 ${rowHighlightClass(
                  'difficulty'
                )}`}
              >
                <span className="text-[11px] font-semibold text-slate-600 shrink-0">Difficulty</span>
                {isHost ? (
                  <div className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-slate-100 border border-slate-200">
                    {(
                      [
                        { id: 'normal', label: 'Normal' },
                        { id: 'pro', label: 'Pro · 1.25x' },
                      ] as const
                    ).map((opt) => {
                      const active = echoConfig.difficulty === opt.id;
                      const goldLocked = !isGoldRoom && opt.id === 'pro';
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            if (goldLocked) {
                              tryGoldAction(
                                { difficulty: 'pro' },
                                'Pro x1.25 mode unlocks with a Golden Ticket.'
                              );
                            } else {
                              onUpdateConfig?.({ difficulty: opt.id });
                            }
                          }}
                          className={`h-7 px-2.5 rounded-full text-[10.5px] font-semibold border inline-flex items-center gap-1 transition-all whitespace-nowrap ${active
                              ? 'bg-[#CCFBF1] text-[#0F766E] border-[#5EEAD4]'
                              : goldLocked
                                ? 'border-transparent text-slate-400 hover:text-slate-600'
                                : 'border-transparent text-slate-600 hover:text-slate-900'
                            }`}
                        >
                          {goldLocked && <Lock className="w-3 h-3 text-slate-400" strokeWidth={1.75} />}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <span className="h-7 px-3 rounded-full bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-800 inline-flex items-center">
                    {echoConfig.difficulty === 'pro' ? 'Pro · 1.25x' : 'Normal'}
                  </span>
                )}
              </div>

              {/* Accent Row (Mixed / US & UK Golden-only) */}
              <div
                className={`flex items-center justify-between gap-2 rounded-2xl px-1.5 py-1 transition-all duration-300 ${rowHighlightClass(
                  'accentFilter'
                )}`}
              >
                <span className="text-[11px] font-semibold text-slate-600 shrink-0">Accent</span>
                {isHost ? (
                  <div className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-slate-100 border border-slate-200">
                    {(
                      [
                        { id: 'mixed', label: 'Mixed' },
                        { id: 'US', label: 'US' },
                        { id: 'UK', label: 'UK' },
                      ] as const
                    ).map((opt) => {
                      const active = echoConfig.accentFilter === opt.id;
                      const goldLocked = !isGoldRoom && opt.id !== 'mixed';
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            if (goldLocked) {
                              tryGoldAction(
                                { accentFilter: opt.id },
                                'US & UK accent filters unlock with a Golden Ticket.'
                              );
                            } else {
                              onUpdateConfig?.({ accentFilter: opt.id });
                            }
                          }}
                          className={`h-7 px-2.5 rounded-full text-[10.5px] font-semibold border inline-flex items-center gap-1 transition-all ${active
                              ? 'bg-[#CCFBF1] text-[#0F766E] border-[#5EEAD4]'
                              : goldLocked
                                ? 'border-transparent text-slate-400 hover:text-slate-600'
                                : 'border-transparent text-slate-600 hover:text-slate-900'
                            }`}
                        >
                          {goldLocked && <Lock className="w-3 h-3 text-slate-400" strokeWidth={1.75} />}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <span className="h-7 px-3 rounded-full bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-800 inline-flex items-center">
                    {echoConfig.accentFilter === 'mixed' ? 'Mixed US & UK' : echoConfig.accentFilter}
                  </span>
                )}
              </div>
            </div>

            <div className="pt-1.5 border-t border-[#F1F5F9] flex items-center justify-between gap-2 text-[10.5px] min-w-0">
              <span className="font-semibold text-[#475569] truncate">
                {echoConfig.difficulty === 'pro'
                  ? 'One-Shot Audio · x1.25 Coins & XP'
                  : 'R1–2 x2 · R3–6 x1 + 1x Replay'}
              </span>
              <span className="font-bold text-[#0F766E] shrink-0">72 Clips</span>
            </div>
          </section>
        )}

        {/* Match Setup Controls (Luminous Slate flat hairline card w/ clean rows) */}
        {isVoxDuel && (
          <section className="rounded-3xl bg-white border border-slate-200 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#0F172A]">
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" strokeWidth={1.75} />
                <span>Match Setup</span>
              </div>
              <span className="text-[11px] font-normal text-slate-500 truncate">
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
                <span className="text-[11px] font-semibold text-slate-600 shrink-0">Rounds</span>
                {isHost ? (
                  <div className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-slate-100 border border-slate-200">
                    {ALLOWED_VOX_ROUNDS.map((r) => {
                      const active = matchConfig.totalRounds === r;
                      const goldLocked = !isGoldRoom && r > 3;
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => {
                            if (goldLocked) {
                              tryGoldAction(
                                { totalRounds: r },
                                '4 to 6 rounds in VoxDuel unlock with a Golden Ticket.'
                              );
                            } else {
                              onUpdateConfig?.({ totalRounds: r });
                            }
                          }}
                          className={`min-w-[30px] h-7 px-1.5 rounded-full text-[11px] font-semibold num-tabular border inline-flex items-center justify-center gap-0.5 transition-all ${active
                              ? 'bg-[#E0F2FE] text-slate-800 border-slate-300'
                              : goldLocked
                                ? 'border-transparent text-slate-400 hover:text-slate-600'
                                : 'border-transparent text-slate-600 hover:text-slate-900'
                            }`}
                        >
                          <span>{r}</span>
                          {goldLocked && <Lock className="w-3 h-3 text-slate-400" strokeWidth={1.75} />}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <span className="h-7 px-3 rounded-full bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-800 inline-flex items-center num-tabular">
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
                <span className="text-[11px] font-semibold text-slate-600 shrink-0">Roles</span>
                {isHost ? (
                  <div className="inline-flex items-center gap-1 p-0.5 rounded-full bg-slate-100 border border-slate-200">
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
                          className={`h-7 px-2.5 rounded-full text-[10.5px] font-semibold inline-flex items-center gap-1 border transition-all ${active
                              ? 'bg-[#E0F2FE] text-slate-800 border-slate-300'
                              : 'border-transparent text-slate-600 hover:text-slate-900'
                            }`}
                        >
                          {opt.id === 'one_by_one' ? (
                            <ArrowLeftRight className="w-3 h-3" strokeWidth={1.75} />
                          ) : (
                            <Shuffle className="w-3 h-3" strokeWidth={1.75} />
                          )}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <span className="h-7 px-3 rounded-full bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-800 inline-flex items-center gap-1">
                    {matchConfig.roleMode === 'one_by_one' ? (
                      <ArrowLeftRight className="w-3 h-3 text-slate-500" strokeWidth={1.75} />
                    ) : (
                      <Shuffle className="w-3 h-3 text-slate-500" strokeWidth={1.75} />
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
                <span className="text-[11px] font-semibold text-slate-600 shrink-0">Pace</span>
                {isHost ? (
                  <div className="inline-flex items-center gap-1 p-0.5 rounded-full bg-slate-100 border border-slate-200">
                    {(
                      [
                        { id: 'classic', label: 'Classic 45/20s' },
                        { id: 'blitz', label: 'Blitz 30s +15%' },
                      ] as const
                    ).map((opt) => {
                      const active = matchConfig.paceMode === opt.id;
                      const goldLocked = !isGoldRoom && opt.id === 'blitz';
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            if (goldLocked) {
                              tryGoldAction(
                                { paceMode: 'blitz' },
                                'Blitz +15% mode unlocks with a Golden Ticket.'
                              );
                            } else {
                              onUpdateConfig?.({ paceMode: opt.id });
                            }
                          }}
                          className={`h-7 px-2.5 rounded-full text-[10.5px] font-semibold inline-flex items-center gap-1 border transition-all ${active
                              ? opt.id === 'blitz'
                                ? 'bg-[#DCFCE7] text-[#15803D] border-[#86EFAC]'
                                : 'bg-[#E0F2FE] text-slate-800 border-slate-300'
                              : goldLocked
                                ? 'border-transparent text-slate-400 hover:text-slate-600'
                                : 'border-transparent text-slate-600 hover:text-slate-900'
                            }`}
                        >
                          {goldLocked ? (
                            <Lock className="w-3 h-3 text-slate-400" strokeWidth={1.75} />
                          ) : opt.id === 'blitz' ? (
                            <Flame className="w-3 h-3" strokeWidth={1.75} />
                          ) : (
                            <Clock className="w-3 h-3" strokeWidth={1.75} />
                          )}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <span
                    className={`h-7 px-3 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1 ${matchConfig.paceMode === 'blitz'
                        ? 'bg-[#DCFCE7] border-[#86EFAC] text-[#15803D]'
                        : 'bg-slate-50 border-slate-200 text-slate-800'
                      }`}
                  >
                    {matchConfig.paceMode === 'blitz' ? (
                      <Flame className="w-3 h-3" strokeWidth={1.75} />
                    ) : (
                      <Clock className="w-3 h-3" strokeWidth={1.75} />
                    )}
                    <span>
                      {matchConfig.paceMode === 'blitz' ? 'Blitz 30s +15%' : 'Classic 45/20s'}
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
              <span className="text-[11px] font-semibold text-slate-600 shrink-0">Ladder</span>
              {isHost ? (
                <div className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-slate-100 border border-slate-200">
                  {(
                    [
                      { id: 'relaxed', label: 'Relaxed' },
                      { id: 'standard', label: 'Standard' },
                      { id: 'pro', label: 'Pro' },
                    ] as const
                  ).map((opt) => {
                    const active = (matchConfig.ladderMode || 'standard') === opt.id;
                    const goldLocked = !isGoldRoom && opt.id === 'pro';
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          if (goldLocked) {
                            tryGoldAction(
                              { ladderMode: 'pro' },
                              'Pro Ladder difficulty unlocks with a Golden Ticket.'
                            );
                          } else {
                            onUpdateConfig?.({ ladderMode: opt.id });
                          }
                        }}
                        className={`h-7 px-2 rounded-full text-[10px] font-semibold border inline-flex items-center gap-0.5 transition-all ${active
                            ? 'bg-[#E0F2FE] text-slate-800 border-slate-300'
                            : goldLocked
                              ? 'border-transparent text-slate-400 hover:text-slate-600'
                              : 'border-transparent text-slate-600 hover:text-slate-900'
                          }`}
                      >
                        {goldLocked && <Lock className="w-3 h-3 text-slate-400" strokeWidth={1.75} />}
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <span className="h-7 px-3 rounded-full bg-slate-50 border border-slate-200 text-[10.5px] font-semibold text-slate-800 inline-flex items-center capitalize">
                  {matchConfig.ladderMode || 'standard'}
                </span>
              )}
            </div>

            {/* Topics Domain Row (300 Academic Topics across 10 domains + All — dimmed when Custom Idea active) */}
            <div
              className={`rounded-2xl px-1.5 py-0.5 space-y-1 transition-all duration-300 ${rowHighlightClass(
                'topicCategory'
              )}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 shrink-0">
                  <span className="text-[11px] font-semibold text-slate-600">Topics</span>
                  {isCustomIdeaActive && (
                    <span className="h-[18px] px-2 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-[9.5px] font-extrabold text-[#0284C7] inline-flex items-center">
                      Custom active
                    </span>
                  )}
                </div>
                {isHost ? (
                  <span className="text-[10px] font-medium text-slate-400 num-tabular">
                    {isCustomIdeaActive ? 'Hint only' : '10 domains'}
                  </span>
                ) : (
                  <span className="h-6 px-2.5 rounded-full bg-slate-50 border border-slate-200 text-[10.5px] font-semibold text-slate-800 inline-flex items-center">
                    {isCustomIdeaActive
                      ? 'Custom'
                      : TOPIC_CATEGORY_OPTIONS.find((c) => c.id === (matchConfig.topicCategory || 'all'))?.label || 'All'}
                  </span>
                )}
              </div>
              {isHost && (
                <div className={`flex flex-wrap items-center gap-1 transition-opacity ${isCustomIdeaActive ? 'opacity-50' : 'opacity-100'}`}>
                  {TOPIC_CATEGORY_OPTIONS.map((opt) => {
                    const active = (matchConfig.topicCategory || 'all') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdateConfig?.({ topicCategory: opt.id })}
                        className={`h-[26px] px-2.5 rounded-full text-[10.5px] font-semibold whitespace-nowrap shrink-0 border transition-colors ${active
                            ? 'bg-teal-50/70 text-[#0F766E] border-teal-200'
                            : 'bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900'
                          }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Optional Custom Idea (Golden Ticket feature w/ upward Recent Ideas Dropdown — zero blur, 0 SQL) */}
            {isHost ? (
              isGoldRoom ? (
                <div className="space-y-1">
                  <div className="relative">
                    {ideaDropdownOpen && filteredIdeaHistory.length > 0 && (
                      <div
                        role="listbox"
                        aria-label="Recent custom debate ideas"
                        className="absolute bottom-full left-0 right-0 mb-1.5 z-30 rounded-2xl bg-white border border-[#E2E8F0] shadow-[0_12px_32px_rgba(15,23,42,0.12)] overflow-hidden"
                      >
                        <div className="flex items-center justify-between px-3 py-1.5 bg-[#F8FAFC] border-b border-[#F1F5F9]">
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                            <History className="w-3 h-3" strokeWidth={2} />
                            <span>Recent ideas</span>
                          </span>
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setIdeaHistory(clearCustomIdeaHistory());
                              setIdeaDropdownOpen(false);
                            }}
                            className="text-[10px] font-semibold text-[#64748B] hover:text-[#DC2626]"
                          >
                            Clear
                          </button>
                        </div>
                        <div className="max-h-[192px] overflow-y-auto divide-y divide-[#F1F5F9]">
                          {filteredIdeaHistory.map((item) => (
                            <div
                              key={item.norm}
                              className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-[#F8FAFC] transition-colors"
                            >
                              <button
                                type="button"
                                onPointerDown={(e) => {
                                  e.preventDefault();
                                  setIdeaDraft(item.text);
                                  ideaDraftRef.current = item.text;
                                  ideaDirtyRef.current = false;
                                  setIdeaDropdownOpen(false);
                                  commitIdeaDraft(item.text, true);
                                  ideaInputRef.current?.blur();
                                }}
                                onMouseDown={(e) => e.preventDefault()}
                                className="flex-1 min-w-0 text-left flex items-center justify-between gap-2"
                              >
                                <span className="text-[11.5px] font-medium text-[#0F172A] truncate">
                                  {item.text}
                                </span>
                                <span className="text-[9.5px] font-semibold text-[#94A3B8] uppercase shrink-0">
                                  {item.lastLadder}
                                </span>
                              </button>
                              <button
                                type="button"
                                aria-label={`Remove ${item.text}`}
                                onPointerDown={(e) => {
                                  e.preventDefault();
                                  setIdeaHistory(removeCustomIdeaHistoryItem(item.norm));
                                }}
                                onMouseDown={(e) => e.preventDefault()}
                                className="w-5 h-5 rounded-full text-[#94A3B8] hover:text-[#DC2626] hover:bg-[#FEF2F2] flex items-center justify-center shrink-0"
                              >
                                <X className="w-3 h-3" strokeWidth={2.2} />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    <input
                      ref={ideaInputRef}
                      type="text"
                      maxLength={96}
                      enterKeyHint="done"
                      value={ideaDraft}
                      onFocus={() => {
                        isIdeaFocusedRef.current = true;
                        setIdeaDropdownOpen(true);
                      }}
                      onBlur={() => {
                        isIdeaFocusedRef.current = false;
                        setIdeaDropdownOpen(false);
                        commitIdeaDraft(ideaDraftRef.current);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitIdeaDraft(ideaDraftRef.current, true);
                          e.currentTarget.blur();
                        }
                      }}
                      onChange={(e) => {
                        const next = e.target.value;
                        setIdeaDraft(next);
                        ideaDraftRef.current = next;
                        ideaDirtyRef.current = true;
                        if (!ideaDropdownOpen) setIdeaDropdownOpen(true);
                        if (ideaDebounceTimerRef.current !== null) {
                          window.clearTimeout(ideaDebounceTimerRef.current);
                        }
                        ideaDebounceTimerRef.current = window.setTimeout(() => {
                          ideaDebounceTimerRef.current = null;
                          commitIdeaDraft(ideaDraftRef.current);
                        }, 1300);
                      }}
                      placeholder="Optional custom debate idea (3-12 words)..."
                      className={`w-full h-10 rounded-2xl border border-slate-200 focus:border-[#0F8B7D] focus:outline-none bg-slate-50 pl-3 ${
                        ideaDraft ? 'pr-9' : 'pr-3'
                      } text-[16px] font-medium text-[#0F172A] placeholder:text-[13px] placeholder:text-slate-400`}
                    />
                    {ideaDraft && (
                      <button
                        type="button"
                        aria-label="Clear custom debate idea"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          setIdeaDraft('');
                          ideaDraftRef.current = '';
                          ideaDirtyRef.current = false;
                          commitIdeaDraft('', true);
                        }}
                        onMouseDown={(e) => e.preventDefault()}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-slate-200/80 hover:bg-slate-300 text-slate-600 flex items-center justify-center"
                      >
                        <X className="w-3 h-3" strokeWidth={2.4} />
                      </button>
                    )}
                  </div>
                  {(isCustomIdeaActive || customIdeaWordCount > 0) && (
                    <div className="flex items-center justify-between gap-2 px-1 text-[10.5px] font-semibold num-tabular">
                      <span className={isCustomIdeaActive ? 'text-[#0284C7]' : 'text-slate-400'}>
                        {isCustomIdeaActive
                          ? `${matchConfig.totalRounds} unique ${matchConfig.totalRounds === 1 ? 'angle' : 'angles'} · ${lobbyLadderTag}`
                          : 'Add at least 3 words to activate custom debate'}
                      </span>
                      <span
                        className={
                          customIdeaWordCount > 12 ? 'text-[#DC2626] shrink-0' : 'text-slate-400 shrink-0'
                        }
                      >
                        {customIdeaWordCount}/12 words
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    tryGoldAction(
                      { roomTier: 'gold' },
                      'Custom debate ideas unlock with a Golden Ticket.'
                    )
                  }
                  className="w-full h-9 rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 hover:bg-slate-100/70 px-3 text-[11.5px] font-medium text-slate-400 flex items-center justify-between transition-colors"
                >
                  <span>Custom debate idea...</span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-400">
                    <Lock className="w-3 h-3" strokeWidth={1.75} />
                    Golden
                  </span>
                </button>
              )
            ) : customIdeaText ? (
              <div className="rounded-2xl bg-[#EFF6FF] border border-[#BFDBFE] px-3 py-1.5 space-y-0.5">
                <p className="text-[11px] font-bold text-[#0F172A] truncate">
                  Idea: {customIdeaText}
                </p>
                {isCustomIdeaActive && (
                  <p className="text-[10px] font-semibold text-[#0284C7] num-tabular">
                    {matchConfig.totalRounds} unique {matchConfig.totalRounds === 1 ? 'angle' : 'angles'} · {lobbyLadderTag}
                  </p>
                )}
              </div>
            ) : null}

            {/* 1-Line Live Schedule Summary (never truncates at 375px) */}
            <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between gap-2 text-[10.5px] min-w-0">
              <span className="font-semibold text-slate-700 num-tabular whitespace-nowrap shrink-0">
                {scheduleSummary} · {isCustomIdeaActive ? 'Custom' : lobbyLadderTag}
              </span>
              <span className="font-medium text-slate-500 shrink-0 whitespace-nowrap">{voiceModeLabel}</span>
            </div>
          </section>
        )}

        {/* Non-VoxDuel / Non-EchoArena Compact Match Info Strip */}
        {!isVoxDuel && !isEchoArena && (
          <section className="grid grid-cols-3 gap-2">
            <div className="rounded-2xl bg-white border border-slate-200 px-2 py-2 text-center space-y-0.5 min-w-0">
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500 inline-flex items-center justify-center gap-0.5 whitespace-nowrap">
                <Clock className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                Round
              </p>
              <p className="text-[11.5px] font-bold text-[#0F172A] num-tabular whitespace-nowrap">
                4 Qs · {manifest ? formatDurationLabel(manifest.estimatedSec) : '30s'}
              </p>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 px-2 py-2 text-center space-y-0.5 min-w-0">
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500 inline-flex items-center justify-center gap-0.5 whitespace-nowrap">
                <Trophy className="w-3 h-3 text-[#A16207] shrink-0" strokeWidth={1.75} />
                Win Est.
              </p>
              <p className="text-[11.5px] font-bold text-[#A16207] num-tabular whitespace-nowrap">
                +30 Coins
              </p>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 px-2 py-2 text-center space-y-0.5 min-w-0">
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500 inline-flex items-center justify-center gap-0.5 whitespace-nowrap">
                <Mic className="w-3 h-3 text-slate-500 shrink-0" strokeWidth={1.75} />
                Voice
              </p>
              <p className="text-[11.5px] font-bold text-[#0F172A] truncate whitespace-nowrap">
                {voiceModeLabel}
              </p>
            </div>
          </section>
        )}

        {/* Host disconnected warning for Guest */}
        {!isHost && room.hostDisconnected && (
          <div className="rounded-2xl bg-[#FEF2F2] border border-[#FECACA] px-3 py-1.5 text-center text-[10.5px] font-semibold text-[#B91C1C]">
            Host appears disconnected — you can close this room anytime using the X button above.
          </div>
        )}

        {/* Compact Voice Check Tip when mic is off (hidden in EchoArena — zero live call) */}
        {isMicOff && !isEchoArena && (
          <div className="rounded-2xl bg-slate-50 border border-slate-200 px-3 py-1.5 flex items-center gap-2">
            <div className="w-5 h-5 rounded-full bg-white border border-slate-200 flex items-center justify-center text-slate-500 shrink-0">
              <Mic className="w-3 h-3" strokeWidth={1.75} />
            </div>
            <p className="text-[10.5px] font-medium text-slate-600 leading-snug truncate">
              {hasLinkedAudio
                ? 'Audio linked — listening live. Tap Mic below to talk.'
                : 'Tap Mic below to talk live while waiting.'}
            </p>
          </div>
        )}
      </div>

      {/* Host-only Start vs Guest Ready / Not Ready CTA — Flat Minimal Style (Zero 3D) */}
      <div className="pt-1 pb-1 space-y-1.5">
        {!hasPlayableCartridge ? (
          <div className="rounded-2xl bg-white border border-slate-200 p-4 text-center text-xs font-medium text-slate-500">
            This game is coming soon.
          </div>
        ) : isEchoArena && isHost ? (
          echoGuests.length === 0 ? (
            <div className="space-y-1.5">
              <button
                type="button"
                disabled={busyLobbyAction}
                onClick={() => onStart(true)}
                className="w-full h-12 rounded-2xl bg-[#0F8B7D] hover:bg-[#0D7A6D] border border-[#0F8B7D] text-white text-[13.5px] font-bold uppercase tracking-wide inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-50"
              >
                <Play className="w-4 h-4" strokeWidth={1.75} />
                <span>
                  {busyLobbyAction
                    ? 'Starting...'
                    : `Play Solo · ${soloEchoRounds} ${soloEchoRoundsWord} (Free)`}
                </span>
              </button>
              <div className="grid grid-cols-2 gap-2">
                {!isSoloOnlyRoom ? (
                  <button
                    type="button"
                    onClick={onInvite}
                    className="h-10 rounded-2xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
                  >
                    <Plus className="w-4 h-4 text-slate-500" strokeWidth={1.75} />
                    <span>{isGoldRoom ? 'Invite (2–4)' : 'Invite Friend'}</span>
                  </button>
                ) : (
                  <span className="h-10 rounded-2xl bg-teal-50/60 border border-teal-200/80 text-[#0F766E] text-[11px] font-semibold inline-flex items-center justify-center">
                    Free Solo · 0 Tickets
                  </span>
                )}
                {onHostCloseRoom ? (
                  <button
                    type="button"
                    disabled={busyLobbyAction}
                    onClick={onHostCloseRoom}
                    className="h-10 rounded-2xl text-[12px] font-semibold text-slate-500 hover:text-rose-600 transition-colors"
                  >
                    Close Room
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              <button
                type="button"
                disabled={!isGuestReady || busyLobbyAction}
                onClick={() => handleStartMatchClick(false)}
                className={`w-full h-12 rounded-2xl border text-[13.5px] font-bold uppercase tracking-wide inline-flex items-center justify-center gap-2 transition-transform ${isGuestReady
                    ? 'bg-[#0F8B7D] hover:bg-[#0D7A6D] border-[#0F8B7D] text-white active:scale-[0.98]'
                    : 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                  }`}
              >
                <Play className="w-4 h-4" strokeWidth={1.75} />
                <span>
                  {busyLobbyAction
                    ? 'Starting...'
                    : isGuestReady
                      ? `Start Match · ${startMatchCostLabel}`
                      : `Waiting for ${echoNotReadyCount} Player${echoNotReadyCount === 1 ? '' : 's'}...`}
                </span>
              </button>
              <div className="flex items-center justify-center gap-4">
                {room.participants.length < echoMaxSeats && (
                  <button
                    type="button"
                    onClick={onInvite}
                    className="h-7 px-2 text-[11px] font-semibold text-[#0F8B7D]"
                  >
                    + Invite More
                  </button>
                )}
                {onHostCloseRoom && (
                  <button
                    type="button"
                    disabled={busyLobbyAction}
                    onClick={onHostCloseRoom}
                    className="h-7 px-2 text-[11px] font-semibold text-slate-500 hover:text-rose-600 transition-colors"
                  >
                    Close Room
                  </button>
                )}
              </div>
            </div>
          )
        ) : isHost ? (
          !oppCard ? (
            <>
              {isSoloOnlyRoom ? (
                <button
                  type="button"
                  disabled={busyLobbyAction}
                  onClick={() => handleStartMatchClick(true)}
                  className="w-full h-12 rounded-2xl bg-[#0F8B7D] hover:bg-[#0D7A6D] border border-[#0F8B7D] text-white text-[13.5px] font-bold uppercase tracking-wide inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-50"
                >
                  <Play className="w-4 h-4" strokeWidth={1.75} />
                  <span>{busyLobbyAction ? 'Starting...' : 'Play Solo · Free'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onInvite}
                  className="w-full h-12 rounded-2xl bg-[#0F8B7D] hover:bg-[#0D7A6D] border border-[#0F8B7D] text-white text-[13.5px] font-bold uppercase tracking-wide inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
                >
                  <Plus className="w-4 h-4" strokeWidth={1.75} />
                  <span>Invite Friend</span>
                </button>
              )}
              {onHostCloseRoom && (
                <button
                  type="button"
                  disabled={busyLobbyAction}
                  onClick={onHostCloseRoom}
                  className="w-full h-8 rounded-xl text-[11.5px] font-semibold text-slate-500 hover:text-rose-600 transition-colors"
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
                onClick={() => handleStartMatchClick(false)}
                className={`w-full h-12 rounded-2xl border text-[13.5px] font-bold uppercase tracking-wide inline-flex items-center justify-center gap-2 transition-transform ${isGuestReady
                    ? 'bg-[#0F8B7D] hover:bg-[#0D7A6D] border-[#0F8B7D] text-white active:scale-[0.98]'
                    : 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                  }`}
              >
                <Play className="w-4 h-4" strokeWidth={1.75} />
                <span>
                  {busyLobbyAction
                    ? 'Starting...'
                    : isGuestReady
                      ? `Start Match · ${startMatchCostLabel}`
                      : `Waiting for ${oppCard.displayName} to Ready...`}
                </span>
              </button>
              {onHostCloseRoom && (
                <button
                  type="button"
                  disabled={busyLobbyAction}
                  onClick={onHostCloseRoom}
                  className="w-full h-7 rounded-xl text-[11px] font-semibold text-slate-500 hover:text-rose-600 transition-colors"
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
              className={`w-full h-12 rounded-2xl border text-[13.5px] font-bold uppercase tracking-wide inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform ${amIReady
                  ? 'bg-[#15803D] border-[#15803D] text-white'
                  : 'bg-[#0F8B7D] hover:bg-[#0D7A6D] border-[#0F8B7D] text-white'
                }`}
            >
              <Check className="w-4 h-4" strokeWidth={1.75} />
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
            <p className="text-[10.5px] font-medium text-slate-500 text-center">
              {amIReady
                ? `Waiting for ${hostCard?.displayName || 'Host'} to start the match...`
                : guestNeedsReconfirm
                  ? 'Review the updated rules above and tap Ready to confirm.'
                  : 'Toggle Ready so the host can start the match.'}
            </p>
          </div>
        )}
        {(isEchoArena || isVoxDuel) && (
          <p className="text-[10px] font-semibold text-slate-400 text-center tracking-wide pt-0.5">
            v45.0
          </p>
        )}
      </div>
    </div>
  );
}
