import { handleUpdateRoomConfig } from '../lib/gameHandlers.js';

export default async function (input, ctx) {
  return handleUpdateRoomConfig(ctx, input);
}
