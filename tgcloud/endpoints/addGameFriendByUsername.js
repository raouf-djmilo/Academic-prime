import { handleAddGameFriendByUsername } from '../lib/gameHandlers.js';

export default async function (input, ctx) {
  return handleAddGameFriendByUsername(ctx, input);
}
