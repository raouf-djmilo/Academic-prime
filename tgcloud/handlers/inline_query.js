// Telegram Inline Mode Handler (tgcloud/handlers/inline_query.js) — Revision 22.6
// Shares contextual Room Invite (`room_CODE`) or Profile/Friend (`friend_USERID`) cards
// with multilingual Premium Academic branding and distinct single-purpose CTAs.
import { api } from 'sdk';
import { buildMiniAppDeepLink } from '../lib/botUx.js';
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
  const isPersonal = true;
  const cacheTime = 5;

  try {
    // 1) Inline Room Invite Card: @premium_academic_bot room_L9PD7F
    if (/^room_[A-Za-z0-9]{4,10}$/i.test(q)) {
      const built = await buildRoomInlineCard(q, senderName, cardEnv);
      results.push(built.result);
    } else if (/^friend_\d{3,15}$/i.test(q)) {
      // 2) Inline Friend / Profile Card: @premium_academic_bot friend_829963074
      const uid = Number(q.replace(/^friend_/i, ''));
      const built = await buildFriendInlineCard(uid, senderName, cardEnv);
      results.push(built.result);
    }
  } catch (err) {
    console.error('inline_query card builder error', {
      query: q,
      error: String(err?.message || err),
    });
  }

  // Default fallback only when user explicitly invokes @premium_academic_bot with empty query
  if (results.length === 0) {
    const appUrl = buildMiniAppDeepLink('arena', {
      shortName: cardEnv.MINI_APP_SHORT_NAME || '',
    });
    results.push({
      type: 'article',
      id: 'open_premium_academic',
      title: 'Premium Academic · Language Arena',
      description: 'Open Premium Academic multiplayer language rooms inside Telegram.',
      input_message_content: {
        message_text:
          '<b>Premium Academic</b>\nPractice languages with live voice, head-to-head challenges, and friends inside Telegram.',
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      },
      reply_markup: {
        inline_keyboard: [[{ text: 'Open Premium Academic', url: appUrl }]],
      },
    });
  }

  try {
    await api.answerInlineQuery({
      inline_query_id: inlineQuery.id,
      results,
      cache_time: cacheTime,
      is_personal: isPersonal,
    });
  } catch (err) {
    console.warn('inline_query answerInlineQuery failed', {
      code: Number(err?.code || 0),
      description: String(err?.description || err?.message || ''),
    });
  }
}
