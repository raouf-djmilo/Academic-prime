// EchoArena Single Central Stage Card (100% Audio-Only -> The Reveal + PODIUM + Play #1 Clip)
// Luminous Slate 390×844: flat #FFFFFF hairline cards, Live RMS DOM-ref bars, 3 blocks in PODIUM,
// ZERO backdrop-blur, ZERO emojis.
import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Headphones,
  Loader2,
  Mic,
  Play,
  RotateCcw,
  Square,
  Trophy,
  Volume2,
  WifiOff,
} from 'lucide-react';
import { computeRevealWordStates } from './scoring';
import { resolveEffectiveBundleAssets } from '../../core/cardThemes';
import { EchoProfileBannerRow } from './EchoProfileBannerRow';
import { PlayerAvatar } from '../../ui/PlayerAvatar';
import type {
  EchoAlignedWord,
  EchoBand,
  EchoClip,
  EchoDifficulty,
  EchoErrorCategory,
  EchoPhase,
  EchoPlayerActivity,
  EchoPlayerState,
  EchoRoundPlayerResult,
} from './types';

function ProgressBar({
  percent,
  color = 'bg-[#0F8B7D]',
  track = 'bg-slate-100',
  pulse = false,
}: {
  percent: number;
  color?: string;
  track?: string;
  pulse?: boolean;
}) {
  const safePct = Math.max(0, Math.min(100, percent));
  return (
    <div className={`h-2 w-full rounded-full ${track} overflow-hidden`}>
      <div
        className={`h-full rounded-full transition-all duration-300 ${color} ${
          pulse ? 'animate-pulse' : ''
        }`}
        style={{ width: `${safePct}%` }}
      />
    </div>
  );
}

function getActivityBadge(p: EchoPlayerState): { label: string; cls: string; spin?: boolean } {
  const act: EchoPlayerActivity | undefined = p.activity;
  if (act === 'submitted' || p.liveStatus === 'done' || p.liveStatus === 'missed') {
    return {
      label: 'Submitted',
      cls: 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]',
    };
  }
  if (act === 'grading' || p.liveStatus === 'auditing' || p.liveStatus === 'uploading') {
    return {
      label: 'Grading...',
      cls: 'bg-[#F8FAFC] border-slate-200 text-[#475569]',
      spin: true,
    };
  }
  if (act === 'listening_again') {
    return {
      label: 'Listening Again',
      cls: 'bg-[#F0F9FF] border-[#BAE6FD] text-[#0369A1]',
    };
  }
  return {
    label: 'Speaking...',
    cls: 'bg-teal-50 border-teal-200 text-[#0F766E]',
  };
}

const ERROR_CATEGORY_LABEL: Record<EchoErrorCategory, string> = {
  ending: 'Ending',
  consonant: 'Consonant',
  vowel: 'Vowel',
  stress: 'Stress',
  listening: 'Listening',
};

function getBandBadgeClass(band?: EchoBand): string {
  if (band === 'native_like' || band === 'clear') {
    return 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]';
  }
  if (band === 'understandable') {
    return 'bg-[#F0FDFA] border-[#99F6E4] text-[#0F766E]';
  }
  if (band === 'needs_clarity') {
    return 'bg-[#FFFBEB] border-[#FCD34D] text-[#B45309]';
  }
  return 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]';
}

function getAxisBarColor(val: number, ungraded: boolean): string {
  if (ungraded) return 'bg-[#E2E8F0]';
  if (val >= 80) return 'bg-[#10B981]';
  if (val >= 55) return 'bg-[#F59E0B]';
  return 'bg-[#EF4444]';
}

interface EchoStageViewProps {
  phase: EchoPhase;
  roundIndex: number;
  totalRounds: number;
  clip: EchoClip;
  difficulty: EchoDifficulty;
  secondsLeft: number;
  listenProgressPct: number;
  focusCountdownSec?: number;
  focusCountdownTotalSec?: number;
  audioError: string | null;
  autoplayBlocked?: boolean;
  waitingForPlayers?: { connected: number; expected: number } | null;
  socketConnected: boolean;
  isInitialConnecting?: boolean;
  socketErrorCode?: string | null;
  isGuardGap: boolean;
  isRecording: boolean;
  isStartingMic: boolean;
  isSubmitting: boolean;
  recordingElapsedSec: number;
  maxRecordSec: number;
  micError: string | null;
  freeListenAgainAvailable: boolean;
  penaltyReplayAvailable: boolean;
  replayUsed: boolean;
  isReplaying: boolean;
  rmsBarRefs: React.MutableRefObject<Array<HTMLSpanElement | null>>;
  players?: EchoPlayerState[];
  preloadAckIds?: string[];
  localClipReady?: boolean;
  mySubmittedCurrentRound?: boolean;
  gradedCount: number;
  totalActiveCount: number;
  referenceText: string | null;
  roundResults: EchoRoundPlayerResult[];
  currentUserId: string;
  podiumReadyIds: string[];
  topClipAvailable: boolean;
  winnerClipUserId?: string;
  canPlayTopClip: boolean;
  playingNative: boolean;
  myVoiceAvailable?: boolean;
  playingMyVoice?: boolean;
  playingTopClip: boolean;
  myLastAudit?: {
    heardText?: string;
    detectedLang?: string;
    asrEngine?: 'whisper' | 'gemini-blind' | 'local-gate';
    rejectReason?: 'no_speech' | 'non_english' | 'off_topic';
    phonemeNote?: string;
    band?: EchoBand;
    bandLabel?: string;
    alignment?: EchoAlignedWord[];
    topErrorCategory?: EchoErrorCategory | null;
    coachSummary?: string;
  } | null;
  onRetryAudio: () => void;
  onListenAgainFree: () => void;
  onTriggerPenaltyReplay: () => void;
  onStopSpeakingEarly: () => void;
  onTapToSpeak: () => void;
  onPlayNativeClip: () => void;
  onPlayMyVoice?: () => void;
  onPlayTopClip: () => void;
  onPodiumReady: () => void;
  onNextRoundNow?: () => void;
  isSoloMode: boolean;
}

const WAVE_BARS = [0.35, 0.72, 0.52, 0.96, 0.64, 0.88, 0.42, 0.78, 0.58, 0.9, 0.48, 0.68];
const RMS_BAR_COUNT = 12;

export function EchoStageView({
  phase,
  roundIndex,
  totalRounds,
  clip,
  difficulty,
  secondsLeft,
  listenProgressPct,
  focusCountdownSec = 0,
  focusCountdownTotalSec = 5,
  audioError,
  autoplayBlocked = false,
  waitingForPlayers = null,
  socketConnected,
  isInitialConnecting = false,
  socketErrorCode = null,
  isGuardGap,
  isRecording,
  isStartingMic,
  isSubmitting,
  recordingElapsedSec,
  maxRecordSec,
  micError,
  freeListenAgainAvailable,
  penaltyReplayAvailable,
  replayUsed,
  isReplaying,
  rmsBarRefs,
  players = [],
  preloadAckIds = [],
  localClipReady = false,
  mySubmittedCurrentRound = false,
  gradedCount,
  totalActiveCount,
  referenceText,
  roundResults,
  currentUserId,
  podiumReadyIds,
  topClipAvailable,
  winnerClipUserId,
  canPlayTopClip,
  playingNative,
  myVoiceAvailable = false,
  playingMyVoice = false,
  playingTopClip,
  myLastAudit = null,
  onRetryAudio,
  onListenAgainFree,
  onTriggerPenaltyReplay,
  onStopSpeakingEarly,
  onTapToSpeak,
  onPlayNativeClip,
  onPlayMyVoice,
  onPlayTopClip,
  onPodiumReady,
  onNextRoundNow,
  isSoloMode,
}: EchoStageViewProps) {
  const [selectedWordKey, setSelectedWordKey] = useState<string | null>(null);
  const [auditElapsedMs, setAuditElapsedMs] = useState(0);

  useEffect(() => {
    if (phase !== 'AUDIT') {
      setAuditElapsedMs(0);
      return;
    }
    const startedAt = Date.now();
    setAuditElapsedMs(0);
    const timer = window.setInterval(() => {
      setAuditElapsedMs(Date.now() - startedAt);
    }, 150);
    return () => window.clearInterval(timer);
  }, [phase, roundIndex]);

  const auditElapsedSec = auditElapsedMs / 1000;
  const auditStepIndex = auditElapsedSec < 2.0 ? 0 : auditElapsedSec < 4.5 ? 1 : 2;
  const auditStepLabel =
    auditStepIndex === 0
      ? 'Step 1/3 · Listening to speech'
      : auditStepIndex === 1
      ? 'Step 2/3 · Checking word accuracy'
      : 'Step 3/3 · Scoring stress & rhythm';
  const smoothTimePct = Math.min(92, Math.round(14 + 78 * (1 - Math.exp(-auditElapsedSec / 2.6))));
  const squadDonePct =
    !isSoloMode && totalActiveCount > 0
      ? Math.round((gradedCount / Math.max(1, totalActiveCount)) * 100)
      : 0;
  const auditProgressPct = isSoloMode
    ? smoothTimePct
    : gradedCount >= Math.max(1, totalActiveCount)
    ? 100
    : Math.min(96, Math.max(smoothTimePct, squadDonePct));
  const myResult = roundResults.find((r) => r.userId === currentUserId) || null;
  const amIPodiumReady = podiumReadyIds.includes(currentUserId);
  const amIWinner = !isSoloMode && Boolean(winnerClipUserId && winnerClipUserId === currentUserId);
  const topWinner = !isSoloMode && roundResults.length > 0 ? roundResults[0] : null;
  const hasRoundMvp = Boolean(
    topWinner && topWinner.score > 0 && topWinner.axesGraded !== false && topWinner.status !== 'missed'
  );
  const amIRoundMvp = Boolean(hasRoundMvp && topWinner && topWinner.userId === currentUserId);
  const showHearWinner = !isSoloMode && !amIWinner && !amIRoundMvp && topClipAvailable && canPlayTopClip;
  const showWaitingForSquad =
    !isSoloMode && phase === 'SPEAK' && (mySubmittedCurrentRound || isSubmitting);
  const showMyVoice = Boolean(myVoiceAvailable && onPlayMyVoice);
  const playerMap = new Map(players.map((p) => [p.userId, p]));
  // Single source of truth so Preparing Audio header X/N ALWAYS matches Audio Ready badges below
  const isPlayerPreloadReady = (p: EchoPlayerState): boolean =>
    preloadAckIds.includes(p.userId) ||
    Boolean(p.preloadReady) ||
    (p.userId === currentUserId && localClipReady);
  const preloadReadyCount = players.filter(isPlayerPreloadReady).length;
  const heardTextDisplay = String(
    myLastAudit?.heardText ?? myResult?.heardText ?? myResult?.transcript ?? ''
  ).trim();
  const rejectReasonDisplay = myLastAudit?.rejectReason ?? myResult?.rejectReason;
  const detectedLangDisplay = myLastAudit?.detectedLang ?? myResult?.detectedLang;
  const isGradedRound = Boolean(myResult && myResult.axesGraded !== false && myResult.status !== 'missed');
  const alignmentRows = isGradedRound
    ? myLastAudit?.alignment || myResult?.alignment || []
    : [];
  const bandValue = myLastAudit?.band ?? myResult?.band;
  const bandLabelValue = myLastAudit?.bandLabel ?? myResult?.bandLabel;
  const coachSummaryValue = String(
    myLastAudit?.coachSummary ?? myResult?.coachSummary ?? ''
  ).trim();
  const maxAutoDiffRows = isSoloMode ? 3 : 2;
  const errorPairs = alignmentRows.filter(
    (w) => w.status === 'near_miss' || w.status === 'missed'
  );
  const visibleErrorPairs = errorPairs.slice(0, maxAutoDiffRows);
  const rejectBadgeLabel =
    rejectReasonDisplay === 'non_english'
      ? `Non-English${detectedLangDisplay ? ` (${detectedLangDisplay})` : ''}`
      : rejectReasonDisplay === 'off_topic'
      ? 'Off-topic'
      : rejectReasonDisplay === 'no_speech'
      ? 'No clear speech'
      : null;

  const phaseTitle =
    phase === 'PRELOAD'
      ? 'Preparing Audio'
      : phase === 'LISTEN'
      ? focusCountdownSec > 0
        ? 'Get Ready'
        : 'Listen Carefully'
      : phase === 'SPEAK'
      ? showWaitingForSquad
        ? 'Waiting for Squad'
        : isSubmitting
        ? 'Sending Clip'
        : isReplaying
        ? 'Playing Clip'
        : isRecording
        ? 'Speak Now'
        : isGuardGap || isStartingMic
        ? 'Opening Mic'
        : 'Your Turn'
      : phase === 'AUDIT'
      ? 'Auditing'
      : 'Round Results';

  const accentLabel = clip.accent === 'UK' ? 'UK Accent' : 'US Accent';
  const diffLabel = difficulty === 'pro' ? 'Pro · 1.25x' : 'Normal';
  const phraseToReveal = referenceText || '';
  const revealWords =
    phase === 'PODIUM' && phraseToReveal
      ? computeRevealWordStates(
          phraseToReveal,
          heardTextDisplay || myResult?.transcript || '',
          myResult?.missedWords || []
        )
      : [];
  const tipLookup = new Map<string, string>(
    (myResult?.wordTips || []).map((t) => [t.word.toLowerCase().replace(/[^a-z'-]/g, ''), t.tip])
  );
  const selectedAligned = selectedWordKey
    ? alignmentRows.find(
        (w) => w.target.toLowerCase().replace(/[^a-z'-]/g, '') === selectedWordKey && w.status !== 'exact'
      ) || null
    : null;
  const activeTip = selectedWordKey
    ? selectedAligned?.tip || tipLookup.get(selectedWordKey) || 'Listen closely and repeat clearly.'
    : null;

  const canShowControlBeforeMic =
    phase === 'SPEAK' &&
    !showWaitingForSquad &&
    !isRecording &&
    !isStartingMic &&
    !isGuardGap &&
    !isReplaying &&
    !isSubmitting;

  return (
    <section
      className={`rounded-3xl bg-white border border-slate-200/80 p-3 flex flex-col gap-2 overflow-hidden ${
        phase === 'AUDIT' ? 'shrink-0' : 'flex-1 min-h-0'
      }`}
    >
      {/* Unboxed Quiet Header */}
      <div className="space-y-0.5 border-b border-slate-100 pb-1.5">
        <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#64748B] num-tabular">
          <span>
            Round {roundIndex} of {totalRounds} · L{clip.level}
          </span>
          {!(isSoloMode && (phase === 'PODIUM' || phase === 'SPEAK')) && (
            <span className="text-[#0F766E]">{Math.max(0, Math.ceil(secondsLeft))}s</span>
          )}
        </div>
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[18px] font-bold text-[#0F172A] tracking-tight leading-tight">
            {phaseTitle}
          </h2>
          {phase === 'PODIUM' && isGradedRound && myResult && (
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[15px] font-black text-[#0F172A] num-tabular">
                {myResult.score}
              </span>
              {bandLabelValue && (
                <span
                  className={`text-[10.5px] font-bold border rounded-full px-2 py-0.5 ${getBandBadgeClass(
                    bandValue
                  )}`}
                >
                  {bandLabelValue}
                </span>
              )}
            </div>
          )}
        </div>
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11.5px] font-medium text-[#64748B]">
            {accentLabel} · {diffLabel} · 100% Audio-Only
          </p>
          {!isSoloMode && !socketConnected && (
            isInitialConnecting ? (
              <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#64748B] bg-[#F8FAFC] border border-[#CBD5E1] rounded-full px-2 py-0.5 shrink-0">
                <Loader2 className="w-3 h-3 animate-spin" strokeWidth={2.2} />
                <span>Connecting...</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#B45309] bg-[#FFFBEB] border border-[#FCD34D] rounded-full px-2 py-0.5 shrink-0">
                <WifiOff className="w-3 h-3" strokeWidth={2.2} />
                <span>{socketErrorCode ? `Reconnecting (${socketErrorCode})` : 'Reconnecting...'}</span>
              </span>
            )
          )}
        </div>
      </div>

      {/* Central Phase Body (internal scroll protects bottom action bar on short viewports) */}
      <div
        className={`flex-1 min-h-0 overflow-y-auto flex flex-col gap-2 py-0.5 ${
          phase === 'PODIUM' || phase === 'PRELOAD' || phase === 'AUDIT' || showWaitingForSquad
            ? 'items-stretch justify-start text-left'
            : 'items-center justify-center text-center'
        }`}
      >
        {phase === 'PRELOAD' && (
          <div className="w-full space-y-2.5 py-0.5">
            {audioError ? (
              <div className="rounded-2xl bg-[#FEF2F2] border border-[#FECACA] p-4 text-center space-y-2.5">
                <div className="w-12 h-12 rounded-2xl bg-white border border-[#FECACA] mx-auto flex items-center justify-center text-[#B91C1C]">
                  <AlertCircle className="w-6 h-6" strokeWidth={2} />
                </div>
                <p className="text-[13px] font-semibold text-[#B91C1C] max-w-[260px] mx-auto">
                  {audioError}
                </p>
                <button
                  type="button"
                  onClick={onRetryAudio}
                  className="h-10 px-5 rounded-2xl bg-[#0F8B7D] text-white text-[13px] font-bold inline-flex items-center gap-1.5 active:scale-[0.98] transition-transform"
                >
                  <RotateCcw className="w-4 h-4" strokeWidth={2.2} />
                  <span>Retry</span>
                </button>
              </div>
            ) : (
              <>
                <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200/80 p-3.5 space-y-3">
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 ${
                        localClipReady
                          ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#059669]'
                          : 'bg-teal-50/60 border-teal-200 text-[#0F8B7D]'
                      }`}
                    >
                      {localClipReady ? (
                        <Check className="w-5 h-5" strokeWidth={2.4} />
                      ) : (
                        <Headphones className="w-5 h-5" strokeWidth={2} />
                      )}
                    </div>
                    <div className="min-w-0 space-y-0.5 flex-1">
                      <p className="text-[13.5px] font-bold text-[#0F172A] leading-tight">
                        {!isSoloMode && !socketConnected
                          ? socketErrorCode
                            ? `Reconnecting (${socketErrorCode})...`
                            : 'Connecting to squad room...'
                          : waitingForPlayers
                          ? `Waiting for players ${waitingForPlayers.connected}/${waitingForPlayers.expected}`
                          : localClipReady
                          ? 'Audio Locked & Ready'
                          : 'Preparing Audio Clip...'}
                      </p>
                      <p className="text-[11.5px] font-medium text-[#64748B] leading-snug">
                        {localClipReady
                          ? isSoloMode
                            ? 'Focus countdown starts next.'
                            : 'Synced with squad barrier (5s cap).'
                          : 'Listen first — text unlocks after you speak.'}
                      </p>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <ProgressBar
                      percent={
                        localClipReady
                          ? !isSoloMode && players.length > 0
                            ? Math.max(45, Math.round((preloadReadyCount / players.length) * 100))
                            : 100
                          : 38
                      }
                      color={localClipReady ? 'bg-[#10B981]' : 'bg-[#0F8B7D]'}
                      pulse={!localClipReady}
                    />
                    <div className="flex items-center justify-between text-[10.5px] font-medium text-[#64748B] num-tabular">
                      <span>{localClipReady ? 'Clip verified locally' : 'Caching audio clip'}</span>
                      {!isSoloMode && players.length > 0 && (
                        <span className="font-semibold text-[#0F766E]">
                          {preloadReadyCount}/{players.length} ready
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {!isSoloMode && players.length > 0 && (
                  <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200/80 p-2.5 space-y-2">
                    <div className="px-1 flex items-center justify-between">
                      <span className="text-[10.5px] font-bold uppercase tracking-wide text-[#64748B]">
                        Players Syncing
                      </span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-teal-50/70 border border-teal-200 text-[10.5px] font-semibold text-[#0F766E] num-tabular">
                        {preloadReadyCount}/{players.length} ready
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {players.map((p) => {
                        const isMe = p.userId === currentUserId;
                        const ready = isPlayerPreloadReady(p);
                        return (
                          <EchoProfileBannerRow
                            key={p.userId}
                            player={p}
                            isMe={isMe}
                            subLabel={ready ? 'Clip cached' : 'Loading clip...'}
                            trailing={
                              <span
                                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold shrink-0 ${
                                  ready
                                    ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
                                    : 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                                }`}
                              >
                                {!ready && <Loader2 className="w-3 h-3 animate-spin" strokeWidth={2.2} />}
                                <span>{ready ? 'Audio Ready' : 'Syncing...'}</span>
                              </span>
                            }
                          />
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {phase === 'LISTEN' && (
          <div className="w-full">
            {focusCountdownSec > 0 ? (
              <div className="rounded-2xl bg-teal-50/60 border border-teal-200 px-4 py-5 space-y-3 text-center">
                <div className="w-20 h-20 rounded-full bg-white border-[1.5px] border-[#0F8B7D] mx-auto flex items-center justify-center">
                  <span className="text-[38px] font-bold text-[#0F766E] num-tabular leading-none">
                    {focusCountdownSec}
                  </span>
                </div>
                <div className="space-y-0.5">
                  <p className="text-[14px] font-bold text-[#0F172A]">
                    Focus — Audio starts in {focusCountdownSec}s
                  </p>
                  <p className="text-[11.5px] font-medium text-[#0F766E]">
                    Listen carefully · Text unlocks after you speak
                  </p>
                </div>
                <div className="max-w-[200px] mx-auto">
                  <ProgressBar
                    percent={Math.max(
                      8,
                      Math.min(100, Math.round((focusCountdownSec / Math.max(1, focusCountdownTotalSec)) * 100))
                    )}
                    color="bg-[#0F8B7D]"
                    track="bg-teal-100"
                  />
                </div>
              </div>
            ) : autoplayBlocked ? (
              <div className="rounded-2xl bg-teal-50/60 border border-teal-200 px-4 py-5 space-y-3 text-center">
                <p className="text-[13px] font-medium text-[#0F766E]">
                  Your phone paused audio autoplay. Tap below to listen.
                </p>
                <button
                  type="button"
                  onClick={onRetryAudio}
                  className="h-11 px-5 rounded-2xl bg-[#0F8B7D] text-white text-[13px] font-bold inline-flex items-center gap-2 active:scale-[0.98] transition-transform"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>Tap to Play Audio</span>
                </button>
              </div>
            ) : audioError ? (
              <div className="rounded-2xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-4 space-y-2.5 text-center">
                <p className="text-[13px] font-semibold text-[#B91C1C]">{audioError}</p>
                <button
                  type="button"
                  onClick={onRetryAudio}
                  className="h-9 px-4 rounded-xl bg-[#DC2626] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 active:scale-[0.98] transition-transform"
                >
                  <RotateCcw className="w-3.5 h-3.5" strokeWidth={2.2} />
                  <span>Tap Retry</span>
                </button>
              </div>
            ) : (
              <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200/80 px-4 py-5 space-y-3">
                <div className="h-14 flex items-center justify-center gap-1.5" aria-hidden="true">
                  {WAVE_BARS.map((height, idx) => {
                    const active = listenProgressPct >= (idx / WAVE_BARS.length) * 100;
                    return (
                      <span
                        key={idx}
                        className={`w-1.5 rounded-full transition-opacity duration-200 ${
                          active ? 'bg-[#0F8B7D]' : 'bg-slate-300'
                        }`}
                        style={{
                          height: `${Math.round(height * 46)}px`,
                          opacity: active ? 1 : 0.45,
                        }}
                      />
                    );
                  })}
                </div>
                <div className="max-w-[210px] mx-auto">
                  <ProgressBar percent={listenProgressPct} color="bg-[#0F8B7D]" />
                </div>
                <div className="space-y-0.5">
                  <p className="text-[13.5px] font-semibold text-[#0F172A]">
                    Focus on rhythm, word endings, and stress.
                  </p>
                  <p className="text-[11.5px] font-medium text-[#64748B]">
                    Microphone locked during playback
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        {phase === 'SPEAK' && showWaitingForSquad && (
          <div className="w-full space-y-2.5 py-0.5">
            {/* Voice Submitted Card (NEVER spoils score before PODIUM!) */}
            <div className="rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] p-3.5 space-y-2.5">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-white border border-[#A7F3D0] flex items-center justify-center text-[#059669] shrink-0">
                  {isSubmitting ? (
                    <Loader2 className="w-5 h-5 animate-spin text-[#0F8B7D]" strokeWidth={2.2} />
                  ) : (
                    <Check className="w-5 h-5" strokeWidth={2.5} />
                  )}
                </div>
                <div className="min-w-0 space-y-0.5 flex-1">
                  <p className="text-[14px] font-bold text-[#065F46] leading-tight">
                    Voice Submitted
                  </p>
                  <p className="text-[11.5px] font-medium text-[#047857] leading-snug">
                    {isSubmitting
                      ? 'Voice locked — grading in background...'
                      : 'Score locked — waiting for squad'}
                  </p>
                </div>
              </div>
              <ProgressBar
                percent={isSubmitting ? 62 : 100}
                color={isSubmitting ? 'bg-[#0F8B7D]' : 'bg-[#10B981]'}
                track="bg-[#D1FAE5]"
                pulse={isSubmitting}
              />
            </div>

            {/* Live Squad Progress with Profile Banner Skins + Avatar Frames */}
            <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200/80 p-2.5 space-y-2">
              <div className="px-1 flex items-center justify-between">
                <span className="text-[10.5px] font-bold uppercase tracking-wide text-[#64748B]">
                  Squad Progress
                </span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-teal-50/70 border border-teal-200 text-[10.5px] font-semibold text-[#0F766E] num-tabular">
                  {Math.max(0, Math.ceil(secondsLeft))}s left
                </span>
              </div>
              <div className="space-y-1.5">
                {players.map((p) => {
                  const isMe = p.userId === currentUserId;
                  const badge = isMe
                    ? {
                        label: isSubmitting ? 'Grading...' : 'Submitted',
                        cls: isSubmitting
                          ? 'bg-[#F8FAFC] border-slate-200 text-[#475569]'
                          : 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]',
                        spin: isSubmitting,
                      }
                    : getActivityBadge(p);
                  const subText = isMe
                    ? isSubmitting
                      ? 'Analyzing your speech'
                      : 'Ready for reveal'
                    : badge.label === 'Submitted'
                    ? 'Ready for reveal'
                    : badge.label === 'Grading...'
                    ? 'Analyzing speech'
                    : badge.label === 'Listening Again'
                    ? 'Replaying native clip'
                    : 'Taking their turn';
                  return (
                    <EchoProfileBannerRow
                      key={p.userId}
                      player={p}
                      isMe={isMe}
                      subLabel={subText}
                      trailing={
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold shrink-0 ${badge.cls}`}
                        >
                          {badge.spin && <Loader2 className="w-3 h-3 animate-spin" strokeWidth={2.2} />}
                          <span>{badge.label}</span>
                        </span>
                      }
                    />
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {phase === 'SPEAK' && !showWaitingForSquad && (
          <div className="w-full rounded-2xl bg-[#F8FAFC] border border-slate-200/80 px-4 py-3.5 space-y-2.5">
            <p className="text-[12.5px] font-medium text-[#475569] max-w-[260px] mx-auto leading-snug">
              {isRecording
                ? 'Speak clearly — auto-stops smoothly after you finish.'
                : isSubmitting
                ? 'Preparing your pronunciation grade...'
                : 'Repeat when ready. Take your time and match the rhythm.'}
            </p>

            {/* Live RMS Bars (DOM-ref driven, overflow-hidden keeps bars cleanly inside frame) */}
            {isRecording ? (
              <div
                className="h-14 overflow-hidden rounded-2xl bg-teal-50/60 border border-teal-200 px-4 flex items-center justify-center gap-1.5"
                aria-label="Live microphone waveform"
              >
                {Array.from({ length: RMS_BAR_COUNT }).map((_, idx) => (
                  <span
                    key={idx}
                    ref={(el) => {
                      rmsBarRefs.current[idx] = el;
                    }}
                    className="w-1.5 rounded-full bg-[#0F8B7D] transition-[height,opacity] duration-75"
                    style={{ height: '10px', opacity: 0.4 }}
                  />
                ))}
              </div>
            ) : (
              <div
                className={`w-14 h-14 rounded-full border-[1.5px] mx-auto flex items-center justify-center ${
                  isReplaying
                    ? 'bg-teal-50/70 border-[#0F8B7D] text-[#0F8B7D]'
                    : isSubmitting || isGuardGap || isStartingMic
                    ? 'bg-white border-slate-200 text-[#64748B]'
                    : 'bg-teal-50/60 border-teal-300 text-[#0F8B7D]'
                }`}
              >
                {isReplaying ? (
                  <Volume2 className="w-6 h-6" strokeWidth={2} />
                ) : isSubmitting || isStartingMic || isGuardGap ? (
                  <Loader2 className="w-6 h-6 animate-spin" strokeWidth={2} />
                ) : (
                  <Mic className="w-6 h-6" strokeWidth={2} />
                )}
              </div>
            )}

            <div className="flex flex-col items-center gap-1.5">
              <span
                className={`inline-flex items-center px-3 py-0.5 rounded-full border text-[11.5px] font-semibold num-tabular ${
                  isRecording
                    ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
                    : isSubmitting
                    ? 'bg-slate-100 border-slate-200 text-[#475569]'
                    : 'bg-white border-slate-200/80 text-[#334155]'
                }`}
              >
                {isSubmitting
                  ? 'Submitting recording...'
                  : isReplaying
                  ? 'Playing clip...'
                  : isGuardGap || isStartingMic
                  ? 'Opening microphone...'
                  : isRecording
                  ? `Recording ${recordingElapsedSec.toFixed(1)}s / ${maxRecordSec}s`
                  : `Max recording: ${maxRecordSec}s`}
              </span>

              {replayUsed && !isSubmitting && (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#FFFBEB] border border-[#FDE68A] text-[10.5px] font-semibold text-[#B45309]">
                  1x Replay used (-5 pts · no speed bonus)
                </span>
              )}
            </div>

            {micError && !isSubmitting && (
              <p className="text-[11.5px] font-medium text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-xl px-3 py-1 max-w-[260px] mx-auto">
                {micError}
              </p>
            )}

            {/* User-controlled Listen Again (free in Normal R1-R2) or 1x Replay (-5 pts in R3-R6) */}
            {canShowControlBeforeMic && freeListenAgainAvailable && (
              <button
                type="button"
                onClick={onListenAgainFree}
                className="h-8 px-4 rounded-full bg-teal-50/70 border border-teal-200 text-[#0F766E] text-[12px] font-semibold inline-flex items-center gap-1.5 active:scale-[0.98] transition-transform"
              >
                <Volume2 className="w-3.5 h-3.5" strokeWidth={2.2} />
                <span>Listen Again (2/2)</span>
              </button>
            )}

            {canShowControlBeforeMic && !freeListenAgainAvailable && penaltyReplayAvailable && (
              <button
                type="button"
                onClick={onTriggerPenaltyReplay}
                className="h-8 px-4 rounded-full bg-[#FFFBEB] border border-[#FDE68A] text-[#B45309] text-[12px] font-semibold inline-flex items-center gap-1.5 active:scale-[0.98] transition-transform"
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={2.2} />
                <span>1x Replay (-5 pts)</span>
              </button>
            )}
          </div>
        )}

        {phase === 'AUDIT' && (
          <div className="w-full space-y-2.5 py-0.5">
            <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200/80 p-3.5 space-y-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-teal-50/70 border border-teal-200 flex items-center justify-center text-[#0F8B7D] shrink-0">
                  <Loader2 className="w-5 h-5 animate-spin" strokeWidth={2.2} />
                </div>
                <div className="min-w-0 space-y-0.5 flex-1">
                  <p className="text-[14px] font-bold text-[#0F172A] num-tabular leading-tight">
                    {isSoloMode
                      ? 'Grading Pronunciation...'
                      : `${gradedCount}/${Math.max(1, totalActiveCount)} graded...`}
                  </p>
                  <p className="text-[11.5px] font-medium text-[#64748B]">
                    Evaluating clarity, stress, and rhythm
                  </p>
                </div>
              </div>

              {/* Live Smooth Timeline with Step Status */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                  <span className="text-[#0F766E] truncate">{auditStepLabel}</span>
                  <span className="text-[#475569] num-tabular shrink-0">{auditProgressPct}%</span>
                </div>
                <ProgressBar percent={auditProgressPct} color="bg-[#0F8B7D]" />
              </div>

              {/* Real 3-Step Evaluation Checklist (non-clickable status rows) */}
              <div className="divide-y divide-slate-100 rounded-xl bg-white border border-slate-200/80 overflow-hidden">
                {[
                  'Audio & Speech Recognition',
                  'Word Alignment & Clarity',
                  'Stress & Rhythm Scoring',
                ].map((label, idx) => {
                  const isDone = idx < auditStepIndex || auditProgressPct >= 100;
                  const isActive = idx === auditStepIndex && !isDone;
                  return (
                    <div
                      key={label}
                      className={`px-3 py-2 flex items-center justify-between gap-2.5 text-[12px] ${
                        isActive ? 'bg-teal-50/40' : 'bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {isDone ? (
                          <span className="w-4 h-4 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[#059669] flex items-center justify-center shrink-0">
                            <Check className="w-2.5 h-2.5" strokeWidth={2.8} />
                          </span>
                        ) : isActive ? (
                          <span className="w-4 h-4 rounded-full bg-teal-50 border border-teal-300 flex items-center justify-center shrink-0">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#0F8B7D] animate-pulse" />
                          </span>
                        ) : (
                          <span className="w-4 h-4 rounded-full bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
                          </span>
                        )}
                        <span
                          className={`truncate ${
                            isDone
                              ? 'font-medium text-[#475569]'
                              : isActive
                              ? 'font-semibold text-[#0F172A]'
                              : 'font-normal text-[#94A3B8]'
                          }`}
                        >
                          {label}
                        </span>
                      </div>
                      <span
                        className={`text-[10px] font-semibold shrink-0 ${
                          isDone
                            ? 'text-[#059669]'
                            : isActive
                            ? 'text-[#0F766E]'
                            : 'text-[#CBD5E1]'
                        }`}
                      >
                        {isDone ? 'Done' : isActive ? 'Running' : 'Pending'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {!isSoloMode && players.length > 0 && (
              <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200/80 p-2.5 space-y-1.5 overflow-visible">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[10.5px] font-bold uppercase tracking-wide text-[#64748B]">
                    Grading Status
                  </span>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-teal-50/70 border border-teal-200 text-[10.5px] font-semibold text-[#0F766E] num-tabular">
                    {gradedCount}/{Math.max(1, totalActiveCount)} done
                  </span>
                </div>
                <div className="space-y-1.5 overflow-visible">
                  {players.map((p) => {
                    const isMe = p.userId === currentUserId;
                    const done =
                      p.activity === 'submitted' || p.liveStatus === 'done' || p.liveStatus === 'missed';
                    return (
                      <EchoProfileBannerRow
                        key={p.userId}
                        player={p}
                        isMe={isMe}
                        subLabel={done ? 'Score ready' : 'Analyzing speech'}
                        trailing={
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[10.5px] font-semibold ${
                              done
                                ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
                                : 'bg-white/95 border-slate-200 text-[#475569]'
                            }`}
                          >
                            {done ? 'Done' : 'Scoring'}
                          </span>
                        }
                      />
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {phase === 'PODIUM' && (
          <div className="w-full space-y-2.5 text-left">
            {/* Block 1: ROUND MVP Card (Profile Banner Skin + Avatar Frame, 1px hairline) */}
            {!isSoloMode && hasRoundMvp && topWinner && (() => {
              const winnerState = playerMap.get(topWinner.userId) || {
                userId: topWinner.userId,
                displayName: topWinner.displayName,
                avatarUrl: topWinner.avatarUrl,
                connected: true,
              };
              return (
                <EchoProfileBannerRow
                  player={winnerState}
                  isMe={amIRoundMvp}
                  compact={false}
                  defaultSurfaceCls="bg-[#FFFBEB] border-[#FDE68A]"
                  title={amIRoundMvp ? 'Top Score' : topWinner.displayName.split(' ')[0]}
                  subLabel={`+${topWinner.score} pts this round`}
                  titleAdornment={
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/95 border border-[#FDE68A] px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-[#92400E] shrink-0">
                      <Trophy className="w-2.5 h-2.5 text-[#D97706]" strokeWidth={2.3} />
                      <span>{amIRoundMvp ? 'You are MVP' : 'Round MVP'}</span>
                    </span>
                  }
                  trailing={
                    showHearWinner ? (
                      <button
                        type="button"
                        onClick={onPlayTopClip}
                        className="h-8 px-3 rounded-full bg-white/95 border border-slate-200/80 text-[#0F766E] text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 active:scale-[0.98] transition-transform"
                      >
                        <Volume2 className="w-3.5 h-3.5 shrink-0" strokeWidth={2.1} />
                        <span>{playingTopClip ? 'Playing...' : 'Hear MVP'}</span>
                      </button>
                    ) : undefined
                  }
                />
              );
            })()}

            {/* Block 2: Your Breakdown (The Reveal) */}
            <div className="rounded-2xl bg-white border border-slate-200/80 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-semibold text-[#64748B]">The Reveal</span>
                {myResult && isGradedRound && myResult.replayUsed && (
                  <span className="text-[10px] font-semibold text-[#B45309]">1x Replay (-5)</span>
                )}
              </div>

              {isGradedRound && alignmentRows.length > 0 ? (
                <p className="text-[15.5px] font-semibold leading-relaxed flex flex-wrap gap-x-1.5 gap-y-1">
                  {alignmentRows.map((tok, idx) => {
                    const key = tok.target.toLowerCase().replace(/[^a-z'-]/g, '');
                    if (tok.status === 'near_miss') {
                      const active = selectedWordKey === key;
                      return (
                        <button
                          key={`${key}-${idx}`}
                          type="button"
                          onClick={() => setSelectedWordKey(active ? null : key)}
                          className={`px-1.5 py-0.5 rounded-lg border text-[14px] font-semibold transition-colors ${
                            active
                              ? 'bg-[#FEF3C7] border-[#D97706] text-[#92400E]'
                              : 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                          }`}
                        >
                          {tok.target}
                        </button>
                      );
                    }
                    if (tok.status === 'missed') {
                      const active = selectedWordKey === key;
                      return (
                        <button
                          key={`${key}-${idx}`}
                          type="button"
                          onClick={() => setSelectedWordKey(active ? null : key)}
                          className={`text-[15px] font-semibold underline decoration-[#EF4444] decoration-2 underline-offset-4 ${
                            active ? 'text-[#991B1B] bg-[#FEF2F2] rounded px-1' : 'text-[#B91C1C]'
                          }`}
                        >
                          {tok.target}
                        </button>
                      );
                    }
                    return (
                      <span key={`${key}-${idx}`} className="text-[#059669]">
                        {tok.target}
                      </span>
                    );
                  })}
                </p>
              ) : isGradedRound && revealWords.length > 0 ? (
                <p className="text-[15px] font-medium text-[#0F172A] leading-relaxed flex flex-wrap gap-x-1.5 gap-y-1">
                  {revealWords.map((tok, idx) => {
                    if (tok.state === 'amber') {
                      const active = selectedWordKey === tok.clean;
                      return (
                        <button
                          key={`${tok.clean}-${idx}`}
                          type="button"
                          onClick={() => setSelectedWordKey(active ? null : tok.clean)}
                          className={`px-1.5 py-0.5 rounded-lg border text-[14px] font-semibold transition-colors ${
                            active
                              ? 'bg-[#FEF3C7] border-[#D97706] text-[#92400E]'
                              : 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                          }`}
                        >
                          {tok.raw}
                        </button>
                      );
                    }
                    if (tok.state === 'missing') {
                      return (
                        <span
                          key={`${tok.clean}-${idx}`}
                          className="text-[#B91C1C] underline decoration-[#EF4444] decoration-2 underline-offset-4 font-semibold"
                        >
                          {tok.raw}
                        </span>
                      );
                    }
                    return (
                      <span key={`${tok.clean}-${idx}`} className="text-[#059669]">
                        {tok.raw}
                      </span>
                    );
                  })}
                </p>
              ) : (
                <div className="space-y-1">
                  {phraseToReveal && (
                    <p className="text-[15px] font-medium text-[#0F172A] leading-snug">
                      {phraseToReveal}
                    </p>
                  )}
                  <p className="text-[11.5px] font-medium text-[#64748B]">
                    {myLastAudit?.phonemeNote || myResult?.phonemeNote || 'Listen again to compare pronunciation.'}
                  </p>
                </div>
              )}

              {/* Auto-displayed Top Error Pairs (up to 3 in Solo, 2 in Squad) or Positive Perfect Row */}
              {isGradedRound && alignmentRows.length > 0 && (
                errorPairs.length === 0 ? (
                  <div className="rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] px-2.5 py-1.5 text-[11.5px] font-semibold text-[#047857]">
                    All words matched clearly
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 rounded-xl bg-[#F8FAFC] border border-slate-200/80 overflow-hidden">
                    {visibleErrorPairs.map((pair, idx) => {
                      const pKey = pair.target.toLowerCase().replace(/[^a-z'-]/g, '');
                      const active = selectedWordKey === pKey;
                      const catLabel = pair.errorType ? ERROR_CATEGORY_LABEL[pair.errorType] : 'Clarity';
                      return (
                        <button
                          key={`${pKey}-${idx}`}
                          type="button"
                          onClick={() => setSelectedWordKey(active ? null : pKey)}
                          className={`w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left transition-colors ${
                            active ? 'bg-[#FFFBEB]' : 'bg-transparent'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0 text-[12px] font-semibold">
                            <span className={pair.status === 'missed' ? 'text-[#B91C1C]' : 'text-[#0F172A]'}>
                              {pair.target}
                            </span>
                            <span className="text-[#94A3B8]">→</span>
                            <span className="text-[#64748B] truncate">
                              {pair.spoken || 'missing'}
                            </span>
                          </div>
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border shrink-0 ${
                              pair.status === 'missed'
                                ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                                : 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                            }`}
                          >
                            {catLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )
              )}

              {activeTip && isGradedRound && (
                <p className="text-[11px] font-semibold text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-xl px-2.5 py-1">
                  {selectedWordKey}: {activeTip}
                </p>
              )}

              {/* Zone 3: Coach Takeaway (1 compact line) + Verbatim You said + Audio Controls */}
              {isGradedRound && coachSummaryValue && (
                <p className="text-[11.5px] font-medium text-[#0F766E] bg-teal-50/60 border border-teal-200 rounded-xl px-2.5 py-1 leading-snug">
                  <span className="font-bold">Key Fix:</span> {coachSummaryValue}
                </p>
              )}

              {(heardTextDisplay || rejectBadgeLabel) && (
                <div className="rounded-xl bg-[#F8FAFC] border border-slate-200/80 px-2.5 py-1.5 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-[#64748B]">You said</span>
                    {rejectBadgeLabel && (
                      <span className="text-[10px] font-semibold text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-full px-2 py-0.5">
                        {rejectBadgeLabel}
                      </span>
                    )}
                  </div>
                  {heardTextDisplay && (
                    <p
                      dir="auto"
                      className="text-[12px] font-medium text-[#334155] leading-snug break-words"
                    >
                      {heardTextDisplay}
                    </p>
                  )}
                </div>
              )}

              <div
                className={`grid gap-1.5 ${
                  showMyVoice && showHearWinner
                    ? 'grid-cols-3'
                    : showMyVoice || showHearWinner
                    ? 'grid-cols-2'
                    : 'grid-cols-1'
                }`}
              >
                <button
                  type="button"
                  onClick={onPlayNativeClip}
                  className="h-9 rounded-xl bg-white border border-slate-200/80 text-[#0F172A] text-[11.5px] font-semibold inline-flex items-center justify-center gap-1 active:scale-[0.98] transition-transform"
                >
                  <Play className="w-3.5 h-3.5 fill-current text-[#0F8B7D] shrink-0" />
                  <span className="truncate">{playingNative ? 'Playing...' : 'Native'}</span>
                </button>
                {showMyVoice && (
                  <button
                    type="button"
                    onClick={onPlayMyVoice}
                    className="h-9 rounded-xl bg-[#F8FAFC] border border-slate-200/80 text-[#334155] text-[11.5px] font-semibold inline-flex items-center justify-center gap-1 active:scale-[0.98] transition-transform"
                  >
                    <Mic className="w-3.5 h-3.5 text-[#0F766E] shrink-0" strokeWidth={2.1} />
                    <span className="truncate">{playingMyVoice ? 'Playing...' : 'Your Voice'}</span>
                    {amIWinner && (
                      <span className="px-1.5 py-0.2 rounded-full bg-[#FFFBEB] border border-[#FDE68A] text-[#B45309] text-[9.5px] font-bold shrink-0">
                        #1
                      </span>
                    )}
                  </button>
                )}
                {showHearWinner && (
                  <button
                    type="button"
                    onClick={onPlayTopClip}
                    className="h-9 rounded-xl bg-teal-50/70 border border-teal-200 text-[#0F766E] text-[11.5px] font-semibold inline-flex items-center justify-center gap-1 active:scale-[0.98] transition-transform"
                  >
                    <Volume2 className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                    <span className="truncate">{playingTopClip ? 'Playing...' : 'Hear #1'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Block 3: Semantic 4-Axis Bar (1px hairline divide-x) */}
            {myResult && (
              <div className="grid grid-cols-4 divide-x divide-slate-200/80 rounded-2xl border border-slate-200/80 bg-white py-2 text-center">
                {[
                  { label: 'Words', val: myResult.axes.wordAccuracy },
                  { label: 'Sounds', val: myResult.axes.phonemeClarity },
                  { label: 'Stress', val: myResult.axes.stressIntonation },
                  { label: 'Rhythm', val: myResult.axes.rhythmPace },
                ].map((ax) => {
                  const ungraded = !isGradedRound;
                  return (
                    <div key={ax.label} className="px-1.5 flex flex-col items-center">
                      <p className="text-[14px] font-bold text-[#0F172A] num-tabular leading-none">
                        {ungraded ? '--' : ax.val}
                      </p>
                      <span
                        className={`mt-1 h-1 w-7 rounded-full ${getAxisBarColor(ax.val, ungraded)}`}
                        aria-hidden="true"
                      />
                      <p className="text-[10px] font-medium text-[#64748B] mt-1">{ax.label}</p>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Block 4: Squad Standings (Profile Banner Skin + Avatar Frame, hidden in Solo) */}
            {!isSoloMode && roundResults.length > 0 && (
              <div className="rounded-2xl border border-slate-200/80 bg-[#F8FAFC] p-2.5 space-y-1.5 overflow-visible">
                <div className="px-1 flex items-center justify-between">
                  <span className="text-[10.5px] font-bold uppercase tracking-wide text-[#64748B]">
                    Squad Standings
                  </span>
                  <span className="text-[10.5px] font-medium text-[#64748B] num-tabular">
                    {roundResults.length} players
                  </span>
                </div>
                <div className="space-y-1.5 overflow-visible">
                  {roundResults.map((r) => {
                    const isMe = r.userId === currentUserId;
                    const missed = r.axesGraded === false || r.status === 'missed';
                    const pState = playerMap.get(r.userId) || {
                      userId: r.userId,
                      displayName: r.displayName,
                      avatarUrl: r.avatarUrl,
                      connected: true,
                      totalScore: r.score,
                    };
                    return (
                      <EchoProfileBannerRow
                        key={r.userId}
                        player={pState}
                        isMe={isMe}
                        subLabel={`${pState.totalScore} total`}
                        leading={
                          <span className="w-5 text-[11px] font-bold num-tabular flex items-center justify-center">
                            {r.rank === 1 ? (
                              <Trophy className="w-3.5 h-3.5 text-[#D97706]" strokeWidth={2.2} />
                            ) : (
                              `#${r.rank}`
                            )}
                          </span>
                        }
                        trailing={
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-bold num-tabular ${
                              missed
                                ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                                : 'bg-white/95 border-teal-200 text-[#0F766E]'
                            }`}
                          >
                            {missed ? 'Missed' : `+${r.score}`}
                          </span>
                        }
                      />
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Primary Action (pinned Thumb Zone with safe-area-inset-bottom) */}
      <div className="shrink-0 sticky bottom-0 bg-white pt-1 pb-[calc(env(safe-area-inset-bottom)+2px)]">
        {canShowControlBeforeMic && (
          <button
            type="button"
            onClick={onTapToSpeak}
            className="w-full h-11 rounded-2xl bg-[#0F8B7D] hover:bg-[#0D7A6D] text-white text-[13px] font-bold uppercase tracking-wide inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
          >
            <Mic className="w-4 h-4" strokeWidth={2.2} />
            <span>{micError ? 'Retry Microphone' : 'Tap to Speak'}</span>
          </button>
        )}

        {phase === 'SPEAK' && isRecording && !isSubmitting && (
          <button
            type="button"
            onClick={onStopSpeakingEarly}
            className="w-full h-11 rounded-2xl bg-[#0F8B7D] hover:bg-[#0D7A6D] text-white text-[13px] font-bold uppercase tracking-wide inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
          >
            <Square className="w-4 h-4 fill-current" />
            <span>Done Speaking</span>
          </button>
        )}

        {phase === 'PODIUM' && !isSoloMode && (
          <button
            type="button"
            disabled={amIPodiumReady}
            onClick={onPodiumReady}
            className={`w-full h-11 rounded-2xl text-[13px] font-bold uppercase tracking-wide inline-flex items-center justify-center gap-2 transition-transform ${
              amIPodiumReady
                ? 'bg-slate-100 border border-slate-200 text-[#64748B]'
                : 'bg-[#0F8B7D] hover:bg-[#0D7A6D] text-white active:scale-[0.98]'
            }`}
          >
            <Check className="w-4 h-4" strokeWidth={2.4} />
            <span>Ready for Next Round ({podiumReadyIds.length}/{Math.max(1, totalActiveCount)})</span>
          </button>
        )}

        {phase === 'PODIUM' && isSoloMode && onNextRoundNow && (
          <button
            type="button"
            onClick={onNextRoundNow}
            className="w-full h-11 rounded-2xl bg-[#0F8B7D] hover:bg-[#0D7A6D] text-white text-[13px] font-bold uppercase tracking-wide inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>{roundIndex < totalRounds ? 'Next Round' : 'Finish Session'}</span>
          </button>
        )}
      </div>
    </section>
  );
}
