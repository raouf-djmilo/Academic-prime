import { handlePresenceHeartbeat } from '../lib/gamePresence.js';

export default async function (input, ctx) {
  return handlePresenceHeartbeat(ctx, input);
}
