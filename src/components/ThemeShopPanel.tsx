// Reusable R2 Theme Shop & Owned Skins Panel (v42.0)
// - Preserves 100% of R2 asset URLs, BundleInspectorSheet, Mix & Match & pa_customization_updated
// - Zero bundled images in dist/, no blur filters, zero emojis
// - mode='shop': Full Theme Shop inside dedicated Shop -> Skins tab
// - mode='owned': Clean equipped look & owned skins selector inside Profile (no sales cards)
import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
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
import {
  equipCardCustomization,
  getUserCustomization,
  readUserCustomizationCache,
} from '../games/core/roomClient';
import type { UserProgressState } from '../types/ielts';
import { BundleInspectorSheet } from './BundleInspectorSheet';

interface ThemeShopPanelProps {
  mode: 'shop' | 'owned';
  user: UserProgressState;
  coins?: number;
  arcadeXp?: number;
  onCoinsChange?: (nextCoins: number) => void;
  onOpenShopSkins?: () => void;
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

export function ThemeShopPanel({
  mode,
  user,
  coins: coinsProp,
  arcadeXp,
  onCoinsChange,
  onOpenShopSkins,
}: ThemeShopPanelProps) {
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

  const showNotice = (text: string, tone: 'sky' | 'emerald' | 'rose' = 'sky') => {
    setNotice({ text, tone });
    window.setTimeout(() => setNotice(null), 3000);
  };

  useEffect(() => {
    let cancelled = false;
    const onUpdated = (ev: Event) => {
      const next = (ev as CustomEvent<UserCustomizationState>).detail;
      if (next && !cancelled) {
        setState(next);
        setSelectedFrameId(next.avatarFrame);
      }
    };
    window.addEventListener('pa_customization_updated', onUpdated);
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
      window.removeEventListener('pa_customization_updated', onUpdated);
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

  const ownedList = useMemo(() => {
    const ownedSet = new Set([
      ...(state.ownedThemes || []),
      state.profileCardTheme,
      state.roomCardTheme,
    ]);
    const filtered = CARD_THEMES.filter((t) => ownedSet.has(t.id));
    return filtered.length > 0 ? filtered : CARD_THEMES.slice(0, 2);
  }, [state.ownedThemes, state.profileCardTheme, state.roomCardTheme]);

  const mixedAssets = useMemo(
    () => resolveEffectiveBundleAssets(state.profileCardTheme, state.cardSlots),
    [state.profileCardTheme, state.cardSlots]
  );

  const activeTheme = useMemo(
    () => CARD_THEMES.find((t) => t.id === state.profileCardTheme) || CARD_THEMES[0],
    [state.profileCardTheme]
  );

  const showPhoto = Boolean(user.photoUrl && !avatarBroken);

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

  if (mode === 'owned') {
    return (
      <section className="rounded-3xl bg-white border border-slate-200 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-[14px] font-black text-[#0F172A] leading-tight">
              Equipped Look
            </h2>
            <p className="text-[11px] font-medium text-slate-500 mt-0.5">
              {activeTheme.name}
            </p>
          </div>
          {onOpenShopSkins && (
            <button
              type="button"
              onClick={() => {
                haptics.tap('light');
                onOpenShopSkins();
              }}
              className="h-8 px-3 rounded-full bg-slate-900 text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0 active:scale-[0.98] transition-transform"
            >
              <span>Get More in Shop</span>
              <ArrowRight className="w-3 h-3" strokeWidth={2} />
            </button>
          )}
        </div>

        {/* Live Equipped Preview */}
        <div className="relative rounded-2xl bg-[#110B20] p-3 pt-7 overflow-visible">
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
              className="absolute left-1/2 -translate-x-1/2 -top-3 w-[96%] max-w-none h-auto pointer-events-none z-20"
            />
          )}
          <div className="relative z-10 rounded-xl bg-[#130D24]/92 overflow-hidden p-2.5 flex items-center gap-2.5">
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
            <div className="relative w-11 h-11 shrink-0 flex items-center justify-center">
              <div className="w-9 h-9 rounded-full overflow-hidden bg-[#1E293B] flex items-center justify-center text-white font-black text-xs">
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
              <p className="text-[13px] font-black text-white truncate">{user.displayName}</p>
              <p className="text-[10.5px] font-semibold text-slate-300 truncate">
                Equipped in TopHud &amp; Arena
              </p>
            </div>
          </div>
        </div>

        {/* Owned Skins Quick Equip Grid */}
        <div className="space-y-1.5">
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 px-0.5">
            Owned Skins ({ownedList.length})
          </p>
          <div className="flex flex-wrap gap-1.5">
            {ownedList.map((theme) => {
              const isEquipped =
                state.profileCardTheme === theme.id || state.roomCardTheme === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  disabled={busy}
                  onClick={() => handleApplyTheme(theme, 'both')}
                  className={`h-8 px-3 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1 transition-all ${
                    isEquipped
                      ? 'bg-[#0F172A] border-[#0F172A] text-white'
                      : 'bg-[#F8FAFC] border-slate-200 text-slate-700 hover:border-slate-300'
                  }`}
                >
                  {isEquipped && <Check className="w-3 h-3" strokeWidth={2.5} />}
                  <span className="truncate max-w-[140px]">{theme.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        {notice && (
          <p
            className={`text-[11px] font-bold text-center ${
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
    );
  }

  // Full Theme Shop inside dedicated Shop -> Skins tab
  return (
    <div className="space-y-3.5">
      {/* Clean Filter Tabs */}
      <div className="grid grid-cols-4 gap-1 p-1 rounded-2xl bg-slate-100 border border-slate-200">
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
              className={`h-8 rounded-xl text-[11.5px] font-bold transition-all ${
                active
                  ? 'bg-white text-[#0F172A] border border-slate-200 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {showThemes && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between px-0.5">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
              Featured Themes
            </p>
            <span className="px-2 py-0.5 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[#047857] text-[10px] font-bold">
              All Free Now
            </span>
          </div>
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
                className={`w-full rounded-2xl overflow-hidden text-left border transition-transform active:scale-[0.985] ${
                  equipped ? 'border-slate-900/70 ring-1 ring-slate-900/15' : 'border-slate-200'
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

      {showSkins && (
        <div className="space-y-2 pt-0.5">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 px-0.5">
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
                    equipped ? 'border-slate-900/70 ring-1 ring-slate-900/15' : 'border-slate-200'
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
                          equipped ? 'text-[#059669]' : 'text-[#0F766E]'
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

      {showMix && (
        <div className="space-y-3 pt-1">
          <div className="relative rounded-2xl bg-[#110B20] p-3 pt-8 overflow-visible">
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
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 px-0.5">
                  {slotDef.label}
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSelectSlot(slotDef.key, 'none')}
                    className={`h-8 rounded-xl border text-[10.5px] font-bold transition-all ${
                      currentVal === 'none'
                        ? 'bg-[#0F172A] border-[#0F172A] text-white'
                        : 'bg-[#F8FAFC] border-slate-200 text-slate-600'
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
                        className={`h-8 px-1.5 rounded-xl border text-[10px] font-bold truncate transition-all ${
                          active
                            ? 'bg-[#0F172A] border-[#0F172A] text-white'
                            : 'bg-white border-slate-200 text-slate-700'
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
