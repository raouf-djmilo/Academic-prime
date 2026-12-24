import { handleGameVoiceSignal } from '../lib/gameVoiceSignal.js';

export default async function (input, ctx) {
  return handleGameVoiceSignal(ctx, input);
}
