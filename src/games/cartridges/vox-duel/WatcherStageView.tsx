// Zero-Emoji High-Craft Light Liquid Glass Spectator View for VoxDuel (Revision 26 Step 3)
// Mirrors AskerStageView & AnswererStageView with unified top turn bar, Live Scoreboard Pill,
// 120 FPS stage transitions, and shared RoundVerdictView.
import React, { useMemo } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'framer-motion';
import { AudioLines, Clock, Eye, Headphones, Lock, Mic } from 'lucide-react';
import { LiveWaveform120 } from './LiveWaveform120';
import { RoundVerdictView } from './RoundVerdictView';
import type { LadderMode } from './challengeMatrix';
import type { AnswerAuditResult, AskerAuditResult, TopicCard, VoxPhase } from './types';

interface WatcherStageViewProps {
  round: number;
  totalRounds?: number;
  ladderMode?: LadderMode;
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
  askerVerdict: AskerAuditResult | null;
  answerVerdict: AnswerAuditResult | null;
  continueLabel?: string;
  transitionCountdownSec?: number | null;
  verdictReadyCount?: number;
  verdictIAmReady?: boolean;
  sharedByOwner?: boolean;
  ownerWrittenText?: string;
  onAcknowledgeContinue: () => void;
}

export function WatcherStageView({
  round,
  totalRounds = 2,
  ladderMode,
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
  askerVerdict,
  answerVerdict,
  continueLabel = 'Continue',
  transitionCountdownSec = null,
  verdictReadyCount = 0,
  verdictIAmReady = false,
  sharedByOwner = false,
  ownerWrittenText = '',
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
            { key: 'results', label: '3 Results' },
          ]
        : [
            { key: 'write', label: '1 Answer' },
            { key: 'speak', label: '2 Speak' },
            { key: 'results', label: '3 Results' },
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
      {/* Unified Calm Step Row */}
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <nav
          className="inline-flex items-center gap-1.5 text-[12.5px] font-medium shrink-0"
          role="tablist"
          aria-label="Opponent turn progress"
        >
          {stageSteps.map((step, idx) => {
            const isCurrent = idx === activeStepIndex;
            const isDone = idx < activeStepIndex;
            return (
              <React.Fragment key={step.key}>
                {idx > 0 && <span className="text-[#CBD5E1] select-none">·</span>}
                <span
                  className={`whitespace-nowrap transition-colors ${
                    isCurrent
                      ? actorRole === 'asker'
                        ? 'text-[#0284C7] font-semibold'
                        : 'text-[#059669] font-semibold'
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

        {scoreboard ? (
          <span className="h-7 px-3 rounded-full bg-white border border-[#E2E8F0] text-[11px] font-semibold text-[#475569] inline-flex items-center gap-1 num-tabular shrink-0 max-w-[54%]">
            <span className="text-[#0284C7]">You {scoreboard.myTotal}</span>
            <span className="text-[#CBD5E1]">·</span>
            <span className="truncate">
              {oppShortLabel} {scoreboard.oppTotal}
            </span>
          </span>
        ) : (
          <span className="text-[11.5px] font-medium text-[#64748B] shrink-0 num-tabular">
            R{round}/{totalRounds}
          </span>
        )}
      </div>

      {/* Open Topic Context Header */}
      <div className="flex items-end justify-between gap-2.5 px-0.5">
        <div className="min-w-0 space-y-0.5">
          <div
            className={`flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] ${
              actorRole === 'asker' ? 'text-[#0284C7]' : 'text-[#059669]'
            }`}
          >
            <Headphones className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
            <span className="truncate">
              Watching {actorName} · {actorRole === 'asker' ? 'Asker' : 'Answerer'}
            </span>
          </div>
          <h3 className="text-[21px] font-semibold text-[#0F172A] truncate leading-tight tracking-[-0.02em]">
            {topic.title}
          </h3>
        </div>
        {(isWriting || isSpeaking) && (
          <span
            className={`shrink-0 h-7 px-3 rounded-full border text-[12px] font-semibold inline-flex items-center gap-1 num-tabular ${
              timeLeftSec <= 7
                ? 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
                : 'bg-white border-[#E2E8F0] text-[#0F172A]'
            }`}
          >
            <Clock className="w-3.5 h-3.5 text-[#64748B]" strokeWidth={1.8} />
            <span>{Math.ceil(timeLeftSec)}s</span>
          </span>
        )}
      </div>

      {actorRole === 'answerer' && questionContext && (
        <div className="rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] px-3.5 py-2">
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
            className="rounded-3xl bg-[#F0FDF4] border border-[#86EFAC] shadow-[0_8px_22px_rgba(16,185,129,0.07)] p-5 text-center space-y-2"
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
            className="rounded-3xl bg-white border border-[#E2E8F0] shadow-[0_6px_18px_rgba(15,23,42,0.04)] p-4 space-y-2.5"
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
                  {tokens.length} words
                </span>
              )}
            </div>

            <div className="min-h-[76px] rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3 flex items-center">
              {tokens.length > 0 && isSpeaking ? (
                <p className="text-[15px] font-black text-[#0F172A] leading-snug">
                  {tokens.join(' ')}
                </p>
              ) : liveText.trim() ? (
                <p className="text-[15px] font-black text-[#0F172A] leading-snug">
                  {liveText}
                  {!isLocked && (
                    <span
                      className="inline-block w-0.5 h-4 ml-0.5 align-middle"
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
              </div>
            )}

            {isAuditing && (
              <div className="flex items-center justify-center gap-2 py-2.5 text-xs font-semibold text-[#0284C7]">
                {actorRole === 'asker' ? (
                  <AudioLines className="w-4 h-4 text-[#0284C7]" strokeWidth={2} />
                ) : (
                  <Mic className="w-4 h-4 text-[#059669]" strokeWidth={2} />
                )}
                <span>
                  Reviewing {actorName}&apos;s {actorRole === 'asker' ? 'question' : 'answer'}...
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
            writtenText={sharedByOwner ? ownerWrittenText : ''}
            questionContext={actorRole === 'answerer' ? questionContext : ''}
            ladderMode={ladderMode}
            privacyMode="opponent"
            sharedByOwner={sharedByOwner}
            ownerDisplayName={actorName}
            onContinue={onAcknowledgeContinue}
            continueLabel={continueLabel}
            transitionCountdownSec={transitionCountdownSec}
            readyCount={verdictReadyCount}
            iAmReady={verdictIAmReady}
            waitingPartnerName={actorName}
          />
        )}

        {isVerdict && !activeVerdict && (
          <m.div
            key={`watch-handoff-${actorRole}`}
            initial={stageMotion.initial}
            animate={stageMotion.animate}
            exit={stageMotion.exit}
            transition={stageTransition}
            className="rounded-3xl bg-white border border-[#E2E8F0] p-5 text-center space-y-3"
          >
            <p className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#0284C7]">
              {actorRole === 'asker' ? 'Question Locked' : 'Answer Complete'}
            </p>
            <h3 className="text-[18px] font-semibold text-[#0F172A] leading-snug">
              {actorRole === 'asker'
                ? transitionCountdownSec && transitionCountdownSec > 0
                  ? `Your turn starts in ${transitionCountdownSec}s...`
                  : 'Starting your answer turn...'
                : transitionCountdownSec && transitionCountdownSec > 0
                ? `Opening round summary in ${transitionCountdownSec}s...`
                : 'Opening round summary...'}
            </h3>
            {actorRole === 'asker' && liveText.trim() && (
              <p className="text-[14px] font-medium text-[#334155] leading-snug">
                &ldquo;{liveText}&rdquo;
              </p>
            )}
            <button
              type="button"
              onClick={onAcknowledgeContinue}
              className="tactile-25d tactile-25d-interactive w-full h-11 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-[13.5px] font-black uppercase tracking-wide"
              style={{ ['--lip-color' as string]: '#0284C7' }}
            >
              {actorRole === 'asker' ? 'Start Answering Now' : continueLabel}
            </button>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
