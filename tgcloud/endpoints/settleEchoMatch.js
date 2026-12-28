import { handleSettleEchoMatch } from '../lib/echoSettlement.js';

export default async function (input, ctx) {
  return handleSettleEchoMatch(ctx, input);
}
