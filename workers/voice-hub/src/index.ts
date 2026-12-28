// Cloudflare Worker + Durable Objects Scalable Voice Signaling Hub (Revision 39)
// - 1 Room = 1 isolated Durable Object (scales horizontally to thousands of concurrent rooms)
// - WebSocket Hibernation API (0 CPU / ~\$0 wall-clock cost during silent long-running sessions!)
// - Zero SQLite polling or writes for ICE/SDP signaling
// - Optional Cloudflare Realtime TURN ephemeral credential minting (keeps secrets server-side)
import { DurableObject } from 'cloudflare:workers';
import { AdLedgerDO, constantTimeEqual, derivePostbackTxId, resolveAdInternalSecret } from './adLedger';
import { EchoRoomDO } from './echoRoom';
import {
  buildCorsHeaders,
  buildStunServers,
  hasTurnEntry,
  normalizeRoomCode,
  normalizeUserId,
  resolveCorsOrigin,
  verifyTelegramInitData,
  type IceServerEntry,
} from './security';

export { AdLedgerDO, EchoRoomDO };

export interface Env {
  VOICE_ROOM: DurableObjectNamespace<VoiceRoomDO>;
  ECHO_ROOM: DurableObjectNamespace<EchoRoomDO>;
  AD_LEDGER: DurableObjectNamespace<AdLedgerDO>;
  ALLOWED_ORIGINS?: string;
  STUN_URLS?: string;
  MAX_ROOM_SOCKETS?: string;
  ROOM_IDLE_ALARM_MS?: string;
  TELEGRAM_BOT_TOKEN?: string;
  ECHO_SETTLE_SECRET?: string;
  AUDIT_SIGNING_SECRET?: string;
  ADSGRAM_POSTBACK_SECRET?: string;
  MONETAG_POSTBACK_SECRET?: string;
  AD_POSTBACK_SECRET?: string;
  AD_INTERNAL_SECRET?: string;
  ADS_TEST_MODE?: string;
  CF_TURN_KEY_ID?: string;
  CF_TURN_API_TOKEN?: string;
  TURN_URL?: string;
  TURN_USERNAME?: string;
  TURN_CREDENTIAL?: string;
}

const ALLOWED_SIGNALS = new Set(['ready', 'offer', 'answer', 'ice', 'leave']);
const MAX_MESSAGE_BYTES = 16_384;
const EMPTY_ROOM_CLEANUP_MS = 60_000;
const MAX_BUFFERED_SIGNALS = 40;
const BUFFER_TTL_MS = 60_000;

interface BufferedSignal {
  payload: string;
  senderUserId: string;
  expiresAt: number;
}

const ALARM_REFRESH_THROTTLE_MS = 120_000;

interface SocketMeta {
  uid: string;
  roomCode: string;
  joinedAt: number;
}

// Per-isolate ephemeral TURN cache (1h TTL keeps Cloudflare Realtime API calls tiny)
let cachedTurn: {
  expiresAt: number;
  iceServers: IceServerEntry[];
  hasTurn: boolean;
  turnError?: string;
} | null = null;

async function resolveIceServers(
  env: Env
): Promise<{ iceServers: IceServerEntry[]; hasTurn: boolean; turnError?: string }> {
  const now = Date.now();
  if (cachedTurn && cachedTurn.expiresAt > now) {
    return {
      iceServers: cachedTurn.iceServers,
      hasTurn: cachedTurn.hasTurn,
      turnError: cachedTurn.turnError,
    };
  }

  const stunServers = buildStunServers(env.STUN_URLS);

  // 1) Preferred: Cloudflare Realtime TURN ephemeral 24h credentials
  if (env.CF_TURN_KEY_ID && env.CF_TURN_API_TOKEN) {
    const keyId = env.CF_TURN_KEY_ID.trim();
    const apiToken = env.CF_TURN_API_TOKEN.trim();
    try {
      const resp = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(
          keyId
        )}/credentials/generate-ice-servers`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ttl: 86_400 }),
        }
      );
      if (resp.ok) {
        const json = (await resp.json()) as { iceServers?: IceServerEntry | IceServerEntry[] };
        const rawList = Array.isArray(json.iceServers)
          ? json.iceServers
          : json.iceServers
          ? [json.iceServers]
          : [];
        const merged = [...stunServers, ...rawList];
        const hasTurn = hasTurnEntry(merged);
        cachedTurn = { expiresAt: now + 3_600_000, iceServers: merged, hasTurn };
        return { iceServers: merged, hasTurn };
      }
      const errBody = await resp.text().catch(() => '');
      const turnError = `cf_turn_http_${resp.status}:${errBody.slice(0, 120)}`;
      console.log(JSON.stringify({ event: 'turn_mint_failed', status: resp.status, keyLen: keyId.length, body: errBody.slice(0, 200) }));
      cachedTurn = { expiresAt: now + 30_000, iceServers: stunServers, hasTurn: false, turnError };
      return { iceServers: stunServers, hasTurn: false, turnError };
    } catch (err) {
      const turnError = `cf_turn_exc:${err instanceof Error ? err.message : 'unknown'}`;
      console.log(JSON.stringify({ event: 'turn_mint_error', message: turnError }));
      cachedTurn = { expiresAt: now + 15_000, iceServers: stunServers, hasTurn: false, turnError };
      return { iceServers: stunServers, hasTurn: false, turnError };
    }
  }

  // 2) Fallback: Static TURN_* secrets if configured
  if (env.TURN_URL && env.TURN_URL.trim()) {
    const urls = env.TURN_URL.split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length > 0) {
      const entry: IceServerEntry = { urls };
      if (env.TURN_USERNAME) entry.username = env.TURN_USERNAME.trim();
      if (env.TURN_CREDENTIAL) entry.credential = env.TURN_CREDENTIAL.trim();
      const merged = [...stunServers, entry];
      const hasTurn = hasTurnEntry(merged);
      cachedTurn = { expiresAt: now + 300_000, iceServers: merged, hasTurn };
      return { iceServers: merged, hasTurn };
    }
  }

  // 3) Free STUN-only fallback
  return { iceServers: stunServers, hasTurn: false };
}

export class VoiceRoomDO extends DurableObject<Env> {
  private lastAlarmRefreshAt = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  private getIdleAlarmMs(): number {
    const parsed = Number(this.env.ROOM_IDLE_ALARM_MS || 1_800_000);
    return Number.isFinite(parsed) && parsed >= 60_000 ? parsed : 1_800_000;
  }

  private getMaxSockets(): number {
    const parsed = Number(this.env.MAX_ROOM_SOCKETS || 8);
    return Number.isFinite(parsed) && parsed >= 2 ? Math.min(32, parsed) : 8;
  }

  private safeSend(ws: WebSocket, obj: Record<string, unknown>): void {
    try {
      ws.send(JSON.stringify(obj));
    } catch {
      // socket likely closing
    }
  }

  private getSocketMeta(ws: WebSocket): SocketMeta | null {
    try {
      const raw = ws.deserializeAttachment() as SocketMeta | null;
      if (raw && typeof raw.uid === 'string') return raw;
    } catch {
      // ignore
    }
    return null;
  }

  private async maybeRefreshAlarm(force = false): Promise<void> {
    const now = Date.now();
    if (!force && now - this.lastAlarmRefreshAt < ALARM_REFRESH_THROTTLE_MS) return;
    this.lastAlarmRefreshAt = now;
    await this.ctx.storage.setAlarm(now + this.getIdleAlarmMs());
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket Upgrade', { status: 426 });
    }

    const url = new URL(request.url);
    const roomCode = normalizeRoomCode(url.searchParams.get('room'));
    const uid = normalizeUserId(url.searchParams.get('uid'));
    if (!roomCode || !uid) {
      return new Response('Missing room or uid', { status: 400 });
    }

    // Close any stale duplicate socket for the same user so reconnects are instant
    const existingForUid = this.ctx.getWebSockets(uid);
    for (const oldWs of existingForUid) {
      try {
        oldWs.close(1000, 'replaced');
      } catch {
        // ignore
      }
    }

    const activeSockets = this.ctx.getWebSockets();
    if (activeSockets.length >= this.getMaxSockets()) {
      return new Response('Room socket capacity reached', { status: 429 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    const now = Date.now();
    const meta: SocketMeta = { uid, roomCode, joinedAt: now };
    this.ctx.acceptWebSocket(server, [uid]);
    server.serializeAttachment(meta);

    // Build peer snapshot from active hibernated WebSockets
    const otherPeers: string[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === server) continue;
      const peerMeta = this.getSocketMeta(ws);
      if (peerMeta && peerMeta.uid !== uid) {
        if (!otherPeers.includes(peerMeta.uid)) otherPeers.push(peerMeta.uid);
        this.safeSend(ws, { t: 'peer_joined', uid, roomCode, serverTime: now });
      }
    }

    this.safeSend(server, {
      t: 'peers',
      self: uid,
      roomCode,
      peers: otherPeers,
      serverTime: now,
    });

    // Deliver any offer/answer/ICE buffered while this user was connecting or reconnecting!
    const bufKey = `buf:${uid}`;
    const buffered = ((await this.ctx.storage.get<BufferedSignal[]>(bufKey)) || []).filter(
      (b) => b.expiresAt > now && b.senderUserId !== uid
    );
    if (buffered.length > 0) {
      for (const item of buffered) {
        try {
          server.send(item.payload);
        } catch {
          // ignore
        }
      }
      await this.ctx.storage.delete(bufKey);
    }

    console.log(
      JSON.stringify({
        event: 'ws_join',
        roomCode,
        uid,
        otherPeersCount: otherPeers.length,
        flushedBuffered: buffered.length,
      })
    );

    await this.maybeRefreshAlarm(true);

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return;
    if (message.length > MAX_MESSAGE_BYTES) {
      this.safeSend(ws, { t: 'error', error: 'payload_too_large' });
      return;
    }

    const meta = this.getSocketMeta(ws);
    if (!meta) return;

    let pkt: Record<string, unknown>;
    try {
      pkt = JSON.parse(message) as Record<string, unknown>;
    } catch {
      return;
    }
    if (!pkt || typeof pkt !== 'object') return;

    const now = Date.now();

    // Lightweight keepalive ping (refreshes room idle alarm sparingly)
    if (pkt.t === 'ping') {
      this.safeSend(ws, { t: 'pong', ts: now });
      await this.maybeRefreshAlarm(false);
      return;
    }

    // Room control fanout (e.g. instant ready / rematch / lobby nudge without SQLite polling)
    if (pkt.t === 'room_event') {
      const eventPayload = JSON.stringify({
        t: 'room_event',
        roomCode: meta.roomCode,
        senderUserId: meta.uid,
        event: String(pkt.event || '').slice(0, 48),
        data: pkt.data && typeof pkt.data === 'object' ? pkt.data : {},
        createdAt: now,
      });
      for (const peerWs of this.ctx.getWebSockets()) {
        if (peerWs === ws) continue;
        try {
          peerWs.send(eventPayload);
        } catch {
          // ignore
        }
      }
      await this.maybeRefreshAlarm(false);
      return;
    }

    // WebRTC signaling relay: ready | offer | answer | ice | leave
    const signalType = String(pkt.signalType || '').trim();
    if (!ALLOWED_SIGNALS.has(signalType)) return;

    const targetUserId = normalizeUserId(String(pkt.targetUserId || ''));
    const data = pkt.data && typeof pkt.data === 'object' ? pkt.data : {};
    const out = JSON.stringify({
      t: 'signal',
      roomCode: meta.roomCode,
      senderUserId: meta.uid,
      targetUserId,
      signalType,
      data,
      createdAt: now,
    });

    let delivered = 0;
    if (targetUserId) {
      const targets = this.ctx.getWebSockets(targetUserId);
      for (const targetWs of targets) {
        if (targetWs === ws) continue;
        try {
          targetWs.send(out);
          delivered += 1;
        } catch {
          // ignore
        }
      }
      // 1v1 Resilience: if exact tag lookup returned 0 sockets, relay to the other socket(s) in this room!
      if (delivered === 0) {
        const others = this.ctx.getWebSockets().filter((s) => {
          if (s === ws) return false;
          const m = this.getSocketMeta(s);
          return Boolean(m && m.uid !== meta.uid);
        });
        for (const otherWs of others) {
          try {
            otherWs.send(out);
            delivered += 1;
          } catch {
            // ignore
          }
        }
      }
      // If recipient still hasn't opened WS yet, buffer offer/answer/ICE for instant delivery on join!
      if (delivered === 0 && signalType !== 'leave') {
        const bufKey = `buf:${targetUserId}`;
        const existing = ((await this.ctx.storage.get<BufferedSignal[]>(bufKey)) || []).filter(
          (b) => b.expiresAt > now
        );
        existing.push({ payload: out, senderUserId: meta.uid, expiresAt: now + BUFFER_TTL_MS });
        await this.ctx.storage.put(bufKey, existing.slice(-MAX_BUFFERED_SIGNALS));
      }
    } else {
      for (const peerWs of this.ctx.getWebSockets()) {
        if (peerWs === ws) continue;
        try {
          peerWs.send(out);
          delivered += 1;
        } catch {
          // ignore
        }
      }
    }

    if (signalType !== 'ice' || delivered === 0) {
      console.log(
        JSON.stringify({
          event: 'ws_relay',
          roomCode: meta.roomCode,
          from: meta.uid,
          to: targetUserId || '*',
          signalType,
          delivered,
        })
      );
    }

    await this.maybeRefreshAlarm(false);
  }

  async webSocketClose(ws: WebSocket, _code: number, reason: string): Promise<void> {
    const meta = this.getSocketMeta(ws);
    if (meta && reason !== 'replaced') {
      const now = Date.now();
      for (const peerWs of this.ctx.getWebSockets()) {
        if (peerWs === ws) continue;
        const pMeta = this.getSocketMeta(peerWs);
        if (pMeta && pMeta.uid === meta.uid) continue;
        this.safeSend(peerWs, {
          t: 'peer_left',
          uid: meta.uid,
          roomCode: meta.roomCode,
          serverTime: now,
        });
      }
    }
    const remaining = this.ctx.getWebSockets().filter((s) => s !== ws).length;
    if (remaining === 0) {
      await this.ctx.storage.setAlarm(Date.now() + EMPTY_ROOM_CLEANUP_MS);
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    try {
      ws.close(1011, 'ws_error');
    } catch {
      // ignore
    }
  }

  async alarm(): Promise<void> {
    const sockets = this.ctx.getWebSockets();
    if (sockets.length === 0) {
      await this.ctx.storage.deleteAll();
      return;
    }
    await this.ctx.storage.setAlarm(Date.now() + this.getIdleAlarmMs());
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const originHeader = request.headers.get('Origin');
    const allowedOrigin = resolveCorsOrigin(originHeader, env.ALLOWED_ORIGINS);
    const cors = buildCorsHeaders(allowedOrigin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    if (url.pathname === '/health') {
      return Response.json(
        {
          ok: true,
          service: 'premium-academic-voice-hub',
          version: '41.1',
          hasTurnConfig: Boolean((env.CF_TURN_KEY_ID && env.CF_TURN_API_TOKEN) || env.TURN_URL),
          authEnforced: Boolean(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_BOT_TOKEN.length >= 10),
          adS2sReady: Boolean(env.ADSGRAM_POSTBACK_SECRET || env.MONETAG_POSTBACK_SECRET || env.AD_POSTBACK_SECRET),
          echoVoiceIsolation: true,
        },
        { headers: cors }
      );
    }

    // Zero-Trust S2S Postback Endpoints for Adsgram & Monetag (external server -> Worker -> AdLedgerDO)
    if (
      (url.pathname === '/ads/postback/adsgram' || url.pathname === '/ads/postback/monetag') &&
      (request.method === 'GET' || request.method === 'POST')
    ) {
      const provider = url.pathname.endsWith('/monetag') ? 'monetag' : 'adsgram';
      const expectedSecret = String(
        (provider === 'monetag' ? env.MONETAG_POSTBACK_SECRET : env.ADSGRAM_POSTBACK_SECRET) ||
          env.AD_POSTBACK_SECRET ||
          ''
      ).trim();
      if (!expectedSecret || expectedSecret.length < 16) {
        return Response.json({ ok: false, error: 'postback_secret_not_configured' }, { status: 503 });
      }

      let bodyObj: Record<string, unknown> = {};
      if (request.method === 'POST') {
        const ct = (request.headers.get('Content-Type') || '').toLowerCase();
        if (ct.includes('application/json')) {
          bodyObj = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        } else if (ct.includes('application/x-www-form-urlencoded')) {
          const text = await request.text().catch(() => '');
          const sp = new URLSearchParams(text);
          for (const [k, v] of sp.entries()) bodyObj[k] = v;
        }
      }

      const pick = (...keys: string[]): string => {
        for (const k of keys) {
          const q = url.searchParams.get(k);
          if (q && q.trim()) return q.trim();
          const b = bodyObj[k];
          if (typeof b === 'string' && b.trim()) return b.trim();
          if (typeof b === 'number' && Number.isFinite(b)) return String(b);
        }
        return '';
      };

      const providedSecret =
        request.headers.get('X-Ad-Postback-Secret')?.trim() || pick('secret', 'token', 'sig', 'key');
      if (!constantTimeEqual(providedSecret, expectedSecret)) {
        return Response.json({ ok: false, error: 'unauthorized' }, { status: 403 });
      }

      const rawUserId = pick('userid', 'user_id', 'userId', 'subid', 'telegram_id', 'tg_id');
      const userId = normalizeUserId(rawUserId);
      if (!userId) {
        return Response.json({ ok: false, error: 'missing_user_id' }, { status: 400 });
      }

      const rawTx = pick('tx', 'transaction_id', 'record', 'record_id', 'ymid', 'click_id', 'id');
      const txId = derivePostbackTxId(rawTx, provider, userId, Date.now());
      const rewardType = pick('reward_type', 'rewardType') === 'double_coins' ? 'double_coins' : 'silver_ticket';

      const stub = env.AD_LEDGER.getByName(`user:${userId}`);
      const resp = await stub.fetch(
        new Request('https://ad-ledger.internal/internal/record', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ txId, provider, rewardType }),
        })
      );
      return new Response(resp.body, {
        status: resp.status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }

    // Internal S2S Claim Consumption (called exclusively by tgcloud backend with Bearer AD_INTERNAL_SECRET)
    if (url.pathname === '/ads/consume-claim' && request.method === 'POST') {
      const expectedInternal = resolveAdInternalSecret(env);
      const authHeader = String(request.headers.get('Authorization') || '').trim();
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!expectedInternal || !constantTimeEqual(bearer, expectedInternal)) {
        return Response.json({ ok: false, error: 'unauthorized' }, { status: 401 });
      }

      const body = (await request.json().catch(() => ({}))) as {
        userId?: string | number;
        maxAgeMs?: number;
        allowTestSandbox?: boolean;
      };
      const userId = normalizeUserId(String(body.userId || ''));
      if (!userId) {
        return Response.json({ ok: false, error: 'missing_user_id' }, { status: 400 });
      }

      const stub = env.AD_LEDGER.getByName(`user:${userId}`);
      const resp = await stub.fetch(
        new Request('https://ad-ledger.internal/internal/consume', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            maxAgeMs: body.maxAgeMs,
            allowTestSandbox: Boolean(body.allowTestSandbox),
          }),
        })
      );
      return new Response(resp.body, {
        status: resp.status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }

    if (url.pathname === '/turn-config') {
      const cfg = await resolveIceServers(env);
      return Response.json(
        {
          ok: true,
          iceServers: cfg.iceServers,
          hasTurn: cfg.hasTurn,
          ...(cfg.turnError ? { turnError: cfg.turnError } : {}),
          serverTime: Date.now(),
        },
        { headers: { ...cors, 'Cache-Control': 'no-store' } }
      );
    }

    if (url.pathname === '/ws') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return Response.json({ ok: false, error: 'Expected WebSocket upgrade' }, { status: 426, headers: cors });
      }
      const roomCode = normalizeRoomCode(url.searchParams.get('room'));
      let uid = normalizeUserId(url.searchParams.get('uid'));
      if (!roomCode || roomCode.length < 3 || !uid) {
        return Response.json({ ok: false, error: 'Invalid room or uid' }, { status: 400, headers: cors });
      }

      // Origin guard when browser sends Origin
      if (originHeader && !allowedOrigin) {
        return Response.json({ ok: false, error: 'Origin not allowed' }, { status: 403, headers: cors });
      }

      // Optional Telegram initData verification (active automatically once TELEGRAM_BOT_TOKEN secret is set)
      if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_BOT_TOKEN.length >= 10) {
        const initData =
          request.headers.get('X-Telegram-Init-Data') || url.searchParams.get('initData') || '';
        const verified = await verifyTelegramInitData(initData, env.TELEGRAM_BOT_TOKEN);
        if (!verified.ok || !verified.userId) {
          return Response.json(
            { ok: false, error: 'Unauthorized', reason: verified.reason },
            { status: 401, headers: cors }
          );
        }
        uid = normalizeUserId(verified.userId);
      }

      // Forward with normalized room/uid into the isolated Durable Object for this room
      const doUrl = new URL(request.url);
      doUrl.searchParams.set('room', roomCode);
      doUrl.searchParams.set('uid', uid);
      const stub = env.VOICE_ROOM.getByName(roomCode);
      return stub.fetch(new Request(doUrl.toString(), request));
    }

    if (url.pathname === '/echo-ws') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return Response.json({ ok: false, error: 'Expected WebSocket upgrade' }, { status: 426, headers: cors });
      }
      const roomCode = normalizeRoomCode(url.searchParams.get('room'));
      let uid = normalizeUserId(url.searchParams.get('uid'));
      if (!roomCode || roomCode.length < 3 || !uid) {
        return Response.json({ ok: false, error: 'Invalid room or uid' }, { status: 400, headers: cors });
      }
      if (originHeader && !allowedOrigin) {
        return Response.json({ ok: false, error: 'Origin not allowed' }, { status: 403, headers: cors });
      }
      if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_BOT_TOKEN.length >= 10) {
        const initData =
          request.headers.get('X-Telegram-Init-Data') || url.searchParams.get('initData') || '';
        const verified = await verifyTelegramInitData(initData, env.TELEGRAM_BOT_TOKEN);
        if (!verified.ok || !verified.userId) {
          return Response.json(
            { ok: false, error: 'Unauthorized', reason: verified.reason },
            { status: 401, headers: cors }
          );
        }
        uid = normalizeUserId(verified.userId);
      }
      const doUrl = new URL(request.url);
      doUrl.searchParams.set('room', roomCode);
      doUrl.searchParams.set('uid', uid);
      const stub = env.ECHO_ROOM.getByName(roomCode);
      return stub.fetch(new Request(doUrl.toString(), request));
    }

    if (url.pathname === '/echo-clip-upload' && request.method === 'POST') {
      const roomCode = normalizeRoomCode(url.searchParams.get('room'));
      let uid = normalizeUserId(url.searchParams.get('uid'));
      if (!roomCode || roomCode.length < 3 || !uid) {
        return Response.json({ ok: false, error: 'Invalid room or uid' }, { status: 400, headers: cors });
      }
      if (originHeader && !allowedOrigin) {
        return Response.json({ ok: false, error: 'Origin not allowed' }, { status: 403, headers: cors });
      }
      if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_BOT_TOKEN.length >= 10) {
        const initData =
          request.headers.get('X-Telegram-Init-Data') || url.searchParams.get('initData') || '';
        const verified = await verifyTelegramInitData(initData, env.TELEGRAM_BOT_TOKEN);
        if (!verified.ok || !verified.userId) {
          return Response.json(
            { ok: false, error: 'Unauthorized', reason: verified.reason },
            { status: 401, headers: cors }
          );
        }
        uid = normalizeUserId(verified.userId);
      }
      const doUrl = new URL(request.url);
      doUrl.searchParams.set('room', roomCode);
      doUrl.searchParams.set('uid', uid);
      const stub = env.ECHO_ROOM.getByName(roomCode);
      const resp = await stub.fetch(new Request(doUrl.toString(), request));
      const headers = new Headers(resp.headers);
      for (const [k, v] of Object.entries(cors)) headers.set(k, v);
      return new Response(resp.body, { status: resp.status, headers });
    }

    // Internal EchoArena Graded-Rounds Status Check (called by tgcloud Auto-Refund Guard with Bearer AD_INTERNAL_SECRET)
    if (url.pathname === '/echo-internal-status' && request.method === 'GET') {
      const expectedInternal = resolveAdInternalSecret(env);
      const authHeader = String(request.headers.get('Authorization') || '').trim();
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!expectedInternal || !constantTimeEqual(bearer, expectedInternal)) {
        return Response.json({ ok: false, error: 'unauthorized' }, { status: 401 });
      }
      const roomCode = normalizeRoomCode(url.searchParams.get('room'));
      if (!roomCode || roomCode.length < 3) {
        return Response.json({ ok: false, error: 'Invalid room' }, { status: 400 });
      }
      const stub = env.ECHO_ROOM.getByName(roomCode);
      const resp = await stub.fetch(
        new Request(`https://echo-room.internal/echo-internal-status?room=${encodeURIComponent(roomCode)}`, {
          method: 'GET',
        })
      );
      return new Response(resp.body, {
        status: resp.status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }

    if (url.pathname === '/echo-clip' && request.method === 'GET') {
      const roomCode = normalizeRoomCode(url.searchParams.get('room'));
      let uid = normalizeUserId(url.searchParams.get('uid'));
      if (!roomCode || roomCode.length < 3) {
        return Response.json({ ok: false, error: 'Invalid room' }, { status: 400, headers: cors });
      }
      if (originHeader && !allowedOrigin) {
        return Response.json({ ok: false, error: 'Origin not allowed' }, { status: 403, headers: cors });
      }
      if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_BOT_TOKEN.length >= 10) {
        const initData =
          request.headers.get('X-Telegram-Init-Data') || url.searchParams.get('initData') || '';
        const verified = await verifyTelegramInitData(initData, env.TELEGRAM_BOT_TOKEN);
        if (!verified.ok || !verified.userId) {
          return Response.json(
            { ok: false, error: 'Unauthorized', reason: verified.reason },
            { status: 401, headers: cors }
          );
        }
        uid = normalizeUserId(verified.userId);
      }
      if (!uid) {
        return Response.json({ ok: false, error: 'Unauthorized' }, { status: 401, headers: cors });
      }
      const doUrl = new URL(request.url);
      doUrl.searchParams.set('room', roomCode);
      doUrl.searchParams.set('uid', uid);
      const stub = env.ECHO_ROOM.getByName(roomCode);
      const resp = await stub.fetch(new Request(doUrl.toString(), request));
      const headers = new Headers(resp.headers);
      for (const [k, v] of Object.entries(cors)) headers.set(k, v);
      return new Response(resp.body, { status: resp.status, headers });
    }

    return Response.json({ ok: false, error: 'Not found' }, { status: 404, headers: cors });
  },
};
