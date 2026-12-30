// Premium Academic — Cloudflare Edge VoxDuel Gemini Audit Worker (Revision 32.1)
// - POST /audit-turn (multipart/form-data: binary audio + turn metadata)
// - Mandatory Telegram initData HMAC-SHA256 verification
// - Hard bounds: <= 256 KB audio, <= 12s duration, per-user rate cap
// - SHA-256 Edge Cache deduplication (identical retries cost 0 Gemini tokens)
// - Supports mode="audit" (<= 360 out tokens, audio-first + tr-first + ql/pw + density caps) and mode="shadow" (<= 80 out tokens)
import type { VoxAuditEnv } from './env';
import {
  DEFAULT_GEMINI_MODEL,
  buildAuditCacheKeyParts,
  buildDeterministicMatchSummary,
  runGeminiEchoAudit,
  runGeminiMatchSummary,
  runGeminiShadowArenaAudit,
  runGeminiShadowCheck,
  runGeminiTurnAudit,
  sanitizePromptField,
} from './gemini';
import {
  buildCustomPackCacheKey,
  buildDeterministicCustomPack,
  runGeminiCustomPack,
  sanitizeCustomIdea,
  type LadderMode as CustomPackLadder,
} from './customPack';
import {
  TTS_CACHE_TTL_SEC,
  TTS_MODEL,
  buildTtsCacheKey,
  sanitizeTtsQuestionText,
  synthesizeQuestionSpeech,
} from './tts';
import { containsUnsafeText } from './safety';
import echoClipsPrivateJson from './echoClipsPrivate.json';

interface PrivateEchoClipRecord {
  clipId: string;
  sentenceId: string;
  accent: string;
  level: number;
  durationSec: number;
  text: string;
  hardWords: string[];
  targetPhonemes: string[];
  topic: string;
}

const ECHO_PRIVATE_CLIPS = new Map<string, PrivateEchoClipRecord>(
  ((echoClipsPrivateJson as { clips?: PrivateEchoClipRecord[] }).clips || []).map((c) => [c.clipId, c])
);
import {
  DEFAULT_MAX_AUDIO_BYTES,
  DEFAULT_MAX_AUDIO_SEC,
  buildCorsHeaders,
  checkFreeAuditQuota,
  checkGeminiAudioBudget,
  checkPerUserRateLimit,
  isAllowedAudioMime,
  normalizeAudioMime,
  resolveAuditSigningSecret,
  resolveCorsOrigin,
  sha256Hex,
  validateAudioBounds,
  verifySignedAuditPass,
  verifyTelegramInitData,
  type SilentEngineTier,
} from './security';

const CACHE_TTL_SEC = 1800; // 30 min exact-retry dedup cache
const CUSTOM_PACK_CACHE_TTL_SEC = 86_400; // 24h reusable 6-round debate arc cache
const CUSTOM_PACK_UNSAFE_TTL_SEC = 3600; // 1h reject cache
const CUSTOM_PACK_COOLDOWN_MS = 10_000;
const CUSTOM_PACK_DAILY_CAP = 20;
const TTS_MISS_MINUTE_CAP = 20;
const TTS_MISS_DAILY_CAP = 120;

const customPackMissRateMap = new Map<string, { lastMissAt: number; dayKey: string; count: number }>();
const ttsMissRateMap = new Map<string, { dayKey: string; dayCount: number; windowStart: number; windowCount: number }>();

function checkTtsMissRate(userKey: string, nowMs = Date.now()): { ok: boolean; prev?: { dayKey: string; dayCount: number; windowStart: number; windowCount: number } } {
  const dayKey = new Date(nowMs).toISOString().slice(0, 10);
  if (ttsMissRateMap.size > 4000) {
    for (const [k, v] of ttsMissRateMap.entries()) {
      if (v.dayKey !== dayKey) ttsMissRateMap.delete(k);
    }
  }
  const prev = ttsMissRateMap.get(userKey);
  if (prev && prev.dayKey === dayKey) {
    const inWindow = nowMs - prev.windowStart < 60_000;
    const nextWindowStart = inWindow ? prev.windowStart : nowMs;
    const nextWindowCount = inWindow ? prev.windowCount + 1 : 1;
    if (nextWindowCount > TTS_MISS_MINUTE_CAP || prev.dayCount >= TTS_MISS_DAILY_CAP) {
      return { ok: false, prev };
    }
    ttsMissRateMap.set(userKey, {
      dayKey,
      dayCount: prev.dayCount + 1,
      windowStart: nextWindowStart,
      windowCount: nextWindowCount,
    });
    return { ok: true, prev };
  }
  ttsMissRateMap.set(userKey, { dayKey, dayCount: 1, windowStart: nowMs, windowCount: 1 });
  return { ok: true };
}

function checkCustomPackMissRate(userKey: string, nowMs = Date.now()): { ok: boolean; reason?: string } {
  const dayKey = new Date(nowMs).toISOString().slice(0, 10);
  if (customPackMissRateMap.size > 4000) {
    for (const [k, v] of customPackMissRateMap.entries()) {
      if (v.dayKey !== dayKey) customPackMissRateMap.delete(k);
    }
  }
  const prev = customPackMissRateMap.get(userKey);
  if (prev && prev.dayKey === dayKey) {
    if (nowMs - prev.lastMissAt < CUSTOM_PACK_COOLDOWN_MS) {
      return { ok: false, reason: 'Please wait a few seconds before creating another custom debate.' };
    }
    if (prev.count >= CUSTOM_PACK_DAILY_CAP) {
      return { ok: false, reason: 'Daily custom debate limit reached (20 new ideas/day).' };
    }
    customPackMissRateMap.set(userKey, { lastMissAt: nowMs, dayKey, count: prev.count + 1 });
    return { ok: true };
  }
  customPackMissRateMap.set(userKey, { lastMissAt: nowMs, dayKey, count: 1 });
  return { ok: true };
}

async function constantTimeSecretEqual(a: string, b: string): Promise<boolean> {
  if (!a || !b) return false;
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const va = new Uint8Array(ha);
  const vb = new Uint8Array(hb);
  let diff = va.length ^ vb.length;
  for (let i = 0; i < va.length; i += 1) diff |= va[i] ^ vb[i];
  return diff === 0;
}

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
          version: '42.0',
          whisperAi: Boolean(env.AI),
          ttsReady: Boolean(env.AI),
          tieredEngine: true,
          freeQuotaGuard: true,
          thinkingMode: 'minimal',
          audioFirst: true,
          telemetry: true,
          maxFxPairs: 6,
          topicsBank: 300,
          domainsCount: 10,
          ladderAware: true,
          ladderCaps: true,
          challengeCount: 20,
          model: env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
          configured: Boolean(env.GEMINI_API_KEY && env.TELEGRAM_BOT_TOKEN),
          maxAudioBytes: Number(env.MAX_AUDIO_BYTES || DEFAULT_MAX_AUDIO_BYTES),
          maxAudioSec: Number(env.MAX_AUDIO_SEC || DEFAULT_MAX_AUDIO_SEC),
        },
        200,
        corsHeaders
      );
    }

    // Match-End Tiny Text-Only Coach Summary (~150 tokens, ZERO audio)
    if (request.method === 'POST' && url.pathname === '/match-summary') {
      if (!env.GEMINI_API_KEY || !env.TELEGRAM_BOT_TOKEN) {
        return jsonWithCors({ ok: false, error: 'Audit worker secrets not configured' }, 503, corsHeaders);
      }
      const initData = request.headers.get('X-Telegram-Init-Data') || '';
      const auth = await verifyTelegramInitData(initData, env.TELEGRAM_BOT_TOKEN);
      if (!auth.ok || !auth.userId) {
        return jsonWithCors({ ok: false, error: 'Unauthorized', reason: auth.reason }, 401, corsHeaders);
      }
      if (!checkPerUserRateLimit(auth.userId)) {
        return jsonWithCors({ ok: false, error: 'Rate limit exceeded.' }, 429, corsHeaders);
      }
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return jsonWithCors({ ok: false, error: 'Invalid JSON body' }, 400, corsHeaders);
      }
      const gameId = String(body.gameId || 'echo-arena').slice(0, 24);
      const avgScore = Math.max(0, Math.min(100, Math.round(Number(body.avgScore || 0))));
      const weakestAxis = String(body.weakestAxis || '').slice(0, 24);
      const topErrorCategory = String(body.topErrorCategory || '').slice(0, 24);
      const roundsCount = Math.max(1, Math.min(6, Math.round(Number(body.roundsCount || 1))));
      const isSolo = body.isSolo === true || (body.isSolo !== false && roundsCount < 2);
      const missedWords = Array.isArray(body.missedWords)
        ? body.missedWords.map((w) => String(w || '').slice(0, 24)).filter(Boolean).slice(0, 6)
        : [];

      // Zero-token fast path for 1-round Solo sessions (v41.1)
      if (isSolo && roundsCount < 2) {
        const det = buildDeterministicMatchSummary({
          gameId,
          avgScore,
          weakestAxis,
          missedWords,
          topErrorCategory,
          roundsCount,
        });
        return jsonWithCors(
          { ok: true, summary: det.summary, drillTip: det.drillTip },
          200,
          corsHeaders,
          { 'X-Audit-Cache': 'DETERMINISTIC' }
        );
      }

      const digest = await sha256Hex([
        'match-summary-v41',
        gameId,
        String(avgScore),
        weakestAxis,
        topErrorCategory,
        String(roundsCount),
        missedWords.join(','),
      ]);
      const cache = caches.default;
      const cacheKey = new Request(`${url.origin}/__vox_audit_cache_v41/summary/${digest}`, { method: 'GET' });
      const cached = await cache.match(cacheKey);
      if (cached) {
        return new Response(await cached.text(), {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json', 'X-Audit-Cache': 'HIT' },
        });
      }

      const out = await runGeminiMatchSummary({
        apiKey: env.GEMINI_API_KEY,
        model: env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
        gameId,
        avgScore,
        weakestAxis,
        missedWords,
        topErrorCategory,
        roundsCount,
        isSolo,
      });
      const payload = JSON.stringify(out);
      ctx.waitUntil(
        cache.put(
          cacheKey,
          new Response(payload, {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${CACHE_TTL_SEC}` },
          })
        )
      );
      return new Response(payload, {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json', 'X-Audit-Cache': 'MISS' },
      });
    }

    // Studio Question Audio Endpoint (VoxDuel v2.7) — strict raw questionText ONLY, 24h Edge Cache
    if (request.method === 'POST' && url.pathname === '/tts-question') {
      const internalSecret = request.headers.get('X-Internal-Pack-Secret') || '';
      const initData = request.headers.get('X-Telegram-Init-Data') || '';
      const signingSecret = resolveAuditSigningSecret(env);
      let callerKey = '';
      if (internalSecret && signingSecret && (await constantTimeSecretEqual(internalSecret, signingSecret))) {
        callerKey = 'srv:tgcloud';
      } else if (initData && env.TELEGRAM_BOT_TOKEN) {
        const auth = await verifyTelegramInitData(initData, env.TELEGRAM_BOT_TOKEN);
        if (!auth.ok || !auth.userId) {
          return jsonWithCors({ ok: false, error: 'Unauthorized', reason: auth.reason }, 401, corsHeaders);
        }
        callerKey = `uid:${auth.userId}`;
      } else {
        return jsonWithCors({ ok: false, error: 'Unauthorized' }, 401, corsHeaders);
      }

      if (!env.AI) {
        return jsonWithCors(
          { ok: false, code: 'TTS_UNAVAILABLE', error: 'Clear voice unavailable' },
          503,
          corsHeaders
        );
      }

      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return jsonWithCors({ ok: false, error: 'Invalid JSON body' }, 400, corsHeaders);
      }

      // Require valid active-room auditPass for client calls (prevents off-game aura-2-en drain!)
      if (!callerKey.startsWith('srv:')) {
        const ttsRoomCode = String(body.roomCode || '').trim().slice(0, 32);
        const ttsRound = Math.max(1, Math.min(6, Math.round(Number(body.round || 1))));
        const passCheck = await verifySignedAuditPass({
          rawPass: typeof body.auditPass === 'string' ? body.auditPass : body.auditPass ? JSON.stringify(body.auditPass) : null,
          secret: signingSecret,
          expectedUserId: callerKey.replace(/^uid:/, ''),
          expectedRoomCode: ttsRoomCode || undefined,
          expectedRound: ttsRound,
          expectedGameId: 'vox-duel',
        });
        if (!passCheck.ok) {
          return jsonWithCors(
            { ok: false, code: 'ERR_AUTH', error: 'Active room pass required for clear voice.' },
            403,
            corsHeaders
          );
        }
      }

      // Privacy invariant: strictly read raw `text` only — ignore any rewrite/fix/correction fields
      const sanitized = sanitizeTtsQuestionText(body.text);
      if (!sanitized.ok) {
        return jsonWithCors(
          {
            ok: false,
            code: sanitized.reason === 'unsafe' ? 'ERR_UNSAFE' : 'ERR_BAD_REQ',
            error:
              sanitized.reason === 'too_long'
                ? 'Question exceeds 240 chars'
                : sanitized.reason === 'unsafe'
                ? 'Question blocked by safety check'
                : 'Missing question text',
          },
          400,
          corsHeaders
        );
      }

      const digest = await sha256Hex([buildTtsCacheKey(TTS_MODEL, sanitized.text)]);
      const cache = caches.default;
      const cacheReq = new Request(`${url.origin}/__vox_audit_cache_v42_7/tts-q/${digest}`, { method: 'GET' });
      const cached = await cache.match(cacheReq);
      if (cached) {
        const audioData = await cached.arrayBuffer();
        return new Response(audioData, {
          status: 200,
          headers: {
            ...corsHeaders,
            'Content-Type': 'audio/mpeg',
            'Cache-Control': `public, max-age=${TTS_CACHE_TTL_SEC}`,
            'X-Audio-Cache': 'HIT',
            'X-Audit-Ms': String(Date.now() - startedAt),
          },
        });
      }

      const rate = checkTtsMissRate(callerKey);
      if (!rate.ok) {
        return jsonWithCors({ ok: false, code: 'ERR_RATE', error: 'Voice rate limit reached' }, 429, corsHeaders);
      }

      try {
        const audioBytes = await synthesizeQuestionSpeech(env.AI, sanitized.text, TTS_MODEL);
        if (!audioBytes) {
          if (rate.prev) ttsMissRateMap.set(callerKey, rate.prev);
          else ttsMissRateMap.delete(callerKey);
          return jsonWithCors({ ok: false, code: 'TTS_FAILED', error: 'Clear voice unavailable' }, 503, corsHeaders);
        }
        const cacheCopy = new Response(audioBytes, {
          status: 200,
          headers: {
            'Content-Type': 'audio/mpeg',
            'Cache-Control': `public, max-age=${TTS_CACHE_TTL_SEC}`,
          },
        });
        ctx.waitUntil(cache.put(cacheReq, cacheCopy));
        return new Response(audioBytes, {
          status: 200,
          headers: {
            ...corsHeaders,
            'Content-Type': 'audio/mpeg',
            'Cache-Control': `public, max-age=${TTS_CACHE_TTL_SEC}`,
            'X-Audio-Cache': 'MISS',
            'X-Audit-Ms': String(Date.now() - startedAt),
          },
        });
      } catch (err) {
        if (rate.prev) ttsMissRateMap.set(callerKey, rate.prev);
        else ttsMissRateMap.delete(callerKey);
        console.log(JSON.stringify({ event: 'tts_error', detail: err instanceof Error ? err.message : 'failed' }));
        return jsonWithCors({ ok: false, code: 'TTS_FAILED', error: 'Clear voice unavailable' }, 503, corsHeaders);
      }
    }

    // Custom Debate Idea Pack (VoxDuel v2.3): 1 Gemini call -> 6 progressive angles, 24h Edge Cache
    if (request.method === 'POST' && url.pathname === '/custom-pack') {
      const internalSecret = request.headers.get('X-Internal-Pack-Secret') || '';
      const initData = request.headers.get('X-Telegram-Init-Data') || '';
      const signingSecret = resolveAuditSigningSecret(env);
      let callerKey = '';
      if (internalSecret && signingSecret && (await constantTimeSecretEqual(internalSecret, signingSecret))) {
        callerKey = 'srv:tgcloud';
      } else if (initData && env.TELEGRAM_BOT_TOKEN) {
        const auth = await verifyTelegramInitData(initData, env.TELEGRAM_BOT_TOKEN);
        if (!auth.ok || !auth.userId) {
          return jsonWithCors({ ok: false, error: 'Unauthorized', reason: auth.reason }, 401, corsHeaders);
        }
        callerKey = `uid:${auth.userId}`;
      } else {
        return jsonWithCors({ ok: false, error: 'Unauthorized' }, 401, corsHeaders);
      }

      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return jsonWithCors({ ok: false, error: 'Invalid JSON body' }, 400, corsHeaders);
      }

      const rawLadder = String(body.ladder || 'standard').trim().toLowerCase();
      const ladder: CustomPackLadder =
        rawLadder === 'relaxed' || rawLadder === 'pro' ? rawLadder : 'standard';
      const domainHint = sanitizePromptField(body.domainHint || '', 32) || undefined;
      const sanitized = sanitizeCustomIdea(body.idea);

      if (!sanitized.ok) {
        const guardOut = buildDeterministicCustomPack({ idea: String(body.idea || ''), ladder, domainHint });
        return jsonWithCors(guardOut as unknown as Record<string, unknown>, 200, corsHeaders, {
          'X-Custom-Pack-Cache': 'BYPASS',
        });
      }

      const cacheKeyRaw = buildCustomPackCacheKey(ladder, sanitized.norm);
      const digest = await sha256Hex([cacheKeyRaw]);
      const cache = caches.default;
      const cacheReq = new Request(`${url.origin}/__vox_audit_cache_v42_1/custom-pack/${digest}`, { method: 'GET' });
      const cached = await cache.match(cacheReq);
      if (cached) {
        return new Response(await cached.text(), {
          status: 200,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json',
            'X-Custom-Pack-Cache': 'HIT',
            'X-Audit-Ms': String(Date.now() - startedAt),
          },
        });
      }

      const rateUid = sanitizePromptField(body.userId || '', 24);
      const rateKey = rateUid ? `uid:${rateUid}` : callerKey;
      const prevRate = customPackMissRateMap.get(rateKey);
      const missLimit = checkCustomPackMissRate(rateKey);
      if (!missLimit.ok) {
        const fb = buildDeterministicCustomPack({ idea: sanitized.text, ladder, domainHint });
        return jsonWithCors(fb as unknown as Record<string, unknown>, 200, corsHeaders, {
          'X-Custom-Pack-Cache': 'BYPASS',
          'X-Custom-Pack-RateLimited': '1',
        });
      }

      const out = env.GEMINI_API_KEY
        ? await runGeminiCustomPack({
            apiKey: env.GEMINI_API_KEY,
            model: env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
            idea: sanitized.text,
            ladder,
            domainHint,
          })
        : buildDeterministicCustomPack({ idea: sanitized.text, ladder, domainHint });

      // Refund miss slot whenever Gemini did not succeed (fallback/guard must never eat daily quota)
      if (out.source !== 'gemini') {
        if (prevRate) customPackMissRateMap.set(rateKey, prevRate);
        else customPackMissRateMap.delete(rateKey);
      }

      const payload = JSON.stringify(out);
      if (out.source === 'gemini') {
        const ttl = out.safe ? CUSTOM_PACK_CACHE_TTL_SEC : CUSTOM_PACK_UNSAFE_TTL_SEC;
        ctx.waitUntil(
          cache.put(
            cacheReq,
            new Response(payload, {
              status: 200,
              headers: {
                'Content-Type': 'application/json',
                'Cache-Control': `public, max-age=${ttl}`,
              },
            })
          )
        );
      }

      console.log(
        JSON.stringify({
          event: 'custom_pack',
          caller: rateUid || callerKey,
          ladder,
          safe: out.safe,
          source: out.source,
          ms: Date.now() - startedAt,
        })
      );

      return new Response(payload, {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
          'X-Custom-Pack-Cache': 'MISS',
          'X-Audit-Ms': String(Date.now() - startedAt),
        },
      });
    }

    if (request.method !== 'POST' || url.pathname !== '/audit-turn') {
      return jsonWithCors({ ok: false, error: 'Not found' }, 404, corsHeaders);
    }

    if (!env.GEMINI_API_KEY || !env.TELEGRAM_BOT_TOKEN) {
      return jsonWithCors({ ok: false, error: 'Audit worker secrets not configured' }, 503, corsHeaders);
    }

    const initData = request.headers.get('X-Telegram-Init-Data') || '';
    const authStart = Date.now();
    const auth = await verifyTelegramInitData(initData, env.TELEGRAM_BOT_TOKEN);
    const authMs = Date.now() - authStart;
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

    const rawMode = String(form.get('mode') || 'audit').trim().toLowerCase();
    const mode =
      rawMode === 'shadow'
        ? 'shadow'
        : rawMode === 'shadow-arena'
        ? 'shadow-arena'
        : rawMode === 'echo'
        ? 'echo'
        : 'audit';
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

    const effectiveMaxSec = mode === 'shadow-arena' ? Math.max(maxSec, 14) : maxSec;
    const bounds = validateAudioBounds(audioBytes ? audioBytes.byteLength : 0, durationSec, maxBytes, effectiveMaxSec);
    if (!bounds.ok) {
      return jsonWithCors({ ok: false, error: bounds.reason || 'Audio out of bounds' }, bounds.status || 400, corsHeaders);
    }

    const roomCode = String(form.get('roomCode') || '').trim().slice(0, 32);
    const round = String(form.get('round') || '1').trim().slice(0, 8);
    const roundNum = Math.max(1, Math.min(6, Math.round(Number(round || 1))));
    const model = env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;

    // Zero-Trust Cryptographic Audit Pass Verification (NEVER trust any client-claimed tier!)
    const rawAuditPass = form.get('auditPass');
    const signingSecret = resolveAuditSigningSecret(env);
    const passCheck = await verifySignedAuditPass({
      rawPass: typeof rawAuditPass === 'string' ? rawAuditPass : null,
      secret: signingSecret,
      expectedUserId: auth.userId,
      expectedRoomCode: roomCode || undefined,
      expectedRound: roundNum,
      expectedGameId: mode === 'shadow-arena' ? 'echo-arena' : mode === 'audit' ? 'vox-duel' : undefined,
    });
    let engineTier: SilentEngineTier = passCheck.ok && passCheck.tier === 'gold' ? 'gold' : 'silver';
    // Emergency per-user Gemini Audio budget firewall (gracefully drops to silent Silver if tripped)
    if (engineTier === 'gold' && !checkGeminiAudioBudget(auth.userId)) {
      console.log(JSON.stringify({ event: 'gemini_audio_circuit_breaker', uid: auth.userId, roomCode }));
      engineTier = 'silver';
    }

    const verifiedUserId = auth.userId;
    const explicitSolo = String(form.get('isSolo') || '') === '1';
    const inferredSolo =
      explicitSolo ||
      (passCheck.ok ? (passCheck.allowedUsersCount ?? 0) <= 1 : !roomCode);
    const enforceFreeQuota = (): Response | null => {
      if (engineTier === 'gold') return null;
      const q = checkFreeAuditQuota(verifiedUserId, inferredSolo);
      if (q.ok) return null;
      console.log(
        JSON.stringify({
          event: 'free_audit_quota_hit',
          uid: verifiedUserId,
          roomCode,
          mode,
          isSolo: inferredSolo,
          reason: q.reason,
        })
      );
      return jsonWithCors(
        {
          ok: false,
          code: 'DAILY_FREE_LIMIT',
          error:
            q.reason === 'solo_daily_cap'
              ? 'Daily Solo practice limit reached (20 rounds/day). Play with a friend or try again tomorrow.'
              : 'Daily free practice limit reached. Try again later or unlock PRO for unlimited rounds.',
        },
        429,
        corsHeaders
      );
    };

    // EchoArena v2 hybrid grading (`shadow-arena`): server-side reference lookup in bundled clips-private.json
    // Words (35%) & Rhythm (15%) computed deterministically; Sounds (30%), Stress (20%) & wordTips from Gemini.
    if (mode === 'shadow-arena') {
      const clipId = String(form.get('clipId') || '').trim().slice(0, 32);
      const refClip = ECHO_PRIVATE_CLIPS.get(clipId);
      const voicedMs = Math.max(0, Number(form.get('voicedMs') || 0));
      const sawDeltaRaw = form.get('sawAnySampleDelta');
      const clientMeterReliable = sawDeltaRaw === null || String(sawDeltaRaw) !== '0';

      if (!refClip) {
        return jsonWithCors({ ok: false, error: 'Unknown clipId' }, 400, corsHeaders);
      }
      if (!audioBytes || audioBytes.byteLength < 1024 || (clientMeterReliable && voicedMs > 0 && voicedMs < 350)) {
        return jsonWithCors(
          {
            ok: true,
            mode: 'shadow-arena',
            clipId,
            axesGraded: false,
            tr: '',
            heardText: '',
            detectedLang: '',
            asrEngine: 'local-gate',
            rejectReason: 'no_speech',
            wa: 0,
            pc: 0,
            si: 0,
            rp: 0,
            overall: 0,
            pw: [],
            wordTips: [],
            nt: 'No clear speech detected — speak clearly after tapping Speak.',
            nonEnglish: false,
          },
          200,
          corsHeaders
        );
      }

      const digest = await sha256Hex(['shadow-arena-v41', engineTier, clipId, audioBytes]);
      const cache = caches.default;
      const cacheKey = new Request(`${url.origin}/__vox_audit_cache_v41/shadow-arena/${digest}`, { method: 'GET' });
      const cached = await cache.match(cacheKey);
      if (cached) {
        const body = await cached.text();
        return new Response(body, {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json', 'X-Audit-Cache': 'HIT', 'X-Audit-Ms': String(Date.now() - startedAt) },
        });
      }

      const quotaBlock = enforceFreeQuota();
      if (quotaBlock) return quotaBlock;

      const res = await runGeminiShadowArenaAudit({
        ai: env.AI,
        engineTier,
        apiKey: env.GEMINI_API_KEY,
        model,
        targetText: refClip.text,
        refDurationSec: refClip.durationSec,
        spokenDurationSec: durationSec,
        accent: refClip.accent,
        targetPhonemes: refClip.targetPhonemes.join(', '),
        audioBytes,
        audioMime,
      });

      if (!res.ok || !res.result) {
        console.log(JSON.stringify({ event: 'shadow_arena_error', clipId, status: res.status, code: res.code, detail: res.rawDetail }));
        return jsonWithCors(
          {
            ok: false,
            code: res.code || 'ERR_NET',
            error: res.error || 'Grading service temporarily unavailable.',
            referenceText: refClip.text,
          },
          res.status,
          corsHeaders
        );
      }

      // Telemetry logged strictly to Cloudflare server logs — NEVER exposed to the player UI!
      console.log(
        JSON.stringify({
          event: 'shadow_arena_ok',
          uid: auth.userId,
          roomCode,
          round: roundNum,
          clipId,
          enginePath: res.enginePath || 'silver_whisper',
          overall: res.result.overall,
          ms: Date.now() - startedAt,
        })
      );

      const payload = JSON.stringify({
        ok: true,
        mode: 'shadow-arena',
        clipId,
        referenceText: refClip.text,
        ...res.result,
      });
      const cacheResp = new Response(payload, {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${CACHE_TTL_SEC}` },
      });
      ctx.waitUntil(cache.put(cacheKey, cacheResp.clone()));

      return new Response(payload, {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json', 'X-Audit-Cache': 'MISS', 'X-Audit-Ms': String(Date.now() - startedAt) },
      });
    }

    // EchoArena 4-axis pronunciation micro-mode (<= 110 output tokens, audio-first)
    if (mode === 'echo') {
      const targetText = String(form.get('targetText') || '').trim().slice(0, 280);
      const refDurationSec = Math.max(0.8, Math.min(12, Number(form.get('refDurationSec') || 3.5)));
      const voicedMs = Math.max(0, Number(form.get('voicedMs') || 0));
      const accent = String(form.get('accent') || 'US').trim().slice(0, 8);
      const targetPhonemes = String(form.get('targetPhonemes') || '').trim().slice(0, 120);

      // 0-token anti-cheat: reject silence or short noise (< 400ms voiced)
      if (!targetText || !audioBytes || audioBytes.byteLength < 1024 || (voicedMs > 0 && voicedMs < 400)) {
        return jsonWithCors(
          { ok: true, mode: 'echo', tr: '[noise]', wa: 0, pc: 0, si: 0, rp: 0, pw: [], nt: 'Too quiet — speak clearly after the tone.', nonEnglish: false },
          200,
          corsHeaders
        );
      }

      const digest = await sha256Hex(['echo', targetText.toLowerCase(), accent, audioBytes]);
      const cache = caches.default;
      const cacheKey = new Request(`${url.origin}/__vox_audit_cache_v37/echo/${digest}`, { method: 'GET' });
      const cached = await cache.match(cacheKey);
      if (cached) {
        const body = await cached.text();
        return new Response(body, {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json', 'X-Audit-Cache': 'HIT', 'X-Audit-Ms': String(Date.now() - startedAt) },
        });
      }

      const echoQuotaBlock = enforceFreeQuota();
      if (echoQuotaBlock) return echoQuotaBlock;

      const echoResReal = await runGeminiEchoAudit({
        apiKey: env.GEMINI_API_KEY,
        model,
        targetText,
        refDurationSec,
        spokenDurationSec: durationSec,
        accent,
        targetPhonemes,
        audioBytes,
        audioMime,
      });

      if (!echoResReal.ok || !echoResReal.result) {
        console.log(JSON.stringify({ event: 'echo_error', status: echoResReal.status, code: echoResReal.code, detail: echoResReal.rawDetail }));
        return jsonWithCors(
          { ok: false, code: echoResReal.code || 'ERR_NET', error: echoResReal.error || 'Grading service temporarily unavailable.' },
          echoResReal.status,
          corsHeaders
        );
      }

      const payload = JSON.stringify({ ok: true, mode: 'echo', ...echoResReal.result });
      const cacheResp = new Response(payload, {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${CACHE_TTL_SEC}` },
      });
      ctx.waitUntil(cache.put(cacheKey, cacheResp.clone()));

      return new Response(payload, {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json', 'X-Audit-Cache': 'MISS', 'X-Audit-Ms': String(Date.now() - startedAt) },
      });
    }

    // Shadow Recovery micro-mode (<= 80 output tokens, audio-first)
    if (mode === 'shadow') {
      const targetText = String(form.get('targetText') || '').trim().slice(0, 280);
      if (!targetText || !audioBytes || audioBytes.byteLength < 1024) {
        return jsonWithCors({ ok: false, error: 'Missing targetText or clear audio clip' }, 400, corsHeaders);
      }

      const digest = await sha256Hex(['shadow', targetText.toLowerCase(), audioBytes]);
      const cache = caches.default;
      const cacheKey = new Request(`${url.origin}/__vox_audit_cache_v37/shadow/${digest}`, { method: 'GET' });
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

      const shadowQuotaBlock = enforceFreeQuota();
      if (shadowQuotaBlock) return shadowQuotaBlock;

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
    const topicTitle = sanitizePromptField(form.get('topicTitle'), 120);
    const rawLadder = String(form.get('roomLadder') || '').trim().toLowerCase();
    const roomLadder: 'relaxed' | 'standard' | 'pro' | undefined =
      rawLadder === 'relaxed' || rawLadder === 'standard' || rawLadder === 'pro' ? rawLadder : undefined;
    const topicDomain = sanitizePromptField(form.get('topicDomain'), 40) || undefined;
    const rawCefr = String(form.get('topicCefr') || '').trim().toUpperCase();
    const topicCefr = /^(A2|B1|B2|C1)$/.test(rawCefr) ? rawCefr : undefined;
    const topicAngle = sanitizePromptField(form.get('topicAngle'), 80) || undefined;
    const chResolvedWords = sanitizePromptField(form.get('chResolvedWords'), 64) || undefined;
    const writtenText = sanitizePromptField(form.get('writtenText'), 320);
    const questionContext = sanitizePromptField(form.get('questionContext'), 300);
    const rawQQ = String(form.get('questionQuality') || '').trim().toLowerCase();
    const questionQuality: 'valid' | 'weak' | 'backup' | undefined =
      rawQQ === 'weak' || rawQQ === 'backup' || rawQQ === 'valid' ? rawQQ : undefined;
    const wpm = Math.max(0, Math.min(350, Math.round(Number(form.get('wpm') || 0))));
    const activeSecRaw = form.get('activeSec');
    const longPausesRaw = form.get('longPauses');
    const pauseRatioRaw = form.get('pauseRatio');
    const avgDbfsRaw = form.get('avgDbfs');
    const activeSec =
      activeSecRaw !== null && activeSecRaw !== ''
        ? Math.max(0, Math.min(maxSec, Number(activeSecRaw) || 0))
        : undefined;
    const longPauses =
      longPausesRaw !== null && longPausesRaw !== ''
        ? Math.max(0, Math.min(10, Math.round(Number(longPausesRaw) || 0)))
        : undefined;
    const pauseRatio =
      pauseRatioRaw !== null && pauseRatioRaw !== ''
        ? Math.max(0, Math.min(1, Number(pauseRatioRaw) || 0))
        : undefined;
    const avgDbfs =
      avgDbfsRaw !== null && avgDbfsRaw !== ''
        ? Math.max(-65, Math.min(-3, Math.round(Number(avgDbfsRaw) || -65)))
        : undefined;

    if (!writtenText || !topicTitle) {
      return jsonWithCors({ ok: false, error: 'Missing writtenText or topicTitle' }, 400, corsHeaders);
    }

    // 0-token safety guard before cache/Whisper/Gemini (never waste quota on abusive text)
    if (containsUnsafeText(writtenText)) {
      return jsonWithCors(
        {
          ok: true,
          mode: 'audit',
          model,
          elapsedMs: Date.now() - startedAt,
          result: {
            sc: 10,
            wr: 10,
            sp: 0,
            tp: 0,
            qa: 0,
            vm: 0,
            ql: 1,
            pw: [],
            fx: [],
            up: '',
            tr: '',
            nt: 'Please keep questions and answers respectful.',
            nc: 'task',
            er: ['word_order'],
            fl: 0,
            cr: 'low_task',
            unsafe: true,
          },
        },
        200,
        corsHeaders,
        { 'X-Audit-Guard': 'UNSAFE' }
      );
    }

    const chId = String(form.get('chId') || '').trim().slice(0, 40);
    const chTitle = String(form.get('chTitle') || '').trim().slice(0, 60);
    const chTier = Math.max(1, Math.min(5, Math.round(Number(form.get('chTier') || 1))));
    const chRule = String(form.get('chRule') || '').trim().slice(0, 140);
    const chFailHint = String(form.get('chFailHint') || '').trim().slice(0, 120);
    const chVerifierRaw = String(form.get('chVerifier') || 'js').trim().toLowerCase();
    const chVerifier: 'js' | 'gemini' | 'hybrid' | 'score' =
      chVerifierRaw === 'gemini' || chVerifierRaw === 'hybrid' || chVerifierRaw === 'score'
        ? chVerifierRaw
        : 'js';
    const chLocalPass = String(form.get('chLocalPass') || '') === '1';
    const chCoinMult = Math.max(1.0, Math.min(1.75, Number(form.get('chCoinMult') || 1.0)));
    const challenge = chId
      ? {
          id: chId,
          title: chTitle,
          tier: chTier,
          rule: chRule,
          failHint: chFailHint,
          verifier: chVerifier,
          localPass: chLocalPass,
          coinMult: chCoinMult,
        }
      : null;

    const digest = await sha256Hex(
      buildAuditCacheKeyParts({
        engineTier,
        role,
        roomLadder,
        topicDomain,
        topicCefr,
        topicId,
        topicTitle,
        topicAngle,
        writtenText,
        questionContext,
        chId,
        chResolvedWords,
        chLocalPass,
        roomCode,
        round,
        audioBytes,
      })
    );
    const cache = caches.default;
    const cacheKey = new Request(`${url.origin}/__vox_audit_cache_v42_8/audit/${digest}`, { method: 'GET' });
    const cached = await cache.match(cacheKey);
    if (cached) {
      const body = await cached.text();
      const totalMs = Date.now() - startedAt;
      const serverTiming = `auth;dur=${authMs}, cache;desc="HIT", total;dur=${totalMs}`;
      const xTiming = JSON.stringify({ authMs, cache: 'HIT', whisperMs: 0, geminiMs: 0, totalMs });
      return new Response(body, {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
          'X-Audit-Cache': 'HIT',
          'X-Audit-Ms': String(totalMs),
          'Server-Timing': serverTiming,
          'X-Audit-Timing': xTiming,
        },
      });
    }

      const auditQuotaBlock = enforceFreeQuota();
      if (auditQuotaBlock) return auditQuotaBlock;

      const auditRes = await runGeminiTurnAudit({
      ai: env.AI,
      engineTier,
      apiKey: env.GEMINI_API_KEY,
      model,
      role,
      topicTitle,
      roomLadder,
      topicDomain,
      topicCefr,
      topicAngle,
      chResolvedWords,
      writtenText,
      questionContext,
      questionQuality,
      challenge,
      durationSec,
      wpm,
      activeSec,
      longPauses,
      pauseRatio,
      avgDbfs,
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
    const whisperMs = auditRes.timing?.whisperMs ?? 0;
    const geminiMs = auditRes.timing?.geminiMs ?? 0;
    const timingPath = auditRes.timing?.path || (engineTier === 'gold' ? 'gold_audio' : 'silver_whisper');
    const serverTiming = `auth;dur=${authMs}, cache;desc="MISS", whisper;dur=${whisperMs}, gemini;dur=${geminiMs}, total;dur=${elapsedMs}`;
    const xTiming = JSON.stringify({ authMs, cache: 'MISS', path: timingPath, whisperMs, geminiMs, totalMs: elapsedMs });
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
        path: timingPath,
        audioBytes: audioBytes ? audioBytes.byteLength : 0,
        sc: auditRes.result.sc,
        er: auditRes.result.er,
        whisperMs,
        geminiMs,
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
        'Server-Timing': serverTiming,
        'X-Audit-Timing': xTiming,
      },
    });
  },
};
