import { handleCreateGameRoom } from '../lib/gameHandlers.js';

export default async function (input, ctx) {
  return handleCreateGameRoom(ctx, input);
}
