import { handleSetRoomReady } from '../lib/gameHandlers.js';

export default async function (input, ctx) {
  return handleSetRoomReady(ctx, input);
}
