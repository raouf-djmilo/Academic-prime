// Cached dynamic loader for tiered JSON IELTS lexicons (Revision 12.5).
// Keeps both Tier-1 (~230 underlined academic words) and Tier-2 (plain-text secondary)
// strictly out of the initial index.js bundle.

import type { LexiconEntry } from './lexiconEngine';

let cachedLexicon: Record<string, LexiconEntry> | null = null;
let cachedTier1: Record<string, LexiconEntry> | null = null;
let inflight: Promise<Record<string, LexiconEntry>> | null = null;
let inflightTier1: Promise<Record<string, LexiconEntry>> | null = null;

export function getCachedLexicon(): Record<string, LexiconEntry> | null {
  return cachedLexicon;
}

export function getCachedTier1Lexicon(): Record<string, LexiconEntry> | null {
  return cachedTier1;
}

/** Lazy-loads ONLY Tier-1 academic lexicon (~230 words, ~16 kB gzip) for Words Browse tab. */
export function loadTier1Lexicon(): Promise<Record<string, LexiconEntry>> {
  if (cachedTier1) return Promise.resolve(cachedTier1);
  if (!inflightTier1) {
    inflightTier1 = import('../data/lexicon_tier1.json')
      .then((t1Mod) => {
        const out: Record<string, LexiconEntry> = {};
        const t1 = t1Mod.default as Record<string, Omit<LexiconEntry, 'tier'>>;
        for (const [k, v] of Object.entries(t1)) {
          out[k] = { ...v, tier: 1 };
        }
        cachedTier1 = out;
        return out;
      })
      .catch((err) => {
        inflightTier1 = null;
        throw err;
      });
  }
  return inflightTier1;
}

export function loadIeltsLexicon(): Promise<Record<string, LexiconEntry>> {
  if (cachedLexicon) return Promise.resolve(cachedLexicon);
  if (!inflight) {
    inflight = Promise.all([
      import('../data/lexicon_tier1.json'),
      import('../data/lexicon_tier2.json'),
    ])
      .then(([t1Mod, t2Mod]) => {
        const merged: Record<string, LexiconEntry> = {};
        const t2 = t2Mod.default as Record<string, Omit<LexiconEntry, 'tier'>>;
        for (const [k, v] of Object.entries(t2)) {
          merged[k] = { ...v, tier: 2 };
        }
        const t1 = t1Mod.default as Record<string, Omit<LexiconEntry, 'tier'>>;
        for (const [k, v] of Object.entries(t1)) {
          merged[k] = { ...v, tier: 1 };
        }
        cachedLexicon = merged;
        return merged;
      })
      .catch((err) => {
        inflight = null;
        throw err;
      });
  }
  return inflight;
}
