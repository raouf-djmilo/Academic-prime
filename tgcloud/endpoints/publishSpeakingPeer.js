import { handlePublishSpeakingPeer } from '../lib/apiHandlers.js';

export default async function (input, ctx) {
  return handlePublishSpeakingPeer(ctx, input);
}
