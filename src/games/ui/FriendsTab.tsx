// FriendsTab (Revision 20C) — Strictly separates:
// 1) Friend Requests (permanent social graph: @username request, Share Friend Link, Accept/Decline)
// 2) Your Friends (accepted only — Challenge sends a temporary Room Invite via dual-channel game_invites)
import React, { useState } from 'react';
import { AtSign, Check, Send, Share2, Swords, UserPlus, X } from 'lucide-react';
import { haptics } from '../../services/tgServerless';
import { requestTelegramWriteAccess } from '../core/inviteClient';
import {
  respondToFriendRequest,
  sendFriendRequest,
  shareTelegramFriendLink,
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
  onRefresh,
  onNotice,
}: FriendsTabProps) {
  const [usernameInput, setUsernameInput] = useState('');
  const [writeGranted, setWriteGranted] = useState(false);
  const [reqBusyId, setReqBusyId] = useState<string | null>(null);
  const [sendingReq, setSendingReq] = useState(false);

  const onlineCount = friends.filter((f) => f.isOnline).length;

  const handleEnableWriteAccess = async () => {
    haptics.tap('medium');
    const res = await requestTelegramWriteAccess();
    if (!res.supported) {
      onNotice('Notifications can be enabled inside the Telegram Mini App.');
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

  const handleShareFriendLink = () => {
    haptics.tap('medium');
    const res = shareTelegramFriendLink(currentUser);
    onNotice(
      res.method === 'clipboard'
        ? 'Friend link copied — send it in Telegram.'
        : 'Pick a friend in Telegram to share your Friend Link.'
    );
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

  return (
    <div className="space-y-3.5 pb-24">
      {/* Compact Stats Strip */}
      <section className="grid grid-cols-3 gap-2">
        <div className="tactile-25d rounded-2xl bg-white px-3 py-2.5 text-center">
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#64748B]">
            Online
          </p>
          <p className="text-base font-black text-[#16A34A] num-tabular leading-tight mt-0.5">
            {onlineCount}
          </p>
        </div>
        <div className="tactile-25d rounded-2xl bg-white px-3 py-2.5 text-center">
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#64748B]">
            Rank
          </p>
          <p className="text-sm font-black text-[#0F172A] leading-tight mt-1 truncate">
            {profile.rankTier}
          </p>
        </div>
        <div className="tactile-25d rounded-2xl bg-white px-3 py-2.5 text-center">
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#64748B] inline-flex items-center justify-center gap-0.5">
            <StreakFlameEmblem className="w-3.5 h-3.5" />
            Best Streak
          </p>
          <p className="text-base font-black text-[#EA580C] num-tabular leading-tight mt-0.5">
            {profile.bestWinStreak}
          </p>
        </div>
      </section>

      {/* Match Alerts Card */}
      <section className="tactile-25d rounded-3xl bg-white p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <NotifyBellEmblem className="w-9 h-9 shrink-0" />
            <div className="space-y-0.5 min-w-0">
              <h2 className="text-sm font-black text-[#0F172A] leading-tight">
                Match Alerts
              </h2>
              <p className="text-xs font-bold text-[#64748B] leading-snug">
                Live popups while inside the app, and Telegram bot buttons when away.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleEnableWriteAccess}
            className={`tactile-25d tactile-25d-interactive h-9 px-3.5 rounded-xl text-xs font-black shrink-0 ${
              writeGranted
                ? 'bg-[#DCFCE7] border-[#86EFAC] text-[#15803D]'
                : 'bg-white border-[#CBD5E1] text-[#0369A1]'
            }`}
            style={{ ['--lip-color' as string]: writeGranted ? '#86EFAC' : '#CBD5E1' }}
          >
            {writeGranted ? 'On' : 'Enable'}
          </button>
        </div>
      </section>

      {/* Section 1: Friend Requests (Separate from Game Room Invites!) */}
      <section className="tactile-25d rounded-3xl bg-white p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <UserPlus className="w-4 h-4 text-[#0284C7] shrink-0" />
            <h2 className="text-sm font-black text-[#0F172A] truncate">Add Friend</h2>
          </div>
          <button
            type="button"
            onClick={handleShareFriendLink}
            className="h-7 px-2.5 rounded-lg bg-[#F0F9FF] border border-[#BAE6FD] text-[#0369A1] text-[10.5px] font-black inline-flex items-center gap-1 shrink-0"
          >
            <Share2 className="w-3 h-3" />
            <span>Share Link</span>
          </button>
        </div>

        <form onSubmit={handleSendRequest} className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <AtSign className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={usernameInput}
              onChange={(e) => setUsernameInput(e.target.value)}
              placeholder="Send friend request by @username"
              className="w-full h-10 pl-8 pr-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] focus:border-[#0284C7] outline-none text-xs font-bold text-[#0F172A] placeholder:text-[#94A3B8]"
            />
          </div>
          <button
            type="submit"
            disabled={busyAction || sendingReq}
            className="tactile-25d tactile-25d-interactive h-10 px-3.5 rounded-xl bg-white border-[#CBD5E1] text-[#0369A1] text-xs font-black inline-flex items-center gap-1 shrink-0"
            style={{ ['--lip-color' as string]: '#CBD5E1' }}
          >
            <Send className="w-3 h-3" />
            <span>{sendingReq ? '...' : 'Request'}</span>
          </button>
        </form>

        {/* Incoming Friend Requests */}
        {incomingRequests.length > 0 && (
          <div className="space-y-2 pt-1 border-t border-[#E2E8F0]">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#0284C7]">
              Incoming Requests ({incomingRequests.length})
            </p>
            {incomingRequests.map((req) => (
              <div
                key={req.requestId}
                className="rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] p-2.5 flex items-center justify-between gap-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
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
                    <p className="text-[10.5px] font-bold text-[#475569] truncate">
                      {req.peer.username ? `@${req.peer.username}` : req.peer.rankTier}
                    </p>
                  </div>
                </div>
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
                    className="h-8 px-2.5 rounded-xl bg-[#0EA5E9] border border-[#0284C7] text-white text-[11px] font-black inline-flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Accept</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Outgoing Pending Friend Requests */}
        {outgoingRequests.length > 0 && (
          <div className="space-y-1.5 pt-1 border-t border-[#E2E8F0]">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#64748B]">
              Pending Sent ({outgoingRequests.length})
            </p>
            {outgoingRequests.map((req) => (
              <div
                key={req.requestId}
                className="flex items-center justify-between gap-2 text-xs py-1"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <PlayerAvatar
                    userId={req.peer.userId}
                    displayName={req.peer.displayName}
                    avatarUrl={req.peer.avatarUrl}
                    isOnline={false}
                    size="sm"
                  />
                  <span className="font-bold text-[#334155] truncate">{req.peer.displayName}</span>
                </div>
                <span className="text-[10.5px] font-extrabold text-[#64748B] shrink-0">
                  Waiting
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 2: Accepted Friends (Challenge = Match/Room Invite) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-[#64748B]">
            Your Friends ({friends.length})
          </h2>
          {friends.length > 0 && (
            <span className="text-[10.5px] font-bold text-[#64748B]">
              Tap Challenge to send a room invite
            </span>
          )}
        </div>

        {friends.length === 0 ? (
          <section className="tactile-25d rounded-3xl bg-white p-6 text-center space-y-3">
            <FriendsShieldEmblem className="w-14 h-14 mx-auto" />
            <div className="space-y-1">
              <h3 className="text-base font-black text-[#0F172A]">No Friends Yet</h3>
              <p className="text-xs font-bold text-[#64748B] max-w-xs mx-auto leading-relaxed">
                Send a friend request above or share your Friend Link. Once accepted, you can challenge them to live matches anytime.
              </p>
            </div>
            <button
              type="button"
              onClick={handleShareFriendLink}
              className="tactile-25d tactile-25d-interactive h-11 px-5 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-xs font-black inline-flex items-center justify-center gap-2"
              style={{ ['--lip-color' as string]: '#0284C7' }}
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share Friend Link</span>
            </button>
          </section>
        ) : (
          <div className="space-y-2.5">
            {friends.map((friend) => {
              const rankClass = RANK_BADGE_STYLES[friend.rankTier] || RANK_BADGE_STYLES.Bronze;
              return (
                <div
                  key={friend.telegramId}
                  className="tactile-25d rounded-2xl bg-white p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <PlayerAvatar
                      userId={friend.telegramId}
                      displayName={friend.displayName}
                      avatarUrl={friend.avatarUrl || friend.photoUrl}
                      isOnline={friend.isOnline}
                      size="md"
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <p className="text-sm font-black text-[#0F172A] truncate leading-tight">
                          {friend.displayName}
                        </p>
                        <span
                          className={`px-1.5 py-0.5 rounded-md border text-[9.5px] font-black leading-none shrink-0 ${rankClass}`}
                        >
                          {friend.rankTier}
                        </span>
                      </div>

                      <p className="text-[11px] font-bold text-[#64748B] truncate leading-tight">
                        {friend.username
                          ? `@${friend.username}`
                          : friend.isOnline
                          ? 'Online now'
                          : 'Offline'}
                        {friend.username ? ` · ${friend.isOnline ? 'Online' : 'Offline'}` : ''}
                      </p>

                      <div className="flex items-center gap-2.5 pt-0.5">
                        <span className="inline-flex items-center gap-1 text-[11px] font-black text-[#0F172A] num-tabular">
                          <TokenCoinEmblem className="w-3.5 h-3.5" />
                          {friend.tokens}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-black text-[#0284C7] num-tabular">
                          <XpBoltEmblem className="w-3.5 h-3.5" />
                          {friend.arcadeXp} XP
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => onInviteFriend(friend)}
                    className="tactile-25d tactile-25d-interactive h-9 px-3.5 rounded-xl bg-[#0EA5E9] border-[#0284C7] text-white text-xs font-black inline-flex items-center gap-1 shrink-0"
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
      </div>
    </div>
  );
}
