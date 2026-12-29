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
  speaking: real('speaking').notNull().default(0),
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

// ============================================================================
// REVISION 19 — MULTI-ENGINE GAME PLATFORM TABLES (Isolated from IELTS Band)
// ============================================================================

export const userFriends = table(
  'user_friends',
  {
    pairKey: text('pair_key').primaryKey(), // canonical "${minId}:${maxId}"
    userId: integer('user_id').notNull(), // strictly < friendId
    friendId: integer('friend_id').notNull(),
    source: text('source').notNull().default('invite_link'), // 'invite_link' | 'match'
    matchesPlayed: integer('matches_played').notNull().default(0),
    lastPlayedAt: integer('last_played_at').notNull().default(0),
    createdAt: integer('created_at').notNull(),
  },
  (t) => ({
    pairUniqueIdx: uniqueIndex('uidx_user_friends_pair').on(t.userId, t.friendId),
    userIdx: index('idx_user_friends_user').on(t.userId),
    friendIdx: index('idx_user_friends_friend').on(t.friendId),
  })
);

export const gameRooms = table(
  'game_rooms',
  {
    roomCode: text('room_code').primaryKey(), // e.g. 'A7K9P2'
    gameId: text('game_id').notNull(),
    hostUserId: integer('host_user_id').notNull(),
    networkMode: text('network_mode').notNull().default('async'), // 'async' | 'realtime'
    status: text('status').notNull().default('waiting'), // 'waiting' | 'active' | 'finished' | 'expired'
    seed: integer('seed').notNull(),
    configJson: text('config_json').notNull().default('{}'),
    matchStateJson: text('match_state_json').notNull().default('{}'),
    realtimeEndpoint: text('realtime_endpoint'),
    expiresAt: integer('expires_at').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => ({
    hostIdx: index('idx_game_rooms_host').on(t.hostUserId, t.createdAt),
    statusIdx: index('idx_game_rooms_status').on(t.status, t.expiresAt),
  })
);

export const gameParticipants = table(
  'game_participants',
  {
    participantKey: text('participant_key').primaryKey(), // "${roomCode}:${userId}"
    roomCode: text('room_code').notNull(),
    userId: integer('user_id').notNull(),
    role: text('role').notNull().default('guest'), // 'host' | 'guest'
    status: text('status').notNull().default('joined'), // 'invited' | 'joined' | 'ready' | 'submitted'
    score: integer('score').notNull().default(0),
    timeMs: integer('time_ms').notNull().default(0),
    accuracyPct: integer('accuracy_pct').notNull().default(0),
    payloadJson: text('payload_json').notNull().default('{}'),
    readyConfigVersion: integer('ready_config_version').notNull().default(0),
    submittedAt: integer('submitted_at'),
  },
  (t) => ({
    roomUserUniqueIdx: uniqueIndex('uidx_game_participants_room_user').on(t.roomCode, t.userId),
    userIdx: index('idx_game_participants_user').on(t.userId),
    roomIdx: index('idx_game_participants_room').on(t.roomCode),
  })
);

// Completely isolated from skill_progress / IELTS Band ratings!
export const gameProfiles = table('game_profiles', {
  userId: integer('user_id').primaryKey(),
  arcadeXp: integer('arcade_xp').notNull().default(0),
  tokens: integer('tokens').notNull().default(0),
  rankTier: text('rank_tier').notNull().default('Bronze'),
  wins: integer('wins').notNull().default(0),
  losses: integer('losses').notNull().default(0),
  draws: integer('draws').notNull().default(0),
  winStreak: integer('win_streak').notNull().default(0),
  bestWinStreak: integer('best_win_streak').notNull().default(0),
  matchesPlayed: integer('matches_played').notNull().default(0),
  soloSessions: integer('solo_sessions').notNull().default(0),
  roundsPlayed: integer('rounds_played').notNull().default(0),
  avgAccuracy: integer('avg_accuracy').notNull().default(0),
  avgWpm: integer('avg_wpm').notNull().default(0),
  skillTheta: real('skill_theta').notNull().default(-0.6),
  estimatedBand: real('estimated_band').notNull().default(5.0),
  hlrMemoryJson: text('hlr_memory_json').notNull().default('{}'),
  botDmEnabled: integer('bot_dm_enabled').notNull().default(1),
  tgWriteAllowed: integer('tg_write_allowed').notNull().default(0),
  dmPrefsJson: text('dm_prefs_json').notNull().default('{"room_invites":true,"friend_requests":true,"ghost_beaten":true}'),
  profileCardTheme: text('profile_card_theme').notNull().default('frost_glass'),
  roomCardTheme: text('room_card_theme').notNull().default('frost_glass'),
  avatarFrame: text('avatar_frame').notNull().default('clean_ring'),
  cardSlotsJson: text('card_slots_json').notNull().default('{}'),
  ownedThemesJson: text('owned_themes_json').notNull().default('["frost_glass","sky_aurora","emerald_pulse"]'),
  perGameRatingJson: text('per_game_rating_json').notNull().default('{}'),
  updatedAt: integer('updated_at').notNull(),
});

// Revision 26 — Atomic Idempotent Match History & Per-Round Audit Persistence (Additive only!)
export const gameMatchHistory = table(
  'game_match_history',
  {
    matchId: text('match_id').primaryKey(),
    roomCode: text('room_code').notNull(),
    gameId: text('game_id').notNull(),
    configJson: text('config_json').notNull().default('{}'),
    player1Id: integer('player1_id').notNull(),
    player2Id: integer('player2_id').notNull(),
    player1Total: integer('player1_total').notNull().default(0),
    player2Total: integer('player2_total').notNull().default(0),
    winnerId: integer('winner_id'),
    p1TokensAwarded: integer('p1_tokens_awarded').notNull().default(0),
    p2TokensAwarded: integer('p2_tokens_awarded').notNull().default(0),
    p1XpAwarded: integer('p1_xp_awarded').notNull().default(0),
    p2XpAwarded: integer('p2_xp_awarded').notNull().default(0),
    roundsCount: integer('rounds_count').notNull().default(0),
    durationSec: integer('duration_sec').notNull().default(0),
    settledAt: integer('settled_at').notNull(),
  },
  (t) => ({
    roomUniqueIdx: uniqueIndex('uidx_game_match_history_room').on(t.roomCode),
    p1Idx: index('idx_game_match_history_p1').on(t.player1Id, t.settledAt),
    p2Idx: index('idx_game_match_history_p2').on(t.player2Id, t.settledAt),
  })
);

export const gameMatchRounds = table(
  'game_match_rounds',
  {
    id: text('id').primaryKey(),
    matchId: text('match_id').notNull(),
    roundIndex: integer('round_index').notNull(),
    topicId: text('topic_id').notNull().default(''),
    askerId: integer('asker_id').notNull(),
    answererId: integer('answerer_id').notNull(),
    askerScore: integer('asker_score').notNull().default(0),
    answererScore: integer('answerer_score').notNull().default(0),
    askerAccuracy: integer('asker_accuracy').notNull().default(0),
    answererAccuracy: integer('answerer_accuracy').notNull().default(0),
    askerWpm: integer('asker_wpm').notNull().default(0),
    answererWpm: integer('answerer_wpm').notNull().default(0),
    payloadJson: text('payload_json').notNull().default('{}'),
  },
  (t) => ({
    matchIdx: index('idx_game_match_rounds_match').on(t.matchId, t.roundIndex),
  })
);

// Revision 19B/24 — Dual-Channel 4-State Presence & Invite Queue (Additive only!)
export const userPresence = table('user_presence', {
  userId: integer('user_id').primaryKey(),
  lastSeenAt: integer('last_seen_at').notNull().default(0),
  inRoomCode: text('in_room_code'),
  presenceState: text('presence_state').notNull().default('online'), // 'online' | 'away' | 'offline'
});

export const gameInvites = table(
  'game_invites',
  {
    inviteId: text('invite_id').primaryKey(),
    roomCode: text('room_code').notNull(),
    gameId: text('game_id').notNull(),
    hostUserId: integer('host_user_id').notNull(),
    targetUserId: integer('target_user_id').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    channel: text('channel').notNull().default('in_app'), // 'in_app' | 'bot_dm'
    status: text('status').notNull().default('pending'), // 'pending' | 'accepted' | 'declined' | 'expired'
    ackedAt: integer('acked_at'),
    expiresAt: integer('expires_at').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => ({
    idemUniqueIdx: uniqueIndex('uidx_game_invites_idem').on(t.idempotencyKey),
    targetStatusIdx: index('idx_game_invites_target').on(t.targetUserId, t.status, t.expiresAt),
    hostCreatedIdx: index('idx_game_invites_host').on(t.hostUserId, t.createdAt),
  })
);

// Revision 20A — Ephemeral WebRTC Voice Signaling Relay (TTL 60s, additive only!)
export const voiceSignals = table(
  'voice_signals',
  {
    signalId: text('signal_id').primaryKey(),
    roomCode: text('room_code').notNull(),
    senderUserId: integer('sender_user_id').notNull(),
    targetUserId: integer('target_user_id').notNull(),
    signalType: text('signal_type').notNull(), // 'ready' | 'offer' | 'answer' | 'ice' | 'leave'
    payloadJson: text('payload_json').notNull().default('{}'),
    expiresAt: integer('expires_at').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => ({
    roomTargetIdx: index('idx_voice_signals_room_target').on(t.roomCode, t.targetUserId, t.createdAt),
    expiresIdx: index('idx_voice_signals_expires').on(t.expiresAt),
  })
);

// Revision 20C — Dedicated Friend Requests (strictly separated from Match/Room Invites!)
export const friendRequests = table(
  'friend_requests',
  {
    requestId: text('request_id').primaryKey(),
    fromUserId: integer('from_user_id').notNull(),
    toUserId: integer('to_user_id').notNull(),
    status: text('status').notNull().default('pending'), // 'pending' | 'accepted' | 'declined'
    createdAt: integer('created_at').notNull(),
    respondedAt: integer('responded_at'),
  },
  (t) => ({
    pairUniqueIdx: uniqueIndex('uidx_friend_requests_pair').on(t.fromUserId, t.toUserId),
    toStatusIdx: index('idx_friend_requests_to').on(t.toUserId, t.status, t.createdAt),
    fromStatusIdx: index('idx_friend_requests_from').on(t.fromUserId, t.status, t.createdAt),
  })
);

// Phase B.2 — Ghost Duel Tapes (<= 3.5 KB per tape, max 3 tapes kept per player)
export const voxGhostTapes = table(
  'vox_ghost_tapes',
  {
    tapeId: text('tape_id').primaryKey(),
    ownerUserId: integer('owner_user_id').notNull(),
    topicId: text('topic_id').notNull(),
    paceMode: text('pace_mode').notNull().default('classic'), // 'classic' | 'blitz'
    askerScore: integer('asker_score').notNull().default(0),
    answererScore: integer('answerer_score').notNull().default(0),
    totalScore: integer('total_score').notNull().default(0),
    payloadJson: text('payload_json').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => ({
    ownerCreatedIdx: index('idx_vox_ghost_owner').on(t.ownerUserId, t.createdAt),
    totalIdx: index('idx_vox_ghost_total').on(t.totalScore),
  })
);

// ============================================================================
// REVISION 41 — SILVER & GOLDEN TICKETS, STARS ORDERS & ATOMIC ECONOMY LEDGER
// ============================================================================

export const ticketWallets = table('ticket_wallets', {
  userId: integer('user_id').primaryKey(),
  silverFreeDaily: integer('silver_free_daily').notNull().default(5),
  silverBonus: integer('silver_bonus').notNull().default(0),
  silverRefillDate: text('silver_refill_date').notNull().default(''),
  goldenTickets: integer('golden_tickets').notNull().default(0),
  proExpiresAt: integer('pro_expires_at').notNull().default(0),
  guestJoinsDate: text('guest_joins_date').notNull().default(''),
  guestJoinsCount: integer('guest_joins_count').notNull().default(0),
  adsWatchedDate: text('ads_watched_date').notNull().default(''),
  adsWatchedCount: integer('ads_watched_count').notNull().default(0),
  lastAdRewardAt: integer('last_ad_reward_at').notNull().default(0),
  dailyTasksDate: text('daily_tasks_date').notNull().default(''),
  dailyTasksJson: text('daily_tasks_json').notNull().default('{}'),
  tasteMilestonesJson: text('taste_milestones_json').notNull().default('{}'),
  updatedAt: integer('updated_at').notNull().default(0),
});

export const economyLedger = table(
  'economy_ledger',
  {
    txId: text('tx_id').primaryKey(), // Atomic idempotency key (stars:<chargeId>, ad:<provider>:<tx>, room_debit:...)
    userId: integer('user_id').notNull(),
    kind: text('kind').notNull(), // 'stars_purchase' | 'ad_silver' | 'ad_2x_coins' | 'room_debit' | 'daily_task' | 'free_taste_gold' | 'pro_grant'
    silverDelta: integer('silver_delta').notNull().default(0),
    goldenDelta: integer('golden_delta').notNull().default(0),
    coinsDelta: integer('coins_delta').notNull().default(0),
    starsAmount: integer('stars_amount').notNull().default(0),
    metaJson: text('meta_json').notNull().default('{}'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => ({
    userCreatedIdx: index('idx_economy_ledger_user').on(t.userId, t.createdAt),
  })
);

export const starOrders = table(
  'star_orders',
  {
    orderId: text('order_id').primaryKey(),
    userId: integer('user_id').notNull(),
    sku: text('sku').notNull(), // 'gold_pack_3' | 'gold_pack_10' | 'academic_pro_30d' | 'streak_freeze_1'
    starsPrice: integer('stars_price').notNull(),
    status: text('status').notNull().default('pending'), // 'pending' | 'fulfilled' | 'refunded'
    telegramChargeId: text('telegram_charge_id'),
    providerChargeId: text('provider_charge_id'),
    createdAt: integer('created_at').notNull(),
    fulfilledAt: integer('fulfilled_at'),
  },
  (t) => ({
    userCreatedIdx: index('idx_star_orders_user').on(t.userId, t.createdAt),
    chargeIdx: index('idx_star_orders_charge').on(t.telegramChargeId),
  })
);

// ============================================================================
// REVISION 43 — INTERACTIVE MICRO-COURSES (Additive-Only, Zero Column Changes)
// ============================================================================

export const courses = table(
  'courses',
  {
    courseId: text('course_id').primaryKey(),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    subtitle: text('subtitle').notNull().default(''),
    description: text('description').notNull().default(''),
    category: text('category').notNull().default('ielts'),
    level: text('level').notNull().default('B2'),
    accessType: text('access_type').notNull().default('free'), // 'free' | 'standard' | 'signature' | 'coins'
    priceStars: integer('price_stars').notNull().default(0),
    priceCoins: integer('price_coins').notNull().default(0),
    lessonCount: integer('lesson_count').notNull().default(0),
    vocabCount: integer('vocab_count').notNull().default(0),
    estMinutes: integer('est_minutes').notNull().default(15),
    tagsJson: text('tags_json').notNull().default('[]'),
    coverTone: text('cover_tone').notNull().default('sky'),
    status: text('status').notNull().default('published'), // 'draft' | 'published' | 'hidden'
    sortOrder: integer('sort_order').notNull().default(100),
    updatedAt: integer('updated_at').notNull().default(0),
    createdAt: integer('created_at').notNull().default(0),
  },
  (t) => ({
    slugUniqueIdx: uniqueIndex('uidx_courses_slug').on(t.slug),
    statusSortIdx: index('idx_courses_status_sort').on(t.status, t.sortOrder),
  })
);

export const courseLessons = table(
  'course_lessons',
  {
    lessonId: text('lesson_id').primaryKey(),
    courseId: text('course_id').notNull(),
    sortOrder: integer('sort_order').notNull().default(1),
    title: text('title').notNull(),
    summary: text('summary').notNull().default(''),
    estMinutes: integer('est_minutes').notNull().default(5),
    isFreePreview: integer('is_free_preview').notNull().default(0),
    videoUrl: text('video_url').notNull().default(''),
    contentJson: text('content_json').notNull().default('{}'),
    vocabJson: text('vocab_json').notNull().default('[]'),
    updatedAt: integer('updated_at').notNull().default(0),
  },
  (t) => ({
    courseOrderIdx: uniqueIndex('uidx_course_lessons_order').on(t.courseId, t.sortOrder),
    courseIdx: index('idx_course_lessons_course').on(t.courseId),
  })
);

export const courseEnrollments = table(
  'course_enrollments',
  {
    enrollmentId: text('enrollment_id').primaryKey(), // "${userId}:${courseId}"
    userId: integer('user_id').notNull(),
    courseId: text('course_id').notNull(),
    source: text('source').notNull().default('free'), // 'free' | 'stars' | 'coins' | 'pro'
    status: text('status').notNull().default('active'), // 'active' | 'revoked'
    pricePaidStars: integer('price_paid_stars').notNull().default(0),
    pricePaidCoins: integer('price_paid_coins').notNull().default(0),
    orderId: text('order_id'),
    telegramChargeId: text('telegram_charge_id'),
    unlockedAt: integer('unlocked_at').notNull().default(0),
    revokedAt: integer('revoked_at'),
    updatedAt: integer('updated_at').notNull().default(0),
  },
  (t) => ({
    userCourseUniqueIdx: uniqueIndex('uidx_course_enroll_user_course').on(t.userId, t.courseId),
    userStatusIdx: index('idx_course_enroll_user').on(t.userId, t.status),
  })
);

export const courseProgress = table(
  'course_progress',
  {
    progressId: text('progress_id').primaryKey(), // "${userId}:${lessonId}"
    userId: integer('user_id').notNull(),
    courseId: text('course_id').notNull(),
    lessonId: text('lesson_id').notNull(),
    completed: integer('completed').notNull().default(1),
    quizScorePct: integer('quiz_score_pct').notNull().default(100),
    completedAt: integer('completed_at').notNull().default(0),
    updatedAt: integer('updated_at').notNull().default(0),
  },
  (t) => ({
    userLessonUniqueIdx: uniqueIndex('uidx_course_prog_user_lesson').on(t.userId, t.lessonId),
    userCourseIdx: index('idx_course_prog_user_course').on(t.userId, t.courseId),
  })
);

// ============================================================================
// REVISION 43.4 — CREATOR SUBMISSIONS QUEUE (Additive-Only, Zero Column Changes)
// ============================================================================

export const courseSubmissions = table(
  'course_submissions',
  {
    submissionId: text('submission_id').primaryKey(),
    creatorUserId: integer('creator_user_id').notNull(),
    creatorName: text('creator_name').notNull().default(''),
    title: text('title').notNull(),
    level: text('level').notNull().default('B2'),
    category: text('category').notNull().default('ielts'),
    sampleLessonSummary: text('sample_lesson_summary').notNull().default(''),
    proposedPriceStars: integer('proposed_price_stars').notNull().default(149),
    status: text('status').notNull().default('pending'), // 'pending' | 'approved' | 'rejected'
    reviewNote: text('review_note').notNull().default(''),
    reviewedBy: integer('reviewed_by'),
    createdAt: integer('created_at').notNull().default(0),
    reviewedAt: integer('reviewed_at'),
  },
  (t) => ({
    creatorIdx: index('idx_course_sub_creator').on(t.creatorUserId, t.createdAt),
    statusIdx: index('idx_course_sub_status').on(t.status, t.createdAt),
  })
);


