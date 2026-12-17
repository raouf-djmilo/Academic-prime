import React from 'react';
import { TabId } from '../types/ielts';
import { haptics } from '../services/tgServerless';
import {
  NavLearn25DIcon,
  NavProfile25DIcon,
  NavRadar25DIcon,
  NavSpeak25DIcon,
  NavVocab25DIcon,
} from './TactileIcons';

interface BottomNavProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  dueVocabCount: number;
}

const NAV_ITEMS: {
  id: TabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'learn', label: 'Learn', icon: NavLearn25DIcon },
  { id: 'speak', label: 'Speak Club', icon: NavSpeak25DIcon },
  { id: 'vocab', label: 'Vocab SRS', icon: NavVocab25DIcon },
  { id: 'radar', label: 'Band Radar', icon: NavRadar25DIcon },
  { id: 'profile', label: 'Profile', icon: NavProfile25DIcon },
];

export function BottomNav({ activeTab, onSelectTab, dueVocabCount }: BottomNavProps) {
  return (
    <nav
      aria-label="Primary navigation"
      className="fixed bottom-0 inset-x-0 z-30 bg-white border-t border-[#ECECEC] pb-safe"
    >
      <div className="max-w-5xl mx-auto px-2 h-16 grid grid-cols-5 items-center gap-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                haptics.tap('light');
                haptics.select();
                onSelectTab(item.id);
              }}
              className="min-h-[50px] flex flex-col items-center justify-center gap-1 rounded-[14px] outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1CB0F6] transition-transform duration-150 active:scale-95"
            >
              <div
                className={`relative flex items-center justify-center rounded-[14px] transition-all duration-150 ${
                  isActive
                    ? 'bg-[#DDF4FF] border-2 border-[#84D8FF] px-3 py-1 scale-[1.06]'
                    : 'px-3 py-1 border-2 border-transparent hover:bg-[#F7F7F7]'
                }`}
              >
                <div className="relative w-[26px] h-[26px] flex items-center justify-center">
                  <Icon className="w-[26px] h-[26px]" />
                  {item.id === 'vocab' && dueVocabCount > 0 && (
                    <span className="absolute -top-1 -right-1.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#FF4B4B] text-white text-[10px] font-black flex items-center justify-center border-2 border-white leading-none num-tabular">
                      {dueVocabCount}
                    </span>
                  )}
                </div>
              </div>
              <span
                className={`text-[11px] leading-none whitespace-nowrap shrink-0 ${
                  isActive ? 'font-extrabold text-[#1899D6]' : 'font-bold text-[#777777]'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
