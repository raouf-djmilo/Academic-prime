// Verification suite for v44.0 Free Media Library
// Tests HTTPS/SSRF rejection, audio/video separation, HEAD -> GET Range fallback,
// transcript exclusion, sha256_8 verification, index size bounds, and progress store throttle/fallback.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildOfflineSampleIndex,
  computeSha256_8,
  isEphemeralSignedUrl,
  parseRssFeedXml,
  parseYouTubeAtomXml,
  probeAudioUrl,
  stripHtmlAndTruncate,
  upgradePodcastEnclosureToHttps,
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
import {
  MINI_PLAYER_OFFSET_PX,
  createGlobalAudioController,
  isSafeGlobalAudioUrl,
  type AudioElementLike,
} from '../src/services/globalAudioPlayer';
import { stripRawUrls, sanitizeVideoText } from '../src/components/AcademicVideoPlayer';
import {
  BAND_UPGRADE_REELS,
  INTERNAL_COURSE_SLUGS,
  QUICK_QUIZ_REELS,
  buildAcademicReelsDeck,
} from '../src/data/academicReelsDeck';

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

  // 4b. Expanded 400/406 Range fallback, BBC /proto/http/ -> /proto/https/, ephemeral signed URL preservation, YT link fallback
  const res406 = await probeAudioUrl('https://cdn.example.com/c.mp3', async (_url: URL | RequestInfo, init?: RequestInit) => {
    if (init?.method === 'HEAD') return { ok: false, status: 406, url: 'https://cdn.example.com/c.mp3', headers: new Headers() } as Response;
    return { ok: true, status: 206, url: 'https://dcs.example.com/c.mp3?Expires=123456&Signature=abc', headers: new Headers() } as Response;
  });
  assert.equal(res406.ok, true, '406 HEAD must fall back to GET Range');
  assert.equal(res406.method, 'GET_RANGE');
  assert.equal(
    res406.stableUrl,
    'https://cdn.example.com/c.mp3',
    'ephemeral signed CDN redirect must NOT replace canonical stable URL'
  );
  const longSignedRedirect = `https://bbc.pdn.tritondigital.com/v1/variant/ep.mp3?Expires=123456&Signature=${'a'.repeat(1650)}`;
  const resLongSigned = await probeAudioUrl('https://open.live.bbc.co.uk/mediaselector/6/redir/proto/https/vpid/p0pvfnw7.mp3', async () => {
    return { ok: true, status: 200, url: longSignedRedirect, headers: new Headers() } as Response;
  });
  assert.equal(resLongSigned.ok, true, '>1200-char signed HTTPS redirect must be accepted during probe');
  assert.equal(
    resLongSigned.stableUrl,
    'https://open.live.bbc.co.uk/mediaselector/6/redir/proto/https/vpid/p0pvfnw7.mp3',
    'stored URL must stay the short canonical redirect URL'
  );
  assert.equal(isEphemeralSignedUrl('https://cdn.example.com/a.mp3?timetoken=999'), true);
  assert.equal(isEphemeralSignedUrl('https://sphinx.acast.com/media.mp3'), false);
  assert.equal(
    upgradePodcastEnclosureToHttps('http://open.live.bbc.co.uk/mediaselector/6/redir/proto/http/vpid/p0pvfnw7.mp3'),
    'https://open.live.bbc.co.uk/mediaselector/6/redir/proto/https/vpid/p0pvfnw7.mp3'
  );
  assert.equal(upgradePodcastEnclosureToHttps('http://127.0.0.1/local.mp3'), null, 'SSRF still blocked after HTTPS upgrade');
  const bbcUpgraded = parseRssFeedXml(
    sampleRss.replace('http://insecure.example.com/ep1.mp3', 'http://open.live.bbc.co.uk/mediaselector/6/redir/proto/http/vpid/p0pvfnw7.mp3'),
    { id: 'bbc-test', title: 'BBC Test', publisher: 'BBC', sourceUrl: 'https://www.bbc.co.uk' },
    12,
    { allowHttpsUpgrade: true }
  );
  assert.equal(bbcUpgraded.episodes.length, 2);
  assert.equal(bbcUpgraded.episodes[0].directAudioUrl.startsWith('https://open.live.bbc.co.uk/'), true);
  const atomLinkFallback = parseYouTubeAtomXml(
    '<feed><entry><link rel="alternate" href="https://www.youtube.com/watch?v=M7lc1UVf-VE"/><title>Fallback</title></entry></feed>',
    { id: 'yt-fb', title: 'YT FB', publisher: 'BBC', sourceUrl: 'https://www.youtube.com' },
    12
  );
  assert.equal(atomLinkFallback.videos.length, 1);
  assert.equal(atomLinkFallback.videos[0].videoId, 'M7lc1UVf-VE');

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

  // 8. v44.1 Global Audio Player tests
  assert.equal(isSafeGlobalAudioUrl('http://cdn.example.com/a.mp3'), false);
  assert.equal(isSafeGlobalAudioUrl('https://localhost/a.mp3'), false);
  assert.equal(isSafeGlobalAudioUrl('https://10.0.0.1/a.mp3'), false);
  assert.equal(isSafeGlobalAudioUrl('https://cdn.example.com/a.mp3'), true);

  let cssOffset = '0px';
  const visEvents: boolean[] = [];
  const fakeListeners = new Map<string, Set<EventListener>>();
  const emitFake = (type: string) => {
    fakeListeners.get(type)?.forEach((fn) => fn({ type } as Event));
  };
  const fakeAudio: AudioElementLike = {
    src: '',
    preload: 'none',
    currentTime: 0,
    duration: 300,
    playbackRate: 1,
    paused: true,
    load() {},
    async play() {
      this.paused = false;
      emitFake('play');
    },
    pause() {
      this.paused = true;
      emitFake('pause');
    },
    addEventListener(type, listener) {
      if (!fakeListeners.has(type)) fakeListeners.set(type, new Set());
      fakeListeners.get(type)!.add(listener);
    },
    removeEventListener(type, listener) {
      fakeListeners.get(type)?.delete(listener);
    },
  };

  let playerClock = 50000;
  const memP = new Map<string, string>();
  const pStore = createMediaProgressStore({
    nowFn: () => playerClock,
    throttleMs: PROGRESS_THROTTLE_MS,
    useIndexedDb: false,
    storage: {
      getItem: (k) => memP.get(k) ?? null,
      setItem: (k, v) => {
        memP.set(k, v);
      },
    },
  });
  const player = createGlobalAudioController({
    createAudio: () => fakeAudio,
    progressStore: pStore,
    setCssOffset: (v) => {
      cssOffset = v;
    },
    onVisibilityChange: (visible) => visEvents.push(visible),
  });

  // Reject http & video items strictly
  assert.equal(
    player.playTrack({ id: 'v1', kind: 'video', title: 'Video', showTitle: 'YT', videoId: 'aqz-KE-bpKQ', directAudioUrl: 'https://cdn.example.com/v.mp3' }),
    false,
    'video items must be rejected by Global Audio Player'
  );
  assert.equal(
    player.playTrack({ id: 'a-http', kind: 'audio', title: 'Bad', showTitle: 'Pod', directAudioUrl: 'http://cdn.example.com/a.mp3', durationSec: 120 }),
    false,
    'http audio URLs must be rejected'
  );
  assert.equal(cssOffset, '0px');

  // Play valid HTTPS audio with saved resume position + single-shot seek guard
  assert.equal(
    player.playTrack(
      { id: 'pod-1', kind: 'audio', title: 'Ep 1', showTitle: 'BBC 6 Min', directAudioUrl: 'https://cdn.example.com/ep1.mp3', durationSec: 300 },
      { resumeSec: 75 }
    ),
    true
  );
  assert.equal(cssOffset, MINI_PLAYER_OFFSET_PX, '--pa-mini-player-offset must equal 66px when visible');
  emitFake('loadedmetadata');
  assert.equal(fakeAudio.currentTime, 75, 'initial loadedmetadata must seek to saved resume position');
  fakeAudio.currentTime = 110;
  emitFake('loadedmetadata');
  assert.equal(fakeAudio.currentTime, 110, 'subsequent loadedmetadata/buffering must NOT re-seek back to 75');

  // Playback rate cycling: 1 -> 1.25 -> 1.5 -> 1
  assert.equal(player.cyclePlaybackRate(), 1.25);
  assert.equal(fakeAudio.playbackRate, 1.25);
  assert.equal(player.cyclePlaybackRate(), 1.5);
  assert.equal(player.cyclePlaybackRate(), 1);

  // Skip +15s and clamp to duration
  player.skipSeconds(15);
  assert.equal(fakeAudio.currentTime, 125);
  player.skipSeconds(500);
  assert.equal(fakeAudio.currentTime, 300);

  // Auto-pause on video interrupt saves progress (force=true)
  fakeAudio.currentTime = 140;
  player.pause('youtube-video');
  assert.equal(player.getSnapshot().isPlaying, false);
  assert.equal(pStore.getProgress('pod-1')?.positionSec, 140);

  // Switching track force-saves previous track, closing resets offset to 0px
  playerClock += 1000;
  player.playTrack({ id: 'pod-2', kind: 'audio', title: 'Ep 2', showTitle: 'BBC 6 Min', directAudioUrl: 'https://cdn.example.com/ep2.mp3', durationSec: 240 });
  fakeAudio.currentTime = 42;
  player.close();
  assert.equal(player.getSnapshot().isVisible, false);
  assert.equal(player.getSnapshot().activeTrack, null);
  assert.equal(cssOffset, '0px', 'closing mini-player must reset --pa-mini-player-offset to 0px');
  assert.equal(pStore.getProgress('pod-2')?.positionSec, 42);
  assert.deepEqual(visEvents, [true, false]);

  // 9. v44.2 Academic Reels deck & single-player guard checks
  const typedSample = sanitizeMediaIndexPayload(sample)!;
  const unsafeMediaSample = {
    ...typedSample,
    audioEpisodes: [
      ...typedSample.audioEpisodes,
      { ...typedSample.audioEpisodes[0], id: 'bad-http-reel', directAudioUrl: 'http://insecure.example.com/bad.mp3' },
    ],
    videoItems: [
      ...typedSample.videoItems,
      { ...typedSample.videoItems[0], id: 'bad-yt-reel', videoId: 'too-short' },
    ],
  };
  const mixedReels = buildAcademicReelsDeck(unsafeMediaSample, 'mix');
  assert.ok(mixedReels.length >= 6, 'mixed reels deck must combine curated + media slides');
  const seenReelIds = new Set<string>();
  for (let i = 0; i < mixedReels.length; i += 1) {
    const sl = mixedReels[i];
    assert.equal(seenReelIds.has(sl.id), false, `duplicate reel id: ${sl.id}`);
    seenReelIds.add(sl.id);
    if (i > 0) {
      assert.notEqual(
        sl.kind,
        mixedReels[i - 1].kind,
        `adjacent reels must not share kind at index ${i}: ${sl.kind}`
      );
    }
    if (sl.kind === 'audio') {
      assert.equal(sl.isFree, true);
      assert.equal(sl.isExternal, true);
      assert.equal(sl.episode.directAudioUrl.startsWith('https://'), true, 'audio reel must be HTTPS');
    }
    if (sl.kind === 'video') {
      assert.equal(sl.isFree, true);
      assert.equal(sl.isExternal, true);
      assert.equal(/^[a-zA-Z0-9_-]{11}$/.test(sl.video.videoId), true, 'video reel must have 11-char videoId');
    }
  }
  const slugSet = new Set<string>(INTERNAL_COURSE_SLUGS);
  const coveredSlugs = new Set<string>();
  for (const b of BAND_UPGRADE_REELS) {
    assert.ok(slugSet.has(b.courseSlug), `unknown courseSlug in band reel: ${b.courseSlug}`);
    assert.ok(b.vocab.word.trim().length > 0 && b.vocab.meaningEn.trim().length > 0);
    coveredSlugs.add(b.courseSlug);
  }
  for (const q of QUICK_QUIZ_REELS) {
    assert.ok(slugSet.has(q.courseSlug), `unknown courseSlug in quiz reel: ${q.courseSlug}`);
    assert.ok(q.correctIndex >= 0 && q.correctIndex < q.options.length);
  }
  assert.equal(coveredSlugs.size, 4, 'all 4 internal course slugs must be represented in Academic Reels');
  assert.equal(buildAcademicReelsDeck(typedSample, 'audio').every((s) => s.kind === 'audio'), true);
  assert.equal(buildAcademicReelsDeck(typedSample, 'video').every((s) => s.kind === 'video'), true);
  const reelsViewSrc = fs.readFileSync(path.resolve('src/components/AcademicReelsView.tsx'), 'utf8');
  assert.equal(reelsViewSrc.includes('IntersectionObserver'), true);
  assert.equal(reelsViewSrc.includes('threshold: [0.65]'), true);
  assert.equal(reelsViewSrc.includes('setPlayingVideoSlideId((cur) => (cur && cur !== id ? null : cur))'), true);
  assert.equal(reelsViewSrc.includes('Free · External'), true);
  assert.equal(reelsViewSrc.includes('requestGlobalAudioPause()'), true);

  // 10. v44.3 Cleanup, same-origin live media-index.json & clean fallback verification
  const publicIndexPath = path.resolve('public/media-index.json');
  assert.equal(fs.existsSync(publicIndexPath), true, 'public/media-index.json must exist');
  const publicRawText = fs.readFileSync(publicIndexPath, 'utf8');
  assert.equal(/http:\/\//i.test(publicRawText), false, 'public/media-index.json must contain zero http:// URLs');
  const publicSanitized = sanitizeMediaIndexPayload(JSON.parse(publicRawText));
  assert.ok(publicSanitized, 'public/media-index.json must pass sanitizeMediaIndexPayload');
  assert.equal(publicSanitized!.audioEpisodes.length, 48, 'public/media-index.json must have 48 audio episodes');
  assert.equal(publicSanitized!.videoItems.length, 24, 'public/media-index.json must have 24 video items');
  assert.equal(publicSanitized!.sha256_8, 'cd63a1cc', 'public/media-index.json sha256_8 must equal cd63a1cc');

  const fallbackSrc = fs.readFileSync(path.resolve('src/services/mediaFallbackSample.ts'), 'utf8');
  for (const banned of [
    'Big Buck Bunny',
    'Starter placeholder',
    'Sample Video Player Preview',
    'YouTube Player API Demo Reference',
    'verify the zero-preload',
    'aqz-KE-bpKQ',
    'M7lc1UVf-VE',
  ]) {
    assert.equal(fallbackSrc.includes(banned), false, `mediaFallbackSample.ts must not contain "${banned}"`);
  }

  const mediaViewSrc = fs.readFileSync(path.resolve('src/components/MediaLibraryView.tsx'), 'utf8');
  assert.equal(mediaViewSrc.includes('Starter Sample'), false, 'MediaLibraryView must remove top Starter Sample badge row');
  assert.equal(mediaViewSrc.includes('Cached · Offline'), false, 'MediaLibraryView must remove top cache badge row');
  assert.equal(mediaViewSrc.includes('RotateCw'), true, 'MediaLibraryView must use RotateCw icon button');
  assert.equal(mediaViewSrc.includes('flex items-center gap-2'), true, 'Refresh must sit inline with search input');
  assert.equal(mediaViewSrc.includes('Free · External'), true, 'Card-level Free · External badges must remain');

  const coursesHubSrc = fs.readFileSync(path.resolve('src/components/CoursesHub.tsx'), 'utf8');
  assert.equal(coursesHubSrc.includes('Free external podcasts & playlists'), false, 'CoursesHub subtitle must be removed');
  assert.equal(coursesHubSrc.includes('<h1'), false, 'CoursesHub large Courses heading must be removed');
  assert.equal(coursesHubSrc.includes("label: 'Courses'"), true);
  assert.equal(coursesHubSrc.includes("label: 'Free Media'"), true);
  assert.equal(coursesHubSrc.includes("label: 'Reels'"), true);

  const clientSrc = fs.readFileSync(path.resolve('src/services/mediaLibraryClient.ts'), 'utf8');
  assert.equal(clientSrc.includes("SAME_ORIGIN_MEDIA_INDEX_URL = './media-index.json'"), true);
  assert.ok(
    clientSrc.indexOf('getConfiguredMediaIndexUrl()') < clientSrc.indexOf('candidates.push(SAME_ORIGIN_MEDIA_INDEX_URL)'),
    'VITE_MEDIA_INDEX_URL must take priority before ./media-index.json'
  );

  // 11. v44.4 Reels Focus Mode, Full-Width Cards, Real YT Thumbnails, Emoji Scrub & Zero Inner Scroll
  const deckSrc = fs.readFileSync(path.resolve('src/data/academicReelsDeck.ts'), 'utf8');
  assert.equal(deckSrc.includes('contend that'), true, 'Quiz deck must spell "contend that"');
  assert.equal(deckSrc.includes('content that'), false, 'Quiz deck must not misspell "content that"');

  const videoPlayerSrc = fs.readFileSync(path.resolve('src/components/AcademicVideoPlayer.tsx'), 'utf8');
  const ytApiSrc = fs.readFileSync(path.resolve('src/services/youtubeIframeApi.ts'), 'utf8');
  const indexHtmlSrc = fs.readFileSync(path.resolve('index.html'), 'utf8');

  assert.equal(reelsViewSrc.includes('Lite facade · unmounts on scroll'), false, 'Dev text must be removed');
  assert.equal(videoPlayerSrc.includes('https://i.ytimg.com/vi/'), true, 'Video player must show real YT thumbnails');
  assert.equal(videoPlayerSrc.includes('hqdefault.jpg'), true, 'Video thumbnails must use hqdefault.jpg');
  assert.equal(reelsViewSrc.includes('stripExternalEmojis'), true, 'External titles/summaries must be emoji-scrubbed');
  assert.equal(reelsViewSrc.includes('264px'), false, 'Reels must use flexbox instead of hardcoded 264px calc');
  assert.equal(reelsViewSrc.includes('max-h-[580px]'), false, 'Reels must not hard-cap height at 580px');
  assert.equal(reelsViewSrc.includes('no-scrollbar'), true, 'Reels scroller must hide scrollbar');
  assert.equal(reelsViewSrc.includes('ArrowLeft'), true, 'Reels compact top bar must include back button');
  assert.equal(reelsViewSrc.includes('absolute top-2 inset-x-3 z-30'), true, 'Toast must float without layout shift');
  // Strictly 1 overflow-y-auto in AcademicReelsView (the outer snap scroller ONLY — zero inner card scroll!)
  const overflowAutoCount = (reelsViewSrc.match(/overflow-y-auto/g) || []).length;
  assert.equal(overflowAutoCount, 1, `AcademicReelsView must have exactly 1 overflow-y-auto (got ${overflowAutoCount})`);
  assert.equal(coursesHubSrc.includes('isReelsFocus'), true, 'CoursesHub must enable Reels focus mode');
  assert.equal(coursesHubSrc.includes("document.body.style.overflow = 'hidden'"), true, 'Reels focus mode must lock body scroll');
  assert.equal(coursesHubSrc.includes('prevExploreSub'), true, 'CoursesHub must return to previous Explore tab on back');

  // Verify emoji stripper clears real BBC YouTube emoji sequences cleanly
  assert.equal(
    sanitizeVideoText('Do you meet up? 👨‍👨‍👦💖 | Real Easy English ⏲️❄️✨'),
    'Do you meet up? | Real Easy English'
  );

  // 12. v44.5 Unified AcademicVideoPlayer & Lazy Official YouTube IFrame Player API
  assert.equal(indexHtmlSrc.includes('youtube.com/iframe_api'), false, 'index.html must NOT preload iframe_api');
  assert.equal(ytApiSrc.includes('https://www.youtube.com/iframe_api'), true, 'loader must inject official YT API');
  assert.equal(ytApiSrc.includes('onYouTubeIframeAPIReady'), true, 'loader must handle onYouTubeIframeAPIReady');
  assert.equal(ytApiSrc.includes('inflightPromise = null'), true, 'loader must reset promise on error/timeout for retry');

  for (const required of [
    'controls: 0',
    'rel: 0',
    'playsinline: 1',
    'iv_load_policy: 3',
    'disablekb: 1',
    'enablejsapi: 1',
    'fs: 0',
    'origin: window.location.origin',
    'autoplay: 1',
    'p.destroy()',
    'setInterval(tick, 250)',
    'stopPolling()',
    'isSafeMediaHttpsUrl(source.srcUrl)',
    'requestGlobalAudioPause()',
    'type="range"',
    'handleSkip(-10)',
    'handleSkip(10)',
    'PLAYBACK_RATES',
    'handleToggleMute',
  ]) {
    assert.equal(videoPlayerSrc.includes(required), true, `AcademicVideoPlayer missing: ${required}`);
  }
  for (const banned of ['modestbranding', 'piped', 'invidious', 'yt-dlp', 'youtube-nocookie']) {
    assert.equal(videoPlayerSrc.toLowerCase().includes(banned), false, `AcademicVideoPlayer must not include "${banned}"`);
  }
  // Ensure controls are placed strictly BELOW the aspect-video frame (not overlaid inside iframe container)
  const frameIdx = videoPlayerSrc.indexOf('<div ref={ytHostRef}');
  const barIdx = videoPlayerSrc.indexOf('type="range"');
  assert.ok(frameIdx > 0 && barIdx > frameIdx, 'Control bar must render strictly below video frame');

  // Verify both consumers switched to AcademicVideoPlayer with zero direct iframe tags
  assert.equal(reelsViewSrc.includes('<AcademicVideoPlayer'), true);
  assert.equal(mediaViewSrc.includes('<AcademicVideoPlayer'), true);
  assert.equal(reelsViewSrc.includes('<iframe'), false, 'AcademicReelsView must not render raw iframes');
  assert.equal(mediaViewSrc.includes('<iframe'), false, 'MediaLibraryView must not render raw iframes');

  // Verify raw URL scrubbing (e.g. https://bbc.in/4tNbj0Z)
  assert.equal(
    stripRawUrls('Watch full guide https://bbc.in/4tNbj0Z and http://example.com/a now'),
    'Watch full guide and now'
  );
  assert.equal(
    sanitizeVideoText('How to love winter ⏲️ (https://bbc.in/4tNbj0Z)'),
    'How to love winter'
  );

  console.log('ALL v44.0 + v44.1 + v44.2 + v44.3 + v44.4 + v44.5 MEDIA LIBRARY, MINI-PLAYER, REELS & VIDEO PLAYER TESTS PASSED!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
