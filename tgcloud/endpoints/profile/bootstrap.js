// Telegram Serverless Endpoint: profile/bootstrap
import { runProfileBootstrap } from '../../lib/profileSync.js';

export default async function handler(ctx) {
  return runProfileBootstrap(ctx);
}
