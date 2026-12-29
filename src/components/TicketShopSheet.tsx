// Redesigned 2-Tab Arena Tickets Sheet (v41.8 — Store | Earn Silver)
// - Balanced optical icon weights (Streak Freeze front.webp + crisp 38x38 task containers)
// - Zero-jump tab height stability across Store and Earn Silver
// - Server adsMode Kill-Switch + PRO Active ad-free state + Smart Circuit-Breaker Waterfall
// - Server-confirmed GPU TicketRewardBurst portal on Ad / Daily Task / Partner / Free Golden rewards
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Clock,
  ExternalLink,
  Headphones,
  Megaphone,
  PlayCircle,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { getTelegramWebApp, haptics } from '../services/tgServerless';
import {
  DEFAULT_COINS_CATALOG,
  DEFAULT_STARS_CATALOG,
  claimDailyTaskTicket,
  claimFreeTasteGoldenTicket,
  claimPartnerTaskTicket,
  fetchTicketWallet,
  purchaseCoinsPack,
  purchaseStarsSku,
  type CoinsSkuItem,
  type PartnerTaskItem,
  type StarsSkuItem,
  type TicketWalletState,
} from '../services/ticketClient';
import { isLiveAdsConfigured, runRewardedAdWaterfall } from '../services/adWaterfall';
import { AcademicProIcon } from './icons/AcademicProIcon';
import { HudCoinIcon } from './icons/HudMetricIcons';
import { STREAK_FRONT_ASSETS, getStreakTier } from './icons/StreakFlameIcon';
import { TelegramStarIcon } from './icons/TelegramStarIcon';
import { TicketIcon, TicketPackIcon } from './icons/TicketIcon';
import { TicketRewardBurst, type TicketRewardBurstEvent } from './TicketRewardBurst';

interface TicketShopSheetProps {
  isOpen: boolean;
  userId: string;
  coins?: number;
  streakDays?: number;
  streakFreezes?: number;
  streakFrozen?: boolean;
  walletState: TicketWalletState;
  onWalletUpdated: (next: TicketWalletState) => void;
  onCoinsChange?: (nextCoins: number) => void;
  onStreakFreezesChange?: (nextFreezes: number) => void;
  onClose: () => void;
}

const SHORT_SKU_COPY: Record<StarsSkuItem['sku'], { title: string; subtitle: string }> = {
  academic_pro_30d: {
    title: 'PRO · 30d',
    subtitle: '5 Gold/day · 10 Silver/day · 10k Coins · 1.5x · Ad-Free',
  },
  golden_5: {
    title: '5 Golden Tickets',
    subtitle: '4P Squad · 6 Rounds',
  },
  golden_15: {
    title: '15 Golden Tickets',
    subtitle: 'All accents & squads',
  },
  golden_35: {
    title: '35 Golden Tickets',
    subtitle: 'Full squad pack',
  },
  golden_79: {
    title: '79 Golden Tickets',
    subtitle: 'Tournament host pack',
  },
  golden_109: {
    title: '109 Golden Tickets',
    subtitle: 'Lowest cost per ticket',
  },
  streak_freeze: {
    title: 'Streak Freeze',
    subtitle: 'Saves 1 missed day',
  },
};

function formatCountdown(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

const PARTNER_OPENED_KEY = 'bandquest_partner_opened_v1';

function readOpenedPartnerIds(): string[] {
  try {
    const raw = localStorage.getItem(PARTNER_OPENED_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function saveOpenedPartnerIds(ids: string[]): void {
  try {
    localStorage.setItem(PARTNER_OPENED_KEY, JSON.stringify(ids.slice(-40)));
  } catch {
    // ignore storage errors
  }
}

interface SilverTaskItem {
  id: string;
  kind: 'daily_task' | 'rewarded_ad';
  taskId?: 'solo_round' | 'invite_friend';
  title: string;
  subtitle: string;
  Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  state:
    | 'claimable'
    | 'done'
    | 'locked'
    | 'ad_ready'
    | 'ad_cooldown'
    | 'ad_capped'
    | 'ad_soon'
    | 'pro_active';
  actionLabel: string;
  disabled: boolean;
}

export function TicketShopSheet({
  isOpen,
  userId,
  coins,
  streakDays,
  streakFreezes,
  streakFrozen = false,
  walletState,
  onWalletUpdated,
  onCoinsChange,
  onStreakFreezesChange,
  onClose,
}: TicketShopSheetProps) {
  const [activeTab, setActiveTab] = useState<'store' | 'earn'>('store');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; tone: 'teal' | 'slate' | 'amber' } | null>(null);
  const [cooldownSec, setCooldownSec] = useState(walletState.wallet.adCooldownSecLeft || 0);
  const [openedPartnerIds, setOpenedPartnerIds] = useState<string[]>(() => readOpenedPartnerIds());
  const [burstEvent, setBurstEvent] = useState<TicketRewardBurstEvent | null>(null);
  const [pillPulsing, setPillPulsing] = useState(false);
  const burstSeqRef = useRef(0);

  const triggerTicketBurst = (variant: 'silver' | 'gold', amount: number) => {
    burstSeqRef.current += 1;
    setBurstEvent({ id: burstSeqRef.current, variant, amount: Math.max(1, amount) });
    setPillPulsing(false);
    window.requestAnimationFrame(() => setPillPulsing(true));
    window.setTimeout(() => setPillPulsing(false), 480);
  };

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

  const { wallet, tasksProgress, freeTaste, catalog, coinsCatalog } = walletState;
  const effectiveCoins = Math.max(
    0,
    typeof coins === 'number'
      ? coins
      : typeof walletState.coinsBalance === 'number'
      ? walletState.coinsBalance
      : 0
  );
  const effectiveFreezes = Math.max(
    0,
    typeof walletState.streakFreezes === 'number'
      ? walletState.streakFreezes
      : Number(streakFreezes ?? 0)
  );
  const isFreezeFull = effectiveFreezes >= 2;
  const adsMode = walletState.adsMode || 'off';
  const partnerTasks = walletState.partnerTasks || [];
  const adsReady = isLiveAdsConfigured(adsMode);
  const canWatchAd = adsReady && !wallet.isPro && wallet.adsRemainingToday > 0 && cooldownSec <= 0;

  // Guard against stale local cache holding pre-v42.2 SKUs before server sync completes
  const { proItem, regularCatalog } = useMemo(() => {
    const valid = (catalog || []).filter((item) => item.sku in SHORT_SKU_COPY);
    const list = valid.length >= 6 ? valid : DEFAULT_STARS_CATALOG;
    const pro = list.find((i) => i.proDays > 0) || DEFAULT_STARS_CATALOG[0];
    return { proItem: pro, regularCatalog: list.filter((i) => i.proDays <= 0) };
  }, [catalog]);

  const activeCoinsCatalog = useMemo(() => {
    return Array.isArray(coinsCatalog) && coinsCatalog.length > 0
      ? coinsCatalog
      : DEFAULT_COINS_CATALOG;
  }, [coinsCatalog]);

  // Extensible data-driven Silver Tasks list (supports adding future community/referral tasks cleanly)
  const silverTasks: SilverTaskItem[] = useMemo(() => {
    const solo = tasksProgress.solo_round;
    const friend = tasksProgress.invite_friend;
    return [
      {
        id: 'solo_round',
        kind: 'daily_task',
        taskId: 'solo_round',
        title: 'Daily Solo or Lesson',
        subtitle: solo.claimed
          ? 'Claimed'
          : solo.completed
          ? 'Tap to claim'
          : '1 round or lesson',
        Icon: Headphones,
        state: solo.claimed ? 'done' : solo.completed ? 'claimable' : 'locked',
        actionLabel: solo.claimed ? 'Done' : solo.completed ? 'Claim +1' : '+1 Silver',
        disabled: solo.claimed || !solo.completed,
      },
      {
        id: 'invite_friend',
        kind: 'daily_task',
        taskId: 'invite_friend',
        title: 'Play with a Friend',
        subtitle: friend.claimed
          ? 'Claimed'
          : friend.completed
          ? 'Tap to claim'
          : 'Play 1 friend room',
        Icon: Users,
        state: friend.claimed ? 'done' : friend.completed ? 'claimable' : 'locked',
        actionLabel: friend.claimed ? 'Done' : friend.completed ? 'Claim +1' : '+1 Silver',
        disabled: friend.claimed || !friend.completed,
      },
      wallet.isPro
        ? {
            id: 'short_ad',
            kind: 'rewarded_ad',
            title: 'Watch Short Ad',
            subtitle: 'Ad-Free with Academic PRO',
            Icon: ShieldCheck,
            state: 'pro_active',
            actionLabel: 'PRO Active',
            disabled: true,
          }
        : {
            id: 'short_ad',
            kind: 'rewarded_ad',
            title: 'Watch Short Ad',
            subtitle: !adsReady
              ? 'Activating soon'
              : cooldownSec > 0
              ? 'Cooldown'
              : wallet.adsRemainingToday <= 0
              ? 'Daily limit reached'
              : `${wallet.adsRemainingToday}/${wallet.adsDailyMax} ready`,
            Icon: cooldownSec > 0 ? Clock : PlayCircle,
            state: !adsReady
              ? 'ad_soon'
              : cooldownSec > 0
              ? 'ad_cooldown'
              : wallet.adsRemainingToday <= 0
              ? 'ad_capped'
              : 'ad_ready',
            actionLabel: !adsReady
              ? 'Soon'
              : cooldownSec > 0
              ? formatCountdown(cooldownSec)
              : wallet.adsRemainingToday <= 0
              ? '5/5'
              : '+1 Silver',
            disabled: !canWatchAd,
          },
    ];
  }, [tasksProgress, adsReady, cooldownSec, wallet.isPro, wallet.adsRemainingToday, wallet.adsDailyMax, canWatchAd]);

  const effectiveStreak = Math.max(0, Number(streakDays ?? freeTaste.streak5.current ?? 0));
  const activeStreakTier = useMemo(
    () => getStreakTier(effectiveStreak, streakFrozen),
    [effectiveStreak, streakFrozen]
  );
  const claimableSilverCount = useMemo(
    () => silverTasks.filter((t) => t.state === 'claimable').length,
    [silverTasks]
  );

  if (!isOpen) return null;

  const handleWatchAd = async () => {
    if (busyKey || !canWatchAd) return;
    haptics.tap('medium');
    setBusyKey('watch_ad');
    try {
      const res = await runRewardedAdWaterfall({
        userId,
        rewardType: 'silver_ticket',
        adsMode,
        isAcademicPro: wallet.isPro,
      });
      if (res.state) {
        onWalletUpdated(res.state);
        setCooldownSec(res.state.wallet.adCooldownSecLeft || 0);
      }
      if (res.ok) {
        triggerTicketBurst('silver', res.silverAdded || 1);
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
        triggerTicketBurst('silver', 1);
        showNotice('+1 Silver Ticket claimed!', 'teal');
      } else {
        showNotice(res.error || 'Complete the task first.', 'amber');
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleOpenPartnerTask = (task: PartnerTaskItem) => {
    haptics.tap('light');
    const tg = getTelegramWebApp();
    const isTgLink = /^https:\/\/(t\.me|telegram\.me)\//i.test(task.url);
    try {
      if (isTgLink && tg?.openTelegramLink) {
        tg.openTelegramLink(task.url);
      } else if (tg?.openLink) {
        tg.openLink(task.url);
      } else {
        window.open(task.url, '_blank', 'noopener,noreferrer');
      }
    } catch {
      window.open(task.url, '_blank', 'noopener,noreferrer');
    }
    setOpenedPartnerIds((prev) => {
      if (prev.includes(task.id)) return prev;
      const next = [...prev, task.id];
      saveOpenedPartnerIds(next);
      return next;
    });
  };

  const handleClaimPartnerTask = async (task: PartnerTaskItem) => {
    if (busyKey) return;
    haptics.tap('medium');
    setBusyKey(`partner_${task.id}`);
    try {
      const res = await claimPartnerTaskTicket(task.id);
      onWalletUpdated(res.state);
      if (res.ok) {
        triggerTicketBurst('silver', res.silverAdded || task.rewardSilver);
        showNotice(`+${res.silverAdded || task.rewardSilver} Silver Ticket claimed!`, 'teal');
      } else {
        showNotice(res.error || 'Could not claim reward yet.', 'amber');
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
        triggerTicketBurst('gold', 1);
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
    if (item.streakFreezes > 0 && isFreezeFull) {
      showNotice('Streak Freeze inventory is full (2/2).', 'amber');
      return;
    }
    haptics.tap('medium');
    setBusyKey(`sku_${item.sku}`);
    try {
      const res = await purchaseStarsSku(item.sku, { currentStreakFreezes: effectiveFreezes });
      onWalletUpdated(res.state);
      if (typeof res.coinsBalance === 'number') onCoinsChange?.(res.coinsBalance);
      if (typeof res.streakFreezes === 'number') onStreakFreezesChange?.(res.streakFreezes);
      if (res.ok) {
        haptics.success();
        if (item.goldenTickets > 0) triggerTicketBurst('gold', item.goldenTickets);
        showNotice(
          item.proDays > 0
            ? 'PRO · 30d activated (+10,000 Coins)!'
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

  const handleBuyCoinsPack = async (item: CoinsSkuItem) => {
    if (busyKey || effectiveCoins < item.coinsPrice) return;
    haptics.tap('medium');
    setBusyKey(`coins_${item.sku}`);
    try {
      const res = await purchaseCoinsPack(item.sku);
      onWalletUpdated(res.state);
      if (typeof res.coinsBalance === 'number') onCoinsChange?.(res.coinsBalance);
      if (typeof res.streakFreezes === 'number') onStreakFreezesChange?.(res.streakFreezes);
      if (res.ok) {
        haptics.success();
        triggerTicketBurst('gold', res.goldenAdded || item.goldenTickets);
        showNotice(`+${res.goldenAdded || item.goldenTickets} Golden Tickets exchanged!`, 'teal');
      } else {
        showNotice(res.error || 'Could not exchange Coins.', 'amber');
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
        className="w-full max-w-[430px] h-[min(84dvh,710px)] max-h-[88dvh] rounded-t-[28px] sm:rounded-[28px] bg-[#F8FAFC] border border-slate-200 shadow-[0_24px_60px_rgba(15,23,42,0.18)] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Clean Sticky Header + Balance Pill + 2-Tab Segmented Switcher (Zero Box-in-Box) */}
        <div className="px-4 pt-3.5 pb-3 bg-white border-b border-slate-200 space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-[16px] font-black text-[#0F172A] leading-tight">
                Arena Tickets
              </h2>
              <p className="text-[11px] font-medium text-slate-500">
                Host pays 1 · Friends free
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {/* Compact Inline SVG Balance Pill */}
              <div
                className={`h-8 px-2.5 rounded-full bg-slate-50 border border-slate-200 inline-flex items-center gap-2 num-tabular ${
                  pillPulsing ? 'pa-ticket-pill-pulse' : ''
                }`}
              >
                <span className="inline-flex items-center gap-0.5 text-[12px] font-extrabold text-slate-800">
                  <TicketIcon variant="silver" size={22} />
                  <span>{wallet.isPro ? '∞' : wallet.silverTotal}</span>
                </span>
                <span className="w-px h-3 bg-slate-200" aria-hidden="true" />
                <span className="inline-flex items-center gap-0.5 text-[12px] font-extrabold text-[#B45309]">
                  {wallet.isPro ? (
                    <>
                      <AcademicProIcon size={20} />
                      <span className="text-[#0F766E]">{wallet.proDaysLeft}d</span>
                    </>
                  ) : (
                    <>
                      <TicketIcon variant="gold" size={22} />
                      <span>{wallet.goldenTickets}</span>
                    </>
                  )}
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  haptics.tap('light');
                  onClose();
                }}
                className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600 active:scale-[0.98] transition-transform"
                aria-label="Close tickets shop"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>
          </div>

          {/* 2-Tab Segmented Switcher (Store | Earn Silver) matching Arena | Rooms | Friends */}
          <div
            role="tablist"
            aria-label="Ticket shop sections"
            className="liquid-glass-bar w-full grid grid-cols-2 p-1"
            style={{ ['--active-idx' as string]: activeTab === 'store' ? 0 : 1 }}
          >
            <div
              aria-hidden="true"
              className="liquid-glass-lens pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/2)] z-[1]"
              style={{ transform: `translateX(${activeTab === 'store' ? '0%' : '100%'})` }}
            />
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'store'}
              onClick={() => {
                haptics.select();
                setActiveTab('store');
              }}
              className={`relative z-10 h-8 rounded-full text-[12px] flex items-center justify-center gap-1.5 ${
                activeTab === 'store' ? 'font-extrabold text-[#0F172A]' : 'font-bold text-slate-500'
              }`}
            >
              <span>Store</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'earn'}
              onClick={() => {
                haptics.select();
                setActiveTab('earn');
              }}
              className={`relative z-10 h-8 rounded-full text-[12px] flex items-center justify-center gap-1.5 ${
                activeTab === 'earn' ? 'font-extrabold text-[#0F172A]' : 'font-bold text-slate-500'
              }`}
            >
              <span>Earn Silver</span>
              {claimableSilverCount > 0 && (
                <span className="min-w-[16px] h-4 px-1 rounded-full bg-[#0F8B7D] text-white text-[10px] font-bold inline-flex items-center justify-center num-tabular">
                  {claimableSilverCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Scrollable Tab Body — Clean Flat Hairline Rows (Zero Box-in-Box) */}
        <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-4 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]">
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

          {activeTab === 'store' ? (
            <>
              {/* PRO · 30d Hero Card */}
              <div className="rounded-2xl bg-gradient-to-br from-[#0F172A] to-[#1E293B] border border-slate-700/80 px-3.5 py-3 shadow-[0_6px_18px_rgba(15,23,42,0.14)]">
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div className="w-12 h-12 flex items-center justify-center shrink-0 overflow-visible">
                      <AcademicProIcon size={48} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-nowrap min-w-0">
                        <p className="text-[14.5px] font-black text-white leading-tight whitespace-nowrap">
                          PRO · 30d
                        </p>
                        <span className="px-1.5 py-0.5 rounded-full bg-amber-400/15 border border-amber-300/25 text-amber-200 text-[9px] font-bold leading-none whitespace-nowrap shrink-0">
                          {wallet.isPro ? `${wallet.proDaysLeft}d left` : 'VIP'}
                        </span>
                      </div>
                      <p className="text-[10.5px] font-medium text-slate-300 leading-snug mt-0.5">
                        5 Gold/day · 10 Silver/day · 10k Coins · 1.5x · Ad-Free
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => handleBuySku(proItem)}
                    className="tactile-25d tactile-25d-interactive h-9 px-3 rounded-xl text-[12.5px] font-extrabold inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
                    style={{
                      backgroundColor: '#0F8B7D',
                      borderColor: '#0B6B60',
                      color: '#FFFFFF',
                      ['--lip-color' as string]: '#09554C',
                    }}
                  >
                    <TelegramStarIcon size={17} />
                    <span className="num-tabular">
                      {busyKey === `sku_${proItem.sku}` ? '...' : proItem.starsPrice.toLocaleString()}
                    </span>
                  </button>
                </div>

                {wallet.isPro && (
                  <div className="mt-2 pt-2 border-t border-slate-700/70 flex items-center justify-between text-[11px] font-semibold text-teal-300 num-tabular">
                    <span>
                      Today: {wallet.proDailyGoldRemaining ?? 5}/{wallet.proDailyGoldMax ?? 5} Gold
                    </span>
                    <span>
                      {wallet.proDailySilverRemaining ?? 10}/{wallet.proDailySilverMax ?? 10} Silver left
                    </span>
                  </div>
                )}
              </div>

              {/* Golden Packs & Streak Freeze */}
              <section className="space-y-2">
                <div className="flex items-center justify-between px-0.5">
                  <div className="inline-flex items-center gap-1.5">
                    <TicketIcon variant="gold" size={20} />
                    <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                      Golden Packs
                    </h3>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                    <TelegramStarIcon size={17} />
                    <span>Telegram Stars</span>
                  </span>
                </div>

                <div className="space-y-2">
                  {regularCatalog.map((item) => {
                    const isFreeze = item.streakFreezes > 0;
                    const disabledFreeze = isFreeze && isFreezeFull;
                    const copy = SHORT_SKU_COPY[item.sku] || {
                      title: item.title,
                      subtitle: item.description,
                    };
                    return (
                      <div
                        key={item.sku}
                        className="tactile-25d rounded-2xl px-3 py-2 flex items-center justify-between gap-2"
                        style={{
                          backgroundColor: '#FFFFFF',
                          borderColor: '#E2E8F0',
                          ['--lip-color' as string]: '#CBD5E1',
                        }}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div className="w-12 h-12 flex items-center justify-center shrink-0 overflow-visible">
                            {isFreeze ? (
                              <img
                                src={STREAK_FRONT_ASSETS.frozen}
                                alt="Streak Freeze"
                                width={48}
                                height={48}
                                decoding="async"
                                draggable={false}
                                className="shrink-0 object-contain select-none pointer-events-none"
                                style={{
                                  width: 48,
                                  height: 48,
                                  transform: 'scale(1.2)',
                                  filter: 'drop-shadow(0 2px 5px rgba(15, 23, 42, 0.14))',
                                }}
                              />
                            ) : (
                              <TicketPackIcon variant="gold" count={item.goldenTickets} size={48} />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-nowrap min-w-0">
                              <p className="text-[12.5px] font-bold text-[#0F172A] leading-tight whitespace-nowrap truncate">
                                {copy.title}
                              </p>
                              {item.badge && (
                                <span className="px-1.5 py-0.5 rounded-full border border-slate-200/90 bg-slate-50 text-slate-600 text-[9px] font-semibold leading-none whitespace-nowrap shrink-0">
                                  {item.badge}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] font-medium text-slate-500 leading-snug mt-0.5 whitespace-nowrap truncate">
                              {isFreeze
                                ? `${copy.subtitle} · ${effectiveFreezes}/2`
                                : copy.subtitle}
                            </p>
                          </div>
                        </div>

                        {disabledFreeze ? (
                          <button
                            type="button"
                            disabled
                            className="h-9 px-3 rounded-xl bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-400 shrink-0 whitespace-nowrap cursor-not-allowed"
                          >
                            Max 2/2
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => handleBuySku(item)}
                            className="tactile-25d tactile-25d-interactive h-9 px-3.5 rounded-xl text-[12.5px] font-extrabold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                            style={{
                              backgroundColor: '#0F172A',
                              borderColor: '#1E293B',
                              color: '#FFFFFF',
                              ['--lip-color' as string]: '#020617',
                            }}
                          >
                            <TelegramStarIcon size={18} />
                            <span className="num-tabular">
                              {busyKey === `sku_${item.sku}` ? '...' : item.starsPrice}
                            </span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Exchange Earned Coins for Golden Tickets */}
              <section className="space-y-2 pt-1 border-t border-slate-200/70">
                <div className="flex items-center justify-between px-0.5">
                  <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                    Exchange Coins
                  </h3>
                  <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-slate-700 num-tabular">
                    <HudCoinIcon size={16} />
                    <span>{effectiveCoins.toLocaleString()}</span>
                  </span>
                </div>

                <div className="space-y-2">
                  {activeCoinsCatalog.map((item) => {
                    const canAfford = effectiveCoins >= item.coinsPrice;
                    return (
                      <div
                        key={item.sku}
                        className="tactile-25d rounded-2xl px-3 py-2 flex items-center justify-between gap-2"
                        style={{
                          backgroundColor: '#FFFFFF',
                          borderColor: '#E2E8F0',
                          ['--lip-color' as string]: '#CBD5E1',
                        }}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div className="w-12 h-12 flex items-center justify-center shrink-0 overflow-visible">
                            <TicketPackIcon variant="gold" count={item.goldenTickets} size={48} />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-nowrap min-w-0">
                              <p className="text-[12.5px] font-bold text-[#0F172A] leading-tight whitespace-nowrap truncate">
                                {item.title}
                              </p>
                              {item.badge && (
                                <span className="px-1.5 py-0.5 rounded-full border border-slate-200/90 bg-slate-50 text-slate-600 text-[9px] font-semibold leading-none whitespace-nowrap shrink-0">
                                  {item.badge}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] font-medium text-slate-500 leading-snug mt-0.5 whitespace-nowrap truncate">
                              {item.description}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={!canAfford || busyKey !== null}
                          onClick={() => handleBuyCoinsPack(item)}
                          className={`h-9 px-3 rounded-xl text-[12px] font-extrabold inline-flex items-center gap-1 shrink-0 ${
                            canAfford
                              ? 'tactile-25d tactile-25d-interactive disabled:opacity-50'
                              : 'bg-slate-100 border border-slate-200 text-slate-400 cursor-not-allowed'
                          }`}
                          style={
                            canAfford
                              ? {
                                  backgroundColor: '#FFFFFF',
                                  borderColor: '#CBD5E1',
                                  color: '#0F172A',
                                  ['--lip-color' as string]: '#CBD5E1',
                                }
                              : undefined
                          }
                        >
                          <HudCoinIcon size={16} />
                          <span className="num-tabular">
                            {busyKey === `coins_${item.sku}` ? '...' : item.coinsPrice.toLocaleString()}
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Compact Free Golden Milestones below Store SKUs */}
              <section className="space-y-2 pt-1 border-t border-slate-200/70">
                <div className="flex items-center gap-1.5 px-0.5">
                  <TicketIcon variant="gold" size={20} />
                  <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                    Free Golden Milestones
                  </h3>
                </div>

                <div className="space-y-2">
                  {(
                    [
                      {
                        id: 'streak_5' as const,
                        label: `${freeTaste.streak5.target}-Day Streak`,
                        current: freeTaste.streak5.current,
                        target: freeTaste.streak5.target,
                        claimable: freeTaste.streak5.claimable,
                        icon: (
                          <span className="w-6 h-6 flex items-center justify-center shrink-0 overflow-visible">
                            <img
                              src={STREAK_FRONT_ASSETS[activeStreakTier.id]}
                              alt=""
                              aria-hidden="true"
                              width={24}
                              height={24}
                              decoding="async"
                              draggable={false}
                              className="shrink-0 object-contain select-none pointer-events-none"
                              style={{
                                width: 24,
                                height: 24,
                                transform: 'scale(1.16)',
                                filter: 'drop-shadow(0 1px 2px rgba(15, 23, 42, 0.14))',
                              }}
                            />
                          </span>
                        ),
                      },
                      {
                        id: 'friends_2' as const,
                        label: `${freeTaste.friends2.target} Active Friends`,
                        current: freeTaste.friends2.current,
                        target: freeTaste.friends2.target,
                        claimable: freeTaste.friends2.claimable,
                        icon: (
                          <span className="w-6 h-6 flex items-center justify-center shrink-0">
                            <Users className="w-4 h-4 text-slate-600 shrink-0" strokeWidth={1.85} />
                          </span>
                        ),
                      },
                    ] as const
                  ).map(({ id, icon, label, current, target, claimable }) => {
                    const pct = Math.min(100, Math.round((current / Math.max(1, target)) * 100));
                    return (
                      <div
                        key={id}
                        className="rounded-2xl bg-white border border-slate-200/90 px-3 py-2.5 flex items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[12px] font-semibold text-slate-800 inline-flex items-center gap-1.5 truncate">
                              {icon}
                              {label}
                            </span>
                            <span className="text-[10.5px] font-semibold text-slate-500 num-tabular shrink-0">
                              {Math.min(current, target)}/{target}
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                claimable ? 'bg-[#0F8B7D]' : 'bg-amber-500/75'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={!claimable || busyKey !== null}
                          onClick={() => handleClaimTaste(id)}
                          className={`h-8 px-3 rounded-xl text-[11px] font-extrabold shrink-0 ${
                            claimable
                              ? 'tactile-25d tactile-25d-interactive'
                              : 'bg-slate-100 border border-slate-200 text-slate-400 cursor-not-allowed'
                          }`}
                          style={
                            claimable
                              ? {
                                  backgroundColor: '#0F8B7D',
                                  borderColor: '#0B6B60',
                                  color: '#FFFFFF',
                                  ['--lip-color' as string]: '#09554C',
                                }
                              : undefined
                          }
                        >
                          {busyKey === `taste_${id}` ? '...' : claimable ? 'Claim +1' : '+1 Gold'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            </>
          ) : (
            /* Tab 2: Dedicated Scalable Earn Silver Section */
            <div className="space-y-3">
              {/* Compact Daily Refill Status Row */}
              <div className="rounded-2xl bg-white border border-slate-200/90 px-3 py-2.5 flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-[38px] h-[38px] rounded-xl bg-[#F8FAFC] border border-slate-200/80 flex items-center justify-center shrink-0">
                    <TicketIcon variant="silver" size={28} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-bold text-[#0F172A] leading-tight">
                      Daily Refill
                    </p>
                    <p className="text-[11px] font-medium text-slate-500">
                      {wallet.isPro
                        ? 'Unlimited rooms with PRO'
                        : 'Refills automatically every day'}
                    </p>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-slate-50 border border-slate-200 text-[11.5px] font-bold text-slate-700 num-tabular shrink-0">
                  {wallet.isPro
                    ? 'PRO ∞'
                    : `${wallet.silverFreeDaily}/${wallet.dailySilverMax} Silver`}
                </span>
              </div>

              {/* Extensible Silver Tasks List */}
              <section className="space-y-2">
                <div className="flex items-center justify-between px-0.5">
                  <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                    Daily Tasks
                  </h3>
                  {wallet.silverBonus > 0 && (
                    <span className="text-[11px] font-semibold text-[#0F766E] num-tabular">
                      +{wallet.silverBonus} bonus stored
                    </span>
                  )}
                </div>

                <div className="space-y-2">
                  {silverTasks.map((task) => {
                    const Icon = task.Icon;
                    const isBusy =
                      (task.kind === 'rewarded_ad' && busyKey === 'watch_ad') ||
                      (task.taskId && busyKey === `task_${task.taskId}`);
                    const isClaimable = task.state === 'claimable' || task.state === 'ad_ready';
                    const isDone = task.state === 'done';
                    const isProActive = task.state === 'pro_active';

                    return (
                      <div
                        key={task.id}
                        className="rounded-2xl bg-white border border-slate-200/90 px-3 py-2.5 flex items-center justify-between gap-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div
                            className={`w-[38px] h-[38px] rounded-xl border flex items-center justify-center shrink-0 ${
                              isClaimable
                                ? 'bg-teal-50/70 border-teal-200/70 text-[#0F8B7D]'
                                : 'bg-slate-100 border-slate-200/80 text-slate-600'
                            }`}
                          >
                            <Icon className="w-[18px] h-[18px]" strokeWidth={1.9} />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-[12.5px] font-bold text-[#0F172A] leading-tight">
                              {task.title}
                            </p>
                            <p className="text-[11px] font-medium text-slate-500 leading-snug mt-0.5">
                              {task.subtitle}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={task.disabled || busyKey !== null}
                          onClick={() => {
                            if (task.kind === 'rewarded_ad') {
                              handleWatchAd();
                            } else if (task.taskId) {
                              handleClaimTask(task.taskId);
                            }
                          }}
                          className={`h-8 px-3 rounded-xl text-[11px] font-bold shrink-0 whitespace-nowrap ${
                            isDone || isProActive
                              ? 'bg-slate-100 border border-slate-200/80 text-slate-600'
                              : isClaimable
                              ? 'tactile-25d tactile-25d-interactive font-extrabold'
                              : 'bg-slate-100 border border-slate-200/80 text-slate-400 cursor-not-allowed'
                          }`}
                          style={
                            isClaimable
                              ? {
                                  backgroundColor: '#0F8B7D',
                                  borderColor: '#0B6B60',
                                  color: '#FFFFFF',
                                  ['--lip-color' as string]: '#09554C',
                                }
                              : undefined
                          }
                        >
                          {isDone ? (
                            <span className="inline-flex items-center gap-1">
                              <Check className="w-3 h-3" strokeWidth={1.75} />
                              Done
                            </span>
                          ) : isProActive ? (
                            <span className="inline-flex items-center gap-1">
                              <ShieldCheck className="w-3.5 h-3.5" strokeWidth={1.9} />
                              PRO Active
                            </span>
                          ) : isBusy ? (
                            '...'
                          ) : (
                            task.actionLabel
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Partner & Cross-Promo Tasks (auto-hidden when none enabled in tgcloud KV) */}
              {partnerTasks.length > 0 && (
                <section className="space-y-2 pt-1 border-t border-slate-200/70">
                  <div className="flex items-center justify-between px-0.5">
                    <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                      Partner Tasks
                    </h3>
                    <span className="text-[10.5px] font-semibold text-slate-400">
                      Verified sponsors
                    </span>
                  </div>

                  <div className="space-y-2">
                    {partnerTasks.map((task) => {
                      const isDone = Boolean(task.claimed);
                      const isOpened = openedPartnerIds.includes(task.id);
                      const isBusy = busyKey === `partner_${task.id}`;
                      return (
                        <div
                          key={task.id}
                          className="rounded-2xl bg-white border border-slate-200/90 px-3 py-2.5 flex items-center justify-between gap-2.5"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div
                              className={`w-[38px] h-[38px] rounded-xl border flex items-center justify-center shrink-0 ${
                                isDone || isOpened
                                  ? 'bg-teal-50/75 border-teal-200/80 text-[#0F8B7D]'
                                  : 'bg-[#F8FAFC] border-slate-200/80 text-slate-700'
                              }`}
                            >
                              <Megaphone className="w-[18px] h-[18px]" strokeWidth={1.9} />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-[12.5px] font-bold text-[#0F172A] leading-tight truncate">
                                {task.title}
                              </p>
                              <p className="text-[11px] font-medium text-slate-500 leading-snug mt-0.5 truncate">
                                {isDone ? 'Reward claimed' : task.subtitle || `+${task.rewardSilver} Silver Ticket`}
                              </p>
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={isDone || busyKey !== null}
                            onClick={() => {
                              if (isOpened) {
                                handleClaimPartnerTask(task);
                              } else {
                                handleOpenPartnerTask(task);
                              }
                            }}
                            className={`h-8 px-3 rounded-xl text-[11px] font-extrabold shrink-0 inline-flex items-center gap-1 ${
                              isDone
                                ? 'bg-teal-50/80 border border-teal-200 text-[#0F766E]'
                                : isOpened
                                ? 'tactile-25d tactile-25d-interactive'
                                : 'bg-slate-900 border border-slate-900 text-white active:scale-[0.98] transition-transform'
                            }`}
                            style={
                              isOpened && !isDone
                                ? {
                                    backgroundColor: '#0F8B7D',
                                    borderColor: '#0B6B60',
                                    color: '#FFFFFF',
                                    ['--lip-color' as string]: '#09554C',
                                  }
                                : undefined
                            }
                          >
                            {isDone ? (
                              <>
                                <Check className="w-3 h-3" strokeWidth={1.75} />
                                <span>Done</span>
                              </>
                            ) : isBusy ? (
                              <span>...</span>
                            ) : isOpened ? (
                              <span>Claim +{task.rewardSilver}</span>
                            ) : (
                              <>
                                <span>Open</span>
                                <ExternalLink className="w-3 h-3" strokeWidth={2} />
                              </>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      </div>
      <TicketRewardBurst event={burstEvent} onDone={() => setBurstEvent(null)} />
    </div>
  );
}
