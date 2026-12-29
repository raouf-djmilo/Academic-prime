// Telegram Inline Mode Handler (tgcloud/handlers/inline_query.js) — Revision 22.6
// Shares contextual Room Invite (`room_CODE`) or Profile/Friend (`friend_USERID`) cards
// with multilingual Premium Academic branding and distinct single-purpose CTAs.
import { api, kv } from 'sdk';
import { buildMiniAppDeepLink, escapeHtml } from '../lib/botUx.js';
import { resolveCardRendererEnv } from '../lib/cardConfig.js';
import { buildFriendInlineCard, buildRoomInlineCard } from '../lib/shareCards.js';
import {
  INLINE_CACHE_TIME_SEC,
  INLINE_MAX_RESULTS,
  formatCourseStartParam,
  searchCatalogSnapshotForInline,
} from '../lib/courseEngine.js';

const KV_CATALOG_JSON_KEY = 'courses:catalog_json';

export default async function (inlineQuery, ctx = {}) {
  if (!inlineQuery?.id) return;
  const cardEnv = await resolveCardRendererEnv(ctx);
  const q = String(inlineQuery.query || '').trim();
  const senderName =
    [inlineQuery.from?.first_name, inlineQuery.from?.last_name].filter(Boolean).join(' ').trim() ||
    'Player';
  const results = [];
  let isPersonal = true;
  let cacheTime = 5;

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
    } else {
      // 3) v43.3 Inline Micro-Course Search (KV snapshot ONLY — 0 SQL JOIN, cache_time: 300)
      const snap = await kv.get(KV_CATALOG_JSON_KEY).catch(() => null);
      const snapItems = snap && typeof snap === 'object' && Array.isArray(snap.items) ? snap.items : [];
      const matched = searchCatalogSnapshotForInline(snapItems, q, INLINE_MAX_RESULTS);
      const shortName = cardEnv.MINI_APP_SHORT_NAME || 'play';
      for (const item of matched) {
        const startParam = formatCourseStartParam(item.slug);
        const courseUrl = buildMiniAppDeepLink(startParam, { shortName });
        const priceLabel =
          item.accessType === 'free'
            ? 'Free'
            : item.accessType === 'coins'
            ? `${Number(item.priceCoins || 0)} Coins`
            : item.accessType === 'signature'
            ? `${Number(item.priceStars || 0)} Stars (PRO -40%)`
            : `${Number(item.priceStars || 0)} Stars (PRO Free)`;
        results.push({
          type: 'article',
          id: `course_${String(item.courseId).slice(0, 48)}`,
          title: String(item.title || 'Course').slice(0, 64),
          description: `${item.level || 'B2'} · ${priceLabel} · ${Number(item.lessonCount || 0)} lessons`.slice(0, 120),
          input_message_content: {
            message_text: [
              `<b>${escapeHtml(item.title)}</b> (${escapeHtml(item.level || 'B2')})`,
              escapeHtml(item.subtitle || ''),
              `Price: <b>${escapeHtml(priceLabel)}</b> · ${Number(item.vocabCount || 0)} FSRS words`,
            ]
              .filter(Boolean)
              .join('\n'),
            parse_mode: 'HTML',
            disable_web_page_preview: true,
          },
          reply_markup: {
            inline_keyboard: [[{ text: 'Open Course', url: courseUrl }]],
          },
        });
      }
      if (results.length > 0) {
        isPersonal = false;
        cacheTime = INLINE_CACHE_TIME_SEC;
      }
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
