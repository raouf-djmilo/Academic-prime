// tgcloud Endpoint: inspectFriendProfile
// Returns strict Public Projection of a player + 6-state Friend FSM + idempotent lazy materialization.
import { handleInspectFriendProfile } from '../lib/friendRequests.js';

export default async function (input, ctx) {
  return handleInspectFriendProfile(ctx, input);
}
