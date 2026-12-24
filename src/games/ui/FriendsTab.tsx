// FriendsTab (Revision 22) — Airy, decluttered Friends experience:
// - Compact stats strip + single-row Match Alerts prompt (shrinks once enabled)
// - Clean Add Friend bar + Share Friend Card (2s anti-spam throttle)
// - Separate Pending Requests section (shown only when non-empty)
// - Smart online-first sorting for Accepted Friends (Online -> In Room -> Name)
import React, { useMemo, useRef, useState } from 'react';
import { AtSign, Check, Send, Share2, Swords, UserPlus, X } from 'lucide-react';
import { haptics } from '../../services/tgServerless';
import { requestTelegramWriteAccess } from '../core/inviteClient';
import {
  cancelFriendRequest,
  prepareAndShareTelegramFriendLink,
  respondToFriendRequest,
  sendFriendRequest,
} from '../core/roomClient';
import {
  FriendsShieldEmblem,
  NotifyBellEmblem,
  StreakFlameEmblem,
  TokenCoinEmblem,
  XpBoltEmblem,
} from './GameIcons';
import { PlayerAvatar } from './PlayerAvatar';
import type {
  FriendPresence,
  FriendRequestItem,
  GamePlayerIdentity,
  GameProfile,
} from '../core/types';

interface FriendsTabProps {
  currentUser: GamePlayerIdentity;
  friends: FriendPresence[];
  incomingRequests: FriendRequestItem[];
  outgoingRequests: FriendRequestItem[];
  profile: GameProfile;
  busyAction: boolean;
  onInviteFriend: (friend: FriendPresence) => void;
  onInspectPlayer?: (userId: string) => void;
  onRefresh: () => void;
  onNotice: (msg: string) => void;
}

const RANK_BADGE_STYLES: Record<string, string> = {
  Bronze: 'bg-[#FFF7ED] text-[#9A3412] border-[#FED7AA]',
  Silver: 'bg-[#F8FAFC] text-[#334155] border-[#CBD5E1]',
  Gold: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
  Platinum: 'bg-[#F0FDFA] text-[#0F766E] border-[#99F6E4]',
  Diamond: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]',
  Master: 'bg-[#FAF5FF] text-[#7E22CE] border-[#E9D5FF]',
};

export function FriendsTab({
  currentUser,
  friends,
  incomingRequests,
  outgoingRequests,
  profile,
  busyAction,
  onInviteFriend,
  onInspectPlayer,
  onRefresh,
  onNotice,
}: FriendsTabProps) {
  const [usernameInput, setUsernameInput] = useState('');
  const [writeGranted, setWriteGranted] = useState(false);
  const [reqBusyId, setReqBusyId] = useState<string | null>(null);
  const [sendingReq, setSendingReq] = useState(false);
  const [sharingFriendCard, setSharingFriendCard] = useState(false);
  const lastShareTsRef = useRef(0);

  const sortedFriends = useMemo(
    () =>
      friends.slice().sort((a, b) => {
        if (a.isOnline !== b.isOnline) return Number(b.isOnline) - Number(a.isOnline);
        if (Boolean(a.inRoomCode) !== Boolean(b.inRoomCode)) {
          return Number(Boolean(b.inRoomCode)) - Number(Boolean(a.inRoomCode));
        }
        return a.displayName.localeCompare(b.displayName);
      }),
    [friends]
  );

  const onlineCount = friends.filter((f) => f.isOnline).length;
  const pendingCount = incomingRequests.length + outgoingRequests.length;
  const hasRequests = pendingCount > 0;

  const handleEnableWriteAccess = async () => {
    haptics.tap('medium');
    const res = await requestTelegramWriteAccess();
    if (!res.supported) {
      onNotice('Alerts can be enabled inside the Telegram Mini App.');
      return;
    }
    if (res.granted) {
      setWriteGranted(true);
      haptics.success();
      onNotice('Instant game alerts enabled.');
    } else {
      onNotice('Alerts stayed off. You can still challenge friends inside the app.');
    }
  };

  const handleSendRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!usernameInput.trim() || sendingReq) return;
    setSendingReq(true);
    haptics.tap('light');
    try {
      const res = await sendFriendRequest({ username: usernameInput });
      if (res.ok) {
        setUsernameInput('');
        haptics.success();
        onNotice(res.message || 'Friend request sent.');
        onRefresh();
      } else {
        onNotice(res.error || 'Could not send friend request.');
      }
    } finally {
      setSendingReq(false);
    }
  };

  const handleShareFriendLink = async () => {
    const now = Date.now();
    if (sharingFriendCard || now - lastShareTsRef.current < 1800) return;
    lastShareTsRef.current = now;
    setSharingFriendCard(true);
    haptics.tap('medium');
    try {
      const res = await prepareAndShareTelegramFriendLink(currentUser);
      if (res.method === 'telegram_prepared') {
        if (res.sent) {
          haptics.success();
          onNotice('Profile Card shared in Telegram.');
        } else {
          onNotice('Share cancelled.');
        }
      } else if (res.method === 'telegram_prepared_failed') {
        onNotice(res.error || 'Could not prepare profile card right now.');
      } else {
        onNotice(
          res.method === 'clipboard'
            ? 'Friend link copied — paste it in Telegram.'
            : 'Pick a friend in Telegram to send your Friend Card.'
        );
      }
    } finally {
      setSharingFriendCard(false);
    }
  };

  const handleRespond = async (requestId: string, action: 'accept' | 'decline') => {
    setReqBusyId(requestId);
    haptics.tap('medium');
    try {
      const res = await respondToFriendRequest({ requestId, action });
      if (res.ok) {
        haptics.success();
        onNotice(action === 'accept' ? 'Friend request accepted.' : 'Friend request declined.');
        onRefresh();
      } else {
        onNotice(res.error || 'Could not update friend request.');
      }
    } finally {
      setReqBusyId(null);
    }
  };

  const handleCancelOutgoing = async (requestId: string) => {
    setReqBusyId(requestId);
    haptics.tap('light');
    try {
      const res = await cancelFriendRequest({ requestId });
      if (res.ok) {
        onNotice('Friend request cancelled.');
        onRefresh();
      } else {
        onNotice(res.error || 'Could not cancel friend request.');
      }
    } finally {
      setReqBusyId(null);
    }
  };

  return (
    <div className="space-y-4 pb-nav-safe">
      {/* Compact Stats Strip */}
      <section className="grid grid-cols-3 gap-2">
        <div className="tactile-25d rounded-2xl bg-white px-2.5 py-2 text-center">
          <p className="text-[9.5px] font-extrabold uppercase tracking-wider text-[#64748B]">
            Online
          </p>
          <p className="text-base font-black text-[#16A34A] num-tabular leading-tight mt-0.5">
            {onlineCount}
          </p>
        </div>
        <div className="tactile-25d rounded-2xl bg-white px-2.5 py-2 text-center">
          <p className="text-[9.5px] font-extrabold uppercase tracking-wider text-[#64748B]">
            Rank
          </p>
          <p className="text-sm font-black text-[#0F172A] leading-tight mt-1 truncate">
            {profile.rankTier}
          </p>
        </div>
        <div className="tactile-25d rounded-2xl bg-white px-2.5 py-2 text-center">
          <p className="text-[9.5px] font-extrabold uppercase tracking-wider text-[#64748B] inline-flex items-center justify-center gap-0.5 whitespace-nowrap">
            <StreakFlameEmblem className="w-3 h-3 shrink-0" />
            Streak
          </p>
          <p className="text-base font-black text-[#EA580C] num-tabular leading-tight mt-0.5">
            {profile.bestWinStreak}
          </p>
        </div>
      </section>

      {/* Add Friend + Pending Requests + Accepted Friends */}
      <section className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-[#64748B]">
            Accepted Friends ({friends.length})
          </h2>
          <button
            type="button"
            disabled={sharingFriendCard}
            onClick={handleShareFriendLink}
            className="h-7 px-2.5 rounded-full bg-[#F0F9FF] border border-[#BAE6FD] text-[#0369A1] text-[10.5px] font-black inline-flex items-center gap-1 shrink-0 disabled:opacity-60"
          >
            <Share2 className="w-3 h-3" />
            <span>{sharingFriendCard ? 'Preparing...' : 'Share Profile Card'}</span>
          </button>
        </div>

        {/* Clean Add Friend Bar */}
        <form onSubmit={handleSendRequest} className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <AtSign className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={usernameInput}
              onChange={(e) => setUsernameInput(e.target.value)}
              placeholder="Add friend by @username"
              className="w-full h-10 pl-8 pr-3 rounded-2xl bg-white border border-[#E2E8F0] focus:border-[#0284C7] outline-none text-xs font-bold text-[#0F172A] placeholder:text-[#94A3B8]"
            />
          </div>
          <button
            type="submit"
            disabled={busyAction || sendingReq}
            className="tactile-25d tactile-25d-interactive h-10 px-3.5 rounded-2xl bg-white border-[#CBD5E1] text-[#0369A1] text-xs font-black inline-flex items-center gap-1 shrink-0"
            style={{ ['--lip-color' as string]: '#CBD5E1' }}
          >
            <Send className="w-3 h-3" />
            <span>{sendingReq ? '...' : 'Add'}</span>
          </button>
        </form>

        {/* Dedicated Pending Requests Section (Incoming & Sent, strictly separated from Accepted Friends) */}
        {hasRequests && (
          <div className="tactile-25d rounded-3xl bg-white p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#0F172A] inline-flex items-center gap-1.5">
                <UserPlus className="w-3.5 h-3.5 text-[#059669]" />
                <span>Pending Requests ({pendingCount})</span>
              </p>
              {incomingRequests.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-[#DCFCE7] border border-[#86EFAC] text-[10px] font-black text-[#15803D] num-tabular">
                  {incomingRequests.length} incoming
                </span>
              )}
            </div>

            {incomingRequests.length > 0 && (
              <div className="space-y-2">
                {incomingRequests.map((req) => (
                  <div
                    key={req.requestId}
                    className="rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] p-2.5 flex items-center justify-between gap-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        haptics.tap('light');
                        onInspectPlayer?.(req.peer.userId);
                      }}
                      className="flex items-center gap-2.5 min-w-0 text-left flex-1"
                    >
                      <PlayerAvatar
                        userId={req.peer.userId}
                        displayName={req.peer.displayName}
                        avatarUrl={req.peer.avatarUrl}
                        isOnline={true}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-black text-[#0F172A] truncate">
                          {req.peer.displayName}
                        </p>
                        <p className="text-[10.5px] font-bold text-[#047857] truncate">
                          {req.peer.username ? `@${req.peer.username}` : req.peer.rankTier} · View profile
                        </p>
                      </div>
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={reqBusyId === req.requestId}
                        onClick={() => handleRespond(req.requestId, 'decline')}
                        className="w-8 h-8 rounded-xl bg-white border border-[#CBD5E1] text-[#64748B] flex items-center justify-center"
                        aria-label="Decline friend request"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={reqBusyId === req.requestId}
                        onClick={() => handleRespond(req.requestId, 'accept')}
                        className="h-8 px-2.5 rounded-xl bg-[#10B981] border border-[#059669] text-white text-[11px] font-black inline-flex items-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Accept</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {outgoingRequests.length > 0 && (
              <div
                className={`space-y-1.5 ${
                  incomingRequests.length > 0 ? 'pt-2 border-t border-[#E2E8F0]' : ''
                }`}
              >
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#64748B]">
                  Sent Requests ({outgoingRequests.length})
                </p>
                {outgoingRequests.map((req) => (
                  <div
                    key={req.requestId}
                    className="flex items-center justify-between gap-2 text-xs py-1"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        haptics.tap('light');
                        onInspectPlayer?.(req.peer.userId);
                      }}
                      className="flex items-center gap-2 min-w-0 text-left flex-1"
                    >
                      <PlayerAvatar
                        userId={req.peer.userId}
                        displayName={req.peer.displayName}
                        avatarUrl={req.peer.avatarUrl}
                        isOnline={false}
                        size="sm"
                      />
                      <span className="font-bold text-[#334155] truncate">
                        {req.peer.displayName}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={reqBusyId === req.requestId}
                      onClick={() => handleCancelOutgoing(req.requestId)}
                      className="h-7 px-2.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-[10.5px] font-extrabold text-[#DC2626] shrink-0 disabled:opacity-60"
                    >
                      {reqBusyId === req.requestId ? '...' : 'Cancel'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {sortedFriends.length === 0 ? (
          <div className="tactile-25d rounded-3xl bg-white p-6 text-center space-y-3">
            <FriendsShieldEmblem className="w-12 h-12 mx-auto" />
            <div className="space-y-1">
              <h3 className="text-base font-black text-[#0F172A]">No Friends Yet</h3>
              <p className="text-xs font-bold text-[#64748B] max-w-xs mx-auto leading-relaxed">
                Send a friend request by @username or share your Friend Card. Accepted friends appear here ready for live matches.
              </p>
            </div>
            <button
              type="button"
              disabled={sharingFriendCard}
              onClick={handleShareFriendLink}
              className="tactile-25d tactile-25d-interactive h-10 px-5 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-xs font-black inline-flex items-center justify-center gap-2 disabled:opacity-60"
              style={{ ['--lip-color' as string]: '#0284C7' }}
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>{sharingFriendCard ? 'Preparing Card...' : 'Share Friend Card'}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            {sortedFriends.map((friend) => {
              const rankClass = RANK_BADGE_STYLES[friend.rankTier] || RANK_BADGE_STYLES.Bronze;
              const statusText = friend.inRoomCode
                ? `In room ${friend.inRoomCode}`
                : friend.isOnline
                ? 'Online'
                : 'Offline';
              return (
                <div
                  key={friend.telegramId}
                  className="tactile-25d rounded-2xl bg-white p-3.5 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => {
                      haptics.tap('light');
                      onInspectPlayer?.(friend.telegramId);
                    }}
                    className="flex items-center gap-3 min-w-0 text-left flex-1"
                  >
                    <PlayerAvatar
                      userId={friend.telegramId}
                      displayName={friend.displayName}
                      avatarUrl={friend.avatarUrl || friend.photoUrl}
                      isOnline={friend.isOnline}
                      size="md"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <p className="text-sm font-black text-[#0F172A] truncate leading-tight">
                          {friend.displayName}
                        </p>
                        <span
                          className={`px-1.5 py-0.5 rounded-md border text-[9px] font-black leading-none shrink-0 ${rankClass}`}
                        >
                          {friend.rankTier}
                        </span>
                      </div>

                      <p
                        className={`text-[11px] font-bold truncate leading-tight ${
                          friend.isOnline ? 'text-[#059669]' : 'text-[#64748B]'
                        }`}
                      >
                        {statusText}
                        {friend.username ? ` · @${friend.username}` : ''}
                      </p>

                      <div className="flex items-center gap-2.5 pt-0.5">
                        <span className="inline-flex items-center gap-1 text-[10.5px] font-black text-[#0F172A] num-tabular">
                          <TokenCoinEmblem className="w-3.5 h-3.5" />
                          {friend.tokens}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10.5px] font-black text-[#0284C7] num-tabular">
                          <XpBoltEmblem className="w-3.5 h-3.5" />
                          {friend.arcadeXp} XP
                        </span>
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => onInviteFriend(friend)}
                    className="tactile-25d tactile-25d-interactive h-9 px-3 rounded-xl bg-[#0EA5E9] border-[#0284C7] text-white text-xs font-black inline-flex items-center gap-1 shrink-0"
                    style={{ ['--lip-color' as string]: '#0284C7' }}
                  >
                    <Swords className="w-3.5 h-3.5" />
                    <span>Challenge</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Compact Bot Alerts Strip at bottom — keeps Friends list uncluttered */}
      <section className="rounded-2xl bg-white border border-[#E2E8F0] px-3.5 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <NotifyBellEmblem className="w-7 h-7 shrink-0" />
          <p className="text-[11.5px] font-bold text-[#475569] leading-snug truncate">
            {writeGranted ? 'Telegram match alerts are on' : 'Allow bot DMs when you are away'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleEnableWriteAccess}
          className={`h-8 px-3 rounded-xl text-[11px] font-black shrink-0 border ${
            writeGranted
              ? 'bg-[#DCFCE7] border-[#86EFAC] text-[#15803D]'
              : 'bg-[#F0F9FF] border-[#BAE6FD] text-[#0369A1]'
          }`}
        >
          {writeGranted ? 'On' : 'Enable'}
        </button>
      </section>
    </div>
  );
}
