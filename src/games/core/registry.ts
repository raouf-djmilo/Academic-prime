// Lightweight Game Registry (Revision 20A — player-facing copy, zero dev jargon)
// Strictly metadata + dynamic import() loaders ONLY — 0 B of game logic on boot!
import { ARCH_PING_MANIFEST } from '../cartridges/arch-ping/manifest';
import { VOX_DUEL_MANIFEST } from '../cartridges/vox-duel/manifest';
import type { GameManifest, GameSkillTag } from './types';

export const GAME_REGISTRY: GameManifest[] = [
  VOX_DUEL_MANIFEST,
  ARCH_PING_MANIFEST,
  {
    id: 'speaking-duel',
    title: 'Cue Card Duel',
    tagline: 'Head-to-head fluency & expression sprint',
    purpose: 'Speak on the prompt and outscore your friend on flow, clarity, and natural phrasing.',
    skills: ['S'],
    engine: 'react-2d',
    networkMode: 'async-tgcloud',
    status: 'coming_soon',
    minPlayers: 2,
    maxPlayers: 2,
    estimatedSec: 90,
    assetBudgetMb: 0.2,
    accentColor: '#FF5C8D',
    accentLip: '#D9386A',
    accentBg: '#FFF4F7',
  },
  {
    id: 'echo-relay',
    title: 'Echo Relay',
    tagline: 'Fast Listening & Speaking voice clash',
    purpose: 'Listen closely and reply faster than your opponent in live voice rounds.',
    skills: ['L', 'S'],
    engine: 'rust-wasm',
    networkMode: 'realtime-go',
    status: 'coming_soon',
    minPlayers: 2,
    maxPlayers: 2,
    estimatedSec: 75,
    assetBudgetMb: 0.9,
    accentColor: '#1CB0F6',
    accentLip: '#1899D6',
    accentBg: '#F0FAFF',
  },
  {
    id: 'paraphrase-clash',
    title: 'Paraphrase Clash',
    tagline: 'Reading & Writing precision showdown',
    purpose: 'Spot smart paraphrases and craft sharper sentences faster than your friend.',
    skills: ['R', 'W'],
    engine: 'react-2d',
    networkMode: 'async-tgcloud',
    status: 'coming_soon',
    minPlayers: 2,
    maxPlayers: 2,
    estimatedSec: 60,
    assetBudgetMb: 0.15,
    accentColor: '#58CC02',
    accentLip: '#46A302',
    accentBg: '#F4FCEE',
  },
  {
    id: 'campus-quest-3d',
    title: 'Campus Quest 3D',
    tagline: 'Interactive 3D arena with live voice chat',
    purpose: 'Explore a lively 3D campus together and race through speaking and listening quests.',
    skills: ['L', 'R', 'S'],
    engine: 'three-3d',
    networkMode: 'realtime-go',
    status: 'coming_soon',
    minPlayers: 2,
    maxPlayers: 4,
    estimatedSec: 180,
    assetBudgetMb: 2.5,
    accentColor: '#CE82FF',
    accentLip: '#A55EEA',
    accentBg: '#FAF3FF',
  },
];

export const SKILL_FILTER_GROUPS: {
  id: 'all' | 'S' | 'LS' | 'RW' | '3D';
  label: string;
  match: (g: GameManifest) => boolean;
}[] = [
  { id: 'all', label: 'All', match: () => true },
  { id: 'S', label: 'Speaking', match: (g) => g.skills.includes('S') && g.skills.length === 1 },
  { id: 'LS', label: 'Listening', match: (g) => g.skills.includes('L') && g.skills.includes('S') },
  { id: 'RW', label: 'Reading', match: (g) => g.skills.includes('R') && g.skills.includes('W') },
  { id: '3D', label: '3D', match: (g) => g.engine === 'three-3d' },
];

export function getGameManifest(gameId: string): GameManifest | undefined {
  return GAME_REGISTRY.find((g) => g.id === gameId);
}

const SKILL_NAME_MAP: Record<GameSkillTag, string> = {
  L: 'Listening',
  R: 'Reading',
  W: 'Writing',
  S: 'Speaking',
};

export function formatSkillBadgeLabel(skills: GameSkillTag[]): string {
  return skills.map((s) => SKILL_NAME_MAP[s]).join(' · ');
}

export function formatModeLabel(mode: GameManifest['networkMode']): string {
  if (mode === 'realtime-go') return 'Live Voice';
  if (mode === 'solo') return 'Solo';
  return 'Turn-Based';
}

export function formatDurationLabel(sec: number): string {
  if (sec >= 60) {
    const mins = Math.round(sec / 60);
    return `${mins} min`;
  }
  return `${sec}s`;
}

export function formatPlayerRange(minPlayers: number, maxPlayers: number): string {
  const min = Math.max(1, Math.round(Number(minPlayers || 1)));
  const max = Math.max(min, Math.round(Number(maxPlayers || min)));
  if (min === max) {
    if (min === 2) return '1v1';
    return `${min} players`;
  }
  return `${min}–${max} players`;
}

