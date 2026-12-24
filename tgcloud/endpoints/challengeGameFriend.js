import { handleChallengeGameFriend } from '../lib/gameHandlers.js';

export default async function (input, ctx) {
  return handleChallengeGameFriend(ctx, input);
}
