import { handleGetLeaderboard } from '../lib/rankEngine.js';

export default async function (input, ctx) {
  return handleGetLeaderboard(ctx, input);
}
