// tgcloud Endpoint: renderVsCard
// Generates dynamic SVG cards for VS Match Rooms and Friend Requests from live SQLite records.
// Also supports optional fast external PNG conversion via CARD_RENDER_BASE_URL (Rust/Go resvg service).
import { db } from 'sdk';
import { eq } from 'sdk/db';
import { gameParticipants, gameProfiles, gameRooms, users } from '../schema.js';
import { normalizeRoomCode } from '../lib/gameHandlers.js';
import { resolveCardRendererEnv } from '../lib/cardConfig.js';
import {
  buildExternalCardImageUrl,
  buildFriendRequestCardSvg,
  buildVsRoomCardSvg,
} from '../lib/inviteCards.js';

const GAME_TITLES = {
  'arch-ping': { title: 'Vocab Sprint', skill: 'Reading · Writing' },
  'cue-duel': { title: 'Cue Card Duel', skill: 'Speaking' },
  'echo-relay': { title: 'Echo Relay', skill: 'Listening · Speaking' },
  'paraphrase-clash': { title: 'Paraphrase Clash', skill: 'Reading · Writing' },
  'campus-3d': { title: 'Campus Quest 3D', skill: 'Listening · Map' },
};

export default async function (input = {}, ctx = {}) {
  const env = await resolveCardRendererEnv(ctx);
  const type = String(input.type || 'room').trim().toLowerCase();

  if (type === 'friend') {
    const uid = Number(input.userId || 0);
    const u = uid > 0 ? await db.select().from(users).where(eq(users.telegramId, uid)).get() : null;
    const gp = uid > 0 ? await db.select().from(gameProfiles).where(eq(gameProfiles.userId, uid)).get() : null;
    const fromName = u
      ? [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || 'Player'
      : String(input.name || 'Player');
    const params = {
      fromName,
      username: u?.username || String(input.username || ''),
      rankTier: gp?.rankTier || String(input.rank || 'Bronze'),
      tokens: Number(gp?.tokens || input.tokens || 0),
      userSeed: String(uid || fromName),
    };
    return {
      ok: true,
      mimeType: 'image/svg+xml',
      pngUrl: buildExternalCardImageUrl('friend', params, env, { format: 'png' }),
      jpgUrl: buildExternalCardImageUrl('friend', params, env, { format: 'jpg' }),
      svg: buildFriendRequestCardSvg(params),
    };
  }

  const roomCode = normalizeRoomCode(input.roomCode || input.code);
  const room = roomCode
    ? await db.select().from(gameRooms).where(eq(gameRooms.roomCode, roomCode)).get()
    : null;
  const meta = GAME_TITLES[room?.gameId || input.gameId || 'arch-ping'] || GAME_TITLES['arch-ping'];

  let hostName = String(input.hostName || 'Player');
  let hostRank = 'Bronze';
  let hostTokens = 0;
  let hostSeed = roomCode || 'host';
  let opponentName = '';
  let opponentRank = '';
  let opponentSeed = 'opp';

  if (room) {
    const participants = await db
      .select()
      .from(gameParticipants)
      .where(eq(gameParticipants.roomCode, roomCode))
      .all();
    const hostId = Number(room.hostUserId);
    hostSeed = String(hostId);
    const hostUser = await db.select().from(users).where(eq(users.telegramId, hostId)).get();
    const hostProfile = await db
      .select()
      .from(gameProfiles)
      .where(eq(gameProfiles.userId, hostId))
      .get();
    if (hostUser) {
      hostName = [hostUser.firstName, hostUser.lastName].filter(Boolean).join(' ').trim() || 'Host';
    }
    if (hostProfile) {
      hostRank = hostProfile.rankTier || 'Bronze';
      hostTokens = Number(hostProfile.tokens || 0);
    }
    const guest = (participants || []).find((p) => Number(p.userId) !== hostId);
    if (guest) {
      const gUser = await db.select().from(users).where(eq(users.telegramId, Number(guest.userId))).get();
      const gProf = await db
        .select()
        .from(gameProfiles)
        .where(eq(gameProfiles.userId, Number(guest.userId)))
        .get();
      opponentName = gUser
        ? [gUser.firstName, gUser.lastName].filter(Boolean).join(' ').trim() || 'Player'
        : 'Opponent';
      opponentRank = gProf?.rankTier || 'Bronze';
      opponentSeed = String(guest.userId);
    }
  }

  const cardParams = {
    roomCode: roomCode || 'DEMO',
    gameTitle: meta.title,
    skillLabel: meta.skill,
    hostName,
    hostRank,
    hostTokens,
    hostSeed,
    opponentName,
    opponentRank,
    opponentSeed,
    rewardTokens: 30,
  };

  return {
    ok: true,
    mimeType: 'image/svg+xml',
    pngUrl: buildExternalCardImageUrl('room', cardParams, env, { format: 'png' }),
    jpgUrl: buildExternalCardImageUrl('room', cardParams, env, { format: 'jpg' }),
    svg: buildVsRoomCardSvg(cardParams),
  };
}
