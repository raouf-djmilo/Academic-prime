import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Headphones,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Send,
  Square,
  Star,
  Users,
  Volume2,
} from 'lucide-react';
import { SHADOWING_SENTENCES, SPEAKING_CUE_CARDS } from '../data/ieltsCurriculum';
import { PeerSpeakingSubmission, UserProgressState } from '../types/ielts';
import { analyzeSpeakingDeterministic, haptics, speakText } from '../services/tgServerless';
import { ConfettiBurst } from './TactileIcons';

interface SpeakClubProps {
  user: UserProgressState;
  onPublishPeerSubmission: (sub: PeerSpeakingSubmission, boltCost: number) => void;
  onSubmitPeerRating: (submissionId: string, score: number) => void;
  onSpeakingPracticeDone: (estimatedBand: number) => void;
}

type SpeakMode = 'arena' | 'shadowing' | 'peer';
type ArenaStage = 'prep' | 'recording' | 'report';

const OVERUSED_UPGRADES: { weak: RegExp; from: string; upgrade: string }[] = [
  { weak: /\bvery good\b/i, from: 'very good', upgrade: 'remarkably effective' },
  { weak: /\bvery\b/i, from: 'very', upgrade: 'substantially / considerably' },
  { weak: /\bgood\b/i, from: 'good', upgrade: 'beneficial / reliable' },
  { weak: /\bbig\b/i, from: 'big', upgrade: 'substantial / significant' },
  { weak: /\bproblem\b/i, from: 'problem', upgrade: 'challenge / bottleneck' },
];

const PRAISE_CHIPS = ['Smooth pacing', 'Great connectors', 'Clear pronunciation'];
const TIP_CHIPS = ['Watch pauses > 2s', 'Slow down slightly', 'Vary vocabulary'];

const AUDIO_MIME_CANDIDATES = [
  'audio/mp4',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/aac',
  'audio/webm;codecs=opus',
  'audio/webm',
];

function pickSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  return AUDIO_MIME_CANDIDATES.find((mime) => MediaRecorder.isTypeSupported(mime)) || '';
}

function createCompatibleMediaRecorder(stream: MediaStream, preferredMime: string): MediaRecorder {
  if (preferredMime) {
    try {
      return new MediaRecorder(stream, { mimeType: preferredMime });
    } catch {
      // Fallback to browser default if preferred options rejected
    }
  }
  return new MediaRecorder(stream);
}

function formatClock(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function SpeakClub({
  user,
  onPublishPeerSubmission,
  onSubmitPeerRating,
  onSpeakingPracticeDone,
}: SpeakClubProps) {
  const [mode, setMode] = useState<SpeakMode>('arena');
  const [showConfetti, setShowConfetti] = useState(false);

  /* ================= MODE 1: MOCK ARENA STATE ================= */
  const [selectedPart, setSelectedPart] = useState<'Part 1' | 'Part 2' | 'Part 3'>('Part 2');
  const partCards = SPEAKING_CUE_CARDS.filter((c) => c.part === selectedPart);
  const [cardOffset, setCardOffset] = useState(0);
  const activeCard = partCards[cardOffset % partCards.length] || SPEAKING_CUE_CARDS[0];

  const [arenaStage, setArenaStage] = useState<ArenaStage>('prep');
  const [prepLeft, setPrepLeft] = useState(60);
  const [prepRunning, setPrepRunning] = useState(false);
  const [showNotes, setShowNotes] = useState(true);
  const [prepNotes, setPrepNotes] = useState('');

  // Recording + 100ms RMS + Canvas Waveform
  const [elapsedMs, setElapsedMs] = useState(0);
  const [speechFrames, setSpeechFrames] = useState(0);
  const [totalFrames, setTotalFrames] = useState(0);
  const [longPauses, setLongPauses] = useState(0);
  const [longestPauseSec, setLongestPauseSec] = useState(0);
  const [demoSimActive, setDemoSimActive] = useState(false);
  const [micFallbackNotice, setMicFallbackNotice] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isPlayingArenaAudio, setIsPlayingArenaAudio] = useState(false);
  const [arenaAudioPos, setArenaAudioPos] = useState(0);
  const [arenaAudioDur, setArenaAudioDur] = useState(0);
  const [arenaAudioError, setArenaAudioError] = useState(false);
  const [showModelDrawer, setShowModelDrawer] = useState(false);
  const [submittedToPeer, setSubmittedToPeer] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveBarsRef = useRef<number[]>(Array(32).fill(0.08));
  const currentRmsRef = useRef(0.05);
  const animFrameRef = useRef<number | null>(null);
  const rmsIntervalRef = useRef<number | null>(null);
  const prepIntervalRef = useRef<number | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const speechRecRef = useRef<{ stop: () => void } | null>(null);
  const arenaAudioRef = useRef<HTMLAudioElement | null>(null);
  const consecutiveSilentMsRef = useRef(0);
  const arenaMetricsRef = useRef({
    elapsedMs: 0,
    speechFrames: 0,
    totalFrames: 0,
    longPauses: 0,
    longestPauseSec: 0,
  });
  const arenaTimeDomRef = useRef<HTMLParagraphElement | null>(null);
  const arenaFlowDomRef = useRef<HTMLParagraphElement | null>(null);
  const arenaPausesDomRef = useRef<HTMLParagraphElement | null>(null);

  /* ================= MODE 2: SHADOWING STATE ================= */
  const [shadowIdx, setShadowIdx] = useState(0);
  const [shadowSpeed, setShadowSpeed] = useState<0.8 | 1.0>(1.0);
  const [karaokeWordIdx, setKaraokeWordIdx] = useState(-1);
  const [isPlayingNative, setIsPlayingNative] = useState(false);
  const [isShadowRecording, setIsShadowRecording] = useState(false);
  const [shadowAudioUrl, setShadowAudioUrl] = useState<string | null>(null);
  const [shadowDurationSec, setShadowDurationSec] = useState(0);
  const [isComparingPair, setIsComparingPair] = useState(false);
  const shadowTimerRef = useRef<number | null>(null);
  const shadowTickerRef = useRef<number | null>(null);
  const shadowWatchdogRef = useRef<number | null>(null);
  const shadowSessionRef = useRef(0);
  const shadowPlayAudioRef = useRef<HTMLAudioElement | null>(null);
  const shadowDurRef = useRef(0);
  const shadowBtnTimeDomRef = useRef<HTMLSpanElement | null>(null);
  const shadowYoursDomRef = useRef<HTMLSpanElement | null>(null);
  const shadowBarFillDomRef = useRef<HTMLDivElement | null>(null);

  /* ================= MODE 3: PEER SWAP STATE ================= */
  const [peerIdx, setPeerIdx] = useState(0);
  const [isPlayingPeerAudio, setIsPlayingPeerAudio] = useState(false);
  const [ratings, setRatings] = useState({ fluency: 4, clarity: 4, vocabulary: 4, pronunciation: 4 });
  const [selectedChips, setSelectedChips] = useState<string[]>(['Smooth pacing']);
  const [peerFeedbackToast, setPeerFeedbackToast] = useState(false);

  const audioUrlRef = useRef<string | null>(null);
  const shadowAudioUrlRef = useRef<string | null>(null);
  audioUrlRef.current = audioUrl;
  shadowAudioUrlRef.current = shadowAudioUrl;

  const stopNativeShadowPlayback = () => {
    shadowSessionRef.current += 1;
    if (shadowTickerRef.current) {
      window.clearInterval(shadowTickerRef.current);
      shadowTickerRef.current = null;
    }
    if (shadowWatchdogRef.current) {
      window.clearTimeout(shadowWatchdogRef.current);
      shadowWatchdogRef.current = null;
    }
    window.speechSynthesis?.cancel();
    setKaraokeWordIdx(-1);
    setIsPlayingNative(false);
  };

  const stopAllTimersAndAudio = () => {
    if (prepIntervalRef.current) clearInterval(prepIntervalRef.current);
    if (rmsIntervalRef.current) clearInterval(rmsIntervalRef.current);
    if (shadowTimerRef.current) clearInterval(shadowTimerRef.current);
    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    stopNativeShadowPlayback();
    if (arenaAudioRef.current) {
      arenaAudioRef.current.pause();
      arenaAudioRef.current.currentTime = 0;
    }
    setIsPlayingArenaAudio(false);
    if (shadowPlayAudioRef.current) {
      shadowPlayAudioRef.current.pause();
      shadowPlayAudioRef.current = null;
    }
    setIsComparingPair(false);
    if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
      try {
        mediaRecRef.current.stop();
      } catch {
        // ignore
      }
    } else if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (isShadowRecording) {
      setShadowDurationSec(shadowDurRef.current);
      setIsShadowRecording(false);
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
    }
    setIsPlayingPeerAudio(false);
  };

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        stopAllTimersAndAudio();
        setPrepRunning(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stopAllTimersAndAudio();
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      if (shadowAudioUrlRef.current) URL.revokeObjectURL(shadowAudioUrlRef.current);
    };
  }, []);

  // Start / reset Prep Countdown
  useEffect(() => {
    if (!prepRunning || arenaStage !== 'prep') return;
    prepIntervalRef.current = window.setInterval(() => {
      if (document.hidden) return;
      setPrepLeft((prev) => {
        if (prev <= 1) {
          if (prepIntervalRef.current) clearInterval(prepIntervalRef.current);
          setPrepRunning(false);
          haptics.success();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => {
      if (prepIntervalRef.current) clearInterval(prepIntervalRef.current);
    };
  }, [prepRunning, arenaStage]);

  // 60 FPS Live Canvas Waveform Loop during Recording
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

          // Shift bars left & push latest normalized amplitude
          const bars = waveBarsRef.current;
          const amp = Math.min(1, Math.max(0.06, currentRmsRef.current * 4.5));
          bars.shift();
          bars.push(amp);

          const barW = Math.floor((w - (bars.length - 1) * 4) / bars.length);
          bars.forEach((val, idx) => {
            const barH = Math.max(6, Math.round(val * (h - 10)));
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

  const beginArenaRecording = async (useDemo = false) => {
    stopAllTimersAndAudio();
    haptics.tap('medium');
    setPrepRunning(false);
    setArenaStage('recording');
    arenaMetricsRef.current = {
      elapsedMs: 0,
      speechFrames: 0,
      totalFrames: 0,
      longPauses: 0,
      longestPauseSec: 0,
    };
    setElapsedMs(0);
    setSpeechFrames(0);
    setTotalFrames(0);
    setLongPauses(0);
    setLongestPauseSec(0);
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
    }
    setAudioUrl(null);
    setIsPlayingArenaAudio(false);
    setArenaAudioPos(0);
    setArenaAudioDur(0);
    setArenaAudioError(false);
    setSubmittedToPeer(false);
    setMicFallbackNotice(false);
    consecutiveSilentMsRef.current = 0;
    waveBarsRef.current = Array(32).fill(0.08);

    let analyser: AnalyserNode | null = null;
    let timeData: Float32Array<ArrayBuffer> | null = null;

    if (!useDemo) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        const preferredMime = pickSupportedAudioMimeType();
        const recorder = createCompatibleMediaRecorder(stream, preferredMime);
        const chunks: BlobPart[] = [];
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunks.push(e.data);
        };
        recorder.onstop = () => {
          const blobType = recorder.mimeType || preferredMime || 'audio/mp4';
          const blob = new Blob(chunks, { type: blobType });
          if (blob.size > 0) {
            setAudioUrl(URL.createObjectURL(blob));
          }
          stream.getTracks().forEach((t) => t.stop());
          if (mediaStreamRef.current === stream) mediaStreamRef.current = null;
        };
        mediaRecRef.current = recorder;
        recorder.start();

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        audioCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        src.connect(analyser);
        timeData = new Float32Array(analyser.fftSize);
        setDemoSimActive(false);
      } catch {
        setDemoSimActive(true);
        setMicFallbackNotice(true);
      }
    } else {
      setDemoSimActive(true);
    }

    // Progressive SpeechRecognition (zero error if unavailable on iOS WKWebView)
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!useDemo && SpeechRec) {
      try {
        const sr = new SpeechRec() as {
          continuous: boolean;
          interimResults: boolean;
          lang: string;
          onresult: (event: { results: ArrayLike<{ 0: { transcript: string } }> }) => void;
          start: () => void;
          stop: () => void;
        };
        sr.continuous = true;
        sr.interimResults = true;
        sr.lang = 'en-US';
        sr.onresult = (event) => {
          let full = '';
          for (let i = 0; i < event.results.length; i++) {
            full += event.results[i][0].transcript + ' ';
          }
          setTranscript(full.trim());
        };
        sr.start();
        speechRecRef.current = sr;
      } catch {
        // Degrade gracefully on unsupported WebViews
      }
    }

    // 100ms RMS Acoustic Analyzer Loop — updates DOM refs directly (0 React re-renders during recording)
    let tick = 0;
    rmsIntervalRef.current = window.setInterval(() => {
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
        // Realistic speech cadence simulation in Demo Preview mode
        const inPause = tick % 37 >= 30;
        rms = inPause ? 0.008 : 0.055 + Math.random() * 0.095;
      }

      currentRmsRef.current = rms;
      const m = arenaMetricsRef.current;
      m.totalFrames += 1;
      m.elapsedMs += 100;

      if (rms > 0.025) {
        m.speechFrames += 1;
        consecutiveSilentMsRef.current = 0;
      } else {
        const prevSilent = consecutiveSilentMsRef.current;
        const nextSilent = prevSilent + 100;
        consecutiveSilentMsRef.current = nextSilent;
        m.longestPauseSec = Math.max(m.longestPauseSec, nextSilent / 1000);
        if (prevSilent < 1500 && nextSilent >= 1500) {
          m.longPauses += 1;
        }
      }

      const liveSec = Math.round(m.elapsedMs / 1000);
      const liveFlow = m.totalFrames > 0 ? Math.round((m.speechFrames / m.totalFrames) * 100) : 0;
      if (arenaTimeDomRef.current) {
        arenaTimeDomRef.current.textContent = `${formatTimer(liveSec)} / ${targetPartMaxClock}`;
      }
      if (arenaFlowDomRef.current) {
        arenaFlowDomRef.current.textContent = `${liveFlow}%`;
      }
      if (arenaPausesDomRef.current) {
        arenaPausesDomRef.current.textContent = String(m.longPauses);
      }

      if (m.elapsedMs >= 120000) {
        finishArenaRecording();
      }
    }, 100);

    startWaveformLoop();
  };

  const finishArenaRecording = () => {
    stopAllTimersAndAudio();
    const m = arenaMetricsRef.current;
    setElapsedMs(m.elapsedMs);
    setSpeechFrames(m.speechFrames);
    setTotalFrames(m.totalFrames);
    setLongPauses(m.longPauses);
    setLongestPauseSec(m.longestPauseSec);
    haptics.success();
    setArenaStage('report');
  };

  const resetArenaCard = (nextOffset = cardOffset) => {
    stopAllTimersAndAudio();
    setCardOffset(nextOffset);
    setArenaStage('prep');
    setPrepLeft(60);
    setPrepRunning(false);
    setElapsedMs(0);
    setSpeechFrames(0);
    setTotalFrames(0);
    setLongPauses(0);
    setLongestPauseSec(0);
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
    }
    setAudioUrl(null);
    setIsPlayingArenaAudio(false);
    setArenaAudioPos(0);
    setArenaAudioDur(0);
    setArenaAudioError(false);
    setTranscript('');
    setShowModelDrawer(false);
    setSubmittedToPeer(false);
  };

  const durationSec = Math.round(elapsedMs / 1000);
  const flowPct = totalFrames > 0 ? Math.round((speechFrames / totalFrames) * 100) : 0;
  const silentSec = Math.max(0, Math.round(((totalFrames - speechFrames) * 100) / 1000));
  const minValidSec = selectedPart === 'Part 2' ? 15 : 8;
  const isTooShortOrQuiet = durationSec < minValidSec || flowPct < 15;
  const targetPartMaxClock = selectedPart === 'Part 1' ? '00:45' : selectedPart === 'Part 3' ? '01:00' : '02:00';

  const arenaReport = analyzeSpeakingDeterministic({
    transcript,
    durationSec: Math.max(1, durationSec),
    silentSeconds: silentSec,
    longestPauseSec,
  });

  const transcriptWordCount = transcript.trim() ? transcript.trim().split(/\s+/).filter(Boolean).length : 0;

  // Monotonic Band scoring strictly guarded against silent / too-short recordings
  const acousticAdjustedBand = (() => {
    if (isTooShortOrQuiet) return 0;
    let base = 5.0;
    if (flowPct >= 82) base = 7.0;
    else if (flowPct >= 68) base = 6.5;
    else if (flowPct >= 52) base = 6.0;
    else if (flowPct >= 32) base = 5.5;

    const pausePenalty = Math.min(1.0, longPauses * 0.25);
    let score = base - pausePenalty;

    if (transcriptWordCount >= 10) {
      if (arenaReport.cohesiveHits.length >= 2) score += 0.5;
      if (arenaReport.academicHits.length >= 2) score += 0.5;
      if (arenaReport.wpm >= 115 && arenaReport.wpm <= 165) score += 0.5;
    }

    return Math.min(8.5, Math.max(4.5, Math.round(score * 2) / 2));
  })();

  // Dynamic condition-driven coaching tips (never contradicts 0 pauses)
  const dynamicArenaTips: string[] = (() => {
    if (isTooShortOrQuiet) {
      return [
        flowPct < 15
          ? `No clear speech detected — speak closer to your mic for at least ${minValidSec}s.`
          : `Recording too short (${durationSec}s) — aim for ${minValidSec}s+ in ${selectedPart}.`,
        'Avoid long opening silence; start answering your prompt within the first second.',
      ];
    }

    const tips: string[] = [];
    if (longPauses === 0 && flowPct >= 60) {
      tips.push(
        `Strong continuity (${flowPct}% flow with 0 hesitation pauses) — steady natural delivery.`
      );
    } else if (longPauses > 0) {
      tips.push(
        `Detected ${longPauses} pause${longPauses > 1 ? 's' : ''} > 1.5s — bridge ideas with natural fillers like "Well, to be honest...".`
      );
    } else {
      tips.push(`Good effort (${flowPct}% flow) — sustain full sentences to push continuity past 65%.`);
    }

    if (transcriptWordCount < 10) {
      tips.push('Type or dictate key phrases in the notes box to unlock WPM pace and Band 8 connector tracking.');
    } else if (arenaReport.cohesiveHits.length < 2) {
      tips.push('Add linking signposts like "Consequently", "Furthermore", or "On the other hand" for Band 7.5+.');
    } else if (arenaReport.wpm > 0 && arenaReport.wpm < 115) {
      tips.push(`Push your speaking pace gently from ${arenaReport.wpm} WPM toward 120–145 WPM.`);
    } else {
      tips.push('Great connectors and balanced pace — weave in 1–2 Band 8 collocations from the model below.');
    }

    return tips;
  })();

  const detectedUpgrades = OVERUSED_UPGRADES.filter((u) => u.weak.test(transcript));

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  /* ================= MODE 2: SHADOWING HANDLERS ================= */
  const currentShadow = SHADOWING_SENTENCES[shadowIdx];
  const shadowWords = currentShadow.text.split(' ');
  const shadowTargetWpm = shadowSpeed === 0.8 ? 108 : 135;
  const dynamicNativeSec = Number(
    Math.max(1.8, shadowWords.length / (shadowTargetWpm / 60)).toFixed(1)
  );

  const resetShadowingCardState = () => {
    stopAllTimersAndAudio();
    if (shadowAudioUrl) {
      URL.revokeObjectURL(shadowAudioUrl);
    }
    shadowDurRef.current = 0;
    setShadowAudioUrl(null);
    setShadowDurationSec(0);
    setKaraokeWordIdx(-1);
    setIsShadowRecording(false);
    setIsPlayingNative(false);
    setIsComparingPair(false);
  };

  const playNativeShadow = async () => {
    // Mutual exclusion: cleanly stop recording before starting speechSynthesis
    if (isShadowRecording) {
      if (shadowTimerRef.current) clearInterval(shadowTimerRef.current);
      if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
        try {
          mediaRecRef.current.stop();
        } catch {
          // ignore
        }
      }
      setShadowDurationSec(shadowDurRef.current);
      setIsShadowRecording(false);
    }
    stopNativeShadowPlayback();

    haptics.tap('light');
    const sessionId = shadowSessionRef.current;
    setIsPlayingNative(true);
    setKaraokeWordIdx(0);

    const stepMs = Math.max(200, Math.round((dynamicNativeSec * 1000) / Math.max(1, shadowWords.length)));
    let idx = 0;
    shadowTickerRef.current = window.setInterval(() => {
      if (document.hidden || shadowSessionRef.current !== sessionId) return;
      idx += 1;
      if (idx >= shadowWords.length) {
        if (shadowTickerRef.current) window.clearInterval(shadowTickerRef.current);
      } else {
        setKaraokeWordIdx(idx);
      }
    }, stepMs);

    // Watchdog prevents iOS Safari from ever leaving Playing Native stuck if onend fails to fire
    shadowWatchdogRef.current = window.setTimeout(() => {
      if (shadowSessionRef.current === sessionId) {
        stopNativeShadowPlayback();
      }
    }, Math.round(dynamicNativeSec * 1000) + 1500);

    await speakText(currentShadow.text, currentShadow.accent, shadowSpeed);
    if (shadowSessionRef.current === sessionId) {
      stopNativeShadowPlayback();
    }
  };

  const toggleShadowRecord = async () => {
    if (isShadowRecording) {
      if (shadowTimerRef.current) clearInterval(shadowTimerRef.current);
      if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
        try {
          mediaRecRef.current.stop();
        } catch {
          // ignore
        }
      } else if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
      setShadowDurationSec(shadowDurRef.current);
      setIsShadowRecording(false);
      haptics.success();
      return;
    }

    // Strict iOS mutual exclusion: ALWAYS kill speechSynthesis + timers before opening mic
    stopNativeShadowPlayback();
    if (shadowPlayAudioRef.current) {
      shadowPlayAudioRef.current.pause();
      shadowPlayAudioRef.current = null;
    }
    setIsComparingPair(false);

    haptics.tap('medium');
    if (shadowAudioUrl) {
      URL.revokeObjectURL(shadowAudioUrl);
    }
    shadowDurRef.current = 0;
    setShadowAudioUrl(null);
    setShadowDurationSec(0);
    setIsShadowRecording(true);

    shadowTimerRef.current = window.setInterval(() => {
      if (document.hidden) return;
      const next = Number((shadowDurRef.current + 0.1).toFixed(1));
      shadowDurRef.current = next;
      if (shadowBtnTimeDomRef.current) {
        shadowBtnTimeDomRef.current.textContent = `Stop (${next.toFixed(1)}s)`;
      }
      if (shadowYoursDomRef.current) {
        shadowYoursDomRef.current.textContent = `${next.toFixed(1)}s`;
      }
      if (shadowBarFillDomRef.current) {
        const maxScale = Math.max(dynamicNativeSec, next, 0.5);
        shadowBarFillDomRef.current.style.width = `${Math.round((next / maxScale) * 100)}%`;
      }
    }, 100);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const preferredMime = pickSupportedAudioMimeType();
      const rec = createCompatibleMediaRecorder(stream, preferredMime);
      const chunks: BlobPart[] = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      rec.onstop = () => {
        const blobType = rec.mimeType || preferredMime || 'audio/mp4';
        const blob = new Blob(chunks, { type: blobType });
        if (blob.size > 0) {
          setShadowAudioUrl(URL.createObjectURL(blob));
        }
        stream.getTracks().forEach((t) => t.stop());
        if (mediaStreamRef.current === stream) mediaStreamRef.current = null;
      };
      mediaRecRef.current = rec;
      rec.start();
    } catch {
      // Simulation fallback if mic unavailable in preview
      window.setTimeout(() => {
        if (shadowTimerRef.current) clearInterval(shadowTimerRef.current);
        setShadowDurationSec(shadowDurRef.current);
        setIsShadowRecording(false);
      }, Math.round(dynamicNativeSec * 1000));
    }
  };

  const handleCompareNativeVsMine = async () => {
    if (isComparingPair) return;
    haptics.tap('medium');
    setIsComparingPair(true);
    await playNativeShadow();
    if (shadowAudioUrl) {
      const audio = new Audio(shadowAudioUrl);
      (audio as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
      shadowPlayAudioRef.current = audio;
      audio.onended = () => {
        shadowPlayAudioRef.current = null;
        setIsComparingPair(false);
      };
      audio.onerror = () => {
        shadowPlayAudioRef.current = null;
        setIsComparingPair(false);
      };
      await audio.play().catch(() => {
        shadowPlayAudioRef.current = null;
        setIsComparingPair(false);
      });
    } else {
      setIsComparingPair(false);
    }
  };

  /* ================= MODE 3: PEER SWAP HANDLERS ================= */
  const peerQueue = user.peerSubmissions.filter((s) => !s.isMine);
  const currentPeer = peerQueue[peerIdx % Math.max(1, peerQueue.length)] || user.peerSubmissions[0];

  const handlePlayPeerPreview = async () => {
    if (!currentPeer) return;
    haptics.tap('light');
    if (isPlayingPeerAudio) {
      window.speechSynthesis?.cancel();
      setIsPlayingPeerAudio(false);
      return;
    }
    setIsPlayingPeerAudio(true);
    await speakText(currentPeer.transcriptSnippet, 'en-GB', 0.96);
    setIsPlayingPeerAudio(false);
  };

  const handleToggleChip = (chip: string) => {
    haptics.select();
    setSelectedChips((prev) =>
      prev.includes(chip) ? prev.filter((c) => c !== chip) : [...prev, chip]
    );
  };

  const handleSubmitPeer = () => {
    if (!currentPeer) return;
    haptics.success();
    const avgOutOf5 = (ratings.fluency + ratings.clarity + ratings.vocabulary + ratings.pronunciation) / 4;
    const bandEquivalent = Math.round((4.5 + (avgOutOf5 / 5) * 4.0) * 2) / 2;
    onSubmitPeerRating(currentPeer.id, bandEquivalent);
    setShowConfetti(true);
    setPeerFeedbackToast(true);
    window.setTimeout(() => {
      setShowConfetti(false);
      setPeerFeedbackToast(false);
      setPeerIdx((i) => i + 1);
    }, 1100);
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-3.5 pb-nav-safe space-y-3.5">
      <ConfettiBurst active={showConfetti} />

      {/* 3-Tab Chunky Segmented Control */}
      <div className="grid grid-cols-3 gap-2 p-1.5 rounded-2xl bg-[#F7F7F7] border-2 border-[#E5E5E5]">
        {[
          { id: 'arena' as const, label: 'Mock Arena', icon: Mic },
          { id: 'shadowing' as const, label: 'Shadowing', icon: Headphones },
          { id: 'peer' as const, label: 'Peer Swap', icon: Users },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = mode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                stopAllTimersAndAudio();
                haptics.tap('light');
                haptics.select();
                setMode(tab.id);
              }}
              className={`btn-3d py-2 px-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 whitespace-nowrap ${
                active ? 'bg-[#FF5C8D] text-white' : 'bg-transparent text-[#777777]'
              }`}
              style={
                active
                  ? { ['--lip-color' as string]: '#D9386A', ['--lip-height' as string]: '3px' }
                  : { ['--lip-color' as string]: 'transparent', ['--lip-height' as string]: '0px' }
              }
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ==========================================================================
          MODE 1 — MOCK ARENA (Part 1 / 2 / 3 + 100ms RMS Waveform + Report)
         ========================================================================== */}
      {mode === 'arena' && (
        <div className="space-y-3.5">
          {/* Part Switcher Pills */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              {(['Part 1', 'Part 2', 'Part 3'] as const).map((part) => {
                const active = selectedPart === part;
                return (
                  <button
                    key={part}
                    type="button"
                    onClick={() => {
                      haptics.select();
                      setSelectedPart(part);
                      resetArenaCard(0);
                    }}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-black border-2 transition-colors ${
                      active
                        ? 'bg-[#FFF2F6] border-[#FF5C8D] text-[#D9386A]'
                        : 'bg-white border-[#E5E5E5] text-[#777777]'
                    }`}
                  >
                    {part === 'Part 2' ? 'Part 2 (Cue Card)' : part}
                  </button>
                );
              })}
            </div>

            {partCards.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  haptics.tap('light');
                  resetArenaCard(cardOffset + 1);
                }}
                className="text-xs font-black text-[#1899D6]"
              >
                Switch Topic
              </button>
            )}
          </div>

          {/* Tactile Cue Card */}
          <div
            className="card-3d rounded-[20px] bg-[#FFF2F6] border-[#FFB8CE] p-4 space-y-2.5"
            style={{ ['--lip-color' as string]: '#D9386A' }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="eyebrow-track text-[#D9386A]">
                {activeCard.part} · {activeCard.bandTarget}
              </span>
              <button
                type="button"
                onClick={() => {
                  haptics.tap('light');
                  speakText(activeCard.prompt, 'en-GB');
                }}
                className="h-8 px-2.5 rounded-xl bg-white border border-[#FFB8CE] text-[11px] font-black text-[#D9386A] flex items-center gap-1"
              >
                <Volume2 className="w-3.5 h-3.5" /> Hear Examiner
              </button>
            </div>

            <h2 className="text-[17px] font-black text-[#3C3C3C] leading-snug">
              {activeCard.prompt}
            </h2>

            <ul className="space-y-1 text-xs font-bold text-[#555555] list-disc pl-4">
              {activeCard.bullets.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>

            <div className="flex flex-wrap gap-1.5 pt-1">
              {activeCard.targetKeywords.map((kw) => (
                <span
                  key={kw}
                  className="px-2 py-0.5 rounded-lg bg-white/85 border border-[#FFB8CE] text-[11px] font-extrabold text-[#D9386A]"
                >
                  {kw}
                </span>
              ))}
            </div>
          </div>

          {/* STEP 1: PREP PHASE (Part 2 Cue Card gets 01:00 Prep & Scratchpad; Part 1/3 go straight to recording) */}
          {arenaStage === 'prep' && (
            <div className="card-3d rounded-[20px] bg-white p-4 space-y-3" style={{ ['--lip-color' as string]: '#D4D4D4' }}>
              {selectedPart === 'Part 2' ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        haptics.tap('light');
                        setPrepRunning((r) => !r);
                      }}
                      className="px-3 py-1.5 rounded-full bg-[#FFF9DB] border border-[#FFC800] text-xs font-black text-[#8C5A00] flex items-center gap-1.5 num-tabular"
                    >
                      <Clock className="w-3.5 h-3.5" />
                      <span>{prepRunning ? `Prep: ${formatTimer(prepLeft)}` : 'Start 01:00 Prep'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowNotes((s) => !s)}
                      className="text-xs font-extrabold text-[#777777]"
                    >
                      {showNotes ? 'Hide Scratchpad' : 'Show Scratchpad'}
                    </button>
                  </div>

                  {showNotes && (
                    <textarea
                      value={prepNotes}
                      onChange={(e) => setPrepNotes(e.target.value)}
                      rows={3}
                      placeholder="Jot 3–5 quick bullet keywords before speaking (e.g. reliable tram, autumn, consequently)..."
                      className="w-full rounded-xl border-2 border-[#E5E5E5] focus:border-[#FF5C8D] p-2.5 text-xs font-bold text-[#3C3C3C]"
                    />
                  )}
                </>
              ) : (
                <div className="flex items-center justify-between gap-2 rounded-xl bg-[#F7F7F7] px-3 py-2">
                  <span className="text-xs font-black text-[#3C3C3C]">
                    {selectedPart === 'Part 1'
                      ? 'Part 1 • Target 00:45 (No prep timer — respond naturally)'
                      : 'Part 3 • Target 01:00 (Discuss abstract ideas directly)'}
                  </span>
                </div>
              )}

              <button
                type="button"
                onClick={() => beginArenaRecording(false)}
                className="btn-3d w-full py-3.5 px-4 rounded-2xl bg-[#FF5C8D] text-white text-sm font-black flex items-center justify-center gap-2"
                style={{ ['--lip-color' as string]: '#D9386A' }}
              >
                <Mic className="w-4 h-4" />
                <span>Start Speaking Now</span>
              </button>

              <div className="flex justify-end pt-0.5">
                <button
                  type="button"
                  onClick={() => beginArenaRecording(true)}
                  className="text-[11px] font-bold text-[#AFAFAF] hover:text-[#1899D6] underline"
                >
                  Try demo simulation
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: LIVE RECORDING PHASE */}
          {arenaStage === 'recording' && (
            <div className="card-3d rounded-[20px] bg-white p-4 space-y-3.5 text-center" style={{ ['--lip-color' as string]: '#D9386A', borderColor: '#FF5C8D' }}>
              {/* Live Telemetry Strip */}
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl bg-[#F7F7F7] py-2 px-2">
                  <p className="text-[10px] font-extrabold text-[#777777] uppercase">Time</p>
                  <p ref={arenaTimeDomRef} className="text-sm font-black text-[#3C3C3C] num-tabular">
                    {formatTimer(durationSec)} / {targetPartMaxClock}
                  </p>
                </div>
                <div className="rounded-xl bg-[#F7F7F7] py-2 px-2">
                  <p className="text-[10px] font-extrabold text-[#777777] uppercase">Flow</p>
                  <p ref={arenaFlowDomRef} className="text-sm font-black text-[#58CC02] num-tabular">
                    {flowPct}%
                  </p>
                </div>
                <div className="rounded-xl bg-[#F7F7F7] py-2 px-2">
                  <p className="text-[10px] font-extrabold text-[#777777] uppercase">Long Pauses</p>
                  <p ref={arenaPausesDomRef} className="text-sm font-black text-[#D9386A] num-tabular">
                    {longPauses}
                  </p>
                </div>
              </div>

              {/* 60 FPS Live Canvas Waveform */}
              <div className="rounded-2xl bg-[#FFF7FA] border-2 border-[#FFD0DF] p-3">
                <canvas ref={canvasRef} width={480} height={64} className="w-full h-16 block" />
              </div>

              {demoSimActive && (
                <p className="text-[11px] font-bold text-[#777777]">
                  {micFallbackNotice
                    ? 'Microphone unavailable in browser preview — running live acoustic flow simulation.'
                    : 'Running live acoustic flow simulation.'}
                </p>
              )}

              <textarea
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
                rows={2}
                placeholder="Live speech transcript appears here on supported devices (or type notes for lexis check)..."
                className="w-full rounded-xl border border-[#E5E5E5] p-2.5 text-xs font-bold text-[#3C3C3C] text-left"
              />

              <button
                type="button"
                onClick={finishArenaRecording}
                className="btn-3d w-full py-3.5 rounded-2xl bg-[#FF4B4B] text-white text-sm font-black flex items-center justify-center gap-2"
                style={{ ['--lip-color' as string]: '#EA2B2B' }}
              >
                <Square className="w-4 h-4 fill-current" />
                <span>Finish & View Fluency Report</span>
              </button>
            </div>
          )}

          {/* STEP 3: FLUENCY & DELIVERY REPORT */}
          {arenaStage === 'report' && (
            <div className="spring-pop space-y-3.5">
              <div
                className="card-3d rounded-[20px] bg-white p-4 space-y-3.5"
                style={{
                  ['--lip-color' as string]: isTooShortOrQuiet ? '#E5A400' : '#46A302',
                  borderColor: isTooShortOrQuiet ? '#FFC800' : '#58CC02',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p
                      className="eyebrow-track"
                      style={{ color: isTooShortOrQuiet ? '#B97800' : '#46A302' }}
                    >
                      FLUENCY & DELIVERY REPORT
                    </p>
                    <h3 className="text-lg font-black text-[#3C3C3C]">Acoustic Band Estimate</h3>
                  </div>

                  {isTooShortOrQuiet ? (
                    <div className="px-3 py-1.5 rounded-2xl bg-[#FFF9DB] border-2 border-[#FFC800] text-center">
                      <p className="text-[10px] font-black text-[#8C5A00] uppercase">Too Short / Quiet</p>
                      <p className="text-xl font-black text-[#8C5A00] num-tabular leading-none">—</p>
                    </div>
                  ) : (
                    <div className="px-3.5 py-1.5 rounded-2xl bg-[#E6FBE0] border-2 border-[#58CC02] text-center">
                      <p className="text-[10px] font-black text-[#46A302] uppercase">Est. Band</p>
                      <p className="text-xl font-black text-[#3C3C3C] num-tabular leading-none">
                        {acousticAdjustedBand.toFixed(1)}
                      </p>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-4 gap-2 text-center">
                  <div className="rounded-xl bg-[#F7F7F7] p-2">
                    <p className="text-[10px] font-extrabold text-[#777777] uppercase">Flow</p>
                    <p className="text-base font-black text-[#58CC02] num-tabular">{flowPct}%</p>
                  </div>
                  <div className="rounded-xl bg-[#F7F7F7] p-2">
                    <p className="text-[10px] font-extrabold text-[#777777] uppercase">Pauses</p>
                    <p className="text-base font-black text-[#D9386A] num-tabular">{longPauses}</p>
                  </div>
                  <div className="rounded-xl bg-[#F7F7F7] p-2">
                    <p className="text-[10px] font-extrabold text-[#777777] uppercase">WPM</p>
                    <p className="text-base font-black text-[#1899D6] num-tabular">
                      {arenaReport.wpm > 0 ? arenaReport.wpm : durationSec > 0 ? 'Audio' : '—'}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[#F7F7F7] p-2">
                    <p className="text-[10px] font-extrabold text-[#777777] uppercase">Links</p>
                    <p className="text-base font-black text-[#A55EEA] num-tabular">
                      {arenaReport.cohesiveHits.length}
                    </p>
                  </div>
                </div>

                {isTooShortOrQuiet && (
                  <div className="rounded-2xl bg-[#FFF9DB] border-2 border-[#FFC800] p-3 text-xs font-extrabold text-[#8C5A00]">
                    {flowPct < 15
                      ? `No clear speech detected — speak closer to your mic for at least ${minValidSec}s.`
                      : `Speak for at least ${minValidSec}s with active speech to unlock your Band score & Peer Swap submission.`}
                  </div>
                )}

                {/* Custom Tactile 2.5D Audio Player (Replaces native grey <audio> for iOS MP4 compatibility) */}
                {audioUrl && (
                  <div className="rounded-2xl bg-[#F0FAFF] border-2 border-[#BDE8FF] p-3">
                    <audio
                      ref={arenaAudioRef}
                      src={audioUrl}
                      playsInline
                      preload="metadata"
                      onLoadedMetadata={(e) => {
                        const d = e.currentTarget.duration;
                        if (Number.isFinite(d) && d > 0) setArenaAudioDur(d);
                      }}
                      onTimeUpdate={(e) => setArenaAudioPos(e.currentTarget.currentTime)}
                      onEnded={() => {
                        setIsPlayingArenaAudio(false);
                        setArenaAudioPos(0);
                      }}
                      onError={() => {
                        setIsPlayingArenaAudio(false);
                        setArenaAudioError(true);
                      }}
                      className="hidden"
                    />

                    {arenaAudioError ? (
                      <p className="text-xs font-bold text-[#1899D6]">
                        Audio preview unavailable in this browser — your acoustic metrics above were saved.
                      </p>
                    ) : (
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          aria-label={isPlayingArenaAudio ? 'Pause recording' : 'Play recording'}
                          onClick={() => {
                            haptics.tap('light');
                            const el = arenaAudioRef.current;
                            if (!el) return;
                            if (isPlayingArenaAudio) {
                              el.pause();
                              setIsPlayingArenaAudio(false);
                            } else {
                              el.play()
                                .then(() => setIsPlayingArenaAudio(true))
                                .catch(() => {
                                  setIsPlayingArenaAudio(false);
                                  setArenaAudioError(true);
                                });
                            }
                          }}
                          className="btn-3d w-11 h-11 rounded-2xl bg-[#1CB0F6] text-white flex items-center justify-center shrink-0"
                          style={{ ['--lip-color' as string]: '#1899D6', ['--lip-height' as string]: '3px' }}
                        >
                          {isPlayingArenaAudio ? (
                            <Pause className="w-5 h-5 fill-current" />
                          ) : (
                            <Play className="w-5 h-5 fill-current ml-0.5" />
                          )}
                        </button>

                        <div className="flex-1 space-y-1">
                          <div className="flex items-center justify-between text-[11px] font-black text-[#1899D6] num-tabular">
                            <span>{isPlayingArenaAudio ? 'Playing Take...' : 'Your Recording'}</span>
                            <span>
                              {formatClock(arenaAudioPos)} /{' '}
                              {formatClock(arenaAudioDur > 0 ? arenaAudioDur : durationSec)}
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-[#DCEFFB] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#1CB0F6] transition-all duration-150"
                              style={{
                                width: `${Math.min(
                                  100,
                                  Math.round(
                                    (arenaAudioPos / Math.max(1, arenaAudioDur > 0 ? arenaAudioDur : durationSec)) *
                                      100
                                  )
                                )}%`,
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {detectedUpgrades.length > 0 && (
                  <div className="rounded-xl bg-[#FFF9DB] border border-[#FFC800] p-2.5 space-y-1">
                    <p className="text-[10px] font-black text-[#8C5A00] uppercase">Band 8 Vocabulary Upgrades</p>
                    {detectedUpgrades.map((u) => (
                      <p key={u.from} className="text-xs font-bold text-[#3C3C3C]">
                        Replace "{u.from}" → <span className="text-[#46A302] font-black">{u.upgrade}</span>
                      </p>
                    ))}
                  </div>
                )}

                <div className="space-y-1">
                  {dynamicArenaTips.map((tip, idx) => (
                    <p key={idx} className="text-xs font-bold text-[#555555] bg-[#F7F7F7] rounded-xl p-2.5">
                      • {tip}
                    </p>
                  ))}
                </div>
              </div>

              {/* Expandable Band 8.5 Model Answer Drawer */}
              <div className="card-3d rounded-[20px] bg-white p-4 space-y-2" style={{ ['--lip-color' as string]: '#E5A400', borderColor: '#FFC800' }}>
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      haptics.tap('light');
                      setShowModelDrawer((m) => !m);
                    }}
                    className="text-xs font-black text-[#B97800] uppercase tracking-wider"
                  >
                    {showModelDrawer ? 'Hide Band 8.5 Model Answer ▲' : 'Show Band 8.5 Model Answer ▼'}
                  </button>
                  <button
                    type="button"
                    onClick={() => speakText(activeCard.band8ModelText, 'en-GB')}
                    className="px-2.5 py-1 rounded-xl bg-[#FFF9DB] text-xs font-black text-[#B97800] flex items-center gap-1"
                  >
                    <Volume2 className="w-3.5 h-3.5" /> Play Model
                  </button>
                </div>

                {showModelDrawer && (
                  <div className="space-y-2 pt-1">
                    <p className="text-xs font-bold text-[#3C3C3C] leading-relaxed">
                      {activeCard.band8ModelText}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {activeCard.powerCollocations.map((col) => (
                        <span
                          key={col}
                          className="px-2 py-0.5 rounded-lg bg-[#FFF9DB] border border-[#FFC800] text-[11px] font-black text-[#8C5A00]"
                        >
                          {col}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Bottom CTAs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={submittedToPeer || user.energyBolts < 1 || isTooShortOrQuiet}
                  onClick={() => {
                    haptics.success();
                    onPublishPeerSubmission(
                      {
                        id: `peer-${Date.now()}`,
                        alias: `${user.displayName} (You)`,
                        topic: activeCard.topic,
                        prompt: activeCard.prompt,
                        bandTarget: `Target ${user.targetBand.toFixed(1)}`,
                        durationSec,
                        wpm: arenaReport.wpm || 126,
                        pauseRatio: arenaReport.pauseRatioPercent,
                        transcriptSnippet:
                          transcript.trim() ||
                          'Practice recording submitted for community Fluency & Clarity ratings.',
                        ratingsCount: 0,
                        avgScore: acousticAdjustedBand,
                        isMine: true,
                      },
                      1
                    );
                    onSpeakingPracticeDone(acousticAdjustedBand);
                    setSubmittedToPeer(true);
                    setShowConfetti(true);
                    window.setTimeout(() => setShowConfetti(false), 1100);
                  }}
                  className={`btn-3d py-3 px-4 rounded-2xl text-xs sm:text-sm font-black flex items-center justify-center gap-1.5 ${
                    submittedToPeer || user.energyBolts < 1 || isTooShortOrQuiet
                      ? 'bg-[#E5E5E5] text-[#AFAFAF] cursor-not-allowed'
                      : 'bg-[#1CB0F6] text-white'
                  }`}
                  style={{
                    ['--lip-color' as string]:
                      submittedToPeer || user.energyBolts < 1 || isTooShortOrQuiet
                        ? '#D4D4D4'
                        : '#1899D6',
                  }}
                >
                  <Send className="w-4 h-4" />
                  <span>
                    {submittedToPeer
                      ? 'Sent to Peer Swap!'
                      : isTooShortOrQuiet
                      ? `Speak ${minValidSec}s+ to Submit`
                      : 'Submit to Peer Swap (-1 ⚡)'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    haptics.tap('light');
                    resetArenaCard(cardOffset + 1);
                  }}
                  className="btn-3d py-3 px-4 rounded-2xl bg-[#F7F7F7] border-2 border-[#E5E5E5] text-[#3C3C3C] text-xs sm:text-sm font-black flex items-center justify-center gap-1.5"
                  style={{ ['--lip-color' as string]: '#D4D4D4' }}
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Try Another Card</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==========================================================================
          MODE 2 — SHADOWING (Karaoke Intonation Studio)
         ========================================================================== */}
      {mode === 'shadowing' && (
        <div className="space-y-3.5">
          {/* Carousel Header */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  haptics.select();
                  resetShadowingCardState();
                  setShadowIdx((i) => (i - 1 + SHADOWING_SENTENCES.length) % SHADOWING_SENTENCES.length);
                }}
                className="w-9 h-9 rounded-xl bg-[#F7F7F7] border-2 border-[#E5E5E5] flex items-center justify-center"
                aria-label="Previous sentence"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <span className="text-xs font-black text-[#3C3C3C] num-tabular">
                {shadowIdx + 1} / {SHADOWING_SENTENCES.length} · {currentShadow.topicTag}
              </span>
              <button
                type="button"
                onClick={() => {
                  haptics.select();
                  resetShadowingCardState();
                  setShadowIdx((i) => (i + 1) % SHADOWING_SENTENCES.length);
                }}
                className="w-9 h-9 rounded-xl bg-[#F7F7F7] border-2 border-[#E5E5E5] flex items-center justify-center"
                aria-label="Next sentence"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                haptics.tap('light');
                stopNativeShadowPlayback();
                setShadowSpeed((s) => (s === 1.0 ? 0.8 : 1.0));
              }}
              className="px-3 py-1.5 rounded-xl bg-[#DDF4FF] border border-[#84D8FF] text-xs font-black text-[#1899D6] num-tabular"
            >
              Speed: {shadowSpeed}x
            </button>
          </div>

          <div
            className="card-3d rounded-[22px] bg-white p-4 sm:p-5 space-y-4"
            style={{ ['--lip-color' as string]: '#1899D6', borderColor: '#1CB0F6' }}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="eyebrow-track text-[#1899D6]">
                {currentShadow.accentLabel} · {currentShadow.bandLabel}
              </span>
              <span className="px-2.5 py-0.5 rounded-lg bg-[#FFF9DB] border border-[#FFC800] text-[11px] font-black text-[#8C5A00]">
                Stress: {currentShadow.stressedDisplay}
              </span>
            </div>

            {/* Karaoke Highlighting Box */}
            <div className="p-4 rounded-2xl bg-[#F7F7F7] flex flex-wrap gap-1.5 leading-loose">
              {shadowWords.map((w, idx) => {
                const isLit = idx === karaokeWordIdx;
                const isStress = currentShadow.stressWords.some((sw) =>
                  sw.toLowerCase().includes(w.toLowerCase().replace(/[.,]/g, ''))
                );
                return (
                  <span
                    key={`${w}-${idx}`}
                    className={`px-1.5 py-0.5 rounded-lg text-base sm:text-lg font-black transition-colors ${
                      isLit
                        ? 'bg-[#FFC800] text-[#3C3C3C]'
                        : isStress
                        ? 'text-[#1899D6] underline decoration-2 underline-offset-4'
                        : 'text-[#3C3C3C]'
                    }`}
                  >
                    {w}
                  </span>
                );
              })}
            </div>

            <p className="text-xs font-bold text-[#777777]">{currentShadow.focusFeature}</p>

            {/* Tactile Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={isPlayingNative}
                onClick={playNativeShadow}
                className="btn-3d py-3 px-4 rounded-2xl bg-[#1CB0F6] text-white text-sm font-black flex items-center justify-center gap-2 disabled:opacity-60"
                style={{ ['--lip-color' as string]: '#1899D6' }}
              >
                <Play className="w-4 h-4 fill-current" />
                <span>{isPlayingNative ? 'Playing Native...' : 'Play Native Rhythm'}</span>
              </button>

              <button
                type="button"
                onClick={toggleShadowRecord}
                className="btn-3d py-3 px-4 rounded-2xl text-white text-sm font-black flex items-center justify-center gap-2"
                style={{
                  backgroundColor: isShadowRecording ? '#FF4B4B' : '#FF5C8D',
                  ['--lip-color' as string]: isShadowRecording ? '#EA2B2B' : '#D9386A',
                }}
              >
                <Mic className="w-4 h-4" />
                <span ref={shadowBtnTimeDomRef}>
                  {isShadowRecording
                    ? `Stop (${shadowDurationSec.toFixed(1)}s)`
                    : 'Tap to Shadow & Record'}
                </span>
              </button>
            </div>

            {/* Dual Normalized Rhythm Comparison Bar + Dynamic Pacing Verdict */}
            {(() => {
              const maxScale = Math.max(dynamicNativeSec, shadowDurationSec, 0.5);
              const nativeWidthPct = Math.round((dynamicNativeSec / maxScale) * 100);
              const userWidthPct =
                shadowDurationSec > 0 ? Math.round((shadowDurationSec / maxScale) * 100) : 0;
              const ratio = shadowDurationSec / dynamicNativeSec;
              const verdict =
                shadowDurationSec > 0 && !isShadowRecording
                  ? ratio >= 0.85 && ratio <= 1.2
                    ? {
                        bg: 'bg-[#E6FBE0] border-[#58CC02] text-[#2F6F00]',
                        text: `🎯 Great rhythm! (${shadowDurationSec.toFixed(1)}s vs ${dynamicNativeSec.toFixed(1)}s)`,
                      }
                    : ratio < 0.85
                    ? {
                        bg: 'bg-[#DDF4FF] border-[#1CB0F6] text-[#1899D6]',
                        text: `⚡ Slightly fast — slow down near ${dynamicNativeSec.toFixed(1)}s`,
                      }
                    : {
                        bg: 'bg-[#FFF9DB] border-[#FFC800] text-[#8C5A00]',
                        text: `🐢 Too slow — aim near ${dynamicNativeSec.toFixed(1)}s`,
                      }
                  : null;

              return (
                <div className="rounded-2xl bg-[#F7F7F7] border border-[#E5E5E5] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-black text-[#3C3C3C]">
                    <span>Native Timing vs. Your Timing</span>
                    <button
                      type="button"
                      onClick={handleCompareNativeVsMine}
                      className="text-[#1899D6] font-black underline"
                    >
                      {isComparingPair ? 'Comparing...' : 'Play Native ⇄ Mine'}
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 text-[11px] font-extrabold text-[#777777]">
                      <span className="w-12">Native</span>
                      <div className="flex-1 h-2.5 rounded-full bg-[#DDF4FF] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#1CB0F6] transition-all"
                          style={{ width: `${nativeWidthPct}%` }}
                        />
                      </div>
                      <span className="w-10 text-right num-tabular">{dynamicNativeSec.toFixed(1)}s</span>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] font-extrabold text-[#777777]">
                      <span className="w-12">Yours</span>
                      <div className="flex-1 h-2.5 rounded-full bg-[#FFE4EC] overflow-hidden">
                        <div
                          ref={shadowBarFillDomRef}
                          className="h-full rounded-full bg-[#FF5C8D] transition-all"
                          style={{ width: `${userWidthPct}%` }}
                        />
                      </div>
                      <span ref={shadowYoursDomRef} className="w-10 text-right num-tabular">
                        {shadowDurationSec > 0 ? `${shadowDurationSec.toFixed(1)}s` : '—'}
                      </span>
                    </div>
                  </div>
                  {verdict && (
                    <div className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-black ${verdict.bg}`}>
                      {verdict.text}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* ==========================================================================
          MODE 3 — PEER SWAP (Anonymous Community Speaking Exchange)
         ========================================================================== */}
      {mode === 'peer' && (
        <div className="space-y-3.5">
          {/* Compact 3D Economy Header Banner */}
          <div
            className="card-3d rounded-[20px] bg-[#FFF4F7] border-[#FFB8CE] p-3.5 flex items-center justify-between gap-3"
            style={{ ['--lip-color' as string]: '#D9386A' }}
          >
            <div className="space-y-0.5">
              <p className="eyebrow-track text-[#D9386A]">COMMUNITY SPEAKING EXCHANGE</p>
              <p className="text-xs font-extrabold text-[#3C3C3C]">
                Review 2 peers → Earn +2 ⚡ & +30 XP to unlock reviews on your own recordings
              </p>
            </div>
            <div className="px-3 py-1.5 rounded-2xl bg-white border-2 border-[#FFB8CE] text-sm font-black text-[#D9386A] whitespace-nowrap shrink-0 num-tabular">
              ⚡ {user.energyBolts}
            </div>
          </div>

          {peerFeedbackToast && (
            <div className="spring-pop rounded-2xl bg-[#E6FBE0] border-2 border-[#58CC02] p-3 text-center text-xs font-black text-[#46A302]">
              Review submitted! +15 XP & +3 ⚡ earned. Loading next learner...
            </div>
          )}

          {currentPeer && (
            <div
              className="card-3d rounded-[22px] bg-white p-4 sm:p-5 space-y-4"
              style={{ ['--lip-color' as string]: '#D4D4D4' }}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="eyebrow-track text-[#1899D6]">
                    {currentPeer.alias} • {currentPeer.bandTarget}
                  </p>
                  <h2 className="text-base font-black text-[#3C3C3C] mt-0.5">{currentPeer.prompt}</h2>
                </div>
                <span className="px-2 py-0.5 rounded-lg bg-[#F7F7F7] border border-[#E5E5E5] text-[11px] font-black text-[#777777] whitespace-nowrap num-tabular">
                  {currentPeer.durationSec}s
                </span>
              </div>

              {/* 3D Audio Player Bar */}
              <div className="rounded-2xl bg-[#F7F7F7] border-2 border-[#E5E5E5] p-3 flex items-center gap-3">
                <button
                  type="button"
                  onClick={handlePlayPeerPreview}
                  className="btn-3d w-11 h-11 rounded-xl bg-[#FF5C8D] text-white flex items-center justify-center shrink-0"
                  style={{ ['--lip-color' as string]: '#D9386A', ['--lip-height' as string]: '3px' }}
                  aria-label="Play peer speaking audio"
                >
                  {isPlayingPeerAudio ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 fill-current" />}
                </button>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-black text-[#3C3C3C]">
                    {isPlayingPeerAudio ? 'Playing learner audio...' : 'Tap Play to listen before rating'}
                  </p>
                  <p className="text-[11px] font-bold text-[#777777] truncate">
                    "{currentPeer.transcriptSnippet}"
                  </p>
                </div>
              </div>

              {/* 4 Tactile 1-5 Star Rating Rows */}
              <div className="space-y-2.5">
                {(['fluency', 'clarity', 'vocabulary', 'pronunciation'] as const).map((key) => {
                  const val = ratings[key];
                  return (
                    <div key={key} className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-[#3C3C3C] capitalize w-28">{key}</span>
                      <div className="flex items-center gap-1.5">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            onClick={() => {
                              haptics.tap('light');
                              setRatings((prev) => ({ ...prev, [key]: star }));
                            }}
                            className="w-8 h-8 rounded-lg flex items-center justify-center active:scale-90 transition-transform"
                            aria-label={`Rate ${key} ${star} out of 5`}
                          >
                            <Star
                              className={`w-5 h-5 ${
                                star <= val
                                  ? 'fill-[#FFC800] text-[#E5A400]'
                                  : 'fill-[#EFEFEF] text-[#D4D4D4]'
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* One-Tap Quick Feedback Chips (No Typing Required!) */}
              <div className="space-y-2">
                <p className="eyebrow-track text-[#777777]">ONE-TAP QUICK FEEDBACK</p>
                <div className="flex flex-wrap gap-1.5">
                  {PRAISE_CHIPS.map((chip) => {
                    const active = selectedChips.includes(chip);
                    return (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => handleToggleChip(chip)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-black border-2 transition-colors ${
                          active
                            ? 'bg-[#E6FBE0] border-[#58CC02] text-[#46A302]'
                            : 'bg-white border-[#E5E5E5] text-[#777777]'
                        }`}
                      >
                        ✓ {chip}
                      </button>
                    );
                  })}
                  {TIP_CHIPS.map((chip) => {
                    const active = selectedChips.includes(chip);
                    return (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => handleToggleChip(chip)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-black border-2 transition-colors ${
                          active
                            ? 'bg-[#FFF9DB] border-[#FFC800] text-[#8C5A00]'
                            : 'bg-white border-[#E5E5E5] text-[#777777]'
                        }`}
                      >
                        💡 {chip}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={handleSubmitPeer}
                className="btn-3d w-full py-3.5 rounded-2xl bg-[#58CC02] text-white text-sm font-black"
                style={{ ['--lip-color' as string]: '#46A302' }}
              >
                Submit Review (+15 XP • +3 ⚡)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
