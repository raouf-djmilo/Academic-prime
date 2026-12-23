// Telegram WebView ChunkLoadError Recovery Boundary & Calm Suspense Skeleton (Revision 17).
// Guarantees stale cached index.html after a tgcloud push recovers cleanly:
// - Attempts at most 1 automatic reload guarded by sessionStorage (> 15s cooldown).
// - Falls back to a calm Duolingo 2.5D card with a single Reload App button.
// - Zero raw stack traces, zero Unicode emojis, zero jarring full-screen flashes.

import React from 'react';
import { RefreshCw } from 'lucide-react';

const RELOAD_KEY = 'pa_chunk_reload_ts';
const RELOAD_COOLDOWN_MS = 15_000;

/** Pure detector for dynamic import / stale chunk failures across Chromium & iOS WKWebView. */
export function isChunkLoadError(err: unknown): boolean {
  const msg =
    err instanceof Error
      ? `${err.name} ${err.message}`
      : typeof err === 'string'
      ? err
      : '';
  return /ChunkLoadError|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(
    msg
  );
}

function trySingleAutoReload(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.sessionStorage.getItem(RELOAD_KEY);
    const lastTs = raw ? Number(raw) : 0;
    const now = Date.now();
    if (Number.isFinite(lastTs) && lastTs > 0 && now - lastTs <= RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(RELOAD_KEY, String(now));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

interface LazyErrorBoundaryProps {
  children: React.ReactNode;
  label?: string;
}

interface LazyErrorBoundaryState {
  hasError: boolean;
  isChunk: boolean;
}

export class LazyErrorBoundary extends React.Component<
  LazyErrorBoundaryProps,
  LazyErrorBoundaryState
> {
  constructor(props: LazyErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, isChunk: false };
  }

  static getDerivedStateFromError(error: unknown): LazyErrorBoundaryState {
    return {
      hasError: true,
      isChunk: isChunkLoadError(error),
    };
  }

  componentDidCatch(error: unknown): void {
    if (isChunkLoadError(error)) {
      trySingleAutoReload();
    }
  }

  private handleReload = () => {
    try {
      window.sessionStorage.removeItem(RELOAD_KEY);
    } catch {
      // ignore storage errors
    }
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="max-w-md mx-auto px-4 py-8">
        <div
          className="tactile-25d rounded-3xl bg-white border-[#CBD5E1] p-6 text-center space-y-3"
          style={{ ['--lip-color' as string]: '#CBD5E1' }}
        >
          <p className="eyebrow-track text-[#0284C7]">
            {this.state.isChunk ? 'UPDATE AVAILABLE' : 'CONNECTION INTERRUPTED'}
          </p>
          <h2 className="text-lg font-black text-[#0F172A]">
            {this.state.isChunk ? 'A new update is ready' : 'Could not load this view'}
          </h2>
          <p className="text-xs font-bold text-[#64748B] leading-relaxed">
            {this.state.isChunk
              ? 'Refresh once to load the latest version of Premium Academic safely.'
              : 'Your saved progress is safe. Check your connection and reload to continue.'}
          </p>
          <button
            type="button"
            onClick={this.handleReload}
            className="tactile-25d tactile-25d-interactive inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-2xl bg-[#1CB0F6] border-[#1899D6] text-white text-sm font-black"
            style={{ ['--lip-color' as string]: '#1899D6' }}
          >
            <RefreshCw className="w-4 h-4" />
            <span>Reload App</span>
          </button>
        </div>
      </div>
    );
  }
}

/** Calm tactile loading skeleton for Suspense boundaries (no bouncing spinners). */
export function LazyLoadingFallback({
  variant = 'panel',
}: {
  variant?: 'panel' | 'overlay';
}) {
  if (variant === 'overlay') {
    return (
      <div className="fixed inset-0 z-50 bg-[#F2F4F8]/80 flex items-center justify-center px-4">
        <div
          className="tactile-25d rounded-3xl bg-white border-[#E2E8F0] w-full max-w-sm p-5 space-y-3"
          style={{ ['--lip-color' as string]: '#CBD5E1' }}
        >
          <div className="h-3 w-28 rounded-full bg-[#E2E8F0]" />
          <div className="h-6 w-3/4 rounded-xl bg-[#F1F5F9]" />
          <div className="h-16 w-full rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0]" />
          <p className="text-[11px] font-bold text-[#94A3B8]">Loading...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-4 space-y-3">
      <div
        className="tactile-25d rounded-3xl bg-white border-[#E2E8F0] p-5 space-y-3"
        style={{ ['--lip-color' as string]: '#CBD5E1' }}
      >
        <div className="h-3 w-32 rounded-full bg-[#E2E8F0]" />
        <div className="h-6 w-2/3 rounded-xl bg-[#F1F5F9]" />
        <div className="h-24 w-full rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0]" />
      </div>
    </div>
  );
}
