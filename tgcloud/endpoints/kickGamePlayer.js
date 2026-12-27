import { handleKickGamePlayer } from '../lib/gameHandlers.js';

export default async function (input, ctx) {
  return handleKickGamePlayer(ctx, input);
}
