// Custom Academic PRO Prestige Emblem SVG (v41.4 — Brand Teal Geometric Shield)
import React, { useId } from 'react';

export interface AcademicProIconProps {
  size?: number;
  className?: string;
}

export function AcademicProIcon({ size = 20, className = '' }: AcademicProIconProps) {
  const uid = useId().replace(/:/g, '');
  const gradId = `pro-shield-${uid}`;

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
        <linearGradient id={gradId} x1="4" y1="3" x2="20" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#14B8A6" />
          <stop offset="100%" stopColor="#0F766E" />
        </linearGradient>
      </defs>

      {/* Clean Geometric Prestige Shield */}
      <path
        d="M12 2.75L19.25 5.65C19.86 5.89 20.25 6.48 20.25 7.13V12.15C20.25 16.45 17.28 19.95 12.56 21.38C12.2 21.49 11.8 21.49 11.44 21.38C6.72 19.95 3.75 16.45 3.75 12.15V7.13C3.75 6.48 4.14 5.89 4.75 5.65L12 2.75Z"
        fill={`url(#${gradId})`}
        stroke="#0B6B60"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />

      {/* Right Half Subtle Two-Tone Facet */}
      <path
        d="M12 3.35L18.85 6.08C19.26 6.24 19.55 6.64 19.55 7.09V12.1C19.55 15.95 16.86 19.14 12.45 20.6L12 20.75V3.35Z"
        fill="#0B6B60"
        fillOpacity="0.2"
      />

      {/* Crisp Inner Prestige Spark / Diamond */}
      <path
        d="M12 7.2L13.45 10.55L16.8 12L13.45 13.45L12 16.8L10.55 13.45L7.2 12L10.55 10.55L12 7.2Z"
        fill="#F0FDFA"
      />
    </svg>
  );
}
