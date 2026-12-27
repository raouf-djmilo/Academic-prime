// Lightweight EchoArena Manifest (0 B of game logic on boot — lazy dynamic import)
import type { GameManifest } from '../../core/types';

export const ECHO_ARENA_MANIFEST: GameManifest = {
  id: 'echo-arena',
  title: 'EchoArena',
  tagline: 'Simultaneous 2–4 player pronunciation & shadowing arena',
  purpose:
    'Listen together, shadow native English in sync, and compete live on word accuracy, phonemes, stress, and rhythm across up to 6 rounds.',
  skills: ['L', 'S'],
  engine: 'react-2d',
  networkMode: 'realtime-go',
  status: 'live',
  minPlayers: 1,
  maxPlayers: 4,
  estimatedSec: 120,
  assetBudgetMb: 0.25,
  accentColor: '#0D9488',
  accentLip: '#0F766E',
  accentBg: '#F0FDFA',
  loader: () => import('./index'),
};
