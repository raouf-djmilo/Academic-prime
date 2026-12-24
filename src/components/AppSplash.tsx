// 120Hz GPU-Composited Vector Opening Splash (Revision 18B).
// - Pure Inline SVG + CSS transform/opacity keyframes (~2.5 KB, infinite Retina/4K/8K sharpness)
// - Runs once per session (sessionStorage) in parallel with tgcloud bootstrap
// - Min hold 520ms (no harsh flash), hard-cap max 800ms (never stalls on slow 4G/offline)
// - pointer-events: none during exit fade (180ms), then unmounts completely from DOM.

import React, { useEffect, useRef, useState } from 'react';

export const SPLASH_SESSION_KEY = 'pa_splash_shown_v1';
export const SPLASH_MIN_MS = 520;
export const SPLASH_MAX_MS = 800;
const SPLASH_FADE_MS = 180;

export function shouldShowAppSplash(storage?: Pick<Storage, 'getItem'> | null): boolean {
  try {
    if (!storage) return true;
    return storage.getItem(SPLASH_SESSION_KEY) !== '1';
  } catch {
    return true;
  }
}

export function resolveSplashRemainingMs(
  elapsedMs: number,
  ready: boolean,
  minMs: number = SPLASH_MIN_MS,
  maxMs: number = SPLASH_MAX_MS
): number {
  const safeElapsed = Math.max(0, elapsedMs);
  if (safeElapsed >= maxMs) return 0;
  if (ready) return Math.max(0, minMs - safeElapsed);
  return Math.max(0, maxMs - safeElapsed);
}

interface AppSplashProps {
  ready: boolean;
  onDone?: () => void;
}

export function AppSplash({ ready, onDone }: AppSplashProps) {
  const [phase, setPhase] = useState<'visible' | 'fading' | 'gone'>(() => {
    if (typeof window === 'undefined') return 'gone';
    return shouldShowAppSplash(window.sessionStorage) ? 'visible' : 'gone';
  });
  const mountedAtRef = useRef<number>(Date.now());
  const startedFadeRef = useRef(false);
  const doneNotifiedRef = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (phase === 'gone' && !doneNotifiedRef.current) {
      doneNotifiedRef.current = true;
      onDoneRef.current?.();
    }
  }, [phase]);

  useEffect(() => {
    if (phase === 'gone') return;
    try {
      window.sessionStorage.setItem(SPLASH_SESSION_KEY, '1');
    } catch {
      // ignore storage block
    }
  }, [phase]);

  useEffect(() => {
    if (phase !== 'visible' || startedFadeRef.current) return;

    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const elapsed = Date.now() - mountedAtRef.current;
    const waitMs = reduced ? 120 : resolveSplashRemainingMs(elapsed, ready);

    const fadeTimer = window.setTimeout(() => {
      if (startedFadeRef.current) return;
      startedFadeRef.current = true;
      setPhase('fading');
    }, waitMs);

    return () => window.clearTimeout(fadeTimer);
  }, [ready, phase]);

  useEffect(() => {
    if (phase !== 'fading') return;
    const unmountTimer = window.setTimeout(() => {
      setPhase('gone');
    }, SPLASH_FADE_MS);
    return () => window.clearTimeout(unmountTimer);
  }, [phase]);

  if (phase === 'gone') return null;

  return (
    <div
      aria-hidden="true"
      className={`fixed inset-0 z-[95] bg-[#F8FAFC] flex flex-col items-center justify-center px-6 select-none ${
        phase === 'fading' ? 'pa-splash-exit pointer-events-none' : ''
      }`}
    >
      <div className="flex flex-col items-center gap-4">
        {/* Crisp 4-skill converging vector crest (GPU transform + opacity only) */}
        <svg
          viewBox="0 0 88 88"
          width="88"
          height="88"
          className="overflow-visible"
          role="img"
          aria-label="Premium Academic emblem"
        >
          {/* Top-Left: Listening Blue */}
          <rect
            x="10"
            y="10"
            width="30"
            height="30"
            rx="11"
            fill="#0EA5E9"
            className="pa-splash-arc pa-splash-tl"
          />
          {/* Top-Right: Reading Green */}
          <rect
            x="48"
            y="10"
            width="30"
            height="30"
            rx="11"
            fill="#22C55E"
            className="pa-splash-arc pa-splash-tr"
          />
          {/* Bottom-Left: Writing Violet */}
          <rect
            x="10"
            y="48"
            width="30"
            height="30"
            rx="11"
            fill="#8B5CF6"
            className="pa-splash-arc pa-splash-bl"
          />
          {/* Bottom-Right: Speaking Pink */}
          <rect
            x="48"
            y="48"
            width="30"
            height="30"
            rx="11"
            fill="#EC4899"
            className="pa-splash-arc pa-splash-br"
          />
          {/* Inner precision diamond highlight */}
          <rect
            x="33"
            y="33"
            width="22"
            height="22"
            rx="6"
            transform="rotate(45 44 44)"
            fill="#FFFFFF"
            className="pa-splash-core"
          />
        </svg>

        <div className="text-center space-y-1 pa-splash-title">
          <p className="text-[20px] font-black tracking-tight text-[#0F172A] leading-none">
            Premium Academic
          </p>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-[#64748B]">
            IELTS Mastery Studio
          </p>
        </div>
      </div>
    </div>
  );
}
