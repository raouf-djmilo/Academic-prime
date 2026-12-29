// Dedicated Shop Tab View (v42.0 — Pure Storefront: Tickets | Skins)
// - Clean Apple/iOS flat geometry (no blur filters, zero Box-in-Box nesting, zero emojis)
// - Reuses exact v41.6 Stars catalog pricing (49 / 129 / 249 / 299 / 50) & balanced icons
// - Reuses R2 ThemeShopPanel (mode='shop') with live pa_customization_updated sync
import React, { useMemo, useState } from 'react';
import { haptics } from '../services/tgServerless';
import {
  DEFAULT_STARS_CATALOG,
  purchaseStarsSku,
  type StarsSkuItem,
  type TicketWalletState,
} from '../services/ticketClient';
import type { UserProgressState } from '../types/ielts';
import { AcademicProIcon } from './icons/AcademicProIcon';
import { STREAK_FRONT_ASSETS } from './icons/StreakFlameIcon';
import { TelegramStarIcon } from './icons/TelegramStarIcon';
import { TicketPackIcon } from './icons/TicketIcon';
import { ThemeShopPanel } from './ThemeShopPanel';

export type ShopSection = 'tickets' | 'skins';

interface ShopViewProps {
  user: UserProgressState;
  section: ShopSection;
  onSelectSection: (section: ShopSection) => void;
  coins?: number;
  arcadeXp?: number;
  walletState: TicketWalletState;
  onWalletUpdated: (next: TicketWalletState) => void;
  onCoinsChange?: (nextCoins: number) => void;
}

const SHORT_SKU_COPY: Record<StarsSkuItem['sku'], { title: string; subtitle: string }> = {
  golden_5: {
    title: '5 Golden Tickets',
    subtitle: '4P Squad · 6 Rounds · Pro',
  },
  golden_15: {
    title: '15 Golden Tickets',
    subtitle: 'Squad matches & all accents',
  },
  golden_35: {
    title: '35 Golden Tickets',
    subtitle: 'Best value for squad hosts',
  },
  academic_pro_30d: {
    title: 'Academic PRO · 30d',
    subtitle: 'Unlimited Golden · 1.5x · Ad-Free',
  },
  streak_freeze: {
    title: 'Streak Freeze',
    subtitle: 'Protects 1 missed day',
  },
};

export function ShopView({
  user,
  section,
  onSelectSection,
  coins,
  arcadeXp,
  walletState,
  onWalletUpdated,
  onCoinsChange,
}: ShopViewProps) {
  const [busySku, setBusySku] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; tone: 'teal' | 'amber' } | null>(null);

  const { catalog } = walletState;
  const storeCatalog = useMemo(() => {
    const valid = (catalog || []).filter((item) => item.sku in SHORT_SKU_COPY);
    return valid.length >= 4 ? valid : DEFAULT_STARS_CATALOG;
  }, [catalog]);

  const showNotice = (text: string, tone: 'teal' | 'amber' = 'teal') => {
    setNotice({ text, tone });
    window.setTimeout(() => setNotice(null), 3600);
  };

  const handleBuySku = async (item: StarsSkuItem) => {
    if (busySku) return;
    haptics.tap('medium');
    setBusySku(item.sku);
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
      setBusySku(null);
    }
  };

  return (
    <div className="max-w-lg mx-auto px-4 pt-2 pb-32 space-y-4">
      {/* Header + 2-Tab Segmented Switcher */}
      <div className="space-y-3">
        <div className="flex items-end justify-between gap-2 px-0.5">
          <div>
            <h1 className="text-[22px] font-black text-[#0F172A] tracking-tight leading-none">
              Shop
            </h1>
            <p className="text-[11.5px] font-medium text-slate-500 mt-1">
              {section === 'tickets'
                ? 'Host pays 1 · Invited friends join free'
                : 'Themes, avatar frames & card skins'}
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
        <section className="space-y-2.5">
          {storeCatalog.map((item) => {
            const isProSku = item.proDays > 0;
            const isFreeze = item.streakFreezes > 0;
            const copy = SHORT_SKU_COPY[item.sku] || {
              title: item.title,
              subtitle: item.description,
            };
            return (
              <div
                key={item.sku}
                className="tactile-25d rounded-2xl px-3 py-2.5 flex items-center justify-between gap-2.5"
                style={
                  isProSku
                    ? {
                        backgroundColor: '#F0FDFA',
                        borderColor: '#5EEAD4',
                        ['--lip-color' as string]: '#2DD4BF',
                      }
                    : {
                        backgroundColor: '#FFFFFF',
                        borderColor: '#E2E8F0',
                        ['--lip-color' as string]: '#CBD5E1',
                      }
                }
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="w-12 h-12 flex items-center justify-center shrink-0 overflow-visible">
                    {isProSku ? (
                      <AcademicProIcon size={48} />
                    ) : isFreeze ? (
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
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-[13px] font-bold text-[#0F172A] leading-tight">
                        {copy.title}
                      </p>
                      {item.badge && (
                        <span
                          className={`px-1.5 py-0.5 rounded-full border text-[9.5px] font-semibold leading-none ${
                            isProSku
                              ? 'bg-teal-50 border-teal-200/80 text-[#0F766E]'
                              : 'bg-slate-50 border-slate-200 text-slate-600'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-medium text-slate-500 leading-snug mt-0.5">
                      {copy.subtitle}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={busySku !== null}
                  onClick={() => handleBuySku(item)}
                  className="tactile-25d tactile-25d-interactive h-9 px-3.5 rounded-xl text-[12.5px] font-extrabold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                  style={
                    isProSku
                      ? {
                          backgroundColor: '#0F8B7D',
                          borderColor: '#0B6B60',
                          color: '#FFFFFF',
                          ['--lip-color' as string]: '#09554C',
                        }
                      : {
                          backgroundColor: '#0F172A',
                          borderColor: '#1E293B',
                          color: '#FFFFFF',
                          ['--lip-color' as string]: '#020617',
                        }
                  }
                >
                  <TelegramStarIcon size={18} />
                  <span className="num-tabular">
                    {busySku === item.sku ? '...' : item.starsPrice}
                  </span>
                </button>
              </div>
            );
          })}
        </section>
      ) : (
        <ThemeShopPanel
          mode="shop"
          user={user}
          coins={coins}
          arcadeXp={arcadeXp}
          onCoinsChange={onCoinsChange}
        />
      )}
    </div>
  );
}
