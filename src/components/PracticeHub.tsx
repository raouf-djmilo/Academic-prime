// Dedicated Practice Hub (Revision 18A) — Free, Renewable IELTS Drills.
// Consolidates Infinite Listening Drills, Long Academic Reading (A-E, U1-U4),
// and clean Cue Cards + Rhythm Guide (migrated from legacy SpeakClub without
// robotic speechSynthesis, fake demo simulation, or empty Peer Swap).
// Zero Unicode emojis; crisp Duolingo Soft Tactile 2.5D cards.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Headphones,
  Mic,
  Play,
  RotateCcw,
  Square,
  Timer,
} from 'lucide-react';
import type { UnitModule } from '../types/ielts';
import { SHADOWING_SENTENCES, SPEAKING_CUE_CARDS } from '../data/ieltsCurriculum';
import {
  SpeakingAcousticMetrics,
  analyzeAcousticFrames,
} from '../lib/speakingAcousticEngine';
import { haptics } from '../services/tgServerless';

interface PracticeHubProps {
  units: UnitModule[];
  selectedUnitId: string;
  onOpenInfiniteListening: (unitId: string) => void;
  onOpenLongReading: (unitId: string) => void;
}

const LONG_READING_UNIT_IDS = ['unit-1', 'unit-2', 'unit-3', 'unit-4'] as const;
const BAR_COUNT = 20;

export function PracticeHub({
  units,
  selectedUnitId,
  onOpenInfiniteListening,
  onOpenLongReading,
}: PracticeHubProps) {
  const [listenUnitId, setListenUnitId] = useState<string>(selectedUnitId || units[0]?.id || 'unit-1');
  const [speakingTab, setSpeakingTab] = useState<'cue' | 'rhythm'>('cue');

  // Cue Cards state (Part 2 1:00 prep + scratchpad + real VAD mic)
  const [cueIdx, setCueIdx] = useState(0);
  const [prepRunning, setPrepRunning] = useState(false);
  const [prepSec, setPrepSec] = useState(60);
  const [showNotes, setShowNotes] = useState(false);
  const [notes, setNotes] = useState('');

  const [isRecording, setIsRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const [micBlocked, setMicBlocked] = useState(false);
  const [metrics, setMetrics] = useState<SpeakingAcousticMetrics | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [playingSelf, setPlayingSelf] = useState(false);
  const [showModel, setShowModel] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const vadTimerRef = useRef<number | null>(null);
  const clockTimerRef = useRef<number | null>(null);
  const framesRef = useRef<number[]>([]);
  const barRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const selfAudioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  blobUrlRef.current = blobUrl;

  // Rhythm Guide state (visual karaoke pace guide, zero robotic TTS)
  const [rhythmIdx, setRhythmIdx] = useState(0);
  const [rhythmSpeed, setRhythmSpeed] = useState<1.0 | 0.8>(1.0);
  const [rhythmActive, setRhythmActive] = useState(false);
  const [litWordIdx, setLitWordIdx] = useState(-1);
  const rhythmTimerRef = useRef<number | null>(null);

  const activeCue = SPEAKING_CUE_CARDS[cueIdx % SPEAKING_CUE_CARDS.length];
  const activeRhythm = SHADOWING_SENTENCES[rhythmIdx % SHADOWING_SENTENCES.length];
  const rhythmWords = useMemo(() => activeRhythm.text.split(/\s+/).filter(Boolean), [activeRhythm]);

  const longReadingUnits = useMemo(
    () => units.filter((u) => (LONG_READING_UNIT_IDS as readonly string[]).includes(u.id)),
    [units]
  );

  useEffect(() => {
    setListenUnitId(selectedUnitId || units[0]?.id || 'unit-1');
  }, [selectedUnitId, units]);

  useEffect(() => {
    if (!prepRunning) return;
    const id = window.setInterval(() => {
      if (!document.hidden) {
        setPrepSec((s) => {
          if (s <= 1) {
            setPrepRunning(false);
            return 0;
          }
          return s - 1;
        });
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [prepRunning]);

  const stopRhythmGuide = () => {
    if (rhythmTimerRef.current !== null) {
      window.clearInterval(rhythmTimerRef.current);
      rhythmTimerRef.current = null;
    }
    setRhythmActive(false);
    setLitWordIdx(-1);
  };

  const stopRecording = () => {
    if (vadTimerRef.current !== null) {
      window.clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
    if (clockTimerRef.current !== null) {
      window.clearInterval(clockTimerRef.current);
      clockTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    } else if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    barRefs.current.forEach((el) => {
      if (el) el.style.transform = 'scaleY(0.18)';
    });
    if (framesRef.current.length >= 10) {
      const targetMin = activeCue.part === 'Part 2' ? 12 : activeCue.part === 'Part 3' ? 10 : 8;
      setMetrics(analyzeAcousticFrames(framesRef.current, 0.1, targetMin));
    }
    setIsRecording(false);
  };

  useEffect(() => {
    const onVis = () => {
      if (document.hidden) {
        stopRecording();
        stopRhythmGuide();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      stopRecording();
      stopRhythmGuide();
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };
  }, []);

  const startRecording = async () => {
    stopRhythmGuide();
    setPrepRunning(false);
    setMicBlocked(false);
    setMetrics(null);
    setRecSec(0);
    if (selfAudioRef.current && !selfAudioRef.current.paused) {
      selfAudioRef.current.pause();
      setPlayingSelf(false);
    }
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    setBlobUrl(null);
    framesRef.current = [];

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setMicBlocked(true);
      return;
    }

    try {
      haptics.tap('medium');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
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
        if (blob.size > 0) setBlobUrl(URL.createObjectURL(blob));
        stream.getTracks().forEach((t) => t.stop());
        if (streamRef.current === stream) streamRef.current = null;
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

      setIsRecording(true);
      let cursor = 0;
      vadTimerRef.current = window.setInterval(() => {
        if (document.hidden) return;
        analyser.getFloatTimeDomainData(timeData);
        let sq = 0;
        for (let i = 0; i < timeData.length; i++) sq += timeData[i] * timeData[i];
        const rms = Math.sqrt(sq / timeData.length);
        framesRef.current.push(rms);
        const level = Math.min(1, Math.max(0.16, rms * 5.2));
        const barEl = barRefs.current[cursor % BAR_COUNT];
        if (barEl) barEl.style.transform = `scaleY(${level.toFixed(2)})`;
        cursor += 1;
      }, 100);

      clockTimerRef.current = window.setInterval(() => {
        if (!document.hidden) setRecSec((s) => s + 1);
      }, 1000);
    } catch {
      setMicBlocked(true);
      setIsRecording(false);
    }
  };

  const startRhythmGuide = () => {
    stopRecording();
    stopRhythmGuide();
    haptics.tap('light');
    setRhythmActive(true);
    setLitWordIdx(0);
    const stepMs = Math.round(370 / rhythmSpeed);
    let idx = 0;
    rhythmTimerRef.current = window.setInterval(() => {
      if (document.hidden) return;
      idx += 1;
      if (idx >= rhythmWords.length) {
        stopRhythmGuide();
      } else {
        setLitWordIdx(idx);
      }
    }, stepMs);
  };

  const resetCue = (nextIdx: number) => {
    stopRecording();
    setCueIdx((nextIdx + SPEAKING_CUE_CARDS.length) % SPEAKING_CUE_CARDS.length);
    setPrepRunning(false);
    setPrepSec(60);
    setMetrics(null);
    setMicBlocked(false);
    setShowModel(false);
  };

  const mm = String(Math.floor(prepSec / 60)).padStart(2, '0');
  const ss = String(prepSec % 60).padStart(2, '0');
  const targetMinSec = activeCue.part === 'Part 2' ? 12 : activeCue.part === 'Part 3' ? 10 : 8;

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-4 pb-nav-safe space-y-5">
      <div>
        <p className="eyebrow-track text-[#0284C7]">RENEWABLE TRAINING STUDIO</p>
        <h1 className="text-2xl font-black text-[#0F172A]">Practice</h1>
      </div>

      {/* CARD 1: INFINITE LISTENING DRILLS */}
      <section
        className="tactile-25d rounded-3xl bg-white border-[#BAE6FD] p-4 sm:p-5 space-y-3"
        style={{ ['--lip-color' as string]: '#7DD3FC' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#0284C7] flex items-center gap-1.5">
              <Headphones className="w-3.5 h-3.5" />
              <span>PROCEDURAL AUDIO SPRITE ENGINE</span>
            </p>
            <h2 className="text-base font-black text-[#0F172A]">Infinite Listening Drills</h2>
            <p className="text-xs font-bold text-[#64748B]">
              Fresh numbers, dates, postcodes, surnames, and map directions with real acoustic stress.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <label htmlFor="practice-listen-unit" className="text-[11px] font-extrabold text-[#475569]">
            Unit:
          </label>
          <select
            id="practice-listen-unit"
            value={listenUnitId}
            onChange={(e) => {
              haptics.select();
              setListenUnitId(e.target.value);
            }}
            className="flex-1 min-w-[160px] h-10 rounded-xl bg-[#F8FAFC] border border-[#CBD5E1] px-3 text-xs font-black text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
          >
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                Unit {u.number} — {u.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              haptics.tap('medium');
              onOpenInfiniteListening(listenUnitId);
            }}
            className="tactile-25d tactile-25d-interactive h-10 px-4 rounded-xl bg-[#1CB0F6] border-[#1899D6] text-white text-xs font-black inline-flex items-center gap-1.5 shrink-0"
            style={{ ['--lip-color' as string]: '#1899D6' }}
          >
            <span>Start Sprint</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>

      {/* CARD 2: LONG ACADEMIC READING (A-E) — ONLY READY UNITS U1-U4 */}
      <section
        className="tactile-25d rounded-3xl bg-white border-[#BBF7D0] p-4 sm:p-5 space-y-3"
        style={{ ['--lip-color' as string]: '#86EFAC' }}
      >
        <div className="space-y-0.5">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#059669] flex items-center gap-1.5">
            <BookOpen className="w-3.5 h-3.5" />
            <span>EXTENDED PASSAGE B (A–E)</span>
          </p>
          <h2 className="text-base font-black text-[#0F172A]">Long Academic Reading</h2>
          <p className="text-xs font-bold text-[#64748B]">
            5-paragraph exam-style passages with 5 mixed questions and live WPM pace tracking.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {longReadingUnits.map((u) => (
            <button
              key={u.id}
              type="button"
              onClick={() => {
                haptics.tap('light');
                onOpenLongReading(u.id);
              }}
              className="tactile-25d tactile-25d-interactive px-3.5 py-2.5 rounded-2xl bg-[#F7FFF2] border-[#BBF7D0] text-left flex items-center justify-between gap-2"
              style={{ ['--lip-color' as string]: '#86EFAC' }}
            >
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#059669]">
                  Unit {u.number} · Passage B
                </p>
                <p className="text-xs font-black text-[#0F172A] truncate">{u.title}</p>
              </div>
              <ArrowRight className="w-4 h-4 text-[#059669] shrink-0" />
            </button>
          ))}
        </div>
      </section>

      {/* CARD 3: CUE CARDS & RHYTHM GUIDE (CLEAN SPEAKING PRACTICE) */}
      <section
        className="tactile-25d rounded-3xl bg-white border-[#FBCFE8] p-4 sm:p-5 space-y-3.5"
        style={{ ['--lip-color' as string]: '#F9A8D4' }}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="space-y-0.5">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#BE185D] flex items-center gap-1.5">
              <Mic className="w-3.5 h-3.5" />
              <span>FREE SPEAKING PRACTICE</span>
            </p>
            <h2 className="text-base font-black text-[#0F172A]">Cue Cards &amp; Rhythm Guide</h2>
          </div>

          <div className="liquid-glass-bar p-1 inline-flex items-center gap-1">
            {(['cue', 'rhythm'] as const).map((tab) => {
              const active = speakingTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    haptics.select();
                    stopRecording();
                    stopRhythmGuide();
                    setSpeakingTab(tab);
                  }}
                  className={`relative z-10 h-7 px-3 rounded-full text-[11px] font-black transition-colors ${
                    active ? 'bg-[#FF5C8D] text-white' : 'text-[#475569]'
                  }`}
                >
                  {tab === 'cue' ? 'Cue Cards' : 'Rhythm'}
                </button>
              );
            })}
          </div>
        </div>

        {speakingTab === 'cue' ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-black text-[#BE185D] num-tabular">
                {activeCue.part} · {activeCue.topic} ({cueIdx + 1}/{SPEAKING_CUE_CARDS.length})
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => resetCue(cueIdx - 1)}
                  aria-label="Previous cue card"
                  className="w-8 h-8 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center text-[#334155]"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => resetCue(cueIdx + 1)}
                  aria-label="Next cue card"
                  className="w-8 h-8 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center text-[#334155]"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="rounded-2xl bg-[#FFF2F6] border border-[#FBCFE8] p-3.5 space-y-2">
              <p className="text-sm font-black text-[#0F172A] leading-snug">{activeCue.prompt}</p>
              <ul className="space-y-0.5 text-xs font-bold text-[#475569] list-disc pl-4">
                {activeCue.bullets.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </div>

            {activeCue.part === 'Part 2' && (
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    haptics.tap('light');
                    if (prepSec === 0) setPrepSec(60);
                    setPrepRunning((r) => !r);
                  }}
                  className="h-8 px-3 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-[11px] font-black text-[#92400E] inline-flex items-center gap-1.5 num-tabular"
                >
                  <Timer className="w-3.5 h-3.5" />
                  <span>{prepRunning ? `Prep ${mm}:${ss}` : `1:00 Prep (${mm}:${ss})`}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowNotes((s) => !s)}
                  className="text-[11px] font-extrabold text-[#64748B] underline"
                >
                  {showNotes ? 'Hide Scratchpad' : 'Show Scratchpad'}
                </button>
              </div>
            )}

            {showNotes && (
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                placeholder="Quick keywords (who, where, why)..."
                className="w-full rounded-xl bg-[#F8FAFC] border border-[#CBD5E1] p-2.5 text-xs font-semibold text-[#0F172A] focus:outline-none focus:border-[#FF5C8D]"
              />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => (isRecording ? stopRecording() : startRecording())}
                className="tactile-25d tactile-25d-interactive flex-1 h-11 px-4 rounded-2xl text-white text-xs sm:text-sm font-black inline-flex items-center justify-center gap-2"
                style={{
                  backgroundColor: isRecording ? '#EF4444' : '#FF5C8D',
                  borderColor: isRecording ? '#DC2626' : '#D9386A',
                  ['--lip-color' as string]: isRecording ? '#B91C1C' : '#BE185D',
                }}
              >
                {isRecording ? <Square className="w-4 h-4 fill-current" /> : <Mic className="w-4 h-4" />}
                <span className="num-tabular">
                  {isRecording ? `Stop (${recSec}s)` : metrics ? 'Re-record' : 'Record Answer'}
                </span>
              </button>

              {blobUrl && !isRecording && (
                <>
                  <audio
                    ref={selfAudioRef}
                    src={blobUrl}
                    onEnded={() => setPlayingSelf(false)}
                    onPause={() => setPlayingSelf(false)}
                    onError={() => setPlayingSelf(false)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      haptics.tap('light');
                      const el = selfAudioRef.current;
                      if (!el) return;
                      if (playingSelf) {
                        el.pause();
                        setPlayingSelf(false);
                      } else {
                        el.play()
                          .then(() => setPlayingSelf(true))
                          .catch(() => setPlayingSelf(false));
                      }
                    }}
                    className="tactile-25d tactile-25d-interactive h-11 px-3.5 rounded-2xl bg-white border-[#7DD3FC] text-[#0369A1] text-xs font-black inline-flex items-center gap-1.5 shrink-0"
                    style={{ ['--lip-color' as string]: '#38BDF8' }}
                  >
                    {playingSelf ? (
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

            <div className="rounded-xl bg-[#FFF7FA] border border-[#FCE7F3] px-3 py-2 flex items-center justify-center gap-1 h-11">
              {Array.from({ length: BAR_COUNT }).map((_, i) => (
                <span
                  key={i}
                  ref={(el) => {
                    barRefs.current[i] = el;
                  }}
                  className="w-1.5 h-6 rounded-full origin-center transition-transform duration-75"
                  style={{
                    backgroundColor: isRecording ? '#EC4899' : '#F9A8D4',
                    transform: 'scaleY(0.18)',
                  }}
                />
              ))}
            </div>

            {micBlocked && (
              <p className="text-xs font-bold text-[#BE123C] bg-[#FFF1F2] border border-[#FDA4AF] rounded-xl px-3 py-2">
                Microphone permission is required for live recording. Enable mic access in Telegram settings and retry.
              </p>
            )}

            {metrics && (
              <div className="grid grid-cols-3 gap-1.5 text-center">
                <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] py-2 px-1">
                  <p className="text-[9px] font-extrabold uppercase text-[#64748B]">Active</p>
                  <p className="text-sm font-black text-[#0F172A] num-tabular">
                    {metrics.activeSpeechSec.toFixed(1)}s
                  </p>
                </div>
                <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] py-2 px-1">
                  <p className="text-[9px] font-extrabold uppercase text-[#64748B]">Long Pauses</p>
                  <p className="text-sm font-black text-[#0F172A] num-tabular">{metrics.longPauseCount}</p>
                </div>
                <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] py-2 px-1">
                  <p className="text-[9px] font-extrabold uppercase text-[#64748B]">Est. Pace</p>
                  <p className="text-sm font-black text-[#0F172A]">
                    {metrics.activeSpeechSec >= targetMinSec ? metrics.estPaceLabel : '—'}
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowModel((m) => !m)}
              className="text-xs font-black text-[#92400E] underline"
            >
              {showModel ? 'Hide Band 8+ Sample' : 'View Band 8+ Sample'}
            </button>
            {showModel && (
              <div className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] p-3 space-y-1.5">
                <p className="text-xs font-bold text-[#1E293B] leading-relaxed">
                  “{activeCue.band8ModelText}”
                </p>
                <p className="text-[11px] font-extrabold text-[#92400E]">
                  Key phrases: {activeCue.powerCollocations.join(' · ')}
                </p>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-black text-[#0284C7] num-tabular">
                {rhythmIdx + 1}/{SHADOWING_SENTENCES.length} · {activeRhythm.topicTag}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    haptics.select();
                    stopRhythmGuide();
                    setRhythmSpeed((s) => (s === 1.0 ? 0.8 : 1.0));
                  }}
                  className="h-8 px-2.5 rounded-xl bg-[#F0F9FF] border border-[#BAE6FD] text-[11px] font-black text-[#0284C7] num-tabular"
                >
                  {rhythmSpeed}x
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopRhythmGuide();
                    setRhythmIdx((i) => (i - 1 + SHADOWING_SENTENCES.length) % SHADOWING_SENTENCES.length);
                  }}
                  aria-label="Previous sentence"
                  className="w-8 h-8 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center text-[#334155]"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopRhythmGuide();
                    setRhythmIdx((i) => (i + 1) % SHADOWING_SENTENCES.length);
                  }}
                  aria-label="Next sentence"
                  className="w-8 h-8 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center text-[#334155]"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] flex flex-wrap gap-1.5 leading-relaxed">
              {rhythmWords.map((w, idx) => {
                const isLit = idx === litWordIdx;
                const clean = w.toLowerCase().replace(/[^a-z]/g, '');
                const isStress = activeRhythm.stressWords.some((sw) => sw.toLowerCase() === clean);
                return (
                  <span
                    key={`${w}-${idx}`}
                    className={`px-1.5 py-0.5 rounded-lg text-sm font-black transition-colors ${
                      isLit
                        ? 'bg-[#FFC800] text-[#0F172A]'
                        : isStress
                        ? 'text-[#0284C7] underline decoration-2 underline-offset-4'
                        : 'text-[#1E293B]'
                    }`}
                  >
                    {w}
                  </span>
                );
              })}
            </div>

            <p className="text-[11.5px] font-bold text-[#64748B]">
              Visual pace guide ({activeRhythm.focusFeature}) — read aloud matching the highlighted stress beat.
            </p>

            <button
              type="button"
              onClick={() => (rhythmActive ? stopRhythmGuide() : startRhythmGuide())}
              className="tactile-25d tactile-25d-interactive w-full py-2.5 rounded-2xl bg-[#1CB0F6] border-[#1899D6] text-white text-xs font-black inline-flex items-center justify-center gap-1.5"
              style={{ ['--lip-color' as string]: '#1899D6' }}
            >
              {rhythmActive ? <RotateCcw className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              <span>{rhythmActive ? 'Stop Rhythm Guide' : 'Start Visual Rhythm Guide'}</span>
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
