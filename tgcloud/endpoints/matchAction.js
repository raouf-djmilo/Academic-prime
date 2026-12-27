import { handleMatchAction } from '../lib/gameHandlers.js';

export default async function (input, ctx) {
  return handleMatchAction(ctx, input);
}
