// Presence-Aware Notification Router & Anti-Spam Engine (Revision 29)
// Implements 6-state Presence FSM + Dual-Consent Gate + 60s Cooldown + 6/15m Rate Cap + 403 Auto-Revoke.
// Pure decision logic lives in ./notificationRules.js for direct unit testing without SDK mocks.
import { api, cache, db } from 'sdk';
import { eq } from 'sdk/db';
import { gameProfiles, userPresence } from '../schema.js';
import {
  DEFAULT_DM_PREFS,
  DM_COOLDOWN_SEC,
  DM_RATE_CAP_MAX,
  DM_RATE_CAP_WINDOW_SEC,
  IN_APP_ACTIVE_WINDOW_MS,
  BACKGROUND_WINDOW_MS,
  decideNotificationRoute,
  normalizeDmPrefs,
} from './notificationRules.js';

export {
  DEFAULT_DM_PREFS,
  DM_COOLDOWN_SEC,
  DM_RATE_CAP_MAX,
  DM_RATE_CAP_WINDOW_SEC,
  IN_APP_ACTIVE_WINDOW_MS,
  BACKGROUND_WINDOW_MS,
  decideNotificationRoute,
  normalizeDmPrefs,
};

/**
 * High-level guarded Bot DM sender with 60s cooldown, 6/15m cap, and 403 auto-revoke.
 */
export async function sendGuardedBotDm({
  targetUserId,
  actorUserId,
  eventType = 'room_invites',
  cardUrl = null,
  caption = '',
  replyMarkup = null,
  roomStillWaiting = true,
  forceWhenOfflineLegacy = false,
}) {
  const tid = Number(targetUserId || 0);
  const aid = Number(actorUserId || 0);
  if (!tid) return { sent: false, state: 'DM_DISABLED', reason: 'invalid_target' };

  const now = Date.now();
  const profile = await db.select().from(gameProfiles).where(eq(gameProfiles.userId, tid)).get().catch(() => null);
  const presence = await db.select().from(userPresence).where(eq(userPresence.userId, tid)).get().catch(() => null);

  const cdKey = `dm_cd:${tid}:${eventType}:${aid}`;
  const rateKey = `dm_rate:${tid}`;
  let cooldownActive = false;
  let recentDmCount = 0;
  try {
    cooldownActive = Boolean(await cache.get(cdKey));
    recentDmCount = Number((await cache.get(rateKey)) || 0);
  } catch {
    // ignore volatile cache misses
  }

  // Backward-compat: if user row exists before explicit toggle sync, allow only if botDmEnabled !== 0
  const botDmEnabled = profile ? Number(profile.botDmEnabled ?? 1) !== 0 : true;
  const tgWriteAllowed = forceWhenOfflineLegacy
    ? profile ? Number(profile.tgWriteAllowed ?? 1) !== 0 : true
    : Boolean(profile && Number(profile.tgWriteAllowed || 0) === 1);

  const decision = decideNotificationRoute({
    nowMs: now,
    lastSeenAt: Number(presence?.lastSeenAt || 0),
    presenceState: presence?.presenceState || 'offline',
    inActiveMatch: Boolean(presence?.inRoomCode),
    botDmEnabled,
    tgWriteAllowed,
    eventType,
    dmPrefs: profile?.dmPrefsJson,
    cooldownActive,
    recentDmCount,
    roomStillWaiting,
  });

  if (!decision.shouldSendDm) {
    return { sent: false, state: decision.state, channel: decision.channel, reason: decision.reason };
  }

  let delivered = false;
  let blocked403 = false;

  if (cardUrl) {
    try {
      await api.sendPhoto({
        chat_id: tid,
        photo: cardUrl,
        caption,
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
      });
      delivered = true;
    } catch (err) {
      if (Number(err?.code || 0) === 403 || /blocked|forbidden/i.test(String(err?.description || err?.message || ''))) {
        blocked403 = true;
      }
    }
  }

  if (!delivered && !blocked403) {
    try {
      await api.sendMessage({
        chat_id: tid,
        text: caption,
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
      });
      delivered = true;
    } catch (err) {
      if (Number(err?.code || 0) === 403 || /blocked|forbidden/i.test(String(err?.description || err?.message || ''))) {
        blocked403 = true;
      }
    }
  }

  if (blocked403) {
    await db
      .update(gameProfiles)
      .set({ tgWriteAllowed: 0, updatedAt: now })
      .where(eq(gameProfiles.userId, tid))
      .run()
      .catch(() => {});
    return { sent: false, state: 'BLOCKED_403', channel: 'none', reason: 'auto_revoked_403' };
  }

  if (delivered) {
    try {
      await cache.set(cdKey, '1', { ttl: DM_COOLDOWN_SEC });
      await cache.set(rateKey, String(recentDmCount + 1), { ttl: DM_RATE_CAP_WINDOW_SEC });
    } catch {
      // ignore cache errors
    }
  }

  return {
    sent: delivered,
    state: decision.state,
    channel: delivered ? 'bot_dm' : 'in_app_queue',
    reason: delivered ? 'sent' : 'send_failed',
  };
}
