// tgcloud Endpoint: cancelFriendRequest
// Cancels the caller's own pending outgoing friend request.
import { handleCancelFriendRequest } from '../lib/friendRequests.js';

export default async function (input, ctx) {
  return handleCancelFriendRequest(ctx, input);
}
