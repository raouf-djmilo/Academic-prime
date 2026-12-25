// Ghost Duel Picker Sheet (Phase B.2 — Light Liquid Glass, zero emojis)
// Displays friend ghosts + built-in Academy Sparring Ghost (Band 6.0) fallback.
import React, { useEffect, useState } from 'react';
import { Ghost, Sparkles, Swords, X } from 'lucide-react';
import { listGhostDuels } from '../core/roomClient';
import { useTelegramBackButton } from '../../lib/telegramNative';
import { PlayerAvatar } from './PlayerAvatar';
import type { GhostTapeRecord } from '../core/types';

interface GhostPickerViewProps {
  isOpen: boolean;
  filterOwnerUserId?: string | null;
  onSelectGhost: (ghost: GhostTapeRecord) => void;
  onClose: () => void;
}

export function GhostPickerView({
  isOpen,
  filterOwnerUserId = null,
  onSelectGhost,
  onClose,
}: GhostPickerViewProps) {
  const [ghosts, setGhosts] = useState<GhostTapeRecord[]>([]);
  const [dailyRemaining, setDailyRemaining] = useState<number>(5);
  const [dailyCap, setDailyCap] = useState<number>(5);
  const [loading, setLoading] = useState(false);

  useTelegramBackButton(isOpen, onClose);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoading(true);
    listGhostDuels()
      .then((res) => {
        if (cancelled) return;
        const list = res.ghosts || [];
        const sorted = filterOwnerUserId
          ? [...list].sort((a, b) =>
              a.ownerUserId === filterOwnerUserId
                ? -1
                : b.ownerUserId === filterOwnerUserId
                ? 1
                : 0
            )
          : list;
        setGhosts(sorted);
        setDailyRemaining(res.dailyRemaining ?? 5);
        setDailyCap(res.dailyCap ?? 5);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, filterOwnerUserId]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-sm flex items-end sm:items-center justify-center p-3">
      <div className="w-full max-w-md rounded-3xl bg-white/95 backdrop-blur-xl border border-slate-900/10 shadow-[0_20px_50px_rgba(15,23,42,0.18)] p-4 space-y-3 max-h-[82vh] flex flex-col">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] flex items-center justify-center shrink-0">
              <Ghost className="w-5 h-5 text-[#0284C7]" strokeWidth={2} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-black text-[#0F172A] leading-tight">
                Challenge a Ghost
              </h2>
              <p className="text-[11px] font-bold text-[#64748B]">
                Async 2-stage duel · {dailyRemaining}/{dailyCap} rewarded left today
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close ghost picker"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center text-[#64748B]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto space-y-2 pr-0.5 flex-1">
          {loading ? (
            <div className="py-8 text-center text-xs font-bold text-[#64748B]">
              Loading available ghosts...
            </div>
          ) : ghosts.length === 0 ? (
            <div className="py-8 text-center text-xs font-bold text-[#64748B]">
              No ghost tapes available yet.
            </div>
          ) : (
            ghosts.map((g) => (
              <div
                key={g.tapeId}
                className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {g.isBuiltIn ? (
                    <div className="w-10 h-10 rounded-full bg-[#E0F2FE] border border-[#7DD3FC] flex items-center justify-center shrink-0">
                      <Sparkles className="w-5 h-5 text-[#0284C7]" strokeWidth={2} />
                    </div>
                  ) : (
                    <PlayerAvatar
                      userId={g.ownerUserId}
                      displayName={g.ownerDisplayName}
                      avatarUrl={g.ownerAvatarUrl}
                      isOnline={false}
                      presenceStatus="offline"
                      size="sm"
                      showPresenceDot={false}
                    />
                  )}
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p className="text-xs font-black text-[#0F172A] truncate">
                        {g.ownerDisplayName}
                      </p>
                      <span className="px-1.5 py-0.5 rounded-full bg-[#F0F9FF] border border-[#BAE6FD] text-[9px] font-black text-[#0369A1] shrink-0">
                        Ghost
                      </span>
                    </div>
                    <p className="text-[10.5px] font-bold text-[#475569] truncate">
                      {g.topicTitle} · {g.paceMode === 'blitz' ? 'Blitz' : 'Classic'} · Band{' '}
                      {Number(g.ownerEstimatedBand || 5.0).toFixed(1)}
                    </p>
                    <p className="text-[10px] font-extrabold text-[#0284C7] num-tabular">
                      Target: {g.totalScore} PTS (Q:{g.askerScore} / A:{g.answererScore})
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectGhost(g)}
                  className="tactile-25d tactile-25d-interactive h-9 px-3 rounded-xl bg-[#0EA5E9] border-[#0284C7] text-white text-[11px] font-black inline-flex items-center gap-1 shrink-0"
                  style={{ ['--lip-color' as string]: '#0284C7' }}
                >
                  <Swords className="w-3.5 h-3.5" />
                  <span>Challenge</span>
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
