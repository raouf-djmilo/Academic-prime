import { runProfileBootstrap } from '../lib/profileSync.js';

export default async function (input, ctx) {
  return runProfileBootstrap(ctx, input);
}
