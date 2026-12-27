// Apple × Gemini GPU-Only Evaluation Loading Card (Revision 34.1)
// Shared by AskerStageView & AnswererStageView (Ghost Duel + 1v1).
// - 100% CSS transform + opacity keyframes (ZERO requestAnimationFrame, ZERO backdrop-blur, ZERO emojis)
// - Adapts role palette & title: Asker (#0EA5E9 -> #6366F1) / Answerer (#10B981 -> #0EA5E9)
// - Shows locked sentence preview + 3-step live progress + shimmer skeleton matching 3 Results
import React, { useEffect, useState } from 'react';
import { m, useReducedMotion } from 'framer-motion';
import { AlertTriangle, Check, Sparkles } from 'lucide-react';

interface EvaluationLoadingCardProps {
  role: 'asker' | 'answerer';
  spokenText?: string;
  error?: string | null;
  errorCode?: string | null;
  onRetry?: () => void;
}

const EVAL_STEPS = [
  { label: 'Listening to your voice', atMs: 0 },
  { label: 'Checking grammar & challenge', atMs: 700 },
  { label: 'Preparing your scorecard', atMs: 1500 },
] as const;

export function EvaluationLoadingCard({
  role,
  spokenText = '',
  error = null,
  errorCode = null,
  onRetry,
}: EvaluationLoadingCardProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const isAsker = role === 'asker';
  const [activeStep, setActiveStep] = useState(0);

  useEffect(() => {
    if (error) return;
    setActiveStep(0);
    const t1 = window.setTimeout(() => setActiveStep(1), 700);
    const t2 = window.setTimeout(() => setActiveStep(2), 1500);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [error, role]);

  const previewLine = spokenText.trim();
  const accentGrad = isAsker
    ? 'linear-gradient(135deg, #0EA5E9 0%, #6366F1 100%)'
    : 'linear-gradient(135deg, #10B981 0%, #0EA5E9 100%)';
  const ringBorder = isAsker ? 'rgba(14, 165, 233, 0.34)' : 'rgba(16, 185, 129, 0.36)';
  const ringOuterBorder = isAsker ? 'rgba(99, 102, 241, 0.22)' : 'rgba(14, 165, 233, 0.24)';
  const retryBg = isAsker ? 'bg-[#0284C7]' : 'bg-[#059669]';
  const activeDotBg = isAsker ? 'bg-[#0284C7]' : 'bg-[#059669]';

  if (error) {
    return (
      <m.section
        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
        animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
        exit={{ opacity: 0, transition: { duration: 0.1 } }}
        className="rounded-3xl bg-white border border-[#E2E8F0] p-6 text-center space-y-3"
      >
        <div className="w-12 h-12 rounded-2xl bg-[#FEF2F2] mx-auto flex items-center justify-center">
          <AlertTriangle className="w-5 h-5 text-[#DC2626]" strokeWidth={1.8} />
        </div>
        <h3 className="text-[16.5px] font-semibold text-[#0F172A]">Evaluation Unavailable</h3>
        <p className="text-[13px] font-normal text-[#64748B] leading-snug">{error}</p>
        {errorCode && (
          <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#FEF2F2] text-[10.5px] font-semibold text-[#B91C1C]">
            {errorCode}
          </span>
        )}
        {onRetry && (
          <div>
            <button
              type="button"
              onClick={onRetry}
              className={`mt-1 h-10 px-6 rounded-full ${retryBg} text-white text-[13px] font-semibold active:scale-95 transition-transform`}
            >
              Try Again
            </button>
          </div>
        )}
      </m.section>
    );
  }

  return (
    <m.div
      initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
      animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
      exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4, transition: { duration: 0.12 } }}
      transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
      className="flex flex-col gap-3"
      role="status"
      aria-live="polite"
      aria-label={isAsker ? 'Evaluating Your Question' : 'Evaluating Your Answer'}
    >
      {/* Hero Luminous Pulse Card */}
      <section className="rounded-3xl bg-white border border-[#E2E8F0] px-5 pt-6 pb-5 text-center space-y-4">
        <div className="relative w-16 h-16 mx-auto flex items-center justify-center">
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full eval-ring-outer pointer-events-none"
            style={{ border: `1.5px solid ${ringOuterBorder}` }}
          />
          <span
            aria-hidden="true"
            className="absolute inset-1 rounded-full eval-ring-inner pointer-events-none"
            style={{ border: `1.5px solid ${ringBorder}` }}
          />
          <div
            className="relative z-10 w-12 h-12 rounded-2xl flex items-center justify-center text-white eval-spark-breathe"
            style={{ background: accentGrad }}
          >
            <Sparkles className="w-5 h-5" strokeWidth={1.85} />
          </div>
        </div>

        <div className="space-y-1.5">
          <h3 className="text-[18px] font-semibold text-[#0F172A] tracking-[-0.015em] leading-tight">
            {isAsker ? 'Evaluating Your Question' : 'Evaluating Your Answer'}
          </h3>
          {previewLine && (
            <p className="text-[13px] font-normal text-[#64748B] italic leading-snug line-clamp-2 px-2">
              &ldquo;{previewLine}&rdquo;
            </p>
          )}
        </div>

        {/* 3-Step Live Progress List (transform + opacity transitions only) */}
        <ul className="space-y-2 text-left pt-1 max-w-[260px] mx-auto">
          {EVAL_STEPS.map((step, idx) => {
            const isDone = idx < activeStep;
            const isCurrent = idx === activeStep;
            return (
              <li
                key={step.label}
                className="flex items-center gap-2.5 text-[12.5px] transition-opacity duration-200"
                style={{ opacity: isDone || isCurrent ? 1 : 0.45 }}
              >
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors duration-200 ${
                    isDone
                      ? 'bg-[#ECFDF5] text-[#059669]'
                      : isCurrent
                      ? 'bg-[#EFF6FF]'
                      : 'bg-[#F1F5F9]'
                  }`}
                >
                  {isDone ? (
                    <Check className="w-3 h-3" strokeWidth={2.5} />
                  ) : isCurrent ? (
                    <span className={`w-2 h-2 rounded-full eval-dot-pulse ${activeDotBg}`} />
                  ) : (
                    <span className="w-1.5 h-1.5 rounded-full bg-[#CBD5E1]" />
                  )}
                </span>
                <span
                  className={
                    isDone
                      ? 'font-medium text-[#475569]'
                      : isCurrent
                      ? 'font-semibold text-[#0F172A]'
                      : 'font-normal text-[#64748B]'
                  }
                >
                  {step.label}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Soft Skeleton Preview matching 3 Results layout (zero jump on arrival) */}
      <section
        aria-hidden="true"
        className="rounded-3xl bg-white border border-[#E2E8F0] overflow-hidden"
      >
        <div className="px-5 py-4 flex items-center justify-between gap-3">
          <div className="space-y-2 flex-1">
            <div className="h-2.5 w-24 rounded-full bg-[#F1F5F9] overflow-hidden relative">
              <span className="eval-shimmer-bar" />
            </div>
            <div className="h-5 w-32 rounded-full bg-[#F1F5F9] overflow-hidden relative">
              <span className="eval-shimmer-bar" />
            </div>
          </div>
          <div className="w-12 h-12 rounded-full bg-[#F1F5F9] overflow-hidden relative shrink-0">
            <span className="eval-shimmer-bar" />
          </div>
        </div>
        <div className="border-t border-[#E2E8F0] grid grid-cols-4 divide-x divide-[#E2E8F0]">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="py-3 px-2 flex flex-col items-center gap-1.5">
              <div className="h-2 w-10 rounded-full bg-[#F1F5F9] overflow-hidden relative">
                <span className="eval-shimmer-bar" />
              </div>
              <div className="h-3.5 w-8 rounded-full bg-[#F1F5F9] overflow-hidden relative">
                <span className="eval-shimmer-bar" />
              </div>
            </div>
          ))}
        </div>
      </section>
    </m.div>
  );
}
