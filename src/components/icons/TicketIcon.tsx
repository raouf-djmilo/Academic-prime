// Unified Custom Two-Tone Ticket SVG (v41.3 — Identical Geometry for Silver & Gold)
// Flat Apple x Duolingo vector silhouette: only the metallic palette changes between 'silver' and 'gold'.
import React, { useId } from 'react';

export interface TicketIconProps {
  variant: 'silver' | 'gold';
  size?: number;
  className?: string;
}

export function TicketIcon({ variant, size = 18, className = '' }: TicketIconProps) {
  const uid = useId().replace(/:/g, '');
  const gradId = `tkt-body-${variant}-${uid}`;
  const isGold = variant === 'gold';

  const stopStart = isGold ? '#FDE047' : '#E2E8F0';
  const stopEnd = isGold ? '#F59E0B' : '#CBD5E1';
  const stubFill = isGold ? '#D97706' : '#94A3B8';
  const strokeColor = isGold ? '#B45309' : '#64748B';
  const perfColor = isGold ? '#FEF3C7' : '#F8FAFC';
  const emblemFill = isGold ? '#FFFBEB' : '#F8FAFC';
  const emblemStroke = isGold ? '#D97706' : '#64748B';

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
        <linearGradient id={gradId} x1="3" y1="5.5" x2="21" y2="18.5" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={stopStart} />
          <stop offset="100%" stopColor={stopEnd} />
        </linearGradient>
      </defs>

      {/* Main Ticket Body with Left & Right Semicircular Notches */}
      <path
        d="M5 5.5H19C20.38 5.5 21.5 6.62 21.5 8V9.7A2.3 2.3 0 0 0 21.5 14.3V16C21.5 17.38 20.38 18.5 19 18.5H5C3.62 18.5 2.5 17.38 2.5 16V14.3A2.3 2.3 0 0 0 2.5 9.7V8C2.5 6.62 3.62 5.5 5 5.5Z"
        fill={`url(#${gradId})`}
      />

      {/* Right Stub Two-Tone Accent Panel */}
      <path
        d="M15.6 5.5H19C20.38 5.5 21.5 6.62 21.5 8V9.7A2.3 2.3 0 0 0 21.5 14.3V16C21.5 17.38 20.38 18.5 19 18.5H15.6V5.5Z"
        fill={stubFill}
        fillOpacity="0.32"
      />

      {/* Crisp Outer Outline */}
      <path
        d="M5 5.5H19C20.38 5.5 21.5 6.62 21.5 8V9.7A2.3 2.3 0 0 0 21.5 14.3V16C21.5 17.38 20.38 18.5 19 18.5H5C3.62 18.5 2.5 17.38 2.5 16V14.3A2.3 2.3 0 0 0 2.5 9.7V8C2.5 6.62 3.62 5.5 5 5.5Z"
        stroke={strokeColor}
        strokeWidth="1.35"
        strokeLinejoin="round"
      />

      {/* Perforation Line */}
      <line
        x1="15.6"
        y1="7.4"
        x2="15.6"
        y2="16.6"
        stroke={perfColor}
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeDasharray="1.8 2"
      />

      {/* Clean Geometric Center Diamond Mark */}
      <path
        d="M9.4 9.1L10.45 11.15L12.5 12L10.45 12.85L9.4 14.9L8.35 12.85L6.3 12L8.35 11.15L9.4 9.1Z"
        fill={emblemFill}
        stroke={emblemStroke}
        strokeWidth="0.55"
        strokeLinejoin="round"
      />
    </svg>
  );
}
