import { handleStartGameRoom } from '../lib/gameHandlers.js';

export default async function (input, ctx) {
  return handleStartGameRoom(ctx, input);
}
