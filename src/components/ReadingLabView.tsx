import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minus, Plus, X } from 'lucide-react';
import { ReadingLesson, ReadingQuestion, ReadingVocabSpot, SrsCard, UnitModule } from '../types/ielts';
import { haptics } from '../services/tgServerless';
import { useTelegramBackButton } from '../lib/telegramNative';

interface ReadingLabViewProps {
  unit: UnitModule;
  reading: ReadingLesson;
  question: ReadingQuestion;
  stepIdx: number;
  totalSteps: number;
  selectedOption: string | null;
  gapInput: string;
  feedbackState: 'idle' | 'correct' | 'wrong';
  answerRevealed: boolean;
  shakeCard: boolean;
  srsCards: SrsCard[];
  onSelectOption: (opt: string) => void;
  onChangeGapInput: (val: string) => void;
  onEnterGapSubmit: () => void;
  onSaveVocab?: (entry: UnitModule['guidebookVocab'][number]) => void;
}

const FONT_SIZES = [13.5, 15, 17] as const;
const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E'];

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Isolated lightweight timer — updates ONLY this span so the passage never re-renders.
 */
const PassageTimer = memo(function PassageTimer() {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => {
      if (!document.hidden) setSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, []);
  const m = Math.floor(sec / 60).toString().padStart(2, '0');
  const s = (sec % 60).toString().padStart(2, '0');
  return <span className="text-[11px] font-black text-[#46A302] num-tabular">{m}:{s}</span>;
});

function renderParagraphRich(
  text: string,
  vocabSpots: ReadingVocabSpot[],
  evidenceQuote: string | null,
  showEvidence: boolean,
  isContradiction: boolean,
  markRef: React.RefObject<HTMLElement | null> | null,
  onPickVocab: (spot: ReadingVocabSpot) => void
): React.ReactNode {
  // Priority 1: Evidence quote highlight when answer is revealed
  if (showEvidence && evidenceQuote && evidenceQuote.trim()) {
    const clean = evidenceQuote.trim();
    const idx = text.toLowerCase().indexOf(clean.toLowerCase());
    if (idx !== -1) {
      const before = text.slice(0, idx);
      const match = text.slice(idx, idx + clean.length);
      const after = text.slice(idx + clean.length);
      return (
        <>
          {before}
          <mark
            ref={markRef ?? undefined}
            className={`px-1 py-0.5 rounded-md font-extrabold border ${
              isContradiction
                ? 'bg-[#FFDFE0] text-[#9A1B1B] border-[#FF4B4B]/50'
                : 'bg-[#D7FFB8] text-[#265D00] border-[#58CC02]/60'
            }`}
          >
            {match}
          </mark>
          {after}
        </>
      );
    }
  }

  // Priority 2: Subtle dotted underline for interactive Vocab Spots
  if (!vocabSpots.length) return text;
  const pattern = new RegExp(
    `\\b(${vocabSpots.map((v) => escapeRegex(v.word)).join('|')})\\b`,
    'gi'
  );
  const parts = text.split(pattern);
  if (parts.length === 1) return text;

  return parts.map((part, i) => {
    const hit = vocabSpots.find((v) => v.word.toLowerCase() === part.toLowerCase());
    if (!hit) return <React.Fragment key={i}>{part}</React.Fragment>;
    return (
      <button
        key={i}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          haptics.select();
          onPickVocab(hit);
        }}
        className="inline font-bold text-[#2F6F00] border-b-2 border-dotted border-[#58CC02] hover:bg-[#E6FBE0] rounded-sm px-0.5 transition-colors cursor-pointer"
      >
        {part}
      </button>
    );
  });
}

export function ReadingLabView({
  unit,
  reading,
  question,
  stepIdx,
  totalSteps,
  selectedOption,
  gapInput,
  feedbackState,
  answerRevealed,
  shakeCard,
  srsCards,
  onSelectOption,
  onChangeGapInput,
  onEnterGapSubmit,
  onSaveVocab,
}: ReadingLabViewProps) {
  const [fontIdx, setFontIdx] = useState(1); // default 15px
  const [expanded, setExpanded] = useState(false);
  const [activeVocab, setActiveVocab] = useState<ReadingVocabSpot | null>(null);
  const evidenceMarkRef = useRef<HTMLElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useTelegramBackButton(expanded, () => setExpanded(false));

  const paragraphs = useMemo(() => {
    if (reading.labeledParagraphs && reading.labeledParagraphs.length > 0) {
      return reading.labeledParagraphs;
    }
    const labels: ('A' | 'B' | 'C')[] = ['A', 'B', 'C'];
    return reading.paragraphs.map((text, idx) => ({
      label: labels[idx] || 'C',
      text,
    }));
  }, [reading]);

  const vocabSpots = reading.vocabSpots || [];
  const evidenceQuote =
    question.evidence !== undefined ? question.evidence.quote : question.evidenceQuote || null;
  const isNotGiven = question.correctAnswer === 'NOT GIVEN';
  const isContradiction =
    question.correctAnswer === 'FALSE' || question.correctAnswer === 'NO';
  const fontPx = FONT_SIZES[fontIdx];

  // Auto-scroll to exact proving sentence when answer is revealed
  useEffect(() => {
    if (answerRevealed && evidenceQuote && !isNotGiven) {
      const id = window.setTimeout(() => {
        evidenceMarkRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 140);
      return () => window.clearTimeout(id);
    }
  }, [answerRevealed, evidenceQuote, isNotGiven, stepIdx]);

  // Clear active vocab chip when moving to a new question
  useEffect(() => {
    setActiveVocab(null);
  }, [stepIdx, unit.id]);

  const savedActiveVocab = activeVocab
    ? srsCards.some((c) => c.word.toLowerCase() === activeVocab.word.toLowerCase())
    : false;

  const renderPassageBody = (isFullSheet: boolean) => (
    <div
      ref={isFullSheet ? undefined : scrollContainerRef}
      className="overflow-y-auto pr-1 space-y-2.5 text-[#3C3C3C] font-semibold"
      style={{
        fontSize: `${fontPx}px`,
        lineHeight: 1.65,
        maxHeight: isFullSheet ? undefined : '34vh',
      }}
    >
      {paragraphs.map((para) => {
        const isEvidencePara =
          answerRevealed &&
          !isNotGiven &&
          Boolean(evidenceQuote) &&
          (question.evidence ? question.evidence.paragraph === para.label : true);

        return (
          <div
            key={para.label}
            className={`rounded-xl p-2 transition-colors ${
              isEvidencePara ? 'bg-white border border-[#58CC02]/45' : 'bg-white/65'
            }`}
          >
            <div className="flex items-start gap-2">
              <span className="w-5 h-5 rounded-md bg-[#E6FBE0] border border-[#58CC02]/40 text-[10px] font-black text-[#2F6F00] flex items-center justify-center shrink-0 mt-1">
                {para.label}
              </span>
              <p className="flex-1 min-w-0">
                {renderParagraphRich(
                  para.text,
                  vocabSpots,
                  isEvidencePara ? evidenceQuote : null,
                  answerRevealed && isEvidencePara,
                  isContradiction,
                  !isFullSheet && isEvidencePara ? evidenceMarkRef : null,
                  (spot) => setActiveVocab(spot)
                )}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );

  const renderVocabStrip = () =>
    activeVocab ? (
      <div className="flex items-center justify-between gap-2 rounded-xl bg-white border-2 border-[#58CC02]/50 px-2.5 py-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-xs font-black text-[#3C3C3C]">{activeVocab.word}</span>
            <span dir="rtl" className="text-xs font-bold text-[#1899D6] font-arabic">
              {activeVocab.meaningAr}
            </span>
          </div>
          <p className="text-[11px] font-semibold text-[#777777] truncate">
            {activeVocab.meaningEn}
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {onSaveVocab && (
            <button
              type="button"
              onClick={() => {
                if (savedActiveVocab) return;
                haptics.success();
                onSaveVocab({
                  word: activeVocab.word,
                  ipa: activeVocab.ipa || '',
                  pos: 'AWL',
                  bandLevel: 'AWL Core',
                  meaningEn: activeVocab.meaningEn,
                  meaningAr: activeVocab.meaningAr,
                  collocation: activeVocab.word,
                  example: activeVocab.example || '',
                });
              }}
              className={`h-7 px-2.5 rounded-lg text-[10px] font-black border whitespace-nowrap ${
                savedActiveVocab
                  ? 'bg-[#E6FBE0] border-[#58CC02] text-[#2F6F00]'
                  : 'bg-[#F7F7F7] border-[#E5E5E5] text-[#3C3C3C]'
              }`}
            >
              {savedActiveVocab ? 'Saved' : '+ SRS'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveVocab(null)}
            className="w-7 h-7 rounded-lg bg-[#F7F7F7] text-[#777777] flex items-center justify-center"
            aria-label="Dismiss word"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    ) : null;

  return (
    <div className="space-y-2.5">
      {/* Compact Pinned Passage Reader */}
      <div
        className="card-3d rounded-2xl bg-[#F7FFF2] border-[#B8F28B] p-3 space-y-2"
        style={{ ['--lip-color' as string]: '#46A302', borderBottomWidth: '3px' }}
      >
        {/* Slim Single-Row Reader Toolbar */}
        <div className="flex items-center justify-between gap-2 flex-nowrap">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[10px] font-black uppercase tracking-wider text-[#2F6F00] whitespace-nowrap">
              Passage A-C
            </span>
            <PassageTimer />
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={fontIdx === 0}
              onClick={() => {
                haptics.tap('light');
                setFontIdx((i) => Math.max(0, i - 1));
              }}
              className="h-7 w-7 rounded-lg bg-white border border-[#B8F28B] text-[#2F6F00] flex items-center justify-center disabled:opacity-40"
              aria-label="Decrease font size"
            >
              <Minus className="w-3 h-3 stroke-[3]" />
            </button>
            <button
              type="button"
              disabled={fontIdx === FONT_SIZES.length - 1}
              onClick={() => {
                haptics.tap('light');
                setFontIdx((i) => Math.min(FONT_SIZES.length - 1, i + 1));
              }}
              className="h-7 w-7 rounded-lg bg-white border border-[#B8F28B] text-[#2F6F00] flex items-center justify-center disabled:opacity-40"
              aria-label="Increase font size"
            >
              <Plus className="w-3 h-3 stroke-[3]" />
            </button>
            <button
              type="button"
              onClick={() => {
                haptics.tap('light');
                setExpanded(true);
              }}
              className="h-7 px-2 rounded-lg bg-white border border-[#B8F28B] text-[10px] font-black text-[#2F6F00] inline-flex items-center gap-1 whitespace-nowrap"
            >
              <Maximize2 className="w-3 h-3" />
              <span>Expand</span>
            </button>
          </div>
        </div>

        {renderPassageBody(false)}
        {renderVocabStrip()}

        {answerRevealed && isNotGiven && (
          <div className="rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] px-2.5 py-1.5 text-[11px] font-extrabold text-[#555555]">
            Not stated in the passage
          </div>
        )}
      </div>

      {/* Question Card */}
      <div className={`space-y-2 ${shakeCard ? 'shake-error' : ''}`}>
        <div className="flex items-center justify-between gap-2">
          <span className="eyebrow-track text-[#46A302]">
            Q{stepIdx + 1} / {totalSteps}
            {question.focusLabel ? ` • Focus: ${question.focusLabel}` : ''}
          </span>
          {question.wordLimit && (
            <span className="px-2 py-0.5 rounded-md bg-[#F7F7F7] border border-[#E5E5E5] text-[10px] font-black text-[#555555]">
              {question.wordLimit}
            </span>
          )}
        </div>

        <h3 className="text-[15px] font-black text-[#3C3C3C] leading-snug">
          {question.prompt}
        </h3>

        {question.type === 'gap_fill' ? (
          <input
            type="text"
            value={gapInput}
            disabled={answerRevealed}
            onChange={(e) => onChangeGapInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && gapInput.trim() && !answerRevealed) {
                onEnterGapSubmit();
              }
            }}
            placeholder={question.placeholder || 'Type answer from passage...'}
            className="w-full px-3.5 py-2.5 rounded-2xl border-2 text-sm font-extrabold text-[#3C3C3C] bg-white outline-none transition-colors"
            style={{
              borderColor:
                feedbackState === 'correct'
                  ? '#58CC02'
                  : feedbackState === 'wrong'
                  ? '#FF4B4B'
                  : '#B8F28B',
            }}
          />
        ) : question.type === 'paragraph_pick' || question.type === 'fact_opinion' ? (
          <div
            className={`grid gap-2 ${
              (question.options?.length || 0) === 2 ? 'grid-cols-2' : 'grid-cols-3'
            }`}
          >
            {(question.options || []).map((opt) => {
              const isPicked = selectedOption === opt;
              const showCorrect = answerRevealed && opt === question.correctAnswer;
              const showWrong =
                feedbackState === 'wrong' && isPicked && opt !== question.correctAnswer;
              return (
                <button
                  key={opt}
                  type="button"
                  disabled={answerRevealed}
                  onClick={() => {
                    haptics.select();
                    onSelectOption(opt);
                  }}
                  className="card-3d card-3d-interactive py-3 px-2 rounded-2xl text-center font-black text-sm transition-colors"
                  style={{
                    backgroundColor: showCorrect
                      ? '#E6FBE0'
                      : showWrong
                      ? '#FFDFE0'
                      : isPicked
                      ? '#E6FBE0'
                      : '#FFFFFF',
                    borderColor: showCorrect
                      ? '#58CC02'
                      : showWrong
                      ? '#FF4B4B'
                      : isPicked
                      ? '#58CC02'
                      : '#E5E5E5',
                    borderBottomWidth: '3px',
                    ['--lip-color' as string]: showCorrect
                      ? '#46A302'
                      : showWrong
                      ? '#EA2B2B'
                      : isPicked
                      ? '#46A302'
                      : '#D4D4D4',
                    color: showWrong ? '#9A1B1B' : '#3C3C3C',
                  }}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-1.5">
            {(question.options || []).map((opt, idx) => {
              const isPicked = selectedOption === opt;
              const showCorrect = answerRevealed && opt === question.correctAnswer;
              const showWrong =
                feedbackState === 'wrong' && isPicked && opt !== question.correctAnswer;
              const letter = OPTION_LETTERS[idx] || String(idx + 1);
              return (
                <button
                  key={opt}
                  type="button"
                  disabled={answerRevealed}
                  onClick={() => {
                    haptics.select();
                    onSelectOption(opt);
                  }}
                  className="card-3d card-3d-interactive w-full px-3 py-2 rounded-2xl text-left font-extrabold text-sm transition-colors flex items-center gap-2.5"
                  style={{
                    backgroundColor: showCorrect
                      ? '#E6FBE0'
                      : showWrong
                      ? '#FFDFE0'
                      : isPicked
                      ? '#E6FBE0'
                      : '#FFFFFF',
                    borderColor: showCorrect
                      ? '#58CC02'
                      : showWrong
                      ? '#FF4B4B'
                      : isPicked
                      ? '#58CC02'
                      : '#E5E5E5',
                    borderBottomWidth: '3px',
                    ['--lip-color' as string]: showCorrect
                      ? '#46A302'
                      : showWrong
                      ? '#EA2B2B'
                      : isPicked
                      ? '#46A302'
                      : '#D4D4D4',
                  }}
                >
                  <span
                    className={`w-6 h-6 rounded-lg text-[11px] font-black flex items-center justify-center shrink-0 border ${
                      showCorrect
                        ? 'bg-[#58CC02] border-[#46A302] text-white'
                        : showWrong
                        ? 'bg-[#FF4B4B] border-[#EA2B2B] text-white'
                        : isPicked
                        ? 'bg-[#58CC02] border-[#46A302] text-white'
                        : 'bg-[#F7F7F7] border-[#E5E5E5] text-[#777777]'
                    }`}
                  >
                    {letter}
                  </span>
                  <span className="flex-1 leading-snug">{opt}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Full-Height Expand Reading Sheet */}
      {expanded && (
        <div className="fixed inset-0 z-60 bg-white flex flex-col pt-safe pb-safe">
          <div className="px-4 py-3 border-b border-[#EFEFEF] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="eyebrow-track text-[#46A302]">Unit {unit.number} Reading</p>
              <h3 className="text-sm font-black text-[#3C3C3C] truncate">{reading.title}</h3>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={fontIdx === 0}
                onClick={() => setFontIdx((i) => Math.max(0, i - 1))}
                className="h-8 w-8 rounded-lg bg-[#F7F7F7] border border-[#E5E5E5] flex items-center justify-center disabled:opacity-40"
                aria-label="Decrease font size"
              >
                <Minus className="w-3.5 h-3.5 stroke-[3]" />
              </button>
              <button
                type="button"
                disabled={fontIdx === FONT_SIZES.length - 1}
                onClick={() => setFontIdx((i) => Math.min(FONT_SIZES.length - 1, i + 1))}
                className="h-8 w-8 rounded-lg bg-[#F7F7F7] border border-[#E5E5E5] flex items-center justify-center disabled:opacity-40"
                aria-label="Increase font size"
              >
                <Plus className="w-3.5 h-3.5 stroke-[3]" />
              </button>
              <button
                type="button"
                onClick={() => {
                  haptics.tap('light');
                  setExpanded(false);
                }}
                className="h-8 px-3 rounded-lg bg-[#58CC02] text-white text-xs font-black"
              >
                Close
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F7FFF2]">
            {renderPassageBody(true)}
            {renderVocabStrip()}
          </div>
        </div>
      )}
    </div>
  );
}
