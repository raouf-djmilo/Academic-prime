// Thin Live Ghost Pace Ribbon (Phase B.2 — Zero-AI Async PvP)
// Shows friend's recorded typing pace from 8-point typingCurve WITHOUT spoiling their question.
import React, { useEffect, useState } from 'react';
import { Ghost, Lock } from 'lucide-react';

interface GhostPaceRibbonProps {
  ghostName: string;
  typingCurve: number[];
  writeMs: number;
  targetScore: number;
  startedAt: number;
}

function interpCurve(curve: number[], writeMs: number, elapsedMs: number): { pct: number; locked: boolean } {
  const safeCurve = curve.length >= 4 ? curve : [12, 26, 42, 58, 71, 84, 94, 100];
  const total = Math.max(4000, writeMs || 18000);
  if (elapsedMs >= total) return { pct: 100, locked: true };
  if (elapsedMs <= 0) return { pct: 0, locked: false };
  const t = Math.max(0, Math.min(1, elapsedMs / total));
  const pos = t * (safeCurve.length - 1);
  const idx = Math.floor(pos);
  const frac = pos - idx;
  const a = safeCurve[idx] ?? 0;
  const b = safeCurve[Math.min(safeCurve.length - 1, idx + 1)] ?? 100;
  return { pct: Math.round(a + (b - a) * frac), locked: false };
}

export function GhostPaceRibbon({
  ghostName,
  typingCurve,
  writeMs,
  targetScore,
  startedAt,
}: GhostPaceRibbonProps) {
  const [state, setState] = useState<{ pct: number; locked: boolean }>({ pct: 0, locked: false });

  useEffect(() => {
    const update = () => {
      const elapsed = Date.now() - startedAt;
      setState(interpCurve(typingCurve, writeMs, elapsed));
    };
    update();
    const id = window.setInterval(update, 250);
    return () => window.clearInterval(id);
  }, [typingCurve, writeMs, startedAt]);

  const lockSec = Math.max(4, Math.round(writeMs / 1000));

  return (
    <div className="rounded-2xl bg-white/90 backdrop-blur-lg border border-[#CBD5E1] px-3 py-2 space-y-1.5 shadow-[0_6px_20px_rgba(15,23,42,0.04)]">
      <div className="flex items-center justify-between gap-2 text-[10.5px] font-extrabold">
        <span className="inline-flex items-center gap-1.5 text-[#334155] min-w-0 truncate">
          <Ghost className="w-3.5 h-3.5 text-[#0284C7] shrink-0" strokeWidth={2.2} />
          <span className="truncate">
            {state.locked
              ? `${ghostName}'s Ghost locked at ${lockSec}s`
              : `${ghostName}'s Ghost typing · ${state.pct}%`}
          </span>
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-[#F0F9FF] border border-[#BAE6FD] px-2 py-0.5 text-[9.5px] font-black text-[#0369A1] num-tabular shrink-0">
          {state.locked && <Lock className="w-2.5 h-2.5" strokeWidth={2.5} />}
          <span>Target {targetScore}</span>
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-[#E2E8F0] overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-200 ${
            state.locked ? 'bg-[#10B981]' : 'bg-[#0EA5E9]'
          }`}
          style={{ width: `${state.pct}%` }}
        />
      </div>
    </div>
  );
}
