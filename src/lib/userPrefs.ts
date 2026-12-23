// Shared Learning Preferences (meta.prefs) & Calibration Helpers (Revision 18A).
// Synced via tgcloud users.meta_json with server-clamped LWW timestamps.

import type { UserProgressState } from '../types/ielts';
import { readListeningAbility } from './proceduralListening';

export interface UserPrefs {
  audioSpeed: 1.0 | 0.85;
  glossLang: 'en_ar' | 'en';
  defaultPracticeMode: 'guided' | 'exam';
  hapticsEnabled: boolean;
  examDate: string; // YYYY-MM-DD or ''
  updatedAt: number;
}

export const DEFAULT_USER_PREFS: UserPrefs = {
  audioSpeed: 1.0,
  glossLang: 'en_ar',
  defaultPracticeMode: 'guided',
  hapticsEnabled: true,
  examDate: '',
  updatedAt: 0,
};

let activePrefs: UserPrefs = { ...DEFAULT_USER_PREFS };

export function getActiveUserPrefs(): UserPrefs {
  return activePrefs;
}

export function setActiveUserPrefs(prefs: UserPrefs): void {
  activePrefs = prefs;
}

export function readUserPrefs(meta?: Record<string, unknown>): UserPrefs {
  const raw = meta && typeof meta.prefs === 'object' && meta.prefs !== null
    ? (meta.prefs as Record<string, unknown>)
    : null;
  if (!raw) return { ...DEFAULT_USER_PREFS };
  const rawDate = typeof raw.examDate === 'string' ? raw.examDate.trim() : '';
  return {
    audioSpeed: Number(raw.audioSpeed) === 0.85 ? 0.85 : 1.0,
    glossLang: raw.glossLang === 'en' ? 'en' : 'en_ar',
    defaultPracticeMode: raw.defaultPracticeMode === 'exam' ? 'exam' : 'guided',
    hapticsEnabled: raw.hapticsEnabled !== false,
    examDate: /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : '',
    updatedAt: Math.max(0, Math.floor(Number(raw.updatedAt || 0))),
  };
}

export function patchUserPrefsInMeta(
  meta: Record<string, unknown> | undefined,
  patch: Partial<Omit<UserPrefs, 'updatedAt'>>,
  nowMs: number = Date.now()
): Record<string, unknown> {
  const current = readUserPrefs(meta);
  const next: UserPrefs = {
    ...current,
    ...patch,
    updatedAt: Math.floor(nowMs),
  };
  return {
    ...(meta || {}),
    prefs: next,
  };
}

/** Counts total fresh/tracked assessment attempts across the 4 skills to enforce Calibration honesty. */
export function computeFreshEvidenceCount(user: UserProgressState): number {
  const meta = user.meta || {};
  const ability = readListeningAbility(meta);
  const sumTrapAttempts = (key: string): number => {
    const raw = meta[key];
    if (!raw || typeof raw !== 'object') return 0;
    return Object.values(raw as Record<string, { attempts?: number }>).reduce(
      (acc, v) => acc + Math.max(0, Number(v?.attempts || 0)),
      0
    );
  };
  const completedSkills = Object.values(user.completedSkillsByUnit || {}).reduce(
    (sum, u) => sum + Object.values(u || {}).filter((v) => Number(v || 0) >= 60).length,
    0
  );
  const trapTotal =
    sumTrapAttempts('listeningTraps') +
    sumTrapAttempts('readingTraps') +
    sumTrapAttempts('writingTraps') +
    sumTrapAttempts('speakingTraps');
  return Math.max(ability.freshAttempts + trapTotal, completedSkills * 3);
}

export const CALIBRATION_MIN_ITEMS = 10;

export function getBandCalibrationStatus(user: UserProgressState): {
  calibrated: boolean;
  freshCount: number;
  label: string;
} {
  const completedSkillsCount = Object.values(user.completedSkillsByUnit || {}).reduce(
    (sum, u) => sum + Object.values(u || {}).filter((v) => Number(v || 0) >= 60).length,
    0
  );
  const freshCount = computeFreshEvidenceCount(user);
  const hasScore = user.currentBand !== null && user.currentBand > 0;
  const calibrated = hasScore && completedSkillsCount > 0 && freshCount >= CALIBRATION_MIN_ITEMS;
  return {
    calibrated,
    freshCount,
    label: calibrated ? `~${user.currentBand!.toFixed(1)}` : 'Calibrating',
  };
}

export function computeDaysUntilExam(examDate: string, nowMs: number = Date.now()): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(examDate)) return null;
  const target = new Date(`${examDate}T00:00:00`).getTime();
  if (!Number.isFinite(target)) return null;
  const diffDays = Math.ceil((target - nowMs) / (24 * 60 * 60 * 1000));
  return diffDays;
}
