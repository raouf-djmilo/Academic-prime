// EchoArena Final Match Podium View (1st–4th standings, weak words save, rematch/exit)
import React, { useState } from 'react';
import { BookmarkPlus, RotateCcw, Trophy } from 'lucide-react';
import type { EchoPlayerState } from './types';

interface EchoFinishViewProps {
  players: EchoPlayerState[];
  currentUserId: string;
  totalRounds: number;
  missedWords: string[];
  onSaveMissedWords: (words: string[]) => number;
  onRematch?: () => void;
  onExit: () => void;
}

export function EchoFinishView({
  players,
  currentUserId,
  totalRounds,
  missedWords,
  onSaveMissedWords,
  onRematch,
  onExit,
}: EchoFinishViewProps) {
  const [savedCount, setSavedCount] = useState<number | null>(null);
  const ranked = [...players].sort((a, b) => b.totalScore - a.totalScore);
  const winner = ranked[0];
  const iWon = winner?.userId === currentUserId;
  const uniqueMissed = Array.from(new Set(missedWords.map((w) => w.toLowerCase()))).slice(0, 8);

  return (
    <section className="rounded-3xl bg-white border border-[#E2E8F0] p-5 space-y-4">
      <div className="text-center space-y-1.5">
        <div className="w-14 h-14 rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] mx-auto flex items-center justify-center">
          <Trophy className="w-8 h-8 text-[#D97706]" strokeWidth={2} />
        </div>
        <h2 className="text-[22px] font-bold text-[#0F172A] tracking-tight">
          {ranked.length <= 1
            ? 'Session Complete'
            : iWon
            ? 'First Place'
            : 'Match Complete'}
        </h2>
        <p className="text-[12.5px] font-medium text-[#64748B]">
          {totalRounds} {totalRounds === 1 ? 'round' : 'rounds'} completed
          {winner ? ` · Top score ${winner.totalScore} pts` : ''}
        </p>
      </div>

      {/* Final Standings */}
      <div className="divide-y divide-[#F1F5F9] rounded-2xl border border-[#E2E8F0] overflow-hidden">
        {ranked.map((p, idx) => {
          const isMe = p.userId === currentUserId;
          const avg =
            totalRounds > 0 ? Math.round(p.totalScore / totalRounds) : 0;
          return (
            <div
              key={p.userId}
              className={`px-4 py-3 flex items-center justify-between gap-3 ${
                isMe ? 'bg-[#F0FDFA]' : 'bg-white'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-6 text-[13px] font-bold text-[#475569] num-tabular shrink-0">
                  #{idx + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-[#0F172A] truncate">
                    {isMe ? 'You' : p.displayName}
                  </p>
                  <p className="text-[11px] text-[#64748B] num-tabular">
                    Avg {avg} pts / round
                  </p>
                </div>
              </div>
              <span className="text-[17px] font-bold text-[#0F172A] num-tabular shrink-0">
                {p.totalScore}
              </span>
            </div>
          );
        })}
      </div>

      {uniqueMissed.length > 0 && (
        <button
          type="button"
          disabled={savedCount !== null}
          onClick={() => {
            if (savedCount !== null) return;
            setSavedCount(onSaveMissedWords(uniqueMissed));
          }}
          className="w-full h-11 rounded-2xl bg-[#F0FDFA] border border-[#99F6E4] text-[#0F766E] text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5"
        >
          <BookmarkPlus className="w-4 h-4" strokeWidth={2} />
          <span>
            {savedCount !== null
              ? `Saved ${savedCount} words to review`
              : `Save ${uniqueMissed.length} focus words`}
          </span>
        </button>
      )}

      <div className="grid grid-cols-2 gap-2.5 pt-1">
        <button
          type="button"
          onClick={onExit}
          className="h-12 rounded-2xl bg-[#F1F5F9] border border-[#E2E8F0] text-[#334155] text-[13px] font-semibold"
        >
          Done
        </button>
        {onRematch && (
          <button
            type="button"
            onClick={onRematch}
            className="tactile-25d tactile-25d-interactive h-12 rounded-2xl bg-[#0D9488] border-[#0F766E] text-white text-[13px] font-black uppercase tracking-wide inline-flex items-center justify-center gap-1.5"
            style={{ ['--lip-color' as string]: '#0F766E' }}
          >
            <RotateCcw className="w-4 h-4" strokeWidth={2.2} />
            <span>Play Again</span>
          </button>
        )}
      </div>
    </section>
  );
}
