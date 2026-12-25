import { handleListOpenRooms } from '../lib/gameHandlers.js';

export default async function (_input, ctx) {
  return handleListOpenRooms(ctx);
}
