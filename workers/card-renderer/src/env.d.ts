// Augments Wrangler-generated Env with runtime secrets configured via `wrangler secret put`.
declare namespace Cloudflare {
  interface Env {
    readonly CARD_RENDER_SECRET?: string;
  }
}

interface Env {
  readonly CARD_RENDER_SECRET?: string;
}
