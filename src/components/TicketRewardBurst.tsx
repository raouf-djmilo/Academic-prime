// Lightweight GPU-only Ticket Reward Burst (v41.8)
// - Rendered in document.body via createPortal so overflow-hidden containers never clip sparks
// - Strictly transform + opacity CSS animations (0 KB extra libraries, 0% blur, zero emojis)
// - Honors prefers-reduced-motion; fired ONLY after server confirmation (ok: true)
import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { haptics } from '../services/tgServerless';
import { TicketIcon } from './icons/TicketIcon';

export interface TicketRewardBurstEvent {
  id: number;
  variant: 'silver' | 'gold';
  amount: number;
}

interface TicketRewardBurstProps {
  event: TicketRewardBurstEvent | null;
  onDone: () => void;
}

interface SparkSpec {
  x: number;
  y: number;
  delay: number;
  rot: number;
  size: number;
  shape: 'diamond' | 'dot';
  colorIdx: 0 | 1 | 2;
}

const SPARKS: readonly SparkSpec[] = [
  { x: 0, y: -58, delay: 75, rot: 45, size: 11, shape: 'diamond', colorIdx: 0 },
  { x: 38, y: -44, delay: 95, rot: 25, size: 8, shape: 'dot', colorIdx: 1 },
  { x: 58, y: -12, delay: 80, rot: 60, size: 10, shape: 'diamond', colorIdx: 2 },
  { x: 48, y: 28, delay: 110, rot: 35, size: 7, shape: 'dot', colorIdx: 0 },
  { x: 22, y: 52, delay: 90, rot: 50, size: 9, shape: 'diamond', colorIdx: 1 },
  { x: -22, y: 52, delay: 100, rot: -45, size: 8, shape: 'dot', colorIdx: 2 },
  { x: -50, y: 26, delay: 85, rot: -30, size: 10, shape: 'diamond', colorIdx: 0 },
  { x: -58, y: -14, delay: 95, rot: -55, size: 7, shape: 'dot', colorIdx: 1 },
  { x: -38, y: -45, delay: 80, rot: -40, size: 11, shape: 'diamond', colorIdx: 2 },
  { x: 14, y: -62, delay: 115, rot: 20, size: 6, shape: 'dot', colorIdx: 1 },
];

export function TicketRewardBurst({ event, onDone }: TicketRewardBurstProps) {
  useEffect(() => {
    if (!event) return;
    haptics.success();
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(onDone, reduced ? 650 : 940);
    return () => window.clearTimeout(timer);
  }, [event?.id]);

  if (!event || typeof document === 'undefined') return null;

  const isGold = event.variant === 'gold';
  const sparkColors: readonly [string, string, string] = isGold
    ? ['#F59E0B', '#FBBF24', '#0F8B7D']
    : ['#0F8B7D', '#94A3B8', '#CBD5E1'];
  const ringBorderClass = isGold ? 'border-amber-400/75' : 'border-[#0F8B7D]/65';
  const labelText = `+${Math.max(1, event.amount)} ${isGold ? 'Golden' : 'Silver'}`;
  const labelToneClass = isGold
    ? 'bg-[#FEFCE8] border-amber-300/80 text-[#92400E]'
    : 'bg-white border-teal-200 text-[#0F766E]';

  return createPortal(
    <div
      key={event.id}
      aria-live="polite"
      aria-label={`${labelText} ticket added`}
      className="fixed inset-0 z-[9999] pointer-events-none flex items-center justify-center"
    >
      <div className="relative flex flex-col items-center justify-center">
        {/* Expanding crisp shockwave ring */}
        <span
          aria-hidden="true"
          className={`pa-ticket-burst-ring absolute w-14 h-14 rounded-full border-2 ${ringBorderClass}`}
        />

        {/* 10 deterministic polar SVG micro-sparks */}
        {SPARKS.map((sp, i) => (
          <svg
            key={i}
            aria-hidden="true"
            width={sp.size}
            height={sp.size}
            viewBox="0 0 12 12"
            fill="none"
            className="pa-ticket-burst-spark absolute"
            style={{
              ['--sp-x' as string]: `${sp.x}px`,
              ['--sp-y' as string]: `${sp.y}px`,
              ['--sp-delay' as string]: `${sp.delay}ms`,
              ['--sp-rot' as string]: `${sp.rot}deg`,
            }}
          >
            {sp.shape === 'diamond' ? (
              <path
                d="M6 0.5L7.6 4.4L11.5 6L7.6 7.6L6 11.5L4.4 7.6L0.5 6L4.4 4.4L6 0.5Z"
                fill={sparkColors[sp.colorIdx]}
              />
            ) : (
              <circle cx="6" cy="6" r="4.5" fill={sparkColors[sp.colorIdx]} />
            )}
          </svg>
        ))}

        {/* Hero Ticket Pop */}
        <div className="pa-ticket-burst-icon relative z-10 flex items-center justify-center">
          <TicketIcon variant={event.variant} size={60} />
        </div>

        {/* Crisp floating +1 Silver / +1 Gold label */}
        <span
          className={`pa-ticket-burst-label absolute -top-9 px-2.5 py-0.5 rounded-full border text-[12px] font-extrabold whitespace-nowrap shadow-[0_6px_16px_rgba(15,23,42,0.12)] num-tabular ${labelToneClass}`}
        >
          {labelText}
        </span>
      </div>
    </div>,
    document.body
  );
}
