// Pure client-side mirror of HLR skill signal extraction & Shadow Recovery matching (Phase B.1)
// Mirrors tgcloud/lib/learningBrain.js without crossing the src/ -> tgcloud/ boundary.
import type { TurnAuditResponse } from './auditContract';
import type { AnswerAuditResult, AskerAuditResult } from './types';

export interface TurnSkillSignals {
  failedSkills: string[];
  passedSkills: string[];
}

export function extractTurnSkillSignals(res: TurnAuditResponse): TurnSkillSignals {
  const failed = new Set<string>();
  const passed = new Set<string>();

  for (const f of res.fixes || []) {
    const cat = String(f?.category || '').toLowerCase();
    const msg = String(f?.message || '').toLowerCase();
    if (cat === 'spelling') failed.add('spelling');
    else if (cat === 'pos') failed.add('pos_verb_slot');
    else if (msg.includes('article')) failed.add('missing_article');
    else if (cat === 'collocation') failed.add('collocation');
    else if (cat === 'syntax') failed.add('word_order');
    else if (cat === 'incomplete_answer') failed.add('incomplete_sentence');
  }

  const rawIssues =
    res.rawAskerAudit?.writing.grammarIssues ||
    res.rawAnswerAudit?.writing.grammarIssues ||
    [];
  for (const gi of rawIssues) {
    const c = gi.code;
    if (c === 'spelling') failed.add('spelling');
    else if (c === 'pos_verb_slot' || c === 'bad_verb_form') failed.add('pos_verb_slot');
    else if (c === 'extra_article') failed.add('missing_article');
    else if (c === 'collocation') failed.add('collocation');
    else if (c === 'aux_overlap' || c === 'syntax') failed.add('word_order');
    else if (c === 'tense_mismatch') failed.add('tense_echo');
    else if (c === 'missing_aux' || c === 'missing_subject') failed.add('question_format');
    else if (c === 'incomplete_answer') failed.add('incomplete_sentence');
  }

  const extraCount =
    res.rawAskerAudit?.extraSpokenWords?.length ||
    res.rawAnswerAudit?.extraSpokenWords?.length ||
    0;
  if (extraCount > 0) failed.add('spoken_insertions');
  else if (res.voiceMatchPct >= 90) passed.add('spoken_insertions');

  if (res.paceWpm > 0 && (res.paceWpm < 90 || res.paceWpm > 178)) failed.add('pace_fluency');
  else if (res.paceWpm >= 105 && res.paceWpm <= 165) passed.add('pace_fluency');

  if (res.coherenceProbability !== undefined) {
    if (res.coherenceProbability < 0.45) failed.add('word_order');
    else if (res.coherenceProbability >= 0.72) passed.add('word_order');
  }

  if (res.writeScore >= 90) {
    if (!failed.has('spelling')) passed.add('spelling');
    if (!failed.has('pos_verb_slot')) passed.add('pos_verb_slot');
  }
  if (res.role === 'answerer' && !res.rawAnswerAudit?.tenseMismatch && (res.qaMatchScore ?? 0) >= 75) {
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
    return auditResult.turnSkills.failedSkills;
  }
  const set = new Set<string>();
  if ((auditResult.writing.spellingFixes?.length || 0) > 0) set.add('spelling');
  if ((auditResult.writing.collocationFixes?.length || 0) > 0) set.add('collocation');
  for (const gi of auditResult.writing.grammarIssues || []) {
    if (gi.code === 'pos_verb_slot' || gi.code === 'bad_verb_form') set.add('pos_verb_slot');
    else if (gi.code === 'extra_article') set.add('missing_article');
    else if (gi.code === 'tense_mismatch') set.add('tense_echo');
    else if (gi.code === 'aux_overlap' || gi.code === 'syntax') set.add('word_order');
  }
  return set.size > 0 ? Array.from(set) : ['pos_verb_slot'];
}

function tokenizeSimple(text: string): string[] {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^'+|'+$/g, ''))
    .filter(Boolean);
}

export function computeShadowMatchPct(expectedText: string, spokenText: string): {
  ratio: number;
  pct: number;
  passed: boolean;
} {
  const exp = tokenizeSimple(expectedText);
  const spk = tokenizeSimple(spokenText);
  if (exp.length === 0 || spk.length === 0) {
    return { ratio: 0, pct: 0, passed: false };
  }
  const m = exp.length;
  const n = spk.length;
  const dp = Array.from({ length: m + 1 }, () => new Int16Array(n + 1));
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      if (exp[i - 1] === spk[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = dp[i - 1][j] >= dp[i][j - 1] ? dp[i - 1][j] : dp[i][j - 1];
      }
    }
  }
  const ratio = dp[m][n] / m;
  return { ratio, pct: Math.round(ratio * 100), passed: ratio >= 0.85 };
}
