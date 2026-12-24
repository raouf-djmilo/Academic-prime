import { handleGetGameFriends } from '../lib/gameHandlers.js';

export default async function (input, ctx) {
  return handleGetGameFriends(ctx, input);
}
