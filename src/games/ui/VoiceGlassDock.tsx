// True iOS Liquid Glass Floating Voice Dock (Revision 20B)
// Houses the 120 FPS ReactiveMicIcon (local voice simulator), live center status + Open/PTT toggle,
// and ReactiveSpeakerIcon (3-arc remote voice simulator).
import React from 'react';
import { haptics } from '../../services/tgServerless';
import { useVoiceSession } from '../voice/VoiceSessionProvider';
import { resolveVoiceDiagnosticBadge } from '../voice/voiceMath';
import { ReactiveMicIcon, ReactiveSpeakerIcon } from './ReactiveVoiceIcons';

interface VoiceGlassDockProps {
  peerNames?: Record<string, string>;
}

export function VoiceGlassDock({ peerNames = {} }: VoiceGlassDockProps) {
  const { snapshot, peerCount, setMode, setPttPressed, toggleSpeakerMuted, unlockAudio, retryConnection } =
    useVoiceSession();
  const isMicOpen = snapshot.mode === 'open';
  const isPttMode = snapshot.mode === 'ptt';
  const isMicMuted = snapshot.mode === 'muted';
  const isConnected = snapshot.connectionState === 'connected';
  const isConnecting = snapshot.connectionState === 'connecting';
  const hasLinkedPeer = snapshot.peerConnectedCount > 0;
  const isLocalPreview = snapshot.signalingMode === 'local';

  const badge = resolveVoiceDiagnosticBadge({
    connectionState: snapshot.connectionState,
    signalingMode: snapshot.signalingMode,
    peerCount,
    peerConnectedCount: snapshot.peerConnectedCount,
    iceState: snapshot.diagnostics.iceState,
    signalOk: snapshot.diagnostics.signalOk,
    signalError: snapshot.diagnostics.signalError,
    hasTurnConfigured: snapshot.diagnostics.hasTurnConfigured,
  });

  const speakingPeerEntry = Object.values(snapshot.remotePeers).find((p) => p.isSpeaking);
  const speakingName = speakingPeerEntry
    ? peerNames[speakingPeerEntry.userId] || 'Friend'
    : null;

  const statusText = isConnecting
    ? 'Linking...'
    : snapshot.connectionState === 'permission_denied'
    ? 'Mic blocked'
    : snapshot.connectionState === 'unsupported'
    ? 'No mic'
    : snapshot.connectionState === 'reconnecting'
    ? 'Reconnecting'
    : speakingName
    ? speakingName
    : snapshot.localSpeaking
    ? 'You'
    : hasLinkedPeer
    ? snapshot.rttMs !== null
      ? `${snapshot.rttMs} ms`
      : 'Audio linked'
    : isConnected
    ? isLocalPreview
      ? 'Mic local'
      : 'Voice ready'
    : 'Voice off';

  const handleMicTap = () => {
    unlockAudio();
    haptics.tap('light');
    if (isMicMuted) {
      setMode('open');
    } else {
      setMode('muted');
    }
  };

  return (
    <div className="px-4 pb-safe pt-2 shrink-0 pointer-events-none">
      <div className="max-w-lg mx-auto flex flex-col items-center gap-1.5 pointer-events-auto">
        {badge.visible && (
          <div
            role="status"
            className={`px-3 py-1 rounded-full border text-[10.5px] font-extrabold inline-flex items-center gap-2 max-w-full ${
              badge.tone === 'error'
                ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                : badge.tone === 'warning'
                ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                : 'bg-[#F0F9FF] border-[#BAE6FD] text-[#0369A1]'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                badge.tone === 'error'
                  ? 'bg-[#EF4444]'
                  : badge.tone === 'warning'
                  ? 'bg-[#F59E0B]'
                  : 'bg-[#0EA5E9] animate-pulse'
              }`}
            />
            <span className="truncate">
              {badge.label}
              {badge.detail ? ` · ${badge.detail}` : ''}
            </span>
            {badge.canRetry && (
              <button
                type="button"
                onClick={() => {
                  haptics.tap('light');
                  retryConnection();
                }}
                className="underline font-black shrink-0"
              >
                Retry
              </button>
            )}
          </div>
        )}


        <div
          className="relative w-full px-2.5 py-2 rounded-full flex items-center justify-between gap-2 border border-white/80 shadow-[0_14px_34px_rgba(15,23,42,0.14),inset_0_1px_0_rgba(255,255,255,0.95)]"
          style={{
            background:
              'linear-gradient(180deg, rgba(255,255,255,0.78) 0%, rgba(241,245,249,0.62) 100%)',
            backdropFilter: 'blur(20px) saturate(180%)',
            WebkitBackdropFilter: 'blur(20px) saturate(180%)',
          }}
        >
          {/* Left: ReactiveMicIcon simulator + crisp status */}
          <div className="relative z-10 flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleMicTap}
              className={`h-10 pl-2.5 pr-3.5 rounded-full text-xs font-black inline-flex items-center gap-1.5 liquid-glass-press border ${
                isMicOpen
                  ? 'bg-[#ECFDF5] text-[#0F766E] border-[#A7F3D0]'
                  : isPttMode
                  ? 'bg-[#F0F9FF] text-[#0369A1] border-[#BAE6FD]'
                  : 'bg-white/90 text-[#334155] border-[#E2E8F0]'
              }`}
              aria-label={isMicMuted ? 'Turn microphone on' : 'Mute microphone'}
            >
              <ReactiveMicIcon muted={isMicMuted} isLive={isMicOpen || snapshot.pttPressed} className="w-[18px] h-[18px]" />
              <span>{isMicOpen ? 'Live' : isPttMode ? 'PTT' : 'Mic'}</span>
            </button>

            {isPttMode && (
              <button
                type="button"
                onPointerDown={() => {
                  haptics.tap('light');
                  setPttPressed(true);
                }}
                onPointerUp={() => setPttPressed(false)}
                onPointerLeave={() => setPttPressed(false)}
                onPointerCancel={() => setPttPressed(false)}
                className={`h-10 px-3.5 rounded-full text-[11px] font-black select-none touch-none border transition-colors ${
                  snapshot.pttPressed
                    ? 'bg-[#10B981] text-white border-[#059669]'
                    : 'bg-white text-[#0284C7] border-[#7DD3FC]'
                }`}
              >
                {snapshot.pttPressed ? 'On Air' : 'Hold'}
              </button>
            )}
          </div>

          {/* Center: Live status + compact Open / PTT toggle when connected */}
          <div className="relative z-10 min-w-0 flex items-center justify-center gap-2 flex-1">
            {isConnected && !isPttMode ? (
              <button
                type="button"
                onClick={() => {
                  haptics.select();
                  setMode('ptt');
                }}
                className="h-7 px-2.5 rounded-full bg-white/75 border border-white text-[10px] font-extrabold text-[#475569] hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0 hidden min-[370px]:inline-flex items-center"
              >
                Switch to PTT
              </button>
            ) : isConnected && isPttMode ? (
              <button
                type="button"
                onClick={() => {
                  haptics.select();
                  setMode('open');
                }}
                className="h-7 px-2.5 rounded-full bg-white/75 border border-white text-[10px] font-extrabold text-[#0284C7] whitespace-nowrap shrink-0 hidden min-[370px]:inline-flex items-center"
              >
                Open Mic
              </button>
            ) : null}

            <div className="min-w-0 flex items-center gap-1.5 px-2.5 h-8 rounded-full bg-white/65 border border-white/90">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  speakingName || snapshot.localSpeaking
                    ? 'bg-[#10B981]'
                    : isConnected
                    ? 'bg-[#0EA5E9]'
                    : snapshot.connectionState === 'permission_denied' ||
                      snapshot.connectionState === 'error'
                    ? 'bg-[#EF4444]'
                    : 'bg-[#94A3B8]'
                }`}
              />
              <span className="text-[11px] font-extrabold text-[#334155] truncate num-tabular">
                {statusText}
              </span>
            </div>
          </div>

          {/* Right: 3-arc ReactiveSpeakerIcon simulator (Mute/Unmute incoming sound) */}
          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              toggleSpeakerMuted();
            }}
            className={`relative z-10 h-10 w-10 rounded-full flex items-center justify-center liquid-glass-press shrink-0 border ${
              snapshot.speakerMuted
                ? 'bg-[#FEF2F2] border-[#FECACA]'
                : 'bg-white/90 border-[#E2E8F0]'
            }`}
            aria-label={snapshot.speakerMuted ? 'Unmute speaker' : 'Mute speaker'}
          >
            <ReactiveSpeakerIcon muted={snapshot.speakerMuted} className="w-[19px] h-[19px]" />
          </button>
        </div>
      </div>
    </div>
  );
}
