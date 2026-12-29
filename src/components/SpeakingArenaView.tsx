// Modular 3-Step IELTS Speaking Arena (Revision 15).
// - Step 1: Structure & Upgrade (4-choice MCQ, honest 2-step check)
// - Step 2: Target Lexis (Tier-1 neural audio via WordTapPopover) + Band 7.5-8.0 Model
//   playable via lazy examiner_u{1..12}.mp3 (zero speechSynthesis!)
// - Step 3: Real Mic Arena + Part 2 1:00 Prep Timer + GPU-safe scaleY waveform bars
//   + honest VAD fluency metrics (activeSpeechSec, longPauseCount, volume, Est. Pace)
//   + Play back my voice + 3 honest 1-tap self-check toggles
// - ZERO Simulate mic in production UI; ZERO Unicode emojis; solid Duolingo 2.5D cards.

import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Loader2,
  Mic,
  Play,
  Square,
  Volume2,
} from 'lucide-react';
import type { SrsCard, UnitModule } from '../types/ielts';
import { SPEAKING_PACKS, SpeakingTrapType } from '../data/speakingPacks';
import {
  SpeakingAcousticMetrics,
  analyzeAcousticFrames,
  isLikelyOffTopicGreeting,
} from '../lib/speakingAcousticEngine';
import { examinerAudioPlayer } from '../lib/examinerAudioPlayer';
import { guideAudioPlayer } from '../lib/guideAudioPlayer';
import { getActiveUserPrefs } from '../lib/userPrefs';
import { isPlausibleEnglishWord } from '../lib/listeningGrader';
import { createMulberry32, hashSeedString, seededShuffle } from '../lib/proceduralListening';
import { LexiconEntry, lookupLexiconEntry } from '../lib/lexiconEngine';
import { getCachedLexicon, loadIeltsLexicon } from '../lib/lexiconLoader';
import { ActiveWordTap, WordTapPopover } from './WordTapPopover';
import { haptics } from '../services/tgServerless';

interface SpeakingArenaViewProps {
  unit: UnitModule;
  telegramId: string;
  srsCards?: SrsCard[];
  onSaveToSrs?: (entry: UnitModule['guidebookVocab'][number]) => void;
  onRecordSpeakingTrap?: (trapType: SpeakingTrapType, isCorrect: boolean) => void;
  onProgressChange?: (pct: number) => void;
  onFinish: (result: {
    scorePercent: number;
    hits: number;
    totalSteps: number;
    activeSpeechSec: number;
    statusLabel: string;
    isSelfChecked: boolean;
  }) => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];
const BAR_COUNT = 22;

/** Isolated Part 2 1-minute Prep Countdown (prevents re-rendering parent every second). */
const Part2PrepCard = memo(function Part2PrepCard({
  onSkip,
}: {
  onSkip: () => void;
}) {
  const [secLeft, setSecLeft] = useState(60);
  const [notes, setNotes] = useState('');

  useEffect(() => {
    const id = window.setInterval(() => {
      if (!document.hidden) {
        setSecLeft((s) => (s > 0 ? s - 1 : 0));
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const mm = String(Math.floor(secLeft / 60)).padStart(2, '0');
  const ss = String(secLeft % 60).padStart(2, '0');

  return (
    <div
      className="tactile-25d rounded-2xl p-3 space-y-2"
      style={{ backgroundColor: '#FFFBEB', borderColor: '#FDE68A', ['--lip-color' as string]: '#FCD34D' }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10.5px] font-black uppercase tracking-wider text-[#92400E] num-tabular">
          Part 2 Prep • {mm}:{ss}
        </span>
        <button
          type="button"
          onClick={onSkip}
          className="liquid-glass-bar h-6 px-2.5 text-[10px] font-black text-[#92400E]"
        >
          <span className="relative z-10">{secLeft === 0 ? 'Start Speaking' : 'Skip Prep'}</span>
        </button>
      </div>
      <textarea
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        rows={2}
        placeholder="Jot quick bullet keywords (who, where, why)..."
        className="w-full rounded-xl bg-white border border-[#FDE68A] p-2 text-xs font-semibold text-[#0F172A] focus:outline-none focus:border-[#F59E0B]"
      />
    </div>
  );
});

export function SpeakingArenaView({
  unit,
  telegramId,
  srsCards = [],
  onSaveToSrs,
  onRecordSpeakingTrap,
  onProgressChange,
  onFinish,
}: SpeakingArenaViewProps) {
  const pack = SPEAKING_PACKS[unit.id] || SPEAKING_PACKS['unit-1'];

  // 0 = Step 1 Structure MCQ, 1 = Step 2 Lexis + Model, 2 = Step 3 Recording Arena
  const [stage, setStage] = useState<0 | 1 | 2>(0);
  const [firstTryStep1, setFirstTryStep1] = useState(false);

  // Step 1 MCQ
  const [pickedOpt, setPickedOpt] = useState<string | null>(null);
  const [attempts, setAttempts] = useState(0);
  const [mcqFeedback, setMcqFeedback] = useState<'idle' | 'correct' | 'wrong'>('idle');
  const [shakeCard, setShakeCard] = useState(false);

  // Audio playback state (examiner prompt & model)
  const [playInfo, setPlayInfo] = useState<{ key: string | null; status: 'idle' | 'loading' | 'playing' }>({
    key: null,
    status: 'idle',
  });
  const [modelSpeed, setModelSpeed] = useState<0.85 | 1.0>(() => getActiveUserPrefs().audioSpeed);

  // Lexicon for clickable Step 2 chips
  const [lexicon, setLexicon] = useState<Record<string, LexiconEntry> | null>(() => getCachedLexicon());
  const [activeTap, setActiveTap] = useState<ActiveWordTap | null>(null);

  // Step 3 Real Recording state
  const [showPrep, setShowPrep] = useState(pack.part === 'Part 2');
  const [isRecording, setIsRecording] = useState(false);
  const [micDenied, setMicDenied] = useState(false);
  const [typedFallback, setTypedFallback] = useState('');
  const [recordElapsedSec, setRecordElapsedSec] = useState(0);
  const [metrics, setMetrics] = useState<SpeakingAcousticMetrics | null>(null);
  const [recordedBlobUrl, setRecordedBlobUrl] = useState<string | null>(null);
  const [isPlayingSelf, setIsPlayingSelf] = useState(false);
  const [offTopicWarning, setOffTopicWarning] = useState(false);
  const [selfChecks, setSelfChecks] = useState<[boolean, boolean, boolean]>([false, false, false]);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const timerRef = useRef<number | null>(null);
  const recTimerRef = useRef<number | null>(null);
  const rmsFramesRef = useRef<number[]>([]);
  const barRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const liveTranscriptRef = useRef('');
  const selfAudioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);

  blobUrlRef.current = recordedBlobUrl;

  const shuffledOptions = useMemo(() => {
    const rng = createMulberry32(hashSeedString(`${telegramId}:${pack.unitId}:${pack.step1_upgrade.id}`));
    return seededShuffle(pack.step1_upgrade.options, rng);
  }, [telegramId, pack.unitId, pack.step1_upgrade]);

  useEffect(() => {
    const unsub = examinerAudioPlayer.subscribe(setPlayInfo);
    if (!lexicon) {
      loadIeltsLexicon().then(setLexicon).catch(() => {});
    }
    const onVis = () => {
      if (document.hidden) {
        examinerAudioPlayer.stop();
        stopRecording();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      unsub();
      document.removeEventListener('visibilitychange', onVis);
      examinerAudioPlayer.dispose();
      stopRecording();
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };
  }, []);

  const typedWords = typedFallback.trim().split(/\s+/).filter(Boolean);
  const typedPlausible =
    typedWords.filter((w) => isPlausibleEnglishWord(w.replace(/[^A-Za-z]/g, ''))).length /
      Math.max(1, typedWords.length) >=
    0.72;
  const typedWordsValid = typedWords.length >= 18 && typedPlausible;

  const requiredActiveSec = pack.minActiveSec;
  const voiceAccepted = metrics !== null && metrics.activeSpeechSec >= requiredActiveSec;
  const hasValidAttempt = (voiceAccepted && !offTopicWarning) || typedWordsValid;

  useEffect(() => {
    if (!onProgressChange) return;
    if (stage === 0) onProgressChange(mcqFeedback === 'correct' ? 33 : 16);
    else if (stage === 1) onProgressChange(62);
    else onProgressChange(hasValidAttempt ? 85 : metrics ? 80 : 76);
  }, [stage, mcqFeedback, hasValidAttempt, metrics]);

  useEffect(() => {
    if (playInfo.status !== 'idle' && selfAudioRef.current && !selfAudioRef.current.paused) {
      selfAudioRef.current.pause();
      setIsPlayingSelf(false);
    }
  }, [playInfo.status]);

  const stopRecording = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recTimerRef.current !== null) {
      window.clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    } else if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    // Reset flat waveform bars
    barRefs.current.forEach((el) => {
      if (el) el.style.transform = 'scaleY(0.18)';
    });

    const frames = rmsFramesRef.current;
    if (frames.length >= 10) {
      const m = analyzeAcousticFrames(frames, 0.1, pack.minActiveSec);
      setMetrics(m);
      setOffTopicWarning(
        isLikelyOffTopicGreeting(liveTranscriptRef.current, pack.contentKeywords)
      );
      if (m.weakestTrap) {
        onRecordSpeakingTrap?.(m.weakestTrap, false);
      } else {
        onRecordSpeakingTrap?.('too_short', true);
      }
    }
    setIsRecording(false);
  };

  const startRecording = async () => {
    examinerAudioPlayer.stop();
    guideAudioPlayer.stop();
    if (selfAudioRef.current && !selfAudioRef.current.paused) {
      selfAudioRef.current.pause();
      setIsPlayingSelf(false);
    }
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    setRecordedBlobUrl(null);
    setMetrics(null);
    setOffTopicWarning(false);
    setMicDenied(false);
    setRecordElapsedSec(0);
    setSelfChecks([false, false, false]);
    rmsFramesRef.current = [];
    liveTranscriptRef.current = '';

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setMicDenied(true);
      return;
    }

    try {
      haptics.tap('medium');
      window.dispatchEvent(new Event('pa_podcast_pause'));
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const mimeOptions = ['audio/mp4', 'audio/aac', 'audio/webm;codecs=opus', 'audio/webm'];
      const mime =
        typeof MediaRecorder.isTypeSupported === 'function'
          ? mimeOptions.find((m) => MediaRecorder.isTypeSupported(m)) || ''
          : '';
      const recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime })
        : new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: recorder.mimeType || mime || 'audio/mp4' });
        if (blob.size > 0) {
          setRecordedBlobUrl(URL.createObjectURL(blob));
        }
        stream.getTracks().forEach((t) => t.stop());
        if (mediaStreamRef.current === stream) mediaStreamRef.current = null;
      };
      mediaRecorderRef.current = recorder;
      recorder.start();

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') await ctx.resume();
      audioCtxRef.current = ctx;

      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      const timeData = new Float32Array(analyser.fftSize);

      // Optional progressive SpeechRecognition strictly for off-topic greeting guard
      const SpeechRec =
        (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
          .SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
      if (SpeechRec) {
        try {
          const rec = new SpeechRec() as {
            continuous: boolean;
            interimResults: boolean;
            lang: string;
            onresult: (e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void;
            start: () => void;
            stop: () => void;
          };
          rec.continuous = true;
          rec.interimResults = true;
          rec.lang = 'en-GB';
          rec.onresult = (e) => {
            let full = '';
            for (let i = 0; i < e.results.length; i++) full += `${e.results[i][0].transcript} `;
            liveTranscriptRef.current = full.trim();
          };
          rec.start();
          recognitionRef.current = rec;
        } catch {
          // Optional — silently ignored on iOS WKWebView
        }
      }

      setIsRecording(true);
      let cursor = 0;
      timerRef.current = window.setInterval(() => {
        if (document.hidden) return;
        analyser.getFloatTimeDomainData(timeData);
        let sq = 0;
        for (let i = 0; i < timeData.length; i++) sq += timeData[i] * timeData[i];
        const rms = Math.sqrt(sq / timeData.length);
        rmsFramesRef.current.push(rms);

        // GPU-safe scaleY bar update (no layout thrashing)
        const level = Math.min(1, Math.max(0.16, rms * 5.2));
        const barEl = barRefs.current[cursor % BAR_COUNT];
        if (barEl) barEl.style.transform = `scaleY(${level.toFixed(2)})`;
        cursor += 1;
      }, 100);

      recTimerRef.current = window.setInterval(() => {
        if (!document.hidden) {
          setRecordElapsedSec((s) => s + 1);
        }
      }, 1000);
    } catch {
      setMicDenied(true);
      setIsRecording(false);
    }
  };

  const answerRevealed = mcqFeedback === 'correct' || (mcqFeedback === 'wrong' && attempts >= 2);
  const promptPlaying = playInfo.key === `${unit.id}:prompt` && playInfo.status !== 'idle';
  const modelPlaying = playInfo.key === `${unit.id}:model` && playInfo.status !== 'idle';

  const handleCheckStep1 = () => {
    if (!pickedOpt) return;
    if (pickedOpt === pack.step1_upgrade.correctAnswer) {
      haptics.success();
      setMcqFeedback('correct');
      if (attempts === 0) setFirstTryStep1(true);
    } else {
      haptics.error();
      setAttempts((a) => a + 1);
      setMcqFeedback('wrong');
      setShakeCard(true);
      window.setTimeout(() => setShakeCard(false), 360);
    }
  };

  const handleChipTap = (word: string, e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const hit = lookupLexiconEntry(word, lexicon);
    if (!hit) return;
    const rect = e.currentTarget.getBoundingClientRect();
    haptics.tap('light');
    setActiveTap({
      surface: word,
      entry: hit,
      access: 'full',
      rect: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom },
    });
  };

  const handleCompleteSpeaking = () => {
    const checkedCount = selfChecks.filter(Boolean).length;
    const activeSec = metrics ? Math.round(metrics.activeSpeechSec) : Math.max(12, Math.round(typedWords.length / 2.2));
    const hits = (firstTryStep1 ? 1 : 0) + (checkedCount >= 2 ? 1 : 0);
    const pct = Math.min(100, Math.round(((hits + (hasValidAttempt ? 1 : 0)) / 3) * 100));
    onFinish({
      scorePercent: pct,
      hits: hits + (hasValidAttempt ? 1 : 0),
      totalSteps: 3,
      activeSpeechSec: activeSec,
      statusLabel: `Active ${metrics ? metrics.activeSpeechSec.toFixed(1) : activeSec}s • Self-Check ${checkedCount}/3`,
      isSelfChecked: true,
    });
  };

  // ================= STEP 1: STRUCTURE & UPGRADE MCQ =================
  if (stage === 0) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10.5px] font-black uppercase tracking-[0.08em] text-[#D9386A]">
            {pack.badgeLabel}
          </span>
          <span className="text-[10.5px] font-extrabold text-[#64748B] num-tabular">Step 1 / 3</span>
        </div>

        <div
          className={`tactile-25d rounded-2xl p-3.5 space-y-2 ${shakeCard ? 'shake-error' : ''}`}
          style={{ backgroundColor: '#FFF2F6', borderColor: '#FBCFE8', ['--lip-color' as string]: '#F9A8D4' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#BE185D]">
              Examiner Prompt
            </span>
            {examinerAudioPlayer.hasClip(unit.id, 'prompt') && (
              <button
                type="button"
                onClick={() => {
                  haptics.tap('light');
                  examinerAudioPlayer.play(unit.id, 'prompt', 1.0);
                }}
                className="h-7 px-2.5 rounded-full bg-white border border-[#F9A8D4] text-[10.5px] font-black text-[#BE185D] inline-flex items-center gap-1"
              >
                {playInfo.key === `${unit.id}:prompt` && playInfo.status === 'loading' ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : promptPlaying ? (
                  <Square className="w-3 h-3 fill-current" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" />
                )}
                <span>{promptPlaying ? 'Stop' : 'Hear Examiner'}</span>
              </button>
            )}
          </div>
          <h2 className="text-[15px] font-black text-[#0F172A] leading-snug">{pack.question}</h2>
          <p className="text-xs font-bold text-[#64748B]">{pack.step1_upgrade.prompt}</p>
        </div>

        <div className="space-y-2">
          {shuffledOptions.map((opt, idx) => {
            const picked = pickedOpt === opt;
            const showOk = answerRevealed && opt === pack.step1_upgrade.correctAnswer;
            const showErr = mcqFeedback === 'wrong' && picked && opt !== pack.step1_upgrade.correctAnswer;
            return (
              <button
                key={opt}
                type="button"
                disabled={answerRevealed}
                onClick={() => {
                  haptics.select();
                  setPickedOpt(opt);
                  if (mcqFeedback === 'wrong' && attempts < 2) setMcqFeedback('idle');
                }}
                className="tactile-25d tactile-25d-interactive w-full px-3 py-2.5 rounded-2xl text-left text-[13px] font-bold flex items-start gap-2.5"
                style={{
                  backgroundColor: showOk ? '#ECFDF5' : showErr ? '#FFF1F2' : picked ? '#FFF2F6' : '#FFFFFF',
                  borderColor: showOk ? '#10B981' : showErr ? '#F43F5E' : picked ? '#EC4899' : '#E2E8F0',
                  ['--lip-color' as string]: showOk ? '#059669' : showErr ? '#E11D48' : picked ? '#BE185D' : '#CBD5E1',
                }}
              >
                <span
                  className={`w-6 h-6 rounded-lg text-[11px] font-black flex items-center justify-center shrink-0 mt-0.5 border ${
                    showOk
                      ? 'bg-[#10B981] border-[#059669] text-white'
                      : showErr
                      ? 'bg-[#F43F5E] border-[#E11D48] text-white'
                      : picked
                      ? 'bg-[#DB2777] border-[#BE185D] text-white'
                      : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#64748B]'
                  }`}
                >
                  {showOk ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : OPTION_LETTERS[idx]}
                </span>
                <span className="flex-1 leading-snug text-[#0F172A]">{opt}</span>
              </button>
            );
          })}
        </div>

        {mcqFeedback !== 'idle' && (
          <div
            className="spring-pop tactile-25d rounded-2xl px-3.5 py-2.5 space-y-1"
            style={{
              backgroundColor: mcqFeedback === 'correct' ? '#ECFDF5' : '#FFF1F2',
              borderColor: mcqFeedback === 'correct' ? '#86EFAC' : '#FDA4AF',
              ['--lip-color' as string]: mcqFeedback === 'correct' ? '#34D399' : '#FB7185',
            }}
          >
            <p
              className="text-xs font-black flex items-center gap-1.5"
              style={{ color: mcqFeedback === 'correct' ? '#047857' : '#BE123C' }}
            >
              {mcqFeedback === 'correct' ? (
                <>
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Natural Band 7+ opener</span>
                </>
              ) : answerRevealed ? (
                <>
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Strongest opener highlighted above</span>
                </>
              ) : (
                <>
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Try once more</span>
                </>
              )}
            </p>
            <p className="text-[12px] font-bold text-[#334155]">
              {answerRevealed ? pack.step1_upgrade.proofNote : pack.step1_upgrade.hint}
            </p>
          </div>
        )}

        {answerRevealed ? (
          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              examinerAudioPlayer.stop();
              setStage(1);
            }}
            className="tactile-25d tactile-25d-interactive w-full py-3 rounded-2xl text-white text-[14.5px] font-black"
            style={{ backgroundColor: '#58CC02', borderColor: '#46A302', ['--lip-color' as string]: '#46A302' }}
          >
            Next: Target Lexis & Model
          </button>
        ) : mcqFeedback === 'wrong' ? (
          <button
            type="button"
            onClick={() => {
              haptics.tap('light');
              setMcqFeedback('idle');
              setPickedOpt(null);
            }}
            className="tactile-25d tactile-25d-interactive w-full py-3 rounded-2xl text-white text-[14.5px] font-black"
            style={{ backgroundColor: '#1CB0F6', borderColor: '#1899D6', ['--lip-color' as string]: '#1899D6' }}
          >
            Try Again
          </button>
        ) : (
          <button
            type="button"
            disabled={!pickedOpt}
            onClick={handleCheckStep1}
            className="tactile-25d tactile-25d-interactive w-full py-3 rounded-2xl text-[14.5px] font-black"
            style={{
              backgroundColor: pickedOpt ? '#FF5C8D' : '#E5E7EB',
              borderColor: pickedOpt ? '#D9386A' : '#D1D5DB',
              color: pickedOpt ? '#FFFFFF' : '#94A3B8',
              ['--lip-color' as string]: pickedOpt ? '#D9386A' : '#CBD5E1',
            }}
          >
            Check Choice
          </button>
        )}
      </div>
    );
  }

  // ================= STEP 2: TARGET LEXIS & MODEL ANSWER =================
  if (stage === 1) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10.5px] font-black uppercase tracking-[0.08em] text-[#D9386A]">
            {pack.badgeLabel}
          </span>
          <span className="text-[10.5px] font-extrabold text-[#64748B] num-tabular">Step 2 / 3</span>
        </div>

        <div
          className="tactile-25d rounded-2xl p-3.5 space-y-2.5"
          style={{ ['--lip-color' as string]: '#CBD5E1' }}
        >
          <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#BE185D]">
            Tap Target Lexis (Neural Audio + Definition)
          </p>
          <div className="flex flex-wrap gap-2">
            {pack.step2_lexis.map((word) => (
              <button
                key={word}
                type="button"
                onClick={(e) => handleChipTap(word, e)}
                className="tactile-25d tactile-25d-interactive h-9 px-3 rounded-full text-xs font-black text-[#BE185D]"
                style={{
                  backgroundColor: '#FFF2F6',
                  borderColor: '#F9A8D4',
                  ['--lip-color' as string]: '#F472B6',
                }}
              >
                {word}
              </button>
            ))}
          </div>
        </div>

        <div
          className="tactile-25d rounded-2xl p-3.5 space-y-2.5"
          style={{ backgroundColor: '#F7FFF2', borderColor: '#BBF7D0', ['--lip-color' as string]: '#86EFAC' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#047857]">
              Band 7.5–8.0 Model Response
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  haptics.select();
                  setModelSpeed((s) => (s === 1.0 ? 0.85 : 1.0));
                }}
                className="liquid-glass-bar h-7 px-2 text-[10px] font-black text-[#047857] num-tabular"
              >
                <span className="relative z-10">{modelSpeed}x</span>
              </button>
              {examinerAudioPlayer.hasClip(unit.id, 'model') && (
                <button
                  type="button"
                  onClick={() => {
                    haptics.tap('light');
                    examinerAudioPlayer.play(unit.id, 'model', modelSpeed);
                  }}
                  className="h-7 px-2.5 rounded-full bg-[#059669] text-white text-[10.5px] font-black inline-flex items-center gap-1"
                >
                  {playInfo.key === `${unit.id}:model` && playInfo.status === 'loading' ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : modelPlaying ? (
                    <Square className="w-3 h-3 fill-current" />
                  ) : (
                    <Play className="w-3 h-3 fill-current" />
                  )}
                  <span>{modelPlaying ? 'Stop' : 'Listen'}</span>
                </button>
              )}
            </div>
          </div>
          <p className="text-[13.5px] font-semibold text-[#1E293B] leading-relaxed">
            “{pack.modelAnswer}”
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            haptics.tap('light');
            examinerAudioPlayer.stop();
            setActiveTap(null);
            setStage(2);
          }}
          className="tactile-25d tactile-25d-interactive w-full py-3 rounded-2xl text-white text-[14.5px] font-black"
          style={{ backgroundColor: '#FF5C8D', borderColor: '#D9386A', ['--lip-color' as string]: '#D9386A' }}
        >
          Go to Recording Arena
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

  // ================= STEP 3: REAL RECORDING ARENA & ACOUSTIC CHECK =================
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10.5px] font-black uppercase tracking-[0.08em] text-[#D9386A]">
          {pack.badgeLabel} • Target {pack.targetRangeLabel}
        </span>
        <span className="text-[10.5px] font-extrabold text-[#64748B] num-tabular">Step 3 / 3</span>
      </div>

      {/* Tactile 2.5D Prompt Card (NO curved border-bottom pinch!) */}
      <div
        className="tactile-25d rounded-2xl p-3.5 space-y-2"
        style={{ backgroundColor: '#FFF2F6', borderColor: '#FBCFE8', ['--lip-color' as string]: '#F9A8D4' }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#BE185D]">
            {pack.part} Question
          </span>
          {examinerAudioPlayer.hasClip(unit.id, 'prompt') && (
            <button
              type="button"
              onClick={() => {
                haptics.tap('light');
                examinerAudioPlayer.play(unit.id, 'prompt', 1.0);
              }}
              className="h-7 px-2.5 rounded-full bg-white border border-[#F9A8D4] text-[10.5px] font-black text-[#BE185D] inline-flex items-center gap-1"
            >
              {promptPlaying ? <Square className="w-3 h-3 fill-current" /> : <Volume2 className="w-3.5 h-3.5" />}
              <span>{promptPlaying ? 'Stop' : 'Hear Examiner'}</span>
            </button>
          )}
        </div>
        <h2 className="text-[15px] font-black text-[#0F172A] leading-snug">{pack.question}</h2>
        {pack.cueBullets && (
          <ul className="space-y-0.5 pl-1 pt-0.5">
            {pack.cueBullets.map((b) => (
              <li key={b} className="text-[11.5px] font-bold text-[#475569]">• {b}</li>
            ))}
          </ul>
        )}
      </div>

      {/* Part 2 Optional 1-Minute Prep */}
      {pack.part === 'Part 2' && showPrep && !isRecording && !metrics && (
        <Part2PrepCard onSkip={() => setShowPrep(false)} />
      )}

      {/* Real Microphone Recorder + GPU-safe scaleY Waveform Bars */}
      <div className="tactile-25d rounded-2xl p-3.5 space-y-3" style={{ ['--lip-color' as string]: '#CBD5E1' }}>
        <div className="flex items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => (isRecording ? stopRecording() : startRecording())}
            className="tactile-25d tactile-25d-interactive h-11 px-5 rounded-2xl text-white text-sm font-black inline-flex items-center gap-2"
            style={{
              backgroundColor: isRecording ? '#EF4444' : '#FF5C8D',
              borderColor: isRecording ? '#DC2626' : '#D9386A',
              ['--lip-color' as string]: isRecording ? '#B91C1C' : '#BE185D',
            }}
          >
            {isRecording ? <Square className="w-4 h-4 fill-current" /> : <Mic className="w-4 h-4" />}
            <span className="num-tabular">
              {isRecording ? `Stop (${recordElapsedSec}s)` : metrics ? 'Re-record' : 'Record Answer'}
            </span>
          </button>

          {recordedBlobUrl && !isRecording && (
            <>
              <audio
                ref={selfAudioRef}
                src={recordedBlobUrl}
                onEnded={() => setIsPlayingSelf(false)}
                onPause={() => setIsPlayingSelf(false)}
                onError={() => setIsPlayingSelf(false)}
                className="hidden"
              />
              <button
                type="button"
                aria-label={isPlayingSelf ? 'Stop recording playback' : 'Play back my voice'}
                onClick={() => {
                  haptics.tap('light');
                  const el = selfAudioRef.current;
                  if (!el) return;
                  if (isPlayingSelf) {
                    el.pause();
                    setIsPlayingSelf(false);
                  } else {
                    examinerAudioPlayer.stop();
                    guideAudioPlayer.stop();
                    el.play()
                      .then(() => setIsPlayingSelf(true))
                      .catch(() => setIsPlayingSelf(false));
                  }
                }}
                className="tactile-25d tactile-25d-interactive h-11 px-3.5 rounded-2xl text-xs font-black inline-flex items-center gap-1.5 shrink-0"
                style={{
                  backgroundColor: isPlayingSelf ? '#E0F2FE' : '#FFFFFF',
                  borderColor: '#7DD3FC',
                  color: '#0369A1',
                  ['--lip-color' as string]: '#38BDF8',
                }}
              >
                {isPlayingSelf ? (
                  <>
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span>Stop</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Play</span>
                  </>
                )}
              </button>
            </>
          )}
        </div>

        {/* GPU-safe flat tactile waveform bars */}
        <div className="rounded-xl bg-[#FFF7FA] border border-[#FCE7F3] px-3 py-2.5 flex items-center justify-center gap-1 h-12">
          {Array.from({ length: BAR_COUNT }).map((_, i) => (
            <span
              key={i}
              ref={(el) => { barRefs.current[i] = el; }}
              className="w-1.5 h-7 rounded-full origin-center transition-transform duration-75"
              style={{
                backgroundColor: isRecording ? '#EC4899' : '#F9A8D4',
                transform: 'scaleY(0.18)',
              }}
            />
          ))}
        </div>

        {/* Honest iOS / Denied Mic Fallback (NO Simulate mic!) */}
        {micDenied && (
          <div className="rounded-xl bg-[#FFFBEB] border border-[#FDE68A] p-3 space-y-2">
            <p className="text-[11.5px] font-bold text-[#92400E] leading-snug">
              Microphone access is blocked or unavailable in this browser. Enable mic permissions in Telegram settings, or type your response below (18+ words) to complete.
            </p>
            <textarea
              value={typedFallback}
              onChange={(e) => setTypedFallback(e.target.value)}
              rows={3}
              placeholder="Type your spoken response here..."
              className="w-full rounded-xl bg-white border border-[#FDE68A] p-2.5 text-xs font-semibold text-[#0F172A] focus:outline-none focus:border-[#F59E0B]"
            />
            <p className="text-[10px] font-extrabold text-[#92400E] num-tabular">
              {typedWords.length} / 18 words
            </p>
          </div>
        )}

        {/* Honest Acoustic VAD Fluency Metrics */}
        {metrics && (
          <div className="space-y-2">
            <div className="grid grid-cols-3 gap-1.5 text-center">
              <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] py-2 px-1">
                <p className="text-[9px] font-extrabold uppercase text-[#64748B]">Active</p>
                <p className="text-sm font-black text-[#0F172A] num-tabular">{metrics.activeSpeechSec.toFixed(1)}s</p>
              </div>
              <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] py-2 px-1">
                <p className="text-[9px] font-extrabold uppercase text-[#64748B]">Long Pauses</p>
                <p className="text-sm font-black text-[#0F172A] num-tabular">{metrics.longPauseCount}</p>
              </div>
              <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] py-2 px-1">
                <p className="text-[9px] font-extrabold uppercase text-[#64748B]">Est. Pace</p>
                <p className="text-sm font-black text-[#0F172A]">
                  {metrics.activeSpeechSec >= requiredActiveSec ? metrics.estPaceLabel : '—'}
                </p>
              </div>
            </div>
            <p className="text-[10.5px] font-bold text-[#64748B] text-center num-tabular">
              Volume: {metrics.energyStability} • Total {metrics.totalSec.toFixed(1)}s • Pauses {Math.round(metrics.pauseRatio * 100)}%
            </p>

            {metrics.activeSpeechSec < requiredActiveSec && (
              <p className="text-[11.5px] font-bold text-[#BE123C] bg-[#FFF1F2] border border-[#FDA4AF] rounded-xl px-3 py-2">
                Only {metrics.activeSpeechSec.toFixed(1)}s of clear speech detected. Silence doesn’t count — tap Re-record and aim for {requiredActiveSec}s+.
              </p>
            )}
            {offTopicWarning && (
              <p className="text-[11.5px] font-bold text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-xl px-3 py-2">
                That sounded like a greeting — try answering the IELTS question directly using the target words.
              </p>
            )}
          </div>
        )}
      </div>

      {/* 3 Honest 1-Tap Self-Check Toggles */}
      {(metrics || typedWordsValid) && (
        <div className="tactile-25d rounded-2xl p-3 space-y-2" style={{ ['--lip-color' as string]: '#CBD5E1' }}>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#475569]">
              Honest Self-Check
            </p>
            {!hasValidAttempt && (
              <span className="text-[10px] font-bold text-[#94A3B8]">
                {offTopicWarning && voiceAccepted
                  ? 'Answer the question directly to unlock'
                  : `Unlock self-check after ${requiredActiveSec}s+ active speech`}
              </span>
            )}
          </div>
          {[
            'Answered the question directly',
            'Used 2+ target academic words',
            'Steady pace with few long pauses',
          ].map((label, idx) => {
            const on = selfChecks[idx];
            return (
              <button
                key={label}
                type="button"
                disabled={!hasValidAttempt}
                onClick={() => {
                  if (!hasValidAttempt) return;
                  haptics.select();
                  setSelfChecks((prev) => {
                    const next: [boolean, boolean, boolean] = [...prev];
                    next[idx] = !next[idx];
                    return next;
                  });
                }}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl border text-left text-xs font-bold transition-colors ${
                  hasValidAttempt ? '' : 'opacity-50 cursor-not-allowed'
                }`}
                style={{
                  backgroundColor: on ? '#ECFDF5' : '#F8FAFC',
                  borderColor: on ? '#86EFAC' : '#E2E8F0',
                  color: on ? '#047857' : '#334155',
                }}
              >
                <span
                  className={`w-4.5 h-4.5 rounded-md border flex items-center justify-center shrink-0 ${
                    on ? 'bg-[#10B981] border-[#059669] text-white' : 'bg-white border-[#CBD5E1]'
                  }`}
                >
                  {on && <Check className="w-3 h-3 stroke-[3]" />}
                </span>
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      )}

      <button
        type="button"
        disabled={!hasValidAttempt || isRecording}
        onClick={handleCompleteSpeaking}
        className="tactile-25d tactile-25d-interactive w-full py-3 rounded-2xl text-[14.5px] font-black"
        style={{
          backgroundColor: hasValidAttempt && !isRecording ? '#58CC02' : '#E5E7EB',
          borderColor: hasValidAttempt && !isRecording ? '#46A302' : '#D1D5DB',
          color: hasValidAttempt && !isRecording ? '#FFFFFF' : '#94A3B8',
          ['--lip-color' as string]: hasValidAttempt && !isRecording ? '#46A302' : '#CBD5E1',
        }}
      >
        {hasValidAttempt && !isRecording
          ? 'Save Self-Checked Speaking'
          : isRecording
          ? 'Recording... tap Stop when done'
          : offTopicWarning && voiceAccepted
          ? 'Answer the question to unlock'
          : metrics && metrics.activeSpeechSec < requiredActiveSec
          ? `Need ${Math.max(0.1, requiredActiveSec - metrics.activeSpeechSec).toFixed(1)}s more active voice`
          : `Speak ${requiredActiveSec}s+ to unlock`}
      </button>
    </div>
  );
}
