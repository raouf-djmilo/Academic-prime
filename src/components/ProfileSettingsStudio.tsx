// Light Liquid Glass Theme Shop (Revision 30.4 — R2 Assets + Mix & Match)
// - 100% aligned with Light Liquid Glass app identity (zero heavy dark shop box!)
// - Zero bundled images in dist/ — all theme art loads from Cloudflare R2 immutable Edge Cache
// - All themes Free Launch right now (Telegram Stars pricing structure ready for future launch)
// - Clean All | Themes | Skins | Mix filter tabs (independent 3-Slot Mix & Match!)
// - Keeps tilted -4deg Card Skins showcase tiles with user's REAL avatar
import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  RefreshCw,
  Share2,
  Trash2,
} from 'lucide-react';
import { haptics } from '../services/tgServerless';
import {
  ART_BUNDLE_THEMES,
  CARD_THEMES,
  isDarkTheme,
  resolveEffectiveBundleAssets,
  type CardSlotsConfig,
  type CardThemeSpec,
  type UserCustomizationState,
} from '../games/core/cardThemes';
import { requestTelegramWriteAccess } from '../games/core/inviteClient';
import {
  equipCardCustomization,
  getUserCustomization,
  readUserCustomizationCache,
  saveNotificationPrefs,
} from '../games/core/roomClient';
import type { UserProgressState } from '../types/ielts';
import { BundleInspectorSheet } from './BundleInspectorSheet';

interface ProfileSettingsStudioProps {
  user: UserProgressState;
  coins?: number;
  arcadeXp?: number;
  appVersionLabel: string;
  onCoinsChange?: (nextCoins: number) => void;
  onSyncNow: () => Promise<boolean>;
  onExportDownload: () => Promise<void>;
  onCopyExportJson: () => Promise<void>;
  onResetProgress: () => Promise<boolean>;
}

const RARITY_STYLES: Record<CardThemeSpec['rarity'], { label: string; className: string }> = {
  starter: { label: 'Starter', className: 'bg-[#F0F9FF] text-[#0369A1] border-[#BAE6FD]' },
  rare: { label: 'Rare', className: 'bg-[#EEF2FF] text-[#4338CA] border-[#C7D2FE]' },
  epic: { label: 'Epic', className: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]' },
  legendary: { label: 'Legendary', className: 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]' },
};

function getInitials(name: string): string {
  const parts = String(name || 'P').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return String(name || 'P').slice(0, 2).toUpperCase();
}

function getShowcasePatternStyle(theme: CardThemeSpec): React.CSSProperties {
  const c = theme.palette.accentPrimary;
  const c2 = theme.palette.accentSecondary;
  if (theme.pattern === 'grid') {
    return {
      backgroundImage: `linear-gradient(${c}22 1px, transparent 1px), linear-gradient(90deg, ${c}22 1px, transparent 1px)`,
      backgroundSize: '18px 18px',
    };
  }
  if (theme.pattern === 'aurora') {
    return {
      backgroundImage: `radial-gradient(circle at 18% 18%, ${c}44 0%, transparent 50%), radial-gradient(circle at 86% 86%, ${c2}3d 0%, transparent 52%)`,
    };
  }
  if (theme.pattern === 'diagonal_waves') {
    return {
      backgroundImage: `repeating-linear-gradient(-25deg, transparent 0 12px, ${c}1e 12px 15px)`,
    };
  }
  if (theme.pattern === 'hex_mesh') {
    return {
      backgroundImage: `radial-gradient(circle at 15% 22%, ${c2}4a 0%, transparent 46%), radial-gradient(circle at 84% 78%, ${c}44 0%, transparent 48%)`,
    };
  }
  return {
    backgroundImage: `radial-gradient(${c}35 1.2px, transparent 1.2px)`,
    backgroundSize: '12px 12px',
  };
}

export function ProfileSettingsStudio({
  user,
  coins: coinsProp,
  arcadeXp,
  onCoinsChange,
  onSyncNow,
  onExportDownload,
  onCopyExportJson,
  onResetProgress,
}: ProfileSettingsStudioProps) {
  const [state, setState] = useState<UserCustomizationState>(() => {
    const cached = readUserCustomizationCache();
    return {
      ...cached,
      coins: typeof coinsProp === 'number' && coinsProp > cached.coins ? coinsProp : cached.coins,
    };
  });
  const [shopFilter, setShopFilter] = useState<'all' | 'themes' | 'skins' | 'mix'>('all');
  const [inspectTheme, setInspectTheme] = useState<CardThemeSpec | null>(null);
  const [selectedFrameId, setSelectedFrameId] = useState<string>(
    () => readUserCustomizationCache().avatarFrame || 'clean_ring'
  );
  const [busy, setBusy] = useState(false);
  const [avatarBroken, setAvatarBroken] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: 'sky' | 'emerald' | 'rose' } | null>(null);

  const [dataOpen, setDataOpen] = useState(false);
  const [syncState, setSyncState] = useState<'idle' | 'syncing' | 'done' | 'offline'>('idle');
  const [resetStep, setResetStep] = useState<0 | 1 | 2>(0);
  const [resetBusy, setResetBusy] = useState(false);

  const showNotice = (text: string, tone: 'sky' | 'emerald' | 'rose' = 'sky') => {
    setNotice({ text, tone });
    window.setTimeout(() => setNotice(null), 3000);
  };

  useEffect(() => {
    let cancelled = false;
    getUserCustomization()
      .then((res) => {
        if (cancelled) return;
        const next = res.customization;
        setState(next);
        setSelectedFrameId(next.avatarFrame);
        onCoinsChange?.(next.coins);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setAvatarBroken(false);
  }, [user.photoUrl]);

  const effectiveCoins =
    typeof coinsProp === 'number' && state.coins === 0 ? coinsProp : state.coins;
  const featuredThemes = useMemo(() => CARD_THEMES.filter((t) => t.hasArtBundle), []);
  const skinThemes = useMemo(() => CARD_THEMES.filter((t) => !t.hasArtBundle), []);
  const showThemes = shopFilter === 'all' || shopFilter === 'themes';
  const showSkins = shopFilter === 'all' || shopFilter === 'skins';
  const showMix = shopFilter === 'mix';
  const mixedAssets = useMemo(
    () => resolveEffectiveBundleAssets(state.profileCardTheme, state.cardSlots),
    [state.profileCardTheme, state.cardSlots]
  );
  const handleSelectSlot = async (slot: keyof CardSlotsConfig, value: string) => {
    haptics.select();
    const nextSlots: CardSlotsConfig = {
      ...state.cardSlots,
      [slot]: value,
    };
    const res = await equipCardCustomization({ cardSlots: nextSlots });
    setState(res.customization);
    if (res.ok) {
      showNotice('Custom mix saved.', 'emerald');
    } else {
      showNotice(res.error || 'Could not save mix.', 'rose');
    }
  };
  const showPhoto = Boolean(user.photoUrl && !avatarBroken);

  const dmStatus = useMemo(() => {
    if (!state.botDmEnabled) {
      return {
        label: 'Paused',
        dot: 'bg-[#94A3B8]',
        pill: 'bg-[#F1F5F9] border-[#CBD5E1] text-[#475569]',
      };
    }
    if (!state.tgWriteAllowed) {
      return {
        label: 'Permission Needed',
        dot: 'bg-[#F59E0B]',
        pill: 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]',
      };
    }
    return {
      label: 'Active · Away DMs On',
      dot: 'bg-[#10B981]',
      pill: 'bg-[#ECFDF5] border-[#6EE7B7] text-[#047857]',
    };
  }, [state.botDmEnabled, state.tgWriteAllowed]);

  const handleToggleMasterDm = async () => {
    haptics.tap('medium');
    if (!state.botDmEnabled) {
      let granted = state.tgWriteAllowed;
      if (!granted) {
        const perm = await requestTelegramWriteAccess();
        if (perm.supported) {
          granted = perm.granted;
          if (!perm.granted) {
            showNotice('Telegram permission stayed off.', 'rose');
          }
        }
      }
      const res = await saveNotificationPrefs({ botDmEnabled: true, tgWriteAllowed: granted });
      setState(res.customization);
      showNotice(
        granted ? 'Smart Away DMs enabled.' : 'Preference saved — allow Telegram DMs when prompted.',
        granted ? 'emerald' : 'sky'
      );
      return;
    }

    const res = await saveNotificationPrefs({ botDmEnabled: false });
    setState(res.customization);
    showNotice('Bot DMs paused. In-app popups stay active.', 'sky');
  };

  const handleGrantWritePermission = async () => {
    haptics.tap('medium');
    const perm = await requestTelegramWriteAccess();
    if (!perm.supported) {
      showNotice('Open inside Telegram Mini App to grant DM permission.', 'sky');
      return;
    }
    if (perm.granted) {
      const res = await saveNotificationPrefs({ botDmEnabled: true, tgWriteAllowed: true });
      setState(res.customization);
      haptics.success();
      showNotice('Away DMs are now active.', 'emerald');
    } else {
      showNotice('Permission declined. You still receive live in-app popups.', 'sky');
    }
  };

  const handleToggleSubPref = async (key: keyof UserCustomizationState['dmPrefs']) => {
    haptics.select();
    const nextVal = !state.dmPrefs[key];
    const res = await saveNotificationPrefs({ dmPrefs: { [key]: nextVal } });
    setState(res.customization);
  };

  const handleApplyTheme = async (theme: CardThemeSpec, target: 'both' | 'profile' | 'room') => {
    if (busy) return;
    haptics.tap('medium');
    setBusy(true);
    try {
      const frameToApply = theme.hasArtBundle ? theme.avatarFrame : selectedFrameId;
      const patch =
        target === 'both'
          ? { profileCardTheme: theme.id, roomCardTheme: theme.id, avatarFrame: frameToApply }
          : target === 'profile'
          ? { profileCardTheme: theme.id, avatarFrame: frameToApply }
          : { roomCardTheme: theme.id, avatarFrame: frameToApply };

      const eqRes = await equipCardCustomization(patch);
      setState(eqRes.customization);
      if (eqRes.ok) {
        setSelectedFrameId(frameToApply);
        haptics.success();
        showNotice(`Applied ${theme.name}.`, 'emerald');
      } else {
        showNotice(eqRes.error || 'Could not apply theme.', 'rose');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSyncNow = async () => {
    haptics.tap('light');
    setSyncState('syncing');
    const ok = await onSyncNow();
    setSyncState(ok ? 'done' : 'offline');
    window.setTimeout(() => setSyncState('idle'), 2000);
  };

  const handleConfirmReset = async () => {
    if (resetBusy) return;
    setResetBusy(true);
    haptics.error();
    const ok = await onResetProgress();
    setResetBusy(false);
    setResetStep(0);
    showNotice(ok ? 'Progress reset cleanly.' : 'Reset failed — check connection.', ok ? 'sky' : 'rose');
  };

  return (
    <div className="space-y-3.5 pb-32">
      {/* ================= CARD 1: BOT NOTIFICATIONS (AWAY DMs) ================= */}
      <section
        className="tactile-25d rounded-3xl bg-white p-4 space-y-3"
        style={{ ['--lip-color' as string]: '#CBD5E1' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] flex items-center justify-center text-[#0284C7] shrink-0">
              <Bell className="w-4 h-4" strokeWidth={2.3} />
            </div>
            <div className="min-w-0">
              <p className="eyebrow-track text-[#0284C7]">BOT NOTIFICATIONS</p>
              <h2 className="text-sm font-black text-[#0F172A] leading-tight">
                Away DMs (Smart Routing)
              </h2>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={state.botDmEnabled}
            onClick={handleToggleMasterDm}
            className={`relative w-12 h-7 rounded-full border transition-colors shrink-0 ${
              state.botDmEnabled
                ? 'bg-[#0EA5E9] border-[#0284C7]'
                : 'bg-[#E2E8F0] border-[#CBD5E1]'
            }`}
          >
            <span
              className={`block w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                state.botDmEnabled ? 'translate-x-[22px]' : 'translate-x-[3px]'
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-black ${dmStatus.pill}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${dmStatus.dot}`} />
            <span>{dmStatus.label}</span>
          </span>

          {state.botDmEnabled && !state.tgWriteAllowed && (
            <button
              type="button"
              onClick={handleGrantWritePermission}
              className="h-7 px-3 rounded-xl bg-[#0EA5E9] text-white text-[11px] font-black border border-[#0284C7]"
            >
              Grant Permission
            </button>
          )}
        </div>

        <p className="text-[11.5px] font-semibold text-[#64748B] leading-snug">
          While you are inside the app, invites show as live popups only. Bot DMs fire only when
          you are away or offline, capped at 6 per 15 min.
        </p>

        <div className="grid grid-cols-1 gap-1.5 pt-1 border-t border-[#F1F5F9]">
          {(
            [
              { key: 'room_invites', label: 'Room Invites', desc: '1v1 match challenges when away' },
              { key: 'friend_requests', label: 'Friend Requests', desc: 'New profile add requests' },
              { key: 'ghost_beaten', label: 'Ghost Alerts', desc: 'When a friend beats your ghost tape' },
            ] as const
          ).map((item) => {
            const on = state.dmPrefs[item.key] && state.botDmEnabled;
            return (
              <div
                key={item.key}
                className="flex items-center justify-between gap-2 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-black text-[#0F172A] leading-tight">{item.label}</p>
                  <p className="text-[10.5px] font-semibold text-[#64748B] truncate">{item.desc}</p>
                </div>
                <button
                  type="button"
                  disabled={!state.botDmEnabled}
                  role="switch"
                  aria-checked={on}
                  onClick={() => handleToggleSubPref(item.key)}
                  className={`h-7 px-2.5 rounded-lg text-[10.5px] font-black border transition-colors shrink-0 ${
                    on
                      ? 'bg-[#E0F2FE] border-[#7DD3FC] text-[#0369A1]'
                      : 'bg-white border-[#CBD5E1] text-[#64748B]'
                  } ${!state.botDmEnabled ? 'opacity-50' : ''}`}
                >
                  {on ? 'On' : 'Off'}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* ================= CARD 2: THEME SHOP (LIGHT LIQUID GLASS) ================= */}
      <section
        className="tactile-25d rounded-3xl bg-white/95 backdrop-blur-xl border border-slate-900/[0.06] p-4 space-y-3.5"
        style={{ ['--lip-color' as string]: '#CBD5E1' }}
      >
        <div className="flex items-end justify-between gap-2">
          <div>
            <h2 className="text-[19px] font-black text-[#0F172A] tracking-tight leading-none">
              Theme Shop
            </h2>
            <p className="text-[11px] font-semibold text-[#64748B] mt-1">
              Themes &amp; Card Skins
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[#047857] text-[10px] font-black">
            All Free Now
          </span>
        </div>

        {/* Light Liquid Glass Filter Tabs */}
        <div className="grid grid-cols-4 gap-1 p-1 rounded-2xl bg-[#F1F5F9] border border-[#E2E8F0]">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'themes', label: 'Themes' },
              { id: 'skins', label: 'Skins' },
              { id: 'mix', label: 'Mix' },
            ] as const
          ).map((f) => {
            const active = shopFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  haptics.select();
                  setShopFilter(f.id);
                }}
                className={`h-7 rounded-xl text-[11px] font-black transition-all ${
                  active
                    ? 'bg-white text-[#0284C7] shadow-sm border border-[#BAE6FD]'
                    : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        {/* Featured Themes (Artwork Stage stays rich dark inside light card frame) */}
        {showThemes && (
          <div className="space-y-2.5">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#64748B]">
              Featured Themes
            </p>
            {featuredThemes.map((bundle) => {
              const equipped =
                state.profileCardTheme === bundle.id || state.roomCardTheme === bundle.id;
              return (
                <button
                  key={bundle.id}
                  type="button"
                  onClick={() => {
                    haptics.tap('light');
                    setInspectTheme(bundle);
                  }}
                  className={`w-full rounded-2xl overflow-hidden text-left border transition-transform active:scale-[0.985] shadow-[0_8px_22px_rgba(15,23,42,0.10)] ${
                    equipped ? 'border-[#0EA5E9] ring-2 ring-[#0EA5E9]/20' : 'border-[#E2E8F0]'
                  }`}
                >
                  <div className="relative aspect-[52/31] w-full overflow-hidden bg-[#14161E]">
                    {bundle.assets?.bundleThumb && (
                      <img
                        src={bundle.assets.bundleThumb}
                        alt={bundle.name}
                        className="w-full h-full object-cover"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/92 via-slate-950/35 to-transparent" />

                    <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                      {bundle.isLimited && (
                        <span className="px-2 py-0.5 rounded-full bg-white text-[#0F172A] text-[9px] font-black uppercase tracking-wider shadow">
                          Limited
                        </span>
                      )}
                    </div>

                    {equipped && (
                      <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full bg-[#10B981] text-white text-[9px] font-black inline-flex items-center gap-0.5 shadow">
                        <Check className="w-3 h-3" strokeWidth={3} />
                        Equipped
                      </span>
                    )}

                    <div className="absolute bottom-3 left-3 right-3 flex items-end justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[16px] font-black text-white leading-tight truncate drop-shadow">
                          {bundle.name}
                        </p>
                        <p className="text-[10.5px] font-semibold text-white/80 mt-0.5">
                          Avatar Frame · Profile Banner · Share Cards
                        </p>
                      </div>
                      {!equipped && (
                        <span className="px-2.5 py-1 rounded-xl bg-white/95 text-[#047857] text-[10.5px] font-black shrink-0 shadow">
                          Free
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Light Liquid Glass Showcase Tiles w/ tilted -4deg Mini Card Mockups */}
        {showSkins && (
          <div className="space-y-2 pt-0.5">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#64748B]">
              Card Skins
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              {skinThemes.map((theme) => {
                const equipped =
                  state.profileCardTheme === theme.id || state.roomCardTheme === theme.id;
                const dark = isDarkTheme(theme);
                const rarity = RARITY_STYLES[theme.rarity];
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => {
                      haptics.select();
                      setInspectTheme(theme);
                    }}
                    className={`rounded-2xl overflow-hidden text-left border transition-all active:scale-[0.975] bg-white ${
                      equipped
                        ? 'border-[#0EA5E9] ring-2 ring-[#0EA5E9]/20 shadow-[0_6px_18px_rgba(14,165,233,0.14)]'
                        : 'border-[#E2E8F0] hover:border-[#CBD5E1] shadow-[0_4px_12px_rgba(15,23,42,0.04)]'
                    }`}
                  >
                    <div
                      className="relative h-[86px] w-full overflow-hidden flex items-center justify-center p-2.5"
                      style={{
                        background: `linear-gradient(135deg, ${theme.palette.bgGradient[0]}, ${theme.palette.bgGradient[1]}, ${theme.palette.bgGradient[2]})`,
                      }}
                    >
                      <div
                        aria-hidden="true"
                        className="absolute inset-0 pointer-events-none"
                        style={getShowcasePatternStyle(theme)}
                      />

                      <div
                        className="relative w-[108px] h-[54px] rounded-xl border px-2 py-1.5 flex items-center gap-1.5 shadow-[0_8px_18px_rgba(0,0,0,0.22)]"
                        style={{
                          transform: 'rotate(-4deg)',
                          backgroundColor: theme.palette.cardSurface,
                          borderColor: theme.palette.borderGlow,
                        }}
                      >
                        <div
                          className="w-7 h-7 rounded-full overflow-hidden shrink-0 flex items-center justify-center text-[9px] font-black"
                          style={{
                            border: `2px solid ${theme.palette.accentPrimary}`,
                            boxShadow: `0 0 10px ${theme.palette.borderGlow}80`,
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
                            getInitials(user.displayName)
                          )}
                        </div>
                        <div className="flex-1 space-y-1 min-w-0">
                          <div
                            className="h-1.5 rounded-full w-4/5"
                            style={{ backgroundColor: theme.palette.textPrimary, opacity: 0.78 }}
                          />
                          <div
                            className="h-1 rounded-full w-3/5"
                            style={{ backgroundColor: theme.palette.accentPrimary, opacity: 0.65 }}
                          />
                        </div>
                      </div>

                      {equipped && (
                        <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[#10B981] text-white flex items-center justify-center shadow">
                          <Check className="w-3 h-3" strokeWidth={3} />
                        </span>
                      )}
                    </div>

                    <div className="px-2.5 py-2 space-y-1.5 bg-[#F8FAFC]/80">
                      <p className="text-[11.5px] font-black text-[#0F172A] truncate leading-tight">
                        {theme.name}
                      </p>
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={`px-1.5 py-0.5 rounded-md border text-[8.5px] font-black leading-none ${rarity.className}`}
                        >
                          {rarity.label}
                        </span>
                        <span
                          className={`text-[9.5px] font-black ${
                            equipped ? 'text-[#059669]' : 'text-[#0284C7]'
                          }`}
                        >
                          {equipped ? 'Equipped' : 'Free'}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Independent 3-Slot Mix & Match Composer (Avatar Frame · Profile Banner · Card Effect) */}
        {showMix && (
          <div className="space-y-3 pt-1">
            {/* Live Mixed Preview */}
            <div className="relative rounded-2xl bg-[#110B20] p-3 pt-8 overflow-visible shadow-[0_10px_26px_rgba(15,23,42,0.18)]">
              {mixedAssets.cardBackdrop && (
                <img
                  src={mixedAssets.cardBackdrop}
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 w-full h-full object-cover rounded-2xl opacity-75 pointer-events-none"
                />
              )}
              {mixedAssets.cardCrown && (
                <img
                  src={mixedAssets.cardCrown}
                  alt=""
                  aria-hidden="true"
                  className="absolute left-1/2 -translate-x-1/2 -top-3.5 w-[98%] max-w-none h-auto pointer-events-none z-20"
                  style={{ filter: 'drop-shadow(0 6px 12px rgba(0,0,0,0.65))' }}
                />
              )}
              <div className="relative z-10 rounded-xl bg-[#130D24]/92 overflow-hidden p-3 flex items-center gap-3">
                {mixedAssets.nameplate && (
                  <img
                    src={mixedAssets.nameplate}
                    alt=""
                    aria-hidden="true"
                    className="absolute inset-0 w-full h-full object-cover opacity-55 pointer-events-none"
                    style={{
                      WebkitMaskImage:
                        'linear-gradient(90deg, transparent 0%, rgba(0,0,0,0.5) 20%, black 48%, black 76%, rgba(0,0,0,0.35) 100%)',
                      maskImage:
                        'linear-gradient(90deg, transparent 0%, rgba(0,0,0,0.5) 20%, black 48%, black 76%, rgba(0,0,0,0.35) 100%)',
                    }}
                  />
                )}
                <div className="relative w-12 h-12 shrink-0 flex items-center justify-center">
                  <div className="w-10 h-10 rounded-full overflow-hidden bg-[#1E293B] flex items-center justify-center text-white font-black text-xs">
                    {showPhoto ? (
                      <img
                        src={user.photoUrl || ''}
                        alt={user.displayName}
                        className="w-full h-full object-cover"
                        onError={() => setAvatarBroken(true)}
                      />
                    ) : (
                      <span>{getInitials(user.displayName)}</span>
                    )}
                  </div>
                  {mixedAssets.avatarDeco && (
                    <img
                      src={mixedAssets.avatarDeco}
                      alt=""
                      aria-hidden="true"
                      className="absolute inset-0 w-full h-full object-contain pointer-events-none scale-[1.22]"
                    />
                  )}
                </div>
                <div className="relative z-10 min-w-0 flex-1">
                  <p className="text-[13.5px] font-black text-white truncate">{user.displayName}</p>
                  <p className="text-[10.5px] font-bold text-[#CBD5E1] truncate">
                    Live Mix &amp; Match Preview
                  </p>
                </div>
              </div>
            </div>

            {/* 3 Independent Slot Pickers */}
            {(
              [
                { key: 'avatarDeco', label: 'Avatar Frame' },
                { key: 'nameplate', label: 'Profile Banner' },
                { key: 'cardCrown', label: 'Card Effect' },
              ] as const
            ).map((slotDef) => {
              const currentVal = state.cardSlots[slotDef.key] || 'none';
              return (
                <div key={slotDef.key} className="space-y-1.5">
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#64748B] px-0.5">
                    {slotDef.label}
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSelectSlot(slotDef.key, 'none')}
                      className={`h-8 rounded-xl border text-[10.5px] font-black transition-all ${
                        currentVal === 'none'
                          ? 'bg-[#E0F2FE] border-[#7DD3FC] text-[#0369A1]'
                          : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#64748B]'
                      }`}
                    >
                      None
                    </button>
                    {ART_BUNDLE_THEMES.map((t) => {
                      const active = currentVal === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => handleSelectSlot(slotDef.key, t.id)}
                          className={`h-8 px-1.5 rounded-xl border text-[10px] font-black truncate transition-all ${
                            active
                              ? 'bg-[#E0F2FE] border-[#0EA5E9] text-[#0369A1] shadow-sm'
                              : 'bg-white border-[#E2E8F0] text-[#334155]'
                          }`}
                        >
                          {t.name.split(' ').slice(0, 2).join(' ')}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {notice && (
          <p
            className={`text-[11px] font-extrabold text-center pt-1 ${
              notice.tone === 'emerald'
                ? 'text-[#059669]'
                : notice.tone === 'rose'
                ? 'text-[#BE123C]'
                : 'text-[#0284C7]'
            }`}
          >
            {notice.text}
          </p>
        )}
      </section>

      {/* ================= CLEAN COLLAPSIBLE ACCOUNT & DATA BACKUP ================= */}
      <section className="rounded-2xl bg-white border border-[#E2E8F0] px-3.5 py-2.5">
        <button
          type="button"
          onClick={() => {
            haptics.select();
            setDataOpen((o) => !o);
          }}
          className="w-full flex items-center justify-between text-xs font-black text-[#475569]"
        >
          <span>Account &amp; Data Backup</span>
          {dataOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {dataOpen && (
          <div className="pt-3 space-y-2 border-t border-[#F1F5F9] mt-2.5">
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                disabled={syncState === 'syncing'}
                onClick={handleSyncNow}
                className="h-9 rounded-xl bg-[#F8FAFC] border border-[#CBD5E1] text-[11px] font-black text-[#0F172A] inline-flex items-center justify-center gap-1"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncState === 'syncing' ? 'animate-spin' : ''}`} />
                <span>{syncState === 'syncing' ? 'Sync...' : syncState === 'done' ? 'Done' : 'Sync'}</span>
              </button>
              <button
                type="button"
                onClick={onExportDownload}
                className="h-9 rounded-xl bg-[#F8FAFC] border border-[#CBD5E1] text-[11px] font-black text-[#0F172A] inline-flex items-center justify-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export</span>
              </button>
              <button
                type="button"
                onClick={onCopyExportJson}
                className="h-9 rounded-xl bg-[#F8FAFC] border border-[#CBD5E1] text-[11px] font-black text-[#0F172A] inline-flex items-center justify-center gap-1"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Copy</span>
              </button>
            </div>

            {resetStep === 0 ? (
              <button
                type="button"
                onClick={() => {
                  haptics.tap('medium');
                  setResetStep(1);
                }}
                className="w-full h-9 rounded-xl border border-[#FECACA] bg-[#FFF1F2] text-[11px] font-black text-[#BE123C] inline-flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Reset Progress</span>
              </button>
            ) : resetStep === 1 ? (
              <div className="rounded-xl bg-[#FFF1F2] border border-[#FDA4AF] p-2.5 space-y-2">
                <p className="text-[11px] font-black text-[#9F1239]">
                  Erase all XP, completed units, and SRS cards?
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setResetStep(0)}
                    className="flex-1 h-8 rounded-lg bg-white border border-[#CBD5E1] text-[11px] font-black text-[#334155]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => setResetStep(2)}
                    className="flex-1 h-8 rounded-lg bg-[#E11D48] text-white text-[11px] font-black"
                  >
                    Continue
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-[#FFF1F2] border-2 border-[#E11D48] p-2.5 space-y-2">
                <p className="text-[11px] font-black text-[#9F1239]">
                  Final confirmation — cannot be undone.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={resetBusy}
                    onClick={() => setResetStep(0)}
                    className="flex-1 h-8 rounded-lg bg-white border border-[#CBD5E1] text-[11px] font-black text-[#334155]"
                  >
                    Keep
                  </button>
                  <button
                    type="button"
                    disabled={resetBusy}
                    onClick={handleConfirmReset}
                    className="flex-1 h-8 rounded-lg bg-[#9F1239] text-white text-[11px] font-black"
                  >
                    {resetBusy ? 'Resetting...' : 'Erase'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {inspectTheme && (
        <BundleInspectorSheet
          theme={inspectTheme}
          user={user}
          coins={effectiveCoins}
          arcadeXp={arcadeXp}
          equippedProfile={state.profileCardTheme === inspectTheme.id}
          equippedRoom={state.roomCardTheme === inspectTheme.id}
          selectedFrameId={selectedFrameId}
          busy={busy}
          onSelectFrame={setSelectedFrameId}
          onApply={handleApplyTheme}
          onClose={() => setInspectTheme(null)}
          onNotice={showNotice}
        />
      )}
    </div>
  );
}
