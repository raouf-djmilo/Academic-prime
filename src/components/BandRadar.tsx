import React from 'react';
import { ArrowRight } from 'lucide-react';
import { SkillId, UserProgressState } from '../types/ielts';
import { getWeakestTrap } from '../lib/trapAnalytics';
import { getWeakestReadingTrap } from '../lib/readingAnalytics';
import { getWeakestWritingTrap } from '../lib/writingGrader';
import { getWeakestSpeakingTrap } from '../lib/speakingAcousticEngine';
import { haptics } from '../services/tgServerless';

interface BandRadarProps {
  user: UserProgressState;
  embedded?: boolean;
  onPracticeListeningTrap?: (unitId: string) => void;
  onPracticeReadingTrap?: (unitId: string) => void;
  onPracticeWritingTrap?: (unitId: string) => void;
  onPracticeSpeakingTrap?: (unitId: string) => void;
}

const SKILLS: { id: SkillId; label: string; color: string }[] = [
  { id: 'listening', label: 'Listening', color: '#1CB0F6' },
  { id: 'reading', label: 'Reading', color: '#58CC02' },
  { id: 'writing', label: 'Writing', color: '#CE82FF' },
  { id: 'speaking', label: 'Speaking', color: '#FF5C8D' },
];

export function formatAlertCount(count: number): string {
  return count === 1 ? '1 alert' : `${count} alerts`;
}

export function normalizeMistakeTagLabel(tag: string): string {
  return tag.replace(/Speaking Pauses\s*>\s*2s/i, 'Speaking Pauses > 1.5s');
}

export function BandRadar({
  user,
  embedded = false,
  onPracticeListeningTrap,
  onPracticeReadingTrap,
  onPracticeWritingTrap,
  onPracticeSpeakingTrap,
}: BandRadarProps) {
  // 4-axis SVG Radar math (center 130, 130; radius 90)
  const cx = 130;
  const cy = 130;
  const maxR = 90;

  const bandToRadius = (band: number) => (band <= 0 ? 0.08 : Math.max(0.2, Math.min(1, band / 9))) * maxR;
  const hasOverall = user.currentBand !== null && user.currentBand > 0;

  const axes = [
    { key: 'listening' as const, label: 'Listening', dx: 0, dy: -1 },
    { key: 'reading' as const, label: 'Reading', dx: 1, dy: 0 },
    { key: 'writing' as const, label: 'Writing', dx: 0, dy: 1 },
    { key: 'speaking' as const, label: 'Speaking', dx: -1, dy: 0 },
  ];

  const currentPoints = axes
    .map((a) => {
      const r = bandToRadius(user.skillBands[a.key]);
      return `${cx + a.dx * r},${cy + a.dy * r}`;
    })
    .join(' ');

  const targetR = bandToRadius(user.targetBand);
  const targetPoints = axes.map((a) => `${cx + a.dx * targetR},${cy + a.dy * targetR}`).join(' ');

  const mistakes = Object.entries(user.mistakeTags).sort((a, b) => b[1] - a[1]);
  const weakestTrap = getWeakestTrap(user.meta);
  const weakestReadingTrap = getWeakestReadingTrap(user.meta);
  const weakestWritingTrap = getWeakestWritingTrap(user.meta);
  const weakestSpeakingTrap = getWeakestSpeakingTrap(user.meta);

  return (
    <div className={embedded ? 'space-y-4' : 'max-w-5xl mx-auto px-4 sm:px-6 py-4 pb-nav-safe space-y-5'}>
      {!embedded && (
        <div>
          <p className="eyebrow-track text-[#1899D6]">4-SKILL ANALYTICS</p>
          <h1 className="text-2xl font-black text-[#3C3C3C]">Band Radar</h1>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* SVG 4-Skill Radar Chart */}
        <div className="lg:col-span-6 tactile-25d rounded-[24px] bg-white p-5 flex flex-col items-center space-y-3" style={{ ['--lip-color' as string]: '#CBD5E1' }}>
          <div className="flex items-center justify-between w-full">
            <span className="eyebrow-track text-[#777777]">CURRENT VS TARGET ({user.targetBand.toFixed(1)})</span>
            <span className="text-base font-black text-[#1899D6] num-tabular">
              {hasOverall ? `Overall ${user.currentBand!.toFixed(1)}` : 'Overall —'}
            </span>
          </div>
          {!hasOverall && (
            <div className="w-full rounded-xl bg-[#F3F8FF] border border-[#B8E3FF] px-3 py-2 text-center text-xs font-extrabold text-[#1899D6]">
              Complete 1 skill to unlock your Band
            </div>
          )}

          <svg viewBox="0 0 260 260" className="w-64 h-64" role="img" aria-label="4-Skill IELTS Band Radar">
            {[0.33, 0.66, 1].map((scale) => (
              <polygon
                key={scale}
                points={axes
                  .map((a) => `${cx + a.dx * maxR * scale},${cy + a.dy * maxR * scale}`)
                  .join(' ')}
                fill="none"
                stroke="#E5E5E5"
                strokeWidth="2"
              />
            ))}
            {axes.map((a) => (
              <line
                key={a.key}
                x1={cx}
                y1={cy}
                x2={cx + a.dx * maxR}
                y2={cy + a.dy * maxR}
                stroke="#E5E5E5"
                strokeWidth="2"
              />
            ))}

            {/* Target Band Polygon */}
            <polygon
              points={targetPoints}
              fill="rgba(255, 200, 0, 0.14)"
              stroke="#FFC800"
              strokeWidth="2.5"
              strokeDasharray="5 4"
            />

            {/* Current Band Polygon */}
            <polygon
              points={currentPoints}
              fill="rgba(28, 176, 246, 0.25)"
              stroke="#1CB0F6"
              strokeWidth="3.5"
            />

            {axes.map((a) => {
              const r = bandToRadius(user.skillBands[a.key]);
              const px = cx + a.dx * r;
              const py = cy + a.dy * r;
              return <circle key={a.key} cx={px} cy={py} r="5.5" fill="#1899D6" stroke="#FFFFFF" strokeWidth="2" />;
            })}

            <text x={cx} y="20" textAnchor="middle" className="fill-[#3C3C3C] text-[12px] font-black">
              Listening ({user.skillBands.listening > 0 ? user.skillBands.listening.toFixed(1) : '—'})
            </text>
            <text x="235" y={cy + 4} textAnchor="end" className="fill-[#3C3C3C] text-[12px] font-black">
              Reading ({user.skillBands.reading > 0 ? user.skillBands.reading.toFixed(1) : '—'})
            </text>
            <text x={cx} y="246" textAnchor="middle" className="fill-[#3C3C3C] text-[12px] font-black">
              Writing ({user.skillBands.writing > 0 ? user.skillBands.writing.toFixed(1) : '—'})
            </text>
            <text x="25" y={cy + 4} textAnchor="start" className="fill-[#3C3C3C] text-[12px] font-black">
              Speaking ({user.skillBands.speaking > 0 ? user.skillBands.speaking.toFixed(1) : '—'})
            </text>
          </svg>
        </div>

        {/* Right Side: Skill Breakdown + Mistake Pattern Tracker */}
        <div className="lg:col-span-6 space-y-4">
          <div className="tactile-25d rounded-[24px] bg-white p-5 space-y-3" style={{ ['--lip-color' as string]: '#CBD5E1' }}>
            <p className="eyebrow-track text-[#777777]">SKILL-BY-SKILL BAND TRACKER</p>
            {SKILLS.map((s) => {
              const val = user.skillBands[s.id];
              const pct = Math.min(100, Math.round((val / 9) * 100));
              return (
                <div key={s.id} className="space-y-1">
                  <div className="flex items-center justify-between text-sm font-black">
                    <span className="text-[#3C3C3C]">{s.label}</span>
                    <span className="num-tabular" style={{ color: s.color }}>
                      {val > 0 ? `Band ${val.toFixed(1)}` : 'Not started'}
                    </span>
                  </div>
                  <div className="w-full h-3 rounded-full bg-[#EFEFEF] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${pct}%`, backgroundColor: s.color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {weakestTrap && (
            <div className="tactile-25d rounded-[20px] bg-[#F0F9FF] border-[#BAE6FD] px-4 py-3 flex items-center justify-between gap-3" style={{ ['--lip-color' as string]: '#7DD3FC' }}>
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#0284C7]">
                  Listening Focus
                </p>
                <p className="text-sm font-black text-[#0F172A] truncate">
                  {weakestTrap.label}
                </p>
                <p className="text-[11px] font-semibold text-[#64748B] num-tabular">
                  {weakestTrap.misses} missed of {weakestTrap.attempts}
                </p>
              </div>
              {onPracticeListeningTrap && (
                <button
                  type="button"
                  onClick={() => {
                    haptics.tap('light');
                    onPracticeListeningTrap(weakestTrap.recommendedUnitId);
                  }}
                  className="tactile-25d tactile-25d-interactive h-9 px-3.5 rounded-xl bg-[#1CB0F6] border-[#1899D6] text-white text-xs font-black flex items-center gap-1 shrink-0 whitespace-nowrap"
                  style={{ ['--lip-color' as string]: '#1899D6' }}
                >
                  <span>Practice</span>
                  <ArrowRight className="w-3.5 h-3.5" strokeWidth={2.5} />
                </button>
              )}
            </div>
          )}

          {weakestReadingTrap && (
            <div className="tactile-25d rounded-[20px] px-4 py-3 flex items-center justify-between gap-3" style={{ backgroundColor: '#F7FFF2', borderColor: '#BBF7D0', ['--lip-color' as string]: '#86EFAC' }}>
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#059669]">
                  Reading Focus
                </p>
                <p className="text-sm font-black text-[#0F172A] truncate">
                  {weakestReadingTrap.label}
                </p>
                <p className="text-[11px] font-semibold text-[#64748B] num-tabular">
                  {weakestReadingTrap.misses} missed of {weakestReadingTrap.attempts}
                </p>
              </div>
              {onPracticeReadingTrap && (
                <button
                  type="button"
                  onClick={() => {
                    haptics.tap('light');
                    onPracticeReadingTrap(weakestReadingTrap.recommendedUnitId);
                  }}
                  className="tactile-25d tactile-25d-interactive h-9 px-3.5 rounded-xl text-white text-xs font-black flex items-center gap-1 shrink-0 whitespace-nowrap"
                  style={{ backgroundColor: '#58CC02', borderColor: '#46A302', ['--lip-color' as string]: '#46A302' }}
                >
                  <span>Practice</span>
                  <ArrowRight className="w-3.5 h-3.5" strokeWidth={2.5} />
                </button>
              )}
            </div>
          )}

          {weakestWritingTrap && (
            <div className="tactile-25d rounded-[20px] px-4 py-3 flex items-center justify-between gap-3" style={{ backgroundColor: '#FAF5FF', borderColor: '#E9D5FF', ['--lip-color' as string]: '#D8B4FE' }}>
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#7E22CE]">
                  Writing Focus
                </p>
                <p className="text-sm font-black text-[#0F172A] truncate">
                  {weakestWritingTrap.label}
                </p>
                <p className="text-[11px] font-semibold text-[#64748B] num-tabular">
                  {weakestWritingTrap.misses} missed of {weakestWritingTrap.attempts}
                </p>
              </div>
              {onPracticeWritingTrap && (
                <button
                  type="button"
                  onClick={() => {
                    haptics.tap('light');
                    onPracticeWritingTrap(weakestWritingTrap.recommendedUnitId);
                  }}
                  className="tactile-25d tactile-25d-interactive h-9 px-3.5 rounded-xl text-white text-xs font-black flex items-center gap-1 shrink-0 whitespace-nowrap"
                  style={{ backgroundColor: '#9333EA', borderColor: '#7E22CE', ['--lip-color' as string]: '#7E22CE' }}
                >
                  <span>Practice</span>
                  <ArrowRight className="w-3.5 h-3.5" strokeWidth={2.5} />
                </button>
              )}
            </div>
          )}

          {weakestSpeakingTrap && (
            <div className="tactile-25d rounded-[20px] px-4 py-3 flex items-center justify-between gap-3" style={{ backgroundColor: '#FFF2F6', borderColor: '#FBCFE8', ['--lip-color' as string]: '#F9A8D4' }}>
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#BE185D]">
                  Speaking Focus
                </p>
                <p className="text-sm font-black text-[#0F172A] truncate">
                  {weakestSpeakingTrap.label}
                </p>
                <p className="text-[11px] font-semibold text-[#64748B] num-tabular">
                  {weakestSpeakingTrap.misses} missed of {weakestSpeakingTrap.attempts}
                </p>
              </div>
              {onPracticeSpeakingTrap && (
                <button
                  type="button"
                  onClick={() => {
                    haptics.tap('light');
                    onPracticeSpeakingTrap(weakestSpeakingTrap.recommendedUnitId);
                  }}
                  className="tactile-25d tactile-25d-interactive h-9 px-3.5 rounded-xl text-white text-xs font-black flex items-center gap-1 shrink-0 whitespace-nowrap"
                  style={{ backgroundColor: '#FF5C8D', borderColor: '#D9386A', ['--lip-color' as string]: '#D9386A' }}
                >
                  <span>Practice</span>
                  <ArrowRight className="w-3.5 h-3.5" strokeWidth={2.5} />
                </button>
              )}
            </div>
          )}

          <div className="tactile-25d rounded-[24px] bg-white p-5 space-y-2.5" style={{ ['--lip-color' as string]: '#CBD5E1' }}>
            <p className="eyebrow-track text-[#D9386A]">FOCUS AREAS FROM YOUR HISTORY</p>
            {mistakes.length === 0 ? (
              <div className="rounded-xl bg-[#F7F7F7] px-3.5 py-3 text-xs font-bold text-[#777777]">
                No mistake patterns logged yet — complete your first lesson to see personalized exam tips here.
              </div>
            ) : (
              mistakes.map(([tag, count]) => (
                <div
                  key={tag}
                  className="flex items-center justify-between rounded-xl bg-[#F7F7F7] px-3.5 py-2.5 text-xs font-extrabold"
                >
                  <span className="text-[#3C3C3C]">{normalizeMistakeTagLabel(tag)}</span>
                  <span className="text-[#D9386A] num-tabular">{formatAlertCount(count)}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
