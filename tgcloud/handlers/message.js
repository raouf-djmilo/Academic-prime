// Telegram Serverless Update Handler (handlers/message.js)
// Official commands: /start, /app, /drill, /speak, /stats, /help + voice notes & text analysis.
import { db, api } from 'sdk';
import { eq, sql } from 'sdk/db';
import { users, speakingSubmissions, gameRooms, gameProfiles } from '../schema.js';
import { evaluateSpeakingRuleBased } from '../lib/ielts.js';
import { recordStreakActivity } from '../lib/streakEngine.js';
import { fulfillStarsOrderAtomic, handleStarsRefundAtomic } from '../lib/ticketWallet.js';
import { handleCoursesCommand, sendCourseMicroQuiz } from '../lib/courseBot.js';
import {
  BOT_USERNAME,
  buildDrillKeyboard,
  buildHelpMessage,
  buildLaunchRow,
  buildMuteMenuKeyboard,
  buildQuickActionKeyboard,
  buildRemindersStatusMessage,
  buildSpeakingPromptMessage,
  buildStatsMessage,
  buildWebAppUrl,
  ensureBotSetup,
  ensureUserRecord,
  escapeHtml,
  formatDrillMessage,
  pickRandomDrill,
  pickRandomSpeakingPrompt,
} from '../lib/botUx.js';

function matchCommand(text, name) {
  return new RegExp(`^\\/${name}(?:@[A-Za-z0-9_]+)?(?:\\s|$)`, 'i').test(text);
}

export default async function (message) {
  if (!message || !message.from || !message.chat) return;

  // Ensure bottom-left Mini App menu button + official slash commands are registered (cached in SQLite)
  await ensureBotSetup();

  const chatId = message.chat.id;
  const text = (message.text || '').trim();
  const isVoice = Boolean(message.voice);

  const { isNew, userId, firstName, userRow, skillRow, now } = await ensureUserRecord(
    message.from,
    { touchStreak: false }
  );
  const safeName = escapeHtml(firstName);

  // Telegram Stars (XTR) Successful Payment Fulfillment (Atomic & Idempotent via economy_ledger)
  if (message.successful_payment) {
    const sp = message.successful_payment;
    const result = await fulfillStarsOrderAtomic(
      db,
      {
        orderId: sp.invoice_payload,
        userId,
        telegramChargeId: sp.telegram_payment_charge_id,
        providerChargeId: sp.provider_payment_charge_id,
        totalAmount: sp.total_amount,
        currency: sp.currency,
      },
      now
    );
    if (result.ok && result.item) {
      const rewardLine = result.isBundle
        ? `<b>${escapeHtml(result.bundleTitle || result.item.title || 'Course Bundle')}</b> unlocked <b>${Number(result.unlockedCount || result.courseIds?.length || 1)}</b> courses permanently${
            Number(result.vocabAdded || 0) > 0
              ? ` (+<b>${Number(result.vocabAdded)}</b> words added to Words FSRS).`
              : '.'
          }`
        : result.isCourse
        ? `<b>${escapeHtml(result.courseTitle || result.item.title || 'Course')}</b> is now unlocked permanently${
            Number(result.vocabAdded || 0) > 0
              ? ` (+<b>${Number(result.vocabAdded)}</b> words added to Words FSRS).`
              : '.'
          }`
        : result.item.proDays > 0
        ? `<b>Academic PRO · 30d</b> is now active for <b>${result.wallet?.proDaysLeft || result.item.proDays} days</b> (5 Gold/day · 10 Silver/day · 10,000 Coins · 1.5x · Ad-Free — 1,190 Stars).`
        : result.item.goldenTickets > 0
        ? `<b>+${result.item.goldenTickets} Golden Tickets</b> added to your wallet (Total: <b>${result.wallet?.goldenTickets ?? result.item.goldenTickets}</b>).`
        : `<b>+${result.item.streakFreezes} Streak Freeze</b> added to protect your study streak.`;
      await api
        .sendMessage({
          chat_id: chatId,
          text: [
            `<b>Payment Confirmed (${Number(sp.total_amount || 0)} Stars)</b>`,
            '',
            rewardLine,
            '',
            'Tap below to return to your Mini App.',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [buildLaunchRow('Open Premium Academic')],
          },
        })
        .catch(() => {});
    }
    return;
  }

  // Telegram Stars (XTR) Refund Webhook Handling (v41.1 — Atomic & Idempotent)
  if (message.refunded_payment) {
    const rp = message.refunded_payment;
    const refundRes = await handleStarsRefundAtomic(
      db,
      {
        orderId: rp.invoice_payload,
        userId,
        telegramChargeId: rp.telegram_payment_charge_id,
        totalAmount: rp.total_amount,
        currency: rp.currency,
      },
      now
    );
    if (refundRes.ok && !refundRes.alreadyRefunded) {
      await api
        .sendMessage({
          chat_id: chatId,
          text: [
            `<b>Stars Refund Processed (${Number(rp.total_amount || 0)} Stars)</b>`,
            '',
            refundRes.isBundle
              ? 'Your Telegram Stars payment was refunded and access to all courses in this bundle has been revoked.'
              : refundRes.isCourse
              ? 'Your Telegram Stars payment was refunded and course access has been revoked.'
              : 'Your Telegram Stars payment was refunded and your ticket wallet has been updated.',
          ].join('\n'),
          parse_mode: 'HTML',
        })
        .catch(() => {});
    }
    return;
  }

  // /start — Deep Links (room_CODE / friend_USERID / friends), Onboarding, or Returning User Dashboard
  if (matchCommand(text, 'start')) {
    if (userRow && (Number(userRow.botBlocked || 0) === 1 || userRow.lastNotifStage === 'dormant')) {
      await db
        .update(users)
        .set({
          botBlocked: 0,
          ...(userRow.lastNotifStage === 'dormant'
            ? { lastNotifStage: '', missedNotifCount: 0 }
            : {}),
        })
        .where(eq(users.telegramId, userId))
        .run();
    }

    const startArg = text.replace(/^\/start(?:@[A-Za-z0-9_]+)?\s*/i, '').trim();
    if (/^room_[A-Za-z0-9]{4,10}$/i.test(startArg)) {
      const code = startArg.replace(/^room_/i, '').toUpperCase();
      const roomRow = await db.select().from(gameRooms).where(eq(gameRooms.roomCode, code)).get();
      let hostLabel = 'A friend';
      if (roomRow) {
        const hostUser = await db
          .select()
          .from(users)
          .where(eq(users.telegramId, Number(roomRow.hostUserId)))
          .get();
        if (hostUser) {
          hostLabel = [hostUser.firstName, hostUser.lastName].filter(Boolean).join(' ').trim() || hostLabel;
        }
      }
      await api.sendMessage({
        chat_id: chatId,
        text: [
          `<b>Match Room ${escapeHtml(code)}</b>`,
          '',
          `<b>${escapeHtml(hostLabel)}</b> invited you to play inside the Premium Academic Mini App with live voice.`,
        ].join('\n'),
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: `Join Room · ${code}`, web_app: { url: buildWebAppUrl(`room_${code}`) } }],
          ],
        },
      });
      return;
    }

    if (/^friend_\d{3,15}$/i.test(startArg) || startArg.toLowerCase() === 'friends') {
      const targetParam = startArg.toLowerCase() === 'friends' ? 'friends' : startArg;
      let inviterLine = 'Open your Friends tab inside Telegram to accept or decline.';
      if (/^friend_\d{3,15}$/i.test(startArg)) {
        const inviterId = Number(startArg.replace(/^friend_/i, ''));
        const inviter = await db.select().from(users).where(eq(users.telegramId, inviterId)).get();
        const gp = await db.select().from(gameProfiles).where(eq(gameProfiles.userId, inviterId)).get();
        if (inviter) {
          const iName = [inviter.firstName, inviter.lastName].filter(Boolean).join(' ').trim() || 'Player';
          const iRank = gp?.rankTier || 'Bronze';
          inviterLine = `<b>${escapeHtml(iName)}</b> (${escapeHtml(iRank)}) wants to add you as a friend on Premium Academic.`;
        }
      }
      await api.sendMessage({
        chat_id: chatId,
        text: ['<b>Friend Request on Premium Academic</b>', '', inviterLine].join('\n'),
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: 'View Profile & Add Friend', web_app: { url: buildWebAppUrl(targetParam) } }],
          ],
        },
      });
      return;
    }

    let greeting;
    if (isNew) {
      greeting = [
        `Welcome to <b>Premium Academic IELTS</b>, <b>${safeName}</b>!`,
        '',
        'Prepare smarter for Band 7.5+ in two simple ways:',
        '• <b>Mini App:</b> Interactive Listening, Reading, Writing, Speaking &amp; FSRS Vocab lessons.',
        '• <b>Right here in Chat:</b> Daily 30-second drills &amp; voice note speaking feedback.',
        '',
        'Tap below to launch your first session.',
      ].join('\n');
    } else {
      const hasProgress = Number(userRow?.xp ?? 0) > 0 && Number(userRow?.currentBand ?? 0) > 0;
      const bandText = hasProgress ? Number(userRow.currentBand).toFixed(1) : '—';
      const target = Number(userRow?.targetBand ?? 7.5).toFixed(1);
      const streak = hasProgress ? Number(userRow?.streakDays ?? 0) : 0;
      const xp = Number(userRow?.xp ?? 0);

      greeting = [
        `Welcome back, <b>${safeName}</b>!`,
        '',
        `Band <b>${bandText}</b> / ${target} · <b>${streak}d</b> Streak · <b>${xp} XP</b>`,
        '',
        'Your full IELTS progress is saved and ready to pick up where you left off.',
      ].join('\n');
    }

    await api.sendMessage({
      chat_id: chatId,
      text: greeting,
      parse_mode: 'HTML',
      reply_markup: buildQuickActionKeyboard(),
    });
    return;
  }

  // /app — Direct Mini App Launch Card
  if (matchCommand(text, 'app')) {
    await api.sendMessage({
      chat_id: chatId,
      text: [
        '🚀 <b>Premium Academic IELTS Mini App</b>',
        '',
        'Open your personalized 4-skill roadmap, FSRS Vocabulary deck, and Speaking fluency studio.',
      ].join('\n'),
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [buildLaunchRow('🚀 Open Premium Academic Mini App')],
      },
    });
    return;
  }

  // /drill (and /daily alias) — Fresh Randomized Band 8.0 Micro-Drill
  if (matchCommand(text, 'drill') || matchCommand(text, 'daily')) {
    const drill = pickRandomDrill();
    await api.sendMessage({
      chat_id: chatId,
      text: formatDrillMessage(drill),
      parse_mode: 'HTML',
      reply_markup: buildDrillKeyboard(drill),
    });
    return;
  }

  // /speak — Random IELTS Speaking Prompt
  if (matchCommand(text, 'speak')) {
    const promptItem = pickRandomSpeakingPrompt();
    await api.sendMessage({
      chat_id: chatId,
      text: buildSpeakingPromptMessage(promptItem),
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🔄 Another Prompt', callback_data: 'speak:prompt' }],
          buildLaunchRow('🎙️ Open Speak Club'),
        ],
      },
    });
    return;
  }

  // /stats — Permanent Band, Skill Breakdown, Streak & XP
  if (matchCommand(text, 'stats')) {
    await api.sendMessage({
      chat_id: chatId,
      text: buildStatsMessage(userRow, skillRow),
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          buildLaunchRow('🚀 Open Premium Academic Mini App'),
          [{ text: '⚡ Quick Daily Drill', callback_data: 'drill:next' }],
        ],
      },
    });
    return;
  }

  // /reminders — Configure or snooze daily smart study reminders
  if (matchCommand(text, 'reminders')) {
    await api.sendMessage({
      chat_id: chatId,
      text: buildRemindersStatusMessage(userRow, now),
      parse_mode: 'HTML',
      reply_markup: buildMuteMenuKeyboard(userRow),
    });
    return;
  }

  // /help — Cheat-sheet of Chat Commands + Mini App
  if (matchCommand(text, 'help')) {
    await api.sendMessage({
      chat_id: chatId,
      text: buildHelpMessage(),
      parse_mode: 'HTML',
      reply_markup: buildQuickActionKeyboard(),
    });
    return;
  }

  // Voice Note Handler — saves ONLY Telegram file_id & duration (zero external storage)
  if (isVoice) {
    const duration = Number(message.voice.duration || 0);
    if (duration < 8) {
      await api.sendMessage({
        chat_id: chatId,
        text: [
          '🎙️ <b>Almost there!</b>',
          '',
          `Your clip was only <b>${duration}s</b>. Try speaking for at least <b>8–10 seconds</b> for a real fluency drill!`,
        ].join('\n'),
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🔄 Get a Speaking Prompt', callback_data: 'speak:prompt' }],
            buildLaunchRow('🎙️ Open Speak Club'),
          ],
        },
      });
      return;
    }

    await db
      .insert(speakingSubmissions)
      .values({
        telegramId: userId,
        alias: firstName,
        topic: 'Chat Voice Practice',
        prompt: '',
        voiceFileId: String(message.voice.file_id || ''),
        durationSec: duration,
        wpm: 125,
        pauseRatio: 14,
        transcriptSnippet: '',
        createdAt: now,
      })
      .run();

    await db
      .update(users)
      .set({
        xp: sql`${users.xp} + 15`,
        lastSeenAt: now,
      })
      .where(eq(users.telegramId, userId))
      .run();

    const streakResult = await recordStreakActivity(userId, 15, { nowMs: now });
    const streakLine = streakResult?.justIgnited
      ? `\nStreak lit for today! (${streakResult.streakDays} day${streakResult.streakDays === 1 ? '' : 's'})`
      : '';

    let pacingTip;
    if (duration < 15) {
      pacingTip = 'Good warm-up! Next try extending to 30–45s using a reason + one specific example.';
    } else if (duration <= 75) {
      pacingTip = 'Great IELTS length! Self-check: did you include at least 2 linkers (e.g., "Furthermore", "However") and avoid long pauses?';
    } else {
      pacingTip = 'Strong stamina! In Part 2 (2 mins), wrap up clearly in the final 15s to show strong coherence.';
    }

    await api.sendMessage({
      chat_id: chatId,
      text: [
        `✅ <b>Voice note saved (${duration}s)!</b>`,
        '',
        `<b>+15 XP</b> added to your Premium Academic profile.${streakLine}`,
        '',
        `💡 <b>Fluency Tip:</b> ${escapeHtml(pacingTip)}`,
      ].join('\n'),
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          buildLaunchRow('🎙️ Open Speak Club'),
          [{ text: '🔄 Next Prompt', callback_data: 'speak:prompt' }],
        ],
      },
    });
    return;
  }

  // /courses — KV-backed Micro-Courses browser with in-place filter buttons
  if (matchCommand(text, 'courses')) {
    await handleCoursesCommand(chatId);
    return;
  }

  // /quiz — Interactive single-question course micro-quiz (compact numeric callback_data <= 64 bytes)
  if (matchCommand(text, 'quiz')) {
    await sendCourseMicroQuiz(chatId, userId, now);
    return;
  }

  // Unknown slash command fallback
  if (text.startsWith('/')) {
    await api.sendMessage({
      chat_id: chatId,
      text: 'I didn’t recognize that command. Use /courses, /quiz, /drill, /speak, /stats, /app, or /help.',
      reply_markup: buildQuickActionKeyboard(),
    });
    return;
  }

  // Smart Free-Text Analyzer for English responses (15+ words)
  const wordCount = text ? text.split(/\s+/).filter(Boolean).length : 0;
  if (wordCount >= 15) {
    const analysis = evaluateSpeakingRuleBased({
      transcript: text,
      durationSec: Math.max(15, Math.round(wordCount / 2.2)),
      silentSec: 2,
    });
    const cohesiveLine =
      analysis.cohesiveHits.length > 0
        ? analysis.cohesiveHits.map((w) => escapeHtml(w)).join(', ')
        : 'none yet (try "However", "Furthermore", "Consequently")';
    const lexisLine =
      analysis.lexisHits.length > 0
        ? analysis.lexisHits.map((w) => escapeHtml(w)).join(', ')
        : 'none yet (try "sustainable", "mitigate", "efficient")';

    const tips = [];
    if (analysis.cohesiveHits.length < 2) {
      tips.push('Add 1–2 linking words to boost Cohesion.');
    }
    if (analysis.lexisHits.length < 2) {
      tips.push('Swap a basic word for an academic Band 7.5+ collocation.');
    }
    if (wordCount < 35) {
      tips.push('Develop your idea with a short example (aim for 35–60 words).');
    }
    if (tips.length === 0) {
      tips.push('Strong vocabulary and flow! Ready to try a Speaking Voice Note.');
    }

    await api.sendMessage({
      chat_id: chatId,
      text: [
        '📝 <b>Instant Band Check</b>',
        '',
        `• Words: <b>${analysis.wordCount}</b>`,
        `• Estimated Band: <b>${analysis.estimatedBand.toFixed(1)}</b>`,
        `• Connectors: <i>${cohesiveLine}</i>`,
        `• Academic Lexis: <i>${lexisLine}</i>`,
        '',
        `💡 <b>Tip:</b> ${escapeHtml(tips.join(' '))}`,
      ].join('\n'),
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          buildLaunchRow('✍️ Practice Writing in App'),
          [
            { text: '⚡ Quick Drill', callback_data: 'drill:next' },
            { text: '🎙️ Speaking Prompt', callback_data: 'speak:prompt' },
          ],
        ],
      },
    });
    return;
  }

  // Short casual message — keep conversation helpful with quick actions
  if (text.length > 0) {
    await api.sendMessage({
      chat_id: chatId,
      text: [
        `Hey <b>${safeName}</b>! What would you like to practice?`,
        '',
        'Tip: Send a <b>Voice Note</b> (10s+) for speaking practice, or type a short English paragraph (15+ words) for an instant Band check.',
      ].join('\n'),
      parse_mode: 'HTML',
      reply_markup: buildQuickActionKeyboard(),
    });
  }
}
