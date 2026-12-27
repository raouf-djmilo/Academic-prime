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
    const id = window.setInterval(update, 500);
    return () => window.clearInterval(id);
  }, [typingCurve, writeMs, startedAt]);

  const lockSec = Math.max(4, Math.round(writeMs / 1000));

  return (
    <div className="rounded-2xl bg-[#EFF4FF]/75 border border-[#E2E8F0] px-3.5 py-2 space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-[11.5px] font-medium">
        <span className="inline-flex items-center gap-1.5 text-[#334155] min-w-0 truncate">
          <Ghost className="w-3.5 h-3.5 text-[#0284C7] shrink-0" strokeWidth={1.8} />
          <span className="truncate">
            {state.locked
              ? `${ghostName}'s Ghost locked at ${lockSec}s`
              : `${ghostName}'s Ghost typing · ${state.pct}%`}
          </span>
        </span>
        <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#0F172A] num-tabular shrink-0">
          {state.locked && <Lock className="w-3 h-3 text-[#0284C7]" strokeWidth={2} />}
          <span>Target {targetScore}</span>
        </span>
      </div>
      <div className="h-[3px] rounded-full bg-[#DCE6F5] overflow-hidden">
        <div
          className={`h-full rounded-full transition-[width] duration-200 ${
            state.locked ? 'bg-[#10B981]' : 'bg-[#0284C7]'
          }`}
          style={{ width: `${state.pct}%` }}
        />
      </div>
    </div>
  );
}
