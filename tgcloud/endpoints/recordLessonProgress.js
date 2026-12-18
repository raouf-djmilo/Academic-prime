import { handleRecordLessonProgress } from '../lib/apiHandlers.js';

export default async function (input, ctx) {
  return handleRecordLessonProgress(ctx, input);
}
