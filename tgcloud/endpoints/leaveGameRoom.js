// tgcloud Endpoint: leaveGameRoom (Revision 25A.2)
// Removes leaving player's seat and hard-purges the room if ActivePlayers === 0.
import { handleLeaveGameRoom } from '../lib/gameHandlers.js';

export default async function (input, ctx) {
  return handleLeaveGameRoom(ctx, input);
}
