// Dedicated Off-Main-Thread Web Worker for VoxDuel v4 Audit Engine (120 FPS safe)
// Loads public/packs/vox-en-v1.pack once via IndexedDB and processes TurnAuditRequest in < 4ms.
import type { TurnAuditRequest } from '../auditContract';
import { runAuditEngineV4 } from './auditEngineCore';
import type { ParsedVoxPack } from './nextGenMath';
import { loadVoxPack } from './packStore';

let cachedPack: ParsedVoxPack | null = null;
let packReadyPromise: Promise<ParsedVoxPack | null> | null = null;

async function ensurePack(): Promise<ParsedVoxPack | null> {
  if (cachedPack) return cachedPack;
  if (!packReadyPromise) {
    packReadyPromise = loadVoxPack().catch(() => null);
  }
  cachedPack = await packReadyPromise;
  return cachedPack;
}

type WorkerMsg =
  | { id: number; type: 'warm' }
  | { id: number; type?: 'audit'; req: TurnAuditRequest };

self.onmessage = async (event: MessageEvent<WorkerMsg>) => {
  const data = event.data;
  if (data.type === 'warm') {
    try {
      const pack = await ensurePack();
      self.postMessage({
        id: data.id,
        ok: true,
        type: 'warm',
        warmed: Boolean(pack),
        words: pack?.wordCount ?? 0,
        topicMeta: pack?.topicMeta ?? [],
      });
    } catch {
      self.postMessage({ id: data.id, ok: false, type: 'warm', warmed: false });
    }
    return;
  }
  const { id, req } = data;
  try {
    const pack = await ensurePack();
    const result = runAuditEngineV4(req, pack);
    self.postMessage({ id, ok: true, result });
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : 'Worker audit error',
    });
  }
};
