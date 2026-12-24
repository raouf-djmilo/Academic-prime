// Runtime Card Renderer Config Resolver for tgcloud (Revision 22.5)
// Resolves CARD_RENDER_BASE_URL & CARD_RENDER_SECRET from:
//   1. ctx.env / process.env (when provided by host runtime)
//   2. tgcloud volatile cache (60s TTL) -> persistent kv ('config:card_renderer')
import { cache, kv } from 'sdk';

const KV_CONFIG_KEY = 'config:card_renderer';
const CACHE_CONFIG_KEY = 'cfg:card_renderer_v1';
const CACHE_TTL_SEC = 60;

export async function resolveCardRendererEnv(ctx = {}) {
  const runtimeEnv =
    (ctx && ctx.env) || (typeof process !== 'undefined' && process.env ? process.env : {});

  let baseUrl = String(runtimeEnv.CARD_RENDER_BASE_URL || '').trim();
  let secret = String(runtimeEnv.CARD_RENDER_SECRET || '').trim();

  if (baseUrl && secret) {
    return {
      CARD_RENDER_BASE_URL: baseUrl,
      CARD_RENDER_SECRET: secret,
    };
  }

  try {
    let stored = await cache.get(CACHE_CONFIG_KEY);
    if (!stored) {
      stored = await kv.get(KV_CONFIG_KEY);
      if (stored && typeof stored === 'object') {
        await cache.set(CACHE_CONFIG_KEY, stored, { ttl: CACHE_TTL_SEC }).catch(() => {});
      }
    }
    if (stored && typeof stored === 'object') {
      if (!baseUrl && typeof stored.baseUrl === 'string') {
        baseUrl = stored.baseUrl.trim();
      }
      if (!secret && typeof stored.secret === 'string') {
        secret = stored.secret.trim();
      }
    }
  } catch {
    // Graceful no-op if kv/cache unavailable
  }

  return {
    CARD_RENDER_BASE_URL: baseUrl,
    CARD_RENDER_SECRET: secret,
  };
}

export async function saveCardRendererConfig({ baseUrl = '', secret = '' } = {}) {
  const cleanBase = String(baseUrl || '').trim().replace(/\/+$/, '');
  const cleanSecret = String(secret || '').trim();

  if (!cleanBase || !/^https:\/\//i.test(cleanBase)) {
    throw new Error('baseUrl must be a valid https:// Cloudflare Worker URL');
  }
  if (!cleanSecret || cleanSecret.length < 16) {
    throw new Error('secret must be at least 16 characters');
  }

  const payload = {
    baseUrl: cleanBase,
    secret: cleanSecret,
    updatedAt: Date.now(),
  };

  await kv.set(KV_CONFIG_KEY, payload);
  await cache.set(CACHE_CONFIG_KEY, payload, { ttl: CACHE_TTL_SEC }).catch(() => {});
  return { ok: true, baseUrl: cleanBase, secretConfigured: true, updatedAt: payload.updatedAt };
}
