import { handleAckGameInvite } from '../lib/gameInviteQueue.js';

export default async function (input, ctx) {
  return handleAckGameInvite(ctx, input);
}
