#!/usr/bin/env node
// Standalone Media Library Index Builder (v44.0)
// - Builds an isolated R2-ready static JSON snapshot (`courses/v1/media-index.json`)
// - Fetches official public HTTPS RSS podcast feeds and official YouTube Atom playlist feeds
// - Strict separation: kind: 'audio' (directAudioUrl HTTPS only) vs kind: 'video' (videoId only)
// - Audio probe: HEAD first, automatic GET Range: bytes=0-0 fallback on 403/405/501
// - Never stores full copyrighted transcripts (keeps short cleaned summary + official source/transcript URL only)
// - Flags: --dry-run | --offline-sample | --out <path> | --max-items <1..15>

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const MEDIA_INDEX_SCHEMA_VERSION = 1;
export const DEFAULT_MAX_ITEMS_PER_SOURCE = 12;
export const HARD_MAX_ITEMS_PER_SOURCE = 15;
export const MAX_SUMMARY_CHARS = 280;
export const MAX_FEED_BYTES = 4 * 1024 * 1024;
export const DEFAULT_TIMEOUT_MS = 7000;
const YOUTUBE_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

// Official curated English learning sources (zero unofficial scraping)
export const CURATED_PODCAST_SOURCES = [
  {
    id: 'bbc-6-min-english',
    title: 'BBC 6 Minute English',
    publisher: 'BBC Learning English',
    level: 'B1–B2',
    category: 'listening',
    rssUrl: 'https://podcasts.files.bbci.co.uk/p02pc9tn.rss',
    sourceUrl: 'https://www.bbc.co.uk/learningenglish/english/features/6-minute-english',
    itunesId: '1057255460',
  },
  {
    id: 'bbc-english-we-speak',
    title: 'The English We Speak',
    publisher: 'BBC Learning English',
    level: 'B1–C1',
    category: 'vocab',
    rssUrl: 'https://podcasts.files.bbci.co.uk/p02pc9zn.rss',
    sourceUrl: 'https://www.bbc.co.uk/learningenglish/english/features/the-english-we-speak',
    itunesId: '262026989',
  },
  {
    id: 'ielts-speaking-success',
    title: 'IELTS Speaking for Success',
    publisher: 'Success with IELTS',
    level: 'B2–C1',
    category: 'speaking',
    rssUrl: '',
    sourceUrl: 'https://successwithielts.com/',
    itunesId: '1488201401',
  },
  {
    id: 'ted-talks-daily',
    title: 'TED Talks Daily',
    publisher: 'TED',
    level: 'B2–C1',
    category: 'listening',
    rssUrl: 'https://feeds.feedburner.com/TEDTalks_audio',
    sourceUrl: 'https://www.ted.com/podcasts/ted-talks-daily',
    itunesId: '160904630',
  },
];

// Official public YouTube playlist Atom feeds (no youtubei scraping)
export const CURATED_YOUTUBE_PLAYLISTS = [
  {
    id: 'bbc-6min-video-playlist',
    title: '6 Minute English Highlights',
    publisher: 'BBC Learning English',
    level: 'B1–B2',
    category: 'listening',
    playlistId: 'PLcetZ6gSk96-FECmH9l7Vlx5VDigvgZpt',
    sourceUrl: 'https://www.youtube.com/playlist?list=PLcetZ6gSk96-FECmH9l7Vlx5VDigvgZpt',
  },
  {
    id: 'bbc-pronunciation-playlist',
    title: 'English Pronunciation Workshop',
    publisher: 'BBC Learning English',
    level: 'A2–B2',
    category: 'speaking',
    playlistId: 'PLcetZ6gSk96-GbYhcN0KkEgSYJJv0ARqY',
    sourceUrl: 'https://www.youtube.com/playlist?list=PLcetZ6gSk96-GbYhcN0KkEgSYJJv0ARqY',
  },
];

function isPrivateOrForbiddenHost(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (
    h === 'localhost' ||
    h === 'localhost.localdomain' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.endsWith('.localhost') ||
    h === 'metadata.google.internal' ||
    h === '169.254.169.254'
  ) {
    return true;
  }

  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
  }

  if (h.includes(':')) {
    if (
      h === '::1' ||
      h === '::' ||
      h.startsWith('fc') ||
      h.startsWith('fd') ||
      h.startsWith('fe80') ||
      h.startsWith('::ffff:')
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Strict HTTPS URL validator. Rejects http://, credentials, non-443 ports, and private/loopback hosts.
 */
export function validateSafeHttpsUrl(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1200) return null;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port && parsed.port !== '443') return null;
  if (isPrivateOrForbiddenHost(parsed.hostname)) return null;
  return parsed.toString();
}

export function decodeXmlEntities(input) {
  return String(input || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    });
}

/**
 * Strips HTML tags and caps summary text so copyrighted transcripts are never embedded.
 */
export function stripHtmlAndTruncate(raw, maxLen = MAX_SUMMARY_CHARS) {
  const decoded = decodeXmlEntities(raw);
  const plain = decoded
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const limit = Math.max(40, Math.min(MAX_SUMMARY_CHARS, Number(maxLen) || MAX_SUMMARY_CHARS));
  if (plain.length <= limit) return plain;
  const bodyLimit = Math.max(1, limit - 3);
  const sliced = plain.slice(0, bodyLimit);
  const lastSpace = sliced.lastIndexOf(' ');
  return `${(lastSpace > bodyLimit * 0.65 ? sliced.slice(0, lastSpace) : sliced).trim()}...`;
}

export function parseDurationSeconds(raw) {
  const str = String(raw || '').trim();
  if (!str) return 0;
  if (/^\d+$/.test(str)) return Math.max(0, Number.parseInt(str, 10));
  const parts = str
    .split(':')
    .map((p) => Number.parseInt(p, 10))
    .filter((n) => Number.isFinite(n) && n >= 0);
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function readTag(block, tagName) {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = re.exec(block);
  return m ? decodeXmlEntities(m[1]).trim() : '';
}

function readAttr(block, tagName, attrName) {
  const re = new RegExp(`<${tagName}\\s[^>]*\\b${attrName}\\s*=\\s*["']([^"']+)["'][^>]*\\/?>`, 'i');
  const m = re.exec(block);
  return m ? decodeXmlEntities(m[1]).trim() : '';
}

function stableItemId(prefix, seed) {
  const digest = crypto.createHash('sha256').update(String(seed || '')).digest('hex').slice(0, 10);
  return `${prefix}-${digest}`;
}

/**
 * Pure RSS XML parser for audio podcasts (`kind: 'audio'`).
 * Enforces HTTPS-only `directAudioUrl`, short description cap, and zero full transcript bodies.
 */
export function parseRssFeedXml(xml, showMeta, maxItems = DEFAULT_MAX_ITEMS_PER_SOURCE) {
  const cap = Math.max(1, Math.min(HARD_MAX_ITEMS_PER_SOURCE, Number(maxItems) || DEFAULT_MAX_ITEMS_PER_SOURCE));
  const safeXml = String(xml || '');
  const itemMatches = safeXml.match(/<item\b[\s\S]*?<\/item>/gi) || [];

  const channelDesc = stripHtmlAndTruncate(readTag(safeXml.split(/<item\b/i)[0] || '', 'description'), 220);
  const channelTitle = stripHtmlAndTruncate(readTag(safeXml.split(/<item\b/i)[0] || '', 'title'), 100);
  const imageUrl =
    validateSafeHttpsUrl(readAttr(safeXml.split(/<item\b/i)[0] || '', 'itunes:image', 'href')) ||
    validateSafeHttpsUrl(readTag(safeXml.split(/<item\b/i)[0] || '', 'url')) ||
    undefined;

  const episodes = [];
  const seenUrls = new Set();

  for (const itemXml of itemMatches) {
    if (episodes.length >= cap) break;
    const rawEnclosureUrl = readAttr(itemXml, 'enclosure', 'url');
    const safeAudioUrl = validateSafeHttpsUrl(rawEnclosureUrl);
    // Reject non-HTTPS, missing, or invalid audio URLs immediately
    if (!safeAudioUrl || seenUrls.has(safeAudioUrl)) continue;
    seenUrls.add(safeAudioUrl);

    const title = stripHtmlAndTruncate(readTag(itemXml, 'title'), 120) || 'Untitled Episode';
    const rawDesc = readTag(itemXml, 'itunes:summary') || readTag(itemXml, 'description') || '';
    const summary = stripHtmlAndTruncate(rawDesc, MAX_SUMMARY_CHARS);
    const pubRaw = readTag(itemXml, 'pubDate');
    const parsedTime = pubRaw ? Date.parse(pubRaw) : NaN;
    const publishedAt = Number.isFinite(parsedTime) ? new Date(parsedTime).toISOString() : undefined;
    const durationSec = parseDurationSeconds(readTag(itemXml, 'itunes:duration'));
    const sourceUrl = validateSafeHttpsUrl(readTag(itemXml, 'link')) || validateSafeHttpsUrl(showMeta.sourceUrl) || undefined;
    const rawTranscriptRef = readAttr(itemXml, 'podcast:transcript', 'url');
    const transcriptUrl = validateSafeHttpsUrl(rawTranscriptRef) || undefined;
    const guid = readTag(itemXml, 'guid') || safeAudioUrl;

    episodes.push({
      id: stableItemId(showMeta.id || 'pod', guid),
      kind: 'audio',
      showId: showMeta.id,
      showTitle: showMeta.title || channelTitle || 'Podcast',
      title,
      summary,
      directAudioUrl: safeAudioUrl,
      durationSec,
      ...(publishedAt ? { publishedAt } : {}),
      ...(sourceUrl ? { sourceUrl } : {}),
      ...(transcriptUrl ? { transcriptUrl } : {}),
      isFree: true,
      isExternal: true,
    });
  }

  return {
    show: {
      id: showMeta.id,
      kind: 'audio',
      title: showMeta.title || channelTitle || 'Podcast',
      publisher: showMeta.publisher || 'External RSS',
      level: showMeta.level || 'B1–C1',
      category: showMeta.category || 'listening',
      summary: channelDesc || showMeta.summary || 'Official external podcast feed.',
      sourceUrl: validateSafeHttpsUrl(showMeta.sourceUrl) || undefined,
      ...(imageUrl ? { artworkUrl: imageUrl } : {}),
      isFree: true,
      isExternal: true,
      episodeCount: episodes.length,
    },
    episodes,
  };
}

/**
 * Pure YouTube Atom XML parser (`kind: 'video'`, strictly 11-char `videoId`, zero `directAudioUrl`).
 */
export function parseYouTubeAtomXml(xml, playlistMeta, maxItems = DEFAULT_MAX_ITEMS_PER_SOURCE) {
  const cap = Math.max(1, Math.min(HARD_MAX_ITEMS_PER_SOURCE, Number(maxItems) || DEFAULT_MAX_ITEMS_PER_SOURCE));
  const safeXml = String(xml || '');
  const entries = safeXml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
  const videos = [];
  const seenIds = new Set();

  for (const entryXml of entries) {
    if (videos.length >= cap) break;
    const videoId = readTag(entryXml, 'yt:videoId');
    if (!YOUTUBE_VIDEO_ID_RE.test(videoId) || seenIds.has(videoId)) continue;
    seenIds.add(videoId);

    const title = stripHtmlAndTruncate(readTag(entryXml, 'title'), 120) || 'Lesson Video';
    const summary = stripHtmlAndTruncate(readTag(entryXml, 'media:description'), 220);
    const pubRaw = readTag(entryXml, 'published');
    const parsedTime = pubRaw ? Date.parse(pubRaw) : NaN;
    const publishedAt = Number.isFinite(parsedTime) ? new Date(parsedTime).toISOString() : undefined;

    videos.push({
      id: `yt-${videoId}`,
      kind: 'video',
      playlistId: playlistMeta.id,
      playlistTitle: playlistMeta.title,
      title,
      summary,
      videoId,
      durationSec: 0,
      ...(publishedAt ? { publishedAt } : {}),
      sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
      isFree: true,
      isExternal: true,
    });
  }

  return {
    playlist: {
      id: playlistMeta.id,
      kind: 'video',
      title: playlistMeta.title,
      publisher: playlistMeta.publisher || 'YouTube',
      level: playlistMeta.level || 'B1–C1',
      category: playlistMeta.category || 'listening',
      summary: playlistMeta.summary || 'Curated public YouTube lesson playlist.',
      sourceUrl: validateSafeHttpsUrl(playlistMeta.sourceUrl) || undefined,
      isFree: true,
      isExternal: true,
      videoCount: videos.length,
    },
    videos,
  };
}

/**
 * Probes an audio URL with HEAD first; if server rejects HEAD with 403/405/501,
 * falls back automatically to GET with `Range: bytes=0-0`.
 */
export async function probeAudioUrl(rawUrl, fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const safeUrl = validateSafeHttpsUrl(rawUrl);
  if (!safeUrl) {
    return { ok: false, method: 'INVALID', status: 0, finalUrl: null };
  }

  const runProbe = async (method, extraHeaders = {}) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(safeUrl, {
        method,
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent': 'PremiumAcademicMediaIndexer/1.0',
          ...extraHeaders,
        },
      });
      const finalUrl = res.url ? validateSafeHttpsUrl(res.url) : safeUrl;
      if (res.body && typeof res.body.cancel === 'function') {
        try {
          await res.body.cancel();
        } catch {
          // Ignore cancel errors
        }
      }
      return {
        status: Number(res.status || 0),
        ok: Boolean(res.ok && finalUrl),
        finalUrl,
        contentType: String(res.headers?.get?.('content-type') || '').toLowerCase(),
      };
    } catch {
      return { status: 0, ok: false, finalUrl: null, contentType: '' };
    } finally {
      clearTimeout(timer);
    }
  };

  const headRes = await runProbe('HEAD');
  if (headRes.ok) {
    return { ok: true, method: 'HEAD', status: headRes.status, finalUrl: headRes.finalUrl };
  }

  // Fallback for podcast CDNs that reject HEAD (403, 405, 501)
  if (headRes.status === 403 || headRes.status === 405 || headRes.status === 501) {
    const rangeRes = await runProbe('GET', { Range: 'bytes=0-0' });
    const accepted =
      rangeRes.ok || rangeRes.status === 206 || (rangeRes.status >= 200 && rangeRes.status < 300);
    return {
      ok: Boolean(accepted && rangeRes.finalUrl),
      method: 'GET_RANGE',
      status: rangeRes.status,
      finalUrl: rangeRes.finalUrl,
    };
  }

  return { ok: false, method: 'HEAD', status: headRes.status, finalUrl: headRes.finalUrl };
}

function canonicalStringifyForHash(payload) {
  const clone = { ...payload };
  delete clone.sha256_8;
  return JSON.stringify(clone);
}

export function computeSha256_8(payload) {
  return crypto
    .createHash('sha256')
    .update(canonicalStringifyForHash(payload), 'utf8')
    .digest('hex')
    .slice(0, 8);
}

async function resolveItunesRssUrl(itunesId, fetchImpl = fetch) {
  if (!itunesId) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
    try {
      const res = await fetchImpl(
        `https://itunes.apple.com/lookup?id=${encodeURIComponent(itunesId)}&entity=podcast`,
        { signal: controller.signal }
      );
      if (!res.ok) return null;
      const json = await res.json();
      const feedUrl = json?.results?.[0]?.feedUrl;
      return validateSafeHttpsUrl(feedUrl);
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

async function fetchBoundedText(url, fetchImpl = fetch) {
  const safeUrl = validateSafeHttpsUrl(url);
  if (!safeUrl) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
  try {
    const res = await fetchImpl(safeUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'PremiumAcademicMediaIndexer/1.0',
        Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*',
      },
    });
    if (!res.ok) return null;
    if (res.url && !validateSafeHttpsUrl(res.url)) return null;
    const len = Number(res.headers?.get?.('content-length') || '0');
    if (len > MAX_FEED_BYTES) return null;
    const txt = await res.text();
    return txt.length <= MAX_FEED_BYTES ? txt : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Deterministic offline sample for tests and dry-run verification without network access.
 * Uses strictly separated `kind: 'audio'` and `kind: 'video'` with short summaries only.
 */
export function buildOfflineSampleIndex(generatedAt = new Date().toISOString()) {
  const shows = [
    {
      id: 'bbc-6-min-english',
      kind: 'audio',
      title: 'BBC 6 Minute English',
      publisher: 'BBC Learning English',
      level: 'B1–B2',
      category: 'listening',
      summary: 'Short topical discussions explaining everyday English vocabulary in six minutes.',
      sourceUrl: 'https://www.bbc.co.uk/learningenglish/english/features/6-minute-english',
      isFree: true,
      isExternal: true,
      episodeCount: 2,
    },
    {
      id: 'ielts-speaking-success',
      kind: 'audio',
      title: 'IELTS Speaking for Success',
      publisher: 'Success with IELTS',
      level: 'B2–C1',
      category: 'speaking',
      summary: 'Natural model answers, idioms, and phrasing breakdowns for IELTS Speaking Parts 1–3.',
      sourceUrl: 'https://successwithielts.com/',
      isFree: true,
      isExternal: true,
      episodeCount: 1,
    },
  ];

  const audioEpisodes = [
    {
      id: 'bbc6-sample-1',
      kind: 'audio',
      showId: 'bbc-6-min-english',
      showTitle: 'BBC 6 Minute English',
      title: 'Sample Episode: Building Clear Academic Arguments',
      summary: 'Practice listening for signposting language and balanced viewpoints in short discussions.',
      directAudioUrl: 'https://downloads.bbc.co.uk/learningenglish/features/6min/sample_arguments.mp3',
      durationSec: 365,
      publishedAt: '2026-12-01T08:00:00.000Z',
      sourceUrl: 'https://www.bbc.co.uk/learningenglish/english/features/6-minute-english',
      transcriptUrl: 'https://www.bbc.co.uk/learningenglish/english/features/6-minute-english',
      isFree: true,
      isExternal: true,
    },
    {
      id: 'bbc6-sample-2',
      kind: 'audio',
      showId: 'bbc-6-min-english',
      showTitle: 'BBC 6 Minute English',
      title: 'Sample Episode: Everyday Collocations at Work',
      summary: 'Focus on natural verb-noun collocations for clear professional English speaking.',
      directAudioUrl: 'https://downloads.bbc.co.uk/learningenglish/features/6min/sample_collocations.mp3',
      durationSec: 372,
      publishedAt: '2026-11-24T08:00:00.000Z',
      sourceUrl: 'https://www.bbc.co.uk/learningenglish/english/features/6-minute-english',
      isFree: true,
      isExternal: true,
    },
    {
      id: 'ielts-sp-sample-1',
      kind: 'audio',
      showId: 'ielts-speaking-success',
      showTitle: 'IELTS Speaking for Success',
      title: 'Sample Episode: Describing Cities and Public Spaces',
      summary: 'Band 7–8 paraphrasing ideas for Part 2 cue cards on places and urban life.',
      directAudioUrl: 'https://successwithielts.com/media/sample_cities.mp3',
      durationSec: 1120,
      publishedAt: '2026-12-05T10:00:00.000Z',
      sourceUrl: 'https://successwithielts.com/',
      isFree: true,
      isExternal: true,
    },
  ];

  const playlists = [
    {
      id: 'bbc-6min-video-playlist',
      kind: 'video',
      title: '6 Minute English Highlights',
      publisher: 'BBC Learning English',
      level: 'B1–B2',
      category: 'listening',
      summary: 'Curated free YouTube playlist for concise listening and note-taking practice.',
      sourceUrl: 'https://www.youtube.com/playlist?list=PLcetZ6gSk96-FECmH9l7Vlx5VDigvgZpt',
      isFree: true,
      isExternal: true,
      videoCount: 2,
    },
  ];

  const videoItems = [
    {
      id: 'yt-aqz-KE-bpKQ',
      kind: 'video',
      playlistId: 'bbc-6min-video-playlist',
      playlistTitle: '6 Minute English Highlights',
      title: 'Sample Playlist Lesson 1: Active Listening',
      summary: 'Watch inside the lightweight facade player and mark complete when finished.',
      videoId: 'aqz-KE-bpKQ',
      durationSec: 596,
      publishedAt: '2026-12-02T09:00:00.000Z',
      sourceUrl: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
      isFree: true,
      isExternal: true,
    },
    {
      id: 'yt-M7lc1UVf-VE',
      kind: 'video',
      playlistId: 'bbc-6min-video-playlist',
      playlistTitle: '6 Minute English Highlights',
      title: 'Sample Playlist Lesson 2: Structured Responses',
      summary: 'Short video guide demonstrating coherent phrasing and pacing.',
      videoId: 'M7lc1UVf-VE',
      durationSec: 420,
      publishedAt: '2026-11-28T09:00:00.000Z',
      sourceUrl: 'https://www.youtube.com/watch?v=M7lc1UVf-VE',
      isFree: true,
      isExternal: true,
    },
  ];

  const base = {
    schemaVersion: MEDIA_INDEX_SCHEMA_VERSION,
    generatedAt,
    shows,
    audioEpisodes,
    playlists,
    videoItems,
  };
  return { ...base, sha256_8: computeSha256_8(base) };
}

export async function buildLiveMediaIndex(options = {}) {
  const maxItems = Math.max(
    1,
    Math.min(HARD_MAX_ITEMS_PER_SOURCE, Number(options.maxItems) || DEFAULT_MAX_ITEMS_PER_SOURCE)
  );
  const fetchImpl = options.fetchImpl || fetch;
  const skipProbe = Boolean(options.skipProbe);
  const shows = [];
  const audioEpisodes = [];
  const playlists = [];
  const videoItems = [];
  const stats = {
    feedsOk: 0,
    feedsFailed: 0,
    probedHeadOk: 0,
    probedRangeFallbackOk: 0,
    droppedAudioBroken: 0,
    playlistsOk: 0,
    playlistsFailed: 0,
  };

  for (const src of CURATED_PODCAST_SOURCES) {
    let rssUrl = validateSafeHttpsUrl(src.rssUrl);
    if (!rssUrl && src.itunesId) {
      rssUrl = await resolveItunesRssUrl(src.itunesId, fetchImpl);
    }
    if (!rssUrl) {
      stats.feedsFailed += 1;
      continue;
    }
    const xml = await fetchBoundedText(rssUrl, fetchImpl);
    if (!xml) {
      stats.feedsFailed += 1;
      continue;
    }
    const parsed = parseRssFeedXml(xml, src, maxItems);
    const verified = [];
    for (const ep of parsed.episodes) {
      if (skipProbe) {
        verified.push(ep);
        continue;
      }
      const probe = await probeAudioUrl(ep.directAudioUrl, fetchImpl);
      if (probe.ok) {
        if (probe.method === 'HEAD') stats.probedHeadOk += 1;
        if (probe.method === 'GET_RANGE') stats.probedRangeFallbackOk += 1;
        verified.push({ ...ep, directAudioUrl: probe.finalUrl || ep.directAudioUrl });
      } else {
        stats.droppedAudioBroken += 1;
      }
    }
    if (verified.length > 0) {
      stats.feedsOk += 1;
      shows.push({ ...parsed.show, episodeCount: verified.length });
      audioEpisodes.push(...verified);
    } else {
      stats.feedsFailed += 1;
    }
  }

  for (const pl of CURATED_YOUTUBE_PLAYLISTS) {
    const atomUrl = `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(pl.playlistId)}`;
    const xml = await fetchBoundedText(atomUrl, fetchImpl);
    if (!xml) {
      stats.playlistsFailed += 1;
      continue;
    }
    const parsed = parseYouTubeAtomXml(xml, pl, maxItems);
    if (parsed.videos.length > 0) {
      stats.playlistsOk += 1;
      playlists.push(parsed.playlist);
      videoItems.push(...parsed.videos);
    } else {
      stats.playlistsFailed += 1;
    }
  }

  const base = {
    schemaVersion: MEDIA_INDEX_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    shows,
    audioEpisodes,
    playlists,
    videoItems,
  };
  return {
    index: { ...base, sha256_8: computeSha256_8(base) },
    stats,
  };
}

function parseCliArgs(argv) {
  const args = {
    dryRun: false,
    offlineSample: false,
    outPath: path.resolve('out', 'media-index.json'),
    maxItems: DEFAULT_MAX_ITEMS_PER_SOURCE,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const tok = argv[i];
    if (tok === '--dry-run') args.dryRun = true;
    else if (tok === '--offline-sample') args.offlineSample = true;
    else if (tok === '--out' && argv[i + 1]) {
      args.outPath = path.resolve(argv[i + 1]);
      i += 1;
    } else if (tok === '--max-items' && argv[i + 1]) {
      args.maxItems = Math.max(1, Math.min(HARD_MAX_ITEMS_PER_SOURCE, Number(argv[i + 1]) || DEFAULT_MAX_ITEMS_PER_SOURCE));
      i += 1;
    }
  }
  return args;
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  let index;
  let stats = null;

  if (args.offlineSample) {
    index = buildOfflineSampleIndex();
  } else {
    const res = await buildLiveMediaIndex({ maxItems: args.maxItems });
    index = res.index;
    stats = res.stats;
  }

  const serialized = JSON.stringify(index, null, 2);
  const bytes = Buffer.byteLength(serialized, 'utf8');

  console.log(
    JSON.stringify({
      mode: args.offlineSample ? 'offline-sample' : 'live',
      dryRun: args.dryRun,
      schemaVersion: index.schemaVersion,
      sha256_8: index.sha256_8,
      shows: index.shows.length,
      audioEpisodes: index.audioEpisodes.length,
      playlists: index.playlists.length,
      videoItems: index.videoItems.length,
      bytes,
      ...(stats ? { stats } : {}),
    })
  );

  if (!args.dryRun) {
    fs.mkdirSync(path.dirname(args.outPath), { recursive: true });
    fs.writeFileSync(args.outPath, serialized, 'utf8');
    console.log(`Wrote ${args.outPath} (${bytes} bytes)`);
  }
}

const isEntrypoint =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  main().catch((err) => {
    console.error('build_media_index failed:', err?.message || err);
    process.exit(1);
  });
}
