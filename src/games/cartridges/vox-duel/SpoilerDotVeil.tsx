// Telegram-Style Shimmering Spoiler Dot Veil (VoxDuel v2.4)
// - ZERO backdrop-blur / backdrop-filter (pure layered radial gradients + lightweight <canvas> dots)
// - Throttled ~30fps, capped dpr <= 2, pauses on document.hidden & prefers-reduced-motion
// - REAL PRIVACY: never accepts or renders hidden opponent errors/fixes in DOM beneath the canvas
import React, { useEffect, useRef } from 'react';
import { Lock } from 'lucide-react';

interface SpoilerDotVeilProps {
  label?: string;
  heightClass?: string;
  accent?: 'sky' | 'emerald';
}

interface DotParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  phase: number;
  speed: number;
  baseAlpha: number;
}

const DOT_COUNT = 128;
const FRAME_INTERVAL_MS = 34; // ~29fps cap for cool battery usage

function createParticles(w: number, h: number): DotParticle[] {
  const arr: DotParticle[] = [];
  for (let i = 0; i < DOT_COUNT; i += 1) {
    // Deterministic-looking soft spread using seeded-like trig offsets + random scatter
    const seed = Math.sin(i * 12.9898) * 43758.5453;
    const fx = seed - Math.floor(seed);
    const seed2 = Math.sin(i * 78.233 + 1.3) * 24634.6345;
    const fy = seed2 - Math.floor(seed2);
    arr.push({
      x: fx * w,
      y: fy * h,
      vx: ((i % 7) - 3) * 2.1,
      vy: (((i * 3) % 7) - 3) * 1.9,
      r: 0.75 + (i % 4) * 0.28,
      phase: (i * 0.73) % (Math.PI * 2),
      speed: 1.4 + (i % 5) * 0.45,
      baseAlpha: 0.35 + (i % 5) * 0.11,
    });
  }
  return arr;
}

export function SpoilerDotVeil({
  label = 'Private feedback',
  heightClass = 'min-h-[156px]',
  accent = 'sky',
}: SpoilerDotVeilProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas || typeof window === 'undefined') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduceMotion = Boolean(
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );

    let width = Math.max(120, container.clientWidth || 300);
    let height = Math.max(96, container.clientHeight || 156);
    let dpr = Math.min(2, window.devicePixelRatio || 1);
    let particles: DotParticle[] = [];

    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      width = Math.max(120, container.clientWidth || 300);
      height = Math.max(96, container.clientHeight || 156);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      particles = createParticles(width, height);
    };

    const drawFrame = (timeSec: number, dtSec: number) => {
      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        if (dtSec > 0) {
          p.x += p.vx * dtSec;
          p.y += p.vy * dtSec;
          if (p.x < -2) p.x = width + 2;
          else if (p.x > width + 2) p.x = -2;
          if (p.y < -2) p.y = height + 2;
          else if (p.y > height + 2) p.y = -2;
        }
        const twinkle = 0.45 + 0.55 * Math.sin(timeSec * p.speed + p.phase);
        const alpha = Math.min(0.95, p.baseAlpha * twinkle + 0.14);
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    resize();
    drawFrame(0.5, 0);

    if (reduceMotion) {
      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => {
        resize();
        drawFrame(0.5, 0);
      }) : null;
      ro?.observe(container);
      return () => ro?.disconnect();
    }

    let rafId: number | null = null;
    let lastDrawMs = 0;
    let stopped = false;

    const tick = (nowMs: number) => {
      if (stopped || document.visibilityState === 'hidden') {
        rafId = null;
        return;
      }
      if (nowMs - lastDrawMs >= FRAME_INTERVAL_MS) {
        const dtSec = lastDrawMs > 0 ? Math.min(0.08, (nowMs - lastDrawMs) / 1000) : 0.033;
        lastDrawMs = nowMs;
        drawFrame(nowMs / 1000, dtSec);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (stopped || rafId !== null || document.visibilityState === 'hidden') return;
      lastDrawMs = 0;
      rafId = window.requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else {
        startLoop();
      }
    };

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => {
      resize();
      drawFrame(performance.now() / 1000, 0);
    }) : null;
    ro?.observe(container);
    document.addEventListener('visibilitychange', onVisibility);
    startLoop();

    return () => {
      stopped = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const backdropStyle: React.CSSProperties =
    accent === 'emerald'
      ? {
          backgroundImage:
            'radial-gradient(ellipse 68% 78% at 18% 24%, rgba(167, 243, 208, 0.72), transparent 68%),' +
            'radial-gradient(ellipse 62% 72% at 84% 26%, rgba(186, 230, 253, 0.68), transparent 68%),' +
            'radial-gradient(ellipse 65% 65% at 48% 82%, rgba(254, 215, 170, 0.45), transparent 70%),' +
            'linear-gradient(135deg, #D9E5EC 0%, #C8D9DE 50%, #D9CFCB 100%)',
        }
      : {
          backgroundImage:
            'radial-gradient(ellipse 68% 78% at 20% 24%, rgba(186, 230, 253, 0.76), transparent 68%),' +
            'radial-gradient(ellipse 62% 72% at 82% 28%, rgba(252, 207, 202, 0.56), transparent 68%),' +
            'radial-gradient(ellipse 65% 65% at 52% 84%, rgba(203, 213, 225, 0.72), transparent 70%),' +
            'linear-gradient(135deg, #D5DFE9 0%, #C9D3DC 50%, #D8CFD1 100%)',
        };

  return (
    <div
      ref={containerRef}
      data-testid="spoiler-dot-veil"
      aria-label={label}
      className={`relative w-full ${heightClass} rounded-3xl border border-[#E2E8F0] overflow-hidden flex items-center justify-center select-none`}
      style={backdropStyle}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 w-full h-full"
      />
      <div className="relative z-10 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/85 border border-[#E2E8F0] shadow-[0_4px_14px_rgba(15,23,42,0.08)]">
        <Lock className="w-3.5 h-3.5 text-[#475569]" strokeWidth={2} />
        <span className="text-[12px] font-semibold text-[#334155] tracking-[-0.01em]">
          {label}
        </span>
      </div>
    </div>
  );
}
