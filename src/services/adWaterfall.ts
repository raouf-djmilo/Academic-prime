// Smart Dual-Network Rewarded Ad Waterfall Controller (v41.8 — AdsGram Primary -> Monetag Fallback)
// Rules:
//  1) Respects server-side adsMode Kill-Switch ('off' | 'waterfall' | 'adsgram' | 'monetag').
//  2) Academic PRO subscribers ALWAYS bypass all ads (never load or show an ad).
//  3) Parallel pre-warm runs ONLY when adsMode === 'waterfall' && !isAcademicPro (single-network modes pre-warm only their own SDK).
//  4) Strictly separates SDK load timeout (4s) from .show() — NEVER cancels .show() with a timer or overlaps two ad modals.
//  5) Adaptive 12-minute per-network Circuit-Breaker in localStorage (try/catch safe) skips no-fill networks in 0ms.
//  6) Keeps AdsGram ALWAYS first before Monetag (never permanently promotes Monetag due to creative quality).
//  7) Early-close/skip stops immediately (no fallback spam); rewards are granted EXCLUSIVELY via AdLedgerDO S2S.
import {
  claimVerifiedAdReward,
  readTicketWalletCache,
  type AdsMode,
  type TicketWalletState,
} from './ticketClient';

export type AdNetworkId = 'adsgram' | 'monetag';

export const AD_SDK_LOAD_TIMEOUT_MS = 4000;
export const AD_CIRCUIT_BREAKER_MS = 12 * 60 * 1000; // 12 minutes independent cooldown per network
const CIRCUIT_BREAKER_KEY = 'bandquest_ad_cb_v1';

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
  seasonPtsAdded?: number;
  totalCoins?: number;
  totalSeasonPts?: number;
  rankTier?: string;
  state?: TicketWalletState;
}

export type AdCircuitBreakerMap = Partial<Record<AdNetworkId, number>>;

// ---- Pure Circuit-Breaker & Priority Helpers (exported for Node unit tests) ----

export function isNetworkCoolingDown(
  cbMap: AdCircuitBreakerMap | null | undefined,
  provider: AdNetworkId,
  nowMs: number = Date.now()
): boolean {
  if (!cbMap) return false;
  const until = Number(cbMap[provider] || 0);
  return Number.isFinite(until) && until > nowMs;
}

export function applyCircuitBreakerNoFill(
  cbMap: AdCircuitBreakerMap | null | undefined,
  provider: AdNetworkId,
  nowMs: number = Date.now(),
  cooldownMs: number = AD_CIRCUIT_BREAKER_MS
): AdCircuitBreakerMap {
  return { ...(cbMap || {}), [provider]: nowMs + cooldownMs };
}

export function applyCircuitBreakerClear(
  cbMap: AdCircuitBreakerMap | null | undefined,
  provider: AdNetworkId
): AdCircuitBreakerMap {
  const next: AdCircuitBreakerMap = { ...(cbMap || {}) };
  delete next[provider];
  return next;
}

/**
 * Computes ordered eligible ad networks for this click:
 * - Always keeps AdsGram first before Monetag.
 * - Skips any network currently cooling down in the 12-min Circuit-Breaker (0ms instant skip).
 */
export function getWaterfallCandidates(
  mode: AdsMode,
  hasAdsgram: boolean,
  hasMonetag: boolean,
  cbMap: AdCircuitBreakerMap | null | undefined,
  nowMs: number = Date.now()
): AdNetworkId[] {
  if (mode === 'off') return [];
  const allowAdsgram = (mode === 'waterfall' || mode === 'adsgram') && hasAdsgram;
  const allowMonetag = (mode === 'waterfall' || mode === 'monetag') && hasMonetag;
  const out: AdNetworkId[] = [];
  if (allowAdsgram && !isNetworkCoolingDown(cbMap, 'adsgram', nowMs)) {
    out.push('adsgram');
  }
  if (allowMonetag && !isNetworkCoolingDown(cbMap, 'monetag', nowMs)) {
    out.push('monetag');
  }
  return out;
}

// ---- Safe localStorage Circuit-Breaker Persistence ----

function readCircuitBreakerMap(): AdCircuitBreakerMap {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(CIRCUIT_BREAKER_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const obj = parsed as Record<string, unknown>;
    const out: AdCircuitBreakerMap = {};
    if (typeof obj.adsgram === 'number' && Number.isFinite(obj.adsgram)) out.adsgram = obj.adsgram;
    if (typeof obj.monetag === 'number' && Number.isFinite(obj.monetag)) out.monetag = obj.monetag;
    return out;
  } catch {
    return {};
  }
}

function writeCircuitBreakerMap(next: AdCircuitBreakerMap): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CIRCUIT_BREAKER_KEY, JSON.stringify(next));
  } catch {
    // Storage blocked or quota exceeded — degrade silently
  }
}

function recordNetworkNoFill(provider: AdNetworkId): void {
  const next = applyCircuitBreakerNoFill(readCircuitBreakerMap(), provider, Date.now());
  writeCircuitBreakerMap(next);
}

function clearNetworkCooldown(provider: AdNetworkId): void {
  const cur = readCircuitBreakerMap();
  if (!cur[provider]) return;
  writeCircuitBreakerMap(applyCircuitBreakerClear(cur, provider));
}

// ---- Environment Readers ----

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

// ---- Decoupled SDK Loaders (4s load timeout, NEVER applied to .show()) ----

let adsgramLoadPromise: Promise<boolean> | null = null;
let monetagLoadPromise: Promise<boolean> | null = null;
let activeAdInFlight = false;

function ensureAdsgramSdkLoaded(timeoutMs: number = AD_SDK_LOAD_TIMEOUT_MS): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return Promise.resolve(false);
  if (typeof window.Adsgram?.init === 'function') return Promise.resolve(true);
  if (adsgramLoadPromise) return adsgramLoadPromise;

  adsgramLoadPromise = new Promise<boolean>((resolve) => {
    const start = Date.now();
    const finish = (ok: boolean) => {
      if (!ok) adsgramLoadPromise = null;
      resolve(ok);
    };
    const existing = document.querySelector('script[src*="sad.adsgram.ai/js/sad.min.js"]');
    const poll = () => {
      if (typeof window.Adsgram?.init === 'function') {
        finish(true);
        return;
      }
      if (Date.now() - start >= timeoutMs) {
        finish(false);
        return;
      }
      window.setTimeout(poll, 120);
    };
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://sad.adsgram.ai/js/sad.min.js';
      script.async = true;
      script.onerror = () => finish(false);
      document.head.appendChild(script);
    }
    poll();
  });

  return adsgramLoadPromise;
}

function ensureMonetagScriptLoaded(
  zoneId: string,
  timeoutMs: number = AD_SDK_LOAD_TIMEOUT_MS
): Promise<boolean> {
  if (!zoneId || typeof document === 'undefined') return Promise.resolve(false);
  const fnName = `show_${zoneId}`;
  if (typeof window[fnName] === 'function') return Promise.resolve(true);
  if (monetagLoadPromise) return monetagLoadPromise;

  monetagLoadPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector(`script[data-zone="${zoneId}"]`);
    if (existing) {
      const start = Date.now();
      const poll = () => {
        if (typeof window[fnName] === 'function') {
          resolve(true);
          return;
        }
        if (Date.now() - start >= timeoutMs) {
          monetagLoadPromise = null;
          resolve(false);
          return;
        }
        window.setTimeout(poll, 120);
      };
      poll();
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://libtl.com/sdk.js';
    script.async = true;
    script.setAttribute('data-zone', zoneId);
    script.setAttribute('data-sdk', fnName);
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      if (!ok) {
        monetagLoadPromise = null;
        script.remove();
      }
      resolve(ok);
    };
    const timeout = window.setTimeout(() => finish(typeof window[fnName] === 'function'), timeoutMs);
    script.onload = () => finish(typeof window[fnName] === 'function');
    script.onerror = () => finish(false);
    document.head.appendChild(script);
  });

  return monetagLoadPromise;
}

/**
 * Parallel silent pre-warm strictly scoped to server adsMode & non-PRO users:
 * - 'waterfall': pre-warms AdsGram AND Monetag concurrently in background.
 * - 'adsgram': pre-warms AdsGram only.
 * - 'monetag': pre-warms Monetag only.
 * - 'off' or Academic PRO: loads nothing.
 */
export function prewarmAdNetworks(adsMode?: AdsMode, isAcademicPro = false): void {
  if (isAcademicPro) return;
  const mode = resolveEffectiveAdsMode(adsMode);
  if (mode === 'off') return;
  const tasks: Promise<boolean>[] = [];
  if ((mode === 'waterfall' || mode === 'adsgram') && getAdsgramBlockId()) {
    tasks.push(ensureAdsgramSdkLoaded(AD_SDK_LOAD_TIMEOUT_MS));
  }
  if ((mode === 'waterfall' || mode === 'monetag') && getMonetagZoneId()) {
    tasks.push(ensureMonetagScriptLoaded(getMonetagZoneId(), AD_SDK_LOAD_TIMEOUT_MS));
  }
  if (tasks.length > 0) {
    Promise.allSettled(tasks).catch(() => {});
  }
}

// ---- Individual Network Runners (never cancel .show() with a timer) ----

async function tryAdsgramShow(
  blockId: string,
  debug: boolean
): Promise<{ ok: boolean; cancelled?: boolean; noFill?: boolean }> {
  const cleanBlockId = String(blockId || '').trim();
  if (!cleanBlockId) return { ok: false, noFill: true };
  const loaded = await ensureAdsgramSdkLoaded(AD_SDK_LOAD_TIMEOUT_MS);
  if (!loaded || typeof window.Adsgram?.init !== 'function') {
    return { ok: false, noFill: true };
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
      return { ok: false, noFill: true };
    }
    return { ok: true };
  } catch (err) {
    const desc = String(
      (err as { description?: string; message?: string })?.description ||
        (err as Error)?.message ||
        ''
    ).toLowerCase();
    // User explicitly closed early -> stop immediately, do NOT fall through to Monetag
    if (desc.includes('skip') || desc.includes('close') || desc.includes('abort')) {
      return { ok: false, cancelled: true };
    }
    return { ok: false, noFill: true };
  }
}

async function tryMonetagShow(
  zoneId: string,
  userId: string
): Promise<{ ok: boolean; noFill?: boolean }> {
  const cleanZone = String(zoneId || '').trim();
  if (!cleanZone) return { ok: false, noFill: true };
  const loaded = await ensureMonetagScriptLoaded(cleanZone, AD_SDK_LOAD_TIMEOUT_MS);
  if (!loaded) return { ok: false, noFill: true };
  const fn = window[`show_${cleanZone}`];
  if (typeof fn !== 'function') return { ok: false, noFill: true };
  try {
    // Monetag TMA SDK inserts ymid/requestVar without URL-encoding; keep strictly [a-zA-Z0-9_.-]
    // Telegram userId is auto-populated into {telegram_id} -> subid={telegram_id} in S2S Postback
    const safeUid = String(userId || '').replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 32) || 'u';
    await (fn as (opts?: Record<string, unknown>) => Promise<unknown>)({
      ymid: `${safeUid}_${Date.now().toString(36)}`,
      requestVar: safeUid,
    });
    return { ok: true };
  } catch {
    return { ok: false, noFill: true };
  }
}

/**
 * Runs the Smart Dual-Network Ad Waterfall with:
 * - Server adsMode Kill-Switch & Academic PRO bypass
 * - Single-Flight concurrency lock
 * - 12-min independent per-network Circuit-Breaker (instant 0ms skip on known no-fill)
 * - AdsGram always prioritized before Monetag
 * - Early-close respect & Zero-Trust S2S Postback verification on tgcloud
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
    const candidates = getWaterfallCandidates(
      mode,
      Boolean(adsgramBlock),
      Boolean(monetagZone),
      readCircuitBreakerMap(),
      Date.now()
    );

    let filledProvider: 'adsgram' | 'monetag' | 'test_sandbox' | null = null;

    for (const provider of candidates) {
      if (provider === 'adsgram') {
        const ag = await tryAdsgramShow(adsgramBlock, testMode);
        if (ag.ok) {
          clearNetworkCooldown('adsgram');
          filledProvider = 'adsgram';
          break;
        }
        if (ag.cancelled) {
          return {
            ok: false,
            message: 'Watch the full ad to receive your reward.',
          };
        }
        if (ag.noFill) {
          recordNetworkNoFill('adsgram');
        }
      } else if (provider === 'monetag') {
        const mt = await tryMonetagShow(monetagZone, params.userId);
        if (mt.ok) {
          clearNetworkCooldown('monetag');
          filledProvider = 'monetag';
          break;
        }
        if (mt.noFill) {
          recordNetworkNoFill('monetag');
        }
      }
    }

    // Safe Dev Test Mode ONLY when developer explicitly enabled VITE_ADS_TEST_MODE="1"
    if (!filledProvider && testMode && !adsgramBlock && !monetagZone) {
      await new Promise((r) => setTimeout(r, 1400));
      filledProvider = 'test_sandbox';
    }

    // AdBlocker / No-Fill / Circuit-Breaker Guard — NEVER grant a compensation ticket!
    if (!filledProvider) {
      return {
        ok: false,
        noFill: true,
        message: 'No ad available right now — try again shortly.',
      };
    }

    // Zero-Trust S2S Postback Verification on tgcloud (never trust client completion alone)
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
      seasonPtsAdded: claim.seasonPtsAdded,
      totalCoins: claim.totalCoins,
      totalSeasonPts: claim.totalSeasonPts,
      rankTier: claim.rankTier,
      state: claim.state,
      message:
        params.rewardType === 'double_coins'
          ? claim.seasonPtsAdded && claim.seasonPtsAdded > 0
            ? `+${claim.coinsAdded || 0} Coins & +${claim.seasonPtsAdded} SP added!`
            : `+${claim.coinsAdded || 0} Bonus Coins added!`
          : '+1 Silver Ticket added!',
    };
  } finally {
    activeAdInFlight = false;
  }
}
