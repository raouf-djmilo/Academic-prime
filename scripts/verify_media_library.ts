// Verification suite for v44.0 Free Media Library
// Tests HTTPS/SSRF rejection, audio/video separation, HEAD -> GET Range fallback,
// transcript exclusion, sha256_8 verification, index size bounds, and progress store throttle/fallback.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import {
  buildOfflineSampleIndex,
  computeSha256_8,
  parseRssFeedXml,
  parseYouTubeAtomXml,
  probeAudioUrl,
  stripHtmlAndTruncate,
  validateSafeHttpsUrl,
  MAX_SUMMARY_CHARS,
} from './build_media_index.mjs';
import {
  buildYoutubeNoCookieEmbedUrl,
  isSafeMediaHttpsUrl,
  sanitizeMediaIndexPayload,
} from '../src/services/mediaLibraryClient';
import {
  PROGRESS_THROTTLE_MS,
  createMediaProgressStore,
  getContinueListeningItems,
  getMediaResumeSeconds,
} from '../src/services/mediaProgressStore';

async function main() {
  // 1. HTTPS / SSRF guard checks
  assert.equal(validateSafeHttpsUrl('http://example.com/a.mp3'), null, 'HTTP must be rejected');
  assert.equal(validateSafeHttpsUrl('https://localhost/a.mp3'), null, 'localhost must be rejected');
  assert.equal(validateSafeHttpsUrl('https://127.0.0.1/a.mp3'), null, 'loopback must be rejected');
  assert.equal(validateSafeHttpsUrl('https://192.168.1.10/a.mp3'), null, 'private IP must be rejected');
  assert.equal(validateSafeHttpsUrl('https://user:pass@cdn.example.com/a.mp3'), null, 'credentials must be rejected');
  assert.equal(validateSafeHttpsUrl('https://cdn.example.com:8443/a.mp3'), null, 'non-443 port must be rejected');
  assert.equal(
    validateSafeHttpsUrl('https://downloads.bbc.co.uk/test.mp3'),
    'https://downloads.bbc.co.uk/test.mp3',
    'valid HTTPS URL must pass'
  );
  assert.equal(isSafeMediaHttpsUrl('http://downloads.bbc.co.uk/test.mp3'), false);
  assert.equal(isSafeMediaHttpsUrl('https://downloads.bbc.co.uk/test.mp3'), true);

  // 2. RSS parsing: rejects http enclosures, caps summary, excludes full transcript body
  const longText = 'Sentence '.repeat(120);
  const sampleRss = `
    <rss><channel>
      <title>Test Podcast</title>
      <description><![CDATA[<p>Helpful English listening show.</p>]]></description>
      <item>
        <title>Insecure Episode</title>
        <enclosure url="http://insecure.example.com/ep1.mp3" type="audio/mpeg" />
        <description>Should be dropped</description>
      </item>
      <item>
        <title>Safe Episode</title>
        <guid>ep-safe-1</guid>
        <enclosure url="https://cdn.example.com/ep2.mp3" type="audio/mpeg" />
        <itunes:duration>06:15</itunes:duration>
        <link>https://example.com/ep2</link>
        <podcast:transcript url="https://example.com/ep2/transcript.vtt" type="text/vtt" />
        <description><![CDATA[<b>Intro</b> ${longText}]]></description>
      </item>
    </channel></rss>
  `;
  const rssParsed = parseRssFeedXml(
    sampleRss,
    { id: 'test-pod', title: 'Test Pod', publisher: 'Pub', sourceUrl: 'https://example.com' },
    12
  );
  assert.equal(rssParsed.episodes.length, 1, 'HTTP enclosure must be dropped');
  const ep = rssParsed.episodes[0];
  assert.equal(ep.kind, 'audio');
  assert.equal('videoId' in ep, false, 'audio item must not contain videoId');
  assert.equal(ep.durationSec, 375);
  assert.ok(ep.summary.length <= MAX_SUMMARY_CHARS, 'summary must be capped so no full transcript is stored');
  assert.equal(ep.summary.includes('<b>'), false, 'HTML must be stripped from summary');
  assert.equal(ep.transcriptUrl, 'https://example.com/ep2/transcript.vtt', 'official transcriptUrl reference kept');
  assert.equal(stripHtmlAndTruncate(`<script>alert(1)</script><p>${longText}</p>`).length <= MAX_SUMMARY_CHARS, true);

  // 3. YouTube Atom parsing: strict 11-char videoId, kind:'video', zero directAudioUrl
  const sampleAtom = `
    <feed>
      <entry>
        <yt:videoId>bad_short</yt:videoId>
        <title>Invalid</title>
      </entry>
      <entry>
        <yt:videoId>aqz-KE-bpKQ</yt:videoId>
        <title>Lesson 1</title>
        <media:description>Short description</media:description>
      </entry>
    </feed>
  `;
  const atomParsed = parseYouTubeAtomXml(
    sampleAtom,
    { id: 'yt-test', title: 'YT Test', publisher: 'BBC', sourceUrl: 'https://www.youtube.com' },
    12
  );
  assert.equal(atomParsed.videos.length, 1, 'invalid videoId must be rejected');
  assert.equal(atomParsed.videos[0].kind, 'video');
  assert.equal('directAudioUrl' in atomParsed.videos[0], false, 'video item must not contain directAudioUrl');
  assert.equal(
    buildYoutubeNoCookieEmbedUrl('aqz-KE-bpKQ'),
    'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?playsinline=1&rel=0&modestbranding=1'
  );
  assert.equal(buildYoutubeNoCookieEmbedUrl('invalid!'), null);

  // 4. HEAD -> GET Range: bytes=0-0 fallback verification
  const calls405: Array<{ method: string; range?: string }> = [];
  const res405 = await probeAudioUrl('https://cdn.example.com/a.mp3', async (_url: URL | RequestInfo, init?: RequestInit) => {
    const method = String(init?.method || 'GET');
    const headers = (init?.headers || {}) as Record<string, string>;
    calls405.push({ method, range: headers.Range });
    if (method === 'HEAD') return { ok: false, status: 405, url: 'https://cdn.example.com/a.mp3', headers: new Headers() } as Response;
    return { ok: false, status: 206, url: 'https://cdn.example.com/a.mp3', headers: new Headers() } as Response;
  });
  assert.equal(res405.ok, true, '405 HEAD must succeed via GET Range fallback');
  assert.equal(res405.method, 'GET_RANGE');
  assert.deepEqual(calls405, [{ method: 'HEAD', range: undefined }, { method: 'GET', range: 'bytes=0-0' }]);

  const calls403: string[] = [];
  const res403 = await probeAudioUrl('https://cdn.example.com/b.mp3', async (_url: URL | RequestInfo, init?: RequestInit) => {
    calls403.push(String(init?.method || 'GET'));
    if (init?.method === 'HEAD') return { ok: false, status: 403, url: 'https://cdn.example.com/b.mp3', headers: new Headers() } as Response;
    return { ok: true, status: 206, url: 'https://cdn.example.com/b.mp3', headers: new Headers() } as Response;
  });
  assert.equal(res403.ok, true, '403 HEAD must succeed via GET Range fallback');
  assert.deepEqual(calls403, ['HEAD', 'GET']);

  const resBroken = await probeAudioUrl('https://cdn.example.com/missing.mp3', async () => {
    return { ok: false, status: 404, url: 'https://cdn.example.com/missing.mp3', headers: new Headers() } as Response;
  });
  assert.equal(resBroken.ok, false, '404 audio URL must be dropped');
  const resHttp = await probeAudioUrl('http://cdn.example.com/a.mp3', async () => {
    throw new Error('must not fetch http');
  });
  assert.equal(resHttp.ok, false, 'http URL must fail before fetch');

  // 5. Offline sample index sha256_8, size bound & client sanitization
  const sample = buildOfflineSampleIndex('2026-12-29T00:00:00.000Z');
  assert.equal(sample.sha256_8, computeSha256_8(sample), 'sha256_8 must match payload deterministically');
  assert.equal(/^[0-9a-f]{8}$/.test(sample.sha256_8), true);
  const sampleBytes = Buffer.byteLength(JSON.stringify(sample), 'utf8');
  assert.ok(sampleBytes < 120 * 1024, `index sample must stay compact (got ${sampleBytes}B)`);
  const sanitized = sanitizeMediaIndexPayload({
    ...sample,
    audioEpisodes: [
      ...sample.audioEpisodes,
      { ...sample.audioEpisodes[0], id: 'bad-http', directAudioUrl: 'http://bad.example.com/x.mp3' },
    ],
  });
  assert.ok(sanitized);
  assert.equal(sanitized!.audioEpisodes.length, sample.audioEpisodes.length, 'client sanitizer must drop http audio');

  // 6. CLI dry-run check
  const cliOut = execFileSync(
    process.execPath,
    [path.resolve('scripts/build_media_index.mjs'), '--offline-sample', '--dry-run'],
    { encoding: 'utf8' }
  ).trim();
  const cliJson = JSON.parse(cliOut);
  assert.equal(cliJson.dryRun, true);
  assert.equal(/^[0-9a-f]{8}$/.test(cliJson.sha256_8), true);
  assert.equal(cliJson.audioEpisodes, 3);
  assert.equal(cliJson.videoItems, 2);

  // 7. MediaProgressStore throttle, force-save, auto-complete & localStorage fallback
  let fakeNow = 10000;
  const mem = new Map<string, string>();
  const store = createMediaProgressStore({
    nowFn: () => fakeNow,
    throttleMs: PROGRESS_THROTTLE_MS,
    useIndexedDb: false,
    storage: {
      getItem: (k) => mem.get(k) ?? null,
      setItem: (k, v) => {
        mem.set(k, v);
      },
    },
  });
  const w1 = store.saveProgress({
    itemId: 'ep-1',
    kind: 'audio',
    title: 'Episode 1',
    collectionTitle: 'BBC 6 Min',
    positionSec: 42,
    durationSec: 360,
  });
  assert.equal(w1.wrote, true);
  fakeNow += 2000; // below 4800ms throttle
  const w2 = store.saveProgress({
    itemId: 'ep-1',
    kind: 'audio',
    title: 'Episode 1',
    collectionTitle: 'BBC 6 Min',
    positionSec: 44,
    durationSec: 360,
  });
  assert.equal(w2.wrote, false, 'write inside 4.8s throttle window must be skipped');
  const wForce = store.saveProgress(
    {
      itemId: 'ep-1',
      kind: 'audio',
      title: 'Episode 1',
      collectionTitle: 'BBC 6 Min',
      positionSec: 88,
      durationSec: 360,
    },
    true
  );
  assert.equal(wForce.wrote, true, 'force=true must bypass throttle');
  assert.equal(getMediaResumeSeconds(store.getProgress('ep-1')), 88);

  // Auto-complete within 15s of end
  fakeNow += 6000;
  const wDone = store.saveProgress({
    itemId: 'ep-2',
    kind: 'audio',
    title: 'Episode 2',
    collectionTitle: 'BBC 6 Min',
    positionSec: 350,
    durationSec: 360,
  });
  assert.equal(wDone.record?.completed, true);
  assert.equal(getMediaResumeSeconds(wDone.record), 0);

  // Saved ids + continueListening excludes completed
  assert.deepEqual(store.toggleSaved('ep-1'), ['ep-1']);
  assert.deepEqual(store.toggleSaved('ep-1'), []);
  const cont = getContinueListeningItems(store.getAllProgress(), 5);
  assert.equal(cont.length, 1);
  assert.equal(cont[0].itemId, 'ep-1');

  // Rehydrate from localStorage fallback
  const store2 = createMediaProgressStore({
    useIndexedDb: false,
    storage: {
      getItem: (k) => mem.get(k) ?? null,
      setItem: (k, v) => {
        mem.set(k, v);
      },
    },
  });
  const hydrated = await store2.hydrate();
  assert.equal(hydrated.progress['ep-1']?.positionSec, 88);

  console.log('ALL v44.0 MEDIA LIBRARY TESTS PASSED!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
