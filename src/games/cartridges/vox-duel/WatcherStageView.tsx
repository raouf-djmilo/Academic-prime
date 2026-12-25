// Zero-Emoji Balanced Live Spectator View for VoxDuel (Revision 25B)
// Supports watching BOTH Asker turns (ASKER_*) and Answerer turns (ANSWERER_*).
import React, { useMemo } from 'react';
import { Clock, Eye, Headphones, Lock, Sparkles } from 'lucide-react';
import { LiveWaveform120 } from './LiveWaveform120';
import { computeKaraokeHitIndices } from './speechScoring';
import type { AnswerAuditResult, AskerAuditResult, TopicCard, VoxPhase } from './types';

interface WatcherStageViewProps {
  round: number;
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
  onAcknowledgeContinue: () => void;
}

export function WatcherStageView({
  round,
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
  onAcknowledgeContinue,
}: WatcherStageViewProps) {
  const isWriting = phase === 'ASKER_WRITE' || phase === 'ANSWERER_WRITE';
  const isSpeaking = phase === 'ASKER_SPEAK' || phase === 'ANSWERER_SPEAK';
  const isAuditing = phase === 'ASKER_AUDIT' || phase === 'ANSWERER_AUDIT';
  const isVerdict = phase === 'ASKER_VERDICT' || phase === 'ANSWERER_VERDICT';

  const tokens = useMemo(
    () =>
      liveText
        .trim()
        .split(/\s+/)
        .filter(Boolean),
    [liveText]
  );
  const karaokeHits = useMemo(
    () => computeKaraokeHitIndices(liveText, actorTranscriptPreview),
    [liveText, actorTranscriptPreview]
  );

  const activeVerdictScore =
    phase === 'ANSWERER_VERDICT' ? answerVerdict?.overallScore : askerVerdict?.overallScore;
  const activeVerdictMatch =
    phase === 'ANSWERER_VERDICT' ? answerVerdict?.voiceMatchPct : askerVerdict?.voiceMatchPct;
  const activeVerdictWpm =
    phase === 'ANSWERER_VERDICT' ? answerVerdict?.acoustic.wpm : askerVerdict?.acoustic.wpm;
  const activeAlignments =
    (phase === 'ANSWERER_VERDICT' ? answerVerdict?.alignments : askerVerdict?.alignments) || [];
  const activeTip = phase === 'ANSWERER_VERDICT' ? answerVerdict?.tip : askerVerdict?.tip;

  return (
    <div className="flex flex-col gap-3.5 pb-2">
      <div className="tactile-25d rounded-3xl bg-white px-4 py-3 flex items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-[#059669]">
            <Headphones className="w-3.5 h-3.5" />
            <span>
              R{round} · {actorName} {actorRole === 'asker' ? 'Asks' : 'Answers'}
            </span>
          </div>
          <h3 className="text-[19px] font-black text-[#0F172A] truncate leading-tight">
            {topic.title}
          </h3>
          <p className="text-[11px] font-bold text-[#64748B] truncate">{topic.category}</p>
        </div>
        {(isWriting || isSpeaking) && (
          <div className="shrink-0 rounded-2xl border bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D] px-3 py-1.5 flex items-center gap-1.5 num-tabular">
            <Clock className="w-3.5 h-3.5" />
            <span className="text-sm font-black">{Math.ceil(timeLeftSec)}s</span>
          </div>
        )}
      </div>

      {actorRole === 'answerer' && questionContext && (
        <div className="rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] px-3.5 py-2.5">
          <p className="text-[9.5px] font-black uppercase tracking-wider text-[#0284C7]">
            Your Question
          </p>
          <p className="text-sm font-black text-[#0F172A] leading-snug">
            &ldquo;{questionContext}&rdquo;
          </p>
        </div>
      )}

      {phase === 'TOPIC_REVEAL' && (
        <div className="tactile-25d rounded-3xl bg-[#F0FDF4] border-[#86EFAC] p-6 text-center space-y-2.5">
          <p className="text-[10.5px] font-black uppercase tracking-widest text-[#15803D]">
            Round {round} Topic
          </p>
          <h2 className="text-3xl font-black text-[#0F172A]">{topic.title}</h2>
          <p className="text-sm font-bold text-[#334155]">
            {actorName} is about to write and read a question aloud for you.
          </p>
        </div>
      )}

      {(isWriting || isSpeaking || isAuditing) && (
        <div className="tactile-25d rounded-3xl bg-white p-4 space-y-3.5">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-[10.5px] font-black uppercase tracking-wider text-[#64748B]">
              <span className="inline-flex items-center gap-1.5">
                {isLocked ? <Lock className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>
                  {isLocked
                    ? actorRole === 'asker'
                      ? 'Question Locked'
                      : 'Answer Locked'
                    : `${actorName} is typing live...`}
                </span>
              </span>
            </div>

            <div className="min-h-[84px] rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-4 flex items-center">
              {tokens.length > 0 && isSpeaking ? (
                <div className="flex flex-wrap gap-1.5">
                  {tokens.map((tok, idx) => (
                    <span
                      key={`${tok}-${idx}`}
                      className={`rounded-xl px-2 py-1 text-[15.5px] font-black border ${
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
                <p className="text-[15.5px] font-black text-[#0F172A] leading-snug">
                  {liveText}
                  {!isLocked && (
                    <span className="inline-block w-0.5 h-4 bg-[#0EA5E9] ml-0.5 align-middle animate-pulse" />
                  )}
                </p>
              ) : (
                <p className="text-xs font-bold text-[#94A3B8]">
                  Waiting for {actorName} to start typing...
                </p>
              )}
            </div>
          </div>

          {isSpeaking && (
            <div className="space-y-2.5 flex flex-col items-center">
              <LiveWaveform120
                active={actorRecording}
                getLevel={getActorLiveLevel}
                accentColor="#0F172A"
              />
              {actorTranscriptPreview && (
                <p className="text-xs font-bold text-[#0369A1] text-center">
                  &ldquo;{actorTranscriptPreview}&rdquo;
                </p>
              )}
            </div>
          )}

          {isAuditing && (
            <div className="flex items-center justify-center gap-2 py-3 text-xs font-black text-[#0284C7]">
              <Sparkles className="w-4 h-4 animate-pulse" />
              <span>Evaluating {actorName}&apos;s {actorRole === 'asker' ? 'question' : 'answer'}...</span>
            </div>
          )}
        </div>
      )}

      {isVerdict && (
        <div className="tactile-25d rounded-3xl bg-white p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-[#059669]">
                {actorRole === 'asker' ? 'Question Verdict' : 'Answer Verdict'}
              </p>
              <h3 className="text-lg font-black text-[#0F172A]">
                {actorName} scored {activeVerdictScore ?? 0} pts
              </h3>
            </div>
            <span className="text-xs font-black text-[#0284C7] num-tabular">
              Match {activeVerdictMatch ?? 0}% · {activeVerdictWpm ?? 0} WPM
            </span>
          </div>

          {activeAlignments.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {activeAlignments.map((w, idx) => (
                <span
                  key={`${w.expected}-${idx}`}
                  className={`rounded-lg px-2 py-0.5 text-xs font-extrabold border ${
                    w.status === 'exact'
                      ? 'bg-[#DCFCE7] border-[#86EFAC] text-[#166534]'
                      : w.status === 'near'
                      ? 'bg-[#FEF3C7] border-[#FCD34D] text-[#92400E]'
                      : 'bg-[#FEE2E2] border-[#FCA5A5] text-[#991B1B]'
                  }`}
                >
                  {w.expected}
                </span>
              ))}
            </div>
          )}

          {activeTip && <p className="text-xs font-bold text-[#334155] leading-snug">{activeTip}</p>}
        </div>
      )}

      {isVerdict && phase === 'ANSWERER_VERDICT' && (
        <button
          type="button"
          onClick={onAcknowledgeContinue}
          className="tactile-25d tactile-25d-interactive w-full h-12 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-sm font-black"
          style={{ ['--lip-color' as string]: '#0284C7' }}
        >
          {continueLabel}
        </button>
      )}
    </div>
  );
}
