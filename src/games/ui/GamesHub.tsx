// Premium GamesHub Shell (Revision 20A)
// Liquid Glass header stats (Tokens · XP · W-L), 2 tabs (Arena | Friends),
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
  normalizeRoomCode,
  prepareAndShareTelegramRoomInvite,
} from '../core/roomClient';
import { canConsumeDeepLink, type PendingDeepLink } from '../core/deepLinkRouter';
import { VoiceSessionProvider } from '../voice/VoiceSessionProvider';
import { ArenaTab } from './ArenaTab';
import { FriendsTab } from './FriendsTab';
import { TokenCoinEmblem, XpBoltEmblem } from './GameIcons';
import { GameStageShell } from './GameStageShell';
import { PlayerProfileModal } from './PlayerProfileModal';
import { SoloStageShell } from './SoloStageShell';
import type {
  FriendPresence,
  FriendRequestItem,
  GameManifest,
  GamePlayerIdentity,
  GameProfile,
  GameRoomRecord,
  PublicPlayerProfile,
} from '../core/types';

interface GamesHubProps {
  currentUser: GamePlayerIdentity;
  units: UnitModule[];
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
  onActiveRoomChange?: (roomCode: string | null) => void;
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
  currentUser,
  units,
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
  onActiveRoomChange,
  onSaveToSrs,
}: GamesHubProps) {
  const [section, setSection] = useState<'arena' | 'friends'>(openFriendsTab ? 'friends' : 'arena');
  const [profile, setProfile] = useState<GameProfile>(EMPTY_PROFILE);
  const [friends, setFriends] = useState<FriendPresence[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<FriendRequestItem[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<FriendRequestItem[]>([]);
  const [rooms, setRooms] = useState<GameRoomRecord[]>([]);
  const [activeRoom, setActiveRoom] = useState<GameRoomRecord | null>(null);
  const [soloSession, setSoloSession] = useState<{ game: GameManifest; seed: number } | null>(null);
  const [profileModalTarget, setProfileModalTarget] = useState<{
    userId: string;
    fromInviteCard: boolean;
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3000);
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
    onActiveRoomChange?.(activeRoom?.roomCode || null);
  }, [activeRoom?.roomCode, onActiveRoomChange]);

  const loadHub = useCallback(async () => {
    const res = await getGameFriendsAndRooms();
    setProfile(res.gameProfile);
    setFriends(res.friends);
    setRooms(res.rooms);
    const nextIncoming = res.incomingFriendRequests || [];
    setIncomingRequests(nextIncoming);
    setOutgoingRequests(res.outgoingFriendRequests || []);
    onPendingRequestsCountChange?.(nextIncoming.length);
  }, [onPendingRequestsCountChange]);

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

    onConsumeDeepLink?.(pendingDeepLink.key);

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
    onConsumeDeepLink,
    currentUser,
    loadHub,
    showNotice,
  ]);

  useEffect(() => {
    if (!pendingAcceptedRoom) return;
    setActiveRoom(pendingAcceptedRoom);
    onPendingAcceptedRoomHandled?.();
    loadHub();
  }, [pendingAcceptedRoom, onPendingAcceptedRoomHandled, loadHub]);

  useEffect(() => {
    if (!pendingRoomCode) return;
    let cancelled = false;
    joinGameRoom({ roomCode: pendingRoomCode, currentUser }).then((res) => {
      if (cancelled) return;
      onPendingRoomHandled?.();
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
  }, [pendingRoomCode, currentUser, onPendingRoomHandled, loadHub, showNotice]);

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
        ? rooms.find(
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

      const res = await createGameRoom({
        gameId: game.id,
        networkMode: game.networkMode,
        currentUser,
        config: initialConfig,
      });
      setRooms((prev) => [res.room, ...prev.filter((r) => r.roomCode !== res.room.roomCode)]);
      setActiveRoom(res.room);
      if (openPicker) {
        prepareAndShareTelegramRoomInvite(res.room, game.title).catch(() => {});
      }
    } finally {
      setBusy(false);
    }
  };

  const launchSoloGame = (game: GameManifest) => {
    if (!game.loader) return;
    haptics.tap('medium');
    setSoloSession({
      game,
      seed: Math.floor(Math.random() * 2147483640) + 1,
    });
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
    setRooms((prev) => prev.filter((r) => r.roomCode !== room.roomCode));
    await closeGameRoom(room.roomCode);
    showNotice(`Closed room ${room.roomCode}.`);
  };

  const handleInviteFriend = async (friend: FriendPresence) => {
    setBusy(true);
    haptics.tap('medium');
    try {
      const manifest = getGameManifest('arch-ping') || GAME_REGISTRY[0];
      const created = await createGameRoom({
        gameId: manifest.id,
        networkMode: manifest.networkMode,
        currentUser,
      });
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
      setRooms((prev) => [created.room, ...prev.filter((r) => r.roomCode !== created.room.roomCode)]);
      setActiveRoom(created.room);
    } finally {
      setBusy(false);
    }
  };

  const peerUserIds = useMemo(() => {
    if (!activeRoom) return [];
    return activeRoom.participants
      .map((p) => p.userId)
      .filter((id) => id !== currentUser.telegramId);
  }, [activeRoom, currentUser.telegramId]);

  const friendsTabBadge = incomingRequests.length > 0 ? `${friends.length} · ${incomingRequests.length} new` : `${friends.length}`;
  const tabs = [
    { id: 'arena' as const, label: 'Arena' },
    { id: 'friends' as const, label: `Friends (${friendsTabBadge})` },
  ];
  const activeIdx = section === 'arena' ? 0 : 1;

  return (
    <div className="max-w-3xl mx-auto px-4 pt-6 pb-nav-safe space-y-4">
      {/* Header + Liquid Glass Stats Pill */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <div className="min-w-0">
          <h1 className="text-[22px] font-black text-[#0F172A] tracking-tight leading-tight">
            Game Arena
          </h1>
          <p className="text-xs font-bold text-[#64748B] truncate">
            {profile.rankTier} Tier · {profile.wins}W–{profile.losses}L
          </p>
        </div>

        <div className="liquid-glass-bar px-3 py-1.5 flex items-center gap-2.5 shrink-0">
          <div className="relative z-10 flex items-center gap-1">
            <TokenCoinEmblem className="w-[18px] h-[18px]" />
            <span className="text-[13px] font-black text-[#0F172A] num-tabular">
              {profile.tokens}
            </span>
          </div>
          <div className="relative z-10 w-px h-4 bg-slate-900/10" aria-hidden="true" />
          <div className="relative z-10 flex items-center gap-1">
            <XpBoltEmblem className="w-[18px] h-[18px]" />
            <span className="text-[13px] font-black text-[#0284C7] num-tabular">
              {profile.arcadeXp}
            </span>
          </div>
        </div>
      </div>

      {/* Liquid Glass Segmented Switcher */}
      <div
        role="tablist"
        aria-label="Game Arena sections"
        className="liquid-glass-bar w-full grid grid-cols-2 p-1"
        style={{ ['--active-idx' as string]: activeIdx }}
      >
        <div
          aria-hidden="true"
          className="liquid-glass-lens pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/2)] z-[1]"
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
            }}
            className={`relative z-10 h-9 rounded-full text-xs whitespace-nowrap flex items-center justify-center liquid-glass-press-subtle num-tabular ${
              section === t.id ? 'font-extrabold text-[#0F172A]' : 'font-bold text-[#64748B]'
            }`}
          >
            {t.label}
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
          rooms={rooms}
          currentUserId={currentUser.telegramId}
          busyAction={busy}
          onQuickInvite={() => launchGame(getGameManifest('arch-ping') || GAME_REGISTRY[0], true)}
          onLaunchGame={(g) => launchGame(g, false)}
          onLaunchSolo={launchSoloGame}
          onJoinCode={handleJoinCode}
          onOpenRoom={setActiveRoom}
          onCloseRoom={handleCloseRoom}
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
          onInviteFriend={handleInviteFriend}
          onInspectPlayer={(uid) => setProfileModalTarget({ userId: uid, fromInviteCard: false })}
          onRefresh={loadHub}
          onNotice={showNotice}
        />
      )}

      {/* Public Friend Profile Modal (opened from deep-link friend_<ID> or tapping any friend/request) */}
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

      {/* 100% Local Solo Training (ZERO room creation, ZERO VoiceGlassDock) */}
      {soloSession && (
        <SoloStageShell
          game={soloSession.game}
          seed={soloSession.seed}
          currentUser={currentUser}
          units={units}
          onSaveToSrs={onSaveToSrs}
          onPracticeAgain={() =>
            setSoloSession({
              game: soloSession.game,
              seed: Math.floor(Math.random() * 2147483640) + 1,
            })
          }
          onChallengeFriend={() => {
            const gameToChallenge = soloSession.game;
            setSoloSession(null);
            launchGame(gameToChallenge, true);
          }}
          onClose={() => setSoloSession(null)}
        />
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
            onSaveToSrs={onSaveToSrs}
            onRoomUpdated={handleRoomUpdated}
            onFriendsChanged={loadHub}
            onProfileUpdated={setProfile}
            onRematch={(gameId, preserveConfig) => {
              setActiveRoom(null);
              launchGame(getGameManifest(gameId) || GAME_REGISTRY[0], false, preserveConfig);
            }}
            onHostCloseRoom={async (r) => {
              setActiveRoom(null);
              await handleCloseRoom(r);
              loadHub();
            }}
            onRoomTerminated={(reason) => {
              setActiveRoom(null);
              showNotice(reason);
              loadHub();
            }}
            onClose={() => {
              setActiveRoom(null);
              loadHub();
            }}
          />
        </VoiceSessionProvider>
      )}
    </div>
  );
}
