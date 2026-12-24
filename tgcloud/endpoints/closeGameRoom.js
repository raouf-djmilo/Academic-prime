import { handleCloseGameRoom } from '../lib/gameHandlers.js';

export default async function (input, ctx) {
  return handleCloseGameRoom(ctx, input);
}
