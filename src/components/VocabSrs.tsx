import React, { useState } from 'react';
import { CheckCircle2, RotateCw, Volume2 } from 'lucide-react';
import { SrsCard } from '../types/ielts';
import { haptics, speakText } from '../services/tgServerless';

interface VocabSrsProps {
  cards: SrsCard[];
  onRateCard: (cardId: string, rating: 'again' | 'good' | 'easy') => void;
}

export function VocabSrs({ cards, onRateCard }: VocabSrsProps) {
  const [flipped, setFlipped] = useState(false);

  const now = Date.now();
  const dueCards = cards.filter((c) => c.dueAt <= now);
  const activeCard = dueCards[0] || cards[0];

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

      {dueCards.length === 0 && (
        <div
          className="card-3d rounded-3xl bg-[#E6FBE0] border-[#58CC02] p-5 flex items-center gap-3"
          style={{ ['--lip-color' as string]: '#46A302' }}
        >
          <CheckCircle2 className="w-8 h-8 text-[#46A302] shrink-0" />
          <div>
            <h2 className="text-base font-black text-[#3C3C3C]">All Due Cards Reviewed!</h2>
            <p className="text-xs font-bold text-[#555555]">
              Spaced intervals synced. Practice any card below anytime to reinforce memory.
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
            className="card-3d card-3d-interactive rounded-[26px] bg-white p-6 sm:p-8 min-h-[280px] flex flex-col justify-between cursor-pointer"
            style={{
              ['--lip-color' as string]: flipped ? '#1899D6' : '#D4D4D4',
              borderColor: flipped ? '#1CB0F6' : '#E5E5E5',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="eyebrow-track text-[#1899D6]">
                {activeCard.bandLevel} · INTERVAL {activeCard.intervalDays}D
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  haptics.tap('light');
                  speakText(`${activeCard.word}. ${activeCard.example}`, 'en-GB');
                }}
                className="w-11 h-11 rounded-2xl bg-[#DDF4FF] text-[#1899D6] flex items-center justify-center active:scale-95"
                aria-label={`Pronounce ${activeCard.word}`}
              >
                <Volume2 className="w-5 h-5" />
              </button>
            </div>

            <div className="text-center py-4 space-y-2">
              <h2 className="text-3xl sm:text-4xl font-black text-[#3C3C3C]">{activeCard.word}</h2>
              <p className="text-sm font-bold text-[#777777]">{activeCard.ipa}</p>

              {flipped ? (
                <div className="spring-pop pt-4 space-y-2.5 text-left border-t-2 border-[#EFEFEF] mt-4">
                  <p className="text-sm font-extrabold text-[#3C3C3C]">{activeCard.meaningEn}</p>
                  <p className="text-sm font-bold text-[#1899D6] font-arabic">{activeCard.meaningAr}</p>
                  <p className="text-xs font-bold text-[#555555] bg-[#F7F7F7] rounded-xl p-3">
                    "{activeCard.example}"
                  </p>
                  <p className="text-xs font-extrabold text-[#777777]">
                    Collocations: {activeCard.collocations.join(' · ')}
                  </p>
                </div>
              ) : (
                <p className="text-xs font-extrabold text-[#777777] pt-6 flex items-center justify-center gap-1.5">
                  <RotateCw className="w-3.5 h-3.5" /> Tap card to reveal meaning & collocations
                </p>
              )}
            </div>

            <div className="text-center text-[11px] font-extrabold text-[#AFAFAF]">
              Reps: {activeCard.reps} · Ease: {activeCard.easeFactor}
            </div>
          </div>

          {/* FSRS Rating Buttons */}
          <div className="grid grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => {
                haptics.error();
                setFlipped(false);
                onRateCard(activeCard.id, 'again');
              }}
              className="btn-3d py-3 px-3 rounded-2xl bg-[#FF4B4B] text-white text-xs sm:text-sm font-black"
              style={{ ['--lip-color' as string]: '#EA2B2B' }}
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
              className="btn-3d py-3 px-3 rounded-2xl bg-[#1CB0F6] text-white text-xs sm:text-sm font-black"
              style={{ ['--lip-color' as string]: '#1899D6' }}
            >
              Good · +2d
            </button>
            <button
              type="button"
              onClick={() => {
                haptics.success();
                setFlipped(false);
                onRateCard(activeCard.id, 'easy');
              }}
              className="btn-3d py-3 px-3 rounded-2xl bg-[#58CC02] text-white text-xs sm:text-sm font-black"
              style={{ ['--lip-color' as string]: '#46A302' }}
            >
              Easy · +5d
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
