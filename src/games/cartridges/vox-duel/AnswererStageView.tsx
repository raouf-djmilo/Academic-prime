// Apple Calm + Google Gemini Luminous Slate View for VoxDuel Answerer Role (Revision 34)
// - Unified single-row step nav: 1 Answer · 2 Speak · 3 Results + single timer/score pill
// - Open clean pinned question card (zero nested boxes) w/ Asker avatar & tap-to-hear TTS
// - Unclipped full-width Gemini challenge banner + borderless white writing sheet ("X / 35 words")
// - Speak stage: ONE single 12s progress bar inside the Mic Capsule during active recording
import React, { useCallback, useMemo } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  Lock,
  Mic,
  RotateCcw,
  ShieldAlert,
  Square,
  Volume2,
} from 'lucide-react';
import { PlayerAvatar } from '../../ui/PlayerAvatar';
import { LiveWaveform120 } from './LiveWaveform120';
import { EvaluationLoadingCard } from './EvaluationLoadingCard';
import { RoundVerdictView } from './RoundVerdictView';
import { evaluateLocalChallenge } from './challengeEngine';
import type { ChallengeSpec } from './challengeMatrix';
import { extractAnswerTurnContext } from './answerIntent';
import { tokenizeWords } from './textUtils';
import { VOX_MAX_RECORD_SEC } from './voiceCapture';
import type { AnswerAuditResult, TopicCard, VoxPhase } from './types';

interface AnswererStageViewProps {
  round: number;
  totalRounds?: number;
  scoreboard?: { myLabel: string; myTotal: number; oppLabel: string; oppTotal: number } | null;
  phase: VoxPhase;
  topic: TopicCard;
  challenge?: ChallengeSpec | null;
  questionToAnswer: string;
  askerLabel: string;
  askerUserId?: string;
  askerAvatarUrl?: string;
  timeLeftSec: number;
  writeTotalSec: number;
  speakTotalSec: number;
  answerText: string;
  pasteWarning: string | null;
  isRecording: boolean;
  isStartingMic?: boolean;
  silenceAlert?: boolean;
  recordElapsedSec: number;
  getLiveLevel: () => number;
  micError: string | null;
  auditResult: AnswerAuditResult | null;
  auditError?: string | null;
  auditErrorCode?: string | null;
  onRetryAudit?: () => void;
  watcherName: string | null;
  completeLabel: string;
  transitionCountdownSec?: number | null;
  onShadowActiveChange?: (active: boolean) => void;
  shadowRecovery?: {
    enabled: boolean;
    cloneLocalMicTrack?: () => MediaStreamTrack | null;
    prepareMic?: () => Promise<void>;
    releaseMic?: () => Promise<void>;
    onRecover: (payload: {
      expectedText: string;
      spokenText: string;
      skills: string[];
    }) => Promise<{ ok: boolean; recovered: boolean; matchPct: number; xpAwarded: number; error?: string }>;
  } | null;
  onChangeAnswer: (nextText: string) => void;
  onPasteBlocked: () => void;
  onLockAnswer: () => void;
  onToggleRecord: () => void;
  onCancelRecord?: () => void;
  onCompleteTurn: () => void;
}

function cleanAskerDisplayLabel(rawLabel: string): string {
  const s = String(rawLabel || 'Opponent')
    .replace(/\s*\(ghost\)\s*/gi, ' ')
    .replace(/ghost's\s+ghost/gi, 'Ghost')
    .replace(/\bghost\s+ghost\b/gi, 'Ghost')
    .replace(/\s+/g, ' ')
    .trim();
  return s || 'Opponent';
}

const STAGE_STEPS = [
  { key: 'write', label: '1 Answer' },
  { key: 'speak', label: '2 Speak' },
  { key: 'results', label: '3 Results' },
] as const;

function GeminiMiniStar({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="paAnswerGeminiGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#10B981" />
          <stop offset="100%" stopColor="#0EA5E9" />
        </linearGradient>
      </defs>
      <path
        fill="url(#paAnswerGeminiGrad)"
        d="M12 2C12.45 7.55 16.45 11.55 22 12C16.45 12.45 12.45 16.45 12 22C11.55 16.45 7.55 12.45 2 12C7.55 11.55 11.55 7.55 12 2Z"
      />
    </svg>
  );
}

export function AnswererStageView({
  round,
  totalRounds = 2,
  scoreboard = null,
  phase,
  topic,
  challenge = null,
  questionToAnswer,
  askerLabel,
  askerUserId = 'asker',
  askerAvatarUrl,
  timeLeftSec,
  writeTotalSec,
  speakTotalSec,
  answerText,
  pasteWarning,
  isRecording,
  isStartingMic = false,
  silenceAlert = false,
  recordElapsedSec,
  getLiveLevel,
  micError,
  auditResult,
  auditError = null,
  auditErrorCode = null,
  onRetryAudit,
  watcherName,
  completeLabel,
  transitionCountdownSec = null,
  onShadowActiveChange,
  shadowRecovery = null,
  onChangeAnswer,
  onPasteBlocked,
  onLockAnswer,
  onToggleRecord,
  onCancelRecord,
  onCompleteTurn,
}: AnswererStageViewProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());

  const oppShortLabel = useMemo(() => {
    const raw = (scoreboard?.oppLabel || watcherName || 'Opp').trim().split(/\s+/)[0] || 'Opp';
    return raw.length > 8 ? `${raw.slice(0, 7)}…` : raw;
  }, [scoreboard?.oppLabel, watcherName]);

  const displayTokens = useMemo(() => {
    const raw = answerText.trim().split(/\s+/).filter(Boolean);
    const out: string[] = [];
    for (const tok of raw) {
      if (!/[a-z0-9]/i.test(tok)) {
        if (out.length > 0) out[out.length - 1] += tok;
        continue;
      }
      out.push(tok);
    }
    return out;
  }, [answerText]);

  const wordCount = useMemo(() => tokenizeWords(answerText).length, [answerText]);
  const turnContext = useMemo(
    () => extractAnswerTurnContext(questionToAnswer),
    [questionToAnswer]
  );
  // Strictly aligned with the 6-35 word academic rule & Gemini scoring floor
  const canLock = wordCount >= 6 && wordCount <= 35;
  const liveChallengeEval = useMemo(
    () =>
      challenge
        ? evaluateLocalChallenge({ challenge, role: 'answerer', text: answerText, topic })
        : null,
    [challenge, answerText, topic]
  );

  const stageMotion = prefersReducedMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, y: 8 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: -6 },
      };
  const stageTransition = prefersReducedMotion
    ? { duration: 0.14 }
    : { type: 'spring' as const, stiffness: 400, damping: 32 };

  const handleReplayQuestionTts = useCallback(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !questionToAnswer) {
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(questionToAnswer);
      utter.lang = 'en-US';
      utter.rate = 0.96;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore WebView TTS restrictions safely
    }
  }, [questionToAnswer]);

  const activeStepIndex =
    phase === 'ANSWERER_SPEAK'
      ? 1
      : phase === 'ANSWERER_AUDIT' || phase === 'ANSWERER_VERDICT'
      ? 2
      : 0;

  const progressPct =
    phase === 'ANSWERER_WRITE'
      ? Math.max(0, Math.min(100, (timeLeftSec / writeTotalSec) * 100))
      : phase === 'ANSWERER_SPEAK'
      ? Math.max(0, Math.min(100, (timeLeftSec / speakTotalSec) * 100))
      : 100;

  const capturePct = Math.max(0, Math.min(100, (recordElapsedSec / VOX_MAX_RECORD_SEC) * 100));

  const disabledHint =
    wordCount > 35
      ? 'Keep it concise — 35 words maximum.'
      : 'Write at least 6 words for a complete answer.';

  return (
    <div className="flex flex-col gap-3.5 pb-4">
      {/* Unified Single-Row Step Indicator + Single Right Pill */}
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <nav
          className="inline-flex items-center gap-1.5 text-[12.5px] font-medium shrink-0"
          role="tablist"
          aria-label="Answer progress"
        >
          {STAGE_STEPS.map((step, idx) => {
            const isCurrent = idx === activeStepIndex;
            const isDone = idx < activeStepIndex;
            return (
              <React.Fragment key={step.key}>
                {idx > 0 && <span className="text-[#CBD5E1] select-none">·</span>}
                <span
                  className={`whitespace-nowrap transition-colors ${
                    isCurrent
                      ? 'text-[#059669] font-semibold'
                      : isDone
                      ? 'text-[#475569] font-medium'
                      : 'text-[#94A3B8] font-normal'
                  }`}
                >
                  {step.label}
                </span>
              </React.Fragment>
            );
          })}
        </nav>

        {phase === 'ANSWERER_WRITE' ? (
          <span
            className={`h-7 px-3 rounded-full text-[12px] font-semibold inline-flex items-center num-tabular shrink-0 border transition-colors ${
              timeLeftSec <= 7
                ? 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
                : 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
            }`}
          >
            {Math.ceil(timeLeftSec)}s
          </span>
        ) : phase === 'ANSWERER_SPEAK' ? (
          isRecording ? (
            <span className="text-[11.5px] font-medium text-[#64748B] num-tabular shrink-0">
              {Math.ceil(timeLeftSec)}s left
            </span>
          ) : (
            <span className="h-7 px-3 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[11.5px] font-semibold text-[#047857] inline-flex items-center num-tabular shrink-0">
              {Math.ceil(timeLeftSec)}s
            </span>
          )
        ) : scoreboard ? (
          <span className="h-7 px-3 rounded-full bg-white border border-[#E2E8F0] text-[11px] font-semibold text-[#475569] inline-flex items-center gap-1 num-tabular shrink-0 max-w-[54%]">
            <span className="text-[#0284C7]">You {scoreboard.myTotal}</span>
            <span className="text-[#CBD5E1]">·</span>
            <span className="truncate">
              {oppShortLabel} {scoreboard.oppTotal}
            </span>
          </span>
        ) : (
          <span className="text-[11.5px] font-medium text-[#64748B] num-tabular shrink-0">
            R{round}/{totalRounds}
          </span>
        )}
      </div>

      {/* Hairline progress bar ONLY during write phase (never competes with recording bar!) */}
      {phase === 'ANSWERER_WRITE' && (
        <div className="h-[2.5px] -mt-2 rounded-full bg-[#E2E8F0] overflow-hidden">
          <div
            className={`h-full rounded-full transition-[width] duration-200 ${
              timeLeftSec <= 7 ? 'bg-[#EF4444]' : 'bg-[#10B981]'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}

      {/* Calm Pinned Question Banner (Answerer context — single clean surface, no nested boxes) */}
      {(phase === 'ANSWERER_WRITE' || phase === 'ANSWERER_SPEAK') && (
        <section className="rounded-3xl bg-[#F0FDF4]/85 border border-[#BBF7D0] px-4 py-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="w-5 h-5 shrink-0 flex items-center justify-center">
                <div className="scale-[0.76] origin-center flex items-center justify-center">
                  <PlayerAvatar
                    userId={askerUserId}
                    displayName={askerLabel}
                    avatarUrl={askerAvatarUrl}
                    isOnline={true}
                    presenceStatus="in_room"
                    size="xs"
                    showPresenceDot={false}
                  />
                </div>
              </div>
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#047857] leading-snug whitespace-normal break-words">
                {cleanAskerDisplayLabel(askerLabel)} · {topic.title}
              </span>
            </div>
            <button
              type="button"
              onClick={handleReplayQuestionTts}
              className="w-7 h-7 rounded-full bg-white text-[#047857] border border-[#BBF7D0] flex items-center justify-center shrink-0 active:scale-95 transition-transform"
              title="Hear question"
              aria-label="Hear question aloud"
            >
              <Volume2 className="w-3.5 h-3.5" strokeWidth={1.9} />
            </button>
          </div>
          <p className="text-[16px] font-semibold text-[#0F172A] leading-snug">
            &ldquo;{questionToAnswer}&rdquo;
          </p>
          <p className="text-[11.5px] font-medium text-[#047857]">
            {turnContext.hintPillLabel}
          </p>
        </section>
      )}

      {/* Animated Stage Body */}
      <AnimatePresence mode="wait">
        {phase === 'ANSWERER_WRITE' && (
          <m.div
            key="answerer-write"
            initial={stageMotion.initial}
            animate={stageMotion.animate}
            exit={stageMotion.exit}
            transition={stageTransition}
            className="flex flex-col gap-3"
          >
            {/* Compact Whisper-Quiet Challenge Chip (replaces chunky box & Sparkles icon!) */}
            {challenge && liveChallengeEval && (
              <div
                className={`rounded-2xl border px-3 py-2 flex items-center justify-between gap-2.5 transition-colors ${
                  liveChallengeEval.status === 'pass'
                    ? 'bg-[#ECFDF5] border-[#A7F3D0]'
                    : liveChallengeEval.status === 'fail'
                    ? 'bg-[#FFF1F2] border-[#FECDD3]'
                    : 'bg-[#F8FAFC] border-[#E2E8F0]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span className="w-6 h-6 rounded-lg bg-white border border-[#E2E8F0] flex items-center justify-center shrink-0">
                    <GeminiMiniStar className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11.5px] font-extrabold text-[#0F172A] leading-tight whitespace-normal break-words">
                      {challenge.title}
                      {challenge.coinMultiplier > 1 && (
                        <span className="text-[#059669] ml-1.5 font-black">
                          x{challenge.coinMultiplier.toFixed(2)}
                        </span>
                      )}
                      <span className="text-[#64748B] font-medium">
                        {' '}· {challenge.id === 'clean_classic' ? '75%+ accuracy' : liveChallengeEval.detail}
                      </span>
                    </p>
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold whitespace-nowrap ${
                    liveChallengeEval.status === 'pass'
                      ? 'bg-[#D1FAE5] text-[#047857]'
                      : liveChallengeEval.status === 'fail'
                      ? 'bg-[#FFE4E6] text-[#BE123C]'
                      : 'bg-white text-[#475569] border border-[#E2E8F0]'
                  }`}
                >
                  {liveChallengeEval.status === 'pass'
                    ? 'Met'
                    : liveChallengeEval.status === 'fail'
                    ? 'Add cue'
                    : `T${challenge.tier}`}
                </span>
              </div>
            )}

            {/* Helpful Keyword Hint Chips */}
            {topic.targetWords && topic.targetWords.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap px-0.5">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#94A3B8]">
                  Try:
                </span>
                {topic.targetWords.slice(0, 3).map((word) => {
                  const used = new RegExp(`\\b${word}\\b`, 'i').test(answerText);
                  return (
                    <button
                      key={word}
                      type="button"
                      onClick={() => {
                        if (used) return;
                        const trimmed = answerText.trimEnd();
                        onChangeAnswer(trimmed ? `${trimmed} ${word}` : word);
                      }}
                      className={`h-6 px-2.5 rounded-full text-[11px] font-bold border transition-colors active:scale-95 ${
                        used
                          ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
                          : 'bg-white border-[#E2E8F0] text-[#047857] hover:border-[#6EE7B7]'
                      }`}
                    >
                      {used ? word : `+ ${word}`}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Clean Open Writing Sheet */}
            <div className="rounded-[24px] bg-white border border-[#E2E8F0] focus-within:border-[#10B981] shadow-[0_4px_14px_rgba(15,23,42,0.03)] p-4 flex flex-col justify-between min-h-[148px] transition-colors">
              <textarea
                value={answerText}
                rows={4}
                autoCorrect="off"
                spellCheck={false}
                placeholder="Type your direct answer (6–35 words)..."
                onChange={(e) => onChangeAnswer(e.target.value)}
                onPaste={(e) => {
                  e.preventDefault();
                  onPasteBlocked();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  onPasteBlocked();
                }}
                className="w-full bg-transparent border-0 p-0 focus:ring-0 focus:outline-none text-[17px] font-medium text-[#0F172A] placeholder:text-[#94A3B8] leading-relaxed resize-none"
              />

              <div className="space-y-2 pt-3">
                {pasteWarning && (
                  <div className="rounded-xl bg-[#FFFBEB] px-3 py-1.5 flex items-center gap-2 text-[11.5px] font-medium text-[#B45309]">
                    <ShieldAlert className="w-4 h-4 shrink-0" strokeWidth={1.8} />
                    <span>{pasteWarning}</span>
                  </div>
                )}

                {challenge && liveChallengeEval?.status === 'fail' && (
                  <p className="text-[11.5px] font-medium text-[#BE123C]">
                    {liveChallengeEval.label}
                  </p>
                )}

                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] font-normal text-[#94A3B8]">
                    One clear sentence
                  </span>
                  <span
                    className={`text-[12.5px] font-medium num-tabular ${
                      wordCount > 35
                        ? 'text-[#DC2626]'
                        : wordCount >= 6
                        ? 'text-[#059669]'
                        : 'text-[#64748B]'
                    }`}
                  >
                    {wordCount} / 35 words
                  </span>
                </div>
              </div>
            </div>
          </m.div>
        )}

        {phase === 'ANSWERER_SPEAK' && (
          <m.div
            key="answerer-speak"
            initial={stageMotion.initial}
            animate={stageMotion.animate}
            exit={stageMotion.exit}
            transition={stageTransition}
            className="flex flex-col gap-3.5"
          >
            {/* Clean Locked Answer Sheet */}
            <section className="rounded-3xl bg-white border border-[#E2E8F0] px-6 py-5 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                <Lock className="w-3.5 h-3.5" strokeWidth={1.8} />
                <span>Answer Locked</span>
              </div>
              <p className="text-[20px] font-semibold text-[#0F172A] leading-relaxed select-none">
                {displayTokens.join(' ')}
              </p>
            </section>

            {/* Unified Gemini Mic Capsule (ONE single 12s progress bar!) */}
            <section className="rounded-3xl bg-[#ECFDF5]/75 border border-[#E2E8F0] p-5 space-y-3.5">
              <div className="flex items-center justify-center gap-2 text-[12px] font-semibold uppercase tracking-[0.03em] num-tabular">
                <span
                  className={`w-2 h-2 rounded-full ${
                    isRecording ? 'bg-[#EF4444]' : 'bg-[#10B981]'
                  }`}
                />
                <span className={isRecording ? 'text-[#0F172A]' : 'text-[#047857]'}>
                  {isStartingMic
                    ? 'Starting mic...'
                    : isRecording
                    ? `Recording · ${recordElapsedSec.toFixed(1)}s / ${VOX_MAX_RECORD_SEC}s`
                    : 'Mic Ready'}
                </span>
              </div>

              <LiveWaveform120
                bare
                active={isRecording}
                getLevel={getLiveLevel}
                accentColor="#10B981"
              />

              <div className="h-1.5 rounded-full bg-white overflow-hidden">
                <div
                  className={`h-full rounded-full transition-[width] duration-200 ${
                    isRecording ? 'bg-[#EF4444]' : 'bg-[#CBD5E1]'
                  }`}
                  style={{ width: `${isRecording ? capturePct : 0}%` }}
                />
              </div>

              {isRecording && silenceAlert ? (
                <div className="flex items-center justify-center gap-1.5 text-[12px] font-medium text-[#B45309]">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                  <span>No voice detected — speak closer or check your mic.</span>
                </div>
              ) : (
                <p className="text-[12.5px] font-normal text-[#64748B] text-center">
                  {isRecording && recordElapsedSec >= 3
                    ? 'Good pace — tap Done when finished.'
                    : 'Read clearly at a steady pace (aim for 3–8 seconds).'}
                </p>
              )}

              {micError && (
                <div className="rounded-2xl bg-[#FEF2F2] px-3 py-2 flex items-center gap-2 text-[12px] font-medium text-[#DC2626]">
                  <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.8} />
                  <span>{micError}</span>
                </div>
              )}
            </section>
          </m.div>
        )}

        {phase === 'ANSWERER_AUDIT' && (
          <EvaluationLoadingCard
            key="answerer-audit"
            role="answerer"
            spokenText={answerText}
            error={auditError}
            errorCode={auditErrorCode}
            onRetry={onRetryAudit}
          />
        )}

        {phase === 'ANSWERER_VERDICT' && auditResult && (
          <RoundVerdictView
            key="answerer-verdict"
            role="answerer"
            auditResult={auditResult}
            writtenText={answerText}
            onContinue={onCompleteTurn}
            continueLabel={completeLabel}
            transitionCountdownSec={transitionCountdownSec}
            onShadowActiveChange={onShadowActiveChange}
            shadowRecovery={shadowRecovery}
          />
        )}
      </AnimatePresence>

      {/* Primary Action Controls */}
      {(phase === 'ANSWERER_WRITE' || phase === 'ANSWERER_SPEAK') && (
        <div className="space-y-1.5 pt-1">
          {phase === 'ANSWERER_WRITE' && (
            <>
              <button
                type="button"
                disabled={!canLock}
                onClick={onLockAnswer}
                className={`w-full h-[50px] rounded-2xl text-[14px] font-black uppercase tracking-wide inline-flex items-center justify-center gap-2 transition-colors ${
                  canLock
                    ? 'tactile-25d tactile-25d-interactive bg-[#22C55E] border-[#16A34A] text-white'
                    : 'bg-[#E2E8F0] text-[#94A3B8] cursor-not-allowed'
                }`}
                style={canLock ? { ['--lip-color' as string]: '#16A34A' } : undefined}
              >
                <Lock className="w-4 h-4" strokeWidth={2.2} />
                <span>Confirm Answer</span>
              </button>
              {!canLock && (
                <p className="text-[11.5px] font-normal text-[#64748B] text-center">
                  {disabledHint}
                </p>
              )}
            </>
          )}

          {phase === 'ANSWERER_SPEAK' && (
            isRecording ? (
              <div className="flex items-center gap-2.5">
                {onCancelRecord && (
                  <button
                    type="button"
                    onClick={onCancelRecord}
                    className="tactile-25d tactile-25d-interactive h-[50px] px-5 rounded-2xl bg-white border-[#CBD5E1] text-[#334155] text-[13.5px] font-black inline-flex items-center justify-center gap-1.5 shrink-0"
                    style={{ ['--lip-color' as string]: '#CBD5E1' }}
                  >
                    <RotateCcw className="w-4 h-4 text-[#64748B]" strokeWidth={2} />
                    <span>Retake</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onToggleRecord}
                  className="tactile-25d tactile-25d-interactive flex-1 h-[50px] rounded-2xl bg-[#EF4444] border-[#DC2626] text-white text-[14px] font-black uppercase tracking-wide inline-flex items-center justify-center gap-2"
                  style={{ ['--lip-color' as string]: '#DC2626' }}
                >
                  <Square className="w-4 h-4 fill-current" strokeWidth={1.8} />
                  <span>Done Speaking</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={isStartingMic}
                onClick={onToggleRecord}
                className={`tactile-25d tactile-25d-interactive w-full h-[50px] rounded-2xl text-white text-[14px] font-black uppercase tracking-wide inline-flex items-center justify-center gap-2 transition-colors ${
                  isStartingMic ? 'bg-[#34D399] border-[#10B981] cursor-wait' : 'bg-[#22C55E] border-[#16A34A]'
                }`}
                style={{ ['--lip-color' as string]: '#16A34A' }}
              >
                <Mic className="w-4 h-4" strokeWidth={1.9} />
                <span>{isStartingMic ? 'Starting mic...' : 'Tap to Speak'}</span>
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}
