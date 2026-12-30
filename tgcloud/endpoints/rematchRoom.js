import { handleDeclineRematch, handleRematchRoom } from '../lib/gameInviteQueue.js';

export default async function (input, ctx) {
  if (input && input.action === 'decline') {
    return handleDeclineRematch(ctx, input);
  }
  return handleRematchRoom(ctx, input);
}
