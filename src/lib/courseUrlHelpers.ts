// Tiny Zero-Dependency Course URL & Video Host Helpers (keeps SEED_COURSES strictly out of index.js / CoursesHub)

const TRUSTED_VIDEO_EXACT_HOSTS = new Set([
  'www.youtube.com',
  'youtube.com',
  'youtu.be',
  'www.youtube-nocookie.com',
  'youtube-nocookie.com',
  'vimeo.com',
  'player.vimeo.com',
  'iframe.videodelivery.net',
]);

export function parseCourseStartParamClient(rawInput: string): {
  slug: string;
  lessonIndex?: number;
  refUserId?: string;
  raw: string;
} | null {
  const raw = String(rawInput || '').trim();
  if (!raw || !/^c_/i.test(raw)) return null;
  const m = raw.match(/^c_([a-z0-9][a-z0-9-]{1,60})(?:_l_([1-9]\d?))?(?:_r_(\d{1,15}))?$/i);
  if (!m) return null;
  return {
    slug: m[1].toLowerCase(),
    lessonIndex: m[2] ? Math.max(1, Math.min(99, Number(m[2]))) : undefined,
    refUserId: m[3] || undefined,
    raw,
  };
}

export function sanitizeCourseVideoUrl(raw: string): string {
  const str = String(raw ?? '').trim().slice(0, 320);
  if (!str) return '';
  let parsed: URL;
  try {
    parsed = new URL(str);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'https:') return '';
  if (parsed.username || parsed.password) return '';
  const host = parsed.hostname.toLowerCase();
  if (!TRUSTED_VIDEO_EXACT_HOSTS.has(host) && !host.endsWith('.cloudflarestream.com')) return '';
  return parsed.toString();
}

export function getCourseVideoHostLabel(rawUrl: string): string {
  const safe = sanitizeCourseVideoUrl(rawUrl);
  if (!safe) return '';
  try {
    const h = new URL(safe).hostname.toLowerCase().replace(/^www\./, '');
    if (h.includes('youtube') || h === 'youtu.be') return 'YouTube';
    if (h.includes('vimeo')) return 'Vimeo';
    if (h.includes('cloudflarestream') || h.includes('videodelivery')) return 'Stream';
    return h;
  } catch {
    return '';
  }
}

export function buildCourseVideoEmbedInfo(rawUrl: string): {
  provider: 'youtube' | 'vimeo' | 'stream' | 'link';
  hostLabel: string;
  safeUrl: string;
  embedUrl: string;
} | null {
  const safeUrl = sanitizeCourseVideoUrl(rawUrl);
  if (!safeUrl) return null;
  let parsed: URL;
  try {
    parsed = new URL(safeUrl);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  const hostLabel = getCourseVideoHostLabel(safeUrl);

  if (host === 'youtu.be') {
    const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
    if (/^[a-zA-Z0-9_-]{6,20}$/.test(id)) {
      return {
        provider: 'youtube',
        hostLabel,
        safeUrl,
        embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`,
      };
    }
  }
  if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
    const vParam = parsed.searchParams.get('v') || '';
    const embedMatch = parsed.pathname.match(/\/embed\/([a-zA-Z0-9_-]{6,20})/);
    const id = embedMatch ? embedMatch[1] : vParam;
    if (/^[a-zA-Z0-9_-]{6,20}$/.test(id)) {
      return {
        provider: 'youtube',
        hostLabel,
        safeUrl,
        embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`,
      };
    }
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const vm = parsed.pathname.match(/\/(?:video\/)?(\d{4,16})/);
    if (vm) {
      return {
        provider: 'vimeo',
        hostLabel,
        safeUrl,
        embedUrl: `https://player.vimeo.com/video/${vm[1]}`,
      };
    }
  }
  if (host === 'iframe.videodelivery.net' || host.endsWith('.cloudflarestream.com')) {
    return { provider: 'stream', hostLabel, safeUrl, embedUrl: safeUrl };
  }
  return { provider: 'link', hostLabel, safeUrl, embedUrl: '' };
}

const TRUSTED_AUDIO_EXACT_HOSTS = new Set([
  'cdn.premiumacademic.app',
  'assets.premiumacademic.app',
  'storage.googleapis.com',
]);

export function sanitizeCourseAudioUrl(raw: string): string {
  const str = String(raw ?? '').trim().slice(0, 320);
  if (!str) return '';
  let parsed: URL;
  try {
    parsed = new URL(str);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'https:') return '';
  if (parsed.username || parsed.password) return '';
  const host = parsed.hostname.toLowerCase();
  if (
    !TRUSTED_AUDIO_EXACT_HOSTS.has(host) &&
    !host.endsWith('.r2.dev') &&
    !host.endsWith('.cloudflarestorage.com') &&
    !host.endsWith('.workers.dev') &&
    !host.endsWith('.tgcloud.ai')
  ) {
    return '';
  }
  return parsed.toString();
}
