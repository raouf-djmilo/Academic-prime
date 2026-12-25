// tgcloud HMAC-SHA256 Proxy Client for services/audit-engine (Rust Axum)
// V8 isolate safe: zero dynamic imports, zero new URL(), strict 1200ms timeout,
// graceful fallback marker when AUDIT_ENGINE_URL is unset or unreachable.
import { cache, kv } from 'sdk';
import { requireAuthUser } from './profileSync.js';
import { hmacSha256Hex } from './inviteCards.js';

const KV_AUDIT_CONFIG_KEY = 'config:audit_engine';
const CACHE_AUDIT_CONFIG_KEY = 'cfg:audit_engine_v1';
const AUDIT_TIMEOUT_MS = 1200;

async function resolveAuditEngineEnv(ctx = {}) {
  const runtimeEnv =
    (ctx && ctx.env) || (typeof process !== 'undefined' && process.env ? process.env : {});

  let baseUrl = String(runtimeEnv.AUDIT_ENGINE_URL || '').trim().replace(/\/+$/, '');
  let secret = String(runtimeEnv.AUDIT_ENGINE_SECRET || '').trim();

  if (baseUrl && secret) {
    return { baseUrl, secret };
  }

  try {
    let stored = await cache.get(CACHE_AUDIT_CONFIG_KEY);
    if (!stored) {
      stored = await kv.get(KV_AUDIT_CONFIG_KEY);
      if (stored && typeof stored === 'object') {
        await cache.set(CACHE_AUDIT_CONFIG_KEY, stored, { ttl: 60 }).catch(() => {});
      }
    }
    if (stored && typeof stored === 'object') {
      if (!baseUrl && typeof stored.baseUrl === 'string') {
        baseUrl = stored.baseUrl.trim().replace(/\/+$/, '');
      }
      if (!secret && typeof stored.secret === 'string') {
        secret = stored.secret.trim();
      }
    }
  } catch {
    // Graceful no-op
  }

  return { baseUrl, secret };
}

export async function handleAuditVoxTurn(ctx, payload = {}) {
  requireAuthUser(ctx);
  const { baseUrl, secret } = await resolveAuditEngineEnv(ctx);

  if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) {
    return { ok: false, fallback: true, reason: 'AUDIT_ENGINE_UNCONFIGURED' };
  }

  const bodyText = JSON.stringify(payload || {});
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = secret ? hmacSha256Hex(`${ts}.${bodyText}`, secret) : '';

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => {
        try {
          controller.abort();
        } catch {
          // ignore
        }
      }, AUDIT_TIMEOUT_MS)
    : null;

  try {
    const headers = {
      'content-type': 'application/json',
      'x-audit-timestamp': ts,
    };
    if (sig) headers['x-audit-signature'] = sig;

    const resp = await fetch(`${baseUrl}/v1/audit-turn`, {
      method: 'POST',
      headers,
      body: bodyText,
      signal: controller ? controller.signal : undefined,
    });

    if (!resp.ok) {
      return { ok: false, fallback: true, status: resp.status, reason: 'AUDIT_ENGINE_HTTP_ERROR' };
    }
    const data = await resp.json();
    return { ok: true, fallback: false, result: data };
  } catch {
    return { ok: false, fallback: true, reason: 'AUDIT_ENGINE_TIMEOUT_OR_NETWORK' };
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}
