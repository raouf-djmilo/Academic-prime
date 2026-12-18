import { runProfileBootstrap, runProfileSync } from '../lib/profileSync.js';

export default async function (input, ctx) {
  if (input?.action === 'boot') {
    return runProfileBootstrap(ctx);
  }
  return runProfileSync(ctx, input);
}
