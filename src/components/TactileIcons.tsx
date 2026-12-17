import React from 'react';
import { TargetTrack } from '../types/ielts';

export function Headphones25DIcon({ className = 'w-5 h-5', muted = false }: { className?: string; muted?: boolean }) {
  const main = muted ? '#AFAFAF' : '#FFFFFF';
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M4 13V11.5C4 7.08172 7.58172 3.5 12 3.5C16.4183 3.5 20 7.08172 20 11.5V13"
        stroke={main}
        strokeWidth="2.35"
        strokeLinecap="round"
      />
      <rect x="3" y="12" width="4.2" height="7.5" rx="2.1" fill={main} />
      <rect x="16.8" y="12" width="4.2" height="7.5" rx="2.1" fill={main} />
    </svg>
  );
}

export function Book25DIcon({ className = 'w-5 h-5', muted = false }: { className?: string; muted?: boolean }) {
  const strokeColor = muted ? '#AFAFAF' : '#FFFFFF';
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M2.5 6.5C2.5 5.4 3.4 4.5 4.5 4.5H9.5C10.9 4.5 12 5.6 12 7V19.5C12 18.4 10.9 17.5 9.5 17.5H4.5C3.4 17.5 2.5 16.6 2.5 15.5V6.5Z"
        stroke={strokeColor}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M21.5 6.5C21.5 5.4 20.6 4.5 19.5 4.5H14.5C13.1 4.5 12 5.6 12 7V19.5C12 18.4 13.1 17.5 14.5 17.5H19.5C20.6 17.5 21.5 16.6 21.5 15.5V6.5Z"
        stroke={strokeColor}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M6 9.5H9M6 13H9M15 9.5H18M15 13H18"
        stroke={strokeColor}
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function PenNib25DIcon({ className = 'w-5 h-5', muted = false }: { className?: string; muted?: boolean }) {
  const main = muted ? '#AFAFAF' : '#FFFFFF';
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M14.5 3.8L20.2 9.5L9.8 19.9L4 20.5L4.6 14.7L14.5 3.8Z"
        fill={main}
      />
      <path d="M12.5 5.8L18.2 11.5" stroke="#A55EEA" strokeWidth="2.1" strokeLinecap="round" />
    </svg>
  );
}

export function Mic25DIcon({ className = 'w-5 h-5', muted = false }: { className?: string; muted?: boolean }) {
  const main = muted ? '#AFAFAF' : '#FFFFFF';
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect x="8.5" y="3" width="7" height="11" rx="3.5" fill={main} />
      <path
        d="M5.5 11C5.5 14.5899 8.41015 17.5 12 17.5C15.5899 17.5 18.5 14.5899 18.5 11"
        stroke={main}
        strokeWidth="2.25"
        strokeLinecap="round"
      />
      <path d="M12 17.5V20.5M8.5 20.5H15.5" stroke={main} strokeWidth="2.25" strokeLinecap="round" />
    </svg>
  );
}

export function Chest25DIcon({ unlocked = false, className = 'w-12 h-12' }: { unlocked?: boolean; className?: string }) {
  const box = unlocked ? '#FFC800' : '#CFCFCF';
  const lid = unlocked ? '#FFD93B' : '#E2E2E2';
  const trim = unlocked ? '#B97800' : '#9E9E9E';
  return (
    <svg viewBox="0 0 56 56" fill="none" className={className} aria-hidden="true">
      <rect x="7" y="23" width="42" height="24" rx="6" fill={box} />
      <path d="M7 21C7 14.9249 11.9249 10 18 10H38C44.0751 10 49 14.9249 49 21V25H7V21Z" fill={lid} />
      <rect x="7" y="23" width="42" height="4" fill={trim} />
      <rect x="15" y="10" width="5" height="37" fill={trim} opacity="0.32" />
      <rect x="36" y="10" width="5" height="37" fill={trim} opacity="0.32" />
      <circle cx="28" cy="26" r="5" fill="#FFFFFF" stroke={trim} strokeWidth="2.5" />
    </svg>
  );
}

export function GuidebookIcon({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
      <rect x="4" y="3" width="20" height="22" rx="4" fill="#FFFFFF" />
      <path d="M9 9H19M9 14H19M9 19H15" stroke="#0F7DB8" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

export function Flame25DIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12.7 2.2C12.7 2.2 18.2 6.3 18.2 11.6C18.2 12.5 18 13.3 17.6 14C18.7 13.1 19.4 11.9 19.6 10.4C21 12.1 21.5 14.1 21 16.2C20.2 19.8 16.8 22.2 12.6 22.2C7.7 22.2 4 18.7 4 14.1C4 10.5 6.5 7.7 8.8 5.7C10.5 4.2 12.1 2.9 12.7 2.2Z"
        fill="#FF9600"
      />
      <path
        d="M12.4 10.8C12.4 10.8 15.5 13.2 15.5 16C15.5 17.9 14 19.4 12 19.4C10 19.4 8.5 17.9 8.5 16C8.5 13.9 10.6 12.2 12.4 10.8Z"
        fill="#FFC800"
      />
    </svg>
  );
}

export function Bolt25DIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M13.8 2L5.5 13.2H11.4L9.8 22L18.8 10.4H12.8L13.8 2Z"
        fill="#FF5C8D"
        stroke="#D9386A"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function TargetFlagIcon({ track, className = 'w-6 h-4' }: { track: TargetTrack; className?: string }) {
  if (track === 'fr-tcf') {
    return (
      <svg viewBox="0 0 30 22" className={className} aria-hidden="true">
        <rect width="30" height="22" rx="4" fill="#FFFFFF" />
        <rect width="10" height="22" rx="2" fill="#1CB0F6" />
        <rect x="20" width="10" height="22" rx="2" fill="#FF4B4B" />
      </svg>
    );
  }
  if (track === 'es-dele') {
    return (
      <svg viewBox="0 0 30 22" className={className} aria-hidden="true">
        <rect width="30" height="22" rx="4" fill="#FFC800" />
        <rect width="30" height="6" rx="2" fill="#FF4B4B" />
        <rect y="16" width="30" height="6" rx="2" fill="#FF4B4B" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 30 22" className={className} aria-hidden="true">
      <rect width="30" height="22" rx="4" fill="#1899D6" />
      <path d="M0 0L30 22M30 0L0 22" stroke="#FFFFFF" strokeWidth="4" />
      <path d="M15 0V22M0 11H30" stroke="#FFFFFF" strokeWidth="6" />
      <path d="M15 0V22M0 11H30" stroke="#FF4B4B" strokeWidth="3.5" />
    </svg>
  );
}

export function NavLearn25DIcon({ className = 'w-[26px] h-[26px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <path d="M5 14.5L16 5L27 14.5V26C27 27.1 26.1 28 25 28H7C5.9 28 5 27.1 5 26V14.5Z" fill="#FFC800" />
      <path d="M3 15L16 4L29 15" stroke="#FF4B4B" strokeWidth="3.8" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="12" y="17" width="8" height="11" rx="2.5" fill="#1CB0F6" />
      <circle cx="17.8" cy="22.5" r="1.2" fill="#FFFFFF" />
    </svg>
  );
}

export function NavSpeak25DIcon({ className = 'w-[26px] h-[26px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <rect x="11" y="4" width="10" height="15" rx="5" fill="#FF5C8D" />
      <rect x="13.5" y="7" width="2.5" height="6" rx="1.25" fill="#FFC2D6" />
      <path d="M7.5 14.5C7.5 19.2 11.3 23 16 23C20.7 23 24.5 19.2 24.5 14.5" stroke="#D9386A" strokeWidth="3" strokeLinecap="round" />
      <path d="M16 23V27.5M11.5 27.5H20.5" stroke="#D9386A" strokeWidth="3" strokeLinecap="round" />
      <path d="M4.5 11.5C3.6 13.4 3.6 15.6 4.5 17.5M27.5 11.5C28.4 13.4 28.4 15.6 27.5 17.5" stroke="#1CB0F6" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

export function NavVocab25DIcon({ className = 'w-[26px] h-[26px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <rect x="4" y="6" width="12" height="20" rx="3" fill="#58CC02" />
      <rect x="16" y="6" width="12" height="20" rx="3" fill="#89E219" />
      <path d="M7.5 11.5H12.5M7.5 16H12.5" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M19.5 11.5H24.5M19.5 16H24.5" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="22" cy="21" r="2.3" fill="#FFC800" />
    </svg>
  );
}

export function NavRadar25DIcon({ className = 'w-[26px] h-[26px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <circle cx="16" cy="16" r="12.5" fill="#CE82FF" stroke="#A55EEA" strokeWidth="2" />
      <circle cx="16" cy="16" r="8" fill="#FFFFFF" />
      <path d="M16 8.5L19.5 16L16 14.4L12.5 16L16 8.5Z" fill="#FF5C8D" />
      <path d="M16 23.5L12.5 16L16 17.6L19.5 16L16 23.5Z" fill="#1CB0F6" />
      <circle cx="16" cy="16" r="2.2" fill="#FFC800" />
    </svg>
  );
}

export function NavProfile25DIcon({ className = 'w-[26px] h-[26px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <circle cx="16" cy="16" r="12.5" fill="#1CB0F6" stroke="#1899D6" strokeWidth="1.5" />
      <circle cx="16" cy="11.8" r="4.5" fill="#FFC800" />
      <path d="M8.5 24.5C9.8 20.4 12.6 18.4 16 18.4C19.4 18.4 22.2 20.4 23.5 24.5" stroke="#FFFFFF" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  );
}

const CONFETTI_COLORS = ['#1CB0F6', '#58CC02', '#FFC800', '#FF5C8D', '#CE82FF'];

export function ConfettiBurst({ active }: { active: boolean }) {
  if (!active) return null;
  const pieces = Array.from({ length: 18 }, (_, i) => ({
    id: i,
    left: `${8 + ((i * 19) % 84)}%`,
    delay: `${(i % 5) * 45}ms`,
    color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    size: i % 2 === 0 ? 'w-2.5 h-2.5 rounded-sm' : 'w-2 h-3.5 rounded-full',
  }));
  return (
    <div className="pointer-events-none fixed inset-x-0 top-12 z-50 h-44 overflow-hidden" aria-hidden="true">
      {pieces.map((p) => (
        <span
          key={p.id}
          className={`confetti-piece absolute top-0 ${p.size}`}
          style={{
            left: p.left,
            backgroundColor: p.color,
            animationDelay: p.delay,
          }}
        />
      ))}
    </div>
  );
}
