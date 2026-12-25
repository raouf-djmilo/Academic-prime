import { handleSyncTurnState } from '../lib/gameHandlers.js';

export default async function (input, ctx) {
  return handleSyncTurnState(ctx, input);
}
