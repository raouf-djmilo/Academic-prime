import { handleSendFriendRequest } from '../lib/friendRequests.js';

export default async function (input, ctx) {
  return handleSendFriendRequest(ctx, input);
}
