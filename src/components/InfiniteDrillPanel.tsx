import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Loader2,
  Play,
  RotateCcw,
  Volume2,
  X,
} from 'lucide-react';
import { ListeningTrapType } from '../types/ielts';
import {
  AcousticOverride,
  FRESH_ATTEMPTS_FOR_BAND_GATE,
  ListeningAbilityState,
  ProceduralDrillQuestion,
  generateInfiniteSprint,
  getAcousticStressOffset,
  getCalibratedListeningBand,
  readListeningAbility,
  readLruMap,
  recordLruInMeta,
  selectAcousticProfile,
  updateListeningAbility,
} from '../lib/proceduralListening';
import { audioSpriteEngine } from '../lib/audioSpriteEngine';
import { computeLetterDiff, gradeListeningAnswer } from '../lib/listeningGrader';
import { haptics } from '../services/tgServerless';
import { ListeningMapSvg } from './ListeningMapSvg';
import { LessonFinishView, computeDynamicXp, resolvePaceTag } from './LessonFinishView';

interface InfiniteDrillPanelProps {
  unitId: string;
  telegramId: string;
  userMeta?: Record<string, unknown>;
  onRecordTrap?: (trapType: ListeningTrapType, isCorrect: boolean) => void;
  onSprintStateChange?: (patch: {
    ability: ListeningAbilityState;
    metaPatch: Record<string, unknown>;
    xpEarned: number;
    calibratedBand: number | null;
  }) => void;
  onFinishChange?: (finished: boolean) => void;
  onClose: () => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];
const ACOUSTIC_OPTIONS: AcousticOverride[] = ['auto', 'studio', 'phone', 'hall'];

export function InfiniteDrillPanel({
  unitId,
  telegramId,
  userMeta,
  onRecordTrap,
  onSprintStateChange,
  onFinishChange,
  onClose,
}: InfiniteDrillPanelProps) {
  const [sessionIndex, setSessionIndex] = useState<number>(() => {
    const base = readListeningAbility(userMeta).freshAttempts;
    return Math.floor(base / 5) + 1;
  });
  const [acousticOverride, setAcousticOverride] = useState<AcousticOverride>('auto');
  const [ability, setAbility] = useState<ListeningAbilityState>(() =>
    readListeningAbility(userMeta)
  );
  const [stepIdx, setStepIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [gapInput, setGapInput] = useState('');
  const [feedback, setFeedback] = useState<'idle' | 'correct' | 'wrong' | 'warning'>('idle');
  const [feedbackNote, setFeedbackNote] = useState<string | null>(null);
  const [attempts, setAttempts] = useState(0);
  const [firstTryHits, setFirstTryHits] = useState(0);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [playCount, setPlayCount] = useState(0);
  const [finished, setFinished] = useState(false);
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const localMetaRef = useRef<Record<string, unknown>>(userMeta ? { ...userMeta } : {});
  const sprintXpRef = useRef(0);

  const questions: ProceduralDrillQuestion[] = useMemo(
    () =>
      generateInfiniteSprint({
        telegramId,
        unitId,
        sessionIndex,
        count: 5,
        meta: localMetaRef.current,
      }),
    [telegramId, unitId, sessionIndex]
  );

  const currentQ = questions[stepIdx];
  const acoustic = selectAcousticProfile(ability.theta, acousticOverride);

  // Strict AudioContext + RAM cleanup on unmount or visibilitychange(hidden)
  useEffect(() => {
    const onVis = () => {
      if (document.hidden) {
        audioSpriteEngine.dispose();
        setIsPlaying(false);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      audioSpriteEngine.dispose();
    };
  }, []);

  const handlePlay = async () => {
    if (!currentQ) return;
    haptics.tap('light');
    setAudioError(null);
    if (isPlaying) {
      audioSpriteEngine.stop();
      setIsPlaying(false);
      return;
    }
    setIsLoadingAudio(!audioSpriteEngine.isReady());
    try {
      await audioSpriteEngine.playSequence(currentQ.tokens, {
        channel: acoustic.channel,
        noisePreset: acoustic.noisePreset,
        snrDb: acoustic.snrDb,
        playbackRate: acoustic.playbackRate,
        gapScale: acoustic.gapScale,
        onEnded: () => setIsPlaying(false),
      });
      setIsLoadingAudio(false);
      setIsPlaying(true);
      setPlayCount((c) => c + 1);
    } catch {
      setIsLoadingAudio(false);
      setIsPlaying(false);
      setAudioError('Audio could not start. Check silent mode or tap Play again.');
    }
  };

  const canCheck = currentQ
    ? currentQ.inputKind === 'gap_fill'
      ? gapInput.trim().length > 0
      : Boolean(selectedOption)
    : false;
  const answerRevealed = feedback === 'correct' || (feedback === 'wrong' && attempts >= 2);

  const handleCheck = () => {
    if (!currentQ || !canCheck) return;
    audioSpriteEngine.stop();
    setIsPlaying(false);

    const userVal = currentQ.inputKind === 'gap_fill' ? gapInput : selectedOption || '';
    const graded = gradeListeningAnswer(
      {
        type: currentQ.inputKind,
        correctAnswer: currentQ.correctAnswer,
        acceptedAnswers: currentQ.acceptedAnswers,
        gradeKind: currentQ.gradeKind,
        wordLimit: currentQ.wordLimit,
      },
      userVal
    );
    const isRight = graded.matched;

    // Gentle non-penalizing warning (e.g. extra "the" article or word limit)
    if (!isRight && !graded.burnAttempt) {
      haptics.tap('light');
      setFeedback('warning');
      setFeedbackNote(graded.message || null);
      return;
    }

    const isFirstAttempt = attempts === 0;
    const seenMap = readLruMap(localMetaRef.current, 'seenItems');
    const seenCount = seenMap[currentQ.lruKey] ? 1 : 0;

    if (isRight) {
      haptics.success();
      setFeedback('correct');
      setFeedbackNote(null);
      if (isFirstAttempt) {
        setFirstTryHits((h) => h + 1);
        sprintXpRef.current += 6;
        onRecordTrap?.(currentQ.trapType, true);
        const nextAbility = updateListeningAbility(ability, {
          difficultyB: currentQ.difficultyB,
          acousticStress: getAcousticStressOffset(acoustic.channel, acoustic.snrDb),
          isCorrectFirstTry: true,
          seenCount,
          isProceduralFresh: true,
        });
        setAbility(nextAbility);
        localMetaRef.current = {
          ...recordLruInMeta(localMetaRef.current, currentQ.lruKey, currentQ.surnameKey),
          listeningAbility: nextAbility,
        };
      }
    } else {
      haptics.error();
      const nextAtt = attempts + 1;
      setAttempts(nextAtt);
      setFeedback('wrong');
      setFeedbackNote(graded.message || null);
      if (isFirstAttempt) {
        onRecordTrap?.(currentQ.trapType, false);
        const nextAbility = updateListeningAbility(ability, {
          difficultyB: currentQ.difficultyB,
          acousticStress: getAcousticStressOffset(acoustic.channel, acoustic.snrDb),
          isCorrectFirstTry: false,
          seenCount,
          isProceduralFresh: true,
        });
        setAbility(nextAbility);
        localMetaRef.current = {
          ...recordLruInMeta(localMetaRef.current, currentQ.lruKey, currentQ.surnameKey),
          listeningAbility: nextAbility,
        };
      }
    }
  };

  const handleNext = () => {
    audioSpriteEngine.stop();
    setIsPlaying(false);
    setAudioError(null);
    if (stepIdx + 1 < questions.length) {
      setStepIdx((i) => i + 1);
      setSelectedOption(null);
      setGapInput('');
      setFeedback('idle');
      setFeedbackNote(null);
      setAttempts(0);
      setPlayCount(0);
    } else {
      const calibratedBand = getCalibratedListeningBand(ability);
      onSprintStateChange?.({
        ability,
        metaPatch: {
          listeningAbility: ability,
          seenItems: localMetaRef.current.seenItems,
          seenSurnames: localMetaRef.current.seenSurnames,
        },
        xpEarned: sprintXpRef.current,
        calibratedBand,
      });
      setFinished(true);
      onFinishChange?.(true);
    }
  };

  const startNewSprint = () => {
    haptics.tap('light');
    audioSpriteEngine.stop();
    setIsPlaying(false);
    sprintXpRef.current = 0;
    setSessionIndex((s) => s + 1);
    setStepIdx(0);
    setSelectedOption(null);
    setGapInput('');
    setFeedback('idle');
    setFeedbackNote(null);
    setAttempts(0);
    setFirstTryHits(0);
    setPlayCount(0);
    setAudioError(null);
    setFinished(false);
    onFinishChange?.(false);
    setStartedAt(Date.now());
  };

  if (finished) {
    const accuracyPct = Math.round((firstTryHits / Math.max(1, questions.length)) * 100);
    const elapsedSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
    const calibratedBand = getCalibratedListeningBand(ability);
    const xpObj = computeDynamicXp({ accuracyPercent: accuracyPct, examMode: acoustic.channel !== 'studio' });

    return (
      <LessonFinishView
        eyebrow="INFINITE EAR DRILLS"
        title={accuracyPct >= 80 ? 'Sprint Mastered' : 'Sprint Complete'}
        accuracyPercent={accuracyPct}
        hits={firstTryHits}
        total={questions.length}
        elapsedSec={elapsedSec}
        xp={xpObj}
        paceTag={resolvePaceTag(elapsedSec)}
        secondaryMetaLine={
          calibratedBand !== null
            ? `Adaptive Ear Rating: Band ${calibratedBand.toFixed(1)} (${ability.freshAttempts} fresh items)`
            : `Calibrating Ear Rating: ${ability.freshAttempts} / ${FRESH_ATTEMPTS_FOR_BAND_GATE} fresh items`
        }
        primaryCtaLabel="New Sprint (5 fresh)"
        onPrimaryCta={startNewSprint}
        secondaryBtnLabel="Back to Unit"
        onSecondaryBtn={() => {
          audioSpriteEngine.dispose();
          onFinishChange?.(false);
          onClose();
        }}
      />
    );
  }

  if (!currentQ) return null;

  const isSpellingReveal = answerRevealed && currentQ.family === 'spelling_surname';
  const letterDiff = isSpellingReveal ? computeLetterDiff(gapInput, currentQ.correctAnswer) : [];

  return (
    <div className="spring-pop tactile-25d rounded-2xl p-3.5 space-y-3" style={{ ['--lip-color' as string]: '#CBD5E1' }}>
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#0284C7] num-tabular">
            Infinite Drills • {stepIdx + 1} / {questions.length} • {currentQ.focusCue}
          </p>
          <p className="text-[11px] font-semibold text-[#64748B] truncate">
            {acoustic.label}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            audioSpriteEngine.dispose();
            onClose();
          }}
          aria-label="Close infinite drills"
          className="w-7 h-7 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center shrink-0"
        >
          <X className="w-3.5 h-3.5" strokeWidth={2.5} />
        </button>
      </div>

      {/* Floating Liquid Glass Acoustic Switch (small chrome control only!) */}
      <div className="liquid-glass-bar flex items-center gap-1 p-1 rounded-full">
        {ACOUSTIC_OPTIONS.map((modeOpt) => {
          const active = acousticOverride === modeOpt;
          return (
            <button
              key={modeOpt}
              type="button"
              onClick={() => {
                haptics.select();
                setAcousticOverride(modeOpt);
              }}
              className={`relative z-10 flex-1 h-6 rounded-full text-[10px] font-extrabold uppercase tracking-wide transition-colors ${
                active
                  ? 'bg-white text-[#0F172A] shadow-xs border border-slate-200/80'
                  : 'text-[#64748B]'
              }`}
            >
              {modeOpt}
            </button>
          );
        })}
      </div>

      {/* Play Control */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={handlePlay}
          disabled={isLoadingAudio}
          className="btn-3d h-10 px-4 rounded-xl bg-[#1CB0F6] text-white text-xs font-black flex items-center gap-1.5"
          style={{ ['--lip-color' as string]: '#1899D6', ['--lip-height' as string]: '3px' }}
        >
          {isLoadingAudio ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : isPlaying ? (
            <Volume2 className="w-4 h-4" />
          ) : (
            <Play className="w-4 h-4 fill-current" />
          )}
          <span>
            {isLoadingAudio ? 'Loading Audio...' : isPlaying ? 'Stop' : playCount > 0 ? 'Replay Clip' : 'Play Clip'}
          </span>
        </button>

        {playCount > 0 && !isPlaying && (
          <button
            type="button"
            onClick={handlePlay}
            className="h-10 px-3 rounded-xl bg-[#F0F9FF] border border-[#BAE6FD] text-[#0284C7] text-xs font-extrabold flex items-center gap-1"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Again</span>
          </button>
        )}

        <span className="ml-auto text-[10px] font-bold text-[#94A3B8] num-tabular">
          {ability.freshAttempts < FRESH_ATTEMPTS_FOR_BAND_GATE
            ? `Calibrating ${ability.freshAttempts}/${FRESH_ATTEMPTS_FOR_BAND_GATE}`
            : `Level ${ability.theta.toFixed(1)}`}
        </span>
      </div>

      {audioError && (
        <p className="text-[11px] font-bold text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] px-2.5 py-1.5 rounded-xl">
          {audioError}
        </p>
      )}

      {/* Prompt */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[14px] font-black text-[#0F172A] leading-snug">
            {currentQ.prompt}
          </h3>
          {currentQ.wordLimit && (
            <span className="px-2 py-0.5 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] text-[10px] font-black text-[#475569] shrink-0">
              {currentQ.wordLimit}
            </span>
          )}
        </div>

        {/* Unit 7 Interactive Map */}
        {currentQ.inputKind === 'map_pin' && (
          <ListeningMapSvg
            selectedPin={selectedOption}
            correctPin={currentQ.correctAnswer}
            showFeedback={answerRevealed || feedback === 'wrong'}
            disabled={answerRevealed}
            onSelectPin={(pin) => {
              setSelectedOption(pin);
              if (feedback === 'wrong' && attempts < 2) setFeedback('idle');
            }}
          />
        )}

        {/* Gap Fill / Dictated Code Input */}
        {currentQ.inputKind === 'gap_fill' && (
          <input
            type="text"
            value={gapInput}
            disabled={answerRevealed}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            onChange={(e) => {
              setGapInput(e.target.value);
              if ((feedback === 'wrong' || feedback === 'warning') && attempts < 2) {
                setFeedback('idle');
                setFeedbackNote(null);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && canCheck && !answerRevealed) handleCheck();
            }}
            placeholder={currentQ.placeholder || 'Type your answer...'}
            className="w-full px-3.5 py-2.5 rounded-2xl border-2 text-sm font-extrabold text-[#0F172A] bg-white outline-none transition-colors"
            style={{
              borderColor:
                feedback === 'correct'
                  ? '#58CC02'
                  : feedback === 'wrong'
                  ? '#FF4B4B'
                  : '#7DD3FC',
            }}
          />
        )}

        {/* MCQ / Pin Buttons */}
        {currentQ.inputKind !== 'gap_fill' && currentQ.options && (
          <div className={currentQ.inputKind === 'map_pin' ? 'grid grid-cols-4 gap-1.5' : 'grid grid-cols-1 gap-1.5'}>
            {currentQ.options.map((opt, i) => {
              const isPicked = selectedOption === opt;
              const showRight = answerRevealed && opt === currentQ.correctAnswer;
              const showWrong = feedback === 'wrong' && isPicked && opt !== currentQ.correctAnswer;
              const letter = OPTION_LETTERS[i] || String(i + 1);
              return (
                <button
                  key={opt}
                  type="button"
                  disabled={answerRevealed}
                  onClick={() => {
                    haptics.select();
                    setSelectedOption(opt);
                    if (feedback === 'wrong' && attempts < 2) setFeedback('idle');
                  }}
                  className="card-3d card-3d-interactive px-3 py-2 rounded-2xl text-left font-extrabold text-sm flex items-center gap-2"
                  style={{
                    backgroundColor: showRight
                      ? '#E6FBE0'
                      : showWrong
                      ? '#FFDFE0'
                      : isPicked
                      ? '#DDF4FF'
                      : '#FFFFFF',
                    borderColor: showRight
                      ? '#58CC02'
                      : showWrong
                      ? '#FF4B4B'
                      : isPicked
                      ? '#1CB0F6'
                      : '#E5E5E5',
                    borderBottomWidth: '3px',
                    ['--lip-color' as string]: showRight
                      ? '#46A302'
                      : showWrong
                      ? '#EA2B2B'
                      : isPicked
                      ? '#1899D6'
                      : '#D4D4D4',
                  }}
                >
                  {currentQ.inputKind === 'mcq' && (
                    <span
                      className={`w-6 h-6 rounded-lg text-[11px] font-black flex items-center justify-center shrink-0 border ${
                        showRight
                          ? 'bg-[#58CC02] border-[#46A302] text-white'
                          : showWrong
                          ? 'bg-[#FF4B4B] border-[#EA2B2B] text-white'
                          : isPicked
                          ? 'bg-[#1CB0F6] border-[#1899D6] text-white'
                          : 'bg-[#F7F7F7] border-[#E5E5E5] text-[#777777]'
                      }`}
                    >
                      {showRight ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : letter}
                    </span>
                  )}
                  <span className={currentQ.inputKind === 'map_pin' ? 'w-full text-center' : 'flex-1'}>
                    {opt}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Feedback Banner */}
      {feedback !== 'idle' && (
        <div
          className={`spring-pop rounded-2xl border-2 p-3 space-y-1.5 ${
            feedback === 'correct'
              ? 'bg-[#E6FBE0] border-[#58CC02]'
              : feedback === 'warning'
              ? 'bg-[#FFFBEB] border-[#F59E0B]'
              : 'bg-[#FFDFE0] border-[#FF4B4B]'
          }`}
        >
          <p
            className="text-xs font-black flex items-center gap-1.5"
            style={{
              color:
                feedback === 'correct'
                  ? '#2F6F00'
                  : feedback === 'warning'
                  ? '#92400E'
                  : '#B91C1C',
            }}
          >
            {feedback === 'correct' ? (
              <>
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Exact Match!</span>
              </>
            ) : feedback === 'warning' ? (
              <>
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{feedbackNote || 'Check your formatting and try again.'}</span>
              </>
            ) : answerRevealed ? (
              <>
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>Answer: {currentQ.correctAnswer}</span>
              </>
            ) : (
              <>
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{feedbackNote || `Try once more — ${currentQ.hint}`}</span>
              </>
            )}
          </p>

          {answerRevealed && (
            <>
              <p className="text-[11px] font-bold text-[#334155] leading-snug">
                {currentQ.explanation}
              </p>
              {isSpellingReveal && letterDiff.length > 0 && (
                <div className="inline-flex flex-wrap gap-[1px] px-2 py-1 rounded-lg bg-white border border-black/5 text-xs font-black tracking-wide">
                  {letterDiff.map((d, i) => (
                    <span
                      key={i}
                      className={
                        d.matched
                          ? 'text-[#059669]'
                          : 'text-[#E11D48] underline decoration-[#FB7185] decoration-2'
                      }
                    >
                      {d.char}
                    </span>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Action Footer */}
      {answerRevealed ? (
        <button
          type="button"
          onClick={handleNext}
          className="btn-3d w-full py-2.5 rounded-xl bg-[#58CC02] text-white text-sm font-black"
          style={{ ['--lip-color' as string]: '#46A302', ['--lip-height' as string]: '3px' }}
        >
          {stepIdx + 1 < questions.length ? 'Next Drill' : 'Finish Sprint'}
        </button>
      ) : feedback === 'wrong' ? (
        <button
          type="button"
          onClick={() => {
            haptics.tap('light');
            setFeedback('idle');
            setSelectedOption(null);
            setGapInput('');
          }}
          className="btn-3d w-full py-2.5 rounded-xl bg-[#1CB0F6] text-white text-sm font-black"
          style={{ ['--lip-color' as string]: '#1899D6', ['--lip-height' as string]: '3px' }}
        >
          Try Again
        </button>
      ) : (
        <button
          type="button"
          disabled={!canCheck}
          onClick={handleCheck}
          className={`btn-3d w-full py-2.5 rounded-xl text-sm font-black ${
            canCheck ? 'bg-[#1CB0F6] text-white' : 'bg-[#E5E5E5] text-[#AFAFAF] cursor-not-allowed'
          }`}
          style={{
            ['--lip-color' as string]: canCheck ? '#1899D6' : '#D4D4D4',
            ['--lip-height' as string]: '3px',
          }}
        >
          Check Answer
        </button>
      )}
    </div>
  );
}
