// Lightweight GPU-only Ticket Reward Burst (v41.8.1 — Clean Apple iOS Aesthetic, Zero Neon)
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
  { x: 0, y: -56, delay: 75, rot: 45, size: 10, shape: 'diamond', colorIdx: 0 },
  { x: 36, y: -42, delay: 95, rot: 25, size: 7, shape: 'dot', colorIdx: 1 },
  { x: 56, y: -12, delay: 80, rot: 60, size: 9, shape: 'diamond', colorIdx: 2 },
  { x: 46, y: 26, delay: 110, rot: 35, size: 6, shape: 'dot', colorIdx: 0 },
  { x: 20, y: 50, delay: 90, rot: 50, size: 8, shape: 'diamond', colorIdx: 1 },
  { x: -20, y: 50, delay: 100, rot: -45, size: 7, shape: 'dot', colorIdx: 2 },
  { x: -48, y: 24, delay: 85, rot: -30, size: 9, shape: 'diamond', colorIdx: 0 },
  { x: -56, y: -14, delay: 95, rot: -55, size: 6, shape: 'dot', colorIdx: 1 },
  { x: -36, y: -43, delay: 80, rot: -40, size: 10, shape: 'diamond', colorIdx: 2 },
  { x: 14, y: -60, delay: 115, rot: 20, size: 5, shape: 'dot', colorIdx: 1 },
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
    ? ['#D97706', '#F59E0B', '#FCD34D']
    : ['#94A3B8', '#CBD5E1', '#64748B'];
  const ringBorderClass = isGold ? 'border-[#D97706]/50' : 'border-[#94A3B8]/55';
  const labelText = `+${Math.max(1, event.amount)} ${isGold ? 'Gold' : 'Silver'}`;
  const labelColorClass = isGold ? 'text-[#92400E]' : 'text-[#0F172A]';

  return createPortal(
    <div
      key={event.id}
      aria-live="polite"
      aria-label={`${labelText} ticket added`}
      className="fixed inset-0 z-[9999] pointer-events-none flex items-center justify-center"
    >
      <div className="relative flex flex-col items-center justify-center">
        {/* Expanding subtle hairline shockwave ring */}
        <span
          aria-hidden="true"
          className={`pa-ticket-burst-ring absolute w-14 h-14 rounded-full border-[1.5px] ${ringBorderClass}`}
        />

        {/* 10 deterministic polar SVG micro-sparks (calm flat tones, zero glow) */}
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

        {/* Plain clean Apple-style floating text (+1 Silver / +1 Gold — no border, no pill, no glow) */}
        <span
          className={`pa-ticket-burst-label absolute -top-7 text-[15px] font-semibold tracking-tight whitespace-nowrap num-tabular ${labelColorClass}`}
          style={{ textShadow: '0 1px 6px rgba(255, 255, 255, 0.92)' }}
        >
          {labelText}
        </span>
      </div>
    </div>,
    document.body
  );
}

