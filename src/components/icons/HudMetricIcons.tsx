// Unified Flat Two-Tone TopHud Metric SVGs (v41.4 — Cohesive Visual Siblings to TicketIcon)
// Zero heavy 3D bevels or drop shadows; clean vector clarity on 375px-390px viewports.
import React, { useId } from 'react';
import type { StreakFlameState } from '../../types/ielts';

export function HudCoinIcon({ size = 20, className = '' }: { size?: number; className?: string }) {
  const uid = useId().replace(/:/g, '');
  const gradId = `hud-coin-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="4" y1="4" x2="20" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDE047" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
      </defs>
      <circle cx="12" cy="12" r="9.25" fill={`url(#${gradId})`} stroke="#B45309" strokeWidth="1.35" />
      <circle cx="12" cy="12" r="6.35" fill="#F59E0B" fillOpacity="0.22" stroke="#FEF3C7" strokeWidth="1" />
      <path
        d="M12 8.2L13.1 10.9L15.8 12L13.1 13.1L12 15.8L10.9 13.1L8.2 12L10.9 10.9L12 8.2Z"
        fill="#FFFBEB"
      />
    </svg>
  );
}

export function HudStreakIcon({
  state = 'extinguished',
  size = 20,
  className = '',
}: {
  state?: StreakFlameState;
  size?: number;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const gradId = `hud-streak-${state}-${uid}`;
  const isLit = state === 'lit';
  const isWarm = state === 'at_risk' || state === 'pending';

  const outerStart = isLit ? '#FDBA74' : isWarm ? '#FDE68A' : '#CBD5E1';
  const outerEnd = isLit ? '#EA580C' : isWarm ? '#D97706' : '#94A3B8';
  const strokeColor = isLit ? '#C2410C' : isWarm ? '#B45309' : '#64748B';
  const innerFill = isLit ? '#FEF08A' : isWarm ? '#FFFBEB' : '#F8FAFC';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="6" y1="3" x2="18" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={outerStart} />
          <stop offset="100%" stopColor={outerEnd} />
        </linearGradient>
      </defs>
      <path
        d="M12.55 2.75C12.22 6.08 9.25 7.72 7.45 10.08C6.12 11.83 5.5 13.68 5.75 15.65C6.16 18.88 8.85 21.25 12.1 21.25C15.82 21.25 18.75 18.36 18.75 14.55C18.75 11.72 17.28 9.25 15.72 7.55C15.42 8.75 14.78 9.58 13.95 10.02C14.72 7.42 14.12 4.65 12.55 2.75Z"
        fill={`url(#${gradId})`}
        stroke={strokeColor}
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      <path
        d="M12.05 13.1C10.92 14.32 10.15 15.32 10.15 16.58C10.15 17.82 11.06 18.75 12.15 18.75C13.3 18.75 14.15 17.85 14.15 16.6C14.15 15.35 13.25 14.22 12.05 13.1Z"
        fill={innerFill}
      />
    </svg>
  );
}
