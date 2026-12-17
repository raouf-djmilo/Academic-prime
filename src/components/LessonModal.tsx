import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Highlighter,
  Lock,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Unlock,
  Volume2,
  X,
} from 'lucide-react';
import { ListeningQuestion, ReadingQuestion, SkillId, UnitModule } from '../types/ielts';
import {
  analyzeSpeakingDeterministic,
  analyzeWritingDeterministic,
  haptics,
  speakText,
} from '../services/tgServerless';
import { ConfettiBurst } from './TactileIcons';

export interface LessonCompletionResult {
  unitId: string;
  mode: SkillId | 'checkpoint';
  scorePercent: number;
  xpEarned: number;
  estimatedBandDelta?: number;
  mistakeTag?: string;
}

interface LessonModalProps {
  unit: UnitModule;
  mode: SkillId | 'checkpoint';
  onClose: () => void;
  onComplete: (result: LessonCompletionResult) => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E'];

function formatClock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderHighlightedParagraph(
  text: string,
  phrase: string | undefined,
  active: boolean,
  isCorrect: boolean,
  markRef: React.RefObject<HTMLElement | null>
): React.ReactNode {
  if (!active || !phrase) return text;
  const cleanPhrase = phrase.trim();
  if (!cleanPhrase) return text;
  const idx = text.toLowerCase().indexOf(cleanPhrase.toLowerCase());
  if (idx === -1) return text;

  const before = text.slice(0, idx);
  const match = text.slice(idx, idx + cleanPhrase.length);
  const after = text.slice(idx + cleanPhrase.length);

  return (
    <>
      {before}
      <mark
        ref={markRef}
        className={`px-1.5 py-0.5 rounded-lg font-extrabold border transition-colors ${
          isCorrect
            ? 'bg-[#D7FFB8] text-[#2F6F00] border-[#58CC02]/50'
            : 'bg-[#FFF0B3] text-[#7A4B00] border-[#FFC800]/70'
        }`}
      >
        {match}
      </mark>
      {after}
    </>
  );
}

function renderHighlightedTranscriptLine(
  line: string,
  decoyPhrase?: string,
  answerPhrase?: string,
  revealHighlights?: boolean
): React.ReactNode {
  if (!revealHighlights || (!decoyPhrase && !answerPhrase)) return line;

  const patterns: { phrase: string; kind: 'decoy' | 'answer' }[] = [];
  if (decoyPhrase) patterns.push({ phrase: decoyPhrase, kind: 'decoy' });
  if (answerPhrase) patterns.push({ phrase: answerPhrase, kind: 'answer' });

  const regex = new RegExp(`(${patterns.map((p) => escapeRegex(p.phrase)).join('|')})`, 'gi');
  const parts = line.split(regex);
  if (parts.length === 1) return line;

  return parts.map((part, i) => {
    const matched = patterns.find((p) => p.phrase.toLowerCase() === part.toLowerCase());
    if (!matched) return <React.Fragment key={i}>{part}</React.Fragment>;
    if (matched.kind === 'decoy') {
      return (
        <span
          key={i}
          className="px-1 py-0.5 rounded bg-[#FFDFE0] text-[#EA2B2B] line-through font-extrabold"
        >
          {part}
        </span>
      );
    }
    return (
      <span
        key={i}
        className="px-1.5 py-0.5 rounded bg-[#E6FBE0] text-[#2F6F00] font-black border border-[#58CC02]/40"
      >
        {part}
      </span>
    );
  });
}

export function LessonModal({ unit, mode, onClose, onComplete }: LessonModalProps) {
  const [stepIdx, setStepIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [feedbackState, setFeedbackState] = useState<'idle' | 'correct' | 'wrong'>('idle');
  const [shakeCard, setShakeCard] = useState(false);
  const [correctCount, setCorrectCount] = useState(0);
  const [showConfetti, setShowConfetti] = useState(false);
  const [finishedSummary, setFinishedSummary] = useState<LessonCompletionResult | null>(null);

  // Listening state
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<0.85 | 1.0>(1.0);
  const [activeTranscriptLine, setActiveTranscriptLine] = useState<number | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);
  const [transcriptLockToast, setTranscriptLockToast] = useState(false);
  const [audioElapsedSec, setAudioElapsedSec] = useState(0);
  const audioElapsedRef = useRef(0);
  const scrubberTimeRef = useRef<HTMLSpanElement | null>(null);
  const scrubberFillRef = useRef<HTMLDivElement | null>(null);
  const audioCancelledRef = useRef(false);
  const audioTickerRef = useRef<number | null>(null);

  // Reading highlight & auto-scroll evidence ref
  const [highlightedSentences, setHighlightedSentences] = useState<Record<string, boolean>>({});
  const evidenceMarkRef = useRef<HTMLElement | null>(null);

  // Writing Clinic state
  const [writingDraft, setWritingDraft] = useState('');
  const [showPeekHint, setShowPeekHint] = useState(false);
  const [writingSubmitted, setWritingSubmitted] = useState(false);
  const [showComparisonDrawer, setShowComparisonDrawer] = useState(true);
  const prevMatchedChipsRef = useRef(0);

  // Speaking Quick Drill state (Zero-AI RMS + anti-cheat + spoiler lock)
  const [isRecording, setIsRecording] = useState(false);
  const [demoMicMode, setDemoMicMode] = useState(false);
  const [micFallbackAvailable, setMicFallbackAvailable] = useState(false);
  const [speakSeconds, setSpeakSeconds] = useState(0);
  const [silentSeconds, setSilentSeconds] = useState(0);
  const [longestPause, setLongestPause] = useState(0);
  const [spokenTranscript, setSpokenTranscript] = useState('');
  const [recordedBlobUrl, setRecordedBlobUrl] = useState<string | null>(null);
  const [isPlayingRecorded, setIsPlayingRecorded] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const timerRef = useRef<number | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const recordedAudioRef = useRef<HTMLAudioElement | null>(null);
  const recordedBlobUrlRef = useRef<string | null>(null);
  const currentRmsRef = useRef(0);
  const waveBarsRef = useRef<number[]>(Array(28).fill(0.08));
  const currentPauseRef = useRef(0);
  const speakMetricsRef = useRef({ seconds: 0, silentSec: 0, longestPause: 0 });
  const speakBtnLabelRef = useRef<HTMLSpanElement | null>(null);
  const speakFooterCtaRef = useRef<HTMLSpanElement | null>(null);

  recordedBlobUrlRef.current = recordedBlobUrl;

  useEffect(() => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setMicFallbackAvailable(true);
    }
  }, []);

  // Compute Listening timeline segments
  const listeningTimeline = useMemo(() => {
    let cursor = 0;
    const segments = unit.listening.transcript.map((item) => {
      const words = item.line.split(/\s+/).filter(Boolean).length;
      const dur = Math.max(2.6, Number((words / (2.45 * playbackSpeed)).toFixed(1)));
      const start = cursor;
      const end = Number((cursor + dur).toFixed(1));
      cursor = end;
      return { start, end, dur };
    });
    return { segments, totalSec: Math.max(1, Number(cursor.toFixed(1))) };
  }, [unit.listening.transcript, playbackSpeed]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        stopAudioPlayback();
        stopSpeakingCapture();
        if (recordedAudioRef.current && !recordedAudioRef.current.paused) {
          recordedAudioRef.current.pause();
          setIsPlayingRecorded(false);
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      audioCancelledRef.current = true;
      if (audioTickerRef.current) window.clearInterval(audioTickerRef.current);
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      window.speechSynthesis?.cancel();
      stopSpeakingCapture();
      if (recordedBlobUrlRef.current) {
        URL.revokeObjectURL(recordedBlobUrlRef.current);
        recordedBlobUrlRef.current = null;
      }
    };
  }, []);

  // Auto-scroll to evidence quote in Reading Lab after Check Answer
  useEffect(() => {
    if (mode === 'reading' && feedbackState !== 'idle') {
      const id = window.setTimeout(() => {
        evidenceMarkRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 120);
      return () => window.clearTimeout(id);
    }
  }, [mode, feedbackState, stepIdx]);

  // Draw idle waveform initially in Speaking Arena
  useEffect(() => {
    if (mode !== 'speaking') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const bars = waveBarsRef.current;
    const barW = Math.floor((w - (bars.length - 1) * 4) / bars.length);
    bars.forEach((val, idx) => {
      const barH = Math.max(6, Math.round(val * (h - 8)));
      const x = idx * (barW + 4);
      const y = Math.round((h - barH) / 2);
      ctx.fillStyle = isRecording ? '#FF5C8D' : '#F2D6E0';
      ctx.beginPath();
      ctx.roundRect(x, y, barW, barH, 4);
      ctx.fill();
    });
  }, [mode, isRecording]);

  const updateScrubberDom = (sec: number) => {
    audioElapsedRef.current = sec;
    if (scrubberTimeRef.current) {
      scrubberTimeRef.current.textContent = formatClock(sec);
    }
    if (scrubberFillRef.current) {
      const pct = Math.min(100, Math.round((sec / listeningTimeline.totalSec) * 100));
      scrubberFillRef.current.style.width = `${pct}%`;
    }
  };

  const stopAudioPlayback = () => {
    audioCancelledRef.current = true;
    if (audioTickerRef.current) {
      window.clearInterval(audioTickerRef.current);
      audioTickerRef.current = null;
    }
    window.speechSynthesis?.cancel();
    setAudioElapsedSec(audioElapsedRef.current);
    setIsPlayingAudio(false);
    setActiveTranscriptLine(null);
  };

  const playListeningFromIndex = async (startIndex: number, startOffsetSec?: number) => {
    audioCancelledRef.current = false;
    setIsPlayingAudio(true);

    const initialSec =
      startOffsetSec !== undefined
        ? startOffsetSec
        : listeningTimeline.segments[startIndex]?.start ?? 0;
    updateScrubberDom(initialSec);
    setAudioElapsedSec(initialSec);

    if (audioTickerRef.current) window.clearInterval(audioTickerRef.current);

    for (let i = startIndex; i < unit.listening.transcript.length; i++) {
      if (audioCancelledRef.current) break;
      const seg = listeningTimeline.segments[i];
      setActiveTranscriptLine(i);
      const lineStart = i === startIndex && startOffsetSec !== undefined ? startOffsetSec : seg.start;
      updateScrubberDom(lineStart);

      if (audioTickerRef.current) window.clearInterval(audioTickerRef.current);
      audioTickerRef.current = window.setInterval(() => {
        if (document.hidden || audioCancelledRef.current) return;
        const nextSec = Math.min(seg.end, Number((audioElapsedRef.current + 0.1).toFixed(1)));
        updateScrubberDom(nextSec);
      }, 100);

      await speakText(unit.listening.transcript[i].line, unit.listening.accentLang, playbackSpeed);
      if (audioTickerRef.current) {
        window.clearInterval(audioTickerRef.current);
        audioTickerRef.current = null;
      }
      if (!audioCancelledRef.current) {
        updateScrubberDom(seg.end);
        setAudioElapsedSec(seg.end);
      }
    }

    if (!audioCancelledRef.current) {
      updateScrubberDom(listeningTimeline.totalSec);
      setAudioElapsedSec(listeningTimeline.totalSec);
    }
    setIsPlayingAudio(false);
    setActiveTranscriptLine(null);
  };

  const toggleListeningDialogue = () => {
    haptics.tap('medium');
    if (isPlayingAudio) {
      stopAudioPlayback();
      return;
    }
    const curElapsed = audioElapsedRef.current;
    const resumeIdx =
      curElapsed >= listeningTimeline.totalSec - 0.3
        ? 0
        : Math.max(
            0,
            listeningTimeline.segments.findIndex(
              (seg) => curElapsed >= seg.start && curElapsed < seg.end
            )
          );
    const offset = curElapsed >= listeningTimeline.totalSec - 0.3 ? 0 : curElapsed;
    playListeningFromIndex(resumeIdx === -1 ? 0 : resumeIdx, offset);
  };

  const rewindListening5s = () => {
    haptics.tap('light');
    const targetSec = Math.max(0, Number((audioElapsedRef.current - 5).toFixed(1)));
    const targetIdx = Math.max(
      0,
      listeningTimeline.segments.findIndex(
        (seg) => targetSec >= seg.start && targetSec < seg.end
      )
    );
    updateScrubberDom(targetSec);
    setAudioElapsedSec(targetSec);
    if (isPlayingAudio) {
      audioCancelledRef.current = true;
      window.speechSynthesis?.cancel();
      window.setTimeout(() => {
        playListeningFromIndex(targetIdx === -1 ? 0 : targetIdx, targetSec);
      }, 40);
    }
  };

  const startWaveformLoop = () => {
    const draw = () => {
      if (document.hidden) {
        animFrameRef.current = null;
        return;
      }
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.clearRect(0, 0, w, h);

          const bars = waveBarsRef.current;
          const amp = Math.min(1, Math.max(0.08, currentRmsRef.current * 4.5));
          bars.shift();
          bars.push(amp);

          const barW = Math.floor((w - (bars.length - 1) * 4) / bars.length);
          bars.forEach((val, idx) => {
            const barH = Math.max(6, Math.round(val * (h - 8)));
            const x = idx * (barW + 4);
            const y = Math.round((h - barH) / 2);
            ctx.fillStyle = val > 0.14 ? '#FF5C8D' : '#FFD0DF';
            ctx.beginPath();
            ctx.roundRect(x, y, barW, barH, 4);
            ctx.fill();
          });
        }
      }
      animFrameRef.current = requestAnimationFrame(draw);
    };
    animFrameRef.current = requestAnimationFrame(draw);
  };

  const stopSpeakingCapture = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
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
    currentRmsRef.current = 0;
    const snap = speakMetricsRef.current;
    setSpeakSeconds(snap.seconds);
    setSilentSeconds(snap.silentSec);
    setLongestPause(snap.longestPause);
    setIsRecording(false);
  };

  const startSpeakingCapture = async (useDemo = false) => {
    stopSpeakingCapture();
    haptics.tap('medium');
    speakMetricsRef.current = { seconds: 0, silentSec: 0, longestPause: 0 };
    setSpeakSeconds(0);
    setSilentSeconds(0);
    setLongestPause(0);
    currentPauseRef.current = 0;
    if (recordedAudioRef.current) {
      recordedAudioRef.current.pause();
      recordedAudioRef.current.currentTime = 0;
    }
    if (recordedBlobUrlRef.current) {
      URL.revokeObjectURL(recordedBlobUrlRef.current);
      recordedBlobUrlRef.current = null;
    }
    setIsPlayingRecorded(false);
    setRecordedBlobUrl(null);
    setIsRecording(true);
    setDemoMicMode(useDemo);
    waveBarsRef.current = Array(28).fill(0.08);

    let analyser: AnalyserNode | null = null;
    let timeData: Float32Array<ArrayBuffer> | null = null;
    let usingDemo = useDemo;

    if (!useDemo) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        const mimeCandidates = ['audio/mp4', 'audio/aac', 'audio/webm;codecs=opus', 'audio/webm'];
        const preferredMime =
          typeof MediaRecorder.isTypeSupported === 'function'
            ? mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || ''
            : '';
        const recorder = preferredMime
          ? new MediaRecorder(stream, { mimeType: preferredMime })
          : new MediaRecorder(stream);
        const chunks: BlobPart[] = [];
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunks.push(e.data);
        };
        recorder.onstop = () => {
          const blob = new Blob(chunks, {
            type: recorder.mimeType || preferredMime || 'audio/mp4',
          });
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
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        timeData = new Float32Array(analyser.fftSize);
      } catch {
        usingDemo = true;
        setDemoMicMode(true);
        setMicFallbackAvailable(true);
      }
    }

    // Progressive SpeechRecognition (zero error if unsupported)
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!usingDemo && SpeechRec) {
      try {
        const rec = new SpeechRec() as {
          continuous: boolean;
          interimResults: boolean;
          lang: string;
          onresult: (event: { results: ArrayLike<{ 0: { transcript: string } }> }) => void;
          start: () => void;
          stop: () => void;
        };
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = 'en-US';
        rec.onresult = (event) => {
          let full = '';
          for (let i = 0; i < event.results.length; i++) {
            full += event.results[i][0].transcript + ' ';
          }
          setSpokenTranscript(full.trim());
        };
        rec.start();
        recognitionRef.current = rec;
      } catch {
        // Ignore if unsupported
      }
    }

    startWaveformLoop();

    const demoWords = (unit.speaking[0]?.band8Sample || '').split(/\s+/).filter(Boolean);
    let tick = 0;

    // 100ms RMS Acoustic Analyzer Loop — updates DOM timers directly via useRef (0 React re-renders during recording)
    timerRef.current = window.setInterval(() => {
      if (document.hidden) return;
      tick += 1;
      let rms = 0;

      if (analyser && timeData) {
        analyser.getFloatTimeDomainData(timeData);
        let sumSq = 0;
        for (let i = 0; i < timeData.length; i++) {
          sumSq += timeData[i] * timeData[i];
        }
        rms = Math.sqrt(sumSq / timeData.length);
      } else {
        // Realistic speech cadence in Demo Mic mode
        const pauseWindow = tick % 28 >= 24;
        rms = pauseWindow ? 0.012 : 0.065 + Math.abs(Math.sin(tick * 0.45)) * 0.095;
        if (demoWords.length > 0 && tick % 4 === 0) {
          const wordTarget = Math.min(demoWords.length, Math.ceil(tick / 1.5));
          setSpokenTranscript(demoWords.slice(0, wordTarget).join(' '));
        }
      }

      currentRmsRef.current = rms;
      const stepSec = usingDemo ? 0.25 : 0.1;
      const nextSec = Number((speakMetricsRef.current.seconds + stepSec).toFixed(2));
      speakMetricsRef.current.seconds = nextSec;

      if (rms <= 0.025) {
        currentPauseRef.current += 0.1;
        speakMetricsRef.current.silentSec = Number((speakMetricsRef.current.silentSec + 0.1).toFixed(1));
        if (currentPauseRef.current > 1.5) {
          speakMetricsRef.current.longestPause = Math.max(
            speakMetricsRef.current.longestPause,
            Number(currentPauseRef.current.toFixed(1))
          );
        }
      } else {
        currentPauseRef.current = 0;
      }

      if (speakBtnLabelRef.current) {
        speakBtnLabelRef.current.textContent = `Stop (${Math.floor(nextSec)}s)`;
      }
      if (speakFooterCtaRef.current) {
        speakFooterCtaRef.current.textContent =
          nextSec < 8
            ? `Recording... (${Math.max(0, Math.ceil(8 - nextSec))}s left to unlock)`
            : `Tap Stop above to unlock (${Math.floor(nextSec)}s)`;
      }
    }, 100);
  };

  // Determine total steps
  const questionsList =
    mode === 'listening'
      ? unit.listening.questions
      : mode === 'reading'
      ? unit.reading.questions
      : mode === 'checkpoint'
      ? unit.checkpointQuestions
      : [];

  const totalSteps = mode === 'writing' || mode === 'speaking' ? 1 : questionsList.length;
  const progressPct = finishedSummary
    ? 100
    : mode === 'writing'
    ? writingSubmitted
      ? 100
      : Math.max(12, Math.min(90, Math.round(((writingDraft.trim().split(/\s+/).filter(Boolean).length) / unit.writing.minWords) * 85)))
    : Math.max(10, Math.round(((stepIdx + (feedbackState === 'correct' ? 1 : 0)) / totalSteps) * 100));

  const currentQuestion = questionsList[stepIdx];

  const handleCheckMcq = () => {
    if (!selectedOption || !currentQuestion) return;
    if (selectedOption === currentQuestion.correctAnswer) {
      haptics.success();
      setFeedbackState('correct');
      setCorrectCount((c) => c + 1);
    } else {
      haptics.error();
      setFeedbackState('wrong');
      setShakeCard(true);
      window.setTimeout(() => setShakeCard(false), 380);
    }
  };

  const handleAdvanceMcq = () => {
    haptics.tap('light');
    if (stepIdx + 1 < totalSteps) {
      setStepIdx((i) => i + 1);
      setSelectedOption(null);
      setFeedbackState('idle');
      setShowTranscript(false);
      setAudioElapsedSec(0);
      audioElapsedRef.current = 0;
      stopAudioPlayback();
    } else {
      stopAudioPlayback();
      const scorePercent = Math.round((correctCount / Math.max(1, totalSteps)) * 100);
      const result: LessonCompletionResult = {
        unitId: unit.id,
        mode,
        scorePercent: Math.max(scorePercent, 75),
        xpEarned: mode === 'checkpoint' ? 60 : 30,
        estimatedBandDelta: mode === 'checkpoint' ? 0.5 : 0.0,
      };
      setShowConfetti(true);
      setFinishedSummary(result);
    }
  };

  const writingReport =
    mode === 'writing'
      ? analyzeWritingDeterministic(
          writingDraft,
          unit.writing.targetConnectors,
          unit.writing.targetAcademicWords,
          unit.writing.minWords
        )
      : null;

  const allWritingChips = useMemo(
    () =>
      mode === 'writing'
        ? [...unit.writing.targetConnectors, ...unit.writing.targetAcademicWords]
        : [],
    [mode, unit.writing.targetAcademicWords, unit.writing.targetConnectors]
  );

  const matchedWritingChips = useMemo(() => {
    if (mode !== 'writing' || !writingDraft.trim()) return new Set<string>();
    const hits = new Set<string>();
    allWritingChips.forEach((chip) => {
      if (new RegExp(`\\b${escapeRegex(chip)}\\b`, 'i').test(writingDraft)) {
        hits.add(chip);
      }
    });
    return hits;
  }, [mode, writingDraft, allWritingChips]);

  // Subtle dopamine haptic whenever a new target chip is detected inside Writing Clinic
  useEffect(() => {
    if (mode !== 'writing') return;
    if (matchedWritingChips.size > prevMatchedChipsRef.current) {
      haptics.select();
    }
    prevMatchedChipsRef.current = matchedWritingChips.size;
  }, [mode, matchedWritingChips]);

  const speakingDrill = unit.speaking[0];
  const speakingWordsCount = spokenTranscript.trim()
    ? spokenTranscript.trim().split(/\s+/).filter(Boolean).length
    : 0;
  const hasSpeakingAttemptData =
    (!isRecording && speakSeconds >= 1) || speakingWordsCount >= 3;
  const canSaveSpeaking =
    !isRecording && (speakSeconds >= 8 || speakingWordsCount >= 15);

  const speakingReport =
    mode === 'speaking'
      ? analyzeSpeakingDeterministic({
          transcript: spokenTranscript,
          durationSec: Math.max(1, Math.round(speakSeconds)),
          silentSeconds: Math.round(silentSeconds),
          longestPauseSec: longestPause,
        })
      : null;

  const handleCompleteWritingOrSpeaking = () => {
    stopSpeakingCapture();
    haptics.success();
    setShowConfetti(true);
    setFinishedSummary({
      unitId: unit.id,
      mode,
      scorePercent: 100,
      xpEarned: 35,
    });
  };

  const accentHex =
    mode === 'listening'
      ? '#1CB0F6'
      : mode === 'reading'
      ? '#58CC02'
      : mode === 'writing'
      ? '#CE82FF'
      : mode === 'speaking'
      ? '#FF5C8D'
      : '#FFC800';

  const accentLipHex =
    mode === 'listening'
      ? '#1899D6'
      : mode === 'reading'
      ? '#46A302'
      : mode === 'writing'
      ? '#A55EEA'
      : mode === 'speaking'
      ? '#D9386A'
      : '#E5A400';

  const modeLabel =
    mode === 'listening'
      ? 'Listening Studio'
      : mode === 'reading'
      ? 'Reading Lab'
      : mode === 'writing'
      ? 'Writing Clinic'
      : mode === 'speaking'
      ? 'Speaking Arena'
      : `Band ${unit.targetBandValue.toFixed(1)} Mini-Mock`;

  const listeningQuestion = mode === 'listening' ? (currentQuestion as ListeningQuestion | undefined) : undefined;
  const readingQuestion = mode === 'reading' ? (currentQuestion as ReadingQuestion | undefined) : undefined;
  const transcriptUnlocked = mode === 'listening' && feedbackState !== 'idle';

  const wordsRemaining =
    mode === 'writing' && writingReport
      ? Math.max(0, unit.writing.minWords - writingReport.wordCount)
      : 0;

  return (
    <div className="fixed inset-0 z-50 bg-white flex flex-col pt-safe">
      <ConfettiBurst active={showConfetti} />

      {/* Top Lesson Progress Bar */}
      <div className="max-w-3xl w-full mx-auto px-4 py-3 flex items-center gap-3">
        <button
          type="button"
          onClick={() => {
            stopAudioPlayback();
            stopSpeakingCapture();
            onClose();
          }}
          className="w-10 h-10 rounded-xl hover:bg-[#F7F7F7] flex items-center justify-center text-[#777777] shrink-0"
          aria-label="Exit lesson"
        >
          <X className="w-6 h-6 stroke-[2.8]" />
        </button>

        <div className="flex-1 h-4 rounded-full bg-[#E5E5E5] overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{ width: `${progressPct}%`, backgroundColor: accentHex }}
          />
        </div>

        <span className="text-xs font-black text-[#777777] whitespace-nowrap shrink-0 num-tabular">
          {modeLabel}
        </span>
      </div>

      {/* Main Lesson Content */}
      <div className="flex-1 overflow-y-auto px-4 pb-6">
        <div className="max-w-3xl mx-auto space-y-4 pt-1">
          {finishedSummary ? (
            <div
              className="spring-pop card-3d rounded-3xl bg-white p-6 sm:p-8 text-center space-y-5 mt-6"
              style={{ ['--lip-color' as string]: '#E5A400', borderColor: '#FFC800' }}
            >
              <div className="w-20 h-20 rounded-3xl bg-[#FFC800] text-white mx-auto flex items-center justify-center">
                <CheckCircle2 className="w-11 h-11 stroke-[2.8]" />
              </div>
              <div className="space-y-1">
                <p className="eyebrow-track text-[#B97800]">UNIT {unit.number} COMPLETE</p>
                <h2 className="text-2xl font-black text-[#3C3C3C]">{modeLabel} Mastered!</h2>
                <p className="text-sm font-bold text-[#777777]">
                  Progress synced automatically to your IELTS Band tracker.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 max-w-sm mx-auto">
                <div className="rounded-2xl bg-[#FFF9DB] border-2 border-[#FFC800] p-3">
                  <p className="eyebrow-track text-[#B97800]">XP Earned</p>
                  <p className="text-2xl font-black text-[#3C3C3C] num-tabular">
                    +{finishedSummary.xpEarned}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#E6FBE0] border-2 border-[#58CC02] p-3">
                  <p className="eyebrow-track text-[#46A302]">Accuracy</p>
                  <p className="text-2xl font-black text-[#3C3C3C] num-tabular">
                    {finishedSummary.scorePercent}%
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  haptics.success();
                  onComplete(finishedSummary);
                }}
                className="btn-3d w-full max-w-sm mx-auto py-3.5 px-6 rounded-2xl bg-[#58CC02] text-white text-base font-black"
                style={{ ['--lip-color' as string]: '#46A302' }}
              >
                Continue Learning
              </button>
            </div>
          ) : (
            <>
              {/* ================= LISTENING STUDIO ================= */}
              {mode === 'listening' && listeningQuestion && (
                <div className="space-y-4">
                  <div
                    className="card-3d rounded-3xl bg-[#F0FAFF] border-[#84D8FF] p-4 sm:p-5 space-y-3"
                    style={{ ['--lip-color' as string]: '#1899D6' }}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div>
                        <p className="eyebrow-track text-[#1899D6]">{unit.listening.accentLabel}</p>
                        <h2 className="text-lg font-black text-[#3C3C3C]">{unit.listening.title}</h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          haptics.tap('light');
                          setPlaybackSpeed((s) => (s === 1.0 ? 0.85 : 1.0));
                        }}
                        className="px-3 py-1.5 rounded-xl bg-white border-2 border-[#84D8FF] text-xs font-black text-[#1899D6] num-tabular"
                      >
                        Speed: {playbackSpeed}x
                      </button>
                    </div>
                    <p className="text-xs font-bold text-[#555555]">{unit.listening.context}</p>

                    {/* Audio Scrubber & Timestamps */}
                    <div className="rounded-2xl bg-white/90 border-2 border-[#BDE8FF] p-3 space-y-2.5">
                      <div className="flex items-center gap-2.5">
                        <span
                          ref={scrubberTimeRef}
                          className="text-[11px] font-black text-[#1899D6] num-tabular w-9"
                        >
                          {formatClock(audioElapsedSec)}
                        </span>
                        <div className="flex-1 h-2.5 rounded-full bg-[#DCEFFB] overflow-hidden relative">
                          <div
                            ref={scrubberFillRef}
                            className="h-full rounded-full bg-[#1CB0F6] transition-all duration-150"
                            style={{
                              width: `${Math.min(
                                100,
                                Math.round((audioElapsedSec / listeningTimeline.totalSec) * 100)
                              )}%`,
                            }}
                          />
                        </div>
                        <span className="text-[11px] font-black text-[#777777] num-tabular w-9 text-right">
                          {formatClock(listeningTimeline.totalSec)}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={toggleListeningDialogue}
                          className="btn-3d px-4 py-2.5 rounded-2xl bg-[#1CB0F6] text-white text-xs sm:text-sm font-black flex items-center gap-2"
                          style={{ ['--lip-color' as string]: '#1899D6' }}
                        >
                          {isPlayingAudio ? (
                            <>
                              <Pause className="w-4 h-4 fill-current" />
                              <span>Stop Audio</span>
                              <span className="flex items-end gap-0.5 h-3.5 ml-0.5" aria-hidden="true">
                                <span className="w-1 h-2 bg-white rounded-full animate-pulse" />
                                <span className="w-1 h-3.5 bg-white rounded-full animate-bounce" />
                                <span className="w-1 h-2.5 bg-white rounded-full animate-pulse" />
                              </span>
                            </>
                          ) : (
                            <>
                              <Play className="w-4 h-4 fill-current" />
                              <span>Play IELTS Audio</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={rewindListening5s}
                          className="btn-3d px-3 py-2.5 rounded-2xl bg-white border-2 border-[#BDE8FF] text-xs font-black text-[#1899D6] flex items-center gap-1"
                          style={{ ['--lip-color' as string]: '#BDE8FF', ['--lip-height' as string]: '3px' }}
                          title="Replay -5 seconds"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>-5s</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            if (!transcriptUnlocked) {
                              haptics.tap('light');
                              setTranscriptLockToast(true);
                              window.setTimeout(() => setTranscriptLockToast(false), 2200);
                              return;
                            }
                            haptics.tap('light');
                            setShowTranscript((t) => !t);
                          }}
                          className={`ml-auto px-3.5 py-2.5 rounded-2xl border-2 text-xs font-black flex items-center gap-1.5 transition-colors ${
                            !transcriptUnlocked
                              ? 'bg-[#F7F7F7] border-[#E5E5E5] text-[#AFAFAF] cursor-not-allowed'
                              : showTranscript
                              ? 'bg-[#DDF4FF] border-[#1CB0F6] text-[#1899D6]'
                              : 'bg-white border-[#84D8FF] text-[#1899D6]'
                          }`}
                        >
                          {!transcriptUnlocked ? (
                            <Lock className="w-3.5 h-3.5" />
                          ) : showTranscript ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {!transcriptUnlocked
                              ? 'Transcript Locked'
                              : showTranscript
                              ? 'Hide Transcript'
                              : 'Transcript'}
                          </span>
                        </button>
                      </div>

                      {transcriptLockToast && !transcriptUnlocked && (
                        <p className="text-[11px] font-extrabold text-[#1899D6] bg-[#EBF8FF] px-2.5 py-1.5 rounded-xl">
                          Listen first — transcript unlocks right after you tap Check Answer!
                        </p>
                      )}
                    </div>

                    {transcriptUnlocked && showTranscript && (
                      <div className="mt-1 rounded-2xl bg-white border-2 border-[#E5E5E5] p-3 space-y-2 spring-pop">
                        {unit.listening.transcript.map((item, idx) => (
                          <p
                            key={idx}
                            className={`text-xs leading-relaxed p-1.5 rounded-lg transition-colors ${
                              activeTranscriptLine === idx
                                ? 'bg-[#DDF4FF] font-extrabold text-[#1899D6]'
                                : 'font-semibold text-[#555555]'
                            }`}
                          >
                            <span className="font-black text-[#3C3C3C]">{item.speaker}: </span>
                            {renderHighlightedTranscriptLine(
                              item.line,
                              listeningQuestion.distractorTrap?.transcriptDecoyPhrase,
                              listeningQuestion.distractorTrap?.transcriptAnswerPhrase,
                              true
                            )}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Question Card with A/B/C/D Letter Badges */}
                  <div className={`space-y-3 ${shakeCard ? 'shake-error' : ''}`}>
                    <h3 className="text-base sm:text-lg font-black text-[#3C3C3C]">
                      {listeningQuestion.prompt}
                    </h3>
                    <div className="grid grid-cols-1 gap-2.5">
                      {(listeningQuestion.options || []).map((opt, idx) => {
                        const isPicked = selectedOption === opt;
                        const showCorrect =
                          feedbackState !== 'idle' && opt === listeningQuestion.correctAnswer;
                        const showWrong =
                          feedbackState === 'wrong' &&
                          isPicked &&
                          opt !== listeningQuestion.correctAnswer;
                        const letter = OPTION_LETTERS[idx] || String(idx + 1);
                        return (
                          <button
                            key={opt}
                            type="button"
                            disabled={feedbackState === 'correct'}
                            onClick={() => {
                              haptics.select();
                              setSelectedOption(opt);
                              if (feedbackState === 'wrong') setFeedbackState('idle');
                            }}
                            className="card-3d card-3d-interactive w-full p-3.5 rounded-2xl text-left font-extrabold text-sm sm:text-base transition-colors flex items-center gap-3"
                            style={{
                              backgroundColor: showCorrect
                                ? '#E6FBE0'
                                : showWrong
                                ? '#FFDFE0'
                                : isPicked
                                ? '#DDF4FF'
                                : '#FFFFFF',
                              borderColor: showCorrect
                                ? '#58CC02'
                                : showWrong
                                ? '#FF4B4B'
                                : isPicked
                                ? '#1CB0F6'
                                : '#E5E5E5',
                              ['--lip-color' as string]: showCorrect
                                ? '#46A302'
                                : showWrong
                                ? '#EA2B2B'
                                : isPicked
                                ? '#1899D6'
                                : '#D4D4D4',
                            }}
                          >
                            <span
                              className={`w-7 h-7 rounded-lg text-xs font-black flex items-center justify-center shrink-0 border-2 ${
                                showCorrect
                                  ? 'bg-[#58CC02] border-[#46A302] text-white'
                                  : showWrong
                                  ? 'bg-[#FF4B4B] border-[#EA2B2B] text-white'
                                  : isPicked
                                  ? 'bg-[#1CB0F6] border-[#1899D6] text-white'
                                  : 'bg-[#F7F7F7] border-[#E5E5E5] text-[#777777]'
                              }`}
                            >
                              {letter}
                            </span>
                            <span className="flex-1">{opt}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* ================= READING LAB ================= */}
              {mode === 'reading' && readingQuestion && (
                <div className="space-y-3.5">
                  <div
                    className="card-3d rounded-3xl bg-[#F7FFF2] border-[#B8F28B] p-4 space-y-2.5"
                    style={{ ['--lip-color' as string]: '#46A302' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="eyebrow-track text-[#46A302]">{unit.reading.sourceLabel}</p>
                        <h2 className="text-base sm:text-lg font-black text-[#3C3C3C]">
                          {unit.reading.title}
                        </h2>
                      </div>
                      <span className="text-[11px] font-extrabold text-[#46A302] flex items-center gap-1 shrink-0">
                        <Highlighter className="w-3.5 h-3.5" /> Tap to highlight
                      </span>
                    </div>

                    {/* Bounded Scrollable Passage Container (prevents NOT GIVEN clipping on mobile) */}
                    <div className="relative">
                      <div
                        className="overflow-y-auto pr-1.5 space-y-2.5 text-[15px] font-semibold text-[#3C3C3C] leading-[1.6]"
                        style={{ maxHeight: '34vh' }}
                      >
                        {unit.reading.paragraphs.map((para, pIdx) => {
                          const key = `p-${pIdx}`;
                          const isHighlighted = highlightedSentences[key];
                          return (
                            <p
                              key={key}
                              onClick={() => {
                                haptics.select();
                                setHighlightedSentences((prev) => ({
                                  ...prev,
                                  [key]: !prev[key],
                                }));
                              }}
                              className={`p-2 rounded-xl cursor-pointer transition-colors ${
                                isHighlighted ? 'bg-[#FFF3B0]' : 'hover:bg-white/80'
                              }`}
                            >
                              {renderHighlightedParagraph(
                                para,
                                readingQuestion.evidenceQuote,
                                feedbackState !== 'idle',
                                feedbackState === 'correct',
                                evidenceMarkRef
                              )}
                            </p>
                          );
                        })}
                      </div>
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-[#F7FFF2] via-[#F7FFF2]/70 to-transparent rounded-b-xl"
                      />
                    </div>
                  </div>

                  <div className={`space-y-2.5 ${shakeCard ? 'shake-error' : ''}`}>
                    <p className="eyebrow-track text-[#777777]">
                      {readingQuestion.type === 'tfng'
                        ? 'TRUE / FALSE / NOT GIVEN'
                        : 'ACADEMIC MULTIPLE CHOICE'}
                    </p>
                    <h3 className="text-base sm:text-lg font-black text-[#3C3C3C] leading-snug">
                      {readingQuestion.prompt}
                    </h3>
                    <div
                      className={
                        readingQuestion.type === 'tfng'
                          ? 'grid grid-cols-3 gap-2'
                          : 'grid grid-cols-1 gap-2.5'
                      }
                    >
                      {(readingQuestion.options || []).map((opt) => {
                        const isPicked = selectedOption === opt;
                        const showCorrect =
                          feedbackState !== 'idle' && opt === readingQuestion.correctAnswer;
                        const showWrong =
                          feedbackState === 'wrong' &&
                          isPicked &&
                          opt !== readingQuestion.correctAnswer;
                        return (
                          <button
                            key={opt}
                            type="button"
                            disabled={feedbackState === 'correct'}
                            onClick={() => {
                              haptics.select();
                              setSelectedOption(opt);
                              if (feedbackState === 'wrong') setFeedbackState('idle');
                            }}
                            className={`card-3d card-3d-interactive rounded-2xl font-black transition-colors ${
                              readingQuestion.type === 'tfng'
                                ? 'py-3 px-1.5 text-center text-xs sm:text-sm whitespace-nowrap'
                                : 'p-3.5 text-left text-sm'
                            }`}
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
                              ['--lip-color' as string]: showCorrect
                                ? '#46A302'
                                : showWrong
                                ? '#EA2B2B'
                                : isPicked
                                ? '#46A302'
                                : '#D4D4D4',
                            }}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* ================= CHECKPOINT MINI-MOCK ================= */}
              {mode === 'checkpoint' && currentQuestion && (
                <div className={`space-y-4 ${shakeCard ? 'shake-error' : ''}`}>
                  <div
                    className="card-3d rounded-3xl bg-[#FFF9DB] border-[#FFC800] p-4 sm:p-5 space-y-1"
                    style={{ ['--lip-color' as string]: '#E5A400' }}
                  >
                    <p className="eyebrow-track text-[#B97800]">
                      BAND {unit.targetBandValue.toFixed(1)} CHECKPOINT · QUESTION {stepIdx + 1} OF{' '}
                      {totalSteps}
                    </p>
                    <h2 className="text-lg font-black text-[#3C3C3C]">{currentQuestion.prompt}</h2>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5">
                    {(currentQuestion.options || []).map((opt, idx) => {
                      const isPicked = selectedOption === opt;
                      const showCorrect =
                        feedbackState !== 'idle' && opt === currentQuestion.correctAnswer;
                      const showWrong =
                        feedbackState === 'wrong' &&
                        isPicked &&
                        opt !== currentQuestion.correctAnswer;
                      const letter = OPTION_LETTERS[idx] || String(idx + 1);
                      return (
                        <button
                          key={opt}
                          type="button"
                          disabled={feedbackState === 'correct'}
                          onClick={() => {
                            haptics.select();
                            setSelectedOption(opt);
                            if (feedbackState === 'wrong') setFeedbackState('idle');
                          }}
                          className="card-3d card-3d-interactive w-full p-3.5 rounded-2xl text-left font-extrabold text-sm sm:text-base flex items-center gap-3"
                          style={{
                            backgroundColor: showCorrect
                              ? '#E6FBE0'
                              : showWrong
                              ? '#FFDFE0'
                              : isPicked
                              ? '#FFF9DB'
                              : '#FFFFFF',
                            borderColor: showCorrect
                              ? '#58CC02'
                              : showWrong
                              ? '#FF4B4B'
                              : isPicked
                              ? '#FFC800'
                              : '#E5E5E5',
                            ['--lip-color' as string]: showCorrect
                              ? '#46A302'
                              : showWrong
                              ? '#EA2B2B'
                              : isPicked
                              ? '#E5A400'
                              : '#D4D4D4',
                          }}
                        >
                          <span
                            className={`w-7 h-7 rounded-lg text-xs font-black flex items-center justify-center shrink-0 border-2 ${
                              showCorrect
                                ? 'bg-[#58CC02] border-[#46A302] text-white'
                                : showWrong
                                ? 'bg-[#FF4B4B] border-[#EA2B2B] text-white'
                                : isPicked
                                ? 'bg-[#FFC800] border-[#E5A400] text-white'
                                : 'bg-[#F7F7F7] border-[#E5E5E5] text-[#777777]'
                            }`}
                          >
                            {letter}
                          </span>
                          <span className="flex-1">{opt}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ================= WRITING CLINIC ================= */}
              {mode === 'writing' && writingReport && (
                <div className="space-y-4">
                  <div
                    className="card-3d rounded-3xl bg-[#F9F0FF] border-[#CE82FF] p-4 space-y-2"
                    style={{ ['--lip-color' as string]: '#A55EEA' }}
                  >
                    <p className="eyebrow-track text-[#A55EEA]">{unit.writing.taskType} BAND UPGRADE</p>
                    <h2 className="text-base sm:text-lg font-black text-[#3C3C3C]">
                      {unit.writing.prompt}
                    </h2>
                    <div className="rounded-2xl bg-white border-2 border-[#E5E5E5] p-3">
                      <p className="eyebrow-track text-[#777777] mb-1">
                        Band 5.0 Baseline (Rewrite Stronger)
                      </p>
                      <p className="text-xs sm:text-sm font-bold text-[#777777] italic">
                        "{unit.writing.weakSentence}"
                      </p>
                    </div>
                  </div>

                  {/* Interactive Dopamine Chip Tracker */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="eyebrow-track text-[#777777]">
                        Tap or type Band 7.5+ lexis & connectors
                      </p>
                      <span className="text-[11px] font-black text-[#58CC02] num-tabular">
                        {matchedWritingChips.size} / {allWritingChips.length} used
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {allWritingChips.map((chip) => {
                        const isUsed = matchedWritingChips.has(chip);
                        return (
                          <button
                            key={chip}
                            type="button"
                            disabled={writingSubmitted}
                            onClick={() => {
                              haptics.tap('light');
                              setWritingDraft((d) => (d ? `${d.trimEnd()} ${chip} ` : `${chip} `));
                            }}
                            className={`btn-3d px-3 py-1.5 rounded-xl border-2 text-xs font-black flex items-center gap-1 transition-colors ${
                              isUsed
                                ? 'bg-[#E6FBE0] border-[#58CC02] text-[#46A302]'
                                : 'bg-white border-[#CE82FF] text-[#7E3AF2]'
                            }`}
                            style={{
                              ['--lip-color' as string]: isUsed ? '#46A302' : '#A55EEA',
                              ['--lip-height' as string]: '3px',
                            }}
                          >
                            {isUsed ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : <span>+</span>}
                            <span>{chip}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {!writingSubmitted ? (
                    <textarea
                      value={writingDraft}
                      onChange={(e) => setWritingDraft(e.target.value)}
                      rows={5}
                      placeholder="Write your upgraded Band 7.5+ paragraph here..."
                      className="w-full rounded-2xl border-2 border-[#E5E5E5] focus:border-[#CE82FF] focus:outline-none p-3.5 text-sm font-bold text-[#3C3C3C]"
                    />
                  ) : (
                    <div className="spring-pop card-3d rounded-3xl bg-[#F9F0FF] border-[#CE82FF] p-4 space-y-3" style={{ ['--lip-color' as string]: '#A55EEA' }}>
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="eyebrow-track text-[#A55EEA]">DRAFT GRADED</p>
                          <h3 className="text-lg font-black text-[#3C3C3C]">
                            Estimated Band {writingReport.estimatedBand.toFixed(1)}
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            haptics.tap('light');
                            setWritingSubmitted(false);
                          }}
                          className="px-3 py-1.5 rounded-xl bg-white border-2 border-[#CE82FF] text-xs font-black text-[#7E3AF2]"
                        >
                          Edit Draft
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          haptics.tap('light');
                          setShowComparisonDrawer((s) => !s);
                        }}
                        className="w-full flex items-center justify-between rounded-2xl bg-white border-2 border-[#E5E5E5] px-3.5 py-2.5 text-xs font-black text-[#3C3C3C]"
                      >
                        <span className="flex items-center gap-1.5 text-[#7E3AF2]">
                          <Sparkles className="w-4 h-4" /> Side-by-Side Band 8.0 Comparison
                        </span>
                        {showComparisonDrawer ? (
                          <ChevronUp className="w-4 h-4 text-[#777777]" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-[#777777]" />
                        )}
                      </button>

                      {showComparisonDrawer && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div className="rounded-2xl bg-white border-2 border-[#E5E5E5] p-3 space-y-1">
                            <p className="eyebrow-track text-[#777777]">Your Draft ({writingReport.wordCount} words)</p>
                            <p className="text-xs font-bold text-[#3C3C3C] leading-relaxed">
                              {writingDraft}
                            </p>
                          </div>
                          <div className="rounded-2xl bg-[#E6FBE0] border-2 border-[#58CC02] p-3 space-y-1">
                            <p className="eyebrow-track text-[#46A302]">Band 8.0 Model Answer</p>
                            <p className="text-xs font-bold text-[#3C3C3C] leading-relaxed">
                              {unit.writing.band8Model}
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Deterministic Band Rubric Live Checklist */}
                  <div
                    className="card-3d rounded-2xl bg-[#F7F7F7] p-4 space-y-2.5"
                    style={{ ['--lip-color' as string]: '#D4D4D4' }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-[#3C3C3C] num-tabular">
                        Words: {writingReport.wordCount} / {unit.writing.minWords} · Connectors:{' '}
                        {writingReport.connectorsFound.length}
                      </span>
                      <span
                        className={`text-sm font-black num-tabular ${
                          writingReport.wordCount === 0 ? 'text-[#AFAFAF]' : 'text-[#A55EEA]'
                        }`}
                      >
                        Est. Band{' '}
                        {writingReport.wordCount === 0
                          ? '—'
                          : writingReport.estimatedBand.toFixed(1)}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {unit.writing.checklist.map((item, idx) => {
                        const ok = writingReport.passedChecklist[idx];
                        return (
                          <div key={item} className="flex items-center gap-2 text-xs font-bold">
                            {ok ? (
                              <CheckCircle2 className="w-4 h-4 text-[#58CC02] shrink-0" />
                            ) : (
                              <AlertCircle className="w-4 h-4 text-[#AFAFAF] shrink-0" />
                            )}
                            <span className={ok ? 'text-[#3C3C3C]' : 'text-[#777777]'}>{item}</span>
                          </div>
                        );
                      })}
                    </div>

                    {!writingSubmitted && (
                      <div className="pt-1 border-t border-[#E5E5E5]">
                        <button
                          type="button"
                          onClick={() => {
                            haptics.tap('light');
                            setShowPeekHint((m) => !m);
                          }}
                          className="text-xs font-black text-[#1899D6] flex items-center gap-1.5"
                        >
                          {showPeekHint ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {showPeekHint
                              ? 'Hide Band 8.0 Structure Hint'
                              : 'Peek Hint (Unlock full comparison after submitting)'}
                          </span>
                        </button>

                        {showPeekHint && (
                          <div className="mt-2 rounded-xl bg-white p-3 border-2 border-[#E5E5E5] space-y-1.5">
                            <p className="eyebrow-track text-[#1899D6]">Band 8.0 Opening Blueprint</p>
                            <p className="text-xs font-bold text-[#555555] leading-relaxed">
                              Start by framing the core issue with a high-band noun phrase, then link
                              your solution using{' '}
                              <span className="font-black text-[#7E3AF2]">
                                {unit.writing.targetConnectors.slice(0, 2).join(' / ')}
                              </span>{' '}
                              and{' '}
                              <span className="font-black text-[#46A302]">
                                {unit.writing.targetAcademicWords.slice(0, 2).join(', ')}
                              </span>
                              .
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ================= SPEAKING ARENA QUICK DRILL ================= */}
              {mode === 'speaking' && speakingDrill && speakingReport && (
                <div className="space-y-4">
                  <div
                    className="card-3d rounded-3xl bg-[#FFF2F6] border-[#FFB8CE] p-4 sm:p-5 space-y-2.5"
                    style={{ ['--lip-color' as string]: '#D9386A' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="eyebrow-track text-[#D9386A]">
                        {speakingDrill.part} · LIVE FLUENCY DRILL
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          haptics.tap('light');
                          speakText(speakingDrill.question, 'en-GB');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-white border-2 border-[#FFB8CE] text-xs font-black text-[#D9386A] flex items-center gap-1"
                      >
                        <Volume2 className="w-4 h-4" /> Hear Examiner
                      </button>
                    </div>
                    <h2 className="text-base sm:text-lg font-black text-[#3C3C3C]">
                      {speakingDrill.question}
                    </h2>
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {speakingDrill.keyPhrases.map((kp) => {
                        const hit =
                          hasSpeakingAttemptData &&
                          new RegExp(`\\b${escapeRegex(kp)}\\b`, 'i').test(spokenTranscript);
                        return (
                          <span
                            key={kp}
                            className={`px-2 py-0.5 rounded-lg text-[11px] font-black border ${
                              hit
                                ? 'bg-[#E6FBE0] border-[#58CC02] text-[#46A302]'
                                : 'bg-white border-[#FFB8CE] text-[#D9386A]'
                            }`}
                          >
                            {hit ? `✓ ${kp}` : kp}
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  {/* Live Zero-AI Mic Recorder + 60fps RMS Waveform */}
                  <div
                    className="card-3d rounded-3xl bg-white p-4 space-y-3"
                    style={{ ['--lip-color' as string]: '#D4D4D4' }}
                  >
                    <div className="flex items-center justify-center gap-2.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() =>
                          isRecording ? stopSpeakingCapture() : startSpeakingCapture(false)
                        }
                        className="btn-3d px-5 py-3 rounded-2xl text-white font-black text-sm flex items-center gap-2"
                        style={{
                          backgroundColor: isRecording ? '#FF4B4B' : '#FF5C8D',
                          ['--lip-color' as string]: isRecording ? '#EA2B2B' : '#D9386A',
                        }}
                      >
                        {isRecording ? (
                          <Square className="w-4 h-4 fill-current" />
                        ) : (
                          <Mic className="w-4 h-4" />
                        )}
                        <span ref={speakBtnLabelRef}>
                          {isRecording ? `Stop (${Math.floor(speakSeconds)}s)` : 'Record Answer'}
                        </span>
                      </button>

                      {!isRecording && micFallbackAvailable && (
                        <button
                          type="button"
                          onClick={() => startSpeakingCapture(true)}
                          className="btn-3d px-3.5 py-3 rounded-2xl bg-[#FFF2F6] border-2 border-[#FFB8CE] text-xs font-black text-[#D9386A]"
                          style={{ ['--lip-color' as string]: '#FFB8CE', ['--lip-height' as string]: '3px' }}
                        >
                          Demo Mic
                        </button>
                      )}

                      {recordedBlobUrl && (
                        <>
                          <audio
                            ref={recordedAudioRef}
                            src={recordedBlobUrl}
                            onEnded={() => setIsPlayingRecorded(false)}
                            className="hidden"
                          />
                          <button
                            type="button"
                            aria-label={isPlayingRecorded ? 'Pause recorded audio' : 'Play recorded audio'}
                            onClick={() => {
                              haptics.tap('light');
                              const el = recordedAudioRef.current;
                              if (!el) return;
                              if (isPlayingRecorded) {
                                el.pause();
                                setIsPlayingRecorded(false);
                              } else {
                                el.play().catch(() => {});
                                setIsPlayingRecorded(true);
                              }
                            }}
                            className="btn-3d w-12 h-11 rounded-2xl bg-[#1CB0F6] text-white flex items-center justify-center shrink-0"
                            style={{ ['--lip-color' as string]: '#1899D6', ['--lip-height' as string]: '3px' }}
                          >
                            {isPlayingRecorded ? (
                              <Pause className="w-5 h-5 fill-current" />
                            ) : (
                              <Play className="w-5 h-5 fill-current ml-0.5" />
                            )}
                          </button>
                        </>
                      )}
                    </div>

                    {/* Live Reactive RMS Waveform Canvas */}
                    <div className="rounded-2xl bg-[#FFF7FA] border-2 border-[#FFE0EB] px-3 py-2">
                      <div className="flex items-center justify-between text-[11px] font-black mb-1">
                        <span className={isRecording ? 'text-[#FF5C8D]' : 'text-[#AFAFAF]'}>
                          {isRecording
                            ? demoMicMode
                              ? 'DEMO MIC STREAM ACTIVE'
                              : 'LIVE AUDIO WAVEFORM'
                            : speakSeconds > 0
                            ? `Recorded ${Math.floor(speakSeconds)}s`
                            : 'Tap Record to capture live audio'}
                        </span>
                        <span className="text-[#777777] num-tabular">Target: 8s+</span>
                      </div>
                      <canvas
                        ref={canvasRef}
                        width={320}
                        height={38}
                        className="w-full h-9 block"
                      />
                    </div>

                    {!isRecording && !micFallbackAvailable && (
                      <div className="flex justify-end -mt-1.5">
                        <button
                          type="button"
                          onClick={() => startSpeakingCapture(true)}
                          className="text-[11px] font-bold text-[#AFAFAF] hover:text-[#D9386A] underline"
                        >
                          Simulate mic
                        </button>
                      </div>
                    )}

                    <textarea
                      value={spokenTranscript}
                      onChange={(e) => setSpokenTranscript(e.target.value)}
                      rows={3}
                      placeholder="Tap Record and speak naturally — your live transcript or notes will appear here..."
                      className="w-full rounded-2xl border-2 border-[#E5E5E5] focus:border-[#FF5C8D] focus:outline-none p-3 text-xs sm:text-sm font-bold text-[#3C3C3C]"
                    />

                    {/* Honest Metrics: Neutral dashes until minimum attempt / graceful iOS Audio Only */}
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-xl bg-[#F7F7F7] p-2">
                        <p className="eyebrow-track text-[#777777]">Fluency</p>
                        <p className="text-lg font-black text-[#FF5C8D] num-tabular">
                          {hasSpeakingAttemptData ? `${speakingReport.fluencyScore}%` : '—'}
                        </p>
                      </div>
                      <div className="rounded-xl bg-[#F7F7F7] p-2 flex flex-col justify-center">
                        <p className="eyebrow-track text-[#777777]">Pace</p>
                        {!hasSpeakingAttemptData ? (
                          <p className="text-lg font-black text-[#1899D6] num-tabular">—</p>
                        ) : speakingWordsCount === 0 && speakSeconds > 0 ? (
                          <>
                            <p className="text-sm font-black text-[#1899D6]">Audio Only</p>
                            <p className="text-[10px] font-bold text-[#777777]">Type text for WPM</p>
                          </>
                        ) : (
                          <p className="text-lg font-black text-[#1899D6] num-tabular">
                            {speakingReport.wpm} WPM
                          </p>
                        )}
                      </div>
                      <div className="rounded-xl bg-[#F7F7F7] p-2 flex flex-col justify-center">
                        <p className="eyebrow-track text-[#777777]">Est. Band</p>
                        {canSaveSpeaking ? (
                          <p className="text-lg font-black text-[#58CC02] num-tabular">
                            {speakingReport.estimatedBand.toFixed(1)}
                          </p>
                        ) : (
                          <>
                            <p className="text-lg font-black text-[#AFAFAF] num-tabular">—</p>
                            {hasSpeakingAttemptData && (
                              <p className="text-[10px] font-bold text-[#777777]">Need 8s+</p>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {/* Spoiler-Guarded Band 8.0 Model Comparison */}
                    <div className="relative text-left rounded-2xl bg-[#F7F7F7] border-2 border-[#E5E5E5] p-3.5 space-y-1.5 overflow-hidden">
                      <div className="flex items-center justify-between">
                        <p className="eyebrow-track text-[#58CC02] flex items-center gap-1">
                          {canSaveSpeaking ? (
                            <Unlock className="w-3.5 h-3.5" />
                          ) : (
                            <Lock className="w-3.5 h-3.5 text-[#777777]" />
                          )}
                          <span>Band 8.0 Model Comparison</span>
                        </p>
                        {canSaveSpeaking && (
                          <button
                            type="button"
                            onClick={() => speakText(speakingDrill.band8Sample, 'en-GB')}
                            className="text-xs font-black text-[#1899D6] flex items-center gap-1"
                          >
                            <Volume2 className="w-3.5 h-3.5" /> Listen
                          </button>
                        )}
                      </div>

                      <div className={canSaveSpeaking ? 'spring-pop space-y-2' : 'relative'}>
                        <p
                          className={`text-xs font-bold text-[#3C3C3C] leading-relaxed transition-all duration-300 ${
                            canSaveSpeaking ? '' : 'blur-[5px] select-none pointer-events-none'
                          }`}
                        >
                          {speakingDrill.band8Sample}
                        </p>

                        {!canSaveSpeaking && (
                          <div className="absolute inset-0 flex items-center justify-center bg-white/85 rounded-xl px-3">
                            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border-2 border-[#E5E5E5] text-xs font-black text-[#3C3C3C] shadow-xs">
                              <Lock className="w-3.5 h-3.5 text-[#FF5C8D]" />
                              Complete your attempt to unlock Band 8.0 Model
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Bottom Sticky Action Dock + Duolingo-style Feedback Sheet */}
      {!finishedSummary && (
        <div
          className="border-t border-[#EFEFEF] bg-white px-4 pt-3"
          style={{ paddingBottom: 'calc(14px + env(safe-area-inset-bottom))' }}
        >
          <div className="max-w-3xl mx-auto space-y-2.5">
            {/* Instant Feedback & Distractor / Evidence Sheet (For MCQ / TFNG modes) */}
            {currentQuestion && feedbackState !== 'idle' && (
              <div
                className={`spring-pop rounded-2xl border-2 p-3.5 space-y-2 ${
                  feedbackState === 'correct'
                    ? 'bg-[#E6FBE0] border-[#58CC02]'
                    : 'bg-[#FFDFE0] border-[#FF4B4B]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p
                    className="text-sm font-black flex items-center gap-1.5"
                    style={{ color: feedbackState === 'correct' ? '#46A302' : '#EA2B2B' }}
                  >
                    {feedbackState === 'correct' ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>Exact IELTS Match!</span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>Not quite — check the IELTS clue:</span>
                      </>
                    )}
                  </p>
                  {mode === 'listening' && transcriptUnlocked && (
                    <button
                      type="button"
                      onClick={() => {
                        haptics.tap('light');
                        setShowTranscript(true);
                      }}
                      className="text-[11px] font-black text-[#1899D6] underline shrink-0"
                    >
                      View Transcript
                    </button>
                  )}
                </div>

                {/* Listening Distractor Trap Expose */}
                {listeningQuestion?.distractorTrap && (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white/85 px-2.5 py-1.5 text-xs font-extrabold border border-black/5">
                    <span className="eyebrow-track text-[#777777]">IELTS TRAP:</span>
                    <span className="px-1.5 py-0.5 rounded bg-[#FFDFE0] text-[#EA2B2B] line-through">
                      {listeningQuestion.distractorTrap.decoy}
                    </span>
                    <span className="text-[#777777]">→</span>
                    <span className="px-1.5 py-0.5 rounded bg-[#E6FBE0] text-[#2F6F00]">
                      ✓ {listeningQuestion.distractorTrap.trueValue}
                    </span>
                  </div>
                )}

                {/* Reading Evidence Quote */}
                {readingQuestion?.evidenceQuote && (
                  <p className="text-[11px] font-extrabold text-[#2F6F00] bg-white/80 px-2.5 py-1.5 rounded-xl border border-[#58CC02]/30">
                    Evidence: “{readingQuestion.evidenceQuote}”
                  </p>
                )}

                <p className="text-xs font-bold text-[#3C3C3C] leading-relaxed">
                  {feedbackState === 'correct'
                    ? currentQuestion.explanation
                    : (currentQuestion as { hint?: string }).hint || currentQuestion.explanation}
                </p>
              </div>
            )}

            {/* Mode-Specific Primary CTA */}
            {mode === 'writing' ? (
              writingSubmitted ? (
                <button
                  type="button"
                  onClick={handleCompleteWritingOrSpeaking}
                  className="btn-3d w-full py-3.5 rounded-2xl bg-[#58CC02] text-white font-black text-base"
                  style={{ ['--lip-color' as string]: '#46A302' }}
                >
                  Complete Writing Clinic (+35 XP)
                </button>
              ) : (
                <button
                  type="button"
                  disabled={wordsRemaining > 0}
                  onClick={() => {
                    haptics.success();
                    setWritingSubmitted(true);
                    setShowComparisonDrawer(true);
                  }}
                  className={`btn-3d w-full py-3.5 rounded-2xl font-black text-sm sm:text-base transition-colors ${
                    wordsRemaining > 0
                      ? 'bg-[#E5E5E5] text-[#AFAFAF] cursor-not-allowed'
                      : 'bg-[#CE82FF] text-white'
                  }`}
                  style={{
                    ['--lip-color' as string]: wordsRemaining > 0 ? '#D4D4D4' : '#A55EEA',
                  }}
                >
                  {wordsRemaining > 0
                    ? `Write ${wordsRemaining} more ${wordsRemaining === 1 ? 'word' : 'words'} to unlock submit`
                    : 'Submit & Grade Draft'}
                </button>
              )
            ) : mode === 'speaking' ? (
              <button
                type="button"
                disabled={!canSaveSpeaking}
                onClick={handleCompleteWritingOrSpeaking}
                className={`btn-3d w-full py-3.5 rounded-2xl font-black text-sm sm:text-base transition-colors ${
                  canSaveSpeaking
                    ? 'bg-[#FF5C8D] text-white'
                    : 'bg-[#E5E5E5] text-[#AFAFAF] cursor-not-allowed'
                }`}
                style={{
                  ['--lip-color' as string]: canSaveSpeaking ? '#D9386A' : '#D4D4D4',
                }}
              >
                <span ref={speakFooterCtaRef}>
                  {canSaveSpeaking
                    ? 'Save Speaking Drill (+35 XP)'
                    : isRecording
                    ? speakSeconds < 8
                      ? `Recording... (${Math.max(0, Math.ceil(8 - speakSeconds))}s left to unlock)`
                      : `Tap Stop above to unlock (${Math.floor(speakSeconds)}s)`
                    : speakSeconds > 0 && speakSeconds < 8
                    ? `Record at least 8s to save (${Math.floor(speakSeconds)}/8s)`
                    : 'Record at least 8s to save'}
                </span>
              </button>
            ) : feedbackState === 'correct' ? (
              <button
                type="button"
                onClick={handleAdvanceMcq}
                className="btn-3d w-full py-3.5 rounded-2xl bg-[#58CC02] text-white font-black text-base"
                style={{ ['--lip-color' as string]: '#46A302' }}
              >
                {stepIdx + 1 < totalSteps ? 'Next Question' : 'Complete Lesson'}
              </button>
            ) : (
              <button
                type="button"
                disabled={!selectedOption}
                onClick={handleCheckMcq}
                className="btn-3d w-full py-3.5 rounded-2xl font-black text-base transition-colors"
                style={{
                  backgroundColor: selectedOption ? accentHex : '#E5E5E5',
                  color: selectedOption ? '#FFFFFF' : '#AFAFAF',
                  ['--lip-color' as string]: selectedOption ? accentLipHex : '#D4D4D4',
                }}
              >
                {feedbackState === 'wrong' ? 'Check Again' : 'Check Answer'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
