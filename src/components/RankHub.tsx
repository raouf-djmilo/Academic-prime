// Preparatory Rank Tab Hub (v2.2)
// - Lightweight React.lazy placeholder replacing the old Words/FSRS tab
// - Zero SQL queries, zero backdrop-blur, zero emojis (Lucide icons only)
import React from 'react';
import { Award, Shield, Trophy } from 'lucide-react';

const RANK_TIERS = [
  { name: 'Bronze', range: '0 XP', tone: 'bg-[#FEF3C7]/60 border-[#FDE68A] text-[#92400E]' },
  { name: 'Silver', range: '300 XP', tone: 'bg-[#F1F5F9] border-[#CBD5E1] text-[#334155]' },
  { name: 'Gold', range: '900 XP', tone: 'bg-[#FFFBEB] border-[#FCD34D] text-[#A16207]' },
  { name: 'Platinum', range: '2,000 XP', tone: 'bg-[#ECFEFF] border-[#A5F3FC] text-[#0E7490]' },
  { name: 'Diamond', range: '4,000 XP', tone: 'bg-[#EFF6FF] border-[#93C5FD] text-[#1D4ED8]' },
] as const;

export function RankHub() {
  return (
    <div className="max-w-lg mx-auto px-4 pt-5 pb-28 space-y-4">
      <header className="space-y-1">
        <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#0284C7]">
          Competitive Seasons
        </p>
        <h1 className="text-[24px] font-black text-[#0F172A] tracking-[-0.025em] leading-tight">
          Rank
        </h1>
      </header>

      <section className="rounded-3xl bg-white border border-[#E2E8F0] px-5 py-8 text-center space-y-4 shadow-[0_4px_16px_rgba(15,23,42,0.03)]">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] flex items-center justify-center text-[#A16207]">
          <Trophy className="w-7 h-7" strokeWidth={1.9} />
        </div>

        <div className="space-y-1.5 max-w-xs mx-auto">
          <h2 className="text-[18px] font-extrabold text-[#0F172A] tracking-[-0.015em]">
            Leaderboards Coming Soon
          </h2>
          <p className="text-[13px] font-medium text-[#64748B] leading-relaxed">
            Weekly leagues, Arena standings, and seasonal divisions will appear here once VoxDuel and EchoArena ladders launch.
          </p>
        </div>

        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[11px] font-semibold text-[#475569]">
          <Shield className="w-3.5 h-3.5 text-[#0284C7]" strokeWidth={2} />
          <span>Your XP and match ratings are saved automatically</span>
        </div>
      </section>

      <section className="rounded-3xl bg-white border border-[#E2E8F0] p-4 space-y-3">
        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[#475569]">
          <Award className="w-3.5 h-3.5 text-[#A16207]" strokeWidth={2} />
          <span>Arena Divisions</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {RANK_TIERS.map((tier) => (
            <div
              key={tier.name}
              className={`rounded-2xl border px-3 py-2.5 flex items-center justify-between gap-2 ${tier.tone}`}
            >
              <span className="text-[12px] font-extrabold">{tier.name}</span>
              <span className="text-[10.5px] font-semibold opacity-80 num-tabular">
                {tier.range}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
