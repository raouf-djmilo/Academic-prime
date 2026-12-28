// Compact 1–4 Player Live Status Strip for EchoArena
// Exact visual parity with RoomLobbyView seat cards: 1px hairline borders, calm #FFFFFF / #F0FDFA tint,
// proportional framed Avatar (NO Profile Banner here, NO 3D borders, NO clipping).
import React from 'react';
import { Check, Headphones, Loader2, Mic, MinusCircle } from 'lucide-react';
import { PlayerAvatar } from '../../ui/PlayerAvatar';
import type { EchoPlayerActivity, EchoPlayerLiveStatus, EchoPlayerState } from './types';

interface PlayerStripProps {
  players: EchoPlayerState[];
  currentUserId: string;
}

function getStatusMeta(
  status: EchoPlayerLiveStatus,
  lastScore: number | null,
  activity?: EchoPlayerActivity
) {
  if (activity === 'listening_again') {
    return { label: 'Replay', color: 'text-[#0284C7]', Icon: Headphones, spin: false };
  }
  if (activity === 'recording') {
    return { label: 'Speaking', color: 'text-[#0F766E]', Icon: Mic, spin: false };
  }
  if (activity === 'grading') {
    return { label: 'Scoring', color: 'text-[#0F766E]', Icon: null, dotCls: 'bg-[#0F8B7D]', spin: false };
  }
  if (activity === 'submitted' && status !== 'done' && status !== 'missed') {
    return { label: 'Submitted', color: 'text-[#059669]', Icon: Check, spin: false };
  }
  switch (status) {
    case 'listening':
      return { label: 'Listening', color: 'text-[#0284C7]', Icon: Headphones, spin: false };
    case 'speaking':
      return { label: 'Speaking', color: 'text-[#0F766E]', Icon: Mic, spin: false };
    case 'uploading':
    case 'auditing':
      return { label: 'Scoring', color: 'text-[#0F766E]', Icon: null, dotCls: 'bg-[#0F8B7D]', spin: false };
    case 'done':
      return {
        label: lastScore !== null ? `${lastScore} pts` : 'Done',
        color: 'text-[#059669]',
        Icon: Check,
        spin: false,
      };
    case 'missed':
      return { label: 'Missed', color: 'text-[#B91C1C]', Icon: MinusCircle, spin: false };
    case 'preloading':
      return { label: 'Ready', color: 'text-[#0F766E]', Icon: null, spin: false };
    default:
      return { label: 'Waiting', color: 'text-[#64748B]', Icon: null, spin: false };
  }
}

export function PlayerStrip({ players, currentUserId }: PlayerStripProps) {
  // 1P Solo: sleek single horizontal card (~60px tall, clean 0 pts text on right)
  if (players.length <= 1) {
    const p = players[0];
    if (!p) return null;
    const meta = getStatusMeta(p.liveStatus, p.lastRoundScore, p.activity);
    const StatusIcon = meta.Icon;
    return (
      <section
        aria-label="Current player"
        className="rounded-2xl bg-white border border-slate-200/80 px-3.5 py-2 flex items-center justify-between gap-3 shrink-0 overflow-visible"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-12 h-12 flex items-center justify-center shrink-0 overflow-visible">
            <PlayerAvatar
              userId={p.userId}
              displayName={p.displayName}
              avatarUrl={p.avatarUrl}
              decorationUrl={p.decorationUrl}
              isOnline={p.connected}
              presenceStatus={p.connected ? 'in_room' : 'offline'}
              size="sm"
            />
          </div>
          <div className="min-w-0 space-y-0.5">
            <p className="text-[13px] font-bold text-[#0F172A] truncate leading-tight">
              You
            </p>
            <div className={`inline-flex items-center gap-1.5 text-[11px] font-semibold num-tabular ${meta.color}`}>
              {meta.dotCls ? (
                <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dotCls}`} aria-hidden="true" />
              ) : StatusIcon ? (
                <StatusIcon
                  className={`w-3 h-3 shrink-0 ${meta.spin ? 'animate-spin' : ''}`}
                  strokeWidth={2.2}
                />
              ) : null}
              <span className="truncate">{meta.label}</span>
            </div>
          </div>
        </div>
        <p className="text-[12.5px] font-bold text-[#475569] num-tabular shrink-0">
          {p.totalScore} <span className="text-[11px] font-medium text-[#94A3B8]">pts</span>
        </p>
      </section>
    );
  }

  // 2P / 3P / 4P: compact horizontal seat cards matching RoomLobbyView (2P=1 row, 3P=2+1 centered, 4P=2x2)
  const isCompactGrid = players.length >= 3;
  const avatarSize = isCompactGrid ? 'xs' : 'sm';
  const avatarBoxCls = isCompactGrid ? 'w-10 h-10' : 'w-11 h-11';

  return (
    <section
      aria-label="Players in room"
      className="grid grid-cols-2 gap-2 shrink-0 overflow-visible"
    >
      {players.map((p, idx) => {
        const isMe = p.userId === currentUserId;
        const isThirdOdd = players.length === 3 && idx === 2;
        const meta = getStatusMeta(p.liveStatus, p.lastRoundScore, p.activity);
        const StatusIcon = meta.Icon;
        return (
          <div
            key={p.userId}
            className={`min-w-0 rounded-2xl border flex items-center justify-between gap-2 overflow-visible ${
              isCompactGrid ? 'px-2.5 py-1.5' : 'px-2.5 py-2'
            } ${
              isMe
                ? 'bg-teal-50/60 border-teal-200'
                : 'bg-white border-slate-200/80'
            } ${isThirdOdd ? 'col-span-2 w-[calc(50%-4px)] mx-auto' : ''}`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className={`${avatarBoxCls} flex items-center justify-center shrink-0 overflow-visible`}>
                <PlayerAvatar
                  userId={p.userId}
                  displayName={p.displayName}
                  avatarUrl={p.avatarUrl}
                  decorationUrl={p.decorationUrl}
                  isOnline={p.connected}
                  presenceStatus={p.connected ? 'in_room' : 'offline'}
                  size={avatarSize}
                />
              </div>
              <div className="min-w-0 space-y-0.5">
                <p
                  className={`${
                    isCompactGrid ? 'text-[11.5px]' : 'text-[12px]'
                  } font-bold text-[#0F172A] truncate leading-tight`}
                >
                  {isMe ? 'You' : p.displayName.split(' ')[0]}
                </p>
                <div
                  className={`inline-flex items-center gap-1 text-[10px] font-semibold num-tabular leading-tight ${meta.color}`}
                >
                  {meta.dotCls ? (
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dotCls}`} aria-hidden="true" />
                  ) : StatusIcon ? (
                    <StatusIcon
                      className={`w-2.5 h-2.5 shrink-0 ${meta.spin ? 'animate-spin' : ''}`}
                      strokeWidth={2.2}
                    />
                  ) : null}
                  <span className="truncate">{meta.label}</span>
                </div>
              </div>
            </div>
            <p
              className={`${
                isCompactGrid ? 'text-[10.5px]' : 'text-[11.5px]'
              } font-semibold text-[#64748B] num-tabular shrink-0`}
            >
              {p.totalScore}
              <span className="text-[9.5px] font-normal text-[#94A3B8] ml-0.5">pts</span>
            </p>
          </div>
        );
      })}
    </section>
  );
}
