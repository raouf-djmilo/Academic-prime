// Clean 0-Silver-Ticket Wall & Golden Unlock Upgrade Modal
// Triggered when a player tries to open/start a room with 0 Silver Tickets,
// or taps a Golden-only customization option (4–6 rounds, Pro, US/UK, 3–4 players, Blitz).
import React, { useRef, useState } from 'react';
import { Clock, Headphones, PlayCircle, X } from 'lucide-react';
import { haptics } from '../services/tgServerless';
import {
  purchaseStarsSku,
  type TicketWalletState,
} from '../services/ticketClient';
import { isLiveAdsConfigured, runRewardedAdWaterfall } from '../services/adWaterfall';
import { TelegramStarIcon } from './icons/TelegramStarIcon';
import { TicketIcon } from './icons/TicketIcon';
import { TicketRewardBurst, type TicketRewardBurstEvent } from './TicketRewardBurst';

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
  const [burstEvent, setBurstEvent] = useState<TicketRewardBurstEvent | null>(null);
  const burstSeqRef = useRef(0);

  if (!mode) return null;

  const { wallet } = walletState;
  const adsMode = walletState.adsMode || 'off';
  const adsReady = isLiveAdsConfigured(adsMode);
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
        adsMode,
        isAcademicPro: wallet.isPro,
      });
      if (res.state) onWalletUpdated(res.state);
      if (res.ok) {
        burstSeqRef.current += 1;
        setBurstEvent({ id: burstSeqRef.current, variant: 'silver', amount: res.silverAdded || 1 });
        setStatusMsg(res.message);
        window.setTimeout(() => onClose(), 950);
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
      const res = await purchaseStarsSku('golden_5');
      onWalletUpdated(res.state);
      if (res.ok) {
        haptics.success();
        setStatusMsg('+5 Golden Tickets added!');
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
        className="spring-pop w-full max-w-[348px] rounded-[28px] bg-white border border-slate-200 shadow-[0_24px_60px_rgba(15,23,42,0.18)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 pt-5 pb-4 space-y-3 text-center">
          <div className="flex justify-end -mt-1 -mr-1">
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 active:scale-[0.98] transition-transform"
              aria-label="Close"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          </div>

          <div className="w-14 h-14 mx-auto flex items-center justify-center">
            <TicketIcon variant={isGoldWall ? 'gold' : 'silver'} size={50} />
          </div>

          <div className="space-y-1">
            <h3 className="text-[17px] font-bold text-[#0F172A] tracking-tight">
              {isGoldWall ? 'Golden Ticket Room' : 'Out of Silver Tickets'}
            </h3>
            <p className="text-[12px] font-normal text-slate-500 leading-relaxed">
              {isGoldWall
                ? reasonLabel ||
                  'Unlock up to 4 Squad players, 6 rounds, Pro x1.25 mode, and all accents. Your invited friends join free.'
                : 'Your 5 daily Silver Tickets refill every day. Practice Solo free or unlock full Golden Rooms.'}
            </p>
          </div>

          {statusMsg && (
            <p className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-[11.5px] font-semibold text-slate-700">
              {statusMsg}
            </p>
          )}

          <div className="space-y-2 pt-1">
            {!isGoldWall && adsReady && (
              <button
                type="button"
                disabled={!canWatchAd || busy !== null}
                onClick={handleWatchAd}
                className={`w-full h-11 rounded-2xl text-[13px] font-extrabold inline-flex items-center justify-center gap-2 ${
                  canWatchAd
                    ? 'tactile-25d tactile-25d-interactive'
                    : 'bg-slate-100 border border-slate-200 text-slate-400 cursor-not-allowed'
                }`}
                style={
                  canWatchAd
                    ? {
                        backgroundColor: '#0F8B7D',
                        borderColor: '#0B6B60',
                        color: '#FFFFFF',
                        ['--lip-color' as string]: '#09554C',
                      }
                    : undefined
                }
              >
                {wallet.adCooldownSecLeft > 0 ? (
                  <Clock className="w-4 h-4" strokeWidth={1.75} />
                ) : (
                  <PlayCircle className="w-4 h-4" strokeWidth={1.75} />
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
              <div className="w-full rounded-2xl bg-slate-50 border border-slate-200 px-3 py-2 text-[11.5px] font-medium text-slate-500">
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
                className="w-full h-11 rounded-2xl bg-[#FEFCE8]/60 border border-[#EAB308]/40 text-[#854D0E] text-[13px] font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
              >
                <TicketIcon variant="gold" size={22} />
                <span>Open with Golden Ticket ({wallet.goldenTickets} left)</span>
              </button>
            )}

            <button
              type="button"
              disabled={busy !== null}
              onClick={handleQuickGoldPack}
              className="w-full h-11 rounded-2xl border text-white text-[13px] font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.98] active:brightness-95 transition-all disabled:opacity-60"
              style={{
                background: 'linear-gradient(135deg, #0EA5E9 0%, #0284C7 100%)',
                borderColor: '#0284C7',
                boxShadow: '0 2px 8px rgba(2, 132, 199, 0.22)',
              }}
            >
              <TelegramStarIcon size={18} />
              <span>{busy === 'stars' ? 'Opening Stars...' : '5 Golden Tickets · 49'}</span>
            </button>

            {!isGoldWall && onPlaySoloFree && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  haptics.tap('light');
                  onPlaySoloFree();
                }}
                className="w-full h-10 rounded-2xl bg-teal-50/60 border border-teal-200/80 text-[#0F766E] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
              >
                <Headphones className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>Practice Solo Free (0 Tickets · +1 Task)</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFullShop();
              }}
              className="w-full h-9 rounded-xl text-[12px] font-semibold text-[#0F8B7D]"
            >
              View All Packs, PRO &amp; Free Tasks
            </button>
          </div>
        </div>
      </div>
      <TicketRewardBurst event={burstEvent} onDone={() => setBurstEvent(null)} />
    </div>
  );
}
