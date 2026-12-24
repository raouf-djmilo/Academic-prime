import { handlePollGameInvites } from '../lib/gameInviteQueue.js';

export default async function (input, ctx) {
  return handlePollGameInvites(ctx, input);
}
