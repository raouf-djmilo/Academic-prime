// Zero-Emoji High-Craft Light Liquid Glass Spectator View for VoxDuel (Revision 26 Step 3)
// Mirrors AskerStageView & AnswererStageView with unified top turn bar, Live Scoreboard Pill,
// 120 FPS stage transitions, and shared RoundVerdictView.
import React, { useMemo } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'framer-motion';
import { Clock, Eye, Headphones, Lock, Sparkles } from 'lucide-react';
import { LiveWaveform120 } from './LiveWaveform120';
import { RoundVerdictView } from './RoundVerdictView';
import { computeKaraokeHitIndices } from './speechScoring';
import type { AnswerAuditResult, AskerAuditResult, TopicCard, VoxPhase } from './types';

interface WatcherStageViewProps {
  round: number;
  totalRounds?: number;
  scoreboard?: { myLabel: string; myTotal: number; oppLabel: string; oppTotal: number } | null;
  phase: VoxPhase;
  topic: TopicCard;
  actorName: string;
  actorRole: 'asker' | 'answerer';
  questionContext?: string;
  timeLeftSec: number;
  liveText: string;
  isLocked: boolean;
  actorRecording: boolean;
  getActorLiveLevel: () => number;
  actorTranscriptPreview: string;
  askerVerdict: AskerAuditResult | null;
  answerVerdict: AnswerAuditResult | null;
  continueLabel?: string;
  transitionCountdownSec?: number | null;
  onAcknowledgeContinue: () => void;
}

export function WatcherStageView({
  round,
  totalRounds = 2,
  scoreboard = null,
  phase,
  topic,
  actorName,
  actorRole,
  questionContext,
  timeLeftSec,
  liveText,
  isLocked,
  actorRecording,
  getActorLiveLevel,
  actorTranscriptPreview,
  askerVerdict,
  answerVerdict,
  continueLabel = 'Continue',
  transitionCountdownSec = null,
  onAcknowledgeContinue,
}: WatcherStageViewProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const isWriting = phase === 'ASKER_WRITE' || phase === 'ANSWERER_WRITE';
  const isSpeaking = phase === 'ASKER_SPEAK' || phase === 'ANSWERER_SPEAK';
  const isAuditing = phase === 'ASKER_AUDIT' || phase === 'ANSWERER_AUDIT';
  const isVerdict = phase === 'ASKER_VERDICT' || phase === 'ANSWERER_VERDICT';

  const roleAccent = actorRole === 'asker' ? '#0EA5E9' : '#10B981';
  const stageSteps = useMemo(
    () =>
      actorRole === 'asker'
        ? [
            { key: 'write', label: '1 Write' },
            { key: 'speak', label: '2 Speak' },
            { key: 'audit', label: '3 Audit' },
          ]
        : [
            { key: 'write', label: '1 Answer' },
            { key: 'speak', label: '2 Speak' },
            { key: 'audit', label: '3 Audit' },
          ],
    [actorRole]
  );

  const activeStepIndex = isSpeaking ? 1 : isAuditing || isVerdict ? 2 : 0;

  const oppShortLabel = useMemo(() => {
    const raw = (scoreboard?.oppLabel || actorName || 'Opp').trim().split(/\s+/)[0] || 'Opp';
    return raw.length > 8 ? `${raw.slice(0, 7)}…` : raw;
  }, [scoreboard?.oppLabel, actorName]);

  const tokens = useMemo(() => {
    const raw = liveText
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
  }, [liveText]);

  const karaokeHits = useMemo(
    () => computeKaraokeHitIndices(liveText, actorTranscriptPreview),
    [liveText, actorTranscriptPreview]
  );

  const activeVerdict =
    phase === 'ANSWERER_VERDICT' ? answerVerdict : askerVerdict;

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

  return (
    <div className="flex flex-col gap-3 pb-2">
      {/* Unified Compact Top Bar */}
      <div className="flex items-center justify-between gap-2">
        <div
          className="inline-flex items-center gap-0.5 p-1 rounded-full bg-white/88 backdrop-blur-md border border-slate-900/10 shadow-[0_2px_8px_rgba(15,23,42,0.04)] shrink-0"
          role="tablist"
          aria-label="Opponent turn progress"
        >
          {stageSteps.map((step, idx) => {
            const isCurrent = idx === activeStepIndex;
            const isDone = idx < activeStepIndex;
            return (
              <span
                key={step.key}
                className={`px-2 py-0.5 rounded-full text-[9.5px] font-black tracking-tight transition-colors whitespace-nowrap ${
                  isCurrent
                    ? actorRole === 'asker'
                      ? 'bg-[#0EA5E9] text-white'
                      : 'bg-[#10B981] text-white'
                    : isDone
                    ? actorRole === 'asker'
                      ? 'bg-[#E0F2FE] text-[#0369A1]'
                      : 'bg-[#DCFCE7] text-[#15803D]'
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
          <span className="h-7 px-2.5 rounded-full bg-white/88 backdrop-blur-md border border-slate-900/10 text-[10px] font-black text-[#475569] inline-flex items-center gap-1.5 shrink-0 num-tabular">
            <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: roleAccent }} />
            <span>R{round}/{totalRounds}</span>
          </span>
        )}
      </div>

      {/* Topic Header Card */}
      <div className="rounded-3xl bg-white/90 backdrop-blur-md border border-slate-900/10 shadow-[0_8px_22px_rgba(15,23,42,0.05)] px-3.5 py-2.5 flex items-center justify-between gap-2.5">
        <div className="min-w-0 space-y-0.5">
          <div
            className={`flex items-center gap-1.5 text-[9.5px] font-black uppercase tracking-wider ${
              actorRole === 'asker' ? 'text-[#0284C7]' : 'text-[#059669]'
            }`}
          >
            <Headphones className="w-3 h-3" strokeWidth={2.3} />
            <span className="truncate">
              Watching {actorName} · {actorRole === 'asker' ? 'Asker' : 'Answerer'}
            </span>
          </div>
          <h3 className="text-[17px] font-black text-[#0F172A] truncate leading-tight">
            {topic.title}
          </h3>
        </div>
        {(isWriting || isSpeaking) && (
          <div
            className={`shrink-0 rounded-2xl border px-2.5 py-1 flex items-center gap-1 num-tabular ${
              timeLeftSec <= 7
                ? 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
                : actorRole === 'asker'
                ? 'bg-[#F0F9FF] border-[#BAE6FD] text-[#0369A1]'
                : 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span className="text-sm font-black">{Math.ceil(timeLeftSec)}s</span>
          </div>
        )}
      </div>

      {actorRole === 'answerer' && questionContext && (
        <div className="rounded-2xl bg-[#F0F9FF]/95 backdrop-blur-md border border-[#BAE6FD] px-3.5 py-2">
          <p className="text-[9.5px] font-black uppercase tracking-wider text-[#0284C7]">
            Your Question
          </p>
          <p className="text-[13.5px] font-black text-[#0F172A] leading-snug line-clamp-2">
            &ldquo;{questionContext}&rdquo;
          </p>
        </div>
      )}

      {/* Animated Watcher Content */}
      <AnimatePresence mode="wait">
        {phase === 'TOPIC_REVEAL' && (
          <m.div
            key="watch-reveal"
            initial={stageMotion.initial}
            animate={stageMotion.animate}
            exit={stageMotion.exit}
            transition={stageTransition}
            className="rounded-3xl bg-[#F0FDF4]/95 backdrop-blur-md border border-[#86EFAC] shadow-[0_10px_28px_rgba(16,185,129,0.08)] p-5 text-center space-y-2"
          >
            <p className="text-[10px] font-black uppercase tracking-widest text-[#15803D]">
              Round {round} Topic
            </p>
            <h2 className="text-2xl font-black text-[#0F172A]">{topic.title}</h2>
            <p className="text-xs font-bold text-[#334155]">
              {actorName} is about to write and read a question aloud for you.
            </p>
          </m.div>
        )}

        {(isWriting || isSpeaking || isAuditing) && (
          <m.div
            key={`watch-${isSpeaking ? 'speak' : isAuditing ? 'audit' : 'write'}`}
            initial={stageMotion.initial}
            animate={stageMotion.animate}
            exit={stageMotion.exit}
            transition={stageTransition}
            className="rounded-3xl bg-white/92 backdrop-blur-md border border-slate-900/10 shadow-[0_10px_28px_rgba(15,23,42,0.05)] p-3.5 space-y-2.5"
          >
            <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-[#64748B]">
              <span className="inline-flex items-center gap-1.5">
                {isLocked ? <Lock className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                <span>
                  {isLocked
                    ? actorRole === 'asker'
                      ? 'Question Locked'
                      : 'Answer Locked'
                    : `${actorName} is typing live...`}
                </span>
              </span>
              {isSpeaking && tokens.length > 0 && (
                <span
                  className="num-tabular"
                  style={{ color: actorRole === 'asker' ? '#0284C7' : '#059669' }}
                >
                  {karaokeHits.size}/{tokens.length}
                </span>
              )}
            </div>

            <div className="min-h-[76px] rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3 flex items-center">
              {tokens.length > 0 && isSpeaking ? (
                <div className="flex flex-wrap gap-1.5">
                  {tokens.map((tok, idx) => (
                    <span
                      key={`${tok}-${idx}`}
                      className={`rounded-xl px-2.5 py-1 text-[14.5px] font-black border transition-colors duration-150 ${
                        karaokeHits.has(idx)
                          ? 'bg-[#DCFCE7] border-[#4ADE80] text-[#14532D]'
                          : 'bg-white border-[#E2E8F0] text-[#0F172A]'
                      }`}
                    >
                      {tok}
                    </span>
                  ))}
                </div>
              ) : liveText.trim() ? (
                <p className="text-[15px] font-black text-[#0F172A] leading-snug">
                  {liveText}
                  {!isLocked && (
                    <span
                      className="inline-block w-0.5 h-4 ml-0.5 align-middle animate-pulse"
                      style={{ backgroundColor: roleAccent }}
                    />
                  )}
                </p>
              ) : (
                <p className="text-xs font-bold text-[#94A3B8]">
                  Waiting for {actorName} to start typing...
                </p>
              )}
            </div>

            {isSpeaking && (
              <div className="space-y-2 flex flex-col items-center">
                <LiveWaveform120
                  active={actorRecording}
                  getLevel={getActorLiveLevel}
                  accentColor={roleAccent}
                />
                {actorTranscriptPreview && (
                  <p className="text-[11.5px] font-bold text-[#0369A1] text-center leading-snug">
                    &ldquo;{actorTranscriptPreview}&rdquo;
                  </p>
                )}
              </div>
            )}

            {isAuditing && (
              <div className="flex items-center justify-center gap-2 py-2.5 text-xs font-black text-[#0284C7]">
                <Sparkles className="w-4 h-4 animate-pulse" />
                <span>
                  Evaluating {actorName}&apos;s {actorRole === 'asker' ? 'question' : 'answer'}...
                </span>
              </div>
            )}
          </m.div>
        )}

        {isVerdict && activeVerdict && (
          <RoundVerdictView
            key={`watch-verdict-${actorRole}`}
            role={actorRole}
            auditResult={activeVerdict}
            writtenText={liveText}
            comparison={scoreboard}
            transitionStatus={
              actorRole === 'asker'
                ? `${actorName}'s question is ready — your turn to answer.`
                : round >= totalRounds
                ? `Round ${round} complete — ready for match result.`
                : `Round ${round} complete — Next Round ready.`
            }
            transitionCountdownSec={transitionCountdownSec}
          />
        )}
      </AnimatePresence>

      {isVerdict && phase === 'ANSWERER_VERDICT' && (
        <button
          type="button"
          onClick={onAcknowledgeContinue}
          className="tactile-25d tactile-25d-interactive w-full h-12 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-sm font-black"
          style={{ ['--lip-color' as string]: '#0284C7' }}
        >
          {transitionCountdownSec && transitionCountdownSec > 0
            ? `${continueLabel} (${transitionCountdownSec}s)`
            : continueLabel}
        </button>
      )}
    </div>
  );
}
