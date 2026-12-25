// High-Craft Zero-Emoji Liquid Glass View for the VoxDuel Asker Role (Revision 26)
// - Unified compact top bar: R{r}/{N} + 1..3 step indicator + Live Scoreboard Strip
// - Smooth AnimatePresence phase transitions (Write -> Speak -> Audit -> Verdict)
// - Delegates Verdict card cleanly to shared animated RoundVerdictView
import React, { useMemo, useState } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  Clock,
  Lightbulb,
  Lock,
  Mic,
  PenLine,
  ShieldAlert,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import { LiveWaveform120 } from './LiveWaveform120';
import { RoundVerdictView } from './RoundVerdictView';
import { tokenizeWords } from './grammarAudit';
import { computeKaraokeHitIndices } from './speechScoring';
import type { AskerAuditResult, TopicCard, VoxPhase } from './types';

interface AskerStageViewProps {
  round?: number;
  totalRounds?: number;
  scoreboard?: { myLabel: string; myTotal: number; oppLabel: string; oppTotal: number } | null;
  phase: VoxPhase;
  topic: TopicCard;
  timeLeftSec: number;
  writeTotalSec: number;
  speakTotalSec: number;
  questionText: string;
  pasteWarning: string | null;
  isRecording: boolean;
  recordElapsedSec: number;
  getLiveLevel: () => number;
  liveTranscript: string;
  micError: string | null;
  auditResult: AskerAuditResult | null;
  opponentName: string | null;
  completeLabel?: string;
  transitionCountdownSec?: number | null;
  shadowRecovery?: {
    enabled: boolean;
    cloneLocalMicTrack?: () => MediaStreamTrack | null;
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
  onCompleteTurn: () => void;
}

const STAGE_STEPS = [
  { key: 'write', label: '1 Write' },
  { key: 'speak', label: '2 Speak' },
  { key: 'audit', label: '3 Audit' },
] as const;

export function AskerStageView({
  round = 1,
  totalRounds = 2,
  scoreboard = null,
  phase,
  topic,
  timeLeftSec,
  writeTotalSec,
  speakTotalSec,
  questionText,
  pasteWarning,
  isRecording,
  recordElapsedSec,
  getLiveLevel,
  liveTranscript,
  micError,
  auditResult,
  opponentName,
  completeLabel = 'Continue to Answer Turn',
  transitionCountdownSec = null,
  shadowRecovery = null,
  onChangeQuestion,
  onPasteBlocked,
  onLockQuestion,
  onToggleRecord,
  onCompleteTurn,
}: AskerStageViewProps) {
  const [showAngleHint, setShowAngleHint] = useState(false);
  const prefersReducedMotion = Boolean(useReducedMotion());

  const oppShortLabel = useMemo(() => {
    const raw = (scoreboard?.oppLabel || opponentName || 'Opp').trim().split(/\s+/)[0] || 'Opp';
    return raw.length > 8 ? `${raw.slice(0, 7)}…` : raw;
  }, [scoreboard?.oppLabel, opponentName]);

  const displayTokens = useMemo(() => {
    const raw = questionText
      .trim()
      .split(/\s+/)
      .filter(Boolean);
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
  const karaokeHits = useMemo(
    () => computeKaraokeHitIndices(questionText, liveTranscript),
    [questionText, liveTranscript]
  );
  const canLock = wordCount >= 5 && wordCount <= 26;

  const stageMotion = prefersReducedMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, x: 14 },
        animate: { opacity: 1, x: 0 },
        exit: { opacity: 0, x: -14 },
      };
  const stageTransition = prefersReducedMotion
    ? { duration: 0.18 }
    : { type: 'spring' as const, stiffness: 380, damping: 30 };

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

  return (
    <div className="flex flex-col gap-3 pb-2">
      {/* Unified Compact Top Bar: 1..3 Steps + Live Scoreboard / Solo Pill */}
      <div className="flex items-center justify-between gap-2">
        <div
          className="inline-flex items-center gap-0.5 p-1 rounded-full bg-white/88 backdrop-blur-md border border-slate-900/10 shadow-[0_2px_8px_rgba(15,23,42,0.04)] shrink-0"
          role="tablist"
          aria-label="Round progress"
        >
          {STAGE_STEPS.map((step, idx) => {
            const isCurrent = idx === activeStepIndex;
            const isDone = idx < activeStepIndex;
            return (
              <span
                key={step.key}
                className={`px-2 py-0.5 rounded-full text-[9.5px] font-black tracking-tight transition-colors whitespace-nowrap ${
                  isCurrent
                    ? 'bg-[#0EA5E9] text-white'
                    : isDone
                    ? 'bg-[#E0F2FE] text-[#0369A1]'
                    : 'text-[#64748B]'
                }`}
              >
                {step.label}
              </span>
            );
          })}
        </div>

        {scoreboard ? (
          <div className="h-7 px-2.5 rounded-full bg-white/90 backdrop-blur-md border border-slate-900/10 text-[10px] font-black inline-flex items-center gap-1 num-tabular shrink-0 shadow-[0_2px_8px_rgba(15,23,42,0.04)] min-w-0 max-w-[54%]">
            <span className="text-[#0F172A] shrink-0">R{round}/{totalRounds}</span>
            <span className="text-[#CBD5E1]">·</span>
            <span className="text-[#0284C7] shrink-0">You {scoreboard.myTotal}</span>
            <span className="text-[#CBD5E1]">·</span>
            <span className="text-[#059669] truncate">
              {oppShortLabel} {scoreboard.oppTotal}
            </span>
          </div>
        ) : (
          <span className="h-7 px-2.5 rounded-full bg-white/88 backdrop-blur-md border border-[#BAE6FD] text-[10px] font-black text-[#0369A1] inline-flex items-center gap-1.5 num-tabular shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-[#0EA5E9]" />
            <span>R{round}/{totalRounds} · Solo</span>
          </span>
        )}
      </div>

      {/* Topic Card + Timer (Keyboard-Safe Compact Padding) */}
      <div className="space-y-1.5">
        <div className="rounded-3xl bg-white/90 backdrop-blur-md border border-[#BAE6FD] shadow-[0_8px_22px_rgba(14,165,233,0.08)] px-3.5 py-2.5 flex items-center justify-between gap-2.5">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5 text-[9.5px] font-black uppercase tracking-wider text-[#0284C7] flex-wrap">
              <PenLine className="w-3 h-3 shrink-0" strokeWidth={2.3} />
              <span>{topic.category} · Asker</span>
              {topic.cefr && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#F0F9FF] border border-[#BAE6FD] text-[8.5px] font-black text-[#0369A1] leading-none">
                  {topic.cefr}
                </span>
              )}
            </div>
            <h3 className="text-[17px] font-black text-[#0F172A] truncate leading-tight">
              {topic.title}
            </h3>
            {topic.hlrFocus && topic.hlrFocus.length > 0 && (
              <p className="text-[9.5px] font-bold text-[#64748B] truncate leading-none pt-0.5">
                Focus: {topic.hlrFocus[0].replace(/_/g, ' ')}
              </p>
            )}
          </div>
          {(phase === 'ASKER_WRITE' || phase === 'ASKER_SPEAK') && (
            <div
              className={`shrink-0 rounded-2xl border px-2.5 py-1 flex items-center gap-1 num-tabular transition-colors ${
                timeLeftSec <= 7
                  ? 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
                  : 'bg-[#F0F9FF] border-[#BAE6FD] text-[#0369A1]'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span className="text-sm font-black">{Math.ceil(timeLeftSec)}s</span>
            </div>
          )}
        </div>

        {(phase === 'ASKER_WRITE' || phase === 'ASKER_SPEAK') && (
          <div className="h-1.5 rounded-full bg-slate-200/80 overflow-hidden">
            <div
              className={`h-full rounded-full transition-[width] duration-200 ${
                timeLeftSec <= 7
                  ? 'bg-[#EF4444]'
                  : phase === 'ASKER_SPEAK'
                  ? 'bg-[#0F172A]'
                  : 'bg-[#0EA5E9]'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}
      </div>

      {/* Animated Stage Body */}
      <AnimatePresence mode="wait">
        {phase === 'ASKER_WRITE' && (
          <m.div
            key="asker-write"
            initial={stageMotion.initial}
            animate={stageMotion.animate}
            exit={stageMotion.exit}
            transition={stageTransition}
            className="rounded-3xl bg-white/92 backdrop-blur-md border border-slate-900/10 shadow-[0_10px_28px_rgba(15,23,42,0.05)] p-3.5 space-y-2.5 focus-within:border-[#38BDF8] transition-colors"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[13.5px] font-black text-[#0F172A] leading-tight">Write one clear question</p>
                <p className="text-[11px] font-semibold text-[#64748B] truncate">{topic.hint}</p>
              </div>
              <span
                className={`shrink-0 text-[10.5px] font-black num-tabular px-2 py-0.5 rounded-lg border ${
                  wordCount > 26
                    ? 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
                    : wordCount >= 5
                    ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                    : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#64748B]'
                }`}
              >
                {wordCount}/26
              </span>
            </div>

            <textarea
              value={questionText}
              rows={3}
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
              className="w-full rounded-2xl border-2 border-[#CBD5E1] focus:border-[#0EA5E9] focus:outline-none bg-[#F8FAFC] px-3.5 py-2.5 text-[15px] font-bold text-[#0F172A] leading-snug resize-none transition-colors"
            />

            {pasteWarning && (
              <div className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] px-3 py-2 flex items-center gap-2 text-[11px] font-bold text-[#B45309]">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{pasteWarning}</span>
              </div>
            )}

            {questionText.trim().length === 0 && (
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowAngleHint((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[11px] font-bold text-[#475569] hover:text-[#0F172A] transition-colors"
                >
                  <Lightbulb className="w-3.5 h-3.5 text-[#0284C7]" />
                  <span>{showAngleHint ? topic.exampleStarter : 'Need an angle?'}</span>
                </button>
              </div>
            )}
          </m.div>
        )}

        {phase === 'ASKER_SPEAK' && (
          <m.div
            key="asker-speak"
            initial={stageMotion.initial}
            animate={stageMotion.animate}
            exit={stageMotion.exit}
            transition={stageTransition}
            className="rounded-3xl bg-white/92 backdrop-blur-md border border-slate-900/10 shadow-[0_10px_28px_rgba(15,23,42,0.05)] p-3.5 space-y-2.5"
          >
            <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[10px] font-black uppercase tracking-wider text-[#64748B]">
                <span className="inline-flex items-center gap-1.5">
                  <Lock className="w-3 h-3" />
                  <span>Read Aloud</span>
                </span>
                <span className="num-tabular text-[#0284C7]">
                  {karaokeHits.size}/{displayTokens.length}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 leading-snug select-none">
                {displayTokens.map((tok, idx) => {
                  const hit = karaokeHits.has(idx);
                  return (
                    <span
                      key={`${tok}-${idx}`}
                      className={`rounded-xl px-2.5 py-1 text-[15px] font-black border transition-colors duration-150 ${
                        hit
                          ? 'bg-[#DCFCE7] border-[#4ADE80] text-[#14532D]'
                          : 'bg-white border-[#E2E8F0] text-[#0F172A]'
                      }`}
                    >
                      {tok}
                    </span>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-center">
              <LiveWaveform120 active={isRecording} getLevel={getLiveLevel} accentColor="#0EA5E9" />
            </div>

            {liveTranscript ? (
              <div className="rounded-2xl bg-[#F0FDF4] border border-[#BBF7D0] px-3 py-1.5 space-y-0.5">
                <div className="flex items-center gap-1 text-[9.5px] font-black uppercase text-[#15803D]">
                  <Volume2 className="w-3 h-3" />
                  <span>Heard So Far</span>
                </div>
                <p className="text-xs font-bold text-[#14532D] leading-snug">{liveTranscript}</p>
              </div>
            ) : (
              <p className="text-[11.5px] font-bold text-[#64748B] text-center">
                {isRecording
                  ? 'Read naturally — tap Stop when you finish.'
                  : 'Tap Record below and read your question aloud.'}
              </p>
            )}

            {micError && (
              <div className="rounded-2xl bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 flex items-center gap-2 text-[11px] font-bold text-[#DC2626]">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{micError}</span>
              </div>
            )}
          </m.div>
        )}

        {phase === 'ASKER_AUDIT' && (
          <m.div
            key="asker-audit"
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.97 }}
            className="rounded-3xl bg-white/92 backdrop-blur-md border border-slate-900/10 shadow-[0_10px_28px_rgba(15,23,42,0.05)] p-6 text-center space-y-2.5"
          >
            <div className="w-11 h-11 rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] mx-auto flex items-center justify-center animate-pulse">
              <Sparkles className="w-5 h-5 text-[#0284C7]" />
            </div>
            <h3 className="text-base font-black text-[#0F172A]">Analyzing Your Question</h3>
            <p className="text-xs font-semibold text-[#64748B]">
              Checking grammar, verb slots, collocations, match &amp; pace...
            </p>
          </m.div>
        )}

        {phase === 'ASKER_VERDICT' && auditResult && (
          <RoundVerdictView
            key="asker-verdict"
            role="asker"
            auditResult={auditResult}
            writtenText={questionText}
            comparison={scoreboard}
            transitionStatus={
              opponentName ? `Passing question to ${oppShortLabel}...` : null
            }
            transitionCountdownSec={transitionCountdownSec}
            shadowRecovery={shadowRecovery}
          />
        )}
      </AnimatePresence>

      {/* Action CTA */}
      <div className="pt-0.5">
        {phase === 'ASKER_WRITE' && (
          <button
            type="button"
            disabled={!canLock}
            onClick={onLockQuestion}
            className={`tactile-25d tactile-25d-interactive w-full h-12 rounded-2xl text-sm font-black inline-flex items-center justify-center gap-2 ${
              canLock
                ? 'bg-[#0EA5E9] border-[#0284C7] text-white'
                : 'bg-[#E2E8F0] border-[#CBD5E1] text-[#94A3B8] cursor-not-allowed'
            }`}
            style={{ ['--lip-color' as string]: canLock ? '#0284C7' : '#CBD5E1' }}
          >
            <Lock className="w-4 h-4" />
            <span>Lock Question &amp; Read Aloud</span>
          </button>
        )}

        {phase === 'ASKER_SPEAK' && (
          <button
            type="button"
            onClick={onToggleRecord}
            className={`tactile-25d tactile-25d-interactive w-full h-12 rounded-2xl text-sm font-black inline-flex items-center justify-center gap-2 ${
              isRecording
                ? 'bg-[#EF4444] border-[#DC2626] text-white'
                : 'bg-[#10B981] border-[#059669] text-white'
            }`}
            style={{ ['--lip-color' as string]: isRecording ? '#DC2626' : '#059669' }}
          >
            {isRecording ? (
              <>
                <Square className="w-4 h-4 fill-current" />
                <span>Stop &amp; Score ({recordElapsedSec.toFixed(1)}s)</span>
              </>
            ) : (
              <>
                <Mic className="w-4 h-4" />
                <span>Record Your Question</span>
              </>
            )}
          </button>
        )}

        {phase === 'ASKER_VERDICT' && (
          <button
            type="button"
            onClick={onCompleteTurn}
            className="tactile-25d tactile-25d-interactive w-full h-12 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-sm font-black"
            style={{ ['--lip-color' as string]: '#0284C7' }}
          >
            {transitionCountdownSec && transitionCountdownSec > 0
              ? `${completeLabel} (${transitionCountdownSec}s)`
              : completeLabel}
          </button>
        )}
      </div>
    </div>
  );
}
