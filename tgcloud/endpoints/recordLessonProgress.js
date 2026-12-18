import { normalizeInvocation } from '../lib/profileSync.js';
import { handleRecordLessonProgress } from '../lib/apiHandlers.js';

export default async function handler(arg1, arg2) {
  const { ctx, payload } = normalizeInvocation(arg1, arg2);
  return handleRecordLessonProgress(ctx, payload);
}
