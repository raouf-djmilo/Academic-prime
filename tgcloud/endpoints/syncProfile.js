import { normalizeInvocation, runProfileBootstrap, runProfileSync } from '../lib/profileSync.js';

export default async function handler(arg1, arg2) {
  const { ctx, payload } = normalizeInvocation(arg1, arg2);
  if (payload?.action === 'boot') {
    return runProfileBootstrap(ctx);
  }
  return runProfileSync(ctx, payload);
}
