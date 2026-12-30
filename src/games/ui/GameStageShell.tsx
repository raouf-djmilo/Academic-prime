// Isolated Fullscreen Game Stage Shell (Revision 20C)
// - Solid frosted header (zero text bleed behind X button)
// - In-Room Invite Sheet: sends direct dual-channel Room Invites (InviteGlassModal popup + Bot DM)
//   to accepted friends OR shares a native Telegram Mini App deep link (t.me/premium_academic_bot?startapp=room_CODE)
// - Persistent VoiceGlassDock across Lobby -> Playing -> Summary
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookmarkPlus, Check, Copy, Plus, RotateCcw, Send, Share2, X } from 'lucide-react';
import type { UnitModule } from '../../types/ielts';
import { haptics } from '../../services/tgServerless';
import { useTelegramBackButton } from '../../lib/telegramNative';
import { LazyErrorBoundary, LazyLoadingFallback } from '../../components/LazyErrorBoundary';
import { resolveEffectiveBundleAssets } from '../core/cardThemes';
import { formatSkillBadgeLabel, getGameManifest } from '../core/registry';
import { unlockEchoAudioWithChime } from '../cartridges/echo-arena/audioPlayer';
import { recordCustomIdeaHistory } from '../cartridges/vox-duel/customIdeaHistory';
import { sendGameInvite } from '../core/inviteClient';
import {
  buildGameHostSdk,
  getGameRoom,
  kickGamePlayer,
  leaveGameRoom,
  prepareAndShareTelegramRoomInvite,
  respondToFriendRequest,
  sendFriendRequest,
  setRoomReady,
  startGameRoom,
  updateRoomConfig,
} from '../core/roomClient';
import { ArenaTrophyEmblem } from './GameIcons';
import { PlayerAvatar } from './PlayerAvatar';
import { PlayerProfileModal } from './PlayerProfileModal';
import { RoomLobbyView } from './RoomLobbyView';
import { VoiceGlassDock } from './VoiceGlassDock';
import type {
  FriendPresence,
  FriendRequestItem,
  GameMatchSummary,
  GamePlayerIdentity,
  GameProfile,
  GameRoomRecord,
  VoxPaceMode,
  VoxRoleMode,
  VoxTotalRounds,
} from '../core/types';
import type { RoomTier, TicketWalletSnapshot } from '../../services/ticketClient';

interface GameStageShellProps {
  room: GameRoomRecord;
  currentUser: GamePlayerIdentity;
  friends?: FriendPresence[];
  incomingFriendRequests?: FriendRequestItem[];
  outgoingFriendRequests?: FriendRequestItem[];
  units: UnitModule[];
  ticketWallet?: TicketWalletSnapshot;
  onWalletPatched?: (wallet: TicketWalletSnapshot) => void;
  onRequestTicketWall?: (mode: 'silver_empty' | 'gold_required', reason?: string) => void;
  onSaveToSrs: (entry: UnitModule['guidebookVocab'][number]) => void;
  onRoomUpdated: (room: GameRoomRecord) => void;
  onFriendsChanged?: () => void;
  onProfileUpdated: (profile: GameProfile) => void;
  onRematch: (gameId: string, preserveConfig?: Record<string, unknown>) => void;
  onHostCloseRoom?: (room: GameRoomRecord) => void;
  onRoomTerminated?: (reason: string) => void;
  onClose: () => void;
}

export function GameStageShell({
  room: initialRoom,
  currentUser,
  friends = [],
  incomingFriendRequests = [],
  outgoingFriendRequests = [],
  units,
  ticketWallet,
  onWalletPatched,
  onRequestTicketWall,
  onSaveToSrs,
  onRoomUpdated,
  onFriendsChanged,
  onProfileUpdated,
  onRematch,
  onHostCloseRoom,
  onRoomTerminated,
  onClose,
}: GameStageShellProps) {
  const [room, setRoom] = useState<GameRoomRecord>(initialRoom);
  const myParticipant = room.participants.find((p) => p.userId === currentUser.telegramId);
  const initialStarted = Boolean(
    initialRoom.config?.phase === 'playing' || initialRoom.config?.matchStartedAt
  );
  const [phase, setPhase] = useState<'lobby' | 'playing' | 'summary'>(
    myParticipant?.status === 'submitted' || room.status === 'finished'
      ? 'summary'
      : initialStarted
      ? 'playing'
      : 'lobby'
  );
  const [summary, setSummary] = useState<GameMatchSummary | null>(null);
  const [winnerUserId, setWinnerUserId] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [shareHint, setShareHint] = useState<string | null>(null);
  const [savedMissedCount, setSavedMissedCount] = useState<number | null>(null);
  const [inviteSheetOpen, setInviteSheetOpen] = useState(false);
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);
  const [exitingRoom, setExitingRoom] = useState(false);
  const [invitedFriendIds, setInvitedFriendIds] = useState<Record<string, boolean>>({});
  const [invitingId, setInvitingId] = useState<string | null>(null);
  const [busyLobbyAction, setBusyLobbyAction] = useState(false);
  const [sharingRoomCard, setSharingRoomCard] = useState(false);
  const [inspectPlayerId, setInspectPlayerId] = useState<string | null>(null);
  const [sentFriendRequestIds, setSentFriendRequestIds] = useState<Record<string, boolean>>({});
  const [configNotice, setConfigNotice] = useState<string | null>(null);
  const [changedConfigFields, setChangedConfigFields] = useState<
    Array<
      | 'totalRounds'
      | 'roleMode'
      | 'paceMode'
      | 'ladderMode'
      | 'topicCategory'
      | 'customIdea'
      | 'difficulty'
      | 'displayMode'
      | 'accentFilter'
    >
  >([]);
  const [guestNeedsReconfirm, setGuestNeedsReconfirm] = useState(false);
  const [soloPracticeActive, setSoloPracticeActive] = useState(false);
  const [writeKeyboardOpen, setWriteKeyboardOpen] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const lastConfigVersionRef = useRef<number>(Math.max(1, Number(initialRoom.config?.configVersion || 1)));
  const lastSeenConfigRef = useRef<Record<string, unknown>>({ ...(initialRoom.config || {}) });
  const lastConfirmedRoomConfigRef = useRef<Record<string, unknown>>({ ...(initialRoom.config || {}) });
  const configDebounceRef = useRef<number | null>(null);
  const configInFlightRef = useRef<Promise<boolean> | null>(null);
  const pendingConfigSilentRef = useRef<boolean>(false);
  const pendingConfigPatchRef = useRef<{
    roomTier?: RoomTier;
    totalRounds?: VoxTotalRounds | number;
    roleMode?: VoxRoleMode;
    paceMode?: VoxPaceMode;
    ladderMode?: 'relaxed' | 'standard' | 'pro';
    topicCategory?: string;
    customIdea?: string;
    difficulty?: 'normal' | 'pro';
    displayMode?: 'progressive' | 'scripted' | 'blind';
    accentFilter?: 'mixed' | 'US' | 'UK';
  }>({});
  const highlightClearTimerRef = useRef<number | null>(null);
  const noticeClearTimerRef = useRef<number | null>(null);
  const isSoloPractice =
    soloPracticeActive || (phase === 'playing' && room.participants.length <= 1);
  const lastShareTsRef = useRef(0);
  const cleanupFnsRef = useRef<Array<() => void>>([]);
  const onRoomUpdatedRef = useRef(onRoomUpdated);
  onRoomUpdatedRef.current = onRoomUpdated;
  const onRematchRef = useRef(onRematch);
  onRematchRef.current = onRematch;
  const onProfileUpdatedRef = useRef(onProfileUpdated);
  onProfileUpdatedRef.current = onProfileUpdated;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onRoomTerminatedRef = useRef(onRoomTerminated);
  onRoomTerminatedRef.current = onRoomTerminated;
  const onSaveToSrsRef = useRef(onSaveToSrs);
  onSaveToSrsRef.current = onSaveToSrs;
  const stableSaveToSrs = useCallback((entry: UnitModule['guidebookVocab'][number]) => {
    onSaveToSrsRef.current(entry);
  }, []);

  const manifest = getGameManifest(room.gameId);
  useTelegramBackButton(true, () => {
    if (confirmExitOpen) {
      setConfirmExitOpen(false);
      return;
    }
    if (inviteSheetOpen) {
      setInviteSheetOpen(false);
      return;
    }
    if (isSoloPractice) {
      onCloseRef.current();
      return;
    }
    setConfirmExitOpen(true);
  });

  // Listen for mid-match host-close notifications dispatched by VoxDuel's active poll
  useEffect(() => {
    const onClosed = (ev: Event) => {
      const detail = (ev as CustomEvent<{ code?: string; reason?: string }>).detail;
      if (!detail || (detail.code && detail.code !== room.roomCode)) return;
      onRoomTerminatedRef.current?.(detail.reason || 'Host closed the room.');
    };
    window.addEventListener('pa_room_closed', onClosed);
    return () => window.removeEventListener('pa_room_closed', onClosed);
  }, [room.roomCode]);

  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [phase]);

  useEffect(() => {
    const onStageScrollTop = () => {
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = 0;
      }
    };
    window.addEventListener('pa_stage_scroll_top', onStageScrollTop);
    return () => window.removeEventListener('pa_stage_scroll_top', onStageScrollTop);
  }, []);

  useEffect(() => {
    const onWriteKb = (ev: Event) => {
      const compact = Boolean((ev as CustomEvent<{ compact?: boolean }>).detail?.compact);
      setWriteKeyboardOpen(compact);
    };
    window.addEventListener('pa_vox_write_keyboard', onWriteKb);
    return () => window.removeEventListener('pa_vox_write_keyboard', onWriteKb);
  }, []);

  useEffect(() => {
    setRoom(initialRoom);
    lastConfigVersionRef.current = Math.max(1, Number(initialRoom.config?.configVersion || 1));
    lastSeenConfigRef.current = { ...(initialRoom.config || {}) };
    lastConfirmedRoomConfigRef.current = { ...(initialRoom.config || {}) };
  }, [initialRoom.roomCode, initialRoom.participants.length, initialRoom.status]);

  useEffect(() => {
    return () => {
      if (configDebounceRef.current !== null) window.clearTimeout(configDebounceRef.current);
      if (highlightClearTimerRef.current !== null) window.clearTimeout(highlightClearTimerRef.current);
      if (noticeClearTimerRef.current !== null) window.clearTimeout(noticeClearTimerRef.current);
    };
  }, []);

  // Visibility-aware silent 2.0s auto-poll while waiting in lobby or waiting for friend's turn.
  // Also enforces deterministic Host Close / Room Expiry exit (tears down voice cleanly via unmount).
  useEffect(() => {
    if (phase === 'playing' || room.status === 'finished') return;
    let active = true;
    let inFlight = false;
    const poll = async () => {
      if (!active || inFlight || document.visibilityState !== 'visible') return;
      inFlight = true;
      try {
        const res = await getGameRoom(room.roomCode);
        if (!active) return;
        if (
          res.errorCode === 'ROOM_CLOSED' ||
          res.errorCode === 'PLAYER_KICKED' ||
          res.errorCode === 'ROOM_NOT_FOUND' ||
          res.room?.status === 'closed'
        ) {
          onRoomTerminatedRef.current?.(res.error || 'Host closed the room.');
          return;
        }
        if (res.errorCode === 'ROOM_EXPIRED' || res.room?.status === 'expired') {
          onRoomTerminatedRef.current?.('This room has expired.');
          return;
        }
        if (res.room) {
          const nextCfg = res.room.config || {};
          const nextVer = Math.max(1, Number(nextCfg.configVersion || 1));
          const isHostUser = res.room.hostUserId === currentUser.telegramId;
          const prevCfg = lastSeenConfigRef.current;
          if (!isHostUser && nextVer > lastConfigVersionRef.current) {
            const isEcho = res.room.gameId === 'echo-arena';
            const changed: Array<
              | 'totalRounds'
              | 'roleMode'
              | 'paceMode'
              | 'topicCategory'
              | 'difficulty'
              | 'displayMode'
              | 'accentFilter'
            > = [];
            const defaultRounds = isEcho ? 4 : 2;
            if (Number(prevCfg.totalRounds || defaultRounds) !== Number(nextCfg.totalRounds || defaultRounds)) {
              changed.push('totalRounds');
            }
            if (isEcho) {
              if (String(prevCfg.difficulty || 'normal') !== String(nextCfg.difficulty || 'normal')) {
                changed.push('difficulty');
              }
              if (String(prevCfg.displayMode || 'progressive') !== String(nextCfg.displayMode || 'progressive')) {
                changed.push('displayMode');
              }
              if (String(prevCfg.accentFilter || 'mixed') !== String(nextCfg.accentFilter || 'mixed')) {
                changed.push('accentFilter');
              }
            } else {
              if (String(prevCfg.roleMode || 'one_by_one') !== String(nextCfg.roleMode || 'one_by_one')) {
                changed.push('roleMode');
              }
              if (String(prevCfg.paceMode || 'classic') !== String(nextCfg.paceMode || 'classic')) {
                changed.push('paceMode');
              }
              if (String(prevCfg.topicCategory || 'all') !== String(nextCfg.topicCategory || 'all')) {
                changed.push('topicCategory');
              }
            }
            lastConfigVersionRef.current = nextVer;
            lastSeenConfigRef.current = { ...nextCfg };
            const hostRow = res.room.participants.find((p) => p.userId === res.room!.hostUserId);
            const hostName = hostRow?.displayName || 'Host';
            const roundsNum = Number(nextCfg.totalRounds || defaultRounds);
            if (isEcho) {
              const diffLabel = String(nextCfg.difficulty || 'normal') === 'pro' ? 'Pro 1.25x' : 'Normal';
              const accentRaw = String(nextCfg.accentFilter || 'mixed');
              const accentLabel = accentRaw === 'US' ? 'US' : accentRaw === 'UK' ? 'UK' : 'Mixed';
              setConfigNotice(`${hostName} changed setup to ${roundsNum} ${roundsNum === 1 ? 'Round' : 'Rounds'} · ${diffLabel} · ${accentLabel}`);
            } else {
              const roleLabel =
                String(nextCfg.roleMode || 'one_by_one') === 'random' ? 'Random' : '1-by-1 Swap';
              const paceLabel =
                String(nextCfg.paceMode || 'classic') === 'blitz' ? 'Blitz' : 'Classic';
              const summaryParts = [`${roundsNum} ${roundsNum === 1 ? 'Round' : 'Rounds'}`, roleLabel];
              if (changed.includes('paceMode')) summaryParts.push(paceLabel);
              setConfigNotice(`${hostName} changed setup to ${summaryParts.join(' · ')}`);
            }
            setChangedConfigFields(changed.length > 0 ? changed : ['totalRounds']);
            const myRowBefore = room.participants.find((p) => p.userId === currentUser.telegramId);
            const myRowNow = res.room.participants.find((p) => p.userId === currentUser.telegramId);
            if (myRowBefore?.status === 'ready' || myRowNow?.status !== 'ready') {
              setGuestNeedsReconfirm(true);
            }
            if (highlightClearTimerRef.current !== null) {
              window.clearTimeout(highlightClearTimerRef.current);
            }
            highlightClearTimerRef.current = window.setTimeout(() => {
              setChangedConfigFields([]);
            }, 1200);
            if (noticeClearTimerRef.current !== null) {
              window.clearTimeout(noticeClearTimerRef.current);
            }
            noticeClearTimerRef.current = window.setTimeout(() => setConfigNotice(null), 5000);
          } else if (isHostUser && configDebounceRef.current === null && configInFlightRef.current === null) {
            lastConfirmedRoomConfigRef.current = { ...nextCfg };
            lastConfigVersionRef.current = nextVer;
            lastSeenConfigRef.current = { ...nextCfg };
          }
          // Avoid overwriting host optimistic state while a debounced or in-flight write is pending
          if (isHostUser && (configDebounceRef.current !== null || configInFlightRef.current !== null)) {
            return;
          }
          setRoom(res.room);
          onRoomUpdatedRef.current(res.room);
          // Simultaneous match start: once Host sets phase='playing', Guest auto-enters too
          const startedNow = Boolean(
            res.room.config?.phase === 'playing' || res.room.config?.matchStartedAt
          );
          const myRow = res.room.participants.find((p) => p.userId === currentUser.telegramId);
          if (
            phase === 'lobby' &&
            startedNow &&
            res.room.status !== 'finished' &&
            myRow?.status !== 'submitted'
          ) {
            setPhase('playing');
          }
        }
      } finally {
        inFlight = false;
      }
    };
    poll();
    const isEchoLobby = room.gameId === 'echo-arena' && phase === 'lobby';
    const timer = window.setInterval(poll, isEchoLobby ? 1500 : 4500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [phase, room.roomCode, room.status, room.gameId, currentUser.telegramId]);

  const participantIdsKey = useMemo(
    () => room.participants.map((p) => p.userId).sort().join(','),
    [room.participants]
  );

  const LazyCartridge = useMemo(() => {
    if (!manifest?.loader) return null;
    return lazy(manifest.loader);
  }, [manifest]);

  const sdk = useMemo(
    () =>
      buildGameHostSdk({
        currentUser,
        room,
        networkMode: manifest?.networkMode || 'async-tgcloud',
        units,
        onSaveToSrs: stableSaveToSrs,
        registerCleanup: (fn) => {
          cleanupFnsRef.current.push(fn);
        },
        onMatchFinished: ({ summary: s, room: nextRoom, winnerUserId: winner, gameProfile }) => {
          setSummary(s);
          setWinnerUserId(winner ?? null);
          if (nextRoom) {
            setRoom(nextRoom);
            onRoomUpdatedRef.current(nextRoom);
          }
          if (gameProfile) onProfileUpdatedRef.current(gameProfile);
          setPhase('summary');
        },
        onProfileUpdated: (nextProfile) => onProfileUpdatedRef.current(nextProfile),
        onRematchSameRules: () => {
          const preserved =
            room.gameId === 'echo-arena'
              ? {
                  totalRounds: room.config?.totalRounds,
                  difficulty: room.config?.difficulty,
                  displayMode: room.config?.displayMode,
                  accentFilter: room.config?.accentFilter,
                }
              : {
                  totalRounds: room.config?.totalRounds,
                  roleMode: room.config?.roleMode,
                  paceMode: room.config?.paceMode,
                  ladderMode: room.config?.ladderMode,
                  topicCategory: room.config?.topicCategory,
                };
          onRematchRef.current(room.gameId, preserved);
        },
        onExit: () => onCloseRef.current(),
      }),
    [
      currentUser.telegramId,
      room.roomCode,
      room.hostUserId,
      room.status,
      room.participants.length,
      participantIdsKey,
      room.seed,
      room.gameId,
      room.config?.configVersion,
      room.config?.phase,
      room.config?.soloPractice,
      room.config?.matchStartedAt,
      room.config?.roomTier,
      room.config?.auditPass,
      room.config?.totalRounds,
      room.config?.roleMode,
      room.config?.paceMode,
      room.config?.difficulty,
      room.config?.displayMode,
      room.config?.accentFilter,
      manifest?.networkMode,
      units,
      stableSaveToSrs,
    ]
  );

  const sdkRef = useRef(sdk);
  sdkRef.current = sdk;

  // Strict unmount-only cleanup (Rev 56): NEVER kill active cartridge microphones on sdk metadata churn!
  useEffect(() => {
    return () => {
      sdkRef.current.audio.stopAll();
      const fns = cleanupFnsRef.current.splice(0);
      for (const fn of fns) {
        try {
          fn();
        } catch {
          // ignore cartridge cleanup error
        }
      }
    };
  }, []);

  const peerNames = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of room.participants) {
      map[p.userId] = p.displayName;
    }
    return map;
  }, [room.participants]);

  const flashHint = (msg: string) => {
    setShareHint(msg);
    window.setTimeout(() => setShareHint(null), 2800);
  };

  const prevParticipantCountRef = useRef(initialRoom.participants.length);

  // Auto-close Invite to Room sheet as soon as opponent fills the seat
  useEffect(() => {
    const maxPlayers = manifest?.maxPlayers || 2;
    const prevCount = prevParticipantCountRef.current;
    const currCount = room.participants.length;
    prevParticipantCountRef.current = currCount;
    if (inviteSheetOpen && currCount >= maxPlayers) {
      setInviteSheetOpen(false);
    }
    if (currCount > prevCount) {
      const joinedPeer = room.participants.find((p) => p.userId !== currentUser.telegramId);
      if (joinedPeer) {
        flashHint(`${joinedPeer.displayName} joined the room.`);
      }
    }
  }, [room.participants, manifest?.maxPlayers, inviteSheetOpen, currentUser.telegramId]);

  const handleShareTelegram = async () => {
    const now = Date.now();
    if (sharingRoomCard || now - lastShareTsRef.current < 1800) return;
    lastShareTsRef.current = now;
    setSharingRoomCard(true);
    haptics.tap('medium');
    try {
      const res = await prepareAndShareTelegramRoomInvite(
        room,
        manifest?.title || 'Premium Academic Match'
      );
      setInviteSheetOpen(false);
      if (res.method === 'telegram_prepared') {
        if (res.sent) {
          haptics.success();
          flashHint('VS invite card shared in Telegram.');
        } else {
          flashHint('Share cancelled.');
        }
      } else if (res.method === 'telegram_prepared_failed') {
        flashHint(res.error || 'Could not prepare room card right now.');
      } else {
        flashHint(
          res.method === 'clipboard'
            ? 'Mini App room link copied — paste it in Telegram.'
            : res.method === 'telegram_inline'
            ? 'Pick a chat in Telegram to send your VS Room card.'
            : 'Choose a friend in Telegram to open this room.'
        );
      }
    } finally {
      setSharingRoomCard(false);
    }
  };

  const handleInvite = () => {
    haptics.tap('medium');
    setInviteSheetOpen(true);
  };

  const handleDirectRoomInvite = async (friend: FriendPresence) => {
    setInvitingId(friend.telegramId);
    haptics.tap('medium');
    try {
      const sent = await sendGameInvite({
        hostUserId: currentUser.telegramId,
        targetUserId: friend.telegramId,
        roomCode: room.roomCode,
        gameId: room.gameId,
      });
      if (sent.ok) {
        setInvitedFriendIds((prev) => ({ ...prev, [friend.telegramId]: true }));
        haptics.success();
        if (sent.deliveryStatus === 'bot_dm_failed') {
          flashHint(`${friend.displayName} hasn't started the bot — tap Share VS Card below.`);
        } else if (sent.deliveryStatus === 'bot_dm_sent') {
          flashHint(`Telegram invite card sent to ${friend.displayName}.`);
        } else {
          flashHint(`Live popup sent to ${friend.displayName}.`);
        }
      } else {
        flashHint(sent.error || 'Could not send invite right now.');
      }
    } finally {
      setInvitingId(null);
    }
  };

  const invitableFriends = useMemo(
    () =>
      friends
        .filter((f) => !room.participants.some((p) => p.userId === f.telegramId))
        .slice()
        .sort((a, b) => Number(b.isOnline) - Number(a.isOnline)),
    [friends, room.participants]
  );

  const myResult = room.participants.find((p) => p.userId === currentUser.telegramId);
  const opponent = room.participants.find((p) => p.userId !== currentUser.telegramId);
  // Turn-Based Fairness: never declare Victory/Defeat/Draw until BOTH participants have submitted
  const bothSubmitted = Boolean(
    myResult?.status === 'submitted' && opponent?.status === 'submitted'
  );
  const matchSettled = room.status === 'finished' && bothSubmitted;
  const effectiveWinner = !matchSettled
    ? null
    : winnerUserId !== null
    ? winnerUserId
    : myResult!.score > opponent!.score ||
      (myResult!.score === opponent!.score &&
        myResult!.timeMs > 0 &&
        opponent!.timeMs > 0 &&
        myResult!.timeMs < opponent!.timeMs)
    ? myResult!.userId
    : opponent!.score > myResult!.score ||
      (myResult!.score === opponent!.score &&
        myResult!.timeMs > 0 &&
        opponent!.timeMs > 0 &&
        opponent!.timeMs < myResult!.timeMs)
    ? opponent!.userId
    : null;

  return (
    <div
      className="fixed inset-0 z-50 canvas-dots flex flex-col overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label={manifest?.title || 'Match Room'}
    >
      <header className="relative z-10 pt-safe px-4 h-[56px] bg-white border-b border-[#E2E8F0] flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            haptics.tap('light');
            if (isSoloPractice) {
              sdk.audio.stopAll();
              onClose();
              return;
            }
            setConfirmExitOpen(true);
          }}
          className="w-[36px] h-[36px] rounded-full bg-[#F1F5F9] border border-[#E2E8F0] hover:bg-[#E2E8F0] active:scale-95 transition-transform flex items-center justify-center text-[#334155]"
          aria-label="Leave or close room"
        >
          <X className="relative z-10 w-4 h-4" strokeWidth={2.5} />
        </button>

        <div className="min-w-0 text-center">
          <p className="text-[13px] font-black text-[#0F172A] truncate leading-tight">
            {manifest?.title || 'Match Room'}
          </p>
          <p className="text-[10px] font-extrabold text-[#64748B] tracking-wide truncate">
            {manifest ? formatSkillBadgeLabel(manifest.skills) : 'Friendly Match'}
          </p>
        </div>

        {isSoloPractice ? (
          <span className="h-7 px-2.5 rounded-full bg-[#F0F9FF] border border-[#BAE6FD] text-[10px] font-black text-[#0369A1] inline-flex items-center shrink-0">
            Solo
          </span>
        ) : (
          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              navigator.clipboard?.writeText(room.roomCode).catch(() => {});
              setCopiedCode(true);
              window.setTimeout(() => setCopiedCode(false), 1800);
            }}
            className="h-8 px-2.5 rounded-full bg-[#F1F5F9] border border-[#CBD5E1] text-[11px] font-black text-[#0F172A] inline-flex items-center gap-1 num-tabular shrink-0"
            aria-label="Copy room code"
          >
            {copiedCode ? <Check className="w-3 h-3 text-[#16A34A]" /> : <Copy className="w-3 h-3" />}
            <span>{room.roomCode}</span>
          </button>
        )}
      </header>

      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto px-4 py-3 flex flex-col">
        <div className="max-w-lg w-full mx-auto flex-1 flex flex-col space-y-3">
          {phase === 'lobby' && (() => {
            const isFriend = Boolean(
              opponent && friends.some((f) => f.telegramId === opponent.userId)
            );
            const incomingReq = opponent
              ? incomingFriendRequests.find((r) => r.peer.userId === opponent.userId)
              : undefined;
            const outgoingSent = Boolean(
              opponent &&
                (sentFriendRequestIds[opponent.userId] ||
                  outgoingFriendRequests.some((r) => r.peer.userId === opponent.userId))
            );
            const opponentFriendState: 'friends' | 'sent' | 'incoming' | 'none' = !opponent
              ? 'friends'
              : isFriend
              ? 'friends'
              : incomingReq
              ? 'incoming'
              : outgoingSent
              ? 'sent'
              : 'none';

            return (
              <RoomLobbyView
                room={room}
                manifest={manifest}
                currentUser={currentUser}
                ticketWallet={ticketWallet}
                hasPlayableCartridge={Boolean(LazyCartridge)}
                shareHint={shareHint}
                busyLobbyAction={busyLobbyAction}
                configNotice={configNotice}
                changedConfigFields={changedConfigFields}
                guestNeedsReconfirm={guestNeedsReconfirm}
                opponentFriendState={opponentFriendState}
                onRequireGoldWall={(reason) => onRequestTicketWall?.('gold_required', reason)}
                onInspectPlayer={(uid) => {
                  haptics.tap('light');
                  setInspectPlayerId(uid);
                }}
                onKickPlayer={async (targetUserId, displayName) => {
                  if (busyLobbyAction) return;
                  setBusyLobbyAction(true);
                  haptics.tap('medium');
                  try {
                    const res = await kickGamePlayer({
                      roomCode: room.roomCode,
                      targetUserId,
                    });
                    if (res.ok && res.room) {
                      setRoom(res.room);
                      onRoomUpdatedRef.current(res.room);
                      haptics.success();
                      flashHint(`Removed ${displayName} from room.`);
                    } else {
                      flashHint(res.error || 'Could not remove player.');
                    }
                  } finally {
                    setBusyLobbyAction(false);
                  }
                }}
                onUpdateConfig={async (patch, opts) => {
                  const silent = Boolean(opts?.silent);
                  const flush = Boolean(opts?.flush);
                  const normIdea = (v: unknown) =>
                    String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, 96);

                  const patchKeys = Object.keys(patch);
                  if (patchKeys.length > 0) {
                    const prevNormIdea = normIdea(lastConfirmedRoomConfigRef.current.customIdea);
                    const nextNormIdea =
                      patch.customIdea !== undefined ? normIdea(patch.customIdea) : prevNormIdea;
                    // Guard against redundant customIdea saves that bump configVersion or unready Guest
                    if (
                      patchKeys.length === 1 &&
                      patchKeys[0] === 'customIdea' &&
                      nextNormIdea === prevNormIdea &&
                      Object.keys(pendingConfigPatchRef.current).length === 0
                    ) {
                      if (flush && configInFlightRef.current) {
                        await configInFlightRef.current;
                      }
                      return true;
                    }
                    if (!silent) haptics.tap('light');
                    pendingConfigPatchRef.current = {
                      ...pendingConfigPatchRef.current,
                      ...(patch.customIdea !== undefined ? { customIdea: nextNormIdea } : patch),
                    };
                    if (patch.customIdea !== undefined && Object.keys(patch).length > 1) {
                      pendingConfigPatchRef.current = {
                        ...pendingConfigPatchRef.current,
                        ...patch,
                        customIdea: nextNormIdea,
                      };
                    }
                    setRoom((prev) => ({
                      ...prev,
                      config: {
                        ...(prev.config || {}),
                        ...patch,
                        ...(patch.customIdea !== undefined ? { customIdea: nextNormIdea } : {}),
                      },
                    }));
                    pendingConfigSilentRef.current =
                      pendingConfigSilentRef.current ? silent : silent && Object.keys(pendingConfigPatchRef.current).every((k) => k === 'customIdea');
                  }

                  const executePatchNow = async (): Promise<boolean> => {
                    if (configInFlightRef.current) {
                      await configInFlightRef.current;
                    }
                    const mergedPatch = { ...pendingConfigPatchRef.current };
                    pendingConfigPatchRef.current = {};
                    const runSilent = pendingConfigSilentRef.current;
                    pendingConfigSilentRef.current = false;
                    if (Object.keys(mergedPatch).length === 0) {
                      return true;
                    }
                    const keys = Object.keys(mergedPatch);
                    if (
                      keys.length === 1 &&
                      keys[0] === 'customIdea' &&
                      normIdea(mergedPatch.customIdea) === normIdea(lastConfirmedRoomConfigRef.current.customIdea)
                    ) {
                      return true;
                    }
                    if (!runSilent) setBusyLobbyAction(true);
                    const reqPromise = (async (): Promise<boolean> => {
                      try {
                        const res = await updateRoomConfig({
                          roomCode: room.roomCode,
                          currentUserId: currentUser.telegramId,
                          ...mergedPatch,
                        });
                        if (res.wallet) onWalletPatched?.(res.wallet);
                        if (res.ok && res.room) {
                          const confirmedCfg = { ...(res.room.config || {}) };
                          lastConfigVersionRef.current = Math.max(
                            1,
                            Number(confirmedCfg.configVersion || 1)
                          );
                          lastSeenConfigRef.current = confirmedCfg;
                          lastConfirmedRoomConfigRef.current = confirmedCfg;
                          setRoom(res.room);
                          onRoomUpdatedRef.current(res.room);
                          if (res.guestUnreadied) {
                            flashHint('Settings updated — waiting for opponent to confirm Ready.');
                          }
                          return true;
                        }
                        const rollbackCfg = { ...lastConfirmedRoomConfigRef.current };
                        setRoom((prev) => ({ ...prev, config: rollbackCfg }));
                        if (
                          res.errorCode === 'NO_GOLDEN_TICKETS' ||
                          res.errorCode === 'GOLD_REQUIRED_FOR_OPTION'
                        ) {
                          onRequestTicketWall?.('gold_required', res.error);
                        } else if (res.error) {
                          flashHint(res.error);
                        } else {
                          flashHint('Could not save match settings — reverted.');
                        }
                        return false;
                      } catch {
                        const rollbackCfg = { ...lastConfirmedRoomConfigRef.current };
                        setRoom((prev) => ({ ...prev, config: rollbackCfg }));
                        flashHint('Network error — match settings reverted.');
                        return false;
                      } finally {
                        configInFlightRef.current = null;
                        if (!runSilent) setBusyLobbyAction(false);
                      }
                    })();
                    configInFlightRef.current = reqPromise;
                    return reqPromise;
                  };

                  if (configDebounceRef.current !== null) {
                    window.clearTimeout(configDebounceRef.current);
                    configDebounceRef.current = null;
                  }
                  if (flush) {
                    return executePatchNow();
                  }
                  if (Object.keys(pendingConfigPatchRef.current).length === 0) {
                    return true;
                  }
                  configDebounceRef.current = window.setTimeout(() => {
                    configDebounceRef.current = null;
                    executePatchNow();
                  }, 220);
                  return true;
                }}
                onAddFriend={async (targetUserId) => {
                  haptics.tap('light');
                  const res = await sendFriendRequest({ targetUserId });
                  if (res.ok) {
                    setSentFriendRequestIds((prev) => ({ ...prev, [targetUserId]: true }));
                    haptics.success();
                    flashHint(res.message || 'Friend request sent.');
                    onFriendsChanged?.();
                  } else {
                    flashHint(res.error || 'Could not send friend request.');
                  }
                }}
                onAcceptIncomingFriend={async () => {
                  if (!incomingReq) return;
                  haptics.tap('medium');
                  const res = await respondToFriendRequest({
                    requestId: incomingReq.requestId,
                    action: 'accept',
                  });
                  if (res.ok) {
                    haptics.success();
                    flashHint('You are now friends.');
                    onFriendsChanged?.();
                  } else {
                    flashHint(res.error || 'Could not accept friend request.');
                  }
                }}
                onInvite={handleInvite}
                onToggleReady={async (nextReady) => {
                  if (room.gameId === 'echo-arena' && nextReady) {
                    unlockEchoAudioWithChime();
                  }
                  setBusyLobbyAction(true);
                  haptics.tap('medium');
                  try {
                    const res = await setRoomReady({
                      roomCode: room.roomCode,
                      ready: nextReady,
                      currentUserId: currentUser.telegramId,
                    });
                    if (res.ok && res.room) {
                      if (nextReady) {
                        setConfigNotice(null);
                        setGuestNeedsReconfirm(false);
                      }
                      setRoom(res.room);
                      onRoomUpdatedRef.current(res.room);
                    } else if (res.error) {
                      flashHint(res.error);
                    }
                  } finally {
                    setBusyLobbyAction(false);
                  }
                }}
                onHostCloseRoom={
                  onHostCloseRoom
                    ? () => {
                        haptics.tap('medium');
                        sdk.audio.stopAll();
                        onHostCloseRoom(room);
                      }
                    : undefined
                }
                onStart={async (soloMode = false) => {
                  if (room.gameId === 'echo-arena') {
                    unlockEchoAudioWithChime();
                  }
                  setBusyLobbyAction(true);
                  haptics.tap('medium');
                  try {
                    if (configInFlightRef.current) {
                      await configInFlightRef.current;
                    }
                    if (configDebounceRef.current !== null || Object.keys(pendingConfigPatchRef.current).length > 0) {
                      if (configDebounceRef.current !== null) {
                        window.clearTimeout(configDebounceRef.current);
                        configDebounceRef.current = null;
                      }
                      const flushedPatch = { ...pendingConfigPatchRef.current };
                      pendingConfigPatchRef.current = {};
                      if (Object.keys(flushedPatch).length > 0) {
                        const cfgRes = await updateRoomConfig({
                          roomCode: room.roomCode,
                          currentUserId: currentUser.telegramId,
                          ...flushedPatch,
                        });
                        if (cfgRes.wallet) onWalletPatched?.(cfgRes.wallet);
                        if (!cfgRes.ok) {
                          flashHint(cfgRes.error || 'Could not save match settings before starting.');
                          return;
                        }
                        if (cfgRes.room) {
                          const confirmedCfg = { ...(cfgRes.room.config || {}) };
                          lastConfigVersionRef.current = Math.max(1, Number(confirmedCfg.configVersion || 1));
                          lastSeenConfigRef.current = confirmedCfg;
                          lastConfirmedRoomConfigRef.current = confirmedCfg;
                          setRoom(cfgRes.room);
                        }
                      }
                    }
                    const res = await startGameRoom({
                      roomCode: room.roomCode,
                      soloMode,
                    });
                    if (res.wallet) onWalletPatched?.(res.wallet);
                    if (res.ok && res.room) {
                      if (room.gameId === 'vox-duel') {
                        const startedCfg = res.room.config || {};
                        const ideaText = String(startedCfg.customIdea || '');
                        if (ideaText.trim()) {
                          const lad = startedCfg.ladderMode;
                          recordCustomIdeaHistory(
                            ideaText,
                            lad === 'relaxed' || lad === 'pro' ? lad : 'standard'
                          );
                        }
                      }
                      setSoloPracticeActive(Boolean(soloMode));
                      setRoom(res.room);
                      onRoomUpdatedRef.current(res.room);
                      setPhase('playing');
                    } else if (res.errorCode === 'NO_SILVER_TICKETS') {
                      onRequestTicketWall?.('silver_empty', res.error);
                    } else if (res.errorCode === 'NO_GOLDEN_TICKETS') {
                      onRequestTicketWall?.('gold_required', res.error);
                    } else if (res.error) {
                      flashHint(res.error);
                    }
                  } finally {
                    setBusyLobbyAction(false);
                  }
                }}
              />
            );
          })()}

          {phase === 'playing' && LazyCartridge && (
            <LazyErrorBoundary>
              <Suspense fallback={<LazyLoadingFallback />}>
                <LazyCartridge sdk={sdk} />
              </Suspense>
            </LazyErrorBoundary>
          )}

          {phase === 'summary' && (
            <section className="tactile-25d rounded-3xl bg-white p-5 space-y-4">
              <div className="text-center space-y-1.5">
                <div className="w-14 h-14 rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] mx-auto flex items-center justify-center">
                  <ArenaTrophyEmblem className="w-9 h-9" />
                </div>
                <h2 className="text-xl font-black text-[#0F172A]">
                  {isSoloPractice && room.gameId === 'echo-arena'
                    ? 'Practice Complete'
                    : matchSettled
                    ? effectiveWinner === currentUser.telegramId
                      ? 'Victory'
                      : effectiveWinner === null
                      ? 'Draw Match'
                      : 'Match Complete'
                    : 'Round Submitted'}
                </h2>
                <p className="text-xs font-bold text-[#64748B]">
                  {isSoloPractice && room.gameId === 'echo-arena'
                    ? 'Your shadowing session is complete. Check your pronunciation stats below.'
                    : matchSettled
                    ? room.gameId === 'echo-arena'
                      ? 'All players finished. Your Coins and Season Pts have been updated.'
                      : 'Both players finished. Your Coins and Season Pts have been updated.'
                    : opponent
                    ? room.gameId === 'echo-arena' && room.participants.length > 2
                      ? 'Waiting for remaining players to finish.'
                      : `Waiting for ${opponent.displayName} to finish their turn.`
                    : 'Share the room link or wait for your friend to finish their turn.'}
                </p>
                {matchSettled && opponent && myResult && room.participants.length === 2 && (
                  <p className="text-[11px] font-black text-[#0284C7] num-tabular pt-0.5">
                    You: {myResult.score} pts · {opponent.displayName}: {opponent.score} pts
                  </p>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-2.5">
                  <p className="text-[9.5px] font-extrabold uppercase text-[#64748B]">Score</p>
                  <p className="text-base font-black text-[#0F172A] num-tabular">
                    {summary?.score ?? myResult?.score ?? 0}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-2.5">
                  <p className="text-[9.5px] font-extrabold uppercase text-[#64748B]">Accuracy</p>
                  <p className="text-base font-black text-[#0F172A] num-tabular">
                    {summary?.accuracyPct ?? myResult?.accuracyPct ?? 0}%
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-2.5">
                  <p className="text-[9.5px] font-extrabold uppercase text-[#64748B]">Time</p>
                  <p className="text-base font-black text-[#0F172A] num-tabular">
                    {((summary?.timeMs ?? myResult?.timeMs ?? 0) / 1000).toFixed(1)}s
                  </p>
                </div>
              </div>

              {summary?.missedWords && summary.missedWords.length > 0 && (
                <button
                  type="button"
                  disabled={savedMissedCount !== null}
                  onClick={() => {
                    if (!summary.missedWords?.length || savedMissedCount !== null) return;
                    haptics.success();
                    setSavedMissedCount(sdk.lexicon.saveWordsToSrs(summary.missedWords));
                  }}
                  className="tactile-25d tactile-25d-interactive w-full h-11 rounded-2xl bg-[#F0FDF4] border-[#86EFAC] text-[#15803D] text-xs font-black inline-flex items-center justify-center gap-1.5"
                  style={{ ['--lip-color' as string]: '#4ADE80' }}
                >
                  <BookmarkPlus className="w-4 h-4" />
                  <span>
                    {savedMissedCount !== null
                      ? `Saved ${savedMissedCount} Word${savedMissedCount === 1 ? '' : 's'} to Words`
                      : `Save ${summary.missedWords.length} Missed Word${summary.missedWords.length === 1 ? '' : 's'}`}
                  </span>
                </button>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleInvite}
                  className="tactile-25d tactile-25d-interactive h-11 rounded-2xl bg-white border-[#CBD5E1] text-[#0369A1] text-xs font-black inline-flex items-center justify-center gap-1.5"
                  style={{ ['--lip-color' as string]: '#CBD5E1' }}
                >
                  <Share2 className="w-4 h-4" />
                  <span>Invite Friend</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    haptics.tap('medium');
                    onRematch(room.gameId);
                  }}
                  className="tactile-25d tactile-25d-interactive h-11 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-xs font-black inline-flex items-center justify-center gap-1.5"
                  style={{ ['--lip-color' as string]: '#0284C7' }}
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Rematch</span>
                </button>
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Persistent Continuous Minimal Liquid Glass Voice Pill (hidden in Solo, EchoArena, or while mobile keyboard is open in write stage) */}
      {!isSoloPractice && room.gameId !== 'echo-arena' && !writeKeyboardOpen && (
        <VoiceGlassDock
          peerNames={peerNames}
          currentUserId={currentUser.telegramId}
          participants={room.participants.map((p) => {
            const pAssets = resolveEffectiveBundleAssets(p.profileCardTheme, p.cardSlots);
            return {
              userId: p.userId,
              displayName: p.displayName,
              avatarUrl: p.avatarUrl || p.photoUrl,
              decorationUrl: pAssets?.avatarDeco,
              isOnline: Boolean(p.isOnline),
              presenceStatus: p.presenceStatus,
            };
          })}
        />
      )}

      {/* Public Player Profile Modal (opens over Lobby without disconnecting WebRTC voice) */}
      {(() => {
        const inspectedP = inspectPlayerId
          ? room.participants.find((p) => p.userId === inspectPlayerId)
          : undefined;
        const canKickTarget = Boolean(
          inspectPlayerId &&
            room.hostUserId === currentUser.telegramId &&
            inspectPlayerId !== currentUser.telegramId &&
            inspectedP
        );
        return (
          <PlayerProfileModal
            targetUserId={inspectPlayerId}
            fromInviteCard={false}
            fallbackCardTheme={inspectedP?.profileCardTheme}
            fallbackCardSlots={inspectedP?.cardSlots}
            canKick={canKickTarget}
            onKickFromRoom={async (targetProfile) => {
              const res = await kickGamePlayer({
                roomCode: room.roomCode,
                targetUserId: targetProfile.userId,
              });
              if (res.ok && res.room) {
                setRoom(res.room);
                onRoomUpdatedRef.current(res.room);
                setInspectPlayerId(null);
                haptics.success();
                flashHint(`Removed ${targetProfile.displayName} from room.`);
              } else {
                flashHint(res.error || 'Could not remove player.');
              }
            }}
            onClose={() => setInspectPlayerId(null)}
            onRelationshipChanged={() => onFriendsChanged?.()}
            onNotice={flashHint}
          />
        );
      })()}

      {/* In-Room Exit / Close Confirmation Modal (Rev 48 Tranche 2) */}
      {confirmExitOpen && (() => {
        const isHostUser = room.hostUserId === currentUser.telegramId;
        return (
          <div
            className="fixed inset-0 z-[75] bg-slate-900/35 flex items-center justify-center p-5"
            role="alertdialog"
            aria-modal="true"
            aria-label={isHostUser ? 'Confirm close room' : 'Confirm leave room'}
            onClick={() => !exitingRoom && setConfirmExitOpen(false)}
          >
            <div
              className="spring-pop w-full max-w-[320px] rounded-[28px] overflow-hidden bg-white border border-[#E2E8F0] shadow-[0_24px_60px_rgba(15,23,42,0.18)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 pt-5 pb-4 text-center space-y-2">
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider border ${
                    isHostUser
                      ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                      : 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                  }`}
                >
                  {isHostUser ? 'Host Action' : 'Leave Room'}
                </span>
                <h3 className="text-[16px] font-black text-[#0F172A] tracking-tight">
                  {isHostUser ? `Close room ${room.roomCode}?` : `Leave room ${room.roomCode}?`}
                </h3>
                <p className="text-[12px] font-medium text-[#64748B] leading-relaxed">
                  {isHostUser
                    ? 'Closing this room will end the session and remove all players inside.'
                    : phase === 'playing'
                    ? 'The round timer will pause until you rejoin or the host closes the room.'
                    : 'You can rejoin from the Rooms tab as long as this room stays open.'}
                </p>
              </div>
              <div className="grid grid-cols-2 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  disabled={exitingRoom}
                  onClick={() => {
                    haptics.tap('light');
                    setConfirmExitOpen(false);
                  }}
                  className="h-[50px] text-[14px] font-semibold text-[#475569] border-r border-[#E2E8F0] active:bg-[#F8FAFC]"
                >
                  Stay
                </button>
                <button
                  type="button"
                  disabled={exitingRoom}
                  onClick={async () => {
                    setExitingRoom(true);
                    haptics.tap('medium');
                    sdk.audio.stopAll();
                    try {
                      if (isHostUser && onHostCloseRoom) {
                        setConfirmExitOpen(false);
                        onHostCloseRoom(room);
                      } else {
                        await leaveGameRoom(room.roomCode).catch(() => {});
                        setConfirmExitOpen(false);
                        onClose();
                      }
                    } finally {
                      setExitingRoom(false);
                    }
                  }}
                  className={`h-[50px] text-[14px] font-black ${
                    isHostUser
                      ? 'text-[#DC2626] active:bg-[#FEF2F2]'
                      : 'text-[#B45309] active:bg-[#FFFBEB]'
                  }`}
                >
                  {exitingRoom ? 'Closing...' : isHostUser ? 'Close Room' : 'Leave Room'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* In-Room Friend Invite Sheet — Luminous Slate (Apple x Gemini) w/ full avatarDeco skin parity */}
      {inviteSheetOpen && (
        <div
          className="fixed inset-0 z-[60] bg-slate-900/35 flex items-end sm:items-center justify-center p-3 pb-[calc(env(safe-area-inset-bottom)+14px)]"
          role="dialog"
          aria-modal="true"
          aria-label="Invite friend to room"
          onClick={() => setInviteSheetOpen(false)}
        >
          <div
            className="spring-pop w-full max-w-[390px] rounded-[28px] bg-white border border-[#E2E8F0] shadow-[0_24px_60px_rgba(15,23,42,0.18)] p-4 pt-2.5 space-y-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto w-9 h-1 rounded-full bg-[#E2E8F0]" aria-hidden="true" />

            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2">
                  <h3 className="text-[15.5px] font-black text-[#0F172A] tracking-tight truncate">
                    Invite to Room
                  </h3>
                  <span className="px-2 py-0.5 rounded-full bg-[#F1F5F9] border border-[#E2E8F0] text-[10px] font-black tracking-widest text-[#0F172A] num-tabular shrink-0">
                    {room.roomCode}
                  </span>
                </div>
                <p className="text-[11.5px] font-medium text-[#64748B]">
                  Online friends receive a live popup inside the app.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInviteSheetOpen(false)}
                className="w-8 h-8 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[#475569] flex items-center justify-center shrink-0 active:scale-95"
                aria-label="Close invite picker"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Clean Luminous Slate VS Preview Card with full avatarDeco skin breathing room */}
            {(() => {
              const hostP =
                room.participants.find((p) => p.role === 'host') ||
                room.participants.find((p) => p.userId === room.hostUserId) ||
                room.participants[0];
              const hostDeco = hostP
                ? resolveEffectiveBundleAssets(hostP.profileCardTheme, hostP.cardSlots)?.avatarDeco
                : undefined;
              const oppDeco = opponent
                ? resolveEffectiveBundleAssets(opponent.profileCardTheme, opponent.cardSlots)?.avatarDeco
                : undefined;
              const anySkinned = Boolean(hostDeco || oppDeco);
              return (
                <div className="w-full rounded-[22px] bg-[#F8FAFC] border border-[#E2E8F0] px-4 py-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#64748B] truncate">
                      {manifest?.title || 'VoxDuel'}
                    </span>
                    <span className="text-[10.5px] font-bold text-[#0284C7] shrink-0 num-tabular">
                      {room.gameId === 'echo-arena'
                        ? `${room.participants.length} / ${manifest?.maxPlayers || 4} Seated`
                        : opponent
                        ? '2 / 2 Seated'
                        : '1 Seat Open'}
                    </span>
                  </div>
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 pt-1">
                    <div className="flex flex-col items-center min-w-0">
                      <div className={`flex items-center justify-center ${anySkinned ? 'py-2' : 'py-0.5'}`}>
                        <PlayerAvatar
                          userId={hostP?.userId || currentUser.telegramId}
                          displayName={hostP?.displayName || currentUser.displayName}
                          avatarUrl={hostP?.avatarUrl || hostP?.photoUrl || currentUser.photoUrl}
                          decorationUrl={hostDeco}
                          isOnline={true}
                          presenceStatus={hostP?.presenceStatus || 'in_room'}
                          size="md"
                        />
                      </div>
                      <span className={`text-[12px] font-black text-[#0F172A] truncate max-w-full ${anySkinned ? 'mt-1.5' : 'mt-1'}`}>
                        {hostP?.displayName || currentUser.displayName}
                      </span>
                      <span className="text-[10px] font-bold text-[#64748B]">Host</span>
                    </div>

                    <div className="w-8 h-8 rounded-full bg-white border border-[#E2E8F0] flex items-center justify-center text-[10px] font-black text-[#475569] shrink-0">
                      VS
                    </div>

                    <div className="flex flex-col items-center min-w-0">
                      <div className={`flex items-center justify-center ${anySkinned ? 'py-2' : 'py-0.5'}`}>
                        {opponent ? (
                          <PlayerAvatar
                            userId={opponent.userId}
                            displayName={opponent.displayName}
                            avatarUrl={opponent.avatarUrl || opponent.photoUrl}
                            decorationUrl={oppDeco}
                            isOnline={Boolean(opponent.isOnline)}
                            presenceStatus={opponent.presenceStatus}
                            size="md"
                          />
                        ) : (
                          <div className="w-11 h-11 rounded-full bg-white border-[1.5px] border-dashed border-[#38BDF8] flex items-center justify-center text-[#0284C7]">
                            <Plus className="w-5 h-5" strokeWidth={2.2} />
                          </div>
                        )}
                      </div>
                      <span className={`text-[12px] font-black truncate max-w-full ${opponent ? 'text-[#0F172A]' : 'text-[#0284C7]'} ${anySkinned ? 'mt-1.5' : 'mt-1'}`}>
                        {opponent ? opponent.displayName : 'Open Seat'}
                      </span>
                      <span className="text-[10px] font-bold text-[#64748B]">
                        {opponent ? 'Joined' : 'Waiting'}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })()}

            {invitableFriends.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#64748B] px-0.5">
                  Friends ({invitableFriends.length})
                </p>
                <div className="max-h-52 overflow-y-auto divide-y divide-[#F1F5F9] rounded-2xl border border-[#E2E8F0] bg-white">
                  {invitableFriends.map((f) => {
                    const sent = Boolean(invitedFriendIds[f.telegramId]);
                    const friendDeco = resolveEffectiveBundleAssets(
                      f.profileCardTheme,
                      f.cardSlots
                    )?.avatarDeco;
                    return (
                      <div
                        key={f.telegramId}
                        className="px-3 py-2.5 flex items-center justify-between gap-2.5"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-11 h-11 shrink-0 flex items-center justify-center">
                            <PlayerAvatar
                              userId={f.telegramId}
                              displayName={f.displayName}
                              avatarUrl={f.avatarUrl || f.photoUrl}
                              decorationUrl={friendDeco}
                              isOnline={f.isOnline}
                              presenceStatus={f.presenceStatus}
                              size="sm"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="text-[13px] font-black text-[#0F172A] truncate leading-tight">
                              {f.displayName}
                            </p>
                            <p className="text-[11px] font-medium text-[#64748B] leading-tight mt-0.5">
                              {f.presenceStatus === 'in_room'
                                ? 'In room · Bot message'
                                : f.presenceStatus === 'away'
                                ? 'Away · Bot message'
                                : f.isOnline
                                ? 'Online · Live popup'
                                : 'Offline · Bot message'}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={sent || invitingId === f.telegramId}
                          onClick={() => handleDirectRoomInvite(f)}
                          className={`h-8 px-3.5 rounded-full text-[11.5px] font-bold inline-flex items-center gap-1.5 shrink-0 border transition-colors active:scale-95 ${
                            sent
                              ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
                              : 'bg-[#0284C7] border-[#0284C7] text-white'
                          }`}
                        >
                          {sent ? <Check className="w-3.5 h-3.5" strokeWidth={2.5} /> : <Send className="w-3 h-3" />}
                          <span>{sent ? 'Sent' : invitingId === f.telegramId ? '...' : 'Invite'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-3.5 py-2.5 text-center">
                <p className="text-[11.5px] font-medium text-[#64748B]">
                  No other friends available right now — share your VS card directly in Telegram.
                </p>
              </div>
            )}

            <button
              type="button"
              disabled={sharingRoomCard}
              onClick={handleShareTelegram}
              className="w-full h-11 rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] text-[#0369A1] text-[13px] font-bold inline-flex items-center justify-center gap-2 transition-colors active:scale-[0.99] disabled:opacity-60"
            >
              <Share2 className="w-4 h-4" />
              <span>{sharingRoomCard ? 'Preparing VS Card...' : 'Share VS Card in Telegram'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
