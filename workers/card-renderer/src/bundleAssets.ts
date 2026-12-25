// Bundled 3pc Collectible Artwork Layers for Cloudflare Worker (Revision 30)
// Statically bundled via Wrangler Data rules -> 0 ms asset fetch, 100% deterministic rendering.
import rgcAvatarDeco from '../assets/royal_gold_crest/avatar_deco.png';
import rgcNameplate from '../assets/royal_gold_crest/nameplate.png';
import rgcCardBackdrop from '../assets/royal_gold_crest/card_backdrop.jpg';
import rgcCardCrown from '../assets/royal_gold_crest/card_crown.png';
import type { BundleLayerUris } from './cardSvg';

function bytesToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

const cache = new Map<string, BundleLayerUris>();

export function getBundleLayerUris(themeId?: string): BundleLayerUris | undefined {
  const key = String(themeId || '').trim().toLowerCase();
  if (key !== 'royal_gold_crest') return undefined;
  const hit = cache.get(key);
  if (hit) return hit;

  const built: BundleLayerUris = {
    avatarDeco: `data:image/png;base64,${bytesToBase64(rgcAvatarDeco)}`,
    nameplate: `data:image/png;base64,${bytesToBase64(rgcNameplate)}`,
    cardBackdrop: `data:image/jpeg;base64,${bytesToBase64(rgcCardBackdrop)}`,
    cardCrown: `data:image/png;base64,${bytesToBase64(rgcCardCrown)}`,
  };
  cache.set(key, built);
  return built;
}
