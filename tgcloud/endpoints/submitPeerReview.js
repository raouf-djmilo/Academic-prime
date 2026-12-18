import { handleSubmitPeerReview } from '../lib/apiHandlers.js';

export default async function (input, ctx) {
  return handleSubmitPeerReview(ctx, input);
}
