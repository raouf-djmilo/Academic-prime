import { normalizeInvocation } from '../lib/profileSync.js';
import { handleSubmitPeerReview } from '../lib/apiHandlers.js';

export default async function handler(arg1, arg2) {
  const { ctx, payload } = normalizeInvocation(arg1, arg2);
  return handleSubmitPeerReview(ctx, payload);
}
