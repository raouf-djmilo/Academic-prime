// tgcloud Endpoint: removeFriend
// Removes an accepted friendship cleanly between the caller and targetUserId.
import { handleRemoveFriend } from '../lib/friendRequests.js';

export default async function (input, ctx) {
  return handleRemoveFriend(ctx, input);
}
