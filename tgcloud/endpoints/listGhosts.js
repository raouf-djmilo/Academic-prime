import { handleListGhosts } from '../lib/ghostDuel.js';

export default async function (_input, ctx) {
  return handleListGhosts(ctx);
}
