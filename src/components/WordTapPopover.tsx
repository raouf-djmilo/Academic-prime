// Duolingo-inspired Tap-to-Define Lexicon Popover (IELTS Edition).
// - Solid Duolingo Soft Tactile 2.5D card (NO blur, uniform 1px border + 3px lip)
// - Decoupled bubble + caret clamp geometry (zero viewport clipping on edges)
// - Scroll-safe gesture (>6px drag cancels tap; dismiss on scroll/outside/Esc)
// - Formal AllowGloss enforcement ('full' | 'ipa_only' | 'locked')
// - Shared AudioArbiter word pronunciation (guideAudioPlayer.playWord)
// - Zero Unicode emojis, zero Lightning Credits

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Lock, Volume2, X } from 'lucide-react';
import type { SrsCard, UnitModule } from '../types/ielts';
import {
  GlossAccess,
  GlossContextMode,
  LexiconEntry,
  allowGloss,
  computePopoverGeometry,
  lookupLexiconEntry,
} from '../lib/lexiconEngine';
import { GuideClipPlayState, PlayerSnapshot, guideAudioPlayer } from '../lib/guideAudioPlayer';
import { getActiveUserPrefs } from '../lib/userPrefs';
import { haptics } from '../services/tgServerless';

const TAP_MOVE_CANCEL_PX = 6;
const POPOVER_EST_HEIGHT = 148;

export interface ActiveWordTap {
  surface: string;
  entry: LexiconEntry;
  access: Exclude<GlossAccess, 'locked'>;
  rect: { left: number; right: number; top: number; bottom: number };
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderExampleWithUnderline(sentence: string, lemma: string): React.ReactNode {
  if (!sentence || !lemma) return sentence;
  const stem = lemma.length > 4 ? lemma.slice(0, -1) : lemma;
  const re = new RegExp(`(\\b${escapeRegex(stem)}[a-z]*\\b)`, 'i');
  const parts = sentence.split(re);
  if (parts.length === 1) return sentence;
  return parts.map((part, i) =>
    i === 1 ? (
      <span key={i} className="font-extrabold text-[#0369A1] border-b-[1.5px] border-[#38BDF8]">
        {part}
      </span>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
}

function WordPlayingBars() {
  return (
    <span className="inline-flex items-end gap-[2px] h-3 w-3 justify-center" aria-hidden="true">
      <span className="w-[2px] h-2.5 rounded-full bg-current guide-bar-anim" style={{ animationDelay: '0ms' }} />
      <span className="w-[2px] h-3 rounded-full bg-current guide-bar-anim" style={{ animationDelay: '160ms' }} />
      <span className="w-[2px] h-2 rounded-full bg-current guide-bar-anim" style={{ animationDelay: '320ms' }} />
    </span>
  );
}

interface WordTapPopoverProps {
  active: ActiveWordTap | null;
  srsCards?: SrsCard[];
  onSaveToSrs?: (entry: UnitModule['guidebookVocab'][number]) => void;
  onDismiss: () => void;
}

export function WordTapPopover({
  active,
  srsCards = [],
  onSaveToSrs,
  onDismiss,
}: WordTapPopoverProps) {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [playInfo, setPlayInfo] = useState<PlayerSnapshot>({
    key: null,
    state: 'idle',
    wordMode: 'normal',
    loadingSlow: false,
  });
  const [measuredH, setMeasuredH] = useState<number>(POPOVER_EST_HEIGHT);

  useEffect(() => {
    return guideAudioPlayer.subscribe(setPlayInfo);
  }, []);

  useEffect(() => {
    if (!active) return;
    const node = popoverRef.current;
    if (node) {
      const h = Math.round(node.getBoundingClientRect().height);
      if (h > 40 && Math.abs(h - measuredH) > 4) setMeasuredH(h);
    }
  }, [active, measuredH]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        guideAudioPlayer.stop();
        onDismiss();
      }
    };
    const onScroll = () => {
      onDismiss();
    };
    const onOutside = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (popoverRef.current && target && popoverRef.current.contains(target)) return;
      onDismiss();
    };

    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    const timer = window.setTimeout(() => {
      document.addEventListener('pointerdown', onOutside, true);
    }, 0);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      document.removeEventListener('pointerdown', onOutside, true);
    };
  }, [active, onDismiss]);

  const geometry = useMemo(() => {
    if (!active || typeof window === 'undefined') return null;
    return computePopoverGeometry({
      anchorLeft: active.rect.left,
      anchorRight: active.rect.right,
      anchorTop: active.rect.top,
      anchorBottom: active.rect.bottom,
      vpWidth: window.innerWidth,
      vpHeight: window.innerHeight,
      bubbleWidth: 268,
      bubbleHeight: measuredH,
      edgePad: 12,
      cornerRadius: 14,
      bottomSafe: 86,
    });
  }, [active, measuredH]);

  if (!active || !geometry || typeof document === 'undefined') return null;

  const { entry, access } = active;
  const canPlayAudio = guideAudioPlayer.hasWordAudio(entry.lemma);
  const canPlaySlow = guideAudioPlayer.hasSlowWordAudio(entry.lemma);
  const wordKey = `word:${entry.lemma.toLowerCase()}`;
  const isThisWordActive = playInfo.key === wordKey;
  const isPlaying = isThisWordActive && (playInfo.state === 'playing' || playInfo.state === 'loading');
  const isLoadingSlow = isThisWordActive && playInfo.loadingSlow;
  const activeSpeedLabel =
    isThisWordActive && playInfo.wordMode === 'slow' ? 'Slow' : guideAudioPlayer.getLastWordMode(entry.lemma) === 'slow' ? 'Slow' : '1x';
  const isSaved = srsCards.some(
    (c) =>
      c.word.toLowerCase() === entry.lemma.toLowerCase() ||
      c.word.toLowerCase() === active.surface.toLowerCase()
  );

  const handlePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canPlayAudio) return;
    haptics.tap('light');
    guideAudioPlayer.playWordSmart(entry.lemma);
  };

  const handleToggleSpeed = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canPlayAudio || !canPlaySlow) return;
    haptics.select();
    const next = activeSpeedLabel === 'Slow' ? 'normal' : 'slow';
    guideAudioPlayer.playWordSmart(entry.lemma, next);
  };

  const handleSave = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!onSaveToSrs || isSaved) return;
    haptics.success();
    onSaveToSrs({
      word: entry.lemma,
      ipa: entry.ipa,
      pos: entry.pos,
      bandLevel: entry.tier === 1 ? 'AWL Core' : 'Lexicon',
      meaningEn: entry.defSimpleEn,
      meaningAr: entry.glossAr,
      collocation: entry.lemma,
      example: entry.exampleEn || '',
    });
  };

  const caretSize = 11;
  const isBelow = geometry.placement === 'below';

  return createPortal(
    <div
      ref={popoverRef}
      role="tooltip"
      aria-label={`Definition of ${entry.lemma}`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="fixed z-[80] tactile-25d rounded-[14px] p-3 text-[#0F172A] spring-pop"
      style={{
        left: `${geometry.boxLeft}px`,
        top: `${geometry.boxTop}px`,
        width: `${geometry.bubbleWidth}px`,
        backgroundColor: '#FFFFFF',
        borderColor: '#CBD5E1',
        ['--lip-color' as string]: '#94A3B8',
      }}
    >
      {/* Decoupled Triangle Caret pointing directly at tapped word */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute w-3 h-3 bg-white rotate-45"
        style={{
          left: `${geometry.arrowLeft - caretSize / 2}px`,
          ...(isBelow
            ? {
                top: '-6px',
                borderTop: '1px solid #CBD5E1',
                borderLeft: '1px solid #CBD5E1',
              }
            : {
                bottom: '-6px',
                borderBottom: '1px solid #94A3B8',
                borderRight: '1px solid #94A3B8',
              }),
        }}
      />

      <div className="relative z-10 space-y-1.5">
        {/* Top Row: lemma (tappable to replay neural audio!) + pos + crisp IPA + close */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-baseline gap-1.5 flex-wrap min-w-0">
            {canPlayAudio ? (
              <button
                type="button"
                onClick={handlePlay}
                aria-label={`Play pronunciation of ${entry.lemma}`}
                className="text-[14.5px] font-black text-[#0F172A] leading-none hover:text-[#0284C7] active:scale-[0.98] transition-colors text-left cursor-pointer"
              >
                {entry.lemma}
              </button>
            ) : (
              <span className="text-[14.5px] font-black text-[#0F172A] leading-none">
                {entry.lemma}
              </span>
            )}
            <span className="px-1.5 py-[1px] rounded bg-[#F1F5F9] border border-[#E2E8F0] text-[9.5px] font-extrabold text-[#475569] uppercase tracking-wide">
              {entry.pos}
            </span>
            {entry.ipa && (
              <span className="text-[11px] font-bold text-[#475569]">{entry.ipa}</span>
            )}
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              guideAudioPlayer.stop();
              onDismiss();
            }}
            aria-label="Close definition"
            className="w-5 h-5 rounded-full bg-[#F1F5F9] text-[#64748B] flex items-center justify-center shrink-0"
          >
            <X className="w-3 h-3" strokeWidth={2.5} />
          </button>
        </div>

        {access === 'ipa_only' ? (
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-2 py-1 leading-snug">
              <Lock className="w-3 h-3 shrink-0" />
              <span>Meaning hidden during active question</span>
            </p>
            {canPlayAudio && (
              <button
                type="button"
                onClick={handlePlay}
                aria-label={`Pronounce ${entry.lemma}`}
                className="w-7 h-7 rounded-lg border flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: isPlaying ? '#0284C7' : '#E0F2FE',
                  borderColor: isPlaying ? '#0369A1' : '#7DD3FC',
                  color: isPlaying ? '#FFFFFF' : '#0284C7',
                }}
              >
                {isPlaying ? <WordPlayingBars /> : <Volume2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Simple English Gloss */}
            <p className="text-[12.5px] font-bold text-[#1E293B] leading-snug">
              {entry.defSimpleEn}
            </p>

            {/* Short Example Sentence (Tier 1 academic words only) */}
            {entry.tier === 1 && entry.exampleEn && (
              <p className="text-[11px] font-semibold text-[#64748B] leading-snug">
                {renderExampleWithUnderline(entry.exampleEn, entry.lemma)}
              </p>
            )}

            {/* Slim Micro-Bar: 2-Tap Neural Play | 1x/Slow chip | RTL Arabic Gloss | + SRS */}
            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#E2E8F0]">
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                {canPlayAudio && (
                  <button
                    type="button"
                    onClick={handlePlay}
                    aria-label={`Pronounce ${entry.lemma} (${activeSpeedLabel})`}
                    title="Tap again for slow pronunciation"
                    className="w-7 h-7 rounded-lg border flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: isPlaying ? '#0284C7' : '#E0F2FE',
                      borderColor: isPlaying ? '#0369A1' : '#7DD3FC',
                      color: isPlaying ? '#FFFFFF' : '#0284C7',
                    }}
                  >
                    {isPlaying ? <WordPlayingBars /> : <Volume2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
                  </button>
                )}
                {canPlayAudio && canPlaySlow && (
                  <button
                    type="button"
                    onClick={handleToggleSpeed}
                    className={`h-6 px-1.5 rounded-md border text-[9.5px] font-black whitespace-nowrap shrink-0 num-tabular ${
                      activeSpeedLabel === 'Slow'
                        ? 'bg-[#FEF3C7] border-[#F59E0B] text-[#92400E]'
                        : 'bg-[#F8FAFC] border-[#CBD5E1] text-[#475569]'
                    }`}
                  >
                    {isLoadingSlow ? 'Loading...' : activeSpeedLabel}
                  </button>
                )}
                {getActiveUserPrefs().glossLang !== 'en' && (
                  <span
                    dir="rtl"
                    className="text-[12px] font-bold text-[#0284C7] font-arabic truncate"
                  >
                    {isLoadingSlow ? 'Loading slow...' : entry.glossAr}
                  </span>
                )}
              </div>

              {onSaveToSrs && (
                <button
                  type="button"
                  onClick={handleSave}
                  className={`h-6 px-2 rounded-full text-[10px] font-extrabold border whitespace-nowrap shrink-0 ${
                    isSaved
                      ? 'bg-[#DCFCE7] border-[#86EFAC] text-[#15803D]'
                      : 'bg-[#F8FAFC] border-[#CBD5E1] text-[#334155]'
                  }`}
                >
                  {isSaved ? 'Saved' : '+ SRS'}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}

interface LexiconTextProps {
  text: string;
  lexicon: Record<string, LexiconEntry> | null;
  mode: GlossContextMode;
  spoilerSet?: Set<string>;
  onTapWord: (tap: ActiveWordTap) => void;
  dottedClassName?: string;
}

const EMPTY_SPOILERS = new Set<string>();

/**
 * Splits prose into plain punctuation + interactive dotted-underline word buttons.
 * Enforces scroll-safe tap cancellation (>6px movement cancels tap).
 */
export function LexiconText({
  text,
  lexicon,
  mode,
  spoilerSet = EMPTY_SPOILERS,
  onTapWord,
  dottedClassName = 'border-b-[1.5px] border-dotted border-[#94A3B8] hover:bg-[#F0F9FF] active:bg-[#E0F2FE] rounded-[2px]',
}: LexiconTextProps) {
  const downPosRef = useRef<{ x: number; y: number } | null>(null);
  const movedRef = useRef(false);

  if (!lexicon || mode === 'exam_sim') {
    return <>{text}</>;
  }

  const parts = text.split(/([A-Za-z]+)/);

  return (
    <>
      {parts.map((part, idx) => {
        if (!part || !/^[A-Za-z]+$/.test(part)) {
          return <React.Fragment key={idx}>{part}</React.Fragment>;
        }
        const access = allowGloss(part, mode, spoilerSet, lexicon);
        if (access === 'locked') {
          return <React.Fragment key={idx}>{part}</React.Fragment>;
        }
        const entry = lookupLexiconEntry(part, lexicon);
        if (!entry) return <React.Fragment key={idx}>{part}</React.Fragment>;

        const isSpoilerProtected = access === 'ipa_only';
        // 15% Visual Rule: dotted underline ONLY on Tier-1 academic words (never Tier-2 or spoilers!)
        const showDotUnderline = !isSpoilerProtected && entry.tier === 1;
        return (
          <span
            key={idx}
            role="button"
            tabIndex={0}
            onPointerDown={(e) => {
              downPosRef.current = { x: e.clientX, y: e.clientY };
              movedRef.current = false;
            }}
            onPointerMove={(e) => {
              if (!downPosRef.current) return;
              const dist = Math.hypot(
                e.clientX - downPosRef.current.x,
                e.clientY - downPosRef.current.y
              );
              if (dist > TAP_MOVE_CANCEL_PX) movedRef.current = true;
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (movedRef.current) {
                movedRef.current = false;
                return;
              }
              const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
              haptics.tap('light');
              onTapWord({
                surface: part,
                entry,
                access,
                rect: {
                  left: rect.left,
                  right: rect.right,
                  top: rect.top,
                  bottom: rect.bottom,
                },
              });
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                onTapWord({
                  surface: part,
                  entry,
                  access,
                  rect: {
                    left: rect.left,
                    right: rect.right,
                    top: rect.top,
                    bottom: rect.bottom,
                  },
                });
              }
            }}
            className={`cursor-pointer touch-manipulation transition-colors ${
              showDotUnderline ? dottedClassName : ''
            }`}
          >
            {part}
          </span>
        );
      })}
    </>
  );
}
