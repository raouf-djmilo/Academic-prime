// Crisp Flat Inline SVG & Table Visuals for IELTS Writing Task 1 (Revision 14).
// - Zero external chart libraries, readable cleanly at 360px+
// - Styled with Duolingo Soft Tactile 2.5D white frame (NO blur)
// - Units: U1 Bar Chart, U6 Pie Pair, U7 Map Pair, U8 Process Flowchart, U10 Data Table

import React from 'react';
import { ArrowRight } from 'lucide-react';
import type {
  BarChartVisual,
  DataTableVisual,
  MapPairVisual,
  PiePairVisual,
  ProcessVisual,
  Task1VisualSpec,
} from '../data/writingPacks';

function BarChartSvg({ spec }: { spec: BarChartVisual }) {
  const maxVal = Math.max(
    10,
    ...spec.series.flatMap((s) => [s.v1, s.v2])
  );
  const ceilMax = Math.ceil(maxVal / 10) * 10;
  const chartTop = 20;
  const chartBottom = 112;
  const chartH = chartBottom - chartTop;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-[11px] font-black text-[#0F172A]">{spec.title}</p>
        <div className="flex items-center gap-2.5 text-[10px] font-extrabold text-[#475569]">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#94A3B8]" />
            {spec.labels[0]}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#9333EA]" />
            {spec.labels[1]}
          </span>
        </div>
      </div>

      <svg viewBox="0 0 300 138" className="w-full h-auto block" role="img" aria-label={spec.title}>
        {[0, 0.5, 1].map((t) => {
          const y = chartBottom - t * chartH;
          const labelVal = Math.round(t * ceilMax);
          return (
            <g key={t}>
              <line x1="28" y1={y} x2="290" y2={y} stroke="#E2E8F0" strokeWidth="1" strokeDasharray={t > 0 ? '3 3' : undefined} />
              <text
                x="23"
                y={y}
                dominantBaseline="middle"
                textAnchor="end"
                className="fill-[#64748B] text-[8.5px] font-bold"
              >
                {labelVal}
              </text>
            </g>
          );
        })}

        {spec.series.map((s, idx) => {
          const slotW = 262 / spec.series.length;
          const cx = 28 + idx * slotW + slotW / 2;
          const h1 = (s.v1 / ceilMax) * chartH;
          const h2 = (s.v2 / ceilMax) * chartH;
          const bw = 20;
          return (
            <g key={s.category}>
              <rect x={cx - bw - 2} y={chartBottom - h1} width={bw} height={h1} rx="4" fill="#94A3B8" />
              <text x={cx - bw / 2 - 2} y={chartBottom - h1 - 4} textAnchor="middle" className="fill-[#475569] text-[8.5px] font-black">
                {s.v1}{spec.unit}
              </text>

              <rect x={cx + 2} y={chartBottom - h2} width={bw} height={h2} rx="4" fill="#9333EA" />
              <text x={cx + bw / 2 + 2} y={chartBottom - h2 - 4} textAnchor="middle" className="fill-[#6B21A8] text-[8.5px] font-black">
                {s.v2}{spec.unit}
              </text>

              <text x={cx} y={chartBottom + 16} textAnchor="middle" className="fill-[#0F172A] text-[9.5px] font-extrabold">
                {s.category}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function DonutSvg({ title, items }: { title: string; items: { label: string; color: string; val: number }[] }) {
  const r = 34;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="flex flex-col items-center space-y-1">
      <svg viewBox="0 0 100 100" className="w-24 h-24 sm:w-28 sm:h-28" role="img" aria-label={title}>
        <circle cx="50" cy="50" r={r} fill="none" stroke="#F1F5F9" strokeWidth="14" />
        {items.map((it) => {
          const dash = (it.val / 100) * circ;
          const node = (
            <circle
              key={it.label}
              cx="50"
              cy="50"
              r={r}
              fill="none"
              stroke={it.color}
              strokeWidth="14"
              strokeDasharray={`${dash} ${circ - dash}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 50 50)"
            />
          );
          offset += dash;
          return node;
        })}
        <text x="50" y="54" textAnchor="middle" className="fill-[#0F172A] text-[13px] font-black">
          {title}
        </text>
      </svg>
    </div>
  );
}

function PiePairSvg({ spec }: { spec: PiePairVisual }) {
  return (
    <div className="space-y-2">
      <p className="text-[11px] font-black text-[#0F172A]">{spec.title}</p>
      <div className="grid grid-cols-2 gap-2 items-center">
        <DonutSvg title={spec.leftTitle} items={spec.slices.map((s) => ({ label: s.label, color: s.color, val: s.v1 }))} />
        <DonutSvg title={spec.rightTitle} items={spec.slices.map((s) => ({ label: s.label, color: s.color, val: s.v2 }))} />
      </div>
      <div className="flex items-center justify-center flex-wrap gap-x-3 gap-y-1 pt-0.5">
        {spec.slices.map((s) => (
          <span key={s.label} className="inline-flex items-center gap-1 text-[10px] font-extrabold text-[#334155]">
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
            <span>
              {s.label}: {s.v1}% → {s.v2}%
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

function MapBox({
  year,
  zones,
}: {
  year: string;
  zones: MapPairVisual['beforeZones'];
}) {
  return (
    <div className="space-y-1">
      <p className="text-center text-[10px] font-black uppercase tracking-wider text-[#475569]">{year}</p>
      <svg viewBox="0 0 140 98" className="w-full h-auto block rounded-xl bg-[#F8FAFC] border border-[#CBD5E1]" role="img" aria-label={`Map ${year}`}>
        {zones.map((z) => (
          <g key={z.id}>
            <rect x={z.x} y={z.y} width={z.w} height={z.h} rx="5" fill={z.fill} stroke="#94A3B8" strokeWidth="0.9" />
            <text
              x={z.x + z.w / 2}
              y={z.y + z.h / 2 + 3}
              textAnchor="middle"
              className="fill-[#0F172A] text-[8.5px] font-black"
            >
              {z.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

function MapPairSvg({ spec }: { spec: MapPairVisual }) {
  return (
    <div className="space-y-2">
      <p className="text-[11px] font-black text-[#0F172A]">{spec.title}</p>
      <div className="grid grid-cols-2 gap-2">
        <MapBox year={spec.beforeYear} zones={spec.beforeZones} />
        <MapBox year={spec.afterYear} zones={spec.afterZones} />
      </div>
    </div>
  );
}

function ProcessFlowSvg({ spec }: { spec: ProcessVisual }) {
  return (
    <div className="space-y-2">
      <p className="text-[11px] font-black text-[#0F172A]">{spec.title}</p>
      <div className="flex items-center justify-between gap-1 overflow-x-auto pb-0.5">
        {spec.stages.map((st, idx) => (
          <React.Fragment key={st.step}>
            <div className="flex-1 min-w-[56px] rounded-xl bg-[#F5F3FF] border border-[#C4B5FD] px-1 py-2 text-center">
              <span className="inline-flex w-4 h-4 rounded-full bg-[#7C3AED] text-white text-[9px] font-black items-center justify-center mb-1">
                {st.step}
              </span>
              <p className="text-[10px] font-black text-[#0F172A] leading-tight">{st.label}</p>
              <p className="text-[8.5px] font-bold text-[#64748B] leading-tight mt-0.5">{st.sub}</p>
            </div>
            {idx < spec.stages.length - 1 && (
              <ArrowRight className="w-3 h-3 text-[#7C3AED] shrink-0" strokeWidth={3} />
            )}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

function DataTableView({ spec }: { spec: DataTableVisual }) {
  return (
    <div className="space-y-2">
      <p className="text-[11px] font-black text-[#0F172A]">{spec.title}</p>
      <div className="rounded-xl border border-[#CBD5E1] overflow-hidden">
        <table className="w-full text-[11px] border-collapse">
          <thead>
            <tr className="bg-[#F5F3FF] text-[#6B21A8]">
              {spec.headers.map((h, i) => (
                <th
                  key={h}
                  className={`py-1.5 px-2 font-black border-b border-[#DDD6FE] ${
                    i === 0 ? 'text-left' : 'text-right num-tabular'
                  }`}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0] bg-white">
            {spec.rows.map((row) => (
              <tr key={row[0]}>
                {row.map((cell, ci) => (
                  <td
                    key={ci}
                    className={`py-1.5 px-2 ${
                      ci === 0
                        ? 'font-extrabold text-[#0F172A] text-left'
                        : 'font-bold text-[#334155] text-right num-tabular'
                    }`}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Task1Visuals({ visual }: { visual: Task1VisualSpec }) {
  return (
    <div
      className="tactile-25d rounded-2xl p-3 bg-white"
      style={{ borderColor: '#DDD6FE', ['--lip-color' as string]: '#C4B5FD' }}
    >
      {visual.kind === 'bar' && <BarChartSvg spec={visual} />}
      {visual.kind === 'pie_pair' && <PiePairSvg spec={visual} />}
      {visual.kind === 'map_pair' && <MapPairSvg spec={visual} />}
      {visual.kind === 'process' && <ProcessFlowSvg spec={visual} />}
      {visual.kind === 'table' && <DataTableView spec={visual} />}
    </div>
  );
}
