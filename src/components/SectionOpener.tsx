// 120Hz GPU-Composited Skill Section Entry Opener (Revision 18B).
// - Runs cleanly in parallel with LessonModal + lazy chunk mounting (~320ms)
// - Works consistently on both cold chunk fetch and warm cached re-opens
// - Always pointer-events: none (never blocks touch input) and unmounts cleanly.

import React, { useEffect, useState } from 'react';
import type { SkillId } from '../types/ielts';

interface SectionOpenerProps {
  mode: SkillId | 'checkpoint';
  triggerKey: string;
}

const MODE_META: Record<
  SkillId | 'checkpoint',
  { label: string; accent: string; softBg: string }
> = {
  listening: { label: 'Listening Studio', accent: '#0EA5E9', softBg: '#F0F9FF' },
  reading: { label: 'Reading Lab', accent: '#22C55E', softBg: '#F0FDF4' },
  writing: { label: 'Writing Clinic', accent: '#8B5CF6', softBg: '#F5F3FF' },
  speaking: { label: 'Speaking Arena', accent: '#EC4899', softBg: '#FDF2F8' },
  checkpoint: { label: 'Checkpoint Mock', accent: '#F59E0B', softBg: '#FFFBEB' },
};

export function SectionOpener({ mode, triggerKey }: SectionOpenerProps) {
  const [phase, setPhase] = useState<'in' | 'out' | 'gone'>('in');

  useEffect(() => {
    setPhase('in');
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const holdMs = reduced ? 90 : 300;
    const fadeMs = reduced ? 100 : 140;

    const t1 = window.setTimeout(() => setPhase('out'), holdMs);
    const t2 = window.setTimeout(() => setPhase('gone'), holdMs + fadeMs);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [triggerKey]);

  if (phase === 'gone') return null;

  const meta = MODE_META[mode];

  return (
    <div
      aria-hidden="true"
      className={`fixed inset-0 z-[75] pointer-events-none flex items-center justify-center px-6 ${
        phase === 'out' ? 'pa-opener-exit' : 'pa-opener-enter'
      }`}
      style={{ backgroundColor: meta.softBg }}
    >
      <div className="flex flex-col items-center gap-3">
        <div
          className="w-20 h-20 rounded-3xl flex items-center justify-center pa-opener-badge"
          style={{ backgroundColor: meta.accent }}
        >
          {mode === 'listening' && (
            <svg viewBox="0 0 48 48" width="44" height="44" fill="none">
              <path
                d="M11 26v-3a13 13 0 0 1 26 0v3"
                stroke="#FFFFFF"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
              <rect x="9" y="25" width="6" height="12" rx="3" fill="#FFFFFF" />
              <rect x="33" y="25" width="6" height="12" rx="3" fill="#FFFFFF" />
              <rect x="19" y="22" width="3" height="13" rx="1.5" fill="#FFFFFF" className="pa-bar-1" />
              <rect x="23.5" y="18" width="3" height="17" rx="1.5" fill="#FFFFFF" className="pa-bar-2" />
              <rect x="28" y="23" width="3" height="12" rx="1.5" fill="#FFFFFF" className="pa-bar-3" />
            </svg>
          )}

          {mode === 'reading' && (
            <svg viewBox="0 0 48 48" width="44" height="44" fill="none">
              <rect
                x="11"
                y="9"
                width="26"
                height="30"
                rx="5"
                stroke="#FFFFFF"
                strokeWidth="3.2"
              />
              <path
                d="M17 19h14"
                stroke="#FFFFFF"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeDasharray="16"
                className="pa-stroke-draw-1"
              />
              <path
                d="M17 27h11"
                stroke="#FFFFFF"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeDasharray="14"
                className="pa-stroke-draw-2"
              />
            </svg>
          )}

          {mode === 'writing' && (
            <svg viewBox="0 0 48 48" width="44" height="44" fill="none">
              <path
                d="M11 33c6-9 12-9 17-3s9-2 10-8"
                stroke="#FFFFFF"
                strokeWidth="3.4"
                strokeLinecap="round"
                strokeDasharray="44"
                className="pa-stroke-draw-1"
              />
              <circle cx="38" cy="20" r="3.2" fill="#FFFFFF" className="pa-opener-dot" />
            </svg>
          )}

          {mode === 'speaking' && (
            <svg viewBox="0 0 48 48" width="44" height="44" fill="none">
              <circle
                cx="24"
                cy="24"
                r="14"
                stroke="#FFFFFF"
                strokeWidth="2.5"
                className="pa-ring-expand-1"
              />
              <circle
                cx="24"
                cy="24"
                r="14"
                stroke="#FFFFFF"
                strokeWidth="2"
                className="pa-ring-expand-2"
              />
              <rect x="20" y="14" width="8" height="14" rx="4" fill="#FFFFFF" />
              <path
                d="M16 24a8 8 0 0 0 16 0M24 32v4"
                stroke="#FFFFFF"
                strokeWidth="3"
                strokeLinecap="round"
              />
            </svg>
          )}

          {mode === 'checkpoint' && (
            <svg viewBox="0 0 48 48" width="44" height="44" fill="none">
              <path
                d="M24 10l12 14-12 14-12-14 12-14Z"
                stroke="#FFFFFF"
                strokeWidth="3.4"
                strokeLinejoin="round"
              />
              <path
                d="M19 24l3.5 3.5L30 20"
                stroke="#FFFFFF"
                strokeWidth="3.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray="24"
                className="pa-stroke-draw-1"
              />
            </svg>
          )}
        </div>

        <p className="text-sm font-black tracking-tight text-[#0F172A]">{meta.label}</p>
      </div>
    </div>
  );
}
