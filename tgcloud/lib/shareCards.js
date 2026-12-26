// Shared Rich Card Builder & Telegram Bot API 8.0 savePreparedInlineMessage Handler (Revision 22.6)
// Strictly separates Room Invites (`Join Room · CODE`) from Friend/Profile Invites (`View Profile & Add Friend`).
// Multilingual Premium Academic branding (not restricted to IELTS).
import { api, db } from 'sdk';
import { eq } from 'sdk/db';
import { gameParticipants, gameProfiles, gameRooms, users } from '../schema.js';
import { buildMiniAppDeepLink, escapeHtml } from './botUx.js';
import { resolveCardRendererEnv } from './cardConfig.js';
import { normalizeCardSlots, pickPaletteTheme } from './cardThemes.js';
import { resolveDisplayBand } from './displayBand.js';
import { normalizeRoomCode } from './gameHandlers.js';
import { buildExternalCardImageUrl } from './inviteCards.js';
import { requireAuthUser } from './profileSync.js';

export function formatRoomRulesPill(configJson) {
  let cfg = {};
  try {
    cfg = typeof configJson === 'string' ? JSON.parse(configJson || '{}') : configJson || {};
  } catch {
    cfg = {};
  }
  const rounds = Math.max(1, Math.min(10, Number(cfg.totalRounds || 2)));
  const roleRaw = String(cfg.roleMode || 'alternating').toLowerCase();
  const roleLabel =
    roleRaw === 'one_by_one' || roleRaw === 'swap' || roleRaw === 'alternating'
      ? '1-by-1'
      : roleRaw === 'random'
      ? 'Random'
      : '1-by-1';
  const paceLabel = String(cfg.paceMode || 'classic').toLowerCase() === 'blitz' ? 'Blitz' : 'Classic';
  return `${rounds}R · ${roleLabel} · ${paceLabel}`;
}

export const GAME_CARD_META = {
  'vox-duel': { title: 'VoxDuel', skill: 'Live Voice · 500 Topics' },
  'arch-ping': { title: 'VoxDuel', skill: 'Live Voice · 500 Topics' },
  'cue-duel': { title: 'Cue Card Duel', skill: 'Speaking' },
  'echo-relay': { title: 'Echo Relay', skill: 'Listening · Speaking' },
  'paraphrase-clash': { title: 'Paraphrase Clash', skill: 'Reading · Writing' },
  'campus-3d': { title: 'Campus Quest 3D', skill: 'Listening · Map' },
};

export async function buildRoomInlineCard(roomCodeRaw, fallbackSenderName = 'Player', cardEnv = {}) {
  const code = normalizeRoomCode(roomCodeRaw);
  const room = code
    ? await db.select().from(gameRooms).where(eq(gameRooms.roomCode, code)).get()
    : null;
  const meta = GAME_CARD_META[room?.gameId || 'arch-ping'] || GAME_CARD_META['arch-ping'];

  let hostName = fallbackSenderName || 'Player';
  let hostRank = 'Bronze';
  let hostTokens = 0;
  let hostBand;
  let hostSeed = code || 'host';
  let roomTheme = 'frost_glass';
  let avatarFrame = 'clean_ring';
  let hostSlots = normalizeCardSlots({}, roomTheme);
  let oppName = '';
  let oppRank = '';
  let oppSeed = 'opp';
  let hostAvatarUrl = '';
  let oppAvatarUrl = '';

  if (room) {
    const hostId = Number(room.hostUserId);
    hostSeed = String(hostId);
    const host = await db.select().from(users).where(eq(users.telegramId, hostId)).get();
    const hp = await db.select().from(gameProfiles).where(eq(gameProfiles.userId, hostId)).get();
    if (host) {
      hostName = [host.firstName, host.lastName].filter(Boolean).join(' ').trim() || hostName;
      hostAvatarUrl = host.photoUrl || '';
    }
    if (hp) {
      hostRank = hp.rankTier || 'Bronze';
      hostTokens = Number(hp.tokens || 0);
      roomTheme = hp.roomCardTheme || 'frost_glass';
      avatarFrame = hp.avatarFrame || 'clean_ring';
      hostSlots = normalizeCardSlots(hp.cardSlotsJson, roomTheme);
    }
    hostBand = resolveDisplayBand(host, hp);
    const parts = await db
      .select()
      .from(gameParticipants)
      .where(eq(gameParticipants.roomCode, code))
      .all();
    const guest = (parts || []).find((p) => Number(p.userId) !== hostId);
    if (guest) {
      const guestId = Number(guest.userId);
      oppSeed = String(guestId);
      const gu = await db.select().from(users).where(eq(users.telegramId, guestId)).get();
      const gp = await db.select().from(gameProfiles).where(eq(gameProfiles.userId, guestId)).get();
      oppName = gu ? [gu.firstName, gu.lastName].filter(Boolean).join(' ').trim() : 'Opponent';
      oppRank = gp?.rankTier || 'Bronze';
      oppAvatarUrl = gu?.photoUrl || '';
    }
  }

  const joinUrl = buildMiniAppDeepLink(`room_${code}`, {
    shortName: cardEnv.MINI_APP_SHORT_NAME || '',
  });

  const rulesPill = room?.configJson ? formatRoomRulesPill(room.configJson) : meta.skill;

  // InlineQueryResultPhoto requires JPEG (image/jpeg)
  const cardUrl = buildExternalCardImageUrl(
    'room',
    {
      roomCode: code,
      gameTitle: meta.title,
      skillLabel: rulesPill,
      rules: rulesPill,
      hostName,
      hostRank,
      hostTokens,
      hostBand: typeof hostBand === 'number' ? hostBand : undefined,
      hostSeed,
      hostAvatarUrl,
      theme: pickPaletteTheme(hostSlots, roomTheme),
      frame: avatarFrame,
      deco: hostSlots.avatarDeco,
      np: hostSlots.nameplate,
      crown: hostSlots.cardCrown,
      bg: hostSlots.backdrop,
      opponentName: oppName,
      opponentRank: oppRank,
      opponentSeed: oppSeed,
      opponentAvatarUrl: oppAvatarUrl,
      rewardTokens: 30,
      v: '306',
    },
    cardEnv,
    { format: 'jpg' }
  );

  const caption = [
    `<b>${escapeHtml(hostName)}</b> invited you to <b>${escapeHtml(meta.title)}</b> · Room <code>${escapeHtml(code)}</code>`,
    '',
    oppName
      ? `<b>${escapeHtml(hostName)}</b> vs <b>${escapeHtml(oppName)}</b>`
      : 'Open seat waiting for you · Live voice inside Premium Academic',
  ].join('\n');

  // Single clear room CTA (no duplicate Open Bot button)
  const replyMarkup = {
    inline_keyboard: [[{ text: `Join Room · ${code}`, url: joinUrl }]],
  };

  const articleResult = {
    type: 'article',
    id: `room_${code}`,
    title: `Join ${meta.title} · Room ${code}`,
    description: `${hostName} invited you to Room ${code} on Premium Academic.`,
    input_message_content: {
      message_text: caption,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    },
    reply_markup: replyMarkup,
  };

  const photoResult = cardUrl
    ? {
        type: 'photo',
        id: `room_${code}`,
        photo_url: cardUrl,
        thumbnail_url: cardUrl,
        photo_width: 800,
        photo_height: 420,
        title: `Join ${meta.title} · Room ${code}`,
        description: `${hostName} is waiting inside Room ${code}.`,
        caption,
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
      }
    : null;

  return {
    result: photoResult || articleResult,
    articleResult,
    hasPhotoCard: Boolean(photoResult),
    cardUrl,
    fallbackUrl: joinUrl,
    roomCode: code,
    gameTitle: meta.title,
  };
}

export async function buildFriendInlineCard(userIdRaw, fallbackSenderName = 'Player', cardEnv = {}) {
  const uid = Number(userIdRaw || 0);
  const u = uid > 0 ? await db.select().from(users).where(eq(users.telegramId, uid)).get() : null;
  const gp = uid > 0 ? await db.select().from(gameProfiles).where(eq(gameProfiles.userId, uid)).get() : null;
  const displayName = u
    ? [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || fallbackSenderName
    : fallbackSenderName;
  const rankTier = gp?.rankTier || 'Bronze';
  const tokens = Number(gp?.tokens || 0);
  const profileTheme = gp?.profileCardTheme || 'frost_glass';
  const avatarFrame = gp?.avatarFrame || 'clean_ring';
  const profileSlots = normalizeCardSlots(gp?.cardSlotsJson, profileTheme);

  const friendUrl = buildMiniAppDeepLink(`friend_${uid}`, {
    shortName: cardEnv.MINI_APP_SHORT_NAME || '',
  });

  const cardUrl = buildExternalCardImageUrl(
    'friend',
    {
      fromName: displayName,
      username: u?.username || '',
      rankTier,
      tokens,
      xp: Number(gp?.arcadeXp || 0),
      band: resolveDisplayBand(u, gp),
      theme: pickPaletteTheme(profileSlots, profileTheme),
      frame: avatarFrame,
      deco: profileSlots.avatarDeco,
      np: profileSlots.nameplate,
      crown: profileSlots.cardCrown,
      bg: profileSlots.backdrop,
      avatarUrl: u?.photoUrl || '',
      userSeed: String(uid || displayName),
      v: '306',
    },
    cardEnv,
    { format: 'jpg' }
  );

  const caption = [
    `<b>${escapeHtml(displayName)}</b> wants to connect with you on <b>Premium Academic</b>.`,
    '',
    `${escapeHtml(rankTier)} Tier · ${tokens} Coins`,
  ].join('\n');

  // Strict friend-only CTA (never Open Game Arena or duplicate Open Bot)
  const replyMarkup = {
    inline_keyboard: [[{ text: 'View Profile & Add Friend', url: friendUrl }]],
  };

  const articleResult = {
    type: 'article',
    id: `friend_${uid}`,
    title: `${displayName} · Premium Academic Profile`,
    description: 'Send your Profile Card with View Profile & Add Friend button.',
    input_message_content: {
      message_text: caption,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    },
    reply_markup: replyMarkup,
  };

  const photoResult = cardUrl
    ? {
        type: 'photo',
        id: `friend_${uid}`,
        photo_url: cardUrl,
        thumbnail_url: cardUrl,
        photo_width: 800,
        photo_height: 420,
        title: `${displayName} · Premium Academic Profile`,
        description: 'Send your Profile Card with View Profile & Add Friend button.',
        caption,
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
      }
    : null;

  return {
    result: photoResult || articleResult,
    articleResult,
    hasPhotoCard: Boolean(photoResult),
    cardUrl,
    fallbackUrl: friendUrl,
  };
}

/**
 * Prepares a one-tap Telegram Bot API 8.0 PreparedInlineMessage so the Mini App
 * calls Telegram.WebApp.shareMessage(preparedMessageId) without leaving the app.
 */
export async function handlePrepareShareCard(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const kind = String(payload.kind || 'room').trim().toLowerCase();
  const cardEnv = await resolveCardRendererEnv(ctx);
  const senderName = [auth.firstName, auth.lastName].filter(Boolean).join(' ').trim() || 'Player';

  if (!cardEnv.CARD_RENDER_BASE_URL || !cardEnv.CARD_RENDER_SECRET) {
    console.warn('prepareShareCard: card renderer config missing in tgcloud KV/env', {
      hasBaseUrl: Boolean(cardEnv.CARD_RENDER_BASE_URL),
      hasSecret: Boolean(cardEnv.CARD_RENDER_SECRET),
    });
  }

  let built;
  if (kind === 'friend') {
    built = await buildFriendInlineCard(auth.telegramId, senderName, cardEnv);
  } else {
    const code = normalizeRoomCode(payload.roomCode || payload.code);
    if (!code || code.length < 4) {
      return { ok: false, error: 'Invalid room code.' };
    }
    built = await buildRoomInlineCard(code, senderName, cardEnv);
  }

  const stamp = Date.now().toString(36);
  const uniqueId = `prep_${built.result.id}_${stamp}`.slice(0, 64);
  const preparedResult = {
    ...built.result,
    id: uniqueId,
  };

  try {
    const prepared = await api.savePreparedInlineMessage({
      user_id: auth.telegramId,
      result: preparedResult,
      allow_user_chats: true,
      allow_group_chats: kind !== 'friend',
    });

    return {
      ok: true,
      preparedMessageId: String(prepared?.id || ''),
      expirationDate: Number(prepared?.expiration_date || 0),
      hasPhotoCard: built.hasPhotoCard,
      cardUrl: built.cardUrl || null,
      fallbackUrl: built.fallbackUrl,
    };
  } catch (err) {
    const photoErrCode = Number(err?.code || 0);
    const photoErrDesc = String(err?.description || err?.message || 'savePreparedInlineMessage failed');
    console.error('prepareShareCard: primary savePreparedInlineMessage failed', {
      kind,
      hasPhotoCard: built.hasPhotoCard,
      code: photoErrCode,
      description: photoErrDesc,
    });

    // If photo card failed (e.g., transient fetch timeout), retry with rich context article
    // so Telegram.WebApp.shareMessage still works inside the Mini App (never a generic promo ad!)
    if (built.hasPhotoCard && built.articleResult) {
      try {
        const retryPrepared = await api.savePreparedInlineMessage({
          user_id: auth.telegramId,
          result: {
            ...built.articleResult,
            id: `prep_txt_${built.articleResult.id}_${stamp}`.slice(0, 64),
          },
          allow_user_chats: true,
          allow_group_chats: kind !== 'friend',
        });
        return {
          ok: true,
          preparedMessageId: String(retryPrepared?.id || ''),
          expirationDate: Number(retryPrepared?.expiration_date || 0),
          hasPhotoCard: false,
          photoError: photoErrDesc,
          fallbackUrl: built.fallbackUrl,
        };
      } catch (retryErr) {
        console.error('prepareShareCard: article retry also failed', {
          code: Number(retryErr?.code || 0),
          description: String(retryErr?.description || retryErr?.message || ''),
        });
      }
    }

    return {
      ok: false,
      errorCode: photoErrCode,
      error: photoErrDesc,
      hasPhotoCard: built.hasPhotoCard,
      fallbackUrl: built.fallbackUrl,
    };
  }
}
