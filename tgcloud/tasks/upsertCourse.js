// Admin-Only CLI Task: Create, update, hide, publish, or seed Micro-Courses in tgcloud SQLite.
// Not exposed as a public Mini App /api/* endpoint.
// Usage:
//   npx @tgcloud/cli run tasks/upsertCourse '{"seedDefaults":true}'
//   npx @tgcloud/cli run tasks/upsertCourse '{"action":"hide","courseId":"ielts-listening-traps-pro"}'
//   npx @tgcloud/cli run tasks/upsertCourse '{"action":"publish","courseId":"ielts-listening-traps-pro"}'
//   npx @tgcloud/cli run tasks/upsertCourse '{"course":{"courseId":"my-course","title":"...","accessType":"standard","priceStars":199,"lessons":[...]}}'
import { db } from 'sdk';
import {
  getCourseMetricsSummary,
  getCourseReferralReport,
  loadCourseBundlesForUser,
  rebuildAndSaveCatalogSnapshot,
  saveCourseBundlesConfig,
  seedDefaultCourses,
  setCourseVisibility,
  upsertCourseRecord,
} from '../lib/courseService.js';
import { saveCourseAdminTgId } from '../lib/courseNotify.js';

export default async function (input = {}) {
  const nowMs = Date.now();
  if (input.seedDefaults) {
    return seedDefaultCourses(db, nowMs);
  }
  const action = String(input.action || '').trim().toLowerCase();
  if (action === 'rebuild_catalog') {
    const snap = await rebuildAndSaveCatalogSnapshot(db, nowMs);
    return { ok: true, catalogVersion: snap.version, count: snap.items.length };
  }
  if (action === 'metrics') {
    return { ok: true, metrics: await getCourseMetricsSummary() };
  }
  if (action === 'set_bundles') {
    return saveCourseBundlesConfig(db, input.bundles, nowMs);
  }
  if (action === 'bundles') {
    return { ok: true, bundles: await loadCourseBundlesForUser(db, 0, false) };
  }
  if (action === 'referral_report') {
    return { ok: true, report: await getCourseReferralReport(db, nowMs) };
  }
  if (action === 'set_admin') {
    return saveCourseAdminTgId(input.adminTgId);
  }
  if (action === 'hide' || action === 'publish' || action === 'draft') {
    const status = action === 'hide' ? 'hidden' : action === 'draft' ? 'draft' : 'published';
    return setCourseVisibility(db, input.courseId, status, nowMs);
  }
  if (Array.isArray(input.courses)) {
    const results = [];
    for (const c of input.courses) {
      results.push(await upsertCourseRecord(db, c, nowMs));
    }
    return { ok: true, count: results.length, courses: results };
  }
  if (input.course && typeof input.course === 'object') {
    return upsertCourseRecord(db, input.course, nowMs);
  }
  throw new Error('Provide { seedDefaults: true }, { action: "hide"|"publish"|"draft", courseId }, { course }, or { courses }.');
}
