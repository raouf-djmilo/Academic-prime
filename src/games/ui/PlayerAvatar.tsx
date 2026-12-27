// Pure Reusable PlayerAvatar (Revision 20B)
// Strictly ZERO dependency on VoiceSessionProvider/WebRTC so InviteGlassModal at app root
// adds 0 bytes of voice code to the initial index.js bundle!
import React, { useEffect, useState } from 'react';

import type { PresenceStatus } from '../core/types';

export interface PlayerAvatarProps {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  decorationUrl?: string;
  isOnline?: boolean;
  presenceStatus?: PresenceStatus;
  isSpeaking?: boolean;
  voiceEnergy?: number;
  ringRef?: React.RefObject<HTMLSpanElement | null>;
  haloRef?: React.RefObject<HTMLSpanElement | null>;
  ringColor?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  showPresenceDot?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<PlayerAvatarProps['size']>, string> = {
  xs: 'w-7 h-7 text-[11px]',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-lg',
  xl: 'w-16 h-16 text-xl',
};

const DOT_CLASSES: Record<NonNullable<PlayerAvatarProps['size']>, string> = {
  xs: 'w-2.5 h-2.5 border-[1.5px]',
  sm: 'w-3 h-3 border-2',
  md: 'w-3.5 h-3.5 border-2',
  lg: 'w-4 h-4 border-2',
  xl: 'w-4 h-4 border-2',
};

const PALETTE = [
  ['#0EA5E9', '#0284C7'],
  ['#8B5CF6', '#6D28D9'],
  ['#10B981', '#059669'],
  ['#F59E0B', '#D97706'],
  ['#EC4899', '#DB2777'],
  ['#6366F1', '#4F46E5'],
];

function getInitials(name: string): string {
  const cleanedParts = String(name || '')
    .replace(/\([^)]*\)/g, ' ')
    .trim()
    .split(/\s+/)
    .map((p) => p.replace(/[^a-z0-9]/gi, ''))
    .filter(Boolean);
  if (cleanedParts.length === 0) return 'P';
  if (cleanedParts.length === 1) return cleanedParts[0].slice(0, 1).toUpperCase();
  return `${cleanedParts[0][0]}${cleanedParts[cleanedParts.length - 1][0]}`.toUpperCase();
}

function getDeterministicColors(userId: string): [string, string] {
  let hash = 0;
  for (let i = 0; i < userId.length; i += 1) {
    hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  }
  const pair = PALETTE[hash % PALETTE.length];
  return [pair[0], pair[1]];
}

export function PlayerAvatar({
  userId,
  displayName,
  avatarUrl,
  decorationUrl,
  isOnline = false,
  presenceStatus,
  isSpeaking = false,
  voiceEnergy = 0,
  ringRef,
  haloRef,
  ringColor = '#22C55E',
  size = 'md',
  showPresenceDot = true,
}: PlayerAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const showPhoto = Boolean(avatarUrl && avatarUrl.trim() && !imgFailed);
  const [c1, c2] = getDeterministicColors(userId || displayName);
  const staticScale = 1 + Math.min(0.2, Math.max(0.05, voiceEnergy * 0.2));
  const usesExternalVoiceRefs = Boolean(ringRef || haloRef);

  return (
    <div
      className={`relative shrink-0 inline-flex items-center justify-center ${SIZE_CLASSES[size]}`}
    >
      {/* Live GPU-only Voice Ring — flexible & clean for both bare avatars and equipped skins */}
      {usesExternalVoiceRefs ? (
        <>
          <span
            ref={haloRef}
            aria-hidden="true"
            className={`absolute rounded-full pointer-events-none z-0 ${
              decorationUrl ? '-inset-2' : 'inset-0'
            }`}
            style={
              decorationUrl
                ? {
                    boxShadow: `0 0 12px 2px ${ringColor}`,
                    opacity: 0,
                    transform: 'scale(1)',
                    transition: 'transform 90ms cubic-bezier(0.22, 1, 0.36, 1), opacity 95ms linear',
                  }
                : {
                    backgroundColor: ringColor,
                    opacity: 0,
                    transform: 'scale(1)',
                    transition: 'transform 85ms cubic-bezier(0.22, 1, 0.36, 1), opacity 95ms linear',
                  }
            }
          />
          <span
            ref={ringRef}
            aria-hidden="true"
            className={`absolute rounded-full pointer-events-none z-0 ${
              decorationUrl ? '-inset-2 border-[2px]' : '-inset-0.5 border-[2.5px]'
            }`}
            style={{
              borderColor: ringColor,
              opacity: 0,
              transform: 'scale(1)',
              transition: 'transform 85ms cubic-bezier(0.22, 1, 0.36, 1), opacity 95ms linear',
            }}
          />
        </>
      ) : isSpeaking ? (
        <>
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full border-2 border-[#22C55E] voice-ring-pulse pointer-events-none"
          />
          <span
            aria-hidden="true"
            className="absolute -inset-0.5 rounded-full border-2 border-[#22C55E]/80 pointer-events-none"
            style={{ transform: `scale(${staticScale})`, opacity: 0.9 }}
          />
        </>
      ) : null}

      <div
        className={`relative w-full h-full rounded-full overflow-hidden flex items-center justify-center font-black text-white shadow-[0_2px_8px_rgba(15,23,42,0.12)] ${
          decorationUrl ? '' : 'ring-2 ring-white'
        }`}
        style={
          showPhoto
            ? { backgroundColor: '#E2E8F0' }
            : { background: `linear-gradient(135deg, ${c1} 0%, ${c2} 100%)` }
        }
      >
        {showPhoto ? (
          <img
            src={avatarUrl}
            alt={displayName}
            className="w-full h-full object-cover"
            loading="lazy"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <span className="tracking-tight select-none">{getInitials(displayName)}</span>
        )}
      </div>

      {/* Optional 3pc Avatar Decoration PNG — Blueprint responsive scale (1.36x small / 1.44x large) */}
      {decorationUrl && (
        <img
          src={decorationUrl}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none z-[5]"
          style={{ transform: size === 'lg' || size === 'xl' ? 'scale(1.44)' : 'scale(1.36)' }}
        />
      )}

      {showPresenceDot && (() => {
        const resolved: PresenceStatus =
          presenceStatus || (isOnline ? 'online' : 'offline');
        const dotStyle =
          resolved === 'in_room'
            ? 'bg-[#0EA5E9]'
            : resolved === 'online'
            ? 'bg-[#22C55E]'
            : resolved === 'away'
            ? 'bg-[#F59E0B]'
            : 'bg-[#CBD5E1]';
        const ariaLabel =
          resolved === 'in_room'
            ? 'In Room'
            : resolved === 'online'
            ? 'Online'
            : resolved === 'away'
            ? 'Away'
            : 'Offline';
        return (
          <span
            aria-label={ariaLabel}
            className={`absolute rounded-full border-white z-10 ${
              decorationUrl
                ? '-bottom-1 -right-1 border-[2.5px] shadow-[0_1px_4px_rgba(15,23,42,0.18)]'
                : '-bottom-0.5 -right-0.5'
            } ${DOT_CLASSES[size]} ${dotStyle}`}
          />
        );
      })()}
    </div>
  );
}
