// Premium GamesHub Shell (Revision 20A)
// Liquid Glass compact header (Switcher -> Status Strip: Rank · Coins · XP), 2 tabs (Arena | Friends),
// and persistent VoiceSessionProvider wrapped above GameStageShell.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { UnitModule } from '../../types/ielts';
import { haptics } from '../../services/tgServerless';
import { GAME_REGISTRY, getGameManifest } from '../core/registry';
import { sendGameInvite } from '../core/inviteClient';
import {
  closeGameRoom,
  createGameRoom,
  getGameFriendsAndRooms,
  joinGameRoom,
  listGhostDuels,
  listOpenRooms,
  normalizeRoomCode,
  prepareAndShareTelegramRoomInvite,
  readGamesHubSwrCache,
  rematchGameRoom,
  type OpenRoomListingItem,
} from '../core/roomClient';
import { canConsumeDeepLink, type PendingDeepLink } from '../core/deepLinkRouter';
import { VoiceSessionProvider } from '../voice/VoiceSessionProvider';
import { ArenaTab } from './ArenaTab';
import { FriendsTab } from './FriendsTab';
import { GameStageShell } from './GameStageShell';
import { GhostDuelShell } from './GhostDuelShell';
import { GhostPickerView } from './GhostPickerView';
import { PlayerProfileModal } from './PlayerProfileModal';
import { RoomsTab } from './RoomsTab';
import { ZeroTicketWallModal } from '../../components/ZeroTicketWallModal';
import {
  fetchTicketWallet,
  mergeWalletPatchIntoCache,
  readTicketWalletCache,
  type RoomTier,
  type TicketWalletState,
} from '../../services/ticketClient';
import type {
  FriendPresence,
  FriendRequestItem,
  GameManifest,
  GamePlayerIdentity,
  GameProfile,
  GameRoomRecord,
  GhostTapeRecord,
  PublicPlayerProfile,
} from '../core/types';

interface GamesHubProps {
  isVisible?: boolean;
  currentUser: GamePlayerIdentity;
  units: UnitModule[];
  ticketWalletState?: TicketWalletState;
  onTicketWalletUpdated?: (next: TicketWalletState) => void;
  onOpenTicketShop?: () => void;
  pendingRoomCode?: string | null;
  pendingAcceptedRoom?: GameRoomRecord | null;
  pendingDeepLink?: PendingDeepLink | null;
  authReady?: boolean;
  splashDone?: boolean;
  consumedDeepLinks?: ReadonlySet<string>;
  openFriendsTab?: boolean;
  friendsRefreshNonce?: number;
  onPendingRoomHandled?: () => void;
  onPendingAcceptedRoomHandled?: () => void;
  onConsumeDeepLink?: (key: string) => void;
  onPendingRequestsCountChange?: (count: number) => void;
  onGameProfileChange?: (profile: GameProfile) => void;
  onActiveRoomChange?: (roomCode: string | null) => void;
  onMatchActiveChange?: (active: boolean) => void;
  onSaveToSrs: (entry: UnitModule['guidebookVocab'][number]) => void;
}

const EMPTY_PROFILE: GameProfile = {
  arcadeXp: 0,
  tokens: 0,
  rankTier: 'Bronze',
  wins: 0,
  losses: 0,
  draws: 0,
  winStreak: 0,
  bestWinStreak: 0,
  perGameRatings: {},
  updatedAt: 0,
};

export function GamesHub({
  isVisible = true,
  currentUser,
  units,
  ticketWalletState: ticketWalletProp,
  onTicketWalletUpdated,
  onOpenTicketShop,
  pendingRoomCode,
  pendingAcceptedRoom = null,
  pendingDeepLink = null,
  authReady = true,
  splashDone = true,
  consumedDeepLinks,
  openFriendsTab,
  friendsRefreshNonce = 0,
  onPendingRoomHandled,
  onPendingAcceptedRoomHandled,
  onConsumeDeepLink,
  onPendingRequestsCountChange,
  onGameProfileChange,
  onActiveRoomChange,
  onMatchActiveChange,
  onSaveToSrs,
}: GamesHubProps) {
  const [section, setSection] = useState<'arena' | 'rooms' | 'friends'>(
    openFriendsTab ? 'friends' : 'arena'
  );
  const initialSwr = useMemo(() => readGamesHubSwrCache(), []);
  const [profile, setProfile] = useState<GameProfile>(
    () => initialSwr?.gameProfile || EMPTY_PROFILE
  );
  const [friends, setFriends] = useState<FriendPresence[]>(() => initialSwr?.friends || []);
  const [incomingRequests, setIncomingRequests] = useState<FriendRequestItem[]>(
    () => initialSwr?.incomingFriendRequests || []
  );
  const [outgoingRequests, setOutgoingRequests] = useState<FriendRequestItem[]>(
    () => initialSwr?.outgoingFriendRequests || []
  );
  const [rooms, setRooms] = useState<GameRoomRecord[]>(() => initialSwr?.rooms || []);
  const [myOpenRoom, setMyOpenRoom] = useState<GameRoomRecord | null>(
    () => initialSwr?.myOpenRoom || null
  );
  const [friendOpenRooms, setFriendOpenRooms] = useState<OpenRoomListingItem[]>(
    () => initialSwr?.friendOpenRooms || []
  );
  const [loadingOpenRooms, setLoadingOpenRooms] = useState(false);
  const [activeRoom, setActiveRoom] = useState<GameRoomRecord | null>(null);
  const [ghostPickerOpen, setGhostPickerOpen] = useState(false);
  const [activeGhost, setActiveGhost] = useState<GhostTapeRecord | null>(null);
  const [ghostByOwnerId, setGhostByOwnerId] = useState<Map<string, GhostTapeRecord>>(new Map());
  const [profileModalTarget, setProfileModalTarget] = useState<{
    userId: string;
    fromInviteCard: boolean;
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmCloseTarget, setConfirmCloseTarget] = useState<GameRoomRecord | null>(null);
  const [terminatedMessage, setTerminatedMessage] = useState<string | null>(null);
  const [localWalletState, setLocalWalletState] = useState<TicketWalletState>(() =>
    ticketWalletProp || readTicketWalletCache()
  );
  const effectiveWalletState = ticketWalletProp || localWalletState;
  const applyWalletState = useCallback(
    (next: TicketWalletState) => {
      setLocalWalletState(next);
      onTicketWalletUpdated?.(next);
    },
    [onTicketWalletUpdated]
  );
  const [ticketWall, setTicketWall] = useState<{
    mode: 'silver_empty' | 'gold_required';
    reason?: string;
    pendingGame?: GameManifest;
  } | null>(null);
  const isMountedRef = useRef(true);
  const noticeTimerRef = useRef<number | null>(null);
  const onGameProfileChangeRef = useRef(onGameProfileChange);
  onGameProfileChangeRef.current = onGameProfileChange;
  const onActiveRoomChangeRef = useRef(onActiveRoomChange);
  onActiveRoomChangeRef.current = onActiveRoomChange;
  const onMatchActiveChangeRef = useRef(onMatchActiveChange);
  onMatchActiveChangeRef.current = onMatchActiveChange;
  const onPendingRequestsCountChangeRef = useRef(onPendingRequestsCountChange);
  onPendingRequestsCountChangeRef.current = onPendingRequestsCountChange;
  const onPendingRoomHandledRef = useRef(onPendingRoomHandled);
  onPendingRoomHandledRef.current = onPendingRoomHandled;
  const onPendingAcceptedRoomHandledRef = useRef(onPendingAcceptedRoomHandled);
  onPendingAcceptedRoomHandledRef.current = onPendingAcceptedRoomHandled;
  const onConsumeDeepLinkRef = useRef(onConsumeDeepLink);
  onConsumeDeepLinkRef.current = onConsumeDeepLink;

  const refreshOpenRooms = useCallback(async () => {
    setLoadingOpenRooms(true);
    try {
      const res = await listOpenRooms();
      if (!isMountedRef.current || !res.ok) return;
      setMyOpenRoom(res.myOpenRoom || null);
      setFriendOpenRooms(res.friendOpenRooms || []);
    } catch {
      // ignore transient poll failures
    } finally {
      if (isMountedRef.current) setLoadingOpenRooms(false);
    }
  }, []);

  useEffect(() => {
    onGameProfileChangeRef.current?.(profile);
  }, [profile]);

  useEffect(() => {
    isMountedRef.current = true;
    // Tab-scoped gentle background hydration (avoids SQLite write-lock burst on tab open!)
    if (!isVisible) return () => { isMountedRef.current = false; };
    const tRooms = window.setTimeout(() => {
      if (isMountedRef.current && isVisible) refreshOpenRooms();
    }, 1200);
    const tGhosts = window.setTimeout(() => {
      if (!isMountedRef.current || !isVisible) return;
      listGhostDuels()
        .then((res) => {
          if (!isMountedRef.current || !res.ok) return;
          const map = new Map<string, GhostTapeRecord>();
          for (const g of res.ghosts || []) {
            if (!g.isBuiltIn && g.ownerUserId && g.ownerUserId !== '0') {
              map.set(g.ownerUserId, g);
            }
          }
          setGhostByOwnerId(map);
        })
        .catch(() => {});
    }, 2000);
    return () => {
      window.clearTimeout(tRooms);
      window.clearTimeout(tGhosts);
      isMountedRef.current = false;
    };
  }, []);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setNotice(null);
    }, 3400);
  }, []);

  const handleRoomUpdated = useCallback((u: GameRoomRecord) => {
    setActiveRoom(u);
    setRooms((p) =>
      p.some((r) => r.roomCode === u.roomCode)
        ? p.map((r) => (r.roomCode === u.roomCode ? u : r))
        : [u, ...p]
    );
  }, []);

  useEffect(() => {
    onActiveRoomChangeRef.current?.(activeRoom?.roomCode || null);
  }, [activeRoom?.roomCode]);

  const isMatchActive = Boolean(activeRoom || activeGhost);
  useEffect(() => {
    onMatchActiveChangeRef.current?.(isMatchActive);
    return () => {
      onMatchActiveChangeRef.current?.(false);
    };
  }, [isMatchActive]);

  const loadHub = useCallback(async () => {
    const res = await getGameFriendsAndRooms();
    setProfile(res.gameProfile);
    setFriends(res.friends);
    setRooms(res.rooms);
    const nextIncoming = res.incomingFriendRequests || [];
    setIncomingRequests(nextIncoming);
    setOutgoingRequests(res.outgoingFriendRequests || []);
    onPendingRequestsCountChangeRef.current?.(nextIncoming.length);
  }, []);

  useEffect(() => {
    loadHub();
  }, [loadHub, friendsRefreshNonce]);

  useEffect(() => {
    if (openFriendsTab) {
      setSection('friends');
    }
  }, [openFriendsTab]);

  // Revision 23A — Deterministic Deep-Link Consumption Gate:
  // Consume(I) <=> AuthReady && SplashDone && TargetMounted && !Consumed(I.key)
  useEffect(() => {
    const consumed = consumedDeepLinks ?? new Set<string>();
    if (
      !canConsumeDeepLink({
        intent: pendingDeepLink,
        authReady,
        splashDone,
        targetMounted: true,
        consumedKeys: consumed,
      }) ||
      !pendingDeepLink
    ) {
      return;
    }

    onConsumeDeepLinkRef.current?.(pendingDeepLink.key);

    if (pendingDeepLink.kind === 'friend') {
      setSection('friends');
      setProfileModalTarget({
        userId: pendingDeepLink.value,
        fromInviteCard: true,
      });
      return;
    }

    if (pendingDeepLink.kind === 'friends') {
      setSection('friends');
      loadHub();
      return;
    }

    if (pendingDeepLink.kind === 'arena') {
      setSection('arena');
      return;
    }

    if (pendingDeepLink.kind === 'room') {
      const targetCode = pendingDeepLink.value;
      joinGameRoom({ roomCode: targetCode, currentUser }).then((res) => {
        if (!isMountedRef.current) return;
        if (res.room) {
          setActiveRoom(res.room);
          loadHub();
        } else {
          showNotice(res.error || `Room ${normalizeRoomCode(targetCode)} was not found or expired.`);
        }
      });
    }
  }, [
    pendingDeepLink,
    authReady,
    splashDone,
    consumedDeepLinks,
    currentUser,
    loadHub,
    showNotice,
  ]);

  useEffect(() => {
    if (!pendingAcceptedRoom) return;
    setActiveRoom(pendingAcceptedRoom);
    onPendingAcceptedRoomHandledRef.current?.();
    loadHub();
  }, [pendingAcceptedRoom, loadHub]);

  useEffect(() => {
    if (!pendingRoomCode) return;
    let cancelled = false;
    joinGameRoom({ roomCode: pendingRoomCode, currentUser }).then((res) => {
      if (cancelled) return;
      onPendingRoomHandledRef.current?.();
      if (res.room) {
        setActiveRoom(res.room);
        loadHub();
      } else {
        showNotice(res.error || `Room ${normalizeRoomCode(pendingRoomCode)} was not found or expired.`);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [pendingRoomCode, currentUser, loadHub, showNotice]);

  const launchGame = async (
    game: GameManifest,
    openPicker = false,
    initialConfig?: Record<string, unknown>
  ) => {
    if (busy || !game.loader) return;
    setBusy(true);
    haptics.tap('medium');
    try {
      // Reuse existing empty waiting room for the same game so stale rooms never pile up
      const reusable = !initialConfig
        ? myOpenRoom &&
          myOpenRoom.gameId === game.id &&
          myOpenRoom.status === 'waiting' &&
          myOpenRoom.hostUserId === currentUser.telegramId &&
          myOpenRoom.participants.length <= 1
          ? myOpenRoom
          : rooms.find(
              (r) =>
                r.gameId === game.id &&
                r.status === 'waiting' &&
                r.hostUserId === currentUser.telegramId &&
                r.participants.length <= 1
            )
        : undefined;
      if (reusable) {
        setActiveRoom(reusable);
        if (openPicker) {
          prepareAndShareTelegramRoomInvite(reusable, game.title).catch(() => {});
        }
        return;
      }

      const requestedTier = (initialConfig?.roomTier as RoomTier | undefined) || undefined;
      const soloOnly = Boolean(initialConfig?.soloOnly);
      const res = await createGameRoom({
        gameId: game.id,
        networkMode: game.networkMode,
        currentUser,
        roomTier: requestedTier,
        soloOnly,
        config: initialConfig,
      });
      if (res.wallet) {
        applyWalletState(mergeWalletPatchIntoCache(res.wallet));
      }
      if (!res.ok || !res.room) {
        if (res.errorCode === 'NO_SILVER_TICKETS') {
          setTicketWall({ mode: 'silver_empty', pendingGame: game });
          return;
        }
        if (res.errorCode === 'NO_GOLDEN_TICKETS') {
          setTicketWall({
            mode: 'gold_required',
            reason: 'Unlock a Golden Ticket to open a Golden room (2–4 players, 6 rounds, Pro & all accents).',
            pendingGame: game,
          });
          return;
        }
        showNotice(res.error || 'Please finish or close your active room first.');
        return;
      }
      setRooms((prev) => [res.room!, ...prev.filter((r) => r.roomCode !== res.room!.roomCode)]);
      setActiveRoom(res.room);
      if (openPicker) {
        prepareAndShareTelegramRoomInvite(res.room, game.title).catch(() => {});
      }
    } finally {
      setBusy(false);
    }
  };

  const handleJoinCode = async (code: string) => {
    setBusy(true);
    haptics.tap('medium');
    try {
      const res = await joinGameRoom({ roomCode: code, currentUser });
      if (res.room) {
        setActiveRoom(res.room);
        loadHub();
      } else {
        showNotice(res.error || `Room ${code} was not found or expired.`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCloseRoom = async (room: GameRoomRecord) => {
    haptics.tap('light');
    const isHostUser = room.hostUserId === currentUser.telegramId;
    setRooms((prev) => prev.filter((r) => r.roomCode !== room.roomCode));
    if (myOpenRoom?.roomCode === room.roomCode) setMyOpenRoom(null);
    const res = await closeGameRoom(room.roomCode);
    if (res.wallet) {
      applyWalletState(mergeWalletPatchIntoCache(res.wallet));
    }
    if (res.ticketRefunded) {
      haptics.success();
      showNotice(res.refundMessage || 'Ticket refunded — match did not start.');
    } else if (isHostUser || res.status === 'closed') {
      showNotice(`Room ${room.roomCode} has been closed and cleared.`);
    } else if (res.status === 'paused') {
      showNotice(`You left room ${room.roomCode}. Match paused.`);
    } else {
      showNotice(`You left room ${room.roomCode}.`);
    }
    refreshOpenRooms();
  };

  const handleInviteFriend = async (friend: FriendPresence) => {
    setBusy(true);
    haptics.tap('medium');
    try {
      const manifest = getGameManifest('vox-duel') || GAME_REGISTRY[0];
      const created = await createGameRoom({
        gameId: manifest.id,
        networkMode: manifest.networkMode,
        currentUser,
      });
      if (!created.ok || !created.room) {
        showNotice(created.error || 'Could not open a room right now.');
        return;
      }
      const sent = await sendGameInvite({
        hostUserId: currentUser.telegramId,
        targetUserId: friend.telegramId,
        roomCode: created.room.roomCode,
        gameId: manifest.id,
      });
      if (sent.ok) {
        if (sent.deliveryStatus === 'bot_dm_failed') {
          showNotice(`${friend.displayName} hasn't started the bot — open the room to share the VS card.`);
        } else if (sent.deliveryStatus === 'bot_dm_sent') {
          showNotice(`Telegram invite card sent to ${friend.displayName}.`);
        } else {
          showNotice(`Live popup sent to ${friend.displayName}.`);
        }
      } else {
        showNotice(sent.error || 'Please wait a moment before sending another invite.');
      }
      setRooms((prev) => [created.room!, ...prev.filter((r) => r.roomCode !== created.room!.roomCode)]);
      setActiveRoom(created.room);
    } finally {
      setBusy(false);
    }
  };

  const peerUserIds = useMemo(() => {
    if (!activeRoom || activeRoom.gameId === 'echo-arena') return [];
    return activeRoom.participants
      .map((p) => p.userId)
      .filter((id) => id !== currentUser.telegramId);
  }, [activeRoom, currentUser.telegramId]);

  const openRoomsBadgeCount = (myOpenRoom ? 1 : 0) + friendOpenRooms.length;
  const friendsTabBadge =
    incomingRequests.length > 0 ? `${friends.length} · ${incomingRequests.length}` : `${friends.length}`;
  const tabs = [
    { id: 'arena' as const, label: 'Arena' },
    { id: 'rooms' as const, label: openRoomsBadgeCount > 0 ? `Rooms (${openRoomsBadgeCount})` : 'Rooms' },
    { id: 'friends' as const, label: `Friends (${friendsTabBadge})` },
  ];
  const activeIdx = section === 'arena' ? 0 : section === 'rooms' ? 1 : 2;

  return (
    <div
      className={activeRoom ? '' : 'max-w-3xl mx-auto px-4 pt-1.5 space-y-2.5'}
      style={activeRoom ? undefined : { paddingBottom: 'calc(7rem + env(safe-area-inset-bottom, 0px))' }}
    >
      {!activeRoom && (
        <>
          {/* 3-Tab Liquid Glass Segmented Switcher [ Arena | Rooms | Friends ] */}
      <div
        role="tablist"
        aria-label="Game sections"
        className="liquid-glass-bar w-full grid grid-cols-3 p-1"
        style={{ ['--active-idx' as string]: activeIdx }}
      >
        <div
          aria-hidden="true"
          className="liquid-glass-lens pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/3)] z-[1]"
          style={{ transform: 'translateX(calc(var(--active-idx) * 100%))' }}
        />
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={section === t.id}
            onClick={() => {
              haptics.select();
              setSection(t.id);
              if (t.id === 'rooms') refreshOpenRooms();
            }}
            className={`relative z-10 h-9 rounded-full text-[11.5px] whitespace-nowrap flex items-center justify-center gap-1.5 liquid-glass-press-subtle num-tabular ${
              section === t.id ? 'font-extrabold text-[#0F172A]' : 'font-bold text-[#64748B]'
            }`}
          >
            <span>{t.label}</span>
            {t.id === 'rooms' && openRoomsBadgeCount > 0 && (
              <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] shrink-0" />
            )}
          </button>
        ))}
      </div>

      {notice && (
        <div className="rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] px-3.5 py-2.5 text-xs font-extrabold text-[#0369A1]">
          {notice}
        </div>
      )}

      {section === 'arena' ? (
        <ArenaTab
          busyAction={busy}
          ticketWallet={effectiveWalletState.wallet}
          onOpenTicketShop={onOpenTicketShop}
          onLaunchGame={(g) => launchGame(g, false)}
          onOpenGhostPicker={() => {
            haptics.tap('light');
            setGhostPickerOpen(true);
          }}
        />
      ) : section === 'rooms' ? (
        <RoomsTab
          currentUserId={currentUser.telegramId}
          myOpenRoom={myOpenRoom}
          friendOpenRooms={friendOpenRooms}
          loadingRooms={loadingOpenRooms}
          busyAction={busy}
          onRefresh={refreshOpenRooms}
          onJoinCode={handleJoinCode}
          onOpenRoom={setActiveRoom}
          onCloseRoom={(r) => {
            haptics.tap('light');
            setConfirmCloseTarget(r);
          }}
          onCreateRoom={() =>
            launchGame(getGameManifest('vox-duel') || GAME_REGISTRY[0], false)
          }
          onNotice={showNotice}
        />
      ) : (
        <FriendsTab
          currentUser={currentUser}
          friends={friends}
          incomingRequests={incomingRequests}
          outgoingRequests={outgoingRequests}
          profile={profile}
          busyAction={busy}
          ghostByOwnerId={ghostByOwnerId}
          onChallengeGhost={(ghost) => {
            haptics.tap('medium');
            setActiveGhost(ghost);
          }}
          onInviteFriend={handleInviteFriend}
          onInspectPlayer={(uid) => setProfileModalTarget({ userId: uid, fromInviteCard: false })}
          onRefresh={loadHub}
          onNotice={showNotice}
        />
      )}

      {/* Public Friend Profile Modal (opened from deep-link friend_<ID> or tapping any friend/request) */}
        </>
      )}
      <PlayerProfileModal
        targetUserId={profileModalTarget?.userId ?? null}
        fromInviteCard={Boolean(profileModalTarget?.fromInviteCard)}
        onClose={() => setProfileModalTarget(null)}
        onChallengeFriend={(targetProfile: PublicPlayerProfile) => {
          setProfileModalTarget(null);
          handleInviteFriend({
            telegramId: targetProfile.userId,
            displayName: targetProfile.displayName,
            username: targetProfile.username,
            avatarUrl: targetProfile.avatarUrl,
            photoUrl: targetProfile.avatarUrl,
            source: 'friend_request',
            matchesPlayed: 0,
            lastPlayedAt: 0,
            createdAt: targetProfile.memberSince,
            arcadeXp: targetProfile.arcadeXp,
            tokens: targetProfile.tokens,
            rankTier: targetProfile.rankTier,
            wins: targetProfile.wins,
            losses: targetProfile.losses,
            lastSeenAt: Date.now(),
            isOnline: targetProfile.isOnline,
            inRoomCode: targetProfile.inRoomCode,
          });
        }}
        onRelationshipChanged={loadHub}
        onNotice={showNotice}
      />

      {/* Phase B.2: Ghost Duel Picker + Isolated Shell (ZERO WebRTC, ZERO VoiceGlassDock) */}
      <GhostPickerView
        isOpen={ghostPickerOpen}
        onSelectGhost={(ghost) => {
          setGhostPickerOpen(false);
          setActiveGhost(ghost);
        }}
        onClose={() => setGhostPickerOpen(false)}
      />
      {activeGhost && (
        <GhostDuelShell
          ghost={activeGhost}
          currentUser={currentUser}
          onProfileUpdated={(nextProfile) => setProfile(nextProfile)}
          onRematchGhost={() => {
            const g = { ...activeGhost };
            setActiveGhost(null);
            window.setTimeout(() => setActiveGhost(g), 30);
          }}
          onClose={() => {
            setActiveGhost(null);
            loadHub();
          }}
        />
      )}

      {/* RoomsTab Close/Leave Confirmation Modal (Rev 48 Tranche 2) */}
      {confirmCloseTarget && (() => {
        const isHostClosing = confirmCloseTarget.hostUserId === currentUser.telegramId;
        return (
          <div
            className="fixed inset-0 z-[75] bg-slate-900/35 flex items-center justify-center p-5"
            role="alertdialog"
            aria-modal="true"
            aria-label={isHostClosing ? 'Confirm close room' : 'Confirm leave room'}
            onClick={() => setConfirmCloseTarget(null)}
          >
            <div
              className="spring-pop w-full max-w-[320px] rounded-[28px] overflow-hidden bg-white border border-[#E2E8F0] shadow-[0_24px_60px_rgba(15,23,42,0.18)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 pt-5 pb-4 text-center space-y-2">
                <h3 className="text-[16px] font-black text-[#0F172A] tracking-tight">
                  {isHostClosing
                    ? `Close room ${confirmCloseTarget.roomCode}?`
                    : `Leave room ${confirmCloseTarget.roomCode}?`}
                </h3>
                <p className="text-[12px] font-medium text-[#64748B] leading-relaxed">
                  {isHostClosing
                    ? 'Closing this room will end the session and remove all players inside.'
                    : 'Leaving will remove your seat and pause the match if it is in progress.'}
                </p>
              </div>
              <div className="grid grid-cols-2 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setConfirmCloseTarget(null)}
                  className="h-[50px] text-[14px] font-semibold text-[#475569] border-r border-[#E2E8F0] active:bg-[#F8FAFC]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = confirmCloseTarget;
                    setConfirmCloseTarget(null);
                    handleCloseRoom(target);
                  }}
                  className={`h-[50px] text-[14px] font-black ${
                    isHostClosing
                      ? 'text-[#DC2626] active:bg-[#FEF2F2]'
                      : 'text-[#B45309] active:bg-[#FFFBEB]'
                  }`}
                >
                  {isHostClosing ? 'Close Room' : 'Leave Room'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Host-Closed / Room Terminated Notification Modal (Rev 48 Tranche 2) */}
      {terminatedMessage && (
        <div
          className="fixed inset-0 z-[75] bg-slate-900/35 flex items-center justify-center p-5"
          role="alertdialog"
          aria-modal="true"
          aria-label="Room closed notification"
          onClick={() => setTerminatedMessage(null)}
        >
          <div
            className="spring-pop w-full max-w-[312px] rounded-[28px] overflow-hidden bg-white border border-[#E2E8F0] shadow-[0_24px_60px_rgba(15,23,42,0.18)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 pt-5 pb-4 text-center space-y-2">
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#FEF2F2] border border-[#FECACA] text-[10px] font-extrabold uppercase tracking-wider text-[#B91C1C]">
                Room Closed
              </span>
              <h3 className="text-[16px] font-black text-[#0F172A] tracking-tight">
                Session Ended
              </h3>
              <p className="text-[12px] font-medium text-[#64748B] leading-relaxed">
                {terminatedMessage}
              </p>
            </div>
            <div className="border-t border-[#E2E8F0]">
              <button
                type="button"
                onClick={() => {
                  haptics.tap('light');
                  setTerminatedMessage(null);
                }}
                className="w-full h-[50px] text-[14.5px] font-black text-[#0284C7] active:bg-[#F0F9FF]"
              >
                Got It
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VoiceSessionProvider mounted ABOVE GameStageShell so audio stays live continuously */}
      {activeRoom && (
        <VoiceSessionProvider
          roomCode={activeRoom.roomCode}
          currentUserId={currentUser.telegramId}
          peerUserIds={peerUserIds}
        >
          <GameStageShell
            room={activeRoom}
            currentUser={currentUser}
            friends={friends}
            incomingFriendRequests={incomingRequests}
            outgoingFriendRequests={outgoingRequests}
            units={units}
            ticketWallet={effectiveWalletState.wallet}
            onWalletPatched={(w) => applyWalletState(mergeWalletPatchIntoCache(w))}
            onRequestTicketWall={(mode, reason) => {
              if (mode === 'gold_required' && onOpenTicketShop) {
                onOpenTicketShop();
              } else {
                setTicketWall({ mode, reason });
              }
            }}
            onSaveToSrs={onSaveToSrs}
            onRoomUpdated={handleRoomUpdated}
            onFriendsChanged={loadHub}
            onProfileUpdated={setProfile}
            onRematch={async (gameId, preserveConfig) => {
              const prevRoom = activeRoom;
              const prevOpp = prevRoom?.participants.find(
                (p) => p.userId !== currentUser.telegramId
              );
              const manifest = getGameManifest(gameId) || GAME_REGISTRY[0];
              setActiveRoom(null);
              if (prevRoom && prevOpp) {
                setBusy(true);
                try {
                  const res = await rematchGameRoom({
                    oldRoomCode: prevRoom.roomCode,
                    gameId: manifest.id,
                    opponentUserId: prevOpp.userId,
                    networkMode: manifest.networkMode,
                    currentUser,
                    config: preserveConfig,
                  });
                  if (!res.ok || !res.room) {
                    showNotice('Could not start rematch room right now.');
                    return;
                  }
                  setRooms((prev) => [
                    res.room!,
                    ...prev.filter((r) => r.roomCode !== res.room!.roomCode),
                  ]);
                  setActiveRoom(res.room);
                  if (res.joinedExisting) {
                    showNotice(`Joined ${prevOpp.displayName}'s rematch room!`);
                  } else if (res.deliveryStatus === 'bot_dm_sent') {
                    showNotice(`Rematch invite card sent to ${prevOpp.displayName}.`);
                  } else if (res.deliveryStatus === 'in_app_queued') {
                    showNotice(`Live rematch invite sent to ${prevOpp.displayName}.`);
                  }
                } finally {
                  setBusy(false);
                }
                return;
              }
              launchGame(manifest, false, preserveConfig);
            }}
            onHostCloseRoom={async (r) => {
              setActiveRoom(null);
              await handleCloseRoom(r);
              loadHub();
            }}
            onRoomTerminated={(reason) => {
              setActiveRoom(null);
              setTerminatedMessage(reason || 'The host closed this room.');
              loadHub();
            }}
            onClose={() => {
              setActiveRoom(null);
              loadHub();
              fetchTicketWallet().then(applyWalletState).catch(() => {});
            }}
          />
        </VoiceSessionProvider>
      )}

      <ZeroTicketWallModal
        mode={ticketWall?.mode ?? null}
        reasonLabel={ticketWall?.reason}
        userId={currentUser.telegramId}
        walletState={effectiveWalletState}
        onWalletUpdated={applyWalletState}
        onUseGoldenTicket={
          ticketWall?.pendingGame
            ? () => {
                const g = ticketWall.pendingGame!;
                setTicketWall(null);
                launchGame(g, false, { roomTier: 'gold' });
              }
            : undefined
        }
        onPlaySoloFree={
          ticketWall?.pendingGame
            ? () => {
                const g = ticketWall.pendingGame!;
                setTicketWall(null);
                launchGame(g, false, { soloOnly: true, soloPractice: true, roomTier: 'silver' });
              }
            : undefined
        }
        onOpenFullShop={() => {
          setTicketWall(null);
          onOpenTicketShop?.();
        }}
        onClose={() => setTicketWall(null)}
      />
    </div>
  );
}
