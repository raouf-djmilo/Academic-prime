// Pure S2S Ad Postback Transaction-ID, 180s Cooldown & Constant-Time Secret Helpers (zero Cloudflare runtime imports)
export const FALLBACK_TX_BUCKET_MS = 120_000; // 2-min window (< 3-min ad cooldown): dedupes S2S retries without blocking next valid ad
export const AD_POSTBACK_COOLDOWN_MS = 180_000; // Hard 3-minute per-user postback barrier (blocks 1:59 -> 2:01 bucket-boundary retries)

export function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Enforces a hard 180s gap since the user's latest recorded postback timestamp in AdLedgerDO,
 * closing the 1:59 -> 2:01 2-minute bucket-boundary retry edge case regardless of txId.
 */
export function isWithinPostbackCooldown(
  lastGrantedAtMs: number,
  nowMs: number = Date.now(),
  cooldownMs: number = AD_POSTBACK_COOLDOWN_MS
): boolean {
  if (!Number.isFinite(lastGrantedAtMs) || lastGrantedAtMs <= 0) return false;
  const elapsed = nowMs - lastGrantedAtMs;
  return elapsed < cooldownMs && elapsed >= -5_000;
}

/**
 * Resolves an idempotent S2S transaction ID:
 * - Prefers explicit provider tx/record/ymid ID whenever sent.
 * - If omitted (e.g. Adsgram ?userid=[userId]&secret=...), derives a 2-minute time-window ID
 *   paired with the 180s AdLedgerDO cooldown guard so retries dedupe even across bucket boundaries.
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
