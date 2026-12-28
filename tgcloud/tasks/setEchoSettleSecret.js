// Admin-Only CLI Task: Save shared ECHO_SETTLE_SECRET in tgcloud KV ('config:echo_settle').
// Not exposed as a public Mini App /api/* endpoint.
// Usage:
//   npx @tgcloud/cli run tasks/setEchoSettleSecret "{ secret: '<64_HEX_SECRET>' }"
import { saveEchoSettleConfig } from '../lib/echoSettlement.js';

export default async function (input = {}) {
  return saveEchoSettleConfig({
    secret: input.secret || input.ECHO_SETTLE_SECRET || '',
  });
}
