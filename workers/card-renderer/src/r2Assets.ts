// Decoupled R2 Edge-Asset Loader + In-Isolate LRU Cache (Revision 30.4)
// Zero images bundled in Worker code -> Worker upload stays ~1 MB forever across 100+ themes.
// Supports independent 3-Slot + Backdrop Mix & Match (avatarDeco, nameplate, cardCrown, cardBackdrop).
import type { BundleLayerUris } from './cardSvg';

export const ALLOWED_ASSET_FILES = new Map<string, string>([
  ['avatar_deco.png', 'image/png'],
  ['nameplate.png', 'image/png'],
  ['card_crown.png', 'image/png'],
  ['card_backdrop.jpg', 'image/jpeg'],
  ['bundle_thumb.jpg', 'image/jpeg'],
]);

export const ART_BUNDLE_THEMES = new Set<string>(['royal_gold_crest', 'neon_dragon_blaze']);

const THEME_ID_RE = /^[a-z0-9_]{2,48}$/;
const MAX_LRU_BYTES = 16 * 1024 * 1024; // 16 MB (~180 quantized themes)
const MAX_DATA_URI_ENTRIES = 128;

interface CachedAssetEntry {
  bytes: Uint8Array<ArrayBuffer>;
  contentType: string;
  etag?: string;
}

const assetLru = new Map<string, CachedAssetEntry>();
let assetLruBytes = 0;

const dataUriLru = new Map<string, string>();

export function isValidAssetPath(themeId: string, file: string): boolean {
  return THEME_ID_RE.test(themeId) && ALLOWED_ASSET_FILES.has(file);
}

export function buildR2Key(themeId: string, file: string): string {
  return `themes/v1/${themeId}/${file}`;
}

export function normalizeSlotId(raw: string | null | undefined, fallback: string): string {
  const clean = String(raw || '').trim().toLowerCase();
  if (clean === 'none' || clean === 'off') return '';
  if (clean && THEME_ID_RE.test(clean) && ART_BUNDLE_THEMES.has(clean)) return clean;
  if (fallback && ART_BUNDLE_THEMES.has(fallback)) return fallback;
  return '';
}

function setAssetLru(key: string, entry: CachedAssetEntry): void {
  const existing = assetLru.get(key);
  if (existing) {
    assetLruBytes -= existing.bytes.byteLength;
    assetLru.delete(key);
  }
  const size = entry.bytes.byteLength;
  if (size > MAX_LRU_BYTES / 2) return;
  while (assetLruBytes + size > MAX_LRU_BYTES && assetLru.size > 0) {
    const oldestKey = assetLru.keys().next().value;
    if (!oldestKey) break;
    const oldest = assetLru.get(oldestKey);
    if (oldest) assetLruBytes -= oldest.bytes.byteLength;
    assetLru.delete(oldestKey);
  }
  assetLru.set(key, entry);
  assetLruBytes += size;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function getThemeAssetBytes(
  bucket: R2Bucket | undefined,
  themeId: string,
  file: string
): Promise<CachedAssetEntry | null> {
  if (!isValidAssetPath(themeId, file)) return null;
  const key = buildR2Key(themeId, file);

  const hit = assetLru.get(key);
  if (hit) {
    // Refresh recency
    assetLru.delete(key);
    assetLru.set(key, hit);
    return hit;
  }

  if (!bucket) return null;
  const obj = await bucket.get(key);
  if (!obj) return null;
  const ab = await obj.arrayBuffer();
  const bytes = new Uint8Array(ab.byteLength);
  bytes.set(new Uint8Array(ab));
  const contentType = ALLOWED_ASSET_FILES.get(file) || 'application/octet-stream';
  const entry: CachedAssetEntry = {
    bytes,
    contentType,
    etag: obj.httpEtag || undefined,
  };
  setAssetLru(key, entry);
  return entry;
}

async function getThemeAssetDataUri(
  bucket: R2Bucket | undefined,
  themeId: string,
  file: string
): Promise<string | undefined> {
  if (!themeId) return undefined;
  const key = buildR2Key(themeId, file);
  const cachedUri = dataUriLru.get(key);
  if (cachedUri) {
    dataUriLru.delete(key);
    dataUriLru.set(key, cachedUri);
    return cachedUri;
  }
  const entry = await getThemeAssetBytes(bucket, themeId, file);
  if (!entry) return undefined;
  const uri = `data:${entry.contentType};base64,${bytesToBase64(entry.bytes)}`;
  if (dataUriLru.size >= MAX_DATA_URI_ENTRIES) {
    const oldestKey = dataUriLru.keys().next().value;
    if (oldestKey) dataUriLru.delete(oldestKey);
  }
  dataUriLru.set(key, uri);
  return uri;
}

export interface MixMatchSlots {
  avatarDeco?: string;
  nameplate?: string;
  cardCrown?: string;
  backdrop?: string;
}

export async function getMixMatchBundleLayerUris(
  bucket: R2Bucket | undefined,
  slots: MixMatchSlots
): Promise<BundleLayerUris | undefined> {
  const [avatarDeco, nameplate, cardCrown, cardBackdrop] = await Promise.all([
    slots.avatarDeco ? getThemeAssetDataUri(bucket, slots.avatarDeco, 'avatar_deco.png') : Promise.resolve(undefined),
    slots.nameplate ? getThemeAssetDataUri(bucket, slots.nameplate, 'nameplate.png') : Promise.resolve(undefined),
    slots.cardCrown ? getThemeAssetDataUri(bucket, slots.cardCrown, 'card_crown.png') : Promise.resolve(undefined),
    slots.backdrop ? getThemeAssetDataUri(bucket, slots.backdrop, 'card_backdrop.jpg') : Promise.resolve(undefined),
  ]);
  if (!avatarDeco && !nameplate && !cardCrown && !cardBackdrop) return undefined;
  return { avatarDeco, nameplate, cardCrown, cardBackdrop };
}
