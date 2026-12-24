import { handleGetGameRoom } from '../lib/gameHandlers.js';

export default async function (input, ctx) {
  return handleGetGameRoom(ctx, input);
}
