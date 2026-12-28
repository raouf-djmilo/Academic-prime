// Minimal Scannable Arena Tickets Sheet (v41.3 — Unified TicketIcon SVG, Compact Header Balance, Zero Clutter)
// - Removes redundant big balance cards & comparison box; puts 1-line SVG balance cleanly in header
// - Every task, milestone, and Telegram Stars SKU fits a crisp 1-line subtitle (4-6 words)
import React, { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Crown,
  Flame,
  PlayCircle,
  Shield,
  Star,
  Users,
  X,
} from 'lucide-react';
import { haptics } from '../services/tgServerless';
import {
  claimDailyTaskTicket,
  claimFreeTasteGoldenTicket,
  fetchTicketWallet,
  purchaseStarsSku,
  type StarsSkuItem,
  type TicketWalletState,
} from '../services/ticketClient';
import { isLiveAdsConfigured, runRewardedAdWaterfall } from '../services/adWaterfall';
import { TicketIcon } from './icons/TicketIcon';

interface TicketShopSheetProps {
  isOpen: boolean;
  userId: string;
  walletState: TicketWalletState;
  onWalletUpdated: (next: TicketWalletState) => void;
  onClose: () => void;
}

const SHORT_SKU_COPY: Record<StarsSkuItem['sku'], { title: string; subtitle: string }> = {
  gold_pack_3: {
    title: '3 Golden Tickets',
    subtitle: '4P Squad · 6 Rounds · Pro',
  },
  gold_pack_10: {
    title: '10 Golden Tickets',
    subtitle: 'Best value for squad rooms',
  },
  academic_pro_30d: {
    title: 'Academic PRO · 30d',
    subtitle: 'Unlimited Golden · 1.5x · No Ads',
  },
  streak_freeze_1: {
    title: 'Streak Freeze',
    subtitle: 'Protects 1 missed day',
  },
};

function formatCountdown(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export function TicketShopSheet({
  isOpen,
  userId,
  walletState,
  onWalletUpdated,
  onClose,
}: TicketShopSheetProps) {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; tone: 'teal' | 'slate' | 'amber' } | null>(null);
  const [cooldownSec, setCooldownSec] = useState(walletState.wallet.adCooldownSecLeft || 0);

  const showNotice = (text: string, tone: 'teal' | 'slate' | 'amber' = 'slate') => {
    setNotice({ text, tone });
    window.setTimeout(() => setNotice(null), 3600);
  };

  useEffect(() => {
    if (!isOpen) return;
    setCooldownSec(walletState.wallet.adCooldownSecLeft || 0);
    fetchTicketWallet()
      .then((fresh) => {
        onWalletUpdated(fresh);
        setCooldownSec(fresh.wallet.adCooldownSecLeft || 0);
        if (fresh.sweptAdSilver && fresh.sweptAdSilver > 0) {
          showNotice(`+${fresh.sweptAdSilver} Silver Ticket added!`, 'teal');
        }
      })
      .catch(() => {});
  }, [isOpen]);

  useEffect(() => {
    setCooldownSec(walletState.wallet.adCooldownSecLeft || 0);
  }, [walletState.wallet.adCooldownSecLeft]);

  useEffect(() => {
    if (!isOpen || cooldownSec <= 0) return;
    const id = window.setInterval(() => {
      setCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [isOpen, cooldownSec > 0]);

  if (!isOpen) return null;

  const { wallet, tasksProgress, freeTaste, catalog } = walletState;
  const adsReady = isLiveAdsConfigured();
  const canWatchAd = adsReady && !wallet.isPro && wallet.adsRemainingToday > 0 && cooldownSec <= 0;

  const handleWatchAd = async () => {
    if (busyKey || !canWatchAd) return;
    haptics.tap('medium');
    setBusyKey('watch_ad');
    try {
      const res = await runRewardedAdWaterfall({
        userId,
        rewardType: 'silver_ticket',
      });
      if (res.state) {
        onWalletUpdated(res.state);
        setCooldownSec(res.state.wallet.adCooldownSecLeft || 0);
      }
      if (res.ok) {
        haptics.success();
        showNotice(res.message, 'teal');
      } else {
        showNotice(res.message, 'amber');
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleClaimTask = async (taskId: 'solo_round' | 'invite_friend') => {
    if (busyKey) return;
    haptics.tap('medium');
    setBusyKey(`task_${taskId}`);
    try {
      const res = await claimDailyTaskTicket(taskId);
      onWalletUpdated(res.state);
      if (res.ok) {
        haptics.success();
        showNotice('+1 Silver Ticket claimed!', 'teal');
      } else {
        showNotice(res.error || 'Complete the task first.', 'amber');
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleClaimTaste = async (milestone: 'streak_5' | 'friends_2') => {
    if (busyKey) return;
    haptics.tap('medium');
    setBusyKey(`taste_${milestone}`);
    try {
      const res = await claimFreeTasteGoldenTicket(milestone);
      onWalletUpdated(res.state);
      if (res.ok) {
        haptics.success();
        showNotice('+1 Free Golden Ticket unlocked!', 'teal');
      } else {
        showNotice(res.error || 'Milestone not reached yet.', 'amber');
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleBuySku = async (item: StarsSkuItem) => {
    if (busyKey) return;
    haptics.tap('medium');
    setBusyKey(`sku_${item.sku}`);
    try {
      const res = await purchaseStarsSku(item.sku);
      onWalletUpdated(res.state);
      if (res.ok) {
        haptics.success();
        showNotice(
          item.proDays > 0
            ? 'Academic PRO activated!'
            : item.goldenTickets > 0
            ? `+${item.goldenTickets} Golden Tickets added!`
            : 'Streak Freeze added!',
          'teal'
        );
      } else if (res.status !== 'cancelled') {
        showNotice(res.error || 'Checkout could not be completed.', 'amber');
      }
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-900/40 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Arena Tickets and Shop"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[430px] max-h-[86dvh] rounded-t-[28px] sm:rounded-[28px] bg-[#F8FAFC] border border-slate-200 shadow-[0_24px_60px_rgba(15,23,42,0.18)] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header with Single-Line Unified Ticket SVG Balance */}
        <div className="px-4 py-3.5 bg-white border-b border-slate-200 space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-[16px] font-black text-[#0F172A] leading-tight">
                Arena Tickets
              </h2>
              <p className="text-[11px] font-medium text-slate-500">
                Host pays 1 · Friends free
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                haptics.tap('light');
                onClose();
              }}
              className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600 active:scale-[0.98] transition-transform shrink-0"
              aria-label="Close tickets shop"
            >
              <X className="w-4 h-4" strokeWidth={1.75} />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-full bg-slate-50 border border-slate-200/80">
            <div className="inline-flex items-center gap-2.5 num-tabular">
              <span className="inline-flex items-center gap-1.5 text-[12.5px] font-extrabold text-slate-800">
                <TicketIcon variant="silver" size={18} />
                <span>{wallet.isPro ? '∞' : wallet.silverTotal}</span>
              </span>
              <span className="w-px h-3.5 bg-slate-200" aria-hidden="true" />
              <span className="inline-flex items-center gap-1.5 text-[12.5px] font-extrabold text-[#B45309]">
                <TicketIcon variant="gold" size={18} />
                <span>{wallet.isPro ? `PRO ${wallet.proDaysLeft}d` : wallet.goldenTickets}</span>
              </span>
            </div>
            <span className="text-[10.5px] font-semibold text-slate-500 num-tabular">
              {wallet.isPro ? 'Unlimited rooms' : 'Refills 5/day'}
            </span>
          </div>
        </div>

        {/* Scrollable Minimal Sections */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]">
          {notice && (
            <div
              className={`rounded-2xl px-3.5 py-2 text-[12px] font-semibold border ${
                notice.tone === 'teal'
                  ? 'bg-teal-50/70 border-teal-200 text-[#0F766E]'
                  : notice.tone === 'amber'
                  ? 'bg-[#FEFCE8]/70 border-[#EAB308]/35 text-[#854D0E]'
                  : 'bg-white border-slate-200 text-slate-700'
              }`}
            >
              {notice.text}
            </div>
          )}

          {/* Section 1: Earn Silver (Ultra-Compact Single-Line Rows) */}
          {!wallet.isPro && (
            <section className="rounded-[20px] bg-white border border-slate-200 p-3 space-y-2">
              <div className="flex items-center gap-1.5 px-0.5">
                <TicketIcon variant="silver" size={16} />
                <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-700">
                  Earn Silver
                </h3>
              </div>

              <div className="divide-y divide-slate-100">
                {(
                  [
                    {
                      id: 'solo_round' as const,
                      title: 'Daily Solo or Lesson',
                      status: tasksProgress.solo_round,
                    },
                    {
                      id: 'invite_friend' as const,
                      title: 'Play with a Friend',
                      status: tasksProgress.invite_friend,
                    },
                  ] as const
                ).map((t) => (
                  <div
                    key={t.id}
                    className="py-2 first:pt-1 flex items-center justify-between gap-2"
                  >
                    <p className="text-[12.5px] font-semibold text-slate-700 truncate">{t.title}</p>
                    <button
                      type="button"
                      disabled={t.status.claimed || !t.status.completed || busyKey !== null}
                      onClick={() => handleClaimTask(t.id)}
                      className={`h-7 px-3 rounded-full text-[11px] font-semibold shrink-0 border transition-transform ${
                        t.status.claimed
                          ? 'bg-teal-50/70 border-teal-200 text-[#0F766E]'
                          : t.status.completed
                          ? 'bg-[#0F8B7D] border-[#0F8B7D] text-white active:scale-[0.98]'
                          : 'bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed'
                      }`}
                    >
                      {t.status.claimed ? (
                        <span className="inline-flex items-center gap-1">
                          <Check className="w-3 h-3" strokeWidth={1.75} />
                          Done
                        </span>
                      ) : busyKey === `task_${t.id}` ? (
                        '...'
                      ) : t.status.completed ? (
                        'Claim +1'
                      ) : (
                        '+1'
                      )}
                    </button>
                  </div>
                ))}

                {/* Compact Single-Line Short Ad Row */}
                <div className="pt-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {cooldownSec > 0 ? (
                      <Clock className="w-4 h-4 text-slate-400 shrink-0" strokeWidth={1.75} />
                    ) : (
                      <PlayCircle
                        className={`w-4 h-4 shrink-0 ${canWatchAd ? 'text-[#0F8B7D]' : 'text-slate-400'}`}
                        strokeWidth={1.75}
                      />
                    )}
                    <p className="text-[12.5px] font-semibold text-slate-700 truncate">
                      {!adsReady
                        ? 'Short Ad · Activating soon'
                        : busyKey === 'watch_ad'
                        ? 'Loading ad...'
                        : cooldownSec > 0
                        ? `Short Ad · ${formatCountdown(cooldownSec)}`
                        : wallet.adsRemainingToday <= 0
                        ? 'Short Ad · 5/5 used'
                        : `Short Ad · ${wallet.adsRemainingToday}/${wallet.adsDailyMax} left`}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!canWatchAd || busyKey !== null}
                    onClick={handleWatchAd}
                    className={`h-7 px-3 rounded-full text-[11px] font-semibold shrink-0 border transition-transform ${
                      canWatchAd
                        ? 'bg-teal-50/70 border-teal-200 text-[#0F766E] active:scale-[0.98]'
                        : 'bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    {adsReady ? '+1' : 'Soon'}
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* Section 2: Free Golden (2 Compact Rows) */}
          <section className="rounded-[20px] bg-white border border-slate-200 p-3 space-y-2">
            <div className="flex items-center gap-1.5 px-0.5">
              <TicketIcon variant="gold" size={16} />
              <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-700">
                Free Golden
              </h3>
            </div>

            <div className="space-y-2">
              {(
                [
                  {
                    id: 'streak_5' as const,
                    Icon: Flame,
                    label: `${freeTaste.streak5.target}-Day Streak`,
                    current: freeTaste.streak5.current,
                    target: freeTaste.streak5.target,
                    claimable: freeTaste.streak5.claimable,
                  },
                  {
                    id: 'friends_2' as const,
                    Icon: Users,
                    label: `${freeTaste.friends2.target} Active Friends`,
                    current: freeTaste.friends2.current,
                    target: freeTaste.friends2.target,
                    claimable: freeTaste.friends2.claimable,
                  },
                ] as const
              ).map(({ id, Icon, label, current, target, claimable }) => {
                const pct = Math.min(100, Math.round((current / Math.max(1, target)) * 100));
                return (
                  <div
                    key={id}
                    className="rounded-xl bg-slate-50/70 border border-slate-200/70 px-3 py-2 flex items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] font-semibold text-slate-800 inline-flex items-center gap-1.5 truncate">
                          <Icon className="w-3.5 h-3.5 text-slate-500 shrink-0" strokeWidth={1.75} />
                          {label}
                        </span>
                        <span className="text-[10.5px] font-semibold text-slate-500 num-tabular shrink-0">
                          {Math.min(current, target)}/{target}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-200/70 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            claimable ? 'bg-[#0F8B7D]' : 'bg-amber-500/70'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!claimable || busyKey !== null}
                      onClick={() => handleClaimTaste(id)}
                      className={`h-7 px-3 rounded-full text-[11px] font-semibold shrink-0 border transition-transform ${
                        claimable
                          ? 'bg-[#0F8B7D] border-[#0F8B7D] text-white active:scale-[0.98]'
                          : 'bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed'
                      }`}
                    >
                      {busyKey === `taste_${id}` ? '...' : claimable ? 'Claim +1' : '+1'}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Section 3: Golden Packs & PRO (Strictly 1-Line 4-6 Word Subtitles) */}
          <section className="rounded-[20px] bg-white border border-slate-200 p-3 space-y-2">
            <div className="flex items-center justify-between px-0.5">
              <div className="inline-flex items-center gap-1.5">
                <TicketIcon variant="gold" size={16} />
                <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-700">
                  Golden Packs &amp; PRO
                </h3>
              </div>
              <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-slate-500">
                <Star className="w-3 h-3 text-[#B45309]" strokeWidth={1.75} />
                Stars
              </span>
            </div>

            <div className="space-y-1.5">
              {catalog.map((item) => {
                const isProSku = item.proDays > 0;
                const isFreeze = item.streakFreezes > 0;
                const copy = SHORT_SKU_COPY[item.sku] || {
                  title: item.title,
                  subtitle: item.description,
                };
                return (
                  <div
                    key={item.sku}
                    className={`rounded-2xl border px-3 py-2.5 flex items-center justify-between gap-2.5 ${
                      isProSku
                        ? 'bg-teal-50/40 border-teal-200/80'
                        : 'bg-slate-50/70 border-slate-200/70'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-8 h-8 rounded-xl bg-white border border-slate-200/80 flex items-center justify-center shrink-0">
                        {isProSku ? (
                          <Crown className="w-4 h-4 text-[#0F8B7D]" strokeWidth={1.75} />
                        ) : isFreeze ? (
                          <Shield className="w-4 h-4 text-slate-500" strokeWidth={1.75} />
                        ) : (
                          <TicketIcon variant="gold" size={18} />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[12.5px] font-bold text-[#0F172A] leading-tight truncate">
                          {copy.title}
                        </p>
                        <p className="text-[11px] font-medium text-slate-500 leading-tight truncate mt-0.5">
                          {copy.subtitle}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={() => handleBuySku(item)}
                      className={`h-8 px-3 rounded-xl text-[12px] font-bold inline-flex items-center gap-1 shrink-0 border transition-transform active:scale-[0.98] disabled:opacity-50 ${
                        isProSku
                          ? 'bg-[#0F8B7D] border-[#0F8B7D] text-white'
                          : 'bg-slate-900 border-slate-900 text-white'
                      }`}
                    >
                      <Star
                        className={`w-3 h-3 ${isProSku ? 'text-white/90' : 'text-amber-300'}`}
                        strokeWidth={1.75}
                      />
                      <span className="num-tabular">
                        {busyKey === `sku_${item.sku}` ? '...' : item.starsPrice}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
