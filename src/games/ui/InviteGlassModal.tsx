// Global Incoming Invite Liquid Glass Modal (Revision 20A)
// Mounted at app root so an IN_APP player sees incoming invites on ANY tab,
// complete with the inviter's real PlayerAvatar, Rank badge, and Tokens.
import React, { useEffect, useState } from 'react';
import type { GameInvite } from '../core/types';
import { getGameManifest } from '../core/registry';
import { haptics } from '../../services/tgServerless';
import { TokenCoinEmblem } from './GameIcons';
import { PlayerAvatar } from './PlayerAvatar';

interface InviteGlassModalProps {
  invite: GameInvite | null;
  busy?: boolean;
  onAccept: (invite: GameInvite) => void;
  onDecline: (invite: GameInvite) => void;
}

export function InviteGlassModal({
  invite,
  busy = false,
  onAccept,
  onDecline,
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

  if (!invite) return null;

  const manifest = getGameManifest(invite.gameId);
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
        className="spring-pop w-full max-w-[310px] rounded-[28px] overflow-hidden border border-white/80 shadow-[0_24px_64px_rgba(15,23,42,0.28)]"
        style={{
          background:
            'linear-gradient(180deg, rgba(255,255,255,0.90) 0%, rgba(241,245,249,0.84) 100%)',
          backdropFilter: 'blur(28px) saturate(190%)',
          WebkitBackdropFilter: 'blur(28px) saturate(190%)',
        }}
      >
        <div className="px-5 pt-5 pb-4 text-center space-y-2.5 flex flex-col items-center">
          <PlayerAvatar
            userId={invite.hostUserId}
            displayName={invite.hostDisplayName}
            avatarUrl={invite.hostAvatarUrl || invite.hostPhotoUrl}
            isOnline={true}
            size="lg"
          />

          <div className="space-y-1">
            <h2 className="text-[16.5px] font-black text-[#0F172A] leading-snug">
              {invite.hostDisplayName} challenged you
            </h2>
            <p className="text-[12.5px] font-bold text-[#475569] leading-snug">
              {manifest?.title || 'Friendly Match'} · Room{' '}
              <span className="num-tabular font-black text-[#0F172A]">{invite.roomCode}</span>
            </p>
            {(invite.hostRankTier || typeof invite.hostTokens === 'number') && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/75 border border-white text-[10.5px] font-black text-[#334155]">
                {invite.hostRankTier && <span>{invite.hostRankTier}</span>}
                {typeof invite.hostTokens === 'number' && (
                  <>
                    {invite.hostRankTier && <span className="text-[#CBD5E1]">·</span>}
                    <span className="inline-flex items-center gap-0.5 num-tabular">
                      <TokenCoinEmblem className="w-3.5 h-3.5" />
                      {invite.hostTokens}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="w-full space-y-1 pt-1">
            <div className="h-1.5 rounded-full bg-slate-900/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-[#0EA5E9] transition-all duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <p className="text-[10.5px] font-extrabold text-[#64748B] num-tabular">
              Expires in {secondsLeft}s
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
            {busy ? 'Joining...' : 'Join Match'}
          </button>
        </div>
      </div>
    </div>
  );
}
