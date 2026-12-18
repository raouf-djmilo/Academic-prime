import { normalizeInvocation, runProfileBootstrap } from '../lib/profileSync.js';

export default async function handler(arg1, arg2) {
  const { ctx } = normalizeInvocation(arg1, arg2);
  return runProfileBootstrap(ctx);
}
