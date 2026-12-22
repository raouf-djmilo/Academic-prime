import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  HelpCircle,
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
import {
  ListeningQuestion,
  ListeningTrapType,
  ReadingLesson,
  ReadingQuestion,
  ReadingTrapType,
  SkillId,
  SrsCard,
  UnitModule,
} from '../types/ielts';
import { ReadingLabView } from './ReadingLabView';
import { ReadingPassageReview, ReadingVocabMode } from './ReadingSubModes';
import { ListeningMapSvg } from './ListeningMapSvg';
import { ListeningTipsSheet } from './ListeningTipsSheet';
import { BlindDictationPanel } from './BlindDictationPanel';
import { InfiniteDrillPanel } from './InfiniteDrillPanel';
import {
  LessonFinishView,
  computeDynamicXp,
  resolvePaceTag,
} from './LessonFinishView';
import { getTopSessionMissedTrap } from '../lib/trapAnalytics';
import { computeReadingPace, getTopReadingMissedTrap } from '../lib/readingAnalytics';
import { computeLookupEta, isExamValid, LexiconEntry } from '../lib/lexiconEngine';
import { getCachedLexicon, loadIeltsLexicon } from '../lib/lexiconLoader';
import { ActiveWordTap, LexiconText, WordTapPopover } from './WordTapPopover';
import { gradeListeningAnswer } from '../lib/listeningGrader';
import type { ListeningAbilityState } from '../lib/proceduralListening';
import {
  Headphones3D,
  LoopBadgeIcon,
  Notepad3D,
  Signpost3D,
  TrapShield3D,
} from './Icons3D';
import listeningManifestRaw from '../data/listeningAudioManifest.json';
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
  initialListeningMode?: 'core' | 'bonus' | 'dictation' | 'infinite';
  initialReadingMode?: 'core' | 'bonus' | 'vocab' | 'passage_review';
  completedSkillsCount?: number;
  nextSkill?: { id: SkillId; label: string } | null;
  srsCards?: SrsCard[];
  earnedBonusKeys?: string[];
  telegramId?: string;
  userMeta?: Record<string, unknown>;
  alreadyMastered?: boolean;
  onRecordTrap?: (trapType: ListeningTrapType, isCorrect: boolean) => void;
  onRecordReadingTrap?: (trapType: ReadingTrapType, isCorrect: boolean) => void;
  onBonusXpEarned?: (xpDelta: number, key: string) => void;
  onInfiniteSprintComplete?: (patch: {
    ability: ListeningAbilityState;
    metaPatch: Record<string, unknown>;
    xpEarned: number;
    calibratedBand: number | null;
  }) => void;
  onSaveToSrs?: (entry: UnitModule['guidebookVocab'][number]) => void;
  onClose: () => void;
  onComplete: (result: LessonCompletionResult, openNextSkillId?: SkillId) => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E'];

interface ListeningManifestEntry {
  audioUrl: string;
  totalSec: number;
  sizeKb: number;
  accentCode: string;
  voices: string[];
  segments: { speaker: string; voice: string; startSec: number; endSec: number }[];
}

const LISTENING_MANIFEST = listeningManifestRaw as Record<string, ListeningManifestEntry>;

const SPECK_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];
const SPECK_COLORS = ['#22C55E', '#38BDF8', '#FBBF24', '#4ADE80'];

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

export function LessonModal({
  unit,
  mode,
  initialListeningMode = 'core',
  initialReadingMode = 'core',
  completedSkillsCount = 0,
  nextSkill = null,
  srsCards = [],
  earnedBonusKeys = [],
  telegramId = 'local-learner',
  userMeta,
  alreadyMastered = false,
  onRecordTrap,
  onRecordReadingTrap,
  onBonusXpEarned,
  onInfiniteSprintComplete,
  onSaveToSrs,
  onClose,
  onComplete,
}: LessonModalProps) {
  const startedAtRef = useRef(Date.now());
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [feedbackState, setFeedbackState] = useState<'idle' | 'correct' | 'wrong'>('idle');
  const [shakeCard, setShakeCard] = useState(false);
  const [firstTryCorrectCount, setFirstTryCorrectCount] = useState(0);
  const [missedStepIndices, setMissedStepIndices] = useState<number[]>([]);
  const [lessonDurationSec, setLessonDurationSec] = useState(0);
  const [examMode, setExamMode] = useState(false);
  const [subModeFinished, setSubModeFinished] = useState(false);
  const [showConfetti, setShowConfetti] = useState(false);
  const [finishedSummary, setFinishedSummary] = useState<LessonCompletionResult | null>(null);

  // Listening state (MP3 HTMLAudioElement primary + speechSynthesis fallback)
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<0.8 | 1.0 | 1.25>(1.0);
  const [activeTranscriptLine, setActiveTranscriptLine] = useState<number | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);
  const [showOfficialTips, setShowOfficialTips] = useState(false);
  const [transcriptLockToast, setTranscriptLockToast] = useState(false);
  const [gapInput, setGapInput] = useState('');
  const [gapWarning, setGapWarning] = useState<string | null>(null);
  const [audioElapsedSec, setAudioElapsedSec] = useState(0);
  const audioElapsedRef = useRef(0);
  const scrubberTimeRef = useRef<HTMLSpanElement | null>(null);
  const scrubberFillRef = useRef<HTMLDivElement | null>(null);
  const scrubberRangeRef = useRef<HTMLInputElement | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioCancelledRef = useRef(false);
  const audioTickerRef = useRef<number | null>(null);
  const [unlockedTranscriptAny, setUnlockedTranscriptAny] = useState(false);
  const [questionAttempts, setQuestionAttempts] = useState(0);
  const [showFullScriptConfirm, setShowFullScriptConfirm] = useState(false);
  const [listeningSet, setListeningSet] = useState<'core' | 'bonus' | 'dictation' | 'infinite'>(
    mode === 'listening' ? initialListeningMode : 'core'
  );
  const [readingMode, setReadingMode] = useState<'core' | 'bonus' | 'vocab' | 'passage_review'>(
    mode === 'reading' ? initialReadingMode : 'core'
  );
  const [passageLength, setPassageLength] = useState<'short' | 'long'>('short');
  const [longPassageData, setLongPassageData] = useState<ReadingLesson | null>(null);
  const [readingBonusFinished, setReadingBonusFinished] = useState<{ hits: number; total: number } | null>(null);
  const [sessionMissedReadingTraps, setSessionMissedReadingTraps] = useState<ReadingTrapType[]>([]);
  const [returnToFinishAfterReview, setReturnToFinishAfterReview] = useState(false);
  const [readingExamMode, setReadingExamMode] = useState(false);
  const [readingHintPeeks, setReadingHintPeeks] = useState(0);
  const [readingTotalLookups, setReadingTotalLookups] = useState(0);
  const readingLookupsRef = useRef<Map<number, Set<string>>>(new Map());
  const [transcriptLexicon, setTranscriptLexicon] = useState<Record<string, LexiconEntry> | null>(() =>
    getCachedLexicon()
  );
  const [activeTranscriptTap, setActiveTranscriptTap] = useState<ActiveWordTap | null>(null);

  const hasLongPassage = mode === 'reading' && ['unit-1', 'unit-2', 'unit-3', 'unit-4'].includes(unit.id);

  // Lazy-load Exam-length Passage B chunk ONLY when toggled (0 bytes on initial app boot!)
  useEffect(() => {
    if (mode !== 'reading' || passageLength !== 'long' || !hasLongPassage) return;
    let active = true;
    import('../data/readingExamPassages').then((mod) => {
      if (active) {
        setLongPassageData(mod.READING_EXAM_PASSAGES[unit.id] || null);
      }
    });
    return () => {
      active = false;
    };
  }, [mode, passageLength, hasLongPassage, unit.id]);

  // Lazy-load IELTS lexicon when Listening Transcript Review is opened
  useEffect(() => {
    if (mode !== 'listening' || !showTranscript || transcriptLexicon) return;
    let active = true;
    loadIeltsLexicon()
      .then((dict) => {
        if (active) setTranscriptLexicon(dict);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [mode, showTranscript, transcriptLexicon]);

  const activeReading: ReadingLesson =
    passageLength === 'long' && longPassageData ? longPassageData : unit.reading;
  const [bonusFinished, setBonusFinished] = useState<{ hits: number; total: number } | null>(null);
  const [sessionMissedTraps, setSessionMissedTraps] = useState<ListeningTrapType[]>([]);
  const [preReadLeft, setPreReadLeft] = useState(0);
  const preReadTimerRef = useRef<number | null>(null);
  const [loopingTurnIdx, setLoopingTurnIdx] = useState<number | null>(null);
  const loopBoundsRef = useRef<{ start: number; end: number } | null>(null);
  const loopPollRef = useRef<number | null>(null);
  const lastLoopSeekRef = useRef<number>(0);

  // Reading highlight & auto-scroll evidence ref (handled container-locally inside ReadingLabView)
  const [highlightedSentences, setHighlightedSentences] = useState<Record<string, boolean>>({});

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

  const manifestEntry = mode === 'listening' ? LISTENING_MANIFEST[unit.id] : undefined;

  // Compute Listening timeline segments (real ffprobe MP3 timestamps when available)
  const listeningTimeline = useMemo(() => {
    if (manifestEntry?.segments?.length === unit.listening.transcript.length && manifestEntry.totalSec > 0) {
      const segments = manifestEntry.segments.map((s) => ({
        start: s.startSec,
        end: s.endSec,
        dur: Math.max(0.2, Number((s.endSec - s.startSec).toFixed(2))),
      }));
      return { segments, totalSec: Math.max(1, manifestEntry.totalSec) };
    }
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
  }, [manifestEntry, unit.listening.transcript, playbackSpeed]);

  // Keep HTMLAudioElement playbackRate in sync
  useEffect(() => {
    if (audioElRef.current) {
      audioElRef.current.playbackRate = playbackSpeed;
    }
  }, [playbackSpeed]);

  // Smooth 120ms scrubber timer fallback while HTMLAudioElement plays (prevents 0:00 freeze on iOS WKWebView)
  useEffect(() => {
    if (!isPlayingAudio || !audioElRef.current) return;
    const id = window.setInterval(() => {
      const el = audioElRef.current;
      if (!el || el.paused || document.hidden) return;
      const cur = el.currentTime;
      updateScrubberDom(cur);
      const lineIdx = listeningTimeline.segments.findIndex(
        (seg) => cur >= seg.start && cur <= seg.end
      );
      if (lineIdx !== -1) setActiveTranscriptLine(lineIdx);
    }, 120);
    return () => window.clearInterval(id);
  }, [isPlayingAudio, listeningTimeline.segments]);

  // Reset scroll position on step change so Q • FOCUS never clips under sticky audio card
  useEffect(() => {
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, [stepIdx, listeningSet, finishedSummary, bonusFinished]);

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
      if (preReadTimerRef.current) window.clearInterval(preReadTimerRef.current);
      if (loopPollRef.current) window.clearInterval(loopPollRef.current);
      loopBoundsRef.current = null;
      if (audioElRef.current) {
        audioElRef.current.pause();
        audioElRef.current.src = '';
        audioElRef.current = null;
      }
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      window.speechSynthesis?.cancel();
      stopSpeakingCapture();
      if (recordedBlobUrlRef.current) {
        URL.revokeObjectURL(recordedBlobUrlRef.current);
        recordedBlobUrlRef.current = null;
      }
    };
  }, []);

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
    if (scrubberRangeRef.current) {
      scrubberRangeRef.current.value = String(Math.min(listeningTimeline.totalSec, sec));
    }
  };

  const ensureHtmlAudio = (): HTMLAudioElement | null => {
    if (!manifestEntry?.audioUrl) return null;
    if (!audioElRef.current) {
      const audio = new Audio();
      audio.preload = 'none';
      audio.setAttribute('playsinline', 'true');
      audio.src = manifestEntry.audioUrl;
      audio.playbackRate = playbackSpeed;
      audio.addEventListener('timeupdate', () => {
        const cur = audio.currentTime;
        updateScrubberDom(cur);
        const lineIdx = listeningTimeline.segments.findIndex(
          (seg) => cur >= seg.start && cur <= seg.end
        );
        if (lineIdx !== -1) setActiveTranscriptLine(lineIdx);
      });
      audio.addEventListener('ended', () => {
        updateScrubberDom(listeningTimeline.totalSec);
        setAudioElapsedSec(listeningTimeline.totalSec);
        setIsPlayingAudio(false);
        setActiveTranscriptLine(null);
      });
      audio.addEventListener('error', () => {
        setIsPlayingAudio(false);
      });
      audioElRef.current = audio;
    }
    return audioElRef.current;
  };

  const clearPreReadTimer = () => {
    if (preReadTimerRef.current) {
      window.clearInterval(preReadTimerRef.current);
      preReadTimerRef.current = null;
    }
    setPreReadLeft(0);
  };

  const stopSentenceLoop = () => {
    if (loopPollRef.current) {
      window.clearInterval(loopPollRef.current);
      loopPollRef.current = null;
    }
    loopBoundsRef.current = null;
    setLoopingTurnIdx(null);
  };

  const startPreReadCountdown = () => {
    clearPreReadTimer();
    setPreReadLeft(15);
    let remaining = 15;
    preReadTimerRef.current = window.setInterval(() => {
      if (document.hidden) return;
      remaining -= 1;
      if (remaining <= 0) {
        clearPreReadTimer();
        haptics.tap('light');
        seekAndPlayAudio(0, 0);
      } else {
        setPreReadLeft(remaining);
      }
    }, 1000);
  };

  const toggleSentenceLoop = (idx: number, seg: { start: number; end: number }) => {
    haptics.tap('light');
    if (loopingTurnIdx === idx) {
      stopSentenceLoop();
      return;
    }
    stopSentenceLoop();
    setLoopingTurnIdx(idx);
    loopBoundsRef.current = { start: seg.start, end: seg.end };
    lastLoopSeekRef.current = Date.now();
    seekAndPlayAudio(seg.start, idx);

    loopPollRef.current = window.setInterval(() => {
      if (document.hidden || !loopBoundsRef.current) return;
      const audio = audioElRef.current;
      if (!audio || audio.paused) return;
      const now = Date.now();
      if (now - lastLoopSeekRef.current < 250) return;
      if (audio.currentTime >= loopBoundsRef.current.end - 0.05) {
        lastLoopSeekRef.current = now;
        audio.currentTime = loopBoundsRef.current.start;
        updateScrubberDom(loopBoundsRef.current.start);
      }
    }, 120);
  };

  const stopAudioPlayback = () => {
    audioCancelledRef.current = true;
    clearPreReadTimer();
    stopSentenceLoop();
    if (audioTickerRef.current) {
      window.clearInterval(audioTickerRef.current);
      audioTickerRef.current = null;
    }
    if (audioElRef.current && !audioElRef.current.paused) {
      audioElRef.current.pause();
    }
    window.speechSynthesis?.cancel();
    setAudioElapsedSec(audioElapsedRef.current);
    setIsPlayingAudio(false);
    setActiveTranscriptLine(null);
  };

  const seekAndPlayAudio = async (targetSec: number, startIdx?: number) => {
    const safeSec = Math.max(0, Math.min(listeningTimeline.totalSec - 0.1, targetSec));
    const audio = ensureHtmlAudio();
    if (audio) {
      try {
        audio.playbackRate = playbackSpeed;
        audio.currentTime = safeSec;
        updateScrubberDom(safeSec);
        setAudioElapsedSec(safeSec);
        setIsPlayingAudio(true);
        const idx =
          startIdx !== undefined
            ? startIdx
            : listeningTimeline.segments.findIndex((seg) => safeSec >= seg.start && safeSec <= seg.end);
        if (idx !== -1) setActiveTranscriptLine(idx);
        await audio.play();
        return;
      } catch {
        // Fallback to speechSynthesis below if MP3 fails
      }
    }
    const idx =
      startIdx !== undefined
        ? startIdx
        : Math.max(
            0,
            listeningTimeline.segments.findIndex((seg) => safeSec >= seg.start && safeSec < seg.end)
          );
    playListeningFromIndex(idx === -1 ? 0 : idx, safeSec);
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
    clearPreReadTimer();
    if (isPlayingAudio) {
      stopAudioPlayback();
      return;
    }
    const curElapsed = audioElapsedRef.current;
    const targetSec = curElapsed >= listeningTimeline.totalSec - 0.3 ? 0 : curElapsed;
    seekAndPlayAudio(targetSec);
  };

  const rewindListening5s = () => {
    haptics.tap('light');
    const targetSec = Math.max(0, Number((audioElapsedRef.current - 5).toFixed(1)));
    updateScrubberDom(targetSec);
    setAudioElapsedSec(targetSec);
    if (audioElRef.current) {
      audioElRef.current.currentTime = targetSec;
    }
    if (isPlayingAudio) {
      seekAndPlayAudio(targetSec);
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

  // Determine total steps (Core vs optional Bonus Pack)
  const bonusQuestions = unit.listening.bonusQuestions || [];
  const dictationItems = unit.listening.dictationItems || [];
  const isBonusListening = mode === 'listening' && listeningSet === 'bonus';
  const isDictationListening = mode === 'listening' && listeningSet === 'dictation';
  const isInfiniteListening = mode === 'listening' && listeningSet === 'infinite';
  const readingBonusQuestions = activeReading.bonusQuestions || [];
  const readingVocabSpots = activeReading.vocabSpots || [];
  const isBonusReading = mode === 'reading' && readingMode === 'bonus';
  const isVocabReading = mode === 'reading' && readingMode === 'vocab';
  const isReviewReading = mode === 'reading' && readingMode === 'passage_review';

  const questionsList =
    mode === 'listening'
      ? isBonusListening
        ? bonusQuestions
        : unit.listening.questions
      : mode === 'reading'
      ? isBonusReading
        ? readingBonusQuestions
        : activeReading.questions
      : mode === 'checkpoint'
      ? unit.checkpointQuestions
      : [];

  const totalSteps = mode === 'writing' || mode === 'speaking' ? 1 : questionsList.length;
  const progressPct =
    finishedSummary || bonusFinished || readingBonusFinished || subModeFinished || isReviewReading
      ? 100
      : mode === 'writing'
      ? writingSubmitted
        ? 100
        : Math.max(12, Math.min(90, Math.round(((writingDraft.trim().split(/\s+/).filter(Boolean).length) / unit.writing.minWords) * 85)))
      : Math.max(10, Math.round(((stepIdx + (feedbackState === 'correct' ? 1 : 0)) / Math.max(1, totalSteps)) * 100));

  const currentQuestion = questionsList[stepIdx];

  const pauseListeningInPlace = () => {
    if (audioElRef.current && !audioElRef.current.paused) {
      const cur = audioElRef.current.currentTime;
      audioElRef.current.pause();
      if (!audioElRef.current.ended) {
        updateScrubberDom(cur);
        setAudioElapsedSec(cur);
      }
      setIsPlayingAudio(false);
      setActiveTranscriptLine(null);
      return;
    }
    if (isPlayingAudio) {
      stopAudioPlayback();
    }
  };

  const handleCheckMcq = () => {
    if (!currentQuestion) return;
    if (mode === 'listening') {
      pauseListeningInPlace();
    }
    const isGap =
      (mode === 'listening' || mode === 'reading') &&
      (currentQuestion as ListeningQuestion | ReadingQuestion).type === 'gap_fill';
    if (isGap ? !gapInput.trim() : !selectedOption) return;

    let isRight = false;
    if (isGap) {
      const graded = gradeListeningAnswer(currentQuestion as ListeningQuestion, gapInput);
      if (!graded.matched && !graded.burnAttempt) {
        haptics.tap('light');
        setGapWarning(graded.message || 'Check formatting and try again.');
        return;
      }
      isRight = graded.matched;
      setGapWarning(!isRight ? graded.message || null : null);
    } else {
      isRight = Boolean(selectedOption) && selectedOption === currentQuestion.correctAnswer;
      setGapWarning(null);
    }

    if (isRight) {
      haptics.success();
      setFeedbackState('correct');
      if (questionAttempts === 0) {
        setFirstTryCorrectCount((c) => c + 1);
        if (mode === 'listening') {
          const lq = currentQuestion as ListeningQuestion;
          if (lq.trapType) onRecordTrap?.(lq.trapType, true);
          if (isBonusListening && !earnedBonusKeys.includes(lq.id)) {
            onBonusXpEarned?.(5, lq.id);
          }
        } else if (mode === 'reading') {
          const rq = currentQuestion as ReadingQuestion;
          if (rq.trapType) onRecordReadingTrap?.(rq.trapType, true);
          if (isBonusReading && !earnedBonusKeys.includes(rq.id)) {
            onBonusXpEarned?.(5, rq.id);
          }
        }
      }
      if (mode === 'listening' && stepIdx === totalSteps - 1) {
        setUnlockedTranscriptAny(true);
      }
    } else {
      haptics.error();
      const nextAttempts = questionAttempts + 1;
      setQuestionAttempts(nextAttempts);
      setFeedbackState('wrong');
      if (questionAttempts === 0) {
        setMissedStepIndices((prev) => (prev.includes(stepIdx) ? prev : [...prev, stepIdx]));
        if (mode === 'listening') {
          const lq = currentQuestion as ListeningQuestion;
          if (lq.trapType) {
            onRecordTrap?.(lq.trapType, false);
            setSessionMissedTraps((prev) => [...prev, lq.trapType!]);
          }
        } else if (mode === 'reading') {
          const rq = currentQuestion as ReadingQuestion;
          if (rq.trapType) {
            onRecordReadingTrap?.(rq.trapType, false);
            setSessionMissedReadingTraps((prev) => [...prev, rq.trapType!]);
          }
        }
      }
      if (mode === 'listening' && nextAttempts >= 2 && stepIdx === totalSteps - 1) {
        setUnlockedTranscriptAny(true);
      }
      setShakeCard(true);
      window.setTimeout(() => setShakeCard(false), 380);
    }
  };

  const openListeningMode = (target: 'core' | 'bonus' | 'dictation' | 'infinite') => {
    stopAudioPlayback();
    haptics.tap('light');
    setFinishedSummary(null);
    setBonusFinished(null);
    setSubModeFinished(false);
    setListeningSet(target);
    setGapWarning(null);
    setStepIdx(0);
    setSelectedOption(null);
    setGapInput('');
    setFeedbackState('idle');
    setQuestionAttempts(0);
    setFirstTryCorrectCount(0);
    setMissedStepIndices([]);
    setSessionMissedTraps([]);
    setShowTranscript(false);
    setShowFullScriptConfirm(false);
    setUnlockedTranscriptAny(target === 'bonus');
  };

  const openReadingMode = (target: 'core' | 'bonus' | 'vocab' | 'passage_review') => {
    haptics.tap('light');
    if (target === 'passage_review') {
      setReturnToFinishAfterReview(Boolean(finishedSummary));
      setReadingMode('passage_review');
      return;
    }
    setFinishedSummary(null);
    setReadingBonusFinished(null);
    setSubModeFinished(false);
    setReturnToFinishAfterReview(false);
    setReadingMode(target);
    setGapWarning(null);
    setStepIdx(0);
    setSelectedOption(null);
    setGapInput('');
    setFeedbackState('idle');
    setQuestionAttempts(0);
    setFirstTryCorrectCount(0);
    setMissedStepIndices([]);
    setSessionMissedReadingTraps([]);
    readingLookupsRef.current = new Map();
    setReadingTotalLookups(0);
    setReadingHintPeeks(0);
    if (target === 'bonus' || target === 'vocab') setReadingExamMode(false);
    startedAtRef.current = Date.now();
  };

  const resetReadingSessionTracking = () => {
    readingLookupsRef.current = new Map();
    setReadingTotalLookups(0);
    setReadingHintPeeks(0);
    setStepIdx(0);
    setSelectedOption(null);
    setGapInput('');
    setGapWarning(null);
    setFeedbackState('idle');
    setQuestionAttempts(0);
    setFirstTryCorrectCount(0);
    setMissedStepIndices([]);
    setSessionMissedReadingTraps([]);
    startedAtRef.current = Date.now();
  };

  const handleReadingWordLookup = (lemma: string) => {
    const clean = lemma.toLowerCase();
    if (!clean) return;
    const perQ = readingLookupsRef.current.get(stepIdx) || new Set<string>();
    if (!perQ.has(clean)) {
      perQ.add(clean);
      readingLookupsRef.current.set(stepIdx, perQ);
      let sum = 0;
      readingLookupsRef.current.forEach((s) => {
        sum += s.size;
      });
      setReadingTotalLookups(sum);
    }
  };

  const handleAdvanceMcq = () => {
    haptics.tap('light');
    if (stepIdx + 1 < totalSteps) {
      setStepIdx((i) => i + 1);
      setSelectedOption(null);
      setGapInput('');
      setFeedbackState('idle');
      setQuestionAttempts(0);
      setShowTranscript(false);
      setShowFullScriptConfirm(false);
      if (mode !== 'listening') {
        setAudioElapsedSec(0);
        audioElapsedRef.current = 0;
        stopAudioPlayback();
      } else {
        pauseListeningInPlace();
      }
    } else {
      stopAudioPlayback();
      if (isBonusListening) {
        setBonusFinished({ hits: firstTryCorrectCount, total: totalSteps });
        setShowConfetti(true);
        window.setTimeout(() => setShowConfetti(false), 1100);
        return;
      }
      if (isBonusReading) {
        setReadingBonusFinished({ hits: firstTryCorrectCount, total: totalSteps });
        setShowConfetti(true);
        window.setTimeout(() => setShowConfetti(false), 1100);
        return;
      }
      const elapsed = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
      setLessonDurationSec(elapsed);
      // Honest accuracy from first-attempt correct / total questions (NO fake Math.max floor!)
      const scorePercent = Math.round((firstTryCorrectCount / Math.max(1, totalSteps)) * 100);
      const dynamicXp = computeDynamicXp({
        accuracyPercent: scorePercent,
        examMode: mode === 'listening' ? examMode : false,
        isRepeatMastery: mode === 'checkpoint' ? false : alreadyMastered,
      });
      const result: LessonCompletionResult = {
        unitId: unit.id,
        mode,
        scorePercent,
        xpEarned: mode === 'checkpoint' ? Math.max(30, dynamicXp.total + 25) : dynamicXp.total,
        estimatedBandDelta: 0.0,
      };
      setShowConfetti(true);
      window.setTimeout(() => setShowConfetti(false), 1250);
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
    const elapsed = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
    setLessonDurationSec(elapsed);
    setShowConfetti(true);
    window.setTimeout(() => setShowConfetti(false), 1250);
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
      : `Unit ${unit.number} Checkpoint Mock`;

  const listeningQuestion = mode === 'listening' ? (currentQuestion as ListeningQuestion | undefined) : undefined;
  const readingQuestion = mode === 'reading' ? (currentQuestion as ReadingQuestion | undefined) : undefined;
  const isFinalQuestion = stepIdx === totalSteps - 1;
  const answerRevealed =
    feedbackState === 'correct' || (feedbackState === 'wrong' && questionAttempts >= 2);
  // Prevent spoilers: full Script only auto-unlocks after final Q is revealed (or explicit opt-in after answering earlier Q)
  const transcriptUnlocked =
    mode === 'listening' &&
    ((isFinalQuestion && answerRevealed) || unlockedTranscriptAny || (answerRevealed && showFullScriptConfirm));
  const canCheckMcq =
    (mode === 'listening' && listeningQuestion?.type === 'gap_fill') ||
    (mode === 'reading' && readingQuestion?.type === 'gap_fill')
      ? Boolean(gapInput.trim())
      : Boolean(selectedOption);

  // Locate exact turn timestamp for Replay Clue
  const clueTurnIdx = listeningQuestion
    ? unit.listening.transcript.findIndex((seg) => {
        const lower = seg.line.toLowerCase();
        const ans = listeningQuestion.distractorTrap?.transcriptAnswerPhrase?.toLowerCase();
        const dec = listeningQuestion.distractorTrap?.transcriptDecoyPhrase?.toLowerCase();
        return (ans && lower.includes(ans)) || (dec && lower.includes(dec));
      })
    : -1;
  const clueStartSec =
    clueTurnIdx !== -1 ? listeningTimeline.segments[clueTurnIdx]?.start ?? null : null;

  const wordsRemaining =
    mode === 'writing' && writingReport
      ? Math.max(0, unit.writing.minWords - writingReport.wordCount)
      : 0;

  return (
    <div className="fixed inset-0 z-50 bg-white flex flex-col pt-safe overflow-x-clip">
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

      {/* Main Lesson Content (extra bottom clearance for mobile Listening + Reading) */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto px-4"
        style={{
          paddingBottom:
            mode === 'listening'
              ? 'calc(124px + env(safe-area-inset-bottom, 0px))'
              : mode === 'reading'
              ? '28px'
              : '24px',
        }}
      >
        <div className={`max-w-3xl mx-auto pt-1 ${mode === 'listening' ? 'space-y-2.5' : 'space-y-4'}`}>
          {finishedSummary && !isReviewReading ? (() => {
            const isMcqMode = mode === 'listening' || mode === 'reading' || mode === 'checkpoint';
            // Fix 3/4 vs 2/4 mismatch: only add +1 if this skill was NOT already mastered (>=100)!
            const projectedCount =
              mode === 'checkpoint' || alreadyMastered
                ? completedSkillsCount
                : Math.min(4, completedSkillsCount + 1);
            const allFourDone = projectedCount >= 4;
            const shortModeTitle =
              mode === 'listening'
                ? 'Listening'
                : mode === 'reading'
                ? 'Reading'
                : mode === 'writing'
                ? 'Writing'
                : mode === 'speaking'
                ? 'Speaking'
                : 'Checkpoint';
            const readingPace =
              mode === 'reading'
                ? computeReadingPace(activeReading.wordCount, lessonDurationSec, totalSteps)
                : null;
            const readingEtaWeightedPct =
              mode === 'reading'
                ? Math.round(
                    (Array.from({ length: totalSteps }).reduce<number>((sum, _, qIdx) => {
                      const hitFirstTry = !missedStepIndices.includes(qIdx) ? 1 : 0;
                      const qLookups = readingLookupsRef.current.get(qIdx)?.size || 0;
                      return sum + hitFirstTry * computeLookupEta(qLookups);
                    }, 0) /
                      Math.max(1, totalSteps)) *
                      100
                  )
                : finishedSummary.scorePercent;
            const readingExamOk =
              mode === 'reading' && readingExamMode
                ? isExamValid({
                    examMode: true,
                    totalLookups: readingTotalLookups,
                    hintPeeks: readingHintPeeks,
                    paceOk: !readingPace?.isQuickRecall,
                  })
                : true;
            const shouldRetryReadingFirst =
              mode === 'reading' && !alreadyMastered && finishedSummary.scorePercent < 50;
            const paceTag = readingPace
              ? readingPace.paceTag
              : resolvePaceTag(
                  lessonDurationSec,
                  mode === 'listening' ? listeningTimeline.totalSec : undefined
                );
            // Honest Mastery Gate: never award Mastered on Quick Recall, heavy lookups, or failed Exam integrity!
            const isHonestMastery =
              finishedSummary.scorePercent >= 90 &&
              !(
                (mode === 'listening' || mode === 'reading') &&
                paceTag === 'Quick Recall'
              ) &&
              (mode !== 'reading' || (readingEtaWeightedPct >= 90 && readingExamOk));
            const finishHeading = isHonestMastery
              ? `${shortModeTitle} Mastered`
              : `${shortModeTitle} Complete`;
            const readingMetaLine = readingPace
              ? readingExamMode
                ? `${readingPace.wpm} WPM • ${readingExamOk ? 'Exam Verified' : 'Exam Unverified'}`
                : readingTotalLookups > 0
                ? `${readingPace.wpm} WPM • ${readingTotalLookups} lookup${readingTotalLookups === 1 ? '' : 's'}`
                : `${readingPace.wpm} WPM est. • ${activeReading.wordCount} words`
              : null;
            const xpObj =
              mode === 'checkpoint'
                ? { total: finishedSummary.xpEarned, subLabel: 'Mock bonus' }
                : computeDynamicXp({
                    accuracyPercent: finishedSummary.scorePercent,
                    examMode: mode === 'listening' ? examMode : false,
                    isRepeatMastery: alreadyMastered,
                  });
            const topMissed =
              mode === 'listening'
                ? getTopSessionMissedTrap(sessionMissedTraps)
                : mode === 'reading'
                ? getTopReadingMissedTrap(sessionMissedReadingTraps)
                : null;

            return (
              <LessonFinishView
                eyebrow={
                  allFourDone
                    ? `UNIT ${unit.number} COMPLETE`
                    : `UNIT ${unit.number} • ${projectedCount} / 4 DONE`
                }
                title={finishHeading}
                accuracyPercent={finishedSummary.scorePercent}
                hits={isMcqMode ? firstTryCorrectCount : 1}
                total={isMcqMode ? totalSteps : 1}
                elapsedSec={lessonDurationSec}
                xp={xpObj}
                paceTag={paceTag}
                reviewFocusLabel={topMissed?.label || null}
                secondaryMetaLine={readingMetaLine}
                primaryCtaLabel={
                  shouldRetryReadingFirst
                    ? 'Retry Reading'
                    : nextSkill
                    ? `Next: ${nextSkill.label}`
                    : 'Back to Unit'
                }
                onPrimaryCta={() =>
                  shouldRetryReadingFirst
                    ? openReadingMode('core')
                    : onComplete(finishedSummary, nextSkill?.id)
                }
                secondaryBtnLabel={
                  shouldRetryReadingFirst && nextSkill ? `Next: ${nextSkill.label}` : null
                }
                onSecondaryBtn={
                  shouldRetryReadingFirst && nextSkill
                    ? () => onComplete(finishedSummary, nextSkill.id)
                    : undefined
                }
                bonusCount={
                  mode === 'listening'
                    ? bonusQuestions.length
                    : mode === 'reading'
                    ? readingBonusQuestions.length
                    : 0
                }
                onOpenBonus={
                  mode === 'listening' && bonusQuestions.length > 0
                    ? () => openListeningMode('bonus')
                    : mode === 'reading' && readingBonusQuestions.length > 0
                    ? () => openReadingMode('bonus')
                    : undefined
                }
                dictationCount={mode === 'listening' ? dictationItems.length : 0}
                onOpenDictation={
                  mode === 'listening' && dictationItems.length > 0
                    ? () => openListeningMode('dictation')
                    : undefined
                }
                vocabCount={mode === 'reading' ? readingVocabSpots.length : 0}
                onOpenVocab={
                  mode === 'reading' && readingVocabSpots.length > 0
                    ? () => openReadingMode('vocab')
                    : undefined
                }
                onOpenInfinite={
                  mode === 'listening' ? () => openListeningMode('infinite') : undefined
                }
                reviewBtnLabel={
                  mode === 'reading'
                    ? 'Review Passage'
                    : mode === 'listening' && (missedStepIndices.length > 0 || Boolean(manifestEntry))
                    ? missedStepIndices.length > 0
                      ? 'Review Mistakes'
                      : 'View Script'
                    : null
                }
                onReviewBtn={
                  mode === 'reading'
                    ? () => openReadingMode('passage_review')
                    : mode === 'listening' && (missedStepIndices.length > 0 || Boolean(manifestEntry))
                    ? () => {
                        haptics.tap('light');
                        setFinishedSummary(null);
                        setListeningSet('core');
                        setStepIdx(missedStepIndices.length > 0 ? missedStepIndices[0] : 0);
                        setFeedbackState('idle');
                        setSelectedOption(null);
                        setGapInput('');
                        setQuestionAttempts(0);
                        setUnlockedTranscriptAny(true);
                        setShowTranscript(true);
                      }
                    : undefined
                }
              />
            );
          })() : (
            <>
              {/* ================= LISTENING STUDIO (Compact Audio Deck + Bonus + Infinite + Dictation) ================= */}
              {mode === 'listening' && isInfiniteListening && (
                <InfiniteDrillPanel
                  unitId={unit.id}
                  telegramId={telegramId}
                  userMeta={userMeta}
                  onRecordTrap={onRecordTrap}
                  onSprintStateChange={onInfiniteSprintComplete}
                  onFinishChange={setSubModeFinished}
                  onClose={() => openListeningMode('core')}
                />
              )}

              {mode === 'listening' && isDictationListening && (
                <BlindDictationPanel
                  audioUrl={manifestEntry?.audioUrl}
                  accentLang={unit.listening.accentLang}
                  transcript={unit.listening.transcript}
                  segments={listeningTimeline.segments}
                  items={dictationItems}
                  onFinishChange={setSubModeFinished}
                  onClose={() => openListeningMode('core')}
                  onComplete={(hits, total) => {
                    if (hits > 0 && total > 0) {
                      onBonusXpEarned?.(hits >= total ? 10 : 5, `${unit.id}:dictation`);
                    }
                  }}
                />
              )}

              {mode === 'listening' && isBonusListening && bonusFinished && (() => {
                const bAcc = Math.round((bonusFinished.hits / Math.max(1, bonusFinished.total)) * 100);
                const bElapsed = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
                const bPace = resolvePaceTag(bElapsed, listeningTimeline.totalSec);
                const bTopMissed = getTopSessionMissedTrap(sessionMissedTraps);
                const bXp = computeDynamicXp({ accuracyPercent: bAcc, examMode: false });
                return (
                  <LessonFinishView
                    eyebrow={`UNIT ${unit.number} BONUS DRILL`}
                    title={bAcc >= 90 && bPace !== 'Quick Recall' ? 'Bonus Mastered' : 'Bonus Complete'}
                    accuracyPercent={bAcc}
                    hits={bonusFinished.hits}
                    total={bonusFinished.total}
                    elapsedSec={bElapsed}
                    xp={bXp}
                    paceTag={bPace}
                    reviewFocusLabel={bTopMissed?.label || null}
                    primaryCtaLabel="Done"
                    onPrimaryCta={() => onClose()}
                    dictationCount={dictationItems.length}
                    onOpenDictation={
                      dictationItems.length > 0 ? () => openListeningMode('dictation') : undefined
                    }
                    onOpenInfinite={() => openListeningMode('infinite')}
                  />
                );
              })()}

              {mode === 'listening' && !isDictationListening && !isInfiniteListening && !bonusFinished && listeningQuestion && (
                <div className="space-y-2">
                  {/* Compact Sticky Audio Deck (~96px max — keeps Q + all A-D visible above footer!) */}
                  <div
                    className="sticky top-0 z-20 card-3d rounded-2xl bg-[#F0FAFF] border-[#84D8FF] px-3 py-2 space-y-1.5"
                    style={{ ['--lip-color' as string]: '#1899D6', borderBottomWidth: '3px' }}
                  >
                    {/* Row 1: Single non-wrapping control row (zero 360px overflow) */}
                    <div className="flex items-center justify-between gap-1.5 flex-nowrap">
                      <div className="flex items-center gap-1 min-w-0">
                        <span className="px-2 py-0.5 rounded-lg bg-white border border-[#84D8FF] text-[10px] font-black text-[#1899D6] uppercase tracking-wider whitespace-nowrap shrink-0">
                          {isBonusListening ? 'Bonus • ' : ''}
                          {unit.listening.partLabel || 'Part 1'} • {unit.listening.accentCode || 'UK'}
                        </span>
                        {isBonusListening && (
                          <button
                            type="button"
                            onClick={() => openListeningMode('core')}
                            className="h-6 px-2 rounded-full bg-white border border-[#CBD5E1] text-[10px] font-extrabold text-[#475569] whitespace-nowrap shrink-0"
                          >
                            Core
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={examMode}
                          onClick={() => {
                            haptics.tap('light');
                            setPlaybackSpeed((s) => (s === 1.0 ? 1.25 : s === 1.25 ? 0.8 : 1.0));
                          }}
                          className={`h-7 px-2 rounded-lg border text-[11px] font-black num-tabular whitespace-nowrap ${
                            examMode
                              ? 'bg-[#F7F7F7] border-[#E5E5E5] text-[#AFAFAF] cursor-not-allowed'
                              : 'bg-white border-[#84D8FF] text-[#1899D6]'
                          }`}
                          title="Playback speed"
                        >
                          {examMode ? '1x' : `${playbackSpeed}x`}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            haptics.tap('light');
                            setExamMode((prev) => {
                              const next = !prev;
                              if (next) {
                                setPlaybackSpeed(1.0);
                                if (!isFinalQuestion) setShowTranscript(false);
                                if (!isPlayingAudio && audioElapsedRef.current < 0.2) {
                                  startPreReadCountdown();
                                }
                              } else {
                                clearPreReadTimer();
                              }
                              return next;
                            });
                          }}
                          className={`h-7 px-2 rounded-lg border text-[11px] font-black whitespace-nowrap transition-colors ${
                            examMode
                              ? 'bg-[#FFF9DB] border-[#FFC800] text-[#8C5A00]'
                              : 'bg-white border-[#84D8FF] text-[#777777]'
                          }`}
                          title="Exam Mode: 15s pre-read, 1x speed, no rewind, script locked"
                        >
                          Exam
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            haptics.tap('light');
                            setShowOfficialTips(true);
                          }}
                          aria-label="Listening rules and tips"
                          className="liquid-glass-bar liquid-glass-circle liquid-glass-press w-7 h-7 flex items-center justify-center text-[#0284C7] shrink-0"
                        >
                          <HelpCircle className="relative z-10 w-3.5 h-3.5" strokeWidth={2.5} />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            if (examMode && !(isFinalQuestion && answerRevealed)) {
                              haptics.tap('light');
                              setTranscriptLockToast(true);
                              window.setTimeout(() => setTranscriptLockToast(false), 2000);
                              return;
                            }
                            if (!transcriptUnlocked) {
                              if (answerRevealed && !isFinalQuestion) {
                                haptics.tap('light');
                                setShowFullScriptConfirm(true);
                                setShowTranscript(true);
                                return;
                              }
                              haptics.tap('light');
                              setTranscriptLockToast(true);
                              window.setTimeout(() => setTranscriptLockToast(false), 2000);
                              return;
                            }
                            haptics.tap('light');
                            setShowTranscript((t) => !t);
                          }}
                          className={`h-7 px-2 rounded-lg border text-[11px] font-black flex items-center gap-1 whitespace-nowrap transition-colors ${
                            !transcriptUnlocked || (examMode && !(isFinalQuestion && answerRevealed))
                              ? 'bg-[#F7F7F7] border-[#E5E5E5] text-[#AFAFAF]'
                              : showTranscript
                              ? 'bg-[#DDF4FF] border-[#1CB0F6] text-[#1899D6]'
                              : 'bg-white border-[#84D8FF] text-[#1899D6]'
                          }`}
                        >
                          {!transcriptUnlocked || (examMode && !(isFinalQuestion && answerRevealed)) ? (
                            <Lock className="w-3 h-3" />
                          ) : showTranscript ? (
                            <EyeOff className="w-3 h-3" />
                          ) : (
                            <Eye className="w-3 h-3" />
                          )}
                          <span>{showTranscript ? 'Hide' : 'Script'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Slim 15s Exam Pre-Read Countdown Bar (amber pulse in final 3s) */}
                    {examMode && preReadLeft > 0 && !isPlayingAudio && (
                      <div
                        className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border transition-colors ${
                          preReadLeft <= 3
                            ? 'bg-[#FEF3C7] border-[#F59E0B] preread-amber-pulse'
                            : 'bg-[#FFF9DB] border-[#F5D96B]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span
                            className={`text-[11px] font-black num-tabular whitespace-nowrap ${
                              preReadLeft <= 3 ? 'text-[#B45309]' : 'text-[#8C5A00]'
                            }`}
                          >
                            {preReadLeft}s Pre-Read
                          </span>
                          <div className="flex-1 h-1.5 rounded-full bg-[#FDE68A] overflow-hidden">
                            <div
                              className={`h-full transition-all duration-1000 linear ${
                                preReadLeft <= 3 ? 'bg-[#EA580C]' : 'bg-[#D97706]'
                              }`}
                              style={{ width: `${Math.round((preReadLeft / 15) * 100)}%` }}
                            />
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            haptics.tap('light');
                            clearPreReadTimer();
                            seekAndPlayAudio(0, 0);
                          }}
                          className="px-2 py-0.5 rounded-lg bg-[#0F172A] text-white text-[10px] font-black whitespace-nowrap shrink-0"
                        >
                          Start Now
                        </button>
                      </div>
                    )}

                    {/* Row 2: Compact 38px Play/Pause + Slim Interactive Scrubber + -5s */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={toggleListeningDialogue}
                        className="btn-3d w-9 h-9 rounded-xl bg-[#1CB0F6] text-white flex items-center justify-center shrink-0"
                        style={{ ['--lip-color' as string]: '#1899D6', ['--lip-height' as string]: '3px' }}
                        aria-label={isPlayingAudio ? 'Pause audio' : 'Play audio'}
                      >
                        {isPlayingAudio ? (
                          <Pause className="w-4 h-4 fill-current" />
                        ) : (
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        )}
                      </button>

                      <div className="flex-1 min-w-0 space-y-0.5">
                        <div className="relative h-4 flex items-center">
                          <div className="w-full h-2 rounded-full bg-[#D1ECFC] overflow-hidden">
                            <div
                              ref={scrubberFillRef}
                              className="h-full rounded-full bg-[#1CB0F6]"
                              style={{
                                width: `${Math.min(
                                  100,
                                  Math.round((audioElapsedSec / listeningTimeline.totalSec) * 100)
                                )}%`,
                              }}
                            />
                          </div>
                          <input
                            ref={scrubberRangeRef}
                            type="range"
                            min={0}
                            max={listeningTimeline.totalSec}
                            step={0.1}
                            defaultValue={audioElapsedSec}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              updateScrubberDom(val);
                              setAudioElapsedSec(val);
                              if (audioElRef.current) {
                                audioElRef.current.currentTime = val;
                              }
                            }}
                            aria-label="Audio scrubber"
                            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                          />
                        </div>
                        <div className="flex items-center justify-between text-[10px] font-black num-tabular leading-none">
                          <span ref={scrubberTimeRef} className="text-[#1899D6]">
                            {formatClock(audioElapsedSec)}
                          </span>
                          <span className="text-[#777777] truncate max-w-[62%]">
                            {unit.listening.title}
                          </span>
                          <span className="text-[#777777]">
                            {formatClock(listeningTimeline.totalSec)}
                          </span>
                        </div>
                      </div>

                      {!examMode && (
                        <button
                          type="button"
                          onClick={rewindListening5s}
                          className="h-8 px-2 rounded-xl bg-white border border-[#84D8FF] text-[11px] font-black text-[#1899D6] flex items-center gap-0.5 shrink-0 active:scale-95"
                          title="Replay -5 seconds"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>5s</span>
                        </button>
                      )}
                    </div>

                    {transcriptLockToast && (
                      <p className="text-[11px] font-extrabold text-[#1899D6] bg-white px-2 py-1 rounded-lg border border-[#BDE8FF]">
                        Script unlocks after Q{totalSteps}.
                      </p>
                    )}

                    {/* Calm single-line optional drill pills (mobile-safe, hidden in Exam Mode) */}
                    {!isBonusListening && !examMode && (
                      <div className="flex items-center gap-1.5 pt-0.5 overflow-x-auto no-scrollbar">
                        <button
                          type="button"
                          onClick={() => openListeningMode('infinite')}
                          className="h-6 px-2.5 rounded-full bg-[#0284C7] text-white text-[10px] font-extrabold whitespace-nowrap shrink-0"
                        >
                          Infinite Drills
                        </button>
                        {bonusQuestions.length > 0 && (
                          <button
                            type="button"
                            onClick={() => openListeningMode('bonus')}
                            className="h-6 px-2.5 rounded-full bg-white border border-[#BAE6FD] text-[10px] font-extrabold text-[#0284C7] whitespace-nowrap shrink-0"
                          >
                            +{bonusQuestions.length} Bonus
                          </button>
                        )}
                        {dictationItems.length > 0 && (
                          <button
                            type="button"
                            onClick={() => openListeningMode('dictation')}
                            className="h-6 px-2.5 rounded-full bg-white border border-[#BAE6FD] text-[10px] font-extrabold text-[#0284C7] whitespace-nowrap shrink-0"
                          >
                            Dictation ({dictationItems.length})
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Distraction-Free Micro Focus Label + Directional Slide-Fade Transition */}
                  <div
                    key={`lq-${listeningSet}-${stepIdx}`}
                    className={`q-slide-in space-y-2 pt-2 scroll-mt-36 ${shakeCard ? 'shake-error' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 eyebrow-track text-[#1899D6]">
                        {listeningQuestion.trapType === 'signposting' ? (
                          <Signpost3D size={18} />
                        ) : listeningQuestion.type === 'gap_fill' ? (
                          <Notepad3D size={18} />
                        ) : (
                          <Headphones3D size={18} />
                        )}
                        <span>
                          {isBonusListening ? 'Bonus ' : ''}Q{stepIdx + 1} / {totalSteps} •{' '}
                          {listeningQuestion.focusCue
                            ? `Focus: ${listeningQuestion.focusCue}`
                            : listeningQuestion.type === 'gap_fill'
                            ? 'Note Completion'
                            : listeningQuestion.type === 'speaker_match'
                            ? 'Speaker Match'
                            : 'Focus: Key Detail'}
                        </span>
                      </span>
                      {listeningQuestion.wordLimit && (
                        <span className="px-2 py-0.5 rounded-md bg-[#F7F7F7] border border-[#E5E5E5] text-[10px] font-black text-[#555555]">
                          {listeningQuestion.wordLimit}
                        </span>
                      )}
                    </div>

                    <h3 className="text-[15px] font-black text-[#3C3C3C] leading-snug">
                      {listeningQuestion.prompt}
                    </h3>

                    {listeningQuestion.type === 'map_pin' && (
                      <ListeningMapSvg
                        selectedPin={selectedOption}
                        correctPin={listeningQuestion.correctAnswer}
                        showFeedback={answerRevealed || feedbackState === 'wrong'}
                        disabled={answerRevealed}
                        onSelectPin={(pin) => {
                          setSelectedOption(pin);
                          if (feedbackState === 'wrong' && questionAttempts < 2) {
                            setFeedbackState('idle');
                          }
                        }}
                      />
                    )}

                    {listeningQuestion.type === 'gap_fill' ? (
                      <div className="space-y-1.5">
                        <input
                          type="text"
                          value={gapInput}
                          disabled={answerRevealed}
                          onChange={(e) => {
                            setGapInput(e.target.value);
                            setGapWarning(null);
                            if (feedbackState === 'wrong' && questionAttempts < 2) {
                              setFeedbackState('idle');
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && gapInput.trim() && !answerRevealed) {
                              handleCheckMcq();
                            }
                          }}
                          placeholder={listeningQuestion.placeholder || 'Type your answer...'}
                          className="w-full px-3.5 py-2.5 rounded-2xl border-2 text-sm sm:text-base font-extrabold text-[#3C3C3C] bg-white outline-none transition-colors"
                          style={{
                            borderColor:
                              feedbackState === 'correct'
                                ? '#58CC02'
                                : feedbackState === 'wrong'
                                ? '#FF4B4B'
                                : gapWarning
                                ? '#F59E0B'
                                : '#84D8FF',
                          }}
                        />
                        {gapWarning && feedbackState === 'idle' && (
                          <p className="text-[11px] font-extrabold text-[#92400E] bg-[#FFFBEB] border border-[#F59E0B] px-2.5 py-1.5 rounded-xl">
                            {gapWarning}
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-1.5">
                        {(listeningQuestion.options || []).map((opt, idx) => {
                          const isPicked = selectedOption === opt;
                          const showCorrect =
                            answerRevealed && opt === listeningQuestion.correctAnswer;
                          const showWrong =
                            feedbackState === 'wrong' &&
                            isPicked &&
                            opt !== listeningQuestion.correctAnswer;
                          const letter = OPTION_LETTERS[idx] || String(idx + 1);
                          return (
                            <button
                              key={opt}
                              type="button"
                              disabled={answerRevealed}
                              onClick={() => {
                                haptics.select();
                                setSelectedOption(opt);
                                if (feedbackState === 'wrong' && questionAttempts < 2) {
                                  setFeedbackState('idle');
                                }
                              }}
                              className={`card-3d card-3d-interactive w-full px-3 py-2 rounded-2xl text-left font-extrabold text-sm transition-colors flex items-center gap-2.5 ${
                                showCorrect && feedbackState === 'correct' ? 'correct-pop' : ''
                              }`}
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
                                borderBottomWidth: '3px',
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
                                className={`relative w-6 h-6 rounded-lg text-[11px] font-black flex items-center justify-center shrink-0 border ${
                                  showCorrect
                                    ? 'bg-[#58CC02] border-[#46A302] text-white'
                                    : showWrong
                                    ? 'bg-[#FF4B4B] border-[#EA2B2B] text-white'
                                    : isPicked
                                    ? 'bg-[#1CB0F6] border-[#1899D6] text-white'
                                    : 'bg-[#F7F7F7] border-[#E5E5E5] text-[#777777]'
                                }`}
                              >
                                {showCorrect ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : letter}
                                {showCorrect && feedbackState === 'correct' && (
                                  <span className="pointer-events-none absolute inset-0" aria-hidden="true">
                                    {SPECK_ANGLES.map((ang, si) => (
                                      <span
                                        key={ang}
                                        className="speck-burst-dot absolute left-1/2 top-1/2 w-1.5 h-1.5 rounded-full"
                                        style={{
                                          ['--ang' as string]: `${ang}deg`,
                                          backgroundColor: SPECK_COLORS[si % SPECK_COLORS.length],
                                        }}
                                      />
                                    ))}
                                  </span>
                                )}
                              </span>
                              <span className="flex-1 leading-snug">{opt}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Stage 3: Post-Answer Interactive Dialogue Transcript ("Ear-Training Autopsy") */}
                  {transcriptUnlocked && showTranscript && (
                    <div className="spring-pop rounded-2xl bg-white border-2 border-[#E5E5E5] p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 flex-nowrap">
                        <p className="eyebrow-track text-[#1899D6] whitespace-nowrap truncate">
                          Tap any line to replay
                        </p>
                        {manifestEntry && (
                          <span className="px-2 py-0.5 rounded-md bg-[#F0FAFF] border border-[#BDE8FF] text-[10px] font-black text-[#1899D6] whitespace-nowrap shrink-0">
                            MP3
                          </span>
                        )}
                      </div>

                      {!isFinalQuestion && (
                        <p className="text-[11px] font-bold text-[#8C5A00] bg-[#FFF9DB] border border-[#F5D96B] rounded-lg px-2 py-1">
                          Previewing full script — upcoming questions may appear below.
                        </p>
                      )}

                      <div className="space-y-1.5">
                        {unit.listening.transcript.map((item, idx) => {
                          const seg = listeningTimeline.segments[idx];
                          const isSpeakerA = idx === 0 || item.speaker === unit.listening.transcript[0].speaker;
                          const isActive = activeTranscriptLine === idx;
                          const isLooping = loopingTurnIdx === idx;
                          return (
                            <div
                              key={idx}
                              className={`w-full text-left rounded-xl p-2 border transition-colors ${
                                isLooping
                                  ? 'bg-[#E0F2FE] border-[#0284C7] ring-1 ring-[#38BDF8]/60'
                                  : isActive
                                  ? 'bg-[#DDF4FF] border-[#1CB0F6]'
                                  : 'bg-[#FAFAFA] border-[#EFEFEF] hover:border-[#84D8FF]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 mb-0.5">
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-black ${
                                    isSpeakerA
                                      ? 'bg-[#E5F6FF] text-[#1899D6]'
                                      : 'bg-[#F5ECFF] text-[#7E3AF2]'
                                  }`}
                                >
                                  {item.speaker}
                                </span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => toggleSentenceLoop(idx, seg)}
                                    aria-label={isLooping ? 'Stop A-B loop' : 'Loop this sentence'}
                                    aria-pressed={isLooping}
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-extrabold transition-colors ${
                                      isLooping
                                        ? 'bg-[#0284C7] border-[#0284C7] text-white'
                                        : 'bg-white border-[#E2E8F0] text-[#64748B] hover:border-[#7DD3FC] hover:text-[#0284C7]'
                                    }`}
                                  >
                                      <LoopBadgeIcon active={isLooping && isPlayingAudio} size={12} />
                                      <span>{isLooping ? 'A–B' : 'Loop'}</span>
                                    </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      haptics.tap('light');
                                      stopSentenceLoop();
                                      seekAndPlayAudio(seg.start, idx);
                                    }}
                                    className="inline-flex items-center gap-1 text-[10px] font-black text-[#1899D6] num-tabular"
                                  >
                                    <Play className="w-2.5 h-2.5 fill-current" />
                                    <span>{formatClock(seg.start)}</span>
                                  </button>
                                </div>
                              </div>
                              <div
                                role="button"
                                tabIndex={0}
                                onClick={() => {
                                  haptics.tap('light');
                                  stopSentenceLoop();
                                  seekAndPlayAudio(seg.start, idx);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    stopSentenceLoop();
                                    seekAndPlayAudio(seg.start, idx);
                                  }
                                }}
                                className="w-full text-left text-xs font-semibold text-[#3C3C3C] leading-relaxed cursor-pointer"
                              >
                                {transcriptLexicon && !listeningQuestion.distractorTrap?.transcriptAnswerPhrase && !listeningQuestion.distractorTrap?.transcriptDecoyPhrase ? (
                                  <LexiconText
                                    text={item.line}
                                    lexicon={transcriptLexicon}
                                    mode="transcript"
                                    onTapWord={setActiveTranscriptTap}
                                  />
                                ) : transcriptLexicon ? (
                                  (() => {
                                    const patterns: { phrase: string; kind: 'decoy' | 'answer' }[] = [];
                                    if (listeningQuestion.distractorTrap?.transcriptDecoyPhrase) {
                                      patterns.push({ phrase: listeningQuestion.distractorTrap.transcriptDecoyPhrase, kind: 'decoy' });
                                    }
                                    if (listeningQuestion.distractorTrap?.transcriptAnswerPhrase) {
                                      patterns.push({ phrase: listeningQuestion.distractorTrap.transcriptAnswerPhrase, kind: 'answer' });
                                    }
                                    const rx = new RegExp(`(${patterns.map((p) => escapeRegex(p.phrase)).join('|')})`, 'gi');
                                    const parts = item.line.split(rx);
                                    return parts.map((part, pi) => {
                                      const matched = patterns.find((p) => p.phrase.toLowerCase() === part.toLowerCase());
                                      if (!matched) {
                                        return (
                                          <LexiconText
                                            key={pi}
                                            text={part}
                                            lexicon={transcriptLexicon}
                                            mode="transcript"
                                            onTapWord={setActiveTranscriptTap}
                                          />
                                        );
                                      }
                                      return (
                                        <span
                                          key={pi}
                                          className={
                                            matched.kind === 'decoy'
                                              ? 'px-1 py-0.5 rounded bg-[#FFDFE0] text-[#EA2B2B] line-through font-extrabold'
                                              : 'px-1.5 py-0.5 rounded bg-[#E6FBE0] text-[#2F6F00] font-black border border-[#58CC02]/40'
                                          }
                                        >
                                          <LexiconText
                                            text={part}
                                            lexicon={transcriptLexicon}
                                            mode="transcript"
                                            onTapWord={setActiveTranscriptTap}
                                          />
                                        </span>
                                      );
                                    });
                                  })()
                                ) : (
                                  renderHighlightedTranscriptLine(
                                    item.line,
                                    listeningQuestion.distractorTrap?.transcriptDecoyPhrase,
                                    listeningQuestion.distractorTrap?.transcriptAnswerPhrase,
                                    answerRevealed
                                  )
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Paraphrase Bridge (clean 1 pair per row with crisp aligned arrow) */}
                      {unit.listening.paraphraseBridges && unit.listening.paraphraseBridges.length > 0 && (
                        <div className="rounded-xl bg-[#F3F8FF] border border-[#BDE8FF] p-2.5">
                          <p className="eyebrow-track text-[#1899D6] mb-1">PARAPHRASE BRIDGE</p>
                          <div className="divide-y divide-[#D6EBFF]">
                            {unit.listening.paraphraseBridges.map((pb, i) => (
                              <div
                                key={i}
                                className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5 py-1.5 text-[11px] font-bold text-[#3C3C3C]"
                              >
                                <span className="px-2 py-0.5 rounded-md bg-white border border-[#D4EAFB] leading-snug break-words">
                                  {pb.questionPhrase}
                                </span>
                                <ArrowLeftRight className="w-3.5 h-3.5 text-[#1899D6] shrink-0" strokeWidth={2.5} />
                                <span className="px-2 py-0.5 rounded-md bg-[#E6FBE0] text-[#2F6F00] leading-snug break-words">
                                  “{pb.audioPhrase}”
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* ================= READING LAB (4 Isolated Modes: Core | Bonus | Vocab | Review) ================= */}
              {mode === 'reading' && isReviewReading && (
                <ReadingPassageReview
                  unit={unit}
                  reading={activeReading}
                  srsCards={srsCards}
                  onSaveToSrs={onSaveToSrs}
                  onClose={() => {
                    if (returnToFinishAfterReview) {
                      setReadingMode('core');
                    } else {
                      openReadingMode('core');
                    }
                  }}
                />
              )}

              {mode === 'reading' && isVocabReading && (
                <ReadingVocabMode
                  unit={unit}
                  reading={activeReading}
                  telegramId={telegramId}
                  srsCards={srsCards}
                  onSaveVocab={onSaveToSrs}
                  onFinishChange={setSubModeFinished}
                  onBonusXpEarned={onBonusXpEarned}
                  onClose={() => openReadingMode('core')}
                />
              )}

              {mode === 'reading' && isBonusReading && readingBonusFinished && (() => {
                const rbAcc = Math.round((readingBonusFinished.hits / Math.max(1, readingBonusFinished.total)) * 100);
                const rbElapsed = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
                const rbPace = computeReadingPace(activeReading.wordCount, rbElapsed, readingBonusFinished.total);
                const rbMissed = getTopReadingMissedTrap(sessionMissedReadingTraps);
                return (
                  <LessonFinishView
                    eyebrow={`UNIT ${unit.number} BONUS READING`}
                    title={rbAcc >= 90 && !rbPace.isQuickRecall ? 'Bonus Mastered' : 'Bonus Complete'}
                    accuracyPercent={rbAcc}
                    hits={readingBonusFinished.hits}
                    total={readingBonusFinished.total}
                    elapsedSec={rbElapsed}
                    xp={computeDynamicXp({ accuracyPercent: rbAcc })}
                    paceTag={rbPace.paceTag}
                    reviewFocusLabel={rbMissed?.label || null}
                    secondaryMetaLine={`${rbPace.wpm} WPM est. • ${activeReading.wordCount} words`}
                    primaryCtaLabel="Done"
                    onPrimaryCta={() => onClose()}
                    vocabCount={readingVocabSpots.length}
                    onOpenVocab={
                      readingVocabSpots.length > 0 ? () => openReadingMode('vocab') : undefined
                    }
                    reviewBtnLabel="Review Passage"
                    onReviewBtn={() => openReadingMode('passage_review')}
                  />
                );
              })()}

              {mode === 'reading' && !isVocabReading && !isReviewReading && !readingBonusFinished && readingQuestion && (
                <ReadingLabView
                  unit={unit}
                  reading={activeReading}
                  question={readingQuestion}
                  stepIdx={stepIdx}
                  totalSteps={totalSteps}
                  isBonus={isBonusReading}
                  bonusCount={readingBonusQuestions.length}
                  vocabCount={readingVocabSpots.length}
                  hasLongPassage={hasLongPassage}
                  passageLength={passageLength}
                  examMode={readingExamMode}
                  seedKey={`${telegramId}:${unit.id}:${readingMode}:${passageLength}`}
                  selectedOption={selectedOption}
                  gapInput={gapInput}
                  feedbackState={feedbackState}
                  answerRevealed={answerRevealed}
                  gapWarning={gapWarning}
                  shakeCard={shakeCard}
                  srsCards={srsCards}
                  onSelectOption={(opt) => {
                    setSelectedOption(opt);
                    if (feedbackState === 'wrong' && questionAttempts < 2) {
                      setFeedbackState('idle');
                    }
                  }}
                  onChangeGapInput={(val) => {
                    setGapInput(val);
                    setGapWarning(null);
                    if (feedbackState === 'wrong' && questionAttempts < 2) {
                      setFeedbackState('idle');
                    }
                  }}
                  onEnterGapSubmit={handleCheckMcq}
                  onSwitchMode={(nextMode) => openReadingMode(nextMode)}
                  onTogglePassageLength={(len) => {
                    setPassageLength(len);
                    resetReadingSessionTracking();
                  }}
                  onToggleExamMode={() => {
                    setReadingExamMode((prev) => !prev);
                    resetReadingSessionTracking();
                  }}
                  onParaJump={() => setReadingHintPeeks((c) => c + 1)}
                  onWordLookup={(lemma) => handleReadingWordLookup(lemma)}
                  onSaveVocab={onSaveToSrs}
                />
              )}

              {/* ================= CHECKPOINT MINI-MOCK ================= */}
              {mode === 'checkpoint' && currentQuestion && (
                <div className={`space-y-4 ${shakeCard ? 'shake-error' : ''}`}>
                  <div
                    className="card-3d rounded-3xl bg-[#FFF9DB] border-[#FFC800] p-4 sm:p-5 space-y-1"
                    style={{ ['--lip-color' as string]: '#E5A400' }}
                  >
                    <p className="eyebrow-track text-[#B97800]">
                      UNIT {unit.number} CHECKPOINT · QUESTION {stepIdx + 1} OF{' '}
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
                            {kp}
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

      {/* Bottom Sticky Action Dock + Compact Tactile Feedback Sheet */}
      {!finishedSummary &&
        !isDictationListening &&
        !isInfiniteListening &&
        !isVocabReading &&
        !isReviewReading &&
        !bonusFinished &&
        !readingBonusFinished && (
        <div
          className="lesson-footer-dock border-t border-[#EFEFEF] bg-white px-4 pt-2.5"
          style={{ paddingBottom: 'calc(12px + env(safe-area-inset-bottom))' }}
        >
          <div className="max-w-3xl mx-auto space-y-2">
            {/* Instant Feedback & Distractor / Evidence Sheet (Honest 2-Attempt IELTS Flow) */}
            {currentQuestion && feedbackState !== 'idle' && (
              <div
                className={`spring-pop rounded-2xl border-2 p-3 space-y-1.5 ${
                  feedbackState === 'correct'
                    ? 'bg-[#E6FBE0] border-[#58CC02]'
                    : 'bg-[#FFDFE0] border-[#FF4B4B]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p
                    className="text-sm font-black flex items-center gap-1.5"
                    style={{ color: feedbackState === 'correct' ? '#46A302' : '#EA2B2B' }}
                  >
                    {feedbackState === 'correct' ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>Exact IELTS Match!</span>
                      </>
                    ) : answerRevealed ? (
                      <>
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>Answer revealed — let’s move forward:</span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>
                          {mode === 'reading'
                            ? gapWarning || 'Not quite — check the passage and try again.'
                            : gapWarning ||
                              listeningQuestion?.hint ||
                              'Not quite — listen closely and try once more.'}
                        </span>
                      </>
                    )}
                  </p>

                  {mode === 'listening' && clueStartSec !== null && (
                    <button
                      type="button"
                      onClick={() => {
                        haptics.tap('light');
                        seekAndPlayAudio(clueStartSec, clueTurnIdx);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-[#84D8FF] text-[11px] font-black text-[#1899D6] num-tabular whitespace-nowrap shrink-0"
                    >
                      <Play className="w-2.5 h-2.5 fill-current" />
                      <span>Replay Clue ({formatClock(clueStartSec)})</span>
                    </button>
                  )}
                </div>

                {/* Listening Distractor Trap Expose — Crisp single-row aligned proof strip */}
                {answerRevealed && listeningQuestion?.distractorTrap && (
                  <div className="flex items-center flex-wrap gap-1.5 rounded-xl bg-white/95 px-2.5 py-1.5 text-[11px] font-extrabold border border-slate-200/80">
                    <TrapShield3D size={16} />
                    <span className="eyebrow-track text-[#92400E]">Trap:</span>
                    <span className="inline-flex items-center flex-wrap gap-1.5">
                      <span className="px-1.5 py-0.5 rounded bg-[#FFDFE0] text-[#B91C1C] line-through leading-snug">
                        {listeningQuestion.distractorTrap.decoy}
                      </span>
                      <ArrowLeftRight className="w-3 h-3 text-[#94A3B8] shrink-0" />
                      <span className="px-1.5 py-0.5 rounded bg-[#ECFDF5] text-[#047857] leading-snug">
                        {listeningQuestion.distractorTrap.trueValue}
                      </span>
                    </span>
                  </div>
                )}

                {/* Reading compact proof strip (only after reveal, semantic ⇄ / ≠ / ?) */}
                {answerRevealed && readingQuestion && (
                  <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-white/95 px-2.5 py-1 text-[11px] font-extrabold border border-slate-200/80 leading-snug">
                    {readingQuestion.correctAnswer === 'NOT GIVEN' ? (
                      <span className="text-[#92400E] inline-flex items-center gap-1">
                        <span className="w-4 h-4 rounded-full bg-[#FEF3C7] text-[#B45309] text-[10px] font-black inline-flex items-center justify-center shrink-0">?</span>
                        <span>
                          Para {readingQuestion.nearestPara || readingQuestion.evidence?.paragraph || 'A'}:{' '}
                          {readingQuestion.missingDetailNote || 'Not stated in the passage.'}
                        </span>
                      </span>
                    ) : readingQuestion.contrastPair ? (
                      <>
                        <span className="px-1.5 py-0.5 rounded bg-[#FFE4E6] text-[#9F1239] line-through">
                          {readingQuestion.contrastPair.claim}
                        </span>
                        <span className="w-4 h-4 rounded-full bg-[#FFE4E6] text-[#BE123C] text-[11px] font-black inline-flex items-center justify-center shrink-0">≠</span>
                        <span className="px-1.5 py-0.5 rounded bg-[#ECFDF5] text-[#047857]">
                          {readingQuestion.contrastPair.passage}
                        </span>
                      </>
                    ) : readingQuestion.paraphrasePair ? (
                      <>
                        <span className="text-[#64748B]">Q:</span>
                        <span className="text-[#0F172A]">“{readingQuestion.paraphrasePair.question}”</span>
                        <ArrowLeftRight className="w-3 h-3 text-[#059669] shrink-0" />
                        <span className="text-[#047857]">“{readingQuestion.paraphrasePair.passage}”</span>
                      </>
                    ) : (
                      readingQuestion.evidenceQuote && (
                        <span className="text-[#047857]">“{readingQuestion.evidenceQuote}”</span>
                      )
                    )}
                  </div>
                )}

                {mode !== 'listening' && mode !== 'reading' && (
                  <p className="text-xs font-bold text-[#3C3C3C] leading-relaxed">
                    {answerRevealed
                      ? currentQuestion.explanation
                      : (currentQuestion as { hint?: string }).hint || 'Try once more.'}
                  </p>
                )}

                {mode === 'reading' && !answerRevealed && (
                  <p className="text-xs font-bold text-[#3C3C3C]">
                    {readingQuestion?.hint || 'Check the paragraph again.'}
                  </p>
                )}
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
            ) : answerRevealed ? (
              <button
                type="button"
                onClick={handleAdvanceMcq}
                className="btn-3d w-full py-3 rounded-2xl bg-[#58CC02] text-white font-black text-base outline-none"
                style={{ ['--lip-color' as string]: '#46A302' }}
              >
                {stepIdx + 1 < totalSteps
                  ? 'Next Question'
                  : mode === 'listening'
                  ? 'Finish Listening'
                  : mode === 'reading'
                  ? 'Finish Reading'
                  : 'Complete Lesson'}
              </button>
            ) : feedbackState === 'wrong' ? (
              <button
                type="button"
                onClick={() => {
                  haptics.tap('light');
                  setFeedbackState('idle');
                  setSelectedOption(null);
                  setGapInput('');
                }}
                className="btn-3d w-full py-3 rounded-2xl bg-[#1CB0F6] text-white font-black text-base outline-none"
                style={{ ['--lip-color' as string]: '#1899D6' }}
              >
                Try Again
              </button>
            ) : (
              <button
                type="button"
                disabled={!canCheckMcq}
                onClick={handleCheckMcq}
                className="btn-3d w-full py-3 rounded-2xl font-black text-base transition-colors outline-none"
                style={{
                  backgroundColor: canCheckMcq ? accentHex : '#E5E5E5',
                  color: canCheckMcq ? '#FFFFFF' : '#AFAFAF',
                  ['--lip-color' as string]: canCheckMcq ? accentLipHex : '#D4D4D4',
                }}
              >
                Check Answer
              </button>
            )}
          </div>
        </div>
      )}

      <ListeningTipsSheet
        open={showOfficialTips}
        onClose={() => setShowOfficialTips(false)}
      />

      <WordTapPopover
        active={activeTranscriptTap}
        srsCards={srsCards}
        onSaveToSrs={onSaveToSrs}
        onDismiss={() => setActiveTranscriptTap(null)}
      />
    </div>
  );
}
