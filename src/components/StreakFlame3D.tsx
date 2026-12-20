import React, { useId } from 'react';
import { StreakFlameState } from '../types/ielts';

interface StreakFlame3DProps {
  state: StreakFlameState;
  size?: number;
  justIgnited?: boolean;
  className?: string;
}

/**
 * Custom glossy 3D-style inline SVG Flame with 4 distinct visual states:
 * - extinguished: frosted cool-slate glass droplet (0 streak / broken)
 * - pending: soft muted bronze-amber glass flame awaiting today's ignition
 * - at_risk: glowing deep ember coral-orange flame with subtle pulsing halo
 * - lit: vivid multi-layer 3D flame with bright inner core & specular reflection
 */
export function StreakFlame3D({
  state,
  size = 20,
  justIgnited = false,
  className = '',
}: StreakFlame3DProps) {
  const uid = useId().replace(/:/g, '');
  const outerId = `fl-out-${uid}`;
  const midId = `fl-mid-${uid}`;
  const coreId = `fl-core-${uid}`;
  const rimId = `fl-rim-${uid}`;
  const shadowId = `fl-shd-${uid}`;

  const palettes: Record<
    StreakFlameState,
    {
      outerTop: string;
      outerMid: string;
      outerBot: string;
      midTop: string;
      midBot: string;
      coreCenter: string;
      coreEdge: string;
      stroke: string;
      shadow: string;
      specularOpacity: number;
    }
  > = {
    extinguished: {
      outerTop: '#E2E8F0',
      outerMid: '#CBD5E1',
      outerBot: '#94A3B8',
      midTop: '#F1F5F9',
      midBot: '#B6C2D1',
      coreCenter: '#FFFFFF',
      coreEdge: 'rgba(203, 213, 225, 0.25)',
      stroke: 'rgba(100, 116, 139, 0.35)',
      shadow: 'rgba(71, 85, 105, 0.22)',
      specularOpacity: 0.72,
    },
    pending: {
      outerTop: '#E4B27A',
      outerMid: '#C98A4B',
      outerBot: '#9A6332',
      midTop: '#F3D2A2',
      midBot: '#C98A4B',
      coreCenter: '#FFF5E0',
      coreEdge: 'rgba(217, 155, 86, 0.25)',
      stroke: 'rgba(146, 64, 14, 0.30)',
      shadow: 'rgba(146, 64, 14, 0.24)',
      specularOpacity: 0.65,
    },
    at_risk: {
      outerTop: '#FB7185',
      outerMid: '#EA580C',
      outerBot: '#9A3412',
      midTop: '#FB923C',
      midBot: '#DC2626',
      coreCenter: '#FEF08A',
      coreEdge: 'rgba(249, 115, 22, 0.22)',
      stroke: 'rgba(154, 52, 18, 0.38)',
      shadow: 'rgba(234, 88, 12, 0.36)',
      specularOpacity: 0.75,
    },
    lit: {
      outerTop: '#F97316',
      outerMid: '#EA580C',
      outerBot: '#C2410C',
      midTop: '#FDBA74',
      midBot: '#F97316',
      coreCenter: '#FEF9C3',
      coreEdge: 'rgba(250, 204, 21, 0.28)',
      stroke: 'rgba(194, 65, 12, 0.30)',
      shadow: 'rgba(234, 88, 12, 0.34)',
      specularOpacity: 0.88,
    },
  };

  const p = palettes[state];
  const isHero = size >= 44;
  const floatClass =
    !justIgnited && (state === 'pending' || state === 'lit') ? 'flame-gentle-float' : '';

  return (
    <span
      className={`relative inline-flex items-center justify-center shrink-0 ${
        justIgnited ? 'flame-ignite-pop' : floatClass
      } ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {state === 'at_risk' && (
        <span
          className="flame-pulse-halo absolute inset-[-18%] rounded-full pointer-events-none"
          style={{
            background:
              'radial-gradient(circle, rgba(251,146,60,0.40) 0%, rgba(234,88,12,0.14) 52%, rgba(234,88,12,0) 76%)',
          }}
        />
      )}
      {state === 'lit' && isHero && (
        <span
          className="flame-lit-halo absolute inset-[-16%] rounded-full pointer-events-none"
          style={{
            background:
              'radial-gradient(circle, rgba(250,204,21,0.34) 0%, rgba(249,115,22,0.14) 55%, rgba(249,115,22,0) 78%)',
          }}
        />
      )}

      <svg
        viewBox="0 0 64 64"
        width={size}
        height={size}
        className="relative z-10 block overflow-visible"
        fill="none"
      >
        <defs>
          <linearGradient id={outerId} x1="32" y1="6" x2="32" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={p.outerTop} />
            <stop offset="56%" stopColor={p.outerMid} />
            <stop offset="100%" stopColor={p.outerBot} />
          </linearGradient>

          <linearGradient id={midId} x1="32" y1="18" x2="32" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={p.midTop} />
            <stop offset="100%" stopColor={p.midBot} />
          </linearGradient>

          <radialGradient id={coreId} cx="50%" cy="62%" r="48%">
            <stop offset="0%" stopColor={p.coreCenter} />
            <stop offset="100%" stopColor={p.coreEdge} />
          </radialGradient>

          <linearGradient id={rimId} x1="18" y1="14" x2="38" y2="40" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity={p.specularOpacity} />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>

          <radialGradient id={shadowId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={p.shadow} />
            <stop offset="100%" stopColor="rgba(0,0,0,0)" />
          </radialGradient>
        </defs>

        {/* Ground contact shadow for 3D depth */}
        <ellipse cx="32" cy="57.5" rx={isHero ? 15 : 13} ry={isHero ? 3.5 : 3} fill={`url(#${shadowId})`} />

        {/* Outer sculpted flame body */}
        <path
          d="M33.2 5.5C34.1 13.8 40.9 18.4 44.8 24.4C49.1 31.1 51.2 38.6 47.4 46.2C44.1 52.7 38.5 56.2 32 56.2C24.8 56.2 18.4 52.1 15.6 45.2C12.7 37.9 14.9 29.7 19.6 24.2C20.2 26.8 21.8 28.8 23.4 29.8C22.4 20.6 26.4 11.7 33.2 5.5Z"
          fill={`url(#${outerId})`}
          stroke={p.stroke}
          strokeWidth={isHero ? 1.2 : 1.8}
          strokeLinejoin="round"
        />

        {/* Mid 3D layered tongue */}
        <path
          d="M32.4 20.5C35.8 25.4 42.2 30.8 42.2 40.4C42.2 47.9 37.5 53.2 31.9 53.2C25.8 53.2 21.4 48.2 21.4 41.2C21.4 35.1 24.6 30.7 27.9 27.9C28.2 30.1 29.1 31.6 30.3 32.3C29.8 27.9 30.7 23.7 32.4 20.5Z"
          fill={`url(#${midId})`}
          opacity={state === 'extinguished' ? 0.8 : 0.94}
        />

        {/* Glowing inner core */}
        <ellipse cx="32" cy="43.5" rx="8.8" ry="9.5" fill={`url(#${coreId})`} />

        {/* Subtle bottom-right rim light for spherical glass thickness */}
        <path
          d="M45.6 35.5C46.5 41.2 44.3 47.8 39.2 51.4"
          stroke="#FFFFFF"
          strokeOpacity={state === 'extinguished' ? 0.45 : 0.34}
          strokeWidth={isHero ? 2 : 2.6}
          strokeLinecap="round"
        />

        {/* Top-left curved glass specular highlight */}
        <path
          d="M27.6 15.6C24.9 19.6 23.8 24.4 24.1 28.4C22.2 26.8 21.1 25.5 20.2 23.8C18 28.6 17.6 33.9 19.4 38.4C19.8 31.2 22.8 23.5 27.6 15.6Z"
          fill={`url(#${rimId})`}
        />
      </svg>
    </span>
  );
}
