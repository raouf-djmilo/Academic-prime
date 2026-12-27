// Compact 2–4 Player Live Status Strip for EchoArena (390×844 Luminous Slate)
import React from 'react';
import { Check, Headphones, Loader2, Mic, MinusCircle } from 'lucide-react';
import { PlayerAvatar } from '../../ui/PlayerAvatar';
import type { EchoPlayerLiveStatus, EchoPlayerState } from './types';

interface PlayerStripProps {
  players: EchoPlayerState[];
  currentUserId: string;
}

function getStatusMeta(status: EchoPlayerLiveStatus, lastScore: number | null) {
  switch (status) {
    case 'listening':
      return { label: 'Listening', color: 'text-[#0284C7]', Icon: Headphones };
    case 'speaking':
      return { label: 'Speaking', color: 'text-[#0D9488]', Icon: Mic };
    case 'uploading':
    case 'auditing':
      return { label: 'Scoring', color: 'text-[#64748B]', Icon: Loader2 };
    case 'done':
      return {
        label: lastScore !== null ? `${lastScore} pts` : 'Done',
        color: 'text-[#0F766E]',
        Icon: Check,
      };
    case 'missed':
      return { label: 'Missed', color: 'text-[#B91C1C]', Icon: MinusCircle };
    case 'preloading':
      return { label: 'Ready', color: 'text-[#475569]', Icon: null };
    default:
      return { label: 'Waiting', color: 'text-[#64748B]', Icon: null };
  }
}

export function PlayerStrip({ players, currentUserId }: PlayerStripProps) {
  const cols =
    players.length <= 1
      ? 'grid-cols-1'
      : players.length === 2
      ? 'grid-cols-2'
      : players.length === 3
      ? 'grid-cols-3'
      : 'grid-cols-4';

  return (
    <section
      aria-label="Players in room"
      className={`rounded-2xl bg-white border border-[#E2E8F0] px-2 py-2 grid ${cols} gap-1.5`}
    >
      {players.map((p) => {
        const isMe = p.userId === currentUserId;
        const meta = getStatusMeta(p.liveStatus, p.lastRoundScore);
        const StatusIcon = meta.Icon;
        return (
          <div
            key={p.userId}
            className={`min-w-0 flex flex-col items-center text-center gap-0.5 rounded-xl px-1 py-1 ${
              isMe ? 'bg-[#F0FDFA]' : 'bg-transparent'
            }`}
          >
            <PlayerAvatar
              userId={p.userId}
              displayName={p.displayName}
              avatarUrl={p.avatarUrl}
              decorationUrl={p.decorationUrl}
              isOnline={p.connected}
              presenceStatus={p.connected ? 'in_room' : 'offline'}
              size="sm"
            />
            <p className="text-[11px] font-semibold text-[#0F172A] truncate w-full leading-tight">
              {isMe ? 'You' : p.displayName.split(' ')[0]}
            </p>
            <div className={`inline-flex items-center gap-0.5 text-[10px] font-semibold num-tabular ${meta.color}`}>
              {StatusIcon && (
                <StatusIcon
                  className={`w-2.5 h-2.5 shrink-0 ${p.liveStatus === 'auditing' || p.liveStatus === 'uploading' ? 'animate-spin' : ''}`}
                  strokeWidth={2.3}
                />
              )}
              <span className="truncate">{meta.label}</span>
            </div>
            <p className="text-[9.5px] font-medium text-[#64748B] num-tabular leading-none">
              {p.totalScore} total
            </p>
          </div>
        );
      })}
    </section>
  );
}
