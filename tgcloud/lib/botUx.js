// Shared Telegram Bot UX helpers, Slash Commands, Mini App Menu Setup & IELTS Micro-Drills
import { db, api } from 'sdk';
import { eq } from 'sdk/db';
import { users, skillProgress, botConfig } from '../schema.js';

export const MINI_APP_URL = 'https://app9027137524.tgcloud.ai/';
export const BOT_USERNAME = 'premium_academic_bot';
export const BOT_SETUP_KEY = 'bot_setup_v5';

/**
 * Shareable Telegram link that opens the Mini App directly inside Telegram (never an external browser).
 * Supports both Main Mini App (`t.me/<bot>?startapp=...`) and Direct Link Mini App (`t.me/<bot>/<shortName>?startapp=...`).
 */
export function buildMiniAppDeepLink(startParam = '', options = {}) {
  const clean = String(startParam || '').trim();
  const shortName = String(options?.shortName || '')
    .trim()
    .replace(/^\/+|\/+$/g, '');
  const base = shortName
    ? `https://t.me/${BOT_USERNAME}/${encodeURIComponent(shortName)}`
    : `https://t.me/${BOT_USERNAME}`;
  if (!clean) return shortName ? base : `${base}?startapp=arena`;
  return `${base}?startapp=${encodeURIComponent(clean)}`;
}

/** Direct web_app URL for Telegram Bot inline_keyboard buttons (opens inside Telegram WebView with initData). */
export function buildWebAppUrl(startParam = '') {
  const clean = String(startParam || '').trim();
  if (!clean) return MINI_APP_URL;
  return `${MINI_APP_URL}?startapp=${encodeURIComponent(clean)}`;
}

export const BOT_COMMANDS = [
  { command: 'start', description: 'Launch Premium Academic & view your IELTS dashboard' },
  { command: 'courses', description: 'Browse interactive Micro-Courses & FSRS vocab packs' },
  { command: 'quiz', description: 'Quick interactive question from your active course' },
  { command: 'app', description: 'Open the Premium Academic Mini App' },
  { command: 'drill', description: 'Quick 30-second Band 8.0 micro-drill' },
  { command: 'speak', description: 'Get an IELTS Speaking prompt & send a voice note' },
  { command: 'stats', description: 'View your permanent Band, Streak & XP' },
  { command: 'reminders', description: 'Configure or snooze daily study reminders' },
  { command: 'help', description: 'How to use Chat + Mini App together' },
];

export const IELTS_DRILLS = [
  {
    id: 'd01',
    category: 'Lexical Resource',
    question: 'Complete with the strongest Band 8.0 verb:\n"Dedicated bus lanes ____ peak-hour congestion."',
    options: ['alleviate', 'make smaller', 'get down'],
    correctIndex: 0,
    explanation: '"Alleviate congestion" is a precise Band 8.0 collocation for reducing severity.',
  },
  {
    id: 'd02',
    category: 'Lexical Resource',
    question: 'Upgrade the phrase "very big problem" in Task 2 Writing:',
    options: ['super big issue', 'severe structural challenge', 'really huge trouble'],
    correctIndex: 1,
    explanation: 'Avoid "very/really/super" in Academic Writing; pair exact adjectives with formal nouns.',
  },
  {
    id: 'd03',
    category: 'Cohesion',
    question: 'Choose the right connector:\n"____ the high initial cost, solar grids lower municipal bills."',
    options: ['Despite', 'Although', 'Because of'],
    correctIndex: 0,
    explanation: 'Use "despite" before a noun phrase ("the high initial cost"), and "although" before a clause.',
  },
  {
    id: 'd04',
    category: 'Grammar',
    question: 'Pick the grammatically accurate academic sentence:',
    options: [
      'A number of students are applying abroad.',
      'A number of students is applying abroad.',
      'The number of students are applying abroad.',
    ],
    correctIndex: 0,
    explanation: '"A number of" takes a plural verb ("are"); "The number of" takes a singular verb ("is").',
  },
  {
    id: 'd05',
    category: 'Listening Trap',
    question: 'Audio says: "We initially booked Hall B for 10:30, though due to repairs we have moved to Room 14 at 11:15." Which is the final answer?',
    options: ['Hall B, 10:30', 'Room 14, 10:30', 'Room 14, 11:15'],
    correctIndex: 2,
    explanation: 'IELTS Listening loves self-correction distractors after words like "though", "actually", or "instead".',
  },
  {
    id: 'd06',
    category: 'Lexical Resource',
    question: 'Choose the best replacement for "use more green energy":',
    options: ['transition toward renewables', 'do more green power', 'get better energy'],
    correctIndex: 0,
    explanation: '"Transition toward renewable energy" signals strong topic-specific vocabulary.',
  },
  {
    id: 'd07',
    category: 'Cohesion',
    question: 'Which phrase best introduces a logical result in Task 2?',
    options: ['By the way,', 'Consequently,', 'What is more,'],
    correctIndex: 1,
    explanation: '"Consequently" clearly marks cause-and-effect progression between ideas.',
  },
  {
    id: 'd08',
    category: 'Grammar',
    question: 'Identify the Band 8.0 inversion structure:',
    options: [
      'Not only did emissions fall, but costs also declined.',
      'Not only emissions fell, but costs also declined.',
      'Not only did emissions fell, but costs declined.',
    ],
    correctIndex: 0,
    explanation: 'After opening with "Not only", invert the auxiliary + base verb ("did emissions fall").',
  },
  {
    id: 'd09',
    category: 'Lexical Resource',
    question: 'Which verb collocates naturally with "urban heat islands"?',
    options: ['mitigate', 'erase down', 'shrink off'],
    correctIndex: 0,
    explanation: '"Mitigate" pairs strongly with negative environmental impacts like urban heat or flood risk.',
  },
  {
    id: 'd10',
    category: 'Listening Trap',
    question: 'Audio says: "The £45 fee covers materials, except for the exam guide which adds £15—wait, as a student you get that waived." Total cost?',
    options: ['£60', '£45', '£30'],
    correctIndex: 1,
    explanation: '"Waived" means removed/free, so the extra £15 does not apply to the student total.',
  },
  {
    id: 'd11',
    category: 'Cohesion',
    question: 'Choose the sharpest contrast linker between two full clauses:',
    options: ['Whereas', 'Moreover', 'Therefore'],
    correctIndex: 0,
    explanation: '"Whereas" contrasts two ideas inside one complex sentence — great for Grammatical Range.',
  },
  {
    id: 'd12',
    category: 'Lexical Resource',
    question: 'Best academic synonym for "everywhere" in technology essays:',
    options: ['all-around', 'ubiquitous', 'common-like'],
    correctIndex: 1,
    explanation: '"Ubiquitous" means present everywhere and elevates Band 7.5+ Lexical Resource.',
  },
  {
    id: 'd13',
    category: 'Grammar',
    question: 'Complete the Task 1 trend description:\n"Enrollment saw a ____ rise between 2018 and 2022."',
    options: ['substantially', 'substantial', 'substance'],
    correctIndex: 1,
    explanation: 'Use the adjective "substantial" before the noun "rise" (adverb "substantially" modifies verbs).',
  },
  {
    id: 'd14',
    category: 'Listening Trap',
    question: 'Audio says: "Applications close on Friday—no, hang on, the portal actually stays open until Monday midnight." Deadline?',
    options: ['Friday', 'Saturday', 'Monday midnight'],
    correctIndex: 2,
    explanation: 'Listen past the pause marker ("no, hang on, actually") to capture the revised deadline.',
  },
];

export const SPEAKING_PROMPTS = [
  {
    part: 'Part 2 Cue Card',
    prompt: 'Describe a public transport journey that impressed you. Say where you went, how reliable it was, and why it stood out.',
    targets: ['infrastructure', 'punctual', 'sustainable'],
  },
  {
    part: 'Part 1 Question',
    prompt: 'How has technology changed the way students prepare for exams in your city?',
    targets: ['ubiquitous', 'accessibility', 'efficient'],
  },
  {
    part: 'Part 2 Cue Card',
    prompt: 'Describe a crowded place you visited recently. Explain why it was busy and how the crowd affected your experience.',
    targets: ['congestion', 'overwhelming', 'alleviate'],
  },
  {
    part: 'Part 1 Question',
    prompt: 'Do you prefer studying alone or in a small peer group? Why?',
    targets: ['nevertheless', 'productive', 'accountability'],
  },
  {
    part: 'Part 2 Cue Card',
    prompt: 'Describe an environmental initiative that helped your community. Mention how it started and its impact.',
    targets: ['mitigate', 'emissions', 'substantial'],
  },
  {
    part: 'Part 3 Discussion',
    prompt: 'Should governments invest more in green public spaces or road expansion? Justify your view.',
    targets: ['allocate', 'long-term', 'consequently'],
  },
];

export function escapeHtml(input) {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function getDrillById(drillId) {
  return IELTS_DRILLS.find((d) => d.id === drillId) || null;
}

export function pickRandomDrill(excludeId = '') {
  const pool = excludeId ? IELTS_DRILLS.filter((d) => d.id !== excludeId) : IELTS_DRILLS;
  const source = pool.length > 0 ? pool : IELTS_DRILLS;
  return source[Math.floor(Math.random() * source.length)];
}

export function pickRandomSpeakingPrompt() {
  return SPEAKING_PROMPTS[Math.floor(Math.random() * SPEAKING_PROMPTS.length)];
}

export function formatDrillMessage(drill) {
  return `⚡ <b>Band 8.0 Micro-Drill</b> · <i>${escapeHtml(drill.category)}</i>\n\n${escapeHtml(drill.question)}`;
}

export function buildDrillKeyboard(drill) {
  return {
    inline_keyboard: drill.options.map((opt, idx) => [
      { text: opt, callback_data: `drill:ans:${drill.id}:${idx}` },
    ]),
  };
}

export function buildLaunchRow(label = '🚀 Open Premium Academic Mini App') {
  return [{ text: label, web_app: { url: MINI_APP_URL } }];
}

export function buildQuickActionKeyboard() {
  return {
    inline_keyboard: [
      buildLaunchRow('🚀 Open Premium Academic Mini App'),
      [
        { text: '⚡ Quick Daily Drill', callback_data: 'drill:next' },
        { text: '🎙️ Speaking Prompt', callback_data: 'speak:prompt' },
      ],
      [{ text: '📊 My Band & Stats', callback_data: 'stats:show' }],
    ],
  };
}

export function buildSpeakingPromptMessage(item) {
  const targets = item.targets.map((w) => `<code>${escapeHtml(w)}</code>`).join(' · ');
  return [
    `🎙️ <b>IELTS ${escapeHtml(item.part)}</b>`,
    '',
    escapeHtml(item.prompt),
    '',
    `🎯 <b>Target Band 8 words:</b> ${targets}`,
    '',
    'Reply right here with a <b>Voice Note</b> (10–60s) to earn <b>+15 XP</b> and instant fluency feedback.',
  ].join('\n');
}

export function buildStatsMessage(userRow, skillRow) {
  const firstName = escapeHtml(userRow?.firstName || 'Learner');
  const xp = Number(userRow?.xp ?? 0);
  const hasProgress = xp > 0 && Number(userRow?.currentBand ?? 0) > 0;
  const currentBand = hasProgress ? Number(userRow.currentBand).toFixed(1) : '—';
  const targetBand = Number(userRow?.targetBand ?? 7.5).toFixed(1);
  const streak = hasProgress ? Number(userRow?.streakDays ?? 0) : 0;

  const fmtSkill = (v) => (hasProgress && Number(v ?? 0) > 0 ? Number(v).toFixed(1) : '—');
  const l = fmtSkill(skillRow?.listening);
  const r = fmtSkill(skillRow?.reading);
  const w = fmtSkill(skillRow?.writing);
  const s = fmtSkill(skillRow?.speaking);

  return [
    `📊 <b>${firstName}'s Premium Academic Profile</b>`,
    '',
    `🎯 <b>Overall Band:</b> ${currentBand} / ${targetBand}`,
    `🔥 <b>Streak:</b> ${streak} day${streak === 1 ? '' : 's'}`,
    `⭐ <b>XP:</b> ${xp} XP`,
    '',
    `<b>Skill Breakdown</b>`,
    `🎧 Listening: <b>${l}</b>   📖 Reading: <b>${r}</b>`,
    `✍️ Writing: <b>${w}</b>     🎙️ Speaking: <b>${s}</b>`,
    '',
    'Your progress is permanently linked to your Telegram account.',
  ].join('\n');
}

export function buildReminderInlineKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: 'Open App', web_app: { url: MINI_APP_URL } },
        { text: '30s Drill', callback_data: 'drill:next' },
      ],
      [{ text: 'Mute / Settings', callback_data: 'notif:menu' }],
    ],
  };
}

export function buildMuteMenuKeyboard(userRow) {
  const isEnabled = Number(userRow?.reminderEnabled ?? 1) === 1;
  return {
    inline_keyboard: [
      [
        { text: 'Snooze 24h', callback_data: 'notif:mute:24h' },
        { text: 'Snooze 7 Days', callback_data: 'notif:mute:7d' },
      ],
      [
        isEnabled
          ? { text: 'Turn Off Reminders', callback_data: 'notif:off' }
          : { text: 'Turn On Reminders', callback_data: 'notif:on' },
      ],
      [{ text: 'Back', callback_data: 'notif:back' }],
    ],
  };
}

export function buildRemindersStatusMessage(userRow, nowMs = Date.now()) {
  const isEnabled = Number(userRow?.reminderEnabled ?? 1) === 1;
  const mutedUntilTs = Number(userRow?.mutedUntilTs || 0);
  const hour = String(Number(userRow?.reminderHour ?? 19)).padStart(2, '0');
  const tz = escapeHtml(userRow?.timezone || 'UTC');
  const streak = Math.max(0, Number(userRow?.streakDays || 0));
  const freezes = Math.max(0, Number(userRow?.streakFreezes ?? 1));

  let statusLine = 'Active';
  if (!isEnabled) {
    statusLine = 'Turned Off';
  } else if (mutedUntilTs > nowMs) {
    const hoursLeft = Math.max(1, Math.ceil((mutedUntilTs - nowMs) / 3600000));
    statusLine = hoursLeft > 24 ? `Snoozed (${Math.ceil(hoursLeft / 24)}d left)` : `Snoozed (${hoursLeft}h left)`;
  } else if (userRow?.lastNotifStage === 'dormant') {
    statusLine = 'Paused after inactivity (complete any drill to resume)';
  }

  return [
    '<b>Daily Study Reminders</b>',
    '',
    `<b>Status:</b> ${statusLine}`,
    `<b>Schedule:</b> ${hour}:00 (${tz})`,
    `<b>Streak:</b> ${streak} day${streak === 1 ? '' : 's'} · Freezes: ${freezes}/2`,
    '',
    'Adjust your reminder time inside the Mini App Streak sheet, or snooze/toggle below.',
  ].join('\n');
}

export function buildDailyReminderCopy(userRow) {
  const safeName = escapeHtml(userRow?.firstName || 'Learner');
  const streak = Math.max(0, Number(userRow?.streakDays || 0));
  if (streak > 0) {
    return `<b>${safeName}</b>, your <b>${streak}-day</b> IELTS streak is waiting. Complete one 30-second drill or lesson today to keep it lit.`;
  }
  return `<b>${safeName}</b>, ready for a quick IELTS session? One 30-second drill starts your streak today.`;
}

export function buildHelpMessage() {
  return [
    '📘 <b>Premium Academic IELTS Guide</b>',
    '',
    '<b>Chat Commands</b>',
    '/start — Dashboard & quick actions',
    '/app — Open the Premium Academic Mini App',
    '/drill — 30-second Band 8.0 micro-drill',
    '/speak — Speaking prompt + voice note feedback',
    '/stats — Your saved Band, Streak & XP',
    '/reminders — Configure or snooze daily reminders',
    '/help — Show this guide',
    '',
    '<b>Two ways to practice</b>',
    '• <b>Mini App:</b> Full 4-skill lessons, FSRS Vocab deck & Speak Club.',
    '• <b>Chat:</b> Send a <b>Voice Note</b> for pacing feedback or type an English paragraph (15+ words) for an instant Band check.',
  ].join('\n');
}

/**
 * Configure Telegram native bottom-left Menu Button + official Slash Commands once.
 * Cached in SQLite bot_config so we never spam Bot API on every message.
 */
export async function ensureBotSetup() {
  try {
    const cached = await db
      .select()
      .from(botConfig)
      .where(eq(botConfig.configKey, BOT_SETUP_KEY))
      .get();
    if (cached) return;
  } catch {
    // Table may not exist before first migration; still attempt setup gracefully
  }

  let allOk = true;
  try {
    await api.setChatMenuButton({
      menu_button: {
        type: 'web_app',
        text: 'Open App',
        web_app: { url: MINI_APP_URL },
      },
    });
  } catch {
    allOk = false;
  }

  try {
    await api.setMyCommands({
      commands: BOT_COMMANDS,
    });
  } catch {
    allOk = false;
  }

  if (allOk) {
    try {
      await db
        .insert(botConfig)
        .values({
          configKey: BOT_SETUP_KEY,
          configValue: MINI_APP_URL,
          updatedAt: Date.now(),
        })
        .onConflictDoNothing({ target: botConfig.configKey })
        .run();
    } catch {
      // Ignore cache write error
    }
  }
}

/**
 * Smart identity upsert anchored permanently to immutable telegram_id.
 * Preserves currentBand, targetBand, streakDays, xp, credits, metaJson, and skillProgress.
 */
export async function ensureUserRecord(from, { touchStreak = false } = {}) {
  const userId = Number(from.id);
  const firstName = String(from.first_name || 'Learner');
  const lastName = String(from.last_name || '');
  const username = String(from.username || '');
  const languageCode = String(from.language_code || 'en');
  const isPremium = from.is_premium ? 1 : 0;
  const today = new Date().toISOString().slice(0, 10);
  const now = Date.now();

  let userRow = await db.select().from(users).where(eq(users.telegramId, userId)).get();
  const isNew = !userRow;

  if (isNew) {
    await db
      .insert(users)
      .values({
        telegramId: userId,
        firstName,
        lastName,
        username,
        photoUrl: '',
        languageCode,
        isPremium,
        nativeLang: 'ar',
        targetTrack: 'en-ielts',
        currentBand: 0,
        targetBand: 7.5,
        streakDays: 0,
        longestStreak: 0,
        streakFreezes: 1,
        dailyXpGoal: 20,
        todayXp: 0,
        streakHistoryJson: '[]',
        lastCompletedDate: '',
        timezone: 'UTC',
        reminderEnabled: 1,
        reminderHour: 19,
        mutedUntilTs: 0,
        lastNotifDate: '',
        lastNotifStage: '',
        missedNotifCount: 0,
        botBlocked: 0,
        xp: 0,
        credits: 0,
        metaJson: '{}',
        schemaVersion: 3,
        lastActiveDate: touchStreak ? today : '',
        lastSeenAt: now,
        createdAt: now,
      })
      .onConflictDoNothing({ target: users.telegramId })
      .run();

    await db
      .insert(skillProgress)
      .values({
        telegramId: userId,
        listening: 0,
        reading: 0,
        writing: 0,
        speaking: 0,
        updatedAt: now,
      })
      .onConflictDoNothing({ target: skillProgress.telegramId })
      .run();

    userRow = await db.select().from(users).where(eq(users.telegramId, userId)).get();
  } else {
    let nextStreak = Number(userRow.streakDays || 0);
    let nextActiveDate = String(userRow.lastActiveDate || '');

    if (touchStreak && nextActiveDate !== today) {
      if (!nextActiveDate) {
        nextStreak = 1;
      } else {
        const prevMs = Date.parse(nextActiveDate);
        const todayMs = Date.parse(today);
        if (!Number.isNaN(prevMs) && !Number.isNaN(todayMs)) {
          const dayDiff = Math.round((todayMs - prevMs) / 86400000);
          if (dayDiff === 1) nextStreak += 1;
          else if (dayDiff > 1) nextStreak = 1;
        }
      }
      nextActiveDate = today;
    }

    await db
      .update(users)
      .set({
        firstName,
        lastName,
        username,
        languageCode,
        isPremium,
        streakDays: nextStreak,
        lastActiveDate: nextActiveDate,
        lastSeenAt: now,
      })
      .where(eq(users.telegramId, userId))
      .run();

    userRow = await db.select().from(users).where(eq(users.telegramId, userId)).get();
  }

  let skillRow = await db
    .select()
    .from(skillProgress)
    .where(eq(skillProgress.telegramId, userId))
    .get();

  if (!skillRow) {
    await db
      .insert(skillProgress)
      .values({
        telegramId: userId,
        listening: 0,
        reading: 0,
        writing: 0,
        speaking: 0,
        updatedAt: now,
      })
      .onConflictDoNothing({ target: skillProgress.telegramId })
      .run();
    skillRow = await db
      .select()
      .from(skillProgress)
      .where(eq(skillProgress.telegramId, userId))
      .get();
  }

  return { isNew, userId, firstName, userRow, skillRow, now, today };
}
