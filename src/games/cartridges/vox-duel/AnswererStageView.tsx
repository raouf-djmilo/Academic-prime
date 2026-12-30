// Vox Duel v2.1 — Duolingo-Clean Luminous Slate Answerer Stage View
// - Zero 4x repetition of the 6-word rule: dynamic CTA ("Write X more words" -> "Confirm Answer")
// - Clear opponent question card with dual Listen + 0.8x Slow controls (audio URL or TTS, no autoplay)
// - ONE Unified Mission Strip merging intent/tense or active challenge + clickable helper chips
// - Ladder-calibrated "?" sentence starter templates (Relaxed / Standard / Pro)
// - Telegram WebView (375px) visualViewport keyboard sync hides bottom Voice Dock while typing
// - Pure Lucide icons only (TOTAL_EMOJIS: 0, BLUR_CLASS_HITS: 0), zero autoFocus, zero Ghost leftovers
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  Ban,
  Check,
  HelpCircle,
  Lightbulb,
  Lock,
  Mic,
  Plus,
  RotateCcw,
  ShieldAlert,
  Square,
  Target,
  Volume2,
} from 'lucide-react';
import { PlayerAvatar } from '../../ui/PlayerAvatar';
import { LiveWaveform120 } from './LiveWaveform120';
import { EvaluationLoadingCard } from './EvaluationLoadingCard';
import { RoundVerdictView } from './RoundVerdictView';
import {
  evaluateLocalChallenge,
  resolveChallengeDisplayWords,
  textContainsWordOrStem,
} from './challengeEngine';
import type { ChallengeSpec, LadderMode } from './challengeMatrix';
import { extractAnswerTurnContext } from './answerIntent';
import { runStage0TextGate, tokenizeWords } from './textUtils';
import { VOX_MAX_RECORD_SEC } from './voiceCapture';
import type { AnswerAuditResult, TopicCard, VoxPhase } from './types';

interface AnswererStageViewProps {
  round: number;
  totalRounds?: number;
  ladderMode?: LadderMode;
  scoreboard?: { myLabel: string; myTotal: number; oppLabel: string; oppTotal: number } | null;
  phase: VoxPhase;
  topic: TopicCard;
  challenge?: ChallengeSpec | null;
  questionToAnswer: string;
  questionAudioUrl?: string | null;
  questionAudioBytes?: ArrayBuffer | null;
  questionAudioStatus?: 'idle' | 'loading' | 'ready' | 'fallback';
  onRetryQuestionAudio?: () => void;
  onAudioPlaybackChange?: (playing: boolean) => void;
  questionIsTopicBackup?: boolean;
  askerLabel: string;
  askerUserId?: string;
  askerAvatarUrl?: string;
  timeLeftSec: number;
  writeTotalSec: number;
  speakTotalSec: number;
  answerText: string;
  pasteWarning: string | null;
  isRecording: boolean;
  isStartingMic?: boolean;
  silenceAlert?: boolean;
  recordElapsedSec: number;
  getLiveLevel: () => number;
  micError: string | null;
  auditResult: AnswerAuditResult | null;
  auditError?: string | null;
  auditErrorCode?: string | null;
  onRetryAudit?: () => void;
  watcherName: string | null;
  completeLabel: string;
  transitionCountdownSec?: number | null;
  verdictReadyCount?: number;
  verdictIAmReady?: boolean;
  shareBreakdown?: boolean;
  privacyBusy?: boolean;
  onToggleSharePrivacy?: (nextShared: boolean) => void;
  onShadowActiveChange?: (active: boolean) => void;
  shadowRecovery?: {
    enabled: boolean;
    cloneLocalMicTrack?: () => MediaStreamTrack | null;
    prepareMic?: () => Promise<void>;
    releaseMic?: () => Promise<void>;
    onRecover: (payload: {
      expectedText: string;
      spokenText: string;
      skills: string[];
    }) => Promise<{ ok: boolean; recovered: boolean; matchPct: number; xpAwarded: number; error?: string }>;
  } | null;
  onChangeAnswer: (nextText: string) => void;
  onPasteBlocked: () => void;
  onLockAnswer: () => void;
  onToggleRecord: () => void;
  onCancelRecord?: () => void;
  onSkipSpeakTextOnly?: () => void;
  onCompleteTurn: () => void;
}

function cleanAskerDisplayLabel(rawLabel: string): string {
  const s = String(rawLabel || 'Opponent')
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s || 'Opponent';
}

const STAGE_STEPS = [
  { key: 'write', label: '1 Answer' },
  { key: 'speak', label: '2 Speak' },
  { key: 'results', label: '3 Results' },
] as const;

const SHORT_ANSWERER_DIRECTIVES: Record<string, string> = {
  personal_angle: 'Personal angle (I / my)',
  everyday_habit: 'Habit word (usually / often)',
  past_memory: 'Past Simple tense',
  future_plan: 'Future (will / going to)',
  give_reason: 'Reason (because / since)',
  add_example: 'Example (for example / like)',
  compare_two: 'Compare two options',
  advice_mode: 'Advice (should / better to)',
  hypothetical_if: 'Hypothetical (would / could)',
  two_sides: 'Two sides (although / however)',
  cause_effect: 'Cause & result',
  boss_if_reason: 'Would + because',
  boss_precision_sprint: '80%+ · 100-165 WPM',
};

const LADDER_STARTER_TEMPLATES: Record<LadderMode, string[]> = {
  relaxed: [
    'I think ... because ...',
    'Yes, I usually ... in my daily life.',
  ],
  standard: [
    'From my view, ... because ... For example, ...',
    'I prefer ... rather than ..., since ...',
  ],
  pro: [
    'While some argue ..., I believe ... as it leads to ...',
    'In the long run, ... outweighs ... because ...',
  ],
};

export function AnswererStageView({
  round,
  totalRounds = 2,
  ladderMode,
  scoreboard = null,
  phase,
  topic,
  challenge = null,
  questionToAnswer,
  questionAudioUrl = null,
  questionAudioBytes = null,
  questionAudioStatus = 'idle',
  onRetryQuestionAudio,
  onAudioPlaybackChange,
  questionIsTopicBackup = false,
  askerLabel,
  askerUserId = 'asker',
  askerAvatarUrl,
  timeLeftSec,
  writeTotalSec,
  speakTotalSec,
  answerText,
  pasteWarning,
  isRecording,
  isStartingMic = false,
  silenceAlert = false,
  recordElapsedSec,
  getLiveLevel,
  micError,
  auditResult,
  auditError = null,
  auditErrorCode = null,
  onRetryAudit,
  watcherName,
  completeLabel,
  transitionCountdownSec = null,
  verdictReadyCount = 0,
  verdictIAmReady = false,
  shareBreakdown = false,
  privacyBusy = false,
  onToggleSharePrivacy,
  onShadowActiveChange,
  shadowRecovery = null,
  onChangeAnswer,
  onPasteBlocked,
  onLockAnswer,
  onToggleRecord,
  onCancelRecord,
  onSkipSpeakTextOnly,
  onCompleteTurn,
}: AnswererStageViewProps) {
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [showStarterHint, setShowStarterHint] = useState(false);
  const [playingMode, setPlayingMode] = useState<'normal' | 'slow' | null>(null);
  const [waitingAudioMode, setWaitingAudioMode] = useState<'normal' | 'slow' | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const bufferSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const decodedBufferRef = useRef<AudioBuffer | null>(null);
  const decodedBytesRef = useRef<ArrayBuffer | null>(null);
  const sharedAudioElRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const blobBytesRef = useRef<ArrayBuffer | null>(null);
  const playSeqRef = useRef(0);
  const pendingPlayModeRef = useRef<'normal' | 'slow' | null>(null);
  const prefersReducedMotion = Boolean(useReducedMotion());

  const resolvedLadder: LadderMode = ladderMode || topic.ladder || 'standard';

  // Persistent <audio playsinline> element matching EchoArena's battle-tested iOS WKWebView player
  const getOrCreateSharedAudio = useCallback((): HTMLAudioElement | null => {
    if (typeof Audio === 'undefined') return null;
    if (!sharedAudioElRef.current) {
      const el = new Audio();
      el.preload = 'auto';
      el.setAttribute('playsinline', 'true');
      el.setAttribute('webkit-playsinline', 'true');
      el.preservesPitch = true;
      (el as unknown as { webkitPreservesPitch?: boolean }).webkitPreservesPitch = true;
      sharedAudioElRef.current = el;
    }
    return sharedAudioElRef.current;
  }, []);

  const getOrCreateAudioContext = useCallback((): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      return audioCtxRef.current;
    }
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      audioCtxRef.current = ctx;
      return ctx;
    } catch {
      return null;
    }
  }, []);

  const stopQuestionAudio = useCallback(() => {
    playSeqRef.current += 1;
    pendingPlayModeRef.current = null;
    setWaitingAudioMode(null);
    if (sharedAudioElRef.current) {
      try {
        sharedAudioElRef.current.onended = null;
        sharedAudioElRef.current.onerror = null;
        sharedAudioElRef.current.pause();
        sharedAudioElRef.current.currentTime = 0;
      } catch {
        // ignore audio reset error
      }
    }
    if (bufferSourceRef.current) {
      try {
        bufferSourceRef.current.onended = null;
        bufferSourceRef.current.stop();
        bufferSourceRef.current.disconnect();
      } catch {
        // ignore stop errors on finished source
      }
      bufferSourceRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore TTS cancel restrictions
      }
    }
    setPlayingMode(null);
    onAudioPlaybackChange?.(false);
  }, [onAudioPlaybackChange]);

  const playSpeechSynthesisFallback = useCallback(
    (mode: 'normal' | 'slow') => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window) || !questionToAnswer) {
        setPlayingMode(null);
        onAudioPlaybackChange?.(false);
        return;
      }
      try {
        const utter = new SpeechSynthesisUtterance(questionToAnswer);
        utter.lang = 'en-US';
        utter.rate = mode === 'slow' ? 0.8 : 0.98;
        utter.onend = () => {
          setPlayingMode(null);
          onAudioPlaybackChange?.(false);
        };
        utter.onerror = () => {
          setPlayingMode(null);
          onAudioPlaybackChange?.(false);
        };
        setPlayingMode(mode);
        onAudioPlaybackChange?.(true);
        window.speechSynthesis.speak(utter);
      } catch {
        setPlayingMode(null);
        onAudioPlaybackChange?.(false);
      }
    },
    [questionToAnswer, onAudioPlaybackChange]
  );

  // Secondary fallback: Web Audio API (if HTMLAudioElement playback rejects on an unusual WebView)
  const playViaWebAudioFallback = useCallback(
    async (mode: 'normal' | 'slow', bytes: ArrayBuffer): Promise<boolean> => {
      const ctx = getOrCreateAudioContext();
      if (!ctx) return false;
      try {
        if (ctx.state === 'suspended') await ctx.resume();
        let buf = decodedBufferRef.current;
        if (!buf || decodedBytesRef.current !== bytes) {
          buf = await ctx.decodeAudioData(bytes.slice(0));
          decodedBufferRef.current = buf;
          decodedBytesRef.current = bytes;
        }
        const src = ctx.createBufferSource();
        const gain = ctx.createGain();
        src.buffer = buf;
        src.playbackRate.value = mode === 'slow' ? 0.8 : 1.0;
        gain.gain.value = 1.0;
        src.connect(gain);
        gain.connect(ctx.destination);
        src.onended = () => {
          if (bufferSourceRef.current === src) bufferSourceRef.current = null;
          setPlayingMode(null);
          onAudioPlaybackChange?.(false);
        };
        bufferSourceRef.current = src;
        setWaitingAudioMode(null);
        setPlayingMode(mode);
        onAudioPlaybackChange?.(true);
        src.start(0);
        return true;
      } catch (err) {
        console.debug('[tts-audio] web_audio_fallback_failed', err instanceof Error ? err.message : String(err));
        return false;
      }
    },
    [getOrCreateAudioContext, onAudioPlaybackChange]
  );

  // Primary player: persistent <audio playsinline> with pause -> src -> playbackRate -> load -> play
  const playViaPersistentAudio = useCallback(
    (mode: 'normal' | 'slow', srcUrl: string, bytesFallback: ArrayBuffer | null) => {
      const el = getOrCreateSharedAudio();
      if (!el) {
        if (bytesFallback) {
          playViaWebAudioFallback(mode, bytesFallback).then((ok) => {
            if (!ok) playSpeechSynthesisFallback(mode);
          });
        } else {
          playSpeechSynthesisFallback(mode);
        }
        return;
      }
      const seq = ++playSeqRef.current;
      const targetRate = mode === 'slow' ? 0.8 : 1.0;
      const currentSrc = el.getAttribute('data-src') || '';
      const srcChanged = currentSrc !== srcUrl;
      try {
        el.pause();
      } catch {
        // ignore pause
      }
      el.onended = null;
      el.onerror = null;
      el.onplaying = null;
      if (srcChanged) {
        el.src = srcUrl;
        el.setAttribute('data-src', srcUrl);
      } else {
        try {
          el.currentTime = 0;
        } catch {
          // ignore seek reset
        }
      }
      el.preservesPitch = true;
      (el as unknown as { webkitPreservesPitch?: boolean }).webkitPreservesPitch = true;
      el.playbackRate = targetRate;
      if (srcChanged) {
        try {
          el.load();
        } catch {
          // ignore load
        }
      }
      // Re-apply playbackRate inside 'playing' so iOS WebKit never resets 0.8x back to 1.0
      el.onplaying = () => {
        if (seq !== playSeqRef.current) return;
        el.preservesPitch = true;
        (el as unknown as { webkitPreservesPitch?: boolean }).webkitPreservesPitch = true;
        el.playbackRate = targetRate;
      };
      el.onended = () => {
        if (seq !== playSeqRef.current) return;
        setPlayingMode(null);
        onAudioPlaybackChange?.(false);
      };
      el.onerror = () => {
        if (seq !== playSeqRef.current) return;
        console.debug('[tts-audio] persistent_audio_error');
        if (bytesFallback) {
          playViaWebAudioFallback(mode, bytesFallback).then((ok) => {
            if (!ok && seq === playSeqRef.current) playSpeechSynthesisFallback(mode);
          });
        } else {
          playSpeechSynthesisFallback(mode);
        }
      };
      setWaitingAudioMode(null);
      setPlayingMode(mode);
      onAudioPlaybackChange?.(true);
      const p = el.play();
      if (p && typeof p.catch === 'function') {
        p.catch((err) => {
          if (seq !== playSeqRef.current) return;
          console.debug('[tts-audio] persistent_audio_rejected', err instanceof Error ? err.message : String(err));
          if (bytesFallback) {
            playViaWebAudioFallback(mode, bytesFallback).then((ok) => {
              if (!ok && seq === playSeqRef.current) playSpeechSynthesisFallback(mode);
            });
          } else {
            playSpeechSynthesisFallback(mode);
          }
        });
      }
    },
    [getOrCreateSharedAudio, onAudioPlaybackChange, playViaWebAudioFallback, playSpeechSynthesisFallback]
  );

  // Sync Blob URL from questionAudioBytes (EchoArena order: create new -> keep -> revoke old)
  useEffect(() => {
    if (!questionAudioBytes) {
      decodedBufferRef.current = null;
      decodedBytesRef.current = null;
      if (blobUrlRef.current) {
        const old = blobUrlRef.current;
        blobUrlRef.current = null;
        blobBytesRef.current = null;
        try {
          URL.revokeObjectURL(old);
        } catch {
          // ignore revoke error
        }
      }
      return;
    }
    if (blobBytesRef.current !== questionAudioBytes) {
      const old = blobUrlRef.current;
      const nextUrl = URL.createObjectURL(new Blob([questionAudioBytes], { type: 'audio/mpeg' }));
      blobUrlRef.current = nextUrl;
      blobBytesRef.current = questionAudioBytes;
      decodedBufferRef.current = null;
      decodedBytesRef.current = questionAudioBytes;
      if (old) {
        try {
          URL.revokeObjectURL(old);
        } catch {
          // ignore revoke error
        }
      }
    }
    const pending = pendingPlayModeRef.current;
    if (pending && blobUrlRef.current) {
      pendingPlayModeRef.current = null;
      playViaPersistentAudio(pending, blobUrlRef.current, questionAudioBytes);
    }
  }, [questionAudioBytes, playViaPersistentAudio]);

  // If fetch failed while user was waiting on Loading..., smoothly play fallback voice
  useEffect(() => {
    if (questionAudioStatus === 'fallback' && pendingPlayModeRef.current) {
      const pending = pendingPlayModeRef.current;
      pendingPlayModeRef.current = null;
      setWaitingAudioMode(null);
      playSpeechSynthesisFallback(pending);
    }
  }, [questionAudioStatus, playSpeechSynthesisFallback]);

  useEffect(() => {
    return () => {
      stopQuestionAudio();
      if (blobUrlRef.current) {
        try {
          URL.revokeObjectURL(blobUrlRef.current);
        } catch {
          // ignore
        }
        blobUrlRef.current = null;
        blobBytesRef.current = null;
      }
      if (sharedAudioElRef.current) {
        try {
          sharedAudioElRef.current.pause();
          sharedAudioElRef.current.removeAttribute('src');
          sharedAudioElRef.current.load();
        } catch {
          // ignore
        }
        sharedAudioElRef.current = null;
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, [stopQuestionAudio]);

  // Auto-stop playback on phase change or question change
  useEffect(() => {
    if (phase !== 'ANSWERER_WRITE' && phase !== 'ANSWERER_SPEAK') {
      stopQuestionAudio();
    }
  }, [phase, stopQuestionAudio]);

  useEffect(() => {
    stopQuestionAudio();
  }, [questionToAnswer, stopQuestionAudio]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const baseHeight = Math.max(window.innerHeight || 0, vv.height || 0);
    const onResize = () => {
      const shrink = baseHeight - vv.height;
      setKeyboardOpen(shrink > 120 || vv.height < 500);
    };
    onResize();
    vv.addEventListener('resize', onResize);
    return () => {
      vv.removeEventListener('resize', onResize);
    };
  }, []);

  // Hide bottom Voice Dock only while keyboard is open during Answerer writing
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const compact = phase === 'ANSWERER_WRITE' && keyboardOpen;
    window.dispatchEvent(new CustomEvent('pa_vox_write_keyboard', { detail: { compact } }));
    return () => {
      window.dispatchEvent(new CustomEvent('pa_vox_write_keyboard', { detail: { compact: false } }));
    };
  }, [phase, keyboardOpen]);

  const oppShortLabel = useMemo(() => {
    const raw = (scoreboard?.oppLabel || watcherName || 'Opp').trim().split(/\s+/)[0] || 'Opp';
    return raw.length > 8 ? `${raw.slice(0, 7)}...` : raw;
  }, [scoreboard?.oppLabel, watcherName]);

  const displayTokens = useMemo(() => {
    const raw = answerText.trim().split(/\s+/).filter(Boolean);
    const out: string[] = [];
    for (const tok of raw) {
      if (!/[a-z0-9]/i.test(tok)) {
        if (out.length > 0) out[out.length - 1] += tok;
        continue;
      }
      out.push(tok);
    }
    return out;
  }, [answerText]);

  const wordCount = useMemo(() => tokenizeWords(answerText).length, [answerText]);
  const turnContext = useMemo(
    () => extractAnswerTurnContext(questionToAnswer),
    [questionToAnswer]
  );
  const stage0Check = useMemo(
    () =>
      wordCount >= 6 && wordCount <= 35
        ? runStage0TextGate({
            role: 'answerer',
            text: answerText,
            questionContext: questionToAnswer,
            enforceConfirmMin: true,
          })
        : { ok: false },
    [answerText, wordCount, questionToAnswer]
  );
  const canLock = wordCount >= 6 && wordCount <= 35 && stage0Check.ok;
  const wordsRemaining = Math.max(0, 6 - wordCount);
  const wordsOver = Math.max(0, wordCount - 35);

  const liveChallengeEval = useMemo(
    () =>
      challenge
        ? evaluateLocalChallenge({ challenge, role: 'answerer', text: answerText, topic })
        : null,
    [challenge, answerText, topic]
  );
  const resolvedWords = useMemo(
    () => (challenge ? resolveChallengeDisplayWords(challenge, topic) : { forbiddenWords: [], requiredWords: [] }),
    [challenge, topic]
  );
  const helperChips = useMemo(() => {
    const list = topic.helperWords || (topic.targetWords ? topic.targetWords.slice(0, 2) : []);
    return list.filter((w): w is string => Boolean(w && w.trim())).slice(0, 2);
  }, [topic]);

  const shortTurnCue = useMemo(
    () => turnContext.hintPillLabel.replace(/^Answer with:\s*/i, '').trim(),
    [turnContext.hintPillLabel]
  );

  const stageMotion = prefersReducedMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, y: 8 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: -6 },
      };
  const stageTransition = prefersReducedMotion
    ? { duration: 0.14 }
    : { type: 'spring' as const, stiffness: 400, damping: 32 };

  const handlePlayQuestion = useCallback(
    (mode: 'normal' | 'slow') => {
      if (playingMode === mode || waitingAudioMode === mode) {
        stopQuestionAudio();
        return;
      }
      stopQuestionAudio();

      // If Clear Voice MP3 is still downloading, queue tap & warm shared <audio> inside gesture
      if (questionAudioStatus === 'loading' && !blobUrlRef.current && !questionAudioUrl) {
        getOrCreateSharedAudio();
        const ctx = getOrCreateAudioContext();
        if (ctx && ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
        pendingPlayModeRef.current = mode;
        setWaitingAudioMode(mode);
        return;
      }

      // Primary path: persistent <audio playsinline> with preservesPitch=true (matches EchoArena iOS fix)
      const activeSrc = blobUrlRef.current || questionAudioUrl;
      if (activeSrc) {
        playViaPersistentAudio(mode, activeSrc, questionAudioBytes);
        return;
      }

      // Only fall back to speechSynthesis when Clear Voice audio genuinely failed to load
      playSpeechSynthesisFallback(mode);
    },
    [
      playingMode,
      waitingAudioMode,
      stopQuestionAudio,
      questionAudioStatus,
      questionAudioBytes,
      questionAudioUrl,
      getOrCreateSharedAudio,
      getOrCreateAudioContext,
      playViaPersistentAudio,
      playSpeechSynthesisFallback,
    ]
  );

  const activeStepIndex =
    phase === 'ANSWERER_SPEAK'
      ? 1
      : phase === 'ANSWERER_AUDIT' || phase === 'ANSWERER_VERDICT'
      ? 2
      : 0;

  const progressPct =
    phase === 'ANSWERER_WRITE'
      ? Math.max(0, Math.min(100, (timeLeftSec / writeTotalSec) * 100))
      : phase === 'ANSWERER_SPEAK'
      ? Math.max(0, Math.min(100, (timeLeftSec / speakTotalSec) * 100))
      : 100;

  const capturePct = Math.max(0, Math.min(100, (recordElapsedSec / VOX_MAX_RECORD_SEC) * 100));

  const insertWordIntoAnswer = (word: string) => {
    if (textContainsWordOrStem(answerText, word)) return;
    const trimmed = answerText.trimEnd();
    onChangeAnswer(trimmed ? `${trimmed} ${word}` : word);
  };

  // Single Unified Mission Strip merging intent/tense OR real challenge + clickable helper chips
  const renderUnifiedMissionStrip = () => {
    const hasRealChallenge = Boolean(
      challenge &&
        challenge.id !== 'clean_classic' &&
        challenge.id !== 'open_wh' &&
        !(challenge.id === 'power_word' && resolvedWords.requiredWords.length === 0)
    );

    if (!hasRealChallenge) {
      if (!shortTurnCue && helperChips.length === 0) return null;
      return (
        <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-6 h-6 rounded-lg bg-white border border-[#E2E8F0] text-[#059669] flex items-center justify-center shrink-0">
              <Target className="w-3.5 h-3.5" strokeWidth={2.2} />
            </span>
            <span className="text-[11.5px] font-bold text-[#334155] leading-snug whitespace-normal break-words">
              {shortTurnCue || 'Direct reply'}
            </span>
          </div>
          {helperChips.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              {helperChips.map((word) => {
                const used = textContainsWordOrStem(answerText, word);
                return (
                  <button
                    key={word}
                    type="button"
                    onClick={() => insertWordIntoAnswer(word)}
                    className={`h-6 px-2.5 rounded-full text-[11px] font-bold border inline-flex items-center gap-1 transition-colors active:scale-95 ${
                      used
                        ? 'bg-[#D1FAE5] border-[#6EE7B7] text-[#047857]'
                        : 'bg-white border-[#E2E8F0] text-[#047857] hover:border-[#6EE7B7]'
                    }`}
                  >
                    {used ? (
                      <Check className="w-3 h-3" strokeWidth={2.5} />
                    ) : (
                      <Plus className="w-3 h-3" strokeWidth={2.2} />
                    )}
                    <span>{word}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    if (!challenge || !liveChallengeEval) return null;

    const isTaboo =
      challenge.id === 'taboo_single' ||
      challenge.id === 'taboo_double' ||
      challenge.id === 'boss_past_taboo';
    const isPower = challenge.id === 'power_word' || challenge.id === 'boss_future_power';
    const isPass = liveChallengeEval.status === 'pass';
    const isFail = liveChallengeEval.status === 'fail';

    return (
      <div
        className={`rounded-2xl border px-3 py-2 flex items-center justify-between gap-2 transition-colors ${
          isPass
            ? 'bg-[#ECFDF5] border-[#A7F3D0]'
            : isFail
            ? 'bg-[#FFF1F2] border-[#FECDD3]'
            : 'bg-[#F8FAFC] border-[#E2E8F0]'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
          <span
            className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 ${
              isPass
                ? 'bg-[#D1FAE5] border-[#A7F3D0] text-[#047857]'
                : isFail
                ? 'bg-[#FFE4E6] border-[#FECDD3] text-[#BE123C]'
                : isTaboo
                ? 'bg-white border-[#E2E8F0] text-[#BE123C]'
                : 'bg-white border-[#E2E8F0] text-[#059669]'
            }`}
          >
            {isPass ? (
              <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
            ) : isTaboo ? (
              <Ban className="w-3.5 h-3.5" strokeWidth={2.2} />
            ) : (
              <Target className="w-3.5 h-3.5" strokeWidth={2.2} />
            )}
          </span>

          {isPower && resolvedWords.requiredWords.length > 0 ? (
            <div className="flex items-center gap-1.5 flex-wrap min-w-0 flex-1">
              <span className="text-[11.5px] font-bold text-[#334155] whitespace-normal break-words">
                {challenge.id === 'boss_future_power' ? 'Future + use' : 'Use word'}
              </span>
              {resolvedWords.requiredWords.map((word) => {
                const used = textContainsWordOrStem(answerText, word);
                return (
                  <button
                    key={word}
                    type="button"
                    onClick={() => insertWordIntoAnswer(word)}
                    className={`h-6 px-2.5 rounded-full text-[11px] font-extrabold border inline-flex items-center gap-1 transition-colors active:scale-95 ${
                      used
                        ? 'bg-[#D1FAE5] border-[#6EE7B7] text-[#047857]'
                        : 'bg-white border-[#A7F3D0] text-[#047857] hover:border-[#34D399]'
                    }`}
                  >
                    {used ? (
                      <Check className="w-3 h-3" strokeWidth={2.6} />
                    ) : (
                      <Plus className="w-3 h-3" strokeWidth={2.3} />
                    )}
                    <span>{word}</span>
                  </button>
                );
              })}
            </div>
          ) : isTaboo && resolvedWords.forbiddenWords.length > 0 ? (
            <div className="flex items-center gap-1.5 flex-wrap min-w-0 flex-1">
              <span className="text-[11.5px] font-bold text-[#334155] whitespace-normal break-words">
                {challenge.id === 'boss_past_taboo' ? 'Past tense · avoid' : 'Avoid'}
              </span>
              {resolvedWords.forbiddenWords.map((word) => {
                const hit = textContainsWordOrStem(answerText, word);
                return (
                  <span
                    key={word}
                    className={`h-6 px-2 rounded-full text-[11px] font-extrabold border inline-flex items-center ${
                      hit
                        ? 'bg-[#FFE4E6] border-[#FDA4AF] text-[#BE123C] line-through'
                        : 'bg-white border-[#E2E8F0] text-[#475569]'
                    }`}
                  >
                    {word}
                  </span>
                );
              })}
            </div>
          ) : (
            <p className="text-[11.5px] font-bold text-[#0F172A] leading-snug min-w-0 flex-1 whitespace-normal break-words">
              {SHORT_ANSWERER_DIRECTIVES[challenge.id] || shortTurnCue || liveChallengeEval.detail}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {challenge.coinMultiplier > 1 && (
            <span className="text-[11px] font-black text-[#059669] num-tabular">
              x{challenge.coinMultiplier.toFixed(2)}
            </span>
          )}
          {isPass && (
            <span className="rounded-full px-2 py-0.5 text-[10px] font-extrabold bg-[#D1FAE5] text-[#047857]">
              Met
            </span>
          )}
          {isFail && (
            <span className="rounded-full px-2 py-0.5 text-[10px] font-extrabold bg-[#FFE4E6] text-[#BE123C]">
              {isTaboo ? 'Fix' : 'Add'}
            </span>
          )}
        </div>
      </div>
    );
  };

  const primaryCtaLabel =
    wordsRemaining > 0
      ? `Write ${wordsRemaining} more ${wordsRemaining === 1 ? 'word' : 'words'}`
      : wordsOver > 0
      ? `Remove ${wordsOver} ${wordsOver === 1 ? 'word' : 'words'}`
      : !stage0Check.ok && stage0Check.reason
      ? 'Fix Answer to Confirm'
      : 'Confirm Answer';

  const starterLines = LADDER_STARTER_TEMPLATES[resolvedLadder] || LADDER_STARTER_TEMPLATES.standard;

  return (
    <div className={`flex flex-col ${keyboardOpen ? 'gap-2 pb-2' : 'gap-2.5 pb-3'}`}>
      {/* Unified Single-Row Step Indicator + Single Right Pill */}
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <nav
          className="inline-flex items-center gap-1.5 text-[12.5px] font-medium shrink-0"
          role="tablist"
          aria-label="Answer progress"
        >
          {STAGE_STEPS.map((step, idx) => {
            const isCurrent = idx === activeStepIndex;
            const isDone = idx < activeStepIndex;
            return (
              <React.Fragment key={step.key}>
                {idx > 0 && <span className="text-[#CBD5E1] select-none">·</span>}
                <span
                  className={`whitespace-nowrap transition-colors ${
                    isCurrent
                      ? 'text-[#059669] font-semibold'
                      : isDone
                      ? 'text-[#475569] font-medium'
                      : 'text-[#94A3B8] font-normal'
                  }`}
                >
                  {step.label}
                </span>
              </React.Fragment>
            );
          })}
        </nav>

        {phase === 'ANSWERER_WRITE' ? (
          <span
            className={`h-7 px-3 rounded-full text-[12px] font-semibold inline-flex items-center num-tabular shrink-0 border transition-colors ${
              timeLeftSec <= 7
                ? 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
                : 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
            }`}
          >
            {Math.ceil(timeLeftSec)}s
          </span>
        ) : phase === 'ANSWERER_SPEAK' ? (
          isRecording ? (
            <span className="text-[11.5px] font-medium text-[#64748B] num-tabular shrink-0">
              {Math.ceil(timeLeftSec)}s left
            </span>
          ) : (
            <span className="h-7 px-3 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[11.5px] font-semibold text-[#047857] inline-flex items-center num-tabular shrink-0">
              {Math.ceil(timeLeftSec)}s
            </span>
          )
        ) : scoreboard ? (
          <span className="h-7 px-3 rounded-full bg-white border border-[#E2E8F0] text-[11px] font-semibold text-[#475569] inline-flex items-center gap-1 num-tabular shrink-0 max-w-[54%]">
            <span className="text-[#0284C7]">You {scoreboard.myTotal}</span>
            <span className="text-[#CBD5E1]">·</span>
            <span className="truncate">
              {oppShortLabel} {scoreboard.oppTotal}
            </span>
          </span>
        ) : (
          <span className="text-[11.5px] font-medium text-[#64748B] num-tabular shrink-0">
            R{round}/{totalRounds}
          </span>
        )}
      </div>

      {/* Hairline progress bar ONLY during write phase */}
      {phase === 'ANSWERER_WRITE' && (
        <div className="h-[2.5px] -mt-1.5 rounded-full bg-[#E2E8F0] overflow-hidden">
          <div
            className={`h-full rounded-full transition-[width] duration-200 ${
              timeLeftSec <= 7 ? 'bg-[#EF4444]' : 'bg-[#10B981]'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}

      {/* Zone 1: Clean Opponent Question Hero Card w/ Listen + 0.8x Slow Controls */}
      {(phase === 'ANSWERER_WRITE' || phase === 'ANSWERER_SPEAK') && (
        <section
          className={`rounded-3xl bg-[#F0FDF4]/85 border border-[#BBF7D0] ${
            keyboardOpen ? 'px-3.5 py-2.5 space-y-2' : 'px-4 py-3.5 space-y-2.5'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-6 h-6 shrink-0 flex items-center justify-center">
              <div className="scale-[0.82] origin-center flex items-center justify-center">
                <PlayerAvatar
                  userId={askerUserId}
                  displayName={askerLabel}
                  avatarUrl={askerAvatarUrl}
                  isOnline={true}
                  presenceStatus="in_room"
                  size="xs"
                  showPresenceDot={false}
                />
              </div>
            </div>
            <span className="text-[10.5px] font-bold uppercase tracking-[0.04em] text-[#047857] leading-snug truncate">
              {questionIsTopicBackup
                ? `Topic Question · ${topic.domain || topic.category}`
                : `${cleanAskerDisplayLabel(askerLabel)} · ${topic.domain || topic.category}`}
            </span>
          </div>

          <p className="text-[16px] font-semibold text-[#0F172A] leading-snug">
            &ldquo;{questionToAnswer}&rdquo;
          </p>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handlePlayQuestion('normal')}
              className={`h-8 px-3 rounded-full border text-[11.5px] font-bold inline-flex items-center gap-1.5 transition-colors active:scale-95 ${
                playingMode === 'normal'
                  ? 'bg-[#059669] border-[#047857] text-white'
                  : 'bg-white border-[#BBF7D0] text-[#047857] hover:border-[#6EE7B7]'
              }`}
              aria-label={playingMode === 'normal' ? 'Stop question audio' : 'Listen to question'}
            >
              {playingMode === 'normal' ? (
                <Square className="w-3 h-3 fill-current" strokeWidth={1.9} />
              ) : (
                <Volume2 className="w-3.5 h-3.5" strokeWidth={2} />
              )}
              <span>
                {waitingAudioMode === 'normal'
                  ? 'Loading...'
                  : playingMode === 'normal'
                  ? 'Stop'
                  : 'Listen'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => handlePlayQuestion('slow')}
              className={`h-8 px-3 rounded-full border text-[11.5px] font-bold inline-flex items-center gap-1 transition-colors active:scale-95 num-tabular ${
                playingMode === 'slow' || waitingAudioMode === 'slow'
                  ? 'bg-[#059669] border-[#047857] text-white'
                  : 'bg-white border-[#BBF7D0] text-[#047857] hover:border-[#6EE7B7]'
              }`}
              aria-label={playingMode === 'slow' ? 'Stop slow audio' : 'Listen to question at 0.8x speed'}
            >
              {playingMode === 'slow' && (
                <Square className="w-2.5 h-2.5 fill-current" strokeWidth={1.9} />
              )}
              <span>
                {waitingAudioMode === 'slow'
                  ? 'Loading...'
                  : playingMode === 'slow'
                  ? 'Stop'
                  : '0.8x Slow'}
              </span>
            </button>

            {questionAudioStatus === 'fallback' && onRetryQuestionAudio ? (
              <button
                type="button"
                onClick={() => onRetryQuestionAudio()}
                className="ml-auto px-2.5 py-0.5 rounded-full border bg-[#FFFBEB] border-[#FDE68A] text-[10px] font-bold text-[#B45309] shrink-0 whitespace-nowrap inline-flex items-center gap-1 active:scale-95"
              >
                <RotateCcw className="w-2.5 h-2.5" strokeWidth={2.3} />
                <span>Retry Voice</span>
              </button>
            ) : (
              (questionAudioStatus === 'ready' ||
                questionAudioStatus === 'loading' ||
                questionAudioStatus === 'fallback' ||
                Boolean(questionAudioUrl)) && (
                <span
                  className={`ml-auto px-2 py-0.5 rounded-full border text-[10px] font-bold shrink-0 w-[86px] text-center whitespace-nowrap ${
                    questionAudioStatus === 'ready' || (questionAudioStatus === 'idle' && questionAudioUrl)
                      ? 'bg-white/90 border-[#BBF7D0] text-[#047857]'
                      : questionAudioStatus === 'loading'
                      ? 'bg-white/90 border-[#E2E8F0] text-[#64748B]'
                      : 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                  }`}
                >
                  {questionAudioStatus === 'loading'
                    ? 'Loading...'
                    : questionAudioStatus === 'fallback'
                    ? 'Fallback Voice'
                    : 'Clear Voice'}
                </span>
              )
            )}
          </div>
        </section>
      )}

      {/* Animated Stage Body */}
      <AnimatePresence mode="wait">
        {phase === 'ANSWERER_WRITE' && (
          <m.div
            key="answerer-write"
            initial={stageMotion.initial}
            animate={stageMotion.animate}
            exit={stageMotion.exit}
            transition={stageTransition}
            className={`flex flex-col ${keyboardOpen ? 'gap-2' : 'gap-2.5'}`}
          >
            {/* Zone 2: Single Unified Mission Strip */}
            {renderUnifiedMissionStrip()}

            {/* Zone 3: Calm Writing Sheet (No "One clear sentence", no placeholder repetition) */}
            <div
              className={`rounded-[22px] bg-white border border-[#E2E8F0] focus-within:border-[#10B981] shadow-[0_4px_14px_rgba(15,23,42,0.03)] flex flex-col justify-between transition-colors ${
                keyboardOpen ? 'p-3 min-h-[104px]' : 'p-3.5 min-h-[136px]'
              }`}
            >
              <textarea
                value={answerText}
                rows={keyboardOpen ? 3 : 4}
                autoCorrect="off"
                spellCheck={false}
                placeholder="Write your answer..."
                onChange={(e) => onChangeAnswer(e.target.value)}
                onPaste={(e) => {
                  e.preventDefault();
                  onPasteBlocked();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  onPasteBlocked();
                }}
                className="w-full bg-transparent border-0 p-0 focus:ring-0 focus:outline-none text-[16.5px] font-medium text-[#0F172A] placeholder:text-[#94A3B8] leading-relaxed resize-none"
              />

              <div className="space-y-2 pt-2">
                {showStarterHint && (
                  <div className="pt-2 border-t border-[#F1F5F9] space-y-1 text-[11.5px] font-medium text-[#047857]">
                    {starterLines.map((line) => (
                      <div key={line} className="flex items-start gap-1.5">
                        <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#059669]" strokeWidth={1.8} />
                        <span>{line}</span>
                      </div>
                    ))}
                  </div>
                )}

                {pasteWarning && (
                  <div className="rounded-xl bg-[#FFFBEB] px-3 py-1.5 flex items-center gap-2 text-[11.5px] font-medium text-[#B45309]">
                    <ShieldAlert className="w-4 h-4 shrink-0" strokeWidth={1.8} />
                    <span>{pasteWarning}</span>
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setShowStarterHint((prev) => !prev)}
                    className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors active:scale-95 ${
                      showStarterHint
                        ? 'bg-[#ECFDF5] text-[#059669]'
                        : 'bg-[#F8FAFC] text-[#64748B] hover:text-[#0F172A]'
                    }`}
                    aria-label="Toggle sentence starter hint"
                    title="Need a starter?"
                  >
                    <HelpCircle className="w-4 h-4" strokeWidth={1.8} />
                  </button>
                  <span
                    className={`text-[12.5px] font-medium num-tabular ${
                      wordCount > 35
                        ? 'text-[#DC2626]'
                        : wordCount >= 6
                        ? 'text-[#059669]'
                        : 'text-[#64748B]'
                    }`}
                  >
                    {wordCount} / 35 words
                  </span>
                </div>
              </div>
            </div>
          </m.div>
        )}

        {phase === 'ANSWERER_SPEAK' && (
          <m.div
            key="answerer-speak"
            initial={stageMotion.initial}
            animate={stageMotion.animate}
            exit={stageMotion.exit}
            transition={stageTransition}
            className="flex flex-col gap-3.5"
          >
            <section className="rounded-3xl bg-white border border-[#E2E8F0] px-6 py-5 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                <Lock className="w-3.5 h-3.5" strokeWidth={1.8} />
                <span>Answer Locked</span>
              </div>
              <p className="text-[20px] font-semibold text-[#0F172A] leading-relaxed select-none">
                {displayTokens.join(' ')}
              </p>
            </section>

            <section className="rounded-3xl bg-[#ECFDF5]/75 border border-[#E2E8F0] p-5 space-y-3.5">
              <div className="flex items-center justify-center gap-2 text-[12px] font-semibold uppercase tracking-[0.03em] num-tabular">
                <span
                  className={`w-2 h-2 rounded-full ${
                    isRecording ? 'bg-[#EF4444]' : 'bg-[#10B981]'
                  }`}
                />
                <span className={isRecording ? 'text-[#0F172A]' : 'text-[#047857]'}>
                  {isStartingMic
                    ? 'Starting mic...'
                    : isRecording
                    ? `Recording · ${recordElapsedSec.toFixed(1)}s / ${VOX_MAX_RECORD_SEC}s`
                    : 'Mic Ready'}
                </span>
              </div>

              <LiveWaveform120
                bare
                active={isRecording}
                getLevel={getLiveLevel}
                accentColor="#10B981"
              />

              <div className="h-1.5 rounded-full bg-white overflow-hidden">
                <div
                  className={`h-full rounded-full transition-[width] duration-200 ${
                    isRecording ? 'bg-[#EF4444]' : 'bg-[#CBD5E1]'
                  }`}
                  style={{ width: `${isRecording ? capturePct : 0}%` }}
                />
              </div>

              {isRecording && silenceAlert ? (
                <div className="flex items-center justify-center gap-1.5 text-[12px] font-medium text-[#B45309]">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                  <span>No voice detected — speak closer or check your mic.</span>
                </div>
              ) : (
                <p className="text-[12.5px] font-normal text-[#64748B] text-center">
                  {isRecording && recordElapsedSec >= 3
                    ? 'Good pace — tap Done when finished.'
                    : 'Read clearly at a steady pace (aim for 3–8 seconds).'}
                </p>
              )}

              {micError && (
                <div className="rounded-2xl bg-[#FEF2F2] px-3 py-2.5 space-y-2 text-[12px] font-medium text-[#DC2626]">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.8} />
                    <span>{micError}</span>
                  </div>
                  {onSkipSpeakTextOnly && (
                    <button
                      type="button"
                      onClick={onSkipSpeakTextOnly}
                      className="w-full h-8 rounded-xl bg-white border border-[#FECACA] text-[#B91C1C] text-[11.5px] font-bold hover:bg-[#FFF5F5] active:scale-[0.98] transition-colors"
                    >
                      Continue without voice (text only)
                    </button>
                  )}
                </div>
              )}
            </section>
          </m.div>
        )}

        {phase === 'ANSWERER_AUDIT' && (
          <EvaluationLoadingCard
            key="answerer-audit"
            role="answerer"
            spokenText={answerText}
            error={auditError}
            errorCode={auditErrorCode}
            onRetry={onRetryAudit}
          />
        )}

        {phase === 'ANSWERER_VERDICT' && auditResult && (
          <RoundVerdictView
            key="answerer-verdict"
            role="answerer"
            auditResult={auditResult}
            writtenText={answerText}
            questionContext={questionToAnswer}
            ladderMode={resolvedLadder}
            shareBreakdown={shareBreakdown}
            privacyBusy={privacyBusy}
            onToggleSharePrivacy={onToggleSharePrivacy}
            onContinue={onCompleteTurn}
            continueLabel={completeLabel}
            transitionCountdownSec={transitionCountdownSec}
            readyCount={verdictReadyCount}
            iAmReady={verdictIAmReady}
            waitingPartnerName={watcherName}
            onShadowActiveChange={onShadowActiveChange}
            shadowRecovery={shadowRecovery}
          />
        )}
      </AnimatePresence>

      {/* Primary Action Controls — Single dynamic CTA with zero duplicate helper line */}
      {(phase === 'ANSWERER_WRITE' || phase === 'ANSWERER_SPEAK') && (
        <div
          className={`pt-0.5 ${
            phase === 'ANSWERER_WRITE' && keyboardOpen ? 'sticky bottom-1 z-20 bg-[#F8FAFC] pt-1' : ''
          }`}
        >
          {phase === 'ANSWERER_WRITE' && (
            <>
              <button
                type="button"
                disabled={!canLock}
                onClick={onLockAnswer}
                className={`w-full h-[48px] rounded-2xl text-[14px] font-black tracking-wide inline-flex items-center justify-center gap-2 transition-colors ${
                  canLock
                    ? 'tactile-25d tactile-25d-interactive bg-[#22C55E] border-[#16A34A] text-white uppercase'
                    : 'bg-[#E2E8F0] text-[#64748B] cursor-not-allowed'
                }`}
                style={canLock ? { ['--lip-color' as string]: '#16A34A' } : undefined}
              >
                {canLock && <Lock className="w-4 h-4" strokeWidth={2.2} />}
                <span>{primaryCtaLabel}</span>
              </button>
              {wordsRemaining === 0 && wordsOver === 0 && !stage0Check.ok && stage0Check.reason && !keyboardOpen && (
                <p className="text-[11px] font-medium text-[#B45309] text-center pt-1">
                  {stage0Check.reason}
                </p>
              )}
            </>
          )}

          {phase === 'ANSWERER_SPEAK' && (
            isRecording ? (
              <div className="flex items-center gap-2.5">
                {onCancelRecord && (
                  <button
                    type="button"
                    onClick={onCancelRecord}
                    className="tactile-25d tactile-25d-interactive h-[50px] px-5 rounded-2xl bg-white border-[#CBD5E1] text-[#334155] text-[13.5px] font-black inline-flex items-center justify-center gap-1.5 shrink-0"
                    style={{ ['--lip-color' as string]: '#CBD5E1' }}
                  >
                    <RotateCcw className="w-4 h-4 text-[#64748B]" strokeWidth={2} />
                    <span>Retake</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onToggleRecord}
                  className="tactile-25d tactile-25d-interactive flex-1 h-[50px] rounded-2xl bg-[#EF4444] border-[#DC2626] text-white text-[14px] font-black uppercase tracking-wide inline-flex items-center justify-center gap-2"
                  style={{ ['--lip-color' as string]: '#DC2626' }}
                >
                  <Square className="w-4 h-4 fill-current" strokeWidth={1.8} />
                  <span>Done Speaking</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={isStartingMic}
                onClick={() => {
                  stopQuestionAudio();
                  onToggleRecord();
                }}
                className={`tactile-25d tactile-25d-interactive w-full h-[50px] rounded-2xl text-white text-[14px] font-black uppercase tracking-wide inline-flex items-center justify-center gap-2 transition-colors ${
                  isStartingMic ? 'bg-[#34D399] border-[#10B981] cursor-wait' : 'bg-[#22C55E] border-[#16A34A]'
                }`}
                style={{ ['--lip-color' as string]: '#16A34A' }}
              >
                <Mic className="w-4 h-4" strokeWidth={1.9} />
                <span>{isStartingMic ? 'Starting mic...' : 'Tap to Speak'}</span>
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}
