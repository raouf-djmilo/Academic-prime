import React, { useEffect, useState } from 'react';
import { Check, Loader2, Play, Square, X } from 'lucide-react';
import { SrsCard, UnitModule } from '../types/ielts';
import { GUIDEBOOK_EXTRAS } from '../data/guidebookContent';
import { GuideClipPlayState, guideAudioPlayer } from '../lib/guideAudioPlayer';
import { getActiveUserPrefs } from '../lib/userPrefs';
import type { LexiconEntry } from '../lib/lexiconEngine';
import { getCachedLexicon, loadIeltsLexicon } from '../lib/lexiconLoader';
import { ActiveWordTap, LexiconText, WordTapPopover } from './WordTapPopover';
import { haptics } from '../services/tgServerless';

interface GuidebookSheetProps {
  unit: UnitModule;
  srsCards: SrsCard[];
  onSaveToSrs: (entry: UnitModule['guidebookVocab'][number]) => void;
  onClose: () => void;
}

type GuideTab = 'rules' | 'traps' | 'phrases' | 'check';

const TABS: { id: GuideTab; label: string }[] = [
  { id: 'rules', label: 'Rules' },
  { id: 'traps', label: 'Traps' },
  { id: 'phrases', label: 'Phrases' },
  { id: 'check', label: 'Check' },
];

function PlayingBars() {
  return (
    <span className="inline-flex items-end gap-[2px] h-3.5 w-3.5 justify-center" aria-hidden="true">
      <span className="w-[2.5px] h-3 rounded-full bg-current guide-bar-anim" style={{ animationDelay: '0ms' }} />
      <span className="w-[2.5px] h-3 rounded-full bg-current guide-bar-anim" style={{ animationDelay: '180ms' }} />
      <span className="w-[2.5px] h-3 rounded-full bg-current guide-bar-anim" style={{ animationDelay: '340ms' }} />
    </span>
  );
}

function renderDottedWord(
  sentence: string,
  word: string,
  lexicon: Record<string, LexiconEntry> | null,
  onTapWord: (tap: ActiveWordTap) => void
): React.ReactNode {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = sentence.split(new RegExp(`(\\b${escaped}\\w*\\b)`, 'gi'));
  if (parts.length === 1) {
    return <LexiconText text={sentence} lexicon={lexicon} mode="guide" onTapWord={onTapWord} />;
  }
  return parts.map((p, i) =>
    p.toLowerCase().startsWith(word.toLowerCase()) ? (
      <span key={i} className="font-black text-[#0369A1]">
        <LexiconText
          text={p}
          lexicon={lexicon}
          mode="guide"
          onTapWord={onTapWord}
          dottedClassName="border-b-2 border-dotted border-[#38BDF8] hover:bg-[#E0F2FE] rounded-[2px]"
        />
      </span>
    ) : (
      <LexiconText key={i} text={p} lexicon={lexicon} mode="guide" onTapWord={onTapWord} />
    )
  );
}

export function GuidebookSheet({
  unit,
  srsCards,
  onSaveToSrs,
  onClose,
}: GuidebookSheetProps) {
  const [tab, setTab] = useState<GuideTab>('rules');
  const [speed, setSpeed] = useState<0.85 | 1.0>(() => getActiveUserPrefs().audioSpeed);
  const [playInfo, setPlayInfo] = useState<{ key: string | null; state: GuideClipPlayState }>({
    key: null,
    state: 'idle',
  });
  const [checkPick, setCheckPick] = useState<string | null>(null);
  const [checkSubmitted, setCheckSubmitted] = useState(false);
  const [lexicon, setLexicon] = useState<Record<string, LexiconEntry> | null>(() => getCachedLexicon());
  const [activeTap, setActiveTap] = useState<ActiveWordTap | null>(null);

  const extra = GUIDEBOOK_EXTRAS[unit.id];

  useEffect(() => {
    let alive = true;
    if (!lexicon) {
      loadIeltsLexicon()
        .then((dict) => {
          if (alive) setLexicon(dict);
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [lexicon]);

  useEffect(() => {
    setActiveTap(null);
  }, [tab, unit.id]);

  useEffect(() => {
    const unsub = guideAudioPlayer.subscribe(setPlayInfo);
    const onVis = () => {
      if (document.hidden) guideAudioPlayer.stop();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      unsub();
      document.removeEventListener('visibilitychange', onVis);
      guideAudioPlayer.dispose();
    };
  }, []);

  const getClipState = (clipKey: string): GuideClipPlayState =>
    playInfo.key === `${unit.id}:${clipKey}` ? playInfo.state : 'idle';

  const handlePlay = (clipKey: string, fallbackText: string) => {
    haptics.tap('light');
    guideAudioPlayer.play(unit.id, clipKey, fallbackText, speed);
  };

  const activeTabIdx = TABS.findIndex((t) => t.id === tab);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => {
        guideAudioPlayer.dispose();
        onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={`Unit ${unit.number} Guidebook`}
    >
      <div
        className="spring-pop w-full sm:max-w-xl max-h-[88vh] bg-[#F2F4F8] rounded-t-3xl sm:rounded-3xl border border-[#CBD5E1] flex flex-col overflow-hidden pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Solid Theme Header + 0.85x/1x Speed Pill */}
        <div
          className="px-4 py-3.5 text-white flex items-center justify-between gap-2 shrink-0"
          style={{ backgroundColor: unit.themeColor }}
        >
          <div className="min-w-0">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.09em] text-white/90">
              UNIT {unit.number} GUIDEBOOK {extra ? `• ${extra.examTimeCue}` : ''}
            </p>
            <h2 className="text-base sm:text-lg font-black leading-tight truncate">{unit.title}</h2>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                haptics.select();
                setSpeed((s) => (s === 1.0 ? 0.85 : 1.0));
              }}
              className="h-8 px-2.5 rounded-full bg-white/22 hover:bg-white/30 border border-white/35 text-[11px] font-black text-white num-tabular"
              aria-label="Toggle guide voice speed"
            >
              {speed}x
            </button>
            <button
              type="button"
              onClick={() => {
                haptics.tap('light');
                guideAudioPlayer.dispose();
                onClose();
              }}
              className="w-8 h-8 rounded-full bg-black/18 hover:bg-black/28 flex items-center justify-center"
              aria-label="Close guidebook"
            >
              <X className="w-4 h-4 stroke-[3]" />
            </button>
          </div>
        </div>

        {/* Liquid Glass Segmented Switcher (small chrome only!) */}
        <div className="px-4 pt-3 pb-2 shrink-0">
          <div
            role="tablist"
            className="liquid-glass-bar w-full grid grid-cols-4 p-1"
            style={{ ['--active-idx' as string]: activeTabIdx }}
          >
            <div
              aria-hidden="true"
              className="liquid-glass-lens pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/4)] z-[1]"
              style={{ transform: 'translateX(calc(var(--active-idx) * 100%))' }}
            />
            {TABS.map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    haptics.select();
                    setTab(t.id);
                  }}
                  className={`relative z-10 h-8 rounded-full text-xs whitespace-nowrap flex items-center justify-center ${
                    active ? 'font-extrabold text-[#0F172A]' : 'font-bold text-[#64748B]'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scannable Tactile 2.5D Body */}
        <div className="px-4 pb-5 pt-1 overflow-y-auto space-y-3">
          {tab === 'rules' && (
            <>
              <div className="tactile-25d rounded-2xl p-4 space-y-2.5" style={{ ['--lip-color' as string]: '#CBD5E1' }}>
                <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#0284C7]">
                  Core Rule • 3-Step Method
                </p>
                <h3 className="text-[15px] font-black text-[#0F172A] leading-snug">
                  {unit.guidebookGrammarTitle}
                </h3>
                <ul className="space-y-1.5">
                  {(extra?.coreBullets || [unit.guidebookGrammarRule]).map((b, i) => (
                    <li key={i} className="flex items-start gap-2 text-xs font-bold text-[#334155] leading-relaxed">
                      <span className="w-4.5 h-4.5 rounded-full bg-[#E0F2FE] text-[#0284C7] text-[10px] font-black flex items-center justify-center shrink-0 mt-0.5 num-tabular">
                        {i + 1}
                      </span>
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="tactile-25d rounded-2xl p-3.5 space-y-2" style={{ backgroundColor: '#FFFBEB', borderColor: '#FDE68A', ['--lip-color' as string]: '#FCD34D' }}>
                <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#B45309]">
                  Exam Distractor Watch
                </p>
                <ul className="space-y-1">
                  {unit.guidebookDistractors.map((tip) => (
                    <li key={tip} className="text-xs font-bold text-[#334155] leading-snug">
                      • {tip}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-1.5">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#7E22CE] px-0.5">
                  Key Connectors
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {unit.guidebookConnectors.map((conn) => (
                    <span
                      key={conn}
                      className="tactile-25d px-2.5 py-1 rounded-full text-[11px] font-extrabold text-[#6B21A8]"
                      style={{ backgroundColor: '#F3E8FF', borderColor: '#D8B4FE', ['--lip-color' as string]: '#C084FC' }}
                    >
                      {conn}
                    </span>
                  ))}
                </div>
              </div>
            </>
          )}

          {tab === 'traps' && extra && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(['avoid', 'use'] as const).map((kind) => {
                  const isUse = kind === 'use';
                  const st = getClipState(kind);
                  const sentence = isUse ? extra.avoidVsUse.use : extra.avoidVsUse.avoid;
                  return (
                    <div
                      key={kind}
                      className="tactile-25d rounded-2xl p-3.5 space-y-2"
                      style={{
                        backgroundColor: isUse ? '#ECFDF5' : '#FFF1F2',
                        borderColor: st === 'playing' ? (isUse ? '#10B981' : '#F43F5E') : isUse ? '#86EFAC' : '#FDA4AF',
                        ['--lip-color' as string]: isUse ? '#34D399' : '#FB7185',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="text-[10px] font-black uppercase tracking-[0.08em]"
                          style={{ color: isUse ? '#047857' : '#BE123C' }}
                        >
                          {isUse ? 'Use • Band 7+' : 'Avoid • Band 5'}
                        </span>
                        <button
                          type="button"
                          onClick={() => handlePlay(kind, sentence)}
                          aria-label={st === 'playing' ? 'Stop sentence' : `Play ${kind} sentence`}
                          className="w-8 h-8 rounded-xl bg-white border flex items-center justify-center shrink-0"
                          style={{
                            borderColor: isUse ? '#86EFAC' : '#FDA4AF',
                            color: isUse ? '#047857' : '#BE123C',
                          }}
                        >
                          {st === 'loading' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : st === 'playing' ? (
                            <PlayingBars />
                          ) : (
                            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                          )}
                        </button>
                      </div>
                      <p className="text-[13px] font-bold text-[#0F172A] leading-relaxed">
                        “
                        <LexiconText
                          text={sentence}
                          lexicon={lexicon}
                          mode="guide"
                          onTapWord={setActiveTap}
                        />
                        ”
                      </p>
                    </div>
                  );
                })}
              </div>

              <div className="tactile-25d rounded-2xl px-3.5 py-2.5 text-xs font-bold text-[#334155]" style={{ ['--lip-color' as string]: '#CBD5E1' }}>
                Why it scores higher: {extra.avoidVsUse.note}
              </div>
            </div>
          )}

          {tab === 'phrases' && (
            <div className="space-y-2.5">
              {unit.guidebookVocab.map((item, idx) => {
                const clipKey = `vocab-${idx}`;
                const st = getClipState(clipKey);
                const isActive = st === 'playing' || st === 'loading';
                const isSaved = srsCards.some(
                  (c) => c.word.toLowerCase() === item.word.toLowerCase()
                );
                return (
                  <div
                    key={item.word}
                    className="tactile-25d rounded-2xl p-3 space-y-1.5"
                    style={{
                      borderColor: isActive ? '#38BDF8' : '#E2E8F0',
                      backgroundColor: isActive ? '#F0F9FF' : '#FFFFFF',
                      ['--lip-color' as string]: isActive ? '#0284C7' : '#CBD5E1',
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handlePlay(clipKey, `${item.word}. ${item.example}`)}
                        aria-label={st === 'playing' ? `Stop ${item.word}` : `Play ${item.word}`}
                        className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 border"
                        style={{
                          backgroundColor: isActive ? '#0284C7' : '#E0F2FE',
                          borderColor: isActive ? '#0369A1' : '#7DD3FC',
                          color: isActive ? '#FFFFFF' : '#0284C7',
                        }}
                      >
                        {st === 'loading' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : st === 'playing' ? (
                          <PlayingBars />
                        ) : (
                          <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                        )}
                      </button>

                      <div className="flex-1 min-w-0 space-y-0.5">
                        <div className="flex items-baseline gap-1.5 flex-wrap">
                          <span className="text-[14px] font-black text-[#0F172A]">{item.word}</span>
                          <span className="text-[10.5px] font-bold text-[#64748B]">{item.ipa}</span>
                          <span className="text-[10px] font-extrabold text-[#0284C7]">{item.bandLevel}</span>
                        </div>
                        <p className="text-[12.5px] font-semibold text-[#1E293B] leading-snug">
                          {renderDottedWord(item.example, item.word, lexicon, setActiveTap)}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          haptics.tap('light');
                          if (!isSaved) {
                            haptics.success();
                            onSaveToSrs(item);
                          }
                        }}
                        className={`h-7 px-2 rounded-full text-[10px] font-extrabold whitespace-nowrap shrink-0 border ${
                          isSaved
                            ? 'bg-[#DCFCE7] border-[#86EFAC] text-[#15803D]'
                            : 'bg-[#F8FAFC] border-[#CBD5E1] text-[#334155]'
                        }`}
                      >
                        {isSaved ? 'Saved' : '+ SRS'}
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 pl-10 pt-0.5">
                      <span className="text-[11px] font-semibold text-[#64748B] truncate">
                        {item.meaningEn}
                      </span>
                      <span dir="rtl" className="text-[11.5px] font-bold text-[#0284C7] font-arabic shrink-0">
                        {item.meaningAr}
                      </span>
                    </div>
                  </div>
                );
              })}

              {playInfo.state === 'playing' && (
                <button
                  type="button"
                  onClick={() => guideAudioPlayer.stop()}
                  className="w-full py-2 rounded-xl bg-white border border-[#CBD5E1] text-xs font-extrabold text-[#334155] flex items-center justify-center gap-1.5"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>Stop Audio</span>
                </button>
              )}
            </div>
          )}

          {tab === 'check' && extra && (
            <div className="tactile-25d rounded-2xl p-4 space-y-3" style={{ ['--lip-color' as string]: '#CBD5E1' }}>
              <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#0284C7]">
                Quick 1-Tap Check
              </p>
              <h3 className="text-[14.5px] font-black text-[#0F172A] leading-snug">
                {extra.quickCheck.prompt}
              </h3>

              <div className="space-y-1.5">
                {extra.quickCheck.options.map((opt) => {
                  const selected = checkPick === opt;
                  const showOk = checkSubmitted && opt === extra.quickCheck.correctAnswer;
                  const showErr = checkSubmitted && selected && opt !== extra.quickCheck.correctAnswer;
                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={checkSubmitted}
                      onClick={() => {
                        haptics.select();
                        setCheckPick(opt);
                      }}
                      className="tactile-25d tactile-25d-interactive w-full px-3 py-2.5 rounded-xl text-left text-[13px] font-bold flex items-center justify-between gap-2"
                      style={{
                        backgroundColor: showOk ? '#ECFDF5' : showErr ? '#FFF1F2' : selected ? '#F0F9FF' : '#FFFFFF',
                        borderColor: showOk ? '#10B981' : showErr ? '#F43F5E' : selected ? '#38BDF8' : '#E2E8F0',
                        ['--lip-color' as string]: showOk ? '#059669' : showErr ? '#E11D48' : selected ? '#0284C7' : '#CBD5E1',
                      }}
                    >
                      <span>{opt}</span>
                      {showOk && <Check className="w-4 h-4 text-[#059669] shrink-0" strokeWidth={3} />}
                    </button>
                  );
                })}
              </div>

              {!checkSubmitted ? (
                <button
                  type="button"
                  disabled={!checkPick}
                  onClick={() => {
                    if (!checkPick) return;
                    setCheckSubmitted(true);
                    if (checkPick === extra.quickCheck.correctAnswer) haptics.success();
                    else haptics.error();
                  }}
                  className="tactile-25d tactile-25d-interactive w-full py-2.5 rounded-xl text-sm font-black"
                  style={{
                    backgroundColor: checkPick ? unit.themeColor : '#E5E5E5',
                    borderColor: checkPick ? unit.themeLip : '#D4D4D4',
                    color: checkPick ? '#FFFFFF' : '#94A3B8',
                    ['--lip-color' as string]: checkPick ? unit.themeLip : '#D4D4D4',
                  }}
                >
                  Check Answer
                </button>
              ) : (
                <div
                  className={`rounded-xl px-3 py-2 text-xs font-bold border ${
                    checkPick === extra.quickCheck.correctAnswer
                      ? 'bg-[#ECFDF5] border-[#86EFAC] text-[#047857]'
                      : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                  }`}
                >
                  {extra.quickCheck.explanation}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <WordTapPopover
        active={activeTap}
        srsCards={srsCards}
        onSaveToSrs={onSaveToSrs}
        onDismiss={() => setActiveTap(null)}
      />
    </div>
  );
}
