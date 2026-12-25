// High-DPI Liquid Glass Identity Emblem for VoxDuel (Revision 27)
// Pure SVG (< 2 KB, 0ms instant load, Retina-crisp on iPhone).
// Visualizes two opposing sound waves: Asker (#0EA5E9 sky) vs Answerer (#10B981 emerald)
// colliding around a luminous center duel spark.
import React from 'react';

interface VoxDuelEmblemProps {
  className?: string;
}

export function VoxDuelEmblem({ className = 'w-16 h-16' }: VoxDuelEmblemProps) {
  return (
    <div
      className={`relative rounded-2xl bg-gradient-to-br from-white via-[#F0F9FF] to-[#ECFDF5] border border-white shadow-[0_8px_24px_rgba(14,165,233,0.16),inset_0_1px_0_rgba(255,255,255,0.95)] ring-1 ring-slate-900/5 flex items-center justify-center overflow-hidden ${className}`}
      aria-hidden="true"
    >
      {/* Subtle diagonal glass sheen */}
      <div
        className="pointer-events-none absolute -top-4 -left-4 w-12 h-12 rounded-full bg-white/70 blur-md"
      />
      <svg
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full relative z-10"
      >
        <defs>
          <linearGradient id="vdSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="100%" stopColor="#0284C7" />
          </linearGradient>
          <linearGradient id="vdEmerald" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#34D399" />
            <stop offset="100%" stopColor="#059669" />
          </linearGradient>
          <radialGradient id="vdSpark" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="55%" stopColor="#BAE6FD" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Left Wave — Asker (Sky #0EA5E9) */}
        <rect x="9" y="25" width="4.2" height="14" rx="2.1" fill="url(#vdSky)" opacity="0.55" />
        <rect x="15.5" y="19" width="4.4" height="26" rx="2.2" fill="url(#vdSky)" opacity="0.82" />
        <rect x="22.2" y="13" width="4.6" height="38" rx="2.3" fill="url(#vdSky)" />

        {/* Center Collision Halo + Luminous Duel Core */}
        <circle cx="32" cy="32" r="10.5" fill="url(#vdSpark)" />
        <circle cx="32" cy="32" r="3.4" fill="#FFFFFF" stroke="#0EA5E9" strokeWidth="1.2" />
        <path
          d="M32 22.5V26M32 38V41.5"
          stroke="#0284C7"
          strokeWidth="1.6"
          strokeLinecap="round"
          opacity="0.5"
        />

        {/* Right Wave — Answerer (Emerald #10B981) */}
        <rect x="37.2" y="13" width="4.6" height="38" rx="2.3" fill="url(#vdEmerald)" />
        <rect x="44.1" y="19" width="4.4" height="26" rx="2.2" fill="url(#vdEmerald)" opacity="0.82" />
        <rect x="50.8" y="25" width="4.2" height="14" rx="2.1" fill="url(#vdEmerald)" opacity="0.55" />
      </svg>
    </div>
  );
}
