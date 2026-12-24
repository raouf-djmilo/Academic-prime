import { handleRespondGameInvite } from '../lib/gameInviteQueue.js';

export default async function (input, ctx) {
  return handleRespondGameInvite(ctx, input);
}
