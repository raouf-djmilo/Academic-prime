// Public Friend Profile Modal (Revision 23A)
// - Liquid Glass + .tactile-25d surface, zero emojis
// - Strict Public Projection Only (identity + game stats; zero private learning settings)
// - Drives all 6 Friend FSM states: self | none | pending_in | pending_out | friends | declined_cooldown
import React, { useEffect, useState } from 'react';
import { Calendar, Check, Clock, Swords, Trophy, UserMinus, UserPlus, UserX, X } from 'lucide-react';
import { haptics } from '../../services/tgServerless';
import { useTelegramBackButton } from '../../lib/telegramNative';
import { resolveEffectiveBundleAssets } from '../core/cardThemes';
import {
  cancelFriendRequest,
  inspectFriendProfile,
  removeFriend,
  respondToFriendRequest,
  sendFriendRequest,
} from '../core/roomClient';
import { StreakFlameEmblem, TokenCoinEmblem, XpBoltEmblem } from './GameIcons';
import { PlayerAvatar } from './PlayerAvatar';
import type { PublicPlayerProfile } from '../core/types';

interface PlayerProfileModalProps {
  targetUserId: string | null;
  fromInviteCard?: boolean;
  fallbackCardTheme?: string;
  fallbackCardSlots?: PublicPlayerProfile['cardSlots'];
  canKick?: boolean;
  onKickFromRoom?: (profile: PublicPlayerProfile) => Promise<void> | void;
  onClose: () => void;
  onChallengeFriend?: (profile: PublicPlayerProfile) => void;
  onRelationshipChanged?: () => void;
  onNotice?: (msg: string) => void;
}

const RANK_BADGE_STYLES: Record<string, string> = {
  Bronze: 'bg-[#FFF7ED] text-[#9A3412] border-[#FED7AA]',
  Silver: 'bg-[#F8FAFC] text-[#334155] border-[#CBD5E1]',
  Gold: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
  Platinum: 'bg-[#F0FDFA] text-[#0F766E] border-[#99F6E4]',
  Diamond: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]',
  Master: 'bg-[#FAF5FF] text-[#7E22CE] border-[#E9D5FF]',
};

function formatMemberSince(tsMs: number): string {
  if (!tsMs || tsMs <= 0) return 'Premium Academic member';
  try {
    const d = new Date(tsMs);
    if (Number.isNaN(d.getTime())) return 'Premium Academic member';
    return `Member since ${d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}`;
  } catch {
    return 'Premium Academic member';
  }
}

export function PlayerProfileModal({
  targetUserId,
  fromInviteCard = false,
  fallbackCardTheme,
  fallbackCardSlots,
  canKick = false,
  onKickFromRoom,
  onClose,
  onChallengeFriend,
  onRelationshipChanged,
  onNotice,
}: PlayerProfileModalProps) {
  const [profile, setProfile] = useState<PublicPlayerProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [confirmKick, setConfirmKick] = useState(false);

  const isOpen = Boolean(targetUserId);
  useTelegramBackButton(isOpen, onClose);

  useEffect(() => {
    if (!targetUserId) {
      setProfile(null);
      setError(null);
      setConfirmRemove(false);
      setConfirmKick(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setConfirmRemove(false);

    inspectFriendProfile({ targetUserId, fromInviteCard })
      .then((res) => {
        if (cancelled) return;
        if (res.ok && res.profile) {
          setProfile(res.profile);
          if (res.profile.materialized) {
            onRelationshipChanged?.();
          }
        } else {
          setError(res.error || 'Could not load this player profile.');
        }
      })
      .catch(() => {
        if (!cancelled) setError('Could not load this player profile.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [targetUserId, fromInviteCard]);

  if (!isOpen) return null;

  const handleRespond = async (action: 'accept' | 'decline') => {
    if (!profile?.requestId || actionBusy) return;
    setActionBusy(true);
    haptics.tap('medium');
    try {
      const res = await respondToFriendRequest({ requestId: profile.requestId, action });
      if (res.ok) {
        haptics.success();
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                relationship: action === 'accept' ? 'friends' : 'declined_cooldown',
                requestId: action === 'accept' ? null : prev.requestId,
                cooldownUntil: res.cooldownUntil ?? prev.cooldownUntil,
              }
            : prev
        );
        onRelationshipChanged?.();
        onNotice?.(
          action === 'accept'
            ? `You and ${profile.displayName} are now friends.`
            : 'Friend request declined.'
        );
      } else {
        onNotice?.(res.error || 'Could not update friend request.');
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleSendRequest = async () => {
    if (!profile || actionBusy) return;
    setActionBusy(true);
    haptics.tap('medium');
    try {
      const res = await sendFriendRequest({ targetUserId: profile.userId });
      if (res.ok) {
        haptics.success();
        const refreshed = await inspectFriendProfile({
          targetUserId: profile.userId,
          fromInviteCard: false,
        });
        if (refreshed.ok && refreshed.profile) {
          setProfile(refreshed.profile);
        } else {
          setProfile((prev) =>
            prev
              ? {
                  ...prev,
                  relationship: res.autoAccepted || res.alreadyFriends ? 'friends' : 'pending_out',
                }
              : prev
          );
        }
        onRelationshipChanged?.();
        onNotice?.(res.message || 'Friend request sent.');
      } else {
        onNotice?.(res.error || 'Could not send friend request.');
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleCancelRequest = async () => {
    if (!profile?.requestId || actionBusy) return;
    setActionBusy(true);
    haptics.tap('light');
    try {
      const res = await cancelFriendRequest({ requestId: profile.requestId });
      if (res.ok) {
        setProfile((prev) =>
          prev ? { ...prev, relationship: 'none', requestId: null } : prev
        );
        onRelationshipChanged?.();
        onNotice?.('Friend request cancelled.');
      } else {
        onNotice?.(res.error || 'Could not cancel request.');
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleRemoveFriend = async () => {
    if (!profile || actionBusy) return;
    setActionBusy(true);
    haptics.tap('medium');
    try {
      const res = await removeFriend({ targetUserId: profile.userId });
      if (res.ok) {
        setConfirmRemove(false);
        setProfile((prev) =>
          prev ? { ...prev, relationship: 'none', requestId: null } : prev
        );
        onRelationshipChanged?.();
        onNotice?.(`${profile.displayName} removed from friends.`);
      } else {
        onNotice?.(res.error || 'Could not remove friend.');
      }
    } finally {
      setActionBusy(false);
    }
  };

  const rankClass =
    RANK_BADGE_STYLES[profile?.rankTier || 'Bronze'] || RANK_BADGE_STYLES.Bronze;

  return (
    <div
      className="fixed inset-0 z-[75] bg-slate-900/45 flex items-end sm:items-center justify-center p-3 pb-safe"
      role="dialog"
      aria-modal="true"
      aria-label="Player Profile"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-[28px] bg-white border border-[#E2E8F0] shadow-[0_24px_60px_rgba(15,23,42,0.22)] p-4 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F0F9FF] border border-[#BAE6FD] text-[10px] font-black uppercase tracking-wider text-[#0369A1]">
            <span>Player Profile</span>
          </div>
          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              onClose();
            }}
            className="w-8 h-8 rounded-full bg-[#F1F5F9] border border-[#E2E8F0] hover:bg-[#E2E8F0] active:scale-95 transition-transform flex items-center justify-center text-[#475569]"
            aria-label="Close player profile"
          >
            <X className="relative z-10 w-4 h-4" strokeWidth={2.5} />
          </button>
        </div>

        {loading ? (
          <div className="py-10 flex flex-col items-center justify-center gap-3">
            <div className="w-16 h-16 rounded-full bg-[#E2E8F0] animate-pulse" />
            <div className="w-36 h-4 rounded-full bg-[#E2E8F0] animate-pulse" />
            <div className="w-24 h-3 rounded-full bg-[#F1F5F9] animate-pulse" />
          </div>
        ) : error || !profile ? (
          <div className="py-8 text-center space-y-3">
            <p className="text-sm font-black text-[#0F172A]">Profile Unavailable</p>
            <p className="text-xs font-bold text-[#64748B]">
              {error || 'This player has not opened Premium Academic yet.'}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="tactile-25d tactile-25d-interactive h-10 px-5 rounded-2xl bg-white border-[#CBD5E1] text-xs font-black text-[#334155]"
              style={{ ['--lip-color' as string]: '#CBD5E1' }}
            >
              Close
            </button>
          </div>
        ) : (
          <>
            {/* Identity Hero w/ full avatarDeco skin parity & Discord outer presence dot */}
            {(() => {
              const effTheme = profile.profileCardTheme || fallbackCardTheme;
              const effSlots = profile.cardSlots?.avatarDeco ? profile.cardSlots : fallbackCardSlots;
              const heroDeco = resolveEffectiveBundleAssets(effTheme, effSlots)?.avatarDeco;
              return (
            <div className="flex flex-col items-center text-center space-y-1.5">
              <div className={`flex items-center justify-center ${heroDeco ? 'my-4' : 'my-1'}`}>
                <PlayerAvatar
                  userId={profile.userId}
                  displayName={profile.displayName}
                  avatarUrl={profile.avatarUrl}
                  decorationUrl={heroDeco}
                  isOnline={profile.isOnline}
                  presenceStatus={profile.presenceStatus}
                  size="xl"
                />
              </div>
              <div className="space-y-0.5 pt-1">
                <div className="flex items-center justify-center gap-1.5 flex-wrap">
                  <h2 className="text-lg font-black text-[#0F172A] leading-tight">
                    {profile.displayName}
                  </h2>
                  <span
                    className={`px-2 py-0.5 rounded-full border text-[10px] font-black leading-none ${rankClass}`}
                  >
                    {profile.rankTier}
                  </span>
                  {typeof profile.estimatedBand === 'number' && (
                    <span className="px-2 py-0.5 rounded-full border bg-[#F0F9FF] border-[#BAE6FD] text-[#0369A1] text-[10px] font-black leading-none num-tabular">
                      Est. Band {profile.estimatedBand.toFixed(1)}
                    </span>
                  )}
                </div>
                <p className="text-xs font-bold text-[#0284C7]">
                  {profile.username ? `@${profile.username}` : 'Premium Academic Player'}
                  <span className="text-[#CBD5E1] mx-1.5">·</span>
                  <span
                    className={
                      profile.presenceStatus === 'in_room'
                        ? 'text-[#0284C7]'
                        : profile.presenceStatus === 'away'
                        ? 'text-[#D97706]'
                        : profile.isOnline
                        ? 'text-[#059669]'
                        : 'text-[#64748B]'
                    }
                  >
                    {profile.presenceStatus === 'in_room' && profile.inRoomCode
                      ? `In Room ${profile.inRoomCode}`
                      : profile.presenceStatus === 'away'
                      ? 'Away'
                      : profile.isOnline
                      ? 'Online'
                      : 'Offline'}
                  </span>
                </p>
                <p className="text-[11px] font-bold text-[#64748B] inline-flex items-center justify-center gap-1">
                  <Calendar className="w-3 h-3 shrink-0" />
                  <span>{formatMemberSince(profile.memberSince)}</span>
                </p>
              </div>
            </div>
              );
            })()}

            {/* Public Arena Stats Grid */}
            <div className="grid grid-cols-2 gap-2">
              <div className="tactile-25d rounded-2xl bg-[#F8FAFC] px-3 py-2.5 flex items-center justify-between">
                <span className="text-[10.5px] font-extrabold uppercase tracking-wide text-[#64748B]">
                  Coins
                </span>
                <span className="inline-flex items-center gap-1 text-sm font-black text-[#0F172A] num-tabular">
                  <TokenCoinEmblem className="w-4 h-4" />
                  {profile.tokens}
                </span>
              </div>
              <div className="tactile-25d rounded-2xl bg-[#F8FAFC] px-3 py-2.5 flex items-center justify-between">
                <span className="text-[10.5px] font-extrabold uppercase tracking-wide text-[#64748B]">
                  Arcade XP
                </span>
                <span className="inline-flex items-center gap-1 text-sm font-black text-[#0284C7] num-tabular">
                  <XpBoltEmblem className="w-4 h-4" />
                  {profile.arcadeXp}
                </span>
              </div>
              <div className="tactile-25d rounded-2xl bg-[#F8FAFC] px-3 py-2.5 flex items-center justify-between">
                <span className="text-[10.5px] font-extrabold uppercase tracking-wide text-[#64748B]">
                  Record
                </span>
                <span className="inline-flex items-center gap-1 text-sm font-black text-[#0F172A] num-tabular">
                  <Trophy className="w-3.5 h-3.5 text-[#D97706]" />
                  {profile.wins}W–{profile.losses}L
                </span>
              </div>
              <div className="tactile-25d rounded-2xl bg-[#F8FAFC] px-3 py-2.5 flex items-center justify-between">
                <span className="text-[10.5px] font-extrabold uppercase tracking-wide text-[#64748B]">
                  Streak
                </span>
                <span className="inline-flex items-center gap-1 text-sm font-black text-[#EA580C] num-tabular">
                  <StreakFlameEmblem className="w-3.5 h-3.5" />
                  {profile.bestWinStreak}
                </span>
              </div>
            </div>

            {/* Dynamic FSM Action Area */}
            {profile.relationship === 'pending_in' && (
              <div className="space-y-2.5">
                <div className="rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] px-3 py-2 text-center">
                  <p className="text-xs font-extrabold text-[#047857]">
                    {profile.displayName} wants to add you as a friend
                  </p>
                  <p className="text-[10.5px] font-bold text-[#059669] mt-0.5">
                    Saved in your Requests tab if you decide later.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleRespond('decline')}
                    className="tactile-25d tactile-25d-interactive h-11 rounded-2xl bg-white border-[#CBD5E1] text-[#475569] text-xs font-black inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                    style={{ ['--lip-color' as string]: '#CBD5E1' }}
                  >
                    <X className="w-4 h-4" />
                    <span>Decline</span>
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleRespond('accept')}
                    className="tactile-25d tactile-25d-interactive h-11 rounded-2xl bg-[#10B981] border-[#059669] text-white text-xs font-black inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                    style={{ ['--lip-color' as string]: '#059669' }}
                  >
                    <Check className="w-4 h-4" strokeWidth={2.8} />
                    <span>{actionBusy ? 'Saving...' : 'Accept Friend'}</span>
                  </button>
                </div>
              </div>
            )}

            {profile.relationship === 'none' && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={handleSendRequest}
                className="tactile-25d tactile-25d-interactive w-full h-11 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-xs font-black inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                style={{ ['--lip-color' as string]: '#0284C7' }}
              >
                <UserPlus className="w-4 h-4" />
                <span>{actionBusy ? 'Sending...' : 'Add Friend'}</span>
              </button>
            )}

            {profile.relationship === 'pending_out' && (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="h-11 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] text-[#475569] text-xs font-black inline-flex items-center justify-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Request Sent</span>
                </div>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={handleCancelRequest}
                  className="tactile-25d tactile-25d-interactive h-11 rounded-2xl bg-white border-[#CBD5E1] text-[#DC2626] text-xs font-black inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                  style={{ ['--lip-color' as string]: '#CBD5E1' }}
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{actionBusy ? '...' : 'Cancel Request'}</span>
                </button>
              </div>
            )}

            {profile.relationship === 'friends' && (
              <div className="space-y-2">
                {onChallengeFriend && (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => {
                      haptics.tap('medium');
                      onChallengeFriend(profile);
                    }}
                    className="tactile-25d tactile-25d-interactive w-full h-11 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-xs font-black inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                    style={{ ['--lip-color' as string]: '#0284C7' }}
                  >
                    <Swords className="w-4 h-4" />
                    <span>Challenge to Play</span>
                  </button>
                )}

                {!confirmRemove ? (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => setConfirmRemove(true)}
                    className="w-full h-8 rounded-xl text-[11px] font-bold text-[#64748B] hover:text-[#DC2626] inline-flex items-center justify-center gap-1 transition-colors"
                  >
                    <UserMinus className="w-3.5 h-3.5" />
                    <span>Remove Friend</span>
                  </button>
                ) : (
                  <div className="rounded-2xl bg-[#FEF2F2] border border-[#FECACA] p-2.5 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#991B1B]">
                      Remove {profile.displayName}?
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setConfirmRemove(false)}
                        className="h-7 px-2.5 rounded-lg bg-white border border-[#E2E8F0] text-[10.5px] font-extrabold text-[#475569]"
                      >
                        Keep
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={handleRemoveFriend}
                        className="h-7 px-2.5 rounded-lg bg-[#DC2626] text-white text-[10.5px] font-extrabold"
                      >
                        {actionBusy ? '...' : 'Remove'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {profile.relationship === 'declined_cooldown' && (
              <div className="space-y-2">
                <p className="text-[11px] font-bold text-[#64748B] text-center">
                  You recently declined this invite (24h cooldown). You can still send a request anytime.
                </p>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={handleSendRequest}
                  className="tactile-25d tactile-25d-interactive w-full h-11 rounded-2xl bg-white border-[#CBD5E1] text-[#0369A1] text-xs font-black inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                  style={{ ['--lip-color' as string]: '#CBD5E1' }}
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{actionBusy ? 'Sending...' : 'Send Friend Request'}</span>
                </button>
              </div>
            )}

            {profile.relationship === 'self' && (
              <div className="rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] py-2.5 px-3 text-center text-xs font-extrabold text-[#0369A1]">
                This is your public Premium Academic profile card.
              </div>
            )}

            {/* Host-Only Kick Player Authority (Rev 50 Tranche 1) */}
            {canKick && onKickFromRoom && profile.relationship !== 'self' && (
              <div className="pt-2 border-t border-[#F1F5F9]">
                {!confirmKick ? (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => {
                      haptics.tap('light');
                      setConfirmKick(true);
                    }}
                    className="tactile-25d tactile-25d-interactive w-full h-11 rounded-2xl bg-[#FEF2F2] border-[#FECACA] text-[#DC2626] text-xs font-black uppercase tracking-wide inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                    style={{ ['--lip-color' as string]: '#FCA5A5' }}
                  >
                    <UserX className="w-4 h-4" />
                    <span>Kick from Room</span>
                  </button>
                ) : (
                  <div className="rounded-2xl bg-[#FEF2F2] border border-[#FECACA] p-2.5 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#991B1B] leading-tight">
                      Remove {profile.displayName} from room?
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => setConfirmKick(false)}
                        className="h-8 px-2.5 rounded-xl bg-white border border-[#E2E8F0] text-[10.5px] font-extrabold text-[#475569]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={async () => {
                          setActionBusy(true);
                          haptics.tap('medium');
                          try {
                            await onKickFromRoom(profile);
                            setConfirmKick(false);
                          } finally {
                            setActionBusy(false);
                          }
                        }}
                        className="tactile-25d tactile-25d-interactive h-8 px-3 rounded-xl bg-[#DC2626] border-[#B91C1C] text-white text-[10.5px] font-black"
                        style={{ ['--lip-color' as string]: '#B91C1C' }}
                      >
                        {actionBusy ? '...' : 'Confirm Kick'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
