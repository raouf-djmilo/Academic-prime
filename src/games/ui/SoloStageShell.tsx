// 100% Local Solo Training Shell (Revision 25A.2)
// - ZERO createGameRoom, ZERO SQLite room code, ZERO OPEN ROOMS entry
// - ZERO VoiceSessionProvider, ZERO VoiceGlassDock, ZERO WebRTC call
// - Ends cleanly on "Practice Complete" with Practice Again | Challenge a Friend
import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { Award, Clock, Flame, Play, RotateCcw, SlidersHorizontal, Users, X } from 'lucide-react';
import type { UnitModule } from '../../types/ielts';
import { haptics } from '../../services/tgServerless';
import { useTelegramBackButton } from '../../lib/telegramNative';
import { LazyErrorBoundary, LazyLoadingFallback } from '../../components/LazyErrorBoundary';
import { ALLOWED_SOLO_ROUNDS, formatScheduleSummary } from '../cartridges/vox-duel/matchConfig';
import type {
  GameHostSDK,
  GameManifest,
  GameMatchSummary,
  GamePlayerIdentity,
  GameRoomRecord,
  VoxPaceMode,
  VoxTotalRounds,
} from '../core/types';

interface SoloStageShellProps {
  game: GameManifest;
  seed: number;
  currentUser: GamePlayerIdentity;
  units: UnitModule[];
  onSaveToSrs: (entry: UnitModule['guidebookVocab'][number]) => void;
  onPracticeAgain: () => void;
  onChallengeFriend: () => void;
  onClose: () => void;
}

function playTone(frequencyHz: number, durationMs = 90): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = frequencyHz;
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationMs / 1000 + 0.02);
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, durationMs + 100);
  } catch {
    // ignore audio block
  }
}

export function SoloStageShell({
  game,
  seed,
  currentUser,
  units,
  onSaveToSrs,
  onPracticeAgain,
  onChallengeFriend,
  onClose,
}: SoloStageShellProps) {
  const isVoxDuel = game.id === 'vox-duel';
  const [summary, setSummary] = useState<GameMatchSummary | null>(null);
  const [soloRounds, setSoloRounds] = useState<VoxTotalRounds>(1);
  const [soloPace, setSoloPace] = useState<VoxPaceMode>('classic');
  const [soloStarted, setSoloStarted] = useState(!isVoxDuel);
  const cleanupFnsRef = useRef<Array<() => void>>([]);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useTelegramBackButton(true, () => onCloseRef.current());

  const virtualRoom = useMemo<GameRoomRecord>(
    () => ({
      roomCode: 'SOLO',
      gameId: game.id,
      hostUserId: currentUser.telegramId,
      networkMode: 'async',
      status: 'active',
      seed,
      config: isVoxDuel
        ? {
            soloPractice: true,
            soloConfigured: true,
            totalRounds: soloRounds,
            roleMode: 'one_by_one',
            paceMode: soloPace,
            phase: 'playing',
          }
        : { soloPractice: true, phase: 'playing' },
      realtimeEndpoint: null,
      expiresAt: Date.now() + 3600_000,
      createdAt: Date.now(),
      inviteUrl: '',
      participants: [
        {
          userId: currentUser.telegramId,
          displayName: currentUser.displayName,
          username: currentUser.username,
          photoUrl: currentUser.photoUrl,
          avatarUrl: currentUser.photoUrl,
          arcadeXp: 0,
          tokens: 0,
          rankTier: 'Bronze',
          wins: 0,
          losses: 0,
          isOnline: true,
          role: 'host',
          status: 'joined',
          score: 0,
          timeMs: 0,
          accuracyPct: 0,
          payload: {},
          submittedAt: null,
        },
      ],
    }),
    [
      game.id,
      isVoxDuel,
      soloRounds,
      soloPace,
      currentUser.telegramId,
      currentUser.displayName,
      currentUser.username,
      currentUser.photoUrl,
      seed,
    ]
  );

  const sdk = useMemo<GameHostSDK>(() => {
    const findUnitVocab = (lemma: string): UnitModule['guidebookVocab'][number] | null => {
      const clean = lemma.trim().toLowerCase();
      for (const unit of units) {
        const hit = unit.guidebookVocab.find((v) => v.word.trim().toLowerCase() === clean);
        if (hit) return hit;
      }
      return null;
    };

    const saveWordsToSrs = (lemmas: string[]): number => {
      let saved = 0;
      const seen = new Set<string>();
      for (const raw of lemmas) {
        const clean = raw.trim().toLowerCase();
        if (!clean || seen.has(clean)) continue;
        seen.add(clean);
        onSaveToSrs(
          findUnitVocab(clean) || {
            word: raw.trim(),
            ipa: '',
            pos: 'academic',
            bandLevel: 'Band 7+',
            meaningAr: '',
            meaningEn: 'Saved from solo practice for review.',
            collocation: raw.trim(),
            example: `Review "${raw.trim()}" in context to use it accurately.`,
          }
        );
        saved += 1;
      }
      return saved;
    };

    return {
      currentUser,
      room: virtualRoom,
      audio: {
        stopAll: () => {
          if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
        },
        playTone,
        isMicSupported: () =>
          typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia),
      },
      lexicon: { saveWordsToSrs, findUnitVocab },
      transport: {
        mode: game.networkMode,
        roomCode: 'SOLO',
        submitResult: async () => ({ ok: true }),
        refreshRoom: async () => virtualRoom,
      },
      onComplete: async (result) => {
        setSummary(result);
      },
      onExit: () => onCloseRef.current(),
      registerCleanup: (fn) => {
        cleanupFnsRef.current.push(fn);
      },
    };
  }, [currentUser, virtualRoom, game.networkMode, units, onSaveToSrs]);

  useEffect(() => {
    return () => {
      sdk.audio.stopAll();
      const fns = cleanupFnsRef.current.splice(0);
      for (const fn of fns) {
        try {
          fn();
        } catch {
          // ignore cleanup error
        }
      }
    };
  }, [sdk]);

  const LazyCartridge = useMemo(() => {
    if (!game.loader) return null;
    return lazy(game.loader);
  }, [game]);

  return (
    <div
      className="fixed inset-0 z-50 canvas-dots flex flex-col overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label={`${game.title} Solo Training`}
    >
      <header className="relative z-10 pt-safe px-4 h-[56px] bg-white/95 backdrop-blur-md border-b border-[#E2E8F0] flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            haptics.tap('light');
            sdk.audio.stopAll();
            onClose();
          }}
          className="liquid-glass-bar liquid-glass-circle liquid-glass-press w-[36px] h-[36px] flex items-center justify-center text-[#334155]"
          aria-label="Exit solo training"
        >
          <X className="relative z-10 w-4 h-4" strokeWidth={2.5} />
        </button>

        <div className="min-w-0 text-center">
          <p className="text-[13px] font-black text-[#0F172A] truncate leading-tight">
            {game.title}
          </p>
          <p className="text-[10px] font-extrabold text-[#0284C7] tracking-wide truncate">
            Solo Training
          </p>
        </div>

        <span className="h-7 px-2.5 rounded-full bg-[#F0F9FF] border border-[#BAE6FD] text-[10px] font-black text-[#0369A1] inline-flex items-center shrink-0">
          Practice
        </span>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-3 pb-safe flex flex-col">
        <div className="max-w-lg w-full mx-auto flex-1 flex flex-col space-y-3">
          {!summary && isVoxDuel && !soloStarted && (
            <section className="my-auto rounded-3xl bg-white/90 backdrop-blur-md border border-slate-900/10 shadow-[0_10px_30px_rgba(15,23,42,0.08)] p-5 space-y-4">
              <div className="text-center space-y-1">
                <div className="w-11 h-11 rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] mx-auto flex items-center justify-center text-[#0284C7]">
                  <SlidersHorizontal className="w-5 h-5" strokeWidth={2.2} />
                </div>
                <h2 className="text-lg font-black text-[#0F172A]">Quick Practice Setup</h2>
                <p className="text-[11px] font-bold text-[#64748B]">
                  100% private run — no room code, no opponent needed.
                </p>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-[#475569]">Rounds</span>
                  <div className="inline-flex items-center gap-1 p-0.5 rounded-full bg-[#F1F5F9] border border-[#E2E8F0]">
                    {ALLOWED_SOLO_ROUNDS.map((r) => {
                      const active = soloRounds === r;
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => {
                            haptics.tap('light');
                            setSoloRounds(r);
                          }}
                          className={`min-w-[40px] h-8 px-2.5 rounded-full text-xs font-black num-tabular border transition-all ${
                            active
                              ? 'bg-[#E0F2FE] text-[#0369A1] border-[#7DD3FC] shadow-[0_2px_8px_rgba(14,165,233,0.16)]'
                              : 'border-transparent text-[#475569] hover:text-[#0F172A]'
                          }`}
                        >
                          {r}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-[#475569]">Pace</span>
                  <div className="inline-flex items-center gap-1 p-0.5 rounded-full bg-[#F1F5F9] border border-[#E2E8F0]">
                    {(
                      [
                        { id: 'classic', label: 'Classic' },
                        { id: 'blitz', label: 'Blitz +15%' },
                      ] as const
                    ).map((opt) => {
                      const active = soloPace === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            haptics.tap('light');
                            setSoloPace(opt.id);
                          }}
                          className={`h-8 px-3 rounded-full text-xs font-black inline-flex items-center gap-1 border transition-all ${
                            active
                              ? opt.id === 'blitz'
                                ? 'bg-[#DCFCE7] text-[#15803D] border-[#86EFAC] shadow-[0_2px_8px_rgba(16,185,129,0.16)]'
                                : 'bg-[#E0F2FE] text-[#0369A1] border-[#7DD3FC] shadow-[0_2px_8px_rgba(14,165,233,0.16)]'
                              : 'border-transparent text-[#475569] hover:text-[#0F172A]'
                          }`}
                        >
                          {opt.id === 'blitz' ? (
                            <Flame className="w-3.5 h-3.5" strokeWidth={2.2} />
                          ) : (
                            <Clock className="w-3.5 h-3.5" strokeWidth={2.2} />
                          )}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2 text-center text-[11px] font-extrabold text-[#334155] num-tabular">
                {formatScheduleSummary({ totalRounds: soloRounds, paceMode: soloPace })}
              </div>

              <button
                type="button"
                onClick={() => {
                  haptics.tap('medium');
                  setSoloStarted(true);
                }}
                className="tactile-25d tactile-25d-interactive w-full h-11 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-sm font-black inline-flex items-center justify-center gap-2"
                style={{ ['--lip-color' as string]: '#0284C7' }}
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Start Practice</span>
              </button>
            </section>
          )}

          {!summary && (!isVoxDuel || soloStarted) && LazyCartridge && (
            <LazyErrorBoundary>
              <Suspense fallback={<LazyLoadingFallback />}>
                <LazyCartridge key={`solo-${seed}-${soloRounds}-${soloPace}`} sdk={sdk} />
              </Suspense>
            </LazyErrorBoundary>
          )}

          {summary && (
            <section className="tactile-25d rounded-3xl bg-white p-5 space-y-4 my-auto">
              <div className="text-center space-y-1.5">
                <div className="w-14 h-14 rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] mx-auto flex items-center justify-center">
                  <Award className="w-8 h-8 text-[#0284C7]" strokeWidth={2.2} />
                </div>
                <h2 className="text-xl font-black text-[#0F172A]">Practice Complete</h2>
                <p className="text-xs font-bold text-[#64748B]">
                  Nice run. Practice again or challenge a friend in a live room.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-2.5">
                  <p className="text-[9.5px] font-extrabold uppercase text-[#64748B]">Score</p>
                  <p className="text-base font-black text-[#0F172A] num-tabular">
                    {summary.score}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-2.5">
                  <p className="text-[9.5px] font-extrabold uppercase text-[#64748B]">Match</p>
                  <p className="text-base font-black text-[#0284C7] num-tabular">
                    {summary.accuracyPct}%
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-2.5">
                  <p className="text-[9.5px] font-extrabold uppercase text-[#64748B]">Time</p>
                  <p className="text-base font-black text-[#0F172A] num-tabular">
                    {(summary.timeMs / 1000).toFixed(1)}s
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    haptics.tap('medium');
                    setSummary(null);
                    onPracticeAgain();
                  }}
                  className="tactile-25d tactile-25d-interactive h-11 rounded-2xl bg-white border-[#CBD5E1] text-[#0F172A] text-xs font-black inline-flex items-center justify-center gap-1.5"
                  style={{ ['--lip-color' as string]: '#CBD5E1' }}
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Practice Again</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    haptics.tap('medium');
                    onChallengeFriend();
                  }}
                  className="tactile-25d tactile-25d-interactive h-11 rounded-2xl bg-[#0EA5E9] border-[#0284C7] text-white text-xs font-black inline-flex items-center justify-center gap-1.5"
                  style={{ ['--lip-color' as string]: '#0284C7' }}
                >
                  <Users className="w-4 h-4" />
                  <span>Challenge a Friend</span>
                </button>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
