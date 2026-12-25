import { handleAdvanceOnTimeout } from '../lib/gameHandlers.js';

export default async function (input, ctx) {
  return handleAdvanceOnTimeout(ctx, input);
}
