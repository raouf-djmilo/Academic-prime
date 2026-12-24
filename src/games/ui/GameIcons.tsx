// Apple iOS Squircle Dual-Tone Glass Icon System (Revision 20B)
// - Strict 24x24 optical grid, uniform 2px rounded stroke weight, subtle 1px inner specular rim.
// - ZERO cheap fake-3D SVG cubes/coins, ZERO Unicode emojis.
// - Supports optional `iconImageUrl` (@3x Blender WebP transparent badge) on GameManifest.
import React from 'react';
import type { GameManifest } from '../core/types';

interface IconProps {
  className?: string;
}

export function ArenaTrophyEmblem({ className = 'w-6 h-6' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M7 4.5H17V10.5C17 13.26 14.76 15.5 12 15.5C9.24 15.5 7 13.26 7 10.5V4.5Z"
        fill="#FEF3C7"
        stroke="#D97706"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M7 6.5H5C4.45 6.5 4 6.95 4 7.5V8.5C4 10.43 5.57 12 7.5 12"
        stroke="#D97706"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M17 6.5H19C19.55 6.5 20 6.95 20 7.5V8.5C20 10.43 18.43 12 16.5 12"
        stroke="#D97706"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path d="M12 15.5V19.5M8.5 19.5H15.5" stroke="#B45309" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function TokenCoinEmblem({ className = 'w-5 h-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="9.2" fill="#FEF3C7" stroke="#D97706" strokeWidth="2" />
      <circle cx="12" cy="12" r="6" fill="#FDE68A" fillOpacity="0.55" />
      <path
        d="M12 7.8L13.3 10.5L16.2 10.9L14.1 13L14.6 15.9L12 14.5L9.4 15.9L9.9 13L7.8 10.9L10.7 10.5L12 7.8Z"
        fill="#D97706"
      />
    </svg>
  );
}

export function XpBoltEmblem({ className = 'w-5 h-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M13.2 2.8L5.6 13.2H11.6L10.8 21.2L18.4 10.8H12.4L13.2 2.8Z"
        fill="#E0F2FE"
        stroke="#0284C7"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function InvitePlaneEmblem({ className = 'w-10 h-10' }: IconProps) {
  return (
    <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="bqInviteGlass" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
      </defs>
      <rect x="1.5" y="1.5" width="37" height="37" rx="11.5" fill="url(#bqInviteGlass)" />
      <rect x="2.25" y="2.25" width="35.5" height="35.5" rx="10.75" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="1" />
      <path
        d="M28.2 13.2L11.6 19.6L17.4 21.8L19.6 27.6L22.5 23.4L26.1 26.2L28.2 13.2Z"
        fill="#FFFFFF"
        fillOpacity="0.22"
        stroke="#FFFFFF"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M17.4 21.8L28 13.4" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function NotifyBellEmblem({ className = 'w-9 h-9' }: IconProps) {
  return (
    <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="bqBellGlass" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F0F9FF" />
          <stop offset="100%" stopColor="#E0F2FE" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="36" height="36" rx="11" fill="url(#bqBellGlass)" stroke="#BAE6FD" strokeWidth="1.2" />
      <rect x="3" y="3" width="34" height="34" rx="10" stroke="#FFFFFF" strokeOpacity="0.85" strokeWidth="1" />
      <path
        d="M20 12.6C17.18 12.6 14.9 14.88 14.9 17.7V21.5L13.3 23.9C12.97 24.4 13.33 25.05 13.92 25.05H26.08C26.67 25.05 27.03 24.4 26.7 23.9L25.1 21.5V17.7C25.1 14.88 22.82 12.6 20 12.6Z"
        fill="#BAE6FD"
        stroke="#0284C7"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <path d="M18.2 27.2C18.65 28.2 19.28 28.65 20 28.65C20.72 28.65 21.35 28.2 21.8 27.2" stroke="#0284C7" strokeWidth="1.9" strokeLinecap="round" />
      <circle cx="26.4" cy="14" r="3" fill="#F59E0B" stroke="#FFFFFF" strokeWidth="1.5" />
    </svg>
  );
}

export function FriendsShieldEmblem({ className = 'w-14 h-14' }: IconProps) {
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="bqFriendsGlass" x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F0F9FF" />
          <stop offset="100%" stopColor="#E0E7FF" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="44" height="44" rx="14" fill="url(#bqFriendsGlass)" stroke="#BFDBFE" strokeWidth="1" />
      <rect x="3" y="3" width="42" height="42" rx="13" stroke="#FFFFFF" strokeOpacity="0.85" strokeWidth="1" />
      <circle cx="19.5" cy="19.5" r="4.5" fill="#BAE6FD" stroke="#0284C7" strokeWidth="2" />
      <path
        d="M12.5 32.5C12.5 28.6 15.6 25.8 19.5 25.8C23.4 25.8 26.5 28.6 26.5 32.5"
        stroke="#0284C7"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="29.5" cy="20.5" r="3.5" stroke="#6366F1" strokeWidth="2" />
      <path
        d="M27.8 26.2C31.3 26.4 34 28.8 34 32.2"
        stroke="#6366F1"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function RoomKeyEmblem({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="8.5" cy="12" r="4.2" fill="#E0F2FE" stroke="#0284C7" strokeWidth="2" />
      <path d="M12.8 12H20.5M17.5 12V15M20.5 12V14.2" stroke="#0284C7" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function StreakFlameEmblem({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12.4 3C12.4 3 18 7.6 18 13C18 16.9 15.3 20 12 20C8.7 20 6 17.1 6 13.7C6 10.9 7.8 8.6 9.2 7.3C9.1 9.1 10 10.2 11.1 10.4C10.8 7.8 11.5 4.9 12.4 3Z"
        fill="#FFEDD5"
        stroke="#EA580C"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Apple iOS Squircle Dual-Tone Glass Game Emblem.
 * If `game.iconImageUrl` is provided (future transparent 3D Blender WebP 192x192),
 * renders the real 3D asset cleanly with zero SVG overhead.
 */
export function GameCategoryEmblem({
  game,
  className = 'w-11 h-11',
}: {
  game: Pick<GameManifest, 'id' | 'title' | 'engine' | 'skills' | 'accentColor' | 'accentLip' | 'iconImageUrl'>;
  className?: string;
}) {
  if (game.iconImageUrl) {
    return (
      <div
        className={`${className} rounded-[14px] overflow-hidden bg-white border border-black/5 shadow-sm flex items-center justify-center shrink-0`}
      >
        <img
          src={game.iconImageUrl}
          alt={game.title}
          className="w-full h-full object-contain"
          loading="lazy"
        />
      </div>
    );
  }

  const gradId = `bqSq_${game.id.replace(/[^a-z0-9]/gi, '_')}`;
  const is3d = game.engine === 'three-3d';
  const isVoice = game.skills.includes('L') && game.skills.includes('S');
  const isSpeaking = game.skills.includes('S') && game.skills.length === 1;

  // Cohesive iOS Dual-Tone tinted glass palettes (clean, sharp, high contrast)
  const palette = is3d
    ? { bgTop: '#F5F3FF', bgBot: '#DDD6FE', border: '#C4B5FD', ink: '#6D28D9', fill: '#EDE9FE' }
    : isSpeaking
    ? { bgTop: '#FFF1F2', bgBot: '#FECDD3', border: '#FDA4AF', ink: '#BE123C', fill: '#FFE4E6' }
    : isVoice
    ? { bgTop: '#EFF6FF', bgBot: '#BFDBFE', border: '#93C5FD', ink: '#1D4ED8', fill: '#DBEAFE' }
    : game.id === 'arch-ping'
    ? { bgTop: '#F0F9FF', bgBot: '#BAE6FD', border: '#7DD3FC', ink: '#0369A1', fill: '#E0F2FE' }
    : { bgTop: '#ECFDF5', bgBot: '#A7F3D0', border: '#6EE7B7', ink: '#047857', fill: '#D1FAE5' };

  return (
    <svg viewBox="0 0 44 44" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="4" y1="2" x2="40" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.bgTop} />
          <stop offset="100%" stopColor={palette.bgBot} />
        </linearGradient>
      </defs>

      {/* iOS Squircle surface with crisp 1px inner glass specular rim */}
      <rect x="1.5" y="1.5" width="41" height="41" rx="12.5" fill={`url(#${gradId})`} stroke={palette.border} strokeWidth="1" />
      <rect x="2.5" y="2.5" width="39" height="39" rx="11.5" stroke="#FFFFFF" strokeOpacity="0.88" strokeWidth="1" />

      {/* Centered crisp 24x24 optical grid symbol (uniform 2px round stroke) */}
      <g transform="translate(10, 10)">
        {is3d ? (
          <>
            {/* Crisp isometric faceted prism wireframe */}
            <path
              d="M12 2.5L20 7V17L12 21.5L4 17V7L12 2.5Z"
              fill={palette.fill}
              fillOpacity="0.85"
              stroke={palette.ink}
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <path d="M4 7L12 11.5L20 7" stroke={palette.ink} strokeWidth="2" strokeLinejoin="round" />
            <path d="M12 11.5V21.5" stroke={palette.ink} strokeWidth="2" strokeLinecap="round" />
          </>
        ) : isSpeaking ? (
          <>
            {/* Clean SF-style microphone */}
            <rect x="8.5" y="3" width="7" height="10.5" rx="3.5" fill="#FFFFFF" fillOpacity="0.7" stroke={palette.ink} strokeWidth="2" />
            <path d="M5.5 11.2C5.5 14.7 8.4 17.5 12 17.5C15.6 17.5 18.5 14.7 18.5 11.2" stroke={palette.ink} strokeWidth="2" strokeLinecap="round" />
            <path d="M12 17.5V21M8.8 21H15.2" stroke={palette.ink} strokeWidth="2" strokeLinecap="round" />
          </>
        ) : isVoice ? (
          <>
            {/* Symmetric audio waveform */}
            <path d="M4 10V14" stroke={palette.ink} strokeWidth="2.2" strokeLinecap="round" />
            <path d="M8 6.5V17.5" stroke={palette.ink} strokeWidth="2.2" strokeLinecap="round" />
            <path d="M12 3.5V20.5" stroke={palette.ink} strokeWidth="2.2" strokeLinecap="round" />
            <path d="M16 6.5V17.5" stroke={palette.ink} strokeWidth="2.2" strokeLinecap="round" />
            <path d="M20 10V14" stroke={palette.ink} strokeWidth="2.2" strokeLinecap="round" />
          </>
        ) : game.id === 'arch-ping' ? (
          <>
            {/* Crisp dual-tone lightning sprint */}
            <path
              d="M13.2 2.5L5.2 13.2H11.5L10.8 21.5L18.8 10.8H12.5L13.2 2.5Z"
              fill="#FFFFFF"
              fillOpacity="0.78"
              stroke={palette.ink}
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </>
        ) : (
          <>
            {/* Clean Paraphrase Swap glyph (two crisp opposing curved arrows) */}
            <path
              d="M4.5 9.5H17.5M17.5 9.5L14 6M17.5 9.5L14 13"
              stroke={palette.ink}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M19.5 14.5H6.5M6.5 14.5L10 11M6.5 14.5L10 18"
              stroke={palette.ink}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}
      </g>
    </svg>
  );
}
