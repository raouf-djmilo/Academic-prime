// Official 3D Academic PRO · 30 Days Shield Crown Emblem (v41.9)
// Uses the user's sculpted royal navy & 24K gold PRO 30 DAYS shield render as a Retina RGBA WebP.
import React from 'react';

export const ACADEMIC_PRO_ASSET_URL = './icons/academic_pro_30d.webp?v=419';

export interface AcademicProIconProps {
  size?: number;
  className?: string;
}

export function AcademicProIcon({ size = 24, className = '' }: AcademicProIconProps) {
  return (
    <img
      src={ACADEMIC_PRO_ASSET_URL}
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
