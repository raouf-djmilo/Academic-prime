import { handleRespondFriendRequest } from '../lib/friendRequests.js';

export default async function (input, ctx) {
  return handleRespondFriendRequest(ctx, input);
}
