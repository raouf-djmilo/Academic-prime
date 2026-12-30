// Apple Calm + Google Gemini Academic 3-Section Round Results View (Revision 34)
// - Section 1: Hero summary (score ring, L1-L4 badge, unclipped challenge strip) + flat hairline 4-col stat strip (zero 4 boxes!)
// - Section 2: Writing Review (Inline LCS Diff incl. +you +were additions!) + challenge-compliant Model + Practice (+5 XP)
// - Section 3: Speaking Check (standard English words vs modelText -> ZERO red +you/+were, ZERO spelling typo pronunciation advice!)
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { m, useReducedMotion } from 'framer-motion';
import { ArrowRight, ArrowUpRight, CheckCircle2, Eye, Info, Lock, Mic, Square } from 'lucide-react';
import { SpoilerDotVeil } from './SpoilerDotVeil';
import { buildVerdictCriteriaChips, formatCappedReasonLabel } from './roundInsights';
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
import type { LadderMode } from './challengeMatrix';
import type { AnswerAuditResult, AskerAuditResult } from './types';

interface RoundVerdictViewProps {
  role: 'asker' | 'answerer';
  auditResult: AskerAuditResult | AnswerAuditResult;
  writtenText?: string;
  questionContext?: string;
  ladderMode?: LadderMode;
  privacyMode?: 'owner' | 'opponent';
  shareBreakdown?: boolean;
  sharedByOwner?: boolean;
  privacyBusy?: boolean;
  ownerDisplayName?: string;
  onToggleSharePrivacy?: (nextShared: boolean) => void;
  onContinue?: () => void;
  continueLabel?: string;
  transitionCountdownSec?: number | null;
  readyCount?: number;
  iAmReady?: boolean;
  waitingPartnerName?: string | null;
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
}

const RING_SIZE = 60;
const RING_RADIUS = 25;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function normalizeForCompare(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

function getAcademicTier(score: number): {
  label: string;
  stroke: string;
} {
  if (score >= 90) return { label: 'Exemplary', stroke: '#10B981' };
  if (score >= 75) return { label: 'Proficient', stroke: '#0284C7' };
  if (score >= 55) return { label: 'Developing', stroke: '#D97706' };
  return { label: 'Needs Practice', stroke: '#E11D48' };
}

function getQualityBadgeMeta(
  role: 'asker' | 'answerer',
  level: 1 | 2 | 3 | 4 | undefined
): { label: string; cls: string } {
  const ql = level || 2;
  if (role === 'asker') {
    if (ql === 1) return { label: 'L1 Broken', cls: 'bg-[#FFF1F2] text-[#BE123C]' };
    if (ql === 2) return { label: 'L2 Basic Closed', cls: 'bg-[#FFFBEB] text-[#B45309]' };
    if (ql === 3) return { label: 'L3 Clear Open', cls: 'bg-[#EFF6FF] text-[#0369A1]' };
    return { label: 'L4 Academic', cls: 'bg-[#ECFDF5] text-[#047857]' };
  }
  if (ql === 1) return { label: 'L1 Incomplete', cls: 'bg-[#FFF1F2] text-[#BE123C]' };
  if (ql === 2) return { label: 'L2 Simple', cls: 'bg-[#FFFBEB] text-[#B45309]' };
  if (ql === 3) return { label: 'L3 Clear Direct', cls: 'bg-[#EFF6FF] text-[#0369A1]' };
  return { label: 'L4 Developed', cls: 'bg-[#ECFDF5] text-[#047857]' };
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
  questionContext = '',
  ladderMode,
  privacyMode = 'owner',
  shareBreakdown = false,
  sharedByOwner = false,
  privacyBusy = false,
  ownerDisplayName,
  onToggleSharePrivacy,
  onContinue,
  continueLabel,
  transitionCountdownSec = null,
  readyCount = 0,
  iAmReady = false,
  waitingPartnerName = null,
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
  const shadowDidSuspendRef = useRef(false);

  useEffect(() => {
    return () => {
      if (shadowTimerRef.current !== null) window.clearTimeout(shadowTimerRef.current);
      shadowCapRef.current?.cancel();
      shadowCapRef.current = null;
      if (shadowDidSuspendRef.current && shadowRecovery?.releaseMic) {
        shadowDidSuspendRef.current = false;
        shadowRecovery.releaseMic().catch(() => {});
      }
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
    const duration = 500;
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

  const isEmptyTurn = Boolean(
    auditResult.cappedReason === 'empty_turn' ||
      auditResult.timedOut ||
      (targetScore === 0 && !writtenText.trim() && !auditResult.transcriptUsed)
  );
  const tier = isEmptyTurn
    ? { label: 'No Response', stroke: '#94A3B8' }
    : getAcademicTier(targetScore);
  const qualityBadge = isEmptyTurn
    ? {
        label: isAsker ? 'No Question' : 'No Answer',
        cls: 'bg-[#F1F5F9] text-[#475569]',
      }
    : getQualityBadgeMeta(role, auditResult.qualityLevel);
  const isOpponentLocked = privacyMode === 'opponent' && !sharedByOwner;
  const canRevealDetails = privacyMode === 'owner' || sharedByOwner;
  const isOwnerUnsafe = Boolean(privacyMode === 'owner' && auditResult.unsafe);
  const cappedReasonText = canRevealDetails
    ? formatCappedReasonLabel(auditResult.cappedReason, ladderMode)
    : null;
  const criteriaChips = useMemo(
    () => (canRevealDetails ? buildVerdictCriteriaChips(role, auditResult) : []),
    [canRevealDetails, role, auditResult]
  );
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

  const wrongFxSet = useMemo(() => {
    const s = new Set<string>();
    for (const p of fixPairs) {
      for (const tok of tokenizeWords(p.wrong)) s.add(tok);
    }
    return s;
  }, [fixPairs]);

  const upgradeText = auditResult.writing.suggestedUpgrade?.trim() || '';
  const showSuggestedModel = Boolean(
    upgradeText &&
      (!isCleanPass || auditResult.challengeOutcome?.cleared === false || isIncompleteAnswer) &&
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

  const pronunciationWords = useMemo(() => {
    const modelSet = new Set(upgradeText ? tokenizeWords(upgradeText) : []);
    return (auditResult.pronunciationWords || [])
      .map((w) => w.toLowerCase().trim())
      .filter((w) => w.length >= 2 && !wrongFxSet.has(w) && (modelSet.size === 0 || modelSet.has(w)));
  }, [auditResult.pronunciationWords, wrongFxSet, upgradeText]);

  // Also hide generic "no English" / gibberish strings cleanly from speaking pills
  const nonSpeech = Boolean(
    auditResult.transcriptUsed && isNonSpeechTranscript(auditResult.transcriptUsed)
  );
  const speakingChecks = useMemo(
    () =>
      buildSpeakingWordChecks(
        auditResult.transcriptUsed,
        writtenText,
        fixPairs,
        pronunciationWords,
        upgradeText || null
      ),
    [auditResult.transcriptUsed, writtenText, fixPairs, pronunciationWords, upgradeText]
  );

  const heardStatus = nonSpeech
    ? { label: 'No Speech', cls: 'text-[#BE123C]' }
    : speakingScore >= 75
    ? { label: 'Clear', cls: 'text-[#059669]' }
    : speakingScore >= 45
    ? { label: 'Needs Clarity', cls: 'text-[#B45309]' }
    : { label: 'Mismatch', cls: 'text-[#BE123C]' };

  // Split coaching notes strictly: writing/grammar/task -> Card 2; genuine acoustic ONLY -> Card 3
  const { writingNote, speakingNote } = useMemo(() => {
    const items = auditResult.feedbackItems || [];
    let wNote: string | null = null;
    let sNote: string | null = null;
    for (const item of items) {
      if (item.kind === 'pronunciation') {
        const lowerDetail = item.detail.toLowerCase();
        const referencesTypo = Array.from(wrongFxSet).some(
          (w) => w.length >= 3 && lowerDetail.includes(w)
        );
        if (!/spelling/i.test(item.detail) && !referencesTypo && (pronunciationWords.length > 0 || nonSpeech)) {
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
  }, [auditResult.feedbackItems, pronunciationWords, nonSpeech, wrongFxSet]);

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
        setShadowMsg(`Matched ${shadowCheck.match}% — say the suggested line clearly.`);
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
        setShadowMsg(res.xpAwarded > 0 ? `+${res.xpAwarded} SP` : 'Already practiced');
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
      if (shadowDidSuspendRef.current && shadowRecovery?.releaseMic) {
        shadowDidSuspendRef.current = false;
        await shadowRecovery.releaseMic().catch(() => {});
      }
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
    shadowDidSuspendRef.current = false;
    onShadowActiveChange?.(true);
    try {
      const preCloned = shadowRecovery.cloneLocalMicTrack?.() ?? null;
      if (preCloned) preCloned.enabled = true;
      const canUseClone = Boolean(preCloned && preCloned.readyState === 'live' && !preCloned.muted);
      let ctrl: VoiceCaptureController;
      try {
        ctrl = await startVoxVoiceCapture({
          maxDurationSec: 4,
          preClonedTrack: canUseClone ? preCloned : null,
          preferFreshMic: !canUseClone,
          enablePcmFallback: true,
          cloneLocalMicTrack: () => null,
          onTick: () => {},
        });
      } catch (firstErr) {
        if (!shadowRecovery.prepareMic) throw firstErr;
        shadowDidSuspendRef.current = true;
        await shadowRecovery.prepareMic().catch(() => {});
        ctrl = await startVoxVoiceCapture({
          maxDurationSec: 4,
          preClonedTrack: null,
          preferFreshMic: true,
          enablePcmFallback: true,
          cloneLocalMicTrack: () => null,
          onTick: () => {},
        });
      }
      shadowCapRef.current = ctrl;
      shadowTimerRef.current = window.setTimeout(() => {
        stopAndCheckShadow();
      }, 3400);
    } catch {
      if (shadowDidSuspendRef.current && shadowRecovery.releaseMic) {
        shadowDidSuspendRef.current = false;
        await shadowRecovery.releaseMic().catch(() => {});
      }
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
      className="flex flex-col gap-3"
    >
      {/* SECTION 1: Hero Academic Summary Sheet + Flat Hairline 4-Column Stat Strip */}
      <section className="rounded-3xl bg-white border border-[#E2E8F0] overflow-hidden">
        <div className="px-5 pt-4.5 pb-4 space-y-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1.5">
              <p
                className={`text-[10.5px] font-semibold uppercase tracking-[0.04em] leading-none ${
                  isAsker ? 'text-[#0284C7]' : 'text-[#059669]'
                }`}
              >
                {isAsker ? 'Question Results' : 'Answer Results'}
              </p>
              <h3 className="text-[24px] font-semibold text-[#0F172A] tracking-[-0.02em] leading-none">
                {tier.label}
              </h3>
              <div className="pt-0.5 flex items-center gap-1.5 flex-wrap">
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold leading-none ${qualityBadge.cls}`}
                >
                  {qualityBadge.label}
                </span>
                {ladderMode && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[10.5px] font-medium text-[#475569] leading-none">
                    {ladderMode === 'pro' ? 'Pro' : ladderMode === 'relaxed' ? 'Relaxed' : 'Standard'}
                  </span>
                )}
              </div>
            </div>

            <div
              className="relative flex items-center justify-center shrink-0"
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
                  stroke="#EFF4FF"
                  strokeWidth={3.5}
                />
                <m.circle
                  cx={RING_SIZE / 2}
                  cy={RING_SIZE / 2}
                  r={RING_RADIUS}
                  fill="none"
                  stroke={tier.stroke}
                  strokeWidth={3.5}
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
              <span className="relative z-10 text-[19px] font-semibold text-[#0F172A] num-tabular leading-none">
                {displayScore}
              </span>
            </div>
          </div>

          {/* Explicit Cap Reason Banner (owner only — explains why score hit a hard ceiling) */}
          {cappedReasonText && (
            <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2 flex items-center gap-2 text-[11px] font-medium text-[#475569] leading-snug">
              <Info className="w-3.5 h-3.5 text-[#0284C7] shrink-0" strokeWidth={2} />
              <span>{cappedReasonText}</span>
            </div>
          )}
          {privacyMode === 'owner' && isAsker && (auditResult as AskerAuditResult).questionReplaced && (
            <p className="text-[11px] font-medium text-[#64748B] px-1">
              Round continued with a topic question.
            </p>
          )}
          {privacyMode === 'owner' && onToggleSharePrivacy && !isOwnerUnsafe && (
            <div className="flex items-center justify-between gap-2.5 pt-0.5 border-t border-[#F1F5F9]">
              <p className="text-[11px] font-medium text-[#64748B] leading-snug min-w-0">
                {shareBreakdown ? 'Visible to opponent' : 'Hidden from opponent'}
              </p>
              <button
                type="button"
                disabled={privacyBusy}
                onClick={() => onToggleSharePrivacy(!shareBreakdown)}
                aria-pressed={shareBreakdown}
                data-testid="turn-privacy-toggle"
                className={`shrink-0 h-7 px-2.5 rounded-full border text-[10.5px] font-semibold inline-flex items-center gap-1 transition-colors active:scale-95 disabled:opacity-60 ${
                  shareBreakdown
                    ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
                    : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#475569]'
                }`}
              >
                {shareBreakdown ? (
                  <>
                    <Eye className="w-3 h-3" strokeWidth={2} />
                    <span>Shared</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-3 h-3" strokeWidth={2} />
                    <span>Private</span>
                  </>
                )}
              </button>
            </div>
          )}
          {privacyMode === 'opponent' && sharedByOwner && (
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] px-2.5 py-1 text-[10.5px] font-semibold text-[#047857]">
              <Eye className="w-3 h-3" strokeWidth={2} />
              <span>Shared by {ownerDisplayName || 'opponent'}</span>
            </div>
          )}

          {/* Server-Grounded 3-Criterion Diagnostic Strip (owner only, zero invented guesses) */}
          {criteriaChips.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              {criteriaChips.map((chip) => (
                <span
                  key={chip.label}
                  className={`rounded-full px-2.5 py-1 text-[10.5px] font-semibold leading-none border inline-flex items-center gap-1 ${
                    chip.tone === 'good'
                      ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
                      : chip.tone === 'warn'
                      ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                      : 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C]'
                  }`}
                >
                  <span className="opacity-75 font-medium">{chip.label}:</span>
                  <span>{chip.value}</span>
                </span>
              ))}
            </div>
          )}

          {/* Unclipped Challenge Banner inside Section 1 (hidden on empty/no-response turns) */}
          {auditResult.challengeOutcome && !isEmptyTurn && (
            <div
              className={`rounded-2xl px-3.5 py-2 flex items-start justify-between gap-3 text-[11.5px] leading-snug ${
                auditResult.challengeOutcome.cleared
                  ? 'bg-[#ECFDF5] text-[#047857]'
                  : 'bg-[#FFFBEB] text-[#92400E]'
              }`}
            >
              <span className="font-semibold shrink-0">
                Tier {auditResult.challengeOutcome.tier} · {auditResult.challengeOutcome.title}
              </span>
              <span className="font-medium text-right num-tabular whitespace-normal break-words">
                {auditResult.challengeOutcome.cleared
                  ? auditResult.challengeOutcome.coinMultiplier > 1
                    ? `Cleared (+${auditResult.challengeOutcome.bonusPts} · x${auditResult.challengeOutcome.coinMultiplier.toFixed(2)} Coins)`
                    : `Cleared (+${auditResult.challengeOutcome.bonusPts} · Standard)`
                  : `Missed${auditResult.challengeOutcome.note ? ` — ${auditResult.challengeOutcome.note}` : ''}`}
              </span>
            </div>
          )}
        </div>

        {/* Flat Hairline 4-Column Stat Strip (ZERO 4 bordered mini-boxes!) */}
        <div className="border-t border-[#E2E8F0] grid grid-cols-4 divide-x divide-[#E2E8F0] text-center num-tabular">
          <div className="py-3 px-1.5 flex flex-col items-center justify-center gap-0.5">
            <p className="text-[10px] font-medium uppercase tracking-[0.02em] text-[#64748B]">
              {primaryMetric.label}
            </p>
            <p className={`text-[14px] font-semibold leading-tight ${primaryMetric.color}`}>
              {primaryMetric.value}
            </p>
          </div>
          <div className="py-3 px-1.5 flex flex-col items-center justify-center gap-0.5">
            <p className="text-[10px] font-medium uppercase tracking-[0.02em] text-[#64748B]">
              Writing
            </p>
            <p className={`text-[14px] font-semibold leading-tight ${metricColor(auditResult.writing.score)}`}>
              {auditResult.writing.score}%
            </p>
          </div>
          <div className="py-3 px-1.5 flex flex-col items-center justify-center gap-0.5">
            <p className="text-[10px] font-medium uppercase tracking-[0.02em] text-[#64748B]">
              Speaking
            </p>
            <p className={`text-[14px] font-semibold leading-tight ${metricColor(speakingScore)}`}>
              {speakingScore}%
            </p>
          </div>
          <div className="py-3 px-1.5 flex flex-col items-center justify-center gap-0.5">
            <p className="text-[10px] font-medium uppercase tracking-[0.02em] text-[#64748B]">
              Fluency
            </p>
            <p className="text-[13px] font-semibold text-[#0F172A] leading-tight">
              {auditResult.acoustic.wpm > 0 ? `${auditResult.acoustic.wpm}` : '--'}
              {auditResult.acoustic.wpm > 0 && (
                <span className="text-[8.5px] font-medium text-[#64748B] ml-0.5">WPM</span>
              )}
            </p>
            <p
              className={`text-[9px] truncate max-w-full leading-none ${
                (auditResult.acoustic.longPauseCount ?? 0) >= 2
                  ? 'font-semibold text-[#B45309]'
                  : 'font-normal text-[#64748B]'
              }`}
            >
              {auditResult.acoustic.wpm > 0
                ? (auditResult.acoustic.longPauseCount ?? 0) >= 2
                  ? `${auditResult.acoustic.longPauseCount} pauses`
                  : displayPaceLabel
                : 'No Speech'}
            </p>
          </div>
        </div>
      </section>

      {/* SECTION 2 & 3: Owner (or explicitly shared by owner) sees details; Opponent sees server-redacted SpoilerDotVeil */}
      {isOpponentLocked ? (
        <SpoilerDotVeil
          accent={isAsker ? 'sky' : 'emerald'}
          label="Private feedback · Hidden by opponent"
          heightClass="min-h-[168px]"
        />
      ) : isEmptyTurn ? (
        <section className="rounded-3xl bg-white border border-[#E2E8F0] px-5 py-6 text-center space-y-1">
          <p className="text-[14px] font-semibold text-[#334155]">
            {isAsker ? 'No question submitted.' : 'No answer submitted.'}
          </p>
          <p className="text-[12px] font-normal text-[#64748B]">
            Write and speak next turn to earn points.
          </p>
        </section>
      ) : (
        <>
          {/* SECTION 2: Writing Review (Inline LCS Diff with +add pills!) */}
          <section className="rounded-3xl bg-white border border-[#E2E8F0] p-5 space-y-3.5">
            {!isAsker && questionContext && (
              <div className="rounded-2xl bg-[#F0FDF4] border border-[#DCFCE7] px-3.5 py-2.5 space-y-0.5">
                <p className="text-[9.5px] font-bold uppercase tracking-[0.05em] text-[#047857]">
                  Question Asked
                </p>
                <p className="text-[12.5px] font-medium text-[#0F172A] leading-snug">
                  &ldquo;{questionContext}&rdquo;
                </p>
              </div>
            )}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                Writing Review
              </p>
              {failedSkills.length > 0 ? (
                <div className="flex items-center gap-1.5 flex-wrap justify-end">
                  {failedSkills.slice(0, 2).map((skill) => (
                    <span
                      key={skill}
                      className="rounded-full bg-[#FFFBEB] px-2.5 py-0.5 text-[10.5px] font-medium text-[#92400E] leading-none"
                    >
                      {formatSkillLabel(skill)}
                    </span>
                  ))}
                </div>
              ) : !hasDiffEdits ? (
                <span className="text-[10.5px] font-semibold uppercase text-[#059669]">Clean</span>
              ) : null}
            </div>

            {inlineDiffTokens.length > 0 && (
              <div className="rounded-2xl bg-[#F8FAFC] px-3.5 py-3 flex flex-wrap items-center gap-x-1.5 gap-y-2 text-[14px] font-medium leading-relaxed">
                {inlineDiffTokens.map((tok, idx) => {
                  if (tok.kind === 'remove') {
                    return (
                      <span
                        key={`${tok.text}-rem-${idx}`}
                        className="inline-flex items-center gap-0.5 rounded-full bg-[#FEE2E2] px-2 py-0.5 text-[12.5px] font-medium text-[#B91C1C]"
                        title="Remove extra word"
                      >
                        <span className="line-through">{tok.text}</span>
                        <span className="text-[10.5px] opacity-80">×</span>
                      </span>
                    );
                  }
                  if (tok.kind === 'add') {
                    return (
                      <span
                        key={`${tok.text}-add-${idx}`}
                        className="inline-flex items-center rounded-full bg-[#DCFCE7] px-2 py-0.5 text-[12.5px] font-semibold text-[#047857]"
                        title="Add missing word"
                      >
                        +{tok.text}
                      </span>
                    );
                  }
                  if (tok.kind === 'spelling' || tok.kind === 'replace') {
                    return (
                      <span
                        key={`${tok.text}-fix-${idx}`}
                        className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[12.5px] font-medium"
                      >
                        <span className="text-[#92400E] line-through">{tok.text}</span>
                        {tok.fix && (
                          <>
                            <ArrowRight className="w-3 h-3 text-[#B45309] shrink-0" strokeWidth={2} />
                            <span className="text-[#047857] font-semibold">{tok.fix}</span>
                          </>
                        )}
                      </span>
                    );
                  }
                  return (
                    <span key={`${tok.text}-ok-${idx}`} className="text-[#0F172A]">
                      {tok.text}
                    </span>
                  );
                })}
              </div>
            )}

            {showSuggestedModel && (
              <div className="pt-3 border-t border-[#E2E8F0] space-y-2.5">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#0284C7]">
                    <ArrowUpRight className="w-3.5 h-3.5 text-[#0284C7]" strokeWidth={2.2} />
                    <span>{isAsker ? 'Suggested Question' : 'Suggested Answer'}</span>
                  </div>
                  <p className="text-[15px] font-semibold text-[#0F172A] leading-snug">
                    {upgradeText}
                  </p>
                </div>

                {privacyMode === 'owner' && shadowRecovery?.enabled && (
                  <div className="flex items-center justify-between gap-2.5 pt-0.5">
                    {shadowState === 'recovered' ? (
                      <div className="w-full rounded-full bg-[#ECFDF5] px-3.5 py-1.5 flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#059669]">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                          <span>Practiced +5 SP</span>
                        </span>
                        <span className="text-[11px] font-medium text-[#047857] num-tabular">
                          {shadowPct}% match
                        </span>
                      </div>
                    ) : (
                      <>
                        <p className="text-[11.5px] font-normal text-[#64748B] leading-snug min-w-0">
                          {shadowMsg || 'Say aloud to practice'}
                        </p>
                        <button
                          type="button"
                          disabled={shadowState === 'checking'}
                          onClick={handleToggleShadow}
                          className={`shrink-0 h-8 px-3.5 rounded-full text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors active:scale-95 ${
                            shadowState === 'recording'
                              ? 'bg-[#DC2626] text-white'
                              : 'bg-[#EFF6FF] text-[#0284C7] hover:bg-[#DBEAFE]'
                          }`}
                        >
                          {shadowState === 'recording' ? (
                            <>
                              <Square className="w-3 h-3 fill-current" strokeWidth={1.8} />
                              <span>Done</span>
                            </>
                          ) : (
                            <>
                              <Mic className="w-3.5 h-3.5" strokeWidth={1.9} />
                              <span>{shadowState === 'checking' ? 'Checking...' : 'Practice (+5 SP)'}</span>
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
              <p className="text-[12px] font-normal text-[#475569] leading-snug">
                {writingNote}
              </p>
            )}
          </section>

          {/* SECTION 3: Speaking Check Sheet */}
          <section className="rounded-3xl bg-white border border-[#E2E8F0] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2 text-[10.5px] font-semibold uppercase tracking-[0.04em]">
              <span className="text-[#64748B]">Speaking Check</span>
              <span className={heardStatus.cls}>
                {!auditResult.transcriptUsed && speakingScore === 0 ? 'No Speech' : heardStatus.label}
              </span>
            </div>

            {!auditResult.transcriptUsed && speakingScore === 0 ? (
              <p className="rounded-2xl bg-[#F8FAFC] px-3.5 py-2.5 text-[12.5px] font-medium text-[#64748B]">
                No recording.
              </p>
            ) : nonSpeech ? (
              <p className="rounded-2xl bg-[#FFF1F2] px-3 py-2 text-[12.5px] font-medium text-[#BE123C]">
                {formatNonSpeechTranscript(auditResult.transcriptUsed)}
              </p>
            ) : (
              <>
                {auditResult.transcriptUsed && (
                  <p className="text-[13.5px] font-normal text-[#334155] leading-snug">
                    &ldquo;{auditResult.transcriptUsed}&rdquo;
                  </p>
                )}
                {speakingChecks.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {speakingChecks.map((w, idx) => (
                      <span
                        key={`${w.text}-${w.status}-${idx}`}
                        className={`rounded-full px-2.5 py-1 text-[12px] font-medium ${
                          w.status === 'clear'
                            ? 'bg-[#ECFDF5] text-[#047857]'
                            : w.status === 'unclear'
                            ? 'bg-[#FEF3C7] text-[#92400E]'
                            : w.status === 'missed'
                            ? 'bg-[#FFF1F2] border border-dashed border-[#FCA5A5] text-[#B91C1C]'
                            : 'bg-[#FEE2E2] text-[#991B1B] line-through'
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
              <p className="text-[12px] font-medium text-[#B45309] leading-snug">
                {speakingNote}
              </p>
            )}
          </section>
        </>
      )}

      {/* Full-Width Tactile 2.5D Lip CTA with Mutual Ready (1/2 -> 2/2) + tabular-nums countdown */}
      {onContinue && continueLabel && (
        <button
          type="button"
          disabled={iAmReady}
          onClick={onContinue}
          className={`tactile-25d tactile-25d-interactive w-full h-[50px] rounded-2xl text-white text-[14px] font-black tracking-wide mt-0.5 num-tabular disabled:opacity-80 ${
            iAmReady
              ? 'bg-[#64748B] border-[#475569]'
              : isAsker
              ? 'bg-[#0EA5E9] border-[#0284C7] uppercase'
              : 'bg-[#22C55E] border-[#16A34A] uppercase'
          }`}
          style={{ ['--lip-color' as string]: iAmReady ? '#475569' : isAsker ? '#0284C7' : '#16A34A' }}
        >
          {iAmReady
            ? `Waiting for ${waitingPartnerName || 'opponent'}... (${Math.max(1, readyCount)}/2)${
                transitionCountdownSec && transitionCountdownSec > 0 ? ` · ${transitionCountdownSec}s` : ''
              }`
            : transitionCountdownSec && transitionCountdownSec > 0
            ? `${continueLabel} (${transitionCountdownSec}s)`
            : continueLabel}
        </button>
      )}
    </m.div>
  );
}
