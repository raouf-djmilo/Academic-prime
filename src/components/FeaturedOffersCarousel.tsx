// Featured Offers Hero Carousel (v42.3 — PRO · 30d & Streak Freeze)
// - Auto-rotates every 5s (pauses on user touch/drag, resumes after 5.5s, respects prefers-reduced-motion)
// - Native scroll-snap touch swipe + desktop mouse drag support (zero extra libs)
// - Slide 1: PRO · 30d in bright Retro of the 80s palette (#FFD814 / #00BF9C / #FA4E93 / #3B46A4), no VIP badge
// - Slide 2: Streak Freeze in bright Blue Sea (#0284C7 / #0891B2 / #38BDF8) with geometric SVG/CSS frost (no blur filters)
import React, { useEffect, useRef, useState } from 'react';
import { ShieldOff } from 'lucide-react';
import { haptics } from '../services/tgServerless';
import type { StarsSkuItem, TicketWalletSnapshot } from '../services/ticketClient';
import { AcademicProIcon } from './icons/AcademicProIcon';
import { HudCoinIcon } from './icons/HudMetricIcons';
import { STREAK_FRONT_ASSETS } from './icons/StreakFlameIcon';
import { TelegramStarIcon } from './icons/TelegramStarIcon';
import { TicketIcon } from './icons/TicketIcon';

const AUTO_ROTATE_MS = 5000;
const RESUME_DELAY_MS = 5500;

interface FeaturedOffersCarouselProps {
  proItem: StarsSkuItem;
  freezeItem: StarsSkuItem;
  wallet: TicketWalletSnapshot;
  effectiveFreezes: number;
  busyKey: string | null;
  proBusyKey: string;
  freezeBusyKey: string;
  onBuy: (item: StarsSkuItem) => void;
}

export function FeaturedOffersCarousel({
  proItem,
  freezeItem,
  wallet,
  effectiveFreezes,
  busyKey,
  proBusyKey,
  freezeBusyKey,
  onBuy,
}: FeaturedOffersCarouselProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const activeIndexRef = useRef(0);
  const isInteractingRef = useRef(false);
  const resumeTimerRef = useRef<number | null>(null);
  const mouseDragRef = useRef<{
    down: boolean;
    startX: number;
    startScroll: number;
    moved: boolean;
  }>({ down: false, startX: 0, startScroll: 0, moved: false });
  const suppressClickRef = useRef(false);

  const isFreezeFull = effectiveFreezes >= 2;
  const goldLeft = wallet.proDailyGoldRemaining ?? 5;
  const goldMax = wallet.proDailyGoldMax ?? 5;
  const silverLeft = wallet.proDailySilverRemaining ?? 10;
  const silverMax = wallet.proDailySilverMax ?? 10;

  useEffect(() => {
    activeIndexRef.current = activeIndex;
  }, [activeIndex]);

  const clearResumeTimer = () => {
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  };

  const pauseAutoRotate = () => {
    isInteractingRef.current = true;
    clearResumeTimer();
  };

  const scheduleResumeAutoRotate = () => {
    clearResumeTimer();
    resumeTimerRef.current = window.setTimeout(() => {
      isInteractingRef.current = false;
      resumeTimerRef.current = null;
    }, RESUME_DELAY_MS);
  };

  useEffect(() => {
    return () => clearResumeTimer();
  }, []);

  const goToSlide = (idx: number, userTriggered = false) => {
    const target = idx === 1 ? 1 : 0;
    const el = trackRef.current;
    if (userTriggered) {
      pauseAutoRotate();
      scheduleResumeAutoRotate();
      haptics.select();
    }
    if (!el) {
      setActiveIndex(target);
      return;
    }
    el.scrollTo({
      left: target * el.clientWidth,
      behavior: 'smooth',
    });
    setActiveIndex(target);
  };

  // Auto-rotate every 5s unless paused, busy in checkout, tab hidden, or prefers-reduced-motion
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    const id = window.setInterval(() => {
      if (isInteractingRef.current || busyKey !== null || document.hidden) return;
      const el = trackRef.current;
      if (!el || el.clientWidth <= 0) return;
      const next = activeIndexRef.current === 0 ? 1 : 0;
      el.scrollTo({
        left: next * el.clientWidth,
        behavior: 'smooth',
      });
      setActiveIndex(next);
    }, AUTO_ROTATE_MS);

    return () => window.clearInterval(id);
  }, [busyKey]);

  const handleScroll = () => {
    const el = trackRef.current;
    if (!el || el.clientWidth <= 0) return;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    const clamped = idx >= 1 ? 1 : 0;
    if (clamped !== activeIndexRef.current) {
      setActiveIndex(clamped);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    pauseAutoRotate();
    if (e.pointerType !== 'mouse') return;
    const el = trackRef.current;
    if (!el) return;
    mouseDragRef.current = {
      down: true,
      startX: e.clientX,
      startScroll: el.scrollLeft,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = mouseDragRef.current;
    if (!drag.down || e.pointerType !== 'mouse') return;
    const el = trackRef.current;
    if (!el) return;
    const dx = e.clientX - drag.startX;
    if (Math.abs(dx) > 6) drag.moved = true;
    el.scrollLeft = drag.startScroll - dx;
  };

  const finishMouseDrag = () => {
    const drag = mouseDragRef.current;
    if (drag.down) {
      drag.down = false;
      if (drag.moved) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 120);
        const el = trackRef.current;
        if (el && el.clientWidth > 0) {
          const idx = Math.round(el.scrollLeft / el.clientWidth) >= 1 ? 1 : 0;
          el.scrollTo({ left: idx * el.clientWidth, behavior: 'smooth' });
          setActiveIndex(idx);
        }
      }
      drag.moved = false;
    }
    scheduleResumeAutoRotate();
  };

  const guardBuy = (item: StarsSkuItem) => {
    if (suppressClickRef.current) return;
    pauseAutoRotate();
    scheduleResumeAutoRotate();
    onBuy(item);
  };

  return (
    <div
      className="w-full"
      role="region"
      aria-roledescription="carousel"
      aria-label="Featured offers"
    >
      <div
        ref={trackRef}
        onScroll={handleScroll}
        onTouchStart={pauseAutoRotate}
        onTouchEnd={scheduleResumeAutoRotate}
        onTouchCancel={scheduleResumeAutoRotate}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishMouseDrag}
        onPointerLeave={finishMouseDrag}
        onPointerCancel={finishMouseDrag}
        className="no-scrollbar flex items-stretch overflow-x-auto snap-x snap-mandatory scroll-smooth select-none cursor-grab active:cursor-grabbing rounded-[22px]"
        style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-x pan-y' }}
      >
        {/* Slide 1: PRO · 30d (Retro of the 80s: #FFD814 / #00BF9C / #FA4E93 / #3B46A4) */}
        <div
          className="w-full shrink-0 snap-center snap-always"
          role="group"
          aria-roledescription="slide"
          aria-label="1 of 2: PRO 30 days"
        >
          <div
            className="relative h-full min-h-[154px] rounded-[22px] overflow-hidden p-3.5 flex flex-col justify-between"
            style={{
              background: 'linear-gradient(135deg, #FFE44D 0%, #FFD814 100%)',
              border: '1px solid rgba(59, 70, 164, 0.16)',
              boxShadow: '0 6px 18px rgba(59, 70, 164, 0.10)',
            }}
          >
            {/* Geometric Retro 80s accents (pure SVG, clean corners) */}
            <svg
              aria-hidden="true"
              viewBox="0 0 360 160"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 w-full h-full"
            >
              {/* Top-right Blue-green (#00BF9C) diagonal ribbon */}
              <polygon points="262,0 318,0 360,42 360,84" fill="#00BF9C" opacity="0.28" />
              <polygon points="306,0 360,0 360,54" fill="#00BF9C" opacity="0.48" />
              {/* Bottom-right Go To Pink (#FA4E93) accent wedge */}
              <polygon points="274,160 360,88 360,160" fill="#FA4E93" opacity="0.24" />
              <polygon points="312,160 360,118 360,160" fill="#FA4E93" opacity="0.42" />
              {/* Crisp Authentic Blue (#3B46A4) geometric diagonal lines */}
              <line x1="252" y1="0" x2="360" y2="108" stroke="#3B46A4" strokeWidth="1.5" opacity="0.20" />
              <line x1="286" y1="160" x2="360" y2="96" stroke="#3B46A4" strokeWidth="1.5" opacity="0.18" />
              {/* Bottom-left crisp Retro 80s accent bar (pure #00BF9C, #FA4E93, #3B46A4) */}
              <rect x="0" y="154" width="112" height="6" fill="#00BF9C" opacity="1" />
              <rect x="112" y="154" width="56" height="6" fill="#FA4E93" opacity="1" />
              <rect x="168" y="154" width="44" height="6" fill="#3B46A4" opacity="1" />
              {/* Small clean circle accent */}
              <circle cx="24" cy="18" r="18" fill="#00BF9C" opacity="0.12" />
            </svg>

            {/* Top Header Row: Emblem + Title + Authentic Blue CTA */}
            <div className="relative z-10 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="w-[58px] h-[58px] flex items-center justify-center shrink-0 overflow-visible">
                  <AcademicProIcon size={58} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-nowrap">
                    <p className="text-[18px] font-black text-[#1E2460] tracking-tight leading-none whitespace-nowrap">
                      PRO · 30d
                    </p>
                    {wallet.isPro && (
                      <span className="px-2 py-0.5 rounded-full bg-[#3B46A4]/15 border border-[#3B46A4]/25 text-[#1E2460] text-[9.5px] font-extrabold leading-none whitespace-nowrap shrink-0 num-tabular">
                        {wallet.proDaysLeft}d left
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] font-semibold text-[#1E2460]/75 leading-tight mt-1 whitespace-nowrap truncate">
                    {wallet.isPro ? 'Active subscription' : 'Full access · 30 days'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => guardBuy(proItem)}
                className="tactile-25d tactile-25d-interactive h-10 px-3.5 rounded-xl text-[13px] font-extrabold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-55"
                style={{
                  backgroundColor: '#3B46A4',
                  borderColor: '#2B3482',
                  color: '#FFFFFF',
                  ['--lip-color' as string]: '#232B6D',
                }}
              >
                <TelegramStarIcon size={17} />
                <span className="num-tabular">
                  {busyKey === proBusyKey ? '...' : proItem.starsPrice.toLocaleString()}
                </span>
              </button>
            </div>

            {/* Organized 2x2 Benefit Grid with real app icons */}
            <div className="relative z-10 grid grid-cols-2 gap-1.5 mt-2.5">
              <div className="h-7 px-2.5 rounded-lg bg-white/70 text-[#0F172A] text-[11px] font-bold flex items-center gap-2 whitespace-nowrap min-w-0 num-tabular">
                <TicketIcon variant="gold" size={19} />
                <span className="truncate">
                  {wallet.isPro ? `${goldLeft}/${goldMax} Gold left` : '5 Gold / day'}
                </span>
              </div>
              <div className="h-7 px-2.5 rounded-lg bg-white/70 text-[#0F172A] text-[11px] font-bold flex items-center gap-2 whitespace-nowrap min-w-0 num-tabular">
                <TicketIcon variant="silver" size={19} />
                <span className="truncate">
                  {wallet.isPro ? `${silverLeft}/${silverMax} Silver left` : '10 Silver / day'}
                </span>
              </div>
              <div className="h-7 px-2.5 rounded-lg bg-white/70 text-[#0F172A] text-[11px] font-bold flex items-center gap-2 whitespace-nowrap min-w-0">
                <HudCoinIcon size={17} />
                <span className="truncate">10,000 Coins</span>
              </div>
              <div className="h-7 px-2.5 rounded-lg bg-white/70 text-[#0F172A] text-[11px] font-bold flex items-center gap-2 whitespace-nowrap min-w-0">
                <ShieldOff className="w-[16px] h-[16px] text-[#3B46A4] shrink-0" strokeWidth={2.1} />
                <span className="truncate">1.5x · Ad-Free</span>
              </div>
            </div>
          </div>
        </div>

        {/* Slide 2: Streak Freeze (Blue Sea + Geometric Ice/Frost SVG & CSS only) */}
        <div
          className="w-full shrink-0 snap-center snap-always"
          role="group"
          aria-roledescription="slide"
          aria-label="2 of 2: Streak Freeze"
        >
          <div
            className="relative h-full min-h-[154px] rounded-[22px] overflow-hidden p-3.5 flex flex-col justify-between"
            style={{
              background: 'linear-gradient(135deg, #0284C7 0%, #0891B2 52%, #38BDF8 100%)',
              border: '1px solid rgba(224, 242, 254, 0.36)',
              boxShadow: '0 6px 18px rgba(2, 132, 199, 0.18)',
            }}
          >
            {/* Diagonal icy sheen overlay (pure CSS gradient, no blur filters) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'linear-gradient(115deg, transparent 24%, rgba(255,255,255,0.16) 40%, rgba(224,242,254,0.08) 52%, transparent 66%)',
              }}
            />

            {/* Top icy rim highlight */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
              style={{
                background:
                  'linear-gradient(90deg, rgba(255,255,255,0.55) 0%, rgba(224,242,254,0.14) 50%, rgba(255,255,255,0.48) 100%)',
              }}
            />

            {/* Geometric frost facets & crystalline snowflakes (SVG only) */}
            <svg
              aria-hidden="true"
              viewBox="0 0 360 160"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 w-full h-full"
            >
              {/* Corner ice shards */}
              <polygon points="0,0 74,0 26,42 0,28" fill="#E0F2FE" opacity="0.18" />
              <polygon points="0,160 0,104 44,160" fill="#FFFFFF" opacity="0.14" />
              <polygon points="360,0 278,0 324,50 360,30" fill="#E0F2FE" opacity="0.22" />
              <polygon points="360,160 290,160 338,108 360,122" fill="#FFFFFF" opacity="0.18" />
              <polygon points="324,50 360,30 360,86" fill="#FFFFFF" opacity="0.10" />
              {/* Facet edge hairlines */}
              <polyline points="278,0 324,50 360,30" fill="none" stroke="#FFFFFF" strokeWidth="1" opacity="0.32" />
              <polyline points="290,160 338,108 360,122" fill="none" stroke="#FFFFFF" strokeWidth="1" opacity="0.26" />
              {/* Upper-right snowflake crystal */}
              <g transform="translate(300 44)" stroke="#FFFFFF" strokeWidth="1.2" strokeLinecap="round" opacity="0.34">
                <line x1="0" y1="-11" x2="0" y2="11" />
                <line x1="-9.5" y1="-5.5" x2="9.5" y2="5.5" />
                <line x1="-9.5" y1="5.5" x2="9.5" y2="-5.5" />
                <line x1="-3" y1="-8" x2="0" y2="-5.5" />
                <line x1="3" y1="-8" x2="0" y2="-5.5" />
                <line x1="-3" y1="8" x2="0" y2="5.5" />
                <line x1="3" y1="8" x2="0" y2="5.5" />
              </g>
              {/* Small lower-left crystal */}
              <g transform="translate(26 126)" stroke="#E0F2FE" strokeWidth="1" strokeLinecap="round" opacity="0.30">
                <line x1="0" y1="-7" x2="0" y2="7" />
                <line x1="-6" y1="-3.5" x2="6" y2="3.5" />
                <line x1="-6" y1="3.5" x2="6" y2="-3.5" />
              </g>
            </svg>

            {/* Top Header Row: Free Transparent Frozen Emblem + Title/Inventory + White CTA */}
            <div className="relative z-10 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <div className="w-[60px] h-[60px] flex items-center justify-center shrink-0 overflow-visible">
                  <img
                    src={STREAK_FRONT_ASSETS.frozen}
                    alt="Streak Freeze"
                    width={60}
                    height={60}
                    decoding="async"
                    draggable={false}
                    className="shrink-0 object-contain select-none pointer-events-none"
                    style={{
                      width: 60,
                      height: 60,
                      transform: 'scale(1.18)',
                      filter: 'drop-shadow(0 4px 10px rgba(3, 105, 161, 0.30))',
                    }}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-nowrap min-w-0">
                    <p className="text-[17px] font-black text-white tracking-tight leading-none whitespace-nowrap truncate">
                      Streak Freeze
                    </p>
                    <span className="px-2 py-0.5 rounded-full bg-white/20 border border-white/30 text-white text-[10px] font-extrabold leading-none whitespace-nowrap shrink-0 num-tabular">
                      {effectiveFreezes}/2
                    </span>
                  </div>
                  <p className="text-[11px] font-semibold text-[#E0F2FE]/95 leading-tight mt-1 whitespace-nowrap truncate">
                    {isFreezeFull ? 'Inventory full' : 'Ice shield protection'}
                  </p>
                </div>
              </div>

              {isFreezeFull ? (
                <button
                  type="button"
                  disabled
                  className="h-10 px-3 rounded-xl bg-white/22 border border-white/35 text-[11.5px] font-extrabold text-white shrink-0 whitespace-nowrap cursor-not-allowed"
                >
                  Max 2/2
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() => guardBuy(freezeItem)}
                  className="tactile-25d tactile-25d-interactive h-10 px-3.5 rounded-xl text-[13px] font-extrabold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-55"
                  style={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#E0F2FE',
                    color: '#0369A1',
                    ['--lip-color' as string]: '#BAE6FD',
                  }}
                >
                  <TelegramStarIcon size={17} />
                  <span className="num-tabular">
                    {busyKey === freezeBusyKey ? '...' : freezeItem.starsPrice}
                  </span>
                </button>
              )}
            </div>

            {/* Organized Benefit Grid matching Slide 1 height parity */}
            <div className="relative z-10 grid grid-cols-2 gap-1.5 mt-2.5">
              <div className="h-7 px-2.5 rounded-lg bg-white/18 border border-white/25 text-white text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap min-w-0">
                <span className="w-1.5 h-1.5 rounded-full bg-[#E0F2FE] shrink-0" aria-hidden="true" />
                <span className="truncate">Saves 1 missed day</span>
              </div>
              <div className="h-7 px-2.5 rounded-lg bg-white/18 border border-white/25 text-white text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap min-w-0">
                <span className="w-1.5 h-1.5 rounded-full bg-[#E0F2FE] shrink-0" aria-hidden="true" />
                <span className="truncate">Max 2 stored</span>
              </div>
              <div className="col-span-2 h-7 px-2.5 rounded-lg bg-white/18 border border-white/25 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 whitespace-nowrap min-w-0">
                <span className="w-1.5 h-1.5 rounded-full bg-white shrink-0" aria-hidden="true" />
                <span className="truncate">Auto-activates on miss</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Pagination Dots */}
      <div className="flex items-center justify-center gap-1.5 mt-2" aria-label="Offer slides">
        {[
          { idx: 0, label: 'PRO 30d offer', activeBg: 'bg-[#3B46A4]' },
          { idx: 1, label: 'Streak Freeze offer', activeBg: 'bg-[#0284C7]' },
        ].map(({ idx, label, activeBg }) => {
          const active = activeIndex === idx;
          return (
            <button
              key={idx}
              type="button"
              onClick={() => goToSlide(idx, true)}
              aria-label={label}
              aria-current={active ? 'true' : undefined}
              className="py-1 px-0.5 flex items-center justify-center"
            >
              <span
                className={`block h-1.5 rounded-full transition-all duration-300 ${
                  active ? `w-5 ${activeBg}` : 'w-1.5 bg-slate-300'
                }`}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}
