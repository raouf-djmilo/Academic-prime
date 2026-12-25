// Custom Glossy 3D Global HUD Icons (Revision 28)
// Visual sibling to StreakFlame3D — matching multi-layer radial gradients,
// specular rim highlights, subtle drop shadow, and Retina-crisp SVG clarity.
import React, { useId } from 'react';
import { StreakFlame3D } from './StreakFlame3D';
import type { StreakFlameState } from '../types/ielts';

interface HudIconProps {
  size?: number;
  className?: string;
}

export function Coin3DIcon({ size = 18, className = '' }: HudIconProps) {
  const uid = useId().replace(/:/g, '');
  const rimId = `coin-rim-${uid}`;
  const faceId = `coin-face-${uid}`;
  const innerId = `coin-in-${uid}`;
  const specId = `coin-sp-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={`shrink-0 ${className}`}
      style={{ filter: 'drop-shadow(0 1.5px 2px rgba(180,83,9,0.28))' }}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={rimId} x1="4" y1="2" x2="20" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDE68A" />
          <stop offset="45%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#B45309" />
        </linearGradient>
        <radialGradient id={faceId} cx="35%" cy="30%" r="72%">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="52%" stopColor="#FBBF24" />
          <stop offset="100%" stopColor="#D97706" />
        </radialGradient>
        <linearGradient id={innerId} x1="7" y1="6" x2="17" y2="18" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#B45309" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#FEF3C7" stopOpacity="0.7" />
        </linearGradient>
        <linearGradient id={specId} x1="5" y1="3" x2="14" y2="11" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* 3D Base Thickness */}
      <ellipse cx="12" cy="13.2" rx="9.3" ry="8.8" fill="#92400E" opacity="0.48" />
      {/* Outer Beveled Rim */}
      <circle cx="12" cy="11.6" r="9.4" fill={`url(#${rimId})`} stroke="#92400E" strokeWidth="0.6" strokeOpacity="0.35" />
      {/* Glossy Coin Face */}
      <circle cx="12" cy="11.4" r="7.2" fill={`url(#${faceId})`} stroke={`url(#${innerId})`} strokeWidth="0.9" />
      {/* Subtle Star Stamp */}
      <path
        d="M12 7.4L13.15 9.8L15.8 10.15L13.85 11.95L14.35 14.55L12 13.25L9.65 14.55L10.15 11.95L8.2 10.15L10.85 9.8L12 7.4Z"
        fill="#FFFBEB"
        fillOpacity="0.92"
        stroke="#B45309"
        strokeWidth="0.35"
        strokeOpacity="0.4"
      />
      {/* Top Specular Gloss Arc */}
      <path
        d="M6.3 8.9C7.3 5.9 10.4 4.3 13.6 4.7C11.1 5.4 8.5 7.1 6.3 8.9Z"
        fill={`url(#${specId})`}
      />
    </svg>
  );
}

export function XpBolt3DIcon({ size = 18, className = '' }: HudIconProps) {
  const uid = useId().replace(/:/g, '');
  const bodyId = `xp-b-${uid}`;
  const midId = `xp-m-${uid}`;
  const specId = `xp-s-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={`shrink-0 ${className}`}
      style={{ filter: 'drop-shadow(0 1.5px 2px rgba(2,132,199,0.32))' }}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bodyId} x1="6" y1="2" x2="18" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7DD3FC" />
          <stop offset="48%" stopColor="#0EA5E9" />
          <stop offset="100%" stopColor="#0369A1" />
        </linearGradient>
        <linearGradient id={midId} x1="9" y1="3" x2="15" y2="19" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E0F2FE" />
          <stop offset="55%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
        <linearGradient id={specId} x1="9" y1="3" x2="14" y2="10" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* 3D Depth Extrusion */}
      <path
        d="M13.8 3.2L5.6 13.4H11.4L10.2 21.8L18.4 11.4H12.6L13.8 3.2Z"
        fill="#075985"
        opacity="0.45"
        transform="translate(0, 0.9)"
      />
      {/* Main Glossy Lightning Bolt */}
      <path
        d="M13.8 2.2L5.4 12.6H11.3L10.1 21.2L18.6 10.6H12.7L13.8 2.2Z"
        fill={`url(#${bodyId})`}
        stroke="#075985"
        strokeWidth="0.6"
        strokeOpacity="0.32"
        strokeLinejoin="round"
      />
      {/* Inner Beveled Facet */}
      <path
        d="M12.9 4.7L7.3 11.7H12.2L11.4 17.6L16.7 11.5H11.8L12.9 4.7Z"
        fill={`url(#${midId})`}
        opacity="0.82"
      />
      {/* Specular Reflection */}
      <path
        d="M12.6 4.4L8.3 10.1C9.8 9.2 11.3 8.1 12.2 6.8L12.6 4.4Z"
        fill={`url(#${specId})`}
      />
    </svg>
  );
}

export function StreakFlame3DIcon({
  state = 'lit',
  size = 18,
  justIgnited = false,
  className = '',
}: {
  state?: StreakFlameState;
  size?: number;
  justIgnited?: boolean;
  className?: string;
}) {
  return <StreakFlame3D state={state} size={size} justIgnited={justIgnited} className={className} />;
}
