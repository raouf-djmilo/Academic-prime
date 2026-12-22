import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Check, X } from 'lucide-react';
import { ReadingLesson, ReadingParagraphLabel, ReadingVocabSpot, SrsCard, UnitModule } from '../types/ielts';
import { buildVocabQuizOptions } from '../lib/readingAnalytics';
import type { LexiconEntry } from '../lib/lexiconEngine';
import { getCachedLexicon, loadIeltsLexicon } from '../lib/lexiconLoader';
import { guideAudioPlayer } from '../lib/guideAudioPlayer';
import { ActiveWordTap, LexiconText, WordTapPopover } from './WordTapPopover';
import { haptics } from '../services/tgServerless';
import { LessonFinishView, computeDynamicXp, resolvePaceTag } from './LessonFinishView';

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findSentenceWithWord(
  paragraphs: { label: ReadingParagraphLabel; text: string }[],
  word: string
): { label: string; text: string } {
  const re = new RegExp(`\\b${escapeRegex(word)}\\b`, 'i');
  for (const p of paragraphs) {
    const sentences = p.text.match(/[^.!?]+[.!?]*/g) || [p.text];
    const hit = sentences.find((s) => re.test(s));
    if (hit) return { label: p.label, text: hit.trim() };
  }
  return { label: paragraphs[0]?.label || 'A', text: paragraphs[0]?.text || '' };
}

function renderDottedWord(sentence: string, word: string): React.ReactNode {
  const re = new RegExp(`(\\b${escapeRegex(word)}\\b)`, 'i');
  const parts = sentence.split(re);
  if (parts.length === 1) return sentence;
  return parts.map((part, i) =>
    part.toLowerCase() === word.toLowerCase() ? (
      <span
        key={i}
        className="font-black text-[#047857] bg-[#ECFDF5] border-b-2 border-dotted border-[#10B981] px-1 rounded-sm"
      >
        {part}
      </span>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
}

interface ReadingVocabModeProps {
  unit: UnitModule;
  reading: ReadingLesson;
  telegramId: string;
  srsCards: SrsCard[];
  onSaveVocab?: (entry: UnitModule['guidebookVocab'][number]) => void;
  onFinishChange?: (finished: boolean) => void;
  onBonusXpEarned?: (xpDelta: number, key: string) => void;
  onClose: () => void;
}

export function ReadingVocabMode({
  unit,
  reading,
  telegramId,
  srsCards,
  onSaveVocab,
  onFinishChange,
  onBonusXpEarned,
  onClose,
}: ReadingVocabModeProps) {
  const startedAtRef = useRef(Date.now());
  const spots: ReadingVocabSpot[] = reading.vocabSpots || [];
  const paragraphs = reading.labeledParagraphs || reading.paragraphs.map((t, i) => ({
    label: (['A', 'B', 'C', 'D', 'E'] as const)[i] || 'E',
    text: t,
  }));

  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [hits, setHits] = useState(0);
  const [done, setDone] = useState(false);

  const current = spots[idx];
  const context = useMemo(
    () => (current ? findSentenceWithWord(paragraphs, current.word) : { label: 'A', text: '' }),
    [current, paragraphs]
  );
  const choices = useMemo(
    () =>
      current
        ? buildVocabQuizOptions(current, spots, unit.guidebookVocab, `${telegramId}:${unit.id}:vocab`)
        : [],
    [current, spots, unit.guidebookVocab, telegramId, unit.id]
  );

  if (!current && !done) return null;

  if (done) {
    const acc = Math.round((hits / Math.max(1, spots.length)) * 100);
    const elapsed = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
    return (
      <LessonFinishView
        eyebrow={`UNIT ${unit.number} READING VOCAB`}
        title={acc >= 90 ? 'Vocab Mastered' : 'Vocab Complete'}
        accuracyPercent={acc}
        hits={hits}
        total={Math.max(1, spots.length)}
        elapsedSec={elapsed}
        xp={computeDynamicXp({ accuracyPercent: acc })}
        paceTag={resolvePaceTag(elapsed)}
        primaryCtaLabel="Back to Reading"
        onPrimaryCta={() => {
          onFinishChange?.(false);
          onClose();
        }}
        secondaryBtnLabel="Practice Again"
        onSecondaryBtn={() => {
          startedAtRef.current = Date.now();
          setIdx(0);
          setPicked(null);
          setChecked(false);
          setHits(0);
          setDone(false);
          onFinishChange?.(false);
        }}
      />
    );
  }

  const isCorrect = checked && picked === current.meaningEn;
  const saved = srsCards.some((c) => c.word.toLowerCase() === current.word.toLowerCase());

  const handleCheck = () => {
    if (!picked) return;
    setChecked(true);
    if (picked === current.meaningEn) {
      haptics.success();
      setHits((h) => h + 1);
    } else {
      haptics.error();
    }
  };

  const handleNext = () => {
    if (idx + 1 < spots.length) {
      setIdx((i) => i + 1);
      setPicked(null);
      setChecked(false);
    } else {
      if (hits > 0) {
        onBonusXpEarned?.(hits >= spots.length ? 10 : 5, `${unit.id}:rvocab`);
      }
      setDone(true);
      onFinishChange?.(true);
    }
  };

  return (
    <div className="spring-pop tactile-25d rounded-2xl p-3.5 space-y-3" style={{ ['--lip-color' as string]: '#CBD5E1' }}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#059669] num-tabular">
          Vocab Drill • {idx + 1} / {spots.length} • Para {context.label}
        </span>
        <button
          type="button"
          onClick={() => {
            onFinishChange?.(false);
            onClose();
          }}
          aria-label="Close vocab drill"
          className="w-7 h-7 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center shrink-0"
        >
          <X className="w-3.5 h-3.5" strokeWidth={2.5} />
        </button>
      </div>

      <div className="rounded-xl bg-[#F7FFF2] border border-[#BBF7D0] p-3 text-[13.5px] font-semibold text-[#1E293B] leading-relaxed">
        {renderDottedWord(context.text, current.word)}
      </div>

      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-base font-black text-[#0F172A] leading-tight">{current.word}</p>
          {checked && (
            <p dir="rtl" className="text-xs font-bold text-[#0284C7] font-arabic">
              {current.meaningAr}
            </p>
          )}
        </div>
        {onSaveVocab && (
          <button
            type="button"
            onClick={() => {
              if (saved) return;
              haptics.success();
              onSaveVocab({
                word: current.word,
                ipa: current.ipa || '',
                pos: 'AWL',
                bandLevel: 'AWL Core',
                meaningEn: current.meaningEn,
                meaningAr: current.meaningAr,
                collocation: current.word,
                example: current.example || context.text,
              });
            }}
            className={`h-7 px-2.5 rounded-full text-[10.5px] font-extrabold border whitespace-nowrap ${
              saved
                ? 'bg-[#DCFCE7] border-[#86EFAC] text-[#15803D]'
                : 'bg-[#F8FAFC] border-[#CBD5E1] text-[#334155]'
            }`}
          >
            {saved ? 'Saved' : '+ SRS'}
          </button>
        )}
      </div>

      <div className="space-y-1.5">
        {choices.map((opt) => {
          const selected = picked === opt;
          const showOk = checked && opt === current.meaningEn;
          const showErr = checked && selected && opt !== current.meaningEn;
          return (
            <button
              key={opt}
              type="button"
              disabled={checked}
              onClick={() => {
                haptics.select();
                setPicked(opt);
              }}
              className="tactile-25d tactile-25d-interactive w-full px-3 py-2.5 rounded-xl text-left text-[13px] font-bold flex items-center justify-between gap-2"
              style={{
                backgroundColor: showOk ? '#ECFDF5' : showErr ? '#FFF1F2' : selected ? '#F0F9FF' : '#FFFFFF',
                borderColor: showOk ? '#10B981' : showErr ? '#F43F5E' : selected ? '#38BDF8' : '#E2E8F0',
                ['--lip-color' as string]: showOk ? '#059669' : showErr ? '#E11D48' : selected ? '#0284C7' : '#CBD5E1',
                color: '#0F172A',
              }}
            >
              <span className="leading-snug">{opt}</span>
              {showOk && <Check className="w-4 h-4 text-[#059669] shrink-0" strokeWidth={3} />}
            </button>
          );
        })}
      </div>

      {!checked ? (
        <button
          type="button"
          disabled={!picked}
          onClick={handleCheck}
          className="tactile-25d tactile-25d-interactive w-full py-2.5 rounded-xl text-sm font-black"
          style={{
            backgroundColor: picked ? '#58CC02' : '#E5E5E5',
            borderColor: picked ? '#46A302' : '#D4D4D4',
            color: picked ? '#FFFFFF' : '#94A3B8',
            ['--lip-color' as string]: picked ? '#46A302' : '#D4D4D4',
          }}
        >
          Check Meaning
        </button>
      ) : (
        <button
          type="button"
          onClick={handleNext}
          className="tactile-25d tactile-25d-interactive w-full py-2.5 rounded-xl text-white text-sm font-black"
          style={{
            backgroundColor: isCorrect ? '#58CC02' : '#1CB0F6',
            borderColor: isCorrect ? '#46A302' : '#1899D6',
            ['--lip-color' as string]: isCorrect ? '#46A302' : '#1899D6',
          }}
        >
          {idx + 1 < spots.length ? 'Next Word' : 'Finish Vocab'}
        </button>
      )}
    </div>
  );
}

interface ReadingPassageReviewProps {
  unit: UnitModule;
  reading: ReadingLesson;
  srsCards?: SrsCard[];
  onSaveToSrs?: (entry: UnitModule['guidebookVocab'][number]) => void;
  onClose: () => void;
}

/**
 * Clean Passage Review (NO duplicate inner X button — single X in top modal header!).
 * Shows Q1/Q2/Q3 chips next to highlighted evidence, semantic arrows (⇄ / ≠ / ?),
 * and full Tap-to-Define lexicon glosses (`mode='review'`).
 */
export function ReadingPassageReview({
  unit,
  reading,
  srsCards = [],
  onSaveToSrs,
  onClose,
}: ReadingPassageReviewProps) {
  const [lexicon, setLexicon] = useState<Record<string, LexiconEntry> | null>(() => getCachedLexicon());
  const [activeTap, setActiveTap] = useState<ActiveWordTap | null>(null);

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

  const paragraphs = reading.labeledParagraphs || reading.paragraphs.map((t, i) => ({
    label: (['A', 'B', 'C', 'D', 'E'] as const)[i] || 'E',
    text: t,
  }));

  const qIndexById = useMemo(() => {
    const map = new Map<string, number>();
    reading.questions.forEach((q, idx) => map.set(q.id, idx + 1));
    return map;
  }, [reading.questions]);

  const highlightQuotesForPara = (label: ReadingParagraphLabel, text: string): React.ReactNode => {
    const qs = reading.questions.filter(
      (q) => q.correctAnswer !== 'NOT GIVEN' && q.evidence?.paragraph === label && q.evidence.quote
    );
    if (!qs.length) {
      return <LexiconText text={text} lexicon={lexicon} mode="review" onTapWord={setActiveTap} />;
    }

    const patterns = qs.map((q) => ({
      quote: q.evidence!.quote!.trim(),
      qNum: qIndexById.get(q.id) || 1,
      isContra: q.correctAnswer === 'FALSE' || q.correctAnswer === 'NO',
    }));
    const regex = new RegExp(`(${patterns.map((p) => escapeRegex(p.quote)).join('|')})`, 'gi');
    const parts = text.split(regex);
    if (parts.length === 1) {
      return <LexiconText text={text} lexicon={lexicon} mode="review" onTapWord={setActiveTap} />;
    }

    return parts.map((part, i) => {
      const hit = patterns.find((p) => p.quote.toLowerCase() === part.toLowerCase());
      if (!hit) {
        return (
          <LexiconText
            key={i}
            text={part}
            lexicon={lexicon}
            mode="review"
            onTapWord={setActiveTap}
          />
        );
      }
      return (
        <span key={i} className="inline">
          <span
            className={`inline-block align-middle mr-1 px-1.5 py-[1px] rounded text-[9.5px] font-black leading-none text-white ${
              hit.isContra ? 'bg-[#E11D48]' : 'bg-[#059669]'
            }`}
          >
            Q{hit.qNum}
          </span>
          <mark
            className={`px-1 py-0.5 rounded font-extrabold border ${
              hit.isContra
                ? 'bg-[#FFE4E6] text-[#9F1239] border-[#FDA4AF]'
                : 'bg-[#DCFCE7] text-[#14532D] border-[#86EFAC]'
            }`}
          >
            <LexiconText text={part} lexicon={lexicon} mode="review" onTapWord={setActiveTap} />
          </mark>
        </span>
      );
    });
  };

  const bridges = reading.questions.filter(
    (q) => q.paraphrasePair || q.contrastPair || q.missingDetailNote
  );

  return (
    <div className="spring-pop space-y-3">
      <div className="tactile-25d rounded-2xl p-3.5 space-y-2.5" style={{ ['--lip-color' as string]: '#CBD5E1' }}>
        <div>
          <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#059669]">
            Unit {unit.number} • Passage Review
          </p>
          <h3 className="text-sm font-black text-[#0F172A]">{reading.title}</h3>
        </div>

        <div className="space-y-2 text-[13.5px] leading-relaxed font-semibold text-[#1E293B]">
          {paragraphs.map((p) => {
            const ngQ = reading.questions.find(
              (q) => q.correctAnswer === 'NOT GIVEN' && (q.nearestPara || q.evidence?.paragraph) === p.label
            );
            const ngNum = ngQ ? qIndexById.get(ngQ.id) : null;
            return (
              <div
                key={p.label}
                className={`rounded-xl p-2.5 space-y-1.5 ${
                  ngQ
                    ? 'bg-[#FFFBEB]/65 border border-dashed border-[#F59E0B]'
                    : 'bg-[#F8FAFC] border border-[#E2E8F0]'
                }`}
              >
                <div className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-md bg-[#ECFDF5] border border-[#86EFAC] text-[10px] font-black text-[#047857] flex items-center justify-center shrink-0 mt-0.5">
                    {p.label}
                  </span>
                  <p className="flex-1 min-w-0 break-words">{highlightQuotesForPara(p.label, p.text)}</p>
                </div>
                {ngQ?.missingDetailNote && (
                  <p className="text-[11px] font-bold text-[#92400E] pl-7 flex items-start gap-1.5 leading-snug">
                    <span className="inline-block px-1.5 py-[1px] rounded bg-[#D97706] text-white text-[9.5px] font-black shrink-0 mt-0.5">
                      Q{ngNum}
                    </span>
                    <span>{ngQ.missingDetailNote}</span>
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {bridges.length > 0 && (
        <div className="tactile-25d rounded-2xl p-3 space-y-1.5" style={{ ['--lip-color' as string]: '#CBD5E1' }}>
          <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#059669]">
            Paraphrase Bridge
          </p>
          <div className="divide-y divide-[#E2E8F0]">
            {bridges.map((q) => {
              const isNg = q.correctAnswer === 'NOT GIVEN';
              const isContra = q.correctAnswer === 'FALSE' || q.correctAnswer === 'NO';
              const qNum = qIndexById.get(q.id) || 1;
              return (
                <div
                  key={q.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5 py-1.5 text-[11px] font-bold text-[#334155]"
                >
                  <span className="px-2 py-0.5 rounded bg-[#F8FAFC] border border-[#E2E8F0] break-words">
                    <span className="text-[9.5px] font-black text-[#64748B] mr-1">Q{qNum}</span>
                    {q.contrastPair ? q.contrastPair.claim : q.paraphrasePair?.question || q.focusLabel}
                  </span>

                  {isNg ? (
                    <span
                      className="w-5 h-5 rounded-full bg-[#FEF3C7] text-[#B45309] text-[11px] font-black flex items-center justify-center shrink-0"
                      aria-label="Not given"
                    >
                      ?
                    </span>
                  ) : isContra ? (
                    <span
                      className="w-5 h-5 rounded-full bg-[#FFE4E6] text-[#BE123C] text-[12px] font-black flex items-center justify-center shrink-0"
                      aria-label="Contradiction"
                    >
                      ≠
                    </span>
                  ) : (
                    <ArrowLeftRight className="w-3.5 h-3.5 text-[#059669] shrink-0" strokeWidth={2.5} />
                  )}

                  <span
                    className={`px-2 py-0.5 rounded break-words ${
                      isNg
                        ? 'bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A]'
                        : isContra
                        ? 'bg-[#FFE4E6] text-[#9F1239]'
                        : 'bg-[#ECFDF5] text-[#047857]'
                    }`}
                  >
                    {isNg
                      ? 'Not stated'
                      : q.contrastPair
                      ? q.contrastPair.passage
                      : q.paraphrasePair?.passage}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={onClose}
        className="tactile-25d tactile-25d-interactive w-full py-2.5 rounded-2xl text-white text-sm font-black"
        style={{
          backgroundColor: '#58CC02',
          borderColor: '#46A302',
          ['--lip-color' as string]: '#46A302',
        }}
      >
        Back to Finish Summary
      </button>

      <WordTapPopover
        active={activeTap}
        srsCards={srsCards}
        onSaveToSrs={onSaveToSrs}
        onDismiss={() => setActiveTap(null)}
      />
    </div>
  );
}
