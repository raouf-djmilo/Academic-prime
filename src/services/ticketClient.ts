// Ticket Wallet, Telegram Stars (XTR) Checkout, Daily Tasks, Free Taste Loop & Match Summary Client
// Zero AI-tier strings exposed to UI. Strictly server-authoritative in Telegram Mini App.
import {
  callServerlessEndpoint,
  getTelegramWebApp,
  isTelegramServerlessLive,
  openTelegramInvoice,
} from './tgServerless';
import { resolveVoxAuditBaseUrl } from '../games/cartridges/vox-duel/auditContract';

export type RoomTier = 'silver' | 'gold';
export type AdsMode = 'off' | 'waterfall' | 'adsgram' | 'monetag';

export interface PartnerTaskItem {
  id: string;
  title: string;
  subtitle: string;
  url: string;
  rewardSilver: number;
  claimed: boolean;
}

export interface SignedAuditPass {
  v: number;
  roomCode: string;
  gameId: string;
  tier: RoomTier;
  maxRounds: number;
  hostUserId: string;
  allowedUsers: string[];
  exp: number;
  sig: string;
}

export interface TicketWalletSnapshot {
  today: string;
  silverFreeDaily: number;
  silverBonus: number;
  silverTotal: number;
  dailySilverMax: number;
  goldenTickets: number;
  proExpiresAt: number;
  isPro: boolean;
  proDaysLeft: number;
  guestJoinsCount: number;
  guestJoinsMax: number;
  guestJoinsRemaining: number;
  adsWatchedCount: number;
  adsDailyMax: number;
  adsRemainingToday: number;
  lastAdRewardAt: number;
  adCooldownSecLeft: number;
  canWatchRewardedAd: boolean;
  dailyTasks: {
    solo_round: boolean;
    invite_friend: boolean;
  };
}

export interface StarsSkuItem {
  sku: 'golden_5' | 'golden_15' | 'golden_35' | 'academic_pro_30d' | 'streak_freeze';
  title: string;
  description: string;
  starsPrice: number;
  goldenTickets: number;
  proDays: number;
  streakFreezes: number;
  badge?: string;
}

export interface DailyTasksProgress {
  solo_round: { completed: boolean; claimed: boolean };
  invite_friend: { completed: boolean; claimed: boolean };
}

export interface FreeTasteProgress {
  streak5: { current: number; target: number; claimedCount: number; claimable: boolean; nextCycle: number };
  friends2: { current: number; target: number; claimedCount: number; claimable: boolean; nextCycle: number };
}

export interface TicketWalletState {
  wallet: TicketWalletSnapshot;
  tasksProgress: DailyTasksProgress;
  freeTaste: FreeTasteProgress;
  catalog: StarsSkuItem[];
  adsMode: AdsMode;
  partnerTasks: PartnerTaskItem[];
  sweptAdSilver?: number;
}

export const DEFAULT_STARS_CATALOG: StarsSkuItem[] = [
  {
    sku: 'golden_5',
    title: '5 Golden Tickets',
    description: '4P Squad · 6 Rounds · Pro',
    starsPrice: 49,
    goldenTickets: 5,
    proDays: 0,
    streakFreezes: 0,
  },
  {
    sku: 'golden_15',
    title: '15 Golden Tickets',
    description: 'Squad matches & all accents',
    starsPrice: 129,
    goldenTickets: 15,
    proDays: 0,
    streakFreezes: 0,
    badge: 'Popular',
  },
  {
    sku: 'golden_35',
    title: '35 Golden Tickets',
    description: 'Best value for squad hosts',
    starsPrice: 249,
    goldenTickets: 35,
    proDays: 0,
    streakFreezes: 0,
    badge: 'Best Value',
  },
  {
    sku: 'academic_pro_30d',
    title: 'Academic PRO · 30d',
    description: 'Unlimited Golden · 1.5x · Ad-Free',
    starsPrice: 299,
    goldenTickets: 0,
    proDays: 30,
    streakFreezes: 0,
    badge: 'Unlimited',
  },
  {
    sku: 'streak_freeze',
    title: 'Streak Freeze',
    description: 'Protects 1 missed day',
    starsPrice: 50,
    goldenTickets: 0,
    proDays: 0,
    streakFreezes: 1,
    badge: 'Shield',
  },
];

const CACHE_KEY = 'bandquest_ticket_wallet_v2';

function todayUtcKey(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function buildDefaultWalletState(): TicketWalletState {
  return {
    wallet: {
      today: todayUtcKey(),
      silverFreeDaily: 5,
      silverBonus: 0,
      silverTotal: 5,
      dailySilverMax: 5,
      goldenTickets: 0,
      proExpiresAt: 0,
      isPro: false,
      proDaysLeft: 0,
      guestJoinsCount: 0,
      guestJoinsMax: 10,
      guestJoinsRemaining: 10,
      adsWatchedCount: 0,
      adsDailyMax: 5,
      adsRemainingToday: 5,
      lastAdRewardAt: 0,
      adCooldownSecLeft: 0,
      canWatchRewardedAd: true,
      dailyTasks: { solo_round: false, invite_friend: false },
    },
    tasksProgress: {
      solo_round: { completed: false, claimed: false },
      invite_friend: { completed: false, claimed: false },
    },
    freeTaste: {
      streak5: { current: 0, target: 5, claimedCount: 0, claimable: false, nextCycle: 1 },
      friends2: { current: 0, target: 2, claimedCount: 0, claimable: false, nextCycle: 1 },
    },
    catalog: DEFAULT_STARS_CATALOG,
    adsMode: 'off',
    partnerTasks: [],
  };
}

function normalizeClientAdsMode(raw: unknown): AdsMode {
  const s = String(raw || 'off').trim().toLowerCase();
  if (s === 'waterfall' || s === 'adsgram' || s === 'monetag') return s;
  return 'off';
}

export function readTicketWalletCache(): TicketWalletState {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<TicketWalletState>;
      if (parsed?.wallet) {
        const def = buildDefaultWalletState();
        return {
          wallet: { ...def.wallet, ...parsed.wallet },
          tasksProgress: parsed.tasksProgress || def.tasksProgress,
          freeTaste: parsed.freeTaste || def.freeTaste,
          catalog: Array.isArray(parsed.catalog) && parsed.catalog.length > 0 ? parsed.catalog : def.catalog,
          adsMode: normalizeClientAdsMode(parsed.adsMode),
          partnerTasks: Array.isArray(parsed.partnerTasks) ? parsed.partnerTasks : [],
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return buildDefaultWalletState();
}

export function writeTicketWalletCache(state: TicketWalletState): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

export function mergeWalletPatchIntoCache(wallet: TicketWalletSnapshot | undefined): TicketWalletState {
  const prev = readTicketWalletCache();
  if (!wallet) return prev;
  const next: TicketWalletState = { ...prev, wallet: { ...prev.wallet, ...wallet } };
  writeTicketWalletCache(next);
  return next;
}

export async function fetchTicketWallet(opts?: { sweepPendingAd?: boolean }): Promise<TicketWalletState> {
  const res = await callServerlessEndpoint<{
    ok: boolean;
    wallet?: TicketWalletSnapshot;
    tasksProgress?: DailyTasksProgress;
    freeTaste?: FreeTasteProgress;
    catalog?: StarsSkuItem[];
    adsMode?: AdsMode;
    partnerTasks?: PartnerTaskItem[];
    sweptAdSilver?: number;
  }>('ticketWallet', {
    action: 'get',
    sweepPendingAd: opts?.sweepPendingAd !== false,
  });

  if (res.source === 'tgcloud' && res.data?.ok && res.data.wallet) {
    const def = buildDefaultWalletState();
    const next: TicketWalletState = {
      wallet: res.data.wallet,
      tasksProgress: res.data.tasksProgress || def.tasksProgress,
      freeTaste: res.data.freeTaste || def.freeTaste,
      catalog:
        Array.isArray(res.data.catalog) && res.data.catalog.length > 0
          ? res.data.catalog
          : def.catalog,
      adsMode: normalizeClientAdsMode(res.data.adsMode),
      partnerTasks: Array.isArray(res.data.partnerTasks) ? res.data.partnerTasks : [],
      sweptAdSilver: res.data.sweptAdSilver || 0,
    };
    writeTicketWalletCache(next);
    return next;
  }

  return readTicketWalletCache();
}

export async function claimDailyTaskTicket(
  taskId: 'solo_round' | 'invite_friend'
): Promise<{ ok: boolean; error?: string; state: TicketWalletState }> {
  const res = await callServerlessEndpoint<{
    ok: boolean;
    error?: string;
    wallet?: TicketWalletSnapshot;
    tasksProgress?: DailyTasksProgress;
    freeTaste?: FreeTasteProgress;
    catalog?: StarsSkuItem[];
    adsMode?: AdsMode;
    partnerTasks?: PartnerTaskItem[];
  }>('ticketWallet', { action: 'claim_daily_task', taskId });

  if (res.source === 'tgcloud') {
    const prev = readTicketWalletCache();
    const next: TicketWalletState = {
      wallet: res.data?.wallet || prev.wallet,
      tasksProgress: res.data?.tasksProgress || prev.tasksProgress,
      freeTaste: res.data?.freeTaste || prev.freeTaste,
      catalog: res.data?.catalog || prev.catalog,
      adsMode: res.data?.adsMode !== undefined ? normalizeClientAdsMode(res.data.adsMode) : prev.adsMode,
      partnerTasks: Array.isArray(res.data?.partnerTasks) ? res.data.partnerTasks : prev.partnerTasks,
    };
    writeTicketWalletCache(next);
    return { ok: Boolean(res.data?.ok), error: res.data?.error || res.error, state: next };
  }

  // Local preview mode fallback
  const prev = readTicketWalletCache();
  if (prev.wallet.dailyTasks[taskId]) {
    return { ok: false, error: 'Already claimed today.', state: prev };
  }
  const next: TicketWalletState = {
    ...prev,
    wallet: {
      ...prev.wallet,
      silverBonus: prev.wallet.silverBonus + 1,
      silverTotal: prev.wallet.silverTotal + 1,
      dailyTasks: { ...prev.wallet.dailyTasks, [taskId]: true },
    },
    tasksProgress: {
      ...prev.tasksProgress,
      [taskId]: { completed: true, claimed: true },
    },
  };
  writeTicketWalletCache(next);
  return { ok: true, state: next };
}

export async function claimPartnerTaskTicket(
  taskId: string
): Promise<{ ok: boolean; error?: string; silverAdded?: number; state: TicketWalletState }> {
  const res = await callServerlessEndpoint<{
    ok: boolean;
    error?: string;
    silverAdded?: number;
    wallet?: TicketWalletSnapshot;
    tasksProgress?: DailyTasksProgress;
    freeTaste?: FreeTasteProgress;
    catalog?: StarsSkuItem[];
    adsMode?: AdsMode;
    partnerTasks?: PartnerTaskItem[];
  }>('ticketWallet', { action: 'claim_partner_task', taskId });

  if (res.source === 'tgcloud') {
    const prev = readTicketWalletCache();
    const next: TicketWalletState = {
      wallet: res.data?.wallet || prev.wallet,
      tasksProgress: res.data?.tasksProgress || prev.tasksProgress,
      freeTaste: res.data?.freeTaste || prev.freeTaste,
      catalog: res.data?.catalog || prev.catalog,
      adsMode: res.data?.adsMode !== undefined ? normalizeClientAdsMode(res.data.adsMode) : prev.adsMode,
      partnerTasks: Array.isArray(res.data?.partnerTasks) ? res.data.partnerTasks : prev.partnerTasks,
    };
    writeTicketWalletCache(next);
    return {
      ok: Boolean(res.data?.ok),
      error: res.data?.error || res.error,
      silverAdded: res.data?.silverAdded,
      state: next,
    };
  }

  return { ok: false, error: 'Open inside Telegram to claim partner rewards.', state: readTicketWalletCache() };
}

export async function claimFreeTasteGoldenTicket(
  milestone: 'streak_5' | 'friends_2'
): Promise<{ ok: boolean; error?: string; state: TicketWalletState }> {
  const res = await callServerlessEndpoint<{
    ok: boolean;
    error?: string;
    wallet?: TicketWalletSnapshot;
    tasksProgress?: DailyTasksProgress;
    freeTaste?: FreeTasteProgress;
    catalog?: StarsSkuItem[];
    adsMode?: AdsMode;
    partnerTasks?: PartnerTaskItem[];
  }>('ticketWallet', { action: 'claim_free_taste', milestone });

  if (res.source === 'tgcloud') {
    const prev = readTicketWalletCache();
    const next: TicketWalletState = {
      wallet: res.data?.wallet || prev.wallet,
      tasksProgress: res.data?.tasksProgress || prev.tasksProgress,
      freeTaste: res.data?.freeTaste || prev.freeTaste,
      catalog: res.data?.catalog || prev.catalog,
      adsMode: res.data?.adsMode !== undefined ? normalizeClientAdsMode(res.data.adsMode) : prev.adsMode,
      partnerTasks: Array.isArray(res.data?.partnerTasks) ? res.data.partnerTasks : prev.partnerTasks,
    };
    writeTicketWalletCache(next);
    return { ok: Boolean(res.data?.ok), error: res.data?.error || res.error, state: next };
  }

  const prev = readTicketWalletCache();
  return { ok: false, error: 'Open inside Telegram to claim milestones.', state: prev };
}

export async function claimVerifiedAdReward(params: {
  rewardType: 'silver_ticket' | 'double_coins';
  matchId?: string;
  testSandbox?: boolean;
}): Promise<{
  ok: boolean;
  error?: string;
  errorCode?: string;
  silverAdded?: number;
  coinsAdded?: number;
  totalCoins?: number;
  state: TicketWalletState;
}> {
  if (!isTelegramServerlessLive()) {
    // Dev preview outside Telegram only when explicit testSandbox is enabled
    const prev = readTicketWalletCache();
    if (!params.testSandbox) {
      return { ok: false, error: 'Rewarded ads run inside Telegram Mini App.', state: prev };
    }
    if (prev.wallet.adsRemainingToday <= 0) {
      return { ok: false, errorCode: 'AD_DAILY_CAP', error: 'Daily ad limit reached (5/5).', state: prev };
    }
    const nextWallet: TicketWalletSnapshot = {
      ...prev.wallet,
      silverBonus: params.rewardType === 'silver_ticket' ? prev.wallet.silverBonus + 1 : prev.wallet.silverBonus,
      silverTotal: params.rewardType === 'silver_ticket' ? prev.wallet.silverTotal + 1 : prev.wallet.silverTotal,
      adsWatchedCount: prev.wallet.adsWatchedCount + 1,
      adsRemainingToday: Math.max(0, prev.wallet.adsRemainingToday - 1),
      lastAdRewardAt: Date.now(),
      adCooldownSecLeft: 180,
      canWatchRewardedAd: false,
    };
    const next = { ...prev, wallet: nextWallet };
    writeTicketWalletCache(next);
    return {
      ok: true,
      silverAdded: params.rewardType === 'silver_ticket' ? 1 : 0,
      coinsAdded: params.rewardType === 'double_coins' ? 10 : 0,
      state: next,
    };
  }

  // Poll up to 3 times over ~3.6s so S2S postback from Adsgram/Monetag has time to land on AdLedgerDO
  let lastErr = 'Waiting for ad confirmation — try again shortly.';
  let lastCode = 'AD_NOT_VERIFIED';

  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, 1200));
    }
    const res = await callServerlessEndpoint<{
      ok: boolean;
      error?: string;
      errorCode?: string;
      retryable?: boolean;
      silverAdded?: number;
      coinsAdded?: number;
      totalCoins?: number;
      adsMode?: AdsMode;
      partnerTasks?: PartnerTaskItem[];
      wallet?: TicketWalletSnapshot;
      tasksProgress?: DailyTasksProgress;
      freeTaste?: FreeTasteProgress;
      catalog?: StarsSkuItem[];
    }>('ticketWallet', {
      action: 'claim_ad_reward',
      rewardType: params.rewardType,
      matchId: params.matchId,
      testSandbox: Boolean(params.testSandbox),
    });

    const prev = readTicketWalletCache();
    const nextState: TicketWalletState = {
      wallet: res.data?.wallet || prev.wallet,
      tasksProgress: res.data?.tasksProgress || prev.tasksProgress,
      freeTaste: res.data?.freeTaste || prev.freeTaste,
      catalog: res.data?.catalog || prev.catalog,
      adsMode: res.data?.adsMode !== undefined ? normalizeClientAdsMode(res.data.adsMode) : prev.adsMode,
      partnerTasks: Array.isArray(res.data?.partnerTasks) ? res.data.partnerTasks : prev.partnerTasks,
    };
    writeTicketWalletCache(nextState);

    if (res.data?.ok) {
      return {
        ok: true,
        silverAdded: res.data.silverAdded,
        coinsAdded: res.data.coinsAdded,
        totalCoins: res.data.totalCoins,
        state: nextState,
      };
    }

    lastErr = res.data?.error || res.error || lastErr;
    lastCode = res.data?.errorCode || res.errorCode || lastCode;
    if (!res.data?.retryable) {
      return { ok: false, error: lastErr, errorCode: lastCode, state: nextState };
    }
  }

  return { ok: false, error: lastErr, errorCode: lastCode, state: readTicketWalletCache() };
}

export async function purchaseStarsSku(
  sku: StarsSkuItem['sku']
): Promise<{
  ok: boolean;
  status: 'paid' | 'cancelled' | 'failed' | 'pending' | 'unsupported';
  error?: string;
  state: TicketWalletState;
}> {
  const before = readTicketWalletCache();
  if (!isTelegramServerlessLive()) {
    return {
      ok: false,
      status: 'unsupported',
      error: 'Telegram Stars checkout is available inside the Telegram Mini App.',
      state: before,
    };
  }

  const inv = await callServerlessEndpoint<{
    ok: boolean;
    invoiceUrl?: string;
    orderId?: string;
    error?: string;
  }>('createStarsInvoice', { sku });

  if (!inv.ok || !inv.data?.ok || !inv.data.invoiceUrl) {
    return {
      ok: false,
      status: 'failed',
      error: inv.data?.error || inv.error || 'Could not start Telegram Stars checkout.',
      state: before,
    };
  }

  const status = await openTelegramInvoice(inv.data.invoiceUrl);
  if (status !== 'paid') {
    return {
      ok: false,
      status,
      error: status === 'cancelled' ? 'Checkout cancelled.' : 'Payment was not completed.',
      state: before,
    };
  }

  // Poll wallet immediately after Telegram returns 'paid' so Golden Tickets / PRO appear with minimal delay
  let latest = before;
  const delays = [150, 400, 600, 800, 1000];
  for (let i = 0; i < delays.length; i += 1) {
    await new Promise((r) => setTimeout(r, delays[i]));
    latest = await fetchTicketWallet({ sweepPendingAd: false });
    if (
      latest.wallet.goldenTickets > before.wallet.goldenTickets ||
      latest.wallet.proExpiresAt > before.wallet.proExpiresAt ||
      sku === 'streak_freeze'
    ) {
      break;
    }
  }

  return { ok: true, status: 'paid', state: latest };
}

/**
 * Tiny match-end Text-Only Coach Wrap-Up (called once on Match Complete, 0 audio bytes).
 */
export async function fetchMatchCoachSummary(params: {
  gameId: 'echo-arena' | 'vox-duel';
  avgScore: number;
  weakestAxis?: string;
  missedWords: string[];
  topErrorCategory?: string | null;
  roundsCount: number;
  isSolo?: boolean;
}): Promise<{ summary: string; drillTip: string } | null> {
  const base = resolveVoxAuditBaseUrl();
  const initData = getTelegramWebApp()?.initData || '';
  if (!base || !initData) return null;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5500);
  try {
    const resp = await fetch(`${base}/match-summary`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Telegram-Init-Data': initData,
      },
      body: JSON.stringify({
        gameId: params.gameId,
        avgScore: Math.round(params.avgScore),
        weakestAxis: params.weakestAxis || '',
        missedWords: params.missedWords.slice(0, 6),
        topErrorCategory: params.topErrorCategory || '',
        roundsCount: params.roundsCount,
        isSolo: Boolean(params.isSolo),
      }),
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as { ok?: boolean; summary?: string; drillTip?: string };
    if (json?.ok && json.summary) {
      return {
        summary: String(json.summary).trim(),
        drillTip: String(json.drillTip || '').trim(),
      };
    }
    return null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}
