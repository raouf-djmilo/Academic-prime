// Official-Style Telegram Star (XTR) SVG Icon (v41.4)
// Rounded 5-point warm golden star matching Telegram Stars visual language.
import React, { useId } from 'react';

export interface TelegramStarIconProps {
  size?: number;
  className?: string;
}

export function TelegramStarIcon({ size = 16, className = '' }: TelegramStarIconProps) {
  const uid = useId().replace(/:/g, '');
  const fillId = `tg-star-fill-${uid}`;
  const shineId = `tg-star-shine-${uid}`;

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
        <linearGradient id={fillId} x1="4" y1="2.5" x2="20" y2="21.5" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFE159" />
          <stop offset="48%" stopColor="#FFB800" />
          <stop offset="100%" stopColor="#FF8A00" />
        </linearGradient>
        <linearGradient id={shineId} x1="8" y1="4" x2="15" y2="14" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFDF2" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#FFE885" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Smooth Rounded Telegram Star Silhouette */}
      <path
        d="M10.74 3.22C11.24 2.18 12.76 2.18 13.26 3.22L15.32 7.46C15.52 7.87 15.92 8.15 16.37 8.21L20.99 8.85C22.13 9.01 22.59 10.42 21.75 11.22L18.39 14.42C18.06 14.74 17.91 15.2 17.99 15.65L18.81 20.22C19.01 21.35 17.81 22.22 16.79 21.68L12.66 19.48C12.25 19.26 11.75 19.26 11.34 19.48L7.21 21.68C6.19 22.22 4.99 21.35 5.19 20.22L6.01 15.65C6.09 15.2 5.94 14.74 5.61 14.42L2.25 11.22C1.41 10.42 1.87 9.01 3.01 8.85L7.63 8.21C8.08 8.15 8.48 7.87 8.68 7.46L10.74 3.22Z"
        fill={`url(#${fillId})`}
      />

      {/* Signature Inner Telegram Star Curved Facet */}
      <path
        d="M12.02 4.65L13.52 7.98C13.86 8.72 14.55 9.24 15.36 9.35L18.74 9.82C15.95 10.94 13.78 12.92 12.26 15.46C12.02 15.86 11.42 15.72 11.38 15.26L11.21 13.42C11.12 12.42 10.36 11.61 9.37 11.45L6.08 10.92L8.92 9.48C9.68 9.1 10.26 8.43 10.52 7.62L11.45 4.74C11.55 4.44 11.89 4.38 12.02 4.65Z"
        fill={`url(#${shineId})`}
      />
    </svg>
  );
}
