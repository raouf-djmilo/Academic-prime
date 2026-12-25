// Premium Academic — Cloudflare Edge Card Renderer Worker (@resvg/resvg-wasm)
// Endpoints:
//   GET /health   -> service health check
//   GET /card.png -> HMAC-signed 800x420 PNG card (Bot DM sendPhoto)
//   GET /card.jpg -> HMAC-signed 800x420 JPEG card (Telegram InlineQueryResultPhoto & savePreparedInlineMessage)
import { getBundleLayerUris } from './bundleAssets';
import { buildFriendCardSvg, buildRoomCardSvg } from './cardSvg';
import { renderSvgCard } from './renderer';
import { fetchTelegramAvatarDataUri, verifySignedCardRequest } from './security';

function parseBoundedInt(raw: string | null, fallback: number, min = 0, max = 1_000_000): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const startMs = Date.now();
    const url = new URL(request.url);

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
        formats: ['png', 'jpg'],
        configured: Boolean(env.CARD_RENDER_SECRET),
      });
    }

    if (url.pathname !== '/card.png' && url.pathname !== '/card.jpg' && url.pathname !== '/card.jpeg') {
      return Response.json({ ok: false, error: 'Not found' }, { status: 404 });
    }

    const secret = env.CARD_RENDER_SECRET || '';
    if (!secret) {
      console.error(JSON.stringify({ message: 'missing CARD_RENDER_SECRET', path: url.pathname }));
      return Response.json({ ok: false, error: 'Card renderer secret not configured' }, { status: 503 });
    }

    const verification = await verifySignedCardRequest(url, secret);
    if (!verification.ok) {
      console.warn(
        JSON.stringify({
          message: 'rejected card request',
          reason: verification.reason,
          path: url.pathname,
        })
      );
      return Response.json(
        { ok: false, error: 'Forbidden', reason: verification.reason },
        { status: 403 }
      );
    }

    const format: 'png' | 'jpg' = url.pathname === '/card.png' ? 'png' : 'jpg';
    const cacheTtlSec = parseBoundedInt(env.CARD_CACHE_TTL_SEC || '86400', 86400, 60, 604800);
    const cache = caches.default;
    const cacheKey = new Request(url.toString(), { method: 'GET' });

    const cached = await cache.match(cacheKey);
    if (cached) {
      if (request.method === 'HEAD') {
        return new Response(null, { status: cached.status, headers: cached.headers });
      }
      return cached;
    }

    try {
      const sp = url.searchParams;
      const type = (sp.get('type') || 'room').trim().toLowerCase();
      let svg: string;

      if (type === 'friend') {
        const themeId = sp.get('theme') || 'frost_glass';
        const avatarDataUri = await fetchTelegramAvatarDataUri(sp.get('avatarUrl') || '');
        svg = buildFriendCardSvg({
          fromName: sp.get('fromName') || 'Player',
          username: sp.get('username') || '',
          rankTier: sp.get('rankTier') || 'Bronze',
          tokens: parseBoundedInt(sp.get('tokens'), 0),
          userSeed: sp.get('userSeed') || sp.get('fromName') || 'user',
          avatarDataUri,
          theme: themeId,
          frame: sp.get('frame') || 'clean_ring',
          bundleLayers: getBundleLayerUris(themeId),
        });
      } else {
        const themeId = sp.get('theme') || 'frost_glass';
        const [hostAvatarDataUri, opponentAvatarDataUri] = await Promise.all([
          fetchTelegramAvatarDataUri(sp.get('hostAvatarUrl') || ''),
          fetchTelegramAvatarDataUri(sp.get('opponentAvatarUrl') || ''),
        ]);
        svg = buildRoomCardSvg({
          roomCode: sp.get('roomCode') || 'ROOM',
          gameTitle: sp.get('gameTitle') || 'VoxDuel',
          skillLabel: sp.get('skillLabel') || 'Live Voice · 500 Topics',
          hostName: sp.get('hostName') || 'Host Player',
          hostRank: sp.get('hostRank') || 'Bronze',
          hostTokens: parseBoundedInt(sp.get('hostTokens'), 0),
          hostSeed: sp.get('hostSeed') || sp.get('hostName') || 'host',
          hostAvatarDataUri,
          opponentName: sp.get('opponentName') || '',
          opponentRank: sp.get('opponentRank') || '',
          opponentSeed: sp.get('opponentSeed') || sp.get('opponentName') || 'opp',
          opponentAvatarDataUri,
          rewardTokens: parseBoundedInt(sp.get('rewardTokens'), 30),
          theme: themeId,
          frame: sp.get('frame') || 'clean_ring',
          bundleLayers: getBundleLayerUris(themeId),
        });
      }

      const rendered = await renderSvgCard(svg, format);
      const elapsedMs = Date.now() - startMs;
      const headers = new Headers({
        'Content-Type': rendered.contentType,
        'Content-Length': String(rendered.bytes.byteLength),
        'Cache-Control': `public, max-age=3600, s-maxage=${cacheTtlSec}, immutable`,
        'X-Content-Type-Options': 'nosniff',
        'X-Render-Time-Ms': String(elapsedMs),
        'X-Card-Dimensions': `${rendered.width}x${rendered.height}`,
      });

      const response = new Response(request.method === 'HEAD' ? null : rendered.bytes, {
        status: 200,
        headers,
      });

      if (request.method === 'GET') {
        ctx.waitUntil(cache.put(cacheKey, response.clone()));
      }

      console.log(
        JSON.stringify({
          message: 'card rendered',
          type,
          format,
          bytes: rendered.bytes.byteLength,
          elapsedMs,
        })
      );

      return response;
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      console.error(
        JSON.stringify({
          message: 'card render failed',
          path: url.pathname,
          error: errorMsg,
        })
      );
      return Response.json({ ok: false, error: 'Failed to render card' }, { status: 500 });
    }
  },
} satisfies ExportedHandler<Env>;
