// Enhanced Real 3D Ticket Brand Asset System (v41.6)
// - Serves the user's exact sculpted 3D Golden & Silver ticket renders (studio contrast & edge polished)
// - Layered 5x (Pair), 15x (3-Fan), and 35x (5-Stack) WebP packs with real inter-ticket AO shadows
// - Total kit size: 100.5 KB across all 8 Retina RGBA WebPs (zero runtime SVG blur, zero emojis)
import React from 'react';

export type TicketVariant = 'silver' | 'gold';
export type TicketPackCount = 1 | 5 | 15 | 35;

export const TICKET_ASSET_VERSION = '416';

export interface TicketIconProps {
  variant: TicketVariant;
  size?: number;
  className?: string;
  showLabel?: boolean;
  label?: string;
}

export interface TicketPackIconProps {
  variant?: TicketVariant;
  count: number;
  size?: number;
  className?: string;
}

export function resolveTicketPackTier(count: number): TicketPackCount {
  const n = Math.max(1, Math.floor(Number(count) || 1));
  if (n >= 30) return 35;
  if (n >= 10) return 15;
  if (n >= 2) return 5;
  return 1;
}

export function getTicketAssetUrl(variant: TicketVariant, count: number = 1): string {
  const tier = resolveTicketPackTier(count);
  return `./icons/tickets/ticket_${variant}_${tier}.webp?v=${TICKET_ASSET_VERSION}`;
}

export function TicketIcon({
  variant,
  size = 24,
  className = '',
  label,
}: TicketIconProps) {
  return (
    <img
      src={getTicketAssetUrl(variant, 1)}
      alt={label || ''}
      aria-hidden={label ? undefined : true}
      width={size}
      height={size}
      decoding="async"
      draggable={false}
      className={`shrink-0 object-contain select-none pointer-events-none ${className}`}
      style={{ width: size, height: size }}
      data-ticket-variant={variant}
    />
  );
}

export function TicketPackIcon({
  variant = 'gold',
  count,
  size = 40,
  className = '',
}: TicketPackIconProps) {
  const tier = resolveTicketPackTier(count);
  return (
    <img
      src={getTicketAssetUrl(variant, tier)}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      decoding="async"
      draggable={false}
      className={`shrink-0 object-contain select-none pointer-events-none ${className}`}
      style={{ width: size, height: size }}
      data-ticket-variant={variant}
      data-ticket-pack={String(tier)}
    />
  );
}
