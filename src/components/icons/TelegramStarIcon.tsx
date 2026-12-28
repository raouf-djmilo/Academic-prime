// Official 3D Telegram Star (XTR) Brand Asset Icon (v41.7)
// Uses the user's sculpted 3D golden Telegram Star render enhanced into a Retina RGBA WebP.
import React from 'react';

export const TELEGRAM_STAR_ASSET_URL = './icons/telegram_star_3d.webp?v=417';

export interface TelegramStarIconProps {
  size?: number;
  className?: string;
}

export function TelegramStarIcon({ size = 18, className = '' }: TelegramStarIconProps) {
  return (
    <img
      src={TELEGRAM_STAR_ASSET_URL}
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
