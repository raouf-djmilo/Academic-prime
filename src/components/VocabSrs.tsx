// Full Words Hub (Revision 18B): FSRS-lite Review Queue + Lazy Tier-1 Unit Browser (U1-U12).
// - Zero bytes added to index.js (lexicon_tier1.json loads strictly on Browse mode)
// - Exclusively uses guideAudioPlayer.playWordSmart (en-GB-HollieNeural 2-Tap Normal <-> Slow)
// - Respects meta.prefs.glossLang (EN + AR vs EN Only), zero speechSynthesis, zero emojis.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Check, CheckCircle2, Plus, RotateCw, Search, Volume2, X } from 'lucide-react';
import type { SrsCard, UnitModule } from '../types/ielts';
import { haptics, previewSrsIntervals } from '../services/tgServerless';
import { guideAudioPlayer } from '../lib/guideAudioPlayer';
import { getCachedTier1Lexicon, loadTier1Lexicon } from '../lib/lexiconLoader';
import type { LexiconEntry } from '../lib/lexiconEngine';
import { getActiveUserPrefs } from '../lib/userPrefs';

export type WordLearningStatus = 'new' | 'due' | 'learning' | 'mastered';

/** Pure classifier for Words status filters & badges (Revision 18B). */
export function classifyWordStatus(
  card?: SrsCard | null,
  nowMs: number = Date.now()
): WordLearningStatus {
  if (!card) return 'new';
  if (card.reps >= 3 && card.intervalDays >= 7) return 'mastered';
  if (card.dueAt <= nowMs) return 'due';
  return 'learning';
}

interface VocabSrsProps {
  cards: SrsCard[];
  units?: UnitModule[];
  embedded?: boolean;
  onRateCard: (cardId: string, rating: 'again' | 'good' | 'easy') => void;
  onSaveToSrs?: (entry: UnitModule['guidebookVocab'][number]) => void;
  onExploreLearn?: () => void;
}

interface BrowseWordRow {
  lemma: string;
  word: string;
  pos: string;
  ipa: string;
  meaningEn: string;
  meaningAr: string;
  example: string;
  collocation: string;
  bandLevel: string;
  unitIds: string[];
}

function formatNextDueLabel(nextDueMs: number, nowMs: number): string {
  const diffHours = Math.max(1, Math.round((nextDueMs - nowMs) / (60 * 60 * 1000)));
  if (diffHours < 24) return `in ${diffHours}h`;
  const days = Math.round(diffHours / 24);
  return `in ${days}d`;
}

export function VocabSrs({
  cards,
  units = [],
  embedded = false,
  onRateCard,
  onSaveToSrs,
  onExploreLearn,
}: VocabSrsProps) {
  const [mode, setMode] = useState<'review' | 'browse'>('review');
  const [flipped, setFlipped] = useState(false);
  const lastAudioTapRef = useRef(0);

  // Browse state (lazy-loads lexicon_tier1.json only when Browse opens)
  const [tier1, setTier1] = useState<Record<string, LexiconEntry> | null>(() =>
    getCachedTier1Lexicon()
  );
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'due' | 'learning' | 'mastered' | 'saved'>('all');
  const [unitFilter, setUnitFilter] = useState<string>('all');

  useEffect(() => {
    if (mode !== 'browse' || tier1) return;
    let active = true;
    loadTier1Lexicon()
      .then((dict) => {
        if (active) setTier1(dict);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [mode, tier1]);

  const now = Date.now();
  const showArabic = getActiveUserPrefs().glossLang !== 'en';
  const dueCards = cards.filter((c) => c.dueAt <= now);
  const activeCard = dueCards[0] || cards[0];
  const hasRealAudio = activeCard ? guideAudioPlayer.hasWordAudio(activeCard.word) : false;
  const intervals = useMemo(
    () => (activeCard ? previewSrsIntervals(activeCard) : { again: 0, good: 1, easy: 3 }),
    [activeCard]
  );

  const nextDueCard =
    cards.length > 0 && dueCards.length === 0
      ? [...cards].sort((a, b) => a.dueAt - b.dueAt)[0]
      : null;

  const savedCardMap = useMemo(() => {
    const m = new Map<string, SrsCard>();
    for (const c of cards) {
      m.set(c.word.trim().toLowerCase(), c);
    }
    return m;
  }, [cards]);

  // Build unit-mapped curated academic word list (Tier 1 lexicon + unit guidebook/reading vocab)
  const browseRows = useMemo<BrowseWordRow[]>(() => {
    const byKey = new Map<string, BrowseWordRow>();

    const upsert = (row: Omit<BrowseWordRow, 'unitIds'>, unitId?: string) => {
      const key = row.lemma.toLowerCase();
      const existing = byKey.get(key);
      if (existing) {
        if (unitId && !existing.unitIds.includes(unitId)) existing.unitIds.push(unitId);
        if (!existing.ipa && row.ipa) existing.ipa = row.ipa;
        if (!existing.meaningAr && row.meaningAr) existing.meaningAr = row.meaningAr;
        return;
      }
      byKey.set(key, {
        ...row,
        unitIds: unitId ? [unitId] : [],
      });
    };

    for (const u of units) {
      for (const gv of u.guidebookVocab || []) {
        const key = gv.word.trim().toLowerCase();
        const t1 = tier1?.[key];
        upsert(
          {
            lemma: key,
            word: gv.word,
            pos: t1?.pos || gv.pos || 'word',
            ipa: t1?.ipa || gv.ipa || '',
            meaningEn: t1?.defSimpleEn || gv.meaningEn,
            meaningAr: t1?.glossAr || gv.meaningAr,
            example: t1?.exampleEn || gv.example || '',
            collocation: gv.collocation || gv.word,
            bandLevel: gv.bandLevel || 'Band 7.0',
          },
          u.id
        );
      }

      if (tier1) {
        const unitCorpus = [
          ...(u.reading?.paragraphs || []),
          ...(u.listening?.transcript || []).map((t) => t.line),
        ]
          .join(' ')
          .toLowerCase();
        const tokens = new Set(unitCorpus.match(/[a-z]{4,}/g) || []);
        for (const tok of tokens) {
          const entry = tier1[tok];
          if (!entry) continue;
          upsert(
            {
              lemma: entry.lemma.toLowerCase(),
              word: entry.lemma,
              pos: entry.pos || 'word',
              ipa: entry.ipa || '',
              meaningEn: entry.defSimpleEn,
              meaningAr: entry.glossAr,
              example: entry.exampleEn || '',
              collocation: entry.lemma,
              bandLevel: 'Band 7.5',
            },
            u.id
          );
        }
      }
    }

    // Ensure every saved SRS card is also browsable
    for (const c of cards) {
      const key = c.word.trim().toLowerCase();
      upsert({
        lemma: key,
        word: c.word,
        pos: tier1?.[key]?.pos || 'word',
        ipa: c.ipa || '',
        meaningEn: c.meaningEn,
        meaningAr: c.meaningAr,
        example: c.example || '',
        collocation: c.collocations?.[0] || c.word,
        bandLevel: c.bandLevel || 'Band 7.0',
      });
    }

    return Array.from(byKey.values()).sort((a, b) => a.word.localeCompare(b.word));
  }, [units, tier1, cards]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return browseRows.filter((row) => {
      if (unitFilter !== 'all' && !row.unitIds.includes(unitFilter)) return false;
      const saved = savedCardMap.get(row.lemma);
      const st = classifyWordStatus(saved, now);
      if (statusFilter === 'saved' && !saved) return false;
      if (statusFilter === 'due' && st !== 'due') return false;
      if (statusFilter === 'learning' && st !== 'learning') return false;
      if (statusFilter === 'mastered' && st !== 'mastered') return false;
      if (!q) return true;
      return (
        row.word.toLowerCase().includes(q) ||
        row.meaningEn.toLowerCase().includes(q) ||
        row.meaningAr.toLowerCase().includes(q)
      );
    });
  }, [browseRows, unitFilter, statusFilter, query, savedCardMap, now]);

  const handlePlayWord = (word: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const nowMs = Date.now();
    if (nowMs - lastAudioTapRef.current < 450) return;
    lastAudioTapRef.current = nowMs;
    haptics.tap('light');
    try {
      window.dispatchEvent(new Event('pa_podcast_pause'));
    } catch {
      // Ignore
    }
    guideAudioPlayer.playWordSmart(word).catch(() => {});
  };

  return (
    <div
      className={
        embedded
          ? mode === 'review'
            ? 'space-y-2.5 pb-[calc(94px+var(--pa-mini-player-offset,0px)+env(safe-area-inset-bottom,0px))]'
            : 'space-y-3 pb-nav-safe'
          : mode === 'review'
          ? 'max-w-3xl mx-auto px-4 sm:px-6 pt-2 pb-[calc(94px+var(--pa-mini-player-offset,0px)+env(safe-area-inset-bottom,0px))] space-y-2.5'
          : 'max-w-3xl mx-auto px-4 sm:px-6 py-4 pb-nav-safe space-y-4'
      }
    >
      {!embedded ? (
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="eyebrow-track text-[#0284C7]">ACADEMIC WORD LIST · FSRS ENGINE</p>
            <h1 className="text-2xl font-black text-[#0F172A]">Words</h1>
          </div>
          <div className="text-right">
            <p className="eyebrow-track text-[#64748B]">DUE TODAY</p>
            <p className="text-xl font-black text-[#FF5C8D] num-tabular">
              {dueCards.length} / {cards.length}
            </p>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 px-0.5">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
            FSRS Spaced Repetition
          </span>
          <span className="text-[11.5px] font-black text-[#0284C7] num-tabular">
            {dueCards.length} due · {cards.length} saved
          </span>
        </div>
      )}

      {/* Top Liquid Glass Mode Switch: Review | Browse (U1-U12) */}
      <div
        role="tablist"
        aria-label="Words mode"
        className="liquid-glass-bar w-full grid grid-cols-2 p-1"
        style={{ ['--active-idx' as string]: mode === 'review' ? 0 : 1 }}
      >
        <div
          aria-hidden="true"
          className="liquid-glass-lens pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/2)] z-[1]"
          style={{ transform: 'translateX(calc(var(--active-idx) * 100%))' }}
        />
        {(
          [
            { id: 'review', label: `Review (${dueCards.length})` },
            { id: 'browse', label: 'Browse (U1–U12)' },
          ] as const
        ).map((tab) => {
          const active = mode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                haptics.select();
                setMode(tab.id);
              }}
              className={`relative z-10 h-8 rounded-full text-xs flex items-center justify-center liquid-glass-press-subtle num-tabular ${
                active ? 'font-extrabold text-[#0F172A]' : 'font-bold text-[#64748B]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* ================= MODE 1: REVIEW QUEUE ================= */}
      {mode === 'review' && (
        <>
          {cards.length === 0 ? (
            <div
              className="tactile-25d rounded-3xl bg-white border-[#BAE6FD] p-6 text-center space-y-3"
              style={{ ['--lip-color' as string]: '#7DD3FC' }}
            >
              <div className="w-12 h-12 rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] text-[#0284C7] flex items-center justify-center mx-auto">
                <BookOpen className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h2 className="text-lg font-black text-[#0F172A]">Your SRS deck is empty</h2>
                <p className="text-xs font-bold text-[#64748B] leading-relaxed max-w-sm mx-auto">
                  Tap + SRS on highlighted words in Reading Lab, Guidebook, or Browse (U1–U12) to build your daily review deck.
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    haptics.tap('light');
                    setMode('browse');
                  }}
                  className="tactile-25d tactile-25d-interactive px-4 py-2.5 rounded-2xl bg-[#1CB0F6] border-[#1899D6] text-white text-xs font-black"
                  style={{ ['--lip-color' as string]: '#1899D6' }}
                >
                  Browse U1–U12 Words
                </button>
                {onExploreLearn && (
                  <button
                    type="button"
                    onClick={() => {
                      haptics.tap('light');
                      onExploreLearn();
                    }}
                    className="tactile-25d tactile-25d-interactive px-4 py-2.5 rounded-2xl bg-white border-[#CBD5E1] text-[#334155] text-xs font-black"
                  >
                    Go to Lessons
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              {dueCards.length === 0 && (
                <div
                  className="tactile-25d rounded-2xl bg-[#E6FBE0] border-[#86EFAC] px-3.5 py-2.5 flex items-center gap-2.5"
                  style={{ ['--lip-color' as string]: '#4ADE80' }}
                >
                  <CheckCircle2 className="w-5 h-5 text-[#16A34A] shrink-0" />
                  <div className="min-w-0">
                    <h2 className="text-[13px] font-black text-[#0F172A] leading-tight">All Due Cards Reviewed!</h2>
                    <p className="text-[11px] font-bold text-[#475569] leading-snug">
                      {nextDueCard
                        ? `Next review ${formatNextDueLabel(nextDueCard.dueAt, now)}. Practice any saved card below.`
                        : 'Practice any saved card below anytime to reinforce memory.'}
                    </p>
                  </div>
                </div>
              )}

              {activeCard && (
                <div className="space-y-2.5">
                  <div
                    onClick={() => {
                      haptics.tap('light');
                      setFlipped((f) => !f);
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setFlipped((f) => !f);
                      }
                    }}
                    className="tactile-25d tactile-25d-interactive rounded-[22px] bg-white p-4 sm:p-5 min-h-[192px] sm:min-h-[224px] flex flex-col justify-between cursor-pointer"
                    style={{
                      ['--lip-color' as string]: flipped ? '#38BDF8' : '#CBD5E1',
                      borderColor: flipped ? '#7DD3FC' : '#E2E8F0',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="eyebrow-track text-[#1899D6]">
                        {activeCard.bandLevel} · INTERVAL {activeCard.intervalDays}D
                      </span>
                      {hasRealAudio && (
                        <button
                          type="button"
                          onClick={(e) => handlePlayWord(activeCard.word, e)}
                          className="w-9 h-9 rounded-xl bg-[#DDF4FF] border border-[#BAE6FD] text-[#0284C7] flex items-center justify-center active:scale-95"
                          aria-label={`Pronounce ${activeCard.word}`}
                        >
                          <Volume2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    <div className="text-center py-2 space-y-1.5">
                      <h2 className="text-[28px] sm:text-4xl font-black text-[#0F172A] leading-tight">
                        {activeCard.word}
                      </h2>
                      <p className="text-xs sm:text-sm font-bold text-[#475569]">{activeCard.ipa}</p>

                      {flipped ? (
                        <div className="spring-pop pt-2.5 space-y-2 text-left border-t border-[#E2E8F0] mt-2.5">
                          <p className="text-[13px] font-extrabold text-[#0F172A] leading-snug">
                            {activeCard.meaningEn}
                          </p>
                          {showArabic && activeCard.meaningAr && (
                            <p dir="rtl" className="text-[13px] font-bold text-[#0284C7] font-arabic">
                              {activeCard.meaningAr}
                            </p>
                          )}
                          {activeCard.example && (
                            <p className="text-[11.5px] font-bold text-[#475569] bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-2.5 py-2 leading-snug">
                              "{activeCard.example}"
                            </p>
                          )}
                          {activeCard.collocations?.length > 0 && (
                            <p className="text-[11px] font-extrabold text-[#64748B]">
                              Collocations: {activeCard.collocations.join(' · ')}
                            </p>
                          )}
                        </div>
                      ) : (
                        <p className="text-[11.5px] font-extrabold text-[#64748B] pt-3 flex items-center justify-center gap-1.5">
                          <RotateCw className="w-3.5 h-3.5" /> Tap card to reveal meaning &amp; collocations
                        </p>
                      )}
                    </div>

                    <div className="text-center text-[10.5px] font-extrabold text-[#94A3B8]">
                      Reps: {activeCard.reps} · Ease: {activeCard.easeFactor}
                    </div>
                  </div>

                  {/* Dynamic FSRS Interval Rating Buttons (fits comfortably above BottomNav on 375px-390px) */}
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        haptics.error();
                        setFlipped(false);
                        onRateCard(activeCard.id, 'again');
                      }}
                      className="tactile-25d tactile-25d-interactive py-2.5 px-1.5 rounded-2xl bg-[#FF4B4B] border-[#EA2B2B] text-white text-[12px] sm:text-sm font-black num-tabular leading-tight"
                      style={{ ['--lip-color' as string]: '#DC2626' }}
                    >
                      Again · Now
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        haptics.tap('medium');
                        setFlipped(false);
                        onRateCard(activeCard.id, 'good');
                      }}
                      className="tactile-25d tactile-25d-interactive py-2.5 px-1.5 rounded-2xl bg-[#1CB0F6] border-[#1899D6] text-white text-[12px] sm:text-sm font-black num-tabular leading-tight"
                      style={{ ['--lip-color' as string]: '#0284C7' }}
                    >
                      Good · +{intervals.good}d
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        haptics.success();
                        setFlipped(false);
                        onRateCard(activeCard.id, 'easy');
                      }}
                      className="tactile-25d tactile-25d-interactive py-2.5 px-1.5 rounded-2xl bg-[#58CC02] border-[#46A302] text-white text-[12px] sm:text-sm font-black num-tabular leading-tight"
                      style={{ ['--lip-color' as string]: '#3F8E02' }}
                    >
                      Easy · +{intervals.easy}d
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}

      {/* ================= MODE 2: BROWSE ACADEMIC LEXICON (U1-U12) ================= */}
      {mode === 'browse' && (
        <div className="space-y-3">
          {/* Compact Search Box */}
          <div className="relative">
            <Search className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search English word or Arabic meaning..."
              className="w-full h-10 pl-9 pr-9 rounded-2xl bg-white border border-[#CBD5E1] text-xs font-bold text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-[#F1F5F9] text-[#64748B] flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Status Filter Pills */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'due', label: 'Due' },
                { id: 'learning', label: 'Learning' },
                { id: 'mastered', label: 'Mastered' },
                { id: 'saved', label: 'Saved' },
              ] as const
            ).map((pill) => {
              const active = statusFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => {
                    haptics.select();
                    setStatusFilter(pill.id);
                  }}
                  className={`h-7 px-2.5 rounded-full text-[11px] font-black border transition-colors ${
                    active
                      ? 'bg-[#0F172A] border-[#0F172A] text-white'
                      : 'bg-white border-[#CBD5E1] text-[#475569]'
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          {/* Horizontal Scrollable Unit Filter Pills (All + U1..U12) */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => {
                haptics.select();
                setUnitFilter('all');
              }}
              className={`h-7 px-2.5 rounded-xl text-[11px] font-black border shrink-0 ${
                unitFilter === 'all'
                  ? 'bg-[#1CB0F6] border-[#1899D6] text-white'
                  : 'bg-white border-[#E2E8F0] text-[#475569]'
              }`}
            >
              All Units
            </button>
            {units.map((u) => {
              const active = unitFilter === u.id;
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => {
                    haptics.select();
                    setUnitFilter(u.id);
                  }}
                  className={`h-7 px-2.5 rounded-xl text-[11px] font-black border shrink-0 num-tabular ${
                    active
                      ? 'bg-[#1CB0F6] border-[#1899D6] text-white'
                      : 'bg-white border-[#E2E8F0] text-[#475569]'
                  }`}
                >
                  U{u.number}
                </button>
              );
            })}
          </div>

          {/* Curated Word List */}
          {!tier1 && browseRows.length === 0 ? (
            <div className="tactile-25d rounded-2xl bg-white p-5 text-center text-xs font-bold text-[#64748B]">
              Loading Tier-1 academic lexicon...
            </div>
          ) : filteredRows.length === 0 ? (
            <div className="tactile-25d rounded-2xl bg-white p-5 text-center text-xs font-bold text-[#64748B]">
              No words match this filter yet.
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-[11px] font-extrabold text-[#64748B] px-1 num-tabular">
                Showing {Math.min(filteredRows.length, 60)} of {filteredRows.length} words
              </p>
              {filteredRows.slice(0, 60).map((row) => {
                const saved = savedCardMap.get(row.lemma);
                const status = classifyWordStatus(saved, now);
                const canPlay = guideAudioPlayer.hasWordAudio(row.word);
                const statusBadge =
                  status === 'mastered'
                    ? { label: 'Mastered', cls: 'bg-[#DCFCE7] border-[#86EFAC] text-[#15803D]' }
                    : status === 'due'
                    ? { label: 'Due', cls: 'bg-[#FFF1F2] border-[#FDA4AF] text-[#BE123C]' }
                    : status === 'learning'
                    ? { label: 'Learning', cls: 'bg-[#F3E8FF] border-[#D8B4FE] text-[#6B21A8]' }
                    : { label: 'New', cls: 'bg-[#F1F5F9] border-[#E2E8F0] text-[#64748B]' };

                return (
                  <div
                    key={row.lemma}
                    className="tactile-25d rounded-2xl bg-white px-3.5 py-2.5 flex items-start justify-between gap-2.5 cv-auto"
                    style={{ ['--lip-color' as string]: '#CBD5E1' }}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-sm font-black text-[#0F172A]">{row.word}</span>
                        {row.ipa && (
                          <span className="text-[11px] font-bold text-[#475569]">{row.ipa}</span>
                        )}
                        <span
                          className={`px-1.5 py-[1px] rounded-full border text-[9.5px] font-extrabold ${statusBadge.cls}`}
                        >
                          {statusBadge.label}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-[#334155] leading-snug">{row.meaningEn}</p>
                      {showArabic && row.meaningAr && (
                        <p dir="rtl" className="text-[11.5px] font-bold text-[#0284C7] font-arabic">
                          {row.meaningAr}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                      {canPlay && (
                        <button
                          type="button"
                          onClick={(e) => handlePlayWord(row.word, e)}
                          aria-label={`Pronounce ${row.word}`}
                          title="Tap again for slow pronunciation"
                          className="w-8 h-8 rounded-xl bg-[#E0F2FE] border border-[#7DD3FC] text-[#0284C7] flex items-center justify-center active:scale-95"
                        >
                          <Volume2 className="w-4 h-4" />
                        </button>
                      )}
                      {onSaveToSrs && (
                        <button
                          type="button"
                          disabled={Boolean(saved)}
                          onClick={() => {
                            haptics.success();
                            onSaveToSrs({
                              word: row.word,
                              pos: row.pos,
                              ipa: row.ipa,
                              bandLevel: row.bandLevel,
                              meaningEn: row.meaningEn,
                              meaningAr: row.meaningAr,
                              example: row.example,
                              collocation: row.collocation,
                            });
                          }}
                          className={`h-8 px-2.5 rounded-xl border text-[10.5px] font-black inline-flex items-center gap-1 ${
                            saved
                              ? 'bg-[#DCFCE7] border-[#86EFAC] text-[#15803D]'
                              : 'bg-[#F8FAFC] border-[#CBD5E1] text-[#334155]'
                          }`}
                        >
                          {saved ? (
                            <>
                              <Check className="w-3 h-3 stroke-[2.75]" />
                              <span>Saved</span>
                            </>
                          ) : (
                            <>
                              <Plus className="w-3 h-3 stroke-[2.75]" />
                              <span>SRS</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
