// Profile Settings Studio (v42.0 — Clean Identity Control + Owned Skins Equip Only)
// - Full Theme Shop moved to dedicated Shop -> Skins tab (ThemeShopPanel mode='shop')
// - Keeps Bot Away DMs, Equipped Look / Owned Skins (w/ "Get More in Shop"), and Account Data Backup
// - No blur filters, zero emojis
import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  ChevronDown,
  ChevronUp,
  Download,
  RefreshCw,
  Share2,
  Trash2,
} from 'lucide-react';
import { haptics } from '../services/tgServerless';
import type { UserCustomizationState } from '../games/core/cardThemes';
import { requestTelegramWriteAccess } from '../games/core/inviteClient';
import {
  getUserCustomization,
  readUserCustomizationCache,
  saveNotificationPrefs,
} from '../games/core/roomClient';
import type { UserProgressState } from '../types/ielts';
import { ThemeShopPanel } from './ThemeShopPanel';

interface ProfileSettingsStudioProps {
  user: UserProgressState;
  coins?: number;
  arcadeXp?: number;
  appVersionLabel: string;
  onCoinsChange?: (nextCoins: number) => void;
  onOpenShopSkins?: () => void;
  onSyncNow: () => Promise<boolean>;
  onExportDownload: () => Promise<void>;
  onCopyExportJson: () => Promise<void>;
  onResetProgress: () => Promise<boolean>;
}

export function ProfileSettingsStudio({
  user,
  coins: coinsProp,
  arcadeXp,
  onCoinsChange,
  onOpenShopSkins,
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
        setState(res.customization);
        onCoinsChange?.(res.customization.coins);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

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
      {/* Owned Skins & Equipped Look Only (Full Theme Shop lives in Shop -> Skins) */}
      <ThemeShopPanel
        mode="owned"
        user={user}
        coins={coinsProp}
        arcadeXp={arcadeXp}
        onCoinsChange={onCoinsChange}
        onOpenShopSkins={onOpenShopSkins}
      />

      {/* Bot Notifications (Away DMs) */}
      <section className="rounded-3xl bg-white border border-slate-200 p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] flex items-center justify-center text-[#0284C7] shrink-0">
              <Bell className="w-4 h-4" strokeWidth={2.2} />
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

      {/* Clean Collapsible Account & Data Backup */}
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
    </div>
  );
}
