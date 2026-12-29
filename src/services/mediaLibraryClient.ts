// Free Media Library Index Client & Cache Machine (v44.3)
// - Priority order:
//   (1) VITE_MEDIA_INDEX_URL (optional R2 CDN for weekly live updates)
//   (2) ./media-index.json (same-origin bundle in dist/, zero CORS, lazy-fetched on open)
//   (3) mediaFallbackSample.ts (dynamic import last-resort offline directory)
// - Strict HTTPS validation, sha256_8 sanitization & audio/video separation guards on all payloads
import type {
  MediaAudioEpisode,
  MediaIndexPayload,
  MediaLibraryFetchResult,
  MediaVideoItem,
} from '../types/mediaLibrary';

const CACHE_STORAGE_KEY = 'pa_media_index_cache_v1';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours fresh window
const FETCH_TIMEOUT_MS = 3500;
const YOUTUBE_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const SAFE_SHA_RE = /^[a-zA-Z0-9_-]{0,16}$/;

export const SAME_ORIGIN_MEDIA_INDEX_URL = './media-index.json';

interface CachedMediaEntry {
  url: string;
  etag?: string;
  sha256_8: string;
  cachedAt: number;
  index: MediaIndexPayload;
}

export function isSafeMediaHttpsUrl(raw: string | null | undefined): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1200) return false;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:') return false;
    if (u.username || u.password) return false;
    if (u.port && u.port !== '443') return false;
    const h = u.hostname.toLowerCase();
    if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return false;
    return true;
  } catch {
    return false;
  }
}

export function buildYoutubeNoCookieEmbedUrl(videoId: string): string | null {
  if (!YOUTUBE_VIDEO_ID_RE.test(String(videoId || '').trim())) return null;
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId.trim())}?playsinline=1&rel=0&modestbranding=1`;
}

/**
 * Validates and sanitizes an incoming media index JSON so audio and video items remain strictly separated.
 */
export function sanitizeMediaIndexPayload(raw: unknown): MediaIndexPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (Number(obj.schemaVersion) !== 1) return null;
  if (!Array.isArray(obj.shows) || !Array.isArray(obj.audioEpisodes)) return null;
  if (!Array.isArray(obj.playlists) || !Array.isArray(obj.videoItems)) return null;

  const audioEpisodes: MediaAudioEpisode[] = [];
  for (const item of obj.audioEpisodes) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const url = typeof rec.directAudioUrl === 'string' ? rec.directAudioUrl.trim() : '';
    if (rec.kind !== 'audio') continue;
    if (url && !isSafeMediaHttpsUrl(url)) continue;
    audioEpisodes.push({
      id: String(rec.id || '').trim(),
      kind: 'audio',
      showId: String(rec.showId || '').trim(),
      showTitle: String(rec.showTitle || 'Podcast').trim(),
      title: String(rec.title || 'Episode').trim(),
      summary: String(rec.summary || '').slice(0, 280),
      directAudioUrl: url,
      durationSec: Math.max(0, Math.floor(Number(rec.durationSec) || 0)),
      ...(typeof rec.publishedAt === 'string' ? { publishedAt: rec.publishedAt } : {}),
      ...(typeof rec.sourceUrl === 'string' && isSafeMediaHttpsUrl(rec.sourceUrl)
        ? { sourceUrl: rec.sourceUrl }
        : {}),
      ...(typeof rec.transcriptUrl === 'string' && isSafeMediaHttpsUrl(rec.transcriptUrl)
        ? { transcriptUrl: rec.transcriptUrl }
        : {}),
      isFree: true,
      isExternal: true,
    });
  }

  const videoItems: MediaVideoItem[] = [];
  for (const item of obj.videoItems) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const videoId = typeof rec.videoId === 'string' ? rec.videoId.trim() : '';
    if (rec.kind !== 'video' || !YOUTUBE_VIDEO_ID_RE.test(videoId)) continue;
    videoItems.push({
      id: String(rec.id || `yt-${videoId}`).trim(),
      kind: 'video',
      playlistId: String(rec.playlistId || '').trim(),
      playlistTitle: String(rec.playlistTitle || 'Playlist').trim(),
      title: String(rec.title || 'Lesson Video').trim(),
      summary: String(rec.summary || '').slice(0, 280),
      videoId,
      durationSec: Math.max(0, Math.floor(Number(rec.durationSec) || 0)),
      ...(typeof rec.publishedAt === 'string' ? { publishedAt: rec.publishedAt } : {}),
      ...(typeof rec.sourceUrl === 'string' && isSafeMediaHttpsUrl(rec.sourceUrl)
        ? { sourceUrl: rec.sourceUrl }
        : {}),
      isFree: true,
      isExternal: true,
    });
  }

  const rawSha = typeof obj.sha256_8 === 'string' ? obj.sha256_8.trim().slice(0, 16) : '';
  return {
    schemaVersion: 1,
    generatedAt: typeof obj.generatedAt === 'string' ? obj.generatedAt : new Date().toISOString(),
    sha256_8: SAFE_SHA_RE.test(rawSha) ? rawSha : '',
    shows: (obj.shows as MediaIndexPayload['shows']).filter((s) => s && s.kind === 'audio'),
    audioEpisodes,
    playlists: (obj.playlists as MediaIndexPayload['playlists']).filter((p) => p && p.kind === 'video'),
    videoItems,
  };
}

function readCachedEntry(): CachedMediaEntry | null {
  try {
    const raw = localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedMediaEntry;
    if (!parsed || typeof parsed !== 'object' || !parsed.index) return null;
    const sanitized = sanitizeMediaIndexPayload(parsed.index);
    if (!sanitized) return null;
    return {
      url: String(parsed.url || ''),
      etag: parsed.etag,
      sha256_8: String(parsed.sha256_8 || sanitized.sha256_8 || ''),
      cachedAt: Number(parsed.cachedAt) || 0,
      index: sanitized,
    };
  } catch {
    return null;
  }
}

function writeCachedEntry(entry: CachedMediaEntry): void {
  try {
    localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // Ignore storage quota / restricted WebView errors
  }
}

export function getConfiguredMediaIndexUrl(): string {
  try {
    const raw = (import.meta.env?.VITE_MEDIA_INDEX_URL as string | undefined) || '';
    const trimmed = raw.trim();
    return isSafeMediaHttpsUrl(trimmed) ? trimmed : '';
  } catch {
    return '';
  }
}

async function loadLazyFallback(): Promise<MediaIndexPayload> {
  const mod = await import('./mediaFallbackSample');
  return mod.FALLBACK_MEDIA_INDEX;
}

/**
 * Fetches the media index in strict priority order:
 *   1) VITE_MEDIA_INDEX_URL (or valid HTTPS overrideUrl) — R2 weekly live updates
 *   2) ./media-index.json (same-origin dist asset, zero CORS, zero bytes in index.js)
 *   3) cached stale snapshot (`R2_STALE`) -> lazy `mediaFallbackSample` (`FALLBACK`)
 */
export async function fetchMediaLibraryIndex(options?: {
  forceRefresh?: boolean;
  overrideUrl?: string;
}): Promise<MediaLibraryFetchResult> {
  const remoteUrl =
    options?.overrideUrl && isSafeMediaHttpsUrl(options.overrideUrl)
      ? options.overrideUrl
      : getConfiguredMediaIndexUrl();
  const candidates: string[] = [];
  if (remoteUrl) candidates.push(remoteUrl);
  candidates.push(SAME_ORIGIN_MEDIA_INDEX_URL);

  const cached = readCachedEntry();
  const now = Date.now();

  if (
    cached &&
    cached.url === candidates[0] &&
    !options?.forceRefresh &&
    now - cached.cachedAt < CACHE_TTL_MS
  ) {
    return { index: cached.index, tier: 'R2_FRESH', cachedAt: cached.cachedAt };
  }

  for (const targetUrl of candidates) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const headers: Record<string, string> = {};
      if (cached && cached.url === targetUrl && cached.etag) {
        headers['If-None-Match'] = cached.etag;
      }
      const res = await fetch(targetUrl, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });
      if (res.status === 304 && cached && cached.url === targetUrl) {
        const refreshed: CachedMediaEntry = { ...cached, cachedAt: now };
        writeCachedEntry(refreshed);
        return { index: refreshed.index, tier: 'R2_FRESH', cachedAt: now };
      }
      if (res.ok) {
        const json = await res.json();
        const sanitized = sanitizeMediaIndexPayload(json);
        if (sanitized) {
          const entry: CachedMediaEntry = {
            url: targetUrl,
            etag: res.headers.get('etag') || undefined,
            sha256_8: sanitized.sha256_8,
            cachedAt: now,
            index: sanitized,
          };
          writeCachedEntry(entry);
          return { index: sanitized, tier: 'R2_FRESH', cachedAt: now };
        }
      }
    } catch {
      // Try next candidate, then fall through to stale cache or offline directory fallback
    } finally {
      window.clearTimeout(timer);
    }
  }

  if (cached) {
    return { index: cached.index, tier: 'R2_STALE', cachedAt: cached.cachedAt };
  }

  const fallback = await loadLazyFallback();
  return { index: fallback, tier: 'FALLBACK', cachedAt: null };
}
