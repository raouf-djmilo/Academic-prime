// GET/POST /api/user/customization (Revision 29)
// Handles Bot DM preferences, Telegram write permission state, Card Theme unlock (atomic Coin debit),
// and equipping Profile Card Theme / Room VS Card Theme / Avatar Frame.
import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { requireAuthUser } from '../lib/profileSync.js';
import {
  AVATAR_FRAMES,
  AVATAR_FRAME_MAP,
  CARD_THEMES,
  CARD_THEME_MAP,
  DEFAULT_AVATAR_FRAME,
  DEFAULT_OWNED_THEMES,
  DEFAULT_PROFILE_THEME,
  DEFAULT_ROOM_THEME,
  evaluateThemePurchase,
  normalizeCardSlots,
  normalizeOwnedThemes,
} from '../lib/cardThemes.js';
import { normalizeDmPrefs } from '../lib/notificationRouter.js';
import { gameProfiles } from '../schema.js';

async function ensureProfile(uid, now) {
  let row = await db.select().from(gameProfiles).where(eq(gameProfiles.userId, uid)).get();
  if (row) return row;
  await db
    .insert(gameProfiles)
    .values({
      userId: uid,
      arcadeXp: 0,
      tokens: 0,
      rankTier: 'Bronze',
      wins: 0,
      losses: 0,
      draws: 0,
      winStreak: 0,
      bestWinStreak: 0,
      matchesPlayed: 0,
      soloSessions: 0,
      roundsPlayed: 0,
      avgAccuracy: 0,
      avgWpm: 0,
      skillTheta: -0.6,
      estimatedBand: 5.0,
      hlrMemoryJson: '{}',
      botDmEnabled: 1,
      tgWriteAllowed: 0,
      dmPrefsJson: JSON.stringify(normalizeDmPrefs({})),
      profileCardTheme: DEFAULT_PROFILE_THEME,
      roomCardTheme: DEFAULT_ROOM_THEME,
      avatarFrame: DEFAULT_AVATAR_FRAME,
      cardSlotsJson: '{}',
      ownedThemesJson: JSON.stringify(DEFAULT_OWNED_THEMES),
      perGameRatingJson: '{}',
      updatedAt: now,
    })
    .onConflictDoNothing({ target: gameProfiles.userId })
    .run();
  row = await db.select().from(gameProfiles).where(eq(gameProfiles.userId, uid)).get();
  return row;
}

function formatState(row) {
  const profileCardTheme = CARD_THEME_MAP.has(row?.profileCardTheme)
    ? row.profileCardTheme
    : DEFAULT_PROFILE_THEME;
  const roomCardTheme = CARD_THEME_MAP.has(row?.roomCardTheme)
    ? row.roomCardTheme
    : DEFAULT_ROOM_THEME;
  return {
    botDmEnabled: Number(row?.botDmEnabled ?? 1) !== 0,
    tgWriteAllowed: Number(row?.tgWriteAllowed || 0) === 1,
    dmPrefs: normalizeDmPrefs(row?.dmPrefsJson),
    profileCardTheme,
    roomCardTheme,
    avatarFrame: AVATAR_FRAME_MAP.has(row?.avatarFrame)
      ? row.avatarFrame
      : DEFAULT_AVATAR_FRAME,
    cardSlots: normalizeCardSlots(row?.cardSlotsJson, profileCardTheme),
    ownedThemes: normalizeOwnedThemes(row?.ownedThemesJson),
    coins: Math.max(0, Number(row?.tokens || 0)),
  };
}

export default async function (input = {}, ctx) {
  const auth = requireAuthUser(ctx);
  const uid = Number(auth.telegramId);
  const now = Date.now();
  const action = String(input.action || 'get').trim().toLowerCase();

  const row = await ensureProfile(uid, now);
  if (action === 'get') {
    return {
      ok: true,
      customization: formatState(row),
      themes: CARD_THEMES,
      frames: AVATAR_FRAMES,
    };
  }

  if (action === 'save_notifications') {
    const nextEnabled =
      typeof input.botDmEnabled === 'boolean'
        ? input.botDmEnabled ? 1 : 0
        : Number(row?.botDmEnabled ?? 1);
    const nextWrite =
      typeof input.tgWriteAllowed === 'boolean'
        ? input.tgWriteAllowed ? 1 : 0
        : Number(row?.tgWriteAllowed || 0);
    const nextPrefs = input.dmPrefs
      ? normalizeDmPrefs({ ...normalizeDmPrefs(row?.dmPrefsJson), ...input.dmPrefs })
      : normalizeDmPrefs(row?.dmPrefsJson);

    await db
      .update(gameProfiles)
      .set({
        botDmEnabled: nextEnabled,
        tgWriteAllowed: nextWrite,
        dmPrefsJson: JSON.stringify(nextPrefs),
        updatedAt: now,
      })
      .where(eq(gameProfiles.userId, uid))
      .run();

    const updated = await db.select().from(gameProfiles).where(eq(gameProfiles.userId, uid)).get();
    return { ok: true, customization: formatState(updated) };
  }

  if (action === 'unlock_theme') {
    const themeId = String(input.themeId || '').trim();
    const evalRes = evaluateThemePurchase({
      themeId,
      currentCoins: Number(row?.tokens || 0),
      ownedThemes: row?.ownedThemesJson,
    });
    if (!evalRes.ok) {
      return { ok: false, errorCode: evalRes.errorCode, error: evalRes.error, customization: formatState(row) };
    }
    if (!evalRes.alreadyOwned) {
      await db
        .update(gameProfiles)
        .set({
          tokens: evalRes.remainingCoins,
          ownedThemesJson: JSON.stringify(evalRes.ownedThemes),
          updatedAt: now,
        })
        .where(eq(gameProfiles.userId, uid))
        .run();
    }
    const updated = await db.select().from(gameProfiles).where(eq(gameProfiles.userId, uid)).get();
    return {
      ok: true,
      unlocked: !evalRes.alreadyOwned,
      costCoins: evalRes.costCoins,
      customization: formatState(updated),
    };
  }

  if (action === 'equip') {
    const owned = normalizeOwnedThemes(row?.ownedThemesJson);
    const patch = { updatedAt: now };
    if (typeof input.profileCardTheme === 'string' && CARD_THEME_MAP.has(input.profileCardTheme)) {
      if (!owned.includes(input.profileCardTheme)) {
        throw new EndpointError('Unlock this theme before equipping it.', { code: 'THEME_LOCKED' });
      }
      patch.profileCardTheme = input.profileCardTheme;
    }
    if (typeof input.roomCardTheme === 'string' && CARD_THEME_MAP.has(input.roomCardTheme)) {
      if (!owned.includes(input.roomCardTheme)) {
        throw new EndpointError('Unlock this theme before equipping it.', { code: 'THEME_LOCKED' });
      }
      patch.roomCardTheme = input.roomCardTheme;
    }
    if (typeof input.avatarFrame === 'string' && AVATAR_FRAME_MAP.has(input.avatarFrame)) {
      patch.avatarFrame = input.avatarFrame;
    }
    if (input.cardSlots && typeof input.cardSlots === 'object') {
      const currentSlots = normalizeCardSlots(row?.cardSlotsJson, row?.profileCardTheme || DEFAULT_PROFILE_THEME);
      const merged = normalizeCardSlots({ ...currentSlots, ...input.cardSlots }, patch.profileCardTheme || row?.profileCardTheme || DEFAULT_PROFILE_THEME);
      patch.cardSlotsJson = JSON.stringify(merged);
    } else if (typeof input.profileCardTheme === 'string' || typeof input.roomCardTheme === 'string') {
      // Applying a full theme resets all 4 slots to match that theme cleanly
      const applied = patch.profileCardTheme || patch.roomCardTheme;
      patch.cardSlotsJson = JSON.stringify(normalizeCardSlots({}, applied));
    }
    await db.update(gameProfiles).set(patch).where(eq(gameProfiles.userId, uid)).run();
    const updated = await db.select().from(gameProfiles).where(eq(gameProfiles.userId, uid)).get();
    return { ok: true, customization: formatState(updated) };
  }

  throw new EndpointError('Unsupported customization action.', { code: 'INVALID_ACTION' });
}
