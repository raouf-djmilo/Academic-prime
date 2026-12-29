import React from 'react';
import { BookOpen, Gamepad2, Home, ShoppingBag, UserCircle } from 'lucide-react';
import { TabId } from '../types/ielts';
import { haptics } from '../services/tgServerless';

interface BottomNavProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  dueVocabCount: number;
  pendingGamesCount?: number;
}

const NAV_ITEMS: {
  id: TabId;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}[] = [
  { id: 'learn', label: 'Learn', icon: Home },
  { id: 'games', label: 'Games', icon: Gamepad2 },
  { id: 'shop', label: 'Shop', icon: ShoppingBag },
  { id: 'vocab', label: 'Courses', icon: BookOpen },
  { id: 'profile', label: 'Profile', icon: UserCircle },
];

export function BottomNav({
  activeTab,
  onSelectTab,
  dueVocabCount,
  pendingGamesCount = 0,
}: BottomNavProps) {
  const activeIdx = Math.max(0, NAV_ITEMS.findIndex((item) => item.id === activeTab));

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed left-1/2 -translate-x-1/2 z-40 w-fit"
      style={{ bottom: 'calc(14px + env(safe-area-inset-bottom, 0px))' }}
    >
      <div className="liquid-glass-bar h-[58px] p-[5px] flex items-center">
        <div
          className="relative flex items-center gap-[4px] h-full"
          style={{ ['--active-idx' as string]: activeIdx }}
        >
          {/* Raised optical liquid glass sliding lens (56px wide + 4px gap = 60px stride -> 306px total on 375px) */}
          <div
            aria-hidden="true"
            className="liquid-glass-lens pointer-events-none absolute top-0 left-0 w-[56px] h-[48px]"
            style={{ transform: 'translateX(calc(var(--active-idx) * 60px))' }}
          />

          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-label={item.label}
                title={item.label}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => {
                  haptics.tap('light');
                  haptics.select();
                  onSelectTab(item.id);
                }}
                className={`relative z-10 w-[56px] h-[48px] rounded-full flex items-center justify-center outline-none focus:outline-none focus-visible:outline-none liquid-glass-press ${
                  isActive ? 'text-[#0F172A]' : 'text-[#64748B] hover:text-[#334155]'
                }`}
              >
                <span className="relative flex items-center justify-center">
                  <Icon
                    className={`w-[22px] h-[22px] transition-transform duration-200 ${
                      isActive ? 'scale-[1.04]' : ''
                    }`}
                    strokeWidth={isActive ? 2.2 : 1.85}
                  />
                  {item.id === 'games' && pendingGamesCount > 0 && (
                    <span className="absolute -top-1.5 -right-2 min-w-[16px] h-[16px] px-1 rounded-full bg-[#10B981] text-white text-[9.5px] font-black flex items-center justify-center border-[1.5px] border-white leading-none num-tabular">
                      {pendingGamesCount > 9 ? '9+' : pendingGamesCount}
                    </span>
                  )}
                  {item.id === 'vocab' && dueVocabCount > 0 && (
                    <span className="absolute -top-1.5 -right-2 min-w-[16px] h-[16px] px-1 rounded-full bg-[#FF4B4B] text-white text-[9.5px] font-black flex items-center justify-center border-[1.5px] border-white leading-none num-tabular">
                      {dueVocabCount}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
