import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minus, Plus } from 'lucide-react';
import { ReadingLesson, ReadingParagraphLabel, ReadingQuestion, ReadingVocabSpot, SrsCard, UnitModule } from '../types/ielts';
import { getOrderedReadingOptions } from '../lib/readingAnalytics';
import { GlossContextMode, LexiconEntry, buildSpoilerSet } from '../lib/lexiconEngine';
import { getCachedLexicon, loadIeltsLexicon } from '../lib/lexiconLoader';
import { guideAudioPlayer } from '../lib/guideAudioPlayer';
import { ActiveWordTap, LexiconText, WordTapPopover } from './WordTapPopover';
import { haptics } from '../services/tgServerless';
import { useTelegramBackButton } from '../lib/telegramNative';

interface ReadingLabViewProps {
  unit: UnitModule;
  reading: ReadingLesson;
  question: ReadingQuestion;
  stepIdx: number;
  totalSteps: number;
  isBonus?: boolean;
  bonusCount?: number;
  vocabCount?: number;
  hasLongPassage?: boolean;
  passageLength?: 'short' | 'long';
  examMode?: boolean;
  seedKey?: string;
  selectedOption: string | null;
  gapInput: string;
  feedbackState: 'idle' | 'correct' | 'wrong';
  answerRevealed: boolean;
  gapWarning?: string | null;
  shakeCard: boolean;
  srsCards: SrsCard[];
  onSelectOption: (opt: string) => void;
  onChangeGapInput: (val: string) => void;
  onEnterGapSubmit: () => void;
  onSwitchMode?: (mode: 'core' | 'bonus' | 'vocab') => void;
  onTogglePassageLength?: (len: 'short' | 'long') => void;
  onToggleExamMode?: () => void;
  onParaJump?: (label: ReadingParagraphLabel) => void;
  onWordLookup?: (lemma: string, access: 'full' | 'ipa_only', isSpoiler: boolean) => void;
  onSaveVocab?: (entry: UnitModule['guidebookVocab'][number]) => void;
}

const FONT_SIZES = [13, 14.5, 16.5] as const;
const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E'];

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
  return <span className="text-[11px] font-black text-[#059669] num-tabular">{m}:{s}</span>;
});

function renderParagraphRich(
  text: string,
  lexicon: Record<string, LexiconEntry> | null,
  glossMode: GlossContextMode,
  spoilerSet: Set<string>,
  evidenceQuote: string | null,
  showEvidence: boolean,
  isContradiction: boolean,
  markRef: React.RefObject<HTMLElement | null> | null,
  onTapWord: (tap: ActiveWordTap) => void
): React.ReactNode {
  if (showEvidence && evidenceQuote && evidenceQuote.trim()) {
    const clean = evidenceQuote.trim();
    const idx = text.toLowerCase().indexOf(clean.toLowerCase());
    if (idx !== -1) {
      const before = text.slice(0, idx);
      const match = text.slice(idx, idx + clean.length);
      const after = text.slice(idx + clean.length);
      return (
        <>
          <LexiconText
            text={before}
            lexicon={lexicon}
            mode={glossMode}
            spoilerSet={spoilerSet}
            onTapWord={onTapWord}
          />
          <mark
            ref={markRef ?? undefined}
            className={`px-1 py-0.5 rounded-md font-extrabold border ${
              isContradiction
                ? 'bg-[#FFE4E6] text-[#9F1239] border-[#FDA4AF]'
                : 'bg-[#DCFCE7] text-[#14532D] border-[#86EFAC]'
            }`}
          >
            <LexiconText
              text={match}
              lexicon={lexicon}
              mode={glossMode}
              spoilerSet={spoilerSet}
              onTapWord={onTapWord}
            />
          </mark>
          <LexiconText
            text={after}
            lexicon={lexicon}
            mode={glossMode}
            spoilerSet={spoilerSet}
            onTapWord={onTapWord}
          />
        </>
      );
    }
  }

  return (
    <LexiconText
      text={text}
      lexicon={lexicon}
      mode={glossMode}
      spoilerSet={spoilerSet}
      onTapWord={onTapWord}
    />
  );
}

export function ReadingLabView({
  unit,
  reading,
  question,
  stepIdx,
  totalSteps,
  isBonus = false,
  bonusCount = 0,
  vocabCount = 0,
  hasLongPassage = false,
  passageLength = 'short',
  examMode = false,
  seedKey = 'default',
  selectedOption,
  gapInput,
  feedbackState,
  answerRevealed,
  gapWarning = null,
  shakeCard,
  srsCards,
  onSelectOption,
  onChangeGapInput,
  onEnterGapSubmit,
  onSwitchMode,
  onTogglePassageLength,
  onToggleExamMode,
  onParaJump,
  onWordLookup,
  onSaveVocab,
}: ReadingLabViewProps) {
  const [fontIdx, setFontIdx] = useState(1); // 14.5px default fits more on mobile
  const [aaMenuOpen, setAaMenuOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [lexicon, setLexicon] = useState<Record<string, LexiconEntry> | null>(() => getCachedLexicon());
  const [activeTap, setActiveTap] = useState<ActiveWordTap | null>(null);
  const [jumpedPara, setJumpedPara] = useState<ReadingParagraphLabel | null>(null);
  const evidenceMarkRef = useRef<HTMLElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const paraRefs = useRef<Partial<Record<ReadingParagraphLabel, HTMLDivElement | null>>>({});

  useTelegramBackButton(expanded, () => setExpanded(false));

  // Lazy-load Tap-to-Define lexicon (0 bytes in initial app boot!)
  useEffect(() => {
    let alive = true;
    if (!lexicon) {
      loadIeltsLexicon()
        .then((dict) => {
          if (alive) setLexicon(dict);
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
      guideAudioPlayer.stop();
    };
  }, [lexicon]);

  const paragraphs = useMemo(() => {
    if (reading.labeledParagraphs && reading.labeledParagraphs.length > 0) {
      return reading.labeledParagraphs;
    }
    const labels: ReadingParagraphLabel[] = ['A', 'B', 'C', 'D', 'E'];
    return reading.paragraphs.map((text, idx) => ({
      label: labels[idx] || 'E',
      text,
    }));
  }, [reading]);

  const orderedOptions = useMemo(
    () => getOrderedReadingOptions(question, seedKey),
    [question, seedKey]
  );

  const glossMode: GlossContextMode = examMode
    ? answerRevealed
      ? 'review'
      : 'exam_sim'
    : answerRevealed
    ? 'review'
    : 'practice';

  const spoilerSet = useMemo(
    () => (glossMode === 'practice' ? buildSpoilerSet(question, lexicon) : new Set<string>()),
    [glossMode, question, lexicon]
  );

  const vocabSpots: ReadingVocabSpot[] = reading.vocabSpots || [];
  const evidenceQuote =
    question.evidence !== undefined ? question.evidence.quote : question.evidenceQuote || null;
  const isNotGiven = question.correctAnswer === 'NOT GIVEN';
  const isContradiction =
    question.correctAnswer === 'FALSE' || question.correctAnswer === 'NO';
  const nearestNgPara: ReadingParagraphLabel =
    question.nearestPara || question.evidence?.paragraph || 'A';
  const fontPx = FONT_SIZES[fontIdx];

  const handleTapWord = (tap: ActiveWordTap) => {
    // Enrich with curated unit vocabSpot Arabic/meaning when access is full (never leak on ipa_only!)
    let nextTap = tap;
    if (tap.access === 'full') {
      const spot = vocabSpots.find(
        (v) =>
          v.word.toLowerCase() === tap.surface.toLowerCase() ||
          v.word.toLowerCase() === tap.entry.lemma.toLowerCase()
      );
      if (spot) {
        nextTap = {
          ...tap,
          entry: {
            ...tap.entry,
            ipa: spot.ipa || tap.entry.ipa,
            glossAr: spot.meaningAr || tap.entry.glossAr,
          },
        };
      }
    }
    setActiveTap(nextTap);
    if (!answerRevealed) {
      onWordLookup?.(nextTap.entry.lemma, nextTap.access, nextTap.access === 'ipa_only');
    }
  };

  const scrollBoxToPara = (label: ReadingParagraphLabel) => {
    const box = scrollContainerRef.current;
    const node = paraRefs.current[label];
    if (!box || !node) return;
    const boxRect = box.getBoundingClientRect();
    const nodeRect = node.getBoundingClientRect();
    const targetTop = box.scrollTop + (nodeRect.top - boxRect.top) - 6;
    box.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
  };

  // Container-local scroll ONLY (NEVER scrolls outer modal horizontally or hides question!)
  useEffect(() => {
    if (!answerRevealed) return;
    const id = window.setTimeout(() => {
      if (isNotGiven) {
        scrollBoxToPara(nearestNgPara);
        return;
      }
      const box = scrollContainerRef.current;
      const mark = evidenceMarkRef.current;
      if (box && mark) {
        const boxRect = box.getBoundingClientRect();
        const markRect = mark.getBoundingClientRect();
        const nextTop = box.scrollTop + (markRect.top - boxRect.top) - boxRect.height / 3;
        box.scrollTo({ top: Math.max(0, nextTop), behavior: 'smooth' });
      }
    }, 100);
    return () => window.clearTimeout(id);
  }, [answerRevealed, isNotGiven, nearestNgPara, stepIdx]);

  useEffect(() => {
    setActiveTap(null);
    setAaMenuOpen(false);
    setJumpedPara(null);
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, [stepIdx, unit.id, isBonus, passageLength, examMode]);

  const isTfngRow = question.type === 'tfng' || question.type === 'ynng';

  const renderPassageBody = (isFullSheet: boolean) => (
    <div
      ref={isFullSheet ? undefined : scrollContainerRef}
      className="overflow-y-auto overflow-x-hidden pr-1 space-y-2 text-[#1E293B] font-semibold"
      style={{
        fontSize: `${fontPx}px`,
        lineHeight: 1.58,
        minHeight: isFullSheet ? undefined : '136px',
        // Breathing room: keep full readable paragraph visible even with feedback open!
        maxHeight: isFullSheet ? undefined : feedbackState !== 'idle' ? '30vh' : '36vh',
      }}
    >
      {paragraphs.map((para) => {
        const isEvidencePara =
          answerRevealed &&
          !isNotGiven &&
          Boolean(evidenceQuote) &&
          (question.evidence ? question.evidence.paragraph === para.label : true);
        const isNgTopicPara = answerRevealed && isNotGiven && nearestNgPara === para.label;
        const isJumpHighlight = !answerRevealed && jumpedPara === para.label;

        return (
          <div
            key={para.label}
            ref={isFullSheet ? undefined : (el) => { paraRefs.current[para.label] = el; }}
            className={`rounded-xl p-2 transition-colors ${
              isNgTopicPara
                ? 'bg-[#FFFBEB]/80 border border-dashed border-[#F59E0B]'
                : isEvidencePara
                ? 'bg-white border border-[#86EFAC]'
                : isJumpHighlight
                ? 'bg-[#F0F9FF] border border-[#7DD3FC]'
                : 'bg-white/80 border border-[#E2E8F0]/70'
            }`}
          >
            <div className="flex items-start gap-2">
              <span
                className={`w-5 h-5 rounded-md text-[10px] font-black flex items-center justify-center shrink-0 mt-0.5 border ${
                  isNgTopicPara
                    ? 'bg-[#FEF3C7] border-[#FCD34D] text-[#92400E]'
                    : 'bg-[#ECFDF5] border-[#86EFAC] text-[#047857]'
                }`}
              >
                {para.label}
              </span>
              <p className="flex-1 min-w-0 break-words">
                {renderParagraphRich(
                  para.text,
                  lexicon,
                  glossMode,
                  spoilerSet,
                  isEvidencePara ? evidenceQuote : null,
                  answerRevealed && isEvidencePara,
                  isContradiction,
                  !isFullSheet && isEvidencePara ? evidenceMarkRef : null,
                  handleTapWord
                )}
              </p>
            </div>
            {isNgTopicPara && question.missingDetailNote && (
              <p className="mt-1.5 pl-7 text-[11px] font-bold text-[#92400E] leading-snug">
                {question.missingDetailNote}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-2.5 overflow-x-clip">
      {/* Compact Duolingo Soft 2.5D Passage Card (uniform 1px border + soft 3px box-shadow lip) */}
      <div
        className="tactile-25d rounded-2xl p-2.5 space-y-2"
        style={{
          backgroundColor: '#F7FFF2',
          borderColor: '#BBF7D0',
          ['--lip-color' as string]: '#86EFAC',
        }}
      >
        {/* ONE Calm Top Row: PASSAGE + timer | Aa popover + Exam pill */}
        <div className="relative flex items-center justify-between gap-2 flex-nowrap">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[10.5px] font-black uppercase tracking-wider text-[#047857] whitespace-nowrap">
              {isBonus ? 'Bonus • ' : ''}Passage {passageLength === 'long' ? 'A–E' : 'A–C'}
            </span>
            <PassageTimer />
            {onSwitchMode && isBonus && (
              <button
                type="button"
                onClick={() => onSwitchMode('core')}
                className="h-5 px-2 rounded-full bg-white border border-[#CBD5E1] text-[9.5px] font-extrabold text-[#475569] whitespace-nowrap"
              >
                Core
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              aria-expanded={aaMenuOpen}
              aria-label="Reading text and layout options"
              onClick={() => {
                haptics.tap('light');
                setAaMenuOpen((v) => !v);
              }}
              className={`liquid-glass-bar h-7 px-2.5 text-[11px] font-black whitespace-nowrap shrink-0 transition-colors ${
                aaMenuOpen ? 'bg-white text-[#0F172A]' : 'text-[#047857]'
              }`}
            >
              <span className="relative z-10">Aa</span>
            </button>

            {onToggleExamMode && !isBonus && (
              <button
                type="button"
                aria-pressed={examMode}
                onClick={() => {
                  haptics.select();
                  setAaMenuOpen(false);
                  onToggleExamMode();
                }}
                title="Exam simulation: locks all word definitions until review"
                className={`liquid-glass-bar h-7 px-2.5 text-[10px] font-black whitespace-nowrap shrink-0 transition-colors ${
                  examMode
                    ? 'text-[#92400E] bg-[#FEF3C7]/90 border-[#F59E0B]'
                    : 'text-[#475569]'
                }`}
              >
                <span className="relative z-10">Exam</span>
              </button>
            )}
          </div>

          {/* Compact Aa Popover (A- / A+, Expand, optional Short | Long) */}
          {aaMenuOpen && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute right-0 top-9 z-30 w-52 tactile-25d rounded-2xl p-2.5 space-y-2 spring-pop"
              style={{ borderColor: '#CBD5E1', ['--lip-color' as string]: '#94A3B8' }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-extrabold text-[#475569]">Text size</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={fontIdx === 0}
                    onClick={() => {
                      haptics.tap('light');
                      setFontIdx((i) => Math.max(0, i - 1));
                    }}
                    className="h-7 w-7 rounded-lg bg-[#F1F5F9] text-[#0F172A] flex items-center justify-center disabled:opacity-40"
                    aria-label="Decrease font size"
                  >
                    <Minus className="w-3.5 h-3.5 stroke-[3]" />
                  </button>
                  <span className="text-[11px] font-black text-[#0F172A] w-7 text-center num-tabular">
                    {Math.round(fontPx)}
                  </span>
                  <button
                    type="button"
                    disabled={fontIdx === FONT_SIZES.length - 1}
                    onClick={() => {
                      haptics.tap('light');
                      setFontIdx((i) => Math.min(FONT_SIZES.length - 1, i + 1));
                    }}
                    className="h-7 w-7 rounded-lg bg-[#F1F5F9] text-[#0F172A] flex items-center justify-center disabled:opacity-40"
                    aria-label="Increase font size"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[3]" />
                  </button>
                </div>
              </div>

              {hasLongPassage && onTogglePassageLength && !isBonus && (
                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#E2E8F0]">
                  <span className="text-[10.5px] font-extrabold text-[#475569]">Length</span>
                  <div className="inline-flex items-center bg-[#F1F5F9] rounded-lg p-0.5 gap-0.5">
                    {(['short', 'long'] as const).map((len) => {
                      const active = passageLength === len;
                      return (
                        <button
                          key={len}
                          type="button"
                          onClick={() => {
                            haptics.select();
                            setAaMenuOpen(false);
                            onTogglePassageLength(len);
                          }}
                          className={`h-6 px-2 rounded-md text-[10px] font-extrabold whitespace-nowrap ${
                            active ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B]'
                          }`}
                        >
                          {len === 'short' ? 'A–C' : 'A–E'}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  haptics.tap('light');
                  setAaMenuOpen(false);
                  setExpanded(true);
                }}
                className="w-full h-8 rounded-xl bg-[#ECFDF5] border border-[#86EFAC] text-[#047857] text-[11px] font-black flex items-center justify-center gap-1.5"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Full-screen reader</span>
              </button>
            </div>
          )}
        </div>

        {renderPassageBody(false)}
      </div>

      {/* Attempt 1 Wrong -> Optional Paragraph Jump Only (ZERO answer leak!) */}
      {feedbackState === 'wrong' && !answerRevealed && (
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[10.5px] font-extrabold text-[#64748B]">Jump to Para:</span>
          {paragraphs.map((p) => p.label).map((pLabel) => (
            <button
              key={pLabel}
              type="button"
              onClick={() => {
                haptics.tap('light');
                setJumpedPara(pLabel);
                scrollBoxToPara(pLabel);
                onParaJump?.(pLabel);
              }}
              className={`h-6 px-2.5 rounded-full text-[10.5px] font-black border transition-colors ${
                jumpedPara === pLabel
                  ? 'bg-[#E0F2FE] border-[#38BDF8] text-[#0369A1]'
                  : 'bg-white border-[#CBD5E1] text-[#334155]'
              }`}
            >
              {pLabel}
            </button>
          ))}
        </div>
      )}

      {/* Question Card */}
      <div className={`space-y-2 ${shakeCard ? 'shake-error' : ''}`}>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="eyebrow-track text-[#059669]">
            {isBonus ? 'Bonus ' : ''}Q{stepIdx + 1} / {totalSteps}
            {question.focusLabel ? ` • ${question.focusLabel}` : ''}
          </span>
          {question.wordLimit && (
            <span className="px-2 py-0.5 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] text-[10px] font-black text-[#475569]">
              {question.wordLimit}
            </span>
          )}
        </div>

        <h3 className="text-[14.5px] font-black text-[#0F172A] leading-snug break-words">
          {question.prompt}
        </h3>

        {question.type === 'gap_fill' ? (
          <div className="space-y-1.5">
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
              className="w-full px-3.5 py-2.5 rounded-2xl border-2 text-sm font-extrabold text-[#0F172A] bg-white outline-none transition-colors"
              style={{
                borderColor:
                  feedbackState === 'correct'
                    ? '#58CC02'
                    : feedbackState === 'wrong'
                    ? '#FF4B4B'
                    : gapWarning
                    ? '#F59E0B'
                    : '#86EFAC',
              }}
            />
            {gapWarning && feedbackState === 'idle' && (
              <p className="text-[11px] font-extrabold text-[#92400E] bg-[#FFFBEB] border border-[#F59E0B] px-2.5 py-1.5 rounded-xl">
                {gapWarning}
              </p>
            )}
          </div>
        ) : isTfngRow || question.type === 'paragraph_pick' || question.type === 'fact_opinion' ? (
          /* Compact 3-Column Horizontal Row for TFNG/YNNG/Para (fits Passage + Q + ALL 3 + Check!) */
          <div
            className={`grid gap-2 ${
              orderedOptions.length === 2 ? 'grid-cols-2' : 'grid-cols-3'
            }`}
          >
            {orderedOptions.map((opt) => {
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
                  className="tactile-25d tactile-25d-interactive min-h-[46px] px-1.5 py-2 rounded-2xl text-center font-black text-[11.5px] sm:text-xs leading-tight flex items-center justify-center"
                  style={{
                    backgroundColor: showCorrect
                      ? '#ECFDF5'
                      : showWrong
                      ? '#FFF1F2'
                      : isPicked
                      ? '#ECFDF5'
                      : '#FFFFFF',
                    borderColor: showCorrect
                      ? '#10B981'
                      : showWrong
                      ? '#F43F5E'
                      : isPicked
                      ? '#10B981'
                      : '#E2E8F0',
                    ['--lip-color' as string]: showCorrect
                      ? '#059669'
                      : showWrong
                      ? '#E11D48'
                      : isPicked
                      ? '#059669'
                      : '#CBD5E1',
                    color: showWrong ? '#9F1239' : showCorrect ? '#047857' : '#0F172A',
                  }}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-1.5">
            {orderedOptions.map((opt, idx) => {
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
                  className="tactile-25d tactile-25d-interactive w-full px-3 py-2 rounded-2xl text-left font-extrabold text-[13px] flex items-center gap-2.5"
                  style={{
                    backgroundColor: showCorrect
                      ? '#ECFDF5'
                      : showWrong
                      ? '#FFF1F2'
                      : isPicked
                      ? '#ECFDF5'
                      : '#FFFFFF',
                    borderColor: showCorrect
                      ? '#10B981'
                      : showWrong
                      ? '#F43F5E'
                      : isPicked
                      ? '#10B981'
                      : '#E2E8F0',
                    ['--lip-color' as string]: showCorrect
                      ? '#059669'
                      : showWrong
                      ? '#E11D48'
                      : isPicked
                      ? '#059669'
                      : '#CBD5E1',
                  }}
                >
                  <span
                    className={`w-6 h-6 rounded-lg text-[11px] font-black flex items-center justify-center shrink-0 border ${
                      showCorrect
                        ? 'bg-[#10B981] border-[#059669] text-white'
                        : showWrong
                        ? 'bg-[#F43F5E] border-[#E11D48] text-white'
                        : isPicked
                        ? 'bg-[#10B981] border-[#059669] text-white'
                        : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#64748B]'
                    }`}
                  >
                    {letter}
                  </span>
                  <span className="flex-1 min-w-0 leading-snug break-words">{opt}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Full-Height Expand Reading Sheet */}
      {expanded && (
        <div className="fixed inset-0 z-60 bg-white flex flex-col pt-safe pb-safe overflow-x-clip">
          <div className="px-4 py-3 border-b border-[#EFEFEF] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="eyebrow-track text-[#059669]">Unit {unit.number} Reading</p>
              <h3 className="text-sm font-black text-[#0F172A] truncate">{reading.title}</h3>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={fontIdx === 0}
                onClick={() => setFontIdx((i) => Math.max(0, i - 1))}
                className="h-8 w-8 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center disabled:opacity-40"
                aria-label="Decrease font size"
              >
                <Minus className="w-3.5 h-3.5 stroke-[3]" />
              </button>
              <button
                type="button"
                disabled={fontIdx === FONT_SIZES.length - 1}
                onClick={() => setFontIdx((i) => Math.min(FONT_SIZES.length - 1, i + 1))}
                className="h-8 w-8 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center disabled:opacity-40"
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
                className="tactile-25d tactile-25d-interactive h-8 px-3 rounded-lg text-white text-xs font-black"
                style={{
                  backgroundColor: '#58CC02',
                  borderColor: '#46A302',
                  ['--lip-color' as string]: '#46A302',
                }}
              >
                Close
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F7FFF2]">
            {renderPassageBody(true)}
          </div>
        </div>
      )}

      <WordTapPopover
        active={activeTap}
        srsCards={srsCards}
        onSaveToSrs={onSaveVocab}
        onDismiss={() => setActiveTap(null)}
      />
    </div>
  );
}
