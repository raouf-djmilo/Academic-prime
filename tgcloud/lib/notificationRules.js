// Pure Presence-Aware Notification Rules (Revision 29)
// Zero SDK dependencies — shared identically by tgcloud/lib/notificationRouter.js and Node tests.

export const IN_APP_ACTIVE_WINDOW_MS = 35_000;
export const BACKGROUND_WINDOW_MS = 90_000;
export const DM_COOLDOWN_SEC = 60;
export const DM_RATE_CAP_MAX = 6;
export const DM_RATE_CAP_WINDOW_SEC = 15 * 60;

export const DEFAULT_DM_PREFS = {
  room_invites: true,
  friend_requests: true,
  ghost_beaten: true,
};

export function normalizeDmPrefs(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = raw ? JSON.parse(raw) : {};
    } catch {
      obj = {};
    }
  }
  return {
    room_invites: obj?.room_invites !== false,
    friend_requests: obj?.friend_requests !== false,
    ghost_beaten: obj?.ghost_beaten !== false,
  };
}

/**
 * Pure 6-state Player Presence FSM & Dual-Consent notification router.
 */
export function decideNotificationRoute({
  nowMs = Date.now(),
  lastSeenAt = 0,
  presenceState = 'offline',
  inActiveMatch = false,
  botDmEnabled = true,
  tgWriteAllowed = false,
  eventType = 'room_invites',
  dmPrefs = DEFAULT_DM_PREFS,
  cooldownActive = false,
  recentDmCount = 0,
  roomStillWaiting = true,
  telegram403 = false,
}) {
  if (telegram403) {
    return {
      state: 'BLOCKED_403',
      channel: 'none',
      shouldSendDm: false,
      shouldRevokeWrite: true,
      reason: 'bot_blocked_403',
    };
  }
  if (eventType === 'room_invites' && !roomStillWaiting) {
    return {
      state: 'AWAY_OFFLINE',
      channel: 'none',
      shouldSendDm: false,
      shouldRevokeWrite: false,
      reason: 'room_closed',
    };
  }

  const ageMs = lastSeenAt > 0 ? Math.max(0, nowMs - Number(lastSeenAt)) : Number.MAX_SAFE_INTEGER;
  const prefs = normalizeDmPrefs(dmPrefs);

  // 1) In-App active (<35s)
  if (presenceState !== 'offline' && ageMs <= IN_APP_ACTIVE_WINDOW_MS) {
    if (inActiveMatch) {
      return {
        state: 'IN_APP_IN_MATCH',
        channel: 'silent_toast',
        shouldSendDm: false,
        shouldRevokeWrite: false,
        reason: 'match_protected',
      };
    }
    return {
      state: 'IN_APP_IDLE',
      channel: 'in_app_popup',
      shouldSendDm: false,
      shouldRevokeWrite: false,
      reason: 'active_in_app',
    };
  }

  // 2) Backgrounded (35s..90s or explicitly away)
  if (presenceState === 'away' || (ageMs > IN_APP_ACTIVE_WINDOW_MS && ageMs <= BACKGROUND_WINDOW_MS)) {
    if (!botDmEnabled || !tgWriteAllowed || prefs[eventType] === false) {
      return {
        state: 'DM_DISABLED',
        channel: 'in_app_queue',
        shouldSendDm: false,
        shouldRevokeWrite: false,
        reason: 'consent_off',
      };
    }
    if (cooldownActive || recentDmCount >= DM_RATE_CAP_MAX) {
      return {
        state: 'APP_BACKGROUNDED',
        channel: 'in_app_queue',
        shouldSendDm: false,
        shouldRevokeWrite: false,
        reason: 'rate_limited',
      };
    }
    return {
      state: 'APP_BACKGROUNDED',
      channel: 'delayed_bot_dm',
      shouldSendDm: true,
      delaySec: 8,
      shouldRevokeWrite: false,
      reason: 'backgrounded_dm',
    };
  }

  // 3) Away / Offline (>90s)
  if (!botDmEnabled || !tgWriteAllowed || prefs[eventType] === false) {
    return {
      state: 'DM_DISABLED',
      channel: 'in_app_queue',
      shouldSendDm: false,
      shouldRevokeWrite: false,
      reason: 'consent_off',
    };
  }
  if (cooldownActive) {
    return {
      state: 'AWAY_OFFLINE',
      channel: 'in_app_queue',
      shouldSendDm: false,
      shouldRevokeWrite: false,
      reason: 'cooldown_60s',
    };
  }
  if (recentDmCount >= DM_RATE_CAP_MAX) {
    return {
      state: 'AWAY_OFFLINE',
      channel: 'in_app_queue',
      shouldSendDm: false,
      shouldRevokeWrite: false,
      reason: 'rate_cap_15m',
    };
  }
  return {
    state: 'AWAY_OFFLINE',
    channel: 'bot_dm',
    shouldSendDm: true,
    shouldRevokeWrite: false,
    reason: 'away_dm',
  };
}
