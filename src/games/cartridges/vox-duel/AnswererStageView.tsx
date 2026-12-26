// High-Craft Zero-Emoji Liquid Glass View for the VoxDuel Answerer Role (Revision 32)
// - Unified compact top bar: 1 Answer · 2 Speak · 3 Results + Live Scoreboard Pill
// - Full unwrapped pinned question card w/ Asker PlayerAvatar, hint pill & tap-to-hear TTS
// - Aligned 6-35 word minimum matching Gemini scoring rules + disabled helper copy
// - Steady non-flickering Recording badge (● Recording · 0.0s / 12s), 12s bar, Retake button (NO Preview)
import React, { useCallback, useMemo } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  Clock,
  Lock,
  Mic,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import { PlayerAvatar } from '../../ui/PlayerAvatar';
import { LiveWaveform120 } from './LiveWaveform120';
import { RoundVerdictView } from './RoundVerdictView';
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

const STAGE_STEPS = [
  { key: 'write', label: '1 Answer' },
  { key: 'speak', label: '2 Speak' },
  { key: 'results', label: '3 Results' },
] as const;

export function AnswererStageView({
  round,
  totalRounds = 2,
  scoreboard = null,
  phase,
  topic,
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

  const stageMotion = prefersReducedMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, y: 8 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: -6 },
      };
  const stageTransition = prefersReducedMotion
    ? { duration: 0.16 }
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
    <div className="flex flex-col gap-2.5 pb-2">
      {/* Unified Compact Top Bar */}
      <div className="flex items-center justify-between gap-2">
        <div
          className="inline-flex items-center gap-0.5 p-1 rounded-full bg-white/94 border border-slate-900/10 shadow-[0_2px_8px_rgba(15,23,42,0.04)] shrink-0"
          role="tablist"
          aria-label="Answer progress"
        >
          {STAGE_STEPS.map((step, idx) => {
            const isCurrent = idx === activeStepIndex;
            const isDone = idx < activeStepIndex;
            return (
              <span
                key={step.key}
                className={`px-2 py-0.5 rounded-full text-[9.5px] font-black tracking-tight transition-colors whitespace-nowrap ${
                  isCurrent
                    ? 'bg-[#10B981] text-white'
                    : isDone
                    ? 'bg-[#DCFCE7] text-[#15803D]'
                    : 'text-[#64748B]'
                }`}
              >
                {step.label}
              </span>
            );
          })}
        </div>

        {scoreboard ? (
          <div className="h-7 px-2.5 rounded-full bg-white/95 border border-slate-900/10 text-[10px] font-black inline-flex items-center gap-1 num-tabular shrink-0 shadow-[0_2px_8px_rgba(15,23,42,0.04)] min-w-0 max-w-[54%]">
            <span className="text-[#0F172A] shrink-0">R{round}/{totalRounds}</span>
            <span className="text-[#CBD5E1]">·</span>
            <span className="text-[#0284C7] shrink-0">You {scoreboard.myTotal}</span>
            <span className="text-[#CBD5E1]">·</span>
            <span className="text-[#059669] truncate">
              {oppShortLabel} {scoreboard.oppTotal}
            </span>
          </div>
        ) : (
          <span className="h-7 px-2.5 rounded-full bg-white/94 border border-[#BBF7D0] text-[10px] font-black text-[#15803D] inline-flex items-center gap-1.5 num-tabular shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />
            <span>R{round}/{totalRounds} · Solo</span>
          </span>
        )}
      </div>

      {/* Pinned Question Card (Full readable question, never silently clipped) */}
      <div className="space-y-1.5">
        <div className="rounded-3xl bg-[#F0FDF4] border border-[#86EFAC] shadow-[0_8px_20px_rgba(16,185,129,0.07)] px-3.5 py-2 flex items-start justify-between gap-2.5">
          <div className="min-w-0 space-y-1 flex-1">
            <div className="flex items-center gap-1.5">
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
              <span className="text-[9.5px] font-black uppercase tracking-wider text-[#15803D] truncate">
                {askerLabel} · {topic.title}
              </span>
            </div>

            <div className="flex items-start gap-2">
              <p className="text-[13.5px] font-black text-[#0F172A] leading-snug flex-1 min-w-0">
                &ldquo;{questionToAnswer}&rdquo;
              </p>
              <button
                type="button"
                onClick={handleReplayQuestionTts}
                className="w-7 h-7 rounded-full bg-white border border-[#BBF7D0] text-[#15803D] flex items-center justify-center shrink-0 active:scale-95 transition-transform"
                title="Hear question"
                aria-label="Hear question aloud"
              >
                <Volume2 className="w-3.5 h-3.5" strokeWidth={2} />
              </button>
            </div>

            <span className="inline-flex items-center rounded-full bg-white/90 border border-[#BBF7D0] px-2 py-0.5 text-[9.5px] font-extrabold text-[#15803D]">
              {turnContext.hintPillLabel}
            </span>
          </div>

          {(phase === 'ANSWERER_WRITE' || phase === 'ANSWERER_SPEAK') && (
            <div
              className={`shrink-0 rounded-2xl border px-2.5 py-1 flex items-center gap-1 num-tabular transition-colors ${
                timeLeftSec <= 7
                  ? 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
                  : 'bg-white border-[#BBF7D0] text-[#15803D]'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span className="text-sm font-black">{Math.ceil(timeLeftSec)}s</span>
            </div>
          )}
        </div>

        {(phase === 'ANSWERER_WRITE' || phase === 'ANSWERER_SPEAK') && (
          <div className="h-1.5 rounded-full bg-slate-200/80 overflow-hidden">
            <div
              className={`h-full rounded-full transition-[width] duration-200 ${
                timeLeftSec <= 7 ? 'bg-[#EF4444]' : 'bg-[#10B981]'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}
      </div>

      {/* Animated Stage Body */}
      <AnimatePresence mode="wait">
        {phase === 'ANSWERER_WRITE' && (
          <m.div
            key="answerer-write"
            initial={stageMotion.initial}
            animate={stageMotion.animate}
            exit={stageMotion.exit}
            transition={stageTransition}
            className="rounded-3xl bg-white/95 border border-slate-900/10 shadow-[0_8px_22px_rgba(15,23,42,0.05)] p-3.5 space-y-2.5 focus-within:border-[#34D399] transition-colors"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[13.5px] font-black text-[#0F172A] leading-tight">
                  Write a direct answer
                </p>
                <p className="text-[11px] font-semibold text-[#64748B] leading-snug">
                  Respond clearly in one sentence (6–35 words).
                </p>
              </div>
              <span
                className={`shrink-0 text-[10.5px] font-black num-tabular px-2 py-0.5 rounded-lg border ${
                  wordCount > 35
                    ? 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
                    : wordCount >= 6
                    ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                    : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#64748B]'
                }`}
              >
                {wordCount}/35
              </span>
            </div>

            <textarea
              value={answerText}
              rows={3}
              autoFocus
              autoCorrect="off"
              spellCheck={false}
              placeholder="Type your answer here..."
              onChange={(e) => onChangeAnswer(e.target.value)}
              onPaste={(e) => {
                e.preventDefault();
                onPasteBlocked();
              }}
              onDrop={(e) => {
                e.preventDefault();
                onPasteBlocked();
              }}
              className="w-full rounded-2xl border-2 border-[#CBD5E1] focus:border-[#10B981] focus:outline-none bg-[#F8FAFC] px-3.5 py-2.5 text-[15px] font-bold text-[#0F172A] leading-snug resize-none transition-colors"
            />

            {pasteWarning && (
              <div className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] px-3 py-1.5 flex items-center gap-2 text-[11px] font-bold text-[#B45309]">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{pasteWarning}</span>
              </div>
            )}
          </m.div>
        )}

        {phase === 'ANSWERER_SPEAK' && (
          <m.div
            key="answerer-speak"
            initial={stageMotion.initial}
            animate={stageMotion.animate}
            exit={stageMotion.exit}
            transition={stageTransition}
            className="rounded-3xl bg-white/95 border border-slate-900/10 shadow-[0_8px_22px_rgba(15,23,42,0.05)] p-3.5 space-y-2.5"
          >
            <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[10px] font-black uppercase tracking-wider">
                <span className="inline-flex items-center gap-1.5 text-[#64748B]">
                  <Lock className="w-3 h-3" />
                  <span>Answer Locked</span>
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border num-tabular ${
                    isRecording
                      ? 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
                      : 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isRecording ? 'bg-[#EF4444]' : 'bg-[#10B981]'
                    }`}
                  />
                  <span>
                    {isRecording
                      ? `Recording · ${recordElapsedSec.toFixed(1)}s / ${VOX_MAX_RECORD_SEC}s`
                      : 'Mic Ready'}
                  </span>
                </span>
              </div>
              <p className="text-[16px] font-black text-[#0F172A] leading-snug select-none">
                {displayTokens.join(' ')}
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-center">
                <LiveWaveform120 active={isRecording} getLevel={getLiveLevel} accentColor="#10B981" />
              </div>
              {isRecording && (
                <div className="h-1 rounded-full bg-slate-200/90 overflow-hidden mx-6">
                  <div
                    className="h-full rounded-full bg-[#EF4444] transition-[width] duration-200"
                    style={{ width: `${capturePct}%` }}
                  />
                </div>
              )}
            </div>

            {isRecording && silenceAlert ? (
              <div className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] px-3 py-1.5 flex items-center justify-center gap-2 text-[11px] font-bold text-[#B45309]">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>No voice detected — speak closer or check your mic.</span>
              </div>
            ) : (
              <p className="text-[11px] font-bold text-[#64748B] text-center">
                Read clearly at a steady pace (aim for 3–8 seconds).
              </p>
            )}

            {micError && (
              <div className="rounded-2xl bg-[#FEF2F2] border border-[#FECACA] px-3 py-1.5 flex items-center gap-2 text-[11px] font-bold text-[#DC2626]">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{micError}</span>
              </div>
            )}
          </m.div>
        )}

        {phase === 'ANSWERER_AUDIT' && (
          <m.div
            key="answerer-audit"
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.08 } }}
            className="rounded-3xl bg-white/95 border border-slate-900/10 shadow-[0_8px_22px_rgba(15,23,42,0.05)] p-5 text-center space-y-2.5"
          >
            {auditError ? (
              <>
                <div className="w-11 h-11 rounded-2xl bg-[#FEF2F2] border border-[#FECACA] mx-auto flex items-center justify-center">
                  <AlertTriangle className="w-5 h-5 text-[#DC2626]" />
                </div>
                <h3 className="text-base font-black text-[#0F172A]">Evaluation Unavailable</h3>
                <p className="text-xs font-semibold text-[#64748B]">{auditError}</p>
                {auditErrorCode && (
                  <span className="inline-block px-2 py-0.5 rounded-full bg-[#FEF2F2] border border-[#FECACA] text-[9.5px] font-black text-[#B91C1C]">
                    {auditErrorCode}
                  </span>
                )}
                {onRetryAudit && (
                  <button
                    type="button"
                    onClick={onRetryAudit}
                    className="tactile-25d tactile-25d-interactive mt-1 h-10 px-5 rounded-xl bg-[#10B981] border-[#059669] text-white text-xs font-black"
                    style={{ ['--lip-color' as string]: '#059669' }}
                  >
                    Try Again
                  </button>
                )}
              </>
            ) : (
              <>
                <div className="w-11 h-11 rounded-2xl bg-[#F0FDF4] border border-[#BBF7D0] mx-auto flex items-center justify-center animate-pulse">
                  <Sparkles className="w-5 h-5 text-[#059669]" />
                </div>
                <h3 className="text-base font-black text-[#0F172A]">Preparing Your Results</h3>
                <p className="text-[11px] font-bold text-[#64748B]">
                  Uploading · Listening · Scoring criteria
                </p>
              </>
            )}
          </m.div>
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

      {/* Action CTA (Verdict CTA lives inside RoundVerdictView to eliminate exit flash) */}
      {(phase === 'ANSWERER_WRITE' || phase === 'ANSWERER_SPEAK') && (
        <div className="space-y-1">
          {phase === 'ANSWERER_WRITE' && (
            <>
              <button
                type="button"
                disabled={!canLock}
                onClick={onLockAnswer}
                className={`tactile-25d tactile-25d-interactive w-full h-12 rounded-2xl text-sm font-black inline-flex items-center justify-center gap-2 ${
                  canLock
                    ? 'bg-[#10B981] border-[#059669] text-white'
                    : 'bg-[#E2E8F0] border-[#CBD5E1] text-[#94A3B8] cursor-not-allowed'
                }`}
                style={{ ['--lip-color' as string]: canLock ? '#059669' : '#CBD5E1' }}
              >
                <Lock className="w-4 h-4" />
                <span>Confirm Answer</span>
              </button>
              {!canLock && (
                <p className="text-[10.5px] font-bold text-[#64748B] text-center">{disabledHint}</p>
              )}
            </>
          )}

          {phase === 'ANSWERER_SPEAK' && (
            isRecording ? (
              <div className="flex items-center gap-2">
                {onCancelRecord && (
                  <button
                    type="button"
                    onClick={onCancelRecord}
                    className="tactile-25d tactile-25d-interactive h-12 px-4 rounded-2xl bg-white border-[#CBD5E1] text-[#475569] text-xs font-black inline-flex items-center justify-center gap-1.5 shrink-0"
                    style={{ ['--lip-color' as string]: '#CBD5E1' }}
                  >
                    <RotateCcw className="w-3.5 h-3.5" strokeWidth={2.3} />
                    <span>Retake</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onToggleRecord}
                  className="tactile-25d tactile-25d-interactive flex-1 h-12 rounded-2xl bg-[#EF4444] border-[#DC2626] text-white text-sm font-black inline-flex items-center justify-center gap-2"
                  style={{ ['--lip-color' as string]: '#DC2626' }}
                >
                  <Square className="w-4 h-4 fill-current" />
                  <span>Done Speaking</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onToggleRecord}
                className="tactile-25d tactile-25d-interactive w-full h-12 rounded-2xl bg-[#10B981] border-[#059669] text-white text-sm font-black inline-flex items-center justify-center gap-2"
                style={{ ['--lip-color' as string]: '#059669' }}
              >
                <Mic className="w-4 h-4" />
                <span>Tap to Speak</span>
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}
