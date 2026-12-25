// Unified High-Craft Liquid Glass Round Verdict Card (Revision 26 Step 3)
// Shared by both Asker (#0EA5E9) and Answerer (#10B981) roles with animated SVG score ring,
// 4 symmetric metric boxes, calibrated PACE labels (Slow/Steady/Natural/Brisk/Fast),
// zero-noise Suggested Upgrade suppression, deduplicated Quick Fixes, and 1v1 handoff bar.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { m, useReducedMotion } from 'framer-motion';
import { AlertTriangle, ArrowRight, CheckCircle2, Clock, Mic, Square } from 'lucide-react';
import { tokenizeWords } from './grammarAudit';
import { computeShadowMatchPct, extractRecoverySkills } from './shadowClient';
import { startVoxVoiceCapture, type VoiceCaptureController } from './voiceCapture';
import type { AnswerAuditResult, AskerAuditResult } from './types';

interface RoundVerdictViewProps {
  role: 'asker' | 'answerer';
  auditResult: AskerAuditResult | AnswerAuditResult;
  writtenText?: string;
  comparison?: {
    myLabel: string;
    myTotal: number;
    oppLabel: string;
    oppTotal: number;
  } | null;
  transitionStatus?: string | null;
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
}

const RING_SIZE = 62;
const RING_RADIUS = 26;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function normalizeForCompare(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function RoundVerdictView({
  role,
  auditResult,
  writtenText = '',
  comparison,
  transitionStatus = null,
  transitionCountdownSec = null,
  shadowRecovery = null,
}: RoundVerdictViewProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const isAsker = role === 'asker';
  const targetScore = Math.max(0, Math.min(100, Math.round(auditResult.overallScore)));
  const [displayScore, setDisplayScore] = useState(prefersReducedMotion ? targetScore : 0);

  // 2-Second Shadow Recovery local state (non-blocking in 1v1!)
  const [shadowState, setShadowState] = useState<'idle' | 'recording' | 'checking' | 'recovered' | 'retry'>('idle');
  const [shadowPct, setShadowPct] = useState<number>(0);
  const [shadowMsg, setShadowMsg] = useState<string | null>(null);
  const shadowCapRef = useRef<VoiceCaptureController | null>(null);
  const shadowTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (shadowTimerRef.current !== null) window.clearTimeout(shadowTimerRef.current);
      shadowCapRef.current?.cancel();
      shadowCapRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (prefersReducedMotion) {
      setDisplayScore(targetScore);
      return;
    }
    let rafId = 0;
    const startTs = performance.now();
    const duration = 640;
    const tick = (now: number) => {
      const t = Math.min(1, (now - startTs) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayScore(Math.round(targetScore * eased));
      if (t < 1) rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [targetScore, prefersReducedMotion]);

  const askerAudit = isAsker ? (auditResult as AskerAuditResult) : null;
  const answerAudit = !isAsker ? (auditResult as AnswerAuditResult) : null;

  const isIncompleteAnswer = useMemo(() => {
    if (isAsker) return false;
    if (auditResult.writing.grammarIssues.some((i) => i.code === 'incomplete_answer')) {
      return true;
    }
    if (writtenText && tokenizeWords(writtenText).length < 6) {
      return true;
    }
    return false;
  }, [isAsker, auditResult.writing.grammarIssues, writtenText]);

  const isCleanPass = useMemo(() => {
    const noFixes =
      auditResult.writing.grammarIssues.length === 0 &&
      auditResult.writing.collocationFixes.length === 0 &&
      auditResult.writing.spellingFixes.length === 0;
    if (askerAudit) return askerAudit.gate.passed && askerAudit.topic.onTopic && noFixes;
    if (answerAudit) {
      return (
        answerAudit.qaMatchScore >= 70 &&
        !answerAudit.tenseMismatch &&
        !answerAudit.isQuestionError &&
        noFixes
      );
    }
    return false;
  }, [askerAudit, answerAudit, auditResult]);

  const headline =
    targetScore >= 90
      ? isAsker
        ? 'Sharp Question'
        : 'Sharp Answer'
      : targetScore >= 75
      ? isAsker
        ? 'Strong Question'
        : 'Strong Answer'
      : isCleanPass
      ? isAsker
        ? 'Question Approved'
        : 'Great Answer'
      : 'Needs Refinement';

  // Honest tier colors: >=90 Emerald, 75-89 Sky/Amber, <75 Soft Rose
  const ringStrokeColor =
    targetScore >= 90 ? '#10B981' : targetScore >= 75 ? '#0EA5E9' : '#E11D48';
  const ringBgClass =
    targetScore >= 90
      ? 'bg-[#F0FDF4] text-[#059669]'
      : targetScore >= 75
      ? 'bg-[#F0F9FF] text-[#0369A1]'
      : 'bg-[#FFF1F2] text-[#BE123C]';
  const strokeOffset = RING_CIRCUMFERENCE * (1 - targetScore / 100);

  const primaryMetric = isAsker
    ? {
        label: 'Topic',
        value: `${auditResult.topic.score}%`,
        color: auditResult.topic.onTopic ? 'text-[#059669]' : 'text-[#BE123C]',
      }
    : {
        label: 'Q-Match',
        value: `${answerAudit?.qaMatchScore ?? 0}%`,
        color:
          (answerAudit?.qaMatchScore ?? 0) >= 70
            ? 'text-[#059669]'
            : (answerAudit?.qaMatchScore ?? 0) >= 45
            ? 'text-[#B45309]'
            : 'text-[#BE123C]',
      };

  const displayPaceLabel =
    auditResult.acoustic.paceLabel === 'Natural & Confident'
      ? 'Natural'
      : auditResult.acoustic.paceLabel;

  const quickFixChips = useMemo(() => {
    const chips: Array<{ wrong: string; fix: string }> = [];
    const seen = new Set<string>();
    for (const sf of auditResult.writing.spellingFixes || []) {
      const k = `${sf.wrote}->${sf.fix}`.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      chips.push({ wrong: sf.wrote, fix: sf.fix });
    }
    for (const gi of auditResult.writing.grammarIssues || []) {
      if (gi.code === 'pos_verb_slot' && gi.suggestion?.includes('->')) {
        const [wrong, fix] = gi.suggestion.split('->').map((s) => s.trim());
        const k = `${wrong}->${fix}`.toLowerCase();
        if (wrong && fix && !seen.has(k)) {
          seen.add(k);
          chips.push({ wrong, fix });
        }
      }
    }
    for (const cf of auditResult.writing.collocationFixes || []) {
      const k = `${cf.wrong}->${cf.fix}`.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        chips.push({ wrong: cf.wrong, fix: cf.fix });
      }
    }
    return chips;
  }, [auditResult]);

  // Suppress Suggested Upgrade when clean, incomplete (<6 words), or identical to written text
  const upgradeText = auditResult.writing.suggestedUpgrade?.trim() || '';
  const showSuggestedUpgrade = Boolean(
    upgradeText &&
      !isCleanPass &&
      !isIncompleteAnswer &&
      (!writtenText || normalizeForCompare(upgradeText) !== normalizeForCompare(writtenText))
  );

  const stopAndCheckShadow = async () => {
    if (shadowTimerRef.current !== null) {
      window.clearTimeout(shadowTimerRef.current);
      shadowTimerRef.current = null;
    }
    const ctrl = shadowCapRef.current;
    if (!ctrl || !shadowRecovery || !upgradeText) {
      setShadowState('idle');
      return;
    }
    shadowCapRef.current = null;
    setShadowState('checking');
    try {
      const captured = await ctrl.stop();
      const localCheck = computeShadowMatchPct(upgradeText, captured.transcript);
      setShadowPct(localCheck.pct);
      if (!localCheck.passed) {
        setShadowState('retry');
        setShadowMsg(`Matched ${localCheck.pct}% — say the upgrade once more.`);
        return;
      }
      const res = await shadowRecovery.onRecover({
        expectedText: upgradeText,
        spokenText: captured.transcript,
        skills: extractRecoverySkills(auditResult),
      });
      if (res.recovered) {
        setShadowState('recovered');
        setShadowPct(res.matchPct || localCheck.pct);
        setShadowMsg(res.xpAwarded > 0 ? `+${res.xpAwarded} XP` : 'Already recovered');
        try {
          if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
            navigator.vibrate(25);
          }
        } catch {
          // ignore unsupported haptics
        }
      } else {
        setShadowState('retry');
        setShadowMsg(res.error || `Matched ${res.matchPct}% — try once more.`);
      }
    } catch {
      setShadowState('retry');
      setShadowMsg('Mic stopped — tap to try again.');
    }
  };

  const handleToggleShadow = async () => {
    if (!shadowRecovery?.enabled || !upgradeText) return;
    if (shadowState === 'recording') {
      await stopAndCheckShadow();
      return;
    }
    if (shadowState === 'checking' || shadowState === 'recovered') return;
    setShadowMsg(null);
    setShadowState('recording');
    try {
      const ctrl = await startVoxVoiceCapture({
        maxDurationSec: 4,
        cloneLocalMicTrack: shadowRecovery.cloneLocalMicTrack ?? (() => null),
        onTick: () => {},
      });
      shadowCapRef.current = ctrl;
      shadowTimerRef.current = window.setTimeout(() => {
        stopAndCheckShadow();
      }, 3200);
    } catch {
      setShadowState('retry');
      setShadowMsg('Microphone unavailable.');
    }
  };

  // Deduplicate lower feedback cards against Quick Fixes chips
  const dedupedFeedbackItems = useMemo(() => {
    const chipStrings = new Set(
      quickFixChips.map((c) => `${c.wrong} -> ${c.fix}`.toLowerCase())
    );
    return (auditResult.feedbackItems || []).filter((item) => {
      const lowerDetail = item.detail.trim().toLowerCase();
      if (quickFixChips.length > 0 && lowerDetail.startsWith('spelling:')) return false;
      if (chipStrings.has(lowerDetail)) return false;
      return true;
    });
  }, [auditResult.feedbackItems, quickFixChips]);

  return (
    <m.div
      initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 14, scale: 0.99 }}
      animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, x: 0, scale: 1 }}
      exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: -14, scale: 0.99 }}
      transition={
        prefersReducedMotion
          ? { duration: 0.18 }
          : { type: 'spring', stiffness: 380, damping: 30 }
      }
      className="rounded-3xl bg-white/92 backdrop-blur-xl border border-slate-900/10 shadow-[0_14px_38px_rgba(15,23,42,0.07)] p-3.5 space-y-2.5"
    >
      {/* Header + Animated Circular Score Ring */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <p
              className={`text-[10px] font-black uppercase tracking-wider ${
                isCleanPass
                  ? 'text-[#059669]'
                  : isAsker
                  ? 'text-[#0284C7]'
                  : 'text-[#059669]'
              }`}
            >
              {isAsker
                ? 'Asker Verdict'
                : `Answer Verdict · ${answerAudit?.qaTypeLabel || 'Direct'}`}
            </p>
            {auditResult.speechMode === 'acoustic_only' && (
              <span className="px-1.5 py-0.5 rounded-md bg-[#F1F5F9] border border-[#CBD5E1] text-[9px] font-black text-[#475569]">
                Acoustic
              </span>
            )}
          </div>
          <h3 className="text-[19px] font-black text-[#0F172A] leading-tight">{headline}</h3>
        </div>

        <div
          className={`relative rounded-full flex items-center justify-center shrink-0 ${ringBgClass}`}
          style={{ width: RING_SIZE, height: RING_SIZE }}
        >
          <svg
            width={RING_SIZE}
            height={RING_SIZE}
            viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
            className="absolute inset-0 -rotate-90"
          >
            <circle
              cx={RING_SIZE / 2}
              cy={RING_SIZE / 2}
              r={RING_RADIUS}
              fill="none"
              stroke="rgba(15,23,42,0.08)"
              strokeWidth={4.5}
            />
            <m.circle
              cx={RING_SIZE / 2}
              cy={RING_SIZE / 2}
              r={RING_RADIUS}
              fill="none"
              stroke={ringStrokeColor}
              strokeWidth={4.5}
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              initial={{
                strokeDashoffset: prefersReducedMotion ? strokeOffset : RING_CIRCUMFERENCE,
              }}
              animate={{ strokeDashoffset: strokeOffset }}
              transition={
                prefersReducedMotion
                  ? { duration: 0.1 }
                  : { duration: 0.68, ease: [0.16, 1, 0.3, 1] }
              }
            />
          </svg>
          <div className="relative z-10 flex flex-col items-center leading-none num-tabular">
            <span className="text-[18px] font-black">{displayScore}</span>
            <span className="text-[7.5px] font-black uppercase tracking-wider opacity-75">pts</span>
          </div>
        </div>
      </div>

      {/* 4 Symmetric Metric Boxes */}
      <div className="grid grid-cols-4 gap-1.5 text-center num-tabular">
        <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-2 min-h-[60px] flex flex-col justify-center">
          <p className="text-[8.5px] font-extrabold uppercase text-[#64748B]">
            {primaryMetric.label}
          </p>
          <p className={`text-sm font-black leading-tight ${primaryMetric.color}`}>
            {primaryMetric.value}
          </p>
        </div>
        <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-2 min-h-[60px] flex flex-col justify-center">
          <p className="text-[8.5px] font-extrabold uppercase text-[#64748B]">Write</p>
          <p
            className={`text-sm font-black leading-tight ${
              auditResult.writing.score >= 90
                ? 'text-[#059669]'
                : auditResult.writing.score >= 75
                ? 'text-[#0284C7]'
                : 'text-[#BE123C]'
            }`}
          >
            {auditResult.writing.score}%
          </p>
        </div>
        <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-2 min-h-[60px] flex flex-col justify-center">
          <p className="text-[8.5px] font-extrabold uppercase text-[#64748B]">Match</p>
          <p className="text-sm font-black leading-tight text-[#0284C7]">
            {auditResult.voiceMatchPct}%
          </p>
        </div>
        <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-2 min-h-[60px] flex flex-col justify-center">
          <p className="text-[8.5px] font-extrabold uppercase text-[#64748B]">Pace</p>
          <p className="text-sm font-black text-[#0F172A] leading-tight">
            {auditResult.acoustic.wpm > 0 ? auditResult.acoustic.wpm : 0}
          </p>
          <p className="text-[8px] font-bold text-[#64748B] truncate leading-none mt-0.5">
            {displayPaceLabel}
          </p>
        </div>
      </div>

      {/* Quick Fixes Chips */}
      {quickFixChips.length > 0 && (
        <div className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] px-3 py-2 space-y-1.5">
          <p className="text-[9.5px] font-black uppercase tracking-wider text-[#B45309]">
            Quick Fixes
          </p>
          <div className="flex flex-wrap gap-1.5">
            {quickFixChips.map((chip, idx) => (
              <span
                key={`${chip.wrong}-${idx}`}
                className="inline-flex items-center gap-1 rounded-full bg-white border border-[#FCD34D] px-2.5 py-0.5 text-[11px] font-extrabold text-[#92400E]"
              >
                <span className="line-through opacity-75">{chip.wrong}</span>
                <ArrowRight className="w-3 h-3 text-[#D97706]" />
                <span className="text-[#059669]">{chip.fix}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Suggested Upgrade (hidden when clean, identical, or incomplete <6 words) */}
      {showSuggestedUpgrade && (
        <div className="rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] px-3 py-2 space-y-2">
          <div className="space-y-0.5">
            <p className="text-[9.5px] font-black uppercase tracking-wider text-[#0284C7]">
              Suggested Upgrade
            </p>
            <p className="text-[12.5px] font-black text-[#0F172A] leading-snug">{upgradeText}</p>
          </div>

          {shadowRecovery?.enabled && (
            <div className="pt-1 border-t border-[#BAE6FD]/70 flex items-center justify-between gap-2">
              {shadowState === 'recovered' ? (
                <div className="w-full rounded-xl bg-[#ECFDF5] border border-[#6EE7B7] px-2.5 py-1.5 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-black text-[#059669]">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
                    <span>Recovered +5 XP</span>
                  </span>
                  <span className="text-[10px] font-extrabold text-[#047857] num-tabular">
                    {shadowPct}% match
                  </span>
                </div>
              ) : (
                <>
                  <p className="text-[10.5px] font-bold text-[#475569] leading-tight min-w-0">
                    {shadowMsg || 'Speak the corrected line to lock it in.'}
                  </p>
                  <button
                    type="button"
                    disabled={shadowState === 'checking'}
                    onClick={handleToggleShadow}
                    className={`shrink-0 h-8 px-2.5 rounded-xl border text-[10.5px] font-black inline-flex items-center gap-1.5 transition-colors ${
                      shadowState === 'recording'
                        ? 'bg-[#EF4444] border-[#DC2626] text-white'
                        : 'bg-white border-[#7DD3FC] text-[#0284C7] hover:bg-[#E0F2FE]'
                    }`}
                  >
                    {shadowState === 'recording' ? (
                      <>
                        <Square className="w-3 h-3 fill-current" strokeWidth={2} />
                        <span>Done</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-3 h-3" strokeWidth={2.2} />
                        <span>
                          {shadowState === 'checking'
                            ? 'Checking...'
                            : 'Fix & Speak (+5 XP)'}
                        </span>
                      </>
                    )}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Word Match w/ +extra red chips */}
      {auditResult.alignments.length > 0 && (
        <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-2.5 space-y-1.5">
          <div className="flex items-center justify-between text-[9.5px] font-black uppercase text-[#64748B]">
            <span>Word Match</span>
            {auditResult.extraSpokenWords && auditResult.extraSpokenWords.length > 0 ? (
              <span className="text-[#BE123C]">
                +{auditResult.extraSpokenWords.length} extra
              </span>
            ) : (
              <span>Prosody: {auditResult.acoustic.prosody.label}</span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {auditResult.alignments.map((w, idx) => (
              <span
                key={`${w.expected}-${idx}`}
                className={`rounded-lg px-2 py-0.5 text-[11.5px] font-extrabold border ${
                  w.status === 'exact'
                    ? 'bg-[#DCFCE7] border-[#86EFAC] text-[#166534]'
                    : w.status === 'near'
                    ? 'bg-[#FEF3C7] border-[#FCD34D] text-[#92400E]'
                    : 'bg-[#FEE2E2] border-[#FCA5A5] text-[#991B1B]'
                }`}
                title={w.spoken ? `Heard: ${w.spoken}` : 'Not heard'}
              >
                {w.expected}
              </span>
            ))}
            {(auditResult.extraSpokenWords || []).slice(0, 6).map((ew, idx) => (
              <span
                key={`extra-${ew}-${idx}`}
                className="rounded-lg px-2 py-0.5 text-[11.5px] font-extrabold border bg-[#FEF2F2] border-[#FCA5A5] text-[#B91C1C] line-through"
                title="Extra word spoken"
              >
                +{ew}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Concrete Coaching Cards (deduplicated against Quick Fixes) */}
      {dedupedFeedbackItems.length > 0 && (
        <div className="space-y-1.5">
          {dedupedFeedbackItems.map((item, idx) => (
            <div
              key={`${item.kind}-${idx}`}
              className={`rounded-2xl border px-3 py-2 flex items-start gap-2 ${
                item.kind === 'praise'
                  ? 'bg-[#F0FDF4] border-[#BBF7D0]'
                  : item.kind === 'grammar'
                  ? 'bg-[#FFF1F2] border-[#FECDD3]'
                  : item.kind === 'repair'
                  ? 'bg-[#F0F9FF] border-[#BAE6FD]'
                  : 'bg-[#FFFBEB] border-[#FDE68A]'
              }`}
            >
              {item.kind === 'praise' ? (
                <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    item.kind === 'grammar'
                      ? 'text-[#E11D48]'
                      : item.kind === 'repair'
                      ? 'text-[#0284C7]'
                      : 'text-[#D97706]'
                  }`}
                />
              )}
              <div className="min-w-0 space-y-0.5">
                <p
                  className={`text-[10px] font-black uppercase tracking-wide ${
                    item.kind === 'praise'
                      ? 'text-[#059669]'
                      : item.kind === 'grammar'
                      ? 'text-[#BE123C]'
                      : item.kind === 'repair'
                      ? 'text-[#0369A1]'
                      : 'text-[#B45309]'
                  }`}
                >
                  {item.title}
                </p>
                <p className="text-[11.5px] font-bold text-[#1E293B] leading-snug">{item.detail}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 1v1 Transition Status Bar */}
      {transitionStatus && (
        <div className="rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] px-3 py-2 flex items-center justify-between gap-2">
          <span className="text-[11px] font-extrabold text-[#0369A1] truncate">
            {transitionStatus}
          </span>
          {typeof transitionCountdownSec === 'number' && transitionCountdownSec > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-white border border-[#7DD3FC] px-2 py-0.5 text-[10px] font-black text-[#0284C7] num-tabular shrink-0">
              <Clock className="w-3 h-3" />
              <span>{transitionCountdownSec}s</span>
            </span>
          )}
        </div>
      )}

      {/* Compact Running Score Comparison */}
      {comparison && (
        <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-1.5 flex items-center justify-between gap-3 num-tabular">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[10px] font-black uppercase text-[#0284C7] truncate">
              {comparison.myLabel}
            </span>
            <span className="text-xs font-black text-[#0F172A]">{comparison.myTotal}</span>
          </div>
          <span className="text-[9.5px] font-black uppercase tracking-wider text-[#94A3B8]">
            Match Total
          </span>
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-xs font-black text-[#0F172A]">{comparison.oppTotal}</span>
            <span className="text-[10px] font-black uppercase text-[#059669] truncate">
              {comparison.oppLabel}
            </span>
          </div>
        </div>
      )}
    </m.div>
  );
}
