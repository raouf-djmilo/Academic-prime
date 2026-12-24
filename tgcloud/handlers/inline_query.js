// Telegram Inline Mode Handler (tgcloud/handlers/inline_query.js) — Revision 21
// Allows sharing rich interactive VS Room cards & Friend Request cards to ANY Telegram chat
// via @premium_academic_bot room_CODE or @premium_academic_bot friend_USERID (never dead plain URLs).
import { api, db } from 'sdk';
import { eq } from 'sdk/db';
import { gameParticipants, gameProfiles, gameRooms, users } from '../schema.js';
import { BOT_USERNAME, buildMiniAppDeepLink, escapeHtml } from '../lib/botUx.js';
import { normalizeRoomCode } from '../lib/gameHandlers.js';
import { buildExternalCardImageUrl } from '../lib/inviteCards.js';

const GAME_META = {
  'arch-ping': { title: 'Vocab Sprint', skill: 'Reading · Writing' },
  'cue-duel': { title: 'Cue Card Duel', skill: 'Speaking' },
  'echo-relay': { title: 'Echo Relay', skill: 'Listening · Speaking' },
  'paraphrase-clash': { title: 'Paraphrase Clash', skill: 'Reading · Writing' },
  'campus-3d': { title: 'Campus Quest 3D', skill: 'Listening · Map' },
};

export default async function (inlineQuery, ctx = {}) {
  if (!inlineQuery?.id) return;
  const env = (ctx && ctx.env) || (typeof process !== 'undefined' && process.env ? process.env : {});
  const q = String(inlineQuery.query || '').trim();
  const senderName = [inlineQuery.from?.first_name, inlineQuery.from?.last_name]
    .filter(Boolean)
    .join(' ')
    .trim() || 'Player';
  const results = [];

  // 1) Inline Room Invite Card: @premium_academic_bot room_L9PD7F
  if (/^room_[A-Za-z0-9]{4,10}$/i.test(q)) {
    const code = normalizeRoomCode(q);
    const room = await db.select().from(gameRooms).where(eq(gameRooms.roomCode, code)).get();
    const meta = GAME_META[room?.gameId || 'arch-ping'] || GAME_META['arch-ping'];
    let hostName = senderName;
    let hostRank = 'Bronze';
    let hostTokens = 0;
    let oppName = '';
    let hostAvatarUrl = '';
    let oppAvatarUrl = '';
    if (room) {
      const host = await db.select().from(users).where(eq(users.telegramId, Number(room.hostUserId))).get();
      const hp = await db.select().from(gameProfiles).where(eq(gameProfiles.userId, Number(room.hostUserId))).get();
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
      const guest = (parts || []).find((p) => Number(p.userId) !== Number(room.hostUserId));
      if (guest) {
        const gu = await db.select().from(users).where(eq(users.telegramId, Number(guest.userId))).get();
        oppName = gu ? [gu.firstName, gu.lastName].filter(Boolean).join(' ').trim() : 'Opponent';
        oppAvatarUrl = gu?.photoUrl || '';
      }
    }

    const joinUrl = buildMiniAppDeepLink(`room_${code}`);
    const botUrl = `https://t.me/${BOT_USERNAME}?start=room_${code}`;
    const cardUrl = buildExternalCardImageUrl(
      'room',
      {
        roomCode: code,
        gameTitle: meta.title,
        skillLabel: meta.skill,
        hostName,
        hostRank,
        hostTokens,
        hostAvatarUrl,
        opponentName: oppName,
        opponentAvatarUrl: oppAvatarUrl,
      },
      env
    );

    const caption = [
      `<b>${escapeHtml(meta.title)}</b> · Room <code>${escapeHtml(code)}</code>`,
      '',
      oppName
        ? `<b>${escapeHtml(hostName)}</b> vs <b>${escapeHtml(oppName)}</b>`
        : `<b>${escapeHtml(hostName)}</b> vs <i>Open Seat (Waiting for you)</i>`,
      `${escapeHtml(meta.skill)} · Live voice inside Telegram Mini App`,
    ].join('\n');

    const replyMarkup = {
      inline_keyboard: [
        [{ text: `Join Room ${code}`, url: joinUrl }],
        [{ text: 'Start Bot', url: botUrl }],
      ],
    };

    if (cardUrl) {
      results.push({
        type: 'photo',
        id: `room_${code}`,
        photo_url: cardUrl,
        thumbnail_url: cardUrl,
        title: `Invite to ${meta.title} (${code})`,
        description: `${hostName} is waiting inside Room ${code}. Tap to send VS card.`,
        caption,
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
      });
    } else {
      results.push({
        type: 'article',
        id: `room_${code}`,
        title: `Invite to ${meta.title} · Room ${code}`,
        description: `Send interactive Join Room button to your friend in Telegram.`,
        input_message_content: {
          message_text: caption,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        },
        reply_markup: replyMarkup,
      });
    }
  }

  // 2) Inline Friend Request Card: @premium_academic_bot friend_829963074
  if (/^friend_\d{3,15}$/i.test(q)) {
    const uid = Number(q.replace(/^friend_/i, ''));
    const u = uid > 0 ? await db.select().from(users).where(eq(users.telegramId, uid)).get() : null;
    const gp = uid > 0 ? await db.select().from(gameProfiles).where(eq(gameProfiles.userId, uid)).get() : null;
    const displayName = u
      ? [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || senderName
      : senderName;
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
        userSeed: String(uid),
      },
      env
    );

    const caption = [
      `<b>BandQuest Friend Invite</b>`,
      '',
      `<b>${escapeHtml(displayName)}</b> (${escapeHtml(rankTier)} · ${tokens} Tokens) wants to add you as a friend.`,
      'Tap below to open your Friends tab inside Telegram.',
    ].join('\n');

    const replyMarkup = {
      inline_keyboard: [
        [{ text: 'Accept & Open Mini App', url: friendUrl }],
        [{ text: 'Start Bot', url: botUrl }],
      ],
    };

    if (cardUrl) {
      results.push({
        type: 'photo',
        id: `friend_${uid}`,
        photo_url: cardUrl,
        thumbnail_url: cardUrl,
        title: `Friend Invite from ${displayName}`,
        description: `Send interactive friend card with Accept button.`,
        caption,
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
      });
    } else {
      results.push({
        type: 'article',
        id: `friend_${uid}`,
        title: `Friend Invite · ${displayName}`,
        description: `Send an interactive Friend Request button inside Telegram.`,
        input_message_content: {
          message_text: caption,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        },
        reply_markup: replyMarkup,
      });
    }
  }

  // Default fallback when user opens @premium_academic_bot with empty query
  if (results.length === 0) {
    results.push({
      type: 'article',
      id: 'open_arena',
      title: 'BandQuest Game Arena',
      description: 'Open BandQuest IELTS competitive games inside Telegram.',
      input_message_content: {
        message_text: '<b>BandQuest IELTS Arena</b>\nChallenge your Telegram contacts to speaking, listening, and vocabulary duels with live voice.',
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      },
      reply_markup: {
        inline_keyboard: [
          [{ text: 'Open Game Arena', url: buildMiniAppDeepLink('') }],
          [{ text: 'Start Bot', url: `https://t.me/${BOT_USERNAME}` }],
        ],
      },
    });
  }

  try {
    await api.answerInlineQuery({
      inline_query_id: inlineQuery.id,
      results,
      cache_time: 5,
      is_personal: true,
    });
  } catch {
    // ignore expired inline query
  }
}
