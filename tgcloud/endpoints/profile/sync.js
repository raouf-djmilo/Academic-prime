// Telegram Serverless Endpoint: profile/sync
import { runProfileSync } from '../../lib/profileSync.js';

export default async function handler(ctx, payload) {
  return runProfileSync(ctx, payload);
}
