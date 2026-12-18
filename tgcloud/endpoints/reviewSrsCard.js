import { normalizeInvocation } from '../lib/profileSync.js';
import { handleReviewSrsCard } from '../lib/apiHandlers.js';

export default async function handler(arg1, arg2) {
  const { ctx, payload } = normalizeInvocation(arg1, arg2);
  return handleReviewSrsCard(ctx, payload);
}
