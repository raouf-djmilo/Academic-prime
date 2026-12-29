// Lazy-Loaded Global Audio Mini-Player Bar (v44.1 — MP3 audio ONLY)
// - Mounted in App.tsx strictly when a podcast track becomes active (0 bytes before first Play)
// - Positioned cleanly above BottomNav (58px + 14px + 8px gap = 80px + safe-area)
// - Flat clean surface (no blur filters, no neon borders, no emojis) with Blue Sky progress rail
import React, { useSyncExternalStore } from 'react';
import { Headphones, Pause, Play, X } from 'lucide-react';
import { haptics } from '../services/tgServerless';
import { getGlobalAudioPlayer } from '../services/globalAudioPlayer';

interface GlobalMiniPlayerProps {
  onOpenLibrary: () => void;
}

export function GlobalMiniPlayer({ onOpenLibrary }: GlobalMiniPlayerProps) {
  const player = getGlobalAudioPlayer();
  const snap = useSyncExternalStore(player.subscribe, player.getSnapshot, player.getSnapshot);

  if (!snap.isVisible || !snap.activeTrack) return null;

  const pct =
    snap.duration > 0 ? Math.min(100, Math.max(0, (snap.currentTime / snap.duration) * 100)) : 0;

  return (
    <div
      role="region"
      aria-label="Audio podcast mini-player"
      className="fixed left-1/2 -translate-x-1/2 z-40 w-[calc(100%-24px)] max-w-lg"
      style={{ bottom: 'calc(80px + env(safe-area-inset-bottom, 0px))' }}
    >
      <div className="relative rounded-2xl bg-white border border-slate-200 shadow-[0_6px_18px_rgba(15,23,42,0.10)] overflow-hidden h-[56px]">
        {/* Thin Blue Sky Progress Rail */}
        <div className="absolute top-0 left-0 right-0 h-[2.5px] bg-slate-100">
          <div
            className="h-full transition-[width] duration-200"
            style={{
              width: `${pct}%`,
              background: 'linear-gradient(90deg, #0EA5E9 0%, #0284C7 100%)',
            }}
          />
        </div>

        <div className="h-full px-2.5 flex items-center justify-between gap-1.5 pt-[2px]">
          {/* Audio Icon + Track Info (tapping opens Courses -> Free Media) */}
          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              onOpenLibrary();
            }}
            className="flex items-center gap-2 min-w-0 flex-1 text-left outline-none focus:outline-none focus-visible:outline-none"
            aria-label={`Open ${snap.activeTrack.title} in Free Media`}
          >
            <div className="w-8 h-8 rounded-xl bg-sky-50 border border-sky-200 text-[#0284C7] flex items-center justify-center shrink-0">
              <Headphones className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="text-[11.5px] font-black text-[#0F172A] truncate">
                {snap.activeTrack.title}
              </p>
              <p className="text-[10px] font-semibold text-slate-500 truncate">
                {snap.error
                  ? snap.error
                  : snap.isBuffering
                  ? 'Buffering...'
                  : snap.activeTrack.showTitle}
              </p>
            </div>
          </button>

          {/* Compact 375px-safe Controls: Play/Pause | +15s | Speed | Close */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                haptics.tap('light');
                player.togglePlay();
              }}
              aria-label={snap.isPlaying ? 'Pause podcast' : 'Play podcast'}
              className="w-8 h-8 rounded-xl text-white flex items-center justify-center shrink-0 active:scale-95 transition-transform outline-none focus:outline-none focus-visible:outline-none"
              style={{
                background: 'linear-gradient(135deg, #0EA5E9 0%, #0284C7 100%)',
              }}
            >
              {snap.isPlaying ? (
                <Pause className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                haptics.tap('light');
                player.skipSeconds(15);
              }}
              aria-label="Skip forward 15 seconds"
              className="h-8 px-1.5 rounded-lg bg-slate-100 border border-slate-200 text-[10px] font-black text-slate-700 num-tabular shrink-0 active:scale-95 transition-transform outline-none focus:outline-none focus-visible:outline-none"
            >
              +15s
            </button>

            <button
              type="button"
              onClick={() => {
                haptics.select();
                player.cyclePlaybackRate();
              }}
              aria-label={`Playback speed ${snap.playbackRate}x`}
              className="h-8 px-1.5 rounded-lg bg-slate-100 border border-slate-200 text-[10px] font-black text-[#0284C7] num-tabular shrink-0 active:scale-95 transition-transform outline-none focus:outline-none focus-visible:outline-none"
            >
              {snap.playbackRate}x
            </button>

            <button
              type="button"
              onClick={() => {
                haptics.tap('light');
                player.close();
              }}
              aria-label="Close mini-player"
              className="w-7 h-7 rounded-full text-slate-400 hover:text-slate-600 flex items-center justify-center shrink-0 active:scale-95 outline-none focus:outline-none focus-visible:outline-none"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
