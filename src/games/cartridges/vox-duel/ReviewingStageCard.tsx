// Calm Academic Reviewing Stage Card (VoxDuel v2.4)
// Shared by AskerStageView & AnswererStageView via EvaluationLoadingCard wrapper.
// - Single balanced centered card (no giant empty skeleton box below)
// - Calm Lucide icon (AudioLines / Mic) inside a Sky / Emerald circle with gentle opacity/scale pulse
// - Slim 3px progress bar aligned with 3 concise academic review steps
// - Upright soft-gray quote strip + gentle 3.5s delay notice
// - ZERO AI/dev terms, ZERO backdrop-blur, ZERO emojis
import React, { useEffect, useState } from 'react';
import { m, useReducedMotion } from 'framer-motion';
import { AlertTriangle, AudioLines, Check, Mic } from 'lucide-react';

export interface ReviewingStageCardProps {
  role: 'asker' | 'answerer';
  spokenText?: string;
  error?: string | null;
  errorCode?: string | null;
  onRetry?: () => void;
}

const ASKER_STEPS = [
  'Processing spoken delivery',
  'Assessing clarity & phrasing',
  'Calculating round score',
] as const;

const ANSWERER_STEPS = [
  'Processing spoken delivery',
  'Assessing relevance & depth',
  'Calculating round score',
] as const;

const STEP_PROGRESS_PCT = [34, 68, 92] as const;

export function ReviewingStageCard({
  role,
  spokenText = '',
  error = null,
  errorCode = null,
  onRetry,
}: ReviewingStageCardProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const isAsker = role === 'asker';
  const steps = isAsker ? ASKER_STEPS : ANSWERER_STEPS;
  const heading = isAsker ? 'Reviewing Your Question' : 'Reviewing Your Answer';
  const [activeStep, setActiveStep] = useState(0);
  const [takingLonger, setTakingLonger] = useState(false);

  useEffect(() => {
    if (error) return;
    setActiveStep(0);
    setTakingLonger(false);
    const t1 = window.setTimeout(() => setActiveStep(1), 650);
    const t2 = window.setTimeout(() => setActiveStep(2), 1450);
    const tSlow = window.setTimeout(() => setTakingLonger(true), 3500);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(tSlow);
    };
  }, [error, role]);

  const previewLine = spokenText.trim();
  const retryBg = isAsker ? 'bg-[#0284C7]' : 'bg-[#059669]';
  const activeDotBg = isAsker ? 'bg-[#0284C7]' : 'bg-[#059669]';
  const progressBg = isAsker ? 'bg-[#0284C7]' : 'bg-[#059669]';
  const iconWrapCls = isAsker
    ? 'bg-[#EFF6FF] border-[#DBEAFE] text-[#0284C7]'
    : 'bg-[#ECFDF5] border-[#A7F3D0] text-[#059669]';
  const stepHaloCls = isAsker ? 'bg-[#EFF6FF]' : 'bg-[#ECFDF5]';

  if (error) {
    return (
      <m.section
        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
        animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
        exit={{ opacity: 0, transition: { duration: 0.1 } }}
        className="my-auto rounded-3xl bg-white border border-[#E2E8F0] p-6 text-center space-y-3"
      >
        <div className="w-12 h-12 rounded-full bg-[#FEF2F2] border border-[#FECACA] mx-auto flex items-center justify-center">
          <AlertTriangle className="w-5 h-5 text-[#DC2626]" strokeWidth={1.85} />
        </div>
        <h3 className="text-[16.5px] font-semibold text-[#0F172A]">Review Unavailable</h3>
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
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="flex flex-col justify-center py-4"
      role="status"
      aria-live="polite"
      aria-label={heading}
    >
      <section className="rounded-3xl bg-white border border-[#E2E8F0] shadow-[0_6px_22px_rgba(15,23,42,0.04)] px-5 py-7 text-center space-y-5">
        <div
          className={`mx-auto w-[52px] h-[52px] rounded-full border flex items-center justify-center ${iconWrapCls} ${
            prefersReducedMotion ? '' : 'eval-spark-breathe'
          }`}
        >
          {isAsker ? (
            <AudioLines className="w-6 h-6" strokeWidth={1.9} />
          ) : (
            <Mic className="w-6 h-6" strokeWidth={1.9} />
          )}
        </div>

        <div className="space-y-3">
          <h3 className="text-[19px] font-semibold text-[#0F172A] tracking-[-0.015em] leading-tight">
            {heading}
          </h3>

          {previewLine && (
            <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-3.5 py-2.5 text-left">
              <p className="text-[13px] font-normal text-[#334155] leading-snug line-clamp-2">
                &ldquo;{previewLine}&rdquo;
              </p>
            </div>
          )}
        </div>

        {/* Slim 3px progress bar aligned with active review step */}
        <div className="h-[3px] rounded-full bg-[#E2E8F0] overflow-hidden max-w-[260px] mx-auto">
          <div
            className={`h-full rounded-full transition-[width] duration-500 ease-out ${progressBg}`}
            style={{ width: `${STEP_PROGRESS_PCT[activeStep]}%` }}
          />
        </div>

        <ul className="space-y-2.5 text-left max-w-[260px] mx-auto">
          {steps.map((label, idx) => {
            const isDone = idx < activeStep;
            const isCurrent = idx === activeStep;
            return (
              <li
                key={label}
                className="flex items-center gap-2.5 text-[12.5px] transition-opacity duration-200"
                style={{ opacity: isDone || isCurrent ? 1 : 0.45 }}
              >
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors duration-200 ${
                    isDone
                      ? 'bg-[#ECFDF5] text-[#059669]'
                      : isCurrent
                      ? stepHaloCls
                      : 'bg-[#F1F5F9]'
                  }`}
                >
                  {isDone ? (
                    <Check className="w-3 h-3" strokeWidth={2.5} />
                  ) : isCurrent ? (
                    <span
                      className={`w-2 h-2 rounded-full ${
                        prefersReducedMotion ? '' : 'eval-dot-pulse'
                      } ${activeDotBg}`}
                    />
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
                  {label}
                </span>
              </li>
            );
          })}
        </ul>

        {takingLonger && (
          <p className="text-[11.5px] font-medium text-[#64748B] pt-1">
            Taking a moment longer — almost ready
          </p>
        )}
      </section>
    </m.div>
  );
}
