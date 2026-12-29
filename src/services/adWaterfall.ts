// Rewarded Ad Waterfall Controller (Adsgram Primary -> Monetag Silent Fallback)
// Rules:
//  1) MUST respect server-side adsMode Kill-Switch ('off' | 'waterfall' | 'adsgram' | 'monetag').
//  2) Academic PRO subscribers ALWAYS bypass all ads (never load or show an ad).
//  3) MUST be invoked directly inside a user onClick handler (iOS WKWebView User Activation safety).
//  4) NEVER grants tickets client-side on .show() resolve — ALWAYS verifies via S2S Postback on tgcloud.
//  5) NEVER grants compensation tickets on AdBlocker / No-Fill / network failure.
//  6) Policy-compliant copy only: never encourage clicking links or registering in ads.
import {
  claimVerifiedAdReward,
  readTicketWalletCache,
  type AdsMode,
  type TicketWalletState,
} from './ticketClient';

interface AdsgramController {
  show: () => Promise<{ done?: boolean; description?: string; state?: string; error?: boolean }>;
  destroy?: () => void;
}

declare global {
  interface Window {
    Adsgram?: {
      init: (config: { blockId: string; debug?: boolean; debugBannerType?: string }) => AdsgramController;
    };
    [key: string]: unknown;
  }
}

export interface AdWaterfallResult {
  ok: boolean;
  provider?: 'adsgram' | 'monetag' | 'test_sandbox';
  noFill?: boolean;
  message: string;
  silverAdded?: number;
  coinsAdded?: number;
  totalCoins?: number;
  state?: TicketWalletState;
}

function getAdsgramBlockId(): string {
  return String((import.meta.env?.VITE_ADSGRAM_BLOCK_ID as string | undefined) || '').trim();
}

function getMonetagZoneId(): string {
  return String((import.meta.env?.VITE_MONETAG_ZONE_ID as string | undefined) || '').trim();
}

function isAdsTestMode(): boolean {
  return String((import.meta.env?.VITE_ADS_TEST_MODE as string | undefined) || '') === '1';
}

function resolveEffectiveAdsMode(adsMode?: AdsMode): AdsMode {
  const raw = String(adsMode ?? readTicketWalletCache().adsMode ?? 'off').trim().toLowerCase();
  if (raw === 'waterfall' || raw === 'adsgram' || raw === 'monetag') return raw;
  return 'off';
}

/**
 * Returns true ONLY when server adsMode Kill-Switch is enabled (not 'off') AND
 * at least one active publisher ID allowed by that mode (or dev test mode) is configured.
 */
export function isLiveAdsConfigured(adsMode?: AdsMode): boolean {
  const mode = resolveEffectiveAdsMode(adsMode);
  if (mode === 'off') return false;
  const hasAdsgram = Boolean(getAdsgramBlockId());
  const hasMonetag = Boolean(getMonetagZoneId());
  const testMode = isAdsTestMode();
  if (mode === 'adsgram') return hasAdsgram || testMode;
  if (mode === 'monetag') return hasMonetag || testMode;
  return hasAdsgram || hasMonetag || testMode;
}

let monetagLoadPromise: Promise<boolean> | null = null;
let activeAdInFlight = false;

function ensureMonetagScriptLoaded(zoneId: string): Promise<boolean> {
  if (!zoneId || typeof document === 'undefined') return Promise.resolve(false);
  const fnName = `show_${zoneId}`;
  if (typeof window[fnName] === 'function') return Promise.resolve(true);
  if (monetagLoadPromise) return monetagLoadPromise;

  monetagLoadPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector(`script[data-zone="${zoneId}"]`);
    if (existing) {
      window.setTimeout(() => resolve(typeof window[fnName] === 'function'), 400);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://libtl.com/sdk.js';
    script.async = true;
    script.setAttribute('data-zone', zoneId);
    script.setAttribute('data-sdk', fnName);
    const finish = (ok: boolean) => {
      window.clearTimeout(timeout);
      if (!ok) {
        monetagLoadPromise = null;
        script.remove();
      }
      resolve(ok);
    };
    const timeout = window.setTimeout(() => finish(typeof window[fnName] === 'function'), 3500);
    script.onload = () => finish(typeof window[fnName] === 'function');
    script.onerror = () => finish(false);
    document.head.appendChild(script);
  });

  return monetagLoadPromise;
}

/**
 * Pre-warm Monetag script silently in background ONLY when server adsMode enables Monetag,
 * the user is not Academic PRO, and VITE_MONETAG_ZONE_ID is configured.
 */
export function prewarmAdNetworks(adsMode?: AdsMode, isAcademicPro = false): void {
  if (isAcademicPro) return;
  const mode = resolveEffectiveAdsMode(adsMode);
  if (mode !== 'monetag' && mode !== 'waterfall') return;
  const zoneId = getMonetagZoneId();
  if (zoneId) {
    ensureMonetagScriptLoaded(zoneId).catch(() => {});
  }
}

async function tryAdsgramShow(blockId: string, debug: boolean): Promise<{ ok: boolean; cancelled?: boolean }> {
  const cleanBlockId = String(blockId || '').trim();
  if (!cleanBlockId || typeof window === 'undefined' || !window.Adsgram?.init) {
    return { ok: false };
  }
  try {
    // AdsGram TMA SDK expects blockId as string and reads Telegram userId natively for [userId] S2S Reward URL
    const ctrl = window.Adsgram.init({ blockId: cleanBlockId, debug });
    const res = await ctrl.show();
    if (res && (res.error === true || res.done === false)) {
      const desc = String(res.description || '').toLowerCase();
      if (desc.includes('skip') || desc.includes('close') || desc.includes('abort')) {
        return { ok: false, cancelled: true };
      }
      return { ok: false };
    }
    return { ok: true };
  } catch (err) {
    const desc = String((err as { description?: string; message?: string })?.description || (err as Error)?.message || '').toLowerCase();
    // User explicitly closed early -> do NOT fall through to Monetag to annoy them
    if (desc.includes('skip') || desc.includes('close') || desc.includes('abort')) {
      return { ok: false, cancelled: true };
    }
    return { ok: false };
  }
}

async function tryMonetagShow(zoneId: string, userId: string): Promise<{ ok: boolean }> {
  const cleanZone = String(zoneId || '').trim();
  if (!cleanZone) return { ok: false };
  const loaded = await ensureMonetagScriptLoaded(cleanZone);
  if (!loaded) return { ok: false };
  const fn = window[`show_${cleanZone}`];
  if (typeof fn !== 'function') return { ok: false };
  try {
    // Monetag TMA SDK inserts ymid/requestVar without URL-encoding; keep strictly [a-zA-Z0-9_.-]
    // Telegram userId is also auto-populated into {telegram_id} -> subid={telegram_id} in S2S Postback
    const safeUid = String(userId || '').replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 32) || 'u';
    await (fn as (opts?: Record<string, unknown>) => Promise<unknown>)({
      ymid: `${safeUid}_${Date.now().toString(36)}`,
      requestVar: safeUid,
    });
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

/**
 * Runs the Kill-Switch-aware Ad Waterfall (Adsgram -> Monetag within <500ms on No-Fill),
 * then verifies S2S postback receipt on tgcloud before granting ANY reward.
 */
export async function runRewardedAdWaterfall(params: {
  userId: string;
  rewardType: 'silver_ticket' | 'double_coins';
  matchId?: string;
  adsMode?: AdsMode;
  isAcademicPro?: boolean;
}): Promise<AdWaterfallResult> {
  const cached = readTicketWalletCache();
  const isPro = params.isAcademicPro ?? Boolean(cached.wallet?.isPro);
  if (isPro) {
    return {
      ok: false,
      message: 'Ad-Free with Academic PRO.',
    };
  }

  const mode = resolveEffectiveAdsMode(params.adsMode);
  if (mode === 'off') {
    return {
      ok: false,
      noFill: true,
      message: 'Rewarded ads are currently turned off.',
    };
  }

  if (activeAdInFlight) {
    return {
      ok: false,
      message: 'An ad is already open.',
    };
  }

  activeAdInFlight = true;
  try {
    const adsgramBlock = getAdsgramBlockId();
    const monetagZone = getMonetagZoneId();
    const testMode = isAdsTestMode();
    const allowAdsgram = mode === 'waterfall' || mode === 'adsgram';
    const allowMonetag = mode === 'waterfall' || mode === 'monetag';

    let filledProvider: 'adsgram' | 'monetag' | 'test_sandbox' | null = null;

    // Step 1: Primary network — Adsgram
    if (allowAdsgram && adsgramBlock) {
      const ag = await tryAdsgramShow(adsgramBlock, testMode);
      if (ag.ok) {
        filledProvider = 'adsgram';
      } else if (ag.cancelled) {
        return {
          ok: false,
          message: 'Watch the full ad to receive your reward.',
        };
      }
    }

    // Step 2: Silent <500ms Waterfall fallback (or Monetag-only mode) — Monetag TMA SDK
    if (!filledProvider && allowMonetag && monetagZone) {
      const mt = await tryMonetagShow(monetagZone, params.userId);
      if (mt.ok) {
        filledProvider = 'monetag';
      }
    }

    // Step 3: Safe Dev Test Mode ONLY when developer explicitly enabled VITE_ADS_TEST_MODE="1"
    if (!filledProvider && testMode && !adsgramBlock && !monetagZone) {
      await new Promise((r) => setTimeout(r, 1400));
      filledProvider = 'test_sandbox';
    }

    // Step 4: AdBlocker / No-Fill Guard — NEVER grant a compensation ticket!
    if (!filledProvider) {
      return {
        ok: false,
        noFill: true,
        message: 'No ad available right now — try again shortly.',
      };
    }

    // Step 5: Zero-Trust S2S Postback Verification on tgcloud (never trust client completion alone)
    const claim = await claimVerifiedAdReward({
      rewardType: params.rewardType,
      matchId: params.matchId,
      testSandbox: filledProvider === 'test_sandbox',
    });

    if (!claim.ok) {
      return {
        ok: false,
        provider: filledProvider,
        message: claim.error || 'No ad reward confirmed yet — try again shortly.',
        state: claim.state,
      };
    }

    return {
      ok: true,
      provider: filledProvider,
      silverAdded: claim.silverAdded,
      coinsAdded: claim.coinsAdded,
      totalCoins: claim.totalCoins,
      state: claim.state,
      message:
        params.rewardType === 'double_coins'
          ? `+${claim.coinsAdded || 0} Bonus Coins added!`
          : '+1 Silver Ticket added!',
    };
  } finally {
    activeAdInFlight = false;
  }
}
