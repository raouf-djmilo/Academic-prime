// EchoArena Single Central Stage Card (PRELOAD -> LISTEN -> SPEAK -> AUDIT -> PODIUM)
// Designed for 390×844 mobile viewport in Luminous Slate (flat #FFFFFF hairline card, teal accent).
import React from 'react';
import {
  EyeOff,
  Headphones,
  Loader2,
  Mic,
  Play,
  Square,
  Trophy,
  Volume2,
} from 'lucide-react';
import type {
  EchoClip,
  EchoPhase,
  EchoRoundPlayerResult,
} from './types';

interface EchoStageViewProps {
  phase: EchoPhase;
  roundIndex: number;
  totalRounds: number;
  clip: EchoClip;
  blindRound: boolean;
  secondsLeft: number;
  listenProgressPct: number;
  isGuardGap: boolean;
  isRecording: boolean;
  recordingElapsedSec: number;
  maxSpeakSec: number;
  liveLevel: number;
  micError: string | null;
  roundResults: EchoRoundPlayerResult[];
  currentUserId: string;
  topClipAvailable: boolean;
  playingTopClip: boolean;
  onStopSpeakingEarly: () => void;
  onStartManualSpeak: () => void;
  onPlayTopClip: () => void;
  onNextRoundNow?: () => void;
  isSoloMode: boolean;
}

const WAVE_BARS = [0.35, 0.72, 0.52, 0.96, 0.64, 0.88, 0.42, 0.78, 0.58, 0.9, 0.48, 0.68];

function renderHighlightedSentence(text: string, hardWords: string[], mispronounced: string[] = []) {
  const hardSet = new Set(hardWords.map((w) => w.toLowerCase().replace(/[^a-z'-]/g, '')));
  const missSet = new Set(mispronounced.map((w) => w.toLowerCase().replace(/[^a-z'-]/g, '')));
  return text.split(/\s+/).map((word, idx) => {
    const clean = word.toLowerCase().replace(/[^a-z'-]/g, '');
    const isMissed = missSet.has(clean);
    const isHard = !isMissed && hardSet.has(clean);
    return (
      <span
        key={`${word}-${idx}`}
        className={
          isMissed
            ? 'text-[#B91C1C] underline decoration-[#EF4444] decoration-2 underline-offset-4 font-bold'
            : isHard
            ? 'text-[#0F766E] underline decoration-[#5EEAD4] decoration-2 underline-offset-4 font-semibold'
            : ''
        }
      >
        {word}{' '}
      </span>
    );
  });
}

export function EchoStageView({
  phase,
  roundIndex,
  totalRounds,
  clip,
  blindRound,
  secondsLeft,
  listenProgressPct,
  isGuardGap,
  isRecording,
  recordingElapsedSec,
  maxSpeakSec,
  liveLevel,
  micError,
  roundResults,
  currentUserId,
  topClipAvailable,
  playingTopClip,
  onStopSpeakingEarly,
  onStartManualSpeak,
  onPlayTopClip,
  onNextRoundNow,
  isSoloMode,
}: EchoStageViewProps) {
  const myResult = roundResults.find((r) => r.userId === currentUserId) || null;
  const phaseTitle =
    phase === 'PRELOAD'
      ? 'Preparing Audio'
      : phase === 'LISTEN'
      ? 'Listen Carefully'
      : phase === 'SPEAK'
      ? isGuardGap
        ? 'Get Ready to Speak'
        : 'Speak Now'
      : phase === 'AUDIT'
      ? 'Scoring Pronunciation'
      : 'Round Results';

  const modeLabel = blindRound ? 'Blind Audio' : 'Scripted';
  const accentLabel = clip.accent === 'UK' ? 'UK Accent' : 'US Accent';

  return (
    <section className="rounded-3xl bg-white border border-[#E2E8F0] p-5 flex-1 flex flex-col justify-between gap-4">
      {/* Unboxed Quiet Header Metadata */}
      <div className="space-y-1.5 border-b border-[#F1F5F9] pb-3">
        <div className="flex items-center justify-between gap-2 text-[11.5px] font-semibold text-[#64748B] num-tabular">
          <span>
            Round {roundIndex} of {totalRounds} · Level {clip.level}
          </span>
          {!(phase === 'PODIUM' && isSoloMode) && (
            <span className="text-[#0F766E]">{Math.max(0, Math.ceil(secondsLeft))}s</span>
          )}
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-[20px] font-bold text-[#0F172A] tracking-tight leading-tight">
            {phaseTitle}
          </h2>
        </div>
        <p className="text-[11.5px] font-medium text-[#64748B]">
          {accentLabel} · {modeLabel} · {clip.topic}
        </p>
      </div>

      {/* Central Phase Body */}
      <div className="flex-1 flex flex-col items-center justify-center gap-4 text-center py-2">
        {phase === 'PRELOAD' && (
          <div className="space-y-3">
            <div className="w-16 h-16 rounded-2xl bg-[#F0FDFA] border border-[#CCFBF1] mx-auto flex items-center justify-center text-[#0D9488]">
              <Headphones className="w-8 h-8" strokeWidth={1.9} />
            </div>
            <p className="text-[14px] font-medium text-[#334155] max-w-[280px] mx-auto">
              {blindRound
                ? 'Listen carefully — no text during playback.'
                : 'Audio is loading in sync for everyone. Mic opens after playback.'}
            </p>
          </div>
        )}

        {phase === 'LISTEN' && (
          <div className="w-full space-y-4">
            <div className="h-14 flex items-center justify-center gap-1.5" aria-hidden="true">
              {WAVE_BARS.map((height, idx) => {
                const active = listenProgressPct >= (idx / WAVE_BARS.length) * 100;
                return (
                  <span
                    key={idx}
                    className={`w-1.5 rounded-full transition-opacity duration-200 ${
                      active ? 'bg-[#0D9488]' : 'bg-[#CBD5E1]'
                    }`}
                    style={{
                      height: `${Math.round(height * 46)}px`,
                      opacity: active ? 1 : 0.45,
                    }}
                  />
                );
              })}
            </div>

            {blindRound ? (
              <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-4 py-5 space-y-1.5">
                <EyeOff className="w-5 h-5 text-[#64748B] mx-auto" strokeWidth={1.9} />
                <p className="text-[13.5px] font-semibold text-[#0F172A]">Blind Shadowing</p>
                <p className="text-[12px] text-[#64748B]">
                  Listen to the rhythm, stress, and exact word endings.
                </p>
              </div>
            ) : (
              <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-4 py-4">
                <p className="text-[18px] font-medium text-[#0F172A] leading-relaxed">
                  {renderHighlightedSentence(clip.text, clip.hardWords)}
                </p>
              </div>
            )}

            <p className="text-[11.5px] font-medium text-[#64748B]">
              Microphone locked during playback
            </p>
          </div>
        )}

        {phase === 'SPEAK' && (
          <div className="w-full space-y-4">
            {blindRound ? (
              <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-4 py-4">
                <p className="text-[13.5px] font-medium text-[#475569]">
                  Repeat the sentence you just heard with the same pace and intonation.
                </p>
              </div>
            ) : (
              <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-4 py-4">
                <p className="text-[18px] font-medium text-[#0F172A] leading-relaxed">
                  {renderHighlightedSentence(clip.text, clip.hardWords)}
                </p>
              </div>
            )}

            {/* Tactile Level Ring & Mic State */}
            <div className="flex flex-col items-center gap-2">
              <div
                className={`w-20 h-20 rounded-full border-2 flex items-center justify-center transition-transform duration-150 ${
                  isGuardGap
                    ? 'bg-[#F8FAFC] border-[#CBD5E1] text-[#64748B]'
                    : isRecording
                    ? 'bg-[#F0FDFA] border-[#0D9488] text-[#0D9488]'
                    : 'bg-[#FFFBEB] border-[#F59E0B] text-[#B45309]'
                }`}
                style={{
                  transform: isRecording
                    ? `scale(${(1 + Math.min(0.16, liveLevel * 0.45)).toFixed(3)})`
                    : 'scale(1)',
                }}
              >
                <Mic className="w-8 h-8" strokeWidth={2} />
              </div>

              <p className="text-[13px] font-semibold text-[#0F172A] num-tabular">
                {isGuardGap
                  ? 'Opening microphone...'
                  : isRecording
                  ? `Recording ${recordingElapsedSec.toFixed(1)}s / ${maxSpeakSec.toFixed(0)}s`
                  : micError
                  ? 'Tap to record'
                  : 'Starting microphone...'}
              </p>

              {micError && (
                <p className="text-[11.5px] font-medium text-[#B91C1C] max-w-[260px]">
                  {micError}
                </p>
              )}
            </div>
          </div>
        )}

        {phase === 'AUDIT' && (
          <div className="space-y-3 py-4">
            <Loader2 className="w-10 h-10 text-[#0D9488] animate-spin mx-auto" strokeWidth={2} />
            <p className="text-[15px] font-semibold text-[#0F172A]">
              Analyzing all four axes
            </p>
            <p className="text-[12px] text-[#64748B] max-w-[260px] mx-auto">
              Word accuracy · Phoneme clarity · Stress &amp; intonation · Rhythm &amp; pace
            </p>
          </div>
        )}

        {phase === 'PODIUM' && (
          <div className="w-full space-y-3 text-left">
            {/* Reference Sentence Reveal (especially exciting after Blind rounds) */}
            <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-3.5 py-2.5">
              <p className="text-[10.5px] font-semibold text-[#64748B] mb-1">
                Reference phrase
              </p>
              <p className="text-[14px] font-medium text-[#0F172A] leading-snug">
                {renderHighlightedSentence(clip.text, [], myResult?.missedWords || [])}
              </p>
            </div>

            {/* Ranked Leaderboard (1st–4th) */}
            <div className="divide-y divide-[#F1F5F9] rounded-2xl border border-[#E2E8F0] bg-white overflow-hidden">
              {roundResults.map((r) => {
                const isMe = r.userId === currentUserId;
                return (
                  <div
                    key={r.userId}
                    className={`px-3.5 py-2.5 flex items-center justify-between gap-2 ${
                      isMe ? 'bg-[#F0FDFA]' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-5 text-[12px] font-bold text-[#475569] num-tabular shrink-0">
                        {r.rank === 1 ? (
                          <Trophy className="w-4 h-4 text-[#D97706]" strokeWidth={2.1} />
                        ) : (
                          `#${r.rank}`
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-[#0F172A] truncate">
                          {isMe ? 'You' : r.displayName}
                        </p>
                        <p className="text-[10.5px] text-[#64748B] truncate">
                          {r.phonemeNote || (r.status === 'missed' ? 'Missed round' : 'Good delivery')}
                        </p>
                      </div>
                    </div>
                    <span className="text-[15px] font-bold text-[#0F172A] num-tabular shrink-0">
                      {r.axesGraded === false || r.status === 'missed' ? '--' : r.score}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* My 4-Axis Breakdown — always show "--" across all 4 axes when ungraded */}
            {myResult && (
              <div className="grid grid-cols-4 gap-1.5 text-center pt-0.5">
                {[
                  { label: 'Words', val: myResult.axes.wordAccuracy, w: '35%' },
                  { label: 'Sounds', val: myResult.axes.phonemeClarity, w: '30%' },
                  { label: 'Stress', val: myResult.axes.stressIntonation, w: '20%' },
                  { label: 'Rhythm', val: myResult.axes.rhythmPace, w: '15%' },
                ].map((ax) => {
                  const ungraded = myResult.axesGraded === false || myResult.status === 'missed';
                  return (
                    <div
                      key={ax.label}
                      className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] py-2 px-1"
                    >
                      <p className="text-[14px] font-bold text-[#0F172A] num-tabular leading-none">
                        {ungraded ? '--' : ax.val}
                      </p>
                      <p className="text-[9.5px] font-medium text-[#64748B] mt-1">
                        {ax.label} · {ax.w}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}

            {topClipAvailable && (
              <button
                type="button"
                onClick={onPlayTopClip}
                className="w-full h-10 rounded-xl bg-[#F0FDFA] border border-[#99F6E4] text-[#0F766E] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
              >
                <Volume2 className="w-4 h-4" strokeWidth={2} />
                <span>{playingTopClip ? 'Playing #1 Clip...' : 'Hear #1 Best Pronunciation'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bottom Primary Action (Thumb Zone) */}
      <div className="pt-2">
        {phase === 'SPEAK' && isRecording && (
          <button
            type="button"
            onClick={onStopSpeakingEarly}
            className="tactile-25d tactile-25d-interactive w-full h-12 rounded-2xl bg-[#0D9488] border-[#0F766E] text-white text-[13.5px] font-black uppercase tracking-wide inline-flex items-center justify-center gap-2"
            style={{ ['--lip-color' as string]: '#0F766E' }}
          >
            <Square className="w-4 h-4 fill-current" />
            <span>Submit Recording</span>
          </button>
        )}

        {phase === 'SPEAK' && !isRecording && !isGuardGap && micError && (
          <button
            type="button"
            onClick={onStartManualSpeak}
            className="tactile-25d tactile-25d-interactive w-full h-12 rounded-2xl bg-[#0D9488] border-[#0F766E] text-white text-[13.5px] font-black uppercase tracking-wide inline-flex items-center justify-center gap-2"
            style={{ ['--lip-color' as string]: '#0F766E' }}
          >
            <Mic className="w-4 h-4" strokeWidth={2.2} />
            <span>Retry Microphone</span>
          </button>
        )}

        {phase === 'PODIUM' && isSoloMode && onNextRoundNow && (
          <button
            type="button"
            onClick={onNextRoundNow}
            className="tactile-25d tactile-25d-interactive w-full h-12 rounded-2xl bg-[#0D9488] border-[#0F766E] text-white text-[13.5px] font-black uppercase tracking-wide inline-flex items-center justify-center gap-2"
            style={{ ['--lip-color' as string]: '#0F766E' }}
          >
            <Play className="w-4 h-4 fill-current" />
            <span>{roundIndex < totalRounds ? 'Next Round' : 'Finish Session'}</span>
          </button>
        )}
      </div>
    </section>
  );
}
