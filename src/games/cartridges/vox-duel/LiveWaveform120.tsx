// Real-Energy Low-Heat Hairline Waveform (Revision 31.1)
// Reads actual RMS mic level every 80ms (~12 FPS, direct DOM ref transform:scaleY)
// - ZERO 120Hz rAF, ZERO fake static CSS pulsing, ZERO backdrop-blur, ZERO React re-renders
// - Quiet when silent, rises dynamically with actual voice energy when speaking
import React, { useEffect, useRef } from 'react';

interface LiveWaveform120Props {
  active: boolean;
  getLevel?: () => number;
  accentColor?: string;
}

const BAR_WEIGHTS = [
  0.22, 0.34, 0.48, 0.64, 0.82, 0.94, 1.0,
  0.94, 0.82, 0.64, 0.48, 0.34, 0.22,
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
    const paintRest = () => {
      for (let i = 0; i < BAR_WEIGHTS.length; i += 1) {
        const el = barsRef.current[i];
        if (!el) continue;
        const restH = 0.16 + BAR_WEIGHTS[i] * 0.18;
        el.style.transform = `scaleY(${restH.toFixed(3)})`;
        el.style.opacity = active ? '0.45' : '0.28';
      }
    };

    if (!active) {
      paintRest();
      return;
    }

    let step = 0;
    let smoothed = 0;
    const id = window.setInterval(() => {
      step += 1;
      const target = getLevelRef.current ? Math.max(0, Math.min(1, getLevelRef.current())) : 0;
      smoothed = target > smoothed ? smoothed * 0.25 + target * 0.75 : smoothed * 0.55 + target * 0.45;
      const speaking = smoothed > 0.04;

      for (let i = 0; i < BAR_WEIGHTS.length; i += 1) {
        const el = barsRef.current[i];
        if (!el) continue;
        if (!speaking) {
          const restH = 0.16 + BAR_WEIGHTS[i] * 0.16;
          el.style.transform = `scaleY(${restH.toFixed(3)})`;
          el.style.opacity = '0.38';
          continue;
        }
        const wave = 0.7 + 0.3 * Math.sin(step * 0.9 + i * 0.65);
        const h = Math.max(0.18, Math.min(1, (0.2 + smoothed * 0.95 * BAR_WEIGHTS[i]) * wave));
        el.style.transform = `scaleY(${h.toFixed(3)})`;
        el.style.opacity = (0.55 + h * 0.45).toFixed(2);
      }
    }, 80);

    return () => {
      window.clearInterval(id);
    };
  }, [active]);

  return (
    <div
      className="flex items-center justify-center gap-[5px] h-14 px-5 rounded-full mx-auto"
      style={{
        background: 'rgba(255, 255, 255, 0.94)',
        border: '1px solid rgba(15, 23, 42, 0.08)',
        boxShadow: '0 4px 14px rgba(15, 23, 42, 0.04)',
      }}
      aria-hidden="true"
    >
      {BAR_WEIGHTS.map((weight, idx) => {
        const restH = 0.16 + weight * 0.18;
        return (
          <span
            key={idx}
            ref={(el) => {
              barsRef.current[idx] = el;
            }}
            className="w-[2.5px] h-8 rounded-full origin-center"
            style={{
              backgroundColor: active ? accentColor : '#0F172A',
              transform: `scaleY(${restH.toFixed(3)})`,
              opacity: active ? 0.45 : 0.28,
              transition: 'transform 85ms linear, opacity 85ms linear',
            }}
          />
        );
      })}
    </div>
  );
}
