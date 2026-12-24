import { ListeningTrapType } from '../types/ielts';

export interface TrapStat {
  attempts: number;
  misses: number;
}

export type ListeningTrapsMap = Partial<Record<ListeningTrapType, TrapStat>>;

export interface WeakestTrapSummary {
  trapType: ListeningTrapType;
  label: string;
  attempts: number;
  misses: number;
  missRate: number;
  recommendedUnitId: string;
}

export const TRAP_LABELS: Record<ListeningTrapType, string> = {
  price_number: 'Numbers & prices',
  spelling: 'Spelling dictation',
  self_correction: 'Self-correction',
  revised_detail: 'Revised detail',
  paraphrase: 'Paraphrase',
  exclusion: 'Exclusions & exceptions',
  map_direction: 'Map directions',
  speaker_attitude: 'Speaker attitude',
  signposting: 'Signposting',
  detail_scan: 'Key detail scan',
};

export const TRAP_PREFERRED_UNITS: Record<ListeningTrapType, string> = {
  price_number: 'unit-1',
  spelling: 'unit-1',
  self_correction: 'unit-11',
  revised_detail: 'unit-1',
  paraphrase: 'unit-4',
  exclusion: 'unit-1',
  map_direction: 'unit-7',
  speaker_attitude: 'unit-6',
  signposting: 'unit-5',
  detail_scan: 'unit-3',
};

export function readListeningTraps(meta?: Record<string, unknown>): ListeningTrapsMap {
  if (!meta || typeof meta !== 'object') return {};
  const raw = meta.listeningTraps;
  if (!raw || typeof raw !== 'object') return {};
  return raw as ListeningTrapsMap;
}

export function recordTrapAttemptInMeta(
  meta: Record<string, unknown> | undefined,
  trapType: ListeningTrapType,
  isCorrect: boolean
): Record<string, unknown> {
  const baseMeta = meta && typeof meta === 'object' ? meta : {};
  const currentMap = readListeningTraps(baseMeta);
  const prev = currentMap[trapType] || { attempts: 0, misses: 0 };
  const nextStat: TrapStat = {
    attempts: Math.max(0, Number(prev.attempts || 0)) + 1,
    misses: Math.max(0, Number(prev.misses || 0)) + (isCorrect ? 0 : 1),
  };
  return {
    ...baseMeta,
    listeningTraps: {
      ...currentMap,
      [trapType]: nextStat,
    },
  };
}

/**
 * Computes the learner's weakest listening trap ONLY when they have
 * at least 2 attempts and at least 1 miss on that trap type.
 */
export function getWeakestTrap(meta?: Record<string, unknown>): WeakestTrapSummary | null {
  const map = readListeningTraps(meta);
  let best: WeakestTrapSummary | null = null;

  (Object.keys(TRAP_LABELS) as ListeningTrapType[]).forEach((trapType) => {
    const stat = map[trapType];
    if (!stat) return;
    const attempts = Math.max(0, Number(stat.attempts || 0));
    const misses = Math.max(0, Number(stat.misses || 0));
    if (attempts < 2 || misses < 1) return;
    const missRate = misses / attempts;
    const candidate: WeakestTrapSummary = {
      trapType,
      label: TRAP_LABELS[trapType],
      attempts,
      misses,
      missRate,
      recommendedUnitId: TRAP_PREFERRED_UNITS[trapType],
    };
    if (
      !best ||
      candidate.missRate > best.missRate ||
      (candidate.missRate === best.missRate && candidate.misses > best.misses)
    ) {
      best = candidate;
    }
  });

  return best;
}

export function getTopSessionMissedTrap(
  missedTraps: ListeningTrapType[]
): { trapType: ListeningTrapType; label: string } | null {
  if (missedTraps.length === 0) return null;
  const counts = new Map<ListeningTrapType, number>();
  for (const t of missedTraps) {
    counts.set(t, (counts.get(t) || 0) + 1);
  }
  let top: ListeningTrapType = missedTraps[0];
  let max = 0;
  counts.forEach((c, t) => {
    if (c > max) {
      max = c;
      top = t;
    }
  });
  return { trapType: top, label: TRAP_LABELS[top] };
}
