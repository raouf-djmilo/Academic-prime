// Global Incoming Notification Liquid Glass Modal (Revision 22)
// Mounted at app root so an IN_APP player sees BOTH notification types on ANY tab,
// while keeping them strictly visually separated:
// 1) Room Invite (sky/VS card · 45s timer · Join Match / Decline)
// 2) Friend Request (emerald/social card · Accept / Decline · permanent social graph)
import React, { useEffect, useState } from 'react';
import { Check, Plus, UserPlus, X } from 'lucide-react';
import type { FriendRequestItem, GameInvite } from '../core/types';
import {
  getAvatarFrameById,
  getCardThemeById,
  isDarkTheme,
  resolveEffectiveBundleAssets,
  resolvePaletteThemeId,
} from '../core/cardThemes';
import { getGameManifest } from '../core/registry';
import { haptics } from '../../services/tgServerless';
import { TokenCoinEmblem } from './GameIcons';
import { PlayerAvatar } from './PlayerAvatar';

interface InviteGlassModalProps {
  invite: GameInvite | null;
  friendRequest?: FriendRequestItem | null;
  busy?: boolean;
  onAccept: (invite: GameInvite) => void;
  onDecline: (invite: GameInvite) => void;
  onAcceptFriend?: (req: FriendRequestItem) => void;
  onDeclineFriend?: (req: FriendRequestItem) => void;
}

export function InviteGlassModal({
  invite,
  friendRequest = null,
  busy = false,
  onAccept,
  onDecline,
  onAcceptFriend,
  onDeclineFriend,
}: InviteGlassModalProps) {
  const [remainingMs, setRemainingMs] = useState(0);
  const [totalMs, setTotalMs] = useState(45_000);

  useEffect(() => {
    if (!invite) return;
    const initialTotal = Math.max(10_000, invite.expiresAt - invite.createdAt);
    setTotalMs(initialTotal);

    const update = () => {
      const left = Math.max(0, invite.expiresAt - Date.now());
      setRemainingMs(left);
      if (left <= 0) {
        onDecline(invite);
      }
    };
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [invite, onDecline]);

  // Priority 1: Time-sensitive Match Room Invite
  if (invite) {
    const manifest = getGameManifest(invite.gameId);
    const hostTheme = getCardThemeById(
      resolvePaletteThemeId(invite.hostCardTheme, invite.hostCardSlots)
    );
    const hostAssets = resolveEffectiveBundleAssets(invite.hostCardTheme, invite.hostCardSlots);
    const hostFrame = getAvatarFrameById(invite.hostAvatarFrame);
    const darkHostCard = isDarkTheme(hostTheme);
    const progressPct = Math.max(0, Math.min(100, (remainingMs / totalMs) * 100));
    const secondsLeft = Math.ceil(remainingMs / 1000);

    return (
      <div
        className="fixed inset-0 z-[70] bg-slate-900/35 backdrop-blur-[6px] flex items-center justify-center p-5"
        role="alertdialog"
        aria-modal="true"
        aria-label="Incoming match invite"
      >
        <div
          className="spring-pop w-full max-w-[320px] rounded-[28px] overflow-hidden border border-white/80 shadow-[0_24px_64px_rgba(15,23,42,0.28)]"
          style={{
            background:
              'linear-gradient(180deg, rgba(255,255,255,0.94) 0%, rgba(241,245,249,0.88) 100%)',
            backdropFilter: 'blur(28px) saturate(190%)',
            WebkitBackdropFilter: 'blur(28px) saturate(190%)',
          }}
        >
          <div className="px-4 pt-4 pb-3.5 text-center space-y-2.5 flex flex-col items-center">
            {/* Native React VS Preview Card — Borderless Top-Perch w/ Contact Drop Shadow */}
            <div
              className={`relative w-full rounded-2xl ${
                hostAssets?.cardCrown ? 'pt-8 px-2 pb-2 overflow-visible' : 'p-3 border overflow-hidden'
              }`}
              style={{
                background: `linear-gradient(135deg, ${hostTheme.palette.bgGradient[0]} 0%, ${hostTheme.palette.bgGradient[1]} 55%, ${hostTheme.palette.bgGradient[2]} 100%)`,
                borderColor: hostAssets?.cardCrown ? undefined : hostTheme.palette.borderGlow,
              }}
            >
              {hostAssets?.cardBackdrop && (
                <img
                  src={hostAssets.cardBackdrop}
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 w-full h-full object-cover rounded-2xl opacity-90 pointer-events-none"
                />
              )}
              {hostAssets?.cardCrown && (
                <img
                  src={hostAssets.cardCrown}
                  alt=""
                  aria-hidden="true"
                  className="absolute left-1/2 -translate-x-1/2 -top-4 w-[104%] max-w-none h-auto pointer-events-none z-20"
                  style={{ filter: 'drop-shadow(0 8px 14px rgba(0,0,0,0.68))' }}
                />
              )}
              <div
                className={`relative z-10 space-y-2.5 ${
                  hostAssets?.cardCrown ? 'rounded-xl p-2.5 pt-5 shadow-[0_10px_28px_rgba(0,0,0,0.45)]' : ''
                }`}
                style={
                  hostAssets?.cardCrown
                    ? { backgroundColor: `${hostTheme.palette.cardSurface}F0` }
                    : undefined
                }
              >
              <div className="flex flex-col items-center gap-0.5 pt-0.5">
                <span
                  className="text-[12.5px] font-black leading-none truncate max-w-full"
                  style={{ color: hostTheme.palette.textPrimary }}
                >
                  {manifest?.title || 'VoxDuel'}
                </span>
                <span
                  className="px-2 py-0.5 rounded-full text-[9px] font-black tracking-widest num-tabular"
                  style={{
                    backgroundColor: darkHostCard ? 'rgba(255,255,255,0.1)' : '#E0F2FE',
                    color: darkHostCard ? hostTheme.palette.accentPrimary : '#0369A1',
                  }}
                >
                  ROOM {invite.roomCode}
                </span>
              </div>

              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 pt-0.5">
                <div className="flex flex-col items-center gap-1 min-w-0">
                  <div
                    className={hostAssets?.avatarDeco ? 'p-1' : 'rounded-full p-0.5'}
                    style={
                      hostAssets?.avatarDeco
                        ? undefined
                        : {
                            border: `2.5px solid ${hostFrame.ringColor}`,
                            boxShadow: `0 0 12px ${hostFrame.glowColor}`,
                          }
                    }
                  >
                    <PlayerAvatar
                      userId={invite.hostUserId}
                      displayName={invite.hostDisplayName}
                      avatarUrl={invite.hostAvatarUrl || invite.hostPhotoUrl}
                      decorationUrl={hostAssets?.avatarDeco}
                      isOnline={true}
                      size="md"
                    />
                  </div>
                  <span
                    className="text-[11px] font-black truncate max-w-full"
                    style={{ color: hostTheme.palette.textPrimary }}
                  >
                    {invite.hostDisplayName}
                  </span>
                </div>

                <div
                  className="w-7 h-7 rounded-full border flex items-center justify-center text-[10px] font-black shrink-0"
                  style={{
                    backgroundColor: darkHostCard ? '#1E293B' : '#FFFFFF',
                    borderColor: hostTheme.palette.borderGlow,
                    color: hostTheme.palette.textPrimary,
                  }}
                >
                  VS
                </div>

                <div className="flex flex-col items-center gap-1 min-w-0">
                  <div
                    className="w-11 h-11 rounded-full border-2 border-dashed flex items-center justify-center"
                    style={{
                      backgroundColor: darkHostCard ? '#1E293B80' : '#E0F2FE',
                      borderColor: hostTheme.palette.accentPrimary,
                      color: hostTheme.palette.accentPrimary,
                    }}
                  >
                    <Plus className="w-5 h-5" strokeWidth={2.5} />
                  </div>
                  <span
                    className="text-[11px] font-extrabold truncate max-w-full"
                    style={{ color: hostTheme.palette.accentPrimary }}
                  >
                    Open Seat
                  </span>
                </div>
              </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5 w-full justify-center">
              <PlayerAvatar
                userId={invite.hostUserId}
                displayName={invite.hostDisplayName}
                avatarUrl={invite.hostAvatarUrl || invite.hostPhotoUrl}
                isOnline={true}
                size="sm"
              />
              <div className="text-left min-w-0">
                <p className="text-[14px] font-black text-[#0F172A] truncate leading-tight">
                  {invite.hostDisplayName} challenged you
                </p>
                <p className="text-[11.5px] font-bold text-[#475569] leading-tight mt-0.5">
                  {invite.hostRankTier || 'Bronze'}
                  {typeof invite.hostTokens === 'number' ? ` · ${invite.hostTokens} Coins` : ''}
                </p>
              </div>
            </div>

            <div className="w-full space-y-1 pt-0.5">
              <div className="h-1.5 rounded-full bg-slate-900/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#0EA5E9] transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <p className="text-[10.5px] font-extrabold text-[#64748B] num-tabular">
                Room invite expires in {secondsLeft}s
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 border-t border-slate-900/10">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                haptics.tap('light');
                onDecline(invite);
              }}
              className="h-12 text-[14.5px] font-bold text-[#475569] border-r border-slate-900/10 hover:bg-white/40 active:bg-white/60 transition-colors"
            >
              Decline
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                haptics.tap('medium');
                onAccept(invite);
              }}
              className="h-12 text-[14.5px] font-black text-[#0284C7] hover:bg-sky-50/70 active:bg-sky-100/70 transition-colors"
            >
              {busy ? 'Joining...' : 'Join Room'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Priority 2: Dedicated Friend Request Popup (strictly separated from Room Invites)
  if (friendRequest && onAcceptFriend && onDeclineFriend) {
    const peer = friendRequest.peer;
    return (
      <div
        className="fixed inset-0 z-[70] bg-slate-900/30 backdrop-blur-[5px] flex items-center justify-center p-5"
        role="alertdialog"
        aria-modal="true"
        aria-label="Incoming friend request"
      >
        <div
          className="spring-pop w-full max-w-[300px] rounded-[28px] overflow-hidden border border-white/80 shadow-[0_24px_64px_rgba(15,23,42,0.25)]"
          style={{
            background:
              'linear-gradient(180deg, rgba(255,255,255,0.94) 0%, rgba(236,253,245,0.88) 100%)',
            backdropFilter: 'blur(28px) saturate(190%)',
            WebkitBackdropFilter: 'blur(28px) saturate(190%)',
          }}
        >
          <div className="px-5 pt-5 pb-4 text-center space-y-2.5 flex flex-col items-center">
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#DCFCE7] border border-[#86EFAC] text-[10px] font-extrabold uppercase tracking-wider text-[#15803D]">
              <UserPlus className="w-3 h-3" />
              Friend Request
            </span>

            <PlayerAvatar
              userId={peer.userId}
              displayName={peer.displayName}
              avatarUrl={peer.avatarUrl}
              isOnline={true}
              size="lg"
            />

            <div className="space-y-1">
              <h2 className="text-[16.5px] font-black text-[#0F172A] leading-snug">
                {peer.displayName}
              </h2>
              {peer.username && (
                <p className="text-xs font-bold text-[#059669]">@{peer.username}</p>
              )}
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/80 border border-white text-[10.5px] font-black text-[#334155]">
                <span>{peer.rankTier || 'Bronze'}</span>
                <span className="text-[#CBD5E1]">·</span>
                <span className="inline-flex items-center gap-0.5 num-tabular">
                  <TokenCoinEmblem className="w-3.5 h-3.5" />
                  {peer.tokens || 0}
                </span>
              </div>
              <p className="text-[11.5px] font-bold text-[#475569] leading-snug pt-0.5">
                Wants to add you to their Friends list so you can challenge each other anytime.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 border-t border-slate-900/10">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                haptics.tap('light');
                onDeclineFriend(friendRequest);
              }}
              className="h-12 text-[14.5px] font-bold text-[#475569] border-r border-slate-900/10 hover:bg-white/40 inline-flex items-center justify-center gap-1"
            >
              <X className="w-4 h-4" />
              <span>Decline</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                haptics.tap('medium');
                onAcceptFriend(friendRequest);
              }}
              className="h-12 text-[14.5px] font-black text-[#059669] hover:bg-emerald-50/80 inline-flex items-center justify-center gap-1"
            >
              <Check className="w-4 h-4" strokeWidth={2.8} />
              <span>{busy ? 'Saving...' : 'Accept'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
