import { handleReviewSrsCard } from '../lib/apiHandlers.js';

export default async function (input, ctx) {
  return handleReviewSrsCard(ctx, input);
}
