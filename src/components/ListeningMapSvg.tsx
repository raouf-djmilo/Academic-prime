import React, { useId, useState } from 'react';
import { haptics } from '../services/tgServerless';

interface ListeningMapSvgProps {
  selectedPin: string | null;
  correctPin?: string;
  showFeedback?: boolean;
  disabled?: boolean;
  onSelectPin: (pin: string) => void;
}

interface PinNode {
  id: 'A' | 'B' | 'C' | 'D';
  x: number;
  y: number;
  label: string;
}

// Landmarks anchored directly to unit-7 ("Harbour Park Map Guide") audio transcript:
// - Step through Main Gate heading north -> covered bike rack immediately on left (A)
// - Continue straight past Stone Fountain -> turn east toward River Path -> new café at far eastern corner overlooking water (B)
// - Bike repair workshop tucked behind Ticket Office near Southern Car Park (C)
// - Decoy pin in north-west lawn opposite the fountain (D)
const MAP_PINS: PinNode[] = [
  { id: 'A', x: 102, y: 150, label: 'Pin A: west of Main Gate' },
  { id: 'B', x: 306, y: 58, label: 'Pin B: far eastern corner by the river' },
  { id: 'C', x: 244, y: 150, label: 'Pin C: behind Ticket Office' },
  { id: 'D', x: 92, y: 58, label: 'Pin D: north-west lawn' },
];

export function ListeningMapSvg({
  selectedPin,
  correctPin,
  showFeedback = false,
  disabled = false,
  onSelectPin,
}: ListeningMapSvgProps) {
  const uid = useId().replace(/:/g, '');
  const [ripple, setRipple] = useState<{ pin: string; seq: number } | null>(null);

  return (
    <div className="rounded-2xl bg-white border-2 border-[#E2E8F0] p-2.5 space-y-1.5">
      <div className="flex items-center justify-between px-1">
        <span className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#64748B]">
          Harbour Park Map
        </span>
        <span className="text-[10px] font-bold text-[#94A3B8]">
          Tap pin A–D
        </span>
      </div>

      <svg
        viewBox="0 0 360 220"
        className="w-full h-auto rounded-xl bg-[#F4F8F2] border border-[#DCE7D7] block select-none"
        role="group"
        aria-label="Interactive Harbour Park map with clickable pins A, B, C, and D"
      >
        <defs>
          <linearGradient id={`pin-def-${uid}`} x1="0" y1="-16" x2="0" y2="14" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#E2E8F0" />
          </linearGradient>
          <linearGradient id={`pin-sel-${uid}`} x1="0" y1="-16" x2="0" y2="14" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="100%" stopColor="#0284C7" />
          </linearGradient>
          <linearGradient id={`pin-ok-${uid}`} x1="0" y1="-16" x2="0" y2="14" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#86EFAC" />
            <stop offset="100%" stopColor="#16A34A" />
          </linearGradient>
          <linearGradient id={`pin-err-${uid}`} x1="0" y1="-16" x2="0" y2="14" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FDA4AF" />
            <stop offset="100%" stopColor="#E11D48" />
          </linearGradient>
        </defs>

        {/* Park lawn soft patches */}
        <rect x="0" y="0" width="360" height="220" fill="#F4F8F2" />
        <rect x="18" y="34" width="112" height="62" rx="14" fill="#E6F2DF" />
        <rect x="206" y="106" width="136" height="60" rx="14" fill="#E6F2DF" />

        {/* River along north / north-east waterfront */}
        <path
          d="M0 24 Q95 16 185 26 T360 22 L360 0 L0 0 Z"
          fill="#BAE6FD"
        />
        <path
          d="M0 24 Q95 16 185 26 T360 22"
          fill="none"
          stroke="#7DD3FC"
          strokeWidth="2"
        />
        <text
          x="180"
          y="15"
          textAnchor="middle"
          fontSize="9"
          fontWeight="800"
          fill="#0369A1"
          letterSpacing="2"
        >
          RIVER
        </text>

        {/* Walking paths: Main Gate -> North past Stone Fountain -> East River Path */}
        <path
          d="M158 182 L158 46"
          stroke="#FFFFFF"
          strokeWidth="18"
          strokeLinecap="round"
        />
        <path
          d="M158 46 L332 46"
          stroke="#FFFFFF"
          strokeWidth="16"
          strokeLinecap="round"
        />
        <path
          d="M158 150 L216 150"
          stroke="#FFFFFF"
          strokeWidth="10"
          strokeLinecap="round"
        />
        <path
          d="M158 182 L158 46 L332 46"
          fill="none"
          stroke="#CBD5E1"
          strokeWidth="1.25"
          strokeDasharray="4 4"
        />
        <text
          x="246"
          y="40"
          textAnchor="middle"
          fontSize="7.5"
          fontWeight="700"
          fill="#64748B"
        >
          River Path
        </text>

        {/* Stone Fountain landmark (center plaza) */}
        <circle cx="158" cy="100" r="18" fill="#E0F2FE" stroke="#7DD3FC" strokeWidth="2" />
        <circle cx="158" cy="100" r="8" fill="#FFFFFF" stroke="#38BDF8" strokeWidth="1.5" />
        <text
          x="158"
          y="128"
          textAnchor="middle"
          fontSize="7.5"
          fontWeight="800"
          fill="#334155"
        >
          Stone Fountain
        </text>

        {/* Main Gate (South center entrance) */}
        <rect x="130" y="176" width="56" height="14" rx="4" fill="#334155" />
        <text
          x="158"
          y="186"
          textAnchor="middle"
          fontSize="7.5"
          fontWeight="800"
          fill="#FFFFFF"
        >
          Main Gate
        </text>

        {/* Ticket Office (just inside bottom-right near Southern Car Park) */}
        <rect x="218" y="162" width="54" height="20" rx="5" fill="#FEF3C7" stroke="#F59E0B" strokeWidth="1.5" />
        <text
          x="245"
          y="175"
          textAnchor="middle"
          fontSize="7.2"
          fontWeight="800"
          fill="#92400E"
        >
          Ticket Office
        </text>

        {/* Southern Car Park strip */}
        <rect x="196" y="190" width="144" height="22" rx="6" fill="#E2E8F0" stroke="#94A3B8" strokeWidth="1.2" />
        <text
          x="268"
          y="204"
          textAnchor="middle"
          fontSize="8"
          fontWeight="800"
          fill="#475569"
        >
          Southern Car Park
        </text>

        {/* North Compass Badge */}
        <g transform="translate(328, 130)">
          <ellipse cx="0" cy="14" rx="10" ry="2.2" fill="rgba(15,23,42,0.14)" />
          <circle cx="0" cy="0" r="14" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.4" />
          <path d="M0 -8 L4 4 L0 1.5 L-4 4 Z" fill="#0F172A" />
          <text x="0" y="11" textAnchor="middle" fontSize="6.5" fontWeight="900" fill="#475569">
            N
          </text>
        </g>

        {/* Entry arrow heading north */}
        <path
          d="M158 206 L158 193"
          stroke="#0284C7"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <path
          d="M154 197 L158 192 L162 197"
          fill="none"
          stroke="#0284C7"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Interactive 3D-shaded Glossy Pins A, B, C, D */}
        {MAP_PINS.map((pin) => {
          const isPicked = selectedPin === pin.id;
          const isRight = showFeedback && correctPin === pin.id;
          const isWrong = showFeedback && isPicked && correctPin !== pin.id;

          const gradId = isRight
            ? `pin-ok-${uid}`
            : isWrong
            ? `pin-err-${uid}`
            : isPicked
            ? `pin-sel-${uid}`
            : `pin-def-${uid}`;
          const rippleColor = isRight
            ? '#22C55E'
            : isWrong
            ? '#F43F5E'
            : '#0EA5E9';
          const stroke = isRight
            ? '#15803D'
            : isWrong
            ? '#BE123C'
            : isPicked
            ? '#0369A1'
            : '#475569';
          const textFill = isRight || isWrong || isPicked ? '#FFFFFF' : '#0F172A';
          const isRippling = ripple?.pin === pin.id;

          return (
            <g
              key={pin.id}
              transform={`translate(${pin.x}, ${pin.y})`}
              role="button"
              tabIndex={disabled ? -1 : 0}
              aria-label={pin.label}
              aria-pressed={isPicked}
              className={disabled ? 'cursor-default' : 'cursor-pointer'}
              onClick={() => {
                if (disabled) return;
                haptics.select();
                setRipple({ pin: pin.id, seq: Date.now() });
                onSelectPin(pin.id);
              }}
              onKeyDown={(e) => {
                if (disabled) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  haptics.select();
                  setRipple({ pin: pin.id, seq: Date.now() });
                  onSelectPin(pin.id);
                }
              }}
            >
              {/* Concentric tap ripple ring */}
              {isRippling && (
                <circle
                  key={ripple.seq}
                  cx="0"
                  cy="-2"
                  r="15"
                  fill={rippleColor}
                  className="map-pin-ripple pointer-events-none"
                />
              )}

              {/* Subtle contact shadow for 3D depth */}
              <ellipse cx="0" cy="14" rx="10" ry="2.8" fill="rgba(15,23,42,0.22)" />

              {/* Persistent soft focus halo when selected or revealed */}
              {(isPicked || isRight) && (
                <circle cx="0" cy="-2" r="19" fill={rippleColor} opacity="0.20" />
              )}

              {/* Sculpted 3D pin body */}
              <circle
                cx="0"
                cy="-2"
                r="14.5"
                fill={`url(#${gradId})`}
                stroke={stroke}
                strokeWidth="2"
              />

              {/* Curved top-left specular gloss arc */}
              <path
                d="M-8.5 -8.5 A 11.5 11.5 0 0 1 2 -12.5"
                fill="none"
                stroke="#FFFFFF"
                strokeOpacity={isRight || isWrong || isPicked ? 0.58 : 0.92}
                strokeWidth="2"
                strokeLinecap="round"
                pointerEvents="none"
              />

              <text
                y="2.5"
                textAnchor="middle"
                fontSize="12.5"
                fontWeight="900"
                fill={textFill}
                pointerEvents="none"
              >
                {pin.id}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
