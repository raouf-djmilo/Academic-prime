import { handleSettleMatch } from '../lib/matchSettlement.js';

export default async function (input, ctx) {
  return handleSettleMatch(ctx, input);
}
