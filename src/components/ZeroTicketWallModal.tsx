// Clean 0-Silver-Ticket Wall & Golden Unlock Upgrade Modal
// Triggered when a player tries to open/start a room with 0 Silver Tickets,
// or taps a Golden-only customization option (4–6 rounds, Pro, US/UK, 3–4 players, Blitz).
import React, { useState } from 'react';
import { Clock, Crown, Headphones, PlayCircle, Star, Ticket, X } from 'lucide-react';
import { haptics } from '../services/tgServerless';
import {
  purchaseStarsSku,
  type TicketWalletState,
} from '../services/ticketClient';
import { isLiveAdsConfigured, runRewardedAdWaterfall } from '../services/adWaterfall';

interface ZeroTicketWallModalProps {
  mode: 'silver_empty' | 'gold_required' | null;
  reasonLabel?: string;
  userId: string;
  walletState: TicketWalletState;
  onWalletUpdated: (next: TicketWalletState) => void;
  onUseGoldenTicket?: () => void;
  onPlaySoloFree?: () => void;
  onOpenFullShop: () => void;
  onClose: () => void;
}

export function ZeroTicketWallModal({
  mode,
  reasonLabel,
  userId,
  walletState,
  onWalletUpdated,
  onUseGoldenTicket,
  onPlaySoloFree,
  onOpenFullShop,
  onClose,
}: ZeroTicketWallModalProps) {
  const [busy, setBusy] = useState<'ad' | 'stars' | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  if (!mode) return null;

  const { wallet } = walletState;
  const adsReady = isLiveAdsConfigured();
  const canWatchAd = adsReady && !wallet.isPro && wallet.adsRemainingToday > 0 && wallet.adCooldownSecLeft <= 0;

  const handleWatchAd = async () => {
    if (busy || !canWatchAd) return;
    haptics.tap('medium');
    setBusy('ad');
    setStatusMsg(null);
    try {
      const res = await runRewardedAdWaterfall({
        userId,
        rewardType: 'silver_ticket',
      });
      if (res.state) onWalletUpdated(res.state);
      if (res.ok) {
        haptics.success();
        setStatusMsg(res.message);
        window.setTimeout(() => onClose(), 850);
      } else {
        setStatusMsg(res.message);
      }
    } finally {
      setBusy(null);
    }
  };

  const handleQuickGoldPack = async () => {
    if (busy) return;
    haptics.tap('medium');
    setBusy('stars');
    setStatusMsg(null);
    try {
      const res = await purchaseStarsSku('gold_pack_3');
      onWalletUpdated(res.state);
      if (res.ok) {
        haptics.success();
        setStatusMsg('+3 Golden Tickets added!');
        window.setTimeout(() => onClose(), 850);
      } else if (res.status !== 'cancelled') {
        setStatusMsg(res.error || 'Could not open Telegram Stars checkout.');
      }
    } finally {
      setBusy(null);
    }
  };

  const isGoldWall = mode === 'gold_required';

  return (
    <div
      className="fixed inset-0 z-[80] bg-slate-900/40 flex items-center justify-center p-5"
      role="alertdialog"
      aria-modal="true"
      aria-label={isGoldWall ? 'Golden Ticket feature' : 'Out of Silver Tickets'}
      onClick={onClose}
    >
      <div
        className="spring-pop w-full max-w-[348px] rounded-[28px] bg-white border border-[#E2E8F0] shadow-[0_24px_60px_rgba(15,23,42,0.22)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 pt-5 pb-4 space-y-3 text-center">
          <div className="flex justify-end -mt-1 -mr-1">
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 rounded-full bg-[#F1F5F9] flex items-center justify-center text-[#64748B]"
              aria-label="Close"
            >
              <X className="w-3.5 h-3.5" strokeWidth={2.5} />
            </button>
          </div>

          <div
            className={`w-12 h-12 rounded-2xl mx-auto flex items-center justify-center border ${
              isGoldWall
                ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#D97706]'
                : 'bg-[#F0F9FF] border-[#BAE6FD] text-[#0284C7]'
            }`}
          >
            {isGoldWall ? (
              <Crown className="w-6 h-6" strokeWidth={2.1} />
            ) : (
              <Ticket className="w-6 h-6" strokeWidth={2.1} />
            )}
          </div>

          <div className="space-y-1">
            <h3 className="text-[17px] font-black text-[#0F172A] tracking-tight">
              {isGoldWall ? 'Golden Ticket Room' : 'Out of Silver Tickets'}
            </h3>
            <p className="text-[12px] font-medium text-[#64748B] leading-relaxed">
              {isGoldWall
                ? reasonLabel ||
                  'Unlock up to 4 Squad players, 6 rounds, Pro x1.25 mode, and all accents. Your invited friends join free.'
                : 'Your 5 daily Silver Tickets refill every day. Grab +1 ticket with a quick ad or unlock full Golden Rooms.'}
            </p>
          </div>

          {statusMsg && (
            <p className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2 text-[11.5px] font-bold text-[#0F172A]">
              {statusMsg}
            </p>
          )}

          <div className="space-y-2 pt-1">
            {!isGoldWall && adsReady && (
              <button
                type="button"
                disabled={!canWatchAd || busy !== null}
                onClick={handleWatchAd}
                className={`w-full h-11 rounded-2xl border text-[13px] font-black inline-flex items-center justify-center gap-2 transition-transform active:scale-[0.98] ${
                  canWatchAd
                    ? 'bg-[#0EA5E9] border-[#0284C7] text-white'
                    : 'bg-[#F1F5F9] border-[#E2E8F0] text-[#94A3B8] cursor-not-allowed'
                }`}
              >
                {wallet.adCooldownSecLeft > 0 ? (
                  <Clock className="w-4 h-4" />
                ) : (
                  <PlayCircle className="w-4 h-4" strokeWidth={2.2} />
                )}
                <span>
                  {busy === 'ad'
                    ? 'Loading Ad...'
                    : wallet.adCooldownSecLeft > 0
                    ? `Ad Ready in ${wallet.adCooldownSecLeft}s`
                    : wallet.adsRemainingToday <= 0
                    ? 'Daily Ad Limit Reached (5/5)'
                    : 'Watch 15s Ad → +1 Silver'}
                </span>
              </button>
            )}
            {!isGoldWall && !adsReady && (
              <div className="w-full rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2 text-[11.5px] font-semibold text-[#64748B]">
                Rewarded ads activating soon — practice Solo free or unlock Golden Packs below.
              </div>
            )}

            {!isGoldWall && wallet.goldenTickets >= 1 && onUseGoldenTicket && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  haptics.tap('medium');
                  onUseGoldenTicket();
                }}
                className="w-full h-11 rounded-2xl bg-[#FFFBEB] border border-[#FCD34D] text-[#92400E] text-[13px] font-black inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
              >
                <Crown className="w-4 h-4 text-[#D97706]" />
                <span>Open with Golden Ticket ({wallet.goldenTickets} left)</span>
              </button>
            )}

            <button
              type="button"
              disabled={busy !== null}
              onClick={handleQuickGoldPack}
              className="w-full h-11 rounded-2xl bg-[#D97706] border border-[#B45309] text-white text-[13px] font-black inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
            >
              <Star className="w-4 h-4 text-[#FEF08A] fill-[#FEF08A]" />
              <span>{busy === 'stars' ? 'Opening Stars...' : '3 Golden Tickets · 35 Stars'}</span>
            </button>

            {!isGoldWall && onPlaySoloFree && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  haptics.tap('light');
                  onPlaySoloFree();
                }}
                className="w-full h-10 rounded-2xl bg-[#F0FDFA] border border-[#99F6E4] text-[#0F766E] text-[12px] font-black inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
              >
                <Headphones className="w-3.5 h-3.5" strokeWidth={2.2} />
                <span>Practice Solo Free (0 Tickets · +1 Task)</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFullShop();
              }}
              className="w-full h-9 rounded-xl text-[12px] font-bold text-[#0284C7]"
            >
              View All Packs, PRO &amp; Free Tasks
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
