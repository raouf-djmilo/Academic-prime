// Academic 3-Card Liquid Glass Round Results View (Revision 32.1)
// - Card 1: Header + adaptive L1-L4 Quality badge + 4 balanced metrics (Task/Relevance, Writing, Speaking, Fluency WPM)
// - Card 2: Writing Review (Inline LCS Diff: remove strikethrough + amber spelling/replace) + Model + Practice (+5 XP)
// - Card 3: Speaking Check (standard English words from Gemini ONLY — ZERO misspelled typos green!) + real audio note
// - Optional integrated CTA keeps the Continue / Stage 2 button mounted inside AnimatePresence (zero exit flash!)
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { m, useReducedMotion } from 'framer-motion';
import { ArrowRight, CheckCircle2, Mic, Square } from 'lucide-react';
import { verifyShadowSpeechAsync } from './auditContract';
import {
  buildInlineWritingDiff,
  buildSpeakingWordChecks,
  formatNonSpeechTranscript,
  formatSkillLabel,
  isNonSpeechTranscript,
  isRemovalFix,
  tokenizeWords,
} from './textUtils';
import { extractRecoverySkills } from './shadowClient';
import { startVoxVoiceCapture, type VoiceCaptureController } from './voiceCapture';
import type { AnswerAuditResult, AskerAuditResult } from './types';

interface RoundVerdictViewProps {
  role: 'asker' | 'answerer';
  auditResult: AskerAuditResult | AnswerAuditResult;
  writtenText?: string;
  onContinue?: () => void;
  continueLabel?: string;
  transitionCountdownSec?: number | null;
  onShadowActiveChange?: (active: boolean) => void;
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

const RING_SIZE = 52;
const RING_RADIUS = 21.5;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function normalizeForCompare(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

function getAcademicTier(score: number): {
  label: string;
  stroke: string;
  ringBg: string;
  badgeClass: string;
} {
  if (score >= 90) {
    return {
      label: 'Exemplary',
      stroke: '#10B981',
      ringBg: 'bg-[#F0FDF4] text-[#059669]',
      badgeClass: 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]',
    };
  }
  if (score >= 75) {
    return {
      label: 'Proficient',
      stroke: '#0EA5E9',
      ringBg: 'bg-[#F0F9FF] text-[#0369A1]',
      badgeClass: 'bg-[#F0F9FF] border-[#BAE6FD] text-[#0369A1]',
    };
  }
  if (score >= 55) {
    return {
      label: 'Developing',
      stroke: '#D97706',
      ringBg: 'bg-[#FFFBEB] text-[#B45309]',
      badgeClass: 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]',
    };
  }
  return {
    label: 'Needs Practice',
    stroke: '#E11D48',
    ringBg: 'bg-[#FFF1F2] text-[#BE123C]',
    badgeClass: 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C]',
  };
}

function getQualityBadgeMeta(
  role: 'asker' | 'answerer',
  level: 1 | 2 | 3 | 4 | undefined
): { label: string; cls: string } {
  const ql = level || 2;
  if (role === 'asker') {
    if (ql === 1) return { label: 'L1 Broken', cls: 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C]' };
    if (ql === 2) return { label: 'L2 Basic Closed', cls: 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]' };
    if (ql === 3) return { label: 'L3 Clear Open', cls: 'bg-[#F0F9FF] border-[#BAE6FD] text-[#0369A1]' };
    return { label: 'L4 Academic', cls: 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]' };
  }
  if (ql === 1) return { label: 'L1 Incomplete', cls: 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C]' };
  if (ql === 2) return { label: 'L2 Simple', cls: 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]' };
  if (ql === 3) return { label: 'L3 Clear Direct', cls: 'bg-[#F0F9FF] border-[#BAE6FD] text-[#0369A1]' };
  return { label: 'L4 Developed', cls: 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]' };
}

function metricColor(score: number): string {
  if (score >= 85) return 'text-[#059669]';
  if (score >= 60) return 'text-[#0284C7]';
  if (score >= 40) return 'text-[#B45309]';
  return 'text-[#BE123C]';
}

export function RoundVerdictView({
  role,
  auditResult,
  writtenText = '',
  onContinue,
  continueLabel,
  transitionCountdownSec = null,
  onShadowActiveChange,
  shadowRecovery = null,
}: RoundVerdictViewProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const isAsker = role === 'asker';
  const targetScore = Math.max(0, Math.min(100, Math.round(auditResult.overallScore)));
  const [displayScore, setDisplayScore] = useState(prefersReducedMotion ? targetScore : 0);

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
      onShadowActiveChange?.(false);
    };
  }, [onShadowActiveChange]);

  useEffect(() => {
    if (prefersReducedMotion) {
      setDisplayScore(targetScore);
      return;
    }
    let rafId = 0;
    const startTs = performance.now();
    const duration = 520;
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
  const failedSkills = useMemo(
    () => (auditResult.turnSkills?.failedSkills || []).filter(Boolean),
    [auditResult.turnSkills?.failedSkills]
  );

  const isIncompleteAnswer = useMemo(() => {
    if (isAsker) return false;
    if (auditResult.writing.grammarIssues.some((i) => i.code === 'incomplete_answer')) return true;
    if (failedSkills.includes('incomplete_sentence')) return true;
    if (writtenText && tokenizeWords(writtenText).length < 6) return true;
    return false;
  }, [isAsker, auditResult.writing.grammarIssues, failedSkills, writtenText]);

  const isCleanPass = useMemo(() => {
    const noFixes =
      auditResult.writing.grammarIssues.length === 0 &&
      auditResult.writing.collocationFixes.length === 0 &&
      auditResult.writing.spellingFixes.length === 0 &&
      failedSkills.length === 0;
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
  }, [askerAudit, answerAudit, auditResult, failedSkills]);

  const tier = getAcademicTier(targetScore);
  const qualityBadge = getQualityBadgeMeta(role, auditResult.qualityLevel);
  const strokeOffset = RING_CIRCUMFERENCE * (1 - targetScore / 100);
  const speakingScore = Math.max(0, Math.min(100, Math.round(auditResult.acoustic.score)));

  const primaryMetric = isAsker
    ? {
        label: 'Task',
        value: `${auditResult.topic.score}%`,
        color: metricColor(auditResult.topic.score),
      }
    : {
        label: 'Relevance',
        value: `${answerAudit?.qaMatchScore ?? 0}%`,
        color: metricColor(answerAudit?.qaMatchScore ?? 0),
      };

  const displayPaceLabel =
    auditResult.acoustic.paceLabel === 'Natural & Confident'
      ? 'Natural'
      : auditResult.acoustic.paceLabel;

  // Consolidate all wrong->fix & removal pairs (up to 6) for Inline Diff + Speaking Check equivalence
  const fixPairs = useMemo(() => {
    const out: Array<{ wrong: string; fix: string }> = [];
    const seen = new Set<string>();
    const add = (wrong: string, fix: string) => {
      const k = `${wrong}->${fix}`.toLowerCase();
      if (!wrong || seen.has(k)) return;
      seen.add(k);
      out.push({ wrong, fix });
    };
    for (const sf of auditResult.writing.spellingFixes || []) add(sf.wrote, sf.fix);
    for (const cf of auditResult.writing.collocationFixes || []) add(cf.wrong, cf.fix);
    for (const gi of auditResult.writing.grammarIssues || []) {
      if (gi.suggestion?.includes('->')) {
        const [wrong, fix] = gi.suggestion.split('->').map((s) => s.trim());
        if (wrong) add(wrong, isRemovalFix(fix) ? '' : fix);
      }
    }
    return out.slice(0, 6);
  }, [auditResult.writing]);

  const upgradeText = auditResult.writing.suggestedUpgrade?.trim() || '';
  const showSuggestedModel = Boolean(
    upgradeText &&
      !isCleanPass &&
      !isIncompleteAnswer &&
      (!writtenText || normalizeForCompare(upgradeText) !== normalizeForCompare(writtenText))
  );

  const inlineDiffTokens = useMemo(
    () => buildInlineWritingDiff(writtenText, upgradeText || null, fixPairs),
    [writtenText, upgradeText, fixPairs]
  );
  const hasDiffEdits = useMemo(
    () => inlineDiffTokens.some((tok) => tok.kind !== 'ok'),
    [inlineDiffTokens]
  );

  const pronunciationWords = useMemo(
    () => (auditResult.pronunciationWords || []).filter(Boolean),
    [auditResult.pronunciationWords]
  );
  const nonSpeech = Boolean(
    auditResult.transcriptUsed && isNonSpeechTranscript(auditResult.transcriptUsed)
  );
  const speakingChecks = useMemo(
    () =>
      buildSpeakingWordChecks(
        auditResult.transcriptUsed,
        writtenText,
        fixPairs,
        pronunciationWords
      ),
    [auditResult.transcriptUsed, writtenText, fixPairs, pronunciationWords]
  );

  const heardStatus = nonSpeech
    ? { label: 'No English Speech', cls: 'text-[#BE123C]' }
    : speakingScore >= 75
    ? { label: 'Clear Speech', cls: 'text-[#059669]' }
    : speakingScore >= 45
    ? { label: 'Needs Clarity', cls: 'text-[#B45309]' }
    : { label: 'Audio Mismatch', cls: 'text-[#BE123C]' };

  // Split coaching notes strictly: writing/grammar/task -> Card 2; real acoustic -> Card 3
  const { writingNote, speakingNote } = useMemo(() => {
    const items = auditResult.feedbackItems || [];
    let wNote: string | null = null;
    let sNote: string | null = null;
    for (const item of items) {
      if (item.kind === 'pronunciation') {
        // Never display a note that mixes "spelling" into the Speaking Check card
        if (!/spelling/i.test(item.detail)) {
          sNote = item.detail;
        } else if (!wNote) {
          wNote = item.detail;
        }
      } else if (!wNote && item.detail) {
        wNote = item.detail;
      }
    }
    if (!sNote && pronunciationWords.length > 0 && !nonSpeech) {
      sNote = `Clarify pronunciation of: ${pronunciationWords.join(', ')}.`;
    }
    return { writingNote: wNote, speakingNote: sNote };
  }, [auditResult.feedbackItems, pronunciationWords, nonSpeech]);

  const stopAndCheckShadow = async () => {
    if (shadowTimerRef.current !== null) {
      window.clearTimeout(shadowTimerRef.current);
      shadowTimerRef.current = null;
    }
    const ctrl = shadowCapRef.current;
    if (!ctrl || !shadowRecovery || !upgradeText) {
      setShadowState('idle');
      onShadowActiveChange?.(false);
      return;
    }
    shadowCapRef.current = null;
    setShadowState('checking');
    try {
      const captured = await ctrl.stop();
      const shadowCheck = await verifyShadowSpeechAsync({
        targetText: upgradeText,
        audioBlob: captured.audioBlob,
        audioMimeType: captured.audioMimeType,
        durationSec: captured.durationSec,
      });
      setShadowPct(shadowCheck.match);
      if (!shadowCheck.ok) {
        setShadowState('retry');
        setShadowMsg(shadowCheck.error || 'Could not verify speech. Tap to retry.');
        return;
      }
      if (!shadowCheck.passed) {
        setShadowState('retry');
        setShadowMsg(`Matched ${shadowCheck.match}% — say the model line clearly.`);
        return;
      }
      const res = await shadowRecovery.onRecover({
        expectedText: upgradeText,
        spokenText: shadowCheck.tr || upgradeText,
        skills: extractRecoverySkills(auditResult),
      });
      if (res.recovered) {
        setShadowState('recovered');
        setShadowPct(res.matchPct || shadowCheck.match);
        setShadowMsg(res.xpAwarded > 0 ? `+${res.xpAwarded} XP` : 'Already practiced');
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
    } finally {
      onShadowActiveChange?.(false);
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
    onShadowActiveChange?.(true);
    try {
      const ctrl = await startVoxVoiceCapture({
        maxDurationSec: 4,
        cloneLocalMicTrack: shadowRecovery.cloneLocalMicTrack ?? (() => null),
        onTick: () => {},
      });
      shadowCapRef.current = ctrl;
      shadowTimerRef.current = window.setTimeout(() => {
        stopAndCheckShadow();
      }, 3400);
    } catch {
      setShadowState('retry');
      setShadowMsg('Microphone unavailable.');
      onShadowActiveChange?.(false);
    }
  };

  return (
    <m.div
      initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.99 }}
      animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
      exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
      transition={
        prefersReducedMotion
          ? { duration: 0.14 }
          : { type: 'spring', stiffness: 420, damping: 34 }
      }
      className="flex flex-col gap-2"
    >
      {/* CARD 1: Academic Score Header + L1-L4 Quality Badge + 4 Metrics (WPM Explicit) */}
      <div className="rounded-3xl bg-white/95 border border-slate-900/10 shadow-[0_8px_22px_rgba(15,23,42,0.05)] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2.5">
          <div className="min-w-0 space-y-1">
            <p
              className={`text-[9.5px] font-black uppercase tracking-wider leading-none ${
                isAsker ? 'text-[#0284C7]' : 'text-[#059669]'
              }`}
            >
              {isAsker ? 'Question Results' : 'Answer Results'}
            </p>
            <div className="flex items-center gap-1.5 flex-wrap">
              <h3 className="text-[18px] font-black text-[#0F172A] leading-none">
                {tier.label}
              </h3>
              <span
                className={`px-1.5 py-0.5 rounded-full border text-[9px] font-black leading-none ${qualityBadge.cls}`}
              >
                {qualityBadge.label}
              </span>
            </div>
          </div>

          <div
            className={`relative rounded-full flex items-center justify-center shrink-0 ${tier.ringBg}`}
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
                strokeWidth={4}
              />
              <m.circle
                cx={RING_SIZE / 2}
                cy={RING_SIZE / 2}
                r={RING_RADIUS}
                fill="none"
                stroke={tier.stroke}
                strokeWidth={4}
                strokeLinecap="round"
                strokeDasharray={RING_CIRCUMFERENCE}
                initial={{
                  strokeDashoffset: prefersReducedMotion ? strokeOffset : RING_CIRCUMFERENCE,
                }}
                animate={{ strokeDashoffset: strokeOffset }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0.1 }
                    : { duration: 0.56, ease: [0.16, 1, 0.3, 1] }
                }
              />
            </svg>
            <span className="relative z-10 text-[15.5px] font-black num-tabular leading-none">
              {displayScore}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-1.5 text-center num-tabular">
          <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-1 py-1.5 min-h-[52px] flex flex-col justify-center">
            <p className="text-[8.5px] font-extrabold uppercase text-[#64748B]">
              {primaryMetric.label}
            </p>
            <p className={`text-[13.5px] font-black leading-tight ${primaryMetric.color}`}>
              {primaryMetric.value}
            </p>
          </div>
          <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-1 py-1.5 min-h-[52px] flex flex-col justify-center">
            <p className="text-[8.5px] font-extrabold uppercase text-[#64748B]">Writing</p>
            <p className={`text-[13.5px] font-black leading-tight ${metricColor(auditResult.writing.score)}`}>
              {auditResult.writing.score}%
            </p>
          </div>
          <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-1 py-1.5 min-h-[52px] flex flex-col justify-center">
            <p className="text-[8.5px] font-extrabold uppercase text-[#64748B]">Speaking</p>
            <p className={`text-[13.5px] font-black leading-tight ${metricColor(speakingScore)}`}>
              {speakingScore}%
            </p>
          </div>
          <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-1 py-1.5 min-h-[52px] flex flex-col justify-center">
            <p className="text-[8.5px] font-extrabold uppercase text-[#64748B]">Fluency</p>
            <p className="text-[12.5px] font-black text-[#0F172A] leading-tight">
              {auditResult.acoustic.wpm > 0 ? `${auditResult.acoustic.wpm}` : '--'}
              {auditResult.acoustic.wpm > 0 && (
                <span className="text-[7.5px] font-extrabold text-[#64748B] ml-0.5">WPM</span>
              )}
            </p>
            <p className="text-[7.5px] font-bold text-[#64748B] truncate leading-none mt-0.5">
              {auditResult.acoustic.wpm > 0 ? displayPaceLabel : 'No Speech'}
            </p>
          </div>
        </div>
      </div>

      {/* CARD 2: Writing Review (Inline LCS Diff) + Model + Practice (+5 XP) */}
      <div className="rounded-3xl bg-white/95 border border-slate-900/10 shadow-[0_8px_22px_rgba(15,23,42,0.05)] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <p className="text-[9.5px] font-black uppercase tracking-wider text-[#64748B]">
            Writing Review
          </p>
          {failedSkills.length > 0 ? (
            <div className="flex items-center gap-1 flex-wrap justify-end">
              {failedSkills.slice(0, 2).map((skill) => (
                <span
                  key={skill}
                  className="rounded-full bg-[#FFFBEB] border border-[#FDE68A] px-1.5 py-0.5 text-[8.5px] font-black text-[#B45309] leading-none"
                >
                  {formatSkillLabel(skill)}
                </span>
              ))}
            </div>
          ) : !hasDiffEdits ? (
            <span className="text-[9px] font-black uppercase text-[#059669]">Clean</span>
          ) : null}
        </div>

        {/* Inline Diff of student's exact written sentence */}
        {inlineDiffTokens.length > 0 && (
          <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 py-2 flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-[12.5px] font-bold leading-snug">
            {inlineDiffTokens.map((tok, idx) => {
              if (tok.kind === 'remove') {
                return (
                  <span
                    key={`${tok.text}-${idx}`}
                    className="inline-flex items-center gap-0.5 rounded-md bg-[#FEE2E2] border border-[#FCA5A5] px-1.5 py-0.5 text-[11px] font-extrabold text-[#B91C1C]"
                    title="Remove extra word"
                  >
                    <span className="line-through">{tok.text}</span>
                    <span className="text-[9.5px] opacity-80">×</span>
                  </span>
                );
              }
              if (tok.kind === 'spelling' || tok.kind === 'replace') {
                return (
                  <span
                    key={`${tok.text}-${idx}`}
                    className="inline-flex items-center gap-0.5 rounded-md bg-[#FFFBEB] border border-[#FCD34D] px-1.5 py-0.5 text-[11px] font-extrabold"
                  >
                    <span className="text-[#B45309] line-through">{tok.text}</span>
                    {tok.fix && (
                      <>
                        <ArrowRight className="w-2.5 h-2.5 text-[#D97706] shrink-0" />
                        <span className="text-[#059669]">{tok.fix}</span>
                      </>
                    )}
                  </span>
                );
              }
              return (
                <span key={`${tok.text}-${idx}`} className="text-[#0F172A]">
                  {tok.text}
                </span>
              );
            })}
          </div>
        )}

        {showSuggestedModel && (
          <div className="pt-1.5 border-t border-[#E2E8F0] space-y-1.5">
            <div>
              <p className="text-[9px] font-black uppercase tracking-wider text-[#0284C7]">
                {isAsker ? 'Model Question' : 'Model Answer'}
              </p>
              <p className="text-[12.5px] font-black text-[#0F172A] leading-snug">{upgradeText}</p>
            </div>

            {shadowRecovery?.enabled && (
              <div className="flex items-center justify-between gap-2 pt-0.5">
                {shadowState === 'recovered' ? (
                  <div className="w-full rounded-xl bg-[#ECFDF5] border border-[#6EE7B7] px-2.5 py-1 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[10.5px] font-black text-[#059669]">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
                      <span>Practiced +5 XP</span>
                    </span>
                    <span className="text-[10px] font-extrabold text-[#047857] num-tabular">
                      {shadowPct}% match
                    </span>
                  </div>
                ) : (
                  <>
                    <p className="text-[10px] font-bold text-[#64748B] leading-tight min-w-0">
                      {shadowMsg || 'Read the model line aloud to reinforce it.'}
                    </p>
                    <button
                      type="button"
                      disabled={shadowState === 'checking'}
                      onClick={handleToggleShadow}
                      className={`shrink-0 h-7 px-2.5 rounded-xl border text-[10px] font-black inline-flex items-center gap-1 transition-colors ${
                        shadowState === 'recording'
                          ? 'bg-[#EF4444] border-[#DC2626] text-white'
                          : 'bg-[#F0F9FF] border-[#7DD3FC] text-[#0284C7] hover:bg-[#E0F2FE]'
                      }`}
                    >
                      {shadowState === 'recording' ? (
                        <>
                          <Square className="w-2.5 h-2.5 fill-current" strokeWidth={2} />
                          <span>Done</span>
                        </>
                      ) : (
                        <>
                          <Mic className="w-3 h-3" strokeWidth={2.2} />
                          <span>{shadowState === 'checking' ? 'Checking...' : 'Practice (+5 XP)'}</span>
                        </>
                      )}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {writingNote && (
          <p className="text-[10.5px] font-bold text-[#475569] leading-snug pt-0.5">
            {writingNote}
          </p>
        )}
      </div>

      {/* CARD 3: Speaking Check (Standard English words from tr ONLY — zero typo pills) */}
      {(auditResult.transcriptUsed || speakingChecks.length > 0 || speakingNote) && (
        <div className="rounded-3xl bg-white/95 border border-slate-900/10 shadow-[0_8px_22px_rgba(15,23,42,0.05)] p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 text-[9.5px] font-black uppercase">
            <span className="text-[#64748B]">Speaking Check</span>
            <span className={heardStatus.cls}>{heardStatus.label}</span>
          </div>

          {nonSpeech ? (
            <p className="rounded-2xl bg-[#FFF1F2] border border-[#FECDD3] px-2.5 py-1.5 text-[11px] font-bold text-[#BE123C]">
              {formatNonSpeechTranscript(auditResult.transcriptUsed)}
            </p>
          ) : (
            <>
              {auditResult.transcriptUsed && (
                <p className="text-[11.5px] font-bold text-[#334155] leading-snug">
                  &ldquo;{auditResult.transcriptUsed}&rdquo;
                </p>
              )}
              {speakingChecks.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {speakingChecks.map((w, idx) => (
                    <span
                      key={`${w.text}-${w.status}-${idx}`}
                      className={`rounded-md px-1.5 py-0.5 text-[10.5px] font-extrabold border ${
                        w.status === 'clear'
                          ? 'bg-[#DCFCE7] border-[#86EFAC] text-[#166534]'
                          : w.status === 'unclear'
                          ? 'bg-[#FEF3C7] border-[#FCD34D] text-[#92400E]'
                          : w.status === 'missed'
                          ? 'bg-[#FFF1F2] border-dashed border-[#FCA5A5] text-[#B91C1C]'
                          : 'bg-[#FEE2E2] border-[#FCA5A5] text-[#991B1B] line-through'
                      }`}
                    >
                      {w.text}
                    </span>
                  ))}
                </div>
              )}
            </>
          )}

          {speakingNote && !nonSpeech && (
            <p className="text-[10.5px] font-bold text-[#B45309] leading-snug">
              {speakingNote}
            </p>
          )}
        </div>
      )}

      {/* Integrated Results CTA (mounted WITH the Results card so zero flash over Preparing Your Results) */}
      {onContinue && continueLabel && (
        <button
          type="button"
          onClick={onContinue}
          className="tactile-25d tactile-25d-interactive w-full h-12 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-sm font-black mt-0.5"
          style={{ ['--lip-color' as string]: '#0284C7' }}
        >
          {transitionCountdownSec && transitionCountdownSec > 0
            ? `${continueLabel} (${transitionCountdownSec}s)`
            : continueLabel}
        </button>
      )}
    </m.div>
  );
}
