// Cloudflare Durable Object: AdLedgerDO (1 isolated SQLite DO per userId)
// Zero-Trust S2S Postback Ledger for Adsgram & Monetag Rewarded Ads.
// - External ad servers hit GET/POST /ads/postback/adsgram or /ads/postback/monetag with secret.
// - tgcloud backend calls POST /ads/consume-claim with Bearer AD_INTERNAL_SECRET to verify & pop 1 claim.
// - Clients can NEVER forge or replay ad completions via DevTools!
import { DurableObject } from 'cloudflare:workers';
import {
  AD_POSTBACK_COOLDOWN_MS,
  FALLBACK_TX_BUCKET_MS,
  constantTimeEqual,
  derivePostbackTxId,
  isWithinPostbackCooldown,
} from './adPostbackUtils';

export {
  AD_POSTBACK_COOLDOWN_MS,
  FALLBACK_TX_BUCKET_MS,
  constantTimeEqual,
  derivePostbackTxId,
  isWithinPostbackCooldown,
};

export interface AdLedgerEnv {
  AD_LEDGER: DurableObjectNamespace<AdLedgerDO>;
  ADSGRAM_POSTBACK_SECRET?: string;
  MONETAG_POSTBACK_SECRET?: string;
  AD_POSTBACK_SECRET?: string;
  AD_INTERNAL_SECRET?: string;
  ECHO_SETTLE_SECRET?: string;
  TELEGRAM_BOT_TOKEN?: string;
  ADS_TEST_MODE?: string;
}

const RETENTION_MS = 48 * 60 * 60 * 1000; // 48h idempotency window

export function resolveAdInternalSecret(env: AdLedgerEnv): string {
  const direct = String(env.AD_INTERNAL_SECRET || '').trim();
  if (direct) return direct;
  const settle = String(env.ECHO_SETTLE_SECRET || '').trim();
  if (settle) return settle;
  const bot = String(env.TELEGRAM_BOT_TOKEN || '').trim();
  if (bot) return `echo-settle-v1:${bot}`;
  return '';
}

export class AdLedgerDO extends DurableObject<AdLedgerEnv> {
  private initialized = false;

  constructor(ctx: DurableObjectState, env: AdLedgerEnv) {
    super(ctx, env);
  }

  private ensureTable(): void {
    if (this.initialized) return;
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS s2s_ad_claims (
        tx_id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        reward_type TEXT NOT NULL DEFAULT 'silver_ticket',
        created_at INTEGER NOT NULL,
        consumed_at INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_s2s_ad_pending ON s2s_ad_claims (consumed_at, created_at);
    `);
    this.initialized = true;
  }

  private pruneOld(nowMs: number): void {
    const cutoff = nowMs - RETENTION_MS;
    this.ctx.storage.sql.exec('DELETE FROM s2s_ad_claims WHERE created_at < ?', cutoff);
  }

  async fetch(request: Request): Promise<Response> {
    this.ensureTable();
    const url = new URL(request.url);
    const nowMs = Date.now();

    if (request.method === 'POST' && url.pathname === '/internal/record') {
      const body = (await request.json().catch(() => ({}))) as {
        txId?: string;
        provider?: string;
        rewardType?: string;
      };
      const txId = String(body.txId || '').replace(/[^a-zA-Z0-9_.:-]/g, '').slice(0, 96);
      const provider = body.provider === 'monetag' ? 'monetag' : 'adsgram';
      const rewardType = body.rewardType === 'double_coins' ? 'double_coins' : 'silver_ticket';
      if (!txId) {
        return Response.json({ ok: false, error: 'missing_tx_id' }, { status: 400 });
      }
      this.pruneOld(nowMs);
      const existing = this.ctx.storage.sql
        .exec('SELECT tx_id FROM s2s_ad_claims WHERE tx_id = ?', txId)
        .toArray();
      if (existing.length > 0) {
        return Response.json({ ok: true, duplicate: true, txId, provider });
      }
      // Hard 180s per-user barrier (v41.1): blocks late retries crossing the 2-min bucket boundary
      const latestRows = this.ctx.storage.sql
        .exec('SELECT MAX(created_at) AS last_ts FROM s2s_ad_claims')
        .toArray();
      const lastTs = Number((latestRows[0] as { last_ts?: number | null } | undefined)?.last_ts || 0);
      if (isWithinPostbackCooldown(lastTs, nowMs)) {
        return Response.json({
          ok: true,
          throttled: true,
          reason: 'cooldown_180s',
          retryAfterSec: Math.max(1, Math.ceil((AD_POSTBACK_COOLDOWN_MS - (nowMs - lastTs)) / 1000)),
          txId,
          provider,
        });
      }
      this.ctx.storage.sql.exec(
        'INSERT INTO s2s_ad_claims (tx_id, provider, reward_type, created_at, consumed_at) VALUES (?, ?, ?, ?, 0)',
        txId,
        provider,
        rewardType,
        nowMs
      );
      return Response.json({ ok: true, recorded: true, txId, provider, createdAt: nowMs });
    }

    if (request.method === 'POST' && url.pathname === '/internal/consume') {
      const body = (await request.json().catch(() => ({}))) as {
        maxAgeMs?: number;
        allowTestSandbox?: boolean;
      };
      const maxAgeMs = Math.max(60_000, Math.min(30 * 60_000, Number(body.maxAgeMs || 10 * 60_000)));
      const minCreatedAt = nowMs - maxAgeMs;
      this.pruneOld(nowMs);

      const rows = this.ctx.storage.sql
        .exec(
          'SELECT tx_id, provider, reward_type, created_at FROM s2s_ad_claims WHERE consumed_at = 0 AND created_at >= ? ORDER BY created_at ASC LIMIT 1',
          minCreatedAt
        )
        .toArray();

      if (rows.length > 0) {
        const row = rows[0] as {
          tx_id: string;
          provider: string;
          reward_type: string;
          created_at: number;
        };
        this.ctx.storage.sql.exec(
          'UPDATE s2s_ad_claims SET consumed_at = ? WHERE tx_id = ? AND consumed_at = 0',
          nowMs,
          row.tx_id
        );
        return Response.json({
          ok: true,
          claimed: true,
          txId: row.tx_id,
          provider: row.provider,
          rewardType: row.reward_type,
          verifiedAt: row.created_at,
        });
      }

      // Safe Dev/Test Sandbox ONLY when Worker env explicitly has ADS_TEST_MODE="1"
      if (body.allowTestSandbox && String(this.env.ADS_TEST_MODE || '') === '1') {
        const testTxId = `sandbox_${nowMs.toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
        this.ctx.storage.sql.exec(
          'INSERT INTO s2s_ad_claims (tx_id, provider, reward_type, created_at, consumed_at) VALUES (?, ?, ?, ?, ?)',
          testTxId,
          'test_sandbox',
          'silver_ticket',
          nowMs,
          nowMs
        );
        return Response.json({
          ok: true,
          claimed: true,
          txId: testTxId,
          provider: 'test_sandbox',
          rewardType: 'silver_ticket',
          verifiedAt: nowMs,
        });
      }

      return Response.json({ ok: true, claimed: false });
    }

    return Response.json({ ok: false, error: 'not_found' }, { status: 404 });
  }
}
