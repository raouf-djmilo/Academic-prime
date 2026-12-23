// Authenticated Progress Reset Endpoint (Revision 18A).
// Permanently resets learning data for the authenticated telegram_id while preserving identity & created_at.
// Requires explicit { confirm: 'RESET_ALL_PROGRESS' } guard to prevent accidental calls.

import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { users, skillProgress, completedLessons, srsVocab, speakingSubmissions } from '../schema.js';
import { requireAuthUser } from '../lib/profileSync.js';

export const RESET_CONFIRM_TOKEN = 'RESET_ALL_PROGRESS';

export function validateResetPayload(input) {
  return Boolean(input && typeof input === 'object' && input.confirm === RESET_CONFIRM_TOKEN);
}

export default async function (input, ctx) {
  const auth = requireAuthUser(ctx);
  if (!validateResetPayload(input)) {
    throw new EndpointError('Confirmation token required to reset progress', {
      code: 'BAD_REQUEST',
    });
  }

  const now = Date.now();

  await db.delete(completedLessons).where(eq(completedLessons.telegramId, auth.telegramId)).run();
  await db.delete(srsVocab).where(eq(srsVocab.telegramId, auth.telegramId)).run();
  await db.delete(speakingSubmissions).where(eq(speakingSubmissions.telegramId, auth.telegramId)).run();

  await db
    .insert(skillProgress)
    .values({
      telegramId: auth.telegramId,
      listening: 0,
      reading: 0,
      writing: 0,
      speaking: 0,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: skillProgress.telegramId,
      set: {
        listening: 0,
        reading: 0,
        writing: 0,
        speaking: 0,
        updatedAt: now,
      },
    })
    .run();

  await db
    .update(users)
    .set({
      currentBand: 0,
      streakDays: 0,
      longestStreak: 0,
      streakFreezes: 1,
      todayXp: 0,
      streakHistoryJson: '[]',
      lastCompletedDate: '',
      xp: 0,
      metaJson: '{}',
      lastActiveDate: '',
      lastSeenAt: now,
    })
    .where(eq(users.telegramId, auth.telegramId))
    .run();

  return {
    ok: true,
    resetAt: now,
    telegramId: String(auth.telegramId),
  };
}
