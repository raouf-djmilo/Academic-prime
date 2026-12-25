// High-Craft Zero-Emoji Liquid Glass View for the VoxDuel Answerer Role (Revision 26)
// - Unified compact top bar: R{r}/{N} + 1..3 step indicator + Live Scoreboard Strip
// - Pinned Question Card w/ 24px Asker PlayerAvatar, hint pill & tap-to-hear TTS
// - Smooth AnimatePresence phase transitions (Answer -> Speak -> Audit -> Verdict)
// - Delegates Verdict card cleanly to shared animated RoundVerdictView
import React, { useCallback, useMemo } from 'react';
import { AnimatePresence, m } from 'framer-motion';
import {
  AlertTriangle,
  Clock,
  Lock,
  Mic,
  ShieldAlert,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import { PlayerAvatar } from '../../ui/PlayerAvatar';
import { LiveWaveform120 } from './LiveWaveform120';
import { RoundVerdictView } from './RoundVerdictView';
import { extractAnswerTurnContext } from './answerIntent';
import { tokenizeWords } from './grammarAudit';
import { computeKaraokeHitIndices } from './speechScoring';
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
  recordElapsedSec: number;
  getLiveLevel: () => number;
  liveTranscript: string;
  micError: string | null;
  auditResult: AnswerAuditResult | null;
  watcherName: string | null;
  completeLabel: string;
  onChangeAnswer: (nextText: string) => void;
  onPasteBlocked: () => void;
  onLockAnswer: () => void;
  onToggleRecord: () => void;
  onCompleteTurn: () => void;
}

const STAGE_STEPS = [
  { key: 'write', label: '1 Answer' },
  { key: 'speak', label: '2 Speak' },
  { key: 'audit', label: '3 Audit' },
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
  recordElapsedSec,
  getLiveLevel,
  liveTranscript,
  micError,
  auditResult,
  watcherName,
  completeLabel,
  onChangeAnswer,
  onPasteBlocked,
  onLockAnswer,
  onToggleRecord,
  onCompleteTurn,
}: AnswererStageViewProps) {
  const displayTokens = useMemo(() => {
    const raw = answerText
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const out: string[] = [];
    for (const tok of raw) {
      if (!/[a-z0-9]/i.test(tok) && out.length > 0) {
        out[out.length - 1] += tok;
      } else {
        out.push(tok);
      }
    }
    return out;
  }, [answerText]);

  const wordCount = useMemo(() => tokenizeWords(answerText).length, [answerText]);
  const karaokeHits = useMemo(
    () => computeKaraokeHitIndices(answerText, liveTranscript),
    [answerText, liveTranscript]
  );
  const turnContext = useMemo(
    () => extractAnswerTurnContext(questionToAnswer),
    [questionToAnswer]
  );
  const canLock = wordCount >= 4 && wordCount <= 35;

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

  return (
    <div className="flex flex-col gap-3 pb-2">
      {/* Unified Compact Top Bar: R{r}/{N} + 1..3 Steps + Live Scoreboard / Status */}
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 min-w-0">
          {watcherName && (
            <span className="h-7 px-2 rounded-full bg-[#0F172A] text-white text-[10px] font-black num-tabular inline-flex items-center shrink-0">
              R{round}/{totalRounds}
            </span>
          )}
          <div
            className="inline-flex items-center gap-1 p-1 rounded-full bg-white/85 backdrop-blur-md border border-slate-900/10 shadow-[0_2px_8px_rgba(15,23,42,0.04)]"
            role="tablist"
            aria-label="Answer progress"
          >
            {STAGE_STEPS.map((step, idx) => {
              const isCurrent = idx === activeStepIndex;
              const isDone = idx < activeStepIndex;
              return (
                <span
                  key={step.key}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black tracking-tight transition-colors ${
                    isCurrent
                      ? 'bg-[#059669] text-white'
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
        </div>

        {scoreboard ? (
          <div className="h-7 px-2.5 rounded-full bg-white/88 backdrop-blur-md border border-slate-900/10 text-[10.5px] font-black inline-flex items-center gap-1.5 num-tabular shrink-0 shadow-[0_2px_8px_rgba(15,23,42,0.04)]">
            <span className="text-[#0284C7]">{scoreboard.myTotal}</span>
            <span className="text-[#CBD5E1]">:</span>
            <span className="text-[#059669]">{scoreboard.oppTotal}</span>
          </div>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#475569] shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-[#059669]" />
            <span>Solo Training</span>
          </span>
        )}
      </div>

      {/* Pinned Question Card with 24px Asker Avatar + Hint Pill + Tap-to-Hear TTS */}
      <div className="space-y-2">
        <div className="rounded-3xl bg-[#F0FDF4]/95 backdrop-blur-md border border-[#86EFAC] shadow-[0_8px_24px_rgba(16,185,129,0.08)] px-4 py-3 flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 shrink-0 flex items-center justify-center">
                <div className="scale-[0.86] origin-center flex items-center justify-center">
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
              <span className="text-[10px] font-black uppercase tracking-wider text-[#15803D] truncate">
                R{round} · {askerLabel} · {topic.title}
              </span>
            </div>

            <div className="flex items-start gap-2">
              <p className="text-[15.5px] font-black text-[#0F172A] leading-snug flex-1 min-w-0">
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

            <span className="inline-flex items-center rounded-full bg-white/90 border border-[#BBF7D0] px-2.5 py-0.5 text-[10px] font-extrabold text-[#15803D]">
              {turnContext.hintPillLabel}
            </span>
          </div>

          {(phase === 'ANSWERER_WRITE' || phase === 'ANSWERER_SPEAK') && (
            <div
              className={`shrink-0 rounded-2xl border px-3 py-1.5 flex items-center gap-1.5 num-tabular transition-colors ${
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
                timeLeftSec <= 7
                  ? 'bg-[#EF4444]'
                  : phase === 'ANSWERER_SPEAK'
                  ? 'bg-[#0F172A]'
                  : 'bg-[#10B981]'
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
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            className="rounded-3xl bg-white/92 backdrop-blur-md border border-slate-900/10 shadow-[0_10px_28px_rgba(15,23,42,0.05)] p-4 space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-black text-[#0F172A]">Write a direct answer</p>
                <p className="text-[11.5px] font-semibold text-[#64748B]">
                  Respond clearly in one natural sentence (6–35 words).
                </p>
              </div>
              <span
                className={`shrink-0 text-[11px] font-black num-tabular px-2 py-0.5 rounded-lg border ${
                  wordCount > 35
                    ? 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
                    : wordCount >= 6
                    ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                    : wordCount >= 4
                    ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                    : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#64748B]'
                }`}
              >
                {wordCount}/35
              </span>
            </div>

            <textarea
              value={answerText}
              rows={4}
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
              className="w-full rounded-2xl border-2 border-[#CBD5E1] focus:border-[#10B981] focus:outline-none bg-[#F8FAFC] p-3.5 text-[15.5px] font-bold text-[#0F172A] leading-relaxed resize-none transition-colors"
            />

            {pasteWarning && (
              <div className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] px-3 py-2 flex items-center gap-2 text-[11px] font-bold text-[#B45309]">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{pasteWarning}</span>
              </div>
            )}
          </m.div>
        )}

        {phase === 'ANSWERER_SPEAK' && (
          <m.div
            key="answerer-speak"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            className="rounded-3xl bg-white/92 backdrop-blur-md border border-slate-900/10 shadow-[0_10px_28px_rgba(15,23,42,0.05)] p-4 space-y-3.5"
          >
            <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-[10px] font-black uppercase tracking-wider text-[#64748B]">
                <span className="inline-flex items-center gap-1.5">
                  <Lock className="w-3 h-3" />
                  <span>Read Aloud</span>
                </span>
                <span className="num-tabular text-[#059669]">
                  {karaokeHits.size}/{displayTokens.length}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 leading-snug select-none">
                {displayTokens.map((tok, idx) => {
                  const hit = karaokeHits.has(idx);
                  return (
                    <span
                      key={`${tok}-${idx}`}
                      className={`rounded-xl px-2.5 py-1 text-[15.5px] font-black border transition-colors duration-150 ${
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

            <div className="flex justify-center py-0.5">
              <LiveWaveform120 active={isRecording} getLevel={getLiveLevel} accentColor="#0F172A" />
            </div>

            {liveTranscript ? (
              <div className="rounded-2xl bg-[#F0FDF4] border border-[#BBF7D0] px-3.5 py-2 space-y-0.5">
                <div className="flex items-center gap-1 text-[9.5px] font-black uppercase text-[#15803D]">
                  <Volume2 className="w-3 h-3" />
                  <span>Heard So Far</span>
                </div>
                <p className="text-xs font-bold text-[#14532D] leading-snug">{liveTranscript}</p>
              </div>
            ) : (
              <p className="text-xs font-bold text-[#64748B] text-center">
                {isRecording
                  ? 'Speak clearly — tap Stop when you finish.'
                  : 'Tap Record below and read your answer aloud.'}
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

        {phase === 'ANSWERER_AUDIT' && (
          <m.div
            key="answerer-audit"
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.97 }}
            className="rounded-3xl bg-white/92 backdrop-blur-md border border-slate-900/10 shadow-[0_10px_28px_rgba(15,23,42,0.05)] p-6 text-center space-y-2.5"
          >
            <div className="w-11 h-11 rounded-2xl bg-[#F0FDF4] border border-[#BBF7D0] mx-auto flex items-center justify-center animate-pulse">
              <Sparkles className="w-5 h-5 text-[#059669]" />
            </div>
            <h3 className="text-base font-black text-[#0F172A]">Scoring Your Answer</h3>
            <p className="text-xs font-semibold text-[#64748B]">
              Checking question match, novelty, tense, grammar &amp; pace...
            </p>
          </m.div>
        )}

        {phase === 'ANSWERER_VERDICT' && auditResult && (
          <RoundVerdictView
            key="answerer-verdict"
            role="answerer"
            auditResult={auditResult}
            comparison={scoreboard}
          />
        )}
      </AnimatePresence>

      {/* Action CTA */}
      <div className="pt-0.5">
        {phase === 'ANSWERER_WRITE' && (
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
            <span>Lock Answer &amp; Read Aloud</span>
          </button>
        )}

        {phase === 'ANSWERER_SPEAK' && (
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
                <span>Record Your Answer</span>
              </>
            )}
          </button>
        )}

        {phase === 'ANSWERER_VERDICT' && (
          <button
            type="button"
            onClick={onCompleteTurn}
            className="tactile-25d tactile-25d-interactive w-full h-12 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-sm font-black"
            style={{ ['--lip-color' as string]: '#0284C7' }}
          >
            {completeLabel}
          </button>
        )}
      </div>
    </div>
  );
}
