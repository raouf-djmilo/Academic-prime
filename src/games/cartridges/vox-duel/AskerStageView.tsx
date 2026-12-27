// Apple Calm + Google Gemini Luminous Slate View for VoxDuel Asker Role (Revision 34)
// - Unified single-row step nav: 1 Write · 2 Speak · 3 Results + single timer/score pill (no duplicated headers!)
// - Open topic typography directly on #F8FAFC canvas (zero box-inside-box borders)
// - Unclipped full-width Gemini challenge banner (ZERO truncate!)
// - Clean open white writing sheet (borderless textarea, "?" hint toggle, explicit "X / 26 words")
// - Speak stage: ONE single 12s progress bar inside the Mic Capsule during active recording (zero double red bars!)
import React, { useMemo, useState } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  HelpCircle,
  Lightbulb,
  Lock,
  Mic,
  PenLine,
  RotateCcw,
  ShieldAlert,
  Square,
} from 'lucide-react';
import { LiveWaveform120 } from './LiveWaveform120';
import { EvaluationLoadingCard } from './EvaluationLoadingCard';
import { RoundVerdictView } from './RoundVerdictView';
import { evaluateLocalChallenge } from './challengeEngine';
import type { ChallengeSpec } from './challengeMatrix';
import { formatSkillLabel, hasQuestionCue, tokenizeWords } from './textUtils';
import { VOX_MAX_RECORD_SEC } from './voiceCapture';
import type { AskerAuditResult, TopicCard, VoxPhase } from './types';

interface AskerStageViewProps {
  round?: number;
  totalRounds?: number;
  scoreboard?: { myLabel: string; myTotal: number; oppLabel: string; oppTotal: number } | null;
  phase: VoxPhase;
  topic: TopicCard;
  challenge?: ChallengeSpec | null;
  timeLeftSec: number;
  writeTotalSec: number;
  speakTotalSec: number;
  questionText: string;
  pasteWarning: string | null;
  isRecording: boolean;
  isStartingMic?: boolean;
  silenceAlert?: boolean;
  recordElapsedSec: number;
  getLiveLevel: () => number;
  micError: string | null;
  auditResult: AskerAuditResult | null;
  auditError?: string | null;
  auditErrorCode?: string | null;
  onRetryAudit?: () => void;
  opponentName: string | null;
  completeLabel?: string;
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
  onChangeQuestion: (nextText: string) => void;
  onPasteBlocked: () => void;
  onLockQuestion: () => void;
  onToggleRecord: () => void;
  onCancelRecord?: () => void;
  onCompleteTurn: () => void;
}

const STAGE_STEPS = [
  { key: 'write', label: '1 Write' },
  { key: 'speak', label: '2 Speak' },
  { key: 'results', label: '3 Results' },
] as const;

function GeminiMiniStar({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="paAskerGeminiGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#0EA5E9" />
          <stop offset="100%" stopColor="#6366F1" />
        </linearGradient>
      </defs>
      <path
        fill="url(#paAskerGeminiGrad)"
        d="M12 2C12.45 7.55 16.45 11.55 22 12C16.45 12.45 12.45 16.45 12 22C11.55 16.45 7.55 12.45 2 12C7.55 11.55 11.55 7.55 12 2Z"
      />
    </svg>
  );
}

export function AskerStageView({
  round = 1,
  totalRounds = 2,
  scoreboard = null,
  phase,
  topic,
  challenge = null,
  timeLeftSec,
  writeTotalSec,
  speakTotalSec,
  questionText,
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
  opponentName,
  completeLabel = 'Continue to Answer Turn',
  transitionCountdownSec = null,
  onShadowActiveChange,
  shadowRecovery = null,
  onChangeQuestion,
  onPasteBlocked,
  onLockQuestion,
  onToggleRecord,
  onCancelRecord,
  onCompleteTurn,
}: AskerStageViewProps) {
  const [showAngleHint, setShowAngleHint] = useState(false);
  const prefersReducedMotion = Boolean(useReducedMotion());

  const oppShortLabel = useMemo(() => {
    const raw = (scoreboard?.oppLabel || opponentName || 'Opp').trim().split(/\s+/)[0] || 'Opp';
    return raw.length > 8 ? `${raw.slice(0, 7)}…` : raw;
  }, [scoreboard?.oppLabel, opponentName]);

  const displayTokens = useMemo(() => {
    const raw = questionText.trim().split(/\s+/).filter(Boolean);
    const out: string[] = [];
    for (const tok of raw) {
      if (!/[a-z0-9]/i.test(tok)) {
        if (out.length > 0) out[out.length - 1] += tok;
        continue;
      }
      out.push(tok);
    }
    return out;
  }, [questionText]);

  const wordCount = useMemo(() => tokenizeWords(questionText).length, [questionText]);
  const canLock = wordCount >= 3 && wordCount <= 26;
  const showSoftQuestionTip = wordCount >= 3 && !hasQuestionCue(questionText);
  const focusLabel =
    topic.hlrFocus && topic.hlrFocus.length > 0 ? formatSkillLabel(topic.hlrFocus[0]) : null;
  const liveChallengeEval = useMemo(
    () =>
      challenge
        ? evaluateLocalChallenge({ challenge, role: 'asker', text: questionText, topic })
        : null,
    [challenge, questionText, topic]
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

  const activeStepIndex =
    phase === 'ASKER_SPEAK'
      ? 1
      : phase === 'ASKER_AUDIT' || phase === 'ASKER_VERDICT'
      ? 2
      : 0;

  const progressPct =
    phase === 'ASKER_WRITE'
      ? Math.max(0, Math.min(100, (timeLeftSec / writeTotalSec) * 100))
      : phase === 'ASKER_SPEAK'
      ? Math.max(0, Math.min(100, (timeLeftSec / speakTotalSec) * 100))
      : 100;

  const capturePct = Math.max(0, Math.min(100, (recordElapsedSec / VOX_MAX_RECORD_SEC) * 100));

  const disabledHint =
    wordCount > 26
      ? 'Keep it concise — 26 words maximum.'
      : 'Write at least 3 words to confirm your question.';

  return (
    <div className="flex flex-col gap-3.5 pb-4">
      {/* Unified Single-Row Step Indicator + Single Right Pill (no double timers, no box stack) */}
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <nav
          className="inline-flex items-center gap-1.5 text-[12.5px] font-medium shrink-0"
          role="tablist"
          aria-label="Round progress"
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
                      ? 'text-[#0284C7] font-semibold'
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

        {/* Right contextual slot: single timer in Write / Mic Ready, clean quiet state while recording, score in Results */}
        {phase === 'ASKER_WRITE' ? (
          <span
            className={`h-7 px-3 rounded-full text-[12px] font-semibold inline-flex items-center num-tabular shrink-0 border transition-colors ${
              timeLeftSec <= 7
                ? 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
                : 'bg-[#EFF6FF] border-[#DBEAFE] text-[#0284C7]'
            }`}
          >
            {Math.ceil(timeLeftSec)}s
          </span>
        ) : phase === 'ASKER_SPEAK' ? (
          isRecording ? (
            <span className="text-[11.5px] font-medium text-[#64748B] num-tabular shrink-0">
              {Math.ceil(timeLeftSec)}s left
            </span>
          ) : (
            <span className="h-7 px-3 rounded-full bg-[#EFF6FF] border border-[#DBEAFE] text-[11.5px] font-semibold text-[#0284C7] inline-flex items-center num-tabular shrink-0">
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

      {/* Subtle hairline timer bar ONLY during write phase (hidden during active recording so ZERO double red bars!) */}
      {phase === 'ASKER_WRITE' && (
        <div className="h-[2.5px] -mt-2 rounded-full bg-[#E2E8F0] overflow-hidden">
          <div
            className={`h-full rounded-full transition-[width] duration-200 ${
              timeLeftSec <= 7 ? 'bg-[#EF4444]' : 'bg-[#0284C7]'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}

      {/* Open Topic Typography + Interactive Keyword Hint Chips (fits cleanly on 390x844) */}
      {(phase === 'ASKER_WRITE' || phase === 'ASKER_SPEAK') && (
        <section className="flex flex-col gap-1 px-0.5">
          <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.04em] text-[#0284C7] flex-wrap">
            <PenLine className="w-3 h-3 shrink-0 text-[#0284C7]" strokeWidth={2.1} />
            <span>
              {topic.category} · Asker
              {topic.cefr ? ` · ${topic.cefr}` : ''}
            </span>
            {focusLabel && phase === 'ASKER_WRITE' && (
              <span className="text-[#64748B] font-medium normal-case tracking-normal">
                · {focusLabel}
              </span>
            )}
          </div>
          <h2
            className={`font-black text-[#0F172A] tracking-[-0.025em] leading-tight ${
              phase === 'ASKER_WRITE' ? 'text-[23px]' : 'text-[20px]'
            }`}
          >
            {topic.title}
          </h2>
          {phase === 'ASKER_WRITE' && (
            <div className="space-y-1.5 pt-0.5">
              <p className="text-[12px] font-medium text-[#64748B] leading-snug">
                {topic.ideaPrompt || topic.hint}
              </p>
              {((topic.targetWords && topic.targetWords.length > 0) ||
                (topic.tabooWords && topic.tabooWords.length > 0)) && (
                <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                  {topic.targetWords && topic.targetWords.length > 0 && (
                    <>
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#94A3B8]">
                        Try:
                      </span>
                      {topic.targetWords.slice(0, 3).map((word) => {
                        const used = new RegExp(`\\b${word}\\b`, 'i').test(questionText);
                        return (
                          <button
                            key={word}
                            type="button"
                            onClick={() => {
                              if (used) return;
                              const trimmed = questionText.trimEnd();
                              onChangeQuestion(trimmed ? `${trimmed} ${word}` : word);
                            }}
                            className={`h-6 px-2.5 rounded-full text-[11px] font-bold border transition-colors active:scale-95 ${
                              used
                                ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
                                : 'bg-white border-[#E2E8F0] text-[#0369A1] hover:border-[#7DD3FC]'
                            }`}
                          >
                            {used ? word : `+ ${word}`}
                          </button>
                        );
                      })}
                    </>
                  )}
                  {topic.tabooWords && topic.tabooWords.length > 0 && (
                    <span className="text-[10.5px] font-semibold text-[#94A3B8] pl-0.5">
                      · Avoid: {topic.tabooWords.slice(0, 2).join(', ')}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Animated Stage Body */}
      <AnimatePresence mode="wait">
        {phase === 'ASKER_WRITE' && (
          <m.div
            key="asker-write"
            initial={stageMotion.initial}
            animate={stageMotion.animate}
            exit={stageMotion.exit}
            transition={stageTransition}
            className="flex flex-col gap-2.5"
          >
            {/* Compact Whisper-Quiet Challenge Chip (replaces chunky blue box & old Sparkles icon!) */}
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

            {/* Clean Open Writing Sheet (compact height so Confirm button stays visible above fold!) */}
            <div className="rounded-[24px] bg-white border border-[#E2E8F0] focus-within:border-[#0EA5E9] shadow-[0_4px_14px_rgba(15,23,42,0.03)] p-4 flex flex-col justify-between min-h-[156px] transition-colors">
              <textarea
                value={questionText}
                rows={4}
                autoFocus
                autoCorrect="off"
                spellCheck={false}
                placeholder="Type your question here..."
                onChange={(e) => onChangeQuestion(e.target.value)}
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

              <div className="space-y-2.5 pt-3">
                {showAngleHint && (
                  <div className="pt-2.5 border-t border-[#F1F5F9] flex items-start gap-2 text-[12px] font-medium text-[#0369A1]">
                    <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#0284C7]" strokeWidth={1.8} />
                    <span>{topic.exampleStarter}</span>
                  </div>
                )}

                {pasteWarning && (
                  <div className="rounded-xl bg-[#FFFBEB] px-3 py-1.5 flex items-center gap-2 text-[11.5px] font-medium text-[#B45309]">
                    <ShieldAlert className="w-4 h-4 shrink-0" strokeWidth={1.8} />
                    <span>{pasteWarning}</span>
                  </div>
                )}

                {showSoftQuestionTip && !pasteWarning && !challenge && (
                  <p className="text-[11.5px] font-medium text-[#0284C7]">
                    Tip: Start with a question word or end with &ldquo;?&rdquo;.
                  </p>
                )}

                {challenge && liveChallengeEval?.status === 'fail' && (
                  <p className="text-[11.5px] font-medium text-[#BE123C]">
                    {liveChallengeEval.label}
                  </p>
                )}

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAngleHint((prev) => !prev)}
                    className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors active:scale-95 ${
                      showAngleHint
                        ? 'bg-[#EFF6FF] text-[#0284C7]'
                        : 'bg-[#F8FAFC] text-[#64748B] hover:text-[#0F172A]'
                    }`}
                    aria-label="Toggle question idea hint"
                    title="Need an angle?"
                  >
                    <HelpCircle className="w-4 h-4" strokeWidth={1.8} />
                  </button>
                  <span
                    className={`text-[12.5px] font-medium num-tabular ${
                      wordCount > 26
                        ? 'text-[#DC2626]'
                        : wordCount >= 3
                        ? 'text-[#059669]'
                        : 'text-[#64748B]'
                    }`}
                  >
                    {wordCount} / 26 words
                  </span>
                </div>
              </div>
            </div>
          </m.div>
        )}

        {phase === 'ASKER_SPEAK' && (
          <m.div
            key="asker-speak"
            initial={stageMotion.initial}
            animate={stageMotion.animate}
            exit={stageMotion.exit}
            transition={stageTransition}
            className="flex flex-col gap-3.5"
          >
            {/* Clean Locked Question Sheet (Apple reading comfort) */}
            <section className="rounded-3xl bg-white border border-[#E2E8F0] px-6 py-6 space-y-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                <Lock className="w-3.5 h-3.5" strokeWidth={1.8} />
                <span>Question Locked</span>
              </div>
              <p className="text-[21px] font-semibold text-[#0F172A] leading-relaxed select-none">
                {displayTokens.join(' ')}
              </p>
            </section>

            {/* Unified Gemini Mic Capsule (ONE single 12s progress bar!) */}
            <section className="rounded-3xl bg-[#EFF6FF]/75 border border-[#E2E8F0] p-5 space-y-3.5">
              <div className="flex items-center justify-center gap-2 text-[12px] font-semibold uppercase tracking-[0.03em] num-tabular">
                <span
                  className={`w-2 h-2 rounded-full ${
                    isRecording ? 'bg-[#EF4444]' : 'bg-[#0284C7]'
                  }`}
                />
                <span className={isRecording ? 'text-[#0F172A]' : 'text-[#0284C7]'}>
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
                accentColor="#0284C7"
              />

              {/* Single dedicated recording progress bar */}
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

        {phase === 'ASKER_AUDIT' && (
          <EvaluationLoadingCard
            key="asker-audit"
            role="asker"
            spokenText={questionText}
            error={auditError}
            errorCode={auditErrorCode}
            onRetry={onRetryAudit}
          />
        )}

        {phase === 'ASKER_VERDICT' && auditResult && (
          <RoundVerdictView
            key="asker-verdict"
            role="asker"
            auditResult={auditResult}
            writtenText={questionText}
            onContinue={onCompleteTurn}
            continueLabel={completeLabel}
            transitionCountdownSec={transitionCountdownSec}
            onShadowActiveChange={onShadowActiveChange}
            shadowRecovery={shadowRecovery}
          />
        )}
      </AnimatePresence>

      {/* Primary Action Controls (Calm full-pill iOS/Gemini CTAs) */}
      {(phase === 'ASKER_WRITE' || phase === 'ASKER_SPEAK') && (
        <div className="space-y-1.5 pt-1">
          {phase === 'ASKER_WRITE' && (
            <>
              <button
                type="button"
                disabled={!canLock}
                onClick={onLockQuestion}
                className={`w-full h-[50px] rounded-2xl text-[14px] font-black uppercase tracking-wide inline-flex items-center justify-center gap-2 transition-colors ${
                  canLock
                    ? 'tactile-25d tactile-25d-interactive bg-[#0EA5E9] border-[#0284C7] text-white'
                    : 'bg-[#E2E8F0] text-[#94A3B8] cursor-not-allowed'
                }`}
                style={canLock ? { ['--lip-color' as string]: '#0284C7' } : undefined}
              >
                <Lock className="w-4 h-4" strokeWidth={2.2} />
                <span>Confirm Question</span>
              </button>
              {!canLock && (
                <p className="text-[11.5px] font-normal text-[#64748B] text-center">
                  {disabledHint}
                </p>
              )}
            </>
          )}

          {phase === 'ASKER_SPEAK' && (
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
                  isStartingMic ? 'bg-[#38BDF8] border-[#0EA5E9] cursor-wait' : 'bg-[#0EA5E9] border-[#0284C7]'
                }`}
                style={{ ['--lip-color' as string]: '#0284C7' }}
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
