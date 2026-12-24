// tgcloud Endpoint: presenceLeave
// Instant offline signal fired via sendBeacon / fetch({ keepalive: true }) on pagehide/beforeunload.
import { handlePresenceLeave } from '../lib/gamePresence.js';

export default async function (input, ctx) {
  return handlePresenceLeave(ctx, input);
}
