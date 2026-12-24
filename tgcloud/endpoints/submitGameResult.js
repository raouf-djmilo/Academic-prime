import { handleSubmitGameResult } from '../lib/gameHandlers.js';

export default async function (input, ctx) {
  return handleSubmitGameResult(ctx, input);
}
