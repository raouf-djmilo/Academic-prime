// Isolated Fullscreen Game Stage Shell (Revision 20C)
// - Solid frosted header (zero text bleed behind X button)
// - In-Room Invite Sheet: sends direct dual-channel Room Invites (InviteGlassModal popup + Bot DM)
//   to accepted friends OR shares a native Telegram Mini App deep link (t.me/premium_academic_bot?startapp=room_CODE)
// - Persistent VoiceGlassDock across Lobby -> Playing -> Summary
import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { BookmarkPlus, Check, Copy, Plus, RotateCcw, Send, Share2, X } from 'lucide-react';
import type { UnitModule } from '../../types/ielts';
import { haptics } from '../../services/tgServerless';
import { useTelegramBackButton } from '../../lib/telegramNative';
import { LazyErrorBoundary, LazyLoadingFallback } from '../../components/LazyErrorBoundary';
import { formatSkillBadgeLabel, getGameManifest } from '../core/registry';
import { sendGameInvite } from '../core/inviteClient';
import {
  buildGameHostSdk,
  getGameRoom,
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

interface GameStageShellProps {
  room: GameRoomRecord;
  currentUser: GamePlayerIdentity;
  friends?: FriendPresence[];
  incomingFriendRequests?: FriendRequestItem[];
  outgoingFriendRequests?: FriendRequestItem[];
  units: UnitModule[];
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
  const [invitedFriendIds, setInvitedFriendIds] = useState<Record<string, boolean>>({});
  const [invitingId, setInvitingId] = useState<string | null>(null);
  const [busyLobbyAction, setBusyLobbyAction] = useState(false);
  const [sharingRoomCard, setSharingRoomCard] = useState(false);
  const [inspectPlayerId, setInspectPlayerId] = useState<string | null>(null);
  const [sentFriendRequestIds, setSentFriendRequestIds] = useState<Record<string, boolean>>({});
  const [configNotice, setConfigNotice] = useState<string | null>(null);
  const [changedConfigFields, setChangedConfigFields] = useState<
    Array<'totalRounds' | 'roleMode' | 'paceMode'>
  >([]);
  const [guestNeedsReconfirm, setGuestNeedsReconfirm] = useState(false);
  const [soloPracticeActive, setSoloPracticeActive] = useState(false);
  const lastConfigVersionRef = useRef<number>(Math.max(1, Number(initialRoom.config?.configVersion || 1)));
  const lastSeenConfigRef = useRef<Record<string, unknown>>({ ...(initialRoom.config || {}) });
  const lastConfirmedRoomConfigRef = useRef<Record<string, unknown>>({ ...(initialRoom.config || {}) });
  const configDebounceRef = useRef<number | null>(null);
  const pendingConfigPatchRef = useRef<{
    totalRounds?: VoxTotalRounds;
    roleMode?: VoxRoleMode;
    paceMode?: VoxPaceMode;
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

  const manifest = getGameManifest(room.gameId);
  useTelegramBackButton(true, () => {
    if (inviteSheetOpen) {
      setInviteSheetOpen(false);
      return;
    }
    onCloseRef.current();
  });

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
          res.errorCode === 'ROOM_NOT_FOUND' ||
          res.room?.status === 'closed'
        ) {
          onRoomTerminatedRef.current?.('Host closed the room.');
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
            const changed: Array<'totalRounds' | 'roleMode' | 'paceMode'> = [];
            if (Number(prevCfg.totalRounds || 2) !== Number(nextCfg.totalRounds || 2)) {
              changed.push('totalRounds');
            }
            if (String(prevCfg.roleMode || 'one_by_one') !== String(nextCfg.roleMode || 'one_by_one')) {
              changed.push('roleMode');
            }
            if (String(prevCfg.paceMode || 'classic') !== String(nextCfg.paceMode || 'classic')) {
              changed.push('paceMode');
            }
            lastConfigVersionRef.current = nextVer;
            lastSeenConfigRef.current = { ...nextCfg };
            const hostRow = res.room.participants.find((p) => p.userId === res.room!.hostUserId);
            const hostName = hostRow?.displayName || 'Host';
            const roundsNum = Number(nextCfg.totalRounds || 2);
            const roleLabel =
              String(nextCfg.roleMode || 'one_by_one') === 'random' ? 'Random' : '1-by-1 Swap';
            const paceLabel =
              String(nextCfg.paceMode || 'classic') === 'blitz' ? 'Blitz' : 'Classic';
            const summaryParts = [`${roundsNum} ${roundsNum === 1 ? 'Round' : 'Rounds'}`, roleLabel];
            if (changed.includes('paceMode')) summaryParts.push(paceLabel);
            setConfigNotice(`${hostName} changed setup to ${summaryParts.join(' · ')}`);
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
          } else if (isHostUser && configDebounceRef.current === null) {
            lastConfirmedRoomConfigRef.current = { ...nextCfg };
            lastConfigVersionRef.current = nextVer;
            lastSeenConfigRef.current = { ...nextCfg };
          }
          // Avoid overwriting host optimistic state while a 220ms debounced write is pending
          if (isHostUser && configDebounceRef.current !== null) {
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
    const timer = window.setInterval(poll, 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [phase, room.roomCode, room.status, currentUser.telegramId]);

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
        onSaveToSrs,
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
          const preserved = {
            totalRounds: room.config?.totalRounds,
            roleMode: room.config?.roleMode,
            paceMode: room.config?.paceMode,
          };
          onRematchRef.current(room.gameId, preserved);
        },
        onExit: () => onCloseRef.current(),
      }),
    [
      currentUser.telegramId,
      room.roomCode,
      room.seed,
      room.config?.configVersion,
      room.config?.totalRounds,
      room.config?.roleMode,
      room.config?.paceMode,
      manifest?.networkMode,
      units,
      onSaveToSrs,
    ]
  );

  useEffect(() => {
    return () => {
      sdk.audio.stopAll();
      const fns = cleanupFnsRef.current.splice(0);
      for (const fn of fns) {
        try {
          fn();
        } catch {
          // ignore cartridge cleanup error
        }
      }
    };
  }, [sdk]);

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
      <header className="relative z-10 pt-safe px-4 h-[56px] bg-white/95 backdrop-blur-md border-b border-[#E2E8F0] flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            haptics.tap('light');
            sdk.audio.stopAll();
            onClose();
          }}
          className="liquid-glass-bar liquid-glass-circle liquid-glass-press w-[36px] h-[36px] flex items-center justify-center text-[#334155]"
          aria-label="Leave match room"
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

      <div className="flex-1 overflow-y-auto px-4 py-3 flex flex-col">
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
                hasPlayableCartridge={Boolean(LazyCartridge)}
                shareHint={shareHint}
                busyLobbyAction={busyLobbyAction}
                configNotice={configNotice}
                changedConfigFields={changedConfigFields}
                guestNeedsReconfirm={guestNeedsReconfirm}
                opponentFriendState={opponentFriendState}
                onInspectPlayer={(uid) => {
                  haptics.tap('light');
                  setInspectPlayerId(uid);
                }}
                onUpdateConfig={(patch) => {
                  haptics.tap('light');
                  // Optimistic immediate UI update for rapid Host taps (2 -> 4 -> 6)
                  pendingConfigPatchRef.current = {
                    ...pendingConfigPatchRef.current,
                    ...patch,
                  };
                  setRoom((prev) => ({
                    ...prev,
                    config: {
                      ...(prev.config || {}),
                      ...patch,
                    },
                  }));
                  if (configDebounceRef.current !== null) {
                    window.clearTimeout(configDebounceRef.current);
                  }
                  configDebounceRef.current = window.setTimeout(async () => {
                    const mergedPatch = { ...pendingConfigPatchRef.current };
                    pendingConfigPatchRef.current = {};
                    configDebounceRef.current = null;
                    setBusyLobbyAction(true);
                    try {
                      const res = await updateRoomConfig({
                        roomCode: room.roomCode,
                        currentUserId: currentUser.telegramId,
                        ...mergedPatch,
                      });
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
                      } else {
                        // Roll back cleanly to last confirmed server config
                        const rollbackCfg = { ...lastConfirmedRoomConfigRef.current };
                        setRoom((prev) => ({ ...prev, config: rollbackCfg }));
                        if (res.error) flashHint(res.error);
                        else flashHint('Could not save match settings — reverted.');
                      }
                    } catch {
                      const rollbackCfg = { ...lastConfirmedRoomConfigRef.current };
                      setRoom((prev) => ({ ...prev, config: rollbackCfg }));
                      flashHint('Network error — match settings reverted.');
                    } finally {
                      setBusyLobbyAction(false);
                    }
                  }, 220);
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
                  setBusyLobbyAction(true);
                  haptics.tap('medium');
                  try {
                    const res = await startGameRoom({
                      roomCode: room.roomCode,
                      soloMode,
                    });
                    if (res.ok && res.room) {
                      setSoloPracticeActive(Boolean(soloMode));
                      setRoom(res.room);
                      onRoomUpdatedRef.current(res.room);
                      setPhase('playing');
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
                  {matchSettled
                    ? effectiveWinner === currentUser.telegramId
                      ? 'Victory'
                      : effectiveWinner === null
                      ? 'Draw Match'
                      : 'Match Complete'
                    : 'Round Submitted'}
                </h2>
                <p className="text-xs font-bold text-[#64748B]">
                  {matchSettled
                    ? 'Both players finished. Your Tokens and Arena XP have been updated.'
                    : opponent
                    ? `Waiting for ${opponent.displayName} to finish their turn.`
                    : 'Share the room link or wait for your friend to finish their turn.'}
                </p>
                {matchSettled && opponent && myResult && (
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

      {/* Persistent Continuous Minimal Liquid Glass Voice Pill (hidden completely in Solo Training) */}
      {!isSoloPractice && (
        <VoiceGlassDock
          peerNames={peerNames}
          currentUserId={currentUser.telegramId}
          participants={room.participants.map((p) => ({
            userId: p.userId,
            displayName: p.displayName,
            avatarUrl: p.avatarUrl || p.photoUrl,
            isOnline: Boolean(p.isOnline),
            presenceStatus: p.presenceStatus,
          }))}
        />
      )}

      {/* Public Player Profile Modal (opens over Lobby without disconnecting WebRTC voice) */}
      <PlayerProfileModal
        targetUserId={inspectPlayerId}
        fromInviteCard={false}
        onClose={() => setInspectPlayerId(null)}
        onRelationshipChanged={() => onFriendsChanged?.()}
        onNotice={flashHint}
      />

      {/* In-Room Friend Invite Sheet (sends dual-channel Room Invite popup OR Telegram Mini App deep link) */}
      {inviteSheetOpen && (
        <div
          className="fixed inset-0 z-[60] bg-slate-900/35 backdrop-blur-[4px] flex items-end justify-center p-3 pb-safe"
          role="dialog"
          aria-modal="true"
          aria-label="Invite friend to room"
          onClick={() => setInviteSheetOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-white border border-[#E2E8F0] shadow-[0_20px_50px_rgba(15,23,42,0.22)] p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black text-[#0F172A]">Invite to Room {room.roomCode}</h3>
                <p className="text-[11px] font-bold text-[#64748B]">
                  Online friends receive a live popup inside the app.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInviteSheetOpen(false)}
                className="w-8 h-8 rounded-full bg-[#F1F5F9] text-[#475569] flex items-center justify-center"
                aria-label="Close invite picker"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Native React VS Preview Card with real Telegram PlayerAvatars */}
            {(() => {
              const hostP =
                room.participants.find((p) => p.role === 'host') ||
                room.participants.find((p) => p.userId === room.hostUserId) ||
                room.participants[0];
              return (
                <div className="w-full rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-black text-[#0F172A] truncate">
                      {manifest?.title || 'Premium Academic Match'}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-[#0F172A] text-white text-[10.5px] font-black tracking-widest num-tabular shrink-0">
                      {room.roomCode}
                    </span>
                  </div>
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 pt-0.5">
                    <div className="flex flex-col items-center gap-1 min-w-0">
                      <PlayerAvatar
                        userId={hostP?.userId || currentUser.telegramId}
                        displayName={hostP?.displayName || currentUser.displayName}
                        avatarUrl={hostP?.avatarUrl || hostP?.photoUrl || currentUser.photoUrl}
                        isOnline={true}
                        presenceStatus={hostP?.presenceStatus || 'in_room'}
                        size="md"
                      />
                      <span className="text-[11px] font-black text-[#0F172A] truncate max-w-full">
                        {hostP?.displayName || currentUser.displayName}
                      </span>
                    </div>
                    <div className="w-7 h-7 rounded-full bg-white border border-[#CBD5E1] flex items-center justify-center text-[10px] font-black text-[#334155] shrink-0">
                      VS
                    </div>
                    <div className="flex flex-col items-center gap-1 min-w-0">
                      {opponent ? (
                        <>
                          <PlayerAvatar
                            userId={opponent.userId}
                            displayName={opponent.displayName}
                            avatarUrl={opponent.avatarUrl || opponent.photoUrl}
                            isOnline={Boolean(opponent.isOnline)}
                            presenceStatus={opponent.presenceStatus}
                            size="md"
                          />
                          <span className="text-[11px] font-black text-[#0F172A] truncate max-w-full">
                            {opponent.displayName}
                          </span>
                        </>
                      ) : (
                        <>
                          <div className="w-11 h-11 rounded-full bg-[#E0F2FE] border-2 border-dashed border-[#38BDF8] flex items-center justify-center text-[#0284C7]">
                            <Plus className="w-5 h-5" strokeWidth={2.5} />
                          </div>
                          <span className="text-[11px] font-extrabold text-[#0284C7]">
                            Open Seat
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}

            {invitableFriends.length > 0 && (
              <div className="max-h-52 overflow-y-auto space-y-2">
                {invitableFriends.map((f) => {
                  const sent = Boolean(invitedFriendIds[f.telegramId]);
                  return (
                    <div
                      key={f.telegramId}
                      className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-2.5 flex items-center justify-between gap-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <PlayerAvatar
                          userId={f.telegramId}
                          displayName={f.displayName}
                          avatarUrl={f.avatarUrl || f.photoUrl}
                          isOnline={f.isOnline}
                          presenceStatus={f.presenceStatus}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-black text-[#0F172A] truncate">
                            {f.displayName}
                          </p>
                          <p className="text-[10.5px] font-bold text-[#64748B]">
                            {f.presenceStatus === 'away'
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
                        className={`h-8 px-3 rounded-xl text-[11px] font-black inline-flex items-center gap-1 shrink-0 border ${
                          sent
                            ? 'bg-[#DCFCE7] border-[#86EFAC] text-[#15803D]'
                            : 'bg-[#0EA5E9] border-[#0284C7] text-white'
                        }`}
                      >
                        {sent ? <Check className="w-3 h-3" /> : <Send className="w-3 h-3" />}
                        <span>{sent ? 'Sent' : invitingId === f.telegramId ? '...' : 'Invite'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              disabled={sharingRoomCard}
              onClick={handleShareTelegram}
              className="tactile-25d tactile-25d-interactive w-full h-11 rounded-2xl bg-white border-[#CBD5E1] text-[#0369A1] text-xs font-black inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
              style={{ ['--lip-color' as string]: '#CBD5E1' }}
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
