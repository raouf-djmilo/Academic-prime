// Isolated Lazy Cartridge: arch-ping (Revision 19B)
// Loaded strictly on demand in its own Vite chunk when user launches Test/Play.
import React, { useMemo, useRef, useState } from 'react';
import { Check, Timer, X } from 'lucide-react';
import { createSeededRng, seededShuffle } from '../../core/seededRng';
import type { GameCartridgeProps } from '../../core/types';
import { haptics } from '../../../services/tgServerless';

interface PingQuestion {
  lemma: string;
  prompt: string;
  options: string[];
  answer: string;
}

const QUESTION_POOL: PingQuestion[] = [
  {
    lemma: 'alleviate',
    prompt: 'Best Band 8 verb meaning "to reduce severity of congestion or stress":',
    options: ['alleviate', 'aggravate', 'postpone', 'abandon'],
    answer: 'alleviate',
  },
  {
    lemma: 'mitigate',
    prompt: 'Select the precise collocation verb for "environmental risks":',
    options: ['mitigate', 'expand', 'ignore', 'decorate'],
    answer: 'mitigate',
  },
  {
    lemma: 'ubiquitous',
    prompt: 'Formal adjective meaning "present everywhere at once":',
    options: ['ubiquitous', 'scarce', 'fragile', 'obscure'],
    answer: 'ubiquitous',
  },
  {
    lemma: 'substantial',
    prompt: 'Task 1 upgrade for "a very big increase":',
    options: ['substantial', 'minor', 'negligible', 'hesitant'],
    answer: 'substantial',
  },
  {
    lemma: 'consequently',
    prompt: 'Cohesive device that signals a direct logical result:',
    options: ['consequently', 'whereas', 'despite', 'initially'],
    answer: 'consequently',
  },
  {
    lemma: 'viable',
    prompt: 'Academic adjective meaning "practical and capable of succeeding":',
    options: ['viable', 'obsolete', 'arbitrary', 'rigid'],
    answer: 'viable',
  },
];

export function ArchPingCartridge({ sdk }: GameCartridgeProps) {
  const questions = useMemo(() => {
    const rng = createSeededRng(sdk.room.seed);
    return seededShuffle(QUESTION_POOL, rng)
      .slice(0, 4)
      .map((q) => ({ ...q, options: seededShuffle(q.options, rng) }));
  }, [sdk.room.seed]);

  const startedAtRef = useRef<number>(Date.now());
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [correctCount, setCorrectCount] = useState(0);
  const [missedWords, setMissedWords] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const current = questions[index];
  const isLast = index === questions.length - 1;

  const handlePick = async (option: string) => {
    if (selected || submitting) return;
    setSelected(option);
    const isCorrect = option === current.answer;
    const nextCorrect = isCorrect ? correctCount + 1 : correctCount;
    const nextMissed = isCorrect ? missedWords : [...missedWords, current.lemma];

    if (isCorrect) {
      haptics.success();
      sdk.audio.playTone(660, 90);
      setCorrectCount(nextCorrect);
    } else {
      haptics.error();
      sdk.audio.playTone(220, 130);
      setMissedWords(nextMissed);
    }

    window.setTimeout(async () => {
      if (isLast) {
        setSubmitting(true);
        const timeMs = Math.max(500, Date.now() - startedAtRef.current);
        const accuracyPct = Math.round((nextCorrect / questions.length) * 100);
        const speedBonus = Math.max(0, Math.round((25000 - timeMs) / 500));
        await sdk.onComplete({
          score: nextCorrect * 100 + speedBonus,
          timeMs,
          accuracyPct,
          missedWords: nextMissed,
          soloMode: sdk.room.participants.length <= 1,
          details: { rounds: questions.length, correct: nextCorrect, seed: sdk.room.seed },
        });
      } else {
        setIndex((n) => n + 1);
        setSelected(null);
      }
    }, 480);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 text-xs font-extrabold text-[#475569]">
        <span className="num-tabular">
          Question {index + 1} of {questions.length}
        </span>
        <span className="inline-flex items-center gap-1 num-tabular text-[#0284C7]">
          <Timer className="w-3.5 h-3.5" />
          Matched Round
        </span>
      </div>

      <div className="h-2 rounded-full bg-[#E2E8F0] overflow-hidden">
        <div
          className="h-full rounded-full bg-[#0EA5E9] transition-all duration-300"
          style={{ width: `${((index + (selected ? 1 : 0)) / questions.length) * 100}%` }}
        />
      </div>

      <div className="tactile-25d rounded-3xl bg-white p-5 space-y-4">
        <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#0284C7]">
          Quick Vocab Sprint
        </p>
        <h2 className="text-lg font-black text-[#0F172A] leading-snug">{current.prompt}</h2>
        <div className="grid grid-cols-1 gap-2.5">
          {current.options.map((opt) => {
            const isPicked = selected === opt;
            const isRight = opt === current.answer;
            const style = selected
              ? isRight
                ? { bg: '#DCFCE7', border: '#22C55E', lip: '#16A34A', ink: '#166534' }
                : isPicked
                ? { bg: '#FEE2E2', border: '#EF4444', lip: '#DC2626', ink: '#991B1B' }
                : { bg: '#FFFFFF', border: '#E2E8F0', lip: '#CBD5E1', ink: '#64748B' }
              : { bg: '#FFFFFF', border: '#E2E8F0', lip: '#CBD5E1', ink: '#0F172A' };

            return (
              <button
                key={opt}
                type="button"
                disabled={Boolean(selected) || submitting}
                onClick={() => handlePick(opt)}
                className="tactile-25d tactile-25d-interactive rounded-2xl px-4 py-3 text-left flex items-center justify-between gap-2 font-black text-sm"
                style={{
                  backgroundColor: style.bg,
                  borderColor: style.border,
                  color: style.ink,
                  ['--lip-color' as string]: style.lip,
                }}
              >
                <span>{opt}</span>
                {selected && isRight && <Check className="w-4 h-4 shrink-0" strokeWidth={2.8} />}
                {selected && isPicked && !isRight && <X className="w-4 h-4 shrink-0" strokeWidth={2.8} />}
              </button>
            );
          })}
        </div>
      </div>

      {submitting && (
        <p className="text-center text-xs font-extrabold text-[#64748B]">
          Saving your score...
        </p>
      )}
    </div>
  );
}
