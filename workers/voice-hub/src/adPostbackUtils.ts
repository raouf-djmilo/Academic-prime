// Pure S2S Ad Postback Transaction-ID & Constant-Time Secret Helpers (zero Cloudflare runtime imports)
export const FALLBACK_TX_BUCKET_MS = 120_000; // 2-min window (< 3-min ad cooldown): dedupes S2S retries without blocking next valid ad

export function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Resolves an idempotent S2S transaction ID:
 * - Prefers explicit provider tx/record/ymid ID whenever sent.
 * - If omitted (e.g. Adsgram ?userid=[userId]&secret=...), derives a 2-minute time-window ID
 *   strictly shorter than the 3-minute ad cooldown so retries dedupe while every valid ad gets a fresh txId.
 */
export function derivePostbackTxId(
  rawTx: string,
  provider: 'adsgram' | 'monetag',
  userId: string,
  nowMs: number = Date.now()
): string {
  const clean = String(rawTx || '').replace(/[^a-zA-Z0-9_.:-]/g, '').slice(0, 96);
  if (clean) return clean;
  const bucket = Math.floor(nowMs / FALLBACK_TX_BUCKET_MS);
  return `${provider}_${userId}_b${bucket}`;
}
