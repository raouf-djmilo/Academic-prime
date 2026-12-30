// Pure Learning Brain Math Module (Phase B.1 — HLR Error Memory + Birdbrain IELTS Band)
// Zero SDK / DOM imports so it runs identically in tgcloud V8 isolate, Node tests, and Vite client.

export const HLR_SKILL_KEYS = [
  'spelling',
  'pos_verb_slot',
  'missing_article',
  'collocation',
  'word_order',
  'tense_echo',
  'question_format',
  'incomplete_sentence',
  'spoken_insertions',
  'pace_fluency',
];

// Strictly isolated EchoArena pronunciation namespace (never mixed into VoxDuel HLR_SKILL_KEYS)
export const ECHO_HLR_SKILL_KEYS = [
  'pron_words',
  'pron_stress',
  'pron_rhythm',
];

export const ALL_HLR_SKILL_KEYS = [...HLR_SKILL_KEYS, ...ECHO_HLR_SKILL_KEYS];

export const ECHO_HLR_SKILL_META = {
  pron_words: {
    label: 'Words',
    tip: 'Speak every word clearly, especially endings.',
  },
  pron_stress: {
    label: 'Stress',
    tip: 'Highlight key content words with natural pitch.',
  },
  pron_rhythm: {
    label: 'Rhythm',
    tip: 'Match the native speaker tempo smoothly.',
  },
};

export const HLR_SKILL_META = {
  spelling: {
    label: 'Spelling',
    tip: 'Pause briefly to verify tricky double letters before locking.',
  },
  pos_verb_slot: {
    label: 'Verb Forms',
    tip: 'Use the base verb after do/does/did (e.g. "do you do", not "do you doing").',
  },
  missing_article: {
    label: 'Articles',
    tip: 'Check "a / an / the" before singular countable nouns.',
  },
  collocation: {
    label: 'Natural Phrases',
    tip: 'Pair verbs and prepositions naturally (e.g. "go to the beach").',
  },
  word_order: {
    label: 'Word Order',
    tip: 'Keep clear Wh + Aux + Subject + Verb structure in questions.',
  },
  tense_echo: {
    label: 'Tense Match',
    tip: 'Mirror the question tense (past, present, or future) in your answer.',
  },
  question_format: {
    label: 'Question Format',
    tip: 'Start clearly as a question and finish with a question mark.',
  },
  incomplete_sentence: {
    label: 'Full Sentences',
    tip: 'Write at least 6 words with a clear subject and verb.',
  },
  spoken_insertions: {
    label: 'Clean Read-Aloud',
    tip: 'Read the exact words you locked without adding extra fillers.',
  },
  pace_fluency: {
    label: 'Speaking Pace',
    tip: 'Aim for a steady 115-150 WPM rhythm with short natural pauses.',
  },
};

export const HLR_PARAMS = {
  theta0: 1.0,
  theta1: 0.85,
  theta2: 0.95,
  minHalfLifeHours: 1,
  maxHalfLifeHours: 720,
  weakRecallThreshold: 0.65,
};

export const BIRDBRAIN_PARAMS = {
  defaultTheta: -0.6,
  defaultBand: 5.0,
  minTheta: -3.5,
  maxTheta: 3.5,
  minBand: 4.0,
  maxBand: 9.0,
  bandScale: 0.65,
  etaMin: 0.12,
  etaBase: 0.45,
  etaDecay: 0.15,
};

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function sigmoid(x) {
  if (x >= 20) return 1;
  if (x <= -20) return 0;
  return 1 / (1 + Math.exp(-x));
}

export function roundToHalf(x) {
  return Math.round(x * 2) / 2;
}

/**
 * Compute HLR half-life in hours:
 *   h = clamp(2^(theta0 + theta1 * sqrt(1 + c_r) - theta2 * sqrt(1 + c_w)), 1, 720)
 */
export function computeHalfLifeHours(rightCount = 0, wrongCount = 0) {
  const cr = Math.max(0, Number(rightCount || 0));
  const cw = Math.max(0, Number(wrongCount || 0));
  const expVal =
    HLR_PARAMS.theta0 +
    HLR_PARAMS.theta1 * Math.sqrt(1 + cr) -
    HLR_PARAMS.theta2 * Math.sqrt(1 + cw);
  const raw = Math.pow(2, expVal);
  return Number(clamp(raw, HLR_PARAMS.minHalfLifeHours, HLR_PARAMS.maxHalfLifeHours).toFixed(3));
}

/**
 * Compute HLR recall probability at `nowMs`:
 *   p_recall = 2^(-deltaHours / halfLifeHours)
 */
export function computeSkillRecall(entry, nowMs = Date.now()) {
  if (!entry || typeof entry !== 'object') return 1;
  const h = clamp(
    Number(entry.halfLifeHours || computeHalfLifeHours(entry.rightCount, entry.wrongCount)),
    HLR_PARAMS.minHalfLifeHours,
    HLR_PARAMS.maxHalfLifeHours
  );
  const lastSeen = Math.max(0, Number(entry.lastSeenAt || nowMs));
  const deltaHours = Math.max(0, (nowMs - lastSeen) / 3_600_000);
  return Number(clamp(Math.pow(2, -deltaHours / h), 0.01, 1).toFixed(4));
}

export function normalizeHlrMemory(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = raw ? JSON.parse(raw) : {};
    } catch {
      obj = {};
    }
  }
  const clean = {};
  if (!obj || typeof obj !== 'object') return clean;
  for (const key of ALL_HLR_SKILL_KEYS) {
    const e = obj[key];
    if (!e || typeof e !== 'object') continue;
    const rightCount = Math.max(0, Math.round(Number(e.rightCount || 0)));
    const wrongCount = Math.max(0, Math.round(Number(e.wrongCount || 0)));
    if (rightCount === 0 && wrongCount === 0) continue;
    clean[key] = {
      rightCount,
      wrongCount,
      halfLifeHours: computeHalfLifeHours(rightCount, wrongCount),
      lastSeenAt: Math.max(0, Number(e.lastSeenAt || 0)),
    };
  }
  return clean;
}

/**
 * Immutable update for a single HLR skill outcome.
 */
export function recordHlrOutcome(memory, skillKey, isCorrect, nowMs = Date.now()) {
  if (!ALL_HLR_SKILL_KEYS.includes(skillKey)) return normalizeHlrMemory(memory);
  const next = normalizeHlrMemory(memory);
  const prev = next[skillKey] || { rightCount: 0, wrongCount: 0, halfLifeHours: 2, lastSeenAt: nowMs };
  const rightCount = prev.rightCount + (isCorrect ? 1 : 0);
  const wrongCount = prev.wrongCount + (isCorrect ? 0 : 1);
  next[skillKey] = {
    rightCount,
    wrongCount,
    halfLifeHours: computeHalfLifeHours(rightCount, wrongCount),
    lastSeenAt: nowMs,
  };
  return next;
}

/**
 * Batch-apply failed and passed skill signals from one turn or match.
 */
export function applyTurnSkillsToHlr(memory, signals = {}, nowMs = Date.now()) {
  let next = normalizeHlrMemory(memory);
  const failed = Array.from(new Set(Array.isArray(signals.failedSkills) ? signals.failedSkills : []));
  const failedSet = new Set(failed);
  const passed = Array.from(new Set(Array.isArray(signals.passedSkills) ? signals.passedSkills : []));

  for (const k of failed) {
    if (ALL_HLR_SKILL_KEYS.includes(k)) {
      next = recordHlrOutcome(next, k, false, nowMs);
    }
  }
  for (const k of passed) {
    if (ALL_HLR_SKILL_KEYS.includes(k) && !failedSet.has(k)) {
      next = recordHlrOutcome(next, k, true, nowMs);
    }
  }
  return next;
}

/**
 * Derive one-shot EchoArena HLR signals at match FINISH from average axis scores:
 *   >= 75 -> passed, < 65 -> failed, 65..74 -> neutral.
 */
export function computeEchoHlrSignals(axesAvg = {}) {
  const failedSkills = [];
  const passedSkills = [];
  const pairs = [
    ['pron_words', Number(axesAvg.pron_words ?? axesAvg.words)],
    ['pron_stress', Number(axesAvg.pron_stress ?? axesAvg.stress)],
    ['pron_rhythm', Number(axesAvg.pron_rhythm ?? axesAvg.rhythm)],
  ];
  for (const [key, val] of pairs) {
    if (!Number.isFinite(val)) continue;
    if (val >= 75) passedSkills.push(key);
    else if (val < 65) failedSkills.push(key);
  }
  return { failedSkills, passedSkills };
}

/**
 * Pick the weakest skill whose recall probability dropped below threshold (0.65).
 * Defaults to HLR_SKILL_KEYS (VoxDuel) so EchoArena pronunciation keys never leak into VoxDuel.
 */
export function pickWeakestSkill(memory, nowMs = Date.now(), options = {}) {
  const norm = normalizeHlrMemory(memory);
  const threshold = Number(options.threshold ?? HLR_PARAMS.weakRecallThreshold);
  const allowedKeys = Array.isArray(options.allowedKeys) && options.allowedKeys.length > 0
    ? options.allowedKeys
    : HLR_SKILL_KEYS;
  const candidates = [];

  for (const skillKey of allowedKeys) {
    const entry = norm[skillKey];
    if (!entry) continue;
    const pRecall = computeSkillRecall(entry, nowMs);
    const meta = HLR_SKILL_META[skillKey] || ECHO_HLR_SKILL_META[skillKey] || { label: skillKey, tip: '' };
    candidates.push({
      skillKey,
      label: meta.label,
      tip: meta.tip,
      pRecall,
      halfLifeHours: entry.halfLifeHours,
      rightCount: entry.rightCount,
      wrongCount: entry.wrongCount,
    });
  }

  candidates.sort((a, b) => {
    if (a.pRecall !== b.pRecall) return a.pRecall - b.pRecall;
    return (b.wrongCount - b.rightCount) - (a.wrongCount - a.rightCount);
  });

  const weakest = candidates[0] || null;
  if (!weakest) return null;
  if (weakest.pRecall < threshold) return weakest;
  if (options.includeHealthy && weakest.wrongCount > 0) return weakest;
  return null;
}

/**
 * Round/Match difficulty beta_r for Birdbrain IRT updates (Vox Duel v2).
 * Couples topic difficulty (beta in [-0.70, +0.95]), pace (+0.45 Blitz), and optional challenge tier (+0.08 * (tier - 1)).
 * Safely clamped to [-1.5, 1.8] so Pro (+0.95) + Blitz (+0.45) + Tier 5 (+0.32) = 1.72 stays numerically stable.
 */
export function computeRoundDifficultyBeta(config = {}, topicBeta = 0, challengeTier = 1) {
  const paceBeta = config?.paceMode === 'blitz' ? 0.45 : 0.0;
  const hasTopicBeta = Number.isFinite(Number(topicBeta)) && Number(topicBeta) !== 0;
  const ladderFallback =
    config?.ladderMode === 'pro' ? 0.55 : config?.ladderMode === 'relaxed' ? -0.35 : 0.0;
  const parsedTopicBeta = hasTopicBeta ? clamp(Number(topicBeta), -1.5, 1.5) : ladderFallback;
  const parsedTier = Number.isFinite(Number(challengeTier)) ? clamp(Math.round(Number(challengeTier)), 1, 5) : 1;
  const tierBeta = (parsedTier - 1) * 0.08;
  return Number(clamp(paceBeta + parsedTopicBeta + tierBeta, -1.5, 1.8).toFixed(3));
}

/**
 * Map Birdbrain latent theta_u to IELTS Est. Band in [4.0, 9.0] rounded to nearest 0.5.
 */
export function estimateIeltsBand(theta) {
  const t = Number.isFinite(Number(theta)) ? Number(theta) : BIRDBRAIN_PARAMS.defaultTheta;
  const raw = 4.0 + 5.0 * sigmoid(BIRDBRAIN_PARAMS.bandScale * t);
  const clamped = clamp(raw, BIRDBRAIN_PARAMS.minBand, BIRDBRAIN_PARAMS.maxBand);
  return roundToHalf(clamped);
}

/**
 * Update player skill theta_u & estimated IELTS Band (Birdbrain online IRT).
 */
export function updateBirdbrain(prev = {}, update = {}) {
  const prevTheta = Number.isFinite(Number(prev.skillTheta))
    ? Number(prev.skillTheta)
    : BIRDBRAIN_PARAMS.defaultTheta;
  const prevBand = Number.isFinite(Number(prev.estimatedBand))
    ? roundToHalf(clamp(Number(prev.estimatedBand), BIRDBRAIN_PARAMS.minBand, BIRDBRAIN_PARAMS.maxBand))
    : estimateIeltsBand(prevTheta);

  const sNorm = clamp(Number(update.scoreNorm ?? 0), 0, 1);
  const beta = Number.isFinite(Number(update.beta)) ? Number(update.beta) : 0;
  const totalTurns = Math.max(0, Number(update.totalTurns ?? 0));

  const expectedP = sigmoid(prevTheta - beta);
  const eta = Math.max(
    BIRDBRAIN_PARAMS.etaMin,
    BIRDBRAIN_PARAMS.etaBase / Math.sqrt(1 + BIRDBRAIN_PARAMS.etaDecay * totalTurns)
  );
  const nextTheta = Number(
    clamp(prevTheta + eta * (sNorm - expectedP), BIRDBRAIN_PARAMS.minTheta, BIRDBRAIN_PARAMS.maxTheta).toFixed(4)
  );
  const estimatedBand = estimateIeltsBand(nextTheta);
  const deltaBand = Number((estimatedBand - prevBand).toFixed(1));

  return {
    skillTheta: nextTheta,
    estimatedBand,
    prevBand,
    deltaBand,
    expectedP: Number(expectedP.toFixed(4)),
    eta: Number(eta.toFixed(4)),
  };
}

/**
 * Extract canonical HLR skill signals from a TurnAuditResponse or raw verdict payload.
 */
export function extractSkillsFromFixes(fixes = [], opts = {}) {
  const failed = new Set();
  const passed = new Set();

  for (const f of fixes || []) {
    const cat = String(f?.category || '').toLowerCase();
    const code = String(f?.code || '').toLowerCase();
    const msg = String(f?.message || '').toLowerCase();
    if (cat === 'spelling' || code === 'spelling') failed.add('spelling');
    else if (cat === 'pos' || code === 'pos_verb_slot' || code === 'bad_verb_form') failed.add('pos_verb_slot');
    else if (code === 'missing_article' || code === 'extra_article' || msg.includes('article')) failed.add('missing_article');
    else if (cat === 'collocation' || code === 'collocation') failed.add('collocation');
    else if (cat === 'syntax' || code === 'word_order' || code === 'aux_overlap') failed.add('word_order');
    else if (code === 'tense_mismatch') failed.add('tense_echo');
    else if (code === 'missing_aux' || code === 'missing_subject') failed.add('question_format');
    else if (cat === 'incomplete_answer' || code === 'incomplete_answer') failed.add('incomplete_sentence');
  }

  if (opts.extraSpokenCount && Number(opts.extraSpokenCount) > 0) {
    failed.add('spoken_insertions');
  } else if (opts.voiceMatchPct !== undefined && Number(opts.voiceMatchPct) >= 90) {
    passed.add('spoken_insertions');
  }

  if (opts.paceWpm !== undefined) {
    const wpm = Number(opts.paceWpm);
    if (wpm > 0 && (wpm < 90 || wpm > 178)) failed.add('pace_fluency');
    else if (wpm >= 105 && wpm <= 165) passed.add('pace_fluency');
  }

  if (opts.coherenceProbability !== undefined && Number(opts.coherenceProbability) < 0.45) {
    failed.add('word_order');
  } else if (opts.coherenceProbability !== undefined && Number(opts.coherenceProbability) >= 0.72) {
    passed.add('word_order');
  }

  // Reward clean grammar categories if turn had high write score
  if (opts.writeScore !== undefined && Number(opts.writeScore) >= 90) {
    if (!failed.has('spelling')) passed.add('spelling');
    if (!failed.has('pos_verb_slot')) passed.add('pos_verb_slot');
  }
  if (opts.role === 'answerer' && !opts.tenseMismatch && opts.qaMatchScore !== undefined && Number(opts.qaMatchScore) >= 75) {
    passed.add('tense_echo');
  }

  return {
    failedSkills: Array.from(failed),
    passedSkills: Array.from(passed).filter((k) => !failed.has(k)),
  };
}

function tokenizeSimple(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^'+|'+$/g, ''))
    .filter(Boolean);
}

/**
 * Pure token similarity check for 2-Second Shadow Recovery (>= 0.85 unlocks +5 XP).
 */
export function computeShadowRecoveryMatch(expectedText, spokenText) {
  const exp = tokenizeSimple(expectedText);
  const spk = tokenizeSimple(spokenText);
  if (exp.length === 0 || spk.length === 0) {
    return { ratio: 0, pct: 0, passed: false, matched: 0, total: exp.length };
  }
  // LCS length gives strict order-preserving credit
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
  const matched = dp[m][n];
  const ratio = matched / m;
  const pct = Math.round(ratio * 100);
  return { ratio: Number(ratio.toFixed(4)), pct, passed: ratio >= 0.85, matched, total: m };
}
