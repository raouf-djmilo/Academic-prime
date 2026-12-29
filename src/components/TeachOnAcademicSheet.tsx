// Lazy Creator Course Proposal Form (v43.4 — Teach on Academic)
// Submits to course_submissions (status: pending) for manual ADMIN_TG_ID bot approval.
// Zero blur filters, zero neon borders, zero emojis.
import React, { useState } from 'react';
import { CheckCircle2, Send, X } from 'lucide-react';
import { haptics } from '../services/tgServerless';
import {
  submitCourseProposal,
  type CourseCategory,
  type CourseLevel,
} from '../services/coursesClient';

interface TeachOnAcademicSheetProps {
  onClose: () => void;
}

const LEVELS: CourseLevel[] = ['A2', 'B1', 'B2', 'C1'];
const CATEGORIES: { id: CourseCategory; label: string }[] = [
  { id: 'ielts', label: 'IELTS' },
  { id: 'speaking', label: 'Speaking' },
  { id: 'writing', label: 'Writing' },
  { id: 'vocab', label: 'Vocab' },
];

export function TeachOnAcademicSheet({ onClose }: TeachOnAcademicSheetProps) {
  const [title, setTitle] = useState('');
  const [level, setLevel] = useState<CourseLevel>('B2');
  const [category, setCategory] = useState<CourseCategory>('ielts');
  const [sampleLessonSummary, setSampleLessonSummary] = useState('');
  const [priceStars, setPriceStars] = useState('149');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedId, setSubmittedId] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (title.trim().length < 5) {
      setError('Please enter a course title (at least 5 characters).');
      return;
    }
    if (sampleLessonSummary.trim().length < 20) {
      setError('Please describe your sample lesson (at least 20 characters).');
      return;
    }
    haptics.tap('medium');
    setBusy(true);
    try {
      const res = await submitCourseProposal({
        title: title.trim(),
        level,
        category,
        sampleLessonSummary: sampleLessonSummary.trim(),
        proposedPriceStars: Math.max(49, Math.min(2999, Number(priceStars) || 149)),
      });
      if (res.ok) {
        haptics.success();
        setSubmittedId(res.submissionId || 'pending');
      } else {
        setError(res.error || 'Could not submit proposal.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[75] bg-slate-900/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Teach on Academic"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[90vh] bg-[#F8FAFC] rounded-t-[28px] sm:rounded-[28px] border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between">
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#0284C7]">
              Creator Program
            </p>
            <h2 className="text-[15px] font-black text-[#0F172A]">Teach on Academic</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close form"
            className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 text-slate-600 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4 pb-[calc(24px+env(safe-area-inset-bottom,0px))]">
          {submittedId ? (
            <div className="rounded-2xl bg-white border border-emerald-200 p-5 text-center space-y-2.5">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
              <h3 className="text-[15px] font-black text-[#0F172A]">Proposal Submitted</h3>
              <p className="text-[12px] font-medium text-slate-600 leading-relaxed">
                Your micro-course proposal is pending manual review. Nothing is published until approved by our editorial team.
              </p>
              <p className="text-[10.5px] font-bold text-slate-400">Ref: {submittedId}</p>
              <button
                type="button"
                onClick={onClose}
                className="w-full h-10 rounded-xl bg-[#0284C7] text-white text-[12.5px] font-black"
              >
                Done
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3">
              <p className="text-[11.5px] font-medium text-slate-500 leading-relaxed">
                Propose an original interactive micro-course. Reviewed manually before appearing in Explore (1 submission per 24h).
              </p>

              {error && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-[11.5px] font-bold text-rose-800">
                  {error}
                </div>
              )}

              <div className="space-y-1">
                <label className="text-[11px] font-extrabold text-slate-700">Course Title</label>
                <input
                  type="text"
                  maxLength={96}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. IELTS Speaking Part 3 Frameworks"
                  className="w-full h-10 px-3 rounded-xl bg-white border border-[#CBD5E1] text-[12.5px] font-bold text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[11px] font-extrabold text-slate-700">Level</label>
                  <select
                    value={level}
                    onChange={(e) => setLevel(e.target.value as CourseLevel)}
                    className="w-full h-10 px-2.5 rounded-xl bg-white border border-[#CBD5E1] text-[12.5px] font-bold text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  >
                    {LEVELS.map((lv) => (
                      <option key={lv} value={lv}>
                        {lv}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-extrabold text-slate-700">Skill</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as CourseCategory)}
                    className="w-full h-10 px-2.5 rounded-xl bg-white border border-[#CBD5E1] text-[12.5px] font-bold text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-extrabold text-slate-700">
                  Suggested Price (Stars: 49–2999)
                </label>
                <input
                  type="number"
                  min={49}
                  max={2999}
                  value={priceStars}
                  onChange={(e) => setPriceStars(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-white border border-[#CBD5E1] text-[12.5px] font-bold text-[#0F172A] num-tabular focus:outline-none focus:border-[#0284C7]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-extrabold text-slate-700">
                  Sample Lesson Outline
                </label>
                <textarea
                  rows={4}
                  maxLength={600}
                  value={sampleLessonSummary}
                  onChange={(e) => setSampleLessonSummary(e.target.value)}
                  placeholder="Outline Lesson 1 objective, key rule, example contrast, and target FSRS vocabulary..."
                  className="w-full p-3 rounded-xl bg-white border border-[#CBD5E1] text-[12px] font-semibold text-[#0F172A] focus:outline-none focus:border-[#0284C7] resize-none"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full tactile-25d tactile-25d-interactive h-11 rounded-2xl text-[13px] font-black flex items-center justify-center gap-1.5 disabled:opacity-60"
                style={{
                  background: 'linear-gradient(135deg, #0EA5E9 0%, #0284C7 100%)',
                  borderColor: '#0284C7',
                  color: '#FFFFFF',
                  ['--lip-color' as string]: '#0369A1',
                }}
              >
                <Send className="w-4 h-4" />
                <span>{busy ? 'Submitting...' : 'Submit for Review'}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
