// Lightweight VoxDuel Manifest (0 B of game logic on boot — lazy dynamic import)
import type { GameManifest } from '../../core/types';

export const VOX_DUEL_MANIFEST: GameManifest = {
  id: 'vox-duel',
  title: 'VoxDuel',
  tagline: 'Write a question, speak it live, duel head-to-head',
  purpose:
    'Craft a clear question on a random topic, read it aloud cleanly, and score on accuracy, relevance, and speaking fluency.',
  skills: ['W', 'S', 'L'],
  engine: 'react-2d',
  networkMode: 'realtime-go',
  status: 'live',
  minPlayers: 1,
  maxPlayers: 2,
  estimatedSec: 90,
  assetBudgetMb: 0.15,
  accentColor: '#0EA5E9',
  accentLip: '#0284C7',
  accentBg: '#F0F9FF',
  loader: () => import('./index'),
};
