// Shared spelling normalization for Blind Dictation & Listening Gap Fill.
// Accepts common UK/US variants and ignores surrounding punctuation/casing/extra spaces
// so learners are never unfairly marked wrong on valid international English spellings.

const UK_US_PAIRS: [string, string][] = [
  ['centre', 'center'],
  ['centres', 'centers'],
  ['colour', 'color'],
  ['colours', 'colors'],
  ['coloured', 'colored'],
  ['favour', 'favor'],
  ['favours', 'favors'],
  ['favourite', 'favorite'],
  ['honour', 'honor'],
  ['labour', 'labor'],
  ['neighbour', 'neighbor'],
  ['neighbourhood', 'neighborhood'],
  ['behaviour', 'behavior'],
  ['behaviours', 'behaviors'],
  ['organise', 'organize'],
  ['organised', 'organized'],
  ['organising', 'organizing'],
  ['organisation', 'organization'],
  ['analyse', 'analyze'],
  ['analysed', 'analyzed'],
  ['analysing', 'analyzing'],
  ['realise', 'realize'],
  ['realised', 'realized'],
  ['recognise', 'recognize'],
  ['recognised', 'recognized'],
  ['apologise', 'apologize'],
  ['summarise', 'summarize'],
  ['prioritise', 'prioritize'],
  ['maximise', 'maximize'],
  ['minimise', 'minimize'],
  ['emphasise', 'emphasize'],
  ['criticise', 'criticize'],
  ['finalise', 'finalize'],
  ['memorise', 'memorize'],
  ['metre', 'meter'],
  ['metres', 'meters'],
  ['kilometre', 'kilometer'],
  ['kilometres', 'kilometers'],
  ['litre', 'liter'],
  ['litres', 'liters'],
  ['theatre', 'theater'],
  ['fibre', 'fiber'],
  ['programme', 'program'],
  ['programmes', 'programs'],
  ['travelling', 'traveling'],
  ['travelled', 'traveled'],
  ['traveller', 'traveler'],
  ['cancelled', 'canceled'],
  ['cancelling', 'canceling'],
  ['labelled', 'labeled'],
  ['labelling', 'labeling'],
  ['modelled', 'modeled'],
  ['modelling', 'modeling'],
  ['defence', 'defense'],
  ['offence', 'offense'],
  ['licence', 'license'],
  ['practise', 'practice'],
  ['catalogue', 'catalog'],
  ['dialogue', 'dialog'],
  ['sceptical', 'skeptical'],
  ['fulfil', 'fulfill'],
  ['enrol', 'enroll'],
  ['enrolled', 'enrolled'],
  ['enrolment', 'enrollment'],
  ['cheque', 'check'],
  ['grey', 'gray'],
  ['towards', 'toward'],
  ['afterwards', 'afterward'],
  ['ageing', 'aging'],
  ['judgement', 'judgment'],
  ['acknowledgement', 'acknowledgment'],
  ['cosy', 'cozy'],
  ['tyre', 'tire'],
  ['aeroplane', 'airplane'],
  ['maths', 'math'],
  ['alright', 'all right'],
  ['café', 'cafe'],
  ['cafés', 'cafes'],
  ['résumé', 'resume'],
  ['co-operation', 'cooperation'],
  ['well-being', 'wellbeing'],
];

const CANONICAL_MAP: Record<string, string> = {};
for (const [uk, us] of UK_US_PAIRS) {
  CANONICAL_MAP[uk] = uk;
  CANONICAL_MAP[us] = uk;
}

export function normalizeSpellingToken(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^[.,!?;:'"()[\]{}\u2018\u2019\u201C\u201D]+|[.,!?;:'"()[\]{}\u2018\u2019\u201C\u201D]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function canonicalizeUkUs(token: string): string {
  const norm = normalizeSpellingToken(token);
  if (CANONICAL_MAP[norm]) return CANONICAL_MAP[norm];
  // Basic accent folding for loanwords like café -> cafe
  return norm.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function isWordMatch(guess: string, target: string): { matched: boolean; viaVariant: boolean } {
  const gNorm = normalizeSpellingToken(guess);
  const tNorm = normalizeSpellingToken(target);
  if (!gNorm || !tNorm) return { matched: false, viaVariant: false };
  if (gNorm === tNorm) return { matched: true, viaVariant: false };
  if (canonicalizeUkUs(gNorm) === canonicalizeUkUs(tNorm)) {
    return { matched: true, viaVariant: true };
  }
  return { matched: false, viaVariant: false };
}

export function isPhraseMatchUkUs(guess: string, target: string): boolean {
  const gWords = normalizeSpellingToken(guess).split(/\s+/).filter(Boolean);
  const tWords = normalizeSpellingToken(target).split(/\s+/).filter(Boolean);
  if (!gWords.length || gWords.length !== tWords.length) return false;
  return gWords.every((gw, i) => canonicalizeUkUs(gw) === canonicalizeUkUs(tWords[i]));
}
