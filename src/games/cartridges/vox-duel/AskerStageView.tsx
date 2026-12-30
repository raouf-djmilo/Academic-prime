// Vox Duel v2 — Zero-Friction Luminous Slate Asker Stage View
// - 2-Second Comprehension Architecture (3 calm zones, zero redundant metadata, zero scroll)
// - Unified Dynamic Mission Strip: replaces clashing TRY/Avoid + verbose challenge card
// - Case-insensitive word-boundary + inflection matching via challengeEngine.textContainsWordOrStem
// - Telegram WebView (375px) visualViewport keyboard adaptation keeps Confirm Question visible
// - Pure Lucide icons only (TOTAL_EMOJIS: 0, BLUR_CLASS_HITS: 0)
import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  Ban,
  Check,
  HelpCircle,
  Lightbulb,
  Lock,
  Mic,
  PenLine,
  Plus,
  RotateCcw,
  ShieldAlert,
  Square,
  Target,
} from 'lucide-react';
import { LiveWaveform120 } from './LiveWaveform120';
import { EvaluationLoadingCard } from './EvaluationLoadingCard';
import { RoundVerdictView } from './RoundVerdictView';
import {
  evaluateLocalChallenge,
  resolveChallengeDisplayWords,
  textContainsWordOrStem,
} from './challengeEngine';
import type { ChallengeSpec, LadderMode } from './challengeMatrix';
import { hasQuestionCue, runStage0TextGate, tokenizeWords } from './textUtils';
import { VOX_MAX_RECORD_SEC } from './voiceCapture';
import type { AskerAuditResult, TopicCard, VoxPhase } from './types';

interface AskerStageViewProps {
  round?: number;
  totalRounds?: number;
  ladderMode?: LadderMode;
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
  verdictReadyCount?: number;
  verdictIAmReady?: boolean;
  shareBreakdown?: boolean;
  privacyBusy?: boolean;
  onToggleSharePrivacy?: (nextShared: boolean) => void;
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
  onSkipSpeakTextOnly?: () => void;
  onCompleteTurn: () => void;
}

const STAGE_STEPS = [
  { key: 'write', label: '1 Write' },
  { key: 'speak', label: '2 Speak' },
  { key: 'results', label: '3 Results' },
] as const;

const SHORT_ASKER_DIRECTIVES: Record<string, string> = {
  open_wh: 'Start with What, Why, How, Where, or When',
  personal_angle: 'Ask directly using "you" or "your"',
  everyday_habit: 'Use usually, often, always, or every day',
  past_memory: 'Ask in Past Simple (did / was / were)',
  future_plan: 'Ask in Future tense (will / going to)',
  give_reason: 'Ask "Why" or include "reason"',
  add_example: 'Include "example", "such as", or "like"',
  compare_two: 'Compare two choices (better / prefer)',
  advice_mode: 'Ask for advice using "should" or "ought to"',
  hypothetical_if: 'Use "If you could" or "Would you"',
  two_sides: 'Show contrast (although / however / while)',
  cause_effect: 'Ask how one factor affects another',
  boss_if_reason: 'Use if / would AND ask why / reason',
  boss_precision_sprint: 'Target 80%+ accuracy at 100-165 WPM',
};

export function AskerStageView({
  round = 1,
  totalRounds = 2,
  ladderMode,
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
  verdictReadyCount = 0,
  verdictIAmReady = false,
  shareBreakdown = false,
  privacyBusy = false,
  onToggleSharePrivacy,
  onShadowActiveChange,
  shadowRecovery = null,
  onChangeQuestion,
  onPasteBlocked,
  onLockQuestion,
  onToggleRecord,
  onCancelRecord,
  onSkipSpeakTextOnly,
  onCompleteTurn,
}: AskerStageViewProps) {
  const [showAngleHint, setShowAngleHint] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const prefersReducedMotion = Boolean(useReducedMotion());

  // Adapt vertical density when Telegram mobile WebView keyboard shrinks visualViewport
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const baseHeight = Math.max(window.innerHeight || 0, vv.height || 0);
    const onResize = () => {
      const shrink = baseHeight - vv.height;
      setKeyboardOpen(shrink > 120 || vv.height < 500);
    };
    onResize();
    vv.addEventListener('resize', onResize);
    return () => {
      vv.removeEventListener('resize', onResize);
    };
  }, []);

  // Hide bottom Voice Dock only while keyboard is open during Asker writing (keeps WebRTC call live)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const compact = phase === 'ASKER_WRITE' && keyboardOpen;
    window.dispatchEvent(new CustomEvent('pa_vox_write_keyboard', { detail: { compact } }));
    return () => {
      window.dispatchEvent(new CustomEvent('pa_vox_write_keyboard', { detail: { compact: false } }));
    };
  }, [phase, keyboardOpen]);

  const oppShortLabel = useMemo(() => {
    const raw = (scoreboard?.oppLabel || opponentName || 'Opp').trim().split(/\s+/)[0] || 'Opp';
    return raw.length > 8 ? `${raw.slice(0, 7)}...` : raw;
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
  const stage0Check = useMemo(
    () =>
      wordCount >= 3 && wordCount <= 26
        ? runStage0TextGate({ role: 'asker', text: questionText, enforceConfirmMin: true })
        : { ok: false },
    [questionText, wordCount]
  );
  const canLock = wordCount >= 3 && wordCount <= 26 && stage0Check.ok;
  const showSoftQuestionTip = wordCount >= 3 && !hasQuestionCue(questionText);

  const liveChallengeEval = useMemo(
    () =>
      challenge
        ? evaluateLocalChallenge({ challenge, role: 'asker', text: questionText, topic })
        : null,
    [challenge, questionText, topic]
  );

  const resolvedWords = useMemo(
    () => (challenge ? resolveChallengeDisplayWords(challenge, topic) : { forbiddenWords: [], requiredWords: [] }),
    [challenge, topic]
  );

  const resolvedLadder: LadderMode = ladderMode || topic.ladder || 'standard';
  const domainLabel = topic.isCustomIdea
    ? String(topic.category || 'Custom Idea')
    : String(topic.domain || topic.category || 'Topic');
  const angleText = String(topic.angle || topic.ideaPrompt || topic.hint || '').trim();
  const showAngleLine = Boolean(angleText && angleText.toLowerCase() !== topic.title.trim().toLowerCase());
  const starterText = topic.starterCue || topic.exampleStarter || 'How do you think about...';

  const cleanClassicHelpers = useMemo(() => {
    const list = topic.helperWords || (topic.targetWords ? topic.targetWords.slice(0, 2) : []);
    return list.filter((w): w is string => Boolean(w && w.trim())).slice(0, 2);
  }, [topic]);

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
      : wordCount >= 3 && !stage0Check.ok && stage0Check.reason
      ? stage0Check.reason
      : 'Write at least 3 words to confirm your question.';

  const insertWordIntoQuestion = (word: string) => {
    if (textContainsWordOrStem(questionText, word)) return;
    const trimmed = questionText.trimEnd();
    onChangeQuestion(trimmed ? `${trimmed} ${word}` : word);
  };

  const renderUnifiedMissionStrip = () => {
    // Clean Classic or no challenge: show optional quiet helper chips only (zero redundant card)
    if (!challenge || challenge.id === 'clean_classic') {
      if (cleanClassicHelpers.length === 0) return null;
      return (
        <div className="flex items-center gap-1.5 flex-wrap px-0.5">
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#94A3B8]">
            Ideas:
          </span>
          {cleanClassicHelpers.map((word) => {
            const used = textContainsWordOrStem(questionText, word);
            return (
              <button
                key={word}
                type="button"
                onClick={() => insertWordIntoQuestion(word)}
                className={`h-6 px-2.5 rounded-full text-[11px] font-bold border inline-flex items-center gap-1 transition-colors active:scale-95 ${
                  used
                    ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
                    : 'bg-white border-[#E2E8F0] text-[#0369A1] hover:border-[#7DD3FC]'
                }`}
              >
                {used ? (
                  <Check className="w-3 h-3" strokeWidth={2.5} />
                ) : (
                  <Plus className="w-3 h-3" strokeWidth={2.2} />
                )}
                <span>{word}</span>
              </button>
            );
          })}
        </div>
      );
    }

    if (!liveChallengeEval) return null;

    const isTaboo =
      challenge.id === 'taboo_single' ||
      challenge.id === 'taboo_double' ||
      challenge.id === 'boss_past_taboo';
    const isPower = challenge.id === 'power_word' || challenge.id === 'boss_future_power';
    const isPass = liveChallengeEval.status === 'pass';
    const isFail = liveChallengeEval.status === 'fail';

    // Custom idea with power_word has no locked word — avoid empty chip
    if (isPower && resolvedWords.requiredWords.length === 0 && challenge.id === 'power_word') {
      return null;
    }

    return (
      <div
        className={`rounded-2xl border px-3 py-2 flex items-center justify-between gap-2 transition-colors ${
          isPass
            ? 'bg-[#ECFDF5] border-[#A7F3D0]'
            : isFail
            ? 'bg-[#FFF1F2] border-[#FECDD3]'
            : 'bg-[#F8FAFC] border-[#E2E8F0]'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
          <span
            className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 ${
              isPass
                ? 'bg-[#D1FAE5] border-[#A7F3D0] text-[#047857]'
                : isFail
                ? 'bg-[#FFE4E6] border-[#FECDD3] text-[#BE123C]'
                : isTaboo
                ? 'bg-white border-[#E2E8F0] text-[#BE123C]'
                : 'bg-white border-[#E2E8F0] text-[#0284C7]'
            }`}
          >
            {isPass ? (
              <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
            ) : isTaboo ? (
              <Ban className="w-3.5 h-3.5" strokeWidth={2.2} />
            ) : (
              <Target className="w-3.5 h-3.5" strokeWidth={2.2} />
            )}
          </span>

          {isPower && resolvedWords.requiredWords.length > 0 ? (
            <div className="flex items-center gap-1.5 flex-wrap min-w-0 flex-1">
              <span className="text-[11.5px] font-bold text-[#334155] whitespace-normal break-words">
                {challenge.id === 'boss_future_power' ? 'Future + use' : 'Use word'}
              </span>
              {resolvedWords.requiredWords.map((word) => {
                const used = textContainsWordOrStem(questionText, word);
                return (
                  <button
                    key={word}
                    type="button"
                    onClick={() => insertWordIntoQuestion(word)}
                    className={`h-6 px-2.5 rounded-full text-[11px] font-extrabold border inline-flex items-center gap-1 transition-colors active:scale-95 ${
                      used
                        ? 'bg-[#D1FAE5] border-[#6EE7B7] text-[#047857]'
                        : 'bg-white border-[#BAE6FD] text-[#0369A1] hover:border-[#38BDF8]'
                    }`}
                  >
                    {used ? (
                      <Check className="w-3 h-3" strokeWidth={2.6} />
                    ) : (
                      <Plus className="w-3 h-3" strokeWidth={2.3} />
                    )}
                    <span>{word}</span>
                  </button>
                );
              })}
            </div>
          ) : isTaboo && resolvedWords.forbiddenWords.length > 0 ? (
            <div className="flex items-center gap-1.5 flex-wrap min-w-0 flex-1">
              <span className="text-[11.5px] font-bold text-[#334155] whitespace-normal break-words">
                {challenge.id === 'boss_past_taboo' ? 'Past tense · avoid' : 'Avoid'}
              </span>
              {resolvedWords.forbiddenWords.map((word) => {
                const hit = textContainsWordOrStem(questionText, word);
                return (
                  <span
                    key={word}
                    className={`h-6 px-2 rounded-full text-[11px] font-extrabold border inline-flex items-center ${
                      hit
                        ? 'bg-[#FFE4E6] border-[#FDA4AF] text-[#BE123C] line-through'
                        : 'bg-white border-[#E2E8F0] text-[#475569]'
                    }`}
                  >
                    {word}
                  </span>
                );
              })}
            </div>
          ) : (
            <p className="text-[11.5px] font-bold text-[#0F172A] leading-snug min-w-0 flex-1 whitespace-normal break-words">
              {SHORT_ASKER_DIRECTIVES[challenge.id] || liveChallengeEval.detail}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {challenge.coinMultiplier > 1 && (
            <span className="text-[11px] font-black text-[#059669] num-tabular">
              x{challenge.coinMultiplier.toFixed(2)}
            </span>
          )}
          {isPass && (
            <span className="rounded-full px-2 py-0.5 text-[10px] font-extrabold bg-[#D1FAE5] text-[#047857]">
              Met
            </span>
          )}
          {isFail && (
            <span className="rounded-full px-2 py-0.5 text-[10px] font-extrabold bg-[#FFE4E6] text-[#BE123C]">
              {isTaboo ? 'Fix' : 'Add'}
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className={`flex flex-col ${keyboardOpen ? 'gap-2 pb-2' : 'gap-2.5 pb-3'}`}>
      {/* Unified Single-Row Step Indicator + Single Right Pill */}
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

      {/* Hairline timer bar ONLY during write phase */}
      {phase === 'ASKER_WRITE' && (
        <div className="h-[2.5px] -mt-1.5 rounded-full bg-[#E2E8F0] overflow-hidden">
          <div
            className={`h-full rounded-full transition-[width] duration-200 ${
              timeLeftSec <= 7 ? 'bg-[#EF4444]' : 'bg-[#0284C7]'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}

      {/* Zone 1: Clean Topic Anchor (Domain only — Ladder hidden in active play, enlarged Topic title) */}
      {(phase === 'ASKER_WRITE' || phase === 'ASKER_SPEAK') && (
        <section className={`flex flex-col ${keyboardOpen ? 'gap-0.5' : 'gap-1'} px-0.5`}>
          <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.05em] text-[#0284C7]">
            <PenLine className="w-3 h-3 shrink-0 text-[#0284C7]" strokeWidth={2.1} />
            <span className="truncate">{domainLabel}</span>
          </div>
          <h2
            className={`font-black text-[#0F172A] tracking-[-0.025em] leading-tight ${
              phase === 'ASKER_WRITE'
                ? keyboardOpen
                  ? 'text-[20px]'
                  : 'text-[24px]'
                : 'text-[22px]'
            }`}
          >
            {topic.title}
          </h2>
          {phase === 'ASKER_WRITE' && showAngleLine && (
            <p
              className={`font-medium text-[#475569] leading-snug ${
                keyboardOpen ? 'text-[12px] line-clamp-1' : 'text-[12.5px]'
              }`}
            >
              {angleText}
            </p>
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
            className={`flex flex-col ${keyboardOpen ? 'gap-2' : 'gap-2.5'}`}
          >
            {/* Zone 2: Single Unified Mission Strip (Zero duplicate boxes, zero TRY/Avoid conflict) */}
            {renderUnifiedMissionStrip()}

            {/* Zone 3: Focused Writing Sheet */}
            <div
              className={`rounded-[22px] bg-white border border-[#E2E8F0] focus-within:border-[#0EA5E9] shadow-[0_4px_14px_rgba(15,23,42,0.03)] flex flex-col justify-between transition-colors ${
                keyboardOpen ? 'p-3 min-h-[104px]' : 'p-3.5 min-h-[136px]'
              }`}
            >
              <textarea
                value={questionText}
                rows={keyboardOpen ? 3 : 4}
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
                className="w-full bg-transparent border-0 p-0 focus:ring-0 focus:outline-none text-[16.5px] font-medium text-[#0F172A] placeholder:text-[#94A3B8] leading-relaxed resize-none"
              />

              <div className="space-y-2 pt-2">
                {showAngleHint && (
                  <div className="pt-2 border-t border-[#F1F5F9] flex items-start gap-2 text-[12px] font-medium text-[#0369A1]">
                    <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#0284C7]" strokeWidth={1.8} />
                    <span>{starterText}</span>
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

                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setShowAngleHint((prev) => !prev)}
                    className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors active:scale-95 ${
                      showAngleHint
                        ? 'bg-[#EFF6FF] text-[#0284C7]'
                        : 'bg-[#F8FAFC] text-[#64748B] hover:text-[#0F172A]'
                    }`}
                    aria-label="Toggle question idea hint"
                    title="Need a starter?"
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
            <section className="rounded-3xl bg-white border border-[#E2E8F0] px-6 py-6 space-y-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                <Lock className="w-3.5 h-3.5" strokeWidth={1.8} />
                <span>Question Locked</span>
              </div>
              <p className="text-[21px] font-semibold text-[#0F172A] leading-relaxed select-none">
                {displayTokens.join(' ')}
              </p>
            </section>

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
                <div className="rounded-2xl bg-[#FEF2F2] px-3 py-2.5 space-y-2 text-[12px] font-medium text-[#DC2626]">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.8} />
                    <span>{micError}</span>
                  </div>
                  {onSkipSpeakTextOnly && (
                    <button
                      type="button"
                      onClick={onSkipSpeakTextOnly}
                      className="w-full h-8 rounded-xl bg-white border border-[#FECACA] text-[#B91C1C] text-[11.5px] font-bold hover:bg-[#FFF5F5] active:scale-[0.98] transition-colors"
                    >
                      Continue without voice (text only)
                    </button>
                  )}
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
            ladderMode={resolvedLadder}
            shareBreakdown={shareBreakdown}
            privacyBusy={privacyBusy}
            onToggleSharePrivacy={onToggleSharePrivacy}
            onContinue={onCompleteTurn}
            continueLabel={completeLabel}
            transitionCountdownSec={transitionCountdownSec}
            readyCount={verdictReadyCount}
            iAmReady={verdictIAmReady}
            waitingPartnerName={opponentName}
            onShadowActiveChange={onShadowActiveChange}
            shadowRecovery={shadowRecovery}
          />
        )}
      </AnimatePresence>

      {/* Primary Action Controls — Sticky & tappable above keyboard on 375px WebView */}
      {(phase === 'ASKER_WRITE' || phase === 'ASKER_SPEAK') && (
        <div
          className={`space-y-1 pt-0.5 ${
            phase === 'ASKER_WRITE' && keyboardOpen ? 'sticky bottom-1 z-20 bg-[#F8FAFC] pt-1' : ''
          }`}
        >
          {phase === 'ASKER_WRITE' && (
            <>
              <button
                type="button"
                disabled={!canLock}
                onClick={onLockQuestion}
                className={`w-full h-[48px] rounded-2xl text-[14px] font-black uppercase tracking-wide inline-flex items-center justify-center gap-2 transition-colors ${
                  canLock
                    ? 'tactile-25d tactile-25d-interactive bg-[#0EA5E9] border-[#0284C7] text-white'
                    : 'bg-[#E2E8F0] text-[#94A3B8] cursor-not-allowed'
                }`}
                style={canLock ? { ['--lip-color' as string]: '#0284C7' } : undefined}
              >
                <Lock className="w-4 h-4" strokeWidth={2.2} />
                <span>Confirm Question</span>
              </button>
              {!canLock && !keyboardOpen && (
                <p className="text-[11px] font-normal text-[#64748B] text-center">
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
