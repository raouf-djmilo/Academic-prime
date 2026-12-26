// Premium Academic — Cloudflare Edge Card Renderer Worker (Revision 30.4 Decoupled R2 Architecture)
// - Zero bundled images -> Worker upload stays ~1 MB forever across 100+ themes
// - R2 binding env.THEMES_BUCKET + 16 MB in-isolate LRU cache
// - Public immutable edge-cached route GET /assets/:themeId/:file (for Mini App zero-bloat UI loading)
// - Independent 3-Slot + Backdrop Mix & Match (?bg=&crown=&deco=&np=)
// - HMAC-SHA256 verification + Normalized Edge Cache Key + Singleflight + Complete buffered response
import { buildFriendCardSvg, buildRoomCardSvg, crownPlacementForTheme, crownYForTheme } from './cardSvg';
import {
  getMixMatchBundleLayerUris,
  getThemeAssetBytes,
  isValidAssetPath,
  normalizeSlotId,
} from './r2Assets';
import { renderSvgCard } from './renderer';
import {
  buildCanonicalSignPayload,
  fetchTelegramAvatarDataUri,
  verifySignedCardRequest,
} from './security';

interface RenderedCard {
  bytes: Uint8Array<ArrayBuffer>;
  contentType: 'image/png' | 'image/jpeg';
  width: number;
  height: number;
  elapsedMs: number;
}

const inFlightRenders = new Map<string, Promise<RenderedCard>>();

function parseBoundedInt(raw: string | null, fallback: number, min = 0, max = 1_000_000): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function buildNormalizedCacheUrl(url: URL): string {
  const sp = new URLSearchParams();
  for (const [k, v] of url.searchParams.entries()) {
    if (k === 'sig' || k === 'exp') continue;
    sp.set(k, v);
  }
  const canonical = buildCanonicalSignPayload(url.pathname, sp);
  return `${url.origin}/__card_cache_v306${canonical}`;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const startMs = Date.now();
    const url = new URL(request.url);

    if (request.method === 'OPTIONS' && url.pathname.startsWith('/assets/')) {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
          'Access-Control-Max-Age': '86400',
        },
      });
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return Response.json(
        { ok: false, error: 'Method not allowed' },
        { status: 405, headers: { Allow: 'GET, HEAD' } }
      );
    }

    if (url.pathname === '/health' || url.pathname === '/') {
      return Response.json({
        ok: true,
        service: 'premium-academic-card-renderer',
        version: '30.6',
        formats: ['jpg', 'png'],
        singleflight: true,
        r2_backed: Boolean(env.THEMES_BUCKET),
        mix_match: true,
        configured: Boolean(env.CARD_RENDER_SECRET),
      });
    }

    // Public immutable edge-cached theme asset endpoint for Mini App & external previews
    if (url.pathname.startsWith('/assets/')) {
      const parts = url.pathname.split('/').filter(Boolean); // ['assets', themeId, file]
      if (parts.length !== 3 || !isValidAssetPath(parts[1], parts[2])) {
        return Response.json({ ok: false, error: 'Asset not found' }, { status: 404 });
      }
      const [, themeId, file] = parts;
      const assetVer = (url.searchParams.get('v') || '2').replace(/[^a-z0-9._-]/gi, '').slice(0, 16) || '2';
      const cache = caches.default;
      const assetCacheKey = new Request(`${url.origin}/__asset_v3/${assetVer}/${themeId}/${file}`, {
        method: 'GET',
      });
      const cachedAsset = await cache.match(assetCacheKey);
      if (cachedAsset) {
        const headers = new Headers(cachedAsset.headers);
        headers.set('X-Cache', 'HIT');
        if (request.method === 'HEAD') {
          return new Response(null, { status: 200, headers });
        }
        return new Response(cachedAsset.body, { status: 200, headers });
      }

      const asset = await getThemeAssetBytes(env.THEMES_BUCKET, themeId, file);
      if (!asset) {
        return Response.json({ ok: false, error: 'Asset not found' }, { status: 404 });
      }

      const headers = new Headers({
        'Content-Type': asset.contentType,
        'Content-Length': String(asset.bytes.byteLength),
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Access-Control-Allow-Origin': '*',
        'X-Content-Type-Options': 'nosniff',
        'X-Cache': 'MISS',
      });
      if (asset.etag) headers.set('ETag', asset.etag);

      const cacheResp = new Response(asset.bytes, { status: 200, headers });
      ctx.waitUntil(cache.put(assetCacheKey, cacheResp.clone()));
      if (request.method === 'HEAD') {
        return new Response(null, { status: 200, headers });
      }
      return new Response(asset.bytes, { status: 200, headers });
    }

    if (url.pathname !== '/card.png' && url.pathname !== '/card.jpg' && url.pathname !== '/card.jpeg') {
      return Response.json({ ok: false, error: 'Not found' }, { status: 404 });
    }

    const secret = env.CARD_RENDER_SECRET || '';
    if (!secret) {
      return Response.json({ ok: false, error: 'Card renderer secret not configured' }, { status: 503 });
    }

    const verification = await verifySignedCardRequest(url, secret);
    if (!verification.ok) {
      return Response.json(
        { ok: false, error: 'Forbidden', reason: verification.reason },
        { status: 403 }
      );
    }

    const format: 'png' | 'jpg' = url.pathname === '/card.png' ? 'png' : 'jpg';
    const cacheTtlSec = parseBoundedInt(env.CARD_CACHE_TTL_SEC || '86400', 86400, 60, 604800);
    const cache = caches.default;
    const normalizedUrl = buildNormalizedCacheUrl(url);
    const cacheKey = new Request(normalizedUrl, { method: 'GET' });

    const cached = await cache.match(cacheKey);
    if (cached) {
      const headers = new Headers(cached.headers);
      headers.set('X-Cache', 'HIT');
      headers.set('Accept-Ranges', 'none');
      if (request.method === 'HEAD') {
        return new Response(null, { status: cached.status, headers });
      }
      return new Response(cached.body, { status: cached.status, headers });
    }

    const sp = url.searchParams;
    const type = (sp.get('type') || 'room').trim().toLowerCase();
    const themeId = (sp.get('theme') || 'frost_glass').trim().toLowerCase();
    const slots = {
      avatarDeco: normalizeSlotId(sp.get('deco'), themeId),
      nameplate: normalizeSlotId(sp.get('np'), themeId),
      cardCrown: normalizeSlotId(sp.get('crown'), themeId),
      backdrop: normalizeSlotId(sp.get('bg'), themeId),
    };

    let flight = inFlightRenders.get(normalizedUrl);
    const singleflightHit = Boolean(flight);

    if (!flight) {
      flight = (async (): Promise<RenderedCard> => {
        const t0 = Date.now();
        const bundleLayers = await getMixMatchBundleLayerUris(env.THEMES_BUCKET, slots);
        let svg: string;

        if (type === 'friend') {
          const avatarDataUri = await fetchTelegramAvatarDataUri(sp.get('avatarUrl') || '');
          svg = buildFriendCardSvg({
            fromName: sp.get('fromName') || 'Player',
            username: sp.get('username') || '',
            rankTier: sp.get('rankTier') || 'Bronze',
            tokens: parseBoundedInt(sp.get('tokens'), 0),
            arcadeXp: parseBoundedInt(sp.get('xp'), 0),
            estimatedBand: Number(sp.get('band') || 0) || undefined,
            userSeed: sp.get('userSeed') || sp.get('fromName') || 'user',
            avatarDataUri,
            theme: themeId,
            frame: sp.get('frame') || 'clean_ring',
            bundleLayers,
            crownY: crownYForTheme(slots.cardCrown),
            crownPlacement: crownPlacementForTheme(slots.cardCrown),
          });
        } else {
          const [hostAvatarDataUri, opponentAvatarDataUri] = await Promise.all([
            fetchTelegramAvatarDataUri(sp.get('hostAvatarUrl') || ''),
            fetchTelegramAvatarDataUri(sp.get('opponentAvatarUrl') || ''),
          ]);
          const rulesLabel = sp.get('rules') || sp.get('skillLabel') || '2R · 1-by-1 · Classic';
          svg = buildRoomCardSvg({
            roomCode: sp.get('roomCode') || 'ROOM',
            gameTitle: sp.get('gameTitle') || 'VoxDuel',
            skillLabel: rulesLabel,
            hostName: sp.get('hostName') || 'Host Player',
            hostRank: sp.get('hostRank') || 'Bronze',
            hostTokens: parseBoundedInt(sp.get('hostTokens'), 0),
            hostBand: Number(sp.get('hostBand') || 0) || undefined,
            hostSeed: sp.get('hostSeed') || sp.get('hostName') || 'host',
            hostAvatarDataUri,
            opponentName: sp.get('opponentName') || '',
            opponentRank: sp.get('opponentRank') || '',
            opponentSeed: sp.get('opponentSeed') || sp.get('opponentName') || 'opp',
            opponentAvatarDataUri,
            rewardTokens: parseBoundedInt(sp.get('rewardTokens'), 30),
            theme: themeId,
            frame: sp.get('frame') || 'clean_ring',
            bundleLayers,
            crownY: crownYForTheme(slots.cardCrown),
            crownPlacement: crownPlacementForTheme(slots.cardCrown),
          });
        }

        const rendered = await renderSvgCard(svg, format);
        return {
          ...rendered,
          elapsedMs: Date.now() - t0,
        };
      })();

      inFlightRenders.set(normalizedUrl, flight);
      flight.finally(() => {
        inFlightRenders.delete(normalizedUrl);
      });
    }

    try {
      const rendered = await flight;
      const headers = new Headers({
        'Content-Type': rendered.contentType,
        'Content-Length': String(rendered.bytes.byteLength),
        'Accept-Ranges': 'none',
        'Cache-Control': `public, max-age=86400, s-maxage=${cacheTtlSec}, immutable`,
        'X-Content-Type-Options': 'nosniff',
        'X-Cache': 'MISS',
        'X-Singleflight': singleflightHit ? 'COALESCED' : 'LEADER',
        'X-Render-Time-Ms': String(Date.now() - startMs),
        'X-Card-Dimensions': `${rendered.width}x${rendered.height}`,
      });

      const cacheResponse = new Response(rendered.bytes, { status: 200, headers });
      ctx.waitUntil(cache.put(cacheKey, cacheResponse.clone()));

      if (request.method === 'HEAD') {
        return new Response(null, { status: 200, headers });
      }
      return new Response(rendered.bytes, { status: 200, headers });
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      console.error(
        JSON.stringify({
          message: 'card render failed',
          path: url.pathname,
          type,
          themeId,
          slots,
          error: errorMsg,
        })
      );
      return Response.json({ ok: false, error: 'Failed to render card' }, { status: 500 });
    }
  },
} satisfies ExportedHandler<Env>;
