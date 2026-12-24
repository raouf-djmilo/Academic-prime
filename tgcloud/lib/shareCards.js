// Shared Rich Card Builder & Telegram Bot API 8.0 savePreparedInlineMessage Handler (Revision 22.5)
// Powers BOTH:
//   1) One-tap native sharing via endpoints/prepareShareCard -> Telegram.WebApp.shareMessage()
//   2) Classic Telegram Inline Mode via handlers/inline_query (@premium_academic_bot room_CODE / friend_ID)
import { api, db } from 'sdk';
import { eq } from 'sdk/db';
import { gameParticipants, gameProfiles, gameRooms, users } from '../schema.js';
import { BOT_USERNAME, buildMiniAppDeepLink, escapeHtml } from './botUx.js';
import { resolveCardRendererEnv } from './cardConfig.js';
import { normalizeRoomCode } from './gameHandlers.js';
import { buildExternalCardImageUrl } from './inviteCards.js';
import { requireAuthUser } from './profileSync.js';

export const GAME_CARD_META = {
  'arch-ping': { title: 'Vocab Sprint', skill: 'Reading · Writing' },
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
  let hostSeed = code || 'host';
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
    }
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

  const joinUrl = buildMiniAppDeepLink(`room_${code}`);
  const botUrl = `https://t.me/${BOT_USERNAME}?start=room_${code}`;
  // InlineQueryResultPhoto strictly requires JPEG (image/jpeg)
  const cardUrl = buildExternalCardImageUrl(
    'room',
    {
      roomCode: code,
      gameTitle: meta.title,
      skillLabel: meta.skill,
      hostName,
      hostRank,
      hostTokens,
      hostSeed,
      hostAvatarUrl,
      opponentName: oppName,
      opponentRank: oppRank,
      opponentSeed: oppSeed,
      opponentAvatarUrl: oppAvatarUrl,
      rewardTokens: 30,
    },
    cardEnv,
    { format: 'jpg' }
  );

  const caption = [
    `<b>${escapeHtml(meta.title)}</b> · Room <code>${escapeHtml(code)}</code>`,
    '',
    oppName
      ? `<b>${escapeHtml(hostName)}</b> vs <b>${escapeHtml(oppName)}</b>`
      : `<b>${escapeHtml(hostName)}</b> vs <i>Open Seat (Waiting for you)</i>`,
    `${escapeHtml(meta.skill)} · Live voice inside Premium Academic`,
  ].join('\n');

  const replyMarkup = {
    inline_keyboard: [
      [{ text: `Join Room ${code}`, url: joinUrl }],
      [{ text: 'Open Bot', url: botUrl }],
    ],
  };

  const result = cardUrl
    ? {
        type: 'photo',
        id: `room_${code}`,
        photo_url: cardUrl,
        thumbnail_url: cardUrl,
        photo_width: 800,
        photo_height: 420,
        title: `Invite to ${meta.title} (${code})`,
        description: `${hostName} is waiting inside Room ${code}. Tap to send VS card.`,
        caption,
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
      }
    : {
        type: 'article',
        id: `room_${code}`,
        title: `Invite to ${meta.title} · Room ${code}`,
        description: 'Send interactive Join Room button to your friend in Telegram.',
        input_message_content: {
          message_text: caption,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        },
        reply_markup: replyMarkup,
      };

  return {
    result,
    hasPhotoCard: Boolean(cardUrl),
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
  const friendUrl = buildMiniAppDeepLink(`friend_${uid}`);
  const botUrl = `https://t.me/${BOT_USERNAME}?start=friend_${uid}`;

  const cardUrl = buildExternalCardImageUrl(
    'friend',
    {
      fromName: displayName,
      username: u?.username || '',
      rankTier,
      tokens,
      avatarUrl: u?.photoUrl || '',
      userSeed: String(uid || displayName),
    },
    cardEnv,
    { format: 'jpg' }
  );

  const caption = [
    '<b>Premium Academic Friend Invite</b>',
    '',
    `<b>${escapeHtml(displayName)}</b> (${escapeHtml(rankTier)} · ${tokens} Tokens) wants to add you as a friend.`,
    'Tap below to open your Friends tab inside Telegram.',
  ].join('\n');

  const replyMarkup = {
    inline_keyboard: [
      [{ text: 'Accept & Open Mini App', url: friendUrl }],
      [{ text: 'Open Bot', url: botUrl }],
    ],
  };

  const result = cardUrl
    ? {
        type: 'photo',
        id: `friend_${uid}`,
        photo_url: cardUrl,
        thumbnail_url: cardUrl,
        photo_width: 800,
        photo_height: 420,
        title: `Friend Invite from ${displayName}`,
        description: 'Send interactive friend card with Accept button.',
        caption,
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
      }
    : {
        type: 'article',
        id: `friend_${uid}`,
        title: `Friend Invite · ${displayName}`,
        description: 'Send an interactive Friend Request button inside Telegram.',
        input_message_content: {
          message_text: caption,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        },
        reply_markup: replyMarkup,
      };

  return {
    result,
    hasPhotoCard: Boolean(cardUrl),
    cardUrl,
    fallbackUrl: friendUrl,
  };
}

/**
 * Prepares a one-tap Telegram Bot API 8.0 PreparedInlineMessage so the Mini App
 * can call Telegram.WebApp.shareMessage(preparedMessageId) directly.
 */
export async function handlePrepareShareCard(ctx, payload = {}) {
  const auth = requireAuthUser(ctx);
  const kind = String(payload.kind || 'room').trim().toLowerCase();
  const cardEnv = await resolveCardRendererEnv(ctx);
  const senderName = [auth.firstName, auth.lastName].filter(Boolean).join(' ').trim() || 'Player';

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

  const uniqueId = `prep_${built.result.id}_${Date.now().toString(36)}`.slice(0, 64);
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
      fallbackUrl: built.fallbackUrl,
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: Number(err?.code || 0),
      error: String(err?.description || err?.message || 'Prepared share is not available yet.'),
      hasPhotoCard: built.hasPhotoCard,
      fallbackUrl: built.fallbackUrl,
    };
  }
}
