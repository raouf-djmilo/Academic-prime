// Verification Suite for Rank v1 (Zero-Migration Founders Season) + tts-q:v2 & iOS playbackRate guard
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
// @ts-ignore pure shared JS module
import { computeRankTier as serverComputeRankTier } from '../tgcloud/lib/gameUtils.js';
import { computeRankTier as clientComputeRankTier } from '../src/games/core/roomClient';
import { RANK_DIVISIONS } from '../src/games/core/rankClient';
import { formatCompactCount } from '../src/components/TopHud';
import { buildTtsCacheKey, TTS_MODEL } from '../workers/vox-audit/src/tts';

const ROOT = process.cwd();

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

async function loadRankEngine() {
  const enginePath = path.join(ROOT, 'tgcloud/lib/rankEngine.js');
  const gameUtilsUrl = 'file:///' + path.join(ROOT, 'tgcloud/lib/gameUtils.js').replace(/\\/g, '/');
  const cardThemesUrl = 'file:///' + path.join(ROOT, 'tgcloud/lib/cardThemes.js').replace(/\\/g, '/');

  let src = fs.readFileSync(enginePath, 'utf8');
  src = src
    .replace(
      "import { cache, db } from 'sdk';",
      `const cache = { get: async () => null, set: async () => {}, delete: async () => {} }; const db = {};`
    )
    .replace(
      "import { eq, gt, or } from 'sdk/db';",
      `const eq = (col, val) => ({ op: 'eq', col, val }); const gt = (col, val) => ({ op: 'gt', col, val }); const or = (...conds) => ({ op: 'or', conds });`
    )
    .replace(
      "import { requireAuthUser } from './profileSync.js';",
      `const requireAuthUser = () => ({ telegramId: 1 });`
    )
    .replace("from './gameUtils.js'", `from '${gameUtilsUrl}'`)
    .replace("from './cardThemes.js'", `from '${cardThemesUrl}'`)
    .replace(
      "from '../schema.js';",
      `from 'data:text/javascript,` +
        encodeURIComponent(
          `export const gameProfiles = { __t: "profiles", userId: "userId", arcadeXp: "arcadeXp" };` +
            `export const userFriends = { __t: "friends", userId: "userId", friendId: "friendId" };` +
            `export const users = { __t: "users", telegramId: "telegramId" };`
        ) +
        `';`
    );
  const modUrl = 'data:text/javascript;base64,' + Buffer.from(src, 'utf8').toString('base64');
  return import(modUrl) as Promise<{
    RANK_SEASON_LABEL: string;
    RANK_TIERS: Array<{ id: string; minSp: number; maxSp: number | null }>;
    GLOBAL_CACHE_KEY: string;
    ME_CACHE_PREFIX: string;
    isEligibleRankedProfile: (row: Record<string, unknown>) => boolean;
    compareRankedProfiles: (a: Record<string, unknown>, b: Record<string, unknown>) => number;
    buildLeaderboardResponse: (opts: {
      dbClient: unknown;
      cacheClient: unknown;
      userId: number;
      scope: 'global' | 'friends';
      limit?: number;
      nowMs?: number;
    }) => Promise<Record<string, unknown>>;
  }>;
}

function createMockDb(seed: {
  profiles: Record<string, unknown>[];
  users: Record<string, unknown>[];
  friends: Record<string, unknown>[];
}) {
  const match = (row: Record<string, unknown>, cond: Record<string, unknown> | undefined): boolean => {
    if (!cond) return true;
    if (cond.op === 'eq') return String(row[String(cond.col)]) === String(cond.val);
    if (cond.op === 'gt') return Number(row[String(cond.col)] || 0) > Number(cond.val || 0);
    if (cond.op === 'or') return (cond.conds as Record<string, unknown>[]).some((c) => match(row, c));
    return true;
  };
  return {
    select: () => ({
      from: (tbl: { __t: string }) => {
        const list = () => seed[tbl.__t as keyof typeof seed] || [];
        return {
          all: async () => [...list()],
          where: (cond: Record<string, unknown>) => ({
            all: async () => list().filter((r) => match(r, cond)),
            get: async () => list().find((r) => match(r, cond)) || null,
          }),
        };
      },
    }),
  };
}

function createMockCache() {
  const map = new Map<string, unknown>();
  return {
    map,
    get: async (k: string) => map.get(k) ?? null,
    set: async (k: string, v: unknown) => { map.set(k, v); },
    delete: async (k: string) => { map.delete(k); },
  };
}

async function main() {
  // ── 1. Master removed + Bronze -> Diamond exact threshold parity ──────
  const typesSrc = fs.readFileSync(path.join(ROOT, 'src/games/core/types.ts'), 'utf8');
  assert.ok(!typesSrc.includes("'Master'"), 'Orphan Master tier MUST be removed from RankTier');

  const engine = await loadRankEngine();
  assert.equal(engine.RANK_SEASON_LABEL, 'Founders Season');
  assert.equal(engine.RANK_TIERS.length, 5);
  assert.equal(RANK_DIVISIONS.length, 5);
  for (const [sp, expected] of [
    [0, 'Bronze'], [299, 'Bronze'],
    [300, 'Silver'], [899, 'Silver'],
    [900, 'Gold'], [1999, 'Gold'],
    [2000, 'Platinum'], [3999, 'Platinum'],
    [4000, 'Diamond'], [12000, 'Diamond'],
  ] as const) {
    assert.equal(serverComputeRankTier(sp), expected, `Server tier mismatch at ${sp}`);
    assert.equal(clientComputeRankTier(sp), expected, `Client tier mismatch at ${sp}`);
  }

  // ── 2. Active filter + stable tie-breaker (no updatedAt!) ─────────────
  assert.equal(engine.isEligibleRankedProfile({ arcadeXp: 0, matchesPlayed: 5, soloSessions: 0 }), false);
  assert.equal(engine.isEligibleRankedProfile({ arcadeXp: 120, matchesPlayed: 0, soloSessions: 0 }), false);
  assert.equal(engine.isEligibleRankedProfile({ arcadeXp: 40, matchesPlayed: 0, soloSessions: 1 }), true);

  const mockDb = createMockDb({
    profiles: [
      { userId: 10, arcadeXp: 0, wins: 0, avgAccuracy: 0, matchesPlayed: 2, soloSessions: 0, tokens: 50, estimatedBand: 6.0, updatedAt: 999 }, // excluded (0 SP)
      { userId: 11, arcadeXp: 500, wins: 0, avgAccuracy: 0, matchesPlayed: 0, soloSessions: 0, tokens: 50, estimatedBand: 6.0, updatedAt: 999 }, // excluded (0 matches/solo)
      { userId: 202, arcadeXp: 900, wins: 5, avgAccuracy: 70, matchesPlayed: 8, soloSessions: 0, tokens: 999, estimatedBand: 6.5, hlrMemoryJson: '{"secret":1}', updatedAt: 100 },
      { userId: 101, arcadeXp: 900, wins: 5, avgAccuracy: 70, matchesPlayed: 8, soloSessions: 0, tokens: 888, estimatedBand: 7.0, hlrMemoryJson: '{"secret":2}', updatedAt: 9999 }, // wins tie via userId ASC despite newer updatedAt!
      { userId: 303, arcadeXp: 900, wins: 6, avgAccuracy: 60, matchesPlayed: 9, soloSessions: 0, tokens: 777, estimatedBand: 5.5, hlrMemoryJson: '{}', updatedAt: 50 }, // #1 (more wins)
      { userId: 404, arcadeXp: 900, wins: 5, avgAccuracy: 82, matchesPlayed: 7, soloSessions: 0, tokens: 666, estimatedBand: 6.0, hlrMemoryJson: '{}', updatedAt: 10 }, // #2 (higher avgAccuracy)
    ],
    users: [
      { telegramId: 101, firstName: 'Amina', lastName: 'K', username: 'secret_amina', photoUrl: 'https://example.com/a.jpg' },
      { telegramId: 202, firstName: '', lastName: '', username: 'secret_202', photoUrl: '' }, // empty name -> "Scholar"
      { telegramId: 303, firstName: 'Karim', lastName: 'Ben', username: 'secret_karim', photoUrl: '' },
      { telegramId: 404, firstName: 'Lina', lastName: '', username: 'secret_lina', photoUrl: '' },
    ],
    friends: [
      { pairKey: '101:202', userId: 101, friendId: 202 },
    ],
  });
  const mockCache = createMockCache();

  const globalRes = await engine.buildLeaderboardResponse({
    dbClient: mockDb,
    cacheClient: mockCache,
    userId: 101,
    scope: 'global',
    nowMs: 1_000_000,
  });
  const top = globalRes.topEntries as Array<Record<string, unknown>>;
  assert.equal(top.length, 4, 'Dead/0-SP accounts must be excluded');
  assert.deepEqual(
    top.map((r) => r.displayName),
    ['Karim B.', 'Lina', 'Amina K.', 'Scholar'],
    'Tie-breaker must follow SP -> wins -> avgAccuracy -> userId ASC'
  );

  // Strict privacy projection check on ALL rows
  for (const row of top) {
    for (const forbidden of ['tokens', 'telegramId', 'userId', 'username', 'email', 'hlrMemoryJson', 'estimatedBand', 'skillTheta', '_uidKey']) {
      assert.equal(forbidden in row, false, `topEntries MUST NOT expose ${forbidden}`);
    }
  }
  const myEntry = globalRes.myEntry as Record<string, unknown>;
  assert.equal(myEntry.rank, 3);
  assert.equal(myEntry.estimatedBand, 7.0, 'myEntry alone may include caller estimatedBand');

  // Reconcile fresh myEntry into cached stale Top 50
  const cachedGlobal = mockCache.map.get(engine.GLOBAL_CACHE_KEY) as { rows: Array<Record<string, unknown>>; totalRanked: number; updatedAt: number };
  cachedGlobal.rows[2].sp = 850; // simulate stale global cache for caller
  await mockCache.delete(`${engine.ME_CACHE_PREFIX}101`);
  const freshMerged = await engine.buildLeaderboardResponse({
    dbClient: mockDb,
    cacheClient: mockCache,
    userId: 101,
    scope: 'global',
    nowMs: 1_005_000,
  });
  const mergedMyRow = (freshMerged.topEntries as Array<Record<string, unknown>>).find((r) => r.isMe);
  assert.equal(mergedMyRow?.sp, (freshMerged.myEntry as Record<string, unknown>).sp, 'myEntry and Top 50 row must always agree');

  // Friends scope (mutual user_friends bidirectional)
  const friendsRes = await engine.buildLeaderboardResponse({
    dbClient: mockDb,
    cacheClient: mockCache,
    userId: 101,
    scope: 'friends',
    nowMs: 1_010_000,
  });
  const friendRows = friendsRes.topEntries as Array<Record<string, unknown>>;
  assert.equal(friendRows.length, 2, 'Friends scope must contain caller + mutual friend only');
  assert.equal(friendsRes.activeFriendsCount, 1);

  // Settlement cache invalidation checks
  const settleSrc = stripComments(fs.readFileSync(path.join(ROOT, 'tgcloud/lib/matchSettlement.js'), 'utf8'));
  assert.ok(settleSrc.includes('`rank:me:${uid}`') && settleSrc.includes('`rank:me:${player1Id}`') && settleSrc.includes('`rank:me:${player2Id}`'));
  const echoSettleSrc = stripComments(fs.readFileSync(path.join(ROOT, 'tgcloud/lib/echoSettlement.js'), 'utf8'));
  assert.ok(echoSettleSrc.includes('`rank:me:${uidNum}`'));

  // ── 3. RankHub UI Hygiene (zero XP, zero blur, zero AI/dev words) ─────
  const hubSrc = stripComments(fs.readFileSync(path.join(ROOT, 'src/components/RankHub.tsx'), 'utf8'));
  assert.ok(!/\bXP\b/.test(hubSrc), 'RankHub must contain ZERO XP text');
  assert.ok(!hubSrc.includes('backdrop-blur'), 'RankHub must contain ZERO backdrop-blur');
  assert.ok(!hubSrc.includes('Master'), 'RankHub must not mention removed Master tier');
  assert.ok(!hubSrc.includes('Founders Season') && !hubSrc.includes('Arena Ladder'), 'Header clutter text must be removed from RankHub');
  for (const banned of ['AI', 'LLM', 'Gemini', 'Worker', 'TTS', 'Neural', 'prompt', 'scorecard']) {
    const re = new RegExp(`['">][^'"<]*\\b${banned}\\b[^'"<]*['"<]`, 'i');
    assert.ok(!re.test(hubSrc), `RankHub UI must not mention ${banned}`);
  }

  // ── 4. tts-q:v2 cache bump + iOS el.load() / onplaying playbackRate ──
  assert.ok(buildTtsCacheKey(TTS_MODEL, 'Hello world?').startsWith('tts-q:v2|'), 'TTS cache key MUST be bumped to v2');
  const ansSrc = stripComments(fs.readFileSync(path.join(ROOT, 'src/games/cartridges/vox-duel/AnswererStageView.tsx'), 'utf8'));
  assert.ok(ansSrc.includes('if (srcChanged)'), 'AnswererStageView must skip el.load() when src is unchanged');
  assert.ok(ansSrc.includes('el.onplaying'), 'AnswererStageView must re-apply playbackRate inside onplaying');

  const profileSrc = stripComments(fs.readFileSync(path.join(ROOT, 'src/components/ProfileHub.tsx'), 'utf8'));
  assert.ok(profileSrc.includes("'Lesson XP'"), 'ProfileHub must clarify Lesson XP vs Arena SP');

  // ── 5. Rank v1.4 Bare Mascot Cups, Smooth Tabs, Light Skin Bars & 10->15 ──
  assert.ok(fs.existsSync(path.join(ROOT, 'public/icons/rank/trophy_global.webp')), 'trophy_global.webp must exist');
  assert.ok(fs.existsSync(path.join(ROOT, 'public/icons/rank/trophy_friends.webp')), 'trophy_friends.webp must exist');
  assert.ok(fs.existsSync(path.join(ROOT, 'public/icons/rank/trophy_divisions.webp')), 'trophy_divisions.webp must exist');
  for (const tierSlug of ['bronze', 'silver', 'gold', 'platinum', 'diamond']) {
    assert.ok(fs.existsSync(path.join(ROOT, `public/icons/rank/div_${tierSlug}.webp`)), `div_${tierSlug}.webp must exist`);
    assert.ok(hubSrc.includes(`./icons/rank/div_${tierSlug}.webp`), `RankHub must render div_${tierSlug}.webp`);
  }
  assert.ok(hubSrc.includes('./icons/a7_coin_3d.webp'), 'RankHub Divisions must use official coin image icon');
  assert.ok(hubSrc.includes('./icons/tickets/ticket_gold_') && hubSrc.includes('./icons/tickets/ticket_silver_'), 'RankHub Divisions must use official ticket image icons');
  assert.ok(hubSrc.includes('goldTickets: 35') && hubSrc.includes('goldTickets: 50') && hubSrc.includes('silverTickets: 100') && hubSrc.includes('coins: 100000'), 'RankHub Division rewards must match exact Platinum/Diamond targets');
  assert.ok(hubSrc.includes('View more') && hubSrc.includes('a.minSp - b.minSp'), 'RankHub Divisions must order Bronze -> Diamond with View more toggle');
  const divSection = hubSrc.slice(hubSrc.indexOf('const renderDivisionsPanel'));
  assert.ok(!divSection.includes('bg-[#FFFBEB]') && !divSection.includes('border-[#FDE68A]') && !divSection.includes('border-[#FDE047]'), 'Division reward icons & expanded view must have ZERO colored/neon borders or backgrounds');
  assert.ok(!divSection.includes('bg-[#F0F9FF]') && !divSection.includes('border-[#BAE6FD]'), 'View more toggle must render as bare text without background/border');
  assert.ok(!divSection.includes('grayscale opacity-45') && !divSection.includes('opacity-65'), 'Division emblems and reward icons must stay crisp and full-color even when locked');
  assert.ok(divSection.includes('Locked · Complete level to claim') && divSection.includes('Complete Level'), 'Divisions must clearly state rewards unlock after completing the level');

  const trophySrc = stripComments(fs.readFileSync(path.join(ROOT, 'src/components/rank/RankTrophyIcon.tsx'), 'utf8'));
  assert.ok(trophySrc.includes('useId()'), 'RankTrophyIcon must scope SVG clipPath IDs via useId()');
  assert.ok(!/keyhole|padlock|\block\b/i.test(trophySrc), 'RankTrophyIcon must NOT render any lock/keyhole on Divisions');

  const carouselSrc = stripComments(fs.readFileSync(path.join(ROOT, 'src/components/rank/TrophyTriangleCarousel.tsx'), 'utf8'));
  assert.ok(carouselSrc.includes('/icons/rank/trophy_global.webp'), 'Global cup must use custom trophy_global.webp');
  assert.ok(carouselSrc.includes('/icons/rank/trophy_friends.webp'), 'Friends cup must use custom trophy_friends.webp');
  assert.ok(carouselSrc.includes('/icons/rank/trophy_divisions.webp'), 'Divisions cup must use custom trophy_divisions.webp');
  assert.ok(!carouselSrc.includes('framer-motion'), 'Carousel must drop framer-motion for smooth switching');
  assert.ok(!carouselSrc.includes('tactile-25d'), 'Cups must have ZERO card box/tactile background');
  assert.ok(!carouselSrc.includes('border-[#FCD34D]') && !carouselSrc.includes('#FFFBEB'), 'Cups must have ZERO yellow card background/border');
  assert.ok(carouselSrc.includes('bg-transparent border-0'), 'Cups must render bare on canvas');

  assert.ok(!hubSrc.includes('framer-motion') && !hubSrc.includes('AnimatePresence'), 'RankHub must drop AnimatePresence/framer-motion for silky 60fps switching');
  assert.ok(hubSrc.includes('SimpleTimelineBar') && hubSrc.includes('h-[6px]'), 'RankHub must render slim flat cool progress line');
  assert.ok(hubSrc.includes('PlayerSkinBannerBar') && hubSrc.includes('assets?.nameplate || assets?.cardBackdrop'), 'RankHub must render player equipped banner/skin');
  assert.ok(hubSrc.includes('INITIAL_VISIBLE = 10') && hubSrc.includes('MAX_VISIBLE = 15') && hubSrc.includes('Show more'), 'RankHub must paginate 10 -> Show more -> 15');
  assert.ok(!hubSrc.includes('rgba(15,23,42') && !hubSrc.includes('#11131A') && !hubSrc.includes('#0D071A') && !hubSrc.includes('#0F172A') && !hubSrc.includes('#12151E'), 'RankHub must contain ZERO dark/black/deep bar themes');
  assert.ok(!hubSrc.includes('#${entry.rank}'), 'RankHub must NOT render # prefix or circle around rank number');
  assert.ok(!/backdrop-blur/.test(trophySrc) && !/backdrop-blur/.test(carouselSrc));

  // ── 6. TopHud unified capsule + compact K/M formatting ────────────────
  assert.equal(formatCompactCount(0), '0');
  assert.equal(formatCompactCount(999), '999');
  assert.equal(formatCompactCount(1000), '1K');
  assert.equal(formatCompactCount(1250), '1.2K');
  assert.equal(formatCompactCount(9999), '9.9K');
  assert.equal(formatCompactCount(10000), '10K');
  assert.equal(formatCompactCount(100000), '100K');
  assert.equal(formatCompactCount(999999), '999K');
  assert.equal(formatCompactCount(1000000), '1M');
  assert.equal(formatCompactCount(1250000), '1.2M');
  assert.equal(formatCompactCount(12000000), '12M');

  const hudSrc = stripComments(fs.readFileSync(path.join(ROOT, 'src/components/TopHud.tsx'), 'utf8'));
  assert.ok(hudSrc.includes('aria-label="Tickets and coins"'), 'TopHud must unify Silver, Gold & Coins inside one capsule');
  assert.ok(hudSrc.includes('size={28}'), 'TopHud streak flame icon must be enlarged and aligned');
  assert.ok(!hudSrc.includes('backdrop-blur'), 'TopHud must contain ZERO backdrop-blur');

  console.log('verify_rank_v1: PASS (noMaster=ok, tiers=exact, tieBreak=stable, privacy=strict, cacheSync=ok, friends=ok, ttsV2=ok, rankV17=ok, topHudV43=ok)');
}

main();
