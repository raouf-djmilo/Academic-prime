// Progressive High-Quality Daily Streak Flame System (8 States — Skin-Grade Layered SVG)
// - 3-layer sculpted vector composition: Outer Triple-Stop Gradient + Mid Glow Shell + Bright Inner Core
// - Soft colored rim strokes matched to each flame family for crisp light-mode Luminous Slate legibility
// - Zero <feGaussianBlur> filters, zero emojis, React.useId() collision-safe gradient IDs
import React, { useId } from 'react';

export type StreakTierId =
  | 'dormant'
  | 'spark'
  | 'kindle'
  | 'blaze'
  | 'inferno'
  | 'arcane'
  | 'emerald'
  | 'frozen';

export interface StreakTierMeta {
  id: StreakTierId;
  label: string;
  minDays: number;
  rangeLabel: string;
  textColorClass: string;
  hexColor: string;
  badgeBgClass: string;
  badgeBorderClass: string;
}

export const STREAK_TIERS: Record<StreakTierId, StreakTierMeta> = {
  dormant: {
    id: 'dormant',
    label: 'Dormant',
    minDays: 0,
    rangeLabel: '0d',
    textColorClass: 'text-slate-500',
    hexColor: '#64748B',
    badgeBgClass: 'bg-slate-100',
    badgeBorderClass: 'border-slate-200',
  },
  spark: {
    id: 'spark',
    label: 'Spark',
    minDays: 1,
    rangeLabel: '1–2d',
    textColorClass: 'text-[#EA580C]',
    hexColor: '#EA580C',
    badgeBgClass: 'bg-orange-50',
    badgeBorderClass: 'border-orange-200',
  },
  kindle: {
    id: 'kindle',
    label: 'Kindle',
    minDays: 3,
    rangeLabel: '3–6d',
    textColorClass: 'text-[#DC2626]',
    hexColor: '#DC2626',
    badgeBgClass: 'bg-rose-50',
    badgeBorderClass: 'border-rose-200',
  },
  blaze: {
    id: 'blaze',
    label: 'Blaze',
    minDays: 7,
    rangeLabel: '7–13d',
    textColorClass: 'text-[#7C3AED]',
    hexColor: '#7C3AED',
    badgeBgClass: 'bg-purple-50',
    badgeBorderClass: 'border-purple-200',
  },
  inferno: {
    id: 'inferno',
    label: 'Inferno',
    minDays: 14,
    rangeLabel: '14–29d',
    textColorClass: 'text-[#0284C7]',
    hexColor: '#0284C7',
    badgeBgClass: 'bg-sky-50',
    badgeBorderClass: 'border-sky-200',
  },
  arcane: {
    id: 'arcane',
    label: 'Arcane',
    minDays: 30,
    rangeLabel: '30–59d',
    textColorClass: 'text-[#6D28D9]',
    hexColor: '#6D28D9',
    badgeBgClass: 'bg-violet-50',
    badgeBorderClass: 'border-violet-200',
  },
  emerald: {
    id: 'emerald',
    label: 'Emerald Master',
    minDays: 60,
    rangeLabel: '60+d',
    textColorClass: 'text-[#0F8B7D]',
    hexColor: '#0F8B7D',
    badgeBgClass: 'bg-teal-50',
    badgeBorderClass: 'border-teal-200',
  },
  frozen: {
    id: 'frozen',
    label: 'Frozen',
    minDays: 0,
    rangeLabel: 'Protected',
    textColorClass: 'text-[#0284C7]',
    hexColor: '#0284C7',
    badgeBgClass: 'bg-sky-50',
    badgeBorderClass: 'border-sky-200',
  },
};

export function getStreakTier(streak: number, frozen = false): StreakTierMeta {
  if (frozen) return STREAK_TIERS.frozen;
  const days = Math.max(0, Math.floor(Number(streak) || 0));
  if (days >= 60) return STREAK_TIERS.emerald;
  if (days >= 30) return STREAK_TIERS.arcane;
  if (days >= 14) return STREAK_TIERS.inferno;
  if (days >= 7) return STREAK_TIERS.blaze;
  if (days >= 3) return STREAK_TIERS.kindle;
  if (days >= 1) return STREAK_TIERS.spark;
  return STREAK_TIERS.dormant;
}

interface FlamePalette {
  outerStops: readonly [string, string, string]; // top -> mid -> base
  midStops: readonly [string, string]; // top -> base
  coreStops: readonly [string, string]; // center bright -> outer warm
  heartFill: string;
  haloColor: string;
  haloOpacity: number;
  stroke: string;
  strokeWidth: number;
  glossOpacity: number;
}

const FLAME_PALETTES: Record<StreakTierId, FlamePalette> = {
  dormant: {
    outerStops: ['#CBD5E1', '#94A3B8', '#64748B'],
    midStops: ['#E2E8F0', '#CBD5E1'],
    coreStops: ['#FFFFFF', '#E2E8F0'],
    heartFill: '#FFFFFF',
    haloColor: '#E2E8F0',
    haloOpacity: 0.3,
    stroke: '#64748B',
    strokeWidth: 1.05,
    glossOpacity: 0.6,
  },
  spark: {
    outerStops: ['#FF2FB9', '#FF5E3A', '#FFE066'],
    midStops: ['#FF6B3D', '#FFF07C'],
    coreStops: ['#FFFDF0', '#FFE26A'],
    heartFill: '#FFFFFF',
    haloColor: '#FFE066',
    haloOpacity: 0.45,
    stroke: '#A3165B',
    strokeWidth: 1.08,
    glossOpacity: 0.6,
  },
  kindle: {
    outerStops: ['#FF1FB0', '#FF5533', '#FFD95A'],
    midStops: ['#FF6D2E', '#FFE66D'],
    coreStops: ['#FFFDE8', '#FFD95A'],
    heartFill: '#FFFFFF',
    haloColor: '#FFD95A',
    haloOpacity: 0.48,
    stroke: '#9B1450',
    strokeWidth: 1.08,
    glossOpacity: 0.64,
  },
  blaze: {
    outerStops: ['#FF1FA9', '#FF4B2B', '#FFD84D'],
    midStops: ['#FF7A29', '#FFE866'],
    coreStops: ['#FFFFFF', '#FFE066'],
    heartFill: '#FFFFFF',
    haloColor: '#FFE066',
    haloOpacity: 0.52,
    stroke: '#9A1248',
    strokeWidth: 1.1,
    glossOpacity: 0.66,
  },
  inferno: {
    outerStops: ['#F018A4', '#FF4222', '#FFE666'],
    midStops: ['#FF7A18', '#FFF47A'],
    coreStops: ['#FFFFFF', '#FFEC82'],
    heartFill: '#FFFFFF',
    haloColor: '#FFF47A',
    haloOpacity: 0.62,
    stroke: '#880E42',
    strokeWidth: 1.12,
    glossOpacity: 0.76,
  },
  arcane: {
    outerStops: ['#F0ABFC', '#7C3AED', '#38BDF8'],
    midStops: ['#A855F7', '#7DD3FC'],
    coreStops: ['#FFFFFF', '#CFFAFE'],
    heartFill: '#FFFFFF',
    haloColor: '#7DD3FC',
    haloOpacity: 0.62,
    stroke: '#4338CA',
    strokeWidth: 1.12,
    glossOpacity: 0.76,
  },
  emerald: {
    outerStops: ['#5EEAD4', '#14B8A6', '#0F766E'],
    midStops: ['#2DD4BF', '#99F6E4'],
    coreStops: ['#FFFFFF', '#CCFBF1'],
    heartFill: '#FFFFFF',
    haloColor: '#5EEAD4',
    haloOpacity: 0.6,
    stroke: '#0F766E',
    strokeWidth: 1.12,
    glossOpacity: 0.76,
  },
  frozen: {
    outerStops: ['#E0F2FE', '#38BDF8', '#0284C7'],
    midStops: ['#BAE6FD', '#7DD3FC'],
    coreStops: ['#FFFFFF', '#E0F2FE'],
    heartFill: '#FFFFFF',
    haloColor: '#BAE6FD',
    haloOpacity: 0.6,
    stroke: '#0369A1',
    strokeWidth: 1.1,
    glossOpacity: 0.84,
  },
};

type SilhouetteKind = 'droplet' | 'notched' | 'blaze' | 'inferno';

interface FlameGeometry {
  outer: string;
  mid: string;
  core: string;
  heart: string;
  haloCx: number;
  haloCy: number;
  haloR: number;
  gloss: string;
}

// Sculpted 32x32 silhouettes matching the progressive evolution of the 6 reference flames
const FLAME_GEOMETRY: Record<SilhouetteKind, FlameGeometry> = {
  // Dormant (0) & Spark (1–2): sleek diagonal teardrop sweeping upper-right
  droplet: {
    outer:
      'M20.3 3.4C18.3 6.8 14.0 9.0 10.7 12.6C8.1 15.4 6.9 18.6 7.5 22.0C8.3 26.2 12.0 28.8 16.4 28.8C21.2 28.8 25.0 25.2 25.0 20.1C25.0 15.2 22.2 11.4 20.9 7.8C20.5 6.4 20.4 4.9 20.3 3.4Z',
    mid:
      'M18.6 9.8C16.7 12.2 13.7 13.9 11.8 16.4C10.1 18.6 9.7 20.8 10.2 23.0C10.9 25.8 13.4 27.3 16.4 27.3C19.6 27.3 22.2 24.9 22.2 21.4C22.2 18.1 20.2 15.4 19.2 12.6C18.9 11.7 18.7 10.7 18.6 9.8Z',
    core:
      'M16.9 14.6C15.5 16.3 13.2 17.8 12.4 19.9C11.7 21.9 12.2 24.1 14.1 25.2C15.9 26.2 18.5 25.7 19.7 23.9C20.8 22.2 20.4 19.9 19.2 18.0C18.4 16.8 17.5 15.7 16.9 14.6Z',
    heart:
      'M16.3 18.6C15.3 19.7 14.4 20.9 14.4 22.2C14.4 23.5 15.4 24.4 16.6 24.4C17.8 24.4 18.7 23.4 18.6 22.1C18.5 20.8 17.3 19.7 16.3 18.6Z',
    haloCx: 16.4,
    haloCy: 21.8,
    haloR: 7.4,
    gloss: 'M9.8 20.8C9.9 23.7 11.6 26.2 14.4 27.1',
  },

  // Kindle (3–6): curved tip + scooped right notch + glowing crescent core
  notched: {
    outer:
      'M20.6 3.2C18.2 6.8 13.6 9.1 10.2 12.9C7.6 15.9 6.6 19.2 7.5 22.7C8.6 26.5 12.2 28.8 16.5 28.8C21.5 28.8 25.4 25.0 25.4 19.9C25.4 16.5 24.6 13.9 23.7 12.3C22.2 14.0 20.2 14.6 18.8 13.6C19.8 10.7 20.5 7.2 20.6 3.2Z',
    mid:
      'M18.4 9.7C16.1 12.2 12.9 13.9 11.0 16.5C9.4 18.8 9.2 21.4 10.1 23.6C11.1 26.1 13.7 27.4 16.6 27.4C19.9 27.4 22.6 24.8 22.6 21.2C22.6 19.0 22.1 17.2 21.5 15.9C20.2 17.1 18.4 17.4 17.2 16.5C17.8 14.4 18.3 12.1 18.4 9.7Z',
    core:
      'M16.1 14.9C14.1 16.7 12.1 18.6 12.2 21.2C12.3 23.9 14.5 25.8 17.1 25.6C19.6 25.4 21.2 23.3 20.9 20.7C20.7 19.4 20.2 18.4 19.7 17.7C18.7 19.0 17.3 19.5 16.2 18.9C16.1 17.5 16.1 16.2 16.1 14.9Z',
    heart:
      'M14.7 19.2C13.9 20.4 13.7 22.0 14.5 23.2C15.3 24.3 16.9 24.6 18.2 23.9C19.1 23.4 19.6 22.4 19.5 21.3C18.2 22.2 16.4 21.9 15.6 20.6C15.3 20.1 15.0 19.6 14.7 19.2Z',
    haloCx: 16.5,
    haloCy: 21.6,
    haloR: 7.6,
    gloss: 'M9.8 20.9C9.9 23.9 11.7 26.2 14.5 27.1',
  },

  // Blaze (7–13): 3 dynamic right-swept tongues + plump 3-prong inner crown flame
  blaze: {
    outer:
      'M20.2 2.7C18.0 5.5 15.6 7.8 14.3 10.6C13.6 12.1 12.9 13.4 12.0 14.4C11.4 13.1 11.0 11.6 10.8 10.2C8.0 12.8 6.4 16.5 6.9 20.6C7.5 25.4 11.3 28.8 16.2 28.8C21.6 28.8 25.6 24.8 25.6 19.3C25.6 16.1 24.5 13.4 23.0 11.4C22.4 13.0 21.0 14.0 19.5 13.5C21.8 10.5 22.1 6.3 20.2 2.7Z',
    mid:
      'M18.9 8.7C17.2 10.8 15.3 12.6 13.9 14.7C13.1 15.9 12.3 16.8 11.5 17.5C11.1 16.4 10.8 15.3 10.5 14.2C9.1 16.2 8.6 18.7 9.1 21.3C9.8 24.9 12.6 27.3 16.2 27.3C20.0 27.3 22.9 24.3 22.9 20.4C22.9 18.1 22.1 16.0 21.2 14.6C20.6 15.8 19.4 16.5 18.2 16.1C19.8 13.9 20.0 11.1 18.9 8.7Z',
    core:
      'M11.6 18.9L13.7 21.0L16.1 17.4L18.5 21.0L20.5 18.9C21.1 20.8 20.8 23.1 19.2 24.7C17.5 26.3 14.7 26.3 13.0 24.7C11.3 23.1 11.0 20.8 11.6 18.9Z',
    heart:
      'M13.6 21.7L14.9 22.9L16.1 20.6L17.4 22.9L18.6 21.7C18.9 22.8 18.5 23.9 17.6 24.6C16.7 25.3 15.4 25.3 14.5 24.6C13.7 23.9 13.3 22.8 13.6 21.7Z',
    haloCx: 16.2,
    haloCy: 21.9,
    haloR: 7.9,
    gloss: 'M9.2 21.2C9.6 24.1 11.5 26.2 14.3 27.1',
  },

  // Inferno (14–29), Arcane (30–59), Emerald Master (60+): fuller roaring S-wave right-swept crest
  inferno: {
    outer:
      'M20.4 2.3C17.8 5.2 15.2 7.5 13.8 10.4C13.0 12.1 12.3 13.4 11.5 14.5C10.9 12.7 10.6 10.5 10.2 8.7C7.1 11.8 5.7 16.1 6.4 20.6C7.2 25.6 11.2 29.0 16.2 29.0C21.8 29.0 26.0 24.8 26.0 19.0C26.0 15.2 24.7 12.0 23.0 9.6C22.4 11.6 21.0 13.0 19.3 12.8C22.1 9.8 22.5 5.6 20.4 2.3Z',
    mid:
      'M19.0 7.7C17.0 10.1 14.9 12.2 13.5 14.5C12.6 15.8 11.8 16.7 11.1 17.5C10.7 16.2 10.3 14.6 10.0 13.2C8.4 15.4 7.9 18.2 8.5 21.2C9.2 25.0 12.3 27.5 16.2 27.5C20.3 27.5 23.4 24.4 23.4 20.3C23.4 17.6 22.5 15.2 21.4 13.5C20.7 14.9 19.4 15.8 18.1 15.6C20.0 13.4 20.3 10.3 19.0 7.7Z',
    core:
      'M11.1 18.2L13.4 20.8L16.1 16.6L18.8 20.8L21.0 18.3C21.8 20.5 21.4 23.3 19.6 25.0C17.7 26.8 14.6 26.8 12.7 25.0C10.8 23.2 10.3 20.5 11.1 18.2Z',
    heart:
      'M13.2 21.3L14.6 22.7L16.1 19.9L17.6 22.7L19.0 21.3C19.4 22.6 19.0 24.0 17.9 24.9C16.9 25.8 15.2 25.8 14.2 24.9C13.1 24.0 12.8 22.6 13.2 21.3Z',
    haloCx: 16.2,
    haloCy: 21.8,
    haloR: 8.6,
    gloss: 'M8.8 21.2C9.2 24.2 11.2 26.5 14.2 27.4M23.5 21.8C23.0 24.1 21.4 25.9 19.1 26.8',
  },
};

function silhouetteForTier(tierId: StreakTierId, streakDays: number): SilhouetteKind {
  if (tierId === 'frozen') {
    if (streakDays >= 14) return 'inferno';
    if (streakDays >= 7) return 'blaze';
    if (streakDays >= 3) return 'notched';
    return 'droplet';
  }
  if (tierId === 'inferno' || tierId === 'arcane' || tierId === 'emerald') return 'inferno';
  if (tierId === 'blaze') return 'blaze';
  if (tierId === 'kindle') return 'notched';
  return 'droplet';
}

export interface StreakFlameIconProps {
  streak: number;
  frozen?: boolean;
  size?: number;
  className?: string;
  label?: string;
}

/**
 * Pure SVG builder helper (also used by automated rendering / golden verification tests).
 */
export function buildStreakFlameSvgString(
  streak: number,
  frozen = false,
  idPrefix = 'sf-static',
  size = 32
): string {
  const tier = getStreakTier(streak, frozen);
  const pal = FLAME_PALETTES[tier.id];
  const kind = silhouetteForTier(tier.id, Math.max(0, Math.floor(Number(streak) || 0)));
  const geo = FLAME_GEOMETRY[kind];
  const outerId = `${idPrefix}-out`;
  const midId = `${idPrefix}-mid`;
  const coreId = `${idPrefix}-core`;
  const haloId = `${idPrefix}-halo`;
  const clipId = `${idPrefix}-clip`;

  const extraMarkup =
    tier.id === 'frozen'
      ? `<path d="M16.1 11.0L14.4 13.6L16.1 15.4L17.8 13.6L16.1 11.0ZM11.8 16.2L10.6 18.8M20.6 16.0L21.8 18.6" stroke="#FFFFFF" stroke-opacity="0.78" stroke-width="1.05" stroke-linejoin="round" stroke-linecap="round" fill="#FFFFFF" fill-opacity="0.22"/>`
      : '';
  const infernoSparks =
    tier.id === 'inferno'
      ? `<circle cx="9.2" cy="5.4" r="1.2" fill="#FF6B2B" stroke="#880E42" stroke-width="0.55"/><circle cx="24.2" cy="6.0" r="0.95" fill="#FDE047" stroke="#A3165B" stroke-width="0.45"/>`
      : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32" fill="none">
  <defs>
    <linearGradient id="${outerId}" x1="16" y1="2.5" x2="16" y2="29" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${pal.outerStops[0]}"/>
      <stop offset="52%" stop-color="${pal.outerStops[1]}"/>
      <stop offset="100%" stop-color="${pal.outerStops[2]}"/>
    </linearGradient>
    <linearGradient id="${midId}" x1="16" y1="8" x2="16" y2="27.5" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${pal.midStops[0]}"/>
      <stop offset="100%" stop-color="${pal.midStops[1]}"/>
    </linearGradient>
    <linearGradient id="${coreId}" x1="16" y1="15" x2="16" y2="26.5" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${pal.coreStops[0]}"/>
      <stop offset="100%" stop-color="${pal.coreStops[1]}"/>
    </linearGradient>
    <radialGradient id="${haloId}" cx="${geo.haloCx}" cy="${geo.haloCy}" r="${geo.haloR}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${pal.haloColor}" stop-opacity="${pal.haloOpacity}"/>
      <stop offset="100%" stop-color="${pal.haloColor}" stop-opacity="0"/>
    </radialGradient>
    <clipPath id="${clipId}">
      <path d="${geo.outer}"/>
    </clipPath>
  </defs>
  <path d="${geo.outer}" fill="url(#${outerId})"/>
  <g clip-path="url(#${clipId})">
    <circle cx="${geo.haloCx}" cy="${geo.haloCy}" r="${geo.haloR}" fill="url(#${haloId})"/>
    <path d="${geo.mid}" fill="url(#${midId})" fill-opacity="0.95"/>
    <path d="${geo.core}" fill="url(#${coreId})"/>
    <path d="${geo.heart}" fill="${pal.heartFill}" fill-opacity="0.92"/>
    <path d="${geo.gloss}" stroke="#FFFFFF" stroke-opacity="${pal.glossOpacity}" stroke-width="1.25" stroke-linecap="round" fill="none"/>
    ${extraMarkup}
  </g>
  <path d="${geo.outer}" stroke="${pal.stroke}" stroke-width="${pal.strokeWidth}" stroke-linejoin="round" stroke-linecap="round" fill="none"/>
  ${infernoSparks}
</svg>`;
}

// Static high-resolution Streak medallion icons (States 1..8)
export const STREAK_ICON_ASSETS: Partial<Record<StreakTierId, string>> = {
  dormant: './icons/streaks/dormant/icon.webp?v=431',
  spark: './icons/streaks/spark/icon.webp?v=422',
  kindle: './icons/streaks/kindle/icon.webp?v=423',
  blaze: './icons/streaks/blaze/icon.webp?v=424',
  inferno: './icons/streaks/inferno/icon.webp?v=425',
  arcane: './icons/streaks/arcane/icon.webp?v=427',
  emerald: './icons/streaks/emerald/icon.webp?v=427',
  frozen: './icons/streaks/frozen/icon.webp?v=428',
};

// Static high-resolution front-facing Streak medallions for StreakSheet (States 1..8)
export const STREAK_FRONT_ASSETS: Record<StreakTierId, string> = {
  dormant: './icons/streaks/dormant/front.webp?v=431',
  spark: './icons/streaks/spark/front.webp?v=428',
  kindle: './icons/streaks/kindle/front.webp?v=428',
  blaze: './icons/streaks/blaze/front.webp?v=428',
  inferno: './icons/streaks/inferno/front.webp?v=428',
  arcane: './icons/streaks/arcane/front.webp?v=427',
  emerald: './icons/streaks/emerald/front.webp?v=427',
  frozen: './icons/streaks/frozen/front.webp?v=428',
};

export function StreakFlameIcon({
  streak,
  frozen = false,
  size = 22,
  className = '',
  label,
}: StreakFlameIconProps) {
  const rawId = useId();
  const idPrefix = `sf-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const tier = getStreakTier(streak, frozen);
  const upgradedIconUrl = STREAK_ICON_ASSETS[tier.id];
  if (upgradedIconUrl) {
    return (
      <img
        src={upgradedIconUrl}
        alt={label || ''}
        aria-hidden={label ? undefined : true}
        width={size}
        height={size}
        decoding="async"
        draggable={false}
        className={`shrink-0 object-contain select-none pointer-events-none ${className}`}
        style={{ width: size, height: size }}
        data-streak-tier={tier.id}
      />
    );
  }
  const pal = FLAME_PALETTES[tier.id];
  const kind = silhouetteForTier(tier.id, Math.max(0, Math.floor(Number(streak) || 0)));
  const geo = FLAME_GEOMETRY[kind];

  const outerId = `${idPrefix}-out`;
  const midId = `${idPrefix}-mid`;
  const coreId = `${idPrefix}-core`;
  const haloId = `${idPrefix}-halo`;
  const clipId = `${idPrefix}-clip`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={`shrink-0 ${className}`}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-streak-tier={tier.id}
    >
      <defs>
        <linearGradient id={outerId} x1="16" y1="2.5" x2="16" y2="29" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={pal.outerStops[0]} />
          <stop offset="52%" stopColor={pal.outerStops[1]} />
          <stop offset="100%" stopColor={pal.outerStops[2]} />
        </linearGradient>
        <linearGradient id={midId} x1="16" y1="8" x2="16" y2="27.5" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={pal.midStops[0]} />
          <stop offset="100%" stopColor={pal.midStops[1]} />
        </linearGradient>
        <linearGradient id={coreId} x1="16" y1="15" x2="16" y2="26.5" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={pal.coreStops[0]} />
          <stop offset="100%" stopColor={pal.coreStops[1]} />
        </linearGradient>
        <radialGradient
          id={haloId}
          cx={geo.haloCx}
          cy={geo.haloCy}
          r={geo.haloR}
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor={pal.haloColor} stopOpacity={pal.haloOpacity} />
          <stop offset="100%" stopColor={pal.haloColor} stopOpacity={0} />
        </radialGradient>
        <clipPath id={clipId}>
          <path d={geo.outer} />
        </clipPath>
      </defs>

      {/* Layer 1: Triple-stop outer flame silhouette */}
      <path d={geo.outer} fill={`url(#${outerId})`} />

      {/* Layer 2 & 3: Clipped ambient halo, mid shell, bright inner core & glossy rim highlight */}
      <g clipPath={`url(#${clipId})`}>
        <circle cx={geo.haloCx} cy={geo.haloCy} r={geo.haloR} fill={`url(#${haloId})`} />
        <path d={geo.mid} fill={`url(#${midId})`} fillOpacity={0.95} />
        <path d={geo.core} fill={`url(#${coreId})`} />
        <path d={geo.heart} fill={pal.heartFill} fillOpacity={0.92} />
        <path
          d={geo.gloss}
          stroke="#FFFFFF"
          strokeOpacity={pal.glossOpacity}
          strokeWidth="1.25"
          strokeLinecap="round"
          fill="none"
        />
        {tier.id === 'frozen' && (
          <path
            d="M16.1 11.0L14.4 13.6L16.1 15.4L17.8 13.6L16.1 11.0ZM11.8 16.2L10.6 18.8M20.6 16.0L21.8 18.6"
            stroke="#FFFFFF"
            strokeOpacity={0.78}
            strokeWidth="1.05"
            strokeLinejoin="round"
            strokeLinecap="round"
            fill="#FFFFFF"
            fillOpacity={0.22}
          />
        )}
      </g>

      {/* Family-matched crisp outer contour (replaces harsh black border on light UI) */}
      <path
        d={geo.outer}
        stroke={pal.stroke}
        strokeWidth={pal.strokeWidth}
        strokeLinejoin="round"
        strokeLinecap="round"
        fill="none"
      />
      {tier.id === 'inferno' && (
        <>
          <circle cx="9.2" cy="5.4" r="1.2" fill="#FF6B2B" stroke="#880E42" strokeWidth="0.55" />
          <circle cx="24.2" cy="6.0" r="0.95" fill="#FDE047" stroke="#A3165B" strokeWidth="0.45" />
        </>
      )}
    </svg>
  );
}
