import { handleRematchRoom } from '../lib/gameInviteQueue.js';

export default async function (input, ctx) {
  return handleRematchRoom(ctx, input);
}
