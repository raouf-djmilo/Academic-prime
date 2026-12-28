// Admin-Only CLI Task: Manage S2S Ad Postback Worker bridge, Kill-Switch (adsMode),
// and optional Partner Tasks in tgcloud KV. Not exposed as a public Mini App /api/* endpoint.
// Usage (PowerShell-safe valid JSON):
//   npx @tgcloud/cli run tasks/setAdPostbackConfig '{"adsMode":"off"}'
//   npx @tgcloud/cli run tasks/setAdPostbackConfig '{"adsMode":"waterfall"}'
//   npx @tgcloud/cli run tasks/setAdPostbackConfig '{"workerBaseUrl":"https://...","internalSecret":"<64_HEX>","testMode":false,"adsMode":"off"}'
//   npx @tgcloud/cli run tasks/setAdPostbackConfig '{"adsMode":"waterfall","partnerTasks":[{"id":"ch1","title":"IELTS Daily","subtitle":"Join official English channel","url":"https://t.me/example","rewardSilver":1,"enabled":true}]}'
import { saveAdPostbackConfig, savePartnerTasksConfig } from '../lib/ticketWallet.js';

export default async function (input = {}) {
  const result = {};
  const hasAdPatch =
    input.workerBaseUrl !== undefined ||
    input.AD_LEDGER_BASE_URL !== undefined ||
    input.internalSecret !== undefined ||
    input.AD_INTERNAL_SECRET !== undefined ||
    input.testMode !== undefined ||
    input.adsMode !== undefined;

  if (hasAdPatch || input.partnerTasks === undefined) {
    result.adConfig = await saveAdPostbackConfig({
      workerBaseUrl: input.workerBaseUrl ?? input.AD_LEDGER_BASE_URL,
      internalSecret: input.internalSecret ?? input.AD_INTERNAL_SECRET,
      testMode: typeof input.testMode === 'boolean' ? input.testMode : undefined,
      adsMode: input.adsMode,
    });
  }

  if (Array.isArray(input.partnerTasks)) {
    result.partnerTasks = await savePartnerTasksConfig({ tasks: input.partnerTasks });
  }

  return { ok: true, ...result };
}
