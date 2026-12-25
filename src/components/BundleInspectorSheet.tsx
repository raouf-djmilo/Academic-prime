// Discord-Shop-Inspired 3pc Bundle Inspector Sheet (Revision 30)
// Live interactive stage previewing the user's REAL avatar & name across all 3 items:
// 1) Avatar Decoration (1.48x transparent PNG wreath/crown)
// 2) Nameplate Banner (live preview of friend row inside FriendsTab)
// 3) Share Cards (Profile Card | Room VS Card with 4-layer PNG composite & fixed Preview Share Card)
import React, { useEffect, useState } from 'react';
import { Check, Layers, Plus, Share2, Sparkles, Swords, X } from 'lucide-react';
import { haptics } from '../services/tgServerless';
import {
  AVATAR_FRAMES,
  getAvatarFrameById,
  isDarkTheme,
  type CardThemeSpec,
} from '../games/core/cardThemes';
import {
  listOpenRooms,
  prepareAndShareTelegramFriendLink,
  prepareAndShareTelegramRoomInvite,
} from '../games/core/roomClient';
import type { UserProgressState } from '../types/ielts';
import { Coin3DIcon } from './GameHudIcons';

interface BundleInspectorSheetProps {
  theme: CardThemeSpec;
  user: UserProgressState;
  coins: number;
  owned: boolean;
  equippedProfile: boolean;
  equippedRoom: boolean;
  selectedFrameId: string;
  initialCardTarget?: 'profile' | 'room';
  busy: boolean;
  onSelectFrame: (frameId: string) => void;
  onUnlockOrEquip: (theme: CardThemeSpec, target: 'both' | 'profile' | 'room') => void;
  onClose: () => void;
  onNotice: (text: string, tone?: 'sky' | 'emerald' | 'rose') => void;
}

type InspectorTab = 'deco' | 'nameplate' | 'cards';

function getInitials(name: string): string {
  const parts = String(name || 'P').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return String(name || 'P').slice(0, 2).toUpperCase();
}

export function BundleInspectorSheet({
  theme,
  user,
  coins,
  owned,
  equippedProfile,
  equippedRoom,
  selectedFrameId,
  initialCardTarget = 'profile',
  busy,
  onSelectFrame,
  onUnlockOrEquip,
  onClose,
  onNotice,
}: BundleInspectorSheetProps) {
  const hasBundle = Boolean(theme.assets);
  const [tab, setTab] = useState<InspectorTab>(hasBundle ? 'deco' : 'cards');
  const [cardTarget, setCardTarget] = useState<'profile' | 'room'>(initialCardTarget);
  const [shareBusy, setShareBusy] = useState(false);
  const [avatarBroken, setAvatarBroken] = useState(false);

  useEffect(() => {
    setAvatarBroken(false);
  }, [user.photoUrl]);

  const frame = getAvatarFrameById(selectedFrameId);
  const dark = isDarkTheme(theme);
  const showPhoto = Boolean(user.photoUrl && !avatarBroken);
  const isEquippedBoth = equippedProfile && equippedRoom;
  const isEquippedCurrent = cardTarget === 'profile' ? equippedProfile : equippedRoom;
  const assets = theme.assets;

  const handlePreviewShare = async () => {
    if (shareBusy) return;
    haptics.tap('light');
    setShareBusy(true);
    try {
      if (cardTarget === 'room') {
        const openRes = await listOpenRooms();
        const myRoom = openRes.myOpenRoom;
        if (!myRoom) {
          onNotice('Create a VoxDuel room first to share its live Room VS Card.', 'sky');
          return;
        }
        const res = await prepareAndShareTelegramRoomInvite(myRoom, 'VoxDuel');
        if (res.method === 'telegram_prepared' && res.sent) {
          onNotice(`Shared Room ${myRoom.roomCode} VS Card.`, 'emerald');
        } else if (res.method === 'clipboard') {
          onNotice(`Room ${myRoom.roomCode} link copied.`, 'sky');
        } else if (res.method === 'telegram_prepared_failed') {
          onNotice(res.error || 'Could not prepare Room VS Card right now.', 'rose');
        }
        return;
      }

      const res = await prepareAndShareTelegramFriendLink({
        telegramId: user.telegramUserId,
        displayName: user.displayName,
        username: user.username,
        photoUrl: user.photoUrl,
      });
      if (res.method === 'telegram_prepared' && res.sent) {
        onNotice('Profile Card shared with your theme.', 'emerald');
      } else if (res.method === 'clipboard') {
        onNotice('Profile link copied to clipboard.', 'sky');
      } else if (res.method === 'telegram_prepared_failed') {
        onNotice(res.error || 'Could not prepare Profile Card right now.', 'rose');
      }
    } finally {
      setShareBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-slate-950/60 backdrop-blur-[8px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`${theme.name} bundle preview`}
      onClick={onClose}
    >
      <div
        className="spring-pop w-full max-w-[400px] max-h-[92vh] overflow-y-auto rounded-t-[30px] sm:rounded-[30px] bg-[#0F172A] text-white border border-white/15 shadow-[0_28px_80px_rgba(0,0,0,0.55)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div className="flex items-center justify-between px-4 pt-4 pb-2.5">
          <div className="flex items-center gap-2 min-w-0">
            {theme.isLimited && (
              <span className="px-2 py-0.5 rounded-md bg-[#F59E0B] text-[#0B1020] text-[9.5px] font-black uppercase tracking-wider shrink-0">
                Limited
              </span>
            )}
            <h3 className="text-sm font-black text-white truncate">{theme.name}</h3>
            {hasBundle && (
              <span className="px-1.5 py-0.5 rounded-md bg-white/10 border border-white/15 text-[9px] font-extrabold text-[#FDE68A] shrink-0">
                3pc
              </span>
            )}
          </div>
          <button
            type="button"
            aria-label="Close preview"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/90 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Hero Stage */}
        <div
          className="relative mx-4 rounded-2xl overflow-hidden min-h-[214px] flex flex-col items-center justify-center p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
          style={{
            background: `linear-gradient(135deg, ${theme.palette.bgGradient[0]}, ${theme.palette.bgGradient[1]}, ${theme.palette.bgGradient[2]})`,
          }}
        >
          {assets?.cardBackdrop && (
            <img
              src={assets.cardBackdrop}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 w-full h-full object-cover opacity-90 pointer-events-none"
            />
          )}

          {/* Lightweight GPU ambient sparkles (zero heavy video!) */}
          <div aria-hidden="true" className="absolute inset-0 pointer-events-none overflow-hidden">
            <span
              className="absolute top-6 left-8 w-1.5 h-1.5 rounded-full animate-pulse"
              style={{ backgroundColor: theme.palette.accentPrimary, opacity: 0.75 }}
            />
            <span
              className="absolute top-12 right-10 w-1 h-1 rounded-full animate-pulse"
              style={{
                backgroundColor: theme.palette.accentSecondary,
                opacity: 0.85,
                animationDelay: '0.6s',
              }}
            />
            <span
              className="absolute bottom-8 left-14 w-1 h-1 rounded-full animate-pulse"
              style={{
                backgroundColor: '#FEF3C7',
                opacity: 0.7,
                animationDelay: '1.1s',
              }}
            />
          </div>

          {/* STAGE TAB 1: AVATAR DECORATION */}
          {tab === 'deco' && (
            <div className="relative flex flex-col items-center gap-3 py-2">
              <div className="relative w-24 h-24 flex items-center justify-center">
                <div
                  className="w-[74px] h-[74px] rounded-full overflow-hidden flex items-center justify-center font-black text-xl"
                  style={{
                    border: assets?.avatarDeco ? `2px solid ${frame.ringColor}99` : `3px solid ${frame.ringColor}`,
                    boxShadow: `0 0 24px ${frame.glowColor}`,
                    backgroundColor: theme.palette.accentPrimary,
                    color: dark ? '#0B1020' : '#FFFFFF',
                  }}
                >
                  {showPhoto ? (
                    <img
                      src={user.photoUrl}
                      alt={user.displayName}
                      className="w-full h-full object-cover"
                      onError={() => setAvatarBroken(true)}
                    />
                  ) : (
                    <span>{getInitials(user.displayName)}</span>
                  )}
                </div>
                {assets?.avatarDeco && (
                  <img
                    src={assets.avatarDeco}
                    alt=""
                    aria-hidden="true"
                    className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none z-10"
                    style={{ transform: 'scale(1.16)' }}
                  />
                )}
              </div>
              <div className="text-center">
                <p
                  className="text-sm font-black leading-tight"
                  style={{ color: theme.palette.textPrimary }}
                >
                  {user.displayName}
                </p>
                <p
                  className="text-[10.5px] font-bold mt-0.5"
                  style={{ color: theme.palette.textMuted }}
                >
                  {hasBundle ? 'Royal Laurel Frame' : `${frame.name}`}
                </p>
              </div>
            </div>
          )}

          {/* STAGE TAB 2: NAMEPLATE BANNER */}
          {tab === 'nameplate' && (
            <div className="relative w-full space-y-2 py-2">
              <p
                className="text-[10px] font-extrabold uppercase tracking-wider text-center"
                style={{ color: theme.palette.textMuted }}
              >
                Live preview in Friends &amp; Rooms
              </p>
              {/* Simulated dim neighbor row */}
              <div className="rounded-xl bg-white/10 border border-white/10 px-3 py-2 flex items-center gap-2.5 opacity-45">
                <div className="w-8 h-8 rounded-full bg-slate-500/60" />
                <div className="space-y-1 flex-1">
                  <div className="h-2.5 w-24 rounded bg-white/40" />
                  <div className="h-2 w-16 rounded bg-white/25" />
                </div>
              </div>
              {/* Player's REAL Borderless Nameplate row */}
              <div
                className="relative rounded-2xl overflow-hidden px-3 py-2.5 flex items-center justify-between gap-2 shadow-[0_10px_28px_rgba(0,0,0,0.45)]"
              >
                {assets?.nameplate ? (
                  <img
                    src={assets.nameplate}
                    alt=""
                    aria-hidden="true"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                ) : (
                  <div
                    className="absolute inset-0"
                    style={{
                      background: `linear-gradient(90deg, ${theme.palette.cardSurface}, ${theme.palette.accentPrimary}33)`,
                    }}
                  />
                )}
                <div className="relative z-10 flex items-center gap-2.5 min-w-0">
                  <div className="relative w-10 h-10 flex items-center justify-center shrink-0">
                    <div className="w-8 h-8 rounded-full overflow-hidden bg-[#0EA5E9] flex items-center justify-center text-xs font-black text-white">
                      {showPhoto ? (
                        <img src={user.photoUrl} alt={user.displayName} className="w-full h-full object-cover" />
                      ) : (
                        getInitials(user.displayName)
                      )}
                    </div>
                    {assets?.avatarDeco && (
                      <img
                        src={assets.avatarDeco}
                        alt=""
                        aria-hidden="true"
                        className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                        style={{ transform: 'scale(1.22)' }}
                      />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p
                      className="text-xs font-black truncate drop-shadow-sm"
                      style={{ color: theme.palette.textPrimary }}
                    >
                      {user.displayName}
                    </p>
                    <p
                      className="text-[10px] font-bold truncate"
                      style={{ color: theme.palette.textMuted }}
                    >
                      Online · {coins} Coins
                    </p>
                  </div>
                </div>
                <span className="relative z-10 h-7 px-2.5 rounded-lg bg-[#0EA5E9] text-white text-[10px] font-black inline-flex items-center gap-1 shrink-0 shadow">
                  <Swords className="w-3 h-3" />
                  Duel
                </span>
              </div>
            </div>
          )}

          {/* STAGE TAB 3: SHARE CARDS (PROFILE | ROOM VS) */}
          {tab === 'cards' && (
            <div className="relative w-full space-y-2.5">
              <div className="grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-black/35 border border-white/10">
                {(
                  [
                    { id: 'profile', label: 'Profile Card' },
                    { id: 'room', label: 'Room VS Card' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      haptics.select();
                      setCardTarget(opt.id);
                    }}
                    className={`h-7 rounded-lg text-[10.5px] font-black transition-colors ${
                      cardTarget === opt.id ? 'bg-white text-[#0F172A]' : 'text-white/75'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {/* Borderless Top-Perch Stage: crown garland overhangs top rounded edge w/ contact shadow */}
              <div className="relative pt-7 overflow-visible">
                {assets?.cardCrown && (
                  <img
                    src={assets.cardCrown}
                    alt=""
                    aria-hidden="true"
                    className="absolute left-1/2 -translate-x-1/2 -top-1 w-[103%] max-w-none h-auto pointer-events-none z-20"
                    style={{ filter: 'drop-shadow(0 8px 14px rgba(0,0,0,0.68))' }}
                  />
                )}

                <div
                  className={`relative z-10 rounded-2xl p-3 pt-6 overflow-hidden shadow-[0_12px_30px_rgba(0,0,0,0.5)] ${
                    assets?.cardCrown ? '' : 'border pt-3'
                  }`}
                  style={{
                    backgroundColor: assets?.cardBackdrop ? `${theme.palette.cardSurface}F2` : theme.palette.cardSurface,
                    borderColor: assets?.cardCrown ? undefined : theme.palette.borderGlow,
                  }}
                >

                {cardTarget === 'profile' ? (
                  <div className="relative z-10 flex flex-col items-center text-center gap-1">
                    <span
                      className="px-2 py-0.5 rounded-full text-[8.5px] font-black uppercase tracking-wider border"
                      style={{
                        backgroundColor: dark ? 'rgba(27,34,56,0.9)' : '#F0F9FF',
                        borderColor: theme.palette.borderGlow,
                        color: theme.palette.accentPrimary,
                      }}
                    >
                      Profile &amp; Friend Invite
                    </span>
                    <div className="relative w-14 h-14 flex items-center justify-center my-0.5">
                      <div
                        className="w-11 h-11 rounded-full overflow-hidden flex items-center justify-center text-xs font-black"
                        style={{
                          border: assets?.avatarDeco ? `1.5px solid ${frame.ringColor}` : `3px solid ${frame.ringColor}`,
                          backgroundColor: theme.palette.accentPrimary,
                          color: dark ? '#0B1020' : '#FFFFFF',
                        }}
                      >
                        {showPhoto ? (
                          <img src={user.photoUrl} alt={user.displayName} className="w-full h-full object-cover" />
                        ) : (
                          getInitials(user.displayName)
                        )}
                      </div>
                      {assets?.avatarDeco && (
                        <img
                          src={assets.avatarDeco}
                          alt=""
                          aria-hidden="true"
                          className="absolute inset-0 w-full h-full object-contain pointer-events-none z-10"
                          style={{ transform: 'scale(1.18)' }}
                        />
                      )}
                    </div>
                    <p className="text-xs font-black" style={{ color: theme.palette.textPrimary }}>
                      {user.displayName}
                    </p>
                    <p className="text-[10px] font-bold" style={{ color: theme.palette.textMuted }}>
                      {coins} Coins · {theme.name}
                    </p>
                  </div>
                ) : (
                  <div className="relative z-10 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="px-2 py-0.5 rounded-full text-[8.5px] font-black border"
                        style={{
                          backgroundColor: dark ? 'rgba(27,34,56,0.9)' : '#E0F2FE',
                          borderColor: theme.palette.borderGlow,
                          color: theme.palette.accentPrimary,
                        }}
                      >
                        Live Voice
                      </span>
                      <span className="text-[11px] font-black" style={{ color: theme.palette.textPrimary }}>
                        VoxDuel
                      </span>
                      <span
                        className="px-2 py-0.5 rounded-full text-[9px] font-black tracking-widest num-tabular"
                        style={{
                          backgroundColor: dark ? theme.palette.accentPrimary : '#0F172A',
                          color: dark ? '#0B1020' : '#FFFFFF',
                        }}
                      >
                        VX30RG
                      </span>
                    </div>

                    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                      <div className="flex flex-col items-center gap-1 min-w-0">
                        <div className="relative w-12 h-12 flex items-center justify-center">
                          <div
                            className="w-9 h-9 rounded-full overflow-hidden flex items-center justify-center text-[10px] font-black"
                            style={{
                              border: assets?.avatarDeco ? `1.5px solid ${frame.ringColor}` : `2.5px solid ${frame.ringColor}`,
                              backgroundColor: theme.palette.accentPrimary,
                              color: dark ? '#0B1020' : '#FFFFFF',
                            }}
                          >
                            {showPhoto ? (
                              <img src={user.photoUrl} alt={user.displayName} className="w-full h-full object-cover" />
                            ) : (
                              getInitials(user.displayName)
                            )}
                          </div>
                          {assets?.avatarDeco && (
                            <img
                              src={assets.avatarDeco}
                              alt=""
                              aria-hidden="true"
                              className="absolute inset-0 w-full h-full object-contain pointer-events-none z-10"
                              style={{ transform: 'scale(1.18)' }}
                            />
                          )}
                        </div>
                        <span className="text-[10px] font-black truncate max-w-full" style={{ color: theme.palette.textPrimary }}>
                          {user.displayName}
                        </span>
                      </div>

                      <span
                        className="w-6 h-6 rounded-full border flex items-center justify-center text-[8.5px] font-black"
                        style={{
                          borderColor: theme.palette.borderGlow,
                          color: theme.palette.textPrimary,
                        }}
                      >
                        VS
                      </span>

                      <div className="flex flex-col items-center gap-1 min-w-0">
                        <div
                          className="w-9 h-9 rounded-full border-2 border-dashed flex items-center justify-center"
                          style={{
                            borderColor: theme.palette.accentPrimary,
                            color: theme.palette.accentPrimary,
                          }}
                        >
                          <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
                        </div>
                        <span className="text-[10px] font-extrabold" style={{ color: theme.palette.accentPrimary }}>
                          Open Seat
                        </span>
                      </div>
                    </div>

                    <div
                      className="relative rounded-full px-2.5 py-1.5 overflow-hidden flex items-center justify-between text-[8.5px] font-extrabold shadow-inner"
                      style={{
                        color: theme.palette.textPrimary,
                      }}
                    >
                      {assets?.nameplate && (
                        <img
                          src={assets.nameplate}
                          alt=""
                          aria-hidden="true"
                          className="absolute inset-0 w-full h-full object-cover"
                        />
                      )}
                      <span className="relative z-10">Premium Academic</span>
                      <span className="relative z-10" style={{ color: dark ? '#FBBF24' : '#B45309' }}>
                        +30 Coins
                      </span>
                    </div>
                  </div>
                )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 3 Item Switcher Tiles */}
        <div className="px-4 pt-3 space-y-2">
          <p className="text-[10.5px] font-extrabold text-white/65 uppercase tracking-wider">
            {hasBundle ? 'Bundle includes 3 items' : 'Included previews'}
          </p>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'deco', label: 'Avatar Frame', sub: hasBundle ? 'Signature Art' : 'Ring Glow' },
                { id: 'nameplate', label: 'Profile Banner', sub: 'Friends & Rooms' },
                { id: 'cards', label: 'Share Cards', sub: 'Profile & Match' },
              ] as const
            ).map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    haptics.select();
                    setTab(item.id);
                  }}
                  className={`rounded-xl p-2 text-center border transition-all ${
                    active
                      ? 'bg-[#1E293B] border-[#FBBF24] text-white'
                      : 'bg-white/5 border-white/10 text-white/70 hover:bg-white/10'
                  }`}
                >
                  {item.id === 'deco' && <Sparkles className="w-4 h-4 mx-auto mb-1 text-[#FBBF24]" />}
                  {item.id === 'nameplate' && <Layers className="w-4 h-4 mx-auto mb-1 text-[#38BDF8]" />}
                  {item.id === 'cards' && <Share2 className="w-4 h-4 mx-auto mb-1 text-[#34D399]" />}
                  <p className="text-[10px] font-black leading-tight">{item.label}</p>
                  <p className="text-[8.5px] font-semibold text-white/55 mt-0.5">{item.sub}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Optional Avatar Frame Ring Selector */}
        {!hasBundle && (
          <div className="px-4 pt-2.5">
            <p className="text-[10px] font-extrabold text-white/60 uppercase tracking-wider mb-1.5">
              Avatar Ring
            </p>
            <div className="grid grid-cols-4 gap-1.5">
              {AVATAR_FRAMES.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    haptics.select();
                    onSelectFrame(f.id);
                  }}
                  className={`rounded-xl py-1.5 px-1 flex flex-col items-center gap-1 border ${
                    selectedFrameId === f.id
                      ? 'bg-[#1E293B] border-[#38BDF8]'
                      : 'bg-white/5 border-white/10'
                  }`}
                >
                  <span
                    className="w-5 h-5 rounded-full bg-[#0F172A]"
                    style={{
                      border: `2.5px solid ${f.ringColor}`,
                      boxShadow: `0 0 8px ${f.glowColor}`,
                    }}
                  />
                  <span className="text-[8.5px] font-bold text-white/80 truncate max-w-full">
                    {f.name.split(' ')[0]}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="p-4 space-y-2 pb-6 sm:pb-4">
          <button
            type="button"
            disabled={busy || (owned && isEquippedBoth)}
            onClick={() => onUnlockOrEquip(theme, hasBundle ? 'both' : cardTarget)}
            className={`w-full h-11 rounded-2xl text-xs font-black inline-flex items-center justify-center gap-1.5 transition-all ${
              owned && isEquippedBoth
                ? 'bg-[#065F46] text-[#A7F3D0] border border-[#10B981]/50'
                : !owned
                ? 'bg-[#F59E0B] text-[#0B1020] shadow-[0_4px_18px_rgba(245,158,11,0.35)]'
                : 'bg-[#0EA5E9] text-white'
            }`}
          >
            {owned && isEquippedBoth ? (
              <>
                <Check className="w-4 h-4" strokeWidth={2.8} />
                <span>Equipped on Profile, Rooms &amp; Cards</span>
              </>
            ) : !owned ? (
              <>
                <Coin3DIcon size={15} />
                <span>
                  {busy
                    ? 'Unlocking...'
                    : `Unlock ${hasBundle ? '3pc Bundle' : 'Theme'} · ${theme.unlock.costCoins} Coins`}
                </span>
              </>
            ) : (
              <span>
                {busy
                  ? 'Applying...'
                  : hasBundle
                  ? 'Equip Full 3pc Bundle'
                  : isEquippedCurrent
                  ? 'Equip to Both Cards'
                  : `Apply to ${cardTarget === 'profile' ? 'Profile Card' : 'Room VS Card'}`}
              </span>
            )}
          </button>

          {owned && (
            <button
              type="button"
              disabled={shareBusy}
              onClick={handlePreviewShare}
              className="w-full h-9 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-black text-white inline-flex items-center justify-center gap-1.5"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>
                {shareBusy
                  ? 'Preparing...'
                  : cardTarget === 'room'
                  ? 'Share Active Room VS Card'
                  : 'Share Profile Card'}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
