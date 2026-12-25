// Unified High-Craft Liquid Glass Round Verdict Card (Revision 26)
// Shared by both Asker (#0EA5E9) and Answerer (#10B981) roles with animated score ring,
// 4 balanced metric boxes, Word Match (+extra chips), Quick Fixes, Suggested Upgrade,
// and running match score comparison — zero emojis.
import React, { useEffect, useMemo, useState } from 'react';
import { m } from 'framer-motion';
import { AlertTriangle, ArrowRight, CheckCircle2 } from 'lucide-react';
import type { AnswerAuditResult, AskerAuditResult } from './types';

interface RoundVerdictViewProps {
  role: 'asker' | 'answerer';
  auditResult: AskerAuditResult | AnswerAuditResult;
  comparison?: {
    myLabel: string;
    myTotal: number;
    oppLabel: string;
    oppTotal: number;
  } | null;
}

const RING_SIZE = 62;
const RING_RADIUS = 26;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function RoundVerdictView({ role, auditResult, comparison }: RoundVerdictViewProps) {
  const isAsker = role === 'asker';
  const targetScore = Math.max(0, Math.min(100, Math.round(auditResult.overallScore)));
  const [displayScore, setDisplayScore] = useState(0);

  useEffect(() => {
    let rafId = 0;
    const startTs = performance.now();
    const duration = 680;
    const tick = (now: number) => {
      const t = Math.min(1, (now - startTs) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayScore(Math.round(targetScore * eased));
      if (t < 1) rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [targetScore]);

  const askerAudit = isAsker ? (auditResult as AskerAuditResult) : null;
  const answerAudit = !isAsker ? (auditResult as AnswerAuditResult) : null;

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

  const ringStrokeColor =
    targetScore >= 85 ? '#16A34A' : targetScore >= 65 ? '#D97706' : '#DC2626';
  const ringBgClass =
    targetScore >= 85
      ? 'bg-[#F0FDF4] text-[#15803D]'
      : targetScore >= 65
      ? 'bg-[#FFFBEB] text-[#B45309]'
      : 'bg-[#FEF2F2] text-[#DC2626]';
  const strokeOffset = RING_CIRCUMFERENCE * (1 - targetScore / 100);

  const primaryMetric = isAsker
    ? {
        label: 'Topic',
        value: `${auditResult.topic.score}%`,
        color: auditResult.topic.onTopic ? 'text-[#15803D]' : 'text-[#DC2626]',
      }
    : {
        label: 'Q-Match',
        value: `${answerAudit?.qaMatchScore ?? 0}%`,
        color:
          (answerAudit?.qaMatchScore ?? 0) >= 70
            ? 'text-[#15803D]'
            : (answerAudit?.qaMatchScore ?? 0) >= 45
            ? 'text-[#B45309]'
            : 'text-[#DC2626]',
      };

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

  const showSuggestedUpgrade = Boolean(
    auditResult.writing.suggestedUpgrade && !isCleanPass
  );

  return (
    <m.div
      initial={{ opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 360, damping: 30 }}
      className="rounded-3xl bg-white/92 backdrop-blur-xl border border-slate-900/10 shadow-[0_14px_38px_rgba(15,23,42,0.07)] p-4 space-y-3"
    >
      {/* Header + Animated Circular Score Ring */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <p
              className={`text-[10px] font-black uppercase tracking-wider ${
                isCleanPass
                  ? 'text-[#15803D]'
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
              initial={{ strokeDashoffset: RING_CIRCUMFERENCE }}
              animate={{ strokeDashoffset: strokeOffset }}
              transition={{ duration: 0.72, ease: [0.16, 1, 0.3, 1] }}
            />
          </svg>
          <div className="relative z-10 flex flex-col items-center leading-none num-tabular">
            <span className="text-[18px] font-black">{displayScore}</span>
            <span className="text-[7.5px] font-black uppercase tracking-wider opacity-75">pts</span>
          </div>
        </div>
      </div>

      {/* 4 Balanced Metric Boxes */}
      <div className="grid grid-cols-4 gap-1.5 text-center num-tabular">
        <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-2">
          <p className="text-[8.5px] font-extrabold uppercase text-[#64748B]">
            {primaryMetric.label}
          </p>
          <p className={`text-sm font-black ${primaryMetric.color}`}>{primaryMetric.value}</p>
        </div>
        <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-2">
          <p className="text-[8.5px] font-extrabold uppercase text-[#64748B]">Write</p>
          <p
            className={`text-sm font-black ${
              auditResult.writing.score >= 89
                ? 'text-[#15803D]'
                : auditResult.writing.score >= 65
                ? 'text-[#B45309]'
                : 'text-[#DC2626]'
            }`}
          >
            {auditResult.writing.score}%
          </p>
        </div>
        <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-2">
          <p className="text-[8.5px] font-extrabold uppercase text-[#64748B]">Match</p>
          <p className="text-sm font-black text-[#0284C7]">{auditResult.voiceMatchPct}%</p>
        </div>
        <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-2">
          <p className="text-[8.5px] font-extrabold uppercase text-[#64748B]">Pace</p>
          <p className="text-sm font-black text-[#0F172A] leading-tight">
            {auditResult.acoustic.wpm > 0 ? auditResult.acoustic.wpm : 0}
          </p>
          <p className="text-[8px] font-bold text-[#64748B] truncate leading-none">
            {auditResult.acoustic.paceLabel === 'Natural & Confident'
              ? 'Natural'
              : auditResult.acoustic.paceLabel}
          </p>
        </div>
      </div>

      {/* Quick Fixes Chips */}
      {quickFixChips.length > 0 && (
        <div className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] px-3 py-2.5 space-y-1.5">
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
                <span className="text-[#15803D]">{chip.fix}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Suggested Upgrade (hidden when turn is clean) */}
      {showSuggestedUpgrade && (
        <div className="rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] px-3 py-2.5 space-y-0.5">
          <p className="text-[9.5px] font-black uppercase tracking-wider text-[#0284C7]">
            Suggested Upgrade
          </p>
          <p className="text-[12.5px] font-black text-[#0F172A] leading-snug">
            {auditResult.writing.suggestedUpgrade}
          </p>
        </div>
      )}

      {/* Word Match w/ +extra red chips */}
      {auditResult.alignments.length > 0 && (
        <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3 space-y-1.5">
          <div className="flex items-center justify-between text-[9.5px] font-black uppercase text-[#64748B]">
            <span>Word Match</span>
            {auditResult.extraSpokenWords && auditResult.extraSpokenWords.length > 0 ? (
              <span className="text-[#DC2626]">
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

      {/* Concrete Coaching Cards */}
      <div className="space-y-2">
        {auditResult.feedbackItems.map((item, idx) => (
          <div
            key={`${item.kind}-${idx}`}
            className={`rounded-2xl border px-3 py-2 flex items-start gap-2 ${
              item.kind === 'praise'
                ? 'bg-[#F0FDF4] border-[#BBF7D0]'
                : item.kind === 'grammar'
                ? 'bg-[#FEF2F2] border-[#FECACA]'
                : item.kind === 'repair'
                ? 'bg-[#F0F9FF] border-[#BAE6FD]'
                : 'bg-[#FFFBEB] border-[#FDE68A]'
            }`}
          >
            {item.kind === 'praise' ? (
              <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  item.kind === 'grammar'
                    ? 'text-[#DC2626]'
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
                    ? 'text-[#15803D]'
                    : item.kind === 'grammar'
                    ? 'text-[#B91C1C]'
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

      {/* Compact Running Score Comparison */}
      {comparison && (
        <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2 flex items-center justify-between gap-3 num-tabular">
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
