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

export function Coin3DIcon({ size = 22, className = '' }: HudIconProps) {
  return (
    <img
      src="./icons/a7_coin_3d.webp?v=418"
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      decoding="async"
      draggable={false}
      className={`shrink-0 object-contain select-none pointer-events-none ${className}`}
      style={{ width: size, height: size }}
    />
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
