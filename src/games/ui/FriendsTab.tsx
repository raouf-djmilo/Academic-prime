// FriendsTab (Revision 20A) — Unified tactile button hierarchy, unclipped custom emblems,
// integrated top stats strip, and real player avatars with Tokens, XP, Rank & Challenge button.
import React, { useState } from 'react';
import { AtSign, Swords } from 'lucide-react';
import { haptics } from '../../services/tgServerless';
import { requestTelegramWriteAccess } from '../core/inviteClient';
import { addFriendByUsername } from '../core/roomClient';
import {
  FriendsShieldEmblem,
  NotifyBellEmblem,
  StreakFlameEmblem,
  TokenCoinEmblem,
  XpBoltEmblem,
} from './GameIcons';
import { PlayerAvatar } from './PlayerAvatar';
import type { FriendPresence, GameProfile } from '../core/types';

interface FriendsTabProps {
  friends: FriendPresence[];
  profile: GameProfile;
  busyAction: boolean;
  onInviteFriend: (friend: FriendPresence) => void;
  onInviteFromTelegram: () => void;
  onFriendAdded: () => void;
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
  friends,
  profile,
  busyAction,
  onInviteFriend,
  onInviteFromTelegram,
  onFriendAdded,
  onNotice,
}: FriendsTabProps) {
  const [usernameInput, setUsernameInput] = useState('');
  const [writeGranted, setWriteGranted] = useState(false);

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

  const handleAddUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!usernameInput.trim()) return;
    haptics.tap('light');
    const res = await addFriendByUsername(usernameInput);
    if (res.ok && res.friend) {
      setUsernameInput('');
      haptics.success();
      onNotice(`Added ${res.friend.displayName} to Friends.`);
      onFriendAdded();
    } else {
      onNotice(res.error || 'Could not find that Telegram username.');
    }
  };

  return (
    <div className="space-y-3.5 pb-6">
      {/* Compact Integrated Stats Strip (replaces orphaned bottom Best Win Streak card) */}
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

      {/* Instant Alerts & Add Friend Card — Unified Button Hierarchy */}
      <section className="tactile-25d rounded-3xl bg-white p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <NotifyBellEmblem className="w-9 h-9 shrink-0" />
            <div className="space-y-0.5 min-w-0">
              <h2 className="text-sm font-black text-[#0F172A] leading-tight">
                Match Alerts
              </h2>
              <p className="text-xs font-bold text-[#64748B] leading-snug">
                Get live popups while playing, and Telegram messages when you are away.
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

        <form onSubmit={handleAddUsername} className="flex items-center gap-2 pt-0.5">
          <div className="relative flex-1 min-w-0">
            <AtSign className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={usernameInput}
              onChange={(e) => setUsernameInput(e.target.value)}
              placeholder="Find friend by @username"
              className="w-full h-10 pl-8 pr-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] focus:border-[#0284C7] outline-none text-xs font-bold text-[#0F172A] placeholder:text-[#94A3B8]"
            />
          </div>
          <button
            type="submit"
            disabled={busyAction}
            className="tactile-25d tactile-25d-interactive h-10 px-4 rounded-xl bg-white border-[#CBD5E1] text-[#0369A1] text-xs font-black shrink-0"
            style={{ ['--lip-color' as string]: '#CBD5E1' }}
          >
            Add
          </button>
        </form>
      </section>

      {/* Friends List with Real Identity, Avatars, Tokens, XP & Rank */}
      {friends.length === 0 ? (
        <section className="tactile-25d rounded-3xl bg-white p-6 text-center space-y-3">
          <FriendsShieldEmblem className="w-14 h-14 mx-auto" />
          <div className="space-y-1">
            <h2 className="text-base font-black text-[#0F172A]">No Friends Yet</h2>
            <p className="text-xs font-bold text-[#64748B] max-w-xs mx-auto leading-relaxed">
              Invite a friend from Telegram. Once they join your room, you will see their photo, rank, tokens, and online status here.
            </p>
          </div>
          <button
            type="button"
            onClick={onInviteFromTelegram}
            className="tactile-25d tactile-25d-interactive h-11 px-5 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-xs font-black inline-flex items-center justify-center gap-2"
            style={{ ['--lip-color' as string]: '#0284C7' }}
          >
            <span>Invite Friend on Telegram</span>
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
                      {friend.username ? `@${friend.username}` : friend.isOnline ? 'Online now' : 'Offline'}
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
  );
}
