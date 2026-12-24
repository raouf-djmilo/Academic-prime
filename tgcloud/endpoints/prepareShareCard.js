// tgcloud Endpoint: prepareShareCard
// Calls Bot API 8.0 savePreparedInlineMessage for one-tap Telegram.WebApp.shareMessage() cards.
import { handlePrepareShareCard } from '../lib/shareCards.js';

export default async function (input, ctx) {
  return handlePrepareShareCard(ctx, input);
}
