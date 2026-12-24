// Admin-Only CLI Task: Configure Cloudflare Worker Card Renderer URL + HMAC Secret (+ optional Mini App short name) in tgcloud KV.
// Not exposed as a public Mini App /api/* endpoint.
// Usage:
//   npx @tgcloud/cli run tasks/setCardRenderer "{ baseUrl: 'https://premium-academic-card-renderer.<subdomain>.workers.dev', secret: '<HEX_SECRET>' }"
import { saveCardRendererConfig } from '../lib/cardConfig.js';

export default async function (input = {}) {
  return saveCardRendererConfig({
    baseUrl: input.baseUrl || input.CARD_RENDER_BASE_URL || '',
    secret: input.secret || input.CARD_RENDER_SECRET || '',
    miniAppShortName: input.miniAppShortName ?? input.MINI_APP_SHORT_NAME ?? '',
  });
}
