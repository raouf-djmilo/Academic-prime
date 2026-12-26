// Premium Academic — Cloudflare Edge VoxDuel Gemini Audit Worker (Revision 32.1)
// - POST /audit-turn (multipart/form-data: binary audio + turn metadata)
// - Mandatory Telegram initData HMAC-SHA256 verification
// - Hard bounds: <= 256 KB audio, <= 12s duration, per-user rate cap
// - SHA-256 Edge Cache deduplication (identical retries cost 0 Gemini tokens)
// - Supports mode="audit" (<= 360 out tokens, audio-first + tr-first + ql/pw + density caps) and mode="shadow" (<= 80 out tokens)
import type { VoxAuditEnv } from './env';
import { DEFAULT_GEMINI_MODEL, runGeminiShadowCheck, runGeminiTurnAudit } from './gemini';
import {
  DEFAULT_MAX_AUDIO_BYTES,
  DEFAULT_MAX_AUDIO_SEC,
  buildCorsHeaders,
  checkPerUserRateLimit,
  isAllowedAudioMime,
  normalizeAudioMime,
  resolveCorsOrigin,
  sha256Hex,
  validateAudioBounds,
  verifyTelegramInitData,
} from './security';

const CACHE_TTL_SEC = 1800; // 30 min exact-retry dedup cache

function jsonWithCors(
  payload: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string>,
  extraHeaders?: Record<string, string>
): Response {
  return Response.json(payload, {
    status,
    headers: {
      ...corsHeaders,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(extraHeaders || {}),
    },
  });
}

export default {
  async fetch(request: Request, env: VoxAuditEnv, ctx: ExecutionContext): Promise<Response> {
    const startedAt = Date.now();
    const url = new URL(request.url);
    const allowedOrigin = resolveCorsOrigin(request.headers.get('Origin'), env.ALLOWED_ORIGINS);
    const corsHeaders = buildCorsHeaders(allowedOrigin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method === 'GET' && (url.pathname === '/health' || url.pathname === '/')) {
      return jsonWithCors(
        {
          ok: true,
          service: 'premium-academic-vox-audit',
          version: '32.1',
          thinkingMode: 'minimal',
          audioFirst: true,
          maxFxPairs: 6,
          model: env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
          configured: Boolean(env.GEMINI_API_KEY && env.TELEGRAM_BOT_TOKEN),
          maxAudioBytes: Number(env.MAX_AUDIO_BYTES || DEFAULT_MAX_AUDIO_BYTES),
          maxAudioSec: Number(env.MAX_AUDIO_SEC || DEFAULT_MAX_AUDIO_SEC),
        },
        200,
        corsHeaders
      );
    }

    if (request.method !== 'POST' || url.pathname !== '/audit-turn') {
      return jsonWithCors({ ok: false, error: 'Not found' }, 404, corsHeaders);
    }

    if (!env.GEMINI_API_KEY || !env.TELEGRAM_BOT_TOKEN) {
      return jsonWithCors({ ok: false, error: 'Audit worker secrets not configured' }, 503, corsHeaders);
    }

    const initData = request.headers.get('X-Telegram-Init-Data') || '';
    const auth = await verifyTelegramInitData(initData, env.TELEGRAM_BOT_TOKEN);
    if (!auth.ok || !auth.userId) {
      console.log(JSON.stringify({ event: 'auth_rejected', reason: auth.reason }));
      return jsonWithCors({ ok: false, error: 'Unauthorized', reason: auth.reason }, 401, corsHeaders);
    }

    if (!checkPerUserRateLimit(auth.userId)) {
      return jsonWithCors({ ok: false, error: 'Rate limit exceeded. Wait a moment.' }, 429, corsHeaders);
    }

    const contentType = request.headers.get('Content-Type') || '';
    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      return jsonWithCors({ ok: false, error: 'Expected multipart/form-data' }, 400, corsHeaders);
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return jsonWithCors({ ok: false, error: 'Invalid multipart body' }, 400, corsHeaders);
    }

    const maxBytes = Number(env.MAX_AUDIO_BYTES || DEFAULT_MAX_AUDIO_BYTES) || DEFAULT_MAX_AUDIO_BYTES;
    const maxSec = Number(env.MAX_AUDIO_SEC || DEFAULT_MAX_AUDIO_SEC) || DEFAULT_MAX_AUDIO_SEC;

    const mode = String(form.get('mode') || 'audit').trim().toLowerCase() === 'shadow' ? 'shadow' : 'audit';
    const durationSec = Math.max(0, Number(form.get('durationSec') || 0));

    let audioBytes: Uint8Array | null = null;
    let audioMime = 'audio/webm';
    const audioField = form.get('audio');
    if (audioField && typeof audioField !== 'string') {
      const file = audioField as File;
      if (file.size > maxBytes) {
        return jsonWithCors({ ok: false, error: `Audio exceeds ${maxBytes} bytes limit` }, 413, corsHeaders);
      }
      if (file.type && !isAllowedAudioMime(file.type)) {
        return jsonWithCors({ ok: false, error: 'Unsupported audio MIME type' }, 400, corsHeaders);
      }
      if (file.size > 0) {
        const buf = await file.arrayBuffer();
        audioBytes = new Uint8Array(buf);
        audioMime = normalizeAudioMime(file.type || String(form.get('audioMime') || 'audio/webm'));
      }
    }

    const bounds = validateAudioBounds(audioBytes ? audioBytes.byteLength : 0, durationSec, maxBytes, maxSec);
    if (!bounds.ok) {
      return jsonWithCors({ ok: false, error: bounds.reason || 'Audio out of bounds' }, bounds.status || 400, corsHeaders);
    }

    const roomCode = String(form.get('roomCode') || '').trim().slice(0, 32);
    const round = String(form.get('round') || '1').trim().slice(0, 8);
    const model = env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;

    // Shadow Recovery micro-mode (<= 80 output tokens, audio-first)
    if (mode === 'shadow') {
      const targetText = String(form.get('targetText') || '').trim().slice(0, 280);
      if (!targetText || !audioBytes || audioBytes.byteLength < 1024) {
        return jsonWithCors({ ok: false, error: 'Missing targetText or clear audio clip' }, 400, corsHeaders);
      }

      const digest = await sha256Hex(['shadow', targetText.toLowerCase(), audioBytes]);
      const cache = caches.default;
      const cacheKey = new Request(`${url.origin}/__vox_audit_cache_v32_1/shadow/${digest}`, { method: 'GET' });
      const cached = await cache.match(cacheKey);
      if (cached) {
        const body = await cached.text();
        return new Response(body, {
          status: 200,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json',
            'X-Audit-Cache': 'HIT',
            'X-Audit-Ms': String(Date.now() - startedAt),
          },
        });
      }

      const shadowRes = await runGeminiShadowCheck({
        apiKey: env.GEMINI_API_KEY,
        model,
        targetText,
        audioBytes,
        audioMime,
      });

      if (!shadowRes.ok || !shadowRes.result) {
        console.log(JSON.stringify({ event: 'shadow_error', status: shadowRes.status, code: shadowRes.code, detail: shadowRes.rawDetail }));
        return jsonWithCors(
          {
            ok: false,
            code: shadowRes.code || 'ERR_NET',
            error: shadowRes.error || 'Grading service temporarily unavailable — tap Retry.',
          },
          shadowRes.status,
          corsHeaders
        );
      }

      const payload = JSON.stringify({
        ok: true,
        mode: 'shadow',
        match: shadowRes.result.match,
        passed: shadowRes.result.ok,
        tr: shadowRes.result.tr,
      });
      const cacheResp = new Response(payload, {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': `public, max-age=${CACHE_TTL_SEC}`,
        },
      });
      ctx.waitUntil(cache.put(cacheKey, cacheResp.clone()));

      console.log(
        JSON.stringify({
          event: 'shadow_ok',
          uid: auth.userId,
          roomCode,
          round,
          audioBytes: audioBytes.byteLength,
          match: shadowRes.result.match,
          ms: Date.now() - startedAt,
        })
      );

      return new Response(payload, {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
          'X-Audit-Cache': 'MISS',
          'X-Audit-Ms': String(Date.now() - startedAt),
        },
      });
    }

    // Standard turn audit mode (<= 360 output tokens, deterministic overall & density caps)
    const role = String(form.get('role') || 'asker').trim().toLowerCase() === 'answerer' ? 'answerer' : 'asker';
    const topicId = String(form.get('topicId') || '').trim().slice(0, 80);
    const topicTitle = String(form.get('topicTitle') || '').trim().slice(0, 120);
    const writtenText = String(form.get('writtenText') || '').trim().slice(0, 320);
    const questionContext = String(form.get('questionContext') || '').trim().slice(0, 320);
    const wpm = Math.max(0, Math.min(350, Math.round(Number(form.get('wpm') || 0))));

    if (!writtenText || !topicTitle) {
      return jsonWithCors({ ok: false, error: 'Missing writtenText or topicTitle' }, 400, corsHeaders);
    }

    const digest = await sha256Hex([
      'audit',
      role,
      topicId || topicTitle.toLowerCase(),
      writtenText.toLowerCase(),
      questionContext.toLowerCase(),
      roomCode,
      round,
      audioBytes || new Uint8Array(0),
    ]);
    const cache = caches.default;
    const cacheKey = new Request(`${url.origin}/__vox_audit_cache_v32_1/audit/${digest}`, { method: 'GET' });
    const cached = await cache.match(cacheKey);
    if (cached) {
      const body = await cached.text();
      return new Response(body, {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
          'X-Audit-Cache': 'HIT',
          'X-Audit-Ms': String(Date.now() - startedAt),
        },
      });
    }

    const auditRes = await runGeminiTurnAudit({
      apiKey: env.GEMINI_API_KEY,
      model,
      role,
      topicTitle,
      writtenText,
      questionContext,
      durationSec,
      wpm,
      audioBytes,
      audioMime,
    });

    if (!auditRes.ok || !auditRes.result) {
      console.log(JSON.stringify({ event: 'audit_error', status: auditRes.status, code: auditRes.code, detail: auditRes.rawDetail, role }));
      return jsonWithCors(
        {
          ok: false,
          code: auditRes.code || 'ERR_NET',
          error: auditRes.error || 'Grading service temporarily unavailable — tap Retry.',
        },
        auditRes.status,
        corsHeaders
      );
    }

    const elapsedMs = Date.now() - startedAt;
    const payload = JSON.stringify({
      ok: true,
      mode: 'audit',
      model,
      elapsedMs,
      result: auditRes.result,
    });
    const cacheResp = new Response(payload, {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': `public, max-age=${CACHE_TTL_SEC}`,
      },
    });
    ctx.waitUntil(cache.put(cacheKey, cacheResp.clone()));

    console.log(
      JSON.stringify({
        event: 'audit_ok',
        uid: auth.userId,
        roomCode,
        round,
        role,
        audioBytes: audioBytes ? audioBytes.byteLength : 0,
        sc: auditRes.result.sc,
        er: auditRes.result.er,
        ms: elapsedMs,
      })
    );

    return new Response(payload, {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json',
        'X-Audit-Cache': 'MISS',
        'X-Audit-Ms': String(elapsedMs),
      },
    });
  },
};
