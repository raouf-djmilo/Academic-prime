import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Pause, Play, RotateCcw, X } from 'lucide-react';
import { BlindDictationItem } from '../types/ielts';
import { haptics, speakText } from '../services/tgServerless';
import { isWordMatch, normalizeSpellingToken } from '../lib/spellingNormalize';
import { DictationType3D } from './Icons3D';
import { LessonFinishView, computeDynamicXp, resolvePaceTag } from './LessonFinishView';

interface BlindDictationPanelProps {
  audioUrl?: string;
  accentLang: 'en-GB' | 'en-AU' | 'en-US';
  transcript: { speaker: string; line: string }[];
  segments: { start: number; end: number }[];
  items: BlindDictationItem[];
  onClose: () => void;
  onFinishChange?: (finished: boolean) => void;
  onComplete?: (hits: number, total: number) => void;
}

interface ParsedToken {
  raw: string;
  clean: string;
  prefix: string;
  suffix: string;
  maskIdx: number; // -1 if visible, >= 0 if masked input
}

function tokenizeWithMasks(line: string, maskedWords: string[]): { tokens: ParsedToken[]; targets: string[] } {
  const targetsLower = maskedWords.map((w) => w.toLowerCase());
  const used = new Set<number>();
  const targets: string[] = [];

  const rawTokens = line.split(/\s+/);
  const tokens: ParsedToken[] = rawTokens.map((raw) => {
    const match = raw.match(/^([^A-Za-z0-9'-]*)([A-Za-z0-9'-]+)([^A-Za-z0-9'-]*)$/);
    if (!match) {
      return { raw, clean: '', prefix: raw, suffix: '', maskIdx: -1 };
    }
    const [, prefix, clean, suffix] = match;
    const lower = clean.toLowerCase();
    const foundIdx = targetsLower.findIndex((t, idx) => t === lower && !used.has(idx));
    if (foundIdx !== -1) {
      used.add(foundIdx);
      const maskIdx = targets.length;
      targets.push(clean);
      return { raw, clean, prefix, suffix, maskIdx };
    }
    return { raw, clean, prefix, suffix, maskIdx: -1 };
  });

  return { tokens, targets };
}

function renderLetterDiff(guess: string, target: string) {
  const g = normalizeSpellingToken(guess);
  const maxLen = Math.max(g.length, target.length);
  return (
    <span className="inline-flex flex-wrap items-center gap-[1px] font-black tracking-wide">
      {Array.from({ length: maxLen }).map((_, i) => {
        const tc = target[i] || '';
        const gc = g[i] || '';
        const match = Boolean(tc) && gc.toLowerCase() === tc.toLowerCase();
        return (
          <span
            key={i}
            className={
              match
                ? 'text-[#059669]'
                : 'text-[#E11D48] underline decoration-[#FB7185] decoration-2'
            }
          >
            {tc || gc}
          </span>
        );
      })}
    </span>
  );
}

export function BlindDictationPanel({
  audioUrl,
  accentLang,
  transcript,
  segments,
  items,
  onClose,
  onFinishChange,
  onComplete,
}: BlindDictationPanelProps) {
  const startedAtRef = useRef(Date.now());
  const [dictationFinished, setDictationFinished] = useState(false);
  const [itemIdx, setItemIdx] = useState(0);
  const [guesses, setGuesses] = useState<string[]>([]);
  const [checked, setChecked] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<0.8 | 1.0>(1.0);
  const [totalHits, setTotalHits] = useState(0);
  const [totalBlanks, setTotalBlanks] = useState(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const stopPollRef = useRef<number | null>(null);
  const lastSeekAtRef = useRef<number>(0);

  const currentItem = items[itemIdx];
  const turn = currentItem ? transcript[currentItem.turnIdx] : undefined;
  const seg = currentItem ? segments[currentItem.turnIdx] : undefined;

  const parsed = useMemo(() => {
    if (!turn || !currentItem) return { tokens: [], targets: [] };
    return tokenizeWithMasks(turn.line, currentItem.maskedWords);
  }, [turn, currentItem]);

  useEffect(() => {
    setGuesses(Array(parsed.targets.length).fill(''));
    setChecked(false);
  }, [itemIdx, parsed.targets.length]);

  const stopPlayback = () => {
    if (stopPollRef.current !== null) {
      window.clearInterval(stopPollRef.current);
      stopPollRef.current = null;
    }
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
    window.speechSynthesis?.cancel();
    setIsPlaying(false);
  };

  useEffect(() => {
    const onVis = () => {
      if (document.hidden) stopPlayback();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      stopPlayback();
      if (audioRef.current) {
        audioRef.current.src = '';
        audioRef.current = null;
      }
    };
  }, []);

  const playSlice = async (nextSpeed = speed) => {
    if (!turn) return;
    stopPlayback();
    haptics.tap('light');

    if (audioUrl && seg && seg.end > seg.start) {
      try {
        if (!audioRef.current) {
          const audio = new Audio(audioUrl);
          audio.preload = 'none';
          audio.setAttribute('playsinline', 'true');
          audioRef.current = audio;
        }
        const audio = audioRef.current;
        const now = Date.now();
        if (now - lastSeekAtRef.current < 250) return;
        lastSeekAtRef.current = now;
        audio.playbackRate = nextSpeed;
        audio.currentTime = Math.max(0, seg.start);
        setIsPlaying(true);

        stopPollRef.current = window.setInterval(() => {
          if (!audioRef.current || audioRef.current.paused || document.hidden) {
            stopPlayback();
            return;
          }
          if (audioRef.current.currentTime >= seg.end - 0.04) {
            stopPlayback();
          }
        }, 120);

        await audio.play();
        return;
      } catch {
        stopPlayback();
      }
    }

    setIsPlaying(true);
    await speakText(turn.line, accentLang, nextSpeed);
    setIsPlaying(false);
  };

  if (!currentItem || !turn) return null;

  const allFilled = parsed.targets.length > 0 && guesses.every((g) => g.trim().length > 0);
  const matchResults = parsed.targets.map((t, i) => isWordMatch(guesses[i] || '', t));
  const currentHits = matchResults.reduce((sum, r) => sum + (r.matched ? 1 : 0), 0);

  const handleCheck = () => {
    if (!allFilled) return;
    setChecked(true);
    if (currentHits === parsed.targets.length) haptics.success();
    else haptics.error();
    setTotalHits((h) => h + currentHits);
    setTotalBlanks((b) => b + parsed.targets.length);
  };

  const handleNext = () => {
    stopPlayback();
    if (itemIdx + 1 < items.length) {
      setItemIdx((i) => i + 1);
    } else {
      onComplete?.(totalHits, totalBlanks);
      setDictationFinished(true);
      onFinishChange?.(true);
    }
  };

  if (dictationFinished) {
    const acc = totalBlanks > 0 ? Math.round((totalHits / totalBlanks) * 100) : 0;
    const elapsed = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
    const xpObj = computeDynamicXp({ accuracyPercent: acc });
    return (
      <LessonFinishView
        eyebrow="BLIND DICTATION"
        title={acc >= 90 ? 'Dictation Mastered' : 'Dictation Complete'}
        accuracyPercent={acc}
        hits={totalHits}
        total={Math.max(1, totalBlanks)}
        elapsedSec={elapsed}
        xp={xpObj}
        paceTag={resolvePaceTag(elapsed)}
        primaryCtaLabel="Back to Unit"
        onPrimaryCta={() => {
          onFinishChange?.(false);
          onClose();
        }}
        secondaryBtnLabel="Practice Again"
        onSecondaryBtn={() => {
          startedAtRef.current = Date.now();
          setItemIdx(0);
          setTotalHits(0);
          setTotalBlanks(0);
          setDictationFinished(false);
          onFinishChange?.(false);
        }}
      />
    );
  }

  return (
    <div className="spring-pop rounded-2xl bg-white border-2 border-[#E2E8F0] p-3.5 space-y-3">
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <DictationType3D size={28} />
          <div className="min-w-0">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#0284C7]">
              Blind Dictation • {itemIdx + 1} / {items.length}
            </p>
            {currentItem.hint && (
              <p className="text-[11px] font-semibold text-[#64748B] truncate">
                Focus: {currentItem.hint}
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            stopPlayback();
            onClose();
          }}
          aria-label="Close blind dictation"
          className="w-7 h-7 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center shrink-0"
        >
          <X className="w-3.5 h-3.5" strokeWidth={2.5} />
        </button>
      </div>

      {/* Turn Audio Controls */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => (isPlaying ? stopPlayback() : playSlice(speed))}
          className="btn-3d h-9 px-3.5 rounded-xl bg-[#1CB0F6] text-white text-xs font-black flex items-center gap-1.5"
          style={{ ['--lip-color' as string]: '#1899D6', ['--lip-height' as string]: '3px' }}
        >
          {isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
          <span>{isPlaying ? 'Stop' : 'Play Turn'}</span>
        </button>

        <button
          type="button"
          onClick={() => playSlice(speed)}
          className="h-9 px-2.5 rounded-xl bg-[#F0F9FF] border border-[#BAE6FD] text-[#0284C7] text-xs font-extrabold flex items-center gap-1"
          title="Replay turn"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Replay</span>
        </button>

        <button
          type="button"
          onClick={() => {
            const next = speed === 1.0 ? 0.8 : 1.0;
            setSpeed(next);
            if (isPlaying) playSlice(next);
          }}
          className="h-9 px-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 text-xs font-black num-tabular ml-auto"
        >
          {speed}x
        </button>
      </div>

      {/* Masked Sentence */}
      <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] p-3 text-[13px] font-semibold text-[#1E293B] leading-8">
        <span className="inline-block mr-1.5 px-1.5 py-0.5 rounded bg-[#E0F2FE] text-[#0284C7] text-[10px] font-black leading-none align-middle">
          {turn.speaker}
        </span>
        {parsed.tokens.map((tok, i) => {
          if (tok.maskIdx === -1) {
            return <span key={i}>{tok.raw} </span>;
          }
          const val = guesses[tok.maskIdx] || '';
          const target = parsed.targets[tok.maskIdx] || '';
          const res = matchResults[tok.maskIdx] || { matched: false, viaVariant: false };
          return (
            <span key={i} className="inline-flex items-baseline mr-1">
              {tok.prefix && <span>{tok.prefix}</span>}
              {!checked ? (
                <input
                  type="text"
                  value={val}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  onChange={(e) => {
                    const next = [...guesses];
                    next[tok.maskIdx] = e.target.value;
                    setGuesses(next);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && allFilled) handleCheck();
                  }}
                  placeholder={`word ${tok.maskIdx + 1}`}
                  style={{ width: `${Math.max(76, target.length * 10 + 18)}px` }}
                  className="mx-0.5 h-7 px-2 rounded-lg bg-white border-2 border-[#7DD3FC] focus:border-[#0284C7] outline-none text-xs font-extrabold text-[#0F172A] text-center"
                />
              ) : (
                <span
                  className={`mx-0.5 px-1.5 py-0.5 rounded-lg border text-xs inline-flex items-center gap-1 ${
                    res.matched
                      ? 'correct-pop bg-[#ECFDF5] border-[#6EE7B7] text-[#059669]'
                      : 'bg-[#FFF1F2] border-[#FDA4AF]'
                  }`}
                >
                  {res.matched ? (
                    <>
                      <Check className="w-3 h-3 stroke-[3]" />
                      <span className="font-black">{target}</span>
                      {res.viaVariant && (
                        <span className="text-[9px] font-bold text-[#047857] opacity-80">
                          (UK/US ok)
                        </span>
                      )}
                    </>
                  ) : (
                    renderLetterDiff(val, target)
                  )}
                </span>
              )}
              {tok.suffix && <span>{tok.suffix}</span>}
            </span>
          );
        })}
      </div>

      {/* Action */}
      {!checked ? (
        <button
          type="button"
          disabled={!allFilled}
          onClick={handleCheck}
          className={`btn-3d w-full py-2.5 rounded-xl text-xs font-black ${
            allFilled ? 'bg-[#1CB0F6] text-white' : 'bg-[#E5E5E5] text-[#AFAFAF] cursor-not-allowed'
          }`}
          style={{
            ['--lip-color' as string]: allFilled ? '#1899D6' : '#D4D4D4',
            ['--lip-height' as string]: '3px',
          }}
        >
          Check Spelling
        </button>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => playSlice(speed)}
            className="btn-3d w-full py-2.5 rounded-xl bg-[#F0F9FF] border border-[#BAE6FD] text-[#0284C7] text-xs font-black flex items-center justify-center gap-1"
            style={{ ['--lip-color' as string]: '#7DD3FC', ['--lip-height' as string]: '3px' }}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Replay Line</span>
          </button>
          <button
            type="button"
            onClick={handleNext}
            className="btn-3d w-full py-2.5 rounded-xl bg-[#58CC02] text-white text-xs font-black"
            style={{ ['--lip-color' as string]: '#46A302', ['--lip-height' as string]: '3px' }}
          >
            {itemIdx + 1 < items.length ? 'Next Turn' : 'Finish'}
          </button>
        </div>
      )}
    </div>
  );
}
