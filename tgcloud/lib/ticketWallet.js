// Server-Side Ticket Wallet, Atomic Ledger, Telegram Stars Fulfillment & S2S Ad Claim Bridge
// Zero client trust: every ticket spend, Stars purchase, daily task, Free Taste claim, and
// Rewarded Ad reward is verified server-side and locked with an idempotent PK in economy_ledger.
import { api, db, EndpointError, fetch, kv } from 'sdk';
import { and, eq, gte, or, sql } from 'sdk/db';
import { requireAuthUser } from './profileSync.js';
import { deriveEchoSettleSecret, utcDayKey } from './echoEconomy.js';
import { computeRankTier } from './gameUtils.js';
import {
  COINS_CATALOG,
  COINS_CATALOG_LIST,
  STARS_CATALOG,
  STARS_CATALOG_LIST,
  TICKET_ECONOMY,
  computeFreeTasteProgress,
  countActiveQualifiedFriends,
  evaluateAdEligibility,
  evaluateAutoRefundEligibility,
  evaluateHostTicketDebit,
  evaluateStreakFreezePurchaseGuard,
  getActivePartnerTasks,
  isDoubleCoinsWindowOpen,
  isValidAdModeInput,
  normalizeAdMode,
  normalizePartnerTasks,
  normalizeRoomTier,
  normalizeWalletSnapshot,
  resolveStarsSku,
  signAuditPass,
} from './ticketEconomy.js';
import {
  completedLessons,
  economyLedger,
  gameInvites,
  gameMatchHistory,
  gameProfiles,
  starOrders,
  ticketWallets,
  userFriends,
  users,
} from '../schema.js';

const DEFAULT_AD_LEDGER_BASE_URL = 'https://premium-academic-voice-hub.a7flowdzd.workers.dev';

function safeJson(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export async function resolveAuditSigningSecret(ctx = {}) {
  const runtimeEnv = (ctx && ctx.env) || (typeof process !== 'undefined' && process.env ? process.env : {});
  const directEnv = String(runtimeEnv.AUDIT_SIGNING_SECRET || '').trim();
  if (directEnv) return directEnv;
  const settleEnv = deriveEchoSettleSecret(runtimeEnv);
  if (settleEnv) return settleEnv;
  try {
    const dedicated = await kv.get('config:audit_signing');
    if (dedicated && typeof dedicated === 'object') {
      const s = String(dedicated.secret || dedicated.AUDIT_SIGNING_SECRET || '').trim();
      if (s) return s;
    }
  } catch {
    // ignore kv miss
  }
  try {
    const settleKv = await kv.get('config:echo_settle');
    if (settleKv && typeof settleKv === 'object') {
      const s = String(settleKv.secret || settleKv.ECHO_SETTLE_SECRET || '').trim();
      if (s) return s;
    }
  } catch {
    // ignore kv miss
  }
  return '';
}

export async function resolveAdPostbackConfig(ctx = {}) {
  const runtimeEnv = (ctx && ctx.env) || (typeof process !== 'undefined' && process.env ? process.env : {});
  let workerBaseUrl = String(runtimeEnv.AD_LEDGER_BASE_URL || '').trim().replace(/\/+$/, '');
  let internalSecret = String(runtimeEnv.AD_INTERNAL_SECRET || '').trim();
  let testMode = String(runtimeEnv.ADS_TEST_MODE || '') === '1';
  let adsMode = runtimeEnv.ADS_MODE ? normalizeAdMode(runtimeEnv.ADS_MODE) : 'off';

  try {
    const stored = await kv.get('config:ad_postback');
    if (stored && typeof stored === 'object') {
      if (!workerBaseUrl && typeof stored.workerBaseUrl === 'string') {
        workerBaseUrl = stored.workerBaseUrl.trim().replace(/\/+$/, '');
      }
      if (!internalSecret && typeof stored.internalSecret === 'string') {
        internalSecret = stored.internalSecret.trim();
      }
      if (typeof stored.testMode === 'boolean') {
        testMode = stored.testMode;
      }
      if (typeof stored.adsMode === 'string') {
        adsMode = normalizeAdMode(stored.adsMode);
      }
    }
  } catch {
    // ignore kv unavailable
  }

  if (!workerBaseUrl) workerBaseUrl = DEFAULT_AD_LEDGER_BASE_URL;
  if (!internalSecret) {
    internalSecret = await resolveAuditSigningSecret(ctx);
  }
  return { workerBaseUrl, internalSecret, testMode, adsMode };
}

export async function saveAdPostbackConfig({
  workerBaseUrl,
  internalSecret,
  testMode,
  adsMode,
} = {}) {
  let existing = null;
  try {
    const cur = await kv.get('config:ad_postback');
    if (cur && typeof cur === 'object') existing = cur;
  } catch {
    // ignore kv read miss
  }

  const cleanUrl = String(
    workerBaseUrl || existing?.workerBaseUrl || DEFAULT_AD_LEDGER_BASE_URL
  )
    .trim()
    .replace(/\/+$/, '');
  const cleanSecret = String(internalSecret || existing?.internalSecret || '').trim();
  if (!cleanSecret || cleanSecret.length < 24) {
    throw new Error('AD_INTERNAL_SECRET must be at least 24 characters (pass internalSecret on initial setup)');
  }

  if (adsMode !== undefined && !isValidAdModeInput(adsMode)) {
    throw new Error("adsMode must be one of: 'off' | 'waterfall' | 'adsgram' | 'monetag'");
  }
  const nextAdsMode =
    adsMode !== undefined
      ? normalizeAdMode(adsMode)
      : normalizeAdMode(existing?.adsMode || 'off');
  const nextTestMode =
    typeof testMode === 'boolean' ? testMode : Boolean(existing?.testMode);

  const payload = {
    workerBaseUrl: cleanUrl,
    internalSecret: cleanSecret,
    testMode: nextTestMode,
    adsMode: nextAdsMode,
    updatedAt: Date.now(),
  };
  await kv.set('config:ad_postback', payload);
  return {
    ok: true,
    workerBaseUrl: cleanUrl,
    secretConfigured: true,
    testMode: payload.testMode,
    adsMode: payload.adsMode,
    updatedAt: payload.updatedAt,
  };
}

export async function resolvePartnerTasksConfig() {
  try {
    const stored = await kv.get('config:partner_tasks');
    const rawList = Array.isArray(stored)
      ? stored
      : stored && typeof stored === 'object' && Array.isArray(stored.tasks)
      ? stored.tasks
      : [];
    return getActivePartnerTasks(rawList);
  } catch {
    return [];
  }
}

export async function savePartnerTasksConfig({ tasks = [] } = {}) {
  if (!Array.isArray(tasks)) {
    throw new Error('tasks must be an array of { id, title, subtitle, url, rewardSilver, enabled }');
  }
  const normalized = normalizePartnerTasks(tasks);
  await kv.set('config:partner_tasks', {
    tasks: normalized,
    updatedAt: Date.now(),
  });
  return {
    ok: true,
    totalCount: normalized.length,
    activeCount: normalized.filter((t) => t.enabled).length,
    tasks: normalized,
  };
}

export async function listPartnerTasksWithStatus(dbClient, userId, activeTasksOverride = null) {
  const active = Array.isArray(activeTasksOverride)
    ? activeTasksOverride
    : await resolvePartnerTasksConfig();
  if (active.length === 0) return [];
  const uid = Number(userId);
  const rows = await dbClient
    .select()
    .from(economyLedger)
    .where(and(eq(economyLedger.userId, uid), eq(economyLedger.kind, 'partner_task')))
    .all()
    .catch(() => []);
  const claimedSet = new Set((rows || []).map((r) => String(r.txId || '')));
  return active.map((t) => ({
    id: t.id,
    title: t.title,
    subtitle: t.subtitle,
    url: t.url,
    rewardSilver: t.rewardSilver,
    claimed: claimedSet.has(`partner_task:${t.id}:${uid}`),
  }));
}

export async function claimPartnerTaskReward(dbClient, userId, taskIdRaw, nowMs = Date.now()) {
  const uid = Number(userId);
  const cleanId = String(taskIdRaw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 40);
  if (!cleanId) {
    throw new EndpointError('Unknown partner task.', { code: 'INVALID_PARTNER_TASK' });
  }
  const active = await resolvePartnerTasksConfig();
  const task = active.find((t) => t.id === cleanId);
  if (!task) {
    return {
      ok: false,
      errorCode: 'PARTNER_TASK_UNAVAILABLE',
      error: 'This partner task is no longer active.',
      wallet: (await ensureTicketWalletRow(dbClient, uid, nowMs)).snap,
      partnerTasks: await listPartnerTasksWithStatus(dbClient, uid, active),
    };
  }

  const txId = `partner_task:${task.id}:${uid}`;
  const isNew = await claimLedgerKeyOnce(dbClient, {
    txId,
    userId: uid,
    kind: 'partner_task',
    silverDelta: task.rewardSilver,
    meta: { taskId: task.id, title: task.title },
    createdAt: nowMs,
  });

  if (!isNew) {
    const fresh = await ensureTicketWalletRow(dbClient, uid, nowMs);
    return {
      ok: false,
      errorCode: 'PARTNER_TASK_CLAIMED',
      error: 'Reward already claimed.',
      wallet: fresh.snap,
      partnerTasks: await listPartnerTasksWithStatus(dbClient, uid, active),
    };
  }

  const { snap } = await ensureTicketWalletRow(dbClient, uid, nowMs);
  const nextSilverBonus = Math.min(TICKET_ECONOMY.MAX_SILVER_BONUS, snap.silverBonus + task.rewardSilver);
  await dbClient
    .update(ticketWallets)
    .set({
      silverBonus: nextSilverBonus,
      updatedAt: nowMs,
    })
    .where(eq(ticketWallets.userId, uid))
    .run();

  const fresh = await ensureTicketWalletRow(dbClient, uid, nowMs);
  return {
    ok: true,
    taskId: task.id,
    silverAdded: task.rewardSilver,
    wallet: fresh.snap,
    partnerTasks: await listPartnerTasksWithStatus(dbClient, uid, active),
  };
}

function affectedRowCount(res) {
  if (res && typeof res.rowsAffected === 'number') return res.rowsAffected;
  if (res && typeof res.changes === 'number') return res.changes;
  return null;
}

async function ensureGameProfileRow(dbClient, uid, nowMs = Date.now()) {
  const id = Number(uid);
  await dbClient
    .insert(gameProfiles)
    .values({ userId: id, updatedAt: nowMs })
    .onConflictDoNothing({ target: gameProfiles.userId })
    .run();
}

async function getUserCoinsAndFreezes(dbClient, uid) {
  const id = Number(uid);
  const [gp, u] = await Promise.all([
    dbClient.select().from(gameProfiles).where(eq(gameProfiles.userId, id)).get().catch(() => null),
    dbClient.select().from(users).where(eq(users.telegramId, id)).get().catch(() => null),
  ]);
  return {
    coinsBalance: Math.max(0, Number(gp?.tokens || 0)),
    streakFreezes: Math.max(0, Number(u?.streakFreezes || 0)),
  };
}

async function computeProDailyUsage(dbClient, uid, nowMs = Date.now()) {
  const id = Number(uid);
  const d = new Date(nowMs);
  const todayStartUtc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const rows = await dbClient
    .select()
    .from(economyLedger)
    .where(and(eq(economyLedger.userId, id), gte(economyLedger.createdAt, todayStartUtc)))
    .all()
    .catch(() => []);
  let proDailyGoldUsed = 0;
  let proDailySilverUsed = 0;
  for (const r of rows || []) {
    if (r.kind === 'pro_daily_gold') proDailyGoldUsed += 1;
    else if (r.kind === 'pro_daily_silver') proDailySilverUsed += 1;
  }
  return { proDailyGoldUsed, proDailySilverUsed };
}

export async function ensureTicketWalletRow(dbClient, userId, nowMs = Date.now()) {
  const uid = Number(userId);
  const today = utcDayKey(nowMs);
  let row = await dbClient
    .select()
    .from(ticketWallets)
    .where(eq(ticketWallets.userId, uid))
    .get();

  if (!row) {
    await dbClient
      .insert(ticketWallets)
      .values({
        userId: uid,
        silverFreeDaily: TICKET_ECONOMY.DAILY_SILVER_REFILL,
        silverBonus: 0,
        silverRefillDate: today,
        goldenTickets: 0,
        proExpiresAt: 0,
        guestJoinsDate: today,
        guestJoinsCount: 0,
        adsWatchedDate: today,
        adsWatchedCount: 0,
        lastAdRewardAt: 0,
        dailyTasksDate: today,
        dailyTasksJson: '{}',
        tasteMilestonesJson: '{"streakClaimedCycle":0,"friendsClaimedCycle":0}',
        updatedAt: nowMs,
      })
      .onConflictDoNothing({ target: ticketWallets.userId })
      .run();
    row = await dbClient
      .select()
      .from(ticketWallets)
      .where(eq(ticketWallets.userId, uid))
      .get();
  }

  const snap = normalizeWalletSnapshot(row, nowMs);
  if (snap.needsWrite) {
    await dbClient
      .update(ticketWallets)
      .set({
        silverFreeDaily: snap.silverFreeDaily,
        silverRefillDate: snap.today,
        guestJoinsDate: snap.today,
        guestJoinsCount: snap.guestJoinsCount,
        adsWatchedDate: snap.today,
        adsWatchedCount: snap.adsWatchedCount,
        dailyTasksDate: snap.today,
        dailyTasksJson: JSON.stringify(snap.dailyTasks),
        updatedAt: nowMs,
      })
      .where(eq(ticketWallets.userId, uid))
      .run();
    row = await dbClient
      .select()
      .from(ticketWallets)
      .where(eq(ticketWallets.userId, uid))
      .get();
  }

  const proUsage =
    Number(row?.proExpiresAt || 0) > nowMs
      ? await computeProDailyUsage(dbClient, uid, nowMs)
      : { proDailyGoldUsed: 0, proDailySilverUsed: 0 };

  return {
    row,
    snap: normalizeWalletSnapshot({ ...row, ...proUsage }, nowMs),
  };
}

/**
 * Atomic idempotency barrier backed by economy_ledger PRIMARY KEY (tx_id).
 * Returns true ONLY for the very first caller that claims txId.
 */
async function claimLedgerKeyOnce(dbClient, entry) {
  const res = await dbClient
    .insert(economyLedger)
    .values({
      txId: String(entry.txId).slice(0, 128),
      userId: Number(entry.userId),
      kind: String(entry.kind || 'unknown').slice(0, 40),
      silverDelta: Math.round(Number(entry.silverDelta || 0)),
      goldenDelta: Math.round(Number(entry.goldenDelta || 0)),
      coinsDelta: Math.round(Number(entry.coinsDelta || 0)),
      starsAmount: Math.round(Number(entry.starsAmount || 0)),
      metaJson: JSON.stringify(entry.meta || {}),
      createdAt: Number(entry.createdAt || Date.now()),
    })
    .onConflictDoNothing({ target: economyLedger.txId })
    .run();

  if (res && typeof res.rowsAffected === 'number') {
    return res.rowsAffected > 0;
  }
  const row = await dbClient
    .select()
    .from(economyLedger)
    .where(eq(economyLedger.txId, String(entry.txId).slice(0, 128)))
    .get();
  return Boolean(row && Number(row.createdAt) === Number(entry.createdAt));
}

export async function computeUserProgressExtras(dbClient, userId, nowMs = Date.now()) {
  const uid = Number(userId);
  const todayStart = Date.UTC(
    new Date(nowMs).getUTCFullYear(),
    new Date(nowMs).getUTCMonth(),
    new Date(nowMs).getUTCDate()
  );

  const [userRow, friendRows, todayLessons, todayMatches, todayInvites] = await Promise.all([
    dbClient.select().from(users).where(eq(users.telegramId, uid)).get(),
    dbClient
      .select()
      .from(userFriends)
      .where(or(eq(userFriends.userId, uid), eq(userFriends.friendId, uid)))
      .all(),
    dbClient
      .select()
      .from(completedLessons)
      .where(and(eq(completedLessons.telegramId, uid), gte(completedLessons.updatedAt, todayStart)))
      .all(),
    dbClient
      .select()
      .from(gameMatchHistory)
      .where(and(eq(gameMatchHistory.player1Id, uid), gte(gameMatchHistory.settledAt, todayStart)))
      .all(),
    dbClient
      .select()
      .from(gameInvites)
      .where(and(eq(gameInvites.hostUserId, uid), gte(gameInvites.createdAt, todayStart)))
      .all(),
  ]);

  const soloCompletedToday =
    (todayLessons || []).length > 0 ||
    (todayMatches || []).some((m) => Number(m.player2Id || 0) === 0);
  const invitedOrPlayedFriendToday =
    (todayInvites || []).length > 0 ||
    (todayMatches || []).some((m) => Number(m.player2Id || 0) > 0) ||
    (friendRows || []).some((f) => Number(f.createdAt || 0) >= todayStart || Number(f.lastPlayedAt || 0) >= todayStart);

  // Anti-farming (v41.1): count ONLY friends who completed >=1 actual round/match/lesson
  const uniqueFriendPairs = [];
  const seenFriendIds = new Set();
  for (const f of friendRows || []) {
    const otherId = Number(f.userId) === uid ? Number(f.friendId) : Number(f.userId);
    if (otherId > 0 && otherId !== uid && !seenFriendIds.has(otherId)) {
      seenFriendIds.add(otherId);
      uniqueFriendPairs.push({ otherId, friendMatchesPlayed: Number(f.matchesPlayed || 0) });
      if (uniqueFriendPairs.length >= 60) break;
    }
  }
  const friendActivities = await Promise.all(
    uniqueFriendPairs.map(async ({ otherId, friendMatchesPlayed }) => {
      if (friendMatchesPlayed >= 1) {
        return { friendMatchesPlayed };
      }
      const [gp, oneLesson] = await Promise.all([
        dbClient.select().from(gameProfiles).where(eq(gameProfiles.userId, otherId)).get().catch(() => null),
        dbClient
          .select()
          .from(completedLessons)
          .where(eq(completedLessons.telegramId, otherId))
          .get()
          .catch(() => null),
      ]);
      return {
        friendMatchesPlayed,
        roundsPlayed: Number(gp?.roundsPlayed || 0),
        matchesPlayed: Number(gp?.matchesPlayed || 0),
        soloSessions: Number(gp?.soloSessions || 0),
        wins: Number(gp?.wins || 0),
        losses: Number(gp?.losses || 0),
        draws: Number(gp?.draws || 0),
        lessonsCompleted: oneLesson ? 1 : 0,
      };
    })
  );
  const activeFriendsCount = countActiveQualifiedFriends(friendActivities);

  return {
    streakDays: Math.max(0, Number(userRow?.streakDays || 0)),
    friendsCount: activeFriendsCount,
    totalFriendsCount: (friendRows || []).length,
    soloCompletedToday,
    invitedOrPlayedFriendToday,
  };
}

export async function debitHostTicketForMatchStart(
  dbClient,
  { hostUserId, roomCode, gameId, roomTier, matchSeq, participantUserIds = [], maxRounds = 3 },
  ctx = {},
  nowMs = Date.now()
) {
  const { snap } = await ensureTicketWalletRow(dbClient, hostUserId, nowMs);
  const decision = evaluateHostTicketDebit(snap, roomTier);
  if (!decision.ok) {
    return { ok: false, errorCode: decision.errorCode, error: decision.error, wallet: snap };
  }

  const txId = `room_debit:${String(roomCode).toUpperCase()}:${Number(matchSeq || 1)}`;
  const ledgerKind = decision.proDailyKind || 'room_debit';
  const isNew = await claimLedgerKeyOnce(dbClient, {
    txId,
    userId: hostUserId,
    kind: ledgerKind,
    silverDelta: decision.silverFreeDelta + decision.silverBonusDelta,
    goldenDelta: decision.goldenDelta,
    meta: {
      roomCode,
      gameId,
      roomTier: decision.effectiveTier,
      usedPro: Boolean(decision.usedPro),
      proDailyKind: decision.proDailyKind || undefined,
    },
    createdAt: nowMs,
  });

  if (isNew && !decision.usedPro) {
    const nextSilverFree = Math.max(0, snap.silverFreeDaily + decision.silverFreeDelta);
    const nextSilverBonus = Math.max(0, snap.silverBonus + decision.silverBonusDelta);
    const nextGolden = Math.max(0, snap.goldenTickets + decision.goldenDelta);
    await dbClient
      .update(ticketWallets)
      .set({
        silverFreeDaily: nextSilverFree,
        silverBonus: nextSilverBonus,
        goldenTickets: nextGolden,
        updatedAt: nowMs,
      })
      .where(eq(ticketWallets.userId, Number(hostUserId)))
      .run();
  }

  const secret = await resolveAuditSigningSecret(ctx);
  const auditPass = signAuditPass(
    {
      roomCode,
      gameId,
      tier: decision.effectiveTier,
      maxRounds,
      hostUserId: String(hostUserId),
      allowedUsers: Array.from(new Set([String(hostUserId), ...participantUserIds.map(String)])),
      exp: nowMs + TICKET_ECONOMY.AUDIT_PASS_TTL_MS,
    },
    secret
  );

  const after = await ensureTicketWalletRow(dbClient, hostUserId, nowMs);
  return {
    ok: true,
    effectiveTier: decision.effectiveTier,
    debited: isNew && !decision.usedPro,
    usedPro: decision.usedPro,
    ticketDebit: {
      debited: Boolean(isNew && !decision.usedPro),
      usedPro: Boolean(decision.usedPro),
      tier: decision.effectiveTier,
      hostUserId: String(hostUserId),
      silverFreeDelta: decision.silverFreeDelta,
      silverBonusDelta: decision.silverBonusDelta,
      goldenDelta: decision.goldenDelta,
      matchSeq: Number(matchSeq || 1),
      debitedAt: nowMs,
    },
    auditPass,
    wallet: after.snap,
  };
}

async function fetchEchoRoomGradedRounds(roomCode, ctx = {}) {
  const cfg = await resolveAdPostbackConfig(ctx);
  if (!cfg.workerBaseUrl || !cfg.internalSecret) return null;
  try {
    const resp = await fetch(
      `${cfg.workerBaseUrl}/echo-internal-status?room=${encodeURIComponent(String(roomCode).toUpperCase())}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${cfg.internalSecret}`,
        },
      }
    );
    if (!resp.ok) return null;
    const json = await resp.json();
    if (json && json.ok) {
      return Math.max(0, Number(json.gradedRounds || 0));
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Atomic Idempotent Auto-Refund Guard (v41.1):
 * Automatically returns the Host's debited Silver or Golden ticket (tx_id = refund_<roomCode>)
 * if a paid multiplayer room closes/expires/fails with 0 graded rounds.
 */
export async function refundHostTicketIfZeroRounds(
  dbClient,
  { roomRow, participants = [], reason = 'room_closed' },
  ctx = {},
  nowMs = Date.now()
) {
  if (!roomRow) return { refunded: false, reason: 'missing_room' };
  const code = String(roomRow.roomCode || '').trim().toUpperCase();
  const cfg = safeJson(roomRow.configJson, {});
  const ticketDebit = cfg?.ticketDebit || null;
  if (!code || !ticketDebit || !ticketDebit.debited || ticketDebit.usedPro) {
    return { refunded: false, reason: 'no_ticket_debited' };
  }

  const hostUid = Number(ticketDebit.hostUserId || roomRow.hostUserId || 0);
  if (!hostUid) return { refunded: false, reason: 'missing_host' };

  const matchStartedAt = Number(cfg.matchStartedAt || ticketDebit.debitedAt || roomRow.createdAt || 0);
  const recentMatches = await dbClient
    .select()
    .from(gameMatchHistory)
    .where(
      and(
        or(eq(gameMatchHistory.player1Id, hostUid), eq(gameMatchHistory.player2Id, hostUid)),
        gte(gameMatchHistory.settledAt, Math.max(0, matchStartedAt - 60_000))
      )
    )
    .all()
    .catch(() => []);

  const hasSettledMatch = (recentMatches || []).some((m) => {
    const rc = String(m.roomCode || '').toUpperCase();
    const mid = String(m.matchId || '');
    return (
      rc === code ||
      rc.startsWith(`ECHO:${code}-`) ||
      mid.toUpperCase().startsWith(`ECHO:${code}-`)
    );
  });

  let echoGradedRounds = 0;
  if (roomRow.gameId === 'echo-arena' && !hasSettledMatch) {
    const workerGraded = await fetchEchoRoomGradedRounds(code, ctx);
    if (workerGraded !== null) {
      echoGradedRounds = workerGraded;
    } else if (matchStartedAt > 0 && nowMs - matchStartedAt > 90_000) {
      // Conservative anti-exploit fallback if DO status is unreachable long after start
      return { refunded: false, reason: 'echo_status_unreachable' };
    }
  }

  const matchState = safeJson(roomRow.matchStateJson, null);
  const elig = evaluateAutoRefundEligibility({
    ticketDebit,
    hasSettledMatch,
    participants,
    matchState,
    echoGradedRounds,
  });

  if (!elig.eligible) {
    return { refunded: false, reason: elig.reason };
  }

  const refundTxId = `refund_${code}`;
  const silverAdd = elig.silverFreeRestore + elig.silverBonusRestore;
  const goldAdd = elig.goldenRestore;
  const isNew = await claimLedgerKeyOnce(dbClient, {
    txId: refundTxId,
    userId: hostUid,
    kind: 'room_auto_refund',
    silverDelta: silverAdd,
    goldenDelta: goldAdd,
    meta: { roomCode: code, gameId: roomRow.gameId, tier: elig.tier, reason },
    createdAt: nowMs,
  });

  if (!isNew) {
    const fresh = await ensureTicketWalletRow(dbClient, hostUid, nowMs);
    return { refunded: false, alreadyRefunded: true, reason: 'already_refunded', wallet: fresh.snap };
  }

  const { snap } = await ensureTicketWalletRow(dbClient, hostUid, nowMs);
  const nextSilverFree = Math.min(
    TICKET_ECONOMY.DAILY_SILVER_REFILL,
    snap.silverFreeDaily + elig.silverFreeRestore
  );
  const overflowFree = Math.max(
    0,
    snap.silverFreeDaily + elig.silverFreeRestore - TICKET_ECONOMY.DAILY_SILVER_REFILL
  );
  const nextSilverBonus = Math.min(
    TICKET_ECONOMY.MAX_SILVER_BONUS,
    snap.silverBonus + elig.silverBonusRestore + overflowFree
  );
  const nextGolden = snap.goldenTickets + goldAdd;

  await dbClient
    .update(ticketWallets)
    .set({
      silverFreeDaily: nextSilverFree,
      silverBonus: nextSilverBonus,
      goldenTickets: nextGolden,
      updatedAt: nowMs,
    })
    .where(eq(ticketWallets.userId, hostUid))
    .run();

  const after = await ensureTicketWalletRow(dbClient, hostUid, nowMs);
  return {
    refunded: true,
    tier: elig.tier,
    txId: refundTxId,
    message: 'Ticket refunded — match did not start.',
    wallet: after.snap,
  };
}

export async function mintSoloAuditPass(
  dbClient,
  { userId, roomCode, gameId, maxRounds = 3 },
  ctx = {},
  nowMs = Date.now()
) {
  const { snap } = await ensureTicketWalletRow(dbClient, userId, nowMs);
  const effectiveTier = snap.isPro ? 'gold' : 'silver';
  const cappedRounds = effectiveTier === 'gold' ? Math.min(6, Math.max(1, maxRounds)) : Math.min(3, Math.max(1, maxRounds));
  const secret = await resolveAuditSigningSecret(ctx);
  const auditPass = signAuditPass(
    {
      roomCode,
      gameId,
      tier: effectiveTier,
      maxRounds: cappedRounds,
      hostUserId: String(userId),
      allowedUsers: [String(userId)],
      exp: nowMs + TICKET_ECONOMY.AUDIT_PASS_TTL_MS,
    },
    secret
  );
  return { effectiveTier, auditPass, wallet: snap };
}

/**
 * Enforces the viral Guest-Free Anti-Bot Cap: Guests enter ANY Silver or Golden room FREE
 * up to 10 free guest joins/day (unlimited for Academic PRO).
 */
export async function checkAndRecordGuestFreeJoin(dbClient, guestUserId, roomCode, nowMs = Date.now()) {
  const { snap } = await ensureTicketWalletRow(dbClient, guestUserId, nowMs);
  if (snap.isPro) {
    return { ok: true, remaining: TICKET_ECONOMY.DAILY_GUEST_FREE_CAP };
  }
  if (snap.guestJoinsCount >= TICKET_ECONOMY.DAILY_GUEST_FREE_CAP) {
    return {
      ok: false,
      errorCode: 'GUEST_DAILY_CAP',
      error: `Daily free guest limit reached (${TICKET_ECONOMY.DAILY_GUEST_FREE_CAP}/${TICKET_ECONOMY.DAILY_GUEST_FREE_CAP}). Open your own room or try again tomorrow.`,
    };
  }
  const joinKey = `guest_join:${snap.today}:${String(roomCode).toUpperCase()}:${guestUserId}`;
  const isNew = await claimLedgerKeyOnce(dbClient, {
    txId: joinKey,
    userId: guestUserId,
    kind: 'guest_join',
    meta: { roomCode },
    createdAt: nowMs,
  });
  if (isNew) {
    await dbClient
      .update(ticketWallets)
      .set({
        guestJoinsDate: snap.today,
        guestJoinsCount: snap.guestJoinsCount + 1,
        updatedAt: nowMs,
      })
      .where(eq(ticketWallets.userId, Number(guestUserId)))
      .run();
  }
  return {
    ok: true,
    remaining: Math.max(0, TICKET_ECONOMY.DAILY_GUEST_FREE_CAP - (snap.guestJoinsCount + (isNew ? 1 : 0))),
  };
}

// ============================================================================
// ZERO-TRUST S2S AD REWARD CONSUMPTION (Calls Cloudflare Worker AdLedgerDO)
// ============================================================================

async function consumeVerifiedS2sAdFromWorker(userId, ctx = {}, opts = {}) {
  const cfg = await resolveAdPostbackConfig(ctx);
  if (!cfg.workerBaseUrl || !cfg.internalSecret) {
    return { ok: false, claimed: false, reason: 'ad_postback_unconfigured' };
  }
  try {
    const resp = await fetch(`${cfg.workerBaseUrl}/ads/consume-claim`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.internalSecret}`,
      },
      body: JSON.stringify({
        userId: String(userId),
        maxAgeMs: 10 * 60 * 1000,
        allowTestSandbox: Boolean(opts.testSandbox && cfg.testMode),
      }),
    });
    if (!resp.ok) {
      return { ok: false, claimed: false, reason: `worker_http_${resp.status}` };
    }
    const json = await resp.json();
    if (json && json.ok && json.claimed && json.txId) {
      return {
        ok: true,
        claimed: true,
        txId: String(json.txId),
        provider: String(json.provider || 'adsgram'),
        rewardHint: String(json.rewardType || ''),
        verifiedAt: Number(json.verifiedAt || Date.now()),
      };
    }
    return { ok: true, claimed: false, reason: 'no_pending_s2s_postback' };
  } catch (err) {
    return { ok: false, claimed: false, reason: err instanceof Error ? err.message : 'network_error' };
  }
}

export async function claimVerifiedAdReward(
  dbClient,
  userId,
  { rewardType = 'silver_ticket', matchId = '', testSandbox = false } = {},
  ctx = {},
  nowMs = Date.now()
) {
  const uid = Number(userId);
  const { snap } = await ensureTicketWalletRow(dbClient, uid, nowMs);

  const adCfg = await resolveAdPostbackConfig(ctx);
  if (adCfg.adsMode === 'off' && !(testSandbox && adCfg.testMode)) {
    return {
      ok: false,
      errorCode: 'ADS_DISABLED',
      error: 'Rewarded ads are currently turned off.',
      wallet: snap,
    };
  }

  const elig = evaluateAdEligibility(snap, nowMs);
  if (!elig.ok) {
    return { ok: false, errorCode: elig.errorCode, error: elig.error, wallet: snap };
  }

  const normalizedReward = rewardType === 'double_coins' ? 'double_coins' : 'silver_ticket';
  let doubleTargetCoins = 0;
  let doubleTargetSp = 0;
  let cleanMatchId = '';

  if (normalizedReward === 'double_coins') {
    cleanMatchId = String(matchId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    if (!cleanMatchId) {
      return { ok: false, errorCode: 'MISSING_MATCH_ID', error: 'Missing match reference.', wallet: snap };
    }
    // Preserve EchoArena scoped lookup first, then support VoxDuel PvP/solo matchId (player1 OR player2!)
    const scopedEchoId = `echo:${cleanMatchId}:${uid}`;
    let matchRow = await dbClient
      .select()
      .from(gameMatchHistory)
      .where(eq(gameMatchHistory.matchId, scopedEchoId))
      .get();
    let isEchoRow = Boolean(matchRow);
    if (!matchRow) {
      matchRow = await dbClient
        .select()
        .from(gameMatchHistory)
        .where(eq(gameMatchHistory.matchId, cleanMatchId))
        .get();
    }
    const isP1 = Boolean(matchRow && Number(matchRow.player1Id) === uid);
    const isP2 = Boolean(matchRow && Number(matchRow.player2Id) === uid);
    const ownCoins = matchRow
      ? Math.max(0, Number(isP1 ? matchRow.p1TokensAwarded : isP2 ? matchRow.p2TokensAwarded : 0))
      : 0;
    const ownSp = matchRow && !isEchoRow
      ? Math.max(0, Number(isP1 ? matchRow.p1XpAwarded : isP2 ? matchRow.p2XpAwarded : 0))
      : 0;
    if (!matchRow || (!isP1 && !isP2) || (ownCoins <= 0 && ownSp <= 0)) {
      return {
        ok: false,
        errorCode: 'MATCH_NOT_ELIGIBLE',
        error: 'This match is not eligible for 2x rewards.',
        wallet: snap,
      };
    }
    if (!isDoubleCoinsWindowOpen(matchRow.settledAt, nowMs)) {
      return {
        ok: false,
        errorCode: 'DOUBLE_COINS_EXPIRED',
        error: '2x Match Rewards offer expired (10-minute window after match end).',
        wallet: snap,
      };
    }
    const doubleLockKey = `double_coins_${cleanMatchId}_${uid}`;
    const alreadyDoubled = await dbClient
      .select()
      .from(economyLedger)
      .where(
        or(
          eq(economyLedger.txId, doubleLockKey),
          eq(economyLedger.txId, `ad_2x:${cleanMatchId}:${uid}`)
        )
      )
      .get();
    if (alreadyDoubled) {
      return {
        ok: false,
        errorCode: 'ALREADY_DOUBLED',
        error: 'Match rewards were already doubled.',
        wallet: snap,
      };
    }
    const utcDayStartMs = Date.parse(`${snap.today}T00:00:00.000Z`);
    const todayDoubles = await dbClient
      .select()
      .from(economyLedger)
      .where(
        and(
          eq(economyLedger.userId, uid),
          eq(economyLedger.kind, 'ad_2x_coins'),
          gte(economyLedger.createdAt, utcDayStartMs)
        )
      )
      .all()
      .catch(() => []);
    if ((todayDoubles || []).length >= (TICKET_ECONOMY.DAILY_DOUBLE_REWARDS_CAP || 4)) {
      return {
        ok: false,
        errorCode: 'DOUBLE_DAILY_CAP',
        error: 'Daily 2x rewards limit reached (4/day).',
        wallet: snap,
      };
    }
    doubleTargetCoins = Math.min(50, ownCoins);
    doubleTargetSp = Math.min(150, ownSp);
  }

  // Strictly ask Cloudflare Worker AdLedgerDO whether a real S2S postback arrived for this user
  const s2s = await consumeVerifiedS2sAdFromWorker(uid, ctx, { testSandbox });
  if (!s2s.ok || !s2s.claimed || !s2s.txId) {
    return {
      ok: false,
      errorCode: 'AD_NOT_VERIFIED',
      error: 'Waiting for ad confirmation — try again in a moment.',
      retryable: true,
      wallet: snap,
    };
  }

  const ledgerTxId = `ad:${s2s.provider}:${s2s.txId}`;
  const claimedAd = await claimLedgerKeyOnce(dbClient, {
    txId: ledgerTxId,
    userId: uid,
    kind: normalizedReward === 'double_coins' ? 'ad_2x_coins' : 'ad_silver',
    silverDelta: normalizedReward === 'silver_ticket' ? 1 : 0,
    coinsDelta: normalizedReward === 'double_coins' ? doubleTargetCoins : 0,
    meta: { provider: s2s.provider, matchId: cleanMatchId || undefined },
    createdAt: nowMs,
  });

  if (!claimedAd) {
    const fresh = await ensureTicketWalletRow(dbClient, uid, nowMs);
    return { ok: true, alreadyClaimed: true, wallet: fresh.snap };
  }

  if (normalizedReward === 'double_coins') {
    const matchGuard = await claimLedgerKeyOnce(dbClient, {
      txId: `double_coins_${cleanMatchId}_${uid}`,
      userId: uid,
      kind: 'ad_2x_coins_lock',
      coinsDelta: 0,
      meta: { sourceTx: ledgerTxId },
      createdAt: nowMs,
    });
    if (matchGuard) {
      const currentProfile = await dbClient
        .select()
        .from(gameProfiles)
        .where(eq(gameProfiles.userId, uid))
        .get();
      const nextSpTotal = Number(currentProfile?.arcadeXp || 0) + doubleTargetSp;
      await dbClient
        .update(gameProfiles)
        .set({
          tokens: sql`${gameProfiles.tokens} + ${doubleTargetCoins}`,
          arcadeXp: sql`${gameProfiles.arcadeXp} + ${doubleTargetSp}`,
          rankTier: computeRankTier(nextSpTotal),
          updatedAt: nowMs,
        })
        .where(eq(gameProfiles.userId, uid))
        .run();
    }
    await dbClient
      .update(ticketWallets)
      .set({
        adsWatchedDate: snap.today,
        adsWatchedCount: snap.adsWatchedCount + 1,
        lastAdRewardAt: nowMs,
        updatedAt: nowMs,
      })
      .where(eq(ticketWallets.userId, uid))
      .run();

    const [freshWallet, freshProfile] = await Promise.all([
      ensureTicketWalletRow(dbClient, uid, nowMs),
      dbClient.select().from(gameProfiles).where(eq(gameProfiles.userId, uid)).get(),
    ]);
    const finalSp = Number(freshProfile?.arcadeXp || 0);
    return {
      ok: true,
      rewardType: 'double_coins',
      coinsAdded: doubleTargetCoins,
      seasonPtsAdded: doubleTargetSp,
      totalCoins: Number(freshProfile?.tokens || 0),
      totalSeasonPts: finalSp,
      rankTier: computeRankTier(finalSp),
      provider: s2s.provider,
      wallet: freshWallet.snap,
    };
  }

  // Standard +1 Silver Ticket grant
  const nextSilverBonus = Math.min(TICKET_ECONOMY.MAX_SILVER_BONUS, snap.silverBonus + 1);
  await dbClient
    .update(ticketWallets)
    .set({
      silverBonus: nextSilverBonus,
      adsWatchedDate: snap.today,
      adsWatchedCount: snap.adsWatchedCount + 1,
      lastAdRewardAt: nowMs,
      updatedAt: nowMs,
    })
    .where(eq(ticketWallets.userId, uid))
    .run();

  const fresh = await ensureTicketWalletRow(dbClient, uid, nowMs);
  return {
    ok: true,
    rewardType: 'silver_ticket',
    silverAdded: 1,
    provider: s2s.provider,
    wallet: fresh.snap,
  };
}

// ============================================================================
// DAILY NON-AD TASKS (+1 SILVER) & FREE TASTE LOOP (+1 GOLDEN)
// ============================================================================

export async function claimDailyTaskReward(dbClient, userId, taskId, nowMs = Date.now()) {
  const uid = Number(userId);
  const cleanTask = taskId === 'invite_friend' ? 'invite_friend' : taskId === 'solo_round' ? 'solo_round' : '';
  if (!cleanTask) {
    throw new EndpointError('Unknown daily task.', { code: 'INVALID_TASK' });
  }
  const { snap } = await ensureTicketWalletRow(dbClient, uid, nowMs);
  if (snap.dailyTasks[cleanTask]) {
    return { ok: false, errorCode: 'TASK_ALREADY_CLAIMED', error: 'Already claimed today.', wallet: snap };
  }

  const extras = await computeUserProgressExtras(dbClient, uid, nowMs);
  const eligible =
    cleanTask === 'solo_round' ? extras.soloCompletedToday : extras.invitedOrPlayedFriendToday;
  if (!eligible) {
    return {
      ok: false,
      errorCode: 'TASK_NOT_COMPLETED',
      error:
        cleanTask === 'solo_round'
          ? 'Complete a Solo round or lesson today to claim +1 Silver Ticket.'
          : 'Invite a friend or play a match with a friend today to claim +1 Silver Ticket.',
      wallet: snap,
    };
  }

  const txId = `task:${snap.today}:${cleanTask}:${uid}`;
  const isNew = await claimLedgerKeyOnce(dbClient, {
    txId,
    userId: uid,
    kind: 'daily_task',
    silverDelta: 1,
    meta: { taskId: cleanTask },
    createdAt: nowMs,
  });

  if (isNew) {
    const nextTasks = { ...snap.dailyTasks, [cleanTask]: true };
    await dbClient
      .update(ticketWallets)
      .set({
        silverBonus: Math.min(TICKET_ECONOMY.MAX_SILVER_BONUS, snap.silverBonus + 1),
        dailyTasksDate: snap.today,
        dailyTasksJson: JSON.stringify(nextTasks),
        updatedAt: nowMs,
      })
      .where(eq(ticketWallets.userId, uid))
      .run();
  }

  const fresh = await ensureTicketWalletRow(dbClient, uid, nowMs);
  return { ok: true, taskId: cleanTask, silverAdded: isNew ? 1 : 0, wallet: fresh.snap };
}

export async function claimFreeTasteGolden(dbClient, userId, milestone, nowMs = Date.now()) {
  const uid = Number(userId);
  const clean = milestone === 'friends_2' ? 'friends_2' : milestone === 'streak_5' ? 'streak_5' : '';
  if (!clean) {
    throw new EndpointError('Unknown Free Taste milestone.', { code: 'INVALID_MILESTONE' });
  }
  const { snap } = await ensureTicketWalletRow(dbClient, uid, nowMs);
  const extras = await computeUserProgressExtras(dbClient, uid, nowMs);
  const progress = computeFreeTasteProgress({
    streakDays: extras.streakDays,
    friendsCount: extras.friendsCount,
    tasteMilestones: snap.tasteMilestones,
  });

  const targetObj = clean === 'streak_5' ? progress.streak5 : progress.friends2;
  if (!targetObj.claimable) {
    return {
      ok: false,
      errorCode: 'MILESTONE_NOT_REACHED',
      error:
        clean === 'streak_5'
          ? `Reach a ${targetObj.target}-day study streak to claim a Free Golden Ticket.`
          : `Add ${targetObj.target} friends to claim a Free Golden Ticket.`,
      wallet: snap,
    };
  }

  const txId = `taste:${clean}:c${targetObj.nextCycle}:${uid}`;
  const isNew = await claimLedgerKeyOnce(dbClient, {
    txId,
    userId: uid,
    kind: 'free_taste_gold',
    goldenDelta: 1,
    meta: { milestone: clean, cycle: targetObj.nextCycle },
    createdAt: nowMs,
  });

  if (isNew) {
    const nextTaste = {
      ...snap.tasteMilestones,
      ...(clean === 'streak_5'
        ? { streakClaimedCycle: targetObj.nextCycle }
        : { friendsClaimedCycle: targetObj.nextCycle }),
    };
    await dbClient
      .update(ticketWallets)
      .set({
        goldenTickets: snap.goldenTickets + 1,
        tasteMilestonesJson: JSON.stringify(nextTaste),
        updatedAt: nowMs,
      })
      .where(eq(ticketWallets.userId, uid))
      .run();
  }

  const fresh = await ensureTicketWalletRow(dbClient, uid, nowMs);
  return { ok: true, milestone: clean, goldenAdded: isNew ? 1 : 0, wallet: fresh.snap };
}

// ============================================================================
// TELEGRAM STARS (XTR) INVOICE CREATION, PRE-CHECKOUT & ATOMIC FULFILLMENT
// ============================================================================

function randomHex4() {
  return Math.floor(Math.random() * 0xffff)
    .toString(16)
    .padStart(4, '0');
}

export async function purchaseCoinsPackAtomic(
  dbClient,
  userId,
  skuRaw,
  clientTxId = '',
  nowMs = Date.now()
) {
  const uid = Number(userId);
  const skuKey = String(skuRaw || '').trim();
  const item = COINS_CATALOG[skuKey];
  if (!item) {
    throw new EndpointError('Unknown Coins package.', { code: 'INVALID_COINS_SKU' });
  }

  await Promise.all([
    ensureGameProfileRow(dbClient, uid, nowMs),
    ensureTicketWalletRow(dbClient, uid, nowMs),
  ]);

  const cleanNonce =
    String(clientTxId || '')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 48) || `${nowMs.toString(36)}_${randomHex4()}`;
  const txId = `coins_pack:${uid}:${cleanNonce}`;

  const beforeProfile = await dbClient
    .select()
    .from(gameProfiles)
    .where(eq(gameProfiles.userId, uid))
    .get();
  const beforeCoins = Math.max(0, Number(beforeProfile?.tokens || 0));

  const isNew = await claimLedgerKeyOnce(dbClient, {
    txId,
    userId: uid,
    kind: 'coins_pack',
    goldenDelta: item.goldenTickets,
    coinsDelta: -item.coinsPrice,
    meta: { sku: item.sku, coinsPrice: item.coinsPrice },
    createdAt: nowMs,
  });

  if (!isNew) {
    const [freshWallet, cf] = await Promise.all([
      ensureTicketWalletRow(dbClient, uid, nowMs),
      getUserCoinsAndFreezes(dbClient, uid),
    ]);
    return {
      ok: true,
      alreadyPurchased: true,
      sku: item.sku,
      goldenAdded: 0,
      coinsBalance: cf.coinsBalance,
      streakFreezes: cf.streakFreezes,
      wallet: freshWallet.snap,
    };
  }

  const debitRes = await dbClient
    .update(gameProfiles)
    .set({
      tokens: sql`${gameProfiles.tokens} - ${item.coinsPrice}`,
      updatedAt: nowMs,
    })
    .where(and(eq(gameProfiles.userId, uid), gte(gameProfiles.tokens, item.coinsPrice)))
    .run();

  let changed = affectedRowCount(debitRes);
  if (changed === null) {
    const checkProfile = await dbClient
      .select()
      .from(gameProfiles)
      .where(eq(gameProfiles.userId, uid))
      .get();
    const afterCoins = Math.max(0, Number(checkProfile?.tokens || 0));
    changed = beforeCoins >= item.coinsPrice && afterCoins < beforeCoins ? 1 : 0;
  }

  if (changed <= 0) {
    await dbClient.delete(economyLedger).where(eq(economyLedger.txId, txId)).run().catch(() => {});
    const [freshWallet, cf] = await Promise.all([
      ensureTicketWalletRow(dbClient, uid, nowMs),
      getUserCoinsAndFreezes(dbClient, uid),
    ]);
    return {
      ok: false,
      errorCode: 'INSUFFICIENT_COINS',
      error: `Not enough Coins (need ${item.coinsPrice.toLocaleString()}).`,
      coinsBalance: cf.coinsBalance,
      streakFreezes: cf.streakFreezes,
      wallet: freshWallet.snap,
    };
  }

  await dbClient
    .update(ticketWallets)
    .set({
      goldenTickets: sql`${ticketWallets.goldenTickets} + ${item.goldenTickets}`,
      updatedAt: nowMs,
    })
    .where(eq(ticketWallets.userId, uid))
    .run();

  const [freshWallet, cf] = await Promise.all([
    ensureTicketWalletRow(dbClient, uid, nowMs),
    getUserCoinsAndFreezes(dbClient, uid),
  ]);
  return {
    ok: true,
    alreadyPurchased: false,
    sku: item.sku,
    goldenAdded: item.goldenTickets,
    coinsBalance: cf.coinsBalance,
    streakFreezes: cf.streakFreezes,
    wallet: freshWallet.snap,
  };
}

export async function createStarsOrderInvoice(dbClient, userId, skuRaw, nowMs = Date.now()) {
  const uid = Number(userId);
  const skuKey = String(skuRaw || '').trim();
  const item = STARS_CATALOG[skuKey];
  if (!item) {
    throw new EndpointError('Unknown Stars package.', { code: 'INVALID_SKU' });
  }

  if (item.streakFreezes > 0) {
    const uRow = await dbClient.select().from(users).where(eq(users.telegramId, uid)).get();
    const guard = evaluateStreakFreezePurchaseGuard(uRow?.streakFreezes, item);
    if (!guard.ok) {
      throw new EndpointError(guard.error, { code: guard.errorCode });
    }
  }

  await ensureTicketWalletRow(dbClient, uid, nowMs);

  const orderId = `st_${uid}_${item.sku}_${nowMs.toString(36)}_${randomHex4()}`.slice(0, 96);
  await dbClient
    .insert(starOrders)
    .values({
      orderId,
      userId: uid,
      sku: item.sku,
      starsPrice: item.starsPrice,
      status: 'pending',
      telegramChargeId: null,
      providerChargeId: null,
      createdAt: nowMs,
      fulfilledAt: null,
    })
    .run();

  const invoiceUrl = await api.createInvoiceLink({
    title: item.title,
    description: item.description,
    payload: orderId,
    provider_token: '', // Required empty string for Telegram Stars (XTR)
    currency: 'XTR',
    prices: [{ label: item.title, amount: item.starsPrice }],
  });

  return {
    ok: true,
    orderId,
    sku: item.sku,
    title: item.title,
    starsPrice: item.starsPrice,
    invoiceUrl,
  };
}

export async function validatePreCheckoutOrder(dbClient, preCheckoutQuery) {
  const payload = String(preCheckoutQuery?.invoice_payload || '').trim();
  const currency = String(preCheckoutQuery?.currency || '').trim().toUpperCase();
  const totalAmount = Number(preCheckoutQuery?.total_amount || 0);
  const payerId = Number(preCheckoutQuery?.from?.id || 0);

  if (!payload || currency !== 'XTR') {
    return { ok: false, errorMessage: 'Invalid payment currency or payload.' };
  }
  const order = await dbClient
    .select()
    .from(starOrders)
    .where(eq(starOrders.orderId, payload))
    .get();
  if (!order) {
    return { ok: false, errorMessage: 'Order not found or expired. Please try again.' };
  }
  if (Number(order.userId) !== payerId) {
    return { ok: false, errorMessage: 'Order does not match this Telegram account.' };
  }
  if (order.status !== 'pending') {
    return { ok: false, errorMessage: 'Order was already processed.' };
  }
  if (Number(order.starsPrice) !== totalAmount) {
    return { ok: false, errorMessage: 'Order price mismatch. Please refresh the shop.' };
  }
  const item = resolveStarsSku(order.sku);
  if (!item) {
    return { ok: false, errorMessage: 'Package is no longer available.' };
  }
  if (item.streakFreezes > 0) {
    const uRow = await dbClient.select().from(users).where(eq(users.telegramId, payerId)).get();
    const guard = evaluateStreakFreezePurchaseGuard(uRow?.streakFreezes, item);
    if (!guard.ok) {
      return { ok: false, errorMessage: guard.error };
    }
  }
  return { ok: true, order, item };
}

export async function fulfillStarsOrderAtomic(
  dbClient,
  { orderId, userId, telegramChargeId, providerChargeId = '', totalAmount = 0, currency = 'XTR' },
  nowMs = Date.now()
) {
  const cleanOrderId = String(orderId || '').trim();
  const cleanChargeId = String(telegramChargeId || '').trim();
  if (!cleanOrderId || !cleanChargeId || String(currency).toUpperCase() !== 'XTR') {
    return { ok: false, reason: 'invalid_payment_fields' };
  }

  const order = await dbClient
    .select()
    .from(starOrders)
    .where(eq(starOrders.orderId, cleanOrderId))
    .get();
  if (!order) {
    return { ok: false, reason: 'order_not_found' };
  }
  const uid = Number(order.userId || userId);
  const item = resolveStarsSku(order.sku);
  if (!item || Number(order.starsPrice) !== Number(totalAmount || order.starsPrice)) {
    return { ok: false, reason: 'sku_or_price_mismatch' };
  }

  const txId = `stars:${cleanChargeId}`;
  const firstClaim = await claimLedgerKeyOnce(dbClient, {
    txId,
    userId: uid,
    kind: item.proDays > 0 ? 'pro_grant' : 'stars_purchase',
    goldenDelta: item.goldenTickets,
    starsAmount: item.starsPrice,
    meta: { orderId: cleanOrderId, sku: item.sku, chargeId: cleanChargeId },
    createdAt: nowMs,
  });

  if (!firstClaim) {
    return { ok: true, alreadyFulfilled: true, sku: item.sku, item };
  }

  const { snap } = await ensureTicketWalletRow(dbClient, uid, nowMs);
  const walletPatch = { updatedAt: nowMs };
  if (item.goldenTickets > 0) {
    walletPatch.goldenTickets = snap.goldenTickets + item.goldenTickets;
  }
  if (item.proDays > 0) {
    const baseExp = Math.max(nowMs, snap.proExpiresAt);
    walletPatch.proExpiresAt = baseExp + item.proDays * 24 * 60 * 60 * 1000;
  }
  await dbClient
    .update(ticketWallets)
    .set(walletPatch)
    .where(eq(ticketWallets.userId, uid))
    .run();

  if (item.proDays > 0 && Number(item.proCoinsBonus || 0) > 0) {
    const coinsBonus = Math.round(Number(item.proCoinsBonus));
    const bonusClaimed = await claimLedgerKeyOnce(dbClient, {
      txId: `pro_coins_bonus:${cleanOrderId}`,
      userId: uid,
      kind: 'pro_coins_bonus',
      coinsDelta: coinsBonus,
      meta: { orderId: cleanOrderId, sku: item.sku },
      createdAt: nowMs,
    });
    if (bonusClaimed) {
      await ensureGameProfileRow(dbClient, uid, nowMs);
      await dbClient
        .update(gameProfiles)
        .set({
          tokens: sql`${gameProfiles.tokens} + ${coinsBonus}`,
          updatedAt: nowMs,
        })
        .where(eq(gameProfiles.userId, uid))
        .run();
    }
  }

  if (item.streakFreezes > 0) {
    await dbClient
      .update(users)
      .set({
        streakFreezes: sql`MIN(${TICKET_ECONOMY.STREAK_FREEZE_MAX}, ${users.streakFreezes} + ${item.streakFreezes})`,
      })
      .where(eq(users.telegramId, uid))
      .run();
  }

  await dbClient
    .update(starOrders)
    .set({
      status: 'fulfilled',
      telegramChargeId: cleanChargeId,
      providerChargeId: String(providerChargeId || ''),
      fulfilledAt: nowMs,
    })
    .where(eq(starOrders.orderId, cleanOrderId))
    .run();

  const [fresh, cf] = await Promise.all([
    ensureTicketWalletRow(dbClient, uid, nowMs),
    getUserCoinsAndFreezes(dbClient, uid),
  ]);
  return {
    ok: true,
    alreadyFulfilled: false,
    sku: item.sku,
    item,
    wallet: fresh.snap,
    coinsBalance: cf.coinsBalance,
    streakFreezes: cf.streakFreezes,
  };
}

/**
 * Atomic Idempotent Telegram Stars (XTR) Refund Handler (v41.1):
 * Triggered by message.refunded_payment; marks star_orders='refunded' and cleanly revokes unused rewards.
 */
export async function handleStarsRefundAtomic(
  dbClient,
  { orderId = '', userId, telegramChargeId, totalAmount = 0, currency = 'XTR' },
  nowMs = Date.now()
) {
  const cleanChargeId = String(telegramChargeId || '').trim();
  const cleanOrderId = String(orderId || '').trim();
  if (!cleanChargeId || String(currency || 'XTR').toUpperCase() !== 'XTR') {
    return { ok: false, reason: 'invalid_refund_fields' };
  }

  let order = await dbClient
    .select()
    .from(starOrders)
    .where(eq(starOrders.telegramChargeId, cleanChargeId))
    .get();
  if (!order && cleanOrderId) {
    order = await dbClient
      .select()
      .from(starOrders)
      .where(eq(starOrders.orderId, cleanOrderId))
      .get();
  }
  if (!order) {
    return { ok: false, reason: 'order_not_found' };
  }

  const uid = Number(order.userId || userId);
  const item = resolveStarsSku(order.sku);
  const txId = `stars_refund:${cleanChargeId}`;
  const firstRefund = await claimLedgerKeyOnce(dbClient, {
    txId,
    userId: uid,
    kind: 'stars_refund',
    goldenDelta: item ? -item.goldenTickets : 0,
    starsAmount: -Math.abs(Number(totalAmount || order.starsPrice || 0)),
    meta: { orderId: order.orderId, sku: order.sku, chargeId: cleanChargeId },
    createdAt: nowMs,
  });

  if (!firstRefund) {
    return { ok: true, alreadyRefunded: true, sku: order.sku, item };
  }

  if (item) {
    const { snap } = await ensureTicketWalletRow(dbClient, uid, nowMs);
    const walletPatch = { updatedAt: nowMs };
    if (item.goldenTickets > 0) {
      walletPatch.goldenTickets = Math.max(0, snap.goldenTickets - item.goldenTickets);
    }
    if (item.proDays > 0) {
      const reduced = Math.max(0, snap.proExpiresAt - item.proDays * 24 * 60 * 60 * 1000);
      walletPatch.proExpiresAt = reduced > nowMs ? reduced : 0;
    }
    await dbClient
      .update(ticketWallets)
      .set(walletPatch)
      .where(eq(ticketWallets.userId, uid))
      .run();

    if (item.streakFreezes > 0) {
      await dbClient
        .update(users)
        .set({
          streakFreezes: sql`MAX(0, ${users.streakFreezes} - ${item.streakFreezes})`,
        })
        .where(eq(users.telegramId, uid))
        .run();
    }
  }

  await dbClient
    .update(starOrders)
    .set({ status: 'refunded' })
    .where(eq(starOrders.orderId, order.orderId))
    .run();

  const fresh = await ensureTicketWalletRow(dbClient, uid, nowMs);
  return {
    ok: true,
    alreadyRefunded: false,
    sku: order.sku,
    item,
    wallet: fresh.snap,
  };
}

export async function handleTicketWalletRequest(ctx, input = {}) {
  const auth = requireAuthUser(ctx);
  const uid = auth.telegramId;
  const nowMs = Date.now();
  const action = String(input.action || 'get').trim().toLowerCase();
  const adCfg = await resolveAdPostbackConfig(ctx);
  const adsMode = adCfg.adsMode || 'off';

  const buildPayload = async (res, overridePartnerTasks = null) => {
    const [extras, partnerTasks, cf] = await Promise.all([
      computeUserProgressExtras(db, uid, nowMs),
      Array.isArray(overridePartnerTasks)
        ? Promise.resolve(overridePartnerTasks)
        : listPartnerTasksWithStatus(db, uid),
      res.coinsBalance !== undefined && res.streakFreezes !== undefined
        ? Promise.resolve({ coinsBalance: res.coinsBalance, streakFreezes: res.streakFreezes })
        : getUserCoinsAndFreezes(db, uid),
    ]);
    return {
      ...res,
      adsMode,
      partnerTasks,
      coinsBalance: cf.coinsBalance,
      streakFreezes: cf.streakFreezes,
      tasksProgress: {
        solo_round: { completed: extras.soloCompletedToday, claimed: res.wallet?.dailyTasks?.solo_round || false },
        invite_friend: { completed: extras.invitedOrPlayedFriendToday, claimed: res.wallet?.dailyTasks?.invite_friend || false },
      },
      freeTaste: computeFreeTasteProgress({
        streakDays: extras.streakDays,
        friendsCount: extras.friendsCount,
        tasteMilestones: res.wallet?.tasteMilestones,
      }),
      catalog: STARS_CATALOG_LIST,
      coinsCatalog: COINS_CATALOG_LIST,
    };
  };

  if (action === 'buy_coins_pack') {
    const res = await purchaseCoinsPackAtomic(db, uid, input.sku, input.clientTxId, nowMs);
    return buildPayload(res);
  }

  if (action === 'claim_ad_reward') {
    const res = await claimVerifiedAdReward(
      db,
      uid,
      {
        rewardType: input.rewardType,
        matchId: input.matchId,
        testSandbox: Boolean(input.testSandbox),
      },
      ctx,
      nowMs
    );
    return buildPayload(res);
  }

  if (action === 'claim_daily_task') {
    const res = await claimDailyTaskReward(db, uid, input.taskId, nowMs);
    return buildPayload(res);
  }

  if (action === 'claim_partner_task') {
    const res = await claimPartnerTaskReward(db, uid, input.taskId, nowMs);
    return buildPayload(res, res.partnerTasks);
  }

  if (action === 'claim_free_taste') {
    const res = await claimFreeTasteGolden(db, uid, input.milestone, nowMs);
    return buildPayload(res);
  }

  // Default action === 'get': return live wallet + auto-sweep any stranded S2S ad completion
  let { snap } = await ensureTicketWalletRow(db, uid, nowMs);
  let sweptAdSilver = 0;
  if (input.sweepPendingAd !== false && adsMode !== 'off' && snap.canWatchRewardedAd) {
    const swept = await claimVerifiedAdReward(
      db,
      uid,
      { rewardType: 'silver_ticket', testSandbox: false },
      ctx,
      nowMs
    ).catch(() => null);
    if (swept && swept.ok && swept.silverAdded) {
      sweptAdSilver = swept.silverAdded;
      snap = swept.wallet;
    }
  }

  return buildPayload({
    ok: true,
    wallet: snap,
    sweptAdSilver,
  });
}
