// EchoArena Client-Safe Zero-Text Clip Bank (72 R2 M4A clips: 36 US + 36 UK)
// Loaded from bundled clipsPublic.json — ZERO sentence text, ZERO hardWords, ZERO IPA shipped to client.
import clipsPublicJson from './clipsPublic.json';
import type { EchoAccent, EchoClip, EchoDifficulty, EchoDisplayMode, EchoMatchConfig } from './types';

interface RawPublicClip {
  clipId: string;
  sentenceId: string;
  audioPath: string;
  accent: EchoAccent;
  level: 1 | 2 | 3 | 4 | 5 | 6;
  durationSec: number;
  sizeBytes: number;
  ambient: boolean;
}

export const ECHO_CLIP_BANK: EchoClip[] = ((clipsPublicJson as { clips?: RawPublicClip[] }).clips || []).map((c) => ({
  id: c.clipId,
  sentenceId: c.sentenceId,
  level: c.level,
  accent: c.accent,
  refDurationSec: c.durationSec,
  sizeBytes: c.sizeBytes,
  ambient: Boolean(c.ambient),
  playbackRate: 1.0,
  r2Key: c.audioPath,
}));

export function getEchoClipById(clipId: string | null | undefined): EchoClip | undefined {
  if (!clipId) return undefined;
  return ECHO_CLIP_BANK.find((c) => c.id === clipId);
}

export function getEchoPlayCount(difficulty: EchoDifficulty, roundIndex: number): 1 | 2 {
  return difficulty === 'normal' && roundIndex <= 2 ? 2 : 1;
}

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministically picks 1..6 progressive clips (level 1 -> level 6) from the 72-clip bank
 * with STRICT unique sentenceId enforcement so a sentence never repeats in a match.
 */
export function pickRoundClips(
  seed: number,
  totalRounds: number,
  accentFilter: EchoMatchConfig['accentFilter'] = 'mixed'
): EchoClip[] {
  const count = Math.max(1, Math.min(6, Math.round(totalRounds || 4)));
  const rng = mulberry32(seed || 1337);
  const picked: EchoClip[] = [];
  const usedSentences = new Set<string>();

  for (let i = 0; i < count; i += 1) {
    const targetLevel = Math.min(6, Math.max(1, Math.round(1 + (i * 5) / Math.max(1, count - 1)))) as
      | 1
      | 2
      | 3
      | 4
      | 5
      | 6;
    let candidates = ECHO_CLIP_BANK.filter(
      (c) => c.level === targetLevel && !usedSentences.has(c.sentenceId)
    );
    if (accentFilter === 'US' || accentFilter === 'UK') {
      const filtered = candidates.filter((c) => c.accent === accentFilter);
      if (filtered.length > 0) candidates = filtered;
    }
    if (candidates.length === 0) {
      candidates = ECHO_CLIP_BANK.filter(
        (c) => !usedSentences.has(c.sentenceId) && (accentFilter === 'mixed' || c.accent === accentFilter)
      );
    }
    if (candidates.length === 0) {
      candidates = ECHO_CLIP_BANK.filter((c) => !usedSentences.has(c.sentenceId));
    }
    if (candidates.length === 0) break;

    const chosen = candidates[Math.floor(rng() * candidates.length) % candidates.length];
    usedSentences.add(chosen.sentenceId);
    picked.push(chosen);
  }
  return picked;
}

/** 100% Audio-Only: always blind during LISTEN & SPEAK. Text appears ONLY after grading in The Reveal. */
export function isRoundBlind(_roundIndex: number, _displayMode?: EchoDisplayMode): boolean {
  return true;
}

export function normalizeEchoMatchConfig(raw: Record<string, unknown> = {}): EchoMatchConfig {
  const r = Math.round(Number(raw.totalRounds || 4));
  const totalRounds = Math.max(1, Math.min(6, Number.isFinite(r) ? r : 4)) as EchoMatchConfig['totalRounds'];
  const difficulty: EchoDifficulty = raw.difficulty === 'pro' ? 'pro' : 'normal';
  const dm = raw.displayMode;
  const displayMode: EchoDisplayMode = dm === 'scripted' || dm === 'blind' ? dm : 'progressive';
  const af = raw.accentFilter;
  const accentFilter: 'mixed' | EchoAccent = af === 'US' || af === 'UK' ? af : 'mixed';
  const r2BaseUrl =
    typeof raw.r2BaseUrl === 'string' && raw.r2BaseUrl.trim()
      ? raw.r2BaseUrl.trim().replace(/\/+$/, '')
      : undefined;
  return { totalRounds, difficulty, displayMode, accentFilter, r2BaseUrl };
}
