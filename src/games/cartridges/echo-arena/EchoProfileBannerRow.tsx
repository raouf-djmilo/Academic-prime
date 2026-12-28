// Shared Profile Banner Row for EchoArena (PLAYERS SYNCING, SQUAD PROGRESS, ROUND MVP, Standings, Finish)
// Exact RoomLobbyView hairline 1px aesthetic: real R2 nameplate PNG (+ subtle contrast scrim) or real
// equipped theme gradient; clipped background layer keeps Avatar Frame crowns completely unclipped.
import React from 'react';
import {
  getCardThemeById,
  isDarkTheme,
  resolveEffectiveBundleAssets,
  resolvePaletteThemeId,
} from '../../core/cardThemes';
import { PlayerAvatar } from '../../ui/PlayerAvatar';
import type { EchoPlayerState } from './types';

export interface EchoProfileBannerRowProps {
  player: Pick<
    EchoPlayerState,
    | 'userId'
    | 'displayName'
    | 'avatarUrl'
    | 'decorationUrl'
    | 'nameplateUrl'
    | 'profileCardTheme'
    | 'cardSlots'
    | 'connected'
  >;
  isMe: boolean;
  title?: string;
  subLabel?: string;
  titleAdornment?: React.ReactNode;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  defaultSurfaceCls?: string;
  avatarSize?: 'xs' | 'sm';
  compact?: boolean;
}

export function EchoProfileBannerRow({
  player,
  isMe,
  title,
  subLabel,
  titleAdornment,
  leading,
  trailing,
  defaultSurfaceCls,
  avatarSize = 'sm',
  compact = true,
}: EchoProfileBannerRowProps) {
  const assets = resolveEffectiveBundleAssets(player.profileCardTheme, player.cardSlots);
  const nameplateUrl = player.nameplateUrl || assets?.nameplate;
  const decoUrl = player.decorationUrl || assets?.avatarDeco;
  const themeId = resolvePaletteThemeId(player.profileCardTheme, player.cardSlots);
  const theme = getCardThemeById(themeId);
  const hasThemeGradient = !nameplateUrl && Boolean(theme && theme.id !== 'frost_glass');
  const darkBanner = Boolean(nameplateUrl || (hasThemeGradient && isDarkTheme(theme)));
  const [g0, g1, g2] = theme.palette.bgGradient;

  const surfaceCls = nameplateUrl
    ? 'bg-[#12151E] border-slate-300/60'
    : hasThemeGradient
    ? darkBanner
      ? 'border-slate-700/60'
      : 'border-slate-200/80'
    : defaultSurfaceCls ||
      (isMe ? 'bg-teal-50/60 border-teal-200' : 'bg-white border-slate-200/80');

  const avatarBoxCls = avatarSize === 'xs' ? 'w-10 h-10' : 'w-11 h-11';

  return (
    <div
      className={`relative flex items-center justify-between gap-3 rounded-2xl border overflow-visible ${
        compact ? 'px-3 py-2' : 'px-3.5 py-2.5'
      } ${surfaceCls}`}
      style={
        hasThemeGradient
          ? { background: `linear-gradient(110deg, ${g0} 0%, ${g1} 55%, ${g2} 100%)` }
          : undefined
      }
    >
      {/* Clipped banner skin layer so the Avatar Frame crown stays completely unclipped */}
      {nameplateUrl && (
        <div
          aria-hidden="true"
          className="absolute inset-0 rounded-[15px] overflow-hidden pointer-events-none select-none"
        >
          <img
            src={nameplateUrl}
            alt=""
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0F172A]/82 via-[#0F172A]/54 to-[#0F172A]/32" />
        </div>
      )}

      <div className="relative z-10 flex items-center gap-3 min-w-0 flex-1">
        {leading && (
          <div
            className={`shrink-0 flex items-center justify-center ${
              darkBanner ? 'text-[#FFFBEB]' : 'text-[#475569]'
            }`}
          >
            {leading}
          </div>
        )}
        <div className={`${avatarBoxCls} flex items-center justify-center shrink-0 overflow-visible`}>
          <PlayerAvatar
            userId={player.userId}
            displayName={player.displayName}
            avatarUrl={player.avatarUrl}
            decorationUrl={decoUrl}
            isOnline={player.connected !== false}
            presenceStatus={player.connected !== false ? 'in_room' : 'offline'}
            size={avatarSize}
            showPresenceDot={false}
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <p
              className={`text-[12.5px] font-bold truncate leading-tight ${
                darkBanner ? 'text-[#FFFBEB]' : 'text-[#0F172A]'
              }`}
            >
              {title ?? (isMe ? 'You' : player.displayName.split(' ')[0])}
            </p>
            {titleAdornment}
          </div>
          {subLabel && (
            <p
              className={`text-[10.5px] font-medium truncate leading-tight ${
                darkBanner ? 'text-slate-200' : 'text-[#64748B]'
              }`}
            >
              {subLabel}
            </p>
          )}
        </div>
      </div>

      {trailing && <div className="relative z-10 shrink-0">{trailing}</div>}
    </div>
  );
}
