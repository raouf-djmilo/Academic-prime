// Luminous Slate Ticket Shop, Daily Free Tasks & Free Taste Loop Sheet (v41.2 — Unified Minimal Style)
// - Zero AI/engine jargon: clean Silver Ticket vs Golden Ticket game economy
// - Simple line Lucide icons (strokeWidth=1.75), calm slate/teal/#A16207 muted gold, ZERO neon
// - 100% Opt-in Rewarded Ad with live 3-minute cooldown timer & pre-approval calm state
import React, { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Crown,
  Flame,
  Gift,
  PlayCircle,
  Shield,
  Star,
  Ticket,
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

interface TicketShopSheetProps {
  isOpen: boolean;
  userId: string;
  walletState: TicketWalletState;
  onWalletUpdated: (next: TicketWalletState) => void;
  onClose: () => void;
}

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
          showNotice(`+${fresh.sweptAdSilver} Silver Ticket added from your completed ad!`, 'teal');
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
        showNotice(res.error || 'Complete the task first to claim.', 'amber');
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
            ? 'Academic PRO activated! Enjoy unlimited Golden Rooms.'
            : item.goldenTickets > 0
            ? `+${item.goldenTickets} Golden Tickets added!`
            : 'Streak Freeze added to your account!',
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
        className="w-full max-w-[430px] max-h-[88dvh] rounded-t-[28px] sm:rounded-[28px] bg-[#F8FAFC] border border-slate-200 shadow-[0_24px_60px_rgba(15,23,42,0.18)] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Solid Sticky Header */}
        <div className="px-4 py-3.5 bg-white border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-center text-slate-600 shrink-0">
              <Ticket className="w-4.5 h-4.5" strokeWidth={1.75} />
            </div>
            <div className="min-w-0">
              <h2 className="text-[15.5px] font-bold text-[#0F172A] leading-tight">
                Arena Tickets
              </h2>
              <p className="text-[11px] font-medium text-slate-500 truncate">
                Host pays 1 ticket · Friends join free
              </p>
            </div>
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

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3.5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]">
          {notice && (
            <div
              className={`rounded-2xl px-3.5 py-2.5 text-[12px] font-semibold border ${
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

          {/* Balance Summary Strip */}
          <section className="grid grid-cols-2 gap-2.5">
            <div className="rounded-2xl bg-white border border-slate-200 p-3 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                  Silver Tickets
                </span>
                <Ticket className="w-3.5 h-3.5 text-slate-500" strokeWidth={1.75} />
              </div>
              <p className="text-[22px] font-bold text-[#0F172A] num-tabular leading-none">
                {wallet.isPro ? '∞' : wallet.silverTotal}
              </p>
              <p className="text-[10.5px] font-medium text-slate-500">
                {wallet.isPro
                  ? 'PRO Unlimited'
                  : `${wallet.silverFreeDaily}/${wallet.dailySilverMax} daily${wallet.silverBonus > 0 ? ` + ${wallet.silverBonus} bonus` : ''}`}
              </p>
            </div>

            <div className="rounded-2xl bg-[#FEFCE8]/45 border border-[#EAB308]/35 p-3 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[#A16207]">
                  {wallet.isPro ? 'Academic PRO' : 'Golden Tickets'}
                </span>
                <Crown className="w-3.5 h-3.5 text-[#A16207]" strokeWidth={1.75} />
              </div>
              <p className="text-[22px] font-bold text-[#854D0E] num-tabular leading-none">
                {wallet.isPro ? `${wallet.proDaysLeft}d` : wallet.goldenTickets}
              </p>
              <p className="text-[10.5px] font-medium text-[#A16207]">
                {wallet.isPro ? 'All Golden rooms free' : '4P Squad · 6R · Pro'}
              </p>
            </div>
          </section>

          {/* Ticket Rules Comparison Mini-Card (100% Game-Facing, Zero AI Jargon) */}
          <section className="rounded-2xl bg-white border border-slate-200 px-3.5 py-2.5 text-[11px] text-slate-600 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-800">Silver Ticket</span>
              <span className="font-medium text-right">2 Players · Up to 3 Rounds · Normal</span>
            </div>
            <div className="border-t border-slate-100 pt-1.5 flex items-center justify-between gap-2">
              <span className="font-semibold text-[#A16207]">Golden Ticket</span>
              <span className="font-medium text-slate-700 text-right">2–4 Squad · Up to 6 Rounds · Pro &amp; Accents</span>
            </div>
          </section>

          {/* Earn Free Silver Tickets (Opt-In Ad + Non-Ad Tasks) */}
          {!wallet.isPro && (
            <section className="rounded-3xl bg-white border border-slate-200 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-[11.5px] font-bold uppercase tracking-wider text-slate-800">
                  Earn Silver Tickets
                </h3>
                <span className="text-[10.5px] font-medium text-slate-500 num-tabular">
                  Refills 5/day
                </span>
              </div>

              {/* Opt-in 15s Rewarded Ad Button — Calm Minimal Styling */}
              <button
                type="button"
                disabled={!canWatchAd || busyKey !== null}
                onClick={handleWatchAd}
                className={`w-full rounded-2xl p-3 border flex items-center justify-between gap-3 text-left transition-transform ${
                  canWatchAd
                    ? 'bg-white border-teal-200/80 text-slate-800 active:scale-[0.98]'
                    : 'bg-slate-50/70 border-slate-200 text-slate-400 cursor-not-allowed'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                      canWatchAd
                        ? 'bg-teal-50/70 border-teal-200/70 text-[#0F8B7D]'
                        : 'bg-slate-100 border-slate-200/70 text-slate-400'
                    }`}
                  >
                    {cooldownSec > 0 ? (
                      <Clock className="w-4 h-4" strokeWidth={1.75} />
                    ) : (
                      <PlayCircle className="w-4.5 h-4.5" strokeWidth={1.75} />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p
                      className={`text-[12.5px] font-semibold leading-tight ${
                        canWatchAd ? 'text-[#0F172A]' : 'text-slate-600'
                      }`}
                    >
                      {!adsReady
                        ? 'Rewarded ads activating soon'
                        : busyKey === 'watch_ad'
                        ? 'Loading ad...'
                        : cooldownSec > 0
                        ? `Next ad ready in ${formatCountdown(cooldownSec)}`
                        : wallet.adsRemainingToday <= 0
                        ? 'Daily ad limit reached'
                        : 'Watch a short ad → +1 Silver'}
                    </p>
                    <p className="text-[10.5px] font-medium text-slate-500 num-tabular">
                      {!adsReady
                        ? 'Daily 5 Silver refills & free tasks are active now'
                        : `${wallet.adsRemainingToday}/${wallet.adsDailyMax} available today`}
                    </p>
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold shrink-0 ${
                    canWatchAd
                      ? 'bg-teal-50/70 border-teal-200/80 text-[#0F766E]'
                      : 'bg-slate-100 border-slate-200 text-slate-400'
                  }`}
                >
                  {adsReady ? '+1 Silver' : 'Soon'}
                </span>
              </button>

              {/* Daily Non-Ad Tasks */}
              <div className="grid grid-cols-1 gap-2">
                {(
                  [
                    {
                      id: 'solo_round' as const,
                      title: 'Complete a Solo round or lesson',
                      status: tasksProgress.solo_round,
                    },
                    {
                      id: 'invite_friend' as const,
                      title: 'Invite or play with a friend today',
                      status: tasksProgress.invite_friend,
                    },
                  ] as const
                ).map((t) => (
                  <div
                    key={t.id}
                    className="rounded-2xl bg-slate-50/70 border border-slate-200/80 px-3 py-2.5 flex items-center justify-between gap-2"
                  >
                    <p className="text-[12px] font-medium text-slate-700 leading-snug">{t.title}</p>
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
                        '+1 Silver'
                      )}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Free Taste Loop: Earn Free Golden Tickets */}
          <section className="rounded-3xl bg-white border border-slate-200 p-3.5 space-y-2.5">
            <div className="flex items-center gap-1.5">
              <Gift className="w-4 h-4 text-[#A16207]" strokeWidth={1.75} />
              <h3 className="text-[11.5px] font-bold uppercase tracking-wider text-slate-800">
                Free Golden Ticket Milestones
              </h3>
            </div>

            <div className="space-y-2">
              {(
                [
                  {
                    id: 'streak_5' as const,
                    Icon: Flame,
                    label: `${freeTaste.streak5.target}-Day Study Streak`,
                    current: freeTaste.streak5.current,
                    target: freeTaste.streak5.target,
                    claimable: freeTaste.streak5.claimable,
                  },
                  {
                    id: 'friends_2' as const,
                    Icon: Users,
                    label: `Add ${freeTaste.friends2.target} Friends`,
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
                    className="rounded-2xl bg-slate-50/70 border border-slate-200/80 px-3 py-2.5 flex items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] font-semibold text-slate-800 inline-flex items-center gap-1.5 truncate">
                          <Icon className="w-3.5 h-3.5 text-slate-500 shrink-0" strokeWidth={1.75} />
                          {label}
                        </span>
                        <span className="text-[10.5px] font-semibold text-slate-500 num-tabular shrink-0">
                          {Math.min(current, target)}/{target}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            claimable ? 'bg-[#0F8B7D]' : 'bg-amber-600/70'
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
                      {busyKey === `taste_${id}` ? '...' : claimable ? 'Claim +1' : '+1 Gold'}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Telegram Stars (XTR) Packs & Academic PRO */}
          <section className="rounded-3xl bg-white border border-slate-200 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="inline-flex items-center gap-1.5">
                <Crown className="w-4 h-4 text-[#A16207]" strokeWidth={1.75} />
                <h3 className="text-[11.5px] font-bold uppercase tracking-wider text-slate-800">
                  Golden Packs &amp; PRO
                </h3>
              </div>
              <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-slate-500">
                <Star className="w-3 h-3 text-[#A16207]" strokeWidth={1.75} />
                Telegram Stars
              </span>
            </div>

            <div className="space-y-2">
              {catalog.map((item) => {
                const isProSku = item.proDays > 0;
                const isFreeze = item.streakFreezes > 0;
                return (
                  <div
                    key={item.sku}
                    className={`rounded-2xl border p-3 flex items-center justify-between gap-3 ${
                      isProSku
                        ? 'bg-teal-50/40 border-teal-200/80'
                        : 'bg-slate-50/70 border-slate-200/80'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {isProSku ? (
                          <Crown className="w-3.5 h-3.5 text-[#0F8B7D] shrink-0" strokeWidth={1.75} />
                        ) : isFreeze ? (
                          <Shield className="w-3.5 h-3.5 text-slate-500 shrink-0" strokeWidth={1.75} />
                        ) : (
                          <Ticket className="w-3.5 h-3.5 text-[#A16207] shrink-0" strokeWidth={1.75} />
                        )}
                        <p className="text-[13px] font-bold text-[#0F172A] leading-tight">
                          {item.title}
                        </p>
                        {item.badge && (
                          <span
                            className={`px-2 py-0.5 rounded-full border text-[9.5px] font-semibold ${
                              isProSku
                                ? 'bg-teal-50 border-teal-200/80 text-[#0F766E]'
                                : 'bg-white border-slate-200 text-slate-600'
                            }`}
                          >
                            {item.badge}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-normal text-slate-500 leading-snug">
                        {item.description}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={() => handleBuySku(item)}
                      className={`h-9 px-3.5 rounded-xl text-[12px] font-semibold inline-flex items-center gap-1.5 shrink-0 border transition-transform active:scale-[0.98] disabled:opacity-50 ${
                        isProSku
                          ? 'bg-[#0F8B7D] border-[#0F8B7D] text-white'
                          : 'bg-slate-900 border-slate-900 text-white'
                      }`}
                    >
                      <Star
                        className={`w-3.5 h-3.5 ${isProSku ? 'text-white/90' : 'text-amber-300'}`}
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
