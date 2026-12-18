import { useEffect, useRef } from 'react';
import { getTelegramWebApp } from '../services/tgServerless';

/**
 * Initialize native Telegram WebView settings safely with version guards.
 * Ensures zero errors inside older Telegram clients (v6.0 preview) and standard browsers.
 */
export function initTelegramNative(): void {
  const tg = getTelegramWebApp();
  if (!tg) return;
  try {
    tg.ready?.();
    tg.expand?.();

    if (tg.isVersionAtLeast?.('6.1')) {
      tg.setHeaderColor?.('#FFFFFF');
      tg.setBackgroundColor?.('#FFFFFF');
    }

    if (tg.isVersionAtLeast?.('7.7')) {
      tg.disableVerticalSwipes?.();
    }
  } catch {
    // Graceful no-op outside Telegram WebView
  }
}

/**
 * Bind native Telegram WebApp.BackButton (v6.1+) to an active modal/sheet state.
 */
export function useTelegramBackButton(active: boolean, onBack: () => void): void {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!active) return;
    const tg = getTelegramWebApp();
    if (!tg?.BackButton || !tg.isVersionAtLeast?.('6.1')) return;

    const handler = () => {
      onBackRef.current();
    };

    try {
      tg.BackButton.show();
      tg.BackButton.onClick(handler);
    } catch {
      return;
    }

    return () => {
      try {
        tg.BackButton?.offClick(handler);
        tg.BackButton?.hide();
      } catch {
        // Ignore cleanup errors outside WebView
      }
    };
  }, [active]);
}

/**
 * Global visibilitychange freeze:
 * Pauses all CSS animations (.app-bg-paused) and invokes optional media/audio pause hooks
 * so the app drops to 0% CPU/GPU when Telegram is minimized or backgrounded.
 */
export function installVisibilityFreeze(onHide?: () => void): () => void {
  if (typeof document === 'undefined') return () => {};

  const applyVisibility = () => {
    const hidden = document.hidden;
    document.documentElement.classList.toggle('app-bg-paused', hidden);
    if (hidden) {
      onHide?.();
    }
  };

  const handlePageHide = () => onHide?.();
  applyVisibility();
  document.addEventListener('visibilitychange', applyVisibility);
  window.addEventListener('pagehide', handlePageHide);

  return () => {
    document.removeEventListener('visibilitychange', applyVisibility);
    window.removeEventListener('pagehide', handlePageHide);
    document.documentElement.classList.remove('app-bg-paused');
  };
}
