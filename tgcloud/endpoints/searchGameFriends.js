// tgcloud Endpoint: searchGameFriends
// Rate-limited (20 req/min) hybrid @username search returning Public Projection + Friend FSM state.
import { handleSearchGameFriends } from '../lib/friendRequests.js';

export default async function (input, ctx) {
  return handleSearchGameFriends(ctx, input);
}
