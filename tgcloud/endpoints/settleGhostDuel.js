import { handleSettleGhostDuel } from '../lib/ghostDuel.js';

export default async function (input, ctx) {
  return handleSettleGhostDuel(ctx, input);
}
