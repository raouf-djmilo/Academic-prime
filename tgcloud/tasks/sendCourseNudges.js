// Admin-Only CLI Task: Send low-cost smart nudges for incomplete Micro-Courses (idle 48h+, <=2/week).
// Defaults strictly to dryRun: true for safety before sending any messages.
// Usage:
//   npx @tgcloud/cli run tasks/sendCourseNudges '{"dryRun":true}'
//   npx @tgcloud/cli run tasks/sendCourseNudges '{"dryRun":false,"batchSize":25}'
import { runSendCourseNudgesTask } from '../lib/courseBot.js';

export default async function (input = {}) {
  const dryRun = input.dryRun === false ? false : true;
  const batchSize = Number(input.batchSize || 25);
  return runSendCourseNudgesTask({ dryRun, batchSize, nowMs: Date.now() });
}
