// POST /api/coursesApi — Interactive Micro-Courses catalog, lesson access guard, Stars/Coins checkout & FSRS sync
import { handleCoursesRequest } from '../lib/courseService.js';

export default async function (input = {}, ctx) {
  return handleCoursesRequest(ctx, input);
}
