// Admin-Only CLI Task: Save S2S Ad Postback Worker bridge config in tgcloud KV ('config:ad_postback').
// Not exposed as a public Mini App /api/* endpoint.
// Usage:
//   npx @tgcloud/cli run tasks/setAdPostbackConfig "{ workerBaseUrl: 'https://premium-academic-voice-hub.<subd>.workers.dev', internalSecret: '<64_HEX_SECRET>', testMode: false }"
import { saveAdPostbackConfig } from '../lib/ticketWallet.js';

export default async function (input = {}) {
  return saveAdPostbackConfig({
    workerBaseUrl: input.workerBaseUrl || input.AD_LEDGER_BASE_URL || '',
    internalSecret: input.internalSecret || input.AD_INTERNAL_SECRET || '',
    testMode: Boolean(input.testMode),
  });
}
