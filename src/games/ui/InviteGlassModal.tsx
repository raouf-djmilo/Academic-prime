// Global Incoming Notification Modal — Luminous Slate (Apple x Gemini, Revision 46)
// Mounted at app root so an IN_APP player sees BOTH notification types on ANY tab:
// 1) Room Invite (VS preview card w/ avatarDeco skin · 1s timeline bar · Join Room / Decline)
// 2) Friend Request (dedicated social card w/ avatarDeco skin · Accept / Decline)
// Zero backdrop-blur, zero duplicate avatars, zero emojis.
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
    // 1000ms tick cuts React re-renders 4x vs 250ms while CSS transitions the bar smoothly
    const timer = window.setInterval(update, 1000);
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
    const hasSkin = Boolean(hostAssets?.avatarDeco);

    return (
      <div
        className="fixed inset-0 z-[70] bg-slate-900/35 flex items-center justify-center p-5"
        role="alertdialog"
        aria-modal="true"
        aria-label="Incoming match invite"
      >
        <div className="spring-pop w-full max-w-[336px] rounded-[28px] overflow-hidden bg-white border border-[#E2E8F0] shadow-[0_24px_60px_rgba(15,23,42,0.18)]">
          <div className="px-4 pt-4 pb-3 text-center space-y-3 flex flex-col items-center">
            {/* Single Unified VS Preview Card — crown & backdrop hug exact rounded-[22px] corners cleanly */}
            <div
              className="relative w-full rounded-[22px] border overflow-hidden"
              style={{
                background: `linear-gradient(135deg, ${hostTheme.palette.bgGradient[0]} 0%, ${hostTheme.palette.bgGradient[1]} 55%, ${hostTheme.palette.bgGradient[2]} 100%)`,
                borderColor: hostTheme.palette.borderGlow,
              }}
            >
              {hostAssets?.cardBackdrop && (
                <img
                  src={hostAssets.cardBackdrop}
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 w-full h-full object-cover opacity-85 pointer-events-none select-none"
                />
              )}
              {hostAssets?.cardCrown && (
                <img
                  src={hostAssets.cardCrown}
                  alt=""
                  aria-hidden="true"
                  className="absolute top-0 left-0 right-0 w-full h-auto max-h-[68px] object-cover object-top pointer-events-none select-none z-10"
                />
              )}
              {hostAssets?.cardBackdrop && (
                <span
                  aria-hidden="true"
                  className="absolute inset-0 pointer-events-none z-[5]"
                  style={{
                    background:
                      'linear-gradient(180deg, rgba(15,23,42,0.32) 0%, rgba(15,23,42,0.52) 55%, rgba(15,23,42,0.72) 100%)',
                  }}
                />
              )}

              <div
                className={`relative z-20 px-4 pb-3.5 space-y-3 ${
                  hostAssets?.cardCrown ? 'pt-12' : 'pt-3.5'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-[11px] font-black uppercase tracking-wider leading-none truncate"
                    style={{ color: hostTheme.palette.textPrimary }}
                  >
                    {invite.isRematch ? 'Rematch Invite' : manifest?.title || 'VoxDuel'}
                  </span>
                  <span
                    className="px-2.5 py-0.5 rounded-full text-[9.5px] font-black tracking-widest num-tabular shrink-0 border"
                    style={{
                      backgroundColor: invite.isRematch
                        ? '#ECFDF5'
                        : darkHostCard
                        ? 'rgba(15,23,42,0.65)'
                        : '#E0F2FE',
                      borderColor: invite.isRematch
                        ? '#A7F3D0'
                        : darkHostCard
                        ? 'rgba(255,255,255,0.18)'
                        : '#BAE6FD',
                      color: invite.isRematch
                        ? '#047857'
                        : darkHostCard
                        ? hostTheme.palette.accentPrimary
                        : '#0369A1',
                    }}
                  >
                    {invite.isRematch ? 'REMATCH' : `ROOM ${invite.roomCode}`}
                  </span>
                </div>

                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 pt-0.5">
                  <div className="flex flex-col items-center min-w-0">
                    <div
                      className={`flex items-center justify-center ${
                        hasSkin ? 'py-2' : 'rounded-full p-0.5'
                      }`}
                      style={
                        hasSkin
                          ? undefined
                          : {
                              border: `2px solid ${hostFrame.ringColor}`,
                            }
                      }
                    >
                      <PlayerAvatar
                        userId={invite.hostUserId}
                        displayName={invite.hostDisplayName}
                        avatarUrl={invite.hostAvatarUrl || invite.hostPhotoUrl}
                        decorationUrl={hostAssets?.avatarDeco}
                        isOnline={true}
                        presenceStatus="in_room"
                        size="md"
                      />
                    </div>
                    <span
                      className={`text-[11.5px] font-black truncate max-w-full ${
                        hasSkin ? 'mt-1.5' : 'mt-1'
                      }`}
                      style={{ color: hostTheme.palette.textPrimary }}
                    >
                      {invite.hostDisplayName}
                    </span>
                  </div>

                  <div
                    className="w-7 h-7 rounded-full border flex items-center justify-center text-[9.5px] font-black shrink-0"
                    style={{
                      backgroundColor: darkHostCard ? '#0F172A' : '#FFFFFF',
                      borderColor: darkHostCard ? 'rgba(255,255,255,0.22)' : hostTheme.palette.borderGlow,
                      color: hostTheme.palette.textPrimary,
                    }}
                  >
                    VS
                  </div>

                  <div className="flex flex-col items-center min-w-0">
                    <div className={`flex items-center justify-center ${hasSkin ? 'py-2' : 'py-0.5'}`}>
                      <div
                        className="w-11 h-11 rounded-full border-[1.5px] border-dashed flex items-center justify-center"
                        style={{
                          backgroundColor: darkHostCard ? 'rgba(15,23,42,0.55)' : '#FFFFFF',
                          borderColor: hostTheme.palette.accentPrimary,
                          color: hostTheme.palette.accentPrimary,
                        }}
                      >
                        <Plus className="w-5 h-5" strokeWidth={2.2} />
                      </div>
                    </div>
                    <span
                      className={`text-[11.5px] font-extrabold truncate max-w-full ${
                        hasSkin ? 'mt-1.5' : 'mt-1'
                      }`}
                      style={{ color: hostTheme.palette.accentPrimary }}
                    >
                      Open Seat
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Single clean identity summary (no duplicate unskinned avatar!) */}
            <div className="space-y-1.5 w-full">
              <p className="text-[15px] font-black text-[#0F172A] tracking-tight leading-snug truncate">
                {invite.isRematch
                  ? `${invite.hostDisplayName} wants a rematch`
                  : `${invite.hostDisplayName} invited you to play`}
              </p>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[11px] font-bold text-[#475569]">
                <span>{invite.hostRankTier || 'Bronze'}</span>
                {typeof invite.hostTokens === 'number' && (
                  <>
                    <span className="text-[#CBD5E1]">·</span>
                    <span className="inline-flex items-center gap-0.5 num-tabular">
                      <TokenCoinEmblem className="w-3.5 h-3.5" />
                      {invite.hostTokens} Coins
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Smooth CSS-interpolated timeline bar (1s React updates) */}
            <div className="w-full space-y-1 pt-0.5">
              <div className="h-1.5 rounded-full bg-[#F1F5F9] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#0EA5E9] transition-[width] duration-1000 ease-linear"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <p className="text-[10.5px] font-semibold text-[#64748B] num-tabular">
                Invite expires in {secondsLeft}s
              </p>
            </div>
          </div>

          {/* Duolingo Tactile 2.5D Action Footer (matches Home tab buttons) */}
          <div className="px-4 pb-4 pt-1 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                haptics.tap('light');
                onDecline(invite);
              }}
              className="tactile-25d tactile-25d-interactive h-11 rounded-2xl bg-white border-[#CBD5E1] text-[#475569] text-[12.5px] font-black uppercase tracking-wide"
              style={{ ['--lip-color' as string]: '#CBD5E1' }}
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
              className={`tactile-25d tactile-25d-interactive h-11 rounded-2xl text-white text-[12.5px] font-black uppercase tracking-wide ${
                invite.isRematch
                  ? 'bg-[#22C55E] border-[#16A34A]'
                  : 'bg-[#0EA5E9] border-[#0284C7]'
              }`}
              style={{ ['--lip-color' as string]: invite.isRematch ? '#16A34A' : '#0284C7' }}
            >
              {busy ? 'Joining...' : invite.isRematch ? 'Accept Rematch' : 'Join Room'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Priority 2: Dedicated Friend Request Popup — Luminous Slate w/ full avatarDeco skin parity
  if (friendRequest && onAcceptFriend && onDeclineFriend) {
    const peer = friendRequest.peer;
    const peerDeco = resolveEffectiveBundleAssets(
      peer.profileCardTheme,
      peer.cardSlots
    )?.avatarDeco;

    return (
      <div
        className="fixed inset-0 z-[70] bg-slate-900/35 flex items-center justify-center p-5"
        role="alertdialog"
        aria-modal="true"
        aria-label="Incoming friend request"
      >
        <div className="spring-pop w-full max-w-[320px] rounded-[28px] overflow-hidden bg-white border border-[#E2E8F0] shadow-[0_24px_60px_rgba(15,23,42,0.18)]">
          <div className="px-5 pt-5 pb-4 text-center flex flex-col items-center">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[10px] font-extrabold uppercase tracking-wider text-[#047857]">
              <UserPlus className="w-3 h-3" strokeWidth={2.2} />
              Friend Request
            </span>

            {/* Generous safe spacing so 1.44x dragon skins never overlap pill or display name */}
            <div className={`flex items-center justify-center ${peerDeco ? 'my-5' : 'my-3.5'}`}>
              <PlayerAvatar
                userId={peer.userId}
                displayName={peer.displayName}
                avatarUrl={peer.avatarUrl}
                decorationUrl={peerDeco}
                isOnline={true}
                presenceStatus="online"
                size="lg"
              />
            </div>

            <div className="space-y-1.5 w-full">
              <h2 className="text-[17px] font-black text-[#0F172A] tracking-tight leading-snug truncate">
                {peer.displayName}
              </h2>
              {peer.username && (
                <p className="text-[12px] font-semibold text-[#059669]">@{peer.username}</p>
              )}
              <div className="pt-0.5">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[11px] font-bold text-[#334155]">
                  <span>{peer.rankTier || 'Bronze'}</span>
                  <span className="text-[#CBD5E1]">·</span>
                  <span className="inline-flex items-center gap-0.5 num-tabular">
                    <TokenCoinEmblem className="w-3.5 h-3.5" />
                    {peer.tokens || 0} Coins
                  </span>
                </div>
              </div>
              <p className="text-[11.5px] font-medium text-[#64748B] leading-relaxed pt-1">
                Wants to add you as a friend so you can challenge each other anytime.
              </p>
            </div>
          </div>

          <div className="px-4 pb-4 pt-1 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                haptics.tap('light');
                onDeclineFriend(friendRequest);
              }}
              className="tactile-25d tactile-25d-interactive h-11 rounded-2xl bg-white border-[#CBD5E1] text-[#475569] text-[12.5px] font-black uppercase tracking-wide inline-flex items-center justify-center gap-1.5"
              style={{ ['--lip-color' as string]: '#CBD5E1' }}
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
              className="tactile-25d tactile-25d-interactive h-11 rounded-2xl bg-[#22C55E] border-[#16A34A] text-white text-[12.5px] font-black uppercase tracking-wide inline-flex items-center justify-center gap-1.5"
              style={{ ['--lip-color' as string]: '#16A34A' }}
            >
              <Check className="w-4 h-4" strokeWidth={2.6} />
              <span>{busy ? 'Saving...' : 'Accept'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
