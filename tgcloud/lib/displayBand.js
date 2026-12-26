// Single source of truth for the "Band" shown on share cards (Revision 30.5).
// The Mini App TopHud shows the academic IELTS band (users.current_band) once the learner has progress.
// Cards used to read game_profiles.estimated_band (VoxDuel Birdbrain, default 5.0) -> 5.0 vs 5.5 mismatch.
// Rule: same condition the bot profile uses (xp > 0 && current_band > 0) -> academic band, else VoxDuel band.

/**
 * @param {{ xp?: number | null; currentBand?: number | null } | null | undefined} userRow
 * @param {{ estimatedBand?: number | null } | null | undefined} gameProfileRow
 * @returns {number | undefined}
 */
export function resolveDisplayBand(userRow, gameProfileRow) {
  const xp = Number(userRow?.xp || 0);
  const academic = Number(userRow?.currentBand || 0);
  if (xp > 0 && academic > 0) return academic;
  const game = Number(gameProfileRow?.estimatedBand || 0);
  return game > 0 ? game : undefined;
}
