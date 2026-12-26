// Thin HLR Skill Signal & Shadow Recovery Helpers (Revision 31 — Gemini Enum Driven)
// Directly consumes the canonical 10-skill HLR enum returned by workers/vox-audit.
import { HLR_SKILL_ENUM, type TurnAuditResponse } from './auditContract';
import type { AnswerAuditResult, AskerAuditResult } from './types';

export interface TurnSkillSignals {
  failedSkills: string[];
  passedSkills: string[];
}

const VALID_SKILLS = new Set<string>(HLR_SKILL_ENUM);

export function extractTurnSkillSignals(res: TurnAuditResponse): TurnSkillSignals {
  const failed = new Set<string>();
  const passed = new Set<string>();

  for (const key of res.hlrFailedSkills || []) {
    if (VALID_SKILLS.has(key)) failed.add(key);
  }

  if (res.writeScore >= 90) {
    if (!failed.has('spelling')) passed.add('spelling');
    if (!failed.has('pos_verb_slot')) passed.add('pos_verb_slot');
  }
  if (res.voiceMatchPct >= 90 && !failed.has('spoken_insertions')) {
    passed.add('spoken_insertions');
  }
  if (res.paceWpm >= 105 && res.paceWpm <= 165 && !failed.has('pace_fluency')) {
    passed.add('pace_fluency');
  }
  if (res.role === 'answerer' && (res.qaMatchScore ?? 0) >= 75 && !failed.has('tense_echo')) {
    passed.add('tense_echo');
  }

  return {
    failedSkills: Array.from(failed),
    passedSkills: Array.from(passed).filter((k) => !failed.has(k)),
  };
}

export function extractRecoverySkills(
  auditResult: AskerAuditResult | AnswerAuditResult
): string[] {
  if (auditResult.turnSkills && auditResult.turnSkills.failedSkills.length > 0) {
    return auditResult.turnSkills.failedSkills.filter((k) => VALID_SKILLS.has(k));
  }
  if ((auditResult.writing.spellingFixes?.length || 0) > 0) return ['spelling'];
  if ((auditResult.writing.collocationFixes?.length || 0) > 0) return ['collocation'];
  return ['pos_verb_slot'];
}
