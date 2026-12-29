// Pure Ephemeral Custom Debate Idea Pack Helpers for tgcloud (VoxDuel v2.3)
// Zero SDK imports, zero DB tables, zero global catalog writes (zero zombie topics).
// Mirrors workers/vox-audit/src/customPack.ts deterministically for server-side fallback & slicing.

export const DEBATE_ARC_SLICE_MAP = {
  1: [0],
  2: [0, 3],
  3: [0, 2, 5],
  4: [0, 2, 3, 5],
  6: [0, 1, 2, 3, 4, 5],
};

export const CUSTOM_PACK_CACHE_VERSION = 'custom-pack:v1';

const ARC_TASKS = ['preference', 'reason', 'compare', 'tradeoff', 'compare', 'policy'];

const LADDER_BETAS = {
  relaxed: [-0.65, -0.55, -0.45, -0.35, -0.25, -0.15],
  standard: [-0.1, -0.01, 0.08, 0.17, 0.26, 0.35],
  pro: [0.42, 0.52, 0.62, 0.72, 0.83, 0.94],
};

const LADDER_CEFR = {
  relaxed: ['A2', 'A2', 'A2', 'A2', 'B1', 'B1'],
  standard: ['B1', 'B1', 'B1', 'B1', 'B1', 'B2'],
  pro: ['B2', 'B2', 'B2', 'C1', 'C1', 'C1'],
};

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'into', 'over', 'than', 'that', 'this', 'what', 'when',
  'where', 'which', 'about', 'would', 'could', 'should', 'have', 'been', 'will', 'your', 'their',
  'there', 'they', 'some', 'more', 'most', 'very', 'just', 'like', 'also', 'does', 'versus',
  'between', 'around', 'under', 'after', 'before', 'make', 'makes', 'people', 'really', 'only',
]);

const UNSAFE_TERMS_RE =
  /\b(porn|porno|nude|nudes|sex|explicit|rape|suicide|selfharm|self-harm|murder|bomb|terrorist|kill\s+myself|hate\s+speech|slur)\b/i;

const FALLBACK_WORD_POOL = {
  relaxed: [
    'helpful', 'simple', 'daily', 'choice', 'better', 'reason', 'future', 'habit', 'family',
    'comfort', 'change', 'effort', 'safety', 'result', 'saving', 'energy', 'friend', 'school',
  ],
  standard: [
    'impact', 'flexible', 'balance', 'evidence', 'outcome', 'priority', 'benefit', 'concern',
    'fairness', 'progress', 'quality', 'solution', 'context', 'support', 'pressure', 'routine',
  ],
  pro: [
    'tradeoff', 'incentive', 'framework', 'resilience', 'equity', 'autonomy', 'regulation',
    'sustainable', 'accountable', 'precedent', 'efficiency', 'disparity', 'consensus', 'mandate',
  ],
};

const DEFAULT_TABOO_POOL = ['good', 'bad', 'nice', 'very', 'thing', 'stuff', 'big', 'really'];

function cleanAlphaWord(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z-]/g, '')
    .replace(/^-+|-+$/g, '')
    .slice(0, 22);
}

export function sanitizeCustomIdea(raw) {
  const withoutHtmlAndUrls = String(raw ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/https?:\/\/\S+|www\.\S+/gi, ' ');
  const text = withoutHtmlAndUrls
    .replace(/[\r\n\t\x00-\x1f\x7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 96);
  const norm = text.toLowerCase();
  const words = norm
    .replace(/[^a-z0-9'\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0);

  if (words.length < 3) {
    return { ok: false, text, norm, words, reason: 'too_vague' };
  }
  const cappedWords = words.slice(0, 12);
  const alphaWords = cappedWords.filter((w) => /[a-z]{2,}/i.test(w));
  if (alphaWords.length < 2) {
    return { ok: false, text, norm, words: cappedWords, reason: 'gibberish' };
  }
  const gibberishHits = alphaWords.filter((w) => {
    const clean = w.replace(/[^a-z]/g, '');
    if (clean.length >= 2 && !/[aeiouy]/.test(clean)) return true;
    if (/(.)\1{3,}/.test(clean)) return true;
    if (/(asdf|fdsa|qwer|rewq|zxcv|vcxz|hjkl|lkjh)/.test(clean)) return true;
    if (/[bcdfghjklmnpqrstvwxz]{5,}/.test(clean)) return true;
    return false;
  }).length;
  if (gibberishHits >= Math.max(2, Math.ceil(alphaWords.length * 0.5))) {
    return { ok: false, text, norm, words: cappedWords, reason: 'gibberish' };
  }
  if (UNSAFE_TERMS_RE.test(norm)) {
    return { ok: false, text, norm, words: cappedWords, reason: 'unsafe' };
  }
  const trimmedText = text.split(/\s+/).slice(0, 12).join(' ').slice(0, 96);
  return { ok: true, text: trimmedText, norm: trimmedText.toLowerCase(), words: cappedWords };
}

export function buildCustomPackCacheKey(ladder, normalizedIdea) {
  const safeLadder = ladder === 'relaxed' || ladder === 'pro' ? ladder : 'standard';
  const norm = String(normalizedIdea || '')
    .replace(/[\r\n\t\x00-\x1f\x7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .slice(0, 96);
  return `${CUSTOM_PACK_CACHE_VERSION}|${safeLadder}|${norm}`;
}

export function hasWordStemCollision(aRaw, bRaw) {
  const a = cleanAlphaWord(aRaw).replace(/-/g, '');
  const b = cleanAlphaWord(bRaw).replace(/-/g, '');
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4) {
    if (a.startsWith(b) || b.startsWith(a)) return true;
    if (Math.min(a.length, b.length) >= 5 && a.slice(0, 5) === b.slice(0, 5)) return true;
  }
  return false;
}

function pickNonCollidingWord(candidates, avoid, fallbackIdx = 0) {
  for (let i = 0; i < candidates.length; i += 1) {
    const w = cleanAlphaWord(candidates[(fallbackIdx + i) % candidates.length]);
    if (w.length < 3) continue;
    if (!avoid.some((x) => hasWordStemCollision(w, x))) return w;
  }
  return 'perspective';
}

function repairWords(powerWordRaw, tabooRaw, helperRaw, ladder, slotIndex) {
  const pool = FALLBACK_WORD_POOL[ladder] || FALLBACK_WORD_POOL.standard;
  const taboos = (Array.isArray(tabooRaw) ? tabooRaw : []).map(cleanAlphaWord).filter((w) => w.length >= 3);
  const t1 = taboos[0] || DEFAULT_TABOO_POOL[slotIndex % DEFAULT_TABOO_POOL.length];
  let t2 = taboos[1] || DEFAULT_TABOO_POOL[(slotIndex + 3) % DEFAULT_TABOO_POOL.length];
  if (hasWordStemCollision(t1, t2)) {
    t2 = pickNonCollidingWord(DEFAULT_TABOO_POOL, [t1], slotIndex + 1);
  }
  const tabooWords = [t1, t2];

  let powerWord = cleanAlphaWord(powerWordRaw);
  if (powerWord.length < 3 || tabooWords.some((tb) => hasWordStemCollision(powerWord, tb))) {
    powerWord = pickNonCollidingWord(pool, tabooWords, slotIndex * 2);
  }
  const helpers = (Array.isArray(helperRaw) ? helperRaw : []).map(cleanAlphaWord).filter((w) => w.length >= 3);
  let h1 = helpers[0] || '';
  if (!h1 || tabooWords.some((tb) => hasWordStemCollision(h1, tb))) {
    h1 = pickNonCollidingWord(pool, [...tabooWords, powerWord], slotIndex * 2 + 1);
  }
  let h2 = helpers[1] || '';
  if (!h2 || tabooWords.some((tb) => hasWordStemCollision(h2, tb)) || hasWordStemCollision(h1, h2)) {
    h2 = pickNonCollidingWord(pool, [...tabooWords, h1, powerWord], slotIndex * 2 + 3);
  }
  return { powerWord, tabooWords, helperWords: [h1, h2] };
}

function clampAngle(raw, fallback) {
  const s = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!s) return fallback.slice(0, 58);
  if (s.length <= 58) return s;
  const cut = s.slice(0, 55);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > 24 ? cut.slice(0, sp) : cut).trim()}...`;
}

function extractTopicStemLabel(normalizedIdea) {
  const keywords = String(normalizedIdea || '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w))
    .slice(0, 2);
  if (keywords.length === 0) return 'This Topic';
  return keywords.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

export function sliceCustomPackRounds(rounds6, totalRounds) {
  const list = Array.isArray(rounds6) ? rounds6 : [];
  if (list.length === 0) return [];
  const n = Math.max(1, Math.min(6, Math.round(Number(totalRounds || 2))));
  const indices = DEBATE_ARC_SLICE_MAP[n] || DEBATE_ARC_SLICE_MAP[6].slice(0, n);
  return indices.map((idx) => list[Math.min(idx, list.length - 1)]).filter(Boolean);
}

export function buildDeterministicCustomPack({ idea, ladder = 'standard' }) {
  const sanitized = sanitizeCustomIdea(idea);
  const safeLadder = ladder === 'relaxed' || ladder === 'pro' ? ladder : 'standard';
  const cacheKey = buildCustomPackCacheKey(safeLadder, sanitized.norm || idea);
  if (!sanitized.ok) {
    return { ok: true, safe: false, reason: sanitized.reason || 'too_vague', source: 'guard', cacheKey, ladder: safeLadder, rounds: [] };
  }
  const label = extractTopicStemLabel(sanitized.norm);
  const shortPhrase = sanitized.text.length > 26 ? `${sanitized.text.slice(0, 24).trim()}...` : sanitized.text;
  const betas = LADDER_BETAS[safeLadder];
  const cefrs = LADDER_CEFR[safeLadder];
  const pool = FALLBACK_WORD_POOL[safeLadder];
  const topicWords = sanitized.words.map(cleanAlphaWord).filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
  const coreTaboo = topicWords[0] || 'good';

  const specs = [
    { title: `${label} Basics`, angle: clampAngle(`Your personal view on ${shortPhrase}.`, 'Share your personal view.'), starter: 'How does this show up in your daily life?', p: 0, h1: 1, h2: 2, tb: [coreTaboo, 'good'] },
    { title: `Why ${label}`, angle: clampAngle(`Main reasons behind ${shortPhrase}.`, 'Explore key causes and motives.'), starter: 'Why do you think people choose this?', p: 3, h1: 4, h2: 5, tb: [coreTaboo, 'bad'] },
    { title: `${label} Benefits`, angle: clampAngle(`Strongest advantages of ${shortPhrase}.`, 'Weigh the clearest advantages.'), starter: 'What is the biggest benefit here?', p: 6, h1: 7, h2: 8, tb: [coreTaboo, 'nice'] },
    { title: `${label} Risks`, angle: clampAngle(`Hidden costs and downsides of ${shortPhrase}.`, 'Examine real risks and tradeoffs.'), starter: 'Which downside worries you the most?', p: 9, h1: 10, h2: 11, tb: [coreTaboo, 'very'] },
    { title: `Fairness in ${label}`, angle: clampAngle(`Who gains or loses from ${shortPhrase}.`, 'Compare how different groups react.'), starter: 'Who benefits most and who struggles?', p: 12, h1: 13, h2: 14, tb: [coreTaboo, 'thing'] },
    { title: `Future of ${label}`, angle: clampAngle(`Best long-term rule for ${shortPhrase}.`, 'Propose a balanced future policy.'), starter: 'What rule would work best long term?', p: 15, h1: 2, h2: 6, tb: [coreTaboo, 'really'] },
  ];

  const rounds = specs.map((sp, i) => {
    const repaired = repairWords(pool[sp.p % pool.length], sp.tb, [pool[sp.h1 % pool.length], pool[sp.h2 % pool.length]], safeLadder, i);
    return {
      roundSlot: i + 1,
      title: sp.title,
      angle: sp.angle,
      cognitiveTask: ARC_TASKS[i],
      powerWord: repaired.powerWord,
      tabooWords: repaired.tabooWords,
      helperWords: repaired.helperWords,
      starterCue: sp.starter,
      cefr: cefrs[i],
      beta: betas[i],
    };
  });
  return { ok: true, safe: true, source: 'fallback', cacheKey, ladder: safeLadder, rounds };
}

export function stampEphemeralRoomNodes({ rounds, roomCode, totalRounds, domainHint = '', ladder = 'standard' }) {
  const safeRoom = String(roomCode || 'ROOM').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 12) || 'ROOM';
  const safeLadder = ladder === 'relaxed' || ladder === 'pro' ? ladder : 'standard';
  const sliced = sliceCustomPackRounds(rounds, totalRounds);
  const safeHint =
    domainHint && String(domainHint).toLowerCase() !== 'all'
      ? String(domainHint).replace(/[\r\n\t]+/g, ' ').trim().slice(0, 32)
      : '';

  return sliced.map((node, idx) => {
    const repaired = repairWords(node.powerWord, node.tabooWords, node.helperWords, safeLadder, idx);
    const title = String(node.title || `Debate Angle ${idx + 1}`).slice(0, 40);
    const angle = clampAngle(node.angle, 'Discuss this perspective clearly.');
    const starterCue = String(node.starterCue || 'Why do you think this matters?').slice(0, 65);
    const coreWords = `${title} ${angle} ${repaired.powerWord} ${repaired.helperWords.join(' ')}`
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));

    return {
      id: `cst_${safeRoom}_r${idx + 1}`,
      domain: 'Custom',
      category: safeHint ? `Custom · ${safeHint}` : 'Custom',
      ladder: safeLadder,
      title,
      hint: angle,
      angle,
      ideaPrompt: angle,
      cognitiveTask: node.cognitiveTask || ARC_TASKS[Math.min(idx, ARC_TASKS.length - 1)],
      powerWord: repaired.powerWord,
      tabooWords: repaired.tabooWords,
      helperWords: repaired.helperWords,
      targetWords: repaired.helperWords,
      starterCue,
      exampleStarter: starterCue,
      cefr: node.cefr || (safeLadder === 'pro' ? 'B2' : safeLadder === 'relaxed' ? 'A2' : 'B1'),
      beta: Number.isFinite(Number(node.beta)) ? Number(node.beta) : LADDER_BETAS[safeLadder][Math.min(idx, 5)],
      hlrFocus: ['question_format'],
      isCustomIdea: true,
      conceptGraph: {
        core: Array.from(new Set(coreWords)).slice(0, 12),
        actions: ['think', 'prefer', 'compare', 'explain', 'argue', 'solve'],
        objects: ['idea', 'people', 'choice', 'impact', 'future', 'rule'],
      },
    };
  });
}
