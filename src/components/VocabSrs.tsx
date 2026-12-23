import React, { useMemo, useRef, useState } from 'react';
import { BookOpen, CheckCircle2, RotateCw, Volume2 } from 'lucide-react';
import { SrsCard } from '../types/ielts';
import { haptics, previewSrsIntervals } from '../services/tgServerless';
import { guideAudioPlayer } from '../lib/guideAudioPlayer';

interface VocabSrsProps {
  cards: SrsCard[];
  onRateCard: (cardId: string, rating: 'again' | 'good' | 'easy') => void;
  onExploreLearn?: () => void;
}

function formatNextDueLabel(nextDueMs: number, nowMs: number): string {
  const diffHours = Math.max(1, Math.round((nextDueMs - nowMs) / (60 * 60 * 1000)));
  if (diffHours < 24) return `in ${diffHours}h`;
  const days = Math.round(diffHours / 24);
  return `in ${days}d`;
}

export function VocabSrs({ cards, onRateCard, onExploreLearn }: VocabSrsProps) {
  const [flipped, setFlipped] = useState(false);
  const lastAudioTapRef = useRef(0);

  const now = Date.now();
  const dueCards = cards.filter((c) => c.dueAt <= now);
  const activeCard = dueCards[0] || cards[0];
  const hasRealAudio = activeCard ? guideAudioPlayer.hasWordAudio(activeCard.word) : false;
  const intervals = useMemo(
    () => (activeCard ? previewSrsIntervals(activeCard) : { again: 0, good: 1, easy: 3 }),
    [activeCard]
  );

  const nextDueCard =
    cards.length > 0 && dueCards.length === 0
      ? [...cards].sort((a, b) => a.dueAt - b.dueAt)[0]
      : null;

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-4 pb-nav-safe space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="eyebrow-track text-[#1899D6]">ACADEMIC WORD LIST · FSRS ENGINE</p>
          <h1 className="text-2xl font-black text-[#3C3C3C]">Vocab SRS</h1>
        </div>
        <div className="text-right">
          <p className="eyebrow-track text-[#777777]">DUE TODAY</p>
          <p className="text-xl font-black text-[#FF5C8D] num-tabular">
            {dueCards.length} / {cards.length}
          </p>
        </div>
      </div>

      {cards.length === 0 ? (
        <div
          className="tactile-25d rounded-3xl bg-white border-[#BAE6FD] p-6 text-center space-y-3"
          style={{ ['--lip-color' as string]: '#7DD3FC' }}
        >
          <div className="w-12 h-12 rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] text-[#0284C7] flex items-center justify-center mx-auto">
            <BookOpen className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-black text-[#0F172A]">Your SRS deck is empty</h2>
            <p className="text-xs font-bold text-[#64748B] leading-relaxed max-w-sm mx-auto">
              Tap + SRS on highlighted words in Reading Lab or Guidebook to build your personal spaced-repetition deck.
            </p>
          </div>
          {onExploreLearn && (
            <button
              type="button"
              onClick={() => {
                haptics.tap('light');
                onExploreLearn();
              }}
              className="tactile-25d tactile-25d-interactive px-5 py-2.5 rounded-2xl bg-[#1CB0F6] border-[#1899D6] text-white text-xs font-black"
              style={{ ['--lip-color' as string]: '#1899D6' }}
            >
              Go to Lessons & Reading
            </button>
          )}
        </div>
      ) : (
        <>
          {dueCards.length === 0 && (
            <div
              className="tactile-25d rounded-3xl bg-[#E6FBE0] border-[#86EFAC] p-4 flex items-center gap-3"
              style={{ ['--lip-color' as string]: '#4ADE80' }}
            >
              <CheckCircle2 className="w-7 h-7 text-[#16A34A] shrink-0" />
              <div>
                <h2 className="text-base font-black text-[#0F172A]">All Due Cards Reviewed!</h2>
                <p className="text-xs font-bold text-[#475569]">
                  {nextDueCard
                    ? `Next review ${formatNextDueLabel(nextDueCard.dueAt, now)}. Practice any saved card below anytime.`
                    : 'Spaced intervals synced. Practice any card below anytime to reinforce memory.'}
                </p>
              </div>
            </div>
          )}

          {activeCard && (
            <div className="space-y-4">
              <div
                onClick={() => {
                  haptics.tap('light');
                  setFlipped((f) => !f);
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setFlipped((f) => !f);
                  }
                }}
                className="tactile-25d tactile-25d-interactive rounded-[26px] bg-white p-6 sm:p-8 min-h-[280px] flex flex-col justify-between cursor-pointer"
                style={{
                  ['--lip-color' as string]: flipped ? '#38BDF8' : '#CBD5E1',
                  borderColor: flipped ? '#7DD3FC' : '#E2E8F0',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="eyebrow-track text-[#1899D6]">
                    {activeCard.bandLevel} · INTERVAL {activeCard.intervalDays}D
                  </span>
                  {hasRealAudio && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const nowMs = Date.now();
                        if (nowMs - lastAudioTapRef.current < 450) return;
                        lastAudioTapRef.current = nowMs;
                        haptics.tap('light');
                        guideAudioPlayer.playWordSmart(activeCard.word).catch(() => {});
                      }}
                      className="w-11 h-11 rounded-2xl bg-[#DDF4FF] border border-[#BAE6FD] text-[#0284C7] flex items-center justify-center active:scale-95"
                      aria-label={`Pronounce ${activeCard.word}`}
                    >
                      <Volume2 className="w-5 h-5" />
                    </button>
                  )}
                </div>

                <div className="text-center py-4 space-y-2">
                  <h2 className="text-3xl sm:text-4xl font-black text-[#0F172A]">{activeCard.word}</h2>
                  <p className="text-sm font-bold text-[#475569]">{activeCard.ipa}</p>

                  {flipped ? (
                    <div className="spring-pop pt-4 space-y-2.5 text-left border-t border-[#E2E8F0] mt-4">
                      <p className="text-sm font-extrabold text-[#0F172A]">{activeCard.meaningEn}</p>
                      <p className="text-sm font-bold text-[#0284C7] font-arabic">{activeCard.meaningAr}</p>
                      <p className="text-xs font-bold text-[#475569] bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3">
                        "{activeCard.example}"
                      </p>
                      <p className="text-xs font-extrabold text-[#64748B]">
                        Collocations: {activeCard.collocations.join(' · ')}
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs font-extrabold text-[#64748B] pt-6 flex items-center justify-center gap-1.5">
                      <RotateCw className="w-3.5 h-3.5" /> Tap card to reveal meaning &amp; collocations
                    </p>
                  )}
                </div>

                <div className="text-center text-[11px] font-extrabold text-[#94A3B8]">
                  Reps: {activeCard.reps} · Ease: {activeCard.easeFactor}
                </div>
              </div>

              {/* Dynamic FSRS Interval Rating Buttons (sourced directly from scheduleSrsCard) */}
              <div className="grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    haptics.error();
                    setFlipped(false);
                    onRateCard(activeCard.id, 'again');
                  }}
                  className="tactile-25d tactile-25d-interactive py-3 px-2 rounded-2xl bg-[#FF4B4B] border-[#EA2B2B] text-white text-xs sm:text-sm font-black num-tabular"
                  style={{ ['--lip-color' as string]: '#DC2626' }}
                >
                  Again · Now
                </button>
                <button
                  type="button"
                  onClick={() => {
                    haptics.tap('medium');
                    setFlipped(false);
                    onRateCard(activeCard.id, 'good');
                  }}
                  className="tactile-25d tactile-25d-interactive py-3 px-2 rounded-2xl bg-[#1CB0F6] border-[#1899D6] text-white text-xs sm:text-sm font-black num-tabular"
                  style={{ ['--lip-color' as string]: '#0284C7' }}
                >
                  Good · +{intervals.good}d
                </button>
                <button
                  type="button"
                  onClick={() => {
                    haptics.success();
                    setFlipped(false);
                    onRateCard(activeCard.id, 'easy');
                  }}
                  className="tactile-25d tactile-25d-interactive py-3 px-2 rounded-2xl bg-[#58CC02] border-[#46A302] text-white text-xs sm:text-sm font-black num-tabular"
                  style={{ ['--lip-color' as string]: '#3F8E02' }}
                >
                  Easy · +{intervals.easy}d
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
