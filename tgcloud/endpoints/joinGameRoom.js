import { handleJoinGameRoom } from '../lib/gameHandlers.js';

export default async function (input, ctx) {
  return handleJoinGameRoom(ctx, input);
}
