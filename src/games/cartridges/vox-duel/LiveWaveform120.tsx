// Ultra-Clean Monochrome Vertical Hairline Waveform (Revision 25A.3)
// 15 thin 2px rounded #0F172A bars with elliptical taper, driven at 120 FPS via DOM refs (zero setState).
import React, { useEffect, useRef } from 'react';

interface LiveWaveform120Props {
  active: boolean;
  getLevel: () => number;
  accentColor?: string;
}

const BAR_WEIGHTS = [
  0.18, 0.28, 0.42, 0.56, 0.72, 0.86, 0.96, 1.0,
  0.96, 0.86, 0.72, 0.56, 0.42, 0.28, 0.18,
];

export function LiveWaveform120({
  active,
  getLevel,
  accentColor = '#0F172A',
}: LiveWaveform120Props) {
  const barsRef = useRef<Array<HTMLSpanElement | null>>([]);
  const getLevelRef = useRef(getLevel);
  getLevelRef.current = getLevel;

  useEffect(() => {
    let rafId: number | null = null;
    let smoothed = 0;

    const renderFrame = (timeMs: number) => {
      const target = active ? Math.max(0, Math.min(1, getLevelRef.current())) : 0;
      smoothed =
        target > smoothed ? smoothed * 0.24 + target * 0.76 : smoothed * 0.8 + target * 0.2;

      const phase = timeMs * 0.009;
      for (let i = 0; i < BAR_WEIGHTS.length; i += 1) {
        const el = barsRef.current[i];
        if (!el) continue;
        if (!active && smoothed < 0.01) {
          const restH = 0.18 + BAR_WEIGHTS[i] * 0.46;
          el.style.transform = `scaleY(${restH.toFixed(3)})`;
          el.style.opacity = '0.32';
          continue;
        }
        const ripple = 0.66 + 0.34 * Math.sin(phase + i * 0.58);
        const amp = Math.max(
          0.16,
          Math.min(1, (0.2 + smoothed * 0.92 * BAR_WEIGHTS[i]) * ripple)
        );
        el.style.transform = `scaleY(${amp.toFixed(3)})`;
        el.style.opacity = (0.55 + amp * 0.45).toFixed(2);
      }

      if (active || smoothed >= 0.01) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [active]);

  return (
    <div
      className="flex items-center justify-center gap-[5px] h-14 px-5 rounded-full mx-auto"
      style={{
        background: 'rgba(255, 255, 255, 0.78)',
        backdropFilter: 'blur(20px) saturate(160%)',
        WebkitBackdropFilter: 'blur(20px) saturate(160%)',
        border: '1px solid rgba(15, 23, 42, 0.08)',
        boxShadow: '0 4px 16px rgba(15, 23, 42, 0.04)',
      }}
      aria-hidden="true"
    >
      {BAR_WEIGHTS.map((weight, idx) => {
        const restH = 0.18 + weight * 0.46;
        return (
          <span
            key={idx}
            ref={(el) => {
              barsRef.current[idx] = el;
            }}
            className="w-[2px] h-8 rounded-full origin-center"
            style={{
              backgroundColor: active ? accentColor : '#0F172A',
              transform: `scaleY(${restH.toFixed(3)})`,
              opacity: active ? 0.85 : 0.32,
              willChange: 'transform, opacity',
            }}
          />
        );
      })}
    </div>
  );
}
