import { handleSaveSrsWord } from '../lib/apiHandlers.js';

export default async function (input, ctx) {
  return handleSaveSrsWord(ctx, input);
}
