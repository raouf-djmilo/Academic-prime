import React from 'react';
import { X } from 'lucide-react';
import { haptics } from '../services/tgServerless';
import { useTelegramBackButton } from '../lib/telegramNative';

interface ListeningTipsSheetProps {
  open: boolean;
  onClose: () => void;
}

const LISTENING_RULES = [
  'Predict word type first (number, name, noun, verb).',
  'Watch pivot words (actually, sorry, however, instead).',
  'Obey word limits strictly (ONE WORD ONLY).',
  'Listen for synonyms, not identical wording.',
  'Check plural -s and grammar fit.',
  'In Exam mode, move on fast if you miss one.',
];

export function ListeningTipsSheet({ open, onClose }: ListeningTipsSheetProps) {
  useTelegramBackButton(open, onClose);
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Listening Tips"
    >
      <div
        className="spring-pop w-full sm:max-w-md bg-[#F2F4F8] rounded-t-3xl sm:rounded-3xl border border-[#E2E8F0] overflow-hidden pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative px-4 pt-3 pb-3 bg-[#F7F9FC] border-b border-[#E5E9F0]">
          <div className="w-10 h-1 rounded-full bg-slate-300/80 mx-auto mb-2.5" aria-hidden="true" />
          <div className="pr-11">
            <h2 className="text-lg font-black text-[#0F172A] leading-tight">
              6 Listening Rules
            </h2>
            <p className="text-xs font-semibold text-[#64748B]">
              IELTS exam essentials
            </p>
          </div>
          <div className="absolute top-[14px] right-[16px] z-20">
            <button
              type="button"
              onClick={() => {
                haptics.tap('light');
                onClose();
              }}
              aria-label="Close listening tips"
              className="liquid-glass-bar liquid-glass-circle liquid-glass-press w-[34px] h-[34px] flex items-center justify-center text-[#334155]"
            >
              <X className="relative z-10 w-4 h-4" strokeWidth={2.5} />
            </button>
          </div>
        </div>

        <div className="p-4 space-y-2">
          {LISTENING_RULES.map((rule, idx) => (
            <div
              key={rule}
              className="rounded-2xl bg-white border border-[#E2E8F0] px-3.5 py-2.5 flex items-center gap-3"
            >
              <span className="w-6 h-6 rounded-full bg-[#E0F2FE] text-[#0284C7] text-[11px] font-black flex items-center justify-center shrink-0 num-tabular">
                {idx + 1}
              </span>
              <p className="text-xs font-bold text-[#1E293B] leading-snug">
                {rule}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
