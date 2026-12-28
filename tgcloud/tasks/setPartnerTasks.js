// Admin-Only CLI Task: Update PARTNER TASKS list in tgcloud KV ('config:partner_tasks').
// Not exposed as a public Mini App /api/* endpoint.
// Usage:
//   npx @tgcloud/cli run tasks/setPartnerTasks '{"tasks":[{"id":"ielts_tips","title":"IELTS Daily Tips","subtitle":"Join our partner channel","url":"https://t.me/example","rewardSilver":1,"enabled":true}]}'
//   npx @tgcloud/cli run tasks/setPartnerTasks '{"tasks":[]}'
import { savePartnerTasksConfig } from '../lib/ticketWallet.js';

export default async function (input = {}) {
  return savePartnerTasksConfig({ tasks: Array.isArray(input.tasks) ? input.tasks : [] });
}
