import { handleChallengeGameFriend } from '../lib/gameInviteQueue.js';

export default async function (input, ctx) {
  return handleChallengeGameFriend(ctx, input);
}
