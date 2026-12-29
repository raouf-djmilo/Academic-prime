// Dedicated Shop Tab View (v42.2 — Storefront: PRO Hero | 5 Golden Packs | Streak Freeze | Coins Exchange | Skins)
// - Clean Apple/iOS flat geometry (no blur filters, zero neon borders, zero emojis)
// - Synced pricing: PRO 1,190 | Golden 49 / 129 / 269 / 549 / 699 | Freeze 50 (capped 2/2) | Coins 999 / 2,790
// - Reuses R2 ThemeShopPanel (mode='shop') with live pa_customization_updated sync
import React, { useMemo, useRef, useState } from 'react';
import { haptics } from '../services/tgServerless';
import {
  DEFAULT_COINS_CATALOG,
  DEFAULT_STARS_CATALOG,
  purchaseCoinsPack,
  purchaseStarsSku,
  type CoinsSkuItem,
  type StarsSkuItem,
  type TicketWalletState,
} from '../services/ticketClient';
import type { UserProgressState } from '../types/ielts';
import { AcademicProIcon } from './icons/AcademicProIcon';
import { HudCoinIcon } from './icons/HudMetricIcons';
import { STREAK_FRONT_ASSETS } from './icons/StreakFlameIcon';
import { TelegramStarIcon } from './icons/TelegramStarIcon';
import { TicketPackIcon } from './icons/TicketIcon';
import { ThemeShopPanel } from './ThemeShopPanel';
import { TicketRewardBurst, type TicketRewardBurstEvent } from './TicketRewardBurst';

export type ShopSection = 'tickets' | 'skins';

interface ShopViewProps {
  user: UserProgressState;
  section: ShopSection;
  onSelectSection: (section: ShopSection) => void;
  coins?: number;
  arcadeXp?: number;
  streakFreezes?: number;
  walletState: TicketWalletState;
  onWalletUpdated: (next: TicketWalletState) => void;
  onCoinsChange?: (nextCoins: number) => void;
  onStreakFreezesChange?: (nextFreezes: number) => void;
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

export function ShopView({
  user,
  section,
  onSelectSection,
  coins,
  arcadeXp,
  streakFreezes,
  walletState,
  onWalletUpdated,
  onCoinsChange,
  onStreakFreezesChange,
}: ShopViewProps) {
  const [busySku, setBusySku] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; tone: 'teal' | 'amber' } | null>(null);
  const [burstEvent, setBurstEvent] = useState<TicketRewardBurstEvent | null>(null);
  const burstSeqRef = useRef(0);

  const { wallet, catalog, coinsCatalog } = walletState;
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
      : Number(streakFreezes ?? user.streakFreezes ?? 0)
  );
  const isFreezeFull = effectiveFreezes >= 2;

  const { proItem, regularCatalog } = useMemo(() => {
    const valid = (catalog || []).filter((item) => item.sku in SHORT_SKU_COPY);
    const list = valid.length >= 6 ? valid : DEFAULT_STARS_CATALOG;
    const pro = list.find((i) => i.proDays > 0) || DEFAULT_STARS_CATALOG[0];
    const regular = list.filter((i) => i.proDays <= 0);
    return { proItem: pro, regularCatalog: regular };
  }, [catalog]);

  const activeCoinsCatalog = useMemo(() => {
    return Array.isArray(coinsCatalog) && coinsCatalog.length > 0
      ? coinsCatalog
      : DEFAULT_COINS_CATALOG;
  }, [coinsCatalog]);

  const triggerGoldBurst = (amount: number) => {
    burstSeqRef.current += 1;
    setBurstEvent({ id: burstSeqRef.current, variant: 'gold', amount: Math.max(1, amount) });
  };

  const showNotice = (text: string, tone: 'teal' | 'amber' = 'teal') => {
    setNotice({ text, tone });
    window.setTimeout(() => setNotice(null), 3600);
  };

  const handleBuySku = async (item: StarsSkuItem) => {
    if (busySku) return;
    if (item.streakFreezes > 0 && isFreezeFull) {
      showNotice('Streak Freeze inventory is full (2/2).', 'amber');
      return;
    }
    haptics.tap('medium');
    setBusySku(item.sku);
    try {
      const res = await purchaseStarsSku(item.sku, { currentStreakFreezes: effectiveFreezes });
      onWalletUpdated(res.state);
      if (typeof res.coinsBalance === 'number') onCoinsChange?.(res.coinsBalance);
      if (typeof res.streakFreezes === 'number') onStreakFreezesChange?.(res.streakFreezes);
      if (res.ok) {
        haptics.success();
        if (item.goldenTickets > 0) triggerGoldBurst(item.goldenTickets);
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
      setBusySku(null);
    }
  };

  const handleBuyCoinsPack = async (item: CoinsSkuItem) => {
    if (busySku || effectiveCoins < item.coinsPrice) return;
    haptics.tap('medium');
    setBusySku(item.sku);
    try {
      const res = await purchaseCoinsPack(item.sku);
      onWalletUpdated(res.state);
      if (typeof res.coinsBalance === 'number') onCoinsChange?.(res.coinsBalance);
      if (typeof res.streakFreezes === 'number') onStreakFreezesChange?.(res.streakFreezes);
      if (res.ok) {
        haptics.success();
        triggerGoldBurst(res.goldenAdded || item.goldenTickets);
        showNotice(`+${res.goldenAdded || item.goldenTickets} Golden Tickets exchanged!`, 'teal');
      } else {
        showNotice(res.error || 'Could not exchange Coins.', 'amber');
      }
    } finally {
      setBusySku(null);
    }
  };

  return (
    <div className="max-w-lg mx-auto px-4 pt-1.5 pb-[calc(8.75rem+env(safe-area-inset-bottom,0px))] space-y-3">
      {/* Header + 2-Tab Segmented Switcher */}
      <div className="space-y-2.5">
        <div className="flex items-end justify-between gap-2 px-0.5">
          <div>
            <h1 className="text-[21px] font-black text-[#0F172A] tracking-tight leading-none">
              Shop
            </h1>
            <p className="text-[11px] font-medium text-slate-500 mt-1">
              {section === 'tickets' ? 'Host pays 1' : 'Themes & card skins'}
            </p>
          </div>
          {section === 'tickets' && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 pb-0.5">
              <TelegramStarIcon size={16} />
              <span>Telegram Stars</span>
            </span>
          )}
        </div>

        <div
          role="tablist"
          aria-label="Shop sections"
          className="liquid-glass-bar w-full grid grid-cols-2 p-1"
          style={{ ['--active-idx' as string]: section === 'tickets' ? 0 : 1 }}
        >
          <div
            aria-hidden="true"
            className="liquid-glass-lens pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/2)] z-[1]"
            style={{ transform: `translateX(${section === 'tickets' ? '0%' : '100%'})` }}
          />
          <button
            type="button"
            role="tab"
            aria-selected={section === 'tickets'}
            onClick={() => {
              haptics.select();
              onSelectSection('tickets');
            }}
            className={`relative z-10 h-9 rounded-full text-[12.5px] flex items-center justify-center ${
              section === 'tickets' ? 'font-extrabold text-[#0F172A]' : 'font-bold text-slate-500'
            }`}
          >
            Tickets
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === 'skins'}
            onClick={() => {
              haptics.select();
              onSelectSection('skins');
            }}
            className={`relative z-10 h-9 rounded-full text-[12.5px] flex items-center justify-center ${
              section === 'skins' ? 'font-extrabold text-[#0F172A]' : 'font-bold text-slate-500'
            }`}
          >
            Skins
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`rounded-2xl px-3.5 py-2 text-[12px] font-semibold border ${
            notice.tone === 'teal'
              ? 'bg-teal-50/70 border-teal-200 text-[#0F766E]'
              : 'bg-[#FEFCE8]/70 border-[#EAB308]/35 text-[#854D0E]'
          }`}
        >
          {notice.text}
        </div>
      )}

      {section === 'tickets' ? (
        <div className="space-y-3.5">
          {/* PRO · 30d Hero Card (calm dark slate/navy, zero neon borders) */}
          <div className="rounded-2xl bg-gradient-to-br from-[#0F172A] to-[#1E293B] border border-slate-700/80 px-3.5 py-3.5 shadow-[0_6px_18px_rgba(15,23,42,0.14)]">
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
                  <p className="text-[10.5px] font-medium text-slate-300 leading-snug mt-1">
                    5 Gold/day · 10 Silver/day · 10k Coins · 1.5x · Ad-Free
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={busySku !== null}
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
                  {busySku === proItem.sku ? '...' : proItem.starsPrice.toLocaleString()}
                </span>
              </button>
            </div>

            {wallet.isPro && (
              <div className="mt-2.5 pt-2 border-t border-slate-700/70 flex items-center justify-between text-[11px] font-semibold text-teal-300 num-tabular">
                <span>
                  Today: {wallet.proDailyGoldRemaining ?? 5}/{wallet.proDailyGoldMax ?? 5} Gold
                </span>
                <span>
                  {wallet.proDailySilverRemaining ?? 10}/{wallet.proDailySilverMax ?? 10} Silver left
                </span>
              </div>
            )}
          </div>

          {/* 5 Golden Ticket Packs + Streak Freeze */}
          <section className="space-y-2">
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
                    <div className="w-11 h-11 flex items-center justify-center shrink-0 overflow-visible">
                      {isFreeze ? (
                        <img
                          src={STREAK_FRONT_ASSETS.frozen}
                          alt="Streak Freeze"
                          width={44}
                          height={44}
                          decoding="async"
                          draggable={false}
                          className="shrink-0 object-contain select-none pointer-events-none"
                          style={{
                            width: 44,
                            height: 44,
                            transform: 'scale(1.2)',
                            filter: 'drop-shadow(0 2px 5px rgba(15, 23, 42, 0.12))',
                          }}
                        />
                      ) : (
                        <TicketPackIcon variant="gold" count={item.goldenTickets} size={44} />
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
                      disabled={busySku !== null}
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
                        {busySku === item.sku ? '...' : item.starsPrice}
                      </span>
                    </button>
                  )}
                </div>
              );
            })}
          </section>

          {/* Exchange Earned Coins for Golden Tickets */}
          <section className="space-y-2 pt-1.5 border-t border-slate-200/80">
            <div className="flex items-center justify-between px-0.5">
              <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                Exchange Coins
              </h2>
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
                      <div className="w-11 h-11 flex items-center justify-center shrink-0 overflow-visible">
                        <TicketPackIcon variant="gold" count={item.goldenTickets} size={44} />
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
                      disabled={!canAfford || busySku !== null}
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
                        {busySku === item.sku ? '...' : item.coinsPrice.toLocaleString()}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      ) : (
        <ThemeShopPanel
          mode="shop"
          user={user}
          coins={coins}
          arcadeXp={arcadeXp}
          onCoinsChange={onCoinsChange}
        />
      )}
      <TicketRewardBurst event={burstEvent} onDone={() => setBurstEvent(null)} />
    </div>
  );
}
