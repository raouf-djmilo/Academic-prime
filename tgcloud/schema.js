// Telegram Serverless Built-In SQLite Schema (tgcloud migrate)
// Permanent identity anchored to immutable Telegram telegram_id (Primary Key).
import { table, integer, text, real, index, uniqueIndex } from 'sdk/db';

export const users = table('users', {
  telegramId: integer('telegram_id').primaryKey(),
  firstName: text('first_name').notNull().default('Learner'),
  lastName: text('last_name').notNull().default(''),
  username: text('username').notNull().default(''),
  photoUrl: text('photo_url').notNull().default(''),
  languageCode: text('language_code').notNull().default('en'),
  isPremium: integer('is_premium').notNull().default(0),
  nativeLang: text('native_lang').notNull().default('ar'),
  targetTrack: text('target_track').notNull().default('en-ielts'),
  currentBand: real('current_band').notNull().default(5.5),
  targetBand: real('target_band').notNull().default(7.5),
  streakDays: integer('streak_days').notNull().default(0),
  longestStreak: integer('longest_streak').notNull().default(0),
  streakFreezes: integer('streak_freezes').notNull().default(1),
  dailyXpGoal: integer('daily_xp_goal').notNull().default(20),
  todayXp: integer('today_xp').notNull().default(0),
  streakHistoryJson: text('streak_history_json').notNull().default('[]'),
  lastCompletedDate: text('last_completed_date').notNull().default(''),
  timezone: text('timezone').notNull().default('UTC'),
  reminderEnabled: integer('reminder_enabled').notNull().default(1),
  reminderHour: integer('reminder_hour').notNull().default(19),
  mutedUntilTs: integer('muted_until_ts').notNull().default(0),
  lastNotifDate: text('last_notif_date').notNull().default(''),
  lastNotifStage: text('last_notif_stage').notNull().default(''),
  missedNotifCount: integer('missed_notif_count').notNull().default(0),
  botBlocked: integer('bot_blocked').notNull().default(0),
  xp: integer('xp').notNull().default(0),
  credits: integer('credits').notNull().default(25),
  metaJson: text('meta_json').notNull().default('{}'),
  schemaVersion: integer('schema_version').notNull().default(3),
  lastActiveDate: text('last_active_date').notNull().default(''),
  lastSeenAt: integer('last_seen_at').notNull().default(0),
  createdAt: integer('created_at').notNull().default(0),
});

export const skillProgress = table('skill_progress', {
  telegramId: integer('telegram_id').primaryKey(),
  listening: real('listening').notNull().default(5.5),
  reading: real('reading').notNull().default(5.5),
  writing: real('writing').notNull().default(5.0),
  speaking: real('speaking').notNull().default(5.5),
  updatedAt: integer('updated_at').notNull().default(0),
});

export const completedLessons = table(
  'completed_lessons',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    telegramId: integer('telegram_id').notNull(),
    unitId: text('unit_id').notNull(),
    skillId: text('skill_id').notNull(),
    scorePercent: integer('score_percent').notNull().default(100),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => ({
    userUnitSkillIdx: uniqueIndex('uidx_completed_lesson').on(t.telegramId, t.unitId, t.skillId),
  })
);

export const srsVocab = table(
  'srs_vocab',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    telegramId: integer('telegram_id').notNull(),
    word: text('word').notNull(),
    cardJson: text('card_json').notNull().default('{}'),
    intervalDays: integer('interval_days').notNull().default(0),
    easeFactor: real('ease_factor').notNull().default(2.5),
    reps: integer('reps').notNull().default(0),
    dueAt: integer('due_at').notNull(),
  },
  (t) => ({
    userWordIdx: uniqueIndex('uidx_srs_user_word').on(t.telegramId, t.word),
  })
);

export const speakingSubmissions = table(
  'speaking_submissions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    telegramId: integer('telegram_id').notNull(),
    alias: text('alias').notNull().default('Anonymous Learner'),
    topic: text('topic').notNull(),
    prompt: text('prompt').notNull().default(''),
    voiceFileId: text('voice_file_id'),
    durationSec: integer('duration_sec').notNull().default(15),
    wpm: integer('wpm').notNull().default(120),
    pauseRatio: integer('pause_ratio').notNull().default(15),
    transcriptSnippet: text('transcript_snippet').notNull().default(''),
    ratingsCount: integer('ratings_count').notNull().default(0),
    avgScore: real('avg_score').notNull().default(6.0),
    createdAt: integer('created_at').notNull(),
  },
  (t) => ({
    createdIdx: index('idx_speaking_created').on(t.createdAt),
  })
);

export const mediaAssets = table('media_assets', {
  assetKey: text('asset_key').primaryKey(),
  telegramFileId: text('telegram_file_id').notNull(),
  skillId: text('skill_id').notNull(),
  accent: text('accent').notNull(),
});

export const botConfig = table('bot_config', {
  configKey: text('config_key').primaryKey(),
  configValue: text('config_value').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const drillClaims = table(
  'drill_claims',
  {
    claimKey: text('claim_key').primaryKey(),
    telegramId: integer('telegram_id').notNull(),
    drillId: text('drill_id').notNull(),
    selectedIndex: integer('selected_index').notNull(),
    isCorrect: integer('is_correct').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => ({
    userCreatedIdx: index('idx_drill_claims_user').on(t.telegramId, t.createdAt),
  })
);
