// Isolated Quick Vocab Sprint Manifest (Revision 20A)
// Strictly metadata + dynamic import() — zero game code bundled on boot!
import type { GameManifest } from '../../core/types';

export const ARCH_PING_MANIFEST: GameManifest = {
  id: 'arch-ping',
  title: 'Vocab Sprint',
  tagline: 'Fast-fire word duels with your friends',
  purpose: 'Match four Band 8 words faster and more accurately than your opponent on the same round.',
  skills: ['R', 'W'],
  engine: 'react-2d',
  networkMode: 'async-tgcloud',
  status: 'live',
  minPlayers: 1,
  maxPlayers: 2,
  estimatedSec: 30,
  assetBudgetMb: 0.05,
  accentColor: '#0EA5E9',
  accentLip: '#0284C7',
  accentBg: '#F0F9FF',
  loader: () => import('./index').then((m) => ({ default: m.ArchPingCartridge })),
};
