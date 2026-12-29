// Vox Duel v2 — Zero-Friction Luminous Slate Answerer Stage View
// - Harmonized Unified Dynamic Mission Strip matching AskerStageView (zero T3 clutter, zero TRY/Avoid clash)
// - Case-insensitive word-boundary + inflection matching via challengeEngine.textContainsWordOrStem
// - Telegram WebView (375px) visualViewport keyboard adaptation keeps Confirm Answer visible
// - Pure Lucide icons only (TOTAL_EMOJIS: 0, BLUR_CLASS_HITS: 0), zero autoFocus
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  Ban,
  Check,
  Lock,
  Mic,
  Plus,
  RotateCcw,
  ShieldAlert,
  Square,
  Target,
  Volume2,
} from 'lucide-react';
import { PlayerAvatar } from '../../ui/PlayerAvatar';
import { LiveWaveform120 } from './LiveWaveform120';
import { EvaluationLoadingCard } from './EvaluationLoadingCard';
import { RoundVerdictView } from './RoundVerdictView';
import {
  evaluateLocalChallenge,
  resolveChallengeDisplayWords,
  textContainsWordOrStem,
} from './challengeEngine';
import type { ChallengeSpec, LadderMode } from './challengeMatrix';
import { extractAnswerTurnContext } from './answerIntent';
import { tokenizeWords } from './textUtils';
import { VOX_MAX_RECORD_SEC } from './voiceCapture';
import type { AnswerAuditResult, TopicCard, VoxPhase } from './types';

interface AnswererStageViewProps {
  round: number;
  totalRounds?: number;
  ladderMode?: LadderMode;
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

const SHORT_ANSWERER_DIRECTIVES: Record<string, string> = {
  open_wh: 'Answer directly with at least 6 words',
  personal_angle: 'Include a personal angle (I / my / for me)',
  everyday_habit: 'Use always, usually, often, or sometimes',
  past_memory: 'Reply in Past Simple about a past moment',
  future_plan: 'Reply in Future tense (will / going to)',
  give_reason: 'Explain clearly using because, since, or so that',
  add_example: 'Support with "for example", "such as", or "like"',
  compare_two: 'Compare two options and pick your side',
  advice_mode: 'Give advice using should, shouldn\'t, or better to',
  hypothetical_if: 'Answer the scenario using "would" or "could"',
  two_sides: 'Balance two sides (although / however / but)',
  cause_effect: 'Connect cause and result clearly',
  boss_if_reason: 'Use would / could AND give a reason with because',
  boss_precision_sprint: 'Target 80%+ accuracy at 100-165 WPM',
};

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
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const prefersReducedMotion = Boolean(useReducedMotion());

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

  const oppShortLabel = useMemo(() => {
    const raw = (scoreboard?.oppLabel || watcherName || 'Opp').trim().split(/\s+/)[0] || 'Opp';
    return raw.length > 8 ? `${raw.slice(0, 7)}...` : raw;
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
  const canLock = wordCount >= 6 && wordCount <= 35;
  const liveChallengeEval = useMemo(
    () =>
      challenge
        ? evaluateLocalChallenge({ challenge, role: 'answerer', text: answerText, topic })
        : null,
    [challenge, answerText, topic]
  );
  const resolvedWords = useMemo(
    () => (challenge ? resolveChallengeDisplayWords(challenge, topic) : { forbiddenWords: [], requiredWords: [] }),
    [challenge, topic]
  );
  const cleanClassicHelpers = useMemo(() => {
    if (topic.isCustomIdea) return [];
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

  const insertWordIntoAnswer = (word: string) => {
    if (textContainsWordOrStem(answerText, word)) return;
    const trimmed = answerText.trimEnd();
    onChangeAnswer(trimmed ? `${trimmed} ${word}` : word);
  };

  const renderUnifiedMissionStrip = () => {
    if (!challenge || challenge.id === 'clean_classic') {
      if (cleanClassicHelpers.length === 0) return null;
      return (
        <div className="flex items-center gap-1.5 flex-wrap px-0.5">
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#94A3B8]">
            Ideas:
          </span>
          {cleanClassicHelpers.map((word) => {
            const used = textContainsWordOrStem(answerText, word);
            return (
              <button
                key={word}
                type="button"
                onClick={() => insertWordIntoAnswer(word)}
                className={`h-6 px-2.5 rounded-full text-[11px] font-bold border inline-flex items-center gap-1 transition-colors active:scale-95 ${
                  used
                    ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
                    : 'bg-white border-[#E2E8F0] text-[#047857] hover:border-[#6EE7B7]'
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
                : 'bg-white border-[#E2E8F0] text-[#059669]'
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
                const used = textContainsWordOrStem(answerText, word);
                return (
                  <button
                    key={word}
                    type="button"
                    onClick={() => insertWordIntoAnswer(word)}
                    className={`h-6 px-2.5 rounded-full text-[11px] font-extrabold border inline-flex items-center gap-1 transition-colors active:scale-95 ${
                      used
                        ? 'bg-[#D1FAE5] border-[#6EE7B7] text-[#047857]'
                        : 'bg-white border-[#A7F3D0] text-[#047857] hover:border-[#34D399]'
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
                const hit = textContainsWordOrStem(answerText, word);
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
              {SHORT_ANSWERER_DIRECTIVES[challenge.id] || liveChallengeEval.detail}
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

      {/* Hairline progress bar ONLY during write phase */}
      {phase === 'ANSWERER_WRITE' && (
        <div className="h-[2.5px] -mt-1.5 rounded-full bg-[#E2E8F0] overflow-hidden">
          <div
            className={`h-full rounded-full transition-[width] duration-200 ${
              timeLeftSec <= 7 ? 'bg-[#EF4444]' : 'bg-[#10B981]'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}

      {/* Calm Pinned Question Banner */}
      {(phase === 'ANSWERER_WRITE' || phase === 'ANSWERER_SPEAK') && (
        <section
          className={`rounded-3xl bg-[#F0FDF4]/85 border border-[#BBF7D0] ${
            keyboardOpen ? 'px-3.5 py-2.5 space-y-1' : 'px-4 py-3 space-y-1.5'
          }`}
        >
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
          <p className="text-[15.5px] font-semibold text-[#0F172A] leading-snug">
            &ldquo;{questionToAnswer}&rdquo;
          </p>
          {!keyboardOpen && (
            <p className="text-[11px] font-medium text-[#047857]">
              {turnContext.hintPillLabel}
            </p>
          )}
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
            className={`flex flex-col ${keyboardOpen ? 'gap-2' : 'gap-2.5'}`}
          >
            {renderUnifiedMissionStrip()}

            <div
              className={`rounded-[22px] bg-white border border-[#E2E8F0] focus-within:border-[#10B981] shadow-[0_4px_14px_rgba(15,23,42,0.03)] flex flex-col justify-between transition-colors ${
                keyboardOpen ? 'p-3 min-h-[104px]' : 'p-3.5 min-h-[136px]'
              }`}
            >
              <textarea
                value={answerText}
                rows={keyboardOpen ? 3 : 4}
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
                className="w-full bg-transparent border-0 p-0 focus:ring-0 focus:outline-none text-[16.5px] font-medium text-[#0F172A] placeholder:text-[#94A3B8] leading-relaxed resize-none"
              />

              <div className="space-y-2 pt-2">
                {pasteWarning && (
                  <div className="rounded-xl bg-[#FFFBEB] px-3 py-1.5 flex items-center gap-2 text-[11.5px] font-medium text-[#B45309]">
                    <ShieldAlert className="w-4 h-4 shrink-0" strokeWidth={1.8} />
                    <span>{pasteWarning}</span>
                  </div>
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
            <section className="rounded-3xl bg-white border border-[#E2E8F0] px-6 py-5 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                <Lock className="w-3.5 h-3.5" strokeWidth={1.8} />
                <span>Answer Locked</span>
              </div>
              <p className="text-[20px] font-semibold text-[#0F172A] leading-relaxed select-none">
                {displayTokens.join(' ')}
              </p>
            </section>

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
        <div
          className={`space-y-1 pt-0.5 ${
            phase === 'ANSWERER_WRITE' && keyboardOpen ? 'sticky bottom-1 z-20 bg-[#F8FAFC] pt-1' : ''
          }`}
        >
          {phase === 'ANSWERER_WRITE' && (
            <>
              <button
                type="button"
                disabled={!canLock}
                onClick={onLockAnswer}
                className={`w-full h-[48px] rounded-2xl text-[14px] font-black uppercase tracking-wide inline-flex items-center justify-center gap-2 transition-colors ${
                  canLock
                    ? 'tactile-25d tactile-25d-interactive bg-[#22C55E] border-[#16A34A] text-white'
                    : 'bg-[#E2E8F0] text-[#94A3B8] cursor-not-allowed'
                }`}
                style={canLock ? { ['--lip-color' as string]: '#16A34A' } : undefined}
              >
                <Lock className="w-4 h-4" strokeWidth={2.2} />
                <span>Confirm Answer</span>
              </button>
              {!canLock && !keyboardOpen && (
                <p className="text-[11px] font-normal text-[#64748B] text-center">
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
