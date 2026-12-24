// Telegram Inline Mode Handler (tgcloud/handlers/inline_query.js) — Revision 22.5
// Allows sharing rich interactive VS Room cards & Friend Request cards to ANY Telegram chat
// via @premium_academic_bot room_CODE or @premium_academic_bot friend_USERID.
import { api } from 'sdk';
import { BOT_USERNAME, buildMiniAppDeepLink } from '../lib/botUx.js';
import { resolveCardRendererEnv } from '../lib/cardConfig.js';
import { buildFriendInlineCard, buildRoomInlineCard } from '../lib/shareCards.js';

export default async function (inlineQuery, ctx = {}) {
  if (!inlineQuery?.id) return;
  const cardEnv = await resolveCardRendererEnv(ctx);
  const q = String(inlineQuery.query || '').trim();
  const senderName =
    [inlineQuery.from?.first_name, inlineQuery.from?.last_name].filter(Boolean).join(' ').trim() ||
    'Player';
  const results = [];

  // 1) Inline Room Invite Card: @premium_academic_bot room_L9PD7F
  if (/^room_[A-Za-z0-9]{4,10}$/i.test(q)) {
    const built = await buildRoomInlineCard(q, senderName, cardEnv);
    results.push(built.result);
  }

  // 2) Inline Friend Request Card: @premium_academic_bot friend_829963074
  if (/^friend_\d{3,15}$/i.test(q)) {
    const uid = Number(q.replace(/^friend_/i, ''));
    const built = await buildFriendInlineCard(uid, senderName, cardEnv);
    results.push(built.result);
  }

  // Default fallback when user opens @premium_academic_bot with empty query
  if (results.length === 0) {
    results.push({
      type: 'article',
      id: 'open_arena',
      title: 'Premium Academic Game Arena',
      description: 'Open Premium Academic IELTS competitive games inside Telegram.',
      input_message_content: {
        message_text:
          '<b>Premium Academic IELTS Arena</b>\nChallenge your Telegram contacts to speaking, listening, and vocabulary duels with live voice.',
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      },
      reply_markup: {
        inline_keyboard: [
          [{ text: 'Open Game Arena', url: buildMiniAppDeepLink('') }],
          [{ text: 'Open Bot', url: `https://t.me/${BOT_USERNAME}` }],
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
