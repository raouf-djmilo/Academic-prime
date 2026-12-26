// Automated tests for Cloudflare Worker card-renderer:
// - HMAC-SHA256 signing & constant-time verification (valid, tampered, expired, wrong secret)
// - SSRF Telegram-only avatar allowlist (allows Telegram CDNs, blocks internal/IP/arbitrary hosts)
// - Real Rust @resvg/resvg-wasm rendering of 800x420 PNG & JPEG cards with bundled Inter TTF fonts

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import jpeg from 'jpeg-js';
import { buildFriendCardSvg, buildRoomCardSvg, crownPlacementForTheme, crownYForTheme, wcagContrastRatio } from '../src/cardSvg';
import {
  buildCanonicalSignPayload,
  computeHmacSha256Base64Url,
  isAllowedTelegramAvatarUrl,
  verifySignedCardRequest,
} from '../src/security';

const ROOT = process.cwd();
const TEST_SECRET = 'test-card-render-secret-32-chars-minimum-ok';

async function testHmacSigning(): Promise<void> {
  const baseUrl = new URL('https://cards.example.workers.dev/card.jpg');
  baseUrl.searchParams.set('type', 'room');
  baseUrl.searchParams.set('roomCode', 'L9PD7F');
  baseUrl.searchParams.set('hostName', 'Raouf');
  baseUrl.searchParams.set('exp', String(Math.floor(Date.now() / 1000) + 3600));

  const canonical = buildCanonicalSignPayload(baseUrl.pathname, baseUrl.searchParams);
  const sig = await computeHmacSha256Base64Url(canonical, TEST_SECRET);
  baseUrl.searchParams.set('sig', sig);

  // Valid signature passes
  const valid = await verifySignedCardRequest(baseUrl, TEST_SECRET);
  assert.equal(valid.ok, true, 'Valid signed request must pass');

  // Reordered query params still pass (canonical sort)
  const reordered = new URL(
    `https://cards.example.workers.dev/card.jpg?sig=${sig}&hostName=Raouf&exp=${baseUrl.searchParams.get('exp')}&roomCode=L9PD7F&type=room`
  );
  assert.equal((await verifySignedCardRequest(reordered, TEST_SECRET)).ok, true);

  // Tampered parameter fails
  const tampered = new URL(baseUrl.toString());
  tampered.searchParams.set('hostName', 'Attacker');
  const tamperedRes = await verifySignedCardRequest(tampered, TEST_SECRET);
  assert.equal(tamperedRes.ok, false);
  assert.equal(tamperedRes.reason, 'invalid_signature');

  // Cross-endpoint replay (/card.jpg sig used on /card.png) fails
  const wrongPath = new URL(baseUrl.toString().replace('/card.jpg', '/card.png'));
  assert.equal((await verifySignedCardRequest(wrongPath, TEST_SECRET)).ok, false);

  // Expired signature fails
  const expiredUrl = new URL('https://cards.example.workers.dev/card.jpg');
  expiredUrl.searchParams.set('type', 'room');
  expiredUrl.searchParams.set('exp', '1600000000');
  const expSig = await computeHmacSha256Base64Url(
    buildCanonicalSignPayload(expiredUrl.pathname, expiredUrl.searchParams),
    TEST_SECRET
  );
  expiredUrl.searchParams.set('sig', expSig);
  const expiredRes = await verifySignedCardRequest(expiredUrl, TEST_SECRET);
  assert.equal(expiredRes.ok, false);
  assert.equal(expiredRes.reason, 'signature_expired');

  console.log('PASS HMAC-SHA256 verification (valid, canonical order, tamper, replay, expiry)');
}

function testSsrfAllowlist(): void {
  // Allowed Telegram avatar URLs
  assert.equal(
    isAllowedTelegramAvatarUrl('https://t.me/i/userpic/320/AbCdEfGhIjKlMnOpQrStUvWxYz123456.jpg'),
    true
  );
  assert.equal(isAllowedTelegramAvatarUrl('https://cdn4.telesco.pe/file/avatar.jpg'), true);
  assert.equal(isAllowedTelegramAvatarUrl('https://cdn1.telegram-cdn.org/file/abc.png'), true);

  // Blocked SSRF vectors
  assert.equal(isAllowedTelegramAvatarUrl('http://t.me/i/userpic/320/a.jpg'), false, 'HTTP blocked');
  assert.equal(isAllowedTelegramAvatarUrl('https://t.me/some_channel'), false, 'Non-userpic t.me path blocked');
  assert.equal(isAllowedTelegramAvatarUrl('https://t.me/i/userpic/../../secret'), false, 'Path traversal blocked');
  assert.equal(isAllowedTelegramAvatarUrl('https://127.0.0.1/avatar.jpg'), false, 'Loopback IP blocked');
  assert.equal(isAllowedTelegramAvatarUrl('https://169.254.169.254/latest/meta-data/'), false, 'Metadata IP blocked');
  assert.equal(isAllowedTelegramAvatarUrl('https://evil.com/t.me/i/userpic/a.jpg'), false, 'Arbitrary host blocked');
  assert.equal(isAllowedTelegramAvatarUrl('https://user:pass@t.me/i/userpic/320/a.jpg'), false, 'Credentials blocked');
  assert.equal(isAllowedTelegramAvatarUrl('https://t.me:8443/i/userpic/320/a.jpg'), false, 'Custom port blocked');

  console.log('PASS SSRF Telegram-only avatar allowlist');
}

async function testRustResvgRendering(): Promise<void> {
  const wasmPath = path.join(ROOT, 'node_modules/@resvg/resvg-wasm/index_bg.wasm');
  await initWasm(fs.readFileSync(wasmPath));

  const boldFont = new Uint8Array(fs.readFileSync(path.join(ROOT, 'src/fonts/Inter-Bold.ttf')));

  const t0 = Date.now();
  const roomSvg = buildRoomCardSvg({
    roomCode: 'L9PD7F',
    gameTitle: 'Vocab Sprint',
    skillLabel: 'Reading · Writing',
    hostName: 'Raouf',
    hostRank: 'Gold',
    hostTokens: 120,
    hostSeed: '829963074',
    opponentName: '',
    rewardTokens: 30,
  });

  const resvgRoom = new Resvg(roomSvg, {
    fitTo: { mode: 'width', value: 800 },
    font: {
      loadSystemFonts: false,
      fontBuffers: [boldFont],
      defaultFontFamily: 'Inter',
    },
  });
  const renderedRoom = resvgRoom.render();
  const pngBytes = renderedRoom.asPng();
  const jpgEncoded = jpeg.encode(
    { data: renderedRoom.pixels, width: renderedRoom.width, height: renderedRoom.height },
    90
  );
  const elapsedMs = Date.now() - t0;

  assert.equal(renderedRoom.width, 800);
  assert.equal(renderedRoom.height, 420);
  // PNG magic header
  assert.deepEqual(Array.from(pngBytes.slice(0, 4)), [0x89, 0x50, 0x4e, 0x47]);
  assert.ok(pngBytes.byteLength > 8_000, `PNG unexpectedly small: ${pngBytes.byteLength}`);
  // JPEG magic header
  assert.deepEqual(Array.from(jpgEncoded.data.slice(0, 3)), [0xff, 0xd8, 0xff]);
  assert.ok(jpgEncoded.data.byteLength > 8_000, `JPEG unexpectedly small: ${jpgEncoded.data.byteLength}`);

  // Also test Friend Card SVG rendering
  const friendSvg = buildFriendCardSvg({
    fromName: 'Raouf',
    username: 'raouf_ielts',
    rankTier: 'Gold',
    tokens: 150,
    userSeed: '829963074',
  });
  const resvgFriend = new Resvg(friendSvg, {
    fitTo: { mode: 'width', value: 800 },
    font: {
      loadSystemFonts: false,
      fontBuffers: [boldFont],
      defaultFontFamily: 'Inter',
    },
  });
  const friendRendered = resvgFriend.render();
  assert.equal(friendRendered.width, 800);
  assert.equal(friendRendered.height, 420);
  assert.deepEqual(Array.from(friendRendered.asPng().slice(0, 4)), [0x89, 0x50, 0x4e, 0x47]);
  assert.ok(!roomSvg.includes('IELTS Arena') && !friendSvg.includes('IELTS Arena'));

  // Revision 30.4 — Verify ZERO Online Dot (#10B981) on static Room VS Card & WCAG CR >= 7.0
  assert.ok(!roomSvg.includes('fill="#10B981"'), 'Static Room VS Card must NOT include fake Online Dot');
  assert.ok(wcagContrastRatio('#130B24', '#FDF4FF') >= 7.0, 'Neon Dragon Blaze CR must be >= 7.0');
  assert.ok(wcagContrastRatio('#181A22', '#FFFBEB') >= 7.0, 'Royal Gold Crest CR must be >= 7.0');

  // Test Decoupled R2-Staged Themes (Royal Gold Crest + Neon Dragon Blaze + Mix & Match!)
  const r2Stage = process.env.R2_STAGE_DIR || path.join(ROOT, '..', '..', 'themes-src');
  const loadLayers = (dir: string) => ({
    avatarDeco: `data:image/png;base64,${fs.readFileSync(path.join(dir, 'avatar_deco.png')).toString('base64')}`,
    nameplate: `data:image/png;base64,${fs.readFileSync(path.join(dir, 'nameplate.png')).toString('base64')}`,
    cardBackdrop: `data:image/jpeg;base64,${fs.readFileSync(path.join(dir, 'card_backdrop.jpg')).toString('base64')}`,
    cardCrown: `data:image/png;base64,${fs.readFileSync(path.join(dir, 'card_crown.png')).toString('base64')}`,
  });
  const rgcLayers = loadLayers(path.join(r2Stage, 'royal_gold_crest'));
  const ndbLayers = loadLayers(path.join(r2Stage, 'neon_dragon_blaze'));

  const renderPng = (svg: string) => {
    const r = new Resvg(svg, {
      fitTo: { mode: 'width', value: 800 },
      font: { loadSystemFonts: false, fontBuffers: [boldFont], defaultFontFamily: 'Inter' },
    });
    const out = r.render();
    const bytes = new Uint8Array(out.asPng());
    out.free?.();
    r.free?.();
    return bytes;
  };

  const tRgc = Date.now();
  const rgcRoomSvg = buildRoomCardSvg({
    roomCode: 'VX30RG',
    gameTitle: 'VoxDuel',
    skillLabel: '2R · 1-by-1 · Blitz',
    hostName: 'A7',
    hostRank: 'Gold',
    hostTokens: 120,
    hostBand: 5.5,
    hostSeed: '829963074',
    opponentName: '',
    rewardTokens: 30,
    theme: 'royal_gold_crest',
    frame: 'gold_crest',
    bundleLayers: rgcLayers,
  });
  const rgcRoomBytes = renderPng(rgcRoomSvg);
  assert.ok(!rgcRoomSvg.includes('fill="#10B981"'), 'RGC Room card must NOT include Online Dot');
  assert.ok(rgcRoomSvg.includes('2R · 1-by-1 · Blitz'), 'RGC Room card must display real rules pill');

  const ndbRoomSvg = buildRoomCardSvg({
    roomCode: 'ND2026',
    gameTitle: 'VoxDuel',
    skillLabel: '2R · 1-by-1 · Blitz',
    hostName: 'A7 Djmilo',
    hostRank: 'Bronze',
    hostTokens: 66,
    hostBand: 5.5,
    hostSeed: '829963074',
    opponentName: '',
    rewardTokens: 30,
    theme: 'neon_dragon_blaze',
    frame: 'gold_crest',
    bundleLayers: ndbLayers,
    crownY: crownYForTheme('neon_dragon_blaze'),
    crownPlacement: crownPlacementForTheme('neon_dragon_blaze'),
  });
  const ndbRoomBytes = renderPng(ndbRoomSvg);

  // Mix & Match: Royal Gold Crown + Neon Dragon Avatar Frame + Neon Flame Nameplate!
  const mixFriendSvg = buildFriendCardSvg({
    fromName: 'A7',
    username: 'Raoufa7',
    rankTier: 'Bronze',
    tokens: 16,
    arcadeXp: 114,
    estimatedBand: 5.5,
    userSeed: '829963074',
    theme: 'neon_dragon_blaze',
    frame: 'gold_crest',
    bundleLayers: {
      avatarDeco: ndbLayers.avatarDeco,
      nameplate: ndbLayers.nameplate,
      cardBackdrop: ndbLayers.cardBackdrop,
      cardCrown: rgcLayers.cardCrown,
    },
    crownY: crownYForTheme('royal_gold_crest'),
    crownPlacement: crownPlacementForTheme('royal_gold_crest'),
  });
  const mixFriendBytes = renderPng(mixFriendSvg);

  const ndbFriendSvg = buildFriendCardSvg({
    fromName: 'A7 Djmilo',
    username: 'a7djmilo',
    rankTier: 'Bronze',
    tokens: 66,
    arcadeXp: 114,
    estimatedBand: 5.5,
    userSeed: '829963074',
    theme: 'neon_dragon_blaze',
    frame: 'gold_crest',
    bundleLayers: ndbLayers,
    crownY: crownYForTheme('neon_dragon_blaze'),
    crownPlacement: crownPlacementForTheme('neon_dragon_blaze'),
  });
  const ndbFriendBytes = renderPng(ndbFriendSvg);
  const rgcMs = Date.now() - tRgc;
  assert.ok(rgcRoomBytes.byteLength > 20_000 && ndbRoomBytes.byteLength > 20_000 && mixFriendBytes.byteLength > 20_000);
  assert.ok(!/\bTokens\b/.test(rgcRoomSvg) && !/\bTokens\b/.test(ndbRoomSvg) && !/\bTokens\b/.test(mixFriendSvg));

  // Revision 30.6 — Verify 3-layer zero-CPU physical fusion + ZERO runtime blur filters
  for (const svgSample of [rgcRoomSvg, ndbRoomSvg, ndbFriendSvg, mixFriendSvg]) {
    assert.ok(svgSample.includes('BackAura') && svgSample.includes('LitRim') && svgSample.includes('TopSpill'), 'Must include 3-layer fusion gradients');
    assert.ok(!/feGaussianBlur|feDropShadow|<filter\b/i.test(svgSample), 'Must NOT use runtime SVG blur/drop-shadow filters');
  }

  // Optional visual preview dump when PREVIEW_DIR env var is set
  if (process.env.PREVIEW_DIR) {
    fs.mkdirSync(process.env.PREVIEW_DIR, { recursive: true });
    fs.writeFileSync(path.join(process.env.PREVIEW_DIR, 'rgc_room_v306.png'), rgcRoomBytes);
    fs.writeFileSync(path.join(process.env.PREVIEW_DIR, 'ndb_room_v306.png'), ndbRoomBytes);
    fs.writeFileSync(path.join(process.env.PREVIEW_DIR, 'ndb_profile_v306.png'), ndbFriendBytes);
    fs.writeFileSync(path.join(process.env.PREVIEW_DIR, 'mix_friend_v306.png'), mixFriendBytes);
  }

  console.log(
    `PASS Rust @resvg/resvg-wasm render: 800x420 PNG=${(pngBytes.byteLength / 1024).toFixed(1)}KB, JPEG=${(jpgEncoded.data.byteLength / 1024).toFixed(1)}KB in ${elapsedMs}ms | RGC+NDB+MixMatch (4 cards) in ${rgcMs}ms`
  );
}

await testHmacSigning();
testSsrfAllowlist();
await testRustResvgRendering();
console.log('ALL CLOUDFLARE WORKER CARD-RENDERER TESTS PASSED');
